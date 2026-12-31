// zeit-ok: wave32-ki-f12 prüft fail-closed HTTP-Leseroute und UI-Tokens ohne Uhrzeitabhängigkeit
/* ==========================================================================
   WAVE 32 — 54-F12: ki:nacht:erg:* HTTP-LESEROUTE & CRYSTAL-1.5-UI

   Prüft end-to-end gegen den echten Handler `server/funktionen/daten.mjs`
   (eigene Wegwerf-Ablage, CENTRIC_ABLAGE=dateien, 0 Live-API-Aufrufe,
   `globalThis.fetch` für HTTP-Tests lokal abgefangen) und die UI-Komponente
   `src/komponenten/leitstand-hinweise.jsx`:
     - Auth / 401 (ohne / ungültiges Token)
     - Rollen / 403 (MA, BR, SV, Betreiber, Demo, Planer auf F4, fremde Herkunft)
     - Mandantenisolation / 404 & 422 (anderer Raum, anderer Betrieb im selben Raum,
       fremde Einheit, unerlaubte Mandanten-Query-Parameter, doppelte Parameter)
     - Fehlende Gates (fail-closed: CENTRIC_LEITSTAND_HINWEISE, CENTRIC_KI_MODUS,
       CENTRIC_KI_NOTSCHALTER, kiSteuerung aus/pausiert/gesperrt/unbeantwortet)
     - Leere, abgelaufene, beschädigte Ergebnisse & 503 bei Speicherfehler
     - Gültige Ergebnisse (F12 Leitung/Planung, F4 Leitung, neuester Tag, ?tag, ?einheit)
     - Keine PII / Secrets im Output (Tiefenprüfung beim Lesen!)
     - UI-Anzeige (Flag aus/an, Rollen, gültig/escaped, ungültige Kennzeichnung,
       leer, Fehler, Client-Helper, Crystal-1.5-CSS ohne Farb-Literale / Inline-Stile)
   ========================================================================== */
import { describe, it, expect, beforeAll, afterAll, afterEach, vi } from "vitest";
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { readFileSync } from "node:fs";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

import {
  erzeugeNachtlaufSpeicher,
  nachtlaufBetriebKey,
  nachtlaufErgebnisLesen,
} from "../server/lib/intelligence/funktionen/nachtlauf-speicher.mjs";
import { sperrlisteBilden } from "../server/lib/intelligence/leckpruefung.mjs";
import { nachtlaufErgebnisAusgeben } from "../server/lib/intelligence/funktionen/nachtlauf-ausgeben.mjs";
import { auswertungSchalterSetzen, auswertungAn } from "../src/lib/auswertung-schalter.js";
import { LeitstandHinweise } from "../src/komponenten/leitstand-hinweise.jsx";
import { leitstandNachtlauf } from "../src/speicher.js";

const WURZEL = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const WIRT = "127.0.0.1:3000";
const BASIS = `http://${WIRT}`;
const AM = "2026-12-01T08:00:00.000Z";
const TAG_ALT = "2026-12-20";
const TAG_NEU = "2026-12-26";
const PFEFFER = "pfeffer-wave32-f12-nur-pruefung-0123456789";

const kiSteuerungAn = (funktionen = ["F12", "F11", "F4"], extra = {}) => ({
  betrieb: { an: true, am: AM, vonRolle: "leitung" },
  betriebsratFrage: { antwort: "nein", am: AM, vonRolle: "leitung" },
  funktionen: Object.fromEntries(funktionen.map((f) => [f, { an: true, am: AM, vonRolle: "leitung" }])),
  ...extra,
});

function baueBetrieb(id, ki = kiSteuerungAn(), nachname = "Musterkraft") {
  const einheiten = [{ id: "e1", name: `Station ${id}` }];
  return {
    id,
    name: `Haus ${id}`,
    status: "aktiv",
    bundesland: "HB",
    einheiten,
    standorte: [],
    zyklus: { wochen: 1, tage: ["-", "-", "-", "-", "-", "-", "-"] },
    dienstarten: [{ id: "F", kurz: "F", name: "Früh", start: "06:00", ende: "14:00", pause: 30, mindest: { mo_do: 0, fr: 0, sa: 0, so: 0 } }],
    qualifikationen: [],
    personen: [
      { id: "lt", vorname: "Elfriede", nachname: `${nachname}Leit`, rolle: "leitung", bereich: "ALLE", status: "aktiv", email: "leitung@example.invalid", eintritt: "2020-01-01", wochenstunden: 38.5, qualifikationen: [], zugehoerigkeit: [{ ab: "2020-01-01", einheitId: "e1" }] },
      { id: "pl", vorname: "Dietmar", nachname: `${nachname}Plan`, rolle: "planer", bereich: "ALLE", status: "aktiv", email: "", eintritt: "2020-01-01", wochenstunden: 38.5, qualifikationen: [], zugehoerigkeit: [{ ab: "2020-01-01", einheitId: "e1" }] },
      { id: "sv", vorname: "Holger", nachname: `${nachname}Schicht`, rolle: "subplaner", bereich: "e1", status: "aktiv", email: "", eintritt: "2020-01-01", wochenstunden: 38.5, qualifikationen: [], zugehoerigkeit: [{ ab: "2020-01-01", einheitId: "e1" }] },
      { id: "ma", vorname: "Mira", nachname: `${nachname}Team`, rolle: "mitarbeiter", bereich: "e1", status: "aktiv", email: "mira@example.invalid", eintritt: "2020-01-01", wochenstunden: 38.5, qualifikationen: [], zugehoerigkeit: [{ ab: "2020-01-01", einheitId: "e1" }] },
      { id: "br", vorname: "Gundula", nachname: `${nachname}Rat`, rolle: "betriebsrat", bereich: "e1", status: "aktiv", email: "", eintritt: "2020-01-01", wochenstunden: 38.5, qualifikationen: [], zugehoerigkeit: [{ ab: "2020-01-01", einheitId: "e1" }] },
    ],
    abweichungen: {},
    abwesenheiten: [],
    erfassung: {},
    einstempeln: {},
    anfragen: [],
    nachrichten: [],
    bestaetigungen: [],
    einstellungen: { ruhezeit: 11, maxFolge: 6, ...(ki ? { kiSteuerung: ki } : {}) },
  };
}

