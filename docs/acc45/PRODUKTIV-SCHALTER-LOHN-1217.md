# Produktivschalter Lohn, Kalender/Zeit, Konto/Zugang, Registrierung/Onboarding (Stand 17.12.2026)

Prüfung der abgeschalteten Produktfunktionen der vier Gruppen auf technische Einsatzbereitschaft. Grundlage: der tatsächliche
Code (`server/lib/schalter.mjs`, Handler, Oberfläche), `docs/acc45/RELEASE-SCHALTER.json`, `docs/acc45/RELEASE-UNFERTIG.json`,
`docs/BETRIEBSHANDBUCH.md` und die Prüfungen unter `pruefungen/`. Kein Produktionszugriff, kein Deployment. Aktiviert wird
ausschließlich über die Umgebung der Produktion (`.env`), nicht über Release-Vorlagen; jeder Schalter gilt nur bei genau `true`
(Ausnahmen: `CENTRIC_MAILBESTAETIGUNG`, `CENTRIC_ZEITMODELL`, `CENTRIC_KONTOWIEDERHERSTELLUNG`, siehe `NICHT_BOOLESCHE_SCHALTER`).

Maßstab der Entscheidung. AKTIVIEREN nur, wenn die Funktion vollständig verdrahtet ist (Server, Speicherung, Rechte, Oberfläche),
ihre Prüfungen mit gesetztem Schalter grün sind und keine offene Voraussetzung besteht: kein anderer, nicht aktivierter Schalter,
keine rechtliche Sperre, kein externer Anbieter ohne Nachweis, keine Datenmigration oder Betreiberentscheidung mit Stichtag in der
Zukunft, keine zu schwächende Sicherheitsgrenze. Sicherheits-, Berechtigungs-, Datenschutz- und Rechtsmechanismen bleiben
unverändert; eine rechtliche Freigabe wird nicht vorgetäuscht (der Rechtstextstand `FREIGEGEBENER_STAND` bleibt `null`).

## Ergebnis in Kürze

Aktiviert werden können sechs Schalter: `CENTRIC_LOHNARTEN_EDITOR`, `CENTRIC_LOHN_MEHRARBEIT_WAHL`, `CENTRIC_LOHN_ZUSCHLAGSBASIS`,
`CENTRIC_LOHN_KLAERUNG`, `CENTRIC_TARIFWECHSEL_ZUSTIMMUNG` (sichtbare Wirkung) und `CENTRIC_SELBSTSTART_PERSONENGEBUNDEN`
(vorbereitend, ohne sichtbare Wirkung, solange die öffentliche Anlage geschlossen ist). Alle übrigen 21 bleiben aus; jeder mit einem
konkreten, im Code oder in der Betreiberentscheidung belegten Grund.

## Tabelle

Rollen: Leitung = Recht `org.edit` (Lohnexport, Betrieb); Betreiber = Betreibersitzung mit zweitem Faktor.

### Lohn

