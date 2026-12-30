/* ==========================================================================
   CRYSTAL 1.5 — PlanGlas (Paket „Start und Planung“)

   Bausteine der Plan-Ansichten (Monat, Personen, Woche) im Crystal-Look. Quelle der Form ist PlanGlas aus dem Paket
   (integration/Crystal-1.5.patch: abgesenkte Filterstufe über dem Raster); hier an CENTRIC angepasst, nicht übernommen:

   - Das Raster bleibt, wie es ist: table role="grid" mit Roving-Tabindex und Pfeiltasten (src/ui/raster.js). PlanGlas legt
     nur eine Hülle und die Filterstufe darum, kein Tastaturverhalten, kein tabindex, keine Rolle auf den Zellen.
   - Die Filterleiste (Suche, Dienstart, „nur knappe Tage“, „Personen zeigen“, Zurücksetzen) steht in der Stufe und bekommt
     den Namen „Plan filtern“. Alle Bedienelemente behalten Beschriftung und Reihenfolge.
   - Die Stufe (zweite Asymmetrie des Pakets, neben der Antragskerbe) erscheint erst, wenn die Hülle breit genug ist
     (Container-Query, nicht Fensterbreite); schmaler steht die Filterleiste als ruhige Glasleiste über der Karte.
   - Touch: bei grobem Zeiger sind Eingaben, Knöpfe und die Schalter-Beschriftungen mindestens --v4-ziel (44 px) hoch.
   - 320 px: nichts ragt über die Hülle; die Leiste umbricht, nur die Tabelle scrollt in ihrem Bereich.
   - Schichtfarben kommen über schichtTon (in lesbar) und schichtFlaeche (SchichtChip), Signalfarben (Rot/Gelb/Grün) bleiben davon getrennt
     in den Ansichten (C.danger/warn/ok, nie als Schichtfarbe).

   Farben nur über Variablen (--c15-…, --v4-…); Rückfälle: kein backdrop-filter, Erhöhter Kontrast (.feldmodus),
   prefers-contrast/reduced-transparency, forced-colors, Druck. Dichte (.dicht) und Zoom wirken über --pad-x/--pad-y/--schrift.
   ========================================================================== */
import { schichtFlaeche } from "../lib/abdunkeln.js";
import { lesbar } from "../ui/thema.js";
import { abwArt } from "../lib/fachlogik.js";
import { zeitText } from "../lib/format.js";

/** Maske der Fläche unter der Kurve (Alpha genügt; die Kurve ist dieselbe wie die Kontur im SVG der Stufe). */
const KURVE = `url('data:image/svg+xml,%3Csvg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100" preserveAspectRatio="none"%3E%3Cpath d="M0 0C53 0 32 100 100 100H0Z"/%3E%3C/svg%3E')`;
const MASKE = `linear-gradient(currentColor 0 0) left top / calc(100% - 89px) 100% no-repeat, ${KURVE} right top / 90px 100% no-repeat`;

/** Die Absatzform für eine Hülle mit Container-Namen und Mindestbreite. Genau eine Form: EIN Element (die Stufe) trägt die Glasfläche
 *  und wird per Maske zur Kurve beschnitten (keine Naht zwischen Fläche und Auslauf); das SVG zeichnet nur die Kontur der Kurve,
 *  mittig auf der Kantenlinie von Stufe und Karte. Die Stufe überdeckt die obere Kante der Karte unter sich um eine Linienbreite:
 *  eine Fläche, keine Trennlinie; nur die Kontur der Kurve läuft in die Oberkante der Karte aus. */
