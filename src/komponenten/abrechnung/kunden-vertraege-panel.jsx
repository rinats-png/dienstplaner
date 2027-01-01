/* Crystal-1.5-Komponente: Kunden, Angebote, Verträge & Excel-V4-Import-Vorschau.
   Tabs:
     1. Kunden
     2. Angebote (Versionshistorie + Umwandlungsvorschau Angebot -> Vertrag)
     3. Verträge (zeitliche Versionen, 60-Tage-Pilot / 30-Tage-Test Countdown, Verlängerung/Kündigung)
     4. Excel-V4-Import-Vorschau (Dateiauswahl, Dry-Run-Vorschautabelle, Duplikatwarnungen,
        Test-Übernahme mit 2FA-Code & LIVE_GESPERRT-Badge; leert veralteten Dateistatus bei Fehler/Übergröße)
   Null-sicher, SSR-sicher, 0 Demo-Fetches, 0 Inline-Stile, 0 Farb-Literale, 0 freie Systemuhr. */
import { useState, useEffect, useCallback, useRef, useId } from "react";
import { Card, CardHead, Btn, Pill, Inp, Field, Leer, Seg } from "../../ui/bausteine.jsx";
import { euroFormat } from "../../lib/testrechnung-html.js";
import { sitzungsKopf, zugangsdaten } from "../../speicher.js";
import { CODEFELD } from "../../lib/eingabefelder.js";
import "../../crystal15/abrechnung-modul.css";

export const STANDARD_API_BASE = "/api/abrechnung";
export const EXCEL_IMPORT_MAX_BYTES = 740 * 1024;
const ERLAUBTE_ENDUNGEN = Object.freeze([".xlsx"]);
const TAG_REGEX = /^\d{4}-\d{2}-\d{2}$/;

export const SPERREN_STANDARD = Object.freeze({
  LIVE_ZAHLUNG_FREIGEGEBEN: false,
  SEPA_AUTO_EINZUG_ERLAUBT: false,
  BUCHUNG_AKTIV: false,
  SELBSTBUCHUNG_FREIGEGEBEN: false,
});

export function sichereApiBase(wert) {
  if (typeof wert !== "string" || !wert || wert.startsWith("//") || !/^\/[A-Za-z0-9/_-]*$/.test(wert)) {
    return STANDARD_API_BASE;
  }
  return wert.length > 1 && wert.endsWith("/") ? wert.slice(0, -1) : wert;
}

function sperrenNormalisieren(sperrenRoh) {
  const basis = { ...SPERREN_STANDARD };
  if (istObjekt(sperrenRoh)) {
    for (const k of Object.keys(SPERREN_STANDARD)) basis[k] = sperrenRoh[k] === true;
    for (const [k, v] of Object.entries(sperrenRoh)) {
      if (/^AUTO_[A-Z0-9_]+_LIVE_FREIGEGEBEN$/.test(k)) basis[k] = v === true;
    }
  }
  return basis;
}

function schalterEintragAktiv(wert) {
  if (wert === true) return true;
  if (istObjekt(wert)) {
    return wert.aktiv === true && wert.freigegeben !== false && wert.wert !== false;
  }
  return false;
}

function freigabenNotAusAktiv(freigabenRoh) {
  return istObjekt(freigabenRoh) && (freigabenRoh.notAus === true || freigabenRoh.integritaetOk === false);
}

function sperrenAusFreigaben(freigabenRoh) {
  if (!istObjekt(freigabenRoh)) return null;
  if (freigabenNotAusAktiv(freigabenRoh)) return { ...SPERREN_STANDARD };
  if (istObjekt(freigabenRoh.schalter)) {
    const basis = { ...SPERREN_STANDARD };
    for (const k of Object.keys(SPERREN_STANDARD)) {
      basis[k] = schalterEintragAktiv(freigabenRoh.schalter[k]);
    }
    for (const [k, v] of Object.entries(freigabenRoh.schalter)) {
      if (/^AUTO_[A-Z0-9_]+_LIVE_FREIGEGEBEN$/.test(k)) {
        basis[k] = schalterEintragAktiv(v);
      }
    }
    return basis;
  }
  return sperrenNormalisieren(freigabenRoh);
}

function sperrenQuellenZusammenfuehren(sperrenRoh, freigabenRoh) {
  const a = istObjekt(sperrenRoh) ? sperrenNormalisieren(sperrenRoh) : null;
  const b = istObjekt(freigabenRoh) ? sperrenAusFreigaben(freigabenRoh) : null;
  if (a && b) {
    const ergebnis = { ...SPERREN_STANDARD };
    const schluessel = new Set([...Object.keys(a), ...Object.keys(b)]);
    for (const k of schluessel) {
      ergebnis[k] = a[k] === true && b[k] === true;
    }
    return ergebnis;
  }
  return a || b || null;
}

function istLiveGesperrt(sperren) {
  const s = istObjekt(sperren) ? sperren : SPERREN_STANDARD;
  for (const k of Object.keys(SPERREN_STANDARD)) {
    if (s[k] !== true) return true;
  }
  for (const [k, v] of Object.entries(s)) {
    if (/^AUTO_[A-Z0-9_]+_LIVE_FREIGEGEBEN$/.test(k) && v !== true) return true;
  }
  return false;
}

const TABS = Object.freeze([
  { id: "kunden", label: "Kunden" },
  { id: "angebote", label: "Angebote" },
  { id: "vertraege", label: "Verträge" },
  { id: "import", label: "Excel-V4-Import" },
]);

function istObjekt(x) {
  return !!x && typeof x === "object" && !Array.isArray(x);
}

/** Strikter UTC-Kalendertag ohne Systemuhr (`Date.UTC` + Schaltjahresprüfung). */
function tagZuUtcMs(tag) {
  if (typeof tag !== "string" || !TAG_REGEX.test(tag)) return null;
  const j = Number(tag.slice(0, 4));
  const m = Number(tag.slice(5, 7));
  const t = Number(tag.slice(8, 10));
  if (!Number.isInteger(j) || !Number.isInteger(m) || !Number.isInteger(t)) return null;
  if (m < 1 || m > 12 || t < 1 || t > 31) return null;
  const ms = Date.UTC(j, m - 1, t);
  const check = new Date(ms);
  if (check.getUTCFullYear() !== j || check.getUTCMonth() !== m - 1 || check.getUTCDate() !== t) return null;
  return ms;
}

/** Reine Resttageberechnung zwischen `stichtag` und `zielDatum` (0 freie Uhr). */
export function tageBisFrist(stichtag, zielDatum) {
  const startMs = tagZuUtcMs(stichtag);
  const zielMs = tagZuUtcMs(zielDatum);
  if (startMs === null || zielMs === null) return null;
  return Math.round((zielMs - startMs) / 86_400_000);
}

function bytesZuBase64(bytes) {
  let binaer = "";
  const schritt = 0x8000;
  for (let i = 0; i < bytes.length; i += schritt) {
    binaer += String.fromCharCode(...bytes.subarray(i, i + schritt));
  }
  return btoa(binaer);
}

