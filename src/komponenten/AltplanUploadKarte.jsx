/* ==========================================================================
   ALTPLAN-UPLOAD-KARTE (F7B, Crystal 1.5) — FAIL-CLOSED VORBEREITUNG

   Zeigt den vom Server gemeldeten Bereitschaftsstatus (standardmäßig
   deaktiviert — Scanner/DSFA/BE-02 ausstehend), klare Sicherheits- und
   DSGVO-Hinweise sowie eine Drag-&-Drop-/Dateiauswahl-Vorbereitung, die
   ausschließlich bei `status.bereit === true` aktiv geschaltet wird.

   Design-Invarianten:
   - Ausschließlich Crystal-1.5-Tokens (`--v4-*`, `--c15-*`) und bestehende
     Bausteine (`Card`, `Btn`, `Field`, `Feldfehler`, `Icon`).
   - 0 Hex-Farbliterale, keine Pauschalanimation, keine nativen Bestätigungsdialoge.
   - Kein Import von Server-Upload- oder Quarantäne-Modulen.
   ========================================================================== */
import { useEffect, useId, useRef, useState } from "react";
import { Btn, Card, Field, Feldfehler } from "../ui/bausteine.jsx";
import { Icon } from "../gestalt/icons.jsx";
import { sitzungsToken } from "../speicher.js";

const ERLAUBTE_TYPEN = Object.freeze(["application/pdf", "image/png", "image/jpeg"]);
const MAX_BYTES = 10 * 1024 * 1024;
const UPLOAD_TIMEOUT_MS = 45_000;

function authKopf(basis) {
  let token = "";
  try { token = typeof sitzungsToken === "function" ? (sitzungsToken() || "") : ""; } catch { token = ""; }
  return token ? { ...basis, authorization: `Bearer ${token}` } : basis;
}

const TOR_TEXTE = Object.freeze({
  schalter_aus: "Server-Schalter aus",
  ki_notschalter: "Intelligence-Notschalter aktiv",
  scanner_daemon: "Schadsoftware-Scanner ausstehend",
  "E-26": "DSFA E-26 ausstehend",
  "BE-02": "BE-02 (Vision-AVV/Datenhaltung/Budget) ausstehend",
});

const FEHLERCODE_TEXTE = Object.freeze({
  UNBEKANNTE_PERSON: "Unbekannte Person(en)",
  MEHRDEUTIGE_PERSON: "Mehrdeutige Namenszuordnung(en)",
  UNBEKANNTER_DIENST: "Unbekannte(r) Dienstcode(s)",
  UNGUELTIGES_DATUM: "Ungültige Datumsangabe(n)",
  DOPPELT: "Doppelte Zellen",
  ENTWURF_UNGUELTIG: "Entwurf konnte nicht geprüft werden",
});

const WARNUNGSCODE_TEXTE = Object.freeze({
  NIEDRIGE_KONFIDENZ: "Niedrige Erkennungssicherheit",
  TAG_OHNE_BESETZUNG: "Tagesspalte(n) ohne erkannte Besetzung",
  NICHT_SICHTBARE_ZELLEN: "Nicht sichtbare Zelle(n)",
  NICHT_LESBARE_ZELLEN: "Nicht lesbare Zelle(n)",
  OCR_VERWECHSLUNG_PERSONALNUMMER: "Mögliche OCR-Verwechslung in Personalnummer",
  OCR_VERWECHSLUNG_UHRZEIT: "Mögliche OCR-Verwechslung in Uhrzeit",
  OCR_VERWECHSLUNG_KUERZEL: "Mögliche OCR-Verwechslung in Schichtkürzel",
});

const istObjekt = (v) => !!v && typeof v === "object" && !Array.isArray(v);
const sichereAnzahl = (wert) => (typeof wert === "number" && Number.isInteger(wert) && wert >= 0 ? wert : 0);
const sichereCodes = (wert) => (Array.isArray(wert) ? wert.filter((e) => typeof e === "string" && e.trim().length > 0) : []);

