import { useEffect, useRef, useState } from "react";
import { C, dunkelAktiv } from "../farben.js";
import { Icon } from "./icons.jsx";
import { NavIcon } from "../icons/NavIcon.jsx";
import { Menue } from "./bausteine.jsx";
import { Marke, MarkenLockup } from "../marke.jsx";
import { SEITENLEISTE_ID } from "../ui/geraete.js";
import { leistenKnopfText } from "../app/leistenzustand.js";
import "../crystal15/crystal-formen.css";

/* ==========================================================================
   RAHMEN — Kopfzeile, Bereichsnavigation, Unterleiste, Menüs

   Crystal 1.5 (Paket „Schale“): Die Bereiche stehen genau einmal, in der Seitenleiste.

     Ab 1025 px   Seitenleiste fest am linken Rand (Bereichsleiste unten), ein- und ausklappbar;
                  Kopfzeile (64)   Klappknopf · Suche · Postfach · Konto-Menü (Rückgängig, Ansicht)
                  Unterleiste (48) die Ansichten des gewählten Bereichs, nur Text
     Bis 1024 px  die Seitenleiste ist die Schublade (eine Ebene: Bereiche mit allen Ansichten, Aufbau in
                  App.jsx); der Knopf der Kopfzeile öffnet sie. Dann gibt es weder Bereichsleiste noch Unterleiste.

   Nichts hier kennt Rechte oder Daten. App.jsx reicht die schon nach
   Rechten gefilterte Liste der Bereiche herein, samt Zählern.
   ========================================================================== */

const BEREICH_ICON = { heute: "layout-dashboard", planung: "calendar-week", anliegen: "checks", team: "users",
  auswertung: "clipboard-check", verwaltung: "settings", betreiber: "settings" };

/** Die Bildmarke in der Kopfzeile: unverändertes Crystal-1.5-Icon aus marke.jsx. */
export function Bildmarke({ size = 26, dunkel = dunkelAktiv() }) {
  return <Marke size={size} dunkel={dunkel} alt="CENTRIC" />;
}

const Zaehler = ({ n, warn, klasse }) => n > 0
  ? <span className={`${klasse}${warn ? " warn" : ""}`}>{n}</span> : null;

/** Eine Zeile im Menü: Beschriftung, Erklärung, rechts das Bedienelement. */
const Zeile = ({ titel, text, children }) => (
  <div style={{ display: "flex", alignItems: "center", gap: 16, padding: "12px 12px" }}>
    <div style={{ flex: 1, minWidth: 0 }}>
      <div style={{ fontSize: 13.5, fontWeight: 600 }}>{titel}</div>
      {text && <div style={{ fontSize: 12, color: C.dim, marginTop: 2, lineHeight: 1.4 }}>{text}</div>}
    </div>
    {children}
  </div>);

const Umschalter = ({ wert, onWahl, optionen, label }) => {
  const taste = (e, idx) => {
    if (!optionen.length) return;
    let ziel = null;
    if (e.key === "ArrowRight") ziel = (idx + 1) % optionen.length;
    else if (e.key === "ArrowLeft") ziel = (idx - 1 + optionen.length) % optionen.length;
    else if (e.key === "Home") ziel = 0;
    else if (e.key === "End") ziel = optionen.length - 1;
    if (ziel === null) return;
    e.preventDefault();
    onWahl(optionen[ziel][0]);
    const k = e.currentTarget.parentElement?.querySelectorAll('[role="radio"]')[ziel];
    if (k && typeof k.focus === "function") k.focus();
  };
  return (
    <div className="seg" role="radiogroup" aria-label={label} style={{ display: "flex", width: "100%" }}>
      {optionen.map(([id, text], idx) => {
        const aktiv = wert === id;
        return (
          <button key={id} type="button" role="radio" aria-checked={aktiv} tabIndex={aktiv ? 0 : -1}
            className={aktiv ? "on" : ""} onKeyDown={(e) => taste(e, idx)}
            onClick={() => onWahl(id)} style={{ flex: 1 }}>{text}</button>);
      })}
    </div>);
};

const Schalt = ({ an, onWahl, label }) => (
  <button type="button" className={`schalter${an ? " on" : ""}`} role="switch" aria-checked={!!an}
    aria-label={label} onClick={() => onWahl(!an)}><i /></button>);

