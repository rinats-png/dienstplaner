/* ==========================================================================
   RECHTE DER NEUEN WEGE ÜBER DIE ECHTEN HANDLER — Rollen- und Mandantentrennung

   Zeit: Der Server rechnet mit seiner Uhr; alle Plantage der Prüfung liegen fest im Jahr 2099 (künftig), die Monatsrechnung der
   Zeitkonten läuft mit fester Uhr (mitTagesdatum). Nur erfundene Daten.

   Ein Raum, zwei Betriebe („m-a“, „m-b“) mit gleichen Personenkennungen, dazu ein zweiter Raum. Jede Antwort wird auf Merktexte des
   fremden Betriebs geprüft.

   Z  Zeitkonten (Übersicht und CSV rechnen aus dem, was /api/bestand der Rolle liefert): Leitung und Planung sehen die Konten des eigenen
      Betriebs, Schichtverantwortung nur den eigenen Bereich, Beschäftigte und Betriebsrat nur das eigene Konto; fremde Betriebe nie;
      die Ist-Einträge fremder Personen kommen gar nicht erst beim Browser an.
   E  Einsatzanfragen: Sicht (die angefragte Person und die Planung, keine Dritten), Zusage und Absage nur der Angefragten im eigenen
      Betrieb (gleiche Kennung im fremden Betrieb und fremder Raum: dieselbe Absage, nichts geschrieben), Anlegen und Ändern nur durch die Planung.
   T  Tausch mit benannter Gegenseite: nur die benannte Gegenseite stimmt zu; Dritte, Betriebsrat, die antragstellende Person und
      gleichnamige Personen anderer Betriebe nicht (PUT /api/bestand).
   F  „Mein Einsatz“: der Name eines Funktionsbereichs (Sachfeld nur für Planung und Leitung) steht weder in der Sicht der Beschäftigten, der
      Schichtverantwortung und des Betriebsrats noch in der Anzeige; die Planung bekommt ihn.
   M  Meine Daten (Art. 15): immer nur die eigene Person der Sitzung; fremde Personen, Personen anderer Betriebe, Betriebsrat ohne Person.
   ========================================================================== */
// zeit-ok: feste Plantage im Jahr 2099; die Monatsrechnung der Zeitkonten läuft mit fester Uhr (mitTagesdatum).
import { describe, it, expect, vi, beforeAll, afterAll } from "vitest";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { mitTagesdatum } from "../server/lib/engine/zeit.mjs";
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { zeitkontenZeilen, zeitkontenCSV } from "../src/lib/zeitkonten.js";

vi.setConfig({ testTimeout: 60000 });

const WIRT = "127.0.0.1:3000";
const TAG = "2099-05-12";
const HEUTE_Z = "2026-12-08";
const YM_Z = "2026-11";
let wurzel, laden, daten, B, sitzungAnlegen, nr = 0;
const T = {};

/* Merktexte: jeder Name trägt eine Marke, damit ein Durchsickern im Text auffällt. */
const P = (id, rolle, vn, nn, extra = {}) => ({ id, vorname: vn, nachname: nn, rolle, bereich: "e1", status: "aktiv", eintritt: "2020-01-01", wochenstunden: 38,
  personalnummer: `PN-${vn}`, zugehoerigkeit: [{ ab: "2020-01-01", einheitId: "e1" }], ...extra });
const MINDEST = { mo_do: 1, fr: 1, sa: 1, so: 1 };
const DIENSTE = [{ id: "F", kurz: "F", name: "Früh", start: "06:00", ende: "14:00", pause: 30 },
  { id: "M", kurz: "M", name: "Mitte", start: "10:00", ende: "18:00", mindest: MINDEST }];
const angebot = (id, personId, extra = {}) => ({ id, personId, typ: "einsatz", status: "offen", erstellt: "1.5.2099", antwort: "", von: TAG, bis: TAG,
  dienstId: "M", text: "Einsatzanfrage der Planung", angebotVon: "pl", angebotAm: "2099-05-01T08:00:00.000Z", ...extra });
