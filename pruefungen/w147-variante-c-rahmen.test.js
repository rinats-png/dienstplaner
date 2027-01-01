/* ==========================================================================
   W147: Vergleichsrahmen alt gegen neu für den Teil-PUT (Variante C, AP 1)
   Grundlage: docs/acc45/VARIANTE-C-ENTWURF.md, Abschnitt 3.

   Der Rahmen enthält keinen Produktcode und setzt keinen Schalter. Er legt fest, woran sich Variante C messen lassen
   muss. AP 2–7 ändern nur NEU (unten), ab AP 7 also den Schalter.

   ALT ist der heutige Teilweg (Stufe 1, nur CENTRIC_TEILSPEICHERUNG=true). Er ist zweifach gesichert:
   a) Lauf gegen Lauf: ALT und NEU spielen dieselbe Folge (pruefungen/hilfen/w147-teilput-rahmen.mjs) mit fester Uhr,
      fester Zufallsfolge, je eigener Ablage und demselben Raumnamen. Verglichen werden jede Antwort (Status, alle
      Kopfzeilen, Text) und jede Datei der Ablage: tief gleich und als Text gleich, ohne Maske. NEU läuft mit dem
      Häppchenbudget 0 (Pause an jeder Stelle) und ∞ (ohne Pause).
   b) Eingefrorene Referenz: Die Prüfsummen der ALT-Läufe liegen in pruefungen/hilfen/w147-alt/referenz.json
      (Stand W147). Erfasst sind die schreibenden Antworten und die Bestandsablage. Ändert ein späteres AP die
      gemeinsamen Bibliotheken so, dass sich ALT selbst bewegt, fällt das hier auf, auch wenn ALT und NEU gemeinsam
      wandern. Die Statusfolge je Folge ist zusätzlich als Inline-Schnappschuss lesbar festgehalten.
      Neu schreiben nur mit begründetem Nachtrag: W147_REFERENZ_SCHREIBEN=1 npx vitest run <diese Datei>.
      Nachtrag W149: Referenz neu geschrieben. Geändert hat sich genau eine Prüfsumme, die Antwort der Löschlauf-Vorschau
      in „loeschrolle“ (sie sagt jetzt „Nicht ausführbar“, lib/loeschlauf.mjs). Alle Dateien, alle Status und die
      Bestätigung (403) sind unverändert.
      Nachtrag W-OP-55 (23.12.2026): Referenz neu geschrieben. Geändert hat sich genau eine Prüfsumme, der Vorschautext
      von POST /api/loeschlauf LT in „loeschrolle“ (S3 faellig: true in loeschlauf-sperre.mjs); alle übrigen Status/Dateien unverändert.
      Nachtrag 5B (Betreiberentscheidung 13.12., Rechenstand 5): Referenz neu geschrieben. Geändert hat sich nur die Folge
      „monatsabschluss“: die Antwort von POST /api/monatsabschluss und die Dateien, die den Freeze tragen (Scherbe 2026-10,
      Kern, Stände 2–4) — rv 5 und die Herkunft der Zuschläge (zh). Alle Status und alle übrigen Folgen sind unverändert.
      Handmutanten W147: Löschfrist aus (loeschStichtag null) und Horizont 120 → 20 Tage, beide erkannt.
      Nachtrag P8 (14.12.2026, Prüfzustand der Ist-Zeit): Referenz neu geschrieben. Geändert hat sich nur die Folge
      „stempel-korrektur“ (Antworten und Dateien mit neu geschriebenen Ist-Zeiten, Feld `pruefstand`). Gegenprobe: ohne
      das Feld stimmt die alte Referenz.
      Nachtrag Variante C (01.01.2027, ID 08.04 Lohnfreigabe): Geändert hat sich ausschließlich die Folge „monatsabschluss“
      (Text der Antwort von POST /api/monatsabschluss LT sowie Kern und Stände 2–4 durch die festgeschriebene `regel`).
      Alle Statuscodes, Monatsscherben, Stand 1, stand:aktuell und alle übrigen Folgen bleiben unverändert.
      Diagnose: W147_ZEIGEN=<Datei> hängt die schreibenden ALT-Antworten an diese Datei an.

   Bewusste Abweichungen, etwa für Altfehler nach Betreiberfrage 1, stehen als benannte Einträge in ERLAUBT und
   nirgends sonst. Unter W147 ist ERLAUBT leer.

   Dazu kommt ein Zähler der gelesenen Monatsscherben je Anfrage, für AP 2. Unter ALT liest ein Teil-PUT alle Scherben.
   Jeder Lauf lädt die Server-Module frisch (vi.resetModules); Zähler, Sperren und Zwischenspeicher wirken nicht nach.

   Befund unter ALT (Folge „loeschrolle“, nicht behoben, kein Produktcode in W147): Liegen gespeicherte
   Standort-Ergebnisse jenseits der Gründe-Frist vor, kündigt die Vorschau des Löschlaufs der Leitung „1 Standort-Ergebnis
   entfernt“ an, die Bestätigung endet aber mit 403 STEMPEL_UNVERAENDERLICH. Ohne solche Altlast läuft er durch
   (Folge „loeschlauf“). Das betrifft Betreiberfrage 2. Seit W149 sagt die Vorschau das ehrlich („Nicht ausführbar“,
   pruefungen/w149-loeschlauf-vorschau.test.js). Die Ausführung ist unverändert.
   Der Rahmen prüft sich selbst: Eine verfälschte Datei, eine verfälschte Antwort und ein verfälschter Schreibvorgang
   werden erkannt.

   Aufruf: npx vitest run pruefungen/w147-variante-c-rahmen.test.js
   ========================================================================== */

