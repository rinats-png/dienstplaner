/* Nachtrag Telefon-Durchgang Beschäftigte (13.12.2026): App.jsx lädt einen veralteten Stand nach (Netz zurück, lange im
   Hintergrund, Stand aus dem Gerätespeicher; +28 Zeilen); verfuegbarkeit.jsx passt am Telefon ins Blatt und „Fertig“
   speichert. Kein Radius, keine Farbe. Die Rückrechnung nimmt genau diese Stellen wörtlich zurück (je genau einmal).
   Prüfung des Inhalts: e2e/telefon-beschaeftigte.spec.mjs. */
const PAARE = Object.freeze({
 "src/App.jsx": [
  [
   "  useEffect(() => {\n    /* Ein Stand aus dem Speicher des Dienstarbeiters bleibt gekennzeichnet, bis er neu geladen ist (Effekt unten). */\n    const wieder = () => { setOffline((o) => (o && o.geholt ? o : null)); };\n    const weg = () => setOffline((o) => o || { geholt: null });\n",
   "  useEffect(() => {\n    const wieder = () => { setOffline(null); };\n    const weg = () => setOffline((o) => o || { geholt: null });\n"
  ],
  [
   "      window.removeEventListener(\"offline\", weg); };\n  }, []);\n\n  /* Veralteter Stand: nach Rückkehr des Netzes, bei Rückkehr in den Vordergrund nach mindestens fünf Minuten und solange\n     der gespeicherte Stand gezeigt wird, den Serverstand nachladen — serverstandNachladen übernimmt nur ohne ausstehende Arbeit. */\n  const serverstandRef = useRef(null);\n  const ausSpeicherRef = useRef(false);\n  ausSpeicherRef.current = !!(offline && offline.geholt);\n  useEffect(() => {\n    let verborgenSeit = null;\n    const nachladen = async () => {\n      if (serverstandRef.current && await serverstandRef.current()) setOffline(null);\n    };\n    const sichtbar = () => {\n      if (document.visibilityState === \"hidden\") { verborgenSeit = verborgenSeit || Date.now(); return; }\n      const lange = verborgenSeit !== null && Date.now() - verborgenSeit >= 5 * 60000;\n      verborgenSeit = null;\n      if (lange || ausSpeicherRef.current) nachladen();\n    };\n    const vorn = () => { if (ausSpeicherRef.current) nachladen(); };\n    window.addEventListener(\"online\", nachladen);\n    window.addEventListener(\"focus\", vorn);\n    document.addEventListener(\"visibilitychange\", sichtbar);\n    return () => { window.removeEventListener(\"online\", nachladen); window.removeEventListener(\"focus\", vorn);\n      document.removeEventListener(\"visibilitychange\", sichtbar); };\n  }, []);\n",
   "      window.removeEventListener(\"offline\", weg); };\n  }, []);\n"
  ],
  [
   "            setDb(naechster);\n            return true;\n          }\n",
   "            setDb(naechster);\n            return;\n          }\n"
  ],
  [
   "      }\n      if (!spiegeln) return false;   // nur nachladen (Effekt „Veralteter Stand“): nichts zu spiegeln\n      upd(spiegeln);\n",
   "      }\n      upd(spiegeln);\n"
  ],
  [
   "      setDb((s) => { verlauf.current = []; return s; });\n      return false;\n    };\n    serverstandRef.current = serverstandNachladen;\n    modulstandBeobachten(serverstandNachladen, undefined, melde);\n",
   "      setDb((s) => { verlauf.current = []; return s; });\n    };\n    modulstandBeobachten(serverstandNachladen, undefined, melde);\n"
  ]
 ],
 "src/ansichten/verfuegbarkeit.jsx": [
  [
   "    : { aktiv: false, raster: Array(21).fill(true) });\n  const [anfang] = useState(() => JSON.stringify(v));\n  if (!p) return null;\n  const speichern = () => { akt.setzeVerfuegbarkeit(p.id, v); onClose(); };\n  const um = (i) => setV({ ...v, raster: v.raster.map((x, k) => (k === i ? !x : x)) });\n",
   "    : { aktiv: false, raster: Array(21).fill(true) });\n  if (!p) return null;\n  const um = (i) => setV({ ...v, raster: v.raster.map((x, k) => (k === i ? !x : x)) });\n"
  ],
  [
   "  return (\n    /* „Fertig“ oben speichert geänderte Angaben; verworfen wird nur mit „Abbrechen“ oder nach Rückfrage. */\n    <Sheet open onClose={JSON.stringify(v) === anfang ? onClose : speichern} onVerwerfen={onClose}\n      titel={`Verfügbarkeit · ${p.vorname} ${p.nachname}`} width={620}>\n      <div style={{ fontSize: 14.5, color: C.dim, lineHeight: 1.55, marginBottom: 20 }}>\n",
   "  return (\n    <Sheet open onClose={onClose} titel={`Verfügbarkeit · ${p.vorname} ${p.nachname}`} width={620}>\n      <div style={{ fontSize: 14.5, color: C.dim, lineHeight: 1.55, marginBottom: 20 }}>\n"
  ],
  [
   "\n      <label className=\"karte\" data-aendert=\"\" style={{ display: \"flex\", alignItems: \"center\", gap: 13, padding: 16,\n        marginBottom: 20, cursor: \"pointer\" }}>\n",
   "\n      <label className=\"karte\" style={{ display: \"flex\", alignItems: \"center\", gap: 13, padding: 16,\n        marginBottom: 20, cursor: \"pointer\" }}>\n"
  ],
  [
   "      <div style={{ opacity: v.aktiv ? 1 : .42, pointerEvents: v.aktiv ? \"auto\" : \"none\" }}>\n        <div className=\"vf-raster\" style={{ marginBottom: 8 }}>\n          <div className=\"vf-leer\" />\n          {DOW.map((d, i) => (\n",
   "      <div style={{ opacity: v.aktiv ? 1 : .42, pointerEvents: v.aktiv ? \"auto\" : \"none\" }}>\n        <div style={{ display: \"grid\", gridTemplateColumns: \"104px repeat(7,1fr)\", gap: 7, marginBottom: 8 }}>\n          <div />\n          {DOW.map((d, i) => (\n"
  ],
  [
   "        {FENSTER.map((f) => (\n          <div key={f.id} className=\"vf-raster\" style={{ marginBottom: 7 }}>\n            <button data-aendert=\"\" onClick={() => zeile(f.id)} className=\"btn btn-sm btn-quiet vf-zeile\"\n              style={{ justifyContent: \"flex-start\", textAlign: \"left\" }}>{f.name}</button>\n",
   "        {FENSTER.map((f) => (\n          <div key={f.id} style={{ display: \"grid\", gridTemplateColumns: \"104px repeat(7,1fr)\", gap: 7, marginBottom: 7 }}>\n            <button onClick={() => zeile(f.id)} className=\"btn btn-sm btn-quiet\"\n              style={{ justifyContent: \"flex-start\", textAlign: \"left\" }}>{f.name}</button>\n"
  ],
  [
   "              return (\n                <button key={d} data-aendert=\"\" onClick={() => um(i)} aria-label={`${DOW[d]}, ${f.name}`} aria-pressed={!!an}\n                  style={{ height: 46, minWidth: 0, padding: 0, borderRadius: \"var(--v4-r-mittel)\", border: \"none\", cursor: \"pointer\",\n                    background: an ? C.okLight : C.bg,\n",
   "              return (\n                <button key={d} onClick={() => um(i)} aria-label={`${DOW[d]}, ${f.name}`} aria-pressed={!!an}\n                  style={{ height: 46, borderRadius: \"var(--v4-r-mittel)\", border: \"none\", cursor: \"pointer\",\n                    background: an ? C.okLight : C.bg,\n"
  ],
  [
   "        <Btn kind=\"quiet\" onClick={onClose}>Abbrechen</Btn>\n        <Btn kind=\"primary\" onClick={speichern}>Speichern</Btn>\n      </div>\n",
   "        <Btn kind=\"quiet\" onClick={onClose}>Abbrechen</Btn>\n        <Btn kind=\"primary\" onClick={() => { akt.setzeVerfuegbarkeit(p.id, v); onClose(); }}>Speichern</Btn>\n      </div>\n"
  ]
 ]
});

export function ohneTelefon1213(datei, text) {
  return (PAARE[datei] || []).reduce((t, [neu, alt]) => {
    if (t.split(neu).length !== 2) throw new Error("Nachtrag Telefon 13.12. nicht genau einmal in " + datei);
    return t.replace(neu, () => alt);
  }, text);
}
