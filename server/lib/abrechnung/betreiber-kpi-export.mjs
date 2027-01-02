/* ==========================================================================
   WR-06: BETREIBER-KPIs & BUCHHALTUNGS-EXPORTE (CSV, DATEV EXTF, XLSX, ZIP)

   Reines, abhängigkeitsfreies Modul ohne Netz, ohne Dateizugriff, ohne
   Fremdbibliotheken (nur `node:zlib` für DEFLATE/CRC32) und ohne Import von
   `zahlungsverzug`.

   Strikte KPI-Trennung (alle Beträge exakt in `BigInt`-Ganzzahl-Cent):
   1. Vertragsprognose: `mrrCent`, `arrCent`, `prognose12MonateCent`
   2. Fakturierter Umsatz (netto um Stornos/Gutschriften bereinigt):
      `fakturiertNettoCent`, `fakturiertBruttoCent`
   3. Tatsächlicher Zahlungseingang (abzgl. Erstattungen/Rücklastschriften):
      `eingegangenCent`
   4. Offene Forderungen zum Stichtag: `offenCent`, `ueberfaelligCent`

   Export-Sicherheit:
   - CSV (UTF-8-BOM, RFC 4180) und DATEV EXTF CSV (nicht zertifiziert!)
     neutralisieren Formel-Injection (`=`, `+`, `-`, `@`, `\t`, `\r`).
   - XLSX nutzt ausschließlich XML-escapete Inline-Strings und native Zahlen.
   - Protokolle/Metadaten werden durch `auditDetailsBereinigen` geführt
     (keine unbereinigten PII/IBAN-Werte).
   ========================================================================== */

import { crc32, deflateRawSync } from "node:zlib";
import { auditDetailsBereinigen } from "../zahlungsadapter.mjs";
import { preisversion, preisversionBekannt, prozentKaskadeCent, tarifVon, zuCent } from "../preise.mjs";
import {
  istIsoDatum,
  zuBigIntCent,
  ausBigIntCent,
  tageZwischen,
  tageAddieren,
  offenePostenBerechnen,
} from "./korrektur-mahnwesen.mjs";
import { vertragPruefen } from "../vertragsstatus.mjs";
import { hashKanonisch, positionenSummenBerechnen, vertragStandAm } from "./vertrags-lebenszyklus.mjs";

export const EXPORT_ARTEN = Object.freeze([
  "rechnungsjournal",
  "zahlungsjournal",
  "offene_posten",
  "monatsauswertung",
  "jahresauswertung",
]);
export const EXPORT_FORMATE = Object.freeze(["csv", "datev_extf", "xlsx", "zip"]);
export const DATEV_HINWEIS = "DATEV-kompatibles EXTF-CSV-Format (nicht DATEV-zertifiziert; vor Import durch Steuerberatung prüfen).";

const FORMEL_ROH_RE = /^(?:[\s\p{Cc}\p{Cf}"]*[=+\-@\uFF1D\uFF0B\uFF0D\uFF20]|[\s\p{Cc}\p{Cf}"]*[\t\r\n])/u;
const ZIP_NAME_ERLAUBT_RE = /^[A-Za-z0-9][A-Za-z0-9._-]{0,119}$/;
const DATEV_AGGREGAT_ARTEN = new Set(["monatsauswertung", "jahresauswertung"]);
const ZIP32_MAX_EINTRAEGE = 0xffff;
const ZIP32_MAX_GROESSE = 0xffffffff;

const tief = (wert) => {
  if (!wert || typeof wert !== "object") return wert;
  for (const v of Object.values(wert)) if (v && typeof v === "object") tief(v);
  return Object.freeze(wert);
};

const absBigInt = (wert) => {
  const b = zuBigIntCent(wert);
  return b < 0n ? -b : b;
};

const waehrungCode = (wert) => {
  if (typeof wert !== "string" || !/^[A-Z]{3}$/i.test(wert.trim())) return null;
  return wert.trim().toUpperCase();
};

const imZeitraum = (datum, von, bis) => typeof datum === "string" && datum >= von && datum <= bis;

function steuerzeichenEntfernen(text) {
  let aus = "";
  for (const ch of String(text)) {
    const cp = ch.codePointAt(0);
    if ((cp >= 0 && cp <= 0x08) || cp === 0x0b || cp === 0x0c || (cp >= 0x0e && cp <= 0x1f) || cp === 0x7f) continue;
    aus += ch;
  }
  return aus;
}

const IBAN_FREITEXT_RE = /\b[A-Z]{2}\d{2}(?: ?[A-Z0-9]{4}){2,7}(?: ?[A-Z0-9]{1,4})?\b/g;
const EMAIL_FREITEXT_RE = /[A-Za-z0-9._%+-]{1,64}@[A-Za-z0-9.-]{1,190}\.[A-Za-z]{2,24}/g;

function exportTextBereinigen(wert) {
  const sauber = auditDetailsBereinigen(String(wert ?? ""));
  return String(sauber ?? "")
    .replace(IBAN_FREITEXT_RE, "[IBAN_ENTFERNT]")
    .replace(EMAIL_FREITEXT_RE, "[EMAIL_ENTFERNT]");
}

function xmlEscapen(wert) {
  return steuerzeichenEntfernen(wert)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}

/**
 * Neutralisiert CSV-/Tabellen-Formel-Injection (CWE-1236) für Textzellen
 * (prüft Rohwert, BOM-frei und `trimStart()` VOR Zeilenumbruch-Normalisierung).
 */
export function csvFormelNeutralisieren(wert) {
  const roh = String(wert ?? "").replace(/^\uFEFF+/, "");
  const gefaehrlich = FORMEL_ROH_RE.test(roh);
  const text = roh.replace(/\r\n/g, " ").replace(/[\r\n]/g, " ");
  return gefaehrlich ? `'${text}` : text;
}