export function uploadBewertungsHinweis(eintrag) {
  const ausw = eintrag && istObjekt(eintrag.lokaleAuswertung) ? eintrag.lokaleAuswertung : null;
  if (!ausw) return null;
  const plaus = istObjekt(ausw.plausibilitaet) ? ausw.plausibilitaet : null;
  const schwaerzung = istObjekt(ausw.schwaerzung) ? ausw.schwaerzung : null;
  const fehlerCodes = sichereCodes(plaus && plaus.fehlerCodes);
  const warnungCodes = sichereCodes(plaus && plaus.warnungCodes);
  const unbekanntePersonen = sichereAnzahl(ausw.unbekanntePersonenAnzahl);
  const unbekannteDienste = sichereAnzahl(ausw.unbekannteDiensteAnzahl);
  const unsichereZellen = sichereAnzahl((plaus && plaus.unsichereZellen) ?? ausw.unsichereZellen);
  const gekappt = !!(
    (schwaerzung && schwaerzung.gekuerzt === true)
    || ausw.zuordnungenGekuerzt === true
    || ausw.gekuerzt === true
    || ausw.quellreferenzenGekuerzt === true
  );
  const fehlerAnzahl = Math.max(
    fehlerCodes.length,
    sichereAnzahl(plaus && plaus.fehlerAnzahl),
    sichereAnzahl(ausw.fehlerAnzahl),
  );
  const warnungenAnzahl = Math.max(
    warnungCodes.length,
    sichereAnzahl(plaus && plaus.warnungenAnzahl),
    sichereAnzahl(ausw.warnungenAnzahl),
  );
  const plausibelOk = ausw.plausibel === true && (!plaus || plaus.plausibel !== false);
  const hatFehler = !plausibelOk || fehlerAnzahl > 0 || unbekanntePersonen > 0 || unbekannteDienste > 0;
  const hatWarnung = warnungenAnzahl > 0 || unsichereZellen > 0 || gekappt;
  if (!hatFehler && !hatWarnung) return null;
  const texte = hatFehler
    ? fehlerCodes.map((c) => (Object.hasOwn(FEHLERCODE_TEXTE, c) ? FEHLERCODE_TEXTE[c] : c))
    : warnungCodes.map((c) => (Object.hasOwn(WARNUNGSCODE_TEXTE, c) ? WARNUNGSCODE_TEXTE[c] : c));
  if (hatFehler && unbekanntePersonen > 0 && !fehlerCodes.includes("UNBEKANNTE_PERSON")) texte.push(`${unbekanntePersonen} unbekannte Person(en)`);
  if (hatFehler && unbekannteDienste > 0 && !fehlerCodes.includes("UNBEKANNTER_DIENST")) texte.push(`${unbekannteDienste} unbekannte(r) Dienstcode(s)`);
  if (!hatFehler && unsichereZellen > 0) texte.push(`${unsichereZellen} unsichere Zelle(n)`);
  if (!hatFehler && gekappt) texte.push("Vorschau unvollständig (abgeschnitten)");
  return { hatFehler, texte };
}

const STANDARD_STATUS = Object.freeze({
  aktiviert: false,
  bereit: false,
  uploadBereit: false,
  ocrBereit: false,
  offeneTore: Object.freeze(["scanner_daemon", "E-26", "BE-02"]),
});

async function standardStatusLaden() {
  const res = await fetch("/api/altplan-upload/status", {
    method: "GET",
    credentials: "same-origin",
    headers: authKopf({ accept: "application/json" }),
  });
  if (!res.ok) return null;
  return res.json();
}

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
});

function fehlerFuerAntwort(daten, standardText) {
  const code = istObjekt(daten) && typeof daten.code === "string" && daten.code.trim() ? daten.code.trim() : "";
  if (code && Object.hasOwn(FEHLER_CODE_MELDUNGEN, code)) {
    return Object.assign(new Error(FEHLER_CODE_MELDUNGEN[code]), { code });
  }
  return Object.assign(new Error(standardText), code ? { code } : {});
}

