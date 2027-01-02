// W-C08 (Crystal 1.6): Kalenderbasierte Jahresverschiebung im interaktiven Beispielplan
// der Website (website/quelle/demo.js). Läuft ohne Bundler/Playwright in node:vm gegen die
// echte eingebettete Quelle (identisch zum IIFE-Einbau in website/build.py).
import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import vm from "node:vm";

const WURZEL = resolve(import.meta.dirname, "..");
const DEMO_JS_PFAD = join(WURZEL, "website", "quelle", "demo.js");
const DEMO_QUELLE = readFileSync(DEMO_JS_PFAD, "utf8");
const ZYKLUS = [
  ...Array(5).fill("F"),
  ...Array(2).fill("-"),
  ...Array(5).fill("S"),
  ...Array(2).fill("-"),
  ...Array(5).fill("N"),
  ...Array(5).fill("-"),
];
const TAG = 86400000;

function isoVonMs(ms) {
  return new Date(ms).toISOString().slice(0, 10);
}

function ladeReineHelfer() {
  const kontext = vm.createContext({
    Date,
    Number,
    Math,
    String,
    RegExp,
    isFinite,
  });
  const skript = `(function () {\n"use strict";\n${DEMO_QUELLE}\n})();`;
  vm.runInContext(skript, kontext, { filename: "website/quelle/demo.js" });
  return kontext.CENTRIC_DEMO_PLAN;
}

function erstelleDemoUmgebung(startIso, jetztMs = Date.UTC(2026, 11, 29, 12, 0, 0)) {
  const klickListener = [];
  const bereichEl = { textContent: "" };
  const tabEl = { innerHTML: "" };
  const versteckte = [{ hidden: true }, { hidden: true }];

  const planEl = {
    getAttribute(name) {
      return name === "data-plan" ? startIso : null;
    },
    querySelectorAll(sel) {
      return sel === "[hidden]" ? versteckte : [];
    },
    contains(el) {
      return Boolean(el && el._inPlan);
    },
    addEventListener(typ, fn) {
      if (typ === "click") klickListener.push(fn);
    },
  };

  class FestesDatum extends Date {
    constructor(...args) {
      if (args.length === 0) super(jetztMs);
      else super(...args);
    }

    static now() {
      return jetztMs;
    }
  }

  const documentMock = {
    querySelector(sel) {
      return sel === "[data-plan]" ? planEl : null;
    },
    querySelectorAll() {
      return [];
    },
    getElementById(id) {
      if (id === "plan-tab") return tabEl;
      if (id === "plan-bereich") return bereichEl;
      return null;
    },
    createRange() {
      return {
        createContextualFragment() {
          return { firstChild: {} };
        },
      };
    },
  };

  const windowMock = {
    matchMedia() {
      return { matches: false, addEventListener() {} };
    },
    addEventListener() {},
  };

  const kontext = vm.createContext({
    document: documentMock,
    window: windowMock,
    Date: FestesDatum,
    Number,
    Math,
    String,
    Array,
    RegExp,
    isFinite,
  });

  const quelle = DEMO_QUELLE.replace("__ZYKLUS__", JSON.stringify(ZYKLUS));
  const skript = `(function () {\n"use strict";\n${quelle}\n})();`;
  vm.runInContext(skript, kontext, { filename: "website/quelle/demo.js" });

  function klicke(attrs) {
    const knopf = {
      _inPlan: true,
      hasAttribute(name) {
        return Object.prototype.hasOwnProperty.call(attrs, name);
      },
      getAttribute(name) {
        return Object.prototype.hasOwnProperty.call(attrs, name) ? attrs[name] : null;
      },
    };
    const ev = {
      target: {
        closest(sel) {
          return sel === "button" ? knopf : null;
        },
      },
    };
    for (const fn of klickListener) fn(ev);
  }

  return {
    tabEl,
    bereichEl,
    versteckte,
    helfer: kontext.CENTRIC_DEMO_PLAN,
    setzeJetzt(ms) {
      jetztMs = ms;
    },
    sprung(wert) {
      klicke({ "data-sprung": String(wert) });
    },
    woche(wert) {
      klicke({ "data-woche": String(wert) });
    },
  };
}

