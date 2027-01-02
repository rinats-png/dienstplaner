/* ==========================================================================
   INTELLIGENCE — NACHTLAUF-SPEICHER (F4/F11/F12, frei von Gateway-Abhängigkeiten)

   Persistenter, mandantengetrennter Speicher und strenger Lesehelfer für
   Hauptbuch (`ki:nacht:hb:*`) und Ergebnisse (`ki:nacht:erg:*`) des
   nächtlichen Batch-Laufs. Kein Import von `ablage.mjs` oder `gateway/*`,
   keine Umgebung, kein Netz, keine Zeitgeber.
   ========================================================================== */
import { createHash } from "node:crypto";
import { leckPruefen } from "../leckpruefung.mjs";

export const NACHTLAUF_FUNKTIONEN = Object.freeze(["F4", "F11", "F12"]);
export const NACHTLAUF_SPEICHER_PRAEFIX = "ki:nacht:";
export const NACHTLAUF_SPEICHER_MAX_TTL_MS = 30 * 86_400_000;
const NACHTLAUF_SPEICHER_VERSION = 1;
const NACHTLAUF_ANTWORT_BYTES_MAX = 64 * 1024;
const NACHTLAUF_STATUS = new Set(["fertig", "offen", "aufgegeben"]);
const HB_FELDER = ["v", "einheit", "betriebKey", "tag", "funktion", "status", "versuche", "aktualisiert", "ablauf"];
const ERG_FELDER = ["v", "einheit", "betriebKey", "tag", "funktion", "antwort", "kennzeichnung", "gespeichert", "ablauf"];
const TAG = /^\d{4}-\d{2}-\d{2}$/;
const ANBIETER_SCHLUESSEL_MUSTER = /(?:AIza[0-9A-Za-z_-]{20,}|(?<![A-Za-z0-9])sk-[0-9A-Za-z_-]{16,}|gh[pousr]_[0-9A-Za-z]{20,}|github_pat_[0-9A-Za-z_]{20,}|(?:AKIA|ASIA)[0-9A-Z]{16}|-----[Bb][Ee][Gg][Ii][Nn] [A-Za-z0-9 ]{0,40}[Pp][Rr][Ii][Vv][Aa][Tt][Ee] [Kk][Ee][Yy]-----|[Bb][Ee][Aa][Rr][Ee][Rr]\s+[A-Za-z0-9._~+/=-]{12,})/;
export const EINHEIT_MUSTER = /^n(\d{4}-\d{2}-\d{2})-(F4|F11|F12)-([0-9a-f]{12})$/;
const hash = (w) => createHash("sha256").update(JSON.stringify(w)).digest("hex");

/** Mandantengetrennter Hash-Schlüssel eines Betriebs (ohne Klartext-Raum oder Betriebs-ID).
 * @param {string} bestand
 * @param {string | number} [betrieb]
 */
export const nachtlaufBetriebKey = (bestand, betrieb = "") => hash([bestand, String(betrieb ?? "")]).slice(0, 12);

const istObj = (w) => !!w && typeof w === "object" && !Array.isArray(w) && Object.getPrototypeOf(w) === Object.prototype;
const nurFelder = (o, erlaubt) => istObj(o) && Object.keys(o).every((k) => erlaubt.includes(k));

export function kalenderTagGueltig(tag) {
  if (typeof tag !== "string" || !TAG.test(tag)) return false;
  const [j, m, t] = tag.split("-").map(Number);
  const d = new Date(Date.UTC(j, m - 1, t));
  return d.getUTCFullYear() === j && d.getUTCMonth() === m - 1 && d.getUTCDate() === t;
}

