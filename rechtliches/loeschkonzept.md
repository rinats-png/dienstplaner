# Aufbewahrungs- und Löschkonzept

**Status: ENTWURF — wird in der Anwendung nicht angezeigt, liegt aber im öffentlichen Repository.** Revision R3.7, Stand 2026-12-30 (R3.5: 2026-12-28, R3.4: 2026-12-22, R3.2: 2026-12-11, R3.1: 2026-12-10, R3: 2026-12-09, R2: 2026-11-07). KI-gestützt vorbereitet. Keine Rechtsberatung, kein Kanzleigutachten (interne Betreiberprüfung in eigener Verantwortung; Budget für freiwillige externe Prüfungen dauerhaft 0,00 €). Der Datenschutzlauf bleibt in diesem Stand auf `vorschau`; dieser Entwurf aktiviert nichts. Derzeit liegen nach Betreiberangabe (09.12.2026) keine echten Beschäftigtendaten vor; Angaben von Interessenten in Testzugängen und im öffentlichen Demobetrieb sind möglich. Die Matrix ist ein **Vorschlag zur Entscheidung**, keine geltende Frist. Gesetzliche Fristen sind nur genannt, wo die Norm am 2026-11-07 über amtliche Seiten gegengeprüft wurde (`rechtsquellen.md`); alle anderen Zellen tragen `[ZU_KLAEREN]`. Es werden keine Fristen erfunden.

## 1. Ist-Stand im Quelltext

Quelle: `server/lib/aufbewahrung.mjs`, `server/lib/datenschutzlauf.mjs`, `server/lib/aufraeumen.mjs`, `.env.example`.

