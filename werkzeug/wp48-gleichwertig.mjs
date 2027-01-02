/* ==========================================================================
   W217 (WP-48.9, 4.4 Nr. 6): Gleichwertigkeit des Teilwegs gegen den Voll-Weg als Orakel

   Zwei Räume mit demselben Bestand (fester Startwert, wp48-lastdaten.mjs):
     - Raum T: dieselbe Folge von Einzeländerungen über den echten Handler (POST /api/bestand/teile, Teilweg);
     - Raum V: dieselbe Folge auf einem lokalen Bestand angewandt und über den Voll-Weg geschrieben
       (bestandSchreiben mit dem ganzen Bestand, ohne HTTP und damit ohne die 6-MB-Grenze des Rumpfs).
   Gleichwertig heißt: der streng gelesene Bestand beider Räume ist danach kanonisch gleich (Hash und Länge).
   Nur Werkzeug; Wegwerfablage unter dem Temp-Ordner, Produktcode unverändert.
   ========================================================================== */
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { performance } from "node:perf_hooks";
import { personenAngleichen } from "../server/lib/gestalt.mjs";
import { lastBestand, bestandHash, bestandHashUndLaenge, kanonisch } from "./wp48-lastdaten.mjs";
import { LAUFEND } from "./wp48-messung.mjs";

const ZYKLUS_LAENGE = 9;
const tageDes = (monat) => {
  const [j, mo] = monat.split("-").map(Number);
  const n = new Date(Date.UTC(j, mo, 0)).getUTCDate();
  return Array.from({ length: n }, (_, i) => `${monat}-${String(i + 1).padStart(2, "0")}`);
};
const tagIndex = (d) => Math.floor(Date.UTC(+d.slice(0, 4), +d.slice(5, 7) - 1, +d.slice(8, 10)) / 86400000);

/** Eine Zelle des laufenden Monats, die zwischen „frei" und „F" wechseln kann (zweiter freier Tag des Rhythmus, ohne
    Abweichung in den Nachbartagen). Wie in wp48-messung.mjs, hier ohne Abhängigkeit auf dessen Innenleben. */
export function freieZelle(mandant, i) {
  const ab = mandant.abweichungen;
  for (const d of tageDes(LAUFEND)) {
    const t = tagIndex(d);
    if (((t + (i % 8)) % ZYKLUS_LAENGE + ZYKLUS_LAENGE) % ZYKLUS_LAENGE !== 7) continue;
    const nachbarn = [-2, -1, 0, 1].map((x) => new Date((t + x) * 86400000).toISOString().slice(0, 10));
    if (nachbarn.every((x) => !(`p${i + 1}|${x}` in ab))) return `p${i + 1}|${d}`;
  }
  throw new Error(`keine freie Zelle für p${i + 1}`);
}

/** Erster Pfad, an dem zwei JSON-Werte abweichen (für den Befund); null, wenn gleich. */
export function ersterUnterschied(a, b, pfad = "") {
  if (kanonisch(a) === kanonisch(b)) return null;
  if (a && b && typeof a === "object" && typeof b === "object" && Array.isArray(a) === Array.isArray(b)) {
    for (const k of new Set([...Object.keys(a), ...Object.keys(b)])) {
      const u = ersterUnterschied(a[k], b[k], `${pfad}/${k}`);
      if (u) return u;
    }
  }
  return pfad || "/";
}

/**
 * @param {number} n       Personen
 * @param {number} monate  Monate
 * @param {{schritte?: number}} [o]  Anzahl Einzeländerungen (Vorgabe 8, dazu zwei Rücknahmen)
 */
