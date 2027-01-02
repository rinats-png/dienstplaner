/* ==========================================================================
   Bewusste Abweichung von der Basis (V4-3b Zeit/Abrechnung pinnt src/ansichten/monatsabschluss.jsx): W185 (Koordinator
   05.12., vor einer Aktivierung von F23 (a)). Das Verlaufsereignis `loeschung` (aufbewahrung.mjs, standortLoeschen)
   erscheint als „Ortsangaben nach Aufbewahrungsfrist gelöscht (TT.MM.JJJJ)“ statt als „abgeschlossen … — grund“.
   Datensparsam: nur der Tag aus `am`; kein Freitext, kein Name, keine Prüfsumme, kein Ortswert.
   Eine Textstelle (Kopf der Verlaufszeile): gleicher Stil wie die übrigen Zeilen; kein Radius, keine Farbe, kein neuer
   Inline-Stil, keine neue Komponente. Die Rückrechnung nimmt genau diese Stelle wörtlich zurück (genau einmal, sonst
   Fehler) und ergibt die Datei der Basis byte-gleich. Verhalten: pruefungen/w185-loeschung-anzeige.test.js.
   ========================================================================== */
export const W185_DATEI = "src/ansichten/monatsabschluss.jsx";
/** Stand vor W185 (origin/acc45/steuerung-archiv). */
export const W185_BASIS = "d724ee05";
/** Git-Blob-Kennung der Datei in W185_BASIS (`git rev-parse d724ee05:src/ansichten/monatsabschluss.jsx`). Die CI holt nur den
    letzten Commit (flache Kopie); der Vergleich über die Blob-Kennung braucht keinen Verlauf und ist ebenso byte-genau. */
export const W185_BASIS_BLOB = "9cd40a4bb540d078b0cd82afab06e27c6898dc1d";

export const NACHTRAG_W185_LOESCHUNG = Object.freeze([
  ["          {verlauf.map((x) => x.art === \"loeschung\" ? (\n"
    + "            <div key={x.id} style={{ fontSize: 12.5, color: C.dim, ...NUM }}>Ortsangaben nach Aufbewahrungsfrist gelöscht ({String(x.am || \"\").slice(8, 10)}.{String(x.am || \"\").slice(5, 7)}.{String(x.am || \"\").slice(0, 4)})</div>) : (\n",
  "          {verlauf.map((x) => (\n"],
]);

export function ohneW185Loeschung(datei, text) {
  if (datei !== W185_DATEI) return text;
  return NACHTRAG_W185_LOESCHUNG.reduce((t, [neu, alt]) => {
    if (t.split(neu).length !== 2) throw new Error("W185-Nachtrag in monatsabschluss.jsx nicht genau einmal: " + neu.slice(0, 60));
    return t.replace(neu, () => alt);
  }, text);
}
