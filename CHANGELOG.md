# Changelog

## 0.4.6 – 15.12.2026 – Sichtbarer Update-Knopf
- Update-Knopf (⟳) in der linken Leiste, in allen Skins sichtbar (Indigo blendet die Seitenleiste mit dem bisherigen Knopf aus); roter Punkt bei verfügbarem Update.
- Hinweis „Update verfügbar – jetzt aktualisieren“ links in der Steuerleiste.
- Stille Update-Prüfung zusätzlich alle 3 Stunden; Ergebnis einer manuellen Prüfung erscheint als Hinweis.

## 0.4.5 – 15.12.2026 – Stabilität, lautere Stimmen, Torhymne, Gerätewahl
- **Verbindung:** Ein Abriss der Raum-/Vermittlungsleitung baut die direkte Verbindung nicht mehr ab (vorher: `disconnected` → `m.clear()`). Gast versucht unbegrenzt neu (Backoff bis 10 s), PeerJS-Server-Reconnect als Schleife. Gastgeber hält weggebrochene Gäste 30 s (Kulanzzeit), ersetzt eine neue Leitung desselben Gastes statt sie abzulehnen und setzt ohne neues „joined“ fort. ICE-Neustarts laufen alle 15 s weiter statt nach drei Versuchen zu stoppen. Test: `scripts/resilience-smoke.cjs` (PeerJS-Cloud; alter Stand fällt durch, neuer besteht).
- **Stimmen lauter:** Schnellregler „Stimmen“ (0–400 %) in der Steuerleiste, je Mitspieler bis 400 %, gesamt max. 600 %. Über 100 % Web-Audio-Verstärker mit Begrenzer (−8 dB) und weicher Sättigung; gemessen: Spitzen bleiben bei −2,2 dBFS. Lautstärken bleiben lokal gespeichert.
- **Torhymne:** Sound im Soundboard als Torhymne markieren (`goalSound`), „⚽ Tor!“ in der Steuerleiste oder Strg+Shift+G spielt ihn synchron für alle.
- **Geräte:** Auswahl wird sofort gespeichert und live angewendet; Gerätename wird mitgespeichert und bei neuer ID darüber wiedergefunden; nicht angeschlossene Geräte bleiben als „(nicht verbunden)“ gewählt. Geräteliste füllt sich beim Start und folgt `devicechange`.
- **Systemton anderer** startet beim Bildschirmteilen stumm.

## 0.4.4 – 07.12.2026 – KI-Rauschfilter fürs Mikrofon (noch nicht veröffentlicht)
- **KI-Rauschfilter (RNNoise) im Mikrofon**, standardmäßig an: Mikrofon → RNNoise (WASM-AudioWorklet, 48 kHz, 480er-Blöcke) → optionales Noise Gate → WebRTC. Bibliothek `@sapphi-red/web-noise-suppressor` 0.4.2 (MIT, ohne Abhängigkeiten). Die Browser-Filter (Rauschunterdrückung, Echo, Verstärkung) bleiben einzeln schaltbar und laufen davor.
- **Noise Gate** mit Schwellen-Regler (−80 bis −20 dB, Standard aus/−50 dB), 6 dB Hysterese, 250 ms Haltezeit, weiche Ein-/Ausblendung statt hartem Abschneiden. Die Einstellungen zeigen den Pegel nach dem KI-Filter und ob das Gate offen ist.
- **Änderungen wirken sofort, auch im laufenden Gespräch:** Die Filterkette behält ihre Ausgabespur. Filter, Gate, Mikrofonwahl und Browser-Filter werden innerhalb der Kette umgeschaltet; die Gegenstelle empfängt durchgehend dieselbe WebRTC-Spur, ohne Neuverhandlung.
- **Mikrofontest mit Vorher/Nachher:** Die 3-Sekunden-Aufnahme nimmt Original und gefiltertes Signal gleichzeitig auf („Original anhören“ / „Gefiltert anhören“); dazu „Live mithören (Kopfhörer)“.
- Gemessen in Electron mit simuliertem Drucker-/Lüftergeräusch (rosa Rauschen + 120-Hz-Brummen): −42 dB ungefiltert → −86 bis −92 dB mit RNNoise (44–50 dB weniger). Zusätzliche CPU-Last im Renderer ≈ 0,1 Prozentpunkte.
- Lädt der Filter nicht, läuft das Mikrofon ungefiltert weiter und KIZUNA zeigt einen Hinweis.
- Push-to-Talk bewusst noch nicht enthalten: Electrons globale Tastenkürzel melden kein Loslassen der Taste, nötig wäre ein nativer Tastatur-Hook.
- Tests: `tests/mic-filter.test.cjs` (Einstellungen, Gate-Verhalten), `scripts/mic-filter-smoke.cjs` (echtes Electron, zwei Clients).

