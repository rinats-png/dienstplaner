/* ==========================================================================
   Bewusste Abweichung (W-CRYSTAL-B, 20.12.2026):
   - src/App.jsx:
     1) CR12-122: Ladeplatzhalter Untertitel borderRadius: 6 -> "var(--v4-r-mikro)" (0 Formliterale).
     2) FB7-09: Toast-Hinweis bottom: "calc(104px + env(safe-area-inset-bottom))" + className="toast-hinweis".
   - src/ui/bausteine.jsx:
     1) CR12-115: Laden-Streifen borderRadius: 5 -> "var(--v4-r-mikro)" (0 Formliterale).
     2) FB7-14: Seg mit roving tabIndex, optionalem aria-controls und Pfeiltasten/Home/End.
   - src/ui/leisten.jsx:
     1) FB7-15: Zelle setzt role="img" und aria-label für Leer-, Abwesenheits- und Dienstzellen.
   - src/gestalt/rahmen.jsx:
     1) FB7-14: Umschalter als role="radiogroup"/role="radio" mit aria-checked, roving tabIndex und Pfeiltasten.
   Jede Stelle muss exakt einmal vorkommen (sonst Fehler).
   Verhalten: pruefungen/w-crystal-b-regression.test.js.
   ========================================================================== */
export const NACHTRAG_W_CRYSTAL_B = Object.freeze({
  "src/App.jsx": Object.freeze([
    [
      '        <div className="pulsiert" style={{ width: 320, height: 16, borderRadius: "var(--v4-r-mikro)",',
      '        <div className="pulsiert" style={{ width: 320, height: 16, borderRadius: 6,',
    ],
    [
      '      {hinweis && <div className="toast-hinweis" style={{ position: "fixed", bottom: "calc(104px + env(safe-area-inset-bottom))", left: "50%", transform: "translateX(-50%)",',
      '      {hinweis && <div style={{ position: "fixed", bottom: 104, left: "50%", transform: "translateX(-50%)",',
    ],
  ]),
  "src/ui/bausteine.jsx": Object.freeze([
    [
      '      <div key={i} style={{ height: 14, borderRadius: "var(--v4-r-mikro)", marginBottom: 10,',
      '      <div key={i} style={{ height: 14, borderRadius: 5, marginBottom: 10,',
    ],
    [
      `export const Seg = ({ value, onChange, options, disabled = false, panelId }) => {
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
      `export const Seg = ({ value, onChange, options, disabled = false }) => (
  <div className="seg" role="tablist">
    {options.map((o) => (
      <button key={o.id} type="button" role="tab" aria-selected={value === o.id} disabled={disabled}
        className={value === o.id ? "on" : ""} onClick={() => { if (!disabled) onChange(o.id); }}>{o.label}</button>))}
  </div>);`,
    ],
  ]),
  "src/ui/leisten.jsx": Object.freeze([
    [
      `export function Zelle({ da, abw, size = 28, blass }) {
  if (abw) { const m = abwArt(abw.art);
    return <div role="img" aria-label={m.label} title={m.label} style={{ width: size, height: size, borderRadius: Math.round(size * .3),
      display: "flex", alignItems: "center", justifyContent: "center", border: \`1.5px dashed \${m.farbe}88\`,
      color: lesbar(m.farbe), fontSize: size < 24 ? 10 : 12, fontWeight: 700, ...NUM }}>{m.kurz}</div>; }
  if (!da) return <div role="img" aria-label="Kein Dienst" style={{ width: size, height: size, borderRadius: Math.round(size * .3),
    background: "var(--v4-flaeche-still)", display: "flex", alignItems: "center", justifyContent: "center",
    color: C.dimmer, fontSize: 13 }}>·</div>;
  const label = \`\${da.name} \${zeitText(da)}\`;
  return <div role="img" aria-label={label} title={label}
    style={{ width: size, height: size, borderRadius: Math.round(size * .3), display: "flex", alignItems: "center",
      justifyContent: "center", background: blass ? \`\${da.farbe}18\` : \`\${da.farbe}22\`, color: lesbar(da.farbe, 5.4),
      fontSize: size < 24 ? 10 : 12, fontWeight: 700, ...NUM }}>{da.kurz}</div>;
}`,
      `export function Zelle({ da, abw, size = 28, blass }) {
  if (abw) { const m = abwArt(abw.art);
    return <div title={m.label}  style={{ width: size, height: size, borderRadius: Math.round(size * .3),
      display: "flex", alignItems: "center", justifyContent: "center", border: \`1.5px dashed \${m.farbe}88\`,
      color: lesbar(m.farbe), fontSize: size < 24 ? 10 : 12, fontWeight: 700, ...NUM }}>{m.kurz}</div>; }
  if (!da) return <div style={{ width: size, height: size, borderRadius: Math.round(size * .3),
    background: "var(--v4-flaeche-still)", display: "flex", alignItems: "center", justifyContent: "center",
    color: C.dimmer, fontSize: 13 }}>·</div>;
  return <div title={\`\${da.name} \${zeitText(da)}\`} 
    style={{ width: size, height: size, borderRadius: Math.round(size * .3), display: "flex", alignItems: "center",
      justifyContent: "center", background: blass ? \`\${da.farbe}18\` : \`\${da.farbe}22\`, color: lesbar(da.farbe, 5.4),
      fontSize: size < 24 ? 10 : 12, fontWeight: 700, ...NUM }}>{da.kurz}</div>;
}`,
    ],
  ]),
  "src/gestalt/rahmen.jsx": Object.freeze([
    [
      `const Umschalter = ({ wert, onWahl, optionen, label }) => {
  const taste = (e, idx) => {
    if (!optionen.length) return;
    let ziel = null;
    if (e.key === "ArrowRight") ziel = (idx + 1) % optionen.length;
    else if (e.key === "ArrowLeft") ziel = (idx - 1 + optionen.length) % optionen.length;
    else if (e.key === "Home") ziel = 0;
    else if (e.key === "End") ziel = optionen.length - 1;
    if (ziel === null) return;
    e.preventDefault();
    onWahl(optionen[ziel][0]);
    const k = e.currentTarget.parentElement?.querySelectorAll('[role="radio"]')[ziel];
    if (k && typeof k.focus === "function") k.focus();
  };
  return (
    <div className="seg" role="radiogroup" aria-label={label} style={{ display: "flex", width: "100%" }}>
      {optionen.map(([id, text], idx) => {
        const aktiv = wert === id;
        return (
          <button key={id} type="button" role="radio" aria-checked={aktiv} tabIndex={aktiv ? 0 : -1}
            className={aktiv ? "on" : ""} onKeyDown={(e) => taste(e, idx)}
            onClick={() => onWahl(id)} style={{ flex: 1 }}>{text}</button>);
      })}
    </div>);
};`,
      `const Umschalter = ({ wert, onWahl, optionen, label }) => (
  <div className="seg" role="tablist" aria-label={label} style={{ display: "flex", width: "100%" }}>
    {optionen.map(([id, text]) => (
      <button key={id} type="button" role="tab" aria-selected={wert === id} className={wert === id ? "on" : ""}
        onClick={() => onWahl(id)} style={{ flex: 1 }}>{text}</button>))}
  </div>);`,
    ],
  ]),
  "src/ansichten/mobil.jsx": Object.freeze([
    [
      '{nachtAnteil(da, m.einstellungen) > 0 && <div style={{ fontSize: 13, color: "var(--v4-nacht)", marginTop: 8, ...NUM }}>',
      "{nachtAnteil(da, m.einstellungen) > 0 && <div style={{ fontSize: 13, color: C.violet, marginTop: 8, ...NUM }}>",
    ],
  ]),
  "src/main.jsx": Object.freeze([
    [
      '<div key={i} style={{ height: 15, borderRadius: "var(--v4-r-mikro)", background: C.bg, marginBottom: 12,',
      "<div key={i} style={{ height: 15, borderRadius: 6, background: C.bg, marginBottom: 12,",
    ],
  ]),
  "src/rechtstexte.jsx": Object.freeze([
    [
      'background: C.flaecheStill, padding: "1px 5px", borderRadius: "var(--v4-r-mikro)" }}>{treffer[2]}</code>);',
      'background: C.flaecheStill, padding: "1px 5px", borderRadius: 4 }}>{treffer[2]}</code>);',
    ],
  ]),
  "src/ansichten/pruefung.jsx": Object.freeze([
    [
      '<Card style={{ marginBottom: 20, borderLeft: "3px solid var(--v4-info)" }}>',
      "<Card style={{ marginBottom: 20, borderLeft: `3px solid ${C.violet}` }}>",
    ],
    [
      '<span style={{ padding: "1px 7px", borderRadius: "var(--v4-r-mikro)",',
      '<span style={{ padding: "1px 7px", borderRadius: 5,',
    ],
  ]),
  "src/ansichten/zeitachse.jsx": Object.freeze([
    [
      '<span style={{ width: 14, height: 14, borderRadius: "var(--v4-r-mikro)", background: `${d.farbe}2A`,',
      "<span style={{ width: 14, height: 14, borderRadius: 5, background: `${d.farbe}2A`,",
    ],
  ]),
  "src/ansichten/verfuegbarkeit.jsx": Object.freeze([
    [
      '<span style={{ width: 15, height: 15, borderRadius: "var(--v4-r-mikro)", background: C.okLight }} />verfügbar</span>',
      "<span style={{ width: 15, height: 15, borderRadius: 5, background: C.okLight }} />verfügbar</span>",
    ],
    [
      '<span style={{ width: 15, height: 15, borderRadius: "var(--v4-r-mikro)", background: C.bg }} />gesperrt</span>',
      "<span style={{ width: 15, height: 15, borderRadius: 5, background: C.bg }} />gesperrt</span>",
    ],
  ]),
  "src/ansichten/belastbarkeit.jsx": Object.freeze([
    [
      '<span style={{ width: 26, height: 16, borderRadius: "var(--v4-r-mikro)", flexShrink: 0,',
      "<span style={{ width: 26, height: 16, borderRadius: 4, flexShrink: 0,",
    ],
  ]),
  "src/ansichten/ladefehler.jsx": Object.freeze([
    [
      `<div className="sw-root"><main aria-label="Ladefehler" style={{ minHeight: "100vh", display: "flex",
      alignItems: "center", justifyContent: "center", padding: "5vh 20px" }}>
      <Card style={{ padding: 30, maxWidth: 520 }}>
        <div role="alert">
          <h1 style={{ fontSize: 19, fontWeight: 650, margin: "0 0 10px" }}>{f.titel}</h1>
          <p style={{ fontSize: 14.5, color: C.dim, lineHeight: 1.6, margin: "0 0 20px" }}>{f.text}</p>
        </div>
        <div style={{ display: "flex", gap: 9, flexWrap: "wrap" }}>
          {f.neuladen && <Btn kind="primary" onClick={onNeuLaden}>Neu laden</Btn>}
          {f.demoAnlegen && <Btn kind="primary" onClick={onDemoAnlegen}>Demo-Bestand anlegen</Btn>}
          <Btn onClick={onAbmelden}>Abmelden</Btn>
        </div>
      </Card></main></div>);`,
      `<div className="sw-root"><div style={{ minHeight: "100vh", display: "flex",
      alignItems: "center", justifyContent: "center", padding: "5vh 20px" }}>
      <Card style={{ padding: 30, maxWidth: 520 }}>
        <div role="alert">
          <div style={{ fontSize: 19, fontWeight: 650, marginBottom: 10 }}>{f.titel}</div>
          <p style={{ fontSize: 14.5, color: C.dim, lineHeight: 1.6, margin: "0 0 20px" }}>{f.text}</p>
        </div>
        <div style={{ display: "flex", gap: 9, flexWrap: "wrap" }}>
          {f.neuladen && <Btn kind="primary" onClick={onNeuLaden}>Neu laden</Btn>}
          {f.demoAnlegen && <Btn kind="primary" onClick={onDemoAnlegen}>Demo-Bestand anlegen</Btn>}
          <Btn onClick={onAbmelden}>Abmelden</Btn>
        </div>
      </Card></div></div>);`,
    ],
  ]),
});

export function ohneWCrystalB(datei, text) {
  const stellen = NACHTRAG_W_CRYSTAL_B[datei];
  if (!stellen) return text;
  return stellen.reduce((t, [neu, alt]) => {
    if (t.split(neu).length !== 2) throw new Error(`W-CRYSTAL-B-Nachtrag in ${datei} nicht genau einmal: ${neu.slice(0, 60)}`);
    return t.replace(neu, () => alt);
  }, text);
}