let wurzel, datenHandler, getStore, B, sitzungAnlegen;
let mA1, mA2, mB;
const tokens = {};
const origEnv = {};
const ENV_KEYS = [
  "CENTRIC_DATEN",
  "CENTRIC_ABLAGE",
  "CENTRIC_PFEFFER",
  "CENTRIC_LEITSTAND_HINWEISE",
  "CENTRIC_KI_MODUS",
  "CENTRIC_KI_NOTSCHALTER",
  "CENTRIC_KI_ANBIETER_LIVE",
  "CENTRIC_GEMINI_GLOBAL_FREIGABE",
];

function schalterSetzen(override = {}) {
  delete process.env.CENTRIC_KI_NOTSCHALTER;
  delete process.env.CENTRIC_KI_ANBIETER_LIVE;
  delete process.env.CENTRIC_GEMINI_GLOBAL_FREIGABE;
  process.env.CENTRIC_LEITSTAND_HINWEISE = "true";
  process.env.CENTRIC_KI_MODUS = "an";
  for (const [k, v] of Object.entries(override)) {
    if (v === undefined) delete process.env[k];
    else process.env[k] = v;
  }
}

async function getApi(pfad, token = null, extraHeaders = {}) {
  const headers = { host: WIRT, "x-forwarded-for": "10.32.0.1", ...extraHeaders };
  if (token) headers.authorization = `Bearer ${token}`;
  const req = new Request(`${BASIS}${pfad}`, { method: "GET", headers });
  const res = await datenHandler(req, {});
  const text = await res.text();
  let data = null;
  try { data = JSON.parse(text); } catch { data = text; }
  return { status: res.status, headers: res.headers, data, text };
}

async function speichereErgebnis({ bestand, betrieb, mandant, tag, funktion, antwort, kennzeichnung, ablaufOffsetMs = 86_400_000 }) {
  const kiStore = getStore({ name: "centric-ki-lauf", consistency: "strong" });
  const now = Date.now();
  const sperrliste = sperrlisteBilden(mandant, { raum: bestand });
  const speicher = erzeugeNachtlaufSpeicher({
    store: kiStore,
    jetzt: () => now,
    ttlMs: Math.max(1, ablaufOffsetMs),
    sperrlisteFuer: () => sperrliste,
  });
  const key = nachtlaufBetriebKey(bestand, betrieb);
  const einheit = `n${tag}-${funktion}-${key}`;
  await speicher.ablage.speichern(einheit, {
    funktion,
    antwort,
    kennzeichnung: kennzeichnung || { kiGestuetzt: true, entwurf: true, veroeffentlicht: false, geprueft: true },
  });
  return { einheit, key, gespeichert: now, ablauf: now + ablaufOffsetMs };
}

async function speichereRoh(bestand, betrieb, tag, funktion, roh) {
  const kiStore = getStore({ name: "centric-ki-lauf", consistency: "strong" });
  const key = nachtlaufBetriebKey(bestand, betrieb);
  const einheit = `n${tag}-${funktion}-${key}`;
  await kiStore.setJSON(`ki:nacht:erg:${key}:${einheit}`, {
    v: 1,
    einheit,
    betriebKey: key,
    tag,
    funktion,
    antwort: { text: "Abschlusspruefung ohne besondere Hinweise." },
    kennzeichnung: { kiGestuetzt: true, entwurf: true, veroeffentlicht: false, geprueft: true },
    gespeichert: Date.now(),
    ablauf: Date.now() + 86_400_000,
    ...roh,
  });
  return einheit;
}

async function kiStoreLeeren() {
  const kiStore = getStore({ name: "centric-ki-lauf", consistency: "strong" });
  const { blobs } = await kiStore.list({ prefix: "ki:nacht:" });
  for (const b of blobs || []) await kiStore.delete(b.key);
}

beforeAll(async () => {
  for (const k of ENV_KEYS) origEnv[k] = process.env[k];
  wurzel = await mkdtemp(path.join(tmpdir(), "centric-w32-ki-f12-"));
  process.env.CENTRIC_DATEN = wurzel;
  process.env.CENTRIC_ABLAGE = "dateien";
  process.env.CENTRIC_PFEFFER = PFEFFER;

  ({ getStore } = await import("../server/lib/ablage.mjs"));
  B = await import("../server/lib/bestand.mjs");
  ({ sitzungAnlegen } = await import("../server/lib/sitzungen.mjs"));
  datenHandler = (await import("../server/funktionen/daten.mjs")).default;

  const store = getStore({ name: "centric", consistency: "strong" });
  mA1 = baueBetrieb("m-a1", kiSteuerungAn(), "Alpha");
  mA2 = baueBetrieb("m-a2", kiSteuerungAn(), "Zwei");
  mB = baueBetrieb("m-b1", kiSteuerungAn(), "Beta");
  await B.bestandSchreiben(store, "raum-a", { version: 9, mandanten: [mA1, mA2] }, { durch: "Wave32Test" });
  await B.bestandSchreiben(store, "raum-b", { version: 9, mandanten: [mB] }, { durch: "Wave32Test" });

  const neu = async (opts) => (await sitzungAnlegen(opts, 3600_000)).token;
  tokens.ltA1 = await neu({ bestand: "raum-a", name: "LT A1", rolle: "leitung", person: "lt", betrieb: 0, mandantId: "m-a1", einheit: null });
  tokens.plA1 = await neu({ bestand: "raum-a", name: "PL A1", rolle: "planer", person: "pl", betrieb: 0, mandantId: "m-a1", einheit: null });
  tokens.svA1 = await neu({ bestand: "raum-a", name: "SV A1", rolle: "subplaner", person: "sv", betrieb: 0, mandantId: "m-a1", einheit: "e1" });
  tokens.maA1 = await neu({ bestand: "raum-a", name: "MA A1", rolle: "mitarbeiter", person: "ma", betrieb: 0, mandantId: "m-a1", einheit: "e1" });
  tokens.brA1 = await neu({ bestand: "raum-a", name: "BR A1", rolle: "betriebsrat", person: "br", betrieb: 0, mandantId: "m-a1", einheit: "e1" });
  tokens.dltA1 = await neu({ bestand: "raum-a", name: "Demo", rolle: "leitung", person: "lt", betrieb: 0, mandantId: "m-a1", einheit: null, demo: true });
  tokens.bt = await neu({ bestand: null, name: "Betreiber", rolle: "betreiber", person: null, betrieb: null, mandantId: null, einheit: null, zweifaktor: true });
  tokens.ltA2 = await neu({ bestand: "raum-a", name: "LT A2", rolle: "leitung", person: "lt", betrieb: 1, mandantId: "m-a2", einheit: null });
  tokens.ltB = await neu({ bestand: "raum-b", name: "LT B", rolle: "leitung", person: "lt", betrieb: 0, mandantId: "m-b1", einheit: null });
}, 60_000);

