/* ==========================================================================
   RAHMENSCHICHT — Kopf, Bereichspillen, Unterreiter und Telefon-Reiter nach der verbindlichen Designreferenz
   (design/referenz/, Betreiber 2026-12-03; Ansichten 00–46 hell und dunkel).

   App.jsx setzt diesen Text als letzten Teil von bauStyles(), nach gestaltStil, der V4-Schicht und geraeteStil. Er
   ändert nur die Anordnung und Gewichtung des Rahmens:
     - Kopfzeile ohne Trennlinie, Bereichspillen mittig in einer Kachel, aktiver Bereich gefüllt;
     - Suche und Mitteilungen als runde Knöpfe (Rückgängig und Ansicht stehen im Kontomenü, rahmen.jsx);
     - Unterreiter als Textpillen, der aktive auf der Kachelfläche;
     - Telefon: schwebende Reiterleiste, aktiver Reiter gefüllt.

   Farben, Schrift und Radien legt Worker 4 fest (src/v4/tokens.js, Version 2: Instrument Sans, Kachelradius 24,
   Grund/Kachel/Akzent). Hier stehen nur dessen Variablen (--v4-…, mit der gleichwertigen Altvariable --c-… als Rückfall
   vor dem ersten themaSetzen) und die benannten Rahmenwerte (RAHMEN_PLATZHALTER). Keine Literale.
   Dazu die Startseiten (src/app/start-stil.js), damit beide dieselben Rahmenwerte lesen.
   Geprüft in pruefungen/rahmen-navigation.test.js und pruefungen/startseite.test.js.
   ========================================================================== */
import { startStil } from "./start-stil.js";

/** Rahmenwerte → Token von W4 (Version 2). Referenz-CSS: .hauptnav a.an{background:var(--ink);color:var(--kachel)},
 *  .k{background:var(--kachel);border-radius:24px}; Zuordnung laut tokens.js: kachel → flaeche, ink → text. */
export const RAHMEN_PLATZHALTER = Object.freeze({
  /* Kachelfläche (Referenz --kachel) */
  "--rahmen-kachel": "var(--v4-flaeche, var(--c-flaeche))",
  /* Aktive Pille und aktiver Telefon-Reiter: Grund --ink, Schrift --kachel (hell: dunkle Pille, dunkel: helle Pille) */
  "--rahmen-an-grund": "var(--v4-text, var(--c-text))",
  "--rahmen-an-schrift": "var(--v4-flaeche, var(--c-flaeche))",
  /* Kachelradius 24 (V4_RADIUS_KACHEL) */
  "--rahmen-r-kachel": "var(--v4-r-kachel)",
});

const platzhalter = () => Object.entries(RAHMEN_PLATZHALTER).map(([k, v]) => `${k}:${v};`).join(" ");

