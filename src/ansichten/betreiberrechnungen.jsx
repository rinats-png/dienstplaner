/* WP-39: aus src/App.jsx herausgeloest (Text unveraendert). */
import { useState, useEffect, useCallback, useId, useRef } from "react";
import { heute, fDatum } from "../lib/datum.js";
import { stat, BETREIBER_LEER } from "../lib/fachlogik.js";
import { H1, Inp, Btn, Pill, KpiRow, Kpi, Card, CardHead, Leer, Lab, Field } from "../ui/bausteine.jsx";
import { eur0, zahl, eur } from "../lib/format.js";
import { euroFormat } from "../lib/testrechnung-html.js";
import { sitzungsKopf, zugangsdaten } from "../speicher.js";
import { C } from "../farben.js";
import { NUM } from "../ui/thema.js";
import { Scrollbereich } from "../ui/scrollbereich.jsx";
import { ZahlungsstatusKarte } from "../komponenten/zahlungsstatus-karte.jsx";
import { BankAbgleichKarte } from "../komponenten/bank-abgleich-karte.jsx";
import { BetreiberAbrechnungHub } from "../komponenten/abrechnung/betreiber-abrechnung-hub.jsx";
import { AbrechnungDashboard } from "../komponenten/abrechnung/abrechnung-dashboard.jsx";
import { KundenVertraegePanel, SPERREN_STANDARD } from "../komponenten/abrechnung/kunden-vertraege-panel.jsx";
import { QaTestausgangKarte } from "../komponenten/qa-testausgang-karte.jsx";
import { betreiberMandantenAuswahl } from "../lib/eigene-datenraeume.js";
import { auswertungAn } from "../lib/auswertung-schalter.js";
import { kanonischerRechnungsausgangZusammenfuehren } from "../../server/lib/abrechnung/rechnungen-kanonisch.mjs";

const TRACKB_NUMMER_RE = /^(?:TEST|ENTWURF|RE)-\d{4}-\d+$/;

function dateinameSicher(wert, rueckfall) {
  const sauber = String(wert || "").replace(/[^A-Za-z0-9._-]/g, "_").slice(0, 120);
  return sauber || rueckfall;
}

export function istTrackBRechnung(r) {
  if (!r || typeof r !== "object") return false;
  if (r.quelle === "bestand" || r.istBestandsrechnung === true) return false;
  if (r.quelle === "abrechnung") return true;
  if (typeof r.siegel === "string" && r.siegel.trim()) return true;
  if (typeof r.rechnungsNummer === "string" && r.rechnungsNummer.trim()) return true;
  if (typeof r.vertragId === "string" && r.vertragId.trim()) return true;
  if (Number.isSafeInteger(r.bruttoCent)) return true;
  return TRACKB_NUMMER_RE.test(String(r.nummer || "").trim());
}

function antwortZuDownloadBlob(payload) {
  if (payload && payload.kodierung === "base64" && typeof payload.inhaltBase64 === "string") {
    const bin = atob(payload.inhaltBase64);
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i += 1) bytes[i] = bin.charCodeAt(i);
    return new Blob([bytes], { type: payload.mime || "application/octet-stream" });
  }
  if (payload && payload.kodierung === "utf8" && typeof payload.inhalt === "string") {
    return new Blob([payload.inhalt], { type: payload.mime || "application/xml; charset=utf-8" });
  }
  return null;
}

export async function abrechnungDokumentHerunterladen({
  nummer,
  format,
  headers = null,
  apiBase = "/api/abrechnung",
}) {
  const sauberNummer = String(nummer || "").trim();
  const formatNorm = String(format || "").trim().toLowerCase();
  if (!sauberNummer) throw new Error("Rechnungsnummer fehlt.");
  if (formatNorm !== "pdf" && formatNorm !== "xrechnung") {
    throw new Error("Erlaubte Formate: pdf, xrechnung.");
  }
  const basisClean = typeof apiBase === "string" ? apiBase.trim().replace(/\/+$/, "") : "";
  const basisPfad = /^\/[A-Za-z0-9/_-]*$/.test(basisClean) && !basisClean.startsWith("//")
    ? basisClean
    : "/api/abrechnung";
  const urlPfad = `${basisPfad}/rechnungen?nummer=${encodeURIComponent(sauberNummer)}&format=${encodeURIComponent(formatNorm)}`;
  const res = await fetch(urlPfad, {
    method: "GET",
    headers: sitzungsKopf(headers),
    credentials: "same-origin",
  });
  const contentType = res.headers && typeof res.headers.get === "function"
    ? (res.headers.get("content-type") || "")
    : "";
  if (!res.ok) {
    const json = await res.json().catch(() => null);
    if (res.status === 404) {
      throw new Error((json && json.fehler) || "Rechnung ist nicht im Abrechnungssystem hinterlegt (Altbestand ggf. als Word-Dokument laden).");
    }
    throw new Error((json && json.fehler) || "Rechnungsdokument konnte nicht geladen werden.");
  }
  const endung = formatNorm === "xrechnung" ? "xml" : "pdf";
  let dateiname = `${sauberNummer}.${endung}`;
  let blob = null;
  if (contentType.includes("application/json")) {
    const json = await res.json().catch(() => null);
    if (!json || json.ok === false) {
      throw new Error((json && json.fehler) || "Rechnungsdokument konnte nicht geladen werden.");
    }
    const payload = json.daten && typeof json.daten === "object" ? json.daten : json;
    blob = antwortZuDownloadBlob(payload);
    if (!blob) throw new Error("Rechnungsdokument konnte nicht gelesen werden.");
    if (typeof payload.dateiname === "string" && payload.dateiname) dateiname = payload.dateiname;
  } else {
    blob = await res.blob();
  }
  if (typeof URL !== "undefined" && typeof document !== "undefined") {
    const blobUrl = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = blobUrl;
    a.download = dateinameSicher(dateiname, `rechnung.${endung}`);
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(blobUrl), 1000);
  }
  return { dateiname, format: formatNorm };
}

