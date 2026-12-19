/* ==========================================================================
   Review W10 I-d und I-e zur Zusage (Koordinator 2026-12-03)

   I-d: Ist für dieselbe Lücke ein Bedarf von 2 oder mehr offen, schließt die erste Zusage die übrigen Angebote nur, wenn
        die Lücke danach wirklich geschlossen ist; sonst bleiben sie offen. (Ohne festgelegten Bedarf wie bisher: das
        Angebot ist die Entscheidung der Planung, die übrigen verfallen.)
   I-e: Eine Zusage erzeugt eine kurze Mitteilung an die Planung (die anbietende Person), wie der Sofortweg eine an die
        Betroffenen — reservierte Kennung, nur vom Server, Zustellung über den Aufrufer.
   Alles synthetisch.
   ========================================================================== */
import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { aufgeloesterMonat, planInhaltHash } from "../server/lib/entwurfsmodell.mjs";
import { zusagenAktion } from "../server/lib/einsatz-zusagen.mjs";
import { nurVomServer, ZUSTELLARTEN } from "../server/lib/mitteilungen.mjs";
import { HINWEIS_TITEL } from "../server/lib/zustellregeln.mjs";
import { ZUSTELLARTEN as ZUSTELLARTEN_OBERFLAECHE } from "../src/lib/zustellung.js";

const YM = "2099-05";
const JETZT = new Date("2099-05-10T10:00:00Z");
let wurzel, laden, B, raumNr = 0;

const person = (id, rolle = "mitarbeiter") => ({ id, vorname: `V${id}`, nachname: `N${id}`, rolle, bereich: "e1",
  eintritt: "2020-01-01", zugehoerigkeit: [{ ab: "2020-01-01", einheitId: "e1" }] });
const angebot = (id, personId, extra = {}) => ({ id, personId, typ: "einsatz", status: "offen", erstellt: "1.5.2099", antwort: "",
  von: "2099-05-12", bis: "2099-05-12", dienstId: "M", text: "Einsatzanfrage der Planung", angebotVon: "p1", angebotAm: "2099-05-01T08:00:00.000Z", ...extra });
/* Folge F F S frei: am 12. alle frei. Dienst „M“ mit Mindestbesetzung `bedarf`. */
function betrieb({ bedarf = 2, version = 0 } = {}) {
  const mindest = { mo_do: bedarf, fr: bedarf, sa: bedarf, so: bedarf };
  const m = { id: "m1", name: "Haus m1", einheiten: [{ id: "e1", name: "WB" }],
    dienstarten: [{ id: "F", name: "Früh", start: "06:00", ende: "14:00" }, { id: "S", name: "Spät", start: "14:00", ende: "22:00" },
      { id: "M", name: "Mitte", start: "10:00", ende: "18:00", ...(bedarf ? { mindest } : {}) }],
    zyklus: { tage: ["F", "F", "S", "-"] }, anker: "2099-05-01",
    personen: [person("a1"), person("a2"), person("a3"), person("p1", "planer")],
    abweichungen: {}, abwesenheiten: [], erfassung: {}, einstempeln: {}, aenderungen: [], nachrichten: [], einspruenge: [],
    anfragen: [angebot("r1", "a1"), angebot("r2", "a2"), angebot("r3", "a3")],
    freigaben: version ? { [YM]: { stand: version, zeit: "2099-05-01T08:00:00.000Z", durch: null } } : {},
    einstellungen: { entwurfsmodell: { aktiv: true, am: "2099-04-01T08:00:00Z", von: "p1" } }, entwurfAbweichungen: {}, entwuerfe: {} };
  if (version) {
    const inhalt = planInhaltHash(aufgeloesterMonat(m, YM));
    m.veroeffentlichung = { [YM]: { version, inhalt, am: "2099-05-01T08:00:00Z", von: "p1", rolle: "planer", art: "veroeffentlichung",
      verlauf: [{ version, art: "veroeffentlichung", am: "2099-05-01T08:00:00Z", von: "p1", inhalt, geaendert: 0 }] } };
  }
  return m;
}
const MA = (r, p) => ({ rolle: "mitarbeiter", person: p, bestand: r, betrieb: 0, mandantId: "m1" });
async function raum(m) {
  const r = `p18-11e-raum-${++raumNr}`;
  await B.bestandSchreiben(laden(), r, { version: 9, mandanten: [m] }, { durch: "Pruefung" });
  return r;
}
const lesen = async (r) => (await B.bestandLesen(laden(), r)).bestand.mandanten[0];
const zusagen = (r, id, p, an = false) => zusagenAktion({ store: laden(), sitzung: MA(r, p), rumpf: { anfrage: id }, jetzt: JETZT }, an);
const status = (m) => Object.fromEntries(m.anfragen.map((a) => [a.id, a.status]));

beforeAll(async () => {
  wurzel = await mkdtemp(path.join(tmpdir(), "centric-p18-11e-"));
  process.env.CENTRIC_DATEN = wurzel;
  process.env.CENTRIC_ABLAGE = "dateien";
  process.env.CENTRIC_PFEFFER = "pfeffer-nur-zum-pruefen-0123456789";
  const { getStore } = await import("../server/lib/ablage.mjs");
  laden = () => getStore({ name: "centric", consistency: "strong" });
  B = await import("../server/lib/bestand.mjs");
}, 60000);
afterAll(async () => { await rm(wurzel, { recursive: true, force: true }); });