- Je Betrieb einstellbare Fristen mit Voreinstellung: Plandaten 24 Monate, Stammdaten 6 Monate nach Austritt (danach Anonymisierung), Gründe (Abwesenheits-Freitexte) und Standortangaben 3 Monate. Zulässiger Einstellbereich 1 bis 600 Monate. Plan-, Zeit- und Stempeldaten haben eine harte Untergrenze von 24 Monaten.
- **Datenschutzlauf (`CENTRIC_DATENSCHUTZLAUF`): Modi `aus`, `vorschau`, `an`; die Voreinstellung ist `vorschau`.** In `vorschau` wird gerechnet, protokolliert und berichtet, aber nichts gelöscht. Rechtstexte dürfen eine automatische Löschung erst zusagen, wenn der Betreiber den Modus `an` für die Produktion belegt. [ZU_KLAEREN: B-14 Produktivmodus]
- Im Modus `an` löscht nur, was an einer **bestätigten** Löschregel hängt (`server/lib/loeschregeln.mjs`): Fristen der Plandaten, Stammdaten und Gründe mit automatischer Sicherung vor dem Schreiben (diese Vorlaufsicherung höchstens 7 Tage), alte Kalender-Termine (`feeddaten`), gesperrte Kalender-Altlinks. **Vorläufig und deshalb auch im Modus `an` nur gezählt:** Ausdünnen der In-App-Sicherungen nach Plan (20 neueste immer; je Tag eine für 14 Tage; je Woche bis 90 Tage; nichts älter als 90 Tage), Anwendungsprotokoll (30 Tage), Rückgängig-Daten des Planers, Anspruchsvermerke der Testbetriebe (12 Monate), Kürzel der Herkunft in der Nachfassliste der Selbststarts (30 Tage); Branchenmodul-, Lohn- und Übergabedaten folgen ihrem Regelstatus (heute ungeprüft). Ungültige Fristen eines Betriebs führen zum Überspringen mit Meldung, nie zu einer Ersatzfrist.
- Mit der Frist der Gründe entfallen Freitexte an Abwesenheiten, an Abwesenheitsanträgen („Anmerkung“; der Antrag bleibt) und an Fällen der Krankmeldung. Die Antwort der Leitung auf einen Antrag, Mitteilungen und Notrufnotizen sind davon nicht erfasst.
- **Ohne automatische Frist** (Stand Quelltext): Wünsche, Anträge (außer dem genannten Freitext), Mitteilungen, Notrufe (Liste auf 200 begrenzt), Aushänge.
- Änderungsübersicht („seit letztem Besuch“): je Person ein Stand der gesehenen Planzellen, 60 Tage ab dem Quittieren, gelöscht vom täglichen Aufräumlauf (`server/lib/aenderungsstand.mjs`).
- Das 30-Tage-Anwendungsprotokoll wird derzeit in keinem Modus regulär bereinigt (Regel AUFB-SPUR-01 vorläufig), nur gelegentlich beim Ansehen der Betreiberlage; Einträge können länger als 30 Tage liegen.
- Testbetriebe: Bereinigungslauf `CENTRIC_AUFRAEUMEN` (Voreinstellung an) löscht ausschließlich selbst angelegte reguläre Testbetriebe nach 30 Tagen Test plus 90 Tage Aufbewahrung (nur Grundtarif kostenlos), ohne Vertragsschluss (ausgewählte Pilotbetriebe: 60 Tage kostenlose Pilotphase auf gesonderter Vereinbarung, AVV vor Echtdaten). Selbststart, Registrierung und Demo sind standardmäßig aus. Produktionsstand am 10.12.2026 (geprüft): Demo an, Selbststart und Registrierung aus; Testbetriebe aus der Zeit des eingeschalteten Selbststarts sind noch gespeichert; der Demozugang führt in einen gemeinsamen Demobetrieb, dessen Eingaben für andere Besucher sichtbar sind. [ZU_KLAEREN: B-08 Speicherdauer dieser Eingaben und Testbetriebe]
- Wiederherstellung: Das Zurückspielen einer Sicherung schickt den Betrieb im Modus `an` erneut durch den Löschlauf. Ist der Modus nicht `an`, bringt eine ältere Sicherung bereits gelöschte Angaben zurück (im Quelltext als bewusste Grenze dokumentiert).
- restic-Sicherung, **Ist:** restic-Aufbewahrung 7 tägliche, 4 wöchentliche, 12 monatliche Stände laut Anleitung (`docs/BETRIEB-SICHERUNG.md`, `deploy/sicherung/sicherung-ausser-haus.sh`); laut Ist-Erhebung vom 03.12.2026 eingerichtet und täglich laufend (`docs/acc45/SICHERUNG-IST-2026-12-03.md`). Laut Konfigurationsprüfung vom 10.12.2026 lag das restic-Repository auf dem Produktionsserver selbst, nicht außer Haus (Abweichung zur älteren S3-/Object-Storage-Beschreibung in `docs/BETRIEB-SICHERUNG-KONZEPT.md` — tatsächlicher Produktivstand ist abschließend zu verifizieren, B-13). **Abweichung:** Die frühere Zusage „Sicherungskopien binnen 60 Tagen“ (AVV § 8, AGB § 11) und diese Aufbewahrung (bis rund 12 Monate) stimmen nicht überein. Die Betriebsanleitung wurde nicht geändert; entweder wird die Retention verkürzt oder die Zusage angepasst. [ZU_KLAEREN: Betreiberentscheidung; bis dahin keine Zusage.]
- Sicherung außer Haus, **Ziel (nach Freigabe, gilt noch nicht):** Variante 1 des Sicherungskonzepts (`docs/BETRIEB-SICHERUNG-KONZEPT.md`): restic höchstens 18 Tage (täglich 14, wöchentlich bis 18), alte Objektversionen am Speicherziel 5 Tage, In-App-Sicherungen 30 Tage, lokale Kopien 7 Tage, Rückwegkopien 14 Tage, Acronis-Sicherung des Servers höchstens 13 Tage. Damit wären gelöschte Daten in allen Sicherungskopien höchstens 60 Tage nach der Löschung enthalten. Werkzeuge liegen bereit, eingeschaltet ist nichts davon; bis zur Freigabe des Betreibers gilt allein das Ist. [ZU_KLAEREN: Freigabe Variante 1 (eigene Betreiberentscheidung, `docs/legal/BACKUP-AUFBEWAHRUNG-ENTSCHEIDUNG.md`); B-13 Acronis-Plan; Ausnahme Widerrufbuch.]
- Branchenmodul Wachbuch: Aufbewahrungsfrist nicht festgelegt. Der Löschlauf hält Wachbuch- und Objektberichtsdaten zurück, solange kein berechenbarer BewachV-Fristtyp hinterlegt ist (heute keiner), und meldet sie als zurückgehalten. Einträge werden nicht geändert; eine Korrektur wird als neuer Eintrag erfasst. Ausnahme: Auf Antrag einer betroffenen Person löscht die Leitung einzelne Einträge nach Art. 17 DSGVO über den Ausnahmeweg (in der Oberfläche bei ausgeschaltetem Modul); der Vorgang wird ohne Personenbezug protokolliert und bleibt auch nach einer Wiederherstellung wirksam.
- Sicherung beim Hoster: IONOS Cloud Backup (Acronis) sichert nach Betreiber-/Portalsichtung einen ausgewählten Ordner inkrementell und verschlüsselt (14 sichtbare Wiederherstellungspunkte; separat laut Portalsichtung 14 Tage Governance-Schutz). Daraus folgt weder eine verbindliche Löschfrist noch ein gesicherter Zeitpunkt für die endgültige Löschung; gelöschte Daten können darin bis zum Ablauf der Aufbewahrung enthalten sein. [ZU_KLAEREN: B-13 Genaue Speicher- und Replikatstandorte, Löschablauf, Vollständigkeit des Sicherungsumfangs und externe Wiederherstellungsprobe.]
- Zustellprotokoll (Mail/Push): 30 Tage laut Betriebsdokumentation (`CENTRIC_ZUSTELLPROTOKOLL_TAGE`), gelöscht nur, wenn `CENTRIC_DATENSCHUTZLAUF=an`; in `vorschau` wird nur gezählt.

