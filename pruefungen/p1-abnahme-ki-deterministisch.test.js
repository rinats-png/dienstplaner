// zeit-ok: Echte server.mjs-Prozesse (NODE_ENV=production) mit realer Uhr (Server-Start-Polling, HTTP-Sitzungen, Tarif-/Stichtagsprüfung)
/* ==========================================================================
   W-OP-74 — Echtserver- & UI-Integrationsabnahme für 6 deterministische
   Intelligence-Funktionen (Zero-Mock, kein LLM, keine Secrets/Kundendaten):
     1. 54-F3   Ausfall-Vorschlag (GET /api/ausfallvorschlag/status, POST /api/ausfallvorschlag + AusfallVorschlag.jsx)
     2. 54-F8   Schichtmodell-Analyse (POST /api/schichtmodell-analyse + Modellvergleich.jsx)
     3. 54-F12  Abschluss-Assistent (abschlussPruefliste + POST /api/leitstand-hinweise + LeitstandHinweise)
     4. 54-F16  Regel-Übersetzer (POST /api/regel-uebersetzen + RegelSatz)
     5. 54-F17  Regel-Konflikte (POST /api/regel-konflikte + RegelKonflikte)
     6. 55-F7A  Altplan-Vorschau (POST /api/altplan-vorschau + altplan-maskierung.mjs + AltplanVorschau + harte Sperren)

   Startet 3 isolierte `node server.mjs`-Prozesse mit `NODE_ENV=production`
   gegen Wegwerf-Ablagen und synthetische Schlüssel.
   ========================================================================== */
import { describe, it, expect, beforeAll, afterAll, afterEach, vi } from "vitest";
import { spawn } from "node:child_process";
import { randomBytes } from "node:crypto";
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import net from "node:net";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const RT = vi.hoisted(() => ({ aktiv: false, i: 0, slots: [], wartend: [], aufraeumen: [] }));
vi.mock("react", async (original) => {
  const R = /** @type {any} */ (await original());
  const slot = (neu) => {
    const i = RT.i++;
    if (!(i in RT.slots)) RT.slots[i] = neu();
    return RT.slots[i];
  };
  return {
    ...R,
    useState: (init) => {
      if (!RT.aktiv) return R.useState(init);
      const s = slot(() => ({ w: typeof init === "function" ? init() : init }));
      return [s.w, (x) => { s.w = typeof x === "function" ? x(s.w) : x; }];
    },
    useRef: (init) => {
      if (!RT.aktiv) return R.useRef(init);
      return slot(() => ({ current: init }));
    },
    useMemo: (fn, deps) => {
      if (!RT.aktiv) return R.useMemo(fn, deps);
      const s = slot(() => ({ deps: undefined, w: undefined }));
      const gleich = Array.isArray(deps) && Array.isArray(s.deps)
        && deps.length === s.deps.length && deps.every((d, k) => Object.is(d, s.deps[k]));
      if (!gleich) { s.w = fn(); s.deps = deps; }
      return s.w;
    },
    useEffect: (fn, deps) => {
      if (!RT.aktiv) return R.useEffect(fn, deps);
      const s = slot(() => ({ deps: undefined, neu: true }));
      const gleich = Array.isArray(deps) && Array.isArray(s.deps)
        && deps.length === s.deps.length && deps.every((d, k) => Object.is(d, s.deps[k]));
      if (s.neu || !gleich) { s.neu = false; s.deps = deps; RT.wartend.push(fn); }
    },
  };
});

import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { zufallscode } from "../werkzeug/qa-abnahme/seed-qa.mjs";
import { VERSION as BESTAND_VERSION } from "../server/lib/leerbetrieb.mjs";
import { betriebstag } from "../server/lib/betriebszeit.mjs";
import { addDays } from "../src/regelwerk.js";
import { PREISVERSION_2027 } from "../server/lib/preise.mjs";
import { abschlussPruefliste } from "../server/lib/leitstand-hinweise.mjs";
import { HINWEIS_SCHICHTMODELL, F8_ROLLEN } from "../server/lib/schichtmodell-analyse.mjs";
import { FREISCHALTUNG_GESPERRT } from "../server/lib/intelligence/positivliste.mjs";
import { KI_GESPERRT } from "../server/lib/ki-steuerung.mjs";
import { KI_PORT_AUS, kiVorschlagEinholen } from "../server/lib/import/ki-schnittstelle.mjs";
import { faktenpaketBilden } from "../server/lib/intelligence/faktenpaket.mjs";
import { altplanTabelleMaskieren } from "../server/lib/intelligence/funktionen/altplan-maskierung.mjs";
import { sperrlisteBilden } from "../server/lib/intelligence/leckpruefung.mjs";
import { AusfallVorschlag, AUSFALL_TEXTE, WEG_TEXTE } from "../src/ansichten/intelligence/AusfallVorschlag.jsx";
import { Modellvergleich } from "../src/ansichten/automatisierung/Modellvergleich.jsx";
import { RegelSatz, RegelKonflikte } from "../src/komponenten/vorgaben-hilfen.jsx";
import { LeitstandHinweise } from "../src/komponenten/leitstand-hinweise.jsx";
import { AltplanVorschau } from "../src/komponenten/altplan-vorschau.jsx";
import { auswertungSchalterSetzen } from "../src/lib/auswertung-schalter.js";
import { deepFreeze } from "../server/lib/intelligence/felder.mjs";
import { VERSIONEN, schluesselbundTest } from "./intelligence-gateway-fixture.mjs";

const WURZEL = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const RAUM_A = "qa-wop74-a";
const MANDANT_A = "m-wop74-a";
const MANDANT_B = "m-wop74-b";
const STICHTAG = betriebstag(new Date());
const AM = `${STICHTAG}T06:00:00.000Z`;
const MONAT_VORM = addDays(`${STICHTAG.slice(0, 7)}-01`, -1).slice(0, 7);

function naechsterMittwochAb(iso) {
  let d = iso;
  while (new Date(`${d}T00:00:00Z`).getUTCDay() !== 3) d = addDays(d, 1);
  return d;
}

const D_DIR = addDays(STICHTAG, 5);
const D_BER = addDays(STICHTAG, 12);
const D_STO = addDays(STICHTAG, 19);
const D_TEI = addDays(STICHTAG, 26);
const D_VER = addDays(STICHTAG, 33);
const D_MEH = naechsterMittwochAb(addDays(STICHTAG, 38));
const D_UNL = addDays(D_MEH, 10);
const D_ALT_1 = addDays(STICHTAG, 3);
const D_ALT_2 = addDays(STICHTAG, 4);
const D_ALT_3 = addDays(STICHTAG, 6);
const D_ALT_4 = addDays(STICHTAG, 7);

const deDatum = (iso) => `${iso.slice(8, 10)}.${iso.slice(5, 7)}.${iso.slice(0, 4)}`;
const warte = (ms) => new Promise((r) => setTimeout(r, ms));

const KI_AN_ALLE_DET = {
  betrieb: { an: true, am: AM },
  betriebsratFrage: { antwort: "nein", am: AM, vonRolle: "leitung" },
  funktionen: {
    F3: { an: true, am: AM },
    F8: { an: true, am: AM },
    F16: { an: true, am: AM },
    F17: { an: true, am: AM },
  },
  planerMehrarbeit: { dienste: 1, am: AM, vonRolle: "leitung" },
};

const INTEL_AKTIV = {
  intelligence: {
    tarif: "assist",
    ab: "2020-01",
    zustimmung: { von: "Synthetische Leitung", datum: "2020-01-01" },
  },
};

function freierPort() {
  return new Promise((resolve, reject) => {
    const srv = net.createServer();
    srv.unref();
    srv.on("error", reject);
    srv.listen(0, "127.0.0.1", () => {
      const addr = srv.address();
      const port = typeof addr === "object" && addr ? addr.port : 0;
      srv.close(() => resolve(port));
    });
  });
}

let xffZaehler = 1;
const naechsteIp = () => {
  const n = xffZaehler++;
  return `10.74.${Math.floor(n / 250) % 250}.${(n % 250) + 1}`;
};

