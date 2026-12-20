/* P0-QA-HARDEN (disabled-Durchreichung): Genau umkehrbare Rückrechnung für die
   2 dokumentierten Änderungen an src/ui/bausteine.jsx (Schalter und Seg reichen
   optionales `disabled = false` an die nativen Button-Elemente durch und schützen
   onClick gegen Klicks im deaktivierten Zustand).
   0 Form-/Farbliterale, 0 Inline-Stile, gleiche Zeilenzahl; jede Stelle wird wörtlich genau einmal zurückgenommen. */

const ERSATZ = Object.freeze({
  "src/ui/bausteine.jsx": Object.freeze([
    [
      'export const Schalter = ({ an, onChange, label, disabled = false }) => (\n  <button type="button" className={`schalter${an ? " on" : ""}`} onClick={() => { if (!disabled) onChange(!an); }}\n    disabled={disabled} role="switch" aria-checked={!!an} aria-label={label}><i /></button>);',
      'export const Schalter = ({ an, onChange, label }) => (\n  <button type="button" className={`schalter${an ? " on" : ""}`} onClick={() => onChange(!an)}\n    role="switch" aria-checked={!!an} aria-label={label}><i /></button>);',
    ],
    [
      'export const Seg = ({ value, onChange, options, disabled = false }) => (\n  <div className="seg" role="tablist">\n    {options.map((o) => (\n      <button key={o.id} type="button" role="tab" aria-selected={value === o.id} disabled={disabled}\n        className={value === o.id ? "on" : ""} onClick={() => { if (!disabled) onChange(o.id); }}>{o.label}</button>))}\n  </div>);',
      'export const Seg = ({ value, onChange, options }) => (\n  <div className="seg" role="tablist">\n    {options.map((o) => (\n      <button key={o.id} type="button" role="tab" aria-selected={value === o.id}\n        className={value === o.id ? "on" : ""} onClick={() => onChange(o.id)}>{o.label}</button>))}\n  </div>);',
    ],
  ]),
});

/** Nimmt genau die P0-disabled-Durchreichung in src/ui/bausteine.jsx zurück (jede Stelle genau einmal). */
export function ohneP0BausteineDisabled(datei, text) {
  const paare = ERSATZ[datei];
  if (!paare) return text;
  let t = text;
  for (const [neu, alt] of paare) {
    if (t.split(neu).length !== 2) throw new Error(`P0-Bausteine-disabled-Nachtrag in ${datei} nicht genau einmal: ${neu}`);
    t = t.replace(neu, () => alt);
  }
  return t;
}
