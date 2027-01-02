/* ==========================================================================
   BETREIBER: DATENSCHUTZ UND KI-LÖSCHKONTROLLE (Crystal 1.5)

   Anzeige und Bedienung der KI-Löschkontrolle (Regelfrist max. 7 Tage,
   dokumentierte 55-Tage-Missbrauchsüberwachung bei Google Gemini gem. KI § 1.3)
   ohne Klarnamen oder Prompts. Strenge Rollen- und 2FA-Schranke (fail closed).
   Keine Hex-Farben, keine Inline-Stile, keine Inline-Radien.
   ========================================================================== */

import { useState, useEffect, useCallback } from "react";
import * as SP from "../speicher.js";
import { betreiberZugangPruefen } from "../lib/betreiber-zugang.js";
import { CODEFELD } from "../lib/eingabefelder.js";
import { H1, Btn, Card, CardHead, Leer, Pill, Field, Inp, Feldfehler } from "../ui/bausteine.jsx";
import { KiGeminiStatusKarte } from "../komponenten/ki-gemini-status-karte.jsx";
import "../crystal15/betreiber-ki-loeschkontrolle.css";

export const KI_LOESCHKONTROLLE_TITEL = "DATENSCHUTZ UND KI-LÖSCHKONTROLLE";
export const KI_LOESCHKONTROLLE_HINWEIS = "Gesendete Löschanfrage gilt NICHT als Löschbestätigung.";
export const KI_LOESCHKONTROLLE_AUSNAHME_HINWEIS =
  "KI § 1.3 (Betreiberentscheidung): Google Gemini Paid Tier bis 55 Tage nur für dokumentierte Missbrauchsüberwachung/Policy-Enforcement (kein freiwilliges Modelltraining, kein ZDR, keine EU-Datenresidenz bei Gemini Developer API). Optionale API-Logs bleiben AUS; sonstige Lösch- und Logfristen bleiben bei max. 7 Tagen.";

export const KI_LK_FILTER_OPTIONEN = Object.freeze([
  { id: "alle", label: "Alle" },
  { id: "offen", label: "Offen" },
  { id: "angefragt", label: "Angefragt" },
  { id: "tag6", label: "Tag-6-Erinnerung / Vorwarnung" },
  { id: "tag7_ueberfaellig", label: "Tag 7 überfällig / Fristablauf" },
  { id: "bestaetigt", label: "Bestätigt" },
]);

const AMPEL_TEXT = Object.freeze({
  gruen: { label: "Freigegeben", tone: "ok" },
  gelb: { label: "Beobachten / Offen", tone: "warn" },
  rot: { label: "Auto-Pause aktiv", tone: "danger" },
});

const STATUS_TEXT = Object.freeze({
  offen: "offen",
  angefragt: "angefragt",
  bestaetigt: "bestätigt",
  fehlgeschlagen: "fehlgeschlagen",
  zdr_vertraglich: "Vertragl. ZDR (nur mit Nachweis)",
});

const SPERR_GRUND_TEXT = Object.freeze({
  keine: "keine",
  tag7_ueberfaellig: "Löschfrist überfällig (Regelfrist 7 T. bzw. 55-T.-Missbrauchsausnahme)",
  lesefehler: "Lesefehler (fail-closed)",
  wiederfreigabe: "Wiederfreigabe",
});

const NACHWEIS_TEXT = Object.freeze({
  ausstehend: "ausstehend",
  erforderlich: "erforderlich",
  geprueft_ok: "geprüft OK",
  abgelehnt: "abgelehnt",
});

const ESKALATION_TEXT = Object.freeze({
  keine: "keine",
  warnung_tag6: "Warnung Tag 6",
  ueberfaellig_tag7: "überfällig Tag 7",
  pausiert: "pausiert",
  dsb_eskaliert: "DSB eskaliert",
});

function formatDatumZeit(ms) {
  if (typeof ms !== "number" || !Number.isFinite(ms)) return "—";
  try {
    return new Date(ms).toISOString().slice(0, 16).replace("T", " ") + " UTC";
  } catch {
    return "—";
  }
}

