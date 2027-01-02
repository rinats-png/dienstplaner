/* ==========================================================================
   BETREIBER-KOMPONENTE: DOKUMENTENVERARBEITUNG (§ 7, E-26)

   Zeigt alle 13 Betreiberpunkte aus GET /api/betreiber/dokumentenverarbeitung
   strikt ohne Dokumentinhalte, Dateinamen, OCR-Text oder PII.
   Globaler Notschalter sowie betriebsspezifische Sperr-/Freigabesteuerung
   erfordern eine frische 2FA-Bestätigung über POST /api/betreiber/
   dokumentenverarbeitung/notschalter (exakte Feld-Allowlist aus
   `server/funktionen/betreiber-dok.mjs`).

   Invarianten:
   - 0 Inline-Styles (keine style-Attribute)
   - 0 Hex-/RGB-Farbliterale, 0 Form-Literale
   - Nutzt ausschließlich bestehende Bausteine und `c15-bgov-*`-Klassen
   ========================================================================== */
import { useCallback, useEffect, useState } from "react";
import * as SP from "../speicher.js";
import { Btn, Card, CardHead, Leer, Pill } from "../ui/bausteine.jsx";
import { betreiberZugangPruefen } from "../lib/betreiber-zugang.js";

const FREIGABE_SCHALTER_E26 = Object.freeze([
  Object.freeze({ name: "CENTRIC_ALTPLAN_UPLOAD_LOKAL", label: "Lokaler 0-€-Verarbeitungsweg" }),
  Object.freeze({ name: "CENTRIC_DOK_FAIL_CLOSED_SCANNER", label: "Fail-Closed ohne Scanner" }),
  Object.freeze({ name: "CENTRIC_DOK_ERZWINGE_DSFA", label: "DSFA-Zwang für lokalen Weg" }),
  Object.freeze({ name: "CENTRIC_DOK_DSFA_FREIGABE", label: "DSFA-Freigabe (E-26)" }),
  Object.freeze({ name: "ALTPLAN_UPLOAD_AN", label: "Externes Upload-Tor (getrennt)" }),
]);

const SPERRGRUND_TEXTE = Object.freeze({
  schalter_aus: "Server-Schalter aus",
  global_notschalter: "Globaler Notschalter aktiv",
  betrieb_notschalter: "Durch Betreiber für Betrieb gesperrt",
  ki_notschalter: "Notschalter aktiv",
  betrieb_deaktiviert: "Vom Betrieb deaktiviert (Variante C)",
  betrieb_gesperrt: "Durch Betreiber für Betrieb gesperrt",
  scanner_daemon: "Malware-Scanner nicht aktiv",
  scanner_fehlt: "Malware-Scanner fehlt / nicht erreichbar",
  scanner_nicht_erreichbar: "Malware-Scanner nicht erreichbar",
  scanner_signatur_unbekannt: "Der geladene Stand der Virensignaturen ist unbekannt.",
  scanner_signatur_veraltet: "Virensignaturen abgelaufen (> 7 Tage)",
  signatur_abgelaufen: "Virensignaturen abgelaufen (> 7 Tage)",
  signatur_warnung: "Virensignaturen veraltet (> 4 Tage)",
  ocr_nicht_verfuegbar: "OCR-Dienst nicht verfügbar",
  dsfa_ausstehend: "DSFA-Freigabe ausstehend",
  "E-26": "DSFA E-26 ausstehend",
  "BE-02": "Externe Texterkennung nicht freigegeben (BE-02)",
});

const SCHALTER_TONE = Object.freeze({
  an: "ok",
  aus: undefined,
  warn: "warn",
  fehler: "danger",
});

const GLOBAL_STATUS_LABEL = Object.freeze({
  bereit: { label: "Bereit", tone: "ok" },
  aktiv: { label: "Aktiv", tone: "ok" },
  degradiert: { label: "Degradiert", tone: "warn" },
  inaktiv: { label: "Inaktiv (Schalter aus)", tone: undefined },
  gesperrt: { label: "Gesperrt", tone: "danger" },
  unbekannt: { label: "Unbekannt (fail-closed)", tone: "warn" },
});

const FEHLER_ZAEHLER_LABEL = Object.freeze({
  scanner_fehler: "Scanner-Fehler",
  scanner_signatur_veraltet: "Veraltete Signaturen",
  ocr_fehler: "OCR-Fehler",
  upload_fehler: "Upload-Fehler",
  speicher_fehler: "Speicher-Fehler",
  frist_ueberfaellig: "Frist überfällig",
});

