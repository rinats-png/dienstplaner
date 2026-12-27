/* ==========================================================================
   INTELLIGENCE — NÄCHTLICHER BATCH-LAUF F4/F11/F12 (WP-I29 Teil 2, dunkel, nicht verdrahtet)

   Verbindet die Bausteine zu EINEM Lauf über alle Betriebe, den später ein Zeitgeber des Servers aufrufen kann:
     leitstandStapel (Rollensicht → Einträge, nur Ereignisse) → erzeugeBatchLauf (Gateway, Kontingent, Idempotenz) → Ablage der Ergebnisse.
   Nichts davon ist verdrahtet (kein Zeitgeber, keine Route, kein process.env); der Aufrufer übergibt Batch, Betriebsliste, Hauptbuch und Ablage.

   EINHEIT: (Tag, Funktion, Betrieb). Jede Einheit ist ein eigener Batch-Auftrag mit stabilem Idempotenzschlüssel
   `n<Tag>-<Funktion>-<Betrieb-Hash>-<Versuch>`; ein zweiter Lauf am selben Tag führt nur nach, was nicht fertig ist (Wiederaufnahme),
   und nie etwas doppelt aus. Das HAUPTBUCH (hauptbuch.lesen/schreiben, vom Aufrufer, dauerhaft) hält je Einheit nur
   { status: "fertig" | "offen" | "aufgegeben", versuche: Zahl } — kein Inhalt, keine Person.

   REGELN (jede durch einen Test belegt)
   N1  Ohne Schalter (gatewayAn) tut der Lauf nichts und liest keine Betriebe.
   N2  Je Betrieb und Funktion entscheidet die Steuerung des Betriebs (Hauptschalter, Funktionsschalter, Pause, Mitbestimmungsfrage,
       Systemsperre; intelligenceEntscheidung) — unlesbar, pausiert oder aus: die Einheit entfällt, kein Aufruf.
   N3  Die Sicht ist die Rollensicht des Betriebs (vom Aufrufer); der Lauf liest keinen Bestand selbst. Kein Ereignis → keine Einheit.
   N4  Wiederaufnahme: "fertig" wird nie wiederholt; "offen" läuft mit neuem Versuchsschlüssel weiter, höchstens `versucheMax` je Tag,
       danach "aufgegeben" (kein Endloskostenlauf).
   N5  Ein Betrieb stört den anderen nicht: Fehler und Abbrüche bleiben bei ihrer Einheit; ein Abbruch durch Kontingent des Betriebs
       beendet nur dessen Einheiten, ein erschöpftes Plattformbudget (KI_LIMIT/KI_AUS) beendet den ganzen Lauf.
   N6  Ergebnisse gehen nur über `ablage.speichern(einheit, daten)`; scheitert das, bleibt die Einheit "offen" (kein Verlust, kein "fertig" ohne Ablage).
   N7  Bericht und Hauptbuch ohne personenbezogene Inhalte: Zähler, Codes, Betrieb als 12-stelliger Hash.
   N8  Der Lauf handelt in der Rolle `leitung` des Betriebs mit der festen Kennung "nachtlauf". Vor JEDER Einheit wird die Steuerung des
       Betriebs frisch gelesen (`neuLesen`, wenn übergeben) und neu entschieden, damit eine Pause oder ein Ausschalten mitten im Lauf wirkt;
       ein nicht lesbarer Stand heißt: Einheit entfällt.
   ========================================================================== */
import { createHash } from "node:crypto";
import { gatewayAn, SCHALTER_AUS } from "../gateway/schalter.mjs";
import { leitstandStapel } from "./leitstand-fakten.mjs";
import { intelligenceEntscheidung } from "../../ki-steuerung.mjs";
import { leckPruefen } from "../leckpruefung.mjs";
import { erzeugeBatchLauf } from "./batch-lauf.mjs";
import { erzeugeGeminiFunktionsDispatcher } from "../transport/gemini-dispatcher.mjs";

