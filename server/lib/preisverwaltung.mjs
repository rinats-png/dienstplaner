/* ==========================================================================
   PREISVERWALTUNG — Versionierung, Overrides, Snapshots, Audit (§ 24–§ 27)

   Speicherung ausschließlich in der Betreiberablage (nie unter `kern:<raum>`):
     - `preisverwaltung:versionen`
     - `preisverwaltung:aktiv`
     - `preisverwaltung:snapshot:public`
     - `preisverwaltung:snapshot:fallback`
     - `preisverwaltung:vertraege:<raum>:<mandantId>`
     - `preisverwaltung:historie` (SHA-256-Hashkette, keine Klarnamen)

   Vertraulichkeitsebenen (§ 27):
     1. oeffentlich       Listenpreise + freigegebene Snapshots
     2. intern            Individual-Staffeln, Kosten-/Margenkalkulation
     3. kundenspezifisch  Vertrag des eigenen Mandanten (nur Betreiber + eigener Mandant)
     4. vertraulich       Entwürfe, fremde Verträge, interne Notizen (nur Betreiber)
     5. historisch        unveränderliche Rechnungen & abgelöste Preisversionen
   ========================================================================== */

import { AsyncLocalStorage } from "node:async_hooks";
import { createHash } from "node:crypto";
import { heuteBerlin } from "./zeiterfassung.mjs";
import { bestandLesenStreng, bestandSchreiben, unterRaumsperre } from "./bestand.mjs";
import {
  AKTUELLE_PREISVERSION,
  FREIMONATE_VARIANTEN,
  PREISVERSIONEN,
  PREISVERSION_BE02,
  aktivePreisversionId,
  datumGueltig,
  istPrioritySupportId,
  neukundenStatusBestimmen,
  normalisiereTarifSchluessel,
  overrideImZeitraum,
  preisCacheAktualisieren,
  preisCacheInvalidieren,
  preisCacheEpoche,
  preisRechnen,
  preisversionBekannt,
  websitePreise,
  zuCent,
} from "./preise.mjs";

export const PREISVERWALTUNG_VERSIONEN_KEY = "preisverwaltung:versionen";
export const PREISVERWALTUNG_AKTIV_KEY = "preisverwaltung:aktiv";
export const PREISVERWALTUNG_SNAPSHOT_PUBLIC_KEY = "preisverwaltung:snapshot:public";
export const PREISVERWALTUNG_SNAPSHOT_FALLBACK_KEY = "preisverwaltung:snapshot:fallback";
export const PREISVERWALTUNG_HISTORIE_KEY = "preisverwaltung:historie";

const SCHLUESSEL_TEIL = /^[A-Za-z0-9_.-]{1,120}$/;
const preisverwaltungKetten = new Map();
const preisverwaltungAktiv = new AsyncLocalStorage();
/** Serialisiert globale `preisverwaltung:*`-Schreibwege je Ablage-Wurzel (wiedereintrittsfähig per AsyncLocalStorage, verhindert Hashketten-Bruch). */
export function preisverwaltungSerialisiert(fn) {
  const schluessel = `preisverwaltung::${process.env.CENTRIC_DATEN || "/data"}`;
  const gehaltenSet = preisverwaltungAktiv.getStore();
  if (gehaltenSet && gehaltenSet.has(schluessel)) return Promise.resolve().then(fn);
  let k = preisverwaltungKetten.get(schluessel);
  if (!k) {
    k = { p: Promise.resolve() };
    preisverwaltungKetten.set(schluessel, k);
  }
  const lauf = k.p.then(() => {
    const neuSet = new Set(gehaltenSet || []);
    neuSet.add(schluessel);
    return preisverwaltungAktiv.run(neuSet, fn);
  });
  k.p = lauf.then(() => {}, () => {});
  return lauf;
}
export const preisverwaltungVertragKey = (raum, mandantId) => {
  const r = typeof raum === "string" ? raum : "";
  const m = typeof mandantId === "string" ? mandantId : "";
  if (!SCHLUESSEL_TEIL.test(r) || !SCHLUESSEL_TEIL.test(m) || r.includes("..") || m.includes("..") || r === "." || m === ".") {
    throw new Error("Ungültiger Raum oder mandantId.");
  }
  return `preisverwaltung:vertraege:${r}:${m}`;
};

export const PREISVERSION_ZUSTAENDE = Object.freeze([
  "entwurf",
  "in_pruefung",
  "freigegeben",
  "geplant",
  "aktiv",
  "abgeloest",
  "archiviert",
]);

export const PREISVERSION_UEBERGAENGE = Object.freeze({
  entwurf: Object.freeze(["in_pruefung", "archiviert"]),
  in_pruefung: Object.freeze(["entwurf", "freigegeben", "archiviert"]),
  freigegeben: Object.freeze(["geplant", "aktiv", "entwurf"]),
  geplant: Object.freeze(["aktiv", "entwurf"]),
  aktiv: Object.freeze(["abgeloest"]),
  abgeloest: Object.freeze(["archiviert"]),
  archiviert: Object.freeze([]),
});

export const KUNDEN_OVERRIDE_FELDER = Object.freeze([
  "tarifName",
  "vertragsbezeichnung",
  "grundpreis",
  "maxMitarbeiter",
  "standorteInklusive",
  "planerInklusive",
  "betriebsleiterInklusive",
  "paketeInklusive",
  "inklusivAuswahl",
  "paketPreise",
  "zusatzStandort",
  "zusatzPlaner",
  "zusatzBetriebsleiter",
  "intelligenceGrundpreis",
  "intelligenceUmfang",
  "kiKontingent",
  "kiNachbuchungPreise",
  "kostenfreieKiEinheiten",
  "supportPaket",
  "supportPreis",
  "einrichtungsgebuehr",
  "migrationskosten",
  "stundensaetze",
  "testTage",
  "wachstumsschutzTage",
  "toleranzProzent",
  "jahresrabattProzent",
  "sonderrabattProzent",
  "zusatzrabattProzent",
  "zusatzrabattGueltigBis",
  "ablaufHinweisTage",
  "freimonate",
  "freimonateVariante",
  "abrechnungsintervall",
  "vertragslaufzeit",
  "kuendigungsfrist",
  "funktionsumfang",
  "kostenloseLeistungen",
  "kostenlosesKonto",
  "einmaligeLeistungen",
  "wiederkehrendeLeistungen",
  "festpreis",
  "gueltigAb",
  "gueltigBis",
  "rabattGueltigBis",
  "begruendung",
  "rabattProzent",
]);

/**
 * Klassifizierung aller 47 `KUNDEN_OVERRIDE_FELDER` (L-P2-03 + EX-01/EX-02 — keine toten Felder):
 *   - RECHEN: direkt in `preisRechnen()` angewendet (gated durch `gueltigAb`/`gueltigBis`, `rabattGueltigBis` bzw. `zusatzrabattGueltigBis` vs. `stichtag`)
 *   - BEDINGT: greifen nur im passenden Kontext (`einrichtung`/`migration`/`services`-Position, Freimonat)
 *   - METADATEN: reine Vertrags-/Steuerungs-/Audit-Angaben (Wachstumsschutz, Laufzeit, Anzeige, Begründung)
 */
export const KUNDEN_OVERRIDE_RECHEN_FELDER = Object.freeze([
  "tarifName", "grundpreis", "maxMitarbeiter", "standorteInklusive", "planerInklusive",
  "betriebsleiterInklusive", "paketeInklusive", "inklusivAuswahl", "paketPreise",
  "zusatzStandort", "zusatzPlaner", "zusatzBetriebsleiter", "intelligenceGrundpreis",
  "kiKontingent", "kiNachbuchungPreise", "kostenfreieKiEinheiten", "supportPaket",
  "supportPreis", "jahresrabattProzent", "sonderrabattProzent", "zusatzrabattProzent", "zusatzrabattGueltigBis", "rabattProzent",
  "kostenloseLeistungen", "kostenlosesKonto", "wiederkehrendeLeistungen",
  "festpreis", "gueltigAb", "gueltigBis", "rabattGueltigBis",
]);
export const KUNDEN_OVERRIDE_BEDINGT_FELDER = Object.freeze([
  "einrichtungsgebuehr",    // wirkt auf `einmalig`-Posten mit art === "einrichtung"
  "migrationskosten",       // wirkt auf `einmalig`-Posten mit art === "migration"
  "stundensaetze",          // wirkt auf `einmalig`-Posten mit art === "services" und passender id
  "freimonate",             // wirkt bei istFreimonat === true oder vertragsmonat <= freimonate (bzw. Verlängerungsmonaten)
  "freimonateVariante",     // EX-02 Option C: "preisreduzierung" | "laufzeitverlaengerung"
  "einmaligeLeistungen",    // wirkt nur bei einmaligeOverrideEinbeziehen === true (nie Monats-Wiederholung)
]);
export const KUNDEN_OVERRIDE_METADATEN_FELDER = Object.freeze([
  "vertragsbezeichnung",    // Vertragslabel / Anzeige
  "intelligenceUmfang",     // Vertragsbeschreibung KI-Leistungsumfang
  "testTage",               // Onboarding-/Testphasendauer
  "wachstumsschutzTage",    // Wachstumsschutz-Steuerung (server/lib/wachstumsschutz.mjs)
  "toleranzProzent",        // Wachstumsschutz-Toleranz (server/lib/wachstumsschutz.mjs)
  "ablaufHinweisTage",      // EX-01: Kundeninformation vor Rabatt-Ablauf (Standard: 14 Tage)
  "abrechnungsintervall",   // Fakturierungszyklus
  "vertragslaufzeit",       // Vertragsdauer-Angabe
  "kuendigungsfrist",       // Kündigungsfrist-Angabe
  "funktionsumfang",        // Vertragliche Funktions-Flags (umgehen NIE Sicherheitsregeln)
  "begruendung",            // Pflicht-Prüfvermerk für Audit/Historie
]);

const PREISCACHE_TTL_MS = 30_000;
const STORE_CACHE_IDS = new WeakMap();
let storeCacheSeq = 0;
let letzterCacheKey = null;
let letzterCacheZeit = 0;
let cacheGeneration = 0;
let gesehenePreisEpoche = 0;

/** Externes `preisCacheInvalidieren()` (andere Aufrufer) macht TTL-Stand und laufende Ladevorgänge ungültig. */
function epocheAbgleichen() {
  const e = preisCacheEpoche();
  if (e === gesehenePreisEpoche) return;
  gesehenePreisEpoche = e;
  cacheGeneration += 1;
  letzterCacheKey = null;
  letzterCacheZeit = 0;
}

function storeCacheKey(store) {
  if (store && typeof store === "object") {
    if (typeof store.pfad === "string" && store.pfad) return `pfad:${store.pfad}`;
    if (typeof store.wurzel === "string" && store.wurzel) return `wurzel:${store.wurzel}`;
    let id = STORE_CACHE_IDS.get(store);
    if (!id) {
      id = `obj:${++storeCacheSeq}`;
      STORE_CACHE_IDS.set(store, id);
    }
    return id;
  }
  return `env:${process.env.CENTRIC_DATEN || "/data"}`;
}

function cacheZuruecksetzen() {
  cacheGeneration += 1;
  preisCacheInvalidieren();
  gesehenePreisEpoche = preisCacheEpoche();
  letzterCacheKey = null;
  letzterCacheZeit = 0;
}

/**
 * Lädt `preisverwaltung:versionen` / `preisverwaltung:aktiv` in den validierten
 * In-Memory-Cache von `server/lib/preise.mjs` (store-spezifischer Schlüssel,
 * Generationszähler gegen Async-Races, Schutz gegen rückläufige Uhr & Fail-Closed).
 */