const absatzBreit = (name, min) => `@container ${name} (min-width: ${min}px){
  .c15-stufe{position:relative; z-index:1; width:88%; margin:0 0 calc(-1 * var(--c15-kantenbreite, 1px)); box-sizing:border-box;
    border:var(--c15-kantenbreite, 1px) solid var(--c15-licht, var(--v4-line)); border-right:0; border-bottom:0;
    border-radius:var(--c15-radius, var(--v4-r-gross)) 0 0 0; background-color:var(--c15-kopf, var(--v4-flaeche));
    -webkit-mask:${MASKE}; mask:${MASKE};}
  .c15-stufe > .c15-stufe-inhalt{display:flex; flex-direction:column; justify-content:center; min-height:46px; margin-right:90px; box-sizing:border-box;
    background:none; border:0; border-radius:0;
    padding:6px 14px 6px calc(var(--pad-x, 16px) + 2px);}
  .c15-stufe > svg{display:block; position:absolute; top:calc(var(--c15-kantenbreite, 1px) / -2); right:0; width:90px;
    height:100%; overflow:visible; pointer-events:none;}
  .c15-stufe + .karte, .c15-stufe + .karte-still, .c15-stufe + .c15-wochen > .karte:first-of-type, .c15-stufe + .st-k{border-top-left-radius:0;}
  html[data-v4-app] .sw-root:not(.feldmodus) .c15-stufe + .st-k::before{border-top-left-radius:0;}
  @media screen and (forced-colors:none){
    @supports ((backdrop-filter:blur(1px)) or (-webkit-backdrop-filter:blur(1px))){
      html[data-v4-app] .sw-root:not(.feldmodus) .c15-stufe{background-color:transparent;
        background-image:radial-gradient(ellipse 120px 64px at 14% 0%, var(--c15-glanz-hell), transparent), var(--c15-glas-stark);
        -webkit-backdrop-filter:var(--c15-filter); backdrop-filter:var(--c15-filter);}
    }
  }
  @media (forced-colors:active){
    .c15-stufe{-webkit-mask:none; mask:none; width:auto; margin:0 0 12px; background:Canvas; border:1px solid CanvasText; border-radius:var(--v4-r-gross);}
    .c15-stufe > .c15-stufe-inhalt{margin-right:0; padding:calc(var(--pad-y, 12px) + 4px) var(--pad-x, 16px); background:none; border:0; color:CanvasText;}
    .c15-stufe > svg{display:none;}
  }
  @media print{
    .c15-kompakt .c15-stufe{-webkit-mask:none; mask:none; width:auto; background:none; border:1px solid CanvasText; border-right:1px solid CanvasText; border-bottom:1px solid CanvasText; border-radius:var(--v4-r-gross);}
    .c15-kompakt .c15-stufe > .c15-stufe-inhalt{margin-right:0; padding:var(--pad-y, 12px) var(--pad-x, 16px);}
  }
}`;

