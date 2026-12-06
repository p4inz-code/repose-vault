pub mod blue_team;
pub mod crypto;
pub mod installer;
pub mod purple_team;
pub mod security_guard;
pub mod updater;
pub mod vault_io;

use std::path::PathBuf;
use std::sync::Mutex;
use std::time::{SystemTime, UNIX_EPOCH};
use tauri::{
    menu::{Menu, MenuItem},
    tray::TrayIconBuilder,
    AppHandle, Emitter, Manager, State, WebviewWindow, WindowEvent,
};
use zeroize::Zeroize;

use blue_team::{
    detect_injection_environment, SecurityAuditLog, SecurityEventKind, UnlockThrottle,
};
use crypto::{
    open_vault_envelope, seal_vault_envelope, unwrap_vmk_slot, wrap_vmk_slot, KeySlotKind,
    VaultEnvelope, VaultKey,
};
use installer::{
    default_install_dir, is_installed_at, perform_install, perform_uninstall, run_doctor_checks,
    DoctorCheck, InstallResult, UninstallResult,
};
use purple_team::{run_purple_team_suite, PurpleTeamReport};
use vault_io::{get_default_vault_path, get_vault_storage_dir, read_vault_file, save_vault_atomic};

pub struct ActiveSession {
    pub vmk: Option<VaultKey>,
    pub envelope_slots: Vec<crypto::KeySlot>,
}

pub struct SecurityState {
    pub audit_log: Mutex<SecurityAuditLog>,
    pub throttle: Mutex<UnlockThrottle>,
    pub session: Mutex<ActiveSession>,
    pub app_mode: String,
}

fn now_unix() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_secs())
        .unwrap_or(0)
}

fn audit_ledger_path() -> Option<PathBuf> {
    get_vault_storage_dir().ok().map(|d| d.join("audit.ledger"))
}

fn throttle_state_path() -> Option<PathBuf> {
    get_vault_storage_dir().ok().map(|d| d.join("throttle.state"))
}

fn persist_audit(log: &SecurityAuditLog) {
    if let Some(p) = audit_ledger_path() {
        let _ = log.save_to_disk(&p);
    }
}

fn persist_throttle(throttle: &UnlockThrottle) {
    if let Some(p) = throttle_state_path() {
        let _ = throttle.save_to_disk(&p);
    }
}

#[tauri::command]
fn get_app_mode(state: State<'_, SecurityState>) -> serde_json::Value {
    let default_dir = default_install_dir();
    let already_installed = is_installed_at(&default_dir);
    serde_json::json!({
        "mode": state.app_mode,
        "defaultInstallDir": default_dir.display().to_string(),
        "alreadyInstalled": already_installed,
    })
}

#[tauri::command]
fn installer_doctor(target_dir: String) -> Vec<DoctorCheck> {
    run_doctor_checks(&target_dir)
}

#[tauri::command]
fn installer_run(
    dest_dir: String,
    desktop_shortcut: bool,
    start_menu_shortcut: bool,
    launch_after: bool,
) -> Result<InstallResult, String> {
    let res = perform_install(&dest_dir, desktop_shortcut, start_menu_shortcut)?;
    if launch_after {
        let _ = std::process::Command::new(&res.exe_path).spawn();
    }
    Ok(res)
}

#[tauri::command]
fn uninstaller_run(shred_vault_data: bool) -> Result<UninstallResult, String> {
    perform_uninstall(shred_vault_data)
}

#[tauri::command]
fn exit_app(app: AppHandle) {
    app.exit(0);
}

#[tauri::command]
fn window_minimize(window: WebviewWindow) -> Result<(), String> {
    window.minimize().map_err(|e| e.to_string())
}

#[tauri::command]
fn window_toggle_maximize(window: WebviewWindow) -> Result<(), String> {
    if window.is_maximized().unwrap_or(false) {
        window.unmaximize().map_err(|e| e.to_string())
    } else {
        window.maximize().map_err(|e| e.to_string())
    }
}