export async function preisCacheAusStoreLaden(store, { force = false, jetztMs = Date.now() } = {}) {
  if (!store || typeof store.get !== "function") {
    cacheZuruecksetzen();
    return { ok: true, quelle: "code", aktivVersionId: AKTUELLE_PREISVERSION, anzahl: 0 };
  }
  epocheAbgleichen();
  const key = storeCacheKey(store);
  if (!force && letzterCacheKey === key && jetztMs >= letzterCacheZeit && (jetztMs - letzterCacheZeit) < PREISCACHE_TTL_MS) {
    return { ok: true, quelle: "cache", aktivVersionId: aktivePreisversionId() };
  }
  const myGen = cacheGeneration;
  try {
    const versionen = await store.get(PREISVERWALTUNG_VERSIONEN_KEY, { type: "json" });
    const aktivInfo = await store.get(PREISVERWALTUNG_AKTIV_KEY, { type: "json" });
    epocheAbgleichen();
    /* Race-Schutz: Wenn zwischenzeitlich invalidiert oder neu geladen wurde, veraltetes Ergebnis verwerfen. */
    if (cacheGeneration !== myGen) {
      return { ok: true, quelle: "stale_verworfen", aktivVersionId: aktivePreisversionId() };
    }
    if ((versionen === null || versionen === undefined) && (aktivInfo === null || aktivInfo === undefined)) {
      cacheZuruecksetzen();
      letzterCacheKey = key;
      letzterCacheZeit = jetztMs;
      return { ok: true, quelle: "code", aktivVersionId: AKTUELLE_PREISVERSION, anzahl: 0 };
    }
    const aktivVersionId = aktivInfo && typeof aktivInfo === "object" && !Array.isArray(aktivInfo) && typeof aktivInfo.versionId === "string"
      ? aktivInfo.versionId
      : null;
    const erg = preisCacheAktualisieren({
      versionen: versionen && typeof versionen === "object" && !Array.isArray(versionen) ? versionen : null,
      aktivVersionId,
      aktualisiertAm: new Date(jetztMs).toISOString(),
    });
    cacheGeneration += 1;
    letzterCacheKey = key;
    letzterCacheZeit = jetztMs;
    return erg;
  } catch {
    if (cacheGeneration === myGen) cacheZuruecksetzen();
    return { ok: false, quelle: "code", aktivVersionId: AKTUELLE_PREISVERSION, anzahl: 0 };
  }
}

/** Unveränderliche Sicherheitsinvariante (§ 25): Kein Override darf Sicherheit umgehen! */
export const overrideDarfSicherheitUmgehen = false;

const KUNDEN_OVERRIDE_SET = new Set(KUNDEN_OVERRIDE_FELDER);
const PROTOTYP_SCHLUESSEL = new Set(["__proto__", "constructor", "prototype"]);
const VERBOTENE_SICHERHEITS_FELDER = new Set([
  "rolle", "rollen", "matrix", "sperreGesetz", "arbzg", "ruhezeit",
  "SELBSTBUCHUNG_FREIGEGEBEN", "buchungAktiv", "buchung_aktiv", "prioritySupportAktiv",
  "support:priority", "support.priority", "priority_support", "priority-support", "prioritySupport",
  "mandantId", "raum",
  "zweifaktor", "overrideDarfSicherheitUmgehen",
].map(normalisiereTarifSchluessel));
const istVerbotenesSicherheitsFeld = (k) => typeof k === "string"
  && (PROTOTYP_SCHLUESSEL.has(k)
    || VERBOTENE_SICHERHEITS_FELDER.has(normalisiereTarifSchluessel(k))
    || istPrioritySupportId(k));
const hatOffenesBuchungsGate = (obj) => istObjekt(obj) && (
  (obj.buchungAktiv !== undefined && obj.buchungAktiv !== false)
  || (obj.buchung_aktiv !== undefined && obj.buchung_aktiv !== false)
  || (obj.SELBSTBUCHUNG_FREIGEGEBEN !== undefined && obj.SELBSTBUCHUNG_FREIGEGEBEN !== false)
);
export const VERBOTENE_SNAPSHOT_SCHLUESSEL = new Set([
  "apiBudget", "apiBudgetErhoehung", "staffeln", "individualStaffeln",
  "bisMitarbeiter", "interneKalkulation", "gilt", "hoechstKunden",
  "sondervertraege", "entwuerfe", "marge", "modellKosten",
  "entfernteOeffentlicheAngebote", "kundenOverride", "interneNotiz",
  "begruendung", "kostenloseTage", "mandantId", "mandanten", "raum",
  "override", "preisgestaltung", "rabattProzent", "sonderrabattProzent", "zusatzrabattProzent", "zusatzrabattGueltigBis", "istNeukunde",
]);
const VERBOTENE_ANGEBOT_BEGRIFFE = [
  "erweiterter_api_zugang",
  "erweiterterapizugang",
  "individuelle_schnittstellenentwicklung",
  "individuelleschnittstellenentwicklung",
  "individuelle_schnittstellenbetreuung",
  "individuelleschnittstellenbetreuung",
  "kostenpflichtige_mitarbeiterpakete",
  "kostenpflichtigemitarbeiterpakete",
  "kostenpflichtige_ki_nutzer",
  "kostenpflichtigekinutzer",
];
const INDIVIDUAL_PUBLIC = Object.freeze({
  id: "individual",
  name: "Individual",
  grund: 1299,
  abPreis: true,
  aufAnfrage: true,
  text: "ab 1.299 €/Mon., Preis auf Anfrage",
});

const istObjekt = (x) => !!x && typeof x === "object" && !Array.isArray(x);
const rundeCent = (x) => zuCent(x) / 100;
const sauberText = (s, max = 160) => typeof s === "string"
  && s.length <= max
  && [...s].every((c) => c.charCodeAt(0) >= 32 && c.charCodeAt(0) !== 127 && c !== "<" && c !== ">");

function hatVerbotenenSchluessel(wert) {
  if (!wert || typeof wert !== "object") return false;
  const stapel = [wert];
  while (stapel.length) {
    const x = stapel.pop();
    if (Array.isArray(x)) {
      for (const el of x) if (el && typeof el === "object") stapel.push(el);
    } else {
      for (const k of Object.keys(x)) {
        if (PROTOTYP_SCHLUESSEL.has(k)) return true;
        const v = x[k];
        if (v && typeof v === "object") stapel.push(v);
      }
    }
  }
  return false;
}

function betreiberAkteurHash(sitzung) {
  if (sitzung && typeof sitzung.konto === "string" && sitzung.konto) {
    return `konto:${createHash("sha256").update(sitzung.konto).digest("hex").slice(0, 12)}`;
  }
  return "betreiber";
}

async function historieAnhaengen(store, ereignis, daten, jetzt) {
  let liste = [];
  const roh = await store.get(PREISVERWALTUNG_HISTORIE_KEY, { type: "json" });
  if (roh !== null && roh !== undefined) {
    if (!Array.isArray(roh)) {
      throw new Error("Audit-Kette ist beschädigt (fail-closed).");
    }
    const check = preisverwaltungHistoriePruefen(roh);
    if (!check.ok) {
      throw new Error(`Audit-Kette ist beschädigt an Eintrag ${check.fehlerIndex} (fail-closed).`);
    }
    liste = [...roh];
  }
  const vorher = liste.length ? liste[liste.length - 1].hash : "0".repeat(64);
  const satz = {
    nr: liste.length + 1,
    zeit: String(jetzt),
    ereignis,
    ...daten,
    vorher,
  };
  const hash = createHash("sha256").update(JSON.stringify(satz)).digest("hex");
  const fertig = { ...satz, hash };
  liste.push(fertig);
  await store.setJSON(PREISVERWALTUNG_HISTORIE_KEY, liste);
  return fertig;
}

/**
 * Verifiziert die Integrität der append-only SHA-256-Historienkette.
 * @param {any[]} historie
 * @returns {{ ok: boolean, fehlerIndex: number|null }}
 */
export function preisverwaltungHistoriePruefen(historie) {
  if (!Array.isArray(historie)) return { ok: false, fehlerIndex: -1 };
  let erwartetVorher = "0".repeat(64);
  for (let i = 0; i < historie.length; i++) {
    const eintrag = historie[i];
    if (!istObjekt(eintrag) || eintrag.nr !== i + 1 || typeof eintrag.hash !== "string" || eintrag.vorher !== erwartetVorher) {
      return { ok: false, fehlerIndex: i };
    }
    const { hash, ...ohneHash } = eintrag;
    const berechnet = createHash("sha256").update(JSON.stringify(ohneHash)).digest("hex");
    if (berechnet !== hash) return { ok: false, fehlerIndex: i };
    erwartetVorher = hash;
  }
  return { ok: true, fehlerIndex: null };
}

/**
 * Prüft einen Statusübergang einer Preisversion (§ 26).
 * @param {string} von
 * @param {string} zu
 */
export function preisversionUebergangPruefen(von, zu) {
  if (!Object.hasOwn(PREISVERSION_UEBERGAENGE, von)) return false;
  return PREISVERSION_UEBERGAENGE[von].includes(zu);
}

/**
 * Prüft den Zugriff auf eine der 5 Vertraulichkeitsebenen (§ 27).
 * @param {"oeffentlich"|"intern"|"kundenspezifisch"|"vertraulich"|"historisch"} ebene
 * @param {any} sitzung
 * @param {{ raum?: string, mandantId?: string }} [ziel]
 */
export function vertraulichkeitsEbenePruefen(ebene, sitzung, ziel = {}) {
  if (ebene === "oeffentlich") return { erlaubt: true };
  if (!sitzung || typeof sitzung !== "object") return { erlaubt: false, status: 401, code: "UNAUTHENTICATED" };
  if (sitzung.rolle === "betreiber") return { erlaubt: true };
  if (ebene === "kundenspezifisch" || ebene === "historisch") {
    const istKundenLeitung = sitzung.rolle === "leitung" || sitzung.rolle === "kunde";
    const gleicherRaum = !!ziel.raum && sitzung.bestand === ziel.raum;
    const gleicherMandant = !!ziel.mandantId && (sitzung.mandantId === ziel.mandantId || sitzung.betrieb === ziel.mandantId);
    if (istKundenLeitung && gleicherRaum && gleicherMandant) return { erlaubt: true };
  }
  return { erlaubt: false, status: 403, code: "FORBIDDEN" };
}

/**
 * Validiert ein kundenindividuelles Override-Objekt (§ 25).
 * @param {any} override
 * @returns {{ ok: true, override: Record<string, any> } | { ok: false, grund: string }}
 */
