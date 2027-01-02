/* ==========================================================================
   BANK-ABGLEICH & RECONCILIATION ENGINE (W09-CAMT)

   Bankunabhängige Abgleichlogik für ISO 20022 `camt.052`, `camt.053`,
   `camt.054` und `pain.002` — unterstützt automatisierten Abruf und manuellen
   XML-Dateiimport gleichermaßen.

   ZWEI UNVERHANDELBARE INVARIANTEN:
   1. Eine `pain.002`-Einreichung oder technische Annahme (`PDNG`, `ACCP`,
      `ACSP`, `ACSC`, `ACTC`, `ACWC`, `RCVD`, `PART`) darf eine Rechnung
      NIEMALS auf `"bezahlt"` (oder `"teilbezahlt"`, `"unterzahlt"`,
      `"ueberzahlt"`) setzen! Nur tatsächlich gebuchte Bankgutschriften
      (`camt.052`/`camt.053`/`camt.054`, `CRDT`, `status === "BOOK"`) dürfen
      Rechnungen ausgleichen. (`RJCT` erfasst eine Ablehnung, ohne zu bezahlen.)
   2. Eine Sammelgutschrift (`Btch/NbOfTxs > 1` ohne vollständige
      Einzelaufschlüsselung `TxDtls` oder mit abweichender Summe/Anzahl) darf
      NIEMALS pauschal Rechnungen auf `"bezahlt"` setzen! Sie landet zwingend
      in `klaerung_erforderlich` (`wartet_auf_camt054` bzw.
      `sammel_summe_abweichend`), bis passende `camt.054`-Einzeldaten eintreffen
      oder eine autorisierte Person manuell zuordnet.

   Mandantenisolierung: jede Zuordnung, Klärung und Prüfung respektiert
   `mandantId` (keine Cross-Tenant-Verrechnung).
   ========================================================================== */

import { createHash } from "node:crypto";
import { iso20022XmlParsen } from "./iso20022-leser.mjs";
import { csvKontoauszugParsen } from "./csv-kontoauszug-leser.mjs";
import { auditDetailsBereinigen, MANDAT_PRUEFEN_CODES, mandatZielStatusFuerRCode } from "../zahlungsadapter.mjs";
import { autoMahnungLiveFreigegeben } from "../abrechnung/abrechnung-freigaben.mjs";
import {
  rCodeNormalisieren,
  zustandErstellen,
  zahlungVerbuchen,
  ruecklastschriftVerbuchen,
  mahnstoppSetzen,
  mahnstoppAufheben,
  stornoErstellen,
  teilkorrekturErstellen,
  gutschriftErstellen,
  rechnungSaldoBerechnen,
  offenePostenBerechnen,
} from "../abrechnung/korrektur-mahnwesen.mjs";

export { rCodeNormalisieren };
/**
 * C-08: Bewusst getrennte Store-Keys (nicht zusammenlegen — Vertrag per
 * `pruefungen/wr14-abgleich-mahnwesen-e2e.test.js:136-138`):
 * - `BANK_ABGLEICH_SPEICHER_KEY` (`"bank:abgleich:konto"`): Zustand der
 *   Core-Reconciliation-Engine (`rechnungen`, `offeneSammler`,
 *   `aufgeloesteSammler`, `gebuchteReferenzen`, `klaerungsfaelle`,
 *   `importierteMsgIds`, `importierteDateien`).
 * - `BANK_ABGLEICH_SCHLUESSEL` (`"bank:abgleich:zustand"`, in
 *   `server/funktionen/bank-abgleich.mjs`): HTTP-API-Depot (`zahlungslaeufe`,
 *   `einzuege`, `zahlungseingaenge`, `ruecklastschriften`, `ungeklaerte`,
 *   `importHistorie`, `importHashes`, `letzterBankabruf`, `audit`).
 */
export const BANK_ABGLEICH_SPEICHER_KEY = "bank:abgleich:konto";
export const ABRECHNUNG_ZUSTAND_KEY = "abrechnung:buchhaltung:zustand";
export const ABRECHNUNG_ZUSTAND_SPERRE = "@abrechnung-zustand";
const ABRECHNUNG_PFLICHTLISTEN = Object.freeze([
  "rechnungen",
  "korrekturBelege",
  "buchungen",
  "mahnverlauf",
  "ereignisIds",
  "audit",
]);

/**
 * Validiert den Rohinhalt von `ABRECHNUNG_ZUSTAND_KEY` streng fail-closed
 * (Version + Pflichtlisten). Gibt niemals stillschweigend einen leeren
 * Zustand für beschädigte Daten zurück.
 */
export function abrechnungZustandValidieren(roh) {
  if (roh === null || roh === undefined) {
    return { ok: true, vorhanden: false, zustand: zustandErstellen({}) };
  }
  if (!roh || typeof roh !== "object" || Array.isArray(roh)) {
    return { ok: false, code: "STORE_BESCHAEDIGT", fehler: "Buchhaltungszustand ist beschädigt (fail-closed)." };
  }
  if (roh.version !== 1) {
    return { ok: false, code: "STORE_BESCHAEDIGT", fehler: "Buchhaltungszustand hat eine ungültige Version (fail-closed)." };
  }
  for (const feld of ABRECHNUNG_PFLICHTLISTEN) {
    if (!Array.isArray(roh[feld])) {
      return { ok: false, code: "STORE_BESCHAEDIGT", fehler: `Buchhaltungszustand unvollständig (${feld}, fail-closed).` };
    }
  }
  if (roh.historie !== undefined && !Array.isArray(roh.historie)) {
    return { ok: false, code: "STORE_BESCHAEDIGT", fehler: "Buchhaltungszustand unvollständig (historie, fail-closed)." };
  }
  try {
    return { ok: true, vorhanden: true, zustand: zustandErstellen(roh) };
  } catch {
    return { ok: false, code: "STORE_BESCHAEDIGT", fehler: "Buchhaltungszustand ist beschädigt (fail-closed)." };
  }
}
export const ABGLEICH_STATUS = Object.freeze([
  "offen",
  "bezahlt",
  "teilbezahlt",
  "unterzahlt",
  "ueberzahlt",
  "ruecklastschrift",
  "klaerung_erforderlich",
  "storniert",
]);
export const KLAERUNG_GRUENDE = Object.freeze([
  "wartet_auf_camt054",
  "mehrdeutig",
  "kein_treffer",
  "sammel_summe_abweichend",
  "waehrung_konflikt",
  "nicht_gebucht",
  "mandant_konflikt",
  "storno_konflikt",
  "gebuehren_zuordnung_unklar",
  "betrag_ungueltig",
]);
const NICHT_BEZAHLT_END = new Set(["bezahlt", "ueberzahlt", "storniert"]);
const IGNORIERTE_END_TO_END = new Set(["NOTPROVIDED", "N/A", "-"]);
const WAEHRUNG_MUSTER = /^[A-Z]{3}$/;

const kurzHash = (wert) => createHash("sha256").update(String(wert)).digest("hex").slice(0, 16);
const mandantScope = (mandantId) => (mandantId ? String(mandantId).trim() : "__global__");
function mandantIdPruefen(roh) {
  if (roh === undefined || roh === null || roh === "") return null;
  const sauber = String(roh).trim();
  if (!sauber) return null;
  if (sauber.includes("|")) {
    throw new Error("Ungültige mandantId: Trennzeichen '|' ist nicht zulässig.");
  }
  return sauber;
}
const waehrungNorm = (wert) => {
  if (typeof wert !== "string") return null;
  const norm = wert.trim().toUpperCase();
  return WAEHRUNG_MUSTER.test(norm) ? norm : null;
};

function zeitStempel(jetzt) {
  if (typeof jetzt === "function") return zeitStempel(jetzt());
  if (jetzt instanceof Date && Number.isFinite(jetzt.getTime())) return jetzt.toISOString();
  if (typeof jetzt === "string" && jetzt.trim()) {
    const ms = Date.parse(jetzt.trim());
    if (Number.isFinite(ms)) return new Date(ms).toISOString();
  }
  throw new Error("Gültiger Zeitstempel (`jetzt`) erforderlich.");
}

function leererZustand() {
  return {
    version: 1,
    rechnungen: [],
    importierteDateien: {},
    importierteMsgIds: {},
    gebuchteReferenzen: {},
    offeneSammler: {},
    aufgeloesteSammler: {},
    klaerungsfaelle: [],
    offeneLaeufe: {},
    audit: [],
    zaehler: { klaerung: 0, audit: 0, lauf: 0 },
  };
}

function rechnungNormieren(r) {
  if (!r || typeof r !== "object" || !r.id || !r.mandantId) return null;
  const betragCent = Number.isSafeInteger(r.betragCent) && r.betragCent >= 0
    ? r.betragCent
    : null;
  if (betragCent === null) return null;
  const status = ABGLEICH_STATUS.includes(r.status) ? r.status : "offen";
  const bezahltCent = Number.isSafeInteger(r.bezahltCent) && r.bezahltCent >= 0
    ? r.bezahltCent
    : (status === "bezahlt" ? betragCent : 0);
  return {
    id: String(r.id),
    mandantId: String(r.mandantId),
    rechnungsNummer: r.rechnungsNummer ? String(r.rechnungsNummer).trim() : String(r.id),
    endToEndId: r.endToEndId ? String(r.endToEndId).trim() : null,
    mndtId: r.mndtId ? String(r.mndtId).trim() : null,
    betragCent,
    bezahltCent,
    restbetragCent: Math.max(0, betragCent - bezahltCent),
    ueberzahlungCent: Math.max(0, bezahltCent - betragCent),
    status,
    waehrung: r.waehrung ? String(r.waehrung).toUpperCase() : "EUR",
    bankRueckmeldungen: Array.isArray(r.bankRueckmeldungen) ? r.bankRueckmeldungen.map((x) => ({ ...x })) : [],
    ablehnungen: Array.isArray(r.ablehnungen) ? r.ablehnungen.map((x) => ({ ...x })) : [],
    ruecklastschriften: Array.isArray(r.ruecklastschriften) ? r.ruecklastschriften.map((x) => ({ ...x })) : [],
    zahlungen: Array.isArray(r.zahlungen) ? r.zahlungen.map((x) => ({ ...x })) : [],
    ...(Array.isArray(r.bankGebuehren) ? { bankGebuehren: r.bankGebuehren.map((x) => ({ ...x })) } : {}),
  };
}

async function zustandLaden(store) {
  if (!store || typeof store.get !== "function" || typeof store.setJSON !== "function") {
    throw new Error("Persistenter Store (`get`/`setJSON`) fehlt.");
  }
  const roh = await store.get(BANK_ABGLEICH_SPEICHER_KEY);
  if (!roh || typeof roh !== "object") return leererZustand();
  return {
    ...leererZustand(),
    ...structuredClone(roh),
  };
}

async function zustandSpeichern(store, zustand) {
  await store.setJSON(BANK_ABGLEICH_SPEICHER_KEY, structuredClone(zustand));
}

function rechnungenEinmischen(zustand, eingabe) {
  if (!Array.isArray(eingabe)) return;
  const nachId = new Map(zustand.rechnungen.map((r) => [r.id, r]));
  for (const roh of eingabe) {
    const norm = rechnungNormieren(roh);
    if (!norm) continue;
    if (!nachId.has(norm.id)) {
      zustand.rechnungen.push(norm);
      nachId.set(norm.id, norm);
    }
  }
}

function auditAnhaengen(zustand, eintrag) {
  zustand.zaehler.audit += 1;
  zustand.audit.push({
    id: `aud-${zustand.zaehler.audit}`,
    ...eintrag,
  });
}

function klaerungAnlegen(zustand, daten, zeit) {
  zustand.zaehler.klaerung += 1;
  const eintrag = {
    id: `kl-${zustand.zaehler.klaerung}`,
    status: "offen",
    erstelltAm: zeit,
    geloestAm: null,
    geloestVon: null,
    loesungsGrund: null,
    ...daten,
  };
  zustand.klaerungsfaelle.push(eintrag);
  return eintrag;
}

