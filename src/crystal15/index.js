/* Crystal 1.5 — Einstieg des Designsystems (Paket „Designsystem“). Wer die Klassen .c15-… ohne die React-Bausteine
   nutzt, importiert diese Datei einmal (main.jsx: `import "./crystal15/index.js";`); die Bausteine (Glas.jsx) laden
   crystal.css selbst. */
import "./crystal.css";
import "./arbeitsflaechen.css";
import "../tablet/tablet-crystal.css";
import "../tablet/tablet-monatsplan.css";
import "../tablet/tablet-kernansichten.css";
import "../tablet/tablet-module-betreiber.css";
export { reflexNr } from "./reflex.js";
export { Glas, Hintergrund, Kopf, Knopf, Titel, Zahl } from "./Glas.jsx";
