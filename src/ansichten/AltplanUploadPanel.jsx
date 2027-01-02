/* ==========================================================================
   ALTPLAN-UPLOAD-PANEL — LOKALE 0-EUR-VERARBEITUNG (Crystal-Oberfläche)

   Eigenständige Ansicht/Komponente für den lokalen Altplan-Dokument-Upload
   (PDF, PNG, JPEG, CSV, XLSX) ohne externen KI-Anbieter:
     - Alle Daten bleiben auf dem eigenen Server (IONOS), keine Übertragung
       an externe Dienste.
     - Klare Kennzeichnung der Prüfart (`lokal_struktur` vs. Daemon-Scanner).
     - Schwärzungsvorschau ohne Klarnamen im Antwortobjekt.
     - Ausdrückliche Zuordnungsbestätigung ohne ungeprüftes Überschreiben
       eines Produktivplans.
     - Ausschließlich Crystal-Tokens (`--v4-*`), 0 Hex-Farbliterale,
       keine Pauschalanimation, keine nativen Bestätigungsdialoge,
       44-px-Touch-Ziele und vollständige ARIA-Beschriftung.
   ========================================================================== */
import { useEffect, useId, useMemo, useRef, useState } from "react";
import { Btn, Card, Field, Feldfehler } from "../ui/bausteine.jsx";
import { Icon } from "../gestalt/icons.jsx";
import { AltplanVergleich } from "../komponenten/altplan-vergleich.jsx";
import { abwesend, norm } from "../../server/lib/bezeichnungen.mjs";
import {
  altplanBetriebEinstellungSetzen,
  altplanUploadBereinigungNachholen,
  altplanUploadEntwurfUebernehmen,
  altplanUploadEntwurfVorschau,
  altplanUploadFreigeben,
  altplanUploadLaden,
  altplanUploadsOffen,
  altplanUploadUebernommen,
  sitzungsToken,
  zugangsdaten,
} from "../speicher.js";

const ERLAUBTE_MIMES = Object.freeze([
  "application/pdf",
  "image/png",
  "image/jpeg",
  "image/heic",
  "image/heif",
  "image/webp",
  "image/tiff",
  "image/bmp",
  "text/csv",
  "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
]);
const DATEITYP_LABEL = "PDF, PNG, JPEG, HEIC/HEIF, WebP, TIFF, BMP, CSV oder XLSX";
const ACCEPT_ATTR = ".pdf,.png,.jpg,.jpeg,.heic,.heif,.webp,.tif,.tiff,.bmp,.csv,.xlsx,application/pdf,image/png,image/jpeg,image/heic,image/heif,image/webp,image/tiff,image/bmp,text/csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";
const MAX_BYTES = 10 * 1024 * 1024;
const UPLOAD_TIMEOUT_MS = 45_000;
const MONAT_MUSTER = /^\d{4}-(0[1-9]|1[0-2])$/;

const FEHLER_CODE_MELDUNGEN = Object.freeze({
  UPLOAD_AUS: "Der Altplan-Upload ist derzeit deaktiviert (Schalter aus).",
  UPLOAD_ROLLE: "Keine Berechtigung für den Altplan-Upload.",
  UPLOAD_GROESSE: "Die Datei ist leer oder überschreitet das Limit von 10 MB.",
  UPLOAD_TYP: "Dateityp wird nicht unterstützt oder stimmt nicht mit dem Dateiinhalt überein.",
  UPLOAD_FORMAT_NICHT_DEKODIERBAR: "Bildformat erkannt, aber lokal nicht dekodierbar. Bitte als PNG, JPEG oder PDF hochladen.",
  UPLOAD_AKTIV: "Die Datei enthält gesperrte aktive Inhalte oder Makros und wurde abgewiesen.",
  UPLOAD_SEITEN: "Die PDF-Datei überschreitet die zulässige Seitenzahl.",
  UPLOAD_METADATEN: "Bild-Metadaten konnten nicht bereinigt werden.",
  UPLOAD_LIMIT: "Upload-Limit erreicht. Bitte offene Entwürfe verwerfen und später erneut versuchen.",
  UPLOAD_ZUSTAND: "Diese Aktion ist im aktuellen Dokumentzustand nicht zulässig.",
  SCANNER_NICHT_KONFIGURIERT: "Upload ist derzeit nicht freigegeben (Schadsoftware-Scanner ausstehend).",
  UPLOAD_DSFA_AUSSTEHEND: "Upload ist derzeit nicht freigegeben (DSFA E-26 ausstehend).",
  UPLOAD_AUDIT: "Pflichtprotokollierung derzeit nicht verfügbar. Bitte später erneut versuchen.",
  UPLOAD_INTERN: "Lokale Sicherheitsprüfung nicht abgeschlossen. Bitte später erneut versuchen.",
  SIGNATUR_ABGELAUFEN: "Virensignaturen sind veraltet (über 7 Tage). Uploads sind sicherheitshalber gesperrt.",
  BETRIEB_DEAKTIVIERT: "Die Dokumentenverarbeitung ist für diesen Betrieb durch die Betriebsleitung deaktiviert.",
  BETRIEB_GESPERRT: "Die Dokumentenverarbeitung ist für diesen Betrieb vorübergehend gesperrt.",
  GLOBAL_NOTSCHALTER: "Die Dokumentenverarbeitung ist global durch den Notschalter gesperrt.",
  PLAN_GESPERRT: "Freigegebene oder abgeschlossene Pläne dürfen durch einen Import nicht geändert werden.",
});

const ENDUNG_ZU_MIME = Object.freeze({
  pdf: "application/pdf",
  png: "image/png",
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  heic: "image/heic",
  heif: "image/heif",
  webp: "image/webp",
  tif: "image/tiff",
  tiff: "image/tiff",
  bmp: "image/bmp",
  csv: "text/csv",
  xlsx: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
});

const STANDARD_STATUS = Object.freeze({
  aktiviert: false,
  bereit: false,
  uploadBereit: false,
  lokalBereit: false,
  ocrBereit: false,
  pruefart: "nicht_verbunden",
  clamavAktiv: false,
  offeneTore: Object.freeze(["schalter_aus", "scanner_daemon", "E-26", "BE-02"]),
});

const TOR_TEXTE = Object.freeze({
  schalter_aus: "Server-Schalter aus",
  ki_notschalter: "Intelligence-Notschalter aktiv",
  global_notschalter: "Globaler Notschalter aktiv",
  betrieb_deaktiviert: "Für diesen Betrieb deaktiviert",
  betrieb_gesperrt: "Für diesen Betrieb gesperrt",
  betrieb_notschalter: "Für diesen Betrieb gesperrt",
  scanner_daemon: "Externer Scanner-Daemon nicht aktiv",
  scanner_fehlt: "Schadsoftware-Scanner nicht verfügbar",
  scanner_nicht_erreichbar: "Schadsoftware-Scanner nicht erreichbar",
  scanner_signatur_unbekannt: "Der geladene Stand der Virensignaturen ist unbekannt.",
  scanner_signatur_veraltet: "Virensignaturen abgelaufen (> 7 Tage)",
  signatur_abgelaufen: "Virensignaturen abgelaufen (> 7 Tage)",
  signatur_warnung: "Virensignaturen veraltet (> 4 Tage)",
  ocr_nicht_verfuegbar: "OCR-Dienst nicht verfügbar",
  dsfa_ausstehend: "DSFA-Freigabe ausstehend",
  "E-26": "DSFA E-26 ausstehend",
  "BE-02": "Externe Texterkennung nicht freigegeben (BE-02: AVV/Datenhaltung/Budget, 55-Tage-Missbrauchskontrolle / keine Zero-Data-Retention-Zusage)",
});

const UEBERSCHNEIDUNG_OPTIONEN = Object.freeze([
  Object.freeze({
    id: "schuetzen",
    label: "Vorhandene Einträge schützen & ergänzen (Standard)",
    hinweis: "Bestehende Einträge bleiben unverändert; nur fehlende Positionen werden als Vorschlag ergänzt.",
  }),
  Object.freeze({
    id: "ueberspringen",
    label: "Überschneidungen überspringen",
    hinweis: "Bei Konflikten mit vorhandenen Einträgen wird die Zeile bewusst ausgelassen.",
  }),
  Object.freeze({
    id: "ersetzen",
    label: "Ausdrücklich ersetzen (nur offene Entwürfe)",
    hinweis: "Ersetzt nur in offenen Entwurfsplänen nach manueller Auswahl; niemals in freigegebenen oder abgeschlossenen Plänen.",
  }),
]);

const KATEGORIE_LABEL = Object.freeze({
  klarnamen: "Klarnamen",
  personalnummer: "Personalnummern",
  email: "E-Mail-Adressen",
  iban: "IBAN",
  telefon: "Telefonnummern",
  svnr: "SV-Nummern",
  steuerId: "Steuer-IDs",
  geburtsdatum: "Geburtsdaten",
});

const FEHLERCODE_TEXTE = Object.freeze({
  UNBEKANNTE_PERSON: "Unbekannte Person(en) in der Tabelle",
  MEHRDEUTIGE_PERSON: "Mehrdeutige Namenszuordnung(en)",
  UNBEKANNTER_DIENST: "Unbekannte(r) Dienstcode(s)",
  MEHRDEUTIGER_DIENST: "Mehrdeutige(r) Dienstcode(s)",
  UNGUELTIGES_DATUM: "Ungültige Datumsangabe(n)",
  DOPPELT: "Doppelte Zellen für dieselbe Person/denselben Tag",
  ENTWURF_UNGUELTIG: "Entwurf konnte nicht geprüft werden",
});
const AUFLOESBARE_FEHLER_CODES = new Set([
  "UNBEKANNTE_PERSON",
  "MEHRDEUTIGE_PERSON",
  "UNBEKANNTER_DIENST",
  "MEHRDEUTIGER_DIENST",
]);
const PERSON_SCHLUESSEL_RE = /^up:[0-9a-f]{12}$/;
const PERSON_ZIEL_RE = /^[A-Za-z0-9_.-]{1,64}$/;
const mergePersonZuordnungen = (sammel, direkt) => {
  const out = {};
  for (const quelle of [sammel, direkt]) {
    if (!quelle || typeof quelle !== "object" || Array.isArray(quelle)) continue;
    for (const [k, v] of Object.entries(quelle)) {
      if (PERSON_SCHLUESSEL_RE.test(k) && typeof v === "string" && (v === "ueberspringen" || PERSON_ZIEL_RE.test(v))) {
        out[k] = v;
      }
    }
  }
  return out;
};

const WARNUNGSCODE_TEXTE = Object.freeze({
  NIEDRIGE_KONFIDENZ: "Zellen mit niedriger Erkennungssicherheit prüfen",
  TAG_OHNE_BESETZUNG: "Tagesspalte(n) ohne erkannte Besetzung",
  NICHT_SICHTBARE_ZELLEN: "Nicht sichtbare Zelle(n) gefunden — Inhalt manuell prüfen",
  NICHT_LESBARE_ZELLEN: "Nicht lesbare Zelle(n) gefunden — Inhalt manuell prüfen",
  OCR_VERWECHSLUNG_PERSONALNUMMER: "Mögliche OCR-Verwechslung in Personalnummer (z. B. O/0, I/1, S/5) prüfen",
  OCR_VERWECHSLUNG_UHRZEIT: "Mögliche OCR-Verwechslung in Uhrzeit (z. B. O/0, I/1, S/5) prüfen",
  OCR_VERWECHSLUNG_KUERZEL: "Mögliche OCR-Verwechslung in Schichtkürzel (z. B. O/0, I/1, S/5) prüfen",
});

const istObjekt = (v) => !!v && typeof v === "object" && !Array.isArray(v);

const sichereAnzahl = (wert) => {
  if (typeof wert === "number") return Number.isInteger(wert) && wert >= 0 ? wert : 0;
  if (typeof wert === "string" && /^\d+$/.test(wert.trim())) {
    const n = Number(wert.trim());
    return Number.isSafeInteger(n) && n >= 0 ? n : 0;
  }
  return 0;
};

const sichereTextListe = (wert) => (Array.isArray(wert)
  ? wert.filter((e) => typeof e === "string" && e.trim().length > 0)
  : []);

function mimeFuerDatei(datei) {
  if (!datei) return "";
  const roh = typeof datei.type === "string" ? datei.type.split(";")[0].trim().toLowerCase() : "";
  if (ERLAUBTE_MIMES.includes(roh)) return roh;
  const name = typeof datei.name === "string" ? datei.name.toLowerCase() : "";
  const punkt = name.lastIndexOf(".");
  const ext = punkt >= 0 ? name.slice(punkt + 1) : "";
  return Object.hasOwn(ENDUNG_ZU_MIME, ext) ? ENDUNG_ZU_MIME[ext] : "";
}

function formatiereGroesse(bytes) {
  const n = Number(bytes);
  if (!Number.isFinite(n) || n < 0) return "0 B";
  if (n >= 1024 * 1024) return `${(n / (1024 * 1024)).toFixed(1)} MB`;
  if (n >= 1024) return `${Math.round(n / 1024)} KB`;
  return `${Math.round(n)} B`;
}

function formatierePruefart(pruefart, clamavAktiv) {
  if (pruefart === "lokal_struktur") return "Lokale Strukturprüfung (kein ClamAV-Dienst)";
  if (pruefart === "clamav_sidecar" && clamavAktiv === true) return "ClamAV-Sidecar aktiv";
  if (clamavAktiv === true) return "ClamAV-Dienst aktiv";
  return "Prüfmodul nicht verbunden";
}

function formatiereTore(status) {
  const liste = [
    ...(istObjekt(status) && Array.isArray(status.offeneTore) ? status.offeneTore : []),
    ...(istObjekt(status) && Array.isArray(status.sperrgruende) ? status.sperrgruende : []),
  ];
  const eindeutig = [...new Set(liste.filter((k) => typeof k === "string" && k.trim().length > 0))];
  if (!eindeutig.length) return istObjekt(status) && status.aktiviert === false ? TOR_TEXTE.schalter_aus : "Freigabe ausstehend";
  return eindeutig.map((k) => (Object.hasOwn(TOR_TEXTE, k) ? TOR_TEXTE[k] : "Freigabe ausstehend")).join(" · ");
}

function leseSignaturZustand(status) {
  if (!istObjekt(status)) return { stufe: "unbekannt", alterTage: null };
  const sig = istObjekt(status.signatur) ? status.signatur : {};
  const rohStunden = sig.signaturAlterStunden ?? sig.alterStunden ?? status.signaturAlterStunden;
  const rohTage = sig.signaturAlterTage ?? sig.alterTage ?? status.signaturAlterTage;
  const alterTage = typeof rohTage === "number" && Number.isFinite(rohTage) && rohTage >= 0
    ? rohTage
    : (typeof rohStunden === "number" && Number.isFinite(rohStunden) && rohStunden >= 0 ? rohStunden / 24 : null);
  const rohStatus = typeof sig.signaturStatus === "string"
    ? sig.signaturStatus.trim()
    : (typeof sig.status === "string"
      ? sig.status.trim()
      : (typeof status.signaturStatus === "string" ? status.signaturStatus.trim() : ""));
  if (rohStatus === "abgelaufen" || (alterTage !== null && alterTage > 7)) {
    return { stufe: "abgelaufen", alterTage };
  }
  if (rohStatus === "warnung" || (alterTage !== null && alterTage > 4)) {
    return { stufe: "warnung", alterTage };
  }
  if (rohStatus === "ok" || (alterTage !== null && alterTage <= 4)) {
    return { stufe: "ok", alterTage };
  }
  return { stufe: "unbekannt", alterTage };
}

function authKopf(basis) {
  let token = "";
  try { token = typeof sitzungsToken === "function" ? (sitzungsToken() || "") : ""; } catch { token = ""; }
  return token ? { ...basis, authorization: `Bearer ${token}` } : basis;
}

function istDemoModus() {
  try { return typeof zugangsdaten === "function" && zugangsdaten()?.demo === true; } catch { return true; }
}

