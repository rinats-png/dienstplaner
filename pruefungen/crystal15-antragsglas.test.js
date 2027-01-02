/* Crystal 1.5, Paket „Anträge“: die mitwandernde Aussparung mit Pfeil (Antragsglas) und die Sicherheit der Antragsverwaltung.
   Geprüft ohne Browser:
     1. Positionslogik als reine Funktionen (kerbenLage, kerbenModus, sichtbarMachen): folgt der Auswahl, bleibt bei Scroll und
        Zoom in der sichtbaren Liste, Rückfall ohne Aussparung (schmal, untereinander, nicht messbar, reduzierte Bewegung,
        Kontrastmodus, forced-colors, Druck).
     2. Steuerung (kerbeAnbinden) mit nachgebildetem DOM: setzt nur Attribute und --c15-y, hört nur auf scroll, resize und
        Medienänderungen, nie auf Zeiger, Maus, Fokus oder Tasten.
     3. SICHERHEIT: Zeigerbewegung oder Hover entscheidet nie einen Antrag. Der Baum der Ansicht trägt an den Zeilen keinen
        Zeiger-/Maus-/Fokus-Handler; die Quelle des Bausteins ruft keine Aktion auf. (Mutationsprobe siehe Bericht: ein
        onPointerEnter mit entscheideAntrag an der Zeile macht diese Datei rot.)
     4. Stil: kein Farbwert, kein Zeigerziel am Pfeil, Rückfälle für forced-colors, Druck, reduzierte Bewegung und Kontrast.
   Das Verhalten im echten Browser (Hover, Tab, Pfeiltasten, Zoom) prüft e2e/crystal-antraege.spec.mjs. */
import { describe, it, expect, vi } from "vitest";
import { readFileSync } from "node:fs";

/* Die Ansicht wird ohne DOM als Elementbaum gelesen (wie pruefungen/stoerung-entscheidungen.test.js). */
vi.mock("react", async (echt) => ({ ...(await echt()), useState: (x) => [x, () => {}], useMemo: (f) => f(),
  useRef: (x) => ({ current: x }), useEffect: () => {}, useLayoutEffect: () => {} }));

import { Antragsglas, ANTRAGSGLAS_STIL, KERBE, kerbenLage, kerbenModus, sichtbarMachen, kerbeAnbinden }
  from "../src/crystal15/Antragsglas.jsx";
import { AntraegeGeteilt } from "../src/ansichten/antraegegeteilt.jsx";

const lies = (p) => readFileSync(new URL(`../${p}`, import.meta.url), "utf8").replace(/\r\n/g, "\n");
const R = KERBE.radius, RAND = KERBE.rand;

