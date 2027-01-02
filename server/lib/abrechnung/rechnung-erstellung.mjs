/* ==========================================================================
   RECHNUNGSERSTELLUNG, NUMMERNKREISE & UNVERÄNDERLICHKEIT (WR-03: W-R07 + W-R08)

   Serverseitiger Rechnungskern mit harter Nummernkreistrennung, atomarer
   Fortlaufnummerierung, Doppelabrechnungsschutz und SHA-256-Siegel:
   - Nutzt `./preis-rabatt-berechnung.mjs` (delegiert an `../preise.mjs`),
     `../rechnungsausgang.mjs` (`RECHNUNG_GRENZEN`, `USTG_AUFBEWAHRUNG_JAHRE`,
     `ustg14PflichtfelderPruefen`) und `../raumsperre.mjs` (`unterRaumsperre`).
   - KEIN Zugriff auf Zahlungs-/Mahnlogik oder globale Zahlungssperren.
   - Harte Sperre: `AUTO_RECHNUNGSLAUF_LIVE_FREIGEGEBEN` ist fest `false`.
     Produktive Rechnungen (`modus: "produktiv"`, Nummernkreis `RE-...`) werden
     fail-closed mit `LIVE_GESPERRT` abgewiesen und können durch keinen Aufrufer-
     Parameter und keine Umgebungsvariable geöffnet werden.
   - Strikte Nummernkreistrennung:
       - `entwurf`   -> `ENTWURF-JJJJ-NNNNNN`
       - `test`      -> `TEST-JJJJ-NNNNNN`
       - `produktiv` -> `RE-JJJJ-NNNNNN` (gesperrt)
     Entwurfs- und Testläufe lesen oder verändern den `RE`-Zähler niemals.
   - Atomare Nebenläufigkeitssicherung via `unterRaumsperre` + Create-Only
     (`store.setJSONWennNeu`): keine doppelten Nummern, keine Lücken bei
     gleichzeitigen Aufrufen, kein Überschreiben finalisierter Rechnungen.
   - Idempotenter Doppelabrechnungsschutz auf dem Schlüssel
     `(modus, mandantId, vertragId, abrechnungsMonat, art, schluessel)`:
     identische Wiederholungen liefern die gespeicherte Rechnung zurück
     (`idempotent: true`), ohne den Zähler zu erhöhen; abweichende Nutzlasten
     melden `IDEMPOTENZ_KONFLIKT`.
   ========================================================================== */

import { createHash } from "node:crypto";
import {
  RECHNUNG_GRENZEN,
  USTG_AUFBEWAHRUNG_JAHRE,
  ustg14PflichtfelderPruefen,
} from "../rechnungsausgang.mjs";
import {
  bicNormalisieren,
  glaeubigerIdNormalisieren,
  ibanNormalisieren,
} from "../zahlungsadapter.mjs";
import {
  ustIdPruefen,
  steuernummerPruefen,
  wirtschaftsIdNrPruefen,
  herkunftPruefen,
  rechnungsSteuerkennungAuswaehlen,
} from "../steuerkennungen.mjs";
import { unterRaumsperre } from "../raumsperre.mjs";
import { pruefeAutoRechnungslaufLive } from "./abrechnung-freigaben.mjs";
import {
  AbrechnungPreisFehler,
  berechnungErstellen,
  berechnungSiegelPruefen,
  bigIntCentZuEuroText,
  istGueltigerKalendertag,
  istGueltigerMonat,
  kalenderTageAddieren,
  kanonischesJson,
  monatsGrenzen,
  sha256Kanonisch,
  sichereCentZahl,
  tiefEinfrieren,
  zuBigIntCent,
} from "./preis-rabatt-berechnung.mjs";

/**
 * Rückwärtskompatible Default-Konstante (`false`).
 * Maßgeblich zur Laufzeit ist `pruefeAutoRechnungslaufLive(...)` über `betreiber-freigaben.mjs`.
 */
export const AUTO_RECHNUNGSLAUF_LIVE_FREIGEGEBEN = false;

export const RECHNUNG_SCHEMA_VERSION = "wr03-rechnung-v1";
export const ZULAESSIGE_UST_SAETZE = Object.freeze([0, 7, 19]);
export const RECHNUNGS_MODI = Object.freeze(["entwurf", "test", "produktiv"]);
export const RECHNUNGS_ARTEN = Object.freeze(["monatlich", "einmalig", "anteilig"]);
export const NUMMERNKREIS_PRAEFIX = Object.freeze({
  entwurf: "ENTWURF",
  test: "TEST",
  produktiv: "RE",
});

export const RECHNUNG_ERSTELLUNG_FEHLERCODES = Object.freeze({
  LIVE_GESPERRT: "LIVE_GESPERRT",
  EINGABE_UNGUELTIG: "EINGABE_UNGUELTIG",
  UST_SATZ_UNGUELTIG: "UST_SATZ_UNGUELTIG",
  SPEICHER_UNGUELTIG: "SPEICHER_UNGUELTIG",
  BETRAG_UEBERLAUF: "BETRAG_UEBERLAUF",
  IDEMPOTENZ_KONFLIKT: "IDEMPOTENZ_KONFLIKT",
  RECHNUNG_UNVERAENDERLICH: "RECHNUNG_UNVERAENDERLICH",
  SIEGEL_UNGUELTIG: "SIEGEL_UNGUELTIG",
  LEISTUNGSZEITRAUM_UNGUELTIG: "LEISTUNGSZEITRAUM_UNGUELTIG",
  NUMMERNKREIS_ERSCHOEPFT: "NUMMERNKREIS_ERSCHOEPFT",
});

const MAX_NETTO_CENT = BigInt(RECHNUNG_GRENZEN.betrag) * 100n;
const MAX_SAFE_BIG = BigInt(Number.MAX_SAFE_INTEGER);
const PROTOTYP_SCHLUESSEL = new Set(["__proto__", "constructor", "prototype"]);
const STEUERZEICHEN_RE = /[\u0000-\u001F\u007F]/; // eslint-disable-line no-control-regex
const ID_RE = /^[A-Za-z0-9][A-Za-z0-9._:-]{0,119}$/;
const RECHNUNGSNUMMER_RE = /^[A-Za-z0-9][A-Za-z0-9-]{0,39}$/;
const ISO_ZEIT_RE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,3})?Z$/;
const ZAEHLER_SCHLUESSEL_PREFIX = "abrechnung:zaehler:";
const RECHNUNG_SCHLUESSEL_PREFIX = "abrechnung:rechnung:";
const IDEMPOTENZ_SCHLUESSEL_PREFIX = "abrechnung:idempotenz:";

const istObjekt = (x) => Boolean(x) && typeof x === "object" && !Array.isArray(x);

const hatProtokey = (wert, gesehen = new WeakSet()) => {
  if (!wert || typeof wert !== "object") return false;
  if (gesehen.has(wert)) return false;
  gesehen.add(wert);
  if (Array.isArray(wert)) {
    for (const el of wert) {
      if (hatProtokey(el, gesehen)) return true;
    }
    return false;
  }
  for (const k of Object.keys(wert)) {
    if (PROTOTYP_SCHLUESSEL.has(k)) return true;
    if (hatProtokey(wert[k], gesehen)) return true;
  }
  return false;
};

const saubererText = (wert, max = 240) => (
  typeof wert === "string"
  && wert.trim().length > 0
  && wert.length <= max
  && !STEUERZEICHEN_RE.test(wert)
);

const fehlerErgebnis = (code, nachricht) => tiefEinfrieren({ ok: false, code, nachricht });

const zaehlerSchluessel = (praefix, jahr) => `${ZAEHLER_SCHLUESSEL_PREFIX}${praefix}:${jahr}`;
const rechnungSchluessel = (nummer) => `${RECHNUNG_SCHLUESSEL_PREFIX}${nummer}`;
const idempotenzSpeicherSchluessel = (hash) => `${IDEMPOTENZ_SCHLUESSEL_PREFIX}${hash}`;
const laufRaum = (praefix) => `abrechnung:lauf:${praefix}`;