| Schalter | Entscheidung | Wirkung für Nutzer (Menüpfad, Rolle) | Grund |
|---|---|---|---|
| `CENTRIC_LOHNARTEN_EDITOR` | AKTIVIEREN | Prüfung → Abrechnungsdaten → Reiter „Lohnausgabe“, Karte „Lohnarten des Betriebs“: Lohnarten mit Quelle (Pflicht), Gültigkeit und Änderungsverlauf bearbeiten (Leitung). Prüfung → Abrechnungsdaten → Reiter „Zuschläge“: Zuschlagsregeln mit Quelle, „gültig ab“ und Verlauf (Leitung). Der Verlauf wird nur vom Server geschrieben. | Server (`POST /api/lohnarten`, `/api/zuschlagsregeln`), Speicherung, Rechte (Recht wie der Lohnexport), Sicherungs-Wiederherstellung und Oberfläche sind verdrahtet; 463 Prüfungen der Lohn-, Tarif- und Zuschlagsgruppe grün bei gesetztem Schalter. Bestehende Werte bleiben, Startwerte sind als „keine Vorgabe“ gekennzeichnet. |
| `CENTRIC_LOHN_MEHRARBEIT_WAHL` | AKTIVIEREN (Voraussetzung `CENTRIC_LOHNARTEN_EDITOR`, mitgenommen) | Im Lohnarten-Editor wählt die Leitung für Lohnart 1200 „Kontostand“ (Vorgabe) oder „Zuwachs“. Der Abschluss friert die Wahl ein; abgeschlossene Monate behalten ihre Form. | Wahlweise, Vorgabe bleibt der Kontostand; Zuwachs rechnet Ist minus Soll des Monats. Prüfungen `lohn-mehrarbeit-w9`, `lohnvorbereitung-http-w9` grün. |
| `CENTRIC_LOHN_ZUSCHLAGSBASIS` | AKTIVIEREN | Abrechnungsdaten → „Lohnausgabe“, Karte „Zuschlagsbasis“: je Zuschlagsart Anwesenheit (Vorgabe), Arbeitszeit (Pause anteilig, Annahme ausdrücklich genannt) oder Tarif (nur mit Quelle und Fundstelle); Leitung ändert, Leitung und Planung sehen. | Opt-in je Betrieb, Vorgabe unverändert (Anwesenheit); Basis wird beim Abschluss eingefroren; `zuschlagsbasis-w9` und `lohnvorbereitung-http-w9` grün. Die Ausgabe bleibt wie der Lohnexport insgesamt als vorläufig gekennzeichnet (Prüfung durch eine Lohnstelle im Pilot, kein DATEV-Versprechen). |
| `CENTRIC_LOHN_KLAERUNG` | AKTIVIEREN (Oberfläche in diesem Stand ergänzt) | Prüfung → Abrechnungsdaten → Reiter „Stempelbefunde“, Zeile „Klärung der Lohnzeilen“ unter der Korrektur (Leitung, nur abgeschlossener Monat): Klärungsvorgang eröffnen, Vermerke anfügen, mit Ergebnis „geklärt“ oder „nicht klärbar“ schließen (je 20 bis 500 Zeichen). Eröffnen nur, wenn der Server einen Anlass feststellt. Der Vorgang dokumentiert nur; Stunden, Zeilen und Export bleiben unverändert. | Server und Anzeige in der Lohnausgabe waren vorhanden, die Bedienung fehlte. Ergänzt: `src/ansichten/monatsklaerung.jsx`, Merker `lohn.klaerung` im Bestand, Test `pruefungen/monatsklaerung-oberflaeche.test.js`; Server-Prüfungen `lohnvorbereitung-http-w9` grün. |
| `CENTRIC_LOHN_ZWEITE_FREIGABE` | NICHT | – | Betreiberentscheidung 01.01.2027 (Variante C, ersetzt 04.12.2026 09:00 Nr. 1 und 04.12.2026 Nr. 8): Das Vier-Augen-Prinzip beim ersten Lohnexport verwaltet jeder Betrieb selbst (Lohnabrechnung → „Lohnabrechnung und Freigaben“, `POST /api/lohnfreigabe-vieraugen`), ohne Vorankündigungsfrist und ohne Betreiberweg; es wirkt für neue Abschlussvorgänge ab dem gewählten Zeitpunkt, nie rückwirkend; `CENTRIC_LOHN_FREIGABE_STANDARD_AB` ist ohne Wirkung. Der Einzelschalter würde für alle Betriebe und Monate sofort gelten und Betriebe mit nur einer Leitung beim ersten Lohnexport sperren. |
| `CENTRIC_LOHN_STORNO` | NICHT | – | Teil desselben Standardbündels (Storno und Neubuchung), Stichtag und Einführung je Betrieb wie oben; der Einzelschalter umginge den Stichtag. |
| `CENTRIC_LOHN_FOLGEMONATE` | NICHT | – | Teil desselben Standardbündels (Kennzeichnung veralteter Folgemonate); schreibt Vermerke in bereits exportierte Monate und legt bei Korrekturen Kontostände ab; „keine rückwirkenden Änderungen“, Stichtag in der Zukunft. |
| `CENTRIC_LOHN_FREIGABE_PERSON` | NICHT | – | Einzelrecht für die zweite Freigabe; ohne aktive zweite Freigabe (siehe oben) ohne Nutzen. Vergabe in Betrieben mit einer Leitung braucht nach Entscheidung 04.12.2026 11:00 Nr. 1 eine Betreiberfreigabe mit unabhängig geprüfter Personenidentität; „keine Aktivierung vor vollständiger Prüfung“. |
| `CENTRIC_LOHN_AUSNAHME_GESETZLICH` | NICHT | – | Ausnahme zur zweiten Freigabe (nur gesetzliche Berichtigungen); setzt die zweite Freigabe voraus; Entscheidung Nr. 8 verlangt vor Aktivierung eine gesonderte sicherheitliche und fachliche Prüfung. |
| `CENTRIC_TARIFWECHSEL_ZUSTIMMUNG` | AKTIVIEREN | Betreiber → Mandanten → Karte des Mandanten, Tarifwechsel-Formular statt der Tarifauswahl: Zieltarif der aktuellen Preisversion, Bezug auf die Zustimmung des Kunden, wirksam frühestens ab dem Folgemonat (höchstens zwölf Monate), Code aus der Authenticator-App. Der Betreiber-Schreibweg ändert den Tarif dann nicht mehr (422). Der Verlauf liegt in der Sicht von Betreiber und Leitung (`billing.view`). | Verschärft die Tarifänderung (zweiter Faktor, Zustimmungsbezug, keine Rückwirkung); keine Zahlung, keine Buchung. Ohne Verlauf gilt der vereinbarte Tarif wie bisher, keine Migration. Prüfungen `w85-f2-tarifwechsel`, `w89-tarifwechsel-konsole`, `v4-3b-betreiber`, `selbstbuchung-1213` grün bei gesetztem Schalter. Betreiber-Werkzeuge, die den Tarif per Schreibweg setzen, müssen danach den neuen Weg nehmen. |

