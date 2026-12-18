/* ==========================================================================
   Grenze des Verlaufs für „Rückgängig“ (App.jsx, upd).

   Liegt bewusst nicht in src/app/aktionen/: dort steht je Datei genau eine
   Aktionsfabrik (WP-39, pruefungen/wp39-app-aufbau.test.js zählt jeden Export
   als Fabrik). Bis 2026-12-03 stand der Helfer in aktionen/stammdaten.js.
   ========================================================================== */

/* Ebenso Rechnungen der Betreiberkonsole: Der Server löscht keine (rechnungsausgang.mjs); „Rückgängig“ blockierte danach
   jedes Speichern. */
const neueRechnungen = (s, n) => Array.isArray(n.rechnungen) && n.rechnungen.length > (Array.isArray(s.rechnungen) ? s.rechnungen.length : 0);

/** E-11 (Betreiber 2026-12-03): Hat dieser Schritt Übergaben abgeschlossen oder ergänzt? Dann endet der Verlauf für
    „Rückgängig“ (App.jsx, upd): Eine abgeschlossene Übergabe ist unveränderlich, der Server weist das Zurückdrehen ab.
    M-8: ebenso das Dienstbuch (append-only; Korrektur als Berichtigung). */
export const uebergabenGeaendert = (s, n) => !!s && !!n && (neueRechnungen(s, n)
  || (Array.isArray(s.mandanten) && Array.isArray(n.mandanten)
    && n.mandanten.some((m, i) => !!m && !!s.mandanten[i]
      && (m.uebergaben !== s.mandanten[i].uebergaben || m.dienstbuch !== s.mandanten[i].dienstbuch))));
