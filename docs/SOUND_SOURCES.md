# KIZUNA – Tonquellen und Nutzungsrechte

Stand: 28.11.2026.

## Grundsatz
Mitgeliefert werden **nur echte Aufnahmen als PCM-WAV** mit nachgewiesenen Weitergaberechten. Die früheren synthetischen „KIZUNA-Signaltöne“ wurden entfernt (Masterprompt 23.11.2026: keine Pieptöne als Ersatz für Torjubel).

Zulässige Lizenzen (`desktop/bundled-sounds.cjs`): `CC0-1.0`, `Public-Domain`, `Eigene-Aufnahme`, `CC-BY-4.0` (nur mit Namensnennung in der App-Doku). Unklare Rechte = kein Bundle. Keine Vereinshymnen, Fangesänge mit Liedtext oder Spielressourcen.

## Aufnahme hinzufügen
```
node scripts/prepare-sounds.cjs roh/torjubel.wav --id torjubel --name "Torjubel" --source https://… --author "…" --license CC0-1.0
```
Das Skript prüft echtes PCM (16/24 Bit), kürzt Stille, gleicht den Spitzenpegel auf −1 dBFS an, setzt 8-ms-Fades gegen Knackser, schreibt 16-Bit-PCM nach `desktop/sounds/` und trägt Herkunft/Lizenz in `desktop/sounds/manifest.json` ein. Danach die Datei **anhören** und hier eintragen. `tests/bundled-sounds.test.cjs` schlägt fehl, wenn eine Datei hier fehlt, übersteuert ist oder Angaben fehlen.

Geplante Auswahl (klein und stimmig): Torjubel, Stadionapplaus, Anpfiff/Abpfiff, kurze Fanfare.

## Mitgelieferte Aufnahmen
| Datei | Name | Urheber | Lizenz | Quelle | Namensnennung |
|---|---|---|---|---|---|
| – | *noch keine – Quellenauswahl offen* | | | | |

## Eigene Uploads
Nutzer importieren eigene WAV-, MP3-, OGG- oder FLAC-Dateien (max. 10 MB) in die private lokale Bibliothek. WAV-Dateien müssen echtes PCM sein (keine umbenannten oder komprimierten Dateien, höchstens 30 s); ungültige Dateien werden mit Begründung abgelehnt. Die Weitergabe läuft über den verschlüsselten Peer-Datenkanal. Die Rechte an eigenen Dateien prüfen die Nutzer selbst.

## Technik
- Soundboard-Sounds werden als **Datei** übertragen und bei jedem lokal abgespielt – verlustfrei, unabhängig von Sprach-/Streambandbreite. Wiederholungen nutzen den SHA-256-Cache und übertragen keine Bytes erneut.
- „▶ Vorschau“ spielt nur lokal; „Im Raum abspielen“ für alle. Eigene Lautstärke, „Sounds stoppen“, Soundboard je Teilnehmer stummschaltbar, Ausgabegerät wird beachtet.
