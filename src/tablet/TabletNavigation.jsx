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
import { useDialogFokus } from "../ui/dialogfokus.js";
import { SEITENLEISTE_ID } from "../ui/geraete.js";
import { GLAS_INTENSITAETEN, useGeraeteklasse } from "./useGeraeteklasse.js";

function StandardIcon({ name }) {
  const props = {
    width: 20,
    height: 20,
    viewBox: "0 0 24 24",
    fill: "none",
    stroke: "currentColor",
    strokeWidth: 1.9,
    strokeLinecap: "round",
    strokeLinejoin: "round",
    "aria-hidden": true,
    focusable: false,
  };
  switch (name) {
    case "menu":
      return <svg {...props}><path d="M4 7h16M4 12h16M4 17h16" /></svg>;
    case "close":
      return <svg {...props}><path d="M6 6l12 12M18 6L6 18" /></svg>;
    case "expand":
      return <svg {...props}><path d="M9 6l6 6-6 6" /></svg>;
    case "collapse":
      return <svg {...props}><path d="M15 6l-6 6 6 6" /></svg>;
    case "start":
      return <svg {...props}><path d="M4 11l8-6 8 6v8a1 1 0 0 1-1 1h-4v-6H9v6H5a1 1 0 0 1-1-1z" /></svg>;
    case "ablauf":
    case "folge":
      return <svg {...props}><circle cx="6" cy="7" r="2" /><circle cx="18" cy="7" r="2" /><circle cx="12" cy="17" r="2" /><path d="M8 7h8M7 9l4 6M17 9l-4 6" /></svg>;
    case "handbuch":
    case "buch":
      return <svg {...props}><path d="M5 5h6a3 3 0 0 1 3 3v11a2 2 0 0 0-2-2H5z" /><path d="M19 5h-3a3 3 0 0 0-2 1v13a2 2 0 0 1 2-2h3z" /></svg>;
    case "hilfe":
      return <svg {...props}><circle cx="12" cy="12" r="8" /><path d="M9.8 9.5a2.4 2.4 0 0 1 4.6.8c0 1.4-2.4 1.8-2.4 3.2" /><circle cx="12" cy="16.5" r=".6" fill="currentColor" stroke="none" /></svg>;
    case "plan":
    case "jahr":
    case "meine":
      return <svg {...props}><rect x="4" y="6" width="16" height="14" rx="2" /><path d="M8 4v4M16 4v4M4 10h16" /></svg>;
    case "lage":
    case "zeitachse":
      return <svg {...props}><circle cx="12" cy="12" r="8" /><path d="M12 8v4l3 2" /></svg>;
    case "einsatz":
    case "personal":
    case "einarbeitung":
      return <svg {...props}><circle cx="9.5" cy="9" r="3" /><path d="M4.5 18a5 5 0 0 1 10 0" /><circle cx="17" cy="10" r="2" /><path d="M15.5 18a4 4 0 0 1 4-3.5" /></svg>;
    case "antraege":
    case "nachweise":
    case "abrechnung":
    case "pruef":
      return <svg {...props}><path d="M6 4h9l3 3v13H6z" /><path d="M9 12h6M9 16h4" /></svg>;
    case "offene":
    case "boerse":
    case "wuensche":
      return <svg {...props}><path d="M7 8h11l-3-3M17 16H6l3 3" /></svg>;
    case "einstellungen":
    case "betrieb":
    case "module":
      return <svg {...props}><circle cx="12" cy="12" r="3" /><path d="M12 4v2M12 18v2M4 12h2M18 12h2M6.3 6.3l1.4 1.4M16.3 16.3l1.4 1.4M17.7 6.3l-1.4 1.4M7.7 16.3l-1.4 1.4" /></svg>;
    default:
      return <svg {...props}><rect x="4" y="4" width="16" height="16" rx="4" /><circle cx="12" cy="12" r="2.2" /></svg>;
  }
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
              return (
                <li key={eintrag.id}>
                  <button
                    type="button"
                    className={`tc-nav-eintrag slink${aktiv ? " on" : ""}`}
                    aria-current={aktiv ? "page" : undefined}
                    title={mitText ? undefined : eintrag.label}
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
                    {abzeichenText && mitText ? (
                      <span className="tc-nav-abzeichen" aria-label={`${abzeichenText} Hinweise`}>
                        {abzeichenText}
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
