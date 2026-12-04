# W71 – Die 13 Funktionen mit „entwickelt: teilweise“

Stand 2026-12-04, Zweig `w71/teilweise` (von `w70/design-abnahme` 18a73041). Quelle: `docs/kennzahlen/funktionen.json`,
Lückenliste `docs/acc45/ABSCHLUSS-ABGLEICH.md` (Codestand c5803e6d), gegen den heutigen Code nachgeprüft.

Aufwand: **S** ≤ ½ Tag, **M** ≤ 2 Tage, **L** mehr. Abhängigkeit: keine / Betreiber / E-8 / Produktion / Mitbestimmung /
Design. **[S]** = Sicherheits- oder Rechtebezug, geht zur Prüfung an Opus. „live“ und „geprüft“ sind nicht angefasst.

Hinweis: „E-8“ steht in den Unterlagen für zwei Dinge — die Betreiber-Wiederherstellung (ENTSCHEIDUNG-BETREIBER-2026-12-03.md:20)
und „Monitoring und externe Alarmierung“ (BEREITSCHAFTSANALYSE-2026-11-12.md:296). B8 meint das zweite.

## Übersicht

| Nr. | Funktion | Was fehlt bis „ja“ | Aufwand | Abhängigkeit | Ergebnis W71 |
|---|---|---|---|---|---|
| W3 | Kontakt, Vorführung/Test anfragen | Code nichts mehr: Pflichtfelder nach §9 (`server/lib/kontakt.mjs:67-68`, Betrieb freiwillig), Websiteformular hinter `CENTRIC_WEBSITE_KONTAKT=server` (`website/build.py:3534-3551`). Offen nur: Rechtsfreigabe Datenschutzhinweis, Postfach, Caddy-Route, Schalter, Website neu bauen. [S] (Datenschutz) | – | Betreiber | **entwickelt → ja** (Beleg: `kontakt-formular.test.js` grün) |
| W4 | Rechtsseiten | Rechtsfreigabe der Texte (WP-36, E-18); kein Code | – | Betreiber | unverändert |
| Z11 | Betreiber-Wiederherstellung | Notfallverfahren im Incident-Runbook (erledigt, §15). Optional: automatische Warnung in `/gesund` bzw. Konsole bei mehr als einem aktiven Betreibercode (heute nur `deploy/betreiber/zugaenge-kontrolle.mjs` und 409 `mehrere-betreiber`), S. Betreiber: Zugangserneuerung E-8 ausführen, live prüfen. [S] | S | E-8 | Runbook §15 + Test; **bleibt teilweise** bis Opus-Review |
| Z22 | Zweiter Faktor am Konto, neue Wiederherstellungscodes | Oberfläche für Pflichtrollen gebaut (`einladungen.jsx:207`, `konto.jsx:113,201-209`). Fehlt: freiwilliger Faktor für Rollen ohne Pflicht (heute 409 in `server/funktionen/einladung.mjs:177`), vorher Entscheidung Selbsteinrichtung ohne Ersteinrichtungscode. Betreiber: Bereitschaftslauf, Pflichtschalter nach E-8, Konten erst mit Z4. [S] | M | E-8, Design | unverändert |
| P6 | Planwirkung der Schichtmodelle | Seit c5803e6d nichts geschlossen. Fehlt: (1) Freigabe je Betrieb, fail-closed, „01.02.2027 nur Prüfbetrieb A“ [S] M; (2) Vorprüfung je Betrieb M; (3) Nachweis Festschreiben (wer/wann/Grundlage) [S] S; (4) versionierte Fassungen mit `gueltigAb` L; (5) Restore Variante B und Ausnahmeweg Datenrettung [S] M; (6) P2-29 B keine fremden Modellzuordnungen an Teilrollen [S] M (DSB); (7) P2-30 B Lage-Art für Teilrollen S–M; (8) P2-31 B Entwurfstage weglassen [S] S (Vorlage `planOhneEntwurf`, `sicht.mjs:636-657`). Gesamt etwa 8–12 Tage | L | keine (DSB bei 6) | unverändert, alle [S]-Teile an Opus |
| R15 | Intelligence-Steuerung | Pause verlangen gebaut; Mail/Push für `kiPauseVerlangt` gesetzt (`mitteilungen.mjs:60`), nur Bestätigung. Fehlt: BR/PR/MAV unterscheiden (Art der Vertretung je Betrieb, Bezeichnung, Rechtsgrundlage) M–L; Randfall Schalter an ohne gespeicherte Steuerung S. [S] | M–L | Mitbestimmung, Design | unverändert |
| R16 | LLM-Funktionen | Anbieter fehlt | – | Betreiber | unverändert |
| R17 | Hilfe-Assistent „an“ | Anbieter und Freigabe fehlen | – | Betreiber | unverändert |
| S6 | Lohnexport | A-5 überwiegend gebaut und dunkel (Lohnarten-Editor, 1200 wählbar, Zuschlagsbasis, Storno, Folgemonate, zweite Freigabe, Klärung, Lohnunterlagenfrist). Erledigt W71: unbelegte DATEV-Aussage der Lohnausgabe entfernt, „je Betrieb anpassen“ nur mit Editor. Fehlt: Quelle/Gültigkeit und **serverseitiger Änderungsverlauf der Zuschlagsregeln** (`setzeZuschlag`/`loescheZuschlag` laufen über den allgemeinen Schreibweg, `rechte.mjs:895,931`) [S] M | M | keine | Text + Test; **bleibt teilweise** (Verlauf an Opus) |
| D11 | Mobile | externe Abnahmen (E-2/3/5) | – | Betreiber | unverändert |
| D13 | Rechtliches in der App | Platzhalter, Rechtsfreigabe WP-36 | – | Betreiber | unverändert |
| D15 | WCAG | Betreiberfragen B3–B8, externe Prüfung | – | Betreiber | unverändert |
| B8 | Überwachung mit externem Alarm | Code nichts mehr: Zustandsautomat mit Entprellung und Erinnerung, Webhook nur https ohne Weiterleitung (`server/lib/gesund.mjs:382-401,488`). Offen nur: Alarmdienst und `CENTRIC_ALARM_WEBHOOK`, externer Uptime-Check, Sicherungsstatus-Mount nach E-7, Probealarm. [S] (Betrieb) | – | Betreiber, Produktion | **entwickelt → ja** (Beleg: `gesund.test.js`, `alarm-webhook-w5.test.js` grün) |

