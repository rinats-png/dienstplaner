/* Ruhezeit-Warnung beim geteilten Dienst (lib/ruhewarnung.js): Anzeige über den Blättern, ohne Sperre und ohne
   Pflichtbestätigung — die Arbeit geht weiter, „Ausblenden“ ist freiwillig. */
import { C } from "../farben.js";
import { Btn } from "../ui/bausteine.jsx";
import { Icon } from "../gestalt/icons.jsx";

export function RuheWarnung({ warnungen, onClose }) {
  return (
    <div role="status" aria-live="polite">
      {warnungen.length > 0 && (
        <div style={{ position: "fixed", top: "calc(var(--kopf-hoehe, 64px) + var(--unter-hoehe, 48px) + 8px)", left: "50%", transform: "translateX(-50%)", zIndex: 95,
          width: "min(640px, 92vw)", maxHeight: "30vh", overflowY: "auto", background: C.flaeche, color: C.warn,
          border: `1px solid ${C.warn}`, borderRadius: "var(--v4-r-mittel)", boxShadow: "var(--schatten-toast)",
          padding: "12px 16px", display: "flex", gap: 12, alignItems: "flex-start" }}>
          <Icon n="warnung" size={16} />
          <div style={{ flex: 1, fontSize: 13.5, lineHeight: 1.5 }}>
            <strong>Warnung Ruhezeit — nur ein Hinweis, nichts ist gesperrt.</strong>
            {warnungen.map((w) => <div key={w.schluessel}>{String(w.text || "").replace(/(\d{1,2}\.\d{1,2}\.)\.(?=\s|$)/g, "$1")}</div>)}
          </div>
          <Btn size="sm" kind="quiet" onClick={onClose}>Ausblenden</Btn>
        </div>)}
    </div>);
}
