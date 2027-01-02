/* ==========================================================================
   W-B01 (PB-36-06) — Nachtrag für Pin-Prüfungen von src/module/kern.jsx

   Rechnet ausschließlich den Crystal-1.5-Rechtsgrundlage-Selektor für
   ausgleichsKalendermonate (enum `rechtsgrundlagen`: abs5/abs1/abs2/abs3/abs8)
   in GrenzeEinstellung exakt zurück (0 neue Inline-Stile, 0 Farb-/Formliterale).
   ========================================================================== */

const STUECKE = Object.freeze([
  [
    "const zahlText = (n) => String(n).replace(\".\", \",\");\n"
    + "const RECHTSGRUNDLAGE_TEXT = Object.freeze({\n"
    + "  abs5: \"§ 7 Abs. 5 ArbZG (höchstens 6 Kalendermonate)\",\n"
    + "  abs1: \"§ 7 Abs. 1 ArbZG (i. V. m. § 7 Abs. 8, höchstens 12 Kalendermonate)\",\n"
    + "  abs2: \"§ 7 Abs. 2 ArbZG (i. V. m. § 7 Abs. 8, höchstens 12 Kalendermonate)\",\n"
    + "  abs3: \"§ 7 Abs. 3 ArbZG (i. V. m. § 7 Abs. 8, höchstens 12 Kalendermonate)\",\n"
    + "  abs8: \"§ 7 Abs. 8 ArbZG (höchstens 12 Kalendermonate)\",\n"
    + "});\n",
    "const zahlText = (n) => String(n).replace(\".\", \",\");\n",
  ],
  [
    "  const gs = schema.grundlage;\n"
    + "  const rechtsgrundlagen = Array.isArray(gs && gs.rechtsgrundlagen) && gs.rechtsgrundlagen.length ? gs.rechtsgrundlagen : null;\n"
    + "  const start = {\n"
    + "    wert: typeof wertGespeichert === \"number\" && wertGespeichert !== schema.standard ? String(wertGespeichert).replace(\".\", \",\") : \"\",\n"
    + "    art: (gespeichert && gespeichert.art) || \"tarifvertrag\", bezeichnung: (gespeichert && gespeichert.bezeichnung) || \"\",\n"
    + "    fundstelle: (gespeichert && gespeichert.fundstelle) || \"\", gueltigVon: (gespeichert && gespeichert.gueltigVon) || \"\",\n"
    + "    gueltigBis: (gespeichert && gespeichert.gueltigBis) || \"\",\n"
    + "    ...(rechtsgrundlagen ? { rechtsgrundlage: (gespeichert && gespeichert.rechtsgrundlage) || \"\" } : {}) };\n"
    + "  const quelle = JSON.stringify([mod.id, k, wertGespeichert === undefined ? null : [wertGespeichert],\n"
    + "    gespeichert ? [gespeichert.art || \"\", gespeichert.bezeichnung || \"\", gespeichert.fundstelle || \"\", gespeichert.gueltigVon || \"\", gespeichert.gueltigBis || \"\", ...(rechtsgrundlagen ? [gespeichert.rechtsgrundlage || \"\"] : [])] : null]);\n"
    + "  const [fStand, setF] = useState(() => ({ ...start, _quelle: quelle }));\n"
    + "  const f = fStand._quelle === quelle ? fStand : { ...start, _quelle: quelle };\n"
    + "  if (fStand._quelle !== quelle) setF(f);\n"
    + "  const feld = (x) => (ev) => setF((y) => ({ ...(y._quelle === quelle ? y : { ...start, _quelle: quelle }), [x]: ev.target.value }));\n"
    + "  const stand = betrieblicheGrenzeStand(m, mod.id, k, heuteTag(), liste);\n"
    + "  const einheit = gs.einheit || \"h\";\n"
    + "  const maxWert = rechtsgrundlagen && f.rechtsgrundlage === \"abs5\"\n"
    + "    ? (typeof gs.gesetzMax === \"number\" ? Math.min(gs.gesetzMax, 6) : 6)\n"
    + "    : (typeof gs.gesetzMax === \"number\" ? gs.gesetzMax : schema.max);\n"
    + "  const feldLabel = einheit === \"h\" ? \"Grenze in Stunden\" : `Wert in ${einheit}`;\n"
    + "  const t = f.wert.trim().replace(\",\", \".\");\n"
    + "  const wert = /^\\d+(?:\\.\\d+)?$/.test(t) ? Number(t) : NaN;\n"
    + "  const grundlage = { art: f.art, bezeichnung: f.bezeichnung.trim(), fundstelle: f.fundstelle.trim(), gueltigVon: f.gueltigVon,\n"
    + "    ...(f.gueltigBis ? { gueltigBis: f.gueltigBis } : {}),\n"
    + "    ...(rechtsgrundlagen && f.rechtsgrundlage ? { rechtsgrundlage: f.rechtsgrundlage } : {}) };\n",
    "  const start = {\n"
    + "    wert: typeof wertGespeichert === \"number\" && wertGespeichert !== schema.standard ? String(wertGespeichert).replace(\".\", \",\") : \"\",\n"
    + "    art: (gespeichert && gespeichert.art) || \"tarifvertrag\", bezeichnung: (gespeichert && gespeichert.bezeichnung) || \"\",\n"
    + "    fundstelle: (gespeichert && gespeichert.fundstelle) || \"\", gueltigVon: (gespeichert && gespeichert.gueltigVon) || \"\",\n"
    + "    gueltigBis: (gespeichert && gespeichert.gueltigBis) || \"\" };\n"
    + "  const quelle = JSON.stringify([mod.id, k, wertGespeichert === undefined ? null : [wertGespeichert],\n"
    + "    gespeichert ? [gespeichert.art || \"\", gespeichert.bezeichnung || \"\", gespeichert.fundstelle || \"\", gespeichert.gueltigVon || \"\", gespeichert.gueltigBis || \"\"] : null]);\n"
    + "  const [fStand, setF] = useState(() => ({ ...start, _quelle: quelle }));\n"
    + "  const f = fStand._quelle === quelle ? fStand : { ...start, _quelle: quelle };\n"
    + "  if (fStand._quelle !== quelle) setF(f);\n"
    + "  const feld = (x) => (ev) => setF((y) => ({ ...(y._quelle === quelle ? y : { ...start, _quelle: quelle }), [x]: ev.target.value }));\n"
    + "  const stand = betrieblicheGrenzeStand(m, mod.id, k, heuteTag(), liste);\n"
    + "  const gs = schema.grundlage;\n"
    + "  const einheit = gs.einheit || \"h\";\n"
    + "  const maxWert = typeof gs.gesetzMax === \"number\" ? gs.gesetzMax : schema.max;\n"
    + "  const feldLabel = einheit === \"h\" ? \"Grenze in Stunden\" : `Wert in ${einheit}`;\n"
    + "  const t = f.wert.trim().replace(\",\", \".\");\n"
    + "  const wert = /^\\d+(?:\\.\\d+)?$/.test(t) ? Number(t) : NaN;\n"
    + "  const grundlage = { art: f.art, bezeichnung: f.bezeichnung.trim(), fundstelle: f.fundstelle.trim(), gueltigVon: f.gueltigVon,\n"
    + "    ...(f.gueltigBis ? { gueltigBis: f.gueltigBis } : {}) };\n",
  ],
  [
    "  const id = `grenze-${mod.id}-${k}`;\n"
    + "  const standRgText = stand.grundlage && stand.grundlage.rechtsgrundlage\n"
    + "    ? ` · ${RECHTSGRUNDLAGE_TEXT[stand.grundlage.rechtsgrundlage] || stand.grundlage.rechtsgrundlage}` : \"\";\n"
    + "  return (\n"
    + "    <section aria-label={gs.bezeichnung} style={{ ...RAHMEN, marginTop: 8, display: \"grid\", gap: 6 }}>\n"
    + "      <h4 style={{ margin: 0, fontSize: 14 }}>{gs.bezeichnung}</h4>\n"
    + "      <p style={{ margin: 0 }}>\n"
    + "        {stand.zustand === \"keine\" && (einheit === \"h\" ? \"Keine betriebliche Grenze eingetragen — keine Prüfung.\" : `Keine Abweichung eingetragen (Vorgabe: ${zahlText(schema.standard)}).`)}\n"
    + "        {stand.zustand === \"wirksam\" && `${zahlText(stand.wert)} ${einheit} · ${grenzeText(stand.grundlage)}, ${grundlageGueltigText(stand.grundlage)}${standRgText}.`}\n"
    + "        {stand.zustand === \"ausserhalb\" && `${zahlText(stand.wert)} ${einheit} · ${grenzeText(stand.grundlage)}, ${grundlageGueltigText(stand.grundlage)}${standRgText} — gilt heute nicht, nicht geprüft.`}\n",
    "  const id = `grenze-${mod.id}-${k}`;\n"
    + "  return (\n"
    + "    <section aria-label={gs.bezeichnung} style={{ ...RAHMEN, marginTop: 8, display: \"grid\", gap: 6 }}>\n"
    + "      <h4 style={{ margin: 0, fontSize: 14 }}>{gs.bezeichnung}</h4>\n"
    + "      <p style={{ margin: 0 }}>\n"
    + "        {stand.zustand === \"keine\" && (einheit === \"h\" ? \"Keine betriebliche Grenze eingetragen — keine Prüfung.\" : `Keine Abweichung eingetragen (Vorgabe: ${zahlText(schema.standard)}).`)}\n"
    + "        {stand.zustand === \"wirksam\" && `${zahlText(stand.wert)} ${einheit} · ${grenzeText(stand.grundlage)}, ${grundlageGueltigText(stand.grundlage)}.`}\n"
    + "        {stand.zustand === \"ausserhalb\" && `${zahlText(stand.wert)} ${einheit} · ${grenzeText(stand.grundlage)}, ${grundlageGueltigText(stand.grundlage)} — gilt heute nicht, nicht geprüft.`}\n",
  ],
  [
    "          <label style={FELD}>Art der Grundlage<select value={f.art} onChange={feld(\"art\")} style={EINGABE}>\n"
    + "            {Object.entries(GRENZE_GRUNDLAGE_ARTEN).map(([w, n]) => <option key={w} value={w}>{n}</option>)}</select></label>\n"
    + "          {rechtsgrundlagen && (\n"
    + "            <label style={FELD} htmlFor={`${id}-rechtsgrundlage`}>Rechtsgrundlage (§ 7 ArbZG)\n"
    + "              <select id={`${id}-rechtsgrundlage`} value={f.rechtsgrundlage} onChange={feld(\"rechtsgrundlage\")} style={EINGABE}>\n"
    + "                <option value=\"\">nicht ausdrücklich gewählt (Fallback über Fundstelle)</option>\n"
    + "                {rechtsgrundlagen.map((rg) => <option key={rg} value={rg}>{RECHTSGRUNDLAGE_TEXT[rg] || rg}</option>)}\n"
    + "              </select></label>)}\n",
    "          <label style={FELD}>Art der Grundlage<select value={f.art} onChange={feld(\"art\")} style={EINGABE}>\n"
    + "            {Object.entries(GRENZE_GRUNDLAGE_ARTEN).map(([w, n]) => <option key={w} value={w}>{n}</option>)}</select></label>\n",
  ],
]);

export const B01_KERN_ZEILEN = STUECKE.reduce((s, [neu, alt]) => s + neu.split("\n").length - alt.split("\n").length, 0);
export const B01_KERN_INLINE = STUECKE.reduce(
  (n, [neu, alt]) => n + (neu.match(/style=\{\{/g) || []).length - (alt.match(/style=\{\{/g) || []).length, 0);

/** @param {string} datei @param {string} text */
export function ohneB01Pb3606Kern(datei, text) {
  if (!/(^|\/)src\/module\/kern\.jsx$/.test(datei)) return text;
  let aus = text;
  for (const [neu, alt] of STUECKE) {
    const i = aus.indexOf(neu);
    if (i < 0 || aus.indexOf(neu, i + 1) >= 0) {
      throw new Error(`B01-PB36-06-Nachtrag in src/module/kern.jsx nicht genau einmal gefunden: ${neu.slice(0, 60)}`);
    }
    aus = aus.slice(0, i) + alt + aus.slice(i + neu.length);
  }
  return aus;
}
