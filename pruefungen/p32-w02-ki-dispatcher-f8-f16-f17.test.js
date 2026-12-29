/* ==========================================================================
   P32-W02 — KI-Dispatcher-Verdrahtung auf 54-F8 (schichtmodell-analyse.mjs)
   sowie 54-F16 / 54-F17 (regel-erklaerer.mjs), 100 % gemockt (0 Netzaufrufe)

   Prüft:
     1. config.kiDispatcher === true, default(req, kontext) & Strang-C-Graph
     2. Deterministischer Rückfall bei geschlossenem Gate, Nicht-EU-Endpunkt,
        fehlendem/unbereitem Dispatcher oder erschöpften Credits (0 Aufrufe)
     3. Sichere Dispatcher-Nutzung bei offenem EU-Live-Gate (F8, F16, F17)
        inkl. Pflichtkennzeichnung und keinem Aufruf bei abgelehnten F16-Sätzen
        oder konfliktfreien F17-Läufen
     4. Fail-closed Ablehnung bei Fehler, unvollständiger Kennzeichnung,
        unbelegten Zahlen, zu langem Text sowie PII-/Secret-Lecks
     5. RBAC, Mandantentrennung, Tarif-/Notschalter-Sperren, Post-Call-TOCTOU-
        Prüfungen und 0 Schreibvorgänge in den Bestand
   ========================================================================== */