## 2. Rechtlicher Rahmen (Grundsatz)

Speicherbegrenzung (Art. 5 Abs. 1 lit. e DSGVO) und Löschung (Art. 17 DSGVO) verlangen Fristen je Datenart und Zweck; gesetzliche Aufbewahrung und Rechtsverteidigung können Löschung begrenzen, müssen aber konkret begründet werden. Anonymisierung liegt nur vor, wenn auch über Kennungen, Pläne und Protokolle keine Zuordnung mit vertretbaren Mitteln mehr möglich ist; sonst bleibt es Pseudonymisierung.

Gegengeprüfte Normen:

- **§ 16 Abs. 2 ArbZG:** Aufzeichnung der über die werktägliche Arbeitszeit des § 3 Satz 1 hinausgehenden Arbeitszeit und Verzeichnis der Einwilligungen nach § 7 Abs. 7; „Die Nachweise sind mindestens zwei Jahre aufzubewahren.“ Das ist **keine** allgemeine 24-Monats-Frist für alle Planungs- und Personaldaten.
- **§ 21 BewachV:** Aufzeichnungen und Belege sind grundsätzlich bis zum Schluss des dritten auf die Entstehung folgenden Kalenderjahres aufzubewahren; für Verträge und bestimmte Beschäftigungsunterlagen gelten drei Jahre nach dem Schluss des Kalenderjahres, in dem Vertrag oder Beschäftigungsverhältnis endete. Die Norm spricht von „Aufzeichnungen“, nicht vom „Wachbuch“.
- **Arbeitszeiterfassung** (§ 3 Abs. 2 Nr. 1 ArbSchG, BAG 1 ABR 22/21): begründet die Erfassungspflicht, nennt aber keine Aufbewahrungsfrist; eine Frist für Zeiterfassungsdaten ist daher aus anderen Quellen und dem Zweck herzuleiten. [ZU_KLAEREN]

## 3. Löschmatrix — Vorschlag

Spalte „Ist“ nennt den Quelltext; „Vorschlag“ ist keine Entscheidung.

