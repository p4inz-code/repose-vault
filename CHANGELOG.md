# Changelog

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
