/* ==========================================================================
   WR-06: KORREKTUREN, ZAHLUNGSSTATUS, OFFENE POSTEN & MAHNWESEN

   Reines, unveränderliches Buchungs- und Mahnmodul ohne Netz, ohne externe
   Abhängigkeiten, ohne Dateizugriff und ohne Import von `zahlungsverzug`
   (ein optionales `verzugAuswertenFn` kann vom Aufrufer injiziert werden).

   Invarianten:
   - `AUTO_MAHNUNG_LIVE_FREIGEGEBEN` ist fest `false` (kein automatischer
     Versand, keine Eskalation ohne explizite Freigabe).
   - Ausgestellte Rechnungen werden NIEMALS überschrieben oder verändert:
     Storno, Teilkorrektur und Gutschrift erzeugen unveränderliche Belege
     mit `ursprungsRechnungId`, `ursprungsNummer` und Pflichtgrund (>= 10 Z.).
   - Alle Betragsrechnungen erfolgen exakt in Ganzzahl-Cent mit `BigInt`.
   - Standard-Mahngebühr ist `0` Cent (keine erfundenen Gebühren).
   - Doppelbuchungen werden über `ereignisId` fail-closed abgewiesen.
   - Protokolle/Audits laufen durch `auditDetailsBereinigen` (0 PII/IBAN).
   ========================================================================== */

import { auditDetailsBereinigen, RUECKLASTSCHRIFT_R_CODES } from "../zahlungsadapter.mjs";
import { autoMahnungLiveFreigegeben, pruefeAutoMahnungLive } from "./abrechnung-freigaben.mjs";

/** Rückwärtskompatible Default-Konstante (`false`). Maßgeblich zur Laufzeit ist `betreiber-freigaben.mjs`. */
export const AUTO_MAHNUNG_LIVE_FREIGEGEBEN = false;
export const ZAHLUNGSZIEL_STANDARD_TAGE = 14;
export const KULANZ_TAGE = 14;
export const KORREKTUR_GRUND_MIN_ZEICHEN = 10;

export const ZAHLUNG_STATUS = Object.freeze([
  "offen",
  "teilbezahlt",
  "bezahlt",
  "ueberfaellig",
  "storniert",
  "erstattet",
  "ruecklastschrift",
]);

export const KORREKTUR_ARTEN = Object.freeze(["storno", "teilkorrektur", "gutschrift"]);

export const STANDARD_MAHNSTUFEN = Object.freeze([
  Object.freeze({ stufe: 0, schluessel: "info", tagNachFaelligkeit: 0, mahngebuehrCent: 0 }),
  Object.freeze({ stufe: 1, schluessel: "erinnerung_1", tagNachFaelligkeit: 3, mahngebuehrCent: 0 }),
  Object.freeze({ stufe: 2, schluessel: "erinnerung_2", tagNachFaelligkeit: 7, mahngebuehrCent: 0 }),
  Object.freeze({ stufe: 3, schluessel: "lesen_export_hinweis", tagNachFaelligkeit: 14, mahngebuehrCent: 0 }),
]);

const ISO_DATUM_RE = /^(\d{4})-(\d{2})-(\d{2})$/;
const BUCHUNGS_ARTEN = new Set(["zahlung", "erstattung", "ruecklastschrift", "gebuehren"]);
const BUCHUNGS_QUELLEN = new Set(["manuell", "auto"]);
const KANONISCHE_R_CODES = new Set(RUECKLASTSCHRIFT_R_CODES.filter((c) => c !== "sonstige"));
const STRITTIGE_R_CODES = new Set(["AG01", "MD01", "MD02", "MD06", "MD07", "MS02", "MS03", "SL01", "TM01", "sonstige"]);
const MAHNSTOPP_GRUND_MIN_ZEICHEN = 3;
const TAGE_MS = 86_400_000;

/**
 * Normalisiert einen SEPA-/ISO-20022-Rücklastschriftcode (`Rsn/Cd`) gegen alle
 * 22 kanonischen Codes in `RUECKLASTSCHRIFT_R_CODES`. Unbekannte oder
 * proprietäre Codes werden deterministisch auf `"sonstige"` abgebildet,
 * wobei `rohCode` unverändert erhalten bleibt.
 */
export function rCodeNormalisieren(rohCode) {
  const roh = typeof rohCode === "string" ? sauberText(rohCode, 40) : "";
  if (!roh) {
    return Object.freeze({ rCode: "sonstige", rCodeKategorie: "sonstige", rohCode: null, bekannt: false });
  }
  const upper = roh.toUpperCase();
  if (KANONISCHE_R_CODES.has(upper)) {
    return Object.freeze({ rCode: upper, rCodeKategorie: upper, rohCode: roh, bekannt: true });
  }
  if (upper === "SONSTIGE") {
    return Object.freeze({ rCode: "sonstige", rCodeKategorie: "sonstige", rohCode: roh, bekannt: true });
  }
  return Object.freeze({ rCode: "sonstige", rCodeKategorie: "sonstige", rohCode: roh, bekannt: false });
}

function gebuehrenDetailsBereinigen(details) {
  if (!Array.isArray(details) || details.length === 0) return [];
  const aus = [];
  for (const d of details.slice(0, 50)) {
    if (!d || typeof d !== "object") continue;
    const betragCent = Number.isSafeInteger(d.betragCent) && d.betragCent >= 0 ? d.betragCent : 0;
    const waehrung = typeof d.waehrung === "string" && /^[A-Z]{3}$/i.test(d.waehrung.trim())
      ? d.waehrung.trim().toUpperCase()
      : null;
    aus.push(auditDetailsBereinigen({
      ...(typeof d.art === "string" && d.art.trim() ? { art: sauberText(d.art, 80) } : {}),
      ...(typeof d.typ === "string" && d.typ.trim() ? { typ: sauberText(d.typ, 80) } : {}),
      betragCent,
      waehrung,
      ...(typeof d.hinweis === "string" && d.hinweis.trim() ? { hinweis: sauberText(d.hinweis, 200) } : {}),
    }));
  }
  return aus;
}

const tief = (wert) => {
  if (!wert || typeof wert !== "object") return wert;
  for (const v of Object.values(wert)) if (v && typeof v === "object") tief(v);
  return Object.freeze(wert);
};

export function istIsoDatum(wert) {
  if (typeof wert !== "string") return false;
  const m = ISO_DATUM_RE.exec(wert.trim());
  if (!m) return false;
  const jahr = Number(m[1]);
  const monat = Number(m[2]);
  const tag = Number(m[3]);
  const d = new Date(Date.UTC(jahr, monat - 1, tag));
  return d.getUTCFullYear() === jahr && d.getUTCMonth() === monat - 1 && d.getUTCDate() === tag;
}

function isoZuUtcMs(iso) {
  const m = ISO_DATUM_RE.exec(String(iso).trim());
  if (!m) return null;
  const jahr = Number(m[1]);
  const monat = Number(m[2]);
  const tag = Number(m[3]);
  const d = new Date(Date.UTC(jahr, monat - 1, tag));
  if (d.getUTCFullYear() !== jahr || d.getUTCMonth() !== monat - 1 || d.getUTCDate() !== tag) return null;
  return d.getTime();
}

export function tageAddieren(isoDatum, tage) {
  const ms = isoZuUtcMs(isoDatum);
  if (ms === null || !Number.isInteger(tage)) return null;
  return new Date(ms + tage * TAGE_MS).toISOString().slice(0, 10);
}

export function tageZwischen(vonIso, bisIso) {
  const a = isoZuUtcMs(vonIso);
  const b = isoZuUtcMs(bisIso);
  if (a === null || b === null) return null;
  return Math.round((b - a) / TAGE_MS);
}

export function faelligkeitBerechnen(ausgestelltAm, zahlungszielTage = ZAHLUNGSZIEL_STANDARD_TAGE) {
  const tage = Number.isInteger(zahlungszielTage) && zahlungszielTage >= 0 ? zahlungszielTage : ZAHLUNGSZIEL_STANDARD_TAGE;
  return tageAddieren(ausgestelltAm, tage);
}

export function zuBigIntCent(wert) {
  if (typeof wert === "bigint") return wert;
  if (typeof wert === "number" && Number.isSafeInteger(wert)) return BigInt(wert);
  throw new TypeError("Betrag muss eine sichere Ganzzahl in Cent sein.");
}