function enthaeltRechnungsNummer(ustrd, nummer) {
  if (!ustrd || !nummer) return false;
  const escaped = nummer.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const muster = new RegExp(`(?<![A-Za-z0-9])${escaped}(?![A-Za-z0-9])`, "i");
  return muster.test(ustrd);
}

function istEchteEndToEnd(wert) {
  if (typeof wert !== "string") return false;
  const s = wert.trim();
  return s.length > 0 && !IGNORIERTE_END_TO_END.has(s.toUpperCase());
}

/**
 * Priorität: (1) exakte EndToEndId → (2) exakte Rechnungsnummer in Ustrd →
 * (3) MndtId (+ eindeutige offene Rechnung mit passendem Restbetrag).
 */
function rechnungSuchen(zustand, tx, { mandantId = null, nurOffene = true } = {}) {
  const alle = zustand.rechnungen;
  const istKandidat = (r) => !nurOffene || r.status !== "storniert";
  const eigene = mandantId ? alle.filter((r) => r.mandantId === mandantId) : alle;
  const fremde = mandantId ? alle.filter((r) => r.mandantId !== mandantId) : [];

  const e2e = istEchteEndToEnd(tx.endToEndId) ? tx.endToEndId.trim() : null;
  if (e2e) {
    const eigenTreffer = eigene.filter((r) => r.endToEndId === e2e && istKandidat(r));
    if (eigenTreffer.length === 1) return { status: "gefunden", rechnung: eigenTreffer[0], weg: "endToEndId" };
    if (eigenTreffer.length > 1) return { status: "mehrdeutig", weg: "endToEndId" };
    if (mandantId && fremde.some((r) => r.endToEndId === e2e)) {
      return { status: "mandant_konflikt", weg: "endToEndId" };
    }
  }

  if (tx.ustrd) {
    const eigenTreffer = eigene.filter((r) => enthaeltRechnungsNummer(tx.ustrd, r.rechnungsNummer) && istKandidat(r));
    if (eigenTreffer.length === 1) return { status: "gefunden", rechnung: eigenTreffer[0], weg: "ustrd" };
    if (eigenTreffer.length > 1) return { status: "mehrdeutig", weg: "ustrd" };
    if (mandantId && fremde.some((r) => enthaeltRechnungsNummer(tx.ustrd, r.rechnungsNummer))) {
      return { status: "mandant_konflikt", weg: "ustrd" };
    }
  }

  if (tx.mndtId) {
    const mndt = tx.mndtId.trim();
    const eigenMndt = eigene.filter((r) => r.mndtId === mndt && istKandidat(r));
    const offenMndt = eigenMndt.filter((r) => !NICHT_BEZAHLT_END.has(r.status));
    if (offenMndt.length === 1) return { status: "gefunden", rechnung: offenMndt[0], weg: "mndtId" };
    if (offenMndt.length > 1 && Number.isInteger(tx.betragCent)) {
      const betragsTreffer = offenMndt.filter((r) => r.restbetragCent === tx.betragCent || r.betragCent === tx.betragCent);
      if (betragsTreffer.length === 1) return { status: "gefunden", rechnung: betragsTreffer[0], weg: "mndtId_betrag" };
      return { status: "mehrdeutig", weg: "mndtId" };
    }
    if (offenMndt.length > 1) return { status: "mehrdeutig", weg: "mndtId" };
    if (!nurOffene && eigenMndt.length === 1) return { status: "gefunden", rechnung: eigenMndt[0], weg: "mndtId" };
    if (mandantId && fremde.some((r) => r.mndtId === mndt)) {
      return { status: "mandant_konflikt", weg: "mndtId" };
    }
  }

  return { status: "kein_treffer", weg: null };
}

function unterzahlungGrenze(betragCent, opt) {
  if (Number.isInteger(opt.unterzahlungMaxCent) && opt.unterzahlungMaxCent >= 0) {
    return opt.unterzahlungMaxCent;
  }
  return Math.min(500, Math.floor(betragCent / 10));
}

function gutschriftAnwenden(zustand, r, { betragCent, waehrung, referenz, buchungsDatum, quelleTyp, msgId, weg, zeit, unterzahlungMaxCent }) {
  if (r.status === "storniert") {
    return { ok: false, grund: "storno_konflikt" };
  }
  const txCcy = waehrungNorm(waehrung);
  const rechnungCcy = waehrungNorm(r.waehrung);
  if (!txCcy || !rechnungCcy || txCcy !== rechnungCcy) {
    return { ok: false, grund: "waehrung_konflikt" };
  }
  const vorStatus = r.status;
  if (!Number.isSafeInteger(betragCent) || betragCent < 0 || !Number.isSafeInteger(r.bezahltCent + betragCent)) {
    return { ok: false, grund: "betrag_ungueltig" };
  }
  const neuBezahlt = r.bezahltCent + betragCent;
  r.bezahltCent = neuBezahlt;
  r.restbetragCent = Math.max(0, r.betragCent - neuBezahlt);
  r.ueberzahlungCent = Math.max(0, neuBezahlt - r.betragCent);

  if (neuBezahlt === r.betragCent) {
    r.status = "bezahlt";
  } else if (neuBezahlt > r.betragCent) {
    r.status = "ueberzahlt";
  } else {
    const fehl = r.betragCent - neuBezahlt;
    const grenze = unterzahlungGrenze(r.betragCent, { unterzahlungMaxCent });
    r.status = fehl <= grenze ? "unterzahlt" : "teilbezahlt";
  }

  r.zahlungen.push({
    referenz,
    betragCent,
    buchungsDatum,
    quelleTyp,
    msgId,
    abgleichWeg: weg,
    erfasstAm: zeit,
  });

  auditAnhaengen(zustand, {
    zeit,
    aktion: "gutschrift_abgeglichen",
    mandantId: r.mandantId,
    rechnungId: r.id,
    referenz,
    quelleTyp,
    msgId,
    abgleichWeg: weg,
    betragCent,
    vorStatus,
    nachStatus: r.status,
  });
  return { ok: true, vorStatus, nachStatus: r.status };
}

function gebuehrenNormalisieren(quelle, fallbackWaehrung = null) {
  const rohGeb = quelle && quelle.gebuehrenCent !== undefined && quelle.gebuehrenCent !== null
    ? quelle.gebuehrenCent
    : (quelle && quelle.gebuehrCent !== undefined && quelle.gebuehrCent !== null ? quelle.gebuehrCent : 0);
  const gebuehrenCent = Number.isSafeInteger(rohGeb) ? rohGeb : 0;
  const gebuehrCent = quelle && Number.isSafeInteger(quelle.gebuehrCent) && quelle.gebuehrCent !== 0
    ? quelle.gebuehrCent
    : (gebuehrenCent !== 0 ? gebuehrenCent : null);
  const gebuehrenWaehrung = waehrungNorm(quelle && quelle.gebuehrenWaehrung)
    || (gebuehrenCent !== 0 ? waehrungNorm(fallbackWaehrung) : null);
  const gebuehrenDetails = Array.isArray(quelle && quelle.gebuehrenDetails)
    ? quelle.gebuehrenDetails.slice(0, 50).filter((d) => d && typeof d === "object").map((d) => auditDetailsBereinigen(d))
    : [];
  return { gebuehrenCent, gebuehrCent, gebuehrenWaehrung, gebuehrenDetails };
}

function hatEigeneGebuehren(eintrag) {
  if (!eintrag || typeof eintrag !== "object") return false;
  const hatBetrag = (eintrag.gebuehrenCent !== undefined && eintrag.gebuehrenCent !== null && eintrag.gebuehrenCent !== 0)
    || (eintrag.gebuehrCent !== undefined && eintrag.gebuehrCent !== null && eintrag.gebuehrCent !== 0);
  return hatBetrag || (Array.isArray(eintrag.gebuehrenDetails) && eintrag.gebuehrenDetails.length > 0);
}

function ruecklastAnwenden(zustand, r, {
  betragCent,
  waehrung,
  referenz,
  buchungsDatum,
  quelleTyp,
  msgId,
  rsnCd,
  addtlInf,
  gebuehrCent = null,
  gebuehrenCent = 0,
  gebuehrenWaehrung = null,
  gebuehrenDetails = [],
  klaerungId = null,
  weg,
  zeit,
}) {
  const txCcy = waehrungNorm(waehrung);
  const rechnungCcy = waehrungNorm(r.waehrung);
  if (!txCcy || !rechnungCcy || txCcy !== rechnungCcy) {
    return { ok: false, grund: "waehrung_konflikt" };
  }
  if (!Number.isSafeInteger(betragCent) || betragCent < 0) {
    return { ok: false, grund: "betrag_ungueltig" };
  }
  const vorStatus = r.status;
  const normCode = rCodeNormalisieren(rsnCd);
  const mandatPruefenEmpfohlen = MANDAT_PRUEFEN_CODES.has(normCode.rCode);
  const gebInfo = gebuehrenNormalisieren({ gebuehrCent, gebuehrenCent, gebuehrenWaehrung, gebuehrenDetails }, txCcy);
  r.bezahltCent = Math.max(0, r.bezahltCent - betragCent);
  r.restbetragCent = Math.max(0, r.betragCent - r.bezahltCent);
  r.ueberzahlungCent = Math.max(0, r.bezahltCent - r.betragCent);
  r.status = "ruecklastschrift";
  r.ruecklastschriften.push({
    referenz,
    rsnCd: normCode.rCode,
    rCode: normCode.rCode,
    rCodeKategorie: normCode.rCodeKategorie,
    rohCode: normCode.rohCode,
    addtlInf: addtlInf || null,
    mandatPruefenEmpfohlen,
    gebuehrCent: gebInfo.gebuehrCent,
    gebuehrenCent: gebInfo.gebuehrenCent,
    gebuehrenWaehrung: gebInfo.gebuehrenWaehrung,
    gebuehrenDetails: gebInfo.gebuehrenDetails,
    betragCent,
    buchungsDatum,
    quelleTyp,
    msgId,
    abgleichWeg: weg,
    erfasstAm: zeit,
    ...(klaerungId ? { klaerungId } : {}),
  });
  auditAnhaengen(zustand, {
    zeit,
    aktion: "ruecklastschrift_gebucht",
    mandantId: r.mandantId,
    rechnungId: r.id,
    referenz,
    quelleTyp,
    msgId,
    rsnCd: normCode.rCode,
    rCode: normCode.rCode,
    rCodeKategorie: normCode.rCodeKategorie,
    rohCode: normCode.rohCode,
    gebuehrenCent: gebInfo.gebuehrenCent,
    betragCent,
    vorStatus,
    nachStatus: r.status,
  });
  return { ok: true, vorStatus, nachStatus: r.status, rCode: normCode.rCode, rohCode: normCode.rohCode, gebuehrenCent: gebInfo.gebuehrenCent };
}

function batchSchluessel(ntry, sha256, idx, scope) {
  let basis;
  if (ntry.acctSvcrRef) basis = `ref:${ntry.acctSvcrRef}`;
  else if (ntry.btchPmtInfId) basis = `pmt:${ntry.btchPmtInfId}`;
  else if (ntry.btchMsgId) basis = `msg:${ntry.btchMsgId}`;
  else basis = `hash:${sha256.slice(0, 16)}:${idx}`;
  return `${scope}|${basis}`;
}

function betragEuroZuCentHalfUp(betragEuro) {
  const n = Number(betragEuro);
  if (!Number.isFinite(n) || n === 0) return null;
  const abs = Number(Math.abs(n).toPrecision(15));
  const cent = (n < 0 ? -1 : 1) * Math.floor(abs * 100 + 0.5 + 1e-12);
  return Number.isSafeInteger(cent) ? cent : null;
}

