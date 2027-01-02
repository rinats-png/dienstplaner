/* ==========================================================================
   VERTRAGSSTATUS — Ablage (W210, N-07 c). Betreiberablage, Schlüssel `vertrag:<raum>:<betrieb>` (nur Kennungen), NICHT unter
   `kern:` und nicht im Betriebsbestand: kein Weg des Betriebs liest oder schreibt ihn, Löschlauf und Wiederherstellung eines
   Betriebs berühren ihn nicht. Ein beschädigter Eintrag wird gemeldet und nie überschrieben.
   W215 G4: Optionaler externer Hash-Anker außerhalb der Ablage (über `mitAnker: true` mit CENTRIC_ZUSTAND oder injizierten
   `ankerPfad`/`zustandVerz`). Im Anker stehen nur HMAC-Kennungen (kein Raum-/Betriebsname im Klartext). Ohne gesetztes
   CENTRIC_ZUSTAND und ohne injizierten Pfad strikt rückwärtskompatibel.
   ========================================================================== */
import { createHash, createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import { constants } from "node:fs";
import { lstat, mkdir, open, rename, rm } from "node:fs/promises";
import path from "node:path";
import { vertragPruefen, kennungNormalisieren, vertragszugriffPruefen } from "./vertragsstatus.mjs";

const TEIL = /^[A-Za-z0-9._-]{1,120}$/;
const PRAEFIX = "vertrag:";
const ID_FORM = /^[0-9a-f]{32}$/;
const HEX64 = /^[0-9a-f]{64}$/;
const TAG_RE = /^\d{4}-\d{2}-\d{2}$/;
const ISO_ZEIT_RE = /^(\d{4}-\d{2}-\d{2})T(?:[01]\d|2[0-3]):[0-5]\d(?::[0-5]\d(?:\.\d{1,9})?)?(?:Z|[+-](?:[01]\d|2[0-3]):[0-5]\d)$/;
const ANKER_MAX_BYTES = 16 * 1024 * 1024;
const ANKER_LESE_CHUNK = 64 * 1024;

function ankerRechtePruefen(st) {
  if (process.platform === "win32") return { ok: true, code: "OK" };
  const mode = st.mode & 0o777;
  if ((mode & 0o077) !== 0) return { ok: false, code: "ANKER_DATEIRECHTE_ZU_OFFEN" };
  if (mode !== 0o600) return { ok: false, code: "ANKER_DATEIRECHTE_UNGUELTIG" };
  if (typeof process.getuid === "function" && st.uid !== process.getuid()) {
    return { ok: false, code: "ANKER_DATEIBESITZER_FALSCH" };
  }
  return { ok: true, code: "OK" };
}

async function ankerBegrenztLesen(fh, maxBytes = ANKER_MAX_BYTES) {
  const teile = [];
  let gesamt = 0;
  const grenze = maxBytes + 1;
  while (gesamt < grenze) {
    const schritt = Math.min(ANKER_LESE_CHUNK, grenze - gesamt);
    const puffer = Buffer.allocUnsafe(schritt);
    const { bytesRead } = await fh.read(puffer, 0, schritt, null);
    if (bytesRead <= 0) break;
    gesamt += bytesRead;
    if (gesamt > maxBytes) return { ok: false, inhalt: null };
    teile.push(bytesRead === schritt ? puffer : puffer.subarray(0, bytesRead));
  }
  return { ok: true, inhalt: Buffer.concat(teile, gesamt).toString("utf8") };
}
const tagOk = (t) => typeof t === "string" && TAG_RE.test(t) && !Number.isNaN(Date.parse(`${t}T00:00:00Z`))
  && new Date(`${t}T00:00:00Z`).toISOString().slice(0, 10) === t;
const zeitstempelOk = (s) => {
  if (typeof s !== "string" || !s) return false;
  if (tagOk(s)) return true;
  const m = ISO_ZEIT_RE.exec(s);
  return !!m && tagOk(m[1]) && !Number.isNaN(Date.parse(s));
};
const ANKER_BEKANNT = new Set(["fassung", "id", "ids", "vertraege", "aktualisiert", "siegel"]);
const EINTRAG_BEKANNT = new Set(["anzahl", "kopfHash", "hashes"]);
const zufall = () => randomBytes(16).toString("hex");
const objekt = (x) => !!x && typeof x === "object" && !Array.isArray(x);
const pfefferVorhanden = (p) => typeof p === "string" && p.trim() !== "";
const pfefferJetzt = (p) => (p === undefined ? process.env.CENTRIC_PFEFFER || "" : p);
const ankerSiegelSchluessel = (pfeffer) => createHash("sha256").update(`centric-vertragsstatus-anker-v1:${pfefferJetzt(pfeffer)}`).digest();
const kennungsSchluessel = (pfeffer) => createHash("sha256").update(`centric-vertragsstatus-kennung-v1:${pfefferJetzt(pfeffer)}`).digest();

function umgebungsPfefferPruefen(opt = {}) {
  const explizitPfad = (typeof opt.ankerPfad === "string" && opt.ankerPfad.trim())
    || (typeof opt.zustandVerz === "string" && opt.zustandVerz.trim());
  const umgebungZustand = typeof process.env.CENTRIC_ZUSTAND === "string" && process.env.CENTRIC_ZUSTAND.trim() !== "";
  if (!explizitPfad && umgebungZustand && !pfefferVorhanden(opt.pfeffer === undefined ? process.env.CENTRIC_PFEFFER : opt.pfeffer)) {
    throw new VertragAnkerFehler("Vertragsstatus-Anker nicht prüfbar (CENTRIC_PFEFFER fehlt oder ist leer bei gesetztem CENTRIC_ZUSTAND).");
  }
}

export const VERTRAG_ANKER_DATEI = "vertragsstatus-anker.json";
export const VERTRAG_ANKER_FORMAT = 1;

export class VertragAnkerFehler extends Error {
  /** @param {string} m */
  constructor(m) {
    super(m);
    this.code = "BESTAND_UNLESBAR";
    this.vertragAnker = true;
  }
}

function kanonisch(x) {
  if (x === undefined) return "null";
  if (x === null || typeof x !== "object") return JSON.stringify(x);
  if (Array.isArray(x)) return `[${x.map(kanonisch).join(",")}]`;
  return `{${Object.keys(x).filter((k) => x[k] !== undefined).sort().map((k) => `${JSON.stringify(k)}:${kanonisch(x[k])}`).join(",")}}`;
}

/** HMAC-Kennung für Raum×Betrieb im externen Anker (kein Klartext im Zustandsverzeichnis). */
export const vertragAnkerKennung = (raum, mandantId, pfeffer) =>
  createHmac("sha256", kennungsSchluessel(pfeffer)).update(`vertrag|${String(raum)}|${String(mandantId)}`).digest("hex");

/** @param {any} anker @param {string} [pfeffer] */
export function vertragAnkerSiegel(anker, pfeffer) {
  const rest = { ...anker };
  delete rest.siegel;
  return createHmac("sha256", ankerSiegelSchluessel(pfeffer)).update(kanonisch(rest)).digest("hex");
}

/** @param {any} o @param {{pfeffer?: string}} [opt] */
export function vertragAnkerValidieren(o, { pfeffer } = {}) {
  const kaputt = (w) => new VertragAnkerFehler(`Vertragsstatus-Anker ${VERTRAG_ANKER_DATEI} ${w}.`);
  if (!objekt(o) || Object.keys(o).some((k) => !ANKER_BEKANNT.has(k))
    || o.fassung !== VERTRAG_ANKER_FORMAT || !ID_FORM.test(o.id) || !Array.isArray(o.ids)
    || !o.ids.every((i) => ID_FORM.test(i)) || !o.ids.includes(o.id)
    || !objekt(o.vertraege)
    || (o.aktualisiert !== null && !zeitstempelOk(o.aktualisiert))
    || typeof o.siegel !== "string" || !HEX64.test(o.siegel))
    throw kaputt("ist beschädigt");
  for (const [k, e] of Object.entries(o.vertraege)) {
    if (!HEX64.test(k) || !objekt(e) || Object.keys(e).some((ek) => !EINTRAG_BEKANNT.has(ek))
      || !Number.isInteger(e.anzahl) || e.anzahl < 1
      || typeof e.kopfHash !== "string" || !HEX64.test(e.kopfHash)
      || !Array.isArray(e.hashes) || e.hashes.length !== e.anzahl
      || !e.hashes.every((h) => typeof h === "string" && HEX64.test(h))
      || e.kopfHash !== e.hashes[e.anzahl - 1])
      throw kaputt("ist beschädigt");
  }
  const soll = Buffer.from(vertragAnkerSiegel(o, pfeffer), "hex");
  if (!timingSafeEqual(soll, Buffer.from(o.siegel, "hex")))
    throw kaputt("trägt ein falsches Siegel (verändert oder anderer Pfeffer)");
  return o;
}

/**
 * Einzelnen Vertragsdatensatz gegen den externen Anker prüfen (fail-closed gegen fehlenden Anker, Kürzung, Zurückrollen,
 * Hash-Abweichung und falsches Siegel).
 * @param {any} vertrag @param {any} anker @param {{pfeffer?: string}} [opt]
 * @returns {{ok: true} | {ok: false, grund: string}}
 */
export function vertragAnkerPruefen(vertrag, anker, { pfeffer } = {}) {
  const f = (/** @type {string} */ grund) => ({ ok: false, grund });
  const pv = vertragPruefen(vertrag);
  if (pv.ok !== true) return f(pv.grund);
  if (anker === null || anker === undefined) return f("Anker fehlt");
  let a;
  try { a = vertragAnkerValidieren(anker, { pfeffer }); }
  catch (e) { return f(/** @type {Error} */ (e).message); }
  const k = vertragAnkerKennung(vertrag.raum, vertrag.mandantId, pfeffer);
  const eintrag = a.vertraege[k];
  if (!eintrag) return f("Anker fehlt für diesen Vertrag");
  if (vertrag.historie.length < eintrag.anzahl) return f("Anker weicht ab (Kürzung oder Rücksprung)");
  for (let i = 0; i < eintrag.anzahl; i++) {
    if (vertrag.historie[i].hash !== eintrag.hashes[i])
      return f(`Anker weicht ab (Hash-Abweichung bei Übergang ${i + 1})`);
  }
  if (vertrag.historie[eintrag.anzahl - 1].hash !== eintrag.kopfHash)
    return f("Anker weicht ab (Kopf-Hash)");
  return { ok: true };
}

/** @param {{ankerPfad?: string, zustandVerz?: string, pfeffer?: string}} [opt] */
export async function vertragAnkerPfad({ ankerPfad, zustandVerz, pfeffer } = {}) {
  if (typeof ankerPfad === "string" && ankerPfad.trim()) return path.resolve(ankerPfad);
  if (typeof zustandVerz === "string" && zustandVerz.trim()) return path.join(path.resolve(zustandVerz), VERTRAG_ANKER_DATEI);
  if (typeof process.env.CENTRIC_ZUSTAND === "string" && process.env.CENTRIC_ZUSTAND.trim()) {
    umgebungsPfefferPruefen({ ankerPfad, zustandVerz, pfeffer });
    const { zustandsVerzeichnis } = await import("./schluesselepoche.mjs");
    try { return path.join(zustandsVerzeichnis(), VERTRAG_ANKER_DATEI); }
    catch (e) { throw new VertragAnkerFehler(/** @type {Error} */ (e).message); }
  }
  return null;
}

/** @param {{ankerPfad?: string, zustandVerz?: string, pfeffer?: string}} [opt] */
export async function vertragAnkerLesen(opt = {}) {
  const ziel = await vertragAnkerPfad(opt);
  if (!ziel) return null;
  let roh;
  let fh;
  try {
    const lst = await lstat(ziel);
    if (lst.isSymbolicLink() || !lst.isFile()) {
      throw new VertragAnkerFehler(`Vertragsstatus-Anker ${VERTRAG_ANKER_DATEI} ist keine reguläre Datei.`);
    }
    fh = await open(ziel, constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0) | (constants.O_NONBLOCK ?? 0));
    const st = await fh.stat();
    if (!st.isFile() || st.dev !== lst.dev || st.ino !== lst.ino) {
      throw new VertragAnkerFehler(`Vertragsstatus-Anker ${VERTRAG_ANKER_DATEI} ist keine reguläre Datei.`);
    }
    const rechte = ankerRechtePruefen(st);
    if (!rechte.ok) {
      if (rechte.code === "ANKER_DATEIRECHTE_ZU_OFFEN") {
        throw new VertragAnkerFehler(`Vertragsstatus-Anker ${VERTRAG_ANKER_DATEI} hat zu lockere Dateirechte (erwartet 0600).`);
      }
      throw new VertragAnkerFehler(`Vertragsstatus-Anker ${VERTRAG_ANKER_DATEI}: ${rechte.code} (erwartet 0600, eigener Besitzer).`);
    }
    if (st.size > ANKER_MAX_BYTES) {
      throw new VertragAnkerFehler(`Vertragsstatus-Anker ${VERTRAG_ANKER_DATEI} überschreitet die Größenobergrenze.`);
    }
    const begrenzt = await ankerBegrenztLesen(fh, ANKER_MAX_BYTES);
    if (!begrenzt.ok) {
      throw new VertragAnkerFehler(`Vertragsstatus-Anker ${VERTRAG_ANKER_DATEI} überschreitet die Größenobergrenze.`);
    }
    roh = begrenzt.inhalt;
  } catch (e) {
    if (e instanceof VertragAnkerFehler) throw e;
    if (/** @type {any} */ (e).code === "ENOENT") return null;
    throw new VertragAnkerFehler(`Vertragsstatus-Anker nicht lesbar (${/** @type {any} */ (e).code || e}).`);
  } finally {
    if (fh) await fh.close();
  }
  let o = null;
  try { o = JSON.parse(roh); } catch { /* unten */ }
  return vertragAnkerValidieren(o, { pfeffer: opt.pfeffer });
}