/** Lädt das Prüfprotokoll über den Server-Export und stößt im Browser den Dateidownload an. */
export async function kiLoeschkontrolleHerunterladen(eingabe = {}) {
  const ergebnis = await SP.kiLoeschkontrolleExport(eingabe);
  if (typeof document !== "undefined" && typeof URL !== "undefined" && typeof URL.createObjectURL === "function") {
    const url = URL.createObjectURL(ergebnis.blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = ergebnis.dateiname;
    const body = document.body;
    if (body && typeof body.appendChild === "function") body.appendChild(a);
    try {
      a.click();
    } finally {
      if (a.parentNode && typeof a.parentNode.removeChild === "function") a.parentNode.removeChild(a);
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    }
  }
  return ergebnis;
}

function vorgangTon(v) {
  if (v.tag7Ueberfaellig || v.loeschStatus === "fehlgeschlagen" || v.eskalationStatus === "dsb_eskaliert") return "danger";
  if (v.tag6Warnung || v.loeschStatus === "angefragt" || v.loeschStatus === "offen") return "warn";
  return "ok";
}

function effektiverAblaufWert(v) {
  if (v && typeof v.effektiverAblaufAm === "number" && Number.isFinite(v.effektiverAblaufAm)) {
    return v.effektiverAblaufAm;
  }
  return v && typeof v.fristAblaufAm === "number" && Number.isFinite(v.fristAblaufAm) ? v.fristAblaufAm : 0;
}

function eskalationLabel(v) {
  if (v && v.missbrauchsAusnahmeAktiv && typeof v.missbrauchsUeberwachungTage === "number") {
    if (v.eskalationStatus === "warnung_tag6") {
      return `Vorwarnung (Tag ${v.missbrauchsUeberwachungTage - 1} / Frist − 1 T.)`;
    }
    if (v.eskalationStatus === "ueberfaellig_tag7") {
      return `überfällig (${v.missbrauchsUeberwachungTage} T. Missbrauchsüberwachung)`;
    }
  }
  return ESKALATION_TEXT[v && v.eskalationStatus] || (v && v.eskalationStatus);
}

function vorgaengeSortiert(liste) {
  if (!Array.isArray(liste)) return [];
  return [...liste]
    .filter((v) => v && typeof v === "object")
    .sort((a, b) => (effektiverAblaufWert(a) - effektiverAblaufWert(b)) || String(a.id || "").localeCompare(String(b.id || "")));
}

function fehlerText(e, fallback) {
  if (e && e.zweifaktor === "neu-anmelden") {
    return "Für diesen Betreiber-Bereich ist ein zweiter Faktor (2FA) Pflicht. Bitte neu anmelden.";
  }
  if (e && e.zweifaktor === "einrichten") {
    return (e && e.message) || "Bitte zuerst einen zweiten Faktor (2FA) einrichten.";
  }
  if (e && (e.zweifaktor === "erforderlich" || e.zweifaktor === "falsch")) {
    return (e && e.message) || "Bitte einen aktuellen 6-stelligen Code aus der Authenticator-App eingeben.";
  }
  return (e && e.message) || fallback;
}

/** Reine Darstellung (ohne Browser/Hooks direkt per SSR prüfbar). */
export function BetreiberKiLoeschkontrolleAnsicht({
  daten = null,
  filter = "alle",
  fehler = null,
  statusText = null,
  laeuft = false,
  zweifaktorCode = "",
  zweifaktorFehler = null,
  dialogSperre = null,
  nachweisRefEingabe = "",
  bestaetigt = false,
  pruefVorgangId = null,
  pruefRefEingabe = "",
  onNeuLaden = () => {},
  onFilter = () => {},
  onZweifaktorCodeAendern = () => {},
  onAnfrageDokumentieren = () => {},
  onPruefDialogOeffnen = () => {},
  onPruefDialogAbbrechen = () => {},
  onPruefRefAendern = () => {},
  onNachweisPruefen = () => {},
  onWiederfreigabeOeffnen = () => {},
  onWiederfreigabeAbbrechen = () => {},
  onNachweisRefAendern = () => {},
  onBestaetigtAendern = () => {},
  onWiederfreigabeBestaetigen = () => {},
  onExport = () => {},
}) {
  const ampelKey = daten && AMPEL_TEXT[daten.ampel] ? daten.ampel : "rot";
  const ampel = AMPEL_TEXT[ampelKey];
  const z = (daten && daten.zusammenfassung) || {
    gesamt: 0,
    offen: 0,
    angefragt: 0,
    fehlgeschlagen: 0,
    tag6: 0,
    tag7Ueberfaellig: 0,
    bestaetigt: 0,
    pausierteScopes: 0,
    lesefehler: false,
  };
  const sperren = daten && Array.isArray(daten.sperren) ? daten.sperren.filter((s) => s && typeof s === "object") : [];
  const vorgaenge = vorgaengeSortiert(daten && daten.vorgaenge);
  const hinweis = (daten && daten.hinweis) || KI_LOESCHKONTROLLE_HINWEIS;
  const ausnahmeHinweis = (daten && daten.ausnahmeHinweis) || KI_LOESCHKONTROLLE_AUSNAHME_HINWEIS;

  return (
    <div className="c15-kilk-seite" aria-busy={laeuft ? "true" : undefined} data-testid="ki-loeschkontrolle">
      <H1
        rubrik="Betreiber"
        sub="Überwachung der KI-Löschfristen (Regelfrist & optionale Logs max. 7 Tage; dokumentierte Google-Missbrauchsüberwachung bis 55 Tage gem. KI § 1.3), Vorwarnung, Auto-Pause nach Fristablauf und kontrollierte Wiederfreigabe."
        right={
          <div className="c15-kilk-aktionen">
            <Pill size="sm" tone={ampel.tone}>{ampel.label}</Pill>
            <Pill size="sm">2FA geschützt</Pill>
            <Btn size="sm" disabled={laeuft} onClick={() => onExport("json")}>Export JSON</Btn>
            <Btn size="sm" disabled={laeuft} onClick={() => onExport("csv")}>Export CSV</Btn>
            <Btn size="sm" disabled={laeuft} onClick={onNeuLaden}>{laeuft ? "Lädt …" : "Neu laden"}</Btn>
          </div>
        }
      >
        {KI_LOESCHKONTROLLE_TITEL}
      </H1>

      <Card>
        <div role="note" className="c15-kilk-hinweis">
          <div><strong>{hinweis}</strong></div>
          <div>{ausnahmeHinweis}</div>
        </div>
        <div className="c15-kilk-kpi-zeile">
          <div className="c15-kilk-kpi">
            <span className="c15-kilk-kpi-label">Offen</span>
            <span className="c15-kilk-kpi-wert">{z.offen}</span>
          </div>
          <div className="c15-kilk-kpi">
            <span className="c15-kilk-kpi-label">Angefragt</span>
            <span className="c15-kilk-kpi-wert">{z.angefragt}</span>
          </div>
          <div className="c15-kilk-kpi">
            <span className="c15-kilk-kpi-label">Tag-6-Warnung (Frist − 1 T.)</span>
            <span className="c15-kilk-kpi-wert">{z.tag6}</span>
          </div>
          <div className="c15-kilk-kpi">
            <span className="c15-kilk-kpi-label">Frist überfällig (Tag 7 / 55 T.)</span>
            <span className="c15-kilk-kpi-wert">{z.tag7Ueberfaellig}</span>
          </div>
          <div className="c15-kilk-kpi">
            <span className="c15-kilk-kpi-label">Bestätigt</span>
            <span className="c15-kilk-kpi-wert">{z.bestaetigt}</span>
          </div>
          <div className="c15-kilk-kpi">
            <span className="c15-kilk-kpi-label">Pausierte Bereiche</span>
            <span className="c15-kilk-kpi-wert">{z.pausierteScopes}</span>
          </div>
        </div>
      </Card>

      {fehler && <div role="alert" className="c15-kilk-fehler">{fehler}</div>}
      {statusText && <div role="status" aria-live="polite" className="c15-kilk-status">{statusText}</div>}

      <Card>
        <CardHead>Bestätigungscode für Schreibaktionen (2FA)</CardHead>
        <div className="c15-kilk-dialog">
          <Field
            label="Frischer Code aus der Authenticator-App"
            hint="Erforderlich für Löschanfrage, Nachweisprüfung und Wiederfreigabe. Der Code wird nach dem Absenden sofort verworfen."
            fehler={zweifaktorFehler}
          >
            <Inp
              {...CODEFELD}
              aria-label="Zweiter Faktor für KI-Löschkontrolle"
              value={zweifaktorCode}
              maxLength={16}
              placeholder="6-stelliger Code"
              onChange={(e) => onZweifaktorCodeAendern(e.target.value)}
            />
          </Field>
        </div>
      </Card>

      {sperren.filter((s) => s && s.klarnamenPausiert).length > 0 && (
        <Card>
          <CardHead right={<Pill size="sm" tone="danger">Pause aktiv</Pill>}>
            Pausierte Klarnamen-Bereiche
          </CardHead>
          {sperren.filter((s) => s && s.klarnamenPausiert).map((s, i) => {
            const offeneImScope = typeof s.offeneUeberfaellig === "number"
              ? s.offeneUeberfaellig
              : vorgaenge.filter((v) => v && v.scopeHash === s.scopeHash && v.tag7Ueberfaellig).length;
            const dialogOffen = dialogSperre && dialogSperre.scopeHash === s.scopeHash;
            return (
              <div key={s.scopeHash || `scope-${s.nr ?? i}`} className="c15-kilk-zeile">
                <div className="c15-kilk-titel">Bereich {String(s.scopeHash || "").slice(0, 16)}… (Rev. {s.nr})</div>
                <div className="c15-kilk-meta">
                  <span>Grund: {SPERR_GRUND_TEXT[s.grund] || s.grund}</span>
                  <span>Offen überfällig: {offeneImScope}</span>
                  <span>Stand: {formatDatumZeit(s.aktualisiertAm)}</span>
                </div>
                {!dialogOffen && (
                  <div className="c15-kilk-aktionen">
                    <Btn
                      size="sm"
                      disabled={laeuft || offeneImScope > 0}
                      onClick={() => onWiederfreigabeOeffnen(s)}
                    >
                      Wiederfreigabe prüfen
                    </Btn>
                  </div>
                )}
                {dialogOffen && (
                  <div className="c15-kilk-dialog" role="dialog" aria-label="Zwei-Schritt-Wiederfreigabe">
                    <div className="c15-kilk-titel">Zwei-Schritt-Wiederfreigabe bestätigen</div>
                    <p>{KI_LOESCHKONTROLLE_HINWEIS}</p>
                    <Field label="Geprüfte Nachweis-Referenz" hint="Technische Referenz ohne Klarnamen oder Prompts (mindestens 4 Zeichen).">
                      <Inp
                        value={nachweisRefEingabe}
                        onChange={(e) => onNachweisRefAendern(e.target.value)}
                        placeholder="z. B. loesch-2026-12-001"
                      />
                    </Field>
                    <label className="c15-kilk-check">
                      <input
                        type="checkbox"
                        checked={bestaetigt}
                        onChange={(e) => onBestaetigtAendern(e.target.checked)}
                      />
                      <span>
                        Ich bestätige nach Prüfung: In diesem Bereich sind 0 offene überfällige Löschvorgänge (Regelfrist 7 Tage bzw. dokumentierte 55-Tage-Missbrauchsausnahme) vorhanden und der Löschnachweis liegt geprüft vor.
                      </span>
                    </label>
                    <div className="c15-kilk-aktionen">
                      <Btn
                        kind="primary"
                        size="sm"
                        disabled={laeuft || !bestaetigt || nachweisRefEingabe.trim().length < 4 || offeneImScope > 0}
                        onClick={() => onWiederfreigabeBestaetigen(s)}
                      >
                        Wiederfreigabe verbindlich erteilen
                      </Btn>
                      <Btn size="sm" disabled={laeuft} onClick={onWiederfreigabeAbbrechen}>
                        Abbrechen
                      </Btn>
                    </div>
                  </div>
                )}
              </div>
            );
          })}
        </Card>
      )}

      <Card>
        <CardHead right={<Pill size="sm">{vorgaenge.length} Vorgänge</Pill>}>
          Übermittlungsvorgänge (nach Fristablauf sortiert)
        </CardHead>
        <div className="c15-kilk-filter" role="tablist" aria-label="Vorgangsfilter">
          {KI_LK_FILTER_OPTIONEN.map((opt) => (
            <Btn
              key={opt.id}
              size="sm"
              kind={filter === opt.id ? "primary" : "plain"}
              role="tab"
              aria-selected={filter === opt.id}
              disabled={laeuft}
              onClick={() => onFilter(opt.id)}
            >
              {opt.label}
            </Btn>
          ))}
        </div>

        {!daten && !fehler && laeuft ? (
          <Leer titel="Löschkontrollstatus wird geladen." />
        ) : vorgaenge.length === 0 ? (
          <Leer titel="Keine Vorgänge im gewählten Filter." text="Es liegen keine Klarnamen- oder Prompt-Inhalte im Kontrollspeicher." />
        ) : vorgaenge.map((v, i) => {
          const pruefenOffen = pruefVorgangId === v.id;
          return (
            <div key={v.id || v.vorgangsRef || `vorgang-${i}`} className="c15-kilk-zeile">
              <div className="c15-kilk-meta">
                <Pill size="sm" tone={vorgangTon(v)}>{STATUS_TEXT[v.loeschStatus] || v.loeschStatus}</Pill>
                <span className="c15-kilk-titel">{v.vorgangsRef}</span>
                <span>Anbieter: {v.anbieter}</span>
                <span>Modell: {v.modell}</span>
                {v.missbrauchsAusnahmeAktiv && typeof v.missbrauchsUeberwachungTage === "number" ? (
                  <span>
                    Missbrauchsüberwachung: {v.missbrauchsUeberwachungTage} T. (opt. Logs aus, max. {v.optionaleFristTage ?? v.fristTage} T.)
                  </span>
                ) : (
                  <span>Frist: {v.fristTage} T.</span>
                )}
              </div>
              <div className="c15-kilk-meta">
                <span>Fristablauf: {formatDatumZeit(v.missbrauchsAusnahmeAktiv ? (v.effektiverAblaufAm ?? v.fristAblaufAm) : v.fristAblaufAm)}</span>
                <span>Nachweis: {NACHWEIS_TEXT[v.nachweisStatus] || v.nachweisStatus}</span>
                <span>Eskalation: {eskalationLabel(v)}</span>
                <span>Rev.: {v.nr}</span>
                {v.nachweisRef && <span>Ref: {v.nachweisRef}</span>}
              </div>
              {!v.abgeschlossen && !pruefenOffen && (
                <div className="c15-kilk-aktionen">
                  {v.loeschStatus !== "angefragt" && (
                    <Btn size="sm" disabled={laeuft} onClick={() => onAnfrageDokumentieren(v)}>
                      Löschanfrage dokumentieren
                    </Btn>
                  )}
                  <Btn size="sm" disabled={laeuft} onClick={() => onPruefDialogOeffnen(v)}>
                    Nachweis prüfen
                  </Btn>
                </div>
              )}
              {pruefenOffen && (
                <div className="c15-kilk-dialog" role="group" aria-label="Nachweis prüfen">
                  <Field label="Nachweis-Referenz" hint="Bei „Nachweis OK“ Pflicht (ohne Klarnamen).">
                    <Inp
                      value={pruefRefEingabe}
                      onChange={(e) => onPruefRefAendern(e.target.value)}
                      placeholder="z. B. nachweis-2026-12-001"
                    />
                  </Field>
                  <div className="c15-kilk-aktionen">
                    <Btn
                      kind="primary"
                      size="sm"
                      disabled={laeuft || pruefRefEingabe.trim().length < 4}
                      onClick={() => onNachweisPruefen(v, "geprueft_ok")}
                    >
                      Nachweis OK bestätigen
                    </Btn>
                    <Btn size="sm" disabled={laeuft} onClick={() => onNachweisPruefen(v, "abgelehnt")}>
                      Nachweis ablehnen
                    </Btn>
                    <Btn size="sm" disabled={laeuft} onClick={onPruefDialogAbbrechen}>
                      Abbrechen
                    </Btn>
                  </div>
                </div>
              )}
            </div>
          );
        })}
      </Card>

      <KiGeminiStatusKarte uebersicht={daten && daten.geminiLaufzeit} />
    </div>
  );
}

/** Zustandsbehaftete Betreiber-Ansicht, direkt auf die Betreiber-API-Wrapper verdrahtet. */
export function BetreiberKiLoeschkontrolle({
  sitz,
  ladeDaten = SP.kiLoeschkontrolleUebersicht,
  sendeAnfrage = SP.kiLoeschkontrolleAnfrage,
  sendeNachweis = SP.kiLoeschkontrolleNachweis,
  sendeWiederfreigabe = SP.kiLoeschkontrolleWiederfreigabe,
  exportiere = kiLoeschkontrolleHerunterladen,
  vorgabeDaten = undefined,
} = {}) {
  const zugang = betreiberZugangPruefen(sitz, { streng2fa: true });
  const [daten, setDaten] = useState(vorgabeDaten === undefined ? null : vorgabeDaten);
  const [filter, setFilter] = useState("alle");
  const [fehler, setFehler] = useState(null);
  const [statusText, setStatusText] = useState(null);
  const [laeuft, setLaeuft] = useState(vorgabeDaten === undefined);
  const [zweifaktorCode, setZweifaktorCode] = useState("");
  const [zweifaktorFehler, setZweifaktorFehler] = useState(null);
  const [dialogSperre, setDialogSperre] = useState(null);
  const [nachweisRefEingabe, setNachweisRefEingabe] = useState("");
  const [bestaetigt, setBestaetigt] = useState(false);
  const [pruefVorgangId, setPruefVorgangId] = useState(null);
  const [pruefRefEingabe, setPruefRefEingabe] = useState("");

  const zweifaktorCodePruefen = () => {
    const code = zweifaktorCode.trim();
    if (!code) {
      const text = "Bitte einen aktuellen 6-stelligen Code aus der Authenticator-App eingeben.";
      setZweifaktorFehler(text);
      setFehler(text);
      setStatusText(null);
      return null;
    }
    setZweifaktorFehler(null);
    return code;
  };

  const fehlerAnzeigen = (e, fallback) => {
    const text = fehlerText(e, fallback);
    if (e && (e.zweifaktor === "erforderlich" || e.zweifaktor === "falsch")) {
      setZweifaktorFehler(text);
    }
    setFehler(text);
  };

  const laden = useCallback(async (f = filter) => {
    if (!zugang.ok) return;
    setLaeuft(true);
    setFehler(null);
    try {
      const neu = await ladeDaten({ filter: f });
      setDaten(neu || null);
    } catch (e) {
      setFehler(fehlerText(e, "Löschkontrollstatus konnte nicht geladen werden."));
    } finally {
      setLaeuft(false);
    }
  }, [zugang.ok, ladeDaten, filter]);

  useEffect(() => {
    if (!zugang.ok || vorgabeDaten !== undefined) return;
    laden(filter);
  }, [zugang.ok, vorgabeDaten, filter]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!zugang.ok) {
    return (
      <div className="c15-kilk-seite">
        <H1 rubrik="Betreiber" sub="Überwachung der KI-Löschfristen (Regelfrist max. 7 Tage; Google-Missbrauchsüberwachung bis 55 Tage gem. KI § 1.3).">{KI_LOESCHKONTROLLE_TITEL}</H1>
        <Card>
          <Feldfehler text={zugang.meldung} />
        </Card>
      </div>
    );
  }

  const handleAnfrage = async (v) => {
    const zweifaktor = zweifaktorCodePruefen();
    if (!zweifaktor) return;
    setLaeuft(true); setFehler(null); setStatusText(null);
    try {
      await sendeAnfrage({ vorgangId: v.id, erwarteteNr: v.nr, notizCode: "anfrage_gesendet", zweifaktor });
      setStatusText("Löschanfrage dokumentiert. Hinweis: Dies gilt NICHT als Löschbestätigung.");
      await laden(filter);
    } catch (e) {
      fehlerAnzeigen(e, "Löschanfrage konnte nicht dokumentiert werden.");
    } finally {
      setZweifaktorCode("");
      setLaeuft(false);
    }
  };

  const handleNachweis = async (v, ergebnis) => {
    const zweifaktor = zweifaktorCodePruefen();
    if (!zweifaktor) return;
    setLaeuft(true); setFehler(null); setStatusText(null);
    try {
      await sendeNachweis({
        vorgangId: v.id,
        erwarteteNr: v.nr,
        ergebnis,
        nachweisRef: pruefRefEingabe.trim() || undefined,
        zweifaktor,
      });
      setPruefVorgangId(null);
      setPruefRefEingabe("");
      setStatusText(ergebnis === "geprueft_ok" ? "Nachweis als geprüft OK gespeichert." : "Nachweis abgelehnt.");
      await laden(filter);
    } catch (e) {
      fehlerAnzeigen(e, "Nachweis konnte nicht gespeichert werden.");
    } finally {
      setZweifaktorCode("");
      setLaeuft(false);
    }
  };

  const handleWiederfreigabe = async (s) => {
    const zweifaktor = zweifaktorCodePruefen();
    if (!zweifaktor) return;
    setLaeuft(true); setFehler(null); setStatusText(null);
    try {
      await sendeWiederfreigabe({
        scopeHash: s.scopeHash,
        erwarteteNr: s.nr,
        nachweisRef: nachweisRefEingabe.trim(),
        bestaetigt: true,
        zweifaktor,
      });
      setDialogSperre(null);
      setNachweisRefEingabe("");
      setBestaetigt(false);
      setStatusText("Wiederfreigabe erteilt.");
      await laden(filter);
    } catch (e) {
      fehlerAnzeigen(e, "Wiederfreigabe wurde verweigert.");
    } finally {
      setZweifaktorCode("");
      setLaeuft(false);
    }
  };

  const handleExport = async (format) => {
    setFehler(null); setStatusText(null);
    try {
      await exportiere({ format });
      setStatusText(`Prüfprotokoll als ${format.toUpperCase()} exportiert.`);
    } catch (e) {
      setFehler(fehlerText(e, "Export fehlgeschlagen."));
    }
  };

  return (
    <BetreiberKiLoeschkontrolleAnsicht
      daten={daten}
      filter={filter}
      fehler={fehler}
      statusText={statusText}
      laeuft={laeuft}
      zweifaktorCode={zweifaktorCode}
      zweifaktorFehler={zweifaktorFehler}
      dialogSperre={dialogSperre}
      nachweisRefEingabe={nachweisRefEingabe}
      bestaetigt={bestaetigt}
      pruefVorgangId={pruefVorgangId}
      pruefRefEingabe={pruefRefEingabe}
      onNeuLaden={() => laden(filter)}
      onFilter={(f) => setFilter(f)}
      onZweifaktorCodeAendern={(wert) => {
        setZweifaktorCode(wert);
        if (zweifaktorFehler) setZweifaktorFehler(null);
      }}
      onAnfrageDokumentieren={handleAnfrage}
      onPruefDialogOeffnen={(v) => { setPruefVorgangId(v.id); setPruefRefEingabe(v.nachweisRef || ""); }}
      onPruefDialogAbbrechen={() => { setPruefVorgangId(null); setPruefRefEingabe(""); }}
      onPruefRefAendern={setPruefRefEingabe}
      onNachweisPruefen={handleNachweis}
      onWiederfreigabeOeffnen={(s) => { setDialogSperre(s); setNachweisRefEingabe(""); setBestaetigt(false); }}
      onWiederfreigabeAbbrechen={() => { setDialogSperre(null); setNachweisRefEingabe(""); setBestaetigt(false); }}
      onNachweisRefAendern={setNachweisRefEingabe}
      onBestaetigtAendern={setBestaetigt}
      onWiederfreigabeBestaetigen={handleWiederfreigabe}
      onExport={handleExport}
    />
  );
}
