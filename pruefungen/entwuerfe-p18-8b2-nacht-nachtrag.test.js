/* ==========================================================================
   P18-8b2 — Review W10 M-3 (Nachtdienst über Mitternacht) und Nachweis „nachtrag“
   --------------------------------------------------------------------------
   M-3 (Koordinator 2026-12-03): Ein Dienst von gestern, der über Mitternacht noch läuft, zählt wie heute — Sofortweg mit
   Mitteilung, PUT gesperrt, bis er endet (genaue Dienstzeit, Betriebszone). Tests um 00:30 und 02:30 Berlin und nach
   Dienstende.
   Nachtrag (Low): Rückwirkende PUT-Änderungen an veröffentlichten Tagen hängen einen Verlaufseintrag „nachtrag“ an —
   ohne neue Version, ohne Mitteilung, nur Zahl und Tage.
   Feste Zeitpunkte (Mai: Berlin = UTC+2). Alles synthetisch.
   ========================================================================== */
import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { mkdtemp, rm } from "node:fs/promises";
import { readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { aufgeloesterMonat, planInhaltHash, pruefeEntwurfsmodell, laeuftNochVomVortag, dienstzeitenVon, dienstzeitenFuerVersion, verlaufBegrenzen,
  versionNachWiederherstellung, NACHTRAG_HOECHSTENS } from "../server/lib/entwurfsmodell.mjs";
import { direkteAenderungGesperrt, nachtragVermerken } from "../server/lib/plan-entwurf.mjs";
import { sofortAktion } from "../server/lib/plan-sofort.mjs";

const WURZEL = path.join(import.meta.dirname, "..");
const YM = "2099-05";
const UM_0030 = new Date("2099-05-09T22:30:00Z");   // 10.05. 00:30 Berlin
const UM_0230 = new Date("2099-05-10T00:30:00Z");   // 10.05. 02:30 Berlin
const UM_0630 = new Date("2099-05-10T04:30:00Z");   // 10.05. 06:30 Berlin — Nachtdienst (bis 06:00) vorbei
let wurzel, laden, B, raumNr = 0;

const person = (id, rolle = "mitarbeiter") => ({ id, vorname: `V${id}`, nachname: `N${id}`, rolle, bereich: "e1",
  eintritt: "2020-01-01", zugehoerigkeit: [{ ab: "2020-01-01", einheitId: "e1" }] });
/* Alle frei; a1 hat am 09. Nacht (22:00–06:00). Version 3. */
function betrieb(extra = {}) {
  const m = { id: "m1", name: "Haus", einheiten: [{ id: "e1", name: "WB" }],
    dienstarten: [{ id: "F", name: "Früh", start: "06:00", ende: "14:00" }, { id: "N", name: "Nacht", start: "22:00", ende: "06:00" }],
    zyklus: { tage: ["-"] }, anker: "2099-05-01",
    personen: [person("a1"), person("b1"), person("p1", "planer"), person("l1", "leitung")],
    abweichungen: { "a1|2099-05-09": "N" }, abwesenheiten: [], erfassung: {}, einstempeln: {}, anfragen: [], aenderungen: [], nachrichten: [],
    freigaben: { [YM]: { stand: 3, zeit: "2099-05-01T08:00:00.000Z", durch: null } },
    einstellungen: { entwurfsmodell: { aktiv: true, am: "2099-04-01T08:00:00Z", von: "l1" } },
    entwurfAbweichungen: {}, entwuerfe: {}, ...extra };
  const inhalt = planInhaltHash(aufgeloesterMonat(m, YM));
  m.veroeffentlichung = { [YM]: { version: 3, inhalt, am: "2099-05-01T08:00:00Z", von: "p1", rolle: "planer", art: "veroeffentlichung",
    dienstzeiten: dienstzeitenVon(m),
    verlauf: [{ version: 3, art: "veroeffentlichung", am: "2099-05-01T08:00:00Z", von: "p1", inhalt, geaendert: 0 }] } };
  return m;
}
const ohneZeiten = (m) => ({ ...m, veroeffentlichung: { [YM]: (({ dienstzeiten: _d, ...v }) => v)(m.veroeffentlichung[YM]) } });
const UM_0130 = new Date("2099-05-09T23:30:00Z");   // 10.05. 01:30 Berlin
const UM_1159 = new Date("2099-05-10T09:59:00Z");   // 10.05. 11:59 Berlin
const UM_1200 = new Date("2099-05-10T10:00:00Z");   // 10.05. 12:00 Berlin
const mit = (m, abw) => ({ ...m, abweichungen: abw });
const ERSATZ = { "a1|2099-05-09": "-", "b1|2099-05-09": "N" };

beforeAll(async () => {
  wurzel = await mkdtemp(path.join(tmpdir(), "centric-p18-8b2-"));
  process.env.CENTRIC_DATEN = wurzel;
  process.env.CENTRIC_ABLAGE = "dateien";
  process.env.CENTRIC_PFEFFER = "pfeffer-nur-zum-pruefen-0123456789";
  const { getStore } = await import("../server/lib/ablage.mjs");
  laden = () => getStore({ name: "centric", consistency: "strong" });
  B = await import("../server/lib/bestand.mjs");
}, 60000);
afterAll(async () => { await rm(wurzel, { recursive: true, force: true }); });

describe("M-3 laeuftNochVomVortag (rein, genaue Dienstzeit)", () => {
  const m = betrieb();
  it("Nacht vom 09. läuft um 00:30 und 02:30, um 06:30 nicht mehr; Früh nie; andere Tage nie", () => {
    expect(laeuftNochVomVortag(m, "N", "2099-05-09", UM_0030)).toBe(true);
    expect(laeuftNochVomVortag(m, "N", "2099-05-09", UM_0230)).toBe(true);
    expect(laeuftNochVomVortag(m, "N", "2099-05-09", UM_0630)).toBe(false);
    expect(laeuftNochVomVortag(m, "N", "2099-05-09", new Date("2099-05-10T03:59:59Z"))).toBe(true);   // 05:59:59
    expect(laeuftNochVomVortag(m, "N", "2099-05-09", new Date("2099-05-10T04:00:00Z"))).toBe(false);  // 06:00 Ende
    expect(laeuftNochVomVortag(m, "F", "2099-05-09", UM_0230)).toBe(false);
    expect(laeuftNochVomVortag(m, "-", "2099-05-09", UM_0230)).toBe(false);
    expect(laeuftNochVomVortag(m, "N", "2099-05-08", UM_0230)).toBe(false);
    expect(laeuftNochVomVortag(m, "N", "2099-05-10", UM_0230)).toBe(false);
    expect(laeuftNochVomVortag(m, "X", "2099-05-09", UM_0230)).toBe(true);      // nicht in der Version: fail-closed bis 12:00
    expect(laeuftNochVomVortag(m, "X", "2099-05-09", UM_1200)).toBe(false);
  });

  it("Review W10 L-4: die Dienstzeit kommt aus der Version, nicht aus den jetzigen Dienstarten", () => {
    const gekuerzt = { ...m, dienstarten: m.dienstarten.map((d) => (d.id === "N" ? { ...d, ende: "23:00" } : d)) };
    expect(laeuftNochVomVortag(gekuerzt, "N", "2099-05-09", UM_0130)).toBe(true);
    /* Zwei Schritte (erst Dienstart kürzen, dann Zelle ändern): die Sperre hält. */
    expect(direkteAenderungGesperrt(gekuerzt, mit(gekuerzt, ERSATZ), true, "2099-05-10", UM_0130)).toEqual({ code: "entwurf-noetig" });
  });

  it("Review W10 L-4: Version ohne Dienstzeiten — fail-closed bis 12:00 für jeden Dienst von gestern", () => {
    const o = ohneZeiten(m);
    expect(laeuftNochVomVortag(o, "N", "2099-05-09", UM_0630)).toBe(true);
    expect(laeuftNochVomVortag(o, "F", "2099-05-09", UM_1159)).toBe(true);
    expect(laeuftNochVomVortag(o, "N", "2099-05-09", UM_1200)).toBe(false);
    expect(laeuftNochVomVortag(o, "-", "2099-05-09", UM_0230)).toBe(false);
    expect(laeuftNochVomVortag(ohneZeiten(m), "N", "2099-05-08", UM_0230)).toBe(false);
  });

  it("Ende „24:00“ (zulässig, zeiterfassung uebernacht): Ende um Mitternacht — nach 00:00 läuft der Dienst nicht mehr", () => {
    const s24 = { ...m, veroeffentlichung: { [YM]: { ...m.veroeffentlichung[YM], dienstzeiten: { ...m.veroeffentlichung[YM].dienstzeiten,
      S2: { start: "16:00", ende: "24:00" } } } } };
    expect(pruefeEntwurfsmodell(s24)).toBeNull();
    const kaputt = (z) => ({ ...m, veroeffentlichung: { [YM]: { ...m.veroeffentlichung[YM], dienstzeiten: z } } });
    expect(pruefeEntwurfsmodell(kaputt({ N: { start: "22:00", ende: "25:00" } }))).not.toBeNull();
    expect(pruefeEntwurfsmodell(kaputt({ N: { start: "24:00", ende: "06:00" } }))).not.toBeNull();
    expect(pruefeEntwurfsmodell(kaputt({ N: { start: "22:00", ende: "06:00", name: "Nacht" } }))).not.toBeNull();
    expect(pruefeEntwurfsmodell(kaputt([]))).not.toBeNull();
    expect(laeuftNochVomVortag(s24, "S2", "2099-05-09", UM_0030)).toBe(false);
    expect(laeuftNochVomVortag(s24, "S2", "2099-05-09", new Date("2099-05-09T21:59:00Z"))).toBe(false);   // 23:59 am 09.: noch kein Vortag
  });
});

describe("M-3 PUT-Sperre: der laufende Nachtdienst von gestern zählt wie heute", () => {
  const m = betrieb();
  it("Pflicht-Mutation: Ersatz in der laufenden Nacht um 00:30 und 02:30 gesperrt, nach Dienstende frei", () => {
    for (const j of [UM_0030, UM_0230])
      expect(direkteAenderungGesperrt(m, mit(m, ERSATZ), true, "2099-05-10", j)).toEqual({ code: "entwurf-noetig" });
    expect(direkteAenderungGesperrt(m, mit(m, ERSATZ), true, "2099-05-10", UM_0630)).toBeNull();
  });
  it("auch eine neu eingetragene Nacht von gestern (nur der neue Wert läuft) ist gesperrt", () => {
    const ohne = mit(m, {});
    expect(direkteAenderungGesperrt(ohne, mit(ohne, { "b1|2099-05-09": "N" }), true, "2099-05-10", UM_0230)).toEqual({ code: "entwurf-noetig" });
  });
  it("vorgestern und Frühdienste von gestern bleiben frei", () => {
    expect(direkteAenderungGesperrt(m, mit(m, { "a1|2099-05-09": "N", "b1|2099-05-08": "N" }), true, "2099-05-10", UM_0230)).toBeNull();
    expect(direkteAenderungGesperrt(m, mit(m, { "a1|2099-05-09": "N", "b1|2099-05-09": "F" }), true, "2099-05-10", UM_0230)).toBeNull();
  });
  it("ohne Zeitpunkt (nur Tag) rechnet die Sperre mit 12:00 des Tages — kein Nachtdienst läuft dann noch", () => {
    expect(direkteAenderungGesperrt(m, mit(m, ERSATZ), true, "2099-05-10")).toBeNull();
  });
});

describe("M-3 Sofortweg: der laufende Nachtdienst von gestern", () => {
  async function raum(mandanten) {
    const r = `p18-8b2-raum-${++raumNr}`;
    await B.bestandSchreiben(laden(), r, { version: 9, mandanten }, { durch: "Pruefung" });
    return r;
  }
  const PL = (raum) => ({ rolle: "planer", person: "p1", bestand: raum, betrieb: 0, mandantId: "m1" });
  const sofort = (r, jetzt) => sofortAktion({ store: laden(), sitzung: PL(r),
    rumpf: { ym: YM, basisVersion: 3, zellen: [{ person: "a1", tag: "2099-05-09", wert: "-" }, { person: "b1", tag: "2099-05-09", wert: "N" }] }, jetzt }, true);
  const pub = (m) => (m.nachrichten || []).filter((n) => String(n.id).startsWith("n-pub-"));

  for (const [wann, jetzt] of [["00:30", UM_0030], ["02:30", UM_0230]])
    it(`Pflicht-Mutation: Krank-Ersatz in der laufenden Nacht um ${wann}: neue Version, Mitteilung an die Ersatzperson`, async () => {
      const m0 = betrieb({ abwesenheiten: [{ id: "k1", personId: "a1", von: "2099-05-09", bis: "2099-05-10", art: "krank" }] });
      const r = await raum([m0]);
      const e = await sofort(r, jetzt);
      expect(e.status, JSON.stringify(e.daten)).toBe(200);
      expect(e.daten).toMatchObject({ version: 4, aenderungen: 2, mitteilungen: 1 });
      const m = (await B.bestandLesen(laden(), r)).bestand.mandanten[0];
      expect(m.abweichungen).toEqual(ERSATZ);
      const ns = pub(m);
      expect(ns.map((n) => n.personId)).toEqual(["b1"]);
      expect(ns[0].text).toContain("Sa 09.05.: frei → Nacht");
      expect(ns[0].text).toContain("sofort wirksam");
      expect(pruefeEntwurfsmodell(m)).toBeNull();
    });

  it("nach Dienstende (06:30): vergangen, nichts geschrieben", async () => {
    const r = await raum([betrieb()]);
    const vorher = await B.bestandLesen(laden(), r);
    const e = await sofort(r, UM_0630);
    expect(e.status).toBe(409);
    expect(e.daten.code).toBe("vergangen");
    expect((await B.bestandLesen(laden(), r)).stand).toBe(vorher.stand);
  });

  it("vorgestern bleibt vergangen, auch während einer laufenden Nacht", async () => {
    const r = await raum([betrieb()]);
    const e = await sofortAktion({ store: laden(), sitzung: PL(r),
      rumpf: { ym: YM, basisVersion: 3, zellen: [{ person: "b1", tag: "2099-05-08", wert: "N" }] }, jetzt: UM_0230 }, true);
    expect(e.daten.code).toBe("vergangen");
  });
});

describe("Nachweis „nachtrag“ (Low): rückwirkende PUT-Änderungen an veröffentlichten Tagen", () => {
  const m = betrieb();
  const AM = "2099-05-10T08:00:00.000Z";
  it("Pflicht-Mutation: Verlaufseintrag nachtrag ohne neue Version, nur Zahl und Tage; Form gültig", () => {
    const n = nachtragVermerken(m, mit(m, { "a1|2099-05-09": "N", "a1|2099-05-05": "F", "b1|2099-05-05": "F", "b1|2099-05-07": "N" }), true,
      { heute: "2099-05-10", am: AM, von: "p1" });
    const v = n.veroeffentlichung[YM];
    expect(v.version).toBe(3);
    expect(v.art).toBe("veroeffentlichung");
    expect(v.inhalt).toBe(m.veroeffentlichung[YM].inhalt);
    expect(v.verlauf.at(-1)).toEqual({ version: 3, art: "nachtrag", am: AM, von: "p1",
      inhalt: planInhaltHash(aufgeloesterMonat(n, YM)), geaendert: 3, tage: ["2099-05-05", "2099-05-07"] });
    expect(pruefeEntwurfsmodell(n)).toBeNull();
    expect(n.nachrichten).toEqual([]);
  });
  it("derselbe Tag und dieselbe Person: ein Eintrag, Tage vereinigt, Zahl addiert (kein Fluten des Verlaufs)", () => {
    const n1 = nachtragVermerken(m, mit(m, { "a1|2099-05-09": "N", "a1|2099-05-05": "F" }), true, { heute: "2099-05-10", am: AM, von: "p1" });
    const n2 = nachtragVermerken(n1, mit(n1, { "a1|2099-05-09": "N", "a1|2099-05-05": "F", "b1|2099-05-03": "F" }), true,
      { heute: "2099-05-10", am: "2099-05-10T09:00:00.000Z", von: "p1" });
    expect(n2.veroeffentlichung[YM].verlauf).toHaveLength(2);
    expect(n2.veroeffentlichung[YM].verlauf.at(-1)).toMatchObject({ art: "nachtrag", am: "2099-05-10T09:00:00.000Z", geaendert: 2,
      tage: ["2099-05-03", "2099-05-05"] });
    const n3 = nachtragVermerken(n2, mit(n2, { ...n2.abweichungen, "b1|2099-05-04": "F" }), true, { heute: "2099-05-10", am: AM, von: "l1" });
    expect(n3.veroeffentlichung[YM].verlauf).toHaveLength(3);
    expect(pruefeEntwurfsmodell(n3)).toBeNull();
  });
  it("nichts bei: Schalter aus, Betrieb nicht markiert, Monat ohne Version, keine Änderung, nur künftige Tage", () => {
    const geaendert = mit(m, { "a1|2099-05-09": "N", "a1|2099-05-05": "F" });
    expect(nachtragVermerken(m, geaendert, false, { heute: "2099-05-10", am: AM, von: "p1" })).toBe(geaendert);
    const ohneMarke = { ...m, einstellungen: {} };
    const g2 = mit(ohneMarke, { "a1|2099-05-09": "N", "a1|2099-05-05": "F" });
    expect(nachtragVermerken(ohneMarke, g2, true, { heute: "2099-05-10", am: AM, von: "p1" })).toBe(g2);
    const g3 = mit(m, { "a1|2099-05-09": "N", "a1|2099-04-05": "F" });
    expect(nachtragVermerken(m, g3, true, { heute: "2099-05-10", am: AM, von: "p1" })).toBe(g3);
    const g4 = mit(m, { ...m.abweichungen });
    expect(nachtragVermerken(m, g4, true, { heute: "2099-05-10", am: AM, von: "p1" })).toBe(g4);
  });
  it("Formprüfung: nachtrag nur mit gleicher Version und gültigen Tagen; als Art einer Version unzulässig", () => {
    const n = nachtragVermerken(m, mit(m, { "a1|2099-05-09": "N", "a1|2099-05-05": "F" }), true, { heute: "2099-05-10", am: AM, von: "p1" });
    const v = n.veroeffentlichung[YM];
    const mitV = (vv) => ({ ...n, veroeffentlichung: { [YM]: vv } });
    expect(pruefeEntwurfsmodell(mitV({ ...v, verlauf: [...v.verlauf.slice(0, -1), { ...v.verlauf.at(-1), version: 4 }] }))).not.toBeNull();
    expect(pruefeEntwurfsmodell(mitV({ ...v, verlauf: [...v.verlauf.slice(0, -1), { ...v.verlauf.at(-1), tage: ["2099-5-5"] }] }))).not.toBeNull();
    expect(pruefeEntwurfsmodell(mitV({ ...v, art: "nachtrag" }))).not.toBeNull();
    const z3 = v.verlauf[0];
    const nt = { ...v.verlauf.at(-1), version: 1 };   // Nachtrag zu einer früheren Version mitten im Verlauf
    expect(pruefeEntwurfsmodell(mitV({ ...v, verlauf: [{ ...z3, version: 2 }, nt, z3] }))).not.toBeNull();
    expect(pruefeEntwurfsmodell(mitV({ ...v, verlauf: [{ ...z3, version: 2 }, { ...nt, version: 2 }, z3] }))).toBeNull();
    expect(pruefeEntwurfsmodell(mitV({ ...v, verlauf: [{ ...v.verlauf[0], tage: ["2099-05-05"] }] }))).not.toBeNull();   // tage nur bei nachtrag
  });
  it("Review W10 L-5: 1000 abwechselnde PUTs — höchstens NACHTRAG_HOECHSTENS nachtrag je Monat, die ältesten zuerst; Versionseinträge bleiben", () => {
    expect(NACHTRAG_HOECHSTENS).toBe(100);
    let alt = m;
    for (let i = 0; i < 1000; i++) {
      const tag = `2099-05-0${(i % 8) + 1}`;
      const neu = mit(alt, { ...alt.abweichungen, [`a1|${tag}`]: alt.abweichungen[`a1|${tag}`] === "F" ? "-" : "F" });
      alt = nachtragVermerken(alt, neu, true, { heute: "2099-05-10", am: `2099-05-10T08:${String(i % 60).padStart(2, "0")}:00.000Z`, von: i % 2 ? "l1" : "p1" });
    }
    const verlauf = alt.veroeffentlichung[YM].verlauf;
    expect(verlauf.filter((z) => z.art === "nachtrag")).toHaveLength(100);
    expect(verlauf[0]).toEqual(m.veroeffentlichung[YM].verlauf[0]);                 // die Version bleibt
    expect(verlauf.at(-1).von).toBe("l1");                                          // der jüngste Nachtrag ist da
    /* L-5 (optional): der älteste verbliebene Nachtrag zählt, wie viele vor ihm verdrängt wurden. */
    const nt = verlauf.filter((z) => z.art === "nachtrag");
    expect(nt[0].verdraengt).toBeGreaterThan(0);
    expect(nt.slice(1).every((z) => z.verdraengt === undefined)).toBe(true);
    expect(nt[0].verdraengt + nt.length).toBeLessThanOrEqual(1000);              // höchstens so viele, wie entstanden
    expect(pruefeEntwurfsmodell(alt)).toBeNull();
  });

  it("Versionen haben die Dienstzeiten ihres Stands (Quelle für die laufende Nacht, L-4)", () => {
    for (const f of ["server/lib/plan-veroeffentlichen.mjs", "server/lib/plan-sofort.mjs", "server/lib/entwurfsmodell.mjs"])
      expect(readFileSync(path.join(WURZEL, f), "utf8"), f).toMatch(/dienstzeiten: dienstzeitenFuerVersion\(/);
  });

  it("daten.mjs: der PUT vermerkt den Nachtrag nach der offenen Fachprüfung (WeakMap) und nur mit der Konstante", () => {
    const d = readFileSync(path.join(WURZEL, "server/funktionen/daten.mjs"), "utf8");
    const i = d.indexOf("nachtragVermerken(");
    expect(i).toBeGreaterThan(d.indexOf("const offen = fachpruefungOffen(zuSchreiben);"));
    expect(d.slice(i - 600, i)).toMatch(/if \(ENTWURFSMODELL_AN === true\) \{/);
    expect(d).toMatch(/direkteAenderungGesperrt\(altNachId\.get\(x\.id\) \|\| null, x, ENTWURFSMODELL_AN, betriebstag\(jetztE\), jetztE\)/);
  });
});

describe("Review W10 L-5 (optional): Zähler „verdrängt“", () => {
  const n = (i) => ({ version: 3, art: "nachtrag", am: `2099-05-10T08:00:${String(i % 60).padStart(2, "0")}.000Z`, von: "p1", inhalt: "x", geaendert: 1, tage: ["2099-05-01"] });
  it("die verdrängten Nachträge werden am ältesten verbliebenen gezählt, auch über mehrere Läufe", () => {
    const v0 = { version: 3, art: "veroeffentlichung", am: "2099-05-01T08:00:00Z", von: "p1", inhalt: "x", geaendert: 0 };
    let v = verlaufBegrenzen([v0, ...Array.from({ length: NACHTRAG_HOECHSTENS + 5 }, (_, i) => n(i))]);
    expect(v[0]).toEqual(v0);
    expect(v.filter((z) => z.art === "nachtrag")).toHaveLength(NACHTRAG_HOECHSTENS);
    expect(v[1].verdraengt).toBe(5);
    v = verlaufBegrenzen([...v, n(1), n(2)]);
    expect(v[1].verdraengt).toBe(7);                                   // 5 mitgenommen + 2 neue
    expect(v.filter((z) => z.verdraengt !== undefined)).toHaveLength(1);
    expect(verlaufBegrenzen([v0, n(0)])[1].verdraengt).toBeUndefined();  // nichts verdrängt: kein Feld
  });
  it("Formprüfung: verdraengt nur am Nachtrag, ganze Zahl ≥ 1", () => {
    const m = betrieb();
    const v = m.veroeffentlichung[YM];
    const mitV = (z) => ({ ...m, veroeffentlichung: { [YM]: { ...v, verlauf: [...v.verlauf, { ...z, inhalt: v.inhalt }] } } });
    expect(pruefeEntwurfsmodell(mitV({ ...n(0), verdraengt: 3 }))).toBeNull();
    expect(pruefeEntwurfsmodell(mitV({ ...n(0), verdraengt: 0 }))).not.toBeNull();
    expect(pruefeEntwurfsmodell(mitV({ ...n(0), verdraengt: "3" }))).not.toBeNull();
    expect(pruefeEntwurfsmodell({ ...m, veroeffentlichung: { [YM]: { ...v, verlauf: [{ ...v.verlauf[0], verdraengt: 1 }] } } })).not.toBeNull();
  });
});

describe("Review W10 L-7: Dienstzeiten einer neuen Version — die länger laufende Fassung je Kennung", () => {
  const z = (start, ende) => ({ start, ende });
  it("dienstzeitenFuerVersion (rein): über Mitternacht schlägt gleichtägig, sonst das spätere Ende; Vorversion zählt mit", () => {
    const m = betrieb({ dienstarten: [{ id: "F", name: "Früh", start: "06:00", ende: "14:00" }, { id: "N", name: "Nacht", start: "22:00", ende: "23:00" },
      { id: "S", name: "Spät", start: "14:00", ende: "22:00" }, { id: "M", name: "Mitte", start: "20:00", ende: "24:00" }] });
    const vor = { dienstzeiten: { N: z("22:00", "06:00"), F: z("06:00", "12:00"), S: z("14:00", "23:30"), M: z("20:00", "02:00"), X: z("21:00", "07:00") } };
    expect(dienstzeitenFuerVersion(m, vor)).toEqual({
      N: z("22:00", "06:00"),     // Vorversion über Mitternacht, jetzt gekürzt auf 23:00
      F: z("06:00", "14:00"),     // jetzt länger
      S: z("14:00", "23:30"),     // Vorversion endet später
      M: z("20:00", "02:00"),     // 02:00 (Folgetag) schlägt 24:00
      X: z("21:00", "07:00"),     // nur noch in der Vorversion: bleibt
    });
    expect(dienstzeitenFuerVersion(m, null)).toEqual(dienstzeitenVon(m));
    expect(dienstzeitenFuerVersion(m, { dienstzeiten: { N: z("22:00", "07:00"), Q: z("xx", "07:00") } }).N).toEqual(z("22:00", "07:00"));
    expect(dienstzeitenFuerVersion(m, { dienstzeiten: { Q: z("xx", "07:00") } }).Q).toBeUndefined();   // Ungültiges nie übernommen
    /* Beide über Mitternacht: das spätere Ende. */
    const n2 = betrieb({ dienstarten: [{ id: "N", name: "Nacht", start: "22:00", ende: "05:00" }] });
    expect(dienstzeitenFuerVersion(n2, { dienstzeiten: { N: z("23:00", "06:00") } }).N).toEqual(z("23:00", "06:00"));
    expect(dienstzeitenFuerVersion(n2, { dienstzeiten: { N: z("23:00", "04:00") } }).N).toEqual(z("22:00", "05:00"));
  });

  async function raum(mandanten) {
    const r = `p18-8b2-l7-${++raumNr}`;
    await B.bestandSchreiben(laden(), r, { version: 9, mandanten }, { durch: "Pruefung" });
    return r;
  }
  it("Pflicht-Mutation: drei Schritte (Dienstart kürzen, Sofortänderung, PUT auf die laufende Nacht) — die Sperre hält", async () => {
    /* 1. PUT: die Nacht auf 22:00–23:00 kürzen (Stammdaten, keine Zelle — die Sperre lässt das zu). */
    const m0 = betrieb();
    const gekuerzt = { ...m0, dienstarten: m0.dienstarten.map((d) => (d.id === "N" ? { ...d, ende: "23:00" } : d)) };
    expect(direkteAenderungGesperrt(m0, gekuerzt, true, "2099-05-10", UM_0130)).toBeNull();
    /* 2. Sofortänderung an einem künftigen Tag: neue Version 4. */
    const r = await raum([gekuerzt]);
    const e = await sofortAktion({ store: laden(), sitzung: { rolle: "planer", person: "p1", bestand: r, betrieb: 0, mandantId: "m1" },
      rumpf: { ym: YM, basisVersion: 3, zellen: [{ person: "b1", tag: "2099-05-12", wert: "F" }] }, jetzt: UM_0130 }, true);
    expect(e.status, JSON.stringify(e.daten)).toBe(200);
    const m2 = (await B.bestandLesen(laden(), r)).bestand.mandanten[0];
    expect(m2.veroeffentlichung[YM].version).toBe(4);
    expect(m2.veroeffentlichung[YM].dienstzeiten.N).toEqual({ start: "22:00", ende: "06:00" });
    /* 3. PUT auf die laufende Nacht: gesperrt. */
    expect(direkteAenderungGesperrt(m2, mit(m2, { ...m2.abweichungen, ...ERSATZ }), true, "2099-05-10", UM_0130)).toEqual({ code: "entwurf-noetig" });
  });
  it("Wiederherstellung: die neue Version nimmt die länger laufende Fassung aus der jetzigen Version", () => {
    const alt = betrieb();
    const neu = { ...alt, dienstarten: alt.dienstarten.map((d) => (d.id === "N" ? { ...d, ende: "23:00" } : d)),
      abweichungen: { ...alt.abweichungen, "b1|2099-05-20": "F" } };
    const x = versionNachWiederherstellung(alt, neu, { am: "2099-05-10T08:00:00.000Z", heute: "2099-05-10", sitzung: { person: "l1", rolle: "leitung" } });
    expect(x.veroeffentlichung[YM].version).toBe(4);
    expect(x.veroeffentlichung[YM].dienstzeiten.N).toEqual({ start: "22:00", ende: "06:00" });
  });
  it("Veröffentlichen: dieselbe Zusammenführung mit der Vorversion des Monats (Quelltext)", () => {
    const q = readFileSync(path.join(WURZEL, "server/lib/plan-veroeffentlichen.mjs"), "utf8");
    expect(q).toMatch(/dienstzeiten: dienstzeitenFuerVersion\(m, b\.v\)/);
    expect(readFileSync(path.join(WURZEL, "server/lib/plan-sofort.mjs"), "utf8")).toMatch(/dienstzeiten: dienstzeitenFuerVersion\(m, v\)/);
    expect(readFileSync(path.join(WURZEL, "server/lib/entwurfsmodell.mjs"), "utf8")).toMatch(/dienstzeiten: dienstzeitenFuerVersion\(out, v\)/);
  });
});