export function ausBigIntCent(wert) {
  if (typeof wert !== "bigint") throw new TypeError("Erwartet BigInt-Cent.");
  if (wert > BigInt(Number.MAX_SAFE_INTEGER) || wert < BigInt(Number.MIN_SAFE_INTEGER)) {
    throw new RangeError("Cent-Betrag überschreitet den sicheren Ganzzahlbereich.");
  }
  return Number(wert);
}

function sauberText(wert, max = 240) {
  if (typeof wert !== "string") return "";
  let aus = "";
  let leer = false;
  for (const ch of wert.trim()) {
    const cp = ch.codePointAt(0);
    if ((cp >= 0 && cp <= 0x1f) || cp === 0x7f) {
      if (!leer) {
        aus += " ";
        leer = true;
      }
    } else {
      aus += ch;
      leer = false;
    }
    if (aus.length >= max) break;
  }
  return aus.trim();
}

function waehrungPruefen(wert, { pflicht = false } = {}) {
  if (wert === undefined || wert === null) {
    if (pflicht) throw new TypeError("Währungscode fehlt.");
    return null;
  }
  if (typeof wert !== "string" || !/^[A-Z]{3}$/i.test(wert.trim())) {
    throw new TypeError("Ungültiger ISO-4217-Währungscode.");
  }
  return wert.trim().toUpperCase();
}

function mandantUndWaehrungPruefen(eingabe, rechnung) {
  if (eingabe.mandantId !== undefined && eingabe.mandantId !== null) {
    const mid = typeof eingabe.mandantId === "string" ? eingabe.mandantId.trim() : "";
    if (!mid || mid !== rechnung.mandantId) {
      return { ok: false, code: "MANDANT_KONFLIKT", fehler: "Mandant stimmt nicht mit der Rechnung überein." };
    }
  }
  if (eingabe.waehrung !== undefined && eingabe.waehrung !== null) {
    let w = null;
    try {
      w = waehrungPruefen(eingabe.waehrung, { pflicht: true });
    } catch {
      return { ok: false, code: "WAEHRUNG_ABWEICHEND", fehler: "Ungültiger Währungscode." };
    }
    if (w !== rechnung.waehrung) {
      return { ok: false, code: "WAEHRUNG_ABWEICHEND", fehler: "Währung stimmt nicht mit der Rechnung überein." };
    }
  }
  return { ok: true };
}

function positionenSicherKlonen(liste) {
  return liste.map((p) => {
    if (!p || typeof p !== "object" || Array.isArray(p)) return p;
    const kopie = {};
    for (const [k, v] of Object.entries(p)) {
      if (k === "__proto__" || k === "constructor" || k === "prototype") continue;
      kopie[k] = Array.isArray(v) ? [...v] : (v && typeof v === "object" ? { ...v } : v);
    }
    return kopie;
  });
}

function rechnungKlonen(r) {
  if (!r || typeof r !== "object" || !r.id || !r.mandantId || !r.rechnungsNummer) {
    throw new TypeError("Rechnung benötigt id, mandantId und rechnungsNummer.");
  }
  const bruttoCent = ausBigIntCent(zuBigIntCent(r.bruttoCent));
  const nettoCent = r.nettoCent !== undefined ? ausBigIntCent(zuBigIntCent(r.nettoCent)) : bruttoCent;
  if (bruttoCent < 0 || nettoCent < 0) throw new RangeError("Rechnungsbeträge dürfen nicht negativ sein.");
  if (!istIsoDatum(r.ausgestelltAm)) throw new TypeError("ausgestelltAm muss JJJJ-MM-TT sein.");
  const zahlungszielTage = Number.isInteger(r.zahlungszielTage) && r.zahlungszielTage >= 0
    ? r.zahlungszielTage
    : ZAHLUNGSZIEL_STANDARD_TAGE;
  const faelligAm = istIsoDatum(r.faelligAm) ? r.faelligAm : faelligkeitBerechnen(r.ausgestelltAm, zahlungszielTage);
  const waehrung = r.waehrung === undefined || r.waehrung === null
    ? "EUR"
    : waehrungPruefen(r.waehrung, { pflicht: true });
  const mandatsRef = sauberText(r.mandatsRef, 35);
  const endToEndId = sauberText(r.endToEndId, 35);
  const raum = sauberText(r.raum, 120);
  const mandantName = sauberText(r.mandantName, 200);
  const abrechnungsMonat = typeof r.abrechnungsMonat === "string" && /^\d{4}-(0[1-9]|1[0-2])$/.test(r.abrechnungsMonat.trim())
    ? r.abrechnungsMonat.trim()
    : "";
  const quelle = r.quelle === "bestand" || r.quelle === "abrechnung" ? r.quelle : "";
  const ustSatzKandidat = r.ustSatzProzent ?? r.ustSatz ?? r.mwstSatz ?? r.steuersatz;
  const ustSatzProzent = typeof ustSatzKandidat === "number" && Number.isFinite(ustSatzKandidat) && ustSatzKandidat >= 0 && ustSatzKandidat <= 100
    ? ustSatzKandidat
    : null;
  return tief({
    id: String(r.id),
    mandantId: String(r.mandantId),
    ...(mandantName ? { mandantName } : {}),
    ...(raum ? { raum } : {}),
    ...(abrechnungsMonat ? { abrechnungsMonat } : {}),
    ...(quelle ? { quelle } : {}),
    ...(r.vertragId !== undefined && r.vertragId !== null && r.vertragId !== "" ? { vertragId: String(r.vertragId) } : {}),
    rechnungsNummer: String(r.rechnungsNummer),
    ausgestelltAm: r.ausgestelltAm,
    faelligAm,
    zahlungszielTage,
    nettoCent,
    ...(Number.isSafeInteger(r.mwstCent) && r.mwstCent >= 0
      ? { mwstCent: r.mwstCent }
      : (Number.isSafeInteger(r.steuerCent) && r.steuerCent >= 0 ? { mwstCent: r.steuerCent } : {})),
    ...(ustSatzProzent !== null ? { ustSatzProzent } : {}),
    bruttoCent,
    waehrung,
    ...(Array.isArray(r.positionen) ? { positionen: positionenSicherKlonen(r.positionen) } : {}),
    ...(mandatsRef ? { mandatsRef } : {}),
    ...(r.sepaEinzug === true ? { sepaEinzug: true } : {}),
    ...(endToEndId ? { endToEndId } : {}),
    ...(typeof r.siegel === "string" && r.siegel ? { siegel: r.siegel } : {}),
    istEntwurf: r.istEntwurf === true,
    istTestrechnung: r.istTestrechnung === true,
    inKlaerung: r.inKlaerung === true,
    mahnstopp: r.mahnstopp === true,
    mahnstoppGrund: sauberText(r.mahnstoppGrund, 240) || null,
    mahnstoppDatum: istIsoDatum(r.mahnstoppDatum) ? r.mahnstoppDatum : null,
    mahnstoppUrheber: sauberText(r.mahnstoppUrheber, 120) || null,
    ruecklastschriftOffen: r.ruecklastschriftOffen === true,
    kulanzVerlaengertBis: istIsoDatum(r.kulanzVerlaengertBis) ? r.kulanzVerlaengertBis : null,
  });
}

function auditEintrag(zustand, eintrag) {
  const bereinigt = auditDetailsBereinigen(eintrag);
  const nr = zustand.audit.length + 1;
  return tief({ id: `wr06-aud-${nr}`, ...bereinigt });
}

function historieEintrag(zustand, eintrag) {
  const bereinigt = auditDetailsBereinigen(eintrag);
  const liste = Array.isArray(zustand.historie) ? zustand.historie : [];
  return tief({ id: `wr06-his-${liste.length + 1}`, ...bereinigt });
}

/**
 * Erzeugt einen unveränderlichen Ausgangszustand für Rechnungen, Korrekturen,
 * Zahlungsbuchungen, Mahnverlauf und Audit-/Revisionshistorie.
 */