async function api(basis, pfad, { methode = "GET", token = null, body = undefined, origin = basis } = {}) {
  const headers = {
    "x-forwarded-for": naechsteIp(),
    ...(origin !== null ? { origin } : {}),
    ...(body !== undefined ? { "content-type": "application/json" } : {}),
    ...(token ? { authorization: `Bearer ${token}` } : {}),
  };
  const res = await fetch(`${basis}${pfad}`, {
    method: methode,
    headers,
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  /** @type {any} */
  let data = {};
  try { data = JSON.parse(text); } catch { /* leer */ }
  return { status: res.status, ok: res.ok, headers: res.headers, text, data };
}

async function anmelden(basis, code) {
  const r = await api(basis, "/api/anmelden", { methode: "POST", body: { zugangscode: code } });
  if (!r.ok || !r.data.token) throw new Error(`Anmeldung fehlgeschlagen: HTTP ${r.status} ${r.text}`);
  return r.data.token;
}

async function bestandLaden(basis, token, mandantId) {
  const r = await api(basis, "/api/bestand", { token });
  expect(r.status, r.text).toBe(200);
  const mandant = r.data.bestand.mandanten.find((m) => m.id === mandantId);
  expect(mandant).toBeTruthy();
  return { bestand: r.data.bestand, etag: r.data.etag, mandant };
}

async function bestandSpeichern(basis, token, bestand, etag) {
  return api(basis, "/api/bestand", {
    methode: "PUT",
    token,
    body: { bestand, etag, durch: "W-OP-74" },
  });
}

function mitMandant(bestand, mandantId, mutator) {
  const kopie = structuredClone(bestand);
  const idx = kopie.mandanten.findIndex((m) => m.id === mandantId);
  kopie.mandanten[idx] = mutator(kopie.mandanten[idx]);
  return kopie;
}

const person = (id, vorname, nachname, extra = {}) => ({
  id,
  vorname,
  nachname,
  rolle: "mitarbeiter",
  bereich: "e-main",
  status: "aktiv",
  eintritt: "2020-01-01",
  wochenstunden: 38,
  imSchichtdienst: false,
  qualifikationen: [],
  zugehoerigkeit: [{ ab: "2020-01-01", einheitId: "e-main" }],
  ...extra,
});

const basisVorgabe = (id, regelart, parameter, extra = {}) => ({
  id,
  name: id,
  status: "aktiv",
  regelart,
  parameter,
  geltung: { art: "betrieb" },
  staerke: "muss",
  prioritaet: 1,
  grundlage: { art: "hausregel" },
  ...extra,
});

function baueMandantA() {
  const schichtP = (id, vn, nn, extra = {}) => person(id, vn, nn, {
    imSchichtdienst: true,
    bereich: "e-pool",
    zugehoerigkeit: [{ ab: "2020-01-01", einheitId: "e-pool" }],
    ...extra,
  });

  const personen = [
    person("p-lt", "Clara", "Leitung", { rolle: "leitung", bereich: "ALLE" }),
    person("p-pl", "Petra", "Planung", { rolle: "planer", bereich: "ALLE" }),
    person("p-sv", "Sven", "Schichtleitung", { rolle: "subplaner", bereich: "e-main" }),
    person("p-br", "Bernd", "Betriebsrat", { rolle: "betriebsrat", bereich: "ALLE" }),
    person("p-ku", "Klara", "Kundin", { rolle: "kunde", bereich: "ALLE" }),
    // 5 aktive Schichtkräfte in e-main für F8 (>= kleingruppeK) und Altplan (p-ma1).
    person("p-ma1", "Mira", "Testfall", { imSchichtdienst: true, personalnummer: "100001" }),
    person("p-f8a", "Anton", "Schicht", { imSchichtdienst: true, personalnummer: "100002" }),
    person("p-f8b", "Berta", "Schicht", { imSchichtdienst: true, personalnummer: "100003" }),
    person("p-f8c", "Cesar", "Schicht", { imSchichtdienst: true, personalnummer: "100004" }),
    person("p-f8d", "Dora", "Schicht", { imSchichtdienst: true, personalnummer: "100005" }),
    // F3 direkt + ArbZG §5 Near-Miss + RB-5 offener Krankheitsfall
    schichtP("p-dir-aus", "Xaver", "AusfallDir", { qualifikationen: ["q-dir"] }),
    schichtP("p-dir-ok", "Karla", "DirektKand", { qualifikationen: ["q-dir"] }),
    schichtP("p-dir-ruhe", "Kurt", "RuheNahe", { qualifikationen: ["q-dir"] }),
    schichtP("p-dir-krank", "Karin", "KrankRB5", { qualifikationen: ["q-dir"] }),
    // F3 Weg 1: bereitschaft
    schichtP("p-ber-aus", "Bodo", "AusfallBer", { qualifikationen: ["q-ber"] }),
    schichtP("p-ber-kand", "Bea", "RufBereit", { qualifikationen: ["q-ber"] }),
    // F3 Weg 2: standortwechsel
    schichtP("p-sto-aus", "Stefan", "AusfallSto", {
      bereich: "e-main",
      qualifikationen: ["q-sto"],
      zugehoerigkeit: [{ ab: "2020-01-01", einheitId: "e-main" }],
    }),
    schichtP("p-sto-kand", "Sina", "Anderort", {
      bereich: "e-sued",
      springer: false,
      qualifikationen: ["q-sto"],
      zugehoerigkeit: [{ ab: "2020-01-01", einheitId: "e-sued" }],
    }),
    // F3 Weg 3: teilung
    schichtP("p-tei-aus", "Timo", "AusfallTei", { qualifikationen: ["q-tei"] }),
    schichtP("p-tei-a", "Paula", "HaelfteEins", { qualifikationen: ["q-tei"] }),
    schichtP("p-tei-b", "Peter", "HaelfteZwei", { qualifikationen: ["q-tei"] }),
    // F3 Weg 4: verschiebung
    schichtP("p-ver-aus", "Viktor", "AusfallVer", { qualifikationen: ["q-ver"] }),
    schichtP("p-ver-kand", "Vera", "Verschub", { qualifikationen: ["q-ver"] }),
    // F3 Weg 5: mehrarbeit
    schichtP("p-meh-aus", "Marco", "AusfallMeh", { qualifikationen: ["q-meh"] }),
    schichtP("p-meh-kand", "Martin", "MehrArb", {
      qualifikationen: ["q-meh"],
      einschraenkungen: { maxDiensteWoche: 2, maxDiensteWocheBetrieblich: true },
    }),
    // F3 nicht lösbar ohne Regelabweichung (ArbZG §5)
    schichtP("p-unl-aus", "Ulf", "AusfallUnl", { qualifikationen: ["q-unl"] }),
    schichtP("p-unl-kand", "Uta", "KurzruheUnl", { qualifikationen: ["q-unl"] }),
  ];

  const abweichungen = {
    [`p-dir-aus|${D_DIR}`]: "F-DIR",
    [`p-dir-ruhe|${addDays(D_DIR, -1)}`]: "N",
    [`p-ber-aus|${D_BER}`]: "F-BER",
    [`p-ber-kand|${D_BER}`]: "RUF",
    [`p-sto-aus|${D_STO}`]: "F-STO",
    [`p-sto-kand|${addDays(D_STO, -1)}`]: "F-STO",
    [`p-tei-aus|${D_TEI}`]: "T-TEI",
    [`p-tei-a|${addDays(D_TEI, 1)}`]: "N01",
    [`p-tei-b|${addDays(D_TEI, -1)}`]: "S23",
    [`p-ver-aus|${D_VER}`]: "F-VER",
    [`p-ver-kand|${addDays(D_VER, -1)}`]: "S1930",
    [`p-meh-aus|${D_MEH}`]: "F-MEH",
    [`p-meh-kand|${addDays(D_MEH, -2)}`]: "F-MEH",
    [`p-meh-kand|${addDays(D_MEH, -1)}`]: "F-MEH",
    [`p-unl-aus|${D_UNL}`]: "F-UNL",
    [`p-unl-kand|${addDays(D_UNL, -1)}`]: "N",
    [`p-unl-kand|${addDays(D_UNL, 1)}`]: "F",
  };

  // Jedes F3-Szenario auf seinem eigenen Tag isolieren: unbeteiligte Schichtkräfte arbeiten denselben Dienst (kein Direkt-/Tausch-Rauschen).
  const f3Szenarien = [
    [D_DIR, "F-DIR", ["p-dir-aus", "p-dir-ok", "p-dir-ruhe", "p-dir-krank"]],
    [D_BER, "F-BER", ["p-ber-aus", "p-ber-kand"]],
    [D_STO, "F-STO", ["p-sto-aus", "p-sto-kand"]],
    [D_TEI, "T-TEI", ["p-tei-aus", "p-tei-a", "p-tei-b"]],
    [D_VER, "F-VER", ["p-ver-aus", "p-ver-kand"]],
    [D_MEH, "F-MEH", ["p-meh-aus", "p-meh-kand"]],
    [D_UNL, "F-UNL", ["p-unl-aus", "p-unl-kand"]],
  ];
  for (const [tag, schichtId, beteiligte] of f3Szenarien) {
    const aktiv = new Set(beteiligte);
    for (const p of personen) {
      if (p.imSchichtdienst && !aktiv.has(p.id)) abweichungen[`${p.id}|${tag}`] = schichtId;
    }
  }

  return {
    id: MANDANT_A,
    name: "Synthetisches Werk Alpha",
    tarif: "enterprise",
    preisversion: PREISVERSION_2027,
    branche: "pflege",
    bundesland: "HB",
    status: "aktiv",
    aktiv: true,
    anker: addDays(STICHTAG, -7),
    zyklus: { wochen: 1, tage: ["F", "F", "S", "S", "N", "-", "-"] },
    standorte: [
      { id: "st-1", name: "Nord" },
      { id: "st-2", name: "Süd" },
    ],
    einheiten: [
      { id: "e-main", name: "Station Nord", standortId: "st-1", versatz: 0, aktiv: true },
      { id: "e-sued", name: "Station Süd", standortId: "st-2", versatz: 0, aktiv: true, pool: true },
      { id: "e-pool", name: "Springerpool", standortId: "st-1", versatz: 0, aktiv: true, pool: true },
    ],
    qualifikationen: [
      { id: "q-dir", kurz: "QD", name: "Quali Direkt" },
      { id: "q-ber", kurz: "QB", name: "Quali Bereitschaft" },
      { id: "q-sto", kurz: "QS", name: "Quali Standort" },
      { id: "q-tei", kurz: "QT", name: "Quali Teilung" },
      { id: "q-ver", kurz: "QV", name: "Quali Verschub" },
      { id: "q-meh", kurz: "QM", name: "Quali Mehrarbeit" },
      { id: "q-unl", kurz: "QU", name: "Quali Unloesbar" },
    ],
    dienstarten: [
      { id: "F", kurz: "F", name: "Frühdienst", start: "06:00", ende: "14:00", pause: 30, aktiv: true, mindest: { mo_do: 1, fr: 1, sa: 1, so: 1 } },
      { id: "S", kurz: "S", name: "Spätdienst", start: "14:00", ende: "22:00", pause: 30, aktiv: true, mindest: { mo_do: 1, fr: 1, sa: 1, so: 1 } },
      { id: "N", kurz: "N", name: "Nachtdienst", start: "22:00", ende: "06:00", pause: 30, aktiv: true, mindest: { mo_do: 1, fr: 1, sa: 1, so: 1 } },
      { id: "F-DIR", kurz: "FD", name: "Früh Direkt", start: "06:00", ende: "14:00", pause: 30, qualifikationen: ["q-dir"], aktiv: true },
      { id: "F-BER", kurz: "FB", name: "Früh Bereitschaft", start: "06:00", ende: "14:00", pause: 30, qualifikationen: ["q-ber"], aktiv: true },
      { id: "RUF", kurz: "RB", name: "Rufbereitschaft", start: "22:00", ende: "06:00", rufbereitschaft: true, form: "ruf", aktiv: true },
      { id: "F-STO", kurz: "FS", name: "Früh Standort", start: "06:00", ende: "14:00", pause: 30, qualifikationen: ["q-sto"], einheitId: "e-main", aktiv: true },
      { id: "T-TEI", kurz: "TT", name: "Tag Teilung", start: "08:00", ende: "16:00", pause: 45, qualifikationen: ["q-tei"], aktiv: true },
      { id: "N01", kurz: "N1", name: "Frühnacht", start: "01:00", ende: "09:00", pause: 30, aktiv: true },
      { id: "S23", kurz: "S2", name: "Spät23", start: "15:00", ende: "23:00", pause: 30, aktiv: true },
      { id: "F-VER", kurz: "FV", name: "Früh Verschub", start: "06:00", ende: "14:00", pause: 30, qualifikationen: ["q-ver"], aktiv: true },
      { id: "S1930", kurz: "S9", name: "Spät1930", start: "12:00", ende: "19:30", pause: 30, aktiv: true },
      { id: "F-MEH", kurz: "FM", name: "Früh Mehrarbeit", start: "06:00", ende: "14:00", pause: 30, qualifikationen: ["q-meh"], aktiv: true },
      { id: "F-UNL", kurz: "FU", name: "Früh Unloesbar", start: "06:00", ende: "14:00", pause: 30, qualifikationen: ["q-unl"], aktiv: true },
    ],
    personen,
    vorgaben: [
      basisVorgabe("z-min-n", "zaehlregel", { ereignis: "N", fenster: { art: "kalendermonat" }, richtung: "mindestens", grenze: 10 }),
      basisVorgabe("z-max-n", "zaehlregel", { ereignis: "N", fenster: { art: "kalendermonat" }, richtung: "hoechstens", grenze: 4 }),
      basisVorgabe("v-sued-max1", "musterregel", { art: "hoechstensFolge", klassen: ["F-STO"], max: 1, danachFrei: 0 }, {
        geltung: { art: "einheit", einheiten: ["e-sued"] },
      }),
    ],
    abweichungen,
    abwesenheiten: [],
    krankmeldungen: [
      { id: "km-rb5-1", personId: "p-dir-krank", von: D_DIR, bis: D_DIR, status: "eingegangen", verlauf: [], notiz: "Geheimdiagnose" },
    ],
    anfragen: [
      { id: "aq-tausch-1", personId: "p-ma1", typ: "tausch", status: "offen", von: `${MONAT_VORM}-10` },
    ],
    nachrichten: [],
    aenderungen: [],
    protokoll: [],
    erfassung: {},
    einstellungen: {
      zeitzone: "Europe/Berlin",
      wochenbeginn: "montag",
      ruhezeit: 11,
      maxFolge: 6,
      kiSteuerung: structuredClone(KI_AN_ALLE_DET),
    },
    preisgestaltung: structuredClone(INTEL_AKTIV),
  };
}

function baueMandantB() {
  return {
    id: MANDANT_B,
    name: "Synthetisches Werk Beta",
    tarif: "enterprise",
    preisversion: PREISVERSION_2027,
    branche: "pflege",
    bundesland: "HE",
    status: "aktiv",
    aktiv: true,
    anker: addDays(STICHTAG, -7),
    zyklus: { wochen: 1, tage: ["F", "F", "F", "F", "F", "-", "-"] },
    standorte: [{ id: "st-b1", name: "Beta-Standort" }],
    einheiten: [{ id: "e-b1", name: "Beta-Station", standortId: "st-b1", versatz: 0, aktiv: true }],
    qualifikationen: [],
    dienstarten: [
      { id: "F", kurz: "F", name: "Frühdienst", start: "06:00", ende: "14:00", pause: 30, aktiv: true, mindest: { mo_do: 1, fr: 1, sa: 1, so: 1 } },
      { id: "N", kurz: "N", name: "Nachtdienst", start: "22:00", ende: "06:00", pause: 30, aktiv: true },
    ],
    personen: [
      { id: "p-b-lt", vorname: "Bina", nachname: "BetaLeit", rolle: "leitung", bereich: "ALLE", status: "aktiv", eintritt: "2020-01-01", wochenstunden: 38, imSchichtdienst: false, qualifikationen: [], zugehoerigkeit: [{ ab: "2020-01-01", einheitId: "e-b1" }] },
      { id: "p-b-br", vorname: "Bruno", nachname: "BetaBR", rolle: "betriebsrat", bereich: "ALLE", status: "aktiv", eintritt: "2020-01-01", wochenstunden: 38, imSchichtdienst: false, qualifikationen: [], zugehoerigkeit: [{ ab: "2020-01-01", einheitId: "e-b1" }] },
      { id: "p-b-aus", vorname: "Bastian", nachname: "BetaAus", rolle: "mitarbeiter", bereich: "e-b1", status: "aktiv", eintritt: "2020-01-01", wochenstunden: 38, imSchichtdienst: true, personalnummer: "200001", qualifikationen: [], zugehoerigkeit: [{ ab: "2020-01-01", einheitId: "e-b1" }] },
      { id: "p-b-kand", vorname: "Beate", nachname: "BetaKand", rolle: "mitarbeiter", bereich: "e-b1", status: "aktiv", eintritt: "2020-01-01", wochenstunden: 38, imSchichtdienst: true, personalnummer: "200002", qualifikationen: [], zugehoerigkeit: [{ ab: "2020-01-01", einheitId: "e-b1" }] },
      { id: "p-b-ma3", vorname: "Boris", nachname: "BetaDrei", rolle: "mitarbeiter", bereich: "e-b1", status: "aktiv", eintritt: "2020-01-01", wochenstunden: 38, imSchichtdienst: true, personalnummer: "200003", qualifikationen: [], zugehoerigkeit: [{ ab: "2020-01-01", einheitId: "e-b1" }] },
    ],
    vorgaben: [],
    abweichungen: { [`p-b-aus|${D_DIR}`]: "F", [`p-b-kand|${D_DIR}`]: "-" },
    abwesenheiten: [],
    krankmeldungen: [],
    anfragen: [],
    nachrichten: [],
    aenderungen: [],
    protokoll: [],
    erfassung: {},
    einstellungen: {
      zeitzone: "Europe/Berlin",
      wochenbeginn: "montag",
      ruhezeit: 11,
      maxFolge: 6,
      kiSteuerung: structuredClone(KI_AN_ALLE_DET),
    },
    preisgestaltung: structuredClone(INTEL_AKTIV),
  };
}

async function starteServer({ prefix, extraEnv = {} }) {
  const workDir = mkdtempSync(path.join(tmpdir(), prefix));
  const datenDir = path.join(workDir, "data");
  const zustandDir = path.join(workDir, "zustand");
  const statikDir = path.join(workDir, "statik");
  mkdirSync(datenDir, { recursive: true, mode: 0o700 });
  mkdirSync(zustandDir, { recursive: true, mode: 0o700 });
  mkdirSync(statikDir, { recursive: true, mode: 0o700 });
  writeFileSync(path.join(statikDir, "index.html"), "<!doctype html><title>wop74</title>", "utf8");

  const pfeffer = randomBytes(32).toString("base64");
  const admin = randomBytes(24).toString("hex");
  const mandantA = baueMandantA();
  const mandantB = baueMandantB();
  const codes = {};

  const altD = process.env.CENTRIC_DATEN;
  const altA = process.env.CENTRIC_ABLAGE;
  const altP = process.env.CENTRIC_PFEFFER;
  const altZ = process.env.CENTRIC_ZUSTAND;
  process.env.CENTRIC_DATEN = datenDir;
  process.env.CENTRIC_ABLAGE = "dateien";
  process.env.CENTRIC_PFEFFER = pfeffer;
  process.env.CENTRIC_ZUSTAND = zustandDir;
  try {
    const { getStore } = await import("../server/lib/ablage.mjs");
    const { bestandSchreiben } = await import("../server/lib/bestand.mjs");
    const { kontoSchreiben } = await import("../server/lib/konten.mjs");
    const { ablageSchluessel } = await import("../server/lib/codes.mjs");
    const store = getStore({ name: "centric", consistency: "strong" });
    await bestandSchreiben(store, RAUM_A, { version: BESTAND_VERSION, mandanten: [mandantA, mandantB] }, { durch: "W-OP-74 Seed" });

    const seedKonten = [
      ["lt", "leitung", "p-lt", 0, MANDANT_A],
      ["pl", "planer", "p-pl", 0, MANDANT_A],
      ["sv", "subplaner", "p-sv", 0, MANDANT_A],
      ["br", "betriebsrat", "p-br", 0, MANDANT_A],
      ["ma", "mitarbeiter", "p-ma1", 0, MANDANT_A],
      ["ku", "kunde", "p-ku", 0, MANDANT_A],
      ["ltB", "leitung", "p-b-lt", 1, MANDANT_B],
      ["brB", "betriebsrat", "p-b-br", 1, MANDANT_B],
    ];
    for (const [key, rolle, pid, betrieb, mid] of seedKonten) {
      const code = zufallscode();
      codes[key] = code;
      await kontoSchreiben(store, ablageSchluessel(code), {
        name: `QA ${key}`,
        bestand: RAUM_A,
        rolle,
        person: pid,
        betrieb,
        mandantId: mid,
        demo: false,
        angelegt: AM,
      });
    }
  } finally {
    if (altD === undefined) delete process.env.CENTRIC_DATEN; else process.env.CENTRIC_DATEN = altD;
    if (altA === undefined) delete process.env.CENTRIC_ABLAGE; else process.env.CENTRIC_ABLAGE = altA;
    if (altP === undefined) delete process.env.CENTRIC_PFEFFER; else process.env.CENTRIC_PFEFFER = altP;
    if (altZ === undefined) delete process.env.CENTRIC_ZUSTAND; else process.env.CENTRIC_ZUSTAND = altZ;
  }

  /** @type {import("node:child_process").ChildProcess | null} */
  let proc = null;
  let logs = [];
  let basis = "";

  const stoppen = async () => {
    if (!proc) return;
    const p = proc;
    proc = null;
    if (p.exitCode === null) {
      p.kill("SIGTERM");
      await new Promise((res) => {
        const t = setTimeout(() => {
          try { p.kill("SIGKILL"); } catch { /* bereits beendet */ }
          res(undefined);
        }, 4000);
        p.once("exit", () => { clearTimeout(t); res(undefined); });
      });
    }
  };

  for (let versuch = 1; versuch <= 5; versuch++) {
    const port = await freierPort();
    const url = `http://127.0.0.1:${port}`;
    const env = {
      ...process.env,
      NODE_ENV: "production",
      CENTRIC_LAUSCHADRESSE: "127.0.0.1",
      PORT: String(port),
      CENTRIC_STATIK: statikDir,
      CENTRIC_DATEN: datenDir,
      CENTRIC_ZUSTAND: zustandDir,
      CENTRIC_ABLAGE: "dateien",
      CENTRIC_ADMIN: admin,
      CENTRIC_PFEFFER: pfeffer,
      CENTRIC_BASIS: url,
      CENTRIC_VERTRAUTE_PROXYS: "127.0.0.1,::1",
      CENTRIC_TESTRAUM_MAIL: "nein",
      CENTRIC_AUFRAEUMEN: "aus",
      CENTRIC_ZUSTELL_TAKT: "aus",
      CENTRIC_UEBERWACHUNG: "aus",
      ...extraEnv,
    };
    delete env.CENTRIC_ALTPLAN_VORSCHAU;
    delete env.CENTRIC_LEITSTAND_HINWEISE;
    delete env.CENTRIC_KI_NOTSCHALTER;
    delete env.CENTRIC_KI_BR_PAUSE;
    if (Object.hasOwn(extraEnv, "CENTRIC_ALTPLAN_VORSCHAU")) env.CENTRIC_ALTPLAN_VORSCHAU = extraEnv.CENTRIC_ALTPLAN_VORSCHAU;
    if (Object.hasOwn(extraEnv, "CENTRIC_LEITSTAND_HINWEISE")) env.CENTRIC_LEITSTAND_HINWEISE = extraEnv.CENTRIC_LEITSTAND_HINWEISE;
    if (Object.hasOwn(extraEnv, "CENTRIC_KI_NOTSCHALTER")) env.CENTRIC_KI_NOTSCHALTER = extraEnv.CENTRIC_KI_NOTSCHALTER;
    if (Object.hasOwn(extraEnv, "CENTRIC_KI_BR_PAUSE")) env.CENTRIC_KI_BR_PAUSE = extraEnv.CENTRIC_KI_BR_PAUSE;

    logs = [];
    const child = spawn(process.execPath, ["server.mjs"], { cwd: WURZEL, env, stdio: ["ignore", "pipe", "pipe"] });
    proc = child;
    child.stdout.on("data", (d) => logs.push(String(d)));
    child.stderr.on("data", (d) => logs.push(String(d)));

    let gesund = false;
    for (let i = 0; i < 100 && !gesund; i++) {
      if (child.exitCode !== null) break;
      try { gesund = (await fetch(`${url}/gesund`)).ok; } catch { /* warten */ }
      if (!gesund) await warte(150);
    }
    if (gesund) {
      basis = url;
      break;
    }
    const logText = logs.join("");
    await stoppen();
    if (versuch < 5 && logText.includes("EADDRINUSE")) {
      await warte(100);
      continue;
    }
    throw new Error(`server.mjs startet nicht auf ${url}. Logs:\n${logText.slice(-1500)}`);
  }

  const tokens = {};
  for (const k of Object.keys(codes)) tokens[k] = await anmelden(basis, codes[k]);

  const aufraeumen = async () => {
    await stoppen();
    try { rmSync(workDir, { recursive: true, force: true }); } catch { /* bereits entfernt */ }
  };

  return { basis, tokens, mandantA, mandantB, aufraeumen };
}

const finde = (n, test, aus = []) => {
  if (!n || typeof n !== "object") return aus;
  if (Array.isArray(n)) { n.forEach((x) => finde(x, test, aus)); return aus; }
  if (n.props) { if (test(n)) aus.push(n); finde(n.props.children, test, aus); }
  return aus;
};
const textVon = (c) => (Array.isArray(c) ? c.map(textVon).join("") : typeof c === "string" || typeof c === "number" ? String(c)
  : c && c.props ? textVon(c.props.children) : "");
const nachlauf = () => new Promise((r) => setTimeout(r, 0));

const RANGFOLGE_MINI = [{
  modellId: "bestand",
  rang: 1,
  modellName: "Bestandsmodell",
  status: "empfohlen",
  gesamtScore: 84,
  harteBlocker: [],
  erklaerSaetze: ["Synthetischer Vergleich."],
  kategorien: { rechtskonformitaet: { status: "gemessen", score: 100 } },
  simulation: {
    legalitaet: { wochenstunden: 38, ruhezeitVerletzungen: 0 },
    besetzung: { status: "gemessen", deckungsgradPct: 100, qualifikationsLuecken: 0 },
    zuordnung: { gruppenAnzahl: 1 },
    sollzeit: { sollWochenstunden: 38, modellWochenstunden: 38 },
    stresstest: [{ modus: "gleichmaessig", anteil: 0, haltbar: true, leereSchichten: 0 }],
    abbildung: { aufBetriebAbbildbar: true, betriebsFehlend: [] },
  },
}];

describe("W-OP-74 Phase-1 Echtserver- & UI-Integration: 54-F3, 54-F8, 54-F12, 54-F16, 54-F17, 55-F7A", () => {
  /** @type {Awaited<ReturnType<typeof starteServer>>} */
  let srvA;
  /** @type {Awaited<ReturnType<typeof starteServer>>} */
  let srvB;
  /** @type {Awaited<ReturnType<typeof starteServer>>} */
  let srvC;

  beforeAll(async () => {
    // Sequenziell seeden/starten, da die Seed-Module `process.env.CENTRIC_DATEN`/`CENTRIC_PFEFFER` lesen.
    srvA = await starteServer({
      prefix: "centric-wop74-a-",
      extraEnv: {
        CENTRIC_ALTPLAN_VORSCHAU: "true",
        CENTRIC_LEITSTAND_HINWEISE: "true",
        CENTRIC_KI_BR_PAUSE: "an",
      },
    });
    srvB = await starteServer({
      prefix: "centric-wop74-b-",
      extraEnv: {
        CENTRIC_ALTPLAN_VORSCHAU: "true",
        CENTRIC_LEITSTAND_HINWEISE: "true",
        CENTRIC_KI_NOTSCHALTER: `${RAUM_A}/${MANDANT_A}`,
        CENTRIC_KI_BR_PAUSE: "aus",
      },
    });
    srvC = await starteServer({
      prefix: "centric-wop74-c-",
      extraEnv: {
        CENTRIC_KI_NOTSCHALTER: "true",
      },
    });
  }, 90000);

  afterAll(async () => {
    await Promise.all([srvA?.aufraeumen(), srvB?.aufraeumen(), srvC?.aufraeumen()]);
  });

  afterEach(() => {
    RT.aktiv = false;
    auswertungSchalterSetzen(null);
    vi.unstubAllGlobals();
  });

  it("1. 54-F3 (Ausfall-Vorschlag): Echtserver-Roundtrip, 5 Lösungswege, ArbZG §5, RB-5, Rollen-/Mandantentrennung & UI", async () => {
    const { basis, tokens } = srvA;

    // Auth & Rollenprüfung
    expect((await api(basis, "/api/ausfallvorschlag/status")).status).toBe(401);
    expect((await api(basis, "/api/ausfallvorschlag", { methode: "POST", body: { ausfaelle: [{ personId: "p-dir-aus", von: D_DIR }] } })).status).toBe(401);
    for (const r of ["lt", "pl"]) {
      const st = await api(basis, "/api/ausfallvorschlag/status", { token: tokens[r] });
      expect(st.status, r).toBe(200);
      expect(st.data).toEqual({ verfuegbar: true });
    }
    for (const r of ["sv", "br", "ma", "ku"]) {
      expect((await api(basis, "/api/ausfallvorschlag/status", { token: tokens[r] })).status, `status ${r}`).toBe(403);
      expect((await api(basis, "/api/ausfallvorschlag", {
        methode: "POST",
        token: tokens[r],
        body: { ausfaelle: [{ personId: "p-dir-aus", von: D_DIR }] },
      })).status, `post ${r}`).toBe(403);
    }

    // Strenge Rumpfvalidierung
    expect((await api(basis, "/api/ausfallvorschlag", {
      methode: "POST",
      token: tokens.lt,
      body: { ausfaelle: [{ personId: "p-dir-aus", von: D_DIR }], grund: "grippe" },
    })).status).toBe(400);

    // Direkt + ArbZG §5 (11 h Ruhezeit Near-Miss) + RB-5 offener Krankheitsfall
    const dirRes = await api(basis, "/api/ausfallvorschlag", {
      methode: "POST",
      token: tokens.lt,
      body: { ausfaelle: [{ personId: "p-dir-aus", von: D_DIR }, { personId: "p-b-aus", von: D_DIR }] },
    });
    expect(dirRes.status, dirRes.text).toBe(200);
    expect(dirRes.headers.get("cache-control")).toBe("no-store");
    expect(dirRes.data.funktion).toBe("F3");
    const [eDir, eFremd] = dirRes.data.ergebnisse;
    expect(eDir.status).toBe("ok");
    expect(eDir.direkt.map((c) => c.personId)).toContain("p-dir-ok");
    expect(eDir.direkt.map((c) => c.personId)).not.toContain("p-dir-ruhe");
    expect(eDir.direkt.map((c) => c.personId)).not.toContain("p-dir-krank");
    expect(eDir.nahe.find((c) => c.personId === "p-dir-ruhe")).toMatchObject({
      hinderung: "ruhezeitGesetz",
      spielraumMin: 660,
    });
    expect(eDir.nahe.map((c) => c.personId)).not.toContain("p-dir-krank");
    expect(dirRes.text).not.toMatch(/Geheimdiagnose|krank|eingegangen|KrankRB5/i);
    // Mandantentrennung: Person aus m-b ist in m-a unbekannt
    expect(eFremd.status).toBe("unbekannt");
    expect(eFremd.direkt).toEqual([]);

    // 5 deterministische Lösungswege + nicht lösbar ohne Regelabweichung (§ 5 ArbZG)
    const wegeAnfrage = {
      ausfaelle: [
        { personId: "p-ber-aus", von: D_BER },
        { personId: "p-sto-aus", von: D_STO },
        { personId: "p-tei-aus", von: D_TEI },
        { personId: "p-ver-aus", von: D_VER },
        { personId: "p-meh-aus", von: D_MEH },
        { personId: "p-unl-aus", von: D_UNL },
      ],
    };
    const w1 = await api(basis, "/api/ausfallvorschlag", { methode: "POST", token: tokens.pl, body: wegeAnfrage });
    const w2 = await api(basis, "/api/ausfallvorschlag", { methode: "POST", token: tokens.pl, body: wegeAnfrage });
    expect(w1.status, w1.text).toBe(200);
    expect(w1.text).toBe(w2.text);
    const [eBer, eSto, eTei, eVer, eMeh, eUnl] = w1.data.ergebnisse;
    expect(eBer.wege.some((w) => w.weg === "bereitschaft" && w.offeneLuecke?.art === "rufbereitschaft"), JSON.stringify(eBer)).toBe(true);
    expect(eSto.wege.some((w) => w.weg === "standortwechsel"), JSON.stringify(eSto)).toBe(true);
    expect(eTei.wege.some((w) => w.weg === "teilung" && w.schritte.length === 2), JSON.stringify(eTei)).toBe(true);
    expect(eVer.wege.some((w) => w.weg === "verschiebung" && w.verschiebungMin === 30 && w.schritte[0].ruheIstMin === 660), JSON.stringify(eVer)).toBe(true);
    expect(eMeh.wege.some((w) => w.weg === "mehrarbeit"), JSON.stringify(eMeh)).toBe(true);
    expect(eUnl.direkt).toEqual([]);
    expect(eUnl.wege).toEqual([]);
    expect(eUnl.abweichung).toMatchObject({ aussage: "nicht_loesbar_ohne_regelabweichung", regel: "ruhezeitGesetz", spielraumMin: 660 });

    // UI-Rendering mit echter Serverantwort (an/Rolle)
    const htmlLt = renderToStaticMarkup(h(AusfallVorschlag, { rolle: "leitung", ergebnis: dirRes.data }));
    expect(htmlLt).toContain("Karla DirektKand");
    expect(htmlLt).toContain("Kurt RuheNahe");
    expect(htmlLt).toContain(AUSFALL_TEXTE.ruhezeit);
    expect(htmlLt).toContain("es fehlen 660 Min.");
    expect(htmlLt).not.toMatch(/Geheimdiagnose|KrankRB5/);
    const htmlWege = renderToStaticMarkup(h(AusfallVorschlag, { rolle: "planer", ergebnis: w1.data }));
    for (const key of ["bereitschaft", "standortwechsel", "teilung", "verschiebung", "mehrarbeit"]) {
      expect(htmlWege, key).toContain(WEG_TEXTE[key]);
    }
    expect(htmlWege).toContain(AUSFALL_TEXTE.nichtLoesbar);
    for (const rolle of ["subplaner", "betriebsrat", "mitarbeiter", "kunde"]) {
      expect(renderToStaticMarkup(h(AusfallVorschlag, { rolle, ergebnis: dirRes.data })), rolle).toBe("");
    }
  }, 60000);

  it("2. 54-F8 (Schichtmodell-Analyse): strikt leitung, Mandantentrennung, Determinismus & Modellvergleich UI (echter Fetch)", async () => {
    const { basis, tokens } = srvA;
    expect(F8_ROLLEN).toEqual(["leitung"]);

    expect((await api(basis, "/api/schichtmodell-analyse", { methode: "POST", body: {} })).status).toBe(401);
    expect((await api(basis, "/api/schichtmodell-analyse", { methode: "GET", token: tokens.lt })).status).toBe(405);
    for (const r of ["pl", "sv", "br", "ma", "ku"]) {
      expect((await api(basis, "/api/schichtmodell-analyse", { methode: "POST", token: tokens[r], body: {} })).status, r).toBe(403);
    }
    // MandantId wird nicht aus dem Rumpf akzeptiert (strikt aus Sitzung)
    expect((await api(basis, "/api/schichtmodell-analyse", { methode: "POST", token: tokens.lt, body: { mandantId: MANDANT_B } })).status).toBe(400);

    const r1 = await api(basis, "/api/schichtmodell-analyse", { methode: "POST", token: tokens.lt, body: {} });
    const r2 = await api(basis, "/api/schichtmodell-analyse", { methode: "POST", token: tokens.lt, body: {} });
    const rB = await api(basis, "/api/schichtmodell-analyse", { methode: "POST", token: tokens.ltB, body: {} });
    expect(r1.status, r1.text).toBe(200);
    expect(r1.text).toBe(r2.text);
    expect(r1.data.ok).toBe(true);
    expect(r1.data.hinweis).toBe(HINWEIS_SCHICHTMODELL);
    expect(r1.data.zyklusTage).toBe(7);
    expect(r1.data.ebenen.machbarkeit).not.toBeNull();
    expect(r1.text).not.toMatch(/Mira|Testfall|p-ma1|p-f8a/);
    expect(rB.status, rB.text).toBe(200);
    expect(rB.text).not.toBe(r1.text);

    // UI-Rendering von Modellvergleich.jsx mit echtem Server-Fetch (an vs. aus/Rolle)
    const echtesFetch = globalThis.fetch;
    const aufrufe = [];
    vi.stubGlobal("fetch", async (url, init = {}) => {
      if (url === "/api/schichtmodell-analyse") {
        aufrufe.push(url);
        return echtesFetch(`${basis}${url}`, {
          ...init,
          headers: {
            "content-type": "application/json",
            origin: basis,
            "x-forwarded-for": naechsteIp(),
            authorization: `Bearer ${tokens.lt}`,
          },
        });
      }
      throw new Error(`Unerwarteter Fetch: ${url}`);
    });

    const mountModellvergleich = (sitz) => {
      RT.aktiv = true;
      RT.slots = [];
      RT.wartend = [];
      RT.aufraeumen = [];
      const rendere = () => {
        RT.i = 0;
        const baum = Modellvergleich({ sitz, akt: null, initialRangfolge: RANGFOLGE_MINI });
        for (const fn of RT.wartend.splice(0)) {
          const cleanup = fn();
          if (typeof cleanup === "function") RT.aufraeumen.push(cleanup);
        }
        return baum;
      };
      return {
        rendere,
        f8Karte: () => finde(rendere(), (n) => n.props["data-funktion"] === "F8")[0] || null,
        unmount: () => { RT.aufraeumen.splice(0).forEach((fn) => fn()); RT.aktiv = false; },
      };
    };

    // F8 aus / Rolle planer -> 0 Fetches, keine F8-Karte
    for (const sitz of [
      { mandant: { id: MANDANT_A, einheiten: [], einstellungen: { kiSteuerung: { ...KI_AN_ALLE_DET, funktionen: { F8: { an: false, am: AM } } } } }, rolle: "leitung", zugangRolle: "leitung", person: { id: "p-lt", rolle: "leitung" } },
      { mandant: { id: MANDANT_A, einheiten: [], einstellungen: { kiSteuerung: structuredClone(KI_AN_ALLE_DET) } }, rolle: "planer", zugangRolle: "planer", person: { id: "p-pl", rolle: "planer" } },
    ]) {
      const u = mountModellvergleich(sitz);
      try {
        u.rendere();
        for (let i = 0; i < 4; i++) await nachlauf();
        expect(u.f8Karte()).toBeNull();
      } finally {
        u.unmount();
      }
    }
    expect(aufrufe).toHaveLength(0);

    // F8 an + leitung -> echter Fetch auf /api/schichtmodell-analyse + data-funktion="F8"
    const uAn = mountModellvergleich({
      mandant: { id: MANDANT_A, einheiten: [{ id: "e-main", name: "Station Nord" }], einstellungen: { kiSteuerung: structuredClone(KI_AN_ALLE_DET) } },
      rolle: "leitung",
      zugangRolle: "leitung",
      person: { id: "p-lt", rolle: "leitung" },
    });
    try {
      uAn.rendere();
      for (let i = 0; i < 20 && !uAn.f8Karte(); i++) await warte(25);
      expect(aufrufe).toEqual(["/api/schichtmodell-analyse"]);
      const karte = uAn.f8Karte();
      expect(karte).toBeTruthy();
      expect(karte.props["data-funktion"]).toBe("F8");
      const txt = textVon(karte);
      expect(txt).toContain("deterministisch, ohne KI");
      expect(txt).toContain(r1.data.stichtag);
      expect(txt).toContain(HINWEIS_SCHICHTMODELL);
    } finally {
      uAn.unmount();
    }
  }, 60000);

  it("3. 54-F12 (Abschluss-Assistent): abschlussPruefliste + POST /api/leitstand-hinweise, nichtBewertet, Rollen/Mandanten & UI", async () => {
    const { basis, tokens, mandantA } = srvA;

    // Direkter Rechenkern-Nachweis
    const direkt = abschlussPruefliste(mandantA, MONAT_VORM);
    expect(direkt.ok).toBe(true);
    expect(direkt.nichtBewertet).toEqual(["zuschlagszuordnung", "vormonatsabweichung", "fehlende_zeiterfassung"]);
    expect(direkt.punkte.find((p) => p.art === "tausch_offen")).toMatchObject({ anzahl: 1, ziel: "tauschboerse" });
    expect(JSON.stringify(direkt)).not.toMatch(/Mira|Testfall|p-ma1|p-f8a/);

    // HTTP-Roundtrip auf POST /api/leitstand-hinweise
    expect((await api(basis, "/api/leitstand-hinweise", { methode: "POST", body: { art: "abschluss", ym: MONAT_VORM } })).status).toBe(401);
    for (const r of ["sv", "br", "ma", "ku"]) {
      expect((await api(basis, "/api/leitstand-hinweise", { methode: "POST", token: tokens[r], body: { art: "abschluss", ym: MONAT_VORM } })).status, r).toBe(403);
    }
    expect((await api(basis, "/api/leitstand-hinweise", { methode: "POST", token: tokens.lt, body: { art: "abschluss", ym: MONAT_VORM, mandantId: MANDANT_B } })).status).toBe(422);

    const hLt = await api(basis, "/api/leitstand-hinweise", { methode: "POST", token: tokens.lt, body: { art: "abschluss", ym: MONAT_VORM } });
    const hPl = await api(basis, "/api/leitstand-hinweise", { methode: "POST", token: tokens.pl, body: { art: "abschluss", ym: MONAT_VORM } });
    const hB = await api(basis, "/api/leitstand-hinweise", { methode: "POST", token: tokens.ltB, body: { art: "abschluss", ym: MONAT_VORM } });
    expect(hLt.status, hLt.text).toBe(200);
    expect(hPl.status, hPl.text).toBe(200);
    expect(hLt.text).toBe(hPl.text);
    expect(hLt.data.art).toBe("abschluss");
    expect(hLt.data.nichtBewertet).toEqual(["zuschlagszuordnung", "vormonatsabweichung", "fehlende_zeiterfassung"]);
    expect(hLt.data.punkte.find((p) => p.art === "tausch_offen")).toMatchObject({ anzahl: 1 });
    expect(hLt.text).not.toMatch(/Mira|Testfall|p-ma1|p-f8a/);
    // Mandantentrennung: m-b hat keinen offenen Tausch
    expect(hB.status, hB.text).toBe(200);
    expect(hB.data.punkte.find((p) => p.art === "tausch_offen")).toBeUndefined();

    // UI-Rendering LeitstandHinweise (aus/an/Rolle/nichtBewertet)
    expect(renderToStaticMarkup(h(LeitstandHinweise, { sitz: { person: { id: "p-lt", rolle: "leitung" } } }))).toBe("");
    auswertungSchalterSetzen({ leitstandHinweise: true });
    for (const rolle of ["subplaner", "betriebsrat", "mitarbeiter"]) {
      expect(renderToStaticMarkup(h(LeitstandHinweise, { sitz: { person: { id: "x", rolle } } })), rolle).toBe("");
    }
    const html = renderToStaticMarkup(h(LeitstandHinweise, {
      sitz: { person: { id: "p-pl", rolle: "planer" } },
      start: hLt.data,
    }));
    expect(html).toContain("data-leitstand-hinweise");
    expect(html).toContain("Nicht bewertet: Zuschlagszuordnung, Abweichung zum Vormonat, fehlende Zeiterfassung.");
    expect(html).toContain("1 Tausch ist noch nicht bestätigt.");
    expect(html).not.toContain("Wochenbriefing");
  }, 60000);

  it("4. 54-F16 (Regel-Übersetzer) & 5. 54-F17 (Regel-Konflikte): Echtserver-Roundtrip, Ablehnung, Determinismus, Rollen & UI", async () => {
    const { basis, tokens } = srvA;

    // Auth & Rollenprüfung auf beiden Routen
    for (const pfad of ["/api/regel-uebersetzen", "/api/regel-konflikte"]) {
      expect((await api(basis, pfad, { methode: "POST", body: pfad.endsWith("uebersetzen") ? { satz: "Nach Nachtdienst kein Frühdienst" } : {} })).status, `401 ${pfad}`).toBe(401);
      for (const r of ["sv", "br", "ma", "ku"]) {
        expect((await api(basis, pfad, {
          methode: "POST",
          token: tokens[r],
          body: pfad.endsWith("uebersetzen") ? { satz: "Nach Nachtdienst kein Frühdienst" } : {},
        })).status, `403 ${pfad} ${r}`).toBe(403);
      }
    }

    // F16: deterministischer Vorschlag + Ablehnung von Gesundheits-/Personenbegriffen
    const f16Vor = await api(basis, "/api/regel-uebersetzen", { methode: "POST", token: tokens.lt, body: { satz: "Nach Nachtdienst kein Frühdienst" } });
    const f16Vor2 = await api(basis, "/api/regel-uebersetzen", { methode: "POST", token: tokens.pl, body: { satz: "Nach Nachtdienst kein Frühdienst" } });
    expect(f16Vor.status, f16Vor.text).toBe(200);
    expect(f16Vor.text).toBe(f16Vor2.text);
    expect(f16Vor.data.status).toBe("vorschlag");
    expect(f16Vor.data.vorgabe.regelart).toBe("musterregel");

    const f16Gesund = await api(basis, "/api/regel-uebersetzen", { methode: "POST", token: tokens.lt, body: { satz: "K r a n k nach Nachtdienst kein Frühdienst" } });
    expect(f16Gesund.status, f16Gesund.text).toBe(200);
    expect(f16Gesund.data.status).toBe("abgelehnt");
    expect(f16Gesund.text).not.toContain("K r a n k");

    const f16Person = await api(basis, "/api/regel-uebersetzen", { methode: "POST", token: tokens.lt, body: { satz: "Nach Nachtdienst kein Frühdienst für Mira" } });
    expect(f16Person.status, f16Person.text).toBe(200);
    expect(f16Person.data.status).toBe("abgelehnt");
    expect(f16Person.text).not.toMatch(/Mira|Testfall/);

    // F17: widersprüchliche Vorgaben in m-a, leer in m-b
    const f17A1 = await api(basis, "/api/regel-konflikte", { methode: "POST", token: tokens.lt, body: {} });
    const f17A2 = await api(basis, "/api/regel-konflikte", { methode: "POST", token: tokens.pl, body: {} });
    const f17B = await api(basis, "/api/regel-konflikte", { methode: "POST", token: tokens.ltB, body: {} });
    expect(f17A1.status, f17A1.text).toBe(200);
    expect(f17A1.text).toBe(f17A2.text);
    expect(f17A1.data.konflikte[0].ids).toEqual(["z-min-n", "z-max-n"]);
    expect(f17A1.text).not.toMatch(/Mira|Testfall|p-ma1/);
    expect(f17B.status, f17B.text).toBe(200);
    expect(f17B.data.konflikte).toEqual([]);

    // UI-Rendering RegelSatz (F16: an/aus/Rolle)
    const mandantAn = srvA.mandantA;
    const mandantAus = { ...mandantAn, einstellungen: { ...mandantAn.einstellungen, kiSteuerung: { ...KI_AN_ALLE_DET, funktionen: { F16: { an: false, am: AM }, F17: { an: false, am: AM } } } } };
    const sitzF16Lt = { mandant: mandantAn, person: { id: "p-lt", rolle: "leitung" } };
    const f16Html = renderToStaticMarkup(h(RegelSatz, { sitz: sitzF16Lt, neueId: () => "vg-ui", onUebernehmen: () => {}, start: "Nach Nachtdienst kein Frühdienst" }));
    expect(f16Html).toContain('data-funktion="F16"');
    expect(f16Html).toContain("In das Formular übernehmen");
    const f16AbgHtml = renderToStaticMarkup(h(RegelSatz, { sitz: sitzF16Lt, neueId: () => "vg-ui", onUebernehmen: () => {}, start: "Krank nach Nachtdienst kein Frühdienst" }));
    expect(f16AbgHtml).toContain('data-funktion="F16"');
    expect(f16AbgHtml).not.toContain("In das Formular übernehmen");
    expect(renderToStaticMarkup(h(RegelSatz, { sitz: { mandant: mandantAus, person: { id: "p-lt", rolle: "leitung" } }, neueId: () => "vg-ui", onUebernehmen: () => {} }))).toBe("");
    for (const rolle of ["planer", "subplaner", "betriebsrat", "mitarbeiter"]) {
      expect(renderToStaticMarkup(h(RegelSatz, { sitz: { mandant: mandantAn, person: { id: "x", rolle } }, neueId: () => "vg-ui", onUebernehmen: () => {} })), `F16 UI ${rolle}`).toBe("");
    }

    // UI-Rendering RegelKonflikte (F17: an/aus/Rolle)
    for (const rolle of ["leitung", "planer"]) {
      const f17Html = renderToStaticMarkup(h(RegelKonflikte, { sitz: { mandant: mandantAn, person: { id: "x", rolle } } }));
      expect(f17Html, `F17 UI ${rolle}`).toContain('data-funktion="F17"');
      expect(f17Html, `F17 UI ${rolle}`).toContain("z-min-n");
      expect(f17Html, `F17 UI ${rolle}`).toContain("z-max-n");
    }
    expect(renderToStaticMarkup(h(RegelKonflikte, { sitz: { mandant: mandantAus, person: { id: "p-lt", rolle: "leitung" } } }))).toBe("");
    expect(renderToStaticMarkup(h(RegelKonflikte, { sitz: { mandant: srvA.mandantB, person: { id: "p-b-lt", rolle: "leitung" } } }))).toBe("");
    for (const rolle of ["subplaner", "betriebsrat", "mitarbeiter"]) {
      expect(renderToStaticMarkup(h(RegelKonflikte, { sitz: { mandant: mandantAn, person: { id: "x", rolle } } })), `F17 UI ${rolle}`).toBe("");
    }
  }, 60000);

  it("6. 55-F7A (Altplan-Vorschau): Echtserver-Roundtrip, Maskierung, harte Sperren unverändert geschlossen, Rollen/Mandanten & UI", async () => {
    const { basis, tokens, mandantA } = srvA;

    // Externer Weg bleibt strikt geschlossen (KI_PORT_AUS unten); die Funktionssperre F7A ist durch die Maskierungspflicht ersetzt
    expect(FREISCHALTUNG_GESPERRT.F7A).toBeUndefined();
    expect(KI_GESPERRT.F7A).toBeUndefined();
    const sperrliste = sperrlisteBilden(mandantA, { raum: RAUM_A });
    expect(await kiVorschlagEinholen({
      port: KI_PORT_AUS,
      spalten: ["Personalnummer", "Datum", "Kürzel"],
      zeilen: [["100001", deDatum(D_ALT_1), "F"]],
      zuordnung: {},
      sperrliste,
    })).toMatchObject({ ok: false, code: "KI_AUS" });
    await expect(faktenpaketBilden({
      sitzung: { rolle: "leitung", person: "p-lt", bestand: RAUM_A, betrieb: 0 },
      ladeBestand: async () => ({ version: BESTAND_VERSION, mandanten: [mandantA] }),
      funktion: "F7A",
      eingabe: { zeitraum: { von: D_ALT_1, bis: D_ALT_2 }, fremdtext: ["Personalnummer;Datum;Kürzel"] },
      kontext: "ctx-wop74-f7a",
      aliasSchluessel: schluesselbundTest().stand().alias.schluessel,
      versionen: VERSIONEN,
    })).rejects.toMatchObject({ code: "KI_FUNKTION" });

    // Über PUT /api/bestand darf die Leitung F7A nun für den lokal maskierten Weg aktivieren;
    // unmaskierter Fremdtext (oben: KI_FUNKTION) und externe Anbieteraufrufe (apiBudget=null) bleiben strikt gesperrt.
    const lad = await bestandLaden(basis, tokens.lt, MANDANT_A);
    const f7aAkt = await bestandSpeichern(
      basis,
      tokens.lt,
      mitMandant(lad.bestand, MANDANT_A, (m) => ({
        ...m,
        einstellungen: {
          ...m.einstellungen,
          kiSteuerung: {
            ...m.einstellungen.kiSteuerung,
            funktionen: { ...m.einstellungen.kiSteuerung.funktionen, F7A: { an: true } },
          },
        },
      })),
      lad.etag,
    );
    expect(f7aAkt.status).toBe(200);
    const nachF7a = await bestandLaden(basis, tokens.lt, MANDANT_A);
    expect(nachF7a.mandant.einstellungen.kiSteuerung.funktionen.F7A?.an).toBe(true);

    // Serverseitige Tabellen-Maskierung (altplan-maskierung.mjs)
    const rohTabelle = deepFreeze([
      ["Personalnummer", "Nachname", "Datum", "Kürzel", "Testfall", "Bemerkung"],
      ["100001", "Testfall", deDatum(D_ALT_1), "F", "Mira", "krank"],
      ["100002", "Schicht", deDatum(D_ALT_2), "S", "Anton", "Urlaub"],
    ]);
    const maskiert = altplanTabelleMaskieren({ tabelle: rohTabelle, sperrliste, proben: 2 });
    expect(maskiert.ok).toBe(true);
    expect(maskiert.maskiert).toBe(true);
    expect(maskiert.freischaltungGesperrt).toBe(true);
    expect(maskiert.paket.spalten.map((s) => s.ueberschrift)).toEqual([
      "Personalnummer", "Nachname", "Datum", "Kuerzel", "Spalte 5", "Spalte 6",
    ]);
    expect(maskiert.paket.spalten[0].proben).toEqual([]);
    expect(maskiert.paket.spalten[1].proben).toEqual([]);
    expect(maskiert.paket.spalten[4].proben).toEqual([]);
    expect(maskiert.paket.spalten[5].proben).toEqual([]);
    expect(JSON.stringify(maskiert)).not.toMatch(/100001|100002|Testfall|Mira|Anton|krank|Urlaub/i);
    // Ohne Sperrliste fail-closed KI_LECK
    expect(altplanTabelleMaskieren({ tabelle: rohTabelle, sperrliste: null })).toMatchObject({ ok: false, code: "KI_LECK" });

    // Echtserver-HTTP POST /api/altplan-vorschau
    const tabelle = [
      ["Personalnummer", "Datum", "Dienst"],
      ["100001", deDatum(D_ALT_1), "F"],
      ["100001", deDatum(D_ALT_2), "ZEBRA"],
      ["100001", deDatum(D_ALT_3), "krank"],
      ["100001", deDatum(D_ALT_4), "F"],
      ["100001", deDatum(D_ALT_4), "F"],
    ];
    expect((await api(basis, "/api/altplan-vorschau", { methode: "POST", body: { tabelle } })).status).toBe(401);
    for (const r of ["pl", "sv", "br", "ma", "ku"]) {
      expect((await api(basis, "/api/altplan-vorschau", { methode: "POST", token: tokens[r], body: { tabelle } })).status, r).toBe(403);
    }

    const apA = await api(basis, "/api/altplan-vorschau", { methode: "POST", token: tokens.lt, body: { tabelle } });
    expect(apA.status, apA.text).toBe(200);
    expect(apA.data.status).toBe("ok");
    expect(apA.data.vorschau.zahlen.abwesenheit).toBe(1);
    expect(apA.data.vorschau.nichtZugeordnet.zeilenDoppelt).toEqual([4, 5]);
    expect(apA.data.analyse.datenschutzHinweis).toMatch(/^Krankheits- und Gesundheitsdaten \(Art\. 9 DSGVO, inkl\. K\/KK\/BV\/AU\/MS\)/);
    expect(apA.data.analyse.datenschutzHinweis.replace(/Krankheits-/g, "")).not.toMatch(/ZEBRA|krank|Mira|Testfall|100001/i);
    const apOhneHinweis = {
      ...apA.data,
      analyse: { ...apA.data.analyse, datenschutzHinweis: undefined },
    };
    expect(JSON.stringify(apOhneHinweis)).not.toMatch(/ZEBRA|krank|Mira|Testfall|100001/i);

    // Mandantentrennung: Personalnummer 100001 aus m-a ist in m-b unbekannt
    const apB = await api(basis, "/api/altplan-vorschau", { methode: "POST", token: tokens.ltB, body: { tabelle: [["Personalnummer", "Datum", "Dienst"], ["100001", deDatum(D_ALT_1), "F"]] } });
    expect(apB.status, apB.text).toBe(200);
    expect(apB.data.vorschau.nichtZugeordnet.zeilenOhnePerson).toEqual([1]);

    // UI-Rendering AltplanVorschau (aus/an/Rolle/keine Rohinhalte)
    expect(renderToStaticMarkup(h(AltplanVorschau, { sitz: { person: { id: "p-lt", rolle: "leitung" }, mandant: mandantA } }))).toBe("");
    auswertungSchalterSetzen({ altplanVorschau: true });
    for (const rolle of ["planer", "subplaner", "betriebsrat", "mitarbeiter"]) {
      expect(renderToStaticMarkup(h(AltplanVorschau, { sitz: { person: { id: "x", rolle }, mandant: mandantA } })), rolle).toBe("");
    }
    const apHtml = renderToStaticMarkup(h(AltplanVorschau, {
      sitz: { person: { id: "p-lt", rolle: "leitung" }, mandant: mandantA },
      start: { tabelle, antwort: apA.data },
    }));
    expect(apHtml).toContain("data-altplan-vorschau");
    expect(apHtml).toContain("Nur Vorschau");
    const hinweisMatch = apHtml.match(/<div class="hinweisfeld warn">(Datenschutzhinweis: [^<]*)<\/div>/);
    expect(hinweisMatch).toBeTruthy();
    expect(hinweisMatch[1]).toContain("Art. 9 DSGVO");
    expect(hinweisMatch[1].replace(/Krankheits-/g, "")).not.toMatch(/ZEBRA|krank/i);
    expect(apHtml.replace(/<div class="hinweisfeld warn">Datenschutzhinweis: [^<]*<\/div>/, "")).not.toMatch(/ZEBRA|krank/i);
  }, 60000);

  it("7. CENTRIC_KI_BR_PAUSE (Instanz A: an → BR pausiert alle 4 KI-gesteuerten Wege; Leitung hebt auf)", async () => {
    const { basis, tokens } = srvA;
    // Betriebsrat pausiert Intelligence in m-a
    const brVor = await bestandLaden(basis, tokens.br, MANDANT_A);
    expect(brVor.mandant.einstellungen.kiSteuerung.brPauseWirkt).toBe(true);
    const brSetz = await bestandSpeichern(
      basis,
      tokens.br,
      mitMandant(brVor.bestand, MANDANT_A, (m) => ({
        ...m,
        einstellungen: { ...m.einstellungen, kiSteuerung: { ...m.einstellungen.kiSteuerung, pause: { aktiv: true } } },
      })),
      brVor.etag,
    );
    expect(brSetz.status, brSetz.text).toBe(200);

    // Während aktiver BR-Pause: F3, F8, F16, F17 → 404 / verfuegbar: false
    expect((await api(basis, "/api/ausfallvorschlag/status", { token: tokens.lt })).data).toEqual({ verfuegbar: false });
    expect((await api(basis, "/api/ausfallvorschlag", { methode: "POST", token: tokens.lt, body: { ausfaelle: [{ personId: "p-dir-aus", von: D_DIR }] } })).status).toBe(404);
    expect((await api(basis, "/api/schichtmodell-analyse", { methode: "POST", token: tokens.lt, body: {} })).status).toBe(404);
    expect((await api(basis, "/api/regel-uebersetzen", { methode: "POST", token: tokens.lt, body: { satz: "Nach Nachtdienst kein Frühdienst" } })).status).toBe(404);
    expect((await api(basis, "/api/regel-konflikte", { methode: "POST", token: tokens.lt, body: {} })).status).toBe(404);

    // Leitung hebt BR-Pause per exaktem CAS (am, nr) auf → alle 4 wieder 200
    const ltVor = await bestandLaden(basis, tokens.lt, MANDANT_A);
    const brP = ltVor.mandant.einstellungen.kiSteuerung.pause;
    expect(brP.aktiv).toBe(true);
    const auf = await bestandSpeichern(
      basis,
      tokens.lt,
      mitMandant(ltVor.bestand, MANDANT_A, (m) => ({
        ...m,
        einstellungen: { ...m.einstellungen, kiSteuerung: { ...m.einstellungen.kiSteuerung, pause: { aktiv: false, am: brP.am, nr: brP.nr } } },
      })),
      ltVor.etag,
    );
    expect(auf.status, auf.text).toBe(200);
    expect((await api(basis, "/api/ausfallvorschlag/status", { token: tokens.lt })).data).toEqual({ verfuegbar: true });
    expect((await api(basis, "/api/schichtmodell-analyse", { methode: "POST", token: tokens.lt, body: {} })).status).toBe(200);
    expect((await api(basis, "/api/regel-uebersetzen", { methode: "POST", token: tokens.lt, body: { satz: "Nach Nachtdienst kein Frühdienst" } })).status).toBe(200);
    expect((await api(basis, "/api/regel-konflikte", { methode: "POST", token: tokens.lt, body: {} })).status).toBe(200);
  }, 60000);

  it("8. CENTRIC_KI_NOTSCHALTER (Instanz B betriebsbezogen + Instanz C global) & CENTRIC_KI_BR_PAUSE=aus", async () => {
    const tabelle = [["Personalnummer", "Datum", "Dienst"], ["100001", deDatum(D_ALT_1), "F"]];

    // Instanz B: CENTRIC_KI_NOTSCHALTER=qa-wop74-a/m-wop74-a sperrt m-a, lässt m-b frei
    expect((await api(srvB.basis, "/api/ausfallvorschlag/status", { token: srvB.tokens.lt })).data).toEqual({ verfuegbar: false });
    expect((await api(srvB.basis, "/api/ausfallvorschlag", { methode: "POST", token: srvB.tokens.lt, body: { ausfaelle: [{ personId: "p-dir-aus", von: D_DIR }] } })).status).toBe(404);
    expect((await api(srvB.basis, "/api/schichtmodell-analyse", { methode: "POST", token: srvB.tokens.lt, body: {} })).status).toBe(404);
    expect((await api(srvB.basis, "/api/regel-uebersetzen", { methode: "POST", token: srvB.tokens.lt, body: { satz: "Nach Nachtdienst kein Frühdienst" } })).status).toBe(404);
    expect((await api(srvB.basis, "/api/regel-konflikte", { methode: "POST", token: srvB.tokens.lt, body: {} })).status).toBe(404);
    expect((await api(srvB.basis, "/api/altplan-vorschau", { methode: "POST", token: srvB.tokens.lt, body: { tabelle } })).status).toBe(404);

    // m-b bleibt unter betriebsbezogenem Notschalter für m-a vollständig nutzbar
    expect((await api(srvB.basis, "/api/ausfallvorschlag/status", { token: srvB.tokens.ltB })).data).toEqual({ verfuegbar: true });
    expect((await api(srvB.basis, "/api/ausfallvorschlag", { methode: "POST", token: srvB.tokens.ltB, body: { ausfaelle: [{ personId: "p-b-aus", von: D_DIR }] } })).status).toBe(200);
    expect((await api(srvB.basis, "/api/schichtmodell-analyse", { methode: "POST", token: srvB.tokens.ltB, body: {} })).status).toBe(200);
    expect((await api(srvB.basis, "/api/regel-uebersetzen", { methode: "POST", token: srvB.tokens.ltB, body: { satz: "Nach Nachtdienst kein Frühdienst" } })).status).toBe(200);
    expect((await api(srvB.basis, "/api/regel-konflikte", { methode: "POST", token: srvB.tokens.ltB, body: {} })).status).toBe(200);
    expect((await api(srvB.basis, "/api/altplan-vorschau", { methode: "POST", token: srvB.tokens.ltB, body: { tabelle } })).status).toBe(200);

    // F12 (/api/leitstand-hinweise) ist rein deterministisch ohne KI hinter CENTRIC_LEITSTAND_HINWEISE (nicht an KI-Notschalter gekoppelt)
    expect((await api(srvB.basis, "/api/leitstand-hinweise", { methode: "POST", token: srvB.tokens.lt, body: { art: "abschluss", ym: MONAT_VORM } })).status).toBe(200);

    // CENTRIC_KI_BR_PAUSE=aus: Betriebsrat darf keine direkte Pause setzen (403)
    const brB = await bestandLaden(srvB.basis, srvB.tokens.brB, MANDANT_B);
    expect(brB.mandant.einstellungen.kiSteuerung.brPauseWirkt).toBe(false);
    const brAusRes = await bestandSpeichern(
      srvB.basis,
      srvB.tokens.brB,
      mitMandant(brB.bestand, MANDANT_B, (m) => ({
        ...m,
        einstellungen: { ...m.einstellungen, kiSteuerung: { ...m.einstellungen.kiSteuerung, pause: { aktiv: true } } },
      })),
      brB.etag,
    );
    expect(brAusRes.status, brAusRes.text).toBe(403);

    // Instanz C: Default-Flags AUS + globaler Notschalter CENTRIC_KI_NOTSCHALTER=true
    expect((await api(srvC.basis, "/api/altplan-vorschau", { methode: "POST", token: srvC.tokens.lt, body: { tabelle } })).status).toBe(404);
    expect((await api(srvC.basis, "/api/leitstand-hinweise", { methode: "POST", token: srvC.tokens.lt, body: { art: "abschluss", ym: MONAT_VORM } })).status).toBe(404);
    expect((await api(srvC.basis, "/api/ausfallvorschlag/status", { token: srvC.tokens.lt })).data).toEqual({ verfuegbar: false });
    expect((await api(srvC.basis, "/api/ausfallvorschlag", { methode: "POST", token: srvC.tokens.lt, body: { ausfaelle: [{ personId: "p-dir-aus", von: D_DIR }] } })).status).toBe(404);
    expect((await api(srvC.basis, "/api/schichtmodell-analyse", { methode: "POST", token: srvC.tokens.lt, body: {} })).status).toBe(404);
    expect((await api(srvC.basis, "/api/regel-uebersetzen", { methode: "POST", token: srvC.tokens.lt, body: { satz: "Nach Nachtdienst kein Frühdienst" } })).status).toBe(404);
    expect((await api(srvC.basis, "/api/regel-konflikte", { methode: "POST", token: srvC.tokens.lt, body: {} })).status).toBe(404);
  }, 60000);
});
