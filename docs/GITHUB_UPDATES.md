# KIZUNA – Updates über GitHub (Button „Nach Updates suchen“)

## Für Nutzer
1. Links unten auf **„Nach Updates suchen“** klicken (geht auch außerhalb eines Raums).
2. Neue Version → **„Herunterladen“**. Fortschritt steht unter dem Button.
3. Danach **„Jetzt installieren“**. KIZUNA schließt sich, der Installer startet. Räume, Sounds und Einstellungen bleiben erhalten.

Während eines Raums oder Streams wird nie installiert. Beim Start prüft KIZUNA still, ob es etwas Neues gibt, und zeigt das am Button an.
Windows SmartScreen kann beim ersten Start eines neuen Installers warnen („Unbekannter Herausgeber“), weil kein kostenpflichtiges Code-Signing-Zertifikat verwendet wird → „Weitere Informationen“ → „Trotzdem ausführen“.

**Einmalig:** Installationen vor 0.4.0 kennen den GitHub-Weg noch nicht. Diese Version einmal manuell installieren (oder per P2P-Update von einem Freund); ab dann reicht der Button.

## Sicherheit
- Quelle: GitHub Releases von `agnesderhirte-dot/Kizuna` (`desktop/release-channel.json` → `github`). Kein Token in der App.
- Vertrauen kommt vom **KIZUNA-Entwicklerschlüssel** (Ed25519, `desktop/update-public.pem`), nicht von GitHub: signiertes Manifest, exakte Größe, SHA256 – vor dem Download, während des Downloads und unmittelbar vor dem Start.
- Nur HTTPS zu github.com / *.githubusercontent.com, keine Weiterleitung auf andere Hosts. Kein Versionsrückschritt. Keine automatische Ausführung.
- Sobald ein Windows-Code-Signing-Zertifikat konfiguriert ist (`enabled:true` + Fingerabdruck), hat der zertifikatsgebundene electron-updater-Weg Vorrang.

## Für den Entwickler: neue Version veröffentlichen
1. Version in `package.json` erhöhen (z. B. 0.4.1).
2. `pnpm dist` → baut `release/KIZUNA-Setup-x64.exe` und signiert `…exe.update.json` mit `build/private/update-key.pem` (**nie veröffentlichen oder ersetzen** – sonst können installierte Apps keine Updates mehr prüfen).
3. Optional `release/RELEASE-NOTES.md` schreiben (wird im Update-Dialog angezeigt).
4. Veröffentlichen – entweder
   - **Skript:** Fine-grained Token mit „Contents: Read and write“ nur für dieses Repo erstellen, dann in PowerShell:
     ```powershell
     $env:GH_TOKEN = "<token>"; pnpm release:github; Remove-Item Env:GH_TOKEN
     ```
   - **oder im Browser:** GitHub → Releases → „Draft a new release“, Tag `v0.4.1`, beide Dateien `KIZUNA-Setup-x64.exe` und `KIZUNA-Setup-x64.exe.update.json` hochladen, „Publish release“.

Das Release muss als „Latest“ markiert sein und darf kein Pre-Release sein. Die Dateinamen müssen exakt stimmen.