export function zustandErstellen(eingabe = {}) {
  const rechnungen = (Array.isArray(eingabe.rechnungen) ? eingabe.rechnungen : []).map(rechnungKlonen);
  const ids = new Set();
  for (const r of rechnungen) {
    if (ids.has(r.id)) throw new Error("Doppelte Rechnungs-ID.");
    ids.add(r.id);
  }
  return tief({
    version: 1,
    rechnungen,
    korrekturBelege: Array.isArray(eingabe.korrekturBelege) ? eingabe.korrekturBelege.map((b) => ({ ...b })) : [],
    buchungen: Array.isArray(eingabe.buchungen) ? eingabe.buchungen.map((b) => structuredClone(b)) : [],
    mahnverlauf: Array.isArray(eingabe.mahnverlauf) ? eingabe.mahnverlauf.map((m) => ({ ...m })) : [],
    ereignisIds: Array.isArray(eingabe.ereignisIds) ? [...new Set(eingabe.ereignisIds.map(String))] : [],
    audit: Array.isArray(eingabe.audit) ? eingabe.audit.map((a) => ({ ...a })) : [],
    historie: Array.isArray(eingabe.historie) ? eingabe.historie.map((h) => structuredClone(h)) : [],
  });
}

function istUeberfaelligFallback(rechnung, stichtag, kulanzTage) {
  if (rechnung.istTestrechnung === true || rechnung.istEntwurf === true) return { ueberfaellig: false, leseUndExportNur: false, tageUeberfaellig: 0 };
  const diff = tageZwischen(rechnung.faelligAm, stichtag);
  if (diff === null || diff <= 0) return { ueberfaellig: false, leseUndExportNur: false, tageUeberfaellig: 0 };
  const kulanzVerlaengert = rechnung.kulanzVerlaengertBis && stichtag <= rechnung.kulanzVerlaengertBis;
  const leseUndExportNur = !kulanzVerlaengert && diff >= kulanzTage;
  return { ueberfaellig: true, leseUndExportNur, tageUeberfaellig: diff };
}

/**
 * Berechnet den exakten `BigInt`-Saldo und abgeleiteten Zahlungsstatus einer
 * Rechnung, ohne das ausgestellte Originalobjekt zu verändern.
 */
export function rechnungSaldoBerechnen(zustand, rechnungId, opt = {}) {
  const r = zustand.rechnungen.find((x) => x.id === String(rechnungId));
  if (!r) return null;
  const stichtag = istIsoDatum(opt.stichtag) ? opt.stichtag : r.ausgestelltAm;
  const kulanzTage = Number.isInteger(opt.kulanzTage) && opt.kulanzTage >= 0 ? opt.kulanzTage : KULANZ_TAGE;

  const belege = zustand.korrekturBelege.filter((b) => b.ursprungsRechnungId === r.id);
  const buchungen = zustand.buchungen.filter((b) => b.rechnungId === r.id);

  const absBig = (wert) => {
    const b = zuBigIntCent(wert);
    return b < 0n ? -b : b;
  };
  let korrekturBrutto = 0n;
  let korrekturNetto = 0n;
  let hatVollstorno = false;
  for (const b of belege) {
    korrekturBrutto += absBig(b.betragBruttoCent);
    korrekturNetto += absBig(b.betragNettoCent);
    if (b.art === "storno") hatVollstorno = true;
  }

  const ursprungBrutto = zuBigIntCent(r.bruttoCent);
  const ursprungNetto = zuBigIntCent(r.nettoCent);
  const effektivesBrutto = ursprungBrutto > korrekturBrutto ? ursprungBrutto - korrekturBrutto : 0n;
  const effektivesNetto = ursprungNetto > korrekturNetto ? ursprungNetto - korrekturNetto : 0n;
  const verbleibendKorrigierbarBrutto = effektivesBrutto;
  const verbleibendKorrigierbarNetto = effektivesNetto;

  let eingegangen = 0n;
  let erstattet = 0n;
  let ruecklast = 0n;
  let gebuehren = 0n;
  let letztesNegativArt = null;
  for (const z of buchungen) {
    const betrag = zuBigIntCent(z.betragCent);
    if (z.art === "zahlung") {
      eingegangen += betrag;
      letztesNegativArt = null;
    } else if (z.art === "erstattung") {
      erstattet += betrag;
      letztesNegativArt = "erstattung";
    } else if (z.art === "ruecklastschrift") {
      ruecklast += betrag;
      letztesNegativArt = "ruecklastschrift";
    } else if (z.art === "gebuehren") {
      gebuehren += betrag;
    }
  }

  const nettoBezahlt = eingegangen - erstattet - ruecklast;
  const positivBezahlt = nettoBezahlt > 0n ? nettoBezahlt : 0n;
  const gesamtForderung = effektivesBrutto + gebuehren;
  const offenerSaldo = gesamtForderung > positivBezahlt ? gesamtForderung - positivBezahlt : 0n;
  const ueberzahlung = positivBezahlt > gesamtForderung ? positivBezahlt - gesamtForderung : 0n;

  let ueberfaelligInfo = istUeberfaelligFallback(r, stichtag, kulanzTage);
  if (typeof opt.verzugAuswertenFn === "function" && offenerSaldo > 0n && !hatVollstorno) {
    const erg = opt.verzugAuswertenFn(r, stichtag, { kulanzTage });
    if (erg && typeof erg === "object") {
      ueberfaelligInfo = {
        ueberfaellig: Boolean(erg.ueberfaellig || (Number.isInteger(erg.tageSeitFaellig) && erg.tageSeitFaellig > 0)),
        leseUndExportNur: Boolean(erg.leseUndExportNur),
        tageUeberfaellig: Number.isInteger(erg.tageSeitFaellig) && erg.tageSeitFaellig > 0
          ? erg.tageSeitFaellig
          : ueberfaelligInfo.tageUeberfaellig,
      };
    }
  }

  let status;
  if (hatVollstorno) {
    status = "storniert";
  } else if ((letztesNegativArt === "ruecklastschrift" || r.ruecklastschriftOffen === true) && offenerSaldo > 0n) {
    status = "ruecklastschrift";
  } else if (erstattet > 0n && eingegangen > 0n && nettoBezahlt <= 0n) {
    status = "erstattet";
  } else if (gesamtForderung === 0n) {
    status = "bezahlt";
  } else if (nettoBezahlt >= gesamtForderung) {
    status = "bezahlt";
  } else if (positivBezahlt > 0n) {
    status = "teilbezahlt";
  } else if (ueberfaelligInfo.ueberfaellig) {
    status = "ueberfaellig";
  } else {
    status = "offen";
  }

  return tief({
    rechnungId: r.id,
    mandantId: r.mandantId,
    rechnungsNummer: r.rechnungsNummer,
    faelligAm: r.faelligAm,
    status,
    hatVollstorno,
    ursprungBruttoCent: ausBigIntCent(ursprungBrutto),
    ursprungNettoCent: ausBigIntCent(ursprungNetto),
    korrekturBruttoCent: ausBigIntCent(korrekturBrutto),
    korrekturNettoCent: ausBigIntCent(korrekturNetto),
    effektivesBruttoCent: ausBigIntCent(effektivesBrutto),
    effektivesNettoCent: ausBigIntCent(effektivesNetto),
    verbleibendKorrigierbarBruttoCent: ausBigIntCent(verbleibendKorrigierbarBrutto),
    verbleibendKorrigierbarNettoCent: ausBigIntCent(verbleibendKorrigierbarNetto),
    eingegangenCent: ausBigIntCent(eingegangen),
    erstattetCent: ausBigIntCent(erstattet),
    ruecklastCent: ausBigIntCent(ruecklast),
    gebuehrenCent: ausBigIntCent(gebuehren),
    nettoBezahltCent: ausBigIntCent(nettoBezahlt),
    ueberzahlungCent: ausBigIntCent(ueberzahlung),
    offenerSaldoCent: ausBigIntCent(offenerSaldo),
    mahnstopp: r.mahnstopp === true,
    mahnstoppGrund: r.mahnstoppGrund || null,
    inKlaerung: r.inKlaerung === true,
    tageUeberfaellig: status === "bezahlt" || status === "storniert" ? 0 : ueberfaelligInfo.tageUeberfaellig,
    leseUndExportNur: status === "bezahlt" || status === "storniert" ? false : ueberfaelligInfo.leseUndExportNur,
  });
}

/**
 * Verbucht eine Zahlung, Erstattung oder Rücklastschrift (idempotent via `ereignisId`).
 */
