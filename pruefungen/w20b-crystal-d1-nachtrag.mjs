/* ==========================================================================
   Bewusste Abweichung (W20B-CRYSTAL-D1, 21.12.2026):
   - src/ansichten/speicherlage.jsx (dlg-uebernahme-rest):
     wickelt <Sheet> in UebernahmeRest in <BlattHinweis.Provider value={null}>,
     damit die <NichtGespeichert>-Leiste im Blatt nicht doppelt erscheint
     (0 neue Inline-Stile, 0 neue ARIA-/Feldattribute).
   - src/betreiber-2fa.jsx (zug-2fa-schritte-1-4):
     ZBtn:disabled nutzt neutrale Crystal-1.5-Tokens (--v4-line,
     --v4-flaeche-still, --v4-dim, opacity: 1) statt opacity: 0.55 auf Akzent.
   Nimmt exakt diese Stellen wörtlich zurück (jeweils genau einmal, sonst Fehler).
   ========================================================================== */
const NACHTRAG = Object.freeze({
  "src/ansichten/speicherlage.jsx": Object.freeze([
    Object.freeze([
      'import { blattStapel, BLATT_ZU, Sheet, BlattHinweis } from "../ui/leisten.jsx";',
      'import { blattStapel, BLATT_ZU, Sheet } from "../ui/leisten.jsx";',
    ]),
    Object.freeze([
      '    <BlattHinweis.Provider value={null}>\n    <Sheet open nurKnopf onClose={onSchliessen} titel="Nicht übernommen" width={560}>',
      '    <Sheet open nurKnopf onClose={onSchliessen} titel="Nicht übernommen" width={560}>',
    ]),
    Object.freeze([
      '    </Sheet>\n    </BlattHinweis.Provider>);',
      '    </Sheet>);',
    ]),
  ]),
  "src/betreiber-2fa.jsx": Object.freeze([
    Object.freeze([
      [
        '  const aus = !!p.disabled;',
        '  return <button type={type} {...p} style={{ padding: "9px 16px", minHeight: 44, fontSize: 14, fontWeight: 600, borderRadius: "var(--v4-r-pille)", fontFamily: "inherit",',
        '    cursor: aus ? "default" : "pointer",',
        '    border: aus ? `1px solid var(--v4-line, ${F.line})` : primaer ? "none" : `1px solid var(--v4-steuer, ${F.line})`,',
        '    background: aus ? `var(--v4-flaeche-still, ${F.flaecheStill || F.bg})` : primaer ? `var(--v4-accent, ${F.accent})` : `var(--v4-flaeche-still, transparent)`,',
        '    color: aus ? `var(--v4-dim, ${F.dim})` : primaer ? `var(--v4-auf-akzent, ${F.aufAkzent})` : `var(--v4-text, ${F.text})`,',
        '    opacity: 1 }}>{children}</button>;',
      ].join("\n"),
      [
        '  return <button type={type} {...p} style={{ padding: "9px 16px", minHeight: 44, fontSize: 14, fontWeight: 600, borderRadius: "var(--v4-r-pille)", fontFamily: "inherit",',
        '    cursor: p.disabled ? "default" : "pointer", border: primaer ? "none" : `1px solid var(--v4-steuer, ${F.line})`,',
        '    background: primaer ? `var(--v4-accent, ${F.accent})` : `var(--v4-flaeche-still, transparent)`, color: primaer ? `var(--v4-auf-akzent, ${F.aufAkzent})` : `var(--v4-text, ${F.text})`, opacity: p.disabled ? 0.55 : 1 }}>{children}</button>;',
      ].join("\n"),
    ]),
  ]),
});

export function ohneW20bCrystalD1(datei, text) {
  return (NACHTRAG[datei] || []).reduce((t, [neu, alt]) => {
    if (t.split(neu).length !== 2) throw new Error(`Nachtrag W20B-CRYSTAL-D1 in ${datei} nicht genau einmal: ${neu.slice(0, 60)}`);
    return t.replace(neu, () => alt);
  }, text);
}