export async function standardStatusLaden() {
  if (istDemoModus()) return null;
  const res = await fetch("/api/altplan-upload/status", {
    method: "GET",
    credentials: "same-origin",
    headers: authKopf({ accept: "application/json" }),
  });
  if (!res.ok) return null;
  try { const d = await res.json(); return istObjekt(d) ? d : null; } catch { return null; }
}

function fehlerFuerAntwort(daten, standardText) {
  /* W22-06 / T1-4: Feste Code-Meldungen bevorzugen; unbekannte Codes fallen ohne Roh-Servertext auf standardText zurück. */
  const code = istObjekt(daten) && typeof daten.code === "string" && daten.code.trim() ? daten.code.trim() : "UPLOAD_FEHLER";
  const hatMeldung = Object.hasOwn(FEHLER_CODE_MELDUNGEN, code);
  const nachricht = hatMeldung
    ? FEHLER_CODE_MELDUNGEN[code]
    : standardText;
  return Object.assign(new Error(nachricht), { code });
}

export async function standardDateiHochladen(datei, opt = {}) {
  if (istDemoModus()) throw new Error("Im Demo-Modus nicht verfügbar.");
  const mime = mimeFuerDatei(datei);
  if (!mime) throw new Error(`Erlaubt sind ausschließlich ${DATEITYP_LABEL}.`);
  if (!Number.isSafeInteger(datei.size) || datei.size < 1 || datei.size > MAX_BYTES) throw new Error("Die Datei muss zwischen 1 Byte und 10 MB groß sein.");
  const kopf = authKopf({ "content-type": mime, accept: "application/json" });
  if (opt && typeof opt.monat === "string" && MONAT_MUSTER.test(opt.monat)) kopf["x-altplan-monat"] = opt.monat;
  const sId = opt && typeof opt.standortId === "string" ? opt.standortId.trim() : "", vId = opt && typeof opt.vorlageId === "string" ? opt.vorlageId.trim() : "";
  if (/^[A-Za-z0-9._-]{1,64}$/.test(sId) && /^[A-Za-z0-9._-]{1,64}$/.test(vId) && !sId.includes("..") && !vId.includes("..")) { kopf["x-altplan-standort"] = sId; kopf["x-altplan-vorlage"] = vId; }
  const signal = typeof AbortSignal !== "undefined" && typeof AbortSignal.timeout === "function"
    ? AbortSignal.timeout(UPLOAD_TIMEOUT_MS)
    : undefined;
  let res;
  try {
    res = await fetch("/api/altplan-upload", {
      method: "POST",
      credentials: "same-origin",
      headers: kopf,
      body: datei,
      ...(signal ? { signal } : {}),
    });
  } catch (err) {
    const istTimeout = !!(err && (err.name === "TimeoutError" || err.name === "AbortError"));
    throw Object.assign(
      new Error(istTimeout
        ? "Zeitüberschreitung beim Hochladen. Bitte später erneut versuchen."
        : "Verbindung zum Server fehlgeschlagen. Bitte später erneut versuchen."),
      { code: istTimeout ? "UPLOAD_TIMEOUT" : "UPLOAD_NETZ" },
    );
  }
  if (!res.ok) {
    let daten = null;
    try { daten = await res.json(); } catch { daten = null; }
    throw fehlerFuerAntwort(daten, "Das Hochladen ist derzeit nicht möglich.");
  }
  try { const d = await res.json(); if (istObjekt(d)) return d; } catch { /* s. u. */ } throw new Error("Die Serverantwort konnte nicht verarbeitet werden.");
}

export async function standardDateiVerwerfen(id) {
  if (istDemoModus()) throw new Error("Im Demo-Modus nicht verfügbar.");
  if (typeof id !== "string" || !/^[A-Za-z0-9_-]{16,64}$/.test(id)) {
    throw new Error("Ungültige Kennung.");
  }
  let res;
  try {
    res = await fetch(`/api/altplan-upload/${encodeURIComponent(id)}`, {
      method: "DELETE",
      credentials: "same-origin",
      headers: authKopf({ accept: "application/json" }),
    });
  } catch {
    throw Object.assign(
      new Error("Verbindung zum Server fehlgeschlagen. Das Verwerfen konnte nicht bestätigt werden."),
      { code: "UPLOAD_NETZ" },
    );
  }
  if (!res.ok) {
    let daten = null;
    try { daten = await res.json(); } catch { daten = null; }
    throw fehlerFuerAntwort(daten, "Das Verwerfen ist fehlgeschlagen.");
  }
  return res.json();
}

export function standardDateiFreigeben(id, status = null) {
  return altplanUploadFreigeben(id, status);
}

export function standardDateiUebernommen(id, status = null) {
  return altplanUploadUebernommen(id, status);
}

export function standardDateiBereinigungNachholen(id, status = null) {
  return altplanUploadBereinigungNachholen(id, status);
}

export function standardOffeneUploadsLaden(status = null) {
  return altplanUploadsOffen(status);
}

export function standardUploadLaden(id, status = null) {
  return altplanUploadLaden(id, status);
}

export function standardEntwurfVorschauLaden(id, status = null, optionen = {}) {
  return altplanUploadEntwurfVorschau(id, status, optionen);
}

export function standardEntwurfUebernehmen(id, status = null, payload = {}) {
  return altplanUploadEntwurfUebernehmen(id, status, payload);
}

export function standardBetriebEinstellungSetzen(aktiv) {
  return altplanBetriebEinstellungSetzen(aktiv);
}

const TOUCH_STYLE = Object.freeze({
  minHeight: 44,
  minWidth: 44,
});
const WERKZEUG_LISTE_STYLE = Object.freeze({
  margin: "var(--v4-abstand-2, 8px) 0 0", paddingLeft: "var(--v4-abstand-5, 20px)",
});
const WARN_HINWEIS_STYLE = Object.freeze({ margin: 0, fontSize: 12.5, color: "var(--v4-warn)" });
const BEFUND_BOX_STYLE = Object.freeze({
  display: "grid",
  gap: "var(--v4-abstand-2, 8px)",
  padding: "var(--v4-abstand-3, 12px)",
  borderRadius: "var(--v4-r-klein, 8px)",
  background: "var(--v4-flaeche)",
  color: "var(--v4-text)",
  fontSize: 12.5,
  lineHeight: 1.5,
});
const BEFUND_KOPF_STYLE = Object.freeze({
  display: "flex",
  alignItems: "center",
  gap: "var(--v4-abstand-2, 8px)",
  fontSize: 13,
  fontWeight: 620,
});
const BEFUND_LISTE_STYLE = Object.freeze({
  margin: 0,
  paddingLeft: 20,
  fontSize: 12.5,
  color: "var(--v4-text)",
});
const BETRIEB_BOX_STYLE = Object.freeze({
  display: "grid",
  gap: "var(--v4-abstand-2, 8px)",
  padding: "var(--v4-abstand-3, 12px)",
  borderRadius: "var(--v4-r-mittel, 12px)",
  border: "1px solid var(--v4-line)",
  background: "var(--v4-flaeche-still)",
  color: "var(--v4-text)",
  fontSize: 13,
  lineHeight: 1.5,
});
const BETRIEB_KOPF_STYLE = Object.freeze({
  display: "flex",
  flexWrap: "wrap",
  alignItems: "center",
  justifyContent: "space-between",
  gap: "var(--v4-abstand-3, 12px)",
});
const SIGNATUR_WARN_BOX_STYLE = Object.freeze({
  ...BEFUND_BOX_STYLE,
  border: "1px solid var(--v4-warn)",
});
const SIGNATUR_FEHLER_BOX_STYLE = Object.freeze({
  ...BEFUND_BOX_STYLE,
  border: "1px solid var(--v4-danger)",
});
const KAMERA_FELD_STYLE = Object.freeze({
  marginTop: "var(--v4-abstand-3, 12px)",
});
const INPUT_TOUCH_STYLE = Object.freeze({
  minHeight: 44,
  paddingTop: 9,
  paddingBottom: 9,
  width: "100%",
  maxWidth: "100%",
  boxSizing: "border-box",
});
const NOTE_ABSATZ_STYLE = Object.freeze({
  margin: 0,
  fontSize: 12.5,
  color: "var(--v4-dim)",
  lineHeight: 1.5,
});
const FIELDSET_STYLE = Object.freeze({
  margin: 0,
  padding: "var(--v4-abstand-3, 12px)",
  borderRadius: "var(--v4-r-klein, 8px)",
  border: "1px solid var(--v4-line)",
  background: "var(--v4-flaeche)",
  display: "grid",
  gap: "var(--v4-abstand-2, 8px)",
  minWidth: 0,
});
const LEGEND_STYLE = Object.freeze({
  fontSize: 13,
  fontWeight: 620,
  color: "var(--v4-text)",
  padding: "0 4px",
});
const RADIO_OPTION_STYLE = Object.freeze({
  display: "flex",
  alignItems: "flex-start",
  gap: "var(--v4-abstand-2, 8px)",
  minHeight: 44,
  padding: "var(--v4-abstand-2, 8px)",
  borderRadius: "var(--v4-r-klein, 8px)",
  border: "1px solid var(--v4-line-soft)",
  background: "var(--v4-flaeche-still)",
  color: "var(--v4-text)",
  fontSize: 13,
  lineHeight: 1.45,
  cursor: "pointer",
});
const RADIO_INPUT_STYLE = Object.freeze({
  width: 20,
  height: 20,
  marginTop: 2,
  flexShrink: 0,
});
const SELECT_LABEL_STYLE = Object.freeze({
  display: "grid",
  gap: 4,
  fontSize: 12.5,
});
const ZUORDNUNG_HINWEIS_STYLE = Object.freeze({
  ...BEFUND_BOX_STYLE,
  border: "1px solid var(--v4-line)",
  background: "var(--v4-flaeche-still)",
});

export const berechneUploadPruefstatus = (auswertung, plausibilitaet, schwaerzung, fehlerCodes = [], warnungCodes = []) => {
  const unbekanntePersonen = sichereAnzahl(auswertung && auswertung.unbekanntePersonenAnzahl);
  const unbekannteDienste = sichereAnzahl(auswertung && auswertung.unbekannteDiensteAnzahl);
  const mehrdeutigePersonen = sichereAnzahl(auswertung && auswertung.mehrdeutigePersonenAnzahl);
  const mehrdeutigeDienste = sichereAnzahl(auswertung && auswertung.mehrdeutigeDiensteAnzahl);
  const ungueltigeDaten = sichereAnzahl(auswertung && auswertung.ungueltigeDatenAnzahl);
  const doppelteDaten = sichereAnzahl(auswertung && auswertung.doppelteDatenAnzahl);
  const unsichereZellen = sichereAnzahl(
    (plausibilitaet && plausibilitaet.unsichereZellen) ?? (auswertung && auswertung.unsichereZellen),
  );
  const fehlerAnzahl = Math.max(
    fehlerCodes.length,
    sichereAnzahl(plausibilitaet && plausibilitaet.fehlerAnzahl),
    sichereAnzahl(auswertung && auswertung.fehlerAnzahl),
  );
  const warnungenAnzahl = Math.max(
    warnungCodes.length,
    sichereAnzahl(plausibilitaet && plausibilitaet.warnungenAnzahl),
    sichereAnzahl(auswertung && auswertung.warnungenAnzahl),
  );
  const plausibelOk = !!auswertung
    && auswertung.plausibel === true
    && (!plausibilitaet || plausibilitaet.plausibel !== false);
  const gekappt = !!(
    (schwaerzung && schwaerzung.gekuerzt === true)
    || (auswertung && (
      auswertung.zuordnungenGekuerzt === true
      || auswertung.gekuerzt === true
      || auswertung.quellreferenzenGekuerzt === true
    ))
  );
  const harteFehlerCodes = fehlerCodes.filter((c) => !AUFLOESBARE_FEHLER_CODES.has(c));
  const aufloesbareFehlerCodes = fehlerCodes.filter((c) => AUFLOESBARE_FEHLER_CODES.has(c));
  const aufloesbareAnzahl = unbekanntePersonen + unbekannteDienste + mehrdeutigePersonen + mehrdeutigeDienste;
  const hatAufloesbareZuordnungen = aufloesbareAnzahl > 0 || aufloesbareFehlerCodes.length > 0;
  const nurAufloesbareFehler = hatAufloesbareZuordnungen
    && harteFehlerCodes.length === 0
    && ungueltigeDaten === 0
    && doppelteDaten === 0
    && (aufloesbareFehlerCodes.length > 0 || fehlerAnzahl <= aufloesbareAnzahl);
  const hatFehler = harteFehlerCodes.length > 0
    || ungueltigeDaten > 0
    || doppelteDaten > 0
    || (!nurAufloesbareFehler && (!plausibelOk || fehlerAnzahl > 0));
  const hatWarnung = warnungenAnzahl > 0 || unsichereZellen > 0;
  const hatWarnungsPruefbedarf = !hatFehler && (hatWarnung || gekappt || hatAufloesbareZuordnungen);

  const fehlerTexte = harteFehlerCodes.map((c) => (Object.hasOwn(FEHLERCODE_TEXTE, c) ? FEHLERCODE_TEXTE[c] : c));
  if (ungueltigeDaten > 0 && !harteFehlerCodes.includes("UNGUELTIGES_DATUM")) {
    fehlerTexte.push(`${ungueltigeDaten} ungültige Datumsangabe(n)`);
  }
  if (doppelteDaten > 0) {
    fehlerTexte.push(`${doppelteDaten} doppelte Datumsspalte(n)`);
  }
  if (hatFehler && !fehlerTexte.length) {
    fehlerTexte.push("Plausibilitätsprüfung nicht bestanden");
  }

  const zuordnungsHinweisTexte = aufloesbareFehlerCodes.map((c) => (Object.hasOwn(FEHLERCODE_TEXTE, c) ? FEHLERCODE_TEXTE[c] : c));
  if (unbekanntePersonen > 0 && !aufloesbareFehlerCodes.includes("UNBEKANNTE_PERSON")) {
    zuordnungsHinweisTexte.push(`${unbekanntePersonen} unbekannte Person(en)`);
  }
  if (mehrdeutigePersonen > 0 && !aufloesbareFehlerCodes.includes("MEHRDEUTIGE_PERSON")) {
    zuordnungsHinweisTexte.push(`${mehrdeutigePersonen} mehrdeutige Person(en)`);
  }
  if (unbekannteDienste > 0 && !aufloesbareFehlerCodes.includes("UNBEKANNTER_DIENST")) {
    zuordnungsHinweisTexte.push(`${unbekannteDienste} unbekannte(r) Dienstcode(s)`);
  }
  if (mehrdeutigeDienste > 0 && !aufloesbareFehlerCodes.includes("MEHRDEUTIGER_DIENST")) {
    zuordnungsHinweisTexte.push(`${mehrdeutigeDienste} mehrdeutige(r) Dienstcode(s)`);
  }

  const warnungTexte = warnungCodes.map((c) => (Object.hasOwn(WARNUNGSCODE_TEXTE, c) ? WARNUNGSCODE_TEXTE[c] : c));
  if (unsichereZellen > 0) {
    warnungTexte.push(`${unsichereZellen} unsichere Zelle(n) zur manuellen Prüfung`);
  }
  if (hatWarnung && !warnungTexte.length) {
    warnungTexte.push("Hinweise aus der Plausibilitätsprüfung bitte manuell prüfen");
  }

  return {
    unbekanntePersonen,
    unbekannteDienste,
    mehrdeutigePersonen,
    mehrdeutigeDienste,
    hatAufloesbareZuordnungen,
    unsichereZellen,
    fehlerAnzahl,
    warnungenAnzahl,
    plausibelOk,
    gekappt,
    hatFehler,
    hatWarnung,
    hatWarnungsPruefbedarf,
    fehlerTexte,
    zuordnungsHinweisTexte,
    warnungTexte,
  };
};

const parseAblaufMs = (wert) => {
  if (typeof wert === "number" && Number.isFinite(wert) && wert > 0) return wert;
  if (typeof wert === "string" && wert.trim()) {
    const ms = Date.parse(wert.trim());
    if (Number.isFinite(ms) && ms > 0) return ms;
  }
  return null;
};