import { describe, it, expect, beforeAll, afterAll, vi } from "vitest";
import { mkdtemp, rm, readdir, readFile, writeFile, mkdir } from "node:fs/promises";
import { existsSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createHash } from "node:crypto";
import { isDeepStrictEqual } from "node:util";
import { FEST, RAUM, ROLLEN, SZENARIEN, bestandW147 } from "./hilfen/w147-teilput-rahmen.mjs";

/* ---- Feste Zufallsfolge: nur solange ein Lauf aktiv ist (globalThis.__w147), sonst echter Zufall ---- */
vi.mock("node:crypto", async (orig) => {
  const o = await orig();
  const fest = (n) => {
    const l = globalThis.__w147;
    const b = Buffer.alloc(n);
    for (let i = 0; i < n; i++) b[i] = o.createHash("sha256").update(`w147:${l.zufall}:${i >> 5}`).digest()[i & 31];
    l.zufall += 1;
    return b;
  };
  const randomBytes = (n, cb) => {
    if (!globalThis.__w147) return o.randomBytes(n, cb);
    const b = fest(n);
    if (typeof cb === "function") { queueMicrotask(() => cb(null, b)); return undefined; }
    return b;
  };
  const randomUUID = (...a) => {
    if (!globalThis.__w147) return o.randomUUID(...a);
    const h = fest(16).toString("hex");
    return `${h.slice(0, 8)}-${h.slice(8, 12)}-4${h.slice(13, 16)}-8${h.slice(17, 20)}-${h.slice(20, 32)}`;
  };
  return { ...o, randomBytes, randomUUID, default: { ...o, randomBytes, randomUUID } };
});

/* ---- Häppchenbudget des Laufs: null = Vorgabe, 0 = Pause an jeder Stelle, Infinity = ohne Pause ---- */
vi.mock("../server/lib/nachgeben.mjs", async (orig) => {
  const o = await orig();
  const budget = () => (globalThis.__w147 ? globalThis.__w147.budget : null);
  return { ...o,
    nachgeben: () => (budget() === Infinity ? Promise.resolve() : o.nachgeben()),
    inHaeppchen: (it, opt) => (budget() === Infinity ? Promise.resolve(o.synchron(it))
      : budget() === 0 ? o.inHaeppchen(it, { ...opt, budgetMs: 0 }) : o.inHaeppchen(it, opt)),
    haeppchenUhr: (opt) => {
      if (budget() === Infinity) return () => Promise.resolve();
      return o.haeppchenUhr(budget() === 0 ? { ...opt, budgetMs: 0 } : opt);
    } };
});