function csvZelle(wert) {
  if (typeof wert === "number") return Number.isFinite(wert) ? String(wert) : "";
  const sicher = csvFormelNeutralisieren(wert);
  if (/[;,"\t\n\r]/.test(sicher)) return `"${sicher.replace(/"/g, '""')}"`;
  return sicher;
}

function centZuKommaEuro(cent) {
  const big = zuBigIntCent(cent);
  const negativ = big < 0n;
  const abs = negativ ? -big : big;
  const euro = abs / 100n;
  const rest = (abs % 100n).toString().padStart(2, "0");
  return `${negativ ? "-" : ""}${euro},${rest}`;
}

function centZuAbsKommaEuro(cent) {
  const big = zuBigIntCent(cent);
  const abs = big < 0n ? -big : big;
  const euro = abs / 100n;
  const rest = (abs % 100n).toString().padStart(2, "0");
  return `${euro},${rest}`;
}

function monateZwischen(vonIso, bisIso) {
  const ergebnis = [];
  let [j, m] = vonIso.slice(0, 7).split("-").map(Number);
  const [endJ, endM] = bisIso.slice(0, 7).split("-").map(Number);
  while (j < endJ || (j === endJ && m <= endM)) {
    ergebnis.push(`${j}-${String(m).padStart(2, "0")}`);
    m += 1;
    if (m > 12) {
      m = 1;
      j += 1;
    }
    if (ergebnis.length > 240) break;
  }
  return ergebnis;
}

const BEENDETE_VERTRAGSSTATUS = new Set([
  "gekuendigt",
  "vertragsende",
  "abwicklung",
  "pruefung",
  "abgeschlossen",
  "beendet",
  "storniert",
]);
const INAKTIVE_VERTRAGSSTATUS = new Set(["entwurf", "pausiert", ...BEENDETE_VERTRAGSSTATUS]);

const istObjekt = (wert) => !!wert && typeof wert === "object" && !Array.isArray(wert);

const erstGueltigesDatum = (...kandidaten) => {
  for (const k of kandidaten) {
    if (istIsoDatum(k)) return k;
  }
  return null;
};

function versionenSortieren(versionen) {
  return versionen
    .filter(istObjekt)
    .map((v, idx) => ({ v, idx }))
    .sort((a, b) => {
      const da = istIsoDatum(a.v.gueltigAb) ? a.v.gueltigAb : "9999-12-31";
      const db = istIsoDatum(b.v.gueltigAb) ? b.v.gueltigAb : "9999-12-31";
      if (da !== db) return da.localeCompare(db);
      const va = Number.isSafeInteger(a.v.version) ? a.v.version : a.idx;
      const vb = Number.isSafeInteger(b.v.version) ? b.v.version : b.idx;
      return va - vb || a.idx - b.idx;
    })
    .map((e) => e.v);
}

function versionHashPruefen(v) {
  const historie = istObjekt(v.vertragBasis) && Array.isArray(v.vertragBasis.historie) ? v.vertragBasis.historie : [];
  const letzter = historie[historie.length - 1];
  if (!letzter || typeof letzter.hash !== "string") return false;
  return v.hash === hashKanonisch({
    version: v.version,
    gueltigAb: v.gueltigAb,
    gueltigBis: v.gueltigBis,
    erstelltAm: v.erstelltAm,
    erstelltDurch: v.erstelltDurch,
    grund: v.grund,
    vermerk: v.vermerk,
    tarifId: v.tarifId,
    preisversion: v.preisversion,
    zahlweise: v.zahlweise,
    jahresAb: v.jahresAb,
    standorte: v.standorte,
    planer: v.planer,
    positionen: v.positionen,
    rabattProzent: v.rabattProzent,
    phase: v.phase,
    geplanterStatus: v.geplanterStatus,
    vertragsendeAm: v.vertragsendeAm,
    kuendigungsfristTage: v.kuendigungsfristTage,
    angebotRef: v.angebotRef,
    vertraglicheGrundlage: v.vertraglicheGrundlage,
    vertragBasisHash: letzter.hash,
    vorherHash: v.vorherHash,
  });
}

function ruecknahmeKettePruefen(lz) {
  const nullHash = "0".repeat(64);
  if (!Array.isArray(lz.versionen) || lz.versionen.length === 0) return false;
  let vorherHash = nullHash;
  let vorher = null;
  let hatRuecknahmeUeberlappung = false;
  for (let i = 0; i < lz.versionen.length; i += 1) {
    const ver = lz.versionen[i];
    if (!istObjekt(ver) || ver.version !== i + 1 || ver.vorherHash !== vorherHash) return false;
    if (!vertragPruefen(ver.vertragBasis).ok) return false;
    if (ver.vertragBasis.raum !== lz.raum || ver.vertragBasis.mandantId !== lz.mandantId) return false;
    if (!istIsoDatum(ver.gueltigAb) || (ver.gueltigBis !== null && (!istIsoDatum(ver.gueltigBis) || ver.gueltigBis < ver.gueltigAb))) {
      return false;
    }
    if (vorher !== null) {
      if (ver.gueltigAb <= vorher.gueltigAb) return false;
      if (vorher.gueltigBis !== null && ver.gueltigAb <= vorher.gueltigBis) {
        if (ver.grund !== "kuendigung_zurueckgenommen") return false;
        hatRuecknahmeUeberlappung = true;
      }
    }
    if (!versionHashPruefen(ver)) return false;
    vorherHash = ver.hash;
    vorher = ver;
  }
  return hatRuecknahmeUeberlappung;
}

function versionAmStichtag(sortiert, stichtag) {
  const datiert = sortiert.filter((v) => istIsoDatum(v.gueltigAb));
  if (datiert.length === 0) {
    return sortiert.length > 0 ? { version: sortiert[sortiert.length - 1], effektivBis: null } : null;
  }
  let treffer = null;
  for (let i = 0; i < datiert.length; i += 1) {
    const ver = datiert[i];
    const naechste = datiert[i + 1] ?? null;
    const abgeleitetBis = naechste && naechste.gueltigAb > ver.gueltigAb
      ? tageAddieren(naechste.gueltigAb, -1)
      : null;
    const eigenesBis = istIsoDatum(ver.gueltigBis) ? ver.gueltigBis : null;
    const effektivBis = eigenesBis && abgeleitetBis
      ? (eigenesBis < abgeleitetBis ? eigenesBis : abgeleitetBis)
      : (eigenesBis ?? abgeleitetBis);
    if (stichtag >= ver.gueltigAb && (effektivBis === null || stichtag <= effektivBis)) {
      treffer = { version: ver, effektivBis };
    }
  }
  return treffer;
}

function rohStatusAusVersion(ver, fallback = null) {
  if (!istObjekt(ver)) return fallback;
  if (typeof ver.status === "string" && ver.status) return ver.status;
  if (ver.grund === "kuendigung_zurueckgenommen" && !ver.geplanterStatus) return "aktiv";
  if (typeof ver.geplanterStatus === "string" && ver.geplanterStatus) return ver.geplanterStatus;
  if (istObjekt(ver.vertragBasis) && typeof ver.vertragBasis.status === "string" && ver.vertragBasis.status) {
    return ver.vertragBasis.status;
  }
  return fallback;
}

function mrrCentAusVersion(ver, vertrag, { phaseAktiv = false, phaseModus = null, istEchterLebenszyklus = false, istPilot = false, effStatus = "" } = {}) {
  const ausPositionen = () => {
    if (!Array.isArray(ver.positionen) || ver.positionen.length === 0) return null;
    const summen = positionenSummenBerechnen(ver.positionen, {
      phaseAktiv,
      phaseModus,
      rabattProzent: typeof ver.rabattProzent === "number" ? ver.rabattProzent : 0,
    });
    const monat = BigInt(summen.nettoMonatCent);
    const jahr = BigInt(summen.nettoJahrCent);
    return monat + (jahr > 0n ? (jahr + 6n) / 12n : 0n);
  };
  const ausKatalog = () => {
    const pvId = typeof ver.preisversion === "string" ? ver.preisversion : null;
    const tarifId = typeof ver.tarifId === "string" ? ver.tarifId : null;
    if (!pvId || !tarifId || !preisversionBekannt(pvId)) return null;
    const tarif = tarifVon(preisversion(pvId), tarifId);
    if (!tarif || !Number.isFinite(tarif.grund) || tarif.grund < 0) return null;
    const basisCent = zuCent(tarif.grund);
    const rabatt = typeof ver.rabattProzent === "number" ? ver.rabattProzent : 0;
    return BigInt(rabatt > 0 ? prozentKaskadeCent(basisCent, [rabatt]).restCent : basisCent);
  };

  if (istEchterLebenszyklus) {
    if (effStatus === "testbetrieb" || istPilot) {
      return ausPositionen() ?? 0n;
    }
    const posCent = ausPositionen();
    if (posCent !== null) return posCent;
    if (Number.isSafeInteger(ver.mrrCent) && ver.mrrCent >= 0) return BigInt(ver.mrrCent);
    if (Number.isSafeInteger(ver.monatspreisNettoCent) && ver.monatspreisNettoCent >= 0) return BigInt(ver.monatspreisNettoCent);
    return ausKatalog() ?? 0n;
  }

  if (istPilot || effStatus !== "aktiv") return 0n;
  if (Number.isSafeInteger(ver.mrrCent) && ver.mrrCent >= 0) return BigInt(ver.mrrCent);
  if (Number.isSafeInteger(ver.monatspreisNettoCent) && ver.monatspreisNettoCent >= 0) return BigInt(ver.monatspreisNettoCent);
  const posCent = ausPositionen();
  if (posCent !== null) return posCent;
  const katCent = ausKatalog();
  if (katCent !== null) return katCent;
  if (Number.isSafeInteger(vertrag.mrrCent) && vertrag.mrrCent >= 0) return BigInt(vertrag.mrrCent);
  if (Number.isSafeInteger(vertrag.monatspreisNettoCent) && vertrag.monatspreisNettoCent >= 0) return BigInt(vertrag.monatspreisNettoCent);
  return 0n;
}

function vertragAuswerten(v, index, { zeitraumVon, zeitraumBis, stichtag }) {
  const leer = {
    aktiv: false,
    mrrBig: 0n,
    waehrung: v.waehrung,
    neukunde: false,
    kuendigung: false,
    pilotAuslaufend: null,
    pilotAbgelaufen: null,
  };
  const vertragsId = typeof v.vertragsId === "string" && v.vertragsId
    ? v.vertragsId
    : (typeof v.id === "string" && v.id ? v.id : null);
  const mandantId = typeof v.mandantId === "string" && v.mandantId ? v.mandantId : null;
  const vertragKey = vertragsId || mandantId || `vertrag-${index + 1}`;
  const basisLabel = v.kundeName || v.titel || v.kundenId || mandantId || vertragsId || `Pilotphase ${index + 1}`;

  /* Legacy flat contract object (ohne versionen[]) */
  if (!Array.isArray(v.versionen)) {
    const aktiv = v.status === "aktiv" && (!v.gekuendigtZum || v.gekuendigtZum > stichtag);
    let mrrBig = 0n;
    if (aktiv && v.istPilot !== true) {
      if (Number.isSafeInteger(v.monatspreisNettoCent) && v.monatspreisNettoCent >= 0) {
        mrrBig = BigInt(v.monatspreisNettoCent);
      } else if (Number.isSafeInteger(v.mrrCent) && v.mrrCent >= 0) {
        mrrBig = BigInt(v.mrrCent);
      }
    }
    const pilotEnde = erstGueltigesDatum(v.pilotEndetAm, v.pilotBis);
    let pilotAuslaufend = null;
    let pilotAbgelaufen = null;
    if (v.istPilot === true && pilotEnde) {
      const rest = tageZwischen(stichtag, pilotEnde);
      if (rest !== null && rest >= 0 && rest <= 30) {
        pilotAuslaufend = { id: vertragKey, kundeName: basisLabel, pilotEnde, restTage: rest, vertragsId, mandantId };
      } else if (rest !== null && rest < 0 && v.status !== "gekuendigt" && !BEENDETE_VERTRAGSSTATUS.has(v.status)) {
        pilotAbgelaufen = { id: vertragKey, kundeName: basisLabel, pilotEnde, vertragsId, mandantId };
      }
    }
    const kuendigungsDatum = erstGueltigesDatum(v.gekuendigtAm, v.kuendigungAm);
    return {
      aktiv,
      mrrBig,
      waehrung: v.waehrung,
      neukunde: v.istNeukunde !== false && imZeitraum(erstGueltigesDatum(v.beginnAm, v.vertragsbeginn), zeitraumVon, zeitraumBis),
      kuendigung: imZeitraum(kuendigungsDatum, zeitraumVon, zeitraumBis),
      pilotAuslaufend,
      pilotAbgelaufen,
    };
  }

  /* Versionierter Vertrag / lebenszyklus (versionen[]) */
  const sortiert = versionenSortieren(v.versionen);
  if (sortiert.length === 0) return leer;
  const v1 = sortiert[0];
  const istEchterLebenszyklus = v.format === 1
    && v.loeschungDurchVertragsende === false
    && typeof v1.hash === "string"
    && istObjekt(v1.vertragBasis);

  let stand = null;
  let effVersion = null;
  let effektivBis = null;
  if (istEchterLebenszyklus) {
    const erg = vertragStandAm(v, stichtag);
    if (erg.ok) {
      stand = erg;
      effVersion = erg.version;
      effektivBis = erg.effektivGueltigBis;
    } else if (erg.code === "UEBERLAPPUNG" && ruecknahmeKettePruefen(v)) {
      /* vertragsAenderungPlanen erlaubt kuendigung_zurueckgenommen vor gueltigBis,
         während lebenszyklusPruefen diese Überlappung ablehnt (Kette oben vollständig hash-geprüft). */
      const treffer = versionAmStichtag(sortiert, stichtag);
      if (treffer) {
        effVersion = treffer.version;
        effektivBis = treffer.effektivBis;
      }
    } else if (erg.code !== "KEIN_GUELTIGER_STAND") {
      throw new Error(erg.code || "LEBENSZYKLUS_UNGUELTIG");
    }
  } else {
    const treffer = versionAmStichtag(sortiert, stichtag);
    if (treffer) {
      effVersion = treffer.version;
      effektivBis = treffer.effektivBis;
    }
  }

  /* Kündigungsereignis über die Versionenhistorie (Rücknahme bis stichtag beachten) */
  let offeneKuendigungDatum = null;
  for (let i = 0; i < sortiert.length; i += 1) {
    const ver = sortiert[i];
    const ereignisDatum = erstGueltigesDatum(ver.erstelltAm, ver.gueltigAb);
    if (ereignisDatum && ereignisDatum > stichtag) continue;
    const curStatus = rohStatusAusVersion(ver, v.status ?? null);
    const prevStatus = i > 0 ? rohStatusAusVersion(sortiert[i - 1], v.status ?? null) : null;
    if (ver.grund === "kuendigung_zurueckgenommen") {
      offeneKuendigungDatum = null;
    } else if (ver.grund === "kuendigung" || (curStatus === "gekuendigt" && prevStatus !== "gekuendigt")) {
      offeneKuendigungDatum = istEchterLebenszyklus
        ? erstGueltigesDatum(ver.vertragBasis?.kuendigungAm, ver.kuendigungAm, ver.gekuendigtAm, ver.erstelltAm, ver.gueltigAb)
        : erstGueltigesDatum(
          ver.kuendigungAm,
          ver.gekuendigtAm,
          ver.erstelltAm,
          prevStatus !== null ? ver.gueltigAb : null,
          ver.kuendigungZum,
          ver.gekuendigtZum,
          ver.vertragsendeAm,
          ver.gueltigAb,
        );
    }
  }
  const kuendigung = imZeitraum(offeneKuendigungDatum, zeitraumVon, zeitraumBis);

  const effStatus = effVersion ? rohStatusAusVersion(effVersion, v.status ?? null) : null;
  const beginnDatum = erstGueltigesDatum(
    v.beginnAm,
    v.vertragsbeginn,
    v1.beginnAm,
    v1.vertragBasis?.vertragsbeginn,
    v1.gueltigAb,
    v.gueltigAb,
  );
  const istExplizitBestand = v.istNeukunde === false || effVersion?.istNeukunde === false || (effVersion === null && v1.istNeukunde === false);
  const neukunde = !istExplizitBestand
    && effStatus !== "entwurf"
    && !(effVersion === null && rohStatusAusVersion(v1, v.status ?? null) === "entwurf")
    && imZeitraum(beginnDatum, zeitraumVon, zeitraumBis);

  if (!effVersion) {
    return {
      ...leer,
      neukunde,
      kuendigung,
    };
  }

  const umgewandeltAm = typeof effVersion.phase?.beendetDurchUmwandlungAm === "string"
    ? effVersion.phase.beendetDurchUmwandlungAm
    : null;
  const phaseUmgewandelt = !!(umgewandeltAm && umgewandeltAm <= stichtag);
  const phaseModus = effVersion.phase?.modus === "pilot" || effVersion.phase?.modus === "regulaer"
    ? effVersion.phase.modus
    : null;
  const hatPilotModus = phaseModus === "pilot" && !phaseUmgewandelt;
  const dtoPilotEnde = erstGueltigesDatum(effVersion.pilotBis, effVersion.pilotEndetAm, v.pilotBis, v.pilotEndetAm);
  const phaseEnde = istIsoDatum(effVersion.phase?.endDatum) && !phaseUmgewandelt ? effVersion.phase.endDatum : null;
  const pilotEnde = hatPilotModus
    ? phaseEnde
    : (phaseModus === "regulaer" || phaseUmgewandelt ? null : dtoPilotEnde);

  const istPilot = !BEENDETE_VERTRAGSSTATUS.has(effStatus) && (
    effVersion.istPilot === true
    || effStatus === "pilot"
    || hatPilotModus
    || (!effVersion.phase && effVersion.istPilot !== false && pilotEnde !== null && (effStatus === "testbetrieb" || (effStatus === "aktiv" && pilotEnde >= stichtag)))
  );

  const kuendigungZumDatum = erstGueltigesDatum(
    effVersion.kuendigungZum,
    effVersion.gekuendigtZum,
    effVersion.vertragsendeAm,
    effVersion.vertragBasis?.vertragsendeAm,
    v.kuendigungZum,
    v.gekuendigtZum,
  );
  const beendetDurchDatum = (kuendigungZumDatum !== null && kuendigungZumDatum <= stichtag)
    || (effektivBis !== null && effektivBis < stichtag);
  const phaseAbgelaufen = stand
    ? stand.phaseStatus.hatPhase && stand.phaseStatus.abgelaufen
    : ((istPilot && pilotEnde !== null && pilotEnde < stichtag) || (phaseModus === "regulaer" && phaseEnde !== null && phaseEnde < stichtag));

  const label = effVersion.kundeName || effVersion.titel || basisLabel;
  let pilotAuslaufend = null;
  let pilotAbgelaufen = null;
  if (istPilot && pilotEnde) {
    const rest = tageZwischen(stichtag, pilotEnde);
    if (rest !== null && rest >= 0 && rest <= 30) {
      pilotAuslaufend = { id: vertragKey, kundeName: label, pilotEnde, restTage: rest, vertragsId, mandantId };
    } else if (rest !== null && rest < 0) {
      pilotAbgelaufen = { id: vertragKey, kundeName: label, pilotEnde, vertragsId, mandantId };
    }
  }

  const aktiv = !beendetDurchDatum
    && !phaseAbgelaufen
    && !INAKTIVE_VERTRAGSSTATUS.has(effStatus)
    && (effStatus === "aktiv" || effStatus === "pilot" || effStatus === "testbetrieb");

  const mrrBig = aktiv
    ? mrrCentAusVersion(effVersion, v, {
      phaseAktiv: stand ? stand.phaseStatus.aktiv : (istPilot || (phaseModus === "regulaer" && !phaseAbgelaufen)),
      phaseModus: stand ? stand.phaseStatus.modus : phaseModus,
      istEchterLebenszyklus,
      istPilot,
      effStatus,
    })
    : 0n;

  return {
    aktiv,
    mrrBig,
    waehrung: effVersion.waehrung ?? v.waehrung,
    neukunde,
    kuendigung,
    pilotAuslaufend,
    pilotAbgelaufen,
  };
}

/**
 * Berechnet Betreiber-KPIs mit strikter Trennung von Vertragsprognose,
 * fakturiertem Umsatz, tatsächlichem Zahlungseingang und offenen Forderungen.
 */
export function betreiberKpisBerechnen(eingabe = {}) {
  const {
    vertraege = [],
    zustand = null,
    rechnungen = zustand ? zustand.rechnungen : [],
    korrekturBelege = zustand ? zustand.korrekturBelege : [],
    buchungen = zustand ? zustand.buchungen : [],
    zeitraumVon,
    zeitraumBis,
    stichtag = zeitraumBis,
    waehrung = null,
    verzugAuswertenFn = null,
  } = eingabe;

  if (!istIsoDatum(zeitraumVon) || !istIsoDatum(zeitraumBis) || zeitraumBis < zeitraumVon) {
    throw new TypeError("zeitraumVon und zeitraumBis müssen gültige ISO-Daten sein.");
  }
  if (!istIsoDatum(stichtag)) throw new TypeError("stichtag muss JJJJ-MM-TT sein.");

  const zielWaehrung = waehrung !== null && waehrung !== undefined ? waehrungCode(waehrung) : null;
  if (waehrung !== null && waehrung !== undefined && !zielWaehrung) {
    throw new Error("WAEHRUNG_UNGUELTIG");
  }
  let erkannteWaehrung = zielWaehrung;
  const waehrungPruefen = (w) => {
    const code = waehrungCode(w === undefined || w === null ? "EUR" : w);
    if (!code) throw new Error("WAEHRUNG_UNGUELTIG");
    if (zielWaehrung) return code === zielWaehrung;
    if (!erkannteWaehrung) erkannteWaehrung = code;
    else if (erkannteWaehrung !== code) throw new Error("GEMISCHTE_WAEHRUNGEN");
    return true;
  };

  /* 1. Vertragsprognose (strikt getrennt vom fakturierten Umsatz / Cash) */
  let mrrBig = 0n;
  let aktiveVertraege = 0;
  let neukunden = 0;
  let kuendigungen = 0;
  let auslaufendePiloten = 0;
  const pilotListe = [];
  const handlungenListe = [];

  for (let i = 0; i < vertraege.length; i += 1) {
    const v = vertraege[i];
    if (!v || typeof v !== "object") continue;
    const aus = vertragAuswerten(v, i, { zeitraumVon, zeitraumBis, stichtag });
    if (aus.aktiv) {
      aktiveVertraege += 1;
      if (aus.mrrBig > 0n && waehrungPruefen(aus.waehrung)) mrrBig += aus.mrrBig;
    }
    if (aus.neukunde) neukunden += 1;
    if (aus.kuendigung) kuendigungen += 1;
    if (aus.pilotAuslaufend) {
      auslaufendePiloten += 1;
      pilotListe.push({
        id: exportTextBereinigen(aus.pilotAuslaufend.id),
        kundeName: exportTextBereinigen(aus.pilotAuslaufend.kundeName),
        pilotEnde: aus.pilotAuslaufend.pilotEnde,
        restTage: aus.pilotAuslaufend.restTage,
        ...(aus.pilotAuslaufend.vertragsId ? { vertragsId: exportTextBereinigen(aus.pilotAuslaufend.vertragsId) } : {}),
        ...(aus.pilotAuslaufend.mandantId ? { mandantId: exportTextBereinigen(aus.pilotAuslaufend.mandantId) } : {}),
      });
    }
    if (aus.pilotAbgelaufen) {
      handlungenListe.push({
        id: `pilot-abgelaufen-${exportTextBereinigen(aus.pilotAbgelaufen.id)}`,
        art: "pilot_abgelaufen",
        titel: `Abgelaufene Pilotphase prüfen (${exportTextBereinigen(aus.pilotAbgelaufen.kundeName)})`,
        hinweis: `Pilotende: ${aus.pilotAbgelaufen.pilotEnde} (keine automatische Umwandlung)`,
        dringend: true,
        ...(aus.pilotAbgelaufen.vertragsId ? { vertragsId: exportTextBereinigen(aus.pilotAbgelaufen.vertragsId) } : {}),
        ...(aus.pilotAbgelaufen.mandantId ? { mandantId: exportTextBereinigen(aus.pilotAbgelaufen.mandantId) } : {}),
      });
    }
  }
  pilotListe.sort((a, b) => a.pilotEnde.localeCompare(b.pilotEnde) || a.id.localeCompare(b.id));
  const arrBig = mrrBig * 12n;

  /* 2. Fakturierter Umsatz im Zeitraum (ohne Entwürfe/Testrechnungen, abzgl. Stornos/Gutschriften) */
  const echteRechnungen = rechnungen.filter((r) => (
    r && r.istEntwurf !== true && r.istTestrechnung !== true && waehrungPruefen(r.waehrung)
  ));
  const rechnungenById = new Map(echteRechnungen.map((r) => [r.id, r]));
  let fakturiertNettoBig = 0n;
  let fakturiertBruttoBig = 0n;
  const monatsMap = new Map(
    monateZwischen(zeitraumVon, zeitraumBis).map((monat) => [
      monat,
      { fakturiertNetto: 0n, fakturiertBrutto: 0n, korrekturBrutto: 0n, eingegangen: 0n },
    ]),
  );

  for (const r of echteRechnungen) {
    if (!imZeitraum(r.ausgestelltAm, zeitraumVon, zeitraumBis)) continue;
    const netto = zuBigIntCent(r.nettoCent ?? r.bruttoCent);
    const brutto = zuBigIntCent(r.bruttoCent);
    fakturiertNettoBig += netto;
    fakturiertBruttoBig += brutto;
    const m = monatsMap.get(r.ausgestelltAm.slice(0, 7));
    if (m) {
      m.fakturiertNetto += netto;
      m.fakturiertBrutto += brutto;
    }
  }
  const echteKorrekturen = korrekturBelege.filter((kb) => {
    if (!kb || !rechnungenById.has(kb.ursprungsRechnungId)) return false;
    return waehrungPruefen(kb.waehrung ?? rechnungenById.get(kb.ursprungsRechnungId).waehrung);
  });
  for (const kb of echteKorrekturen) {
    if (!imZeitraum(kb.datum, zeitraumVon, zeitraumBis)) continue;
    const kNetto = -absBigInt(kb.betragNettoCent);
    const kBrutto = -absBigInt(kb.betragBruttoCent);
    fakturiertNettoBig += kNetto;
    fakturiertBruttoBig += kBrutto;
    const m = monatsMap.get(kb.datum.slice(0, 7));
    if (m) {
      m.fakturiertNetto += kNetto;
      m.fakturiertBrutto += kBrutto;
      m.korrekturBrutto += kBrutto;
    }
  }

  /* 3. Tatsächlicher Zahlungseingang im Zeitraum (Cash Basis) */
  const echteBuchungen = buchungen.filter((b) => {
    if (!b || !rechnungenById.has(b.rechnungId)) return false;
    return waehrungPruefen(b.waehrung ?? rechnungenById.get(b.rechnungId).waehrung);
  });
  const ausgabeWaehrung = erkannteWaehrung || "EUR";
  let eingegangenBig = 0n;
  let fehlgeschlageneAbbuchungen = 0;
  for (const b of echteBuchungen) {
    if (!imZeitraum(b.datum, zeitraumVon, zeitraumBis)) continue;
    const betrag = zuBigIntCent(b.betragCent);
    const m = monatsMap.get(b.datum.slice(0, 7));
    if (b.art === "zahlung") {
      eingegangenBig += betrag;
      if (m) m.eingegangen += betrag;
    } else if (b.art === "erstattung") {
      eingegangenBig -= betrag;
      if (m) m.eingegangen -= betrag;
    } else if (b.art === "ruecklastschrift") {
      eingegangenBig -= betrag;
      fehlgeschlageneAbbuchungen += 1;
      if (m) m.eingegangen -= betrag;
      const rech = rechnungenById.get(b.rechnungId);
      const rechNr = exportTextBereinigen(b.rechnungsNummer || rech?.rechnungsNummer || b.rechnungId);
      const mand = exportTextBereinigen(b.mandantId || rech?.mandantId || "");
      handlungenListe.push({
        id: `ruecklastschrift-${exportTextBereinigen(b.id || b.ereignisId || `${b.rechnungId}-${b.datum}-${fehlgeschlageneAbbuchungen}`)}`,
        art: "ruecklastschrift",
        titel: `Rücklastschrift prüfen ${rechNr}`,
        hinweis: `Betrag: ${centZuKommaEuro(absBigInt(betrag))} ${ausgabeWaehrung} · Datum: ${b.datum}${mand ? ` (${mand})` : ""}`,
        dringend: true,
        rechnungId: exportTextBereinigen(b.rechnungId),
        mandantId: mand,
      });
    }
  }

  /* 4. Forderungen zum Stichtag */
  const zustandBasis = {
    rechnungen: echteRechnungen,
    korrekturBelege: echteKorrekturen,
    buchungen: echteBuchungen,
    mahnverlauf: zustand ? zustand.mahnverlauf : [],
    ereignisIds: zustand ? zustand.ereignisIds : [],
    audit: [],
  };
  const op = offenePostenBerechnen(zustandBasis, { stichtag, verzugAuswertenFn });
  const offeneForderungenAnzahl = op.posten.length;
  let ueberfaelligAnzahl = 0;
  for (const p of op.posten) {
    const rechNr = exportTextBereinigen(p.rechnungsNummer || p.rechnungId);
    const mand = exportTextBereinigen(p.mandantId || "");
    if (p.tageUeberfaellig > 0) {
      ueberfaelligAnzahl += 1;
      handlungenListe.push({
        id: `ueberfaellig-${exportTextBereinigen(p.rechnungId)}`,
        art: "ueberfaellig",
        titel: `Überfällige Forderung ${rechNr}`,
        hinweis: `${p.tageUeberfaellig} Tage überfällig · ${centZuKommaEuro(p.offenerSaldoCent)} ${ausgabeWaehrung}${mand ? ` (${mand})` : ""}`,
        dringend: p.tageUeberfaellig >= 14,
        rechnungId: exportTextBereinigen(p.rechnungId),
        mandantId: mand,
      });
    }
    if (p.stoppGrund === "in_klaerung") {
      handlungenListe.push({
        id: `klaerung-${exportTextBereinigen(p.rechnungId)}`,
        art: "in_klaerung",
        titel: `Rechnung in Klärung ${rechNr}`,
        hinweis: `Mahnung gestoppt · ${centZuKommaEuro(p.offenerSaldoCent)} ${ausgabeWaehrung}${mand ? ` (${mand})` : ""}`,
        dringend: false,
        rechnungId: exportTextBereinigen(p.rechnungId),
        mandantId: mand,
      });
    }
  }
  handlungenListe.sort((a, b) => Number(b.dringend) - Number(a.dringend) || a.art.localeCompare(b.art) || a.id.localeCompare(b.id));

  const umsatzEntwicklungMonate = [...monatsMap.entries()].map(([monat, w]) => tief({
    monat,
    fakturiertNettoCent: ausBigIntCent(w.fakturiertNetto),
    fakturiertBruttoCent: ausBigIntCent(w.fakturiertBrutto),
    korrekturBruttoCent: ausBigIntCent(w.korrekturBrutto),
    eingegangenCent: ausBigIntCent(w.eingegangen),
  }));

  return tief(auditDetailsBereinigen({
    waehrung: ausgabeWaehrung,
    zeitraumVon,
    zeitraumBis,
    stichtag,
    vertragsprognose: {
      mrrCent: ausBigIntCent(mrrBig),
      arrCent: ausBigIntCent(arrBig),
      prognose12MonateCent: ausBigIntCent(arrBig),
    },
    fakturiert: {
      fakturiertNettoCent: ausBigIntCent(fakturiertNettoBig),
      fakturiertBruttoCent: ausBigIntCent(fakturiertBruttoBig),
    },
    zahlungseingang: {
      eingegangenCent: ausBigIntCent(eingegangenBig),
      offeneForderungenAnzahl,
      ueberfaelligeForderungenAnzahl: ueberfaelligAnzahl,
      fehlgeschlageneAbbuchungenAnzahl: fehlgeschlageneAbbuchungen,
    },
    forderungen: {
      offenCent: op.summeOffenCent,
      ueberfaelligCent: op.summeUeberfaelligCent,
      offeneForderungenAnzahl,
      ueberfaelligeForderungenAnzahl: ueberfaelligAnzahl,
    },
    mrrCent: ausBigIntCent(mrrBig),
    arrCent: ausBigIntCent(arrBig),
    prognose12MonateCent: ausBigIntCent(arrBig),
    fakturiertNettoCent: ausBigIntCent(fakturiertNettoBig),
    fakturiertBruttoCent: ausBigIntCent(fakturiertBruttoBig),
    eingegangenCent: ausBigIntCent(eingegangenBig),
    offenCent: op.summeOffenCent,
    ueberfaelligCent: op.summeUeberfaelligCent,
    offeneForderungenAnzahl,
    ueberfaelligeForderungenAnzahl: ueberfaelligAnzahl,
    fehlgeschlageneAbbuchungenAnzahl: fehlgeschlageneAbbuchungen,
    aktiveVertraege,
    neukunden,
    kuendigungen,
    auslaufendePiloten,
    fehlgeschlageneAbbuchungen,
    offeneAktionen: handlungenListe.length,
    pilotListe,
    handlungenListe,
    umsatzEntwicklungMonate,
  }));
}

function spaltenUndZeilen(art, zustand, { zeitraumVon, zeitraumBis, stichtag, waehrung = null, verzugAuswertenFn }) {
  const zielWaehrung = waehrung !== null && waehrung !== undefined ? waehrungCode(waehrung) : null;
  if (waehrung !== null && waehrung !== undefined && !zielWaehrung) {
    throw new Error("WAEHRUNG_UNGUELTIG");
  }
  const echteRechnungen = zustand.rechnungen.filter((r) => (
    r && !r.istEntwurf && !r.istTestrechnung
    && (!zielWaehrung || waehrungCode(r.waehrung ?? "EUR") === zielWaehrung)
  ));
  const rechnungenById = new Map(echteRechnungen.map((r) => [r.id, r]));

  if (art === "rechnungsjournal") {
    const spalten = ["Belegart", "Belegnummer", "Ursprungsnummer", "Mandant", "Datum", "Netto_Cent", "Brutto_Cent", "Waehrung", "Hinweis"];
    const zeilen = [];
    for (const r of echteRechnungen) {
      if (!imZeitraum(r.ausgestelltAm, zeitraumVon, zeitraumBis)) continue;
      zeilen.push([
        "Rechnung",
        exportTextBereinigen(r.rechnungsNummer),
        "",
        exportTextBereinigen(r.mandantId),
        r.ausgestelltAm,
        r.nettoCent,
        r.bruttoCent,
        r.waehrung,
        "",
      ]);
    }
    for (const kb of zustand.korrekturBelege) {
      if (!kb || !rechnungenById.has(kb.ursprungsRechnungId)) continue;
      if (!imZeitraum(kb.datum, zeitraumVon, zeitraumBis)) continue;
      zeilen.push([
        kb.art,
        exportTextBereinigen(kb.korrekturNummer),
        exportTextBereinigen(kb.ursprungsNummer),
        exportTextBereinigen(kb.mandantId),
        kb.datum,
        kb.betragNettoCent,
        kb.betragBruttoCent,
        kb.waehrung,
        exportTextBereinigen(kb.grund),
      ]);
    }
    return { spalten, zeilen };
  }

  if (art === "zahlungsjournal") {
    const spalten = ["BuchungsId", "EreignisId", "Art", "Quelle", "Rechnungsnummer", "Mandant", "Datum", "Betrag_Cent", "Waehrung", "Referenz"];
    const zeilen = zustand.buchungen
      .filter((b) => b && rechnungenById.has(b.rechnungId) && imZeitraum(b.datum, zeitraumVon, zeitraumBis))
      .map((b) => [
        exportTextBereinigen(b.id),
        exportTextBereinigen(b.ereignisId),
        b.art,
        b.quelle,
        exportTextBereinigen(b.rechnungsNummer),
        exportTextBereinigen(b.mandantId),
        b.datum,
        b.betragCent,
        b.waehrung,
        exportTextBereinigen(b.referenz),
      ]);
    return { spalten, zeilen };
  }

  if (art === "offene_posten") {
    const op = offenePostenBerechnen(zustand, { stichtag, verzugAuswertenFn });
    const spalten = ["Rechnungsnummer", "Mandant", "FaelligAm", "Status", "OffenerSaldo_Cent", "Waehrung", "TageUeberfaellig", "MahnungGestoppt", "Mahngebuehr_Cent"];
    const zeilen = op.posten
      .filter((p) => rechnungenById.has(p.rechnungId))
      .map((p) => {
        const orig = rechnungenById.get(p.rechnungId);
        return [
          exportTextBereinigen(p.rechnungsNummer),
          exportTextBereinigen(p.mandantId),
          p.faelligAm,
          p.status,
          p.offenerSaldoCent,
          orig.waehrung,
          p.tageUeberfaellig,
          p.mahnungGestoppt ? "ja" : "nein",
          p.mahngebuehrCent,
        ];
      });
    return { spalten, zeilen };
  }

  const kpis = betreiberKpisBerechnen({ zustand, zeitraumVon, zeitraumBis, stichtag, waehrung, verzugAuswertenFn });
  const spalten = ["Monat", "FakturiertNetto_Cent", "FakturiertBrutto_Cent", "KorrekturBrutto_Cent", "Eingegangen_Cent", "Waehrung"];
  const zeilen = kpis.umsatzEntwicklungMonate.map((m) => [
    m.monat,
    m.fakturiertNettoCent,
    m.fakturiertBruttoCent,
    m.korrekturBruttoCent,
    m.eingegangenCent,
    kpis.waehrung,
  ]);
  if (art === "jahresauswertung") {
    const korrekturSumme = kpis.umsatzEntwicklungMonate.reduce((s, m) => s + zuBigIntCent(m.korrekturBruttoCent), 0n);
    zeilen.push([
      "SUMME",
      kpis.fakturiertNettoCent,
      kpis.fakturiertBruttoCent,
      ausBigIntCent(korrekturSumme),
      kpis.eingegangenCent,
      kpis.waehrung,
    ]);
  }
  return { spalten, zeilen };
}

function csvBauen(spalten, zeilen) {
  const linien = [spalten.map(csvZelle).join(";")];
  for (const z of zeilen) linien.push(z.map(csvZelle).join(";"));
  return `\uFEFF${linien.join("\r\n")}\r\n`;
}

function datevExtfBauen(art, spalten, zeilen, { zeitraumVon, zeitraumBis, erstellungsDatum, betreiberMeta = {} }) {
  if (DATEV_AGGREGAT_ARTEN.has(art)) {
    throw new Error("DATEV_AGGREGAT_NICHT_ERLAUBT");
  }
  const idxWaehrung = spalten.indexOf("Waehrung");
  if (idxWaehrung < 0) throw new Error("DATEV_WAEHRUNG_SPALTE_FEHLT");
  for (const z of zeilen) {
    const code = waehrungCode(z[idxWaehrung]);
    if (code !== "EUR") throw new Error("DATEV_NUR_EUR_UNTERSTUETZT");
  }

  const von = zeitraumVon.replace(/-/g, "");
  const bis = zeitraumBis.replace(/-/g, "");
  const erstellt = `${String(erstellungsDatum || zeitraumBis).replace(/-/g, "")}000000000`;
  const beraterNr = Number.isInteger(betreiberMeta.beraterNr) ? betreiberMeta.beraterNr : 0;
  const mandantenNr = Number.isInteger(betreiberMeta.mandantenNr) ? betreiberMeta.mandantenNr : 0;
  const sachkontenLaenge = Number.isInteger(betreiberMeta.sachkontenLaenge) ? betreiberMeta.sachkontenLaenge : 4;
  const erloesKonto = Number.isInteger(betreiberMeta.erloesKonto) ? betreiberMeta.erloesKonto : 8400;
  const debitorKonto = Number.isInteger(betreiberMeta.debitorKonto) ? betreiberMeta.debitorKonto : 10000;
  const bezeichnung = csvFormelNeutralisieren(`CENTRIC ${art} (nicht zertifiziert)`);

  const extfKopf = [
    '"EXTF"',
    "700",
    "21",
    '"Buchungsstapel"',
    "13",
    erstellt,
    "",
    '"RE"',
    '"CENTRIC"',
    "",
    String(beraterNr),
    String(mandantenNr),
    von,
    String(sachkontenLaenge),
    von,
    bis,
    `"${bezeichnung.replace(/"/g, '""')}"`,
    '""',
    "1",
    "0",
    "0",
    '"EUR"',
  ].join(";");

  const extfSpalten = [
    '"Umsatz (ohne Soll/Haben-Kz)"',
    '"Soll/Haben-Kennzeichen"',
    '"WKZ Umsatz"',
    '"Konto"',
    '"Gegenkonto (ohne BU-Schlüssel)"',
    '"Belegdatum"',
    '"Belegfeld 1"',
    '"Buchungstext"',
  ].join(";");

  const idxArt = spalten.indexOf("Art");
  const idxDatum = spalten.indexOf("Datum") >= 0 ? spalten.indexOf("Datum") : spalten.indexOf("FaelligAm");
  const idxBetrag = spalten.findIndex((s) => s.includes("Brutto_Cent") || s.includes("Betrag_Cent") || s.includes("OffenerSaldo_Cent"));
  const idxNr = spalten.findIndex((s) => s.includes("nummer") || s.includes("Nummer") || s === "BuchungsId" || s === "Monat");
  const idxMandant = spalten.indexOf("Mandant");

  const datenZeilen = [];
  for (const z of zeilen) {
    const betragCent = idxBetrag >= 0 ? zuBigIntCent(z[idxBetrag]) : 0n;
    if (betragCent === 0n) continue;
    const datumIso = idxDatum >= 0 ? String(z[idxDatum] || zeitraumBis) : zeitraumBis;
    const belegdatum = `${datumIso.slice(8, 10)}${datumIso.slice(5, 7)}`;
    const buchungsArt = idxArt >= 0 ? String(z[idxArt] || "") : "";
    const istGegenbuchung = betragCent < 0n
      || (art === "zahlungsjournal" && (buchungsArt === "erstattung" || buchungsArt === "ruecklastschrift"));
    const sollHaben = istGegenbuchung ? "H" : "S";
    const belegfeld = csvFormelNeutralisieren(idxNr >= 0 ? z[idxNr] : art).slice(0, 36);
    const buchungstext = csvFormelNeutralisieren(
      idxMandant >= 0 ? `${z[0]} ${z[idxMandant]}` : `${art} ${belegfeld}`,
    ).slice(0, 60);
    const wkz = waehrungCode(z[idxWaehrung]);
    datenZeilen.push([
      centZuAbsKommaEuro(betragCent),
      `"${sollHaben}"`,
      `"${wkz}"`,
      String(debitorKonto),
      String(erloesKonto),
      belegdatum,
      csvZelle(belegfeld),
      csvZelle(buchungstext),
    ].join(";"));
  }

  return {
    csv: `\uFEFF${[extfKopf, extfSpalten, ...datenZeilen].join("\r\n")}\r\n`,
    zeilenAnzahl: datenZeilen.length,
  };
}

function spaltenNameExcel(index) {
  let n = index + 1;
  let aus = "";
  while (n > 0) {
    const rest = (n - 1) % 26;
    aus = String.fromCharCode(65 + rest) + aus;
    n = Math.floor((n - 1) / 26);
  }
  return aus;
}

function xlsxSheetXml(spalten, zeilen) {
  const alle = [spalten, ...zeilen];
  const rowsXml = alle.map((zeile, rIdx) => {
    const rowNr = rIdx + 1;
    const cellsXml = zeile.map((wert, cIdx) => {
      const ref = `${spaltenNameExcel(cIdx)}${rowNr}`;
      if (typeof wert === "number") {
        return Number.isFinite(wert) ? `<c r="${ref}"><v>${wert}</v></c>` : `<c r="${ref}"/>`;
      }
      const sicher = csvFormelNeutralisieren(wert);
      return `<c r="${ref}" t="inlineStr"><is><t xml:space="preserve">${xmlEscapen(sicher)}</t></is></c>`;
    }).join("");
    return `<row r="${rowNr}">${cellsXml}</row>`;
  }).join("");
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>`
    + `<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">`
    + `<sheetData>${rowsXml}</sheetData></worksheet>`;
}

/**
 * Erzeugt ein echtes, standardkonformes PKZIP-Archiv (DEFLATE via `node:zlib`,
 * CRC32 via `node:zlib`). Weist Pfad-Traversal und doppelte Namen fail-closed ab.
 * @param {Array<{ name: string, daten: string | Uint8Array | Buffer }>} dateien
 * @returns {Buffer}
 */
function zipBauen(dateien, { erlaubeOoxml = false } = {}) {
  if (!Array.isArray(dateien) || dateien.length === 0) {
    throw new TypeError("ZIP benötigt mindestens eine Datei.");
  }
  if (dateien.length > ZIP32_MAX_EINTRAEGE) {
    throw new RangeError("ZIP32-Eintragslimit überschritten.");
  }
  const ooxmlPfade = new Set([
    "[Content_Types].xml",
    "_rels/.rels",
    "xl/workbook.xml",
    "xl/_rels/workbook.xml.rels",
    "xl/styles.xml",
    "xl/worksheets/sheet1.xml",
  ]);
  const gesehen = new Set();
  const lokalTeile = [];
  const centralTeile = [];
  let offset = 0;

  for (const eintrag of dateien) {
    if (!eintrag || typeof eintrag.name !== "string") throw new TypeError("Dateiname fehlt.");
    const name = eintrag.name.trim();
    const istOoxml = erlaubeOoxml && ooxmlPfade.has(name);
    if (!istOoxml) {
      const teile = name.split("/");
      if (!teile.every((t) => ZIP_NAME_ERLAUBT_RE.test(t) && t !== ".." && t !== ".")) {
        throw new Error("Unsicherer ZIP-Dateipfad abgewiesen.");
      }
    }
    const nameSchluessel = name.toLowerCase();
    if (gesehen.has(nameSchluessel)) throw new Error("Doppelter Dateiname im ZIP-Archiv.");
    gesehen.add(nameSchluessel);

    const nameBuf = Buffer.from(name, "utf8");
    const roh = typeof eintrag.daten === "string"
      ? Buffer.from(eintrag.daten, "utf8")
      : Buffer.from(eintrag.daten);
    const pruefsumme = crc32(roh) >>> 0;
    const gepackt = deflateRawSync(roh);
    if (roh.length > ZIP32_MAX_GROESSE || gepackt.length > ZIP32_MAX_GROESSE || offset > ZIP32_MAX_GROESSE) {
      throw new RangeError("ZIP32-Größenlimit überschritten.");
    }

    const lokalKopf = Buffer.alloc(30);
    lokalKopf.writeUInt32LE(0x04034b50, 0);
    lokalKopf.writeUInt16LE(20, 4);
    lokalKopf.writeUInt16LE(0x0800, 6);
    lokalKopf.writeUInt16LE(8, 8);
    lokalKopf.writeUInt16LE(0, 10);
    lokalKopf.writeUInt16LE(0x599c, 12);
    lokalKopf.writeUInt32LE(pruefsumme, 14);
    lokalKopf.writeUInt32LE(gepackt.length, 18);
    lokalKopf.writeUInt32LE(roh.length, 22);
    lokalKopf.writeUInt16LE(nameBuf.length, 26);
    lokalKopf.writeUInt16LE(0, 28);
    lokalTeile.push(lokalKopf, nameBuf, gepackt);

    const cdKopf = Buffer.alloc(46);
    cdKopf.writeUInt32LE(0x02014b50, 0);
    cdKopf.writeUInt16LE(20, 4);
    cdKopf.writeUInt16LE(20, 6);
    cdKopf.writeUInt16LE(0x0800, 8);
    cdKopf.writeUInt16LE(8, 10);
    cdKopf.writeUInt16LE(0, 12);
    cdKopf.writeUInt16LE(0x599c, 14);
    cdKopf.writeUInt32LE(pruefsumme, 16);
    cdKopf.writeUInt32LE(gepackt.length, 20);
    cdKopf.writeUInt32LE(roh.length, 24);
    cdKopf.writeUInt16LE(nameBuf.length, 28);
    cdKopf.writeUInt16LE(0, 30);
    cdKopf.writeUInt16LE(0, 32);
    cdKopf.writeUInt16LE(0, 34);
    cdKopf.writeUInt16LE(0, 36);
    cdKopf.writeUInt32LE(0, 38);
    cdKopf.writeUInt32LE(offset, 42);
    centralTeile.push(cdKopf, nameBuf);

    offset += lokalKopf.length + nameBuf.length + gepackt.length;
  }

  const cdGroesse = centralTeile.reduce((s, b) => s + b.length, 0);
  if (cdGroesse > ZIP32_MAX_GROESSE || offset > ZIP32_MAX_GROESSE || offset + cdGroesse + 22 > ZIP32_MAX_GROESSE) {
    throw new RangeError("ZIP32-Archivlimit überschritten.");
  }
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(0, 4);
  eocd.writeUInt16LE(0, 6);
  eocd.writeUInt16LE(dateien.length, 8);
  eocd.writeUInt16LE(dateien.length, 10);
  eocd.writeUInt32LE(cdGroesse, 12);
  eocd.writeUInt32LE(offset, 16);
  eocd.writeUInt16LE(0, 20);

  return Buffer.concat([...lokalTeile, ...centralTeile, eocd]);
}

export const zipArchivErstellen = (dateien) => zipBauen(dateien, { erlaubeOoxml: false });

function xlsxBauen(sheetName, spalten, zeilen) {
  const sauberName = xmlEscapen(String(sheetName).replace(/[\\/*?:[\]]/g, "_").slice(0, 31) || "Export");
  const dateien = [
    {
      name: "[Content_Types].xml",
      daten: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>`
        + `<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">`
        + `<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>`
        + `<Default Extension="xml" ContentType="application/xml"/>`
        + `<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>`
        + `<Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`
        + `<Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>`
        + `</Types>`,
    },
    {
      name: "_rels/.rels",
      daten: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>`
        + `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">`
        + `<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/>`
        + `</Relationships>`,
    },
    {
      name: "xl/workbook.xml",
      daten: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>`
        + `<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">`
        + `<sheets><sheet name="${sauberName}" sheetId="1" r:id="rId1"/></sheets></workbook>`,
    },
    {
      name: "xl/_rels/workbook.xml.rels",
      daten: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>`
        + `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">`
        + `<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/>`
        + `<Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>`
        + `</Relationships>`,
    },
    {
      name: "xl/styles.xml",
      daten: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>`
        + `<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">`
        + `<fonts count="1"><font><sz val="11"/><name val="Calibri"/></font></fonts>`
        + `<fills count="1"><fill><patternFill patternType="none"/></fill></fills>`
        + `<borders count="1"><border/></borders>`
        + `<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>`
        + `<cellXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/></cellXfs>`
        + `</styleSheet>`,
    },
    {
      name: "xl/worksheets/sheet1.xml",
      daten: xlsxSheetXml(spalten, zeilen),
    },
  ];
  return zipBauen(dateien, { erlaubeOoxml: true });
}

/**
 * Erzeugt Buchhaltungsexporte (`rechnungsjournal`, `zahlungsjournal`,
 * `offene_posten`, `monatsauswertung`, `jahresauswertung`) in `csv`,
 * `datev_extf`, `xlsx` oder `zip` (enthält CSV + DATEV EXTF + XLSX).
 */
export function exportErzeugen(eingabe) {
  if (!eingabe || typeof eingabe !== "object") throw new TypeError("Export-Optionen fehlen.");
  const {
    art,
    format,
    zustand,
    zeitraumVon,
    zeitraumBis,
    stichtag = zeitraumBis,
    erstellungsDatum = zeitraumBis,
    waehrung = null,
    betreiberMeta = {},
    verzugAuswertenFn = null,
  } = eingabe;

  if (!EXPORT_ARTEN.includes(art)) throw new Error("Unbekannte Exportart.");
  if (!EXPORT_FORMATE.includes(format)) throw new Error("Unbekanntes Exportformat.");
  if (format === "datev_extf" && DATEV_AGGREGAT_ARTEN.has(art)) {
    throw new Error("DATEV_AGGREGAT_NICHT_ERLAUBT");
  }
  if (!istIsoDatum(zeitraumVon) || !istIsoDatum(zeitraumBis) || zeitraumBis < zeitraumVon) {
    throw new TypeError("Ungültiger Exportzeitraum.");
  }
  if (!istIsoDatum(stichtag)) throw new TypeError("Ungültiger Stichtag.");

  const { spalten, zeilen } = spaltenUndZeilen(art, zustand, {
    zeitraumVon,
    zeitraumBis,
    stichtag,
    waehrung,
    verzugAuswertenFn,
  });
  const basisName = `centric-${art}-${zeitraumVon}-${zeitraumBis}`;

  if (format === "csv") {
    return {
      dateiname: `${basisName}.csv`,
      mime: "text/csv; charset=utf-8",
      daten: csvBauen(spalten, zeilen),
      hinweis: "UTF-8-BOM CSV (RFC 4180, Formel-Injection geschützt).",
      zeilenAnzahl: zeilen.length,
    };
  }
  if (format === "datev_extf") {
    const datev = datevExtfBauen(art, spalten, zeilen, { zeitraumVon, zeitraumBis, erstellungsDatum, betreiberMeta });
    return {
      dateiname: `${basisName}-datev-extf.csv`,
      mime: "text/csv; charset=utf-8",
      daten: datev.csv,
      hinweis: DATEV_HINWEIS,
      zeilenAnzahl: datev.zeilenAnzahl,
    };
  }
  if (format === "xlsx") {
    return {
      dateiname: `${basisName}.xlsx`,
      mime: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      daten: xlsxBauen(art, spalten, zeilen),
      hinweis: "XLSX-Arbeitsmappe (Inline-Strings XML-escaped, ohne externe Abhängigkeiten).",
      zeilenAnzahl: zeilen.length,
    };
  }

  const csvBuf = Buffer.from(csvBauen(spalten, zeilen), "utf8");
  const xlsxBuf = xlsxBauen(art, spalten, zeilen);
  const paketDateien = [
    { name: `${basisName}.csv`, daten: csvBuf },
    { name: `${basisName}.xlsx`, daten: xlsxBuf },
  ];
  if (!DATEV_AGGREGAT_ARTEN.has(art)) {
    const datev = datevExtfBauen(art, spalten, zeilen, { zeitraumVon, zeitraumBis, erstellungsDatum, betreiberMeta });
    paketDateien.push({ name: `${basisName}-datev-extf.csv`, daten: Buffer.from(datev.csv, "utf8") });
  }
  const metaJson = JSON.stringify(auditDetailsBereinigen({
    art,
    zeitraumVon,
    zeitraumBis,
    stichtag,
    zeilenAnzahl: zeilen.length,
    enthaeltDatevExtf: !DATEV_AGGREGAT_ARTEN.has(art),
    hinweis: DATEV_HINWEIS,
  }), null, 2);
  paketDateien.push({ name: "meta.json", daten: metaJson });

  return {
    dateiname: `${basisName}-paket.zip`,
    mime: "application/zip",
    daten: zipArchivErstellen(paketDateien),
    hinweis: DATEV_AGGREGAT_ARTEN.has(art)
      ? "ZIP-Belegpaket (CSV, XLSX, meta.json; ohne DATEV EXTF für Aggregatberichte)."
      : "ZIP-Belegpaket (CSV, DATEV EXTF, XLSX, meta.json).",
    zeilenAnzahl: zeilen.length,
  };
}

export { centZuKommaEuro };
