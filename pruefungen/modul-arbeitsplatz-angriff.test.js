/* ==========================================================================
   Angriff am Client vorbei: Branchenmodule für Beschäftigte und Schichtverantwortung (W6, Review zu W3 b1746c92)

   src/module/zugriff.js verspricht (arbeitsplatzModule, modulKontext):
     Beschäftigte        Wachbuch: nur eigene Einträge; keine Pflege, kein Bereichsplan, keine Posten.
     Schichtverantwortung Wachbuch: eigene Einheit, nur lesen; Bereichsplan: nur Zuordnung eigener Leute auf Bereiche
                         der eigenen Einheit; keine Pflege.
   Geprüft wird, ob der Server (sicht.mjs, rechte.mjs, modul-altwege.mjs, modulschreibwege.mjs, POST /api/wachbuch)
   genau das durchsetzt — mit direkten Aufrufen der echten Handler (GET/PUT /api/bestand, POST /api/wachbuch), Raum mit
   zwei Betrieben, echter Registry:
     L  Lesen: keine Moduldaten anderer Personen (Beschäftigte), keine fremder Einheiten (Schichtverantwortung), nichts aus
        dem anderen Betrieb.
     S  Schreiben: Beschäftigte nichts; Schichtverantwortung nur eigene Leute/eigene Bereiche; Paket nicht gebucht → nichts;
        Modul aus und per Rumpf „eingeschaltet“ → nichts; anderer Betrieb → nichts; Wachbuch-Endpunkt für die
        Schichtverantwortung geschlossen.
   Synthetische Daten. Feste Uhr (nur Date).
   ========================================================================== */
import { describe, it, expect, beforeAll, afterAll, vi } from "vitest";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";

vi.setConfig({ testTimeout: 120_000, hookTimeout: 120_000 });
const FEST = Date.parse("2026-12-03T09:00:00.000Z");
vi.useFakeTimers({ toFake: ["Date"] });
vi.setSystemTime(FEST);

const WIRT = "127.0.0.1:3000";
const kopie = (x) => (x === undefined ? undefined : JSON.parse(JSON.stringify(x)));
const T = (n) => new Date(FEST + n * 86400000).toISOString().slice(0, 10);
let wurzel, laden, daten, B, G, sitzungAnlegen, nr = 0, raumNr = 0;

const MITBEST = { grundlage: "Betriebsvereinbarung 7/2026 (synthetisch)", bestaetigtAm: "2026-11-01T08:00:00.000Z", bestaetigtVon: "l1" };
const person = (id, rolle, einheit) => ({ id, vorname: "V", nachname: `N${id}`, rolle, bereich: einheit, status: "aktiv", geburtstag: "1980-01-01",
  qualifikationen: [], zugehoerigkeit: [{ ab: "2020-01-01", einheitId: einheit === "ALLE" ? "e1" : einheit }] });
const wb = (id, von, einheitId, tag = T(0)) => [`${id}|${tag}`, { id, datum: tag, uhrzeit: "08:00", objektId: "o1", art: "kontrollgang",
  text: `Eintrag ${id} von ${von} (synthetisch)`, vonId: von, erfasst: "2026-12-03T08:00:00.000Z", ...(einheitId ? { einheitId } : {}) }];

function betrieb(id, extra = {}) {
  return {
    id, name: `Betrieb ${id}`, branche: "sonstiges", status: "aktiv", pakete: ["sicherheit", "pflege"],
    einheiten: [{ id: "e1", name: "E1", versatzTage: 0, bereiche: [{ id: "b1", name: "B1", soll: { F: 1 } }, { id: "b2", name: "B2", soll: { F: 1 } }] },
      { id: "e2", name: "E2", versatzTage: 0, bereiche: [{ id: "b3", name: "B3", soll: { F: 1 } }] }],
    dienstarten: [{ id: "F", name: "Früh", start: "06:00", ende: "14:00", zweiterAbschnitt: null }],
    zyklus: { tage: ["F", "F", "F", "F", "F", "-", "-"] }, anker: "2026-01-05", qualifikationen: [],
    einstellungen: { ruhezeit: 11, maxFolge: 6, branchenmodule: {
      bereichsplan: { an: true }, posten: { an: true }, wachbuch: { an: true, mitbestimmung: { ...MITBEST } } } },
    personen: [person("l1", "leitung", "ALLE"), person("p1", "planer", "ALLE"), person("s1", "subplaner", "e1"),
      person("a1", "mitarbeiter", "e1"), person("a2", "mitarbeiter", "e1"), person("a3", "mitarbeiter", "e2")],
    objekte: [{ id: "o1", name: "Objekt", standortId: null, posten: [{ id: "po1", name: "Tor", soll: { F: 1 }, qualifikationen: [] }] }],
    postenPlan: { [`a1|${T(1)}`]: "po1", [`a2|${T(1)}`]: "po1", [`a3|${T(1)}`]: "po1" },
    bereichsPlan: { [`a1|${T(1)}`]: "b1", [`a2|${T(1)}`]: "b2", [`a3|${T(1)}`]: "b3" },
    wachbuch: Object.fromEntries([wb("wb-a1eintrag1", "a1", null), wb("wb-a2eintrag1", "a2", "e1"), wb("wb-a3eintrag1", "a3", "e2"),
      wb("wb-l1eintrag1", "l1", "e1")]),
    abweichungen: {}, nachrichten: [], anfragen: [], abwesenheiten: [], bestaetigungen: [], erfassung: {}, einstempeln: {},
    ...extra,
  };
}