const tausch = (extra = {}) => ({ id: "t1", personId: "a1", typ: "tausch", status: "offen", partnerId: "a2", partnerAntwort: "offen", von: TAG, bis: TAG,
  dienstId: "F", text: "Arzttermin", interessenten: [], erstellt: "1.5.2099", ...extra });
const tage = (ids, von, bis) => Object.fromEntries(ids.flatMap((id) => {
  const aus = [];
  for (let d = von; d <= bis; d = new Date(Date.parse(`${d}T12:00:00Z`) + 86400000).toISOString().slice(0, 10)) aus.push([`${id}|${d}`, "F"]);
  return aus;
}));
const ISTIDS = ["a1", "a2", "a3", "sv", "pl", "lt", "br"];
const betrieb = (id, personen, extra = {}) => ({ id, name: `Betrieb ${id}`, einheiten: [{ id: "e1", name: "Station Nord" }, { id: "e2", name: "Station Sued" }],
  dienstarten: DIENSTE.map((d) => ({ ...d })), zyklus: { tage: ["-", "-", "-", "-", "-", "-", "-"] }, anker: "2026-01-05", qualifikationen: [],
  personen, abweichungen: { ...tage(ISTIDS, "2026-11-02", "2026-11-13"), [`a1|${TAG}`]: "F", [`a2|${TAG}`]: "M" },
  abwesenheiten: [], erfassung: {}, einstempeln: {}, notrufe: [], nachrichten: [], einspruenge: [], aenderungen: [],
  einstellungen: { ruhezeit: 11, maxFolge: 6, ausgleichGrenze: 40 }, anfragen: [], ...extra });
const PERSONEN_A = () => [P("lt", "leitung", "LTLEITA", "Leitung"), P("pl", "planer", "PLPLANA", "Planung"), P("sv", "subplaner", "SVSCHICHTA", "Schicht"),
  P("a1", "mitarbeiter", "A1ANNA", "Eins"), P("a2", "mitarbeiter", "A2BERTA", "Zwei"), P("a3", "mitarbeiter", "A3CARLA", "Drei"),
  P("x1", "mitarbeiter", "X1SUED", "Anders", { bereich: "e2", zugehoerigkeit: [{ ab: "2020-01-01", einheitId: "e2" }] }), P("br", "betriebsrat", "BRBETRIEBSRATA", "Rat")];
const PERSONEN_B = () => [P("lt", "leitung", "LTFREMDB", "Leitung"), P("pl", "planer", "PLFREMDB", "Planung"), P("a1", "mitarbeiter", "A1FREMDB", "Eins"),
  P("a2", "mitarbeiter", "A2FREMDB", "Zwei"), P("a3", "mitarbeiter", "A3FREMDB", "Drei"), P("zb", "mitarbeiter", "ZBFREMDB", "Nur")];
/* Marken, die nie in einer Antwort an Betrieb A stehen (und umgekehrt). */
const FREMD_B = /FREMDB|Betrieb m-b|GEHEIM-B/;
const FREMD_A = /A1ANNA|LTLEITA|PLPLANA|Betrieb m-a|GEHEIM-A/;

const sitz = async (raum, rolle, person, mandantId, betrieb0 = mandantId === "m-b" ? 1 : 0) => (await sitzungAnlegen({ bestand: raum, name: `${rolle} ${person}`, rolle,
  person, betrieb: betrieb0, mandantId, einheit: null }, 2 * 3600 * 1000)).token;
