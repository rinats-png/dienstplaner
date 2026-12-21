/* ==========================================================================
   Bewusste Abweichung (W-CRYSTAL-A / W-E2E-DIALOG-MIG, 20.12.2026):
   - src/App.jsx:
     1) Fehlerauffang: nativer window.prompt-Fallback ersetzt durch <Fenster>-Kopierdialog.
     2) Einbindung <RueckfrageHost /> (src/ui/rueckfrage.jsx) statt nativer confirm()/alert().
     3) themaSetzen: zielThema-Idempotenzprüfung + document.body-Guard.
     4) MutationObserver (sys-theme-sync-webgl) für direkten data-thema-Wechsel.
   Jede Stelle muss exakt einmal vorkommen (sonst Fehler).
   ========================================================================== */
export const NACHTRAG_W_CRYSTAL_A = Object.freeze({
  "src/App.jsx": Object.freeze([
    [
      '  constructor(p) { super(p); this.state = { fehler: null, stelle: null, kopierText: null }; }\n  static getDerivedStateFromError(fehler) { return { fehler }; }\n  componentDidCatch(fehler, info) { this.setState({ stelle: info && info.componentStack }); }\n  zeigeKopierDialog(text) { this.setState({ kopierText: text }); }\n',
      '  constructor(p) { super(p); this.state = { fehler: null, stelle: null }; }\n  static getDerivedStateFromError(fehler) { return { fehler }; }\n  componentDidCatch(fehler, info) { this.setState({ stelle: info && info.componentStack }); }\n',
    ],
    [
      '            <button onClick={() => this.setState({ fehler: null, stelle: null, kopierText: null })} className="btn btn-plain">\n              Zurück versuchen</button>\n            <button className="btn btn-quiet" onClick={() => {\n              const t = `CENTRIC Fehlerbericht\\n${new Date().toLocaleString("de-DE")}\\n\\n${meldung}\\n\\n${this.state.stelle || ""}`;\n              try {\n                const p = navigator.clipboard && navigator.clipboard.writeText ? navigator.clipboard.writeText(t) : null;\n                if (p && typeof p.catch === "function") p.catch(() => this.zeigeKopierDialog(t));\n                else if (!p) this.zeigeKopierDialog(t);\n              } catch (e) { this.zeigeKopierDialog(t); }\n            }}>Bericht kopieren</button>\n          </div>\n        </div>\n        {this.state.kopierText !== null && (\n          <Fenster titel="Text kopieren" breit={560} onClose={() => this.setState({ kopierText: null })}>\n            <div style={{ padding: "14px 24px 24px", display: "grid", gap: 14 }}>\n              <p style={{ margin: 0, fontSize: 13.5, color: C.dim, lineHeight: 1.55 }}>\n                Die Zwischenablage ist nicht verfügbar. Markiere den Bericht und kopiere ihn manuell.</p>\n              <textarea className="inp" readOnly rows={8} value={this.state.kopierText} autoFocus\n                aria-label="Fehlerbericht zum Kopieren"\n                onFocus={(e) => e.currentTarget.select()}\n                style={{ width: "100%", fontFamily: "ui-monospace, monospace", fontSize: 12 }} />\n              <div style={{ display: "flex", justifyContent: "flex-end", gap: 10 }}>\n                <Btn kind="primary" onClick={() => this.setState({ kopierText: null })}>Schließen</Btn>\n              </div>\n            </div>\n          </Fenster>)}\n',
      '            <button onClick={() => this.setState({ fehler: null, stelle: null })} className="btn btn-plain">\n              Zurück versuchen</button>\n            <button className="btn btn-quiet" onClick={() => {\n              const t = `CENTRIC Fehlerbericht\\n${new Date().toLocaleString("de-DE")}\\n\\n${meldung}\\n\\n${this.state.stelle || ""}`;\n              try {\n                const p = navigator.clipboard && navigator.clipboard.writeText ? navigator.clipboard.writeText(t) : null;\n                if (p && typeof p.catch === "function") p.catch(() => window.prompt("Text kopieren:", t));\n                else if (!p) window.prompt("Text kopieren:", t);\n              } catch (e) { window.prompt("Text kopieren:", t); }\n            }}>Bericht kopieren</button>\n          </div>\n        </div>\n',
    ],
    [
      'import { Fenster } from "./ansichten/fenster.jsx";\nimport { RueckfrageHost } from "./ui/rueckfrage.jsx";\n',
      'import { Fenster } from "./ansichten/fenster.jsx";\n',
    ],
    [
      '    const wurzel = document.documentElement;\n    const zielThema = dunkel ? "dunkel" : "hell";\n    wurzel.style.colorScheme = dunkel ? "dark" : "light";\n    if (wurzel.getAttribute("data-thema") !== zielThema) wurzel.setAttribute("data-thema", zielThema);\n    wurzel.setAttribute("data-v4-app", "");\n    document.querySelectorAll(\'meta[name="theme-color"]\')\n      .forEach((meta) => meta.setAttribute("content", dunkel ? C_DUNKEL.bg : C_HELL.bg));\n    /* Der Einstieg setzt den Körper inline (v4/thema.js); nach der Anmeldung muss er dem\n       gewählten Erscheinungsbild folgen, sonst bleibt hinter der Anwendung die Farbe des Einstiegs. */\n    if (document.body) document.body.style.background = dunkel ? C_DUNKEL.bg : C_HELL.bg;\n',
      '    const wurzel = document.documentElement;\n    wurzel.style.colorScheme = dunkel ? "dark" : "light";\n    wurzel.setAttribute("data-thema", dunkel ? "dunkel" : "hell");\n    wurzel.setAttribute("data-v4-app", "");\n    document.querySelectorAll(\'meta[name="theme-color"]\')\n      .forEach((meta) => meta.setAttribute("content", dunkel ? C_DUNKEL.bg : C_HELL.bg));\n    /* Der Einstieg setzt den Körper inline (v4/thema.js); nach der Anmeldung muss er dem\n       gewählten Erscheinungsbild folgen, sonst bleibt hinter der Anwendung die Farbe des Einstiegs. */\n    document.body.style.background = dunkel ? C_DUNKEL.bg : C_HELL.bg;\n',
    ],
    [
      '\n  /* sys-theme-sync-webgl: Wird data-thema direkt am Wurzelelement geändert (etwa per Skript),\n     gleicht der Beobachter das mutable JS-Objekt C, istDunkel() und body.style.background sofort an. */\n  useEffect(() => {\n    if (typeof document === "undefined" || typeof MutationObserver === "undefined") return undefined;\n    const wurzel = document.documentElement;\n    const angleichen = () => {\n      const attr = wurzel.getAttribute("data-thema");\n      if (attr !== "dunkel" && attr !== "hell") return;\n      const sollDunkel = attr === "dunkel";\n      const zielBg = sollDunkel ? C_DUNKEL.bg : C_HELL.bg;\n      if (istDunkel() === sollDunkel && C.bg === zielBg) return;\n      themaSetzen(sollDunkel);\n      setThemaZaehler((n) => n + 1);\n    };\n    const observer = new MutationObserver(angleichen);\n    observer.observe(wurzel, { attributes: true, attributeFilter: ["data-thema"] });\n    return () => observer.disconnect();\n  }, []);\n',
      '',
    ],
    [
      '\n      <RueckfrageHost />\n',
      '',
    ],
  ]),
  /* W3-CLEAN-HYG (FB4-15) / W9-FB4-15: reiner Kommentarhinweis im Dateikopf (0 Code-Änderungen, Zeilenzahl unverändert). */
  "src/ansichten/intelligence/KiAntwort.jsx": Object.freeze([
    [
      '   INTELLIGENCE-OBERFLÄCHE — „KiAntwort“ (WP-I17) — UNVERDRAHTETES LEGACY-GERÜST (FB4-15)\n\n   Zeigt eine Gateway-Antwort direkt an: der Zustand wird aus der Antwort\n   abgeleitet (anzeige.js), nicht vom Aufrufer gewählt. Rollensicht, Kennzeichnung,\n   Rückfall-Hinweis und Textmaskierung kommen aus KiEntwurf. 0 Aufrufer im Produktcode;\n   inaktiv (nur WP-I17-/Browser-Tests, v4-inventar.mjs); keine Konsolenausgabe, kein Netz.\n   Aktive Wege: /api/erklaerer, /api/ausfallvorschlag, /api/planaenderungen, /api/fragendaten, /api/gutachten, /api/governance, /api/nachrichtenwerkstatt, /api/hilfe/frage.',
      '   INTELLIGENCE-OBERFLÄCHE — „KiAntwort“ (WP-I17)\n\n   Zeigt eine Gateway-Antwort direkt an: der Zustand wird aus der Antwort\n   abgeleitet (anzeige.js), nicht vom Aufrufer gewählt. Rollensicht, Kennzeichnung,\n   Rückfall-Hinweis und Textmaskierung kommen aus KiEntwurf. Nicht eingehängt.\n   Keine Konsolenausgabe, kein Netz.',
    ],
  ]),
});

/** Nimmt dokumentierte W-CRYSTAL-A-Änderungen exakt einmal zurück. */
export function ohneWCrystalA(datei, text) {
  const stellen = NACHTRAG_W_CRYSTAL_A[datei];
  if (!stellen) return text;
  return stellen.reduce((t, [neu, alt], i) => {
    if (t.split(neu).length !== 2) {
      throw new Error(`W-CRYSTAL-A-Nachtrag in ${datei} (Stelle ${i + 1}) nicht genau einmal`);
    }
    return t.replace(neu, () => alt);
  }, text);
}
