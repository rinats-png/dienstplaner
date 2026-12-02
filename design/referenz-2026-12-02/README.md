# Verbindliche Designreferenz (Betreiberentscheidung 2026-12-02)

`CENTRIC-Neues-Design-hell.html` und `CENTRIC-Neues-Design-dunkel.html`: je 47 Ansichten (43 Desktop 1440×1024, 4 Telefon 390×844), hell und dunkel.
Sie sind gebündelte Mockups (Manifest mit gzip/base64-Seiten). Entpacken: Skript-Blöcke `__bundler/manifest` und `__bundler/template`; jede Seite ist selbst ein Bündel.
Schrift: Instrument Sans (400–700), `schrift/*.woff2` (latin, latin-ext). Tokens: `start-hell-styles.css`, `start-dunkel-styles.css` (`:root`-Variablen; Dunkelwerte stehen im Laufzeit-Stand der dunklen Datei).
Ansichten (Reihenfolge der Dateien): Start, Ablauf, Handbuch, Hilfe, Übergabe, Meine Schichten, Lagebild, Zeitachse, Monatsplan, Personaleinsatz, Jahresansicht, Bereitschaft, Selbstplanung,
Sondereinsätze, Schichtfolge, Notrufe, Offene Schichten, Anträge, Tauschbörse, Wunschdienste, Schwarzes Brett, Dienstbuch, Personal, Qualifikationen, Nachweise, Kompetenzen, Einarbeitung,
Verteilung, Betriebsmittel, Prüfung, Untergrenzen, Lenkzeiten, Belastung, Belastbarkeit, Planstand, Leistungsnachweis, Abrechnungsdaten, Betrieb, Dienstarten, Einstellungen, Datenmitnahme,
Datenschutz, Rechtliches, Telefon Heute / Mein Plan / Anliegen / Mehr.
Die Mockups sind Gestaltungsvorlagen mit Beispieldaten, kein Ersatz für Funktion, Datenanbindung, Rollenlogik und Sicherheit der Anwendung.