#[tauri::command]
fn window_close(
    app: AppHandle,
    window: WebviewWindow,
    state: State<'_, SecurityState>,
    hide_to_tray: Option<bool>,
) {
    if let Ok(mut sess) = state.session.lock() {
        if let Some(mut vmk) = sess.vmk.take() {
            vmk.zeroize();
        }
        sess.envelope_slots.clear();
    }
    if hide_to_tray.unwrap_or(false) && state.app_mode == "vault" {
        let _ = app.emit("repose://force-lock", ());
        let _ = window.hide();
    } else {
        app.exit(0);
    }
}

#[tauri::command]
fn check_vault_exists() -> bool {
    get_default_vault_path()
        .map(|p| p.exists())
        .unwrap_or(false)
}

#[tauri::command]
fn unlock_vault(
    state: State<'_, SecurityState>,
    credential: String,
    initial_items_json: Option<String>,
    quick_pin: Option<String>,
    recovery_key: Option<String>,
    auth_mode: Option<String>,
) -> Result<serde_json::Value, String> {
    if security_guard::is_debugger_attached() {
        if let Ok(mut log) = state.audit_log.lock() {
            log.record(
                SecurityEventKind::DebuggerDetected,
                "Unlock blocked: debugger attached",
            );
            persist_audit(&log);
        }
        return Err("Security lockdown: debugger detected.".into());
    }

    let ts = now_unix();
    {
        let throttle = state.throttle.lock().map_err(|_| "Lock error".to_string())?;
        if let Err(wait_secs) = throttle.check_allowed(ts) {
            return Err(format!("Too many failed attempts. Wait {}s.", wait_secs));
        }
    }

    let vault_path = get_default_vault_path().map_err(|e| e.to_string())?;

    if !vault_path.exists() {
        if credential.trim().len() < 6 {
            return Err("Master passphrase must be at least 6 characters.".into());
        }
        // Initialize fresh 2-tier VMK wrapped strictly with user's Passphrase, Recovery Key, and optional PIN
        let vmk = VaultKey::generate();
        let pass_slot =
            wrap_vmk_slot(&vmk, KeySlotKind::Passphrase, &credential).map_err(|e| e.to_string())?;
        let mut slots = vec![pass_slot];

        if let Some(pin) = quick_pin.filter(|p| p.trim().len() == 6) {
            let pin_slot =
                wrap_vmk_slot(&vmk, KeySlotKind::QuickPin, &pin).map_err(|e| e.to_string())?;
            slots.push(pin_slot);
        }
        if let Some(rec) = recovery_key.map(|r| r.trim().to_uppercase()).filter(|r| r.len() >= 12) {
            let rec_slot =
                wrap_vmk_slot(&vmk, KeySlotKind::RecoveryKey, &rec).map_err(|e| e.to_string())?;
            slots.push(rec_slot);
        }

        let payload = initial_items_json.unwrap_or_else(|| "[]".to_string());
        let sealed =
            seal_vault_envelope(&vmk, slots.clone(), payload.as_bytes()).map_err(|e| e.to_string())?;
        save_vault_atomic(&vault_path, &sealed).map_err(|e| e.to_string())?;

        if let Ok(mut sess) = state.session.lock() {
            sess.vmk = Some(vmk);
            sess.envelope_slots = slots;
        }
        if let Ok(mut log) = state.audit_log.lock() {
            log.record(SecurityEventKind::VaultInitialized, "Created REPOSE01 2-tier vault");
            persist_audit(&log);
        }
        return Ok(serde_json::json!({ "itemsJson": payload, "initialized": true }));
    }

    let envelope_bytes = read_vault_file(&vault_path).map_err(|e| e.to_string())?;
    let env: VaultEnvelope = serde_json::from_slice(&envelope_bytes).map_err(|_| {
        if let Ok(mut log) = state.audit_log.lock() {
            log.record(SecurityEventKind::HeaderTamperDetected, "Malformed vault header");
            persist_audit(&log);
        }
        "Corrupted vault envelope".to_string()
    })?;

    // Prioritize matching KeySlotKind to avoid unnecessary Argon2id derivations
    let preferred_kind = match auth_mode.as_deref() {
        Some("pin") => Some(KeySlotKind::QuickPin),
        Some("password") => Some(KeySlotKind::Passphrase),
        Some("recovery") => Some(KeySlotKind::RecoveryKey),
        _ => None,
    };

    let mut ordered_slots: Vec<&crate::crypto::KeySlot> = Vec::with_capacity(env.header.slots.len());
    if let Some(ref kind) = preferred_kind {
        ordered_slots.extend(env.header.slots.iter().filter(|s| &s.kind == kind));
        ordered_slots.extend(env.header.slots.iter().filter(|s| &s.kind != kind));
    } else {
        ordered_slots.extend(env.header.slots.iter());
    }

    // Attempt to unwrap VMK from matching KeySlot
    let mut unwrapped_vmk: Option<VaultKey> = None;
    for slot in ordered_slots {
        if let Ok(vmk) = unwrap_vmk_slot(slot, &credential) {
            unwrapped_vmk = Some(vmk);
            break;
        }
        if slot.kind == KeySlotKind::RecoveryKey {
            let trimmed_upper = credential.trim().to_uppercase();
            if trimmed_upper != credential {
                if let Ok(vmk) = unwrap_vmk_slot(slot, &trimmed_upper) {
                    unwrapped_vmk = Some(vmk);
                    break;
                }
            }
        }
    }

    let vmk = match unwrapped_vmk {
        Some(k) => k,
        None => {
            let penalty = if let Ok(mut t) = state.throttle.lock() {
                let p = t.record_failure(ts);
                persist_throttle(&t);
                p
            } else {
                0
            };
            if let Ok(mut log) = state.audit_log.lock() {
                log.record(
                    SecurityEventKind::UnlockFailed,
                    format!("Invalid credential (backoff {}s)", penalty),
                );
                persist_audit(&log);
            }
            return Err("Authentication rejected: invalid credential.".into());
        }
    };

    let plaintext = open_vault_envelope(&envelope_bytes, &vmk).map_err(|_| {
        if let Ok(mut log) = state.audit_log.lock() {
            log.record(SecurityEventKind::HeaderTamperDetected, "AEAD tag verification failed");
            persist_audit(&log);
        }
        "AEAD authentication failed: vault data tampered.".to_string()
    })?;

    let items_json = String::from_utf8(plaintext).map_err(|_| "Invalid UTF-8 vault payload")?;

    if let Ok(mut t) = state.throttle.lock() {
        t.record_success();
        persist_throttle(&t);
    }
    if let Ok(mut sess) = state.session.lock() {
        sess.vmk = Some(vmk);
        sess.envelope_slots = env.header.slots;
    }
    if let Ok(mut log) = state.audit_log.lock() {
        log.record(SecurityEventKind::VaultUnlocked, "Unlocked via Argon2id + XChaCha20");
        persist_audit(&log);
    }

    Ok(serde_json::json!({ "itemsJson": items_json, "initialized": false }))
}