/* ------------------------------------------------------------------------------------------------------------------ */
describe("kerbenLage: Position der Aussparung (reine Funktion)", () => {
  const sicht = { oben: 100, unten: 600 };
  const lage = (zeile, extra = {}) => kerbenLage({ zeile, sicht, breite: 640, nebeneinander: true, ...extra });

  it("sitzt auf der Mitte der ausgewählten Zeile", () => {
    const l = lage({ oben: 200, unten: 280 });
    expect(l).toMatchObject({ flaeche: true, sichtbar: true, y: 240, grund: null });
  });

  it("folgt der Auswahl: eine andere Zeile verschiebt die Aussparung um genau den Zeilenabstand", () => {
    const a = lage({ oben: 200, unten: 280 }), b = lage({ oben: 300, unten: 380 }), c = lage({ oben: 150, unten: 230 });
    expect(b.y - a.y).toBe(100);
    expect(c.y - a.y).toBe(-50);
  });

  it("folgt dem Scrollen: dieselbe Zeile, 40 px weiter gescrollt, 40 px höher", () => {
    expect(lage({ oben: 200, unten: 280 }).y - lage({ oben: 160, unten: 240 }).y).toBe(40);
  });

  it("ragt die Zeile oben oder unten halb aus der Liste, bleibt die Aussparung innerhalb der Liste und der Zeile", () => {
    const oben = lage({ oben: 60, unten: 140 });               // Mitte 100 = Oberkante der Liste
    expect(oben.sichtbar).toBe(true);
    expect(oben.y).toBeGreaterThanOrEqual(sicht.oben + R + RAND);
    expect(oben.y).toBeLessThanOrEqual(140);
    const unten = lage({ oben: 560, unten: 640 });
    expect(unten.sichtbar).toBe(true);
    expect(unten.y).toBeLessThanOrEqual(sicht.unten - R - RAND);
    expect(unten.y).toBeGreaterThanOrEqual(560);
  });

  it("liegt die Zeile ganz außerhalb der sichtbaren Liste, entfällt nur die Aussparung (die Fläche bleibt)", () => {
    for (const z of [{ oben: -300, unten: -220 }, { oben: 900, unten: 980 }]) {
      expect(lage(z)).toMatchObject({ flaeche: true, sichtbar: false, y: null, grund: "ausserhalb" });
    }
  });

  it("Eigenschaft: über alle Scrollstände liegt eine sichtbare Aussparung vollständig in der Liste und in der Zeile", () => {
    for (let scroll = -200; scroll <= 900; scroll += 7) {
      const z = { oben: 300 - scroll, unten: 380 - scroll };
      const l = lage(z);
      if (!l.sichtbar) continue;
      expect(l.y - R).toBeGreaterThanOrEqual(sicht.oben);
      expect(l.y + R).toBeLessThanOrEqual(sicht.unten);
      expect(l.y).toBeGreaterThanOrEqual(z.oben);
      expect(l.y).toBeLessThanOrEqual(z.unten);
    }
  });

  it("Rückfall ohne Aussparung und ohne Glasfläche: schmale Liste, untereinander stehende Spalten", () => {
    expect(lage({ oben: 200, unten: 280 }, { breite: KERBE.mindestBreite - 1 })).toMatchObject({ flaeche: false, sichtbar: false, grund: "schmal" });
    expect(lage({ oben: 200, unten: 280 }, { breite: KERBE.mindestBreite }).sichtbar).toBe(true);
    expect(lage({ oben: 200, unten: 280 }, { nebeneinander: false })).toMatchObject({ flaeche: false, sichtbar: false, grund: "untereinander" });
  });

  it("200 % Zoom: dieselbe Seite hat halb so viele CSS-Pixel; unter der Schwelle gibt es keine halbe Aussparung", () => {
    expect(lage({ oben: 200, unten: 280 }, { breite: 700 }).sichtbar).toBe(true);
    expect(lage({ oben: 200, unten: 280 }, { breite: 350 })).toMatchObject({ flaeche: false, sichtbar: false });
  });

  it("Rückfall, wenn nicht messbar: fehlende oder unsinnige Maße", () => {
    const kaputt = [
      { zeile: undefined }, { zeile: { oben: NaN, unten: 5 } }, { zeile: { oben: 10, unten: 10 } }, { zeile: { oben: 20, unten: 10 } },
      { sicht: undefined }, { sicht: { oben: 0, unten: 0 } }, { sicht: { oben: Infinity, unten: 3 } }, { breite: 0 }, { breite: NaN },
    ];
    for (const k of kaputt) {
      const l = kerbenLage({ zeile: { oben: 200, unten: 280 }, sicht, breite: 640, nebeneinander: true, ...k });
      expect(l, JSON.stringify(k)).toMatchObject({ flaeche: false, sichtbar: false, y: null, grund: "nicht-messbar" });
    }
    expect(kerbenLage()).toMatchObject({ flaeche: false, sichtbar: false, grund: "nicht-messbar" });
  });

  it("zu niedrige Liste für die Aussparung: keine Aussparung, aber die Fläche bleibt", () => {
    const l = kerbenLage({ zeile: { oben: 10, unten: 60 }, sicht: { oben: 0, unten: 2 * R }, breite: 640, nebeneinander: true });
    expect(l).toMatchObject({ flaeche: true, sichtbar: false, grund: "zu-niedrig" });
  });
});

