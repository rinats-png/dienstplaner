# F31: vergangene Abweichungen und Archivierung von Dienstarten (W189)

Grundlage: `ENTSCHEIDUNG-BETREIBER-2026-12-05-1100.md` (F31). Für (b) hat der Koordinator Variante 2 gewählt. Sie wird dem Betreiber um 15:00 zur Bestätigung vorgelegt.

## (b) Vergangene Abweichungen

### Bestand vor W189

- **Schutzdurchsetzung** (`server/lib/schutzdurchsetzung.mjs`): Regeln gelten für Einteilungen ab heute. Tage vor heute bleiben ausgenommen (B-H5), damit Löschlauf und Aufbewahrung nicht blockieren.
- **Monatsabschluss** (`abschlussWiderspruch`, `IST_FELDER`): Er sperrt nur Ist-Daten (`einstempeln`, `erfassung`, `istEingefroren`), keine Plandaten (`abweichungen`).
- **Korrekturweg:** Es gibt ihn nur für Ist-Daten, als Stempelkorrektur (WP-06) und als Korrekturrevision (WP-16c).
- **Entwurfsmodell:** Ein `nachtrag` im Verlauf der Version (`plan-entwurf.mjs`) zählt rückwirkende Zellen nur. Er sperrt nichts.
- **Folge:** Vergangene Abweichungen waren über Voll-PUT und Teilweg frei änderbar, auch in abgeschlossenen Monaten. Lohnzeilen folgen dem Plan (Zuschläge).

### Umgehung beim Löschen einer Dienstart (ohne Schalter, reine Verschärfung)

`DIENSTART_VERWENDET` zählte nur Bezüge im **neuen** Stand. Wurden die vergangene Abweichung und die Dienstart im selben Speichervorgang gelöscht, verschwand der historische Dienst.

Jetzt zählen für vergangene Tage auch die Bezüge des **alten** Stands. Künftige Einteilungen dürfen weiter im selben Schritt umgeplant werden (W167).

Tests: `pruefungen/w167-dienstart-loeschen.test.js` (Voll-PUT und Teilweg).

**Umgehung in zwei Schritten (Opus-Prüfung):** erst die vergangene Abweichung umschreiben (Speichervorgang 1), dann die Dienstart löschen (Speichervorgang 2). Geprüft, ob sich das aus gespeicherten vergangenen Abweichungen früherer Stände sauber verhindern lässt:

- **Ohne Schalter: nicht sauber.** Der Bestand trägt keinen manipulationsfesten früheren Stand offener Monate. `planstaende` (Abbild zur Freigabe) darf dieselbe Rolle (plan.publish) ändern und fehlt für nicht freigegebene Monate; `aenderungen` entstehen nur für Änderungen mit Vorlauf und werden gekürzt; frühere Versionen liegen nur in Sicherungen. Abgeschlossene Monate sind nicht betroffen: Dort bleibt die Zelle ohnehin stehen (Korrekturrevision). Die Lücke bleibt ohne Schalter bestehen.
- **Mit `CENTRIC_PLAN_NACHTRAG`: geschlossen.** Schritt 1 braucht einen Plan-Nachtrag; der alte Wert steht im Nachtragsprotokoll (`planNachtraege`, nur vom Server geschrieben). `schutzdurchsetzung.mjs` (Abschnitt 0) zählt Einträge zu vergangenen Tagen (alt und neu) als Bezug; `daten.mjs` reicht das Protokoll aus dem **gespeicherten** Betrieb herein (`opt.nachtraege`). Das Löschen antwortet 403 `DIENSTART_VERWENDET` mit `archivierbar: true`. Gestern und heute sind keine Nachtragstage; dort hilft die Prüfung des alten Stands nur im selben Speichervorgang.

Test: `pruefungen/w189-plan-nachtrag.test.js`, „Umgehung in zwei Schritten“.

### Plan-Nachtrag (dunkel hinter `CENTRIC_PLAN_NACHTRAG`, Vorgabe aus)

Bibliothek: `server/lib/plan-nachtrag.mjs`. Durchsetzung in `server/funktionen/daten.mjs`, nach der Rechtezusammenführung (gegen das, was wirklich gespeichert würde; eine gekürzte Sicht erscheint so nicht als Löschung).

