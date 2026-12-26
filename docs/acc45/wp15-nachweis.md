# WP-15 — Selbstauskunft mit Freigabe und Stempelabgleich: Nachweis

Branch `feature/wp15-wp32d`, Basis `bda8b68`. Akzeptanz (work-packages.json): „Selbstauskunft wird Antrag;
Abweichung markiert; erst nach Freigabe Ist“. Offene Auslegungen und gewählte (restriktive) Vorgaben:
`wp15-wp32d-fragen.md` (F15-1 … F15-9).

## Ablauf

1. **Stellen** (`POST /api/zeit-bestaetigen`, wie bisher; Rumpf unverändert): Die Person (nur die eigene — `personId` im
   Rumpf wird ignoriert) bestätigt für einen vergangenen Tag mit geplantem Dienst (höchstens 14 Tage zurück) „wie
   geplant“ oder abweichend. Statt Ist entsteht ein **Antrag**:
   `erfassung[Person|Tag] = { start: null, ende: null, bestaetigt: false, selbstauskunft: { id, status: "offen",
   gestellt, von, wieGeplant, vorschlag, grund, abweichung, stempel: "keiner", entschieden: null } }`.
   Mit `bestaetigt: false` und ohne Zeiten zählt der Tag unverändert mit der Planzeit (`istZeitFuer`); die Behauptung
   fließt in kein Konto, keinen Zuschlag, keine Lohnausgabe.
2. **Abweichung markiert** — vom Server gerechnet (`abweichungVomPlan`): Beginn-, Ende-, Dauer- und Pausendifferenz in
   Minuten gegen die Dienstart, Marken `BEGINN/ENDE/DAUER/PAUSE`, Plan zum Vergleich. Auch „wie geplant“ trägt die
   Angabe (`abweichend: false`). Felder wie `abweichung`, `status`, `bestaetigt` im Rumpf des Clients werden nicht
   gelesen.
3. **Stempelabgleich** (`stempelAbgleich`), beim Stellen **und** bei der Freigabe: Gibt es für den Tag einen Stempel
   (`einstempeln[Person|Tag]`) → 409 `STEMPEL_VORHANDEN` (Abweichung vom Original = Korrekturantrag am Stempel, WP-14);
   hat der Vortag einen offenen Beginn ohne Ende → 409 `VORTAG_OFFEN`. Bei der Freigabe erscheint ein inzwischen
   eingegangener Stempel (z. B. spät synchronisierter Offline-Stempel) als 409; der Antrag lässt sich dann nur noch
   ablehnen oder zurückziehen.
4. **Freigabe** (`POST /api/selbstauskunft-entscheiden`, neu): `genehmigt` / `abgelehnt` nur mit `staff.edit` (Leitung,
   Planung, Probierraum); **nie die eigene Selbstauskunft** (403 `VIER_AUGEN`); Plan und Angaben werden erneut
   geprüft, gemessen am Tag der Antragstellung (409 `PLAN_GEAENDERT`, wenn der Dienst entfallen ist). Erst jetzt wird
   der Eintrag `bestaetigt: true` mit Beginn, Ende, Pause, Grund und `selbstauskunft.entschieden` (wer, wann); dazu
   Regelhinweise (§ 3, § 4, § 5 ArbZG, MuSchG, JArbSchG), nur Hinweise. Ablehnen: Begründung 10–500 Zeichen Pflicht;
   Zurückziehen: nur die antragstellende Person. Doppelt entscheiden: 409. Abgeschlossener Monat: 409
   `MONAT_ABGESCHLOSSEN` (Stellen und Entscheiden).
5. Nach Ablehnung/Zurückziehen ist ein **neuer Antrag** für den Tag möglich; der alte wandert in `verlauf` (höchstens 5).
6. **Monatsabschluss**: ein offener Antrag zählt in `offenePunkte` als offener Antrag (sperrt wie ein Korrekturantrag),
   nicht als „zur Prüfung“.