describe("W-C08: Beispielplan DOM-Integration (node:vm)", () => {
  it("kehrt von 28.12.2026 nach +10j und -10j exakt zur Ausgangswoche 28.12.2026 – 03.01.2027 zurück", () => {
    const env = erstelleDemoUmgebung("2026-12-28");
    env.sprung("jahreswechsel");
    const ausgangBereich = env.bereichEl.textContent;
    const ausgangTabelle = env.tabEl.innerHTML;
    expect(ausgangBereich).toBe("28. Dez. 2026 – 3. Jan. 2027");

    env.sprung("+10j");
    expect(env.bereichEl.textContent).toBe("22. – 28. Dezember 2036");

    env.sprung("-10j");
    expect(env.bereichEl.textContent).toBe("28. Dez. 2026 – 3. Jan. 2027");
    expect(env.bereichEl.textContent).not.toBe("21. – 27. Dezember 2026");
    expect(env.tabEl.innerHTML).toBe(ausgangTabelle);
    expect(env.versteckte.every((e) => e.hidden === false)).toBe(true);
  });

  it("liefert für Legacy-Token 3650 und -3650 denselben exakten Roundtrip ohne Tagesdrift", () => {
    const env = erstelleDemoUmgebung("2026-12-28");
    env.sprung("jahreswechsel");
    const ausgangTabelle = env.tabEl.innerHTML;

    env.sprung("3650");
    expect(env.bereichEl.textContent).toBe("22. – 28. Dezember 2036");

    env.sprung("-3650");
    expect(env.bereichEl.textContent).toBe("28. Dez. 2026 – 3. Jan. 2027");
    expect(env.tabEl.innerHTML).toBe(ausgangTabelle);

    // Gemischte Token: Legacy + neue Schreibweise müssen sich exakt aufheben.
    env.sprung("3650");
    env.sprung("-10j");
    expect(env.bereichEl.textContent).toBe("28. Dez. 2026 – 3. Jan. 2027");

    env.sprung("-3650");
    env.sprung("+10j");
    expect(env.bereichEl.textContent).toBe("28. Dez. 2026 – 3. Jan. 2027");
  });

  it("führt Mehrfachsprünge (+10j, +10j, -10j, -10j) exakt zum Ausgangspunkt zurück", () => {
    const env = erstelleDemoUmgebung("2026-12-28");
    env.sprung("jahreswechsel");
    const ausgangTabelle = env.tabEl.innerHTML;

    env.sprung("+10j");
    expect(env.bereichEl.textContent).toBe("22. – 28. Dezember 2036");
    env.sprung("+10j");
    expect(env.bereichEl.textContent).toBe("24. – 30. Dezember 2046");
    env.sprung("-10j");
    expect(env.bereichEl.textContent).toBe("22. – 28. Dezember 2036");
    env.sprung("-10j");
    expect(env.bereichEl.textContent).toBe("28. Dez. 2026 – 3. Jan. 2027");
    expect(env.tabEl.innerHTML).toBe(ausgangTabelle);
  });

  it("behandelt Schaltjahr-Anker 29.02.2028 bei +10j und -10j exakt ohne Ankerdrift", () => {
    const env = erstelleDemoUmgebung("2028-02-29");
    env.sprung("0");
    const ausgangBereich = env.bereichEl.textContent;
    const ausgangTabelle = env.tabEl.innerHTML;
    expect(ausgangBereich).toBe("28. Feb. – 5. März 2028");

    env.sprung("+10j");
    expect(env.bereichEl.textContent).toBe("22. – 28. Februar 2038");

    env.sprung("-10j");
    expect(env.bereichEl.textContent).toBe("28. Feb. – 5. März 2028");
    expect(env.tabEl.innerHTML).toBe(ausgangTabelle);
  });

  it("unterstützt +4w / -4w sowie Legacy 28 / -28 und data-woche", () => {
    const env = erstelleDemoUmgebung("2026-12-28");
    env.sprung("+4w");
    expect(env.bereichEl.textContent).toBe("25. – 31. Januar 2027");
    env.sprung("-4w");
    expect(env.bereichEl.textContent).toBe("28. Dez. 2026 – 3. Jan. 2027");

    env.sprung("28");
    expect(env.bereichEl.textContent).toBe("25. – 31. Januar 2027");
    env.sprung("-28");
    expect(env.bereichEl.textContent).toBe("28. Dez. 2026 – 3. Jan. 2027");

    env.woche("1");
    expect(env.bereichEl.textContent).toBe("4. – 10. Januar 2027");
    env.woche("-1");
    expect(env.bereichEl.textContent).toBe("28. Dez. 2026 – 3. Jan. 2027");
  });

  it("setzt bei jahreswechsel und heute den Anker sauber zurück", () => {
    const env = erstelleDemoUmgebung("2028-02-29", Date.UTC(2027, 5, 16, 9, 30, 0));
    env.sprung("+10j");
    env.sprung("jahreswechsel");
    expect(env.bereichEl.textContent).toBe("28. Dez. 2026 – 3. Jan. 2027");
    env.sprung("+10j");
    env.sprung("-10j");
    expect(env.bereichEl.textContent).toBe("28. Dez. 2026 – 3. Jan. 2027");

    env.sprung("+10j");
    env.sprung("heute");
    expect(env.bereichEl.textContent).toBe("14. – 20. Juni 2027");
    env.sprung("+10j");
    expect(env.bereichEl.textContent).toBe("15. – 21. Juni 2037");
    env.sprung("-10j");
    expect(env.bereichEl.textContent).toBe("14. – 20. Juni 2027");
  });

  it("behält für sonstige ganze Zahlen den Tagessprung-Rückfall und weist ungültige Token fail-closed ab", () => {
    const env = erstelleDemoUmgebung("2026-12-28");
    env.sprung("10");
    expect(env.bereichEl.textContent).toBe("4. – 10. Januar 2027");
    env.sprung("-7");
    expect(env.bereichEl.textContent).toBe("28. Dez. 2026 – 3. Jan. 2027");
    env.sprung("3");
    expect(env.bereichEl.textContent).toBe("28. Dez. 2026 – 3. Jan. 2027");

    env.sprung("ungueltig");
    expect(env.bereichEl.textContent).toBe("28. Dez. 2026 – 3. Jan. 2027");
    env.sprung("");
    expect(env.bereichEl.textContent).toBe("28. Dez. 2026 – 3. Jan. 2027");
    env.sprung("1.5");
    expect(env.bereichEl.textContent).toBe("28. Dez. 2026 – 3. Jan. 2027");
    env.sprung("999999j");
    expect(env.bereichEl.textContent).toBe("28. Dez. 2026 – 3. Jan. 2027");
    env.woche("abc");
    expect(env.bereichEl.textContent).toBe("28. Dez. 2026 – 3. Jan. 2027");
    env.woche("");
    expect(env.bereichEl.textContent).toBe("28. Dez. 2026 – 3. Jan. 2027");
  });

  it("behält die bestehende Rotationslogik unverändert (6 Gruppen, 24-Tage-Zyklus, Versatz 4)", () => {
    const env = erstelleDemoUmgebung("2026-12-28");
    env.sprung("jahreswechsel");
    const html = env.tabEl.innerHTML;
    expect(html).toContain("Gruppe 1");
    expect(html).toContain("Gruppe 6");
    // 28.12.2026 ist 361 Tage nach 01.01.2026 -> 361 % 24 = 1 -> ZYKLUS[1] = "F".
    expect(html).toContain('<tr><th scope="row"><i class="g g1"></i>Gruppe 1</th><td><span class="chip sF"');
    // Gruppe 2: (361 - 4) % 24 = 21 -> ZYKLUS[21] = "-".
    expect(html).toContain('<tr><th scope="row"><i class="g g2"></i>Gruppe 2</th><td><span class="chip s-"');
  });
});