/* ------------------------------------------------------------------------------------------------------------------ */
describe("kerbenModus: Rückfälle der Darstellungseinstellungen", () => {
  it("ohne Einschränkung ist die Aussparung erlaubt", () => {
    expect(kerbenModus({})).toEqual({ aktiv: true, grund: null });
    expect(kerbenModus()).toEqual({ aktiv: true, grund: null });
  });
  it.each([
    ["bewegungReduziert", "bewegung"], ["wenigerBewegung", "bewegung"], ["kontrastMehr", "kontrast"], ["kontrastmodus", "kontrast"],
    ["farbenErzwungen", "farben-erzwungen"], ["transparenzReduziert", "transparenz"], ["druck", "druck"],
  ])("%s schaltet die Aussparung ab (%s)", (schluessel, grund) => {
    expect(kerbenModus({ [schluessel]: true })).toEqual({ aktiv: false, grund });
  });
  it("mehrere Einschränkungen: weiterhin ohne Aussparung", () => {
    expect(kerbenModus({ kontrastMehr: true, bewegungReduziert: true, farbenErzwungen: true }).aktiv).toBe(false);
  });
});

/* ------------------------------------------------------------------------------------------------------------------ */
describe("sichtbarMachen: Auswahl per Tastatur in die Liste holen", () => {
  const sicht = { oben: 100, unten: 400 };
  it("vollständig sichtbar: nichts tun", () => {
    expect(sichtbarMachen({ zeile: { oben: 150, unten: 220 }, sicht, scrollTop: 50 })).toBeNull();
  });
  it("unten abgeschnitten: nach unten scrollen", () => {
    expect(sichtbarMachen({ zeile: { oben: 350, unten: 450 }, sicht, scrollTop: 50 })).toBe(50 + 50 + 8);
  });
  it("oben abgeschnitten: nach oben scrollen, nie unter 0", () => {
    expect(sichtbarMachen({ zeile: { oben: 60, unten: 140 }, sicht, scrollTop: 200 })).toBe(200 - 40 - 8);
    expect(sichtbarMachen({ zeile: { oben: 60, unten: 140 }, sicht, scrollTop: 10 })).toBe(0);
  });
  it("nicht messbar: nichts tun", () => {
    expect(sichtbarMachen({ zeile: { oben: NaN, unten: 3 }, sicht, scrollTop: 0 })).toBeNull();
    expect(sichtbarMachen({})).toBeNull();
  });
});

/* ------------------------------------------------------------------------------------------------------------------ */
/** Kleines nachgebildetes DOM für die Steuerung: nur, was sie anfasst. */
function fakeElement(rect, extra = {}) {
  const attrs = new Map(), props = new Map(), regs = [];
  const e = {
    rect, attrs, props, regs, scrollTop: 0, nextElementSibling: null, ancestor: null,
    getBoundingClientRect() { const r = e.rect; return { top: r.top, bottom: r.bottom, left: r.left ?? 0, right: r.right ?? 0,
      width: (r.right ?? 0) - (r.left ?? 0), height: r.bottom - r.top }; },
    setAttribute: (k, v) => attrs.set(k, String(v)), removeAttribute: (k) => attrs.delete(k),
    hasAttribute: (k) => attrs.has(k), getAttribute: (k) => (attrs.has(k) ? attrs.get(k) : null),
    style: { setProperty: (k, v) => props.set(k, v), removeProperty: (k) => props.delete(k), getPropertyValue: (k) => props.get(k) ?? "" },
    addEventListener: (t, f) => regs.push(t), removeEventListener: (t) => { const i = regs.indexOf(t); if (i >= 0) regs.splice(i, 1); },
    closest: (sel) => (e.ancestor && e.ancestor.sel === sel ? e.ancestor : null),
    ...extra,
  };
  return e;
}

