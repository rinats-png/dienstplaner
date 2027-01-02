/* ==========================================================================
   DUBLETTENPRÜFUNG (BE-25 / BE-22) — Mehrattributige, datensparsame Vorprüfung

   Grundsätze:
     - `autoAblehnung` ist IMMER `false`: kein automatisches Ablehnen, kein
       stilles Blockieren ohne Prüffall.
     - Reine Namensgleichheit oder -ähnlichkeit reicht NIE für einen Verdacht
       oder eine Sperre (`verdacht: false`, `dubletteGeklaert: true`, optional
       `stufe: "hinweis"`).
     - Ein prüfpflichtiger Verdacht (`verdacht: true`, `stufe: "pruefen"`,
       `dubletteGeklaert: false`) entsteht ausschließlich bei:
         (a) exakter, normalisierter starker Kennung (`ustId`, `wirtschaftsId`,
             `handelsregister`, `steuernummer`), oder
         (b) mindestens 2 unabhängigen bestätigenden Merkmalen (z. B. Name +
             Nicht-Freemail-Domain, Name + normierte Anschrift PLZ+Straße,
             Name + Rechtsform+PLZ+Ort, Nicht-Freemail-Domain + Anschrift,
             oder vorheriger Pilot/Anspruch + Domain bzw. Anschrift).
     - Im Screening-Index (`dublette-merkmal:<raum>`) liegen ausschließlich
       gesalzene HMAC-SHA256-Fingerabdrücke mit 12 Monaten TTL (`loeschbarAb`)
       — keine Klarnamen, keine E-Mail-Adressen, keine Steuerkennungen.
     - Prüffälle (`dublette-fall:<fallId>`) enthalten ausschließlich opake
       Kennungen, Merkmalsklassen sowie Pilot-Verlaufsdaten/Status (keine PII).
   ========================================================================== */

import { createHmac, randomBytes } from "node:crypto";
import { mailNormieren, mailBrauchbar, hatSteuerzeichen } from "./adressen.mjs";
import {
  ustIdPruefen,
  wirtschaftsIdNrPruefen,
  steuernummerPruefen,
  istPlatzhalterWert,
} from "./steuerkennungen.mjs";
import { unterRaumsperre } from "./raumsperre.mjs";

export const DUBLETTEN_REGELN_VERSION = "be25-v1";
export const DUBLETTEN_AUFBEWAHRUNG_MONATE = 12;
export const MERKMAL_PRAEFIX = "dublette-merkmal:";
export const FALL_PRAEFIX = "dublette-fall:";

const FALL_ID_RE = /^[a-z0-9][a-z0-9-]{3,63}$/;
const HANDELSREGISTER_RE = /\b(HRB|HRA|PR|VR|GNR)\s*(\d{1,8})(?:\s*([A-Z]))?\b/;
const ALL_ZERO_DIGITS_RE = /^0+$/;
const PLZ_DE_RE = /\b(\d{5})\b/g;

/** Bekannte Freemail-Domains: werden NIEMALS als Unternehmensdomain gewertet. */
export const FREEMAIL_DOMAINS = Object.freeze(new Set([
  "gmail.com", "googlemail.com",
  "gmx.de", "gmx.net", "gmx.at", "gmx.ch", "gmx.com", "gmx.info", "gmx.org",
  "web.de", "t-online.de", "freenet.de", "arcor.de", "vodafone.de",
  "o2online.de", "telekom.de", "mail.de", "online.de", "1und1.de",
  "outlook.com", "outlook.de", "outlook.at", "outlook.ch",
  "hotmail.com", "hotmail.de", "hotmail.co.uk", "hotmail.fr",
  "live.com", "live.de", "msn.com",
  "yahoo.com", "yahoo.de", "yahoo.at", "yahoo.ch", "yahoo.co.uk", "ymail.com",
  "icloud.com", "me.com", "mac.com",
  "aol.com", "aol.de",
  "proton.me", "protonmail.com", "protonmail.ch", "pm.me",
  "posteo.de", "posteo.net", "posteo.org", "mailbox.org",
  "tutanota.com", "tuta.com", "tuta.io",
  "zoho.com", "yandex.com", "yandex.ru", "mail.ru",
  "fastmail.com", "fastmail.fm", "hey.com", "duck.com",
]));

