# Changelog

## v1.0.8 — 2026-12-06

Deep cross-platform uninstaller & in-app uninstall redirect release of **Repose**.

### Added & Fixed
- **In-App Uninstall Redirect:** Added **Uninstall Repose** in Settings that redirects cleanly into the custom Uninstaller UI (`Cancel` returns to Settings).
- **Complete Cross-Platform Cleanup (`perform_uninstall`):** Zeroizes RAM (`sess.vmk`) before uninstalling, reads the actual Windows `InstallLocation` (guarded to only remove verified `Repose` / `repose.exe` directories), removes desktop & Start Menu shortcuts, deletes `Uninstall\Repose`, `dev.repose.vault`, and `Repose` registry keys, wipes WebView2/WebKit/App cache & localStorage, cleans all `repose-update*` / `repose-setup*` temp files, and optionally shreds all encrypted vault data, backups, and security logs.

## v1.0.7 — 2026-12-06

Unified brand identity & icon system release of **Repose**.

### Brand & Visuals
- **Unified Repose Vault Arch Icon:** Replaced the default Tauri placeholder icons (`icon.ico`, `icon.icns`, `icon.png`, `32x32.png`, `128x128.png`, `Square*Logo.png`) with the official Repose Vault Arch brand mark so Windows `.exe` / Setup / Taskbar / System Tray, macOS `.dmg`, Linux `.AppImage` / `.deb`, `index.html` favicon, in-app `ReposeLogo`, and `README.md` match 1:1.

## v1.0.6 — 2026-12-06

Final attack-surface & DoS hardening release of **Repose**.

### Security
- **Credential Length Cap:** `unlock_vault` and `LockScreen` enforce a `1024`-byte cap on passphrases and recovery keys before Argon2id KDF derivation, preventing CPU DoS from multi-megabyte pastes.
- **Minimized WebView IPC Surface:** Removed unused `run_purple_team_audit`, `get_security_audit_log`, and `set_screen_protection` commands from `invoke_handler!` (hardware display affinity remains enforced on window creation, and Purple Team tests remain in `cargo test`).

## v1.0.5 — 2026-12-06

Vibe-Security checklist alignment & input/error hardening release of **Repose**.

### Security
- **Input Validation & Size Caps:** `save_vault_items_ipc` validates JSON array structure and caps payload size (16 MiB); `import_vault_archive` caps archive size (16 MiB) and record count (10,000); form fields enforce bounded lengths (`title` 160, `identifier` 512, `secret` 16 KiB, `notes` 32 KiB, max 32 custom fields).
- **Sanitized Error Responses:** Vault save/export/import IPC errors return generic user-facing messages instead of leaking internal OS paths.
- **Automated Dependency Scanning:** Added `.github/dependabot.yml` for weekly `npm`, `cargo`, and `github-actions` security updates (`pnpm audit`: 0 vulnerabilities).

## v1.0.4 — 2026-12-06

Red-team security hardening release of **Repose**.

