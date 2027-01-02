/* ==========================================================================
   W177: Prüfnetz und Vergleichsorakel für Variante C (Betreiberbeschluss F22, 1b und 2b)
   Grundlage: docs/acc45/VARIANTE-C-ENTWURF.md §5 „Prüfnetz“, Rahmen W147 (pruefungen/hilfen/w147-teilput-rahmen.mjs).

   Dieses Modul enthält den Läufer und die Vergleiche. Die Fälle und die Mocks (feste Zufallsfolge) stehen in
   pruefungen/w177-variante-c-netz.test.js; vi.mock wirkt nur dort, gilt aber für alle Module, die ein Lauf lädt.
   Kein Produktcode, kein Schalter. Alle Daten sind synthetisch (Ausgangsbestand aus W147).

   Orakel: Der heutige VOLLWEG (PUT /api/bestand) ist die Referenz. Derselbe Schritt läuft einmal über den Vollweg und
   einmal über den Weg NEU (heute der Teilweg Stufe 1, ab AP 7 mit CENTRIC_TEILPUT_INKREMENTELL). Verglichen werden
   Status, Fehlercode, Fehlertext und am Ende der gespeicherte Bestand (streng gelesen, ohne Maske).
   ========================================================================== */

import { mkdtemp, rm, readdir, readFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { isDeepStrictEqual } from "node:util";
import { FEST, RAUM, bestandW147 } from "./w147-teilput-rahmen.mjs";

export { FEST, RAUM };
export const WIRT = "127.0.0.1:3000";
export const kopie = (x) => JSON.parse(JSON.stringify(x));

/** Rollen des Netzes: die vier aus W147 und ein Betriebsrat ohne Schreibrecht. */
export const ROLLEN = Object.freeze({
  LT: { rolle: "leitung", person: "l1", betrieb: 0, mandantId: "m1" },
  PL: { rolle: "planer", person: "p1", betrieb: 0, mandantId: "m1" },
  A1: { rolle: "mitarbeiter", person: "a1", betrieb: 0, mandantId: "m1" },
  L2: { rolle: "leitung", person: "l2", betrieb: 1, mandantId: "m2" },
  BR: { rolle: "betriebsrat", person: null, betrieb: 0, mandantId: "m1" },
});

/** Ausgangsbestand mit wählbaren Altfehlern in UNVERÄNDERTEN historischen Monaten (Fälle zu 1b). */
export function ausgangsbestand({ altfehler = [], standortAlt = true, zusatz } = {}) {
  const b = bestandW147({ standortAlt });
  const m1 = b.mandanten[0];
  for (const f of altfehler) ALTFEHLER[f].legen(m1);
  if (typeof zusatz === "function") zusatz(b);
  return b;
}

/** Altfehler, alle in Monaten, die keine Folge berührt (2025-02 bis 2025-05). */
export const ALTFEHLER = Object.freeze({
  ruhezeit: { text: "Nacht vor Früh (Ruhezeit verletzt)", legen(m) { m.abweichungen["m0|2025-04-09"] = "N"; m.abweichungen["m0|2025-04-10"] = "F"; } },
  dienstartUnbekannt: { text: "Einteilung mit unbekannter Dienstart", legen(m) { m.abweichungen["b1|2025-02-04"] = "X"; } },
  pauseUnplausibel: { text: "Ist-Zeit mit Pause 999", legen(m) { m.erfassung["a1|2025-03-03"] = { ...m.erfassung["a1|2025-03-03"], pause: 999 }; } },
  wertFalscherTyp: { text: "Einteilung mit Zahl statt Kennung", legen(m) { m.abweichungen["b1|2025-05-04"] = 7; } },
  istOhneEnde: { text: "Ist-Zeit ohne Ende, bestätigt", legen(m) { m.erfassung["b1|2025-03-17"] = { start: "06:00", bestaetigt: true, grund: "" }; } },
  kalendertagUngueltig: { text: "Einteilung am 30.02.", legen(m) { m.abweichungen["b1|2025-02-30"] = "F"; } },
  istZeitUngueltig: { text: "Ist-Zeit 25:99", legen(m) { m.erfassung["m0|2025-03-24"] = { start: "25:99", ende: "14:00", bestaetigt: false, grund: "" }; } },
  pauseTyp: { text: "Pause als Text", legen(m) { m.erfassung["m0|2025-03-25"] = { start: "06:00", ende: "14:00", bestaetigt: false, grund: "", pause: "x" }; } },
  personUnbekannt: { text: "Einteilung einer unbekannten Person", legen(m) { m.abweichungen["zz9|2025-02-11"] = "F"; } },
  eingefrorenWiderspruch: { text: "abgeschlossener Monat, Ist widerspricht dem eingefrorenen Stand",
    legen(m) { m.monatsabschluss["2025-03"] = { am: "2025-04-02T08:00:00.000Z", von: "l1" };
      m.istEingefroren["2025-03"] = { "a1|2025-03-03": { start: "07:00", ende: "15:00" } }; } },
  stempelOhneIst: { text: "Stempel mit Ende vor Beginn", legen(m) { m.einstempeln["b1|2025-03-10"] = { start: "14:00", ende: "06:00", quelle: "app" }; } },
});

/** Alle Dateien unter `wurzel`: relativer Pfad → Text, sortiert. */
export async function baum(wurzel) {
  const aus = {};
  for (const n of (await readdir(wurzel, { recursive: true, withFileTypes: true }))) {
    if (!n.isFile()) continue;
    const p = path.join(n.parentPath ?? n.path, n.name);
    aus[path.relative(wurzel, p).split(path.sep).join("/")] = await readFile(p, "utf8");
  }
  return Object.fromEntries(Object.entries(aus).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)));
}

