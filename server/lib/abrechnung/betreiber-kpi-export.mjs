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
import {
  istIsoDatum,
  zuBigIntCent,
  ausBigIntCent,
  tageZwischen,
  offenePostenBerechnen,
} from "./korrektur-mahnwesen.mjs";

export const EXPORT_ARTEN = Object.freeze([
  "rechnungsjournal",
  "zahlungsjournal",
  "offene_posten",
  "monatsauswertung",
  "jahresauswertung",
]);
export const EXPORT_FORMATE = Object.freeze(["csv", "datev_extf", "xlsx", "zip"]);
export const DATEV_HINWEIS = "DATEV-kompatibles EXTF-CSV-Format (nicht DATEV-zertifiziert; vor Import durch Steuerberatung prüfen).";

const FORMEL_ROH_RE = /^[=+\-@\t\r\n]/;
const FORMEL_GETRIMMT_RE = /^[=+\-@]/;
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
  const gefaehrlich = FORMEL_ROH_RE.test(roh) || FORMEL_GETRIMMT_RE.test(roh.trimStart());
  const text = roh.replace(/\r\n/g, " ").replace(/[\r\n]/g, " ");
  return gefaehrlich ? `'${text}` : text;
}

function csvZelle(wert) {
  if (typeof wert === "number" && Number.isFinite(wert)) return String(wert);
  const sicher = csvFormelNeutralisieren(wert);
  if (/[;"\n\r]/.test(sicher)) return `"${sicher.replace(/"/g, '""')}"`;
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
    throw new TypeError("Ungültige Filterwährung.");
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

  for (const v of vertraege) {
    if (!v || typeof v !== "object") continue;
    const aktiv = v.status === "aktiv" && (!v.gekuendigtZum || v.gekuendigtZum > stichtag);
    if (aktiv) {
      aktiveVertraege += 1;
      if (v.istPilot !== true && Number.isSafeInteger(v.monatspreisNettoCent) && v.monatspreisNettoCent >= 0) {
        if (waehrungPruefen(v.waehrung)) mrrBig += BigInt(v.monatspreisNettoCent);
      }
    }
    if (imZeitraum(v.beginnAm, zeitraumVon, zeitraumBis)) neukunden += 1;
    if (imZeitraum(v.gekuendigtAm, zeitraumVon, zeitraumBis)) kuendigungen += 1;
    if (v.istPilot === true && istIsoDatum(v.pilotEndetAm)) {
      const rest = tageZwischen(stichtag, v.pilotEndetAm);
      if (rest !== null && rest >= 0 && rest <= 30) auslaufendePiloten += 1;
    }
  }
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
  const inKlaerungAnzahl = op.posten.filter((p) => p.stoppGrund === "in_klaerung").length;
  const ueberfaelligAnzahl = op.posten.filter((p) => p.tageUeberfaellig > 0).length;

  const umsatzEntwicklungMonate = [...monatsMap.entries()].map(([monat, w]) => tief({
    monat,
    fakturiertNettoCent: ausBigIntCent(w.fakturiertNetto),
    fakturiertBruttoCent: ausBigIntCent(w.fakturiertBrutto),
    korrekturBruttoCent: ausBigIntCent(w.korrekturBrutto),
    eingegangenCent: ausBigIntCent(w.eingegangen),
  }));

  return tief(auditDetailsBereinigen({
    waehrung: erkannteWaehrung || "EUR",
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
    },
    forderungen: {
      offenCent: op.summeOffenCent,
      ueberfaelligCent: op.summeUeberfaelligCent,
    },
    mrrCent: ausBigIntCent(mrrBig),
    arrCent: ausBigIntCent(arrBig),
    prognose12MonateCent: ausBigIntCent(arrBig),
    fakturiertNettoCent: ausBigIntCent(fakturiertNettoBig),
    fakturiertBruttoCent: ausBigIntCent(fakturiertBruttoBig),
    eingegangenCent: ausBigIntCent(eingegangenBig),
    offenCent: op.summeOffenCent,
    ueberfaelligCent: op.summeUeberfaelligCent,
    aktiveVertraege,
    neukunden,
    kuendigungen,
    auslaufendePiloten,
    fehlgeschlageneAbbuchungen,
    offeneAktionen: ueberfaelligAnzahl + inKlaerungAnzahl + fehlgeschlageneAbbuchungen,
    umsatzEntwicklungMonate,
  }));
}

function spaltenUndZeilen(art, zustand, { zeitraumVon, zeitraumBis, stichtag, waehrung = null, verzugAuswertenFn }) {
  const echteRechnungen = zustand.rechnungen.filter((r) => r && !r.istEntwurf && !r.istTestrechnung);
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
    `"${bezeichnung}"`,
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

  const datenZeilen = zeilen.map((z) => {
    const idxDatum = spalten.indexOf("Datum");
    const idxBetrag = spalten.findIndex((s) => s.includes("Brutto_Cent") || s.includes("Betrag_Cent") || s.includes("OffenerSaldo_Cent"));
    const idxNr = spalten.findIndex((s) => s.includes("nummer") || s.includes("Nummer") || s === "BuchungsId" || s === "Monat");
    const idxMandant = spalten.indexOf("Mandant");
    const datumIso = idxDatum >= 0 ? String(z[idxDatum] || zeitraumBis) : zeitraumBis;
    const belegdatum = `${datumIso.slice(8, 10)}${datumIso.slice(5, 7)}`;
    const betragCent = idxBetrag >= 0 ? zuBigIntCent(z[idxBetrag]) : 0n;
    const sollHaben = betragCent < 0n ? "H" : "S";
    const belegfeld = csvFormelNeutralisieren(idxNr >= 0 ? z[idxNr] : art).slice(0, 36);
    const buchungstext = csvFormelNeutralisieren(
      idxMandant >= 0 ? `${z[0]} ${z[idxMandant]}` : `${art} ${belegfeld}`,
    ).slice(0, 60);
    const wkz = waehrungCode(z[idxWaehrung]);
    return [
      centZuAbsKommaEuro(betragCent),
      `"${sollHaben}"`,
      `"${wkz}"`,
      String(debitorKonto),
      String(erloesKonto),
      belegdatum,
      csvZelle(belegfeld),
      csvZelle(buchungstext),
    ].join(";");
  });

  return `\uFEFF${[extfKopf, extfSpalten, ...datenZeilen].join("\r\n")}\r\n`;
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
      if (typeof wert === "number" && Number.isFinite(wert)) {
        return `<c r="${ref}"><v>${wert}</v></c>`;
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
    if (gesehen.has(name)) throw new Error("Doppelter Dateiname im ZIP-Archiv.");
    gesehen.add(name);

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
  if (cdGroesse > ZIP32_MAX_GROESSE || offset > ZIP32_MAX_GROESSE) {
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
    return {
      dateiname: `${basisName}-datev-extf.csv`,
      mime: "text/csv; charset=utf-8",
      daten: datevExtfBauen(art, spalten, zeilen, { zeitraumVon, zeitraumBis, erstellungsDatum, betreiberMeta }),
      hinweis: DATEV_HINWEIS,
      zeilenAnzahl: zeilen.length,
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
    const datevBuf = Buffer.from(
      datevExtfBauen(art, spalten, zeilen, { zeitraumVon, zeitraumBis, erstellungsDatum, betreiberMeta }),
      "utf8",
    );
    paketDateien.push({ name: `${basisName}-datev-extf.csv`, daten: datevBuf });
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
