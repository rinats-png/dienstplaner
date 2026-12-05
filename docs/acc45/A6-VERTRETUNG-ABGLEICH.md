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

Das Folgende ist bewusst nicht geändert: Es sind Texte in Dateien mit UI-Pins, oder es braucht eine Textentscheidung.

1. Feste Texte „Betriebsrat“ in der Oberfläche:
   - Navigation „Auswertung (Betriebsrat)“ (`src/app/navigation.js:73`);
   - Labels der Rollenvergabe (`src/main.jsx:36`, `:466`, `:607`);
   - „Pause des Betriebsrats“ in `ki-grundlagen.jsx` (`:46-48`, `:65-67`, `:89-93`);
   - Platzhalter des Feldes für eigene Rollennamen (`src/App.jsx:833`, zeigt die Vorgabe).

   Ein Umbau auf `rollenName(m, "betriebsrat")` ist möglich, berührt aber gepinnte Dateien (Nachtrag nötig).
   Aufwand: klein bis mittel.
2. Handbuch, Tour und Website sprechen vom Betriebsrat (`src/handbuch-inhalt.js`, `src/tour-inhalt.js`). Hier ist eine
   redaktionelle Entscheidung nötig: neutral „Arbeitnehmervertretung“ oder je Betrieb.
3. Normzitate je Art (BetrVG / BPersVG bzw. LPersVG / MVG bzw. MAVO) gibt es nirgends im Code. Das ist kein Mangel, denn
   der Code zitiert dort keine Norm. Ob Texte Normen nennen sollen, ist eine Rechtsfrage (vgl. A-7 R-9).
4. `RECHTEMATRIX.md` führt die Spalte „BR Betriebsrat“. Die Kennung bleibt, eine Fußnote zur Anzeige wäre nachzutragen.