- **„Vergangen“** heißt: vor gestern. Heute und gestern bleiben frei, wegen Nachtdiensten und Sofortweg.
- **Abgeschlossener Monat:** Eine Änderung geht nur über die Korrekturrevision. Läuft sie (`korrektur.offen`), ist die Zelle frei.
- **Offener Monat:** Eine Änderung braucht einen Plan-Nachtrag im Rumpf: `nachtrag: { "<person>|<tag>": "Grund" }`.
  - Der Grund ist je Zelle Pflicht und wird auf 200 Zeichen gekürzt.
  - Fehlt er, antwortet der Server mit 409 `ABWEICHUNG_VERGANGEN` (mit `tag`, im abgeschlossenen Monat zusätzlich `monat`).
  - Ist die Form ungültig, antwortet er mit 422 `NACHTRAG_UNGUELTIG`.
- **Nachtragsprotokoll:** `planNachtraege` am Betrieb, höchstens 2000 Einträge.
  - Ein Eintrag enthält: `am`, `von` (Personenkennung), `k`, `alt` → `neu` (nur Dienstart bzw. Code, Objekte als „(Eintrag)“) und `grund`.
  - Es ist ein reines Serverfeld und kommt beim Speichern immer aus dem gespeicherten Stand, auch bei Schalter aus.
  - Lesen dürfen es nur Rollen mit `org.edit` oder `pattern.edit`, und nur bei Schalter an.
- **Schreibwege:**
  - Voll-PUT, Teilweg (`nachtrag` ist als oberstes Feld nur bei Schalter an zulässig) und Stapel (mehrere Zellen in einem Vorgang; fehlt ein Grund, wird der ganze Vorgang abgelehnt).
  - Import (`lib/import/uebernahme.mjs`) schreibt keine Abweichungen.
  - Die Schichtmodell-Übernahme sperrt Rückwirkung selbst (`historischeSperre`).
  - Sofortweg und Entwurfsweg ändern nur heute bzw. gestern oder künftige Tage.
- **Ausnahmen:**
  - Löschlauf nach Fristablauf (volle Rolle, `loeschStichtag`): nur Löschen, kein Ändern.
  - Löschweg (F23, `POST /api/loeschlauf`).
  - Laufende Korrekturrevision.
  - Wiederherstellen einer Sicherung (Datenrettungsweg, F36).
- **Schalter aus:** keine Prüfung und kein neues Feld. Das Speichern ist unverändert.

Tests: `pruefungen/w189-plan-nachtrag.test.js`.

**Oberfläche (W196):** Es gibt ein Grundfeld, wenn der Server mit `ABWEICHUNG_VERGANGEN` antwortet. Es ist nicht an einen Oberflächenschalter gekoppelt; ohne `CENTRIC_PLAN_NACHTRAG` tritt der Fall nicht auf.

- **Server:** Die Absage nennt im offenen Monat alle Zellen ohne Grund (`zellen`: `"<person>|<tag>"`, höchstens 500); `tag` ist die erste. Ein abgeschlossener Monat geht vor. Dann gibt es kein `zellen`, weil kein Grund hilft.
- **Client** (`src/speicher.js`, `src/lib/plan-nachtrag.js`):
  - `ABWEICHUNG_VERGANGEN` ist kein Versionskonflikt. Es gibt kein Konfliktfenster, keine Konfliktsperre und keinen ETag aus der Absage.
  - Der Auftrag bleibt ausstehend. `onNachtrag(lage)` bekommt Text, Tag, Monat und Zellen.
  - `nachtragSenden(gruende)` sendet ihn erneut, mit `nachtrag` im Rumpf. Das gilt für den Voll-PUT und für den Teilweg (`teilkonflikt.rumpfBauen`).
  - Fehlt ein Grund, geht nichts hinaus. Die Gründe gelten bis zur Annahme (200) und werden beim Verwerfen mit verworfen.
  - Ohne erfragte Gründe bleibt jeder Rumpf unverändert.
- **App.jsx:**
  - Je Zelle gibt es ein Pflicht-Textfeld mit Person und Datum, höchstens 200 Zeichen. Es nutzt die bestehenden Bausteine `Fenster`, `Field`, `Btn` und `inp`.
  - „Mit Grund speichern“ ist erst aktiv, wenn jede Zelle einen Grund hat.
  - „Abbrechen“ lässt den Auftrag ausstehend und zeigt die Leiste „nicht gespeichert“ mit dem Grund des Servers.
  - Im abgeschlossenen Monat gibt es nur die Meldung, also den Verweis auf die Korrekturrevision.
