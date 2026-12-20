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
.bpille{padding:0 16px; font-size:13.5px; color:var(--c-text);}
.bpille:hover{background:var(--c-flaeche-still);}
.bpille.on{background:var(--rahmen-an-grund); color:var(--rahmen-an-schrift); font-weight:620;}
/* Zähler an der Pille wie in der Referenz (.hauptnav .zahl: --krit, Schrift in Kachelfarbe) */
.bpille .bzahl{background:var(--v4-danger, var(--c-danger)); color:var(--v4-flaeche, var(--c-flaeche));}

/* ----------------------------- Unterreiter ------------------------------ */
.unterleiste{height:auto; min-height:calc(var(--unter-hoehe) + 4px); padding-block:4px;}
.unterleiste nav{gap:4px; row-gap:4px; align-items:center; flex-wrap:wrap; overflow-x:visible; padding-left:calc(var(--luft) - 14px); padding-right:var(--luft); -webkit-mask-image:none; mask-image:none;}
.utab{height:36px; padding:0 14px; border-bottom:0; border-radius:var(--r-pille); font-size:13px; font-weight:500;}
.utab.on{background:var(--rahmen-kachel); color:var(--c-text); box-shadow:var(--schatten);}

/* --------------------------- Telefon-Reiter ----------------------------- */
.m-tabs{left:12px; right:12px; bottom:calc(10px + env(safe-area-inset-bottom)); height:auto; padding:6px;
  border:1px solid var(--c-line); border-radius:var(--rahmen-r-kachel); box-shadow:var(--schatten-hoch);}
.m-tabs button.on{background:var(--rahmen-an-grund); color:var(--rahmen-an-schrift); box-shadow:none;}
.m-schale{padding-bottom:calc(72px + 40px + env(safe-area-inset-bottom));}
html:has(.m-tabs){scroll-padding-bottom:calc(100px + env(safe-area-inset-bottom));}
/* W35 (WCAG 2.4.11): Fokus per Tab nicht unter dem klebenden Kopfblock (Kopfzeile und Unterleiste); der Browser rollt das
   Fokusziel mit diesem Abstand ins Bild (gemessen: Planzellen im Personaleinsatz bei 320/390 px, „Monatsplan öffnen“ bei 1440 px). */
html:has(.kopfblock){scroll-padding-top:calc(var(--kopf-hoehe) + 96px);}
html:has(.m-kopf){scroll-padding-top:76px;}

/* ============================ Crystal 1.5: Schale ============================
   Nur Struktur und Variablen (--c15-…, --v4-…, --sl-…); kein Farbwert. Beide Varianten (Crystal Light = hell, Midnight
   Amber = dunkel) laufen durch dieselben Regeln. */

/* Hintergrund: der feste Crystal-Grund hinter dem Glas ersetzt den Verlauf der Titelzone. Die Regeln stehen hier, weil
   .sw-root (App.jsx) background als Kurzschreibweise setzt und die Klasse allein es nicht überstimmt. */
.sw-root.c15-hintergrund{min-height:100vh; background-color:var(--v4-bg); background-image:var(--c15-grund);
  background-attachment:scroll; background-position:center top; background-repeat:no-repeat; background-size:cover;}
.c15-hintergrund .inhalt::before, .c15-hintergrund .m-schale::before{display:none;}
/* Erhöhter Kontrast, reduzierte Transparenz, Windows-Kontrastfarben, Druck: ruhiger Grund ohne Bild. */
.sw-root.c15-hintergrund.feldmodus{background-image:none;}
@media (prefers-reduced-transparency: reduce), (prefers-contrast: more){ .sw-root.c15-hintergrund{background-image:none;} }
@media (forced-colors: active){ .sw-root.c15-hintergrund{background-image:none; background-color:Canvas;} }
@media print{ .sw-root.c15-hintergrund{background:none;} }

/* Kopf- und Tableisten: Crystal-Fläche (--c15-kopf, gerichteter Verlauf --c15-kopf-flaeche) und -Weichzeichner statt eines
   schweren 0,85-Deckbalkens. Der Kopf bleibt am Seitenanfang durchsichtig und trägt das Glas beim Scrollen (gestalt/stil.js, W110). */
.kopfblock, .m-tabs, .tabbar, .m-kopf{--c-kopf-grund:var(--c15-kopf);}
.kopfblock.c15-kopf, .m-tabs, .tabbar, .m-kopf{-webkit-backdrop-filter:var(--c15-filter); backdrop-filter:var(--c15-filter);}
@media screen and (forced-colors: none){
  @supports ((backdrop-filter: blur(1px)) or (-webkit-backdrop-filter: blur(1px))){
    .sw-root:not(.feldmodus) .kopfblock.c15-kopf{background-color:transparent; background-image:var(--c15-kopf-flaeche);}
    .sw-root:not(.feldmodus) .seitenleiste{background-color:transparent; background-image:var(--c15-leiste);
      border-color:var(--c15-licht); box-shadow:var(--c15-leiste-kante);
      -webkit-backdrop-filter:var(--c15-filter); backdrop-filter:var(--c15-filter);}
    :root[data-v4-app] .sw-root:not(.feldmodus) [role="status"][style*="background"]{background-color:transparent !important;
      background-image:linear-gradient(135deg, color-mix(in srgb, var(--v4-warn) 18%, transparent), color-mix(in srgb, var(--v4-warn-light) 34%, transparent)), var(--c15-glas-stark);
      border-color:color-mix(in srgb, var(--v4-warn) 55%, var(--c15-licht));}
  }
}
/* Opake Rückfälle: Erhöhter Kontrast (feldmodus), reduzierte Transparenz, mehr Kontrast, Windows-Kontrastfarben, kein backdrop-filter. */
.feldmodus .kopfblock, .feldmodus .m-tabs, .feldmodus .tabbar, .feldmodus .m-kopf{--c-kopf-grund:var(--v4-bg);
  background-image:none; -webkit-backdrop-filter:none; backdrop-filter:none;}