/** @type {readonly (readonly [string, RegExp])[]} Reihenfolge: längste / zusammengesetzte Rechtsformen zuerst. */
const RECHTSFORM_MUSTER = Object.freeze([
  ["gmbh und co kgaa", /\b(?:gmbh|gesellschaft mit beschraenkter haftung)\s+(?:&|und)\s+co\.?\s*kgaa\b/g],
  ["gmbh und co kg", /\b(?:gmbh|gesellschaft mit beschraenkter haftung)\s+(?:&|und)\s+co\.?\s*kg\b/g],
  ["ag und co kg", /\bag\s+(?:&|und)\s+co\.?\s*kg\b/g],
  ["se und co kgaa", /\bse\s+(?:&|und)\s+co\.?\s*kgaa\b/g],
  ["ug haftungsbeschraenkt", /\bug\s*\(?\s*haftungsbeschraenkt\s*\)?/g],
  ["ggmbh", /\bggmbh\b/g],
  ["gmbh", /\b(?:gmbh|g\.m\.b\.h\.?|gesellschaft mit beschraenkter haftung)\b/g],
  ["kgaa", /\bkgaa\b/g],
  ["partgmbb", /\bpartgmbb\b/g],
  ["partg", /\bpartg\b/g],
  ["ohg", /\bohg\b/g],
  ["gbr", /\bgbr\b/g],
  ["ek", /\be\.?\s*k(?:fm|fr)?\.?(?=\s|$)/g],
  ["ev", /\be\.?\s*v\.?(?=\s|$)/g],
  ["eg", /\be\.?\s*g\.?(?=\s|$)/g],
  ["ug", /\bug\b/g],
  ["kg", /\bkg\b/g],
  ["ag", /\bag\b/g],
  ["se", /\bse\b/g],
  ["ltd", /\bltd\.?(?=\s|$)/g],
  ["llc", /\bllc\b/g],
  ["inc", /\binc\.?(?=\s|$)/g],
  ["sarl", /\bs\.?a\.?r\.?l\.?(?=\s|$)/g],
  ["bv", /\bb\.?v\.?(?=\s|$)/g],
  ["nv", /\bn\.?v\.?(?=\s|$)/g],
  ["srl", /\bs\.?r\.?l\.?(?=\s|$)/g],
  ["sas", /\bs\.?a\.?s\.?(?=\s|$)/g],
]);

/** @param {unknown} x @returns {x is Record<string, any>} */
const istObjekt = (x) => Boolean(x) && typeof x === "object" && !Array.isArray(x);