describe("I-d: Bedarf 2 — die übrigen Angebote bleiben offen, bis die Lücke geschlossen ist", () => {
  it("Pflicht-Mutation: erste Zusage lässt r2/r3 offen, die zweite schließt die Lücke und lässt r3 verfallen", async () => {
    const r = await raum(betrieb({ bedarf: 2 }));
    expect((await zusagen(r, "r1", "a1")).status).toBe(200);
    expect(status(await lesen(r))).toEqual({ r1: "genehmigt", r2: "offen", r3: "offen" });
    expect((await zusagen(r, "r2", "a2")).status).toBe(200);
    const m = await lesen(r);
    expect(status(m)).toEqual({ r1: "genehmigt", r2: "genehmigt", r3: "abgelehnt" });
    expect(m.anfragen[2].antwort).toBe("anderweitig besetzt");
    expect((await zusagen(r, "r3", "a3")).daten.code).toBe("angebot-unbekannt");
  });
  it("auch im versionsbezogenen Teil (Schalter an, Monat mit Version)", async () => {
    const r = await raum(betrieb({ bedarf: 2, version: 3 }));
    const e = await zusagen(r, "r1", "a1", true);
    expect(e.status, JSON.stringify(e.daten)).toBe(200);
    expect(e.daten.version).toBe(4);
    expect(status(await lesen(r))).toEqual({ r1: "genehmigt", r2: "offen", r3: "offen" });
  });
  it("Bedarf 1: die übrigen verfallen sofort; ohne festgelegten Bedarf wie bisher ebenso", async () => {
    for (const bedarf of [1, 0]) {
      const r = await raum(betrieb({ bedarf }));
      expect((await zusagen(r, "r1", "a1")).status).toBe(200);
      expect(status(await lesen(r)), String(bedarf)).toEqual({ r1: "genehmigt", r2: "abgelehnt", r3: "abgelehnt" });
    }
  });
});

describe("I-e: Mitteilung an die Planung", () => {
  it("Pflicht-Mutation: direkte Zusage → kurze Mitteilung an die anbietende Person, nur vom Server, zugestellt über den Aufrufer", async () => {
    const r = await raum(betrieb({ bedarf: 1 }));
    const e = await zusagen(r, "r1", "a1");
    const m = await lesen(r);
    const n = m.nachrichten.filter((x) => x.personId === "p1");
    expect(n).toHaveLength(1);
    /* Review W10 L-27: eigene Art, nicht dringend, neutraler Titel. */
    expect(n[0]).toMatchObject({ art: "einsatzZugesagt", dringend: false, titel: "Einsatz zugesagt", ziel: "plan", quelle: { art: "einsatzzusage", anfrage: "r1" } });
    expect(n[0].text).toMatch(/Va1 Na1/);
    expect(n[0].text).toMatch(/12\.05\./);
    expect(n[0].text).toMatch(/Mitte/);
    expect(nurVomServer({ id: n[0].id })).toBe(true);
    expect(e.zustellen).toEqual([n[0].id]);
    expect(e.daten.mitteilungen).toBe(1);
  });
  it("versionsbezogen: die Planung zusätzlich zur Mitteilung an die Person", async () => {
    const r = await raum(betrieb({ bedarf: 1, version: 3 }));
    const e = await zusagen(r, "r1", "a1", true);
    const m = await lesen(r);
    const an = m.nachrichten.map((x) => x.personId).sort();
    expect(an).toEqual(["a1", "p1"]);
    expect(e.zustellen).toHaveLength(2);
  });
  it("L-27: Art einsatzZugesagt — nicht dringend, normales Versandlimit, neutraler Hinweistitel, Oberfläche gleich", () => {
    expect(ZUSTELLARTEN.einsatzZugesagt).toEqual({ mail: true, push: true, dringend: false });
    expect(ZUSTELLARTEN_OBERFLAECHE.einsatzZugesagt).toMatchObject({ mail: true, push: true, dringend: false });
    expect(HINWEIS_TITEL.einsatzZugesagt).toBe("Einsatz zugesagt");
    expect(HINWEIS_TITEL.einsatzZugesagt).not.toMatch(/ringend/);
  });
  it("Pflicht-Mutation I-g: nur an eine anbietende Person, die heute plan.edit.* hat", async () => {
    for (const rolle of ["mitarbeiter", "betriebsrat"]) {
      const m0 = betrieb({ bedarf: 1 });
      m0.personen = m0.personen.map((p) => (p.id === "p1" ? { ...p, rolle } : p));
      const r = await raum(m0);
      const e = await zusagen(r, "r1", "a1");
      expect(e.status).toBe(200);
      expect((await lesen(r)).nachrichten, rolle).toEqual([]);
    }
    const m1 = betrieb({ bedarf: 1 });
    m1.personen = m1.personen.map((p) => (p.id === "p1" ? { ...p, rolle: "subplaner" } : p));
    const r1 = await raum(m1);
    await zusagen(r1, "r1", "a1");
    expect((await lesen(r1)).nachrichten.map((x) => x.personId)).toEqual(["p1"]);
  });
  it("ist die anbietende Person nicht mehr aktiv, keine Mitteilung", async () => {
    const m0 = betrieb({ bedarf: 1 });
    m0.personen = m0.personen.map((p) => (p.id === "p1" ? { ...p, austritt: "2099-05-01" } : p));
    const r = await raum(m0);
    const e = await zusagen(r, "r1", "a1");
    expect(e.status).toBe(200);
    expect((await lesen(r)).nachrichten).toEqual([]);
  });
});