async function anfrage(pfad, { methode = "GET", rumpf, token } = {}) {
  nr += 1;
  const kopf = { host: WIRT, origin: `http://${WIRT}`, "x-forwarded-for": `10.79.${Math.floor(nr / 250) % 250}.${nr % 250}` };
  if (methode !== "GET") kopf["content-type"] = "application/json";
  if (token) kopf.authorization = `Bearer ${token}`;
  const a = await daten(new Request(`http://${WIRT}${pfad}`, { method: methode, headers: kopf,
    ...(methode === "GET" ? {} : { body: JSON.stringify(rumpf || {}) }) }), {});
  let d = {}; try { d = await a.json(); } catch { /* leer */ }
  return { status: a.status, ...d };
}
const ROLLEN = { SV: { rolle: "subplaner", person: "s1", einheit: "e1" }, MA: { rolle: "mitarbeiter", person: "a1" } };
/** Raum mit zwei Betrieben (m1, m2); Sitzung der Rolle k im Betrieb m1. */
async function raum(k, aendern) {
  const name = `w6-modul-${++raumNr}`;
  const b = { version: 9, stand: 1, mandanten: [betrieb("m1"), betrieb("m2")] };
  if (aendern) aendern(b.mandanten[0], b.mandanten[1]);
  await B.bestandSchreiben(laden(), name, G.personenAngleichen(b), { durch: "Pruefung" });
  const r = ROLLEN[k];
  const token = (await sitzungAnlegen({ bestand: name, name: `V N${r.person}`, rolle: r.rolle, person: r.person, betrieb: 0,
    mandantId: "m1", einheit: r.einheit || null }, 2 * 3600 * 1000)).token;
  return { name, token };
}
const gespeichert = async (name) => (await B.bestandLesenStreng(laden(), name)).bestand.mandanten;
const MODULFELDER = ["objekte", "postenPlan", "bereichsPlan", "wachbuch", "einheiten"];
const teile = (m) => Object.fromEntries(MODULFELDER.map((f) => [f, m[f]]).concat([["module", (m.einstellungen || {}).branchenmodule]]));

/** GET, Änderung am Betrieb m1 (bzw. m2) der Sicht, PUT. */
async function schreiben(name, token, aendern) {
  const g = await anfrage("/api/bestand", { token });
  expect(g.status, JSON.stringify(g).slice(0, 200)).toBe(200);
  const b = kopie(g.bestand);
  aendern(b.mandanten.find((x) => x && x.id === "m1"), b.mandanten.find((x) => x && x.id === "m2"), b);
  return anfrage("/api/bestand", { methode: "PUT", token, rumpf: { bestand: b, etag: g.etag, durch: "Pruefung" } });
}

beforeAll(async () => {
  wurzel = await mkdtemp(path.join(tmpdir(), "centric-w6-modul-"));
  process.env.CENTRIC_DATEN = wurzel;
  process.env.CENTRIC_ABLAGE = "dateien";
  process.env.CENTRIC_PFEFFER = "pfeffer-nur-zum-pruefen-0123456789";
  const schutz = await import("../server/lib/schutz.mjs");
  for (const art of Object.keys(schutz.GRENZEN)) schutz.GRENZEN[art] = { ...schutz.GRENZEN[art], versuche: 1000000 };
  const { getStore } = await import("../server/lib/ablage.mjs");
  laden = () => getStore({ name: "centric", consistency: "strong" });
  daten = (await import("../server/funktionen/daten.mjs")).default;
  B = await import("../server/lib/bestand.mjs");
  G = await import("../server/lib/gestalt.mjs");
  ({ sitzungAnlegen } = await import("../server/lib/sitzungen.mjs"));
});
afterAll(async () => { vi.useRealTimers(); if (wurzel) await rm(wurzel, { recursive: true, force: true }); });

