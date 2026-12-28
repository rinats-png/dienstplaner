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

import { auditDetailsBereinigen } from "../zahlungsadapter.mjs";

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
const BUCHUNGS_ARTEN = new Set(["zahlung", "erstattung", "ruecklastschrift"]);
const BUCHUNGS_QUELLEN = new Set(["manuell", "auto"]);
const TAGE_MS = 86_400_000;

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
  return tief({
    id: String(r.id),
    mandantId: String(r.mandantId),
    rechnungsNummer: String(r.rechnungsNummer),
    ausgestelltAm: r.ausgestelltAm,
    faelligAm,
    zahlungszielTage,
    nettoCent,
    bruttoCent,
    waehrung,
    istEntwurf: r.istEntwurf === true,
    istTestrechnung: r.istTestrechnung === true,
    inKlaerung: r.inKlaerung === true,
    mahnstopp: r.mahnstopp === true,
    kulanzVerlaengertBis: istIsoDatum(r.kulanzVerlaengertBis) ? r.kulanzVerlaengertBis : null,
  });
}

function auditEintrag(zustand, eintrag) {
  const bereinigt = auditDetailsBereinigen(eintrag);
  const nr = zustand.audit.length + 1;
  return tief({ id: `wr06-aud-${nr}`, ...bereinigt });
}

/**
 * Erzeugt einen unveränderlichen Ausgangszustand für Rechnungen, Korrekturen,
 * Zahlungsbuchungen und Mahnverlauf.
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
    buchungen: Array.isArray(eingabe.buchungen) ? eingabe.buchungen.map((b) => ({ ...b })) : [],
    mahnverlauf: Array.isArray(eingabe.mahnverlauf) ? eingabe.mahnverlauf.map((m) => ({ ...m })) : [],
    ereignisIds: Array.isArray(eingabe.ereignisIds) ? [...new Set(eingabe.ereignisIds.map(String))] : [],
    audit: Array.isArray(eingabe.audit) ? eingabe.audit.map((a) => ({ ...a })) : [],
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
    }
  }

  const nettoBezahlt = eingegangen - erstattet - ruecklast;
  const positivBezahlt = nettoBezahlt > 0n ? nettoBezahlt : 0n;
  const offenerSaldo = effektivesBrutto > positivBezahlt ? effektivesBrutto - positivBezahlt : 0n;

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
  } else if (letztesNegativArt === "ruecklastschrift" && offenerSaldo > 0n) {
    status = "ruecklastschrift";
  } else if (erstattet > 0n && eingegangen > 0n && nettoBezahlt <= 0n) {
    status = "erstattet";
  } else if (effektivesBrutto === 0n) {
    status = "bezahlt";
  } else if (nettoBezahlt >= effektivesBrutto) {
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
    nettoBezahltCent: ausBigIntCent(nettoBezahlt),
    offenerSaldoCent: ausBigIntCent(offenerSaldo),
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
  if (art === "storno") {
    bruttoBig = maxBrutto;
    nettoBig = maxNetto;
  } else {
    try {
      bruttoBig = zuBigIntCent(eingabe.betragBruttoCent);
      nettoBig = eingabe.betragNettoCent !== undefined ? zuBigIntCent(eingabe.betragNettoCent) : bruttoBig;
    } catch {
      return { ok: false, code: "BETRAG_UNGUELTIG", fehler: "Korrekturbeträge müssen sichere Ganzzahlen in Cent sein." };
    }
    if (bruttoBig <= 0n || nettoBig < 0n) {
      return { ok: false, code: "BETRAG_UNGUELTIG", fehler: "Korrekturbetrag muss positiv sein." };
    }
    if (bruttoBig > maxBrutto || nettoBig > maxNetto) {
      return { ok: false, code: "UEBERKORREKTUR_GESPERRT", fehler: "Korrektur/Gutschrift übersteigt den verbleibenden Rechnungsbetrag." };
    }
  }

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
    betragNettoCent: -ausBigIntCent(nettoBig),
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
  const sortierteStufen = [...stufen].sort((a, b) => a.tagNachFaelligkeit - b.tagNachFaelligkeit);

  const posten = [];
  let summeOffen = 0n;
  let summeUeberfaellig = 0n;

  for (const r of zustand.rechnungen) {
    if (r.istEntwurf) continue;
    const saldo = rechnungSaldoBerechnen(zustand, r.id, {
      stichtag,
      kulanzTage,
      verzugAuswertenFn: opt.verzugAuswertenFn,
    });
    if (saldo.offenerSaldoCent <= 0) continue;

    const bereitsGesendet = new Set(
      zustand.mahnverlauf.filter((m) => m.rechnungId === r.id).map((m) => m.stufe),
    );
    const gestoppt = r.mahnstopp === true
      || r.inKlaerung === true
      || r.istTestrechnung === true
      || saldo.status === "bezahlt"
      || saldo.status === "storniert"
      || saldo.status === "erstattet";

    let naechsteMahnstufe = null;
    if (!gestoppt && saldo.tageUeberfaellig > 0) {
      const faellige = sortierteStufen.filter(
        (s) => saldo.tageUeberfaellig >= s.tagNachFaelligkeit && !bereitsGesendet.has(s.stufe),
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

    summeOffen += zuBigIntCent(saldo.offenerSaldoCent);
    if (saldo.tageUeberfaellig > 0) summeUeberfaellig += zuBigIntCent(saldo.offenerSaldoCent);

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

  return tief({
    stichtag,
    autoMahnungLiveFreigegeben: AUTO_MAHNUNG_LIVE_FREIGEGEBEN,
    summeOffenCent: ausBigIntCent(summeOffen),
    summeUeberfaelligCent: ausBigIntCent(summeUeberfaellig),
    posten,
  });
}

/**
 * Löst eine Mahnstufe streng fail-closed aus (solange
 * `AUTO_MAHNUNG_LIVE_FREIGEGEBEN !== true` bzw. `liveFreigegeben !== true`,
 * erfolgt keinerlei Versand oder Eskalation).
 */
export function mahnungAusloesen(zustand, eingabe) {
  if (!eingabe || typeof eingabe !== "object") return { ok: false, code: "EINGABE_UNGUELTIG", fehler: "Mahndaten fehlen." };
  const liveFrei = eingabe.liveFreigegeben === true && AUTO_MAHNUNG_LIVE_FREIGEGEBEN === true;
  if (!liveFrei) {
    return { ok: false, code: "AUTO_MAHNUNG_GESPERRT", fehler: "Automatisches Mahnwesen ist nicht freigegeben." };
  }
  const r = zustand.rechnungen.find((x) => x.id === String(eingabe.rechnungId));
  if (!r) return { ok: false, code: "RECHNUNG_NICHT_GEFUNDEN", fehler: "Rechnung nicht gefunden." };
  const kontextCheck = mandantUndWaehrungPruefen(eingabe, r);
  if (!kontextCheck.ok) return kontextCheck;
  if (!istIsoDatum(eingabe.stichtag)) return { ok: false, code: "DATUM_UNGUELTIG", fehler: "stichtag muss JJJJ-MM-TT sein." };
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