export function kundenOverrideValidieren(override) {
  if (!istObjekt(override)) return { ok: false, grund: "Override muss ein Objekt sein." };
  if (hatVerbotenenSchluessel(override)) return { ok: false, grund: "Unzulässiger Objektschlüssel." };
  const sauber = {};
  for (const [k, v] of Object.entries(override)) {
    if (istVerbotenesSicherheitsFeld(k)) {
      return { ok: false, grund: `Sicherheitsfeld darf nicht über ein Override verändert werden: ${k}.` };
    }
    if (!KUNDEN_OVERRIDE_SET.has(k)) {
      return { ok: false, grund: `Unbekanntes Override-Feld: ${k.slice(0, 40)}.` };
    }
    if ((k === "gueltigAb" || k === "gueltigBis" || k === "rabattGueltigBis" || k === "zusatzrabattGueltigBis") && v !== null && !datumGueltig(v)) {
      return { ok: false, grund: `${k} muss ein gültiges Datum JJJJ-MM-TT sein.` };
    }
    if ((k === "gueltigBis" || k === "rabattGueltigBis" || k === "zusatzrabattGueltigBis") && v !== null && datumGueltig(override.gueltigAb) && v < override.gueltigAb) {
      return { ok: false, grund: `${k} darf nicht vor gueltigAb liegen.` };
    }
    if (k === "kostenlosesKonto" && typeof v !== "boolean") {
      return { ok: false, grund: "kostenlosesKonto muss ein Boolean sein." };
    }
    if (["grundpreis", "festpreis", "zusatzStandort", "zusatzPlaner", "zusatzBetriebsleiter",
      "intelligenceGrundpreis", "supportPreis", "einrichtungsgebuehr", "migrationskosten"].includes(k)
      && v !== null && (typeof v !== "number" || !Number.isFinite(v) || v < 0)) {
      return { ok: false, grund: `${k} muss eine Zahl >= 0 sein.` };
    }
    if (["maxMitarbeiter", "standorteInklusive", "planerInklusive", "betriebsleiterInklusive",
      "paketeInklusive", "kiKontingent", "kostenfreieKiEinheiten", "testTage",
      "wachstumsschutzTage", "freimonate"].includes(k)
      && v !== null && (typeof v !== "number" || !Number.isInteger(v) || v < 0)) {
      return { ok: false, grund: `${k} muss eine ganze Zahl >= 0 sein.` };
    }
    if (["toleranzProzent", "jahresrabattProzent", "sonderrabattProzent", "zusatzrabattProzent", "rabattProzent"].includes(k)
      && v !== null && (typeof v !== "number" || !Number.isFinite(v) || v < 0 || v > 100)) {
      return { ok: false, grund: `${k} muss zwischen 0 und 100 liegen.` };
    }
    if (k === "zusatzrabattProzent" && typeof v === "number" && v > 0
      && !datumGueltig(override.zusatzrabattGueltigBis) && !datumGueltig(override.rabattGueltigBis) && !datumGueltig(override.gueltigBis)) {
      return { ok: false, grund: "zusatzrabattProzent > 0 erfordert ein gültiges Enddatum (zusatzrabattGueltigBis, rabattGueltigBis oder gueltigBis)." };
    }
    if (k === "ablaufHinweisTage" && v !== null
      && (typeof v !== "number" || !Number.isInteger(v) || v < 0 || v > 365)) {
      return { ok: false, grund: "ablaufHinweisTage muss eine ganze Zahl zwischen 0 und 365 sein." };
    }
    if (k === "freimonateVariante" && v !== null
      && (typeof v !== "string" || !FREIMONATE_VARIANTEN.includes(v))) {
      return { ok: false, grund: `freimonateVariante muss eines von ${FREIMONATE_VARIANTEN.join(", ")} sein.` };
    }
    if (k === "paketPreise" && v !== null) {
      if (!istObjekt(v) || hatVerbotenenSchluessel(v)) return { ok: false, grund: "paketPreise ungültig." };
      for (const [pid, preis] of Object.entries(v)) {
        if (typeof pid !== "string" || typeof preis !== "number" || !Number.isFinite(preis) || preis < 0) {
          return { ok: false, grund: "paketPreise enthält ungültigen Wert." };
        }
      }
    }
    if (["kostenloseLeistungen", "inklusivAuswahl"].includes(k) && v !== null) {
      if (!Array.isArray(v) || v.length > 50 || v.some((x) => !sauberText(x, 64) || !x.trim())) {
        return { ok: false, grund: `${k} muss eine Liste sicherer Kennungen (max. 50, je <= 64 Zeichen) sein.` };
      }
    }
    if (["tarifName", "vertragsbezeichnung", "supportPaket", "abrechnungsintervall",
      "vertragslaufzeit", "kuendigungsfrist", "intelligenceUmfang"].includes(k) && v !== null) {
      if (!sauberText(v, 160)) return { ok: false, grund: `${k} ist ungültig (max. 160 Zeichen, keine Steuerzeichen oder < >).` };
      if (k === "supportPaket" && istPrioritySupportId(v)) {
        return { ok: false, grund: "Priority-Support ist derzeit nicht freigegeben (Gate geschlossen)." };
      }
    }
    if (k === "begruendung" && v !== null) {
      if (!sauberText(v, 500)) return { ok: false, grund: "begruendung ist ungültig (max. 500 Zeichen, keine Steuerzeichen oder < >)." };
    }
    if (["stundensaetze", "kiNachbuchungPreise"].includes(k) && v !== null) {
      if (!istObjekt(v) || hatVerbotenenSchluessel(v) || Object.keys(v).length > 20) {
        return { ok: false, grund: `${k} ungültig (Objekt, max. 20 Einträge).` };
      }
      for (const [sk, sv] of Object.entries(v)) {
        if (!sauberText(sk, 64) || !sk.trim() || typeof sv !== "number" || !Number.isFinite(sv) || sv < 0) {
          return { ok: false, grund: `${k} enthält ungültigen Eintrag.` };
        }
      }
    }
    if (["einmaligeLeistungen", "wiederkehrendeLeistungen"].includes(k) && v !== null) {
      if (!Array.isArray(v) || v.length > 50) return { ok: false, grund: `${k} muss eine Liste (max. 50) sein.` };
      const erlaubtPos = new Set(["id", "text", "betrag", "einheit", "menge"]);
      for (const pos of v) {
        if (!istObjekt(pos) || hatVerbotenenSchluessel(pos)) return { ok: false, grund: `${k} enthält ungültige Position.` };
        if (Object.keys(pos).some((pk) => !erlaubtPos.has(pk))) return { ok: false, grund: `${k} enthält unbekanntes Positionsfeld.` };
        if (!sauberText(pos.text, 160) || !pos.text.trim()) return { ok: false, grund: `${k}: text ungültig.` };
        if (typeof pos.betrag !== "number" || !Number.isFinite(pos.betrag) || pos.betrag < 0) return { ok: false, grund: `${k}: betrag ungültig.` };
        if (pos.id !== undefined && (!sauberText(pos.id, 64) || !pos.id.trim())) return { ok: false, grund: `${k}: id ungültig.` };
        if (pos.einheit !== undefined && !sauberText(pos.einheit, 40)) return { ok: false, grund: `${k}: einheit ungültig.` };
        if (pos.menge !== undefined && (typeof pos.menge !== "number" || !Number.isFinite(pos.menge) || pos.menge <= 0)) {
          return { ok: false, grund: `${k}: menge ungültig.` };
        }
      }
    }
    if (k === "funktionsumfang" && v !== null) {
      if (!istObjekt(v) || hatVerbotenenSchluessel(v) || Object.keys(v).length > 50) {
        return { ok: false, grund: "funktionsumfang ungültig (Objekt, max. 50 Einträge)." };
      }
      for (const [fk, fv] of Object.entries(v)) {
        if (istVerbotenesSicherheitsFeld(fk) || !sauberText(fk, 64) || !fk.trim() || typeof fv !== "boolean") {
          return { ok: false, grund: "funktionsumfang enthält unzulässigen Eintrag." };
        }
      }
    }
    sauber[k] = v;
  }
  return { ok: true, override: sauber };
}

/**
 * Erstellt eine neue Preisversions-Entwurfsfassung (nur Betreiber).
 */
export async function preisversionEntwurfErstellen(store, {
  id,
  daten,
  gueltigAb,
  gueltigBis = null,
  aenderungsgrund,
  vorherigeVersion = AKTUELLE_PREISVERSION,
  sitzung,
  jetzt = new Date().toISOString(),
}) {
  if (!sitzung || sitzung.rolle !== "betreiber") {
    return { ok: false, status: 403, code: "FORBIDDEN", fehler: "Nur Betreiber dürfen Preisentwürfe anlegen." };
  }
  if (typeof id !== "string" || !id.trim() || id.length > 64) {
    return { ok: false, status: 422, code: "ID_UNGUELTIG", fehler: "Ungültige Versions-ID." };
  }
  if (!datumGueltig(gueltigAb)) {
    return { ok: false, status: 422, code: "DATUM_UNGUELTIG", fehler: "gueltigAb muss JJJJ-MM-TT sein." };
  }
  if (gueltigBis !== null && (!datumGueltig(gueltigBis) || gueltigBis < gueltigAb)) {
    return { ok: false, status: 422, code: "DATUM_UNGUELTIG", fehler: "gueltigBis ungültig." };
  }
  if (typeof aenderungsgrund !== "string" || !aenderungsgrund.trim()) {
    return { ok: false, status: 422, code: "GRUND_FEHLT", fehler: "Änderungsgrund ist Pflicht." };
  }
  if (!istObjekt(daten) || hatVerbotenenSchluessel(daten)) {
    return { ok: false, status: 422, code: "DATEN_UNGUELTIG", fehler: "Ungültige Preisdaten." };
  }
  if (hatOffenesBuchungsGate(daten)
    || (Array.isArray(daten.support) && daten.support.some((sp) => hatOffenesBuchungsGate(sp) || (sp && istPrioritySupportId(sp.id) && sp.aktiv !== undefined && sp.aktiv !== false)))) {
    return { ok: false, status: 422, code: "DATEN_UNGUELTIG", fehler: "buchungAktiv/buchung_aktiv und Priority-Support müssen false bleiben (Gate geschlossen)." };
  }

  const versionen = (await store.get(PREISVERWALTUNG_VERSIONEN_KEY, { type: "json" })) || {};
  if (Object.hasOwn(versionen, id)) {
    return { ok: false, status: 409, code: "VERSION_EXISTIERT", fehler: "Versions-ID existiert bereits." };
  }
  const bearbeiter = betreiberAkteurHash(sitzung);
  const eintrag = {
    id,
    erstelltAm: String(jetzt),
    gueltigAb,
    gueltigBis,
    bearbeiter,
    aenderungsgrund: aenderungsgrund.trim(),
    status: "entwurf",
    vorherigeVersion,
    daten,
    historie: [{ zeit: String(jetzt), von: null, zu: "entwurf", bearbeiter, grund: aenderungsgrund.trim() }],
  };
  versionen[id] = eintrag;
  await store.setJSON(PREISVERWALTUNG_VERSIONEN_KEY, versionen);
  await historieAnhaengen(store, "version_entwurf_erstellt", { versionId: id, von: bearbeiter }, jetzt);
  return { ok: true, version: eintrag };
}

function preisdatenStrukturPruefen(daten) {
  if (!istObjekt(daten) || hatVerbotenenSchluessel(daten)) return "Ungültige Preisdaten.";
  if (!Array.isArray(daten.tarife) || daten.tarife.length === 0) return "Preisdaten benötigen nicht-leere tarife[].";
  for (const t of daten.tarife) {
    if (!istObjekt(t) || typeof t.id !== "string" || !t.id.trim() || typeof t.name !== "string" || !t.name.trim()) {
      return "Jeder Tarif benötigt id und name.";
    }
    if (typeof t.grund !== "number" || !Number.isFinite(t.grund) || t.grund <= 0) {
      return `Tarif ${t.id} benötigt einen Grundpreis > 0.`;
    }
  }
  if (!istObjekt(daten.pakete)) return "Preisdaten benötigen pakete{}.";
  for (const [pid, preis] of Object.entries(daten.pakete)) {
    if (!pid.trim() || typeof preis !== "number" || !Number.isFinite(preis) || preis < 0) {
      return `Ungültiger Paketpreis für ${pid}.`;
    }
  }
  if (hatOffenesBuchungsGate(daten)) {
    return "buchungAktiv/buchung_aktiv muss false bleiben (Gate geschlossen).";
  }
  if (Array.isArray(daten.support)) {
    for (const sp of daten.support) {
      if (hatOffenesBuchungsGate(sp)) {
        return "buchungAktiv/buchung_aktiv muss false bleiben (Gate geschlossen).";
      }
      if (sp && istPrioritySupportId(sp.id) && sp.aktiv !== false) {
        return "Priority-Support darf nicht aktiviert werden (Gate geschlossen).";
      }
    }
  }
  if (Array.isArray(daten.intelligence)) {
    for (const it of daten.intelligence) {
      if (it && it.apiBudget !== undefined && it.apiBudget !== null && !istErlaubtesBe02IntelligenceBudget(it)) {
        return "Externes KI-Budget (apiBudget) muss null oder verbindlicher BE-02-Wert (8/20/35 €) bleiben (Gate geschlossen).";
      }
    }
  }
  if (daten.creditZusatzpaket && istObjekt(daten.creditZusatzpaket)
    && daten.creditZusatzpaket.apiBudgetErhoehung !== undefined && daten.creditZusatzpaket.apiBudgetErhoehung !== null
    && !istErlaubteBe02ZusatzErhoehung(daten.creditZusatzpaket)) {
    return "apiBudgetErhoehung muss null oder verbindlicher BE-02-Wert (+4 € für zusatz_500) bleiben (Gate geschlossen).";
  }
  if (Array.isArray(daten.creditNachbuchungen)) {
    for (const nb of daten.creditNachbuchungen) {
      if (nb && nb.apiBudget !== undefined && nb.apiBudget !== null && !istErlaubtesBe02NachbuchungsBudget(nb)) {
        return "Nachbuchungs-apiBudget muss null oder verbindlicher BE-02-Wert (4/8/20/35/70 €) bleiben (Gate geschlossen).";
      }
    }
  }
  return null;
}