const istObjekt = (v) => !!v && typeof v === "object" && !Array.isArray(v);

const sichereZahl = (wert) => {
  if (typeof wert === "number" && Number.isFinite(wert) && wert >= 0) return Math.floor(wert);
  if (typeof wert === "string" && /^\d+$/.test(wert.trim())) {
    const n = Number(wert.trim());
    return Number.isSafeInteger(n) && n >= 0 ? n : 0;
  }
  return 0;
};

const sichereZeit = (wert) => {
  if (typeof wert === "number" && Number.isFinite(wert) && wert > 0) {
    try { return new Date(wert).toISOString().replace("T", " ").slice(0, 19) + " UTC"; } catch { return "—"; }
  }
  if (typeof wert === "string" && /^\d{4}-\d{2}-\d{2}/.test(wert.trim())) {
    return wert.trim().replace("T", " ").slice(0, 19);
  }
  return "—";
};

const sichererTextCode = (wert) => {
  if (typeof wert !== "string") return "";
  const t = wert.trim();
  if (!t || t.length > 96) return "";
  return /^[A-Za-z0-9._:/-]+$/.test(t) ? t : "";
};

const formatiereSperrgrund = (eintrag) => {
  if (typeof eintrag !== "string") return "";
  const t = eintrag.trim();
  if (!t) return "";
  if (Object.hasOwn(SPERRGRUND_TEXTE, t)) return SPERRGRUND_TEXTE[t];
  const code = sichererTextCode(t);
  return code ? `Sperrgrund: ${code}` : "Gesperrt (technischer Grund)";
};

function leseSignaturInfos(daten) {
  const sig = istObjekt(daten && daten.signatur) ? daten.signatur : {};
  const alterStundenRoh = sig.signaturAlterStunden ?? sig.alterStunden ?? (daten && daten.signaturAlterStunden);
  const alterTageRoh = sig.signaturAlterTage ?? sig.alterTage ?? (daten && daten.signaturAlterTage);
  const alterStunden = typeof alterStundenRoh === "number" && Number.isFinite(alterStundenRoh) && alterStundenRoh >= 0
    ? alterStundenRoh
    : null;
  const alterTage = typeof alterTageRoh === "number" && Number.isFinite(alterTageRoh) && alterTageRoh >= 0
    ? alterTageRoh
    : (alterStunden !== null ? alterStunden / 24 : null);
  const rohStatus = typeof sig.signaturStatus === "string"
    ? sig.signaturStatus.trim()
    : (typeof sig.status === "string"
      ? sig.status.trim()
      : (typeof (daten && daten.signaturStatus) === "string" ? daten.signaturStatus.trim() : ""));
  let status = "unbekannt";
  if (rohStatus === "abgelaufen" || (alterTage !== null && alterTage > 7)) status = "abgelaufen";
  else if (rohStatus === "warnung" || (alterTage !== null && alterTage > 4)) status = "warnung";
  else if (rohStatus === "ok" || (alterTage !== null && alterTage <= 4)) status = "ok";
  const letzte = sig.letzteSignaturAktualisierung
    ?? sig.letzteAktualisierung
    ?? sig.zuletztAktualisiertAm
    ?? (daten && daten.signaturLetzteAktualisierung)
    ?? null;
  const alterText = alterTage !== null
    ? `${alterTage.toFixed(1).replace(".", ",")} Tage${alterStunden !== null ? ` (${Math.round(alterStunden)} Std.)` : ""}`
    : "unbekannt";
  return { status, alterText, letzte: sichereZeit(letzte) };
}

function leseSchalterWert(daten, name) {
  const quellen = [
    daten && istObjekt(daten.schalter) ? daten.schalter : null,
    daten && istObjekt(daten.freigabestatus) ? daten.freigabestatus : null,
    daten && istObjekt(daten.freigaben) ? daten.freigaben : null,
  ];
  for (const q of quellen) {
    if (q && Object.hasOwn(q, name)) {
      const v = q[name];
      if (typeof v === "boolean") return v;
      if (istObjekt(v) && typeof v.aktiv === "boolean") return v.aktiv;
      if (istObjekt(v) && typeof v.wert === "boolean") return v.wert;
    }
  }
  return null;
}

