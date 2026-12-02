# Indigo Stream — KIZUNA 0.4.3

Auswahl: Einstellungen → Profil & Design → Oberfläche / Skin → **Indigo Stream**.
Der Wechsel wird direkt gespeichert. Bestehende Installationen behalten zunächst ihr bisheriges Design.

Das zusätzliche Design verwendet einen Indigo–Violett–Bordeaux-Verlauf, eine 48-Pixel-Navigationsleiste und kompakte Bedienelemente. Räume, Teilnehmer und Chat lassen sich über die obere Leiste öffnen. Kalender, Soundboard, Einstellungen und Updates bleiben erreichbar.

Im Streamraster wird jede Kamera über dem Bildschirm ihres Teilnehmers dargestellt. Teilnehmer ohne eigenen Bildschirm erscheinen über dem ersten verfügbaren Bildschirm. In der großen Ansicht und im Vollbild sind alle Kameras eingeblendet. Ohne Bildschirmfreigabe bleiben die Kameras als normale Videokacheln sichtbar.

Kameras lassen sich am Namensgriff verschieben und unten rechts in der Größe ändern. Beide Griffe unterstützen auch Pfeiltasten. Die Position gilt für die aktuelle Ansicht; beim Wechsel zwischen Raster und Fokus wird sie zurückgesetzt. Die Einblendungen sind lokale Ansichten, kein zusätzlich kodiertes oder in den ausgehenden Bildschirm eingebranntes Video. Bildschirm- und Sprachton behalten ihre getrennte Steuerung.

## Prüfung

- TypeScript-Prüfung und Produktionsbuild.
- 155 bestehende bzw. angepasste automatisierte Tests, einschließlich Settings-Validierung und Update-Signaturprüfung.
- `node scripts/indigo-smoke.cjs`: zwei isolierte Electron-Instanzen; persistente Designauswahl, Kamera-Zuordnung, Tastatur- und Mausbewegung, Größenänderung, Chat, Fokus/Vollbild, kleine Fenster, Teilnehmer ohne eigenen Bildschirm und Rückwechsel zum bisherigen Design.
- Derselbe Test mit `VOXRALLY_EXE` gegen die gepackte Windows-Anwendung.

Die Medien in diesem Layouttest sind synthetisch. Er bestätigt keine Bildqualität oder Latenz auf zwei physischen PCs; Codec- und Transportparameter wurden für das Design nicht geändert.