/** Das Stylesheet als reine Zeichenkette (Test: keine Farbliterale, Rückfälle vorhanden). */
export const planGlasStil = () => `
.c15-plan{min-width:0; max-width:100%; container-type:inline-size; container-name:c15plan; margin:0 0 16px;}
.c15-plan.c15-kompakt{container-name:c15kompakt; margin:0;}
.c15-plan > .karte, .c15-plan > .karte-still{margin:0;}
.c15-stufe{display:block; margin:0 0 12px;}
.c15-stufe-inhalt{min-width:0; padding:calc(var(--pad-y, 12px) + 4px) var(--pad-x, 16px); border-radius:var(--v4-r-gross);
  background:var(--c15-kopf, var(--v4-flaeche)); border:var(--c15-kantenbreite, 1px) solid var(--c15-licht, var(--v4-line)); color:var(--v4-text);}
.c15-stufe-inhalt .filterleiste{margin:0; padding:0; flex-wrap:wrap; gap:8px 12px; align-items:center;}
.c15-stufe-inhalt .filterleiste .suchfeld{flex:1 1 160px; max-width:240px; min-width:0;}
.c15-stufe-inhalt .filterleiste .suchfeld .inp, .c15-stufe-inhalt .filterleiste .sel{min-height:36px; height:auto; font-size:13px;}
.c15-stufe-inhalt .filterleiste .sel{width:auto; max-width:100%; flex:none; border-radius:var(--v4-r-pille); padding-top:0; padding-bottom:0;}
.c15-stufe-inhalt .filterleiste > div{min-width:0; max-width:100%;}
.c15-stufe > svg{display:none;}
.c15-stufe-inhalt .c15-wnav{display:flex; flex-wrap:wrap; align-items:center; gap:10px 14px;}
.c15-stufe-kante{fill:none; stroke:var(--c15-licht, var(--v4-line)); stroke-width:var(--c15-kantenbreite, 1px);}

/* Breite Hülle: die Stufe (der Absatz) sitzt abgesenkt über der Karte, ihr Rand läuft in die Karte aus. EINE Form für alle drei
   Orte (Monatsplan, Wochenplan, Besetzungsanzeige der Startseite); nur die Schwelle der Hülle unterscheidet sich:
   .c15-plan ab 970 px, .c15-kompakt (Startkarte) ab 420 px. Die Karte darunter nimmt oben links eine eckige Ecke an. */
${absatzBreit("c15plan", 970)}
${absatzBreit("c15kompakt", 420)}
/* W12B (ID 79): Zwischen 970 px und 1119 px Containerbreite (z. B. Tablet 1180×820 mit >= 44 px Touch-Zielen und 16 px Eingaben)
   ruhige volle Filterleiste ohne über zwei Zeilen gestreckte S-Kurven-Aussparung; Desktop (>= 1120 px) bleibt unverändert. */
@container c15plan (min-width: 970px) and (max-width: 1119px){
  .c15-plan:not(.c15-kompakt) .c15-stufe{width:auto; margin:0 0 10px;
    border:var(--c15-kantenbreite, 1px) solid var(--c15-licht, var(--v4-line));
    border-radius:var(--v4-r-gross); -webkit-mask:none; mask:none;}
  .c15-plan:not(.c15-kompakt) .c15-stufe > .c15-stufe-inhalt{margin-right:0; padding:8px 12px;}
  .c15-plan:not(.c15-kompakt) .c15-stufe > svg{display:none;}
  .c15-plan:not(.c15-kompakt) .c15-stufe + .karte,
  .c15-plan:not(.c15-kompakt) .c15-stufe + .karte-still,
  .c15-plan:not(.c15-kompakt) .c15-stufe + .c15-wochen > .karte:first-of-type{border-top-left-radius:var(--c15-radius, var(--v4-r-kachel));}
  @media (forced-colors:active){
    .c15-plan:not(.c15-kompakt) .c15-stufe{background:Canvas; border-color:CanvasText;}
  }
}

/* Plankarte als Glas (viel Text und Zahlen: ruhige, stark deckende Fläche ohne weiße Glanzschlieren über den Kalenderdaten). */
@media screen and (forced-colors:none){
  @supports ((backdrop-filter:blur(1px)) or (-webkit-backdrop-filter:blur(1px))){
    html[data-v4-app] .sw-root:not(.feldmodus) .c15-plan > .karte, html[data-v4-app] .sw-root:not(.feldmodus) .c15-wochen > .karte{
      background-color:var(--v4-flaeche);
      border-color:var(--c15-licht);
      background-image:var(--c15-glas-stark);
      box-shadow:var(--c15-kante); -webkit-backdrop-filter:var(--c15-filter); backdrop-filter:var(--c15-filter);}
    html[data-v4-app] .sw-root:not(.feldmodus) .c15-plan > .karte{
      box-shadow:var(--c15-kante), var(--c15-tiefe);}
    html[data-v4-app] .sw-root:not(.feldmodus) .c15-wochen > .karte:nth-child(even){
      background-color:var(--v4-flaeche);
      background-image:var(--c15-glas-stark);}
    html[data-v4-app] .sw-root:not(.feldmodus) .c15-plan > .karte:not(.c15-ohne-glas) .scrollbereich{background:var(--v4-flaeche);}
    .c15-plan .scrollbereich{overscroll-behavior-x:contain;}
    /* Hell-Modus: opaker Datenuntergrund (var(--v4-flaeche)) für dichte Monatsplan-Tabellen ohne Shader-Durchscheinen (14,17:1). */
    html[data-v4-app][data-thema="hell"] .sw-root:not(.feldmodus) .c15-stufe{ background-color:var(--v4-flaeche); background-image:none;}
    html[data-v4-app][data-thema="hell"] .sw-root:not(.feldmodus) :is(.c15-plan > .karte, .c15-wochen > .karte){ background-color:var(--v4-flaeche); background-image:none; border-color:var(--c15-licht); box-shadow:var(--c15-kante);}
    html[data-v4-app][data-thema="hell"] .sw-root:not(.feldmodus) .c15-plan > .karte{ box-shadow:var(--c15-kante), var(--c15-tiefe);}
    html[data-v4-app][data-thema="hell"] .sw-root:not(.feldmodus) .c15-plan > .karte:not(.c15-ohne-glas) .scrollbereich{
      background:var(--c15-plan-flaeche, var(--v4-flaeche)); border:var(--c15-kantenbreite, 1px) solid var(--c15-licht);
      border-radius:var(--v4-r-mittel); overscroll-behavior-x:contain;}
    @supports (corner-shape:squircle){
      html[data-v4-app] .sw-root:not(.feldmodus) :is(.c15-plan > .karte, .c15-wochen > .karte, .c15-stufe, .c15-stufe-inhalt){corner-shape:squircle;} }
  }
}
/* Klebende erste Spalte und Kopfzeilen: ruhiger fester Grund, tabellarische Ziffern, begrenztes Querscrollen. */
.c15-plan table, .c15-wochen{--c15-plan-fix:var(--c15-plan-kopf, var(--v4-flaeche)); font-variant-numeric:tabular-nums;}
.c15-plan table thead th{background-color:var(--c15-plan-kopf, var(--v4-flaeche-still));}

/* Erhöhter Kontrast (persönliche Einstellung) und Systemmodi: deckend, kräftige Linie, kein Glas. */
html[data-v4-app] .feldmodus .c15-stufe, html[data-v4-app] .feldmodus .c15-plan, html[data-v4-app] .feldmodus .c15-wochen{
  --c15-kopf:var(--v4-flaeche); --c15-licht:var(--v4-line-stark);}
html[data-v4-app] .feldmodus .c15-plan > .karte, html[data-v4-app] .feldmodus .c15-wochen > .karte{border-color:var(--v4-line-stark); box-shadow:none;}
@media screen and (prefers-reduced-transparency:reduce), screen and (prefers-contrast:more){
  html[data-v4-app] .sw-root .c15-stufe, html[data-v4-app] .sw-root .c15-plan{--c15-kopf:var(--v4-flaeche); --c15-licht:var(--v4-line-stark);}
  html[data-v4-app] .sw-root:not(.feldmodus) .c15-stufe{background-image:none; background-color:var(--v4-flaeche); -webkit-backdrop-filter:none; backdrop-filter:none;}
  html[data-v4-app] .sw-root :is(.c15-plan > .karte, .c15-wochen > .karte){background-image:none; background-color:var(--v4-flaeche);
    border-color:var(--v4-line-stark); box-shadow:none; -webkit-backdrop-filter:none; backdrop-filter:none;}
}
@media (forced-colors:active){
  .c15-stufe > svg{display:none;}
  .c15-stufe-inhalt{border:1px solid CanvasText; border-radius:var(--v4-r-gross); background:Canvas; color:CanvasText;}
  .c15-plan > .karte, .c15-wochen > .karte{background:Canvas; color:CanvasText; border:1px solid CanvasText; box-shadow:none; backdrop-filter:none;}
}
@media print{ .c15-stufe{display:none;} .c15-kompakt .c15-stufe{display:block;} .c15-kompakt .c15-stufe > svg{display:none;} .c15-plan > .karte, .c15-wochen > .karte{background:none; box-shadow:none; backdrop-filter:none;} }

/* Touch: Ziele mindestens --v4-ziel (44 px); die Schalter sind mit ihrer Beschriftung ein Ziel. */
@media (pointer:coarse){
  .c15-stufe-inhalt .filterleiste .suchfeld .inp, .c15-stufe-inhalt .filterleiste .sel{height:var(--v4-ziel); min-height:var(--v4-ziel);}
  .c15-stufe-inhalt .filterleiste label{min-height:var(--v4-ziel); display:flex; align-items:center;}
  .c15-stufe-inhalt .filterleiste .btn{min-height:var(--v4-ziel);}
}
/* Dichte: engere Stufe. */
html[data-v4-app] .dicht .c15-stufe-inhalt{padding-top:var(--pad-y, 8px); padding-bottom:var(--pad-y, 8px);}
html[data-v4-app] .dicht .c15-wochen{gap:var(--pad-y, 8px);}

/* Wochenliste (Telefon und „Woche“): Tagesreihen als Glaskarten; der Rand links trägt die Signalstufe (Rot/Gelb), der Text sagt sie. */
.c15-wochen{min-width:0; max-width:100%;}
.c15-wtag-kopf{overflow-wrap:anywhere;}
@media (pointer:coarse){ .c15-wtag-kopf{min-height:var(--v4-ziel); box-sizing:border-box;} }
.c15-wzeile{min-width:0;}
.c15-wzeile > div{min-width:0;}
@media (max-width: 360px){ .c15-wzeile{gap:8px !important; padding-left:10px !important; padding-right:10px !important;} }
`;