/** Prüft das Speicher-Interface (`get`, `setJSON`, `setJSONWennNeu`). */
function speicherGueltig(store) {
  return Boolean(
    istObjekt(store)
    && typeof store.get === "function"
    && typeof store.setJSON === "function"
    && typeof store.setJSONWennNeu === "function",
  );
}

/**
 * Exakte `BigInt`-Umsatzsteuerberechnung (HALF-UP), deckungsgleich zu `rechnungsausgang.mjs`.
 * @param {bigint|number|string} nettoCent
 * @param {number} ustSatz
 * @returns {{ nettoCentBig: bigint, steuerCentBig: bigint, bruttoCentBig: bigint }}
 */
export function ustBetraegeBerechnen(nettoCent, ustSatz) {
  if (!Number.isInteger(ustSatz) || !ZULAESSIGE_UST_SAETZE.includes(ustSatz)) {
    throw new AbrechnungPreisFehler(
      RECHNUNG_ERSTELLUNG_FEHLERCODES.UST_SATZ_UNGUELTIG,
      "Zulässige Umsatzsteuersätze sind ausschließlich 0 %, 7 % oder 19 %.",
    );
  }
  const nettoCentBig = zuBigIntCent(nettoCent, "nettoCent");
  if (nettoCentBig < 0n) {
    throw new AbrechnungPreisFehler(
      RECHNUNG_ERSTELLUNG_FEHLERCODES.EINGABE_UNGUELTIG,
      "Rechnungs-Nettobetrag darf nicht negativ sein.",
    );
  }
  if (nettoCentBig > MAX_NETTO_CENT || nettoCentBig > MAX_SAFE_BIG) {
    throw new AbrechnungPreisFehler(
      RECHNUNG_ERSTELLUNG_FEHLERCODES.BETRAG_UEBERLAUF,
      "Nettobetrag überschreitet den zulässigen Höchstbetrag.",
    );
  }
  const steuerCentBig = (nettoCentBig * BigInt(ustSatz * 100) + 5000n) / 10000n;
  const bruttoCentBig = nettoCentBig + steuerCentBig;
  if (bruttoCentBig > MAX_SAFE_BIG) {
    throw new AbrechnungPreisFehler(
      RECHNUNG_ERSTELLUNG_FEHLERCODES.BETRAG_UEBERLAUF,
      "Bruttobetrag überschreitet den sicheren Ganzzahlbereich.",
    );
  }
  return { nettoCentBig, steuerCentBig, bruttoCentBig };
}

/**
 * Erzeugt die formatierte Rechnungsnummer für einen Nummernkreis (`PREF-JJJJ-NNNNNN`).
 * @param {"ENTWURF"|"TEST"|"RE"} praefix
 * @param {number} jahr
 * @param {number} lfd
 * @returns {string}
 */
export function rechnungsNummerFormatieren(praefix, jahr, lfd) {
  if (!Object.values(NUMMERNKREIS_PRAEFIX).includes(praefix)) {
    throw new Error("Ungültiger Nummernkreis-Präfix.");
  }
  if (!Number.isInteger(jahr) || jahr < 2000 || jahr > 9999) {
    throw new Error("Ungültiges Rechnungsjahr.");
  }
  if (!Number.isSafeInteger(lfd) || lfd < 1) {
    throw new Error("Laufende Rechnungsnummer muss eine positive Ganzzahl sein.");
  }
  const nummer = `${praefix}-${jahr}-${String(lfd).padStart(6, "0")}`;
  if (!RECHNUNGSNUMMER_RE.test(nummer)) {
    throw new Error("Erzeugte Rechnungsnummer überschreitet das zulässige Format.");
  }
  return nummer;
}

/**
 * Berechnet den kanonischen SHA-256-Idempotenzschlüssel über
 * `(modus, mandantId, vertragId, abrechnungsMonat, art, schluessel)`.
 * @param {{ modus: string, mandantId: string, vertragId: string, abrechnungsMonat: string, art: string, schluessel: string }} tupel
 * @returns {string}
 */
export function idempotenzHashErzeugen(tupel) {
  return sha256Kanonisch({
    modus: tupel.modus,
    mandantId: tupel.mandantId,
    vertragId: tupel.vertragId,
    abrechnungsMonat: tupel.abrechnungsMonat,
    art: tupel.art,
    schluessel: tupel.schluessel,
  });
}

/**
 * Prüft das SHA-256-Inhaltssiegel einer finalisierten Rechnung (Manipulationsschutz).
 * @param {any} rechnung
 * @returns {{ ok: boolean, gueltig: boolean, erwartet: string|null, berechnet: string|null, grund: string|null }}
 */
export function rechnungSiegelPruefen(rechnung) {
  if (!istObjekt(rechnung)) {
    return { ok: false, gueltig: false, erwartet: null, berechnet: null, grund: "Kein gültiges Rechnungsobjekt." };
  }
  if (typeof rechnung.siegel !== "string" || !/^[a-f0-9]{64}$/.test(rechnung.siegel)) {
    return { ok: false, gueltig: false, erwartet: null, berechnet: null, grund: "Siegel fehlt oder ist ungültig formatiert." };
  }
  const kopie = { ...rechnung };
  const erwartet = kopie.siegel;
  delete kopie.siegel;
  let berechnet;
  try {
    berechnet = sha256Kanonisch(kopie);
  } catch {
    return { ok: false, gueltig: false, erwartet, berechnet: null, grund: "Inhalt nicht kanonisch serialisierbar." };
  }
  const gueltig = berechnet === erwartet;
  return {
    ok: gueltig,
    gueltig,
    erwartet,
    berechnet,
    grund: gueltig ? null : "Rechnungssiegel stimmt nicht mit dem Inhalt überein.",
  };
}

/**
 * Speichert eine bereits versiegelte Rechnung unveränderlich (`setJSONWennNeu`).
 * Überschreiben oder Verändern einer vorhandenen Nummer wird fail-closed abgelehnt.
 * @param {any} store
 * @param {any} rechnung
 */
export async function rechnungSpeichernUnveraenderlich(store, rechnung) {
  if (!speicherGueltig(store)) {
    return fehlerErgebnis(RECHNUNG_ERSTELLUNG_FEHLERCODES.SPEICHER_UNGUELTIG, "Speicher muss get, setJSON und setJSONWennNeu bereitstellen.");
  }
  if (!istObjekt(rechnung) || typeof rechnung.nummer !== "string" || !RECHNUNGSNUMMER_RE.test(rechnung.nummer)) {
    return fehlerErgebnis(RECHNUNG_ERSTELLUNG_FEHLERCODES.EINGABE_UNGUELTIG, "Ungültige Rechnungsnummer.");
  }
  if (rechnung.modus === "produktiv") {
    const livePruef = pruefeAutoRechnungslaufLive({
      ausstellungsDatum: rechnung.ausstellungsDatum,
      abrechnungsMonat: rechnung.abrechnungsMonat,
    });
    if (!livePruef.aktiv) {
      return fehlerErgebnis(
        RECHNUNG_ERSTELLUNG_FEHLERCODES.LIVE_GESPERRT,
        livePruef.code === "RUECKWIRKUNG_GESPERRT"
          ? livePruef.grund
          : "Produktive Rechnungen sind gesperrt (AUTO_RECHNUNGSLAUF_LIVE_FREIGEGEBEN ist false).",
      );
    }
  }
  const pruefung = rechnungSiegelPruefen(rechnung);
  if (!pruefung.gueltig) {
    return fehlerErgebnis(RECHNUNG_ERSTELLUNG_FEHLERCODES.SIEGEL_UNGUELTIG, pruefung.grund || "Siegel ungültig.");
  }
  const angelegt = await store.setJSONWennNeu(rechnungSchluessel(rechnung.nummer), rechnung);
  if (!angelegt) {
    return fehlerErgebnis(
      RECHNUNG_ERSTELLUNG_FEHLERCODES.RECHNUNG_UNVERAENDERLICH,
      "Eine Rechnung mit dieser Nummer existiert bereits und darf nicht überschrieben werden.",
    );
  }
  return tiefEinfrieren({ ok: true, nummer: rechnung.nummer, siegel: rechnung.siegel });
}

