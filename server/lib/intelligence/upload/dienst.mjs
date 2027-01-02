/* ==========================================================================
   INTELLIGENCE F7B — UPLOAD- UND QUARANTÄNE-DIENST (WP-I27, dunkel: Vorgabe AUS, nicht verdrahtet)

   Der Dienst nimmt ein Dokument (PDF/PNG/JPEG) entgegen, hält es in Quarantäne und gibt es erst nach Schadsoftware-Prüfung
   UND ausdrücklicher Freigabe durch eine berechtigte Person weiter. Er liest keine Umgebung, kein Dateisystem, kein Netz, ruft
   weder ein Gateway noch einen Anbieter: die Auswertung des Inhalts (Schwärzung, Texterkennung, Modell) folgt NACH Betreiber-
   entscheidung (DSFA E-26, Anbieter/AVV E-25) in einem eigenen Schritt und ist hier nicht enthalten. Alles kommt von außen
   (speicher, scanner, schalter, uhr, audit) — eine Verdrahtung in server.mjs gibt es nicht.

   REGELN (jede ist durch einen Test belegt, der bei Abschwächung rot wird)
   U1  Schalter: nur `schalter() === true` öffnet den Dienst; sonst UPLOAD_AUS vor jeder Prüfung und jedem Zugriff.
   U2  Sitzung/Rolle serverseitig: nur leitung und planer (eigene Sitzung, kein Demo, keine Sicherungssitzung, kein Betreiber,
       kein Betriebsrat, keine Beschäftigten); sonst UPLOAD_ROLLE.
   U3  Mandantentrennung: Bestand und Betrieb stammen nur aus der Sitzung und sind Teil des Speicherschlüssels; ein fremdes oder
       unbekanntes Objekt ist von außen nicht zu unterscheiden (UPLOAD_NICHT_GEFUNDEN).
   U4  Grenzen: Typ nach Dateianfang, Größe, aktiver PDF-Inhalt (grenzen.mjs); Anzahl offener Dateien je Person, Dateien und Bytes je
       Betrieb. Der Dateiname wird nie gespeichert.
   U5  Zustandsautomat (quarantaene/zustand.mjs): neu → geprueft nur durch Scan "sauber" (fail-closed, scan.mjs); geprueft → freigegeben
       nur durch Freigabe; jede Rückkehr und jeder Sprung wird abgewiesen (UPLOAD_ZUSTAND).
   U6  Bindung an den Inhalt: der Scan hält den SHA-256 fest; bei Freigabe und Herausgabe muss der gespeicherte Inhalt dazu passen,
       sonst wird verworfen (inhalt_veraendert).
   U7  Löschen technisch erzwungen: Befall, nicht prüfbar (nach scanVersucheMax), Abbruch, Übernahme und Fristablauf löschen die Bytes
       sofort; nach Fristablauf liefert kein Weg mehr den Inhalt, auch wenn die Aufräumung noch nicht lief. Originaldateien höchstens
       24 Stunden (originalFristMaxMs), inhaltsleere Nachweise (verworfen, bytes: null) höchstens 7 Tage (nachweisFristMaxMs).
   U8  Pflichtprotokoll ohne Personenbezug (Weißliste): Hochladen und Freigabe laufen nur, wenn ihr Ereignis aufgezeichnet wurde.
       Im Ereignis stehen Art, Rolle, Betrieb (12 Hex), Objektkennung, Zustand, Typ, Größe, Anlass — nie Name, Person, Inhalt.
   U9  Gleichzeitige Aufrufe zum selben Objekt laufen nacheinander (kein doppelter Übergang).
   ========================================================================== */
import { createHash, randomBytes } from "node:crypto";
import { dateiPruefen, UPLOAD_GRENZEN } from "./grenzen.mjs";
import { scanAusfuehrenMitBefund, scannerKonfiguriert, SCAN_CODES, sha256 } from "./scan.mjs";
import { bildMetadatenBereinigen } from "./metadaten.mjs";
import { schwaerzungsBoxenPruefen } from "./schwaerzung.mjs";
import { uebergangErlaubt, HAELT_INHALT } from "../quarantaene/zustand.mjs";
import { schluesselFuer, praefixFuer, SCHLUESSEL_PRAEFIX } from "../quarantaene/speicher.mjs";

export const UPLOAD_ROLLEN = Object.freeze(["leitung", "planer"]);
export const UPLOAD_CODES = Object.freeze(["UPLOAD_AUS", "UPLOAD_ROLLE", "UPLOAD_EINGABE", "UPLOAD_GROESSE", "UPLOAD_TYP", "UPLOAD_AKTIV",
  "UPLOAD_SEITEN", "UPLOAD_METADATEN", "SCANNER_NICHT_KONFIGURIERT", "SCHWAERZUNG_NICHT_KONFIGURIERT",
  "UPLOAD_LIMIT", "UPLOAD_NICHT_GEFUNDEN", "UPLOAD_ZUSTAND", "UPLOAD_AUDIT", "UPLOAD_INTERN"]);
export const AUDIT_ARTEN_F7B = Object.freeze(["f7b.hochgeladen", "f7b.geprueft", "f7b.freigegeben", "f7b.verworfen", "f7b.abgelehnt"]);

export class UploadFehler extends Error {
  /** @param {string} code */
  constructor(code) {
    super("Upload nicht möglich.");
    this.name = "UploadFehler";
    this.code = UPLOAD_CODES.includes(code) ? code : "UPLOAD_INTERN";
  }
}

const hex = (w) => createHash("sha256").update(JSON.stringify(w)).digest("hex");
const ID_MUSTER = /^[A-Za-z0-9_-]{16,64}$/;
const MAX_SCAN_FRIST_MS = 2_147_483_647;
const U8_LEN_GETTER = Object.getOwnPropertyDescriptor(Object.getPrototypeOf(Uint8Array.prototype), "length").get;
const ERLAUBTE_DATEI_FELDER = new Set(["mime", "bytes"]);
const OCR_ERGEBNIS_MAX_BYTES = 2 * 1024 * 1024;
const OCR_ERGEBNIS_QUELLEN = new Set(["ocr_sidecar", "gemischt_pdf", "pdftotext_bbox"]);
const MONAT_MUSTER = /^\d{4}-(0[1-9]|1[0-2])$/;
const MANDANT_HASH_MUSTER = /^[0-9a-f]{24}$/;
const TABELLEN_TYPEN = Object.freeze({
  "text/csv": "csv",
  "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet": "xlsx",
});
const entwurfMetaBereinigen = (roh) => {
  if (!roh || typeof roh !== "object" || Array.isArray(roh)) return null;
  const stand = typeof roh.stand === "string" || (typeof roh.stand === "number" && Number.isFinite(roh.stand))
    ? String(roh.stand).slice(0, 40)
    : null;
  const zellen = Number.isInteger(roh.zellen) && roh.zellen >= 0 ? roh.zellen : 0;
  const monate = Array.isArray(roh.monate)
    ? roh.monate
      .filter((x) => x && typeof x === "object" && !Array.isArray(x) && typeof x.ym === "string" && MONAT_MUSTER.test(x.ym))
      .slice(0, 24)
      .map((x) => ({
        ym: x.ym,
        basisVersion: Number.isInteger(x.basisVersion) && x.basisVersion >= 0 ? x.basisVersion : 0,
        zellen: Number.isInteger(x.zellen) && x.zellen >= 0 ? x.zellen : 0,
      }))
    : [];
  return Object.freeze({ stand, monate: Object.freeze(monate), zellen });
};
const inhaltIntakt = (r) => !!r
  && r.bytes instanceof Uint8Array
  && r.bytes.length >= 1
  && typeof r.hash === "string"
  && sha256(r.bytes) === r.hash;