export function zahlungVerbuchen(zustand, eingabe) {
  if (!eingabe || typeof eingabe !== "object") return { ok: false, code: "EINGABE_UNGUELTIG", fehler: "Buchungsdaten fehlen." };
  const ereignisId = sauberText(eingabe.ereignisId, 120);
  if (!ereignisId) return { ok: false, code: "EREIGNIS_ID_FEHLT", fehler: "ereignisId ist Pflicht (Doppelbuchungsschutz)." };
  if (zustand.ereignisIds.includes(ereignisId)) {
    return { ok: false, code: "DUPLIKAT_EREIGNIS", fehler: "Dieses Zahlungsereignis wurde bereits verbucht." };
  }
  const r = zustand.rechnungen.find((x) => x.id === String(eingabe.rechnungId));
  if (!r) return { ok: false, code: "RECHNUNG_NICHT_GEFUNDEN", fehler: "Rechnung nicht gefunden." };
  const kontextCheck = mandantUndWaehrungPruefen(eingabe, r);
  if (!kontextCheck.ok) return kontextCheck;
  if (r.istEntwurf) return { ok: false, code: "ENTWURF_NICHT_BUCHBAR", fehler: "Entwürfe können nicht verbucht werden." };
  const art = eingabe.art || "zahlung";
  if (!BUCHUNGS_ARTEN.has(art)) return { ok: false, code: "BUCHUNGSART_UNGUELTIG", fehler: "Ungültige Buchungsart." };
  const quelle = eingabe.quelle || "manuell";
  if (!BUCHUNGS_QUELLEN.has(quelle)) return { ok: false, code: "QUELLE_UNGUELTIG", fehler: "Ungültige Zuordnungsquelle." };
  if (!istIsoDatum(eingabe.datum)) return { ok: false, code: "DATUM_UNGUELTIG", fehler: "datum muss JJJJ-MM-TT sein." };
  const urheber = sauberText(eingabe.urheber, 120);
  if (!urheber) return { ok: false, code: "URHEBER_FEHLT", fehler: "urheber ist Pflicht." };
  const referenz = sauberText(eingabe.referenz, 120);
  if (!referenz) return { ok: false, code: "REFERENZ_FEHLT", fehler: "referenz ist Pflicht." };

  let betragBig;
  try {
    betragBig = zuBigIntCent(eingabe.betragCent);
  } catch {
    return { ok: false, code: "BETRAG_UNGUELTIG", fehler: "betragCent muss eine sichere Ganzzahl sein." };
  }
  if (betragBig <= 0n) return { ok: false, code: "BETRAG_UNGUELTIG", fehler: "betragCent muss positiv sein." };

  const saldoVor = rechnungSaldoBerechnen(zustand, r.id, { stichtag: eingabe.datum });
  const verfuegbarRoh = zuBigIntCent(saldoVor.eingegangenCent)
    - zuBigIntCent(saldoVor.erstattetCent)
    - zuBigIntCent(saldoVor.ruecklastCent);
  const verfuegbar = verfuegbarRoh > 0n ? verfuegbarRoh : 0n;
  if (art === "erstattung" && betragBig > verfuegbar) {
    return { ok: false, code: "UEBERERSTATTUNG_GESPERRT", fehler: "Erstattung übersteigt den verfügbaren Zahlungseingang." };
  }
  if (art === "ruecklastschrift" && betragBig > verfuegbar) {
    return { ok: false, code: "RUECKLASTSCHRIFT_KLAERUNG_ERFORDERLICH", fehler: "Rücklastschrift übersteigt den verfügbaren Zahlungseingang und erfordert Klärung." };
  }

  const buchung = tief({
    id: `wr06-zb-${zustand.buchungen.length + 1}`,
    ereignisId,
    rechnungId: r.id,
    mandantId: r.mandantId,
    rechnungsNummer: r.rechnungsNummer,
    art,
    quelle,
    betragCent: ausBigIntCent(betragBig),
    waehrung: r.waehrung,
    datum: eingabe.datum,
    referenz,
    urheber,
    notiz: sauberText(eingabe.notiz, 240),
    ...(eingabe.istTestbuchung === true ? { istTestbuchung: true } : {}),
  });

  const neuBasis = {
    ...zustand,
    buchungen: [...zustand.buchungen, buchung],
    ereignisIds: [...zustand.ereignisIds, ereignisId],
  };
  const saldoNach = rechnungSaldoBerechnen(neuBasis, r.id, { stichtag: eingabe.datum });
  const audit = auditEintrag(neuBasis, {
    zeit: eingabe.datum,
    aktion: `zahlung_${art}`,
    mandantId: r.mandantId,
    rechnungId: r.id,
    ereignisId,
    quelle,
    urheber,
    betragCent: buchung.betragCent,
    vorStatus: saldoVor.status,
    nachStatus: saldoNach.status,
    referenz,
  });

  const neuZustand = tief({ ...neuBasis, audit: [...zustand.audit, audit] });
  return { ok: true, zustand: neuZustand, buchung, saldo: saldoNach };
}

/**
 * Verbucht eine Rücklastschrift inklusive optionaler Bankgebühren (`gebuehrenCent`
 * als separate `gebuehren`-Buchung auf dem Rechnungssaldo), normalisiertem
 * R-Code (22 kanonische Codes bzw. `"sonstige"` unter Beibehaltung von `rohCode`)
 * sowie automatischem `mahnstopp` (konfigurierbar über `mahnstoppSetzen = true`).
 */