const rufe = async (methode, pfad, token, rumpf) => {
  nr += 1;
  const a = await daten(new Request(`http://${WIRT}/api/${pfad}`, { method: methode, headers: { host: WIRT, origin: `http://${WIRT}`,
    "content-type": "application/json", ...(token ? { authorization: `Bearer ${token}` } : {}), "x-forwarded-for": `10.77.${Math.floor(nr / 250) % 250}.${nr % 250}` },
    ...(rumpf === undefined ? {} : { body: JSON.stringify(rumpf) }) }), {});
  const text = await a.text(); let d = {}; try { d = JSON.parse(text); } catch { /* leer */ }
  return { status: a.status, roh: text, ...d };
};
const lesenRoh = async (raum) => (await B.bestandLesen(laden(), raum)).bestand;
const mandantRoh = async (raum, id) => (await lesenRoh(raum)).mandanten.find((m) => m.id === id);
const aendernRoh = async (raum, id, f) => {
  const g = await B.bestandLesen(laden(), raum);
  const b = structuredClone(g.bestand);
  f(b.mandanten.find((m) => m.id === id));
  const r = await B.bestandSchreiben(laden(), raum, b, { erwarteterStand: g.stand, durch: "Pruefung" });
  expect(r.ok).toBe(true);
};
/* Gleicher Inhalt unabhängig von Reihenfolge der Anträge und der Schlüssel. */
const kanon = (w) => (Array.isArray(w) ? w.map(kanon) : w && typeof w === "object" ? Object.fromEntries(Object.keys(w).sort().map((k) => [k, kanon(w[k])])) : w);
const antraegeKanon = async (raum = "ra", id = "m-a") => JSON.stringify(kanon([...(await mandantRoh(raum, id)).anfragen].sort((a, b) => (a.id < b.id ? -1 : 1))));
const stand = async () => JSON.stringify([await lesenRoh("ra"), await lesenRoh("rb")]);

beforeAll(async () => {
  wurzel = await mkdtemp(path.join(tmpdir(), "centric-rechte-neu-"));
  process.env.CENTRIC_DATEN = wurzel;
  process.env.CENTRIC_ABLAGE = "dateien";
  process.env.CENTRIC_PFEFFER = "pfeffer-nur-zum-pruefen-0123456789";
  const { getStore } = await import("../server/lib/ablage.mjs");
  laden = () => getStore({ name: "centric", consistency: "strong" });
  const schutz = await import("../server/lib/schutz.mjs");
  for (const art of Object.keys(schutz.GRENZEN)) schutz.GRENZEN[art] = { ...schutz.GRENZEN[art], versuche: 100000 };
  daten = (await import("../server/funktionen/daten.mjs")).default;
  B = await import("../server/lib/bestand.mjs");
  ({ sitzungAnlegen } = await import("../server/lib/sitzungen.mjs"));
  const a = betrieb("m-a", PERSONEN_A(), {
    anfragen: [angebot("r1", "a1"), angebot("r2", "a2"), tausch(), { id: "u1", personId: "a3", typ: "urlaub", status: "offen", von: TAG, bis: TAG, text: "GEHEIM-A Urlaub" }] });
  const b = betrieb("m-b", PERSONEN_B(), { anfragen: [angebot("r1", "a1", { text: "GEHEIM-B Anfrage" }), tausch({ text: "GEHEIM-B Tausch" })] });
  const fremdRaum = betrieb("m-a", PERSONEN_B());
  await B.bestandSchreiben(laden(), "ra", { version: 9, mandanten: [a, b] }, { durch: "Pruefung" });
  await B.bestandSchreiben(laden(), "rb", { version: 9, mandanten: [fremdRaum] }, { durch: "Pruefung" });
  for (const id of ["lt", "pl", "sv", "a1", "a2", "a3", "br"]) T[id] = await sitz("ra", PERSONEN_A().find((p) => p.id === id).rolle, id, "m-a");
  for (const id of ["lt", "pl", "a1", "a2"]) T[`${id}B`] = await sitz("ra", PERSONEN_B().find((p) => p.id === id).rolle, id, "m-b");
  T.a1R = await sitz("rb", "mitarbeiter", "a1", "m-a");
}, 120000);
afterAll(async () => { if (wurzel) await rm(wurzel, { recursive: true, force: true }); });

/* Die Sicht, die der Browser bekommt: Antwort von GET /api/bestand. */
async function sicht(token) {
  const g = await rufe("GET", "bestand", token);
  expect(g.status, g.roh.slice(0, 200)).toBe(200);
  return g;
}
const mandantSicht = (g) => g.bestand.mandanten[0];
const sitzVon = (g, rolle, id) => ({ rolle: "kunde", zugangRolle: rolle, mandant: mandantSicht(g), person: mandantSicht(g).personen.find((p) => p.id === id) });

