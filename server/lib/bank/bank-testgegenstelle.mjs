/* ==========================================================================
   W07-BANK — LOKALE SYNTHETISCHE BANK-TESTGEGENSTELLE

   Ausschließlich für lokale Tests (streng gesperrt auf `modus === "test"` UND
   `LIVE_ZAHLUNG_FREIGEGEBEN === false`):
     - Simuliert Einreichung, offene VEU-Freigabe, Verbindungsabbruch/Timeout/
       Unklarstatus, Duplikatabweisung und synthetische Kontoauszüge (camt).
     - KEINE Netzaufrufe, KEINE echte Bankverbindung, KEINE echten Bankdaten,
       KEINE eigenen Kryptografie-Protokolle.
   ========================================================================== */

import {
  LIVE_ZAHLUNG_FREIGEGEBEN,
  BUCHUNG_AKTIV,
} from "../zahlungsadapter.mjs";
import { BANK_STATUS, BANK_FEHLERCODES } from "./bank-schnittstelle.mjs";

/**
 * Erzeugt eine isolierte lokale Testgegenstelle als steckbaren Treiber für
 * `erzeugeBankSchnittstelle`.
 * @param {{
 *   treiberId?: string,
 *   modus?: "test" | "produktiv",
 *   abschlussNachFreigabe?: boolean,
 *   synthetischeUmsaetze?: Array<Record<string, any>>,
 * }} [optionen]
 */
