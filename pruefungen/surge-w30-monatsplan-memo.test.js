/* ==========================================================================
   SURGE W30 — 400-MA Monatsplan-Personenzeilen: Zeilen-Memoization,
   Fensterung/Progressives Nachladen (W23 P2-4) & BETRIEBSHANDBUCH.md:272 Sync (W20 P2-3)
   ========================================================================== */
import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { performance } from "node:perf_hooks";
import * as React from "react";
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { C, C_HELL, C_DUNKEL } from "../src/farben.js";
import { zellenOrt, rasterTaste } from "../src/ui/raster.js";
import { Monatsplan } from "../src/ansichten/monatsplan.jsx";
import * as MP from "../src/ansichten/monatsplan-personen.jsx";

const lies = (p) => readFileSync(new URL(`../${p}`, import.meta.url), "utf8");
const noop = () => {};
const akt = new Proxy({}, { get: () => noop });

const YM = "2026-12";
const D0 = "2026-12-10";
const TAGE_31 = Array.from({ length: 31 }, (_, i) => `${YM}-${String(i + 1).padStart(2, "0")}`);

function baueGrossMandant(anzahl = 400) {
  const einheiten = [
    { id: "e1", name: "Station Nord", kurz: "N", farbe: "#1f4e99", versatz: 0, schichtmodell: "m1", standortId: "st1" },
  ];
  const dienstarten = [
    { id: "F", name: "Frühdienst", kurz: "F", start: "06:00", ende: "14:00", pause: 30, farbe: "#1D4ED8", ort: "Haus A", soll: 40 },
    { id: "S", name: "Spätdienst", kurz: "S", start: "14:00", ende: "22:00", pause: 30, farbe: "#B45309", ort: "Haus A", soll: 30 },
  ];
  const muster = ["F", "F", "S", "S", "-", "-"];
  const personen = Array.from({ length: anzahl }, (_, i) => ({
    id: `p${i}`,
    vorname: `Vorname${i}`,
    nachname: `Nachname${i}`,
    funktion: "Pflegefachkraft",
    rolle: "mitarbeiter",
    bereich: "e1",
    zugehoerigkeit: [{ ab: "2024-01-01", einheitId: "e1" }],
    eintritt: "2024-01-01",
    austritt: null,
    status: "aktiv",
    wochenstunden: 38.5,
    urlaubsanspruch: 30,
    imSchichtdienst: true,
  }));
  return {
    id: `m-gross-${anzahl}`,
    name: `Klinikum ${anzahl}`,
    einheitLabel: "Station",
    bundesland: "NW",
    einheiten,
    dienstarten,
    qualifikationen: [],
    standorte: [{ id: "st1", name: "Hauptstandort" }],
    einstellungen: { sollWochenstunden: 38.5, urlaubReferenz: 30, ausgleichGrenze: 40, ruhezeit: 11 },
    personen,
    schichtmodelle: [{ id: "m1", name: "Standard", folge: muster }],
    muster,
    abweichungen: {},
    abwesenheiten: [{ id: "abw-1", personId: "p1", art: "urlaub", von: "2026-12-03", bis: "2026-12-04" }],
    erfassung: {},
    einstempeln: {},
    bestaetigungen: [],
    nachweise: [],
  };
}

function depsGleich(a, b) {
  if (!Array.isArray(a) || !Array.isArray(b) || a.length !== b.length) return false;
  for (let i = 0; i < a.length; i += 1) {
    if (!Object.is(a[i], b[i])) return false;
  }
  return true;
}

/**
 * Leichtgewichtiger React-19-Reconciler für deterministische Mehr-Render-Tests
 * mit echter `React.memo(fn, compare)`-Auswertung, `useState`, `useMemo`,
 * `useCallback`, `useRef` und `useEffect` (inkl. Cleanup, ohne Browser/jsdom).
 */
