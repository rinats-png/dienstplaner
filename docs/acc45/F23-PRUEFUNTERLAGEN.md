# F23: Prüfunterlagenpaket für die externe rechtliche Prüfung

Stand: 06.12.2026 (am selben Tag gegen Code und Entscheidungen abgeglichen) · W212 Teil 2 · Grundlage: Betreiberentscheidung `ENTSCHEIDUNG-BETREIBER-2026-12-06.md` (F23, N-05 bis N-11).

**Dieses Dokument beantwortet keine Rechtsfrage.** Es beschreibt Gegenstand, Sachverhalt und technischen Ist-Stand, damit eine
qualifizierte externe Stelle (z. B. Fachanwältin oder Fachanwalt für Arbeitsrecht, Datenschutzberatung) prüfen kann. Alle Fälle
unten sind **offen**. Wo „gebaut“ steht, ist die Technik gemeint, nicht eine rechtliche Freigabe. Die Beauftragung nimmt der
Betreiber vor; dieses Paket beauftragt niemanden und löst keine Kosten aus.

## 1. Gegenstand

CENTRIC ist eine Dienstplanungs-Software (Mandanten: Betriebe der Pflege, Klinik, Rettung, Sicherheit, Gastronomie u. a.). Sie plant
Schichten, erfasst Ist-Zeiten, prüft Arbeitszeitregeln nach dem Arbeitszeitgesetz (ArbZG) und schützt besondere Personengruppen
(JArbSchG, MuSchG). Die Software gibt keine Rechtsauskunft; ihre Texte sagen „nach hinterlegter Ausnahme“, nie „zulässig“.
Die Prüfung soll klären, welche Ausnahmen, Fristen und Löschwirkungen die Software später überhaupt abbilden darf.

Nichts davon ist produktiv aktiv. Alle hier genannten Funktionen sind entweder nicht gebaut oder hinter Umgebungsschaltern
abgeschaltet (Standard: aus). Eine Ausnahme von Prüfregeln ist nirgends aktiviert.

Quellen im Repository (zum Mitlesen): `docs/acc45/KONZEPT-ARBEITSZEIT-AUSNAHMEN.md` (Abschnitt 5.3), `docs/acc45/A7-R-FAELLE.md`,
`pruefungen/w203-arbeitszeit-r-faelle.test.js` (synthetische Fälle). Fassungen und Fundstellen aller Normen sind an der
Primärquelle zu prüfen; die Normnennungen unten sind Arbeitshinweise des Betreibers, keine Feststellungen.

## 2. Die elf offenen Prüffälle (R-1 bis R-10 und ein Befund)

Je Fall: Sachverhalt (was der Code heute mit synthetischen Daten tut), technische Umsetzung, Prüffragen. Die Fälle „heute“ sind
in den Tests festgeschrieben, damit eine spätere Ausnahmeregel sichtbar abweicht.

### R-1 Betriebsart und § 5 Abs. 2 ArbZG
- Sachverhalt: Für Pflege, Klinik, Rettung und Sicherheit gibt es eine Einstellung der Ruhezeit (z. B. 10 h). Bei 10 h Ruhe
  zwischen einem Spätdienst (bis 20 Uhr) und einem Frühdienst (ab 6 Uhr) gilt wirksam trotzdem 11 h; das Ergebnis ist „unter“, also
  ein Verstoß.
- Umsetzung: `regelwerk.mjs` (`ruhezeitLage`, `ruhezeitVerletzt`). Keine Betriebsart ist als Ausnahme hinterlegt.
- Prüffragen: Welche Betriebsarten fallen unter § 5 Abs. 2 ArbZG (Krankenhaus, stationäre und ambulante Pflege, Betreuung,
  Rettungsdienst, weitere)? Wie wird die Zugehörigkeit des Betriebs belegt (Selbsterklärung, Nachweis, Branchenschlüssel)?

### R-2 Ausgleich einer Verkürzung
- Sachverhalt: 10 h Ruhe, danach 24 h Ruhe. Der erste Abstand bleibt ein Verstoß; es gibt kein Ausgleichsmodell.
- Umsetzung: kein Datenmodell (Kommentar in `regelwerk.mjs`).
- Prüffragen: Wie wird eine Verkürzung ausgeglichen (welche andere Ruhezeit, auf welchen Mindestwert, in welcher Form)?