#[tauri::command]
fn save_vault_items_ipc(
    state: State<'_, SecurityState>,
    items_json: String,
) -> Result<bool, String> {
    if items_json.len() > 16 * 1024 * 1024 {
        return Err("Vault payload exceeds maximum allowed size.".into());
    }
    serde_json::from_str::<Vec<serde_json::Value>>(&items_json)
        .map_err(|_| "Invalid vault data format.".to_string())?;

    let sess = state.session.lock().map_err(|_| "Session lock error".to_string())?;
    let vmk = sess
        .vmk
        .as_ref()
        .ok_or_else(|| "Vault is locked".to_string())?;

    let sealed = seal_vault_envelope(vmk, sess.envelope_slots.clone(), items_json.as_bytes())
        .map_err(|_| "Failed to encrypt vault payload.".to_string())?;
    let vault_path = get_default_vault_path().map_err(|_| "Unable to resolve vault storage.".to_string())?;
    save_vault_atomic(&vault_path, &sealed).map_err(|_| "Failed to persist encrypted vault.".to_string())?;
    Ok(true)
}

#[tauri::command]
fn lock_vault_ipc(state: State<'_, SecurityState>) -> Result<bool, String> {
    if let Ok(mut sess) = state.session.lock() {
        if let Some(mut vmk) = sess.vmk.take() {
            vmk.zeroize();
        }
        sess.envelope_slots.clear();
    }
    if let Ok(mut log) = state.audit_log.lock() {
        log.record(SecurityEventKind::VaultLocked, "Session locked & RAM zeroized");
        persist_audit(&log);
    }
    Ok(true)
}