describe("L  Lesen am Client vorbei (GET /api/bestand)", () => {
  it("Beschäftigte: nur eigene Wachbuch-, Posten- und Bereichseinträge; nichts aus dem anderen Betrieb", async () => {
    const { token } = await raum("MA");
    const g = await anfrage("/api/bestand", { token });
    expect(g.status).toBe(200);
    const text = JSON.stringify(g.bestand);
    const m = g.bestand.mandanten.find((x) => x && x.id === "m1");
    expect(Object.values(m.wachbuch || {}).map((e) => e.vonId)).toEqual(["a1"]);
    for (const f of ["postenPlan", "bereichsPlan"]) expect(Object.keys(m[f] || {}).every((k) => k.startsWith("a1|")), f).toBe(true);
    for (const fremd of ["wb-a2eintrag1", "wb-a3eintrag1", "wb-l1eintrag1"]) expect(text, fremd).not.toContain(fremd);
    const m2 = g.bestand.mandanten.find((x) => x && x.id === "m2");
    if (m2) for (const f of ["wachbuch", "postenPlan", "bereichsPlan", "personen"])
      expect(Object.keys(m2[f] || {}).length, `m2.${f}`).toBe(0);
  });

  it("Schichtverantwortung: Wachbuch und Zuordnungen nur der eigenen Einheit; nichts aus dem anderen Betrieb", async () => {
    const { token } = await raum("SV");
    const g = await anfrage("/api/bestand", { token });
    expect(g.status).toBe(200);
    const m = g.bestand.mandanten.find((x) => x && x.id === "m1");
    const wbIds = Object.values(m.wachbuch || {}).map((e) => e.id).sort();
    expect(wbIds).toContain("wb-a2eintrag1");                           // Gegenprobe: eigene Einheit sichtbar
    expect(wbIds).not.toContain("wb-a3eintrag1");                       // fremde Einheit
    expect(wbIds).not.toContain("wb-a1eintrag1");                       // ohne Einheit: nie (W4 a)
    for (const f of ["postenPlan", "bereichsPlan"]) expect(Object.keys(m[f] || {}).some((k) => k.startsWith("a3|")), f).toBe(false);
    const m2 = g.bestand.mandanten.find((x) => x && x.id === "m2");
    if (m2) for (const f of ["wachbuch", "postenPlan", "bereichsPlan", "personen"])
      expect(Object.keys(m2[f] || {}).length, `m2.${f}`).toBe(0);
  });
});