## Datenschutz (E1, H8+) — unverändert gehaltene Sichten

Der Antrag liegt in `erfassung` und erbt dessen Regeln (keine Änderung an `sicht.mjs`, `rechte.mjs`, `scherben.mjs`):

| Rolle | sieht |
|---|---|
| Beschäftigte | nur den eigenen Antrag und dessen Entscheidung |
| Betriebsrat | keine Ist-Daten (`sichtIstDaten.umfang = "keine"`), also keinen Antrag |
| Schichtverantwortung | eigene ganz; für den Bereich nur `start, ende, bestaetigt, pause, ungeplant` — **nie** `selbstauskunft` (Grund, Entscheidung) |
| Leitung/Planung | alle (sie entscheiden) |
| Betreiber | keine Ist-Daten |

Beschäftigte und Schichtverantwortung können im allgemeinen Speichern weder einen Antrag anlegen noch ändern oder auf
„genehmigt“ setzen (`erfassungZusammen` übergeht Kopien; Test). Betriebsprotokoll: `Selbstauskunft Zeiten` (Stellen)
und `Selbstauskunft <id>: <Status> · <Anzahl Hinweise>` — ohne Person im Text, ohne Zeiten und ohne Hinweiskennungen
(wie WP-14b M1); der Tag steht nur im Feld `tag` und wird in der Betreiber-Lage entfernt.

Rest: Die Leitung/Planung kann per `PUT /api/bestand` weiterhin Ist direkt schreiben (unverändert; WP-14b), also auch
einen Antrag überschreiben. Ein später eingehender echter Stempel überschreibt `erfassung` für den Tag wie bisher
(Stempel = Original, F15-9).

## Tests

- `pruefungen/selbstauskunft.test.js` (neu, 18): Antrag statt Ist, Server-Abweichung (Client-Felder ignoriert), 409-Fälle,
  Stempelabgleich beim Stellen und bei der Freigabe, Plan geändert, Rechte (Beschäftigte/SV/BR 403), Freigabe durch
  Leitung und Planung mit Hinweisen, Vier-Augen, Ablehnen mit Begründung und Verlauf, Zurückziehen, Monatsabschluss-Zählung,
  Reinheit der Funktionen, Datenschutz je Rolle, Wächter im allgemeinen Speichern.
- `pruefungen/selbstauskunft-oberflaeche.test.js` (neu, 6): `SelbstauskunftStatus`, `SelbstauskunftFreigabe`.
- Angepasst (Verhalten laut Akzeptanz geändert, nicht abgeschwächt): `pausenerfassung.test.js` (Antrag, dann Freigabe →
  Ist mit Hinweisen), `rollen-failclosed.test.js` und `routen-inventar.test.js` (neuer Weg, Sonde, Matrixzeile in
  `RECHTEMATRIX.md`).

## Review-Nachträge (Opus-Review)

(6) Vier-Augen-Umgehung über `PUT /api/bestand` geschlossen (`stempelWiderspruch`: Teil `selbstauskunft` unveränderlich, Status nur über den Endpunkt; Test über den HTTP-Handler, fünf Fälschungsvarianten + erfundener Antrag); (7) Freigabe vergleicht den Plan am Antrag mit dem heutigen; (8) abgelehnte/zurückgezogene Anträge sind kein Prüffall; (9) Zugang ohne Person bleibt 400 (Frage F15-10); (10) Nachtdienst vom Vortag, der in den Tag hineinreicht, blockiert den Stempelabgleich (`VORTAG_REICHT_HINEIN`). Rot auf `42f1db6`: Tests 6, 7, 8, 10.

## Einbau in `src/App.jsx` (nur Schnipsel; App.jsx ist Konfliktzone — bewusst nicht mehr angefasst)

Bereits geändert (eine Zeile): `bestaetigeZeit` meldet „Zeit beantragt — sie zählt nach der Freigabe durch die
Leitung“ statt „Zeit bestätigt.“; `erg.eintrag` ist der neue Antragsstand und wird wie bisher in `erfassung` übernommen.

