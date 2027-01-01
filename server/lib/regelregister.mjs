/* ==========================================================================
   REGELREGISTER — geschütztes Laufzeitregister der Aufbewahrungsregeln (W210, N-07 a) — BIBLIOTHEK, dunkel

   Betreiberentscheidung 06.12.2026, N-07 a: Das Regelregister bekommt einen geschützten Schreibweg. Verbindlich:
   frischer zweiter Faktor des Betreibers (am Endpunkt, funktionen/daten.mjs), Änderungshistorie, Pflichtbegründung,
   dokumentierte Rechtsgrundlage, Versionierung, Auswirkungsvorschau, KEINE sofortige Löschung durch eine Regeländerung,
   gesonderte Freigabe einer produktiven Löschwirkung, Berücksichtigung der Sperren.

   Diese Datei ist rein (keine Ablage, keine Uhr; der Stichtag kommt herein). Sie enthält:
     Datenmodell      { format: 1, regeln: { <Regelname>: { versionen: [Fassung…] } }, historie: [Eintrag…] }
                      Fassungen und Historie sind nur anhängend. Jeder Historieneintrag trägt den Hash seines Vorgängers
                      und seinen eigenen (SHA-256 über die kanonische Form): Änderungen im Nachhinein fallen auf
                      (registerPruefen). Das ist Manipulationsanzeige, kein Schutz gegen einen Schreiber mit Zugriff auf die
                      Ablage; der Schutz liegt im Schreibweg (Betreiber, frischer Faktor) und in der Ablage.
     Antrag           antragPruefen: Regelname aus der Tafel, Status „bestaetigt“ oder „vorlaeufig“, Pflichtbegründung
                      (20 bis 500 Zeichen), bei „bestaetigt“ dokumentierte Rechtsgrundlage (Quelle, Fundstelle, Fassung,
                      Prüftag), optionale Regelfrist in Monaten (nur Betriebsfristen; Plandaten nie unter PLANDATEN_MINDEST),
                      Gültigkeit frühestens KARENZ_TAGE nach heute. Eine Änderung wirkt also nie am Tag ihrer Beschlussfassung.
     Vorschau         auswirkungsvorschau: rechnet mit den reinen Zählern des Löschlaufs (aufbewahrung.mjs vorschau), was am
                      Gültigkeitstag zusätzlich fällig würde bzw. entfiele, und was zulässige Sperren zurückhalten. Nur Zahlen
                      und Kennungen, nichts wird verändert. Der Hash bindet Antrag, Tag und Zahlen; ohne passende Vorschau am
                      selben Tag wird nichts angewendet (aenderungAnwenden).
     Wirkung          Zweistufiger, fail-closed geschützter Freigabemechanismus über `server/lib/betreiber-freigaben.mjs`:
                      1. `regelregisterWirksam()` (`REGELREGISTER_WIRKSAM` / `CENTRIC_REGELREGISTER_WIRKSAM`):
                         Überlagert in `wirksameRegeln` ausschließlich hashketten-integre, gegen den externen Hash-Anker
                         geprüfte Registerfassungen ab `heute >= gueltigAb` (frühestens `KARENZ_TAGE = 30` nach Beschluss).
                         Schutzfassungen (Rückstufung auf `vorlaeufig`, Frist-Untergrenzen `regelfristMonate`) wirken sofort.
                      2. `loeschwirkungFreigegeben()` (`LOESCHWIRKUNG_FREIGEGEBEN` / `CENTRIC_LOESCHWIRKUNG_FREIGABE`):
                         Gibt löschende Hochstufungen (`vorlaeufig → bestaetigt`) und nachgelagerte Löschwege gesondert frei.
                      Beide Schalter stehen standardmäßig auf `false`; Not-Aus erzwingt jederzeit `false`.
                      Datenschutzlauf, Aufbewahrung, Löschregeln und Sicherungen behalten ihre Modulgrenze (Test W2).

   Regelfrist (`monate`): gilt als Untergrenze der Frist des Betriebs (die Vorschau rechnet mit dem Größeren), nie als Kürzung.
   Keine rechtliche Festlegung: Frist, Rechtsgrundlage und Prüftag stammen vom Betreiber und werden nur dokumentiert.
   ========================================================================== */