/** @type {Promise<any>} */
let ankerReihe = Promise.resolve();
/** @template T @param {() => Promise<T>} fn @returns {Promise<T>} */
function ankerNacheinander(fn) {
  const r = ankerReihe.then(fn, fn);
  ankerReihe = r.catch(() => {});
  return r;
}

/** @type {Promise<any>} */
let schreibReihe = Promise.resolve();
/** @template T @param {() => Promise<T>} fn @returns {Promise<T>} */
function schreibNacheinander(fn) {
  const r = schreibReihe.then(fn, fn);
  schreibReihe = r.catch(() => {});
  return r;
}

/**
 * Vertragsdatensatz atomar und monoton im externen Anker vermerken.
 * @param {any} vertrag
 * @param {{ankerPfad?: string, zustandVerz?: string, pfeffer?: string, am?: string}} [opt]
 */
export function vertragAnkerSchreiben(vertrag, opt = {}) {
  return ankerNacheinander(async () => {
    if (!vertragPruefen(vertrag).ok) throw new VertragAnkerFehler("Vertrag: nicht unversehrt, nicht verankert");
    const ziel = await vertragAnkerPfad(opt);
    if (!ziel) return null;
    const alt = await vertragAnkerLesen({ ...opt, ankerPfad: ziel });
    const k = vertragAnkerKennung(vertrag.raum, vertrag.mandantId, opt.pfeffer);
    let id = zufall();
    let ids = [id];
    /** @type {Record<string, any>} */
    let vertraege = {};
    if (alt !== null) {
      id = alt.id;
      ids = [...alt.ids];
      vertraege = { ...alt.vertraege };
      if (Object.hasOwn(alt.vertraege, k)) {
        const abgleich = vertragAnkerPruefen(vertrag, alt, { pfeffer: opt.pfeffer });
        if (abgleich.ok !== true) throw new VertragAnkerFehler(`Vertragsstatus-Anker lehnt Stand ab (${abgleich.grund}).`);
      }
    }
    const hashes = vertrag.historie.map((e) => e.hash);
    const anzahl = hashes.length;
    vertraege[k] = { anzahl, kopfHash: hashes[anzahl - 1], hashes };
    const basis = {
      fassung: VERTRAG_ANKER_FORMAT,
      id,
      ids,
      vertraege,
      aktualisiert: opt.am === undefined ? new Date().toISOString() : opt.am,
      siegel: "",
    };
    if (!zeitstempelOk(basis.aktualisiert)) {
      throw new VertragAnkerFehler(`Vertragsstatus-Anker ${VERTRAG_ANKER_DATEI}: ungültiger Zeitstempel aktualisiert.`);
    }
    const fertig = { ...basis, siegel: vertragAnkerSiegel(basis, opt.pfeffer) };
    const json = JSON.stringify(fertig);
    if (Buffer.byteLength(json, "utf8") > ANKER_MAX_BYTES) {
      throw new VertragAnkerFehler(`Vertragsstatus-Anker ${VERTRAG_ANKER_DATEI} überschreitet die Größenobergrenze.`);
    }
    vertragAnkerValidieren(fertig, { pfeffer: opt.pfeffer });
    const verz = path.dirname(ziel);
    /** @type {string | null} */
    let tmp = null;
    try {
      await mkdir(verz, { recursive: true, mode: 0o700 });
      tmp = `${ziel}.${process.pid}.${zufall()}.tmp`;
      const fh = await open(tmp, "wx", 0o600);
      try { await fh.writeFile(json); await fh.sync(); } finally { await fh.close(); }
      await rename(tmp, ziel);
      tmp = null;
      try { const dh = await open(verz, "r"); try { await dh.sync(); } finally { await dh.close(); } } catch { /* Windows */ }
    } catch (e) {
      if (tmp) await rm(tmp, { force: true }).catch(() => {});
      if (e instanceof VertragAnkerFehler) throw e;
      throw new VertragAnkerFehler(`Vertragsstatus-Anker nicht schreibbar (${/** @type {any} */ (e).code || e}).`);
    }
    return fertig;
  });
}