/* ---- Zähler der gelesenen Scherben und Verfälschung für den Selbsttest, an der Ablage ---- */
vi.mock("../server/lib/ablage.mjs", async (orig) => {
  const o = await orig();
  const SCHERBE = /^scherbe:/;
  return { ...o, getStore: (angabe) => {
    const s = o.getStore(angabe);
    if (s.__w147) return s;
    const get = s.get.bind(s), gwm = s.getWithMetadata.bind(s), setJSON = s.setJSON.bind(s);
    s.get = (k, ...r) => { if (globalThis.__w147 && SCHERBE.test(String(k))) globalThis.__w147.scherbenGelesen += 1; return get(k, ...r); };
    s.getWithMetadata = (k, ...r) => { if (globalThis.__w147 && SCHERBE.test(String(k))) globalThis.__w147.scherbenGelesen += 1; return gwm(k, ...r); };
    s.setJSON = (k, wert, ...r) => {
      const l = globalThis.__w147;
      if (l && l.verfaelschen && SCHERBE.test(String(k)) && wert && typeof wert === "object") wert = { ...wert, w147: 1 };
      return setJSON(k, wert, ...r);
    };
    Object.defineProperty(s, "__w147", { value: true });
    return s;
  } };
});

/* Jeder Lauf startet die Module frisch; alle Läufe zusammen dauern rund eine Minute. */
vi.setConfig({ testTimeout: 600_000, hookTimeout: 120_000 });

const WIRT = "127.0.0.1:3000";
const HIER = path.dirname(fileURLToPath(import.meta.url));
const REFERENZ = path.join(HIER, "hilfen", "w147-alt", "referenz.json");
const kopie = (x) => JSON.parse(JSON.stringify(x));

/** Läufer. ALT ist eingefroren; NEU ist der Platz für Variante C (AP 2–7 setzen hier den Schalter). */
const ALT = Object.freeze({ name: "ALT (Stufe 1)", umgebung: { CENTRIC_TEILSPEICHERUNG: "true" } });
const NEU = Object.freeze({ name: "NEU (bis AP 7 gleich Stufe 1)", umgebung: { CENTRIC_TEILSPEICHERUNG: "true" } });
/** Benannte, bewusste Abweichungen NEU gegen ALT: { "<szenario>": { grund, pruefen(alt, neu) } }. Unter W147 leer. */
const ERLAUBT = Object.freeze({});

const UMGEBUNG_VORHER = { CENTRIC_ABLAGE: process.env.CENTRIC_ABLAGE, CENTRIC_PFEFFER: process.env.CENTRIC_PFEFFER };
beforeAll(() => {
  process.env.CENTRIC_ABLAGE = "dateien";
  process.env.CENTRIC_PFEFFER = "pfeffer-nur-zum-pruefen-0123456789";
});
afterAll(() => {
  globalThis.__w147 = null;
  for (const [k, v] of Object.entries(UMGEBUNG_VORHER)) if (v === undefined) delete process.env[k]; else process.env[k] = v;
});

/** Frische Module je Lauf: kein Zähler, keine Sperre und kein Zwischenspeicher eines früheren Laufs wirkt nach
    (die Uhr steht, Zeitfenster liefen sonst über Läufe hinweg voll). Die Mocks oben bleiben bestehen. */
async function frischeModule() {
  vi.resetModules();
  const schutz = await import("../server/lib/schutz.mjs");
  for (const art of Object.keys(schutz.GRENZEN)) schutz.GRENZEN[art] = { ...schutz.GRENZEN[art], versuche: 100000 };
  const { getStore } = await import("../server/lib/ablage.mjs");
  return {
    laden: () => getStore({ name: "centric", consistency: "strong" }),
    daten: (await import("../server/funktionen/daten.mjs")).default,
    B: await import("../server/lib/bestand.mjs"),
    G: await import("../server/lib/gestalt.mjs"),
    sitzungAnlegen: (await import("../server/lib/sitzungen.mjs")).sitzungAnlegen,
  };
}