function erzeugeMemoPruefLauf(gezaehlteTypen = new Set()) {
  const interna = /** @type {any} */ (React).__CLIENT_INTERNALS_DO_NOT_USE_OR_WARN_USERS_THEY_CANNOT_UPGRADE;
  const instanzen = new Map();
  const memoCache = new Map();
  const schmutzig = new Set();
  const zaehlungen = new Map();
  let ausstehendeEffekte = [];
  let zaehler = 0;

  function rufeMitHooks(pfad, fn, props) {
    let inst = instanzen.get(pfad);
    if (!inst || inst.fn !== fn) {
      inst = { fn, hooks: [] };
      instanzen.set(pfad, inst);
    }
    let durchlauf = 0;
    while (durchlauf < 5) {
      durchlauf += 1;
      let neuRendern = false;
      let hi = 0;
      const lokaleEffekte = [];
      const dispatcher = {
        useState(init) {
          const idx = hi;
          hi += 1;
          if (!(idx in inst.hooks)) {
            inst.hooks[idx] = { wert: typeof init === "function" ? init() : init };
          }
          const slot = inst.hooks[idx];
          const setze = (v) => {
            const naechster = typeof v === "function" ? v(slot.wert) : v;
            if (!Object.is(naechster, slot.wert)) {
              slot.wert = naechster;
              neuRendern = true;
              schmutzig.add(pfad);
            }
          };
          return [slot.wert, setze];
        },
        useRef(init) {
          const idx = hi;
          hi += 1;
          if (!(idx in inst.hooks)) inst.hooks[idx] = { current: init };
          return inst.hooks[idx];
        },
        useMemo(erzeuge, deps) {
          const idx = hi;
          hi += 1;
          const vor = inst.hooks[idx];
          if (vor && deps !== undefined && depsGleich(vor.deps, deps)) return vor.wert;
          const wert = erzeuge();
          inst.hooks[idx] = { wert, deps };
          return wert;
        },
        useCallback(cb, deps) {
          return dispatcher.useMemo(() => cb, deps);
        },
        useEffect(effekt, deps) {
          const idx = hi;
          hi += 1;
          const vor = inst.hooks[idx];
          if (vor && deps !== undefined && depsGleich(vor.deps, deps)) return;
          lokaleEffekte.push(() => {
            if (vor && typeof vor.aufr === "function") vor.aufr();
            const aufr = effekt();
            inst.hooks[idx] = { deps, aufr };
          });
        },
      };
      const altH = interna.H;
      interna.H = dispatcher;
      let ausgabe;
      try {
        ausgabe = fn(props);
      } finally {
        interna.H = altH;
      }
      if (!neuRendern) {
        ausstehendeEffekte.push(...lokaleEffekte);
        return ausgabe;
      }
    }
    throw new Error(`Zu viele Render-Durchläufe an ${pfad}`);
  }

  function rendereBaum(knoten, pfad = "root") {
    if (knoten === null || knoten === undefined || typeof knoten === "boolean") return null;
    if (typeof knoten === "string" || typeof knoten === "number") return String(knoten);
    if (Array.isArray(knoten)) {
      return knoten.map((k, idx) => rendereBaum(k, `${pfad}/${k && k.key != null ? k.key : idx}`)).filter((x) => x !== null);
    }
    const typ = knoten.type;
    const schluesselPfad = knoten.key != null ? `${pfad}:${knoten.key}` : pfad;
    if (typ && typeof typ === "object" && typ.$$typeof === Symbol.for("react.memo")) {
      const memoPfad = `${schluesselPfad}/memo`;
      const vor = memoCache.get(schluesselPfad);
      const vergleiche = typ.compare || ((a, b) => {
        const ka = Object.keys(a), kb = Object.keys(b);
        if (ka.length !== kb.length) return false;
        return ka.every((k) => Object.is(a[k], b[k]));
      });
      if (!schmutzig.has(memoPfad) && vor && vor.typ === typ && vergleiche(vor.props, knoten.props)) {
        return vor.ergebnis;
      }
      schmutzig.delete(memoPfad);
      if (gezaehlteTypen.has(typ)) {
        zaehler += 1;
        zaehlungen.set(schluesselPfad, (zaehlungen.get(schluesselPfad) || 0) + 1);
      }
      const ausgabe = rufeMitHooks(memoPfad, typ.type, knoten.props);
      const ergebnis = rendereBaum(ausgabe, `${schluesselPfad}/m`);
      memoCache.set(schluesselPfad, { typ, props: knoten.props, ergebnis });
      return ergebnis;
    }
    if (typeof typ === "function") {
      if (gezaehlteTypen.has(typ)) {
        zaehler += 1;
        zaehlungen.set(schluesselPfad, (zaehlungen.get(schluesselPfad) || 0) + 1);
      }
      const ausgabe = rufeMitHooks(`${schluesselPfad}/fn`, typ, knoten.props);
      return rendereBaum(ausgabe, `${schluesselPfad}/f`);
    }
    if (typeof typ === "string") {
      const { children, ...rest } = knoten.props || {};
      const kids = [].concat(rendereBaum(children, `${schluesselPfad}/${typ}`) ?? []).flat(Infinity);
      return { tag: typ, props: rest, kids };
    }
    return rendereBaum(knoten.props && knoten.props.children, `${schluesselPfad}/frag`);
  }

  return {
    rendern(el) {
      zaehler = 0;
      ausstehendeEffekte = [];
      const baum = rendereBaum(el);
      const effekte = ausstehendeEffekte;
      ausstehendeEffekte = [];
      for (const f of effekte) f();
      return { baum, renders: zaehler };
    },
    aufr() {
      for (const inst of instanzen.values()) {
        for (const hSlot of inst.hooks) {
          if (hSlot && typeof hSlot.aufr === "function") hSlot.aufr();
        }
      }
      instanzen.clear();
      memoCache.clear();
    },
    zaehlungen,
  };
}

