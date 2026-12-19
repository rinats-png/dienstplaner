/* ==========================================================================
   W25-COMM Nachtrag: Rückrechnung für die Preis-Unterzeile in
   src/ansichten/betreibermandanten.jsx:
   Berechnete Paketkosten (+ Paket) werden in der Unterzeile ausgewiesen,
   sobald s.preis.summePakete > 0 ist, damit Grund + Planer + Standort + Paket
   transparent auf s.preis.gesamt aufgehen.
   ========================================================================== */
const PAAR = [
  `                    {s.preis.summeStandorte > 0 ? \` + \${eur(s.preis.summeStandorte)} Standort\` : ""}
                    {s.preis.summePakete > 0 ? \` + \${eur(s.preis.summePakete)} Paket\` : ""}</div>`,
  `                    {s.preis.summeStandorte > 0 ? \` + \${eur(s.preis.summeStandorte)} Standort\` : ""}</div>`,
];

export function ohneW25Betreibermandanten(datei, text) {
  if (datei !== "src/ansichten/betreibermandanten.jsx") return text;
  const [neu, alt] = PAAR;
  if (!text.includes(neu)) throw new Error("w25-betreibermandanten-nachtrag: erwartete Stelle fehlt");
  return text.replace(neu, alt);
}