/** Alle Dateien unter `wurzel`: relativer Pfad → Text. */
async function baum(wurzel) {
  const aus = {};
  for (const n of (await readdir(wurzel, { recursive: true, withFileTypes: true }))) {
    if (!n.isFile()) continue;
    const p = path.join(n.parentPath ?? n.path, n.name);
    aus[path.relative(wurzel, p).split(path.sep).join("/")] = await readFile(p, "utf8");
  }
  return Object.fromEntries(Object.entries(aus).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)));
}

/**
 * Spielt eine Folge mit einem Läufer. Ergebnis: { antworten: [{ schritt, status, kopf, text, scherben }], dateien }.
 * @param {any} sz @param {{name: string, umgebung: Record<string,string>}} laeufer @param {{budget?: number|null, verfaelschen?: boolean}} [o]
 */
async function lauf(sz, laeufer, { budget = null, verfaelschen = false } = {}) {
  const wurzel = await mkdtemp(path.join(tmpdir(), "centric-w147-"));
  const vorher = { CENTRIC_DATEN: process.env.CENTRIC_DATEN };
  for (const k of Object.keys(laeufer.umgebung)) vorher[k] = process.env[k];
  process.env.CENTRIC_DATEN = wurzel;
  Object.assign(process.env, laeufer.umgebung);
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(FEST.uhr);
  globalThis.__w147 = { zufall: 0, budget, scherbenGelesen: 0, verfaelschen: false };
  let nr = 0;
  const antworten = [];
  try {
    const { laden, daten, B, G, sitzungAnlegen } = await frischeModule();
    await B.bestandSchreiben(laden(), RAUM, G.personenAngleichen(G.uebergabenAngleichen(bestandW147({ altfehler: !!sz.altfehler, standortAlt: sz.standortAlt !== false }))),
      { durch: "Pruefung" });
    const token = {};
    for (const [k, r] of Object.entries(ROLLEN))
      token[k] = (await sitzungAnlegen({ bestand: RAUM, name: `V N${r.person}`, rolle: r.rolle, person: r.person, betrieb: r.betrieb,
        mandantId: r.mandantId, einheit: null }, 2 * 3600 * 1000)).token;
    globalThis.__w147.verfaelschen = verfaelschen;

    async function anfrage(schritt, rolle, pfad, methode, rumpf) {
      nr += 1;
      const kopf = { host: WIRT, origin: `http://${WIRT}`, "x-forwarded-for": `10.147.${Math.floor(nr / 250) % 250}.${nr % 250}`,
        authorization: `Bearer ${token[rolle]}` };
      if (methode !== "GET") kopf["content-type"] = "application/json";
      const vorZaehler = globalThis.__w147.scherbenGelesen;
      const a = await daten(new Request(`http://${WIRT}${pfad}`, { method: methode, headers: kopf,
        ...(methode === "GET" ? {} : { body: JSON.stringify(rumpf || {}) }) }), {});
      const text = await a.text();
      antworten.push({ schritt: `${schritt} ${rolle}`, status: a.status, kopf: [...a.headers.entries()].sort(), text,
        scherben: globalThis.__w147.scherbenGelesen - vorZaehler });
      try { return JSON.parse(text); } catch { return null; }
    }
    const api = {
      lesen: (r) => anfrage("GET /api/bestand", r, "/api/bestand", "GET"),
      teile: (r, rumpf) => anfrage("POST /api/bestand/teile", r, "/api/bestand/teile", "POST", rumpf),
      voll: (r, rumpf) => anfrage("PUT /api/bestand", r, "/api/bestand", "PUT", rumpf),
      stempeln: (r, art) => anfrage(`POST /api/stempeln ${art}`, r, "/api/stempeln", "POST", { datum: FEST.heute, art }),
      korrektur: (r, rumpf) => anfrage("POST /api/stempel-korrektur", r, "/api/stempel-korrektur", "POST", rumpf),
      abschluss: (r, rumpf) => anfrage("POST /api/monatsabschluss", r, "/api/monatsabschluss", "POST", rumpf),
      loeschlauf: (r, rumpf) => anfrage("POST /api/loeschlauf", r, "/api/loeschlauf", "POST", rumpf),
      /** Rumpf des Teil-PUTs wie die Oberfläche: Zellen mit altem Wert, Kernfelder mit Basis-Version. */
      delta(g, rolle, zellen, kern = {}) {
        const m = g.bestand.mandanten[ROLLEN[rolle].betrieb] || g.bestand.mandanten[0];
        const k = {};
        for (const [feld, fn] of Object.entries(kern)) k[feld] = { basis: g.teile.versionen[`kern:${feld}`], wert: fn(kopie(m[feld])) };
        return { format: 1, epoche: g.teile.epoche, durch: "Pruefung", ...(Object.keys(k).length ? { kern: k } : {}),
          zellen: zellen.map((c) => ({ feld: c.feld, k: c.k,
            alt: Object.prototype.hasOwnProperty.call(m[c.feld] || {}, c.k) ? m[c.feld][c.k] : null, neu: c.neu })) };
      },
      vollRumpf(g, aendern) { const b = kopie(g.bestand); aendern(b.mandanten[0]); return { bestand: b, etag: g.etag, durch: "Pruefung" }; },
    };
    await sz.schritte(api);
    globalThis.__w147.verfaelschen = false;
    return { antworten, dateien: await baum(wurzel) };
  } finally {
    globalThis.__w147 = null;
    vi.useRealTimers();
    for (const [k, v] of Object.entries(vorher)) if (v === undefined) delete process.env[k]; else process.env[k] = v;
    await rm(wurzel, { recursive: true, force: true });
  }
}

