/* ==========================================================================
   TABLET-DIENSTPANEL — Seitenpanel (Querformat) / Bottom-Sheet (Hochformat)

   Kontextbezogenes Crystal-1.5-Glaspanel für Dienstbearbeitung und -anlage:
     - Mitarbeitende, Datum, Beginn/Ende, Pause, Dienstart, Standort,
       Einsatzbereich, Qualifikation
     - Stundenkonto-Wirkung (vorher / Differenz / nachher, tabellarisch)
     - Ruhezeit-Prüfung (Stunden, Minimum, Status mit Nicht-Farb-Symbol)
     - Konflikte (Fehler / Warnung / Hinweis mit Regelangabe)
     - Alternativen / Ersatzkräfte (direkt per Tippen übernehmbar)
     - Speichern / Abbrechen + optionales „Verschieben (ohne Ziehen)“
     - Im Hochformat per Griffleiste zwischen halb/voll aufziehbar oder
       nach unten schließbar
   ========================================================================== */
import { useEffect, useId, useRef, useState } from "react";
import { Icon } from "../gestalt/icons.jsx";
import "./tablet-monatsplan.css";

const ZEIT_MUSTER = /^([01]\d|2[0-3]):([0-5]\d)$/;

/** Prüft eine Uhrzeit im Format HH:MM. */
export function istZeitGueltig(wert) {
  return typeof wert === "string" && ZEIT_MUSTER.test(wert.trim());
}

/** Wandelt HH:MM in Minuten ab Mitternacht um, sonst null. */
export function zeitInMinuten(wert) {
  if (!istZeitGueltig(wert)) return null;
  const [h, m] = wert.trim().split(":").map(Number);
  return h * 60 + m;
}

/**
 * Berechnet die Netto-Dauer einer Schicht in Stunden.
 * Übernachtschichten (z. B. 22:00 → 06:00) werden korrekt über Mitternacht gerechnet.
 */
export function dauerInStunden(beginn, ende, pauseMin = 0) {
  const start = zeitInMinuten(beginn);
  const stop = zeitInMinuten(ende);
  if (start == null || stop == null) return 0;
  let minuten = stop - start;
  if (minuten <= 0) minuten += 24 * 60;
  const netto = Math.max(0, minuten - Math.max(0, Number(pauseMin) || 0));
  return Math.round((netto / 60) * 100) / 100;
}

/** Formatiert Stundenwerte mit optionalem Vorzeichen im deutschen Format (z. B. "+8,0 h"). */
export function stundenFormatieren(wert, { mitVorzeichen = false } = {}) {
  const zahl = Number(wert);
  if (!Number.isFinite(zahl)) return "—";
  const zeichen = mitVorzeichen && zahl > 0 ? "+" : "";
  return `${zeichen}${zahl.toFixed(1).replace(".", ",")} h`;
}

/** Erzeugt einen normalisierten Bearbeitungsentwurf aus einem Eintrag. */
export function entwurfErstellen(eintrag = {}) {
  return {
    id: eintrag.id ?? null,
    mitarbeiterId: eintrag.mitarbeiterId ?? "",
    datum: eintrag.datum ?? "",
    beginn: eintrag.beginn ?? "",
    ende: eintrag.ende ?? "",
    pauseMin: Number(eintrag.pauseMin ?? 0) || 0,
    dienstart: eintrag.dienstart ?? "",
    standort: eintrag.standort ?? "",
    einsatzbereich: eintrag.einsatzbereich ?? "",
    qualifikation: eintrag.qualifikation ?? "",
    notiz: eintrag.notiz ?? "",
  };
}

function optionEintrag(wert) {
  if (typeof wert === "string") return { id: wert, name: wert };
  return {
    id: wert.id ?? wert.wert ?? wert.name,
    name: wert.name ?? wert.label ?? String(wert.id ?? ""),
  };
}

