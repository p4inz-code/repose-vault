# Privacy Policy

Repose is **100% offline and airgapped**.

- **Zero Telemetry or Tracking:** Tauri's Content Security Policy enforces `connect-src 'none'` in the WebView. No telemetry, crash reports, or analytics ever leave your computer.
- **100% Offline Until You Opt In (`github.com`):** Auto-Update is **off by default**. Repose makes zero network calls unless you turn **Auto-Update** on in Settings, and every downloaded update is SHA-256 verified against `SHA256SUMS.txt` before installing.
- **Local Storage Only:** Your encrypted vault (`vault.repose`), rolling `.bak` snapshots, and tamper-evident `audit.ledger` are stored exclusively in your OS user data directory (`%APPDATA%\Repose` on Windows).
- **Encrypted Backups Only:** Plaintext JSON export is disabled by design. All exported backups are encrypted `REPOSE01` archives.
- **Zero Cloud Accounts:** No account registration, no email, no tracking identifiers.
