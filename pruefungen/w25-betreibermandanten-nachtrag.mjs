/* ==========================================================================
   W25-COMM Nachtrag: Rückrechnung für die Preis-Unterzeile in
   src/ansichten/betreibermandanten.jsx:
   Berechnete Paketkosten (+ Paket) werden in der Unterzeile ausgewiesen,
   sobald s.preis.summePakete > 0 ist, damit Grund + Planer + Standort + Paket
   transparent auf s.preis.gesamt aufgehen.
   W31-PAKET-OPS: Hinweis „· Kündigung vorgemerkt“, falls mindestens ein
   gebuchtes Paket zum Monatsende gekündigt ist (noch nicht abgelaufen).
   ========================================================================== */
const PAARE = [
  [
    `import { paketKuendigung, paketGekuendigtZum, paketTag } from "../../server/lib/paketstand.mjs";\n`,
    ``,
  ],
  [
    `  const monat = paketTag().slice(0, 7);
  const hatPaketKuendigung = (s) => {
    const m = db.mandanten.find((x) => x.id === s.id);
    return !!m && (Array.isArray(m.pakete) ? m.pakete : [])
      .some((id) => paketKuendigung(m, id) !== null && !paketGekuendigtZum(m, id, monat));
  };
  const sichten = db.mandanten.map((m) => betreiberSicht(db, m));`,
    `  const sichten = db.mandanten.map((m) => betreiberSicht(db, m));`,
  ],
  [
    `                    {s.preis.summeStandorte > 0 ? \` + \${eur(s.preis.summeStandorte)} Standort\` : ""}
                    {s.preis.summePakete > 0 ? \` + \${eur(s.preis.summePakete)} Paket\` : ""}
                    {hatPaketKuendigung(s) ? " · Kündigung vorgemerkt" : ""}</div>`,
    `                    {s.preis.summeStandorte > 0 ? \` + \${eur(s.preis.summeStandorte)} Standort\` : ""}</div>`,
  ],
];

export function ohneW25Betreibermandanten(datei, text) {
  if (datei !== "src/ansichten/betreibermandanten.jsx") return text;
  let aus = text;
  for (const [neu, alt] of PAARE) {
    if (!aus.includes(neu)) throw new Error("w25-betreibermandanten-nachtrag: erwartete Stelle fehlt");
    aus = aus.replace(neu, alt);
  }
  return aus;
}
