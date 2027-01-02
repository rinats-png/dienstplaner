/* ==========================================================================
   W11-11 (PR #1068) — Nachtrag für Pin-Prüfungen von src/App.jsx

   Rechnet ausschließlich die zwei gezielten UX-Änderungen in `Betrieb` exakt
   auf den Stand vor PR #1068 zurück (0 neue Farb-/Formliterale):
   1. Standort-Auswahl `<Sel>` + Warnhinweis `<Pill>` je Einheit ab 2 Standorten
      (passend zum serverseitigen Löschschutz „erst umhängen oder entfernen“).
   2. `aria-disabled={fest ? "true" : undefined}` an festen Zellen in
      „Rollen und Rechte“ (Fokus für den Tooltip-Hinweis bleibt erhalten).
   ========================================================================== */

const PAARE = Object.freeze([
  [
    "              {m.einheiten.map((e) => {\n"
    + "                const standortGueltig = !!e.standortId && Array.isArray(m.standorte) && m.standorte.some((st) => st && st.id === e.standortId);\n"
    + "                return (\n"
    + "                <div key={e.id} style={{ display: \"flex\", gap: 11, alignItems: \"center\", flexWrap: \"wrap\", marginBottom: 11 }}>\n"
    + "                  <Farbpunkt wert={e.farbe} onChange={(c) => akt.setzeEinheit(e.id, \"farbe\", c)}\n"
    + "                    titel={`Farbe von ${e.name}`} />\n"
    + "                  <Inp value={e.name} aria-label=\"Name der Einheit\" onChange={(ev) => akt.setzeEinheit(e.id, \"name\", ev.target.value)} style={{ flex: \"1 1 140px\", minWidth: 0 }} />\n"
    + "                  {(m.standorte || []).length > 1 && (<>\n"
    + "                    <Sel value={standortGueltig ? e.standortId : \"\"}\n"
    + "                      aria-label={`Standort von ${e.name || m.einheitLabel}`}\n"
    + "                      style={{ width: \"auto\", flex: \"0 1 180px\", minWidth: 140 }}\n"
    + "                      onChange={(ev) => { if (ev.target.value) akt.setzeEinheit(e.id, \"standortId\", ev.target.value); }}>\n"
    + "                      {!standortGueltig && <option value=\"\" disabled>— Standort wählen —</option>}\n"
    + "                      {m.standorte.map((st) => <option key={st.id} value={st.id}>{st.name}</option>)}\n"
    + "                    </Sel>\n"
    + "                    {!standortGueltig && <Pill size=\"sm\" tone=\"warn\">Standort fehlt</Pill>}\n"
    + "                  </>)}\n"
    + "                  <span style={{ fontSize: 12.5, color: C.dimmer, width: 64, ...NUM }}>\n"
    + "                    {aktive(m, heute()).filter((x) => einheitAm(x, heute()) === e.id).length} Pers.</span>\n"
    + "                  <Btn size=\"sm\" kind=\"danger\" onClick={() => akt.loescheEinheit(e.id)} aria-label=\"Entfernen\" title=\"Entfernen\"><Icon n=\"x\" size={14} strokeWidth={2.2} /></Btn>\n"
    + "                </div>); })}\n",
    "              {m.einheiten.map((e) => (\n"
    + "                <div key={e.id} style={{ display: \"flex\", gap: 11, alignItems: \"center\", marginBottom: 11 }}>\n"
    + "                  <Farbpunkt wert={e.farbe} onChange={(c) => akt.setzeEinheit(e.id, \"farbe\", c)}\n"
    + "                    titel={`Farbe von ${e.name}`} />\n"
    + "                  <Inp value={e.name} aria-label=\"Name der Einheit\" onChange={(ev) => akt.setzeEinheit(e.id, \"name\", ev.target.value)} style={{ flex: 1 }} />\n"
    + "                  <span style={{ fontSize: 12.5, color: C.dimmer, width: 64, ...NUM }}>\n"
    + "                    {aktive(m, heute()).filter((x) => einheitAm(x, heute()) === e.id).length} Pers.</span>\n"
    + "                  <Btn size=\"sm\" kind=\"danger\" onClick={() => akt.loescheEinheit(e.id)} aria-label=\"Entfernen\" title=\"Entfernen\"><Icon n=\"x\" size={14} strokeWidth={2.2} /></Btn>\n"
    + "                </div>))}\n",
  ],
  [
    "                      <button onClick={() => !fest && akt.toggleRecht(r.id, id)}\n"
    + "                        aria-pressed={an}\n"
    + "                        aria-disabled={fest ? \"true\" : undefined}\n"
    + "                        aria-label={`${label} — ${rollenName(m, r.id)}: ${an ? \"erlaubt\" : \"nicht erlaubt\"}`}",
    "                      <button onClick={() => !fest && akt.toggleRecht(r.id, id)}\n"
    + "                        aria-pressed={an}\n"
    + "                        aria-label={`${label} — ${rollenName(m, r.id)}: ${an ? \"erlaubt\" : \"nicht erlaubt\"}`}",
  ],
]);

export const W1111_APP_ZEILEN = PAARE.reduce((s, [neu, alt]) => s + (neu.split("\n").length - alt.split("\n").length), 0);

/** @param {string} datei @param {string} text */
export function ohneW1111App(datei, text) {
  if (!/(^|\/)src\/App\.jsx$/.test(datei)) return text;
  let t = text;
  for (const [neu, alt] of PAARE) {
    if (t.split(neu).length !== 2) {
      throw new Error(`W11-11-Nachtrag in src/App.jsx nicht genau einmal gefunden: ${neu.slice(0, 60)}`);
    }
    t = t.replace(neu, () => alt);
  }
  return t;
}