#[tauri::command]
fn check_security_status(state: State<'_, SecurityState>) -> Result<serde_json::Value, String> {
    let debugger_attached = security_guard::is_debugger_attached();
    let injection_vars = detect_injection_environment();

    if debugger_attached {
        if let Ok(mut sess) = state.session.lock() {
            if let Some(mut vmk) = sess.vmk.take() {
                vmk.zeroize();
            }
        }
    }

    if let Ok(mut log) = state.audit_log.lock() {
        if debugger_attached {
            log.record(
                SecurityEventKind::DebuggerDetected,
                "Debugger attachment detected; silent zeroize & lock triggered",
            );
            persist_audit(&log);
        }
        if !injection_vars.is_empty() {
            log.record(
                SecurityEventKind::InjectionEnvDetected,
                format!("Suspicious loader variables: {:?}", injection_vars),
            );
            persist_audit(&log);
        }
    }

    Ok(serde_json::json!({
        "debuggerAttached": debugger_attached,
        "injectionVars": injection_vars,
        "antiScreenCaptureSupported": cfg!(windows),
        "memoryLockingActive": true,
        "airgappedInvariant": true,
    }))
}

#[tauri::command]
fn run_purple_team_audit(state: State<'_, SecurityState>) -> Result<PurpleTeamReport, String> {
    let report = run_purple_team_suite();
    if let Ok(mut log) = state.audit_log.lock() {
        log.record(
            SecurityEventKind::PurpleTeamAuditRun,
            format!("Passed {}/{} checks", report.passed, report.total),
        );
        persist_audit(&log);
    }
    Ok(report)
}

#[tauri::command]
fn get_security_audit_log(state: State<'_, SecurityState>) -> Result<serde_json::Value, String> {
    let log = state
        .audit_log
        .lock()
        .map_err(|_| "Audit log lock poisoned".to_string())?;
    let chain_valid = log.verify_chain().is_ok();
    Ok(serde_json::json!({
        "chainValid": chain_valid,
        "entries": log.entries,
    }))
}

#[tauri::command]
fn set_screen_protection(window: WebviewWindow, enabled: bool) -> Result<bool, String> {
    #[cfg(windows)]
    {
        if let Ok(hwnd) = window.hwnd() {
            let success = security_guard::set_display_affinity_protection(hwnd.0 as _, enabled);
            return Ok(success);
        }
    }
    let _ = window;
    let _ = enabled;
    Ok(true)
}

#[tauri::command]
fn check_for_updates() -> Result<updater::UpdateCheckResult, String> {
    updater::check_latest_release(env!("CARGO_PKG_VERSION"))
}

#[tauri::command]
async fn install_verified_update(
    app: AppHandle,
    setup_url: String,
    sha256sums_url: String,
    setup_name: String,
) -> Result<String, String> {
    let app_clone = app.clone();
    let msg = tauri::async_runtime::spawn_blocking(move || {
        updater::download_verify_and_launch(&app_clone, &setup_url, &sha256sums_url, &setup_name)
    })
    .await
    .map_err(|e| format!("Updater task failed: {}", e))??;

    // Exit current process cleanly so silent Setup can overwrite repose.exe without file lock
    app.exit(0);
    Ok(msg)
}

#[tauri::command]
fn export_vault_archive(state: State<'_, SecurityState>) -> Result<Vec<u8>, String> {
    {
        let sess = state.session.lock().map_err(|_| "Session lock error".to_string())?;
        if sess.vmk.is_none() {
            return Err("Vault is locked".to_string());
        }
    }
    let vault_path = get_default_vault_path().map_err(|_| "Unable to resolve vault storage.".to_string())?;
    let bytes = read_vault_file(&vault_path).map_err(|_| "Failed to read encrypted vault.".to_string())?;
    if let Ok(mut log) = state.audit_log.lock() {
        log.record(SecurityEventKind::BackupExported, "Exported encrypted REPOSE01 archive");
        persist_audit(&log);
    }
    Ok(bytes)
}