/** Normalisiert die Vorschau-Antwort von `excelV4ImportVorschau` auf Tabellenzeilen und Duplikatwarnungen. */
export function excelVorschauAusApiNormalisieren(payload) {
  const p = istObjekt(payload) ? payload : {};
  let vorschau = [];
  if (Array.isArray(p.vorschau)) {
    vorschau = p.vorschau.filter(istObjekt);
  } else if (istObjekt(p.blaetter)) {
    const kunden = istObjekt(p.blaetter.Kunden) && Array.isArray(p.blaetter.Kunden.eintraege)
      ? p.blaetter.Kunden.eintraege.filter(istObjekt)
      : [];
    const vertraege = istObjekt(p.blaetter.Vertraege) && Array.isArray(p.blaetter.Vertraege.eintraege)
      ? p.blaetter.Vertraege.eintraege.filter(istObjekt)
      : [];
    for (const k of kunden) {
      vorschau.push({
        zeile: k._zeile ?? vorschau.length + 1,
        kundeName: k.Firma || k.firma || k.Unternehmensname || k.unternehmensname || k["Kunden-ID"] || k.kundeId || "Kunde",
        kundeId: k["Kunden-ID"] || k.kundeId || "",
        tarif: "Kundenstamm",
        preisversion: "V4",
        monatNetto: null,
        status: "ok",
      });
    }
    for (const v of vertraege) {
      vorschau.push({
        zeile: v._zeile ?? vorschau.length + 1,
        kundeName: v.Unternehmensname || v["Kunden-ID"] || v.kundeId || v["Vertrags-ID"] || "Vertrag",
        kundeId: v["Kunden-ID"] || v.kundeId || "",
        tarif: v.Tarif || v.tarif || "Vertrag",
        preisversion: v.Preisversion || v.preisversion || "V4",
        monatNetto: v.monatNetto ?? null,
        status: "ok",
      });
    }
    if (vorschau.length === 0) {
      for (const [blattName, blatt] of Object.entries(p.blaetter)) {
        if (istObjekt(blatt) && Number(blatt.zeilenAnzahl) > 0) {
          vorschau.push({
            zeile: "—",
            kundeName: `${blattName} (${Number(blatt.zeilenAnzahl)} Zeilen)`,
            tarif: "Blatt erkannt",
            preisversion: "V4",
            monatNetto: null,
            status: "ok",
          });
        }
      }
    }
  }
  const dubRoh = Array.isArray(p.duplikate)
    ? p.duplikate
    : (Array.isArray(p.dubletten) ? p.dubletten : []);
  const duplikate = dubRoh.filter(istObjekt).map((dup) => ({
    ...dup,
    zeile: dup.zeile ?? "—",
    hinweis: dup.hinweis || `${dup.blatt || "Blatt"}: ${dup.art || "Dublette"}${dup.schluessel ? ` (${dup.schluessel})` : ""}`,
  }));
  return {
    vorschauId: typeof p.vorschauId === "string" && p.vorschauId.trim() ? p.vorschauId.trim() : "",
    vorschau,
    duplikate,
  };
}

/** Validiert eine ausgewählte Excel-V4-Importdatei (.xlsx) fail-closed. */
export function excelImportDateiPruefen(datei, maxBytes = EXCEL_IMPORT_MAX_BYTES) {
  if (!datei || typeof datei !== "object") {
    return { ok: false, grund: "Keine Datei ausgewählt." };
  }
  const name = typeof datei.name === "string" ? datei.name.trim() : "";
  const lower = name.toLowerCase();
  if (!name || !ERLAUBTE_ENDUNGEN.some((end) => lower.endsWith(end))) {
    return { ok: false, grund: "Nur .xlsx Dateien sind zulässig." };
  }
  const groesse = Number(datei.size);
  if (!Number.isFinite(groesse) || groesse <= 0) {
    return { ok: false, grund: "Die ausgewählte Datei ist leer oder unlesbar." };
  }
  if (groesse > maxBytes) {
    return {
      ok: false,
      grund: `Die Datei überschreitet das Größenlimit (${Math.floor(maxBytes / 1024)} KB).`,
    };
  }
  return { ok: true, name, groesse };
}

function euroText(wert) {
  if (wert === null || wert === undefined || wert === "") return "—";
  const n = Number(wert);
  return Number.isFinite(n) ? euroFormat(n) : "—";
}

function statusTon(status) {
  const s = String(status || "").toLowerCase();
  if (s === "aktiv" || s === "angenommen" || s === "ok" || s === "gueltig") return "ok";
  if (s === "pilot" || s === "test" || s === "pruefen" || s === "warnung" || s === "auslaufend") return "warn";
  if (s === "gekuendigt" || s === "fehler" || s === "abgelehnt" || s === "gesperrt") return "danger";
  return "neutral";
}

function fristText(label, gesamtTage, endeDatum, stichtag) {
  if (!endeDatum) return null;
  const rest = tageBisFrist(stichtag, endeDatum);
  if (rest === null) return `${label} (${gesamtTage} Tage): bis ${endeDatum} (Stichtag fehlt)`;
  if (rest < 0) return `${label} (${gesamtTage} Tage): seit ${Math.abs(rest)} Tagen abgelaufen (${endeDatum})`;
  if (rest === 0) return `${label} (${gesamtTage} Tage): endet heute (${endeDatum})`;
  return `${label} (${gesamtTage} Tage): ${rest} Tage verbleibend (bis ${endeDatum})`;
}

function kundeNormalisieren(k) {
  if (!istObjekt(k)) return null;
  return {
    ...k,
    id: k.id || k.kundeId || k.kundenNummer || k.mandantId || "",
    name: k.name || k.unternehmensname || k.kundeName || k.kundeId || k.mandantId || "",
    status: k.status || (k.aktiv === false ? "inaktiv" : "erfasst"),
    tarif: k.tarif || k.tarifId || "",
    preisversion: k.preisversion || "",
    istNeukunde: typeof k.istNeukunde === "boolean" ? k.istNeukunde : null,
  };
}

function angebotNormalisieren(a) {
  if (!istObjekt(a)) return null;
  const versionenRoh = Array.isArray(a.versionen) ? a.versionen.filter(istObjekt) : [];
  const versionen = versionenRoh.map((ver) => {
    const nettoAusCent = istObjekt(ver.summen) && Number.isFinite(Number(ver.summen.nettoCent))
      ? Number(ver.summen.nettoCent) / 100
      : null;
    return {
      ...ver,
      datum: ver.datum || ver.erstelltAm || "",
      notiz: ver.notiz || ver.vermerk || "",
      monatNetto: ver.monatNetto ?? nettoAusCent,
    };
  });
  const letzte = versionen.length > 0 ? versionen[versionen.length - 1] : null;
  return {
    ...a,
    id: a.id || a.angebotId || "",
    kundeId: a.kundeId || a.kundenId || a.mandantId || "",
    kundeName: a.kundeName || a.unternehmensname || a.mandantId || a.kundenId || "",
    titel: a.titel || (a.tarifId ? `Angebot ${a.tarifId}` : "") || a.angebotId || "",
    status: a.status || "entwurf",
    gueltigBis: a.gueltigBis || "",
    monatNetto: a.monatNetto ?? (letzte ? letzte.monatNetto : null),
    versionen,
  };
}

