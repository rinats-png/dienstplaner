# N-09 d: Texte zur Arbeitnehmer- und Mitarbeitervertretung (W211 Teil 3)

Stand 06.12.2026. Grundlage: N-09 d der Betreiberentscheidung vom 06.12.2026. Es werden **keine Normzitate neu erfunden** und **keine Rechtsordnungen
gleichgesetzt**: Betriebsrat (Betriebsverfassungsgesetz), Personalrat (Personalvertretungsrecht von Bund und Ländern) und Mitarbeitervertretung
(kirchliches Mitarbeitervertretungsrecht, je Kirche eigenes Recht) sind drei verschiedene Ordnungen. Alle Zitate unten sind **fachlich zu prüfen**
(Rechtsprüfung je Art der Vertretung steht aus; keine Rechtsentscheidung in diesem Paket).

## Regeln für Texte
1. **Neutral**, wo der Text für jede Vertretung gilt: „Arbeitnehmer-/Mitarbeitervertretung“ (technische Rolle bleibt `betriebsrat`; Rollenname und Rechte ändern sich nicht).
2. **In der Anwendung die zutreffende Bezeichnung** je Betrieb (Betriebsrat, Personalrat, Mitarbeitervertretung), sobald der Betrieb die Art hinterlegt hat. Die Hinterlegung
   (Einstellung je Betrieb) ist eine Datenmodellfrage und nicht Teil dieses Pakets; bis dahin bleibt der Wortlaut „Betriebsrat“ mit dem Hinweis „oder die zuständige Vertretung“.
3. **Normzitate** nur dort, wo sie schon stehen, und mit Prüfmarke „fachlich zu prüfen“. Ein BetrVG-Zitat gilt **nicht** für Personalrat oder Mitarbeitervertretung; für diese
   steht das jeweilige Recht noch aus.
4. Neue Zitate in `src/` und `server/lib/` nur zusammen mit einem Eintrag hier (Wächter: `pruefungen/w211-normzitate-register.test.js`).

## Register der vorhandenen Zitate (alle „fachlich zu prüfen“)
| Datei | Zitat (Gesetz) | Verwendung | Gilt als Vorlage für Personalrat/Mitarbeitervertretung? |
|---|---|---|---|
| `src/module/betriebsrat-sicht.js` | § 87 Abs. 1 Nr. 6 BetrVG | Hinweis „mitbestimmungsrelevant“ am Modul | nein, je Art eigene Norm zu prüfen |
| `src/module/kern.jsx` | § 87 Abs. 1 Nr. 6 BetrVG | dito | nein |
| `src/module/RevierkontrolleAnsicht.jsx` | § 87 Abs. 1 Nr. 6 BetrVG | Hinweis „Mitbestimmung“ am Modul Revierkontrolle & Werkschutz (BE-12 Z3) | nein |
| `server/lib/modul-revierkontrolle.mjs` | § 87 Abs. 1 Nr. 6 BetrVG | Kommentar und Sperrmeldung bei fehlender Mitbestimmungsgrundlage (BE-12 Z3) | nein |
| `src/module/rotation-pflege.js` | § 99 BetrVG | Kommentar (Rotation, „nicht neu geprüft“) | nein |
| `server/lib/modul-rotation.mjs` | § 99 BetrVG | Versetzungshinweis und PII-minimierte Mitbestimmungsvorlage (RO-1 / RO-2, fachlich zu prüfen) | nein, je Art eigene Norm zu prüfen |
| `src/handbuch-inhalt.js` | § 87 Abs. 1 Nr. 6 BetrVG | Handbuch Wachbuch/Objektbericht | nein |
| `src/ansichten/vorgaben.jsx` | § 87 Abs. 1 Nr. 2 BetrVG | Hinweis zu internen Vorgaben | nein |
| `server/lib/branchenmodule.mjs` | § 87 Abs. 1 Nr. 6 BetrVG | Modulbeschreibungen | nein |
| `server/lib/eintragsfristen.mjs` | § 87 Abs. 1 Nr. 6 BetrVG | Kommentar | nein |
| `server/lib/intelligence/hilfe/korpus.mjs` | § 87 Abs. 1 Nr. 6 BetrVG | Hilfetext | nein |
| `server/lib/sicht.mjs` | § 87 BetrVG | Kommentar zu Vorgaben | nein |
| `server/lib/planfreigabe.mjs` | § 87 BetrVG | Kommentar zur Entwurfssicht des Betriebsrats (WP-23, Rechtsentscheidung H-32 offen) | nein |
| `server/lib/zeitplausibilitaet.mjs` | § 87 Abs. 1 Nr. 6 BetrVG | Kommentar (Voraussetzung vor dem Einschalten, ZEIT-D) | nein |
| `server/lib/schalter.mjs` | § 80 BetrVG | Kommentar zur Geltung (F32) | nein |
| `server/lib/modul-pflegequal.mjs` | § 43b BetrVG | Kommentar (Zitat auf Richtigkeit zu prüfen) | nein |
| `server/lib/engine/abwesenheitsarten.mjs` | § 37 BetrVG | Abwesenheitsart Betriebsratstätigkeit | nein |
| `server/lib/urlaubsfristen.mjs` | § 87 Abs. 1 Nr. 5 BetrVG | Hinweis zur offenen Mitbestimmungsfrage bei halben Urlaubstagen | nein |
| `server/lib/engine/dienstmodell-bibliothek.mjs` | § 87 Abs. 1 Nr. 2 BetrVG | Quellen- und Prüflistenhinweis zur Mitbestimmung bei Beginn, Ende und Verteilung der Arbeitszeit | nein, je Art eigene Norm zu prüfen |
| `server/lib/demo-klinik.mjs` | § 87 Abs. 1 Nr. 2, Nr. 6 BetrVG | Demodaten Mitbestimmung (Klinik-Demo, fachlich zu prüfen) | nein, je Art eigene Norm zu prüfen |
| `src/komponenten/einsatz-auswertung.jsx` | § 87 Abs. 1 Nr. 6 BetrVG | Mitbestimmungshinweis an der Einsatz-Auswertung und der Nachweiserfassung (fachlich zu prüfen) | nein, je Art eigene Norm zu prüfen |
| `src/komponenten/einsatz-auswertung-aktivierung.jsx` | § 87 Abs. 1 Nr. 6 BetrVG / PersVG / MAV | Dokumentationsreferenz-Beschriftung in der Opt-in-Aktivierung der Einsatz-Auswertung (W22-05, fachlich zu prüfen) | nein, je Art eigene Norm zu prüfen |
| `src/komponenten/leitstand-hinweise.jsx` | § 87 Abs. 1 Nr. 6 BetrVG | Mitbestimmungshinweis an den Leitstand-Hinweisen (fachlich zu prüfen) | nein, je Art eigene Norm zu prüfen |
| `server/lib/tarifdaten/avr-diakonie-quellen-2026-2027.mjs` | § 36a MVG-EKD, § 38 Abs. 1 MVG-EKD, § 40 Buchst. d MVG-EKD | Quellenregister-Referenz kirchliches Mitarbeitervertretungsrecht (fachlich zu prüfen) | nein, kirchliches EKD-Recht (keine Gleichsetzung mit BetrVG/PersVG) |
| `server/lib/tarifdaten/branchen-regeln-25-2026-2027.mjs` | § 87 Abs. 1 Nr. 6 BetrVG | Quellenregister-Hinweis zu Mitbestimmung, GBU und Kontrollgängen in den 25 Branchenregeln (fachlich zu prüfen) | nein, je Art eigene Norm zu prüfen |
| `server/lib/tarifdaten/quellen-klassifikation-2027.mjs` | § 87 Abs. 1 Nr. 6 BetrVG | Quellenklassifikation T1–T10: Hinweis zu standortbezogener Gefährdungsbeurteilung und Betriebsvereinbarung (fachlich zu prüfen) | nein, je Art eigene Norm zu prüfen |
| `server/lib/loeschregeln.mjs` | § 87 Abs. 1 Nr. 6 BetrVG | Rechtsgrundlagenverweis im S-9-Datenklassenkatalog (`FN-32`, fachlich zu prüfen) | nein, je Art eigene Norm zu prüfen |

