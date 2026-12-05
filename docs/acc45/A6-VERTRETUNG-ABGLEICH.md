# A-6: Betriebsrat, Personalrat und MAV unterscheiden (W203, 05.12.2026)

Quelle: `ENTSCHEIDUNG-ABSCHLUSS-2026-12-03.md` Abschnitt 6, letzter Satz. Geprüft wurden Rollen, Berechtigungen,
Oberflächen, Texte und Doku. Bestehendes ist nicht neu entwickelt; geschlossen wurde nur eine Lücke, test-first
(`pruefungen/w203-vertretung.test.js`).

## Befund je Ebene

| Ebene | Stand | Beleg |
|---|---|---|
| Erfassung der Art | vorhanden: Betriebsrat, Personalrat, MAV oder keine; Vereinbarungsarten Betriebs-/Dienstvereinbarung, Regelungsabrede, sonstige; mit Verlauf | `server/lib/entwurfsmodell-aktivierung.mjs` (`VERTRETUNGEN`, `VEREINBARUNG_ARTEN`); Schreibweg nur `POST /api/mitbestimmungsnachweis` (`rechte.mjs` hält das Feld aus dem allgemeinen Speichern heraus) |
| Rolle | eine lesende Vertretungsrolle, Kennung `betriebsrat`, kostenfrei | `src/lib/rollen.js` `ROLLEN`, `MATRIX_STD.betriebsrat`; `server/lib/rechte.mjs` |
| Berechtigungen | gleich für alle drei Arten. Die Entscheidung verlangt keine unterschiedlichen Rechte („Leserechte bleiben“). | `MATRIX_STD.betriebsrat`, unverändert (Test V3) |
| Anzeige des Rollennamens | **Lücke, geschlossen (W203)**: Ohne eigenen Namen des Betriebs hieß die Rolle immer „Betriebsrat“, auch bei erfasstem Personalrat oder MAV. Jetzt gilt die Reihenfolge: eigener Name (`m.rollennamen`) → erfasste Vertretung → Vorgabe. | `rollenName`, `vertretungsBezeichnung` (`src/lib/rollen.js`). Wirkt überall, wo `rollenName` steht: Personal, Personalakte, Standortspiegel, Rechtetabelle, Stammdatenblatt |
| Frage nach der Vertretung (Intelligence, Planer) | nennt alle drei | `src/komponenten/ki-grundlagen.jsx:31`, `:35`, `:53`; `src/ansichten/ki-steuerung.jsx:38` |
| Normen | Nachweis mit Dienstvereinbarung (Personalvertretungsrecht) und sonstige (kirchliches Recht); der Hinweis nennt kein Gesetz | `entwurfsmodell-aktivierung.mjs` `NACHWEIS_HINWEIS` |

## Offen

Punkt 1 ist erledigt. Für die Punkte 2 bis 4 braucht es eine gesammelte Textentscheidung.

1. **Erledigt (W203, Koordinator 05.12.: keine Textentscheidung nötig).** Wo „Betriebsrat“ nur der Rollenname ist, folgt der
   Text `rollenName` (`vertretungText` in `src/lib/rollen.js`). Das betrifft:
   - die Navigation „Auswertung (…)“ in `App.jsx` (Nachtrag `pruefungen/w203-nachtrag.mjs`);
   - in `ki-grundlagen.jsx` die Pause, ihren Hinweis und das Protokoll;
   - in `ki-steuerung.jsx` die Pausenhinweise und „geändert … (Rolle)“.

   Sätze über alle drei Arten bleiben unverändert. Die Rollenauswahl in `main.jsx` (Anmeldung, Selbststart) bleibt bei der
   Vorgabe „Betriebsrat“: Dort gibt es noch keinen Betrieb und keinen Nachweis. Das Feld für eigene Rollennamen zeigt als
   Platzhalter weiter die Vorgabe.
2. Handbuch, Tour und Website sprechen vom Betriebsrat (`src/handbuch-inhalt.js`, `src/tour-inhalt.js`). Hier ist eine
   redaktionelle Entscheidung nötig: neutral „Arbeitnehmervertretung“ oder je Betrieb.
3. Normzitate je Art (BetrVG / BPersVG bzw. LPersVG / MVG bzw. MAVO) gibt es nirgends im Code. Das ist kein Mangel, denn
   der Code zitiert dort keine Norm. Ob Texte Normen nennen sollen, ist eine Rechtsfrage (vgl. A-7 R-9).
4. `RECHTEMATRIX.md` führt die Spalte „BR Betriebsrat“. Die Kennung bleibt, eine Fußnote zur Anzeige wäre nachzutragen.