const json = (t) => { try { return { ok: true, w: JSON.parse(t) }; } catch { return { ok: false, w: t }; } };

/** Unterschiede zweier Läufe Byte für Byte (Antworten mit Kopfzeilen und Text, alle Dateien): wie W147, ohne Maske. */
export function unterschiede(a, b) {
  const aus = [];
  if (a.antworten.length !== b.antworten.length) aus.push(`Anzahl Antworten ${a.antworten.length} ≠ ${b.antworten.length}`);
  a.antworten.forEach((x, i) => {
    const y = b.antworten[i];
    if (!y) return;
    if (x.schritt !== y.schritt) aus.push(`#${i} Schritt ${x.schritt} ≠ ${y.schritt}`);
    if (x.status !== y.status) aus.push(`#${i} ${x.schritt}: Status ${x.status} ≠ ${y.status}`);
    if (!isDeepStrictEqual(x.kopf, y.kopf)) aus.push(`#${i} ${x.schritt}: Kopfzeilen`);
    if (x.text !== y.text || !isDeepStrictEqual(json(x.text), json(y.text))) aus.push(`#${i} ${x.schritt}: Text ${x.text.slice(0, 200)} ≠ ${y.text.slice(0, 200)}`);
  });
  for (const k of Object.keys(a.dateien)) if (!(k in b.dateien)) aus.push(`Datei nur in A: ${k}`);
  for (const k of Object.keys(b.dateien)) if (!(k in a.dateien)) aus.push(`Datei nur in B: ${k}`);
  for (const k of Object.keys(a.dateien)) if (k in b.dateien && a.dateien[k] !== b.dateien[k]) aus.push(`Datei ${k}`);
  return aus;
}

const geparst = (t) => { try { return { ok: true, w: JSON.parse(t) }; } catch { return { ok: false }; } };
/** Inhalt gleich: JSON ohne Schlüsselreihenfolge, Zeilenprotokolle je Zeile, sonst Text. */
export function inhaltGleich(a, b) {
  if (a === b) return true;
  const ja = geparst(a), jb = geparst(b);
  /* Hülle der Dateiablage: `etag` ist der Hash der Bytes — bei gleichem Inhalt in anderer Schlüsselfolge anders. */
  const ohneEtag = (w) => (w && typeof w === "object" && "fassung" in w && "daten" in w ? { ...w, etag: null } : w);
  if (ja.ok && jb.ok) return isDeepStrictEqual(ohneEtag(ja.w), ohneEtag(jb.w));
  const la = a.split("\n"), lb = b.split("\n");
  return la.length === lb.length && la.every((x, i) => x === lb[i] || (geparst(x).ok && geparst(lb[i]).ok && isDeepStrictEqual(geparst(x).w, geparst(lb[i]).w)));
}