export const NACHTLAUF_FUNKTIONEN = Object.freeze(["F4", "F11", "F12"]);
export const NACHTLAUF_GRENZEN = Object.freeze({ versucheMax: 3, betriebeMax: 500 });
export const NACHTLAUF_KENNUNG = "nachtlauf";
export const NACHTLAUF_SPEICHER_PRAEFIX = "ki:nacht:";
export const NACHTLAUF_SPEICHER_MAX_TTL_MS = 30 * 86_400_000;
const NACHTLAUF_SPEICHER_VERSION = 1;
const NACHTLAUF_ANTWORT_BYTES_MAX = 64 * 1024;
const NACHTLAUF_STATUS = new Set(["fertig", "offen", "aufgegeben"]);
const HB_FELDER = ["v", "einheit", "betriebKey", "tag", "funktion", "status", "versuche", "aktualisiert", "ablauf"];
const ERG_FELDER = ["v", "einheit", "betriebKey", "tag", "funktion", "antwort", "kennzeichnung", "gespeichert", "ablauf"];
const TAG = /^\d{4}-\d{2}-\d{2}$/;
export const EINHEIT_MUSTER = /^n(\d{4}-\d{2}-\d{2})-(F4|F11|F12)-([0-9a-f]{12})$/;
const hash = (w) => createHash("sha256").update(JSON.stringify(w)).digest("hex");

/** Mandantengetrennter Hash-Schlüssel eines Betriebs (ohne Klartext-Raum oder Betriebs-ID). */
export const nachtlaufBetriebKey = (bestand, betrieb = "") => hash([bestand, String(betrieb ?? "")]).slice(0, 12);

const istObj = (w) => !!w && typeof w === "object" && !Array.isArray(w) && Object.getPrototypeOf(w) === Object.prototype;
const nurFelder = (o, erlaubt) => istObj(o) && Object.keys(o).every((k) => erlaubt.includes(k));
function kalenderTagGueltig(tag) {
  if (typeof tag !== "string" || !TAG.test(tag)) return false;
  const [j, m, t] = tag.split("-").map(Number);
  const d = new Date(Date.UTC(j, m - 1, t));
  return d.getUTCFullYear() === j && d.getUTCMonth() === m - 1 && d.getUTCDate() === t;
}
function einheitPruefen(einheit) {
  const m = typeof einheit === "string" ? EINHEIT_MUSTER.exec(einheit) : null;
  if (!m || !kalenderTagGueltig(m[1])) throw new Error("Nachtlauf: ungültige Einheit.");
  return { tag: m[1], funktion: m[2], betriebKey: m[3] };
}
function zeichenketten(w, aus = [], tiefe = 0) {
  if (tiefe > 8) throw new Error("Nachtlauf: Antwort zu tief.");
  if (typeof w === "string") aus.push(w);
  else if (Array.isArray(w)) for (const x of w) zeichenketten(x, aus, tiefe + 1);
  else if (w && typeof w === "object") for (const k of Object.keys(w)) { aus.push(k); zeichenketten(w[k], aus, tiefe + 1); }
  return aus;
}
function antwortBereinigen(antwort) {
  if (!istObj(antwort)) throw new Error("Nachtlauf: ungültige Antwort.");
  const keys = Object.keys(antwort);
  if (!keys.length || !keys.every((k) => k === "text" || k === "bausteine")) throw new Error("Nachtlauf: unzulässige Antwortfelder.");
  zeichenketten(antwort);
  const json = JSON.stringify(antwort);
  if (typeof json !== "string" || Buffer.byteLength(json, "utf8") > NACHTLAUF_ANTWORT_BYTES_MAX) throw new Error("Nachtlauf: Antwort zu groß.");
  return JSON.parse(json);
}
function kennzeichnungPruefen(k) {
  if (!istObj(k) || k.kiGestuetzt !== true || k.entwurf !== true || k.veroeffentlicht !== false) {
    throw new Error("Nachtlauf: ungültige Kennzeichnung.");
  }
  return { kiGestuetzt: true, entwurf: true, veroeffentlicht: false, geprueft: k.geprueft === true };
}
const hbSchluessel = (betriebKey, einheit) => `${NACHTLAUF_SPEICHER_PRAEFIX}hb:${betriebKey}:${einheit}`;
const ergSchluessel = (betriebKey, einheit) => `${NACHTLAUF_SPEICHER_PRAEFIX}erg:${betriebKey}:${einheit}`;

