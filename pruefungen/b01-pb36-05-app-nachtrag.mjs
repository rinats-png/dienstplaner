/* ==========================================================================
   W-B01 (PB-36-05) — Nachtrag für Pin-Prüfungen von src/App.jsx

   Rechnet ausschließlich den Merkmal-Selektor (`"betreuung"`) in der Karte
   `#betrieb-qualifikationen` exakt zurück (0 neue Inline-Stile, 0 Farb-/Formliterale).
   ========================================================================== */

const NEU =
  "              {m.qualifikationen.map((q) => (\n"
  + "                <div key={q.id} style={{ display: \"flex\", gap: 11, alignItems: \"center\", flexWrap: \"wrap\", marginBottom: 11 }}>\n"
  + "                  <Farbpunkt wert={q.farbe} onChange={(c) => akt.setzeQual(q.id, \"farbe\", c)}\n"
  + "                    titel={`Farbe von ${q.name}`} />\n"
  + "                  <Inp value={q.name} title={q.name} aria-label=\"Name der Qualifikation\" onChange={(e) => akt.setzeQual(q.id, \"name\", e.target.value)} style={{ flex: 1 }} />\n"
  + "                  <Inp value={q.kurz} maxLength={4} aria-label=\"Kürzel der Qualifikation\" onChange={(e) => akt.setzeQual(q.id, \"kurz\", e.target.value.toUpperCase())} style={{ width: 76 }} />\n"
  + "                  {([\"pflege\", \"ambulante_pflege\", \"klinik\"].includes(m.branche) || (m.pakete || []).some((p) => [\"pflege\", \"ambulante_pflege\", \"klinik\"].includes(p)) || !!q.merkmal) && (\n"
  + "                    <Sel value={q.merkmal || \"\"} aria-label={`Merkmal von ${q.name || \"Qualifikation\"}`}\n"
  + "                      onChange={(e) => akt.setzeQual(q.id, \"merkmal\", e.target.value || undefined)}>\n"
  + "                      <option value=\"\">Standard</option>\n"
  + "                      <option value=\"betreuung\">Betreuung (§ 43b SGB XI)</option>\n"
  + "                    </Sel>)}\n"
  + "                  <Btn size=\"sm\" kind=\"danger\" onClick={() => akt.loescheQual(q.id)} aria-label=\"Entfernen\" title=\"Entfernen\"><Icon n=\"x\" size={14} strokeWidth={2.2} /></Btn>\n"
  + "                </div>))}\n";

const ALT =
  "              {m.qualifikationen.map((q) => (\n"
  + "                <div key={q.id} style={{ display: \"flex\", gap: 11, alignItems: \"center\", marginBottom: 11 }}>\n"
  + "                  <Farbpunkt wert={q.farbe} onChange={(c) => akt.setzeQual(q.id, \"farbe\", c)}\n"
  + "                    titel={`Farbe von ${q.name}`} />\n"
  + "                  <Inp value={q.name} title={q.name} aria-label=\"Name der Qualifikation\" onChange={(e) => akt.setzeQual(q.id, \"name\", e.target.value)} style={{ flex: 1 }} />\n"
  + "                  <Inp value={q.kurz} maxLength={4} aria-label=\"Kürzel der Qualifikation\" onChange={(e) => akt.setzeQual(q.id, \"kurz\", e.target.value.toUpperCase())} style={{ width: 76 }} />\n"
  + "                  <Btn size=\"sm\" kind=\"danger\" onClick={() => akt.loescheQual(q.id)} aria-label=\"Entfernen\" title=\"Entfernen\"><Icon n=\"x\" size={14} strokeWidth={2.2} /></Btn>\n"
  + "                </div>))}\n";

export const B01_APP_ZEILEN = NEU.split("\n").length - ALT.split("\n").length;

/** @param {string} datei @param {string} text */
export function ohneB01Pb3605App(datei, text) {
  if (!/(^|\/)src\/App\.jsx$/.test(datei)) return text;
  if (text.split(NEU).length !== 2) {
    throw new Error("B01-PB36-05-Nachtrag in src/App.jsx nicht genau einmal gefunden.");
  }
  return text.replace(NEU, () => ALT);
}
