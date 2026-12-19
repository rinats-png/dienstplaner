/* ==========================================================================
   W20-A2 / W23-UI — Nachtrag für Pin-Prüfungen von src/module/kern.jsx

   GrenzeEinstellung rendert ausschließlich numerische E-3-Grenzen (typ === "zahl").
   W23-UI ergänzt AuswahlGrenzeEinstellung für Auswahlparameter mit E-3-Grundlagenpflicht
   (typ === "auswahl", wie bereitschaftsdienst.kontoModus) — 0 neue Inline-Stile/Farbliterale.
   ========================================================================== */

export const W20A_KERN_STUECKE = Object.freeze([
  [
    "  const gs = schema.grundlage;\n"
    + "  const einheit = gs.einheit || \"h\";\n"
    + "  const maxWert = typeof gs.gesetzMax === \"number\" ? gs.gesetzMax : schema.max;\n"
    + "  const feldLabel = einheit === \"h\" ? \"Grenze in Stunden\" : `Wert in ${einheit}`;\n"
    + "  const t = f.wert.trim().replace(\",\", \".\");\n"
    + "  const wert = /^\\d+(?:\\.\\d+)?$/.test(t) ? Number(t) : NaN;\n"
    + "  const grundlage = { art: f.art, bezeichnung: f.bezeichnung.trim(), fundstelle: f.fundstelle.trim(), gueltigVon: f.gueltigVon,\n"
    + "    ...(f.gueltigBis ? { gueltigBis: f.gueltigBis } : {}) };\n"
    + "  const basis = e && typeof e === \"object\" ? e : { an: false };\n"
    + "  const neu = { ...basis, parameter: { ...(basis.parameter || {}), [k]: wert }, grundlagen: { ...(basis.grundlagen || {}), [k]: grundlage } };\n"
    + "  const fehler = !t ? `${feldLabel} fehlt.` : Number.isNaN(wert) || !(wert > 0) ? `${feldLabel}: eine Zahl größer 0.` : pruefeModulEinstellung(mod.id, neu, liste);\n",
    "  const gs = schema.grundlage;\n"
    + "  const t = f.wert.trim().replace(\",\", \".\");\n"
    + "  const wert = /^\\d+(?:\\.\\d+)?$/.test(t) ? Number(t) : NaN;\n"
    + "  const grundlage = { art: f.art, bezeichnung: f.bezeichnung.trim(), fundstelle: f.fundstelle.trim(), gueltigVon: f.gueltigVon,\n"
    + "    ...(f.gueltigBis ? { gueltigBis: f.gueltigBis } : {}) };\n"
    + "  const basis = e && typeof e === \"object\" ? e : { an: false };\n"
    + "  const neu = { ...basis, parameter: { ...(basis.parameter || {}), [k]: wert }, grundlagen: { ...(basis.grundlagen || {}), [k]: grundlage } };\n"
    + "  const fehler = !t ? \"Grenze in Stunden fehlt.\" : Number.isNaN(wert) || !(wert > 0) ? \"Grenze in Stunden: eine Zahl größer 0.\" : pruefeModulEinstellung(mod.id, neu, liste);\n",
  ],
  [
    "        {stand.zustand === \"keine\" && (einheit === \"h\" ? \"Keine betriebliche Grenze eingetragen — keine Prüfung.\" : `Keine Abweichung eingetragen (Vorgabe: ${zahlText(schema.standard)}).`)}\n"
    + "        {stand.zustand === \"wirksam\" && `${zahlText(stand.wert)} ${einheit} · ${grenzeText(stand.grundlage)}, ${grundlageGueltigText(stand.grundlage)}.`}\n"
    + "        {stand.zustand === \"ausserhalb\" && `${zahlText(stand.wert)} ${einheit} · ${grenzeText(stand.grundlage)}, ${grundlageGueltigText(stand.grundlage)} — gilt heute nicht, nicht geprüft.`}\n"
    + "        {(stand.zustand === \"ohneGrundlage\" || stand.zustand === \"ueberGesetz\") && grenzeNichtWirksamText(stand, heuteTag())}\n"
    + "      </p>\n"
    + "      {gs.nichtGeprueft && <p style={{ margin: 0 }}><strong>Wird erfasst, aber noch nicht geprüft:</strong> CENTRIC meldet eine Überschreitung derzeit nirgends.</p>}\n"
    + "      <p style={{ margin: 0 }}>{gs.gesetzText\n"
    + "        ? `Ohne Grundlage gilt keine betriebliche Grenze. Das gesetzliche Schutzniveau darf nicht unterschritten werden: ${gs.gesetzText}. Die gesetzlichen Prüfungen der Arbeitszeit bleiben unverändert.`\n"
    + "        : `Ohne Grundlage gilt keine betriebliche Abweichung.${schema.text ? ` ${schema.text}` : \"\"}`}</p>\n"
    + "      {darfAendern && (\n"
    + "        <div style={{ display: \"grid\", gap: 6 }}>\n"
    + "          <label style={FELD}>{feldLabel}{typeof maxWert === \"number\" ? ` (höchstens ${zahlText(maxWert)})` : \"\"}\n",
    "        {stand.zustand === \"keine\" && \"Keine betriebliche Grenze eingetragen — keine Prüfung.\"}\n"
    + "        {stand.zustand === \"wirksam\" && `${zahlText(stand.wert)} h · ${grenzeText(stand.grundlage)}, ${grundlageGueltigText(stand.grundlage)}.`}\n"
    + "        {stand.zustand === \"ausserhalb\" && `${zahlText(stand.wert)} h · ${grenzeText(stand.grundlage)}, ${grundlageGueltigText(stand.grundlage)} — gilt heute nicht, nicht geprüft.`}\n"
    + "        {(stand.zustand === \"ohneGrundlage\" || stand.zustand === \"ueberGesetz\") && grenzeNichtWirksamText(stand, heuteTag())}\n"
    + "      </p>\n"
    + "      {gs.nichtGeprueft && <p style={{ margin: 0 }}><strong>Wird erfasst, aber noch nicht geprüft:</strong> CENTRIC meldet eine Überschreitung derzeit nirgends.</p>}\n"
    + "      <p style={{ margin: 0 }}>Ohne Grundlage gilt keine betriebliche Grenze. Das gesetzliche Schutzniveau darf nicht unterschritten werden: {gs.gesetzText}.\n"
    + "        Die gesetzlichen Prüfungen der Arbeitszeit bleiben unverändert.</p>\n"
    + "      {darfAendern && (\n"
    + "        <div style={{ display: \"grid\", gap: 6 }}>\n"
    + "          <label style={FELD}>Grenze in Stunden (höchstens {zahlText(gs.gesetzMax)})\n",
  ],
  [
    "\n/**\n * Einstellungsmaske eines Auswahlparameters mit E-3-Grundlagenpflicht (z. B. bereitschaftsdienst.kontoModus).\n"
    + " * Dieselbe Prüfung wie der Server (pruefeModulEinstellung); gespeichert wird über setze.\n"
    + " * @param {{ m: any, mod: any, k: string, schema: any, e: any, liste: readonly any[], darfAendern: boolean, setze: (id: string, wert: any) => void }} props\n"
    + " */\n"
    + "export function AuswahlGrenzeEinstellung({ m, mod, k, schema, e, liste, darfAendern, setze }) {\n"
    + "  const gespeichert = e && e.grundlagen && typeof e.grundlagen === \"object\" ? e.grundlagen[k] : undefined;\n"
    + "  const wertGespeichert = e && e.parameter && typeof e.parameter === \"object\" ? e.parameter[k] : undefined;\n"
    + "  const standard = schema.standard;\n"
    + "  const werte = Array.isArray(schema.werte) ? schema.werte : [];\n"
    + "  const [f, setF] = useState(() => ({\n"
    + "    wert: typeof wertGespeichert === \"string\" && werte.includes(wertGespeichert) ? wertGespeichert : standard,\n"
    + "    art: (gespeichert && gespeichert.art) || \"tarifvertrag\", bezeichnung: (gespeichert && gespeichert.bezeichnung) || \"\",\n"
    + "    fundstelle: (gespeichert && gespeichert.fundstelle) || \"\", gueltigVon: (gespeichert && gespeichert.gueltigVon) || \"\",\n"
    + "    gueltigBis: (gespeichert && gespeichert.gueltigBis) || \"\" }));\n"
    + "  const feld = (x) => (ev) => setF((y) => ({ ...y, [x]: ev.target.value }));\n"
    + "  const stand = betrieblicheGrenzeStand(m, mod.id, k, heuteTag(), liste);\n"
    + "  const gs = schema.grundlage;\n"
    + "  const weichtAb = f.wert !== standard;\n"
    + "  const grundlage = { art: f.art, bezeichnung: f.bezeichnung.trim(), fundstelle: f.fundstelle.trim(), gueltigVon: f.gueltigVon,\n"
    + "    ...(f.gueltigBis ? { gueltigBis: f.gueltigBis } : {}) };\n"
    + "  const basis = e && typeof e === \"object\" ? e : { an: false };\n"
    + "  const { [k]: _gAlt, ...grundlagenOhne } = basis.grundlagen || {}; void _gAlt;\n"
    + "  const neuGrundlagen = weichtAb ? { ...grundlagenOhne, [k]: grundlage } : grundlagenOhne;\n"
    + "  const { parameter: _pAlt, grundlagen: _ggAlt, ...basisRest } = basis; void _pAlt; void _ggAlt;\n"
    + "  const hatGrundlageAlt = !!(basis.grundlagen && typeof basis.grundlagen === \"object\" && Object.prototype.hasOwnProperty.call(basis.grundlagen, k));\n"
    + "  const neu = { ...basisRest, parameter: { ...(basis.parameter || {}), [k]: f.wert },\n"
    + "    ...(Object.keys(neuGrundlagen).length || hatGrundlageAlt ? { grundlagen: neuGrundlagen } : {}) };\n"
    + "  const fehler = pruefeModulEinstellung(mod.id, neu, liste);\n"
    + "  const entfernen = () => {\n"
    + "    const { [k]: _w, ...parameter } = basis.parameter || {}; void _w;\n"
    + "    setze(mod.id, { ...basisRest,\n"
    + "      ...(Object.keys(parameter).length || wertGespeichert !== undefined ? { parameter } : {}),\n"
    + "      ...(Object.keys(grundlagenOhne).length || gespeichert !== undefined ? { grundlagen: grundlagenOhne } : {}) });\n"
    + "  };\n"
    + "  const id = `auswahl-${mod.id}-${k}`;\n"
    + "  const aktuellerWert = stand.wert !== undefined ? String(stand.wert) : (typeof wertGespeichert === \"string\" ? wertGespeichert : String(standard));\n"
    + "  const wertLabel = (w) => (w === \"aus\" ? \"aus (Vorgabe, nur neben dem Ist)\"\n"
    + "    : w === \"arbeitszeit\" ? \"arbeitszeit (Bereitschaft voll, Rufbereitschaft nur Inanspruchnahme)\"\n"
    + "    : w === \"faktor\" ? \"faktor (Inanspruchnahme voll, übrige Zeit mit Stufenfaktor)\"\n"
    + "    : w);\n"
    + "  return (\n"
    + "    <section aria-label={gs.bezeichnung} style={RAHMEN}>\n"
    + "      <h4>{gs.bezeichnung}</h4>\n"
    + "      <p>\n"
    + "        {stand.zustand === \"keine\" && `Vorgabe „${aktuellerWert}“ — keine Abweichung eingetragen.`}\n"
    + "        {stand.zustand === \"wirksam\" && `„${aktuellerWert}“ · ${grenzeText(stand.grundlage)}, ${grundlageGueltigText(stand.grundlage)}.`}\n"
    + "        {stand.zustand === \"ausserhalb\" && `„${aktuellerWert}“ · ${grenzeText(stand.grundlage)}, ${grundlageGueltigText(stand.grundlage)} — gilt heute nicht, nicht wirksam.`}\n"
    + "        {(stand.zustand === \"ohneGrundlage\" || stand.zustand === \"ueberGesetz\") && grenzeNichtWirksamText(stand, heuteTag())}\n"
    + "      </p>\n"
    + "      {schema.text && <p>{schema.text}</p>}\n"
    + "      <p>Ohne Grundlage gilt keine Abweichung von „{standard}“.</p>\n"
    + "      {darfAendern && (\n"
    + "        <div style={FELD}>\n"
    + "          <label style={FELD} htmlFor={`${id}-wert`}>Auswahl\n"
    + "            <select id={`${id}-wert`} value={f.wert} onChange={feld(\"wert\")} style={EINGABE}>\n"
    + "              {werte.map((w) => <option key={w} value={w}>{wertLabel(w)}</option>)}\n"
    + "            </select></label>\n"
    + "          {weichtAb && (<>\n"
    + "            <label style={FELD}>Art der Grundlage<select value={f.art} onChange={feld(\"art\")} style={EINGABE}>\n"
    + "              {Object.entries(GRENZE_GRUNDLAGE_ARTEN).map(([w, n]) => <option key={w} value={w}>{n}</option>)}</select></label>\n"
    + "            <label style={FELD}>Bezeichnung (z. B. Name und Stand des Tarifvertrags)\n"
    + "              <input value={f.bezeichnung} maxLength={GRENZ_TEXT_MAX} onChange={feld(\"bezeichnung\")} style={EINGABE} /></label>\n"
    + "            <label style={FELD}>Fundstelle (z. B. § oder Abschnitt)\n"
    + "              <input value={f.fundstelle} maxLength={GRENZ_TEXT_MAX} onChange={feld(\"fundstelle\")} style={EINGABE} /></label>\n"
    + "            <label style={FELD}>Gültig ab<input type=\"date\" value={f.gueltigVon} onChange={feld(\"gueltigVon\")} style={EINGABE} /></label>\n"
    + "            <label style={FELD}>Gültig bis (optional)<input type=\"date\" value={f.gueltigBis} onChange={feld(\"gueltigBis\")} style={EINGABE} /></label>\n"
    + "          </>)}\n"
    + "          {fehler && <p role=\"alert\">{fehler}</p>}\n"
    + "          <div style={FELD}>\n"
    + "            <button type=\"button\" disabled={!!fehler} onClick={() => setze(mod.id, neu)}>Auswahl speichern</button>\n"
    + "            {(wertGespeichert !== undefined || gespeichert !== undefined) && <button type=\"button\" onClick={entfernen}>Auf Vorgabe zurücksetzen</button>}\n"
    + "          </div>\n"
    + "        </div>)}\n"
    + "    </section>);\n"
    + "}\n",
    "",
  ],
  [
    "      {an && !nurLesen && Object.entries(mod.parameter || {}).filter(([, s]) => s && s.grundlage && (s.typ === \"zahl\" || s.typ === \"auswahl\")).map(([k, s]) => (\n"
    + "        s.typ === \"auswahl\"\n"
    + "          ? <AuswahlGrenzeEinstellung key={k} m={m} mod={mod} k={k} schema={s} e={e} liste={liste} darfAendern={schaltbar} setze={setze} />\n"
    + "          : <GrenzeEinstellung key={k} m={m} mod={mod} k={k} schema={s} e={e} liste={liste} darfAendern={schaltbar} setze={setze} />))}\n",
    "      {an && !nurLesen && Object.entries(mod.parameter || {}).filter(([, s]) => s && s.grundlage).map(([k, s]) => (\n"
    + "        <GrenzeEinstellung key={k} m={m} mod={mod} k={k} schema={s} e={e} liste={liste} darfAendern={schaltbar} setze={setze} />))}\n",
  ],
]);