describe("S  Schreiben am Client vorbei (PUT /api/bestand, POST /api/wachbuch)", () => {
  it("Beschäftigte: Bereichsplan, Postenplan, Objekte, Wachbuch, Bereiche, Moduleinstellungen — nichts gespeichert", async () => {
    const angriffe = {
      bereichsPlan: (m) => { m.bereichsPlan = { ...(m.bereichsPlan || {}), [`a1|${T(2)}`]: "b2" }; },
      postenPlan: (m) => { m.postenPlan = { ...(m.postenPlan || {}), [`a1|${T(2)}`]: "po1" }; },
      objekte: (m) => { m.objekte = [...(m.objekte || []), { id: "o9", name: "Neu", standortId: null, posten: [] }]; },
      wachbuch: (m) => { m.wachbuch = { ...(m.wachbuch || {}), [`wb-a1falsch01|${T(0)}`]: { ...wb("wb-a1falsch01", "a1", null)[1] } }; },
      bereiche: (m) => { m.einheiten[0].bereiche = [...(m.einheiten[0].bereiche || []), { id: "b9", name: "B9", soll: { F: 1 } }]; },
      module: (m) => { m.einstellungen = { ...(m.einstellungen || {}), branchenmodule: { ...((m.einstellungen || {}).branchenmodule || {}), bereichsplan: { an: false } } }; },
    };
    for (const [art, fn] of Object.entries(angriffe)) {
      const { name, token } = await raum("MA");
      const vorher = await gespeichert(name);
      const r = await schreiben(name, token, fn);
      const nachher = await gespeichert(name);
      expect(teile(nachher[0]), `${art} → ${r.status}`).toEqual(teile(vorher[0]));
      expect(teile(nachher[1]), art).toEqual(teile(vorher[1]));
    }
  });

  it("Schichtverantwortung: eigene Person auf eigenen Bereich geht; fremde Einheit, fremder Bereich, Pflege, Posten, Wachbuch nicht", async () => {
    /* Gegenprobe: der erlaubte Weg wirkt (sonst prüften die Absagen nichts). */
    {
      const { name, token } = await raum("SV");
      const r = await schreiben(name, token, (m) => { m.bereichsPlan = { ...(m.bereichsPlan || {}), [`a1|${T(2)}`]: "b2" }; });
      expect(r.status, JSON.stringify(r).slice(0, 300)).toBe(200);
      expect((await gespeichert(name))[0].bereichsPlan[`a1|${T(2)}`]).toBe("b2");
    }
    const angriffe = {
      fremdePerson: (m) => { m.bereichsPlan = { ...(m.bereichsPlan || {}), [`a3|${T(2)}`]: "b1" }; },
      fremderBereich: (m) => { m.bereichsPlan = { ...(m.bereichsPlan || {}), [`a1|${T(2)}`]: "b3" }; },
      bereichePflegen: (m) => { m.einheiten[0].bereiche = [...(m.einheiten[0].bereiche || []), { id: "b9", name: "B9", soll: { F: 1 } }]; },
      postenPlan: (m) => { m.postenPlan = { ...(m.postenPlan || {}), [`a1|${T(2)}`]: "po1" }; },
      objekte: (m) => { m.objekte = [...(m.objekte || []), { id: "o9", name: "Neu", standortId: null, posten: [] }]; },
      wachbuch: (m) => { m.wachbuch = { ...(m.wachbuch || {}), [`wb-s1falsch01|${T(0)}`]: { ...wb("wb-s1falsch01", "s1", "e1")[1] } }; },
      modulAus: (m) => { m.einstellungen.branchenmodule = { ...m.einstellungen.branchenmodule, bereichsplan: { an: false } }; },
      /* Der andere Betrieb steht nicht in der Sicht: dann wird er im Rumpf mitgeschickt (am Client vorbei). */
      andererBetrieb: (_m, m2, b) => {
        const ziel = m2 || (b.mandanten.push(kopie(betrieb("m2"))), b.mandanten[b.mandanten.length - 1]);
        ziel.bereichsPlan = { ...(ziel.bereichsPlan || {}), [`a1|${T(2)}`]: "b1", [`a3|${T(2)}`]: "b1" };
        ziel.wachbuch = {};
      },
    };
    for (const [art, fn] of Object.entries(angriffe)) {
      const { name, token } = await raum("SV");
      const vorher = await gespeichert(name);
      const r = await schreiben(name, token, fn);
      const nachher = await gespeichert(name);
      expect(teile(nachher[0]), `${art} → ${r.status} ${String(r.text || r.fehler || "").slice(0, 120)}`).toEqual(teile(vorher[0]));
      expect(teile(nachher[1]), art).toEqual(teile(vorher[1]));
    }
  });

  it("Schichtverantwortung: Paket nicht gebucht oder Modul aus — auch mit „eingeschaltet“ im Rumpf — kein Bereichsplan", async () => {
    const faelle = {
      paketFehlt: (m) => { m.pakete = ["sicherheit"]; },
      modulAus: (m) => { m.einstellungen.branchenmodule.bereichsplan = { an: false, eingeschaltetAm: "2026-11-01T00:00:00.000Z" }; },
      nieEingeschaltet: (m) => { delete m.einstellungen.branchenmodule.bereichsplan; },
    };
    const angriffe = {
      nurZuordnung: (m) => { m.bereichsPlan = { ...(m.bereichsPlan || {}), [`a1|${T(2)}`]: "b2" }; },
      mitEinschalten: (m) => {
        m.pakete = ["sicherheit", "pflege"];
        m.einstellungen = { ...(m.einstellungen || {}), branchenmodule: { ...((m.einstellungen || {}).branchenmodule || {}), bereichsplan: { an: true } } };
        m.bereichsPlan = { ...(m.bereichsPlan || {}), [`a1|${T(2)}`]: "b2" };
      },
    };
    for (const [art0, vorbereiten] of Object.entries(faelle)) for (const [weise, angriff] of Object.entries(angriffe)) {
      const art = `${art0} ${weise}`;
      const { name, token } = await raum("SV", vorbereiten);
      const vorher = await gespeichert(name);
      const r = await schreiben(name, token, angriff);
      const nachher = await gespeichert(name);
      expect(teile(nachher[0]), `${art} → ${r.status} ${String(r.text || r.fehler || "").slice(0, 160)}`).toEqual(teile(vorher[0]));
      expect(nachher[0].pakete, art).toEqual(vorher[0].pakete);
    }
  });

  it("Wachbuch-Endpunkt: Schichtverantwortung 403; Beschäftigte ohne wirkendes Modul 403 (Registry „geplant“); nichts gespeichert", async () => {
    for (const k of ["SV", "MA"]) {
      const { name, token } = await raum(k);
      const r = await anfrage("/api/wachbuch", { methode: "POST", token,
        rumpf: { datum: T(0), uhrzeit: "09:00", objektId: "o1", art: "kontrollgang", text: "Angriff (synthetisch)" } });
      expect(r.status, `${k} ${JSON.stringify(r).slice(0, 160)}`).toBe(403);
      expect(Object.keys((await gespeichert(name))[0].wachbuch)).toHaveLength(4);
    }
  });
});