describe("Z: Zeitkonten — Übersicht und CSV nach Rolle und Betrieb", () => {
  const konten = (g, rolle, id) => mitTagesdatum(HEUTE_Z, () => zeitkontenZeilen(sitzVon(g, rolle, id), mandantSicht(g), YM_Z));
  const ids = (z) => z.map((x) => x.id).sort();

  it("Leitung und Planung des eigenen Betriebs sehen die Konten des eigenen Betriebs, nie die eines anderen", async () => {
    for (const [rolle, id] of [["leitung", "lt"], ["planer", "pl"]]) {
      const g = await sicht(T[id]);
      expect(g.roh, rolle).not.toMatch(FREMD_B);
      expect(mandantSicht(g).id).toBe("m-a");
      const z = konten(g, rolle, id);
      expect(ids(z), rolle).toEqual(expect.arrayContaining(["a1", "a2", "a3", "lt", "pl", "sv", "x1"]));
      expect(ids(z), rolle).not.toContain("zb");   // kollision-ok: feste Kennung der Testdaten
      expect(JSON.stringify(z), rolle).not.toMatch(FREMD_B);
      const csv = mitTagesdatum(HEUTE_Z, () => zeitkontenCSV(z, YM_Z, 40));
      expect(csv, rolle).not.toMatch(FREMD_B);
      expect(csv).toContain("A1ANNA");
    }
  });

  it("Beschäftigte sehen nur das eigene Konto; die Ist-Einträge anderer Personen kommen nicht beim Browser an", async () => {
    await aendernRoh("ra", "m-a", (m) => {
      m.erfassung["a2|2026-11-03"] = { start: "06:07", ende: "14:09", bestaetigt: true, grund: "" };
      m.erfassung["a1|2026-11-03"] = { start: "06:01", ende: "14:02", bestaetigt: true, grund: "" };
    });
    const g = await sicht(T.a1);
    expect(g.roh).not.toMatch(FREMD_B);
    const z = konten(g, "mitarbeiter", "a1");
    expect(ids(z)).toEqual(["a1"]);
    const csv = mitTagesdatum(HEUTE_Z, () => zeitkontenCSV(z, YM_Z, 40));
    expect(csv).not.toMatch(/A2BERTA|A3CARLA|LTLEITA|PLPLANA|SVSCHICHTA|BRBETRIEBSRATA/);
    const m = mandantSicht(g);
    expect(Object.keys(m.erfassung || {}).filter((k) => !k.startsWith("a1|")), "Ist anderer Personen").toEqual([]);
    expect(Object.keys(m.erfassung || {})).toContain("a1|2026-11-03");
    expect(g.roh).not.toContain("06:07");
  });

  it("Schichtverantwortung: nur der eigene Bereich", async () => {
    const g = await sicht(T.sv);
    const z = konten(g, "subplaner", "sv");
    expect(ids(z)).not.toContain("x1");   // anderer Bereich   // kollision-ok: feste Kennung der Testdaten
    expect(ids(z)).toContain("sv");
    expect(JSON.stringify(z)).not.toMatch(FREMD_B);
  });

  it("Betriebsrat: kein Konto anderer Personen, keine Ist-Daten", async () => {
    const g = await sicht(T.br);
    expect(g.roh).not.toMatch(FREMD_B);
    const z = konten(g, "betriebsrat", "br");
    expect(ids(z).filter((x) => x !== "br")).toEqual([]);
    expect(Object.keys(mandantSicht(g).erfassung || {}).filter((k) => !k.startsWith("br|"))).toEqual([]);
  });

  it("der andere Betrieb im selben Raum und der fremde Raum sehen nichts aus Betrieb A", async () => {
    for (const t of ["ltB", "plB", "a1B", "a1R"]) {
      const g = await sicht(T[t]);
      expect(g.roh, t).not.toMatch(/A1ANNA|A2BERTA|LTLEITA|PLPLANA|Betrieb m-a Station|GEHEIM-A/);
      expect(g.bestand.mandanten.length, t).toBe(1);
    }
    const gb = await sicht(T.ltB);
    expect(ids(konten(gb, "leitung", "lt")).every((x) => ["a1", "a2", "a3", "lt", "pl", "zb"].includes(x))).toBe(true);
    expect(JSON.stringify(konten(gb, "leitung", "lt"))).not.toMatch(FREMD_A);
  });
});