| Datenart | Ist (Quelltext) | Rechtliche Anknüpfung | Vorschlag / zu klären |
|---|---|---|---|
| Aufzeichnungen nach § 16 Abs. 2 ArbZG (Mehrarbeit, Verzeichnis § 7 Abs. 7) | Plandaten 24 Monate Untergrenze | mindestens zwei Jahre (geprüft) | Datenart im Datenmodell getrennt kennzeichnen; Frist ab Entstehung [ZU_KLAEREN: Fristbeginn] |
| Ist-Zeiten, Stempelereignisse, Korrekturen, Monatsabschluss | 24 Monate Untergrenze | Erfassungspflicht ohne eigene Frist; weitere Pflichten (z. B. Lohn- und Nachweisrecht) | [ZU_KLAEREN: Frist je Zweck, Entscheidung des Kunden als Verantwortlicher] |
| Übrige Planungsdaten (Dienstpläne, Wünsche, Tausch) | Dienstpläne 24 Monate; Wünsche und Tauschgesuche ohne automatische Frist | keine gesetzliche allgemeine Frist erkennbar | [ZU_KLAEREN: Zweck- und Nachweisbedarf, ggf. kürzer] |
| Stammdaten nach Austritt | 6 Monate, dann Anonymisierung | Erforderlichkeit je Datenart; Rückbezug zu noch aufbewahrten Plänen | Anonymisierungstest auf Wiederzuordenbarkeit; [ZU_KLAEREN: Frist] |
| Abwesenheits-Freitexte und Gründe | 3 Monate | Art. 9 möglich; Minimierung | möglichst gar nicht erfassen; Frist ist Produktregel, keine Rechtsfrist |
| Standortangaben der Stempelprüfung | 3 Monate (wie Gründe) | Verhaltenskontrolle; Erforderlichkeit | [ZU_KLAEREN: Frist, Zweck] |
| Schutzangaben (Minderjährigkeit, Mutterschutz, Schwerbehinderung) | im Stammdatensatz | Gesundheitsbezug möglich | [ZU_KLAEREN] |
| Anwendungsprotokoll mit Hash der Herkunft | 30 Tage vorgesehen; Regel vorläufig, keine regelmäßige Löschung | Sicherheitszweck, Erforderlichkeit | Frist als Produktregel; Roh-IP-Protokolle von Proxy und Hoster separat inventarisieren [ZU_KLAEREN: B-13] |
| Wachbuch-Einträge | keine Frist; Löschlauf hält zurück (kein BewachV-Fristtyp); einzelne Einträge nur über den Ausnahmeweg Art. 17 | Rechtsnatur je Eintrag; ggf. Aufzeichnung im Sinne § 21 BewachV, ggf. nur betriebliche Dokumentation | **getrennt von allen anderen Daten behandeln**; Fristtyp je Eintragsart und Ereignis (Entstehung, Vertragsende, Ende Beschäftigung) [ZU_KLAEREN: Fachabnahme, Kundenweisung] |
| BewachV-Aufzeichnungen und -Belege (Verträge, Beschäftigungsunterlagen) | gesondert, nicht in der Anwendung abgebildet | § 21 BewachV (geprüft) | Fristrechner nach Ereignis und Typ, nicht als pauschale Zahl |
| Objektberichte, Kontrollgänge | keine Frist | vertragliche Dokumentationspflicht, Beweisinteresse, Persönlichkeitsrechte Dritter | dokumentierte Kundenweisung [ZU_KLAEREN] |
| Zugangscodes, Konten, Sitzungen | Sitzung 12 h/30 min; Konten bis Löschung | Zweck | Löschung bei Wegfall der Berechtigung; Sperrung ersetzt keine Löschung |
| Zustellprotokoll Mail/Push | 30 Tage (nur im Modus `an`) | Nachweis und Fehlersuche | [ZU_KLAEREN: Erforderlichkeit] |
| Testbetriebe / Pilot | regulär: 30 Tage Test plus 90 Tage; Pilot: 60 Tage Pilotphase (gesonderte Vereinbarung) | keine gesetzliche Frist; Produktentscheidung | Erforderlichkeit der 90 Tage belegen [ZU_KLAEREN] |
| In-App-Sicherungen | Plan bis 90 Tage, 20 neueste immer; Regel vorläufig, kein Ausdünnen durch den Datenschutzlauf | Löschbarkeit und Wiederherstellung | Wirkung auf Löschansprüche dokumentieren |
| restic-Sicherung (liegt auf dem Produktionsserver); Sicherung außer Haus nur beim Hoster (Acronis) | Ist: 7 täglich, 4 wöchentlich, 12 monatlich (laut Anleitung); Ziel nach Freigabe: höchstens 18 Tage | Löschbarkeit gesichert gelöschter Daten | [ZU_KLAEREN: Einrichtung; Umgang mit Löschansprüchen in Sicherungen] |
| Rechnungen, Buchungsbelege, Geschäftsbriefe des Anbieters | nicht in der Anwendung | § 147 Abs. 3 AO: Bücher, Aufzeichnungen, Jahresabschlüsse 10 Jahre, Buchungsbelege 8 Jahre, sonstige Unterlagen 6 Jahre, Beginn mit Schluss des Kalenderjahres (§ 147 Abs. 4 AO); § 257 HGB entsprechend für Kaufleute; am 2026-12-11 abgerufen (`rechtsquellen.md`) | getrennt von Kundendaten; Einordnung der Belegarten je nach Steuerstatus (B-04, B-05) |
| Intelligence: Anbieter-Aufbewahrung & Import-Dateien | Google Gemini Developer API Paid Services (`gemini_generate`), **nicht live** (BE-02 `2026-12-24`: interne Kalkulation `apiBudget: 8 / 20 / 35 €` sowie `+4 €` Zusatzpaket; Altversion `2026-12-21`: `apiBudget: null`; `CENTRIC_KI_AVV_DATUM` nicht befüllt) | Minimierung, Zweckbindung; Betreiberentscheidung 28.12.2026 | **Google-Missbrauchsüberwachung: bis zu 55 Tage** (kein ZDR, **keine pauschale 7-Tage-Löschzusage** für Google Abuse Monitoring; ausschließlich Missbrauchserkennung/Policy-Durchsetzung); **optionale AI-Studio-Entwicklerlogs** (`GenerateContent`, `Interactions`) **AUS bzw. max. 7 Tage**; **kein Modelltraining (Paid Services)**. **CENTRIC-eigene Fristen bleiben unverlängert:** F7B-Originale sofort nach Übernahme löschen, höchstens **7 Tage** bei offenem Import, höchstens **24 h** bei Audit-Stichprobe (`55-F7B` & `58` bleiben strikt lokal ohne externe KI). |

