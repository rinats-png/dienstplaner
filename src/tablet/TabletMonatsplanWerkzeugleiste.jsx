/* ==========================================================================
   TABLET-MONATSPLAN — Schwebende untere Glas-Werkzeugleiste (TABLET-05 + 06)

   Bietet:
     - Monatswechsel (zurück / aktuell / vor)
     - Zoom −/+ und Prozentanzeige (Zurücksetzen auf 100 %)
     - Dichte-Umschalter (komfortabel, kompakt, uebersicht)
     - Suche + Standort-/Qualifikations-/Team-/Lücken-Filter (ausklappbar)
     - Legende (mit Farben UND Nicht-Farb-Symbolen)
     - Plan freigeben (mit Zähler unveröffentlichter Änderungen)
     - Undo / Redo (mit Aktionsbezeichnung)
   ========================================================================== */
import { useState } from "react";
import { Icon } from "../gestalt/icons.jsx";
import { CentricIcon } from "../icons/CentricIcon.jsx";
import "./tablet-monatsplan.css";

export const DICHTE_OPTIONEN = [
  { id: "komfortabel", label: "Komfortabel", kurz: "K+" },
  { id: "kompakt", label: "Kompakt", kurz: "K" },
  { id: "uebersicht", label: "Übersicht", kurz: "Ü" },
];

export const LEGENDE_EINTRAEGE = [
  { id: "frueh", label: "Früh", symbol: "●", kuerzel: "F", klasse: "tmp-dienst--frueh" },
  { id: "spaet", label: "Spät", symbol: "◆", kuerzel: "S", klasse: "tmp-dienst--spaet" },
  { id: "nacht", label: "Nacht", symbol: "☾", kuerzel: "N", klasse: "tmp-dienst--nacht" },
  { id: "frei", label: "Frei", symbol: "–", kuerzel: "–", klasse: "tmp-dienst--frei" },
  { id: "wochenende", label: "Wochenende", symbol: "WE", kuerzel: "WE", klasse: "tmp-wochenende" },
  { id: "feiertag", label: "Feiertag", symbol: "FT", kuerzel: "FT", klasse: "tmp-feiertag" },
  { id: "heute", label: "Heute", symbol: "▾", kuerzel: "H", klasse: "tmp-heute" },
  { id: "entwurf", label: "Unveröffentlicht", symbol: "●", kuerzel: "E", klasse: "tmp-unveroeffentlicht" },
  { id: "konflikt", label: "Konflikt", symbol: "!", kuerzel: "!", klasse: "tmp-konflikt" },
];

function optionWert(eintrag) {
  if (typeof eintrag === "string") return { id: eintrag, name: eintrag };
  return { id: eintrag.id ?? eintrag.wert ?? eintrag.name, name: eintrag.name ?? eintrag.label ?? String(eintrag.id ?? "") };
}

export function aktiveFilterAnzahl(filter, suche) {
  let n = 0;
  if (suche && String(suche).trim() !== "") n += 1;
  if (filter?.standort) n += 1;
  if (filter?.qualifikation) n += 1;
  if (filter?.team) n += 1;
  if (filter?.nurLuecken) n += 1;
  return n;
}

function Symbol({ children }) {
  return (
    <span aria-hidden="true" style={{ display: "inline-flex", alignItems: "center", lineHeight: 1 }}>
      {children}
    </span>
  );
}

/**
 * Schwebende untere Glas-Werkzeugleiste für den Tablet-Monatsplan.
 */