### Kalender/Zeit

| Schalter | Entscheidung | Wirkung für Nutzer | Grund |
|---|---|---|---|
| `CENTRIC_ZEITMODELL` (nur Wert `2`) | NICHT | – | Neue Stempel tragen dauerhaft das Zeitmodell 2, Stempel sind unveränderlich. Danach darf kein älteres Bild aktiv oder als Rückweg gelistet werden (Rücksprungsperre), `CENTRIC_ZEITMODELL_SEIT` muss mit dem ersten Einschalten gesetzt werden, dazu Kollisionsscan, unabhängiges Review und Staging-Lauf (`RELEASE-UNFERTIG.json`, `zeitmodell-2`). Das widerspricht dem Rückweg der Auslieferung und ist nicht umkehrbar. |
| `CENTRIC_ZEIT_PLAUSIBILITAET` | NICHT | – | Wirkt nur an Stempeln mit Zeitmodell 2 (siehe oben). Technische Einrichtung im Sinne von § 87 Abs. 1 Nr. 6 BetrVG: Beteiligung der Vertretung und rechtliche Klärung stehen aus. |
| `CENTRIC_BERICHTIGUNG_NACHTRAG` | NICHT | – | Berichtigung nach Art. 16 DSGVO für Daten ausgeschalteter Branchenmodule: Betreiberentscheidung F9 setzt die Datenschutzprüfung vor die produktive Freigabe. Zudem ist das Ausschalten nach der Freigabe nicht vorgesehen (gespeicherte Nachträge würden still unwirksam). |
| `CENTRIC_KALENDER_UMSTELLUNG` | NICHT | – | Ohne Stichtag je Betrieb würde der Hinweis in den Einstellungen Altlink-Inhabern eine Umstellung ankündigen, deren Datum nicht feststeht. Der Stichtag je Betrieb ist eine Betreiberdatenentscheidung (im Code frühestens `2026-12-25`, `NEU-3B`; historisch `01.02.2027`, Betriebe rechtzeitig informieren). |
| `CENTRIC_KALENDER_UMSTELLUNG_BETRIEBE` | NICHT | – | Liste `<raum>/<betrieb>=JJJJ-MM-TT` frühestens `2026-12-25` (`NEU-3B`, `24.12.2026`; historisch `2027-02-01`): Stichtage, Betriebe und Daten legt der Betreiber fest. Wirkt nur mit `CENTRIC_KALENDER_UMSTELLUNG`. |
| `CENTRIC_SCHICHTMODELL_WIRKUNG_BETRIEBE` | NICHT | – | Setzt `CENTRIC_SCHICHTMODELL_WIRKUNG=true` samt Stichtag `…_AB` voraus (nicht in dieser Gruppe, nicht aktivierbar: offene Entscheidungen P2-24 b, P2-29 bis P2-31 laut `RELEASE-UNFERTIG.json`). Ohne sie wirkt die Liste nirgends. |