function ocrErgebnisBereinigen(roh, hash) {
  if (!roh || typeof roh !== "object" || Array.isArray(roh) || typeof hash !== "string" || !/^[0-9a-f]{64}$/.test(hash)) return null;
  const format = roh.format;
  const inhalt = roh.inhalt;
  if ((format !== "tsv" && format !== "text") || typeof inhalt !== "string" || inhalt.includes("\0") || !inhalt.trim()) return null;
  if (Buffer.byteLength(inhalt, "utf8") > OCR_ERGEBNIS_MAX_BYTES) return null;
  const quelle = typeof roh.quelle === "string" && OCR_ERGEBNIS_QUELLEN.has(roh.quelle) ? roh.quelle : null;
  return Object.freeze({ hash, format, inhalt, quelle });
}

/** Weißliste des Protokolls: nur diese Felder mit diesen Werten verlassen den Dienst. */
const AUDIT_FELDER = {
  art: (v) => AUDIT_ARTEN_F7B.includes(v),
  rolle: (v) => typeof v === "string" && /^[a-z]{3,20}$/.test(v),
  betrieb: (v) => typeof v === "string" && /^[0-9a-f]{12}$/.test(v),
  objekt: (v) => typeof v === "string" && ID_MUSTER.test(v),
  zustand: (v) => ["neu", "geprueft", "freigegeben", "verworfen"].includes(v),
  typ: (v) => ["pdf", "png", "jpeg", "webp", "tiff", "bmp", "heic", "csv", "xlsx"].includes(v),
  groesse: (v) => Number.isInteger(v) && v >= 0 && v <= UPLOAD_GRENZEN.bytesMax,
  anlass: (v) => typeof v === "string" && /^[a-z_]{1,32}$/.test(v),
  code: (v) => UPLOAD_CODES.includes(v),
};
const PFLICHT_ARTEN = new Set(["f7b.hochgeladen", "f7b.freigegeben"]);

/**
 * @param {{
 *   schalter?: () => unknown,            // nur true öffnet; Vorgabe: zu
 *   speicher: { lesen: Function, schreiben: Function, loeschen: Function, schluessel: Function },
 *   sperrMap?: Map<string, Promise<void>>, // optionale geteilte Objekt-Sperrmap über mehrere Instanzen auf demselben Speicher
 *   scanner?: { pruefe: Function } | null,   // fehlt: nichts wird je "geprueft" (fail-closed)
 *   schwaerzer?: { schwaerzen: Function } | null, // fehlt: nicht-leere Schwärzungsboxen werden fail-closed abgewiesen
 *   erlaubeLokalTabellen?: boolean,          // Vorgabe: false (CSV/XLSX nur im lokalen 0-€-Modus über tabellenPruefer)
 *   tabellenPruefer?: Function | null,       // injizierter Prüfer für CSV/XLSX bei erlaubeLokalTabellen === true
 *   audit?: (ereignis: Readonly<Record<string, unknown>>) => unknown,   // Senke; wirft sie bei Pflichtereignissen, geschieht nichts
 *   jetzt?: () => number, zufallId?: () => string,
 *   fristen?: { offenMs?: number, freigegebenMs?: number },
 *   fristMelden?: (restMs: number) => void, // keine Objekt- oder Mandantendaten
 *   grenzen?: Partial<typeof UPLOAD_GRENZEN>,
 * }} o
 */
