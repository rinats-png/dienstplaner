/* ==========================================================================
   WIDERRUFSTAND BEIM START, FEHLER AN EINEM RAUM: Ein vorübergehender Fehler wird begrenzt wiederholt. Bleibt er,
   ist dieser Raum zu (widerrufstand-raumsperre-sm) — vorübergehend: Nach Behebung und Neustart gilt alles wieder,
   was vorher galt. Global nur, wenn der gemeinsame Bestand nicht prüfbar ist. Echte Serverprozesse bzw. eine gestörte Ablage, nur synthetische Daten.
   ========================================================================== */
// zeit-ok: echte Serverprozesse laufen auf der echten Uhr; alle fachlichen Daten sind davon unabhängig.
import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { cp, mkdir, mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { aufbauen } from "./hilfen/szenario.mjs";
import { serverStarten } from "./hilfen/port.mjs";

const LIMIT = 180000;
const WURZEL = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const PRELOAD = pathToFileURL(path.join(WURZEL, "pruefungen", "hilfen", "aussetzer-preload.mjs")).href;
const kopie = (x) => JSON.parse(JSON.stringify(x));

let Z, T, S, KB, WS;
const L = {};
let naechste = 0;
const neuerOrdner = async (was) => { const d = path.join(T, `${was}-${++naechste}`); await mkdir(d, { recursive: true }); return d; };
const kopieVon = async (von, was) => { const d = await neuerOrdner(was); await cp(von, d, { recursive: true }); return d; };

/** Ältere Ablage (vor der Sperre) mit dem neueren Zustand (nach der Sperre), in diesem Prozess. */
async function auf(arbeit) {
  const daten = await kopieVon(L.ablageAlt, "daten"), zustand = await kopieVon(L.zustand, "zustand");
  const vorher = { d: process.env.CENTRIC_DATEN, z: process.env.CENTRIC_ZUSTAND };
  process.env.CENTRIC_DATEN = daten;
  process.env.CENTRIC_ZUSTAND = zustand;
  S.widerrufbuchVergessen(); KB.kontowiderrufbuchVergessen();
  try { return await arbeit(Z.laden()); }
  finally {
    S.widerrufbuchVergessen(); KB.kontowiderrufbuchVergessen();
    process.env.CENTRIC_DATEN = vorher.d;
    if (vorher.z === undefined) delete process.env.CENTRIC_ZUSTAND; else process.env.CENTRIC_ZUSTAND = vorher.z;
  }
}

/** Die Ablage, deren erste `mal` Aufrufe von `methode` auf den Kern von `raum` scheitern. */
function gestoert(store, methode, raum, mal) {
  return new Proxy(store, { get(t, name) {
    const wert = t[name];
    if (typeof wert !== "function") return wert;
    if (name !== methode) return wert.bind(t);
    return (schluessel, ...rest) => {
      if (schluessel === `kern:${raum}` && mal-- > 0) return Promise.reject(Object.assign(new Error("Aussetzer (nachgestellt)"), { code: "EIO" }));
      return wert.call(t, schluessel, ...rest);
    };
  } });
}

const ruht = async (store, raum) => {
  const g = await Z.B.bestandKernLesenStreng(store, raum);
  return !!g.bestand.mandanten[0].personen.find((p) => p.id === "p_2").zugangRuht;
};

const starten = (daten, zustand, stoerung = {}) => serverStarten({ cwd: WURZEL, wartenMs: 90000, env: { CENTRIC_DATEN: daten,
  CENTRIC_ZUSTAND: zustand, NODE_ENV: "production", CENTRIC_ADMIN: "widerrufstand-f2-geheim", CENTRIC_AUFRAEUMEN: "aus",
  CENTRIC_UEBERWACHUNG: "aus", CENTRIC_ZUSTELL_TAKT: "aus", NODE_OPTIONS: `--import=${PRELOAD}`, ...stoerung } });
async function anhalten(s) {
  const aus = new Promise((ok) => (s.kind.exitCode !== null ? ok(undefined) : s.kind.once("exit", ok)));
  s.kind.kill("SIGTERM");
  await aus;
}
async function status(s, pfad, { rumpf = null, token = null } = {}) {
  const kopf = {};
  if (rumpf) Object.assign(kopf, { "content-type": "application/json", origin: s.basis });
  if (token) kopf.authorization = `Bearer ${token}`;
  return (await fetch(`${s.basis}${pfad}`, { method: rumpf ? "POST" : "GET", headers: kopf, ...(rumpf ? { body: JSON.stringify(rumpf) } : {}) })).status;
}
/** Die Zugänge der Leitung (gesperrt wird nur p_2) und der Code der gesperrten Person. */
const zugaenge = async (s) => ({
  leitungCode: await status(s, "/api/anmelden", { rumpf: { zugangscode: L.L1 } }),
  leitungSitzung: await status(s, "/api/bestand", { token: L.token }),
  leitungFeed: await status(s, `/kalender/feed/${L.geheim}.ics`),
  gesperrtePerson: await status(s, "/api/anmelden", { rumpf: { zugangscode: L.L2 } }),
});
const ANGEWANDT = { leitungCode: 200, leitungSitzung: 200, leitungFeed: 200, gesperrtePerson: 403 };

beforeAll(async () => {
  Z = await aufbauen("widerrufstand-wiederholung");
  T = await mkdtemp(path.join(tmpdir(), "centric-widerrufstand-wiederholung-pruefung-"));
  S = await import("../server/lib/widerrufbuch.mjs");
  KB = await import("../server/lib/kontowiderrufbuch.mjs");
  WS = await import("../server/lib/widerrufstand.mjs");
  const { kontoSchreiben } = await import("../server/lib/konten.mjs");
  const { ablageSchluessel } = await import("../server/lib/codes.mjs");
  const zustand = `${Z.wurzel}-zustand`;
  const code = async (name, felder) => {
    const c = `widerrufstand-f2-${name}-1846`;
    await kontoSchreiben(Z.laden(), ablageSchluessel(c), { name, betrieb: 0, mandantId: "m1", ...felder });
    return c;
  };
  /* Zwei Räume; "aa" steht in der Ablage vor "bb". */
  const a = await Z.arbeitsbereich("aa", { rolle: "leitung" });
  const b = await Z.arbeitsbereich("bb", { rolle: "leitung" });
  L.a = a.raum; L.b = b.raum;
  L.L1 = await code("L1", { bestand: a.raum, rolle: "leitung", person: "p_1" });
  L.L2 = await code("L2", { bestand: a.raum, rolle: "mitarbeiter", person: "p_2" });
  L.L3 = await code("L3", { bestand: b.raum, rolle: "leitung", person: "p_1" });
  await S.widerrufbuchStart(Z.laden());
  await KB.kontobuchStart(Z.laden());
  const an = await Z.bearer(Z.daten, "/api/anmelden", null, { methode: "POST", rumpf: { zugangscode: L.L1 } });
  expect(an.status, JSON.stringify(an.daten)).toBe(200);
  L.token = an.daten.token;
  const f = await Z.bearer(Z.kalender, "/kalender/einrichten", L.token, { methode: "POST" });
  expect(f.status, JSON.stringify(f.daten)).toBe(200);
  L.geheim = f.daten.geheim;

  L.ablageAlt = await kopieVon(Z.wurzel, "ablage-alt");
  for (const x of [a, b]) {
    const g = await Z.bearer(Z.daten, "/api/bestand", x.token);
    const neu = kopie(g.daten.bestand);
    neu.mandanten[0].personen.find((p) => p.id === "p_2").status = "inaktiv";
    const w = await Z.bearer(Z.daten, "/api/bestand", x.token, { methode: "PUT", rumpf: { bestand: neu, etag: g.daten.etag } });
    expect(w.status, JSON.stringify(w.daten)).toBe(200);
  }
  L.zustand = await kopieVon(zustand, "zustand-mit-sperre");
}, LIMIT);
afterAll(async () => {
  await Z.abbauen();
  await rm(T, { recursive: true, force: true });
});

describe("Abgleich beim Start: Fehler an einem Raum", () => {
  it("vorübergehend nicht schreibbar: wird wiederholt und angewandt", () => auf(async (store) => {
    const n = await WS.widerrufstandBeimStart(gestoert(store, "setJSON", L.a, 1), { pause: 0 });
    expect(n).toEqual({ ruht: 2, beendet: 0, unlesbar: 0, gesperrt: [], ursache: "" });
    expect([await ruht(store, L.a), await ruht(store, L.b)]).toEqual([true, true]);
  }), LIMIT);

  it("vorübergehend nicht lesbar: wird wiederholt und angewandt", () => auf(async (store) => {
    const n = await WS.widerrufstandBeimStart(gestoert(store, "getMetadata", L.a, 4), { pause: 0 });
    expect(n).toEqual({ ruht: 2, beendet: 0, unlesbar: 0, gesperrt: [], ursache: "" });
    expect(await ruht(store, L.a)).toBe(true);
  }), LIMIT);

  it("bleibend nicht schreibbar: nach begrenzten Versuchen gesperrt; die anderen Räume sind abgeglichen", () => auf(async (store) => {
    const n = await WS.widerrufstandBeimStart(gestoert(store, "setJSON", L.a, 3), { pause: 0 });
    expect([n.gesperrt, n.unlesbar]).toEqual([[L.a], 0]);
    expect(n.ursache).toMatch(/1 Raum\/Räume.*Aussetzer/);
    expect([await ruht(store, L.a), await ruht(store, L.b)], "genau drei Versuche").toEqual([false, true]);
  }), LIMIT);

  it("bleibend nicht lesbar: gezählt und gesperrt, die anderen Räume sind abgeglichen", () => auf(async (store) => {
    const n = await WS.widerrufstandBeimStart(gestoert(store, "getMetadata", L.a, Infinity), { pause: 0 });
    expect(n).toEqual({ ruht: 1, beendet: 0, unlesbar: 1, gesperrt: [L.a], ursache: "" });
    expect(await ruht(store, L.b)).toBe(true);
  }), LIMIT);

  it("gemeinsamer Bestand nicht prüfbar: Abbruch mit dem Fehler des Buchs", () => auf(async (store) => {
    await rm(path.join(process.env.CENTRIC_ZUSTAND, "konto-widerrufe.json"));
    await expect(WS.widerrufstandBeimStart(store, { pause: 0 })).rejects.toThrow(/Konto-Widerrufbuch fehlt/);
  }), LIMIT);
});

describe("Serverstart", () => {
  const stoerung = (mal) => ({ PRUEF_AUSSETZER_ZIEL: `kern%3A${L.a}`, PRUEF_AUSSETZER_MAL: String(mal) });

  it("ein einmaliger Schreibfehler an einem Raum sperrt niemanden aus", async () => {
    const s = await starten(await kopieVon(L.ablageAlt, "daten"), await kopieVon(L.zustand, "zustand"), stoerung(1));
    try {
      expect(await zugaenge(s), s.log()).toEqual(ANGEWANDT);
      expect(s.log()).not.toMatch(/FEHLER Widerrufstand/);
    } finally { await anhalten(s); }
  }, LIMIT);

  it("bleibender Schreibfehler: nur dieser Raum, nur vorübergehend gesperrt — nach dem Neustart gilt wieder, was vorher galt", async () => {
    const daten = await kopieVon(L.ablageAlt, "daten"), zustand = await kopieVon(L.zustand, "zustand");
    let s = await starten(daten, zustand, stoerung(1000));
    try {
      expect(await zugaenge(s), s.log()).toEqual({ leitungCode: 503, leitungSitzung: 503, leitungFeed: 503, gesperrtePerson: 503 });
      expect(s.log()).toMatch(/FEHLER Widerrufstand: 1 Raum\/Räume .*gesperrt.*Aussetzer.*neu starten/);
      expect(await status(s, "/api/anmelden", { rumpf: { zugangscode: L.L3 } }), "anderer Raum").toBe(200);
    } finally { await anhalten(s); }
    s = await starten(daten, zustand);
    try {
      expect(await zugaenge(s), s.log()).toEqual(ANGEWANDT);
      expect(s.log()).not.toMatch(/FEHLER Widerrufstand/);
    } finally { await anhalten(s); }
  }, LIMIT);
});