function siegelLabel(status) {
  if (status === "gueltig") return { ton: "ok", text: "Siegel gültig" };
  if (status === "ungueltig") return { ton: "danger", text: "Siegel ungültig" };
  if (status === "nicht_gefunden") return { ton: "warn", text: "Einzelbeleg fehlt" };
  if (status === "nicht_geprueft_limit") return { ton: "warn", text: "Limit nicht geprüft" };
  if (status === "fehler") return { ton: "danger", text: "Prüffehler" };
  if (status === "altbestand") return { ton: "neutral", text: "Altbestand (ohne GoBD-Einzelbeleg)" };
  return { ton: "neutral", text: "Siegel ungeprüft" };
}

function mandatStatusLabel(mInfo, mandatsRef) {
  const status = mInfo && typeof mInfo.mandatStatus === "string" ? mInfo.mandatStatus : (mandatsRef ? "nicht_gefunden" : null);
  if (!status) return null;
  if (status === "aktiv") return { ton: mInfo?.istEinzugsfaehig ? "ok" : "warn", text: mInfo?.istEinzugsfaehig ? "Mandat aktiv" : "Mandat abgelaufen" };
  if (status === "ausgesetzt") return { ton: "warn", text: "Mandat ausgesetzt" };
  if (status === "widerrufen") return { ton: "danger", text: "Mandat widerrufen" };
  if (status === "abgelaufen") return { ton: "neutral", text: "Mandat abgelaufen" };
  if (status === "angefragt") return { ton: "neutral", text: "Mandat angefragt" };
  if (status === "entwurf") return { ton: "neutral", text: "Mandat Entwurf" };
  if (status === "fehler") return { ton: "danger", text: "Mandat Prüffehler" };
  return { ton: "warn", text: "Referenz ohne Nachweis" };
}

function vorankuendigungStatusLabel(mInfo) {
  const status = mInfo && typeof mInfo.vorankuendigungZustellStatus === "string" ? mInfo.vorankuendigungZustellStatus : null;
  if (!status) return null;
  if (status === "zugestellt") return "zugestellt (Nachweis vorhanden)";
  if (status === "versendet") return mInfo.vorankuendigungNachweisVorhanden ? "versendet (Beleg erfasst)" : "versendet (ohne Empfangsbeleg)";
  if (status === "unklar") return "unklar — Abstimmung vor Wiederholung";
  if (status === "fehlgeschlagen") return "fehlgeschlagen";
  if (status === "storniert") return "storniert";
  return "Entwurf";
}

function abstimmungStatusLabel(aInfo) {
  const status = aInfo && typeof aInfo.status === "string" ? aInfo.status : null;
  if (!status) return null;
  if (status === "abgestimmt_bezahlt") return { ton: "ok", text: "Abgestimmt: bezahlt" };
  if (status === "ruecklastschrift_offen") return { ton: "danger", text: "Rücklastschrift offen" };
  if (status === "gegenbuchung") return { ton: "warn", text: "Gegenbuchung erfasst" };
  if (status === "storniert") return { ton: "neutral", text: "Storniert" };
  if (status === "unklar_pruefung_vor_wiederholung") return { ton: "warn", text: "Unklar: Abstimmung vor Wiederholung" };
  if (status === "ueberfaellig") return { ton: "warn", text: "Überfällig" };
  return { ton: "neutral", text: "Offen" };
}

export function RechnungsAusgabeAktionen({ rechnung, akt }) {
  const istDemo = typeof zugangsdaten === "function" && zugangsdaten()?.demo === true;
  const [laeuft, setLaeuft] = useState(null);
  const [fehler, setFehler] = useState(null);
  const nummer = String(rechnung?.rechnungsNummer || rechnung?.nummer || rechnung?.id || "").trim();
  const trackB = istTrackBRechnung(rechnung);

  const laden = async (format) => {
    if (istDemo || laeuft || !nummer) return;
    setLaeuft(format);
    setFehler(null);
    try {
      await abrechnungDokumentHerunterladen({ nummer, format });
    } catch (e) {
      setFehler(e?.message || "Dokument konnte nicht geladen werden.");
    } finally {
      setLaeuft(null);
    }
  };

  return (
    <>
      <div className="c15-abr-aktionen">
        {!trackB && typeof akt?.rechnungPDF === "function" ? (
          <Btn size="sm" disabled={Boolean(laeuft)} onClick={() => akt.rechnungPDF(rechnung)}>
            PDF
          </Btn>
        ) : (
          <Btn size="sm" disabled={istDemo || Boolean(laeuft) || !nummer} onClick={() => laden("pdf")}>
            {laeuft === "pdf" ? "Lädt…" : "PDF"}
          </Btn>
        )}
        {trackB && (
          <Btn size="sm" kind="quiet" disabled={istDemo || Boolean(laeuft) || !nummer} onClick={() => laden("xrechnung")}>
            {laeuft === "xrechnung" ? "Lädt…" : "XRechnung"}
          </Btn>
        )}
        {!trackB && typeof akt?.rechnungWord === "function" && (
          <Btn size="sm" kind="quiet" disabled={Boolean(laeuft)} onClick={() => akt.rechnungWord(rechnung)}>
            Word (Altbestand)
          </Btn>
        )}
      </div>
      {fehler && <p className="c15-abr-meldung-fehler" role="alert">{fehler}</p>}
    </>
  );
}