## 0.4.2 – 02.12.2026 – Stabilität: H.265 wieder deaktiviert
- **H.265 vollständig abgeschaltet** (Senden und Empfangen, auch gegenüber Gegenstellen mit 0.4.1). Nach dem Update auf 0.4.1 traten im echten Einsatz Schwarzbild und ein App-Absturz auf. Messung auf AMD RX 9060 XT: Hardware-Dekodierung von H.265 verlor bei 2560×1440 und 2558×1070 etwa die Hälfte der Bilder (80 von 170). Codec-Wahl wieder wie 0.4.0 (AV1/VP9/H.264, Hardware bevorzugt).
- **Fehler aus dem echten Zwei-PC-Test behoben:** WebRTC bündelt Hin- und Rückrichtung auf gemeinsamen Leitungen. Dadurch bestimmte die Kamera-Einstellung des Freundes den Codec für den eigenen Bildschirm. Gemessen in 0.4.1: Bildschirm AV1 in Software (2558×1070, 28 FPS, 2,5 Mbit/s), Kamera H.265 in Hardware – genau vertauscht. Jetzt legt jeder Sender seinen Codec selbst fest (`encodings[].codec`); die Gegenrichtung bleibt unberührt.
- Sendeparameter werden nach jeder abgeschlossenen Verhandlung neu gesetzt, erst nachdem die Codec-Prüfung fertig ist.
- Verbindungsdiagnose ist standardmäßig eingeklappt („Verbindungsdiagnose“ zum Aufklappen), statt während des Streams ständig sichtbar zu sein.
- Diagnose-Anzeige: Gleichlautende Zeilen (z. B. zwei Audio-Sender) ließen die Liste bei jeder Messung weiter wachsen. Behoben.

## 0.4.1 – 02.12.2026 – Flüssigere Bildschirmübertragung
- **Hardware-H.265 für den Bildschirm:** Auf Grafikkarten, die nur H.265 in Hardware kodieren (gemessen: AMD RX 9060 XT unter Electron 45), lief 1440p60 bisher in Software und fiel auf 540p–1080p zurück. Jetzt wird H.265 für den Bildschirm bevorzugt, wenn es der einzige passende Hardware-Encoder ist (AV1/VP9 mit Hardware bleiben vorn). Kann die Gegenseite kein H.265 empfangen, wird automatisch der nächste Codec genutzt.
- Kameras bekommen nie H.265 (kein Software-Rückfall in Chromium; sehr kleine Kamerabilder würden sonst schwarz bleiben).
- 100 ms Wiedergabepuffer für empfangenes Video glättet Internet-Schwankungen.
- Diagnose zeigt Codec mit „(Hardware)/(Software)“ und ob PC-Leistung oder Upload begrenzt.
- Desktop-Testskripte laufen stumm (`--mute-audio`).

## Unreleased – KIZUNA 0.4.0, Ergänzungen vom 28.11.2026 (Branch feat/kizuna-0.4.0)
- Zusammengeführt: 0.4.0-Arbeitsstand (feat/retro-modern-skins), Masterprompt-Ergänzungen (main) und Update-Button (codex/simple-update-button).
- **Update-Button über GitHub:** kostenloser Weg über GitHub Releases, geprüft mit dem bestehenden Ed25519-Entwicklerschlüssel, exakter Größe und SHA256; nur HTTPS zu GitHub-Hosts, kein Versionsrückschritt, keine Installation während Raum/Stream, stille Prüfung beim Start. `pnpm release:github` veröffentlicht (Token nur in der Shell). Siehe docs/GITHUB_UPDATES.md.
- **Dauerhafte Räume:** angenommene Einladungen werden verschlüsselt gespeichert („Meine Räume“) und per Klick wieder betreten – ohne neuen Link; umbenennen/entfernen. Gastgeber benennt seinen Raum; „Einladung erneuern“ widerruft mit deutlicher Warnung alle alten Links. Mailentwurf mit Raumname und Beitrittsanleitung. Linkformat unverändert kompatibel.
- **Qualität bei wenig Bandbreite:** hardwarebewusste Codec-Wahl (AV1/VP9/H.264 statt VP8), Sprache mit Netzpriorität und 64 kbit/s, Spielton 128 kbit/s, Profil „Wenig Upload · 1440p30 · 4 Mbit/s“.
- **Sounds:** synthetische Signaltöne entfernt; Infrastruktur für echte, lizenzierte PCM-WAV-Aufnahmen (Aufbereitung, Manifest mit Pflichtangaben, Tests). Import prüft echtes PCM und lehnt ungültige Dateien verständlich ab. Lokale „▶ Vorschau“, die der Kollege nicht hört.
- Testlader auf Node 26 umgestellt (Oxc-Transformer aus Vite statt entferntem `stripTypeScriptTypes` transform-Modus).

## Unreleased – geplante KIZUNA 0.4.0 (16.11.2026, noch nicht installiert oder freigegeben)
- V1-Datenbank vor dem Upgrade automatisch als konsistenten, auf Integrität geprüften SQLite-Snapshot sichern.
- P2P-Updateangebote bleiben auf ihren Raum beschränkt; verspätete Auswahldialoge veröffentlichen nichts im neuen Raum.
- Gezielter Diagnosebericht für bekannte moderate Build-Abhängigkeits-Advisories ergänzt.