/** Das Ergebnis eines Schritts für das Orakel: Status, Code, Fehler, Text (bei Absagen), sonst nur der Status. */
export function ausgang(a) {
  const j = json(a.text).w || {};
  return a.status >= 400 ? { status: a.status, code: j.code ?? null, fehler: j.fehler ?? null, text: j.text ?? null } : { status: a.status };
}

/** Feldweise Unterschiede zweier gespeicherter Bestände (ohne Maske): Liste „<betrieb>.<feld>[.<schlüssel>]“. */
export function bestandUnterschiede(a, b) {
  const aus = [];
  const ma = new Map((a.mandanten || []).map((m) => [m.id, m])), mb = new Map((b.mandanten || []).map((m) => [m.id, m]));
  for (const id of new Set([...ma.keys(), ...mb.keys()])) {
    const x = ma.get(id) || {}, y = mb.get(id) || {};
    for (const f of new Set([...Object.keys(x), ...Object.keys(y)])) {
      if (isDeepStrictEqual(x[f], y[f])) continue;
      const ox = x[f] && typeof x[f] === "object" && !Array.isArray(x[f]), oy = y[f] && typeof y[f] === "object" && !Array.isArray(y[f]);
      if (ox && oy) {
        for (const k of new Set([...Object.keys(x[f]), ...Object.keys(y[f])])) if (!isDeepStrictEqual(x[f][k], y[f][k])) aus.push(`${id}.${f}.${k}`);
      } else aus.push(`${id}.${f}`);
    }
  }
  for (const f of new Set([...Object.keys(a), ...Object.keys(b)])) if (f !== "mandanten" && !isDeepStrictEqual(a[f], b[f])) aus.push(f);
  return aus.sort();
}

let gehalteneModule = null;
let laufZaehler = 0;

async function moduleLaden(vi, halten) {
  if (halten && gehalteneModule) return gehalteneModule;
  vi.resetModules();
  const schutz = await import("../../server/lib/schutz.mjs");
  for (const art of Object.keys(schutz.GRENZEN)) schutz.GRENZEN[art] = { ...schutz.GRENZEN[art], versuche: 100000 };
  const ablage = await import("../../server/lib/ablage.mjs");
  const daten = (await import("../../server/funktionen/daten.mjs")).default;
  const B = await import("../../server/lib/bestand.mjs");
  const G = await import("../../server/lib/gestalt.mjs");
  const { sitzungAnlegen } = await import("../../server/lib/sitzungen.mjs");
  let leeren = () => {};
  if (halten) {
    const [
      { groesseLeeren },
      { loeschbuchVergessen },
      { widerrufbuchVergessen },
      { kontowiderrufbuchVergessen },
      { widerrufstandRuecksprungVergessen },
      { widerrufbuchVergessen: lohnWiderrufVergessen },
    ] = await Promise.all([
      import("../../server/lib/bestandgroesse.mjs"),
      import("../../server/lib/loeschbuch.mjs"),
      import("../../server/lib/widerrufbuch.mjs"),
      import("../../server/lib/kontowiderrufbuch.mjs"),
      import("../../server/lib/widerrufstand.mjs"),
      import("../../server/lib/lohnfreigabe-zugang.mjs"),
    ]);
    leeren = () => {
      ablage.geteiltLeeren();
      B.geteilterStandLeeren();
      groesseLeeren();
      loeschbuchVergessen();
      widerrufbuchVergessen();
      kontowiderrufbuchVergessen();
      widerrufstandRuecksprungVergessen();
      lohnWiderrufVergessen();
    };
  }
  const m = { getStore: ablage.getStore, daten, B, G, sitzungAnlegen, leeren };
  if (halten) gehalteneModule = m;
  return m;
}