### R-3 Frist des Ausgleichs
- Sachverhalt und Umsetzung wie R-2.
- Prüffragen: Kalendermonat oder vier Wochen? Besteht ein Wahlrecht, und darf der Betrieb die Frist festlegen?

### R-4 Deckungswirkung einer verlängerten Ruhezeit
- Sachverhalt und Umsetzung wie R-2.
- Prüffragen: Deckt eine verlängerte Ruhezeit genau eine Verkürzung, unabhängig von deren Umfang, oder anteilig?

### R-5 Tarifliche Abweichung nach § 7 Abs. 1 Nr. 3 ArbZG
- Sachverhalt: Eine Einstellung der Ruhezeit von 9, 10 oder 10,5 h wird beim Neuschreiben abgewiesen. Ein gespeicherter Altwert 9
  gilt als 11 h.
- Umsetzung: `ruhezeitEinstellungFehler`, `bestandRuhezeitFehler`, `ruhezeitLage`.
- Prüffragen: Untergrenze, Voraussetzungen und Ausgleichszeitraum einer tariflichen Abweichung; wie bei Altbestand zu verfahren ist.

### R-6 Tarifbindung und § 7 Abs. 3 ArbZG
- Sachverhalt: Eine Zuschlagsbasis „tarif“ ohne Beleg wird abgewiesen. Seit W206 gibt es am Betrieb das Merkmal `tarifbindung`
  (gebunden nur mit Art, Bezeichnung, Fundstelle und Gültigkeit). Es hat keine Wirkung auf Prüfungen.
- Umsetzung: `zuschlagsbasis.mjs`, `tarifbindung.mjs`.
- Prüffragen: Dürfen nicht tarifgebundene Arbeitgeber tarifliche Regelungen nach § 7 Abs. 3 ArbZG übernehmen? Welcher Nachweis
  genügt, und wann ist die Wirkung zu sperren?

### R-7 Rufbereitschaft (§ 5 Abs. 3 ArbZG, FN-19)
- Sachverhalt: Die Dienstform „Ruf“ zählt nicht zur Ruhezeitprüfung. Ein Rufmerker ohne Form wird abgewiesen. Inanspruchnahmen
  wirken heute nicht auf die Ruhezeit.
- Umsetzung: `ruhezeitAusgenommen`, `rufmerkerOhneForm`, `engine/befunde.mjs`.
- Prüffragen: Wie wirken Inanspruchnahmen während der Rufbereitschaft auf die Ruhezeit in Krankenhäusern?

### R-8 Bezugszeitraum nach § 3 ArbZG
- Sachverhalt: 24 Wochen Montag bis Samstag zu je 10 h ergeben 144 Werktage und 1440 h gegenüber 1152 h; Überhang 288 h. Eine
  Einstellung von 60 Wochen wird ohne Obergrenze übernommen.
- Umsetzung: `ausgleichszeitraum`, `AUSGLEICH_WOCHEN`, `src/lib/fachlogik.js` (`ausgleichPruefen`).
- Prüffragen: Sechs Kalendermonate oder 24 Wochen? Tarifliche Verlängerung (§ 7 Abs. 1 Nr. 1 ArbZG) und eine Obergrenze der
  Einstellung?

### R-9 Beteiligung der Mitbestimmungsvertretung
- Sachverhalt: Eine Änderung der Einstellung von 11 auf 12 h wird nur auf den Wert geprüft; es gibt keinen Beteiligungsschritt.
- Umsetzung: `bestandRuhezeitFehler`.
- Prüffragen: Ob und wie ist die Vertretung bei Einführung und Anwendung einer Ausnahme zu beteiligen (benannt ist § 87 Abs. 1
  Nr. 2 BetrVG)? Was gilt für Betriebe mit anderer Vertretungsform (siehe Abschnitt 3, N-09 d)?

### R-10 Verhältnis zu Schutzgesetzen
- Sachverhalt: Jugendliche (16) im Nachtdienst, Mutterschutz im Nachtdienst ohne Einwilligung und Jugendliche mit 9 h Dienst werden
  hart geprüft (JArbSchG § 14, MuSchG § 5, JArbSchG § 8), unabhängig von der Einstellung.
- Umsetzung: `schutzpruefung.mjs` (`schutzBefunde`).
- Prüffragen: Bestätigung, dass Ausnahmen nach ArbZG diese Schutzgesetze nie lockern und dass die Ausschlussvoraussetzungen
  („nichtFuer“) dafür genügen.