export function ruecklastschriftVerbuchen(zustand, eingabe) {
  if (!eingabe || typeof eingabe !== "object") {
    return { ok: false, code: "EINGABE_UNGUELTIG", fehler: "Rücklastschriftdaten fehlen." };
  }
  const ereignisId = sauberText(eingabe.ereignisId, 120);
  if (!ereignisId) return { ok: false, code: "EREIGNIS_ID_FEHLT", fehler: "ereignisId ist Pflicht (Doppelbuchungsschutz)." };
  if (zustand.ereignisIds.includes(ereignisId)) {
    return { ok: false, code: "DUPLIKAT_EREIGNIS", fehler: "Diese Rücklastschrift wurde bereits verbucht." };
  }
  const r = zustand.rechnungen.find((x) => x.id === String(eingabe.rechnungId));
  if (!r) return { ok: false, code: "RECHNUNG_NICHT_GEFUNDEN", fehler: "Rechnung nicht gefunden." };
  const kontextCheck = mandantUndWaehrungPruefen(eingabe, r);
  if (!kontextCheck.ok) return kontextCheck;
  if (r.istEntwurf) return { ok: false, code: "ENTWURF_NICHT_BUCHBAR", fehler: "Entwürfe können nicht verbucht werden." };
  const quelle = eingabe.quelle || "auto";
  if (!BUCHUNGS_QUELLEN.has(quelle)) return { ok: false, code: "QUELLE_UNGUELTIG", fehler: "Ungültige Zuordnungsquelle." };
  if (!istIsoDatum(eingabe.datum)) return { ok: false, code: "DATUM_UNGUELTIG", fehler: "datum muss JJJJ-MM-TT sein." };
  const urheber = sauberText(eingabe.urheber, 120);
  if (!urheber) return { ok: false, code: "URHEBER_FEHLT", fehler: "urheber ist Pflicht." };
  const referenz = sauberText(eingabe.referenz, 120);
  if (!referenz) return { ok: false, code: "REFERENZ_FEHLT", fehler: "referenz ist Pflicht." };

  let betragBig;
  try {
    betragBig = zuBigIntCent(eingabe.betragCent);
  } catch {
    return { ok: false, code: "BETRAG_UNGUELTIG", fehler: "betragCent muss eine sichere Ganzzahl sein." };
  }
  if (betragBig <= 0n) return { ok: false, code: "BETRAG_UNGUELTIG", fehler: "betragCent muss positiv sein." };

  const gebuehrenCent = eingabe.gebuehrenCent === undefined || eingabe.gebuehrenCent === null
    ? 0
    : eingabe.gebuehrenCent;
  if (!Number.isSafeInteger(gebuehrenCent) || gebuehrenCent < 0) {
    return { ok: false, code: "GEBUEHR_UNGUELTIG", fehler: "gebuehrenCent muss eine nicht-negative sichere Ganzzahl sein." };
  }

  let gebuehrenWaehrung = r.waehrung;
  if (eingabe.gebuehrenWaehrung !== undefined && eingabe.gebuehrenWaehrung !== null && eingabe.gebuehrenWaehrung !== "") {
    try {
      gebuehrenWaehrung = waehrungPruefen(eingabe.gebuehrenWaehrung, { pflicht: true });
    } catch {
      return { ok: false, code: "WAEHRUNG_ABWEICHEND", fehler: "Ungültiger Währungscode für Bankgebühren." };
    }
    if (gebuehrenCent > 0 && gebuehrenWaehrung !== r.waehrung) {
      return { ok: false, code: "WAEHRUNG_ABWEICHEND", fehler: "Gebührenwährung stimmt nicht mit der Rechnung überein." };
    }
  }
  const gebuehrenDetails = gebuehrenDetailsBereinigen(eingabe.gebuehrenDetails);
  const normCode = rCodeNormalisieren(eingabe.rsnCd !== undefined ? eingabe.rsnCd : eingabe.rCode);
  const addtlInf = sauberText(eingabe.addtlInf, 300) || null;

  const saldoVor = rechnungSaldoBerechnen(zustand, r.id, { stichtag: eingabe.datum });
  const verfuegbarRoh = zuBigIntCent(saldoVor.eingegangenCent)
    - zuBigIntCent(saldoVor.erstattetCent)
    - zuBigIntCent(saldoVor.ruecklastCent);
  const verfuegbar = verfuegbarRoh > 0n ? verfuegbarRoh : 0n;
  const klaerungErforderlich = betragBig > verfuegbar;
  if (klaerungErforderlich && eingabe.klaerungBeiFehlendemEingang !== true) {
    return { ok: false, code: "RUECKLASTSCHRIFT_KLAERUNG_ERFORDERLICH", fehler: "Rücklastschrift übersteigt den verfügbaren Zahlungseingang und erfordert Klärung." };
  }

  const sollMahnstopp = eingabe.mahnstoppSetzen !== false;
  const stoppDetails = [];
  if (STRITTIGE_R_CODES.has(normCode.rCode)) stoppDetails.push(`R-Code ${normCode.rCode}${!normCode.bekannt && normCode.rohCode ? ` (${normCode.rohCode})` : ""}`);
  if (gebuehrenCent > 0) stoppDetails.push(`Gebührenklärung ${gebuehrenCent} Cent`);
  if (klaerungErforderlich) stoppDetails.push("Eingangsbuchung fehlt");
  const mahnstoppGrund = sauberText(
    eingabe.mahnstoppGrund || `Rücklastschrift (${stoppDetails.length ? stoppDetails.join(", ") : normCode.rCode})`,
    240,
  );

  const neueBuchungen = [...zustand.buchungen];
  const neueEreignisIds = [...zustand.ereignisIds, ereignisId];
  let buchung = null;
  let gebuehrenBuchung = null;

  if (!klaerungErforderlich) {
    buchung = tief({
      id: `wr06-zb-${neueBuchungen.length + 1}`,
      ereignisId,
      rechnungId: r.id,
      mandantId: r.mandantId,
      rechnungsNummer: r.rechnungsNummer,
      art: "ruecklastschrift",
      quelle,
      betragCent: ausBigIntCent(betragBig),
      waehrung: r.waehrung,
      datum: eingabe.datum,
      referenz,
      urheber,
      rCode: normCode.rCode,
      rCodeKategorie: normCode.rCodeKategorie,
      rohCode: normCode.rohCode,
      addtlInf,
      gebuehrenCent,
      gebuehrenWaehrung: gebuehrenCent > 0 ? gebuehrenWaehrung : null,
      gebuehrenDetails,
      notiz: sauberText(eingabe.notiz || addtlInf || `Rücklastschrift ${normCode.rCode}`, 240),
    });
    neueBuchungen.push(buchung);
  }

  if (gebuehrenCent > 0) {
    const gebEreignisId = `${ereignisId}:gebuehren`;
    if (!neueEreignisIds.includes(gebEreignisId)) {
      gebuehrenBuchung = tief({
        id: `wr06-zb-${neueBuchungen.length + 1}`,
        ereignisId: gebEreignisId,
        rechnungId: r.id,
        mandantId: r.mandantId,
        rechnungsNummer: r.rechnungsNummer,
        art: "gebuehren",
        quelle,
        betragCent: gebuehrenCent,
        waehrung: gebuehrenWaehrung,
        datum: eingabe.datum,
        referenz: sauberText(`${referenz}:CHRGS`, 120),
        urheber,
        rCode: normCode.rCode,
        rCodeKategorie: normCode.rCodeKategorie,
        rohCode: normCode.rohCode,
        gebuehrenDetails,
        notiz: sauberText(`Bankgebühren (Chrgs) zu Rücklastschrift ${normCode.rCode}`, 240),
      });
      neueBuchungen.push(gebuehrenBuchung);
      neueEreignisIds.push(gebEreignisId);
    }
  }

  const neueRechnungen = zustand.rechnungen.map((item) => {
    if (item.id !== r.id) return item;
    return tief({
      ...item,
      ruecklastschriftOffen: true,
      ...(klaerungErforderlich ? { inKlaerung: true } : {}),
      ...(sollMahnstopp
        ? {
          mahnstopp: true,
          mahnstoppGrund,
          mahnstoppDatum: eingabe.datum,
          mahnstoppUrheber: urheber,
        }
        : {}),
    });
  });

  const neuBasis = {
    ...zustand,
    rechnungen: neueRechnungen,
    buchungen: neueBuchungen,
    ereignisIds: neueEreignisIds,
  };
  const saldoNach = rechnungSaldoBerechnen(neuBasis, r.id, { stichtag: eingabe.datum });

  const neueAudits = [
    ...zustand.audit,
    auditEintrag(neuBasis, {
      zeit: eingabe.datum,
      aktion: "ruecklastschrift_verbucht",
      mandantId: r.mandantId,
      rechnungId: r.id,
      ereignisId,
      quelle,
      urheber,
      betragCent: ausBigIntCent(betragBig),
      gebuehrenCent,
      rCode: normCode.rCode,
      rCodeKategorie: normCode.rCodeKategorie,
      rohCode: normCode.rohCode,
      addtlInf,
      mahnstoppGesetzt: sollMahnstopp,
      klaerungErforderlich,
      vorStatus: saldoVor.status,
      nachStatus: saldoNach.status,
      referenz,
    }),
  ];

  const neueHistorie = [
    ...(Array.isArray(zustand.historie) ? zustand.historie : []),
    historieEintrag(neuBasis, {
      datum: eingabe.datum,
      ereignisId,
      aktion: "ruecklastschrift",
      mandantId: r.mandantId,
      rechnungId: r.id,
      urheber,
      betragCent: ausBigIntCent(betragBig),
      gebuehrenCent,
      rCode: normCode.rCode,
      rCodeKategorie: normCode.rCodeKategorie,
      rohCode: normCode.rohCode,
      addtlInf,
      vorStatus: saldoVor.status,
      nachStatus: saldoNach.status,
      mahnstoppGesetzt: sollMahnstopp,
      klaerungErforderlich,
    }),
  ];

  if (gebuehrenBuchung) {
    neueHistorie.push(historieEintrag({ ...neuBasis, historie: neueHistorie }, {
      datum: eingabe.datum,
      ereignisId: gebuehrenBuchung.ereignisId,
      aktion: "gebuehren",
      mandantId: r.mandantId,
      rechnungId: r.id,
      urheber,
      betragCent: gebuehrenCent,
      waehrung: gebuehrenWaehrung,
      rCode: normCode.rCode,
      rohCode: normCode.rohCode,
    }));
  }

  if (sollMahnstopp) {
    neueHistorie.push(historieEintrag({ ...neuBasis, historie: neueHistorie }, {
      datum: eingabe.datum,
      ereignisId: `${ereignisId}:mahnstopp`,
      aktion: "mahnstopp_gesetzt",
      mandantId: r.mandantId,
      rechnungId: r.id,
      urheber,
      grund: mahnstoppGrund,
    }));
  }

  return {
    ok: true,
    zustand: tief({ ...neuBasis, audit: neueAudits, historie: neueHistorie }),
    buchung,
    gebuehrenBuchung,
    saldo: saldoNach,
    rCode: normCode.rCode,
    rCodeKategorie: normCode.rCodeKategorie,
    rohCode: normCode.rohCode,
    addtlInf,
    gebuehrenCent,
    mahnstoppGesetzt: sollMahnstopp,
    klaerungErforderlich,
  };
}

