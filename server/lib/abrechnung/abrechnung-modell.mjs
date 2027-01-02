/* ==========================================================================
   WR-01 (W-R01) — Abrechnungs-Datenmodell, Stammdaten & Cent-Arithmetik

   Kanonische Kennungen mit direkter Anbindung an `mandantId`, Stammdaten- und
   Vertragsversions-Validatoren, sichere Cent-Helfer auf Basis von `BigInt`
   sowie verbindliche V4/BE-02-Blattzuordnung (alle 15 Excel-Blätter).

   Rein: keine Ablage, keine Netzwerkzugriffe, keine Systemuhr, keine neuen
   Abhängigkeiten. Alle Live-Schalter für automatischen Rechnungslauf,
   Versand und Mahnwesen bleiben strikt geschlossen (`false`).
   ========================================================================== */

import {
  ZAHLUNG_VERFAHREN,
  auditDetailsBereinigen,
  buchungAktiv,
  ibanMaskieren,
  ibanNormalisieren,
  liveZahlungFreigegeben,
} from "../zahlungsadapter.mjs";
import {
  AKTUELLE_PREISVERSION,
  PREISVERSION_BE02,
  preisversion,
} from "../preise.mjs";
import {
  ENV_AUTO_MAHNUNG_LIVE,
  ENV_AUTO_RECHNUNGSLAUF_LIVE,
  ENV_AUTO_RECHNUNGSVERSAND_LIVE,
  FREIGABE_KEY_MAHNUNG,
  FREIGABE_KEY_RECHNUNGSLAUF,
  FREIGABE_KEY_RECHNUNGSVERSAND,
  aktiviertAmPruefen,
  aktiviertAmTagFuer,
  autoMahnungLiveFreigegeben,
  autoRechnungslaufLiveFreigegeben,
  autoRechnungsversandLiveFreigegeben,
  extrahiereFreigabeTag,
  istGueltigerFreigabeTag,
  pruefeAbrechnungFreigabe,
  pruefeAutoMahnungLive,
  pruefeAutoRechnungslaufLive,
  pruefeAutoRechnungsversandLive,
} from "./abrechnung-freigaben.mjs";

export {
  ENV_AUTO_MAHNUNG_LIVE,
  ENV_AUTO_RECHNUNGSLAUF_LIVE,
  ENV_AUTO_RECHNUNGSVERSAND_LIVE,
  FREIGABE_KEY_MAHNUNG,
  FREIGABE_KEY_RECHNUNGSLAUF,
  FREIGABE_KEY_RECHNUNGSVERSAND,
  aktiviertAmPruefen,
  aktiviertAmTagFuer,
  autoMahnungLiveFreigegeben,
  autoRechnungslaufLiveFreigegeben,
  autoRechnungsversandLiveFreigegeben,
  extrahiereFreigabeTag,
  istGueltigerFreigabeTag,
  pruefeAbrechnungFreigabe,
  pruefeAutoMahnungLive,
  pruefeAutoRechnungslaufLive,
  pruefeAutoRechnungsversandLive,
};

/* --- Rückwärtskompatible Default-Konstanten (Sicherheitsdefault = false) --- */
export const AUTO_RECHNUNGSLAUF_LIVE_FREIGEGEBEN = false;
export const AUTO_RECHNUNGSVERSAND_LIVE_FREIGEGEBEN = false;
export const AUTO_MAHNUNG_LIVE_FREIGEGEBEN = false;

export const VERBOTENE_SCHLUESSEL = Object.freeze(new Set(["__proto__", "constructor", "prototype"]));

const ID_MUSTER = Object.freeze({
  mandantId: /^[A-Za-z0-9][A-Za-z0-9._-]{0,79}$/,
  kundeId: /^[A-Za-z0-9][A-Za-z0-9._-]{1,79}$/,
  kundenNummer: /^[A-Za-z0-9][A-Za-z0-9/-]{1,39}$/,
  vertragId: /^[A-Za-z0-9][A-Za-z0-9._/-]{1,79}$/,
  positionsId: /^[A-Za-z0-9][A-Za-z0-9._/-]{1,79}$/,
  angebotId: /^[A-Za-z0-9][A-Za-z0-9._/-]{1,79}$/,
  rechnungId: /^[A-Za-z0-9][A-Za-z0-9._/-]{1,79}$/,
  zahlungId: /^[A-Za-z0-9][A-Za-z0-9._/-]{1,79}$/,
  dokumentId: /^[A-Za-z0-9][A-Za-z0-9._/-]{1,79}$/,
  aenderungId: /^[A-Za-z0-9][A-Za-z0-9._/-]{1,79}$/,
});

