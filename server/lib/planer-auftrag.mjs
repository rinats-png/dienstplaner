/* ==========================================================================
   PLANER-AUFTRÄGE (B-4 Schritt 2, Betreiberentscheidung 2026-11-29): der Planer rechnet nie im Anfragefaden.

   POST /api/planer-vorschlag und /api/planer-verbessern prüfen wie bisher (Rolle → Bremse → Freigabe → Rumpf → Betrieb → Abschluss →
   Sichtbarkeitssperre → Grenzen) und reihen erst dann einen Auftrag in den Rechenpool ein (planer-rechenpool.mjs, worker_threads):
   Antwort 202 { auftragId }. Den Stand liefert GET /api/planer-auftrag/<id>, abgebrochen wird mit POST /api/planer-auftrag/<id>/abbrechen.
   Zustände nach außen: wartet | laeuft | fertig | abgebrochen | fehlgeschlagen | veraltet.

   - Nach dem Rechnen baut der Aufrufer (planer-aktion.mjs, planer-verbessern-aktion.mjs) im Hauptfaden auf FRISCH gelesenem Stand den
     bisherigen Datensatz (Vorschlag bzw. Änderungsliste, gehalten wie bisher): weicht vorschlagBasis vom Stand beim Einreihen ab ⇒ `veraltet`
     (nichts gehalten, neu starten). Übernahme, Rücknahme und Liste bleiben synchron und prüfen weiter selbst.
   - Besitz: Raum, Betrieb und Person der Sitzung (ohne Person: die Rolle — wie die gehaltenen Vorschläge seit WP-I7). Fremd oder unbekannt:
     404 `auftrag-unbekannt` (kein Existenzorakel). Der Zustand des Pools (status()) geht an keinen Betrieb.
   - Der Faden erhält nur eine Projektion des EIGENEN Betriebs (projektionFuerFaden): Positivliste der Felder, die die Rechenkette liest,
     Personen ohne BASIS_OHNE_PERSONENFELDER, Einstellungen ohne Modulprotokoll — nie andere Betriebe, Nachrichten, Kontakt- oder Protokolldaten.
   - Alles liegt nur im Arbeitsspeicher dieses Prozesses (wie die Vorschläge). Ein Neustart verwirft Warteschlange, laufende und fertige
     Aufträge: der Abruf meldet dann `auftrag-unbekannt`, die Oberfläche bietet „neu starten“ an. Nichts wird über den Neustart gehalten.
   Grenzen vorläufig, FREIGABE OFFEN (Messung auf Zielhardware, docs/acc45/WP-I7-nachweis.md „B-4 Schritt 2“).
   ========================================================================== */
import { rechenpoolErzeugen, rechenpoolGrenzen, speicherHoechstMb, RECHENPOOL_VORGABEN, RECHENPOOL_BEREICH, RECHENPOOL_CODES } from "./planer-rechenpool.mjs";
import { BASIS_OHNE_PERSONENFELDER } from "./engine/planer-uebernahme.mjs";
import { ANGEHEFTET_FELD } from "./engine/anheften.mjs";
import { ABSCHLUSS_FELD } from "./monatsabschluss.mjs";
import { IST_EINGEFROREN } from "./isteinfrieren.mjs";

/** Standardwerte im Betrieb (vorläufig, FREIGABE OFFEN). Sie passen mit einem Faden in das Containerlimit 512m (SPEICHER_BUDGET).
    Laufzeit: gemessen 31,5 s (Median, Maximum 35,4 s) bei 160 Personen und 28–40 s ab 250 Personen, wenn das Aufwandsbudget endet
    (docs/acc45/MESSUNG-LAST-PLANER.md, Entwicklungslaptop) ⇒ 90 s mit Spielraum für Fadenstart und Bericht. Keine Wiederverwendung fertiger
    Ergebnisse (der daraus gehaltene Vorschlag kann inzwischen übernommen oder verdrängt sein); laufende gleiche Aufträge werden geteilt. */
