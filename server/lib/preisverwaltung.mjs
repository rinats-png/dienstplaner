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

import { createHash } from "node:crypto";
import {
  AKTUELLE_PREISVERSION,
  PREISVERSIONEN,
  PREISVERSION_2027,
  datumGueltig,
  preisRechnen,
  websitePreise,
} from "./preise.mjs";

export const PREISVERWALTUNG_VERSIONEN_KEY = "preisverwaltung:versionen";
export const PREISVERWALTUNG_AKTIV_KEY = "preisverwaltung:aktiv";
export const PREISVERWALTUNG_SNAPSHOT_PUBLIC_KEY = "preisverwaltung:snapshot:public";
export const PREISVERWALTUNG_SNAPSHOT_FALLBACK_KEY = "preisverwaltung:snapshot:fallback";
export const PREISVERWALTUNG_HISTORIE_KEY = "preisverwaltung:historie";

export const preisverwaltungVertragKey = (raum, mandantId) => {
  const r = String(raum || "").replace(/[^A-Za-z0-9_.-]/g, "_");
  const m = String(mandantId || "").replace(/[^A-Za-z0-9_.-]/g, "_");
  if (!r || !m) throw new Error("Raum und mandantId sind Pflicht.");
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
  "freimonate",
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
  "begruendung",
  "rabattProzent",
]);

/** Unveränderliche Sicherheitsinvariante (§ 25): Kein Override darf Sicherheit umgehen! */
export const overrideDarfSicherheitUmgehen = false;

