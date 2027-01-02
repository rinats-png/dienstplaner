/* ==========================================================================
   Bewusste Abweichungen von den gepinnten Basen (W71-Härtungen, 19.12.2026):
     - src/ansichten/betreibermandanten.jsx: synchrone useRef-Sperre in
       TarifwechselFormular.senden.
     - src/ansichten/betreiberrechnungen.jsx: scope="col", aria-label am
       Monatsfeld, minmax(min(100%, 230px), 1fr), Number.isFinite-Guard auf
       Bruttosumme, Steuersatz und Zahlungsziel.
     - src/ansichten/abrechnungsdaten.jsx: Number.isFinite-Guard auf Zuschlag-Prozent.
     - src/ansichten/lohnausgabe.jsx: synchrone useRef-Sperre in Klaerungsbericht.laden.
     - src/ansichten/mandantenrechner.jsx: minmax(min(100%, 250px), 1fr) und
       Number.isFinite-Guard auf Standortgröße.
     - src/ansichten/tarifwerk.jsx: synchrone Doppel-Submit-Sperre beim Anwenden.
     - src/ansichten/mandantanlegen.jsx: 320px-Grids in Schritt 1,
       Number.isFinite-Guards und aria-label in Qualifikationszeilen.
     - src/ansichten/mandantneuanlegen.jsx: synchrone useRef-Sperre in anlegen.
   Jede Stelle wird wörtlich und genau einmal zurückgerechnet (sonst Error),
   damit alle nachgelagerten Byte-Pins unverändert weiter gegen die Basis
   prüfen. Keine Form-, Farb- oder Inline-Stil-Erweiterungen.
   ========================================================================== */