export function erzeugeUploadDienst(o) {
  if (!o || !o.speicher || ["lesen", "schreiben", "loeschen", "schluessel"].some((f) => typeof o.speicher[f] !== "function")) throw new UploadFehler("UPLOAD_INTERN");
  const speicher = o.speicher;
  const scanner = o.scanner || null;
  const schwaerzer = o.schwaerzer || null;
  const erlaubeLokalTabellen = o.erlaubeLokalTabellen === true;
  const tabellenPruefer = typeof o.tabellenPruefer === "function" ? o.tabellenPruefer : null;
  const audit = typeof o.audit === "function" ? o.audit : () => {};
  const jetzt = o.jetzt || (() => Date.now());
  const zufallId = o.zufallId || (() => randomBytes(18).toString("base64url"));
  const g = Object.freeze({ ...UPLOAD_GRENZEN, ...(o.grenzen || {}) });
  if (!Number.isInteger(g.bytesMax) || g.bytesMax < 1 || g.bytesMax > UPLOAD_GRENZEN.bytesMax
    || !Number.isInteger(g.seitenMax) || g.seitenMax < 1
    || !Number.isInteger(g.offenJePerson) || g.offenJePerson < 1
    || !Number.isInteger(g.dateienJeBetrieb) || g.dateienJeBetrieb < 1
    || !Number.isInteger(g.bytesJeBetrieb) || g.bytesJeBetrieb < 1
    || !Number.isInteger(g.scanVersucheMax) || g.scanVersucheMax < 1
    || !Number.isFinite(g.scanFristMs) || g.scanFristMs < 1 || g.scanFristMs > MAX_SCAN_FRIST_MS
    || !Number.isInteger(g.fristMaxMs) || g.fristMaxMs < 1 || g.fristMaxMs > UPLOAD_GRENZEN.fristMaxMs
    || !Number.isInteger(g.originalFristMaxMs) || g.originalFristMaxMs < 1 || g.originalFristMaxMs > UPLOAD_GRENZEN.originalFristMaxMs
    || !Number.isInteger(g.nachweisFristMaxMs) || g.nachweisFristMaxMs < 1 || g.nachweisFristMaxMs > UPLOAD_GRENZEN.nachweisFristMaxMs) {
    throw new UploadFehler("UPLOAD_INTERN");
  }
  if (typeof zufallId !== "function" || typeof jetzt !== "function") throw new UploadFehler("UPLOAD_INTERN");
  const schwaerzerKonfiguriert = (s) => {
    try { return !!s && typeof s.schwaerzen === "function"; } catch { return false; }
  };
  const aktuelleZeit = () => {
    let t;
    try { t = jetzt(); } catch { throw new UploadFehler("UPLOAD_INTERN"); }
    if (typeof t !== "number" || !Number.isFinite(t)) throw new UploadFehler("UPLOAD_INTERN");
    return t;
  };
  const speicherLesen = async (k) => {
    try { return await speicher.lesen(k); } catch { throw new UploadFehler("UPLOAD_INTERN"); }
  };
  const speicherSchreiben = async (k, wert) => {
    try { await speicher.schreiben(k, wert); } catch { throw new UploadFehler("UPLOAD_INTERN"); }
    meldeFrist(wert);
  };
  const speicherLoeschen = async (k) => {
    try { await speicher.loeschen(k); } catch { throw new UploadFehler("UPLOAD_INTERN"); }
  };
  const speicherSchluessel = async (praefix) => {
    let liste;
    try { liste = await speicher.schluessel(praefix); } catch { throw new UploadFehler("UPLOAD_INTERN"); }
    if (!Array.isArray(liste)) throw new UploadFehler("UPLOAD_INTERN");
    return liste.filter((s) => typeof s === "string" && s.startsWith(praefix));
  };
  const originalDeckelMs = Math.min(g.originalFristMaxMs, UPLOAD_GRENZEN.originalFristMaxMs);
  const nachweisDeckelMs = Math.min(g.nachweisFristMaxMs, UPLOAD_GRENZEN.nachweisFristMaxMs);
  const frist = (v, vorgabe) => {
    const w = v === undefined ? vorgabe : v;
    if (!Number.isInteger(w) || w < 1 || w > originalDeckelMs) throw new UploadFehler("UPLOAD_INTERN");   // E26-C: Originaldateien nie länger als 24 h
    return w;
  };
  const fristOffen = frist(o.fristen && o.fristen.offenMs, Math.min(g.fristOffenVorgabeMs, originalDeckelMs));
  const fristFreigegeben = frist(o.fristen && o.fristen.freigegebenMs, Math.min(g.fristFreigegebenVorgabeMs, originalDeckelMs));

  /** U9: je Objekt nacheinander (optional über geteilte sperrMap zwischen mehreren Dienst-Instanzen) */
  if (o.sperrMap !== undefined && !(o.sperrMap instanceof Map)) throw new UploadFehler("UPLOAD_INTERN");
  const ketten = o.sperrMap || new Map();
  async function nacheinander(schluessel, fn) {
    const vorher = ketten.get(schluessel) || Promise.resolve();
    const lauf = vorher.then(fn, fn);
    const ende = lauf.catch(() => {});
    ketten.set(schluessel, ende);
    ende.then(() => { if (ketten.get(schluessel) === ende) ketten.delete(schluessel); });
    return lauf;
  }

  function sitzungKernPruefen(s) {
    try {
      if (!s || typeof s !== "object" || Array.isArray(s)
        || !Object.hasOwn(s, "bestand") || !Object.hasOwn(s, "person") || !Object.hasOwn(s, "rolle")
        || typeof s.bestand !== "string" || !s.bestand || typeof s.person !== "string" || !s.person
        || typeof s.rolle !== "string" || s.demo === true || s.nurSicherung === true || s.platzhalter === true || s.intelligence === true
        || !UPLOAD_ROLLEN.includes(s.rolle)) {
        throw new UploadFehler("UPLOAD_ROLLE");
      }
      const betriebRoh = Object.hasOwn(s, "betrieb") ? s.betrieb : undefined;
      if (betriebRoh !== undefined && betriebRoh !== null && typeof betriebRoh !== "string"
        && !(typeof betriebRoh === "number" && Number.isFinite(betriebRoh))) {
        throw new UploadFehler("UPLOAD_ROLLE");
      }
      return { bestand: s.bestand, person: s.person, rolle: s.rolle, betrieb: betriebRoh ?? "" };
    } catch (e) {
      if (e instanceof UploadFehler) throw e;
      throw new UploadFehler("UPLOAD_ROLLE");
    }
  }

  function sitzungPruefen(s) {
    if (o.schalter === undefined || typeof o.schalter !== "function") throw new UploadFehler("UPLOAD_AUS");
    let an = false;
    try { an = o.schalter() === true; } catch { an = false; }
    if (!an) throw new UploadFehler("UPLOAD_AUS");
    const kern = sitzungKernPruefen(s);
    const mandant = hex([kern.bestand, String(kern.betrieb)]).slice(0, 24);
    return { mandant, person: hex([kern.bestand, String(kern.betrieb), kern.person]).slice(0, 24), rolle: kern.rolle, betrieb12: mandant.slice(0, 12) };
  }

  async function protokollieren(k, art, objekt, extra = {}) {
    const roh = { art, rolle: k.rolle, betrieb: k.betrieb12, objekt, ...extra };
    const ereignis = {};
    for (const [feld, pruefe] of Object.entries(AUDIT_FELDER)) if (Object.hasOwn(roh, feld) && pruefe(roh[feld])) ereignis[feld] = roh[feld];
    if (PFLICHT_ARTEN.has(art)) {
      if (!ereignis.art || !ereignis.objekt || !ereignis.betrieb || !ereignis.rolle) throw new UploadFehler("UPLOAD_AUDIT");
      try { await audit(Object.freeze(ereignis)); } catch { throw new UploadFehler("UPLOAD_AUDIT"); }
    } else {
      try { await audit(Object.freeze(ereignis)); } catch { /* ein Ausfall der Senke hält Löschen und Abweisen nie auf */ }
    }
  }

  const originalAblaufGrenze = (r) => {
    const basis = typeof r.ablauf === "number" && Number.isFinite(r.ablauf) ? r.ablauf : NaN;
    if (!Number.isFinite(basis)) return NaN;
    if (typeof r.angelegt === "number" && Number.isFinite(r.angelegt)) {
      return Math.min(basis, r.angelegt + originalDeckelMs);
    }
    return basis;
  };
  const abgelaufen = (r) => {
    if (!r || !HAELT_INHALT.includes(r.zustand)) return false;
    const grenze = originalAblaufGrenze(r);
    return !Number.isFinite(grenze) || aktuelleZeit() >= grenze;
  };
  function meldeFrist(r) {
    if (typeof o.fristMelden !== "function") return;
    try {
      const bis = r.zustand === "verworfen"
        ? r.ende + nachweisDeckelMs
        : HAELT_INHALT.includes(r.zustand) ? originalAblaufGrenze(r) : NaN;
      if (Number.isFinite(bis)) o.fristMelden(Math.max(0, bis - aktuelleZeit()));
    } catch { /* Keine bereits bestätigte Speicherung zurücknehmen. Der Kontrolllauf bleibt aktiv. */ }
  }

  /** Objekt des eigenen Betriebs oder UPLOAD_NICHT_GEFUNDEN (U3). */
  async function holen(k, id) {
    if (typeof id !== "string" || !ID_MUSTER.test(id)) throw new UploadFehler("UPLOAD_NICHT_GEFUNDEN");
    const r = await speicherLesen(schluesselFuer(k.mandant, id));
    if (!r || typeof r !== "object" || r.mandant !== k.mandant || r.id !== id) throw new UploadFehler("UPLOAD_NICHT_GEFUNDEN");
    return r;
  }

  /** Löscht die Bytes sofort und setzt verworfen (U7). Der Eintrag ohne Inhalt bleibt als Nachweis bis zur Aufräumung. */
  async function verwerfenIntern(k, r, anlass) {
    if (r.zustand === "verworfen") {
      if ((r.bytes !== null && r.bytes !== undefined)
        || (r.ocrErgebnis !== null && r.ocrErgebnis !== undefined)
        || r.bereinigungOffen === true) {
        const schluessel = schluesselFuer(k.mandant, r.id);
        const bereinigt = {
          ...r,
          bytes: null,
          ocrErgebnis: null,
          bereinigungOffen: false,
          ende: typeof r.ende === "number" && Number.isFinite(r.ende) ? r.ende : aktuelleZeit(),
        };
        try {
          await speicherSchreiben(schluessel, bereinigt);
        } catch {
          try { await speicher.loeschen(schluessel); } catch { /* Best-Effort-Löschung bei Schreibfehler */ }
          throw new UploadFehler("UPLOAD_INTERN");
        }
        return bereinigt;
      }
      return r;
    }
    if (!uebergangErlaubt(r.zustand, "verworfen", anlass)) throw new UploadFehler("UPLOAD_ZUSTAND");
    const schluessel = schluesselFuer(k.mandant, r.id);
    const neu = { ...r, zustand: "verworfen", grund: anlass, bytes: null, ocrErgebnis: null, bereinigungOffen: false, ende: aktuelleZeit() };
    try {
      await speicherSchreiben(schluessel, neu);
    } catch {
      try { await speicher.loeschen(schluessel); } catch { /* Best-Effort-Löschung bei Schreibfehler */ }
      throw new UploadFehler("UPLOAD_INTERN");
    }
    await protokollieren(k, "f7b.verworfen", r.id, { zustand: "verworfen", typ: r.kurz, groesse: r.groesse, anlass });
    return neu;
  }

  /** Abgelaufenes Objekt: löschen und wie unbekannt behandeln. */
  async function fristPruefen(k, r) {
    if (!abgelaufen(r)) return r;
    await verwerfenIntern(k, r, "frist");
    throw new UploadFehler("UPLOAD_NICHT_GEFUNDEN");
  }

  const ansicht = (r) => Object.freeze({ id: r.id, zustand: r.zustand, typ: r.kurz, groesse: r.groesse, grund: r.grund ?? null,
    ablauf: r.zustand === "verworfen" ? null : r.ablauf });

  const detailAnsicht = (r) => Object.freeze({
    id: r.id,
    zustand: r.zustand,
    typ: r.kurz,
    groesse: r.groesse,
    grund: r.grund ?? null,
    ablauf: r.zustand === "verworfen" ? null : r.ablauf,
    fristBis: r.zustand === "verworfen" ? null : r.ablauf,
    angelegt: typeof r.angelegt === "number" && Number.isFinite(r.angelegt) ? r.angelegt : null,
    monat: typeof r.monat === "string" && MONAT_MUSTER.test(r.monat) ? r.monat : null,
    entwurfGespeichert: r.entwurfGespeichert === true,
    bereinigungOffen: r.zustand !== "verworfen" && r.bereinigungOffen === true,
    entwurfMeta: entwurfMetaBereinigen(r.entwurfMeta),
    dateiname: null,
  });

  /** Zustand lesen ohne Inhalt. */
  async function lesen(sitzung, id) {
    const k = sitzungPruefen(sitzung);
    const r = await nacheinander(`${k.mandant}:${id}`, async () => fristPruefen(k, await holen(k, id)));
    return ansicht(r);
  }

  /** Erweiterte Metadaten lesen (ohne Dateibytes, ohne OCR-Rohtext, ohne Dateinamen). */
  async function detailLesen(sitzung, id) {
    const k = sitzungPruefen(sitzung);
    const r = await nacheinander(`${k.mandant}:${id}`, async () => fristPruefen(k, await holen(k, id)));
    return detailAnsicht(r);
  }

  /** Offene, nicht abgelaufene Quarantäne-Einträge des eigenen Mandanten auflisten (ohne Bytes/OCR). */
  async function offeneAuflisten(sitzung) {
    const k = sitzungPruefen(sitzung);
    await aufraeumenFuer(k);
    const ergebnis = [];
    for (const s of await speicherSchluessel(praefixFuer(k.mandant))) {
      const r = await speicherLesen(s);
      if (!r || typeof r !== "object" || Array.isArray(r) || r.mandant !== k.mandant
        || typeof r.id !== "string" || !ID_MUSTER.test(r.id)
        || s !== schluesselFuer(r.mandant, r.id)) {
        continue;
      }
      if (!HAELT_INHALT.includes(r.zustand) || abgelaufen(r)) continue;
      ergebnis.push(detailAnsicht(r));
    }
    ergebnis.sort((a, b) => (b.angelegt ?? 0) - (a.angelegt ?? 0) || a.id.localeCompare(b.id));
    return Object.freeze(ergebnis);
  }

  /** Geprüften oder freigegebenen Inhalt serverintern zur Wiederherstellung der geschwärzten Vorschau lesen. */
  async function geprueftenInhaltLesen(sitzung, id) {
    const k = sitzungPruefen(sitzung);
    return nacheinander(`${k.mandant}:${id}`, async () => {
      const r = await fristPruefen(k, await holen(k, id));
      if (r.zustand !== "geprueft" && r.zustand !== "freigegeben") throw new UploadFehler("UPLOAD_ZUSTAND");
      if (!inhaltIntakt(r)) { await verwerfenIntern(k, r, "inhalt_veraendert"); throw new UploadFehler("UPLOAD_ZUSTAND"); }
      const ocr = r.ocrErgebnis && typeof r.ocrErgebnis === "object" && r.ocrErgebnis.hash === r.hash
        ? ocrErgebnisBereinigen(r.ocrErgebnis, r.hash)
        : null;
      return Object.freeze({
        id,
        zustand: r.zustand,
        mime: r.mime,
        bytes: Buffer.from(r.bytes),
        monat: typeof r.monat === "string" && MONAT_MUSTER.test(r.monat) ? r.monat : null,
        ocrErgebnis: ocr ? Object.freeze({ format: ocr.format, inhalt: ocr.inhalt, quelle: ocr.quelle }) : null,
      });
    });
  }

  const neueId = () => {
    try { return zufallId(); } catch { throw new UploadFehler("UPLOAD_INTERN"); }
  };

  async function hochladen(sitzung, datei) {
    const k = sitzungPruefen(sitzung);
    /* Form und Schnappschuss vor allen asynchronen Zugriffen (Schutz gegen TOCTOU-Mutation am Aufrufer-Puffer). */
    let mime;
    let bytes;
    try {
      if (!datei || typeof datei !== "object" || Array.isArray(datei)) {
        await protokollieren(k, "f7b.abgelehnt", neueId(), { code: "UPLOAD_EINGABE" });
        throw new UploadFehler("UPLOAD_EINGABE");
      }
      const proto = Object.getPrototypeOf(datei);
      if ((proto !== Object.prototype && proto !== null)
        || Object.getOwnPropertySymbols(datei).length > 0
        || Object.getOwnPropertyNames(datei).some((key) => !ERLAUBTE_DATEI_FELDER.has(key))) {
        await protokollieren(k, "f7b.abgelehnt", neueId(), { code: "UPLOAD_EINGABE" });
        throw new UploadFehler("UPLOAD_EINGABE");
      }
      mime = datei.mime;
      const rohBytes = datei.bytes;
      if (typeof mime !== "string" || !(rohBytes instanceof Uint8Array)) {
        await protokollieren(k, "f7b.abgelehnt", neueId(), { code: "UPLOAD_EINGABE" });
        throw new UploadFehler("UPLOAD_EINGABE");
      }
      const len = U8_LEN_GETTER.call(rohBytes);
      if (!Number.isInteger(len) || len < 1 || len > g.bytesMax) {
        await protokollieren(k, "f7b.abgelehnt", neueId(), { code: "UPLOAD_GROESSE" });
        throw new UploadFehler("UPLOAD_GROESSE");
      }
      bytes = Buffer.allocUnsafe(len);
      bytes.set(rohBytes);
    } catch (e) {
      if (e instanceof UploadFehler) throw e;
      await protokollieren(k, "f7b.abgelehnt", neueId(), { code: "UPLOAD_EINGABE" });
      throw new UploadFehler("UPLOAD_EINGABE");
    }
    const istTabelle = Object.hasOwn(TABELLEN_TYPEN, mime);
    let p;
    if (istTabelle && erlaubeLokalTabellen && tabellenPruefer) {
      try { p = tabellenPruefer({ mime, bytes: Buffer.from(bytes) }, g); }
      catch {
        await protokollieren(k, "f7b.abgelehnt", neueId(), { code: "UPLOAD_INTERN" });
        throw new UploadFehler("UPLOAD_INTERN");
      }
      if (p && p.ok === true && (p.mime !== mime || p.kurz !== TABELLEN_TYPEN[mime] || p.groesse !== bytes.length)) {
        p = { ok: false, code: "UPLOAD_TYP" };
      }
    } else {
      p = dateiPruefen({ mime, bytes }, g);
    }
    if (!p || p.ok !== true) {
      const code = p && typeof p.code === "string"
        ? (UPLOAD_CODES.includes(p.code) ? p.code : "UPLOAD_INTERN")
        : "UPLOAD_TYP";
      await protokollieren(k, "f7b.abgelehnt", neueId(), { code });
      throw new UploadFehler(code);
    }
    /* Grenzen je Person und Betrieb — abgelaufene Objekte zählen nicht mit (zuvor aufräumen). */
    await aufraeumenFuer(k);
    const eigene = [];
    for (const s of await speicherSchluessel(praefixFuer(k.mandant))) {
      const r = await speicherLesen(s);
      if (r && r.mandant === k.mandant && HAELT_INHALT.includes(r.zustand)) eigene.push(r);
    }
    const offenPerson = eigene.filter((r) => r.person === k.person && (r.zustand === "neu" || r.zustand === "geprueft")).length;
    if (eigene.some((r) => !Number.isInteger(r.groesse) || r.groesse < 0)) {
      await protokollieren(k, "f7b.abgelehnt", neueId(), { code: "UPLOAD_INTERN" });
      throw new UploadFehler("UPLOAD_INTERN");
    }
    const bytesSumme = eigene.reduce((a, r) => a + r.groesse, 0);
    if (offenPerson >= g.offenJePerson || eigene.length >= g.dateienJeBetrieb || bytesSumme + p.groesse > g.bytesJeBetrieb) {
      await protokollieren(k, "f7b.abgelehnt", neueId(), { code: "UPLOAD_LIMIT" });
      throw new UploadFehler("UPLOAD_LIMIT");
    }
    const id = neueId();
    if (typeof id !== "string" || !ID_MUSTER.test(id)) throw new UploadFehler("UPLOAD_INTERN");
    const jetztMs = aktuelleZeit();
    const r = { id, mandant: k.mandant, person: k.person, zustand: "neu", mime: p.mime, kurz: p.kurz, groesse: p.groesse, hash: sha256(bytes),
      angelegt: jetztMs, ablauf: Math.min(jetztMs + fristOffen, jetztMs + originalDeckelMs), scanVersuche: 0, grund: null, bytes };
    await protokollieren(k, "f7b.hochgeladen", id, { zustand: "neu", typ: p.kurz, groesse: p.groesse });   // U8: ohne Protokoll nichts gespeichert
    try {
      await speicherSchreiben(schluesselFuer(k.mandant, id), r);
    } catch {
      await protokollieren(k, "f7b.abgelehnt", id, { code: "UPLOAD_INTERN" });
      throw new UploadFehler("UPLOAD_INTERN");
    }
    return ansicht(r);
  }

  /** Schadsoftware-Prüfung: neu → geprueft nur bei "sauber" (U5); Befall löscht sofort; ein Ausfall lässt das Objekt in `neu`. */
  async function pruefen(sitzung, id) {
    const k = sitzungPruefen(sitzung);
    return nacheinander(`${k.mandant}:${id}`, async () => {
      let r = await fristPruefen(k, await holen(k, id));
      if (r.zustand !== "neu") throw new UploadFehler("UPLOAD_ZUSTAND");
      if (!inhaltIntakt(r)) return ansicht(await verwerfenIntern(k, r, "inhalt_veraendert"));
      const befund = await scanAusfuehrenMitBefund(scanner, r.bytes, { fristMs: g.scanFristMs });
      if (befund.urteil === "befall") return ansicht(await verwerfenIntern(k, r, "scan_befall"));
      if (befund.urteil !== "sauber") {
        if (befund.code === SCAN_CODES.NICHT_KONFIGURIERT) {
          await protokollieren(k, "f7b.abgelehnt", id, { zustand: r.zustand, typ: r.kurz, groesse: r.groesse, anlass: "scanner_fehlt", code: "SCANNER_NICHT_KONFIGURIERT" });
        }
        const versuche = Number.isInteger(r.scanVersuche) && r.scanVersuche >= 0 ? r.scanVersuche + 1 : g.scanVersucheMax;
        r = { ...r, scanVersuche: versuche };
        if (r.scanVersuche >= g.scanVersucheMax) return ansicht(await verwerfenIntern(k, r, "scan_unmoeglich"));
        await speicherSchreiben(schluesselFuer(k.mandant, id), r);
        return ansicht(r);                                  // bleibt in `neu`: kein Weiterkommen ohne "sauber"
      }
      if (!uebergangErlaubt("neu", "geprueft", "scan_sauber")) throw new UploadFehler("UPLOAD_ZUSTAND");
      const neu = { ...r, zustand: "geprueft" };
      await speicherSchreiben(schluesselFuer(k.mandant, id), neu);
      await protokollieren(k, "f7b.geprueft", id, { zustand: "geprueft", typ: r.kurz, groesse: r.groesse, anlass: "scan_sauber" });
      return ansicht(neu);
    });
  }

  /** Freigabe durch eine berechtigte Person: geprueft → freigegeben (U5/U6/U8). */
  async function freigeben(sitzung, id) {
    const k = sitzungPruefen(sitzung);
    return nacheinander(`${k.mandant}:${id}`, async () => {
      const r = await fristPruefen(k, await holen(k, id));
      if (!uebergangErlaubt(r.zustand, "freigegeben", "freigabe")) throw new UploadFehler("UPLOAD_ZUSTAND");
      if (!inhaltIntakt(r)) { await verwerfenIntern(k, r, "inhalt_veraendert"); throw new UploadFehler("UPLOAD_ZUSTAND"); }
      await protokollieren(k, "f7b.freigegeben", id, { zustand: "freigegeben", typ: r.kurz, groesse: r.groesse, anlass: "freigabe" });
      const jetztMs = aktuelleZeit();
      const maxAusAnlage = typeof r.angelegt === "number" && Number.isFinite(r.angelegt)
        ? r.angelegt + originalDeckelMs
        : jetztMs + originalDeckelMs;
      const neu = { ...r, zustand: "freigegeben", ablauf: Math.min(r.ablauf, jetztMs + fristFreigegeben, maxAusAnlage) };
      await speicherSchreiben(schluesselFuer(k.mandant, id), neu);
      return ansicht(neu);
    });
  }

  /** Abbruch durch die Person oder fail-closed Scan-Abbruch: sofort gelöscht (Spezifikation F7B). */
  async function verwerfen(sitzung, id, opts = {}) {
    const k = sitzungPruefen(sitzung);
    const anlass = opts && typeof opts === "object" && opts.anlass === "scan_unmoeglich"
      ? "scan_unmoeglich"
      : "abbruch";
    return nacheinander(`${k.mandant}:${id}`, async () => ansicht(await verwerfenIntern(k, await holen(k, id), anlass)));
  }

  /** Nach bestätigter Übernahme des Auswertungsergebnisses: Original sofort löschen (E-16). */
  async function uebernommen(sitzung, id) {
    const k = sitzungPruefen(sitzung);
    return nacheinander(`${k.mandant}:${id}`, async () => {
      const r = await fristPruefen(k, await holen(k, id));
      if (r.zustand !== "freigegeben") throw new UploadFehler("UPLOAD_ZUSTAND");
      if (!inhaltIntakt(r)) { await verwerfenIntern(k, r, "inhalt_veraendert"); throw new UploadFehler("UPLOAD_ZUSTAND"); }
      return ansicht(await verwerfenIntern(k, r, "uebernommen"));
    });
  }

  /**
   * Hand-off an die spätere Auswertung: nur ein freigegebenes, unverändertes, nicht abgelaufenes Objekt des eigenen Betriebs gibt
   * seine Bytes her. Die Auswertung selbst (Schwärzung, Anbieter) ist nicht Teil dieses Dienstes.
   */
  async function freigegebenenInhalt(sitzung, id) {
    const k = sitzungPruefen(sitzung);
    return nacheinander(`${k.mandant}:${id}`, async () => {
      const r = await fristPruefen(k, await holen(k, id));
      if (r.zustand !== "freigegeben") throw new UploadFehler("UPLOAD_ZUSTAND");
      if (!inhaltIntakt(r)) { await verwerfenIntern(k, r, "inhalt_veraendert"); throw new UploadFehler("UPLOAD_ZUSTAND"); }
      return Object.freeze({ id, mime: r.mime, bytes: Buffer.from(r.bytes) });
    });
  }

  /**
   * Speichert einen lokal erzeugten, an den Dateihash gebundenen OCR-Zwischenstand,
   * den gewählten Zielmonat oder den bestätigten Entwurfs-Speicherstatus im selben
   * Quarantäne-Datensatz (gleiche 24-h-Frist, keine Fristverlängerung, sofortige
   * Löschung zusammen mit den Originalbytes).
   */
  async function zusatzSpeichern(sitzung, id, { ocrErgebnis, monat, entwurfGespeichert, bereinigungOffen, entwurfMeta } = {}) {
    const k = sitzungPruefen(sitzung);
    return nacheinander(`${k.mandant}:${id}`, async () => {
      const r = await fristPruefen(k, await holen(k, id));
      if (!HAELT_INHALT.includes(r.zustand)) throw new UploadFehler("UPLOAD_ZUSTAND");
      if (!inhaltIntakt(r)) { await verwerfenIntern(k, r, "inhalt_veraendert"); throw new UploadFehler("UPLOAD_ZUSTAND"); }
      let geaendert = false;
      const neu = { ...r };
      if (ocrErgebnis !== undefined) {
        const sauber = ocrErgebnisBereinigen(ocrErgebnis, r.hash);
        if (sauber) { neu.ocrErgebnis = sauber; geaendert = true; }
      }
      if (typeof monat === "string" && MONAT_MUSTER.test(monat)) {
        neu.monat = monat;
        geaendert = true;
      }
      if (entwurfGespeichert === true && r.zustand === "freigegeben") {
        neu.entwurfGespeichert = true;
        geaendert = true;
      }
      if (typeof bereinigungOffen === "boolean" && neu.entwurfGespeichert === true) {
        neu.bereinigungOffen = bereinigungOffen;
        geaendert = true;
      }
      if (entwurfMeta !== undefined && neu.entwurfGespeichert === true) {
        const metaSauber = entwurfMetaBereinigen(entwurfMeta);
        if (metaSauber) { neu.entwurfMeta = metaSauber; geaendert = true; }
      }
      if (!geaendert) return ansicht(r);
      await speicherSchreiben(schluesselFuer(k.mandant, id), neu);
      return ansicht(neu);
    });
  }

  /**
   * Vollständiger geprüfter Arbeitsstand für Vorschau & Entwurfsübernahme eines
   * freigegebenen Uploads (inkl. Hashbindung und lokalem OCR-Zwischenstand,
   * ohne Bytes zu löschen).
   */
  async function arbeitsstandLesen(sitzung, id) {
    const k = sitzungPruefen(sitzung);
    return nacheinander(`${k.mandant}:${id}`, async () => {
      const r = await fristPruefen(k, await holen(k, id));
      if (r.zustand !== "freigegeben") throw new UploadFehler("UPLOAD_ZUSTAND");
      if (!inhaltIntakt(r)) { await verwerfenIntern(k, r, "inhalt_veraendert"); throw new UploadFehler("UPLOAD_ZUSTAND"); }
      const ocr = r.ocrErgebnis && typeof r.ocrErgebnis === "object" && r.ocrErgebnis.hash === r.hash
        ? ocrErgebnisBereinigen(r.ocrErgebnis, r.hash)
        : null;
      return Object.freeze({
        id,
        zustand: r.zustand,
        mime: r.mime,
        bytes: Buffer.from(r.bytes),
        hash: r.hash,
        ablauf: r.ablauf,
        ocrErgebnis: ocr ? Object.freeze({ format: ocr.format, inhalt: ocr.inhalt, quelle: ocr.quelle }) : null,
      });
    });
  }

  /**
   * Fail-closed Aufbereitung für die spätere Bild-Auswertung (Reihenfolge: Boxen prüfen → optional schwärzen → Metadaten bereinigen).
   * - PDF wird fail-closed abgewiesen (`UPLOAD_TYP`), da hier kein PDF-Metadaten-Entferner vorliegt.
   * - Nicht-leere Schwärzungsboxen ohne konfigurierten `schwaerzer`-Port werden fail-closed abgewiesen (`SCHWAERZUNG_NICHT_KONFIGURIERT`),
   *   damit nie ungeschwärzte Pixel als aufbereitet zurückgegeben werden.
   */
  async function bereinigtenInhalt(sitzung, id, opts = {}) {
    const k = sitzungPruefen(sitzung);
    if (!opts || typeof opts !== "object" || Array.isArray(opts)
      || Object.keys(opts).some((feld) => feld !== "schwaerzungsBoxen")) {
      throw new UploadFehler("UPLOAD_EINGABE");
    }
    const schwaerzungsBoxen = opts.schwaerzungsBoxen === undefined ? [] : opts.schwaerzungsBoxen;
    return nacheinander(`${k.mandant}:${id}`, async () => {
      const r = await fristPruefen(k, await holen(k, id));
      if (r.zustand !== "freigegeben") throw new UploadFehler("UPLOAD_ZUSTAND");
      if (!inhaltIntakt(r)) { await verwerfenIntern(k, r, "inhalt_veraendert"); throw new UploadFehler("UPLOAD_ZUSTAND"); }
      if (r.mime !== "image/jpeg" && r.mime !== "image/png") throw new UploadFehler("UPLOAD_TYP");
      const boxPruefung = schwaerzungsBoxenPruefen(schwaerzungsBoxen);
      if (!boxPruefung.ok) throw new UploadFehler("UPLOAD_EINGABE");
      let arbeitsBytes = Buffer.from(r.bytes);
      if (boxPruefung.anzahl > 0) {
        if (!schwaerzerKonfiguriert(schwaerzer)) throw new UploadFehler("SCHWAERZUNG_NICHT_KONFIGURIERT");
        let geschwaerzt;
        try { geschwaerzt = await schwaerzer.schwaerzen(Buffer.from(arbeitsBytes), boxPruefung.boxen); }
        catch { throw new UploadFehler("UPLOAD_METADATEN"); }
        if (!(geschwaerzt instanceof Uint8Array) || geschwaerzt.length < 1 || geschwaerzt.length > g.bytesMax) {
          throw new UploadFehler("UPLOAD_METADATEN");
        }
        arbeitsBytes = Buffer.from(geschwaerzt);
      }
      const bereinigt = bildMetadatenBereinigen(arbeitsBytes);
      if (!bereinigt.ok || bereinigt.format !== r.kurz
        || !(bereinigt.bytes instanceof Uint8Array) || bereinigt.bytes.length < 1 || bereinigt.bytes.length > g.bytesMax) {
        throw new UploadFehler("UPLOAD_METADATEN");
      }
      const ausgabe = Buffer.from(bereinigt.bytes);
      return Object.freeze({
        id,
        mime: r.mime,
        bytes: ausgabe,
        sha256: sha256(ausgabe),
        entfernt: bereinigt.entfernt,
        entferntBytes: bereinigt.entferntBytes,
        schwaerzung: Object.freeze({
          anzahl: boxPruefung.anzahl,
          gesamtFlaeche: boxPruefung.gesamtFlaeche,
          angewandt: boxPruefung.anzahl > 0,
        }),
      });
    });
  }

  /** Betriebsstatus ohne Mandanten-, Datei- oder Geheimnisdaten (fail-closed). */
  function status() {
    let schalterAn = false;
    if (typeof o.schalter === "function") {
      try { schalterAn = o.schalter() === true; } catch { schalterAn = false; }
    }
    const hatScanner = scannerKonfiguriert(scanner);
    const hatSchwaerzer = schwaerzerKonfiguriert(schwaerzer);
    return Object.freeze({
      schalterAn,
      scannerKonfiguriert: hatScanner,
      scannerStatus: hatScanner ? "konfiguriert" : "SCANNER_NICHT_KONFIGURIERT",
      schwaerzerKonfiguriert: hatSchwaerzer,
      schwaerzerStatus: hatSchwaerzer ? "konfiguriert" : "SCHWAERZUNG_NICHT_KONFIGURIERT",
    });
  }

  /**
   * Authentifizierte Statusabfrage (Bundle-Q P3): prüft Rolle und Mandantensitzung, wirft bei
   * deaktiviertem Schalter aber nicht `UPLOAD_AUS`, damit UI/API den fail-closed Zustand lesen können.
   */
  function statusFuerSitzung(sitzung) {
    sitzungKernPruefen(sitzung);
    return status();
  }

  /** Löschzeitgeber: alles Abgelaufene des Betriebs löschen; verworfene Einträge nach der Frist ganz entfernen. */
  async function aufraeumenFuer(k) {
    let n = 0;
    for (const s of await speicherSchluessel(praefixFuer(k.mandant))) {
      const r = await speicherLesen(s);
      if (!r || typeof r !== "object" || r.mandant !== k.mandant
        || typeof r.id !== "string" || !ID_MUSTER.test(r.id)
        || s !== schluesselFuer(r.mandant, r.id)) {
        continue;
      }
      if (abgelaufen(r) || r.zustand === "verworfen") {
        await nacheinander(`${k.mandant}:${r.id}`, async () => {
          const aktuell = await speicherLesen(s);
          if (!aktuell || typeof aktuell !== "object" || aktuell.mandant !== k.mandant || aktuell.id !== r.id) return;
          if (abgelaufen(aktuell)) { await verwerfenIntern(k, aktuell, "frist"); n += 1; }
          else if (aktuell.zustand === "verworfen") {
            const ende = typeof aktuell.ende === "number" && Number.isFinite(aktuell.ende) ? aktuell.ende : 0;
            if (aktuelleZeit() - ende >= nachweisDeckelMs) await speicherLoeschen(s);
            else if ((aktuell.bytes !== null && aktuell.bytes !== undefined) || (aktuell.ocrErgebnis !== null && aktuell.ocrErgebnis !== undefined)) {
              await speicherSchreiben(s, { ...aktuell, bytes: null, ocrErgebnis: null });
            }
          }
        });
      }
    }
    return n;
  }
  async function aufraeumen(sitzung) { const k = sitzungPruefen(sitzung); return aufraeumenFuer(k); }

  /** Altersmarker für beschädigte/unlesbare f7b:-Einträge ohne eigene gültige Zeitangabe. */
  const defektGesehenSeit = new Map();
  const speicherMetaLesen = async (k) => {
    if (typeof speicher.metadaten !== "function") return null;
    try { return await speicher.metadaten(k); } catch { return null; }
  };
  const istDefektEintrag = (s, r) => (
    !r || typeof r !== "object" || Array.isArray(r)
    || typeof r.mandant !== "string" || !MANDANT_HASH_MUSTER.test(r.mandant)
    || typeof r.id !== "string" || !ID_MUSTER.test(r.id)
    || s !== schluesselFuer(r.mandant, r.id)
    || (!HAELT_INHALT.includes(r.zustand) && r.zustand !== "verworfen")
  );
  async function defektAlterBestimmen(s, r, jetztMs) {
    if (r && typeof r === "object" && !Array.isArray(r)) {
      if (typeof r.angelegt === "number" && Number.isFinite(r.angelegt)) return r.angelegt;
      if (typeof r.ende === "number" && Number.isFinite(r.ende)) return r.ende;
    }
    const meta = await speicherMetaLesen(s);
    if (meta && typeof meta === "object" && typeof meta.angelegt === "number" && Number.isFinite(meta.angelegt)) {
      return meta.angelegt;
    }
    if (!defektGesehenSeit.has(s)) defektGesehenSeit.set(s, jetztMs);
    return defektGesehenSeit.get(s);
  }

  /** Mandantenübergreifender Aufräumlauf (nur serverintern, z. B. für periodischen Timer inaktiver Mandanten). */
  async function aufraeumenAlle() {
    let n = 0;
    let unvollstaendig = false;
    const geseheneDefekte = new Set();
    for (const s of await speicherSchluessel(SCHLUESSEL_PRAEFIX)) {
      try {
        const r = await speicherLesen(s);
        if (istDefektEintrag(s, r)) {
          geseheneDefekte.add(s);
          const jetztMs = aktuelleZeit();
          const bezugsZeit = await defektAlterBestimmen(s, r, jetztMs);
          if (jetztMs - bezugsZeit >= originalDeckelMs) {
            await speicherLoeschen(s);
            defektGesehenSeit.delete(s);
            n += 1;
          } else if (typeof o.fristMelden === "function") {
            try { o.fristMelden(Math.max(0, originalDeckelMs - (jetztMs - bezugsZeit))); } catch { /* s. o. */ }
          }
          continue;
        }
        defektGesehenSeit.delete(s);
        if (abgelaufen(r) || r.zustand === "verworfen") {
          const kPseudo = { mandant: r.mandant, rolle: "system", betrieb12: r.mandant.slice(0, 12) };
          await nacheinander(`${r.mandant}:${r.id}`, async () => {
            const aktuell = await speicherLesen(s);
            if (!aktuell || typeof aktuell !== "object" || aktuell.mandant !== r.mandant || aktuell.id !== r.id) return;
            if (abgelaufen(aktuell)) {
              await verwerfenIntern(kPseudo, aktuell, "frist");
              n += 1;
            } else if (aktuell.zustand === "verworfen") {
              const ende = typeof aktuell.ende === "number" && Number.isFinite(aktuell.ende) ? aktuell.ende : 0;
              if (aktuelleZeit() - ende >= nachweisDeckelMs) await speicherLoeschen(s);
              else if ((aktuell.bytes !== null && aktuell.bytes !== undefined) || (aktuell.ocrErgebnis !== null && aktuell.ocrErgebnis !== undefined)) {
                await speicherSchreiben(s, { ...aktuell, bytes: null, ocrErgebnis: null, bereinigungOffen: false });
              } else {
                meldeFrist(aktuell);
              }
            } else {
              meldeFrist(aktuell);
            }
          });
        } else {
          meldeFrist(r);
        }
      } catch {
        // Ein defekter Datensatz darf die Frist der folgenden Betriebe nicht verschieben.
        unvollstaendig = true;
      }
    }
    for (const key of [...defektGesehenSeit.keys()]) {
      if (!geseheneDefekte.has(key)) defektGesehenSeit.delete(key);
    }
    if (unvollstaendig) throw new UploadFehler("UPLOAD_INTERN");
    return n;
  }

  return Object.freeze({
    hochladen,
    pruefen,
    freigeben,
    verwerfen,
    uebernommen,
    lesen,
    detailLesen,
    offeneAuflisten,
    geprueftenInhaltLesen,
    freigegebenenInhalt,
    zusatzSpeichern,
    arbeitsstandLesen,
    bereinigtenInhalt,
    aufraeumen,
    aufraeumenAlle,
    status,
    statusFuerSitzung,
  });
}