### Security
- **Strict Updater Origin & Path Validation:** `updater.rs` now enforces HTTPS (`--proto =https`), pins download origins strictly to `https://github.com/p4inz-code/repose-vault/releases/download/`, rejects `setup_name` path traversal (`/` / `\` / `..`), and uses an isolated per-process temp directory.
- **Persistent Brute-Force Throttle:** `UnlockThrottle` now persists across restarts (`throttle.state`) so closing and reopening Repose cannot bypass exponential backoff.
- **Unix File Permissions & Symlink Defense:** `vault_io.rs` enforces `0700` on the vault directory, `0600` on vault/temp files on macOS/Linux, and rejects symlink overwrite targets.
- **Installer Path & Shell Metacharacter Validation:** `installer.rs` rejects relative/metacharacter-bearing install paths and guards uninstaller `cmd /C` cleanup.
- **Archive Import Schema & Audit Hardening:** `import_vault_archive` validates imported record structure (`id`, `title`) and records an audit ledger entry.

## v1.0.3 — 2026-12-06

Hardening, IPC wiring, and React lifecycle release of **Repose**.

### Fixed
- **Setup PIN Keydown Hijack:** Fixed global Quick PIN `keydown` listener intercepting `0–9` / `Backspace` while `needsSetup` is active or when typing in `<input>`/`<textarea>`.
- **Vault Reset Throttle Clear:** `shred_vault_db` now resets the brute-force unlock throttle so locked-out users can initialize a fresh vault immediately.
- **Close-to-Tray Wiring:** Wired `Lock & minimize to tray on close` in Settings (`repose_close_to_tray`, default OFF so `[X]` exits cleanly; when enabled, locks, scrubs RAM, and hides to System Tray).
- **Lock Memory & Shortcut Hardening:** Clearing decrypted `items` from React state on lock in Tauri mode, blocking `Ctrl+K`/`Ctrl+N`/`Ctrl+L` on the LockScreen, resetting idle timer on `pointerdown`, surfacing save errors via toast, and eliminating `oxlint` / `useEffect` interval leaks.

## v1.0.2 — 2026-12-06

Authentication reliability and LockScreen UX release of **Repose**.

### Fixed
- **Faster & More Reliable Unlock (`unlock_vault`):** Prioritizes the active auth mode's `KeySlotKind` (`Passphrase`, `QuickPin`, or `RecoveryKey`) so valid credentials don't waste 3× Argon2id derivations, and trims/uppercases pasted Recovery Keys cleanly.
- **Passphrase Visibility Toggle:** Added Show/Hide (`Eye`) toggles on both Onboarding Step A and Unlock `Passphrase` inputs.
- **Removed Dead Biometric Button:** Removed the non-functional Windows Hello button from the Quick PIN screen and replaced it with a clean `Clear` keypad button.
- **Vault Reset Recovery Option:** Added an inline 2-step `Forgot credentials? Reset & create new vault` flow on `LockScreen` so locked-out users can wipe and re-initialize cleanly.

## v1.0.1 — 2026-12-06

Stability, desktop restore, and UX polish release of **Repose**.

### Fixed
- **Desktop `.repose` Backup Restore:** Added `import_vault_archive` Tauri IPC command to decrypt `REPOSE01` backups with the active session `VMK`, merge entries without duplicates, and atomically persist to disk with toast feedback.
- **System Tray Lock Zeroization:** Locking from the System Tray now zeroizes `sess.vmk` in Rust RAM before locking the UI.
- **Auth Mode Persistence:** Remembers Passphrase vs Quick PIN selection across locks and sessions.
- **Trash & Detail Pane Polish:** Added inline `Confirm Purge` / `Cancel` confirmation before permanent deletion and fixed stale detail-pane selection when Trash or collections are empty.
- **UI & Docs Polish:** Fixed mid-segment wrapping on the Onboarding Step 2 Recovery Key, darkened Command Palette backdrop, added `.repose` export toast feedback, cleared all `oxlint` warnings, and aligned `README.md` with shipped behavior.

## v1.0.0 — 2026-11-27

Initial public GPL-3.0 release of **Repose**.

### Added
- **A → B → C First-Time Encrypted Onboarding:** Guides new users through Master Passphrase (+ optional 6-digit Quick PIN), 20-byte Emergency Recovery Key, and local `REPOSE01` vault creation.
- **2-Tier Key Hierarchy:** Random 256-bit Vault Master Key (VMK) wrapped into `Argon2id` ($64\text{ MiB}$, $t=3$, $p=4$) + `XChaCha20-Poly1305` key slots, strictly bound to user-chosen credentials with zero default PIN backdoors.
- **100% Custom-Drawn UI:** Custom dropdowns and toggle switches (zero OS-native widgets), smooth SaaS animations with `Reduce motion` support, dedicated **About** legal page (`GPLv3 §7`), and zero technical jargon clutter.
- **Under-the-Hood Defenses:** `IsDebuggerPresent` / `CheckRemoteDebuggerPresent` / Linux `TracerPid` silent zeroize & lock, `VirtualLock` / `mlock()` RAM pinning, Win32 `SetWindowDisplayAffinity(WDA_EXCLUDEFROMCAPTURE)`, persistent SHA-256 hash-chained `audit.ledger`, exponential-backoff `UnlockThrottle`, and 7-check Purple Team self-audit (`10/10` Rust tests passing).
- **Custom Lightweight Setup (`Repose-Setup-1.0.0.exe`):** Thin single-file installer launching Repose's own frameless Setup & Uninstall UI (Per-User `%LOCALAPPDATA%\Programs\Repose`, zero UAC required).
- **Opt-In SHA-256 Auto-Updater:** Off by default (100% offline); when enabled, streams download progress and verifies `SHA256SUMS.txt` in constant time before silent install.
- **3-Pane Space Vault UI:** `980×640` resizable splitters, physical keyboard PIN entry, live `Ctrl+K` Command Palette, TOTP 2FA, configurable auto-clearing clipboard, encrypted `.repose` backups only, and Dark/Light themes.