/**
 * Liest eine gespeicherte Rechnung aus dem Store und prüft ihr SHA-256-Siegel (fail-closed).
 * @param {any} store
 * @param {string} nummer
 */
export async function rechnungLesen(store, nummer) {
  if (!speicherGueltig(store)) {
    return fehlerErgebnis(RECHNUNG_ERSTELLUNG_FEHLERCODES.SPEICHER_UNGUELTIG, "Speicher ist ungültig.");
  }
  if (typeof nummer !== "string" || !RECHNUNGSNUMMER_RE.test(nummer)) {
    return fehlerErgebnis(RECHNUNG_ERSTELLUNG_FEHLERCODES.EINGABE_UNGUELTIG, "Ungültige Rechnungsnummer.");
  }
  const daten = await store.get(rechnungSchluessel(nummer), { type: "json" });
  if (!daten) {
    return fehlerErgebnis(RECHNUNG_ERSTELLUNG_FEHLERCODES.EINGABE_UNGUELTIG, "Rechnung nicht gefunden.");
  }
  const pruefung = rechnungSiegelPruefen(daten);
  if (!pruefung.gueltig) {
    return fehlerErgebnis(RECHNUNG_ERSTELLUNG_FEHLERCODES.SIEGEL_UNGUELTIG, "Gespeicherte Rechnung wurde verändert (Siegel ungültig).");
  }
  return tiefEinfrieren({ ok: true, rechnung: daten });
}

/**
 * Liest den aktuellen Zählerstand eines Nummernkreises rein lesend (ohne Seiteneffekt).
 * @param {any} store
 * @param {{ modus: "entwurf"|"test"|"produktiv", jahr: number }} optionen
 */
export async function zaehlerStandLesen(store, { modus, jahr }) {
  if (!speicherGueltig(store)) {
    return fehlerErgebnis(RECHNUNG_ERSTELLUNG_FEHLERCODES.SPEICHER_UNGUELTIG, "Speicher ist ungültig.");
  }
  if (!RECHNUNGS_MODI.includes(modus) || !Number.isInteger(jahr) || jahr < 2000 || jahr > 9999) {
    return fehlerErgebnis(RECHNUNG_ERSTELLUNG_FEHLERCODES.EINGABE_UNGUELTIG, "Ungültiger Modus oder Jahr.");
  }
  const praefix = NUMMERNKREIS_PRAEFIX[modus];
  const eintrag = await store.get(zaehlerSchluessel(praefix, jahr), { type: "json" });
  const lfd = istObjekt(eintrag) && Number.isSafeInteger(eintrag.lfd) && eintrag.lfd >= 0 ? eintrag.lfd : 0;
  const zuletztNummer = istObjekt(eintrag) && typeof eintrag.zuletztNummer === "string" ? eintrag.zuletztNummer : null;
  return tiefEinfrieren({ ok: true, modus, praefix, jahr, lfd, zuletztNummer });
}