- **Pins:** `pruefungen/w196-nachtrag.mjs` (Nachtrag-Muster).

Tests: `pruefungen/w196-plan-nachtrag-oberflaeche.test.js`. Der Client läuft dort gegen den echten Server im selben Prozess, mit Voll-PUT und Teilweg, mit Schalter an und aus.

**Datenschutz des Nachtragsprotokolls (W198, geschlossen):** Das Nachtragsprotokoll `planNachtraege` trägt Personenbezug: Schlüssel „Person|Tag“, `von` als Kennung der handelnden Person, alter und neuer Dienst als Code, Freitext `grund`. Es ist jetzt in allen drei Datenschutzwegen (Blattmodul `server/lib/plan-nachtrag-daten.mjs`, Test `pruefungen/w198-nachtrag-datenschutz.test.js`):
- **Aufbewahrung und Löschlauf** (`aufbewahrung.mjs`): Ein Eintrag geht mit der Frist der Plandaten. Maßgeblich ist der Tag seiner Zelle, genau wie bei der Abweichung selbst, also tagesgenau auch im Grenzmonat. Ein Monat wird nie als Ganzes gerechnet. Ein Eintrag ohne lesbaren Tag bleibt, denn es wird nie still gelöscht. Vorschau und Bericht zählen die Einträge (`planNachtraege`); ohne das Feld ändert sich nichts. Gekürzt wird nur im Löschlauf, mit derselben Sperrmenge wie die Plandaten (gesperrt, vorläufige Regel, Teilausführung, Löschbuch `ohne`) und mit Löschbuch-Eintrag. Das Speichern kürzt nicht nach Frist, es anonymisiert nur (Opus-Punkt 6).
- **Anonymisierung ausgeschiedener Personen:** Einträge zu ihren Zellen verlieren den Grund (`grund: ""`, `grundGeloescht`), weil er den Namen tragen kann. Schlüssel und Codes bleiben pseudonym wie in `abweichungen`. Das gilt im Löschlauf, beim Nachspielen des Löschbuchs (`loeschbuch.mjs`) und bei der Einzelanonymisierung über das Speichern. Die Raumlöschung nimmt das Feld mit dem Bestand ohnehin mit.
- **Auskunft (Art. 15)** (`auskunft.mjs`, Abschnitt `plannachtraege`): nur Einträge zu den eigenen Zellen, mit Tag, alt, neu und wann. `von` erscheint nur als „selbst“ oder als Rolle. Den Grund enthält die Auskunft nur, wenn die Person ihn selbst geschrieben hat. **Begründung:** Gründe anderer Personen (Leitung, Planung) können Dritte nennen, etwa „Tausch mit …“. Das Recht Dritter geht vor (Art. 15 Abs. 4 DSGVO), wie beim Wachbuchtext. Die Leitung gibt sie nach Prüfung heraus; der Hinweis `plannachtraegeHinweis` sagt das.

Alle drei Wege greifen, sobald das Feld existiert, und brauchen den Schalter nicht. Ohne Schalter entsteht das Feld nicht, alles bleibt bytegleich. Nach einem Abschalten bleiben vorhandene Einträge unter Frist, Anonymisierung und Auskunft. Die Kappung auf 2000 Einträge ist keine Löschfrist.

## (a) Archivierung (ohne Schalter, rein additiv; Betreiber bestätigt)

Server: `server/lib/dienstart-archiv.mjs`. Durchsetzung in `server/funktionen/daten.mjs` (nach der Rechtezusammenführung, Voll-PUT und Teilweg) und in `server/lib/schutzdurchsetzung.mjs` (jede neue Einteilung, auf allen Wegen, die dort prüfen).

- **Feld:** `archiviert: true` an der Dienstart. Andere Werte werden entfernt.
- **Weg und Recht:** Gesetzt wird das Feld über den gewöhnlichen Schreibweg der Dienstarten (Voll-PUT oder Teilweg `kern:dienstarten`).
  - Ändert ein Vorgang `archiviert`, prüft der Server dort ausdrücklich `org.edit` oder `pattern.edit`. Ohne das Recht antwortet er mit 403 `DIENSTART_ARCHIV_RECHT`.
  - Fremde Betriebe sind ausgeschlossen, weil die Zusammenführung nur den eigenen Betrieb schreibt.
  - Beschäftigte schreiben Dienstarten nie; ihre Änderung verwirft die Zusammenführung.
