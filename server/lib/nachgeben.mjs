/* ==========================================================================
   NACHGEBEN — die Ereignisschleife an einer Phasengrenze freigeben (W128)

   Die Schreibkette in daten.mjs arbeitet unter der Raumsperre über den ganzen
   Bestand (Lesen, Stempelprüfung, Zusammenführen, Stempelsicherung, Gestalt,
   Zerlegen). Ohne Freigabe lief das bis zum ersten echten I/O als ein Block,
   und jeder andere Betrieb im Prozess wartete (docs/acc45/TEILPUT-STUFE2.md).
   `await nachgeben()` zwischen den Phasen lässt
   andere Anfragen dazwischen laufen.

   Am Ergebnis ändert das nichts: Dieselben Funktionen laufen in derselben
   Reihenfolge auf denselben Daten. Nebenläufig wird dadurch nichts Neues
   möglich: Die Arbeit hält die Raumsperre (raumsperre.mjs) über Lesen,
   Prüfen und Schreiben; jeder Schreiber desselben Raums wartet in der Reihe,
   Leser sehen den gespeicherten Stand. Die Kette hatte schon vorher echte
   `await`s (Ablage, Protokoll) unter derselben Sperre.

   Ein `await` auf ein erfülltes Versprechen genügt nicht: Es läuft als
   Mikrotask weiter, bevor I/O und Zeitgeber drankommen. setImmediate gibt
   eine Runde der Ereignisschleife frei. Der Kontext der Raumsperre
   (AsyncLocalStorage) bleibt dabei erhalten.
   ========================================================================== */

/** Gibt die Ereignisschleife für eine Runde frei (setImmediate). */
export function nachgeben() {
  return new Promise((weiter) => setImmediate(weiter));
}

/* --------------------------------------------------------------------------
   W131: Häppchen IN den großen Schleifen (Variante A, Schritt 2)

   Eine Prüfung über den ganzen Bestand ist als Generator geschrieben (`…Schritte`): Sie ruft in ihren Schleifen
   regelmäßig `yield` (ohne Wert) und gibt am Ende ihr Ergebnis mit `return` zurück. Zwei Läufer:
   - `synchron(it)` läuft ohne Pause durch — für alle bisherigen Aufrufer (gleiches Ergebnis, wie vorher).
   - `inHaeppchen(it)` gibt die Ereignisschleife frei, sobald seit der letzten Freigabe HAEPPCHEN_MS vergangen
     sind (nach Zeit, nicht nach Anzahl). Dieselben Schritte in derselben Reihenfolge auf denselben Daten.
   Die Daten gehören der laufenden Anfrage (unter der Raumsperre gelesen bzw. gebaut); niemand sonst ändert sie
   zwischen zwei Häppchen.
   -------------------------------------------------------------------------- */

/** Höchstens so lange am Stück, dann eine Runde der Ereignisschleife frei.
    Gemessen (wp48-messung --abnahme, docs/acc45/TEILPUT-STUFE2.md Abschnitt 6): Ein anderer Betrieb braucht für eine
    Anfrage viele Runden (jede Datei, die er liest, ist eine); jede Runde wartet auf höchstens ein Häppchen; je kürzer das
    Häppchen, desto kürzer die längste Antwort. Die Freigabe selbst kostet Mikrosekunden. */
export const HAEPPCHEN_MS = 1;

/** Wie oft eine Schleife `yield` anbietet: alle TAKT Schritte (Zweierpotenz, billig zu prüfen). */
export const TAKT = 32;

/**
 * Lässt einen Schritte-Generator ohne Pause durchlaufen.
 * @template T @param {Generator<void, T, void>} it @returns {T}
 */
export function synchron(it) {
  let r = it.next();
  while (!r.done) r = it.next();
  return r.value;
}

/**
 * Lässt einen Schritte-Generator laufen und gibt die Ereignisschleife frei, wenn das Zeitbudget am Stück erschöpft ist.
 * @template T @param {Generator<void, T, void>} it @param {{ budgetMs?: number }} [o] @returns {Promise<T>}
 */
export async function inHaeppchen(it, { budgetMs = HAEPPCHEN_MS } = {}) {
  let beginn = performance.now();
  let r = it.next();
  while (!r.done) {
    if (performance.now() - beginn >= budgetMs) {
      await nachgeben();
      beginn = performance.now();
    }
    r = it.next();
  }
  return r.value;
}