const json = (t) => { try { return { ok: true, w: JSON.parse(t) }; } catch { return { ok: false, w: t }; } };

/** Unterschiede zweier Läufe, ohne Maske: Liste lesbarer Befunde (leer = gleich). */
function unterschiede(a, b) {
  const aus = [];
  if (a.antworten.length !== b.antworten.length) aus.push(`Anzahl Antworten ${a.antworten.length} ≠ ${b.antworten.length}`);
  a.antworten.forEach((x, i) => {
    const y = b.antworten[i];
    if (!y) return;
    if (x.schritt !== y.schritt) aus.push(`#${i} Schritt ${x.schritt} ≠ ${y.schritt}`);
    if (x.status !== y.status) aus.push(`#${i} ${x.schritt}: Status ${x.status} ≠ ${y.status}`);
    if (!isDeepStrictEqual(x.kopf, y.kopf)) aus.push(`#${i} ${x.schritt}: Kopfzeilen ${JSON.stringify(x.kopf)} ≠ ${JSON.stringify(y.kopf)}`);
    const jx = json(x.text), jy = json(y.text);
    if (x.text !== y.text || !isDeepStrictEqual(jx, jy)) aus.push(`#${i} ${x.schritt}: Text ${x.text.slice(0, 300)} ≠ ${y.text.slice(0, 300)}`);
  });
  const ka = Object.keys(a.dateien), kb = Object.keys(b.dateien);
  for (const k of ka) if (!(k in b.dateien)) aus.push(`Datei nur in A: ${k}`);
  for (const k of kb) if (!(k in a.dateien)) aus.push(`Datei nur in B: ${k}`);
  for (const k of ka) {
    if (!(k in b.dateien)) continue;
    const ta = a.dateien[k], tb = b.dateien[k];
    if (ta !== tb || !isDeepStrictEqual(json(ta), json(tb))) aus.push(`Datei ${k}: ${ta.slice(0, 200)} ≠ ${tb.slice(0, 200)}`);
  }
  return aus;
}