export async function gleichwertigMessen(n, monate, o = {}) {
  const wurzel = await mkdtemp(path.join(tmpdir(), "wp48-gleich-"));
  const alt = { daten: process.env.CENTRIC_DATEN, ablage: process.env.CENTRIC_ABLAGE, teil: process.env.CENTRIC_TEILSPEICHERUNG };
  process.env.CENTRIC_DATEN = wurzel;
  process.env.CENTRIC_ABLAGE = "dateien";
  process.env.CENTRIC_PFEFFER = process.env.CENTRIC_PFEFFER || "pfeffer-nur-zum-pruefen-messung-0123456789";
  process.env.CENTRIC_TEILSPEICHERUNG = "true";
  const logAlt = console.log; const warnAlt = console.warn;
  console.log = () => {}; console.warn = () => {};
  const aus = { personen: n, monate, orakel: "voll-weg (bestandSchreiben, ganzer Bestand, ohne HTTP)" };
  try {
    const { bestandSchreiben, bestandLesenStreng } = await import("../server/lib/bestand.mjs");
    const { sitzungAnlegen } = await import("../server/lib/sitzungen.mjs");
    const { getStore } = await import("../server/lib/ablage.mjs");
    const daten = (await import("../server/funktionen/daten.mjs")).default;
    const store = getStore({ name: "centric", consistency: "strong" });
    let ip = 0;
    const anfrage = async (pfad, methode, token, rumpf) => {
      const text = rumpf === undefined ? undefined : JSON.stringify(rumpf);
      ip = (ip + 1) % 60000;
      const a = await daten(new Request(`http://127.0.0.1:3000/api/${pfad}`, { method: methode,
        headers: { host: "127.0.0.1:3000", origin: "http://127.0.0.1:3000", "content-type": "application/json",
          "x-forwarded-for": `10.${(ip >> 8) & 255}.${ip & 255}.11`, authorization: `Bearer ${token}`,
          ...(text ? { "content-length": String(Buffer.byteLength(text)) } : {}) },
        ...(text ? { body: text } : {}) }), {});
      const roh = await a.text();
      let d = {};
      try { d = JSON.parse(roh); } catch { /* leer */ }
      return { status: a.status, daten: d };
    };
    const ohneMindest = (b) => { for (const d of b.mandanten[0].dienstarten) { d.mindest = { mo_do: 0, fr: 0, sa: 0, so: 0 }; d.mindestQual = {}; } return b; };
    let start = personenAngleichen(ohneMindest(lastBestand(n, monate)));
    const mandantId = start.mandanten[0].id;
    const laufendAb = {};
    {
      const ab = start.mandanten[0].abweichungen;
      const tage = tageDes(LAUFEND);
      const t0 = tagIndex(tage[0]) - 2, t1 = tagIndex(tage[tage.length - 1]) + 1;
      const erlaubteTage = new Set();
      for (let t = t0; t <= t1; t++) erlaubteTage.add(new Date(t * 86400000).toISOString().slice(0, 10));
      for (const k of Object.keys(ab)) {
        const sep = k.indexOf("|");
        if (sep >= 0 && erlaubteTage.has(k.slice(sep + 1))) laufendAb[k] = ab[k];
      }
    }
    aus.startHash = bestandHash(start);
    const rT = `mess-gleich-t-${n}-${monate}`, rV = `mess-gleich-v-${n}-${monate}`;
    await bestandSchreiben(store, rT, start, { durch: "Mess" });
    await bestandSchreiben(store, rV, start, { durch: "Mess" });
    start = null;
    const tokenT = (await sitzungAnlegen({ bestand: rT, name: "L", rolle: "leitung", person: "p1", betrieb: 0,
      mandantId, einheit: null }, 3600 * 1000)).token;
    const epoche = await (async () => {
      const g = await anfrage("bestand", "GET", tokenT);
      if (g.status !== 200) throw new Error(`GET Raum T: ${g.status}`);
      return g.daten.teile && g.daten.teile.epoche;
    })();
    /* Folge: bis zu `schritte` Zellen verschiedener Personen auf „F" (eine Zelle, die eine sperrende Regel verletzt, etwa
       die Ruhezeit, wird übersprungen und gezählt), dann zwei davon zurück auf frei. Der Voll-Weg bekommt genau die Schritte,
       die der Teilweg angenommen hat. */
    const schritte = o.schritte || 8;
    const angenommen = [];
    aus.uebersprungen = 0;
    aus.teilStatus = {};
    const teil = async (z) => {
      const r = await anfrage("bestand/teile", "POST", tokenT, { format: 1, epoche, zellen: [{ feld: "abweichungen", k: z.k, alt: z.alt, neu: z.neu }] });
      aus.teilStatus[r.status] = (aus.teilStatus[r.status] || 0) + 1;
      if (r.status === 200) return true;
      if (r.daten && r.daten.code === "REGEL_SPERRE") return false;
      throw new Error(`Teil-PUT ${r.status} ${JSON.stringify(r.daten).slice(0, 200)}`);
    };
    const t0 = performance.now();
    for (let i = 1; angenommen.length < schritte && i < n; i++) {
      const z = { k: freieZelle({ abweichungen: laufendAb }, i), alt: null, neu: "F" };
      if (await teil(z)) angenommen.push(z); else aus.uebersprungen++;
    }
    const folge = [...angenommen];
    for (const z of angenommen.slice(0, 2)) {
      const r = { k: z.k, alt: "F", neu: null };
      if (await teil(r)) folge.push(r);
    }
    aus.teilwegMs = Math.round(performance.now() - t0);
    /* Voll-Weg: dieselbe Folge, ein Schreibvorgang je Schritt wie beim Teilweg. */
    let erwartet = (await bestandLesenStreng(store, rV)).bestand;
    const t1 = performance.now();
    for (const z of folge) {
      const ab = erwartet.mandanten[0].abweichungen;
      if (z.neu === null) delete ab[z.k]; else ab[z.k] = z.neu;
      await bestandSchreiben(store, rV, erwartet, { durch: "Mess" });
    }
    erwartet = null;
    aus.vollwegMs = Math.round(performance.now() - t1);
    let lT = await bestandLesenStreng(store, rT);
    const tErg = bestandHashUndLaenge(lT.bestand);
    lT = null;
    let lV = await bestandLesenStreng(store, rV);
    const vErg = bestandHashUndLaenge(lV.bestand);
    lV = null;
    aus.schritte = folge.length;
    aus.hashTeilweg = tErg.hash;
    aus.hashVollweg = vErg.hash;
    aus.laengeTeilweg = tErg.laenge;
    aus.laengeVollweg = vErg.laenge;
    aus.gleichwertig = aus.hashTeilweg === aus.hashVollweg;
    aus.ersterUnterschied = aus.gleichwertig
      ? null
      : ersterUnterschied((await bestandLesenStreng(store, rT)).bestand, (await bestandLesenStreng(store, rV)).bestand);
    aus.geaendertGegenStart = aus.hashVollweg !== aus.startHash;   // die Folge hat wirklich etwas geändert
  } finally {
    for (const [k, v] of [["CENTRIC_DATEN", alt.daten], ["CENTRIC_ABLAGE", alt.ablage], ["CENTRIC_TEILSPEICHERUNG", alt.teil]])
      if (v === undefined) delete process.env[k]; else process.env[k] = v;
    console.log = logAlt; console.warn = warnAlt;
    await rm(wurzel, { recursive: true, force: true }).catch(() => {});
  }
  return aus;
}