export const PLANER_POOL_STANDARD = Object.freeze({
  ...RECHENPOOL_VORGABEN,
  worker: 1, laufzeitMs: 90000, speicherMb: 128, jungMb: 16, wiederverwendenMs: 0, haltenMs: 15 * 60 * 1000, gehalten: 100, ergebnisMb: 8, gehaltenMb: 32,
});
/** Umgebungsvariablen (Klasse „konfiguration“, docs/acc45/RELEASE-SCHALTER.json). Ganze Zahl im Bereich RECHENPOOL_BEREICH, sonst Standard. */
export const PLANER_POOL_UMGEBUNG = Object.freeze({
  worker: "CENTRIC_PLANER_FAEDEN", warteschlange: "CENTRIC_PLANER_WARTESCHLANGE", jeRaum: "CENTRIC_PLANER_JE_RAUM", jeMandant: "CENTRIC_PLANER_JE_BETRIEB",
  jeBesitzer: "CENTRIC_PLANER_JE_PERSON", laufzeitMs: "CENTRIC_PLANER_LAUFZEIT_MS", speicherMb: "CENTRIC_PLANER_HEAP_MB", jungMb: "CENTRIC_PLANER_JUNG_MB",
});
/** Speicherbudget des Containers (deploy/compose.yml `memory: 512m`, Prüfung auf Gleichstand): Hauptprozess-Reserve + je Faden die wirksame
    Heap-Grenze (speicherHoechstMb) und eine Grundlast (Modulcode, Puffer außerhalb des Heaps). Passt eine Einstellung nicht ⇒ Fäden und Heap
    auf den Standard (fail safe, `angepasst`). Gemessen: Prozess rund 68 MB Basis, Spitze ≤ 278 MB RSS beim Rechnen im Hauptfaden. */
export const SPEICHER_BUDGET = Object.freeze({ containerMb: 512, hauptprozessMb: 256, fadenGrundlastMb: 48 });
/** Grenzen des Auftragsspeichers (nur Hülle und Ergebnis-Datensatz; das Rohergebnis hält der Pool). */
export const AUFTRAG_HOECHST = Object.freeze({ gesamt: 500, haltenMs: 15 * 60 * 1000 });

/** Speicherbedarf (MB) einer Konfiguration nach SPEICHER_BUDGET. */
export const speicherBedarfMb = (/** @type {any} */ g) => SPEICHER_BUDGET.hauptprozessMb + g.worker * (speicherHoechstMb(g) + SPEICHER_BUDGET.fadenGrundlastMb);

/**
 * Konfiguration des Pools aus der Umgebung. Wirft nie.
 * @param {Record<string, string | undefined>} [env]
 * @returns {{ grenzen: any, ungueltig: string[], angepasst: boolean, bedarfMb: number }}
 */
export function planerPoolKonfiguration(env = process.env) {
  /** @type {Record<string, number>} */
  const g = { ...PLANER_POOL_STANDARD };
  const ungueltig = [];
  for (const [k, name] of Object.entries(PLANER_POOL_UMGEBUNG)) {
    const roh = env && typeof env[name] === "string" ? String(env[name]).trim() : "";
    if (!roh) continue;
    const n = /^\d{1,9}$/.test(roh) ? Number(roh) : NaN;
    const [min, max] = RECHENPOOL_BEREICH[k];
    if (Number.isInteger(n) && n >= min && n <= max) g[k] = n; else ungueltig.push(name);
  }
  let angepasst = false;
  if (speicherBedarfMb(g) > SPEICHER_BUDGET.containerMb) {
    g.worker = PLANER_POOL_STANDARD.worker; g.speicherMb = PLANER_POOL_STANDARD.speicherMb; g.jungMb = PLANER_POOL_STANDARD.jungMb; angepasst = true;
  }
  const grenzen = rechenpoolGrenzen(g);
  return { grenzen, ungueltig, angepasst, bedarfMb: speicherBedarfMb(grenzen) };
}

/* ------------------------------ Projektion für den Faden (Review-Hinweis f) ------------------------------ */
/** Felder des Betriebs, die die Rechenkette des Fadens liest (statisch aus der Importkette von planer-rechenworker.mjs ermittelt, Lesezugriffe
    in Prüfungen aufgezeichnet; Drift: pruefungen/intelligence-planer-auftrag.test.js). Dazu jedes Feld, dessen Name „schichtmodell“ enthält
    (wie vorschlagBasis). NICHT im Faden: Name, Kontakt, Anschrift, Nachrichten, Anfragen, Änderungs- und Modulprotokoll, Krankmeldungen,
    Rechte-Tabelle, Dienstbuch, Rückgängig-Datensätze, Fahrzeiten — und jedes unbekannte Feld. */
