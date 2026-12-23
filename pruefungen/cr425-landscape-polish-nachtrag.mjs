/* ==========================================================================
   Bewusste Abweichung (CR425-LANDSCAPE-POLISH, 22.12.2026):
   - src/ansichten/speicherlage.jsx:
     1) P1-4.1: lageTextAnzeige() übersetzt bekannte rohe Fehlerkennungen
        (nicht-angemeldet, Failed to fetch / NetworkError / Load failed,
        RAUM_GESPERRT, SPEICHERN_BELEGT, LESEN_BELEGT) und ISO-Daten für die
        sichtbare Anzeige; der Rohwert bleibt im Support-Link erhalten.
     2) P1-4.2: isoDatumDeutsch() formatiert ISO-Daten (JJJJ-MM-TT) an der
        Anzeigestelle der Absage auf TT.MM.JJJJ — außer bei lage.art === "kalendertag"
        (Server-/Fehlertext-Vertrag bleibt exakt erhalten; absageAnzeige() selbst bleibt
        für bestehende Unit-Verträge unverändert).
     3) P1-8.4: fremdVerworfen(melde, still) unterdrückt den doppelten Toast,
        wenn die Inline-Fehlerkarte mit lage.art === "fremd" bereits sichtbar ist.
   - src/ansichten/monatsabschluss.jsx:
     1) P1-5: „(Revision ${x.revision})“ nur anzeigen, wenn x.revision eine
        gültige Zahl ist (vermeidet „(Revision undefined)“).
     (0 neue Inline-Stile, 0 neue Farb-/Formliterale, 0 neue ARIA-/Feldattribute.)
   Nimmt exakt diese Stellen wörtlich zurück (jeweils genau einmal, sonst Fehler).
   ========================================================================== */