const EMAIL_EINFACH_RE = /^[^\s@<>",;]+@[^\s@<>",;]+\.[^\s@<>",;]+$/;
const LAND_ISO2_RE = /^[A-Z]{2}$/;
const SCHEME_ID_RE = /^[0-9A-Z]{2,4}$/;
const SEPA_MANDATSREF_RE = /^[A-Za-z0-9+?:().,'/ -]{1,35}$/;
const SEPA_E2E_RE = /^[A-Za-z0-9+?:().,/-]{1,35}$/;

const wertGesetzt = (wert) => (
  wert !== undefined
  && wert !== null
  && !(typeof wert === "string" && wert.trim() === "")
);

const eingabeFehler = (nachricht) => new AbrechnungPreisFehler(
  RECHNUNG_ERSTELLUNG_FEHLERCODES.EINGABE_UNGUELTIG,
  nachricht,
);

function optionalesLand(wert, feldName = "land") {
  if (!wertGesetzt(wert)) return null;
  if (!saubererText(wert, 10)) throw eingabeFehler(`${feldName} ist ungültig.`);
  const land = wert.trim().toUpperCase();
  if (!LAND_ISO2_RE.test(land)) throw eingabeFehler(`${feldName} muss ein ISO-3166-1-Alpha-2-Ländercode sein.`);
  return land;
}

function optionaleEmail(wert, feldName = "email") {
  if (!wertGesetzt(wert)) return null;
  if (!saubererText(wert, 200)) throw eingabeFehler(`${feldName} ist ungültig.`);
  const mail = wert.trim();
  if (!EMAIL_EINFACH_RE.test(mail)) throw eingabeFehler(`${feldName} hat ein ungültiges E-Mail-Format.`);
  return mail;
}

function optionalesTelefon(wert, feldName = "telefon") {
  if (!wertGesetzt(wert)) return null;
  if (!saubererText(wert, 60)) throw eingabeFehler(`${feldName} ist ungültig.`);
  const tel = wert.trim();
  if ((tel.match(/\d/g) || []).length < 3) throw eingabeFehler(`${feldName} muss mindestens 3 Ziffern enthalten.`);
  return tel;
}

function optionalerEndpoint(endpointIdRoh, endpointSchemeRoh, praefix = "") {
  const idFeld = `${praefix}endpointId`;
  const schemeFeld = `${praefix}endpointScheme`;
  const hatId = wertGesetzt(endpointIdRoh);
  const hatScheme = wertGesetzt(endpointSchemeRoh);
  let endpointId = null;
  let endpointScheme = null;
  if (hatId) {
    if (!saubererText(endpointIdRoh, 200)) throw eingabeFehler(`${idFeld} ist ungültig.`);
    endpointId = endpointIdRoh.trim();
  }
  if (hatScheme) {
    if (!saubererText(endpointSchemeRoh, 10)) throw eingabeFehler(`${schemeFeld} ist ungültig.`);
    const scheme = endpointSchemeRoh.trim().toUpperCase();
    if (!SCHEME_ID_RE.test(scheme)) throw eingabeFehler(`${schemeFeld} hat ein ungültiges Format.`);
    if (!endpointId) throw eingabeFehler(`${schemeFeld} erfordert eine gesetzte ${idFeld}.`);
    endpointScheme = scheme;
  }
  return { endpointId, endpointScheme };
}

function optionaleSepaRef(wert, regex, feldName) {
  if (!wertGesetzt(wert)) return null;
  if (!saubererText(wert, 35)) throw eingabeFehler(`${feldName} darf maximal 35 Zeichen lang sein und keine Steuerzeichen enthalten.`);
  const ref = wert.trim();
  if (!regex.test(ref) || ref.startsWith("/") || ref.endsWith("/") || ref.includes("//")) {
    throw eingabeFehler(`${feldName} entspricht nicht dem ISO-20022-SEPA-Format (max. 35 Zeichen).`);
  }
  return ref;
}

function optionaleIban(wert, feldName = "betreiber.iban") {
  if (!wertGesetzt(wert)) return null;
  if (!saubererText(wert, 60)) throw eingabeFehler(`${feldName} ist ungültig.`);
  const norm = ibanNormalisieren(wert);
  if (!norm) throw eingabeFehler(`${feldName} ist keine gültige IBAN (Format oder ISO-13616-MOD-97-Prüfziffer).`);
  return norm;
}

function optionaleBic(wert, feldName = "betreiber.bic") {
  if (!wertGesetzt(wert)) return null;
  if (!saubererText(wert, 20)) throw eingabeFehler(`${feldName} ist ungültig.`);
  const norm = bicNormalisieren(wert);
  if (!norm) throw eingabeFehler(`${feldName} ist keine gültige BIC (ISO 9362, 8 oder 11 Zeichen).`);
  return norm;
}

function optionalerBankname(wert, feldName = "betreiber.bankname") {
  if (!wertGesetzt(wert)) return null;
  if (!saubererText(wert, 160)) throw eingabeFehler(`${feldName} ist ungültig (max. 160 Zeichen, keine Steuerzeichen).`);
  return wert.trim();
}

function optionaleGlaeubigerId(wert, feldName = "betreiber.glaeubigerId") {
  if (!wertGesetzt(wert)) return null;
  if (!saubererText(wert, 40)) throw eingabeFehler(`${feldName} ist ungültig.`);
  const norm = glaeubigerIdNormalisieren(wert);
  if (!norm) throw eingabeFehler(`${feldName} ist keine gültige SEPA-Gläubiger-ID (Format oder MOD-97-Prüfziffer).`);
  return norm;
}

function betreiberNormalisieren(roh) {
  if (roh === undefined || roh === null) return {};
  if (!istObjekt(roh) || hatProtokey(roh)) {
    throw eingabeFehler("betreiber muss ein gültiges Objekt ohne unzulässige Schlüssel sein.");
  }
  const land = optionalesLand(roh.land, "betreiber.land");
  const email = optionaleEmail(roh.email, "betreiber.email");
  const telefon = optionalesTelefon(roh.telefon, "betreiber.telefon");
  const { endpointId, endpointScheme } = optionalerEndpoint(roh.endpointId, roh.endpointScheme, "betreiber.");
  const iban = optionaleIban(roh.iban, "betreiber.iban");
  const bic = optionaleBic(roh.bic, "betreiber.bic");
  const bankname = optionalerBankname(roh.bankname, "betreiber.bankname");
  const glaeubigerId = optionaleGlaeubigerId(roh.glaeubigerId, "betreiber.glaeubigerId");
  let ustIdNorm = null;
  let ustIdPruef = null;
  if (wertGesetzt(roh.ustId)) {
    if (!saubererText(roh.ustId, 60)) throw eingabeFehler("betreiber.ustId ist ungültig.");
    ustIdPruef = ustIdPruefen(roh.ustId);
    if (!ustIdPruef.ok && ustIdPruef.code === "FALSCHER_TYP") throw eingabeFehler(ustIdPruef.grund);
    ustIdNorm = ustIdPruef.ok ? ustIdPruef.wert : roh.ustId.trim();
  }
  let steuernummerNorm = null;
  let steuernummerPruef = null;
  if (wertGesetzt(roh.steuernummer)) {
    if (!saubererText(roh.steuernummer, 60)) throw eingabeFehler("betreiber.steuernummer ist ungültig.");
    steuernummerPruef = steuernummerPruefen(roh.steuernummer);
    if (!steuernummerPruef.ok && steuernummerPruef.code === "FALSCHER_TYP") throw eingabeFehler(steuernummerPruef.grund);
    steuernummerNorm = steuernummerPruef.ok ? steuernummerPruef.wert : roh.steuernummer.trim();
  }
  let wirtschaftsIdNrNorm = null;
  let wirtschaftsIdNrPruef = null;
  if (wertGesetzt(roh.wirtschaftsIdNr)) {
    if (!saubererText(roh.wirtschaftsIdNr, 60)) throw eingabeFehler("betreiber.wirtschaftsIdNr ist ungültig.");
    wirtschaftsIdNrPruef = wirtschaftsIdNrPruefen(roh.wirtschaftsIdNr);
    if (!wirtschaftsIdNrPruef.ok && wirtschaftsIdNrPruef.code === "FALSCHER_TYP") throw eingabeFehler(wirtschaftsIdNrPruef.grund);
    wirtschaftsIdNrNorm = wirtschaftsIdNrPruef.ok ? wirtschaftsIdNrPruef.wert : roh.wirtschaftsIdNr.trim();
  }
  const bestaetigtFlags = {};
  const herkunftFelder = {};
  for (const [bKey, hKey, wertNorm, wertPruef, label] of [
    ["ustIdBestaetigt", "ustIdHerkunft", ustIdNorm, ustIdPruef, "USt-IdNr."],
    ["steuernummerBestaetigt", "steuernummerHerkunft", steuernummerNorm, steuernummerPruef, "Steuernummer"],
    ["wirtschaftsIdNrBestaetigt", "wirtschaftsIdNrHerkunft", wirtschaftsIdNrNorm, wirtschaftsIdNrPruef, "Wirtschafts-IdNr."],
  ]) {
    if (roh[bKey] !== undefined && roh[bKey] !== null) {
      if (typeof roh[bKey] !== "boolean") throw eingabeFehler(`betreiber.${bKey} muss ein Wahrheitswert sein.`);
      bestaetigtFlags[bKey] = roh[bKey];
    }
    if (roh[bKey] === true) {
      if (!wertNorm || !wertPruef || !wertPruef.ok || wertPruef.istPlatzhalter) {
        throw eingabeFehler(
          wertPruef && !wertPruef.ok
            ? wertPruef.grund
            : `${label} darf ohne gültigen Nicht-Platzhalter-Wert nicht als bestätigt gespeichert werden.`,
        );
      }
    }
    if (wertGesetzt(roh[hKey])) {
      if (!saubererText(roh[hKey], 300)) throw eingabeFehler(`betreiber.${hKey} ist ungültig.`);
      const hp = herkunftPruefen(roh[hKey], { pflicht: roh[bKey] === true });
      if (!hp.ok) throw eingabeFehler(hp.grund);
      herkunftFelder[hKey] = hp.wert;
    } else if (roh[bKey] === true) {
      throw eingabeFehler(`Für betreiber.${bKey} ist eine Herkunfts-/Bescheid-Referenz erforderlich.`);
    }
  }
  return {
    ...(saubererText(roh.firma, 160) ? { firma: roh.firma.trim() } : {}),
    ...(saubererText(roh.anschrift, 300) ? { anschrift: roh.anschrift.trim() } : {}),
    ...(saubererText(roh.strasse, 200) ? { strasse: roh.strasse.trim() } : {}),
    ...(saubererText(roh.plz, 20) ? { plz: roh.plz.trim() } : {}),
    ...(saubererText(roh.ort, 120) ? { ort: roh.ort.trim() } : {}),
    ...(land ? { land } : {}),
    ...(email ? { email } : {}),
    ...(telefon ? { telefon } : {}),
    ...(saubererText(roh.kontaktName, 120) ? { kontaktName: roh.kontaktName.trim() } : {}),
    ...(endpointId ? { endpointId } : {}),
    ...(endpointScheme ? { endpointScheme } : {}),
    ...(steuernummerNorm ? { steuernummer: steuernummerNorm } : {}),
    ...(ustIdNorm ? { ustId: ustIdNorm } : {}),
    ...(wirtschaftsIdNrNorm ? { wirtschaftsIdNr: wirtschaftsIdNrNorm } : {}),
    ...bestaetigtFlags,
    ...herkunftFelder,
    ...(iban ? { iban } : {}),
    ...(bic ? { bic } : {}),
    ...(bankname ? { bankname } : {}),
    ...(glaeubigerId ? { glaeubigerId } : {}),
    kleinunternehmer: roh.kleinunternehmer === true,
  };
}

function kaeuferFelderNormalisieren(eingabe) {
  if (!istObjekt(eingabe) || hatProtokey(eingabe)) {
    throw eingabeFehler("Käuferfelder müssen ein gültiges Objekt ohne unzulässige Schlüssel sein.");
  }
  const land = optionalesLand(eingabe.land, "land");
  const empfaengerEmail = optionaleEmail(eingabe.empfaengerEmail, "empfaengerEmail");
  const { endpointId, endpointScheme } = optionalerEndpoint(eingabe.endpointId, eingabe.endpointScheme, "");
  const mandatsRef = optionaleSepaRef(eingabe.mandatsRef, SEPA_MANDATSREF_RE, "mandatsRef");
  const endToEndId = optionaleSepaRef(eingabe.endToEndId, SEPA_E2E_RE, "endToEndId");
  let empfaengerUstId = null;
  const rohEmpfUst = wertGesetzt(eingabe.empfaengerUstId)
    ? { wert: eingabe.empfaengerUstId, feld: "empfaengerUstId" }
    : (wertGesetzt(eingabe.buyerUstId) ? { wert: eingabe.buyerUstId, feld: "buyerUstId" } : null);
  if (rohEmpfUst) {
    if (!saubererText(rohEmpfUst.wert, 40)) {
      throw eingabeFehler(`${rohEmpfUst.feld} ist ungültig (max. 40 Zeichen, keine Steuerzeichen).`);
    }
    const bp = ustIdPruefen(rohEmpfUst.wert);
    if (!bp.ok || bp.istPlatzhalter) {
      throw eingabeFehler(
        bp.ok
          ? `${rohEmpfUst.feld} darf kein Platzhalter-/Testwert sein.`
          : `${rohEmpfUst.feld} ist ungültig: ${bp.grund}`,
      );
    }
    empfaengerUstId = bp.wert;
  }
  return {
    ...(saubererText(eingabe.strasse, 200) ? { strasse: eingabe.strasse.trim() } : {}),
    ...(saubererText(eingabe.plz, 20) ? { plz: eingabe.plz.trim() } : {}),
    ...(saubererText(eingabe.ort, 120) ? { ort: eingabe.ort.trim() } : {}),
    ...(land ? { land } : {}),
    ...(empfaengerEmail ? { empfaengerEmail } : {}),
    ...(empfaengerUstId ? { empfaengerUstId } : {}),
    ...(eingabe.euLeistung === true ? { euLeistung: true } : {}),
    ...(eingabe.reverseCharge === true ? { reverseCharge: true } : {}),
    ...(endpointId ? { endpointId } : {}),
    ...(endpointScheme ? { endpointScheme } : {}),
    ...(saubererText(eingabe.leitwegId, 80) ? { leitwegId: eingabe.leitwegId.trim() } : {}),
    ...(mandatsRef ? { mandatsRef } : {}),
    ...(eingabe.sepaEinzug === true ? { sepaEinzug: true } : {}),
    ...(endToEndId ? { endToEndId } : {}),
  };
}

function positionenAusBenutzerListe(liste) {
  if (!Array.isArray(liste) || liste.length === 0) {
    throw new AbrechnungPreisFehler(RECHNUNG_ERSTELLUNG_FEHLERCODES.EINGABE_UNGUELTIG, "Mindestens eine Position ist erforderlich.");
  }
  if (liste.length > RECHNUNG_GRENZEN.positionen) {
    throw new AbrechnungPreisFehler(
      RECHNUNG_ERSTELLUNG_FEHLERCODES.EINGABE_UNGUELTIG,
      `Maximal ${RECHNUNG_GRENZEN.positionen} Positionen je Rechnung zulässig.`,
    );
  }
  const ergebnis = [];
  let summeBig = 0n;
  for (let i = 0; i < liste.length; i += 1) {
    const p = liste[i];
    if (!istObjekt(p) || hatProtokey(p) || !saubererText(p.text, RECHNUNG_GRENZEN.text)) {
      throw new AbrechnungPreisFehler(RECHNUNG_ERSTELLUNG_FEHLERCODES.EINGABE_UNGUELTIG, `positionen[${i}].text ist ungültig.`);
    }
    const mengeZahl = p.mengeZahl === undefined ? 1 : p.mengeZahl;
    if (!Number.isSafeInteger(mengeZahl) || mengeZahl <= 0) {
      throw new AbrechnungPreisFehler(RECHNUNG_ERSTELLUNG_FEHLERCODES.EINGABE_UNGUELTIG, `positionen[${i}].mengeZahl muss eine positive Ganzzahl sein.`);
    }
    const einzelCentBig = zuBigIntCent(p.einzelCent, `positionen[${i}].einzelCent`);
    const betragCentBig = einzelCentBig * BigInt(mengeZahl);
    if (einzelCentBig < 0n) {
      throw new AbrechnungPreisFehler(RECHNUNG_ERSTELLUNG_FEHLERCODES.EINGABE_UNGUELTIG, `positionen[${i}].einzelCent darf nicht negativ sein.`);
    }
    summeBig += betragCentBig;
    const mengeText = typeof p.menge === "string" && saubererText(p.menge, RECHNUNG_GRENZEN.kurz)
      ? p.menge.trim()
      : `${mengeZahl}×`;
    ergebnis.push({
      art: typeof p.art === "string" && saubererText(p.art, 40) ? p.art : "sonderposition",
      ...(typeof p.paketId === "string" && saubererText(p.paketId, 60) ? { paketId: p.paketId } : {}),
      text: p.text.trim(),
      menge: mengeText,
      mengeZahl,
      einmalig: p.einmalig === true,
      rabattfaehig: p.rabattfaehig === true,
      einzelCent: sichereCentZahl(einzelCentBig, `positionen[${i}].einzelCent`),
      betragCent: sichereCentZahl(betragCentBig, `positionen[${i}].betragCent`),
      einzel: sichereCentZahl(einzelCentBig, `positionen[${i}].einzel`) / 100,
      betrag: sichereCentZahl(betragCentBig, `positionen[${i}].betrag`) / 100,
      betragEuroText: bigIntCentZuEuroText(betragCentBig),
    });
  }
  return { positionen: ergebnis, nettoCentBig: summeBig, rabattAbzugCent: 0, rabattHistorie: [], preisberechnung: null };
}

function positionenAusPreisSnapshot(snapshot) {
  const siegel = berechnungSiegelPruefen(snapshot);
  if (!siegel.gueltig) {
    throw new AbrechnungPreisFehler(
      RECHNUNG_ERSTELLUNG_FEHLERCODES.SIEGEL_UNGUELTIG,
      "Übergebener Preisberechnungs-Snapshot hat kein gültiges Siegel.",
    );
  }
  const aus = [];
  let summeBig = 0n;
  for (const p of snapshot.positionen) {
    const mengeZahl = Number.isSafeInteger(p.mengeZahl) && p.mengeZahl > 0 ? p.mengeZahl : 1;
    const betragCentBig = zuBigIntCent(p.betragCent, "snapshot.positionen.betragCent");
    const einzelCentBig = zuBigIntCent(p.einzelCent, "snapshot.positionen.einzelCent");
    if (betragCentBig < 0n || einzelCentBig < 0n) {
      throw new AbrechnungPreisFehler(
        RECHNUNG_ERSTELLUNG_FEHLERCODES.EINGABE_UNGUELTIG,
        "Negative Positionsbeträge sind im Preisberechnungs-Snapshot unzulässig.",
      );
    }
    summeBig += betragCentBig;
    const istAnteilig = p.anteilZaehler !== p.anteilNenner;
    const mengeText = istAnteilig
      ? `${p.anteilZaehler}/${p.anteilNenner} Monat`
      : `${mengeZahl}×`;
    aus.push({
      art: p.art,
      ...(p.id !== undefined ? { id: p.id } : {}),
      text: p.text.slice(0, RECHNUNG_GRENZEN.text),
      menge: mengeText.slice(0, RECHNUNG_GRENZEN.kurz),
      mengeZahl,
      einmalig: p.einmalig === true,
      rabattfaehig: p.rabattfaehig === true,
      anteilZaehler: p.anteilZaehler,
      anteilNenner: p.anteilNenner,
      zeitraumVon: p.zeitraumVon,
      zeitraumBis: p.zeitraumBis,
      einzelCent: sichereCentZahl(einzelCentBig, "einzelCent"),
      betragCent: sichereCentZahl(betragCentBig, "betragCent"),
      einzel: sichereCentZahl(einzelCentBig, "einzel") / 100,
      betrag: sichereCentZahl(betragCentBig, "betrag") / 100,
      betragEuroText: bigIntCentZuEuroText(betragCentBig),
      preisversion: p.preisversion,
      herkunft: p.herkunft,
    });
  }
  const rabattAbzugBig = zuBigIntCent(snapshot.rabattAbzugCent, "snapshot.rabattAbzugCent");
  if (rabattAbzugBig < 0n) {
    throw new AbrechnungPreisFehler(
      RECHNUNG_ERSTELLUNG_FEHLERCODES.EINGABE_UNGUELTIG,
      "Negativer Rabattabzug ist im Preisberechnungs-Snapshot unzulässig.",
    );
  }
  if (rabattAbzugBig > 0n) {
    const negativ = -rabattAbzugBig;
    summeBig += negativ;
    aus.push({
      art: "rabatt",
      text: "Rabatte gemäß Rabattaufschlüsselung",
      menge: "1×",
      mengeZahl: 1,
      einmalig: false,
      rabattfaehig: false,
      einzelCent: sichereCentZahl(negativ, "rabattEinzelCent"),
      betragCent: sichereCentZahl(negativ, "rabattBetragCent"),
      einzel: sichereCentZahl(negativ, "rabattEinzel") / 100,
      betrag: sichereCentZahl(negativ, "rabattBetrag") / 100,
      betragEuroText: bigIntCentZuEuroText(negativ),
    });
  }
  if (aus.length === 0 || aus.length > RECHNUNG_GRENZEN.positionen) {
    throw new AbrechnungPreisFehler(
      RECHNUNG_ERSTELLUNG_FEHLERCODES.EINGABE_UNGUELTIG,
      `Positionenanzahl muss zwischen 1 und ${RECHNUNG_GRENZEN.positionen} liegen.`,
    );
  }
  const erwartetNettoBig = zuBigIntCent(snapshot.nettoCent, "snapshot.nettoCent");
  if (summeBig !== erwartetNettoBig) {
    throw new AbrechnungPreisFehler(
      RECHNUNG_ERSTELLUNG_FEHLERCODES.SIEGEL_UNGUELTIG,
      "Summenabweichung im Preisberechnungs-Snapshot.",
    );
  }
  return {
    positionen: aus,
    nettoCentBig: summeBig,
    rabattAbzugCent: sichereCentZahl(rabattAbzugBig, "rabattAbzugCent"),
    rabattHistorie: snapshot.rabattHistorie,
    preisberechnung: snapshot,
  };
}

/**
 * Serverseitiges Abschluss-Tor vor der finalen Rechnungsausstellung:
 * prüft verbindlich Bestätigung, Typabgrenzung, EU-/§-14a-UStG-Pflicht und §-14-UStG-Felder.
 * Verändert keine bestehenden/versiegelten Rechnungen.
 */
export function finaleRechnungsFreigabePruefen(rechnung, opt = {}) {
  const o = istObjekt(opt) ? opt : {};
  const nurBestaetigt = o.nurBestaetigt !== false;
  const steuerkennung = rechnungsSteuerkennungAuswaehlen(rechnung, { ...o, nurBestaetigt });
  if (!steuerkennung.ok) {
    return tiefEinfrieren({
      ok: false,
      code: steuerkennung.code,
      grund: steuerkennung.grund,
      feld: steuerkennung.feld || "betreiber.ustId|steuernummer",
      steuerkennung,
      ustg14: null,
    });
  }
  const ustg14 = ustg14PflichtfelderPruefen(rechnung, { ...o, nurBestaetigt });
  if (!ustg14.ok) {
    return tiefEinfrieren({
      ok: false,
      code: "USTG14_PFLICHTFELDER_FEHLEN",
      grund: `Pflichtangaben fehlen oder sind ungültig: ${ustg14.fehlend.join(", ")}`,
      feld: null,
      steuerkennung,
      ustg14,
    });
  }
  return tiefEinfrieren({
    ok: true,
    code: null,
    grund: null,
    feld: null,
    steuerkennung,
    ustg14,
  });
}

/**
 * Erstellt eine unveränderliche, SHA-256-versiegelte Rechnung mit atomarer
 * Fortlaufnummerierung, harter Nummernkreistrennung und Idempotenzschutz.
 *
 * @param {any} store Speicher mit `get`, `setJSON`, `setJSONWennNeu`
 * @param {{
 *   modus: "entwurf"|"test"|"produktiv",
 *   art: "monatlich"|"einmalig"|"anteilig",
 *   mandantId: string,
 *   vertragId: string,
 *   abrechnungsMonat: string,
 *   schluessel?: string,
 *   ausstellungsDatum: string,
 *   jetztIso?: string,
 *   leistungszeitraumVon?: string,
 *   leistungszeitraumBis?: string,
 *   zahlungszielTage?: number,
 *   ustSatz: 0|7|19,
 *   betreiber?: { firma?: string, anschrift?: string, steuernummer?: string, ustId?: string, iban?: string, bic?: string, bankname?: string, glaeubigerId?: string, kleinunternehmer?: boolean },
 *   mandantName?: string,
 *   mandantAnschrift?: string,
 *   preisBerechnung?: Record<string, any>,
 *   preisEingabe?: Record<string, any>,
 *   positionen?: Array<Record<string, any>>,
 *   steuerHinweis?: string,
 * }} eingabe
 */
export async function rechnungErstellen(store, eingabe) {
  if (!istObjekt(eingabe) || hatProtokey(eingabe)) {
    return fehlerErgebnis(RECHNUNG_ERSTELLUNG_FEHLERCODES.EINGABE_UNGUELTIG, "Ungültige Rechnungseingabe.");
  }

  const modus = eingabe.modus;
  if (!RECHNUNGS_MODI.includes(modus)) {
    return fehlerErgebnis(RECHNUNG_ERSTELLUNG_FEHLERCODES.EINGABE_UNGUELTIG, "modus muss 'entwurf', 'test' oder 'produktiv' sein.");
  }

  // Dynamische Live-Sperre inkl. Nicht-Rückwirkung fail-closed VOR jedem Speicherzugriff prüfen.
  if (modus === "produktiv") {
    const livePruef = pruefeAutoRechnungslaufLive({
      ausstellungsDatum: eingabe.ausstellungsDatum,
      abrechnungsMonat: eingabe.abrechnungsMonat,
    });
    if (!livePruef.aktiv) {
      return fehlerErgebnis(
        RECHNUNG_ERSTELLUNG_FEHLERCODES.LIVE_GESPERRT,
        livePruef.code === "RUECKWIRKUNG_GESPERRT"
          ? livePruef.grund
          : "Produktiver Rechnungslauf (RE-...) ist gesperrt (AUTO_RECHNUNGSLAUF_LIVE_FREIGEGEBEN ist false).",
      );
    }
  }

  if (!speicherGueltig(store)) {
    return fehlerErgebnis(RECHNUNG_ERSTELLUNG_FEHLERCODES.SPEICHER_UNGUELTIG, "Speicher muss get, setJSON und setJSONWennNeu bereitstellen.");
  }

  const art = eingabe.art;
  if (!RECHNUNGS_ARTEN.includes(art)) {
    return fehlerErgebnis(RECHNUNG_ERSTELLUNG_FEHLERCODES.EINGABE_UNGUELTIG, "art muss 'monatlich', 'einmalig' oder 'anteilig' sein.");
  }
  const { mandantId, vertragId, abrechnungsMonat, ausstellungsDatum } = eingabe;
  if (typeof mandantId !== "string" || !ID_RE.test(mandantId)) {
    return fehlerErgebnis(RECHNUNG_ERSTELLUNG_FEHLERCODES.EINGABE_UNGUELTIG, "Ungültige mandantId.");
  }
  if (typeof vertragId !== "string" || !ID_RE.test(vertragId)) {
    return fehlerErgebnis(RECHNUNG_ERSTELLUNG_FEHLERCODES.EINGABE_UNGUELTIG, "Ungültige vertragId.");
  }
  if (!istGueltigerMonat(abrechnungsMonat)) {
    return fehlerErgebnis(RECHNUNG_ERSTELLUNG_FEHLERCODES.EINGABE_UNGUELTIG, "abrechnungsMonat muss im Format JJJJ-MM vorliegen.");
  }
  if (!istGueltigerKalendertag(ausstellungsDatum)) {
    return fehlerErgebnis(RECHNUNG_ERSTELLUNG_FEHLERCODES.EINGABE_UNGUELTIG, "ausstellungsDatum muss im Format JJJJ-MM-TT vorliegen.");
  }

  const schluessel = eingabe.schluessel === undefined ? "standard" : eingabe.schluessel;
  if (typeof schluessel !== "string" || !ID_RE.test(schluessel)) {
    return fehlerErgebnis(RECHNUNG_ERSTELLUNG_FEHLERCODES.EINGABE_UNGUELTIG, "Ungültiger Idempotenz-Schlüssel.");
  }

  const jetztIso = eingabe.jetztIso === undefined ? `${ausstellungsDatum}T00:00:00.000Z` : eingabe.jetztIso;
  if (typeof jetztIso !== "string" || !ISO_ZEIT_RE.test(jetztIso) || !Number.isFinite(Date.parse(jetztIso))) {
    return fehlerErgebnis(RECHNUNG_ERSTELLUNG_FEHLERCODES.EINGABE_UNGUELTIG, "jetztIso muss ein gültiger UTC-ISO-Zeitstempel sein.");
  }

  const grenzen = monatsGrenzen(abrechnungsMonat);
  const leistungszeitraumVon = eingabe.leistungszeitraumVon ?? grenzen.von;
  const leistungszeitraumBis = eingabe.leistungszeitraumBis ?? grenzen.bis;
  if (
    !istGueltigerKalendertag(leistungszeitraumVon)
    || !istGueltigerKalendertag(leistungszeitraumBis)
    || leistungszeitraumVon > leistungszeitraumBis
  ) {
    return fehlerErgebnis(RECHNUNG_ERSTELLUNG_FEHLERCODES.LEISTUNGSZEITRAUM_UNGUELTIG, "Ungültiger Leistungszeitraum (von <= bis erforderlich).");
  }

  let faellig = null;
  if (eingabe.zahlungszielTage !== undefined && eingabe.zahlungszielTage !== null) {
    if (!Number.isSafeInteger(eingabe.zahlungszielTage) || eingabe.zahlungszielTage < 0 || eingabe.zahlungszielTage > 365) {
      return fehlerErgebnis(RECHNUNG_ERSTELLUNG_FEHLERCODES.EINGABE_UNGUELTIG, "zahlungszielTage muss zwischen 0 und 365 liegen.");
    }
    faellig = kalenderTageAddieren(ausstellungsDatum, eingabe.zahlungszielTage);
  }

  let betreiber;
  try {
    betreiber = betreiberNormalisieren(eingabe.betreiber);
  } catch (err) {
    const code = err instanceof AbrechnungPreisFehler
      ? err.code
      : RECHNUNG_ERSTELLUNG_FEHLERCODES.EINGABE_UNGUELTIG;
    return fehlerErgebnis(code, err instanceof Error ? err.message : "Ungültige Betreiberfelder.");
  }
  const ustSatz = eingabe.ustSatz;
  if (!Number.isInteger(ustSatz) || !ZULAESSIGE_UST_SAETZE.includes(ustSatz)) {
    return fehlerErgebnis(RECHNUNG_ERSTELLUNG_FEHLERCODES.UST_SATZ_UNGUELTIG, "Zulässige Umsatzsteuersätze sind ausschließlich 0 %, 7 % oder 19 %.");
  }
  if (betreiber.kleinunternehmer && ustSatz !== 0) {
    return fehlerErgebnis(
      RECHNUNG_ERSTELLUNG_FEHLERCODES.UST_SATZ_UNGUELTIG,
      "Bei Kleinunternehmerregelung (§ 19 UStG) ist nur 0 % Umsatzsteuer zulässig.",
    );
  }

  const quellen = [
    eingabe.preisBerechnung !== undefined,
    eingabe.preisEingabe !== undefined,
    eingabe.positionen !== undefined,
  ].filter(Boolean).length;
  if (quellen !== 1) {
    return fehlerErgebnis(
      RECHNUNG_ERSTELLUNG_FEHLERCODES.EINGABE_UNGUELTIG,
      "Genau eine Quelle ist erforderlich: preisBerechnung, preisEingabe oder positionen.",
    );
  }

  let posErgebnis;
  try {
    if (eingabe.preisBerechnung !== undefined) {
      posErgebnis = positionenAusPreisSnapshot(eingabe.preisBerechnung);
    } else if (eingabe.preisEingabe !== undefined) {
      const snapshot = berechnungErstellen({
        ...eingabe.preisEingabe,
        abrechnungsMonat: eingabe.preisEingabe.abrechnungsMonat ?? abrechnungsMonat,
      });
      posErgebnis = positionenAusPreisSnapshot(snapshot);
    } else {
      posErgebnis = positionenAusBenutzerListe(eingabe.positionen);
    }
  } catch (err) {
    const code = err instanceof AbrechnungPreisFehler
      ? err.code
      : RECHNUNG_ERSTELLUNG_FEHLERCODES.EINGABE_UNGUELTIG;
    return fehlerErgebnis(code, err instanceof Error ? err.message : "Positionsberechnung fehlgeschlagen.");
  }

  let summen;
  try {
    summen = ustBetraegeBerechnen(posErgebnis.nettoCentBig, ustSatz);
  } catch (err) {
    const code = err instanceof AbrechnungPreisFehler
      ? err.code
      : RECHNUNG_ERSTELLUNG_FEHLERCODES.EINGABE_UNGUELTIG;
    return fehlerErgebnis(code, err instanceof Error ? err.message : "Steuerberechnung fehlgeschlagen.");
  }

  const mandantName = saubererText(eingabe.mandantName, 160) ? eingabe.mandantName.trim() : null;
  const mandantAnschrift = saubererText(eingabe.mandantAnschrift, 300) ? eingabe.mandantAnschrift.trim() : null;
  let kaeuferExtras;
  try {
    kaeuferExtras = kaeuferFelderNormalisieren(eingabe);
  } catch (err) {
    const code = err instanceof AbrechnungPreisFehler
      ? err.code
      : RECHNUNG_ERSTELLUNG_FEHLERCODES.EINGABE_UNGUELTIG;
    return fehlerErgebnis(code, err instanceof Error ? err.message : "Ungültige Käufer- oder SEPA-Felder.");
  }
  const zeitraum = `${leistungszeitraumVon} bis ${leistungszeitraumBis}`;

  if (modus === "produktiv") {
    const freigabe = finaleRechnungsFreigabePruefen({
      nummer: `${NUMMERNKREIS_PRAEFIX.produktiv}-${ausstellungsDatum.slice(0, 4)}-000001`,
      art: "rechnung",
      datum: ausstellungsDatum,
      zeitraum,
      monat: abrechnungsMonat,
      mandantId,
      mandant: mandantName || "",
      anschrift: mandantAnschrift || "",
      betreiber,
      ...kaeuferExtras,
      positionen: posErgebnis.positionen,
      steuersatz: ustSatz,
      netto: sichereCentZahl(summen.nettoCentBig, "nettoCent") / 100,
      steuer: sichereCentZahl(summen.steuerCentBig, "steuerCent") / 100,
      brutto: sichereCentZahl(summen.bruttoCentBig, "bruttoCent") / 100,
      bruttoCent: sichereCentZahl(summen.bruttoCentBig, "bruttoCent"),
    }, { istErechnung: eingabe.istErechnung === true, nurBestaetigt: true });
    if (!freigabe.ok) {
      return fehlerErgebnis(freigabe.code || RECHNUNG_ERSTELLUNG_FEHLERCODES.EINGABE_UNGUELTIG, freigabe.grund || "Finale Rechnungsfreigabe abgewiesen.");
    }
  }

  const hinweise = [];
  if (modus === "entwurf") hinweise.push("ENTWURF — keine produktive Rechnung, kein Live-Nummernkreis.");
  if (modus === "test") hinweise.push("TEST — Testrechnung ohne produktive Buchungswirkung.");
  if (betreiber.kleinunternehmer) {
    hinweise.push("Gemäß § 19 UStG wird keine Umsatzsteuer berechnet.");
  } else if (ustSatz === 0) {
    hinweise.push(
      saubererText(eingabe.steuerHinweis, 240)
        ? eingabe.steuerHinweis.trim()
        : "Steuerfreie bzw. nicht steuerbare Leistung (0 % USt, Grund prüfen).",
    );
  }

  const praefix = NUMMERNKREIS_PRAEFIX[modus];
  const jahr = Number(ausstellungsDatum.slice(0, 4));
  const idempotenzSchluessel = {
    modus,
    mandantId,
    vertragId,
    abrechnungsMonat,
    art,
    schluessel,
  };
  const idemHash = idempotenzHashErzeugen(idempotenzSchluessel);
  const eingabeHash = createHash("sha256").update(kanonischesJson({
    idempotenzSchluessel,
    ausstellungsDatum,
    leistungszeitraumVon,
    leistungszeitraumBis,
    zahlungszielTage: eingabe.zahlungszielTage ?? null,
    ustSatz,
    steuerHinweis: saubererText(eingabe.steuerHinweis, 240) ? eingabe.steuerHinweis.trim() : null,
    betreiber,
    mandantName,
    mandantAnschrift,
    ...(Object.keys(kaeuferExtras).length > 0 ? { kaeuferExtras } : {}),
    positionen: posErgebnis.positionen,
    rabattAbzugCent: posErgebnis.rabattAbzugCent,
    nettoCent: sichereCentZahl(summen.nettoCentBig, "nettoCent"),
    steuerCent: sichereCentZahl(summen.steuerCentBig, "steuerCent"),
    bruttoCent: sichereCentZahl(summen.bruttoCentBig, "bruttoCent"),
  }), "utf8").digest("hex");

  return unterRaumsperre(laufRaum(praefix), async () => {
    // 1. Idempotenz vor Zählerinkrement prüfen (verhindert Lücken & Doppelabrechnung).
    const idemKey = idempotenzSpeicherSchluessel(idemHash);
    const vorhandenIdem = await store.get(idemKey, { type: "json" });
    if (istObjekt(vorhandenIdem)) {
      if (vorhandenIdem.eingabeHash !== eingabeHash) {
        return fehlerErgebnis(
          RECHNUNG_ERSTELLUNG_FEHLERCODES.IDEMPOTENZ_KONFLIKT,
          "Für diesen Abrechnungsschlüssel existiert bereits eine Rechnung mit abweichendem Inhalt.",
        );
      }
      const gelesen = await rechnungLesen(store, vorhandenIdem.nummer);
      if (!gelesen.ok) return gelesen;
      const ustgPruefung = ustg14PflichtfelderPruefen(gelesen.rechnung);
      return tiefEinfrieren({
        ok: true,
        idempotent: true,
        rechnung: gelesen.rechnung,
        ustgPruefung,
      });
    }

    // 2. Nächste freie fortlaufende Nummer im isolierten Nummernkreis ermitteln.
    const zKey = zaehlerSchluessel(praefix, jahr);
    const zStand = await store.get(zKey, { type: "json" });
    let lfd = istObjekt(zStand) && Number.isSafeInteger(zStand.lfd) && zStand.lfd >= 0 ? zStand.lfd : 0;

    let nummer = null;
    let rechnung = null;
    for (let versuch = 0; versuch < 1000; versuch += 1) {
      lfd += 1;
      try {
        nummer = rechnungsNummerFormatieren(praefix, jahr, lfd);
      } catch {
        return fehlerErgebnis(RECHNUNG_ERSTELLUNG_FEHLERCODES.NUMMERNKREIS_ERSCHOEPFT, "Nummernkreis-Formatlimit erreicht.");
      }

      const nettoCent = sichereCentZahl(summen.nettoCentBig, "nettoCent");
      const steuerCent = sichereCentZahl(summen.steuerCentBig, "steuerCent");
      const bruttoCent = sichereCentZahl(summen.bruttoCentBig, "bruttoCent");

      const rechnungOhneSiegel = {
        schemaVersion: RECHNUNG_SCHEMA_VERSION,
        modus,
        nummernkreis: praefix,
        nummer,
        lfd,
        jahr,
        art: "rechnung",
        abrechnungsArt: art,
        mandantId,
        vertragId,
        abrechnungsMonat,
        monat: abrechnungsMonat,
        schluessel,
        idempotenzSchluessel,
        idempotenzHash: idemHash,
        datum: ausstellungsDatum,
        ...(faellig ? { faellig } : {}),
        leistungszeitraumVon,
        leistungszeitraumBis,
        zeitraum,
        betreiber,
        ...(mandantName ? { mandant: mandantName } : {}),
        ...(mandantAnschrift ? { anschrift: mandantAnschrift } : {}),
        ...kaeuferExtras,
        positionen: posErgebnis.positionen,
        ...(posErgebnis.preisberechnung ? { preisberechnung: posErgebnis.preisberechnung } : {}),
        rabattAbzugCent: posErgebnis.rabattAbzugCent,
        rabattHistorie: posErgebnis.rabattHistorie,
        steuersatz: ustSatz,
        ustSatz,
        nettoCent,
        steuerCent,
        bruttoCent,
        netto: nettoCent / 100,
        steuer: steuerCent / 100,
        brutto: bruttoCent / 100,
        nettoEuroText: bigIntCentZuEuroText(summen.nettoCentBig),
        steuerEuroText: bigIntCentZuEuroText(summen.steuerCentBig),
        bruttoEuroText: bigIntCentZuEuroText(summen.bruttoCentBig),
        waehrung: "EUR",
        hinweise,
        aufbewahrungJahre: USTG_AUFBEWAHRUNG_JAHRE,
        erstellt: jetztIso,
        unveraenderlich: true,
        siegelAlgorithmus: "SHA-256",
      };

      const siegel = sha256Kanonisch(rechnungOhneSiegel);
      const finalisiert = tiefEinfrieren({
        ...rechnungOhneSiegel,
        siegel,
      });

      // 3. Rechnung atomar Create-Only sichern (verhindert Überschreiben & Duplikate).
      const angelegt = await store.setJSONWennNeu(rechnungSchluessel(nummer), finalisiert);
      if (angelegt) {
        rechnung = finalisiert;
        break;
      }
    }

    if (!rechnung || !nummer) {
      return fehlerErgebnis(
        RECHNUNG_ERSTELLUNG_FEHLERCODES.RECHNUNG_UNVERAENDERLICH,
        "Keine freie Rechnungsnummer im Nummernkreis ermittelbar.",
      );
    }

    // 4. Idempotenz-Marker unveränderlich schreiben & Zählerstand fortschreiben.
    const idemGespeichert = await store.setJSONWennNeu(idemKey, tiefEinfrieren({
      nummer,
      eingabeHash,
      siegel: rechnung.siegel,
      erstellt: jetztIso,
    }));
    if (!idemGespeichert) {
      // `nummer` wurde in Schritt 3 atomar per setJSONWennNeu (O_CREAT|O_EXCL) reserviert und `zKey` ist noch unverändert:
      // Rollback entfernt ausschließlich unseren unveröffentlichten Datensatz (nie eine konkurrierende Rechnung) und
      // verhindert eine GoBD-Nummernkreislücke; bei fehlgeschlagenem Delete bleibt die Nummer belegt (Lückenrisiko -> Warnung).
      if (typeof store.delete === "function") {
        try {
          await store.delete(rechnungSchluessel(nummer));
        } catch (err) {
          const grund = /** @type {any} */ (err)?.code || /** @type {any} */ (err)?.name || "Fehler";
          console.warn(`Rechnungserstellung: Rollback für vorläufig reservierte Nummer ${nummer} fehlgeschlagen (${grund}) — Nummernkreis auf mögliche Lücke prüfen.`);
        }
      } else {
        console.warn(`Rechnungserstellung: store.delete fehlt — vorläufig reservierte Nummer ${nummer} bleibt belegt (mögliche Nummernkreislücke prüfen).`);
      }
      return fehlerErgebnis(
        RECHNUNG_ERSTELLUNG_FEHLERCODES.IDEMPOTENZ_KONFLIKT,
        "Idempotenz-Marker war bereits belegt.",
      );
    }

    await store.setJSON(zKey, {
      praefix,
      jahr,
      lfd,
      zuletztNummer: nummer,
      aktualisiert: jetztIso,
    });

    const ustgPruefung = ustg14PflichtfelderPruefen(rechnung);
    return tiefEinfrieren({
      ok: true,
      idempotent: false,
      rechnung,
      ustgPruefung,
    });
  });
}