function mahnstoppUmschalten(zustand, aktiv, eingabe) {
  if (!eingabe || typeof eingabe !== "object") {
    return { ok: false, code: "EINGABE_UNGUELTIG", fehler: "Mahnstopp-Daten fehlen." };
  }
  const ereignisId = sauberText(eingabe.ereignisId, 120);
  if (!ereignisId) return { ok: false, code: "EREIGNIS_ID_FEHLT", fehler: "ereignisId ist Pflicht." };
  if (zustand.ereignisIds.includes(ereignisId)) {
    return { ok: false, code: "DUPLIKAT_EREIGNIS", fehler: "Diese Mahnstopp-Änderung wurde bereits durchgeführt." };
  }
  const r = zustand.rechnungen.find((x) => x.id === String(eingabe.rechnungId));
  if (!r) return { ok: false, code: "RECHNUNG_NICHT_GEFUNDEN", fehler: "Rechnung nicht gefunden." };
  const kontextCheck = mandantUndWaehrungPruefen(eingabe, r);
  if (!kontextCheck.ok) return kontextCheck;
  const grund = sauberText(eingabe.grund, 500);
  if (grund.length < MAHNSTOPP_GRUND_MIN_ZEICHEN) {
    return { ok: false, code: "GRUND_ZU_KURZ", fehler: `Begründung muss mindestens ${MAHNSTOPP_GRUND_MIN_ZEICHEN} Zeichen umfassen.` };
  }
  if (!istIsoDatum(eingabe.datum)) return { ok: false, code: "DATUM_UNGUELTIG", fehler: "datum muss JJJJ-MM-TT sein." };
  const urheber = sauberText(eingabe.urheber, 120);
  if (!urheber) return { ok: false, code: "URHEBER_FEHLT", fehler: "urheber ist Pflicht." };

  const neueRechnungen = zustand.rechnungen.map((item) => {
    if (item.id !== r.id) return item;
    return tief({
      ...item,
      mahnstopp: aktiv,
      mahnstoppGrund: aktiv ? grund : null,
      mahnstoppDatum: aktiv ? eingabe.datum : null,
      mahnstoppUrheber: aktiv ? urheber : null,
      ...(!aktiv && eingabe.klaerungAufheben === true ? { inKlaerung: false } : {}),
    });
  });

  const aktion = aktiv ? "mahnstopp_gesetzt" : "mahnstopp_aufgehoben";
  const neuBasis = {
    ...zustand,
    rechnungen: neueRechnungen,
    ereignisIds: [...zustand.ereignisIds, ereignisId],
  };
  const saldoNach = rechnungSaldoBerechnen(neuBasis, r.id, { stichtag: eingabe.datum });
  const audit = auditEintrag(neuBasis, {
    zeit: eingabe.datum,
    aktion,
    mandantId: r.mandantId,
    rechnungId: r.id,
    ereignisId,
    urheber,
    grund,
    vorMahnstopp: r.mahnstopp === true,
    nachMahnstopp: aktiv,
  });
  const his = historieEintrag(neuBasis, {
    datum: eingabe.datum,
    ereignisId,
    aktion,
    mandantId: r.mandantId,
    rechnungId: r.id,
    urheber,
    grund,
    vorMahnstopp: r.mahnstopp === true,
    nachMahnstopp: aktiv,
  });
  const neuZustand = tief({
    ...neuBasis,
    audit: [...zustand.audit, audit],
    historie: [...(Array.isArray(zustand.historie) ? zustand.historie : []), his],
  });
  return {
    ok: true,
    zustand: neuZustand,
    rechnung: neueRechnungen.find((x) => x.id === r.id),
    saldo: saldoNach,
    historieEintrag: his,
  };
}

/**
 * Setzt einen dokumentierten Mahnstopp für eine Rechnung (mit Audit & Historie).
 */
export const mahnstoppSetzen = (zustand, eingabe) => mahnstoppUmschalten(zustand, true, eingabe);

/**
 * Hebt einen Mahnstopp dokumentiert auf (Wiederaufnahme mit Audit & Historie).
 */
export const mahnstoppAufheben = (zustand, eingabe) => mahnstoppUmschalten(zustand, false, eingabe);