function hbEintragGueltig(roh, einheit, p) {
  return nurFelder(roh, HB_FELDER)
    && roh.v === NACHTLAUF_SPEICHER_VERSION
    && roh.einheit === einheit
    && roh.betriebKey === p.betriebKey
    && roh.tag === p.tag
    && roh.funktion === p.funktion
    && NACHTLAUF_STATUS.has(roh.status)
    && Number.isInteger(roh.versuche) && roh.versuche >= 0 && roh.versuche <= 10
    && typeof roh.aktualisiert === "number" && Number.isFinite(roh.aktualisiert)
    && typeof roh.ablauf === "number" && Number.isFinite(roh.ablauf);
}
function ergEintragGueltig(roh, einheit, p) {
  if (!nurFelder(roh, ERG_FELDER)) return false;
  if (roh.v !== NACHTLAUF_SPEICHER_VERSION || roh.einheit !== einheit || roh.betriebKey !== p.betriebKey) return false;
  if (roh.tag !== p.tag || roh.funktion !== p.funktion) return false;
  if (typeof roh.gespeichert !== "number" || !Number.isFinite(roh.gespeichert)) return false;
  if (typeof roh.ablauf !== "number" || !Number.isFinite(roh.ablauf)) return false;
  try { antwortBereinigen(roh.antwort); kennzeichnungPruefen(roh.kennzeichnung); return true; } catch { return false; }
}

/**
 * Persistenter, mandantengetrennter Speicher für Hauptbuch und Ergebnisse des Nachtlaufs.
 * Nutzt ausschließlich das injizierte Ablage-Interface (`store` wie `getStore("centric-ki-lauf")`);
 * kein Import von `ablage.mjs`, keine Umgebung, kein Netz.
 *
 * @param {{
 *   store: { get: Function, setJSON: Function, delete: Function, list: Function },
 *   jetzt?: () => number,
 *   ttlMs?: number,
 *   sperrlisteFuer: (einheit: string) => any | Promise<any>,
 * }} o
 */