const ERSATZ = Object.freeze({
  "src/ansichten/betreibermandanten.jsx": [
    [
      'import { useState, useRef } from "react";',
      'import { useState } from "react";',
    ],
    [
      '  const [laeuft, setLaeuft] = useState(false);\n  const sperreRef = useRef(false);\n  const vorgemerkt = (s.tarifVerlauf || []).find((e) => e && typeof e.ab === "string" && e.ab > laufend);\n  const name = (stufenFuer(preisversionFuer(s)).find((t) => t.id === s.tarif) || { name: s.tarif || "—" }).name;\n  const senden = async () => {\n    if (sperreRef.current) return;\n    sperreRef.current = true;\n    setFehler(null); setLaeuft(true);\n    try {\n      await akt.tarifWechseln(s.id, { zu, zustimmung: zustimmung.trim(), ab, zweifaktor: code.trim() });\n      setOffen(false); setZustimmung("");\n    } catch (e) { setFehler(e.message); } finally { sperreRef.current = false; setCode(""); setLaeuft(false); }\n  };',
      '  const [laeuft, setLaeuft] = useState(false);\n  const vorgemerkt = (s.tarifVerlauf || []).find((e) => e && typeof e.ab === "string" && e.ab > laufend);\n  const name = (stufenFuer(preisversionFuer(s)).find((t) => t.id === s.tarif) || { name: s.tarif || "—" }).name;\n  const senden = async () => {\n    setFehler(null); setLaeuft(true);\n    try {\n      await akt.tarifWechseln(s.id, { zu, zustimmung: zustimmung.trim(), ab, zweifaktor: code.trim() });\n      setOffen(false); setZustimmung("");\n    } catch (e) { setFehler(e.message); } finally { setCode(""); setLaeuft(false); }\n  };',
    ],
  ],
  "src/ansichten/betreiberrechnungen.jsx": [
    [
      '  const summe = db.rechnungen.reduce((a, r) => a + (Number.isFinite(Number(r?.brutto)) ? Number(r.brutto) : 0), 0);\n  const betreiber = db.betreiber || BETREIBER_LEER;\n  const steuersatz = Number.isFinite(Number(betreiber.steuersatz)) ? Number(betreiber.steuersatz) : 0;\n  const zahlungsziel = Number.isFinite(Number(betreiber.zahlungsziel)) ? Number(betreiber.zahlungsziel) : 0;\n  return (\n    <div>\n      <H1 sub="Die Rechnung entsteht aus dem Zugangsbestand zum Zeitpunkt der Erstellung. Ausgabe als PDF oder als Word-Dokument."\n        right={<div style={{ display: "flex", gap: 10, alignItems: "center", flexWrap: "wrap" }}>\n          <Inp type="month" aria-label="Rechnungsmonat" value={monat} onChange={(e) => setMonat(e.target.value)} style={{ minWidth: 185, maxWidth: "100%" }} />\n          <Btn kind="primary" onClick={() => akt.rechnungslauf(monat)}>Rechnungslauf starten</Btn>\n        </div>}>Rechnungen</H1>\n\n      <KpiRow min={200}>\n        <Kpi label="Erzeugte Rechnungen" value={db.rechnungen.length} />\n        <Kpi label="Gesamtbetrag brutto" value={eur0(summe)} tone="accent" />\n        <Kpi label="Abzurechnende Mandanten" value={offen.length} sub="Status aktiv oder gekündigt" />\n        <Kpi label="Umsatzsteuer" value={`${steuersatz} %`} sub={`Zahlungsziel ${zahlungsziel} Tage`} />\n      </KpiRow>',
      '  const summe = db.rechnungen.reduce((a, r) => a + r.brutto, 0);\n  return (\n    <div>\n      <H1 sub="Die Rechnung entsteht aus dem Zugangsbestand zum Zeitpunkt der Erstellung. Ausgabe als PDF oder als Word-Dokument."\n        right={<div style={{ display: "flex", gap: 10, alignItems: "center", flexWrap: "wrap" }}>\n          <Inp type="month" value={monat} onChange={(e) => setMonat(e.target.value)} style={{ minWidth: 185, maxWidth: "100%" }} />\n          <Btn kind="primary" onClick={() => akt.rechnungslauf(monat)}>Rechnungslauf starten</Btn>\n        </div>}>Rechnungen</H1>\n\n      <KpiRow min={200}>\n        <Kpi label="Erzeugte Rechnungen" value={db.rechnungen.length} />\n        <Kpi label="Gesamtbetrag brutto" value={eur0(summe)} tone="accent" />\n        <Kpi label="Abzurechnende Mandanten" value={offen.length} sub="Status aktiv oder gekündigt" />\n        <Kpi label="Umsatzsteuer" value={`${(db.betreiber || BETREIBER_LEER).steuersatz} %`} sub={`Zahlungsziel ${(db.betreiber || BETREIBER_LEER).zahlungsziel} Tage`} />\n      </KpiRow>',
    ],
    [
      '                <th key={i} scope="col" style={{ textAlign: i > 2 ? "right" : "left", padding: "13px 18px", borderBottom: `1px solid ${C.lineSoft}` }}>',
      '                <th key={i} style={{ textAlign: i > 2 ? "right" : "left", padding: "13px 18px", borderBottom: `1px solid ${C.lineSoft}` }}>',
    ],
    [
      '        <div style={{ padding: 22, display: "grid", gridTemplateColumns: "repeat(auto-fit,minmax(min(100%, 230px), 1fr))", gap: 15 }}>\n          <Field label="Firma"><Inp value={(db.betreiber || BETREIBER_LEER).firma} onChange={(e) => akt.setzeBetreiber("firma", e.target.value)} /></Field>\n          <Field label="Umsatzsteuer-Identifikationsnummer"><Inp value={(db.betreiber || BETREIBER_LEER).ustId} onChange={(e) => akt.setzeBetreiber("ustId", e.target.value)} /></Field>\n          <Field label="IBAN"><Inp value={(db.betreiber || BETREIBER_LEER).iban} onChange={(e) => akt.setzeBetreiber("iban", e.target.value)} /></Field>\n          <Field label="Umsatzsteuersatz in Prozent"><Inp type="number" value={(db.betreiber || BETREIBER_LEER).steuersatz}\n            onChange={(e) => { const v = Number(e.target.value); if (Number.isFinite(v)) akt.setzeBetreiber("steuersatz", v); }} /></Field>\n          <Field label="Zahlungsziel in Tagen"><Inp type="number" value={(db.betreiber || BETREIBER_LEER).zahlungsziel}\n            onChange={(e) => { const v = Number(e.target.value); if (Number.isFinite(v)) akt.setzeBetreiber("zahlungsziel", v); }} /></Field>',
      '        <div style={{ padding: 22, display: "grid", gridTemplateColumns: "repeat(auto-fit,minmax(230px,1fr))", gap: 15 }}>\n          <Field label="Firma"><Inp value={(db.betreiber || BETREIBER_LEER).firma} onChange={(e) => akt.setzeBetreiber("firma", e.target.value)} /></Field>\n          <Field label="Umsatzsteuer-Identifikationsnummer"><Inp value={(db.betreiber || BETREIBER_LEER).ustId} onChange={(e) => akt.setzeBetreiber("ustId", e.target.value)} /></Field>\n          <Field label="IBAN"><Inp value={(db.betreiber || BETREIBER_LEER).iban} onChange={(e) => akt.setzeBetreiber("iban", e.target.value)} /></Field>\n          <Field label="Umsatzsteuersatz in Prozent"><Inp type="number" value={(db.betreiber || BETREIBER_LEER).steuersatz}\n            onChange={(e) => akt.setzeBetreiber("steuersatz", Number(e.target.value))} /></Field>\n          <Field label="Zahlungsziel in Tagen"><Inp type="number" value={(db.betreiber || BETREIBER_LEER).zahlungsziel}\n            onChange={(e) => akt.setzeBetreiber("zahlungsziel", Number(e.target.value))} /></Field>',
    ],
  ],
  "src/ansichten/abrechnungsdaten.jsx": [
    [
      '                  onChange={(e) => { const roh = String(e.target.value).trim(); if (roh === "") akt.setzeZuschlag(z.id, "prozent", null); else if (Number.isFinite(Number(roh)) && Number(roh) >= 0) akt.setzeZuschlag(z.id, "prozent", Number(roh)); }} />',
      '                  onChange={(e) => akt.setzeZuschlag(z.id, "prozent", Number(e.target.value))} />',
    ],
  ],
  "src/ansichten/lohnausgabe.jsx": [
    [
      'import { useState, useMemo, useRef } from "react";',
      'import { useState, useMemo } from "react";',
    ],
    [
      '  const [laeuft, setLaeuft] = useState(false);\n  const sperreRef = useRef(false);\n  if (!da) return null;\n  const abschluss = m.monatsabschluss && m.monatsabschluss[ym];\n  const abdruck = abschluss && abschluss.abgeschlossen === true && typeof abschluss.abdruck === "string" ? abschluss.abdruck : null;\n\n  const laden = async () => {\n    if (sperreRef.current) return;\n    sperreRef.current = true;\n    setLaeuft(true); setFehler(null); setBericht(null);\n    try { setBericht(await SP.klaerungsberichtLesen(ym, abdruck)); }\n    catch (e) { setFehler(e.message); }\n    finally { sperreRef.current = false; setLaeuft(false); }\n  };',
      '  const [laeuft, setLaeuft] = useState(false);\n  if (!da) return null;\n  const abschluss = m.monatsabschluss && m.monatsabschluss[ym];\n  const abdruck = abschluss && abschluss.abgeschlossen === true && typeof abschluss.abdruck === "string" ? abschluss.abdruck : null;\n\n  const laden = async () => {\n    setLaeuft(true); setFehler(null); setBericht(null);\n    try { setBericht(await SP.klaerungsberichtLesen(ym, abdruck)); }\n    catch (e) { setFehler(e.message); }\n    finally { setLaeuft(false); }\n  };',
    ],
  ],
  "src/ansichten/mandantenrechner.jsx": [
    [
      '                  onChange={(ev) => { const v = Number(ev.target.value); if (Number.isFinite(v)) aendereStandort(i, v); }} />',
      '                  onChange={(ev) => aendereStandort(i, Number(ev.target.value))} />',
    ],
    [
      '      <div aria-live="polite" style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit,minmax(min(100%, 250px), 1fr))", gap: 14 }}>',
      '      <div aria-live="polite" style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit,minmax(250px,1fr))", gap: 14 }}>',
    ],
  ],
  "src/ansichten/tarifwerk.jsx": [
    [
      'import { useState, useMemo, useRef } from "react";',
      'import { useState, useMemo } from "react";',
    ],
    [
      '  const [gewaehlt, setGewaehlt] = useState(null);\n  const sperreRef = useRef(false);\n  const vorlagen = useMemo(() => tarifVorlagen(m.branche), [m.branche]);\n  const t = gewaehlt ? tarifwerk(gewaehlt) : null;\n  const vorschau = useMemo(\n    () => (t ? tarifAnwenden(m, t.id, heute()) : null), [m, t]);\n  const aktuell = m.tarifwerk || null;\n  const anwenden = () => {\n    if (sperreRef.current || !t) return;\n    sperreRef.current = true;\n    try {\n      const r = akt.tarifwerkAnwenden(t.id);\n      setGewaehlt(null);\n      if (r && typeof r.finally === "function") r.finally(() => { sperreRef.current = false; });\n      else sperreRef.current = false;\n    } catch (e) {\n      sperreRef.current = false;\n      throw e;\n    }\n  };',
      '  const [gewaehlt, setGewaehlt] = useState(null);\n  const vorlagen = useMemo(() => tarifVorlagen(m.branche), [m.branche]);\n  const t = gewaehlt ? tarifwerk(gewaehlt) : null;\n  const vorschau = useMemo(\n    () => (t ? tarifAnwenden(m, t.id, heute()) : null), [m, t]);\n  const aktuell = m.tarifwerk || null;',
    ],
    [
      '              <Btn kind="primary" disabled={vorschau.geaendert.length === 0}\n                onClick={anwenden}>',
      '              <Btn kind="primary" disabled={vorschau.geaendert.length === 0}\n                onClick={() => { akt.tarifwerkAnwenden(t.id); setGewaehlt(null); }}>',
    ],
  ],
  "src/ansichten/mandantanlegen.jsx": [
    [
      '          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit,minmax(min(100%, 220px), 1fr))", gap: 13 }}>\n            <Field label="Branche" hint="Bestimmt die Vorschläge für Modell und Bezeichnungen.">',
      '          <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 13 }}>\n            <Field label="Branche" hint="Bestimmt die Vorschläge für Modell und Bezeichnungen.">',
    ],
    [
      '          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit,minmax(min(100%, 220px), 1fr))", gap: 13 }}>\n            <Field label="Ansprechpartner">',
      '          <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 13 }}>\n            <Field label="Ansprechpartner">',
    ],
    [
      '          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit,minmax(min(100%, 200px), 1fr))", gap: 13 }}>\n            <Field label="Rechnungsanschrift"><textarea className="inp" rows={3} value={f.anschrift}',
      '          <div style={{ display: "grid", gridTemplateColumns: "2fr 1fr", gap: 13 }}>\n            <Field label="Rechnungsanschrift"><textarea className="inp" rows={3} value={f.anschrift}',
    ],
    [
      '                <Field label="Umkreis in Metern"><Inp type="number" value={s.radius}\n                  onChange={(e) => { const v = Number(e.target.value); if (Number.isFinite(v)) setz("standorte", f.standorte.map((x, k) => k === i ? { ...x, radius: v } : x)); }} /></Field>',
      '                <Field label="Umkreis in Metern"><Inp type="number" value={s.radius}\n                  onChange={(e) => setz("standorte", f.standorte.map((x, k) => k === i ? { ...x, radius: Number(e.target.value) } : x))} /></Field>',
    ],
    [
      '                <Field key={k} label={l}>\n                  <Inp type="number" step="0.5" value={f[k]} onChange={(ev) => { const v = Number(ev.target.value); if (Number.isFinite(v)) setz(k, v); }} />\n                </Field>))}',
      '                <Field key={k} label={l}>\n                  <Inp type="number" step="0.5" value={f[k]} onChange={(ev) => setz(k, Number(ev.target.value))} />\n                </Field>))}',
    ],
    [
      '                <Inp value={q.name} placeholder="Bezeichnung" aria-label={`Bezeichnung der Qualifikation ${i + 1}`} style={{ flex: "1 1 200px", width: "auto" }}\n                  onChange={(e) => setz("qualifikationen", f.qualifikationen.map((x, k) => k === i ? { ...x, name: e.target.value } : x))} />\n                <Inp value={q.kurz} maxLength={4} placeholder="Kürzel" aria-label={`Kürzel der Qualifikation ${q.name || i + 1}`} style={{ width: 90 }}\n                  onChange={(e) => setz("qualifikationen", f.qualifikationen.map((x, k) => k === i ? { ...x, kurz: e.target.value.toUpperCase() } : x))} />\n                <Sel value={q.gueltigMonate === null ? "" : q.gueltigMonate} aria-label={`Gültigkeit der Qualifikation ${q.name || i + 1}`} style={{ width: 140 }}',
      '                <Inp value={q.name} placeholder="Bezeichnung" style={{ flex: "1 1 200px", width: "auto" }}\n                  onChange={(e) => setz("qualifikationen", f.qualifikationen.map((x, k) => k === i ? { ...x, name: e.target.value } : x))} />\n                <Inp value={q.kurz} maxLength={4} placeholder="Kürzel" style={{ width: 90 }}\n                  onChange={(e) => setz("qualifikationen", f.qualifikationen.map((x, k) => k === i ? { ...x, kurz: e.target.value.toUpperCase() } : x))} />\n                <Sel value={q.gueltigMonate === null ? "" : q.gueltigMonate} style={{ width: 140 }}',
    ],
    [
      '                  <Inp value={q.grundlage || ""}\n                    aria-label={`Rechtsgrundlage der Qualifikation ${q.name || i + 1}`}\n                    placeholder="Rechtsgrundlage — z. B. § 23 IfSG, oder: betrieblich nach Gefährdungsbeurteilung"\n                    onChange={(e) => setz("qualifikationen", f.qualifikationen.map((x, k) => k === i\n                      ? { ...x, grundlage: e.target.value } : x))}\n                    style={{ fontSize: 12.5, flex: "1 1 220px", width: "auto" }} />\n                  {/* Ebene und Bezug sind unabhängig voneinander. § 34a GewO\n                      ist Bundesrecht und gilt trotzdem nur für bestimmte\n                      Tätigkeiten — „gesetzlich" und „für alle" ist nicht\n                      dasselbe, und die Anwendung darf beides nicht\n                      verwechseln. */}\n                  <Sel value={q.ebene || "betrieb"} aria-label={`Ebene der Qualifikation ${q.name || i + 1}`} style={{ fontSize: 12.5, width: 190, maxWidth: "100%" }}\n                    onChange={(e) => setz("qualifikationen", f.qualifikationen.map((x, k) => k === i\n                      ? { ...x, ebene: e.target.value } : x))}>\n                    {Object.entries(EBENEN).map(([k, v]) =>\n                      <option key={k} value={k}>{v.label}</option>)}</Sel>\n                  <Sel value={q.bezug || "person"} aria-label={`Bezug der Qualifikation ${q.name || i + 1}`} style={{ fontSize: 12.5, width: 190, maxWidth: "100%" }}',
      '                  <Inp value={q.grundlage || ""}\n                    placeholder="Rechtsgrundlage — z. B. § 23 IfSG, oder: betrieblich nach Gefährdungsbeurteilung"\n                    onChange={(e) => setz("qualifikationen", f.qualifikationen.map((x, k) => k === i\n                      ? { ...x, grundlage: e.target.value } : x))}\n                    style={{ fontSize: 12.5, flex: "1 1 220px", width: "auto" }} />\n                  {/* Ebene und Bezug sind unabhängig voneinander. § 34a GewO\n                      ist Bundesrecht und gilt trotzdem nur für bestimmte\n                      Tätigkeiten — „gesetzlich" und „für alle" ist nicht\n                      dasselbe, und die Anwendung darf beides nicht\n                      verwechseln. */}\n                  <Sel value={q.ebene || "betrieb"} style={{ fontSize: 12.5, width: 190, maxWidth: "100%" }}\n                    onChange={(e) => setz("qualifikationen", f.qualifikationen.map((x, k) => k === i\n                      ? { ...x, ebene: e.target.value } : x))}>\n                    {Object.entries(EBENEN).map(([k, v]) =>\n                      <option key={k} value={k}>{v.label}</option>)}</Sel>\n                  <Sel value={q.bezug || "person"} style={{ fontSize: 12.5, width: 190, maxWidth: "100%" }}',
    ],
    [
      '                <Inp type="number" value={z.prozent} style={{ width: 92 }}\n                  aria-label={`Zuschlag ${z.name} in Prozent`}\n                  onChange={(e) => { const v = Number(e.target.value); if (Number.isFinite(v)) setz("zuschlaege", f.zuschlaege.map((x, k) => k === i ? { ...x, prozent: v } : x)); }} />',
      '                <Inp type="number" value={z.prozent} style={{ width: 92 }}\n                  aria-label={`Zuschlag ${z.name} in Prozent`}\n                  onChange={(e) => setz("zuschlaege", f.zuschlaege.map((x, k) => k === i ? { ...x, prozent: Number(e.target.value) } : x))} />',
    ],
    [
      '                <Field label="Testphase in Tagen" hint={`Höchstens ${testbetriebRegeln().tage} Tage. Keine Kosten, keine Zahlungsdaten, keine automatische Verlängerung.`}>\n                  <Inp type="number" min={1} max={testbetriebRegeln().tage} value={f.testTage} onChange={(e) => { const v = Number(e.target.value); if (Number.isFinite(v)) setz("testTage", v); }} /></Field>)}',
      '                <Field label="Testphase in Tagen" hint={`Höchstens ${testbetriebRegeln().tage} Tage. Keine Kosten, keine Zahlungsdaten, keine automatische Verlängerung.`}>\n                  <Inp type="number" min={1} max={testbetriebRegeln().tage} value={f.testTage} onChange={(e) => setz("testTage", Number(e.target.value))} /></Field>)}',
    ],
  ],
  "src/ansichten/mandantneuanlegen.jsx": [
    [
      '  const raumVorgang = useRef(null);\n  const zugangVorgang = useRef(null);\n  const anlegenRef = useRef(false);\n\n  const anlegen = async () => {\n    if (!name.trim() || laeuft || anlegenRef.current) return;\n    anlegenRef.current = true;\n    setLaeuft(true); setFehler(null);',
      '  const raumVorgang = useRef(null);\n  const zugangVorgang = useRef(null);\n\n  const anlegen = async () => {\n    if (!name.trim() || laeuft) return;\n    setLaeuft(true); setFehler(null);',
    ],
    [
      '    finally { anlegenRef.current = false; setLaeuft(false); }',
      '    finally { setLaeuft(false); }',
    ],
  ],
});

/** Nimmt dokumentierte W71-Härtungen wörtlich und genau einmal zurück (innerste Schicht vor Alt-Nachträgen). */
export function ohneW71Nachtrag(datei, text) {
  const stellen = ERSATZ[datei];
  if (!stellen) return text;
  return stellen.reduce((t, [neu, alt], i) => {
    if (t.split(neu).length !== 2) {
      throw new Error(`W71-Nachtrag in ${datei} (Stelle ${i + 1}) nicht genau einmal`);
    }
    return t.replace(neu, () => alt);
  }, text);
}