const NACHTRAG = Object.freeze({
  "src/ansichten/speicherlage.jsx": Object.freeze([
    Object.freeze([
      '/** ISO-Daten (JJJJ-MM-TT) für die Anzeige in deutsche Schreibweise (TT.MM.JJJJ) übersetzen. */\n'
      + 'const isoDatumDeutsch = (s) => String(s || "").replace(/\\b(\\d{4})-(\\d{2})-(\\d{2})\\b(?!T\\d{2}:)/g, "$3.$2.$1");\n\n'
      + '/** Bekannte technische Fehlerkennungen für die lesbare Anzeige übersetzen (Rohwert bleibt im Support-Link). */\n'
      + 'const LAGE_TEXT_KARTE = {\n'
      + '  "nicht-angemeldet": "Sitzung nicht angemeldet",\n'
      + '  RAUM_GESPERRT: "Datenraum vorübergehend gesperrt",\n'
      + '  SPEICHERN_BELEGT: "Speicher gerade ausgelastet",\n'
      + '  LESEN_BELEGT: "Lesezugriff gerade ausgelastet",\n'
      + '};\n'
      + 'function lageTextAnzeige(text) {\n'
      + '  const s = String(text || "").trim();\n'
      + '  if (!s) return "";\n'
      + '  if (LAGE_TEXT_KARTE[s]) return LAGE_TEXT_KARTE[s];\n'
      + '  if (/^(?:Failed to fetch|NetworkError\\b|Load failed$)/i.test(s)) return "Server nicht erreichbar";\n'
      + '  return isoDatumDeutsch(s);\n'
      + '}\n\n'
      + '/** § 34a-Absage zum Lesen: Name der betroffenen Person (aus `ziel`, nur wenn sie im eigenen Bestand steht) und das Datum',
      '/** § 34a-Absage zum Lesen: Name der betroffenen Person (aus `ziel`, nur wenn sie im eigenen Bestand steht) und das Datum',
    ]),
    Object.freeze([
      'function fremdVerworfen(melde, still = false) {\n'
      + '  if (!still) melde("Angemeldet mit einem anderen Zugang — die nicht gespeicherten Eingaben der vorherigen Sitzung wurden verworfen.");\n'
      + '  window.location.reload();\n'
      + '}',
      'function fremdVerworfen(melde) {\n'
      + '  melde("Angemeldet mit einem anderen Zugang — die nicht gespeicherten Eingaben der vorherigen Sitzung wurden verworfen.");\n'
      + '  window.location.reload();\n'
      + '}',
    ]),
    Object.freeze([
      '      const erg = await SP.nochmalSchreiben();\n'
      + '      if (erg.fremd) { fremdVerworfen(melde, lage.art === "fremd"); return; }\n'
      + '      if (erg.ok) { aufGeloest(); melde("Gespeichert."); }',
      '      const erg = await SP.nochmalSchreiben();\n'
      + '      if (erg.fremd) { fremdVerworfen(melde); return; }\n'
      + '      if (erg.ok) { aufGeloest(); melde("Gespeichert."); }',
    ]),
    Object.freeze([
      '      if (ergAn === "fremd") { fremdVerworfen(melde, lage.art === "fremd"); return; }\n'
      + '      setZf(null);\n'
      + '      const erg = await SP.nochmalSchreiben();\n'
      + '      if (erg.fremd) { fremdVerworfen(melde, lage.art === "fremd"); return; }',
      '      if (ergAn === "fremd") { fremdVerworfen(melde); return; }\n'
      + '      setZf(null);\n'
      + '      const erg = await SP.nochmalSchreiben();\n'
      + '      if (erg.fremd) { fremdVerworfen(melde); return; }',
    ]),
    Object.freeze([
      '      {l.verwerfen && (lage.bereich || lage.text) && <p style={{ fontSize: 13.5, lineHeight: 1.6, margin: "0 0 14px", maxWidth: "72ch" }}>\n'
      + '        {lage.bereich ? <>Bereich: <strong>{lage.bereich}</strong>. </> : null}{lage.art === "kalendertag" ? absageAnzeige(lage.text, lage.ziel, personen) : isoDatumDeutsch(absageAnzeige(lage.text, lage.ziel, personen))}</p>}',
      '      {l.verwerfen && (lage.bereich || lage.text) && <p style={{ fontSize: 13.5, lineHeight: 1.6, margin: "0 0 14px", maxWidth: "72ch" }}>\n'
      + '        {lage.bereich ? <>Bereich: <strong>{lage.bereich}</strong>. </> : null}{absageAnzeige(lage.text, lage.ziel, personen)}</p>}',
    ]),
    Object.freeze([
      '            const erg = await SP.nochmalSchreiben();\n'
      + '            if (erg.fremd) fremdVerworfen(melde, lage.art === "fremd");',
      '            const erg = await SP.nochmalSchreiben();\n'
      + '            if (erg.fremd) fremdVerworfen(melde);',
    ]),
    Object.freeze([
      '        {!l.verwerfen && lage.text && lage.text !== lage.grund && <span style={{ fontSize: 11.5, color: C.dimmer, marginLeft: "auto", ...NUM }}>\n'
      + '          {lageTextAnzeige(lage.text)}</span>}',
      '        {!l.verwerfen && lage.text && lage.text !== lage.grund && <span style={{ fontSize: 11.5, color: C.dimmer, marginLeft: "auto", ...NUM }}>\n'
      + '          {lage.text}</span>}',
    ]),
  ]),
  "src/ansichten/monatsabschluss.jsx": Object.freeze([
    Object.freeze([
      '          {KONTO_VERALTET_TEXT}: {e.kontoVeraltet.map((x) => `${monatText(x.durch)} korrigiert${x.revision != null && typeof x.revision !== "boolean" && String(x.revision).trim() !== "" && Number.isFinite(Number(x.revision)) ? ` (Revision ${x.revision})` : ""}`).join(", ")} — bitte Korrektur dieses Monats beginnen</span>}',
      '          {KONTO_VERALTET_TEXT}: {e.kontoVeraltet.map((x) => `${monatText(x.durch)} korrigiert (Revision ${x.revision})`).join(", ")} — bitte Korrektur dieses Monats beginnen</span>}',
    ]),
  ]),
});

export function ohneCr425LandscapePolish(datei, text) {
  return (NACHTRAG[datei] || []).reduce((t, [neu, alt]) => {
    if (t.split(neu).length !== 2) throw new Error(`Nachtrag CR425-LANDSCAPE-POLISH in ${datei} nicht genau einmal: ${neu.slice(0, 60)}`);
    return t.replace(neu, () => alt);
  }, text);
}
