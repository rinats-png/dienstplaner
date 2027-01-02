/* Bewusste Abweichung (W4-VIS-POLISH, 20.12.2026):
   - src/App.jsx (B3-F04/B3-F10): Betrieb „Struktur und Regelwerk“ nutzt Crystal-1.5-Rasterklassen
     (.c15-betrieb-raster / .c15-betrieb-links, -1 Inline-Stil) plus title={q.name} an Qualifikations-<Inp>;
     Selbsttest-Ergebnisliste nutzt .c15-selbsttest-liste / .c15-selbsttest-zeile gegen Überlauf.
   - src/ansichten/mobil.jsx (B4 mob-* + W3B-E2E-1):
     - AenderungenKarte für mitarbeiter in MHeute eingehängt (nur lesend, 0 LLM, vor Serverantwort null);
     - typografische schließende Anführungszeichen „…“ in Tauschtext und Wunschdiensten;
     - Mitteilungen: gerader Ungelesen-Punkt (.m-ungelesen-punkt) mit nurLeser statt gebogenem borderLeft (-1 Inline-Stil)
       und ISO-Zeitstempel über zeitpunktText;
     - Benachrichtigungen: Toggle-Chips inline-flex zentriert;
     - Schwarzes Brett: Trenner „ · “ nur bei vorhandenem Datum.
   Keine Farb-/Formliterale, keine Geschäftslogik geändert. */