function korrekturBelegErstellen(zustand, art, eingabe) {
  if (!eingabe || typeof eingabe !== "object") return { ok: false, code: "EINGABE_UNGUELTIG", fehler: "Korrekturdaten fehlen." };
  const ereignisId = sauberText(eingabe.ereignisId, 120);
  if (!ereignisId) return { ok: false, code: "EREIGNIS_ID_FEHLT", fehler: "ereignisId ist Pflicht." };
  if (zustand.ereignisIds.includes(ereignisId)) {
    return { ok: false, code: "DUPLIKAT_EREIGNIS", fehler: "Dieser Korrekturvorgang wurde bereits angelegt." };
  }
  const r = zustand.rechnungen.find((x) => x.id === String(eingabe.rechnungId));
  if (!r) return { ok: false, code: "RECHNUNG_NICHT_GEFUNDEN", fehler: "Ursprungsrechnung nicht gefunden." };
  const kontextCheck = mandantUndWaehrungPruefen(eingabe, r);
  if (!kontextCheck.ok) return kontextCheck;
  if (r.istEntwurf) return { ok: false, code: "ENTWURF_NICHT_KORRIGIERBAR", fehler: "Entwürfe benötigen keinen Korrekturbeleg." };
  const grund = sauberText(eingabe.grund, 500);
  if (grund.length < KORREKTUR_GRUND_MIN_ZEICHEN) {
    return { ok: false, code: "GRUND_ZU_KURZ", fehler: `Begründung muss mindestens ${KORREKTUR_GRUND_MIN_ZEICHEN} Zeichen umfassen.` };
  }
  if (!istIsoDatum(eingabe.datum)) return { ok: false, code: "DATUM_UNGUELTIG", fehler: "datum muss JJJJ-MM-TT sein." };
  const urheber = sauberText(eingabe.urheber, 120);
  if (!urheber) return { ok: false, code: "URHEBER_FEHLT", fehler: "urheber ist Pflicht." };
  const korrekturNummer = sauberText(eingabe.korrekturNummer, 80);
  if (!korrekturNummer) return { ok: false, code: "NUMMER_FEHLT", fehler: "korrekturNummer ist Pflicht." };

  const saldoVor = rechnungSaldoBerechnen(zustand, r.id, { stichtag: eingabe.datum });
  if (saldoVor.hatVollstorno) {
    return { ok: false, code: "BEREITS_STORNIERT", fehler: "Die Rechnung wurde bereits vollständig storniert." };
  }
  const maxBrutto = zuBigIntCent(saldoVor.verbleibendKorrigierbarBruttoCent);
  const maxNetto = zuBigIntCent(saldoVor.verbleibendKorrigierbarNettoCent);
  if (maxBrutto <= 0n) {
    return { ok: false, code: "UEBERKORREKTUR_GESPERRT", fehler: "Kein korrigierbarer Restbetrag mehr vorhanden." };
  }

  let bruttoBig;
  let nettoBig;
  let ustSatzProzent;
  if (art === "storno") {
    bruttoBig = maxBrutto;
    nettoBig = maxNetto;
    const origNetto = zuBigIntCent(r.nettoCent);
    const origBrutto = zuBigIntCent(r.bruttoCent);
    const satzExplizit = r.ustSatzProzent ?? r.ustSatz ?? r.mwstSatz ?? r.steuersatz;
    if (typeof satzExplizit === "number" && Number.isFinite(satzExplizit) && satzExplizit >= 0 && satzExplizit <= 100) {
      ustSatzProzent = satzExplizit;
    } else if (origNetto > 0n && origBrutto >= origNetto) {
      ustSatzProzent = Number(((origBrutto - origNetto) * 10000n + origNetto / 2n) / origNetto) / 100;
    } else {
      ustSatzProzent = 0;
    }
  } else {
    try {
      bruttoBig = zuBigIntCent(eingabe.betragBruttoCent);
    } catch {
      return { ok: false, code: "BETRAG_UNGUELTIG", fehler: "Korrekturbeträge müssen sichere Ganzzahlen in Cent sein." };
    }
    if (bruttoBig <= 0n) {
      return { ok: false, code: "BETRAG_UNGUELTIG", fehler: "Korrekturbetrag muss positiv sein." };
    }
    if (bruttoBig > maxBrutto) {
      return { ok: false, code: "UEBERKORREKTUR_GESPERRT", fehler: "Korrektur/Gutschrift übersteigt den verbleibenden Rechnungsbetrag." };
    }
    const origNetto = zuBigIntCent(r.nettoCent);
    const origBrutto = zuBigIntCent(r.bruttoCent);
    const eingabeSatz = eingabe.ustSatzProzent ?? eingabe.ustSatz ?? eingabe.mwstSatz ?? eingabe.steuersatz;
    const rechnungSatz = r.ustSatzProzent ?? r.ustSatz ?? r.mwstSatz ?? r.steuersatz;
    const explizitSatz = eingabeSatz !== undefined && eingabeSatz !== null
      ? eingabeSatz
      : (rechnungSatz !== undefined && rechnungSatz !== null ? rechnungSatz : null);
    if (eingabe.betragNettoCent !== undefined && eingabe.betragNettoCent !== null) {
      try {
        nettoBig = zuBigIntCent(eingabe.betragNettoCent);
      } catch {
        return { ok: false, code: "BETRAG_UNGUELTIG", fehler: "Korrekturbeträge müssen sichere Ganzzahlen in Cent sein." };
      }
      if (nettoBig < 0n || nettoBig > bruttoBig) {
        return { ok: false, code: "BETRAG_UNGUELTIG", fehler: "Nettobetrag muss zwischen 0 und dem Bruttobetrag liegen." };
      }
      if (typeof explizitSatz === "number" && Number.isFinite(explizitSatz) && explizitSatz >= 0 && explizitSatz <= 100) {
        ustSatzProzent = explizitSatz;
      } else if (nettoBig > 0n) {
        ustSatzProzent = Number(((bruttoBig - nettoBig) * 10000n + nettoBig / 2n) / nettoBig) / 100;
      } else {
        ustSatzProzent = 0;
      }
    } else if (explizitSatz !== null) {
      if (typeof explizitSatz !== "number" || !Number.isFinite(explizitSatz) || explizitSatz < 0 || explizitSatz > 100) {
        return { ok: false, code: "UST_SATZ_UNGUELTIG", fehler: "Ungültiger Umsatzsteuersatz." };
      }
      ustSatzProzent = explizitSatz;
      const satzBp = BigInt(Math.floor(Number(explizitSatz.toPrecision(15)) * 100 + 0.5 + 1e-12));
      const nenner = 10000n + satzBp;
      const erwartetesOrigBrutto = (2n * origNetto * nenner + 10000n) / 20000n;
      const satzPasstZuRechnung = origBrutto === erwartetesOrigBrutto
        || origBrutto === erwartetesOrigBrutto + 1n
        || origBrutto + 1n === erwartetesOrigBrutto;
      if (bruttoBig === maxBrutto && satzPasstZuRechnung) {
        nettoBig = maxNetto;
      } else {
        nettoBig = (2n * bruttoBig * 10000n + nenner) / (2n * nenner);
      }
    } else if (bruttoBig === maxBrutto) {
      nettoBig = maxNetto;
      ustSatzProzent = origNetto > 0n && origBrutto >= origNetto
        ? Number(((origBrutto - origNetto) * 10000n + origNetto / 2n) / origNetto) / 100
        : 0;
    } else if (origNetto > 0n && origBrutto > origNetto) {
      nettoBig = (2n * bruttoBig * origNetto + origBrutto) / (2n * origBrutto);
      ustSatzProzent = Number(((origBrutto - origNetto) * 10000n + origNetto / 2n) / origNetto) / 100;
    } else {
      nettoBig = bruttoBig;
      ustSatzProzent = 0;
    }
    if (nettoBig > maxNetto) {
      return { ok: false, code: "UEBERKORREKTUR_GESPERRT", fehler: "Korrektur/Gutschrift übersteigt den verbleibenden Rechnungsbetrag." };
    }
    const maxUst = maxBrutto - maxNetto;
    if (bruttoBig - nettoBig > maxUst) {
      return { ok: false, code: "UEBERKORREKTUR_GESPERRT", fehler: "Korrektur/Gutschrift übersteigt den verbleibenden Umsatzsteuerbetrag." };
    }
  }
  const ustBig = bruttoBig - nettoBig;

  const beleg = tief({
    id: `wr06-kb-${zustand.korrekturBelege.length + 1}`,
    ereignisId,
    art,
    korrekturNummer,
    ursprungsRechnungId: r.id,
    ursprungsNummer: r.rechnungsNummer,
    mandantId: r.mandantId,
    datum: eingabe.datum,
    betragBruttoCent: -ausBigIntCent(bruttoBig),
    betragNettoCent: nettoBig === 0n ? 0 : -ausBigIntCent(nettoBig),
    betragUstCent: ustBig === 0n ? 0 : -ausBigIntCent(ustBig),
    ustSatzProzent,
    waehrung: r.waehrung,
    grund,
    urheber,
    unveraenderlich: true,
  });

  const neuBasis = {
    ...zustand,
    korrekturBelege: [...zustand.korrekturBelege, beleg],
    ereignisIds: [...zustand.ereignisIds, ereignisId],
  };
  const saldoNach = rechnungSaldoBerechnen(neuBasis, r.id, { stichtag: eingabe.datum });
  const audit = auditEintrag(neuBasis, {
    zeit: eingabe.datum,
    aktion: `korrektur_${art}`,
    mandantId: r.mandantId,
    ursprungsRechnungId: r.id,
    ursprungsNummer: r.rechnungsNummer,
    korrekturNummer,
    ereignisId,
    urheber,
    betragBruttoCent: beleg.betragBruttoCent,
    vorStatus: saldoVor.status,
    nachStatus: saldoNach.status,
    grund,
  });

  const neuZustand = tief({ ...neuBasis, audit: [...zustand.audit, audit] });
  return { ok: true, zustand: neuZustand, beleg, saldo: saldoNach };
}

export const stornoErstellen = (zustand, eingabe) => korrekturBelegErstellen(zustand, "storno", eingabe);
export const teilkorrekturErstellen = (zustand, eingabe) => korrekturBelegErstellen(zustand, "teilkorrektur", eingabe);
export const gutschriftErstellen = (zustand, eingabe) => korrekturBelegErstellen(zustand, "gutschrift", eingabe);

/**
 * Erstellt die offene-Posten- und Mahnstufenliste (reine Berechnung; Standard-
 * Mahngebühr 0 Cent; stoppt Mahnungen sofort bei Ausgleich, Storno oder Klärung).
 */
