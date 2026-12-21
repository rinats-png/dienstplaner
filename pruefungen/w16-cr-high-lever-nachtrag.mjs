/* ==========================================================================
   Bewusste Abweichung (W16-B-SPEICHERLAGE-STICKY, 21.12.2026):
   - src/ansichten/speicherlage.jsx:
     1) geschütztes Leerzeichen vor „ein.“ in SPEICHERLAGE.stempelStand.text
        (verhindert Einzelwort-Waise „ein.“ auf Zeile 3),
     2) scrollMarginTop: "calc(var(--kopf-hoehe) + 108px)" am Alert-Container
        von NichtGespeichert (gegen Sticky-Header-Anschnitt beim Anker-Scroll),
     3) className="btn btn-sm btn-quiet" am Link „Uns schreiben“ (Pill-Optik
        und Abstand zu den Nachbarknöpfen).
   Nimmt exakt diese Stellen wörtlich zurück (jeweils genau einmal, sonst Fehler).
   Verhalten: pruefungen/w16-cr-high-lever.test.js.
   ========================================================================== */
const NACHTRAG = Object.freeze({
  "src/ansichten/speicherlage.jsx": Object.freeze([
    [
      '      + "Die Änderung ist nicht gespeichert. Lade den Bestand neu und trage sie dann noch einmal\\u00a0ein.",',
      '      + "Die Änderung ist nicht gespeichert. Lade den Bestand neu und trage sie dann noch einmal ein.",',
    ],
    [
      '    <div role="alert" style={{ padding: "16px 20px", borderRadius: "var(--v4-r-mittel)", marginBottom: 20,\n      scrollMarginTop: "calc(var(--kopf-hoehe) + 108px)",\n      background: C.dangerLight, border: `1px solid ${C.danger}44` }} ref={kasten} tabIndex={-1}>',
      '    <div role="alert" style={{ padding: "16px 20px", borderRadius: "var(--v4-r-mittel)", marginBottom: 20,\n      background: C.dangerLight, border: `1px solid ${C.danger}44` }} ref={kasten} tabIndex={-1}>',
    ],
    [
      '        {l.hilfe && <a className="btn btn-sm btn-quiet" href={hilfeVerweis({ betreff: "CENTRIC — Speichern schlägt fehl",',
      '        {l.hilfe && <a href={hilfeVerweis({ betreff: "CENTRIC — Speichern schlägt fehl",',
    ],
  ]),
});

export function ohneW16CrHighLever(datei, text) {
  return (NACHTRAG[datei] || []).reduce((t, [neu, alt]) => {
    if (t.split(neu).length !== 2) throw new Error(`Nachtrag W16-CR-HIGH-LEVER in ${datei} nicht genau einmal: ${neu.slice(0, 60)}`);
    return t.replace(neu, () => alt);
  }, text);
}