/**
 * Für Schleifen in einer async-Funktion (W131): `const weiter = haeppchenUhr(); … await weiter();` gibt die
 * Ereignisschleife frei, sobald seit der letzten Freigabe das Zeitbudget erschöpft ist; sonst geht es ohne Pause weiter.
 * @param {{ budgetMs?: number }} [o] @returns {() => Promise<void>}
 */
export function haeppchenUhr({ budgetMs = HAEPPCHEN_MS } = {}) {
  let beginn = performance.now();
  return async () => {
    if (performance.now() - beginn < budgetMs) return;
    await nachgeben();
    beginn = performance.now();
  };
}

/* --------------------------------------------------------------------------
   W139: Kopien und Vereinigungen in Häppchen (docs/acc45/TEILPUT-STUFE2.md Abschnitt 7)
   -------------------------------------------------------------------------- */

/** Ein Feld als eigenes Datenfeld setzen — auch „__proto__" (wie Spread, Object.fromEntries und structuredClone). */
export function eigenSetzen(o, k, v) {
  if (k === "__proto__") Object.defineProperty(o, k, { value: v, writable: true, enumerable: true, configurable: true });
  else o[k] = v;
}

const schlicht = (v) => Object.prototype.toString.call(v) === "[object Object]";

/**
 * Tiefe Kopie mit demselben Ergebnis wie structuredClone, als Schritte (W139: Vorratskopie des Lesecaches, 107 MB am
 * Stück 1,5–2,2 s). Schlichte Objekte (auch Klasseninstanzen und Objekte ohne Prototyp) werden zu schlichten Objekten
 * mit ihren eigenen aufzählbaren Feldern (Getter gelesen, Symbole weggelassen); Arrays mit ihren Indizes (Lücken bleiben
 * Lücken); Map und Set mit ihren Einträgen. Geteilte Verweise und Zyklen bleiben erhalten. Alles andere (Date, RegExp,
 * Puffer, Fehler, Hüllobjekte) kopiert structuredClone selbst; Funktionen und Symbole werfen denselben Fehler.
 * Eingefrorenes wird wie bei structuredClone nicht eingefroren kopiert.
 * @param {any} wert @returns {Generator<void, any, void>}
 */
export function* tiefKopieSchritte(wert) {
  const gesehen = new Map();
  let n = 0;
  function* kopie(v) {
    if (typeof v === "function" || typeof v === "symbol") return structuredClone(v);
    if (v === null || typeof v !== "object") return v;
    const schon = gesehen.get(v);
    if (schon !== undefined) return schon;
    if (Array.isArray(v)) {
      const a = new Array(v.length);
      gesehen.set(v, a);
      for (let i = 0; i < v.length; i++) {
        if (i in v) a[i] = yield* kopie(v[i]);
        if ((++n & (TAKT - 1)) === 0) yield;
      }
      return a;
    }
    if (v instanceof Map) {
      const x = new Map();
      gesehen.set(v, x);
      for (const [k, w] of v) {
        const kk = yield* kopie(k);
        x.set(kk, yield* kopie(w));
        if ((++n & (TAKT - 1)) === 0) yield;
      }
      return x;
    }
    if (v instanceof Set) {
      const x = new Set();
      gesehen.set(v, x);
      for (const w of v) { x.add(yield* kopie(w)); if ((++n & (TAKT - 1)) === 0) yield; }
      return x;
    }
    if (!schlicht(v)) { const x = structuredClone(v); gesehen.set(v, x); return x; }
    const o = {};
    gesehen.set(v, o);
    for (const k of Object.keys(v)) {
      eigenSetzen(o, k, yield* kopie(v[k]));
      if ((++n & (TAKT - 1)) === 0) yield;
    }
    return o;
  }
  return yield* kopie(wert);
}

/**
 * Dasselbe wie `{ ...a, ...b, … }` für schlichte Sammlungen, als Schritte (W139: eingefrorenes Ist aller Monate).
 * Schlüsselfolge und eigenes „__proto__" wie beim Spread; null/undefined werden übergangen.
 * @param {...any} quellen @returns {Generator<void, object, void>}
 */
export function* vereinigtSchritte(...quellen) {
  const aus = {};
  let n = 0;
  for (const q of quellen) {
    if (q === null || q === undefined) continue;
    for (const k of Object.keys(q)) {
      eigenSetzen(aus, k, q[k]);
      if ((++n & (TAKT - 1)) === 0) yield;
    }
  }
  return aus;
}

