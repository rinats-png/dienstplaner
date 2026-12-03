/* ==========================================================================
   RAHMENSCHICHT — Kopf, Bereichspillen, Unterreiter und Telefon-Reiter nach der verbindlichen Designreferenz
   (design/referenz/, Betreiber 2026-12-03; Ansichten 00–46 hell und dunkel).

   App.jsx setzt diesen Text als letzten Teil von bauStyles(), nach gestaltStil, der V4-Schicht und geraeteStil. Er
   ändert nur die Anordnung und Gewichtung des Rahmens:
     - Kopfzeile ohne Trennlinie, Bereichspillen mittig in einer Kachel, aktiver Bereich gefüllt;
     - Suche, Rückgängig und Mitteilungen als runde Knöpfe;
     - Unterreiter als Textpillen, der aktive auf der Kachelfläche;
     - Telefon: schwebende Reiterleiste, aktiver Reiter gefüllt.

   Farben, Schrift und Radien legt Worker 4 fest (Tokens: Instrument Sans, Kachelradius 24, Grund/Kachel/Akzent). Bis
   dahin stehen hier nur vorhandene Variablen (--c-…, --v4-r-…, --r-…, --schatten-…) und benannte Platzhalter
   (RAHMEN_PLATZHALTER), die W4 auf seine Tokens umstellt — ohne diese Datei sonst anzufassen. Keine Literale.
   Geprüft in pruefungen/rahmen-navigation.test.js.
   ========================================================================== */

/** Platzhalter für W4: Name → vorhandene Variable (heutiger Wert). */
export const RAHMEN_PLATZHALTER = Object.freeze({
  /* Kachelfläche (Referenz: weiße bzw. tiefgrüne Kachel) — W4: Token „Kachel“ */
  "--rahmen-kachel": "var(--c-flaeche)",
  /* Aktive Pille und aktiver Telefon-Reiter: gefüllt in Schriftfarbe, Schrift in Flächenfarbe (hell: dunkel auf hell
     umgekehrt, dunkel: helle Pille) — W4: Token „Akzent“ bzw. eigenes Paar */
  "--rahmen-an-grund": "var(--c-text)",
  "--rahmen-an-schrift": "var(--c-flaeche)",
  /* Kachelradius (Referenz 24) — W4: neue Radiusstufe; heute die große Stufe */
  "--rahmen-r-kachel": "var(--v4-r-gross)",
});

const platzhalter = () => Object.entries(RAHMEN_PLATZHALTER).map(([k, v]) => `${k}:${v};`).join(" ");

export const rahmenStil = () => `
:root{ ${platzhalter()} }

/* ------------------------------ Kopfzeile ------------------------------- */
.kopfblock{border-bottom-color:transparent;}
@media (min-width: 1025px){
  .kopfleiste{padding:0 var(--luft); gap:10px;}
  /* Marke links und Leerraum rechts teilen sich den Platz: die Pillen stehen mittig. */
  .kopf-marke{flex:1 1 0;}
  .kopfleiste .suchknopf{width:40px; min-width:0; padding:0; justify-content:center; background:var(--rahmen-kachel);
    border-color:var(--c-line-soft);}
  .kopfleiste .suchknopf span, .kopfleiste .suchknopf kbd{display:none;}
}
.kopfleiste .ikn{background:var(--rahmen-kachel); border:1px solid var(--c-line-soft);}
.kopfleiste .ikn:hover{background:var(--c-flaeche-still);}

/* --------------------------- Bereichspillen ----------------------------- */
.bereiche{padding:5px; gap:2px; background:var(--rahmen-kachel); border-color:var(--c-line-soft);
  box-shadow:var(--schatten);}
.bpille{padding:0 16px; font-size:13.5px; color:var(--c-text);}
.bpille:hover{background:var(--c-flaeche-still);}
.bpille.on{background:var(--rahmen-an-grund); color:var(--rahmen-an-schrift); font-weight:620;}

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
`;
