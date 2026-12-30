/* ==========================================================================
   Bewusste Abweichung (W12-FIX-MOBILE-A11Y, Befunde F-04 & F-07 aus Live App #182):
   - src/ansichten/tourleiste.jsx: Escape schließt die sichtbare Tourleiste
     (nicht bei offenem Modal, Seitenleiste, Menü oder defaultPrevented).
     +13 Zeilen, kein Radius, keine Farbe, kein Inline-Stil.
   - src/gestalt/stil.js: Checkbox „Nächstes Mal nicht mehr anzeigen“ bleibt
     kompakt (18 px), das umschließende <label> trägt >= 44 px Klickziel
     (Tablet/Touch). +11 Zeilen, keine Farbliterale.
   - src/ansichten/ladefehler.jsx: bei Netzwerkfehler automatisches Neuladen
     beim online-Event (max. 1× pro offline->online-Übergang, 10-s-Sperre via
     sessionStorage gegen Reload-Schleife, Listener-Cleanup). +29 Zeilen,
     kein Stil, keine Farb-/Formliterale.

   Nimmt exakt diese Stellen wörtlich zurück (jeweils genau einmal, sonst Fehler).
   Verhalten: pruefungen/w12-mobile-a11y.test.js.
   ========================================================================== */
const NACHTRAG = Object.freeze({
  "src/ansichten/tourleiste.jsx": Object.freeze([
    [
      'import { useState, useEffect, useRef } from "react";',
      'import { useState, useEffect } from "react";',
    ],
    [
      '  const t = (tour || {})[rolleId] || (tour || {}).mitarbeiter;\n'
        + '  const sichtbar = !!(tour && punkt && t && !(ohnePersonenbezug(sitz) && !(p.tour || {}).offen) && !dialogOffen);\n'
        + '  const schliessenRef = useRef(akt && akt.tourSchliessen);\n'
        + '  schliessenRef.current = akt && akt.tourSchliessen;\n'
        + '  useEffect(() => {\n'
        + '    if (!sichtbar || typeof window === "undefined") return undefined;\n'
        + '    const beiTaste = (e) => {\n'
        + '      if (e.key !== "Escape" || e.defaultPrevented || e.isComposing || e.keyCode === 229) return;\n'
        + '      if (typeof document !== "undefined" && document.querySelector(\'[aria-modal="true"], .seitenleiste.offen, .menue\')) return;\n'
        + '      if (typeof schliessenRef.current === "function") schliessenRef.current(false);\n'
        + '    };\n'
        + '    window.addEventListener("keydown", beiTaste);\n'
        + '    return () => window.removeEventListener("keydown", beiTaste);\n'
        + '  }, [sichtbar]);\n'
        + '  if (!tour || !punkt || !t) return null;',
      '  const t = (tour || {})[rolleId] || (tour || {}).mitarbeiter;\n'
        + '  if (!tour || !punkt || !t) return null;',
    ],
  ]),
  "src/gestalt/stil.js": Object.freeze([
    [
      '/* W12-F04 (PB-49/79/81): Checkbox „Nächstes Mal nicht mehr anzeigen“ bleibt kompakt (18 px),\n'
        + '   das umschließende <label> trägt das >= 44 px Klickziel (übersteuert tablet-monatsplan.css & crystal.css). */\n'
        + '@media (max-width: 1199px), (pointer: coarse){\n'
        + '  :root[data-v4-app] .sw-root .tourleiste label:has(> input[type="checkbox"]){\n'
        + '    min-height:var(--v4-ziel, 44px) !important; box-sizing:border-box;\n'
        + '  }\n'
        + '  :root[data-v4-app] .sw-root .tourleiste label > input[type="checkbox"]{\n'
        + '    width:18px !important; height:18px !important; min-width:18px !important; min-height:18px !important;\n'
        + '    flex:0 0 18px; margin:0;\n'
        + '  }\n'
        + '}\n',
      '',
    ],
  ]),
  "src/ansichten/ladefehler.jsx": Object.freeze([
    [
      'import { useEffect, useRef } from "react";\n'
        + 'import { C } from "../farben.js";\n'
        + 'import { Card, Btn } from "../ui/bausteine.jsx";\n\n'
        + 'const AUTO_RELOAD_SCHLUESSEL = "centric.ladefehler.autoReload";\n'
        + 'const AUTO_RELOAD_SPERRE_MS = 10_000;\n'
        + 'let letzterAutoReloadMs = 0;\n',
      'import { C } from "../farben.js";\n'
        + 'import { Card, Btn } from "../ui/bausteine.jsx";\n',
    ],
    [
      '    : ladefehler;\n'
        + '  const automatischGeladen = useRef(false);\n'
        + '  const sperreTimerRef = useRef(null);\n'
        + '  const aktivRef = useRef(false);\n'
        + '  const neuLadenRef = useRef(onNeuLaden);\n'
        + '  neuLadenRef.current = onNeuLaden;\n'
        + '  const autoReloadAktiv = istNetzFehler && !!f.neuladen && typeof onNeuLaden === "function";\n'
        + '  useEffect(() => {\n'
        + '    if (!autoReloadAktiv || typeof window === "undefined") return undefined;\n'
        + '    aktivRef.current = true;\n'
        + '    const timerLoeschen = () => {\n'
        + '      if (sperreTimerRef.current !== null) {\n'
        + '        clearTimeout(sperreTimerRef.current);\n'
        + '        sperreTimerRef.current = null;\n'
        + '      }\n'
        + '    };\n'
        + '    const reloadAusfuehren = () => {\n'
        + '      timerLoeschen();\n'
        + '      if (!aktivRef.current || automatischGeladen.current) return;\n'
        + '      const jetzt = Date.now();\n'
        + '      let zuletzt = letzterAutoReloadMs;\n'
        + '      try {\n'
        + '        const gespeichert = Number(window.sessionStorage.getItem(AUTO_RELOAD_SCHLUESSEL) || 0);\n'
        + '        if (gespeichert > zuletzt) zuletzt = gespeichert;\n'
        + '      } catch { /* sessionStorage optional */ }\n'
        + '      if (zuletzt > 0 && jetzt >= zuletzt && jetzt - zuletzt < AUTO_RELOAD_SPERRE_MS) {\n'
        + '        const restMs = AUTO_RELOAD_SPERRE_MS - (jetzt - zuletzt);\n'
        + '        sperreTimerRef.current = setTimeout(() => {\n'
        + '          sperreTimerRef.current = null;\n'
        + '          if (!aktivRef.current || automatischGeladen.current) return;\n'
        + '          if (typeof navigator !== "undefined" && navigator.onLine === false) return;\n'
        + '          reloadAusfuehren();\n'
        + '        }, restMs);\n'
        + '        return;\n'
        + '      }\n'
        + '      letzterAutoReloadMs = jetzt;\n'
        + '      try { window.sessionStorage.setItem(AUTO_RELOAD_SCHLUESSEL, String(jetzt)); } catch { /* sessionStorage optional */ }\n'
        + '      automatischGeladen.current = true;\n'
        + '      if (typeof neuLadenRef.current === "function") neuLadenRef.current();\n'
        + '    };\n'
        + '    const beiOffline = () => {\n'
        + '      timerLoeschen();\n'
        + '      automatischGeladen.current = false;\n'
        + '    };\n'
        + '    const beiOnline = () => {\n'
        + '      if (automatischGeladen.current) return;\n'
        + '      reloadAusfuehren();\n'
        + '    };\n'
        + '    window.addEventListener("online", beiOnline);\n'
        + '    window.addEventListener("offline", beiOffline);\n'
        + '    return () => {\n'
        + '      aktivRef.current = false;\n'
        + '      timerLoeschen();\n'
        + '      window.removeEventListener("online", beiOnline);\n'
        + '      window.removeEventListener("offline", beiOffline);\n'
        + '    };\n'
        + '  }, [autoReloadAktiv]);\n'
        + '  return (',
      '    : ladefehler;\n'
        + '  return (',
    ],
  ]),
});

export function ohneW12MobileA11y(datei, text) {
  const stellen = NACHTRAG[datei];
  if (!stellen) return text;
  return stellen.reduce((t, [neu, alt]) => {
    if (t.split(neu).length !== 2) {
      throw new Error(`W12-MOBILE-A11Y-Nachtrag in ${datei} nicht genau einmal: ${neu.slice(0, 60)}`);
    }
    return t.replace(neu, () => alt);
  }, text);
}