Noch einzubauen:

```jsx
import { SelbstauskunftStatus, SelbstauskunftFreigabe } from "./ansichten/selbstauskunft.jsx";

// in den Aktionen (akt), neben bestaetigeZeit:
uebernehmeSelbstauskunft: (pid, d, erg) => upd((s2) => ({ ...s2, mandanten: s2.mandanten.map((m) =>
  m.id !== (s2.session || {}).mandantId ? m
    : { ...m, erfassung: { ...(m.erfassung || {}), [`${pid}|${d}`]: erg.eintrag } } }) })),

// „Meine Schichten" (MeineSchichten, vor der Liste der offenen Zeiten):
<SelbstauskunftStatus m={m} ich={ich} onErgebnis={akt.uebernehmeSelbstauskunft} melde={melde} />

// Stempelbefunde der Leitung/Planung (neben KorrekturAntraege):
{darf(sitz, "staff.edit") && <SelbstauskunftFreigabe m={m} ichId={sitz.person && sitz.person.id}
  onErgebnis={akt.uebernehmeSelbstauskunft} melde={melde} />}
```

`offeneErfassung` (`src/lib/fachlogik.js`) bietet abgelehnte/zurückgezogene Tage wieder an (eine Zeile).
`src/pruefung.jsx` hat eine eigene Kopie von `offeneErfassung` (Prüfansicht) — nicht angepasst.

## Offen / nicht Teil von WP-15

Benachrichtigung der Leitung (wie WP-14), Auto-Freigabe bei „wie geplant“ ohne Abweichung (Produktentscheidung F15-1),
Selbstfreigabe für Einpersonenbetriebe (F15-2). Die E2E im Browser liegt seit 2026-12-10 vor (Abschnitt „Browser-E2E“).

## Browser-E2E (2026-12-10)

`e2e/selbstauskunft-freigabe.spec.mjs` (Playwright, echter Server auf 127.0.0.1, je Projekt eigener Betrieb mit erfundenen Personen;
Aufruf nur über `werkzeug/isoliert.sh`). Belegt im Browser bzw. gegen den echten Server:

- **Gutweg** (Telefon 390 px und Tablet 1024 px): „Wie geplant“ stellt einen Antrag („offen — zählt noch nicht“), Ist bleibt leer; axe 0.
- **Abweichung markiert**: Der Server markiert Ende und Dauer; die Freigabekarte der Leitung zeigt „Abweichung vom Plan“ und den Stempelabgleich; axe 0.
- **Freigabe** setzt erst Ist (`bestaetigt`), danach zeigt die Beschäftigte „freigegeben“.
- **Ablehnung** mit Begründung: Der Tag wird in „Zeiten bestätigen“ wieder angeboten (`offeneErfassung`), Ist bleibt leer.
- **Vier-Augen**: Die Karte bietet der Planung für die eigene Selbstauskunft weder Freigeben noch Ablehnen an; der Server antwortet 403.
  Eine andere, neu eingerichtete Leitung entscheidet sie nicht (403 `ENTSCHEIDENDE_NEU`, gewollte Sperre W78 F4).
- **Monatsabschluss**: Ein offener Antrag sperrt den Abschluss (409 `ABSCHLUSS_ANTRAEGE_OFFEN`).
- **Mutationsprobe**: Ohne die Vier-Augen-Prüfung in `selbstauskunftEntscheiden` wird der Test S5 rot.

Nicht im Browser belegt: „Abweichend“ der Beschäftigten (die Telefon- und Tabletschale bietet nur „Wie geplant“; der Antrag geht hier über die API
der App), gestempelter Tag und offener Vortag (Stempel entstehen nur über die Stempeluhr am laufenden Tag; Abweisung geprüft in
`pruefungen/selbstauskunft.test.js`) und Monatsabschluss über die Schaltfläche.
