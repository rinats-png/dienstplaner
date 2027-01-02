/* ==========================================================================
   Bewusste Abweichung (W-OP-53, WP-40 B4/B5/B6):
   - src/ui/bausteine.jsx:
     1) B4: Feldfehler übernimmt optionale id; Field übernimmt optionales fehler-Prop,
        setzt stabile ID via useId(), aria-invalid="true" und aria-describedby.
     2) B5: Seg erhält opt-in Props gruppe (default false) und label für
        role="group" + aria-pressed statt role="tablist"/role="tab"/aria-selected.
        Standard bleibt tablist, damit gepinnte Unit-/E2E-Tests nicht still brechen.
   - src/main.jsx:
     3) B6: „Welche Zugänge brauchst du?“ von unverbundenem <label> auf
        role="group" + aria-labelledby="zugaenge-titel" + aria-describedby="zugaenge-hinweis".
   Nimmt exakt diese Stellen wörtlich zurück (jeweils genau einmal, sonst Fehler).
   Verhalten: pruefungen/wcag-wp40.test.js.
   ========================================================================== */
const NACHTRAG = Object.freeze({
  "src/ui/bausteine.jsx": Object.freeze([
    Object.freeze([
      `/** Fehlerhinweis am Feld statt irgendwo im Formular. */
export const Feldfehler = ({ id, text }) => text ? (
  <div id={id} role="alert" style={{ display: "flex", alignItems: "flex-start", gap: 7, marginTop: 6,
    fontSize: 12.5, color: C.danger, lineHeight: 1.45 }}>
    <span aria-hidden="true" style={{ fontWeight: 700 }}>!</span><span>{text}</span>
  </div>) : null;`,
      `/** Fehlerhinweis am Feld statt irgendwo im Formular. */
export const Feldfehler = ({ text }) => text ? (
  <div role="alert" style={{ display: "flex", alignItems: "flex-start", gap: 7, marginTop: 6,
    fontSize: 12.5, color: C.danger, lineHeight: 1.45 }}>
    <span aria-hidden="true" style={{ fontWeight: 700 }}>!</span><span>{text}</span>
  </div>) : null;`,
    ]),
    Object.freeze([
      `export const Field = ({ label, hint, fehler, children, style }) => {
  const eigen = useId();
  const istElement = React.isValidElement(children);
  const feldId = istElement ? (children.props.id || eigen) : undefined;
  const hinweisId = hint ? \`\${eigen}-hinweis\` : undefined;
  const fehlerId = fehler ? \`\${eigen}-fehler\` : undefined;
  const feld = istElement
    ? React.cloneElement(children, {
      id: feldId,
      ...(fehler ? { "aria-invalid": "true" } : {}),
      "aria-describedby": [children.props["aria-describedby"], hinweisId, fehlerId]
        .filter(Boolean).join(" ") || undefined,
    })
    : children;
  return (
    <div style={{ display: "block", ...style }}>
      <label htmlFor={feldId} style={{ display: "block", fontSize: 12.5, fontWeight: 600,
        color: C.dim, marginBottom: 6 }}>{label}</label>
      {feld}
      {hint && <span id={hinweisId} style={{ display: "block", fontSize: 12, color: C.dim,
        marginTop: 5, lineHeight: 1.45 }}>{hint}</span>}
      {fehler && <Feldfehler id={fehlerId} text={fehler} />}
    </div>);
};

export const Seg = ({ value, onChange, options, disabled = false, panelId, gruppe = false, label }) => {
  const taste = (e, idx) => {
    if (disabled || !options.length) return;
    let ziel = null;
    if (e.key === "ArrowRight") ziel = (idx + 1) % options.length;
    else if (e.key === "ArrowLeft") ziel = (idx - 1 + options.length) % options.length;
    else if (e.key === "Home") ziel = 0;
    else if (e.key === "End") ziel = options.length - 1;
    if (ziel === null) return;
    e.preventDefault();
    onChange(options[ziel].id);
    const k = e.currentTarget.parentElement?.querySelectorAll(gruppe ? "button" : '[role="tab"]')[ziel];
    if (k && typeof k.focus === "function") k.focus();
  };
  const hatAktiv = options.some((o) => o.id === value);
  return (
    <div className="seg" role={gruppe ? "group" : "tablist"} aria-label={label || undefined}>
      {options.map((o, idx) => {
        const aktiv = value === o.id;
        const steuert = o.controls || panelId;
        const rolleProps = gruppe
          ? { "aria-pressed": aktiv }
          : { role: "tab", "aria-selected": aktiv, "aria-controls": steuert || undefined,
            tabIndex: aktiv || (!hatAktiv && idx === 0) ? 0 : -1 };
        return (
          <button key={o.id} type="button" {...rolleProps} disabled={disabled}
            className={aktiv ? "on" : ""} onKeyDown={(e) => taste(e, idx)}
            onClick={() => { if (!disabled) onChange(o.id); }}>{o.label}</button>);
      })}
    </div>);
};`,
      `export const Field = ({ label, hint, children, style }) => {
  const eigen = useId();
  const istElement = React.isValidElement(children);
  const feldId = istElement ? (children.props.id || eigen) : undefined;
  const hinweisId = hint ? \`\${eigen}-hinweis\` : undefined;
  const feld = istElement
    ? React.cloneElement(children, {
      id: feldId,
      "aria-describedby": [children.props["aria-describedby"], hinweisId]
        .filter(Boolean).join(" ") || undefined,
    })
    : children;
  return (
    <div style={{ display: "block", ...style }}>
      <label htmlFor={feldId} style={{ display: "block", fontSize: 12.5, fontWeight: 600,
        color: C.dim, marginBottom: 6 }}>{label}</label>
      {feld}
      {hint && <span id={hinweisId} style={{ display: "block", fontSize: 12, color: C.dim,
        marginTop: 5, lineHeight: 1.45 }}>{hint}</span>}
    </div>);
};

export const Seg = ({ value, onChange, options, disabled = false, panelId }) => {
  const taste = (e, idx) => {
    if (disabled || !options.length) return;
    let ziel = null;
    if (e.key === "ArrowRight") ziel = (idx + 1) % options.length;
    else if (e.key === "ArrowLeft") ziel = (idx - 1 + options.length) % options.length;
    else if (e.key === "Home") ziel = 0;
    else if (e.key === "End") ziel = options.length - 1;
    if (ziel === null) return;
    e.preventDefault();
    onChange(options[ziel].id);
    const k = e.currentTarget.parentElement?.querySelectorAll('[role="tab"]')[ziel];
    if (k && typeof k.focus === "function") k.focus();
  };
  const hatAktiv = options.some((o) => o.id === value);
  return (
    <div className="seg" role="tablist">
      {options.map((o, idx) => {
        const aktiv = value === o.id;
        const steuert = o.controls || panelId;
        return (
          <button key={o.id} type="button" role="tab" aria-selected={aktiv}
            aria-controls={steuert || undefined} tabIndex={aktiv || (!hatAktiv && idx === 0) ? 0 : -1} disabled={disabled}
            className={aktiv ? "on" : ""} onKeyDown={(e) => taste(e, idx)}
            onClick={() => { if (!disabled) onChange(o.id); }}>{o.label}</button>);
      })}
    </div>);
};`,
    ]),
  ]),
  "src/main.jsx": Object.freeze([
    Object.freeze([
      `        {!nurLeitung && (
        <div>
          <div id="zugaenge-titel" style={{ display: "block", fontSize: 12.5, fontWeight: 600,
            color: C.dim, marginBottom: 9 }}>Welche Zugänge brauchst du?</div>
          <div id="zugaenge-hinweis" style={{ fontSize: 12.5, color: C.dim, marginBottom: 11, lineHeight: 1.5 }}>
            Organisationsleitung und Planung entstehen immer. Weitere kannst du
            gleich mitnehmen, um die anderen Blickwinkel zu sehen.
          </div>
          <div role="group" aria-labelledby="zugaenge-titel" aria-describedby="zugaenge-hinweis" style={{ display: "grid", gap: 8 }}>`,
      `        {!nurLeitung && (
        <div>
          <label style={{ display: "block", fontSize: 12.5, fontWeight: 600,
            color: C.dim, marginBottom: 9 }}>Welche Zugänge brauchst du?</label>
          <div style={{ fontSize: 12.5, color: C.dim, marginBottom: 11, lineHeight: 1.5 }}>
            Organisationsleitung und Planung entstehen immer. Weitere kannst du
            gleich mitnehmen, um die anderen Blickwinkel zu sehen.
          </div>
          <div style={{ display: "grid", gap: 8 }}>`,
    ]),
  ]),
});

export function ohneWOp53Wp40A11y(datei, text) {
  return (NACHTRAG[datei] || []).reduce((t, [neu, alt]) => {
    if (t.split(neu).length !== 2) throw new Error(`Nachtrag W-OP-53 in ${datei} nicht genau einmal: ${neu.slice(0, 60)}`);
    return t.replace(neu, () => alt);
  }, text);
}