const sha = (t) => createHash("sha256").update(t).digest("hex");
/** Prüfsummen eines Laufs für die eingefrorene Referenz: die schreibenden Antworten und die Bestandsablage „centric/"
    (Kern, Scherben, Stände). Lesen, Sitzungen, Takt und Spur vergleicht nur Lauf gegen Lauf; so bricht die Referenz
    nicht an Änderungen, die mit dem Teil-PUT nichts zu tun haben. */
const abdruckLauf = (e) => ({
  antworten: e.antworten.filter((x) => !x.schritt.startsWith("GET"))
    .map((x) => ({ schritt: x.schritt, status: x.status, kopf: sha(JSON.stringify(x.kopf)), text: sha(x.text) })),
  dateien: Object.fromEntries(Object.entries(e.dateien).filter(([k]) => k.startsWith("centric/")).map(([k, t]) => [k, sha(t)])),
});

/* ------------------------------------------------------------------ Läufe einmal je Folge */
const ERG = new Map();
async function ergebnisse(sz) {
  if (!ERG.has(sz.name)) {
    ERG.set(sz.name, {
      alt: await lauf(sz, ALT),
      altNochmal: await lauf(sz, ALT),
      neu0: await lauf(sz, NEU, { budget: 0 }),
      neuOhne: await lauf(sz, NEU, { budget: Infinity }),
    });
  }
  return ERG.get(sz.name);
}

describe("W147 Rahmen: der Lauf ist bestimmt (Voraussetzung für Vergleiche ohne Maske)", () => {
  it.each(SZENARIEN.map((s) => [s.name, s]))("%s: ALT zweimal → byte-gleich", async (_n, sz) => {
    const e = await ergebnisse(sz);
    expect(unterschiede(e.alt, e.altNochmal)).toEqual([]);
  });
});

describe("W147 Rahmen: NEU gegen ALT ohne Maske, Häppchenbudget 0 und ∞", () => {
  it.each(SZENARIEN.map((s) => [s.name, s]))("%s", async (name, sz) => {
    const e = await ergebnisse(sz);
    for (const neu of [e.neu0, e.neuOhne]) {
      const u = unterschiede(e.alt, neu);
      if (ERLAUBT[name]) ERLAUBT[name].pruefen(e.alt, neu, u);
      else expect(u).toEqual([]);
    }
  });
});

describe("W147 Rahmen: eingefrorene Referenz der ALT-Läufe", () => {
  it("ALT gleich der Referenz pruefungen/hilfen/w147-alt/referenz.json", async () => {
    const ist = {};
    for (const sz of SZENARIEN) ist[sz.name] = abdruckLauf((await ergebnisse(sz)).alt);
    if (process.env.W147_REFERENZ_SCHREIBEN === "1") {
      await mkdir(path.dirname(REFERENZ), { recursive: true });
      await writeFile(REFERENZ, `${JSON.stringify({ quelle: "W147 (Zweig w147/variante-c-ap1), ALT = Stufe 1 (CENTRIC_TEILSPEICHERUNG=true), feste Uhr und Zufallsfolge; nicht ändern ohne begründeten Nachtrag",
        szenarien: ist }, null, 1)}\n`);
    }
    expect(existsSync(REFERENZ), "Referenz fehlt").toBe(true);
    const ref = JSON.parse(readFileSync(REFERENZ, "utf8")).szenarien;
    expect(Object.keys(ist)).toEqual(Object.keys(ref));
    for (const n of Object.keys(ref)) expect(ist[n], n).toEqual(ref[n]);
  });
});

