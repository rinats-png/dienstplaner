/* ==========================================================================
   Bewusste Abweichungen von den gepinnten Basen (W70-Härtungen, 19.12.2026):
     - src/App.jsx (w4a): asynchrone Clipboard-Rejection abfangen (Fallback
       window.prompt), aria-current="page" in der mobilen Betreiber-Navigation,
       Rejection-Handler an SP.nachtragSenden(g).then(...). (+8 Zeilen)
     - src/ansichten/anmeldung.jsx (d): aria-label="Betrieb auswählen" am
       <Sel>-Auswahlfeld der Rollenwahl. (+0 Zeilen)
     - src/ansichten/monatsabschluss.jsx (w4b): Doppel-Submit-Sperre (useRef +
       sendet-State + disabled={sendet}) und 320px-sichere minWidth-Werte.
       (+8 Zeilen)
     - src/ansichten/hilfe-frage.jsx (w3b): Doppel-Submit-Guard in senden(). (+1 Zeile)
     - src/ansichten/mailbestaetigung.jsx (d): Doppel-Submit-Sperre (useRef +
       try/catch/finally) und role="alert" bei Fehler.
   Jede Stelle wird wörtlich und genau einmal zurückgerechnet (sonst Error),
   damit alle nachgelagerten Byte-Pins unverändert weiter gegen die Basis
   prüfen. Keine Form-, Farb- oder Inline-Stil-Erweiterungen.
   ========================================================================== */