export function erzeugeNachtlaufSpeicher(o) {
  const store = o && o.store;
  for (const m of ["get", "setJSON", "delete", "list"]) {
    if (!store || typeof store[m] !== "function") throw new Error(`Nachtlauf-Speicher: store.${m} fehlt.`);
  }
  if (o.jetzt !== undefined && typeof o.jetzt !== "function") throw new Error("Nachtlauf-Speicher: ungültiger Zeitgeber.");
  if (o.ttlMs !== undefined && (!Number.isInteger(o.ttlMs) || o.ttlMs < 1 || o.ttlMs > NACHTLAUF_SPEICHER_MAX_TTL_MS)) {
    throw new Error("Nachtlauf-Speicher: ungültige Aufbewahrungsfrist.");
  }
  if (typeof o.sperrlisteFuer !== "function") {
    throw new Error("Nachtlauf-Speicher: Sperrliste fehlt.");
  }
  const jetzt = o.jetzt || (() => Date.now());
  const ttlMs = o.ttlMs ?? NACHTLAUF_SPEICHER_MAX_TTL_MS;
  const sperrlisteFuer = o.sperrlisteFuer;
  const zeitJetzt = () => {
    const t = jetzt();
    if (typeof t !== "number" || !Number.isFinite(t)) throw new Error("Nachtlauf-Speicher: Zeitgeber unbrauchbar.");
    return t;
  };

  const hauptbuch = Object.freeze({
    async lesen(einheit) {
      const p = einheitPruefen(einheit);
      const roh = await store.get(hbSchluessel(p.betriebKey, einheit), { type: "json" });
      if (roh === null || roh === undefined) return null;
      /* Beschädigtes Hauptbuch wirft (fail closed): der Lauf wiederholt nichts blind. */
      if (!hbEintragGueltig(roh, einheit, p)) throw new Error("Nachtlauf-Hauptbuch beschädigt.");
      if (roh.ablauf <= zeitJetzt()) return null;
      return { status: roh.status, versuche: roh.versuche };
    },
    async schreiben(einheit, eintrag) {
      const p = einheitPruefen(einheit);
      if (!nurFelder(eintrag, ["status", "versuche"]) || !NACHTLAUF_STATUS.has(eintrag.status)
        || !Number.isInteger(eintrag.versuche) || eintrag.versuche < 0 || eintrag.versuche > 10) {
        throw new Error("Nachtlauf-Hauptbuch: ungültiger Eintrag.");
      }
      const t = zeitJetzt();
      await store.setJSON(hbSchluessel(p.betriebKey, einheit), {
        v: NACHTLAUF_SPEICHER_VERSION,
        einheit,
        betriebKey: p.betriebKey,
        tag: p.tag,
        funktion: p.funktion,
        status: eintrag.status,
        versuche: eintrag.versuche,
        aktualisiert: t,
        ablauf: t + ttlMs,
      });
    },
  });

  const ablage = Object.freeze({
    async speichern(einheit, daten) {
      const p = einheitPruefen(einheit);
      if (!nurFelder(daten, ["funktion", "antwort", "kennzeichnung"]) || daten.funktion !== p.funktion) {
        throw new Error("Nachtlauf-Ablage: ungültige Daten.");
      }
      const antwort = antwortBereinigen(daten.antwort);
      const kennzeichnung = kennzeichnungPruefen(daten.kennzeichnung);
      const sperrliste = await sperrlisteFuer(einheit);
      if (!sperrliste) throw new Error("Nachtlauf-Ablage: Sperrliste fehlt.");
      const leck = leckPruefen(zeichenketten(antwort), sperrliste);
      if (!leck || leck.ok !== true) throw new Error("Nachtlauf-Ablage: Leck-Prüfung nicht bestanden.");
      const t = zeitJetzt();
      await store.setJSON(ergSchluessel(p.betriebKey, einheit), {
        v: NACHTLAUF_SPEICHER_VERSION,
        einheit,
        betriebKey: p.betriebKey,
        tag: p.tag,
        funktion: p.funktion,
        antwort,
        kennzeichnung,
        gespeichert: t,
        ablauf: t + ttlMs,
      });
    },
  });

  /** Mandantengetrenntes Lesen eines einzelnen Ergebnisses (fremder Betrieb → null). */
  async function lesen({ bestand, betrieb = "", einheit }) {
    if (typeof bestand !== "string" || !bestand) return null;
    let p;
    try { p = einheitPruefen(einheit); } catch { return null; }
    const erwartetKey = nachtlaufBetriebKey(bestand, betrieb);
    if (p.betriebKey !== erwartetKey) return null;
    let roh;
    try { roh = await store.get(ergSchluessel(erwartetKey, einheit), { type: "json" }); } catch { return null; }
    if (!ergEintragGueltig(roh, einheit, p) || roh.ablauf <= zeitJetzt()) return null;
    return Object.freeze({
      einheit: roh.einheit,
      tag: roh.tag,
      funktion: roh.funktion,
      antwort: roh.antwort,
      kennzeichnung: Object.freeze({ ...roh.kennzeichnung }),
      gespeichert: roh.gespeichert,
      ablauf: roh.ablauf,
    });
  }

  /** Mandantengetrennte Liste aller gültigen Ergebnisse genau eines Betriebs. */
  async function listen({ bestand, betrieb = "" }) {
    if (typeof bestand !== "string" || !bestand) return Object.freeze([]);
    const key = nachtlaufBetriebKey(bestand, betrieb);
    const prefix = `${NACHTLAUF_SPEICHER_PRAEFIX}erg:${key}:`;
    let liste;
    try { liste = await store.list({ prefix }); } catch { return Object.freeze([]); }
    const t = zeitJetzt();
    const aus = [];
    for (const b of (liste && liste.blobs) || []) {
      const k = b && typeof b.key === "string" ? b.key : "";
      if (!k.startsWith(prefix)) continue;
      const einheit = k.slice(prefix.length);
      let p;
      try { p = einheitPruefen(einheit); } catch { continue; }
      if (p.betriebKey !== key) continue;
      let roh;
      try { roh = await store.get(k, { type: "json" }); } catch { continue; }
      if (!ergEintragGueltig(roh, einheit, p) || roh.ablauf <= t) continue;
      aus.push(Object.freeze({
        einheit: roh.einheit,
        tag: roh.tag,
        funktion: roh.funktion,
        antwort: roh.antwort,
        kennzeichnung: Object.freeze({ ...roh.kennzeichnung }),
        gespeichert: roh.gespeichert,
        ablauf: roh.ablauf,
      }));
    }
    return Object.freeze(aus);
  }

  /** Löscht alle Hauptbuch- und Ergebniseinträge genau eines Betriebs (Art. 17). */
  async function betriebLoeschen({ bestand, betrieb = "" }) {
    const fehler = [];
    let geloescht = 0;
    if (typeof bestand !== "string" || !bestand) {
      return Object.freeze({ geloescht, fehler: Object.freeze([{ schluessel: "bestand", grund: "ungültig" }]) });
    }
    const key = nachtlaufBetriebKey(bestand, betrieb);
    for (const prefix of [`${NACHTLAUF_SPEICHER_PRAEFIX}hb:${key}:`, `${NACHTLAUF_SPEICHER_PRAEFIX}erg:${key}:`]) {
      let liste;
      try { liste = await store.list({ prefix }); } catch { fehler.push({ schluessel: prefix + "*", grund: "list" }); continue; }
      for (const b of (liste && liste.blobs) || []) {
        try { await store.delete(b.key); geloescht++; } catch { fehler.push({ schluessel: b.key, grund: "delete" }); }
      }
    }
    return Object.freeze({ geloescht, fehler: Object.freeze(fehler) });
  }

  /** Löschlauf: entfernt nur erfolgreich gelesene, abgelaufene oder beschädigte Einträge; Lesefehler löschen nie. */
  async function aufraeumen() {
    const bericht = { geprueft: 0, faellig: 0, geloescht: 0, fehler: 0 };
    const t = zeitJetzt();
    for (const [praefix, pruefer] of [
      [`${NACHTLAUF_SPEICHER_PRAEFIX}hb:`, hbEintragGueltig],
      [`${NACHTLAUF_SPEICHER_PRAEFIX}erg:`, ergEintragGueltig],
    ]) {
      let liste;
      try { liste = await store.list({ prefix: praefix }); } catch { bericht.fehler++; continue; }
      for (const b of (liste && liste.blobs) || []) {
        bericht.geprueft++;
        let roh;
        try { roh = await store.get(b.key, { type: "json" }); } catch { bericht.fehler++; continue; }
        if (roh === null || roh === undefined) continue;
        const rest = typeof b.key === "string" && b.key.startsWith(praefix) ? b.key.slice(praefix.length) : "";
        const trenner = rest.indexOf(":");
        const keyTeil = trenner > 0 ? rest.slice(0, trenner) : "";
        const einheit = trenner > 0 ? rest.slice(trenner + 1) : "";
        let gueltig = false;
        try {
          const p = einheitPruefen(einheit);
          gueltig = p.betriebKey === keyTeil && pruefer(roh, einheit, p) && roh.ablauf > t;
        } catch { gueltig = false; }
        if (gueltig) continue;
        bericht.faellig++;
        try { await store.delete(b.key); bericht.geloescht++; } catch { bericht.fehler++; }
      }
    }
    return Object.freeze(bericht);
  }

  return Object.freeze({ hauptbuch, ablage, lesen, listen, betriebLoeschen, aufraeumen });
}