.feldmodus .seitenleiste{background-image:none; -webkit-backdrop-filter:none; backdrop-filter:none;}
@media (prefers-reduced-transparency: reduce), (prefers-contrast: more){
  .kopfblock, .m-tabs, .tabbar, .m-kopf{--c-kopf-grund:var(--v4-glas-grund); background-image:none; -webkit-backdrop-filter:none; backdrop-filter:none;}
  .seitenleiste{background-image:none; -webkit-backdrop-filter:none; backdrop-filter:none;}
}
@media (forced-colors: active){
  .kopfblock, .m-tabs, .tabbar, .m-kopf{--c-kopf-grund:Canvas; background-image:none; -webkit-backdrop-filter:none; backdrop-filter:none;}
  .seitenleiste{background-image:none; -webkit-backdrop-filter:none; backdrop-filter:none;}
  .kopfblock{border-bottom:1px solid CanvasText;}
}
@supports not ((backdrop-filter: blur(1px)) or (-webkit-backdrop-filter: blur(1px))){
  .kopfblock, .m-tabs, .tabbar, .m-kopf{--c-kopf-grund:var(--v4-glas-grund); background-image:none;}
  .seitenleiste{background-image:none;}
}

/* Die Marke (C mit Punkt, marke.jsx): In der Seitenleiste (dunkel in beiden Varianten) trägt sie einen feinen Rand (kante),
   damit sich das dunkle Quadrat abhebt (ohne Rand 1,2:1 gegen die Leiste). In der Kopfzeile braucht es ihn nicht: hell steht
   das dunkle Quadrat auf hellem Grund, dunkel zeigt der Seitenkopf das helle Quadrat mit dunklem C (start-stil.js, E-12).
   Die Markenfarben und die Form bleiben fest; der Rand folgt der Form im SVG. */
.marke-ring{fill:none; stroke:var(--marke-kante, transparent); stroke-width:4;}
.seitenleiste{--marke-kante:var(--sl-schrift-leise);}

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
/* Ab 1025 px steht die Seitenleiste fest links (Bereiche, einmal; die Ansichten stehen in der Unterleiste der Kopfzeile).
   Der Knopf der Kopfzeile klappt sie ein (72 px, nur Symbole) und aus (--sidebar-breite). Darunter bleibt sie die
   Schublade (App.jsx, ui/geraete.js). Der Zustand liegt nur auf diesem Gerät (app/leistenzustand.js). */
@media (min-width: 1025px){
  .sw-root{--leiste-b:var(--sidebar-breite); --leiste-rand:12px;}
  .sw-root.leiste-zu{--leiste-b:72px;}
  html[data-v4-app] .sw-root .seitenleiste{display:flex; top:var(--leiste-rand); left:var(--leiste-rand); bottom:var(--leiste-rand);
    width:var(--leiste-b); z-index:40; border:var(--c15-kantenbreite) solid var(--c15-licht); border-radius:var(--rahmen-r-kachel);
    box-shadow:var(--c15-leiste-kante); overflow:hidden;
    transition:width .2s var(--v4-kurve), transform .24s cubic-bezier(.4,0,.2,1), visibility 0s;}
  .sw-root .inhalt{margin-left:calc(var(--leiste-b) + 2 * var(--leiste-rand)); transition:margin-left .2s var(--v4-kurve);}
  .sw-root .inhalt .kopfblock.c15-kopf{margin-left:6px; border-bottom-color:transparent;}
  /* Fokusmodus: Navigation ganz weg, auch aus Tastaturreihenfolge und Vorlesesoftware. */
  .sw-root.fokus .inhalt{margin-left:0;}
  .sw-root.fokus .seitenleiste{transform:translateX(calc(-100% - 2 * var(--leiste-rand))); visibility:hidden;
    transition:transform .24s cubic-bezier(.4,0,.2,1), visibility 0s linear .24s;}
  .sw-root.fokus .leiste-knopf{display:none;}
  .seitenleiste .snav{padding:14px 12px 20px;}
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
  html[data-v4-app] .leiste-zu .seitenleiste .bereiche .bpille{width:48px; min-height:48px; padding:0; justify-content:center; margin:0 auto;}
  .leiste-zu .seitenleiste .bereiche .bpille .bname{position:absolute; width:1px; height:1px; padding:0; margin:-1px; overflow:hidden;
    clip:rect(0,0,0,0); white-space:nowrap; border:0;}
  /* Abzeichen in der oberen rechten Ecke der Pille, klein und außerhalb des Symbols (Symbol 18 px mittig, Pille 48 px). */
  .leiste-zu .seitenleiste .bereiche .bpille .bzahl{position:absolute; top:-3px; right:-5px; margin:0; min-width:16px; height:16px;
    font-size:10px; line-height:16px; padding:0 4px; pointer-events:none;}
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
`;