function vertragNormalisieren(v) {
  if (!istObjekt(v)) return null;
  const versionenRoh = Array.isArray(v.versionen) ? v.versionen.filter(istObjekt) : [];
  const versionen = versionenRoh.map((tv) => ({
    ...tv,
    tarif: tv.tarif || tv.tarifId || "",
    grund: tv.grund || tv.vermerk || "",
    monatNetto: tv.monatNetto ?? (Number.isFinite(Number(tv.monatspreisNettoCent))
      ? Number(tv.monatspreisNettoCent) / 100
      : null),
  }));
  const letzte = versionen.length > 0 ? versionen[versionen.length - 1] : null;
  const phase = letzte && istObjekt(letzte.phase) ? letzte.phase : null;
  const zahlweiseLabel = letzte?.zahlweise === "jahr"
    ? "jährlich"
    : (letzte?.zahlweise === "monat" ? "monatlich" : "");
  const fristLabel = Number.isFinite(Number(letzte?.kuendigungsfristTage))
    ? `${Number(letzte.kuendigungsfristTage)} Tage`
    : "";
  return {
    ...v,
    id: v.id || v.vertragsId || "",
    kundeName: v.kundeName || v.unternehmensname || v.kundenId || v.mandantId || v.vertragsId || "",
    status: v.status || letzte?.vertragBasis?.status || letzte?.geplanterStatus || "unbekannt",
    tarif: v.tarif || letzte?.tarifId || "",
    verlaengerung: v.verlaengerung || zahlweiseLabel,
    kuendigungsfrist: v.kuendigungsfrist || fristLabel,
    gekuendigtZum: v.gekuendigtZum || letzte?.vertragsendeAm || "",
    pilotEnde: v.pilotEnde || v.pilotEndetAm || (
      (phase?.modus === "pilot" || phase?.art === "pilot")
        ? (phase.endDatum || phase.endetAm || "")
        : ""
    ),
    testEnde: v.testEnde || v.testEndetAm || (
      (phase?.modus === "regulaer" || phase?.modus === "test" || phase?.art === "test" || phase?.art === "regulaer")
        ? (phase.endDatum || phase.endetAm || "")
        : ""
    ),
    monatNetto: v.monatNetto ?? (Number.isFinite(Number(v.monatspreisNettoCent))
      ? Number(v.monatspreisNettoCent) / 100
      : null),
    versionen,
  };
}

function apiListeExtrahieren(json, bereichKey) {
  const nutz = istObjekt(json) && json.daten !== undefined ? json.daten : json;
  if (Array.isArray(nutz)) return nutz.filter(istObjekt);
  if (istObjekt(nutz)) {
    if (Array.isArray(nutz.eintraege)) return nutz.eintraege.filter(istObjekt);
    if (Array.isArray(nutz[bereichKey])) return nutz[bereichKey].filter(istObjekt);
  }
  return null;
}

function sperrenZusammenfuehren(liste) {
  let hat = false;
  const ergebnis = { ...SPERREN_STANDARD };
  for (const s of liste) {
    if (!istObjekt(s)) continue;
    const norm = sperrenAusFreigaben(s);
    if (!norm) continue;
    if (!hat) {
      for (const [k, v] of Object.entries(norm)) ergebnis[k] = v === true;
      hat = true;
    } else {
      for (const [k, v] of Object.entries(norm)) {
        ergebnis[k] = ergebnis[k] === true && v === true;
      }
      for (const k of Object.keys(ergebnis)) {
        if (!Object.prototype.hasOwnProperty.call(norm, k)) ergebnis[k] = false;
      }
    }
  }
  return hat ? ergebnis : null;
}

/** Strikte fail-closed Prüfung für die UI-Angebotsumwandlung (nur genau boolean true). */
export function angebotUmwandlungErlaubt({ serverFlag = false, propFlag = null, demo = false } = {}) {
  if (demo === true) return false;
  return serverFlag === true && (propFlag == null || propFlag === true);
}

/** Lädt Kunden, Angebote und Verträge fail-closed über die Abrechnungs-API. */
export async function kundenVertraegeLaden({
  apiBase = STANDARD_API_BASE,
  headers = null,
  fetchFn = globalThis.fetch,
} = {}) {
  if (typeof fetchFn !== "function") {
    return { ok: false, daten: null, sperren: null, umwandlungFreigegeben: false, fehler: "Keine HTTP-Schnittstelle verfügbar." };
  }
  const effApiBase = sichereApiBase(apiBase);
  const kopf = sitzungsKopf(headers);
  const endpunkte = [
    { key: "kunden", label: "Kunden", pfad: `${effApiBase}/kunden` },
    { key: "angebote", label: "Angebote", pfad: `${effApiBase}/angebote` },
    { key: "vertraege", label: "Verträge", pfad: `${effApiBase}/vertraege` },
  ];
  const ergebnisse = await Promise.all(endpunkte.map(async (ep) => {
    try {
      const res = await fetchFn(ep.pfad, {
        method: "GET",
        headers: kopf,
        credentials: "same-origin",
      });
      const json = await res.json().catch(() => null);
      const sperrenAntwort = sperrenQuellenZusammenfuehren(json?.sperren, json?.freigaben);
      if (!res || !res.ok || !json || json.ok === false) {
        const grund = (json && json.fehler) || (res && !res.ok ? `HTTP ${res.status}` : "Ungültige Serverantwort.");
        return { key: ep.key, ok: false, fehler: `${ep.label}: ${grund}`, sperren: sperrenAntwort, umwandlungFreigegeben: false };
      }
      const liste = apiListeExtrahieren(json, ep.key);
      if (!liste) {
        return { key: ep.key, ok: false, fehler: `${ep.label}: Unerwartetes Antwortformat.`, sperren: sperrenAntwort, umwandlungFreigegeben: false };
      }
      const umwFlag = ep.key === "angebote" && istObjekt(json.daten) && json.daten.umwandlungFreigegeben === true && !freigabenNotAusAktiv(json.freigaben);
      return { key: ep.key, ok: true, liste, sperren: sperrenAntwort, umwandlungFreigegeben: umwFlag };
    } catch (e) {
      return { key: ep.key, ok: false, fehler: `${ep.label}: ${(e && e.message) || "Abruf fehlgeschlagen."}`, sperren: null, umwandlungFreigegeben: false };
    }
  }));
  const sperren = sperrenZusammenfuehren(ergebnisse.map((r) => r.sperren));
  const fehlerListe = ergebnisse.filter((r) => !r.ok).map((r) => r.fehler);
  if (fehlerListe.length > 0) {
    return { ok: false, daten: null, sperren, umwandlungFreigegeben: false, fehler: fehlerListe.join(" · ") };
  }
  const nachKey = Object.fromEntries(ergebnisse.map((r) => [r.key, r.liste]));
  const angeboteErg = ergebnisse.find((r) => r.key === "angebote");
  return {
    ok: true,
    daten: {
      kunden: nachKey.kunden,
      angebote: nachKey.angebote,
      vertraege: nachKey.vertraege,
    },
    sperren,
    umwandlungFreigegeben: angeboteErg?.umwandlungFreigegeben === true,
    fehler: null,
  };
}