function einzelTxKeys(ntry, tx, txIdx, sha256, ntryIdx, scope, istEinzelBuchung) {
  const hatBankRef = Boolean(tx.acctSvcrRef || ntry.acctSvcrRef || ntry.ntryRef);
  const basis = tx.acctSvcrRef || ntry.acctSvcrRef || ntry.ntryRef || `${sha256.slice(0, 16)}:${ntryIdx}`;
  const fein = tx.txId || (istEchteEndToEnd(tx.endToEndId) ? tx.endToEndId : `idx${txIdx}`);
  const keys = [`${scope}|${ntry.cdtDbtInd}|${basis}|${fein}|${tx.betragCent}`];
  const stabileRef = tx.acctSvcrRef || ntry.acctSvcrRef || null;
  const ccy = waehrungNorm(tx.waehrung || ntry.waehrung) || "";
  if (istEinzelBuchung && stabileRef) {
    keys.push(`${scope}|single|${ntry.cdtDbtInd}|${stabileRef}|${tx.betragCent}|${ccy}`);
  }
  if (!hatBankRef && istEchteEndToEnd(tx.endToEndId)) {
    const buchungsDatum = typeof ntry.buchungsDatum === "string" ? ntry.buchungsDatum : "";
    keys.push(`${scope}|e2e|${ntry.cdtDbtInd}|${tx.endToEndId}|${tx.betragCent}|${ccy}|${buchungsDatum}`);
  }
  return keys;
}

function arbeitspostenErstellen(parsed) {
  if (parsed.typ === "pain.002") {
    return parsed.statusMeldungen.map((m, idx) => ({ art: "pain002", idx, daten: m }));
  }
  return parsed.eintraege.map((e, idx) => ({ art: "camt", idx, daten: e }));
}

function leereZusammenfassung() {
  return {
    bezahlt: 0,
    teilbezahlt: 0,
    unterzahlt: 0,
    ueberzahlt: 0,
    ruecklastschrift: 0,
    pain002Vermerkt: 0,
    pain002Abgelehnt: 0,
    klaerungen: 0,
    sammlerAufgeloest: 0,
    duplikateUebersprungen: 0,
  };
}

