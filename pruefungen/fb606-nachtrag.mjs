/* ==========================================================================
   Bewusste Abweichung von der Basis der Betreiberkonsole (V4-3b): FB6-06 (20.12.2026).
   src/ansichten/betreiberrechnungen.jsx übergibt Steuersatz (inkl. 0 %-Schutz),
   Rechnungsmonat, Rechnungsausgang und Betreiberfirma an ZahlungsstatusKarte.
   Kein Radius, keine Farbe, kein neuer Inline-Stil.
   ========================================================================== */
export const FB606_DATEIEN = Object.freeze({
  "src/ansichten/betreiberrechnungen.jsx": Object.freeze([
    [
      '        <ZahlungsstatusKarte\n'
      + '          modus="betreiber"\n'
      + '          mandanten={betreiberMandantenAuswahl(db)}\n'
      + '          standardSteuersatz={betreiber.steuersatz}\n'
      + '          standardMonat={monat}\n'
      + '          rechnungsausgang={db.rechnungen || []}\n'
      + '          betreiberFirma={betreiber.firma}\n'
      + '        />\n',
      '        <ZahlungsstatusKarte modus="betreiber" mandanten={betreiberMandantenAuswahl(db)} />\n',
    ],
  ]),
});

export function ohneFb606(datei, text) {
  const stellen = FB606_DATEIEN[datei];
  if (!stellen) return text;
  return stellen.reduce((t, [neu, alt]) => {
    if (t.split(neu).length !== 2) throw new Error(`FB606-Nachtrag in ${datei} nicht genau einmal: ` + neu.slice(0, 60));
    return t.replace(neu, () => alt);
  }, text);
}
