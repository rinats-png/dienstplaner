/* Prüfhilfe (WP-I4/I29): Raum mit Sitzungen je Rolle und Aufrufe über den echten Handler. Nur synthetische Daten. */
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";

const WIRT = "127.0.0.1:3000";
export const ROLLEN = Object.freeze({ LT: ["l1", "leitung"], PL: ["pl1", "planer"], SV: ["s1", "subplaner"], MA: ["a1", "mitarbeiter"], BR: ["b1", "betriebsrat"], DLT: ["l1", "leitung", true] });

export async function umgebung() {
  const wurzel = await mkdtemp(path.join(tmpdir(), "centric-auswertung-"));
  process.env.CENTRIC_DATEN = wurzel;
  process.env.CENTRIC_ABLAGE = "dateien";
  process.env.CENTRIC_PFEFFER = "pfeffer-nur-zum-pruefen-0123456789";
  const schutz = await import("../../server/lib/schutz.mjs");
  for (const art of Object.keys(schutz.GRENZEN)) schutz.GRENZEN[art] = { ...schutz.GRENZEN[art], versuche: 1000000 };
  const { getStore } = await import("../../server/lib/ablage.mjs");
  const laden = () => getStore({ name: "centric", consistency: "strong" });
  const daten = (await import("../../server/funktionen/daten.mjs")).default;
  const B = await import("../../server/lib/bestand.mjs"), G = await import("../../server/lib/gestalt.mjs");
  const { sitzungAnlegen } = await import("../../server/lib/sitzungen.mjs");
  let nr = 0;
  return {
    async raum(name, bestand) {
      await B.bestandSchreiben(laden(), name, G.personenAngleichen(bestand), { durch: "Pruefung" });
      const t = {};
      for (const [k, [person, rolle, demo]] of Object.entries(ROLLEN))
        t[k] = (await sitzungAnlegen({ bestand: name, name: `Stab ${person}`, rolle, person, betrieb: 0, mandantId: bestand.mandanten[0].id,
          einheit: rolle === "subplaner" ? bestand.mandanten[0].einheiten[0].id : null, ...(demo ? { demo: true } : {}) }, 30 * 24 * 3600 * 1000)).token;
      return { name, t };
    },
    async post(weg, rumpf, token) {
      nr += 1;
      const kopf = { host: WIRT, origin: `http://${WIRT}`, "x-forwarded-for": `10.83.0.${nr % 250}`, "content-type": "application/json" };
      if (token) kopf.authorization = `Bearer ${token}`;
      const a = await daten(new Request(`http://${WIRT}/api/${weg}`, { method: "POST", headers: kopf, body: JSON.stringify(rumpf ?? {}) }), {});
      let d = {}; try { d = await a.json(); } catch { /* leer */ }
      return { status: a.status, ...d };
    },
    async abdruck(name) { const l = await B.bestandLesenStreng(laden(), name); return JSON.stringify({ stand: l.stand, bestand: l.bestand }); },
    aufraeumen: () => rm(wurzel, { recursive: true, force: true }),
  };
}

/** Personen des Stabs zu den Sitzungen oben. */
export const stab = (einheit) => Object.values(ROLLEN).filter((x, i, a) => a.findIndex((y) => y[0] === x[0]) === i)
  .map(([id, rolle]) => ({ id, vorname: "Stab", nachname: `Stabname-${id}`, rolle, status: "aktiv", wochenstunden: 40, bereich: rolle === "subplaner" ? einheit : "ALLE",
    qualifikationen: [], imSchichtdienst: false }));