function leseFehlerzaehler(daten) {
  const roh = daten && istObjekt(daten.fehlerZaehler)
    ? daten.fehlerZaehler
    : (daten && istObjekt(daten.fehlerzaehler)
      ? daten.fehlerzaehler
      : (daten && istObjekt(daten.technischeFehlerzaehler) ? daten.technischeFehlerzaehler : null));
  if (!roh) return [];
  return Object.entries(roh)
    .filter(([key]) => Object.hasOwn(FEHLER_ZAEHLER_LABEL, key) || Boolean(sichererTextCode(key)))
    .map(([key, val]) => [
      Object.hasOwn(FEHLER_ZAEHLER_LABEL, key) ? FEHLER_ZAEHLER_LABEL[key] : sichererTextCode(key),
      sichereZahl(val),
    ])
    .filter(([label]) => Boolean(label));
}

function leseBetriebe(daten) {
  const roh = daten && Array.isArray(daten.betriebe)
    ? daten.betriebe
    : (daten && Array.isArray(daten.betrieblicheFreischaltungen) ? daten.betrieblicheFreischaltungen : []);
  return roh
    .filter((b) => istObjekt(b))
    .map((b, i) => {
      const kennung = sichererTextCode(b.mandantHash || b.mandantId || b.betriebId || b.raum || b.id) || `betrieb-${i + 1}`;
      const betriebAktiv = b.betriebAktiviert !== false && b.betriebAktiv !== false && b.aktiv !== false;
      const betreiberGesperrt = b.betriebNotschalter === true || b.gesperrt === true || b.betreiberGesperrt === true;
      const wirksam = b.effektivAktiv === true || b.wirksam === true;
      return {
        kennung,
        betriebAktiv,
        automatisch: b.automatisch === true,
        betreiberGesperrt,
        wirksam,
      };
    });
}

function fehlerText(e, fallback) {
  if (e && (e.zweifaktor === "neu-anmelden" || e.zweifaktor === "einrichten")) {
    return (e && e.message) || "Für diese Aktion ist ein zweiter Faktor (2FA) Pflicht. Bitte neu anmelden.";
  }
  if (e && (e.zweifaktor === "erforderlich" || e.zweifaktor === "falsch")) {
    return (e && e.message) || "Bitte einen aktuellen 6-stelligen 2FA-Code aus der Authenticator-App eingeben.";
  }
  return (e && e.message) || fallback;
}

/**
 * Betreiberkarte für alle 13 §7-Punkte der Dokumentenverarbeitung.
 * @param {{
 *   sitz: any,
 *   ladeDaten?: () => Promise<any>,
 *   sendeNotschalter?: (eingabe: any) => Promise<any>,
 *   vorgabeDaten?: any,
 * }} props
 */
