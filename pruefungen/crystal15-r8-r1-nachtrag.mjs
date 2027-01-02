/* CRYSTAL-R8 Integrationsrunde 1 (20.12.2026): Genau umkehrbare Rückrechnung für
   die dokumentierten W12- (A11y-/320px-Härtung) und R2- (Crystal-Formen) Änderungen
   an Dateien der Zeile Querschnitt/Bausteine.
   Keine Form- oder Farbliterale; jede Stelle wird wörtlich genau einmal zurückgenommen. */

const ERSATZ = Object.freeze({
  "src/App.jsx": Object.freeze([
    [
      `  const meldeTimerRef = useRef(null);
  useEffect(() => () => { if (meldeTimerRef.current) clearTimeout(meldeTimerRef.current); }, []);
  const melde = useCallback((t, schritt) => {
    genannterSchritt.current = schritt;
    setHinweis(t);
    setMeldeNr((n) => n + 1);
    if (meldeTimerRef.current) clearTimeout(meldeTimerRef.current);
    meldeTimerRef.current = setTimeout(() => { meldeTimerRef.current = null; setHinweis(null); }, 3000);
  }, []);`,
      `  const melde = useCallback((t, schritt) => { genannterSchritt.current = schritt; setHinweis(t); setMeldeNr((n) => n + 1); setTimeout(() => setHinweis(null), 3000); }, []);`,
    ],
  ]),
  "src/ansichten/hilfe-frage.jsx": Object.freeze([
    [
      '          <div style={{ flex: "1 1 180px", minWidth: 0 }}>',
      '          <div style={{ flex: 1, minWidth: 220 }}>',
    ],
    [
      '          <Btn kind="primary" type="submit" disabled={zustand === "laedt"} aria-busy={zustand === "laedt" ? "true" : undefined}>{HILFE_TEXTE.knopf}</Btn>',
      '          <Btn kind="primary" type="submit" disabled={zustand === "laedt"}>{HILFE_TEXTE.knopf}</Btn>',
    ],
  ]),
  "src/ansichten/hilfe.jsx": Object.freeze([
    [
      '      <div style={{ flex: "1 1 200px", minWidth: 0 }}>',
      '      <div style={{ flex: 1, minWidth: 220 }}>',
    ],
    [
      '        ? <a href={href} className="btn btn-primary btn-sm" style={{ textDecoration: "none", display: "inline-flex", alignItems: "center" }}>{knopf}</a>\n        : <Btn type="button" size="sm" onClick={aufKlick}>{knopf}</Btn>}',
      '        ? <a href={href} style={{ textDecoration: "none" }}>\n            <Btn size="sm" kind="primary">{knopf}</Btn></a>\n        : <Btn size="sm" onClick={aufKlick}>{knopf}</Btn>}',
    ],
    [
      '                E-Mail: <a href={`mailto:${HILFE_MAIL}`} style={{ color: C.accent, overflowWrap: "anywhere" }}>{HILFE_MAIL}</a>',
      '                E-Mail: <a href={`mailto:${HILFE_MAIL}`} style={{ color: C.accent }}>{HILFE_MAIL}</a>',
    ],
    [
      '                  style={{ color: C.accent, overflowWrap: "anywhere" }}>{HILFE_TELEFON}</a></>}',
      '                  style={{ color: C.accent }}>{HILFE_TELEFON}</a></>}',
    ],
  ]),
  "src/ansichten/handbuch.jsx": Object.freeze([
    [
      '      <Card style={{ padding: "var(--pad-y, 20px) var(--pad-x, 20px)", marginBottom: 16 }}>',
      '      <Card style={{ padding: 26, marginBottom: 16 }}>',
    ],
    [
      '              marginTop: 2, border: `1.5px solid ${ok ? C.ok : C.steuer}`, boxSizing: "border-box",',
      '              marginTop: 2, border: `1.5px solid ${ok ? C.ok : C.steuer}`,',
    ],
    [
      '          ? <Leer titel="Nichts gefunden" text="Versuch einen anderen Begriff — etwa „Ruhezeit“, „Urlaub“ oder „Zuschlag“."\n              aktion={<Btn size="sm" onClick={() => setSuche("")}>Suche zurücksetzen</Btn>} />',
      '          ? <Leer titel="Nichts gefunden" text="Versuch einen anderen Begriff — etwa „Ruhezeit“, „Urlaub“ oder „Zuschlag“." />',
    ],
    [
      '          <div style={{ minWidth: 0 }}>\n            {k && (<>',
      '          <div>\n            {k && (<>',
    ],
    [
      '              <div style={{ display: "flex", justifyContent: "space-between", flexWrap: "wrap", gap: 10, marginTop: 24 }}>',
      '              <div style={{ display: "flex", justifyContent: "space-between", marginTop: 24 }}>',
    ],
  ]),
  "src/ansichten/tourleiste.jsx": Object.freeze([
    [
      '  const jetzt = kapitel.find((k) => k && st.idx >= k.von && st.idx <= k.bis) || kapitel[0];',
      '  const jetzt = kapitel.find((k) => st.idx >= k.von && st.idx <= k.bis) || kapitel[0];',
    ],
  ]),
  "src/gestalt/rahmen.jsx": Object.freeze([
    [
      'import { leistenKnopfText } from "../app/leistenzustand.js";\nimport "../crystal15/crystal-formen.css";',
      'import { leistenKnopfText } from "../app/leistenzustand.js";',
    ],
    [
      '    <nav className="bereiche c15f-nav-leiste" aria-label="Bereiche">',
      '    <nav className="bereiche" aria-label="Bereiche">',
    ],
    [
      '          <button key={b.id} type="button" className={`c15f-nav-eintrag bpille${aktiv ? " on" : ""}`}',
      '          <button key={b.id} type="button" className={`bpille${aktiv ? " on" : ""}`}',
    ],
  ]),
});

export function ohneCrystal15R8R1(datei, text) {
  const stellen = ERSATZ[datei];
  if (!stellen) return text;
  return stellen.reduce((t, [neu, alt], i) => {
    if (t.split(neu).length !== 2) {
      throw new Error(`Crystal15-R8-R1-Nachtrag in ${datei} (Stelle ${i + 1}) nicht genau einmal`);
    }
    return t.replace(neu, () => alt);
  }, text);
}