function konfliktKlasse(schwere) {
  if (schwere === "fehler") return "tmp-info-kachel tmp-info-kachel--gefahr";
  if (schwere === "warnung") return "tmp-info-kachel tmp-info-kachel--warn";
  return "tmp-info-kachel";
}

function konfliktSymbol(schwere) {
  if (schwere === "fehler") return <span style={{ display: "inline-flex", alignItems: "center", gap: 4 }}><Icon n="x" size={14} /> Fehler</span>;
  if (schwere === "warnung") return "! Warnung";
  return "i Hinweis";
}

/**
 * Kontextbezogenes Dienstpanel für den Tablet-Monatsplan.
 */
export function TabletDienstPanel({
  offen = false,
  modus = "bearbeiten",
  eintrag = null,
  mitarbeiter = [],
  dienstarten = [],
  standorte = [],
  einsatzbereiche = [],
  qualifikationen = [],
  stundenkontoWirkung = null,
  ruhezeit = null,
  konflikte = [],
  alternativen = [],
  onAlternativeWaehlen,
  onSpeichern,
  onAbbrechen,
  onVerschiebenStarten,
  speichernLaufend = false,
  schreibgeschuetzt = false,
  ausrichtung = "auto",
  className = "",
}) {
  const titelId = useId();
  const [entwurf, setEntwurf] = useState(() => entwurfErstellen(eintrag || {}));
  const [fehlerText, setFehlerText] = useState("");
  const [sheetZustand, setSheetZustand] = useState("halb");
  const griffStartY = useRef(null);

  const eintragsKey = eintrag
    ? `${eintrag.id ?? ""}|${eintrag.mitarbeiterId ?? ""}|${eintrag.datum ?? ""}|${eintrag.dienstart ?? ""}|${eintrag.beginn ?? ""}|${eintrag.ende ?? ""}`
    : "";

  useEffect(() => {
    if (!offen) return;
    setEntwurf(entwurfErstellen(eintrag || {}));
    setFehlerText("");
    setSheetZustand("halb");
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [offen, eintragsKey]);

  useEffect(() => {
    if (!offen || typeof document === "undefined") return undefined;
    const taste = (e) => {
      if (e.key !== "Escape" || !onAbbrechen) return;
      if (document.querySelector?.('[aria-modal="true"]')) return;
      if (typeof e.preventDefault === "function") e.preventDefault();
      if (typeof e.stopPropagation === "function") e.stopPropagation();
      onAbbrechen();
    };
    document.addEventListener("keydown", taste);
    return () => document.removeEventListener("keydown", taste);
  }, [offen, onAbbrechen]);

  if (!offen) return null;

  const feldAendern = (feld, wert) => {
    setEntwurf((alt) => ({ ...alt, [feld]: wert }));
    if (fehlerText) setFehlerText("");
  };

  const dienstartWechseln = (neueId) => {
    const def = dienstarten.find((d) => String(optionEintrag(d).id) === String(neueId));
    setEntwurf((alt) => ({
      ...alt,
      dienstart: neueId,
      beginn: def?.beginn ?? alt.beginn,
      ende: def?.ende ?? alt.ende,
      pauseMin: def?.pauseMin !== undefined ? Number(def.pauseMin) || 0 : alt.pauseMin,
    }));
    if (fehlerText) setFehlerText("");
  };

  const alternativeAnwenden = (alt) => {
    if (schreibgeschuetzt) return;
    setEntwurf((prev) => ({
      ...prev,
      mitarbeiterId: alt.id,
      qualifikation: alt.qualifikation || prev.qualifikation,
    }));
    if (onAlternativeWaehlen) onAlternativeWaehlen(alt);
  };

  const absenden = (e) => {
    if (e && typeof e.preventDefault === "function") e.preventDefault();
    if (schreibgeschuetzt) return;
    if (!entwurf.mitarbeiterId) {
      setFehlerText("Bitte eine mitarbeitende Person auswählen.");
      return;
    }
    if (!entwurf.datum) {
      setFehlerText("Bitte ein Datum angeben.");
      return;
    }
    if (entwurf.beginn && !istZeitGueltig(entwurf.beginn)) {
      setFehlerText("Beginn bitte im Format HH:MM angeben.");
      return;
    }
    if (entwurf.ende && !istZeitGueltig(entwurf.ende)) {
      setFehlerText("Ende bitte im Format HH:MM angeben.");
      return;
    }
    if (onSpeichern) {
      onSpeichern({
        ...entwurf,
        dauerStunden: dauerInStunden(entwurf.beginn, entwurf.ende, entwurf.pauseMin),
      });
    }
  };

  const vorherDauer = eintrag ? dauerInStunden(eintrag.beginn, eintrag.ende, eintrag.pauseMin) : 0;
  const aktuellDauer = dauerInStunden(entwurf.beginn, entwurf.ende, entwurf.pauseMin);
  const kontoAnzeige = stundenkontoWirkung || {
    vorher: null,
    differenz: Math.round((aktuellDauer - vorherDauer) * 100) / 100,
    nachher: null,
  };

  const griffRunter = (e) => {
    griffStartY.current = e.clientY;
  };

  const griffHoch = (e) => {
    if (griffStartY.current == null) return;
    const delta = e.clientY - griffStartY.current;
    griffStartY.current = null;
    if (delta < -32) setSheetZustand("voll");
    else if (delta > 56 && sheetZustand === "halb" && onAbbrechen) onAbbrechen();
    else if (delta > 32) setSheetZustand("halb");
    else setSheetZustand((z) => (z === "voll" ? "halb" : "voll"));
  };

  return (
    <div className="tmp-panel-ueberlagerung">
      <div
        className="tmp-panel-hintergrund"
        aria-hidden="true"
        onClick={onAbbrechen}
      />
      <aside
        className={`tmp-panel${className ? ` ${className}` : ""}`}
        role="dialog"
        aria-modal="false"
        aria-labelledby={titelId}
        data-ausrichtung={ausrichtung}
        data-sheet-zustand={sheetZustand}
        data-testid="tablet-dienst-panel"
      >
        {/* Griffleiste für ausziehbares Bottom-Sheet im Hochformat */}
        <button
          type="button"
          className="tmp-panel-griff"
          aria-label={sheetZustand === "voll" ? "Panel verkleinern" : "Panel vergrößern"}
          onPointerDown={griffRunter}
          onPointerUp={griffHoch}
          onClick={() => setSheetZustand((z) => (z === "voll" ? "halb" : "voll"))}
        >
          <span className="tmp-panel-griff-balken" aria-hidden="true" />
        </button>

        <div className="tmp-panel-kopf">
          <h2 id={titelId} className="tmp-panel-titel">
            {modus === "neu" ? "Dienst planen" : "Dienst bearbeiten"}
          </h2>
          <button
            type="button"
            className="tmp-knopf"
            onClick={onAbbrechen}
            aria-label="Panel schließen"
          >
            <Icon n="x" size={16} />
          </button>
        </div>

        <form className="tmp-panel-inhalt" onSubmit={absenden} noValidate>
          {fehlerText && (
            <div className="tmp-info-kachel tmp-info-kachel--gefahr" role="alert">
              <strong style={{ display: "inline-flex", alignItems: "center", gap: 6 }}><Icon n="x" size={14} /> {fehlerText}</strong>
            </div>
          )}

          {/* Stammdaten & Einsatzdetails */}
          <div className="tmp-panel-feldgruppe">
            <label className="tmp-feld tmp-feld--voll">
              <span className="tmp-feld-label">Mitarbeitende Person</span>
              <select
                className="tmp-auswahl"
                value={entwurf.mitarbeiterId}
                onChange={(e) => feldAendern("mitarbeiterId", e.target.value)}
                disabled={schreibgeschuetzt}
                required
              >
                <option value="">Bitte wählen…</option>
                {mitarbeiter.map((m) => {
                  const opt = optionEintrag(m);
                  return <option key={opt.id} value={opt.id}>{opt.name}</option>;
                })}
              </select>
            </label>

            <label className="tmp-feld">
              <span className="tmp-feld-label">Datum</span>
              <input
                type="date"
                className="tmp-eingabe"
                value={entwurf.datum}
                onChange={(e) => feldAendern("datum", e.target.value)}
                disabled={schreibgeschuetzt}
                required
              />
            </label>

            <label className="tmp-feld">
              <span className="tmp-feld-label">Dienstart</span>
              <select
                className="tmp-auswahl"
                value={entwurf.dienstart}
                onChange={(e) => dienstartWechseln(e.target.value)}
                disabled={schreibgeschuetzt}
              >
                <option value="">Bitte wählen…</option>
                {dienstarten.map((d) => {
                  const opt = optionEintrag(d);
                  return <option key={opt.id} value={opt.id}>{opt.name}</option>;
                })}
              </select>
            </label>

            <label className="tmp-feld">
              <span className="tmp-feld-label">Beginn</span>
              <input
                type="time"
                className="tmp-eingabe"
                value={entwurf.beginn}
                onChange={(e) => feldAendern("beginn", e.target.value)}
                disabled={schreibgeschuetzt}
              />
            </label>

            <label className="tmp-feld">
              <span className="tmp-feld-label">Ende</span>
              <input
                type="time"
                className="tmp-eingabe"
                value={entwurf.ende}
                onChange={(e) => feldAendern("ende", e.target.value)}
                disabled={schreibgeschuetzt}
              />
            </label>

            <label className="tmp-feld">
              <span className="tmp-feld-label">Standort</span>
              <select
                className="tmp-auswahl"
                value={entwurf.standort}
                onChange={(e) => feldAendern("standort", e.target.value)}
                disabled={schreibgeschuetzt}
              >
                <option value="">Kein Standort</option>
                {standorte.map((s) => {
                  const opt = optionEintrag(s);
                  return <option key={opt.id} value={opt.id}>{opt.name}</option>;
                })}
              </select>
            </label>

            <label className="tmp-feld">
              <span className="tmp-feld-label">Einsatzbereich</span>
              <select
                className="tmp-auswahl"
                value={entwurf.einsatzbereich}
                onChange={(e) => feldAendern("einsatzbereich", e.target.value)}
                disabled={schreibgeschuetzt}
              >
                <option value="">Kein Bereich</option>
                {einsatzbereiche.map((b) => {
                  const opt = optionEintrag(b);
                  return <option key={opt.id} value={opt.id}>{opt.name}</option>;
                })}
              </select>
            </label>

            <label className="tmp-feld tmp-feld--voll">
              <span className="tmp-feld-label">Qualifikation</span>
              <select
                className="tmp-auswahl"
                value={entwurf.qualifikation}
                onChange={(e) => feldAendern("qualifikation", e.target.value)}
                disabled={schreibgeschuetzt}
              >
                <option value="">Keine Einschränkung</option>
                {qualifikationen.map((q) => {
                  const opt = optionEintrag(q);
                  return <option key={opt.id} value={opt.id}>{opt.name}</option>;
                })}
              </select>
            </label>
          </div>

          {/* Stundenkonto-Wirkung */}
          <section className="tmp-info-kachel" aria-label="Stundenkonto-Wirkung">
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8 }}>
              <strong>Stundenkonto-Wirkung</strong>
              <span style={{ fontWeight: 700, fontVariantNumeric: "tabular-nums" }}>
                {stundenFormatieren(kontoAnzeige.differenz, { mitVorzeichen: true })}
              </span>
            </div>
            <div style={{ marginTop: 4, display: "flex", flexWrap: "wrap", gap: "4px 12px", fontVariantNumeric: "tabular-nums" }}>
              <span>Dauer: {stundenFormatieren(aktuellDauer)}</span>
              {kontoAnzeige.vorher != null && <span>Vorher: {stundenFormatieren(kontoAnzeige.vorher)}</span>}
              {kontoAnzeige.nachher != null && <span>Nachher: {stundenFormatieren(kontoAnzeige.nachher)}</span>}
            </div>
          </section>

          {/* Ruhezeit */}
          {ruhezeit && (
            <section
              className={
                ruhezeit.ok === false
                  ? "tmp-info-kachel tmp-info-kachel--gefahr"
                  : "tmp-info-kachel tmp-info-kachel--ok"
              }
              aria-label="Ruhezeitprüfung"
            >
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8 }}>
                <strong style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
                  {ruhezeit.ok === false
                    ? <><Icon n="x" size={14} /> Ruhezeit unterschritten</>
                    : <><Icon n="haken" size={14} /> Ruhezeit eingehalten</>}
                </strong>
                <span style={{ fontWeight: 700, fontVariantNumeric: "tabular-nums" }}>
                  {stundenFormatieren(ruhezeit.stunden)}
                  {ruhezeit.minimum != null ? ` / min. ${stundenFormatieren(ruhezeit.minimum)}` : ""}
                </span>
              </div>
              {ruhezeit.hinweis && <div style={{ marginTop: 4 }}>{ruhezeit.hinweis}</div>}
            </section>
          )}

          {/* Konflikte */}
          {konflikte.length > 0 && (
            <section aria-label="Konflikte">
              <div className="tmp-feld-label" style={{ marginBottom: 6 }}>
                Konflikte ({konflikte.length})
              </div>
              <ul className="tmp-konflikt-liste">
                {konflikte.map((k, idx) => (
                  <li key={k.id ?? `${k.regel ?? "k"}-${idx}`} className={konfliktKlasse(k.schwere)}>
                    <strong>{konfliktSymbol(k.schwere)}</strong>
                    {k.regel ? ` · ${k.regel}` : ""}
                    <div>{k.meldung}</div>
                  </li>
                ))}
              </ul>
            </section>
          )}

          {/* Alternativen / Ersatzkräfte */}
          {alternativen.length > 0 && (
            <section aria-label="Alternativen und Ersatzkräfte">
              <div className="tmp-feld-label" style={{ marginBottom: 6 }}>
                Alternativen / Ersatzkräfte ({alternativen.length})
              </div>
              <ul className="tmp-alternativen-liste">
                {alternativen.map((alt) => (
                  <li key={alt.id}>
                    <button
                      type="button"
                      className="tmp-alternative-knopf"
                      disabled={schreibgeschuetzt}
                      onClick={() => alternativeAnwenden(alt)}
                    >
                      <span>
                        <strong>{alt.name}</strong>
                        {alt.qualifikation ? ` · ${alt.qualifikation}` : ""}
                        {alt.grund ? ` (${alt.grund})` : ""}
                      </span>
                      <span style={{ display: "inline-flex", alignItems: "center", gap: 4, fontVariantNumeric: "tabular-nums", whiteSpace: "nowrap" }}>
                        {alt.ruhezeitOk === false
                          ? <><Icon n="x" size={14} /> Ruhezeit</>
                          : <><Icon n="haken" size={14} /> Frei</>}
                        {alt.stundenSaldo != null ? ` · ${stundenFormatieren(alt.stundenSaldo, { mitVorzeichen: true })}` : ""}
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            </section>
          )}

          <div className="tmp-panel-fuss" style={{ margin: "auto -18px -14px" }}>
            {onVerschiebenStarten && eintrag && !schreibgeschuetzt && (
              <button
                type="button"
                className="tmp-knopf"
                onClick={() => onVerschiebenStarten(entwurf)}
              >
                Verschieben…
              </button>
            )}
            <div className="tmp-panel-aktionen">
              <button type="button" className="tmp-knopf" onClick={onAbbrechen}>
                Abbrechen
              </button>
              <button
                type="submit"
                className="tmp-knopf tmp-knopf--primaer"
                disabled={schreibgeschuetzt || speichernLaufend}
              >
                {speichernLaufend ? "Speichert…" : "Speichern"}
              </button>
            </div>
          </div>
        </form>
      </aside>
    </div>
  );
}