/* --------------------------------------------------------------------------
   W144: JSON-Text in Häppchen und als Strom (GET /api/bestand, Schalter CENTRIC_BESTAND_STROM;
   docs/acc45/TEILPUT-STUFE2.md Abschnitt 9)

   `jsonSchritte(wert, schreibe)` gibt denselben Text wie `JSON.stringify(wert)` in Stücken an `schreibe` — nach den
   Schritten der Spezifikation (SerializeJSONProperty): toJSON einmal mit dem Schlüssel, umhüllte Zahl/Zeichenkette/
   Wahrheitswert/BigInt ausgepackt, undefined/Funktion/Symbol im Objekt ausgelassen und in der Liste „null“, Schlüssel
   in der Folge von Object.keys, Zyklus und BigInt werfen TypeError. Blätter und kleine schlichte Sammlungen (höchstens
   64 Einträge, nur einfache Werte oder Tiefe-1-Blätter mit höchstens 16 einfachen Werten, ohne toJSON) setzt
   JSON.stringify selbst. Einzige bekannte Abweichung: Ein Getter in so einer kleinen Sammlung (oder in einem
   Tiefe-1-Blatt) wird zweimal gelesen (Bestandsdaten kommen aus JSON und tragen keine Getter).
   -------------------------------------------------------------------------- */

const AUSGELASSEN = Symbol("ausgelassen");
const KLEIN = 64;
const KLEIN_TIEFE = 16;
const JSON_TAKT = 256;

/** @param {Function} f @param {any} v */
function hatSlot(f, v) { try { f.call(v); return true; } catch { return false; } }

/** Wert nach toJSON und Auspacken; AUSGELASSEN, wenn JSON.stringify ihn übergeht. @param {string} schluessel @param {any} v */
function vorbereitet(schluessel, v) {
  if (v === null || typeof v === "string" || typeof v === "number" || typeof v === "boolean") return v;
  if ((typeof v === "object" && v !== null) || typeof v === "bigint") {
    const f = v.toJSON;
    if (typeof f === "function") v = f.call(v, schluessel);
  }
  if (typeof v === "object" && v !== null) {
    const p = Object.getPrototypeOf(v);
    if (p !== Object.prototype && p !== Array.prototype && p !== null) {
      if (hatSlot(Number.prototype.valueOf, v)) v = Number(v);
      else if (hatSlot(String.prototype.valueOf, v)) v = String(v);
      else if (hatSlot(Boolean.prototype.valueOf, v)) v = Boolean.prototype.valueOf.call(v);
      else if (hatSlot(BigInt.prototype.valueOf, v)) v = BigInt.prototype.valueOf.call(v);
    }
  }
  if (v === undefined || typeof v === "function" || typeof v === "symbol") return AUSGELASSEN;
  return v;
}

/** @param {any} x */
const einfach = (x) => x === null || typeof x === "string" || typeof x === "number" || typeof x === "boolean";

/** Liefert die Zahl einfacher Einträge im Tiefe-1-Blatt (> 0) oder 0, wenn es rekursiv behandelt werden muss. @param {any} c @param {any} v @param {Set<any>} stapel */
function kleinBlattKosten(c, v, stapel) {
  if (c === v || stapel.has(c) || typeof c.toJSON === "function") return 0;
  const p = Object.getPrototypeOf(c);
  if (p !== Object.prototype && p !== Array.prototype && p !== null) return 0;
  if (Array.isArray(c)) {
    if (c.length > KLEIN_TIEFE) return 0;
    for (let i = 0; i < c.length; i++) {
      if (!Object.prototype.hasOwnProperty.call(c, i) || !einfach(c[i])) return 0;
    }
    return Math.max(1, c.length);
  }
  const cks = Object.keys(c);
  if (cks.length > KLEIN_TIEFE) return 0;
  for (let i = 0; i < cks.length; i++) if (!einfach(c[cks[i]])) return 0;
  return Math.max(1, cks.length);
}