/**
 * Hülle der Plan-Ansicht. `filter`: die Filterleiste (bleibt Filterleiste aus ui/bausteine.jsx, mit allen Eingaben); `children`:
 * die Plankarte (Card mit dem Raster). Ohne `filter` entfällt die Stufe.
 * @param {{ filter?: any, children?: any, label?: string }} p
 */
export function PlanGlas({ filter, children, label = "Plan filtern", kompakt = false, className }) {
  return (
    <div className={`c15-plan${kompakt ? " c15-kompakt" : ""}${className ? ` ${className}` : ""}`}>
      <style>{planGlasStil()}</style>
      {filter && (
        <div className="c15-stufe">
          <div className="c15-stufe-inhalt" role="group" aria-label={label}>{filter}</div>
          <svg aria-hidden="true" focusable="false" width="100" height="100" viewBox="0 0 100 100" preserveAspectRatio="none">
            <path className="c15-stufe-kante" d="M0 0 C53 0 32 100 100 100" vectorEffect="non-scaling-stroke" />
          </svg>
        </div>)}
      {children}
    </div>);
}

/** Hülle der Wochenliste (Woche/Telefon): nur Stil und Name; die Reihen bleiben Karten aus ui/bausteine.jsx. */
export function WochenGlas({ children }) {
  return (
    <div className="c15-wochen" style={{ display: "flex", flexDirection: "column", gap: 8 }}>
      <style>{planGlasStil()}</style>
      {children}
    </div>);
}

