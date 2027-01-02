# Handbuch je Rolle

Stand 2026-12-20 (Grundlage WP-41 vom 2026-11-03 / Integrationsstand `b84de34`, ergänzt um die Funktionen seit 17.12.2026 und den Stand der Art.-15-Auskunft WP-26). Beschrieben ist, was der Code tatsächlich tut —
abgeleitet aus dem Code (`src/App.jsx`: Rechte `MATRIX_STD`, Navigation `BEREICHE`; `server/lib/rechte.mjs`,
`server/lib/sicht.mjs`) und der [RECHTEMATRIX.md](../../RECHTEMATRIX.md). Die Anwendung enthält zusätzlich ein
eigenes Handbuch und eine Einführungstour (Ansicht „Handbuch“).

Die Abschnitte „Funktionen seit 17.12.2026“ in den Rollenhandbüchern (Planung, Leitung, Mitarbeitende, Betriebsrat, Betreiber) nennen die am 17.12.2026 in der Produktion zusätzlich aktivierten Funktionen mit Menüpfad und Rolle; Grundlage `docs/acc45/PRODUKTIV-SCHALTER-1217.md` und `docs/acc45/PRODUKTIV-SCHALTER-LOHN-1217.md`. Der übrige Text trägt den Stand vom 03.11.2026.

| Rolle | Kennung | Handbuch |
|---|---|---|
| Mitarbeitende | `mitarbeiter` | [mitarbeitende.md](mitarbeitende.md) |
| Schichtverantwortung (Anzeige je Betrieb anpassbar, z. B. Stationsleitung) | `subplaner` | [schichtverantwortung.md](schichtverantwortung.md) |
| Planung | `planer` | [planung.md](planung.md) |
| Leitung | `leitung` | [leitung.md](leitung.md) |
| Kunde / Inhaber (ältere Codes ohne Rollenangabe) | `kunde` | [kunde-inhaber.md](kunde-inhaber.md) |
| Betriebsrat | `betriebsrat` | [betriebsrat.md](betriebsrat.md) |
| Betreiber (Anbieter von CENTRIC) | `betreiber` | [betreiber.md](betreiber.md) |

**Anmelden:** mit dem Zugangscode, den der Betrieb ausgibt (oder als Konto mit E-Mail und Passwort, wenn der Betrieb
eine Mitgliedschaft eingerichtet hat). Eine Sitzung gilt zwölf Stunden, beim Betreiber zwei. „Auf diesem Gerät
merken“ nur auf eigenen Geräten.

**In Vorbereitung** (im Integrationsstand noch nicht vollständig; hier nicht als Funktion beschrieben):
weitere Fachprüfungen der Einteilung auf dem Server (WP-22) und ein vom Server gesetztes Datum für Stempel und Fristen (WP-17).
Hinweis zu WP-26: Die Auskunft nach Art. 15 DSGVO ist serverseitig umgesetzt (`GET /api/auskunft`, Nachweis `pruefungen/dsgvo-server.test.js`); die produktive Löschwirkung bleibt jedoch durch `LOESCHWIRKUNG_FREIGEGEBEN=false` und die Vorgabe `vorschau` gesperrt.

**Datenschutz allgemein:** Jede Rolle bekommt vom Server nur, was ihre Positivliste erlaubt; was eine Rolle nicht
sieht, kann sie auch nicht überschreiben (der Server füllt es beim Speichern aus dem gespeicherten Stand). Gesundheits-
und Schutzmerkmale sehen nur Planung und Leitung; Bank-, Steuer- und Lohnangaben sowie der Notfallkontakt fremder
Personen stehen nur in der Vollausgabe mit Sicherungsschlüssel.