export function erzeugeBankTestgegenstelle(optionen = {}) {
  const opt = optionen && typeof optionen === "object" ? optionen : {};
  const modus = opt.modus === undefined ? "test" : opt.modus;
  if (modus !== "test" || LIVE_ZAHLUNG_FREIGEGEBEN !== false || BUCHUNG_AKTIV !== false) {
    throw new Error(BANK_FEHLERCODES.BANK_MODUS_GESPERRT);
  }
  const treiberId = typeof opt.treiberId === "string" && opt.treiberId.trim()
    ? opt.treiberId.trim().slice(0, 80)
    : "bank-testgegenstelle-lokal";
  const abschlussNachFreigabe = opt.abschlussNachFreigabe === true;

  /** @type {Map<string, Record<string, any>>} */
  const auftraege = new Map();
  /** @type {Map<string, string>} */
  const idemZuAuftrag = new Map();
  /** @type {Array<{ art: "disconnect" | "timeout" | "unklar" | "abgewiesen", statusNachPruefung?: string, code?: string }>} */
  const fehlerWarteschlange = [];
  let sequenz = 0;

  const standardUmsaetze = Array.isArray(opt.synthetischeUmsaetze)
    ? structuredClone(opt.synthetischeUmsaetze)
    : [
        {
          umsatzId: "UM-SYNTH-001",
          buchungsDatum: "2026-12-27",
          wertstellungDatum: "2026-12-27",
          betragCent: 8900,
          waehrung: "EUR",
          richtung: "haben",
          endeZuEndeId: "E2E-SYNTH-001",
          ibanMaskiert: "DE**...3000",
          verwendungszweck: "RE-SYNTH-001 Basis",
        },
        {
          umsatzId: "UM-SYNTH-002",
          buchungsDatum: "2026-12-27",
          wertstellungDatum: "2026-12-27",
          betragCent: -8900,
          waehrung: "EUR",
          richtung: "soll",
          grundcode: "AM04",
          endeZuEndeId: "E2E-SYNTH-002",
          ibanMaskiert: "DE**...9890",
          verwendungszweck: "Ruecklastschrift RE-SYNTH-002",
        },
      ];

  /** @type {Map<string, string>} */
  const unklarNachPruefung = new Map();

  function naechstenFehlerEinreihen(eintrag) {
    fehlerWarteschlange.push(eintrag);
  }

  async function einreichen(eingabe) {
    const szenario = fehlerWarteschlange.shift() || null;
    if (szenario) {
      if (szenario.art === "disconnect" || szenario.art === "timeout") {
        if (szenario.statusNachPruefung) {
          unklarNachPruefung.set(eingabe.auftragId, szenario.statusNachPruefung);
        }
        throw new Error(szenario.art === "timeout" ? "SYNTH_TIMEOUT" : "SYNTH_DISCONNECT");
      }
      if (szenario.art === "unklar") {
        if (szenario.statusNachPruefung) {
          unklarNachPruefung.set(eingabe.auftragId, szenario.statusNachPruefung);
        }
        return { ok: false, code: szenario.code || "SYNTH_UNKLAR" };
      }
      if (szenario.art === "abgewiesen") {
        return { ok: false, eindeutigAbgelehnt: true, code: szenario.code || "BANK_ABGEWIESEN" };
      }
    }

    if (eingabe.idempotenzHash && idemZuAuftrag.has(eingabe.idempotenzHash)) {
      return { ok: false, eindeutigAbgelehnt: true, code: BANK_FEHLERCODES.BANK_DUPLIKAT };
    }

    sequenz += 1;
    const bankReferenz = `GRK-SYNTH-${String(sequenz).padStart(4, "0")}`;
    const status = eingabe.erfordertFreigabe !== false
      ? BANK_STATUS.WARTET_AUF_FREIGABE
      : BANK_STATUS.FREIGEGEBEN;
    const satz = {
      auftragId: eingabe.auftragId,
      mandantId: eingabe.mandantId,
      idempotenzHash: eingabe.idempotenzHash,
      bankReferenz,
      status,
      betragCent: eingabe.betragCent,
      auftragsart: eingabe.auftragsart,
    };
    auftraege.set(eingabe.auftragId, satz);
    if (eingabe.idempotenzHash) idemZuAuftrag.set(eingabe.idempotenzHash, eingabe.auftragId);
    return { ok: true, bankReferenz, status };
  }

  async function freigabeStatusLesen(eingabe) {
    const satz = auftraege.get(eingabe.auftragId);
    if (!satz || satz.mandantId !== eingabe.mandantId) return { ok: false, status: "nicht_gefunden" };
    return { ok: true, status: satz.status, bankReferenz: satz.bankReferenz };
  }

  async function freigabeBestaetigen(eingabe) {
    const satz = auftraege.get(eingabe.auftragId);
    if (!satz || satz.mandantId !== eingabe.mandantId) return { ok: false, code: "NICHT_GEFUNDEN" };
    if (satz.status !== BANK_STATUS.WARTET_AUF_FREIGABE) return { ok: false, code: "STATUS_UNGUELTIG" };
    if (eingabe.entscheidung === "ablehnen") {
      satz.status = BANK_STATUS.ABGEWIESEN;
      return { ok: true, status: satz.status, bankReferenz: satz.bankReferenz };
    }
    satz.status = abschlussNachFreigabe ? BANK_STATUS.ABGESCHLOSSEN : BANK_STATUS.FREIGEGEBEN;
    return { ok: true, status: satz.status, bankReferenz: satz.bankReferenz };
  }

  async function uebertragungStatusLesen(eingabe) {
    const satz = auftraege.get(eingabe.auftragId);
    if (satz && satz.mandantId === eingabe.mandantId) {
      return { ok: true, status: satz.status, bankReferenz: satz.bankReferenz };
    }
    const vorgabe = unklarNachPruefung.get(eingabe.auftragId);
    if (vorgabe) {
      if (vorgabe === BANK_STATUS.WARTET_AUF_FREIGABE) {
        sequenz += 1;
        const bankReferenz = `GRK-SYNTH-${String(sequenz).padStart(4, "0")}`;
        auftraege.set(eingabe.auftragId, {
          auftragId: eingabe.auftragId,
          mandantId: eingabe.mandantId,
          idempotenzHash: eingabe.idempotenzHash,
          bankReferenz,
          status: vorgabe,
        });
        if (eingabe.idempotenzHash) idemZuAuftrag.set(eingabe.idempotenzHash, eingabe.auftragId);
        return { ok: true, status: vorgabe, bankReferenz };
      }
      return { ok: true, status: vorgabe };
    }
    return { ok: true, status: "nicht_eingegangen" };
  }

  async function umsaetzeHolen(eingabe) {
    const gefiltert = standardUmsaetze.filter((u) => {
      if (typeof u.buchungsDatum !== "string") return true;
      return u.buchungsDatum >= eingabe.vonDatum && u.buchungsDatum <= eingabe.bisDatum;
    });
    return {
      ok: true,
      auftragsart: eingabe.auftragsart,
      eintraege: structuredClone(gefiltert),
      naechsterCursor: null,
    };
  }

  return Object.freeze({
    treiberId,
    protokoll: "synthetisch_test",
    istTestTreiber: true,
    einreichen,
    freigabeStatusLesen,
    freigabeBestaetigen,
    uebertragungStatusLesen,
    umsaetzeHolen,
    naechstenFehlerEinreihen,
    auftraegeZaehlen: () => auftraege.size,
  });
}