## Nächste Schritte (Betreiber / Rechtsprüfung)
- Rechtsprüfung je Art (Betriebsrat, Personalrat, Mitarbeitervertretung) mit den passenden Normen; erst danach Wortlaute in der Oberfläche umstellen.
- Betriebseinstellung „Art der Vertretung“ (Datenmodell) als eigenes Paket; die gepinnten Oberflächendateien ziehen dabei Nachträge nach.

## W214: Betriebseinstellung „Art der Vertretung“ (dunkel)
Schalter `CENTRIC_VERTRETUNG_ART` (Vorgabe aus). Die Leitung (`org.edit`) legt `einstellungen.vertretungArt` fest (Betriebsrat, Personalrat, Mitarbeitervertretung); die Texte der
Anwendung folgen über `rollenName`/`vertretungText` (`src/lib/rollen.js`), ohne Festlegung und ohne Nachweis neutral „Arbeitnehmer-/Mitarbeitervertretung“. Reihenfolge: eigener
Rollenname, Einstellung, Nachweis (`mitbestimmungsnachweis.vertretung`), neutral. Schalter aus: Antwort, Texte und Rechte byte-gleich, eine gespeicherte Einstellung wird weder
ausgegeben noch durch die Planung oder den Rückschreibweg geändert; ausgenommen die Wiederherstellung einer Sicherung (`/api/wiederherstellen`),
die den Betrieb als Ganzes zurückspielt und den Wert damit auch bei Schalter aus setzt oder entfernt (genau eine Protokollzeile `vertretung-art`, Test `w214-nachtraege.test.js` G3).
Die Herkunft (`geaendertAm`, `geaendertVon`) sehen bei Schalter an alle Betriebsrollen (G1, festgeschrieben). Nur Anzeige: Kennung `betriebsrat`, Rechte und Preis bleiben. **Die Normzitate der Fachtexte bleiben „fachlich zu prüfen“; es werden keine Rechtsordnungen
gleichgesetzt und keine Rechtsentscheidung getroffen.** Karte: `src/app/vertretung-art.jsx` (bewusst außerhalb der inventarisierten Ordner); Mount in `src/App.jsx` über
`pruefungen/w214-nachtrag.mjs`. Protokoll: Ausgang `vertretung-art` (nur die Art; wer, steht im Kopf). Tests: `w214-vertretung-art*.test.js`.

**Vor dem Einschalten der Art Personalrat oder Mitarbeitervertretung:** Texte mit Normzitat (z. B. `src/module/betriebsrat-sicht.js`, `kern.jsx`, `vorgaben.jsx`,
`handbuch-inhalt.js`) laufen bewusst nie durch `vertretungText` (Wächter G4 in `w214-nachtraege.test.js`); die Zitate der BetrVG-Bestimmungen müssen vorher fachlich
geprüft und je Art getrennt werden (Personalrat und Mitarbeitervertretung folgen eigenem Recht). Keine Rechtsordnungen gleichsetzen; keine Rechtsentscheidung hier.
