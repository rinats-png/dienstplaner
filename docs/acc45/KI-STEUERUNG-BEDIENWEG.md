# Intelligence-Steuerung: Bedienweg in der Oberfläche (Kurzliste, Stand 2026-12-01)

Anlass: Betreiberpriorität „vollständige Intelligence-Bedienwege“ (R2). Frage: Was fehlt, damit die Leitung den Planer (und weitere
Intelligence-Funktionen) je Betrieb in der Oberfläche ein- und ausschalten, den Stand sehen und das Protokoll einsehen kann?
Basis: `origin/integration/release-v4` @ `75bb65a8`. Alle Angaben mit Fundstelle; nichts davon ist eine Rechtsbewertung.

## 1. Vorhanden (belegt)

| Was | Fundstelle | Beleg |
|---|---|---|
| Ein Schreibweg für die ganze Steuerung: `PUT /api/bestand`, Absicht in `einstellungen.kiSteuerung`; Stempel (`am`, `vonRolle`, `vonPerson`) und Protokoll setzt der Server | `server/lib/rechte.mjs:1698` (`kiSteuerungZusammen`), `server/lib/ki-steuerung.mjs:229` (`kiSteuerungAnwenden`) | `pruefungen/intelligence-steuerung-handler.test.js` |
| Rechte: nur die Leitung (nicht Demo) schaltet Hauptschalter, Funktionen, Frage, Leitungspause, Planerschalter/-modus und hebt Pausen auf; Planung, Schichtverantwortung, Beschäftigte, Kundenrolle: Absicht wird ignoriert | `KI_RECHTE`, `ki-steuerung.mjs:65` | dto. |
| Betriebsrat: nur die Pause SETZEN, und nur mit `CENTRIC_KI_BR_PAUSE=true` (Vorgabe aus, rechtlich nicht freigegeben); sonst 403 wie bisher | `server/lib/schalter.mjs:32`, `server/funktionen/daten.mjs:1643`, `rechte.mjs:1572` | dto. |
| Hauptschalter nur mit beantworteter Frage nach Betriebsrat/Personalrat/MAV; „ja“ setzt serverseitig eine Leitungspause | `ki-steuerung.mjs:287`, `:304` | `intelligence-steuerung.test.js` |
| Aufheben einer Pause nur als Compare-and-set (`am` + `nr` der gesehenen Pause) | `ki-steuerung.mjs:260`, `:275` | `intelligence-steuerung-leitungpause-aufheben.test.js` |
| Sicht: Leitung/Planung sehen den Stand samt Protokoll (Personenkennung der Betriebsratsmitglieder entfernt), Betriebsrat ohne jede Personenkennung, Beschäftigte und Schichtverantwortung nichts | `server/lib/sicht.mjs:671`, `:1338`; `kiSteuerungSicht`, `kiSteuerungSichtVoll` | `sicht.test.js`, `intelligence-steuerung*.test.js` |
| Betriebsprotokoll des Servers: je Änderung Art, Ziel, Rolle (keine Person) | `daten.mjs:2079`, `kiSteuerungProtokollZeilen` | `intelligence-steuerung-handler.test.js` |
| Planer-Karte „Planer: Schalter und Betriebsmodus“ in den Einstellungen: Leitung schaltet Planerschalter und Modus, Planung liest, Voraussetzungen einzeln (Hauptschalter, Frage, Pause, Reife) | `src/ansichten/planer-steuerung.jsx`, eingehängt `src/ansichten/einstellungen.jsx:369` | `intelligence-planer-oberflaeche.test.js` |
| Planer global an (`PLANER_AN = true`), je Betrieb erst mit Hauptschalter + Frage + Planerschalter + ohne Pause | `server/lib/engine/planer.mjs:98`, `kiPlanerEntscheidung` | `intelligence-planer-testumgebung.test.js` Abschn. 4 |

## 2. Fehlt (Nutzerwirkung)