const KUNDEN_OVERRIDE_SET = new Set(KUNDEN_OVERRIDE_FELDER);
const PROTOTYP_SCHLUESSEL = new Set(["__proto__", "constructor", "prototype"]);
const VERBOTENE_SICHERHEITS_FELDER = new Set([
  "rolle", "rollen", "matrix", "sperreGesetz", "arbzg", "ruhezeit",
  "SELBSTBUCHUNG_FREIGEGEBEN", "buchungAktiv", "mandantId", "raum",
  "zweifaktor", "overrideDarfSicherheitUmgehen",
]);
const VERBOTENE_SNAPSHOT_SCHLUESSEL = new Set([
  "apiBudget", "apiBudgetErhoehung", "staffeln", "individualStaffeln",
  "bisMitarbeiter", "interneKalkulation", "gilt", "hoechstKunden",
  "sondervertraege", "entwuerfe", "marge", "modellKosten",
  "entfernteOeffentlicheAngebote",
]);
const VERBOTENE_ANGEBOT_BEGRIFFE = [
  "erweiterter_api_zugang",
  "individuelle_schnittstellenentwicklung",
  "individuelle_schnittstellenbetreuung",
  "kostenpflichtige_mitarbeiterpakete",
  "kostenpflichtige_ki_nutzer",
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
const rundeCent = (x) => {
  const n = Number(x) || 0;
  return (n < 0 ? -Math.round((-n + Number.EPSILON) * 100) : Math.round((n + Number.EPSILON) * 100)) / 100;
};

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
  try {
    const roh = await store.get(PREISVERWALTUNG_HISTORIE_KEY, { type: "json" });
    if (Array.isArray(roh)) liste = roh;
  } catch {
    liste = [];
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
    if (!istObjekt(eintrag) || typeof eintrag.hash !== "string" || eintrag.vorher !== erwartetVorher) {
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
    if (VERBOTENE_SICHERHEITS_FELDER.has(k)) {
      return { ok: false, grund: `Sicherheitsfeld darf nicht über ein Override verändert werden: ${k}.` };
    }
    if (!KUNDEN_OVERRIDE_SET.has(k)) {
      return { ok: false, grund: `Unbekanntes Override-Feld: ${k.slice(0, 40)}.` };
    }
    if ((k === "gueltigAb" || k === "gueltigBis") && v !== null && !datumGueltig(v)) {
      return { ok: false, grund: `${k} muss ein gültiges Datum JJJJ-MM-TT sein.` };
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
    if (["toleranzProzent", "jahresrabattProzent", "sonderrabattProzent", "rabattProzent"].includes(k)
      && v !== null && (typeof v !== "number" || !Number.isFinite(v) || v < 0 || v > 100)) {
      return { ok: false, grund: `${k} muss zwischen 0 und 100 liegen.` };
    }
    if (k === "paketPreise" && v !== null) {
      if (!istObjekt(v) || hatVerbotenenSchluessel(v)) return { ok: false, grund: "paketPreise ungültig." };
      for (const [pid, preis] of Object.entries(v)) {
        if (typeof pid !== "string" || typeof preis !== "number" || !Number.isFinite(preis) || preis < 0) {
          return { ok: false, grund: "paketPreise enthält ungültigen Wert." };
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
  const entwuerfe = Object.values(versionen).filter((v) => v && v.status !== "aktiv" && v.status !== "abgeloest");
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
  if (typeof faktorPruefFn === "function" || zweifaktorCode !== undefined) {
    const pruefer = typeof faktorPruefFn === "function"
      ? faktorPruefFn
      : (await import("./betreiber-zweifaktor.mjs")).betreiberFaktorFrisch;
    const faktor = await pruefer({ store, k, sitzung, code: zweifaktorCode });
    if (faktor && faktor.antwort) {
      return { ok: false, status: faktor.antwort.status, code: "ZWEIFAKTOR_ERFORDERLICH", antwort: faktor.antwort };
    }
  }
  const key = preisverwaltungVertragKey(raum, mandantId);
  const bisher = (await store.get(key, { type: "json" })) || { format: 1, raum, mandantId, aktuell: null, historie: [] };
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
  await historieAnhaengen(store, "kunden_override_gespeichert", { raum, mandantId, bearbeiter }, jetzt);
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
  const effVersion = versionId && Object.hasOwn(PREISVERSIONEN, versionId) ? versionId : AKTUELLE_PREISVERSION;
  const rabattKandidaten = [];
  if (typeof eingabe?.individuellerRabattProzent === "number" && eingabe.individuellerRabattProzent > 0) {
    rabattKandidaten.push(eingabe.individuellerRabattProzent);
  }
  if (aktionsPreis && typeof aktionsPreis.prozent === "number" && aktionsPreis.prozent > 0) {
    rabattKandidaten.push(aktionsPreis.prozent);
  }
  const maxRabatt = rabattKandidaten.length ? Math.max(...rabattKandidaten) : undefined;
  const ergebnis = preisRechnen(effVersion, {
    ...eingabe,
    ...(maxRabatt !== undefined ? { individuellerRabattProzent: maxRabatt } : {}),
    ...(kundenOverride ? { override: kundenOverride } : {}),
  });
  const quelle = kundenOverride
    ? "kunden_override"
    : (aktionsPreis && typeof aktionsPreis.prozent === "number" ? "aktionspreis" : (versionId && Object.hasOwn(PREISVERSIONEN, versionId) ? "listenpreis_vertragsversion" : "fallback_aktuell"));
  return { quelle, unveraenderlich: false, ...ergebnis };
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

/**
 * Erstellt einen allowlist-gefilterten, leckgeprüften öffentlichen Preis-Snapshot (§ 27).
 * @param {any} versionDaten
 */
export function oeffentlichenSnapshotErstellen(versionDaten) {
  const v = versionDaten && istObjekt(versionDaten) ? versionDaten : PREISVERSIONEN[PREISVERSION_2027];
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

  const pakete = v.pakete && istObjekt(v.pakete)
    ? Object.entries(v.pakete).map(([id, preis]) => ({ id, preis }))
    : [];

  const intelligence = (Array.isArray(v.intelligence) ? v.intelligence : []).map((t) => ({
    id: t.id,
    name: t.name,
    ...(t.kurz ? { kurz: t.kurz } : {}),
    preis: t.preis,
    einheiten: t.einheiten ?? t.credits ?? null,
    credits: t.credits ?? null,
    ...(t.abPreis ? { abPreis: true } : {}),
    ...(t.aufAnfrage ? { aufAnfrage: true } : {}),
  }));

  const snapshot = {
    version: String(v.id || PREISVERSION_2027),
    gueltigAb: String(v.gueltigAb || PREISVERSION_2027),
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
    addons: v.addons && istObjekt(v.addons) ? JSON.parse(JSON.stringify(v.addons)) : {},
    support: Array.isArray(v.support)
      ? v.support.map((s) => ({ id: s.id, name: s.name, preis: s.preis, reaktionsziel: s.reaktionsziel, aktiv: s.aktiv === true }))
      : [],
    einrichtung: v.einrichtung ? { ...v.einrichtung } : null,
    services: Array.isArray(v.services) ? JSON.parse(JSON.stringify(v.services)) : [],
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
 */
export async function auswirkungsUebersicht(store, versionId, { mandanten = [] } = {}) {
  const versionen = (await store.get(PREISVERWALTUNG_VERSIONEN_KEY, { type: "json" })) || {};
  const ziel = Object.hasOwn(versionen, versionId) ? versionen[versionId].daten : (Object.hasOwn(PREISVERSIONEN, versionId) ? PREISVERSIONEN[versionId] : null);
  if (!ziel) throw new Error(`Unbekannte Preisversion: ${versionId}`);

  const aktivInfo = await store.get(PREISVERWALTUNG_AKTIV_KEY, { type: "json" });
  const alt = aktivInfo && aktivInfo.versionId && Object.hasOwn(versionen, aktivInfo.versionId)
    ? versionen[aktivInfo.versionId].daten
    : PREISVERSIONEN[PREISVERSION_2027];

  const vergleiche = [];
  const altTarifMap = new Map((alt.tarife || []).map((t) => [t.id, t]));
  const neuTarifMap = new Map((ziel.tarife || []).map((t) => [t.id, t]));
  const alleIds = [...new Set([...altTarifMap.keys(), ...neuTarifMap.keys()])];

  for (const id of alleIds) {
    const a = altTarifMap.get(id)?.grund ?? null;
    const n = neuTarifMap.get(id)?.grund ?? null;
    if (a === n) continue;
    const diffEuro = a !== null && n !== null ? rundeCent(n - a) : null;
    const diffProzent = a !== null && a > 0 && n !== null ? rundeCent(((n - a) / a) * 100) : null;
    vergleiche.push({ produkt: `tarif:${id}`, alt: a, neu: n, diffEuro, diffProzent });
  }

  let unveraenderteSondervertraege = 0;
  let potenziellBetroffeneBestandskunden = 0;
  let umsatzAuswirkungMonatEuro = 0;
  for (const m of Array.isArray(mandanten) ? mandanten : []) {
    if (!m || typeof m !== "object") continue;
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
    potenziellBetroffeneBestandskunden,
    unveraenderteSondervertraege,
    umsatzAuswirkungMonatEuro,
    hinweis: "Keine automatische Änderung bestehender Verträge.",
  };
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
  if (v.status !== "freigegeben") {
    return { ok: false, status: 409, code: "NICHT_FREIGEGEBEN", fehler: `Nur freigegebene Versionen dürfen veröffentlicht werden (aktuell: ${v.status}).` };
  }
  const effGueltigAb = gueltigAb || v.gueltigAb;
  if (!datumGueltig(effGueltigAb)) {
    return { ok: false, status: 422, code: "DATUM_UNGUELTIG", fehler: "gueltigAb ungültig." };
  }

  const heute = String(jetzt).slice(0, 10);
  const bearbeiter = betreiberAkteurHash(sitzung);

  /* Zukünftiges Gültigkeitsdatum -> Zustand "geplant"; aktive Version & Snapshot bleiben unverändert! */
  if (effGueltigAb > heute) {
    v.status = "geplant";
    v.gueltigAb = effGueltigAb;
    v.historie = [...(Array.isArray(v.historie) ? v.historie : []), { zeit: String(jetzt), von: "freigegeben", zu: "geplant", bearbeiter, gueltigAb: effGueltigAb }];
    versionen[versionId] = v;
    await store.setJSON(PREISVERWALTUNG_VERSIONEN_KEY, versionen);
    const aktivStand = (await store.get(PREISVERWALTUNG_AKTIV_KEY, { type: "json" })) || { versionId: null, geplant: [] };
    const geplant = Array.isArray(aktivStand.geplant) ? aktivStand.geplant.filter((g) => g.versionId !== versionId) : [];
    geplant.push({ versionId, gueltigAb: effGueltigAb });
    await store.setJSON(PREISVERWALTUNG_AKTIV_KEY, { ...aktivStand, geplant });
    await historieAnhaengen(store, "version_geplant", { versionId, gueltigAb: effGueltigAb, bearbeiter }, jetzt);
    return { ok: true, status: "geplant", gueltigAb: effGueltigAb, version: v };
  }

  /* Sofort aktivieren: Snapshot zuerst validieren, alten in Fallback sichern, dann atomar setzen. */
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
  v.historie = [...(Array.isArray(v.historie) ? v.historie : []), { zeit: String(jetzt), von: "freigegeben", zu: "aktiv", bearbeiter, gueltigAb: effGueltigAb }];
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
  return { ok: true, status: "aktiv", gueltigAb: effGueltigAb, snapshot: neuerSnapshot, version: v };
}

function snapshotValidieren(snap) {
  if (!istObjekt(snap)) return false;
  if (!Array.isArray(snap.tarife) || snap.tarife.length === 0) return false;
  if (snap.tarife.some((t) => !t || typeof t.grund !== "number" || !Number.isFinite(t.grund) || t.grund <= 0)) return false;
  try {
    snapshotLeckPruefen(snap);
  } catch {
    return false;
  }
  return true;
}

/**
 * Liest den validierten öffentlichen Preis-Snapshot mit Fail-Safe-Fallback (§ 27).
 * Niemals 0 €, niemals Teil-/Fantasiepreise!
 */
export async function oeffentlichenSnapshotLesen(store) {
  if (store && typeof store.get === "function") {
    try {
      const pub = await store.get(PREISVERWALTUNG_SNAPSHOT_PUBLIC_KEY, { type: "json" });
      if (snapshotValidieren(pub)) return { ok: true, quelle: "public", snapshot: pub };
    } catch { /* fallback */ }
    try {
      const fb = await store.get(PREISVERWALTUNG_SNAPSHOT_FALLBACK_KEY, { type: "json" });
      if (snapshotValidieren(fb)) return { ok: true, quelle: "fallback", snapshot: fb };
    } catch { /* static fallback */ }
  }
  return {
    ok: true,
    quelle: "statisch_2027",
    snapshot: websitePreise(PREISVERSION_2027),
  };
}