export const FADEN_FELDER = Object.freeze(["id", "branche", "bundesland", "anker", "zyklus", "personen", "abwesenheiten", "abweichungen", ANGEHEFTET_FELD,
  ABSCHLUSS_FELD, IST_EINGEFROREN, "aufgaben", "bereichsPlan", "bestaetigungen", "betriebsmittel", "dienstarten", "einheiten", "einspruenge", "einstellungen",
  "einstempeln", "erfassung", "freigaben", "funktionsbereiche", "kompetenzen", "lohnarten", "objekte", "pakete", "paketGrundlage", "paketZustimmungen",
  "postenPlan", "qualifikationen", "sichtEntwuerfe", "sichtIstDaten", "standorte", "unterschreitungen", "vorgaben", "zuschlaege", "belegung"]);
const FELD = new Set(FADEN_FELDER);
const OHNE_PERSON = new Set(BASIS_OHNE_PERSONENFELDER);
const istObjekt = (x) => !!x && typeof x === "object" && !Array.isArray(x);

/**
 * Minimierte Projektion des eigenen Betriebs für den Faden (flach; der Pool kopiert beim Einreihen). vorschlagBasis bleibt gleich (geprüft).
 * @param {any} m @returns {any}
 */
export function projektionFuerFaden(m) {
  if (!istObjekt(m)) return m;
  /** @type {Record<string, any>} */
  const aus = {};
  for (const k of Object.keys(m)) {
    if (!FELD.has(k) && !/schichtmodell/i.test(k)) continue;
    const v = m[k];
    if (k === "personen" && Array.isArray(v)) aus[k] = v.map((p) => (istObjekt(p) ? Object.fromEntries(Object.entries(p).filter(([f]) => !OHNE_PERSON.has(f))) : p));
    else if (k === "einstellungen" && istObjekt(v)) aus[k] = Object.fromEntries(Object.entries(v).filter(([f]) => f !== "modulprotokoll"));
    else aus[k] = v;
  }
  return aus;
}

/* ------------------------------------------ Pool und Aufträge ------------------------------------------ */
let POOL = null;
/** @type {Map<string, any>} */
const AUFTRAEGE = new Map();
const C = RECHENPOOL_CODES;
const AUFTRAG_ID = /^pa-[0-9a-f]{32}$/;
export const AUFTRAG_ZUSTAENDE = Object.freeze(["wartet", "laeuft", "fertig", "abgebrochen", "fehlgeschlagen", "veraltet"]);
/** Kennungen nach außen bei `fehlgeschlagen` aus dem Pool (feste Liste; sonst `planer-rechenfehler`). */
const POOL_FEHLER = new Set([C.zeit, C.speicher, C.speicherUnwirksam, C.ausfall, C.zuGross, C.rechenfehler, C.geschlossen, C.ungueltig]);
/** Allgemeiner Text (keine internen Einzelheiten); die Oberfläche setzt ihre Texte je Kennung. */
const TEXT = Object.freeze({
  fehlgeschlagen: "Die Berechnung ist fehlgeschlagen. Es wurde nichts verändert. Bitte später neu starten.",
  veraltet: "Der Plan hat sich während der Berechnung geändert. Es wurde nichts gehalten. Bitte neu starten.",
  abgebrochen: "Die Berechnung wurde abgebrochen. Es wurde nichts verändert.",
});

/** Der Pool dieses Prozesses (lazy; Grenzen aus der Umgebung beim ersten Gebrauch). */
function pool() {
  if (!POOL) POOL = rechenpoolErzeugen({ grenzen: planerPoolKonfiguration().grenzen });
  return POOL;
}

