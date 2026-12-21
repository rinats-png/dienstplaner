/* Blatt „Nicht übernommen“ (nach ENTSCHEIDENDE_NEU): Die Liste gibt es nur dort — es schließt allein über seine
   Schaltfläche, nicht per Escape oder Klick daneben. Andere Blätter schließen wie bisher.
   Ohne DOM: Die Haken von React sind ersetzt, die Komponenten werden direkt aufgerufen, Dokument und Blatt nachgestellt. */
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";

const haken = vi.hoisted(() => ({ effekte: [], refs: [] }));
vi.mock("react", async (original) => ({
  ...(await original()),
  useRef: (wert) => { const r = { current: wert }; haken.refs.push(r); return r; },
  useState: (wert) => [wert, () => {}],
  useEffect: (f) => { haken.effekte.push(f); },
  useContext: () => null,
}));

const { Sheet } = await import("../src/ui/leisten.jsx");
const { Konfliktfenster } = await import("../src/ansichten/speicherlage.jsx");

const ziel = () => {
  const hoerer = new Set();
  return { addEventListener: (art, f) => { if (art === "keydown") hoerer.add(f); }, removeEventListener: (art, f) => hoerer.delete(f),
    dispatchEvent: () => true, sende: (e) => [...hoerer].forEach((f) => f(e)) };
};
let dokument, fenster, raeumen;
const element = () => ({ offsetParent: {}, focus() { dokument.activeElement = this; } });
const taste = (key, extra = {}) => ({ key, stopPropagation: vi.fn(), preventDefault: vi.fn(), ...extra });

beforeEach(() => {
  dokument = { ...ziel(), activeElement: null, contains: () => true, querySelectorAll: () => [] };
  fenster = ziel();
  vi.stubGlobal("document", dokument);
  vi.stubGlobal("window", fenster);
  haken.effekte.length = 0; haken.refs.length = 0; raeumen = [];
});
afterEach(() => { raeumen.forEach((f) => f && f()); vi.unstubAllGlobals(); });

/** Blatt darstellen und einhängen: zwei Schaltflächen („Fertig“, „Als Datei sichern“). */
function einhaengen(props) {
  const onClose = vi.fn();
  const baum = Sheet({ open: true, onClose, titel: "T", children: null, ...props });
  const hintergrund = baum.props.children[0];
  const knoepfe = [element(), element()];
  const knoten = { ...element(), ...ziel(), querySelectorAll: () => knoepfe, contains: (x) => x === knoten || knoepfe.includes(x) };
  hintergrund.props.children.ref.current = knoten;
  raeumen = haken.effekte.map((f) => f());
  return { onClose, hintergrund, knoten, knoepfe, fertig: hintergrund.props.children.props.children[0].props.children[1] };
}

describe("Blatt nur über die Schaltfläche (nurKnopf)", () => {
  it("Escape im Blatt und daneben schließt nicht, der Klick daneben auch nicht; „Fertig“ schließt", () => {
    const b = einhaengen({ nurKnopf: true });
    const innen = taste("Escape");
    b.knoten.sende(innen);
    expect(innen.stopPropagation).toHaveBeenCalled();
    dokument.activeElement = null;
    dokument.sende(taste("Escape"));
    expect(b.hintergrund.props.onClick).toBeUndefined();
    expect(b.onClose).not.toHaveBeenCalled();
    b.fertig.props.onClick();
    expect(b.onClose).toHaveBeenCalledTimes(1);
  });

  it("Fokus: beim Öffnen auf dem Blatt, Tab bleibt darin, Klick daneben nimmt ihn nicht weg", () => {
    const b = einhaengen({ nurKnopf: true });
    expect(dokument.activeElement).toBe(b.knoten);
    b.knoten.sende(taste("Tab", { shiftKey: true }));
    expect(dokument.activeElement).toBe(b.knoepfe[1]);
    b.knoten.sende(taste("Tab"));
    expect(dokument.activeElement).toBe(b.knoepfe[0]);
    const huelle = {};
    const daneben = { target: huelle, currentTarget: huelle, preventDefault: vi.fn() };
    b.hintergrund.props.onMouseDown(daneben);
    expect(daneben.preventDefault).toHaveBeenCalled();
    const darin = { target: {}, currentTarget: huelle, preventDefault: vi.fn() };
    b.hintergrund.props.onMouseDown(darin);
    expect(darin.preventDefault).not.toHaveBeenCalled();
  });

  it("andere Blätter unverändert: Escape und Klick daneben schließen, Fokus auf dem ersten Knopf", () => {
    const b = einhaengen({});
    expect(dokument.activeElement).toBe(b.knoepfe[0]);
    expect(b.hintergrund.props.onMouseDown).toBeUndefined();
    b.knoten.sende(taste("Escape"));
    b.hintergrund.props.onClick();
    expect(b.onClose).toHaveBeenCalledTimes(2);
  });

  it("Konfliktfenster: Die Liste nutzt das Blatt nur über die Schaltfläche; Escape bleibt nur beim Dialog davor", () => {
    for (const [lage, mal] of [[{ nachUebernahme: { liste: [], meiner: {} } }, 0], [{ ohneUebernehmen: true }, 1]]) {
      haken.effekte.length = 0;
      const onSchliessen = vi.fn();
      const baum = Konfliktfenster({ lage, onSchliessen, onUebernehmen() {}, melde() {} });
      const ab = haken.effekte.map((f) => f());
      dokument.sende(taste("Escape"));
      expect(onSchliessen).toHaveBeenCalledTimes(mal);
      if (!mal) {
        const gerendert = baum.type(baum.props);
        const blatt = gerendert && gerendert.props && gerendert.props.nurKnopf === undefined ? gerendert.props.children : gerendert;
        expect(blatt.props.nurKnopf).toBe(true);
      }
      ab.forEach((f) => f && f());
    }
  });
});