function postenVerarbeiten(zustand, posten, meta) {
  const { typ, msgId, sha256, mandantId, zeit, unterzahlungMaxCent, quelle, zusammenfassung, neueKlaerungen } = meta;
  const scope = mandantScope(mandantId);

  if (posten.art === "pain002") {
    const m = posten.daten;
    const dedupKey = `${scope}|pain002|${msgId || sha256.slice(0, 16)}|${posten.idx}|${m.origEndToEndId || ""}|${m.status || ""}`;
    if (Object.hasOwn(zustand.gebuchteReferenzen, dedupKey)) {
      zusammenfassung.duplikateUebersprungen += 1;
      return;
    }
    const treffer = rechnungSuchen(zustand, {
      endToEndId: m.origEndToEndId,
      ustrd: m.ustrd,
      mndtId: m.mndtId,
      betragCent: m.betragCent,
    }, { mandantId, nurOffene: false });

    /* HARTE INVARIANTE 1: pain.002 darf NIEMALS den Zahlungsstatus einer Rechnung auf bezahlt/teilbezahlt/unterzahlt/ueberzahlt setzen! */
    const istAblehnung = m.status === "RJCT";
    if (treffer.status === "gefunden") {
      const r = treffer.rechnung;
      const vermerk = {
        ebene: m.ebene,
        msgId,
        origMsgId: m.origMsgId,
        origPmtInfId: m.origPmtInfId,
        origEndToEndId: m.origEndToEndId,
        status: m.status,
        rsnCd: m.rsnCd || null,
        addtlInf: m.addtlInf || null,
        erfasstAm: zeit,
        quelle,
      };
      r.bankRueckmeldungen.push(vermerk);
      if (istAblehnung) {
        r.ablehnungen.push(vermerk);
        zusammenfassung.pain002Abgelehnt += 1;
      } else {
        zusammenfassung.pain002Vermerkt += 1;
      }
      auditAnhaengen(zustand, {
        zeit,
        aktion: istAblehnung ? "pain002_abgelehnt" : "pain002_rueckmeldung",
        mandantId: r.mandantId,
        rechnungId: r.id,
        msgId,
        bankStatus: m.status,
        rsnCd: m.rsnCd || null,
        rechnungsStatusUnveraendert: r.status,
      });
    } else if (istAblehnung) {
      zusammenfassung.pain002Abgelehnt += 1;
      auditAnhaengen(zustand, {
        zeit,
        aktion: "pain002_abgelehnt_ohne_zuordnung",
        mandantId: mandantId || null,
        msgId,
        bankStatus: m.status,
        rsnCd: m.rsnCd || null,
      });
    } else {
      zusammenfassung.pain002Vermerkt += 1;
    }
    zustand.gebuchteReferenzen[dedupKey] = zeit;
    return;
  }

  /* CAMT-Eintrag (camt.052 / camt.053 / camt.054) */
  const ntry = posten.daten;
  const ntryWaehrung = waehrungNorm(ntry.waehrung);
  const bKey = batchSchluessel(ntry, sha256, posten.idx, scope);

  if (!ntry.gebucht) {
    /* PDNG / INFO aus camt.052 o. ä.: noch keine endgültige Buchung → niemals ausgleichen. */
    auditAnhaengen(zustand, {
      zeit,
      aktion: "camt_nicht_gebucht_ignoriert",
      mandantId: mandantId || null,
      quelleTyp: typ,
      msgId,
      referenz: ntry.acctSvcrRef || bKey,
      bankStatus: ntry.status,
    });
    return;
  }

  /* HARTE INVARIANTE 2: Sammelgutschrift ohne vollständige TxDtls-Aufschlüsselung → zwingend Klärungsfall! */
  if (ntry.istSammel && (ntry.sammelOhneDetails || ntry.sammelUnvollstaendig || ntry.txDetails.length === 0)) {
    if (Object.hasOwn(zustand.aufgeloesteSammler, bKey)) {
      const aufgeloest = zustand.aufgeloesteSammler[bKey];
      const exakteZusammenfassung = ntry.sammelOhneDetails
        && !ntry.sammelUnvollstaendig
        && !ntry.waehrungsKonflikt
        && aufgeloest.betragCent === ntry.betragCent
        && aufgeloest.waehrung === ntryWaehrung
        && (ntry.btchNbOfTxs === null || aufgeloest.anzahlTx === ntry.btchNbOfTxs);
      if (exakteZusammenfassung) {
        zusammenfassung.duplikateUebersprungen += 1;
        return;
      }
      /* Widersprüchliche oder fehlerhafte Nachlieferung für bereits aufgelösten Sammler → Klärungsfall! */
      const grund = ntry.waehrungsKonflikt || (aufgeloest.waehrung && aufgeloest.waehrung !== ntryWaehrung)
        ? "waehrung_konflikt"
        : "sammel_summe_abweichend";
      const kl = klaerungAnlegen(zustand, {
        grund,
        mandantId: mandantId || null,
        quelleTyp: typ,
        msgId,
        referenz: ntry.acctSvcrRef || bKey,
        batchKey: bKey,
        iban: ntry.iban,
        betragCent: ntry.betragCent,
        waehrung: ntryWaehrung,
        cdtDbtInd: ntry.cdtDbtInd,
        btchNbOfTxs: ntry.btchNbOfTxs,
        buchungsDatum: ntry.buchungsDatum,
        ustrd: ntry.ustrd,
        rsnCd: ntry.rsnCd,
      }, zeit);
      zusammenfassung.klaerungen += 1;
      neueKlaerungen.push(kl.id);
      return;
    }
    if (!Object.hasOwn(zustand.offeneSammler, bKey)) {
      const grund = ntry.waehrungsKonflikt
        ? "waehrung_konflikt"
        : (ntry.sammelUnvollstaendig ? "sammel_summe_abweichend" : "wartet_auf_camt054");
      const kl = klaerungAnlegen(zustand, {
        grund,
        mandantId: mandantId || null,
        quelleTyp: typ,
        msgId,
        referenz: ntry.acctSvcrRef || bKey,
        batchKey: bKey,
        iban: ntry.iban,
        betragCent: ntry.betragCent,
        waehrung: ntryWaehrung,
        cdtDbtInd: ntry.cdtDbtInd,
        btchNbOfTxs: ntry.btchNbOfTxs,
        buchungsDatum: ntry.buchungsDatum,
        ustrd: ntry.ustrd,
        rsnCd: ntry.rsnCd,
      }, zeit);
      zustand.offeneSammler[bKey] = {
        batchKey: bKey,
        klaerungId: kl.id,
        acctSvcrRef: ntry.acctSvcrRef || null,
        btchPmtInfId: ntry.btchPmtInfId || null,
        btchMsgId: ntry.btchMsgId || null,
        iban: ntry.iban,
        betragCent: ntry.betragCent,
        waehrung: ntryWaehrung,
        btchNbOfTxs: ntry.btchNbOfTxs,
        buchungsDatum: ntry.buchungsDatum,
        mandantId: mandantId || null,
        erstelltAm: zeit,
      };
      zusammenfassung.klaerungen += 1;
      neueKlaerungen.push(kl.id);
      auditAnhaengen(zustand, {
        zeit,
        aktion: "sammelgutschrift_zur_klaerung",
        mandantId: mandantId || null,
        klaerungId: kl.id,
        batchKey: bKey,
        grund,
        betragCent: ntry.betragCent,
        btchNbOfTxs: ntry.btchNbOfTxs,
      });
    } else {
      zusammenfassung.duplikateUebersprungen += 1;
    }
    return;
  }

  /* Einzelposten mit widersprüchlicher Währung, Richtung oder TxDtls-Summe → fail-closed Klärung. */
  if (!ntry.istSammel && (ntry.sammelUnvollstaendig || ntry.waehrungsKonflikt || ntry.betragsOderWaehrungsKonflikt || !ntryWaehrung)) {
    const grund = ntry.waehrungsKonflikt || !ntryWaehrung ? "waehrung_konflikt" : "sammel_summe_abweichend";
    const kl = klaerungAnlegen(zustand, {
      grund,
      mandantId: mandantId || null,
      quelleTyp: typ,
      msgId,
      referenz: ntry.acctSvcrRef || bKey,
      batchKey: bKey,
      iban: ntry.iban,
      betragCent: ntry.betragCent,
      waehrung: ntryWaehrung,
      cdtDbtInd: ntry.cdtDbtInd,
      buchungsDatum: ntry.buchungsDatum,
      ustrd: ntry.ustrd,
      rsnCd: ntry.rsnCd,
    }, zeit);
    zusammenfassung.klaerungen += 1;
    neueKlaerungen.push(kl.id);
    return;
  }

  /* Einzelposten oder vollständig aufgeschlüsselter Sammler (z. B. camt.054 mit TxDtls) */
  const ntryGeb = gebuehrenNormalisieren(ntry, ntryWaehrung);
  const ntryHatGeb = hatEigeneGebuehren(ntryGeb);
  const txListe = ntry.txDetails.length > 0
    ? ntry.txDetails.map((tx) => {
      const nutzeNtryGeb = ntry.txDetails.length === 1 && !hatEigeneGebuehren(tx);
      const txGeb = gebuehrenNormalisieren(
        nutzeNtryGeb
          ? ntryGeb
          : {
            gebuehrenCent: tx.gebuehrenCent,
            gebuehrCent: tx.gebuehrCent,
            gebuehrenWaehrung: tx.gebuehrenWaehrung,
            gebuehrenDetails: tx.gebuehrenDetails,
          },
        waehrungNorm(tx.waehrung || ntryWaehrung),
      );
      return {
        ...tx,
        betragCent: Number.isInteger(tx.betragCent) ? tx.betragCent : ntry.betragCent,
        waehrung: waehrungNorm(tx.waehrung || ntryWaehrung),
        cdtDbtInd: tx.cdtDbtInd || ntry.cdtDbtInd,
        rsnCd: tx.rsnCd || ntry.rsnCd,
        addtlInf: tx.addtlInf || ntry.addtlInf,
        ustrd: tx.ustrd || ntry.ustrd,
        gebuehrenCent: txGeb.gebuehrenCent,
        gebuehrCent: txGeb.gebuehrCent,
        gebuehrenWaehrung: txGeb.gebuehrenWaehrung,
        gebuehrenDetails: txGeb.gebuehrenDetails,
      };
    })
    : [{
      acctSvcrRef: ntry.acctSvcrRef,
      endToEndId: ntry.endToEndId,
      mndtId: ntry.mndtId,
      betragCent: ntry.betragCent,
      waehrung: ntryWaehrung,
      cdtDbtInd: ntry.cdtDbtInd,
      ustrd: ntry.ustrd,
      rsnCd: ntry.rsnCd,
      addtlInf: ntry.addtlInf,
      gebuehrenCent: ntryGeb.gebuehrenCent,
      gebuehrCent: ntryGeb.gebuehrCent,
      gebuehrenWaehrung: ntryGeb.gebuehrenWaehrung,
      gebuehrenDetails: ntryGeb.gebuehrenDetails,
      txId: null,
    }];
  const istEinzelBuchung = !ntry.istSammel && txListe.length === 1;
  const ntryGebUnverteilt = ntry.txDetails.length > 1
    && ntryHatGeb
    && !ntry.txDetails.every(hatEigeneGebuehren);

  let offenerSammler = Object.hasOwn(zustand.offeneSammler, bKey) ? zustand.offeneSammler[bKey] : null;
  if (offenerSammler && (offenerSammler.mandantId || null) !== (mandantId || null)) {
    offenerSammler = null;
  }
  if (!offenerSammler && ntry.istSammel && ntry.txDetails.length > 0 && !ntry.sammelUnvollstaendig) {
    const kandidaten = Object.values(zustand.offeneSammler).filter((s) => (
      (s.mandantId || null) === (mandantId || null)
      && s.betragCent === ntry.betragCent
      && (!s.waehrung || s.waehrung === ntryWaehrung)
      && (!s.iban || !ntry.iban || s.iban === ntry.iban)
      && (
        (ntry.btchPmtInfId && s.btchPmtInfId === ntry.btchPmtInfId)
        || (ntry.btchMsgId && s.btchMsgId === ntry.btchMsgId)
      )
    ));
    if (kandidaten.length === 1) offenerSammler = kandidaten[0];
  }
  let alleVerarbeitet = true;

  for (let txIdx = 0; txIdx < txListe.length; txIdx += 1) {
    const tx = txListe[txIdx];
    const txKeys = einzelTxKeys(ntry, tx, txIdx, sha256, posten.idx, scope, istEinzelBuchung);
    const txKey = txKeys[0];
    if (txKeys.some((k) => Object.hasOwn(zustand.gebuchteReferenzen, k))) {
      zusammenfassung.duplikateUebersprungen += 1;
      continue;
    }

    const istRuecklast = ntry.istRuecklast
      || (tx.cdtDbtInd === "DBIT" && (Boolean(tx.rsnCd) || Boolean(tx.hatRtrInf)));
    if (istRuecklast) {
      const normCode = rCodeNormalisieren(tx.rsnCd);
      const treffer = rechnungSuchen(zustand, tx, { mandantId, nurOffene: false });
      if (treffer.status === "gefunden") {
        const erg = ruecklastAnwenden(zustand, treffer.rechnung, {
          betragCent: tx.betragCent,
          waehrung: tx.waehrung || ntryWaehrung,
          referenz: tx.acctSvcrRef || txKey,
          buchungsDatum: ntry.buchungsDatum,
          quelleTyp: typ,
          msgId,
          rsnCd: tx.rsnCd,
          addtlInf: tx.addtlInf,
          gebuehrCent: tx.gebuehrCent,
          gebuehrenCent: tx.gebuehrenCent,
          gebuehrenWaehrung: tx.gebuehrenWaehrung,
          gebuehrenDetails: tx.gebuehrenDetails,
          weg: treffer.weg,
          zeit,
        });
        if (!erg.ok) {
          const kl = klaerungAnlegen(zustand, {
            grund: erg.grund,
            mandantId: mandantId || null,
            quelleTyp: typ,
            msgId,
            referenz: tx.acctSvcrRef || txKey,
            betragCent: tx.betragCent,
            waehrung: tx.waehrung || ntryWaehrung,
            cdtDbtInd: "DBIT",
            rsnCd: normCode.rCode,
            rCode: normCode.rCode,
            rCodeKategorie: normCode.rCodeKategorie,
            rohCode: normCode.rohCode,
            addtlInf: tx.addtlInf || null,
            gebuehrenCent: tx.gebuehrenCent || 0,
            gebuehrenWaehrung: tx.gebuehrenWaehrung || null,
            gebuehrenDetails: Array.isArray(tx.gebuehrenDetails) ? tx.gebuehrenDetails : [],
            rechnungId: treffer.rechnung.id,
            buchungsDatum: ntry.buchungsDatum,
            ustrd: tx.ustrd,
          }, zeit);
          zusammenfassung.klaerungen += 1;
          neueKlaerungen.push(kl.id);
          alleVerarbeitet = false;
        } else {
          zusammenfassung.ruecklastschrift += 1;
        }
      } else {
        const kl = klaerungAnlegen(zustand, {
          grund: treffer.status,
          mandantId: mandantId || null,
          quelleTyp: typ,
          msgId,
          referenz: tx.acctSvcrRef || txKey,
          betragCent: tx.betragCent,
          waehrung: tx.waehrung || ntryWaehrung,
          cdtDbtInd: "DBIT",
          rsnCd: normCode.rCode,
          rCode: normCode.rCode,
          rCodeKategorie: normCode.rCodeKategorie,
          rohCode: normCode.rohCode,
          addtlInf: tx.addtlInf || null,
          gebuehrenCent: tx.gebuehrenCent || 0,
          gebuehrenWaehrung: tx.gebuehrenWaehrung || null,
          gebuehrenDetails: Array.isArray(tx.gebuehrenDetails) ? tx.gebuehrenDetails : [],
          endToEndId: tx.endToEndId,
          mndtId: tx.mndtId,
          ustrd: tx.ustrd,
          buchungsDatum: ntry.buchungsDatum,
        }, zeit);
        zusammenfassung.klaerungen += 1;
        neueKlaerungen.push(kl.id);
        alleVerarbeitet = false;
      }
      for (const k of txKeys) zustand.gebuchteReferenzen[k] = zeit;
      continue;
    }

    if (tx.cdtDbtInd === "CRDT") {
      const treffer = rechnungSuchen(zustand, tx, { mandantId, nurOffene: true });
      if (treffer.status === "gefunden") {
        const erg = gutschriftAnwenden(zustand, treffer.rechnung, {
          betragCent: tx.betragCent,
          waehrung: tx.waehrung || ntryWaehrung,
          referenz: tx.acctSvcrRef || txKey,
          buchungsDatum: ntry.buchungsDatum,
          quelleTyp: typ,
          msgId,
          weg: treffer.weg,
          zeit,
          unterzahlungMaxCent,
        });
        if (!erg.ok) {
          const kl = klaerungAnlegen(zustand, {
            grund: erg.grund,
            mandantId: mandantId || null,
            quelleTyp: typ,
            msgId,
            referenz: tx.acctSvcrRef || txKey,
            betragCent: tx.betragCent,
            waehrung: tx.waehrung || ntryWaehrung,
            cdtDbtInd: "CRDT",
            rechnungId: treffer.rechnung.id,
            buchungsDatum: ntry.buchungsDatum,
            ustrd: tx.ustrd,
          }, zeit);
          zusammenfassung.klaerungen += 1;
          neueKlaerungen.push(kl.id);
          alleVerarbeitet = false;
        } else {
          zusammenfassung[erg.nachStatus] += 1;
        }
      } else {
        const kl = klaerungAnlegen(zustand, {
          grund: treffer.status,
          mandantId: mandantId || null,
          quelleTyp: typ,
          msgId,
          referenz: tx.acctSvcrRef || txKey,
          betragCent: tx.betragCent,
          waehrung: tx.waehrung || ntryWaehrung,
          cdtDbtInd: "CRDT",
          endToEndId: tx.endToEndId,
          mndtId: tx.mndtId,
          ustrd: tx.ustrd,
          buchungsDatum: ntry.buchungsDatum,
        }, zeit);
        zusammenfassung.klaerungen += 1;
        neueKlaerungen.push(kl.id);
      }
      for (const k of txKeys) zustand.gebuchteReferenzen[k] = zeit;
    } else {
      for (const k of txKeys) zustand.gebuchteReferenzen[k] = zeit;
    }
  }

  /* <Ntry>/<Chrgs> bei mehreren TxDtls ohne Einzelgebühren niemals multiplizieren oder verwerfen. */
  if (ntryGebUnverteilt) {
    const chrgsKey = `${scope}|${sha256}|${posten.idx}|chrgs`;
    if (!Object.hasOwn(zustand.gebuchteReferenzen, chrgsKey)) {
      const kl = klaerungAnlegen(zustand, {
        grund: "gebuehren_zuordnung_unklar",
        mandantId: mandantId || null,
        quelleTyp: typ,
        msgId,
        referenz: ntry.acctSvcrRef || bKey,
        batchKey: bKey,
        betragCent: ntryGeb.gebuehrenCent,
        gesamtBuchungBetragCent: ntry.betragCent,
        waehrung: ntryGeb.gebuehrenWaehrung || ntryWaehrung,
        cdtDbtInd: ntry.cdtDbtInd,
        gebuehrenCent: ntryGeb.gebuehrenCent,
        gebuehrenWaehrung: ntryGeb.gebuehrenWaehrung,
        gebuehrenDetails: ntryGeb.gebuehrenDetails,
        buchungsDatum: ntry.buchungsDatum,
        ustrd: ntry.ustrd,
        hinweis: "Gebühr auf Buchungsebene konnte nicht eindeutig auf mehrere Einzeltransaktionen verteilt werden.",
      }, zeit);
      zusammenfassung.klaerungen += 1;
      neueKlaerungen.push(kl.id);
      zustand.gebuchteReferenzen[chrgsKey] = zeit;
    }
  }

  /* Zugehörigen wartenden Sammler auflösen, sobald die vollständige camt.054-Aufschlüsselung eingetroffen ist. */
  if (ntry.istSammel && ntry.txDetails.length > 0 && !ntry.sammelUnvollstaendig) {
    zustand.aufgeloesteSammler[bKey] = {
      aufgeloestAm: zeit,
      quelleTyp: typ,
      msgId,
      mandantId: mandantId || null,
      betragCent: ntry.betragCent,
      waehrung: ntryWaehrung,
      anzahlTx: txListe.length,
    };
    if (offenerSammler) {
      zustand.aufgeloesteSammler[offenerSammler.batchKey] = zustand.aufgeloesteSammler[bKey];
      const kl = zustand.klaerungsfaelle.find((k) => k.id === offenerSammler.klaerungId);
      if (kl && kl.status === "offen") {
        kl.status = "geloest";
        kl.geloestAm = zeit;
        kl.geloestVon = "system:camt054";
        kl.loesungsGrund = `Aufgelöst durch ${typ} (${txListe.length} Einzelposten).`;
      }
      delete zustand.offeneSammler[offenerSammler.batchKey];
      zusammenfassung.sammlerAufgeloest += 1;
      auditAnhaengen(zustand, {
        zeit,
        aktion: "sammler_durch_camt054_aufgeloest",
        mandantId: offenerSammler.mandantId || mandantId || null,
        batchKey: offenerSammler.batchKey,
        klaerungId: offenerSammler.klaerungId,
        anzahlTx: txListe.length,
        alleVerarbeitet,
      });
    }
  }
}

