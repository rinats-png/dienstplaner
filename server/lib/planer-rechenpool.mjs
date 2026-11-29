/* ==========================================================================
   PLANER-RECHENPOOL (B-4 Schritt 1, Betreiberentscheidung 2026-11-29)

   „Ein Planer, der bei längeren Berechnungen den gemeinsamen Anfrageprozess
   aller Betriebe blockiert, wird nicht produktiv aktiviert.“ — deshalb rechnen
   Planvorschlag und Verbessern in getrennten Fäden (node:worker_threads,
   server/lib/planer-rechenworker.mjs), nie im Anfragefaden. Kein Redis, kein
   externer Dienst: eine Warteschlange im Arbeitsspeicher dieses Prozesses
   (wie die Vorschläge selbst, planer-aktion.mjs: genau ein Prozess je Ablage).

   Bausteine:
   - Warteschlange begrenzt: gesamt (wartend + laufend), je Mandant (Raum und
     Betrieb), je Besitzer (Raum, Betrieb, Person bzw. Rolle). Überlauf ⇒
     Absage `planer-ausgelastet` mit Grund (gesamt/mandant/besitzer).
   - Faire Reihenfolge: der am längsten nicht bediente Mandant zuerst
     (Round-Robin statt FIFO; ein Betrieb mit vielen Aufträgen verdrängt
     keinen anderen), innerhalb eines Mandanten in Ankunftsreihenfolge.
   - Keine Mehrfachberechnung: gleicher Besitzer, gleiche Art, gleiche
     Planungsgrundlage (vorschlagBasis), gleicher Monat, Tag, gleiche
     Optionen ⇒ der laufende bzw. kürzlich fertige Auftrag wird
     wiederverwendet. Nie über Besitz- oder Mandantengrenzen hinweg.
   - Laufzeitgrenze je Auftrag (terminate, `planer-zeitueberschreitung`),
     Speichergrenze je Faden (resourceLimits, `planer-speicher`; ist sie durch
     ein prozessweites --max-old-space-size unwirksam, rechnet der Faden nicht:
     `planer-speicher-unwirksam`, fail closed), Ausfall
     (Absturz, Exit, Protokollfehler) ⇒ `planer-worker-ausfall`; der Faden
     wird ersetzt, der Pool bleibt nutzbar, kein Versprechen bleibt hängen.
     Kein Teilergebnis in all diesen Fällen.
   - Abbruch durch den Besitzer (wartend: entfernt; laufend: Faden beendet und
     ersetzt), Fortschritt (Phase, Aufwandsverbrauch; nur Anzeige).
   - Keine Uhr- oder Zeitgeberreste: Aufräumen nur bei Aufrufen; der einzige
     Zeitgeber (Laufzeitgrenze) hängt am laufenden Auftrag und wird immer
     gelöscht; schliessen() beendet alle Fäden.

   Sicherheitsgrenzen: Der Pool prüft keine Rechte — der Aufrufer (Schritt 2:
   planer-aktion.mjs, planer-verbessern-aktion.mjs) prüft wie bisher Rolle →
   Freigabe → Besitz → Mandant → Abschluss → Sichtbarkeitssperre und reiht erst
   danach ein. Jeder Abruf (auftrag, warten, abbrechen) verlangt denselben
   Besitz; ein fremder Auftrag ist „unbekannt“ (kein Existenzorakel). Ein
   Ergebnis aus dem Faden ist nur ein Vorschlag: übernommen wird nie direkt,
   sondern nur über die bestehende serverseitige Prüfung auf frisch gelesenem
   Stand (vorschlagBasis-Vergleich, uebernahmePruefen, verbesserungNachrechnen).

   Grenzen: vorläufig, FREIGABE OFFEN — endgültige Werte erst nach Messung auf
   produktionsnaher Umgebung (docs/acc45/WP-I7-nachweis.md, „B-4
   Berechnungsarchitektur“, Messplan).
   ========================================================================== */
import { Worker } from "node:worker_threads";
import { randomBytes, createHash } from "node:crypto";
import { vorschlagBasis } from "./engine/planer-uebernahme.mjs";
import { RECHENWORKER_MARKE } from "./planer-rechenworker.mjs";

/** Kennzeichen aller Grenzwerte dieses Moduls. */
export const RECHENPOOL_FREIGABE = "vorläufig, FREIGABE OFFEN";