export function einheitPruefen(einheit) {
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

function antwortLeckfrei(antwort, sperrliste) {
  if (!sperrliste) return false;
  try {
    const teile = zeichenketten(antwort);
    if (teile.some((t) => ANBIETER_SCHLUESSEL_MUSTER.test(t))) return false;
    const leck = leckPruefen(teile, sperrliste);
    return !!leck && leck.ok === true;
  } catch {
    return false;
  }
}

function ergebnisAusgabe(roh) {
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

/**
 * Strenger, mandantengetrennter Nur-Lese-Zugriff auf `ki:nacht:erg:*` mit
 * Tiefenprüfung (Schema, Ablauf, Kennzeichnung, Leck-/Schlüsselprüfung).
 * Unterscheidet Speicherfehler (`grund: "speicher"`) ehrlich von fehlenden
 * Einträgen (`ergebnis: null` bzw. `grund: "nicht-gefunden"` bei expliziter Einheit).
 *
 * @param {{
 *   store: { get: Function, list: Function },
 *   bestand: string,
 *   betrieb?: string | number,
 *   funktion?: string,
 *   tag?: string,
 *   einheit?: string,
 *   sperrliste: any,
 *   jetzt?: () => number,
 * }} o
 */
export async function nachtlaufErgebnisLesen(o) {
  if (!o || !o.store || typeof o.store.get !== "function" || typeof o.store.list !== "function") {
    return Object.freeze({ ok: false, grund: "speicher" });
  }
  if (typeof o.bestand !== "string" || !o.bestand || !o.sperrliste) {
    return Object.freeze({ ok: false, grund: "eingabe" });
  }
  const funktion = o.funktion === undefined ? "F12" : o.funktion;
  if (typeof funktion !== "string" || !NACHTLAUF_FUNKTIONEN.includes(funktion)) {
    return Object.freeze({ ok: false, grund: "eingabe" });
  }
  if (o.tag !== undefined && !kalenderTagGueltig(o.tag)) {
    return Object.freeze({ ok: false, grund: "datum-ungueltig" });
  }
  const jetzt = typeof o.jetzt === "function" ? o.jetzt : () => Date.now();
  const t = jetzt();
  if (typeof t !== "number" || !Number.isFinite(t)) {
    return Object.freeze({ ok: false, grund: "speicher" });
  }
  const key = nachtlaufBetriebKey(o.bestand, o.betrieb);

  if (o.einheit !== undefined) {
    let p;
    try { p = einheitPruefen(o.einheit); } catch { return Object.freeze({ ok: false, grund: "eingabe" }); }
    if (p.funktion !== funktion || (o.tag !== undefined && p.tag !== o.tag)) {
      return Object.freeze({ ok: false, grund: "eingabe" });
    }
    if (p.betriebKey !== key) return Object.freeze({ ok: false, grund: "nicht-gefunden" });
    let roh;
    try { roh = await o.store.get(ergSchluessel(key, o.einheit), { type: "json" }); } catch {
      return Object.freeze({ ok: false, grund: "speicher" });
    }
    if (!ergEintragGueltig(roh, o.einheit, p) || roh.ablauf <= t || !antwortLeckfrei(roh.antwort, o.sperrliste)) {
      return Object.freeze({ ok: false, grund: "nicht-gefunden" });
    }
    return Object.freeze({ ok: true, ergebnis: ergebnisAusgabe(roh) });
  }

  if (o.tag !== undefined) {
    const einheit = `n${o.tag}-${funktion}-${key}`;
    const p = { tag: o.tag, funktion, betriebKey: key };
    let roh;
    try { roh = await o.store.get(ergSchluessel(key, einheit), { type: "json" }); } catch {
      return Object.freeze({ ok: false, grund: "speicher" });
    }
    if (!ergEintragGueltig(roh, einheit, p) || roh.ablauf <= t || !antwortLeckfrei(roh.antwort, o.sperrliste)) {
      return Object.freeze({ ok: true, ergebnis: null });
    }
    return Object.freeze({ ok: true, ergebnis: ergebnisAusgabe(roh) });
  }

  const prefix = `${NACHTLAUF_SPEICHER_PRAEFIX}erg:${key}:`;
  let liste;
  try { liste = await o.store.list({ prefix }); } catch {
    return Object.freeze({ ok: false, grund: "speicher" });
  }
  const treffer = [];
  for (const b of (liste && liste.blobs) || []) {
    const k = b && typeof b.key === "string" ? b.key : "";
    if (!k.startsWith(prefix)) continue;
    const einheit = k.slice(prefix.length);
    let p;
    try { p = einheitPruefen(einheit); } catch { continue; }
    if (p.betriebKey !== key || p.funktion !== funktion) continue;
    let roh;
    try { roh = await o.store.get(k, { type: "json" }); } catch {
      return Object.freeze({ ok: false, grund: "speicher" });
    }
    if (!ergEintragGueltig(roh, einheit, p) || roh.ablauf <= t || !antwortLeckfrei(roh.antwort, o.sperrliste)) continue;
    treffer.push(ergebnisAusgabe(roh));
  }
  if (!treffer.length) return Object.freeze({ ok: true, ergebnis: null });
  treffer.sort((a, b) => (a.tag < b.tag ? 1 : a.tag > b.tag ? -1 : b.gespeichert - a.gespeichert));
  return Object.freeze({ ok: true, ergebnis: treffer[0] });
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
      if (!antwortLeckfrei(antwort, sperrliste)) throw new Error("Nachtlauf-Ablage: Leck-Prüfung nicht bestanden.");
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
    return ergebnisAusgabe(roh);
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
      aus.push(ergebnisAusgabe(roh));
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
    for (const [praefix, pruefer] of /** @type {Array<[string, (roh: any, einheit: string, p: any) => boolean]>} */ ([
      [`${NACHTLAUF_SPEICHER_PRAEFIX}hb:`, hbEintragGueltig],
      [`${NACHTLAUF_SPEICHER_PRAEFIX}erg:`, ergEintragGueltig],
    ])) {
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