function aufbau({ kontrast = {}, klassen = [], ohneRO = false, breite = 700, nebeneinander = true } = {}) {
  const wurzel = fakeElement({ top: 50, bottom: 650, left: 0, right: breite });
  const naechste = fakeElement({ top: 50, bottom: 650, left: nebeneinander ? breite + 18 : 0, right: nebeneinander ? breite + 400 : breite });
  wurzel.nextElementSibling = naechste;
  const liste = fakeElement({ top: 130, bottom: 630, left: 0, right: breite });
  const zeilen = [0, 1, 2, 3, 4].map((i) => fakeElement({ top: 130 + i * 90, bottom: 130 + i * 90 + 80, left: 0, right: breite }));
  let aktuell = 1;
  liste.querySelector = (sel) => (sel.includes("data-c15-aktuell") ? zeilen[aktuell] : null);
  liste.querySelectorAll = () => zeilen;
  const mq = { ...kontrast };
  const rafs = [], timer = [], beobachtet = [], mo = [];
  const fenster = {
    regs: [], matchMedia: (q) => ({ matches: !!mq[q], addEventListener: (t) => fenster.regs.push("mq:" + t), removeEventListener() {} }),
    addEventListener: (t) => fenster.regs.push(t), removeEventListener() {},
    requestAnimationFrame: (f) => { rafs.push(f); return rafs.length; }, cancelAnimationFrame() {},
    setTimeout: (f) => { timer.push(f); return timer.length; }, clearTimeout() {},
    ResizeObserver: ohneRO ? undefined : class { constructor(f) { this.f = f; } observe(e) { beobachtet.push(e); } disconnect() {} },
    MutationObserver: class { constructor(f) { this.f = f; mo.push(this); } observe() {} disconnect() {} },
  };
  const wurzelKlassen = new Set(klassen);
  const dokument = { documentElement: { classList: { contains: (k) => wurzelKlassen.has(k) } } };
  return { wurzel, liste, zeilen, fenster, dokument, mq, rafs, timer, beobachtet, mo, klassen: wurzelKlassen,
    waehle: (i) => { aktuell = i; }, anbinden: () => kerbeAnbinden({ wurzel, liste, umwelt: { fenster, dokument } }) };
}