describe("E: Einsatzanfragen — Sicht, Zusage und Absage", () => {
  const anfragenVon = (g) => (mandantSicht(g).anfragen || []);
  const roh = async (id) => (await mandantRoh("ra", "m-a")).anfragen.find((a) => a.id === id);

  it("sichtbar nur der angefragten Person und der Planung; Dritte, Betriebsrat und andere Betriebe sehen die Anfrage nicht", async () => {
    const a1 = anfragenVon(await sicht(T.a1)).filter((a) => a.typ === "einsatz");
    expect(a1.map((a) => a.id)).toEqual(["r1"]);
    for (const t of ["a3", "br"]) {
      const g = await sicht(T[t]);
      expect(anfragenVon(g).filter((a) => a.typ === "einsatz"), t).toEqual([]);
      expect(g.roh, t).not.toContain("Einsatzanfrage der Planung");
    }
    const aufgaben = anfragenVon(await sicht(T.a2)).filter((a) => a.typ === "einsatz");
    expect(aufgaben.map((a) => a.id), "a2 nur die eigene").toEqual(["r2"]);
    for (const t of ["lt", "pl"]) expect(anfragenVon(await sicht(T[t])).filter((a) => a.typ === "einsatz").map((a) => a.id).sort(), t).toEqual(["r1", "r2"]);
    for (const t of ["ltB", "plB", "a1B", "a1R"]) {
      const g = await sicht(T[t]);
      expect(g.roh, t).not.toContain("Einsatzanfrage der Planung ");
    }
    const b = anfragenVon(await sicht(T.a1B)).filter((a) => a.typ === "einsatz");
    expect(b.map((a) => a.text), "Betrieb B: nur die eigene Anfrage").toEqual(["GEHEIM-B Anfrage"]);
  });

  it("Zusage und Absage: nur die angefragte Person des eigenen Betriebs; sonst dieselbe Antwort, nichts geschrieben", async () => {
    const vorher = await stand();
    const erwartet = (a) => ({ status: a.status, code: a.code ?? a.fehler ?? null });
    const ref = erwartet(await rufe("POST", "einsatz-zusagen", T.a1B, { anfrage: "nicht-vorhanden" }));
    expect(ref.status).toBe(404);
    /* fremde Person im eigenen Betrieb, Betriebsrat, Planung, Leitung (keine Berechtigung ohne eigenes Angebot) */
    for (const t of ["a2", "a3", "br", "pl", "sv", "lt"]) {
      for (const weg of ["einsatz-zusagen", "einsatz-absagen"]) {
        const a = await rufe("POST", weg, T[t], { anfrage: "r1" });
        expect(a.status, `${t} ${weg}`).toBe(404);
        expect(erwartet(a), `${t} ${weg}`).toEqual(ref);
        expect(a.roh).not.toContain("GEHEIM-A");
      }
    }
    /* gleiche Personenkennung und gleiche Anfragekennung im anderen Betrieb des Raums, im fremden Raum */
    const ohne = await rufe("POST", "einsatz-zusagen", T.a1R, { anfrage: "r1" });
    expect(ohne.status).toBe(404);
    for (const t of ["lt", "a3", "br"]) expect((await rufe("POST", "einsatz-zusagen", T[`${t}B`] || T.a1R, { anfrage: "r1" })).status).toBe(404);
    expect(await stand()).toBe(vorher);
  });

  it("die Zusage des Betriebs B trifft nur die Anfrage des Betriebs B (gleiche Kennungen, gleiche Person)", async () => {
    const aVorher = JSON.stringify(await mandantRoh("ra", "m-a"));
    const a = await rufe("POST", "einsatz-zusagen", T.a1B, { anfrage: "r1" });
    expect([200, 409], a.roh.slice(0, 200)).toContain(a.status);
    expect(JSON.stringify(await mandantRoh("ra", "m-a")), "Betrieb A bleibt byteweise gleich").toBe(aVorher);
    expect(a.roh).not.toMatch(FREMD_A);
  });

  it("Beschäftigte legen keine Einsatzanfrage an und ändern keine (PUT /api/bestand); die Angefragte setzt den Status nicht selbst", async () => {
    const vorher = await antraegeKanon();
    const versuche = {
      anlegen: (m) => m.anfragen.push(angebot("r9", "a3", { angebotVon: "a3" })),
      status: (m) => { m.anfragen.find((x) => x.id === "r1").status = "genehmigt"; },
      umadressieren: (m) => { m.anfragen.find((x) => x.id === "r1").personId = "a3"; },
    };
    for (const [name, f] of Object.entries(versuche)) {
      const g = await sicht(T.a1);
      const bestand = structuredClone(g.bestand);
      f(bestand.mandanten[0]);
      await rufe("PUT", "bestand", T.a1, { bestand, etag: g.etag });
      expect(await antraegeKanon(), name).toBe(vorher);
    }
  });

  it("die Planung legt im eigenen Betrieb an; im anderen Betrieb des Raums bleibt nichts zurück", async () => {
    const g = await sicht(T.pl);
    const bestand = structuredClone(g.bestand);
    bestand.mandanten[0].anfragen.push(angebot("r8", "a3"));
    const p = await rufe("PUT", "bestand", T.pl, { bestand, etag: g.etag });
    expect(p.status, p.roh.slice(0, 200)).toBe(200);
    const eigen = (await mandantRoh("ra", "m-a")).anfragen.find((a) => a.id === "r8");
    expect(eigen).toMatchObject({ personId: "a3", typ: "einsatz" });
    expect(eigen.angebotVon, "Herkunftsmarke setzt der Server").toBe("pl");
    expect((await mandantRoh("ra", "m-b")).anfragen.map((a) => a.id).sort()).toEqual(["r1", "t1"]);
    expect((await mandantRoh("rb", "m-a")).anfragen).toEqual([]);
  });
});