const ankerGewuenscht = (opt) => Boolean(opt && (opt.mitAnker === true || opt.ankerPfad || opt.zustandVerz));

export function vertragSchluessel(raum, mandantId) {
  for (const t of [raum, mandantId]) if (typeof t !== "string" || !TEIL.test(t) || /^\.+$/.test(t)) throw new Error("Vertrag: Raum und Betrieb nur als Kennung");
  return `${PRAEFIX}${raum}:${mandantId}`;
}

/**
 * @param {any} store @param {string} raum @param {string} mandantId
 * @param {{mitAnker?: boolean, ankerPfad?: string, zustandVerz?: string, pfeffer?: string}} [opt]
 * @returns {Promise<{ok: true, vertrag: any, verankert?: boolean} | {ok: false, grund: string}>} vertrag null: es gibt keinen
 */
export async function vertragLesen(store, raum, mandantId, opt = {}) {
  let roh;
  try { roh = await store.get(vertragSchluessel(raum, mandantId), { type: "json" }); } catch { return { ok: false, grund: "Ablage" }; }
  const pruefeAnker = ankerGewuenscht(opt);
  if (roh === null || roh === undefined) {
    if (pruefeAnker) {
      try {
        const ziel = await vertragAnkerPfad(opt);
        if (ziel) {
          const anker = await vertragAnkerLesen({ ...opt, ankerPfad: ziel });
          const k = vertragAnkerKennung(raum, mandantId, opt.pfeffer);
          if (anker && Object.hasOwn(anker.vertraege, k))
            return { ok: false, grund: "Anker weicht ab (Vertrag fehlt, obwohl externer Anker einen Stand kennt)" };
        }
      } catch (e) { return { ok: false, grund: /** @type {Error} */ (e).message }; }
    }
    return { ok: true, vertrag: null };
  }
  const p = vertragPruefen(roh);
  if (p.ok !== true || roh.raum !== raum || roh.mandantId !== mandantId)
    return { ok: false, grund: p.ok === true ? "Kennung" : p.grund };
  if (pruefeAnker) {
    try {
      const ziel = await vertragAnkerPfad(opt);
      if (!ziel) return { ok: true, vertrag: roh, verankert: false };
      const anker = await vertragAnkerLesen({ ...opt, ankerPfad: ziel });
      const ab = vertragAnkerPruefen(roh, anker, { pfeffer: opt.pfeffer });
      if (ab.ok !== true) return { ok: false, grund: ab.grund };
      return { ok: true, vertrag: roh, verankert: true };
    } catch (e) { return { ok: false, grund: /** @type {Error} */ (e).message }; }
  }
  return { ok: true, vertrag: roh };
}