const sichereVergleichEintraegeAusUpload = (ergebnisObj, auswertung, schwaerzung, vorschauZeilen, pruefstatus) => {
  if (!auswertung) return { eintraege: [], bereiche: [], uebersprungen: [], vollstaendigkeit: null };
  const typId = typeof ergebnisObj.typ === "string" && ergebnisObj.typ ? ergebnisObj.typ : "dokument";
  const typLabel = typeof ergebnisObj.typ === "string" && ergebnisObj.typ ? ergebnisObj.typ.toUpperCase() : "Dokument";
  const fehlerGrund = pruefstatus.fehlerTexte.join("; ");
  const zuordnungGrund = Array.isArray(pruefstatus.zuordnungsHinweisTexte) ? pruefstatus.zuordnungsHinweisTexte.join("; ") : "";
  const warnungGrund = [zuordnungGrund, ...pruefstatus.warnungTexte].filter(Boolean).join("; ");
  const eintraege = vorschauZeilen.map((zeileText, idx) => {
    const istAbwesenheit = abwesend(norm(zeileText));
    const hatFehler = !istAbwesenheit && pruefstatus.hatFehler;
    const hatWarnung = !istAbwesenheit && !hatFehler && (pruefstatus.hatWarnung || pruefstatus.hatAufloesbareZuordnungen);
    const gruppe = istAbwesenheit ? "abwesend" : hatFehler ? "konflikt" : hatWarnung ? "unklar" : "sicher";
    const statusText = istAbwesenheit ? "Abwesenheit" : hatFehler ? "Prüfung nötig" : hatWarnung ? "Unklar" : "Geprüft";
    const basisErkannt = istAbwesenheit
      ? "Abwesenheit (Art nicht übernommen)"
      : hatFehler
        ? "Nicht zeilengenau zugeordnet — Prüfung erforderlich"
        : hatWarnung
          ? "Nicht zeilengenau zugeordnet — bitte prüfen"
          : "Geschwärzte Zeile plausibel";
    return {
      id: `up-z-${idx + 1}`,
      zeile: idx + 1,
      bereichId: typId,
      gruppe,
      personText: "",
      datumText: "",
      quelle: {
        zeile: idx + 1,
        bereich: typLabel,
      },
      originalText: istAbwesenheit ? "Abwesenheit (Art nicht übernommen)" : zeileText,
      erkannterWert: basisErkannt,
      statusText,
      grund: istAbwesenheit
        ? "Abwesenheitsart wird aus Datenschutzgründen nicht übernommen"
        : hatFehler
          ? `Dokumentweite Prüfung (nicht zeilengenau zugeordnet): ${fehlerGrund}`
          : hatWarnung
            ? `Dokumentweite Hinweise (nicht zeilengenau zugeordnet): ${warnungGrund}`
            : "Lokal strukturgeprüft (geschwärzt)",
    };
  });

  if ((pruefstatus.hatFehler || pruefstatus.hatWarnung || pruefstatus.hatAufloesbareZuordnungen) && eintraege.every((e) => e.gruppe === "abwesend")) {
    eintraege.push({
      id: "up-befund-1",
      zeile: 0,
      bereichId: typId,
      gruppe: pruefstatus.hatFehler ? "konflikt" : "unklar",
      personText: "",
      datumText: "",
      quelle: { bereich: `${typLabel} (Gesamtprüfung)` },
      originalText: "Dokumentweite Prüfung (keine zeilengenaue Vorschauzeile)",
      erkannterWert: pruefstatus.hatFehler ? "Freigabe gesperrt — Prüfung erforderlich" : "Manuelle Prüfung erforderlich",
      statusText: pruefstatus.hatFehler ? "Konflikt" : "Unklar",
      grund: pruefstatus.hatFehler ? fehlerGrund : warnungGrund,
    });
  }

  const xlsxHinweise = istObjekt(auswertung.xlsxHinweise) ? auswertung.xlsxHinweise : null;
  const gekappt = pruefstatus.gekappt;
  const bereiche = [];
  if (xlsxHinweise) {
    const anzahlBlaetter = sichereAnzahl(xlsxHinweise.blattAnzahl);
    const maxAnzeige = Math.min(anzahlBlaetter, 20);
    for (let i = 0; i < maxAnzeige; i++) {
      bereiche.push({
        id: `blatt-${i + 1}`,
        label: `Blatt ${i + 1}`,
        typ: "blatt",
        status: gekappt ? "teilweise" : "verarbeitet",
        grund: sichereAnzahl(xlsxHinweise.formelAnzahl) > 0 ? "Formeln werden nicht ausgeführt." : undefined,
      });
    }
  } else {
    bereiche.push({
      id: typId,
      label: typLabel,
      typ: "seite",
      status: gekappt ? "teilweise" : "verarbeitet",
      anzahl: vorschauZeilen.length,
    });
  }

  const uebersprungen = [];
  if (xlsxHinweise && sichereAnzahl(xlsxHinweise.formelAnzahl) > 0) {
    uebersprungen.push({
      id: "xlsx-formeln",
      quelleLabel: "Arbeitsmappe (Formelzellen)",
      grund: `${sichereAnzahl(xlsxHinweise.formelAnzahl)} Formel(n) wurden aus Sicherheitsgründen nicht ausgeführt.`,
    });
  }
  if (gekappt) {
    uebersprungen.push({
      id: "vorschau-gekappt",
      quelleLabel: "Nicht dargestellte Zeilen/Zuordnungen",
      grund: "Vorschau wegen Dateigröße abgeschnitten — nur ein Ausschnitt ist sichtbar.",
    });
  }

  return {
    eintraege,
    bereiche,
    uebersprungen,
    vollstaendigkeit: {
      vollstaendig: !gekappt,
      abgeschnitten: gekappt,
      hinweis: gekappt
        ? "Große Datei: es wird nur ein begrenzter Ausschnitt gezeigt. Kein vollständiger Import ohne weitere Prüfung."
        : undefined,
    },
  };
};

const ENTWURF_MODUS_LABEL = Object.freeze({
  ergaenzen: "Schützen / ergänzen",
  ueberspringen: "Überspringen",
  ersetzen: "Offenen Entwurf ersetzen",
});
const KONFLIKT_GRUND_LABEL = Object.freeze({
  geschuetzte_abwesenheit: "Aktive Abwesenheit (geschützt)",
  geschuetzter_tausch: "Genehmigter Tausch (geschützt)",
  offener_entwurf: "Offene Entwurfszelle",
  veroeffentlichter_dienst: "Veröffentlichter Dienst (kein offener Entwurf)",
});
const modusFuerServer = (wert) => (wert === "schuetzen" ? "ergaenzen" : wert);

/**
 * Eigenständiges Panel für den lokalen 0-€-Altplan-Upload.
 * @param {{
 *   initialStatus?: Record<string, any> | null,
 *   initialErgebnis?: Record<string, any> | null,
 *   monat?: string | null,
 *   sitz?: Record<string, any> | null,
 *   mandantId?: string | null,
 *   rolle?: string | null,
 *   sitzungGueltig?: boolean,
 *   sitzungsAblauf?: string | number | null,
 *   korrekturOptionen?: Array<{ id: string, label: string }> | null,
 *   statusLaden?: (() => Promise<Record<string, any> | null>) | null,
 *   dateiHochladen?: ((datei: File, opt?: { monat?: string | null }) => Promise<Record<string, any>>) | null,
 *   dateiVerwerfen?: ((id: string) => Promise<unknown>) | null,
 *   dateiFreigeben?: ((id: string, status: Record<string, any> | null) => Promise<Record<string, any>>) | null,
 *   dateiUebernommen?: ((id: string, status: Record<string, any> | null) => Promise<Record<string, any>>) | null,
 *   dateiBereinigungNachholen?: ((id: string, status: Record<string, any> | null) => Promise<Record<string, any>>) | null,
 *   offeneUploadsLaden?: ((status: Record<string, any> | null) => Promise<Array<Record<string, any>>>) | null,
 *   uploadLaden?: ((id: string, status: Record<string, any> | null) => Promise<Record<string, any>>) | null,
 *   entwurfVorschauLaden?: ((id: string, status: Record<string, any> | null, opt?: Record<string, any>) => Promise<Record<string, any>>) | null,
 *   entwurfUebernehmen?: ((id: string, status: Record<string, any> | null, payload?: Record<string, any>) => Promise<Record<string, any>>) | null,
 *   betriebEinstellungSetzen?: ((aktiv: boolean) => Promise<Record<string, any>>) | null,
 *   onZuordnungBestaetigen?: ((payload: { id: string, vorschauHash: string | null, bestaetigt: true, ueberschneidungModus: string }) => unknown) | null,
 *   onEntwurfGespeichert?: ((payload: Record<string, any>) => unknown) | null,
 *   onSammelkorrektur?: ((payload: Record<string, any>) => unknown) | null,
 *   onVerworfen?: ((id: string) => unknown) | null,
 * }} props
 */