/** Formatiert eine ehrliche Statusmeldung zur Excel-V4-Import-Antwort ohne Falschbestätigung. */
export function excelImportAntwortMeldung(payload) {
  const p = istObjekt(payload) ? payload : {};
  if (p.ausgefuehrt !== true) {
    return {
      text: "Vorschau geprüft — keine Übernahme ausgeführt.",
      persistiert: false,
      ton: "warn",
    };
  }
  const anzahlVon = (w) => (Array.isArray(w) ? w.length : (Number.isSafeInteger(w) && w > 0 ? w : 0));
  const kundenAnz = Number.isFinite(Number(p.kundenAnzahl)) ? Number(p.kundenAnzahl) : 0;
  const vertraegeAnz = Number.isFinite(Number(p.vertraegeAnzahl)) ? Number(p.vertraegeAnzahl) : 0;
  const uebersprungeneKundenAnz = anzahlVon(p.uebersprungeneKunden);
  const uebersprungeneVertraegeAnz = anzahlVon(p.uebersprungeneVertraege);
  const duplikateAnz = anzahlVon(p.duplikate);
  const hinweise = [];
  if (uebersprungeneKundenAnz > 0) hinweise.push(`${uebersprungeneKundenAnz} Kunden übersprungen`);
  if (uebersprungeneVertraegeAnz > 0) hinweise.push(`${uebersprungeneVertraegeAnz} Verträge übersprungen`);
  if (duplikateAnz > 0) hinweise.push(`${duplikateAnz} Duplikat${duplikateAnz === 1 ? "" : "e"} erkannt`);
  const hinweisZusatz = hinweise.length > 0 ? ` (${hinweise.join(", ")})` : "";
  if (p.persistiert === true) {
    return {
      text: `Test-Import gespeichert: ${kundenAnz} Kunden, ${vertraegeAnz} Verträge${hinweisZusatz}.`,
      persistiert: true,
      ton: hinweise.length > 0 ? "warn" : "ok",
    };
  }
  return {
    text: `Testlauf geprüft (nicht dauerhaft gespeichert): ${kundenAnz} Kunden, ${vertraegeAnz} Verträge${hinweisZusatz}.`,
    persistiert: false,
    ton: "warn",
  };
}

function normalisiereDaten(eingang) {
  const d = istObjekt(eingang) ? eingang : {};
  return {
    kunden: Array.isArray(d.kunden) ? d.kunden.map(kundeNormalisieren).filter(Boolean) : [],
    angebote: Array.isArray(d.angebote) ? d.angebote.map(angebotNormalisieren).filter(Boolean) : [],
    vertraege: Array.isArray(d.vertraege) ? d.vertraege.map(vertragNormalisieren).filter(Boolean) : [],
    importVorschau: Array.isArray(d.importVorschau) ? d.importVorschau.filter(istObjekt) : [],
    vorschauId: typeof d.vorschauId === "string" && d.vorschauId.trim() ? d.vorschauId.trim() : "",
    duplikate: Array.isArray(d.duplikate) ? d.duplikate.filter(istObjekt) : [],
  };
}