/**
 * Schreibt nur einen unversehrten Datensatz und überschreibt nie einen beschädigten oder längeren/abweichenden Stand.
 * Mit `mitAnker`/`ankerPfad`/`zustandVerz` wird der externe Hash-Anker zuerst lesend geprüft, dann die Ablage
 * geschrieben und anschließend der Anker monoton und atomar fortgeschrieben. Scheitert das Fortschreiben des Ankers,
 * wird die Ablage best-effort auf den vorherigen Stand zurückgesetzt.
 * @param {any} store @param {any} vertrag
 * @param {{mitAnker?: boolean, ankerPfad?: string, zustandVerz?: string, pfeffer?: string, am?: string}} [opt]
 */
export function vertragSchreiben(store, vertrag, opt = {}) {
  return schreibNacheinander(async () => {
    if (!vertragPruefen(vertrag).ok) throw new Error("Vertrag: nicht unversehrt, nicht geschrieben");
    const schluessel = vertragSchluessel(vertrag.raum, vertrag.mandantId);
    const mitAnker = ankerGewuenscht(opt);
    let vorher = undefined;
    if (mitAnker) {
      const ziel = await vertragAnkerPfad(opt);
      if (ziel) {
        const anker = await vertragAnkerLesen({ ...opt, ankerPfad: ziel });
        const k = vertragAnkerKennung(vertrag.raum, vertrag.mandantId, opt.pfeffer);
        if (anker !== null && Object.hasOwn(anker.vertraege, k)) {
          const abgleich = vertragAnkerPruefen(vertrag, anker, { pfeffer: opt.pfeffer });
          if (abgleich.ok !== true) throw new VertragAnkerFehler(`Vertragsstatus-Anker lehnt Stand ab (${abgleich.grund}).`);
        }
      }
    }
    try { vorher = await store.get(schluessel, { type: "json" }); }
    catch { throw new VertragAnkerFehler("Vertrag: gespeicherter Stand nicht lesbar, nicht überschrieben."); }
    if (vorher !== null && vorher !== undefined) {
      const pv = vertragPruefen(vorher);
      if (pv.ok !== true || vorher.raum !== vertrag.raum || vorher.mandantId !== vertrag.mandantId) {
        throw new VertragAnkerFehler(`Vertrag: gespeicherter Stand nicht unversehrt (${pv.ok === true ? "Kennung" : pv.grund}), nicht überschrieben.`);
      }
      if (vertrag.historie.length < vorher.historie.length) {
        throw new VertragAnkerFehler("Vertrag: Kürzung oder Rücksprung gegenüber gespeichertem Stand.");
      }
      for (let i = 0; i < vorher.historie.length; i++) {
        if (vertrag.historie[i].hash !== vorher.historie[i].hash) {
          throw new VertragAnkerFehler(`Vertrag: Hash-Abweichung bei Übergang ${i + 1} gegenüber gespeichertem Stand.`);
        }
      }
    }
    await store.setJSON(schluessel, vertrag);
    if (mitAnker) {
      try {
        await vertragAnkerSchreiben(vertrag, opt);
      } catch (e) {
        try {
          if (vorher === null || vorher === undefined) await store.delete(schluessel);
          else await store.setJSON(schluessel, vorher);
        } catch { /* Rollback best-effort; ursprünglichen Fehler nicht verschlucken */ }
        throw e;
      }
    }
  });
}