afterEach(async () => {
  auswertungSchalterSetzen(null);
  vi.unstubAllGlobals();
  await kiStoreLeeren();
  const store = getStore({ name: "centric", consistency: "strong" });
  await B.bestandSchreiben(store, "raum-a", { version: 9, mandanten: [mA1, mA2] }, { durch: "Wave32Reset" });
  await B.bestandSchreiben(store, "raum-b", { version: 9, mandanten: [mB] }, { durch: "Wave32Reset" });
  schalterSetzen();
});

afterAll(async () => {
  for (const k of ENV_KEYS) {
    if (origEnv[k] === undefined) delete process.env[k];
    else process.env[k] = origEnv[k];
  }
  if (wurzel) await rm(wurzel, { recursive: true, force: true });
});

describe("W02a 54-F12 · GET /api/leitstand-hinweise — Auth, Rollen, Herkunft", () => {
  it("ohne oder mit ungültiger Sitzung → 401", async () => {
    schalterSetzen();
    expect((await getApi("/api/leitstand-hinweise?funktion=F12")).status).toBe(401);
    expect((await getApi("/api/leitstand-hinweise?funktion=F12", "ungueltiges-token-xyz")).status).toBe(401);
  });

  it("unbefugte Rollen (MA, BR, SV, Demo, Betreiber) → 403; Planer auf F4 → 403; fremde Herkunft → 403", async () => {
    schalterSetzen();
    const { einheit: einheitF4 } = await speichereErgebnis({
      bestand: "raum-a", betrieb: 0, mandant: mA1, tag: TAG_NEU, funktion: "F4",
      antwort: { text: "Wochenuebersicht ohne besondere Hinweise." },
    });
    for (const [rolle, tok] of [
      ["mitarbeiter", tokens.maA1],
      ["betriebsrat", tokens.brA1],
      ["subplaner", tokens.svA1],
      ["demo", tokens.dltA1],
      ["betreiber", tokens.bt],
    ]) {
      expect((await getApi("/api/leitstand-hinweise?funktion=F12", tok)).status, rolle).toBe(403);
    }
    const supTok = (await sitzungAnlegen({ bestand: "raum-a", name: "Support", rolle: "leitung", person: "lt", betrieb: 0, mandantId: "m-a1", einheit: null, support: true }, 3600_000)).token;
    expect((await getApi("/api/leitstand-hinweise?funktion=F12", supTok)).status, "support").toBe(403);
    const supDirekt = await nachtlaufErgebnisAusgeben({
      store: getStore({ name: "centric", consistency: "strong" }),
      kiStore: getStore({ name: "centric-ki-lauf", consistency: "strong" }),
      sitzung: { bestand: "raum-a", name: "Support", rolle: "leitung", person: "lt", betrieb: 0, mandantId: "m-a1", support: true },
      query: new URLSearchParams({ funktion: "F12" }),
      jetzt: new Date(),
      env: process.env,
    });
    expect(supDirekt.status).toBe(403);
    expect((await getApi("/api/leitstand-hinweise?funktion=F4", tokens.plA1)).status).toBe(403);
    expect((await getApi(`/api/leitstand-hinweise?einheit=${einheitF4}`, tokens.plA1)).status).toBe(403);
    // CSRF-Vertrag wie in schutz.mjs: GET ohne Token mit fremder Herkunft bleibt 401; POST mit fremder Herkunft → 403
    expect((await getApi("/api/leitstand-hinweise?funktion=F12", null, { origin: "https://fremd.example" })).status).toBe(401);
    const postFremd = await datenHandler(new Request(`${BASIS}/api/leitstand-hinweise`, {
      method: "POST",
      headers: { host: WIRT, origin: "https://fremd.example", "content-type": "application/json", authorization: `Bearer ${tokens.ltA1}` },
      body: JSON.stringify({ art: "abschluss", ym: "2026-12" }),
    }), {});
    expect(postFremd.status).toBe(403);
  });
});