describe("kerbeAnbinden: Steuerung mit nachgebildetem DOM", () => {
  it("setzt Fläche, Aussparung und --c15-y auf die Mitte der ausgewählten Zeile (relativ zur Fläche)", () => {
    const t = aufbau();
    const s = t.anbinden();
    s.messen();
    expect(t.wurzel.hasAttribute("data-c15-flaeche")).toBe(true);
    expect(t.wurzel.hasAttribute("data-kerbe")).toBe(true);
    expect(t.wurzel.props.get("--c15-y")).toBe(`${(130 + 90 + 40) - 50}px`);
  });

  it("die Aussparung folgt der Auswahl und nur ihr", () => {
    const t = aufbau();
    const s = t.anbinden();
    s.messen();
    const y1 = t.wurzel.props.get("--c15-y");
    t.waehle(3);
    s.messen({ gleiten: true });
    expect(parseFloat(t.wurzel.props.get("--c15-y")) - parseFloat(y1)).toBe(180);
    expect(t.wurzel.hasAttribute("data-c15-gleitet")).toBe(true);
    t.timer.forEach((f) => f());
    expect(t.wurzel.hasAttribute("data-c15-gleitet")).toBe(false);
  });

  it("die erste Aussparung gleitet nicht von irgendwoher ein", () => {
    const t = aufbau();
    const s = t.anbinden();
    s.messen({ gleiten: true });
    expect(t.wurzel.hasAttribute("data-c15-gleitet")).toBe(false);
  });

  it("Scroll und Größenänderung messen neu (ein Bild, ein Messen)", () => {
    const t = aufbau();
    const s = t.anbinden();
    s.messen();
    const y = parseFloat(t.wurzel.props.get("--c15-y"));
    t.zeilen.forEach((z) => { z.rect = { ...z.rect, top: z.rect.top - 30, bottom: z.rect.bottom - 30 }; });
    expect(parseFloat(t.wurzel.props.get("--c15-y"))).toBe(y);          // noch nichts geplant
    s.planen();
    s.planen();
    expect(t.rafs).toHaveLength(1);
    t.rafs.shift()();
    expect(parseFloat(t.wurzel.props.get("--c15-y"))).toBe(y - 30);
  });

  it("Auswahl scrollt die Liste, wenn die Zeile unten herausragt (nur bei Auswahlwechsel)", () => {
    const t = aufbau();
    t.zeilen[4].rect = { top: 600, bottom: 700, left: 0, right: 700 };     // unten abgeschnitten (Liste endet bei 630)
    t.waehle(4);
    const s = t.anbinden();
    s.messen();
    expect(t.liste.scrollTop).toBe(0);
    s.messen({ nachfuehren: true });
    expect(t.liste.scrollTop).toBe(70 + 8);
  });

  it.each([
    ["Weniger Bewegung (System)", { kontrast: { "(prefers-reduced-motion: reduce)": true } }],
    ["Weniger Bewegung (persönlich)", { klassen: ["weniger-bewegung"] }],
    ["Kontrast mehr (System)", { kontrast: { "(prefers-contrast: more)": true } }],
    ["forced-colors", { kontrast: { "(forced-colors: active)": true } }],
    ["reduzierte Transparenz", { kontrast: { "(prefers-reduced-transparency: reduce)": true } }],
    ["Druck", { kontrast: { print: true } }],
    ["Erhöhter Kontrast (feldmodus)", { feld: true }],
    ["untereinander stehende Spalten", { nebeneinander: false }],
    ["schmale Liste", { breite: 300 }],
    ["Messung nicht möglich (kein ResizeObserver)", { ohneRO: true }],
  ])("Rückfall ohne Aussparung und ohne Fläche: %s", (_, opt) => {
    const t = aufbau(opt);
    if (opt.feld) t.wurzel.ancestor = { sel: ".feldmodus" };
    const s = t.anbinden();
    s.messen();
    expect(t.wurzel.attrs.has("data-kerbe")).toBe(false);
    expect(t.wurzel.attrs.has("data-c15-flaeche")).toBe(false);
    expect(t.wurzel.props.has("--c15-y")).toBe(false);
  });

  it("nicht messbar (alle Rechtecke leer, etwa unsichtbar): Rückfall", () => {
    const t = aufbau();
    t.wurzel.rect = { top: 0, bottom: 0, left: 0, right: 0 };
    const s = t.anbinden();
    s.messen();
    expect(t.wurzel.attrs.size).toBe(0);
  });

  it("Moduswechsel zur Laufzeit: Medienänderung schaltet ab, Rückkehr schaltet wieder ein", () => {
    const t = aufbau();
    const s = t.anbinden();
    s.messen();
    expect(t.wurzel.hasAttribute("data-kerbe")).toBe(true);
    t.klassen.add("weniger-bewegung");
    s.messen();
    expect(t.wurzel.hasAttribute("data-kerbe")).toBe(false);
    t.klassen.delete("weniger-bewegung");
    s.messen();
    expect(t.wurzel.hasAttribute("data-kerbe")).toBe(true);
  });

  it("Zeiger, Maus, Fokus, Tasten: die Steuerung hört auf nichts davon (nur scroll, resize, Medienänderung)", () => {
    const t = aufbau();
    const s = t.anbinden();
    s.messen();
    const alle = [...t.liste.regs, ...t.wurzel.regs, ...t.fenster.regs, ...t.zeilen.flatMap((z) => z.regs)];
    expect(alle.length).toBeGreaterThan(0);
    for (const art of alle) expect(art, art).toMatch(/^(scroll|resize|mq:change)$/);
  });

  it("trennen räumt alle Zuhörer und Attribute ab", () => {
    const t = aufbau();
    const s = t.anbinden();
    s.messen();
    s.trennen();
    expect(t.liste.regs).toHaveLength(0);
    expect(t.wurzel.attrs.size).toBe(0);
    expect(t.wurzel.props.size).toBe(0);
  });

  it("Dirty-Check: unveränderte Geometrie mutiert weder --c15-y noch Attribute erneut", () => {
    const t = aufbau();
    let setAttr = 0, setProp = 0, remAttr = 0, remProp = 0;
    const origSetAttr = t.wurzel.setAttribute;
    const origRemAttr = t.wurzel.removeAttribute;
    const origSetProp = t.wurzel.style.setProperty;
    const origRemProp = t.wurzel.style.removeProperty;
    t.wurzel.setAttribute = (k, v) => { setAttr += 1; origSetAttr(k, v); };
    t.wurzel.removeAttribute = (k) => { remAttr += 1; origRemAttr(k); };
    t.wurzel.style.setProperty = (k, v) => { setProp += 1; origSetProp(k, v); };
    t.wurzel.style.removeProperty = (k) => { remProp += 1; origRemProp(k); };

    const s = t.anbinden();
    s.messen();
    expect(setProp).toBe(1);
    expect(setAttr).toBe(2);
    setAttr = 0; setProp = 0; remAttr = 0; remProp = 0;

    s.messen();
    s.messen();
    expect(setAttr).toBe(0);
    expect(setProp).toBe(0);
    expect(remAttr).toBe(0);
    expect(remProp).toBe(0);
  });

  it("Timer-Ende der Wanderung löscht data-c15-gleitet und misst neu, damit Drift sauber einrastet", () => {
    const t = aufbau();
    const s = t.anbinden();
    s.messen();
    t.waehle(3);
    s.messen({ gleiten: true });
    expect(t.wurzel.hasAttribute("data-c15-gleitet")).toBe(true);
    const yVorDrift = parseFloat(t.wurzel.props.get("--c15-y"));
    t.zeilen[3].rect = { ...t.zeilen[3].rect, top: t.zeilen[3].rect.top + 5.02, bottom: t.zeilen[3].rect.bottom + 5.02 };
    expect(parseFloat(t.wurzel.props.get("--c15-y"))).toBe(yVorDrift);

    t.timer.shift()();
    expect(t.wurzel.hasAttribute("data-c15-gleitet")).toBe(false);
    expect(parseFloat(t.wurzel.props.get("--c15-y"))).toBeCloseTo(yVorDrift + 5.02, 2);
  });

  it("nicht-gleitendes messen() mit geändertem --c15-y während aktiver Wanderung bricht Timer und data-c15-gleitet sofort ab", () => {
    const t = aufbau();
    const geloescht = [];
    t.fenster.clearTimeout = (id) => geloescht.push(id);
    const s = t.anbinden();
    s.messen();
    t.waehle(3);
    s.messen({ gleiten: true });
    expect(t.wurzel.hasAttribute("data-c15-gleitet")).toBe(true);
    expect(t.timer).toHaveLength(1);
    const yAlt = parseFloat(t.wurzel.props.get("--c15-y"));

    t.zeilen[3].rect = { ...t.zeilen[3].rect, top: t.zeilen[3].rect.top + 12, bottom: t.zeilen[3].rect.bottom + 12 };
    s.messen();
    expect(geloescht).toEqual([1]);
    expect(t.wurzel.hasAttribute("data-c15-gleitet")).toBe(false);
    expect(parseFloat(t.wurzel.props.get("--c15-y"))).toBe(yAlt + 12);
  });

  it("nicht-gleitendes messen() mit unverändertem --c15-y während aktiver Wanderung erhält data-c15-gleitet und Timer", () => {
    const t = aufbau();
    const geloescht = [];
    t.fenster.clearTimeout = (id) => geloescht.push(id);
    const s = t.anbinden();
    s.messen();
    t.waehle(3);
    s.messen({ gleiten: true });
    expect(t.wurzel.hasAttribute("data-c15-gleitet")).toBe(true);

    s.messen();
    expect(geloescht).toHaveLength(0);
    expect(t.wurzel.hasAttribute("data-c15-gleitet")).toBe(true);

    t.timer.shift()();
    expect(t.wurzel.hasAttribute("data-c15-gleitet")).toBe(false);
  });

  it("nachfuehren plant eine Folgemessung, nur wenn scrollTop tatsächlich geändert wurde", () => {
    const t = aufbau();
    const s = t.anbinden();
    s.messen({ nachfuehren: true });
    expect(t.liste.scrollTop).toBe(0);
    expect(t.rafs).toHaveLength(0);

    t.zeilen[4].rect = { top: 600, bottom: 700, left: 0, right: 700 };
    t.waehle(4);
    s.messen({ nachfuehren: true });
    expect(t.liste.scrollTop).toBe(70 + 8);
    expect(t.rafs).toHaveLength(1);
  });
});