### Konto/Zugang

| Schalter | Entscheidung | Wirkung für Nutzer | Grund |
|---|---|---|---|
| `CENTRIC_EINLADUNG_NACHWEIS_OHNE_GESAMT` | NICHT | – | Entfernt eine Sicherheitsgrenze (installationsweite Gesamtgrenze der Nachweisversuche beim Ausstellen von Einladungen); Sicherheitsmechanismen bleiben unverändert, eine Abschwächung ist kein Produktschalter. |
| `CENTRIC_MAILBESTAETIGUNG` (`angebot`) | NICHT | – | Braucht den externen Mailweg. SMTP-Anmeldung ist belegt (`docs/CENTRIC-STAND.md`), ein Zustellnachweis und die DNS-Einträge SPF, DKIM, DMARC der Absenderdomain sind nicht dokumentiert (laut Betreiberbeschluss zur Mailbestätigung gehören beide Nachweise vor das Einschalten). Aktivierbar als Übergangsstufe `angebot`, sobald der Betreiber eine Testzustellung an eine eigene Adresse und die DNS-Einträge bestätigt (Pfeffer ist Pflicht); `pflicht` erst nach gemessener Bestätigungsquote. |
| `CENTRIC_ABLOESEBUCH` | NICHT | – | Mit `true` ist das Konto-Widerrufbuch ein einzelner Ausfallpunkt für jede Anmeldung mit zweitem Faktor (503, wenn nicht prüfbar). Voraussetzung ist die stündliche Buchsicherung auf dem Server samt `CENTRIC_WIDERRUFBUCH_SICHERUNG_STATUS` (`docs/BETRIEBSHANDBUCH.md` 5.2); ohne sie sperrt der Schalter alle zweiten Faktoren. Das ist eine Betriebs- und Geschützte-Pfade-Frage und von hier nicht prüfbar. |
| `CENTRIC_KONTOWIEDERHERSTELLUNG` (Wert `1`) | NICHT | – | Verlangt `CENTRIC_ABLOESEBUCH=true` (Schalterlogik: sonst geschlossen) und laut Betreiberbeschluss zur Kontowiederherstellung die Erfüllung von WR-4/WR-5, die unabhängigen Reviews, Mailzustelltests und das Verfahren für Betriebe mit einer Leitung (`docs/acc45/SCHALTERPLAN.md`, Z10). |
| `CENTRIC_KONTOWIEDERHERSTELLUNG_VERTRETUNG` | NICHT | – | Wirkt nur zusammen mit `CENTRIC_KONTOWIEDERHERSTELLUNG=1`. |
| `CENTRIC_KI_BR_PAUSE` | NICHT | – | Neues Schreibrecht des Betriebsrats; produktive Rechte und Wiederaktivierungsregeln erst nach rechtlicher Prüfung (Entscheidung P2-8, `RELEASE-UNFERTIG.json`, `ki-betriebsrat-pause`). |

### Registrierung/Onboarding

| Schalter | Entscheidung | Wirkung für Nutzer | Grund |
|---|---|---|---|
| `CENTRIC_SELBSTSTART` | NICHT | – | Rechtliche Sperre im Code: Die öffentliche Anlage bleibt auch bei gesetztem Schalter geschlossen, solange `FREIGEGEBENER_STAND` (`server/lib/einwilligung.mjs`) `null` ist (SELBSTSTART-1, Option B). Der Wert ist die rechtliche Freigabe der Rechtstexte; er wird nicht gesetzt. Ein Setzen des Schalters allein hätte keine Wirkung. |
| `CENTRIC_SELBSTSTART_PERSONENGEBUNDEN` | AKTIVIEREN (vorbereitend) | Keine sichtbare Wirkung, solange der Selbststart geschlossen ist. Später: `POST /starten` legt nur die Leitungsperson an und gibt genau einen, an sie gebundenen Code aus; weitere Personen lädt die Leitung ein (Menü Personal → Einladungen, Leitung). | Entscheidung KENNUNG-E-5 Option A; schränkt nur ein (weniger Codes), öffnet nichts. Prüfungen `b3-3-selbststart-personengebunden`, `w74-selbststart-modus`, `starten`, `selbststart-*` grün bei gesetztem Schalter. |
| `CENTRIC_PUBLIC_REGISTRATION` | NICHT | – | Gleiche rechtliche Sperre (`FREIGEGEBENER_STAND = null`) für `/api/registrierung*`, Bestätigen, Passwort und Testbetrieb am Konto; Selbstregistrierung bleibt für die Öffentlichkeit gesperrt. |
| `CENTRIC_KONTAKTFORMULAR` | NICHT | – | Rechtsfreigabe der Datenschutzerklärung zum Formular offen (`docs/legal/KONTAKTFORMULAR-DATENSCHUTZ-ENTWURF.md`); die Website nutzt noch `mailto` (Umstellung nur über `CENTRIC_WEBSITE_KONTAKT=server`), `CENTRIC_KONTAKT_POSTFACH` ist nicht gesetzt (sonst 503). |
| `CENTRIC_DATENSCHUTZLAUF` | NICHT (Vorgabe `vorschau` bleibt) | – | `an` löscht nach Fristen: destruktiv, Fristen rechtlich zu prüfen, Betreiberentscheidung offen. `vorschau` rechnet und berichtet bereits; es ist kein Eintrag nötig. |