describe("W02a 54-F12 · Fail-closed Gates (ohne Live-Gates zu verändern)", () => {
  it("CENTRIC_LEITSTAND_HINWEISE aus oder verstümmelt → 404", async () => {
    await speichereErgebnis({
      bestand: "raum-a", betrieb: 0, mandant: mA1, tag: TAG_NEU, funktion: "F12",
      antwort: { text: "Offene Punkte wurden geprueft." },
    });
    for (const wert of [undefined, "1", "TRUE", " true"]) {
      schalterSetzen({ CENTRIC_LEITSTAND_HINWEISE: wert });
      expect((await getApi("/api/leitstand-hinweise?funktion=F12", tokens.ltA1)).status, String(wert)).toBe(404);
    }
  });

  it("CENTRIC_KI_MODUS fehlt oder verstümmelt → 404 KI_AUS", async () => {
    await speichereErgebnis({
      bestand: "raum-a", betrieb: 0, mandant: mA1, tag: TAG_NEU, funktion: "F12",
      antwort: { text: "Offene Punkte wurden geprueft." },
    });
    for (const wert of [undefined, "true", "AN", "1", " an"]) {
      schalterSetzen({ CENTRIC_KI_MODUS: wert });
      const r = await getApi("/api/leitstand-hinweise?funktion=F12", tokens.ltA1);
      expect(r.status, String(wert)).toBe(404);
      expect(r.data.code, String(wert)).toBe("KI_AUS");
    }
  });

  it("Betreiber-Notschalter oder fehlende/pausierte Betriebssteuerung → 404; harte Live-Gates bleiben aus", async () => {
    await speichereErgebnis({
      bestand: "raum-a", betrieb: 0, mandant: mA1, tag: TAG_NEU, funktion: "F12",
      antwort: { text: "Offene Punkte wurden geprueft." },
    });
    schalterSetzen({ CENTRIC_KI_NOTSCHALTER: "raum-a/m-a1" });
    const rNot = await getApi("/api/leitstand-hinweise?funktion=F12", tokens.ltA1);
    expect(rNot.status).toBe(404);
    expect(rNot.data.code).toBe("ki-gesperrt");

    const store = getStore({ name: "centric", consistency: "strong" });
    const faelle = [
      ["ohne kiSteuerung", null, "KI_AUS"],
      ["betrieb aus", kiSteuerungAn(["F12"], { betrieb: { an: false, am: AM, vonRolle: "leitung" } }), "KI_AUS"],
      ["F12 aus", kiSteuerungAn(["F11"]), "KI_AUS"],
      ["Frage offen", kiSteuerungAn(["F12"], { betriebsratFrage: undefined }), "KI_AUS"],
      ["BR-Pause", kiSteuerungAn(["F12"], { pause: { aktiv: true, nr: 1, am: AM, vonRolle: "betriebsrat" } }), "KI_PAUSIERT"],
      ["Leitung-Pause", kiSteuerungAn(["F12"], { leitungPause: { aktiv: true, nr: 1, am: AM, vonRolle: "leitung" } }), "KI_PAUSIERT"],
      ["System-Sperre", kiSteuerungAn(["F12"], { systemSperre: { aktiv: true, nr: 1, am: AM, vonRolle: "system" } }), "KI_PAUSIERT"],
    ];
    for (const [label, ki, erwartetCode] of faelle) {
      schalterSetzen();
      await B.bestandSchreiben(store, "raum-a", { version: 9, mandanten: [baueBetrieb("m-a1", ki, "Alpha"), mA2] }, { durch: "Wave32Gate" });
      const r = await getApi("/api/leitstand-hinweise?funktion=F12", tokens.ltA1);
      expect(r.status, label).toBe(404);
      expect(r.data.code, label).toBe(erwartetCode);
      const best = await getApi("/api/bestand", tokens.ltA1);
      expect(best.data.leitstandNachtlauf, `${label} GET /api/bestand`).toBeUndefined();
    }

    // Einzelflags auf GET /api/bestand: F11 nur F11, F4 nur F4 (Leitung), Planer erhält niemals F4.
    schalterSetzen();
    await B.bestandSchreiben(store, "raum-a", { version: 9, mandanten: [baueBetrieb("m-a1", kiSteuerungAn(["F11"]), "Alpha"), mA2] }, { durch: "Wave32F11" });
    const nurF11Lt = await getApi("/api/bestand", tokens.ltA1);
    expect(nurF11Lt.data.leitstandNachtlauf).toBeUndefined();
    expect(nurF11Lt.data.leitstandNachtlaufF11).toBe(true);
    expect(nurF11Lt.data.leitstandNachtlaufF4).toBeUndefined();
    const nurF11Pl = await getApi("/api/bestand", tokens.plA1);
    expect(nurF11Pl.data.leitstandNachtlauf).toBeUndefined();
    expect(nurF11Pl.data.leitstandNachtlaufF11).toBe(true);
    expect(nurF11Pl.data.leitstandNachtlaufF4).toBeUndefined();

    await B.bestandSchreiben(store, "raum-a", { version: 9, mandanten: [baueBetrieb("m-a1", kiSteuerungAn(["F4"]), "Alpha"), mA2] }, { durch: "Wave32F4" });
    const nurF4Lt = await getApi("/api/bestand", tokens.ltA1);
    expect(nurF4Lt.data.leitstandNachtlauf).toBeUndefined();
    expect(nurF4Lt.data.leitstandNachtlaufF11).toBeUndefined();
    expect(nurF4Lt.data.leitstandNachtlaufF4).toBe(true);
    const nurF4Pl = await getApi("/api/bestand", tokens.plA1);
    expect(nurF4Pl.data.leitstandNachtlauf).toBeUndefined();
    expect(nurF4Pl.data.leitstandNachtlaufF11).toBeUndefined();
    expect(nurF4Pl.data.leitstandNachtlaufF4).toBeUndefined();

    // Mit offenem Gate (und weiterhin AUS-stehenden Live-Gates!) meldet GET /api/bestand leitstandNachtlauf: true
    schalterSetzen();
    expect(process.env.CENTRIC_KI_ANBIETER_LIVE).toBeUndefined();
    expect(process.env.CENTRIC_GEMINI_GLOBAL_FREIGABE).toBeUndefined();
    await B.bestandSchreiben(store, "raum-a", { version: 9, mandanten: [mA1, mA2] }, { durch: "Wave32Restore" });
    const bestAn = await getApi("/api/bestand", tokens.ltA1);
    expect(bestAn.data.leitstandNachtlauf).toBe(true);
    expect(bestAn.data.leitstandNachtlaufF11).toBe(true);
    expect(bestAn.data.leitstandNachtlaufF4).toBe(true);
    const bestPl = await getApi("/api/bestand", tokens.plA1);
    expect(bestPl.data.leitstandNachtlauf).toBe(true);
    expect(bestPl.data.leitstandNachtlaufF11).toBe(true);
    expect(bestPl.data.leitstandNachtlaufF4).toBeUndefined();
    expect((await getApi("/api/bestand", tokens.maA1)).data.leitstandNachtlauf).toBeUndefined();
    expect((await getApi("/api/bestand", tokens.maA1)).data.leitstandNachtlaufF11).toBeUndefined();
    expect((await getApi("/api/bestand", tokens.maA1)).data.leitstandNachtlaufF4).toBeUndefined();
    schalterSetzen({ CENTRIC_KI_MODUS: undefined });
    expect((await getApi("/api/bestand", tokens.ltA1)).data.leitstandNachtlauf).toBeUndefined();
    expect((await getApi("/api/bestand", tokens.ltA1)).data.leitstandNachtlaufF11).toBeUndefined();
    expect((await getApi("/api/bestand", tokens.ltA1)).data.leitstandNachtlaufF4).toBeUndefined();
  });
});