| Lücke | Wirkung | Fundstelle |
|---|---|---|
| F-1 Hauptschalter und Frage nach der Mitbestimmungsvertretung haben keinen Bedienweg in der Oberfläche | Planerschalter allein wirkt nicht; Einrichtung nur über `PUT /api/bestand` (WP-33 §7, V-12) | Karte `src/ansichten/ki-steuerung.jsx:77` zeigt bei `KI_STEUERUNG_PROZESS="aus"` nur „nicht verfügbar“; `RELEASE-PROZESS.md` §10.3 Nr. 7 |
| F-2 Leitungspause setzen/aufheben (auch die „ja“-Pause) nur über die API | Nach „ja“ bleibt der Planer pausiert, ohne Knopf zum Aufheben | dto. |
| F-3 Protokoll der Steuerung ist nirgends sichtbar | Wer hat wann geschaltet, steht nur im Bestand | Karte zeigt nur `protokollZahl` (`transparenz.mjs`), und auch die nur bei „an“ |
| F-4 Betriebsrat sieht den Stand nicht (Karte „nicht verfügbar“) | Transparenz für die Mitbestimmungsvertretung fehlt | `ki-steuerung.jsx:77` |
| F-5 Funktionsschalter F1–F18 ohne Serververbraucher | Schalten hätte keine Wirkung (`intelligenceEntscheidung` nur in Prüfungen aufgerufen); Gateway-Prozessschalter aus | `server/lib/intelligence/gateway/schalter.mjs:31` |
| F-6 Betriebsrat-Pause aufheben (Wiederaktivierung) in der Oberfläche | nur über API, und eine Betriebsrat-Pause entsteht heute nur im Altbestand (Schalter aus) | `ki-steuerung.mjs:262` |

## 3. Entscheidung oder Pin nötig

| Punkt | Warum | Art |
|---|---|---|
| E-1 Karte „Intelligence: Steuerung“ umbauen (nur Hauptschalter/Frage/Pause zeigen, F1–F18 „noch nicht verfügbar“) oder `KI_STEUERUNG_PROZESS` umstellen | Die Konstante ist G3-Sollwert/Schutz „aus“; Umstellen zeigte 18 Schalter ohne Wirkung und dem Betriebsrat „Pause setzen“ ohne Schalter (403). Die Prüfung `intelligence-steuerung-oberflaeche.test.js` hält „nur nicht verfügbar“ fest | Betreiberentscheidung (nicht in diesem PR) |
| E-2 Transparenz für den Betriebsrat (F-4) | Hängt an E-1 (dieselbe Karte); Sicht des Servers ist vorhanden | Betreiberentscheidung |
| E-3 `CENTRIC_KI_BR_PAUSE` | nur mit rechtlicher Freigabe; bleibt aus | rechtliche Freigabe |
| E-4 Betriebsrat-Pause in der Oberfläche aufheben (F-6) | „produktive Rechte und Wiederaktivierungsregeln erst nach rechtlicher Prüfung“ (`ki-steuerung.mjs:15`) | rechtliche Prüfung; in diesem PR bewusst NICHT angeboten |
| E-5 Funktionsschalter F1–F18 (F-5) | erst mit Implementierung je Funktion und Gateway-Freigabe | Implementierung + Betreiberfreigabe |
| Pin | `src/ansichten/einstellungen.jsx` steht in der Pin-Fixture `pruefungen/fixtures/v4-radiusstufen-basis.json` (Schnitt „Einstellungen/Verwaltung“). `ki-steuerung.jsx`, `planer-steuerung.jsx`, `src/lib/*`, `src/komponenten/*` stehen nicht darin | Ein Einhängepunkt in `einstellungen.jsx` bräuchte einen Pin-Antrag — **nicht nötig**: der Einhängepunkt liegt in `planer-steuerung.jsx` (bereits in `einstellungen.jsx:369` eingehängt) |

## 4. Ohne Pin und ohne neue Betreiberentscheidung machbar (dieser PR)

Bedienweg für F-1, F-2, F-3 **innerhalb der Planer-Einstellungen**, auf dem vorhandenen Server-Weg, ohne neue Route, ohne neues Recht,
ohne Änderung an Server, Konstanten oder Schaltern:

- Neue Komponente `src/komponenten/ki-grundlagen.jsx` „Planer: Voraussetzungen im Betrieb“, gerendert von `PlanerSteuerung`
  (`src/ansichten/planer-steuerung.jsx`, nur Leitung und Planung; Betriebsrat, Schichtverantwortung, Beschäftigte, Betreiber sehen nichts).
  - Leitung (nicht Demo): Frage nach der Vertretung („Nein“ nur nach ausdrücklicher Erklärung im zweiten Schritt; „Ja“ pausiert sofort),
    Hauptschalter (aus, solange die Frage offen ist), eigene Pause setzen, eigene Pause aufheben (zweiter Schritt; nach „ja“ nur mit
    der Erklärung, dass die Mitbestimmung geklärt ist; Compare-and-set mit `am`/`nr`).
  - Betriebsrat-Pause: nur angezeigt, nicht aufhebbar (E-4).
  - Planung und Demo: nur lesen.
  - Protokoll der Steuerung (letzte 20 Einträge, nur Datum, Art und Rolle — keine Personenkennung).
  - Text sagt ehrlich: Der Hauptschalter schaltet keine Funktion mit Modellaufrufen ein; diese sind nicht verfügbar.
- Aktion `setzeKiGrundsteuerung` in `src/lib/planer-aktionen.js`: nimmt nur `betrieb`, `betriebsratFrage`, `leitungPause` an,
  „geändert“ erst nach Bestätigung am zurückgelesenen Serverstand (Muster `setzePlanerSteuerung`).
- Unverändert: `KI_STEUERUNG_PROZESS = "aus"`, `CENTRIC_KI_BR_PAUSE` aus, `PLANER_AN`, Server, Rechte, Seeds der übrigen Specs.
  Nichts schaltet sich für einen Betrieb von selbst ein: jeder Schritt ist ein Klick der Leitung des eigenen Betriebs.
- Zählwerte der Querschnitt-Messung (`v4-3b-querschnitt-1/-2.test.js`, Zeilen von `planer-steuerung.jsx`) als dokumentierte Abweichung nachgeführt.

## 5. Sperre durch das System bei unlesbarem Stand (PR #716, Betreiberentscheidung 01.12.)

- Server (`kiSteuerungZusammen`, `server/lib/ki-steuerung.mjs`): Ersetzt der Server einen unlesbaren Stand (weil die Leitung die Steuerung
  ändert oder die Einstellungen selbst unlesbar sind), gilt die **Sperre durch das System** (`kiSteuerung.systemSperre`, Rolle `system`,
  Ereignis `system-sperre` mit Hinweis, dass der frühere Zustand der Pause des Betriebsrats nicht lesbar war). Keine Pause des
  Betriebsrats wird vorgetäuscht; `kiBrPauseAktiv` und damit die Betriebsrat-Konten-Sperre bleiben unberührt (D5).
- Aufheben nur die Leitung, nur mit dem Stempel der GESPEICHERTEN Sperre (`am`, `nr`; Review #716-C3): Der ersetzende Schreibvorgang legt die
  Sperre erst an (auch wenn die Leitung sie dabei anspricht), aufgehoben wird mit der nächsten Anfrage; ohne Stempel nur eine selbst unlesbare
  Sperre. Ereignis `system-sperre-aufgehoben`. Setzt der Betriebsrat seine Pause auf einen ganz unlesbaren Stand, bleiben Sperre und Vermerk,
  die Pause kommt dazu (#716-C1).
- Oberfläche (`ki-grundlagen.jsx`): Anzeige „Sperre durch das System (Stand nicht lesbar)“ samt Hinweis; bei lesbarem (ersetztem) Stand
  Knopf „Sperre durch das System aufheben“ mit ausdrücklicher Erklärung im zweiten Schritt über `setzeKiGrundsteuerung`
  (`KI_GRUNDLAGEN_TEILE` + `systemSperre`). Bei ganz unlesbarem Stand bleibt es bei Warnung ohne Bedienung (Review C-1) —
  der Ersatz entsteht dort nur über einen Schreibvorgang am Server (API); offen, ob die Oberfläche dafür einen eigenen Schritt anbieten soll.
- Die Karte „Intelligence: Steuerung“ (`src/ansichten/ki-steuerung.jsx`, V4-3b-Pin) zeigt die System-Sperre nicht (sie liest nur `pause`/`leitungPause`;
  die Karte meldet ohnehin „nicht verfügbar“, solange `KI_STEUERUNG_PROZESS` aus ist); Änderung dort bräuchte einen Pin-Antrag.
