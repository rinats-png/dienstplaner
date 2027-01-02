/* ==========================================================================
   Bewusste Abweichung von den Basen der Byte-Pins (V4-3b Betreiberkonsole): WP-21 Teil 7, Telefonfreigabe der Betreiberkonsole (17.12.2026).
   - src/ansichten/betreiberrechnungen.jsx: die Rechnungstabelle steht im benannten Scrollbereich statt in einem unbenannten `overflow-x: auto`,
     trägt die Klasse `raster-stapel` (App.jsx, Karten bis 480 px) und je Zelle ein `data-label`. Kein Radius, keine Farbe.
   - src/ansichten/mandantneuanlegen.jsx: die Zeile je Zugangscode bricht um und die Rollenbezeichnung behält mindestens 180 px (am Telefon blieben
     zwei bis drei Buchstaben); „Kopieren“ fängt die Absage der Zwischenablage ab (unbehandelte Zusage-Ablehnung).
   Die Rückrechnung nimmt genau diese Stellen wörtlich zurück (jede genau einmal, sonst Fehler).
   Prüfung des Inhalts: pruefungen/telefon-freigabe.test.js, Messung: pruefungen/browser/geraete-wp21-ablaeufe.mjs (Aufgaben tel-b-…).
   ========================================================================== */
const ZELLEN = ["Nummer", "Mandant", "Zeitraum", "Zugänge", "Netto", "USt", "Brutto", "Fällig", "Ausgabe"];
const NACHTRAG = Object.freeze({
  "src/ansichten/betreiberrechnungen.jsx": [
    ['import { Scrollbereich } from "../ui/scrollbereich.jsx";\n', ""],
    ['<Scrollbereich label="Rechnungsausgang, Tabelle der Rechnungen">\n            <table className="raster-stapel" style=', '<div style={{ overflowX: "auto" }}>\n            <table style='],
    ["</table></Scrollbereich>}", "</table></div>}"],
    ...ZELLEN.map((z) => [`<td data-label="${z}" style=`, "<td style="]),
  ],
  "src/ansichten/mandantneuanlegen.jsx": [
    ['style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: 16,', 'style={{ display: "flex", alignItems: "center", gap: 16,'],
    ['<div style={{ flex: "1 1 180px", minWidth: 0 }}>', "<div style={{ flex: 1, minWidth: 0 }}>"],
    ["try { navigator.clipboard.writeText(c.code).catch(() => { /* Zwischenablage nicht erlaubt: egal */ }); } catch { /* egal */ }", "try { navigator.clipboard.writeText(c.code); } catch { /* egal */ }"],
  ],
});

export function ohneTelefonTeil7(datei, text) {
  return (NACHTRAG[datei] || []).reduce((t, [neu, alt]) => {
    if (t.split(neu).length !== 2) throw new Error(`Nachtrag Telefon Teil 7 in ${datei} nicht genau einmal: ${neu.slice(0, 60)}`);
    return t.replace(neu, () => alt);
  }, text);
}