function istErlaubtesBe02IntelligenceBudget(it) {
  return Boolean(
    it && typeof it.id === "string"
    && PREISVERSIONEN[PREISVERSION_BE02].intelligence.some((b) => b.id === it.id && b.apiBudget === it.apiBudget),
  );
}

function istErlaubteBe02ZusatzErhoehung(cz) {
  const ref = PREISVERSIONEN[PREISVERSION_BE02].creditZusatzpaket;
  return Boolean(cz && cz.id === ref.id && cz.apiBudgetErhoehung === ref.apiBudgetErhoehung);
}

function istErlaubtesBe02NachbuchungsBudget(nb) {
  return Boolean(
    nb && typeof nb.id === "string"
    && PREISVERSIONEN[PREISVERSION_BE02].creditNachbuchungen.some((b) => b.id === nb.id && b.apiBudget === nb.apiBudget),
  );
}

/**
 * Aktualisiert Inhalt/Zeitraum eines unveröffentlichten Preisentwurfs (strikt Betreiber-only, nur Status "entwurf").
 */
export async function preisversionEntwurfAktualisieren(store, {
  versionId,
  daten,
  gueltigAb,
  gueltigBis,
  aenderungsgrund,
  sitzung,
  jetzt = new Date().toISOString(),
}) {
  if (!sitzung || sitzung.rolle !== "betreiber") {
    return { ok: false, status: 403, code: "FORBIDDEN", fehler: "Nur Betreiber dürfen Preisentwürfe bearbeiten." };
  }
  const versionen = (await store.get(PREISVERWALTUNG_VERSIONEN_KEY, { type: "json" })) || {};
  if (!Object.hasOwn(versionen, versionId)) {
    return { ok: false, status: 404, code: "VERSION_NICHT_GEFUNDEN", fehler: "Preisversion nicht gefunden." };
  }
  const v = versionen[versionId];
  if (!v || v.status !== "entwurf") {
    return { ok: false, status: 409, code: "NICHT_ENTWURF", fehler: `Nur Entwürfe dürfen bearbeitet werden (aktuell: ${v?.status}).` };
  }
  const effAb = gueltigAb !== undefined ? gueltigAb : v.gueltigAb;
  const effBis = gueltigBis !== undefined ? gueltigBis : (v.gueltigBis ?? null);
  if (!datumGueltig(effAb)) {
    return { ok: false, status: 422, code: "DATUM_UNGUELTIG", fehler: "gueltigAb muss JJJJ-MM-TT sein." };
  }
  if (effBis !== null && (!datumGueltig(effBis) || effBis < effAb)) {
    return { ok: false, status: 422, code: "DATUM_UNGUELTIG", fehler: "gueltigBis darf nicht vor gueltigAb liegen." };
  }
  if (daten !== undefined) {
    const strukturFehler = preisdatenStrukturPruefen(daten);
    if (strukturFehler) return { ok: false, status: 422, code: "DATEN_UNGUELTIG", fehler: strukturFehler };
  }
  const grund = typeof aenderungsgrund === "string" && aenderungsgrund.trim() ? aenderungsgrund.trim() : v.aenderungsgrund;
  if (!sauberText(grund, 500)) {
    return { ok: false, status: 422, code: "GRUND_UNGUELTIG", fehler: "Änderungsgrund enthält unzulässige Zeichen." };
  }
  const bearbeiter = betreiberAkteurHash(sitzung);
  const aktualisiert = {
    ...v,
    gueltigAb: effAb,
    gueltigBis: effBis,
    aenderungsgrund: grund,
    bearbeiter,
    aktualisiertAm: String(jetzt),
    ...(daten !== undefined ? { daten: JSON.parse(JSON.stringify(daten)) } : {}),
    historie: [...(Array.isArray(v.historie) ? v.historie : []), { zeit: String(jetzt), von: "entwurf", zu: "entwurf", aktion: "bearbeitet", bearbeiter, grund }],
  };
  versionen[versionId] = aktualisiert;
  await store.setJSON(PREISVERWALTUNG_VERSIONEN_KEY, versionen);
  await historieAnhaengen(store, "version_entwurf_aktualisiert", { versionId, von: bearbeiter }, jetzt);
  return { ok: true, version: aktualisiert };
}

/**
 * Wechselt den Zustand einer Preisversion (nicht-veröffentlichende Übergänge).
 * Veröffentlichung ("aktiv" / "geplant") erfolgt ausschließlich über `preisversionVeroeffentlichen` mit 2FA.
 */
export async function preisversionStatusSetzen(store, {
  versionId,
  zielStatus,
  sitzung,
  jetzt = new Date().toISOString(),
  grund = "",
}) {
  if (!sitzung || sitzung.rolle !== "betreiber") {
    return { ok: false, status: 403, code: "FORBIDDEN", fehler: "Nur Betreiber dürfen den Preisversionsstatus ändern." };
  }
  if (zielStatus === "aktiv" || zielStatus === "geplant") {
    return { ok: false, status: 422, code: "VEROEFFENTLICHUNG_PFLICHT", fehler: "Aktivierung/Planung erfordert preisversionVeroeffentlichen mit 2FA." };
  }
  const versionen = (await store.get(PREISVERWALTUNG_VERSIONEN_KEY, { type: "json" })) || {};
  if (!Object.hasOwn(versionen, versionId)) {
    return { ok: false, status: 404, code: "VERSION_NICHT_GEFUNDEN", fehler: "Preisversion nicht gefunden." };
  }
  const v = versionen[versionId];
  if (!preisversionUebergangPruefen(v.status, zielStatus)) {
    return { ok: false, status: 409, code: "UEBERGANG_UNZULAESSIG", fehler: `Übergang ${v.status} -> ${zielStatus} nicht erlaubt.` };
  }
  const bearbeiter = betreiberAkteurHash(sitzung);
  const von = v.status;
  v.status = zielStatus;
  v.historie = [...(Array.isArray(v.historie) ? v.historie : []), { zeit: String(jetzt), von, zu: zielStatus, bearbeiter, grund: String(grund || "") }];
  versionen[versionId] = v;
  await store.setJSON(PREISVERWALTUNG_VERSIONEN_KEY, versionen);
  await historieAnhaengen(store, "version_status_geaendert", { versionId, von, zu: zielStatus, bearbeiter }, jetzt);
  return { ok: true, version: v };
}

/**
 * Liest unveröffentlichte Preisentwürfe — strikt Betreiber-only (§ 27 / Fall #51).
 */
export async function preisverwaltungEntwuerfeLesen(store, { sitzung }) {
  if (!sitzung || sitzung.rolle !== "betreiber") {
    return { ok: false, status: 403, code: "FORBIDDEN", fehler: "Unveröffentlichte Preisentwürfe sind vertraulich." };
  }
  const versionen = (await store.get(PREISVERWALTUNG_VERSIONEN_KEY, { type: "json" })) || {};
  const entwuerfe = Object.values(versionen).filter(
    (v) => v && (v.status === "entwurf" || v.status === "in_pruefung" || v.status === "freigegeben" || v.status === "geplant"),
  );
  return { ok: true, entwuerfe };
}

/**
 * Speichert einen kundenspezifischen Preis-Override (Betreiber-only, hashverkettet).
 */
export async function kundenOverrideSpeichern(store, {
  raum,
  mandantId,
  override,
  sitzung,
  jetzt = new Date().toISOString(),
  zweifaktorCode,
  k = "preisverwaltung-override",
  faktorPruefFn = null,
}) {
  if (!sitzung || sitzung.rolle !== "betreiber") {
    return { ok: false, status: 403, code: "FORBIDDEN", fehler: "Nur Betreiber dürfen Sonderverträge ändern." };
  }
  const val = kundenOverrideValidieren(override);
  if (!val.ok) return { ok: false, status: 422, code: "OVERRIDE_UNGUELTIG", fehler: /** @type {{ ok: false, grund: string }} */ (val).grund };
  const pruefer = typeof faktorPruefFn === "function"
    ? faktorPruefFn
    : (await import("./betreiber-zweifaktor.mjs")).betreiberFaktorFrisch;
  const faktor = await pruefer({ store, k, sitzung, code: zweifaktorCode });
  if (faktor && faktor.antwort) {
    return { ok: false, status: faktor.antwort.status, code: "ZWEIFAKTOR_ERFORDERLICH", antwort: faktor.antwort };
  }
  const key = preisverwaltungVertragKey(raum, mandantId);
  const bisherRoh = await store.get(key, { type: "json" });
  const bisher = bisherRoh === null || bisherRoh === undefined
    ? { format: 1, raum, mandantId, aktuell: null, historie: [] }
    : bisherRoh;
  if (!istObjekt(bisher) || !Array.isArray(bisher.historie)) {
    throw new Error("Vertrags-Historienkette ist beschädigt (fail-closed).");
  }
  const globalHistRoh = await store.get(PREISVERWALTUNG_HISTORIE_KEY, { type: "json" });
  if (globalHistRoh !== null && globalHistRoh !== undefined) {
    const globalCheck = preisverwaltungHistoriePruefen(globalHistRoh);
    if (!globalCheck.ok) {
      throw new Error(
        globalCheck.fehlerIndex === -1
          ? "Audit-Kette ist beschädigt (fail-closed)."
          : `Audit-Kette ist beschädigt an Eintrag ${globalCheck.fehlerIndex} (fail-closed).`,
      );
    }
  }
  if (Array.isArray(bisher.historie) && bisher.historie.length) {
    let erwartetVorher = "0".repeat(64);
    for (const h of bisher.historie) {
      if (!istObjekt(h) || typeof h.hash !== "string" || h.vorher !== erwartetVorher) {
        throw new Error("Vertrags-Historienkette ist beschädigt (fail-closed).");
      }
      const { hash: gespeichertHash, ...ohneHash } = h;
      if (createHash("sha256").update(JSON.stringify(ohneHash)).digest("hex") !== gespeichertHash) {
        throw new Error("Vertrags-Historienkette ist beschädigt (fail-closed).");
      }
      erwartetVorher = gespeichertHash;
    }
  }
  const vorher = Array.isArray(bisher.historie) && bisher.historie.length
    ? bisher.historie[bisher.historie.length - 1].hash
    : "0".repeat(64);
  const bearbeiter = betreiberAkteurHash(sitzung);
  const histSatz = { zeit: String(jetzt), bearbeiter, override: val.override, vorher };
  const hash = createHash("sha256").update(JSON.stringify(histSatz)).digest("hex");
  const neu = {
    format: 1,
    raum,
    mandantId,
    aktuell: val.override,
    aktualisiertAm: String(jetzt),
    historie: [...(Array.isArray(bisher.historie) ? bisher.historie : []), { ...histSatz, hash }],
  };
  await store.setJSON(key, neu);
  try {
    await historieAnhaengen(store, "kunden_override_gespeichert", { raum, mandantId, bearbeiter }, jetzt);
  } catch (err) {
    try {
      if (bisherRoh !== null && bisherRoh !== undefined) {
        await store.setJSON(key, bisherRoh);
      } else {
        await store.delete(key);
      }
    } catch (rollbackErr) {
      const prim = err instanceof Error ? err.message : String(err);
      const rb = rollbackErr instanceof Error ? rollbackErr.message : String(rollbackErr);
      throw new AggregateError(
        [err, rollbackErr],
        `Audit-Kette fehlgeschlagen (${prim}); Rollback von ${key} ebenfalls fehlgeschlagen (${rb}) — manuelle Konsistenzprüfung erforderlich.`,
      );
    }
    throw err;
  }
  return { ok: true, vertrag: neu };
}

