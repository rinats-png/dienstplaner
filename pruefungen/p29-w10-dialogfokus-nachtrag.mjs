/* ==========================================================================
   Bewusste Abweichung von gepinnten UI-Dateien (P29-W10, ID 81):
   - src/rechtstexte.jsx: RechtFenster nutzt useDialogFokus(rahmen, true, onClose, true)
     (inert-Hintergrund, Escape in Capture-Phase mit stopPropagation, Tab-Falle inkl.
     Außenfokus/leer, kein Fokus-Klau durch onClose-Referenz, sichere Fokusrückgabe).
   - src/ansichten/teilkonflikt.jsx: Teilkonfliktfenster nutzt hintergrundInertSetzen,
     spaeterRef, Escape in Capture-Phase mit stopPropagation und erweiterter Fokusfalle
     (Radiogruppen-Tabstopp bleibt erhalten; leer/außen/select/textarea/tabindex ergänzt).
   Kein Radius, keine Farbe, kein Inline-Stil, kein Schatten, kein Übergang.
   Die Rückrechnung nimmt genau diese Stellen wörtlich zurück (jede genau einmal).
   Verhalten: pruefungen/p29-w10-kontakt-a11y.test.js.
   ========================================================================== */
export const NACHTRAG_P29_W10_DIALOGFOKUS = Object.freeze({
  "src/rechtstexte.jsx": Object.freeze([
    [
      'import { RECHTSTEXTE_ANGEZEIGT } from "./rechtstexte-anzeige.js";\n'
      + 'import { useDialogFokus } from "./ui/dialogfokus.js";\n',
      'import { RECHTSTEXTE_ANGEZEIGT } from "./rechtstexte-anzeige.js";\n',
    ],
    [
      "export function RechtFenster({ start, onClose }) {\n"
      + "  const rahmen = useRef(null);\n"
      + "  useDialogFokus(rahmen, true, onClose, true);\n",
      "export function RechtFenster({ start, onClose }) {\n"
      + "  const rahmen = useRef(null);\n\n"
      + "  useEffect(() => {\n"
      + "    const f = (e) => {\n"
      + '      if (e.key === "Escape") { onClose(); return; }\n'
      + '      if (e.key === "Tab" && rahmen.current) {\n'
      + "        const fokus = [...rahmen.current.querySelectorAll('button:not([disabled]), a[href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex=\"-1\"])')];\n"
      + "        if (!fokus.length) return;\n"
      + "        const erstes = fokus[0];\n"
      + "        const letztes = fokus[fokus.length - 1];\n"
      + "        if (e.shiftKey && (document.activeElement === erstes || document.activeElement === rahmen.current)) {\n"
      + "          e.preventDefault();\n"
      + "          letztes.focus();\n"
      + "        } else if (!e.shiftKey && document.activeElement === letztes) {\n"
      + "          e.preventDefault();\n"
      + "          erstes.focus();\n"
      + "        }\n"
      + "      }\n"
      + "    };\n"
      + '    window.addEventListener("keydown", f);\n'
      + "    const vorher = document.activeElement;\n"
      + "    if (rahmen.current) rahmen.current.focus();\n"
      + '    return () => { window.removeEventListener("keydown", f); if (vorher) vorher.focus?.(); };\n'
      + "  }, [onClose]);\n",
    ],
  ]),
  "src/ansichten/teilkonflikt.jsx": Object.freeze([
    [
      'import { lade } from "../lib/download.js";\n'
      + 'import { hintergrundInertSetzen } from "../ui/dialogfokus.js";\n',
      'import { lade } from "../lib/download.js";\n',
    ],
    [
      "export function Teilkonfliktfenster({ zustand, m, onEntscheiden, onSpaeter, onSichern, onNeuLaden }) {\n"
      + "  const rahmen = useRef(null);\n"
      + "  const spaeterRef = useRef(onSpaeter);\n"
      + "  spaeterRef.current = onSpaeter;\n"
      + "  const [wahl, setWahl] = useState({});\n"
      + '  const neuLaden = !!zustand && zustand.phase === "neuLaden";\n'
      + "  /* Fokus nur beim Öffnen ins Fenster — ein Neuzeichnen der Anwendung darf ihn nicht aus der Radiogruppe nehmen. */\n"
      + "  const [gesichert, setGesichert] = useState(false);\n"
      + "  useEffect(() => {\n"
      + "    /* Fokus beim Öffnen ins Fenster, Hintergrund inert, Escape in Capture-Phase, beim Schließen inert vor Fokusrückgabe freigeben. */\n"
      + '    if (typeof document === "undefined") return undefined;\n'
      + "    const vorher = document.activeElement;\n"
      + "    const knoten = rahmen.current;\n"
      + "    const hintergrundFrei = hintergrundInertSetzen(knoten);\n"
      + '    if (knoten && typeof knoten.focus === "function") knoten.focus();\n'
      + "    const f = (e) => {\n"
      + '      if (e.key === "Escape") { e.stopPropagation(); if (spaeterRef.current) spaeterRef.current(); }\n'
      + "    };\n"
      + '    document.addEventListener("keydown", f, true);\n'
      + "    return () => {\n"
      + '      document.removeEventListener("keydown", f, true);\n'
      + "      hintergrundFrei();\n"
      + '      if (vorher && vorher.isConnected && document.contains(vorher) && typeof vorher.focus === "function") vorher.focus();\n'
      + "    };\n"
      + "  }, []);\n"
      + "  /* Fokusfalle (aria-modal): Tab bleibt im Fenster. */\n"
      + "  const falle = (e) => {\n"
      + '    if (e.key !== "Tab" || !rahmen.current) return;\n'
      + "    const z = [...rahmen.current.querySelectorAll('button:not([disabled]), input:not([disabled]):not([type=\"hidden\"]), select:not([disabled]), textarea:not([disabled]), [href], [tabindex]:not([tabindex=\"-1\"])')];\n"
      + '    if (!z.length) { e.preventDefault(); if (typeof rahmen.current.focus === "function") rahmen.current.focus(); return; }\n'
      + "    const erst = z[0], letzt = z[z.length - 1], akt = document.activeElement;\n"
      + "    if (!rahmen.current.contains(akt)) { e.preventDefault(); (e.shiftKey ? letzt : erst).focus(); return; }\n"
      + "    /* Radios einer Gruppe sind ein Tabstopp. */\n"
      + '    const gleich = (a, b) => a === b || (!!a && !!b && a.type === "radio" && b.type === "radio" && a.name === b.name);\n'
      + "    if (e.shiftKey && (gleich(akt, erst) || akt === rahmen.current)) { e.preventDefault(); letzt.focus(); }\n"
      + "    else if (!e.shiftKey && gleich(akt, letzt)) { e.preventDefault(); erst.focus(); }\n"
      + "  };\n",
      "export function Teilkonfliktfenster({ zustand, m, onEntscheiden, onSpaeter, onSichern, onNeuLaden }) {\n"
      + "  const rahmen = useRef(null);\n"
      + "  const [wahl, setWahl] = useState({});\n"
      + '  const neuLaden = !!zustand && zustand.phase === "neuLaden";\n'
      + "  useEffect(() => {\n"
      + '    const f = (e) => { if (e.key === "Escape") onSpaeter(); };\n'
      + '    window.addEventListener("keydown", f);\n'
      + '    return () => window.removeEventListener("keydown", f);\n'
      + "  }, [onSpaeter]);\n"
      + "  /* Fokus nur beim Öffnen ins Fenster — ein Neuzeichnen der Anwendung darf ihn nicht aus der Radiogruppe nehmen. */\n"
      + "  const [gesichert, setGesichert] = useState(false);\n"
      + "  useEffect(() => {\n"
      + "    /* Fokus beim Öffnen ins Fenster, beim Schließen zurück zum Auslöser (wenn es ihn noch gibt). */\n"
      + '    const vorher = typeof document !== "undefined" ? document.activeElement : null;\n'
      + "    if (rahmen.current) rahmen.current.focus();\n"
      + '    return () => { if (vorher && vorher.isConnected && typeof vorher.focus === "function") vorher.focus(); };\n'
      + "  }, []);\n"
      + "  /* Fokusfalle (aria-modal): Tab bleibt im Fenster. */\n"
      + "  const falle = (e) => {\n"
      + '    if (e.key !== "Tab" || !rahmen.current) return;\n'
      + '    const z = [...rahmen.current.querySelectorAll("button:not([disabled]), input:not([disabled]), [href]")];\n'
      + "    if (!z.length) return;\n"
      + "    const erst = z[0], letzt = z[z.length - 1], akt = document.activeElement;\n"
      + "    /* Radios einer Gruppe sind ein Tabstopp. */\n"
      + '    const gleich = (a, b) => a === b || (!!a && !!b && a.type === "radio" && b.type === "radio" && a.name === b.name);\n'
      + "    if (e.shiftKey && (gleich(akt, erst) || akt === rahmen.current)) { e.preventDefault(); letzt.focus(); }\n"
      + "    else if (!e.shiftKey && gleich(akt, letzt)) { e.preventDefault(); erst.focus(); }\n"
      + "  };\n",
    ],
  ]),
});

export function ohneP29W10Dialogfokus(datei, text) {
  return (NACHTRAG_P29_W10_DIALOGFOKUS[datei] || []).reduce((t, [neu, alt]) => {
    if (t.split(neu).length !== 2) throw new Error(`P29-W10-Dialogfokus-Nachtrag in ${datei} nicht genau einmal: ${neu.slice(0, 60)}`);
    return t.replace(neu, () => alt);
  }, text);
}