/**
 * Vorgabewerte (vorläufig, FREIGABE OFFEN). Referenz Entwicklungslaptop (docs/acc45/MESSUNG-LAST-PLANER.md): Planer synchron 7,9 s bei
 * 100, 15,9 s bei 120, 31,5 s bei 160 Personen; Aufwandsgrenze 1 Mio Einheiten ≈ 20–30 s; Speicher je Lauf ≤ 300 MB RSS.
 */
export const RECHENPOOL_VORGABEN = Object.freeze({
  worker: 1,                 // Fäden gleichzeitig (ein Kern bleibt den Anfragen)
  warteschlange: 20,         // Aufträge gesamt, wartend + laufend
  jeMandant: 3,              // je Raum und Betrieb, wartend + laufend
  jeBesitzer: 2,             // je Besitzer, wartend + laufend
  laufzeitMs: 60000,         // je Auftrag ab Start im Faden (Empfehlung MESSUNG-LAST-PLANER.md; gemessen 31,5 s bei 160 Personen)
  speicherMb: 512,           // maxOldGenerationSizeMb je Faden (gemessen ≤ 300 MB RSS je Lauf, ganzer Prozess)
  jungMb: 64,                // maxYoungGenerationSizeMb je Faden
  wiederverwendenMs: 120000, // fertiges Ergebnis bei gleicher Grundlage wiederverwenden
  haltenMs: 600000,          // beendete Aufträge abrufbar
  gehalten: 200,             // beendete Aufträge höchstens
});

/** Zulässiger Bereich je Grenze [min, max]; außerhalb oder keine ganze Zahl ⇒ Vorgabewert. */
export const RECHENPOOL_BEREICH = Object.freeze({
  worker: [1, 8], warteschlange: [1, 1000], jeMandant: [1, 100], jeBesitzer: [1, 20], laufzeitMs: [50, 900000], speicherMb: [16, 4096],
  jungMb: [4, 512], wiederverwendenMs: [0, 3600000], haltenMs: [0, 86400000], gehalten: [0, 10000],
});

/** Umgebungsvariablen der Betreiberkonfiguration je Grenze (Schritt 2 liest sie beim Start). */
export const RECHENPOOL_UMGEBUNG = Object.freeze({
  worker: "CENTRIC_PLANER_WORKER", warteschlange: "CENTRIC_PLANER_WARTESCHLANGE", jeMandant: "CENTRIC_PLANER_JE_MANDANT",
  jeBesitzer: "CENTRIC_PLANER_JE_BESITZER", laufzeitMs: "CENTRIC_PLANER_LAUFZEIT_MS", speicherMb: "CENTRIC_PLANER_SPEICHER_MB",
  jungMb: "CENTRIC_PLANER_JUNG_MB", wiederverwendenMs: "CENTRIC_PLANER_WIEDERVERWENDEN_MS", haltenMs: "CENTRIC_PLANER_HALTEN_MS",
  gehalten: "CENTRIC_PLANER_GEHALTEN",
});

/** Kennungen nach außen (Schritt 2 bildet sie auf Status und Text ab). */
export const RECHENPOOL_CODES = Object.freeze({
  ausgelastet: "planer-ausgelastet", zeit: "planer-zeitueberschreitung", speicher: "planer-speicher", ausfall: "planer-worker-ausfall",
  speicherUnwirksam: "planer-speicher-unwirksam", abgebrochen: "planer-abgebrochen", geschlossen: "planer-geschlossen", rechenfehler: "planer-rechenfehler", ungueltig: "planer-auftrag-ungueltig",
  unbekannt: "auftrag-unbekannt", beendet: "auftrag-beendet",
});
const C = RECHENPOOL_CODES;
const FADEN_CODES = new Set([C.rechenfehler, C.ungueltig, C.speicherUnwirksam]);
/** Höchste Heap-Grenze eines Fadens in MB, die als wirksame Speichergrenze gilt (V8: Old Space + 1,5 × Young, dazu Spielraum). */
export const speicherHoechstMb = (/** @type {{ speicherMb: number, jungMb: number }} */ g) => g.speicherMb + 1.5 * g.jungMb + 8;