/**
 * Liest den kundenspezifischen Vertrag: Betreiber oder eigener Mandant (nie fremde Kunden — Fall #52!).
 */
export async function kundenOverrideLesen(store, { raum, mandantId, sitzung }) {
  const zugriff = vertraulichkeitsEbenePruefen("kundenspezifisch", sitzung, { raum, mandantId });
  if (!zugriff.erlaubt) {
    return { ok: false, status: zugriff.status, code: zugriff.code, fehler: "Kein Zugriff auf fremde Sonderverträge." };
  }
  const key = preisverwaltungVertragKey(raum, mandantId);
  const vertrag = await store.get(key, { type: "json" });
  return { ok: true, vertrag: vertrag || null };
}

/**
 * Interne serverseitige Override-Abfrage ausschließlich für Tarifzugriffsprüfungen
 * (z. B. daten.mjs, planer-auto.mjs). Streng an `raum` + `mandantId` gebunden;
 * gibt NIEMALS Rabatt- oder Vertragsdetails nach außen weiter und umgeht
 * `vertraulichkeitsEbenePruefen` nicht durch Sitzungs-Spoofing.
 */
export async function kundenOverrideFuerTarifpruefung(store, { raum, mandantId }) {
  if (!store || typeof store.get !== "function") return { ok: true, vertrag: null };
  if (typeof raum !== "string" || !raum.trim() || mandantId === undefined || mandantId === null || String(mandantId).trim() === "") {
    return { ok: false, status: 400, code: "OVERRIDE_ZIEL_UNGUELTIG", vertrag: null };
  }
  try {
    const key = preisverwaltungVertragKey(raum, String(mandantId));
    const vertrag = await store.get(key, { type: "json" });
    return { ok: true, vertrag: vertrag || null };
  } catch {
    return { ok: false, status: 503, code: "OVERRIDE_NICHT_LESBAR", vertrag: null };
  }
}

/**
 * Berechnet den effektiven Preis nach verbindlicher Vorrangfolge (§ 26):
 *   1. Rechnungsstand (historisch unveränderlich)
 *   2. Individueller Vertragspreis (Override)
 *   3. Aktionspreis (nicht kumulativ, höchster)
 *   4. Listenpreis der Vertragsversion
 *   5. Fallback auf PREISVERSIONEN[AKTUELLE_PREISVERSION]
 */
export function effektiverPreisAufloesen({
  versionId,
  rechnungsStand = null,
  kundenOverride = null,
  aktionsPreis = null,
  eingabe,
}) {
  if (rechnungsStand && istObjekt(rechnungsStand) && typeof rechnungsStand.gesamt === "number") {
    return { quelle: "rechnungsstand", gesamt: rechnungsStand.gesamt, unveraenderlich: true, rechnung: rechnungsStand };
  }
  const hatBekannteVersion = Boolean(versionId && preisversionBekannt(versionId));
  const effVersion = hatBekannteVersion ? versionId : aktivePreisversionId();
  const rabattKandidaten = [];
  if (typeof eingabe?.individuellerRabattProzent === "number" && eingabe.individuellerRabattProzent > 0) {
    rabattKandidaten.push(eingabe.individuellerRabattProzent);
  }
  const aktionIstZusatzKaskade = Boolean(
    aktionsPreis
    && typeof aktionsPreis.prozent === "number"
    && aktionsPreis.prozent > 0
    && aktionsPreis.individuell === true
    && aktionsPreis.kombinationsModus === "zusaetzlich",
  );
  const aktionIstErsetzen = Boolean(
    aktionsPreis
    && typeof aktionsPreis.prozent === "number"
    && aktionsPreis.prozent >= 0
    && aktionsPreis.individuell === true
    && aktionsPreis.kombinationsModus === "ersetzen",
  );
  if (aktionsPreis && !aktionIstZusatzKaskade && !aktionIstErsetzen && typeof aktionsPreis.prozent === "number" && aktionsPreis.prozent > 0) {
    rabattKandidaten.push(aktionsPreis.prozent);
  }
  const maxRabatt = rabattKandidaten.length ? Math.max(...rabattKandidaten) : undefined;
  const effZusatz = aktionIstZusatzKaskade
    ? {
      prozent: aktionsPreis.prozent,
      ...(aktionsPreis.gueltigAb ? { gueltigAb: aktionsPreis.gueltigAb } : {}),
      gueltigBis: aktionsPreis.gueltigBis,
    }
    : eingabe?.zusatzrabatt;
  const effOverride = aktionIstErsetzen
    ? {
      ...(kundenOverride && istObjekt(kundenOverride) ? kundenOverride : {}),
      rabattProzent: 0,
      sonderrabattProzent: aktionsPreis.prozent,
      jahresrabattProzent: 0,
      ...(aktionsPreis.gueltigBis ? { rabattGueltigBis: aktionsPreis.gueltigBis } : {}),
    }
    : kundenOverride;
  const ergebnis = preisRechnen(effVersion, {
    ...eingabe,
    ...(aktionIstErsetzen ? { individuellerRabattProzent: 0, pilotrabatt: null } : (maxRabatt !== undefined ? { individuellerRabattProzent: maxRabatt } : {})),
    ...(effZusatz !== undefined ? { zusatzrabatt: effZusatz } : {}),
    ...(effOverride ? { override: effOverride } : {}),
  });
  const ovBefristet = Boolean(kundenOverride && (
    (kundenOverride.gueltigAb !== undefined && kundenOverride.gueltigAb !== null)
    || (kundenOverride.gueltigBis !== undefined && kundenOverride.gueltigBis !== null)
  ));
  const overrideWirksam = Boolean(
    kundenOverride && ((eingabe?.stichtag === undefined && !ovBefristet) || overrideImZeitraum(kundenOverride, eingabe?.stichtag)),
  );
  const quelle = overrideWirksam
    ? "kunden_override"
    : (aktionsPreis && typeof aktionsPreis.prozent === "number" ? "aktionspreis" : (hatBekannteVersion ? "listenpreis_vertragsversion" : "fallback_aktuell"));
  const rabatt = ergebnis.rabatt;
  const hatKaskade = Boolean(rabatt && "kaskade" in rabatt && rabatt.kaskade === true);
  const rabattBreakdown = rabatt
    ? {
      art: rabatt.art || null,
      prozent: rabatt.prozent,
      basisProzent: ("basisProzent" in rabatt ? rabatt.basisProzent : undefined) ?? rabatt.prozent,
      zusatzrabattProzent: ("zusatzrabattProzent" in rabatt ? rabatt.zusatzrabattProzent : undefined) ?? null,
      kaskade: hatKaskade,
      kombinationsModus: aktionIstErsetzen ? "ersetzen" : (aktionIstZusatzKaskade || hatKaskade ? "zusaetzlich" : "standard"),
      ...("schritte" in rabatt && Array.isArray(rabatt.schritte) ? { schritte: rabatt.schritte } : {}),
    }
    : null;
  return { quelle, unveraenderlich: false, ...(rabattBreakdown ? { rabattBreakdown } : {}), ...ergebnis };
}

/**
 * Zentraler async Server-Resolver (§ 24–§ 26): aktualisiert den validierten
 * In-Memory-Preiscache, liest den Mandanten-Override fail-closed über
 * `kundenOverrideLesen` und liefert das Ergebnis von `effektiverPreisAufloesen`.
 */
export async function vertragspreisAufloesen(store, {
  raum,
  mandantId,
  sitzung,
  versionId,
  rechnungsStand = null,
  aktionsPreis = null,
  eingabe,
}) {
  if (store && typeof store.get === "function") {
    await preisCacheAusStoreLaden(store);
  }
  let kundenOverride = null;
  if (store && typeof store.get === "function" && raum && mandantId && sitzung) {
    const ovRes = await kundenOverrideLesen(store, { raum, mandantId, sitzung });
    if (!ovRes.ok) {
      return { ok: false, status: ovRes.status || 403, code: ovRes.code || "FORBIDDEN", fehler: ovRes.fehler };
    }
    if (ovRes.vertrag && istObjekt(ovRes.vertrag.aktuell)) {
      kundenOverride = ovRes.vertrag.aktuell;
    }
  }
  const ergebnis = effektiverPreisAufloesen({
    versionId,
    rechnungsStand,
    kundenOverride,
    aktionsPreis,
    eingabe,
  });
  return { ok: true, hatOverride: Boolean(kundenOverride), ...ergebnis };
}

/** Rekursive Leck-Prüfung gegen vertrauliche Schlüssel & entfernte §18-Angebote. */
function snapshotLeckPruefen(obj) {
  const stapel = [obj];
  while (stapel.length) {
    const x = stapel.pop();
    if (!x || typeof x !== "object") continue;
    if (Array.isArray(x)) {
      for (const el of x) stapel.push(el);
      continue;
    }
    for (const [k, v] of Object.entries(x)) {
      if (PROTOTYP_SCHLUESSEL.has(k) || VERBOTENE_SNAPSHOT_SCHLUESSEL.has(k)) {
        throw new Error(`Snapshot-Leck erkannt (verbotener Schlüssel: ${k}).`);
      }
      if (typeof v === "string") {
        const lower = v.toLowerCase();
        for (const wort of VERBOTENE_ANGEBOT_BEGRIFFE) {
          if (lower.includes(wort)) throw new Error(`Snapshot-Leck erkannt (entferntes Angebot: ${wort}).`);
        }
      }
      if (v && typeof v === "object") stapel.push(v);
    }
  }
}

/* Z04 (CENTRIC-Produktentscheidungen.md): Diese 13 zurückgestellten Positionen werden weder im
   öffentlichen Preis-Snapshot noch auf der öffentlichen Website beworben, angeboten oder zur
   Buchung oder Abrechnung ausgewiesen (Freizeit und Sport war nie beauftragt). */
const Z04_INTERN = new Set([
  "gastronomie",
  "hotellerie",
  "einzelhandel",
  "reinigung",
  "veranstaltung",
  "freizeit_sport",
  "transport_verkehr",
  "feuerwehr",
  "krankentransport",
  "leitstellen",
  "rettungsdienst",
  "luftrettung",
  "komplexe_bos",
]);

/* Read-Only-Fassade: weder direkte Methodenaufrufe noch Set.prototype.clear.call(...) können Z04_INTERN verändern. */
export const Z04_ZURUECKGESTELLT = Object.freeze({
  get size() { return Z04_INTERN.size; },
  has: (v) => Z04_INTERN.has(v),
  keys: () => [...Z04_INTERN].values(),
  values: () => [...Z04_INTERN].values(),
  entries: () => [...Z04_INTERN].map((v) => [v, v]).values(),
  forEach: (cb, thisArg) => { [...Z04_INTERN].forEach((v) => cb.call(thisArg, v, v, Z04_ZURUECKGESTELLT)); },
  [Symbol.iterator]: () => [...Z04_INTERN].values(),
});

const normZ04Id = (v) => (typeof v === "string" ? v.trim().toLowerCase() : "");
const istZ04Id = (v) => {
  const n = normZ04Id(v);
  return n !== "" && Z04_INTERN.has(n);
};

function blockierteZ04IdsAusAliasen(paketAliase) {
  const blockiert = new Set(Z04_INTERN);
  if (!istObjekt(paketAliase)) return blockiert;
  const paare = Object.entries(paketAliase)
    .filter(([, ziel]) => typeof ziel === "string")
    .map(([quelle, ziel]) => [normZ04Id(quelle), normZ04Id(ziel)])
    .filter(([q, z]) => q !== "" && z !== "");
  let geaendert = true;
  while (geaendert) {
    geaendert = false;
    for (const [q, z] of paare) {
      const qBlock = blockiert.has(q);
      const zBlock = blockiert.has(z);
      if (qBlock && !zBlock) {
        blockiert.add(z);
        geaendert = true;
      } else if (zBlock && !qBlock) {
        blockiert.add(q);
        geaendert = true;
      }
    }
  }
  return blockiert;
}