/* ------------------------------------------------------------------------------------------------------------------ */
describe("Sicherheit: Zeigerbewegung entscheidet nie einen Antrag", () => {
  const quelle = lies("src/crystal15/Antragsglas.jsx");

  it("der Baustein enthält keinen Zeiger-, Maus-, Berührungs-, Fokus- oder Tastenhandler und ruft keine Aktion auf", () => {
    expect(quelle).not.toMatch(/\bon(Pointer|Mouse|Touch|Focus|Blur|Key|Click|Drag|Context|Wheel)[A-Za-z]*\s*=/);
    expect(quelle).not.toMatch(/addEventListener\(\s*["'`](pointer|mouse|touch|focus|blur|key|click|dblclick|contextmenu|drag|wheel)/);
    expect(quelle).not.toMatch(/fetch\(|XMLHttpRequest|sendBeacon/);
    expect(quelle).not.toMatch(/\.(click|dispatchEvent)\(/);
    expect(quelle).not.toMatch(/from\s+["'][^"']*(speicher|aktionen|App)[^"']*["']/);
  });

  it("der Baustein ruft in Code und Kommentar keine Entscheidung auf (nur die Erklärung darf das Wort tragen)", () => {
    const code = quelle.replace(/\/\*[\s\S]*?\*\//g, "").replace(/\/\/.*$/gm, "");
    expect(code).not.toMatch(/entscheide|genehmigen|ablehnen|akt\b|fetch|speicher/i);
  });

  /* Baum der Ansicht */
  const betrieb = () => ({ id: "m1", einheiten: [{ id: "e1", name: "A" }], dienstarten: [], abwesenheiten: [], nachrichten: [],
    abweichungen: {}, qualifikationen: [], einstellungen: {},
    anfragen: ["r1", "r2", "r3"].map((id, i) => ({ id, personId: "p1", typ: "abwesenheit", art: "urlaub", status: "offen",
      von: `2027-03-0${i + 1}`, bis: `2027-03-0${i + 1}`, text: "", erstellt: "" })),
    personen: [{ id: "p1", vorname: "A", nachname: "B", qualifikationen: [], zugehoerigkeit: [{ ab: null, einheitId: "e1" }] }] });
  const sitz = (m) => ({ rolle: "leitung", person: { id: "l1", rolle: "leitung", bereich: "ALLE" }, mandant: m });
  const elemente = (e) => (Array.isArray(e) ? e.flatMap(elemente) : e && e.props ? [e, ...elemente(e.props.children)] : []);

  it("die Antragszeilen tragen keinen Zeiger-, Maus-, Berührungs- oder Fokus-Handler (Hover bleibt reine Optik)", () => {
    const akt = { entscheideAntrag: vi.fn(), oeffneKrankmeldung: vi.fn() };
    const baum = AntraegeGeteilt({ sitz: sitz(betrieb()), akt });
    const zeilen = elemente(baum).filter((e) => e.props && e.props.className === "c15-antrag");
    expect(zeilen).toHaveLength(3);
    const GEFAHR = /^on(Pointer|Mouse|Touch|Focus|Blur|Drag|Wheel|Context|DoubleClick)/;
    for (const e of elemente(baum)) {
      const schluessel = Object.keys(e.props || {}).filter((k) => GEFAHR.test(k));
      expect(schluessel, `${typeof e.type === "string" ? e.type : e.type?.name || "Komponente"} ${e.props?.className || ""}`).toEqual([]);
    }
    expect(akt.entscheideAntrag).not.toHaveBeenCalled();
  });

  it("jede Zeile ist von der Fläche des Bausteins umschlossen und markiert die Auswahl über data-c15-aktuell", () => {
    const baum = AntraegeGeteilt({ sitz: sitz(betrieb()), akt: { entscheideAntrag: vi.fn() } });
    const glas = elemente(baum).find((e) => e.type === Antragsglas);
    expect(glas).toBeTruthy();
    expect(glas.props.aktiv).toBe("r1");
    const zeilen = elemente(glas).filter((e) => e.props && e.props.className === "c15-antrag");
    expect(zeilen.map((z) => z.props["data-c15-aktuell"])).toEqual(["ja", "nein", "nein"]);
    expect(elemente(glas).some((e) => e.props && "data-c15-liste" in e.props)).toBe(true);
  });

  it("nur die ausdrücklichen Knöpfe entscheiden; das Anklicken der Zeile entscheidet nichts", () => {
    const akt = { entscheideAntrag: vi.fn(), oeffneKrankmeldung: vi.fn() };
    const baum = AntraegeGeteilt({ sitz: sitz(betrieb()), akt });
    const zeilen = elemente(baum).filter((e) => e.props && e.props.className === "c15-antrag");
    for (const z of zeilen) z.props.onClick({ detail: 1, stopPropagation() {}, preventDefault() {} });
    expect(akt.entscheideAntrag).not.toHaveBeenCalled();
    const knopf = elemente(baum).find((e) => typeof e.props.onClick === "function" && e.props.children === "Genehmigen");
    knopf.props.onClick({ detail: 1, stopPropagation() {} });
    expect(akt.entscheideAntrag.mock.calls).toEqual([["r1", true]]);
  });
});

/* ------------------------------------------------------------------------------------------------------------------ */
describe("Stil der Aussparung", () => {
  const s = ANTRAGSGLAS_STIL;
  it("enthält keinen Farbwert (Farben nur über --v4-… und --c15-…)", () => {
    expect(s).not.toMatch(/#[0-9a-fA-F]{3,8}\b/);
    expect(s).not.toMatch(/\b(rgb|rgba|hsl|hsla|oklch|oklab|color-mix)\(/);
    expect(s).toMatch(/var\(--c15-akzent-flaeche\)/);
    expect(s).toMatch(/var\(--c15-glas-stark\)|c15-glas--stark/);
  });
  it("Pfeil, Rand und Fläche sind keine Zeigerziele (pointer-events: none) und tragen kein Zeigersymbol", () => {
    for (const k of ["c15-antragsglas__flaeche", "c15-antragsglas__rand", "c15-antragsglas__pfeil", "c15-antragsglas__schatten"]) {
      expect(s, k).toContain(k);
    }
    expect(s).toMatch(/c15-antragsglas__pfeil[^{]*\{[^}]*pointer-events:\s*none/);
    expect(s).toMatch(/c15-antragsglas__rand[^{]*\{[^}]*pointer-events:\s*none/);
    expect(s).not.toMatch(/cursor:\s*pointer/);
  });
  it("Bewegung nur beim Wechsel der Auswahl, nie bei Scroll; keine Bewegung bei Weniger Bewegung", () => {
    expect(s).toMatch(/@property --c15-y/);
    expect(s).toMatch(/\[data-c15-gleitet\][^{]*\{[^}]*transition:\s*--c15-y/);
    expect(s).toMatch(/prefers-reduced-motion:\s*no-preference/);
    expect(s).toMatch(/:not\(\.weniger-bewegung\)/);
    expect(s).toMatch(/:not\(\.feldmodus\)/);
  });
  it("die Aussparung gilt nur ohne forced-colors, ohne Kontrastwunsch und nicht im Druck", () => {
    expect(s).toMatch(/@media screen and \(forced-colors:\s*none\)/);
    expect(s).toMatch(/prefers-contrast:\s*no-preference/);
    expect(s).toMatch(/@media print|print/);
  });
  it("ein sauberer Rand: Fläche und Aussparungsrand tragen Rahmen und Lichtring, keine zweite Innenkante (Abnahme 16.12.)", () => {
    expect(s).toMatch(/\.c15-antragsglas__flaeche\.c15-glas \{[^}]*box-shadow: none;/);
    expect(s).not.toMatch(/\.c15-antragsglas__flaeche[^{]*\{[^}]*var\(--c15-kante\)/);
    expect(s).toMatch(/\.c15-antragsglas__rand \{[^}]*border: var\(--c15-kantenbreite\) solid var\(--c15-licht\); box-shadow: none;/);
    expect(s).toMatch(/\.c15-antragsglas__schatten \{[^}]*box-shadow: var\(--c15-tiefe\)/);   // der äußere Schatten bleibt (Abstand zum Hintergrund)
  });
  it("die Aussparung ist eine Maske der Fläche, die Ränder und Texte der Liste bleiben unmaskiert", () => {
    expect(s).toMatch(/\[data-kerbe\] > \.c15-antragsglas__flaeche[^{]*\{[^}]*mask-image:/);
    expect(s).not.toMatch(/\.karte[^{]*\{[^}]*mask-image/);
  });
});
