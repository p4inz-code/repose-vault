<p align="center">
  <img src="assets/readme/hero.jpg" alt="Repose: One calm vault. Zero internet. Airgapped Space Vault built with Rust, Argon2id, and XChaCha20-Poly1305." width="100%">
</p>

<p align="center">
  <img src="src-tauri/icons/128x128.png" width="72" height="72" alt="Repose Vault Arch Brand Mark">
</p>
<h1 align="center">Repose</h1>
<p align="center"><b>Everything you protect, in one calm vault.</b><br>A free, open-source, airgapped space vault for passwords, SSH keys, API tokens, databases, and cold seeds. Zero cloud, zero network calls.</p>

<p align="center">
  <a href="https://github.com/p4inz-code/repose-vault/releases/latest"><img src="https://img.shields.io/github/v/release/p4inz-code/repose-vault?style=flat-square&labelColor=14140f&color=4fd1d6&label=release" alt="Latest release"></a>
  <a href="https://github.com/p4inz-code/repose-vault/releases"><img src="https://img.shields.io/github/downloads/p4inz-code/repose-vault/total?style=flat-square&labelColor=14140f&color=f2b24d&label=downloads" alt="Downloads"></a>
  <a href="https://github.com/p4inz-code/repose-vault/stargazers"><img src="https://img.shields.io/github/stars/p4inz-code/repose-vault?style=flat-square&labelColor=14140f&color=c0a8ff&label=stars" alt="Stars"></a>
  <a href="LICENSE"><img src="https://img.shields.io/github/license/p4inz-code/repose-vault?style=flat-square&labelColor=14140f&color=ff8fb1&label=license" alt="GPLv3 license"></a>
</p>

---

Repose is a secret vault for what belongs only on your own computer: server logins in one space, API keys in another, financial records and 24-word cold seeds somewhere else. It keeps all of it in one calm, fast window, encrypted on disk with **Argon2id** and **XChaCha20-Poly1305**.

The interface is drawn by Repose itself, so there are no clunky native dialogs, no browser extensions, and no cloud sync servers. There is a crisp light and dark theme, keyboard-first navigation (`Ctrl+K` quick jump, `Ctrl+N` new record, `Ctrl+L` instant lock), and a strict **zero-network invariant** (`connect-src 'none'`). Nothing ever leaves your machine.

---

## Get Repose