function findeAlle(n, pruef, aus = []) {
  if (Array.isArray(n)) {
    for (const k of n) findeAlle(k, pruef, aus);
    return aus;
  }
  if (n && typeof n === "object") {
    if (n.tag && pruef(n)) aus.push(n);
    for (const k of n.kids || []) findeAlle(k, pruef, aus);
  }
  return aus;
}

const baumText = (n) => (
  typeof n === "string"
    ? n
    : Array.isArray(n)
      ? n.map(baumText).join("")
      : n && n.kids
        ? n.kids.map(baumText).join("")
        : ""
);

function median(werte) {
  const s = [...werte].sort((a, b) => a - b);
  const mitte = Math.floor(s.length / 2);
  return s.length % 2 === 1 ? s[mitte] : (s[mitte - 1] + s[mitte]) / 2;
}

describe("Surge W30: 400-MA Monatsplan-Personenzeilen (Fensterung & React.memo)", () => {
  it("begrenzt große Einheiten (400 MA × 31 Tage = 12.400 Zellen) initial auf 60 Zeilen mit barrierefreier Nachladeleiste", () => {
    const m = baueGrossMandant(400);
    const e = m.einheiten[0];
    const map = Object.fromEntries(m.dienstarten.map((d) => [d.id, d]));

    expect(MP.PERSONEN_FENSTER_SCHWELLE).toBe(60);

    const html = renderToStaticMarkup(
      h("table", { role: "grid" },
        h("tbody", null,
          h(MP.Personenzeilen, {
            m, e, personen: m.personen, tage: TAGE_31, map, d0: D0, oeffneTag: noop, ym: YM, stunden: true,
          }))),
    );

    const zeilen = html.match(/<tr class="row mk-person"/g) || [];
    expect(zeilen).toHaveLength(60);
    const tagesZellen = html.match(/data-zelle="ja"/g) || [];
    expect(tagesZellen).toHaveLength(60 * 31);
    expect(html).toContain("Vorname0 Nachname0");
    expect(html).toContain("Vorname59 Nachname59");
    expect(html).not.toContain("Vorname60 Nachname60");

    // Gültige Tabellenzeile für die Fensterleiste (kein nacktes <div> in <tbody>, noprint, korrekter colSpan = 31 + 1 + 1 = 33)
    expect(html).toContain('<tr class="noprint mk-fenster-zeile"><td colSpan="33">');
    expect(html).toContain('role="status"');
    expect(html).toContain('aria-live="polite"');
    expect(html).toContain("60 von 400 Personen angezeigt");
    expect(html).toContain("Weitere 60 anzeigen");
    expect(html).toContain("Alle 400 anzeigen");

    // Sticky-Header & WCAG 2.5.3 bleiben unverändert erhalten
    expect(html).toContain("var(--c15-plan-fix, var(--v4-flaeche))");
    expect(html).toContain('<th scope="row"');
    expect(html).toContain("U · Vorname1 Nachname1 am 03.12.: Urlaub");
  });

  it("rendert kleine Einheiten (<= 60 MA) vollständig ohne Nachladeleiste", () => {
    const m = baueGrossMandant(18);
    const e = m.einheiten[0];
    const map = Object.fromEntries(m.dienstarten.map((d) => [d.id, d]));

    const html = renderToStaticMarkup(
      h("table", { role: "grid" },
        h("tbody", null,
          h(MP.Personenzeilen, {
            m, e, personen: m.personen, tage: TAGE_31, map, d0: D0, oeffneTag: noop, ym: YM, stunden: true,
          }))),
    );

    expect(html.match(/<tr class="row mk-person"/g) || []).toHaveLength(18);
    expect(html).not.toContain("mk-fenster-zeile");
    expect(html).not.toContain("listenfenster-leiste");
  });

  it("rendert in der Druckansicht (druck=true sowie beforeprint/afterprint) alle 400 Personenzeilen ohne Abschneiden", () => {
    const m = baueGrossMandant(400);
    const e = m.einheiten[0];
    const map = Object.fromEntries(m.dienstarten.map((d) => [d.id, d]));

    const html = renderToStaticMarkup(
      h("table", { role: "grid" },
        h("tbody", null,
          h(MP.Personenzeilen, {
            m, e, personen: m.personen, tage: TAGE_31, map, d0: D0, oeffneTag: noop, ym: YM, stunden: true, druck: true,
          }))),
    );

    expect(html.match(/<tr class="row mk-person"/g) || []).toHaveLength(400);
    expect(html).toContain("Vorname399 Nachname399");
    expect(html).not.toContain("mk-fenster-zeile");

    // Dynamische Browser-Events beforeprint / afterprint schalten zwischen 60 und 400 Zeilen um
    const listener = new Map();
    const altWindow = globalThis.window;
    globalThis.window = /** @type {any} */ ({
      addEventListener(typ, cb) { listener.set(typ, cb); },
      removeEventListener(typ) { listener.delete(typ); },
      matchMedia(q) { return { media: q, matches: false, addEventListener: noop, removeEventListener: noop }; },
    });
    const lauf = erzeugeMemoPruefLauf(new Set([MP.Personenzeile]));
    try {
      const baue = () => h(MP.Personenzeilen, {
        m, e, personen: m.personen, tage: TAGE_31, map, d0: D0, oeffneTag: noop, ym: YM, stunden: false,
      });
      const s1 = lauf.rendern(baue());
      expect(findeAlle(s1.baum, (n) => n.tag === "tr" && n.props.className === "row mk-person")).toHaveLength(60);
      expect(typeof listener.get("beforeprint")).toBe("function");

      listener.get("beforeprint")();
      const sDruck = lauf.rendern(baue());
      expect(findeAlle(sDruck.baum, (n) => n.tag === "tr" && n.props.className === "row mk-person")).toHaveLength(400);
      expect(findeAlle(sDruck.baum, (n) => n.tag === "tr" && String(n.props.className || "").includes("mk-fenster-zeile"))).toHaveLength(0);

      listener.get("afterprint")();
      const sNach = lauf.rendern(baue());
      expect(findeAlle(sNach.baum, (n) => n.tag === "tr" && n.props.className === "row mk-person")).toHaveLength(60);
    } finally {
      lauf.aufr();
      if (altWindow === undefined) delete globalThis.window;
      else globalThis.window = altWindow;
    }
  });

  it("steuert Personenzeilen interaktiv (Weitere 60 / Alle 400 / Kürzen, stabiler oeffneTagRef ohne Zeilen-Re-Render, Einzel-Schichtänderung & Monatsplan-Außenfenster)", () => {
    expect(MP.Personenzeile).toBeDefined();
    expect(MP.Personenzeile.$$typeof).toBe(Symbol.for("react.memo"));
    expect(typeof MP.Personenzeile.compare).toBe("function");

    const m1 = baueGrossMandant(400);
    const e = m1.einheiten[0];
    const map = Object.fromEntries(m1.dienstarten.map((d) => [d.id, d]));
    const klicks = [];

    // A) Direktes Rendern einer 400-MA-Einheit in Personenzeilen
    const lauf = erzeugeMemoPruefLauf(new Set([MP.Personenzeile]));
    const zeige = (m, tage, oeffneFn) => lauf.rendern(h(MP.Personenzeilen, {
      m, e, personen: m.personen, tage, map, d0: D0, oeffneTag: oeffneFn, ym: YM, stunden: true,
    }));

    // 1. Initial 60 Zeilen gerendert
    const r1 = zeige(m1, TAGE_31, (d) => klicks.push(`v1:${d}`));
    expect(r1.renders).toBe(60);
    expect(findeAlle(r1.baum, (n) => n.tag === "tr" && n.props.className === "row mk-person")).toHaveLength(60);

    // 2. Re-Render mit frisch erzeugter oeffneTag-Closure und frischer tage-Array-Kopie → 0 Zeilen-Re-Renders, aber neuer Callback aktiv!
    const r2 = zeige(m1, [...TAGE_31], (d) => klicks.push(`v2:${d}`));
    expect(r2.renders).toBe(0);
    const ersteZelle = findeAlle(r2.baum, (n) => n.tag === "td" && n.props["data-zelle"] === "ja")[0];
    ersteZelle.props.onClick();
    expect(klicks).toEqual(["v2:2026-12-01"]);

    // 3. Klick auf „Weitere 60 anzeigen“ → 120 Zeilen im Baum, nur die 60 neuen Zeilen (60..119) rendern (0 Re-Renders für 0..59)!
    const weiterKnopf = findeAlle(r2.baum, (n) => n.tag === "button" && baumText(n).includes("Weitere 60 anzeigen"))[0];
    expect(weiterKnopf).toBeDefined();
    weiterKnopf.props.onClick();
    const r3 = zeige(m1, TAGE_31, (d) => klicks.push(`v2:${d}`));
    expect(r3.renders).toBe(60);
    expect(findeAlle(r3.baum, (n) => n.tag === "tr" && n.props.className === "row mk-person")).toHaveLength(120);

    // 4. Einzelne Schichtänderung bei Person p5 im geklonten 400-MA-Bestand → nur genau 1 Zeile (p5) rendert neu, 119 übersprungen!
    const m2 = { ...m1, abweichungen: { ...m1.abweichungen, "p5|2026-12-10": "S" } };
    const r4 = zeige(m2, TAGE_31, (d) => klicks.push(`v2:${d}`));
    expect(r4.renders).toBe(1);
    const zeilen120 = findeAlle(r4.baum, (n) => n.tag === "tr" && n.props.className === "row mk-person");
    const zellenP5 = findeAlle(zeilen120[5], (n) => n.tag === "td" && n.props["data-zelle"] === "ja");
    expect(zellenP5[9].props["aria-label"]).toContain("S · Vorname5 Nachname5 am 10.12.: Spätdienst");

    // 5. Klick auf „Alle 400 anzeigen“ → nur die verbleibenden 280 Zeilen rendern neu, alle 400 sichtbar, dann „Auf 60 kürzen“
    const alleKnopf = findeAlle(r4.baum, (n) => n.tag === "button" && baumText(n).includes("Alle 400 anzeigen"))[0];
    expect(alleKnopf).toBeDefined();
    alleKnopf.props.onClick();
    const r5 = zeige(m2, TAGE_31, noop);
    expect(r5.renders).toBe(280);
    expect(findeAlle(r5.baum, (n) => n.tag === "tr" && n.props.className === "row mk-person")).toHaveLength(400);

    const kuerzenKnopf = findeAlle(r5.baum, (n) => n.tag === "button" && baumText(n).includes("Auf 60 kürzen"))[0];
    expect(kuerzenKnopf).toBeDefined();
    kuerzenKnopf.props.onClick();
    const r6 = zeige(m2, TAGE_31, noop);
    expect(r6.renders).toBe(0);
    expect(findeAlle(r6.baum, (n) => n.tag === "tr" && n.props.className === "row mk-person")).toHaveLength(60);

    // 6. Themenwechsel (C.bg mutiert zwischen Hell und Dunkel) → erzwingt Neuaufbau aller 60 sichtbaren Zeilen
    const altFarben = { ...C };
    try {
      Object.assign(C, C.bg === C_HELL.bg ? C_DUNKEL : C_HELL);
      const rThema = zeige(m2, TAGE_31, noop);
      expect(rThema.renders).toBe(60);
    } finally {
      Object.assign(C, altFarben);
      lauf.aufr();
    }

    // B) Außen gefensterter Monatsplan-Modus: startet mit <= 60 Personen und wächst auf 120 → 400 ohne doppeltes Innenfenster
    const laufAussen = erzeugeMemoPruefLauf(new Set([MP.Personenzeile]));
    try {
      const a1 = laufAussen.rendern(h(MP.Personenzeilen, {
        m: m1, e, personen: m1.personen.slice(0, 60), tage: TAGE_31, map, d0: D0, oeffneTag: noop, ym: YM, stunden: true,
      }));
      expect(a1.renders).toBe(60);
      expect(findeAlle(a1.baum, (n) => n.tag === "tr" && String(n.props.className || "").includes("mk-fenster-zeile"))).toHaveLength(0);

      const a2 = laufAussen.rendern(h(MP.Personenzeilen, {
        m: m1, e, personen: m1.personen.slice(0, 120), tage: TAGE_31, map, d0: D0, oeffneTag: noop, ym: YM, stunden: true,
      }));
      expect(a2.renders).toBe(60);
      expect(findeAlle(a2.baum, (n) => n.tag === "tr" && n.props.className === "row mk-person")).toHaveLength(120);
      expect(findeAlle(a2.baum, (n) => n.tag === "tr" && String(n.props.className || "").includes("mk-fenster-zeile"))).toHaveLength(0);
    } finally {
      laufAussen.aufr();
    }
  });

  it("reduziert die Erst-Render-Last einer 400-MA-Einheit (12.400 Zellen) gegenüber dem ungefensterten Voll-Render deutlich", () => {
    const m = baueGrossMandant(400);
    const e = m.einheiten[0];
    const map = Object.fromEntries(m.dienstarten.map((d) => [d.id, d]));

    const messeRender = (druck) => {
      const t0 = performance.now();
      const html = renderToStaticMarkup(h("table", null, h("tbody", null, h(MP.Personenzeilen, {
        m, e, personen: m.personen, tage: TAGE_31, map, d0: D0, oeffneTag: noop, ym: YM, stunden: true,
        ...(druck ? { druck: true } : {}),
      }))));
      const ms = performance.now() - t0;
      return { ms, laenge: html.length };
    };

    // Warmup: 2 gegenläufige Paare (AB / BA), damit V8-JIT & Inline-Caches für beide Pfade stabil sind
    for (let w = 0; w < 2; w += 1) {
      if (w % 2 === 0) {
        messeRender(false);
        messeRender(true);
      } else {
        messeRender(true);
        messeRender(false);
      }
    }

    // 7 alternierend gepaarte Läufe (AB / BA): neutralisiert GC-Übertrag und CPU-Frequenzdrift
    const paarFaktoren = [];
    for (let i = 0; i < 7; i += 1) {
      let gef;
      let voll;
      if (i % 2 === 0) {
        gef = messeRender(false);
        voll = messeRender(true);
      } else {
        voll = messeRender(true);
        gef = messeRender(false);
      }
      expect(gef.laenge).toBeGreaterThan(0);
      expect(voll.laenge).toBeGreaterThan(gef.laenge);
      paarFaktoren.push(voll.ms / Math.max(gef.ms, 1e-6));
    }

    const medFaktor = median(paarFaktoren);
    // 60 statt 400 Zeilen (= 15 % der DOM-Zellen) muss im gepaarten Median weiterhin mindestens 2,5× schneller sein als der 400-MA-Vollrender
    expect(medFaktor).toBeGreaterThan(2.5);
  }, 20000);

  it("hält Tastaturnavigation (raster.js) über die Fensterzeile hinweg frei von Fokus-Fallen und doppelten Fensterleisten im Monatsplan", () => {
    const m = baueGrossMandant(400);
    const e = m.einheiten[0];
    const map = Object.fromEntries(m.dienstarten.map((d) => [d.id, d]));

    const html = renderToStaticMarkup(
      h("table", { role: "grid" },
        h("tbody", null,
          h(MP.Personenzeilen, {
            m, e, personen: m.personen, tage: TAGE_31, map, d0: D0, oeffneTag: noop, ym: YM, stunden: false,
          }))),
    );
    const fensterTrMatch = html.match(/<tr class="noprint mk-fenster-zeile">[\s\S]*?<\/tr>/);
    expect(fensterTrMatch).not.toBeNull();
    expect(fensterTrMatch[0]).not.toContain("data-zelle");

    let fokusZiel = null;
    const macheZelle = (id) => {
      const z = {
        id,
        tabIndex: -1,
        focus() { fokusZiel = z; },
        closest(sel) { return sel === "[data-zelle]" ? z : sel === "tr" ? z._tr : z._table; },
      };
      return z;
    };
    const zPerson = macheZelle("person-letzte");
    const zBesetzung = macheZelle("besetzung-erste");
    const trPerson = {
      closest: (s) => (s === "table" ? tabelle : null),
      querySelector: (s) => (s === "[data-zelle]" ? zPerson : null),
      querySelectorAll: () => [zPerson],
    };
    const trFenster = {
      closest: (s) => (s === "table" ? tabelle : null),
      querySelector: () => null,
      querySelectorAll: () => [],
    };
    const trBesetzung = {
      closest: (s) => (s === "table" ? tabelle : null),
      querySelector: (s) => (s === "[data-zelle]" ? zBesetzung : null),
      querySelectorAll: () => [zBesetzung],
    };
    const tabelle = {
      querySelectorAll(sel) {
        if (sel === "tr") return [trPerson, trFenster, trBesetzung];
        if (sel === "[data-zelle]") return [zPerson, zBesetzung];
        return [];
      },
    };
    zPerson._tr = trPerson; zPerson._table = tabelle;
    zBesetzung._tr = trBesetzung; zBesetzung._table = tabelle;

    expect(zellenOrt(zPerson).zeilen).toEqual([trPerson, trBesetzung]);
    const verbraucht = rasterTaste({ key: "ArrowDown", target: zPerson, preventDefault() {} });
    expect(verbraucht).toBe(true);
    expect(fokusZiel).toBe(zBesetzung);
    expect(zBesetzung.tabIndex).toBe(0);
    expect(zPerson.tabIndex).toBe(-1);

    const sitz = { rolle: "leitung", mandant: m, person: { id: "admin", vorname: "A", nachname: "B", rolle: "leitung", bereich: "ALLE" } };
    const mpHtml = renderToStaticMarkup(h(Monatsplan, { sitz, ym: YM, setYm: noop, oeffneTag: noop, akt, schmal: false }));
    expect(mpHtml).not.toContain("mk-fenster-zeile");
  });
});