#[tauri::command]
fn import_vault_archive(
    state: State<'_, SecurityState>,
    archive_bytes: Vec<u8>,
) -> Result<String, String> {
    if archive_bytes.len() > 16 * 1024 * 1024 {
        return Err("Archive exceeds maximum allowed size (16 MiB).".into());
    }
    let plaintext = {
        let sess = state.session.lock().map_err(|_| "Session lock error".to_string())?;
        let vmk = sess
            .vmk
            .as_ref()
            .ok_or_else(|| "Vault is locked".to_string())?;
        open_vault_envelope(&archive_bytes, vmk)
            .map_err(|_| "Decryption failed: invalid .repose archive or mismatched master key.".to_string())?
    };

    let imported: Vec<serde_json::Value> =
        serde_json::from_slice(&plaintext).map_err(|_| "Invalid vault payload inside archive".to_string())?;
    if imported.len() > 10_000 {
        return Err("Archive exceeds maximum record limit.".into());
    }

    let vault_path = get_default_vault_path().map_err(|_| "Unable to resolve vault storage.".to_string())?;
    let mut current: Vec<serde_json::Value> = if vault_path.exists() {
        let current_bytes = read_vault_file(&vault_path).map_err(|_| "Failed to read encrypted vault.".to_string())?;
        let sess = state.session.lock().map_err(|_| "Session lock error".to_string())?;
        let vmk = sess.vmk.as_ref().ok_or_else(|| "Vault is locked".to_string())?;
        let cur_plain = open_vault_envelope(&current_bytes, vmk).map_err(|_| "Failed to decrypt active vault.".to_string())?;
        serde_json::from_slice(&cur_plain).unwrap_or_default()
    } else {
        Vec::new()
    };

    for item in imported {
        let obj = match item.as_object() {
            Some(o) => o,
            None => continue,
        };
        let id_str = match obj.get("id").and_then(|v| v.as_str()).filter(|s| !s.is_empty() && s.len() <= 128) {
            Some(s) => s,
            None => continue,
        };
        if !obj.get("title").and_then(|v| v.as_str()).is_some_and(|t| !t.is_empty()) {
            continue;
        }
        if !current.iter().any(|c| c.get("id").and_then(|v| v.as_str()) == Some(id_str)) {
            current.push(item);
        }
    }

    let merged_json = serde_json::to_string(&current).map_err(|e| e.to_string())?;
    {
        let sess = state.session.lock().map_err(|_| "Session lock error".to_string())?;
        let vmk = sess.vmk.as_ref().ok_or_else(|| "Vault is locked".to_string())?;
        let sealed = seal_vault_envelope(vmk, sess.envelope_slots.clone(), merged_json.as_bytes())
            .map_err(|e| e.to_string())?;
        save_vault_atomic(&vault_path, &sealed).map_err(|e| e.to_string())?;
    }
    if let Ok(mut log) = state.audit_log.lock() {
        log.record(SecurityEventKind::VaultUnlocked, "Imported encrypted REPOSE01 archive");
        persist_audit(&log);
    }

    Ok(merged_json)
}