describe("T: Tausch mit benannter Gegenseite — Zustimmung nur der Benannten des eigenen Betriebs", () => {
  const antragA = async (id = "t1") => (await mandantRoh("ra", "m-a")).anfragen.find((a) => a.id === id);
  const antragB = async (id = "t1") => (await mandantRoh("ra", "m-b")).anfragen.find((a) => a.id === id);
  /** Schickt eine Änderung über den Weg der Anwendung: lesen, ändern, zurückschreiben. */
  async function schicken(token, aendern) {
    const g = await sicht(token);
    const bestand = structuredClone(g.bestand);
    aendern(bestand.mandanten[0]);
    return rufe("PUT", "bestand", token, { bestand, etag: g.etag });
  }
  const antwortSetzen = (wert, id = "t1") => (m) => {
    const a = m.anfragen.find((x) => x.id === id);
    if (a) a.partnerAntwort = wert; else m.anfragen.push({ ...tausch(), id, partnerAntwort: wert });
  };

  it("Dritte, Schichtverantwortung, Betriebsrat, Planung, Leitung und die antragstellende Person stimmen nicht zu", async () => {
    for (const t of ["a3", "sv", "br", "pl", "lt", "a1"]) {
      await schicken(T[t], antwortSetzen("zugestimmt"));
      expect((await antragA()).partnerAntwort, t).toBe("offen");
      await schicken(T[t], antwortSetzen("abgelehnt"));
      expect(await antragA(), t).toMatchObject({ partnerAntwort: "offen", status: "offen" });
    }
  });

  it("Dritte sehen den Antrag nicht (Betriebsrat und andere Beschäftigte), die Gegenseite schon", async () => {
    for (const t of ["a3", "br"]) {
      const g = await sicht(T[t]);
      expect(g.roh, t).not.toContain("Arzttermin");
    }
    expect((await sicht(T.a2)).roh).toContain("t1");
  });

  it("die gleichnamige Gegenseite eines anderen Betriebs und eines anderen Raums ändert den Antrag nicht", async () => {
    const aVorher = await antraegeKanon();
    await aendernRoh("rb", "m-a", (m) => m.anfragen.push(tausch()));
    const rbVorher = await antraegeKanon("rb");
    for (const t of ["a2B", "a1B", "ltB", "plB"]) await schicken(T[t], antwortSetzen("zugestimmt"));
    await schicken(T.a2, antwortSetzen("zugestimmt", "t9"));   // kein Antrag im Namen einer anderen Person
    expect(await antraegeKanon(), "Betrieb A").toBe(aVorher);
    expect(await antraegeKanon("rb"), "anderer Raum").toBe(rbVorher);
    /* Betrieb B: nur dort, wo die Person dort tatsächlich benannt ist (a2 in Betrieb B). */
    expect((await antragB()).partnerAntwort).toBe("zugestimmt");
  });

  it("die Planung genehmigt ohne Zustimmung der Gegenseite nicht (auch nicht über PUT)", async () => {
    await aendernRoh("ra", "m-a", (m) => m.anfragen.push(tausch({ id: "t2", partnerId: "a3", personId: "a1" })));
    await schicken(T.pl, (m) => { const a = m.anfragen.find((x) => x.id === "t2"); a.status = "genehmigt"; });
    expect((await antragA("t2")).status).not.toBe("genehmigt");
    await schicken(T.pl, (m) => { const a = m.anfragen.find((x) => x.id === "t2"); a.partnerAntwort = "zugestimmt"; });
    expect((await antragA("t2")).partnerAntwort).toBe("offen");
  });

  it("die benannte Gegenseite stimmt zu — nur sie, einmal; danach lässt sich die Antwort nicht drehen", async () => {
    const g = await schicken(T.a2, antwortSetzen("zugestimmt"));
    expect(g.status, g.roh.slice(0, 200)).toBe(200);
    expect(await antragA()).toMatchObject({ partnerAntwort: "zugestimmt", status: "offen" });
    await schicken(T.a2, antwortSetzen("abgelehnt"));
    expect((await antragA()).partnerAntwort).toBe("zugestimmt");
    await schicken(T.a3, antwortSetzen("abgelehnt"));
    expect((await antragA()).partnerAntwort).toBe("zugestimmt");
  });
});

