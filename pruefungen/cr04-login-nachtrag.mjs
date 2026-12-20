/* ==========================================================================
   Bewusste Abweichung (CR-04-LOGIN-FIX): Gemeinsame zentrierte 430-px-Spalte
   (.c15-einstieg-schmal) für schmale Einstiegszustände, boxSizing/Zentrierung
   der Code-Anmeldekarte sowie Entfernung des doppelten Trennstrichs über dem
   Betreiberkonsole-Verweis in src/main.jsx.

   Nimmt exakt die CR-04-Stellen zurück (ohne Git), bevor ältere Nachträge
   (z. B. ohneCr12LegacyCss / ohneCrystalSchale) gegen ihre Basis prüfen.
   Schutzwirkung: Jede Stelle muss exakt einmal vorkommen, sonst Fehler.
   ========================================================================== */
export const NACHTRAG_CR04_LOGIN = Object.freeze({
  "src/main.jsx": Object.freeze([
    ["  const schmalEinstieg = verifizieren || kontoZuerst || (demos !== null && !(demos.length > 0 && !mitCode));\n\n  return (\n    <div className=\"c15-hintergrund\" style={SEITE}>\n      <div aria-hidden=\"true\" style={VERLAUF} />\n      <main style={{ width: \"min(680px, 100%)\", margin: \"0 auto\" }}>\n        <div className={schmalEinstieg ? \"c15-einstieg-schmal\" : undefined}>\n",
      "  return (\n    <div className=\"c15-hintergrund\" style={SEITE}>\n      <div aria-hidden=\"true\" style={VERLAUF} />\n      <main style={{ width: \"min(680px, 100%)\", margin: \"0 auto\" }}>\n"],
    ["            <div className=\"v4-karte\" style={{ ...GLAS_KARTE, padding: 32, maxWidth: 430, margin: \"0 auto\", boxSizing: \"border-box\" }}>",
      "            <div className=\"v4-karte\" style={{ ...GLAS_KARTE, padding: 32, maxWidth: 430 }}>"],
    ["        {!begruessung && !verifizieren && (\n          <div style={{ marginTop: 26 }}>",
      "        {!begruessung && !verifizieren && (\n          <div style={{ marginTop: 26, paddingTop: 20, borderTop: `1px solid ${C.line}` }}>"],
    ["        {fuss}\n        </div>\n      </main>",
      "        {fuss}\n      </main>"],
  ]),
});

export function ohneCr04Login(datei, text) {
  const stellen = NACHTRAG_CR04_LOGIN[datei];
  if (!stellen) return text;
  return stellen.reduce((t, [neu, alt]) => {
    if (t.split(neu).length !== 2) throw new Error(`CR-04-Login-Nachtrag in ${datei} nicht genau einmal`);
    return t.replace(neu, () => alt);
  }, text);
}
