/* ==========================================================================
   Bewusste Abweichung von den Basen der Byte-Pins (W185, W205): Kennzeichnung ungeprüfter Ist-Zeiten im
   Monatsabschluss (Betreiberentscheidung 14.12.2026, Nr. 6). Ein Import, eine Ableitung, ein Hinweisblock.
   Dazu App.jsx (V4-3b Querschnitt): zweites Textfeld im Ausgabefenster für die Begleitdatei, +1 Zeile, kein Inline-Stil.
   Die Rückrechnung nimmt genau diese Stellen wörtlich zurück (jede genau einmal, sonst Fehler).
   Prüfung des Inhalts: pruefungen/ist-ungeprueft-kennzeichnung.test.js, ist-ungeprueft-begleitdatei.test.js.
   ========================================================================== */
const NACHTRAG = Object.freeze({
  "src/App.jsx": [
    ["        {ausgabe && ausgabe.begleit && <textarea readOnly rows={8} value={ausgabe.begleit} aria-label=\"Begleitdatei: nicht geprüfte Ist-Zeiten\" onFocus={(e) => e.target.select()} className=\"inp\" />}\n", ""],
  ],
  "src/ansichten/monatsabschluss.jsx": [
    ["pauseAnwesenheitFaelle, ungepruefteIstZeiten }", "pauseAnwesenheitFaelle }"],
    ["  /* Entscheidung 14.12.2026 Nr. 6: Abschluss und Lohnexport übernehmen auch ungeprüfte Ist-Zeiten — sichtbar, nicht still. */\n"
      + "  const ungeprueft = ungepruefteIstZeiten(m, ym);\n", ""],
    ["      {ungeprueft && <div data-befund=\"ist-ungeprueft\" style={{ fontSize: 12.5, color: C.warn, marginTop: 4 }}>\n"
      + "        {ungeprueft.text} Abschluss und Lohnexport übernehmen sie unverändert; geprüft sind sie dadurch nicht.\n"
      + "        Die Tage je Person stehen im Blatt zum Gegenlesen (Lohnausgabe).</div>}\n", ""],
  ],
});

export function ohneUngeprueftKennzeichnung(datei, text) {
  return (NACHTRAG[datei] || []).reduce((t, [neu, alt]) => {
    if (t.split(neu).length !== 2) throw new Error(`Nachtrag ungeprüfte Ist-Zeiten in ${datei} nicht genau einmal: ${neu.slice(0, 60)}`);
    return t.replace(neu, () => alt);
  }, text);
}