/**
 * @param {{
 *   batch?: ReturnType<typeof import("./batch-lauf.mjs").erzeugeBatchLauf>,
 *   dispatcher?: { status: () => any, ausfuehren: Function },
 *   dispatcherDeps?: any,
 *   limits?: { konfig: () => any, stand: (betrieb: string) => any, gesamtStand: () => any },
 *   funktionenFreigegeben?: Iterable<string>,
 *   kostenMaxJeStufe?: (stufe: number) => number,
 *   sitzungGueltig?: (sitzung: any) => boolean | Promise<boolean>,
 *   hauptbuch?: { lesen: (einheit: string) => any, schreiben: (einheit: string, eintrag: { status: string, versuche: number }) => any },
 *   ablage?: { speichern: (einheit: string, daten: any) => any },
 *   store?: { get: Function, setJSON: Function, delete: Function, list: Function },
 *   jetzt?: () => number,
 *   ttlMs?: number,
 *   sperrlisteFuer?: (einheit: string) => any | Promise<any>,
 *   schalter?: { prozess: () => unknown, laufzeit: () => unknown },
 *   prozessSchalter?: unknown,           // Wert für intelligenceEntscheidung ("an")
 *   neuLesen?: (b: any) => any | Promise<any>,   // frischer Betrieb (Mandant mit einstellungen) vor jeder Einheit
 *   mitEinheitKontext?: (sitzung: any, mandant: any, arbeit: () => Promise<any>) => Promise<any>,
 *   funktionen?: readonly string[],
 *   versucheMax?: number,
 * }} o
 */