/**
 * Prüft fail-closed, ob `kundenId` oder `vertragsId` bereits an einem anderen Vertrag vergeben sind (Groß-/Kleinschreibung ignoriert).
 * Unlesbare, manipulierte, ankerabweichende oder aus der Ablage entfernte verankerte Datensätze sperren die Vergabe (503 BESTAND_UNLESBAR).
 * @param {any} store
 * @param {{raum: string, mandantId: string, kundenId?: string|null, vertragsId?: string|null}} a
 * @param {{mitAnker?: boolean, ankerPfad?: string, zustandVerz?: string, pfeffer?: string}} [opt]
 * @returns {Promise<{ok: true} | {ok: false, code: string, grund: string, status: number, feld?: string}>}
 */
export async function vertragsKennungenPruefen(store, { raum, mandantId, kundenId = null, vertragsId = null }, opt = {}) {
  vertragSchluessel(raum, mandantId);
  if (kundenId !== null && kundenId !== undefined && (typeof kundenId !== "string" || !kennungNormalisieren(kundenId)))
    return { ok: false, code: "ANGABEN", grund: "kundenId darf nicht leer sein.", status: 400 };
  if (vertragsId !== null && vertragsId !== undefined && (typeof vertragsId !== "string" || !kennungNormalisieren(vertragsId)))
    return { ok: false, code: "ANGABEN", grund: "vertragsId darf nicht leer sein.", status: 400 };
  const zielKunde = typeof kundenId === "string" ? kennungNormalisieren(kundenId) : null;
  const zielVertrag = typeof vertragsId === "string" ? kennungNormalisieren(vertragsId) : null;
  if (!zielKunde && !zielVertrag) return { ok: true };
  const pruefeAnker = ankerGewuenscht(opt);
  let ziel = null;
  let anker = null;
  if (pruefeAnker) {
    try {
      ziel = await vertragAnkerPfad(opt);
      if (ziel) anker = await vertragAnkerLesen({ ...opt, ankerPfad: ziel });
    } catch {
      return { ok: false, code: "BESTAND_UNLESBAR", grund: "Eindeutigkeit der Kennung lässt sich nicht prüfen (Anker nicht lesbar).", status: 503 };
    }
  }
  let liste;
  try {
    liste = await store.list({ prefix: PRAEFIX });
  } catch {
    return { ok: false, code: "BESTAND_UNLESBAR", grund: "Eindeutigkeit der Kennung lässt sich nicht prüfen (Ablage nicht lesbar).", status: 503 };
  }
  const geseheneAnker = new Set();
  for (const b of liste.blobs) {
    let roh = null;
    try { roh = await store.get(b.key, { type: "json" }); } catch {
      return { ok: false, code: "BESTAND_UNLESBAR", grund: "Eindeutigkeit der Kennung lässt sich nicht prüfen (Datensatz nicht lesbar).", status: 503 };
    }
    const g = roh && vertragPruefen(roh).ok === true && b.key === vertragSchluessel(roh.raum, roh.mandantId);
    if (!g) {
      return { ok: false, code: "BESTAND_UNLESBAR", grund: "Eindeutigkeit der Kennung lässt sich nicht prüfen (Datensatz nicht unversehrt).", status: 503 };
    }
    if (pruefeAnker && ziel) {
      if (!vertragAnkerPruefen(roh, anker, { pfeffer: opt.pfeffer }).ok) {
        return { ok: false, code: "BESTAND_UNLESBAR", grund: "Eindeutigkeit der Kennung lässt sich nicht prüfen (Anker weicht ab).", status: 503 };
      }
      geseheneAnker.add(vertragAnkerKennung(roh.raum, roh.mandantId, opt.pfeffer));
    }
    if (roh.raum === raum && roh.mandantId === mandantId) continue;
    if (zielVertrag && typeof roh.vertragsId === "string" && kennungNormalisieren(roh.vertragsId) === zielVertrag) {
      return { ok: false, code: "VERTRAGS_ID_VERGEBEN", feld: "vertragsId", grund: "Diese vertragsId ist bereits einem anderen Vertrag zugeordnet.", status: 409 };
    }
    if (zielKunde && typeof roh.kundenId === "string" && kennungNormalisieren(roh.kundenId) === zielKunde) {
      return { ok: false, code: "KUNDEN_ID_VERGEBEN", feld: "kundenId", grund: "Diese kundenId ist bereits einem anderen Vertrag zugeordnet.", status: 409 };
    }
  }
  if (pruefeAnker && ziel && anker && Object.keys(anker.vertraege).some((k) => !geseheneAnker.has(k))) {
    return { ok: false, code: "BESTAND_UNLESBAR", grund: "Eindeutigkeit der Kennung lässt sich nicht prüfen (verankerter Vertrag fehlt in der Ablage).", status: 503 };
  }
  return { ok: true };
}

