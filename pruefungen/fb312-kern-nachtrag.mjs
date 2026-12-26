/* ==========================================================================
   FB3-12 — Nachtrag für Pin-Prüfungen von src/module/kern.jsx

   Rechnet ausschließlich die drei bewussten Korrekturen aus FC-P2-FB312 exakt
   zurück (0 neue Inline-Stile, 0 neue Attribute, 0 Farbliterale):
     1. GrenzeEinstellung: Formularstand synchronisiert sich mit gespeichertem
        Parameter/Grundlage statt stale useState beim Neuladen/Entfernen.
     2. GrenzeEinstellung.entfernen: schickt beim Entfernen der letzten Grenze
        ausdrücklich leere Objekte ({}), damit branchenmoduleZusammen sie löscht.
     3. AuswahlGrenzeEinstellung: Formularstand synchronisiert sich mit
        gespeichertem Parameter/Grundlage statt stale useState.
   Fehlt ein Stück oder steht es mehrfach/anders da, wirft ohneFb312Nachtrag.
   ========================================================================== */

const GRENZE_STATE_NEU =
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
  + "  const feld = (x) => (ev) => setF((y) => ({ ...(y._quelle === quelle ? y : { ...start, _quelle: quelle }), [x]: ev.target.value }));\n";

const GRENZE_STATE_ALT =
  "  const [f, setF] = useState(() => ({\n"
  + "    wert: typeof wertGespeichert === \"number\" && wertGespeichert !== schema.standard ? String(wertGespeichert).replace(\".\", \",\") : \"\",\n"
  + "    art: (gespeichert && gespeichert.art) || \"tarifvertrag\", bezeichnung: (gespeichert && gespeichert.bezeichnung) || \"\",\n"
  + "    fundstelle: (gespeichert && gespeichert.fundstelle) || \"\", gueltigVon: (gespeichert && gespeichert.gueltigVon) || \"\",\n"
  + "    gueltigBis: (gespeichert && gespeichert.gueltigBis) || \"\" }));\n"
  + "  const feld = (x) => (ev) => setF((y) => ({ ...y, [x]: ev.target.value }));\n";

const GRENZE_ENTFERNEN_NEU =
  "    setze(mod.id, { ...rest,\n"
  + "      ...(Object.keys(parameter).length || wertGespeichert !== undefined ? { parameter } : {}),\n"
  + "      ...(Object.keys(grundlagen).length || gespeichert !== undefined ? { grundlagen } : {}) });\n";

const GRENZE_ENTFERNEN_ALT =
  "    setze(mod.id, { ...rest, ...(Object.keys(parameter).length ? { parameter } : {}), ...(Object.keys(grundlagen).length ? { grundlagen } : {}) });\n";

const AUSWAHL_STATE_NEU =
  "  const start = {\n"
  + "    wert: typeof wertGespeichert === \"string\" && werte.includes(wertGespeichert) ? wertGespeichert : standard,\n"
  + "    art: (gespeichert && gespeichert.art) || \"tarifvertrag\", bezeichnung: (gespeichert && gespeichert.bezeichnung) || \"\",\n"
  + "    fundstelle: (gespeichert && gespeichert.fundstelle) || \"\", gueltigVon: (gespeichert && gespeichert.gueltigVon) || \"\",\n"
  + "    gueltigBis: (gespeichert && gespeichert.gueltigBis) || \"\" };\n"
  + "  const quelle = JSON.stringify([mod.id, k, wertGespeichert === undefined ? null : [wertGespeichert],\n"
  + "    gespeichert ? [gespeichert.art || \"\", gespeichert.bezeichnung || \"\", gespeichert.fundstelle || \"\", gespeichert.gueltigVon || \"\", gespeichert.gueltigBis || \"\"] : null]);\n"
  + "  const [fStand, setF] = useState(() => ({ ...start, _quelle: quelle }));\n"
  + "  const f = fStand._quelle === quelle ? fStand : { ...start, _quelle: quelle };\n"
  + "  if (fStand._quelle !== quelle) setF(f);\n"
  + "  const feld = (x) => (ev) => setF((y) => ({ ...(y._quelle === quelle ? y : { ...start, _quelle: quelle }), [x]: ev.target.value }));\n";

const AUSWAHL_STATE_ALT =
  "  const [f, setF] = useState(() => ({\n"
  + "    wert: typeof wertGespeichert === \"string\" && werte.includes(wertGespeichert) ? wertGespeichert : standard,\n"
  + "    art: (gespeichert && gespeichert.art) || \"tarifvertrag\", bezeichnung: (gespeichert && gespeichert.bezeichnung) || \"\",\n"
  + "    fundstelle: (gespeichert && gespeichert.fundstelle) || \"\", gueltigVon: (gespeichert && gespeichert.gueltigVon) || \"\",\n"
  + "    gueltigBis: (gespeichert && gespeichert.gueltigBis) || \"\" }));\n"
  + "  const feld = (x) => (ev) => setF((y) => ({ ...y, [x]: ev.target.value }));\n";

/** [neu, alt] je Stück, in Quelltextreihenfolge. */
export const FB312_KERN_STUECKE = Object.freeze([
  [GRENZE_STATE_NEU, GRENZE_STATE_ALT],
  [GRENZE_ENTFERNEN_NEU, GRENZE_ENTFERNEN_ALT],
  [AUSWAHL_STATE_NEU, AUSWAHL_STATE_ALT],
]);

/** Zusätzliche Zeilen durch FB3-12 in kern.jsx (für den Zeilenzähler des Inventars). */
export const FB312_KERN_ZEILEN = FB312_KERN_STUECKE.reduce((s, [neu, alt]) => s + neu.split("\n").length - alt.split("\n").length, 0);

/** Zusätzliche Inline-Stile durch FB3-12 in kern.jsx (0). */
export const FB312_KERN_INLINE = FB312_KERN_STUECKE.reduce(
  (n, [neu, alt]) => n + (neu.match(/style=\{\{/g) || []).length - (alt.match(/style=\{\{/g) || []).length, 0);

/**
 * kern.jsx ohne den FB3-12-Nachtrag; andere Dateien unverändert.
 * @param {string} datei Pfad relativ zur Wurzel
 * @param {string} text
 */
export function ohneFb312Nachtrag(datei, text) {
  if (!/(^|\/)src\/module\/kern\.jsx$/.test(datei)) return text;
  let aus = text;
  for (const [neu, alt] of FB312_KERN_STUECKE) {
    const i = aus.indexOf(neu);
    if (i < 0 || aus.indexOf(neu, i + 1) >= 0) {
      throw new Error(`FB3-12-Nachtrag in src/module/kern.jsx nicht genau einmal gefunden: ${neu.slice(0, 60)}`);
    }
    aus = aus.slice(0, i) + alt + aus.slice(i + neu.length);
  }
  return aus;
}