describe("M: Meine Daten (Art. 15) — immer nur die eigene Person der Sitzung", () => {
  const auskunft = (token, person) => rufe("GET", `auskunft${person === undefined ? "" : `?person=${person}`}`, token);
  const ANDERE = /A2BERTA|A3CARLA|X1SUED|LTLEITA|PLPLANA|SVSCHICHTA|BRBETRIEBSRATA|PN-A2|PN-A3|PN-LT|PN-PL/;
  /* Die Gegenseite des eigenen Tauschantrags darf in der Mitteilung zur Antwort stehen (sie betrifft die Person selbst). */
  const ohne = (...teile) => new RegExp(teile.reduce((q, t) => q.replace(`${t}|`, ""), ANDERE.source));
  const OHNE_GEGENSEITE = ohne("A2BERTA", "PN-A2");

  it("Beschäftigte bekommen ohne Angabe und mit der eigenen Kennung die eigene Auskunft, ohne Daten anderer Personen und Betriebe", async () => {
    for (const [t, q, muster, eigener] of [["a1", undefined, OHNE_GEGENSEITE, "A1ANNA"], ["a1", "a1", OHNE_GEGENSEITE, "A1ANNA"],
      ["a3", undefined, ohne("A3CARLA", "PN-A3"), "A3CARLA"], ["a3", "a3", ohne("A3CARLA", "PN-A3"), "A3CARLA"]]) {
      const a = await auskunft(T[t], q);
      expect(a.status, a.roh.slice(0, 200)).toBe(200);
      expect(a.roh).not.toMatch(FREMD_B);
      const treffer = a.roh.match(new RegExp(muster.source, "g"));
      expect(treffer, `andere Personen in der Auskunft: ${treffer && [...new Set(treffer)]}`).toBeNull();
      expect(a.roh).toContain(eigener);
    }
  });

  it("fremde Kennung (eigener Betrieb, anderer Betrieb, unbekannt): Beschäftigte, Schichtverantwortung, Betriebsrat und Planung ohne Datei", async () => {
    for (const t of ["a1", "a3", "sv", "br", "pl"]) {
      for (const q of ["a2", "zb", "lt", "gibt-es-nicht"]) {
        const a = await auskunft(T[t], q);
        expect(a.status, `${t} ${q}`).toBe(403);
        expect(a.roh, `${t} ${q}`).not.toMatch(/A2BERTA|ZBFREMDB|LTLEITA|FREMDB/);
        expect(a.roh).not.toContain("attachment");
      }
    }
  });

  it("Leitung: eine Person des eigenen Betriebs ja, eine Person nur im anderen Betrieb oder Raum nein (404, ohne Daten)", async () => {
    const ja = await auskunft(T.lt, "a2");
    expect(ja.status, ja.roh.slice(0, 200)).toBe(200);
    expect(ja.roh).not.toMatch(FREMD_B);
    for (const q of ["zb", "gibt-es-nicht"]) {
      const a = await auskunft(T.lt, q);
      expect(a.status, q).toBe(404);
      expect(a.roh).not.toMatch(/ZBFREMDB|FREMDB/);
    }
    const umgekehrt = await auskunft(T.ltB, "sv");
    expect(umgekehrt.status).toBe(404);
    expect((await auskunft(T.ltB, "a2")).roh).not.toMatch(FREMD_A);
  });

  it("jede Sitzung bekommt nur die eigene Person, auch bei gleicher Kennung in einem anderen Betrieb", async () => {
    const b = await auskunft(T.a1B);
    expect(b.status, b.roh.slice(0, 200)).toBe(200);
    expect(b.roh).toContain("A1FREMDB");
    expect(b.roh).not.toMatch(FREMD_A);
    const r = await auskunft(T.a1R);
    expect(r.status).toBe(200);
    expect(r.roh).not.toMatch(/A1ANNA|LTLEITA|FREMDB\\b.*Betrieb m-b/);
  });
});