export function offenePostenBerechnen(zustand, opt = {}) {
  const stichtag = istIsoDatum(opt.stichtag) ? opt.stichtag : null;
  if (!stichtag) throw new TypeError("stichtag muss JJJJ-MM-TT sein.");
  const stufen = Array.isArray(opt.stufen) && opt.stufen.length ? opt.stufen : STANDARD_MAHNSTUFEN;
  const kulanzTage = Number.isInteger(opt.kulanzTage) && opt.kulanzTage >= 0 ? opt.kulanzTage : KULANZ_TAGE;
  const sortierteStufen = [...stufen].sort((a, b) => (a.tagNachFaelligkeit - b.tagNachFaelligkeit) || (a.stufe - b.stufe));

  const posten = [];
  let summeOffen = 0n;
  let summeUeberfaellig = 0n;
  const alterungStufen = [
    { id: "0-14", label: "0–14 Tage", anzahl: 0, betragBig: 0n },
    { id: "15-30", label: "15–30 Tage", anzahl: 0, betragBig: 0n },
    { id: "31-60", label: "31–60 Tage", anzahl: 0, betragBig: 0n },
    { id: "60+", label: "> 60 Tage", anzahl: 0, betragBig: 0n },
  ];

  for (const r of zustand.rechnungen) {
    if (r.istEntwurf) continue;
    if (r.istTestrechnung === true && opt.inklusiveTestrechnungen !== true) continue;
    const saldo = rechnungSaldoBerechnen(zustand, r.id, {
      stichtag,
      kulanzTage,
      verzugAuswertenFn: opt.verzugAuswertenFn,
    });
    if (saldo.offenerSaldoCent <= 0) continue;

    const gesendeteStufen = zustand.mahnverlauf
      .filter((m) => m.rechnungId === r.id && Number.isFinite(m.stufe))
      .map((m) => m.stufe);
    const maxBereitsGesendet = gesendeteStufen.length > 0 ? Math.max(...gesendeteStufen) : -Infinity;
    const gestoppt = r.mahnstopp === true
      || r.inKlaerung === true
      || r.istTestrechnung === true
      || saldo.status === "bezahlt"
      || saldo.status === "storniert"
      || saldo.status === "erstattet";

    let naechsteMahnstufe = null;
    if (!gestoppt && saldo.tageUeberfaellig > 0) {
      const faellige = sortierteStufen.filter(
        (s) => saldo.tageUeberfaellig >= s.tagNachFaelligkeit && s.stufe > maxBereitsGesendet,
      );
      if (faellige.length > 0) {
        const ziel = faellige[faellige.length - 1];
        const gebuehr = Number.isSafeInteger(ziel.mahngebuehrCent) && ziel.mahngebuehrCent >= 0
          ? ziel.mahngebuehrCent
          : 0;
        naechsteMahnstufe = tief({
          stufe: ziel.stufe,
          schluessel: ziel.schluessel,
          tagNachFaelligkeit: ziel.tagNachFaelligkeit,
          mahngebuehrCent: gebuehr,
        });
      }
    }

    const offenBig = zuBigIntCent(saldo.offenerSaldoCent);
    summeOffen += offenBig;
    if (saldo.tageUeberfaellig > 0) summeUeberfaellig += offenBig;
    const alterungIdx = saldo.tageUeberfaellig <= 14
      ? 0
      : (saldo.tageUeberfaellig <= 30 ? 1 : (saldo.tageUeberfaellig <= 60 ? 2 : 3));
    alterungStufen[alterungIdx].anzahl += 1;
    alterungStufen[alterungIdx].betragBig += offenBig;

    posten.push(tief({
      ...saldo,
      mahnungGestoppt: gestoppt,
      stoppGrund: gestoppt
        ? (r.inKlaerung ? "in_klaerung" : (r.mahnstopp ? "mahnstopp" : (r.istTestrechnung ? "testrechnung" : saldo.status)))
        : null,
      naechsteMahnstufe,
      mahngebuehrCent: naechsteMahnstufe ? naechsteMahnstufe.mahngebuehrCent : 0,
    }));
  }

  const alterung = alterungStufen.map((b) => {
    const betragCent = ausBigIntCent(b.betragBig);
    return tief({
      id: b.id,
      label: b.label,
      anzahl: b.anzahl,
      betragCent,
      betragEuro: betragCent / 100,
    });
  });

  return tief({
    stichtag,
    autoMahnungLiveFreigegeben: autoMahnungLiveFreigegeben({ stichtag }),
    summeOffenCent: ausBigIntCent(summeOffen),
    summeUeberfaelligCent: ausBigIntCent(summeUeberfaellig),
    alterung,
    posten,
  });
}

/**
 * Löst eine Mahnstufe streng fail-closed aus (solange
 * `pruefeAutoMahnungLive(...)` nicht aktiv ist bzw. `liveFreigegeben !== true`,
 * erfolgt keinerlei Versand oder Eskalation; keine rückwirkende Mahnung vor `aktiviertAm`).
 * Der Mailversand läuft über `mahnungVersenden()` in `./rechnung-versand-archiv.mjs`
 * (gemeinsamer fail-closed `post.mjs`/`post-smtp.mjs`-Transportadapter).
 */
export function mahnungAusloesen(zustand, eingabe) {
  if (!eingabe || typeof eingabe !== "object") return { ok: false, code: "EINGABE_UNGUELTIG", fehler: "Mahndaten fehlen." };
  const mahnPruef = pruefeAutoMahnungLive({
    stichtag: eingabe.stichtag,
  });
  const liveFrei = eingabe.liveFreigegeben === true && mahnPruef.aktiv === true;
  if (!liveFrei) {
    return {
      ok: false,
      code: mahnPruef.code === "RUECKWIRKUNG_GESPERRT" ? "RUECKWIRKUNG_GESPERRT" : "AUTO_MAHNUNG_GESPERRT",
      fehler: mahnPruef.code === "RUECKWIRKUNG_GESPERRT" || mahnPruef.code === "NOTAUS_AKTIV" || mahnPruef.code === "AKTIVIERT_AM_UNGUELTIG"
        ? mahnPruef.grund
        : "Automatisches Mahnwesen ist nicht freigegeben.",
    };
  }
  const r = zustand.rechnungen.find((x) => x.id === String(eingabe.rechnungId));
  if (!r) return { ok: false, code: "RECHNUNG_NICHT_GEFUNDEN", fehler: "Rechnung nicht gefunden." };
  const kontextCheck = mandantUndWaehrungPruefen(eingabe, r);
  if (!kontextCheck.ok) return kontextCheck;
  if (!istIsoDatum(eingabe.stichtag)) return { ok: false, code: "DATUM_UNGUELTIG", fehler: "stichtag muss JJJJ-MM-TT sein." };
  const mahnRechPruef = pruefeAutoMahnungLive({
    stichtag: eingabe.stichtag,
    faelligAm: r.faelligAm,
  });
  if (!mahnRechPruef.aktiv) {
    return {
      ok: false,
      code: mahnRechPruef.code === "RUECKWIRKUNG_GESPERRT" ? "RUECKWIRKUNG_GESPERRT" : "AUTO_MAHNUNG_GESPERRT",
      fehler: mahnRechPruef.grund || "Rückwirkende automatische Mahnung ist gesperrt.",
    };
  }
  const urheber = sauberText(eingabe.urheber, 120);
  if (!urheber) return { ok: false, code: "URHEBER_FEHLT", fehler: "urheber ist Pflicht." };

  const saldo = rechnungSaldoBerechnen(zustand, r.id, {
    stichtag: eingabe.stichtag,
    verzugAuswertenFn: eingabe.verzugAuswertenFn,
  });
  if (r.inKlaerung || r.mahnstopp || r.istTestrechnung || saldo.offenerSaldoCent <= 0
    || saldo.status === "bezahlt" || saldo.status === "storniert" || saldo.status === "erstattet") {
    return { ok: false, code: "MAHNUNG_GESTOPPT", fehler: "Rechnung ist ausgeglichen, storniert oder in Klärung." };
  }
  const stufen = Array.isArray(eingabe.stufen) && eingabe.stufen.length ? eingabe.stufen : STANDARD_MAHNSTUFEN;
  const ziel = stufen.find((s) => s.stufe === eingabe.stufe);
  if (!ziel) return { ok: false, code: "MAHNSTUFE_UNGUELTIG", fehler: "Unbekannte Mahnstufe." };
  if (zustand.mahnverlauf.some((m) => m.rechnungId === r.id && m.stufe === ziel.stufe)) {
    return { ok: false, code: "MAHNSTUFE_BEREITS_AUSGELOEST", fehler: "Diese Mahnstufe wurde für die Rechnung bereits ausgelöst." };
  }
  if (zustand.mahnverlauf.some((m) => m.rechnungId === r.id && Number.isFinite(m.stufe) && m.stufe > ziel.stufe)) {
    return { ok: false, code: "MAHNSTUFE_RUECKSCHRITT", fehler: "Eine höhere Mahnstufe wurde für die Rechnung bereits ausgelöst (Monotonie)." };
  }
  if (saldo.tageUeberfaellig < ziel.tagNachFaelligkeit) {
    return { ok: false, code: "MAHNSTUFE_NOCH_NICHT_FAELLIG", fehler: "Mahnstufe ist zeitlich noch nicht erreicht." };
  }

  const gebuehr = Number.isSafeInteger(ziel.mahngebuehrCent) && ziel.mahngebuehrCent >= 0 ? ziel.mahngebuehrCent : 0;
  const eintrag = tief({
    id: `wr06-mh-${zustand.mahnverlauf.length + 1}`,
    rechnungId: r.id,
    mandantId: r.mandantId,
    stufe: ziel.stufe,
    schluessel: ziel.schluessel,
    datum: eingabe.stichtag,
    mahngebuehrCent: gebuehr,
    offenerSaldoCent: saldo.offenerSaldoCent,
    urheber,
  });
  const neuBasis = { ...zustand, mahnverlauf: [...zustand.mahnverlauf, eintrag] };
  const audit = auditEintrag(neuBasis, {
    zeit: eingabe.stichtag,
    aktion: "mahnung_ausgeloest",
    mandantId: r.mandantId,
    rechnungId: r.id,
    stufe: ziel.stufe,
    mahngebuehrCent: gebuehr,
    urheber,
  });
  return { ok: true, zustand: tief({ ...neuBasis, audit: [...zustand.audit, audit] }), mahnung: eintrag };
}