/** Falted ASCII-Vergleichsform (NFKC, kleingeschrieben, ß→ss, Umlaute gefaltet). */
function grundNorm(roh) {
  if (typeof roh !== "string") return "";
  return roh
    .normalize("NFKC")
    .toLowerCase()
    .replace(/ß/g, "ss")
    .replace(/ä/g, "ae")
    .replace(/ö/g, "oe")
    .replace(/ü/g, "ue")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

function zeichenBereinigen(text) {
  return text
    .replace(/[^a-z0-9\s]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

/**
 * Spaltet eine erkannte Rechtsform vom Unternehmensnamen ab.
 * @param {unknown} roh
 * @returns {{ kern: string, rechtsform: string }}
 */
export function rechtsformAbspalten(roh) {
  const norm = grundNorm(roh);
  if (!norm) return { kern: "", rechtsform: "" };
  let rechtsform = "";
  let rest = norm;
  for (const [label, muster] of RECHTSFORM_MUSTER) {
    const re = new RegExp(muster.source, muster.flags);
    if (re.test(rest)) {
      rechtsform = label;
      rest = rest.replace(new RegExp(muster.source, muster.flags), " ");
      break;
    }
  }
  return { kern: zeichenBereinigen(rest), rechtsform };
}

/**
 * Normalisiert einen Unternehmensnamen (NFKC, Kleinschreibung, ß→ss, Umlaute
 * gefaltet, Rechtsform und Satzzeichen entfernt).
 * @param {unknown} roh
 * @returns {string}
 */
export function nameNormalisieren(roh) {
  return rechtsformAbspalten(roh).kern;
}

/** Normalisiert eine explizit übergebene Rechtsform. */
function rechtsformNormalisieren(roh) {
  const norm = grundNorm(roh);
  if (!norm) return "";
  const abgespalten = rechtsformAbspalten(norm);
  if (abgespalten.rechtsform) return abgespalten.rechtsform;
  return zeichenBereinigen(norm);
}

/**
 * Normalisiert eine Anschrift (String oder `{ strasse, plz, ort }`).
 * Liefert `{ gesamt, plz, strasse, ort }` oder `null`, wenn keine nutzbaren
 * Adressbestandteile vorhanden sind.
 * @param {unknown} roh
 * @returns {{ gesamt: string, plz: string, strasse: string, ort: string } | null}
 */
export function adresseNormalisieren(roh) {
  let strasseRoh = "";
  let plzRoh = "";
  let ortRoh = "";

  if (typeof roh === "string") {
    const teile = roh.split(/[\r\n,;]+/).map((t) => t.trim()).filter(Boolean);
    if (!teile.length) return null;
    const ges = grundNorm(roh);
    const plzTreffer = [...ges.matchAll(PLZ_DE_RE)];
    if (plzTreffer.length) {
      const letzter = plzTreffer[plzTreffer.length - 1];
      plzRoh = letzter[1];
      const vor = ges.slice(0, letzter.index).replace(/[,;]+/g, " ").trim();
      const nach = ges.slice((letzter.index ?? 0) + letzter[0].length).replace(/[,;]+/g, " ").trim();
      strasseRoh = vor;
      ortRoh = nach;
    } else {
      strasseRoh = teile[0];
      ortRoh = teile.slice(1).join(" ");
    }
  } else if (istObjekt(roh)) {
    strasseRoh = typeof roh.strasse === "string" ? roh.strasse : "";
    plzRoh = typeof roh.plz === "string" ? roh.plz : "";
    ortRoh = typeof roh.ort === "string" ? roh.ort : "";
  } else {
    return null;
  }

  const plzSauber = grundNorm(plzRoh).replace(/[^0-9]/g, "");
  const plz = /^\d{5}$/.test(plzSauber) ? plzSauber : "";
  const strasse = zeichenBereinigen(
    grundNorm(strasseRoh)
      .replace(/strasse\b/g, "str")
      .replace(/str\.(?=\s|$)/g, "str")
      .replace(/(\d)\s+([a-z])\b/g, "$1$2"),
  );
  const ort = zeichenBereinigen(grundNorm(ortRoh).replace(/\b(?:deutschland|germany|de)\b/g, " "));
  const gesamt = [strasse, plz, ort].filter(Boolean).join("|");
  if (!gesamt) return null;
  return { gesamt, plz, strasse, ort };
}

/**
 * Extrahiert eine Unternehmensdomain aus einer E-Mail-Adresse (unter Nutzung
 * von `mailNormieren` und `mailBrauchbar`). Bekannte Freemail-Domains liefern
 * immer `""`, damit Privat-/Sammelpostfächer niemals als Unternehmensmatch gelten.
 * @param {unknown} email
 * @returns {string}
 */
export function domainAusEmail(email) {
  const norm = mailNormieren(email);
  if (!mailBrauchbar(norm)) return "";
  const teile = norm.split("@");
  if (teile.length !== 2) return "";
  const domain = teile[1].normalize("NFKC").toLowerCase().trim();
  if (!domain || FREEMAIL_DOMAINS.has(domain)) return "";
  return domain;
}

function handelsregisterNormalisieren(roh) {
  if (typeof roh !== "string" || hatSteuerzeichen(roh)) return "";
  const t = roh.trim();
  if (!t || istPlatzhalterWert(t)) return "";
  const gross = t.normalize("NFKC").toUpperCase().replace(/[^A-Z0-9\s]/g, " ").replace(/\s+/g, " ").trim();
  const m = HANDELSREGISTER_RE.exec(gross);
  if (!m) return "";
  if (ALL_ZERO_DIGITS_RE.test(m[2])) return "";
  return `${m[1]}${m[2]}${m[3] || ""}`;
}

/**
 * Normalisiert starke Unternehmenskennungen und ignoriert Platzhalterwerte.
 * @param {unknown} eingabe
 * @returns {{ ustId: string, wirtschaftsId: string, steuernummer: string, handelsregister: string }}
 */
export function kennungenNormalisieren(eingabe) {
  const leer = { ustId: "", wirtschaftsId: "", steuernummer: "", handelsregister: "" };
  if (!istObjekt(eingabe)) return leer;

  let ustId = "";
  if (typeof eingabe.ustId === "string" && eingabe.ustId.trim() && !istPlatzhalterWert(eingabe.ustId)) {
    const p = ustIdPruefen(eingabe.ustId);
    if (p.ok && !p.istPlatzhalter) ustId = p.wert;
  }

  let wirtschaftsId = "";
  const wRoh = eingabe.wirtschaftsId ?? eingabe.wirtschaftsIdNr;
  if (typeof wRoh === "string" && wRoh.trim() && !istPlatzhalterWert(wRoh)) {
    const p = wirtschaftsIdNrPruefen(wRoh);
    if (p.ok && !p.istPlatzhalter) wirtschaftsId = p.wert;
  }

  let steuernummer = "";
  if (typeof eingabe.steuernummer === "string" && eingabe.steuernummer.trim() && !istPlatzhalterWert(eingabe.steuernummer)) {
    const p = steuernummerPruefen(eingabe.steuernummer);
    if (p.ok && !p.istPlatzhalter) steuernummer = p.wert;
  }

  const handelsregister = handelsregisterNormalisieren(eingabe.handelsregister);

  return { ustId, wirtschaftsId, steuernummer, handelsregister };
}

const META_GRENZEN = Object.freeze({
  rechtsform: 80,
  anschrift: 300,
  ustId: 32,
  wirtschaftsIdNr: 32,
  steuernummer: 32,
  handelsregister: 80,
});

/**
 * Optionale Unternehmens-Metadaten aus öffentlichen Anlage-Endpunkten bereinigen.
 * Macht kein Feld zur Pflicht; weist nur ungültige Typen, Steuerzeichen oder
 * Überlängen sauber ab.
 * @param {unknown} rumpf
 * @returns {{ ok: true, daten: Record<string, string> } | { ok: false, fehler: string }}
 */
export function unternehmensdatenBereinigen(rumpf) {
  if (!istObjekt(rumpf)) return { ok: true, daten: {} };
  /** @type {Record<string, string>} */
  const daten = {};
  for (const [feld, max] of Object.entries(META_GRENZEN)) {
    const wert = rumpf[feld];
    if (wert === undefined || wert === null || wert === "") continue;
    if (typeof wert !== "string") {
      return { ok: false, fehler: `Das Feld „${feld}“ muss ein Text sein.` };
    }
    if (hatSteuerzeichen(wert)) {
      return { ok: false, fehler: `Das Feld „${feld}“ enthält unzulässige Zeichen.` };
    }
    const sauber = wert.trim();
    if (sauber.length > max) {
      return { ok: false, fehler: `Das Feld „${feld}“ ist zu lang (max. ${max} Zeichen).` };
    }
    if (sauber) daten[feld] = sauber;
  }
  return { ok: true, daten };
}

/** Normalisierte Merkmale für den Abgleich (Klartext nur kurzzeitig im Arbeitsspeicher). */
function merkmaleExtrahieren(obj) {
  const o = istObjekt(obj) ? obj : {};
  const abg = rechtsformAbspalten(o.name);
  const rechtsform = rechtsformNormalisieren(o.rechtsform) || abg.rechtsform;
  const domainRoh = typeof o.domain === "string" && o.domain.trim()
    ? domainAusEmail(`info@${o.domain.trim()}`)
    : domainAusEmail(o.email ?? o.kontakt);
  const adr = adresseNormalisieren(o.anschrift ?? o.adresse);
  const strasseMitPlz = adr && adr.plz && adr.strasse ? `${adr.plz}|${adr.strasse}` : "";
  const rechtsformPlzOrt = rechtsform && adr && adr.plz && adr.ort ? `${rechtsform}|${adr.plz}|${adr.ort}` : "";
  const kennungen = kennungenNormalisieren(o);
  return {
    ustId: kennungen.ustId,
    wirtschaftsId: kennungen.wirtschaftsId,
    steuernummer: kennungen.steuernummer,
    handelsregister: kennungen.handelsregister,
    name: abg.kern,
    domain: domainRoh,
    adresse: strasseMitPlz,
    rechtsformPlzOrt,
  };
}

const HASH_FELDER = Object.freeze([
  "ustId",
  "wirtschaftsId",
  "steuernummer",
  "handelsregister",
  "name",
  "domain",
  "adresse",
  "rechtsformPlzOrt",
]);

function hmacSchluessel() {
  const p = typeof process !== "undefined" && process.env ? String(process.env.CENTRIC_PFEFFER ?? "").trim() : "";
  if (!p) throw new Error("CENTRIC_PFEFFER fehlt für die gesalzene Dublettenprüfung.");
  return createHmac("sha256", p).update("centric-be25-dublette-v1").digest();
}

function hashWert(schluessel, feld, wert) {
  if (!wert) return null;
  return createHmac("sha256", schluessel).update(`${feld}:${wert}`).digest("hex");
}

/**
 * Erzeugt domänengetrennte, gesalzene HMAC-SHA256-Fingerabdrücke für alle
 * extrahierbaren Merkmale (ohne Klartexte).
 * @param {any} antrag
 * @returns {Record<string, string | null>}
 */
export function merkmaleHashen(antrag) {
  const schluessel = hmacSchluessel();
  const m = merkmaleExtrahieren(antrag);
  /** @type {Record<string, string | null>} */
  const hashes = {};
  for (const feld of HASH_FELDER) {
    hashes[feld] = hashWert(schluessel, feld, m[feld]);
  }
  return hashes;
}

/** Extrahiert ausschließlich nicht-personenbezogene Pilot-Historie aus einem Mandanten. */
export function pilotHistorieAusMandant(m) {
  const pg = istObjekt(m) && istObjekt(m.preisgestaltung) ? m.preisgestaltung : {};
  const pilot = istObjekt(pg.pilot) && typeof pg.pilot.seit === "string" ? pg.pilot : null;
  const hist = Array.isArray(pg.pilotHistorie)
    ? pg.pilotHistorie
      .filter((h) => istObjekt(h) && typeof h.seit === "string")
      .map((h) => ({ seit: h.seit, bis: typeof h.bis === "string" ? h.bis : null, status: "beendet" }))
    : [];
  if (pilot) {
    return {
      status: "aktiv",
      seit: pilot.seit,
      bis: null,
      eintraege: [...hist, { seit: pilot.seit, bis: null, status: "aktiv" }],
    };
  }
  if (hist.length > 0) {
    const letzte = [...hist].sort((a, b) => a.seit.localeCompare(b.seit)).at(-1);
    return { status: "beendet", seit: letzte.seit, bis: letzte.bis, eintraege: hist };
  }
  return { status: "keiner", seit: null, bis: null, eintraege: [] };
}

function pilotHistorieAusKandidat(k) {
  if (k && (k.pilotStatus === "aktiv" || k.pilotStatus === "beendet" || k.pilotStatus === "anspruch")) {
    return {
      status: k.pilotStatus,
      seit: typeof k.pilotSeit === "string" ? k.pilotSeit : null,
      bis: typeof k.pilotBis === "string" ? k.pilotBis : null,
      eintraege: k.pilotSeit
        ? [{ seit: k.pilotSeit, bis: typeof k.pilotBis === "string" ? k.pilotBis : null, status: k.pilotStatus }]
        : [],
    };
  }
  if (k && (k.vorpilot === true || k.hatAnspruch === true)) {
    return {
      status: k.vorpilot === true ? "beendet" : "anspruch",
      seit: typeof k.pilotSeit === "string" ? k.pilotSeit : null,
      bis: typeof k.pilotBis === "string" ? k.pilotBis : null,
      eintraege: [],
    };
  }
  return pilotHistorieAusMandant(k);
}

const STARKE_FELDER = Object.freeze(["ustId", "wirtschaftsId", "handelsregister", "steuernummer"]);

function istSelbstMatch(antrag, kandidat) {
  if (!antrag || !kandidat) return false;
  if (!antrag.raum || !kandidat.raum || String(antrag.raum) !== String(kandidat.raum)) return false;
  if (antrag.mandantId && kandidat.mandantId) {
    return String(antrag.mandantId) === String(kandidat.mandantId);
  }
  return true;
}

function vergleichBewerten(gleiche, hatVorpilot) {
  const starke = STARKE_FELDER.filter((f) => gleiche.includes(f));
  const hatName = gleiche.includes("name");
  const hatDomain = gleiche.includes("domain");
  const hatAdresse = gleiche.includes("adresse");
  const hatRechtsformPlzOrt = gleiche.includes("rechtsformPlzOrt");

  /** @type {string[]} */
  const merkmalKlassen = [...starke];
  if (hatName) merkmalKlassen.push("name");
  if (hatDomain) merkmalKlassen.push("domain");
  if (hatAdresse) merkmalKlassen.push("adresse");
  if (hatRechtsformPlzOrt) merkmalKlassen.push("rechtsform_plz_ort");

  // Starke Kennung reicht allein für prüfpflichtigen Verdacht (nie Auto-Ablehnung).
  if (starke.length > 0) {
    return { stark: true, stufe: "pruefen", merkmalKlassen };
  }
  // Mindestens 2 unabhängige bestätigende Merkmale ODER Vorpilot/Anspruch + Domain/Adresse.
  const mehrattributig =
    (hatName && hatDomain)
    || (hatName && hatAdresse)
    || (hatName && hatRechtsformPlzOrt)
    || (hatDomain && hatAdresse)
    || (hatVorpilot && (hatDomain || hatAdresse));
  if (mehrattributig) {
    if (hatVorpilot && (hatDomain || hatAdresse) && !merkmalKlassen.includes("vorpilot")) {
      merkmalKlassen.push("vorpilot");
    }
    return { stark: false, stufe: "pruefen", merkmalKlassen };
  }
  // Reine Namensgleichheit allein ist niemals ein Verdacht und sperrt nie.
  if (hatName) {
    return { stark: false, stufe: "hinweis", merkmalKlassen: ["name"] };
  }
  return null;
}

/**
 * Reine, datensparsame Dublettenprüfung (BE-25).
 * Unterstützt sowohl rohe Kandidatenobjekte als auch gehashte Einträge
 * aus `dublette-merkmal:<raum>` (mit `.hashes`).
 *
 * Harte Invarianten:
 *   - `autoAblehnung` ist immer `false`.
 *   - Namensgleichheit allein liefert `verdacht: false`, `dubletteGeklaert: true`.
 *
 * @param {any} antrag
 * @param {any[]} kandidaten
 */
export function dublettenPruefen(antrag, kandidaten = []) {
  const aNorm = merkmaleExtrahieren(antrag);
  const braucheHashes = Array.isArray(kandidaten) && kandidaten.some((k) => istObjekt(k) && istObjekt(k.hashes));
  const aHashes = braucheHashes ? (istObjekt(antrag?.hashes) ? antrag.hashes : merkmaleHashen(antrag)) : null;

  /** @type {any[]} */
  const treffer = [];
  for (const k of Array.isArray(kandidaten) ? kandidaten : []) {
    if (!istObjekt(k) || istSelbstMatch(antrag, k)) continue;
    const istGehasht = istObjekt(k.hashes);
    const kNorm = istGehasht ? null : merkmaleExtrahieren(k);
    /** @type {string[]} */
    const gleiche = [];
    for (const feld of HASH_FELDER) {
      if (istGehasht) {
        const ha = aHashes && aHashes[feld];
        const hk = k.hashes[feld];
        if (typeof ha === "string" && ha && typeof hk === "string" && hk && ha === hk) {
          gleiche.push(feld);
        }
      } else {
        const va = aNorm[feld];
        const vk = kNorm ? kNorm[feld] : "";
        if (va && vk && va === vk) gleiche.push(feld);
      }
    }
    if (!gleiche.length) continue;
    const pilotHist = pilotHistorieAusKandidat(k);
    const hatVorpilot = pilotHist.status !== "keiner";
    const bew = vergleichBewerten(gleiche, hatVorpilot);
    if (!bew) continue;
    treffer.push({
      raum: typeof k.raum === "string" ? k.raum : null,
      mandantId: typeof k.mandantId === "string" ? k.mandantId : null,
      merkmalKlassen: bew.merkmalKlassen,
      stark: bew.stark,
      stufe: bew.stufe,
      pilotHistorie: {
        status: pilotHist.status,
        seit: pilotHist.seit,
        bis: pilotHist.bis,
      },
    });
  }

  const hatPruefFall = treffer.some((t) => t.stufe === "pruefen");
  if (hatPruefFall) {
    return {
      verdacht: true,
      stufe: "pruefen",
      autoAblehnung: false,
      dubletteGeklaert: false,
      treffer,
      regelnVersion: DUBLETTEN_REGELN_VERSION,
    };
  }
  const hatHinweis = treffer.some((t) => t.stufe === "hinweis");
  return {
    verdacht: false,
    stufe: hatHinweis ? "hinweis" : "keiner",
    autoAblehnung: false,
    dubletteGeklaert: true,
    treffer,
    regelnVersion: DUBLETTEN_REGELN_VERSION,
  };
}

/** Wandelt einen gelesenen `kern:*`-Bestand in screening-fähige Kandidaten um. */
export function kandidatenAusKern(raum, kern) {
  if (!istObjekt(kern) || !Array.isArray(kern.mandanten)) return [];
  return kern.mandanten.filter(istObjekt).map((m) => {
    const pilotHist = pilotHistorieAusMandant(m);
    return {
      raum,
      mandantId: typeof m.id === "string" ? m.id : null,
      name: m.name || "",
      email: m.kontakt || "",
      anschrift: m.anschrift || "",
      rechtsform: m.rechtsform || "",
      ustId: m.ustId || "",
      wirtschaftsIdNr: m.wirtschaftsIdNr || m.wirtschaftsId || "",
      steuernummer: m.steuernummer || "",
      handelsregister: m.handelsregister || "",
      pilotStatus: pilotHist.status,
      pilotSeit: pilotHist.seit,
      pilotBis: pilotHist.bis,
    };
  });
}

function plusMonateIso(jetztMs, monate) {
  const d = new Date(jetztMs);
  d.setUTCMonth(d.getUTCMonth() + monate);
  return d.toISOString();
}

function jetztMsVon(jetzt) {
  if (jetzt instanceof Date) return jetzt.getTime();
  if (typeof jetzt === "function") return Number(jetzt());
  if (typeof jetzt === "number" && Number.isFinite(jetzt)) return jetzt;
  return Date.now();
}

/**
 * Speichert ausschließlich gesalzene HMAC-SHA256-Fingerabdrücke mit 12 Monaten TTL.
 */
export async function merkmaleSpeichern(store, {
  raum,
  mandantId,
  antrag,
  pilotStatus = "keiner",
  pilotSeit = null,
  pilotBis = null,
  jetzt = Date.now,
}) {
  const ms = jetztMsVon(jetzt);
  const hashes = merkmaleHashen(antrag);
  const eintrag = {
    version: 1,
    raum,
    mandantId: mandantId || null,
    hashes,
    pilotStatus: ["aktiv", "beendet", "anspruch", "keiner"].includes(pilotStatus) ? pilotStatus : "keiner",
    pilotSeit: typeof pilotSeit === "string" ? pilotSeit : null,
    pilotBis: typeof pilotBis === "string" ? pilotBis : null,
    erstelltAm: new Date(ms).toISOString(),
    loeschbarAb: plusMonateIso(ms, DUBLETTEN_AUFBEWAHRUNG_MONATE),
  };
  await store.setJSON(`${MERKMAL_PRAEFIX}${raum}`, eintrag);
  return eintrag;
}

/** Lädt alle gespeicherten Fingerabdruck-Einträge; wirft bei unlesbaren Einträgen (fail-closed). */
export async function merkmaleLaden(store) {
  const eintraege = await store.list({ prefix: MERKMAL_PRAEFIX });
  const aus = [];
  for (const b of eintraege.blobs || []) {
    const wert = await store.get(b.key, { type: "json" });
    if (!istObjekt(wert) || !istObjekt(wert.hashes)) {
      throw new Error(`Dubletten-Merkmal unlesbar: ${b.key}`);
    }
    aus.push(wert);
  }
  return aus;
}

/** Erzeugt eine opake Fallkennung (`df-...`). */
export const neueFallId = () => `df-${randomBytes(8).toString("hex")}`;

const raumTeilOk = (raum) => typeof raum === "string" && raum.length >= 1 && raum.length <= 120
  && !raum.includes(":") && !hatSteuerzeichen(raum);

/** Kanonischer Schlüssel für einen Prüffall (neu: raumbezogen `dublette-fall:<raum>:<fallId>`). */
export const fallSchluessel = (fallId, raum = null) =>
  (raumTeilOk(raum) ? `${FALL_PRAEFIX}${raum}:${fallId}` : `${FALL_PRAEFIX}${fallId}`);

async function findeFallEintrag(store, fallId) {
  if (!fallIdGueltig(fallId)) return null;
  const legacyKey = `${FALL_PRAEFIX}${fallId}`;
  const legacy = await store.get(legacyKey, { type: "json" });
  if (istObjekt(legacy) && legacy.fallId === fallId) {
    return { key: legacyKey, fall: legacy };
  }
  if (typeof store.list === "function") {
    const eintraege = await store.list({ prefix: FALL_PRAEFIX });
    for (const b of eintraege?.blobs || []) {
      if (!b || typeof b.key !== "string" || !b.key.startsWith(FALL_PRAEFIX)) continue;
      if (!b.key.endsWith(`:${fallId}`)) continue;
      const wert = await store.get(b.key, { type: "json" });
      if (istObjekt(wert) && wert.fallId === fallId) {
        return { key: b.key, fall: wert };
      }
    }
  }
  return null;
}

/**
 * Speichert einen PII-freien Prüffall unter `dublette-fall:<raum>:<fallId>` (Rückfall: Legacy-Schlüssel).
 */
export async function fallSpeichern(store, {
  fallId = neueFallId(),
  raum,
  mandantId,
  merkmalKlassen = [],
  kandidaten = [],
  grund = "verdacht",
  jetzt = Date.now,
}) {
  const ms = jetztMsVon(jetzt);
  const sichereKlassen = [...new Set((Array.isArray(merkmalKlassen) ? merkmalKlassen : []).filter((x) => typeof x === "string"))];
  const sichereKandidaten = (Array.isArray(kandidaten) ? kandidaten : []).filter(istObjekt).map((k) => ({
    raum: typeof k.raum === "string" ? k.raum : null,
    mandantId: typeof k.mandantId === "string" ? k.mandantId : null,
    merkmalKlassen: Array.isArray(k.merkmalKlassen) ? k.merkmalKlassen.filter((x) => typeof x === "string") : [],
    stark: k.stark === true,
    stufe: k.stufe === "pruefen" || k.stufe === "hinweis" ? k.stufe : "pruefen",
    pilotHistorie: istObjekt(k.pilotHistorie)
      ? {
        status: typeof k.pilotHistorie.status === "string" ? k.pilotHistorie.status : "keiner",
        seit: typeof k.pilotHistorie.seit === "string" ? k.pilotHistorie.seit : null,
        bis: typeof k.pilotHistorie.bis === "string" ? k.pilotHistorie.bis : null,
      }
      : { status: "keiner", seit: null, bis: null },
  }));
  const eintrag = {
    fallId,
    raum,
    mandantId,
    status: "offen",
    autoAblehnung: false,
    dubletteGeklaert: false,
    regelnVersion: DUBLETTEN_REGELN_VERSION,
    merkmalKlassen: sichereKlassen,
    kandidaten: sichereKandidaten,
    grund: typeof grund === "string" && grund.trim() ? grund.trim().slice(0, 120) : "verdacht",
    erstelltAm: new Date(ms).toISOString(),
    loeschbarAb: plusMonateIso(ms, DUBLETTEN_AUFBEWAHRUNG_MONATE),
    entscheidung: null,
  };
  await store.setJSON(fallSchluessel(fallId, raum), eintrag);
  return eintrag;
}

/** Prüft das Format einer opaken Fallkennung. */
export const fallIdGueltig = (id) => typeof id === "string" && FALL_ID_RE.test(id);

/** Liest einen einzelnen Prüffall (neu `dublette-fall:<raum>:<fallId>` oder Legacy `dublette-fall:<fallId>`). */
export async function fallLesen(store, fallId) {
  const gefunden = await findeFallEintrag(store, fallId);
  return gefunden ? gefunden.fall : null;
}

/** Projiziert einen Prüffall für die PII-freie Listenansicht. */
function fallZusammenfassung(f) {
  return {
    fallId: f.fallId,
    raum: f.raum,
    mandantId: f.mandantId,
    status: f.status,
    autoAblehnung: false,
    dubletteGeklaert: f.dubletteGeklaert === true,
    merkmalKlassen: Array.isArray(f.merkmalKlassen) ? f.merkmalKlassen : [],
    kandidatenAnzahl: Array.isArray(f.kandidaten) ? f.kandidaten.length : 0,
    grund: f.grund,
    regelnVersion: f.regelnVersion || DUBLETTEN_REGELN_VERSION,
    erstelltAm: f.erstelltAm,
    loeschbarAb: f.loeschbarAb,
    entscheidung: f.entscheidung || null,
  };
}

/** Listet alle Prüffälle (ohne personenbezogene Daten), neueste zuerst. */
export async function faelleAuflisten(store) {
  const eintraege = await store.list({ prefix: FALL_PRAEFIX });
  const aus = [];
  for (const b of eintraege.blobs || []) {
    const wert = await store.get(b.key, { type: "json" });
    if (istObjekt(wert) && typeof wert.fallId === "string") {
      aus.push(fallZusammenfassung(wert));
    }
  }
  aus.sort((a, b) => String(b.erstelltAm || "").localeCompare(String(a.erstelltAm || "")));
  return aus;
}

/**
 * Entscheidet einen offenen Prüffall unter Sperre (idempotenz-/konfliktsicher).
 */
export async function fallEntscheidungSpeichern(store, {
  fallId,
  entscheidung,
  grund,
  von,
  pilotTage = null,
  pilotNummer = null,
  jetzt = Date.now,
}) {
  if (!fallIdGueltig(fallId)) return { ok: false, status: 400, fehler: "Ungültige Fallkennung." };
  if (entscheidung !== "genehmigen" && entscheidung !== "ablehnen") {
    return { ok: false, status: 400, fehler: "Entscheidung muss „genehmigen“ oder „ablehnen“ sein." };
  }
  return unterRaumsperre(`${FALL_PRAEFIX}${fallId}`, async () => {
    const gefunden = await findeFallEintrag(store, fallId);
    if (!gefunden) return { ok: false, status: 404, fehler: "Prüffall nicht gefunden." };
    const { key, fall } = gefunden;
    if (fall.status !== "offen") {
      return { ok: false, status: 409, fehler: "Dieser Prüffall wurde bereits entschieden." };
    }
    const ms = jetztMsVon(jetzt);
    const genehmigt = entscheidung === "genehmigen";
    const aktualisiert = {
      ...fall,
      status: genehmigt ? "genehmigt" : "abgelehnt",
      autoAblehnung: false,
      dubletteGeklaert: genehmigt,
      entscheidung: {
        aktion: entscheidung,
        von: String(von || "betreiber").slice(0, 120),
        grund: String(grund || "").trim().slice(0, 200),
        am: new Date(ms).toISOString(),
        ...(genehmigt && pilotTage !== null ? { pilotTage } : {}),
        ...(genehmigt && pilotNummer !== null ? { pilotNummer } : {}),
      },
    };
    await store.setJSON(key, aktualisiert);
    return { ok: true, fall: aktualisiert };
  });
}

/**
 * Entfernt abgelaufene Fingerabdrücke (`dublette-merkmal:*`) und Prüffälle
 * (`dublette-fall:*`), deren `loeschbarAb` (>= 12 Monate) erreicht ist.
 * Einträge ohne gültiges `loeschbarAb` bleiben fail-closed erhalten.
 * @param {any} store
 * @param {Date | number | (() => number)} [jetzt]
 */
export async function dublettenAufraeumen(store, jetzt = Date.now()) {
  const jetztMs = jetztMsVon(jetzt);
  let merkmaleGeloescht = 0;
  let faelleGeloescht = 0;
  /** @type {string[]} */
  const fehler = [];

  for (const [praefix, zaehler] of [[MERKMAL_PRAEFIX, "merkmal"], [FALL_PRAEFIX, "fall"]]) {
    let eintraege;
    try {
      eintraege = await store.list({ prefix: praefix });
    } catch (e) {
      fehler.push(`${praefix}: ${String((e && e.message) || e).slice(0, 120)}`);
      continue;
    }
    for (const b of eintraege.blobs || []) {
      try {
        const wert = await store.get(b.key, { type: "json" });
        const ab = wert && typeof wert.loeschbarAb === "string" ? Date.parse(wert.loeschbarAb) : NaN;
        if (!Number.isFinite(ab) || ab > jetztMs) continue;
        await store.delete(b.key);
        if (zaehler === "merkmal") merkmaleGeloescht += 1;
        else faelleGeloescht += 1;
      } catch (e) {
        fehler.push(`${b.key}: ${String((e && e.message) || e).slice(0, 120)}`);
      }
    }
  }
  return { merkmaleGeloescht, faelleGeloescht, fehler };
}