## 4. Löschprozess (Soll)

1. Datenkategorien-Register mit Kategorie, Zweck, Quelle, Fristtyp, Startereignis, Mindest- und Höchstfrist, Rechtsquelle und Version, Kundenweisung, Ausnahme, Fachstatus.
2. Tagesläufe zunächst als Vorschau; Bericht ohne Klarnamen; Prüfung durch Betreiber und Kunde.
3. Kontrollierte Aktivierung (`an`) nach Freigabe; ein einziger Rechenweg für Vorschau und Löschung.
4. Fehler sichtbar protokollieren, keine Teilverschluckung; ungeprüfte Fachfelder nicht pauschal löschen.
5. Nach Wiederherstellung einer Sicherung Löschung erneut anwenden, bevor der Stand für Nutzer sichtbar wird.
6. Auskunfts- und Löschbegehren, gesetzliche Aufbewahrungsgründe und Sperrung getrennt dokumentieren.
7. Vertragsende: Ausgabe nach `data-act-wechsel-export.md`, dann Löschung nach Weisung; Abrechnungsdaten separat.

## 5. Abnahmetests

- RET-001: Aufzeichnung nach § 16 Abs. 2 ArbZG bleibt mindestens zwei Jahre erhalten.
- RET-002: BewachV-Aufzeichnung (Entstehung 01.01.2026, Regelfrist) wird nicht vor Ablauf des 31.12.2029 gelöscht; Sonderanknüpfungen an Vertrags- und Beschäftigungsende separat testen.
- RET-003: Gelöschte Freitextgründe erscheinen weder in API, Export, Auskunft, Audit noch nach Sicherungswiederherstellung.
- RET-004: Ungültige oder ungeprüfte Fachregel führt zu keiner Löschung, aber zu einem sichtbaren Fehler.
- RET-005: Modus `vorschau` verändert kein Byte des Bestands.
- RET-006: Test-, Demo- und Echtbetrieb werden nie in einem Lauf verwechselt.
- RET-007: Wiederherstellung bringt gelöschte Gesundheits- und Austrittsangaben nicht dauerhaft zurück.
- RET-008: Anbieterwechsel-Export und Vertragsende-Löschung kollidieren nicht.
