/* Bewusste Abweichung von der Basis der Querschnittszeile (V4-3b): WCAG 1.4.12 — ui/diagramme.jsx bekommt an der Monatsachse des
   Balkendiagramms die Klasse balken-achse (Stil in v4/app-stil.js, nur unter 420 px). Sonst byte-gleich; genau einmal, sonst Fehler. */
export function ohneTextabstand1213(datei, text) {
  if (datei !== "src/ui/diagramme.jsx") return text;
  const neu = '<div className="balken-achse" style={{ display: "flex", gap: 3, marginTop: 8 }}>';
  if (text.split(neu).length !== 2) throw new Error("Textabstand-Nachtrag in ui/diagramme.jsx nicht genau einmal");
  return text.replace(neu, () => '<div style={{ display: "flex", gap: 3, marginTop: 8 }}>');
}