/**
 * Ein Lauf mit frischen Modulen (oder bei `moduleHalten: true` mit wiederverwendeten Modulen und geleerten
 * Zwischenspeichern), fester Uhr (FEST.uhr, wahlweise laeufer.uhr), eigener Ablage und demselben Raumnamen.
 * @param {any} vi  vitest-`vi` der Testdatei (Module zurücksetzen, Uhr)
 * @param {{umgebung: Record<string,string|undefined>, uhr?: number, moduleHalten?: boolean}} laeufer
 * @param {object} bestand  Ausgangsbestand
 * @param {(api: any) => Promise<void>} schritte
 * @returns {Promise<{antworten: any[], dateien: Record<string,string>, gespeichert: any}>}
 */
export async function lauf(vi, laeufer, bestand, schritte) {
  const wurzel = await mkdtemp(path.join(tmpdir(), "centric-w177-"));
  const vorher = { CENTRIC_DATEN: process.env.CENTRIC_DATEN };
  for (const k of Object.keys(laeufer.umgebung)) vorher[k] = process.env[k];
  process.env.CENTRIC_DATEN = wurzel;
  for (const [k, v] of Object.entries(laeufer.umgebung)) if (v === undefined) delete process.env[k]; else process.env[k] = v;
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(laeufer.uhr ?? FEST.uhr);
  globalThis.__w147 = { zufall: 0, budget: null, scherbenGelesen: 0, verfaelschen: false, lauf: ++laufZaehler };
  let nr = 0;
  let mod = null;
  const antworten = [];
  try {
    mod = await moduleLaden(vi, !!laeufer.moduleHalten);
    if (laeufer.moduleHalten) mod.leeren();
    const { getStore, daten, B, G, sitzungAnlegen } = mod;
    const laden = () => getStore({ name: "centric", consistency: "strong" });
    await B.bestandSchreiben(laden(), RAUM, G.personenAngleichen(G.uebergabenAngleichen(kopie(bestand))), { durch: "Pruefung" });
    const token = {};
    for (const [k, r] of Object.entries(ROLLEN))
      token[k] = (await sitzungAnlegen({ bestand: RAUM, name: `V N${r.person || k}`, rolle: r.rolle, person: r.person, betrieb: r.betrieb,
        mandantId: r.mandantId, einheit: null }, 2 * 3600 * 1000)).token;

    async function anfrage(schritt, rolle, pfad, methode, rumpf) {
      nr += 1;
      const kopf = { host: WIRT, origin: `http://${WIRT}`, "x-forwarded-for": `10.177.${Math.floor(nr / 250) % 250}.${nr % 250}`,
        authorization: `Bearer ${token[rolle]}` };
      if (methode !== "GET") kopf["content-type"] = "application/json";
      const a = await daten(new Request(`http://${WIRT}${pfad}`, { method: methode, headers: kopf,
        ...(methode === "GET" ? {} : { body: JSON.stringify(rumpf || {}) }) }), {});
      const text = await a.text();
      const e = { schritt: `${schritt} ${rolle}`, status: a.status, kopf: [...a.headers.entries()].sort(), text };
      antworten.push(e);
      let j = null; try { j = JSON.parse(text); } catch { /* leer */ }
      return { ...e, j };
    }
    const lesen = async (r) => (await anfrage("GET /api/bestand", r, "/api/bestand", "GET")).j;
    const api = {
      lesen,
      /** GET mit Lesefenster (CENTRIC_BESTAND_FENSTER): der Ausschnitt von…bis, dazu die Versionen aller Segmente. */
      lesenFenster: async (r, von, bis) => (await anfrage(`GET /api/bestand?von=${von}&bis=${bis}`, r, `/api/bestand?von=${von}&bis=${bis}`, "GET")).j,
      /** Zufallsfolge auf einen festen Punkt setzen: Vollweg und Teilweg verbrauchen bis dahin verschieden viel Zufall
          (Kennungen); danach erzeugen beide dieselben Kennungen, und die Ablage ist ohne Maske vergleichbar. */
      zufallAb: (n) => { globalThis.__w147.zufall = n; },
      teile: (r, rumpf, n = "") => anfrage(`POST /api/bestand/teile${n}`, r, "/api/bestand/teile", "POST", rumpf),
      voll: (r, rumpf, n = "") => anfrage(`PUT /api/bestand${n}`, r, "/api/bestand", "PUT", rumpf),
      stempeln: (r, art) => anfrage(`POST /api/stempeln ${art}`, r, "/api/stempeln", "POST", { datum: FEST.heute, art }),
      korrektur: (r, rumpf) => anfrage("POST /api/stempel-korrektur", r, "/api/stempel-korrektur", "POST", rumpf),
      abschluss: (r, rumpf) => anfrage("POST /api/monatsabschluss", r, "/api/monatsabschluss", "POST", rumpf),
      loeschlauf: async (r, rumpf) => anfrage("POST /api/loeschlauf", r, "/api/loeschlauf", "POST", rumpf),
      /** Teil-PUT-Rumpf wie die Oberfläche (Zellen mit altem Wert, Kernfelder mit Basis-Version). */
      delta(g, zellen, kern = {}) {
        const m = g.bestand.mandanten[0];
        const k = {};
        for (const [feld, fn] of Object.entries(kern)) k[feld] = { basis: g.teile.versionen[`kern:${feld}`], wert: fn(kopie(m[feld])) };
        return { format: 1, epoche: g.teile.epoche, durch: "Pruefung", ...(Object.keys(k).length ? { kern: k } : {}),
          zellen: zellen.map((c) => ({ feld: c.feld, k: c.k,
            alt: Object.prototype.hasOwnProperty.call(m[c.feld] || {}, c.k) ? m[c.feld][c.k] : null, neu: c.neu })) };
      },
      /** Voll-PUT-Rumpf mit denselben Änderungen (null = Eintrag entfernen). */
      vollRumpf(g, zellen, kern = {}) {
        const b = kopie(g.bestand);
        const m = b.mandanten[0];
        for (const c of zellen) {
          if (!m[c.feld] || typeof m[c.feld] !== "object") m[c.feld] = {};
          if (c.neu === null) delete m[c.feld][c.k]; else m[c.feld][c.k] = kopie(c.neu);
        }
        for (const [feld, fn] of Object.entries(kern)) m[feld] = fn(kopie(m[feld]));
        return { bestand: b, etag: g.etag, durch: "Pruefung" };
      },
      /** Eine Änderung über den Weg `weg` („voll“ = Referenz, „teil“ = NEU), aus frisch gelesenem Stand. */
      async aendern(weg, r, zellen, kern = {}, n = "") {
        const g = await lesen(r);
        if (!g || !g.bestand) return api.voll(r, { bestand: { mandanten: [] } }, `${n} (ohne Lesezugriff)`);
        if (weg === "voll") return api.voll(r, api.vollRumpf(g, zellen, kern), n);
        if (!g.teile && !process.env.CENTRIC_TEILSPEICHERUNG) throw new Error("Teilweg ohne CENTRIC_TEILSPEICHERUNG im Läufer");
        /* Ohne teile-Angaben in der Leseantwort (Rolle ohne Schreibrecht) schickt der Teilweg Epoche und Basis leer —
           so wie eine Oberfläche ohne Versionen; die Absage vergleicht das Orakel. */
        return api.teile(r, api.delta(g.teile ? g : { ...g, teile: { epoche: "", versionen: {} } }, zellen, kern), n);
      },
    };
    await schritte(api);
    const gespeichert = (await B.bestandLesenStreng(laden(), RAUM)).bestand;
    return { antworten, dateien: await baum(wurzel), gespeichert };
  } finally {
    if (laeufer.moduleHalten && mod) mod.leeren();
    globalThis.__w147 = null;
    vi.useRealTimers();
    for (const [k, v] of Object.entries(vorher)) if (v === undefined) delete process.env[k]; else process.env[k] = v;
    await rm(wurzel, { recursive: true, force: true });
  }
}