/** Filtert die 13 zurückgestellten Z04-Positionen (inkl. Normalisierung & Alias-Verweisen) aus `{ liste }`. */
export function z04Filtern(pakete) {
  return pakete && Array.isArray(pakete.liste)
    ? {
      ...pakete,
      liste: pakete.liste.filter((p) => (
        p && typeof p === "object"
        && !istZ04Id(p.id)
        && !istZ04Id(p.aliasVon)
        && !istZ04Id(p.aliasFuer)
      )),
    }
    : pakete;
}

/**
 * Normalisiert `pakete` (Array, `{ liste: [...] }` oder flache Map `{ [id]: preis }`) fail-closed
 * zu einer Map für `oeffentlichenSnapshotErstellen`. Filtert Z04 inkl. `aliasVon`/`aliasFuer` vor dem Mapping.
 * @param {any} pakete
 */
export function snapshotPaketeMapErstellen(pakete) {
  if (pakete === undefined || pakete === null) return {};
  const liste = Array.isArray(pakete)
    ? pakete
    : (istObjekt(pakete) && Array.isArray(pakete.liste) ? pakete.liste : null);
  if (liste !== null) {
    return Object.fromEntries(
      z04Filtern({ liste }).liste
        .filter((p) => p && typeof p.id === "string" && p.id.trim() !== ""
          && typeof p.preis === "number" && Number.isFinite(p.preis) && p.preis >= 0)
        .map((p) => [p.id, p.preis]),
    );
  }
  if (!istObjekt(pakete)) {
    throw new Error("Snapshot ungültig: pakete hat kein unterstütztes Format.");
  }
  const ergebnis = {};
  for (const [id, preis] of Object.entries(pakete)) {
    if (typeof preis !== "number" || !Number.isFinite(preis) || preis < 0) {
      throw new Error(`Snapshot ungültig: Paketpreis für "${id}" muss eine endliche Zahl >= 0 sein.`);
    }
    ergebnis[id] = preis;
  }
  return ergebnis;
}

/**
 * Erstellt einen allowlist-gefilterten, leckgeprüften öffentlichen Preis-Snapshot (§ 27).
 * @param {any} versionDaten
 */
export function oeffentlichenSnapshotErstellen(versionDaten) {
  const v = versionDaten && istObjekt(versionDaten) ? versionDaten : PREISVERSIONEN[AKTUELLE_PREISVERSION];
  if (hatOffenesBuchungsGate(v)) {
    throw new Error("Snapshot abgelehnt: buchungAktiv/buchung_aktiv muss false bleiben (Gate geschlossen).");
  }
  const standardTarife = (Array.isArray(v.tarife) ? v.tarife : [])
    .filter((t) => t && t.id !== "individual")
    .map((t) => ({
      id: t.id,
      name: t.name,
      grund: t.grund,
      ...(typeof t.grundCent === "number" ? { grundCent: t.grundCent } : { grundCent: Math.round(t.grund * 100) }),
      maxMitarbeiter: t.maxMitarbeiter ?? null,
      wachstumsschutzToleranzProzent: t.wachstumsschutzToleranzProzent ?? null,
      wachstumsschutzMaxMitarbeiter: t.wachstumsschutzMaxMitarbeiter ?? null,
      planerInklusive: t.planerInklusive ?? null,
      standorteInklusive: t.standorteInklusive ?? null,
      kostenloseBetriebsleiter: t.kostenloseBetriebsleiter ?? 0,
      paketeInklusive: t.paketeInklusive ?? 0,
      standortuebergreifend: t.standortuebergreifend === true,
      testTage: t.testTage ?? 30,
      wachstumsschutzTage: t.wachstumsschutzTage ?? 69,
      selbsteinrichtungKostenlos: t.selbsteinrichtungKostenlos !== false,
    }));

  const blockierteZ04 = blockierteZ04IdsAusAliasen(v.paketAliase);
  const pakete = v.pakete && istObjekt(v.pakete)
    ? Object.entries(v.pakete)
      .filter(([id]) => !blockierteZ04.has(normZ04Id(id)))
      .map(([id, preis]) => ({ id, preis }))
    : [];

  const intelligence = (Array.isArray(v.intelligence) ? v.intelligence : []).map((t) => {
    if (t && t.apiBudget !== undefined && t.apiBudget !== null && !istErlaubtesBe02IntelligenceBudget(t)) {
      throw new Error("Snapshot abgelehnt: apiBudget muss null bleiben (Gate geschlossen).");
    }
    return {
      id: t.id,
      name: t.name,
      ...(t.kurz ? { kurz: t.kurz } : {}),
      preis: t.preis,
      einheiten: t.einheiten ?? t.credits ?? null,
      credits: t.credits ?? null,
      ...(t.abPreis ? { abPreis: true } : {}),
      ...(t.aufAnfrage ? { aufAnfrage: true } : {}),
    };
  });
  if (v.creditZusatzpaket && istObjekt(v.creditZusatzpaket)
    && v.creditZusatzpaket.apiBudgetErhoehung !== undefined && v.creditZusatzpaket.apiBudgetErhoehung !== null
    && !istErlaubteBe02ZusatzErhoehung(v.creditZusatzpaket)) {
    throw new Error("Snapshot abgelehnt: apiBudgetErhoehung muss null bleiben (Gate geschlossen).");
  }
  if (Array.isArray(v.creditNachbuchungen)) {
    for (const nb of v.creditNachbuchungen) {
      if (nb && nb.apiBudget !== undefined && nb.apiBudget !== null && !istErlaubtesBe02NachbuchungsBudget(nb)) {
        throw new Error("Snapshot abgelehnt: apiBudget muss null bleiben (Gate geschlossen).");
      }
    }
  }

  const snapshot = {
    version: String(v.id || AKTUELLE_PREISVERSION),
    gueltigAb: String(v.gueltigAb || AKTUELLE_PREISVERSION),
    tarife: standardTarife,
    individual: { ...INDIVIDUAL_PUBLIC },
    pakete,
    zusatzPlaner: v.zusatzPlaner ?? null,
    zusatzStandort: v.zusatzStandort ?? null,
    zusatzBetriebsleiter: v.zusatzBetriebsleiter ?? null,
    standortStaffel: Array.isArray(v.standortStaffel) ? v.standortStaffel : [],
    intelligence,
    creditZusatzpaket: v.creditZusatzpaket
      ? {
          einheiten: v.creditZusatzpaket.einheiten ?? v.creditZusatzpaket.credits,
          credits: v.creditZusatzpaket.credits,
          preis: v.creditZusatzpaket.preis,
        }
      : null,
    creditNachbuchungen: Array.isArray(v.creditNachbuchungen)
      ? v.creditNachbuchungen.map((n) => ({ id: n.id, einheiten: n.einheiten, credits: n.credits, preis: n.preis }))
      : [],
    intelligenceWarnstufen: Array.isArray(v.intelligenceWarnstufen) ? [...v.intelligenceWarnstufen] : [],
    rabatte: v.rabatte
      ? {
          jahresvorauszahlungProzent: v.rabatte.jahresvorauszahlungProzent,
          pilot: v.rabatte.pilot ? { prozent: v.rabatte.pilot.prozent, monate: v.rabatte.pilot.monate } : null,
          kumulierbar: false,
        }
      : null,
    addons: v.addons && istObjekt(v.addons)
      ? Object.fromEntries(Object.entries(v.addons).map(([aid, a]) => [aid, {
          id: a.id, name: a.name, preis: a.preis ?? null,
          ...(a.abPreis ? { abPreis: true } : {}),
          ...(a.nachAngebot ? { nachAngebot: true } : {}),
          ...(a.intervall ? { intervall: a.intervall } : {}),
        }]))
      : {},
    support: Array.isArray(v.support)
      ? v.support.map((s) => {
          if (hatOffenesBuchungsGate(s)) {
            throw new Error("Snapshot abgelehnt: buchungAktiv/buchung_aktiv muss false bleiben (Gate geschlossen).");
          }
          if (s && istPrioritySupportId(s.id) && s.aktiv !== undefined && s.aktiv !== false) {
            throw new Error("Snapshot abgelehnt: Priority-Support-Gate ist geschlossen.");
          }
          return {
            id: s.id,
            name: s.name,
            preis: s.preis,
            reaktionsziel: s.reaktionsziel,
            aktiv: istPrioritySupportId(s.id) ? false : s.aktiv === true,
          };
        })
      : [],
    einrichtung: v.einrichtung && istObjekt(v.einrichtung)
      ? Object.fromEntries(Object.entries(v.einrichtung).filter(([, ev]) => ev === null || typeof ev === "number" || typeof ev === "string"))
      : null,
    services: Array.isArray(v.services)
      ? v.services.map((sv) => ({
          id: sv.id, name: sv.name, preis: sv.preis ?? null,
          ...(sv.abPreis !== undefined ? { abPreis: sv.abPreis } : {}),
          ...(sv.einheit ? { einheit: sv.einheit } : {}),
          ...(sv.zusatz ? { zusatz: sv.zusatz } : {}),
          ...(sv.nachAngebot ? { nachAngebot: true } : {}),
        }))
      : [],
    testbetrieb: v.testbetrieb ? { ...v.testbetrieb } : null,
    individuellAb: v.individuellAb ? { ...v.individuellAb } : null,
    buchungAktiv: false,
  };

  if (!snapshot.tarife.length || snapshot.tarife.some((t) => typeof t.grund !== "number" || t.grund <= 0)) {
    throw new Error("Snapshot ungültig: leere oder Null-Tarife sind unzulässig.");
  }
  snapshotLeckPruefen(snapshot);
  return JSON.parse(JSON.stringify(snapshot));
}

/**
 * Erstellt die verbindliche Auswirkungsübersicht vor einer Veröffentlichung (§ 26).
 * @param {any} store
 * @param {string} versionId
 * @param {{ mandanten?: any[], stichtag?: string }} [optionen]
 */
