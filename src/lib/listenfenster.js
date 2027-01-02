import { useState, useMemo, createElement as h } from "react";
import { Btn } from "../ui/bausteine.jsx";

/** Standard-Fenstergröße für große Listen/Raster (ab 80 Einträgen wird schrittweise nachgeladen). */
export const LISTEN_SCHWELLE = 80;

/**
 * Leichtgewichtiges Zeilen-/Karten-Windowing ohne Scroll-Falle:
 * - Unterhalb von `schwelle` werden alle Einträge unverändert gerendert (keine UI-Änderung für kleine Betriebe).
 * - Darüber zeigt die Oberfläche zunächst `schwelle` Einträge und bietet tastatur-/screenreader-freundliche
 *   Knöpfe „Weitere … anzeigen“ und „Alle … anzeigen“ (inkl. `aria-live="polite"` Statuszeile).
 * - Ändert sich `resetKey` (Filter, Suche, Standort, Monat/Jahr) oder `schwelle`, wird das Fenster synchron
 *   beim Rendern zurückgesetzt (ohne `useEffect`/`useCallback`, kompatibel mit minimalen Test-Dispatchern).
 */
export function useListenFenster(gesamt, schwelle = LISTEN_SCHWELLE, resetKey = "") {
  const [zustand, setZustand] = useState(() => ({ schwelle, resetKey, limit: schwelle }));
  let limit = zustand.limit;
  if (!Object.is(zustand.schwelle, schwelle) || !Object.is(zustand.resetKey, resetKey)) {
    limit = schwelle;
    setZustand({ schwelle, resetKey, limit: schwelle });
  }
  const zeigen = Math.min(gesamt, limit);
  const rest = Math.max(0, gesamt - zeigen);
  const { mehrZeigen, alleZeigen, zurueck } = useMemo(() => ({
    mehrZeigen: () => setZustand((z) => ({
      schwelle,
      resetKey,
      limit: (Object.is(z.schwelle, schwelle) && Object.is(z.resetKey, resetKey) ? z.limit : schwelle) + schwelle,
    })),
    alleZeigen: () => setZustand({ schwelle, resetKey, limit: gesamt }),
    zurueck: () => setZustand({ schwelle, resetKey, limit: schwelle }),
  }), [gesamt, schwelle, resetKey]);
  return { limit, zeigen, rest, hatMehr: rest > 0, mehrZeigen, alleZeigen, zurueck };
}

/** Zugängliche Bedienleiste unter einer gefensterten Liste/Tabelle (nur sichtbar, wenn mehr Einträge vorhanden sind). */
export function ListenFensterLeiste({ fenster, gesamt, schwelle = LISTEN_SCHWELLE, einheit = "Einträge" }) {
  if (!fenster || (gesamt <= schwelle && !fenster.hatMehr)) return null;
  const schritt = Math.min(schwelle, fenster.rest);
  return h("div", {
    className: "listenfenster-leiste noprint",
    role: "status",
    "aria-live": "polite",
    style: { display: "flex", gap: 10, alignItems: "center", flexWrap: "wrap", padding: "12px 18px" },
  },
  h("span", { className: "listenfenster-text" }, `${fenster.zeigen} von ${gesamt} ${einheit} angezeigt`),
  fenster.hatMehr && h(Btn, { size: "sm", onClick: fenster.mehrZeigen }, `Weitere ${schritt} anzeigen`),
  fenster.hatMehr && fenster.rest > schritt && h(Btn, { size: "sm", kind: "quiet", onClick: fenster.alleZeigen }, `Alle ${gesamt} anzeigen`),
  !fenster.hatMehr && gesamt > schwelle && h(Btn, { size: "sm", kind: "quiet", onClick: fenster.zurueck }, `Auf ${schwelle} kürzen`));
}
