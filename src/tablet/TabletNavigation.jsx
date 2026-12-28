/**
 * Adaptive Tablet-Navigation (schwebende vertikale Glas-Seitenleiste im Querformat,
 * kompakte / einblendbare Schublade im Hochformat und Split-Screen).
 *
 * Eigenschaften:
 * - Tastatursteuerung: ArrowUp / ArrowDown / Home / End (roving focus); modale Schublade mit role="dialog", aria-modal="true", Tab-/Shift+Tab-Fokusfalle, Escape und inert-Hintergrund über useDialogFokus
 * - ARIA: <nav aria-label>, aria-current="page" eindeutig auf genau einem aktiven Punkt,
 *   aria-expanded / aria-controls auf allen Klapp- und Menüschaltern
 * - Touch-Ziele ≥ 44 px (optional 48 px Komfortmodus)
 * - Zustandserhalt bei Orientierungs-, Split-Screen- und Tastaturwechsel
 * - Kein Versionslabel in der Kundenoberfläche
 */
import { useCallback, useEffect, useId, useMemo, useRef, useState } from "react";
import { Icon } from "../gestalt/icons.jsx";
import { CentricIcon } from "../icons/CentricIcon.jsx";
import { useDialogFokus } from "../ui/dialogfokus.js";
import { SEITENLEISTE_ID } from "../ui/geraete.js";
import { GLAS_INTENSITAETEN, useGeraeteklasse } from "./useGeraeteklasse.js";

/** Semantische Icon-Zuordnung (aus src/gestalt/icons.jsx) für alle Kunden- und Betreiber-Ansichten (VISB7-F09). */
export const TABLET_NAV_ICONS = Object.freeze({
  // Heute (9/9 eindeutig)
  start: "haus",
  ablauf: "pfeil-rechts",
  handbuch: "buch",
  hilfe: "rettungsring",
  uebergabe: "brief",
  meine: "person",
  lage: "saeulen",
  zeitachse: "uhr",
  module: "raster",
  // Planen (8/8 eindeutig)
  plan: "heute",
  einsatz: "nadel",
  jahr: "kalender",
  bereitschaft: "glocke",
  selbstplan: "stift",
  sonder: "stern",
  folge: "laden",
  modulplan: "raster",
  // Entscheiden (7/7 eindeutig)
  notrufe: "notruf",
  offene: "plus",
  antraege: "pruefliste",
  boerse: "tausch",
  wuensche: "kreis-haken",
  aushang: "info",
  buch: "buch",
  // Team (7/7 eindeutig)
  personal: "personen",
  quals: "schild",
  nachweise: "haken",
  kompetenzen: "schluessel",
  einarbeitung: "pfeil-rechts",
  verteilung: "filter",
  mittel: "fahrzeug",
  // Prüfung (10/10 eindeutig)
  pruef: "suche",
  brauswertung: "saeulen",
  brmodule: "raster",
  untergrenzen: "warnung",
  lenkzeiten: "uhr",
  belastung: "krank",
  belastbarkeit: "rettungsring",
  planstand: "kreis-haken",
  nachweis: "stift",
  abrechnung: "euro",
  // Verwaltung (7/7 eindeutig)
  betrieb: "zahnrad",
  dienste: "kalender",
  einstellungen: "regler",
  einrichtung: "schluessel",
  mitnahme: "export",
  datenschutz: "schloss",
  rechtliches: "info",
  // Betreiberkonsole (19/19 eindeutig)
  mandanten: "personen",
  selbststarts: "pfeil-rechts",
  demos: "stern",
  neu: "plus",
  einrichtungszugriff: "schluessel",
  adressen: "nadel",
  rechnungen: "euro",
  kikosten: "pruefliste",
  rabatte: "tarif",
  tarife: "saeulen",
  rechner: "rechner",
  grosskunden: "haus",
  pakete: "raster",
  meldungen: "warnung",
  sicherungen: "export",
  datenschutzbetreiber: "schloss",
  loeschbuch: "buch",
  rueckmeldungen: "brief",
  dienstmodelle: "kalender",
  zweifaktor: "schild",
});

function StandardIcon({ name }) {
  const iconName = Object.hasOwn(TABLET_NAV_ICONS, name) ? TABLET_NAV_ICONS[name] : null;
  if (iconName) return <Icon n={iconName} size={20} strokeWidth={1.7} />;
  const TABLER_STD = {
    menu: "menu-2",
    close: "x",
    expand: "layout-sidebar-left-expand",
    collapse: "layout-sidebar-left-collapse",
  };
  return <CentricIcon name={TABLER_STD[name] || "layout-grid"} size={20} strokeWidth={1.7} />;
}