export function erzeugeBatchNachtlauf(o) {
  const funktionen = (o && o.funktionen ? o.funktionen : NACHTLAUF_FUNKTIONEN).filter((f) => NACHTLAUF_FUNKTIONEN.includes(f));
  let batch = o && o.batch;
  if (!batch && o && (o.dispatcher || o.dispatcherDeps)) {
    const dispatcher = o.dispatcher || erzeugeGeminiFunktionsDispatcher(o.dispatcherDeps);
    batch = erzeugeBatchLauf({
      dispatcher,
      limits: o.limits,
      schalter: o.schalter,
      funktionenFreigegeben: o.funktionenFreigegeben || funktionen,
      kostenMaxJeStufe: o.kostenMaxJeStufe,
      sitzungGueltig: o.sitzungGueltig,
      jetzt: o.jetzt,
    });
  }
  if (!batch || typeof batch.starten !== "function" || typeof batch.warten !== "function") throw new Error("Nachtlauf ohne Batch.");
  let hauptbuch = o.hauptbuch;
  let ablage = o.ablage;
  if (o.store !== undefined) {
    if (hauptbuch !== undefined || ablage !== undefined) throw new Error("Nachtlauf: entweder store oder hauptbuch/ablage übergeben.");
    const speicher = erzeugeNachtlaufSpeicher({ store: o.store, jetzt: o.jetzt, ttlMs: o.ttlMs, sperrlisteFuer: o.sperrlisteFuer });
    hauptbuch = speicher.hauptbuch;
    ablage = speicher.ablage;
  }
  if (!hauptbuch || typeof hauptbuch.lesen !== "function" || typeof hauptbuch.schreiben !== "function") throw new Error("Nachtlauf ohne Hauptbuch.");
  if (!ablage || typeof ablage.speichern !== "function") throw new Error("Nachtlauf ohne Ablage.");
  const schalter = o.schalter || SCHALTER_AUS;
  const versucheMax = Number.isInteger(o.versucheMax) && o.versucheMax >= 1 && o.versucheMax <= 10 ? o.versucheMax : NACHTLAUF_GRENZEN.versucheMax;

  /**
   * @param {{ heute: string, betriebe: () => Iterable<{ bestand: string, betrieb: string | number, mandant: any, sicht: any }> | Promise<Iterable<any>> }} a
   */
  async function laufen(a) {
    const bericht = { eingeplant: 0, uebersprungen: 0, fertig: 0, offen: 0, aufgegeben: 0, entfallen: 0, abbruch: /** @type {string | null} */ (null) };
    if (!gatewayAn(schalter)) return Object.freeze({ ...bericht, abbruch: "KI_AUS" });
    if (!a || !kalenderTagGueltig(a.heute) || typeof a.betriebe !== "function") return Object.freeze({ ...bericht, abbruch: "KI_EINGABE" });
    let liste;
    try { liste = [...(await a.betriebe())]; } catch { return Object.freeze({ ...bericht, abbruch: "KI_INTERN" }); }
    if (liste.length > NACHTLAUF_GRENZEN.betriebeMax) liste = liste.slice(0, NACHTLAUF_GRENZEN.betriebeMax);

    for (const b of liste) {
      if (!b || typeof b.bestand !== "string" || !b.bestand || !b.mandant || typeof b.mandant !== "object") { bericht.entfallen += 1; continue; }
      const betriebKey = nachtlaufBetriebKey(b.bestand, b.betrieb);
      const sitzung = Object.freeze({ rolle: "leitung", person: NACHTLAUF_KENNUNG, bestand: b.bestand, betrieb: b.betrieb });
      const erlaubt = (f) => intelligenceEntscheidung(b.mandant, f, "leitung", { prozess: o.prozessSchalter }).erlaubt === true;
      const frei = funktionen.filter(erlaubt);
      bericht.entfallen += funktionen.length - frei.length;
      let stapel = [];
      try { stapel = frei.length ? leitstandStapel(b.sicht, a.heute, frei) : []; } catch { stapel = []; bericht.entfallen += frei.length; }
      bericht.entfallen += frei.length - stapel.length;

      for (const eintrag of stapel) {
        const einheit = `n${a.heute}-${eintrag.funktion}-${betriebKey}`;
        let frisch = b.mandant;
        if (typeof o.neuLesen === "function") { try { frisch = await o.neuLesen(b); } catch { frisch = null; } }
        if (!frisch || intelligenceEntscheidung(frisch, eintrag.funktion, "leitung", { prozess: o.prozessSchalter }).erlaubt !== true) { bericht.entfallen += 1; continue; }
        let stand;
        try { stand = await hauptbuch.lesen(einheit); } catch { bericht.offen += 1; continue; }     // Hauptbuch unlesbar: nichts blind wiederholen
        const alt = stand && typeof stand === "object" ? stand : { status: "offen", versuche: 0 };
        if (alt.status === "fertig" || alt.status === "aufgegeben") { bericht.uebersprungen += 1; continue; }
        const versuche = Number.isInteger(alt.versuche) && alt.versuche >= 0 ? alt.versuche : versucheMax;
        if (versuche >= versucheMax) { await schreibenSicher(einheit, "aufgegeben", versuche); bericht.aufgegeben += 1; continue; }
        bericht.eingeplant += 1;
        /* Der Versuch wird VOR dem Start gebucht: stürzt der Prozess mitten im Lauf ab, zählt er trotzdem (keine Endlosschleife). */
        if (!(await schreibenSicher(einheit, "offen", versuche + 1))) { bericht.offen += 1; continue; }
        const ausgang = await einheitAusfuehren(sitzung, frisch, b, eintrag, `${einheit}-${versuche + 1}`, einheit);
        if (ausgang.status === "fertig") { await schreibenSicher(einheit, "fertig", versuche + 1); bericht.fertig += 1; }
        else { bericht.offen += 1; }
        if (ausgang.ende) { bericht.abbruch = ausgang.ende; return Object.freeze(bericht); }
        if (ausgang.betriebAbbruch) break;
      }
    }
    return Object.freeze(bericht);
  }

  async function schreibenSicher(einheit, status, versuche) {
    try { await hauptbuch.schreiben(einheit, { status, versuche }); return true; } catch { return false; }
  }

  async function einheitAusfuehren(sitzung, frisch, b, eintrag, schluessel, einheit) {
    const ausfuehren = async () => {
      const start = await batch.starten(sitzung, { schluessel, eintraege: [eintrag], maxCredits: 5, fristMs: 60_000, parallel: 1 });
      if (start.status === "kontingent_zu_knapp") return { status: "offen", ende: null, betriebAbbruch: true };
      const ende = await batch.warten(sitzung, start.id);
      const erg = batch.ergebnis(sitzung, start.id);
      const e0 = erg.eintraege[0];
      const grundEnde = ende.grund === "KI_LIMIT" || ende.grund === "KI_AUS" || ende.grund === "KI_PAUSIERT" ? ende.grund : null;
      const betriebAbbruch = ende.status === "kontingent_erreicht";
      let status = "offen";
      if (ende.status === "fertig" && e0 && e0.status === "fertig") {
        try { await ablage.speichern(einheit, { funktion: eintrag.funktion, antwort: e0.antwort, kennzeichnung: e0.kennzeichnung }); status = "fertig"; } catch { status = "offen"; }
      }
      try { batch.verwerfen(sitzung, start.id); } catch { /* schon weg */ }
      return { status, ende: grundEnde, betriebAbbruch };
    };
    try {
      return typeof o.mitEinheitKontext === "function"
        ? await o.mitEinheitKontext(sitzung, frisch, ausfuehren)
        : await ausfuehren();
    } catch (e) {
      const c = e && typeof e.code === "string" ? e.code : "KI_INTERN";
      return { status: "offen", ende: c === "KI_AUS" || c === "KI_LIMIT" || c === "KI_PAUSIERT" ? c : null, betriebAbbruch: c === "KI_KONTINGENT" };
    }
  }

  return Object.freeze({ laufen });
}
