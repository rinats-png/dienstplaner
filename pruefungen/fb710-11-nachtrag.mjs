/* ==========================================================================
   Bewusste Abweichung (FC-P2-FB710-11, 20.12.2026):
   - src/App.jsx:
     1) Issue #13: veralteter Kommentar „Unter drei Personen“ an KLEINGRUPPE_K (k=5)
        bzw. höherem a.mindestgruppe angeglichen (gleiche Zeilenzahl).
     2) FB7-11: <main> (und innerer Container in TabletNavigation) nutzen den
        lesbaren deutschen Ansichtstitel (aktNavLabel) im aria-label statt der
        internen View-ID (aktiveView); data-ansicht={aktiveView} bewahrt die
        CSS-Selektoren in src/tablet/tablet-module-betreiber.css.
     3) FB7-10: <nav className="tabbar"> erhält aria-label="Schnellnavigation",
        aria-current={aktiveView === id ? "page" : undefined} am aktiven Tab,
        .nurLeser-Badge-Text („ ungelesen, “) und Crystal-Token
        var(--v4-auf-akzent, var(--c-auf-akzent)) statt festem #fff.
   Netto +1 Zeile in src/App.jsx, -1 Farbliteral (#fff entfällt), 0 Formliterale,
   0 neue Inline-Stile. Jede Stelle muss exakt einmal vorkommen, sonst Fehler.
   Verhalten: pruefungen/fb710-11-a11y.test.js.
   ========================================================================== */
export const NACHTRAG_FB710_11 = Object.freeze({
  "src/App.jsx": Object.freeze([
    [
      " * Unter fünf Personen (k=5, bzw. höherem a.mindestgruppe) stehen keine Zahlen. Mit export.data als CSV — nur diese",
      " * Unter drei Personen stehen keine Zahlen. Mit export.data als CSV — nur diese",
    ],
    [
      '          <div className="bereich" id="inhalt" tabIndex={-1} data-ansicht={aktiveView} aria-label={`Ansicht ${aktNavLabel}`}>',
      '          <div className="bereich" id="inhalt" tabIndex={-1} aria-label={`Ansicht ${aktiveView}`}>',
    ],
    [
      '          <main className="bereich" id="inhalt" tabIndex={-1}\n            data-ansicht={aktiveView} aria-label={`Ansicht ${aktNavLabel}`}>',
      '          <main className="bereich" id="inhalt" tabIndex={-1}\n            aria-label={`Ansicht ${aktiveView}`}>',
    ],
    [
      '        <nav className="tabbar" aria-label="Schnellnavigation">\n'
        + '          {tabs.map(([id, label, glyph]) => (\n'
        + '            <button key={id} className={aktiveView === id ? "on" : ""}\n'
        + '              aria-current={aktiveView === id ? "page" : undefined} onClick={() => { setView(id); setDetail(null); }}>',
      '        <nav className="tabbar">\n'
        + '          {tabs.map(([id, label, glyph]) => (\n'
        + '            <button key={id} className={aktiveView === id ? "on" : ""} onClick={() => { setView(id); setDetail(null); }}>',
    ],
    [
      'borderRadius: "var(--v4-r-pille)", background: C.danger, color: "var(--v4-auf-akzent, var(--c-auf-akzent))", fontSize: 9.5, fontWeight: 700,\n'
        + '                display: "flex", alignItems: "center", justifyContent: "center", padding: "0 3px" }}>{ungelesen}<span className="nurLeser"> ungelesen, </span></span>}',
      'borderRadius: "var(--v4-r-pille)", background: C.danger, color: istDunkel() ? C.bg : "#fff", fontSize: 9.5, fontWeight: 700,\n'
        + '                display: "flex", alignItems: "center", justifyContent: "center", padding: "0 3px" }}>{ungelesen}</span>}',
    ],
  ]),
});

export function ohneFb71011(datei, text) {
  const stellen = NACHTRAG_FB710_11[datei];
  if (!stellen) return text;
  return stellen.reduce((t, [neu, alt]) => {
    if (t.split(neu).length !== 2) throw new Error(`FB7-10/11-Nachtrag in ${datei} nicht genau einmal: ${neu.slice(0, 60)}`);
    return t.replace(neu, () => alt);
  }, text);
}