### Befund W203 (kein R-Punkt, zur Entscheidung): Freizeit Jugendlicher nach § 13 JArbSchG
- Sachverhalt: Die Ruhezeitprüfung kennt keine eigene Grenze für Jugendliche; für alle gelten 11 h. § 13 JArbSchG nennt für
  Jugendliche eine ununterbrochene Freizeit von mindestens 12 Stunden. Festgeschrieben ist der heutige Stand (11,5 h Ruhe ergibt keinen
  Befund).
- Umsetzung: Hinweis (kein Sperren) hinter dem Schalter `CENTRIC_JARBSCHG13_HINWEIS` (`lib/jarbschg13.mjs`), Alter am ersten
  Dienst als vorläufige Variante. Gilt nur als Hinweis; ob die Regel hart gilt, ist nicht entschieden.
- Prüffragen: siehe Abschnitt 3 (N-08 a).

## 3. Weitere ausdrücklich offene Punkte (nicht Teil von R-1 bis R-10)

Auch diese sind **nicht** beantwortet und nicht als geschlossen zu lesen.

| Punkt | Sachverhalt in Kürze | Technischer Stand | Prüffrage |
|---|---|---|---|
| F37 | Nach einer Rücksicherung spielt das Löschbuch Löschläufe nach. Ein Lauf über die Schreibkette der Leitung löscht eingefrorenes Ist jenseits der Plandatenfrist nicht, das Nachspielen löscht es. Das Nachspielen löscht dann mehr als das Original. Vier Varianten A bis D liegen vor (`F37-EINGEFRORENES-IST-NACHSPIELEN.md`). | Keine Variante gewählt, kein Schalter, keine produktive Löschung; Wirkung heute keine (Löschbuch-Schalter aus, Datenschutzlauf auf Vorschau). | Ist eingefrorenes Ist eines abgeschlossenen, nicht exportierten Monats eine Zeitaufzeichnung mit der Plandatenfrist oder eine Unterlage mit längerer Frist (etwa § 16 Abs. 2 ArbZG)? Darf ein von der Leitung ausgelöster Löschlauf solche Unterlagen löschen? Ist eine Löschung erst beim Nachspielen zulässig oder geboten? |
| N-07 Fristen | Fristen je Eintragsart. Stand im Code (`aufbewahrung.mjs`, `loeschregeln.mjs`, `branchenmodule.mjs`, geprüft 06.12.2026): Übergaben und Dienstbuch (Regel `AUFB-UEBERGABE-01`, vorläufig): Plandatenfrist ab dem Tag des Eintrags, Vorgabe und Mindestwert der Plandatenfrist 24 Monate. Zuordnungen (Bereichsprotokoll, Regel `AUFB-MODULPROTOKOLL-01`, vorläufig) und Moduldaten (`AUFB-MODULDATEN-01`, vorläufig): je 24 Monate. Nachweise (24 Monate ab Ende der Nutzung) und Vermerke (dauerhaft) stammen aus der Betreiberentscheidung 06.12.2026; als Löschregel stehen sie im Code **nicht**, nur das Vertragsdatenmodell (`vertragsstatus.mjs`) mit Vermerk der Aufbewahrungs- und Löschprüfung. | Alle genannten Regeln sind vorläufig und löschen nichts (S-8); Regelregister und Vertragsmodell sind dunkel. | Sind diese Fristen haltbar, je Eintragsart? Ist dauerhafte Aufbewahrung der Vermerke zulässig? Welche Rechtsgrundlage trägt jede Frist? |
| S-9 | Gesamtaufbewahrung der Sicherungen, Wiederanwendung nach Restore, Löschzustand, Verschlüsselung, gesetzliche Pflichten, Vertragszusagen, Verhältnis von Produktivlöschung, Rotation und Vertragsende. | Ist und Ziel getrennt dokumentiert (`BETRIEB-SICHERUNG.md`); keine Zusage einer nicht nachgewiesenen Frist. In-App 90 Tage, Sicherung außer Haus nach Betriebsdokument. | Wie lange dürfen bereits gelöschte Daten in Sicherungen bestehen? Wie ist das Vertragsende (Abwicklung, Datenexport, Löschung) mit der Rotation in Einklang zu bringen? |
| N-08 a | § 13 JArbSchG (12 h Freizeit). Alter am ersten Dienst als vorläufige Variante; endgültig keine als rechtswidrig erkannte Einteilung durch die automatische Planung, deutliche Konflikte in der manuellen Planung, verbindliche Sperren erst nach Prüfung. | Nur Hinweis hinter `CENTRIC_JARBSCHG13_HINWEIS`. | Gilt die 12-h-Grenze nach Ruhezeit-Berechnung für alle Jugendlichen? Maßgeblicher Zeitpunkt für das Alter? Wechselwirkung mit mehrschichtigen Betrieben (`jugendschutz.mehrschichtig`)? |
| N-09 d | Texte nennen „Arbeitnehmer-/Mitarbeitervertretung“; in der Anwendung steht die zutreffende Bezeichnung. Normzitate je Vertretungsart sind zu prüfen; unterschiedliche Rechtsordnungen werden nicht gleichgesetzt. | Rollenname gebaut (W203); Art der Vertretung als Betriebseinstellung (W214, `CENTRIC_VERTRETUNG_ART`, dunkel, nur Leitung); Bestätigungszähler nur für abgeschlossene Monate nach Fristende, nach Serverzeit eingefroren (W211). Vorhandene BetrVG-Zitate stehen je Art unverändert in der Oberfläche und sind je Art zu trennen. | Sind die Normzitate je Vertretungsart (z. B. Betriebsrat, Personalrat, kirchliche Vertretung) zutreffend? |
| N-11 | Liste früherer Personalnummern: zweckgebunden, zugriffsgeschützt, zeitlich begrenzt; kein unkontrolliertes Entfallen durch Einzelanonymisierung. | Gebaut (W204), Löschwirkung erst nach dieser Prüfung. | Aufbewahrungsfrist der Liste und Nachweis der Löschung? |
| N-06 | Schichtverantwortung außerhalb des Sichtfensters bei Planwirkung gesperrt; an den Fensterrändern bleibt ein dokumentierter Restkanal. | Gebaut (W201) und dokumentiert; nicht aktiviert. | Datenschutzrechtliche Prüfung des Restkanals vor Aktivierung (Datenschutzbeauftragte oder Datenschutzbeauftragter). |