export function AltplanUploadPanel({
  initialStatus = null,
  initialErgebnis = null,
  monat = null,
  sitz = null,
  mandantId = null,
  rolle = null,
  sitzungGueltig = true,
  sitzungsAblauf = null,
  korrekturOptionen = null,
  statusLaden = null,
  dateiHochladen = null,
  dateiVerwerfen = null,
  dateiFreigeben = null,
  dateiUebernommen = null,
  dateiBereinigungNachholen = null,
  offeneUploadsLaden = null,
  uploadLaden = null,
  entwurfVorschauLaden = null,
  entwurfUebernehmen = null,
  betriebEinstellungSetzen = null,
  onZuordnungBestaetigen = null,
  onEntwurfGespeichert = null,
  onSammelkorrektur = null,
  onVerworfen = null,
}) {
  const titelId = useId();
  const hinweisId = useId();
  const fehlerId = useId();
  const monatId = useId();
  const bestaetigId = useId();
  const hinweisBestaetigId = useId();
  const entwurfHinweisId = useId();
  const ueberschneidungId = useId();

  const [status, setStatus] = useState(istObjekt(initialStatus) ? initialStatus : STANDARD_STATUS);
  const [statusFehler, setStatusFehler] = useState(false);
  const [statusLaedt, setStatusLaedt] = useState(initialStatus === null);
  const [zielMonat, setZielMonat] = useState(typeof monat === "string" && MONAT_MUSTER.test(monat) ? monat : "");
  const [dragAktiv, setDragAktiv] = useState(false);
  const [laeuft, setLaeuft] = useState(false);
  const [fehler, setFehler] = useState("");
  const [ergebnis, setErgebnis] = useState(istObjekt(initialErgebnis) ? initialErgebnis : null);
  const [zuordnungGeprueft, setZuordnungGeprueft] = useState(false);
  const [hinweiseGeprueft, setHinweiseGeprueft] = useState(false);
  const [bestaetigt, setBestaetigt] = useState(false);
  const [ueberschneidungModus, setUeberschneidungModus] = useState("schuetzen");
  const [uebernommenHinweis, setUebernommenHinweis] = useState("");
  const [betriebLaeuft, setBetriebLaeuft] = useState(false);
  const [betriebFehler, setBetriebFehler] = useState("");
  const [betriebHinweis, setBetriebHinweis] = useState("");
  const [sitzungAbgelaufen, setSitzungAbgelaufen] = useState(false);
  const [uploadAbgelaufen, setUploadAbgelaufen] = useState(false);
  const [sammelZuordnung, setSammelZuordnung] = useState({});
  const [markierteZeile, setMarkierteZeile] = useState(null);
  const [entwurfVorschau, setEntwurfVorschau] = useState(null);
  const [entwurfPersonen, setEntwurfPersonen] = useState({});
  const [entwurfDienste, setEntwurfDienste] = useState({});
  const [konfliktPauschal, setKonfliktPauschal] = useState("");
  const [entwurfZellen, setEntwurfZellen] = useState({});
  const [entwurfHinweiseBestaetigt, setEntwurfHinweiseBestaetigt] = useState(false);
  const [entwurfVorschauVeraltet, setEntwurfVorschauVeraltet] = useState(false);
  const [entwurfBereinigungOffen, setEntwurfBereinigungOffen] = useState(null);
  const [entwurfStatusUnklar, setEntwurfStatusUnklar] = useState(false);
  const wiederhergestelltRef = useRef("");

  const effektiverMandant = (sitz && sitz.mandant && sitz.mandant.id) || mandantId || "";
  const effektiveRolle = (sitz && sitz.person && sitz.person.rolle) || rolle || "";
  const effektivePerson = (sitz && sitz.person && sitz.person.id) || "";
  const sitzungAktiv = sitzungGueltig !== false && (!sitz || sitz.gueltig !== false);
  const rolleErlaubt = effektiveRolle === "leitung" || effektiveRolle === "planer";
  const kannBetriebUmschalten = effektiveRolle === "leitung";
  const sitzungsAblaufMs = parseAblaufMs(sitzungsAblauf ?? (sitz && sitz.ablauf));
  const zugangAbgelaufenJetzt = sitzungsAblaufMs !== null && Date.now() >= sitzungsAblaufMs;
  const zugangsSchluessel = `${effektiverMandant}|${effektivePerson}|${effektiveRolle}|${sitzungAktiv ? "1" : "0"}|${sitzungsAblaufMs || ""}`;
  const letzterZugangRef = useRef(zugangsSchluessel);
  const zugangRef = useRef(zugangsSchluessel);
  zugangRef.current = zugangsSchluessel;
  const genRef = useRef(0);
  const statusGenRef = useRef(0);

  const istDemo = istDemoModus();
  const ladeStatus = async (aktivFlag = () => true) => {
    if (istDemoModus() || !sitzungAktiv || !rolleErlaubt || sitzungAbgelaufen || zugangAbgelaufenJetzt) {
      if (aktivFlag()) {
        setStatus(STANDARD_STATUS);
        setStatusFehler(false);
        setStatusLaedt(false);
      }
      return;
    }
    const meinStatusGen = ++statusGenRef.current;
    const meinKey = zugangRef.current;
    const fn = typeof statusLaden === "function" ? statusLaden : standardStatusLaden;
    setStatusLaedt(true);
    try {
      const daten = await fn();
      if (!aktivFlag() || statusGenRef.current !== meinStatusGen || zugangRef.current !== meinKey) return;
      if (istObjekt(daten)) {
        setStatus(daten);
        setStatusFehler(false);
      } else {
        setStatus(STANDARD_STATUS);
        setStatusFehler(true);
      }
    } catch {
      if (!aktivFlag() || statusGenRef.current !== meinStatusGen || zugangRef.current !== meinKey) return;
      setStatus(STANDARD_STATUS);
      setStatusFehler(true);
    } finally {
      if (aktivFlag() && statusGenRef.current === meinStatusGen && zugangRef.current === meinKey) setStatusLaedt(false);
    }
  };

  useEffect(() => {
    if (initialStatus !== null) {
      setStatus(istObjekt(initialStatus) ? initialStatus : STANDARD_STATUS);
      setStatusLaedt(false);
      return undefined;
    }
    if (istDemo || !sitzungAktiv || !rolleErlaubt || zugangAbgelaufenJetzt) {
      setStatus(STANDARD_STATUS);
      setStatusFehler(false);
      setStatusLaedt(false);
      return undefined;
    }
    let aktiv = true;
    ladeStatus(() => aktiv);
    return () => { aktiv = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initialStatus, statusLaden, istDemo, sitzungAktiv, rolleErlaubt, zugangAbgelaufenJetzt]);

  useEffect(() => {
    if (letzterZugangRef.current === zugangsSchluessel) return;
    letzterZugangRef.current = zugangsSchluessel;
    genRef.current += 1;
    statusGenRef.current += 1;
    setErgebnis(null);
    setZuordnungGeprueft(false);
    setHinweiseGeprueft(false);
    setBestaetigt(false);
    setUeberschneidungModus("schuetzen");
    setUebernommenHinweis("");
    setBetriebLaeuft(false);
    setBetriebFehler("");
    setBetriebHinweis("");
    setFehler("");
    setLaeuft(false);
    setSammelZuordnung({});
    setMarkierteZeile(null);
    setEntwurfVorschau(null);
    setEntwurfPersonen({});
    setEntwurfDienste({});
    setKonfliktPauschal("");
    setEntwurfZellen({});
    setEntwurfHinweiseBestaetigt(false);
    setEntwurfVorschauVeraltet(false);
    setEntwurfBereinigungOffen(null);
    setEntwurfStatusUnklar(false);
    wiederhergestelltRef.current = "";
    setSitzungAbgelaufen(false);
    setUploadAbgelaufen(false);
    setStatus(STANDARD_STATUS);
    if (sitzungAktiv && rolleErlaubt && !istDemo && !zugangAbgelaufenJetzt) {
      let aktiv = true;
      ladeStatus(() => aktiv);
      return () => { aktiv = false; };
    }
    setStatusLaedt(false);
    return undefined;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [zugangsSchluessel, sitzungAktiv, rolleErlaubt, istDemo, zugangAbgelaufenJetzt]);

  useEffect(() => {
    if (sitzungsAblaufMs === null) return undefined;
    const rest = sitzungsAblaufMs - Date.now();
    const sitzungAblaufSetzen = () => {
      genRef.current += 1;
      statusGenRef.current += 1;
      setSitzungAbgelaufen(true);
      setErgebnis(null);
      setZuordnungGeprueft(false);
      setHinweiseGeprueft(false);
      setBestaetigt(false);
      setLaeuft(false);
      setSammelZuordnung({});
      setMarkierteZeile(null);
      setEntwurfVorschau(null);
      setEntwurfPersonen({});
      setEntwurfDienste({});
      setKonfliktPauschal("");
      setEntwurfZellen({});
      setEntwurfHinweiseBestaetigt(false);
      setEntwurfVorschauVeraltet(false);
      setEntwurfBereinigungOffen(null);
      setEntwurfStatusUnklar(false);
      setStatus(STANDARD_STATUS);
      setFehler("Sitzung abgelaufen — Zugriff gesperrt.");
    };
    if (rest <= 0) {
      sitzungAblaufSetzen();
      return undefined;
    }
    const timer = setTimeout(sitzungAblaufSetzen, Math.min(rest, 2_147_483_647));
    return () => clearTimeout(timer);
  }, [sitzungsAblaufMs]);

  const ergebnisAblaufMs = parseAblaufMs(ergebnis && ergebnis.ablauf);
  useEffect(() => {
    if (ergebnisAblaufMs === null) return undefined;
    const rest = ergebnisAblaufMs - Date.now();
    const entwurfAblaufSetzen = () => {
      genRef.current += 1;
      setUploadAbgelaufen(true);
      setErgebnis(null);
      setZuordnungGeprueft(false);
      setHinweiseGeprueft(false);
      setBestaetigt(false);
      setLaeuft(false);
      setSammelZuordnung({});
      setMarkierteZeile(null);
      setEntwurfVorschau(null);
      setEntwurfPersonen({});
      setEntwurfDienste({});
      setKonfliktPauschal("");
      setEntwurfZellen({});
      setEntwurfHinweiseBestaetigt(false);
      setEntwurfVorschauVeraltet(false);
      setEntwurfBereinigungOffen(null);
      setEntwurfStatusUnklar(false);
      setFehler("Entwurf abgelaufen — bitte bei Bedarf eine neue Datei hochladen.");
    };
    if (rest <= 0) {
      entwurfAblaufSetzen();
      return undefined;
    }
    const timer = setTimeout(entwurfAblaufSetzen, Math.min(rest, 2_147_483_647));
    return () => clearTimeout(timer);
  }, [ergebnisAblaufMs]);

  const zugangAbgelaufen = sitzungAbgelaufen || zugangAbgelaufenJetzt;
  const ergebnisAbgelaufen = ergebnisAblaufMs !== null && Date.now() >= ergebnisAblaufMs;
  const betriebAktiv = !(istObjekt(status) && (status.betriebAktiv === false || status.betriebAktiviert === false));
  const betriebGesperrt = !!(istObjekt(status) && (status.betriebGesperrt === true || status.betriebNotschalter === true));
  const globalNotschalterAktiv = !!(istObjekt(status) && (status.globalNotschalterAktiv === true || status.globalNotschalter === true || status.notschalterAktiv === true));
  const signaturInfo = leseSignaturZustand(status);
  const signaturWarnung = signaturInfo.stufe === "warnung";
  const signaturAbgelaufen = signaturInfo.stufe === "abgelaufen";
  const lokalBereit = !istDemo && sitzungAktiv && rolleErlaubt && !zugangAbgelaufen && !!(istObjekt(status)
    && status.aktiviert === true
    && !globalNotschalterAktiv
    && !betriebGesperrt
    && betriebAktiv
    && !signaturAbgelaufen
    && (status.lokalBereit === true || status.bereit === true));

  useEffect(() => {
    if (initialErgebnis !== null || ergebnis || !lokalBereit || wiederhergestelltRef.current === zugangsSchluessel) {
      return undefined;
    }
    wiederhergestelltRef.current = zugangsSchluessel;
    const listeFn = typeof offeneUploadsLaden === "function" ? offeneUploadsLaden : standardOffeneUploadsLaden;
    const detailFn = typeof uploadLaden === "function" ? uploadLaden : standardUploadLaden;
    const meinKey = zugangRef.current;
    const meinGen = genRef.current;
    let aktiv = true;
    listeFn(status)
      .then(async (liste) => {
        if (!aktiv || zugangRef.current !== meinKey || genRef.current !== meinGen) return;
        const kandidaten = Array.isArray(liste) ? liste.filter((x) => istObjekt(x) && typeof x.id === "string" && x.id) : [];
        if (!kandidaten.length) return;
        const ziel = kandidaten.find((x) => x.bereinigungOffen === true) || kandidaten[0];
        const detail = await detailFn(ziel.id, status);
        if (!aktiv || zugangRef.current !== meinKey || genRef.current !== meinGen || !istObjekt(detail) || !detail.id) return;
        setErgebnis(detail);
        if (typeof detail.monat === "string" && MONAT_MUSTER.test(detail.monat)) setZielMonat(detail.monat);
        if (detail.bereinigungOffen === true) {
          const meta = istObjekt(detail.entwurfMeta) ? detail.entwurfMeta : {};
          setEntwurfBereinigungOffen({
            id: detail.id,
            stand: meta.stand ?? null,
            monate: Array.isArray(meta.monate) ? meta.monate : [],
            zellen: sichereAnzahl(meta.zellen),
          });
        }
      })
      .catch(() => { /* Wiederaufnahme ist best-effort */ });
    return () => { aktiv = false; };
  }, [initialErgebnis, ergebnis, lokalBereit, zugangsSchluessel, status, offeneUploadsLaden, uploadLaden]);
  const gesperrt = !lokalBereit || laeuft;
  const ergebnisObj = sitzungAktiv && rolleErlaubt && !zugangAbgelaufen && !uploadAbgelaufen && !ergebnisAbgelaufen
    && istObjekt(ergebnis) && typeof ergebnis.id === "string" && ergebnis.id ? ergebnis : null;
  const auswertung = ergebnisObj && istObjekt(ergebnisObj.lokaleAuswertung) ? ergebnisObj.lokaleAuswertung : null;
  const schwaerzung = auswertung && istObjekt(auswertung.schwaerzung) ? auswertung.schwaerzung : null;
  const plausibilitaet = auswertung && istObjekt(auswertung.plausibilitaet) ? auswertung.plausibilitaet : null;
  const xlsxHinweise = auswertung && istObjekt(auswertung.xlsxHinweise) ? auswertung.xlsxHinweise : null;
  const fehlerCodes = useMemo(() => (
    plausibilitaet ? sichereTextListe(plausibilitaet.fehlerCodes) : []
  ), [plausibilitaet]);
  const warnungCodes = useMemo(() => (
    plausibilitaet ? sichereTextListe(plausibilitaet.warnungCodes) : []
  ), [plausibilitaet]);
  const pruefstatus = useMemo(() => (
    berechneUploadPruefstatus(auswertung, plausibilitaet, schwaerzung, fehlerCodes, warnungCodes)
  ), [auswertung, plausibilitaet, schwaerzung, fehlerCodes, warnungCodes]);
  const kannFreigeben = lokalBereit
    && !!ergebnisObj
    && ergebnisObj.zustand === "geprueft"
    && !!auswertung
    && !pruefstatus.hatFehler
    && zuordnungGeprueft
    && (!pruefstatus.hatWarnungsPruefbedarf || hinweiseGeprueft)
    && !laeuft;
  const kannUebernommen = lokalBereit
    && !!ergebnisObj
    && ergebnisObj.zustand === "freigegeben"
    && !pruefstatus.hatFehler
    && !laeuft;
  const werkzeugMeldungen = istObjekt(status) && istObjekt(status.lokaleWerkzeuge)
    ? sichereTextListe(status.lokaleWerkzeuge.meldungen)
    : [];
  const ocrBereit = !!(istObjekt(status) && status.ocrBereit === true);
  const dsfaHinweisText = (ergebnisObj && typeof ergebnisObj.dsfaHinweis === "string" && ergebnisObj.dsfaHinweis.trim())
    || (istObjekt(status) && status.dsfaLokalVorbehalt === true && typeof status.dsfaHinweis === "string" && status.dsfaHinweis.trim())
    || "";
  const sidecarHinweisText = ergebnisObj
    && (ergebnisObj.sidecarRueckfall === true || ergebnisObj.ocrSidecarRueckfall === true)
    && typeof ergebnisObj.sidecarHinweis === "string" && ergebnisObj.sidecarHinweis.trim()
    ? ergebnisObj.sidecarHinweis.trim()
    : "";

  const dateiVerarbeiten = async (datei) => {
    if (!lokalBereit || !datei) return;
    setFehler("");
    setUebernommenHinweis("");
    setUploadAbgelaufen(false);
    setZuordnungGeprueft(false);
    setHinweiseGeprueft(false);
    setBestaetigt(false);
    setSammelZuordnung({});
    setMarkierteZeile(null);
    setEntwurfVorschau(null);
    setEntwurfPersonen({});
    setEntwurfDienste({});
    setKonfliktPauschal("");
    setEntwurfZellen({});
    setEntwurfHinweiseBestaetigt(false);
    setEntwurfVorschauVeraltet(false);
    setEntwurfBereinigungOffen(null);
    setEntwurfStatusUnklar(false);
    const mime = mimeFuerDatei(datei);
    if (!mime) {
      setFehler(`Erlaubt sind ausschließlich ${DATEITYP_LABEL}.`);
      return;
    }
    if (!Number.isSafeInteger(datei.size) || datei.size < 1 || datei.size > MAX_BYTES) {
      setFehler("Die Datei muss zwischen 1 Byte und 10 MB groß sein.");
      return;
    }
    const hochladen = typeof dateiHochladen === "function" ? dateiHochladen : standardDateiHochladen;
    const monatOpt = MONAT_MUSTER.test(zielMonat) ? zielMonat : null;
    const meinGen = ++genRef.current;
    const meinKey = zugangRef.current;
    setLaeuft(true);
    try {
      const antwort = await hochladen(datei, { monat: monatOpt });
      if (genRef.current !== meinGen || zugangRef.current !== meinKey) return;
      if (istObjekt(antwort) && typeof antwort.id === "string" && antwort.id) setErgebnis(antwort); else { setErgebnis(null); setFehler("Die Serverantwort ist unvollständig."); }
    } catch (err) {
      if (genRef.current !== meinGen || zugangRef.current !== meinKey) return;
      setFehler(err && typeof err.message === "string" && err.message.trim()
        ? err.message.trim()
        : "Das Hochladen ist derzeit nicht möglich.");
    } finally {
      if (genRef.current === meinGen && zugangRef.current === meinKey) setLaeuft(false);
    }
  };

  const aufAuswahl = async (ev) => {
    const feld = ev.target;
    const datei = feld.files && feld.files[0];
    if (datei) await dateiVerarbeiten(datei);
    feld.value = "";
  };

  const aufDrop = async (ev) => {
    ev.preventDefault();
    setDragAktiv(false);
    if (gesperrt) return;
    const datei = ev.dataTransfer && ev.dataTransfer.files && ev.dataTransfer.files[0];
    if (datei) await dateiVerarbeiten(datei);
  };

  const aufVerwerfen = async () => {
    if (!ergebnisObj || laeuft) return;
    const abbrechen = typeof dateiVerwerfen === "function" ? dateiVerwerfen : standardDateiVerwerfen;
    const meinGen = ++genRef.current;
    const meinKey = zugangRef.current;
    setLaeuft(true);
    setFehler("");
    setUebernommenHinweis("");
    try {
      await abbrechen(ergebnisObj.id);
      if (genRef.current !== meinGen || zugangRef.current !== meinKey) return;
      const verworfeneId = ergebnisObj.id;
      setErgebnis(null);
      setZuordnungGeprueft(false);
      setHinweiseGeprueft(false);
      setBestaetigt(false);
      setSammelZuordnung({});
      setMarkierteZeile(null);
      setEntwurfVorschau(null);
      setEntwurfPersonen({});
      setEntwurfDienste({});
      setKonfliktPauschal("");
      setEntwurfZellen({});
      setEntwurfHinweiseBestaetigt(false);
      setEntwurfVorschauVeraltet(false);
      setEntwurfBereinigungOffen(null);
      setEntwurfStatusUnklar(false);
      if (typeof onVerworfen === "function") onVerworfen(verworfeneId);
    } catch {
      if (genRef.current !== meinGen || zugangRef.current !== meinKey) return;
      setFehler("Das Verwerfen ist fehlgeschlagen.");
    } finally {
      if (genRef.current === meinGen && zugangRef.current === meinKey) setLaeuft(false);
    }
  };

  const aufFreigeben = async () => {
    if (!kannFreigeben || !ergebnisObj) return;
    const fn = typeof dateiFreigeben === "function" ? dateiFreigeben : standardDateiFreigeben;
    const meinGen = ++genRef.current;
    const meinKey = zugangRef.current;
    setLaeuft(true);
    setFehler("");
    setUebernommenHinweis("");
    try {
      const antwort = await fn(ergebnisObj.id, status);
      if (genRef.current !== meinGen || zugangRef.current !== meinKey) return;
      if (istObjekt(antwort) && antwort.id === ergebnisObj.id && antwort.zustand === "freigegeben") {
        setErgebnis((alt) => (alt ? { ...alt, zustand: "freigegeben", ablauf: antwort.ablauf ?? alt.ablauf, grund: antwort.grund ?? null } : alt));
      } else {
        setFehler("Die Freigabe konnte nicht bestätigt werden.");
      }
    } catch (err) {
      if (genRef.current !== meinGen || zugangRef.current !== meinKey) return;
      setFehler(err && typeof err.message === "string" && err.message.trim()
        ? err.message.trim()
        : "Die Freigabe ist derzeit nicht möglich.");
    } finally {
      if (genRef.current === meinGen && zugangRef.current === meinKey) setLaeuft(false);
    }
  };

  const aufBetriebUmschalten = async (zielAktiv) => {
    if (!kannBetriebUmschalten || istDemo || !sitzungAktiv || zugangAbgelaufen || betriebLaeuft) return;
    const fn = typeof betriebEinstellungSetzen === "function"
      ? betriebEinstellungSetzen
      : standardBetriebEinstellungSetzen;
    const meinKey = zugangRef.current;
    setBetriebLaeuft(true);
    setBetriebFehler("");
    setBetriebHinweis("");
    try {
      const antwort = await fn(zielAktiv);
      if (zugangRef.current !== meinKey) return;
      const neuerStand = istObjekt(antwort) && typeof antwort.betriebAktiviert === "boolean"
        ? antwort.betriebAktiviert
        : (istObjekt(antwort) && typeof antwort.betriebAktiv === "boolean"
          ? antwort.betriebAktiv
          : (istObjekt(antwort) && typeof antwort.aktiv === "boolean" ? antwort.aktiv : zielAktiv));
      if (istObjekt(antwort) && istObjekt(antwort.status)) {
        setStatus(antwort.status);
      } else {
        setStatus((alt) => (istObjekt(alt) ? {
          ...alt,
          betriebAktiv: neuerStand,
          betriebAktiviert: neuerStand,
          ...(typeof (antwort && antwort.aktiviert) === "boolean" ? { aktiviert: antwort.aktiviert } : {}),
          ...(typeof (antwort && antwort.globalNotschalter) === "boolean" ? { globalNotschalter: antwort.globalNotschalter } : {}),
          ...(typeof (antwort && antwort.betriebNotschalter) === "boolean" ? { betriebNotschalter: antwort.betriebNotschalter } : {}),
          ...(Array.isArray(antwort && antwort.sperrgruende) ? { sperrgruende: antwort.sperrgruende } : {}),
          ...(typeof (antwort && antwort.signaturStatus) === "string" ? { signaturStatus: antwort.signaturStatus } : {}),
        } : alt));
      }
      setBetriebHinweis(neuerStand
        ? "Dokumentenverarbeitung wurde für diesen Betrieb aktiviert."
        : "Dokumentenverarbeitung wurde für diesen Betrieb deaktiviert.");
    } catch (err) {
      if (zugangRef.current !== meinKey) return;
      setBetriebFehler(err && typeof err.message === "string" && err.message.trim()
        ? err.message.trim()
        : "Die Betriebseinstellung konnte nicht gespeichert werden.");
    } finally {
      if (zugangRef.current === meinKey) setBetriebLaeuft(false);
    }
  };

  const aufBereinigungNachholen = async () => {
    if (!lokalBereit || !ergebnisObj || ergebnisObj.zustand !== "freigegeben" || !entwurfBereinigungOffen || laeuft) return;
    const fn = typeof dateiBereinigungNachholen === "function"
      ? dateiBereinigungNachholen
      : (typeof dateiUebernommen === "function" ? dateiUebernommen : standardDateiBereinigungNachholen);
    const meinGen = ++genRef.current;
    const meinKey = zugangRef.current;
    setLaeuft(true);
    setFehler("");
    try {
      const antwort = await fn(ergebnisObj.id, status);
      if (genRef.current !== meinGen || zugangRef.current !== meinKey) return;
      if (istObjekt(antwort) && antwort.id === ergebnisObj.id && (antwort.zustand === "verworfen" || antwort.zustand === "uebernommen")) {
        const uebernommeneId = ergebnisObj.id;
        const geretteterStand = entwurfBereinigungOffen;
        setErgebnis(null);
        setZuordnungGeprueft(false);
        setHinweiseGeprueft(false);
        setBestaetigt(false);
        setSammelZuordnung({});
        setMarkierteZeile(null);
        setEntwurfVorschau(null);
        setEntwurfPersonen({});
        setEntwurfDienste({});
        setKonfliktPauschal("");
        setEntwurfZellen({});
        setEntwurfHinweiseBestaetigt(false);
        setEntwurfVorschauVeraltet(false);
        setEntwurfBereinigungOffen(null);
        setEntwurfStatusUnklar(false);
        setUebernommenHinweis(
          `Originaldatei gelöscht. Der zuvor gespeicherte Tagesplan-Entwurf (Stand ${geretteterStand.stand ?? "—"}, ${geretteterStand.zellen ?? 0} Zelle(n), nicht veröffentlicht) bleibt erhalten.`,
        );
        if (typeof onEntwurfGespeichert === "function") {
          onEntwurfGespeichert({
            entwurfGespeichert: true,
            bereinigungOffen: false,
            veroeffentlicht: false,
            stand: geretteterStand.stand ?? null,
            monate: geretteterStand.monate ?? [],
            zellen: geretteterStand.zellen ?? 0,
            id: uebernommeneId,
          });
        }
        if (typeof onVerworfen === "function") onVerworfen(uebernommeneId);
      } else {
        setFehler("Die Löschung der Originaldatei ist nicht bestätigt. Bei unklarem Status bitte keinen neuen Upload starten.");
      }
    } catch {
      if (genRef.current !== meinGen || zugangRef.current !== meinKey) return;
      setFehler("Die Löschung der Originaldatei ist nicht bestätigt. Bei unklarem Status bitte keinen neuen Upload starten.");
    } finally {
      if (genRef.current === meinGen && zugangRef.current === meinKey) setLaeuft(false);
    }
  };

  const aufEntwurfVorschauLaden = async () => {
    if (!kannUebernommen || !ergebnisObj || entwurfBereinigungOffen) return;
    const fn = typeof entwurfVorschauLaden === "function" ? entwurfVorschauLaden : standardEntwurfVorschauLaden;
    const meinGen = ++genRef.current;
    const meinKey = zugangRef.current;
    setLaeuft(true);
    setFehler("");
    setEntwurfStatusUnklar(false);
    try {
      const antwort = await fn(ergebnisObj.id, status, {
        monat: MONAT_MUSTER.test(zielMonat) ? zielMonat : null,
        ueberschneidungModus: modusFuerServer(ueberschneidungModus),
        personZuordnungen: mergePersonZuordnungen(sammelZuordnung, entwurfPersonen),
        dienstZuordnungen: entwurfDienste,
        konfliktPauschal: konfliktPauschal || null,
        zellEntscheidungen: entwurfZellen,
      });
      if (genRef.current !== meinGen || zugangRef.current !== meinKey) return;
      if (istObjekt(antwort) && typeof antwort.bestaetigung === "string") {
        setEntwurfVorschau(antwort);
        setEntwurfVorschauVeraltet(false);
        setEntwurfHinweiseBestaetigt(false);
      } else {
        setFehler("Die Entwurfsvorschau ist unvollständig. Die Originaldatei wurde nicht gelöscht.");
      }
    } catch (err) {
      if (genRef.current !== meinGen || zugangRef.current !== meinKey) return;
      setFehler(err && typeof err.message === "string" && err.message.trim()
        ? `${err.message.trim()} Die Originaldatei wurde nicht gelöscht.`
        : "Die Entwurfsvorschau konnte nicht geladen werden. Die Originaldatei wurde nicht gelöscht.");
    } finally {
      if (genRef.current === meinGen && zugangRef.current === meinKey) setLaeuft(false);
    }
  };

  const aufEntwurfSpeichern = async () => {
    if (!kannUebernommen || !ergebnisObj || !entwurfVorschau || entwurfVorschauVeraltet || entwurfBereinigungOffen) return;
    if (entwurfVorschau.uebernahmeMoeglich !== true) return;
    const geplanteMonate = Array.isArray(entwurfVorschau.monate)
      ? entwurfVorschau.monate
        .filter((x) => istObjekt(x) && sichereAnzahl(x.geplanteZellenAnzahl) > 0)
        .map((x) => ({ ym: x.ym, basisVersion: x.basisVersion, marke: x.marke ?? null }))
      : [];
    if (!geplanteMonate.length) {
      setFehler("Es gibt keine zulässigen Änderungen zum Speichern. Die Originaldatei wurde nicht gelöscht.");
      return;
    }
    if (entwurfVorschau.hatWarnungen === true && !entwurfHinweiseBestaetigt) {
      setFehler("Bitte bestätigen Sie zunächst die offenen Hinweise vor dem Speichern.");
      return;
    }
    const fn = typeof entwurfUebernehmen === "function" ? entwurfUebernehmen : standardEntwurfUebernehmen;
    const meinGen = ++genRef.current;
    const meinKey = zugangRef.current;
    setLaeuft(true);
    setFehler("");
    setEntwurfStatusUnklar(false);
    try {
      const antwort = await fn(ergebnisObj.id, status, {
        bestaetigung: entwurfVorschau.bestaetigung,
        planRevision: entwurfVorschau.planRevision,
        monat: MONAT_MUSTER.test(zielMonat) ? zielMonat : null,
        monate: geplanteMonate,
        ueberschneidungModus: modusFuerServer(ueberschneidungModus),
        personZuordnungen: mergePersonZuordnungen(sammelZuordnung, entwurfPersonen),
        dienstZuordnungen: entwurfDienste,
        konfliktPauschal: konfliktPauschal || null,
        zellEntscheidungen: entwurfZellen,
        hinweiseBestaetigt: entwurfHinweiseBestaetigt,
      });
      if (genRef.current !== meinGen || zugangRef.current !== meinKey) return;
      if (istObjekt(antwort) && antwort.entwurfGespeichert === true) {
        const uebernommeneId = ergebnisObj.id;
        const monatsText = Array.isArray(antwort.monate)
          ? antwort.monate.map((x) => x.ym).filter(Boolean).join(", ")
          : "";
        setErgebnis(null);
        setZuordnungGeprueft(false);
        setHinweiseGeprueft(false);
        setBestaetigt(false);
        setSammelZuordnung({});
        setMarkierteZeile(null);
        setEntwurfVorschau(null);
        setEntwurfPersonen({});
        setEntwurfDienste({});
        setKonfliktPauschal("");
        setEntwurfZellen({});
        setEntwurfHinweiseBestaetigt(false);
        setEntwurfVorschauVeraltet(false);
        setEntwurfBereinigungOffen(null);
        setUebernommenHinweis(
          `Tagesplan-Entwurf gespeichert${monatsText ? ` (${monatsText})` : ""} — ${sichereAnzahl(antwort.zellen)} Zelle(n), nicht veröffentlicht. Die Originaldatei wurde gelöscht.`,
        );
        if (typeof onEntwurfGespeichert === "function") onEntwurfGespeichert(antwort);
        if (typeof onVerworfen === "function") onVerworfen(uebernommeneId);
      } else {
        setEntwurfStatusUnklar(true);
        setFehler("Der Speicherstatus ist unklar. Bitte den aktuellen Planstand prüfen, bevor erneut gespeichert wird.");
      }
    } catch (err) {
      if (genRef.current !== meinGen || zugangRef.current !== meinKey) return;
      if (err && err.entwurfGespeichert === true) {
        const offen = {
          id: ergebnisObj.id,
          stand: err.stand ?? null,
          monate: Array.isArray(err.monate) ? err.monate : [],
          zellen: sichereAnzahl(err.zellen),
        };
        setEntwurfBereinigungOffen(offen);
        setFehler("Der Tagesplan-Entwurf wurde gespeichert, die Originaldatei konnte jedoch noch nicht gelöscht werden. Bitte nur die Bereinigung nachholen (kein erneuter Import).");
        if (typeof onEntwurfGespeichert === "function") {
          onEntwurfGespeichert({
            entwurfGespeichert: true,
            bereinigungOffen: true,
            veroeffentlicht: false,
            stand: offen.stand,
            monate: offen.monate,
            zellen: offen.zellen,
            id: offen.id,
          });
        }
      } else if (err && (err.unklar === true || err.status === 0)) {
        setEntwurfStatusUnklar(true);
        setFehler("Die Antwort zur Entwurfsspeicherung ist unklar. Bitte vor einem weiteren Versuch den Planstand neu laden.");
      } else {
        setFehler(err && typeof err.message === "string" && err.message.trim()
          ? err.message.trim()
          : "Der Tagesplan-Entwurf konnte nicht gespeichert werden. Die Originaldatei wurde nicht gelöscht.");
      }
    } finally {
      if (genRef.current === meinGen && zugangRef.current === meinKey) setLaeuft(false);
    }
  };

  const aufZuordnungBestaetigen = () => {
    if (!ergebnisObj || !auswertung || pruefstatus.hatFehler || laeuft) return;
    if (bestaetigt) {
      setBestaetigt(false);
      return;
    }
    if (!zuordnungGeprueft || (pruefstatus.hatWarnungsPruefbedarf && !hinweiseGeprueft)) return;
    const hash = auswertung && typeof auswertung.vorschauHash === "string" && /^[0-9a-f]{64}$/.test(auswertung.vorschauHash)
      ? auswertung.vorschauHash
      : null;
    setBestaetigt(true);
    if (typeof onZuordnungBestaetigen === "function") {
      onZuordnungBestaetigen({
        id: ergebnisObj.id,
        vorschauHash: hash,
        bestaetigt: true,
        ueberschneidungModus,
      });
    }
  };

  const statusText = statusLaedt
    ? "Status wird geprüft …"
    : lokalBereit
      ? "Lokal bereit — kein externer Dienst"
      : statusFehler ? "Deaktiviert — Status nicht geladen" : "Deaktiviert — Freigabe ausstehend";

  const kategorienListe = schwaerzung && istObjekt(schwaerzung.kategorien)
    ? Object.entries(schwaerzung.kategorien).filter(([, wert]) => sichereAnzahl(wert) > 0)
    : [];
  const auswertungHinweise = auswertung ? sichereTextListe(auswertung.hinweise) : [];
  const vorschauZeilen = useMemo(() => (
    schwaerzung && Array.isArray(schwaerzung.vorschauZeilen)
      ? schwaerzung.vorschauZeilen.filter((z) => typeof z === "string")
      : []
  ), [schwaerzung]);
  const effektiveKorrekturOptionen = useMemo(() => (
    Array.isArray(korrekturOptionen) && korrekturOptionen.length > 0
      ? korrekturOptionen
      : [
        { id: "pruefen", label: "Manuell prüfen" },
        { id: "ueberspringen", label: "Bewusst überspringen" },
      ]
  ), [korrekturOptionen]);
  const vergleichDaten = useMemo(() => (
    ergebnisObj && auswertung
      ? sichereVergleichEintraegeAusUpload(
        ergebnisObj,
        auswertung,
        schwaerzung,
        vorschauZeilen,
        pruefstatus,
      )
      : null
  ), [ergebnisObj, auswertung, schwaerzung, vorschauZeilen, pruefstatus]);
  const aktivePersonenOptionen = useMemo(() => {
    const liste = sitz && sitz.mandant && Array.isArray(sitz.mandant.personen) ? sitz.mandant.personen : [];
    return liste
      .filter((p) => istObjekt(p) && p.id !== undefined && p.id !== null && p.anonym !== true)
      .map((p) => ({
        id: String(p.id),
        label: [p.nachname, p.vorname].filter((x) => typeof x === "string" && x.trim()).join(", ") || String(p.id),
      }))
      .sort((a, b) => a.label.localeCompare(b.label, "de"));
  }, [sitz]);
  const aktiveDiensteOptionen = useMemo(() => {
    const liste = sitz && sitz.mandant && Array.isArray(sitz.mandant.dienstarten) ? sitz.mandant.dienstarten : [];
    return liste
      .filter((d) => istObjekt(d) && typeof d.id === "string" && d.id.trim())
      .map((d) => ({
        id: d.id,
        label: [d.kurz || d.id, d.name].filter((x) => typeof x === "string" && x.trim()).join(" — "),
      }))
      .sort((a, b) => a.label.localeCompare(b.label, "de"));
  }, [sitz]);
  const entwurfDienstEintraege = useMemo(() => (
    entwurfVorschau && Array.isArray(entwurfVorschau.offeneDienste)
      ? entwurfVorschau.offeneDienste.filter((d) => istObjekt(d) && typeof d.schluessel === "string" && d.schluessel)
      : []
  ), [entwurfVorschau]);
  const entwurfPersonEintraege = useMemo(() => {
    const basis = entwurfVorschau && Array.isArray(entwurfVorschau.offenePersonen)
      ? entwurfVorschau.offenePersonen
      : [];
    const seen = new Set(basis.map((x) => x && x.schluessel).filter(Boolean));
    const gemischt = mergePersonZuordnungen(sammelZuordnung, entwurfPersonen);
    const extra = Object.keys(gemischt)
      .filter((k) => !seen.has(k))
      .map((schluessel) => ({ schluessel, art: "zugeordnet", zeilen: [], seiten: [], kandidatenIds: [], zugeordnet: gemischt[schluessel] }));
    return [...basis, ...extra];
  }, [entwurfVorschau, sammelZuordnung, entwurfPersonen]);
  const konflikteAbgeschnitten = !!(entwurfVorschau && (
    entwurfVorschau.konflikteAbgeschnitten === true
    || entwurfVorschau.konflikteGekuerzt === true
    || sichereAnzahl(entwurfVorschau.konflikteGesamt) > 200
  ));
  const kannEntwurfSpeichern = kannUebernommen
    && !entwurfBereinigungOffen
    && !entwurfStatusUnklar
    && !entwurfVorschauVeraltet
    && !!entwurfVorschau
    && entwurfVorschau.uebernahmeMoeglich === true
    && istObjekt(entwurfVorschau.zusammenfassung)
    && sichereAnzahl(entwurfVorschau.zusammenfassung.geplanteZellenAnzahl) > 0
    && (entwurfVorschau.hatWarnungen !== true || entwurfHinweiseBestaetigt);

  return (
    <section aria-labelledby={titelId} data-altplan-upload-panel>
      <Card className="kachel-karte" style={{ padding: "var(--v4-abstand-5, 20px)", display: "grid", gap: "var(--v4-abstand-4, 16px)", color: "var(--v4-text)", borderRadius: "var(--v4-r-kachel, 24px)", minWidth: 0, maxWidth: "100%", boxSizing: "border-box", overflowWrap: "anywhere" }}>
        {/* Kopfzeile mit Status-Pille */}
        <div style={{ display: "flex", flexWrap: "wrap", alignItems: "center", justifyContent: "space-between", gap: "var(--v4-abstand-3, 12px)" }}>
          <div style={{ display: "flex", alignItems: "center", gap: "var(--v4-abstand-2, 8px)" }}>
            <Icon n={lokalBereit ? "upload" : "schloss"} size={20} />
            <h2
              id={titelId}
              style={{ margin: 0, fontSize: "var(--v4-schrift-gross, 16px)", fontWeight: 620 }}
            >
              Altplan lokal hochladen und prüfen
            </h2>
          </div>
          <div style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: "var(--v4-abstand-2, 8px)" }}>
            <span style={{ display: "inline-flex", alignItems: "center", gap: "var(--v4-abstand-1, 6px)", padding: "4px 10px", borderRadius: "var(--v4-r-pille, 999px)", fontSize: 12.5, fontWeight: 600, color: "var(--v4-accent)", background: "var(--v4-accent-light, var(--v4-flaeche-still))", border: "1px solid var(--v4-accent)" }}>
              <Icon n="schild" size={14} />
              <span>0 € · Lokal</span>
            </span>
            <span role="status" aria-live="polite" style={{ display: "inline-flex", alignItems: "center", gap: "var(--v4-abstand-1, 6px)", padding: "4px 10px", borderRadius: "var(--v4-r-pille, 999px)", fontSize: 12.5, fontWeight: 600, color: lokalBereit ? "var(--v4-ok)" : "var(--v4-warn)", background: "var(--v4-flaeche-still)", border: `1px solid ${lokalBereit ? "var(--v4-ok)" : "var(--v4-warn)"}` }}>
              <Icon n={lokalBereit ? "kreis-haken" : "warnung"} size={14} />
              <span>{statusText}</span>
            </span>
          </div>
        </div>

        {/* Transparenter Lokal-0-€- und Datenschutzhinweis */}
        <div id={hinweisId} role="note" style={{ padding: "var(--v4-abstand-3, 12px)", borderRadius: "var(--v4-r-mittel, 12px)", border: "1px solid var(--v4-line)", background: "var(--v4-flaeche)", color: "var(--v4-dim)", fontSize: 13, lineHeight: 1.55, display: "grid", gap: "var(--v4-abstand-1, 6px)" }}>
          <div>
            <strong style={{ color: "var(--v4-text)" }}>Lokale Verarbeitung (0 €, 0 Credits, keine Weitergabe):</strong>{" "}
            Alle Dateien werden ausschließlich auf dem eigenen Server (IONOS) verarbeitet. Es erfolgt keine
            Übertragung an externe Anbieter, keine externe KI und kein Gemini-Aufruf.
          </div>
          <div>
            <strong>Direkter Originalupload (Variante D):</strong>{" "}
            Keine verpflichtende Vorab-Schwärzungsanwendung und keine zusätzliche wiederkehrende Bestätigungsmaske
            vor jedem Upload. Bitte entfernen Sie vor dem Import Gesundheitsangaben, Abwesenheitsgründe und alle
            für die Schichtzuordnung entbehrlichen Spalten (keine Gesundheits- oder Diagnosedaten (Art. 9 DSGVO)
            sowie keine Abwesenheits- oder Schutzdaten hochladen).
          </div>
          <div>
            <strong style={{ color: "var(--v4-text)" }}>Formate &amp; Limit:</strong>{" "}
            Zulässig sind {DATEITYP_LABEL} bis höchstens 10 MB. Dateinamen werden nicht gespeichert. Persistierte, mandantenisolierte Quarantäne: Es gilt eine 24-Stunden-Grenze (höchstens 24 Stunden) ab Upload der Originaldatei. Ein erneutes Öffnen verlängert die Frist nicht. Nach erfolgreicher Übernahme, Abbruch oder Schadsoftwarebefund wird das Original sofort gelöscht. Nur für zulässige inhaltsleere technische Nachweise gilt die Obergrenze 7 Tage.
            Prüfart: <strong>{formatierePruefart(status && status.pruefart, status && status.clamavAktiv)}</strong>.
          </div>
          <div>
            <strong style={{ color: "var(--v4-text)" }}>Kein automatisches Überschreiben:</strong>{" "}
            Der Upload erzeugt ausschließlich eine geschwärzte Import-Vorschau. Ein Produktivplan wird erst
            nach ausdrücklicher Prüfung und Übernahme geändert.
          </div>
          {!ocrBereit && (
            <div>
              <strong style={{ color: "var(--v4-text)" }}>Texterkennung (OCR):</strong>{" "}
              Nicht verfügbar — Scan-PDFs und Bilder werden lokal strukturgeprüft, jedoch ohne automatische Texterkennung.
            </div>
          )}
          {lokalBereit && dsfaHinweisText && (
            <div style={{ color: "var(--v4-warn)" }}>
              <strong>DSFA-Vorbehalt:</strong> {dsfaHinweisText}
            </div>
          )}
          {lokalBereit && werkzeugMeldungen.length > 0 && (
            <ul style={WERKZEUG_LISTE_STYLE}>
              {werkzeugMeldungen.map((m, i) => (
                <li key={`${i}-${m}`}>{m}</li>
              ))}
            </ul>
          )}
        </div>

        {/* Signatur-Frische (Warnung > 4 Tage / Sperre > 7 Tage) */}
        {signaturWarnung && (
          <div role="note" data-altplan-signatur-hinweis style={SIGNATUR_WARN_BOX_STYLE}>
            <div style={BEFUND_KOPF_STYLE}>
              <Icon n="warnung" size={16} />
              <span>
                Virensignaturen veraltet ({signaturInfo.alterTage !== null ? `${signaturInfo.alterTage.toFixed(1).replace(".", ",")} Tage` : "> 4 Tage"})
              </span>
            </div>
            <p style={NOTE_ABSATZ_STYLE}>
              Uploads sind derzeit noch möglich, werden jedoch nach 7 Tagen ohne erfolgreiche Signaturaktualisierung automatisch gesperrt.
            </p>
          </div>
        )}
        {signaturAbgelaufen && (
          <div role="alert" data-altplan-signatur-hinweis style={SIGNATUR_FEHLER_BOX_STYLE}>
            <div style={BEFUND_KOPF_STYLE}>
              <Icon n="warnung" size={16} />
              <span>
                Virensignaturen abgelaufen ({signaturInfo.alterTage !== null ? `${signaturInfo.alterTage.toFixed(1).replace(".", ",")} Tage` : "> 7 Tage"}) — Upload gesperrt
              </span>
            </div>
            <p style={NOTE_ABSATZ_STYLE}>
              Aus Sicherheitsgründen werden neue Uploads erst wieder nach einer erfolgreichen Signaturaktualisierung angenommen.
            </p>
          </div>
        )}

        {/* E26-B Variante C: Betriebsleitung-Steuerung (strikt nur leitung) */}
        {kannBetriebUmschalten && !istDemo && sitzungAktiv && !zugangAbgelaufen && (
          <div data-altplan-betrieb-steuerung role="region" aria-label="Betriebseinstellung Dokumentenverarbeitung" style={BETRIEB_BOX_STYLE}>
            <div style={BETRIEB_KOPF_STYLE}>
              <span>
                Dokumentenverarbeitung für diesen Betrieb:{" "}
                <strong>{betriebAktiv ? "aktiv" : "deaktiviert"}</strong>
                {betriebGesperrt && " (durch Betreiber gesperrt)"}
                {globalNotschalterAktiv && " (globaler Notschalter aktiv)"}
              </span>
              <Btn
                kind={betriebAktiv ? "quiet" : "primary"}
                size="sm"
                disabled={betriebLaeuft || globalNotschalterAktiv || betriebGesperrt}
                style={TOUCH_STYLE}
                aria-label={betriebAktiv
                  ? "Für Betrieb deaktivieren: Dokumentenverarbeitung abschalten"
                  : "Für Betrieb aktivieren: Dokumentenverarbeitung einschalten"}
                onClick={() => aufBetriebUmschalten(!betriebAktiv)}
              >
                <Icon n={betriebAktiv ? "schloss" : "kreis-haken"} size={16} />
                <span>{betriebAktiv ? "Für Betrieb deaktivieren" : "Für Betrieb aktivieren"}</span>
              </Btn>
            </div>
            {betriebHinweis && <p role="status" aria-live="polite" style={NOTE_ABSATZ_STYLE}>{betriebHinweis}</p>}
            {betriebFehler && <Feldfehler text={betriebFehler} />}
          </div>
        )}

        {/* Sperrhinweis bei inaktivem Status */}
        {!lokalBereit && (
          <div role="alert" style={{ padding: "var(--v4-abstand-3, 12px)", borderRadius: "var(--v4-r-mittel, 12px)", border: "1px solid var(--v4-warn)", background: "var(--v4-flaeche-still)", color: "var(--v4-text)", fontSize: 13, lineHeight: 1.5, display: "flex", flexWrap: "wrap", alignItems: "center", justifyContent: "space-between", gap: "var(--v4-abstand-3, 12px)" }}>
            <div>
              <strong>Upload derzeit gesperrt:</strong> {formatiereTore(status)}.
              {statusFehler && <span> Der Serverstatus konnte nicht geladen werden.</span>}
              {werkzeugMeldungen.length > 0 && (
                <ul style={WERKZEUG_LISTE_STYLE}>
                  {werkzeugMeldungen.map((m, i) => (
                    <li key={`${i}-${m}`}>{m}</li>
                  ))}
                </ul>
              )}
            </div>
            <Btn kind="quiet" size="sm" disabled={statusLaedt} style={TOUCH_STYLE} aria-label="Upload-Status erneut prüfen" onClick={() => ladeStatus()}>
              <Icon n="rueckgaengig" size={16} />
              <span>Erneut prüfen</span>
            </Btn>
          </div>
        )}

        {/* Optionale Monatszuordnung */}
        <div style={{ maxWidth: 260 }}>
          <Field
            label="Zielmonat (optional, für Tagesspalten)"
            hint="Format JJJJ-MM, z. B. 2027-01"
          >
            <input
              id={monatId}
              type="month"
              className="inp"
              value={zielMonat}
              disabled={gesperrt}
              aria-label="Zielmonat für die Datumszuordnung"
              onChange={(ev) => {
                setZielMonat(ev.target.value);
                setEntwurfVorschauVeraltet(true);
                setEntwurfHinweiseBestaetigt(false);
              }}
              style={{ minHeight: 44, width: "100%", maxWidth: "100%", boxSizing: "border-box" }}
            />
          </Field>
        </div>

        {/* Drag-&-Drop- und Dateiauswahlbereich */}
        <div
          role="region"
          aria-label="Bereich zum Ablegen oder Auswählen einer Altplan-Datei"
          aria-disabled={gesperrt ? "true" : undefined}
          onDragOver={(ev) => {
            ev.preventDefault();
            if (!gesperrt) setDragAktiv(true);
          }}
          onDragLeave={() => setDragAktiv(false)}
          onDrop={aufDrop}
          style={{
            padding: "var(--v4-abstand-5, 20px)",
            borderRadius: "var(--v4-r-mittel, 12px)",
            border: `2px dashed ${dragAktiv && !gesperrt ? "var(--v4-accent)" : "var(--v4-steuer)"}`,
            background: gesperrt ? "var(--v4-flaeche-still)" : "var(--v4-flaeche)",
            color: gesperrt ? "var(--v4-dim)" : "var(--v4-text)",
            cursor: gesperrt ? "not-allowed" : "default",
            transitionProperty: "border-color, background-color", minWidth: 0, maxWidth: "100%", boxSizing: "border-box",
            transitionDuration: "var(--v4-kurz, 120ms)",
          }}
        >
          <Field
            label={`Altplan-Datei auswählen (${DATEITYP_LABEL}, max. 10 MB)`}
            hint={lokalBereit
              ? "Datei hier ablegen oder über die Dateiauswahl öffnen. Aktive PDF-Inhalte und Makros werden abgewiesen."
              : "Auswahl und Ablegen sind erst aktiv, wenn der lokale Verarbeitungsweg freigeschaltet ist."}
          >
            <input
              type="file"
              className="inp"
              accept={ACCEPT_ATTR}
              disabled={gesperrt}
              aria-describedby={hinweisId}
              aria-invalid={fehler ? "true" : undefined}
              onChange={aufAuswahl}
              style={{ minHeight: 44, paddingTop: 9, paddingBottom: 9, width: "100%", maxWidth: "100%", boxSizing: "border-box" }}
            />
          </Field>
          <div style={KAMERA_FELD_STYLE}>
            <Field
              label="Foto direkt mit Kamera aufnehmen (mobil)"
              hint="Öffnet auf unterstützten Mobilgeräten direkt die Kamera für abfotografierte Dienstpläne."
            >
              <input
                type="file"
                className="inp"
                accept="image/*"
                capture="environment"
                disabled={gesperrt}
                aria-label="Foto direkt mit Kamera aufnehmen"
                aria-describedby={hinweisId}
                onChange={aufAuswahl}
                style={INPUT_TOUCH_STYLE}
              />
            </Field>
          </div>
          {laeuft && (
            <p role="status" aria-live="polite" style={{ margin: "10px 0 0", fontSize: 13, color: "var(--v4-dim)" }}>
              Datei wird lokal geprüft und ausgewertet …
            </p>
          )}
        </div>

        {fehler && <Feldfehler id={fehlerId} text={fehler} />}
        {uebernommenHinweis && <p role="status" aria-live="polite" className="leise">{uebernommenHinweis}</p>}

        {/* Ergebnis, Schwärzungsvorschau & Zuordnungsbestätigung */}
        {ergebnisObj && (
          <div
            data-altplan-ergebnis
            style={{
              display: "grid",
              gap: "var(--v4-abstand-4, 16px)",
              padding: "var(--v4-abstand-4, 16px)",
              borderRadius: "var(--v4-r-mittel, 12px)",
              border: "1px solid var(--v4-line)",
              background: "var(--v4-flaeche)",
            }}
          >
            {/* Datei- & Prüfstatus */}
            <div
              role="status"
              aria-live="polite"
              style={{
                display: "flex",
                flexWrap: "wrap",
                alignItems: "center",
                justifyContent: "space-between",
                gap: "var(--v4-abstand-2, 8px)",
                fontSize: 13,
              }}
            >
              <div style={{ display: "flex", flexWrap: "wrap", gap: "var(--v4-abstand-3, 12px)" }}>
                <span>
                  Typ: <strong>{typeof ergebnisObj.typ === "string" && ergebnisObj.typ ? ergebnisObj.typ.toUpperCase() : "—"}</strong>
                </span>
                <span>
                  Größe: <strong>{formatiereGroesse(ergebnisObj.groesse)}</strong>
                </span>
                <span>
                  Zustand: <strong>{typeof ergebnisObj.zustand === "string" && ergebnisObj.zustand ? ergebnisObj.zustand : "unbekannt"}</strong>
                </span>
                <span>
                  Prüfart: <strong>{formatierePruefart(ergebnisObj.pruefart, ergebnisObj.clamavAktiv)}</strong>
                </span>
              </div>
              <Btn
                kind="quiet"
                size="sm"
                disabled={laeuft}
                style={TOUCH_STYLE}
                aria-label="Verwerfen: hochgeladenes Dokument sofort löschen"
                onClick={aufVerwerfen}
              >
                <Icon n="x" size={16} />
                <span>Verwerfen</span>
              </Btn>
            </div>

            {/* Sidecar-Rückfallhinweis (z. B. wenn ClamAV/OCR-Sidecar offline oder nicht konfiguriert) */}
            {sidecarHinweisText && (
              <p role="note" style={WARN_HINWEIS_STYLE}>
                {sidecarHinweisText}
              </p>
            )}

            {/* Hinweise aus der lokalen Extraktion */}
            {auswertungHinweise.length > 0 && (
              <ul
                role="note"
                style={{
                  margin: 0,
                  padding: "10px 14px 10px 28px",
                  borderRadius: "var(--v4-r-klein, 8px)",
                  border: "1px solid var(--v4-line)",
                  background: "var(--v4-flaeche-still)",
                  color: "var(--v4-dim)",
                  fontSize: 12.5,
                  lineHeight: 1.5,
                }}
              >
                {auswertungHinweise.map((h, i) => (
                  <li key={`${i}-${h}`}>{h}</li>
                ))}
              </ul>
            )}

            {/* XLSX-Hinweise */}
            {xlsxHinweise && (
              <div style={{ fontSize: 12.5, color: "var(--v4-dim)", lineHeight: 1.5 }}>
                Arbeitsmappe: <strong>{sichereAnzahl(xlsxHinweise.blattAnzahl)}</strong> Blatt/Blätter ·{" "}
                <strong>{sichereAnzahl(xlsxHinweise.zeilenGesamt)}</strong> Zeile(n) ·{" "}
                <strong>{sichereAnzahl(xlsxHinweise.formelAnzahl)}</strong> Formel(n) (nicht ausgeführt)
              </div>
            )}

            {/* Schwärzungsvorschau */}
            {schwaerzung && (
              <div
                data-schwaerzung-vorschau
                role="region"
                aria-label="Schwärzungsvorschau ohne Klarnamen"
                style={{
                  display: "grid",
                  gap: "var(--v4-abstand-2, 8px)",
                  padding: "var(--v4-abstand-3, 12px)",
                  borderRadius: "var(--v4-r-klein, 8px)",
                  border: "1px solid var(--v4-line)",
                  background: "var(--v4-flaeche-still)",
                }}
              >
                <div style={{ display: "flex", alignItems: "center", gap: "var(--v4-abstand-2, 8px)", fontSize: 13 }}>
                  <Icon n="schloss" size={16} />
                  <strong>
                    Schwärzungsvorschau ({sichereAnzahl(schwaerzung.ersatzAnzahl)} Ersetzung(en))
                  </strong>
                </div>
                {kategorienListe.length > 0 && (
                  <div style={{ display: "flex", flexWrap: "wrap", gap: "var(--v4-abstand-2, 8px)", fontSize: 12, color: "var(--v4-dim)" }}>
                    {kategorienListe.map(([k, anzahl]) => (
                      <span
                        key={k}
                        style={{
                          padding: "2px 8px",
                          borderRadius: "var(--v4-r-pille, 999px)",
                          border: "1px solid var(--v4-line)",
                          background: "var(--v4-flaeche)",
                        }}
                      >
                        {Object.hasOwn(KATEGORIE_LABEL, k) ? KATEGORIE_LABEL[k] : k}: {sichereAnzahl(anzahl)}
                      </span>
                    ))}
                  </div>
                )}
                {schwaerzung.gekuerzt === true && (
                  <p role="note" style={WARN_HINWEIS_STYLE}>
                    Vorschau gekürzt — es wird nur ein begrenzter Ausschnitt angezeigt.
                  </p>
                )}
                {vorschauZeilen.length > 0 ? (
                  <pre
                    style={{
                      margin: 0,
                      padding: "var(--v4-abstand-3, 12px)",
                      borderRadius: "var(--v4-r-klein, 8px)",
                      border: "1px solid var(--v4-line)",
                      background: "var(--v4-flaeche)",
                      color: "var(--v4-text)",
                      fontSize: 12,
                      lineHeight: 1.5,
                      overflowX: "auto",
                      whiteSpace: "pre-wrap",
                    }}
                  >
                    {vorschauZeilen.map((zeileText, i) => (
                      <div
                        key={i}
                        data-quelle-zeile={i + 1}
                        style={markierteZeile === i + 1
                          ? { background: "var(--v4-accent-light)", outline: "2px solid var(--v4-accent)", outlineOffset: "-1px" }
                          : undefined}
                      >
                        {`${i + 1}: ${abwesend(norm(zeileText)) ? "Abwesenheit (Art nicht übernommen)" : zeileText}`}
                      </div>
                    ))}
                  </pre>
                ) : (
                  <p style={{ margin: 0, fontSize: 12.5, color: "var(--v4-dim)" }}>
                    Keine Text- oder Tabellenvorschau verfügbar.
                  </p>
                )}
              </div>
            )}

            {vergleichDaten && (
              <>
                <div data-altplan-zuordnung-hinweis role="note" style={ZUORDNUNG_HINWEIS_STYLE}>
                  <strong>Mitarbeiterzuordnung &amp; Sammelbestätigung:</strong>{" "}
                  {(pruefstatus.unbekanntePersonen > 0 || fehlerCodes.includes("MEHRDEUTIGE_PERSON"))
                    ? "Mehrdeutige oder unbekannte Mitarbeiter müssen manuell zugeordnet oder per Sammelbestätigung geklärt werden. "
                    : "Prüfen Sie mehrdeutige oder unbekannte Mitarbeiter über die Sammelbestätigung und manuelle Korrektur. "}
                  Es werden keine Mitarbeiterkonten automatisch angelegt und keine Einladungen versendet.
                </div>
                <AltplanVergleich
                eintraege={vergleichDaten.eintraege}
                bereiche={vergleichDaten.bereiche}
                uebersprungen={vergleichDaten.uebersprungen}
                vollstaendigkeit={vergleichDaten.vollstaendigkeit}
                korrekturOptionen={effektiveKorrekturOptionen}
                sammelZuordnung={sammelZuordnung}
                onSprungZurQuelle={(eintrag) => {
                  if (eintrag && Number.isInteger(eintrag.zeile) && eintrag.zeile > 0) setMarkierteZeile(eintrag.zeile);
                }}
                onSammelkorrektur={(payload) => {
                  if (payload && payload.schluessel && payload.zielId) {
                    setSammelZuordnung((alt) => ({ ...alt, [payload.schluessel]: String(payload.zielId) }));
                    setZuordnungGeprueft(false);
                    setHinweiseGeprueft(false);
                    setBestaetigt(false);
                  }
                  if (typeof onSammelkorrektur === "function") onSammelkorrektur(payload);
                }}
                onSammelZuruecksetzen={(schluessel) => {
                  setSammelZuordnung((alt) => {
                    const neu = { ...alt };
                    delete neu[schluessel];
                    return neu;
                  });
                  setZuordnungGeprueft(false);
                  setHinweiseGeprueft(false);
                  setBestaetigt(false);
                }}
              />
              </>
            )}

            {/* Plausibilität & Zuordnungsbestätigung */}
            {auswertung && (
              <div
                data-zuordnung-bereich
                role="region"
                aria-label="Zuordnungsprüfung und Bestätigung"
                style={{
                  display: "grid",
                  gap: "var(--v4-abstand-3, 12px)",
                  padding: "var(--v4-abstand-3, 12px)",
                  borderRadius: "var(--v4-r-klein, 8px)",
                  border: `1px solid ${pruefstatus.hatFehler ? "var(--v4-danger)" : pruefstatus.hatWarnungsPruefbedarf ? "var(--v4-warn)" : "var(--v4-ok)"}`,
                  background: "var(--v4-flaeche-still)",
                }}
              >
                <div style={{ display: "flex", flexWrap: "wrap", gap: "var(--v4-abstand-3, 12px)", fontSize: 13 }}>
                  <span>
                    Plausibilität:{" "}
                    <strong>{pruefstatus.hatFehler ? "Fehler — Freigabe gesperrt" : pruefstatus.hatWarnungsPruefbedarf ? "Hinweise prüfen" : "Keine Fehler"}</strong>
                  </span>
                  <span>
                    Zuordnungen: <strong>{sichereAnzahl(auswertung.zuordnungenAnzahl)}</strong>
                  </span>
                  <span>
                    Unbekannte Personen: <strong>{pruefstatus.unbekanntePersonen}</strong>
                  </span>
                  <span>
                    Unbekannte Dienste: <strong>{pruefstatus.unbekannteDienste}</strong>
                  </span>
                  {pruefstatus.unsichereZellen > 0 && (
                    <span>
                      Unsichere Zellen: <strong>{pruefstatus.unsichereZellen}</strong>
                    </span>
                  )}
                  {typeof auswertung.vorschauHash === "string" && auswertung.vorschauHash && (
                    <span style={{ color: "var(--v4-dim)", fontSize: 12 }}>
                      Prüfsumme: <code>{String(auswertung.vorschauHash).slice(0, 12)}</code>
                    </span>
                  )}
                </div>

                {pruefstatus.gekappt && (
                  <p role="note" style={WARN_HINWEIS_STYLE}>
                    Hinweis: Große Datei — die Vorschau zeigt nur einen begrenzten Ausschnitt der Zeilen oder Zuordnungen.
                  </p>
                )}

                {pruefstatus.hatFehler && (
                  <div
                    role="alert"
                    data-altplan-fehler-hinweis
                    style={{ ...BEFUND_BOX_STYLE, border: "1px solid var(--v4-danger)" }}
                  >
                    <div style={{ ...BEFUND_KOPF_STYLE, color: "var(--v4-danger)" }}>
                      <Icon n="warnung" size={16} />
                      <span>Strukturelle Plausibilitätsfehler — Freigabe gesperrt</span>
                    </div>
                    <ul style={BEFUND_LISTE_STYLE}>
                      {pruefstatus.fehlerTexte.map((text, idx) => (
                        <li key={`${idx}-${text}`}>{text}</li>
                      ))}
                    </ul>
                    <p style={{ margin: 0, fontSize: 12.5, color: "var(--v4-dim)" }}>
                      Bitte korrigieren Sie die Ausgangsdatei und laden Sie sie erneut hoch — oder verwerfen Sie diesen Entwurf.
                    </p>
                  </div>
                )}

                {pruefstatus.hatAufloesbareZuordnungen && (
                  <div
                    role="note"
                    data-altplan-zuordnung-offen-hinweis
                    style={ZUORDNUNG_HINWEIS_STYLE}
                  >
                    <div style={BEFUND_KOPF_STYLE}>
                      <Icon n="warnung" size={16} />
                      <span>Offene Zuordnungen — vor der Entwurfsspeicherung klären</span>
                    </div>
                    <ul style={BEFUND_LISTE_STYLE}>
                      {pruefstatus.zuordnungsHinweisTexte.map((text, idx) => (
                        <li key={`${idx}-${text}`}>{text}</li>
                      ))}
                    </ul>
                    <p style={NOTE_ABSATZ_STYLE}>
                      Sie können diesen Upload trotzdem freigeben und in der Entwurfsvorschau Personen und Dienstcodes zuordnen oder bewusst überspringen.
                    </p>
                  </div>
                )}

                {pruefstatus.hatWarnung && (
                  <div
                    role="note"
                    data-altplan-warnung-hinweis
                    style={{ ...BEFUND_BOX_STYLE, border: "1px solid var(--v4-warn)" }}
                  >
                    <div style={{ ...BEFUND_KOPF_STYLE, color: "var(--v4-warn)" }}>
                      <Icon n="warnung" size={16} />
                      <span>Hinweise mit niedriger Erkennungssicherheit — bitte manuell prüfen</span>
                    </div>
                    <ul style={BEFUND_LISTE_STYLE}>
                      {pruefstatus.warnungTexte.map((text, idx) => (
                        <li key={`${idx}-${text}`}>{text}</li>
                      ))}
                    </ul>
                  </div>
                )}

                {/* E26-D Überschneidungsauswahl */}
                <fieldset data-altplan-ueberschneidung aria-labelledby={ueberschneidungId} style={FIELDSET_STYLE}>
                  <legend id={ueberschneidungId} style={LEGEND_STYLE}>
                    Umgang mit vorhandenen Planeinträgen
                  </legend>
                  <div role="radiogroup" aria-labelledby={ueberschneidungId}>
                    {UEBERSCHNEIDUNG_OPTIONEN.map((opt) => (
                      <label key={opt.id} style={RADIO_OPTION_STYLE}>
                        <input
                          type="radio"
                          name={ueberschneidungId}
                          value={opt.id}
                          checked={ueberschneidungModus === opt.id}
                          disabled={laeuft || !!entwurfBereinigungOffen}
                          style={RADIO_INPUT_STYLE}
                          onChange={() => {
                            setUeberschneidungModus(opt.id);
                            setZuordnungGeprueft(false);
                            setHinweiseGeprueft(false);
                            setBestaetigt(false);
                            setEntwurfVorschauVeraltet(true);
                            setEntwurfHinweiseBestaetigt(false);
                          }}
                        />
                        <span>
                          <strong>{opt.label}</strong>
                          <br />
                          <span>{opt.hinweis}</span>
                        </span>
                      </label>
                    ))}
                  </div>
                  <p style={NOTE_ABSATZ_STYLE}>
                    Keine automatische Veröffentlichung. Freigegebene oder abgeschlossene Pläne werden niemals geändert.
                  </p>
                </fieldset>

                <label
                  htmlFor={bestaetigId}
                  style={{
                    display: "flex",
                    alignItems: "center",
                    gap: "var(--v4-abstand-2, 8px)",
                    minHeight: 44,
                    cursor: pruefstatus.hatFehler || laeuft || ergebnisObj.zustand === "freigegeben" ? "not-allowed" : "pointer",
                    fontSize: 13,
                    color: pruefstatus.hatFehler ? "var(--v4-dim)" : "var(--v4-text)",
                  }}
                >
                  <input
                    id={bestaetigId}
                    type="checkbox"
                    checked={zuordnungGeprueft}
                    disabled={laeuft || pruefstatus.hatFehler || ergebnisObj.zustand === "freigegeben"}
                    onChange={(ev) => {
                      setZuordnungGeprueft(ev.target.checked);
                      setBestaetigt(false);
                    }}
                    style={{ width: 20, height: 20, flexShrink: 0 }}
                  />
                  <span>
                    Ich habe die geschwärzte Vorschau und die Zuordnung geprüft. Der Produktivplan wird
                    dadurch nicht ungeprüft überschrieben.
                  </span>
                </label>

                {pruefstatus.hatWarnungsPruefbedarf && ergebnisObj.zustand === "geprueft" && (
                  <label
                    htmlFor={hinweisBestaetigId}
                    data-altplan-hinweise-bestaetigung
                    style={{
                      display: "flex",
                      alignItems: "center",
                      gap: "var(--v4-abstand-2, 8px)",
                      minHeight: 44,
                      cursor: laeuft ? "not-allowed" : "pointer",
                      fontSize: 13,
                      color: "var(--v4-text)",
                    }}
                  >
                    <input
                      id={hinweisBestaetigId}
                      type="checkbox"
                      checked={hinweiseGeprueft}
                      disabled={laeuft}
                      onChange={(ev) => {
                        setHinweiseGeprueft(ev.target.checked);
                        setBestaetigt(false);
                      }}
                      style={{ width: 20, height: 20, flexShrink: 0 }}
                    />
                    <span>
                      Ich habe alle Warnhinweise (z. B. niedrige Erkennungssicherheit, unvollständige Vorschau
                      oder OCR-Verwechslungen) manuell geprüft und übernehme keinen ungeprüften Eintrag.
                    </span>
                  </label>
                )}

                <div style={{ display: "flex", flexWrap: "wrap", gap: "var(--v4-abstand-2, 8px)" }}>
                  {ergebnisObj.zustand === "geprueft" && (
                    <>
                      <Btn
                        kind="primary"
                        disabled={(!bestaetigt && (!zuordnungGeprueft || (pruefstatus.hatWarnungsPruefbedarf && !hinweiseGeprueft))) || pruefstatus.hatFehler || laeuft}
                        style={TOUCH_STYLE}
                        aria-label={bestaetigt
                          ? "Vorschau vorgemerkt — ändern (Auswahl wieder freigeben)"
                          : "Zuordnung bestätigen (lokal vormerken, noch nicht serverseitig gespeichert)"}
                        onClick={aufZuordnungBestaetigen}
                      >
                        <Icon n={bestaetigt ? "kreis-haken" : "haken"} size={16} />
                        <span>{bestaetigt ? "Vorschau vorgemerkt — ändern" : "Zuordnung bestätigen"}</span>
                      </Btn>
                      <Btn
                        kind="plain"
                        disabled={!kannFreigeben}
                        style={TOUCH_STYLE}
                        aria-label="Freigeben für die bestätigte Übernahme"
                        onClick={aufFreigeben}
                      >
                        <Icon n="schild" size={16} />
                        <span>Freigeben</span>
                      </Btn>
                    </>
                  )}
                  <Btn
                    kind="quiet"
                    disabled={laeuft}
                    style={TOUCH_STYLE}
                    aria-label={ergebnisObj.zustand === "freigegeben"
                      ? "Upload verwerfen: Entwurf und Originaldatei sofort löschen"
                      : "Verwerfen: Entwurf und Datei sofort löschen"}
                    onClick={aufVerwerfen}
                  >
                    <Icon n="x" size={16} />
                    <span>{ergebnisObj.zustand === "freigegeben" ? "Upload verwerfen" : "Verwerfen"}</span>
                  </Btn>
                </div>

                {ergebnisObj.zustand === "freigegeben" && (
                  <div
                    data-altplan-entwurf-import
                    role="region"
                    aria-label="Tagesplan-Entwurfsübernahme"
                    style={{ ...BEFUND_BOX_STYLE, border: "1px solid var(--v4-line)" }}
                  >
                    <div style={BEFUND_KOPF_STYLE}>
                      <Icon n="kalender" size={16} />
                      <span>In offenen Tagesplan-Entwurf übernehmen (ohne Veröffentlichung)</span>
                    </div>
                    <p style={NOTE_ABSATZ_STYLE}>
                      Die vollständige Auswertung wird serverseitig aus dem freigegebenen Upload erzeugt.
                      Es werden keine Personen automatisch angelegt, keine abgeschlossenen Monate oder Produktivpläne direkt geändert und nichts veröffentlicht.
                    </p>
                    {entwurfBereinigungOffen ? (
                      <div role="alert" data-altplan-bereinigung-offen style={{ ...BEFUND_BOX_STYLE, border: "1px solid var(--v4-warn)" }}>
                        <p style={NOTE_ABSATZ_STYLE}>
                          Der Tagesplan-Entwurf wurde gespeichert (Stand {entwurfBereinigungOffen.stand ?? "—"}, {entwurfBereinigungOffen.zellen} Zelle(n)), aber die Originaldatei konnte noch nicht gelöscht werden.
                          Bitte nur die Bereinigung nachholen — kein doppelter Import.
                        </p>
                        <Btn
                          kind="primary"
                          disabled={!lokalBereit || !ergebnisObj || ergebnisObj.zustand !== "freigegeben" || !entwurfBereinigungOffen || laeuft}
                          style={TOUCH_STYLE}
                          aria-label="Originaldatei jetzt löschen (nur Bereinigung, kein zweiter Import)"
                          onClick={aufBereinigungNachholen}
                        >
                          <Icon n="x" size={16} />
                          <span>Originaldatei jetzt löschen</span>
                        </Btn>
                      </div>
                    ) : (
                      <>
                        <div style={{ display: "flex", flexWrap: "wrap", gap: "var(--v4-abstand-2, 8px)" }}>
                          <Btn
                            kind="plain"
                            disabled={!kannUebernommen}
                            style={TOUCH_STYLE}
                            aria-label="Entwurfsvorschau laden (vollständige serverseitige Prüfung)"
                            onClick={aufEntwurfVorschauLaden}
                          >
                            <Icon n="suche" size={16} />
                            <span>Entwurfsvorschau laden</span>
                          </Btn>
                          <Btn
                            kind="primary"
                            disabled={!kannEntwurfSpeichern}
                            style={TOUCH_STYLE}
                            aria-label="Als Entwurf übernehmen (nicht veröffentlicht)"
                            onClick={aufEntwurfSpeichern}
                          >
                            <Icon n="haken" size={16} />
                            <span>Als Entwurf übernehmen</span>
                          </Btn>
                        </div>

                        {entwurfVorschau && (
                          <div style={{ display: "grid", gap: "var(--v4-abstand-2, 8px)" }}>
                            <p style={NOTE_ABSATZ_STYLE}>
                              Planrevision: <strong>{entwurfVorschau.planRevision}</strong> ·{" "}
                              Geplant: <strong>{sichereAnzahl(entwurfVorschau.zusammenfassung && entwurfVorschau.zusammenfassung.geplanteZellenAnzahl)}</strong> Zelle(n) ·{" "}
                              Ergänzen: <strong>{sichereAnzahl(entwurfVorschau.zusammenfassung && entwurfVorschau.zusammenfassung.ergaenzenAnzahl)}</strong> ·{" "}
                              Ersetzen (nur offene Entwürfe): <strong>{sichereAnzahl(entwurfVorschau.zusammenfassung && entwurfVorschau.zusammenfassung.ersetzenAnzahl)}</strong> ·{" "}
                              Geschützt: <strong>{sichereAnzahl(entwurfVorschau.zusammenfassung && entwurfVorschau.zusammenfassung.geschuetztAnzahl)}</strong> ·{" "}
                              Übersprungen: <strong>{sichereAnzahl(entwurfVorschau.zusammenfassung && entwurfVorschau.zusammenfassung.uebersprungenAnzahl)}</strong>
                            </p>
                            {entwurfVorschauVeraltet && (
                              <p role="note" style={WARN_HINWEIS_STYLE}>
                                Auswahl geändert — bitte die Entwurfsvorschau erneut laden, bevor gespeichert wird.
                              </p>
                            )}
                            {Array.isArray(entwurfVorschau.monate) && entwurfVorschau.monate.length > 0 && (
                              <ul style={BEFUND_LISTE_STYLE}>
                                {entwurfVorschau.monate.map((mo) => (
                                  <li key={mo.ym}>
                                    <strong>{mo.ym}</strong>: {mo.status === "offen"
                                      ? `offen (Version ${mo.basisVersion}, ${sichereAnzahl(mo.geplanteZellenAnzahl)} geplante Zelle(n))`
                                      : `gesperrt (${mo.sperrgrund || "unzulässig"})`}
                                  </li>
                                ))}
                              </ul>
                            )}
                            {Array.isArray(entwurfVorschau.blocker) && entwurfVorschau.blocker.length > 0 && (
                              <div role="alert" data-altplan-entwurf-blocker style={{ ...BEFUND_BOX_STYLE, border: "1px solid var(--v4-danger)" }}>
                                <strong>Übernahme derzeit blockiert:</strong>
                                <ul style={BEFUND_LISTE_STYLE}>
                                  {entwurfVorschau.blocker.map((b, idx) => (
                                    <li key={`${idx}-${b.code}`}>{b.nachricht || b.code}</li>
                                  ))}
                                </ul>
                              </div>
                            )}
                            {entwurfPersonEintraege.length > 0 && (
                              <div style={{ display: "grid", gap: "var(--v4-abstand-2, 8px)" }}>
                                <strong style={{ fontSize: 13 }}>Personenzuordnung (nur vorhandene aktive Personen)</strong>
                                {entwurfPersonEintraege.map((op) => {
                                  const aktuellerWert = Object.hasOwn(entwurfPersonen, op.schluessel)
                                    ? entwurfPersonen[op.schluessel]
                                    : (Object.hasOwn(sammelZuordnung, op.schluessel) ? sammelZuordnung[op.schluessel] : "");
                                  const kandidaten = Array.isArray(op.kandidatenIds) && op.kandidatenIds.length > 0
                                    ? aktivePersonenOptionen.filter((p) => op.kandidatenIds.includes(p.id))
                                    : aktivePersonenOptionen;
                                  return (
                                    <label key={op.schluessel} style={{ display: "grid", gap: 4, fontSize: 12.5 }}>
                                      <span>
                                        Kennung <code>{op.schluessel}</code> ({op.art}
                                        {Array.isArray(op.zeilen) && op.zeilen.length > 0 ? `, Zeile ${op.zeilen.join(", ")}` : ""})
                                      </span>
                                      <select
                                        className="inp"
                                        style={INPUT_TOUCH_STYLE}
                                        value={aktuellerWert}
                                        disabled={laeuft}
                                        aria-label={`Personenzuordnung für ${op.schluessel}`}
                                        onChange={(ev) => {
                                          const val = ev.target.value;
                                          setEntwurfPersonen((alt) => {
                                            const neu = { ...alt };
                                            if (val) neu[op.schluessel] = val;
                                            else delete neu[op.schluessel];
                                            return neu;
                                          });
                                          setEntwurfVorschauVeraltet(true);
                                          setEntwurfHinweiseBestaetigt(false);
                                        }}
                                      >
                                        <option value="">Bitte wählen …</option>
                                        <option value="ueberspringen">Bewusst überspringen</option>
                                        {kandidaten.map((p) => (
                                          <option key={p.id} value={p.id}>{p.label}</option>
                                        ))}
                                      </select>
                                    </label>
                                  );
                                })}
                              </div>
                            )}
                            {entwurfDienstEintraege.length > 0 && (
                              <div data-altplan-dienst-zuordnung style={BEFUND_BOX_STYLE}>
                                <strong>Dienstzuordnung (nur vorhandene Dienstarten)</strong>
                                {entwurfDienstEintraege.map((od) => {
                                  const aktuellerWert = Object.hasOwn(entwurfDienste, od.schluessel)
                                    ? entwurfDienste[od.schluessel]
                                    : (od.zugeordnet || "");
                                  return (
                                    <label key={od.schluessel} style={SELECT_LABEL_STYLE}>
                                      <span>
                                        Kürzel <code>{od.quellCode || od.schluessel}</code> ({od.art}, {sichereAnzahl(od.anzahl)}×)
                                        {od.quelle === "gespeichert" ? " — gespeicherte Vorlage" : ""}
                                      </span>
                                      <select
                                        className="inp"
                                        style={INPUT_TOUCH_STYLE}
                                        value={aktuellerWert}
                                        disabled={laeuft}
                                        aria-label={`Dienstzuordnung für ${od.quellCode || od.schluessel}`}
                                        onChange={(ev) => {
                                          const val = ev.target.value;
                                          setEntwurfDienste((alt) => {
                                            const neu = { ...alt };
                                            if (val) neu[od.schluessel] = val;
                                            else delete neu[od.schluessel];
                                            return neu;
                                          });
                                          setEntwurfVorschauVeraltet(true);
                                          setEntwurfHinweiseBestaetigt(false);
                                        }}
                                      >
                                        <option value="">Bitte wählen …</option>
                                        <option value="ueberspringen">Bewusst überspringen</option>
                                        <option value="-">Als dienstfrei behandeln (-)</option>
                                        {aktiveDiensteOptionen.map((d) => (
                                          <option key={d.id} value={d.id}>{d.label}</option>
                                        ))}
                                      </select>
                                    </label>
                                  );
                                })}
                              </div>
                            )}
                            {konflikteAbgeschnitten && (
                              <div data-altplan-konflikt-pauschal style={BEFUND_BOX_STYLE}>
                                <label style={SELECT_LABEL_STYLE}>
                                  <span>
                                    Mehr als 200 Konflikte ({sichereAnzahl(entwurfVorschau.konflikteGesamt)} gesamt) — pauschale Konfliktlösung wählen
                                  </span>
                                  <select
                                    className="inp"
                                    style={INPUT_TOUCH_STYLE}
                                    value={konfliktPauschal}
                                    disabled={laeuft}
                                    aria-label="Pauschale Konfliktentscheidung für alle abgeschnittenen Konflikte"
                                    onChange={(ev) => {
                                      setKonfliktPauschal(ev.target.value);
                                      setEntwurfVorschauVeraltet(true);
                                      setEntwurfHinweiseBestaetigt(false);
                                    }}
                                  >
                                    <option value="">Einzelentscheidungen / Standardmodus nutzen</option>
                                    <option value="vorhandene_behalten">Vorhandene Einträge behalten</option>
                                    <option value="alle_uebernehmen">Alle offenen Entwürfe übernehmen (geschützte bleiben unverändert)</option>
                                  </select>
                                </label>
                              </div>
                            )}
                            {Array.isArray(entwurfVorschau.konflikte) && entwurfVorschau.konflikte.length > 0 && (
                              <div style={{ display: "grid", gap: "var(--v4-abstand-2, 8px)" }}>
                                <strong style={{ fontSize: 13 }}>
                                  Konfliktentscheidungen ({sichereAnzahl(entwurfVorschau.konflikteGesamt)})
                                  {entwurfVorschau.konflikteGekuerzt ? " — Ausschnitt" : ""}
                                </strong>
                                {entwurfVorschau.konflikte.map((k) => {
                                  const erlaubte = Array.isArray(k.erlaubteEntscheidungen) ? k.erlaubteEntscheidungen : ["ergaenzen", "ueberspringen"];
                                  const val = Object.hasOwn(entwurfZellen, k.key) ? entwurfZellen[k.key] : "";
                                  return (
                                    <label key={k.key} style={{ display: "grid", gap: 4, fontSize: 12.5 }}>
                                      <span>
                                        {k.datum} · Person <code>{k.personId}</code> · {k.vorhandenerWert} / {k.neuerDienstId} ·{" "}
                                        {Object.hasOwn(KONFLIKT_GRUND_LABEL, k.grund) ? KONFLIKT_GRUND_LABEL[k.grund] : k.grund}
                                      </span>
                                      <select
                                        className="inp"
                                        style={INPUT_TOUCH_STYLE}
                                        value={val}
                                        disabled={laeuft}
                                        aria-label={`Konfliktentscheidung für ${k.key}`}
                                        onChange={(ev) => {
                                          const w = ev.target.value;
                                          setEntwurfZellen((alt) => {
                                            const neu = { ...alt };
                                            if (w) neu[k.key] = w;
                                            else delete neu[k.key];
                                            return neu;
                                          });
                                          setEntwurfVorschauVeraltet(true);
                                          setEntwurfHinweiseBestaetigt(false);
                                        }}
                                      >
                                        <option value="">Standard ({ENTWURF_MODUS_LABEL[modusFuerServer(ueberschneidungModus)] || ueberschneidungModus})</option>
                                        {erlaubte.map((e) => (
                                          <option key={e} value={e}>{ENTWURF_MODUS_LABEL[e] || e}</option>
                                        ))}
                                      </select>
                                    </label>
                                  );
                                })}
                              </div>
                            )}
                            {entwurfVorschau.hatWarnungen === true && (
                              <label
                                htmlFor={entwurfHinweisId}
                                style={{ display: "flex", alignItems: "center", gap: "var(--v4-abstand-2, 8px)", minHeight: 44, fontSize: 13 }}
                              >
                                <input
                                  id={entwurfHinweisId}
                                  type="checkbox"
                                  checked={entwurfHinweiseBestaetigt}
                                  disabled={laeuft || entwurfVorschauVeraltet}
                                  onChange={(ev) => setEntwurfHinweiseBestaetigt(ev.target.checked)}
                                  style={{ width: 20, height: 20, flexShrink: 0 }}
                                />
                                <span>
                                  Ich habe alle Hinweise und ggf. gekürzte Auswertungen vor dem Speichern im Entwurf geprüft.
                                </span>
                              </label>
                            )}
                          </div>
                        )}
                      </>
                    )}
                  </div>
                )}
              </div>
            )}
          </div>
        )}
      </Card>
    </section>
  );
}

export default AltplanUploadPanel;