describe("W-C08: Reine Kalender-Helfer ohne DOM (CENTRIC_DEMO_PLAN)", () => {
  it("lässt sich ohne document/window laden und bietet reine Helfer ohne Konsolenrauschen", () => {
    const h = ladeReineHelfer();
    expect(h).toBeTruthy();
    expect(typeof h.parseSprung).toBe("function");
    expect(typeof h.verschiebeKalenderJahr).toBe("function");
    expect(typeof h.erstelleZustand).toBe("function");
    expect(typeof h.wendeSprungAn).toBe("function");
    expect(typeof h.wendeWocheAn).toBe("function");
    expect(typeof h.parseIsoDatum).toBe("function");

    expect(DEMO_QUELLE).not.toMatch(/\bconsole\./);
    expect(DEMO_QUELLE).not.toMatch(/\b(export|import)\s+/);
    expect(DEMO_QUELLE).not.toMatch(/\b(setTimeout|setInterval|requestAnimationFrame|requestIdleCallback)\b/);
    expect(DEMO_QUELLE).not.toMatch(/localStorage|sessionStorage|cookie|indexedDB/);
  });

  it("parst alle neuen Token, Legacy-Offsets, ganze Zahlen und weist ungültige Eingaben ab", () => {
    const h = ladeReineHelfer();
    expect(h.parseSprung("-10j")).toEqual({ art: "jahr", wert: -10 });
    expect(h.parseSprung("+10j")).toEqual({ art: "jahr", wert: 10 });
    expect(h.parseSprung("-3650")).toEqual({ art: "jahr", wert: -10 });
    expect(h.parseSprung("3650")).toEqual({ art: "jahr", wert: 10 });
    expect(h.parseSprung("+3650")).toEqual({ art: "jahr", wert: 10 });
    expect(h.parseSprung("-4w")).toEqual({ art: "tag", wert: -28 });
    expect(h.parseSprung("+4w")).toEqual({ art: "tag", wert: 28 });
    expect(h.parseSprung("-28")).toEqual({ art: "tag", wert: -28 });
    expect(h.parseSprung("28")).toEqual({ art: "tag", wert: 28 });
    expect(h.parseSprung("jahreswechsel")).toEqual({ art: "jahreswechsel" });
    expect(h.parseSprung("heute")).toEqual({ art: "heute" });
    expect(h.parseSprung("14")).toEqual({ art: "tag", wert: 14 });
    expect(h.parseSprung("-7")).toEqual({ art: "tag", wert: -7 });
    expect(h.parseSprung("0")).toEqual({ art: "tag", wert: 0 });
    expect(h.parseSprung("365")).toEqual({ art: "tag", wert: 365 });
    expect(h.parseSprung("-365")).toEqual({ art: "tag", wert: -365 });
    expect(h.parseSprung("  +10J  ")).toEqual({ art: "jahr", wert: 10 });

    for (const schlecht of ["", "abc", "1.5", "NaN", "Infinity", "10x", null, undefined]) {
      expect(h.parseSprung(schlecht), String(schlecht)).toBeNull();
    }
  });

  it("prüft Schaltjahre inkl. Jahrhundertregel (2100 kein Schaltjahr, 2000/2032 Schaltjahr) und Immutabilität", () => {
    const h = ladeReineHelfer();
    const schalt = { jahr: 2028, monat: 1, tag: 29 };
    expect(h.verschiebeKalenderJahr(schalt, 10)).toEqual({ jahr: 2038, monat: 1, tag: 28 });
    expect(h.verschiebeKalenderJahr(schalt, 4)).toEqual({ jahr: 2032, monat: 1, tag: 29 });
    expect(h.verschiebeKalenderJahr(schalt, 72)).toEqual({ jahr: 2100, monat: 1, tag: 28 });
    expect(h.verschiebeKalenderJahr(schalt, -28)).toEqual({ jahr: 2000, monat: 1, tag: 29 });
    expect(h.verschiebeKalenderJahr(schalt, 0)).toEqual({ jahr: 2028, monat: 1, tag: 29 });
    expect(h.verschiebeKalenderJahr(schalt, -3000)).toBeNull();
    expect(h.verschiebeKalenderJahr(schalt, 8000)).toBeNull();
    expect(schalt).toEqual({ jahr: 2028, monat: 1, tag: 29 });

    expect(h.parseIsoDatum("2028-02-29")).toEqual({ jahr: 2028, monat: 1, tag: 29 });
    expect(h.parseIsoDatum("2027-02-29")).toBeNull();
    expect(h.parseIsoDatum("2026-13-01")).toBeNull();
    expect(h.parseIsoDatum("28.12.2026")).toBeNull();
  });

  it("hält ankerDatum über +10j, -10j, Schaltjahre und gemischte Wochen-/Tagessprünge stabil", () => {
    const h = ladeReineHelfer();

    // 29.02.2028 -> +10j -> +4w -> -4w -> -10j bewahrt ankerDatum exakt.
    const z0 = h.erstelleZustand(h.parseIsoDatum("2028-02-29"));
    expect(z0.ankerDatum).toEqual({ jahr: 2028, monat: 1, tag: 29 });
    expect(isoVonMs(z0.start)).toBe("2028-02-28");

    const z1 = h.wendeSprungAn(z0, "+10j");
    expect(z1.ankerDatum).toEqual({ jahr: 2028, monat: 1, tag: 29 });
    expect(z1.jahrVersatz).toBe(10);
    expect(isoVonMs(z1.start)).toBe("2038-02-22");

    const z2 = h.wendeSprungAn(z1, "+4w");
    expect(isoVonMs(z2.start)).toBe("2038-03-22");

    const z3 = h.wendeSprungAn(z2, "-4w");
    expect(isoVonMs(z3.start)).toBe("2038-02-22");

    const z4 = h.wendeSprungAn(z3, "-10j");
    expect(z4.ankerDatum).toEqual({ jahr: 2028, monat: 1, tag: 29 });
    expect(z4.jahrVersatz).toBe(0);
    expect(z4.tagVersatz).toBe(0);
    expect(isoVonMs(z4.start)).toBe("2028-02-28");

    // Immutabilität des Ausgangszustands prüfen.
    expect(z0.jahrVersatz).toBe(0);
    expect(z0.tagVersatz).toBe(0);

    // Nach +2j von 25.02.2028 schiebt +1 Woche genau 7 Tage weiter.
    const w0 = h.erstelleZustand(h.parseIsoDatum("2028-02-25"));
    const w1 = h.wendeSprungAn(w0, "+2j");
    expect(isoVonMs(w1.start)).toBe("2030-02-25");
    const w2 = h.wendeWocheAn(w1, 1);
    expect(w2.start - w1.start).toBe(7 * TAG);
    expect(isoVonMs(w2.start)).toBe("2030-03-04");

    // heute am Schalttag 29.02.2028 setzt ankerDatum exakt auf 29.02.2028.
    const heuteZ = h.wendeSprungAn(z1, "heute", Date.UTC(2028, 1, 29, 8, 15, 0));
    expect(heuteZ.ankerDatum).toEqual({ jahr: 2028, monat: 1, tag: 29 });
    expect(heuteZ.jahrVersatz).toBe(0);
    expect(heuteZ.tagVersatz).toBe(0);
    expect(isoVonMs(heuteZ.start)).toBe("2028-02-28");
  });

  it("liefert für 28.12.2026 im Rückwärts-Erst-Roundtrip (-10j, +10j) exakt 28.12.2026", () => {
    const h = ladeReineHelfer();
    const z0 = h.erstelleZustand(h.parseIsoDatum("2026-12-28"));
    const z1 = h.wendeSprungAn(z0, "-10j");
    expect(isoVonMs(z1.start)).toBe("2016-12-26");
    const z2 = h.wendeSprungAn(z1, "+10j");
    expect(isoVonMs(z2.start)).toBe("2026-12-28");
  });
});