export function KundenVertraegePanel({
  daten = null,
  initialDaten = null,
  stichtag = "",
  demo = false,
  headers = null,
  sperren = null,
  freigaben = null,
  umwandlungFreigegeben = null,
  initialTab = "kunden",
  maxImportBytes = EXCEL_IMPORT_MAX_BYTES,
  apiBase = STANDARD_API_BASE,
  refreshKey = 0,
  onDatenGeaendert = null,
}) {
  const basisId = useId();
  const istDemo = demo === true || (typeof zugangsdaten === "function" && zugangsdaten()?.demo === true);
  const effApiBase = sichereApiBase(apiBase);
  const quelle = daten ?? initialDaten;
  const hatQuelle = quelle !== null && quelle !== undefined;
  const initBasis = normalisiereDaten(quelle);

  const [geladenDaten, setGeladenDaten] = useState(null);
  const [serverSperren, setServerSperren] = useState(null);
  const [serverFreigaben, setServerFreigaben] = useState(null);
  const [serverUmwandlungFrei, setServerUmwandlungFrei] = useState(false);
  const [ladeStatus, setLadeStatus] = useState(istDemo ? "demo" : (hatQuelle ? "geladen" : "bereit"));
  const [ladeFehler, setLadeFehler] = useState(null);

  const basis = normalisiereDaten(hatQuelle ? quelle : geladenDaten);
  const propSperren = sperrenQuellenZusammenfuehren(sperren, freigaben);
  const effSperren = propSperren
    || sperrenQuellenZusammenfuehren(serverSperren, serverFreigaben)
    || { ...SPERREN_STANDARD };
  const liveGesperrt = istLiveGesperrt(effSperren);
  const notAusGesperrt = freigabenNotAusAktiv(freigaben) || freigabenNotAusAktiv(serverFreigaben);
  const effUmwandlungFrei = !notAusGesperrt && angebotUmwandlungErlaubt({
    serverFlag: serverUmwandlungFrei,
    propFlag: umwandlungFreigegeben,
    demo: istDemo,
  });

  const [umwandlungDialogId, setUmwandlungDialogId] = useState("");
  const [umwandlungStartTag, setUmwandlungStartTag] = useState(() => (TAG_REGEX.test(stichtag) ? stichtag : ""));
  const [umwandlungLaeuft, setUmwandlungLaeuft] = useState(false);

  const gueltigerStartTab = TABS.some((t) => t.id === initialTab) ? initialTab : "kunden";
  const [tab, setTab] = useState(gueltigerStartTab);
  const [suchbegriff, setSuchbegriff] = useState("");

  const [dateiName, setDateiName] = useState("");
  const [dateiGroesse, setDateiGroesse] = useState(0);
  const [dateiObj, setDateiObj] = useState(null);
  const [vorschauId, setVorschauId] = useState(() => initBasis.vorschauId);
  const [vorschau, setVorschau] = useState(() => initBasis.importVorschau);
  const [duplikate, setDuplikate] = useState(() => initBasis.duplikate);
  const [zweifaktorCode, setZweifaktorCode] = useState("");
  const [laeuft, setLaeuft] = useState(false);
  const [fehler, setFehler] = useState(null);
  const [meldung, setMeldung] = useState(null);
  const [meldungTon, setMeldungTon] = useState("ok");
  const dateiInputRef = useRef(null);
  const ladeLaufRef = useRef(0);
  const istMontiertRef = useRef(true);

  const headersRef = useRef(headers);
  headersRef.current = headers;

  useEffect(() => {
    istMontiertRef.current = true;
    return () => { istMontiertRef.current = false; };
  }, []);

  const laden = useCallback(async () => {
    if (istDemo || hatQuelle) return;
    const lauf = ++ladeLaufRef.current;
    setLadeStatus("laedt");
    setLadeFehler(null);
    const erg = await kundenVertraegeLaden({
      apiBase: effApiBase,
      headers: headersRef.current,
    });
    if (lauf !== ladeLaufRef.current || !istMontiertRef.current) return;
    if (erg.sperren) {
      setServerSperren(erg.sperren);
      setServerFreigaben(null);
    } else if (sperren === null && freigaben === null) {
      try {
        const frRes = await fetch("/api/betreiber/freigaben", {
          headers: sitzungsKopf(headersRef.current),
          credentials: "same-origin",
        });
        const frJson = frRes && frRes.ok ? await frRes.json().catch(() => null) : null;
        if (lauf !== ladeLaufRef.current || !istMontiertRef.current) return;
        setServerFreigaben(frJson && frJson.ok !== false ? frJson : null);
      } catch {
        if (lauf !== ladeLaufRef.current || !istMontiertRef.current) return;
        setServerFreigaben(null);
      }
    }
    setServerUmwandlungFrei(erg.umwandlungFreigegeben === true);
    if (!erg.ok) {
      setLadeStatus("fehler");
      setLadeFehler(erg.fehler || "Kunden, Angebote und Verträge konnten nicht geladen werden.");
      return;
    }
    setGeladenDaten(erg.daten);
    setLadeStatus("geladen");
  }, [istDemo, hatQuelle, effApiBase, sperren, freigaben]);

  useEffect(() => {
    if (!istDemo && !hatQuelle) laden();
  }, [istDemo, hatQuelle, laden, refreshKey]);

  const dateiStatusLeeren = () => {
    setDateiName("");
    setDateiGroesse(0);
    setDateiObj(null);
    setVorschauId("");
    setVorschau([]);
    setDuplikate([]);
    if (dateiInputRef.current) dateiInputRef.current.value = "";
  };

  const kundenGefiltert = basis.kunden.filter((k) => {
    const q = suchbegriff.trim().toLowerCase();
    if (!q) return true;
    const text = [k.id, k.name, k.tarif, k.status, k.preisversion].filter(Boolean).join(" ").toLowerCase();
    return text.includes(q);
  });

  const dateiAuswaehlen = (ev) => {
    setFehler(null);
    setMeldung(null);
    const datei = ev.target && ev.target.files ? ev.target.files[0] : null;
    if (!datei) {
      dateiStatusLeeren();
      return;
    }
    const pruef = excelImportDateiPruefen(datei, maxImportBytes);
    if (!pruef.ok) {
      dateiStatusLeeren();
      setFehler(pruef.grund);
      return;
    }
    setDateiName(pruef.name);
    setDateiGroesse(pruef.groesse);
    setDateiObj(datei);
    setVorschauId("");
    setVorschau([]);
    setDuplikate([]);
  };

  const vorschauLaden = async (ev) => {
    ev.preventDefault();
    if (istDemo) return;
    if (!dateiObj) {
      dateiStatusLeeren();
      setFehler("Bitte zuerst eine gültige Excel-V4-Datei (.xlsx) auswählen.");
      return;
    }
    if (!zweifaktorCode.trim()) {
      setFehler("Bitte einen frischen 2FA-Bestätigungscode eingeben.");
      return;
    }
    setLaeuft(true);
    setFehler(null);
    setMeldung(null);
    try {
      const puffer = typeof dateiObj.arrayBuffer === "function" ? new Uint8Array(await dateiObj.arrayBuffer()) : null;
      if (!puffer || puffer.byteLength === 0) {
        throw new Error("Die ausgewählte Datei konnte nicht gelesen werden.");
      }
      const res = await fetch(`${effApiBase}/excel-import`, {
        method: "POST",
        headers: sitzungsKopf(headersRef.current),
        credentials: "same-origin",
        body: JSON.stringify({
          aktion: "vorschau",
          modus: "vorschau",
          dateiname: dateiObj.name,
          xlsxBase64: bytesZuBase64(puffer),
          zweifaktorCode: zweifaktorCode.trim(),
        }),
      });
      const json = await res.json().catch(() => null);
      if (!res.ok || !json || json.ok === false) {
        const istFaktorOderRatenFehler = res.status === 401
          || res.status === 429
          || (res.status === 403 && Boolean(json && json.zweifaktor));
        if (!istFaktorOderRatenFehler) dateiStatusLeeren();
        throw new Error((json && json.fehler) || "Trockenlauf-Vorschau fehlgeschlagen.");
      }
      const payload = istObjekt(json.daten) ? json.daten : json;
      const norm = excelVorschauAusApiNormalisieren(payload);
      setVorschauId(norm.vorschauId);
      setVorschau(norm.vorschau);
      setDuplikate(norm.duplikate);
      setZweifaktorCode("");
      setMeldungTon("ok");
      setMeldung("Trockenlauf-Vorschau erstellt. Es wurden keine Verträge oder Rechnungen geändert.");
    } catch (e) {
      setZweifaktorCode("");
      setFehler((e && e.message) || "Trockenlauf-Vorschau fehlgeschlagen.");
    } finally {
      setLaeuft(false);
    }
  };

  const uebernahmeEingabePruefen = () => {
    if (!zweifaktorCode.trim()) {
      setFehler("Bitte einen frischen 2FA-Bestätigungscode eingeben.");
      return false;
    }
    if (vorschau.length === 0 || !vorschauId) {
      setFehler("Keine gültige Vorschau-ID vorhanden. Bitte zuerst eine Trockenlauf-Vorschau laden.");
      return false;
    }
    return true;
  };

  const importAntwortVerarbeiten = async (res) => {
    const json = await res.json().catch(() => null);
    const payload = json && istObjekt(json.daten) ? json.daten : json;
    if (!res.ok || !json || json.ok === false || (istObjekt(payload) && payload.ok === false)) {
      throw new Error((payload && payload.fehler) || (json && json.fehler) || "Excel-V4-Import konnte nicht bestätigt werden.");
    }
    const ergebnis = excelImportAntwortMeldung(payload);
    setZweifaktorCode("");
    setMeldungTon(ergebnis.ton);
    setMeldung(ergebnis.text);
    if (ergebnis.persistiert) {
      dateiStatusLeeren();
      if (typeof onDatenGeaendert === "function") onDatenGeaendert();
      if (!hatQuelle) await laden();
    }
  };

  const importBestaetigen = async (ev) => {
    ev.preventDefault();
    if (istDemo || liveGesperrt) return;
    await testImportBestaetigen();
  };

  const testImportBestaetigen = async (ev) => {
    if (ev && typeof ev.preventDefault === "function") ev.preventDefault();
    if (istDemo) return;
    if (!uebernahmeEingabePruefen()) return;
    setLaeuft(true);
    setFehler(null);
    setMeldung(null);
    try {
      const res = await fetch(`${effApiBase}/excel-import`, {
        method: "POST",
        headers: sitzungsKopf(headersRef.current),
        credentials: "same-origin",
        body: JSON.stringify({
          aktion: "uebernehmen",
          modus: "test",
          ...(dateiName ? { dateiname: dateiName } : {}),
          vorschauId,
          vorschauBestaetigt: true,
          zweifaktorCode: zweifaktorCode.trim(),
        }),
      });
      await importAntwortVerarbeiten(res);
    } catch (e) {
      setZweifaktorCode("");
      setFehler((e && e.message) || "Test-Übernahme konnte nicht bestätigt werden.");
    } finally {
      setLaeuft(false);
    }
  };

  const panelId = `${basisId}-panel`;
  const panelTitelId = `${basisId}-panel-titel`;

  return (
    <Card className="c15-kv-karte" aria-busy={ladeStatus === "laedt" ? "true" : undefined}>
      <CardHead>Kunden, Angebote, Verträge &amp; Excel-V4-Import</CardHead>

      <div className="c15-kv-kopf">
        <div className="c15-kv-kopf-gruppe">
          <Pill size="sm" tone={liveGesperrt ? "warn" : "danger"}>
            {liveGesperrt ? "LIVE_GESPERRT" : "Live-Flag aktiv"}
          </Pill>
          {typeof stichtag === "string" && TAG_REGEX.test(stichtag) && (
            <Pill size="sm" tone="neutral">{`Stichtag: ${stichtag}`}</Pill>
          )}
        </div>
        <div className="c15-kv-sperren">
          <Pill size="sm" tone="neutral">{`Kunden: ${basis.kunden.length}`}</Pill>
          <Pill size="sm" tone="neutral">{`Angebote: ${basis.angebote.length}`}</Pill>
          <Pill size="sm" tone="neutral">{`Verträge: ${basis.vertraege.length}`}</Pill>
          {!istDemo && !hatQuelle && (
            <Btn size="sm" kind="quiet" disabled={ladeStatus === "laedt" || laeuft} onClick={laden}>
              Aktualisieren
            </Btn>
          )}
        </div>
      </div>

      {istDemo && (
        <p className="c15-kv-meldung-ok" role="status">
          Demo-Ansicht: Keine Netzabfragen, keine Imports und keine Vertragsänderungen.
        </p>
      )}
      {ladeStatus === "laedt" && (
        <p className="c15-kv-meldung-warn" role="status" aria-live="polite">
          Kunden, Angebote und Verträge werden geladen …
        </p>
      )}
      {ladeFehler && (
        <div className="c15-kv-meldung-fehler" role="alert">
          <div className="c15-kv-aktionen">
            <span>{ladeFehler}</span>
            {!istDemo && !hatQuelle && (
              <Btn size="sm" kind="quiet" disabled={ladeStatus === "laedt"} onClick={laden}>
                Erneut versuchen
              </Btn>
            )}
          </div>
        </div>
      )}
      {fehler && <p className="c15-kv-meldung-fehler" role="alert">{fehler}</p>}
      {meldung && (
        <p
          className={meldungTon === "warn" ? "c15-kv-meldung-warn" : "c15-kv-meldung-ok"}
          role="status"
          aria-live="polite"
        >
          {meldung}
        </p>
      )}

      <div className="c15-kv-tabs">
        <Seg
          value={tab}
          onChange={setTab}
          options={TABS}
          panelId={panelId}
          label="Bereiche für Kunden, Angebote, Verträge und Excel-V4-Import"
        />
      </div>

      <div id={panelId} role="tabpanel" aria-labelledby={panelTitelId} className="c15-kv-bereich">
        {tab === "kunden" && (
          <>
            <h3 id={panelTitelId} className="c15-kv-titel">Kundenbestand</h3>
            <div className="c15-kv-form-reihe">
              <Field label="Kunden filtern (Name, ID, Tarif, Status)">
                <Inp
                  type="search"
                  value={suchbegriff}
                  placeholder="z. B. Pflege, Basis, aktiv"
                  onChange={(e) => setSuchbegriff(e.target.value)}
                />
              </Field>
            </div>
            {kundenGefiltert.length === 0 ? (
              <Leer
                titel="Keine Kunden im aktuellen Filter"
                text="Sobald Kundendaten geladen sind, erscheinen Tarif, Preisversion und Neukunden-/Bestandskundenstatus."
              />
            ) : (
              <div className="c15-kv-liste">
                {kundenGefiltert.map((k, idx) => (
                  <div key={typeof k.id === "string" && k.id ? k.id : `k-${idx}`} className="c15-kv-zeile">
                    <div className="c15-kv-zeile-info">
                      <div className="c15-kv-zeile-kopf">
                        <span className="c15-kv-zeile-titel">{String(k.name || k.id || `Kunde ${idx + 1}`)}</span>
                        <Pill size="sm" tone={statusTon(k.status)}>{String(k.status || "unbekannt")}</Pill>
                        {typeof k.istNeukunde === "boolean" ? (
                          <Pill size="sm" tone={k.istNeukunde ? "accent" : "ok"}>
                            {k.istNeukunde ? "Neukunde" : "Bestandskunde"}
                          </Pill>
                        ) : (
                          <Pill size="sm" tone="warn">Altbestand prüfen</Pill>
                        )}
                      </div>
                      <span className="c15-kv-zeile-meta">
                        {`ID: ${k.id || "—"} · Tarif: ${k.tarif || "—"} · Preisversion: ${k.preisversion || "—"}`}
                      </span>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </>
        )}

        {tab === "angebote" && (
          <>
            <h3 id={panelTitelId} className="c15-kv-titel">Angebote (Versionshistorie &amp; Umwandlungsvorschau)</h3>
            {basis.angebote.length === 0 ? (
              <Leer
                titel="Keine Angebote vorhanden"
                text="Angebote werden mit vollständiger Versionshistorie und unverbindlicher Umwandlungsvorschau angezeigt."
              />
            ) : (
              <div className="c15-kv-liste">
                {basis.angebote.map((a, idx) => {
                  const versionen = Array.isArray(a.versionen) ? a.versionen.filter(istObjekt) : [];
                  const umw = istObjekt(a.umwandlungsvorschau) ? a.umwandlungsvorschau : null;
                  return (
                    <div key={typeof a.id === "string" && a.id ? a.id : `a-${idx}`} className="c15-kv-zeile">
                      <div className="c15-kv-zeile-info">
                        <div className="c15-kv-zeile-kopf">
                          <span className="c15-kv-zeile-titel">{String(a.titel || a.kundeName || a.id || `Angebot ${idx + 1}`)}</span>
                          <Pill size="sm" tone={statusTon(a.status)}>{String(a.status || "entwurf")}</Pill>
                          {liveGesperrt && <Pill size="sm" tone="warn">LIVE_GESPERRT</Pill>}
                        </div>
                        <span className="c15-kv-zeile-meta">
                          {`ID: ${a.id || "—"} · Kunde: ${a.kundeName || a.kundeId || "—"} · Gültig bis: ${a.gueltigBis || "—"}`}
                        </span>

                        {versionen.length > 0 && (
                          <div className="c15-kv-unterbox">
                            <strong className="c15-kv-zeile-meta">Versionshistorie</strong>
                            <ul className="c15-kv-versionen">
                              {versionen.map((ver, vIdx) => (
                                <li key={`${a.id || idx}-v-${vIdx}`} className="c15-kv-version">
                                  <span>
                                    {`v${ver.version || vIdx + 1} · ${ver.datum || "—"} · ${ver.status || "entwurf"}${ver.notiz ? ` · ${ver.notiz}` : ""}`}
                                  </span>
                                  <span>{euroText(ver.monatNetto)}</span>
                                </li>
                              ))}
                            </ul>
                          </div>
                        )}

                        {umw && (
                          <div className="c15-kv-unterbox">
                            <strong className="c15-kv-zeile-meta">Umwandlungsvorschau (Angebot → Vertrag, unverbindlich)</strong>
                            <span className="c15-kv-zeile-meta">
                              {`Zieltarif: ${umw.tarif || "—"} · Monatlich: ${euroText(umw.monatNetto)} · Jährlich: ${euroText(umw.jahrNetto)} · Kondition: ${umw.kondition || "—"}`}
                            </span>
                            <div className="c15-kv-aktionen">
                              {(!effUmwandlungFrei || a.status === "uebernommen" || a.status === "abgelehnt") ? (
                                <Btn size="sm" kind="quiet" disabled>
                                  {a.status === "uebernommen" ? "Bereits übernommen" : "Umwandlung gesperrt (Vorschau)"}
                                </Btn>
                              ) : umwandlungDialogId === a.id ? (
                                <div className="c15-kv-unterbox">
                                  <Field label="Vertragsbeginn (JJJJ-MM-TT)">
                                    <Inp
                                      type="date"
                                      value={umwandlungStartTag}
                                      onChange={(ev) => setUmwandlungStartTag(ev.target.value)}
                                    />
                                  </Field>
                                  <Field label="2FA-Bestätigungscode">
                                    <Inp
                                      {...CODEFELD}
                                      value={zweifaktorCode}
                                      maxLength={16}
                                      placeholder="6-stelliger Code"
                                      disabled={umwandlungLaeuft}
                                      onChange={(ev) => setZweifaktorCode(ev.target.value)}
                                    />
                                  </Field>
                                  <span className="c15-kv-zeile-meta">
                                    Idempotente Übernahme (wiederholter Klick erzeugt keinen zweiten Vertrag).
                                  </span>
                                  <div className="c15-kv-aktionen">
                                    <Btn
                                      type="button"
                                      size="sm"
                                      disabled={umwandlungLaeuft || !TAG_REGEX.test(umwandlungStartTag)}
                                      onClick={async () => {
                                        if (istDemo || !effUmwandlungFrei || umwandlungLaeuft || !TAG_REGEX.test(umwandlungStartTag)) return;
                                        if (!zweifaktorCode.trim()) {
                                          setFehler("Bitte einen frischen 2FA-Bestätigungscode eingeben.");
                                          return;
                                        }
                                        setUmwandlungLaeuft(true);
                                        setFehler(null);
                                        setMeldung(null);
                                        try {
                                          const kopfPost = { ...sitzungsKopf(headersRef.current) };
                                          if (!Object.keys(kopfPost).some((k) => k.toLowerCase() === "content-type")) {
                                            kopfPost["Content-Type"] = "application/json";
                                          }
                                          const res = await fetch(`${effApiBase}/angebote`, {
                                            method: "POST",
                                            headers: kopfPost,
                                            credentials: "same-origin",
                                            body: JSON.stringify({
                                              aktion: "uebernehmen",
                                              angebotId: a.id,
                                              idempotenzKey: `umw:${a.id}:${umwandlungStartTag}`,
                                              zweifaktorCode: zweifaktorCode.trim(),
                                              optionen: {
                                                vertragStartDatum: umwandlungStartTag,
                                                stichtag: TAG_REGEX.test(stichtag) ? stichtag : umwandlungStartTag,
                                              },
                                            }),
                                          });
                                          const json = await res.json().catch(() => null);
                                          if (!res.ok || !json || json.ok === false) {
                                            throw new Error((json && json.fehler) || "Angebotsumwandlung fehlgeschlagen.");
                                          }
                                          const payload = istObjekt(json.daten) ? json.daten : json;
                                          setZweifaktorCode("");
                                          setUmwandlungDialogId("");
                                          setMeldungTon("ok");
                                          setMeldung(
                                            payload.idempotent === true
                                              ? `Angebot „${a.id}“ war bereits übernommen (idempotent bestätigt).`
                                              : `Angebot „${a.id}“ wurde in einen Vertrag übernommen.`,
                                          );
                                          if (typeof onDatenGeaendert === "function") onDatenGeaendert();
                                          if (!hatQuelle) await laden();
                                        } catch (e) {
                                          setZweifaktorCode("");
                                          setFehler((e && e.message) || "Angebotsumwandlung fehlgeschlagen.");
                                        } finally {
                                          setUmwandlungLaeuft(false);
                                        }
                                      }}
                                    >
                                      {umwandlungLaeuft ? "Übernimmt…" : "Bestätigen & übernehmen"}
                                    </Btn>
                                    <Btn
                                      type="button"
                                      size="sm"
                                      kind="quiet"
                                      disabled={umwandlungLaeuft}
                                      onClick={() => {
                                        setZweifaktorCode("");
                                        setUmwandlungDialogId("");
                                      }}
                                    >
                                      Abbrechen
                                    </Btn>
                                  </div>
                                </div>
                              ) : (
                                <Btn
                                  type="button"
                                  size="sm"
                                  kind="quiet"
                                  disabled={umwandlungLaeuft}
                                  onClick={() => {
                                    setFehler(null);
                                    setMeldung(null);
                                    setZweifaktorCode("");
                                    setUmwandlungStartTag(TAG_REGEX.test(stichtag) ? stichtag : "");
                                    setUmwandlungDialogId(a.id);
                                  }}
                                >
                                  In Vertrag übernehmen…
                                </Btn>
                              )}
                            </div>
                          </div>
                        )}
                      </div>
                      <span className="c15-kv-betrag">{euroText(a.monatNetto)}</span>
                    </div>
                  );
                })}
              </div>
            )}
          </>
        )}

        {tab === "vertraege" && (
          <>
            <h3 id={panelTitelId} className="c15-kv-titel">Verträge (zeitliche Versionen, Pilot-/Test-Countdowns, Verlängerung &amp; Kündigung)</h3>
            {basis.vertraege.length === 0 ? (
              <Leer
                titel="Keine Verträge vorhanden"
                text="Zeitliche Vertragsversionen, 60-Tage-Pilotfristen, 30-Tage-Testphasen sowie Verlängerungs- und Kündigungsdaten erscheinen hier."
              />
            ) : (
              <div className="c15-kv-liste">
                {basis.vertraege.map((v, idx) => {
                  const versionen = Array.isArray(v.versionen) ? v.versionen.filter(istObjekt) : [];
                  const pilotHinweis = fristText("Pilotphase", 60, v.pilotEnde, stichtag);
                  const testHinweis = fristText("Testphase", 30, v.testEnde, stichtag);
                  const pilotRest = v.pilotEnde ? tageBisFrist(stichtag, v.pilotEnde) : null;
                  const testRest = v.testEnde ? tageBisFrist(stichtag, v.testEnde) : null;
                  return (
                    <div key={typeof v.id === "string" && v.id ? v.id : `v-${idx}`} className="c15-kv-zeile">
                      <div className="c15-kv-zeile-info">
                        <div className="c15-kv-zeile-kopf">
                          <span className="c15-kv-zeile-titel">{String(v.kundeName || v.id || `Vertrag ${idx + 1}`)}</span>
                          <Pill size="sm" tone={statusTon(v.status)}>{String(v.status || "aktiv")}</Pill>
                          {pilotHinweis && (
                            <Pill size="sm" tone={pilotRest !== null && pilotRest <= 14 ? "warn" : "neutral"}>
                              {pilotHinweis}
                            </Pill>
                          )}
                          {testHinweis && (
                            <Pill size="sm" tone={testRest !== null && testRest <= 7 ? "warn" : "neutral"}>
                              {testHinweis}
                            </Pill>
                          )}
                        </div>
                        <span className="c15-kv-zeile-meta">
                          {`ID: ${v.id || "—"} · Tarif: ${v.tarif || "—"} · Verlängerung: ${v.verlaengerung || "—"} · Kündigungsfrist: ${v.kuendigungsfrist || "—"}${v.gekuendigtZum ? ` · Gekündigt zum: ${v.gekuendigtZum}` : ""}`}
                        </span>

                        {versionen.length > 0 && (
                          <div className="c15-kv-unterbox">
                            <strong className="c15-kv-zeile-meta">Zeitliche Vertragsversionen</strong>
                            <ul className="c15-kv-versionen">
                              {versionen.map((tv, tvIdx) => (
                                <li key={`${v.id || idx}-tv-${tvIdx}`} className="c15-kv-version">
                                  <span>
                                    {`v${tv.version || tvIdx + 1} · ${tv.gueltigAb || "—"} bis ${tv.gueltigBis || "offen"} · ${tv.tarif || "—"}${tv.grund ? ` · ${tv.grund}` : ""}`}
                                  </span>
                                  <span>{euroText(tv.monatNetto)}</span>
                                </li>
                              ))}
                            </ul>
                          </div>
                        )}
                      </div>
                      <span className="c15-kv-betrag">{euroText(v.monatNetto)}</span>
                    </div>
                  );
                })}
              </div>
            )}
          </>
        )}

        {tab === "import" && (
          <>
            <div className="c15-kv-zeile-kopf">
              <h3 id={panelTitelId} className="c15-kv-titel">Excel-V4-Import-Vorschau (Trockenlauf)</h3>
              {liveGesperrt && <Pill size="sm" tone="warn">LIVE_GESPERRT</Pill>}
            </div>
            <p className="c15-kv-hinweis">
              Dateiauswahl (.xlsx, max. {Math.floor(maxImportBytes / 1024)} KB). Fehlerhafte, leere oder zu große Dateien werden sofort abgewiesen und leeren den bisherigen Dateistatus.
            </p>

            <form className="c15-kv-form" onSubmit={vorschauLaden}>
              <div className="c15-kv-form-reihe">
                <Field label="Excel-V4-Datei auswählen">
                  <input
                    ref={dateiInputRef}
                    type="file"
                    accept=".xlsx"
                    className="c15-kv-datei"
                    disabled={istDemo || laeuft}
                    onChange={dateiAuswaehlen}
                  />
                </Field>
                <Field label="2FA-Bestätigungscode (Vorschau & Übernahme)">
                  <Inp
                    {...CODEFELD}
                    value={zweifaktorCode}
                    maxLength={16}
                    placeholder="6-stelliger Code"
                    disabled={istDemo || laeuft}
                    onChange={(e) => setZweifaktorCode(e.target.value)}
                  />
                </Field>
                <div className="c15-kv-aktionen">
                  <Btn type="submit" size="sm" disabled={istDemo || laeuft || !dateiObj}>
                    Trockenlauf-Vorschau laden
                  </Btn>
                  {dateiName && (
                    <Pill size="sm" tone="neutral">{`${dateiName} (${Math.ceil(dateiGroesse / 1024)} KB)`}</Pill>
                  )}
                </div>
              </div>
            </form>

            {duplikate.length > 0 && (
              <div className="c15-kv-liste" role="alert" aria-label="Duplikatwarnungen">
                {duplikate.map((dup, idx) => (
                  <div key={`dup-${idx}`} className="c15-kv-duplikat">
                    {`! Duplikatwarnung (Zeile ${dup.zeile ?? "—"}): ${dup.hinweis || dup.schluessel || "Möglicher Doppeleintrag erkannt."}`}
                  </div>
                ))}
              </div>
            )}

            {vorschau.length === 0 ? (
              <Leer
                titel="Keine Import-Vorschau geladen"
                text="Nach einer erfolgreichen Trockenlauf-Prüfung erscheinen erkannte Zeilen, Zieltarife und Duplikatwarnungen hier."
              />
            ) : (
              <div className="c15-kv-scroll" role="region" tabIndex={0} aria-label="Vorschau Excel-V4-Import">
                <table className="c15-kv-tabelle">
                  <thead>
                    <tr>
                      <th scope="col">Zeile</th>
                      <th scope="col">Kunde</th>
                      <th scope="col">Tarif</th>
                      <th scope="col">Preisversion</th>
                      <th scope="col" className="c15-kv-zahl">Monat (netto)</th>
                      <th scope="col">Prüfung</th>
                    </tr>
                  </thead>
                  <tbody>
                    {vorschau.map((z, idx) => (
                      <tr key={`imp-${idx}`}>
                        <td>{z.zeile ?? idx + 1}</td>
                        <td>{String(z.kundeName || z.kundeId || "—")}</td>
                        <td>{String(z.tarif || "—")}</td>
                        <td>{String(z.preisversion || "—")}</td>
                        <td className="c15-kv-zahl">{euroText(z.monatNetto)}</td>
                        <td>
                          <Pill size="sm" tone={statusTon(z.status)}>
                            {String(z.status || "pruefen")}
                          </Pill>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}

            <form className="c15-kv-form" onSubmit={importBestaetigen}>
              <div className="c15-kv-form-reihe">
                <div className="c15-kv-aktionen">
                  <Btn
                    type="button"
                    size="sm"
                    kind="primary"
                    disabled={istDemo || laeuft || vorschau.length === 0 || !vorschauId || !zweifaktorCode.trim()}
                    onClick={testImportBestaetigen}
                  >
                    Test-Import mit 2FA bestätigen
                  </Btn>
                  {liveGesperrt && (
                    <>
                      <Btn type="button" size="sm" kind="quiet" disabled>
                        Import gesperrt (LIVE_GESPERRT)
                      </Btn>
                      <Pill size="sm" tone="warn">LIVE_GESPERRT</Pill>
                    </>
                  )}
                </div>
              </div>
              {vorschau.length > 0 && !zweifaktorCode.trim() && (
                <p className="c15-kv-hinweis">
                  Hinweis: Für die Übernahme bitte oben einen frischen 2FA-Bestätigungscode eingeben.
                </p>
              )}
              {vorschau.length > 0 && !vorschauId && (
                <p className="c15-kv-hinweis">
                  Hinweis: Eine Test-Übernahme setzt eine vom Server erzeugte Vorschau-ID voraus.
                </p>
              )}
              {liveGesperrt && (
                <p className="c15-kv-hinweis">
                  Im gesperrten Live-Modus erfolgt ausschließlich eine Test-Übernahme (modus: test); produktive Buchungen und Verträge bleiben unverändert.
                </p>
              )}
            </form>
          </>
        )}
      </div>
    </Card>
  );
}