import { createHash, createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import { constants } from "node:fs";
import { lstat, mkdir, open, rename, rm } from "node:fs/promises";
import path from "node:path";
import { LOESCHREGELN, gesperrteArten, regelStatus, regelnFuer } from "./loeschregeln.mjs";
import { FRIST_GRENZEN, PLANDATEN_MINDEST, aufbewahrungFehler, fristen, vorschau } from "./aufbewahrung.mjs";
import { freigabeMeta, istFreigegeben } from "./betreiber-freigaben-leser.mjs";

export const REGISTER_FORMAT = 1;
/** Dateiname des externen Hash-Ankers unter CENTRIC_ZUSTAND (W210 M1, Muster kontowiderrufbuch.mjs). */
export const REGISTER_ANKER_DATEI = "regelregister-anker.json";
export const REGISTER_ANKER_FORMAT = 1;
/** Tage zwischen Beschluss und Gültigkeit: eine Regeländerung löscht nie am selben Tag (N-07 a). */
export const KARENZ_TAGE = 30;
/** Kanonische Schlüssel und Umgebungsvariablen der Sperren 09 & 10 in `betreiber-freigaben.mjs`. */
export const LOESCHWIRKUNG_FREIGEGEBEN_KEY = "LOESCHWIRKUNG_FREIGEGEBEN";
export const LOESCHWIRKUNG_FREIGEGEBEN_ENV = "CENTRIC_LOESCHWIRKUNG_FREIGABE";
export const REGELREGISTER_WIRKSAM_KEY = "REGELREGISTER_WIRKSAM";
export const REGELREGISTER_WIRKSAM_ENV = "CENTRIC_REGELREGISTER_WIRKSAM";

/**
 * Dynamische Laufzeitprüfung der produktiven Löschwirkung (`09. LOESCHWIRKUNG_FREIGEGEBEN`).
 * Default ohne Freigabe: `false`. Not-Aus oder defekte Hashkette erzwingen `false`.
 */
export const loeschwirkungFreigegeben = () => istFreigegeben(LOESCHWIRKUNG_FREIGEGEBEN_KEY) === true;

/**
 * Dynamische Laufzeitprüfung der Regelregister-Überlagerung (`10. REGELREGISTER_WIRKSAM`).
 * Default ohne Freigabe: `false`. Not-Aus oder defekte Hashkette erzwingen `false`.
 */
export const regelregisterWirksam = () => istFreigegeben(REGELREGISTER_WIRKSAM_KEY) === true;

/** Vollständiger Diagnosestatus beider Freigabetore aus `betreiber-freigaben.mjs`. */
export function regelregisterFreigabeStatus() {
  const lw = freigabeMeta(LOESCHWIRKUNG_FREIGEGEBEN_KEY);
  const rr = freigabeMeta(REGELREGISTER_WIRKSAM_KEY);
  return Object.freeze({
    loeschwirkungFreigegeben: Boolean(lw && lw.aktiv === true),
    regelregisterWirksam: Boolean(rr && rr.aktiv === true),
    notAusLoeschwirkung: Boolean(lw && lw.notAus === true),
    notAusRegelregister: Boolean(rr && rr.notAus === true),
    quelleLoeschwirkung: lw ? lw.quelle : "default",
    quelleRegelregister: rr ? rr.quelle : "default",
  });
}

/** Start-/Default-Abbild der produktiven Löschfreigabe (fail-closed false ohne aktive Freigabe); Laufzeitpfade nutzen `loeschwirkungFreigegeben()`. */
export const LOESCHWIRKUNG_FREIGEGEBEN = loeschwirkungFreigegeben();
/** Start-/Default-Abbild der Regelregister-Überlagerung (fail-closed false ohne aktive Freigabe); Laufzeitpfade nutzen `regelregisterWirksam()`. */
export const REGELREGISTER_WIRKSAM = regelregisterWirksam();
export const REGEL_STATUS = Object.freeze(["bestaetigt", "vorlaeufig"]);
export const BEGRUENDUNG_GRENZEN = Object.freeze({ min: 20, max: 500 });
/** Regeln mit Frist des Betriebs (kundenseitig einstellbar): Name → Feld in `aufbewahrung`. */
export const FRIST_FELDER = Object.freeze({
  plandaten: "plandatenMonate",
  stammdaten: "stammdatenMonate",
  gruende: "gruendeMonate",
  mitteilungen: "mitteilungenMonate",
  aushaenge: "aushaengeMonate",
  aushaengeOhneAblauf: "aushaengeOhneAblaufMonate",
  wuensche: "wuenscheMonate",
  schichttausch: "schichttauschMonate",
  antraegeZurueckgezogen: "antraegeZurueckgezogenMonate",
  abwesenheitsantraege: "abwesenheitsantraegeMonate",
  uebergaben: "uebergabenMonate",
  notrufe: "notrufeMonate",
  systembenachrichtigungen: "systembenachrichtigungenMonate",
  moduldaten: "moduldatenMonate",
  modulprotokoll: "modulprotokollMonate",
  qualifikationenAbgelaufen: "qualifikationenAbgelaufenMonate",
  unterweisungen: "unterweisungenMonate",
  beauftragungen: "beauftragungenMonate",
  wachbuch: "wachbuchMonate",
  objektberichte: "objektberichteMonate",
  tarifversionen: "tarifversionenMonate",
  lohnunterlagen: "lohnunterlagenMonate",
  planhistorie: "planhistorieMonate",
});
const UNTERGRENZE = Object.freeze({
  plandaten: PLANDATEN_MINDEST,
  lohnunterlagen: PLANDATEN_MINDEST,
  moduldaten: PLANDATEN_MINDEST,
  uebergaben: PLANDATEN_MINDEST,
});
const NULL_HASH = "0".repeat(64);
const JE_MAX = 500;

const objekt = (x) => !!x && typeof x === "object" && !Array.isArray(x);
const hat = (o, k) => Object.prototype.hasOwnProperty.call(o, k);
const TAG = /^\d{4}-\d{2}-\d{2}$/;
const tagGueltig = (t) => typeof t === "string" && TAG.test(t) && !Number.isNaN(Date.parse(`${t}T00:00:00Z`))
  && new Date(`${t}T00:00:00Z`).toISOString().slice(0, 10) === t;
const plusTage = (t, n) => {
  if (!tagGueltig(t) || !Number.isFinite(n)) return null;
  const d = new Date(Date.parse(`${t}T00:00:00Z`) + n * 86400000);
  return d.getUTCFullYear() < 0 || d.getUTCFullYear() > 9999 ? null : d.toISOString().slice(0, 10);
};
const steuerzeichen = (w) => [...w].some((c) => c.charCodeAt(0) < 32 || c.charCodeAt(0) === 127);
const text = (w, min, max) => typeof w === "string" && !steuerzeichen(w) && w.trim().length >= min && w.trim().length <= max;

/** Kanonische Form (Schlüssel sortiert) für Hashes. */
function kanonisch(x) {
  if (x === undefined) return "null";
  if (x === null || typeof x !== "object") return JSON.stringify(x);
  if (Array.isArray(x)) return `[${x.map(kanonisch).join(",")}]`;
  return `{${Object.keys(x).filter((k) => x[k] !== undefined).sort().map((k) => `${JSON.stringify(k)}:${kanonisch(x[k])}`).join(",")}}`;
}
const sha = (x) => createHash("sha256").update(kanonisch(x)).digest("hex");

export const registerLeer = () => ({ format: REGISTER_FORMAT, regeln: {}, historie: [] });

const absage = (/** @type {string} */ code, /** @type {string} */ grund, status = 422) => /** @type {{ok: false, code: string, grund: string, status: number}} */ ({ ok: false, code, grund, status });

/** Die Rechtsgrundlage in Normalform, oder null (ungültig). */
function rechtNormal(r) {
  if (!objekt(r) || Object.keys(r).some((k) => !["quelle", "fundstelle", "fassung", "geprueftAm"].includes(k))) return null;
  if (!text(r.quelle, 3, 200) || !text(r.fundstelle, 3, 200) || !text(r.fassung, 1, 100) || !tagGueltig(r.geprueftAm)) return null;
  return { quelle: r.quelle.trim(), fundstelle: r.fundstelle.trim(), fassung: r.fassung.trim(), geprueftAm: r.geprueftAm };
}

/** Letzte (höchste) Fassung einer Regel, oder null. */
const letzte = (register, name) => {
  const v = register && objekt(register.regeln) && hat(register.regeln, name) ? register.regeln[name].versionen : null;
  return Array.isArray(v) && v.length ? v[v.length - 1] : null;
};

/**
 * Antrag prüfen und normalisieren. Reihenfolge der Absagen: Angaben, Regel, Status, Begründung, Rechtsgrundlage, Frist,
 * Karenz, Reihenfolge, keine Änderung.
 * @param {any} a @param {{register?: any, regeln?: Record<string, any>, heute: string}} o
 * @returns {{ok: true, antrag: any} | {ok: false, code: string, grund: string, status: number}}
 */
export function antragPruefen(a, { register = registerLeer(), regeln = LOESCHREGELN, heute } = /** @type {any} */ ({})) {
  if (!objekt(a) || Object.keys(a).some((k) => !["name", "status", "monate", "begruendung", "rechtsgrundlage", "gueltigAb"].includes(k)))
    return absage("ANGABEN", "Angaben: name, status, begruendung, rechtsgrundlage, gueltigAb und optional monate.", 400);
  if (!tagGueltig(heute)) return absage("DATUM", "Kein gültiges Datum.", 400);
  if (typeof a.name !== "string" || !hat(regeln, a.name)) return absage("REGEL", "Diese Regel gibt es nicht.", 404);
  if (!REGEL_STATUS.includes(a.status)) return absage("STATUS", "Status: bestaetigt oder vorlaeufig.");
  if (!text(a.begruendung, BEGRUENDUNG_GRENZEN.min, BEGRUENDUNG_GRENZEN.max))
    return absage("BEGRUENDUNG", `Die Begründung ist Pflicht (${BEGRUENDUNG_GRENZEN.min} bis ${BEGRUENDUNG_GRENZEN.max} Zeichen, ohne Steuerzeichen).`);
  let recht = null;
  if (a.rechtsgrundlage !== undefined && a.rechtsgrundlage !== null) {
    recht = rechtNormal(a.rechtsgrundlage);
    if (!recht || recht.geprueftAm > heute) return absage("RECHTSGRUNDLAGE", "Rechtsgrundlage: Quelle, Fundstelle, Fassung und Prüftag (nicht in der Zukunft).");
  } else if (a.status === "bestaetigt") return absage("RECHTSGRUNDLAGE", "Bestätigen verlangt eine dokumentierte Rechtsgrundlage.");
  let monate = null;
  if (a.monate !== undefined && a.monate !== null) {
    if (typeof a.monate !== "number" || !Number.isInteger(a.monate) || a.monate < FRIST_GRENZEN.min || a.monate > FRIST_GRENZEN.max
      || !hat(FRIST_FELDER, a.name) || a.monate < (UNTERGRENZE[a.name] || 0))
      return absage("FRIST", `Regelfrist: nur für kundenseitig einstellbare Datenklassen, ganze Monate von ${FRIST_GRENZEN.min} bis ${FRIST_GRENZEN.max}`
        + `, Plandaten/Lohnunterlagen/Moduldaten/Übergaben nicht unter ${PLANDATEN_MINDEST}.`);
    monate = a.monate;
  }
  const fruehestens = plusTage(heute, KARENZ_TAGE);
  if (!tagGueltig(a.gueltigAb) || !fruehestens || a.gueltigAb < fruehestens)
    return absage("KARENZ", `Eine Regeländerung gilt frühestens ${KARENZ_TAGE} Tage nach dem Beschluss und löscht nie sofort.`);
  const vor = letzte(register, a.name);
  if (vor && a.gueltigAb <= vor.gueltigAb) return absage("REIHENFOLGE", "Die neue Fassung muss nach der letzten gelten.", 409);
  const stand = vor ? { status: vor.status, monate: vor.monate } : { status: regelStatus(regeln[a.name], heute), monate: null };
  if (stand.status === a.status && stand.monate === monate) return absage("KEINE_AENDERUNG", "Das ist schon der Stand.", 409);
  return { ok: true, antrag: { name: a.name, status: a.status, monate, begruendung: a.begruendung.trim(), rechtsgrundlage: recht, gueltigAb: a.gueltigAb } };
}

export const antragHash = (antrag) => sha(antrag);

/* Die Tafel, als gälte der Antrag am Gültigkeitstag — nur für die Vorschau. */
function ueberlagert(regeln, antrag) {
  const r = regeln[antrag.name];
  let neu;
  if (r.status === "regelstatus") {
    const g = antrag.rechtsgrundlage;
    neu = { ...r, quelle: antrag.status === "bestaetigt" && g
      ? { ...r.quelle, pruefstatus: "geprueft", quelle: g.quelle, fundstelle: g.fundstelle, fassung: g.fassung, gueltigAb: antrag.gueltigAb, geprueftAm: g.geprueftAm }
      : { ...r.quelle, pruefstatus: "vorlaeufig" } };
  } else neu = { ...r, status: antrag.status };
  return { ...regeln, [antrag.name]: neu };
}

/**
 * Auswirkungsvorschau: Was würde am Gültigkeitstag des Antrags zusätzlich fällig, was entfiele, was halten zulässige Sperren zurück?
 * Verändert nichts, liefert nur Zahlen und Kennungen (Raum, Betrieb).
 * @param {Array<{raum: string, mandanten: any[]}>} raeume @param {any} antrag normalisiert (antragPruefen)
 * @param {{regeln?: Record<string, any>, sperren?: Set<string>, heute: string}} o  sperren: zulässige Aufbewahrungssperren (Codes wie SPERR_CODES)
 */
export function auswirkungsvorschau(raeume, antrag, { regeln = LOESCHREGELN, sperren, heute } = /** @type {any} */ ({})) {
  const erhoben = sperren instanceof Set;   // ohne übergebene Sperren ist „zurückgehalten durch Sperren“ NICHT erhoben (G1)
  if (!erhoben) sperren = new Set();
  const tag = antrag.gueltigAb;
  const hyp = ueberlagert(regeln, antrag);
  const g0 = new Set([...gesperrteArten(regeln, tag), ...sperren]);
  const gOhne = gesperrteArten(hyp, tag);
  const g1 = new Set([...gOhne, ...sperren]);
  const r0 = regelnFuer(regeln), r1 = regelnFuer(hyp);
  const feld = hat(FRIST_FELDER, antrag.name) ? FRIST_FELDER[antrag.name] : null;
  let betriebe = 0, uebersprungen = 0, zusaetzlich = 0, entfaellt = 0, durchSperreZurueck = 0, raumZahl = 0;
  const je = [];
  for (const r of Array.isArray(raeume) ? raeume : []) {
    raumZahl++;
    for (const m of r && Array.isArray(r.mandanten) ? r.mandanten : []) {
      if (!objekt(m) || !Array.isArray(m.personen) || aufbewahrungFehler(m.aufbewahrung)) { uebersprungen++; continue; }
      try {
        const fBasis = fristen(m);
        const altAufb = objekt(m.aufbewahrung) ? m.aufbewahrung : {};
        const rohWert = feld ? (fBasis[feld] ?? altAufb[feld]) : undefined;
        const basisWert = typeof rohWert === "number" && Number.isFinite(rohWert) ? rohWert : 0;
        const m1 = feld && antrag.monate !== null ? { ...m, aufbewahrung: { ...fBasis, [feld]: Math.max(basisWert, antrag.monate) } } : m;
        const v0 = vorschau(m, tag, { gesperrt: g0, regeln: r0 });
        const v1 = vorschau(m1, tag, { gesperrt: g1, regeln: r1 });
        const vOhne = vorschau(m1, tag, { gesperrt: gOhne, regeln: r1 });
        const d = v1.gesamt - v0.gesamt;
        const z = Math.max(0, d), e = Math.max(0, -d), s = Math.max(0, vOhne.gesamt - v1.gesamt);
        betriebe++; zusaetzlich += z; entfaellt += e; durchSperreZurueck += s;
        if (z || e || s) je.push({ raum: String(r.raum), betrieb: String(m.id), zusaetzlich: z, entfaellt: e, durchSperreZurueck: erhoben ? s : null });
      } catch { uebersprungen++; }
    }
  }
  const ergebnis = { stand: heute, tag, regel: antrag.name, status: antrag.status, antragHash: antragHash(antrag), raeume: raumZahl, betriebe, uebersprungen,
    zusaetzlich, entfaellt, sperrenErhoben: erhoben, durchSperreZurueck: erhoben ? durchSperreZurueck : null, je: je.slice(0, JE_MAX), jeGekuerzt: je.length > JE_MAX, keineWirkung: true,
    hinweis: "Nur Zahlen. Das Register wirkt nicht auf den Löschlauf, solange die produktive Löschwirkung nicht gesondert freigegeben ist." };
  return { ...ergebnis, hash: sha(ergebnis) };
}

const VERSION_SCHLUESSEL = ["nr", "status", "monate", "begruendung", "rechtsgrundlage", "gueltigAb", "beschlossenAm", "durch", "loeschwirkung"];
const EINTRAG_SCHLUESSEL = ["nr", "art", "regel", "version", "am", "durch", "status", "monate", "gueltigAb", "begruendung", "rechtsgrundlage", "vorschau", "vorher", "hash"];
const gleichSchluessel = (o, soll) => Object.keys(o).sort().join() === [...soll].sort().join();
const hashEintrag = (e) => { const { hash: _h, ...rest } = e; void _h; return sha(rest); };

/**
 * Ist das Register unversehrt? Format, Schlüssel, Fassungsnummern, Hashkette, Übereinstimmung von Fassung und Historie.
 * @param {any} reg @returns {{ok: true} | {ok: false, grund: string}}
 */
export function registerPruefen(reg) {
  const f = (grund) => ({ ok: false, grund });
  if (!objekt(reg) || !gleichSchluessel(reg, ["format", "regeln", "historie"]) || reg.format !== REGISTER_FORMAT) return f("Format");
  if (!objekt(reg.regeln) || !Array.isArray(reg.historie)) return f("Aufbau");
  let anzahl = 0;
  const fassungen = new Map();
  for (const [name, r] of Object.entries(reg.regeln)) {
    if (!hat(LOESCHREGELN, name) || !objekt(r) || !gleichSchluessel(r, ["versionen"]) || !Array.isArray(r.versionen) || !r.versionen.length) return f(`Regel ${name}`);
    let vorTag = "";
    for (const [i, v] of r.versionen.entries()) {
      if (!objekt(v) || !gleichSchluessel(v, VERSION_SCHLUESSEL) || v.nr !== i + 1 || !REGEL_STATUS.includes(v.status)
        || !(v.monate === null || (Number.isInteger(v.monate) && v.monate >= FRIST_GRENZEN.min && v.monate <= FRIST_GRENZEN.max))
        || !text(v.begruendung, BEGRUENDUNG_GRENZEN.min, BEGRUENDUNG_GRENZEN.max) || !tagGueltig(v.gueltigAb) || !tagGueltig(v.beschlossenAm)
        || v.gueltigAb <= vorTag || !text(v.durch, 1, 80) || !objekt(v.loeschwirkung) || !gleichSchluessel(v.loeschwirkung, ["freigegeben"])
        || v.loeschwirkung.freigegeben !== false || (v.rechtsgrundlage !== null && !rechtNormal(v.rechtsgrundlage))
        || (v.monate !== null && (!hat(FRIST_FELDER, name) || v.monate < (UNTERGRENZE[name] || 0)))
        || !plusTage(v.beschlossenAm, KARENZ_TAGE) || v.gueltigAb < plusTage(v.beschlossenAm, KARENZ_TAGE) || (v.rechtsgrundlage !== null && v.rechtsgrundlage.geprueftAm > v.beschlossenAm)
        || (v.status === "bestaetigt" && v.rechtsgrundlage === null)) return f(`Fassung ${name} ${i + 1}`);
      vorTag = v.gueltigAb;
      fassungen.set(`${name}#${v.nr}`, v);
      anzahl++;
    }
  }
  if (reg.historie.length !== anzahl) return f("Historie unvollständig");
  let vorher = NULL_HASH;
  const gesehen = new Set();
  for (const [i, e] of reg.historie.entries()) {
    if (!objekt(e) || !gleichSchluessel(e, EINTRAG_SCHLUESSEL) || e.nr !== i + 1 || e.art !== "regel-geaendert" || e.vorher !== vorher || e.hash !== hashEintrag(e)) return f(`Eintrag ${i + 1}`);
    const v = fassungen.get(`${e.regel}#${e.version}`);
    if (!v || gesehen.has(`${e.regel}#${e.version}`) || v.status !== e.status || v.monate !== e.monate || v.gueltigAb !== e.gueltigAb || v.begruendung !== e.begruendung
      || v.durch !== e.durch || v.beschlossenAm !== e.am || kanonisch(v.rechtsgrundlage) !== kanonisch(e.rechtsgrundlage)) return f(`Eintrag ${i + 1} ≠ Fassung`);
    gesehen.add(`${e.regel}#${e.version}`);
    vorher = e.hash;
  }
  return { ok: true };
}

/**
 * Neue Fassung anhängen — nur mit gültigem Register, gültigem Antrag und der zum Antrag passenden Vorschau desselben Tages.
 * @param {any} register @param {any} antrag @param {any} vor Vorschau (auswirkungsvorschau)
 * @param {{regeln?: Record<string, any>, heute: string, durch: string}} o
 * @returns {{ok: true, register: any, version: any, eintrag: any} | {ok: false, code: string, grund: string, status: number}}
 */
export function aenderungAnwenden(register, antrag, vor, { regeln = LOESCHREGELN, heute, durch } = /** @type {any} */ ({})) {
  if (!registerPruefen(register).ok) return absage("REGISTER_UNGUELTIG", "Das Register ist nicht unversehrt; nichts geändert.", 503);
  if (typeof durch !== "string" || !/^[A-Za-z0-9._:-]{1,80}$/.test(durch)) return absage("DURCH", "Die Kennung des Betreibers fehlt.", 400);
  const p = antragPruefen(antrag, { register, regeln, heute });
  if (p.ok !== true) return p;
  const a = p.antrag;
  if (!objekt(vor) || typeof vor.hash !== "string") return absage("VORSCHAU_FEHLT", "Zuerst die Auswirkungsvorschau ansehen.", 409);
  const { hash, ...rest } = vor;
  if (sha(rest) !== hash || vor.antragHash !== antragHash(a) || vor.tag !== a.gueltigAb || vor.stand !== heute || vor.regel !== a.name)
    return absage("VORSCHAU_ABWEICHEND", "Die Vorschau passt nicht zum Antrag oder ist nicht von heute. Bitte neu ansehen.", 409);
  const alt = register.regeln[a.name];
  const version = { nr: alt ? alt.versionen.length + 1 : 1, status: a.status, monate: a.monate, begruendung: a.begruendung, rechtsgrundlage: a.rechtsgrundlage,
    gueltigAb: a.gueltigAb, beschlossenAm: heute, durch, loeschwirkung: { freigegeben: false } };
  const vorher = register.historie.length ? register.historie[register.historie.length - 1].hash : NULL_HASH;
  const e0 = { nr: register.historie.length + 1, art: "regel-geaendert", regel: a.name, version: version.nr, am: heute, durch, status: a.status, monate: a.monate,
    gueltigAb: a.gueltigAb, begruendung: a.begruendung, rechtsgrundlage: a.rechtsgrundlage,
    vorschau: { tag: vor.tag, hash: vor.hash, betriebe: vor.betriebe, zusaetzlich: vor.zusaetzlich, entfaellt: vor.entfaellt, durchSperreZurueck: vor.durchSperreZurueck }, vorher };
  const eintrag = { ...e0, hash: hashEintrag(e0) };
  const neu = { format: REGISTER_FORMAT,
    regeln: { ...register.regeln, [a.name]: { versionen: [...(alt ? alt.versionen : []), version] } },
    historie: [...register.historie, eintrag] };
  return { ok: true, register: neu, version, eintrag };
}

/** Die am Stichtag geltende Fassung einer Regel (höchste Nummer mit gueltigAb ≤ heute und erfüllter Karenz), sonst null. */
export function wirksameVersion(register, name, heute) {
  if (!tagGueltig(heute)) return null;
  const v = objekt(register) && objekt(register.regeln) && hat(register.regeln, name) ? register.regeln[name].versionen : [];
  const gilt = (Array.isArray(v) ? v : []).filter((x) => {
    if (!objekt(x) || !tagGueltig(x.gueltigAb) || x.gueltigAb > heute) return false;
    if (tagGueltig(x.beschlossenAm)) {
      const fruehestens = plusTage(x.beschlossenAm, KARENZ_TAGE);
      if (!fruehestens || x.gueltigAb < fruehestens) return false;
    }
    return true;
  });
  return gilt.length ? gilt[gilt.length - 1] : null;
}

const kurz = (v) => (v ? { nr: v.nr, status: v.status, monate: v.monate, gueltigAb: v.gueltigAb, beschlossenAm: v.beschlossenAm, begruendung: v.begruendung, rechtsgrundlage: v.rechtsgrundlage } : null);

/** Ansicht für den Betreiber: je Regel der Stand der Tafel (maßgeblich), die wirksame und die geplante Fassung. */
export function registerAnsicht(register, regeln = LOESCHREGELN, heute = undefined, optionen = {}) {
  const opt = objekt(optionen) ? optionen : {};
  const freigabeStand = regelregisterFreigabeStatus();
  const wirksamAktiv = freigabeStand.notAusRegelregister
    ? false
    : (hat(opt, "wirksam") && opt.wirksam !== undefined
      ? opt.wirksam === true
      : freigabeStand.regelregisterWirksam);
  const loeschFrei = !freigabeStand.notAusLoeschwirkung && (
    hat(opt, "loeschwirkung") && opt.loeschwirkung !== undefined
      ? opt.loeschwirkung === true
      : (hat(opt, "loeschwirkungFreigegeben") && opt.loeschwirkungFreigegeben !== undefined
        ? opt.loeschwirkungFreigegeben === true
        : freigabeStand.loeschwirkungFreigegeben)
  );
  return Object.keys(regeln).map((name) => {
    const alle = objekt(register) && objekt(register.regeln) && hat(register.regeln, name) ? register.regeln[name].versionen : [];
    const akt = wirksameVersion(register, name, heute);
    const basisStatus = regelStatus(regeln[name], heute);
    const wirkt = Boolean(
      wirksamAktiv
      && akt !== null
      && (akt.status === "vorlaeufig"
        || (akt.monate !== null && hat(FRIST_FELDER, name))
        || basisStatus === "bestaetigt"
        || loeschFrei),
    );
    return { name, regelId: regeln[name] && regeln[name].regelId ? String(regeln[name].regelId) : null, tafelStatus: basisStatus,
      versionen: alle.length, wirksam: kurz(akt), geplant: kurz(alle.find((v) => v.gueltigAb > heute) || null),
      wirktAufLoeschlauf: wirkt };
  });
}

/**
 * Die Regeln, die der Löschlauf verwendet.
 * Vorgabe (`regelregisterWirksam() === false` oder Not-Aus): IMMER die Tafel selbst — exakt dasselbe Objekt.
 * Bei aktivem `regelregisterWirksam()` (oder explizitem `wirksam: true` ohne Not-Aus): nur ein unversehrtes, gültig
 * gegen den externen Hash-Anker geprüftes Register wird überlagert; manipulierte, gekürzte, zurückgerollte oder
 * (bei Einträgen) unverankerte Stände werden fail-closed abgewiesen (`RegelregisterAnkerFehler`).
 * Explizites `loeschwirkungFreigegeben: false` / `loeschwirkung: false` gibt unverändert die Originaltafel zurück.
 * Sonst wirken Schutzfassungen (Rückstufung auf `vorlaeufig`, Frist-Untergrenzen `regelfristMonate`) sofort bei aktivem
 * `REGELREGISTER_WIRKSAM`; löschende Hochstufungen (`vorlaeufig → bestaetigt`) greifen nur bei zusätzlich aktiver
 * `LOESCHWIRKUNG_FREIGEGEBEN` (oder explizitem `loeschwirkung: true` / `loeschwirkungFreigegeben: true` ohne Not-Aus).
 * @param {Record<string, any>} regeln
 * @param {any} register
 * @param {string} heute
 * @param {{wirksam?: boolean, loeschwirkung?: boolean, loeschwirkungFreigegeben?: boolean, anker?: any, pfeffer?: string}} [optionen]
 */
export function wirksameRegeln(
  regeln,
  register,
  heute,
  { wirksam, loeschwirkung, loeschwirkungFreigegeben: lwFreigegeben, anker = null, pfeffer } = {},
) {
  const freigabeStand = regelregisterFreigabeStatus();
  const aktiv = freigabeStand.notAusRegelregister
    ? false
    : (wirksam !== undefined ? wirksam === true : freigabeStand.regelregisterWirksam);
  if (aktiv !== true) return regeln;
  const explizitFrei = loeschwirkung !== undefined ? loeschwirkung : lwFreigegeben;
  if (explizitFrei === false) return regeln;
  if (!tagGueltig(heute))
    throw new RegelregisterAnkerFehler("Ungültiger Stichtag für wirksameRegeln.");
  const prReg = registerPruefen(register);
  if (prReg.ok !== true)
    throw new RegelregisterAnkerFehler(`Regelregister nicht unversehrt (${prReg.grund}).`);
  if (anker === null || anker === undefined) {
    if (register.historie.length === 0) return regeln;
    throw new RegelregisterAnkerFehler("Regelregister nicht verankert (externer Anker fehlt).");
  }
  const prAnker = registerAnkerPruefen(register, anker, { pfeffer });
  if (prAnker.ok !== true)
    throw new RegelregisterAnkerFehler(`Regelregister-Anker ungültig (${prAnker.grund}).`);
  if (register.historie.length !== anker.anzahl)
    throw new RegelregisterAnkerFehler("Regelregister-Anker deckt nicht alle Einträge ab (unverankerte Folgefassungen).");
  const darfHochstufen = !freigabeStand.notAusLoeschwirkung && (
    explizitFrei !== undefined ? explizitFrei === true : freigabeStand.loeschwirkungFreigegeben
  );
  let geaendert = false;
  let aktuell = { ...regeln };
  for (const name of Object.keys(regeln || {})) {
    const v = wirksameVersion(register, name, heute);
    if (!v) continue;
    const basisStatus = regelStatus(regeln[name], heute);
    let regelGeaendert = false;
    if (v.status === "bestaetigt") {
      const recht = rechtNormal(v.rechtsgrundlage);
      if (!recht || recht.geprueftAm > v.beschlossenAm)
        throw new RegelregisterAnkerFehler(`Bestätigte Regel ${name} ohne gültige Rechtsgrundlage.`);
      if (darfHochstufen || basisStatus === "bestaetigt") {
        aktuell = ueberlagert(aktuell, { name, status: "bestaetigt", rechtsgrundlage: recht, gueltigAb: v.gueltigAb });
        regelGeaendert = true;
      }
    } else {
      aktuell = ueberlagert(aktuell, { name, status: "vorlaeufig", rechtsgrundlage: null, gueltigAb: v.gueltigAb });
      regelGeaendert = true;
    }
    if (v.monate !== null && hat(FRIST_FELDER, name)) {
      const sichereMonate = Math.max(
        Math.min(FRIST_GRENZEN.max, v.monate),
        UNTERGRENZE[name] || FRIST_GRENZEN.min,
      );
      aktuell[name] = Object.freeze({ ...aktuell[name], regelfristMonate: sichereMonate });
      geaendert = true;
    } else if (regelGeaendert) {
      aktuell[name] = Object.freeze(aktuell[name]);
      geaendert = true;
    }
  }
  return geaendert ? Object.freeze(aktuell) : regeln;
}

/* --------------------------------------------------------------------------
   Externer Hash-Anker außerhalb der Ablage (W210 M1, Muster kontowiderrufbuch.mjs).
   Optional über CENTRIC_ZUSTAND oder injizierten Pfad (`ankerPfad` / `zustandVerz`).
   Ist weder ein Pfad injiziert noch CENTRIC_ZUSTAND gesetzt, bleibt alles strikt
   rückwärtskompatibel (kein Dateizugriff, `registerAnkerPfad` liefert `null`).
   -------------------------------------------------------------------------- */

const ID_FORM = /^[0-9a-f]{32}$/;
const HEX64 = /^[0-9a-f]{64}$/;
const ANKER_BEKANNT = new Set(["fassung", "id", "ids", "anzahl", "kopfHash", "hashes", "aktualisiert", "siegel"]);
const zufall = () => randomBytes(16).toString("hex");
const pfefferVorhanden = (p) => typeof p === "string" && p.trim() !== "";
const pfefferJetzt = (p) => (p === undefined ? process.env.CENTRIC_PFEFFER || "" : p);
const ankerSiegelSchluessel = (pfeffer) => createHash("sha256").update(`centric-regelregister-anker-v1:${pfefferJetzt(pfeffer)}`).digest();

function umgebungsPfefferPruefen(opt = {}) {
  const explizitPfad = (typeof opt.ankerPfad === "string" && opt.ankerPfad.trim())
    || (typeof opt.zustandVerz === "string" && opt.zustandVerz.trim());
  const umgebungZustand = typeof process.env.CENTRIC_ZUSTAND === "string" && process.env.CENTRIC_ZUSTAND.trim() !== "";
  if (!explizitPfad && umgebungZustand && !pfefferVorhanden(opt.pfeffer === undefined ? process.env.CENTRIC_PFEFFER : opt.pfeffer)) {
    throw new RegelregisterAnkerFehler("Regelregister-Anker nicht prüfbar (CENTRIC_PFEFFER fehlt oder ist leer bei gesetztem CENTRIC_ZUSTAND).");
  }
}

export class RegelregisterAnkerFehler extends Error {
  /** @param {string} m */
  constructor(m) {
    super(m);
    this.code = "BESTAND_UNLESBAR";
    this.regelregisterAnker = true;
  }
}

/** @param {any} anker @param {string} [pfeffer] */
export function registerAnkerSiegel(anker, pfeffer) {
  const rest = { ...anker };
  delete rest.siegel;
  return createHmac("sha256", ankerSiegelSchluessel(pfeffer)).update(kanonisch(rest)).digest("hex");
}

/**
 * Gestalt und HMAC-Siegel eines Ankers prüfen. Wirft `RegelregisterAnkerFehler` bei jedem Befund.
 * @param {any} o @param {{pfeffer?: string}} [opt]
 */
export function registerAnkerValidieren(o, { pfeffer } = {}) {
  const kaputt = (w) => new RegelregisterAnkerFehler(`Regelregister-Anker ${REGISTER_ANKER_DATEI} ${w}.`);
  if (!objekt(o) || Object.keys(o).some((k) => !ANKER_BEKANNT.has(k))
    || o.fassung !== REGISTER_ANKER_FORMAT || !ID_FORM.test(o.id) || !Array.isArray(o.ids)
    || !o.ids.every((i) => ID_FORM.test(i)) || !o.ids.includes(o.id)
    || !Number.isInteger(o.anzahl) || o.anzahl < 0
    || typeof o.kopfHash !== "string" || !HEX64.test(o.kopfHash)
    || !Array.isArray(o.hashes) || o.hashes.length !== o.anzahl
    || !o.hashes.every((h) => typeof h === "string" && HEX64.test(h))
    || (o.aktualisiert !== null && typeof o.aktualisiert !== "string")
    || typeof o.siegel !== "string" || !HEX64.test(o.siegel))
    throw kaputt("ist beschädigt");
  const erwarteterKopf = o.anzahl > 0 ? o.hashes[o.anzahl - 1] : NULL_HASH;
  if (o.kopfHash !== erwarteterKopf) throw kaputt("hat einen inkonsistenten Kopf-Hash");
  const soll = Buffer.from(registerAnkerSiegel(o, pfeffer), "hex");
  if (!timingSafeEqual(soll, Buffer.from(o.siegel, "hex")))
    throw kaputt("trägt ein falsches Siegel (verändert oder anderer Pfeffer)");
  return o;
}

/**
 * Neues, gesiegeltes Anker-Objekt aus einem gültigen Register erstellen. Bei vorhandenem `alt` wird Monotonie erzwungen
 * (kein Kürzen, kein Zurückrollen, keine Hash-Abweichung in der bisherigen Kette).
 * @param {any} register
 * @param {{alt?: any, pfeffer?: string, am?: string}} [opt]
 */
export function registerAnkerErzeugen(register, { alt = null, pfeffer, am = new Date().toISOString() } = {}) {
  const pr = registerPruefen(register);
  if (pr.ok !== true) throw new RegelregisterAnkerFehler(`Regelregister nicht unversehrt (${pr.grund}).`);
  let id = zufall();
  let ids = [id];
  if (alt !== null && alt !== undefined) {
    const geprueftAlt = registerAnkerValidieren(alt, { pfeffer });
    const abgleich = registerAnkerPruefen(register, geprueftAlt, { pfeffer });
    if (abgleich.ok !== true) throw new RegelregisterAnkerFehler(`Regelregister-Anker lehnt Stand ab (${abgleich.grund}).`);
    id = geprueftAlt.id;
    ids = [...geprueftAlt.ids];
  }
  const hashes = register.historie.map((e) => e.hash);
  const anzahl = hashes.length;
  const kopfHash = anzahl > 0 ? hashes[anzahl - 1] : NULL_HASH;
  const basis = { fassung: REGISTER_ANKER_FORMAT, id, ids, anzahl, kopfHash, hashes, aktualisiert: am, siegel: "" };
  return { ...basis, siegel: registerAnkerSiegel(basis, pfeffer) };
}

/**
 * Register gegen einen Anker prüfen (fail-closed gegen Manipulation, Kürzung, Zurückrollen, Hash-Abweichung, falsches Siegel).
 * @param {any} register @param {any} anker @param {{pfeffer?: string}} [opt]
 * @returns {{ok: true} | {ok: false, grund: string}}
 */
export function registerAnkerPruefen(register, anker, { pfeffer } = {}) {
  const f = (/** @type {string} */ grund) => ({ ok: false, grund });
  const pr = registerPruefen(register);
  if (pr.ok !== true) return f(pr.grund);
  if (anker === null || anker === undefined) return f("Anker fehlt");
  let a;
  try { a = registerAnkerValidieren(anker, { pfeffer }); }
  catch (e) { return f(/** @type {Error} */ (e).message); }
  if (register.historie.length < a.anzahl) return f("Anker weicht ab (Kürzung oder Rücksprung)");
  for (let i = 0; i < a.anzahl; i++) {
    if (register.historie[i].hash !== a.hashes[i]) return f(`Anker weicht ab (Hash-Abweichung bei Eintrag ${i + 1})`);
  }
  if (a.anzahl > 0 && register.historie[a.anzahl - 1].hash !== a.kopfHash)
    return f("Anker weicht ab (Kopf-Hash)");
  return { ok: true };
}

/**
 * Zielpfad der Ankerdatei auflösen: `ankerPfad` > `zustandVerz` > `CENTRIC_ZUSTAND` (über `zustandsVerzeichnis()`).
 * Ohne Pfad und ohne gesetztes `CENTRIC_ZUSTAND`: `null` (strikt rückwärtskompatibel).
 * @param {{ankerPfad?: string, zustandVerz?: string, pfeffer?: string}} [opt]
 */
export async function registerAnkerPfad({ ankerPfad, zustandVerz, pfeffer } = {}) {
  if (typeof ankerPfad === "string" && ankerPfad.trim()) return path.resolve(ankerPfad);
  if (typeof zustandVerz === "string" && zustandVerz.trim()) return path.join(path.resolve(zustandVerz), REGISTER_ANKER_DATEI);
  if (typeof process.env.CENTRIC_ZUSTAND === "string" && process.env.CENTRIC_ZUSTAND.trim()) {
    umgebungsPfefferPruefen({ ankerPfad, zustandVerz, pfeffer });
    const { zustandsVerzeichnis } = await import("./schluesselepoche.mjs");
    try { return path.join(zustandsVerzeichnis(), REGISTER_ANKER_DATEI); }
    catch (e) { throw new RegelregisterAnkerFehler(/** @type {Error} */ (e).message); }
  }
  return null;
}

/** Externen Anker lesen. `null`: nicht konfiguriert oder Datei fehlt. Unlesbar/beschädigt/falsches Siegel/Symlink: wirft.
 * @param {{ankerPfad?: string, zustandVerz?: string, pfeffer?: string}} [opt] */
export async function registerAnkerLesen(opt = {}) {
  const ziel = await registerAnkerPfad(opt);
  if (!ziel) return null;
  let roh;
  let fh;
  try {
    const lst = await lstat(ziel);
    if (lst.isSymbolicLink() || !lst.isFile()) {
      throw new RegelregisterAnkerFehler(`Regelregister-Anker ${REGISTER_ANKER_DATEI} ist keine reguläre Datei.`);
    }
    fh = await open(ziel, constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0) | (constants.O_NONBLOCK ?? 0));
    const st = await fh.stat();
    if (!st.isFile() || st.dev !== lst.dev || st.ino !== lst.ino) {
      throw new RegelregisterAnkerFehler(`Regelregister-Anker ${REGISTER_ANKER_DATEI} ist keine reguläre Datei.`);
    }
    roh = await fh.readFile("utf8");
  } catch (e) {
    if (e instanceof RegelregisterAnkerFehler) throw e;
    if (/** @type {any} */ (e).code === "ENOENT") return null;
    throw new RegelregisterAnkerFehler(`Regelregister-Anker nicht lesbar (${/** @type {any} */ (e).code || e}).`);
  } finally {
    if (fh) await fh.close();
  }
  let o = null;
  try { o = JSON.parse(roh); } catch { /* unten */ }
  return registerAnkerValidieren(o, { pfeffer: opt.pfeffer });
}