- **Verlauf:** `archivVerlauf` (`aktion` archiviert/reaktiviert, `am`, `von`) setzt nur der Server.
  - Der übermittelte Verlauf zählt nicht.
  - Jede Änderung von `archiviert` hängt einen Eintrag an, auch die Reaktivierung.
  - Ausgeliefert nur an Rollen mit `org.edit` oder `pattern.edit` (Leitung, Planung, Kundenrolle; `rechte.mjs` `bestandFuerRolle` → `archivVerlaufOhne`). Beschäftigte, Betriebsrat und Schichtverantwortung sehen `archiviert`, aber nicht wer wann (`von` ist eine Personenkennung).
- **Sperren** (409 `DIENSTART_ARCHIVIERT`):
  - Archivieren, solange die Dienstart in der Schichtfolge steht oder ab heute eingeteilt ist („Erst umplanen, dann archivieren“).
  - Eine neue oder geänderte Einteilung mit einer archivierten Dienstart.
  - Eine Schichtfolge mit einer archivierten Dienstart.
  - Archivieren, solange ein Schichtmodell (IMP-6) die Dienstart mit Wirkung heute oder künftig nennt (die heute geltende Folge, also die letzte Fassung mit `gueltigAb` ≤ heute oder sonst die Grundfassung, und jede künftige Fassung). Abgelöste Fassungen und eine abgelöste Grundfassung sperren nicht; sie behalten den Bezug; die Absage nennt die Modelle (`modelle`: Kennung und Name). Ebenso kann ein Modell bzw. eine Fassung keine archivierte Dienstart neu aufnehmen. Die Modelle liest `schichtzuordnung.mjs` (`modelleMitDienstartBetrieb`).
- **Unverändert:** bestehende Einteilungen, Auswertungen, Abrechnung und Export. Die Dienstart bleibt mit allen Angaben gespeichert.
- **`DIENSTART_VERWENDET`:** Sind nur noch vergangene Bezüge da, verweist die Absage auf das Archivieren (Text, `archivierbar: true`).
- **Oberfläche:**
  - Knopf „Archivieren“ bzw. „Reaktivieren“ und Kennzeichen „archiviert“ (`dienstarten.jsx`).
  - Pinsel im Einsatzplan, Mehrfacheintrag und Selbstplanung bieten archivierte Dienstarten nicht an (`src/lib/dienstart-archiv.js`).
  - Historische Anzeigen (Einsatzplan-Zelle, Meine Schichten, Wochenliste) nennen den Namen mit dem Zusatz „(archiviert)“.
  - Die Löschmeldung verweist auf das Archivieren.
- **Import (Schichtzyklus):** Die Übernahme (`server/lib/import/schichtuebernahme.mjs`) prüft seit der Opus-Prüfung ebenfalls `archivFehler`; ein importiertes Modell mit einer archivierten Dienstart wird mit 409 `DIENSTART_ARCHIVIERT` abgewiesen, ohne Modellnamen in der Antwort. Test: `pruefungen/import-schichtzyklus-uebernahme.test.js` („W189“).
- **Planer (W196):** Vorher füllte der Planer auch archivierte Dienstarten. Seine Vorschläge scheiterten dann erst bei der Übernahme (Schutzdurchsetzung, 409 `DIENSTART_ARCHIVIERT`).
  - Jetzt bieten `planeVorschlag` (`server/lib/engine/planer.mjs`) und `planeMonat` (`src/lib/fachlogik.js`, Assistent) archivierte Dienstarten nicht an. Sie füllen sie nicht und führen sie nicht als offene Stelle.
  - Bestehende Einteilungen werden weiter über `m.dienstarten` nachgeschlagen.
  - `planVerbessern` („ersetzen“) behält die Dienstart einer bestehenden Einteilung. Eine künftige Einteilung mit archivierter Dienstart gibt es nicht, weil das Archivieren sie sperrt.
  - Test: `pruefungen/w196-plan-nachtrag-oberflaeche.test.js`, Abschnitt „Planer“, mit Gegenprobe ohne Archiv.

Tests: `pruefungen/w189-plan-nachtrag.test.js` (Abschnitte „W189 (a)“).
