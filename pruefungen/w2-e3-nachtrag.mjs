/* ==========================================================================
   E-3 (Betreiberentscheidung 2026-12-03) — Nachtrag für Pin-Prüfungen von src/module/kern.jsx

   E-3 ergänzt in kern.jsx die Einstellungsmaske der betrieblichen Arbeitszeitgrenzen (GrenzeEinstellung, Import, Kopfkommentar,
   Einhängung in ModulZeile). Prüfungen, die kern.jsx byte- oder attributgenau gegen eine ältere Basis pinnen
   (v4-3b-branchenmodule), rechnen diese bewusste Abweichung hier exakt zurück — und nur sie: Fehlt ein Stück oder steht es
   anders da, wirft die Funktion (dann ist der Nachtrag nachzuziehen, nicht die Prüfung zu lockern).
   Geprüft wird E-3 selbst in pruefungen/w2-e3-grenzen.test.js.
   W251 (2026-12-07): Die Maske enthält zusätzlich die Zeile „noch nicht geprüft“ (Höchstarbeitszeit Bereitschaft).
   ========================================================================== */

/** [neu, alt] je Stück, in Quelltextreihenfolge. */
export const W2_E3_KERN_STUECKE = Object.freeze([
[
"        (branchenmoduleZusammen) — diese Ansicht vertraut sich selbst nicht.\n     1a. Betriebliche Arbeitszeitgrenzen (E-3): je Parameter mit Grundlagenpflicht Wert, Art der Grundlage\n        (Tarifvertrag/Betriebsvereinbarung), Bezeichnung, Fundstelle, Gültigkeit — angezeigt als „betriebliche\n        Grenze nach <Grundlage>“, nie als gesetzlich; nie über der gesetzlichen Obergrenze (Server prüft erneut).\n",
"        (branchenmoduleZusammen) — diese Ansicht vertraut sich selbst nicht.\n"
],
[
"import { BRANCHENMODULE, modulEinstellung, modulZustand, modulNurLesen, MITBESTIMMUNG_HINWEIS, GRUNDLAGE_MAX,\n  pruefeRegelwert, regelwertMigrieren, pruefeModulEinstellung, betrieblicheGrenzeStand, grenzeText, grundlageGueltigText,\n  grenzeNichtWirksamText, GRENZE_GRUNDLAGE_ARTEN, GRENZ_TEXT_MAX } from \"../../server/lib/branchenmodule.mjs\";\n",
"import { BRANCHENMODULE, modulEinstellung, modulZustand, modulNurLesen, MITBESTIMMUNG_HINWEIS, GRUNDLAGE_MAX,\n  pruefeRegelwert, regelwertMigrieren } from \"../../server/lib/branchenmodule.mjs\";\n"
],
[
"\nconst zahlText = (n) => String(n).replace(\".\", \",\");\n\n/**\n * Einstellungsmaske einer betrieblichen Arbeitszeitgrenze (E-3). Dieselbe Prüfung wie der Server\n * (pruefeModulEinstellung); gespeichert wird über setze (branchenmoduleZusammen prüft org.edit und alles noch einmal).\n * @param {{ m: any, mod: any, k: string, schema: any, e: any, liste: readonly any[], darfAendern: boolean, setze: (id: string, wert: any) => void }} props\n */\nexport function GrenzeEinstellung({ m, mod, k, schema, e, liste, darfAendern, setze }) {\n  const gespeichert = e && e.grundlagen && typeof e.grundlagen === \"object\" ? e.grundlagen[k] : undefined;\n  const wertGespeichert = e && e.parameter && typeof e.parameter === \"object\" ? e.parameter[k] : undefined;\n  const [f, setF] = useState(() => ({\n    wert: typeof wertGespeichert === \"number\" && wertGespeichert !== schema.standard ? String(wertGespeichert).replace(\".\", \",\") : \"\",\n    art: (gespeichert && gespeichert.art) || \"tarifvertrag\", bezeichnung: (gespeichert && gespeichert.bezeichnung) || \"\",\n    fundstelle: (gespeichert && gespeichert.fundstelle) || \"\", gueltigVon: (gespeichert && gespeichert.gueltigVon) || \"\",\n    gueltigBis: (gespeichert && gespeichert.gueltigBis) || \"\" }));\n  const feld = (x) => (ev) => setF((y) => ({ ...y, [x]: ev.target.value }));\n  const stand = betrieblicheGrenzeStand(m, mod.id, k, heuteTag(), liste);\n  const gs = schema.grundlage;\n  const t = f.wert.trim().replace(\",\", \".\");\n  const wert = /^\\d+(?:\\.\\d+)?$/.test(t) ? Number(t) : NaN;\n  const grundlage = { art: f.art, bezeichnung: f.bezeichnung.trim(), fundstelle: f.fundstelle.trim(), gueltigVon: f.gueltigVon,\n    ...(f.gueltigBis ? { gueltigBis: f.gueltigBis } : {}) };\n  const basis = e && typeof e === \"object\" ? e : { an: false };\n  const neu = { ...basis, parameter: { ...(basis.parameter || {}), [k]: wert }, grundlagen: { ...(basis.grundlagen || {}), [k]: grundlage } };\n  const fehler = !t ? \"Grenze in Stunden fehlt.\" : Number.isNaN(wert) || !(wert > 0) ? \"Grenze in Stunden: eine Zahl größer 0.\" : pruefeModulEinstellung(mod.id, neu, liste);\n  const entfernen = () => {\n    const { [k]: _w, ...parameter } = basis.parameter || {}; void _w;\n    const { [k]: _g, ...grundlagen } = basis.grundlagen || {}; void _g;\n    const { parameter: _p, grundlagen: _gg, ...rest } = basis; void _p; void _gg;\n    setze(mod.id, { ...rest, ...(Object.keys(parameter).length ? { parameter } : {}), ...(Object.keys(grundlagen).length ? { grundlagen } : {}) });\n  };\n  const id = `grenze-${mod.id}-${k}`;\n  return (\n    <section aria-label={gs.bezeichnung} style={{ ...RAHMEN, marginTop: 8, display: \"grid\", gap: 6 }}>\n      <h4 style={{ margin: 0, fontSize: 14 }}>{gs.bezeichnung}</h4>\n      <p style={{ margin: 0 }}>\n        {stand.zustand === \"keine\" && \"Keine betriebliche Grenze eingetragen — keine Prüfung.\"}\n        {stand.zustand === \"wirksam\" && `${zahlText(stand.wert)} h · ${grenzeText(stand.grundlage)}, ${grundlageGueltigText(stand.grundlage)}.`}\n        {stand.zustand === \"ausserhalb\" && `${zahlText(stand.wert)} h · ${grenzeText(stand.grundlage)}, ${grundlageGueltigText(stand.grundlage)} — gilt heute nicht, nicht geprüft.`}\n        {(stand.zustand === \"ohneGrundlage\" || stand.zustand === \"ueberGesetz\") && grenzeNichtWirksamText(stand, heuteTag())}\n      </p>\n      {gs.nichtGeprueft && <p style={{ margin: 0 }}><strong>Wird erfasst, aber noch nicht geprüft:</strong> CENTRIC meldet eine Überschreitung derzeit nirgends.</p>}\n      <p style={{ margin: 0 }}>Ohne Grundlage gilt keine betriebliche Grenze. Das gesetzliche Schutzniveau darf nicht unterschritten werden: {gs.gesetzText}.\n        Die gesetzlichen Prüfungen der Arbeitszeit bleiben unverändert.</p>\n      {darfAendern && (\n        <div style={{ display: \"grid\", gap: 6 }}>\n          <label style={FELD}>Grenze in Stunden (höchstens {zahlText(gs.gesetzMax)})\n            <input id={`${id}-wert`} value={f.wert} inputMode=\"decimal\" onChange={feld(\"wert\")} style={EINGABE} /></label>\n          <label style={FELD}>Art der Grundlage<select value={f.art} onChange={feld(\"art\")} style={EINGABE}>\n            {Object.entries(GRENZE_GRUNDLAGE_ARTEN).map(([w, n]) => <option key={w} value={w}>{n}</option>)}</select></label>\n          <label style={FELD}>Bezeichnung (z. B. Name und Stand des Tarifvertrags)\n            <input value={f.bezeichnung} maxLength={GRENZ_TEXT_MAX} onChange={feld(\"bezeichnung\")} style={EINGABE} /></label>\n          <label style={FELD}>Fundstelle (z. B. § oder Abschnitt)\n            <input value={f.fundstelle} maxLength={GRENZ_TEXT_MAX} onChange={feld(\"fundstelle\")} style={EINGABE} /></label>\n          <label style={FELD}>Gültig ab<input type=\"date\" value={f.gueltigVon} onChange={feld(\"gueltigVon\")} style={EINGABE} /></label>\n          <label style={FELD}>Gültig bis (optional)<input type=\"date\" value={f.gueltigBis} onChange={feld(\"gueltigBis\")} style={EINGABE} /></label>\n          {fehler && <p role=\"alert\" style={{ margin: 0 }}>{fehler}</p>}\n          <div style={{ display: \"flex\", gap: 8, flexWrap: \"wrap\" }}>\n            <button type=\"button\" disabled={!!fehler} onClick={() => setze(mod.id, neu)}>Grenze speichern</button>\n            {(wertGespeichert !== undefined || gespeichert !== undefined) && <button type=\"button\" onClick={entfernen}>Grenze entfernen</button>}\n          </div>\n        </div>)}\n    </section>);\n}\n\n",
"\n"
],
[
"        <AusnahmewegKarte m={m} mod={mod} onAusfuehren={onAusnahme} />)}\n      {an && !nurLesen && Object.entries(mod.parameter || {}).filter(([, s]) => s && s.grundlage).map(([k, s]) => (\n        <GrenzeEinstellung key={k} m={m} mod={mod} k={k} schema={s} e={e} liste={liste} darfAendern={schaltbar} setze={setze} />))}\n",
"        <AusnahmewegKarte m={m} mod={mod} onAusfuehren={onAusnahme} />)}\n"
]
]);

/** Zusätzliche Zeilen durch E-3 in kern.jsx (für Zeilenzähler des Inventars). */
export const W2_E3_KERN_ZEILEN = W2_E3_KERN_STUECKE.reduce((s, [neu, alt]) => s + neu.split("\n").length - alt.split("\n").length, 0);

/**
 * kern.jsx ohne den E-3-Nachtrag; andere Dateien unverändert.
 * @param {string} datei Pfad relativ zur Wurzel
 * @param {string} text
 */
export function ohneW2E3Nachtrag(datei, text) {
  if (!/(^|\/)src\/module\/kern\.jsx$/.test(datei)) return text;
  let aus = text;
  for (const [neu, alt] of W2_E3_KERN_STUECKE) {
    const i = aus.indexOf(neu);
    if (i < 0 || aus.indexOf(neu, i + 1) >= 0) throw new Error("E-3-Nachtrag in src/module/kern.jsx nicht genau einmal gefunden — Nachtrag nachziehen.");
    aus = aus.slice(0, i) + alt + aus.slice(i + neu.length);
  }
  return aus;
}