/** @type {Promise<any>} */
let ankerReihe = Promise.resolve();
/** @template T @param {() => Promise<T>} fn @returns {Promise<T>} */
function ankerNacheinander(fn) {
  const r = ankerReihe.then(fn, fn);
  ankerReihe = r.catch(() => {});
  return r;
}

/**
 * Externen Anker atomar schreiben (Zwischendatei 0600, fsync, Umbenennen, Verzeichnis-fsync).
 * Prüft vorher den bestehenden Anker auf Monotonie (kein Kürzen, Zurückrollen oder Umschreiben).
 * Ohne konfigurierten Pfad (`CENTRIC_ZUSTAND` leer und kein Pfad injiziert): No-Op (`null`).
 * @param {any} register
 * @param {{ankerPfad?: string, zustandVerz?: string, pfeffer?: string, am?: string}} [opt]
 */
export function registerAnkerSchreiben(register, opt = {}) {
  return ankerNacheinander(async () => {
    const ziel = await registerAnkerPfad(opt);
    if (!ziel) return null;
    const alt = await registerAnkerLesen({ ...opt, ankerPfad: ziel });
    const fertig = registerAnkerErzeugen(register, { alt, pfeffer: opt.pfeffer, am: opt.am });
    const verz = path.dirname(ziel);
    try {
      await mkdir(verz, { recursive: true, mode: 0o700 });
      const tmp = `${ziel}.${process.pid}.${zufall()}.tmp`;
      const fh = await open(tmp, "wx", 0o600);
      try { await fh.writeFile(JSON.stringify(fertig)); await fh.sync(); } finally { await fh.close(); }
      try { await rename(tmp, ziel); } catch (e) { await rm(tmp, { force: true }); throw e; }
      try { const dh = await open(verz, "r"); try { await dh.sync(); } finally { await dh.close(); } } catch { /* Windows */ }
    } catch (e) {
      if (e instanceof RegelregisterAnkerFehler) throw e;
      throw new RegelregisterAnkerFehler(`Regelregister-Anker nicht schreibbar (${/** @type {any} */ (e).code || e}).`);
    }
    return fertig;
  });
}