const NACHTRAG = Object.freeze({
  "src/App.jsx": Object.freeze([
    [
      '      <div className="c15-betrieb-raster">\n'
      + '        <div className="c15-betrieb-links">\n'
      + '          <Card>\n'
      + '            <CardHead right={<Btn size="sm" onClick={akt.neueEinheit}>Hinzufügen</Btn>}>{mehrzahl(m.einheitLabel)}</CardHead>\n'
      + '            <div style={{ padding: 22 }}>\n'
      + '              {m.einheiten.map((e) => (\n'
      + '                <div key={e.id} style={{ display: "flex", gap: 11, alignItems: "center", marginBottom: 11 }}>\n'
      + '                  <Farbpunkt wert={e.farbe} onChange={(c) => akt.setzeEinheit(e.id, "farbe", c)}\n'
      + '                    titel={`Farbe von ${e.name}`} />\n'
      + '                  <Inp value={e.name} aria-label="Name der Einheit" onChange={(ev) => akt.setzeEinheit(e.id, "name", ev.target.value)} style={{ flex: 1 }} />\n'
      + '                  <span style={{ fontSize: 12.5, color: C.dimmer, width: 64, ...NUM }}>\n'
      + '                    {aktive(m, heute()).filter((x) => einheitAm(x, heute()) === e.id).length} Pers.</span>\n'
      + '                  <Btn size="sm" kind="danger" onClick={() => akt.loescheEinheit(e.id)} aria-label="Entfernen" title="Entfernen"><Icon n="x" size={14} strokeWidth={2.2} /></Btn>\n'
      + '                </div>))}\n'
      + '            </div>\n'
      + '          </Card>\n\n'
      + '          <Card id="betrieb-qualifikationen" className="p0-anker">\n'
      + '            <CardHead right={<Btn size="sm" onClick={akt.neueQual}>Hinzufügen</Btn>}>Qualifikationen</CardHead>\n'
      + '            <div style={{ padding: 22 }}>\n'
      + '              {m.qualifikationen.map((q) => (\n'
      + '                <div key={q.id} style={{ display: "flex", gap: 11, alignItems: "center", marginBottom: 11 }}>\n'
      + '                  <Farbpunkt wert={q.farbe} onChange={(c) => akt.setzeQual(q.id, "farbe", c)}\n'
      + '                    titel={`Farbe von ${q.name}`} />\n'
      + '                  <Inp value={q.name} title={q.name} aria-label="Name der Qualifikation" onChange={(e) => akt.setzeQual(q.id, "name", e.target.value)} style={{ flex: 1 }} />\n'
      + '                  <Inp value={q.kurz} maxLength={4} aria-label="Kürzel der Qualifikation" onChange={(e) => akt.setzeQual(q.id, "kurz", e.target.value.toUpperCase())} style={{ width: 76 }} />\n'
      + '                  <Btn size="sm" kind="danger" onClick={() => akt.loescheQual(q.id)} aria-label="Entfernen" title="Entfernen"><Icon n="x" size={14} strokeWidth={2.2} /></Btn>\n'
      + '                </div>))}\n'
      + '              <Erklaerkasten style={{ marginTop: 12 }}>\n'
      + '                Qualifikationen werden in den Dienstarten als Anforderung hinterlegt und in der Prüfung ausgewertet.\n'
      + '                Eine Kopfzahl ohne Funktionsnachweis ist keine besetzte Schicht.\n'
      + '              </Erklaerkasten>\n'
      + '            </div>\n'
      + '          </Card>\n'
      + '        </div>\n\n'
      + '        <Regelwerk m={m} akt={akt} />\n\n'
      + '      </div>',
      '      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit,minmax(min(100%,320px),1fr))", gap: 16 }}>\n'
      + '        <Card>\n'
      + '          <CardHead right={<Btn size="sm" onClick={akt.neueEinheit}>Hinzufügen</Btn>}>{mehrzahl(m.einheitLabel)}</CardHead>\n'
      + '          <div style={{ padding: 22 }}>\n'
      + '            {m.einheiten.map((e) => (\n'
      + '              <div key={e.id} style={{ display: "flex", gap: 11, alignItems: "center", marginBottom: 11 }}>\n'
      + '                <Farbpunkt wert={e.farbe} onChange={(c) => akt.setzeEinheit(e.id, "farbe", c)}\n'
      + '                  titel={`Farbe von ${e.name}`} />\n'
      + '                <Inp value={e.name} aria-label="Name der Einheit" onChange={(ev) => akt.setzeEinheit(e.id, "name", ev.target.value)} style={{ flex: 1 }} />\n'
      + '                <span style={{ fontSize: 12.5, color: C.dimmer, width: 64, ...NUM }}>\n'
      + '                  {aktive(m, heute()).filter((x) => einheitAm(x, heute()) === e.id).length} Pers.</span>\n'
      + '                <Btn size="sm" kind="danger" onClick={() => akt.loescheEinheit(e.id)} aria-label="Entfernen" title="Entfernen"><Icon n="x" size={14} strokeWidth={2.2} /></Btn>\n'
      + '              </div>))}\n'
      + '          </div>\n'
      + '        </Card>\n\n'
      + '        <Card id="betrieb-qualifikationen" className="p0-anker">\n'
      + '          <CardHead right={<Btn size="sm" onClick={akt.neueQual}>Hinzufügen</Btn>}>Qualifikationen</CardHead>\n'
      + '          <div style={{ padding: 22 }}>\n'
      + '            {m.qualifikationen.map((q) => (\n'
      + '              <div key={q.id} style={{ display: "flex", gap: 11, alignItems: "center", marginBottom: 11 }}>\n'
      + '                <Farbpunkt wert={q.farbe} onChange={(c) => akt.setzeQual(q.id, "farbe", c)}\n'
      + '                  titel={`Farbe von ${q.name}`} />\n'
      + '                <Inp value={q.name} aria-label="Name der Qualifikation" onChange={(e) => akt.setzeQual(q.id, "name", e.target.value)} style={{ flex: 1 }} />\n'
      + '                <Inp value={q.kurz} maxLength={4} aria-label="Kürzel der Qualifikation" onChange={(e) => akt.setzeQual(q.id, "kurz", e.target.value.toUpperCase())} style={{ width: 76 }} />\n'
      + '                <Btn size="sm" kind="danger" onClick={() => akt.loescheQual(q.id)} aria-label="Entfernen" title="Entfernen"><Icon n="x" size={14} strokeWidth={2.2} /></Btn>\n'
      + '              </div>))}\n'
      + '            <Erklaerkasten style={{ marginTop: 12 }}>\n'
      + '              Qualifikationen werden in den Dienstarten als Anforderung hinterlegt und in der Prüfung ausgewertet.\n'
      + '              Eine Kopfzahl ohne Funktionsnachweis ist keine besetzte Schicht.\n'
      + '            </Erklaerkasten>\n'
      + '          </div>\n'
      + '        </Card>\n\n'
      + '        <Regelwerk m={m} akt={akt} />\n\n'
      + '      </div>',
    ],
    [
      '        <div className="c15-selbsttest-liste" style={{ padding: 22 }}>\n',
      '        <div style={{ padding: 22 }}>\n',
    ],
    [
      '              <div key={i} className="c15-selbsttest-zeile" style={{ display: "flex", gap: 13, alignItems: "center", padding: "10px 0", borderBottom: `1px solid ${C.lineSoft}` }}>\n',
      '              <div key={i} style={{ display: "flex", gap: 13, alignItems: "center", padding: "10px 0", borderBottom: `1px solid ${C.lineSoft}` }}>\n',
    ],
  ]),
  "src/ansichten/mobil.jsx": Object.freeze([
    [
      'import { DOW, MON, heute, fLang, fKurz, fDatum, zeitpunktText } from "../lib/datum.js";\n',
      'import { DOW, MON, heute, fLang, fKurz, fDatum } from "../lib/datum.js";\n',
    ],
    [
      'import { KorrekturKarte } from "./korrekturen.jsx";\nimport { AenderungenKarte } from "./intelligence/Aenderungsuebersicht.jsx";\n',
      'import { KorrekturKarte } from "./korrekturen.jsx";\n',
    ],
    [
      '      <KorrekturKarte sitz={sitz} akt={akt} />\n      {p && p.rolle === "mitarbeiter" && <AenderungenKarte rolle={p.rolle} />}\n',
      '      <KorrekturKarte sitz={sitz} akt={akt} />\n',
    ],
    [
      '              {a.text && <div style={{ fontSize: 13, color: C.dimmer, marginTop: 9 }}>„{a.text}“</div>}\n',
      '              {a.text && <div style={{ fontSize: 13, color: C.dimmer, marginTop: 9 }}>„{a.text}"</div>}\n',
    ],
    [
      '            <MKarte key={n.id} ton={n.art === "warn" ? "warn" : undefined}>\n'
      + '              <div className="m-post-titel" style={{ fontSize: 15.5, fontWeight: n.gelesen ? 500 : 650 }}>\n'
      + '                {!n.gelesen && <><span className={`m-ungelesen-punkt${n.art === "warn" ? " warn" : ""}`} aria-hidden="true" /><span className="nurLeser">Ungelesen: </span></>}\n'
      + '                <span>{n.titel}</span></div>\n'
      + '              <div style={{ fontSize: 13.5, color: C.dim, marginTop: 5, lineHeight: 1.45 }}>{n.text}</div>\n'
      + '              <div style={{ fontSize: 11.5, color: C.dimmer, marginTop: 8, ...NUM }}>\n'
      + '                {/^\\d{4}-\\d{2}-\\d{2}T/.test(n.zeit || "") ? `${zeitpunktText(n.zeit)} Uhr` : n.zeit}</div>\n',
      '            <MKarte key={n.id} ton={n.art === "warn" ? "warn" : undefined}\n'
      + '              style={{ borderLeft: n.gelesen ? undefined : `3px solid ${n.art === "warn" ? C.warn : C.accent}` }}>\n'
      + '              <div style={{ fontSize: 15.5, fontWeight: n.gelesen ? 500 : 650 }}>{n.titel}</div>\n'
      + '              <div style={{ fontSize: 13.5, color: C.dim, marginTop: 5, lineHeight: 1.45 }}>{n.text}</div>\n'
      + '              <div style={{ fontSize: 11.5, color: C.dimmer, marginTop: 8, ...NUM }}>{n.zeit}</div>\n',
    ],
    [
      '                    style={{ flex: 1, display: "inline-flex", alignItems: "center", justifyContent: "center", gap: 6,\n'
      + '                      padding: "10px 12px", borderRadius: "var(--v4-r-mittel)", minHeight: 44,\n',
      '                    style={{ flex: 1, padding: "10px 12px", borderRadius: "var(--v4-r-mittel)", minHeight: 44,\n',
    ],
    [
      '              <div style={{ fontSize: 11.5, color: C.dimmer, marginTop: 10, ...NUM }}>{[x.von, x.zeit].filter(Boolean).join(" · ")}</div>\n',
      '              <div style={{ fontSize: 11.5, color: C.dimmer, marginTop: 10, ...NUM }}>{x.von} · {x.zeit}</div>\n',
    ],
    [
      '      Tippen wechselt zwischen „würde gern“, „lieber nicht“ und leer. Kein Antrag — nur ein Hinweis\n',
      '      Tippen wechselt zwischen „würde gern", „lieber nicht" und leer. Kein Antrag — nur ein Hinweis\n',
    ],
  ]),
});

export function ohneW4VisPolish(datei, text) {
  const paare = NACHTRAG[datei];
  if (!paare) return text;
  let t = text;
  for (const [neu, alt] of paare) {
    if (t.split(neu).length !== 2) throw new Error(`Nachtrag W4-VIS-POLISH in ${datei} nicht genau einmal: ${neu.slice(0, 60)}`);
    t = t.replace(neu, () => alt);
  }
  return t;
}