**Stand der Technik zu weiteren Betreiberentscheidungen vom 06.12.2026 (Abgleich 06.12.2026, gebaut ist nicht freigegeben):**
- N-05 a: separater Klärungsbericht für die Lohnbuchhaltung (`CENTRIC_KLAERUNGSBERICHT`, W212, dunkel); ohne Klärungsfrist 409; DATEV-Format unverändert.
- N-07: Laufzeitregister der Aufbewahrungsregeln mit geschütztem Schreibweg (`CENTRIC_REGELREGISTER_SCHREIBEN`, W210) und Vertragsdatenmodell (`CENTRIC_VERTRAGSDATEN`, W215); beide dunkel, **ohne produktive Löschwirkung**. Offene harte Bedingung vor jeder Löschwirkung: Anker außerhalb der Ablage (Hashkette ohne Schlüssel).
- N-08 b: `jugendschutz.mehrschichtig` nur durch die Leitung (W209; die Planung wird still ignoriert). N-08 c: nur Analyse mit acht offenen Betreiberentscheidungen (`N08C-LANGE-EINSAETZE.md`), nichts gebaut.
- N-04: Inventur und Vorbereitungsschalter (W213); die Begrenzung (F32) ist nicht aktiviert.

Außerdem vorgemerkt (Betreiberentscheidung N-05 b): Ein-Personen-Betrieb mit Notweg „datenrettung“ ohne unabhängige entscheidende
Person. Vor produktiver Aktivierung ist eine fachliche und rechtliche Prüfung vorgesehen; eine externe unabhängige Person wird
erst bei konkretem Bedarf untersucht. Keine arbeitsrechtliche Entscheidung durch den Betreiber.

## 4. Was die externe Stelle nicht entscheiden muss

- Die Reihenfolge technischer Umsetzung und alle Schalterstände entscheidet der Betreiber.
- Produktive Löschwirkungen und Ausnahmen bleiben abgeschaltet, bis eine Antwort vorliegt und der Betreiber sie freigibt.
- Fehlende Prüfvoraussetzungen stellt die Software nie als „bestanden“ dar.

## 5. Antwortformat (Vorschlag)

Je Fall (R-1 bis R-10, Befund, Abschnitt 3): Antwort oder ausdrückliche Nichtbeantwortbarkeit, Rechtsgrundlage mit Fassung,
Bedingungen, Hinweis auf nötige Nachweise. Eine Antwort wird erst nach Bewertung durch den Betreiber umgesetzt; bis dahin gilt der
beschriebene Stand.