const TAG_RE = /^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/;
const UST_ID_RE = /^[A-Z]{2}[A-Z0-9]{2,12}$/;
const STEUER_NR_RE = /^[0-9/ -]{6,24}$/;
const MANDAT_REF_RE = /^[A-Za-z0-9'()+.,/:? -]{1,35}$/;
const PLZ_RE = /^[A-Za-z0-9 -]{3,12}$/;
const LAND_RE = /^[A-Z]{2}$/;
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
const STEUERZEICHEN_RE = /[\u0000-\u001F\u007F]/; // eslint-disable-line no-control-regex
const IBAN_IM_TEXT_RE = /\b[A-Z]{2}\d{2}(?:[ \u00A0-]?[A-Z0-9]{4}){2,7}(?:[ \u00A0-]?[A-Z0-9]{1,4})?\b/gi;
const MAX_SAFE_BIG = BigInt(Number.MAX_SAFE_INTEGER);
const MIN_SAFE_BIG = BigInt(Number.MIN_SAFE_INTEGER);
const ERLAUBTE_ZAHLWEISEN = Object.freeze(new Set(["monatlich", "quartalsweise", "jaehrlich", "einmalig"]));
const ERLAUBTE_VERTRAGSSTATUS = Object.freeze(new Set(["entwurf", "angebot", "aktiv", "pausiert", "gekuendigt", "beendet"]));
const ERLAUBTE_ZAHLUNGSARTEN = Object.freeze(new Set([...ZAHLUNG_VERFAHREN]));

function tiefFrieren(x, gesehen = new WeakSet()) {
  if (!x || typeof x !== "object") return x;
  if (gesehen.has(x)) return x;
  gesehen.add(x);
  if (Array.isArray(x)) for (const e of x) tiefFrieren(e, gesehen);
  else for (const v of Object.values(x)) tiefFrieren(v, gesehen);
  return Object.freeze(x);
}

/**
 * Kanonische Zuordnung aller 15 Blätter der Referenzarbeitsmappe
 * `CENTRIC-Vertragsmanagement-V4-BE02-2026-12-25.xlsx`.
 * BE-02-Vorrangregel: Live-`server/lib/preise.mjs` und Produktentscheidungen
 * übersteuern veraltete Excel-Preis-, Tarif- und Registerstände.
 */
export const V4_BLAETTER_15 = tiefFrieren([
  {
    name: "Start",
    zielBereich: "uebersicht",
    kopfZeile: 4,
    be02Vorrang: "referenz_protokoll",
    pflichtSpalten: ["Arbeitsbereich", "Verwendung"],
    hinweis: "Nur Übersicht/Navigation; keine schreibbaren Produktivdaten.",
  },
  {
    name: "Angebot",
    zielBereich: "angebot",
    kopfZeile: 4,
    be02Vorrang: "excel_eingabe",
    pflichtSpalten: ["Kunden- und Angebotsdaten"],
    hinweis: "Angebotskopfdaten werden vor Übernahme gegen Live-Preise (`server/lib/preise.mjs`) geprüft.",
  },
  {
    name: "Kalkulation",
    zielBereich: "kalkulation",
    kopfZeile: 4,
    be02Vorrang: "live_preise_mjs",
    pflichtSpalten: ["ID", "Leistung", "Menge"],
    hinweis: "Listenpreise und Rabattstufen richten sich verbindlich nach `server/lib/preise.mjs` (BE-02).",
  },
  {
    name: "Kunden",
    zielBereich: "kunden",
    kopfZeile: 4,
    be02Vorrang: "excel_eingabe",
    pflichtSpalten: ["Kunden-ID", "Firma"],
    hinweis: "Kundenstammdaten werden mit `mandantId` verknüpft; keine ungeschützten IBANs oder Dubletten.",
  },
  {
    name: "Vertraege",
    zielBereich: "vertraege",
    kopfZeile: 4,
    be02Vorrang: "excel_eingabe",
    pflichtSpalten: ["Vertrags-ID", "Kunden-ID"],
    hinweis: "Historische Vertragsversionen bleiben als Snapshot mit `gueltigAb`/`gueltigBis` erhalten.",
  },
  {
    name: "Vertragspositionen",
    zielBereich: "vertragspositionen",
    kopfZeile: 4,
    be02Vorrang: "excel_eingabe",
    pflichtSpalten: ["Vertrags-ID", "Position / Produkt-ID", "Menge"],
    hinweis: "Positionsbeträge werden über `BigInt`/sichere Cent-Ganzzahlen validiert.",
  },
  {
    name: "Zahlungen",
    zielBereich: "zahlungen",
    kopfZeile: 4,
    be02Vorrang: "excel_eingabe",
    pflichtSpalten: ["Rechnungs-ID", "Vertrags-ID"],
    hinweis: "Kein automatischer Einzug und keine Live-Mahnung; reine Buchungs-/Abgleichsreferenz.",
  },
  {
    name: "Aenderungen",
    zielBereich: "aenderungen",
    kopfZeile: 4,
    be02Vorrang: "excel_eingabe",
    pflichtSpalten: ["Änderungs-ID", "Vertrags-ID", "Kunden-ID"],
    hinweis: "Änderungshistorie append-only mit Vorher/Nachher-Bezug und Gültigkeitsdatum.",
  },
  {
    name: "Dokumente",
    zielBereich: "dokumente",
    kopfZeile: 4,
    be02Vorrang: "excel_eingabe",
    pflichtSpalten: ["Dokument-ID", "Vertrags-ID"],
    hinweis: "Nur Dokumentmetadaten und SHA-256-Prüfsummen; keine PDFs/Klardaten im Repo.",
  },
  {
    name: "Tarife",
    zielBereich: "tarife",
    kopfZeile: 4,
    be02Vorrang: "live_preise_mjs",
    pflichtSpalten: ["Tarif-ID", "Tarif"],
    hinweis: "Live-Tarifdefinitionen in `server/lib/preise.mjs` (BE-02) haben strikten Vorrang vor Excel-Werten.",
  },
  {
    name: "Preiskatalog",
    zielBereich: "preiskatalog",
    kopfZeile: 4,
    be02Vorrang: "live_preise_mjs",
    pflichtSpalten: ["ID", "Produkt / Leistung"],
    hinweis: "Live-Preiskatalog in `server/lib/preise.mjs` übersteuert abweichende Excel-Listenpreise.",
  },
  {
    name: "Leistungen",
    zielBereich: "leistungen",
    kopfZeile: 4,
    be02Vorrang: "live_register_nur_referenz",
    pflichtSpalten: ["Art", "Tarif-/Paket-ID"],
    hinweis: "Maßgeblich sind `server/lib/leistungen.mjs` und `server/lib/paketstand.mjs`.",
  },
  {
    name: "Funktionsregister",
    zielBereich: "funktionsregister",
    kopfZeile: 4,
    be02Vorrang: "live_register_nur_referenz",
    pflichtSpalten: ["Nr.", "Bereich", "Funktion"],
    hinweis: "Reines Abgleichsregister; kein Import in Kunden- oder Vertragsdaten.",
  },
  {
    name: "Regeln",
    zielBereich: "regeln",
    kopfZeile: 4,
    be02Vorrang: "live_preise_mjs",
    pflichtSpalten: ["Regel", "Wert"],
    hinweis: "Produktentscheidungen und Live-Regelmodule im Code gehen Excel-Notizen immer vor.",
  },
  {
    name: "Pruefung",
    zielBereich: "pruefung",
    kopfZeile: 4,
    be02Vorrang: "referenz_protokoll",
    pflichtSpalten: ["Prüffall"],
    hinweis: "Interne Soll/Ist-Prüffälle; dienen ausschließlich der Import-Gegenprobe.",
  },
]);

export const V4_BLAETTER_MAP = tiefFrieren(
  Object.fromEntries(V4_BLAETTER_15.map((b) => [b.name, b])),
);

/* --- Allgemeine Sicherheits- und Datumshelfer --- */

function istObjekt(x) {
  return !!x && typeof x === "object" && !Array.isArray(x);
}

/** Prüft rekursiv (zyklensicher) auf Prototyp-Verschmutzungs-Schlüssel. */
export function hatVerbotenenSchluessel(wert, gesehen = new WeakSet()) {
  if (!wert || typeof wert !== "object") return false;
  if (gesehen.has(wert)) return false;
  gesehen.add(wert);
  if (Array.isArray(wert)) {
    return wert.some((e) => hatVerbotenenSchluessel(e, gesehen));
  }
  for (const k of Object.getOwnPropertyNames(wert)) {
    if (VERBOTENE_SCHLUESSEL.has(k)) return true;
    if (hatVerbotenenSchluessel(wert[k], gesehen)) return true;
  }
  return false;
}

export function tagGueltig(t) {
  if (typeof t !== "string" || !TAG_RE.test(t)) return false;
  const d = new Date(`${t}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === t;
}

function sauberText(wert, max = 200) {
  if (typeof wert !== "string") return null;
  const t = wert.trim();
  if (!t || t.length > max || STEUERZEICHEN_RE.test(t)) return null;
  return t;
}

/** Maskiert erkannte IBAN-Muster im Freitext, ohne sonstige Inhalte zu verändern. */
export function textOhneKlartextIban(wert) {
  if (typeof wert !== "string") return wert;
  return wert.replace(IBAN_IM_TEXT_RE, (treffer) => {
    const kompakt = treffer.replace(/[ \u00A0-]+/g, "").toUpperCase();
    if (kompakt.length < 15 || kompakt.length > 34) return treffer;
    const norm = ibanNormalisieren(kompakt);
    return norm ? ibanMaskieren(norm) : treffer;
  });
}

/** Bereinigt beliebige Audit-/Fehler-/Vorschau-Strukturen über `zahlungsadapter.mjs`. */
export function bereinigeFuerProtokoll(wert) {
  const roh = auditDetailsBereinigen(wert);
  if (typeof roh === "string") return textOhneKlartextIban(roh);
  return roh;
}

/** Normalisiert und prüft eine kanonische Abrechnungskennung (fail-closed -> `null`). */
export function kanonischeIdNormalisieren(wert, art) {
  if (typeof wert !== "string" || !Object.prototype.hasOwnProperty.call(ID_MUSTER, art)) return null;
  const t = wert.trim();
  if (!t || VERBOTENE_SCHLUESSEL.has(t.toLowerCase()) || STEUERZEICHEN_RE.test(t)) return null;
  return ID_MUSTER[art].test(t) ? t : null;
}

/* --- Exakte BigInt-/Ganzzahl-Cent-Arithmetik (kein Binärfloat-Drift) --- */

function dezimalExponentAusrollen(str) {
  const m = /^(\d+)(?:\.(\d+))?[eE]([+-]?\d+)$/.exec(str);
  if (!m) return null;
  const exp = Number.parseInt(m[3], 10);
  if (!Number.isInteger(exp) || Math.abs(exp) > 30) return null;
  const ganz = m[1];
  const bruch = m[2] || "";
  const ziffern = ganz + bruch;
  const punktPos = ganz.length + exp;
  if (punktPos <= 0) {
    return `0.${"0".repeat(-punktPos)}${ziffern}`;
  }
  if (punktPos >= ziffern.length) {
    return `${ziffern}${"0".repeat(punktPos - ziffern.length)}`;
  }
  return `${ziffern.slice(0, punktPos)}.${ziffern.slice(punktPos)}`;
}

/**
 * Konvertiert einen Euro-Betrag (Zahl, String im DE-/EN-Format oder `bigint` als ganze Euro)
 * verlustfrei über `BigInt` in eine sichere Cent-Ganzzahl. Liefert bei ungültigen Werten,
 * mehrdeutigem Tausenderpunkt (`"1.200"`), > 2 Nachkommastellen (sofern nicht `0`) oder
 * Überlauf strikt `null`.
 * @param {number | string | bigint | null | undefined} wert
 * @returns {number | null}
 */
export function euroZuCent(wert) {
  if (wert === null || wert === undefined) return null;
  let roh;
  if (typeof wert === "bigint") {
    const centBig = wert * 100n;
    if (centBig > MAX_SAFE_BIG || centBig < MIN_SAFE_BIG) return null;
    return Number(centBig);
  }
  if (typeof wert === "number") {
    if (!Number.isFinite(wert)) return null;
    if (Object.is(wert, -0) || wert === 0) return 0;
    const str = wert.toString();
    const negativZahl = str.startsWith("-");
    const absStr = negativZahl ? str.slice(1) : str;
    if (/[eE]/.test(absStr)) {
      const ausgerollt = dezimalExponentAusrollen(absStr);
      if (!ausgerollt) return null;
      roh = negativZahl ? `-${ausgerollt}` : ausgerollt;
    } else {
      roh = str;
    }
  } else if (typeof wert === "string") {
    /* Währungszeichen und Leerzeichen ausschließlich an den Rändern entfernen (niemals zwischen Ziffern). */
    let t = wert.trim();
    if (!t) return null;
    t = t.replace(/^€[\s\u00A0]+/, "").replace(/^€/, "").replace(/[\s\u00A0]+€$/, "").replace(/€$/, "").trim();
    if (!t) return null;
    roh = t;
  } else {
    return null;
  }

  let negativ = false;
  if (roh.startsWith("-")) {
    negativ = true;
    roh = roh.slice(1);
  } else if (roh.startsWith("+")) {
    roh = roh.slice(1);
  }
  if (!roh) return null;

  /* Trennzeichen eindeutig auflösen (DE `1.234,56`, EN `1,234.56`, rein `1234,56` oder `1234.56`). */
  const hatKomma = roh.includes(",");
  const hatPunkt = roh.includes(".");
  let normalisiert = roh;
  if (hatKomma && hatPunkt) {
    if (roh.lastIndexOf(",") > roh.lastIndexOf(".")) {
      if (!/^[1-9]\d{0,2}(?:\.\d{3})*(?:,\d+)?$/.test(roh)) return null;
      normalisiert = roh.replace(/\./g, "").replace(",", ".");
    } else {
      if (!/^[1-9]\d{0,2}(?:,\d{3})*(?:\.\d+)?$/.test(roh)) return null;
      normalisiert = roh.replace(/,/g, "");
    }
  } else if (hatKomma) {
    const teile = roh.split(",");
    if (teile.length !== 2) return null;
    normalisiert = `${teile[0]}.${teile[1]}`;
  } else if (hatPunkt) {
    const teile = roh.split(".");
    if (teile.length > 2) return null;
    /* Eindeutigkeit: genau drei Nachkommastellen nach einzelnem Punkt sind mehrdeutig (z. B. "1.200"). */
    if (typeof wert === "string" && /^\d+\.\d{3}$/.test(roh)) return null;
  }

  const m = /^(\d+)(?:\.(\d+))?$/.exec(normalisiert);
  if (!m) return null;
  const euroTeil = m[1];
  const bruch = m[2] || "";
  if (bruch.length > 2 && !/^0+$/.test(bruch.slice(2))) return null;
  const centStr = bruch.slice(0, 2).padEnd(2, "0");

  const centBig = BigInt(euroTeil) * 100n + BigInt(centStr);
  const vorzeichen = negativ && centBig !== 0n ? -centBig : centBig;
  if (vorzeichen > MAX_SAFE_BIG || vorzeichen < MIN_SAFE_BIG) return null;
  return Number(vorzeichen);
}

/**
 * Formatiert eine sichere Cent-Ganzzahl (oder `bigint`) exakt als Euro-String.
 * @param {number | bigint} cent
 * @param {{ dezimal?: "." | "," }} [opt]
 * @returns {string | null}
 */
export function centZuEuro(cent, { dezimal = "." } = {}) {
  let big;
  if (typeof cent === "bigint") {
    big = cent;
  } else if (typeof cent === "number" && Number.isSafeInteger(cent)) {
    big = BigInt(cent);
  } else {
    return null;
  }
  const sep = dezimal === "," ? "," : ".";
  const negativ = big < 0n;
  const abs = negativ ? -big : big;
  const euro = abs / 100n;
  const rest = (abs % 100n).toString().padStart(2, "0");
  return `${negativ ? "-" : ""}${euro.toString()}${sep}${rest}`;
}

/** Summiert Cent-Werte exakt über `BigInt` ohne Zwischen-Überlauf. */
export function summeCentSicher(werte) {
  if (!Array.isArray(werte)) return null;
  let summe = 0n;
  for (const w of werte) {
    if (typeof w === "bigint") {
      summe += w;
    } else if (typeof w === "number" && Number.isSafeInteger(w)) {
      summe += BigInt(w);
    } else {
      return null;
    }
  }
  if (summe > MAX_SAFE_BIG || summe < MIN_SAFE_BIG) return null;
  return Number(summe);
}

/* --- Stammdaten & historische Vertragsversionen --- */

export function anschriftNormalisieren(roh, { pflicht = false } = {}) {
  if (roh === null || roh === undefined) {
    return pflicht ? { ok: false, fehler: "Rechnungsanschrift fehlt." } : { ok: true, wert: null };
  }
  if (!istObjekt(roh) || hatVerbotenenSchluessel(roh)) {
    return { ok: false, fehler: "Rechnungsanschrift ist ungültig." };
  }
  const strasse = sauberText(roh.strasse, 160);
  const plz = sauberText(roh.plz, 12);
  const ort = sauberText(roh.ort, 100);
  const landRoh = roh.land === undefined || roh.land === null || roh.land === "" ? "DE" : String(roh.land).trim().toUpperCase();
  if (!strasse || !plz || !ort || !PLZ_RE.test(plz) || !LAND_RE.test(landRoh)) {
    return { ok: false, fehler: "Rechnungsanschrift unvollständig oder ungültig (strasse, plz, ort, land)." };
  }
  return {
    ok: true,
    wert: tiefFrieren({ strasse, plz, ort, land: landRoh }),
  };
}

export function zahlungsbedingungenNormalisieren(roh) {
  if (roh === null || roh === undefined) {
    return { ok: true, wert: tiefFrieren({ zahlungszielTage: 14, skontoProzent: 0, skontoTage: 0, zahlweise: "monatlich" }) };
  }
  if (!istObjekt(roh) || hatVerbotenenSchluessel(roh)) {
    return { ok: false, fehler: "Zahlungsbedingungen sind ungültig." };
  }
  const zahlungszielTage = roh.zahlungszielTage === undefined ? 14 : roh.zahlungszielTage;
  const skontoProzent = roh.skontoProzent === undefined ? 0 : roh.skontoProzent;
  const skontoTage = roh.skontoTage === undefined ? 0 : roh.skontoTage;
  const zahlweise = roh.zahlweise === undefined ? "monatlich" : String(roh.zahlweise).trim().toLowerCase();

  if (!Number.isInteger(zahlungszielTage) || zahlungszielTage < 0 || zahlungszielTage > 365) {
    return { ok: false, fehler: "zahlungszielTage muss eine ganze Zahl von 0 bis 365 sein." };
  }
  if (typeof skontoProzent !== "number" || !Number.isFinite(skontoProzent) || skontoProzent < 0 || skontoProzent > 10) {
    return { ok: false, fehler: "skontoProzent muss zwischen 0 und 10 liegen." };
  }
  if (!Number.isInteger(skontoTage) || skontoTage < 0 || skontoTage > zahlungszielTage) {
    return { ok: false, fehler: "skontoTage muss zwischen 0 und zahlungszielTage liegen." };
  }
  if (!ERLAUBTE_ZAHLWEISEN.has(zahlweise)) {
    return { ok: false, fehler: "zahlweise ist unbekannt." };
  }
  return {
    ok: true,
    wert: tiefFrieren({ zahlungszielTage, skontoProzent, skontoTage, zahlweise }),
  };
}

/**
 * Validiert und normalisiert Kundenstammdaten (inkl. `mandantId`-Verknüpfung).
 * Klartext-IBAN wird niemals im Ergebnis oder in Fehlermeldungen gespeichert.
 */
export function kundeStammdatenPruefen(roh) {
  const fehler = [];
  if (!istObjekt(roh) || hatVerbotenenSchluessel(roh)) {
    return { ok: false, fehler: ["Kundenstammdaten müssen ein sicheres Objekt ohne verbotene Schlüssel sein."], kunde: null };
  }

  const kundeId = kanonischeIdNormalisieren(roh.kundeId, "kundeId");
  const kundenNummer = roh.kundenNummer === undefined || roh.kundenNummer === null || roh.kundenNummer === ""
    ? kundeId
    : kanonischeIdNormalisieren(roh.kundenNummer, "kundenNummer");
  const mandantId = kanonischeIdNormalisieren(roh.mandantId, "mandantId");
  const unternehmensname = sauberText(roh.unternehmensname, 160);
  const rechtsform = roh.rechtsform === undefined || roh.rechtsform === null || roh.rechtsform === ""
    ? null
    : sauberText(roh.rechtsform, 80);

  if (!kundeId) fehler.push("kundeId fehlt oder ist ungültig.");
  if (!kundenNummer) fehler.push("kundenNummer ist ungültig.");
  if (!mandantId) fehler.push("mandantId fehlt oder ist ungültig.");
  if (!unternehmensname) fehler.push("unternehmensname fehlt oder ist ungültig.");
  if (roh.rechtsform !== undefined && roh.rechtsform !== null && roh.rechtsform !== "" && !rechtsform) {
    fehler.push("rechtsform ist ungültig.");
  }

  const reAnschrift = anschriftNormalisieren(roh.rechnungsAnschrift, { pflicht: true });
  if (!reAnschrift.ok) fehler.push(reAnschrift.fehler);
  const abwAnschrift = anschriftNormalisieren(roh.abweichendeRechnungsAnschrift, { pflicht: false });
  if (!abwAnschrift.ok) fehler.push(abwAnschrift.fehler);
  const zb = zahlungsbedingungenNormalisieren(roh.zahlungsbedingungen);
  if (!zb.ok) fehler.push(zb.fehler);

  const ansprechpartner = roh.ansprechpartner === undefined || roh.ansprechpartner === null || roh.ansprechpartner === ""
    ? null
    : sauberText(roh.ansprechpartner, 120);
  if (roh.ansprechpartner !== undefined && roh.ansprechpartner !== null && roh.ansprechpartner !== "" && !ansprechpartner) {
    fehler.push("ansprechpartner ist ungültig.");
  }
  const rechnungsempfaenger = roh.rechnungsempfaenger === undefined || roh.rechnungsempfaenger === null || roh.rechnungsempfaenger === ""
    ? null
    : sauberText(roh.rechnungsempfaenger, 160);
  if (roh.rechnungsempfaenger !== undefined && roh.rechnungsempfaenger !== null && roh.rechnungsempfaenger !== "" && !rechnungsempfaenger) {
    fehler.push("rechnungsempfaenger ist ungültig.");
  }
  if (rechnungsempfaenger && rechnungsempfaenger.includes("@") && !EMAIL_RE.test(rechnungsempfaenger)) {
    fehler.push("rechnungsempfaenger enthält eine ungültige E-Mail-Adresse.");
  }

  let ustIdNr = null;
  if (roh.ustIdNr !== undefined && roh.ustIdNr !== null && String(roh.ustIdNr).trim() !== "") {
    const norm = String(roh.ustIdNr).trim().replace(/[\s-]+/g, "").toUpperCase();
    if (!UST_ID_RE.test(norm)) fehler.push("ustIdNr ist ungültig.");
    else ustIdNr = norm;
  }
  let steuernummer = null;
  if (roh.steuernummer !== undefined && roh.steuernummer !== null && String(roh.steuernummer).trim() !== "") {
    const norm = String(roh.steuernummer).trim();
    if (!STEUER_NR_RE.test(norm)) fehler.push("steuernummer ist ungültig.");
    else steuernummer = norm;
  }

  let zahlungsart = "ueberweisung";
  if (roh.zahlungsart !== undefined && roh.zahlungsart !== null && String(roh.zahlungsart).trim() !== "") {
    const norm = String(roh.zahlungsart).trim().toLowerCase();
    if (!ERLAUBTE_ZAHLUNGSARTEN.has(norm)) fehler.push("zahlungsart ist unbekannt.");
    else zahlungsart = norm;
  }

  let mandatReferenz = null;
  if (roh.mandatReferenz !== undefined && roh.mandatReferenz !== null && String(roh.mandatReferenz).trim() !== "") {
    const norm = String(roh.mandatReferenz).trim();
    if (!MANDAT_REF_RE.test(norm)) fehler.push("mandatReferenz ist ungültig.");
    else mandatReferenz = norm;
  }

  let ibanMaskiert = null;
  if (roh.iban !== undefined && roh.iban !== null && String(roh.iban).trim() !== "") {
    const norm = ibanNormalisieren(String(roh.iban));
    if (!norm) fehler.push("iban ist ungültig (Klartext wird nicht ausgegeben).");
    else ibanMaskiert = ibanMaskieren(norm);
  }

  if (fehler.length > 0) {
    return { ok: false, fehler, kunde: null };
  }
  return {
    ok: true,
    fehler: [],
    kunde: tiefFrieren({
      kundeId,
      kundenNummer,
      mandantId,
      unternehmensname,
      rechtsform,
      rechnungsAnschrift: reAnschrift.wert,
      abweichendeRechnungsAnschrift: abwAnschrift.wert,
      ansprechpartner,
      rechnungsempfaenger,
      zahlungsbedingungen: zb.wert,
      ustIdNr,
      steuernummer,
      zahlungsart,
      mandatReferenz,
      ibanMaskiert,
    }),
  };
}

/**
 * Validiert einen unveränderlichen historischen Vertragsversions-Snapshot.
 * Alle Geldbeträge werden exakt als sichere Cent-Ganzzahlen gespeichert.
 */
export function vertragsVersionSnapshotPruefen(roh) {
  const fehler = [];
  if (!istObjekt(roh) || hatVerbotenenSchluessel(roh)) {
    return { ok: false, fehler: ["Vertrags-Snapshot muss ein sicheres Objekt ohne verbotene Schlüssel sein."], snapshot: null };
  }

  const vertragId = kanonischeIdNormalisieren(roh.vertragId, "vertragId");
  const kundeId = kanonischeIdNormalisieren(roh.kundeId, "kundeId");
  const mandantId = kanonischeIdNormalisieren(roh.mandantId, "mandantId");
  const angebotId = roh.angebotId === undefined || roh.angebotId === null || roh.angebotId === ""
    ? null
    : kanonischeIdNormalisieren(roh.angebotId, "angebotId");
  const version = roh.version;
  const gueltigAb = typeof roh.gueltigAb === "string" ? roh.gueltigAb.trim() : null;
  const gueltigBis = roh.gueltigBis === undefined || roh.gueltigBis === null || roh.gueltigBis === ""
    ? null
    : String(roh.gueltigBis).trim();
  const status = roh.status === undefined ? "entwurf" : String(roh.status).trim().toLowerCase();
  const pv = roh.preisversion === undefined || roh.preisversion === null || roh.preisversion === ""
    ? AKTUELLE_PREISVERSION
    : String(roh.preisversion).trim();

  if (!vertragId) fehler.push("vertragId fehlt oder ist ungültig.");
  if (!kundeId) fehler.push("kundeId fehlt oder ist ungültig.");
  if (!mandantId) fehler.push("mandantId fehlt oder ist ungültig.");
  if (roh.angebotId !== undefined && roh.angebotId !== null && roh.angebotId !== "" && !angebotId) {
    fehler.push("angebotId ist ungültig.");
  }
  if (!Number.isInteger(version) || version < 1) fehler.push("version muss eine positive ganze Zahl sein.");
  if (!tagGueltig(gueltigAb)) fehler.push("gueltigAb muss ein gültiges Datum (JJJJ-MM-TT) sein.");
  if (gueltigBis !== null && !tagGueltig(gueltigBis)) fehler.push("gueltigBis muss ein gültiges Datum (JJJJ-MM-TT) oder null sein.");
  if (tagGueltig(gueltigAb) && gueltigBis !== null && tagGueltig(gueltigBis) && gueltigBis < gueltigAb) {
    fehler.push("gueltigBis darf nicht vor gueltigAb liegen.");
  }
  if (!ERLAUBTE_VERTRAGSSTATUS.has(status)) fehler.push("Vertragsstatus ist unbekannt.");
  if (!sauberText(pv, 40)) fehler.push("preisversion ist ungültig.");

  const positionen = [];
  const gesehenePositionIds = new Set();
  if (!Array.isArray(roh.positionen)) {
    fehler.push("positionen muss ein Array sein.");
  } else {
    roh.positionen.forEach((p, idx) => {
      if (!istObjekt(p) || hatVerbotenenSchluessel(p)) {
        fehler.push(`positionen[${idx}] ist ungültig.`);
        return;
      }
      const positionsId = kanonischeIdNormalisieren(p.positionsId, "positionsId");
      const bezeichnung = sauberText(p.bezeichnung, 160);
      const menge = p.menge;
      const hatCent = p.einzelpreisCent !== undefined;
      const hatEuro = p.einzelpreisEuro !== undefined;
      if (hatCent && hatEuro) {
        fehler.push(`positionen[${idx}] darf nicht gleichzeitig einzelpreisCent und einzelpreisEuro setzen.`);
      }
      const einzelpreisCent = hatCent && !hatEuro
        ? (Number.isSafeInteger(p.einzelpreisCent) ? p.einzelpreisCent : null)
        : (hatEuro && !hatCent ? euroZuCent(p.einzelpreisEuro) : null);
      if (!positionsId) fehler.push(`positionen[${idx}].positionsId ungültig.`);
      else if (gesehenePositionIds.has(positionsId)) fehler.push(`positionen[${idx}].positionsId ist doppelt vergeben.`);
      else gesehenePositionIds.add(positionsId);
      if (!bezeichnung) fehler.push(`positionen[${idx}].bezeichnung fehlt.`);
      if (typeof menge !== "number" || !Number.isFinite(menge) || menge <= 0 || !Number.isInteger(menge)) {
        fehler.push(`positionen[${idx}].menge muss eine positive ganze Zahl sein.`);
      }
      if (!hatCent && !hatEuro) {
        fehler.push(`positionen[${idx}].einzelpreis fehlt.`);
      } else if (!(hatCent && hatEuro) && (einzelpreisCent === null || einzelpreisCent < 0)) {
        fehler.push(`positionen[${idx}].einzelpreis ist ungültig.`);
      }
      if (positionsId && bezeichnung && Number.isInteger(menge) && menge > 0 && !(hatCent && hatEuro) && einzelpreisCent !== null && einzelpreisCent >= 0) {
        const gesamtBig = BigInt(menge) * BigInt(einzelpreisCent);
        if (gesamtBig > MAX_SAFE_BIG) {
          fehler.push(`positionen[${idx}] überschreitet den sicheren Cent-Bereich.`);
        } else {
          positionen.push({
            positionsId,
            bezeichnung,
            menge,
            einzelpreisCent,
            gesamtCent: Number(gesamtBig),
          });
        }
      }
    });
  }

  const gesamtNettoCent = summeCentSicher(positionen.map((p) => p.gesamtCent));
  if (gesamtNettoCent === null) fehler.push("Gesamtsumme überschreitet den sicheren Cent-Bereich.");

  if (fehler.length > 0) {
    return { ok: false, fehler, snapshot: null };
  }
  return {
    ok: true,
    fehler: [],
    snapshot: tiefFrieren({
      vertragId,
      kundeId,
      mandantId,
      angebotId,
      version,
      gueltigAb,
      gueltigBis,
      status,
      preisversion: pv,
      positionen,
      gesamtNettoCent,
    }),
  };
}

/** Liefert den aktuellen Stand aller Abrechnungs-/Live-Schalter (dynamisch, fail-closed Default). */
export function liveFreigabeStatus(opts = {}) {
  const pv = preisversion(AKTUELLE_PREISVERSION);
  return tiefFrieren({
    autoRechnungslauf: autoRechnungslaufLiveFreigegeben(opts),
    autoRechnungsversand: autoRechnungsversandLiveFreigegeben(opts),
    autoMahnung: autoMahnungLiveFreigegeben(opts),
    liveZahlung: liveZahlungFreigegeben(),
    buchungAktiv: buchungAktiv(),
    aktuellePreisversion: AKTUELLE_PREISVERSION,
    be02Preisversion: PREISVERSION_BE02,
    liveTarifeAnzahl: pv && Array.isArray(pv.tarife) ? pv.tarife.length : 0,
  });
}
