/* ==========================================================================
   Bewusste Abweichung von der gepinnten src/ansichten/monatsabschluss.jsx (nach W185, W205, GD-B3, Ungeprüft, Nutzerabläufe-2, W15-B, W8-A, W70, CR425):
   Variante C (01.01.2027, ID 08.04 Lohnfreigabe): Anzeige der am Abschlussmonat festgeschriebenen Regel (`data-abschluss-regel`).
   Eine Textstelle; die Rückrechnung wirft, wenn sie fehlt oder doppelt vorkommt.
   ========================================================================== */
export const LOHN_VARIANTE_C_DATEI = "src/ansichten/monatsabschluss.jsx";
const NEU = `      <VeralteteFolgemonate m={m} />
      {e && e.regel && typeof e.regel === "object" && typeof e.regel.zweiteFreigabe === "boolean" && (
        <div data-abschluss-regel="" style={{ fontSize: 12.5, color: C.dim, marginTop: 4, ...NUM }}>
          Vier-Augen-Prinzip bei Beginn: {e.regel.zweiteFreigabe ? "Aktiviert" : "Deaktiviert"}
          {Number.isInteger(e.regel.version) ? \` · Regelversion \${e.regel.version}\` : ""}
          {typeof e.regel.am === "string" && e.regel.am ? \` · festgeschrieben am \${zeitpunktText(e.regel.am)}\` : ""}
        </div>)}
      {exportiert && <div`;
const ALT = `      <VeralteteFolgemonate m={m} />\n      {exportiert && <div`;

export function ohneLohnVarianteC(datei, text) {
  if (datei !== LOHN_VARIANTE_C_DATEI) return text;
  if (text.split(NEU).length !== 2) throw new Error("Variante-C-Nachtrag in monatsabschluss.jsx nicht genau einmal");
  return text.replace(NEU, () => ALT);
}