/**
 * Die Bereiche als Navigation der Seitenleiste (ab 1025 px). Jeder Bereich genau einmal; zugeklappt zeigt die Leiste nur
 * das Symbol (der Name bleibt als unsichtbarer Text und als Tooltip erhalten). Ein Klick springt zur zuletzt besuchten
 * Ansicht des Bereichs. Nichts hier kennt Rechte: `bereiche` ist schon nach Rechten gefiltert.
 * @param {object} p
 * @param {{id:string,label:string,views:string[][]}[]} p.bereiche
 * @param {string} p.aktiveView
 * @param {Record<string,number>} p.zaehler
 * @param {Record<string,boolean>} p.zaehlerWarn
 * @param {(id:string)=>void} p.onAnsicht
 * @param {boolean} [p.zu] Leiste eingeklappt
 */
export function Bereichsleiste({ bereiche, aktiveView, zaehler, zaehlerWarn, onAnsicht, zu }) {
  const letzte = useRef({});                           // zuletzt besuchte Ansicht je Bereich
  const akt = bereiche.find((b) => b.views.some(([id]) => id === aktiveView)) || bereiche[0];
  const aktId = akt && akt.id;
  useEffect(() => { if (akt) letzte.current[akt.id] = aktiveView; }, [akt, aktiveView]);
  if (!akt) return null;
  const summe = (b) => b.views.reduce((a, [id]) => a + (zaehler[id] || 0), 0);
  const warnt = (b) => b.views.some(([id]) => zaehlerWarn[id] && zaehler[id] > 0);
  const zuBereich = (b) => {
    const ziel = b.views.find(([id]) => id === letzte.current[b.id]) || b.views[0];
    onAnsicht(ziel[0]);
  };
  return (
    <nav className="bereiche c15f-nav-leiste" aria-label="Bereiche">
      {bereiche.map((b) => {
        const aktiv = b.id === aktId;
        const n = summe(b);
        /* Eingeklappt ist das Abzeichen klein: ab 100 steht „99+“ (nur zum Sehen), der volle Zähler bleibt im Namen und im Tooltip. */
        const kompakt = zu && n > 99;
        return (
          <button key={b.id} type="button" className={`c15f-nav-eintrag bpille${aktiv ? " on" : ""}`}
            aria-current={aktiv ? "page" : undefined} title={zu ? (n > 0 ? `${b.label} (${n})` : b.label) : undefined}
            onClick={() => zuBereich(b)}>
            <NavIcon bereich={BEREICH_ICON[b.id] || b.id} size={22} strokeWidth={1.7} />
            <span className="bname">{b.label}</span>
            {kompakt
              ? <span className={`bzahl${warnt(b) ? " warn" : ""}`}><span aria-hidden="true">99+</span><span className="bname">{n}</span></span>
              : <Zaehler n={n} warn={warnt(b)} klasse="bzahl" />}
          </button>);
      })}
    </nav>);
}

/**
 * @param {object} p
 * @param {boolean} p.istBetreiber
 * @param {string} p.betrieb Name des Betriebs (Betreiber: „Betreiberkonsole")
 * @param {{id:string,label:string,views:string[][]}[]} p.bereiche nach Rechten gefiltert
 * @param {string} p.aktiveView
 * @param {Record<string,number>} p.zaehler Zähler je Ansicht
 * @param {Record<string,boolean>} p.zaehlerWarn
 * @param {{name:string, kurz:string, rolle:string}} p.konto
 * @param {boolean} [p.breit] ab 1025 px: feste Seitenleiste (Klappknopf, Unterleiste hier); sonst Schublade (Menüknopf)
 * @param {boolean} [p.leisteZu] Seitenleiste eingeklappt (nur breit)
 */
