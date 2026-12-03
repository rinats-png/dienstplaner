/* ==========================================================================
   P18 Entscheidung 4 — POST /api/einsatz-zusagen (WP-23 Option C), dunkel

   Eine offene Einsatzanfrage der Planung an GENAU die Person der Sitzung für GENAU diese Zelle ist die Berechtigung (kein
   plan.edit). Die Zusage wirkt über den Kern der Sofortänderung: neue Version sofortaenderung, Mitteilung, Abbild,
   Raumsperre; im selben Schreiben Angebot genehmigt, Einspringer-Eintrag, übrige Angebote der Lücke verfallen.
   Fremde, beantwortete, unbekannte Angebote: dieselbe Antwort (kein Existenzorakel). Ohne Schalter 404 wie ein
   unbekannter Weg. Alles synthetisch.
   Review W10 H-3: Ein Angebot zählt nur mit der Herkunftsmarke des Servers (angebotVon/angebotAm), die nur eine Sitzung
   mit plan.edit beim Anlegen bekommt; Beschäftigte legen keine Einsatzanfragen an und ändern sie nicht. L-24: die Lücke
   muss noch bestehen; ändert die Planung die Zelle, verfallen die offenen Angebote dazu.
   ========================================================================== */
import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { mkdtemp, rm } from "node:fs/promises";
import { readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { aufgeloesterMonat, planInhaltHash, pruefeEntwurfsmodell } from "../server/lib/entwurfsmodell.mjs";
import { zusagenAktion, absagenAktion, ZUSAGE_STATUS } from "../server/lib/einsatz-zusagen.mjs";
import { abbildSchluessel } from "../server/lib/plan-veroeffentlichen.mjs";
import { zusammenfuehren } from "../server/lib/rechte.mjs";
import { sofortAktion } from "../server/lib/plan-sofort.mjs";
import { angebotsmarken } from "../server/lib/einsatzangebot.mjs";

const WURZEL = path.resolve(import.meta.dirname, "..");
const YM = "2099-05";
const JETZT = new Date("2099-05-10T10:00:00Z");
let wurzel, laden, B, daten, sitzungAnlegen, raumNr = 0;

const person = (id, rolle = "mitarbeiter", extra = {}) => ({ id, vorname: `V${id}`, nachname: `N${id}`, rolle, bereich: "e1",
  eintritt: "2020-01-01", zugehoerigkeit: [{ ab: "2020-01-01", einheitId: "e1" }], ...extra });
const angebot = (id, personId, von, dienstId = "M", extra = {}) => ({ id, personId, typ: "einsatz", status: "offen", erstellt: "1.5.2099",
  antwort: "", von, bis: von, dienstId, text: "Einsatzanfrage der Planung", angebotVon: "p1", angebotAm: "2099-05-01T08:00:00.000Z", ...extra });
const MINDEST = { mo_do: 1, fr: 1, sa: 1, so: 1 };
/* Folge F F S frei ab 2099-05-01 (11. S, 12. frei, 13. F). Angebote „M“ (10–18 Uhr, Ruhezeit passt). Version 3. */
function betrieb({ extra = {}, version = 3 } = {}) {
  const m = { id: "m1", name: "Haus m1", einheiten: [{ id: "e1", name: "WB" }],
    dienstarten: [{ id: "F", name: "Früh", start: "06:00", ende: "14:00" }, { id: "S", name: "Spät", start: "14:00", ende: "22:00" },
      { id: "M", name: "Mitte", start: "10:00", ende: "18:00", mindest: MINDEST }],
    zyklus: { tage: ["F", "F", "S", "-"] }, anker: "2099-05-01",
    personen: [person("a1"), person("a2"), person("b1"), person("p1", "planer"), person("s1", "subplaner")],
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
const absagen = (r, anfrage, sitz) => absagenAktion({ store: laden(), sitzung: sitz || MA(r), rumpf: { anfrage }, jetzt: JETZT }, true);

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

describe("Review W10 H-3: Herkunftsmarke des Angebots", () => {
  const S = (rolle, person, extra = {}) => ({ rolle, person, betrieb: 0, mandantId: "m1", ...extra });
  const kopie = (x) => JSON.parse(JSON.stringify(x));
  const put = (sitz, aendere, m = betrieb()) => {
    const alt = { version: 9, stand: 1, mandanten: [m] };
    const neu = kopie(alt);
    aendere(neu.mandanten[0]);
    const e = zusammenfuehren(alt, neu, sitz);
    expect(e && e.verweigert, JSON.stringify(e && e.verweigert)).toBeFalsy();
    return e.mandanten[0];
  };
  const eigen = { id: "x9", personId: "a1", typ: "einsatz", status: "offen", erstellt: "", antwort: "", von: "2099-05-12", bis: "2099-05-12", dienstId: "M" };

  it("Beschäftigte legen keine Einsatzanfrage an — auch nicht mit gefälschter Marke", () => {
    const m = put(S("mitarbeiter", "a1"), (x) => { x.anfragen.unshift({ ...eigen, angebotVon: "p1", angebotAm: "2099-05-01T08:00:00.000Z" }); });
    expect(m.anfragen.find((a) => a.id === "x9")).toBeUndefined();
  });
  it("Beschäftigte machen aus einem eigenen Antrag keine Einsatzanfrage und ändern ein Angebot nicht (Tag, Dienst, Marke)", () => {
    const m = put(S("mitarbeiter", "a1"), (x) => {
      const r7 = x.anfragen.find((a) => a.id === "r7"); r7.typ = "einsatz";
      const r1 = x.anfragen.find((a) => a.id === "r1"); r1.dienstId = "F"; r1.von = "2099-05-13"; r1.bis = "2099-05-13"; r1.angebotVon = "a1";
    });
    expect(m.anfragen.find((a) => a.id === "r7").typ).toBe("urlaub");
    expect(m.anfragen.find((a) => a.id === "r1")).toMatchObject({ dienstId: "M", von: "2099-05-12", angebotVon: "p1" });
  });
  it("Planung: neue Einsatzanfrage bekommt die Marke vom Server (Client-Wert zählt nicht); bestehende Marke bleibt", () => {
    const m = put(S("planer", "p1"), (x) => {
      x.anfragen.unshift({ ...eigen, id: "x8", personId: "a2", angebotVon: "a2", angebotAm: "1999-01-01" });
      const r1 = x.anfragen.find((a) => a.id === "r1"); delete r1.angebotVon; delete r1.angebotAm;
      x.anfragen.find((a) => a.id === "r7").angebotVon = "p1";   // kein Angebot: keine Marke
    });
    const x8 = m.anfragen.find((a) => a.id === "x8");
    expect(x8.angebotVon).toBe("p1");
    expect(x8.angebotAm).toMatch(/^\d{4}-\d{2}-\d{2}T/);
    expect(x8.angebotAm).not.toBe("1999-01-01");
    expect(m.anfragen.find((a) => a.id === "r1")).toMatchObject({ angebotVon: "p1", angebotAm: "2099-05-01T08:00:00.000Z" });
    expect(m.anfragen.find((a) => a.id === "r7").angebotVon).toBeUndefined();
  });
  it("angebotsmarken: ohne plan.edit keine Marke; nur Einsatzanfragen bekommen eine", () => {
    const neu = { anfragen: [{ ...eigen }, { ...eigen, id: "u1", typ: "abwesenheit", angebotVon: "p1", angebotAm: "x" }] };
    const ohneRecht = angebotsmarken({ anfragen: [] }, neu, { darfAnbieten: false, von: "a1", am: "2099-05-10T10:00:00.000Z" });
    expect(ohneRecht.anfragen.map((a) => a.angebotVon)).toEqual([undefined, undefined]);
    const mitRecht = angebotsmarken({ anfragen: [] }, neu, { darfAnbieten: true, von: "p1", am: "2099-05-10T10:00:00.000Z" });
    expect(mitRecht.anfragen.map((a) => a.angebotVon)).toEqual(["p1", undefined]);
  });
  it("Schichtverantwortung (plan.edit.unit): neue Einsatzanfrage im Bereich mit Marke", () => {
    const m = put(S("subplaner", "s1", { einheit: "e1" }), (x) => { x.anfragen.unshift({ ...eigen, id: "x7", personId: "a2" }); });
    expect(m.anfragen.find((a) => a.id === "x7")).toMatchObject({ angebotVon: "s1" });
  });
  it("Angriff in zwei Schritten: selbst angelegt (ohne Marke) → zusagen antwortet angebot-unbekannt, nichts geschrieben", async () => {
    const m0 = betrieb({ extra: { anfragen: [{ ...eigen }] } });
    const r = await raum([m0]);
    const stand = (await lesen(r)).stand;
    const e = await zusagen(r, "x9");
    expect({ status: e.status, code: e.daten.code }).toEqual({ status: 404, code: "angebot-unbekannt" });
    expect((await lesen(r)).stand).toBe(stand);
  });
  it("L-24: ist die Lücke geschlossen (Dienst am Tag besetzt), 409 luecke-geschlossen, nichts geschrieben", async () => {
    const r = await raum([betrieb({ extra: { abweichungen: { "b1|2099-05-12": "M" } } })]);
    const stand = (await lesen(r)).stand;
    const e = await zusagen(r, "r1");
    expect({ status: e.status, code: e.daten.code }).toEqual({ status: 409, code: "luecke-geschlossen" });
    expect((await lesen(r)).stand).toBe(stand);
  });
  it("L-24: ändert die Planung die Zelle (PUT), verfallen die offenen Angebote dazu", () => {
    const m = put(S("planer", "p1"), (x) => { x.abweichungen["a1|2099-05-12"] = "M"; });   // Planung trägt selbst ein
    expect(m.anfragen.find((a) => a.id === "r1")).toMatchObject({ status: "abgelehnt", antwort: "Plan geändert" });
    expect(m.anfragen.find((a) => a.id === "r2").status).toBe("offen");   // andere Person
  });
  it("L-24: ändert die Planung die Zelle über den Sofortweg, verfällt das Angebot im selben Schreiben", async () => {
    const r = await raum([betrieb()]);
    const e = await sofortAktion({ store: laden(), sitzung: { rolle: "planer", person: "p1", bestand: r, betrieb: 0, mandantId: "m1" },
      rumpf: { ym: YM, basisVersion: 3, zellen: [{ person: "a1", tag: "2099-05-12", wert: "M" }] }, jetzt: JETZT }, true);
    expect(e.status, JSON.stringify(e.daten)).toBe(200);
    const m = (await lesen(r)).bestand.mandanten[0];
    expect(m.anfragen.find((a) => a.id === "r1")).toMatchObject({ status: "abgelehnt", antwort: "Plan geändert" });
    expect((await zusagen(r, "r1")).daten.code).toBe("angebot-unbekannt");
  });
});

describe("Review W10 Nachträge: Low 2, Info 1, Info 3", () => {
  const S = (rolle, person, extra = {}) => ({ rolle, person, betrieb: 0, mandantId: "m1", ...extra });
  const put = (sitz, aendere, m = betrieb()) => {
    const alt = { version: 9, stand: 1, mandanten: [m] };
    const neu = JSON.parse(JSON.stringify(alt));
    aendere(neu.mandanten[0]);
    const e = zusammenfuehren(alt, neu, sitz);
    expect(e && e.verweigert, JSON.stringify(e && e.verweigert)).toBeFalsy();
    return e.mandanten[0];
  };
  it("Low 2: wieder auf „offen“ gesetzt, bekommt ein abgelehntes oder verfallenes Angebot die Marke neu (Person der Sitzung, Zeit)", () => {
    const m = put(S("subplaner", "s1", { einheit: "e1" }), (x) => { x.anfragen.find((a) => a.id === "r5").status = "offen"; });
    const r5 = m.anfragen.find((a) => a.id === "r5");
    expect(r5.angebotVon).toBe("s1");
    expect(r5.angebotAm).toMatch(/^\d{4}-\d{2}-\d{2}T/);
    expect(r5.angebotAm).not.toBe("2099-05-01T08:00:00.000Z");
    /* Unverändert offen: die Marke bleibt. */
    expect(m.anfragen.find((a) => a.id === "r1")).toMatchObject({ angebotVon: "p1", angebotAm: "2099-05-01T08:00:00.000Z" });
    /* Verfallen („Plan geändert“) und wieder geöffnet: ebenso neu. */
    const m2 = put(S("planer", "p1"), (x) => { x.anfragen.find((a) => a.id === "r5").status = "offen"; },
      betrieb({ extra: { anfragen: [angebot("r5", "a1", "2099-05-12", "M", { status: "abgelehnt", antwort: "Plan geändert" })] } }));
    expect(m2.anfragen[0].angebotAm).not.toBe("2099-05-01T08:00:00.000Z");
  });
  it("Low 2: ohne plan.edit kein Wiederöffnen mit Marke (angebotsmarken rein)", () => {
    const alt = { anfragen: [angebot("r5", "a1", "2099-05-12", "M", { status: "abgelehnt" })] };
    const neu = { anfragen: [{ ...alt.anfragen[0], status: "offen" }] };
    expect(angebotsmarken(alt, neu, { darfAnbieten: false, von: "x", am: "2099-05-10T10:00:00.000Z" }).anfragen[0].angebotVon).toBeUndefined();
  });
  it("Info 3: Beschäftigte löschen ein an sie gerichtetes Angebot nicht durch Weglassen; eigene Anträge ziehen sie weiter so zurück", () => {
    const m = put(S("mitarbeiter", "a1"), (x) => { x.anfragen = x.anfragen.filter((a) => a.personId !== "a1"); });
    const ids = m.anfragen.map((a) => a.id).sort();
    expect(ids).toEqual(["r1", "r2", "r3", "r4", "r5", "r6"]);
    expect(m.anfragen.find((a) => a.id === "r1")).toMatchObject({ status: "offen", angebotVon: "p1" });
  });
  it("Info 1: ein Angebot an sich selbst ist kein Angebot (vier Augen) — zusagen und absagen antworten angebot-unbekannt", async () => {
    const r = await raum([betrieb({ extra: { anfragen: [angebot("r1", "p1", "2099-05-12", "M", { angebotVon: "p1" })] } })]);
    const stand = (await lesen(r)).stand;
    expect((await zusagen(r, "r1", MA(r, "p1", { rolle: "planer" }))).daten.code).toBe("angebot-unbekannt");
    expect((await absagen(r, "r1", MA(r, "p1", { rolle: "planer" }))).daten.code).toBe("angebot-unbekannt");
    expect((await lesen(r)).stand).toBe(stand);
  });
});

describe("Einsatz absagen (POST /api/einsatz-absagen), dunkel", () => {
  it("Pflicht-Mutation: die angebotene Person sagt ab — Status abgelehnt, Vermerk für die Planung, keine neue Version, ein Schreiben", async () => {
    const r = await raum([betrieb()]);
    const vorher = await lesen(r);
    const e = await absagen(r, "r1");
    expect(e.status, JSON.stringify(e.daten)).toBe(200);
    expect(e.daten).toEqual({ ok: true, geschrieben: true });
    const nach = await lesen(r);
    expect(Number(nach.stand)).toBe(Number(vorher.stand) + 1);
    const m = nach.bestand.mandanten[0];
    expect(m.anfragen.find((a) => a.id === "r1")).toMatchObject({ status: "abgelehnt", antwort: "Von der angefragten Person abgesagt",
      abgesagtAm: JETZT.toISOString(), angebotVon: "p1" });
    expect(m.anfragen.filter((a) => a.id !== "r1")).toEqual(vorher.bestand.mandanten[0].anfragen.filter((a) => a.id !== "r1"));
    expect(m.veroeffentlichung).toEqual(vorher.bestand.mandanten[0].veroeffentlichung);
    expect(m.abweichungen).toEqual({});
    expect(e.spur).toBe("Einsatz abgesagt · Rolle mitarbeiter · erfolg");
    expect((await absagen(r, "r1")).daten.code).toBe("angebot-unbekannt");
    expect((await zusagen(r, "r1")).daten.code).toBe("angebot-unbekannt");
  });
  it("kein Existenzorakel: fremdes, beantwortetes, unbekanntes, anderer Typ, ohne Marke — dieselbe Antwort, nichts geschrieben", async () => {
    const r = await raum([betrieb({ extra: { anfragen: [...betrieb().anfragen, angebot("r8", "a1", "2099-05-14", "M", { angebotVon: undefined, angebotAm: undefined })] } })]);
    const stand = (await lesen(r)).stand;
    for (const id of ["r2", "r5", "gibt-es-nicht", "r7", "r8"]) {
      const e = await absagen(r, id);
      expect({ status: e.status, daten: e.daten }, id).toEqual({ status: 404, daten: { ok: false, code: "angebot-unbekannt" } });
    }
    expect((await lesen(r)).stand).toBe(stand);
  });
  it("Rumpf, Sitzung und Schalter wie die Zusage: vor jedem Lesen abgewiesen", async () => {
    const falle = new Proxy({}, { get: () => () => { throw new Error("gelesen"); } });
    const mit = (sitzung, rumpf = { anfrage: "r1" }, an = true) => absagenAktion({ store: falle, sitzung, rumpf, jetzt: JETZT }, an);
    for (const rumpf of [{}, { anfrage: 1 }, { anfrage: "r1", grund: "x" }, null]) expect((await mit(MA("x"), rumpf)).daten.code).toBe("anfrage-ungueltig");
    for (const s of [MA("x", null), MA("x", "a1", { demo: true }), MA("x", "a1", { nurSicherung: true }), MA("x", "a1", { intelligence: true })])
      expect((await mit(s)).daten.code).toBe("keine-berechtigung");
    for (const an of [false, null, "true", 1]) expect((await mit(MA("x"), { anfrage: "r1" }, an)).daten.code).toBe("entwurfsmodell-aus");
  });
  it("dunkel über den echten Handler: der Weg antwortet wie ein unbekannter, nichts geschrieben", async () => {
    const r = await raum([betrieb()]);
    const stand = (await lesen(r)).stand;
    const token = (await sitzungAnlegen({ bestand: r, name: "Va1 Na1", rolle: "mitarbeiter", person: "a1", betrieb: 0, mandantId: "m1" }, 3600 * 1000)).token;
    const frage = async (pfad, nr) => {
      const a = await daten(new Request(`http://127.0.0.1:3000${pfad}`, { method: "POST", headers: { host: "127.0.0.1:3000",
        origin: "http://127.0.0.1:3000", "x-forwarded-for": `10.19.1.${nr}`, authorization: `Bearer ${token}`, "content-type": "application/json" },
        body: JSON.stringify({ anfrage: "r1" }) }), {});
      return { status: a.status, text: await a.text() };
    };
    expect(await frage("/api/einsatz-absagen", 1)).toEqual(await frage("/api/gibt-es-nicht-p18-11a", 2));
    expect((await lesen(r)).stand).toBe(stand);
  });
  it("Quelltext: Weg nur mit der Konstante, frische Sitzung vor der Bremse", () => {
    const s = readFileSync(path.join(WURZEL, "server/funktionen/daten.mjs"), "utf8");
    const i = s.indexOf('if (ENTWURFSMODELL_AN === true && pfad === "einsatz-absagen" && req.method === "POST") {');
    expect(i).toBeGreaterThan(0);
    const block = s.slice(i, s.indexOf("return antwort(eA.daten, eA.status);", i));
    expect(block.indexOf("if (!frisch(s)) return neuAnmelden();")).toBeGreaterThan(0);
    expect(block.indexOf("if (!frisch(s)) return neuAnmelden();")).toBeLessThan(block.indexOf("bremse("));
    expect(s.split('pfad === "einsatz-absagen"').length).toBe(2);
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
    expect(s).toContain('if (f.absage && f.absage.daten.code === "bestaetigung-noetig")');
  });
});