async function laufAusfuehren(store, zustand, {
  laufId,
  parsed,
  arbeitsposten,
  startCursor,
  mandantId,
  quelle,
  zeit,
  unterbrechenNach,
  unterzahlungMaxCent,
  basisZusammenfassung,
  basisKlaerungen,
}) {
  const zusammenfassung = { ...(basisZusammenfassung || leereZusammenfassung()) };
  const neueKlaerungen = [...(basisKlaerungen || [])];
  const limit = Number.isInteger(unterbrechenNach) && unterbrechenNach >= 0
    ? Math.min(arbeitsposten.length, startCursor + unterbrechenNach)
    : arbeitsposten.length;

  let cursor = startCursor;
  while (cursor < limit) {
    postenVerarbeiten(zustand, arbeitsposten[cursor], {
      typ: parsed.typ,
      msgId: parsed.msgId,
      sha256: parsed.sha256,
      mandantId,
      zeit,
      unterzahlungMaxCent,
      quelle,
      zusammenfassung,
      neueKlaerungen,
    });
    cursor += 1;
  }

  if (cursor < arbeitsposten.length) {
    zustand.offeneLaeufe[laufId] = {
      laufId,
      status: "unterbrochen",
      typ: parsed.typ,
      msgId: parsed.msgId,
      sha256: parsed.sha256,
      mandantId: mandantId || null,
      quelle,
      cursor,
      gesamt: arbeitsposten.length,
      zusammenfassung,
      neueKlaerungen,
      aktualisiertAm: zeit,
    };
    await zustandSpeichern(store, zustand);
    return {
      ok: true,
      status: "unterbrochen",
      laufId,
      typ: parsed.typ,
      msgId: parsed.msgId,
      sha256: parsed.sha256,
      cursor,
      gesamt: arbeitsposten.length,
      zusammenfassung,
      neueKlaerungen,
    };
  }

  const scope = mandantScope(mandantId);
  const dateiKey = `${scope}|${parsed.sha256}`;
  zustand.importierteDateien[dateiKey] = {
    sha256: parsed.sha256,
    typ: parsed.typ,
    msgId: parsed.msgId,
    quelle,
    mandantId: mandantId || null,
    importiertAm: zeit,
    anzahlPosten: arbeitsposten.length,
  };
  if (parsed.msgId) {
    zustand.importierteMsgIds[`${scope}|${parsed.typ}|${parsed.msgId}`] = parsed.sha256;
  }
  delete zustand.offeneLaeufe[laufId];
  await zustandSpeichern(store, zustand);
  return {
    ok: true,
    status: "abgeschlossen",
    laufId,
    typ: parsed.typ,
    msgId: parsed.msgId,
    sha256: parsed.sha256,
    cursor,
    gesamt: arbeitsposten.length,
    zusammenfassung,
    neueKlaerungen,
  };
}

function csvParserLaden(injiziert) {
  if (typeof injiziert === "function") return injiziert;
  return csvKontoauszugParsen;
}

function csvZuParsedNormalisieren(csvErg) {
  if (!csvErg || typeof csvErg !== "object" || csvErg.ok !== true || !Array.isArray(csvErg.eintraege)) {
    throw new Error((csvErg && csvErg.code) || "CSV_UNGUELTIG");
  }
  const sha256 = typeof csvErg.sha256 === "string" && csvErg.sha256.trim()
    ? csvErg.sha256.trim()
    : createHash("sha256").update(JSON.stringify(csvErg.eintraege)).digest("hex");
  const eintraege = csvErg.eintraege.map((e, idx) => {
    if (!e || typeof e !== "object") {
      throw new Error("CSV_EINTRAG_UNGUELTIG");
    }
    const ccy = waehrungNorm(e.waehrung);
    if (!ccy) {
      throw new Error("CSV_WAEHRUNG_UNGUELTIG");
    }
    const sollHabenRoh = typeof e.sollHaben === "string" ? e.sollHaben.trim().toUpperCase() : "";
    if (sollHabenRoh !== "DBIT" && sollHabenRoh !== "CRDT") {
      throw new Error("CSV_SOLL_HABEN_UNGUELTIG");
    }
    const cdtDbtInd = sollHabenRoh;
    if (!Number.isSafeInteger(e.betragCent) || e.betragCent < 0) {
      throw new Error("CSV_BETRAG_UNGUELTIG");
    }
    const betragCent = e.betragCent;
    const gebInfo = gebuehrenNormalisieren(e, ccy);
    const istRuecklast = e.istRuecklastschrift === true || (cdtDbtInd === "DBIT" && Boolean(e.rsnCd));
    return {
      acctSvcrRef: e.id ? String(e.id) : `csv-${e.rohZeileNr || idx + 1}`,
      ntryRef: e.id ? String(e.id) : `csv-${e.rohZeileNr || idx + 1}`,
      endToEndId: e.endToEndId ? String(e.endToEndId) : null,
      mndtId: e.mandatId ? String(e.mandatId) : null,
      iban: null,
      betragCent,
      waehrung: ccy,
      cdtDbtInd,
      status: "BOOK",
      gebucht: true,
      buchungsDatum: e.buchungstag || e.wertstellung || null,
      valutaDatum: e.wertstellung || e.buchungstag || null,
      ustrd: typeof e.verwendungszweck === "string" ? e.verwendungszweck : null,
      istSammel: false,
      sammelOhneDetails: false,
      sammelUnvollstaendig: false,
      waehrungsKonflikt: false,
      betragsOderWaehrungsKonflikt: false,
      istRuecklast,
      rsnCd: e.rsnCd || null,
      addtlInf: e.addtlInf || null,
      gebuehrenCent: gebInfo.gebuehrenCent,
      gebuehrCent: gebInfo.gebuehrCent,
      gebuehrenWaehrung: gebInfo.gebuehrenWaehrung,
      gebuehrenDetails: gebInfo.gebuehrenDetails,
      txDetails: [],
    };
  });
  return {
    typ: "csv",
    msgId: `csv:${sha256.slice(0, 16)}`,
    sha256,
    eintraege,
    statusMeldungen: [],
  };
}

/**
 * Verarbeitet eine ISO-20022-XML-Nachricht oder (mit `format: "csv"` +
 * `csvParser`) einen CSV-Kontoauszug.
 */
export async function bankImportVerarbeiten(o) {
  if (!o || typeof o !== "object") throw new Error("Import-Optionen fehlen.");
  const zeit = zeitStempel(o.jetzt);
  const quelle = o.quelle === "auto_abruf" ? "auto_abruf" : "datei_import";
  const mandantId = mandantIdPruefen(o.mandantId);
  const parsed = o.format === "csv" || (o.csv !== undefined && o.xml === undefined)
    ? csvZuParsedNormalisieren(await (await csvParserLaden(o.csvParser))(o.csv, o.csvOptionen || {}))
    : iso20022XmlParsen(o.xml);
  const zustand = await zustandLaden(o.store);
  rechnungenEinmischen(zustand, o.rechnungen);

  const scope = mandantScope(mandantId);
  const dateiKey = `${scope}|${parsed.sha256}`;
  const msgKey = parsed.msgId ? `${scope}|${parsed.typ}|${parsed.msgId}` : null;
  if (Object.hasOwn(zustand.importierteDateien, dateiKey)
    || (msgKey && Object.hasOwn(zustand.importierteMsgIds, msgKey))) {
    auditAnhaengen(zustand, {
      zeit,
      aktion: "duplikat_import_abgewiesen",
      mandantId,
      quelleTyp: parsed.typ,
      msgId: parsed.msgId,
      sha256: parsed.sha256,
    });
    await zustandSpeichern(o.store, zustand);
    return {
      ok: true,
      status: "duplikat",
      typ: parsed.typ,
      msgId: parsed.msgId,
      sha256: parsed.sha256,
      zusammenfassung: { ...leereZusammenfassung(), duplikateUebersprungen: 1 },
      neueKlaerungen: [],
    };
  }

  const arbeitsposten = arbeitspostenErstellen(parsed);
  zustand.zaehler.lauf += 1;
  const laufId = o.laufId ? String(o.laufId) : `lauf-${zustand.zaehler.lauf}-${kurzHash(parsed.sha256)}`;

  return laufAusfuehren(o.store, zustand, {
    laufId,
    parsed,
    arbeitsposten,
    startCursor: 0,
    mandantId,
    quelle,
    zeit,
    unterbrechenNach: o.unterbrechenNach,
    unterzahlungMaxCent: o.unterzahlungMaxCent,
    basisZusammenfassung: undefined,
    basisKlaerungen: undefined,
  });
}

/**
 * Setzt einen unterbrochenen Import-Lauf idempotent ab dem gespeicherten Checkpoint fort.
 * Erzwingt identischen SHA-256 des Roh-XML (fail-closed bei manipulierte/abweichender Datei).
 */
export async function abgleichWiederaufnehmen(o) {
  if (!o || typeof o !== "object" || !o.laufId) throw new Error("laufId fehlt.");
  const zeit = zeitStempel(o.jetzt);
  const zustand = await zustandLaden(o.store);
  const lauf = zustand.offeneLaeufe[String(o.laufId)];
  if (!lauf || lauf.status !== "unterbrochen") {
    return { ok: false, fehler: "LAUF_NICHT_GEFUNDEN" };
  }
  const mandantId = mandantIdPruefen(o.mandantId);
  if (lauf.mandantId && mandantId !== lauf.mandantId) {
    return { ok: false, fehler: "MANDANT_KONFLIKT" };
  }
  if (!lauf.mandantId && mandantId) {
    return { ok: false, fehler: "MANDANT_KONFLIKT" };
  }
  const parsed = iso20022XmlParsen(o.xml);
  if (parsed.sha256 !== lauf.sha256) {
    return { ok: false, fehler: "HASH_ABWEICHUNG" };
  }
  rechnungenEinmischen(zustand, o.rechnungen);
  const arbeitsposten = arbeitspostenErstellen(parsed);

  return laufAusfuehren(o.store, zustand, {
    laufId: lauf.laufId,
    parsed,
    arbeitsposten,
    startCursor: lauf.cursor,
    mandantId: lauf.mandantId,
    quelle: lauf.quelle,
    zeit,
    unterbrechenNach: o.unterbrechenNach,
    unterzahlungMaxCent: o.unterzahlungMaxCent,
    basisZusammenfassung: lauf.zusammenfassung,
    basisKlaerungen: lauf.neueKlaerungen,
  });
}

/**
 * Manuelle Zuordnung eines offenen Klärungsfalls (einzeln oder aufgeteilt für Sammler)
 * mit unveränderlichem Audit-Eintrag (Urheber, Zeitstempel, Begründung).
 */
