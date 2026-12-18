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
     Wirkung          KEINE. Eine eingetragene Fassung wirkt weder auf `darf` noch auf den Löschlauf, solange die produktive
                      Löschwirkung nicht gesondert freigegeben ist (LOESCHWIRKUNG_FREIGEGEBEN, Konstante, aus). Die Überlagerung
                      der Tafel durch das Register ist bewusst NICHT gebaut: `wirksameRegeln` gibt die Tafel unverändert zurück.
                      Datenschutzlauf, Aufbewahrung, Löschregeln und Sicherungen kennen dieses Modul nicht (Test W2).

   Regelfrist (`monate`): gilt als Untergrenze der Frist des Betriebs (die Vorschau rechnet mit dem Größeren), nie als Kürzung.
   Keine rechtliche Festlegung: Frist, Rechtsgrundlage und Prüftag stammen vom Betreiber und werden nur dokumentiert.
   ========================================================================== */
import { createHash } from "node:crypto";
import { LOESCHREGELN, gesperrteArten, regelStatus } from "./loeschregeln.mjs";
import { FRIST_GRENZEN, PLANDATEN_MINDEST, aufbewahrungFehler, fristen, vorschau } from "./aufbewahrung.mjs";

export const REGISTER_FORMAT = 1;
/** Tage zwischen Beschluss und Gültigkeit: eine Regeländerung löscht nie am selben Tag (N-07 a). */
export const KARENZ_TAGE = 30;
/** Gesonderte Freigabe produktiver Löschwirkung (N-07 a, Produktivschaltung von Löschwirkungen: Freigabe des Betreibers). AUS. */
/* Harte Bedingung vor „true“ (Review W210 M1): Anker der Hashkette außerhalb der Ablage (wie kontowiderrufbuch.mjs) und Test „2 Fassungen
   schreiben, Stand mit 1 Fassung zurückspielen → 503 oder Anker weicht ab“; siehe docs/acc45/ABSCHLUSS-ABGLEICH.md, Abschnitt N-07. */
export const LOESCHWIRKUNG_FREIGEGEBEN = false;
export const REGEL_STATUS = Object.freeze(["bestaetigt", "vorlaeufig"]);
export const BEGRUENDUNG_GRENZEN = Object.freeze({ min: 20, max: 500 });
/** Regeln mit Frist des Betriebs: Name → Feld in `aufbewahrung`. */
const FRIST_FELDER = Object.freeze({ plandaten: "plandatenMonate", stammdaten: "stammdatenMonate", gruende: "gruendeMonate" });
const UNTERGRENZE = Object.freeze({ plandaten: PLANDATEN_MINDEST });
const NULL_HASH = "0".repeat(64);
const JE_MAX = 500;

const objekt = (x) => !!x && typeof x === "object" && !Array.isArray(x);
const hat = (o, k) => Object.prototype.hasOwnProperty.call(o, k);
const TAG = /^\d{4}-\d{2}-\d{2}$/;
const tagGueltig = (t) => typeof t === "string" && TAG.test(t) && new Date(`${t}T00:00:00Z`).toISOString().slice(0, 10) === t
  && !Number.isNaN(Date.parse(`${t}T00:00:00Z`));
const plusTage = (t, n) => new Date(Date.parse(`${t}T00:00:00Z`) + n * 86400000).toISOString().slice(0, 10);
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
      return absage("FRIST", `Regelfrist: nur für Plandaten, Stammdaten und Gründe, ganze Monate von ${FRIST_GRENZEN.min} bis ${FRIST_GRENZEN.max}`
        + `, Plandaten nicht unter ${PLANDATEN_MINDEST}.`);
    monate = a.monate;
  }
  if (!tagGueltig(a.gueltigAb) || a.gueltigAb < plusTage(heute, KARENZ_TAGE))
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
const regelnFuer = (t) => Object.fromEntries(["moduldaten", "modulprotokoll", "lohnunterlagen", "uebergaben"]
  .filter((n) => t[n] && t[n].quelle).map((n) => [n, t[n].quelle]));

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
        const m1 = feld && antrag.monate !== null ? { ...m, aufbewahrung: { ...fristen(m), [feld]: Math.max(fristen(m)[feld], antrag.monate) } } : m;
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
        || v.gueltigAb < plusTage(v.beschlossenAm, KARENZ_TAGE) || (v.rechtsgrundlage !== null && v.rechtsgrundlage.geprueftAm > v.beschlossenAm)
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

/** Die am Stichtag geltende Fassung einer Regel (höchste Nummer mit gueltigAb ≤ heute), sonst null. */
export function wirksameVersion(register, name, heute) {
  const v = objekt(register) && objekt(register.regeln) && hat(register.regeln, name) ? register.regeln[name].versionen : [];
  const gilt = (Array.isArray(v) ? v : []).filter((x) => x.gueltigAb <= heute);
  return gilt.length ? gilt[gilt.length - 1] : null;
}

const kurz = (v) => (v ? { nr: v.nr, status: v.status, monate: v.monate, gueltigAb: v.gueltigAb, beschlossenAm: v.beschlossenAm, begruendung: v.begruendung, rechtsgrundlage: v.rechtsgrundlage } : null);

/** Ansicht für den Betreiber: je Regel der Stand der Tafel (maßgeblich), die wirksame und die geplante Fassung. */
export function registerAnsicht(register, regeln = LOESCHREGELN, heute) {
  return Object.keys(regeln).map((name) => {
    const alle = objekt(register) && objekt(register.regeln) && hat(register.regeln, name) ? register.regeln[name].versionen : [];
    return { name, regelId: regeln[name] && regeln[name].regelId ? String(regeln[name].regelId) : null, tafelStatus: regelStatus(regeln[name], heute),
      versionen: alle.length, wirksam: kurz(wirksameVersion(register, name, heute)), geplant: kurz(alle.find((v) => v.gueltigAb > heute) || null),
      wirktAufLoeschlauf: false };
  });
}

/**
 * Die Regeln, die der Löschlauf verwendet. Solange die produktive Löschwirkung nicht gesondert freigegeben ist (und eine
 * Überlagerung gebaut und geprüft wurde), IMMER die Tafel selbst — dasselbe Objekt.
 */
export function wirksameRegeln(regeln, register, heute) {
  void register; void heute; void LOESCHWIRKUNG_FREIGEGEBEN;
  return regeln;
}