/** Erlaubte Optionen je Art (Werte nur boolean oder ganze Zahl; alles andere: ungültig). */
export const RECHENARTEN = Object.freeze({
  vorschlag: Object.freeze(["freigabe", "bericht", "startwert", "zuege", "aufwand", "maxProPerson", "vorgabenAufwand", "planbefundAufwand", "aggregate", "bloecke"]),
  verbessern: Object.freeze(["startwert", "aufwand", "planbefundAufwand", "vorgabenAufwand"]),
});

/** Schalter, die die Engine-Importkette des Fadens liest und die der Faden je Auftrag erhält — sonst nichts (keine Geheimnisse; Drift-Prüfung). */
export const UMGEBUNG_ERLAUBT = Object.freeze(["CENTRIC_KETTE_AUS", "CENTRIC_DATENSCHUTZLAUF", "CENTRIC_NOTRUF_JE_STUNDE"]);

export const RECHENWORKER_DATEI = new URL("./planer-rechenworker.mjs", import.meta.url);

const MONAT = /^\d{4}-(0[1-9]|1[0-2])$/;
const TAG = /^\d{4}-\d{2}-\d{2}$/;
const ZUSTAENDE = Object.freeze({ wartet: "wartet", laeuft: "laeuft", fertig: "fertig", fehler: "fehler", abgebrochen: "abgebrochen" });
const istObjekt = (x) => x !== null && typeof x === "object" && !Array.isArray(x);
const textOk = (x) => typeof x === "string" && x.length > 0 && x.length <= 200;

/**
 * Grenzen aus Rohwerten: je Schlüssel eine ganze Zahl im Bereich, sonst der Vorgabewert. Unbekannte Schlüssel zählen nicht.
 * @param {Record<string, any>} [roh] @returns {typeof RECHENPOOL_VORGABEN}
 */
export function rechenpoolGrenzen(roh = {}) {
  /** @type {Record<string, number>} */
  const g = {};
  for (const [k, v] of Object.entries(RECHENPOOL_VORGABEN)) {
    const w = istObjekt(roh) ? roh[k] : undefined, [min, max] = RECHENPOOL_BEREICH[k];
    g[k] = Number.isInteger(w) && w >= min && w <= max ? w : v;
  }
  if (g.wiederverwendenMs > g.haltenMs) g.wiederverwendenMs = g.haltenMs;
  return /** @type {any} */ (Object.freeze(g));
}

/**
 * Grenzen aus der Umgebung (RECHENPOOL_UMGEBUNG, nur Ziffern; sonst Vorgabe).
 * @param {Record<string, string | undefined>} [env]
 */
export function rechenpoolGrenzenAusUmgebung(env = process.env) {
  /** @type {Record<string, number>} */
  const roh = {};
  for (const [k, name] of Object.entries(RECHENPOOL_UMGEBUNG)) { const t = env[name]; if (typeof t === "string" && /^\d{1,9}$/.test(t)) roh[k] = Number(t); }
  return rechenpoolGrenzen(roh);
}

/** Erlaubte Schalter aus der Umgebung (Momentaufnahme beim Einreihen). */
export function umgebungFuerFaden(env = process.env) {
  /** @type {Record<string, string>} */
  const u = {};
  for (const k of UMGEBUNG_ERLAUBT) if (typeof env[k] === "string") u[k] = env[k];
  return u;
}

/** Stabile Textform (Schlüssel sortiert) für den Fingerprint. */
function stabil(x) {
  if (Array.isArray(x)) return `[${x.map(stabil).join(",")}]`;
  if (istObjekt(x)) return `{${Object.keys(x).sort().map((k) => `${JSON.stringify(k)}:${stabil(x[k])}`).join(",")}}`;
  return JSON.stringify(x);
}

function tiefEinfrieren(wert) {
  const stapel = [wert];
  while (stapel.length) {
    const x = stapel.pop();
    if (x === null || typeof x !== "object" || Object.isFrozen(x)) continue;
    Object.freeze(x);
    for (const k of Object.keys(x)) stapel.push(x[k]);
  }
  return wert;
}

/** Optionen prüfen: nur erlaubte Schlüssel, Werte boolean oder ganze Zahl. null = ungültig. */
function optionenPruefen(art, roh, arten) {
  if (roh === undefined) return {};
  if (!istObjekt(roh)) return null;
  const erlaubt = arten[art];
  /** @type {Record<string, any>} */
  const o = {};
  for (const [k, v] of Object.entries(roh)) {
    if (!erlaubt.includes(k)) return null;
    if (typeof v !== "boolean" && !Number.isSafeInteger(v)) return null;
    o[k] = v;
  }
  return o;
}