/**
 * Alle Verträge: Kennungen und Status; Beschädigte (bzw. bei aktiviertem Anker unverankerte/zurückgerollte/fehlende) nur gezählt.
 * @param {any} store
 * @param {{mitAnker?: boolean, ankerPfad?: string, zustandVerz?: string, pfeffer?: string}} [opt]
 */
export async function vertraegeAuflisten(store, opt = {}) {
  const vertraege = [];
  let unlesbar = 0;
  const pruefeAnker = ankerGewuenscht(opt);
  let ziel = null;
  let anker = null;
  let ankerFehler = false;
  if (pruefeAnker) {
    try {
      ziel = await vertragAnkerPfad(opt);
      if (ziel) anker = await vertragAnkerLesen({ ...opt, ankerPfad: ziel });
    } catch { ankerFehler = true; }
  }
  const geseheneAnker = new Set();
  const liste = await store.list({ prefix: PRAEFIX });
  for (const b of liste.blobs) {
    if (pruefeAnker && !ankerFehler && ziel && typeof b.key === "string" && b.key.startsWith(PRAEFIX)) {
      const teile = b.key.slice(PRAEFIX.length).split(":");
      if (teile.length === 2 && teile[0] && teile[1]) {
        geseheneAnker.add(vertragAnkerKennung(teile[0], teile[1], opt.pfeffer));
      }
    }
    let roh = null;
    try { roh = await store.get(b.key, { type: "json" }); } catch { /* unlesbar */ }
    const g = roh && vertragPruefen(roh).ok === true && b.key === vertragSchluessel(roh.raum, roh.mandantId);
    if (!g) { unlesbar++; continue; }
    if (pruefeAnker && (ankerFehler || ziel)) {
      if (ankerFehler || !vertragAnkerPruefen(roh, anker, { pfeffer: opt.pfeffer }).ok) { unlesbar++; continue; }
      geseheneAnker.add(vertragAnkerKennung(roh.raum, roh.mandantId, opt.pfeffer));
    }
    vertraege.push({ raum: roh.raum, mandantId: roh.mandantId, status: roh.status });
  }
  if (pruefeAnker && !ankerFehler && ziel && anker) {
    for (const k of Object.keys(anker.vertraege)) {
      if (!geseheneAnker.has(k)) unlesbar++;
    }
  }
  return { vertraege: vertraege.sort((a, b) => `${a.raum}/${a.mandantId}`.localeCompare(`${b.raum}/${b.mandantId}`)), unlesbar };
}