/** Zusätzliche Zeilen durch W20-A2/W23-UI in kern.jsx (für Zeilenzähler des Inventars). */
export const W20A_KERN_ZEILEN = W20A_KERN_STUECKE.reduce((s, [neu, alt]) => s + neu.split("\n").length - alt.split("\n").length, 0);

/** Zusätzliche Inline-Stile durch W20-A2/W23-UI in kern.jsx (0). */
export const W20A_KERN_INLINE = W20A_KERN_STUECKE.reduce(
  (n, [neu, alt]) => n + (neu.match(/style=\{\{/g) || []).length - (alt.match(/style=\{\{/g) || []).length, 0);

/** @param {string} datei @param {string} text */
export function ohneW20aNachtrag(datei, text) {
  if (!/(^|\/)src\/module\/kern\.jsx$/.test(datei)) return text;
  let aus = text;
  for (const [neu, alt] of W20A_KERN_STUECKE) {
    const i = aus.indexOf(neu);
    if (i < 0 || aus.indexOf(neu, i + 1) >= 0) {
      throw new Error("W20-A2-Nachtrag in src/module/kern.jsx nicht genau einmal gefunden — Nachtrag nachziehen.");
    }
    aus = aus.slice(0, i) + alt + aus.slice(i + neu.length);
  }
  return aus;
}