/**
 * Pool erzeugen.
 * @param {{ grenzen?: Record<string, any>, workerDatei?: URL | string, uhr?: () => number, arten?: Record<string, readonly string[]>,
 *   umgebung?: () => Record<string, string> }} [einst]
 *   `workerDatei`, `arten`, `uhr`, `umgebung` nur für Prüfungen (Testfaden, feste Uhr).
 */
export function rechenpoolErzeugen(einst = {}) {
  const G = rechenpoolGrenzen(einst.grenzen || {});
  const datei = einst.workerDatei || RECHENWORKER_DATEI;
  const uhr = typeof einst.uhr === "function" ? einst.uhr : () => Date.now();
  const arten = einst.arten || RECHENARTEN;
  const umgebung = typeof einst.umgebung === "function" ? einst.umgebung : () => umgebungFuerFaden();

  /** @type {Map<string, any>} alle bekannten Aufträge (aktiv und beendet), Einfügereihenfolge = Anlegen */
  const auftraege = new Map();
  /** @type {any[]} wartende Aufträge in Ankunftsreihenfolge */
  const wartend = [];
  /** @type {Map<string, number>} Mandant → Nummer der letzten Bedienung (Fairness); geleert, sobald nichts mehr aktiv ist */
  const bedient = new Map();
  /** @type {Map<string, any>} Fingerprint → aktiver Auftrag */
  const aktivNach = new Map();
  /** @type {Map<string, any>} Fingerprint → fertiger Auftrag (wiederverwendbar) */
  const fertigNach = new Map();
  /** @type {Set<any>} Fäden: { worker, auftrag, fehlerCode, weg } */
  const faeden = new Set();
  /** @type {Set<Promise<any>>} laufende terminate() */
  const beendend = new Set();
  let geschlossen = false, bedienNr = 0, startNr = 0;
  const zaehler = { angenommen: 0, wiederverwendet: 0, abgelehnt: 0, fertig: 0, fehler: 0, zeit: 0, speicher: 0, ausfall: 0, abgebrochen: 0, faedenGestartet: 0 };

  const besitzKey = (b) => `${b.raum}\u0000${b.mandantId}\u0000${b.wer}`;
  const mandantKey = (b) => `${b.raum}\u0000${b.mandantId}`;
  const aktive = () => [...auftraege.values()].filter((a) => a.zustand === ZUSTAENDE.wartet || a.zustand === ZUSTAENDE.laeuft);

  /** Beendete Aufträge nach Frist und Höchstzahl entfernen (nur bei Aufrufen; kein Zeitgeber). */
  function aufraeumen() {
    const jetzt = uhr();
    for (const [k, a] of fertigNach) if (jetzt - a.endeMs > G.wiederverwendenMs) fertigNach.delete(k);
    const beendet = [...auftraege.values()].filter((a) => a.endeMs !== null);
    for (const a of beendet) if (jetzt - a.endeMs > G.haltenMs) auftraege.delete(a.id);
    const rest = beendet.filter((a) => auftraege.has(a.id));
    for (const a of rest.slice(0, Math.max(0, rest.length - G.gehalten))) auftraege.delete(a.id);
    for (const [k, a] of fertigNach) if (!auftraege.has(a.id)) fertigNach.delete(k);
  }

  /** Nächster wartender Auftrag: Mandant mit der ältesten letzten Bedienung (nie bedient zuerst), dann Ankunft. */
  function naechsterIndex(liste, nr) {
    let best = -1, bestRang = Infinity;
    const gesehen = new Set();
    for (let i = 0; i < liste.length; i++) {
      const mk = liste[i].mandantKey;
      if (gesehen.has(mk)) continue;
      gesehen.add(mk);
      const rang = nr.has(mk) ? nr.get(mk) : -1;
      if (rang < bestRang) { best = i; bestRang = rang; }
    }
    return best;
  }

  /** Position (1 = als Nächstes) eines wartenden Auftrags nach derselben Regel. */
  function position(auftrag) {
    const liste = [...wartend], nr = new Map(bedient);
    let n = 0, p = bedienNr;
    while (liste.length) {
      const i = naechsterIndex(liste, nr);
      const a = liste.splice(i, 1)[0];
      n++;
      if (a === auftrag) return n;
      nr.set(a.mandantKey, p++);
    }
    return null;
  }

  /** Abbild für den Besitzer. */
  function abbild(a) {
    return {
      auftragId: a.id, art: a.art, ym: a.ym, zustand: a.zustand, code: a.code, basis: a.basis,
      position: a.zustand === ZUSTAENDE.wartet ? position(a) : null, startNr: a.startNr,
      fortschritt: a.fortschritt, ergebnis: a.zustand === ZUSTAENDE.fertig ? a.ergebnis : null,
    };
  }

  /** Auftrag beenden (genau einmal): Zustand, Zähler, Zeitgeber, wartende Abrufe. */
  function beenden(a, zustand, code, ergebnis) {
    if (a.endeMs !== null) return;
    a.zustand = zustand; a.code = code; a.ergebnis = ergebnis === undefined ? null : ergebnis; a.endeMs = uhr();
    if (a.zeitgeber) { clearTimeout(a.zeitgeber); a.zeitgeber = null; }
    a.bestand = null;
    const i = wartend.indexOf(a);
    if (i >= 0) wartend.splice(i, 1);
    if (aktivNach.get(a.schluessel) === a) aktivNach.delete(a.schluessel);
    if (zustand === ZUSTAENDE.fertig) { fertigNach.set(a.schluessel, a); zaehler.fertig++; }
    else if (zustand === ZUSTAENDE.abgebrochen) zaehler.abgebrochen++;
    else {
      zaehler.fehler++;
      if (code === C.zeit) zaehler.zeit++; else if (code === C.speicher || code === C.speicherUnwirksam) zaehler.speicher++; else if (code === C.ausfall) zaehler.ausfall++;
    }
    if (!aktive().length) bedient.clear();
    const w = a.wartende; a.wartende = [];
    const bild = abbild(a);
    for (const f of w) f(bild);
  }

  /** Faden aus dem Pool nehmen und beenden (Zeitüberschreitung, Abbruch, Ausfall, Schließen). */
  function fadenWeg(f) {
    if (f.weg) return;
    f.weg = true;
    faeden.delete(f);
    const p = f.worker.terminate().catch(() => {}).finally(() => beendend.delete(p));
    beendend.add(p);
  }

  function fadenStarten() {
    const f = { worker: /** @type {any} */ (null), auftrag: /** @type {any} */ (null), fehlerCode: /** @type {string | null} */ (null), weg: false };
    f.worker = new Worker(datei, {
      workerData: { marke: RECHENWORKER_MARKE }, env: {}, execArgv: [], argv: [],
      resourceLimits: { maxOldGenerationSizeMb: G.speicherMb, maxYoungGenerationSizeMb: G.jungMb },
    });
    zaehler.faedenGestartet++;
    f.worker.unref();
    f.worker.on("message", (n) => nachricht(f, n));
    f.worker.on("error", (e) => { f.fehlerCode = e && /** @type {any} */ (e).code === "ERR_WORKER_OUT_OF_MEMORY" ? C.speicher : C.ausfall; });
    f.worker.on("messageerror", () => { f.fehlerCode = C.ausfall; const a = f.auftrag; f.auftrag = null; if (a) beenden(a, ZUSTAENDE.fehler, C.ausfall); fadenWeg(f); verteilen(); });
    f.worker.on("exit", () => {
      const a = f.auftrag; f.auftrag = null;
      f.weg = true; faeden.delete(f);
      if (a) beenden(a, ZUSTAENDE.fehler, f.fehlerCode || C.ausfall);
      verteilen();
    });
    faeden.add(f);
    return f;
  }

  function nachricht(f, n) {
    const a = f.auftrag;
    if (!a || f.weg) return;
    if (!istObjekt(n) || n.id !== a.id) { f.auftrag = null; beenden(a, ZUSTAENDE.fehler, C.ausfall); fadenWeg(f); verteilen(); return; }
    if (n.typ === "fortschritt") {
      const erledigt = Number(n.erledigt), gesamt = Number(n.gesamt);
      if (typeof n.phase === "string" && n.phase.length <= 40 && Number.isFinite(erledigt) && Number.isFinite(gesamt) && gesamt > 0 && erledigt >= 0)
        a.fortschritt = Object.freeze({ phase: n.phase, erledigt: Math.min(erledigt, gesamt), gesamt });
      return;
    }
    f.auftrag = null;
    f.worker.unref();
    if (n.typ === "fertig") beenden(a, ZUSTAENDE.fertig, null, tiefEinfrieren(n.ergebnis));
    else if (n.typ === "fehler") beenden(a, ZUSTAENDE.fehler, FADEN_CODES.has(n.code) ? n.code : C.rechenfehler);
    else { beenden(a, ZUSTAENDE.fehler, C.ausfall); fadenWeg(f); }
    verteilen();
  }

  /** Freie Fäden mit wartenden Aufträgen belegen (fair). */
  function verteilen() {
    while (!geschlossen && wartend.length) {
      let f = [...faeden].find((x) => !x.auftrag && !x.weg);
      if (!f && faeden.size >= G.worker) return;
      const i = naechsterIndex(wartend, bedient);
      const a = wartend.splice(i, 1)[0];
      bedient.set(a.mandantKey, bedienNr++);
      try { if (!f) f = fadenStarten(); } catch { beenden(a, ZUSTAENDE.fehler, C.ausfall); continue; }
      a.zustand = ZUSTAENDE.laeuft; a.startNr = ++startNr;
      f.auftrag = a; f.fehlerCode = null;
      f.worker.ref();
      const fz = f;
      a.zeitgeber = setTimeout(() => { if (fz.auftrag === a) { fz.auftrag = null; beenden(a, ZUSTAENDE.fehler, C.zeit); fadenWeg(fz); verteilen(); } }, G.laufzeitMs);
      a.zeitgeber.unref();
      try {
        f.worker.postMessage({ typ: "rechnen", id: a.id, art: a.art, bestand: a.bestand, ym: a.ym, heute: a.heute, optionen: a.optionen, umgebung: a.umgebung,
          speicherHoechstMb: speicherHoechstMb(G) });
      } catch {
        f.auftrag = null; beenden(a, ZUSTAENDE.fehler, C.ausfall); fadenWeg(f); continue;
      }
      a.bestand = null;
    }
  }

  const holen = (id, besitz) => {
    if (typeof id !== "string" || !istObjekt(besitz)) return null;
    const a = auftraege.get(id);
    return a && a.besitzKey === besitzKey(besitz) ? a : null;
  };

  return Object.freeze({
    grenzen: G,
    /**
     * Auftrag einreihen. Rechte prüft der Aufrufer vorher. Der Bestand wird sofort kopiert (spätere Änderungen wirken nicht).
     * @param {{ art: string, besitz: { raum: string, mandantId: string, wer: string }, bestand: any, ym: string, heute: string, optionen?: Record<string, any> }} e
     * @returns {{ ok: true, auftragId: string, basis: string, wiederverwendet: null | "laufend" | "fertig" } | { ok: false, code: string, grund?: string }}
     */
    einreihen(e) {
      if (geschlossen) return { ok: false, code: C.geschlossen };
      const b = istObjekt(e) ? e.besitz : null;
      if (!istObjekt(e) || !Object.prototype.hasOwnProperty.call(arten, e.art) || !istObjekt(b) || !textOk(b.raum) || !textOk(b.mandantId) || !textOk(b.wer)
        || typeof e.ym !== "string" || !MONAT.test(e.ym) || typeof e.heute !== "string" || !TAG.test(e.heute) || !istObjekt(e.bestand))
        return { ok: false, code: C.ungueltig };
      const optionen = optionenPruefen(e.art, e.optionen, arten);
      if (!optionen) return { ok: false, code: C.ungueltig, grund: "optionen" };
      aufraeumen();
      let kopie;
      try { kopie = structuredClone(e.bestand); } catch { return { ok: false, code: C.ungueltig, grund: "bestand" }; }
      const basis = vorschlagBasis(kopie, e.ym);
      if (!basis) return { ok: false, code: C.ungueltig, grund: "basis" };
      const besitz = Object.freeze({ raum: b.raum, mandantId: b.mandantId, wer: b.wer });
      const u = umgebung();
      const fp = createHash("sha256").update(stabil({ art: e.art, ym: e.ym, heute: e.heute, basis, optionen, umgebung: u })).digest("hex");
      const schluessel = `${besitzKey(besitz)}\u0000${fp}`;
      const laufend = aktivNach.get(schluessel);
      if (laufend) { zaehler.wiederverwendet++; return { ok: true, auftragId: laufend.id, basis, wiederverwendet: "laufend" }; }
      const fertig = fertigNach.get(schluessel);
      if (fertig && uhr() - fertig.endeMs <= G.wiederverwendenMs) { zaehler.wiederverwendet++; return { ok: true, auftragId: fertig.id, basis, wiederverwendet: "fertig" }; }
      const akt = aktive();
      const mk = mandantKey(besitz), bk = besitzKey(besitz);
      const grund = akt.length >= G.warteschlange ? "gesamt" : akt.filter((a) => a.mandantKey === mk).length >= G.jeMandant ? "mandant"
        : akt.filter((a) => a.besitzKey === bk).length >= G.jeBesitzer ? "besitzer" : null;
      if (grund) { zaehler.abgelehnt++; return { ok: false, code: C.ausgelastet, grund }; }
      const a = {
        id: `pa-${randomBytes(16).toString("hex")}`, art: e.art, besitzKey: bk, mandantKey: mk, schluessel, ym: e.ym, heute: e.heute, optionen, umgebung: u,
        basis, bestand: kopie, zustand: ZUSTAENDE.wartet, code: null, ergebnis: null, fortschritt: null, startNr: null, endeMs: null, zeitgeber: null,
        /** @type {((x: any) => void)[]} */ wartende: [],
      };
      auftraege.set(a.id, a);
      aktivNach.set(schluessel, a);
      wartend.push(a);
      zaehler.angenommen++;
      verteilen();
      return { ok: true, auftragId: a.id, basis, wiederverwendet: null };
    },
    /** Stand eines Auftrags (nur für denselben Besitz), sonst null. */
    auftrag(id, besitz) { aufraeumen(); const a = holen(id, besitz); return a ? abbild(a) : null; },
    /** Wartet auf das Ende (löst immer auf, nie Ablehnung); fremd oder unbekannt: null. */
    warten(id, besitz) {
      const a = holen(id, besitz);
      if (!a) return Promise.resolve(null);
      if (a.endeMs !== null) return Promise.resolve(abbild(a));
      return new Promise((res) => { a.wartende.push(res); });
    },
    /** Abbruch durch den Besitzer: wartend ⇒ entfernt, laufend ⇒ Faden beendet und ersetzt. */
    abbrechen(id, besitz) {
      const a = holen(id, besitz);
      if (!a) return { ok: false, code: C.unbekannt };
      if (a.endeMs !== null) return { ok: false, code: C.beendet, zustand: a.zustand };
      const f = [...faeden].find((x) => x.auftrag === a);
      if (f) f.auftrag = null;
      beenden(a, ZUSTAENDE.abgebrochen, C.abgebrochen);
      if (f) fadenWeg(f);
      verteilen();
      return { ok: true, zustand: ZUSTAENDE.abgebrochen };
    },
    /** Zustand des Pools (keine Kennungen, keine Personen): Warteschlange, Laufende, Fäden, Zähler, Grenzen. */
    status() {
      aufraeumen();
      const akt = aktive();
      return {
        geschlossen, freigabe: RECHENPOOL_FREIGABE, grenzen: G,
        warteschlange: wartend.length, laufend: akt.filter((a) => a.zustand === ZUSTAENDE.laeuft).length,
        mandantenAktiv: new Set(akt.map((a) => a.mandantKey)).size,
        faeden: { gesamt: faeden.size, belegt: [...faeden].filter((f) => f.auftrag).length },
        gehalten: [...auftraege.values()].filter((a) => a.endeMs !== null).length,
        zaehler: { ...zaehler },
      };
    },
    /** Herunterfahren: alle wartenden und laufenden Aufträge mit `planer-geschlossen` beenden, alle Fäden beenden. Mehrfach aufrufbar. */
    async schliessen() {
      geschlossen = true;
      for (const a of aktive()) beenden(a, ZUSTAENDE.fehler, C.geschlossen);
      for (const f of [...faeden]) { f.auftrag = null; fadenWeg(f); }
      await Promise.all([...beendend]);
    },
  });
}
