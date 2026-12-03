/* ==========================================================================
   P18 Entscheidung 4 — POST /api/einsatz-zusagen (WP-23 Option C), dunkel

   Eine offene Einsatzanfrage der Planung an GENAU die Person der Sitzung für GENAU diese Zelle ist die Berechtigung (kein
   plan.edit). Die Zusage wirkt über den Kern der Sofortänderung: neue Version sofortaenderung, Mitteilung, Abbild,
   Raumsperre; im selben Schreiben Angebot genehmigt, Einspringer-Eintrag, übrige Angebote der Lücke verfallen.
   Fremde, beantwortete, unbekannte Angebote: dieselbe Antwort (kein Existenzorakel). Ohne Schalter 404 wie ein
   unbekannter Weg. Alles synthetisch.
   ========================================================================== */
import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { mkdtemp, rm } from "node:fs/promises";
import { readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { aufgeloesterMonat, planInhaltHash, pruefeEntwurfsmodell } from "../server/lib/entwurfsmodell.mjs";
import { zusagenAktion, ZUSAGE_STATUS } from "../server/lib/einsatz-zusagen.mjs";
import { abbildSchluessel } from "../server/lib/plan-veroeffentlichen.mjs";

const WURZEL = path.resolve(import.meta.dirname, "..");
const YM = "2099-05";
const JETZT = new Date("2099-05-10T10:00:00Z");
let wurzel, laden, B, daten, sitzungAnlegen, raumNr = 0;

const person = (id, rolle = "mitarbeiter", extra = {}) => ({ id, vorname: `V${id}`, nachname: `N${id}`, rolle, bereich: "e1",
  eintritt: "2020-01-01", zugehoerigkeit: [{ ab: "2020-01-01", einheitId: "e1" }], ...extra });
const angebot = (id, personId, von, dienstId = "M", extra = {}) => ({ id, personId, typ: "einsatz", status: "offen", erstellt: "1.5.2099",
  antwort: "", von, bis: von, dienstId, text: "Einsatzanfrage der Planung", ...extra });
/* Folge F F S frei ab 2099-05-01 (11. S, 12. frei, 13. F). Angebote „M“ (10–18 Uhr, Ruhezeit passt). Version 3. */
function betrieb({ extra = {}, version = 3 } = {}) {
  const m = { id: "m1", name: "Haus m1", einheiten: [{ id: "e1", name: "WB" }],
    dienstarten: [{ id: "F", name: "Früh", start: "06:00", ende: "14:00" }, { id: "S", name: "Spät", start: "14:00", ende: "22:00" },
      { id: "M", name: "Mitte", start: "10:00", ende: "18:00" }],
    zyklus: { tage: ["F", "F", "S", "-"] }, anker: "2099-05-01",
    personen: [person("a1"), person("a2"), person("b1"), person("p1", "planer")],
    abweichungen: {}, abwesenheiten: [], erfassung: {}, einstempeln: {}, aenderungen: [], nachrichten: [], einspruenge: [],
    anfragen: [angebot("r1", "a1", "2099-05-12"), angebot("r2", "a2", "2099-05-12"), angebot("r3", "b1", "2099-05-12", "F"),
      angebot("r4", "a1", "2099-05-08"), angebot("r5", "a1", "2099-05-12", "M", { status: "abgelehnt" }),
      angebot("r6", "a1", "2099-06-02"), { id: "r7", personId: "a1", typ: "urlaub", status: "offen", von: "2099-05-12", bis: "2099-05-12", dienstId: "M" }],
    freigaben: { [YM]: { stand: version, zeit: "2099-05-01T08:00:00.000Z", durch: null } },
    einstellungen: { entwurfsmodell: { aktiv: true, am: "2099-04-01T08:00:00Z", von: "p1" } },
    entwurfAbweichungen: {}, entwuerfe: {},
    ...extra };
  const inhalt = planInhaltHash(aufgeloesterMonat(m, YM));
  m.veroeffentlichung = { [YM]: { version, inhalt, am: "2099-05-01T08:00:00Z", von: "p1", rolle: "planer", art: "veroeffentlichung",
    verlauf: [{ version, art: "veroeffentlichung", am: "2099-05-01T08:00:00Z", von: "p1", inhalt, geaendert: 0 }] } };
  return m;
}
const MA = (raum, person = "a1", extra = {}) => ({ rolle: "mitarbeiter", person, bestand: raum, betrieb: 0, mandantId: "m1", ...extra });
async function raum(mandanten) {
  const r = `p18-11-raum-${++raumNr}`;
  await B.bestandSchreiben(laden(), r, { version: 9, mandanten }, { durch: "Pruefung" });
  return r;
}
const lesen = async (r) => B.bestandLesen(laden(), r);
const zusagen = (r, anfrage, sitz) => zusagenAktion({ store: laden(), sitzung: sitz || MA(r), rumpf: { anfrage }, jetzt: JETZT }, true);

beforeAll(async () => {
  wurzel = await mkdtemp(path.join(tmpdir(), "centric-p18-11-"));
  process.env.CENTRIC_DATEN = wurzel;
  process.env.CENTRIC_ABLAGE = "dateien";
  process.env.CENTRIC_PFEFFER = "pfeffer-nur-zum-pruefen-0123456789";
  const schutz = await import("../server/lib/schutz.mjs");
  for (const art of Object.keys(schutz.GRENZEN)) schutz.GRENZEN[art] = { ...schutz.GRENZEN[art], versuche: 100000 };
  const { getStore } = await import("../server/lib/ablage.mjs");
  laden = () => getStore({ name: "centric", consistency: "strong" });
  B = await import("../server/lib/bestand.mjs");
  daten = (await import("../server/funktionen/daten.mjs")).default;
  ({ sitzungAnlegen } = await import("../server/lib/sitzungen.mjs"));
}, 60000);
afterAll(async () => { await rm(wurzel, { recursive: true, force: true }); });

describe("Einsatz zusagen", () => {
  it("Pflicht-Mutation: die Zusage wirkt als neue Version sofortaenderung mit Mitteilung; Angebot, Einspringer, Lücke im selben Schreiben", async () => {
    const r = await raum([betrieb()]);
    const vorher = await lesen(r);
    const e = await zusagen(r, "r1");
    expect(e.status, JSON.stringify(e.daten)).toBe(200);
    expect(e.daten).toEqual({ ok: true, geschrieben: true, ym: YM, version: 4, aenderungen: 1, mitteilungen: 1 });
    const nach = await lesen(r);
    expect(Number(nach.stand)).toBe(Number(vorher.stand) + 1);                 // ein Schreiben
    const m = nach.bestand.mandanten[0];
    expect(m.abweichungen).toEqual({ "a1|2099-05-12": "M" });
    const inhalt = planInhaltHash(aufgeloesterMonat(m, YM));
    expect(m.veroeffentlichung[YM]).toMatchObject({ version: 4, inhalt, von: "a1", rolle: "mitarbeiter", art: "sofortaenderung" });
    expect(m.freigaben[YM]).toEqual({ stand: 4, zeit: JETZT.toISOString(), durch: null });
    expect(pruefeEntwurfsmodell(m)).toBeNull();
    const st = Object.fromEntries(m.anfragen.map((a) => [a.id, a.status]));
    expect(st).toEqual({ r1: "genehmigt", r2: "abgelehnt", r3: "offen", r4: "offen", r5: "abgelehnt", r6: "offen", r7: "offen" });
    expect(m.anfragen.find((a) => a.id === "r2").antwort).toBe("anderweitig besetzt");
    expect(m.einspruenge).toHaveLength(1);
    expect(m.einspruenge[0]).toMatchObject({ personId: "a1", datum: "2099-05-12", dienstId: "M" });
    const pub = m.nachrichten.filter((n) => String(n.id).startsWith("n-pub-"));
    expect(pub.map((n) => n.personId)).toEqual(["a1"]);
    expect(e.zustellen).toEqual([pub[0].id]);
    expect(await laden().get(abbildSchluessel(r, "m1", YM, inhalt), { type: "json" })).toMatchObject({ version: 4, inhalt });
    expect(e.spur).toBe(`Einsatz zugesagt · Monat ${YM} · Version 4 · Rolle mitarbeiter · Änderungen 1 · Mitteilungen 1`);
    expect(e.spur).not.toMatch(/\ba1\b|2099-05-12|\bMitte\b/);
    /* Zweimal: das Angebot ist beantwortet. */
    expect((await zusagen(r, "r1")).daten.code).toBe("angebot-unbekannt");
  });

  it("kein Existenzorakel: fremdes, beantwortetes, unbekanntes, anderer Typ, ohne aktive Person — dieselbe Antwort, nichts geschrieben", async () => {
    const r = await raum([betrieb({ extra: { personen: [person("a1"), person("a2"), person("b1"), person("p1", "planer"),
      person("x1", "mitarbeiter", { austritt: "2099-05-01" })], anfragen: [...betrieb().anfragen, angebot("r8", "x1", "2099-05-12")] } })]);
    const stand = (await lesen(r)).stand;
    const antworten = [await zusagen(r, "r2"), await zusagen(r, "r5"), await zusagen(r, "gibt-es-nicht"), await zusagen(r, "r7"),
      await zusagen(r, "r8", MA(r, "x1")), await zusagen(r, "r1", MA(r, "p1", { rolle: "planer" }))];
    for (const a of antworten) expect({ status: a.status, daten: a.daten }).toEqual({ status: 404, daten: { ok: false, code: "angebot-unbekannt" } });
    expect((await lesen(r)).stand).toBe(stand);
  });

  it("nur heute und künftig, Monat mit Version, aktivierter Betrieb, nicht abgeschlossen", async () => {
    const r = await raum([betrieb()]);
    expect((await zusagen(r, "r4")).daten.code).toBe("vergangen");
    expect((await zusagen(r, "r6")).daten.code).toBe("keine-version");
    const r2 = await raum([betrieb({ extra: { einstellungen: {} } })]);
    expect((await zusagen(r2, "r1")).daten.code).toBe("entwurfsmodell-aus");
    const r3 = await raum([betrieb({ extra: { monatsabschluss: { [YM]: { abgeschlossen: true, am: "2099-05-02T08:00:00Z", wer: "p1", verlauf: [] } } } })]);
    expect((await zusagen(r3, "r1")).daten.code).toBe("monat-abgeschlossen");
  });

  it("Fachprüfung verbindlich: sperrend → befund-sperrt, nichts geschrieben", async () => {
    /* a1 hat am 12. abwesend (Urlaub genehmigt) — die Prüfung sperrt den Dienst. */
    const r = await raum([betrieb({ extra: { abwesenheiten: [{ id: "w1", personId: "a1", typ: "urlaub", von: "2099-05-12", bis: "2099-05-12", status: "genehmigt" }],
      anfragen: [angebot("r1", "a1", "2099-05-13", "S"), angebot("r9", "a1", "2099-05-11", "S")],
      abweichungen: { "a1|2099-05-12": "N" }, dienstarten: [{ id: "F", name: "Früh", start: "06:00", ende: "14:00" },
        { id: "S", name: "Spät", start: "14:00", ende: "22:00" }, { id: "N", name: "Nacht", start: "22:00", ende: "06:00" }] } })]);
    const stand = (await lesen(r)).stand;
    /* 11. Spät bis 22 Uhr, 12. Nacht ab 22 Uhr: unproblematisch; 13. Spät nach Nacht bis 6 Uhr: 8 h Ruhe — sperrt. */
    const e = await zusagen(r, "r1");
    expect(["befund-sperrt", "bestaetigung-noetig"], JSON.stringify(e.daten)).toContain(e.daten.code);
    expect((await lesen(r)).stand).toBe(stand);
  });

  it("hat die Person den Dienst schon: Zusage ohne neue Version (Angebot und Einspringer)", async () => {
    const r = await raum([betrieb({ extra: { anfragen: [angebot("r1", "a1", "2099-05-13", "F")] } })]);   // Folge 13.: F
    const e = await zusagen(r, "r1");
    expect(e.status, JSON.stringify(e.daten)).toBe(200);
    expect(e.daten).toMatchObject({ version: 3, aenderungen: 0, mitteilungen: 0 });
    const m = (await lesen(r)).bestand.mandanten[0];
    expect(m.veroeffentlichung[YM].version).toBe(3);
    expect(m.anfragen[0].status).toBe("genehmigt");
    expect(m.einspruenge).toHaveLength(1);
  });

  it("Rumpf: nur { anfrage } als Kennung; Sitzungen ohne Person, Demo, Sicherung, Intelligence vor jedem Lesen abgewiesen", async () => {
    const falle = new Proxy({}, { get: () => () => { throw new Error("gelesen"); } });
    const mit = (sitzung, rumpf = { anfrage: "r1" }) => zusagenAktion({ store: falle, sitzung, rumpf, jetzt: JETZT }, true);
    for (const rumpf of [{}, { anfrage: 1 }, { anfrage: "r1", wert: "S" }, { anfrage: "a b" }, null])
      expect((await mit(MA("x"), rumpf)).daten.code).toBe("anfrage-ungueltig");
    for (const s of [MA("x", null), MA("x", "a1", { demo: true }), MA("x", "a1", { nurSicherung: true }), MA("x", "a1", { intelligence: true }),
      { ...MA("x"), rolle: undefined }])
      expect((await mit(s)).daten.code).toBe("keine-berechtigung");
    expect(ZUSAGE_STATUS["angebot-unbekannt"]).toBe(404);
  });

  it("dunkel: ohne Schalter entwurfsmodell-aus, ohne zu lesen", async () => {
    const falle = new Proxy({}, { get: () => () => { throw new Error("gelesen"); } });
    for (const an of [false, undefined, "true", 1])
      expect((await zusagenAktion({ store: falle, sitzung: MA("x"), rumpf: { anfrage: "r1" }, jetzt: JETZT }, an)).daten.code).toBe("entwurfsmodell-aus");
  });

  it("dunkel über den echten Handler: der Weg antwortet wie ein unbekannter, nichts geschrieben", async () => {
    const r = await raum([betrieb()]);
    const stand = (await lesen(r)).stand;
    const token = (await sitzungAnlegen({ bestand: r, name: "Va1 Na1", rolle: "mitarbeiter", person: "a1", betrieb: 0, mandantId: "m1" }, 3600 * 1000)).token;
    let nr = 0;
    const frage = async (pfad, methode) => {
      nr += 1;
      const kopf = { host: "127.0.0.1:3000", origin: "http://127.0.0.1:3000", "x-forwarded-for": `10.19.0.${nr}`, authorization: `Bearer ${token}` };
      if (methode !== "GET") kopf["content-type"] = "application/json";
      const a = await daten(new Request(`http://127.0.0.1:3000${pfad}`, { method: methode, headers: kopf,
        ...(methode === "GET" ? {} : { body: JSON.stringify({ anfrage: "r1" }) }) }), {});
      return { status: a.status, text: await a.text() };
    };
    for (const methode of ["POST", "GET", "PUT"]) {
      const unbekannt = await frage("/api/gibt-es-nicht-p18-11", methode);
      expect(unbekannt.status).toBe(404);
      expect(await frage("/api/einsatz-zusagen", methode), methode).toEqual(unbekannt);
    }
    expect((await lesen(r)).stand).toBe(stand);
  });
});

describe("Quelltext", () => {
  const q = (d) => readFileSync(path.join(WURZEL, d), "utf8");
  it("daten.mjs: Weg nur mit der Konstante, frische Sitzung vor der Bremse, Zustellung wie plan-sofort", () => {
    const s = q("server/funktionen/daten.mjs");
    const i = s.indexOf('if (ENTWURFSMODELL_AN === true && pfad === "einsatz-zusagen" && req.method === "POST") {');
    expect(i).toBeGreaterThan(0);
    const block = s.slice(i, s.indexOf("return antwort(eZ.daten, eZ.status);", i));
    expect(block.indexOf("if (!frisch(s)) return neuAnmelden();")).toBeGreaterThan(0);
    expect(block.indexOf("if (!frisch(s)) return neuAnmelden();")).toBeLessThan(block.indexOf("bremse("));
    expect(block).toContain("zustellen(store, { raum: s.bestand, bestand: danach.bestand, m: mD, ids: eZ.zustellen })");
    expect(s.split('pfad === "einsatz-zusagen"').length).toBe(2);
  });
  it("einsatz-zusagen.mjs nutzt den Kern der Sofortänderung, nie die Aktion", () => {
    const s = q("server/lib/einsatz-zusagen.mjs");
    expect(s).toContain("sofortKern(");
    expect(s).toContain("sofortSchreiben(");
    expect(s).not.toMatch(/sofortAktion/);
  });
});