describe("Surge W30: docs/BETRIEBSHANDBUCH.md Default-Schaltertabelle Sync (PR #964 / W20 P2-3)", () => {
  it("dokumentiert CENTRIC_AUSFALLKETTE_AN=false in Prod-.env samt weiter zwingendem Betriebs-Opt-in mit freigabeRef und allen 13 geschlossenen Sperren", () => {
    const zeilen = lies("docs/BETRIEBSHANDBUCH.md").split("\n");
    const abschnittIdx = zeilen.findIndex((z) => z.startsWith("### Tatsächliche Default-Schaltertabelle"));
    expect(abschnittIdx).toBeGreaterThanOrEqual(0);
    const umfeld = zeilen.slice(abschnittIdx, abschnittIdx + 6).join("\n");
    expect(umfeld).toContain("Sämtliche 13 Rechts-, Kommerz-, Paket- und Upload-Sperren");
    expect(umfeld).not.toContain("Die 6 Rechts-/Kommerzsperren");
    expect(umfeld).not.toContain("sowie `AUSFALLKETTE_AN=false` bleiben unverändert geschlossen");
    expect(umfeld).not.toContain("CENTRIC_AUSFALLKETTE_AN=true");
    expect(umfeld).toContain("CENTRIC_AUSFALLKETTE_AN=false");
    expect(umfeld).toContain("freigabeRef");
    expect(umfeld).toContain("zustellpruefungOk: true");
  });
});
