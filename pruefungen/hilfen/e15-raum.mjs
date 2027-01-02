/* Prüfhilfe E-15: echter Handler (server/funktionen/daten.mjs) mit einem kleinen Prüfbetrieb und Sitzungen je Rolle.
   Muster wie pruefungen/wp48-teilweg.test.js. Nur synthetische Daten. */
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";

export const S = (mo_do, fr = mo_do, sa = mo_do, so = mo_do) => ({ mo_do, fr, sa, so });
export const kopie = (x) => JSON.parse(JSON.stringify(x));
export const ROLLEN = {
  LT: { rolle: "leitung", person: "l1" }, PL: { rolle: "planer", person: "p1" }, KU: { rolle: "kunde", person: null },
  SV: { rolle: "subplaner", person: "s1", einheit: "e1" }, MA: { rolle: "mitarbeiter", person: "m0" },
  BR: { rolle: "betriebsrat", person: "r1" },
};
const WIRT = "127.0.0.1:3000";
const person = (id, rolle, einheit, extra = {}) => ({ id, vorname: "V", nachname: `N${id}`, rolle, bereich: einheit, status: "aktiv",
  qualifikationen: [], zugehoerigkeit: [{ ab: "2020-01-01", einheitId: einheit }], ...extra });

/** Prüfbetrieb: e1 (Schichtverantwortung s1, m0), e2 (b1), Springerpool (sp). */
export function betrieb({ bedarf = true, extra = {} } = {}) {
  return { version: 9, stand: 1, mandanten: [{
    id: "m1", name: "Haus", branche: "pflege", bundesland: "BE", einheitLabel: "Wohnbereich", status: "aktiv",
    einheiten: [{ id: "e1", name: "WB 1", versatzTage: 0, ...(bedarf ? { bedarf: { F: S(2, 2, 1, 1) } } : {}) },
      { id: "e2", name: "WB 2", versatzTage: 0, ...(bedarf ? { bedarf: { F: S(0), N: S(1) } } : {}) },
      { id: "pool", name: "Springer", pool: true, versatzTage: 0 }],
    dienstarten: [{ id: "F", name: "Früh", start: "06:00", ende: "14:00", pause: 30, mindest: S(1) },
      { id: "N", name: "Nacht", start: "22:00", ende: "06:00", pause: 30, mindest: S(1) }],
    zyklus: ["F", "F", "N", "N", "-", "-"], anker: "2026-01-05", einstellungen: { ruhezeit: 11, maxFolge: 6 },
    qualifikationen: [], personen: [person("m0", "mitarbeiter", "e1"), person("b1", "mitarbeiter", "e2"), person("r1", "betriebsrat", "ALLE"),
      person("s1", "subplaner", "e1"), person("p1", "planer", "ALLE"), person("l1", "leitung", "ALLE"),
      person("sp", "mitarbeiter", "pool", { springer: true })],
    abweichungen: {}, abwesenheiten: [], anfragen: [], erfassung: {}, einstempeln: {}, protokoll: [],
    ...extra,
  }] };
}

/** Umgebung aufsetzen; gibt die Werkzeuge zurück. Aufräumen mit `ende()`. */
export async function umgebung(name) {
  const wurzel = await mkdtemp(path.join(tmpdir(), `centric-${name}-`));
  process.env.CENTRIC_DATEN = wurzel;
  process.env.CENTRIC_ABLAGE = "dateien";
  process.env.CENTRIC_PFEFFER = "pfeffer-nur-zum-pruefen-0123456789";
  process.env.CENTRIC_TEILSPEICHERUNG = "true";
  const schutz = await import("../../server/lib/schutz.mjs");
  for (const art of Object.keys(schutz.GRENZEN)) schutz.GRENZEN[art] = { ...schutz.GRENZEN[art], versuche: 100000 };
  const { getStore } = await import("../../server/lib/ablage.mjs");
  const laden = () => getStore({ name: "centric", consistency: "strong" });
  const daten = (await import("../../server/funktionen/daten.mjs")).default;
  const B = await import("../../server/lib/bestand.mjs");
  const G = await import("../../server/lib/gestalt.mjs");
  const { sitzungAnlegen } = await import("../../server/lib/sitzungen.mjs");
  let nr = 0, raumNr = 0;
  const netz = 100 + (name.length % 100);
  async function anfrage(pfad, { methode = "GET", rumpf, token } = {}) {
    nr += 1;
    const kopf = { host: WIRT, origin: `http://${WIRT}`, "x-forwarded-for": `10.${netz}.${Math.floor(nr / 250) % 250}.${nr % 250}` };
    if (methode !== "GET") kopf["content-type"] = "application/json";
    if (token) kopf.authorization = `Bearer ${token}`;
    const a = await daten(new Request(`http://${WIRT}${pfad}`, { method: methode, headers: kopf,
      ...(methode === "GET" ? {} : { body: JSON.stringify(rumpf || {}) }) }), {});
    let d = {}; try { d = await a.json(); } catch { /* leer */ }
    return { status: a.status, ...d };
  }
  async function neuerRaum(opt = {}) {
    const raum = `${name}-${++raumNr}`;
    await B.bestandSchreiben(laden(), raum, G.personenAngleichen(G.uebergabenAngleichen(betrieb(opt))), { durch: "Pruefung" });
    const token = {};
    for (const [k, r] of Object.entries(ROLLEN))
      token[k] = (await sitzungAnlegen({ bestand: raum, name: `V N${r.person}`, rolle: r.rolle, person: r.person, betrieb: 0,
        mandantId: "m1", einheit: r.einheit || null }, 2 * 3600 * 1000)).token;
    return { raum, token };
  }
  const roh = async (raum) => (await B.bestandLesen(laden(), raum)).bestand;
  /** GET, ändern (Betrieb), PUT. */
  async function putMit(token, aendern) {
    const g = await anfrage("/api/bestand", { token });
    if (g.status !== 200) return g;
    const b = kopie(g.bestand);
    aendern(b.mandanten[0]);
    return anfrage("/api/bestand", { methode: "PUT", token, rumpf: { bestand: b, etag: g.etag, durch: "Pruefung" } });
  }
  /** Teilweg (WP-48): POST /api/bestand/teile. */
  const teile = (token, rumpf) => anfrage("/api/bestand/teile", { methode: "POST", token, rumpf });
  /** Sicherung des heutigen Stands (optional verändert) ablegen; gibt die Marke zurück. */
  async function sicherungAblegen(raum, aendern = () => {}) {
    const { markeNeu } = await import("../../server/lib/sicherungen.mjs");
    const marke = markeNeu(new Date());
    const b = kopie(await roh(raum));
    aendern(b.mandanten[0]);
    await laden().setJSON(`sicherung:${raum}:${marke}`, b, { metadata: { zeit: new Date().toISOString(), durch: "Leitung" } });
    return marke;
  }
  async function ende() {
    delete process.env.CENTRIC_TEILSPEICHERUNG;
    await rm(wurzel, { recursive: true, force: true });
  }
  return { anfrage, neuerRaum, roh, putMit, teile, sicherungAblegen, laden, sitzungAnlegen, ende };
}