export async function manuellZuordnen(o) {
  if (!o || typeof o !== "object") throw new Error("Optionen fehlen.");
  const zeit = zeitStempel(o.jetzt);
  const urheber = typeof o.urheber === "string" ? o.urheber.trim() : "";
  const grund = typeof o.grund === "string" ? o.grund.trim() : "";
  if (!urheber || grund.length < 3) return { ok: false, fehler: "AUDIT_PFLICHTFELDER_FEHLEN" };

  const zustand = await zustandLaden(o.store);
  const kl = zustand.klaerungsfaelle.find((k) => k.id === o.klaerungId);
  if (!kl || kl.status !== "offen") return { ok: false, fehler: "KLAERUNG_NICHT_OFFEN" };

  const mandantId = o.mandantId ? String(o.mandantId).trim() : null;
  if (kl.mandantId && (!mandantId || kl.mandantId !== mandantId)) {
    return { ok: false, fehler: "MANDANT_KONFLIKT" };
  }

  const ziele = Array.isArray(o.zuordnungen) && o.zuordnungen.length > 0
    ? o.zuordnungen
    : (o.rechnungId ? [{ rechnungId: o.rechnungId, betragCent: kl.betragCent }] : []);
  if (!ziele.length) return { ok: false, fehler: "ZIEL_FEHLT" };

  const klWaehrung = waehrungNorm(kl.waehrung);
  let summe = 0n;
  const aufgeloest = [];
  for (const z of ziele) {
    if (!z || !z.rechnungId || !Number.isSafeInteger(z.betragCent) || z.betragCent <= 0) {
      return { ok: false, fehler: "ZUORDNUNG_UNGUELTIG" };
    }
    const r = zustand.rechnungen.find((x) => x.id === String(z.rechnungId));
    if (!r) return { ok: false, fehler: "RECHNUNG_NICHT_GEFUNDEN" };
    if (mandantId && r.mandantId !== mandantId) return { ok: false, fehler: "MANDANT_KONFLIKT" };
    if (kl.mandantId && r.mandantId !== kl.mandantId) return { ok: false, fehler: "MANDANT_KONFLIKT" };
    if (r.status === "storniert") return { ok: false, fehler: "STORNO_KONFLIKT" };
    const rechnungWaehrung = waehrungNorm(r.waehrung);
    if (!klWaehrung || !rechnungWaehrung || klWaehrung !== rechnungWaehrung) {
      return { ok: false, fehler: "WAEHRUNG_KONFLIKT" };
    }
    summe += BigInt(z.betragCent);
    aufgeloest.push({ rechnung: r, betragCent: z.betragCent });
  }
  if (Number.isSafeInteger(kl.betragCent) && summe !== BigInt(kl.betragCent)) {
    return { ok: false, fehler: "SUMMEN_ABWEICHUNG" };
  }

  const istGebuehrenKlaerung = kl.grund === "gebuehren_zuordnung_unklar";
  const klGebInfoAll = istGebuehrenKlaerung ? gebuehrenNormalisieren(kl, klWaehrung) : null;
  const gebWaehrung = istGebuehrenKlaerung
    ? (waehrungNorm(klGebInfoAll.gebuehrenWaehrung) || klWaehrung)
    : null;
  if (istGebuehrenKlaerung && (!gebWaehrung || gebWaehrung !== klWaehrung)) {
    return { ok: false, fehler: "WAEHRUNG_KONFLIKT" };
  }

  const findeZielRuecklast = (rechnung) => {
    const liste = Array.isArray(rechnung.ruecklastschriften) ? rechnung.ruecklastschriften : [];
    for (let i = liste.length - 1; i >= 0; i -= 1) {
      if (kl.ursprungsKlaerungId && liste[i].klaerungId === kl.ursprungsKlaerungId) return liste[i];
    }
    if (kl.referenz) {
      for (let i = liste.length - 1; i >= 0; i -= 1) {
        if (liste[i].referenz === kl.referenz && (!kl.msgId || liste[i].msgId === kl.msgId)) return liste[i];
      }
    }
    if (kl.msgId) {
      for (let i = liste.length - 1; i >= 0; i -= 1) {
        if (liste[i].msgId === kl.msgId) return liste[i];
      }
    }
    return null;
  };

  for (const item of aufgeloest) {
    if (istGebuehrenKlaerung) {
      const istEinzelZuordnung = aufgeloest.length === 1;
      const zielRl = findeZielRuecklast(item.rechnung);
      if (zielRl) {
        const altGeb = Number.isSafeInteger(zielRl.gebuehrenCent) ? zielRl.gebuehrenCent : 0;
        const altWaehrung = waehrungNorm(zielRl.gebuehrenWaehrung);
        if (altGeb !== 0 && altWaehrung && altWaehrung !== gebWaehrung) {
          return { ok: false, fehler: "WAEHRUNG_KONFLIKT" };
        }
        const neuGeb = altGeb + item.betragCent;
        if (!Number.isSafeInteger(neuGeb)) {
          return { ok: false, fehler: "BETRAG_UNGUELTIG" };
        }
        zielRl.gebuehrenCent = neuGeb;
        zielRl.gebuehrCent = neuGeb;
        zielRl.gebuehrenWaehrung = gebWaehrung;
        if (istEinzelZuordnung && klGebInfoAll.gebuehrenDetails.length > 0
          && (!Array.isArray(zielRl.gebuehrenDetails) || zielRl.gebuehrenDetails.length === 0)) {
          zielRl.gebuehrenDetails = klGebInfoAll.gebuehrenDetails;
        }
      } else {
        if (!Array.isArray(item.rechnung.bankGebuehren)) item.rechnung.bankGebuehren = [];
        item.rechnung.bankGebuehren.push({
          referenz: kl.referenz || kl.id,
          klaerungId: kl.id,
          ursprungsKlaerungId: kl.ursprungsKlaerungId || null,
          betragCent: item.betragCent,
          gebuehrCent: item.betragCent,
          gebuehrenCent: item.betragCent,
          waehrung: gebWaehrung,
          gebuehrenWaehrung: gebWaehrung,
          gebuehrenDetails: istEinzelZuordnung ? klGebInfoAll.gebuehrenDetails : [],
          buchungsDatum: kl.buchungsDatum || null,
          quelleTyp: kl.quelleTyp || null,
          msgId: kl.msgId || null,
          abgleichWeg: "manuell",
          erfasstAm: zeit,
        });
      }
      auditAnhaengen(zustand, {
        zeit,
        aktion: "gebuehr_manuell_zugeordnet",
        urheber,
        grund,
        klaerungId: kl.id,
        ...(kl.ursprungsKlaerungId ? { ursprungsKlaerungId: kl.ursprungsKlaerungId } : {}),
        mandantId: item.rechnung.mandantId,
        rechnungId: item.rechnung.id,
        betragCent: item.betragCent,
        gebuehrenCent: item.betragCent,
        waehrung: gebWaehrung,
      });
      continue;
    }

    if (kl.cdtDbtInd === "DBIT") {
      const istEinzelZuordnung = aufgeloest.length === 1;
      const gebInfo = istEinzelZuordnung
        ? gebuehrenNormalisieren(kl, klWaehrung)
        : { gebuehrCent: null, gebuehrenCent: 0, gebuehrenWaehrung: null, gebuehrenDetails: [] };
      const rlErg = ruecklastAnwenden(zustand, item.rechnung, {
        betragCent: item.betragCent,
        waehrung: klWaehrung,
        referenz: kl.referenz,
        buchungsDatum: kl.buchungsDatum,
        quelleTyp: kl.quelleTyp,
        msgId: kl.msgId,
        rsnCd: kl.rsnCd,
        addtlInf: grund,
        gebuehrCent: gebInfo.gebuehrCent,
        gebuehrenCent: gebInfo.gebuehrenCent,
        gebuehrenWaehrung: gebInfo.gebuehrenWaehrung,
        gebuehrenDetails: gebInfo.gebuehrenDetails,
        klaerungId: kl.id,
        weg: "manuell",
        zeit,
      });
      if (!rlErg.ok) return { ok: false, fehler: "WAEHRUNG_KONFLIKT" };
    } else {
      const gsErg = gutschriftAnwenden(zustand, item.rechnung, {
        betragCent: item.betragCent,
        waehrung: klWaehrung,
        referenz: kl.referenz,
        buchungsDatum: kl.buchungsDatum,
        quelleTyp: kl.quelleTyp,
        msgId: kl.msgId,
        weg: "manuell",
        zeit,
        unterzahlungMaxCent: o.unterzahlungMaxCent,
      });
      if (!gsErg.ok) return { ok: false, fehler: gsErg.grund.toUpperCase() };
    }
    auditAnhaengen(zustand, {
      zeit,
      aktion: "manuell_zugeordnet",
      urheber,
      grund,
      klaerungId: kl.id,
      mandantId: item.rechnung.mandantId,
      rechnungId: item.rechnung.id,
      betragCent: item.betragCent,
    });
  }

  let gebuehrenKlaerungId = null;
  if (kl.cdtDbtInd === "DBIT" && aufgeloest.length > 1 && !istGebuehrenKlaerung) {
    const klGebInfo = gebuehrenNormalisieren(kl, klWaehrung);
    if (klGebInfo.gebuehrenCent > 0) {
      const gebKl = klaerungAnlegen(zustand, {
        grund: "gebuehren_zuordnung_unklar",
        mandantId: kl.mandantId || null,
        quelleTyp: kl.quelleTyp || null,
        msgId: kl.msgId || null,
        referenz: kl.referenz || kl.id,
        ursprungsKlaerungId: kl.id,
        betragCent: klGebInfo.gebuehrenCent,
        gesamtBuchungBetragCent: kl.betragCent,
        waehrung: klGebInfo.gebuehrenWaehrung || klWaehrung,
        cdtDbtInd: kl.cdtDbtInd,
        gebuehrCent: klGebInfo.gebuehrCent,
        gebuehrenCent: klGebInfo.gebuehrenCent,
        gebuehrenWaehrung: klGebInfo.gebuehrenWaehrung,
        gebuehrenDetails: klGebInfo.gebuehrenDetails,
        buchungsDatum: kl.buchungsDatum || null,
        ustrd: kl.ustrd || null,
        hinweis: "Gebühr aus aufgeteilter Rücklastschrift konnte nicht eindeutig auf mehrere Rechnungen verteilt werden.",
      }, zeit);
      gebuehrenKlaerungId = gebKl.id;
      auditAnhaengen(zustand, {
        zeit,
        aktion: "gebuehren_zur_klaerung",
        urheber,
        grund,
        klaerungId: gebKl.id,
        ursprungsKlaerungId: kl.id,
        mandantId: kl.mandantId || null,
        betragCent: klGebInfo.gebuehrenCent,
      });
    }
  }

  kl.status = "geloest";
  kl.geloestAm = zeit;
  kl.geloestVon = urheber;
  kl.loesungsGrund = grund;
  if (kl.batchKey && Object.hasOwn(zustand.offeneSammler, kl.batchKey)) {
    zustand.aufgeloesteSammler[kl.batchKey] = {
      aufgeloestAm: zeit,
      quelleTyp: "manuell",
      urheber,
      mandantId: kl.mandantId || null,
      betragCent: kl.betragCent,
      waehrung: klWaehrung,
      anzahlTx: kl.btchNbOfTxs ?? aufgeloest.length,
    };
    delete zustand.offeneSammler[kl.batchKey];
  }

  await zustandSpeichern(o.store, zustand);
  return {
    ok: true,
    klaerungId: kl.id,
    ...(gebuehrenKlaerungId ? { gebuehrenKlaerungId } : {}),
    zuordnungen: aufgeloest.map((a) => ({
      rechnungId: a.rechnung.id,
      betragCent: a.betragCent,
      status: a.rechnung.status,
    })),
  };
}

/**
 * Liest den mandantenisolierten Stand des Bankabgleichs.
 */
export async function abgleichStatusLesen({ store, mandantId = null }) {
  const zustand = await zustandLaden(store);
  const filterId = mandantId ? String(mandantId).trim() : null;
  const passt = (e) => !filterId || (e && e.mandantId === filterId);
  const rechnungen = zustand.rechnungen.filter(passt);
  const klaerungsfaelle = zustand.klaerungsfaelle.filter(passt);
  const offeneSammler = Object.values(zustand.offeneSammler).filter(passt);
  const offeneLaeufe = Object.values(zustand.offeneLaeufe).filter(passt);
  const audit = zustand.audit.filter(passt);
  const importe = Object.entries(zustand.importierteDateien)
    .filter(([, v]) => passt(v))
    .map(([key, v]) => ({ sha256: v.sha256 || key.split("|").at(-1), ...v }));

  return {
    rechnungen,
    klaerungsfaelle,
    offeneSammler,
    offeneLaeufe,
    importe,
    audit,
    zusammenfassung: {
      rechnungen: rechnungen.length,
      offeneKlaerungen: klaerungsfaelle.filter((k) => k.status === "offen").length,
      offeneSammler: offeneSammler.length,
      offeneLaeufe: offeneLaeufe.length,
      importe: importe.length,
    },
  };
}

function isoTagAus(wert, fallback) {
  if (typeof wert === "string" && /^\d{4}-\d{2}-\d{2}/.test(wert.trim())) {
    return wert.trim().slice(0, 10);
  }
  return fallback;
}

function abrechnungsRechnungAusBank(r, fallbackDatum) {
  if (!r || typeof r !== "object" || !r.id || !r.mandantId) return null;
  const bruttoCent = Number.isSafeInteger(r.bruttoCent) && r.bruttoCent >= 0
    ? r.bruttoCent
    : (Number.isSafeInteger(r.betragCent) && r.betragCent >= 0 ? r.betragCent : null);
  if (bruttoCent === null) return null;
  const nettoCent = Number.isSafeInteger(r.nettoCent) && r.nettoCent >= 0 ? r.nettoCent : bruttoCent;
  return {
    id: String(r.id),
    mandantId: String(r.mandantId),
    rechnungsNummer: r.rechnungsNummer ? String(r.rechnungsNummer) : String(r.id),
    ausgestelltAm: isoTagAus(r.ausgestelltAm || r.datum, fallbackDatum),
    ...(r.faelligAm ? { faelligAm: isoTagAus(r.faelligAm, fallbackDatum) } : {}),
    nettoCent,
    bruttoCent,
    waehrung: waehrungNorm(r.waehrung) || "EUR",
    istEntwurf: r.istEntwurf === true,
    istTestrechnung: r.istTestrechnung === true,
    inKlaerung: r.inKlaerung === true,
    mahnstopp: r.mahnstopp === true,
  };
}