const ERSATZ = Object.freeze({
  "src/App.jsx": [
    [
      '              try {\n                const p = navigator.clipboard && navigator.clipboard.writeText ? navigator.clipboard.writeText(t) : null;\n                if (p && typeof p.catch === "function") p.catch(() => window.prompt("Text kopieren:", t));\n                else if (!p) window.prompt("Text kopieren:", t);\n              } catch (e) { window.prompt("Text kopieren:", t); }\n',
      '              try { navigator.clipboard.writeText(t); } catch (e) { window.prompt("Text kopieren:", t); }\n',
    ],
    [
      '                <button key={id} className={`slink${aktiveView === id ? " on" : ""}`}\n                  aria-current={aktiveView === id ? "page" : undefined}\n                  onClick={() => { setView(id); setDetail(null); setSeiteOffen(false); }}>{label}</button>))',
      '                <button key={id} className={`slink${aktiveView === id ? " on" : ""}`}\n                  onClick={() => { setView(id); setDetail(null); setSeiteOffen(false); }}>{label}</button>))',
    ],
    [
      '                    SP.nachtragSenden(g).then(\n                      (r) => { if (r && r.ok) melde("Gespeichert — mit Plan-Nachtrag."); },\n                      (e) => melde(`Speichern fehlgeschlagen: ${String((e && e.message) || e)}`),\n                    ); }}>Mit Grund speichern</Btn>)}',
      '                    SP.nachtragSenden(g).then((r) => { if (r && r.ok) melde("Gespeichert — mit Plan-Nachtrag."); }); }}>Mit Grund speichern</Btn>)}',
    ],
  ],
  "src/ansichten/anmeldung.jsx": [
    [
      '<Sel aria-label="Betrieb auswählen" value={mid} onChange={(e) => setMid(e.target.value)} style={{ width: 280 }}>',
      '<Sel value={mid} onChange={(e) => setMid(e.target.value)} style={{ width: 280 }}>',
    ],
  ],
  "src/ansichten/monatsabschluss.jsx": [
    [
      'import { useState, useRef } from "react";',
      'import { useState } from "react";',
    ],
    [
      '  /* Überstimmung offener/geänderter Vormonate beim Lohnexport (WP-16, Nachtrag vierter Review A-2): Kategorie und Begründung. */\n  const [trotz, setTrotz] = useState(null);\n  const [sendet, setSendet] = useState(false);\n  const sperre = useRef(false);\n  const ausfuehren = async (fn) => {\n    if (sperre.current) return false;\n    sperre.current = true; setSendet(true);\n    try { return await fn(); }\n    finally { sperre.current = false; setSendet(false); }\n  };\n',
      '  /* Überstimmung offener/geänderter Vormonate beim Lohnexport (WP-16, Nachtrag vierter Review A-2): Kategorie und Begründung. */\n  const [trotz, setTrotz] = useState(null);\n',
    ],
    [
      '  const bestaetigen = () => { if (rueckfrage && rueckfrage.vormonate) setTrotz({ kategorie: "", grund: "" }); else ausfuehren(() => akt.lohnexportBestaetigen(ym)); };',
      '  const bestaetigen = () => { if (rueckfrage && rueckfrage.vormonate) setTrotz({ kategorie: "", grund: "" }); else akt.lohnexportBestaetigen(ym); };',
    ],
    [
      '        {!zu && !laufend && akt && <Btn size="sm" kind="primary" disabled={sendet} onClick={() => ausfuehren(() => akt.monatAbschliessen(ym))}>Monat abschließen</Btn>}',
      '        {!zu && !laufend && akt && <Btn size="sm" kind="primary" onClick={() => akt.monatAbschliessen(ym)}>Monat abschließen</Btn>}',
    ],
    [
      '          && <Btn size="sm" disabled={sendet} onClick={bestaetigen}>Lohnexport bestätigen</Btn>}',
      '          && <Btn size="sm" onClick={bestaetigen}>Lohnexport bestätigen</Btn>}',
    ],
    [
      '          && <Btn size="sm" disabled={sendet} onClick={() => ausfuehren(() => akt.lohnexportFreigeben(ym))}>Lohnexport freigeben</Btn>}',
      '          && <Btn size="sm" onClick={() => akt.lohnexportFreigeben(ym)}>Lohnexport freigeben</Btn>}',
    ],
    [
      '              placeholder="Begründung (10–500 Zeichen)" style={{ flex: 1, minWidth: "min(240px, 100%)" }} />\n            <Btn size="sm" kind="danger" disabled={sendet || !trotz.kategorie || trotz.grund.trim().length < 10 || trotz.grund.trim().length > 500}\n              onClick={async () => { if (await ausfuehren(() => akt.lohnexportBestaetigen(ym, { kategorie: trotz.kategorie, grund: trotz.grund.trim() }))) setTrotz(null); }}>Trotz Vormonat bestätigen</Btn>',
      '              placeholder="Begründung (10–500 Zeichen)" style={{ flex: 1, minWidth: 240 }} />\n            <Btn size="sm" kind="danger" disabled={!trotz.kategorie || trotz.grund.trim().length < 10 || trotz.grund.trim().length > 500}\n              onClick={async () => { if (await akt.lohnexportBestaetigen(ym, { kategorie: trotz.kategorie, grund: trotz.grund.trim() })) setTrotz(null); }}>Trotz Vormonat bestätigen</Btn>',
    ],
    [
      '          <Inp value={grund} onChange={(x) => setGrund(x.target.value)} aria-label="Grund für das Wiederöffnen" placeholder="Grund (mindestens 10 Zeichen)" style={{ flex: 1, minWidth: "min(240px, 100%)" }} />\n          <Btn size="sm" kind="danger" disabled={sendet || grund.trim().length < 10}\n            onClick={async () => { if (await ausfuehren(() => akt.monatWiederoeffnen(ym, grund))) setOeffnen(false); }}>Monat wiederöffnen</Btn>',
      '          <Inp value={grund} onChange={(x) => setGrund(x.target.value)} aria-label="Grund für das Wiederöffnen" placeholder="Grund (mindestens 10 Zeichen)" style={{ flex: 1, minWidth: 240 }} />\n          <Btn size="sm" kind="danger" disabled={grund.trim().length < 10}\n            onClick={async () => { if (await akt.monatWiederoeffnen(ym, grund)) setOeffnen(false); }}>Monat wiederöffnen</Btn>',
    ],
  ],
  "src/ansichten/hilfe-frage.jsx": [
    [
      '  const senden = async () => {\n    if (zustand === "laedt") return;\n    const t = frage.trim();',
      '  const senden = async () => {\n    const t = frage.trim();',
    ],
  ],
  "src/ansichten/mailbestaetigung.jsx": [
    [
      'import { useState, useEffect, useRef } from "react";',
      'import { useState, useEffect } from "react";',
    ],
    [
      '  const [meldung, setMeldung] = useState("");\n  const [istFehler, setIstFehler] = useState(false);\n  const [laeuft, setLaeuft] = useState(false);\n  const laeuftRef = useRef(false);',
      '  const [meldung, setMeldung] = useState("");\n  const [laeuft, setLaeuft] = useState(false);',
    ],
    [
      '  const anfordern = async () => {\n    if (laeuftRef.current) return;\n    laeuftRef.current = true;\n    setLaeuft(true);\n    try {\n      const r = await SP.mailBestaetigungAnfordern();\n      setIstFehler(!r.ok);\n      setMeldung(r.ok ? "Code verschickt. Er gilt 30 Minuten." : r.text || "Die Bestätigung konnte nicht angefordert werden.");\n      if (r.ok) setStand((s) => (s ? { ...s, ausstehend: true } : s));\n    } catch {\n      setIstFehler(true);\n      setMeldung("Die Verbindung ist unterbrochen. Bitte später erneut versuchen.");\n    } finally {\n      laeuftRef.current = false;\n      setLaeuft(false);\n    }\n  };\n  const einloesen = async () => {\n    if (laeuftRef.current || !code.trim()) return;\n    laeuftRef.current = true;\n    setLaeuft(true);\n    try {\n      const r = await SP.mailBestaetigen(code);\n      if (r.ok) { setCode(""); setIstFehler(false); setMeldung(""); setStand((s) => (s ? { ...s, bestaetigt: true, ausstehend: false } : s)); }\n      else { setIstFehler(true); setMeldung(r.text || "Der Code konnte nicht bestätigt werden."); }\n    } catch {\n      setIstFehler(true);\n      setMeldung("Die Verbindung ist unterbrochen. Bitte später erneut versuchen.");\n    } finally {\n      laeuftRef.current = false;\n      setLaeuft(false);\n    }\n  };',
      '  const anfordern = async () => {\n    setLaeuft(true);\n    const r = await SP.mailBestaetigungAnfordern();\n    setLaeuft(false);\n    setMeldung(r.ok ? "Code verschickt. Er gilt 30 Minuten." : r.text || "");\n    if (r.ok) setStand({ ...stand, ausstehend: true });\n  };\n  const einloesen = async () => {\n    setLaeuft(true);\n    const r = await SP.mailBestaetigen(code);\n    setLaeuft(false);\n    if (r.ok) { setCode(""); setMeldung(""); setStand({ ...stand, bestaetigt: true, ausstehend: false }); }\n    else setMeldung(r.text || "");\n  };',
    ],
    [
      '      {meldung && <div role={istFehler ? "alert" : "status"} style={{ fontSize: 13, color: istFehler ? C.danger : C.dim, marginTop: 8 }}>{meldung}</div>}',
      '      {meldung && <div role="status" style={{ fontSize: 13, color: C.dim, marginTop: 8 }}>{meldung}</div>}',
    ],
  ],
});

/** Nimmt dokumentierte W70-Härtungen wörtlich und genau einmal zurück (innerste Schicht vor Alt-Nachträgen). */
export function ohneW70Nachtrag(datei, text) {
  const stellen = ERSATZ[datei];
  if (!stellen) return text;
  return stellen.reduce((t, [neu, alt], i) => {
    if (t.split(neu).length !== 2) {
      throw new Error(`W70-Nachtrag in ${datei} (Stelle ${i + 1}) nicht genau einmal`);
    }
    return t.replace(neu, () => alt);
  }, text);
}