export async function standardDateiHochladen(datei) {
  const signal = typeof AbortSignal !== "undefined" && typeof AbortSignal.timeout === "function"
    ? AbortSignal.timeout(UPLOAD_TIMEOUT_MS)
    : undefined;
  let res;
  try {
    res = await fetch("/api/altplan-upload", {
      method: "POST",
      credentials: "same-origin",
      headers: authKopf({
        "content-type": datei && datei.type ? datei.type : "application/octet-stream",
        accept: "application/json",
      }),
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
  let erg = null;
  try { erg = await res.json(); } catch { erg = null; }
  if (!istObjekt(erg)) {
    throw new Error("Die Serverantwort konnte nicht verarbeitet werden.");
  }
  return erg;
}

export async function standardDateiVerwerfen(id) {
  if (typeof id !== "string" || !id) {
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

function formatiereTore(status) {
  const liste = Array.isArray(status && status.offeneTore) ? status.offeneTore : [];
  if (!liste.length) return "Scanner/DSFA/BE-02 ausstehend";
  return liste.map((k) => TOR_TEXTE[k] || "Freigabe ausstehend").join(" · ");
}

function parseAblaufMs(wert) {
  if (typeof wert === "number" && Number.isFinite(wert) && wert > 0) return wert;
  if (typeof wert === "string" && wert.trim()) {
    const ms = Date.parse(wert.trim());
    if (Number.isFinite(ms) && ms > 0) return ms;
  }
  return null;
}

/**
 * Eigenständige Crystal-1.5-Karte für den fail-closed Altplan-Dokument-Upload (F7B).
 * @param {{
 *   initialStatus?: Record<string, any> | null,
 *   sitz?: Record<string, any> | null,
 *   mandantId?: string | null,
 *   rolle?: string | null,
 *   sitzungGueltig?: boolean,
 *   sitzungsAblauf?: string | number | null,
 *   statusLaden?: (() => Promise<Record<string, any> | null>) | null,
 *   dateiHochladen?: ((datei: File) => Promise<Record<string, any>>) | null,
 *   dateiVerwerfen?: ((id: string) => Promise<unknown>) | null,
 * }} props
 */
export function AltplanUploadKarte({
  initialStatus = null,
  sitz = null,
  mandantId = null,
  rolle = null,
  sitzungGueltig = true,
  sitzungsAblauf = null,
  statusLaden = null,
  dateiHochladen = null,
  dateiVerwerfen = null,
}) {
  const titelId = useId();
  const hinweisId = useId();
  const fehlerId = useId();
  const [status, setStatus] = useState(initialStatus || STANDARD_STATUS);
  const [statusFehler, setStatusFehler] = useState(false);
  const [statusLaedt, setStatusLaedt] = useState(initialStatus === null);
  const [dragAktiv, setDragAktiv] = useState(false);
  const [laeuft, setLaeuft] = useState(false);
  const [fehler, setFehler] = useState("");
  const [eintrag, setEintrag] = useState(null);
  const [sitzungAbgelaufen, setSitzungAbgelaufen] = useState(false);
  const [uploadAbgelaufen, setUploadAbgelaufen] = useState(false);

  const effektiverMandant = (sitz && sitz.mandant && sitz.mandant.id) || mandantId || "";
  const effektiveRolle = (sitz && sitz.person && sitz.person.rolle) || rolle || "";
  const effektivePerson = (sitz && sitz.person && sitz.person.id) || "";
  const sitzungAktiv = sitzungGueltig !== false && (!sitz || sitz.gueltig !== false);
  const rolleErlaubt = effektiveRolle === "leitung";
  const sitzungsAblaufMs = parseAblaufMs(sitzungsAblauf ?? (sitz && sitz.ablauf));
  const zugangAbgelaufenJetzt = sitzungsAblaufMs !== null && Date.now() >= sitzungsAblaufMs;
  const zugangsSchluessel = `${effektiverMandant}|${effektivePerson}|${effektiveRolle}|${sitzungAktiv ? "1" : "0"}|${sitzungsAblaufMs || ""}`;
  const letzterZugangRef = useRef(zugangsSchluessel);
  const zugangRef = useRef(zugangsSchluessel);
  zugangRef.current = zugangsSchluessel;
  const genRef = useRef(0);
  const statusGenRef = useRef(0);

  useEffect(() => {
    if (initialStatus !== null) {
      setStatus(initialStatus);
      setStatusLaedt(false);
      return undefined;
    }
    if (!sitzungAktiv || !rolleErlaubt || zugangAbgelaufenJetzt) {
      setStatus(STANDARD_STATUS);
      setStatusFehler(false);
      setStatusLaedt(false);
      return undefined;
    }
    let aktiv = true;
    const meinStatusGen = ++statusGenRef.current;
    const meinKey = zugangRef.current;
    const laden = typeof statusLaden === "function" ? statusLaden : standardStatusLaden;
    setStatusLaedt(true);
    Promise.resolve()
      .then(() => laden())
      .then((daten) => {
        if (!aktiv || statusGenRef.current !== meinStatusGen || zugangRef.current !== meinKey) return;
        if (daten && typeof daten === "object") {
          setStatus(daten);
          setStatusFehler(false);
        } else {
          setStatus(STANDARD_STATUS);
          setStatusFehler(true);
        }
      })
      .catch(() => {
        if (!aktiv || statusGenRef.current !== meinStatusGen || zugangRef.current !== meinKey) return;
        setStatus(STANDARD_STATUS);
        setStatusFehler(true);
      })
      .finally(() => {
        if (aktiv && statusGenRef.current === meinStatusGen && zugangRef.current === meinKey) setStatusLaedt(false);
      });
    return () => { aktiv = false; };
  }, [initialStatus, statusLaden, sitzungAktiv, rolleErlaubt, zugangAbgelaufenJetzt]);

  useEffect(() => {
    if (letzterZugangRef.current === zugangsSchluessel) return;
    letzterZugangRef.current = zugangsSchluessel;
    genRef.current += 1;
    statusGenRef.current += 1;
    setEintrag(null);
    setFehler("");
    setLaeuft(false);
    setSitzungAbgelaufen(false);
    setUploadAbgelaufen(false);
    setStatus(STANDARD_STATUS);
    if (!sitzungAktiv || !rolleErlaubt || zugangAbgelaufenJetzt) {
      setStatusLaedt(false);
      return undefined;
    }
    let aktiv = true;
    const meinStatusGen = ++statusGenRef.current;
    const meinKey = zugangRef.current;
    const laden = typeof statusLaden === "function" ? statusLaden : standardStatusLaden;
    setStatusLaedt(true);
    Promise.resolve()
      .then(() => laden())
      .then((daten) => {
        if (!aktiv || statusGenRef.current !== meinStatusGen || zugangRef.current !== meinKey) return;
        if (daten && typeof daten === "object") {
          setStatus(daten);
          setStatusFehler(false);
        } else {
          setStatus(STANDARD_STATUS);
          setStatusFehler(true);
        }
      })
      .catch(() => {
        if (!aktiv || statusGenRef.current !== meinStatusGen || zugangRef.current !== meinKey) return;
        setStatus(STANDARD_STATUS);
        setStatusFehler(true);
      })
      .finally(() => {
        if (aktiv && statusGenRef.current === meinStatusGen && zugangRef.current === meinKey) setStatusLaedt(false);
      });
    return () => { aktiv = false; };
  }, [zugangsSchluessel, sitzungAktiv, rolleErlaubt, statusLaden, zugangAbgelaufenJetzt]);

  useEffect(() => {
    if (sitzungsAblaufMs === null) return undefined;
    const rest = sitzungsAblaufMs - Date.now();
    const sitzungAblaufSetzen = () => {
      genRef.current += 1;
      statusGenRef.current += 1;
      setSitzungAbgelaufen(true);
      setEintrag(null);
      setLaeuft(false);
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

  const eintragAblaufMs = parseAblaufMs(eintrag && eintrag.ablauf);
  useEffect(() => {
    if (eintragAblaufMs === null) return undefined;
    const rest = eintragAblaufMs - Date.now();
    const entwurfAblaufSetzen = () => {
      genRef.current += 1;
      setUploadAbgelaufen(true);
      setEintrag(null);
      setLaeuft(false);
      setFehler("Upload-Zeitfenster abgelaufen — bitte bei Bedarf erneut hochladen.");
    };
    if (rest <= 0) {
      entwurfAblaufSetzen();
      return undefined;
    }
    const timer = setTimeout(entwurfAblaufSetzen, Math.min(rest, 2_147_483_647));
    return () => clearTimeout(timer);
  }, [eintragAblaufMs]);

  const zugangAbgelaufen = sitzungAbgelaufen || zugangAbgelaufenJetzt;
  const eintragAbgelaufen = eintragAblaufMs !== null && Date.now() >= eintragAblaufMs;
  const bereit = sitzungAktiv && rolleErlaubt && !zugangAbgelaufen && status && status.bereit === true;
  const sichtbarerEintrag = sitzungAktiv && rolleErlaubt && !zugangAbgelaufen && !uploadAbgelaufen && !eintragAbgelaufen ? eintrag : null;
  const gesperrt = !bereit || laeuft;

  const dateiVerarbeiten = async (datei) => {
    const hochladen = typeof dateiHochladen === "function" ? dateiHochladen : standardDateiHochladen;
    if (!bereit || !datei) return;
    setFehler("");
    setUploadAbgelaufen(false);
    if (!ERLAUBTE_TYPEN.includes(datei.type)) {
      setFehler("Erlaubt sind ausschließlich PDF-, PNG- und JPEG-Dateien.");
      return;
    }
    if (datei.size < 1 || datei.size > MAX_BYTES) {
      setFehler("Die Datei muss zwischen 1 Byte und 10 MB groß sein.");
      return;
    }
    const meinGen = ++genRef.current;
    const meinKey = zugangRef.current;
    setLaeuft(true);
    try {
      const erg = await hochladen(datei);
      if (genRef.current !== meinGen || zugangRef.current !== meinKey) return;
      setEintrag(erg && typeof erg === "object" ? erg : null);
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

  const verwerfen = async () => {
    const abbrechen = typeof dateiVerwerfen === "function" ? dateiVerwerfen : standardDateiVerwerfen;
    if (!sichtbarerEintrag || !sichtbarerEintrag.id || laeuft) return;
    const meinGen = ++genRef.current;
    const meinKey = zugangRef.current;
    setLaeuft(true);
    setFehler("");
    try {
      await abbrechen(sichtbarerEintrag.id);
      if (genRef.current !== meinGen || zugangRef.current !== meinKey) return;
      setEintrag(null);
    } catch (err) {
      if (genRef.current !== meinGen || zugangRef.current !== meinKey) return;
      setFehler(err && typeof err.message === "string" && err.message.trim()
        ? err.message.trim()
        : "Das Verwerfen ist fehlgeschlagen.");
    } finally {
      if (genRef.current === meinGen && zugangRef.current === meinKey) setLaeuft(false);
    }
  };

  const statusText = bereit
    ? "Bereit — Prüfung und Freigabe aktiv"
    : "Deaktiviert — Scanner/DSFA/BE-02 ausstehend";

  return (
    <section aria-labelledby={titelId} data-altplan-upload-karte>
      <Card
        className="kachel-karte"
        style={{
          padding: "var(--v4-abstand-5, 20px)",
          display: "grid",
          gap: "var(--v4-abstand-4, 16px)",
          color: "var(--v4-text)",
          borderRadius: "var(--v4-r-kachel, 24px)",
          minWidth: 0,
          maxWidth: "100%",
          boxSizing: "border-box",
          overflowWrap: "anywhere",
        }}
      >
        <div style={{ display: "flex", flexWrap: "wrap", alignItems: "center", justifyContent: "space-between", gap: "var(--v4-abstand-3, 12px)" }}>
          <div style={{ display: "flex", alignItems: "center", gap: "var(--v4-abstand-2, 8px)" }}>
            <Icon n={bereit ? "upload" : "schloss"} size={18} />
            <h2 id={titelId} style={{ margin: 0, fontSize: "var(--v4-schrift-gross, 16px)", fontWeight: 620 }}>
              Altplan-Dokument hochladen
            </h2>
          </div>
          <span
            role="status"
            aria-live="polite"
            style={{
              display: "inline-flex",
              alignItems: "center",
              gap: "var(--v4-abstand-1, 6px)",
              padding: "4px 10px",
              borderRadius: "var(--v4-r-pille, 999px)",
              fontSize: 12.5,
              fontWeight: 600,
              color: bereit ? "var(--v4-ok)" : "var(--v4-warn)",
              background: bereit ? "var(--v4-ok-flaeche, var(--v4-flaeche-still))" : "var(--v4-warn-flaeche, var(--v4-flaeche-still))",
              border: `1px solid ${bereit ? "var(--v4-ok)" : "var(--v4-warn)"}`,
            }}
          >
            <Icon n={bereit ? "kreis-haken" : "warnung"} size={14} />
            <span>{statusLaedt ? "Status wird geprüft …" : statusText}</span>
          </span>
        </div>

        {!bereit && (
          <div
            role="note"
            className="hinweisfeld warn"
            style={{
              padding: "var(--v4-abstand-3, 12px)",
              borderRadius: "var(--v4-r-mittel, 12px)",
              border: "1px solid var(--v4-warn)",
              background: "var(--v4-flaeche-still)",
              color: "var(--v4-text)",
              fontSize: 13,
              lineHeight: 1.5,
            }}
          >
            <strong>Upload fail-closed gesperrt:</strong>{" "}
            <span>{formatiereTore(status)}.</span>
            {statusFehler && <span> Der Serverstatus konnte nicht abgerufen werden; die Funktion bleibt gesperrt.</span>}
            {status && status.lokaleWerkzeuge && Array.isArray(status.lokaleWerkzeuge.meldungen) && status.lokaleWerkzeuge.meldungen.length > 0 && (
              <ul style={{ margin: "var(--v4-abstand-2, 8px) 0 0", paddingLeft: "var(--v4-abstand-5, 20px)" }}>
                {status.lokaleWerkzeuge.meldungen.map((m) => (
                  <li key={m}>{m}</li>
                ))}
              </ul>
            )}
          </div>
        )}

        <div
          id={hinweisId}
          style={{
            padding: "var(--v4-abstand-3, 12px)",
            borderRadius: "var(--v4-r-mittel, 12px)",
            border: "1px solid var(--v4-line)",
            background: "var(--v4-flaeche)",
            color: "var(--v4-dim)",
            fontSize: 12.5,
            lineHeight: 1.55,
          }}
        >
          <strong>Datenschutz &amp; Sicherheit (DSGVO):</strong>{" "}
          Bitte entfernen Sie vor dem Import Gesundheitsangaben, Abwesenheitsgründe und alle für die
          Schichtzuordnung entbehrlichen Spalten. Zulässig sind ausschließlich PDF, PNG oder JPEG bis
          10 MB ohne aktive PDF-Inhalte. Dateinamen werden weder übernommen noch gespeichert.
          Hochgeladene Dokumente verbleiben in Quarantäne (höchstens 7 Tage) und werden ohne
          Schadsoftware-Prüfung, DSFA E-26 sowie BE-02-Freigabe (AVV, 55-Tage-Missbrauchskontrolle /
          keine Zero-Data-Retention-Zusage, Budget) nicht extern verarbeitet.
        </div>

        <div
          role="region"
          aria-label="Bereich zum Ablegen eines Altplan-Dokuments"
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
            minWidth: 0,
            maxWidth: "100%",
            boxSizing: "border-box",
            transitionProperty: "border-color, background-color",
            transitionDuration: "var(--v4-kurz, 120ms)",
          }}
        >
          <Field
            label="Dokument auswählen (PDF, PNG oder JPEG, max. 10 MB)"
            hint={bereit
              ? "Datei hier ablegen oder über die Auswahl öffnen."
              : "Auswahl und Drag-and-Drop sind erst aktiv, wenn der Serverstatus „bereit“ meldet."}
          >
            <input
              type="file"
              className="inp"
              accept=".pdf,.png,.jpg,.jpeg,application/pdf,image/png,image/jpeg"
              disabled={gesperrt}
              aria-describedby={hinweisId}
              aria-invalid={fehler ? "true" : undefined}
              style={{ width: "100%", maxWidth: "100%", boxSizing: "border-box" }}
              onChange={aufAuswahl}
            />
          </Field>
        </div>

        {fehler && <Feldfehler id={fehlerId} text={fehler} />}

        {bereit && status && status.dsfaLokalVorbehalt === true && typeof status.dsfaHinweis === "string" && status.dsfaHinweis.trim() && (
          <div
            role="note"
            style={{
              padding: "var(--v4-abstand-2, 8px) var(--v4-abstand-3, 12px)",
              borderRadius: "var(--v4-r-klein, 8px)",
              border: "1px solid var(--v4-warn)",
              background: "var(--v4-flaeche-still)",
              color: "var(--v4-text)",
              fontSize: 12.5,
              lineHeight: 1.5,
            }}
          >
            <strong>DSFA-Vorbehalt:</strong> {status.dsfaHinweis.trim()}
          </div>
        )}

        {sichtbarerEintrag && sichtbarerEintrag.id && (() => {
          const bewertung = uploadBewertungsHinweis(sichtbarerEintrag);
          return (
            <div
              style={{
                display: "grid",
                gap: "var(--v4-abstand-2, 8px)",
                padding: "var(--v4-abstand-3, 12px)",
                borderRadius: "var(--v4-r-mittel, 12px)",
                border: `1px solid ${bewertung ? (bewertung.hatFehler ? "var(--v4-danger)" : "var(--v4-warn)") : "var(--v4-line)"}`,
                background: "var(--v4-flaeche)",
                fontSize: 13,
              }}
            >
              <div
                role="status"
                aria-live="polite"
                style={{
                  display: "flex",
                  flexWrap: "wrap",
                  alignItems: "center",
                  justifyContent: "space-between",
                  gap: "var(--v4-abstand-3, 12px)",
                }}
              >
                <span>
                  In Quarantäne abgelegt (Zustand: <strong>{sichtbarerEintrag.zustand || "neu"}</strong>).{" "}
                  Es erfolgt keine automatische Übernahme in den Dienstplan.
                </span>
                <Btn kind="quiet" size="sm" disabled={laeuft} onClick={verwerfen}>
                  Verwerfen
                </Btn>
              </div>
              {bewertung && (
                <div
                  role={bewertung.hatFehler ? "alert" : "note"}
                  data-altplan-karte-befund={bewertung.hatFehler ? "fehler" : "warnung"}
                  style={{
                    display: "flex",
                    alignItems: "flex-start",
                    gap: "var(--v4-abstand-2, 8px)",
                    padding: "var(--v4-abstand-2, 8px) var(--v4-abstand-3, 12px)",
                    borderRadius: "var(--v4-r-klein, 8px)",
                    border: `1px solid ${bewertung.hatFehler ? "var(--v4-danger)" : "var(--v4-warn)"}`,
                    background: "var(--v4-flaeche-still)",
                    color: "var(--v4-text)",
                    fontSize: 12.5,
                    lineHeight: 1.5,
                  }}
                >
                  <Icon n="warnung" size={16} />
                  <span>
                    <strong>
                      {bewertung.hatFehler
                        ? "Prüfung erforderlich — Plausibilitätsfehler oder Mehrdeutigkeiten:"
                        : "Manuelle Prüfung erforderlich — Hinweise/niedrige Erkennungssicherheit:"}
                    </strong>{" "}
                    {bewertung.texte.length > 0
                      ? bewertung.texte.join("; ")
                      : bewertung.hatFehler
                        ? "Bitte Ausgangsdatei korrigieren oder Entwurf verwerfen."
                        : "Bitte alle markierten Angaben manuell gegenprüfen."}
                  </span>
                </div>
              )}
            </div>
          );
        })()}
      </Card>
    </section>
  );
}

export default AltplanUploadKarte;
