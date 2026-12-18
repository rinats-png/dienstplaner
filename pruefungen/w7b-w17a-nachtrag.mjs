/* ==========================================================================
   W7-B (6d9c7a2aa) und W17-A — Nachtrag für Pin-Prüfungen von src/module/kern.jsx

   - W7-B: Art.-16-Nachtrag-Hinweis und Sperre in AusnahmewegKarte (+7 Zeilen,
     +1 Inline-Stil margin: 0).
   - W17-A: Rückfall für dienstId/einheitId in Oberflaechen, falls die gewählte
     Dienstart oder Einheit gelöscht oder archiviert wurde (+2 Zeilen, 0 Inline-Stile).
   Prüfungen, die kern.jsx byte- oder attributgenau gegen die Basis pinnen
   (v4-3b-branchenmodule), rechnen genau diese Stellen exakt zurück — fehlt ein
   Stück oder steht es anders da, wirft die Funktion.
   ========================================================================== */

/** [neu, alt] je Stück, in Quelltextreihenfolge. */
export const W7B_W17A_KERN_STUECKE = Object.freeze([
  [
    "  const nachtragAn = Array.isArray(m && m.modulBerichtigungen);\n"
    + "  const [f, setF] = useState(() => {\n"
    + "    const start = anfang || leeresFormular();\n"
    + "    return nachtragAn && start.art === \"berichtigung\" ? { ...start, art: \"loeschung\", grund: \"art17\" } : start;\n"
    + "  });\n"
    + "  const [schritt, setSchritt] = useState(anfang && anfang.schritt === \"bestaetigen\" && !(nachtragAn && anfang.art === \"berichtigung\") ? \"bestaetigen\" : \"formular\");\n",
    "  const [f, setF] = useState(() => anfang || leeresFormular());\n"
    + "  const [schritt, setSchritt] = useState(anfang && anfang.schritt === \"bestaetigen\" ? \"bestaetigen\" : \"formular\");\n",
  ],
  [
    "  const angabe = nachtragAn && f.art === \"berichtigung\"\n"
    + "    ? { fehler: \"Berichtigungen nach Art. 16 DSGVO laufen als Nachtrag im Bereich „Datenschutz“.\" }\n"
    + "    : ausnahmeAngabe(m, mod, f);\n",
    "  const angabe = ausnahmeAngabe(m, mod, f);\n",
  ],
  [
    "  const art = (a) => setF((x) => ({ ...x, art: nachtragAn ? \"loeschung\" : a, grund: AUSNAHME_GRUND_ARTEN[x.grund] && AUSNAHME_GRUND_ARTEN[x.grund].includes(nachtragAn ? \"loeschung\" : a) ? x.grund\n"
    + "    : ((nachtragAn ? \"loeschung\" : a) === \"loeschung\" ? \"art17\" : \"art16\") }));\n",
    "  const art = (a) => setF((x) => ({ ...x, art: a, grund: AUSNAHME_GRUND_ARTEN[x.grund] && AUSNAHME_GRUND_ARTEN[x.grund].includes(a) ? x.grund\n"
    + "    : (a === \"loeschung\" ? \"art17\" : \"art16\") }));\n",
  ],
  [
    "          <option value=\"loeschung\">Löschung</option>{!nachtragAn && <option value=\"berichtigung\">Berichtigung</option>}</select></label>\n"
    + "        {nachtragAn && <p style={{ margin: 0 }}>Berichtigungen nach Art. 16 DSGVO laufen als Nachtrag im Bereich „Datenschutz“ (das Original bleibt erhalten).</p>}\n",
    "          <option value=\"loeschung\">Löschung</option><option value=\"berichtigung\">Berichtigung</option></select></label>\n",
  ],
  [
    "  const [dienstWahl, setDienstId] = useState(dienstarten[0] ? dienstarten[0].id : \"\");\n"
    + "  const [einheitWahl, setEinheitId] = useState(einheiten[0] ? einheiten[0].id : \"\");\n"
    + "  const dienstId = (dienstarten.find((d) => String(d.id) === String(dienstWahl)) || dienstarten[0] || { id: \"\" }).id;\n"
    + "  const einheitId = (einheiten.find((e) => String(e.id) === String(einheitWahl)) || einheiten[0] || { id: \"\" }).id;\n",
    "  const [dienstId, setDienstId] = useState(dienstarten[0] ? dienstarten[0].id : \"\");\n"
    + "  const [einheitId, setEinheitId] = useState(einheiten[0] ? einheiten[0].id : \"\");\n",
  ],
]);

/** Zusätzliche Zeilen durch W7-B und W17-A in kern.jsx (für Zeilenzähler des Inventars). */
export const W7B_W17A_KERN_ZEILEN = W7B_W17A_KERN_STUECKE.reduce((s, [neu, alt]) => s + neu.split("\n").length - alt.split("\n").length, 0);

/** Zusätzliche Inline-Stile durch W7-B und W17-A in kern.jsx (für den Zähler des Inventars). */
export const W7B_W17A_KERN_INLINE = W7B_W17A_KERN_STUECKE.reduce(
  (n, [neu, alt]) => n + (neu.match(/style=\{\{/g) || []).length - (alt.match(/style=\{\{/g) || []).length, 0);

/**
 * kern.jsx ohne den W7-B-/W17-A-Nachtrag; andere Dateien unverändert.
 * @param {string} datei Pfad relativ zur Wurzel
 * @param {string} text
 */
export function ohneW7bW17aNachtrag(datei, text) {
  if (!/(^|\/)src\/module\/kern\.jsx$/.test(datei)) return text;
  let aus = text;
  for (const [neu, alt] of W7B_W17A_KERN_STUECKE) {
    const i = aus.indexOf(neu);
    if (i < 0 || aus.indexOf(neu, i + 1) >= 0) {
      throw new Error(`W7-B-/W17-A-Nachtrag in src/module/kern.jsx nicht genau einmal gefunden: ${neu.slice(0, 60)}`);
    }
    aus = aus.slice(0, i) + alt + aus.slice(i + neu.length);
  }
  return aus;
}
