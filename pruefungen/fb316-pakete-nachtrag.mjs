/* ==========================================================================
   Bewusste Abweichung von der Basis der Betreiberkonsole (V4-3b): FB3-16 (20.12.2026).
   Paketpreis-Anzeige in src/ansichten/pakete.jsx folgt konsequent der
   Vertragsversion (preisversionImMonat) statt pauschal AKTUELLE_PREISVERSION.
   Kein Radius-Literal, kein Farbliteral, kein Alt-Petrol, kein Übergang.
   Prüfung: pruefungen/w1-bugs-c-fb219-fb316-fb619.test.js.
   ========================================================================== */
const STELLEN = Object.freeze([
  [
    "  const monat = m ? paketTag().slice(0, 7) : null;\n  const pvId = m && monat ? preisversionImMonat(m, monat) : null;\n  const pv = pvId ? preisversion(pvId) : null;\n  const tarif = pv && monat ? tarifVon(pv, tarifImMonat(m, monat)) : null;",
    "  const monat = m ? paketTag().slice(0, 7) : null;\n  const tarif = m && monat ? tarifVon(preisversion(preisversionImMonat(m, monat)), tarifImMonat(m, monat)) : null;",
  ],
  [
    "              const kuendigungRuecknehmbar = !!kuendigung && !paketGekuendigtZum(m, p.id, paketTag());\n              const aufpreis = p.pflicht ? 0 : (pv && Object.hasOwn(pv.pakete, p.id) ? pv.pakete[p.id] : p.aufpreis);",
    "              const kuendigungRuecknehmbar = !!kuendigung && !paketGekuendigtZum(m, p.id, paketTag());",
  ],
  [
    "                        : aufpreis\n                        ? <div style={{ fontSize: 19, fontWeight: 650, ...NUM }}>+{eur0(aufpreis)}",
    "                        : p.aufpreis\n                        ? <div style={{ fontSize: 19, fontWeight: 650, ...NUM }}>+{eur0(p.aufpreis)}",
  ],
  [
    "                    : `sind ${tarifInklusive} Branchenpakete inklusive (werden direkt abgezogen).`}`)}\n                {pvId && ` Vertragliche Preisversion: ${pvId}.`}",
    "                    : `sind ${tarifInklusive} Branchenpakete inklusive (werden direkt abgezogen).`}`)}",
  ],
]);

export function ohneFb316Pakete(datei, text) {
  if (datei !== "src/ansichten/pakete.jsx") return text;
  return STELLEN.reduce((t, [neu, alt]) => {
    if (t.split(neu).length !== 2) {
      throw new Error(`FB316-Nachtrag in ${datei} nicht genau einmal: ${neu.slice(0, 60)}`);
    }
    return t.replace(neu, () => alt);
  }, text);
}