export const rahmenStil = () => `
:root{ ${platzhalter()} }

/* ------------------------------ Kopfzeile ------------------------------- */
.kopfblock{border-bottom-color:transparent;}
@media (min-width: 1025px){
  .kopfleiste{padding:0 var(--luft); gap:10px;}
  /* Wie in der Referenz (.marke und .rechtskopf gleich breit, .hauptnav margin:auto): Marke links und Werkzeuge rechts
     (.kopf-rechts, rahmen.jsx) teilen sich den Platz zu gleichen Teilen — die Pillen stehen genau mittig. */
  .kopf-marke, .kopf-rechts{flex:1 1 0;}
  /* Wortmarke wie Referenz (W3, Auftrag des Koordinators): Versalhöhe 10 statt 13 px. Die Datei bleibt das bereitgestellte
     SVG (Designsystem; byte-gleich zur Website), darum keine eigene Laufweite — die steckt in der Datei. */
  .kopf-marke .wort .wortmarke{height:10px; width:auto;}
  .kopfleiste .suchknopf{width:40px; min-width:0; padding:0; justify-content:center; background:var(--rahmen-kachel);
    border-color:var(--c-line-soft);}
  .kopfleiste .suchknopf span, .kopfleiste .suchknopf kbd{display:none;}
}
.kopf-rechts{display:flex; align-items:center; justify-content:flex-end; gap:10px; min-width:0;}
@media (max-width: 1024px){ .kopf-rechts{flex:1 1 auto; gap:8px;} }
.kopfleiste .ikn{background:var(--rahmen-kachel); border:1px solid var(--c-line-soft);}
.kopfleiste .ikn:hover{background:var(--c-flaeche-still);}

/* --------------------------- Bereichspillen ----------------------------- */
.bereiche{padding:5px; gap:2px; background:var(--rahmen-kachel); border-color:var(--c-line-soft);
  box-shadow:var(--schatten);}
.bpille{padding:0 16px; font-size:13.5px; color:var(--v4-text, var(--c-text));}
.bpille:hover{background:var(--c-flaeche-still);}
.bpille.on{background:var(--rahmen-an-grund); color:var(--rahmen-an-schrift); font-weight:620;}
/* Zähler an der Pille wie in der Referenz (.hauptnav .zahl: --krit, Schrift in Kachelfarbe) */
.bpille .bzahl{background:var(--v4-danger, var(--c-danger)); color:var(--v4-flaeche, var(--c-flaeche));}

/* ----------------------------- Unterreiter ------------------------------ */
.unterleiste{height:auto; min-height:calc(var(--unter-hoehe) + 4px); padding-block:4px;}
.unterleiste nav{gap:4px; row-gap:4px; align-items:center; flex-wrap:wrap; overflow-x:visible; padding-left:calc(var(--luft) - 14px); padding-right:var(--luft); -webkit-mask-image:none; mask-image:none;}
/* ID 81 / W12 (APP144): transition:none verhindert beim Themenwechsel (hell <-> dunkel) den 140-ms-Übergang aus
   gestalt/stil.js (Hintergrund kippt sofort, Schriftfarbe hinkt nach -> Kontrast ~1,1:1). Farben über Tokens statt
   eingebackenem JS-Farbwert (C.dim/C.text), damit auch inaktive .utab und :hover in Midnight Amber stimmen. */
.utab{height:36px; padding:0 14px; border-bottom:0; border-radius:var(--r-pille); font-size:13px; font-weight:500;
  color:var(--v4-dim, var(--c-dim)); transition:none;}
.utab:hover{color:var(--v4-text, var(--c-text));}
.utab.on{background:var(--rahmen-kachel); color:var(--v4-text, var(--c-text)); box-shadow:var(--schatten);}

/* --------------------------- Telefon-Reiter ----------------------------- */
.m-tabs{left:12px; right:12px; bottom:calc(10px + env(safe-area-inset-bottom)); height:auto; padding:6px;
  border:1px solid var(--c-line); border-radius:var(--rahmen-r-kachel); box-shadow:var(--schatten-hoch);}
.m-tabs button.on{background:var(--rahmen-an-grund); color:var(--rahmen-an-schrift); box-shadow:none;}
.m-schale{padding-bottom:calc(72px + 40px + env(safe-area-inset-bottom));}
html:has(.m-tabs){scroll-padding-bottom:calc(100px + env(safe-area-inset-bottom));}
/* W35 (WCAG 2.4.11): Fokus per Tab nicht unter dem klebenden Kopfblock (Kopfzeile und Unterleiste); der Browser rollt das
   Fokusziel mit diesem Abstand ins Bild (gemessen: Planzellen im Personaleinsatz bei 320/390 px, „Monatsplan öffnen“ bei 1440 px). */
html:has(.kopfblock){scroll-padding-top:calc(var(--kopf-hoehe) + 108px);}
main.bereich > [role="status"], main.bereich > [role="alert"]{scroll-margin-top:calc(var(--kopf-hoehe) + 108px);}
html:has(.m-kopf){scroll-padding-top:76px;}

/* ============================ Crystal 1.5: Schale ============================
   Nur Struktur und Variablen (--c15-…, --v4-…, --sl-…); kein Farbwert. Beide Varianten (Crystal Light = hell, Midnight
   Amber = dunkel) laufen durch dieselben Regeln. */

/* Hintergrund: der feste Crystal-Grund hinter dem Glas ersetzt den Verlauf der Titelzone. Die Regeln stehen hier, weil
   .sw-root (App.jsx) background als Kurzschreibweise setzt und die Klasse allein es nicht überstimmt. */
.sw-root.c15-hintergrund{min-height:100vh; min-height:100dvh; background-color:var(--v4-bg); background-image:var(--c15-grund);
  background-attachment:scroll; background-position:center top; background-repeat:no-repeat; background-size:cover;}
.c15-hintergrund .inhalt::before, .c15-hintergrund .m-schale::before{display:none;}
/* Erhöhter Kontrast, reduzierte Transparenz, Windows-Kontrastfarben, Druck: ruhiger Grund ohne Bild. */
.sw-root.c15-hintergrund.feldmodus{background-image:none;}
@media (prefers-reduced-transparency: reduce), (prefers-contrast: more){ .sw-root.c15-hintergrund{background-image:none;} }
@media (forced-colors: active){ .sw-root.c15-hintergrund{background-image:none; background-color:Canvas;} }
@media print{ .sw-root.c15-hintergrund{background:none;} }

/* Kopf- und Tableisten: Crystal-Fläche (--c15-kopf, gerichteter Verlauf --c15-kopf-flaeche) und -Weichzeichner statt eines
   schweren 0,85-Deckbalkens. Der Kopf bleibt am Seitenanfang durchsichtig und trägt das Glas beim Scrollen (gestalt/stil.js, W110).
   B2-F01 / B4: überschreibt die Kurzschreibweise in gestalt/stil.js, damit background-image (--c15-kopf-flaeche) beim Scrollen erhalten bleibt. */
@keyframes kopfblock-glas{
  to{background-color:var(--c-kopf-grund); background-image:var(--c15-kopf-flaeche, none);}
}
.kopfblock, .m-tabs, .tabbar, .m-kopf{--c-kopf-grund:var(--c15-kopf);}
.kopfblock.c15-kopf, .m-tabs, .tabbar, .m-kopf{-webkit-backdrop-filter:var(--c15-filter); backdrop-filter:var(--c15-filter);}
@media screen and (forced-colors: none){
  @supports ((backdrop-filter: blur(1px)) or (-webkit-backdrop-filter: blur(1px))){
    /* Deckende Rückfälle ohne color-mix() (z. B. Safari < 16.2): verhindern transparente Kopf-/Signalflächen. */
    .sw-root:not(.feldmodus) .kopfblock.c15-kopf{background-color:var(--v4-glas-grund); background-image:var(--c15-kopf-flaeche);}
    .sw-root:not(.feldmodus) .seitenleiste{background-color:var(--v4-sidebar); background-image:var(--c15-leiste);
      border-color:var(--c15-licht); box-shadow:var(--c15-leiste-kante);
      -webkit-backdrop-filter:var(--c15-filter); backdrop-filter:var(--c15-filter);}
    :root[data-v4-app] .sw-root:not(.feldmodus) [role="status"][style*="background"]{background-color:var(--v4-warn-light) !important;
      background-image:var(--c15-glas-stark); border-color:var(--v4-warn);}
    @media (max-height: 500px) and (orientation: landscape){
      html[data-v4-app] .sw-root:not(.feldmodus) .kopfblock.c15-kopf{background-color:var(--v4-flaeche); background-image:none; animation:none; -webkit-backdrop-filter:none; backdrop-filter:none; border-bottom:1px solid var(--v4-line-soft);}
    }
    @supports (color: color-mix(in srgb, red 50%, blue)){
      .sw-root:not(.feldmodus) .kopfblock.c15-kopf{background-color:color-mix(in srgb, var(--v4-bg) 82%, transparent); background-image:var(--c15-kopf-flaeche);}
      :root[data-v4-app] .sw-root:not(.feldmodus) [role="status"][style*="background"]{background-color:transparent !important;
        background-image:linear-gradient(135deg, color-mix(in srgb, var(--v4-warn) 18%, transparent), color-mix(in srgb, var(--v4-warn-light) 34%, transparent)), var(--c15-glas-stark);
        border-color:color-mix(in srgb, var(--v4-warn) 55%, var(--c15-licht));}
    }
  }
}
/* Opake Rückfälle: Erhöhter Kontrast (feldmodus), reduzierte Transparenz, mehr Kontrast, Windows-Kontrastfarben, kein backdrop-filter. */
.feldmodus .kopfblock, .feldmodus .m-tabs, .feldmodus .tabbar, .feldmodus .m-kopf{--c-kopf-grund:var(--v4-bg);
  background-image:none; -webkit-backdrop-filter:none; backdrop-filter:none; animation:none;}
.feldmodus .seitenleiste{background-image:none; -webkit-backdrop-filter:none; backdrop-filter:none;}
@media (prefers-reduced-transparency: reduce), (prefers-contrast: more){
  .kopfblock, .m-tabs, .tabbar, .m-kopf{--c-kopf-grund:var(--v4-glas-grund); background-image:none; -webkit-backdrop-filter:none; backdrop-filter:none; animation:none;}
  .seitenleiste{background-image:none; -webkit-backdrop-filter:none; backdrop-filter:none;}
}
@media (forced-colors: active){
  .kopfblock, .m-tabs, .tabbar, .m-kopf{--c-kopf-grund:Canvas; background-image:none; -webkit-backdrop-filter:none; backdrop-filter:none; animation:none;}
  .seitenleiste{background-image:none; -webkit-backdrop-filter:none; backdrop-filter:none;}
  .kopfblock{border-bottom:1px solid CanvasText;}
}
@supports not ((backdrop-filter: blur(1px)) or (-webkit-backdrop-filter: blur(1px))){
  .kopfblock, .m-tabs, .tabbar, .m-kopf{--c-kopf-grund:var(--v4-glas-grund); background-image:none;}
  .seitenleiste{background-image:none;}
}

/* Crystal 1.5 Marke: unveränderte Original-SVGs aus public/marke/ (ohne weißen Hilfsrand).
   Kopfzeile (Mobil/Tablet): ab 420 px die Kombimarke, schmaler nur das quadratische Symbol. */
.kopf-marke-lockup{display:flex; align-items:center;}
.kopf-marke-icon{display:none; align-items:center;}
@media (max-width: 419px){
  .kopf-marke-lockup{display:none;}
  .kopf-marke-icon{display:flex;}
}
.seitenleiste .marke{align-items:flex-start;}

/* Tastaturfokus der Schale: eigenständig erkennbar, nicht nur über die Akzentfarbe. Doppelring: außen der Fokusring (Breite
   und Abstand aus V4_FOKUS, Farbe --v4-focus bzw. --v4-akzent-auf-dunkel), im Abstand ein innerer Ring in Schrift- bzw.
   Leistenschriftfarbe. Einer der beiden Ringe hebt sich von jeder Fläche durch Helligkeit ab, auch ohne Farbwahrnehmung. */
.kopfblock :focus-visible, .m-tabs :focus-visible, .tabbar :focus-visible, .m-kopf :focus-visible{
  box-shadow:0 0 0 var(--v4-fokus-abstand) var(--v4-text);}
.seitenleiste :focus-visible{box-shadow:0 0 0 var(--v4-fokus-abstand) var(--sl-schrift);}
@media (forced-colors: active){
  .kopfblock :focus-visible, .m-tabs :focus-visible, .tabbar :focus-visible, .m-kopf :focus-visible, .seitenleiste :focus-visible{
    box-shadow:none; outline:var(--v4-fokus-breite) solid Highlight;}
}

/* --------------------------- Seitenleiste fest --------------------------- */
/* W20 (D2-03): Rail-Offset greift ab 769 px (z. B. 1024×768 quer), Fokusmodus behält Vorrang. */
@media (min-width: 769px){
  .sw-root .tc-shell[data-layout="rail"] .tourleiste{left:calc(var(--tc-rail-schmal, 72px) + 30px) !important;}
  .sw-root .tc-shell[data-layout="rail"]:has(.tc-nav-rail[data-offen="ja"]) .tourleiste{left:calc(var(--tc-rail-breit, 252px) + 30px) !important;}
  .sw-root.fokus .tc-shell[data-layout="rail"] .tourleiste,
  .sw-root.fokus .tc-shell[data-layout="rail"]:has(.tc-nav-rail[data-offen="ja"]) .tourleiste{left:16px !important;}
}
/* Ab 1025 px steht die Seitenleiste fest links (Bereiche, einmal; die Ansichten stehen in der Unterleiste der Kopfzeile).
   Der Knopf der Kopfzeile klappt sie ein (72 px, nur Symbole) und aus (--sidebar-breite). Darunter bleibt sie die
   Schublade (App.jsx, ui/geraete.js). Der Zustand liegt nur auf diesem Gerät (app/leistenzustand.js). */
@media (min-width: 1025px){
  .sw-root{--leiste-b:var(--sidebar-breite); --leiste-rand:12px;}
  .sw-root.leiste-zu{--leiste-b:72px;}
  html[data-v4-app] .sw-root .seitenleiste{display:flex; flex-direction:column; top:var(--leiste-rand); left:var(--leiste-rand); bottom:var(--leiste-rand);
    width:var(--leiste-b); z-index:40; border:var(--c15-kantenbreite) solid var(--c15-licht); border-radius:var(--rahmen-r-kachel);
    box-shadow:var(--c15-leiste-kante); overflow:hidden;
    transition:width .2s var(--v4-kurve), transform .24s cubic-bezier(.4,0,.2,1), visibility 0s;}
  .seitenleiste .marke, .seitenleiste .sfuss{flex:0 0 auto;}
  .sw-root .inhalt{margin-left:calc(var(--leiste-b) + 2 * var(--leiste-rand)); transition:margin-left .2s var(--v4-kurve);}
  .sw-root .inhalt .kopfblock.c15-kopf{margin-left:6px; border-bottom-color:transparent;}
  /* Fokusmodus: Navigation ganz weg, auch aus Tastaturreihenfolge und Vorlesesoftware. */
  .sw-root.fokus .inhalt{margin-left:0;}
  .sw-root.fokus .seitenleiste{transform:translateX(calc(-100% - 2 * var(--leiste-rand))); visibility:hidden;
    transition:transform .24s cubic-bezier(.4,0,.2,1), visibility 0s linear .24s;}
  .sw-root.fokus .leiste-knopf{display:none;}
  /* W20 (D2-03): Tourleiste auf Desktop am Inhaltsbereich ausrichten, nie über der Seitenleiste. */
  .sw-root .tourleiste{left:calc(var(--leiste-b) + 2 * var(--leiste-rand) + 16px) !important;}
  .sw-root.fokus .tourleiste{left:16px !important;}
  .seitenleiste .snav{flex:1 1 auto; min-height:0; overflow-y:auto; overflow-x:hidden; overscroll-behavior:contain;
    scrollbar-width:thin; padding:14px 12px 20px;}
  .seitenleiste .bereiche{display:flex; flex-direction:column; align-items:stretch; gap:4px; padding:0; border:0; background:transparent;
    box-shadow:none; overflow:visible;}
  /* Farben und Fläche der Einträge wie .slink (Schublade): Schrift auf der dunklen Leiste >= 4,5:1, Fokusring >= 3:1
     (pruefungen/v4-app-stil.test.js, V4-2c, beide Layouts). */
  html[data-v4-app] .seitenleiste .bereiche .bpille{width:100%; min-height:44px; height:auto; padding:6px 14px; gap:12px;
    justify-content:flex-start; position:relative; font-size:var(--schrift); font-weight:500; color:var(--sl-schrift-leise);
    background:transparent; text-align:left; white-space:normal;}
  html[data-v4-app] .seitenleiste .bereiche .bpille:hover{background:var(--sl-hover); color:var(--sl-schrift);}
  html[data-v4-app] .seitenleiste .bereiche .bpille[aria-current="page"]{background:var(--sl-an); color:var(--sl-schrift); font-weight:620;}
  html[data-v4-app] .seitenleiste .bereiche .bpille:focus-visible{outline-color:var(--v4-akzent-auf-dunkel);}
  /* Form und Übergang getrennt von den Querschnittsklassen (.bpille bekommt hier weder Radius noch Übergang). */
  .seitenleiste .bereiche > button{border-radius:var(--v4-r-mittel); transition:background .14s, color .14s;}
  .seitenleiste .bereiche > button[aria-current="page"]::before{content:""; position:absolute; left:0; top:9px; bottom:9px; width:3px;
    border-radius:var(--v4-r-pille); background:var(--v4-akzent-auf-dunkel);}
  html[data-v4-app] .dicht .seitenleiste .bereiche .bpille{min-height:38px;}
  .seitenleiste .bereiche .bpille .bzahl{margin-left:auto; background:var(--sl-zahl); color:var(--sl-schrift);}
  .seitenleiste .bereiche .bpille .bzahl.warn{background:var(--v4-danger); color:var(--v4-flaeche);}

  /* Eingeklappt: nur Symbole. Der Name bleibt als unsichtbarer Text (zugänglicher Name) und als Tooltip (title). */
  .leiste-zu .seitenleiste .marke{padding:20px 0 16px; justify-content:center;}
  .leiste-zu .seitenleiste .marke-text, .leiste-zu .seitenleiste .sfuss-name{display:none;}
  .leiste-zu .seitenleiste .snav{padding:14px 11px 20px;}
  html[data-v4-app] .leiste-zu .seitenleiste .bereiche .bpille{width:48px; min-height:48px; min-width:48px; padding:0; justify-content:center; margin:0 auto;}
  .leiste-zu .seitenleiste .bereiche .bpille svg{display:block !important; width:22px; height:22px; flex-shrink:0; opacity:1; visibility:visible;}
  .leiste-zu .seitenleiste .bereiche .bpille .bname{position:absolute; width:1px; height:1px; padding:0; margin:-1px; overflow:hidden;
    clip:rect(0,0,0,0); white-space:nowrap; border:0;}
  /* Abzeichen in der oberen rechten Ecke der Pille, klein und bündig innerhalb der 48-px-Pille (kein 5-px-Innenüberlauf, scrollWidth <= clientWidth). */
  .leiste-zu .seitenleiste .bereiche .bpille .bzahl{position:absolute; top:-4px; right:-0px; margin:0; min-width:15px; height:15px;
    font-size:9.5px; line-height:15px; padding:0 3px; pointer-events:none;}
  .leiste-zu .seitenleiste .bereiche .bpille[aria-current="page"]::before{top:12px; bottom:12px;}
  .leiste-zu .seitenleiste .sfuss{padding:12px 0;}
  .leiste-zu .seitenleiste .sfuss-zeile{flex-direction:column !important; gap:6px !important;}
}
@media print{ .sw-root .inhalt{margin-left:0;} }
@media (max-width: 1024px){ .leiste-knopf{display:none;} }
.leiste-knopf{width:44px; height:44px; padding:0; flex-shrink:0;}
@media (prefers-reduced-motion: reduce){ .seitenleiste, .inhalt{transition:none !important;} }
@media (forced-colors: active){
  .seitenleiste{border:1px solid CanvasText;}
  .seitenleiste .bereiche .bpille[aria-current="page"]{border:2px solid CanvasText;}
}

/* ---------------------------- Seitenkopf ------------------------------- */
/* Referenz: über der Seitenüberschrift steht keine Rubrik („PLANUNG“, „PERSONAL“ …) — der Bereich steht schon in der
   Pille und im Unterreiter. Ausgeblendet wird nur die Rubrik, die H1 (ui/bausteine.jsx) unmittelbar vor h1.titel setzt;
   Rubriken in Karten und Menüs bleiben. Größe und Gewicht der Überschrift setzt W4 (src/v4/app-stil.js, bis 32 px). */
.rubrik:has(+ h1.titel){display:none;}
/* W37: Abstand vom Kopfblock zur Seitenüberschrift wie die Referenz (main.inhalt padding-top 14 px → Überschrift bei 134 px).
   Der Grundstil (App.jsx) setzt oben var(--luft) = 32 px; damit saß der Seitenkopf in allen Ansichten 16 px tiefer
   (gemessen 149 statt 134 px). Unter 1025 px gelten bereits 16 bzw. 12 px (App.jsx), darum nur breit. */
@media (min-width: 1025px){ main.bereich{padding-top:var(--v4-abstand-4);} }
${startStil()}

/* ===================== Crystal 1.5 R3: Mobile Oberfläche =====================
   Ausschließlich Mobil-/Tablet-Regeln (≤ 1024 px / ≤ 640 px / Querformat).
   Nur Tokens/Variablen (--c15-…, --v4-…, --rahmen-…); keine Farb-, Schrift-
   oder unerlaubten Radiusliterale (rahmen-navigation.test.js). */

/* --- Schwebende Glas-Navigation: .m-tabs (Mitarbeiter) & .tabbar (≤ 1024 px) --- */
.m-tabs{left:10px; right:10px; bottom:calc(10px + env(safe-area-inset-bottom)); height:auto; padding:5px; gap:3px;
  overflow-x:auto; scrollbar-width:none; -webkit-overflow-scrolling:touch; overscroll-behavior-x:contain;
  border:var(--c15-kantenbreite) solid var(--c15-licht); border-radius:var(--v4-r-pille);
  box-shadow:var(--c15-kante), var(--c15-tiefe);}
.m-tabs::-webkit-scrollbar, .tabbar::-webkit-scrollbar{display:none;}
.m-tabs button{flex:1 0 auto; min-width:56px; min-height:48px; padding:5px 8px; gap:3px; border-radius:var(--v4-r-pille);
  border:var(--c15-kantenbreite) solid transparent; font-size:11px; line-height:1.15; font-weight:520; white-space:nowrap;}
.m-tabs button.on{background:var(--rahmen-an-grund); color:var(--rahmen-an-schrift); box-shadow:none; font-weight:650;}
.m-schale{min-height:100vh; min-height:100dvh; padding-bottom:calc(88px + env(safe-area-inset-bottom, 0px));}
.m-blatt{max-height:calc(92vh - env(safe-area-inset-top, 0px)); max-height:calc(92dvh - env(safe-area-inset-top, 0px)); overscroll-behavior:contain;
  padding-left:max(20px, env(safe-area-inset-left, 0px)); padding-right:max(20px, env(safe-area-inset-right, 0px));}
html:has(.m-tabs){scroll-padding-top:calc(76px + env(safe-area-inset-top, 0px)); scroll-padding-bottom:calc(96px + env(safe-area-inset-bottom, 0px));}

/* Geführte Tour: Abstand am Seitenende, damit Bedienelemente ganz unten nicht unter der schwebenden Karte verschwinden. */
html:has(.tourleiste:not([style*="display: none"])){scroll-padding-bottom:380px;}
.sw-root:has(.tourleiste:not([style*="display: none"])) .bereich{padding-bottom:380px;}
html:has(.tourleiste[aria-label$="eingeklappt"]:not([style*="display: none"])){scroll-padding-bottom:104px;}
.sw-root:has(.tourleiste[aria-label$="eingeklappt"]:not([style*="display: none"])) .bereich{padding-bottom:104px;}

@media (max-width: 1024px){
  .tabbar{left:max(10px, env(safe-area-inset-left, 0px)); right:max(10px, env(safe-area-inset-right, 0px)); bottom:calc(10px + env(safe-area-inset-bottom, 0px)); padding:5px; gap:3px;
    overflow-x:auto; scrollbar-width:none; -webkit-overflow-scrolling:touch; overscroll-behavior-x:contain;
    border:var(--c15-kantenbreite) solid var(--c15-licht); border-radius:var(--v4-r-pille);
    box-shadow:var(--c15-kante), var(--c15-tiefe);}
  .tabbar button{flex:1 0 auto; min-width:54px; min-height:48px; padding:5px 7px; gap:3px; border-radius:var(--v4-r-pille);
    border:var(--c15-kantenbreite) solid transparent; font-size:10.5px; line-height:1.15; font-weight:520; white-space:nowrap;}
  .tabbar button.on{background:var(--rahmen-an-grund); color:var(--rahmen-an-schrift); font-weight:650;}
  .sw-root .bereich{padding-bottom:calc(88px + env(safe-area-inset-bottom));}
  html:has(.tabbar){scroll-padding-bottom:calc(96px + env(safe-area-inset-bottom));}
  html:has(.tabbar):has(.tourleiste:not([style*="display: none"])){scroll-padding-bottom:calc(380px + 84px + env(safe-area-inset-bottom));}
  .sw-root:has(.tabbar):has(.tourleiste:not([style*="display: none"])) .bereich{padding-bottom:calc(380px + 84px + env(safe-area-inset-bottom));}
  html:has(.tabbar):has(.tourleiste[aria-label$="eingeklappt"]:not([style*="display: none"])){scroll-padding-bottom:calc(176px + env(safe-area-inset-bottom));}
  .sw-root:has(.tabbar):has(.tourleiste[aria-label$="eingeklappt"]:not([style*="display: none"])) .bereich{padding-bottom:calc(176px + env(safe-area-inset-bottom));}
  .tourleiste{bottom:calc(84px + env(safe-area-inset-bottom)) !important;}
  .seiten-abdunkelung{-webkit-backdrop-filter:blur(6px);backdrop-filter:blur(6px);}
  .seitenleiste.offen{display:flex; flex-direction:column; max-height:100dvh;}
  .seitenleiste.offen .snav{flex:1 1 auto; min-height:0; overflow-y:auto; overscroll-behavior:contain;
    scrollbar-width:thin; padding-bottom:22px;
    -webkit-mask-image:linear-gradient(180deg, var(--v4-text) calc(100% - 22px), transparent);
    mask-image:linear-gradient(180deg, var(--v4-text) calc(100% - 22px), transparent);}
  .seitenleiste.offen .sfuss{flex:0 0 auto; border-top:1px solid var(--sl-linie, var(--v4-line-soft));
    box-shadow:0 -8px 16px -8px var(--v4-ueberlagerung);}
}

@media screen and (forced-colors: none){
  @supports ((backdrop-filter: blur(1px)) or (-webkit-backdrop-filter: blur(1px))){
    /* Deckender Rückfall ohne color-mix() (z. B. Safari < 16.2): verhindert transparente Mobil-Tableiste. */
    .sw-root:not(.feldmodus) .m-tabs,
    .sw-root:not(.feldmodus) .tabbar{background-color:var(--v4-glas-grund);
      background-image:var(--c15-kopf-flaeche);
      border-color:var(--c15-licht); box-shadow:var(--c15-kante), var(--c15-tiefe);
      -webkit-backdrop-filter:blur(22px) saturate(145%); backdrop-filter:blur(22px) saturate(145%);}
    @supports (color: color-mix(in srgb, red 50%, blue)){
      .sw-root:not(.feldmodus) .m-tabs,
      .sw-root:not(.feldmodus) .tabbar{background-color:transparent;
        background-image:linear-gradient(180deg, color-mix(in srgb, var(--v4-flaeche) 78%, transparent), color-mix(in srgb, var(--v4-flaeche) 88%, transparent)), var(--c15-kopf-flaeche);}
    }
    .sw-root:not(.feldmodus) .m-tabs button.on,
    .sw-root:not(.feldmodus) .tabbar button.on{background-color:transparent; background-image:var(--c15-akzent-flaeche);
      color:var(--c15-knopf); border-color:var(--c15-licht); box-shadow:var(--c15-kante), var(--c15-tiefe);}
    :root[data-thema="dunkel"] .sw-root:not(.feldmodus) .m-tabs button.on,
    :root[data-thema="dunkel"] .sw-root:not(.feldmodus) .tabbar button.on,
    html[data-v4-thema="dunkel"] .sw-root:not(.feldmodus) .m-tabs button.on,
    html[data-v4-thema="dunkel"] .sw-root:not(.feldmodus) .tabbar button.on{border-color:var(--v4-steuer);}
  }
}
.feldmodus .m-tabs, .feldmodus .tabbar{background-image:none; background-color:var(--v4-bg); border-color:var(--v4-line-stark);
  box-shadow:none; -webkit-backdrop-filter:none; backdrop-filter:none;}
.feldmodus .seiten-abdunkelung{-webkit-backdrop-filter:none;backdrop-filter:none;}
.feldmodus .m-tabs button.on, .feldmodus .tabbar button.on{background-image:none; background-color:var(--rahmen-an-grund);
  color:var(--rahmen-an-schrift); border-color:transparent; box-shadow:none;}
@media (prefers-reduced-transparency: reduce), (prefers-contrast: more){
  .m-tabs, .tabbar{background-image:none; background-color:var(--v4-glas-grund); border-color:var(--v4-line-stark);
    box-shadow:none; -webkit-backdrop-filter:none; backdrop-filter:none;}
  .seiten-abdunkelung{-webkit-backdrop-filter:none;backdrop-filter:none;}
  .m-tabs button.on, .tabbar button.on{background-image:none; background-color:var(--rahmen-an-grund);
    color:var(--rahmen-an-schrift); border-color:transparent; box-shadow:none;}
}
@media (forced-colors: active){
  .m-tabs, .tabbar{background:Canvas; border:1px solid CanvasText; box-shadow:none;}
  .seiten-abdunkelung{-webkit-backdrop-filter:none;backdrop-filter:none;}
  .m-tabs button.on, .tabbar button.on{background:Highlight; color:HighlightText; border:1px solid CanvasText;}
}

/* --- Kompakte mobile Kopfzeile & oberer Seitenaufbau (≤ 640 px) --- */
@media (max-width: 640px){
  .kopfblock{padding-top:env(safe-area-inset-top);}
  .kopfleiste{height:52px; padding:0 10px; gap:6px;}
  .kopf-marke{flex:0 0 auto; gap:6px;}
  .kopf-rechts{flex:1 1 auto; gap:6px; min-width:0;}
  .kopfleiste .kopf-menue,
  .kopfleiste .ikn,
  .kopfleiste .suchknopf{min-width:44px; min-height:44px; width:44px; height:44px; padding:0;
    justify-content:center; border-radius:50%; flex:0 0 auto;}
  .kopfleiste .suchknopf span, .kopfleiste .suchknopf kbd{display:none;}
  html[data-v4-app] .kopfleiste .suchknopf{background:var(--rahmen-kachel); border-color:var(--c-line-soft);}
  .kopfleiste .avatarknopf{min-width:44px; min-height:44px; width:44px; height:44px; font-size:12.5px; flex:0 0 auto;}
  .kopfleiste .kopf-betrieb{display:none;}

  /* Kompakte Arbeitsfläche + schlanke Hinweisbänder (damit Gruß/Tageslage nicht verdrängt werden) */
  .sw-root main.bereich{padding:18px 12px calc(92px + env(safe-area-inset-bottom));}
  html:has(.kopfblock){scroll-padding-top:calc(60px + env(safe-area-inset-top));}
  main.bereich > [role="status"][style*="background"],
  main.bereich > .karte[style*="margin-bottom: 20px"],
  .m-schale main#m-inhalt > [role="status"][style*="background"]{padding:9px 12px !important; margin-bottom:8px !important;
    flex-direction:column !important; align-items:flex-start !important; gap:4px !important;
    font-size:12px !important; line-height:1.35 !important; color:var(--v4-text) !important;}
  main.bereich > [role="status"][style*="background"] > span,
  main.bereich > .karte[style*="margin-bottom: 20px"] > div,
  .m-schale main#m-inhalt > [role="status"][style*="background"] > span{min-width:0 !important; width:100%;
    font-size:12px !important; line-height:1.35 !important; color:var(--v4-dim) !important;}
  main.bereich > .karte[style*="margin-bottom: 20px"] strong,
  main.bereich > [role="status"][style*="background"] > span:first-child,
  .m-schale main#m-inhalt > [role="status"][style*="background"] > span:first-child{color:var(--v4-text) !important;}
  main.bereich > .karte[style*="margin-bottom: 20px"] .btn{min-height:max(44px, var(--v4-ziel, 44px)); padding:5px 12px; font-size:12px; align-self:flex-start;}

  /* Reihenfolge auf Mobil: Begrüßung + Bereichsauswahl → Tagesbesetzung (Soll/Ist, Schichten) → Schnellaktionen,
     damit auch bei 320×568 sofort die betriebliche Lage sichtbar ist. */
  main.bereich > div:has(> .st-gruss):has(> .st-bento){display:flex; flex-direction:column;}
  main.bereich > div:has(> .st-gruss):has(> .st-bento) > *{order:3;}
  main.bereich > div:has(> .st-gruss):has(> .st-bento) > .st-gruss{order:0;}
  main.bereich > div:has(> .st-gruss):has(> .st-bento) > .st-bento{order:1;}
  main.bereich > div:has(> .st-gruss):has(> .st-bento) > .st-aktionen{order:2;}

  /* Reduzierte Begrüßungsfläche & einzeilige, platzsparende Glas-Bereichsauswahl */
  .st-gruss{gap:6px; margin:0 0 8px; padding-inline:2px; align-items:center;}
  .st-gruss h1{font-size:21px; line-height:1.15; letter-spacing:-.025em;}
  .st-gruss p{font-size:12px; line-height:1.3; margin-top:2px;}
  .st-bereich{display:flex; flex-wrap:wrap; padding:3px; gap:2px; border-radius:var(--v4-r-gross);
    border:var(--c15-kantenbreite) solid var(--v4-line-soft);
    background:var(--st-kachel); box-shadow:none; width:100%; max-width:100%; box-sizing:border-box;}
  .st-bereich-knopf{flex:0 1 auto; max-width:100%; padding:5px 10px; font-size:12px; line-height:1.2; min-height:var(--v4-ziel, 44px);
    border-radius:var(--v4-r-gross); text-align:left; overflow-wrap:anywhere;}
  .st-bereich-knopf[aria-pressed="true"]{background:var(--rahmen-an-grund); color:var(--rahmen-an-schrift); box-shadow:none; font-weight:620;}

  /* Kompakte Schnellwege: 2×2 Raster unter der Tagesbesetzung */
  .st-aktionen{grid-template-columns:repeat(2, minmax(0, 1fr)); gap:7px; margin:0 0 10px;}
  .st-aktion{min-height:44px; padding:6px 9px; gap:8px; border-radius:var(--v4-r-gross);}
  .st-aktion .st-chip{width:28px; height:28px; border-radius:var(--v4-r-mittel);}
  .st-aktion b{font-size:12px; line-height:1.2;}
  .st-aktion small{font-size:10.5px; line-height:1.2; margin-top:1px;}
  .st-aktion .st-pfeil{display:none;}

  /* Tagesbesetzung (Soll/Ist, Schichten, Standortlage) kompakt für Sichtbarkeit vor dem ersten Scrollen bei 390×844 */
  .st-bento{gap:10px; margin-bottom:14px;}
  .st-held-wrap .c15-stufe{max-width:100%; box-sizing:border-box;}
  .st-held-wrap .c15-stufe-inhalt{padding:9px 12px; min-height:52px; max-width:100%; box-sizing:border-box;}
  .st-held-wrap .c15-stufe-inhalt .st-bes{display:flex; flex-wrap:wrap; gap:6px 12px; align-items:center; min-width:0; max-width:100%;}
  .st-held-wrap .st-bes-zahl{gap:5px; align-items:baseline; flex:0 0 auto;}
  .st-held-wrap .st-bes-zahl b{font-size:28px;}
  .st-held-wrap .st-bes-zahl span{font-size:11.5px;}
  .st-held-wrap .st-bes-balken{height:8px; min-width:80px; flex:1 1 120px;}
  .st-held-wrap .st-bes-pille{font-size:11.5px; padding:2px 8px; min-width:0; max-width:100%; flex:0 1 auto; white-space:normal; overflow-wrap:anywhere;}
  .st-k{padding:14px; gap:10px;}
  .st-kk{gap:10px;}
  .st-kk .st-chip{width:34px; height:34px; border-radius:var(--v4-r-mittel);}
  .st-kk h2{font-size:15px;}
  .st-kk small{font-size:12px;}
  .st-status small{font-size:11px;}
  .st-status b{font-size:17px; margin-top:2px; line-height:1.2;}
  .st-status p{margin-top:3px !important; font-size:12.5px; line-height:1.35;}
  .st-zeilen{gap:6px;}
  .st-zeile{padding:8px 10px; gap:8px; border-radius:var(--v4-r-mittel); font-size:13px;}
  .st-leute{padding-left:0; gap:2px; flex-shrink:0;}
  .st-ava{width:26px; height:26px; font-size:9.5px; line-height:1; letter-spacing:-.02em; margin-left:0; flex-shrink:0;
    box-shadow:0 0 0 1px var(--st-hero);}
  .st-werte{gap:6px;}
  .st-wert{padding:8px 10px; border-radius:var(--v4-r-mittel);}
  .st-wert small{font-size:11px;}
  .st-wert b{font-size:14.5px; margin-top:2px;}
  .st-knoepfe{gap:8px;}
  .st-knoepfe .btn{min-height:44px; padding:0 12px; font-size:13px;}

  /* Mitarbeiter-Telefonschale (MHeute): kompakt & Crystal-Tiefe */
  .m-schale main#m-inhalt{padding:12px 12px 10px !important;}
  .m-schale main#m-inhalt{padding-top:calc(12px + env(safe-area-inset-top, 0px)) !important; padding-left:max(12px, env(safe-area-inset-left, 0px)) !important; padding-right:max(12px, env(safe-area-inset-right, 0px)) !important;}
  .th-kopf{margin:0 0 10px; padding-inline:2px; align-items:center;}
  .th-kopf small{font-size:12.5px;}
  .th-kopf h1{font-size:22px; margin-top:2px;}
  .th-held{padding:16px; margin-bottom:10px;}
  .th-zeit{font-size:32px; margin:8px 0 4px;}
  .th-frei{min-height:144px; padding:20px 16px;}
  .th-woche{gap:3px; margin:0 0 10px;}
  .th-tag{min-height:52px; padding:6px 0 7px;}
  .th-k{padding:14px;}
  .m-tabs{left:max(8px, env(safe-area-inset-left, 0px)); right:max(8px, env(safe-area-inset-right, 0px)); bottom:calc(8px + env(safe-area-inset-bottom, 0px)); padding:4px;}
  .tabbar{left:max(8px, env(safe-area-inset-left, 0px)); right:max(8px, env(safe-area-inset-right, 0px)); bottom:calc(8px + env(safe-area-inset-bottom, 0px)); padding:4px; gap:2px;}
  .m-schale{padding-bottom:calc(82px + env(safe-area-inset-bottom));}
  .sw-root .bereich{padding-bottom:calc(82px + env(safe-area-inset-bottom));}
}

@media (max-width: 640px) and (forced-colors: none){
  @supports ((backdrop-filter: blur(1px)) or (-webkit-backdrop-filter: blur(1px))){
    .sw-root:not(.feldmodus) .st-bereich{background-color:transparent; background-image:var(--c15-glas-leicht);
      border-color:var(--c15-licht); box-shadow:var(--c15-kante);
      -webkit-backdrop-filter:var(--c15-filter); backdrop-filter:var(--c15-filter);}
    .sw-root:not(.feldmodus) .st-bereich-knopf[aria-pressed="true"]{background-color:transparent;
      background-image:var(--c15-akzent-flaeche); color:var(--c15-knopf);}
    .sw-root:not(.feldmodus) .th-held{background-color:transparent; background-image:var(--c15-leiste);
      border:var(--c15-kantenbreite) solid var(--c15-licht); box-shadow:var(--c15-leiste-kante);
      -webkit-backdrop-filter:var(--c15-filter); backdrop-filter:var(--c15-filter);}
    .sw-root:not(.feldmodus) .th-tag,
    .sw-root:not(.feldmodus) .th-k{background-color:transparent; background-image:var(--c15-glas-stark);
      border:var(--c15-kantenbreite) solid var(--c15-licht); box-shadow:var(--c15-kante), var(--c15-tiefe);
      -webkit-backdrop-filter:var(--c15-filter); backdrop-filter:var(--c15-filter);}
    .sw-root:not(.feldmodus) .th-tag.heute{background-color:transparent; background-image:var(--c15-akzent-flaeche);
      color:var(--c15-knopf); border-color:var(--c15-licht);}
    .sw-root:not(.feldmodus) .st-held-wrap .c15-stufe,
    .sw-root:not(.feldmodus) .st-held-wrap .c15-stufe-inhalt{background-color:transparent;
      background-image:var(--c15-glas-stark); border-color:var(--c15-licht);
      -webkit-backdrop-filter:var(--c15-filter); backdrop-filter:var(--c15-filter);}
  }
}

/* Schmale Geräte (320×568): NULL Überlagerung, kein Abschneiden in .tabbar & Bereichsauswahl */
@media (max-width: 359px){
  .kopfleiste{height:50px; padding:0 6px; gap:4px;}
  .kopf-rechts{gap:4px;}
  .kopfleiste :is(.kopf-menue, .ikn, .suchknopf, .avatarknopf){width:var(--v4-ziel, 44px); height:var(--v4-ziel, 44px); min-width:var(--v4-ziel, 44px); min-height:var(--v4-ziel, 44px);}
  .sw-root main.bereich{padding:16px 10px calc(86px + env(safe-area-inset-bottom));}
  .st-gruss h1{font-size:20px;}
  .st-bereich{border-radius:var(--v4-r-gross); flex-wrap:wrap; width:100%; max-width:100%;}
  .st-bereich-knopf{padding:5px 9px; font-size:11.5px; min-height:var(--v4-ziel, 44px); overflow-wrap:anywhere;}
  .st-aktionen{grid-template-columns:repeat(2, minmax(0, 1fr)); gap:6px;}
  .st-aktion{min-height:44px; padding:6px 8px; gap:6px;}
  .st-aktion .st-chip{width:26px; height:26px;}
  .st-aktion b{font-size:11.5px;}
  .st-aktion small{display:none;}
  .st-held-wrap .c15-stufe-inhalt .st-bes{grid-template-columns:minmax(0, 1fr); grid-template-areas:"zahl" "balken" "pille"; gap:6px;}
  .tabbar button{font-size:10px; padding:5px 4px; gap:3px; min-width:52px; min-height:46px;}
  .m-tabs button{font-size:10.5px; padding:5px 6px; gap:3px; min-width:56px; min-height:46px;}
  /* ID 78: 7-Tage-Streifen auf <= 359 px waagerecht rollbar halten, damit jeder Tag >= 44 px breit bleibt (0 Seitenüberlauf). */
  .th-woche{grid-template-columns:repeat(7, minmax(var(--v4-ziel, 44px), 1fr)); gap:4px; overflow-x:auto; overscroll-behavior-x:contain; scrollbar-width:none; padding:4px 4px 6px; margin:-4px -4px 6px; scroll-padding-inline:4px;}
  .th-woche::-webkit-scrollbar{display:none;}
  .th-tag{min-width:var(--v4-ziel, 44px); min-height:52px;}
}

/* W12B (ID 78/81): Rechtsseitige Edge-Fade-Maske + Endabstand nur <= 355 px (bei 356..359 px bleiben alle 7 Tage ohne Fade sichtbar). */
@media (max-width: 355px){
  .th-woche{padding-inline-end:24px; scroll-padding-inline:4px 24px; scroll-snap-type:x proximity;
    -webkit-mask-image:linear-gradient(90deg, var(--v4-text) calc(100% - 22px), transparent);
    mask-image:linear-gradient(90deg, var(--v4-text) calc(100% - 22px), transparent);}
  .th-tag{scroll-snap-align:start;}
}

/* S24-20: Mobile Touch-Ziele (>= 44 px) fuer Steuerelemente mit grobem Zeiger */
@media (pointer: coarse){
  .chip, .st-bereich-knopf, .mehr, .menue-punkt, .sprung,
  .c15f-hinweis-details > summary{min-height:var(--v4-ziel) !important;}
  .uv-pfeil{min-width:var(--v4-ziel); min-height:var(--v4-ziel);}
  .c15f-hinweis-details > summary{padding:8px 10px;}
  .tourleiste button[aria-label="Tour schließen"]{min-width:var(--v4-ziel); min-height:var(--v4-ziel); align-items:center; justify-content:center;}
  .ziel-haken{width:var(--v4-ziel) !important; height:var(--v4-ziel) !important;}
}

/* P33-W06 (UB-08-D25 / PB-49): Touch-Ziele >= 44 px auch ohne pointer: coarse auf <= 1199 px (ohne Desktop-Eingriff >= 1200 px) */
@media (pointer: coarse), (max-width: 1199px){
  .st-bereich-knopf{min-height:var(--v4-ziel, 44px);}
  .tourleiste button{min-height:var(--v4-ziel, 44px);}
}

/* Stapeleinladung: Aktionszeilen mit klarem Abstand statt 0 px Aneinanderreihung */
.stapel-aktionen{display:flex; flex-wrap:wrap; align-items:center; gap:8px; margin:10px 0;}

/* Querformat-Telefone & niedrige Bildschirme (z. B. 740×360, 844×390, 932×430, 1060×448): maximale Nutzhöhe, keine Kollisionen */
@media (max-height: 500px) and (orientation: landscape){
  .kopfblock{padding-top:env(safe-area-inset-top);}
  .kopfleiste{height:44px; min-height:44px; padding:0 max(12px, env(safe-area-inset-right)) 0 max(12px, env(safe-area-inset-left)); gap:6px;}
  .kopfleiste :is(.kopf-menue, .ikn, .suchknopf, .avatarknopf){min-height:var(--v4-ziel, 44px); min-width:var(--v4-ziel, 44px);}
  html[data-v4-app] .unterleiste{height:auto; min-height:40px; padding-block:2px; overflow:hidden;}
  html[data-v4-app] .unterleiste nav{flex-wrap:nowrap !important; overflow-x:auto !important; overflow-y:hidden; gap:4px; align-items:center;
    padding:2px max(34px, env(safe-area-inset-right)) 2px max(24px, env(safe-area-inset-left));
    scroll-padding-inline:28px 36px;
    -webkit-overflow-scrolling:touch; overscroll-behavior-x:contain; scrollbar-width:none;
    -webkit-mask-image:linear-gradient(90deg, transparent, var(--v4-text) 24px, var(--v4-text) calc(100% - 32px), transparent);
    mask-image:linear-gradient(90deg, transparent, var(--v4-text) 24px, var(--v4-text) calc(100% - 32px), transparent);}
  html[data-v4-app] .unterleiste nav::-webkit-scrollbar{display:none;}
  html[data-v4-app] .unterleiste .utab{height:34px; min-height:34px; padding:0 10px; font-size:12.5px; flex:0 0 auto; white-space:nowrap;
    border-radius:var(--v4-r-pille); border-bottom:0;}
  html[data-v4-app] .unterleiste .utab.on{border-bottom:0;}
  .seitenleiste .marke{padding:10px 16px 8px;}
  .leiste-zu .seitenleiste .marke{padding:6px 0 4px;}
  .seitenleiste .snav{padding:6px 10px;}
  .seitenleiste .sfuss{padding:8px 10px;}
  .leiste-zu .seitenleiste .snav{padding:4px 11px;}
  .leiste-zu .seitenleiste .bereiche{gap:2px;}
  .leiste-zu .seitenleiste .sfuss{padding:5px 0;}
  .m-tabs, .tabbar{bottom:calc(4px + env(safe-area-inset-bottom, 0px)); left:max(8px, env(safe-area-inset-left, 0px)); right:max(8px, env(safe-area-inset-right, 0px)); padding:3px 6px;}
  .m-tabs{height:auto; min-height:50px;}
  .m-blatt{max-height:calc(100vh - 12px - env(safe-area-inset-top, 0px) - env(safe-area-inset-bottom, 0px)); max-height:calc(100dvh - 12px - env(safe-area-inset-top, 0px) - env(safe-area-inset-bottom, 0px));}
  .m-schale main#m-inhalt{padding:calc(10px + env(safe-area-inset-top, 0px)) max(12px, env(safe-area-inset-right, 0px)) 10px max(12px, env(safe-area-inset-left, 0px)) !important;}
  .m-schale:has(.m-kopf) main#m-inhalt{padding-top:10px !important;}
  .m-kopf{padding-top:calc(4px + env(safe-area-inset-top, 0px)); padding-bottom:4px; padding-left:max(12px, env(safe-area-inset-left, 0px)); padding-right:max(12px, env(safe-area-inset-right, 0px));}
  .th-held{padding:8px 14px; margin-bottom:6px;}
  .th-held .th-zeit{font-size:21px; line-height:1.15; margin:2px 0;}
  .th-held .th-ort{font-size:12px; line-height:1.3;}
  .th-held .th-stempel{margin-top:6px;}
  .th-held .th-stempel:not(:has(> .btn-primary:only-child)){padding:8px 10px;}
  .toast-hinweis, .toast{top:calc(8px + env(safe-area-inset-top)) !important; bottom:auto !important; left:auto !important;
    right:max(10px, env(safe-area-inset-right, 0px)) !important; transform:none !important;
    max-width:min(320px, calc(100vw - 24px - env(safe-area-inset-left, 0px) - env(safe-area-inset-right, 0px))) !important; padding:6px 12px; font-size:12px; z-index:95;}
  html:has(.kopfblock) .toast-hinweis, html:has(.kopfblock) .toast{top:auto !important; bottom:calc(12px + env(safe-area-inset-bottom)) !important; right:max(14px, env(safe-area-inset-right)) !important;}
  html:has(.kopfblock):has(.tourleiste) .toast-hinweis, html:has(.kopfblock):has(.tourleiste) .toast{bottom:calc(64px + env(safe-area-inset-bottom)) !important;}
  .m-tabs button, .tabbar button{min-height:44px; flex-direction:row; gap:6px; font-size:11.5px; padding:4px 10px;}
  .m-schale{padding-bottom:calc(76px + env(safe-area-inset-bottom));}
  .sw-root main.bereich{padding:10px max(12px, env(safe-area-inset-right)) calc(72px + env(safe-area-inset-bottom)) max(12px, env(safe-area-inset-left));}
  main.bereich > div > div:has(> div > h1.titel){gap:10px !important; margin-bottom:12px !important;}
  h1.titel{font-size:22px; line-height:1.15;}
  .tourleiste{bottom:calc(6px + env(safe-area-inset-bottom)) !important; max-height:min(42dvh, 180px) !important;}
  .tourleiste[aria-label$="eingeklappt"]{left:auto !important; right:10px; max-width:340px;}
  .tourleiste .tour-titel{display:none;}
  .sheet-back{padding:8px max(12px, env(safe-area-inset-right)) 8px max(12px, env(safe-area-inset-left));}
  .sheet-back > .blatt{max-height:calc(100dvh - 16px - env(safe-area-inset-top) - env(safe-area-inset-bottom)); display:flex; flex-direction:column; overflow:hidden; padding-bottom:0;}
  .sheet-back > .blatt > div:first-child{flex:0 0 auto; padding:12px 18px !important;}
  .sheet-back > .blatt > div:nth-child(2){flex:1 1 auto; min-height:0; overflow-y:auto; padding:14px 18px !important; overscroll-behavior:contain;}
  [role="dialog"][aria-modal="true"]:has(> .blatt){max-height:none; overflow-y:auto; padding:8px max(12px, env(safe-area-inset-right)) 8px max(12px, env(safe-area-inset-left));}
  [role="dialog"][aria-modal="true"]:has(> .blatt) > .blatt{max-height:calc(100dvh - 16px - env(safe-area-inset-top) - env(safe-area-inset-bottom)); margin:auto; display:flex; flex-direction:column; overflow-y:auto;}
  main.bereich > [role="status"][style*="background"]{padding:6px 10px !important; margin-bottom:6px !important; font-size:12px !important; line-height:1.3 !important;}
  html:has(.m-tabs), html:has(.tabbar){scroll-padding-bottom:calc(76px + env(safe-area-inset-bottom));}
  html:has(.kopfblock){scroll-padding-top:calc(96px + env(safe-area-inset-top));}
  main.bereich > [role="status"], main.bereich > [role="alert"]{scroll-margin-top:calc(96px + env(safe-area-inset-top));}
  html[data-v4-app]:has(.kopfblock){scroll-padding-top:calc(112px + env(safe-area-inset-top));}
  :root[data-v4-app] main.bereich > :is([role="status"], [role="alert"], section, h2, h3){scroll-margin-top:calc(112px + env(safe-area-inset-top));}
  :root[data-v4-app] main.bereich :is([role="status"], [role="alert"], section, h2, h3, [data-vermerk], [data-befund], .karte > div, .karte > div > div){scroll-margin-top:calc(112px + env(safe-area-inset-top));}
}
@media (max-width: 1199px), (max-height: 500px) and (orientation: landscape){
  .sw-root:has(.lesefenster-stand) > div.nur-breit:first-child,
  .sw-root:has(> div.nur-breit:first-child + div > .pulsiert) > div.nur-breit:first-child{
    width:64px !important; border-right:1px solid var(--v4-line-soft);
  }
}
@media (max-width: 1024px) and (max-height: 500px) and (orientation: landscape){
  .tourleiste{bottom:calc(60px + env(safe-area-inset-bottom)) !important;}
}
/* W15 P1-1 (SURGE-W43): 844×390 Querformat / max-height: 500px — kompaktes Docking von div.tourleiste.noprint ohne Verdeckung
   rechtsbündiger Primäraktionen („Endgültig bestätigen“, „Ablehnen“) sowie ausreichender unterer Inhalts-/Scrollpuffer. */
@media (max-height: 500px){
  div.tourleiste.noprint{bottom:calc(6px + env(safe-area-inset-bottom)) !important; max-height:min(36dvh, 140px) !important;}
  div.tourleiste.noprint .tour-titel{display:none;}
  div.tourleiste.noprint[aria-label$="eingeklappt"]{width:fit-content; max-width:min(280px, calc(100vw - 20px));}
  div.tourleiste.noprint[aria-label$="eingeklappt"] > div:first-child{height:2px !important;}
  div.tourleiste.noprint[aria-label$="eingeklappt"] > div:nth-child(2){padding:2px 6px 2px 8px !important; gap:4px !important;}
  div.tourleiste.noprint[aria-label$="eingeklappt"] .btn{padding-inline:8px !important; font-size:12px !important;}
  html:has(.tourleiste:not([style*="display: none"])){scroll-padding-bottom:calc(164px + env(safe-area-inset-bottom));}
  .sw-root:has(.tourleiste:not([style*="display: none"])) .bereich,
  .sw-root:has(.tourleiste:not([style*="display: none"])) main.bereich{padding-bottom:calc(164px + env(safe-area-inset-bottom));}
  html:has(.tourleiste[aria-label$="eingeklappt"]:not([style*="display: none"])){scroll-padding-bottom:calc(80px + env(safe-area-inset-bottom));}
  .sw-root:has(.tourleiste[aria-label$="eingeklappt"]:not([style*="display: none"])) .bereich,
  .sw-root:has(.tourleiste[aria-label$="eingeklappt"]:not([style*="display: none"])) main.bereich{padding-bottom:calc(80px + env(safe-area-inset-bottom));}
}
@media (max-width: 1024px) and (max-height: 500px){
  div.tourleiste.noprint{bottom:calc(58px + env(safe-area-inset-bottom)) !important; max-height:min(34dvh, 136px) !important;}
  .sw-root:not(:has(.tc-shell[data-layout="rail"])) div.tourleiste.noprint[aria-label$="eingeklappt"]{
    left:max(10px, env(safe-area-inset-left)) !important; right:auto !important; margin:0 !important;}
  html:has(.tabbar):has(.tourleiste:not([style*="display: none"])){scroll-padding-bottom:calc(216px + env(safe-area-inset-bottom));}
  .sw-root:has(.tabbar):has(.tourleiste:not([style*="display: none"])) .bereich,
  .sw-root:has(.tabbar):has(.tourleiste:not([style*="display: none"])) main.bereich{padding-bottom:calc(216px + env(safe-area-inset-bottom));}
  html:has(.tabbar):has(.tourleiste[aria-label$="eingeklappt"]:not([style*="display: none"])){scroll-padding-bottom:calc(140px + env(safe-area-inset-bottom));}
  .sw-root:has(.tabbar):has(.tourleiste[aria-label$="eingeklappt"]:not([style*="display: none"])) .bereich,
  .sw-root:has(.tabbar):has(.tourleiste[aria-label$="eingeklappt"]:not([style*="display: none"])) main.bereich{padding-bottom:calc(140px + env(safe-area-inset-bottom));}
}

/* Tauschbörse: Token-gestützter Platzhalter wenn kein Dienst zugeordnet ist (CR-04-VIS) */
.tausch-platzhalter{display:inline-flex; align-items:center; justify-content:center; flex-shrink:0;
  border-radius:var(--v4-r-mittel); background:var(--v4-flaeche-still);
  border:1px solid var(--v4-line-soft); color:var(--v4-dim);}
.tausch-platzhalter.gross{width:40px; height:40px;}
.tausch-platzhalter.klein{width:36px; height:36px;}

/* Eingeklappte Tourleiste: auf sehr schmalen Bildschirmen abgeschnittenen Titel ausblenden (CR-04-VIS) */
@media (max-width: 420px){
  .tourleiste .tour-titel{display:none;}
}

/* Betreiber-Notwege: Innenabstand, Formularraster und kompaktes 2FA-Codefeld (B4, ohne Inline-Stile in betreiber-notwege.jsx) */
.notweg-status{margin:0; padding:14px var(--pad-x) 18px;}
.notweg-details > summary{cursor:pointer; padding:14px var(--pad-x); font-weight:550;}
.notweg-body{padding:16px var(--pad-x) 20px; display:grid; gap:18px;}
.notweg-body > p{margin:0; max-width:72ch; line-height:1.55;}
.notweg-abschnitt{display:grid; gap:12px;}
.notweg-abschnitt + .notweg-abschnitt{padding-top:18px; border-top:1px solid var(--v4-line-soft);}
.notweg-form{display:grid; gap:14px; justify-items:start;}
.notweg-form > *{width:100%; max-width:640px; min-width:0;}
.notweg-form > .btn{width:auto;}
.inp.notweg-code{width:100%; max-width:220px;}

/* W11-17 (ID 78/79): iOS-Safari-Auto-Zoom verhindern (font-size >= 16 px auf Eingabefeldern auch im Querformat, ohne .inp und auf Touch-Tablets <= 1199 px; Desktop mit feinem Zeiger bleibt unveraendert). */
@media (max-width: 560px), (max-height: 500px) and (orientation: landscape), (pointer: coarse) and (max-width: 1199px){
  :is(.inp:not([type="checkbox"]):not([type="radio"]):not([type="range"]), .sel, select, textarea, input:not([type="checkbox"]):not([type="radio"]):not([type="range"]):not([type="button"]):not([type="submit"]):not([type="reset"]):not([type="color"]):not([type="hidden"]):not([type="file"])){font-size:16px !important;}
}

/* W12c (F-06): Mitarbeiter-Telefonschale auf Desktop (>= 1024 px) mittig auf 720 px begrenzen; <= 1023 px unverändert. */
@media (min-width: 1024px){
  .m-schale{max-width:720px; margin-left:auto; margin-right:auto;}
  .m-tabs{max-width:720px; left:0; right:0; margin-left:auto; margin-right:auto;}
  .m-blatt{max-width:720px; left:0; right:0; margin-left:auto; margin-right:auto;}
}
`;