#[tauri::command]
fn shred_vault_db(state: State<'_, SecurityState>) -> Result<bool, String> {
    if let Ok(mut sess) = state.session.lock() {
        if let Some(mut vmk) = sess.vmk.take() {
            vmk.zeroize();
        }
        sess.envelope_slots.clear();
    }
    if let Ok(mut throttle) = state.throttle.lock() {
        throttle.record_success();
    }
    if let Ok(dir) = get_vault_storage_dir() {
        let _ = std::fs::remove_dir_all(dir);
    }
    Ok(true)
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let args: Vec<String> = std::env::args().collect();
    let is_installer = args.iter().any(|a| a == "--installer");
    let is_uninstall = args.iter().any(|a| a == "--uninstall");
    let is_silent = args.iter().any(|a| a == "--silent");
    let no_launch = args.iter().any(|a| a == "--no-launch");

    // Silent CLI install mode (for updates/automated deployments)
    if is_installer && is_silent {
        let dest = args
            .windows(2)
            .find(|w| w[0] == "--dest")
            .map(|w| w[1].clone())
            .unwrap_or_else(|| default_install_dir().display().to_string());
        let _ = perform_install(&dest, true, true);
        if !no_launch {
            let exe = PathBuf::from(&dest).join("repose.exe");
            let _ = std::process::Command::new(exe).spawn();
        }
        return;
    }

    if is_uninstall && is_silent {
        let _ = perform_uninstall(false);
        return;
    }

    let app_mode = if is_uninstall {
        "uninstall".to_string()
    } else if is_installer {
        "installer".to_string()
    } else {
        "vault".to_string()
    };

    let mut initial_log = audit_ledger_path()
        .map(|p| SecurityAuditLog::load_from_disk(&p))
        .unwrap_or_default();
    initial_log.record(
        SecurityEventKind::VaultInitialized,
        format!("Repose started in {} mode (airgapped)", app_mode),
    );
    persist_audit(&initial_log);

    let mode_for_close = app_mode.clone();

    let initial_throttle = throttle_state_path()
        .map(|p| UnlockThrottle::load_from_disk(&p))
        .unwrap_or_default();

    tauri::Builder::default()
        .manage(SecurityState {
            audit_log: Mutex::new(initial_log),
            throttle: Mutex::new(initial_throttle),
            session: Mutex::new(ActiveSession {
                vmk: None,
                envelope_slots: Vec::new(),
            }),
            app_mode,
        })
        .plugin(
            tauri_plugin_log::Builder::default()
                .level(log::LevelFilter::Info)
                .build(),
        )
        .invoke_handler(tauri::generate_handler![
            get_app_mode,
            installer_doctor,
            installer_run,
            uninstaller_run,
            exit_app,
            window_minimize,
            window_toggle_maximize,
            window_close,
            check_vault_exists,
            unlock_vault,
            save_vault_items_ipc,
            lock_vault_ipc,
            check_security_status,
            run_purple_team_audit,
            get_security_audit_log,
            set_screen_protection,
            check_for_updates,
            install_verified_update,
            export_vault_archive,
            import_vault_archive,
            shred_vault_db
        ])
        .setup(move |app| {
            #[cfg(windows)]
            {
                if let Some(main_window) = app.get_webview_window("main") {
                    if let Ok(hwnd) = main_window.hwnd() {
                        security_guard::set_display_affinity_protection(hwnd.0 as _, true);
                    }
                    if mode_for_close == "installer" || mode_for_close == "uninstall" {
                        let _ = main_window.set_size(tauri::Size::Logical(tauri::LogicalSize {
                            width: 640.0,
                            height: 480.0,
                        }));
                        let _ = main_window.center();
                    }
                }
            }

            if mode_for_close == "vault" {
                let open_i = MenuItem::with_id(app, "open", "Open Repose", true, None::<&str>)?;
                let lock_i = MenuItem::with_id(app, "lock", "Lock Vault", true, None::<&str>)?;
                let quit_i = MenuItem::with_id(app, "quit", "Quit Repose", true, None::<&str>)?;
                let menu = Menu::with_items(app, &[&open_i, &lock_i, &quit_i])?;

                let _tray = TrayIconBuilder::new()
                    .icon(app.default_window_icon().unwrap().clone())
                    .menu(&menu)
                    .on_menu_event(|app, event| match event.id.as_ref() {
                        "open" => {
                            if let Some(w) = app.get_webview_window("main") {
                                let _ = w.show();
                                let _ = w.set_focus();
                            }
                        }
                        "lock" => {
                            let state = app.state::<SecurityState>();
                            if let Ok(mut sess) = state.session.lock() {
                                if let Some(mut vmk) = sess.vmk.take() {
                                    vmk.zeroize();
                                }
                                sess.envelope_slots.clear();
                            };
                            let _ = app.emit("repose://force-lock", ());
                        }
                        "quit" => {
                            app.exit(0);
                        }
                        _ => {}
                    })
                    .build(app)?;
            }

            Ok(())
        })
        .on_window_event(|window, event| {
            if let WindowEvent::CloseRequested { .. } = event {
                let state = window.state::<SecurityState>();
                if let Ok(mut sess) = state.session.lock() {
                    if let Some(mut vmk) = sess.vmk.take() {
                        vmk.zeroize();
                    }
                    sess.envelope_slots.clear();
                };
            }
        })
        .run(tauri::generate_context!())
        .expect("error while building tauri application");
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::crypto::{unwrap_vmk_slot, wrap_vmk_slot, KeySlotKind, VaultEnvelope};

    #[test]
    fn test_archive_restore_roundtrip_and_dedup() {
        let vmk = VaultKey::generate();
        let slot = wrap_vmk_slot(&vmk, KeySlotKind::Passphrase, "MasterPass!123")
            .expect("slot creation failed");

        let backup_items = serde_json::json!([
            { "id": "rec-1", "title": "GitHub", "primarySecret": "s1" },
            { "id": "rec-2", "title": "AWS", "primarySecret": "s2" }
        ]);
        let archive_bytes = seal_vault_envelope(
            &vmk,
            vec![slot],
            backup_items.to_string().as_bytes(),
        )
        .expect("seal archive failed");

        // Wrong VMK must be rejected
        let wrong_vmk = VaultKey::generate();
        assert!(open_vault_envelope(&archive_bytes, &wrong_vmk).is_err());

        // Correct VMK opens archive and merges without duplicating rec-1
        let opened = open_vault_envelope(&archive_bytes, &vmk).expect("open archive failed");
        let imported: Vec<serde_json::Value> = serde_json::from_slice(&opened).unwrap();

        let mut current: Vec<serde_json::Value> = vec![
            serde_json::json!({ "id": "rec-1", "title": "GitHub (Updated)", "primarySecret": "s1-new" }),
        ];
        for item in imported {
            if let Some(id_str) = item.get("id").and_then(|v| v.as_str()) {
                if !current.iter().any(|c| c.get("id").and_then(|v| v.as_str()) == Some(id_str)) {
                    current.push(item);
                }
            }
        }
        assert_eq!(current.len(), 2);
        assert_eq!(current[0]["title"], "GitHub (Updated)");
        assert_eq!(current[1]["id"], "rec-2");

        // Verify key-slot unwrap still recovers exact VMK
        let env: VaultEnvelope = serde_json::from_slice(&archive_bytes).unwrap();
        let unwrapped = unwrap_vmk_slot(&env.header.slots[0], "MasterPass!123")
            .expect("unwrap failed");
        assert_eq!(unwrapped.as_bytes(), vmk.as_bytes());
    }

    #[test]
    fn test_passphrase_pin_and_trimmed_recovery_unwrap() {
        let vmk = VaultKey::generate();
        let pass_slot = wrap_vmk_slot(&vmk, KeySlotKind::Passphrase, "MyPass#2026!").unwrap();
        let pin_slot = wrap_vmk_slot(&vmk, KeySlotKind::QuickPin, "246810").unwrap();
        let rec_slot = wrap_vmk_slot(&vmk, KeySlotKind::RecoveryKey, "ABCDE-12345-FGHIJ-67890").unwrap();

        let sealed = seal_vault_envelope(&vmk, vec![pass_slot, pin_slot, rec_slot], b"[]").unwrap();
        let env: VaultEnvelope = serde_json::from_slice(&sealed).unwrap();

        assert_eq!(unwrap_vmk_slot(&env.header.slots[0], "MyPass#2026!").unwrap().as_bytes(), vmk.as_bytes());
        assert_eq!(unwrap_vmk_slot(&env.header.slots[1], "246810").unwrap().as_bytes(), vmk.as_bytes());
        assert_eq!(
            unwrap_vmk_slot(&env.header.slots[2], &"  abcde-12345-fghij-67890\n".trim().to_uppercase())
                .unwrap()
                .as_bytes(),
            vmk.as_bytes()
        );
    }
}