export function Kopfblock({
  istBetreiber, betrieb, bereiche, aktiveView, zaehler, zaehlerWarn, konto, ungelesen,
  dicht, onDicht, fokus, onFokus, feldmodus, onFeldmodus, thema, onThema,
  onAnsicht, onSuche, onZurueck, onPostfach, onDrawer, drawerOffen, onAbmelden, telefonansicht,
  breit = true, leisteZu = false,
}) {
  const [offen, setOffen] = useState(null);           // null | "ansicht" | "konto"
  const kontoKnopf = useRef(null);
  const leiste = useRef(null);

  const aktBereich = bereiche.find((b) => b.views.some(([id]) => id === aktiveView)) || bereiche[0];
  const aktBereichId = aktBereich && aktBereich.id;

  /* Das aktive Element der Unterleiste ins Sichtfeld rücken — nur die
     Leiste scrollt, nie die Seite. */
  useEffect(() => {
    const l = leiste.current; if (!l) return;
    const aus = () => { const a = l.querySelector('[aria-current="page"]'); if (!a) return;
      const links = a.offsetLeft - 40, rechts = a.offsetLeft + a.offsetWidth + 56;
      if (links < l.scrollLeft) l.scrollLeft = Math.max(0, links); else if (rechts > l.scrollLeft + l.clientWidth) l.scrollLeft = rechts - l.clientWidth; };
    aus(); window.addEventListener("resize", aus); return () => window.removeEventListener("resize", aus);
  }, [aktiveView, aktBereichId]);

  if (!aktBereich) return null;
  const zu = (id) => { setOffen(null); onAnsicht(id); };

  return (
    <div className="kopfblock c15-kopf">
      <header className="kopfleiste">
        {/* Ein Knopf, zwei Aufgaben: bis 1024 px öffnet er die Schublade (Menüknopf), ab 1025 px klappt er die feste
            Seitenleiste ein und aus (aria-expanded: Leiste ist ausgeklappt). */}
        <button type="button" className={`btn btn-sm btn-quiet ${breit ? "leiste-knopf" : "nur-schmal kopf-menue"}`} onClick={onDrawer}
          aria-label={leistenKnopfText(breit, leisteZu)} aria-expanded={!!drawerOffen} aria-controls={SEITENLEISTE_ID}
          title={breit ? leistenKnopfText(breit, leisteZu) : "Navigation"}>
          <Icon n="menue" size={18} /></button>

        {breit ? (leisteZu && betrieb && (
          /* Die Marke steht in der Seitenleiste; eingeklappt trägt die Kopfzeile den Namen des Betriebs. */
          <div className="kopf-marke kopf-betrieb" title={betrieb}><span className="betrieb">{betrieb}</span></div>)
        ) : (
          <div className="kopf-marke" title={betrieb}>
            <span className="kopf-marke-lockup"><MarkenLockup dunkel={dunkelAktiv()} hoehe={24} /></span>
            <span className="kopf-marke-icon"><Bildmarke size={26} dunkel={dunkelAktiv()} /></span>
            {betrieb && <><span className="trenner" aria-hidden="true" /><span className="betrieb">{betrieb}</span></>}
          </div>)}

        <div className="kopf-rechts">

        {!istBetreiber && (
          /* WP-40 (WCAG 2.5.3): Der Name enthält den sichtbaren Text in seiner Reihenfolge („Suchen …“, ab Tabletbreite
             „Strg K“), ohne Klammer; das Tastenkürzel steht zusätzlich in aria-keyshortcuts. */
          <button type="button" className="suchknopf" onClick={onSuche} aria-label="Suchen, Strg K"
            aria-keyshortcuts="Control+K Meta+K">
            <Icon n="suche" size={16} /><span>Suchen …</span><kbd>Strg K</kbd>
          </button>)}

        {!istBetreiber && (
          <button type="button" className="ikn" onClick={onPostfach} title="Mitteilungen" style={{ position: "relative" }}
            aria-label={`Mitteilungen${ungelesen ? `, ${ungelesen} ungelesen` : ""}`}>
            <Icon n="glocke" size={18} />
            {ungelesen > 0 && <span className="ikn-zahl" aria-hidden="true">{ungelesen}</span>}
          </button>)}

        {telefonansicht && (
          <button type="button" className="btn btn-sm btn-quiet" onClick={telefonansicht}>Telefonansicht</button>)}

        {/* Referenz: rechts nur Suche, Glocke und Konto. Rückgängig und Ansicht (Dichte, Fokus, Feldmodus,
            Erscheinungsbild) liegen im Konto-Menü; das Ansicht-Feld öffnet am Konto-Knopf. Vorher fehlten beide auf dem
            Telefon ganz (die Werkzeuggruppe war dort ausgeblendet). */}
        <div style={{ position: "relative" }}>
          <button type="button" ref={kontoKnopf} className="avatarknopf" aria-haspopup="menu"
            aria-expanded={!!offen} aria-label={`${konto.kurz}, Konto ${konto.name}`}
            onClick={() => setOffen(offen ? null : "konto")}>{konto.kurz}</button>
          <Menue offen={offen === "ansicht"} onSchliessen={() => setOffen(null)} ausloeser={kontoKnopf}
            label="Ansicht" breite={352}>
            <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", padding: "8px 12px 4px" }}>
              <div style={{ fontSize: 15, fontWeight: 650 }}>Ansicht</div>
              <button type="button" className="ikn ikn-klein" aria-label="Schließen"
                onClick={() => { setOffen(null); if (kontoKnopf.current) kontoKnopf.current.focus(); }}>
                <Icon n="x" size={16} /></button>
            </div>
            <div className="rubrik" style={{ padding: "10px 12px 6px" }}>Dichte</div>
            <div style={{ padding: "0 12px 10px" }}>
              <Umschalter wert={dicht ? "kompakt" : "komfortabel"} label="Dichte"
                onWahl={(v) => onDicht(v === "kompakt")}
                optionen={[["komfortabel", "Komfortabel"], ["kompakt", "Kompakt"]]} />
            </div>
            <div className="menue-trenner" />
            <Zeile titel="Fokus" text="Blendet die Navigation aus, für maximale Breite.">
              <Schalt an={fokus} onWahl={onFokus} label="Fokus" /></Zeile>
            {onFeldmodus && (<>
              <div className="menue-trenner" />
              <Zeile titel="Feldmodus" text="Größere Schrift und maximaler Kontrast.">
                <Schalt an={feldmodus} onWahl={onFeldmodus} label="Feldmodus" /></Zeile></>)}
            {onThema && (<>
              <div className="menue-trenner" />
              <div className="rubrik" style={{ padding: "10px 12px 6px" }}>Erscheinungsbild</div>
              <div style={{ padding: "0 12px 8px" }}>
                <Umschalter wert={thema || "auto"} label="Erscheinungsbild" onWahl={onThema}
                  optionen={[["hell", "Hell"], ["dunkel", "Dunkel"], ["auto", "Wie das Gerät"]]} />
              </div></>)}
          </Menue>
          <Menue offen={offen === "konto"} onSchliessen={() => setOffen(null)} ausloeser={kontoKnopf}
            label="Konto" rolle="menu" breite={296}>
            <div style={{ display: "flex", alignItems: "center", gap: 12, padding: "10px 12px 12px" }}>
              <span className="avatarknopf gross" aria-hidden="true">{konto.kurz}</span>
              <div style={{ minWidth: 0 }}>
                <div style={{ fontSize: 14, fontWeight: 650, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{konto.name}</div>
                <div style={{ fontSize: 12, color: C.dim }}>{konto.rolle}</div>
                {betrieb && <div style={{ fontSize: 12, color: C.dim, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{betrieb}</div>}
              </div>
            </div>
            <div className="menue-trenner" />
            {!istBetreiber && (
              <button type="button" role="menuitem" className="menue-punkt" onClick={() => { setOffen(null); onZurueck(); }}>
                <span className="icon"><Icon n="rueckgaengig" size={18} /></span>Rückgängig</button>)}
            <button type="button" role="menuitem" className="menue-punkt" aria-haspopup="dialog" onClick={() => setOffen("ansicht")}>
              <span className="icon"><Icon n="regler" size={18} /></span>Ansicht</button>
            {!istBetreiber && (<>
              <button type="button" role="menuitem" className="menue-punkt" onClick={() => zu("einstellungen")}>
                <span className="icon"><Icon n="zahnrad" size={18} /></span>Einstellungen</button>
              <button type="button" role="menuitem" className="menue-punkt" onClick={() => zu("rechtliches")}>
                <span className="icon"><Icon n="buch" size={18} /></span>Rechtliches</button>
              <div className="menue-trenner" /></>)}
            <button type="button" role="menuitem" className="menue-punkt" onClick={() => { setOffen(null); onAbmelden(); }}>
              <span className="icon"><Icon n="abmelden" size={18} /></span>Abmelden</button>
          </Menue>
        </div>
        </div>
      </header>

      {breit && <div className="unterleiste nur-breit">
        <nav ref={leiste} aria-label={`Ansichten in ${aktBereich.label}`}>
          {aktBereich.views.map(([id, label]) => {
            const aktiv = id === aktiveView;
            const n = zaehler[id] || 0;
            return (
              <button key={id} type="button" className={`utab${aktiv ? " on" : ""}`}
                aria-current={aktiv ? "page" : undefined} onClick={() => onAnsicht(id)}>
                {n > 0 ? `${label} ` : label}
                <Zaehler n={n} warn={zaehlerWarn[id]} klasse="uzahl" />
              </button>);
          })}
        </nav>
      </div>}
    </div>);
}