/** Besitz aus der Sitzung, nie aus dem Rumpf: Raum, Betrieb, Person (ohne Person die Rolle). */
export function auftragBesitz(sitzung, mandantId) {
  return Object.freeze({ raum: String(sitzung.bestand), mandantId: String(mandantId),
    wer: sitzung.person !== null && sitzung.person !== undefined ? `p:${sitzung.person}` : `r:${sitzung.rolle}` });
}
/** Gehört der Auftrag der Sitzung? Raum und Person; trägt die Sitzung einen Betrieb, muss auch er passen. */
function gehoert(a, sitzung) {
  if (!istObjekt(sitzung)) return false;
  const b = auftragBesitz(sitzung, a.besitz.mandantId);
  if (b.raum !== a.besitz.raum || b.wer !== a.besitz.wer) return false;
  return sitzung.mandantId === undefined || sitzung.mandantId === null || String(sitzung.mandantId) === a.besitz.mandantId;
}

function aufraeumen(jetztMs = Date.now()) {
  for (const [id, a] of AUFTRAEGE) if (a.endeMs !== null && jetztMs - a.endeMs > AUFTRAG_HOECHST.haltenMs) AUFTRAEGE.delete(id);
  if (AUFTRAEGE.size <= AUFTRAG_HOECHST.gesamt) return;
  for (const [id, a] of AUFTRAEGE) { if (AUFTRAEGE.size <= AUFTRAG_HOECHST.gesamt) break; if (a.endeMs !== null) AUFTRAEGE.delete(id); }
}
setInterval(() => aufraeumen(), 5 * 60 * 1000).unref();

function ende(a, zustand, code, status = null, daten = null) {
  if (a.endeMs !== null) return;
  a.zustand = zustand; a.code = code; a.ergebnisStatus = status; a.ergebnis = daten; a.endeMs = Date.now();
}

/**
 * Auftrag einreihen. Rechte, Freigabe, Besitz, Mandant, Abschluss und Sichtbarkeit hat der Aufrufer VORHER geprüft.
 * `abschluss(ergebnis)` baut nach dem Rechnen im Hauptfaden den Datensatz: { zustand: "fertig"|"fehlgeschlagen"|"veraltet", code?, status, daten }.
 * @param {{ art: "vorschlag" | "verbessern", besitz: any, m: any, ym: string, heute: string, basis: string, optionen?: Record<string, any>,
 *   abschluss: (ergebnis: any) => Promise<{ zustand: string, code?: string | null, status: number, daten: any }> }} e
 * @returns {{ ok: boolean, auftragId?: string, zustand?: string, code?: string, grund?: string }}
 */
export function auftragStarten(e) {
  aufraeumen();
  const aktiv = [...AUFTRAEGE.values()].filter((a) => a.endeMs === null).length;
  if (aktiv >= AUFTRAG_HOECHST.gesamt) return { ok: false, code: "planer-ausgelastet", grund: "gesamt" };
  const p = pool();
  const r = p.einreihen({ art: e.art, besitz: e.besitz, bestand: projektionFuerFaden(e.m), ym: e.ym, heute: e.heute, optionen: e.optionen });
  if (!r.ok) return { ok: false, code: r.code === C.ausgelastet ? "planer-ausgelastet" : r.code === C.geschlossen ? "planer-geschlossen" : "pruefung-fehlgeschlagen",
    ...(r.code === C.ausgelastet && r.grund ? { grund: r.grund } : {}) };
  /* Die Projektion muss dieselbe Planungsgrundlage haben wie der volle Betrieb — sonst fail closed (nichts rechnen). */
  if (r.basis !== e.basis) { p.abbrechen(r.auftragId, e.besitz); return { ok: false, code: "pruefung-fehlgeschlagen" }; }
  const vorhanden = AUFTRAEGE.get(r.auftragId);
  if (vorhanden) return { ok: true, auftragId: r.auftragId, zustand: zustandVon(vorhanden).zustand };   // derselbe laufende Auftrag (Mehrfachklick)
  const a = { id: r.auftragId, art: e.art, ym: e.ym, besitz: e.besitz, angelegtMs: Date.now(), endeMs: null, zustand: null, code: null, ergebnis: null,
    ergebnisStatus: null, abschlussLaeuft: false };
  AUFTRAEGE.set(a.id, a);
  p.warten(a.id, e.besitz).then(async (bild) => {
    if (!bild) return ende(a, "fehlgeschlagen", C.unbekannt);
    if (bild.zustand === "abgebrochen") return ende(a, "abgebrochen", C.abgebrochen);
    if (bild.zustand !== "fertig") return ende(a, "fehlgeschlagen", POOL_FEHLER.has(bild.code) ? bild.code : C.rechenfehler);
    a.abschlussLaeuft = true;
    try {
      const x = await e.abschluss(bild.ergebnis);
      ende(a, x.zustand, x.code || null, x.status, x.daten);
    } catch {
      ende(a, "fehlgeschlagen", "pruefung-fehlgeschlagen");
    }
  }).catch(() => ende(a, "fehlgeschlagen", C.rechenfehler));
  return { ok: true, auftragId: a.id, zustand: "wartet" };
}