describe("W147 Rahmen: die Folgen decken, was der Entwurf verlangt", () => {
  it("Annahmen und Absagen kommen vor (sonst prüfte der Vergleich nur den glatten Weg)", async () => {
    const status = new Map();
    for (const sz of SZENARIEN) status.set(sz.name, (await ergebnisse(sz)).alt.antworten.filter((a) => !a.schritt.startsWith("GET")).map((a) => a.status));
    if (process.env.W147_ZEIGEN) for (const sz of SZENARIEN) for (const a of (await ergebnisse(sz)).alt.antworten) if (!a.schritt.startsWith("GET")) await writeFile(process.env.W147_ZEIGEN, `${sz.name} ${a.schritt} ${a.status} ${a.scherben} ${a.text.slice(0, 260)}\n`, { flag: "a" });
    const alle = [...status.values()].flat();
    expect(alle.filter((s) => s === 200).length).toBeGreaterThan(10);
    expect(alle.filter((s) => s >= 400).length).toBeGreaterThan(3);
    expect(Object.fromEntries(status)).toMatchInlineSnapshot(`
      {
        "altfehler": [
          200,
          403,
          200,
        ],
        "jahresgrenze": [
          200,
          403,
          200,
        ],
        "loeschlauf": [
          200,
          200,
          200,
        ],
        "loeschrolle": [
          200,
          403,
          422,
          200,
          403,
        ],
        "monatsabschluss": [
          200,
          403,
          200,
          200,
        ],
        "monatsgrenze": [
          403,
          200,
          403,
        ],
        "stempel-korrektur": [
          200,
          200,
          200,
          422,
          200,
        ],
        "strukturaenderung": [
          200,
          403,
          200,
          200,
        ],
        "veralteter-stand": [
          200,
          200,
          409,
          409,
          200,
        ],
        "zellwechsel": [
          200,
          200,
        ],
        "zwei-betriebe": [
          200,
          200,
          200,
        ],
      }
    `);
  });

  it("Zähler der gelesenen Scherben: unter ALT liest jeder angenommene Teil-PUT alle Scherben des Raums", async () => {
    const e = await ergebnisse(SZENARIEN[0]);
    const scherben = Object.keys(e.alt.dateien).filter((k) => /scherbe/.test(k)).length;
    expect(scherben).toBeGreaterThan(30);
    const teile = e.alt.antworten.filter((a) => a.schritt.startsWith("POST /api/bestand/teile") && a.status === 200);
    expect(teile.length).toBeGreaterThan(0);
    for (const a of teile) expect(a.scherben, a.schritt).toBeGreaterThanOrEqual(scherben);
  });
});

describe("W147 Rahmen prüft sich selbst: Abweichungen werden erkannt", () => {
  it("verfälschte Datei, Antwort, Kopfzeile, fehlende Datei", async () => {
    const e = await ergebnisse(SZENARIEN[0]);
    const k = Object.keys(e.alt.dateien).find((x) => /scherbe/.test(x));
    const d = { ...e.alt, dateien: { ...e.alt.dateien, [k]: e.alt.dateien[k].replace(/"F"/, "\"N\"") } };
    expect(unterschiede(e.alt, d).join("\n")).toContain(`Datei ${k}`);
    const i = e.alt.antworten.findIndex((a) => a.schritt.startsWith("POST"));
    const t = { ...e.alt, antworten: e.alt.antworten.map((a, j) => (j === i ? { ...a, text: `${a.text} ` } : a)) };
    expect(unterschiede(e.alt, t).join("\n")).toContain(`#${i}`);
    const h = { ...e.alt, antworten: e.alt.antworten.map((a, j) => (j === i ? { ...a, kopf: [...a.kopf, ["x-w147", "1"]] } : a)) };
    expect(unterschiede(e.alt, h).join("\n")).toContain("Kopfzeilen");
    const { [k]: _weg, ...rest } = e.alt.dateien;
    expect(unterschiede(e.alt, { ...e.alt, dateien: rest }).join("\n")).toContain(`Datei nur in A: ${k}`);
  });

  it("ein verfälschter Schreibvorgang über den Handler wird erkannt", async () => {
    const e = await ergebnisse(SZENARIEN[0]);
    const f = await lauf(SZENARIEN[0], NEU, { verfaelschen: true });
    const u = unterschiede(e.alt, f);
    expect(u.some((x) => /^Datei .*scherbe/.test(x)), u.join("\n")).toBe(true);
  });
});