export function TrackBRechnungenListe({
  standardMonat = "",
  refreshKey = 0,
  demo = false,
  headers = null,
  apiBase = "/api/abrechnung",
  initialEintraege = null,
  initialSiegelPruefung = null,
}) {
  const basisId = useId();
  const istDemo = demo === true || (typeof zugangsdaten === "function" && zugangsdaten()?.demo === true);
  const hatInitial = Array.isArray(initialEintraege);
  const basisClean = typeof apiBase === "string" ? apiBase.trim().replace(/\/+$/, "") : "";
  const basisPfad = /^\/[A-Za-z0-9/_-]*$/.test(basisClean) && !basisClean.startsWith("//")
    ? basisClean
    : "/api/abrechnung";

  const [eintraege, setEintraege] = useState(hatInitial ? initialEintraege : []);
  const [siegelPruefung, setSiegelPruefung] = useState(initialSiegelPruefung || null);
  const [ladeStatus, setLadeStatus] = useState(istDemo ? "demo" : (hatInitial ? "geladen" : "bereit"));
  const [fehler, setFehler] = useState(null);
  const [meldung, setMeldung] = useState(null);
  const [downloadAktiv, setDownloadAktiv] = useState(null);

  const headersRef = useRef(headers);
  headersRef.current = headers;
  const eintraegeRef = useRef(eintraege);
  eintraegeRef.current = eintraege;

  const laden = useCallback(async ({ pruefeSiegel = false, siegelOffset = 0 } = {}) => {
    if (istDemo) return;
    setLadeStatus("laedt");
    setFehler(null);
    if (pruefeSiegel && siegelOffset === 0) setMeldung(null);
    try {
      const qs = pruefeSiegel
        ? `?pruefeSiegel=1${siegelOffset > 0 ? `&siegelOffset=${encodeURIComponent(String(siegelOffset))}` : ""}`
        : "";
      const res = await fetch(`${basisPfad}/rechnungen${qs}`, {
        method: "GET",
        headers: sitzungsKopf(headersRef.current),
        credentials: "same-origin",
      });
      const json = await res.json().catch(() => null);
      if (!res.ok || !json || json.ok === false) {
        throw new Error((json && json.fehler) || "Rechnungen konnten nicht geladen werden.");
      }
      const daten = json.daten && typeof json.daten === "object" ? json.daten : json;
      const neueListe = Array.isArray(daten.eintraege) ? daten.eintraege : [];
      const neuSp = daten.siegelPruefung && typeof daten.siegelPruefung === "object" ? daten.siegelPruefung : null;
      if (pruefeSiegel && siegelOffset > 0 && neuSp) {
        const vorMap = new Map();
        for (const alt of eintraegeRef.current) {
          const k = String(alt?.rechnungsNummer || alt?.id || "").trim();
          if (k && alt?.siegelStatus && alt.siegelStatus !== "unprueft_liste" && alt.siegelStatus !== "nicht_geprueft_limit") {
            vorMap.set(k, alt.siegelStatus);
          }
        }
        const merged = neueListe.map((r) => {
          const k = String(r?.rechnungsNummer || r?.id || "").trim();
          if (r?.siegelStatus === "unprueft_liste" && k && vorMap.has(k)) {
            return { ...r, siegelStatus: vorMap.get(k) };
          }
          return r;
        });
        let gueltig = 0;
        let ungueltig = 0;
        let fehlerAnz = 0;
        let nichtGefunden = 0;
        let nichtGeprueftLimit = 0;
        let anzahlGeprueft = 0;
        for (const r of merged) {
          if (r?.siegelStatus === "gueltig") { gueltig += 1; anzahlGeprueft += 1; }
          else if (r?.siegelStatus === "ungueltig") { ungueltig += 1; anzahlGeprueft += 1; }
          else if (r?.siegelStatus === "fehler") { fehlerAnz += 1; anzahlGeprueft += 1; }
          else if (r?.siegelStatus === "nicht_gefunden") { nichtGefunden += 1; anzahlGeprueft += 1; }
          else if (r?.siegelStatus !== "altbestand") { nichtGeprueftLimit += 1; }
        }
        const gesamt = Number.isInteger(neuSp.gesamt) ? neuSp.gesamt : merged.length;
        const geprueftBis = Number.isInteger(neuSp.geprueftBis) ? neuSp.geprueftBis : anzahlGeprueft;
        const hatWeitere = neuSp.hatWeitere === true;
        const spAgg = {
          ...neuSp,
          gesamt,
          geprueftBis,
          anzahlGeprueft,
          gueltig,
          ungueltig,
          fehler: fehlerAnz,
          nichtGefunden,
          nichtGeprueftLimit,
          vollstaendig: !hatWeitere && nichtGeprueftLimit === 0,
          warnung: ungueltig === 0 && fehlerAnz === 0 && (nichtGefunden > 0 || nichtGeprueftLimit > 0),
          ok: ungueltig === 0 && fehlerAnz === 0 && nichtGefunden === 0 && nichtGeprueftLimit === 0 && !hatWeitere,
        };
        setEintraege(merged);
        setSiegelPruefung(spAgg);
        setLadeStatus("geladen");
        setMeldung(
          `Siegelprüfung (${geprueftBis}/${gesamt}): ${gueltig} gültig, ${ungueltig} ungültig, ${fehlerAnz} Prüffehler, ${nichtGefunden} ohne Einzelbeleg, ${nichtGeprueftLimit} ungeprüft (Limit).`,
        );
        return;
      }
      setEintraege(neueListe);
      setSiegelPruefung(neuSp);
      setLadeStatus("geladen");
      if (pruefeSiegel && neuSp) {
        const sp = neuSp;
        const fortschritt = Number.isInteger(sp.gesamt) && Number.isInteger(sp.geprueftBis) && sp.gesamt > 0
          ? ` (${sp.geprueftBis}/${sp.gesamt})`
          : "";
        setMeldung(
          `Siegelprüfung abgeschlossen${fortschritt}: ${sp.gueltig || 0} gültig, ${sp.ungueltig || 0} ungültig, ${sp.fehler || 0} Prüffehler, ${sp.nichtGefunden || 0} ohne Einzelbeleg, ${sp.nichtGeprueftLimit || 0} ungeprüft (Limit).`,
        );
      }
    } catch (e) {
      setLadeStatus("fehler");
      setFehler(e?.message || "Rechnungen konnten nicht geladen werden.");
    }
  }, [basisPfad, istDemo]);

  useEffect(() => {
    if (!istDemo && !hatInitial) laden();
  }, [istDemo, hatInitial, refreshKey, laden]);

  const dokumentLaden = async (nummer, format) => {
    if (istDemo || downloadAktiv || !nummer) return;
    const key = `${nummer}:${format}`;
    setDownloadAktiv(key);
    setFehler(null);
    setMeldung(null);
    try {
      const erg = await abrechnungDokumentHerunterladen({ nummer, format, headers: headersRef.current, apiBase: basisPfad });
      setMeldung(`Dokument „${erg.dateiname}“ (${format === "xrechnung" ? "XRechnung" : "PDF"}) heruntergeladen.`);
    } catch (e) {
      setFehler(e?.message || "Dokument konnte nicht geladen werden.");
    } finally {
      setDownloadAktiv(null);
    }
  };

  const gesamtBruttoCent = eintraege.reduce(
    (summe, r) => summe + (Number.isSafeInteger(r?.bruttoCent) ? r.bruttoCent : 0),
    0,
  );
  const anzahlTest = eintraege.filter((r) => r?.istTestrechnung === true || r?.istEntwurf === true).length;

  return (
    <Card className="c15-abr-karte">
      <CardHead>{standardMonat ? `Rechnungen (${standardMonat})` : "Rechnungen"}</CardHead>
      <div className="c15-abr-bereich" aria-busy={ladeStatus === "laedt" ? "true" : undefined}>
        <div className="c15-abr-kopf">
          <h3 id={`${basisId}-titel`} className="c15-abr-titel">Abrechnungsrechnungen (PDF &amp; XRechnung)</h3>
          <div className="c15-abr-kopf-gruppe">
            {siegelPruefung && siegelPruefung.geprueft && (() => {
              const spUng = siegelPruefung.ungueltig || 0;
              const spFeh = siegelPruefung.fehler || 0;
              const spNf = siegelPruefung.nichtGefunden || 0;
              const spLim = siegelPruefung.nichtGeprueftLimit || 0;
              const spBis = Number.isInteger(siegelPruefung.geprueftBis) ? siegelPruefung.geprueftBis : null;
              const spGes = Number.isInteger(siegelPruefung.gesamt) ? siegelPruefung.gesamt : null;
              const spFortschritt = spBis !== null && spGes !== null && spGes > 0 ? ` ${spBis}/${spGes}` : "";
              const spTon = spUng > 0 || spFeh > 0 ? "danger" : (spNf > 0 || spLim > 0 ? "warn" : "ok");
              const spText = spTon === "ok"
                ? `Siegel geprüft (${siegelPruefung.gueltig || 0}${spFortschritt ? ` ·${spFortschritt}` : ""})`
                : spTon === "warn"
                  ? `Siegel unvollständig${spFortschritt} (${spNf} fehlend, ${spLim} Limit)`
                  : `Siegelprüfung auffällig${spFortschritt} (${spUng} ungültig, ${spFeh} Fehler, ${spNf} fehlend, ${spLim} Limit)`;
              return <Pill tone={spTon}>{spText}</Pill>;
            })()}
            <Btn type="button" size="sm" kind="quiet" disabled={istDemo || ladeStatus === "laedt" || Boolean(downloadAktiv)} onClick={() => laden({ pruefeSiegel: true, siegelOffset: 0 })}>
              Siegel prüfen
            </Btn>
            {siegelPruefung && siegelPruefung.geprueft && siegelPruefung.hatWeitere === true && Number.isInteger(siegelPruefung.naechsterOffset) && (
              <Btn
                type="button"
                size="sm"
                kind="quiet"
                disabled={istDemo || ladeStatus === "laedt" || Boolean(downloadAktiv)}
                onClick={() => laden({ pruefeSiegel: true, siegelOffset: siegelPruefung.naechsterOffset })}
              >
                {`Nächste ${siegelPruefung.limit || 50} prüfen`}
              </Btn>
            )}
            <Btn type="button" size="sm" kind="quiet" disabled={istDemo || ladeStatus === "laedt" || Boolean(downloadAktiv)} onClick={() => laden()}>
              Aktualisieren
            </Btn>
          </div>
        </div>

        {istDemo && (
          <p className="c15-abr-hinweis" role="status">
            Demo-Ansicht: Keine Serverabfragen für Abrechnungsrechnungen und keine Live-Dokumentdownloads.
          </p>
        )}
        {fehler && <p className="c15-abr-meldung-fehler" role="alert">{fehler}</p>}
        {meldung && <p className="c15-abr-meldung-ok" role="status" aria-live="polite">{meldung}</p>}

        <div className="c15-abr-kpis">
          <div className="c15-abr-kachel c15-abr-kachel-fakturiert">
            <span className="c15-abr-kachel-label">Erfasste Rechnungen</span>
            <span className="c15-abr-kachel-wert">{zahl(eintraege.length)}</span>
            <span className="c15-abr-kachel-sub">Abrechnungssystem</span>
          </div>
          <div className="c15-abr-kachel c15-abr-kachel-fakturiert">
            <span className="c15-abr-kachel-label">Gesamtbetrag brutto</span>
            <span className="c15-abr-kachel-wert">{euroFormat(gesamtBruttoCent / 100)}</span>
            <span className="c15-abr-kachel-sub">Summe der Liste</span>
          </div>
          <div className="c15-abr-kachel c15-abr-kachel-vertraege">
            <span className="c15-abr-kachel-label">Entwürfe &amp; Testrechnungen</span>
            <span className="c15-abr-kachel-wert">{zahl(anzahlTest)}</span>
            <span className="c15-abr-kachel-sub">Produktivlauf gesperrt</span>
          </div>
        </div>

        {ladeStatus === "laedt" && eintraege.length === 0 ? (
          <p className="c15-abr-hinweis" role="status">Rechnungen werden geladen…</p>
        ) : eintraege.length === 0 ? (
          <Leer
            titel="Keine Abrechnungsrechnungen"
            text="Im Abrechnungssystem liegen derzeit noch keine gespeicherten Rechnungen vor."
          />
        ) : (
          <div className="c15-abr-liste" role="list" aria-labelledby={`${basisId}-titel`}>
            {eintraege.map((r) => {
              const nummer = String(r?.rechnungsNummer || r?.id || "").trim();
              const istAltbestand = r?.quelle === "bestand" || r?.siegelStatus === "altbestand";
              const siegel = siegelLabel(istAltbestand ? "altbestand" : r?.siegelStatus);
              const bruttoWert = Number.isSafeInteger(r?.bruttoCent) ? euroFormat(r.bruttoCent / 100) : "—";
              const artLabel = istAltbestand ? "Bestandsrechnung" : (r?.istEntwurf === true ? "Entwurf" : (r?.istTestrechnung === true ? "Testrechnung" : "Rechnung"));
              const artTon = istAltbestand ? "neutral" : (r?.istEntwurf === true ? "warn" : (r?.istTestrechnung === true ? "neutral" : "accent"));
              const mInfo = r?.mandatStatusInfo && typeof r.mandatStatusInfo === "object" ? r.mandatStatusInfo : null;
              const mBadge = mandatStatusLabel(mInfo, r?.mandatsRef);
              const pnText = vorankuendigungStatusLabel(mInfo);
              const aInfo = r?.abstimmungInfo && typeof r.abstimmungInfo === "object" ? r.abstimmungInfo : null;
              const aBadge = abstimmungStatusLabel(aInfo);
              const refText = mInfo?.mandatReferenz || r?.mandatsRef || "";
              const verText = Number.isInteger(mInfo?.mandatVersion) ? ` · v${mInfo.mandatVersion}` : "";
              return (
                <div key={r?.id || nummer} className="c15-abr-zeile" role="listitem">
                  <div className="c15-abr-zeile-info">
                    <strong>{`${nummer || "—"} · ${r?.mandantId || "—"}`}</strong>
                    <span className="c15-abr-zeile-meta">
                      {`Ausgestellt: ${r?.ausgestelltAm ? fDatum(r.ausgestelltAm) : "—"} · Fällig: ${r?.faelligAm ? fDatum(r.faelligAm) : "—"}`}
                    </span>
                    {(refText || mBadge) && (
                      <span className="c15-abr-zeile-meta">
                        {`SEPA-Mandat: ${refText || "—"}${verText} · ${mBadge ? mBadge.text : "Referenz ohne Nachweis"}`}
                        {mInfo?.widerrufsDatum ? ` (Widerruf: ${fDatum(mInfo.widerrufsDatum)})` : ""}
                        {mInfo?.aussetzungsDatum && !mInfo?.widerrufsDatum ? ` (Ausgesetzt: ${fDatum(mInfo.aussetzungsDatum)})` : ""}
                      </span>
                    )}
                    {pnText && (
                      <span className="c15-abr-zeile-meta">
                        {`Vorankündigung: ${pnText}${mInfo?.vorankuendigungVersandDatum ? ` (${fDatum(mInfo.vorankuendigungVersandDatum)})` : ""}`}
                      </span>
                    )}
                  </div>
                  <div className="c15-abr-aktionen">
                    <Pill tone={artTon}>{artLabel}</Pill>
                    <Pill tone={siegel.ton}>{siegel.text}</Pill>
                    {mBadge && <Pill tone={mBadge.ton}>{mBadge.text}</Pill>}
                    {aBadge && <Pill tone={aBadge.ton}>{aBadge.text}</Pill>}
                    <span className="c15-abr-betrag">{bruttoWert}</span>
                    <Btn
                      type="button"
                      size="sm"
                      disabled={istDemo || istAltbestand || Boolean(downloadAktiv) || !nummer}
                      onClick={() => dokumentLaden(nummer, "pdf")}
                    >
                      {downloadAktiv === `${nummer}:pdf` ? "Lädt…" : "PDF"}
                    </Btn>
                    <Btn
                      type="button"
                      size="sm"
                      kind="quiet"
                      disabled={istDemo || istAltbestand || Boolean(downloadAktiv) || !nummer}
                      onClick={() => dokumentLaden(nummer, "xrechnung")}
                    >
                      {downloadAktiv === `${nummer}:xrechnung` ? "Lädt…" : "XRechnung"}
                    </Btn>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </Card>
  );
}

function sperrenAusServerNormalisieren(sperrenRoh) {
  const basis = { ...SPERREN_STANDARD };
  if (!sperrenRoh || typeof sperrenRoh !== "object" || Array.isArray(sperrenRoh)) {
    return basis;
  }
  for (const k of Object.keys(SPERREN_STANDARD)) {
    basis[k] = sperrenRoh[k] === true;
  }
  for (const [k, v] of Object.entries(sperrenRoh)) {
    if (/^AUTO_[A-Z0-9_]+_LIVE_FREIGEGEBEN$/.test(k)) {
      basis[k] = v === true;
    }
  }
  return basis;
}

export function BetreiberRechnungen({ db, akt, initialHubTab = "uebersicht" }) {
  const [monat, setMonat] = useState(heute().slice(0, 7));
  const [abrechnungRefreshKey, setAbrechnungRefreshKey] = useState(0);
  const [abrechnungSperren, setAbrechnungSperren] = useState(SPERREN_STANDARD);
  const [trackBEintraege, setTrackBEintraege] = useState(() => (Array.isArray(db?.trackBRechnungen) ? db.trackBRechnungen : []));
  const stichtag = heute();
  const istDemo = typeof zugangsdaten === "function" && zugangsdaten()?.demo === true;
  useEffect(() => {
    if (istDemo || typeof fetch !== "function") return undefined;
    let aktiv = true;
    (async () => {
      try {
        const res = await fetch("/api/abrechnung/uebersicht", {
          method: "GET",
          headers: sitzungsKopf(),
          credentials: "same-origin",
        });
        const json = await res.json().catch(() => null);
        if (!aktiv) return;
        if (!res || !res.ok || !json || json.ok === false || !json.sperren || typeof json.sperren !== "object" || Array.isArray(json.sperren)) {
          setAbrechnungSperren(SPERREN_STANDARD);
          return;
        }
        setAbrechnungSperren(sperrenAusServerNormalisieren(json.sperren));
      } catch {
        if (aktiv) setAbrechnungSperren(SPERREN_STANDARD);
      }
    })();
    (async () => {
      try {
        const res = await fetch("/api/abrechnung/rechnungen", {
          method: "GET",
          headers: sitzungsKopf(),
          credentials: "same-origin",
        });
        const json = await res.json().catch(() => null);
        if (!aktiv || !res || !res.ok || !json || json.ok === false) return;
        const daten = json.daten && typeof json.daten === "object" ? json.daten : json;
        if (Array.isArray(daten.eintraege)) setTrackBEintraege(daten.eintraege);
      } catch {
        /* Fail-closed auf Bestandsrechnungen bleiben */
      }
    })();
    return () => { aktiv = false; };
  }, [istDemo, abrechnungRefreshKey]);
  const mandanten = Array.isArray(db?.mandanten) ? db.mandanten : [];
  const trackBQuelle = Array.isArray(db?.trackBRechnungen) ? db.trackBRechnungen : trackBEintraege;
  const rechnungen = kanonischerRechnungsausgangZusammenfuehren({
    bestandRechnungen: Array.isArray(db?.rechnungen) ? db.rechnungen : [],
    trackBRechnungen: trackBQuelle,
    mandanten,
  });
  const offen = mandanten.filter((m) => stat(m?.status).zahlt);
  const summe = rechnungen.reduce((a, r) => a + (Number.isFinite(Number(r?.brutto)) ? Number(r.brutto) : 0), 0);
  const betreiber = db?.betreiber || BETREIBER_LEER;
  const steuersatz = Number.isFinite(Number(betreiber.steuersatz)) ? Number(betreiber.steuersatz) : 0;
  const zahlungsziel = Number.isFinite(Number(betreiber.zahlungsziel)) ? Number(betreiber.zahlungsziel) : 0;
  return (
    <div>
      <H1 sub="Die Rechnung entsteht aus dem Zugangsbestand zum Zeitpunkt der Erstellung. Ausgabe als PDF oder als Word-Dokument."
        right={<div style={{ display: "flex", gap: 10, alignItems: "center", flexWrap: "wrap" }}>
          <Inp type="month" aria-label="Rechnungsmonat" value={monat} onChange={(e) => setMonat(e.target.value)} style={{ minWidth: 185, maxWidth: "100%" }} />
          <Btn kind="primary" onClick={() => akt.rechnungslauf(monat)}>Rechnungslauf starten</Btn>
        </div>}>Rechnungen</H1>

      <KpiRow min={200}>
        <Kpi label="Erzeugte Rechnungen" value={rechnungen.length} />
        <Kpi label="Gesamtbetrag brutto" value={eur0(summe)} tone="accent" />
        <Kpi label="Abzurechnende Mandanten" value={offen.length} sub="Status aktiv oder gekündigt" />
        <Kpi label="Umsatzsteuer" value={`${steuersatz} %`} sub={`Zahlungsziel ${zahlungsziel} Tage`} />
      </KpiRow>

      <Card style={{ marginTop: 20 }}>
        <CardHead>Rechnungsausgang</CardHead>
        <div className="c15-abr-bereich" role="note">
          <p className="c15-abr-hinweis">
            <strong>Kanonische Rechnungsübersicht (S2-06):</strong>{" "}
            Bestandsrechnungen (db.rechnungen) und Track-B-Buchhaltungsbelege (/api/abrechnung/rechnungen) werden hier sowie in Zahlungsstatus, Bankabgleich und Mandantensicht dublettenfrei zusammengeführt (GoBD-Siegel &amp; XRechnung für Track-B-Belege, PDF/Word für Altbestand; alle Live-Zahlungs- und Versandschalter bleiben geschlossen).
          </p>
        </div>
        {rechnungen.length === 0
          ? <Leer titel="Noch keine Rechnungen" text="Der Rechnungslauf erzeugt für jeden abzurechnenden Mandanten eine Rechnung aus dem aktuellen Zugangsbestand." />
          : <Scrollbereich label="Rechnungsausgang, Tabelle der Rechnungen">
            <table className="raster-stapel" style={{ borderCollapse: "collapse", width: "100%", minWidth: 860 }}>
              <thead><tr>{["Nummer", "Mandant", "Zeitraum", "Zugänge", "Netto", "USt", "Brutto", "Fällig", ""].map((h, i) => (
                <th key={i} scope="col" style={{ textAlign: i > 2 ? "right" : "left", padding: "13px 18px", borderBottom: `1px solid ${C.lineSoft}` }}>
                  <Lab>{h}</Lab></th>))}</tr></thead>
              <tbody>{rechnungen.map((r, i) => (
                <tr key={r?.nummer || `${r?.mandantId || ""}-${r?.monat || ""}-${i}`} className="row">
                  <td data-label="Nummer" style={{ padding: "12px 18px", borderBottom: `1px solid ${C.lineSoft}`, fontSize: 13, ...NUM }}>{r.nummer}</td>
                  <td data-label="Mandant" style={{ padding: "12px 18px", borderBottom: `1px solid ${C.lineSoft}`, fontSize: 13.5 }}>{r.mandant}</td>
                  <td data-label="Zeitraum" style={{ padding: "12px 18px", borderBottom: `1px solid ${C.lineSoft}`, fontSize: 13, color: C.dim }}>{r.zeitraum}</td>
                  <td data-label="Zugänge" style={{ padding: "12px 18px", borderBottom: `1px solid ${C.lineSoft}`, textAlign: "right", fontSize: 13, ...NUM }}>{zahl(r.personen)}</td>
                  <td data-label="Netto" style={{ padding: "12px 18px", borderBottom: `1px solid ${C.lineSoft}`, textAlign: "right", fontSize: 13, ...NUM }}>{eur(r.netto)}</td>
                  <td data-label="USt" style={{ padding: "12px 18px", borderBottom: `1px solid ${C.lineSoft}`, textAlign: "right", fontSize: 13, color: C.dim, ...NUM }}>{eur(r.steuer)}</td>
                  <td data-label="Brutto" style={{ padding: "12px 18px", borderBottom: `1px solid ${C.lineSoft}`, textAlign: "right", fontSize: 14, fontWeight: 600, ...NUM }}>{eur(r.brutto)}</td>
                  <td data-label="Fällig" style={{ padding: "12px 18px", borderBottom: `1px solid ${C.lineSoft}`, textAlign: "right", fontSize: 12.5, color: C.dim, ...NUM }}>{fDatum(r.faellig)}</td>
                  <td data-label="Ausgabe" style={{ padding: "12px 18px", borderBottom: `1px solid ${C.lineSoft}`, textAlign: "right", whiteSpace: "nowrap" }}>
                    <RechnungsAusgabeAktionen rechnung={r} akt={akt} /></td>
                </tr>))}</tbody>
            </table></Scrollbereich>}
      </Card>

      <Card style={{ marginTop: 18 }}>
        <CardHead>Angaben auf der Rechnung</CardHead>
        <div style={{ padding: 22, display: "grid", gridTemplateColumns: "repeat(auto-fit,minmax(min(100%, 230px), 1fr))", gap: 15 }}>
          <Field label="Firma"><Inp value={betreiber.firma} onChange={(e) => akt.setzeBetreiber("firma", e.target.value)} /></Field>
          <Field label="Umsatzsteuer-Identifikationsnummer"><Inp value={betreiber.ustId} onChange={(e) => {
            const w = e.target.value;
            akt.setzeBetreiber("ustId", w);
            if (betreiber.ustId !== w && betreiber.ustIdBestaetigt) akt.setzeBetreiber("ustIdBestaetigt", false);
          }} /></Field>
          <Field label="USt-IdNr. Herkunft / Bescheid-Referenz"><Inp value={betreiber.ustIdHerkunft || ""} onChange={(e) => akt.setzeBetreiber("ustIdHerkunft", e.target.value)} /></Field>
          <Field label="Steuernummer"><Inp value={betreiber.steuernummer || ""} onChange={(e) => {
            const w = e.target.value;
            akt.setzeBetreiber("steuernummer", w);
            if ((betreiber.steuernummer || "") !== w && betreiber.steuernummerBestaetigt) akt.setzeBetreiber("steuernummerBestaetigt", false);
          }} /></Field>
          <Field label="Steuernummer Herkunft / Bescheid-Referenz"><Inp value={betreiber.steuernummerHerkunft || ""} onChange={(e) => akt.setzeBetreiber("steuernummerHerkunft", e.target.value)} /></Field>
          <Field label="Wirtschafts-IdNr."><Inp value={betreiber.wirtschaftsIdNr || ""} onChange={(e) => {
            const w = e.target.value;
            akt.setzeBetreiber("wirtschaftsIdNr", w);
            if ((betreiber.wirtschaftsIdNr || "") !== w && betreiber.wirtschaftsIdNrBestaetigt) akt.setzeBetreiber("wirtschaftsIdNrBestaetigt", false);
          }} /></Field>
          <Field label="W-IdNr. Herkunft / Bescheid-Referenz"><Inp value={betreiber.wirtschaftsIdNrHerkunft || ""} onChange={(e) => akt.setzeBetreiber("wirtschaftsIdNrHerkunft", e.target.value)} /></Field>
          <Field label="SEPA-Gläubiger-ID"><Inp value={betreiber.glaeubigerId || ""} onChange={(e) => akt.setzeBetreiber("glaeubigerId", e.target.value)} /></Field>
          <Field label="IBAN"><Inp value={betreiber.iban} onChange={(e) => akt.setzeBetreiber("iban", e.target.value)} /></Field>
          <Field label="Umsatzsteuersatz in Prozent"><Inp type="number" value={betreiber.steuersatz}
            onChange={(e) => { const v = Number(e.target.value); if (Number.isFinite(v)) akt.setzeBetreiber("steuersatz", v); }} /></Field>
          <Field label="Zahlungsziel in Tagen"><Inp type="number" value={betreiber.zahlungsziel}
            onChange={(e) => { const v = Number(e.target.value); if (Number.isFinite(v)) akt.setzeBetreiber("zahlungsziel", v); }} /></Field>
          <Field label="Anschrift"><textarea className="inp" rows={3} value={betreiber.anschrift}
            onChange={(e) => akt.setzeBetreiber("anschrift", e.target.value)} /></Field>
          <label className="c15-zahl-check"><input type="checkbox" checked={betreiber.ustIdBestaetigt === true}
            onChange={(e) => akt.setzeBetreiber("ustIdBestaetigt", e.target.checked)} />USt-IdNr. amtlich bestätigt</label>
          <label className="c15-zahl-check"><input type="checkbox" checked={betreiber.steuernummerBestaetigt === true}
            onChange={(e) => akt.setzeBetreiber("steuernummerBestaetigt", e.target.checked)} />Steuernummer amtlich bestätigt</label>
          <label className="c15-zahl-check"><input type="checkbox" checked={betreiber.wirtschaftsIdNrBestaetigt === true}
            onChange={(e) => akt.setzeBetreiber("wirtschaftsIdNrBestaetigt", e.target.checked)} />W-IdNr. amtlich bestätigt</label>
          <p className="c15-zahl-hinweis" style={{ gridColumn: "1 / -1", margin: 0 }}>
            Maßgebliche, amtlich bestätigte Steuerkennungen für Impressum und Track B werden in der 2FA-geschützten Stammdatenkarte unten gepflegt. Formatprüfung ersetzt keinen Zuteilungsnachweis; keine Dateinamen als Herkunft eintragen.
          </p>
        </div>
      </Card>

      <div style={{ marginTop: 18, display: "grid", gap: 18 }}>
        <ZahlungsstatusKarte
          modus="betreiber"
          mandanten={betreiberMandantenAuswahl(db)}
          standardSteuersatz={betreiber.steuersatz}
          standardMonat={monat}
          rechnungsausgang={rechnungen}
          betreiberFirma={betreiber.firma}
        />
        <BetreiberAbrechnungHub
          initialTab={initialHubTab}
          standardMonat={monat}
          stichtag={stichtag}
          sperren={abrechnungSperren}
          refreshKey={abrechnungRefreshKey}
          onDatenGeaendert={() => setAbrechnungRefreshKey((k) => k + 1)}
          dashboardSlot={<AbrechnungDashboard stichtag={stichtag} />}
          kundenVertraegeSlot={({ bereich, stichtag: hubStichtag, sperren: hubSperren, refreshKey: hubRefreshKey, onDatenGeaendert: hubRefresh }) => (
            <KundenVertraegePanel
              key={bereich}
              initialTab={bereich}
              stichtag={hubStichtag || stichtag}
              sperren={hubSperren ?? abrechnungSperren}
              refreshKey={hubRefreshKey}
              onDatenGeaendert={hubRefresh}
            />
          )}
          rechnungenSlot={
            <TrackBRechnungenListe
              standardMonat={monat}
              refreshKey={abrechnungRefreshKey}
            />
          }
          zahlungenSlot={
            <BankAbgleichKarte
              rechnungen={rechnungen}
              standardMonat={monat}
              mandanten={betreiberMandantenAuswahl(db)}
            />
          }
        />
        {auswertungAn("qaTestausgang") && <QaTestausgangKarte aktiv />}
      </div>
    </div>);
}