/**
 * § 12: Lädt den Vertragsstand (mit externer Ankerprüfung) und trifft die zentrale
 * Zugriffsentscheidung nach Vertragsende. Gibt `vertragLesung` zurück, damit Aufrufer
 * denselben gelesenen Stand wiederverwenden können ohne doppelt zu lesen.
 * @param {any} store
 * @param {{
 *   raum?: string,
 *   mandantId?: string,
 *   rolle?: string,
 *   zweck: string,
 *   quelle?: string,
 *   heute?: string,
 *   nurSicherung?: boolean,
 *   demo?: boolean,
 *   sonderZugang?: boolean,
 *   exportBerechtigt?: boolean,
 *   schalterAn?: boolean,
 *   mitAnker?: boolean,
 *   ankerPfad?: string,
 *   zustandVerz?: string,
 *   pfeffer?: string,
 * }} a
 */
export async function vertragszugriffLaden(store, a) {
  const schalterAn = a && a.schalterAn !== false;
  const ausgenommen = !a || a.zweck === "abmelden" || a.zweck === "betreiber"
    || a.zweck === "sicherung_auto" || a.rolle === "betreiber" || a.demo === true;
  if (ausgenommen) {
    return {
      ...vertragszugriffPruefen({ ...a, schalterAn, vertragLesung: null }),
      vertragLesung: null,
    };
  }
  try {
    vertragSchluessel(a.raum, a.mandantId);
  } catch {
    if (!schalterAn) {
      return {
        ...vertragszugriffPruefen({ ...a, schalterAn: false, vertragLesung: null }),
        vertragLesung: null,
      };
    }
    const vertragLesung = { ok: false, grund: "Kennung" };
    return {
      ...vertragszugriffPruefen({ ...a, schalterAn: true, vertragLesung }),
      vertragLesung,
    };
  }
  const opt = {
    mitAnker: a.mitAnker !== false,
    ...(a.ankerPfad ? { ankerPfad: a.ankerPfad } : {}),
    ...(a.zustandVerz ? { zustandVerz: a.zustandVerz } : {}),
    ...(a.pfeffer !== undefined ? { pfeffer: a.pfeffer } : {}),
  };
  const vertragLesung = await vertragLesen(store, a.raum, a.mandantId, opt);
  if (!schalterAn) {
    if (vertragLesung.ok === true && (vertragLesung.vertrag === null || vertragLesung.vertrag === undefined)) {
      return {
        ...vertragszugriffPruefen({ ...a, schalterAn: false, vertragLesung }),
        vertragLesung,
      };
    }
    return {
      ...vertragszugriffPruefen({ ...a, schalterAn: true, vertragLesung }),
      vertragLesung,
    };
  }
  return {
    ...vertragszugriffPruefen({ ...a, schalterAn: true, vertragLesung }),
    vertragLesung,
  };
}

/**
 * § 11 (BE19): Hintergrundlauf-Prüfung für einen Mandanten.
 * Gibt `true` zurück, wenn kein Vertragsdatensatz existiert (`altvertrag_fehlt`)
 * oder der Vertrag aktiv/laufend bzw. gekündigt noch vor Vertragsende ist.
 * Gibt `false` zurück bei Vertragsende/Exportfenster, abgelaufenem Exportfenster,
 * abgeschlossenem Vertrag oder unlesbarem/beschädigtem Vertrags-/Ankerstand.
 * @param {any} store
 * @param {string | null | undefined} raum
 * @param {string | number | null | undefined} mandantId
 * @param {string} heute
 * @returns {Promise<boolean>}
 */
export async function vertragLaufendFuerHintergrund(store, raum, mandantId, heute) {
  if (!store || typeof store.get !== "function") return true;
  if (!raum || mandantId === null || mandantId === undefined || mandantId === "") return false;
  try {
    const zug = await vertragszugriffLaden(store, {
      raum: String(raum),
      mandantId: String(mandantId),
      rolle: "leitung",
      zweck: "schreiben",
      quelle: "sitzung",
      heute,
      schalterAn: false,
    });
    return zug.erlaubt === true;
  } catch {
    return false;
  }
}
