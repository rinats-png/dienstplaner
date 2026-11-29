// Synthetischer kleiner Betrieb für die Prüfungen des Planer-Rechenpools (B-4): nur Testdaten, deterministisch.
// Aufbau wie werkzeug/messung-last-planer.mjs (Früh/Spät/Nacht, Bedarf mit der Personenzahl skaliert, Bestandsplan mit Lücken).
import { baueLeerenBetrieb } from "../../server/lib/leerbetrieb.mjs";

export const YM = "2026-12", HEUTE = "2026-11-30";
const T0 = "2026-11-28T10:00:00.000Z";
const FREI = { betrieb: { an: true, am: T0, vonRolle: "leitung" }, betriebsratFrage: { antwort: "nein", am: T0, vonRolle: "leitung" }, planerSchalter: { an: true, am: T0, vonRolle: "leitung" } };
const tag = (i) => `${YM}-${String(i).padStart(2, "0")}`;

/** Betrieb mit n Personen; jede siebte Stelle bleibt im Bestandsplan offen (der Planer hat etwas zu tun). */
export function kleinerBetrieb(n = 12) {
  const m = baueLeerenBetrieb({ name: "Rechenpool-Test", branche: "pflege", email: "test@example.org", land: "HE", raum: "r-test" }).mandanten[0];
  const e = m.einheiten[0].id;
  m.personen = Array.from({ length: n }, (_, i) => ({ id: `tp-${1000 + i}`, vorname: "Test", nachname: `Person${i}`, geburtstag: "1980-05-05", eintritt: "2020-01-01",
    zugehoerigkeit: [{ einheitId: e, ab: "2020-01-01" }], wochenstunden: i % 4 ? 40 : 30, status: "aktiv", qualifikationen: [] }));
  const bedarf = [Math.ceil(0.22 * n), Math.ceil(0.18 * n), Math.ceil(0.08 * n)];
  m.dienstarten.forEach((d, k) => { const b = bedarf[k]; d.mindest = { mo_do: b, fr: b, sa: b, so: b }; });
  m.einstellungen.kiSteuerung = structuredClone(FREI);
  let ptr = 0, slot = 0;
  for (let t = 1; t <= 31; t++) {
    m.dienstarten.forEach((d, k) => {
      let brauch = bedarf[k] - (slot++ % 7 === 0 ? 1 : 0);
      for (let s = 0; s < n && brauch > 0; s++) {
        const i = (ptr + s) % n, key = `tp-${1000 + i}|${tag(t)}`;
        if (key in m.abweichungen || (t > 1 && m.abweichungen[`tp-${1000 + i}|${tag(t - 1)}`])) continue;
        m.abweichungen[key] = d.id; brauch--; ptr = i + 1;
      }
    });
  }
  return m;
}
