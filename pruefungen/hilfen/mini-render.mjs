/* Kleiner Zustandsrenderer für Prüfungen ohne DOM (Nr. 47): Funktionskomponenten laufen mit eigenen Hook-Plätzen
   (Reihenfolge der Aufrufe wie bei React), Bedienung geschieht durch Aufruf der onClick/onChange/onSubmit-Eigenschaften
   der gefundenen Elemente. `vi.mock("react", …)` der Prüfdatei setzt `haken` ein. Kein Ersatz für einen Browserlauf:
   geprüft wird die Zustandsfolge (Sperre vor „Weiter“, Zustand nach „Weiter“), nicht die Darstellung. */
export const platz = { werte: [], i: 0 };
export const haken = {
  useState(init) {
    const k = platz.i++;
    if (!(k in platz.werte)) platz.werte[k] = typeof init === "function" ? init() : init;
    const setze = (v) => { platz.werte[k] = typeof v === "function" ? v(platz.werte[k]) : v; };
    return [platz.werte[k], setze];
  },
  useEffect() {},
  useRef(init) { const k = platz.i++; if (!(k in platz.werte)) platz.werte[k] = { current: init }; return platz.werte[k]; },
  useMemo(f) { return f(); },
  useCallback(f) { return f; },
  useContext(c) { return c && c._currentValue; },
  useSyncExternalStore(_abo, lies) { return lies(); },
};
export const zuruecksetzen = () => { platz.werte = []; platz.i = 0; };

/** Wurzel rendern: alle Funktionskomponenten werden aufgerufen; übrig bleibt ein Baum aus Hostelementen. */
export function rendern(element) {
  platz.i = 0;
  const gehe = (n) => {
    if (n === null || n === undefined || typeof n === "boolean") return null;
    if (typeof n === "string" || typeof n === "number") return String(n);
    if (Array.isArray(n)) return n.map(gehe).filter((x) => x !== null);
    if (typeof n.type === "function") return gehe(n.type(n.props));
    if (typeof n.type === "string") {
      const { children, ...rest } = n.props || {};
      return { tag: n.type, props: rest, kids: [].concat(gehe(children) ?? []).flat(Infinity) };
    }
    return gehe(n.props && n.props.children);   // Fragment, Context-Provider
  };
  return gehe(element);
}
export const text = (n) => (typeof n === "string" ? n : Array.isArray(n) ? n.map(text).join("") : n && n.kids ? n.kids.map(text).join("") : "");
export function alle(n, test, aus = []) {
  if (Array.isArray(n)) { n.forEach((k) => alle(k, test, aus)); return aus; }   // Wurzel mit Fragment (18.12.: Einladungen + Stapelkarte)
  if (n && typeof n === "object") { if (n.tag && test(n)) aus.push(n); (n.kids || []).forEach((k) => alle(k, test, aus)); }
  return aus;
}
export const knopf = (baum, t) => alle(baum, (n) => n.tag === "button" && text(n).includes(t))[0];
export const mitAttribut = (baum, a) => alle(baum, (n) => a in n.props)[0];
export const haken_ = (baum) => alle(baum, (n) => n.tag === "input" && n.props.type === "checkbox")[0];
/** Alles, was im Zustand liegt, als Text (für „kommt nicht mehr vor“). */
export const zustandsText = () => JSON.stringify(platz.werte);