// zeit-ok: Session-Ablauf und aktuelle Betriebstag-Tarifprüfung gegen echte Server-Zeit
import { describe, it, expect, beforeAll, afterAll, afterEach, vi } from "vitest";
import { mkdtemp, rm, readFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { PREISVERSION_BE02 } from "../server/lib/preise.mjs";
import { tarifShadowZuruecksetzen } from "../server/lib/tarif-weg.mjs";

const WURZEL = path.resolve(import.meta.dirname, "..");
const WIRT = "127.0.0.1:3000";
const PFAD_F8 = "/api/schichtmodell-analyse";
const PFAD_F16 = "/api/regel-uebersetzen";
const PFAD_F17 = "/api/regel-konflikte";
const AM = "2026-12-01T08:00:00.000Z";
const STICHTAG = "2026-11-16";

const KI_KEY_ENV = ["CENTRIC_KI", "ANBIETER_SCHLUESSEL"].join("_");
const KI_ENV_KEYS = [
  "CENTRIC_KI_ANBIETER_LIVE",
  KI_KEY_ENV,
  "CENTRIC_GEMINI_ENDPUNKT",
  "CENTRIC_GEMINI_BASIS_URL",
  "CENTRIC_GEMINI_PROJEKT",
  "CENTRIC_GEMINI_REGION",
  "CENTRIC_KI_AVV_DATUM",
  "CENTRIC_KI_MONATSBUDGET_GESAMT",
];

function liveGateSetzen(overrides = {}) {
  process.env.CENTRIC_KI_ANBIETER_LIVE = "ja";
  process.env[KI_KEY_ENV] = ["synthetischer", "testschluessel", "nur", "mock", "0001"].join("-");
  process.env.CENTRIC_GEMINI_ENDPUNKT = "vertex_gemini";
  process.env.CENTRIC_GEMINI_PROJEKT = "centric-test-projekt";
  process.env.CENTRIC_GEMINI_REGION = "europe-west3";
  process.env.CENTRIC_KI_AVV_DATUM = "2026-12-01";
  process.env.CENTRIC_KI_MONATSBUDGET_GESAMT = "100";
  for (const [k, v] of Object.entries(overrides)) {
    if (v === undefined) delete process.env[k];
    else process.env[k] = String(v);
  }
}

function liveGateLeeren() {
  for (const k of KI_ENV_KEYS) delete process.env[k];
}

const KI_ALLE_AN = {
  betrieb: { an: true, am: AM },
  funktionen: {
    F8: { an: true, am: AM },
    F16: { an: true, am: AM },
    F17: { an: true, am: AM },
  },
  betriebsratFrage: { antwort: "nein", am: AM, vonRolle: "leitung" },
};

const INTEL_AKTIV = {
  intelligence: {
    tarif: "intelligence",
    ab: "2020-01",
    zustimmung: { von: "Testleitung", datum: "2020-01-01" },
  },
};

const KONFLIKT_VORGABEN = [
  {
    id: "z-min-n", name: "MinN", status: "aktiv", regelart: "zaehlregel",
    parameter: { ereignis: "N", fenster: { art: "kalendermonat" }, richtung: "mindestens", grenze: 10 },
    geltung: { art: "betrieb" }, staerke: "muss", prioritaet: 1, grundlage: { art: "hausregel" },
  },
  {
    id: "z-max-n", name: "MaxN", status: "aktiv", regelart: "zaehlregel",
    parameter: { ereignis: "N", fenster: { art: "kalendermonat" }, richtung: "hoechstens", grenze: 4 },
    geltung: { art: "betrieb" }, staerke: "muss", prioritaet: 1, grundlage: { art: "hausregel" },
  },
];

const da = (id, start, ende, n) => ({
  id, kurz: id, name: id === "F" ? "Frühdienst" : id === "S" ? "Spätdienst" : "Nachtdienst",
  start, ende, pause: 30, mindest: { mo_do: n, fr: n, sa: n, so: n },
});

function betrieb(id, {
  tarif = "enterprise",
  preisgestaltung = INTEL_AKTIV,
  kiSteuerung = KI_ALLE_AN,
  vorgaben = KONFLIKT_VORGABEN,
  intelligenceBuchung = null,
  extra = {},
} = {}) {
  const einheiten = ["e1", "e2", "e3"].map((eid, i) => ({ id: eid, name: `Bereich ${eid}`, versatzTage: i * 2 }));
  const personen = [
    { id: "lt", vorname: "LeitVorname", nachname: "LeitNachname", rolle: "leitung", bereich: "e1", wochenstunden: 38, imSchichtdienst: false, qualifikationen: [], zugehoerigkeit: [{ ab: "2020-01-01", einheitId: "e1" }] },
    { id: "pl", vorname: "PlanVorname", nachname: "PlanNachname", rolle: "planer", bereich: "e1", wochenstunden: 38, imSchichtdienst: false, qualifikationen: [], zugehoerigkeit: [{ ab: "2020-01-01", einheitId: "e1" }] },
    { id: "ma", vorname: "Mira", nachname: "Testfall", rolle: "mitarbeiter", bereich: "e1", wochenstunden: 38, imSchichtdienst: false, qualifikationen: [], zugehoerigkeit: [{ ab: "2020-01-01", einheitId: "e1" }] },
    { id: "br", vorname: "BratVorname", nachname: "BratNachname", rolle: "betriebsrat", bereich: "e1", wochenstunden: 38, imSchichtdienst: false, qualifikationen: [], zugehoerigkeit: [{ ab: "2020-01-01", einheitId: "e1" }] },
    ...einheiten.flatMap((e) => Array.from({ length: 6 }, (_, i) => ({
      id: `${e.id}p${i}`, vorname: `Vorname${id}${i}`, nachname: `Nachname${id}${i}`,
      wochenstunden: 38, rolle: "mitarbeiter", qualifikationen: [],
      zugehoerigkeit: [{ ab: "2020-01-01", einheitId: e.id }], bereich: e.id,
    }))),
  ];
  return {
    id,
    name: `Haus ${id}`,
    bundesland: "HB",
    tarif,
    preisversion: PREISVERSION_BE02,
    anker: "2026-01-05",
    zyklus: { tage: ["F", "F", "S", "S", "-", "-", "-"] },
    einheiten,
    personen,
    qualifikationen: [],
    dienstarten: [da("F", "06:00", "14:00", 2), da("S", "14:00", "22:00", 2), da("N", "22:00", "06:00", 0)],
    vorgaben: structuredClone(vorgaben),
    abweichungen: {},
    abwesenheiten: [],
    einstellungen: { ruhezeit: 11, maxFolge: 6, ...(kiSteuerung ? { kiSteuerung: structuredClone(kiSteuerung) } : {}) },
    ...(preisgestaltung ? { preisgestaltung: structuredClone(preisgestaltung) } : {}),
    ...(intelligenceBuchung ? { intelligenceBuchung: structuredClone(intelligenceBuchung) } : {}),
    ...extra,
  };
}

function fertigErgebnis(text, extraKennzeichnung = {}) {
  return {
    ok: true,
    modus: "gemini_gateway",
    ergebnis: {
      status: "fertig",
      ergebnis: { text },
      kennzeichnung: {
        kiGestuetzt: true,
        entwurf: true,
        veroeffentlicht: false,
        geprueft: true,
        ...extraKennzeichnung,
      },
    },
  };
}

function baueDispatcher(ausfuehrenImpl, bereit = true) {
  return {
    status: vi.fn(() => ({ bereit })),
    ausfuehren: vi.fn(ausfuehrenImpl),
  };
}

let wurzel, laden, daten, f8Mod, regelMod, kontoSchreiben, ablageSchluessel, B, schutz, loeschbuch, grenze;
let nr = 0;
/** @type {Record<string, string>} */
const T = {};

const schreiben = (raum, b) => B.bestandSchreiben(laden(), raum, { version: 9, mandanten: [b] }, { durch: "P32W02" });
const aendern = async (raum, id, fn) => {
  const g = await B.bestandLesen(laden(), raum);
  const b = structuredClone(g.bestand.mandanten.find((m) => m.id === id));
  fn(b);
  await schreiben(raum, b);
};

async function anfrage(handler, pfad, { rumpf, token, dispatcher } = {}) {
  nr += 1;
  /** @type {Record<string, string>} */
  const kopf = {
    host: WIRT,
    origin: `http://${WIRT}`,
    "content-type": "application/json",
    "x-forwarded-for": `10.32.${Math.floor(nr / 250)}.${nr % 250}`,
  };
  if (token) kopf.authorization = `Bearer ${token}`;
  const kontext = dispatcher !== undefined ? { ip: "127.0.0.1", dispatcher } : { ip: "127.0.0.1" };
  const res = await handler(new Request(`http://${WIRT}${pfad}`, {
    method: "POST",
    headers: kopf,
    body: JSON.stringify(rumpf ?? {}),
  }), kontext);
  const text = await res.text();
  let json = {};
  try { json = JSON.parse(text); } catch { /* leer */ }
  return { status: res.status, headers: res.headers, text, json };
}

async function sitzung(code, rolle, person, mandantId, raum, extra = {}) {
  await kontoSchreiben(laden(), ablageSchluessel(code), {
    name: `${rolle} ${person}`, bestand: raum, rolle, person, betrieb: 0, mandantId,
    angelegt: "2026-01-01T00:00:00.000Z", ...extra,
  });
  const a = await anfrage(daten, "/api/anmelden", { rumpf: { zugangscode: code } });
  expect(a.json.token, a.text).toBeTruthy();
  return a.json.token;
}

beforeAll(async () => {
  wurzel = await mkdtemp(path.join(tmpdir(), "centric-p32-w02-"));
  process.env.CENTRIC_DATEN = wurzel;
  process.env.CENTRIC_ABLAGE = "dateien";
  process.env.CENTRIC_PFEFFER = ["pfeffer", "nur", "zum", "pruefen", "p32", "w02", "0123456789"].join("-");
  liveGateLeeren();
  delete process.env.CENTRIC_KI_NOTSCHALTER;
  delete process.env.CENTRIC_LOESCHBUCH;
  delete process.env.CENTRIC_TARIFDURCHSETZUNG;
  delete process.env.CENTRIC_ROLLEN_ZWEIFAKTOR_PFLICHT;

  const { getStore } = await import("../server/lib/ablage.mjs");
  laden = () => getStore({ name: "centric", consistency: "strong" });
  schutz = await import("../server/lib/schutz.mjs");
  grenze = { ...schutz.GRENZEN.gutachten };
  schutz.GRENZEN.gutachten = { ...grenze, versuche: 100000 };
  daten = (await import("../server/funktionen/daten.mjs")).default;
  f8Mod = await import("../server/funktionen/schichtmodell-analyse.mjs");
  regelMod = await import("../server/funktionen/regel-erklaerer.mjs");
  ({ kontoSchreiben } = await import("../server/lib/konten.mjs"));
  ({ ablageSchluessel } = await import("../server/lib/codes.mjs"));
  B = await import("../server/lib/bestand.mjs");
  loeschbuch = await import("../server/lib/loeschbuch.mjs");

  await schreiben("p32-ok", betrieb("m-ok"));
  await schreiben("p32-leer", betrieb("m-leer", { vorgaben: [] }));
  await schreiben("p32-credit", betrieb("m-credit", {
    intelligenceBuchung: { tarif: "intelligence", zusatzpakete: 0, verbrauchCredits: 100000 },
  }));
  await schreiben("p32-pro", betrieb("m-pro", { tarif: "pro", preisgestaltung: null }));
  await schreiben("p32-b", betrieb("m-b"));
  await schreiben("p32-del", betrieb("m-del"));

  T.lt = await sitzung("P32A-LLLL-0001", "leitung", "lt", "m-ok", "p32-ok");
  T.pl = await sitzung("P32B-PPPP-0002", "planer", "pl", "m-ok", "p32-ok");
  T.ma = await sitzung("P32C-MMMM-0003", "mitarbeiter", "ma", "m-ok", "p32-ok");
  T.br = await sitzung("P32D-BBBB-0004", "betriebsrat", "br", "m-ok", "p32-ok");
  T.demo = await sitzung("P32E-DEMO-0005", "leitung", "lt", "m-ok", "p32-ok", { demo: true });
  T.leer = await sitzung("P32F-LEER-0006", "leitung", "lt", "m-leer", "p32-leer");
  T.credit = await sitzung("P32G-CRED-0007", "leitung", "lt", "m-credit", "p32-credit");
  T.pro = await sitzung("P32H-PROP-0008", "leitung", "lt", "m-pro", "p32-pro");
  T.b = await sitzung("P32I-BBBB-0009", "leitung", "lt", "m-b", "p32-b");
  T.del = await sitzung("P32J-LOES-0010", "leitung", "lt", "m-del", "p32-del");
}, 180000);

afterAll(async () => {
  liveGateLeeren();
  delete process.env.CENTRIC_KI_NOTSCHALTER;
  delete process.env.CENTRIC_LOESCHBUCH;
  delete process.env.CENTRIC_TARIFDURCHSETZUNG;
  if (schutz && grenze) schutz.GRENZEN.gutachten = grenze;
  await rm(wurzel, { recursive: true, force: true });
});

afterEach(() => {
  liveGateLeeren();
  delete process.env.CENTRIC_KI_NOTSCHALTER;
  delete process.env.CENTRIC_LOESCHBUCH;
  delete process.env.CENTRIC_TARIFDURCHSETZUNG;
  loeschbuch.loeschbuchVergessen();
  tarifShadowZuruecksetzen();
  vi.restoreAllMocks();
});

describe("P32-W02 Metadaten, Default-Export-Weiterleitung und Strang-C-Graph", () => {
  it("behält config.kiDispatcher === true und die erwartete default(req, kontext)-Signatur", async () => {
    expect(f8Mod.config.kiDispatcher).toBe(true);
    expect(regelMod.config.kiDispatcher).toBe(true);
    for (const datei of ["server/funktionen/schichtmodell-analyse.mjs", "server/funktionen/regel-erklaerer.mjs"]) {
      const quelle = await readFile(path.join(WURZEL, datei), "utf8");
      expect(quelle, datei).toMatch(/export default \(req, kontext\) => \w+Behandeln\(req,.*kontext && kontext\.dispatcher \? \{ dispatcher: kontext\.dispatcher \} : \{\}\);/);
    }
  });

  it("wahrt den Strang-C-Importgraph (keine verbotenen gateway/*-, anbieter-live- oder attrappe-Importe)", async () => {
    const erlaubt = new Set([
      "server/lib/intelligence/gateway/codes.mjs",
      "server/lib/intelligence/gateway/schalter.mjs",
    ]);
    const muster = /(?:import|export)\s+[^'"]*?from\s+["']([^"']+)["']|import\(\s*["']([^"']+)["']\s*\)/g;
    const offen = [
      path.join(WURZEL, "server/funktionen/schichtmodell-analyse.mjs"),
      path.join(WURZEL, "server/funktionen/regel-erklaerer.mjs"),
    ];
    const gesehen = new Set();
    while (offen.length) {
      const datei = offen.pop();
      if (gesehen.has(datei)) continue;
      gesehen.add(datei);
      const text = await readFile(datei, "utf8").catch(() => "");
      for (const m of text.matchAll(muster)) {
        const ziel = m[1] || m[2];
        if (!ziel || !ziel.startsWith(".")) continue;
        offen.push(path.resolve(path.dirname(datei), ziel));
      }
    }
    const rel = [...gesehen].map((d) => path.relative(WURZEL, d).split(path.sep).join("/"));
    expect(rel.filter((d) => d.startsWith("server/lib/intelligence/gateway/") && !erlaubt.has(d))).toEqual([]);
    expect(rel.filter((d) => /anbieter-live|attrappe/.test(d))).toEqual([]);
  });

  it("ruft kontext.dispatcher ohne Sitzung niemals auf (401)", async () => {
    liveGateSetzen();
    const d = baueDispatcher(async () => fertigErgebnis("Darf nicht laufen."));
    for (const [handler, pfad, rumpf] of [
      [f8Mod.default, PFAD_F8, { stichtag: STICHTAG }],
      [regelMod.default, PFAD_F16, { satz: "Nach Nachtdienst kein Frühdienst" }],
      [regelMod.default, PFAD_F17, {}],
    ]) {
      const r = await anfrage(handler, pfad, { rumpf, dispatcher: d });
      expect(r.status, pfad).toBe(401);
    }
    expect(d.status).not.toHaveBeenCalled();
    expect(d.ausfuehren).not.toHaveBeenCalled();
  });
});

describe("P32-W02 Deterministischer Rückfall (0 Dispatcher-Aufrufe)", () => {
  it("ignoriert einen injizierten Dispatcher vollständig, wenn das Live-Gate geschlossen oder nicht EU-regional ist", async () => {
    const f8Basis = await anfrage(f8Mod.default, PFAD_F8, { token: T.lt, rumpf: { stichtag: STICHTAG } });
    const f16Basis = await anfrage(regelMod.default, PFAD_F16, { token: T.lt, rumpf: { satz: "Nach Nachtdienst kein Frühdienst" } });
    const f17Basis = await anfrage(regelMod.default, PFAD_F17, { token: T.lt, rumpf: {} });

    const zustände = [
      ["Gate aus", () => liveGateLeeren()],
      ["Live-Schalter nein", () => liveGateSetzen({ CENTRIC_KI_ANBIETER_LIVE: "nein" })],
      ["Schlüssel fehlt", () => liveGateSetzen({ [KI_KEY_ENV]: undefined })],
      ["AVV fehlt", () => liveGateSetzen({ CENTRIC_KI_AVV_DATUM: undefined })],
      ["Budget fehlt", () => liveGateSetzen({ CENTRIC_KI_MONATSBUDGET_GESAMT: "0" })],
      ["Nicht-EU gemini_generate", () => liveGateSetzen({ CENTRIC_GEMINI_ENDPUNKT: "gemini_generate" })],
      ["Nicht-EU us-central1", () => liveGateSetzen({ CENTRIC_GEMINI_REGION: "us-central1" })],
    ];

    for (const [name, setup] of zustände) {
      liveGateLeeren();
      setup();
      const d = baueDispatcher(async () => fertigErgebnis("Darf nicht verwendet werden."));
      const r8 = await anfrage(f8Mod.default, PFAD_F8, { token: T.lt, rumpf: { stichtag: STICHTAG }, dispatcher: d });
      const r16 = await anfrage(regelMod.default, PFAD_F16, { token: T.lt, rumpf: { satz: "Nach Nachtdienst kein Frühdienst" }, dispatcher: d });
      const r17 = await anfrage(regelMod.default, PFAD_F17, { token: T.lt, rumpf: {}, dispatcher: d });

      expect(r8.status, `F8 ${name}`).toBe(200);
      expect(r8.text, `F8 ${name}`).toBe(f8Basis.text);
      expect(r8.json.erklaerung, `F8 ${name}`).toBeUndefined();

      expect(r16.status, `F16 ${name}`).toBe(200);
      expect(r16.text, `F16 ${name}`).toBe(f16Basis.text);
      expect(r16.json.zusammenfassung, `F16 ${name}`).toBeUndefined();

      expect(r17.status, `F17 ${name}`).toBe(200);
      expect(r17.text, `F17 ${name}`).toBe(f17Basis.text);
      expect(r17.json.zusammenfassung, `F17 ${name}`).toBeUndefined();

      expect(d.status, name).not.toHaveBeenCalled();
      expect(d.ausfuehren, name).not.toHaveBeenCalled();
    }
  });

  it("bleibt bei offenem Live-Gate ohne gültigen/bereiten Dispatcher oder bei erschöpften Credits deterministisch", async () => {
    liveGateSetzen();
    const unbereit = baueDispatcher(async () => fertigErgebnis("Darf nicht laufen."), false);
    const wirftStatus = {
      status: vi.fn(() => { throw new Error("STATUS-KAPUTT"); }),
      ausfuehren: vi.fn(async () => fertigErgebnis("Darf nicht laufen.")),
    };
    const bereitCredit = baueDispatcher(async () => fertigErgebnis("Darf nicht laufen."), true);

    for (const d of [undefined, null, {}, unbereit, wirftStatus]) {
      const r8 = await anfrage(f8Mod.default, PFAD_F8, { token: T.lt, rumpf: { stichtag: STICHTAG }, dispatcher: d });
      const r16 = await anfrage(regelMod.default, PFAD_F16, { token: T.lt, rumpf: { satz: "Nach Nachtdienst kein Frühdienst" }, dispatcher: d });
      const r17 = await anfrage(regelMod.default, PFAD_F17, { token: T.lt, rumpf: {}, dispatcher: d });
      expect(r8.status).toBe(200);
      expect(r8.json.erklaerung).toBeUndefined();
      expect(r16.status).toBe(200);
      expect(r16.json.zusammenfassung).toBeUndefined();
      expect(r17.status).toBe(200);
      expect(r17.json.zusammenfassung).toBeUndefined();
    }
    expect(unbereit.ausfuehren).not.toHaveBeenCalled();
    expect(wirftStatus.ausfuehren).not.toHaveBeenCalled();

    const rc8 = await anfrage(f8Mod.default, PFAD_F8, { token: T.credit, rumpf: { stichtag: STICHTAG }, dispatcher: bereitCredit });
    const rc16 = await anfrage(regelMod.default, PFAD_F16, { token: T.credit, rumpf: { satz: "Nach Nachtdienst kein Frühdienst" }, dispatcher: bereitCredit });
    const rc17 = await anfrage(regelMod.default, PFAD_F17, { token: T.credit, rumpf: {}, dispatcher: bereitCredit });
    expect(rc8.status).toBe(200);
    expect(rc8.json.erklaerung).toBeUndefined();
    expect(rc16.status).toBe(200);
    expect(rc16.json.zusammenfassung).toBeUndefined();
    expect(rc17.status).toBe(200);
    expect(rc17.json.zusammenfassung).toBeUndefined();
    expect(bereitCredit.status).not.toHaveBeenCalled();
    expect(bereitCredit.ausfuehren).not.toHaveBeenCalled();
  });
});

describe("P32-W02 Sichere Dispatcher-Nutzung bei offenem EU-Live-Gate", () => {
  it("F8 ergänzt geprüfte Erklärung mit Kennzeichnung und ohne Bestandsänderung", async () => {
    liveGateSetzen();
    const vorher = JSON.stringify((await B.bestandLesen(laden(), "p32-ok")).bestand);
    const basis = await anfrage(f8Mod.default, PFAD_F8, { token: T.lt, rumpf: { stichtag: STICHTAG } });
    const deckung = basis.json.ebenen.machbarkeit.deckungsgrad;
    const textOk = `Die Analyse zeigt 0 Ruhezeitverletzungen und einen Deckungsgrad von ${deckung} Prozent.`;

    const d = baueDispatcher(async (arg) => {
      expect(arg.funktion).toBe("F8");
      expect(arg.anfrage).toEqual({ funktion: "F8", eingabe: { zeitraum: { von: STICHTAG, bis: STICHTAG } } });
      expect(JSON.stringify(arg.anfrage)).not.toMatch(/Vorname|Nachname|Mira|p32-ok|m-ok/);
      return fertigErgebnis(textOk);
    });

    const r = await anfrage(f8Mod.default, PFAD_F8, { token: T.lt, rumpf: { stichtag: STICHTAG }, dispatcher: d });
    expect(r.status).toBe(200);
    expect(d.ausfuehren).toHaveBeenCalledTimes(1);
    expect(r.json.erklaerung).toEqual({
      verfuegbar: true,
      quelle: "gemini",
      text: textOk,
      kennzeichnung: { kiGestuetzt: true, entwurf: true, veroeffentlicht: false, geprueft: true },
      saetze: basis.json.bewertung,
    });
    expect(JSON.stringify((await B.bestandLesen(laden(), "p32-ok")).bestand)).toBe(vorher);
  });

  it("F16 ergänzt geprüfte Zusammenfassung für zulässige Vorschläge und ruft den Dispatcher nie bei abgelehnten/PII-/leeren Sätzen", async () => {
    liveGateSetzen();
    const vorher = JSON.stringify((await B.bestandLesen(laden(), "p32-ok")).bestand);
    const satzOk = "Höchstens 3 Nachtdienste in Folge, danach 2 Tage frei";
    const textOk = "Entwurf begrenzt auf höchstens 3 Dienste in Folge mit 2 freien Tagen danach.";

    const d = baueDispatcher(async (arg) => {
      expect(arg.funktion).toBe("F16");
      expect(arg.anfrage.eingabe.fremdtext).toEqual([satzOk]);
      return fertigErgebnis(textOk, { geprueft: "nicht-bool" });
    });

    const rOk = await anfrage(regelMod.default, PFAD_F16, { token: T.pl, rumpf: { satz: satzOk }, dispatcher: d });
    expect(rOk.status).toBe(200);
    expect(d.ausfuehren).toHaveBeenCalledTimes(1);
    expect(rOk.json.status).toBe("vorschlag");
    expect(rOk.json.zusammenfassung).toEqual({
      verfuegbar: true,
      quelle: "gemini",
      text: textOk,
      kennzeichnung: { kiGestuetzt: true, entwurf: true, veroeffentlicht: false, geprueft: false },
    });

    d.ausfuehren.mockClear();
    for (const gesperrt of [
      "Krank nach Nachtdienst kein Frühdienst",
      "Nach Nachtdienst kein Frühdienst für Mira",
      "Nach Nachtdienst kein Frühdienst in Bereich e1",
      "   ",
    ]) {
      const r = await anfrage(regelMod.default, PFAD_F16, { token: T.lt, rumpf: { satz: gesperrt }, dispatcher: d });
      expect(r.status, gesperrt).toBe(200);
      expect(r.json.zusammenfassung, gesperrt).toBeUndefined();
    }
    expect(d.ausfuehren).not.toHaveBeenCalled();
    expect(JSON.stringify((await B.bestandLesen(laden(), "p32-ok")).bestand)).toBe(vorher);
  });

  it("F17 ergänzt geprüfte Zusammenfassung bei Konflikten (ohne Regelnamen/Personen) und überspringt konfliktfreie Läufe", async () => {
    liveGateSetzen();
    const vorher = JSON.stringify((await B.bestandLesen(laden(), "p32-ok")).bestand);
    const textOk = "Es besteht 1 Konflikt zwischen mindestens 10 und höchstens 4 im selben Zeitraum.";

    const d = baueDispatcher(async (arg) => {
      expect(arg.funktion).toBe("F17");
      expect(JSON.stringify(arg.anfrage)).not.toMatch(/MinN|MaxN|Vorname|Nachname|Mira|m-ok|p32-ok/);
      return fertigErgebnis(textOk);
    });

    const rOk = await anfrage(regelMod.default, PFAD_F17, { token: T.lt, rumpf: {}, dispatcher: d });
    expect(rOk.status).toBe(200);
    expect(d.ausfuehren).toHaveBeenCalledTimes(1);
    expect(rOk.json.konflikte).toHaveLength(1);
    expect(rOk.json.zusammenfassung).toEqual({
      verfuegbar: true,
      quelle: "gemini",
      text: textOk,
      kennzeichnung: { kiGestuetzt: true, entwurf: true, veroeffentlicht: false, geprueft: true },
    });

    d.ausfuehren.mockClear();
    const rLeer = await anfrage(regelMod.default, PFAD_F17, { token: T.leer, rumpf: {}, dispatcher: d });
    expect(rLeer.status).toBe(200);
    expect(rLeer.json).toEqual({ ok: true, funktion: "F17", konflikte: [] });
    expect(d.ausfuehren).not.toHaveBeenCalled();
    expect(JSON.stringify((await B.bestandLesen(laden(), "p32-ok")).bestand)).toBe(vorher);
  });
});

describe("P32-W02 Fail-closed Ablehnung von Fehler-, Zahlen-, Kennzeichnungs- und Leak-Ausgaben", () => {
  it("verwirft Exceptions, unvollständige Kennzeichnungen, zu lange Texte, falsche Zahlen und PII/Secrets auf F8/F16/F17", async () => {
    liveGateSetzen();
    const schlecht = [
      ["Exception", async () => { throw new Error("GEHEIM-API-KEY-999 Mira Testfall"); }],
      ["ok:false", async () => ({ ok: false, modus: "fehler", ergebnis: null })],
      ["falscher Modus", async () => ({ ok: true, modus: "deterministisch_rueckfall", ergebnis: { status: "fertig", ergebnis: { text: "OK" }, kennzeichnung: { kiGestuetzt: true, entwurf: true, veroeffentlicht: false } } })],
      ["leerer Text", async () => fertigErgebnis("   ")],
      ["zu langer Text", async () => fertigErgebnis("a".repeat(4001))],
      ["kiGestuetzt:false", async () => fertigErgebnis("Gültige Erklärung ohne Zahl.", { kiGestuetzt: false })],
      ["entwurf:false", async () => fertigErgebnis("Gültige Erklärung ohne Zahl.", { entwurf: false })],
      ["veroeffentlicht:true", async () => fertigErgebnis("Gültige Erklärung ohne Zahl.", { veroeffentlicht: true })],
      ["erfundene Zahl 999", async () => fertigErgebnis("Es wurden genau 999 Abweichungen gefunden.")],
      ["Tausender-Notation", async () => fertigErgebnis("Es sind 1.234 Einheiten betroffen.")],
      ["Exponential-Notation", async () => fertigErgebnis("Der Wert liegt bei 1e5 Einheiten.")],
      ["PII Personenname", async () => fertigErgebnis("Hinweis für Mira Testfall im Plan.")],
      ["PII Raumname", async () => fertigErgebnis("Ergebnis für p32-ok liegt vor.")],
      ["PII Einheitsname", async () => fertigErgebnis("Abweichung in Bereich e1 erkannt.")],
      ["Gesundheitsbegriff", async () => fertigErgebnis("Wegen krankheitlicher Ausfälle prüfen.")],
      ["API-Secret", async () => fertigErgebnis("Fehler mit sk-geheimtoken0123456789abc.")],
      ["E-Mail-Leak", async () => fertigErgebnis("Rückfrage an leitung@beispiel.example senden.")],
    ];

    for (const [name, impl] of schlecht) {
      const d = baueDispatcher(impl);
      const r8 = await anfrage(f8Mod.default, PFAD_F8, { token: T.lt, rumpf: { stichtag: STICHTAG }, dispatcher: d });
      const r16 = await anfrage(regelMod.default, PFAD_F16, { token: T.lt, rumpf: { satz: "Höchstens 3 Nachtdienste in Folge" }, dispatcher: d });
      const r17 = await anfrage(regelMod.default, PFAD_F17, { token: T.lt, rumpf: {}, dispatcher: d });

      for (const [code, r, feld] of [["F8", r8, "erklaerung"], ["F16", r16, "zusammenfassung"], ["F17", r17, "zusammenfassung"]]) {
        expect(r.status, `${code} ${name}`).toBe(200);
        expect(r.json[feld], `${code} ${name}`).toBeUndefined();
        expect(r.text, `${code} ${name}`).not.toMatch(/GEHEIM-API-KEY-999|Mira Testfall|p32-ok|Bereich e1|sk-geheimtoken|leitung@beispiel\.example/);
      }
    }

    // REV-938 P1-1/P2-3: F17 lässt gar keine Platzhalter zu; F16 sperrt gefälschte/angrenzende sowie {{einheit:e1}}/{{person:ma}}
    for (const pl of ["Konflikt bei {{dienst:F}}.", "Konflikt bei {{dienst:FAKE}}.", "Konflikt bei 10{{dienst:F}}0.", "Konflikt in {{einheit:e1}}.", "Konflikt für {{person:ma}}."]) {
      const r17Pl = await anfrage(regelMod.default, PFAD_F17, { token: T.lt, rumpf: {}, dispatcher: baueDispatcher(async () => fertigErgebnis(pl)) });
      expect(r17Pl.status, `F17 ${pl}`).toBe(200);
      expect(r17Pl.json.zusammenfassung, `F17 ${pl}`).toBeUndefined();
    }
    for (const pl16 of ["Regel für {{dienst:FAKE}}.", "Regel für 10{{dienst:F}}0.", "Regel für {{einheit:e1}}.", "Regel für {{person:ma}}."]) {
      const r16Pl = await anfrage(regelMod.default, PFAD_F16, { token: T.lt, rumpf: { satz: "Höchstens 3 Nachtdienste in Folge" }, dispatcher: baueDispatcher(async () => fertigErgebnis(pl16)) });
      expect(r16Pl.status, `F16 ${pl16}`).toBe(200);
      expect(r16Pl.json.zusammenfassung, `F16 ${pl16}`).toBeUndefined();
    }

    // PR #940 Fix 2 (54-F8 HTTP): Dienstart-Zeiten, 480 min Dauer & gültiger {{dienst:F}} passieren; 11:15, 540 min, FAKE/angrenzend/Person abgelehnt
    const f8OkText = "Für {{dienst:F}} gilt: dienstart.beginn betraegt 22:00, 14:00, 06:00. dienstart.dauer betraegt 480 min. dienstart.ende betraegt 06:00, 22:00, 14:00.";
    const r8Ok = await anfrage(f8Mod.default, PFAD_F8, { token: T.lt, rumpf: { stichtag: STICHTAG }, dispatcher: baueDispatcher(async () => fertigErgebnis(f8OkText)) });
    expect(r8Ok.status).toBe(200);
    expect(r8Ok.json.erklaerung).toMatchObject({ verfuegbar: true, quelle: "gemini", text: f8OkText });
    for (const badF8 of [
      "dienstart.beginn betraegt 11:15.",
      "dienstart.dauer betraegt 540 min.",
      "Für {{dienst:FAKE}} gilt: dienstart.dauer betraegt 480 min.",
      "Für 10{{dienst:F}}0 gilt: dienstart.dauer betraegt 480 min.",
      "Für {{person:ma}} gilt: dienstart.dauer betraegt 480 min.",
    ]) {
      const r8Bad = await anfrage(f8Mod.default, PFAD_F8, { token: T.lt, rumpf: { stichtag: STICHTAG }, dispatcher: baueDispatcher(async () => fertigErgebnis(badF8)) });
      expect(r8Bad.status, `F8 ${badF8}`).toBe(200);
      expect(r8Bad.json.erklaerung, `F8 ${badF8}`).toBeUndefined();
    }
  });
});

describe("P32-W02 RBAC, Mandantentrennung, Tarif und Post-Call-TOCTOU-Guards", () => {
  it("ruft den Dispatcher nie bei fehlender Rolle, FREMD-Zugang, zu niedrigem Tarif oder fremdem Notschalter", async () => {
    liveGateSetzen();
    const d = baueDispatcher(async () => fertigErgebnis("Darf nicht ausgeliefert werden."));

    expect((await anfrage(f8Mod.default, PFAD_F8, { token: T.pl, rumpf: { stichtag: STICHTAG }, dispatcher: d })).status).toBe(403);
    expect((await anfrage(f8Mod.default, PFAD_F8, { token: T.pro, rumpf: { stichtag: STICHTAG }, dispatcher: d })).status).toBe(403);
    for (const k of ["ma", "br", "demo"]) {
      expect((await anfrage(f8Mod.default, PFAD_F8, { token: T[k], rumpf: { stichtag: STICHTAG }, dispatcher: d })).status).toBe(403);
      expect((await anfrage(regelMod.default, PFAD_F16, { token: T[k], rumpf: { satz: "Nach Nachtdienst kein Frühdienst" }, dispatcher: d })).status).toBe(403);
      expect((await anfrage(regelMod.default, PFAD_F17, { token: T[k], rumpf: {}, dispatcher: d })).status).toBe(403);
    }

    process.env.CENTRIC_TARIFDURCHSETZUNG = "strikt";
    expect((await anfrage(regelMod.default, PFAD_F16, { token: T.pro, rumpf: { satz: "Nach Nachtdienst kein Frühdienst" }, dispatcher: d })).status).toBe(403);
    expect((await anfrage(regelMod.default, PFAD_F17, { token: T.pro, rumpf: {}, dispatcher: d })).status).toBe(403);
    delete process.env.CENTRIC_TARIFDURCHSETZUNG;

    process.env.CENTRIC_KI_NOTSCHALTER = "p32-b/m-b";
    expect((await anfrage(f8Mod.default, PFAD_F8, { token: T.b, rumpf: { stichtag: STICHTAG }, dispatcher: d })).status).toBe(404);
    expect((await anfrage(regelMod.default, PFAD_F16, { token: T.b, rumpf: { satz: "Nach Nachtdienst kein Frühdienst" }, dispatcher: d })).status).toBe(404);
    expect((await anfrage(regelMod.default, PFAD_F17, { token: T.b, rumpf: {}, dispatcher: d })).status).toBe(404);
    expect(d.ausfuehren).not.toHaveBeenCalled();

    const okOther = baueDispatcher(async () => fertigErgebnis("Hinweis ohne fremde Daten."));
    expect((await anfrage(f8Mod.default, PFAD_F8, { token: T.lt, rumpf: { stichtag: STICHTAG }, dispatcher: okOther })).status).toBe(200);
    expect(okOther.ausfuehren).toHaveBeenCalledTimes(1);
  });

  it("bricht bei Notschalter, Rollen-Herabstufung oder Raumtor während des Dispatcher-Aufrufs fail-closed ab", async () => {
    liveGateSetzen();

    const dKill = baueDispatcher(async () => {
      process.env.CENTRIC_KI_NOTSCHALTER = "true";
      return fertigErgebnis("Darf nicht ausgeliefert werden.");
    });
    for (const [handler, pfad, rumpf] of [
      [f8Mod.default, PFAD_F8, { stichtag: STICHTAG }],
      [regelMod.default, PFAD_F16, { satz: "Nach Nachtdienst kein Frühdienst" }],
      [regelMod.default, PFAD_F17, {}],
    ]) {
      delete process.env.CENTRIC_KI_NOTSCHALTER;
      const r = await anfrage(handler, pfad, { token: T.lt, rumpf, dispatcher: dKill });
      expect(r.status, pfad).toBe(404);
      expect(r.text, pfad).not.toContain("Darf nicht ausgeliefert werden.");
    }
    delete process.env.CENTRIC_KI_NOTSCHALTER;

    const dRolle = baueDispatcher(async () => {
      await aendern("p32-b", "m-b", (b) => {
        const p = b.personen.find((x) => x.id === "lt");
        if (p) p.rolle = "mitarbeiter";
      });
      return fertigErgebnis("Darf nicht ausgeliefert werden.");
    });
    try {
      const r = await anfrage(f8Mod.default, PFAD_F8, { token: T.b, rumpf: { stichtag: STICHTAG }, dispatcher: dRolle });
      expect(r.status).toBe(403);
      expect(r.text).not.toContain("Darf nicht ausgeliefert werden.");
    } finally {
      await aendern("p32-b", "m-b", (b) => {
        const p = b.personen.find((x) => x.id === "lt");
        if (p) p.rolle = "leitung";
      });
    }

    const dTor = baueDispatcher(async () => {
      await loeschbuch.loeschungenVermerken(laden(), [{ art: "raum", raum: "p32-del" }]);
      process.env.CENTRIC_LOESCHBUCH = "true";
      loeschbuch.loeschbuchVergessen();
      return fertigErgebnis("Darf nicht ausgeliefert werden.");
    });
    const rTor = await anfrage(regelMod.default, PFAD_F17, { token: T.del, rumpf: {}, dispatcher: dTor });
    expect(rTor.status).toBe(503);
    expect(rTor.text).not.toContain("Darf nicht ausgeliefert werden.");
  });
});