describe("F: Funktionsbereiche — Sachfeld nur für Planung und Leitung, auch in „Mein Einsatz“", () => {
  const NAME = "FBGEHEIMOPSAAL";
  beforeAll(async () => {
    await aendernRoh("ra", "m-a", (m) => {
      m.pakete = ["klinik"];
      m.einstellungen = { ...m.einstellungen, branchenmodule: { funktionsdienst: { an: true }, posten: { an: true }, bereitschaftsdienst: { an: true }, rotation: { an: true } } };
      m.funktionsbereiche = [{ id: "fb1", name: NAME, soll: { F: 1 } }];
      m.funktionsPlan = { [`a1|${TAG}`]: "fb1", [`a2|${TAG}`]: "fb1" };
    });
  });

  it("Beschäftigte, Schichtverantwortung und Betriebsrat bekommen weder den Namen noch die Bereichsliste; die Einteilung nur die eigene (Beschäftigte)", async () => {
    for (const t of ["a1", "a3", "sv", "br"]) {
      const g = await sicht(T[t]);
      expect(g.roh, t).not.toContain(NAME);
      expect(mandantSicht(g).funktionsbereiche || [], t).toEqual([]);
    }
    const eigen = mandantSicht(await sicht(T.a1)).funktionsPlan || {};
    expect(Object.keys(eigen).filter((k) => !k.startsWith("a1|"))).toEqual([]);
    expect(Object.keys(mandantSicht(await sicht(T.a3)).funktionsPlan || {})).toEqual([]);
    for (const t of ["pl", "lt"]) expect((await sicht(T[t])).roh, t).toContain(NAME);
  });

  it("die Anzeige „Meine Schichten“ mit „Mein Einsatz“ nennt den Namen nicht (auch nicht für die eigene Einteilung)", async () => {
    const g = await sicht(T.a1);   // vor der festen Uhr (Sitzungen laufen mit der echten)
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2099-05-10T10:00:00Z"));
    try {
      const MS = await import("../src/ansichten/meineschichten.jsx");
      const akt = new Proxy({}, { get: () => () => undefined });
      const seite = renderToStaticMarkup(h(MS.MeineSchichten, { sitz: sitzVon(g, "mitarbeiter", "a1"), akt, ym: "2099-05" }));
      expect(seite.length).toBeGreaterThan(200);
      expect(seite).not.toContain(NAME);
      expect(seite).not.toMatch(/Funktionsbereich|OP-?Saal/);
    } finally { vi.useRealTimers(); }
  });
});