/**
 * Synchronisiert Abgleichergebnisse (Zahlungen, Teil-/Überzahlungen, aufgelöste
 * Sammler, Rücklastschriften inkl. `Chrgs`-Gebühren und normalisiertem R-Code,
 * Klärungsfälle, Korrekturen, Mahnstopp und Wiederaufnahme) idempotent per
 * `ereignisId` in `ABRECHNUNG_ZUSTAND_KEY` über `korrektur-mahnwesen.mjs`.
 */
export async function abgleichMitAbrechnungSynchronisieren(store, abgleichErgebnis = null, opt = {}) {
  if (!store || typeof store.get !== "function" || typeof store.setJSON !== "function") {
    throw new Error("Persistenter Store (`get`/`setJSON`) fehlt.");
  }
  const urheber = typeof opt.urheber === "string" && opt.urheber.trim()
    ? opt.urheber.trim()
    : "system:bank-abgleich";
  const stichtag = isoTagAus(opt.stichtag || opt.datum || opt.jetzt, "2026-12-28");
  const filterMandant = mandantIdPruefen(opt.mandantId);

  let rohAbrechnung;
  try {
    rohAbrechnung = await store.get(ABRECHNUNG_ZUSTAND_KEY, { type: "json" });
  } catch {
    return { ok: false, code: "STORE_BESCHAEDIGT", fehler: "Buchhaltungszustand konnte nicht gelesen werden (fail-closed)." };
  }
  const validiert = abrechnungZustandValidieren(rohAbrechnung);
  if (!validiert.ok) {
    return { ok: false, code: validiert.code, fehler: validiert.fehler };
  }
  let zustand = validiert.zustand;

  const quelle = abgleichErgebnis && typeof abgleichErgebnis === "object"
    ? abgleichErgebnis
    : await zustandLaden(store);

  const vorherHash = createHash("sha256").update(JSON.stringify(zustand)).digest("hex");
  let anzahlSynchronisiert = 0;
  let uebersprungenDuplikate = 0;
  const fehlerListe = [];
  const beruehrteRechnungen = new Set();

  /* 1. Fehlende Rechnungen optional einmischen (bestehende unveränderliche Originale bleiben unangetastet). */
  if (opt.rechnungenEinmischen !== false) {
    const kandidatListen = [
      Array.isArray(opt.rechnungen) ? opt.rechnungen : [],
      Array.isArray(quelle.rechnungen) ? quelle.rechnungen : [],
    ];
    const bekannt = new Set(zustand.rechnungen.map((r) => r.id));
    const neueRechnungen = [];
    for (const liste of kandidatListen) {
      for (const roh of liste) {
        const mapped = abrechnungsRechnungAusBank(roh, stichtag);
        if (!mapped || bekannt.has(mapped.id)) continue;
        if (filterMandant && mapped.mandantId !== filterMandant) continue;
        bekannt.add(mapped.id);
        neueRechnungen.push(mapped);
      }
    }
    if (neueRechnungen.length > 0) {
      zustand = zustandErstellen({
        ...zustand,
        rechnungen: [...zustand.rechnungen, ...neueRechnungen],
      });
    }
  }

  const verarbeiteErgebnis = (erg, rechnungId, ereignisId, schritt) => {
    if (erg.ok) {
      zustand = erg.zustand;
      anzahlSynchronisiert += 1;
      if (rechnungId) beruehrteRechnungen.add(String(rechnungId));
      return;
    }
    if (erg.code === "DUPLIKAT_EREIGNIS") {
      uebersprungenDuplikate += 1;
      return;
    }
    fehlerListe.push({ schritt, rechnungId: rechnungId || null, ereignisId: ereignisId || null, code: erg.code, fehler: erg.fehler });
  };

  /* 2. Zahlungseingänge aus bank:abgleich:konto-Rechnungen oder expliziter Liste */
  const abgeglicheneSepaZahlungen = [];
  const zahlungsListe = [];
  if (Array.isArray(quelle.zahlungen)) {
    for (const z of quelle.zahlungen) if (z && typeof z === "object") zahlungsListe.push(z);
  }
  if (Array.isArray(quelle.zahlungseingaenge)) {
    for (const z of quelle.zahlungseingaenge) {
      if (!z || typeof z !== "object") continue;
      const betragCent = Number.isSafeInteger(z.betragCent)
        ? z.betragCent
        : betragEuroZuCentHalfUp(z.betragEuro);
      if (!betragCent || betragCent <= 0) continue;
      let zielRechnungId = z.rechnungId || null;
      if (!zielRechnungId && typeof z.referenz === "string" && z.referenz.trim()) {
        const treffer = zustand.rechnungen.filter((r) => (!filterMandant || r.mandantId === filterMandant)
          && enthaeltRechnungsNummer(z.referenz, r.rechnungsNummer));
        if (treffer.length === 1) zielRechnungId = treffer[0].id;
      }
      if (!zielRechnungId) continue;
      zahlungsListe.push({
        ereignisId: z.ereignisId || `bank-ze:${z.id || `${zielRechnungId}:${z.referenz || ""}:${betragCent}`}`,
        rechnungId: zielRechnungId,
        mandantId: z.mandantId,
        betragCent,
        waehrung: z.waehrung || "EUR",
        datum: isoTagAus(z.datum || z.buchungsDatum || z.gebuchtAm, stichtag),
        referenz: z.referenz || z.id || zielRechnungId,
        quelle: z.quelle === "manuell" ? "manuell" : "auto",
        urheber: z.urheber || urheber,
        notiz: z.quelle ? `Bankabgleich ${z.quelle}` : "Bankabgleich",
      });
    }
  }
  if (Array.isArray(quelle.rechnungen)) {
    for (const r of quelle.rechnungen) {
      if (!r || !Array.isArray(r.zahlungen)) continue;
      if (filterMandant && r.mandantId !== filterMandant) continue;
      r.zahlungen.forEach((z, idx) => {
        zahlungsListe.push({
          ereignisId: z.ereignisId || `bank-ze:${r.id}:${z.referenz || idx}:${z.betragCent}`,
          rechnungId: r.id,
          mandantId: r.mandantId,
          betragCent: z.betragCent,
          waehrung: z.waehrung || r.waehrung || "EUR",
          datum: isoTagAus(z.buchungsDatum || z.datum || z.erfasstAm, stichtag),
          referenz: z.referenz || `ZE-${r.id}-${idx}`,
          quelle: z.abgleichWeg === "manuell" ? "manuell" : "auto",
          urheber: z.urheber || urheber,
          notiz: z.quelleTyp ? `Bankabgleich ${z.quelleTyp} (${z.abgleichWeg || "auto"})` : "Bankabgleich",
        });
      });
    }
  }
  for (const z of zahlungsListe) {
    if (filterMandant && (!z.mandantId || String(z.mandantId) !== filterMandant)) continue;
    const scopedMandantId = filterMandant ? (z.mandantId || filterMandant) : z.mandantId;
    const zDatum = isoTagAus(z.datum || z.buchungsDatum, stichtag);
    const erg = zahlungVerbuchen(zustand, {
      ereignisId: z.ereignisId,
      rechnungId: z.rechnungId,
      mandantId: scopedMandantId,
      art: z.art || "zahlung",
      quelle: z.quelle || "auto",
      betragCent: z.betragCent,
      waehrung: z.waehrung,
      datum: zDatum,
      referenz: z.referenz || z.ereignisId,
      urheber: z.urheber || urheber,
      notiz: z.notiz || "Bankabgleich",
    });
    verarbeiteErgebnis(erg, z.rechnungId, z.ereignisId, "zahlung");
    if (erg.ok && (z.art === undefined || z.art === "zahlung")) {
      const rZiel = zustand.rechnungen.find((r) => String(r.id) === String(z.rechnungId));
      if (rZiel && (rZiel.sepaEinzug === true || Boolean(rZiel.mandatsRef) || z.sepaEinzug === true)) {
        abgeglicheneSepaZahlungen.push({
          rechnungId: String(rZiel.id),
          mandantId: rZiel.mandantId,
          raum: rZiel.raum || "standard",
          mandatReferenz: rZiel.mandatsRef || z.mandatReferenz || null,
          datum: zDatum,
          ereignisId: z.ereignisId || null,
        });
      }
    }
  }

  /* 3. Rücklastschriften + Chrgs-Gebühren */
  const rlListe = [];
  const ungeklaerteRuecklastschriften = [];
  const mandatPruefenHinweise = [];
  if (Array.isArray(quelle.ruecklastschriften)) {
    for (const rl of quelle.ruecklastschriften) {
      if (!rl || typeof rl !== "object") continue;
      let zielRechnungId = rl.rechnungId || null;
      if (!zielRechnungId) {
        const suchKandidaten = [rl.rechnungsNummer, rl.referenz, rl.hinweis]
          .filter((s) => typeof s === "string" && s.trim().length > 0)
          .map((s) => s.trim());
        for (const suchText of suchKandidaten) {
          const treffer = zustand.rechnungen.filter((r) => (!filterMandant || r.mandantId === filterMandant)
            && enthaeltRechnungsNummer(suchText, r.rechnungsNummer));
          if (treffer.length === 1) {
            zielRechnungId = treffer[0].id;
            break;
          }
          if (treffer.length > 1) {
            zielRechnungId = null;
            break;
          }
        }
      }
      rlListe.push({
        ...rl,
        ereignisId: rl.ereignisId || (rl.id ? `bank-rl:${rl.id}` : undefined),
        rechnungId: zielRechnungId,
      });
    }
  }
  if (Array.isArray(quelle.rechnungen)) {
    for (const r of quelle.rechnungen) {
      if (!r || !Array.isArray(r.ruecklastschriften)) continue;
      if (filterMandant && r.mandantId !== filterMandant) continue;
      r.ruecklastschriften.forEach((rl, idx) => {
        rlListe.push({
          ereignisId: rl.ereignisId || `bank-rl:${r.id}:${rl.referenz || idx}:${rl.betragCent}`,
          rechnungId: r.id,
          mandantId: r.mandantId,
          betragCent: rl.betragCent,
          waehrung: rl.waehrung || r.waehrung || "EUR",
          datum: isoTagAus(rl.buchungsDatum || rl.datum || rl.erfasstAm, stichtag),
          referenz: rl.referenz || `RL-${r.id}-${idx}`,
          rsnCd: rl.rohCode || rl.rCode || rl.rsnCd,
          addtlInf: rl.addtlInf,
          gebuehrenCent: Number.isSafeInteger(rl.gebuehrenCent)
            ? rl.gebuehrenCent
            : (Number.isSafeInteger(rl.gebuehrCent) ? rl.gebuehrCent : 0),
          gebuehrenWaehrung: rl.gebuehrenWaehrung || r.waehrung || "EUR",
          gebuehrenDetails: Array.isArray(rl.gebuehrenDetails) ? rl.gebuehrenDetails : [],
          mahnstoppSetzen: rl.mahnstoppSetzen !== false,
          quelle: rl.abgleichWeg === "manuell" ? "manuell" : "auto",
          urheber: rl.urheber || urheber,
        });
      });
    }
  }
  for (const rl of rlListe) {
    if (filterMandant && (!rl.mandantId || String(rl.mandantId) !== filterMandant)) continue;
    const scopedMandantId = filterMandant ? (rl.mandantId || filterMandant) : rl.mandantId;
    const betragCent = Number.isSafeInteger(rl.betragCent)
      ? rl.betragCent
      : betragEuroZuCentHalfUp(rl.betragEuro);
    if (!betragCent || betragCent <= 0) continue;
    if (!rl.rechnungId) {
      const gebCent = Number.isSafeInteger(rl.gebuehrenCent)
        ? rl.gebuehrenCent
        : (Number.isSafeInteger(rl.gebuehrCent) ? rl.gebuehrCent : 0);
      const refText = rl.referenz || rl.hinweis || rl.ereignisId || null;
      const datum = isoTagAus(rl.datum || rl.buchungsDatum, stichtag);
      const eid = rl.ereignisId ? `bank-kl:${rl.ereignisId}` : `bank-kl:rl:${kurzHash(`${datum}|${betragCent}|${refText || ""}`)}`;
      ungeklaerteRuecklastschriften.push({
        id: `uk-rl-${kurzHash(eid)}`,
        ereignisId: eid,
        mandantId: scopedMandantId || null,
        datum,
        betragCent,
        waehrung: waehrungNorm(rl.waehrung) || "EUR",
        referenz: refText,
        grund: "ruecklastschrift_ohne_zuordnung",
        art: "ruecklastschrift",
        cdtDbtInd: "DBIT",
        gebucht: true,
        rsnCd: rl.rohCode || rl.rsnCd || rl.rCode || rl.grundcode || null,
        gebuehrenCent: gebCent,
        gebuehrenWaehrung: rl.gebuehrenWaehrung || waehrungNorm(rl.waehrung) || "EUR",
        gebuehrenDetails: Array.isArray(rl.gebuehrenDetails) ? rl.gebuehrenDetails : [],
        urheber: rl.urheber || urheber,
      });
      continue;
    }
    const erg = ruecklastschriftVerbuchen(zustand, {
      ereignisId: rl.ereignisId,
      rechnungId: rl.rechnungId,
      mandantId: scopedMandantId,
      betragCent,
      waehrung: rl.waehrung,
      datum: isoTagAus(rl.datum || rl.buchungsDatum, stichtag),
      referenz: rl.referenz || rl.ereignisId,
      rsnCd: rl.rohCode || rl.rsnCd || rl.rCode || rl.grundcode,
      addtlInf: rl.addtlInf || rl.hinweis,
      gebuehrenCent: Number.isSafeInteger(rl.gebuehrenCent)
        ? rl.gebuehrenCent
        : (Number.isSafeInteger(rl.gebuehrCent) ? rl.gebuehrCent : 0),
      gebuehrenWaehrung: rl.gebuehrenWaehrung,
      gebuehrenDetails: rl.gebuehrenDetails,
      mahnstoppSetzen: rl.mahnstoppSetzen !== false,
      klaerungBeiFehlendemEingang: true,
      quelle: rl.quelle === "manuell" ? "manuell" : "auto",
      urheber: rl.urheber || urheber,
    });
    verarbeiteErgebnis(erg, rl.rechnungId, rl.ereignisId, "ruecklastschrift");
    const normCode = rCodeNormalisieren(rl.rohCode || rl.rsnCd || rl.rCode || rl.grundcode);
    if (erg.ok && MANDAT_PRUEFEN_CODES.has(normCode.rCode)) {
      const zielStatus = mandatZielStatusFuerRCode(normCode.rCode) || "ausgesetzt";
      mandatPruefenHinweise.push({
        rechnungId: String(rl.rechnungId),
        mandantId: scopedMandantId || null,
        ereignisId: rl.ereignisId || null,
        datum: isoTagAus(rl.datum || rl.buchungsDatum, stichtag),
        rCode: normCode.rCode,
        zielStatus,
        mandatWiderrufenZuPruefen: true,
      });
    }
  }

  /* 4. Ungeklärte Vorgänge (auditierbarer Verlauf; mit rechnungId zusätzlich Mahnstopp) */
  const klListe = [
    ...ungeklaerteRuecklastschriften,
    ...(Array.isArray(quelle.klaerungsfaelle) ? quelle.klaerungsfaelle : []),
    ...(Array.isArray(quelle.klaerungen) ? quelle.klaerungen : []),
    ...(Array.isArray(quelle.ungeklaerte) ? quelle.ungeklaerte.filter((u) => u && u.status !== "zugeordnet") : []),
  ].filter((kl) => kl && typeof kl === "object" && kl.status !== "geloest");
  for (const kl of klListe) {
    if (filterMandant && (!kl.mandantId || String(kl.mandantId) !== filterMandant)) continue;
    const scopedMandantId = filterMandant ? (kl.mandantId || filterMandant) : kl.mandantId;
    const eid = kl.ereignisId || `bank-kl:${kl.id || kurzHash(JSON.stringify(kl))}`;
    if (zustand.ereignisIds.includes(eid)) {
      uebersprungenDuplikate += 1;
      continue;
    }
    if (kl.rechnungId) {
      const msErg = mahnstoppSetzen(zustand, {
        ereignisId: eid,
        rechnungId: kl.rechnungId,
        mandantId: scopedMandantId,
        grund: `Unklare Zuordnung: ${kl.grund || "Prüfung erforderlich"}`,
        urheber: kl.urheber || urheber,
        datum: isoTagAus(kl.buchungsDatum || kl.erstelltAm || kl.datum, stichtag),
      });
      verarbeiteErgebnis(msErg, kl.rechnungId, eid, "klaerung");
    } else {
      const bereinigt = auditDetailsBereinigen({
        datum: isoTagAus(kl.buchungsDatum || kl.erstelltAm || kl.datum, stichtag),
        ereignisId: eid,
        aktion: "klaerung_erfasst",
        mandantId: kl.mandantId || null,
        grund: kl.grund || "Unklare Zuordnung",
        referenz: kl.referenz || null,
        betragCent: Number.isSafeInteger(kl.betragCent) ? kl.betragCent : null,
      });
      zustand = zustandErstellen({
        ...zustand,
        ereignisIds: [...zustand.ereignisIds, eid],
        audit: [...zustand.audit, { id: `wr06-aud-${zustand.audit.length + 1}`, zeit: bereinigt.datum, ...bereinigt }],
        historie: [...(Array.isArray(zustand.historie) ? zustand.historie : []), { id: `wr06-his-${(zustand.historie || []).length + 1}`, ...bereinigt }],
      });
      anzahlSynchronisiert += 1;
    }
  }

  /* 5. Explizite Korrekturen (storno / teilkorrektur / gutschrift) & Gegenbuchungen */
  if (Array.isArray(quelle.korrekturen)) {
    for (const k of quelle.korrekturen) {
      if (!k || typeof k !== "object") continue;
      if (filterMandant && (!k.mandantId || String(k.mandantId) !== filterMandant)) continue;
      const scopedMandantId = filterMandant ? (k.mandantId || filterMandant) : k.mandantId;
      if (k.art === "gegenbuchung" || k.art === "erstattung") {
        const gbErg = zahlungVerbuchen(zustand, {
          ereignisId: k.ereignisId,
          rechnungId: k.rechnungId,
          mandantId: scopedMandantId,
          art: "erstattung",
          quelle: k.quelle || "manuell",
          betragCent: k.betragCent,
          waehrung: k.waehrung || "EUR",
          datum: isoTagAus(k.datum, stichtag),
          referenz: k.referenz || k.ursprungsEreignisId || k.ereignisId,
          urheber: k.urheber || urheber,
          notiz: k.notiz || (k.ursprungsEreignisId ? `Gegenbuchung zu ${k.ursprungsEreignisId}` : "Gegenbuchung"),
        });
        verarbeiteErgebnis(gbErg, k.rechnungId, k.ereignisId, "gegenbuchung");
        continue;
      }
      const fn = k.art === "storno"
        ? stornoErstellen
        : (k.art === "teilkorrektur" ? teilkorrekturErstellen : (k.art === "gutschrift" ? gutschriftErstellen : null));
      if (!fn) continue;
      const erg = fn(zustand, { ...k, mandantId: scopedMandantId, datum: isoTagAus(k.datum, stichtag), urheber: k.urheber || urheber });
      verarbeiteErgebnis(erg, k.rechnungId, k.ereignisId, `korrektur_${k.art}`);
    }
  }
  if (Array.isArray(quelle.gegenbuchungen)) {
    for (const gb of quelle.gegenbuchungen) {
      if (!gb || typeof gb !== "object") continue;
      if (filterMandant && (!gb.mandantId || String(gb.mandantId) !== filterMandant)) continue;
      const scopedMandantId = filterMandant ? (gb.mandantId || filterMandant) : gb.mandantId;
      const gbErg = zahlungVerbuchen(zustand, {
        ereignisId: gb.ereignisId,
        rechnungId: gb.rechnungId,
        mandantId: scopedMandantId,
        art: "erstattung",
        quelle: gb.quelle || "manuell",
        betragCent: gb.betragCent,
        waehrung: gb.waehrung || "EUR",
        datum: isoTagAus(gb.datum, stichtag),
        referenz: gb.referenz || gb.ursprungsEreignisId || gb.ereignisId,
        urheber: gb.urheber || urheber,
        notiz: gb.notiz || (gb.ursprungsEreignisId ? `Gegenbuchung zu ${gb.ursprungsEreignisId}` : "Gegenbuchung"),
      });
      verarbeiteErgebnis(gbErg, gb.rechnungId, gb.ereignisId, "gegenbuchung");
    }
  }

  /* 6. Explizite Mahnstopps */
  if (Array.isArray(quelle.mahnstopps)) {
    for (const ms of quelle.mahnstopps) {
      if (!ms || typeof ms !== "object") continue;
      if (filterMandant && (!ms.mandantId || String(ms.mandantId) !== filterMandant)) continue;
      const scopedMandantId = filterMandant ? (ms.mandantId || filterMandant) : ms.mandantId;
      const erg = mahnstoppSetzen(zustand, {
        ...ms,
        mandantId: scopedMandantId,
        datum: isoTagAus(ms.datum, stichtag),
        urheber: ms.urheber || urheber,
      });
      verarbeiteErgebnis(erg, ms.rechnungId, ms.ereignisId, "mahnstopp");
    }
  }

  /* 7. Wiederaufnahmen (Mahnstopp aufheben) */
  if (Array.isArray(quelle.wiederaufnahmen)) {
    for (const wa of quelle.wiederaufnahmen) {
      if (!wa || typeof wa !== "object") continue;
      if (filterMandant && (!wa.mandantId || String(wa.mandantId) !== filterMandant)) continue;
      const scopedMandantId = filterMandant ? (wa.mandantId || filterMandant) : wa.mandantId;
      const erg = mahnstoppAufheben(zustand, {
        ...wa,
        mandantId: scopedMandantId,
        datum: isoTagAus(wa.datum, stichtag),
        urheber: wa.urheber || urheber,
      });
      verarbeiteErgebnis(erg, wa.rechnungId, wa.ereignisId, "wiederaufnahme");
    }
  }

  const nachherHash = createHash("sha256").update(JSON.stringify(zustand)).digest("hex");
  if (nachherHash !== vorherHash) {
    await store.setJSON(ABRECHNUNG_ZUSTAND_KEY, zustand);
  }

  const salden = {};
  for (const rid of beruehrteRechnungen) {
    const s = rechnungSaldoBerechnen(zustand, rid, { stichtag });
    if (s) salden[rid] = s;
  }
  const offenePostenBasis = filterMandant
    ? zustandErstellen({
      ...zustand,
      rechnungen: zustand.rechnungen.filter((r) => r.mandantId === filterMandant),
      mahnverlauf: zustand.mahnverlauf.filter((m) => m.mandantId === filterMandant),
    })
    : zustand;
  const offenePosten = offenePostenBerechnen(offenePostenBasis, { stichtag });

  const abstimmungsStatusJeRechnung = {};
  for (const [rid, s] of Object.entries(salden)) {
    const hatOffeneKlaerung = klListe.some((k) => String(k.rechnungId || "") === rid);
    abstimmungsStatusJeRechnung[rid] = s.hatVollstorno
      ? "storniert"
      : (hatOffeneKlaerung
        ? "unklar_pruefung_vor_wiederholung"
        : (s.status === "ruecklastschrift"
          ? "ruecklastschrift_offen"
          : (s.status === "bezahlt" ? "abgestimmt_bezahlt" : (s.erstattetCent > 0 ? "gegenbuchung" : "offen"))));
  }

  return {
    ok: true,
    autoMahnungLiveFreigegeben: autoMahnungLiveFreigegeben({ stichtag }),
    anzahlSynchronisiert,
    uebersprungenDuplikate,
    ungeklaerteRuecklastschriften,
    abgeglicheneSepaZahlungen,
    mandatPruefenHinweise,
    abstimmungsStatusJeRechnung,
    fehlerListe,
    salden,
    offenePosten,
    zustand,
  };
}