## Onboarding für autorisierte synthetische Testunternehmen

Befund. Die Strecke Registrierung, Bestätigung per Mail, erstes Passwort, Anmeldung, Konto-Testbetrieb, zweiter Faktor am Konto,
Wiederherstellungscodes, Passwort vergessen ist technisch vollständig gebaut und in `pruefungen/onboarding-strecke.test.js`
Ende zu Ende gegen die Mail-Attrappe belegt (dazu `registrierung*`, `konto-*`, `passwort-zuruecksetzen`, `registrierung-bereit`).
Für die Öffentlichkeit ist sie nur durch zwei Verschlüsse geschlossen: der Schalter und der Rechtstextstand. Der zweite ist die
rechtliche Freigabe der AGB und Datenschutzerklärung; ohne sie darf kein Konto mit Zustimmung zu Texten entstehen, die niemand
freigegeben hat. Deshalb wurde kein Umgehungsweg (Testadressenliste, Teststand im Code) gebaut: Das wäre eine Abschwächung des
Rechtsmechanismus und mit dem Auftrag, keine Freigabe vorzutäuschen, nicht vereinbar. Die Kombination `CENTRIC_SELBSTSTART_PERSONENGEBUNDEN`
mit Leitungscode regelt nur, was nach dem Öffnen entsteht, sie öffnet nichts.

Was ein Tester heute tun kann, ohne dass die Öffentlichkeit etwas offen vorfindet:

1. Betreiber legt das synthetische Unternehmen an: Betreiber → „Neuer Mandant“ (Betreibersitzung mit zweitem Faktor) oder `/einrichten`
   mit dem Verwalterschlüssel; für Testläufe mit Beispieldaten `werkzeug/pilot-seeds.mjs` (nur in Testumgebungen). Es entstehen ein
   Betrieb und personengebundene Zugangscodes (Leitung, Planung, Beschäftigte). Die Codes gibt der Betreiber nur über einen privaten
   Kanal weiter, nie in Tickets, Berichten oder dem Repository.
2. Tester (Leitung) meldet sich mit dem Leitungscode an, richtet den zweiten Faktor ein (Ersteinrichtungscode, Authenticator-App,
   Wiederherstellungscodes) und lädt weitere Personen ein (Personal → Einladungen, `POST /api/einladung`). Die Einladung
   wird der Person als Link oder Code übergeben, sie löst sie ein und erhält ihren Zugangscode; dafür ist kein Mailversand nötig.
3. Beispieldaten, Dienstplan, Stempeln, Monatsabschluss und die oben aktivierten Lohnfunktionen sind darin voll nutzbar.
4. Die Konto-Strecke (E-Mail, Passwort, Testbetrieb je Postfach, Passwort zurücksetzen) lässt sich nur in einer isolierten Umgebung
   prüfen: `pruefung:registrierung-http` und `onboarding-strecke` (Mail-Attrappe im Arbeitsspeicher, kein Netz) oder der Browserlauf
   `e2e/schalter-lauf.mjs` über `werkzeug/isoliert.sh` mit lokalem SMTP-Empfänger; dort öffnet nur der Prüfprozess den Rechtstextstand
   (`pruefungen/hilfen/anlage-offen.mjs`, wirkt nur unter vitest).