describe("W02a 54-F12 · Mandantenisolation, gültiges Ergebnis, Leer-/Fehlerzustände", () => {
  it("gültiges F12-Ergebnis für Leitung & Planung; neuester Tag gewinnt; ?tag und ?einheit greifen exakt", async () => {
    schalterSetzen();
    const alt = await speichereErgebnis({
      bestand: "raum-a", betrieb: 0, mandant: mA1, tag: TAG_ALT, funktion: "F12",
      antwort: { text: "Entwurf vom aelteren Abschlusslauf." },
    });
    const neu = await speichereErgebnis({
      bestand: "raum-a", betrieb: 0, mandant: mA1, tag: TAG_NEU, funktion: "F12",
      antwort: { text: "Zwei offene Punkte fuer den Monatsabschluss. Zuschlagszuordnung nicht bewertet." },
    });

    for (const tok of [tokens.ltA1, tokens.plA1]) {
      const r = await getApi("/api/leitstand-hinweise?funktion=F12", tok);
      expect(r.status).toBe(200);
      expect(r.headers.get("cache-control")).toBe("no-store");
      expect(r.headers.get("x-content-type-options")).toBe("nosniff");
      expect(r.data).toMatchObject({
        ok: true,
        funktion: "F12",
        tag: TAG_NEU,
        ergebnis: {
          einheit: neu.einheit,
          tag: TAG_NEU,
          funktion: "F12",
          antwort: { text: "Zwei offene Punkte fuer den Monatsabschluss. Zuschlagszuordnung nicht bewertet." },
          kennzeichnung: { kiGestuetzt: true, entwurf: true, veroeffentlicht: false, geprueft: true },
        },
      });
      // Keine internen Felder oder PII/Secrets
      expect(r.data.ergebnis.betriebKey).toBeUndefined();
      expect(r.text).not.toMatch(/raum-a|m-a1|AlphaLeit|mira@example\.invalid|CENTRIC_/);
    }

    const rAlt = await getApi(`/api/leitstand-hinweise?funktion=F12&tag=${TAG_ALT}`, tokens.ltA1);
    expect(rAlt.status).toBe(200);
    expect(rAlt.data.ergebnis.einheit).toBe(alt.einheit);

    const rEinheit = await getApi(`/api/leitstand-hinweise?einheit=${alt.einheit}`, tokens.ltA1);
    expect(rEinheit.status).toBe(200);
    expect(rEinheit.data.ergebnis.einheit).toBe(alt.einheit);
  });

  it("Mandantenisolation: anderer Betrieb (selber Raum) & anderer Raum sehen weder Liste noch fremde Einheit", async () => {
    schalterSetzen();
    const { einheit: einheitA1 } = await speichereErgebnis({
      bestand: "raum-a", betrieb: 0, mandant: mA1, tag: TAG_NEU, funktion: "F12",
      antwort: { text: "Nur fuer den ersten Betrieb bestimmt." },
    });

    for (const [label, tok] of [["raum-a/betrieb-1", tokens.ltA2], ["raum-b/betrieb-0", tokens.ltB]]) {
      const liste = await getApi("/api/leitstand-hinweise?funktion=F12", tok);
      expect(liste.status, label).toBe(200);
      expect(liste.data.ergebnis, label).toBeNull();
      expect(liste.text, label).not.toContain("Nur fuer den ersten Betrieb bestimmt.");

      const direkt = await getApi(`/api/leitstand-hinweise?einheit=${einheitA1}`, tok);
      expect(direkt.status, label).toBe(404);
      expect(direkt.data.code, label).toBe("nicht-gefunden");
    }
  });

  it("unerlaubte, doppelte oder inkonsistente Query-Parameter → 422", async () => {
    schalterSetzen();
    const keyA1 = nachtlaufBetriebKey("raum-a", 0);
    const einheitF12 = `n${TAG_NEU}-F12-${keyA1}`;
    for (const q of [
      "funktion=F12&bestand=raum-b",
      "funktion=F12&betrieb=1",
      "funktion=F12&mandantId=m-b1",
      "funktion=F12&betriebKey=" + keyA1,
      "funktion=F12&funktion=F4",
      "funktion=F99",
      "funktion=F12&tag=2026-02-30",
      "einheit=ungueltig",
      `einheit=${einheitF12}&funktion=F11`,
      `einheit=${einheitF12}&tag=${TAG_ALT}`,
    ]) {
      const r = await getApi(`/api/leitstand-hinweise?${q}`, tokens.ltA1);
      expect(r.status, q).toBe(422);
    }
  });

  it("fehlendes Ergebnis, abgelaufen, beschädigt & falsche Kennzeichnung ehrlich abgewiesen; Speicherfehler → 503", async () => {
    schalterSetzen();
    const leer = await getApi("/api/leitstand-hinweise?funktion=F12", tokens.ltA1);
    expect(leer.status).toBe(200);
    expect(leer.data).toEqual({
      ok: true,
      funktion: "F12",
      ergebnis: null,
      hinweis: "Kein gespeicherter KI-Entwurf vorhanden.",
    });

    const fehlendeEinheit = `n${TAG_NEU}-F12-${nachtlaufBetriebKey("raum-a", 0)}`;
    expect((await getApi(`/api/leitstand-hinweise?einheit=${fehlendeEinheit}`, tokens.ltA1)).status).toBe(404);

    // Abgelaufen
    const abgelaufenEinheit = await speichereRoh("raum-a", 0, TAG_ALT, "F12", { ablauf: Date.now() - 1000 });
    expect((await getApi("/api/leitstand-hinweise?funktion=F12", tokens.ltA1)).data.ergebnis).toBeNull();
    expect((await getApi(`/api/leitstand-hinweise?einheit=${abgelaufenEinheit}`, tokens.ltA1)).status).toBe(404);

    // Ungültige Kennzeichnung (veroeffentlicht: true)
    await kiStoreLeeren();
    const schlechtKz = await speichereRoh("raum-a", 0, TAG_NEU, "F12", {
      kennzeichnung: { kiGestuetzt: true, entwurf: true, veroeffentlicht: true, geprueft: true },
    });
    expect((await getApi("/api/leitstand-hinweise?funktion=F12", tokens.ltA1)).data.ergebnis).toBeNull();
    expect((await getApi(`/api/leitstand-hinweise?einheit=${schlechtKz}`, tokens.ltA1)).status).toBe(404);

    // Speicherfehler → 503 ohne Interna
    const kaputtStore = {
      get: async () => { throw new Error("DISK_SECRET_PATH=/var/lib/intern"); },
      list: async () => { throw new Error("DISK_SECRET_PATH=/var/lib/intern"); },
    };
    const r503 = await nachtlaufErgebnisAusgeben({
      store: getStore({ name: "centric", consistency: "strong" }),
      kiStore: kaputtStore,
      sitzung: { bestand: "raum-a", betrieb: 0, rolle: "leitung" },
      query: new URLSearchParams("funktion=F12"),
      jetzt: new Date(),
      env: { CENTRIC_KI_MODUS: "an" },
    });
    expect(r503.status).toBe(503);
    expect(JSON.stringify(r503.daten)).not.toContain("DISK_SECRET_PATH");
  });

  it("Tiefenprüfung beim Lesen blockiert nachträglich eingeschleuste PII und Secrets", async () => {
    schalterSetzen();
    const boeseTexte = [
      "Bitte bei Elfriede AlphaLeit nachfragen.",
      "Rueckfrage an mira@example.invalid senden.",
      "Interne Kennung raum-a pruefen.",
      "Schluessel AIzaSyDummyTestKey1234567890abcdef darf nicht erscheinen.",
      "Token sk-abcdefghijklmnop1234 darf nicht erscheinen.",
      "Kopfzeile Bearer sehrgeheimestoken12345 darf nicht erscheinen.",
    ];
    for (const [idx, text] of boeseTexte.entries()) {
      await kiStoreLeeren();
      const einheit = await speichereRoh("raum-a", 0, TAG_NEU, "F12", { antwort: { text } });
      const liste = await getApi("/api/leitstand-hinweise?funktion=F12", tokens.ltA1);
      expect(liste.status, `fall-${idx}`).toBe(200);
      expect(liste.data.ergebnis, `fall-${idx}`).toBeNull();
      expect(liste.text, `fall-${idx}`).not.toContain(text);
      expect((await getApi(`/api/leitstand-hinweise?einheit=${einheit}`, tokens.ltA1)).status, `einheit-${idx}`).toBe(404);
    }

    // Auch direkter Aufruf von ablage.speichern weist alle Geheimnismuster fail-closed ab
    const geheimBeispiele = [
      ["AIza", "SyDummyTestKey1234567890abcdef"].join(""),
      ["sk-proj", "-", "DummyKey1234567890abcdef"].join(""),
      ["sk-ant", "-", "DummyKey1234567890abcdef"].join(""),
      ["ghp", "_", "DummyToken1234567890abcdef"].join(""),
      ["github_pat", "_", "DummyToken1234567890abcdef"].join(""),
      ["AK", "IA", "0123456789ABCDEF"].join(""),
      ["Bearer", " ", "abc123def456ghi+/="].join(""),
      ["-----BEGIN ", "PRIVATE KEY-----\nMIIFAKE\n-----END ", "PRIVATE KEY-----"].join(""),
    ];
    for (const muster of geheimBeispiele) {
      await expect(speichereErgebnis({
        bestand: "raum-a",
        betrieb: 0,
        mandant: mA1,
        tag: TAG_NEU,
        funktion: "F12",
        antwort: { text: `Wert ${muster} darf nicht gespeichert werden.` },
      })).rejects.toThrow("Leck-Prüfung");
    }

    // Auch direkter Aufruf von nachtlaufErgebnisLesen ohne Sperrliste schlägt fail-closed fehl
    const rOhne = await nachtlaufErgebnisLesen({
      store: getStore({ name: "centric-ki-lauf", consistency: "strong" }),
      bestand: "raum-a",
      betrieb: 0,
      funktion: "F12",
      sperrliste: null,
    });
    expect(rOhne).toEqual({ ok: false, grund: "eingabe" });
  });
});