export function BetreiberDokStatus({
  sitz,
  ladeDaten = SP.betreiberDokStatusLesen,
  sendeNotschalter = SP.betreiberDokNotschalterSetzen,
  vorgabeDaten = undefined,
} = {}) {
  const zugang = betreiberZugangPruefen(sitz, { streng2fa: false });
  const [daten, setDaten] = useState(vorgabeDaten === undefined ? null : vorgabeDaten);
  const [fehler, setFehler] = useState(null);
  const [erfolg, setErfolg] = useState(null);
  const [laeuft, setLaeuft] = useState(vorgabeDaten === undefined);
  const [speichert, setSpeichert] = useState(false);

  const [globalGrund, setGlobalGrund] = useState("");
  const [globalCode, setGlobalCode] = useState("");
  const [betriebId, setBetriebId] = useState("");
  const [betriebBestand, setBetriebBestand] = useState("");
  const [betriebAktion, setBetriebAktion] = useState("sperren");
  const [betriebGrund, setBetriebGrund] = useState("");
  const [betriebCode, setBetriebCode] = useState("");

  const laden = useCallback(async () => {
    if (!zugang.ok) return;
    setLaeuft(true);
    setFehler(null);
    try {
      const erg = await ladeDaten();
      setDaten(istObjekt(erg) ? erg : null);
    } catch (e) {
      setDaten(null);
      setFehler(fehlerText(e, "Status der Dokumentenverarbeitung konnte nicht geladen werden (fail-closed)."));
    } finally {
      setLaeuft(false);
    }
  }, [zugang.ok, ladeDaten]);

  useEffect(() => {
    if (!zugang.ok || vorgabeDaten !== undefined) return;
    laden();
  }, [zugang.ok, vorgabeDaten]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!zugang.ok) return null;

  const sicherDaten = istObjekt(daten) ? daten : null;
  const rohGlobalStatus = sicherDaten && typeof sicherDaten.globalerStatus === "string"
    ? sicherDaten.globalerStatus.trim()
    : (sicherDaten && typeof sicherDaten.globalStatus === "string"
      ? sicherDaten.globalStatus.trim()
      : (sicherDaten && sicherDaten.globalAktiv === true ? "aktiv" : (sicherDaten ? "gesperrt" : "unbekannt")));
  const globalNotObj = sicherDaten && istObjekt(sicherDaten.notschalter) && istObjekt(sicherDaten.notschalter.global)
    ? sicherDaten.notschalter.global
    : null;
  const globalNotschalterAktiv = Boolean(
    (globalNotObj && globalNotObj.gesperrt === true)
    || (sicherDaten && (sicherDaten.globalNotschalterAktiv === true || sicherDaten.notschalterAktiv === true)),
  );
  const sidecars = sicherDaten && istObjekt(sicherDaten.sidecars) ? sicherDaten.sidecars : null;
  const ocr = sicherDaten && istObjekt(sicherDaten.ocr) ? sicherDaten.ocr : {};
  const ocrVerfuegbar = Boolean(
    (sidecars && sidecars.ocrErreichbar === true)
    || ocr.verfuegbar === true
    || ocr.bereit === true
    || (sicherDaten && sicherDaten.ocrBereit === true),
  );
  const scanner = sicherDaten && istObjekt(sicherDaten.scanner) ? sicherDaten.scanner : {};
  const scannerVerfuegbar = Boolean(
    (sidecars && sidecars.clamavErreichbar === true)
    || scanner.verfuegbar === true
    || scanner.bereit === true
    || (sicherDaten && sicherDaten.clamavAktiv === true),
  );
  const signatur = leseSignaturInfos(sicherDaten);
  const betriebe = leseBetriebe(sicherDaten);
  const wirksamAnzahl = betriebe.filter((b) => b.wirksam).length;
  const sperrgruende = sicherDaten && Array.isArray(sicherDaten.sperrgruende)
    ? sicherDaten.sperrgruende.map(formatiereSperrgrund).filter(Boolean)
    : [];
  const quarantaene = sicherDaten && istObjekt(sicherDaten.quarantaene) ? sicherDaten.quarantaene : null;
  const offeneVorgaenge = sichereZahl(
    (quarantaene && quarantaene.offeneVorgaenge)
    ?? (sicherDaten && (sicherDaten.offeneVorgaenge ?? sicherDaten.offeneVerarbeitungsvorgaenge)),
  );
  const ueberfaelligeBereinigungen = sichereZahl(
    (quarantaene && quarantaene.ueberfaelligeBereinigungen)
    ?? (sicherDaten && sicherDaten.ueberfaelligeBereinigungen),
  );
  const fehlerzaehler = leseFehlerzaehler(sicherDaten);
  const fehlerAktualisiert = sicherDaten ? sichereZeit(sicherDaten.fehlerAktualisiertAm) : "—";
  const statusMeta = Object.hasOwn(GLOBAL_STATUS_LABEL, rohGlobalStatus)
    ? GLOBAL_STATUS_LABEL[rohGlobalStatus]
    : GLOBAL_STATUS_LABEL.unbekannt;
  const gesamtTone = globalNotschalterAktiv || signatur.status === "abgelaufen" ? "danger" : statusMeta.tone;
  const gesamtLabel = globalNotschalterAktiv ? "Globaler Notschalter aktiv" : statusMeta.label;

  const globalNotschalterSenden = async (gesperrtSetzen) => {
    setSpeichert(true);
    setFehler(null);
    setErfolg(null);
    const grundText = globalGrund.trim().slice(0, 300);
    try {
      await sendeNotschalter({
        globalGesperrt: gesperrtSetzen,
        grund: grundText || null,
        code: globalCode.trim(),
      });
      setGlobalCode("");
      setGlobalGrund("");
      setErfolg(gesperrtSetzen
        ? "Globaler Notschalter für die Dokumentenverarbeitung wurde aktiviert."
        : "Globaler Notschalter für die Dokumentenverarbeitung wurde aufgehoben.");
      if (vorgabeDaten === undefined) await laden();
    } catch (e) {
      setFehler(fehlerText(e, "Globaler Notschalter konnte nicht geändert werden."));
    } finally {
      setSpeichert(false);
    }
  };

  const betriebSteuerungSenden = async () => {
    const ziel = sichererTextCode(betriebId);
    if (!ziel) {
      setFehler("Bitte eine gültige Betriebskennung (24-Hex-Hash oder Mandanten-ID mit Bestand) angeben.");
      return;
    }
    const bestandText = betriebBestand.trim();
    if (bestandText && !sichererTextCode(bestandText)) {
      setFehler("Ungültiger Bestandsname (keine Sonderzeichen erlaubt).");
      return;
    }
    setSpeichert(true);
    setFehler(null);
    setErfolg(null);
    const sperren = betriebAktion === "sperren";
    const grundText = betriebGrund.trim().slice(0, 300);
    try {
      await sendeNotschalter({
        mandantId: ziel,
        ...(bestandText ? { bestand: bestandText } : {}),
        gesperrt: sperren,
        grund: grundText || null,
        code: betriebCode.trim(),
      });
      setBetriebCode("");
      setBetriebGrund("");
      setErfolg(sperren
        ? `Dokumentenverarbeitung für Betrieb ${ziel} wurde gesperrt.`
        : `Betreiber-Sperre für Betrieb ${ziel} wurde aufgehoben.`);
      if (vorgabeDaten === undefined) await laden();
    } catch (e) {
      setFehler(fehlerText(e, "Betriebsspezifische Steuerung konnte nicht gespeichert werden."));
    } finally {
      setSpeichert(false);
    }
  };

  return (
    <Card data-testid="betreiber-dok-status" data-betreiber-dok-status="">
      <CardHead
        right={
          <div className="c15-bgov-aktionen">
            <Pill size="sm" tone={gesamtTone}>{gesamtLabel}</Pill>
            <Pill size="sm">2FA geschützt</Pill>
            <Btn size="sm" disabled={laeuft || speichert} onClick={laden}>
              {laeuft ? "Lädt …" : "Neu laden"}
            </Btn>
          </div>
        }
      >
        Dokumentenverarbeitung (§ 7 Betreiberstatus)
      </CardHead>

      <div role="note" className="c15-bgov-hinweis">
        <strong>Keine Einsicht in Kundendokumente über die Betreiberkonsole.</strong>{" "}
        Angezeigt werden ausschließlich technische Betriebs-, Signatur-, Zähler- und Freigabemetadaten —
        keine Dateinamen, Dokumentinhalte, OCR-Texte oder personenbezogenen Daten.
      </div>

      {fehler && <div role="alert" className="c15-bgov-fehler">{fehler}</div>}
      {erfolg && <div role="status" className="c15-bgov-ok">{erfolg}</div>}

      {!sicherDaten && !fehler && laeuft ? (
        <Leer titel="Status der Dokumentenverarbeitung wird geladen." />
      ) : (
        <>
          {/* 1–5: Globaler Status, OCR, Scanner, Signaturalter, Letzte Signaturaktualisierung */}
          <div className="c15-bgov-zeile" data-dok-punkt="kernstatus">
            <Pill size="sm" tone={gesamtTone}>{`Global: ${gesamtLabel}`}</Pill>
            <Pill size="sm" tone={ocrVerfuegbar ? "ok" : "warn"}>
              {`OCR: ${ocrVerfuegbar ? "verfügbar" : "nicht verfügbar"}`}
            </Pill>
            <Pill size="sm" tone={scannerVerfuegbar ? "ok" : "danger"}>
              {`Scanner (ClamAV): ${scannerVerfuegbar ? "verfügbar" : "nicht verfügbar"}`}
            </Pill>
            <Pill size="sm" tone={signatur.status === "abgelaufen" ? "danger" : (signatur.status === "warnung" ? "warn" : (signatur.status === "ok" ? "ok" : undefined))}>
              {`Signaturalter: ${signatur.alterText}`}
              {signatur.status === "abgelaufen" ? " (Sperre > 7d)" : (signatur.status === "warnung" ? " (Warnung > 4d)" : "")}
            </Pill>
          </div>
          <div className="c15-bgov-meta c15-bgov-zeile" data-dok-punkt="signatur-aktualisierung">
            <span>Letzte erfolgreiche Signaturaktualisierung: <strong>{signatur.letzte}</strong></span>
            <span>Offene Verarbeitungsvorgänge: <strong>{offeneVorgaenge}</strong></span>
            <span>Überfällige Bereinigungen: <strong>{ueberfaelligeBereinigungen}</strong></span>
            <span>Wirksame Betriebe (Variante C): <strong>{`${wirksamAnzahl} / ${betriebe.length}`}</strong></span>
          </div>

          {signatur.status === "warnung" && (
            <div role="note" className="c15-bgov-warn">
              Signaturwarnung: Die Virensignaturen sind älter als 4 Tage. Aktualisierung prüfen, bevor nach 7 Tagen automatisch gesperrt wird.
            </div>
          )}
          {signatur.status === "abgelaufen" && (
            <div role="alert" className="c15-bgov-fehler">
              Signatursperre: Die Virensignaturen sind älter als 7 Tage. Uploads werden fail-closed abgewiesen (HTTP 503).
            </div>
          )}

          {/* 6: Getrennter Freigabestatus (5 Schalter) */}
          <div className="c15-bgov-abschnitt-kopf">Aktueller Freigabestatus (getrennt ausgewiesen)</div>
          <div className="c15-bgov-schalter-liste" data-dok-punkt="freigabestatus">
            {FREIGABE_SCHALTER_E26.map((s) => {
              const wert = leseSchalterWert(sicherDaten, s.name);
              const tone = wert === true ? SCHALTER_TONE.an : (wert === false ? SCHALTER_TONE.aus : SCHALTER_TONE.warn);
              const label = wert === true ? "aktiv" : (wert === false ? "aus" : "nicht gemeldet");
              return (
                <div key={s.name} className="c15-bgov-zeile" data-dok-schalter={s.name}>
                  <span className="c15-bgov-code">{s.name}</span>
                  <span>{s.label}</span>
                  <Pill size="sm" tone={tone}>{label}</Pill>
                </div>
              );
            })}
          </div>

          {/* 7: Wirksame betriebliche Freischaltungen (Variante C) */}
          <div className="c15-bgov-abschnitt-kopf">Wirksame betriebliche Freischaltungen (Variante C)</div>
          {betriebe.length === 0 ? (
            <div className="c15-bgov-hinweis">Keine betriebsspezifischen Einträge gemeldet (Vorgabe: automatisch aktiv).</div>
          ) : (
            <div className="c15-bgov-schalter-liste" data-dok-punkt="betriebe">
              {betriebe.map((b) => (
                <div key={b.kennung} className="c15-bgov-zeile">
                  <span className="c15-bgov-code">{b.kennung}</span>
                  <Pill size="sm" tone={b.betriebAktiv ? "ok" : undefined}>
                    {b.betriebAktiv ? (b.automatisch ? "Betrieb: aktiv (Standard)" : "Betrieb: aktiv") : "Betrieb: deaktiviert"}
                  </Pill>
                  <Pill size="sm" tone={b.betreiberGesperrt ? "danger" : "ok"}>
                    {b.betreiberGesperrt ? "Betreiber: gesperrt" : "Betreiber: frei"}
                  </Pill>
                  <Pill size="sm" tone={b.wirksam ? "ok" : "warn"}>
                    {b.wirksam ? "wirksam" : "nicht wirksam"}
                  </Pill>
                </div>
              ))}
            </div>
          )}

          {/* 8: Tatsächliche Sperrgründe */}
          <div className="c15-bgov-abschnitt-kopf">Tatsächliche Sperrgründe</div>
          {sperrgruende.length === 0 ? (
            <div className="c15-bgov-hinweis">Keine aktiven Sperrgründe gemeldet.</div>
          ) : (
            <div className="c15-bgov-schalter" data-dok-punkt="sperrgruende">
              <ul className="c15-bgov-liste">
                {sperrgruende.map((g, i) => <li key={`${i}-${g}`}>{g}</li>)}
              </ul>
            </div>
          )}

          {/* 11: Technische Fehlerzähler (OHNE Inhalte/Dateinamen/OCR-Text) */}
          <div className="c15-bgov-abschnitt-kopf">Technische Fehlerzähler (ohne Inhalte/Dateinamen/OCR-Text)</div>
          {fehlerzaehler.length === 0 ? (
            <div className="c15-bgov-hinweis">Keine technischen Fehler gezählt.</div>
          ) : (
            <div className="c15-bgov-zeile" data-dok-punkt="fehlerzaehler">
              {fehlerzaehler.map(([label, anzahl]) => (
                <Pill key={label} size="sm" tone={anzahl > 0 ? "warn" : undefined}>
                  {`${label}: ${anzahl}`}
                </Pill>
              ))}
              {fehlerAktualisiert !== "—" && (
                <span className="c15-bgov-code">{`Stand: ${fehlerAktualisiert}`}</span>
              )}
            </div>
          )}

          {/* 12: Globaler Notschalter (frische 2FA) */}
          <div className="c15-bgov-abschnitt-kopf">Globaler Notschalter (frische 2FA Pflicht)</div>
          <div className="c15-bgov-schalter" data-dok-punkt="global-notschalter">
            <div className="c15-bgov-form">
              <div className="c15-bgov-form-reihe">
                <label className="c15-bgov-feld">
                  <span>Begründung (max. 300 Zeichen)</span>
                  <input
                    className="inp"
                    value={globalGrund}
                    maxLength={300}
                    onChange={(ev) => setGlobalGrund(ev.target.value)}
                    placeholder="Grund für globalen Notschalter"
                  />
                </label>
                <label className="c15-bgov-feld">
                  <span>Frischer 2FA-Code</span>
                  <input
                    className="inp"
                    inputMode="numeric"
                    autoComplete="one-time-code"
                    value={globalCode}
                    maxLength={24}
                    onChange={(ev) => setGlobalCode(ev.target.value)}
                    placeholder="Code aus Authenticator-App"
                  />
                </label>
              </div>
              <div className="c15-bgov-aktionen">
                <Btn size="sm" disabled={speichert} onClick={() => globalNotschalterSenden(true)}>
                  Global sperren (Notschalter an)
                </Btn>
                <Btn size="sm" disabled={speichert} onClick={() => globalNotschalterSenden(false)}>
                  Globale Sperre aufheben
                </Btn>
              </div>
            </div>
          </div>

          {/* 13: Betriebsspezifische Sperr-/Freigabesteuerung (frische 2FA) */}
          <div className="c15-bgov-abschnitt-kopf">Betriebsspezifische Sperr-/Freigabesteuerung (frische 2FA Pflicht)</div>
          <div className="c15-bgov-schalter" data-dok-punkt="betrieb-steuerung">
            <div className="c15-bgov-form">
              <div className="c15-bgov-form-reihe">
                <label className="c15-bgov-feld">
                  <span>Mandanten-Hash (24-Hex) oder Mandanten-ID</span>
                  <input
                    className="inp"
                    value={betriebId}
                    maxLength={96}
                    onChange={(ev) => setBetriebId(ev.target.value)}
                    placeholder="24-Hex-Hash oder Mandanten-ID"
                  />
                </label>
                <label className="c15-bgov-feld">
                  <span>Bestand (nur bei Klartext-Mandanten-ID)</span>
                  <input
                    className="inp"
                    value={betriebBestand}
                    maxLength={96}
                    onChange={(ev) => setBetriebBestand(ev.target.value)}
                    placeholder="optional"
                  />
                </label>
                <label className="c15-bgov-feld">
                  <span>Maßnahme</span>
                  <select className="sel" value={betriebAktion} onChange={(ev) => setBetriebAktion(ev.target.value)}>
                    <option value="sperren">Für Betrieb sperren</option>
                    <option value="freigeben">Betreiber-Sperre aufheben</option>
                  </select>
                </label>
                <label className="c15-bgov-feld">
                  <span>Begründung (max. 300 Zeichen)</span>
                  <input
                    className="inp"
                    value={betriebGrund}
                    maxLength={300}
                    onChange={(ev) => setBetriebGrund(ev.target.value)}
                    placeholder="Grund für Sperrung/Freigabe"
                  />
                </label>
                <label className="c15-bgov-feld">
                  <span>Frischer 2FA-Code</span>
                  <input
                    className="inp"
                    inputMode="numeric"
                    autoComplete="one-time-code"
                    value={betriebCode}
                    maxLength={24}
                    onChange={(ev) => setBetriebCode(ev.target.value)}
                    placeholder="Code aus Authenticator-App"
                  />
                </label>
              </div>
              <div className="c15-bgov-aktionen">
                <Btn size="sm" disabled={speichert} onClick={betriebSteuerungSenden}>
                  {betriebAktion === "sperren" ? "Betrieb sperren" : "Betreiber-Sperre aufheben"}
                </Btn>
              </div>
            </div>
          </div>
        </>
      )}
    </Card>
  );
}

export default BetreiberDokStatus;