/**
 * Gemeinsame Tablet-Shell mit adaptiver Navigation und einheitlichem Kopfbereich.
 * @param {{
 *   eintraege: Array<{ id: string, label: string, gruppe?: string, icon?: any, abzeichen?: number | string, kuerzel?: string, disabled?: boolean }>,
 *   aktivId: string,
 *   onAuswahl: (id: string) => void,
 *   titel?: string,
 *   marke?: string,
 *   ariaLabel?: string,
 *   kopfAktionen?: any,
 *   fuss?: any,
 *   glasIntensitaet?: "dezent" | "standard" | "intensiv",
 *   onGlasIntensitaetChange?: (stufe: "dezent" | "standard" | "intensiv") => void,
 *   komfortZiele?: boolean,
 *   zustandSchluessel?: string,
 *   children?: any,
 *   className?: string,
 * }} props
 */
export function TabletNavigation({
  eintraege = [],
  aktivId,
  onAuswahl,
  titel = "",
  marke = "CENTRIC",
  ariaLabel = "Hauptnavigation",
  kopfAktionen = null,
  fuss = null,
  glasIntensitaet = "standard",
  onGlasIntensitaetChange,
  komfortZiele = false,
  zustandSchluessel = "centric.tablet.nav",
  children = null,
  className = "",
  shellAktiv = true,
  eigenerHauptbereich = false,
  desktopStart = null,
  desktopKopf = null,
  desktopKlassen = "huelle",
  inhaltKlassen = "inhalt",
  mainKlassen = "bereich",
  mainId = undefined,
  mainDataAnsicht = undefined,
  mainAriaLabel = undefined,
  nachMain = null,
}) {
  const shellRef = useRef(null);
  const triggerRef = useRef(null);
  const schubladeRef = useRef(null);
  const navListeRef = useRef(null);
  const schubladeWarOffenRef = useRef(false);
  const schubladeId = SEITENLEISTE_ID;
  const railId = useId();

  const geraet = useGeraeteklasse({
    containerRef: shellRef,
    zustandSchluessel,
    initialShellZustand: { beschriftungenOffen: false },
  });

  const [schubladeLokal, setSchubladeLokal] = useState(false);
  const beschriftungenOffen = Boolean(geraet.shellZustand.beschriftungenOffen);
  const schubladeOffen = shellAktiv && geraet.layoutModus === "kompakt" && schubladeLokal;

  // Schubladenzustand zurücksetzen, wenn die Shell inaktiv wird oder in den Rail-Modus wechselt.
  useEffect(() => {
    if (!shellAktiv || geraet.layoutModus === "rail") setSchubladeLokal(false);
  }, [shellAktiv, geraet.layoutModus]);

  const stufe = GLAS_INTENSITAETEN.includes(glasIntensitaet) ? glasIntensitaet : "standard";

  const gruppen = useMemo(() => {
    const out = [];
    const seen = new Map();
    for (const eintrag of eintraege) {
      if (!eintrag || !eintrag.id) continue;
      const key = eintrag.gruppe || "";
      if (!seen.has(key)) {
        const gruppe = { name: key, eintraege: [] };
        seen.set(key, gruppe);
        out.push(gruppe);
      }
      seen.get(key).eintraege.push(eintrag);
    }
    return out;
  }, [eintraege]);

  const schliesseSchublade = useCallback(() => {
    setSchubladeLokal(false);
  }, []);

  const schalteBeschriftungen = useCallback(() => {
    geraet.setShellZustand((vorher) => ({
      ...vorher,
      beschriftungenOffen: !vorher.beschriftungenOffen,
    }));
  }, [geraet]);

  const waehle = useCallback((id) => {
    if (typeof onAuswahl === "function") onAuswahl(id);
    if (geraet.layoutModus === "kompakt") schliesseSchublade();
  }, [onAuswahl, geraet.layoutModus, schliesseSchublade]);

  // Modaler Dialog-Vertrag (Fokusfalle, Escape, Hintergrund-inert, Fokusrückgabe nach inert-Freigabe).
  useDialogFokus(schubladeRef, schubladeOffen, schliesseSchublade, true);

  // Falls beim Öffnen kein Auslöser fokussiert war (z. B. body), Fokus nach Schließen auf den Menüschalter setzen.
  useEffect(() => {
    const warOffen = schubladeWarOffenRef.current;
    schubladeWarOffenRef.current = schubladeOffen;
    if (!warOffen || schubladeOffen || typeof document === "undefined") return;
    const aktiv = document.activeElement;
    const verloren = !aktiv || aktiv === document.body || aktiv === document.documentElement;
    if (verloren && triggerRef.current && typeof triggerRef.current.focus === "function") {
      triggerRef.current.focus();
    }
  }, [schubladeOffen]);

  // Fokus beim Öffnen der Schublade auf den aktiven Eintrag (#seitenleiste .slink[aria-current="page"]) bzw. Fallback setzen.
  useEffect(() => {
    if (!schubladeOffen || !navListeRef.current) return;
    const ziel = navListeRef.current.querySelector('.slink[aria-current="page"]:not(:disabled)')
      || navListeRef.current.querySelector('.tc-nav-eintrag[aria-current="page"]:not(:disabled)')
      || navListeRef.current.querySelector(".tc-nav-eintrag:not(:disabled)");
    if (ziel && typeof ziel.focus === "function") ziel.focus();
  }, [schubladeOffen]);

  // Tastaturnavigation innerhalb der Navigationsliste (ArrowUp, ArrowDown, Home, End).
  const onListeKeyDown = useCallback((ev) => {
    if (!["ArrowDown", "ArrowUp", "Home", "End"].includes(ev.key)) return;
    const wurzel = navListeRef.current;
    if (!wurzel) return;
    const knoepfe = [...wurzel.querySelectorAll(".tc-nav-eintrag:not(:disabled)")];
    if (!knoepfe.length) return;
    const idx = knoepfe.indexOf(document.activeElement);
    let zielIdx = idx;
    if (ev.key === "ArrowDown") zielIdx = idx < 0 ? 0 : (idx + 1) % knoepfe.length;
    else if (ev.key === "ArrowUp") zielIdx = idx <= 0 ? knoepfe.length - 1 : idx - 1;
    else if (ev.key === "Home") zielIdx = 0;
    else if (ev.key === "End") zielIdx = knoepfe.length - 1;
    ev.preventDefault();
    knoepfe[zielIdx]?.focus();
  }, []);

  const renderEintraege = (mitText) => (
    <div ref={navListeRef} onKeyDown={onListeKeyDown}>
      {gruppen.map((gruppe) => (
        <div key={gruppe.name || "_standard"} role="group" aria-label={gruppe.name || undefined}>
          {gruppe.name && mitText ? (
            <div className="tc-nav-gruppe-titel">{gruppe.name}</div>
          ) : null}
          <ul className="tc-nav-liste">
            {gruppe.eintraege.map((eintrag) => {
              const aktiv = eintrag.id === aktivId;
              const abzeichenText = eintrag.abzeichen !== undefined && eintrag.abzeichen !== null && eintrag.abzeichen !== ""
                ? String(eintrag.abzeichen)
                : null;
              const abzeichenZahl = typeof eintrag.abzeichen === "number" ? eintrag.abzeichen : Number(eintrag.abzeichen);
              const abzeichenAnzeige = abzeichenText
                ? (!mitText && Number.isFinite(abzeichenZahl) && abzeichenZahl > 99 ? "99+" : abzeichenText)
                : null;
              return (
                <li key={eintrag.id}>
                  <button
                    type="button"
                    className={`tc-nav-eintrag slink${aktiv ? " on" : ""}`}
                    aria-current={aktiv ? "page" : undefined}
                    title={mitText ? undefined : (abzeichenText ? `${eintrag.label} (${abzeichenText})` : eintrag.label)}
                    disabled={Boolean(eintrag.disabled)}
                    onClick={() => waehle(eintrag.id)}
                    data-nav-id={eintrag.id}
                  >
                    <span className="tc-nav-icon" aria-hidden="true">
                      {eintrag.icon || <StandardIcon name={eintrag.id} />}
                    </span>
                    {mitText ? (
                      <span className="tc-nav-text">{eintrag.label}</span>
                    ) : (
                      <span className="tc-sr-only">{eintrag.label}</span>
                    )}
                    {abzeichenAnzeige ? (
                      <span
                        className={`tc-nav-abzeichen${mitText ? "" : " tc-nav-abzeichen-kompakt"}`}
                        role="img"
                        aria-label={`${abzeichenText} Hinweise`}
                      >
                        <span aria-hidden="true">{abzeichenAnzeige}</span>
                      </span>
                    ) : null}
                  </button>
                </li>
              );
            })}
          </ul>
        </div>
      ))}
    </div>
  );

  const renderGlasAuswahl = (mitText) => {
    if (!onGlasIntensitaetChange || !mitText) return null;
    return (
      <div role="group" aria-label="Glasintensität" style={{ display: "flex", gap: 4 }}>
        {GLAS_INTENSITAETEN.map((wert) => (
          <button
            key={wert}
            type="button"
            className="tc-nav-umschalter"
            aria-pressed={stufe === wert}
            onClick={() => onGlasIntensitaetChange(wert)}
            style={{
              flex: "1 1 0",
              fontSize: 12,
              padding: "0 6px",
              minWidth: 0,
              fontWeight: stufe === wert ? 600 : 400,
            }}
          >
            {wert.charAt(0).toUpperCase() + wert.slice(1)}
          </button>
        ))}
      </div>
    );
  };

  return (
    <div
      ref={shellRef}
      className={shellAktiv
        ? `tc-shell${komfortZiele ? " tc-komfort" : ""}${className ? ` ${className}` : ""}`
        : desktopKlassen}
      data-glas-intensitaet={shellAktiv ? stufe : undefined}
      {...(shellAktiv ? geraet.dataAttribute : {})}
    >
      {shellAktiv ? (geraet.layoutModus === "rail" ? (
        <nav
          id={railId}
          className="tc-nav-rail tc-glas seitenleiste"
          aria-label={ariaLabel}
          data-offen={beschriftungenOffen ? "ja" : "nein"}
        >
          <div className="tc-nav-kopf">
            {beschriftungenOffen ? <span className="tc-nav-marke">{marke}</span> : null}
            <button
              type="button"
              className="tc-nav-umschalter"
              aria-expanded={beschriftungenOffen}
              aria-controls={railId}
              aria-label={beschriftungenOffen ? "Beschriftungen einklappen" : "Beschriftungen einblenden"}
              title={beschriftungenOffen ? "Einklappen" : "Beschriftungen"}
              onClick={schalteBeschriftungen}
            >
              <StandardIcon name={beschriftungenOffen ? "collapse" : "expand"} />
            </button>
          </div>
          {renderEintraege(beschriftungenOffen)}
          {(fuss || onGlasIntensitaetChange) ? (
            <div className="tc-nav-fuss">
              {renderGlasAuswahl(beschriftungenOffen)}
              {beschriftungenOffen ? fuss : null}
            </div>
          ) : null}
        </nav>
      ) : null) : desktopStart}

      <div className={shellAktiv ? "tc-haupt" : inhaltKlassen}>
        {shellAktiv ? (
          <header className="tc-kopf kopfleiste" role="banner">
            <div className="tc-kopf-links">
              {geraet.layoutModus === "kompakt" ? (
                <button
                  ref={triggerRef}
                  type="button"
                  className="tc-kopf-knopf kopf-menue"
                  aria-expanded={schubladeOffen}
                  aria-controls={schubladeId}
                  aria-label={schubladeOffen ? "Navigation schließen" : "Navigation öffnen"}
                  onClick={() => setSchubladeLokal((v) => !v)}
                >
                  <StandardIcon name={schubladeOffen ? "close" : "menu"} />
                </button>
              ) : null}
              <span className="tc-kopf-titel">{titel || marke}</span>
            </div>
            {kopfAktionen ? <div className="tc-kopf-rechts">{kopfAktionen}</div> : null}
          </header>
        ) : desktopKopf}

        {eigenerHauptbereich ? children : (
          <main
            className={shellAktiv ? "tc-inhalt bereich" : mainKlassen}
            id={mainId}
            tabIndex={-1}
            data-ansicht={mainDataAnsicht}
            aria-label={mainAriaLabel}
          >
            {children}
          </main>
        )}
        {nachMain}
      </div>

      {schubladeOffen ? (
        <div
          ref={schubladeRef}
          className="tc-nav-overlay"
          role="dialog"
          aria-modal="true"
          aria-label={ariaLabel}
          tabIndex={-1}
          onClick={(ev) => {
            if (ev.target === ev.currentTarget) schliesseSchublade();
          }}
        >
          <nav
            id={schubladeId}
            className="tc-nav-schublade tc-glas seitenleiste offen"
            aria-label={ariaLabel}
          >
            <div className="tc-nav-kopf">
              <span className="tc-nav-marke">{marke}</span>
              <button
                type="button"
                className="tc-nav-umschalter"
                aria-label="Navigation schließen"
                onClick={schliesseSchublade}
              >
                <StandardIcon name="close" />
              </button>
            </div>
            {renderEintraege(true)}
            {(fuss || onGlasIntensitaetChange) ? (
              <div className="tc-nav-fuss">
                {renderGlasAuswahl(true)}
                {fuss}
              </div>
            ) : null}
          </nav>
        </div>
      ) : null}
    </div>
  );
}

export default TabletNavigation;