describe("W02a 54-F12 · Crystal-1.5-UI & Client-Helper", () => {
  const sitz = (rolle = "leitung") => ({ person: { id: "lt", rolle }, mandant: mA1 });

  it("Flag aus: Abschnitt verborgen; Flag an: nur Leitung & Planung; gültig/escaped/ungültig/leer/Fehler", () => {
    auswertungSchalterSetzen({ leitstandHinweise: true });
    expect(auswertungAn("leitstandNachtlauf")).toBe(false);
    expect(renderToStaticMarkup(h(LeitstandHinweise, { sitz: sitz("leitung") }))).not.toContain("data-leitstand-nachtlauf");

    auswertungSchalterSetzen({ leitstandHinweise: true, leitstandNachtlauf: true });
    for (const r of ["subplaner", "mitarbeiter", "betriebsrat"]) {
      expect(renderToStaticMarkup(h(LeitstandHinweise, { sitz: sitz(r) })), r).toBe("");
    }
    const bereitHtml = renderToStaticMarkup(h(LeitstandHinweise, { sitz: sitz("planer") }));
    expect(bereitHtml).toContain("data-leitstand-nachtlauf");
    expect(bereitHtml).toContain("KI-Entwurf laden");

    const okHtml = renderToStaticMarkup(h(LeitstandHinweise, {
      sitz: sitz("leitung"),
      nachtlaufStart: {
        status: "geladen",
        ergebnis: {
          tag: TAG_NEU,
          funktion: "F12",
          antwort: { text: "<script>alert(1)</script> Abschlusspruefung." },
          kennzeichnung: { kiGestuetzt: true, entwurf: true, veroeffentlicht: false, geprueft: false },
        },
      },
    }));
    expect(okHtml).toContain("KI-Entwurf · nicht veröffentlicht");
    expect(okHtml).toContain("ungeprüft");
    expect(okHtml).toContain("&lt;script&gt;alert(1)&lt;/script&gt; Abschlusspruefung.");
    expect(okHtml).not.toContain("<script>");

    const badKzHtml = renderToStaticMarkup(h(LeitstandHinweise, {
      sitz: sitz("leitung"),
      nachtlaufStart: {
        status: "geladen",
        ergebnis: {
          tag: TAG_NEU,
          funktion: "F12",
          antwort: { text: "DarfNichtErscheinen" },
          kennzeichnung: { kiGestuetzt: true, entwurf: true, veroeffentlicht: true, geprueft: true },
        },
      },
    }));
    expect(badKzHtml).not.toContain("DarfNichtErscheinen");
    expect(badKzHtml).toContain("kein gespeicherter KI-Entwurf");

    const leerHtml = renderToStaticMarkup(h(LeitstandHinweise, {
      sitz: sitz("leitung"),
      nachtlaufStart: { status: "geladen", ergebnis: null },
    }));
    expect(leerHtml).toContain("Für diesen Betrieb liegt derzeit kein gespeicherter KI-Entwurf vor.");

    const fehlerHtml = renderToStaticMarkup(h(LeitstandHinweise, {
      sitz: sitz("leitung"),
      nachtlaufStart: { status: "fehler", fehler: "Der gespeicherte KI-Entwurf ist derzeit nicht verfügbar." },
    }));
    expect(fehlerHtml).toContain("Der gespeicherte KI-Entwurf ist derzeit nicht verfügbar.");

    auswertungSchalterSetzen({ leitstandHinweise: true, leitstandNachtlauf: true, leitstandNachtlaufF11: true, leitstandNachtlaufF4: true });
    const ltAlleHtml = renderToStaticMarkup(h(LeitstandHinweise, { sitz: sitz("leitung") }));
    expect(ltAlleHtml).toContain('data-nachtlauf-funktion="F12"');
    expect(ltAlleHtml).toContain('data-nachtlauf-funktion="F11"');
    expect(ltAlleHtml).toContain('data-nachtlauf-funktion="F4"');
    expect(ltAlleHtml).toContain("F12-Entwurf laden");
    expect(ltAlleHtml).not.toContain('aria-pressed="true"');
    const plAlleHtml = renderToStaticMarkup(h(LeitstandHinweise, { sitz: sitz("planer") }));
    expect(plAlleHtml).toContain('data-nachtlauf-funktion="F12"');
    expect(plAlleHtml).toContain('data-nachtlauf-funktion="F11"');
    expect(plAlleHtml).not.toContain('data-nachtlauf-funktion="F4"');
    // Planer darf fremdes F4-nachtlaufStart auch bei gesetztem Flag nicht anzeigen
    const plF4StartHtml = renderToStaticMarkup(h(LeitstandHinweise, {
      sitz: sitz("planer"),
      nachtlaufStart: {
        status: "geladen",
        ergebnis: {
          tag: TAG_NEU,
          funktion: "F4",
          antwort: { text: "NurFuerLeitung" },
          kennzeichnung: { kiGestuetzt: true, entwurf: true, veroeffentlicht: false, geprueft: true },
        },
      },
    }));
    expect(plF4StartHtml).not.toContain("NurFuerLeitung");
    expect(plF4StartHtml).toContain("kein gespeicherter KI-Entwurf");
    auswertungSchalterSetzen({ leitstandHinweise: true, leitstandNachtlaufF11: true });
    const nurF11Html = renderToStaticMarkup(h(LeitstandHinweise, { sitz: sitz("planer") }));
    expect(nurF11Html).toContain("F11 · Frühwarnungen");
    expect(nurF11Html).toContain('data-nachtlauf-funktion="F11"');
    expect(nurF11Html).not.toContain('data-nachtlauf-funktion="F12"');
  });

  it("Klick auf F11- und F4-Knopf ruft api.leitstandNachtlauf mit der jeweiligen Funktion auf", async () => {
    const slots = [];
    let idx = 0;
    vi.resetModules();
    vi.doMock("react", async (original) => {
      const R = /** @type {any} */ (await original());
      return {
        ...R,
        useState: (init) => {
          const i = idx++;
          if (!(i in slots)) slots[i] = typeof init === "function" ? init() : init;
          return [slots[i], (v) => { slots[i] = typeof v === "function" ? v(slots[i]) : v; }];
        },
        useRef: (init) => {
          const i = idx++;
          if (!(i in slots)) slots[i] = { current: init };
          return slots[i];
        },
        useEffect: () => {},
      };
    });
    const erweitere = (n) => {
      if (!n || typeof n !== "object") return n;
      if (Array.isArray(n)) return n.map(erweitere);
      if (typeof n.type === "function" && !["Btn", "Pill", "Card", "Field", "Inp"].includes(n.type.name)) {
        return erweitere(n.type(n.props));
      }
      if (n.props && n.props.children !== undefined) {
        return { ...n, props: { ...n.props, children: erweitere(n.props.children) } };
      }
      return n;
    };
    const findeElement = (n, test, aus = []) => {
      if (!n || typeof n !== "object") return aus;
      if (Array.isArray(n)) { n.forEach((x) => findeElement(x, test, aus)); return aus; }
      if (n.props) {
        if (test(n)) aus.push(n);
        findeElement(n.props.children, test, aus);
      }
      return aus;
    };
    try {
      const { LeitstandHinweise: LH } = await import("../src/komponenten/leitstand-hinweise.jsx");
      const { auswertungSchalterSetzen: setSchalter } = await import("../src/lib/auswertung-schalter.js");
      setSchalter({ leitstandHinweise: true, leitstandNachtlauf: true, leitstandNachtlaufF11: true, leitstandNachtlaufF4: true });
      const api = {
        leitstandHinweise: vi.fn(),
        leitstandNachtlauf: vi.fn(async ({ funktion }) => ({
          ok: true,
          ergebnis: {
            tag: TAG_NEU,
            funktion,
            antwort: { text: `Entwurf ${funktion}` },
            kennzeichnung: { kiGestuetzt: true, entwurf: true, veroeffentlicht: false, geprueft: true },
          },
        })),
      };
      const rendere = () => { idx = 0; return erweitere(LH({ sitz: sitz("leitung"), api })); };
      let baum = rendere();
      const btnF11 = findeElement(baum, (n) => n.props && n.props["data-nachtlauf-funktion"] === "F11")[0];
      expect(btnF11).toBeTruthy();
      expect(btnF11.props["aria-pressed"]).toBe(false);
      await btnF11.props.onClick();
      expect(api.leitstandNachtlauf).toHaveBeenLastCalledWith({ funktion: "F11" });

      baum = rendere();
      const btnF4 = findeElement(baum, (n) => n.props && n.props["data-nachtlauf-funktion"] === "F4")[0];
      expect(btnF4).toBeTruthy();
      await btnF4.props.onClick();
      expect(api.leitstandNachtlauf).toHaveBeenLastCalledWith({ funktion: "F4" });
      baum = rendere();
      const btnF4Nach = findeElement(baum, (n) => n.props && n.props["data-nachtlauf-funktion"] === "F4")[0];
      expect(btnF4Nach.props["aria-pressed"]).toBe(true);
      const box = findeElement(baum, (n) => n.props && n.props["data-nachtlauf-entwurf"] === "vorhanden")[0];
      expect(box).toBeTruthy();
    } finally {
      vi.doUnmock("react");
      vi.resetModules();
    }
  });

  it("Client-Helper ruft GET /api/leitstand-hinweise mit no-store auf und reicht Status/Code durch", async () => {
    const aufrufe = [];
    vi.stubGlobal("fetch", async (url, init) => {
      aufrufe.push([url, init]);
      return { ok: false, status: 404, json: async () => ({ code: "KI_AUS", fehler: "KI_AUS" }) };
    });
    await expect(leitstandNachtlauf({ funktion: "F12", tag: TAG_NEU })).rejects.toMatchObject({ status: 404, code: "KI_AUS" });
    expect(aufrufe[0][0]).toBe(`/api/leitstand-hinweise?funktion=F12&tag=${TAG_NEU}`);
    expect(aufrufe[0][1].cache).toBe("no-store");
    expect(aufrufe[0][1].method).toBeUndefined();
  });

  it("Crystal-1.5-Hygiene: 0 Farb-Literale im CSS, ausschließlich --v4-* Tokens, 0 Inline-Stile im JSX", () => {
    const css = readFileSync(path.join(WURZEL, "src/crystal15/leitstand-nachtlauf.css"), "utf8");
    expect(css).toContain("--v4-");
    expect(css).toContain("var(--v4-r-mittel)");
    expect(css).not.toContain("--v4-r-sm");
    expect(css).not.toMatch(/#[0-9a-f]{3,8}\b|rgba?\(|hsla?\(/i);
    const jsx = readFileSync(path.join(WURZEL, "src/komponenten/leitstand-hinweise.jsx"), "utf8");
    expect(jsx).not.toMatch(/style\s*=\s*\{/);
  });

  it("W19-02: Demo-/Support-/Sicherung-Sperren, fehlendes funktion fail-closed, PersVG/MAV-Transparenz und Null-Sicherheit", () => {
    auswertungSchalterSetzen({ leitstandHinweise: true, leitstandNachtlauf: true, leitstandNachtlaufF11: true, leitstandNachtlaufF4: true });
    try {
      for (const flag of ["demo", "nurSicherung", "intelligence", "platzhalter", "support"]) {
        expect(renderToStaticMarkup(h(LeitstandHinweise, { sitz: { ...sitz("leitung"), [flag]: true } })), flag).toBe("");
      }
      // Fehlendes `funktion` im Nachtlauf-Ergebnis muss fail-closed abgewiesen werden (kein F4-Bypass für Planer).
      const ohneFn = renderToStaticMarkup(h(LeitstandHinweise, {
        sitz: sitz("planer"),
        nachtlaufStart: {
          status: "geladen",
          ergebnis: {
            tag: TAG_NEU,
            antwort: { text: "DarfOhneFunktionNichtErscheinen" },
            kennzeichnung: { kiGestuetzt: true, entwurf: true, veroeffentlicht: false, geprueft: true },
          },
        },
      }));
      expect(ohneFn).not.toContain("DarfOhneFunktionNichtErscheinen");
      expect(ohneFn).toContain("kein gespeicherter KI-Entwurf");

      // PersVG/MAV-Hinweis vorhanden, keine Rollen-Leak-Begriffe für Planer
      const planerHtml = renderToStaticMarkup(h(LeitstandHinweise, { sitz: sitz("planer") }));
      expect(planerHtml).toContain("§ 87 Abs. 1 Nr. 6 BetrVG");
      expect(planerHtml).toContain("PersVG/MAV");
      expect(planerHtml).not.toContain("Wochenbriefing");

      // Robustheit bei ok:false, null-Punkten, ungültigem Datum und Prototyp-Schlüssel in nichtBewertet
      expect(renderToStaticMarkup(h(LeitstandHinweise, {
        sitz: sitz("leitung"),
        start: { art: "fruehwarnungen", ok: false, ereignisse: [] },
      }))).toContain("Die Hinweise sind gerade nicht verfügbar.");
      const robustHtml = renderToStaticMarkup(h(LeitstandHinweise, {
        sitz: sitz("leitung"),
        start: {
          art: "fruehwarnungen",
          von: "kaputt",
          bis: "2026-12-31",
          ereignisse: [null, { satz: "Hinweis ohne ID" }],
          nichtBewertet: ["toString", "ueberstundengrenze"],
        },
      }));
      expect(robustHtml).toContain("Hinweis ohne ID");
      expect(robustHtml).toContain("Überstundengrenze");
      expect(robustHtml).not.toContain("function toString()");

      // W21-01: personVorhanden-Parität zu einsatz-auswertung.jsx
      expect(renderToStaticMarkup(h(LeitstandHinweise, { sitz: { person: { rolle: "leitung" } } }))).toBe("");
      expect(renderToStaticMarkup(h(LeitstandHinweise, { sitz: { person: { id: "   ", rolle: "leitung" } } }))).toBe("");
      expect(renderToStaticMarkup(h(LeitstandHinweise, { sitz: { person: { id: Number.NaN, rolle: "leitung" } } }))).toBe("");
      expect(renderToStaticMarkup(h(LeitstandHinweise, { sitz: { person: { id: 7, rolle: "leitung" } } }))).toContain("data-leitstand-hinweise");
    } finally {
      auswertungSchalterSetzen({});
    }
  });
});