export async function auswirkungsUebersicht(store, versionId, { mandanten = [], stichtag } = {}) {
  const versionen = (await store.get(PREISVERWALTUNG_VERSIONEN_KEY, { type: "json" })) || {};
  const ziel = Object.hasOwn(versionen, versionId) ? versionen[versionId].daten : (Object.hasOwn(PREISVERSIONEN, versionId) ? PREISVERSIONEN[versionId] : null);
  if (!ziel) throw new Error(`Unbekannte Preisversion: ${versionId}`);

  const aktivInfo = await store.get(PREISVERWALTUNG_AKTIV_KEY, { type: "json" });
  let alt;
  if (aktivInfo === null || aktivInfo === undefined) {
    alt = PREISVERSIONEN[AKTUELLE_PREISVERSION];
  } else {
    if (typeof aktivInfo !== "object" || Array.isArray(aktivInfo) || typeof aktivInfo.versionId !== "string" || !aktivInfo.versionId) {
      throw new Error("Ungültige aktive Preisversion im Speicher.");
    }
    alt = Object.hasOwn(versionen, aktivInfo.versionId)
      ? versionen[aktivInfo.versionId].daten
      : (Object.hasOwn(PREISVERSIONEN, aktivInfo.versionId) ? PREISVERSIONEN[aktivInfo.versionId] : null);
    if (!alt) throw new Error(`Unbekannte aktive Preisversion: ${aktivInfo.versionId}`);
  }

  const vergleiche = [];
  const diffEintrag = (produkt, a, n) => {
    if (a === n) return;
    const diffEuro = typeof a === "number" && typeof n === "number" ? rundeCent(n - a) : null;
    const diffProzent = typeof a === "number" && a > 0 && typeof n === "number" ? rundeCent(((n - a) / a) * 100) : null;
    vergleiche.push({ produkt, alt: a ?? null, neu: n ?? null, diffEuro, diffProzent });
  };
  const altTarifMap = new Map((alt.tarife || []).map((t) => [t.id, t]));
  const neuTarifMap = new Map((ziel.tarife || []).map((t) => [t.id, t]));
  for (const id of new Set([...altTarifMap.keys(), ...neuTarifMap.keys()])) {
    diffEintrag(`tarif:${id}`, altTarifMap.get(id)?.grund ?? null, neuTarifMap.get(id)?.grund ?? null);
  }
  const altPak = alt.pakete || {};
  const neuPak = ziel.pakete || {};
  for (const id of new Set([...Object.keys(altPak), ...Object.keys(neuPak)])) {
    diffEintrag(`paket:${id}`, Object.hasOwn(altPak, id) ? altPak[id] : null, Object.hasOwn(neuPak, id) ? neuPak[id] : null);
  }
  for (const key of ["zusatzPlaner", "zusatzStandort", "zusatzBetriebsleiter"]) {
    diffEintrag(key, typeof alt[key] === "number" ? alt[key] : null, typeof ziel[key] === "number" ? ziel[key] : null);
  }
  const altAdd = alt.addons || {};
  const neuAdd = ziel.addons || {};
  for (const id of new Set([...Object.keys(altAdd), ...Object.keys(neuAdd)])) {
    diffEintrag(`addon:${id}`, altAdd[id]?.preis ?? null, neuAdd[id]?.preis ?? null);
  }
  const altSup = new Map((alt.support || []).map((s) => [s.id, s]));
  const neuSup = new Map((ziel.support || []).map((s) => [s.id, s]));
  for (const id of new Set([...altSup.keys(), ...neuSup.keys()])) {
    diffEintrag(`support:${id}`, altSup.get(id)?.preis ?? null, neuSup.get(id)?.preis ?? null);
  }
  const altInt = new Map((alt.intelligence || []).map((s) => [s.id, s]));
  const neuInt = new Map((ziel.intelligence || []).map((s) => [s.id, s]));
  for (const id of new Set([...altInt.keys(), ...neuInt.keys()])) {
    diffEintrag(`intelligence:${id}`, altInt.get(id)?.preis ?? null, neuInt.get(id)?.preis ?? null);
  }

  let unveraenderteSondervertraege = 0;
  let potenziellBetroffeneBestandskunden = 0;
  let neukundenAnzahl = 0;
  let bestandskundenAnzahl = 0;
  let altbestandAbgeleitetAnzahl = 0;
  let umsatzAuswirkungMonatEuro = 0;
  for (const m of Array.isArray(mandanten) ? mandanten : []) {
    if (!m || typeof m !== "object") continue;
    const nk = neukundenStatusBestimmen(m.mandant || m, stichtag);
    if (nk.istNeukunde) neukundenAnzahl++;
    else bestandskundenAnzahl++;
    if (nk.altbestand) altbestandAbgeleitetAnzahl++;
    if (m.sondervertrag || m.override) {
      unveraenderteSondervertraege++;
      continue;
    }
    const a = altTarifMap.get(m.tarif)?.grund ?? 0;
    const n = neuTarifMap.get(m.tarif)?.grund ?? a;
    if (a !== n) {
      potenziellBetroffeneBestandskunden++;
      umsatzAuswirkungMonatEuro = rundeCent(umsatzAuswirkungMonatEuro + (n - a));
    }
  }

  return {
    versionId,
    betroffeneProdukte: vergleiche.map((v) => v.produkt),
    vergleiche,
    betroffeneNeukunden: "alle künftigen Neukunden ab Gültigkeitsdatum",
    neukundenAnzahl,
    bestandskundenAnzahl,
    altbestandAbgeleitetAnzahl,
    potenziellBetroffeneBestandskunden,
    unveraenderteSondervertraege,
    umsatzAuswirkungMonatEuro,
    hinweis: "Keine automatische Änderung bestehender Verträge.",
  };
}

/**
 * Persistiert `mandant.istNeukunde` (strikt boolean, Betreiber-only + frischer 2FA-Code,
 * atomar unter Raumsperre + SHA-256-Audit-Kette; Rollback von `kern:<raum>` bei Audit-Fehler).
 */
export async function mandantNeukundeSetzen(store, {
  raum,
  mandantId,
  istNeukunde,
  begruendung = "",
  sitzung,
  jetzt = new Date().toISOString(),
  stichtag,
  zweifaktorCode,
  k = "preisverwaltung-neukunde",
  faktorPruefFn = null,
}) {
  if (!sitzung || sitzung.rolle !== "betreiber") {
    return { ok: false, status: 403, code: "FORBIDDEN", fehler: "Nur Betreiber dürfen den Neukundenstatus ändern." };
  }
  if (typeof istNeukunde !== "boolean") {
    return { ok: false, status: 422, code: "NEUKUNDE_UNGUELTIG", fehler: "istNeukunde muss ein Wahrheitswert (boolean) sein." };
  }
  if (!SCHLUESSEL_TEIL.test(String(raum || "")) || !SCHLUESSEL_TEIL.test(String(mandantId || ""))
    || String(raum).includes("..") || String(mandantId).includes("..") || raum === "." || mandantId === ".") {
    return { ok: false, status: 422, code: "ANGABE_UNGUELTIG", fehler: "Ungültiger Raum oder mandantId." };
  }
  const pruefer = typeof faktorPruefFn === "function"
    ? faktorPruefFn
    : (await import("./betreiber-zweifaktor.mjs")).betreiberFaktorFrisch;
  const faktor = await pruefer({ store, k, sitzung, code: zweifaktorCode });
  if (faktor && faktor.antwort) {
    return { ok: false, status: faktor.antwort.status, code: "ZWEIFAKTOR_ERFORDERLICH", antwort: faktor.antwort };
  }
  if (!faktor || faktor.aktiv !== true) {
    return { ok: false, status: 403, code: "ZWEIFAKTOR_ERFORDERLICH", fehler: "Zweiter Faktor ist nicht aktiv oder nicht frisch." };
  }

  return preisverwaltungSerialisiert(() => unterRaumsperre(raum, async () => {
    const gelesen = await bestandLesenStreng(store, raum);
    if (!gelesen || !gelesen.bestand || !Array.isArray(gelesen.bestand.mandanten)) {
      return { ok: false, status: 404, code: "RAUM_NICHT_GEFUNDEN", fehler: "Mandantenraum nicht gefunden." };
    }
    const idx = gelesen.bestand.mandanten.findIndex((m) => m && typeof m === "object" && m.id === mandantId);
    if (idx < 0) {
      return { ok: false, status: 404, code: "MANDANT_NICHT_GEFUNDEN", fehler: "Mandant nicht gefunden." };
    }
    const globalHistRoh = await store.get(PREISVERWALTUNG_HISTORIE_KEY, { type: "json" });
    if (globalHistRoh !== null && globalHistRoh !== undefined) {
      const globalCheck = preisverwaltungHistoriePruefen(globalHistRoh);
      if (!globalCheck.ok) {
        throw new Error(
          globalCheck.fehlerIndex === -1
            ? "Audit-Kette ist beschädigt (fail-closed)."
            : `Audit-Kette ist beschädigt an Eintrag ${globalCheck.fehlerIndex} (fail-closed).`,
        );
      }
    }
    const vorherMandant = gelesen.bestand.mandanten[idx];
    const vorherWert = typeof vorherMandant.istNeukunde === "boolean" ? vorherMandant.istNeukunde : null;
    const aktualisiertMandant = { ...vorherMandant, istNeukunde };
    const neuBestand = {
      ...gelesen.bestand,
      mandanten: gelesen.bestand.mandanten.map((m, i) => (i === idx ? aktualisiertMandant : m)),
    };
    const akteur = betreiberAkteurHash(sitzung);
    const geschrieben = await bestandSchreiben(store, raum, neuBestand, { erwarteterStand: gelesen.stand, durch: akteur });
    if (!geschrieben || geschrieben.ok === false) {
      return { ok: false, status: 409, code: "STAND_KONFLIKT", fehler: "Bestand wurde parallel geändert; bitte erneut versuchen." };
    }
    try {
      await historieAnhaengen(
        store,
        "mandant_neukunde_gesetzt",
        { raum, mandantId, vorher: vorherWert, istNeukunde, begruendung: String(begruendung || "").slice(0, 500), bearbeiter: akteur },
        jetzt,
      );
    } catch (err) {
      let rbErr = null;
      try {
        const rbRes = await bestandSchreiben(store, raum, gelesen.bestand, { erwarteterStand: geschrieben.stand, durch: akteur });
        if (!rbRes || rbRes.ok === false) {
          rbErr = new Error(`Rollback von kern:${raum} lieferte Standkonflikt.`);
        }
      } catch (e) {
        rbErr = e;
      }
      if (rbErr) {
        const prim = err instanceof Error ? err.message : String(err);
        const rb = rbErr instanceof Error ? rbErr.message : String(rbErr);
        throw new AggregateError(
          [err, rbErr],
          `Audit-Kette fehlgeschlagen (${prim}); Rollback von kern:${raum} ebenfalls fehlgeschlagen (${rb}) — manuelle Konsistenzprüfung erforderlich.`,
        );
      }
      throw err;
    }
    return {
      ok: true,
      raum,
      mandantId,
      istNeukunde,
      neukundenStatus: neukundenStatusBestimmen(aktualisiertMandant, stichtag),
      aktualisiertAm: String(jetzt),
    };
  }));
}

/**
 * Veröffentlicht eine freigegebene Preisversion (Betreiber-only + frischer 2FA-Code!).
 * Bei `gueltigAb > heute` -> Zustand "geplant" (alte Version bleibt bis dahin aktiv!).
 */
export async function preisversionVeroeffentlichen(store, {
  versionId,
  sitzung,
  zweifaktorCode,
  k = "preisverwaltung-publish",
  jetzt = new Date().toISOString(),
  gueltigAb,
  faktorPruefFn = null,
}) {
  if (!sitzung || sitzung.rolle !== "betreiber") {
    return { ok: false, status: 403, code: "FORBIDDEN", fehler: "Nur Betreiber dürfen Preisversionen veröffentlichen." };
  }
  const pruefer = typeof faktorPruefFn === "function"
    ? faktorPruefFn
    : (await import("./betreiber-zweifaktor.mjs")).betreiberFaktorFrisch;
  const faktor = await pruefer({ store, k, sitzung, code: zweifaktorCode });
  if (faktor && faktor.antwort) {
    return {
      ok: false,
      status: faktor.antwort.status,
      code: "ZWEIFAKTOR_ERFORDERLICH",
      fehler: "Veröffentlichung erfordert einen frischen zweiten Faktor.",
      antwort: faktor.antwort,
    };
  }

  const versionen = (await store.get(PREISVERWALTUNG_VERSIONEN_KEY, { type: "json" })) || {};
  if (!Object.hasOwn(versionen, versionId)) {
    return { ok: false, status: 404, code: "VERSION_NICHT_GEFUNDEN", fehler: "Preisversion nicht gefunden." };
  }
  const v = versionen[versionId];
  const vonStatus = v.status;
  if (vonStatus !== "freigegeben" && vonStatus !== "geplant") {
    return { ok: false, status: 409, code: "NICHT_FREIGEGEBEN", fehler: `Nur freigegebene oder geplante Versionen dürfen veröffentlicht werden (aktuell: ${vonStatus}).` };
  }
  const effGueltigAb = gueltigAb || v.gueltigAb;
  if (!datumGueltig(effGueltigAb)) {
    return { ok: false, status: 422, code: "DATUM_UNGUELTIG", fehler: "gueltigAb ungültig." };
  }

  const heute = String(jetzt).slice(0, 10);
  const bearbeiter = betreiberAkteurHash(sitzung);

  /* Zukünftiges Gültigkeitsdatum -> Zustand "geplant"; aktive Version & Snapshot bleiben unverändert! */
  if (effGueltigAb > heute) {
    if (vonStatus === "geplant") {
      return { ok: false, status: 409, code: "NOCH_NICHT_FAELLIG", fehler: `Version ist erst ab ${effGueltigAb} fällig (heute: ${heute}).` };
    }
    v.status = "geplant";
    v.gueltigAb = effGueltigAb;
    v.historie = [...(Array.isArray(v.historie) ? v.historie : []), { zeit: String(jetzt), von: vonStatus, zu: "geplant", bearbeiter, gueltigAb: effGueltigAb }];
    versionen[versionId] = v;
    await store.setJSON(PREISVERWALTUNG_VERSIONEN_KEY, versionen);
    const aktivStand = (await store.get(PREISVERWALTUNG_AKTIV_KEY, { type: "json" })) || { versionId: null, geplant: [] };
    const geplant = Array.isArray(aktivStand.geplant) ? aktivStand.geplant.filter((g) => g.versionId !== versionId) : [];
    geplant.push({ versionId, gueltigAb: effGueltigAb });
    await store.setJSON(PREISVERWALTUNG_AKTIV_KEY, { ...aktivStand, geplant });
    await historieAnhaengen(store, "version_geplant", { versionId, gueltigAb: effGueltigAb, bearbeiter }, jetzt);
    return { ok: true, status: "geplant", gueltigAb: effGueltigAb, version: v };
  }

  /* Sofort aktivieren (aus "freigegeben" oder fällig gewordenem "geplant"): Snapshot validieren, Fallback sichern, dann atomar setzen. */
  const neuerSnapshot = oeffentlichenSnapshotErstellen({ ...v.daten, id: versionId, gueltigAb: effGueltigAb });
  const alterSnapshot = await store.get(PREISVERWALTUNG_SNAPSHOT_PUBLIC_KEY, { type: "json" }).catch(() => null);
  if (alterSnapshot) {
    await store.setJSON(PREISVERWALTUNG_SNAPSHOT_FALLBACK_KEY, alterSnapshot);
  }
  await store.setJSON(PREISVERWALTUNG_SNAPSHOT_PUBLIC_KEY, neuerSnapshot);

  for (const [otherId, other] of Object.entries(versionen)) {
    if (otherId !== versionId && other && other.status === "aktiv") {
      other.status = "abgeloest";
      other.historie = [...(Array.isArray(other.historie) ? other.historie : []), { zeit: String(jetzt), von: "aktiv", zu: "abgeloest", bearbeiter }];
    }
  }
  v.status = "aktiv";
  v.gueltigAb = effGueltigAb;
  v.historie = [...(Array.isArray(v.historie) ? v.historie : []), { zeit: String(jetzt), von: vonStatus, zu: "aktiv", bearbeiter, gueltigAb: effGueltigAb }];
  versionen[versionId] = v;
  await store.setJSON(PREISVERWALTUNG_VERSIONEN_KEY, versionen);
  const aktivStand = (await store.get(PREISVERWALTUNG_AKTIV_KEY, { type: "json" })) || { geplant: [] };
  await store.setJSON(PREISVERWALTUNG_AKTIV_KEY, {
    versionId,
    gueltigAb: effGueltigAb,
    aktualisiertAm: String(jetzt),
    geplant: (Array.isArray(aktivStand.geplant) ? aktivStand.geplant : []).filter((g) => g.versionId !== versionId),
  });
  await historieAnhaengen(store, "version_veroeffentlicht", { versionId, gueltigAb: effGueltigAb, bearbeiter }, jetzt);
  cacheZuruecksetzen();
  return { ok: true, status: "aktiv", gueltigAb: effGueltigAb, snapshot: neuerSnapshot, version: v };
}