/** Zustand nach außen (Hülle ohne Kennungen anderer, ohne Personen). */
function zustandVon(a) {
  if (a.endeMs !== null) return { zustand: a.zustand, position: null, fortschritt: null };
  const bild = pool().auftrag(a.id, a.besitz);
  if (!bild) return { zustand: "laeuft", position: null, fortschritt: null };
  if (bild.zustand === "wartet") return { zustand: "wartet", position: bild.position, fortschritt: null };
  const f = bild.fortschritt;
  const phase = a.abschlussLaeuft || bild.zustand === "fertig" ? "pruefen" : f && /^[a-z_-]{1,40}$/.test(f.phase) ? f.phase : "gestartet";
  const anteil = f && f.gesamt > 0 ? Math.round((20 * f.erledigt) / f.gesamt) / 20 : 0;
  return { zustand: "laeuft", position: null, fortschritt: { phase, anteil } };
}

/**
 * GET /api/planer-auftrag/<id>: Stand des eigenen Auftrags. Fremd, unbekannt oder verworfen (Neustart): 404 `auftrag-unbekannt`.
 * @param {string} id @param {any} sitzung @returns {{ status: number, daten: any }}
 */
export function auftragAbrufen(id, sitzung) {
  aufraeumen();
  const a = typeof id === "string" && AUFTRAG_ID.test(id) ? AUFTRAEGE.get(id) : undefined;
  if (!a || !gehoert(a, sitzung)) return { status: 404, daten: { ok: false, code: C.unbekannt, fehler: C.unbekannt } };
  const z = zustandVon(a);
  const text = TEXT[z.zustand];
  return { status: 200, daten: { ok: true, auftragId: a.id, art: a.art, ym: a.ym, zustand: z.zustand, position: z.position, fortschritt: z.fortschritt,
    code: a.endeMs !== null ? a.code : null, ...(text ? { fehler: text } : {}),
    ergebnis: a.endeMs !== null ? a.ergebnis : null, ergebnisStatus: a.endeMs !== null ? a.ergebnisStatus : null } };
}

/**
 * POST /api/planer-auftrag/<id>/abbrechen: wartend entfernt, laufend Faden beendet (Platz frei). Schon beendet: 409 `auftrag-beendet`.
 * @param {string} id @param {any} sitzung @returns {{ status: number, daten: any }}
 */
export function auftragAbbrechen(id, sitzung) {
  const a = typeof id === "string" && AUFTRAG_ID.test(id) ? AUFTRAEGE.get(id) : undefined;
  if (!a || !gehoert(a, sitzung)) return { status: 404, daten: { ok: false, code: C.unbekannt, fehler: C.unbekannt } };
  if (a.endeMs !== null || a.abschlussLaeuft) return { status: 409, daten: { ok: false, code: C.beendet, fehler: C.beendet } };
  const r = pool().abbrechen(a.id, a.besitz);
  if (!r.ok) return { status: 409, daten: { ok: false, code: C.beendet, fehler: C.beendet } };
  ende(a, "abgebrochen", C.abgebrochen);
  return { status: 200, daten: { ok: true, auftragId: a.id, zustand: "abgebrochen" } };
}

/** Herunterfahren (und Prüfungen): alle Fäden beenden, Aufträge verwerfen. Danach entsteht beim nächsten Gebrauch ein neuer Pool. */
export async function planerAuftraegeSchliessen() {
  const p = POOL;
  POOL = null;
  AUFTRAEGE.clear();
  if (p) await p.schliessen();
}

/** Nur für Diagnose durch den Betreiber und Prüfungen — nie an Betriebe (Review-Hinweis d). */
export function planerPoolStatus() {
  return POOL ? POOL.status() : null;
}