/** Liefert die gewichtete Eintragszahl (> 0), wenn JSON.stringify die Sammlung in einem Zug setzen darf, sonst 0. @param {any} v @param {string[]|null} ks @param {Set<any>} stapel */
function kleinSchlichtKosten(v, ks, stapel) {
  if (typeof v.toJSON === "function") return 0;
  const p = Object.getPrototypeOf(v);
  if (p !== Object.prototype && p !== Array.prototype && p !== null) return 0;
  let kosten = 1;
  if (ks === null) {
    if (v.length > KLEIN) return 0;
    for (let i = 0; i < v.length; i++) {
      if (!Object.prototype.hasOwnProperty.call(v, i)) return 0;
      const el = v[i];
      if (einfach(el)) { kosten += 1; continue; }
      if (typeof el !== "object" || el === null) return 0;
      const k = kleinBlattKosten(el, v, stapel);
      if (k === 0) return 0;
      kosten += k;
    }
    return kosten;
  }
  if (ks.length > KLEIN) return 0;
  for (let i = 0; i < ks.length; i++) {
    const val = v[ks[i]];
    if (einfach(val)) { kosten += 1; continue; }
    if (typeof val !== "object" || val === null) return 0;
    const k = kleinBlattKosten(val, v, stapel);
    if (k === 0) return 0;
    kosten += k;
  }
  return kosten;
}

/**
 * @param {any} v  vorbereiteter Wert (nicht AUSGELASSEN) @param {(s: string) => void} schreibe
 * @param {Set<any>} stapel @param {{ n: number }} z @returns {Generator<void, void, void>}
 */
function* jsonWertSchritte(v, schreibe, stapel, z) {
  if (typeof v !== "object" || v === null) { schreibe(/** @type {string} */ (JSON.stringify(v))); return; }
  if (stapel.has(v)) throw new TypeError("Converting circular structure to JSON");
  const liste = Array.isArray(v);
  if (!liste && MONATSTEILE_REIHENFOLGE.has(v) && typeof v.toJSON !== "function") {
    const vp = Object.getPrototypeOf(v);
    if (vp === Object.prototype || vp === null) {
      const teile = MONATSTEILE.get(v);
      let teileOk = !!teile;
      if (teileOk) {
        for (const t of /** @type {Map<any, any>} */ (teile).values()) {
          if (typeof t.toJSON === "function" || t === v || stapel.has(t)) { teileOk = false; break; }
          const tp = Object.getPrototypeOf(t);
          if (tp !== Object.prototype && tp !== null) { teileOk = false; break; }
        }
      }
      if (teileOk) {
        stapel.add(v);
        schreibe("{");
        let erst = true;
        for (const t of /** @type {Map<any, any>} */ (teile).values()) {
          const tks = Object.keys(t);
          for (let i = 0; i < tks.length; i++) {
            const k = tks[i];
            const w = vorbereitet(k, t[k]);
            if (w === AUSGELASSEN) continue;
            schreibe(erst ? `${JSON.stringify(k)}:` : `,${JSON.stringify(k)}:`);
            erst = false;
            if (typeof w !== "object" || w === null) schreibe(/** @type {string} */ (JSON.stringify(w)));
            else yield* jsonWertSchritte(w, schreibe, stapel, z);
            if (++z.n >= JSON_TAKT) { z.n = 0; yield; }
          }
        }
        schreibe("}");
        stapel.delete(v);
        return;
      }
    }
  }
  const ks = liste ? null : Object.keys(v);
  const kosten = kleinSchlichtKosten(v, ks, stapel);
  if (kosten > 0) {
    schreibe(/** @type {string} */ (JSON.stringify(v)));
    z.n += kosten;
    if (z.n >= JSON_TAKT) { z.n = 0; yield; }
    return;
  }
  stapel.add(v);
  if (liste) {
    schreibe("[");
    const n = v.length;
    for (let i = 0; i < n; i++) {
      if (i) schreibe(",");
      const w = vorbereitet(String(i), v[i]);
      if (w === AUSGELASSEN) schreibe("null");
      else if (typeof w !== "object" || w === null) schreibe(/** @type {string} */ (JSON.stringify(w)));
      else yield* jsonWertSchritte(w, schreibe, stapel, z);
      if (++z.n >= JSON_TAKT) { z.n = 0; yield; }
    }
    schreibe("]");
  } else {
    schreibe("{");
    let erst = true;
    for (const k of /** @type {string[]} */ (ks)) {
      const w = vorbereitet(k, v[k]);
      if (w === AUSGELASSEN) continue;
      schreibe(erst ? `${JSON.stringify(k)}:` : `,${JSON.stringify(k)}:`);
      erst = false;
      if (typeof w !== "object" || w === null) schreibe(/** @type {string} */ (JSON.stringify(w)));
      else yield* jsonWertSchritte(w, schreibe, stapel, z);
      if (++z.n >= JSON_TAKT) { z.n = 0; yield; }
    }
    schreibe("}");
  }
  stapel.delete(v);
}

