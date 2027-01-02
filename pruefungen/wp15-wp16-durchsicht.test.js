/* Unabhängige Durchsicht WP-15/WP-16 (12.12.2026): Regelhinweise der Freigabe (§ 3, § 5 ArbZG) und offene Anträge im
   allgemeinen Speichern. */
import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { regelHinweise } from "../server/lib/zeitregeln.mjs";
import { selbstauskunftStellen, selbstauskunftEntscheiden } from "../server/lib/selbstauskunft.mjs";

const WIRT = "127.0.0.1:3000";
const RAUM = "rev15-durchsicht";
let wurzel, laden, daten, B, Z, sitzungAnlegen, HEUTE, tag;
let nr = 0;
const rufe = async (methode, pfad, token, rumpf) => {
  nr += 1;
  const kopf = { host: WIRT, origin: `http://${WIRT}`, "content-type": "application/json",
    "x-forwarded-for": `10.16.0.${nr % 250}`, authorization: `Bearer ${token}` };
  const a = await daten(new Request(`http://${WIRT}/api/${pfad}`, { method: methode, headers: kopf, ...(rumpf ? { body: JSON.stringify(rumpf) } : {}) }), {});
  const roh = await a.text();
  let d = {}; try { d = JSON.parse(roh); } catch { /* leer */ }
  return { status: a.status, roh, ...d };
};
const person = (id, rolle) => ({ id, vorname: "V", nachname: id.toUpperCase(), rolle, bereich: "e1", status: "aktiv",
  geburtstag: "1985-01-01", wochenstunden: 39, zugehoerigkeit: [{ ab: "2020-01-01", einheitId: "e1" }] });
const ROLLEN = { l1: "leitung", p1: "planer", a1: "mitarbeiter" };
const token = async (id) => (await sitzungAnlegen({ bestand: RAUM, name: `V ${id}`, rolle: ROLLEN[id], person: id,
  betrieb: 0, mandantId: "m1", einheit: null }, 3600 * 1000)).token;
const mandant = async () => (await B.bestandLesen(laden(), RAUM)).bestand.mandanten[0];

beforeAll(async () => {
  wurzel = await mkdtemp(path.join(tmpdir(), "centric-rev15-"));
  process.env.CENTRIC_DATEN = wurzel;
  process.env.CENTRIC_ABLAGE = "dateien";
  process.env.CENTRIC_PFEFFER = "pfeffer-nur-zum-pruefen-0123456789";
  const { getStore } = await import("../server/lib/ablage.mjs");
  laden = () => getStore({ name: "centric", consistency: "strong" });
  daten = (await import("../server/funktionen/daten.mjs")).default;
  B = await import("../server/lib/bestand.mjs");
  Z = await import("../server/lib/zeiterfassung.mjs");
  ({ sitzungAnlegen } = await import("../server/lib/sitzungen.mjs"));
  HEUTE = Z.heuteBerlin();
  tag = (n) => Z.tagePlus(HEUTE, n);
  const abweichungen = {};
  for (const id of Object.keys(ROLLEN)) for (let n = 1; n <= 12; n++) abweichungen[`${id}|${tag(-n)}`] = "F";
  await B.bestandSchreiben(laden(), RAUM, { version: 9, mandanten: [{ id: "m1", name: "Haus",
    einheiten: [{ id: "e1", name: "WB 1" }], einstellungen: { ruhezeit: 11 },
    dienstarten: [{ id: "F", name: "Früh", start: "06:00", ende: "14:00", pause: 30 }],
    personen: Object.entries(ROLLEN).map(([id, r]) => person(id, r)),
    abweichungen, abwesenheiten: [], erfassung: {}, einstempeln: {}, anfragen: [], nachrichten: [] }] }, { durch: "Pruefung" });
}, 60000);
afterAll(async () => { if (wurzel) await rm(wurzel, { recursive: true, force: true }); });

const betrieb = (dienstarten, abweichungen) => ({ einstellungen: { ruhezeit: 11 }, einheiten: [{ id: "e1" }], dienstarten,
  personen: [person("a1", "mitarbeiter")], abweichungen, abwesenheiten: [], erfassung: {}, einstempeln: {} });
const genehmigen = (m, datum) => {
  const r = selbstauskunftStellen(m, m.personen[0], { personId: "a1" }, datum, { start: null, ende: null, grund: "" }, new Date("2026-03-20T10:00:00Z"), "sa-1", "2026-03-20");
  expect(r.status, r.grund).toBeUndefined();
  return selbstauskunftEntscheiden(r.mandant, { personId: "a1", datum, antragId: "sa-1", entscheidung: "genehmigt" }, { personId: "l1" }, new Date("2026-03-20T11:00:00Z"));
};

describe("Regelhinweise", () => {
  it("Freigabe „wie geplant“ eines geteilten Dienstes zählt beide Abschnitte (§ 3 ArbZG)", () => {
    const m = betrieb([{ id: "G", start: "06:00", ende: "12:00", pause: 0, zweiterAbschnitt: { start: "15:00", ende: "20:00" } }],
      { "a1|2026-03-18": "G" });
    const e = genehmigen(m, "2026-03-18");
    expect(e.hinweise.map((h) => h.code)).toContain("TAGESGRENZE");
  });

  it("Ruhezeit (§ 5) gegen einen „wie geplant“ bestätigten Nachbartag (Beginn und Ende leer = Planzeit)", () => {
    const m = betrieb([{ id: "S", start: "14:00", ende: "22:00", pause: 30 }], { "a1|2026-03-17": "S" });
    m.erfassung["a1|2026-03-17"] = { start: null, ende: null, bestaetigt: true, grund: "" };
    const davor = regelHinweise(m, "a1", "2026-03-18", { start: "06:00", ende: "14:00", pause: 30 });
    expect(davor.map((h) => h.code)).toContain("RUHEZEIT");
    const spiegel = betrieb([{ id: "F", start: "06:00", ende: "14:00", pause: 30 }], { "a1|2026-03-18": "F" });
    spiegel.erfassung["a1|2026-03-18"] = { start: null, ende: null, bestaetigt: true, grund: "" };
    const danach = regelHinweise(spiegel, "a1", "2026-03-17", { start: "14:00", ende: "22:00", pause: 30 });
    expect(danach.map((h) => h.code)).toContain("RUHEZEIT");
  });
});

describe("Offener Antrag im allgemeinen Speichern", () => {
  it("lässt sich nicht durch Weglassen des ganzen Tages löschen (403), auch nicht mit null", async () => {
    const t = tag(-2);
    const a = await rufe("POST", "zeit-bestaetigen", await token("a1"), { datum: t, start: null, ende: null, grund: "" });
    expect(a.status, a.roh).toBe(200);
    const tp = await token("p1");
    for (const [name, f] of [["weggelassen", (e, k) => { delete e[k]; }], ["null", (e, k) => { e[k] = null; }]]) {
      const g = await rufe("GET", "bestand", tp);
      const bestand = JSON.parse(JSON.stringify(g.bestand));
      f(bestand.mandanten[0].erfassung, `a1|${t}`);
      const p = await rufe("PUT", "bestand", tp, { bestand, etag: g.etag });
      const nachher = (await mandant()).erfassung[`a1|${t}`];
      expect(nachher && nachher.selbstauskunft && nachher.selbstauskunft.status, `${name}: ${p.status} ${p.roh.slice(0, 200)}`).toBe("offen");
    }
  });
});
