/* ==========================================================================
   Bewusste Abweichung (W12-FIX-DESKTOP-UX / DESKTOP F-04):
   - src/ansichten/anmeldung.jsx: <select aria-label="Betrieb auswählen">
     von width: "min(280px, 100%)" auf width: "min(420px, 100%)" erweitert,
     damit lange Betriebsnamen („Demo-Klinik Beispielstadt (Synthetisch)“)
     nicht abgeschnitten werden (bei 320px weiter maxWidth: "100%").
   Nimmt exakt diese Stelle wörtlich zurück (genau einmal, sonst Fehler).
   Verhalten: pruefungen/w12-fix-desktop-ux.test.js.
   ========================================================================== */
const NACHTRAG = Object.freeze({
  "src/ansichten/anmeldung.jsx": [
    [
      '<Sel aria-label="Betrieb auswählen" value={m.id} onChange={(e) => setMid(e.target.value)} style={{ width: "min(420px, 100%)", maxWidth: "100%" }}>',
      '<Sel aria-label="Betrieb auswählen" value={m.id} onChange={(e) => setMid(e.target.value)} style={{ width: "min(280px, 100%)", maxWidth: "100%" }}>',
    ],
  ],
});

export function ohneW12DesktopUx(datei, text) {
  return (NACHTRAG[datei] || []).reduce((t, [neu, alt]) => {
    if (t.split(neu).length !== 2) throw new Error(`Nachtrag W12-DESKTOP-UX in ${datei} nicht genau einmal: ${neu.slice(0, 60)}`);
    return t.replace(neu, () => alt);
  }, text);
}
