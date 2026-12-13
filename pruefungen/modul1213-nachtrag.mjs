/* ==========================================================================
   Bewusste Abweichung von gepinnten Moduldateien (Durchgang der Branchenmodule, 13.12.2026). Nur Texte, Zeilenzahl unverändert:
   - kern.jsx: „wirkt aber nicht“ nennt das benötigte Modul;
   - bereichsplan.jsx: Mehrzahl und Artikel je Begriff („Wachabteilungen“, „zu einer Wachabteilung“ statt „Wachabteilunge“, „zu einem“);
   - bereitschaftsdienst.jsx: Stunden mit Dezimalkomma.
   Die Rückrechnung nimmt genau diese Zeilen wörtlich zurück (jede genau einmal, sonst Fehler).
   Verhalten: pruefungen/modul-durchgang-1213.test.js.
   ========================================================================== */
const NACHTRAG = Object.freeze({
  "src/module/kern.jsx": [
    ["      <p style={{ margin: \"4px 0 0\" }}>Stand: <strong>{ZUSTAND[zustand]}</strong>{zustand === \"abhaengigkeit-fehlt\" && ` (benötigt: ${mod.abhaengigVon.map((id) => `„${(liste.find((x) => x.id === id) || { name: id }).name}“`).join(\", \")})`}",
      "      <p style={{ margin: \"4px 0 0\" }}>Stand: <strong>{ZUSTAND[zustand]}</strong>"]
  ],
  "src/module/bereichsplan.jsx": [
    ["const BEGRIFF = { rettung: [\"Rettungsmittel\", \"Rettungsmittel\", \"einem\"], feuerwehr: [\"Wachabteilung\", \"Wachabteilungen\", \"einer\"] };",
      "const BEGRIFF = { rettung: \"Rettungsmittel\", feuerwehr: \"Wachabteilung\", pflege: \"Bereich\", klinik: \"Bereich\" };"],
    ["  const [wort, mehrzahl, einem] = BEGRIFF[m && m.branche] || [\"Bereich\", \"Bereiche\", \"einem\"];",
      "  const wort = BEGRIFF[m && m.branche] || \"Bereich\";"],
    ["    <section aria-label={`${mehrzahl} am ${datum}`} style={{ display: \"grid\", gap: 10, maxWidth: \"100%\" }}>",
      "    <section aria-label={`${wort}e am ${datum}`} style={{ display: \"grid\", gap: 10, maxWidth: \"100%\" }}>"],
    ["        <p style={{ margin: 0 }}>Noch nicht zugeordnet: {lage.nichtZugeordnet.map(name).join(\", \")} (nicht zugeordnet zu {einem} {wort}).</p>)}",
      "        <p style={{ margin: 0 }}>Noch nicht zugeordnet: {lage.nichtZugeordnet.map(name).join(\", \")} (nicht zugeordnet zu einem {wort}).</p>)}"]
  ],
  "src/module/bereitschaftsdienst.jsx": [
    ["const stunden = (min) => `${(Math.round(min / 6) / 10).toLocaleString(\"de-DE\")} h`;",
      "const stunden = (min) => `${Math.round(min / 6) / 10} h`;"]
  ],
});

export function ohneModul1213(datei, text) {
  return (NACHTRAG[datei] || []).reduce((t, [neu, alt]) => {
    if (t.split(neu).length !== 2) throw new Error(`Nachtrag 13.12. in ${datei} nicht genau einmal: ${neu.slice(0, 60)}`);
    return t.replace(neu, () => alt);
  }, text);
}