/**
 * Aktiviert fällige "geplant"-Preisversionen idempotent ab `gueltigAb` (§ 26 / L-P1-03).
 * Aufrufer (z. B. `preisversionAktivierungLauf`) serialisieren über `preisverwaltungSerialisiert`.
 * Bereits aktive Versionen werden nie doppelt aktiviert; kein automatischer Wechsel bestehender Verträge.
 */
export async function geplantePreisversionenAktivieren(store, {
  jetzt = new Date().toISOString(),
  heute = null,
  akteur = "system-scheduler",
} = {}) {
  const jetztDatum = new Date(jetzt);
  const effHeute = typeof heute === "string" && datumGueltig(heute)
    ? heute
    : (!Number.isNaN(jetztDatum.getTime()) ? heuteBerlin(jetztDatum) : heuteBerlin());
  if (!datumGueltig(effHeute)) {
    return { ok: false, fehler: "Ungültiges Stichtagsdatum.", aktiviert: [], uebersprungen: [] };
  }
  const versionenRoh = await store.get(PREISVERWALTUNG_VERSIONEN_KEY, { type: "json" });
  if (versionenRoh === null || versionenRoh === undefined) {
    return { ok: true, heute: effHeute, aktiviert: [], uebersprungen: [], unveraendert: true };
  }
  if (!istObjekt(versionenRoh)) {
    return { ok: false, fehler: "Preisversionsspeicher ist beschädigt (fail-closed).", aktiviert: [], uebersprungen: [] };
  }
  /* Mittel 8: Audit-Kette vor JEDER Schreiboperation validieren (fail-closed). */
  const histVor = await store.get(PREISVERWALTUNG_HISTORIE_KEY, { type: "json" });
  if (histVor !== null && histVor !== undefined) {
    const check = preisverwaltungHistoriePruefen(histVor);
    if (!check.ok) {
      return { ok: false, fehler: `Audit-Kette ist beschädigt an Eintrag ${check.fehlerIndex} (fail-closed).`, aktiviert: [], uebersprungen: [] };
    }
  }
  const versionen = { ...versionenRoh };
  const faellig = Object.entries(versionen)
    .filter(([, v]) => v && v.status === "geplant" && datumGueltig(v.gueltigAb) && v.gueltigAb <= effHeute)
    .sort(([idA, a], [idB, b]) => a.gueltigAb.localeCompare(b.gueltigAb) || idA.localeCompare(idB));

  if (!faellig.length) {
    return { ok: true, heute: effHeute, aktiviert: [], uebersprungen: [], unveraendert: true };
  }

  const aktiviert = [];
  const uebersprungen = [];
  let geaendert = false;
  try {
    for (const [versionId, eintrag] of faellig) {
      if (!eintrag || eintrag.status !== "geplant") continue;
      let neuerSnapshot;
      try {
        neuerSnapshot = oeffentlichenSnapshotErstellen({ ...eintrag.daten, id: versionId, gueltigAb: eintrag.gueltigAb });
      } catch (e) {
        uebersprungen.push({ versionId, grund: e instanceof Error ? e.message : "Snapshot ungültig." });
        continue;
      }
      const alterSnapshot = await store.get(PREISVERWALTUNG_SNAPSHOT_PUBLIC_KEY, { type: "json" }).catch(() => null);
      const alterAktiv = await store.get(PREISVERWALTUNG_AKTIV_KEY, { type: "json" }).catch(() => null);
      const vorVersionen = JSON.parse(JSON.stringify(versionen));

      for (const [otherId, other] of Object.entries(versionen)) {
        if (otherId !== versionId && other && other.status === "aktiv") {
          versionen[otherId] = {
            ...other,
            status: "abgeloest",
            historie: [...(Array.isArray(other.historie) ? other.historie : []), { zeit: String(jetzt), von: "aktiv", zu: "abgeloest", bearbeiter: akteur }],
          };
        }
      }
      versionen[versionId] = {
        ...eintrag,
        status: "aktiv",
        historie: [...(Array.isArray(eintrag.historie) ? eintrag.historie : []), { zeit: String(jetzt), von: "geplant", zu: "aktiv", bearbeiter: akteur, gueltigAb: eintrag.gueltigAb }],
      };
      const aktivStand = alterAktiv || { geplant: [] };
      const neuAktiv = {
        versionId,
        gueltigAb: eintrag.gueltigAb,
        aktualisiertAm: String(jetzt),
        geplant: (Array.isArray(aktivStand.geplant) ? aktivStand.geplant : []).filter((g) => g && g.versionId !== versionId),
      };

      geaendert = true;
      try {
        if (alterSnapshot) {
          await store.setJSON(PREISVERWALTUNG_SNAPSHOT_FALLBACK_KEY, alterSnapshot);
        }
        await store.setJSON(PREISVERWALTUNG_VERSIONEN_KEY, versionen);
        await store.setJSON(PREISVERWALTUNG_AKTIV_KEY, neuAktiv);
        await store.setJSON(PREISVERWALTUNG_SNAPSHOT_PUBLIC_KEY, neuerSnapshot);
        await historieAnhaengen(store, "version_geplant_aktiviert", { versionId, gueltigAb: eintrag.gueltigAb, bearbeiter: akteur }, jetzt);
        aktiviert.push({ versionId, gueltigAb: eintrag.gueltigAb });
      } catch (err) {
        /* Best-effort Rollback auf den vorherigen konsistenten Zustand */
        await store.setJSON(PREISVERWALTUNG_VERSIONEN_KEY, vorVersionen).catch(() => {});
        if (alterAktiv !== null && alterAktiv !== undefined) {
          await store.setJSON(PREISVERWALTUNG_AKTIV_KEY, alterAktiv).catch(() => {});
        } else {
          await store.delete?.(PREISVERWALTUNG_AKTIV_KEY).catch?.(() => {});
        }
        if (alterSnapshot !== null && alterSnapshot !== undefined) {
          await store.setJSON(PREISVERWALTUNG_SNAPSHOT_PUBLIC_KEY, alterSnapshot).catch(() => {});
        } else {
          await store.delete?.(PREISVERWALTUNG_SNAPSHOT_PUBLIC_KEY).catch?.(() => {});
        }
        throw err;
      }
    }
  } finally {
    if (geaendert) cacheZuruecksetzen();
  }
  return { ok: true, heute: effHeute, aktiviert, uebersprungen, unveraendert: aktiviert.length === 0 };
}

/**
 * Serialisierte, fehlerfeste Hülle für den täglichen Scheduler-Hook (`server.mjs`).
 * Wirft niemals; meldet Fehler strukturiert zurück.
 */
export async function preisversionAktivierungLauf(store, optionen = {}) {
  try {
    return await preisverwaltungSerialisiert(() => geplantePreisversionenAktivieren(store, optionen));
  } catch (e) {
    return { ok: false, fehler: e instanceof Error ? e.message : String(e), aktiviert: [], uebersprungen: [] };
  }
}

function snapshotProjizieren(snap) {
  if (!istObjekt(snap) || hatOffenesBuchungsGate(snap)) return null;
  if (Array.isArray(snap.support) && snap.support.some((s) => hatOffenesBuchungsGate(s) || (s && istPrioritySupportId(s.id) && s.aktiv !== undefined && s.aktiv !== false))) {
    return null;
  }
  if (!Array.isArray(snap.tarife) || snap.tarife.length === 0) return null;
  if (snap.tarife.some((t) => !t || typeof t.grund !== "number" || !Number.isFinite(t.grund) || t.grund <= 0)) return null;
  try {
    snapshotLeckPruefen(snap);
    const paketeMap = snapshotPaketeMapErstellen(snap.pakete);
    return oeffentlichenSnapshotErstellen({
      ...snap,
      id: snap.version || snap.id || AKTUELLE_PREISVERSION,
      pakete: paketeMap,
    });
  } catch {
    return null;
  }
}

/**
 * Liest den validierten öffentlichen Preis-Snapshot mit Fail-Safe-Fallback (§ 27).
 * Projiziert jeden gelesenen Stand erneut durch die Allowlist (`oeffentlichenSnapshotErstellen`).
 * Niemals 0 €, niemals Teil-/Fantasiepreise, niemals Leaks!
 */
export async function oeffentlichenSnapshotLesen(store) {
  if (store && typeof store.get === "function") {
    try {
      const pub = await store.get(PREISVERWALTUNG_SNAPSHOT_PUBLIC_KEY, { type: "json" });
      const proj = snapshotProjizieren(pub);
      if (proj) return { ok: true, quelle: "public", snapshot: { ...proj, buchungAktiv: false } };
    } catch { /* fallback */ }
    try {
      const fb = await store.get(PREISVERWALTUNG_SNAPSHOT_FALLBACK_KEY, { type: "json" });
      const proj = snapshotProjizieren(fb);
      if (proj) return { ok: true, quelle: "fallback", snapshot: { ...proj, buchungAktiv: false } };
    } catch { /* static fallback */ }
  }
  const statisch = websitePreise(AKTUELLE_PREISVERSION);
  return {
    ok: true,
    quelle: "statisch_2027",
    snapshot: { ...statisch, pakete: z04Filtern(statisch.pakete), buchungAktiv: false },
  };
}