Download the setup file for your system from the [latest release](https://github.com/p4inz-code/repose-vault/releases/latest). Every release includes a `SHA256SUMS.txt` file so you can verify the installer offline before running it.

- **Windows 11 / 10 (x64):** `Repose-Setup-1.0.8.exe` (5.3 MB).  
  Run it. It unpacks and launches Repose's own custom setup wizard, installs **for your user only** (`%LOCALAPPDATA%\Programs\Repose`), and needs **no administrator rights**.
- **macOS (Apple Silicon & Intel):** `Repose_1.0.8_aarch64.dmg` / `Repose_1.0.8_x64.dmg`. Open it and drag Repose to Applications.
- **Linux (x86_64):** `Repose_1.0.8_amd64.AppImage` (`chmod +x` and run) or `Repose_1.0.8_amd64.deb`.

> **Custom Uninstaller & Data Safety:** When you uninstall Repose from Windows Settings or run `repose.exe --uninstall`, the uninstaller asks whether to **keep your encrypted `vault.repose` file** in `%APPDATA%\Repose` (so you never lose your passwords on reinstall) or permanently shred it.

---

## A Quick Tour

<table>
<tr>
<td width="50%" align="center">
<sub>Clean Unlock Screen (Keyboard PIN, Passphrase &amp; Recovery)</sub><br><br>
<img src="assets/screenshots/lockscreen.png" alt="Repose unlock screen with Quick PIN, Passphrase, and Recovery tabs" width="100%">
</td>
<td width="50%" align="center">
<sub>Settings, Theme &amp; Encrypted Backup Controls</sub><br><br>
<img src="assets/screenshots/settings-os.png" alt="Repose Settings showing theme, auto-lock, clipboard clear, and encrypted backup controls" width="100%">
</td>
</tr>
</table>

### What you get inside

- **A → B → C First-Time Setup:** On first launch, Repose walks you through creating your Master Passphrase (plus an optional 6-digit Quick PIN), saving your 20-byte Emergency Recovery Key, and sealing your local vault.
- **Spaces & Universal Records:** Organize secrets into *Infrastructure & Servers*, *Credentials & Access*, *Financial Records*, *Secure Identities*, and *Airgapped Cold Data* — with custom key-value fields, live TOTP 2FA codes, and encrypted notes.
- **100% Custom Interface:** Zero OS-native menus, checkboxes, or widgets. Smooth SaaS transitions with a *Reduce motion* toggle and crisp Dark/Light themes.
- **Type Your PIN on Your Keyboard:** On the Quick PIN screen, type `0–9` directly on your keyboard (plus `Backspace` and `Escape`) or click the keypad.
- **Auto-Clearing Clipboard:** Copying any secret clears the clipboard automatically on your chosen timer (`10s`, `25s`, `60s`, or manual).
- **Encrypted Backups Only:** Plaintext JSON export is disabled by design. Backups export as encrypted `REPOSE01` archives.
- **Clean Close & Lock:** Clicking `[X]` on the main window scrubs keys from RAM and closes Repose cleanly; use the System Tray or `Ctrl+L` to lock while staying in the background.

---

## Security & Defense Model

Repose is built security-first with **Red, Blue, and Purple Team** defenses compiled directly into the Rust core:

| Layer | Protection |
| :--- | :--- |
| **2-Tier Key Hierarchy** | A random 256-bit Vault Master Key (VMK) encrypts your data and is wrapped into independent `Argon2id` ($64\text{ MiB}$, $t=3$, $p=4$) + `XChaCha20-Poly1305` key slots. |
| **Anti-Screen Capture** | Uses Win32 `SetWindowDisplayAffinity(WDA_EXCLUDEFROMCAPTURE)` on Windows so screen recorders, OBS, and spyware capture only a black box. |
| **Anti-Debug & RAM Pinning** | Detects `IsDebuggerPresent()`, `CheckRemoteDebuggerPresent()`, and Linux `TracerPid` to zeroize keys and lock cleanly; pins key pages in physical RAM via `VirtualLock` / `mlock()` to keep them out of swap/pagefiles. |
| **Crash-Safe Atomic Saves** | Writes to `vault.repose.tmp`, flushes with `sync_all()`, rotates 5 rolling `.bak` snapshots, and atomically renames. |
| **Blue Team Audit Ledger** | Every lock, unlock, failure, and security event is recorded in a local SHA-256 hash-chained `audit.ledger` with exponential-backoff brute-force throttling. |
| **Purple Team Self-Audit** | Built-in Rust test suite (`PT-01` through `PT-07`) verifying AEAD header/ciphertext tamper rejection, `Argon2id` key rejection, memory locking, and brute-force throttling. |

---

## Privacy

Repose works **100% offline by default**. All vault data, rolling backups, and audit logs live locally on your own disk (`%APPDATA%\Repose` on Windows, `~/Library/Application Support/Repose` on macOS, `~/.local/share/repose` on Linux). Fonts (`Inter` and `JetBrains Mono`) are bundled locally inside the app, and Tauri's Content Security Policy enforces `connect-src 'none'` in the WebView.

Zero network calls ever leave your machine unless you explicitly turn **Auto-Update** on in **Settings** — and every downloaded update is SHA-256 verified against `SHA256SUMS.txt` before installing. Full details: [PRIVACY.md](PRIVACY.md).

---

## Build from source

Everything needed is in this repository.

**Prerequisites:** Node.js 20+, `pnpm`, Rust toolchain (`1.80+`), and Inno Setup 6 (on Windows to package `Repose-Setup-1.0.8.exe`).

```powershell
pnpm install

# Run Rust crypto, I/O, Blue Team & Purple Team tests
cd src-tauri
cargo test
cd ..

# Build the release binary + Repose-Setup-1.0.8.exe + SHA256SUMS.txt
powershell -ExecutionPolicy Bypass -File .\scripts\build-setup.ps1
```

---

## Documentation

[Changelog](CHANGELOG.md) · [Additional Terms](ADDITIONAL_TERMS.md) · [Third-Party Notices](THIRD_PARTY_NOTICES.md) · [Privacy](PRIVACY.md) · [Security](SECURITY.md) · [Support](SUPPORT.md) · [Contributing](CONTRIBUTING.md)

## Support and feedback

- Bugs and ideas: [open an issue](../../issues/new/choose)
- Chat: [Discord](https://discord.gg/8UKt8s5FbW)
- Security problems: see [SECURITY.md](SECURITY.md) and report privately

## License and credit

Repose is free software under the **GNU General Public License v3.0** ([LICENSE](LICENSE)), with a few additional terms about credit and naming ([ADDITIONAL_TERMS.md](ADDITIONAL_TERMS.md)).

You can use it for anything, free of charge, including at work. You can study it, change it, and share it, modified or not. If you share a version, you must keep the author credit ("Created by Atharva Patil, P4inz Interactive Labs") and the copyright notices, keep the source open under the same GPLv3 license, and give a modified version its own name instead of "Repose". Nobody can take it closed-source or sell it as their own work.

Third-party components keep their own licenses: [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).

Copyright © 2026 Atharva Patil.

---

Built by [P4inz Interactive Labs](https://github.com/p4inz-code).

## More from P4INZ

- [Kanvaz](https://atharvapatil.tech/kanvaz/): Your references, connected.
- [BeamDrop](https://atharvapatil.tech/beamdrop/): Send files to your phone over your own Wi-Fi.
- [MINK](https://atharvapatil.tech/projects/mink/): A programming language that compiles to one native Windows .exe.
- [Project Ascent](https://atharvapatil.tech/ascent/): A climber, a rotten tower, and levels that re-roll every time you die.
- [Painz Browser](https://atharvapatil.tech/painz-browser/): A browser that keeps quiet.

All projects are on [atharvapatil.tech/work](https://atharvapatil.tech/work/), the portfolio is [atharvapatil.tech](https://atharvapatil.tech/), the code is at [github.com/p4inz-code](https://github.com/p4inz-code) and email is [atharva.patil.cg@gmail.com](mailto:atharva.patil.cg@gmail.com).