/**
 * Derselbe Text wie JSON.stringify(wert), in Stücken an `schreibe`, als Schritte. Ergibt JSON.stringify undefined
 * (oberste Ebene undefined, Funktion, Symbol), wird nichts geschrieben.
 * @param {any} wert @param {(s: string) => void} schreibe @returns {Generator<void, void, void>}
 */
export function* jsonSchritte(wert, schreibe) {
  const w = vorbereitet("", wert);
  if (w === AUSGELASSEN) return;
  if (typeof w !== "object" || w === null) { schreibe(/** @type {string} */ (JSON.stringify(w))); return; }
  yield* jsonWertSchritte(w, schreibe, new Set(), { n: 0 });
}

/**
 * Bytezahl (UTF-8) von JSON.stringify(wert), ohne den Text zu bauen, als Schritte.
 * @param {any} wert @returns {Generator<void, number, void>}
 */
export function* jsonBytesSchritte(wert) {
  let n = 0;
  /** @type {string[]} */
  const teile = [];
  let laenge = 0;
  yield* jsonSchritte(wert, (s) => {
    teile.push(s);
    laenge += s.length;
    if (laenge >= 16384) {
      n += Buffer.byteLength(teile.length === 1 ? teile[0] : teile.join(""), "utf8");
      teile.length = 0;
      laenge = 0;
    }
  });
  if (laenge > 0) n += Buffer.byteLength(teile.length === 1 ? teile[0] : teile.join(""), "utf8");
  return n;
}

/**
 * JSON.stringify(wert) als Strom (UTF-8). Jedes Lesen erzeugt ein Stück von etwa `stueckZeichen` Zeichen und gibt die
 * Ereignisschleife frei, sobald `budgetMs` am Stück erreicht ist. Wirft das Erzeugen, endet der Strom mit diesem
 * Fehler (der Leser sieht nie einen vollständigen Text); bricht der Leser ab, läuft das Erzeugen nicht weiter.
 * @param {any} wert @param {{ budgetMs?: number, stueckZeichen?: number }} [o] @returns {ReadableStream<Uint8Array>}
 */
export function jsonStrom(wert, { budgetMs = HAEPPCHEN_MS, stueckZeichen = 65536 } = {}) {
  /** @type {string[]} */
  let teile = [];
  let laenge = 0, fertig = false, abgebrochen = false;
  const it = jsonSchritte(wert, (s) => { teile.push(s); laenge += s.length; });
  const kodierer = new TextEncoder();
  /* Die Uhr läuft über die Stücke hinweg: Ein Leser, der sofort weiterliest, ruft pull als Mikrotask auf — ohne
     gemeinsame Uhr gäbe dann kein Stück je die Schleife frei (gemessen: Lücken um 30 ms bei 13 MB). */
  let beginn = performance.now();
  return new ReadableStream({
    async pull(c) {
      while (!fertig && laenge < stueckZeichen) {
        if (performance.now() - beginn >= budgetMs) {
          await nachgeben();
          if (abgebrochen) return;
          beginn = performance.now();
        }
        fertig = !!it.next().done;
      }
      if (laenge) { c.enqueue(kodierer.encode(teile.join(""))); teile = []; laenge = 0; }
      if (fertig) c.close();
    },
    cancel() { abgebrochen = true; it.return(undefined); },
  }, { highWaterMark: 0 });
}

const MONATSTEILE = new WeakMap();
const MONATSTEILE_REIHENFOLGE = new WeakSet();
const LEER_MONATSTEIL = Object.freeze({});

/** Merkt je eingefrorenem zusammengesetztem Monatsfeld eine unveränderliche Kopie von Map(Monat -> eingefrorenes Scherbenfeld).
 *  `reihenfolgeGleich: true` darf nur gesetzt werden, wenn `feldObj` nachweislich ohne Kernbeitrag aus rein disjunkten
 *  Scherben ohne Array-Index-Schlüssel exakt in der Einfügereihenfolge von `nachMonat` zusammengesetzt wurde. */
export function monatsTeileMerken(feldObj, nachMonat, opt) {
  if (!feldObj || typeof feldObj !== "object" || !Object.isFrozen(feldObj) || !(nachMonat instanceof Map)) return;
  for (const v of nachMonat.values()) {
    if (!v || typeof v !== "object" || !Object.isFrozen(v)) return;
  }
  MONATSTEILE.set(feldObj, new Map(nachMonat));
  if (opt && opt.reihenfolgeGleich === true) MONATSTEILE_REIHENFOLGE.add(feldObj);
  else MONATSTEILE_REIHENFOLGE.delete(feldObj);
}

