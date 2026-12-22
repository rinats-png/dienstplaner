/* ==========================================================================
   Bewusste Abweichung von gepinnten UI-Dateien: M22 W4+W5-Integration (2026-12-22).
   - src/module/kern.jsx (V4-3b Branchenmodule): kanonische Paket-Auflösung (`kanonischesPaket`,
     `gebuchteModulIds`, `mandantKanonischePakete`) für lesende Modul-/Gebucht-Prüfungen (+11 Zeilen,
     kein Radius, keine Farbe, kein Inline-Stil).
   Die Rückrechnung nimmt genau diese fünf Stellen wörtlich zurück (jede genau einmal, sonst Fehler).
   ========================================================================== */
export const W4W5_KERN_ZEILEN = 11;

const NACHTRAG = Object.freeze({
  "src/module/kern.jsx": [
    [
      'import { betriebstag } from "../../server/lib/betriebszeit.mjs";\n'
        + 'import { kanonischesPaket } from "../../server/lib/paketstand.mjs";\n',
      'import { betriebstag } from "../../server/lib/betriebszeit.mjs";\n',
    ],
    [
      `/** Kanonische Kopie der Paketliste eines Mandanten (nur für lesende Modul-/Gebucht-Prüfungen). */
export const gebuchteModulIds = (m, liste = BRANCHENMODULE) => {
  const paketeKanonisch = new Set((Array.isArray(m && m.pakete) ? m.pakete : []).map((p) => kanonischesPaket(p)));
  return new Set(liste.filter((x) => Array.isArray(x.pakete) && x.pakete.some((p) => paketeKanonisch.has(kanonischesPaket(p)))).map((x) => x.id));
};
const mandantKanonischePakete = (m) => (m && Array.isArray(m.pakete)
  ? { ...m, pakete: [...new Set(m.pakete.map((p) => kanonischesPaket(p)))] }
  : m);

/** Eine Zeile je Modul. */
function ModulZeile({ m, mod, liste, darfSchalten, darfExport, setze, onAusnahme }) {
  const mPruef = mandantKanonischePakete(m);
  const zustand = modulZustand(mPruef, mod.id, liste);
  const e = modulEinstellung(m, mod.id);
  const nurLesen = modulNurLesen(mPruef, mod.id, liste);`,
      `/** Eine Zeile je Modul. */
function ModulZeile({ m, mod, liste, darfSchalten, darfExport, setze, onAusnahme }) {
  const zustand = modulZustand(m, mod.id, liste);
  const e = modulEinstellung(m, mod.id);
  const nurLesen = modulNurLesen(m, mod.id, liste);`,
    ],
    [
      "  const gebuchteModule = gebuchteModulIds(m, liste);",
      "  const gebuchteModule = new Set(liste.filter((x) => (m.pakete || []).some((p) => x.pakete.includes(p))).map((x) => x.id));",
    ],
    [
      "        <Oberflaechen m={mandantKanonischePakete(m)} sitz={sitz} darf={darf} kontext={kontext} liste={liste} akt={akt} />",
      "        <Oberflaechen m={m} sitz={sitz} darf={darf} kontext={kontext} liste={liste} akt={akt} />",
    ],
  ],
});

export function ohneW4W5Kern(datei, text) {
  const stuecke = NACHTRAG[datei];
  if (!stuecke) return text;
  return stuecke.reduce((t, [neu, alt]) => {
    if (t.split(neu).length !== 2) throw new Error(`W4W5-Kern-Nachtrag in ${datei} nicht genau einmal: ${neu.slice(0, 60)}`);
    return t.replace(neu, () => alt);
  }, text);
}
