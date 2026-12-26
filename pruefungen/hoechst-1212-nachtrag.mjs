/* ==========================================================================
   Bewusste Abweichung von den V4-3b-Basen: Höchstzahl Dienste je Woche (Betreiberentscheidung 12.12.2026, Abschnitt 3) und
   vergangene Tauschgesuche. Begründungsfeld in Warndialog und Bestätigungsfrage, Kennzeichen an der Personalakte, Filter der
   Tauschbörse. Neue Stile nur aus Tokens (kein Radius, keine Farbe als Literal). Die Rückrechnung nimmt genau diese Stellen
   wörtlich zurück (jede genau einmal, sonst Fehler). Inhalt: pruefungen/hoechstzahl-leitung-1212.test.js.
   ========================================================================== */
export const NACHTRAG_HOECHST1212 = Object.freeze({
  "src/App.jsx": [
    ["            const best = { eintraege: fachFrage.fachbefunde.map((f) => ({ personId: f.personId, datum: f.datum, dienstId: f.dienstId,\n              befunde: f.befunde })), gelesen, grundArt: begruendung ? \"sonstiges\" : null, grundText: begruendung };\n            setDb((alt) => ({ ...alt, mandanten: alt.mandanten.map((mm) => (mm.id === sitz.mandant.id\n",
      "            const best = { eintraege: fachFrage.fachbefunde.map((f) => ({ personId: f.personId, datum: f.datum, dienstId: f.dienstId,\n              befunde: f.befunde })), gelesen, grundArt: null };\n            setDb((alt) => ({ ...alt, mandanten: alt.mandanten.map((mm) => (mm.id === sitz.mandant.id\n"],
    ["          onSchliessen={() => { setFachFrage(null); melde(\"Nicht gespeichert — die Änderung braucht eine Bestätigung.\"); }}\n          onBestaetigen={(gelesen, gesammelt, begruendung) => {\n            /* Die Einträge kommen ins Bestätigungsprotokoll; die Änderung des\n",
      "          onSchliessen={() => { setFachFrage(null); melde(\"Nicht gespeichert — die Änderung braucht eine Bestätigung.\"); }}\n          onBestaetigen={(gelesen, gesammelt) => {\n            /* Die Einträge kommen ins Bestätigungsprotokoll; die Änderung des\n"],
    ["      {fachFrage && sitz && sitz.mandant && (\n        <Bestaetigungsfrage lage={fachFrage} m={sitz.mandant} rolle={krankRolle(sitz)}\n          onSchliessen={() => { setFachFrage(null); melde(\"Nicht gespeichert — die Änderung braucht eine Bestätigung.\"); }}\n",
      "      {fachFrage && sitz && sitz.mandant && (\n        <Bestaetigungsfrage lage={fachFrage} m={sitz.mandant}\n          onSchliessen={() => { setFachFrage(null); melde(\"Nicht gespeichert — die Änderung braucht eine Bestätigung.\"); }}\n"],
    ["      if (offen) z.antraege = offen;\n      const boerse = offeneGesuche(m.anfragen, heute()).length;\n      if (boerse) z.boerse = boerse;\n",
      "      if (offen) z.antraege = offen;\n      const boerse = m.anfragen.filter((a) => a.typ === \"tausch\" && a.status === \"offen\" && !a.partnerId).length;\n      if (boerse) z.boerse = boerse;\n"],
    ["import { aktionenAusgaben } from \"./app/aktionen/ausgaben.js\";\nimport { offeneGesuche } from \"./lib/tauschgesuche.js\";\n\n",
      "import { aktionenAusgaben } from \"./app/aktionen/ausgaben.js\";\n\n"],
  ],
  "src/ansichten/bestaetigungsfrage.jsx": [
    ["              Gesammelt bestätigen ({lage.sammelVorschlag.length})</Btn>)}\n          <Btn kind=\"primary\" disabled={offen} onClick={() => onBestaetigen(gelesen, false, grund)}>Bestätigen und speichern</Btn>\n        </div>\n",
      "              Gesammelt bestätigen ({lage.sammelVorschlag.length})</Btn>)}\n          <Btn kind=\"primary\" disabled={recht && !gelesen} onClick={() => onBestaetigen(gelesen, false)}>Bestätigen und speichern</Btn>\n        </div>\n"],
    ["          {Array.isArray(lage.sammelVorschlag) && lage.sammelVorschlag.length > 0 && eintraege.length > 10 && (\n            <Btn disabled={offen} onClick={() => onBestaetigen(gelesen, true, grund)}>\n              Gesammelt bestätigen ({lage.sammelVorschlag.length})</Btn>)}\n",
      "          {Array.isArray(lage.sammelVorschlag) && lage.sammelVorschlag.length > 0 && eintraege.length > 10 && (\n            <Btn disabled={recht && !gelesen} onClick={() => onBestaetigen(gelesen, true)}>\n              Gesammelt bestätigen ({lage.sammelVorschlag.length})</Btn>)}\n"],
    ["          </label>)}\n        {betrieb && (gesperrt\n          ? <p style={{ fontSize: 13.5, color: C.danger, lineHeight: 1.5, margin: \"0 0 12px\" }}>Die betriebliche Höchstzahl Dienste je Woche darf nur die Leitung überschreiten.</p>\n          : <div style={{ marginBottom: 12 }}>\n            <Lab style={{ marginBottom: 6 }}>{`Begründung zur Höchstzahl (Pflicht, mindestens ${BEGRUENDUNG_MIN} Zeichen)`}</Lab>\n            <Inp value={begruendung} maxLength={200} onChange={(x) => setBegruendung(x.target.value)}\n              aria-label=\"Begründung für die Überschreitung der Höchstzahl\" />\n          </div>)}\n        <div style={{ display: \"flex\", justifyContent: \"flex-end\", gap: 10 }}>\n",
      "          </label>)}\n        <div style={{ display: \"flex\", justifyContent: \"flex-end\", gap: 10 }}>\n"],
    ["  const recht = eintraege.some((f) => (f.befunde || []).some((b) => b.stufe === \"recht\"));\n  /* Betriebliche Höchstzahl: nur die Leitung, nur mit Begründung (der Server prüft beides). */\n  const [begruendung, setBegruendung] = useState(\"\");\n  const betrieb = eintraege.some((f) => (f.befunde || []).some((b) => b.regel === HOECHSTZAHL_BETRIEB));\n  const gesperrt = betrieb && !darfHoechstzahlUeberschreiten(rolle);\n  const offen = (recht && !gelesen) || gesperrt || (betrieb && begruendung.trim().length < BEGRUENDUNG_MIN);\n  const grund = betrieb ? begruendung.trim() : \"\";\n  const name = (pid) => { const p = (m.personen || []).find((x) => String(x.id) === String(pid)); return p ? `${p.vorname} ${p.nachname}` : \"Person\"; };\n",
      "  const recht = eintraege.some((f) => (f.befunde || []).some((b) => b.stufe === \"recht\"));\n  const name = (pid) => { const p = (m.personen || []).find((x) => String(x.id) === String(pid)); return p ? `${p.vorname} ${p.nachname}` : \"Person\"; };\n"],
    [" */\nexport function Bestaetigungsfrage({ lage, m, rolle, onSchliessen, onBestaetigen }) {\n  const rahmen = useRef(null);\n",
      " */\nexport function Bestaetigungsfrage({ lage, m, onSchliessen, onBestaetigen }) {\n  const rahmen = useRef(null);\n"],
    ["import { fKurz } from \"../lib/datum.js\";\nimport { Btn, Inp, Lab } from \"../ui/bausteine.jsx\";\nimport { HOECHSTZAHL_BETRIEB, BEGRUENDUNG_MIN, darfHoechstzahlUeberschreiten } from \"../warnstufen.js\";\n\n",
      "import { fKurz } from \"../lib/datum.js\";\nimport { Btn } from \"../ui/bausteine.jsx\";\n\n"],
  ],
  "src/ansichten/mobil.jsx": [
    ["              links={`${a.typ === \"tausch\" ? \"Tausch\" : abwArt(a.art).label} ${fKurz(a.von)}`}\n              unten={a.typ === \"tausch\" && a.status === \"offen\" && gesuchVorbei(a, heute()) ? \"Tag vorbei — wird nicht mehr angeboten\"\n                : a.bis !== a.von ? `bis ${fKurz(a.bis)}` : a.antwort || null}\n              rechts={<span className=\"th-zeilenende\"><Pill size=\"sm\" tone={a.status === \"offen\" ? \"warn\" : a.status === \"genehmigt\" ? \"ok\" : \"danger\"}>\n",
      "              links={`${a.typ === \"tausch\" ? \"Tausch\" : abwArt(a.art).label} ${fKurz(a.von)}`}\n              unten={a.bis !== a.von ? `bis ${fKurz(a.bis)}` : a.antwort || null}\n              rechts={<span className=\"th-zeilenende\"><Pill size=\"sm\" tone={a.status === \"offen\" ? \"warn\" : a.status === \"genehmigt\" ? \"ok\" : \"danger\"}>\n"],
    ["  const einsatz = meine.filter((a) => a.typ === \"einsatz\" && a.status === \"offen\");\n  const boerse = offeneGesuche(m.anfragen, heute()).filter((a) => a.personId !== ich.id);\n  const ktoV = useMemo(() => kontoVerlauf(m, ich, heute().slice(0, 7), 6), [m, ich.id]);\n",
      "  const einsatz = meine.filter((a) => a.typ === \"einsatz\" && a.status === \"offen\");\n  const boerse = m.anfragen.filter((a) => a.typ === \"tausch\" && a.status === \"offen\"\n    && !a.partnerId && a.personId !== ich.id);\n  const ktoV = useMemo(() => kontoVerlauf(m, ich, heute().slice(0, 7), 6), [m, ich.id]);\n"],
    ["import { standHinweis } from \"../lib/entwurfsansicht.js\";\nimport { offeneGesuche, gesuchVorbei } from \"../lib/tauschgesuche.js\";\n\n",
      "import { standHinweis } from \"../lib/entwurfsansicht.js\";\n\n"],
  ],
  "src/ansichten/personalakte.jsx": [
    ["            </div>\n            {(p.einschraenkungen || {}).maxDiensteWoche > 0 && (\n              <label style={{ display: \"flex\", alignItems: \"flex-start\", gap: 11, cursor: \"pointer\" }}>\n                <input type=\"checkbox\" checked={(p.einschraenkungen || {}).maxDiensteWocheBetrieblich === true}\n                  disabled={!darfHoechstzahlUeberschreiten(krankRolle(sitz))}\n                  onChange={(e) => akt.setzeEinschraenkung(p.id, \"maxDiensteWocheBetrieblich\", e.target.checked)} />\n                <span style={{ fontSize: 13.5, lineHeight: 1.45 }}>Rein betriebliche Höchstzahl: Die Leitung darf sie mit Begründung überschreiten.\n                  <span style={{ display: \"block\", fontSize: 12.5, color: C.dimmer }}>Nicht ankreuzen, wenn sie aus Attest, Gesetz, Tarif- oder Arbeitsvertrag folgt. Ohne Haken sperrt sie. Ändern darf das nur die Leitung.</span></span>\n              </label>)}\n            {darf(sitz, \"staff.edit\") && (p.einschraenkungen || {}).wiedereingliederung && (\n",
      "            </div>\n            {darf(sitz, \"staff.edit\") && (p.einschraenkungen || {}).wiedereingliederung && (\n"],
    ["import { ArbeitszeitverteilungKarte, OhneGutschriftHinweis } from \"./arbeitszeitverteilung.jsx\";\nimport { darfHoechstzahlUeberschreiten } from \"../warnstufen.js\";\n\n",
      "import { ArbeitszeitverteilungKarte, OhneGutschriftHinweis } from \"./arbeitszeitverteilung.jsx\";\n\n"],
  ],
  "src/ansichten/selbstplanung.jsx": [
    ["                      const eintraege = (r.eintraege || []).map((e, idx) => ({ personId: e.personId, datum: e.datum, dienstId: e.dienstId, idx,\n                        belegt: belegtDurch(m, e)?.name, ueber: ueber[idx],\n                        ueberBetrieblich: !!ueber[idx] && m.personen.find((x) => x.id === e.personId)?.einschraenkungen?.maxDiensteWocheBetrieblich === true }));\n                      akt.mitWarnung(m, { titel: \"Selbstplanung übernehmen\", eintraege,\n",
      "                      const eintraege = (r.eintraege || []).map((e, idx) => ({ personId: e.personId, datum: e.datum, dienstId: e.dienstId, idx,\n                        belegt: belegtDurch(m, e)?.name, ueber: ueber[idx] }));\n                      akt.mitWarnung(m, { titel: \"Selbstplanung übernehmen\", eintraege,\n"],
  ],
  "src/ansichten/tauschboerse.jsx": [
    ["  const [f, setF, leeren] = useEntwurf({ datum: \"\", partnerId: \"\", text: \"\" });\n  const boerse = offeneGesuche(m.anfragen, heute());\n  /* Wer über Anträge der Einheit entscheiden darf, sieht auch deren\n",
      "  const [f, setF, leeren] = useEntwurf({ datum: \"\", partnerId: \"\", text: \"\" });\n  const boerse = m.anfragen.filter((a) => a.typ === \"tausch\" && a.status === \"offen\" && !a.partnerId);\n  /* Wer über Anträge der Einheit entscheiden darf, sieht auch deren\n"],
    ["import { NUM } from \"../ui/thema.js\";\nimport { offeneGesuche } from \"../lib/tauschgesuche.js\";\n\n",
      "import { NUM } from \"../ui/thema.js\";\n\n"],
  ],
  "src/ansichten/warndialog.jsx": [
    ["\n      {betriebUeber && !technisch.length && !geschuetzt.length && (\n        <div className=\"karte\" style={{ padding: 14, margin: \"6px 0 14px\", borderColor: C.warn }}>\n          <div style={{ fontSize: 13.5, color: C.warn, fontWeight: 600, lineHeight: 1.5 }}>\n            {befundText(HOECHSTZAHL_BETRIEB)}</div>\n          {betriebGesperrt\n            ? <div style={{ fontSize: 13, color: C.danger, lineHeight: 1.5, marginTop: 6 }}>Das darf nur die Leitung. Bitte dort melden oder einen anderen Weg wählen.</div>\n            : <div style={{ marginTop: 10 }}>\n              <Lab style={{ marginBottom: 6 }}>{`Begründung (Pflicht, mindestens ${BEGRUENDUNG_MIN} Zeichen)`}</Lab>\n              <Inp value={begruendung} maxLength={200} onChange={(e) => setBegruendung(e.target.value)}\n                aria-label=\"Begründung für die Überschreitung der Höchstzahl\" />\n            </div>}\n        </div>)}\n\n      <div style={{ display: \"flex\", gap: 10, justifyContent: \"flex-end\", flexWrap: \"wrap\", marginTop: 8 }}>\n",
      "\n      <div style={{ display: \"flex\", gap: 10, justifyContent: \"flex-end\", flexWrap: \"wrap\", marginTop: 8 }}>\n"],
    ["            <div style={{ fontSize: 13, color: C.warn, lineHeight: 1.5, marginBottom: 8 }}>\n              {e.ueberBetrieblich\n                ? `Betriebliche Höchstzahl überschritten: ${e.ueber}. Darüber nur durch die Leitung mit Begründung.`\n                : `Höchstzahl überschritten: ${e.ueber}. Wähle entsprechend weniger aus; darüber wird nicht gespeichert.`}\n            </div>)}\n",
      "            <div style={{ fontSize: 13, color: C.warn, lineHeight: 1.5, marginBottom: 8 }}>\n              Höchstzahl überschritten: {e.ueber}. Wähle entsprechend weniger aus; darüber wird nicht gespeichert.\n            </div>)}\n"],
    ["      indizes: gewaehlt.map((e) => e.idx).filter((x) => x !== undefined),\n      gelesen, grundArt: betriebUeber ? ((!uebersprungen && grundArt) || \"sonstiges\") : uebersprungen ? null : (grundArt || null),\n      grundText: betriebUeber ? [begruendung.trim(), uebersprungen || !grundArt ? \"\" : grundText.trim()].filter(Boolean).join(\" · \").slice(0, 200)\n        : uebersprungen ? \"\" : grundText.trim(),\n      abwesenheitAufheben: abwesend,\n",
      "      indizes: gewaehlt.map((e) => e.idx).filter((x) => x !== undefined),\n      gelesen, grundArt: uebersprungen ? null : (grundArt || null), grundText: uebersprungen ? \"\" : grundText.trim(),\n      abwesenheitAufheben: abwesend,\n"],
    ["  const abwesenheitGesperrt = abwesend && krankRolle(sitz) === \"subplaner\";\n  const betriebUeber = alleBefunde.some((b) => b.regel === HOECHSTZAHL_BETRIEB);\n  const betriebGesperrt = betriebUeber && !darfHoechstzahlUeberschreiten(krankRolle(sitz));\n  const begruendet = !betriebUeber || begruendung.trim().length >= BEGRUENDUNG_MIN;\n  const kann = (gewaehlt.length > 0 || allesBelegt) && !technisch.length && !geschuetzt.length && !abwesenheitGesperrt && (!recht || gelesen)\n    && !betriebGesperrt && begruendet;\n  const knopf = recht ? \"Dennoch fortfahren\" : stufe === \"achtung\" ? \"Dennoch übernehmen\" : (vorgang.knopf || \"Übernehmen\");\n",
      "  const abwesenheitGesperrt = abwesend && sitz.rolle === \"subplaner\";\n  const kann = (gewaehlt.length > 0 || allesBelegt) && !technisch.length && !geschuetzt.length && !abwesenheitGesperrt && (!recht || gelesen);\n  const knopf = recht ? \"Dennoch fortfahren\" : stufe === \"achtung\" ? \"Dennoch übernehmen\" : (vorgang.knopf || \"Übernehmen\");\n"],
    ["\n  const ausgewaehlt = eintraege.filter((e, i) => auswahl.has(i) && !e.belegt);\n  /* Selbstplanung: Die betriebliche Höchstzahl zählt über die Auswahl zusammen — den Befund trägt nur, was damit darüber liegt. */\n  const zusammen = ausgewaehlt.some((e) => e.ueberBetrieblich) ? ueberHoechstzahl(m, ausgewaehlt) : [];\n  const gewaehlt = ausgewaehlt.map((e, i) => (e.ueberBetrieblich && zusammen[i] && !e.befunde.some((b) => b.regel === HOECHSTZAHL_BETRIEB)\n    ? { ...e, befunde: [...e.befunde, { regel: HOECHSTZAHL_BETRIEB, stufe: \"achtung\", art: \"regel\",\n      text: `${befundText(HOECHSTZAHL_BETRIEB)}: ${zusammen[i]}`, quelle: \"Höchstzahl des Betriebs für diese Person\" }] } : e));\n  /* Ist alles belegt, lässt sich der Vorgang trotzdem abschließen — sonst bliebe er für immer offen. */\n",
      "\n  const gewaehlt = eintraege.filter((e, i) => auswahl.has(i) && !e.belegt);\n  /* Ist alles belegt, lässt sich der Vorgang trotzdem abschließen — sonst bliebe er für immer offen. */\n"],
    ["  const [uebersprungen, setUebersprungen] = useState(false);\n  const [begruendung, setBegruendung] = useState(\"\");\n\n",
      "  const [uebersprungen, setUebersprungen] = useState(false);\n\n"],
    ["import { fLang, fKurz } from \"../lib/datum.js\";\nimport { WARNSTUFEN, stufeRang, hoechsteStufe, ABWEICHUNG_GRUENDE, befundText,\n  HOECHSTZAHL_BETRIEB, BEGRUENDUNG_MIN, darfHoechstzahlUeberschreiten } from \"../warnstufen.js\";\nimport { ueberHoechstzahl } from \"../lib/selbstplanung.js\";\nimport { Sheet } from \"../ui/leisten.jsx\";\nimport { krankRolle } from \"../lib/berechtigung.js\";\n",
      "import { fLang, fKurz } from \"../lib/datum.js\";\nimport { WARNSTUFEN, stufeRang, hoechsteStufe, ABWEICHUNG_GRUENDE } from \"../warnstufen.js\";\nimport { Sheet } from \"../ui/leisten.jsx\";\n"],
  ],
  "src/app/aktionen/plan.js": [
    ["      },\n      setzeEinschraenkung: (pid, k, v) => mUpd((m) => ({ ...m, personen: m.personen.map((p) => {\n        if (p.id !== pid) return p;\n        const e = { ...(p.einschraenkungen || {}), [k]: v };\n        /* Das Kennzeichen „rein betrieblich“ gehört zur Zahl: ohne Zahl oder bei neuer Zahl ohne Leitung fällt es weg. */\n        if (k === \"maxDiensteWoche\" && (!v || !darfHoechstzahlUeberschreiten(krankRolle(sitz)))) delete e.maxDiensteWocheBetrieblich;\n        return { ...p, einschraenkungen: e };\n      }) }), \"Einsatzeinschränkung geändert\"),\n      /* E-13: Bestätigungsaufgabe zu einer vorläufigen Planänderung (Server: plan-vorlaeufig.mjs). „verwerfen“ verwirft nur\n",
      "      },\n      setzeEinschraenkung: (pid, k, v) => mUpd((m) => ({ ...m, personen: m.personen.map((p) => p.id === pid\n        ? { ...p, einschraenkungen: { ...(p.einschraenkungen || {}), [k]: v } } : p) }), \"Einsatzeinschränkung geändert\"),\n      /* E-13: Bestätigungsaufgabe zu einer vorläufigen Planänderung (Server: plan-vorlaeufig.mjs). „verwerfen“ verwirft nur\n"],
    ["import { nurVergangenVerwendet } from \"../../lib/dienstart-archiv.js\";\nimport { darfHoechstzahlUeberschreiten } from \"../../../server/lib/bestaetigungen.mjs\";\nimport { behalten } from \"../../lib/mitteilungsliste.js\";\n",
      "import { nurVergangenVerwendet } from \"../../lib/dienstart-archiv.js\";\nimport { behalten } from \"../../lib/mitteilungsliste.js\";\n"],
  ],
  "src/komponenten/entwurfsansicht.jsx": [
    ["      {lage && (\n        <Bestaetigungsfrage lage={lage} m={m} rolle={sitz.rolle} onSchliessen={() => setLage(null)}\n          onBestaetigen={(gelesen, sammel, begruendung) => freigeben(bestaetigungenFuer(m, lage, gelesen, sammel, kontext.wer(), begruendung))} />)}\n    </Card>);\n",
      "      {lage && (\n        <Bestaetigungsfrage lage={lage} m={m} onSchliessen={() => setLage(null)}\n          onBestaetigen={(gelesen, sammel) => freigeben(bestaetigungenFuer(m, lage, gelesen, sammel, kontext.wer()))} />)}\n    </Card>);\n"],
  ],
  "src/komponenten/telefon-heute.jsx": [
    ["  const mitIst = !ist.nichtVerfuegbar && soll > 0;\n  const tausch = offeneGesuche(m.anfragen, d0).filter((a) => a.personId !== p.id).length;\n  /* Einsatzanfragen sind Angebote der Planung, keine eigenen Anträge (sie stehen unter „Das wartet auf dich“). */\n",
      "  const mitIst = !ist.nichtVerfuegbar && soll > 0;\n  const tausch = (m.anfragen || []).filter((a) => a.typ === \"tausch\" && a.status === \"offen\" && !a.partnerId && a.personId !== p.id).length;\n  /* Einsatzanfragen sind Angebote der Planung, keine eigenen Anträge (sie stehen unter „Das wartet auf dich“). */\n"],
    ["import { gruss, kuerzel } from \"./startkacheln.jsx\";\nimport { offeneGesuche } from \"../lib/tauschgesuche.js\";\n\n",
      "import { gruss, kuerzel } from \"./startkacheln.jsx\";\n\n"],
  ],
  "src/lib/entwurfsansicht.js": [
    ["  const best = { eintraege: (Array.isArray(lage.fachbefunde) ? lage.fachbefunde : []).map((f) => ({ personId: f.personId, datum: f.datum,\n    dienstId: f.dienstId, befunde: f.befunde })), gelesen, grundArt: begruendung ? \"sonstiges\" : null, grundText: begruendung };\n  const bekannt = new Set((istObjekt(m) && Array.isArray(m.bestaetigungen) ? m.bestaetigungen : []).map((e) => e && e.id));\n",
      "  const best = { eintraege: (Array.isArray(lage.fachbefunde) ? lage.fachbefunde : []).map((f) => ({ personId: f.personId, datum: f.datum,\n    dienstId: f.dienstId, befunde: f.befunde })), gelesen, grundArt: null };\n  const bekannt = new Set((istObjekt(m) && Array.isArray(m.bestaetigungen) ? m.bestaetigungen : []).map((e) => e && e.id));\n"],
    [" */\nexport function bestaetigungenFuer(m, lage, gelesen, sammel, wer, begruendung = \"\") {\n  if (sammel) return (Array.isArray(lage.sammelVorschlag) ? lage.sammelVorschlag : []).map((g) => ({ id: uid(\"bs\"), art: \"sammel\",\n",
      " */\nexport function bestaetigungenFuer(m, lage, gelesen, sammel, wer) {\n  if (sammel) return (Array.isArray(lage.sammelVorschlag) ? lage.sammelVorschlag : []).map((g) => ({ id: uid(\"bs\"), art: \"sammel\",\n"],
  ],
  "src/lib/offene-schichten.js": [
    ["  if (sperre) return { darf: false, grund: sperre.text, hindernisse: [sperre.text] };\n  /* Die Höchstzahl bindet auch die eigene Bewerbung; überschreiten kann nur die Leitung beim Einteilen. */\n  const hoechstzahl = bef.find((b) => b.regel === \"maxDiensteWocheBetrieb\");\n  if (hoechstzahl) return { darf: false, grund: hoechstzahl.text, hindernisse: [hoechstzahl.text] };\n  const h = bef.map((b) => b.text);\n",
      "  if (sperre) return { darf: false, grund: sperre.text, hindernisse: [sperre.text] };\n  const h = bef.map((b) => b.text);\n"],
  ],
  "src/warnstufen.js": [
    ["export { BEFUND_KATALOG, befundText, protokollFuellstand };\nexport { HOECHSTZAHL_BETRIEB, BEGRUENDUNG_MIN, darfHoechstzahlUeberschreiten } from \"../server/lib/bestaetigungen.mjs\";\n\n",
      "export { BEFUND_KATALOG, befundText, protokollFuellstand };\n\n"],
  ],
});

export function ohneHoechst1212(datei, text) {
  return (NACHTRAG_HOECHST1212[datei] || []).reduce((t, [neu, alt]) => {
    if (t.split(neu).length !== 2) throw new Error(`Höchstzahl-Nachtrag in ${datei} nicht genau einmal: ${neu.slice(0, 60)}`);
    return t.replace(neu, () => alt);
  }, text);
}