- Mikrofon- und Bildschirmfreigaben werden nach einem Raumwechsel/Abbruch nicht nachträglich wieder aktiviert.
- SQLite-Upgrade von 0.3.2 auf 0.4.0 mit transaktionaler Migration, Schema- und Datenerhaltprüfung (automatisiert).
- Lokalen LAN-Signaling-Server beim Verlassen von Räumen schließen und ausstehende Capture-Tickets invalidieren.
- Profilbild im eigenen Seitenleistenprofil und korrekte Spielkalender-Überschrift anzeigen.
- Sicherheitsprüfung für Produktions- und Entwicklungsabhängigkeiten um High/Critical-Meldungen erweitert; zwei Moderate in Dev-Abhängigkeiten bleiben dokumentiert.
- 36 eigene Fußballweisheiten: bei jedem Start ein neuer Offline-Spruch, ohne unmittelbare Wiederholung, im gewählten Skin, schließbar.
- Weniger unnötige Electron-Medienstatusaufrufe und keine Audio-Ausgabe-Neukonfiguration bei Lautstärkebewegungen.
- Soundboard-Dateien nach Stopp, Fehler und Raumwechsel zuverlässiger aus dem Speicher entfernen.
- Veraltete Hintergrundbild-Ladevorgänge werden ignoriert.
- Neun Skins inklusive Winamp Retro, Messenger 2003, Neon Wave und Modern Glass, Skin-Galerie und Streaming-Fokusmodus.
- Mikrofonbasierte Sprecherumrandung, Fußball-/Gaming-Emojis und speicherbare Reaktionsfavoriten.
- Bildschirm-Spielton je Teilnehmer separat stummschaltbar, ohne Sprachchat oder Torhymnen zu beeinflussen.
- Individuelle Sprachlautstärke und Mute je Mitspieler; dessen Emojis und Soundboard-Beiträge lassen sich unabhängig ausblenden.
- Diagnosewerte nach Nutzerklick kopieren, inklusive Hinweis auf möglicherweise enthaltene Teilnehmernamen.
- Qualitätsberatung erst bei dauerhaft erhöhten Audio-/Videopaketverlusten, Audiopuffern oder RTT.
- Eigene Sounddateien mit zweistufiger Bestätigung aus der lokalen Bibliothek entfernen.
- Doppelte WebRTC-Datenkanäle und bösartige/zu große ICE-Kandidaten zurückweisen.
- Sound-Cache-Bestätigungen begrenzen, ausstehende Soundwiedergaben beim Sitzungsende aufräumen.
- Verschlüsselte Cloud-Signalisierung gegen übergroße Nachrichtenwarteschlangen schützen.
- Rasterbild-Abmessungen schon vor der Electron-Dekodierung prüfen.
- CI-Sicherheitsprüfung auf High-/Critical-Laufzeit-Advisories ergänzt.
- Bild und Spielton sichtbarer Streams über dasselbe Wiedergabeelement; Soundboard-Cache und weniger künstliche Wartezeit.
- 1440p30-/1440p60- und Sparprofile, ausführliche WebRTC-FPS-, Latenz-, Jitter- und Paketverlustdiagnose.
- Lokaler Mikrofontest mit kurzer, nur im Arbeitsspeicher gehaltener Testaufnahme.
- Benutzerprofile mit verkleinerten Fotos, Spielerbeschreibung und Lieblingsspiel über den bestehenden P2P-Kanal.
- Spielkalender mit lokalem Windows-Hinweis bei geöffnetem KIZUNA, wöchentlicher Wiederholung, Monatsansicht, ICS-Export und manuell vorbereiteten E-Mail-/WhatsApp-Einladungen.
- ~~Drei optional installierbare, eigene synthetische KIZUNA-Signaltöne.~~ (am 28.11.2026 entfernt, siehe oben)
- Verbesserter Updatehinweis mit begrenzten Versionsänderungen, wenn ein sicher konfigurierter zentraler Releasekanal zur Verfügung steht.
- GitHub-Actions-Build- und Regressionstests.
- **Release-Hinweis:** Windows-/Zwei-PC-/Tonlatenz-/1440p60-Abnahme, Zertifikat und Produktivfreigabe fehlen noch. Keine automatische Veröffentlichung erfolgt.

## 0.3.1 — 2026-11-15
- Fixed initial WebRTC offer collision: only the joining peer starts negotiation, preserving the data channel when existing participants already share media.
- Local four-peer test with three additional leave/rejoin cycles passed. Public PeerJS signaling test passed with local clients; separate Internet connections remain unverified.
- Packaged fullscreen, movable camera overlays, quality controls, four original Manager-inspired skins, backgrounds, emoji, invitation/mail draft and signed update transfer verified.


## 0.1.0 — 2026-11-11
- New Windows implementation from requirements; no prior code imported.
- Hardened Electron bridge, React interface, SQLite persistence and encrypted secret storage.
- Private signaling, four-peer cap, WebRTC negotiation/ICE handling, audio/video and basic DataChannel chat/sound.
- Quality controls, RTP measurements, custom backgrounds, persistent sound imports, mute/deafen.
- Unit/integration and two-instance desktop verification; development installer pipeline.
- Stable release not approved; hardware/network/soak and feature completion remain open.