## Ohne Abhängigkeit, nach Nutzen

1. **P6 (8) P2-31 B** Entwurfstage für Teilrollen weglassen — S, [S]: unveröffentlichte Pläne werden sichtbar.
2. **P6 (1) Freigabe je Betrieb** fail-closed — M, [S]: Voraussetzung jedes Einschaltens.
3. **S6 Zuschlagsregeln** Quelle/Gültigkeit und Serververlauf — M, [S]: Schreibweg der Rechte.
4. **P6 (3) Nachweis Festschreiben** — S, [S].
5. **P6 (6), (5), (7), (2), (4)** — zusammen etwa 6–9 Tage.
6. **Z11 Warnung bei mehr als einem Betreibercode** — S, [S].

Alle verbleibenden Code-Punkte ohne Abhängigkeit tragen [S]. Nach der Vorgabe gehen sie zu Opus; W71 hat sie nicht umgesetzt.

## Umgesetzt in W71

- **S6:** `src/ansichten/lohnausgabe.jsx` ohne eigene DATEV-Formataussage („zwei Formate … Kopfsatz“); „lassen sich je
  Betrieb anpassen“ nur mit eingeschaltetem `CENTRIC_LOHNARTEN_EDITOR`. Test `pruefungen/w71-s6-lohn.test.js`.
- **Z11 [S]:** `docs/INCIDENT-RUNBOOK.md` §15 „Betreiberzugang: zweiter Faktor verloren“. Test `pruefungen/w71-z11-notfall.test.js`.
- **W3, B8:** `entwickelt` → ja mit Beleg. „live“ und „geprüft“ unverändert.
