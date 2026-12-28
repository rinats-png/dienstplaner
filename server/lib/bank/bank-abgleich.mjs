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

export const BANK_ABGLEICH_SPEICHER_KEY = "bank:abgleich:zustand";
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
]);
const NICHT_BEZAHLT_END = new Set(["bezahlt", "ueberzahlt", "storniert"]);
const IGNORIERTE_END_TO_END = new Set(["NOTPROVIDED", "N/A", "-"]);
const MANDAT_PRUEFEN_CODES = new Set(["AC01", "AC04", "AC06", "AC13", "AG01", "MD01", "MD02", "MD06", "MD07", "RR01", "RR02", "RR03", "RR04", "SL01"]);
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

function ruecklastAnwenden(zustand, r, { betragCent, waehrung, referenz, buchungsDatum, quelleTyp, msgId, rsnCd, addtlInf, gebuehrCent = null, weg, zeit }) {
  const txCcy = waehrungNorm(waehrung);
  const rechnungCcy = waehrungNorm(r.waehrung);
  if (!txCcy || !rechnungCcy || txCcy !== rechnungCcy) {
    return { ok: false, grund: "waehrung_konflikt" };
  }
  const vorStatus = r.status;
  const rsnNorm = typeof rsnCd === "string" && rsnCd.trim() ? rsnCd.trim().toUpperCase() : null;
  const mandatPruefenEmpfohlen = Boolean(rsnNorm && MANDAT_PRUEFEN_CODES.has(rsnNorm));
  const gebuehrWert = Number.isSafeInteger(gebuehrCent) && gebuehrCent >= 0 ? gebuehrCent : null;
  r.bezahltCent = Math.max(0, r.bezahltCent - betragCent);
  r.restbetragCent = Math.max(0, r.betragCent - r.bezahltCent);
  r.ueberzahlungCent = Math.max(0, r.bezahltCent - r.betragCent);
  r.status = "ruecklastschrift";
  r.ruecklastschriften.push({
    referenz,
    rsnCd: rsnCd || null,
    addtlInf: addtlInf || null,
    mandatPruefenEmpfohlen,
    gebuehrCent: gebuehrWert,
    betragCent,
    buchungsDatum,
    quelleTyp,
    msgId,
    abgleichWeg: weg,
    erfasstAm: zeit,
  });
  auditAnhaengen(zustand, {
    zeit,
    aktion: "ruecklastschrift_gebucht",
    mandantId: r.mandantId,
    rechnungId: r.id,
    referenz,
    quelleTyp,
    msgId,
    rsnCd: rsnCd || null,
    betragCent,
    vorStatus,
    nachStatus: r.status,
  });
  return { ok: true, vorStatus, nachStatus: r.status };
}

function batchSchluessel(ntry, sha256, idx, scope) {
  let basis;
  if (ntry.acctSvcrRef) basis = `ref:${ntry.acctSvcrRef}`;
  else if (ntry.btchPmtInfId) basis = `pmt:${ntry.btchPmtInfId}`;
  else if (ntry.btchMsgId) basis = `msg:${ntry.btchMsgId}`;
  else basis = `hash:${sha256.slice(0, 16)}:${idx}`;
  return `${scope}|${basis}`;
}

function einzelTxKeys(ntry, tx, txIdx, sha256, ntryIdx, scope, istEinzelBuchung) {
  const basis = tx.acctSvcrRef || ntry.acctSvcrRef || ntry.ntryRef || `${sha256.slice(0, 16)}:${ntryIdx}`;
  const fein = tx.txId || (istEchteEndToEnd(tx.endToEndId) ? tx.endToEndId : `idx${txIdx}`);
  const keys = [`${scope}|${ntry.cdtDbtInd}|${basis}|${fein}|${tx.betragCent}`];
  const stabileRef = tx.acctSvcrRef || ntry.acctSvcrRef || null;
  if (istEinzelBuchung && stabileRef) {
    const ccy = waehrungNorm(tx.waehrung || ntry.waehrung) || "";
    keys.push(`${scope}|single|${ntry.cdtDbtInd}|${stabileRef}|${tx.betragCent}|${ccy}`);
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
  const txListe = ntry.txDetails.length > 0
    ? ntry.txDetails.map((tx) => ({
      ...tx,
      betragCent: Number.isInteger(tx.betragCent) ? tx.betragCent : ntry.betragCent,
      waehrung: waehrungNorm(tx.waehrung || ntryWaehrung),
      cdtDbtInd: tx.cdtDbtInd || ntry.cdtDbtInd,
      rsnCd: tx.rsnCd || ntry.rsnCd,
      addtlInf: tx.addtlInf || ntry.addtlInf,
      ustrd: tx.ustrd || ntry.ustrd,
    }))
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
      txId: null,
    }];
  const istEinzelBuchung = !ntry.istSammel && txListe.length === 1;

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

    const istRuecklast = ntry.istRuecklast || (tx.cdtDbtInd === "DBIT" && Boolean(tx.rsnCd));
    if (istRuecklast) {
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
            rsnCd: tx.rsnCd,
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
          rsnCd: tx.rsnCd,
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

/**
 * Verarbeitet eine ISO-20022-XML-Nachricht (automatischer Abruf oder manueller Dateiimport).
 * @param {{
 *   store: { get: Function, setJSON: Function },
 *   xml: string | Uint8Array | Buffer,
 *   quelle?: "auto_abruf" | "datei_import",
 *   mandantId?: string | null,
 *   rechnungen?: any[],
 *   jetzt: string | Date | (() => string | Date),
 *   unterbrechenNach?: number | null,
 *   laufId?: string | null,
 *   unterzahlungMaxCent?: number,
 * }} o
 */
export async function bankImportVerarbeiten(o) {
  if (!o || typeof o !== "object") throw new Error("Import-Optionen fehlen.");
  const zeit = zeitStempel(o.jetzt);
  const quelle = o.quelle === "auto_abruf" ? "auto_abruf" : "datei_import";
  const mandantId = mandantIdPruefen(o.mandantId);
  const parsed = iso20022XmlParsen(o.xml);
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

  for (const item of aufgeloest) {
    if (kl.cdtDbtInd === "DBIT") {
      const rlErg = ruecklastAnwenden(zustand, item.rechnung, {
        betragCent: item.betragCent,
        waehrung: klWaehrung,
        referenz: kl.referenz,
        buchungsDatum: kl.buchungsDatum,
        quelleTyp: kl.quelleTyp,
        msgId: kl.msgId,
        rsnCd: kl.rsnCd,
        addtlInf: grund,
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
