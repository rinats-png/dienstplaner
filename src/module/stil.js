/* ==========================================================================
   STILSCHICHT DER BRANCHENMODULE (W7, 2026-12-03, Befund W7-2)

   Die Moduloberflächen (kern.jsx, *-pflege.js, arbeitsplatz.js) bauen ihre
   Masken aus schlichten Elementen ohne Klassen der App. Ohne diese Schicht
   erschienen sie als Systemknöpfe und -felder mit Rahmen in Textfarbe — ein
   Bruch zur Designreferenz (Kachel, Pillenknopf, Feld mit Steuerrand).

   Diese Schicht gilt NUR in der Region „Branchenmodule“ der Anwendung
   (html[data-v4-app] section[aria-label="Branchenmodule"]) und nutzt
   ausschließlich die Tokens var(--v4-…) — keine eigenen Farben, Radien oder
   Abstände. Elemente mit eigener Klasse (etwa .btn) bleiben unberührt.
   Rahmen der Oberflächen tragen ihren Stil inline (border … currentColor,
   Radius-Token klein): hier nur Randfarbe (Vorrang nötig) und Fläche.
   Fachlogik, Rollen, Namen und Attribute ändern sich nicht.
   Eingehängt beim Laden von ./index.js (genau einmal, idempotent).
   ========================================================================== */

export const MODUL_STIL_ID = "centric-modul-stil";

const B = 'html[data-v4-app] section[aria-label="Branchenmodule"]';
const FELD = `${B} :is(input:not([type="checkbox"]):not([type="radio"]), select, textarea):not([class])`;
/* Rahmen: inline „border: 1px solid currentColor“ mit Radius-Token klein (alle Rahmen in src/module; Chromium schreibt currentColor
   im Stilattribut nicht aus, darum das Radius-Token als Merkmal). */
const RAHMEN = `${B} [style*="border-radius: var(--v4-r-klein)"]`;
const KNOPF = `${B} button:not([class])`;

export const MODUL_STIL = `
/* Region als Kachel der Designreferenz */
${B}{background:var(--v4-flaeche); color:var(--v4-text); border:1px solid var(--v4-line);
  border-radius:var(--v4-r-kachel); box-shadow:var(--v4-schatten); padding:var(--v4-abstand-5); box-sizing:border-box;
  overflow-wrap:anywhere; max-width:100%; min-width:0;}
${B} section, ${B} article, ${B} fieldset{min-width:0; max-width:100%; box-sizing:border-box;}
${B} dl, ${B} dt, ${B} dd{min-width:0; max-width:100%; box-sizing:border-box; overflow-wrap:anywhere;}
${B} fieldset{border:1px solid var(--v4-line); border-radius:var(--v4-r-klein); box-shadow:none;}
${B} table{max-width:100%;}
${B} table{border-collapse:collapse;}
${B} th, ${B} td{border-bottom:1px solid var(--v4-line); box-shadow:none;}
/* Rahmen der Modulzeilen und Oberflächen: weiche Linie ohne verschachtelte Doppelkanten oder Schatten */
${RAHMEN}{border-color:var(--v4-line) !important; background:var(--v4-flaeche-still); box-shadow:none;}
${RAHMEN} ${RAHMEN.slice(B.length + 1)}{background:var(--v4-flaeche); border-color:var(--v4-line-soft) !important; box-shadow:none;}
/* Knöpfe: Pille, sekundär (Steuerrand), Mindestziel; in Grid-Containern nicht über die volle Breite strecken (VISB7-F07) */
${KNOPF}{display:inline-flex; align-items:center; justify-content:center; justify-self:start; gap:var(--v4-abstand-2);
  min-height:var(--v4-ziel); padding:0 var(--v4-abstand-4); border-radius:var(--v4-r-pille);
  border:1px solid var(--v4-steuer); background:var(--v4-flaeche); color:var(--v4-text);
  font-family:inherit; font-size:var(--v4-schrift-text); font-weight:600; cursor:pointer; max-width:100%; white-space:normal; text-align:center;}
${KNOPF}:hover:not(:disabled){background:var(--v4-accent-light);}
${KNOPF}:disabled{cursor:not-allowed; background:var(--v4-flaeche-still); color:var(--v4-aus); border-color:var(--v4-line);}
${KNOPF}:focus-visible{outline:var(--v4-fokus-breite) solid var(--v4-focus); outline-offset:var(--v4-fokus-abstand);}
/* Eingabe- und Auswahlfelder: Steuerrand (>= 3:1), Feldradius */
${FELD}{min-height:var(--v4-ziel); padding:0 var(--v4-abstand-3); border:1px solid var(--v4-steuer);
  border-radius:var(--v4-r-mittel); background:var(--v4-flaeche); color:var(--v4-text);
  font-family:inherit; font-size:var(--v4-schrift-text); box-sizing:border-box; max-width:100%; min-width:0;}
${B} textarea:not([class]){padding:var(--v4-abstand-2) var(--v4-abstand-3);}
${FELD}:focus-visible{outline:var(--v4-fokus-breite) solid var(--v4-focus); outline-offset:var(--v4-fokus-abstand);}
${FELD}:disabled{background:var(--v4-flaeche-still); color:var(--v4-aus);}
${B} input[type="checkbox"], ${B} input[type="radio"]{accent-color:var(--v4-accent);}
`;

/** Hängt die Schicht einmal in das Dokument ein (ohne Dokument, etwa beim Rendern im Test: nichts). @param {any} doc */
export function modulStilEinhaengen(doc) {
  if (!doc || !doc.head || typeof doc.createElement !== "function" || doc.getElementById(MODUL_STIL_ID)) return;
  const st = doc.createElement("style");
  st.id = MODUL_STIL_ID;
  st.textContent = MODUL_STIL;
  doc.head.appendChild(st);
}