/**
 * Schichtmarke (Kürzel der Dienstart) im Schichtton des Erscheinungsbildes: Standardfarben der Vorlagen erscheinen als
 * Schichtton/-fläche der Palette (schichtTon/schichtFlaeche), vom Betrieb gewählte Farben bleiben, nur auf Lesbarkeit
 * geprüft. Abwesenheit: gestrichelter Rand und Kürzel. Dieselbe Größe und Beschriftung wie Zelle (ui/leisten.jsx).
 * Signalfarben (Rot/Gelb/Grün) kommen hier nie vor.
 */
export function SchichtChip({ da, abw, size = 28, blass, stumm = false }) {
  const rund = Math.round(size * 0.3);
  const kl = size < 24 ? 10 : 12;
  if (abw) {
    const a = abwArt(abw.art);
    return <div {...(stumm ? { "aria-hidden": "true" } : { role: "img", "aria-label": a.label })} title={a.label} style={{ width: size, height: size, borderRadius: rund, display: "flex", alignItems: "center",
      justifyContent: "center", border: `1.5px dashed ${a.farbe}88`, color: lesbar(a.farbe), fontSize: kl, fontWeight: 700,
      fontVariantNumeric: "tabular-nums" }}>{a.kurz}</div>;
  }
  if (!da) return <div style={{ width: size, height: size, borderRadius: rund, background: "var(--v4-flaeche-still)",
    display: "flex", alignItems: "center", justifyContent: "center", color: "var(--v4-dim)", fontSize: 13 }}>·</div>;
  return <div {...(stumm ? { "aria-hidden": "true" } : { role: "img", "aria-label": `${da.name} ${zeitText(da)}` })} title={`${da.name} ${zeitText(da)}`} style={{ width: size, height: size, borderRadius: rund, display: "flex", alignItems: "center",
    justifyContent: "center", background: blass ? `${schichtFlaeche(da.farbe, "18")}` : schichtFlaeche(da.farbe, "22"),
    color: lesbar(da.farbe, 5.4), fontSize: kl, fontWeight: 700, fontVariantNumeric: "tabular-nums" }}>{da.kurz}</div>;
}