Mail-Wege.
- Ohne Mailkonfiguration arbeitet der Versand im Trockenlauf (nichts geht hinaus, Erfolg „trocken“); beim Kontaktformular gilt das in der Produktion als Fehler.
- Mail-Attrappe: nur in Prüfungen (`pruefungen/hilfen/mail-attrappe.mjs`) und im lokalen SMTP-Empfänger von `e2e/schalter-lauf.mjs`.
- SMTP (`CENTRIC_MAIL_WEG=smtp`): echter Versand. Test- und Demoräume (`t-…`, `demo-…`, selbst angelegte Betriebe) versenden keine Mail,
  solange `CENTRIC_TESTRAUM_MAIL` nicht `ja` ist; mit `ja` höchstens 20 je Raum und Tag und 200 insgesamt.

Was fehlt, damit Tester die Konto-Strecke auf einer echten Instanz nutzen können (Betreiberentscheidung, nicht vorweggenommen):
entweder die rechtliche Freigabe der Texte (`FREIGEGEBENER_STAND` mit Auslieferung) oder die ausdrückliche Entscheidung für eine
getrennte, als Test gekennzeichnete Instanz ohne Echtdaten mit eigenem, sichtbar nicht freigegebenem Teststand und Mail-Attrappe.
Beides ändert einen Rechtsmechanismus und liegt deshalb beim Betreiber.

## Prüfungen

- Tests mit gesetzten Schaltern (`CENTRIC_LOHNARTEN_EDITOR`, `CENTRIC_LOHN_MEHRARBEIT_WAHL`, `CENTRIC_LOHN_ZUSCHLAGSBASIS`,
  `CENTRIC_LOHN_KLAERUNG`, `CENTRIC_TARIFWECHSEL_ZUSTIMMUNG`, `CENTRIC_SELBSTSTART_PERSONENGEBUNDEN` zugleich in der Umgebung):
  alle Dateien, die einen der Namen nennen, dazu die Dateien zu Preisen, Tarifen, Zuschlagsregeln, Lohnarten und zum Selbststart:
  grün (zuletzt 7 + 5 Dateien nach Korrektur, zuvor 69 von 76 und 45 von 49 Dateien).
- Prüfungen, die den ausgeschalteten Zustand festhalten, lasen ihn bisher aus der Umgebung und schlugen bei gesetztem Schalter an
  (zwölf Dateien). Sie beginnen jetzt ohne diese Schalter (`pruefungen/hilfen/ohne-produktschalter.mjs`, in `lohnvorbereitung-http-w9`
  ein `beforeEach`). Erwartungen unverändert, nichts abgeschwächt.
- Neu: `pruefungen/monatsklaerung-oberflaeche.test.js` (in `pruefung:lohnvorbereitung`). `tsc` und `eslint` ohne neue Befunde.
- Nicht gelaufen: Gesamtlauf, Browserläufe (Auflage).

## Betrieb

- Setzen in der Produktions-`.env`, Container neu erzeugen. Zurücknehmen: Zeile entfernen. Gespeicherte Angaben (Lohnarten mit Quelle,
  Zuschlagsbasis, Klärungsvorgänge, Tarifverlauf) bleiben dabei im Bestand und werden nicht gelöscht.
- Clients neu laden, damit die Oberfläche den Merker `lohn.klaerung` und die Editoren kennt.
- Der Schalterstand in `docs/CENTRIC-STAND.md` (von Tests gepinnt) und die Klassen in `docs/acc45/RELEASE-SCHALTER.json` bleiben
  unverändert; die Aktivierung gehört in die Produktions-`.env`, nicht in eine Release-Vorlage (geschützter Pfad `deploy/`).

## Zeilen für die Produktions-`.env`

```
CENTRIC_LOHNARTEN_EDITOR=true
CENTRIC_LOHN_MEHRARBEIT_WAHL=true
CENTRIC_LOHN_ZUSCHLAGSBASIS=true
CENTRIC_LOHN_KLAERUNG=true
CENTRIC_TARIFWECHSEL_ZUSTIMMUNG=true
CENTRIC_SELBSTSTART_PERSONENGEBUNDEN=true
```