/**
 * Register gegen den externen Anker abgleichen.
 * Ohne konfigurierten Pfad: `{ ok: true, verankert: false }` (rückwärtskompatibel).
 * Mit konfiguriertem Pfad und fehlendem Anker: leer ok (`verankert: false`), nicht-leer fail-closed (`ok: false`).
 * @param {any} register
 * @param {{ankerPfad?: string, zustandVerz?: string, pfeffer?: string}} [opt]
 * @returns {Promise<{ok: true, verankert: boolean} | {ok: false, grund: string, verankert: false}>}
 */
export async function registerAnkerAbgleichen(register, opt = {}) {
  let ziel;
  try { ziel = await registerAnkerPfad(opt); }
  catch (e) { return { ok: false, grund: /** @type {Error} */ (e).message, verankert: false }; }
  if (!ziel) return { ok: true, verankert: false };
  let anker;
  try { anker = await registerAnkerLesen({ ...opt, ankerPfad: ziel }); }
  catch (e) { return { ok: false, grund: /** @type {Error} */ (e).message, verankert: false }; }
  if (anker === null) {
    const pr = registerPruefen(register);
    if (pr.ok !== true) return { ok: false, grund: pr.grund, verankert: false };
    if (register.historie.length === 0) return { ok: true, verankert: false };
    return { ok: false, grund: "Anker fehlt (Register enthält Einträge ohne externen Anker)", verankert: false };
  }
  const p = registerAnkerPruefen(register, anker, { pfeffer: opt.pfeffer });
  return p.ok === true ? { ok: true, verankert: true } : { ok: false, grund: p.grund, verankert: false };
}