export function TabletMonatsplanWerkzeugleiste({
  monatLabel = "",
  wocheModus = false,
  onVorherigerMonat,
  onNaechsterMonat,
  onHeute,
  zoom = 1,
  zoomMin = 0.65,
  zoomMax = 1.6,
  onZoomVerkleinern,
  onZoomVergroessern,
  onZoomZuruecksetzen,
  dichte = "kompakt",
  onDichteChange,
  suche = "",
  onSucheChange,
  filter = {},
  onFilterChange,
  onFilterZuruecksetzen,
  standorte = [],
  qualifikationen = [],
  teams = [],
  legendeOffen: legendeOffenProp,
  onLegendeToggle,
  filterOffen: filterOffenProp,
  onFilterToggle,
  unveroeffentlichteAnzahl = 0,
  onPlanFreigeben,
  freigabeLaufend = false,
  freigabeErlaubt = true,
  zeigeFreigabeKnopf = true,
  kannUndo = false,
  kannRedo = false,
  undoTitel = "",
  redoTitel = "",
  onUndo,
  onRedo,
  auswahlAnzahl = 0,
  onAuswahlLeeren,
  className = "",
}) {
  const [legendeLokal, setLegendeLokal] = useState(false);
  const [filterLokal, setFilterLokal] = useState(false);

  const legendeOffen = legendeOffenProp !== undefined ? legendeOffenProp : legendeLokal;
  const filterOffen = filterOffenProp !== undefined ? filterOffenProp : filterLokal;

  const legendeUmschalten = () => {
    const neu = !legendeOffen;
    if (legendeOffenProp === undefined) setLegendeLokal(neu);
    if (onLegendeToggle) onLegendeToggle(neu);
  };

  const filterUmschalten = () => {
    const neu = !filterOffen;
    if (filterOffenProp === undefined) setFilterLokal(neu);
    if (onFilterToggle) onFilterToggle(neu);
  };

  const filterSetzen = (schluessel, wert) => {
    if (!onFilterChange) return;
    onFilterChange({ ...filter, [schluessel]: wert });
  };

  const anzahlFilter = wocheModus ? Number(!!filter.standort) : aktiveFilterAnzahl(filter, suche);
  const zoomProzent = Math.round(Number(zoom || 1) * 100);
  const kannKleiner = zoom > zoomMin + 0.001;
  const kannGroesser = zoom < zoomMax - 0.001;

  return (
    <div
      className={`tmp-werkzeugleiste${className ? ` ${className}` : ""}`}
      role="region"
      aria-label="Werkzeugleiste Monatsplan"
      data-testid="tablet-monatsplan-werkzeugleiste"
    >
      {/* Ausklappbare Such- und Filterablage */}
      {filterOffen && (
        <div
          className="tmp-ablage-glas"
          role="region"
          aria-label="Plan filtern"
          data-testid="tablet-filter-ablage"
        >
          <div className="tmp-filter-zeile">
            {!wocheModus && <input
              type="search"
              className="tmp-eingabe"
              value={suche}
              onChange={(e) => onSucheChange && onSucheChange(e.target.value)}
              placeholder="Mitarbeitende suchen…"
              aria-label="Mitarbeitende suchen"
            />}
            <select
              className="tmp-auswahl"
              value={filter.standort || ""}
              onChange={(e) => filterSetzen("standort", e.target.value)}
              aria-label="Standort filtern"
            >
              <option value="">Alle Standorte</option>
              {standorte.map((s) => {
                const opt = optionWert(s);
                return <option key={opt.id} value={opt.id}>{opt.name}</option>;
              })}
            </select>
            {wocheModus ? <span>Personensuche und weitere Filter stehen im Monatsraster zur Verfügung.</span> : <>
            <select
              className="tmp-auswahl"
              value={filter.qualifikation || ""}
              onChange={(e) => filterSetzen("qualifikation", e.target.value)}
              aria-label="Qualifikation filtern"
            >
              <option value="">Alle Qualifikationen</option>
              {qualifikationen.map((q) => {
                const opt = optionWert(q);
                return <option key={opt.id} value={opt.id}>{opt.name}</option>;
              })}
            </select>
            <select
              className="tmp-auswahl"
              value={filter.team || ""}
              onChange={(e) => filterSetzen("team", e.target.value)}
              aria-label="Team filtern"
            >
              <option value="">Alle Teams</option>
              {teams.map((t) => {
                const opt = optionWert(t);
                return <option key={opt.id} value={opt.id}>{opt.name}</option>;
              })}
            </select>
            <button
              type="button"
              className="tmp-knopf"
              aria-pressed={Boolean(filter.nurLuecken)}
              onClick={() => filterSetzen("nurLuecken", !filter.nurLuecken)}
            >
              <CentricIcon name="alert-triangle" size={16} strokeWidth={1.7} />
              <span>Nur Lücken</span>
            </button>
            </>}
            {anzahlFilter > 0 && onFilterZuruecksetzen && (
              <button
                type="button"
                className="tmp-knopf"
                onClick={onFilterZuruecksetzen}
              >
                Zurücksetzen
              </button>
            )}
          </div>
        </div>
      )}

      {/* Ausklappbare Legende (Farbe + Nicht-Farb-Symbol) */}
      {legendeOffen && (
        <div
          className="tmp-ablage-glas"
          role="region"
          aria-label="Legende"
          data-testid="tablet-legende-ablage"
        >
          <ul className="tmp-legende-liste">
            {LEGENDE_EINTRAEGE.map((eintrag) => (
              <li key={eintrag.id} className="tmp-legende-eintrag">
                <span className={`tmp-legende-muster ${eintrag.klasse}`} aria-hidden="true">
                  {eintrag.symbol}
                </span>
                <span>{eintrag.label}</span>
              </li>
            ))}
          </ul>
        </div>
      )}

      {/* Schwebendes Haupt-Dock */}
      <div className="tmp-werkzeug-dock" role="toolbar" aria-label="Planungsaktionen">
        {/* Monats-/Wochenwechsel */}
        <div className="tmp-werkzeug-gruppe" role="group" aria-label={wocheModus ? "Wochenwechsel" : "Monatswechsel"}>
          <button
            type="button"
            className="tmp-knopf"
            onClick={onVorherigerMonat}
            aria-label={wocheModus ? "Vorige Woche" : "Vorheriger Monat"}
            title={wocheModus ? "Vorige Woche" : "Vorheriger Monat"}
          >
            <Symbol><Icon n="chevron-links" size={16} /></Symbol>
          </button>
          <span className="tmp-monat-label" aria-live="polite">{monatLabel}</span>
          <button
            type="button"
            className="tmp-knopf"
            onClick={onNaechsterMonat}
            aria-label={wocheModus ? "Nächste Woche" : "Nächster Monat"}
            title={wocheModus ? "Nächste Woche" : "Nächster Monat"}
          >
            <Symbol><Icon n="chevron-rechts" size={16} /></Symbol>
          </button>
          {onHeute && (
            <button type="button" className="tmp-knopf" onClick={onHeute}>
              Heute
            </button>
          )}
        </div>

        <span className="tmp-trenner" aria-hidden="true" />

        {/* Darstellung: Zoom & Dichte ruhig gruppiert */}
        <div className="tmp-werkzeug-gruppe" role="group" aria-label="Darstellung">
          <div className="tmp-werkzeug-gruppe" aria-label="Zoom">
            <button
              type="button"
              className="tmp-knopf"
              onClick={onZoomVerkleinern}
              disabled={!kannKleiner}
              aria-label="Verkleinern"
              title="Verkleinern"
            >
              <Symbol>−</Symbol>
            </button>
            <button
              type="button"
              className="tmp-knopf tmp-zoom-wert"
              onClick={onZoomZuruecksetzen}
              aria-label={`Zoom ${zoomProzent} Prozent, auf 100 Prozent zurücksetzen`}
              title="Auf 100 % zurücksetzen"
            >
              {zoomProzent} %
            </button>
            <button
              type="button"
              className="tmp-knopf"
              onClick={onZoomVergroessern}
              disabled={!kannGroesser}
              aria-label="Vergrößern"
              title="Vergrößern"
            >
              <Symbol>+</Symbol>
            </button>
          </div>

          <div className="tmp-segment" role="group" aria-label="Informationsdichte">
            {DICHTE_OPTIONEN.map((opt) => (
              <button
                key={opt.id}
                type="button"
                className="tmp-knopf"
                aria-pressed={dichte === opt.id}
                aria-label={`Dichte ${opt.label}`}
                title={opt.label}
                onClick={() => onDichteChange && onDichteChange(opt.id)}
              >
                {opt.label}
              </button>
            ))}
          </div>
        </div>

        <span className="tmp-trenner" aria-hidden="true" />

        {/* Filter & Legende */}
        <div className="tmp-werkzeug-gruppe">
          <button
            type="button"
            className="tmp-knopf"
            aria-expanded={filterOffen}
            aria-pressed={filterOffen}
            onClick={filterUmschalten}
          >
            <span>{wocheModus ? "Standort" : "Suche & Filter"}</span>
            {anzahlFilter > 0 && <span className="tmp-badge">{anzahlFilter}</span>}
          </button>
          <button
            type="button"
            className="tmp-knopf"
            aria-expanded={legendeOffen}
            aria-pressed={legendeOffen}
            onClick={legendeUmschalten}
          >
            <span>Legende</span>
          </button>
        </div>

        <span className="tmp-trenner" aria-hidden="true" />

        {/* Undo / Redo */}
        <div className="tmp-werkzeug-gruppe" aria-label="Verlauf">
          <button
            type="button"
            className="tmp-knopf"
            onClick={onUndo}
            disabled={!kannUndo}
            aria-label={undoTitel ? `Rückgängig: ${undoTitel}` : "Rückgängig"}
            title={undoTitel ? `Rückgängig: ${undoTitel}` : "Rückgängig"}
          >
            <Symbol><CentricIcon name="arrow-back-up" size={16} strokeWidth={1.7} /></Symbol>
          </button>
          <button
            type="button"
            className="tmp-knopf"
            onClick={onRedo}
            disabled={!kannRedo}
            aria-label={redoTitel ? `Wiederholen: ${redoTitel}` : "Wiederholen"}
            title={redoTitel ? `Wiederholen: ${redoTitel}` : "Wiederholen"}
          >
            <Symbol><CentricIcon name="arrow-forward-up" size={16} strokeWidth={1.7} /></Symbol>
          </button>
        </div>

        {/* Auswahl-Badge (optional) */}
        {auswahlAnzahl > 0 && onAuswahlLeeren && (
          <>
            <span className="tmp-trenner" aria-hidden="true" />
            <button
              type="button"
              className="tmp-knopf tmp-knopf--aktiv"
              onClick={onAuswahlLeeren}
              aria-label={`${auswahlAnzahl} ausgewählt, Auswahl aufheben`}
            >
              <span>{auswahlAnzahl} gewählt ×</span>
            </button>
          </>
        )}

        {zeigeFreigabeKnopf && (
          <>
            <span className="tmp-trenner" aria-hidden="true" />

            {/* Plan freigeben */}
            <button
              type="button"
              className="tmp-knopf tmp-knopf--primaer"
              onClick={onPlanFreigeben}
              disabled={!freigabeErlaubt || freigabeLaufend || unveroeffentlichteAnzahl === 0}
              aria-label={
                unveroeffentlichteAnzahl > 0
                  ? `Plan freigeben (${unveroeffentlichteAnzahl} unveröffentlichte Änderungen)`
                  : "Plan freigeben"
              }
            >
              <span>{freigabeLaufend ? "Freigabe…" : "Plan freigeben"}</span>
              {unveroeffentlichteAnzahl > 0 && (
                <span className="tmp-badge">{unveroeffentlichteAnzahl}</span>
              )}
            </button>
          </>
        )}
      </div>
    </div>
  );
}
