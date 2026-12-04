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
.unterleiste{height:calc(var(--unter-hoehe) + 4px);}
.unterleiste nav{gap:4px; align-items:center; padding-left:calc(var(--luft) - 14px);}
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
html:has(.kopfblock){scroll-padding-top:calc(var(--kopf-hoehe) + var(--unter-hoehe) + 12px);}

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
