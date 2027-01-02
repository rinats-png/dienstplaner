/* ==========================================================================
   Review W10 M-12 (Medium, live auf dem bisherigen Weg) — Entscheidung Variante (a)

   Befund: Sagt eine beschäftigte Person ein Einsatzangebot über den PUT zu, verwirft der Server Status und Abweichung;
   übrig blieb ein verwaister Einspringer-Eintrag, die Lücke blieb offen — der Client meldete trotzdem „eingeteilt“.
   Entscheidung:
   - POST /api/einsatz-zusagen und /api/einsatz-absagen sind unabhängig von ENTWURFSMODELL_AN erreichbar. Nur der
     versionsbezogene Teil (neue Version über den Sofortweg) bleibt dunkel.
   - Monate ohne Version, nicht aktivierte Betriebe und ohne Schalter: dieselben Prüfungen, die Zelle wird direkt
     geschrieben (ohne neue Version); Status und Einspringer-Eintrag setzt der Server.
   - Beschäftigte schreiben keine eigenen `einspruenge` zu einer Einsatzanfrage mehr; der Server übergeht sie.
   - Altangebote ohne Marke: 404 angebot-unbekannt.
   Alles synthetisch.
   ========================================================================== */
import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { mkdtemp, rm } from "node:fs/promises";
import { readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { aufgeloesterMonat, planInhaltHash } from "../server/lib/entwurfsmodell.mjs";
import { zusagenAktion, absagenAktion } from "../server/lib/einsatz-zusagen.mjs";
import { zusammenfuehren } from "../server/lib/rechte.mjs";

const WURZEL = path.resolve(import.meta.dirname, "..");
const YM = "2099-05";
const JETZT = new Date("2099-05-10T10:00:00Z");
let wurzel, laden, B, daten, sitzungAnlegen, raumNr = 0;

const person = (id, rolle = "mitarbeiter", extra = {}) => ({ id, vorname: `V${id}`, nachname: `N${id}`, rolle, bereich: "e1",
  eintritt: "2020-01-01", zugehoerigkeit: [{ ab: "2020-01-01", einheitId: "e1" }], ...extra });
const MARKE = { angebotVon: "p1", angebotAm: "2099-05-01T08:00:00.000Z" };
const angebot = (id, personId, von, dienstId = "M", extra = {}) => ({ id, personId, typ: "einsatz", status: "offen", erstellt: "1.5.2099",
  antwort: "", von, bis: von, dienstId, text: "Einsatzanfrage der Planung", ...MARKE, ...extra });
const MINDEST = { mo_do: 1, fr: 1, sa: 1, so: 1 };
/* Folge F F S frei ab 2099-05-01 (11. S, 12. frei, 13. F; 2099-06-02 F). Angebote „M“ (10–18 Uhr). */
function betrieb({ markiert = true, version = 3, extra = {} } = {}) {
  const m = { id: "m1", name: "Haus m1", einheiten: [{ id: "e1", name: "WB" }],
    dienstarten: [{ id: "F", name: "Früh", start: "06:00", ende: "14:00" }, { id: "S", name: "Spät", start: "14:00", ende: "22:00" },
      { id: "M", name: "Mitte", start: "10:00", ende: "18:00", mindest: MINDEST }],
    zyklus: { tage: ["F", "F", "S", "-"] }, anker: "2099-05-01",
    personen: [person("a1"), person("a2"), person("b1"), person("p1", "planer")],
    abweichungen: {}, abwesenheiten: [], erfassung: {}, einstempeln: {}, aenderungen: [], nachrichten: [], einspruenge: [],
    anfragen: [angebot("r1", "a1", "2099-05-12"), angebot("r2", "a2", "2099-05-12"), angebot("r4", "a1", "2099-05-08"),
      angebot("r6", "a1", "2099-06-02"), angebot("r9", "a1", "2099-05-14", "M", { angebotVon: undefined, angebotAm: undefined })],
    freigaben: version ? { [YM]: { stand: version, zeit: "2099-05-01T08:00:00.000Z", durch: null } } : {},
    einstellungen: markiert ? { entwurfsmodell: { aktiv: true, am: "2099-04-01T08:00:00Z", von: "p1" } } : {},
    entwurfAbweichungen: {}, entwuerfe: {},
    ...extra };
  if (version) {
    const inhalt = planInhaltHash(aufgeloesterMonat(m, YM));
    m.veroeffentlichung = { [YM]: { version, inhalt, am: "2099-05-01T08:00:00Z", von: "p1", rolle: "planer", art: "veroeffentlichung",
      verlauf: [{ version, art: "veroeffentlichung", am: "2099-05-01T08:00:00Z", von: "p1", inhalt, geaendert: 0 }] } };
  }
  return m;
}
const MA = (raum, p = "a1", extra = {}) => ({ rolle: "mitarbeiter", person: p, bestand: raum, betrieb: 0, mandantId: "m1", ...extra });
async function raum(mandanten) {
  const r = `p18-11d-raum-${++raumNr}`;
  await B.bestandSchreiben(laden(), r, { version: 9, mandanten }, { durch: "Pruefung" });
  return r;
}
const lesen = async (r) => B.bestandLesen(laden(), r);
const zusagen = (r, anfrage, an, sitz) => zusagenAktion({ store: laden(), sitzung: sitz || MA(r), rumpf: { anfrage }, jetzt: JETZT }, an);
const absagen = (r, anfrage, sitz) => absagenAktion({ store: laden(), sitzung: sitz || MA(r), rumpf: { anfrage }, jetzt: JETZT });

beforeAll(async () => {
  wurzel = await mkdtemp(path.join(tmpdir(), "centric-p18-11d-"));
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

describe("M-12 Serverbefund: die Zusage über den PUT der beschäftigten Person", () => {
  it("der Server verwirft Status und Abweichung — und jetzt auch den Einspringer-Eintrag (kein verwaister Eintrag)", () => {
    const alt = { version: 9, stand: 1, mandanten: [betrieb()] };
    const neu = JSON.parse(JSON.stringify(alt));
    const m = neu.mandanten[0];
    /* Genau das, was der bisherige Client (beantworteEinsatz) schickte. */
    m.anfragen = m.anfragen.map((x) => (x.id === "r1" ? { ...x, status: "genehmigt" } : x.id === "r2" ? { ...x, status: "abgelehnt", antwort: "anderweitig besetzt" } : x));
    m.abweichungen = { ...m.abweichungen, "a1|2099-05-12": "M" };
    m.einspruenge = [{ id: "s1", personId: "a1", datum: "2099-05-12", dienstId: "M", zeit: "10.5.2099, 12:00:00" }];
    const e = zusammenfuehren(alt, neu, { rolle: "mitarbeiter", person: "a1", betrieb: 0, mandantId: "m1" });
    expect(e && e.verweigert, JSON.stringify(e && e.verweigert)).toBeFalsy();
    const x = e.mandanten[0];
    expect(x.anfragen.find((a) => a.id === "r1").status).toBe("offen");
    expect(x.anfragen.find((a) => a.id === "r2").status).toBe("offen");
    expect(x.abweichungen["a1|2099-05-12"]).toBeUndefined();
    expect(x.einspruenge).toEqual([]);
  });
  it("ein gespeicherter Einspringer-Eintrag (vom Server zur Zusage) bleibt beim erneuten Senden", () => {
    const s1 = { id: "s1", personId: "a1", datum: "2099-05-12", dienstId: "M", zeit: "10.5.2099, 12:00:00" };
    const m0 = betrieb({ extra: { einspruenge: [s1], abweichungen: { "a1|2099-05-12": "M" } } });
    m0.anfragen = m0.anfragen.map((x) => (x.id === "r1" ? { ...x, status: "genehmigt" } : x));
    const alt = { version: 9, stand: 1, mandanten: [m0] };
    const neu = JSON.parse(JSON.stringify(alt));
    const e = zusammenfuehren(alt, neu, { rolle: "mitarbeiter", person: "a1", betrieb: 0, mandantId: "m1" });
    expect(e.mandanten[0].einspruenge).toEqual([s1]);
  });
  it("andere eigene Einspringer-Einträge (ohne Einsatzanfrage dazu) bleiben wie bisher", () => {
    const alt = { version: 9, stand: 1, mandanten: [betrieb()] };
    const neu = JSON.parse(JSON.stringify(alt));
    neu.mandanten[0].einspruenge = [{ id: "s2", personId: "a1", datum: "2099-05-20", dienstId: "F", zeit: "x" }];
    const e = zusammenfuehren(alt, neu, { rolle: "mitarbeiter", person: "a1", betrieb: 0, mandantId: "m1" });
    expect(e.mandanten[0].einspruenge.map((s) => s.id)).toEqual(["s2"]);
  });
});

describe("M-12 (a): Zusage ohne Version — die Zelle direkt, Status und Einspringer vom Server", () => {
  const direkt = async (r, id, an) => {
    const vorher = await lesen(r);
    const e = await zusagen(r, id, an);
    expect(e.status, JSON.stringify(e.daten)).toBe(200);
    const nach = await lesen(r);
    expect(Number(nach.stand)).toBe(Number(vorher.stand) + 1);
    return { e, m: nach.bestand.mandanten[0], vor: vorher.bestand.mandanten[0] };
  };
  it("Pflicht-Mutation: Monat ohne Version im aktivierten Betrieb (Schalter an)", async () => {
    const r = await raum([betrieb()]);
    const { e, m, vor } = await direkt(r, "r6", true);
    expect(e.daten).toEqual({ ok: true, geschrieben: true, ym: "2099-06", version: 0, aenderungen: 1, mitteilungen: 1 });   // I-e: an die Planung
    expect(m.abweichungen).toEqual({ "a1|2099-06-02": "M" });
    expect(m.anfragen.find((a) => a.id === "r6").status).toBe("genehmigt");
    expect(m.einspruenge).toHaveLength(1);
    expect(m.einspruenge[0]).toMatchObject({ personId: "a1", datum: "2099-06-02", dienstId: "M" });
    expect(m.veroeffentlichung).toEqual(vor.veroeffentlichung);
    expect(e.spur).toBe("Einsatz zugesagt · Monat 2099-06 · ohne Version · Rolle mitarbeiter");
  });
  it("ohne Schalter (Parameter false, Notaus; ohne Parameter gilt die Konstante, seit 17.12.2026 true): auch im Monat mit Version direkt, keine neue Version (der versionsbezogene Teil bleibt dunkel)", async () => {
    for (const an of [false]) {
      const r = await raum([betrieb()]);
      const { e, m, vor } = await direkt(r, "r1", an);
      expect(e.daten).toMatchObject({ ok: true, version: 0, aenderungen: 1, mitteilungen: 1 });
      expect(m.abweichungen).toEqual({ "a1|2099-05-12": "M" });
      expect(m.veroeffentlichung).toEqual(vor.veroeffentlichung);
      expect(m.anfragen.map((a) => a.status)).toEqual(["genehmigt", "abgelehnt", "offen", "offen", "offen"]);
      expect(m.anfragen[1].antwort).toBe("anderweitig besetzt");
    }
  });
  it("nicht aktivierter Betrieb (Schalter an): direkt", async () => {
    const r = await raum([betrieb({ markiert: false, version: 0 })]);
    const { m } = await direkt(r, "r1", true);
    expect(m.abweichungen).toEqual({ "a1|2099-05-12": "M" });
    expect(m.veroeffentlichung).toBeUndefined();
  });
  it("dieselben Prüfungen: vergangen, abgeschlossen, Lücke geschlossen, sperrender Befund, Warnung → Planung entscheidet; nichts geschrieben", async () => {
    const pruefe = async (m0, id, code) => {
      const r = await raum([m0]);
      const stand = (await lesen(r)).stand;
      const e = await zusagen(r, id, false);
      expect(e.daten.code, id).toBe(code);
      expect((await lesen(r)).stand).toBe(stand);
    };
    await pruefe(betrieb(), "r4", "vergangen");
    await pruefe(betrieb({ extra: { monatsabschluss: { [YM]: { abgeschlossen: true, am: "2099-05-02T08:00:00Z", wer: "p1", verlauf: [] } } } }), "r1", "monat-abgeschlossen");
    await pruefe(betrieb({ extra: { abweichungen: { "b1|2099-05-12": "M" } } }), "r1", "luecke-geschlossen");
    /* Dieselbe Lage wie entwuerfe-p18-11 (Fachprüfung verbindlich): genehmigter Urlaub am 12., Nacht am 12. */
    const nacht = betrieb({ extra: { abweichungen: { "a1|2099-05-12": "N" }, anfragen: [angebot("r1", "a1", "2099-05-13", "S")],
      abwesenheiten: [{ id: "w1", personId: "a1", typ: "urlaub", von: "2099-05-12", bis: "2099-05-12", status: "genehmigt" }],
      dienstarten: [{ id: "F", name: "Früh", start: "06:00", ende: "14:00" }, { id: "S", name: "Spät", start: "14:00", ende: "22:00" },
        { id: "N", name: "Nacht", start: "22:00", ende: "06:00" }] } });
    const r = await raum([nacht]);
    const e = await zusagen(r, "r1", false);
    expect(["befund-sperrt", "planung-entscheidet"], JSON.stringify(e)).toContain(e.daten.code);
  });
  it("Altangebot ohne Marke, Angebot an sich selbst: 404 angebot-unbekannt, nichts geschrieben", async () => {
    const r = await raum([betrieb({ extra: { anfragen: [...betrieb().anfragen, angebot("r7", "p1", "2099-05-12", "M", { angebotVon: "p1" })] } })]);
    const stand = (await lesen(r)).stand;
    expect((await zusagen(r, "r9", false)).status).toBe(404);
    expect((await zusagen(r, "r9", false)).daten.code).toBe("angebot-unbekannt");
    expect((await absagen(r, "r9")).daten.code).toBe("angebot-unbekannt");
    expect((await zusagen(r, "r7", false, MA(r, "p1", { rolle: "planer" }))).daten.code).toBe("angebot-unbekannt");
    expect((await lesen(r)).stand).toBe(stand);
  });
  it("absagen ohne Schalter: Status abgelehnt mit Vermerk", async () => {
    const r = await raum([betrieb({ markiert: false, version: 0 })]);
    const e = await absagen(r, "r1");
    expect(e.status, JSON.stringify(e.daten)).toBe(200);
    expect((await lesen(r)).bestand.mandanten[0].anfragen[0]).toMatchObject({ status: "abgelehnt", antwort: "Von der angefragten Person abgesagt" });
  });
});

describe("M-12 (a): die Wege über den echten Handler, ohne Schalter erreichbar", () => {
  it("zusagen und absagen wirken (Schalter aus); frische Sitzung vor der Bremse", async () => {
    const r = await raum([betrieb({ markiert: false, version: 0 })]);
    const token = (await sitzungAnlegen({ bestand: r, name: "Va1 Na1", rolle: "mitarbeiter", person: "a1", betrieb: 0, mandantId: "m1" }, 3600 * 1000)).token;
    let nr = 0;
    const frage = async (pfad, anfrage) => {
      nr += 1;
      const a = await daten(new Request(`http://127.0.0.1:3000${pfad}`, { method: "POST", headers: { host: "127.0.0.1:3000",
        origin: "http://127.0.0.1:3000", "x-forwarded-for": `10.19.2.${nr}`, authorization: `Bearer ${token}`, "content-type": "application/json" },
        body: JSON.stringify({ anfrage }) }), {});
      return { status: a.status, daten: await a.json().catch(() => null) };
    };
    const z = await frage("/api/einsatz-zusagen", "r1");
    expect(z.status, JSON.stringify(z.daten)).toBe(200);
    const a = await frage("/api/einsatz-absagen", "r6");
    expect(a.status, JSON.stringify(a.daten)).toBe(200);
    const m = (await lesen(r)).bestand.mandanten[0];
    expect(m.abweichungen).toEqual({ "a1|2099-05-12": "M" });
    expect(m.anfragen.find((x) => x.id === "r6").status).toBe("abgelehnt");
    expect((await frage("/api/einsatz-zusagen", "r9")).status).toBe(404);
  });
  it("Quelltext: beide Wege ohne die Konstante, frische Sitzung vor der Bremse", () => {
    const s = readFileSync(path.join(WURZEL, "server/funktionen/daten.mjs"), "utf8");
    for (const [pfad, ende] of [["einsatz-zusagen", "return antwort(eZ.daten, eZ.status);"], ["einsatz-absagen", "return antwort(eA.daten, eA.status);"]]) {
      const i = s.indexOf(`if (pfad === "${pfad}" && req.method === "POST") {`);
      expect(i, pfad).toBeGreaterThan(0);
      const block = s.slice(i, s.indexOf(ende, i));
      expect(block.indexOf("if (!frisch(s)) return neuAnmelden();")).toBeGreaterThan(0);
      expect(block.indexOf("if (!frisch(s)) return neuAnmelden();")).toBeLessThan(block.indexOf("bremse("));
      expect(s.split(`pfad === "${pfad}"`).length).toBe(2);
    }
  });
});