/** Liefert für ein gemerktes Monatsfeld direkt das unveränderliche Objekt genau eines Monats (oder {} wenn leer), sonst null. */
export function monatsTeil(feldObj, monat) {
  if (!feldObj || typeof feldObj !== "object") return null;
  const map = MONATSTEILE.get(feldObj);
  return map ? (map.get(monat) || LEER_MONATSTEIL) : null;
}

/** true, wenn `feldObj` nachweislich ohne undatierte/Kern-Schlüssel aus disjunkten Monatsscherben zusammengesetzt und eingefroren wurde. */
export function hatMonatsTeile(feldObj) {
  return !!(feldObj && typeof feldObj === "object" && MONATSTEILE.has(feldObj));
}

/** Liefert für ein gemerktes Monatsfeld die Map(Monat -> eingefrorenes Scherbenfeld), sonst null. */
export function monatsTeileMap(feldObj) {
  if (!feldObj || typeof feldObj !== "object") return null;
  return MONATSTEILE.get(feldObj) || null;
}

/** Wie oft `tiefEinfrierenSchritte` `yield` anbietet: alle 256 besuchten Objekte/Schlüssel (Zweierpotenz, passend zu JSON_TAKT). */
export const FREEZE_TAKT = 256;
const FREEZE_TAKT_MASKE = FREEZE_TAKT - 1;
const TIEF_GEFROREN = new WeakSet();

/** true, wenn `o` nachweislich (z. B. frisch aus JSON.parse oder rein aus bewiesen eingefrorenen Scherben) tief eingefroren wurde. */
export function istTiefGefroren(o) {
  return !!(o && typeof o === "object" && TIEF_GEFROREN.has(o));
}

/** Markiert ein bereits nachweislich tief eingefrorenes Objekt (nur auf frisch geparstem JSON oder aus bewiesen tief eingefrorenen Quellen). */
export function tiefGefrorenMerken(o) {
  if (o && typeof o === "object" && Object.isFrozen(o)) TIEF_GEFROREN.add(o);
}

/**
 * Tief einfrieren (gelesenes JSON: keine Zyklen) als Schritte-Generator (P42): iterativ ohne Rekursion,
 * bietet alle 256 besuchten Objekte/Schlüssel ein `yield` an. Nur nachweislich tief eingefrorene Teilbäume
 * (TIEF_GEFROREN) werden in O(1) übersprungen; flach eingefrorene Objekte werden weiter durchlaufen, damit
 * unfrozen verschachtelte Objekte sicher eingefroren werden.
 * @param {any} wurzel @returns {Generator<void, any, void>}
 */
export function* tiefEinfrierenSchritte(wurzel) {
  if (!wurzel || typeof wurzel !== "object" || TIEF_GEFROREN.has(wurzel)) return wurzel;
  const stapel = [wurzel];
  /** @type {WeakSet<object> | null} */
  let besuchtGefroren = null;
  let n = 0;
  while (stapel.length) {
    const o = stapel.pop();
    if (!o || typeof o !== "object" || TIEF_GEFROREN.has(o)) continue;
    if (Object.isFrozen(o)) {
      if (!besuchtGefroren) besuchtGefroren = new WeakSet();
      if (besuchtGefroren.has(o)) continue;
      besuchtGefroren.add(o);
    } else {
      Object.freeze(o);
    }
    if (Array.isArray(o)) {
      for (let i = 0; i < o.length; i++) {
        const v = o[i];
        if (v && typeof v === "object" && !TIEF_GEFROREN.has(v)) {
          if (Array.isArray(v) && v.length === 0 && !Object.isFrozen(v)) Object.freeze(v);
          else stapel.push(v);
        }
        if ((++n & FREEZE_TAKT_MASKE) === 0) yield;
      }
    } else {
      const ks = Object.keys(o);
      for (let i = 0; i < ks.length; i++) {
        const v = o[ks[i]];
        if (v && typeof v === "object" && !TIEF_GEFROREN.has(v)) {
          if (Array.isArray(v) && v.length === 0 && !Object.isFrozen(v)) Object.freeze(v);
          else stapel.push(v);
        }
        if ((++n & FREEZE_TAKT_MASKE) === 0) yield;
      }
    }
  }
  return wurzel;
}
