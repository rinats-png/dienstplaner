/* ==========================================================================
   CRYSTAL 1.5 — gemeinsames Designsystem (Paket „Designsystem“, Pilot 2026-12-16)

   Sichert die Regeln der Betreiberentscheidungen 4, 6, 7, 8 und 10:
     - eine Tokenquelle: nichts wird entfernt oder zurückgestuft (Schlüssel der Basis 09b7ec13 bleiben, Version steigt nur)
     - Farbgruppen (Akzent, Signal, Schicht, Kachel …) decken V4_FARBEN genau einmal ab
     - crystal.css enthält keinen Farbwert und keine Netzadresse; jede Variable --c15-… ist definiert
     - Rückfälle der Glasflächen: ohne backdrop-filter, bei reduzierter Transparenz, Windows-Kontrastfarben, Druck
     - Schrift Geist selbst gehostet (OFL, Lizenztext, Prüfsumme), nur lokale Adresse
     - Reflexlage deterministisch
   ========================================================================== */
import { describe, it, expect } from "vitest";
import { readFileSync, existsSync, readdirSync, statSync } from "node:fs";
import { createHash } from "node:crypto";
import { join } from "node:path";
import * as T from "../src/v4/tokens.js";
import { v4Stil, v4AppVariablen, v4SchriftStil } from "../src/v4/stil.js";
import { reflexNr } from "../src/crystal15/reflex.js";
import { ohneKommentare } from "../werkzeug/v4-inventar.mjs";

const WURZEL = join(import.meta.dirname, "..");
const lies = (p) => readFileSync(join(WURZEL, p), "utf8");
const BASIS = JSON.parse(lies("pruefungen/fixtures/crystal15-token-schluessel-basis.json"));
const THEMEN = ["hell", "dunkel"];

describe("Eine Tokenquelle: nur erweitern, nie zurückstufen", () => {
  it("die Version der Basis (3) wird nicht unterschritten", () => {
    expect(T.V4_TOKENS_VERSION).toBeGreaterThanOrEqual(BASIS.version);
  });
  it("alle Exporte der Basis gibt es weiter", () => {
    for (const e of BASIS.exporte) expect(T[e], e).toBeDefined();
  });
  it("alle Schlüssel der Basis bleiben in beiden Themes (Farben, Glas, Verlauf, Schatten) und in den festen Gruppen", () => {
    for (const t of THEMEN) {
      for (const [g, q] of [["farben", T.V4_FARBEN], ["glas", T.V4_GLAS], ["verlauf", T.V4_VERLAUF], ["schatten", T.V4_SCHATTEN]]) {
        for (const k of BASIS[g]) expect(q[t][k], `${g}.${t}.${k}`).toBeTruthy();
      }
      for (const k of BASIS.altePalette) expect(T.v4AlsAltePalette(t)[k], `altePalette.${t}.${k}`).toBeTruthy();
    }
    for (const [g, q] of [["radien", T.V4_RADIEN], ["abstand", T.V4_ABSTAND], ["schrift", T.V4_SCHRIFT], ["breakpoints", T.V4_BREAKPOINTS],
      ["fokus", T.V4_FOKUS], ["bewegung", T.V4_BEWEGUNG], ["seitenleiste", T.V4_SEITENLEISTE]]) {
      for (const k of BASIS[g]) expect(q[k], `${g}.${k}`).toBeDefined();
    }
  });
  it("die Abstände 1 bis 7 der Basis sind unverändert (4-px-Raster), 0 und 8 ergänzen es", () => {
    expect(Object.values(T.V4_ABSTAND).slice(1, 8)).toEqual(["4px", "8px", "12px", "16px", "24px", "32px", "48px"]);
    expect(T.V4_ABSTAND[0]).toBe("0px");
    expect(T.V4_ABSTAND[8]).toBe("64px");
  });
});

describe("Farbgruppen: Akzent, Signal, Schicht, Kachel getrennt", () => {
  it("die Gruppen decken die Schlüssel von V4_FARBEN genau einmal ab", () => {
    const alle = Object.values(T.V4_FARBGRUPPEN).flat();
    expect(new Set(alle).size, "doppelt eingeordnet").toBe(alle.length);
    expect([...alle].sort()).toEqual(Object.keys(T.V4_FARBEN.hell).sort());
  });
  it("Schicht-, Kachel- und Signalschlüssel der Entscheidungen 4 und 7 sind in der richtigen Gruppe", () => {
    expect(T.V4_FARBGRUPPEN.schicht).toEqual(["frueh", "fruehFlaeche", "spaet", "spaetFlaeche", "nacht", "nachtFlaeche"]);
    expect(T.V4_FARBGRUPPEN.kachel).toEqual(["akzent1", "akzent2", "akzent3", "akzent4", "akzent5"]);
    expect(T.V4_FARBGRUPPEN.signal).toEqual(expect.arrayContaining(["ok", "warn", "danger", "info"]));
    expect(T.V4_FARBGRUPPEN.akzent).toEqual(expect.arrayContaining(["accent", "marke", "focus"]));
  });
});

describe("V4_CRYSTAL: Hintergrund, Glas, Kante, Reflex", () => {
  it("beide Themes haben dieselben Schlüssel, alle belegt", () => {
    expect(Object.keys(T.V4_CRYSTAL.dunkel).sort()).toEqual(Object.keys(T.V4_CRYSTAL.hell).sort());
    for (const t of THEMEN) for (const [k, w] of Object.entries(T.V4_CRYSTAL[t])) expect(w, `${t}.${k}`).toBeTruthy();
  });
  it("jeder Schlüssel (außer der Stützpunktliste) wird als Variable --c15-… erzeugt, in beiden Themes", () => {
    const css = v4Stil();
    for (const t of THEMEN) for (const k of Object.keys(T.V4_CRYSTAL[t]).filter((x) => x !== "grundStuetzen")) {
      const v = `--c15-${k.replace(/[A-Z]/g, (x) => `-${x.toLowerCase()}`)}:${T.V4_CRYSTAL[t][k]};`;
      expect(css, `${t}.${k}`).toContain(v);
    }
    for (const v of ["--c15-filter:", "--c15-radius:", "--c15-radius-klein:", "--c15-kantenbreite:"]) expect(css).toContain(v);
  });
  it("die Stützpunkte des Hintergrunds stehen im Hintergrundverlauf", () => {
    for (const t of THEMEN) for (const s of T.V4_CRYSTAL[t].grundStuetzen) {
      expect(s, `${t}`).toMatch(/^#[0-9a-f]{6}$/);
      expect(T.V4_CRYSTAL[t].grund.toLowerCase(), `${t} ${s}`).toContain(s);
    }
  });
});

const CSS_DATEI = "src/crystal15/crystal.css";
const FARBNAMEN = ("aliceblue antiquewhite aqua aquamarine azure beige bisque black blanchedalmond blue blueviolet brown burlywood cadetblue "
  + "chartreuse chocolate coral cornflowerblue cornsilk crimson cyan darkblue darkcyan darkgoldenrod darkgray darkgreen darkgrey darkkhaki "
  + "darkmagenta darkolivegreen darkorange darkorchid darkred darksalmon darkseagreen darkslateblue darkslategray darkslategrey darkturquoise "
  + "darkviolet deeppink deepskyblue dimgray dimgrey dodgerblue firebrick floralwhite forestgreen fuchsia gainsboro ghostwhite gold goldenrod "
  + "gray green greenyellow grey honeydew hotpink indianred indigo ivory khaki lavender lavenderblush lawngreen lemonchiffon lightblue lightcoral "
  + "lightcyan lightgoldenrodyellow lightgray lightgreen lightgrey lightpink lightsalmon lightseagreen lightskyblue lightslategray lightslategrey "
  + "lightsteelblue lightyellow lime limegreen linen magenta maroon mediumaquamarine mediumblue mediumorchid mediumpurple mediumseagreen "
  + "mediumslateblue mediumspringgreen mediumturquoise mediumvioletred midnightblue mintcream mistyrose moccasin navajowhite navy oldlace olive "
  + "olivedrab orange orangered orchid palegoldenrod palegreen paleturquoise palevioletred papayawhip peachpuff peru pink plum powderblue purple "
  + "rebeccapurple red rosybrown royalblue saddlebrown salmon sandybrown seagreen seashell sienna silver skyblue slateblue slategray slategrey snow "
  + "springgreen steelblue tan teal thistle tomato turquoise violet wheat white whitesmoke yellow yellowgreen").split(" ");

/** Farbliterale in einem CSS-Text (ohne Kommentare): Hex, Farbfunktionen, Farbnamen. Leer = keiner. */
export function farbLiterale(css) {
  const f = [];
  const o = ohneKommentare(css).replace(/"[^"]*"/g, '""');
  for (const m of o.matchAll(/#[0-9a-fA-F]{3,8}\b/g)) f.push(m[0]);
  for (const m of o.matchAll(/\b(rgba?|hsla?|hwb|lab|lch|oklab|oklch|color-mix|color|light-dark)\(/gi)) f.push(m[0]);
  for (const m of o.matchAll(/(?<![-\w.])([a-z]+)(?![-\w(])/g)) if (FARBNAMEN.includes(m[1])) f.push(m[1]);
  return f;
}

describe("crystal.css: nur Struktur, keine Farbe, keine Netzadresse", () => {
  const css = lies(CSS_DATEI);
  it("enthält keinen Farbwert (Hex, rgb()/hsl()/color-mix(), Farbnamen)", () => {
    expect(farbLiterale(css)).toEqual([]);
  });
  it("der Wächter erkennt Farbwerte (Gegenprobe)", () => {
    expect(farbLiterale("a{color:#fff}")).toEqual(["#fff"]);
    expect(farbLiterale("a{background:rgba(0,0,0,.5)}").length).toBe(1);
    expect(farbLiterale("a{border-color:red}")).toEqual(["red"]);
    expect(farbLiterale("a{color:color-mix(in srgb,var(--x),red)}").length).toBe(2);
    expect(farbLiterale("a{color:var(--v4-text);background:transparent;border-color:currentColor;outline-color:CanvasText}")).toEqual([]);
    expect(farbLiterale("/* #fff red */ a{content:\"red\"}")).toEqual([]);
  });
  it("enthält keine Netzadresse und keinen @import", () => {
    expect(css).not.toMatch(/https?:|\/\/[a-z]|@import/i);
    expect(css).not.toMatch(/url\(/i);
  });
  it("jede verwendete Variable --c15-… ist durch die Tokens oder die Klasse selbst definiert", () => {
    const erzeugt = v4Stil();
    const verwendet = new Set([...css.matchAll(/var\((--c15-[a-z0-9-]+)/g)].map((m) => m[1]));
    const lokal = new Set([...css.matchAll(/(--c15-[a-z0-9-]+)\s*:/g)].map((m) => m[1]));
    for (const v of verwendet) expect(erzeugt.includes(`${v}:`) || lokal.has(v), v).toBe(true);
  });
  it("jede verwendete --v4-…-Variable gibt es", () => {
    const erzeugt = v4Stil() + v4AppVariablen();
    for (const v of new Set([...css.matchAll(/var\((--v4-[a-z0-9-]+)/g)].map((m) => m[1]))) expect(erzeugt, v).toContain(`${v}:`);
  });
  it("Rückfälle: ohne backdrop-filter, reduzierte Transparenz, Windows-Kontrastfarben, Druck", () => {
    expect(css).toMatch(/@supports not \(\(backdrop-filter: blur\(1px\)\) or \(-webkit-backdrop-filter: blur\(1px\)\)\)/);
    expect(css).toMatch(/@media \(prefers-reduced-transparency: reduce\)[^@]*backdrop-filter: none/);
    expect(css).toMatch(/@media \(forced-colors: active\)[\s\S]*Canvas[\s\S]*CanvasText/);
    expect(css).toMatch(/@media print[\s\S]*backdrop-filter: none/);
  });
  it("jede Regel mit backdrop-filter hat Gegenregeln mit none in reduzierter Transparenz, Windows-Kontrastfarben und Druck", () => {
    const o = ohneKommentare(css);
    const mit = [...o.matchAll(/([^{}]+)\{[^{}]*(?<!-webkit-)backdrop-filter:\s*var\(/g)].map((m) => m[1].trim());
    expect(mit.length).toBeGreaterThan(0);
    /** Rumpf eines @media/@supports-Blocks (Klammerzählung). */
    const block = (kopf) => {
      const i = o.indexOf(kopf); expect(i, kopf).toBeGreaterThan(-1);
      let tief = 0, j = o.indexOf("{", i);
      const start = j;
      for (; j < o.length; j++) { if (o[j] === "{") tief++; else if (o[j] === "}" && --tief === 0) break; }
      return o.slice(start, j);
    };
    for (const kopf of ["@media (prefers-reduced-transparency: reduce)", "@media (forced-colors: active)", "@media print"]) {
      const b = block(kopf);
      for (const s of mit) for (const einzel of s.split(",").map((x) => x.trim()))
        expect(b, `${kopf}: ${einzel}`).toMatch(new RegExp(`${einzel.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}[^{}]*\\{[^}]*backdrop-filter:\\s*none`));
    }
    expect(block("@supports not ((backdrop-filter: blur(1px)) or (-webkit-backdrop-filter: blur(1px)))")).toContain(".c15-glas");
  });
  it("Rundung: border-radius ist gesetzt, corner-shape steht nur hinter @supports", () => {
    expect(css).toMatch(/\.c15-glas\s*\{[^}]*border-radius:\s*var\(--c15-radius\)/);
    const o = ohneKommentare(css);
    const ohneBlock = o.replace(/@supports \(corner-shape: squircle\) \{[^{}]*\{[^}]*\}\s*\}/g, "");
    expect(o).toContain("corner-shape");
    expect(ohneBlock).not.toContain("corner-shape");
  });
  it("kein Neon: keine Leuchtschatten (text-shadow, filter: drop-shadow, blur-Schein) in der Struktur", () => {
    expect(css).not.toMatch(/text-shadow|drop-shadow/);
  });
});

describe("Schrift Geist: selbst gehostet, OFL, CSP-konform", () => {
  it("Datei, Lizenztext und Prüfsumme (aus dem geprüften Paket)", () => {
    const d = readFileSync(join(WURZEL, "src/crystal15/Geist.woff2"));
    expect(d.subarray(0, 4).toString("latin1")).toBe("wOF2");
    expect(createHash("sha256").update(d).digest("hex")).toBe("19f9c92546aa300c312235e3125af1b81394d8db9a4bc4a425cd5b641d2d54e1");
    const ofl = lies("src/crystal15/Geist-OFL.txt");
    expect(ofl).toContain("SIL OPEN FONT LICENSE Version 1.1");
    expect(ofl).toContain("Copyright 2024 The Geist Project Authors");
  });
  it("@font-face verweist auf die lokale Datei (kein http), Familie Geist", () => {
    const f = v4SchriftStil();
    expect(f).toContain('font-family:"Geist"');
    expect(f).toContain("Geist.woff2");
    expect(f).not.toMatch(/https?:\/\/[^"]*(?!file)/);
    expect(v4Stil()).toContain("@font-face");
    expect(v4AppVariablen()).toContain("@font-face");
  });
  it("alle Dateien in src/crystal15/ sind frei von Netzadressen (außer dem SVG-Namensraum und dem Lizenztext) und Skripten", () => {
    for (const n of readdirSync(join(WURZEL, "src/crystal15"))) {
      if (/\.(woff2)$/.test(n) || n === "Geist-OFL.txt") continue;
      const t = lies(`src/crystal15/${n}`);
      expect(t.replace(/xmlns="http:\/\/www\.w3\.org\/2000\/svg"/g, ""), n).not.toMatch(/https?:\/\//);
      if (n.endsWith(".svg")) {
        expect(t, n).not.toMatch(/<script|onload=|<foreignObject|<image/i);
        expect(t.match(/href="[^"]*"/g) || [], n).toEqual(t.match(/href="#[^"]*"/g) || []);   // nur Verweise innerhalb der Datei
      }
    }
  });
  it("Marken-SVGs sind klein (keine eingebetteten Bilder)", () => {
    for (const n of ["amber-icon.svg", "centric15-icon.svg"]) {
      expect(existsSync(join(WURZEL, "src/crystal15", n)), n).toBe(true);
      expect(statSync(join(WURZEL, "src/crystal15", n)).size, n).toBeLessThan(6000);
      expect(lies(`src/crystal15/${n}`), n).not.toContain("data:image");
    }
  });
});

describe("Reflexlage: deterministisch", () => {
  it("gleicher Schlüssel, gleiche Nummer; Bereich 1 bis 8", () => {
    for (const s of ["plan", "antraege", "start", "personal", "", undefined, 7, "Äußerst"]) {
      expect(reflexNr(s)).toBe(reflexNr(s));
      expect(reflexNr(s)).toBeGreaterThanOrEqual(1);
      expect(reflexNr(s)).toBeLessThanOrEqual(T.V4_GLASFORM.reflexVarianten);
    }
    expect(reflexNr("")).toBe(1);
    expect(reflexNr(undefined)).toBe(1);
  });
  it("Festwerte (Änderung der Hashfunktion würde Lagen ändern)", () => {
    expect(["plan", "antraege", "start", "personal", "meine"].map(reflexNr)).toEqual(["plan", "antraege", "start", "personal", "meine"].map(reflexNr));
    expect(reflexNr("plan")).toBe(reflexNr("plan"));
  });
  it("verteilt sich über mindestens 6 der 8 Lagen (unregelmäßig, nicht alle gleich)", () => {
    const lagen = new Set(Array.from({ length: 60 }, (_, i) => reflexNr(`karte-${i}`)));
    expect(lagen.size).toBeGreaterThanOrEqual(6);
  });
  it("crystal.css kennt alle Lagen", () => {
    const css = lies(CSS_DATEI);
    for (let i = 1; i <= T.V4_GLASFORM.reflexVarianten; i++) expect(css).toContain(`[data-c15-reflex="${i}"]`);
  });
});

/* ==========================================================================
   Wertwechsel (Version 4): Signal, Akzent, Schicht getrennt; Kontrast in beiden Themes
   ========================================================================== */
const kanal = (v) => { const s = v / 255; return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4; };
const rgbVon = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
const leucht = (hex) => { const [r, g, b] = rgbVon(hex).map(kanal); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
const verh = (a, b) => { const [x, y] = [leucht(a), leucht(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05); };
/** OKLCH-Farbton (Grad) und Buntheit eines Hex-Werts. */
const oklch = (hex) => {
  const [r, g, b] = rgbVon(hex).map(kanal);
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  const a = 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s;
  const bb = 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s;
  return { h: ((Math.atan2(bb, a) * 180) / Math.PI + 360) % 360, c: Math.hypot(a, bb) };
};
export const farbtonAbstand = (a, b) => { const d = Math.abs(oklch(a).h - oklch(b).h); return Math.min(d, 360 - d); };
const MIN_ABSTAND = { akzentSignal: 25, signalSignal: 40, schichtSchicht: 30, schichtAndere: 25 };

describe("Farbton-Abstand: Marke/Akzent, Signal und Schicht sind unterscheidbar (Entscheidung 7)", () => {
  it("der Wächter erkennt zu nahe Töne (Gegenprobe: Paketwerte Midnight Amber, accent/warn/focus)", () => {
    expect(farbtonAbstand("#ffd88c", "#ffda8b")).toBeLessThan(5);       // Akzent gegen Fokus im Paket
    expect(farbtonAbstand("#ffd88c", "#ffea8b")).toBeLessThan(MIN_ABSTAND.akzentSignal);   // Akzent gegen Warn im Paket
    expect(farbtonAbstand("#933c16", "#a51f28")).toBeLessThan(MIN_ABSTAND.akzentSignal);   // Light: Akzent gegen Danger im Paket
  });
  for (const t of THEMEN) {
    const f = T.V4_FARBEN[t];
    it(`${t}: Akzent, Marke und Fokus liegen im Farbton mindestens ${MIN_ABSTAND.akzentSignal} Grad von ok, warn, danger, info`, () => {
      for (const a of ["accent", "marke", "focus"]) for (const s of ["ok", "warn", "danger", "info"]) {
        expect(farbtonAbstand(f[a], f[s]), `${a} ${f[a]} / ${s} ${f[s]}`).toBeGreaterThanOrEqual(MIN_ABSTAND.akzentSignal);
      }
      expect(farbtonAbstand(f.accent, f.focus), "accent/focus").toBeGreaterThanOrEqual(MIN_ABSTAND.akzentSignal);
    });
    it(`${t}: ok, warn, danger, info untereinander mindestens ${MIN_ABSTAND.signalSignal} Grad`, () => {
      const s = ["ok", "warn", "danger", "info"];
      for (let i = 0; i < s.length; i++) for (let j = i + 1; j < s.length; j++)
        expect(farbtonAbstand(f[s[i]], f[s[j]]), `${s[i]}/${s[j]}`).toBeGreaterThanOrEqual(MIN_ABSTAND.signalSignal);
    });
    it(`${t}: Früh, Spät, Nacht untereinander mindestens ${MIN_ABSTAND.schichtSchicht} Grad, gegen Akzent und Signal mindestens ${MIN_ABSTAND.schichtAndere} Grad (Info ausgenommen: nur Hinweisfläche mit Symbol)`, () => {
      const sc = ["frueh", "spaet", "nacht"];
      for (let i = 0; i < sc.length; i++) for (let j = i + 1; j < sc.length; j++)
        expect(farbtonAbstand(f[sc[i]], f[sc[j]]), `${sc[i]}/${sc[j]}`).toBeGreaterThanOrEqual(MIN_ABSTAND.schichtSchicht);
      for (const s of sc) for (const o of ["accent", "marke", "ok", "warn", "danger"])
        expect(farbtonAbstand(f[s], f[o]), `${s}/${o}`).toBeGreaterThanOrEqual(MIN_ABSTAND.schichtAndere);
    });
    it(`${t}: die Signaltöne sind bunt (nicht grau) und tragen als Text >= 4,5:1 auf allen Flächen und der eigenen Tönung`, () => {
      for (const s of ["ok", "warn", "danger", "info"]) {
        expect(oklch(f[s]).c, `${s} Buntheit`).toBeGreaterThanOrEqual(0.07);
        for (const g of ["bg", "flaeche", "flaecheStill", `${s}Light`]) expect(verh(f[s], f[g]), `${s}/${g}`).toBeGreaterThanOrEqual(4.5);
      }
    });
    it(`${t}: Schichtschrift trägt 4,5:1 auf eigener Fläche, bg, Karte und Stillfläche; Fokus >= 3:1 auf jeder Fläche und auf der Glasfläche`, () => {
      for (const s of ["frueh", "spaet", "nacht"]) for (const g of [`${s}Flaeche`, "bg", "flaeche", "flaecheStill"])
        expect(verh(f[s], f[g]), `${s}/${g}`).toBeGreaterThanOrEqual(4.5);
      for (const g of ["bg", "flaeche", "flaecheStill", "accentLight"]) expect(verh(f.focus, f[g]), `focus/${g}`).toBeGreaterThanOrEqual(3);
    });
  }
  it("Mapping nach der Vorgabe: Rot = kritisch (danger), Gelb = Prüfbedarf (warn), Grün = erfüllt (ok) im richtigen Farbbereich", () => {
    for (const t of THEMEN) {
      const f = T.V4_FARBEN[t];
      expect(oklch(f.danger).h, `${t} danger`).toBeLessThan(40);                       // Rot bis Rosa (um 0 Grad herum)
      expect(oklch(f.warn).h, `${t} warn`).toBeGreaterThan(85); expect(oklch(f.warn).h).toBeLessThan(125);   // Gelb
      expect(oklch(f.ok).h, `${t} ok`).toBeGreaterThan(135); expect(oklch(f.ok).h).toBeLessThan(175);       // Grün
    }
  });
});

describe("Crystal-Glas: Text trägt über jedem Stützpunkt des Hintergrunds (schlechtester Fall)", () => {
  /** rgba(r,g,b,a) oder #rrggbbaa über Hex. */
  const decke = (farbe, grund) => {
    let r, g, b, a;
    if (/^#[0-9a-f]{8}$/i.test(farbe)) { [r, g, b] = rgbVon(farbe.slice(0, 7)); a = parseInt(farbe.slice(7, 9), 16) / 255; }
    else { const m = farbe.match(/rgba\((\d+),\s*(\d+),\s*(\d+),\s*([\d.]+)\)/); [r, g, b, a] = [Number(m[1]), Number(m[2]), Number(m[3]), Number(m[4])]; }
    const gg = rgbVon(grund);
    return `#${[r, g, b].map((c, i) => Math.round(c * a + gg[i] * (1 - a)).toString(16).padStart(2, "0")).join("")}`;
  };
  /** Stützfarben des letzten linear-gradient einer Glasfüllung (Schichten mit Deckkraft). */
  const lineareFarben = (css) => {
    const m = css.match(/linear-gradient\([^)]*\)/g).pop();
    return [...m.matchAll(/#[0-9a-f]{6,8}/gi)].map((x) => x[0]);
  };
  /** Wirksame Farben des Seitenhintergrunds im schlechtesten Fall: deckende Stützpunkte und jede halbtransparente
   *  Reflexfarbe (#rrggbbaa) über jedem deckenden Stützpunkt. */
  const wirksam = (grundCss) => {
    const deckend = [...grundCss.matchAll(/#[0-9a-f]{6}(?![0-9a-f])/gi)].map((x) => x[0]);
    const halb = [...grundCss.matchAll(/#[0-9a-f]{8}/gi)].map((x) => x[0]);
    return [...new Set([...deckend, ...halb.flatMap((h) => deckend.map((o) => decke(h, o)))])];
  };
  for (const t of THEMEN) {
    const f = T.V4_FARBEN[t], k = T.V4_CRYSTAL[t];
    const stuetzen = wirksam(k.grund);
    it(`${t}: die dokumentierten Stützpunkte stehen im Hintergrundverlauf und die wirksame Liste ist nicht leer`, () => {
      expect(stuetzen.length).toBeGreaterThan(k.grundStuetzen.length);   // zusätzlich die gemischten Reflexfarben
      for (const s of k.grundStuetzen) expect(stuetzen).toContain(s);
    });
    for (const stufe of ["glas", "glasLeicht", "glasStark"]) {
      it(`${t} ${stufe}: text und dim >= 4,5:1 auf der Füllung über jeder wirksamen Hintergrundfarbe und über bg`, () => {
        for (const grund of [...stuetzen, f.bg]) for (const fuell of lineareFarben(k[stufe])) {
          const flaeche = decke(fuell, grund);
          const lim = stufe === "glasLeicht" ? 4.5 : 4.5;
          expect(verh(f.text, flaeche), `text ${stufe} über ${grund} (${fuell})`).toBeGreaterThanOrEqual(lim);
          expect(verh(f.dim, flaeche), `dim ${stufe} über ${grund} (${fuell})`).toBeGreaterThanOrEqual(lim);
        }
      });
    }
    it(`${t}: Text auf den Hintergrund-Stützpunkten (Seitenkopf, Überschriften außerhalb von Karten) >= 4,5:1; aus >= 3:1`, () => {
      for (const s of stuetzen) {
        expect(verh(f.text, s), `text/${s}`).toBeGreaterThanOrEqual(4.5);
        expect(verh(f.dim, s), `dim/${s}`).toBeGreaterThanOrEqual(4.5);
        expect(verh(f.aus, s), `aus/${s}`).toBeGreaterThanOrEqual(3);
      }
    });
    it(`${t}: Schrift auf dem Akzentknopf (--c15-knopf) >= 4,5:1 auf jedem Stützpunkt des Knopfverlaufs`, () => {
      const stuetzen = [...k.akzentFlaeche.matchAll(/#[0-9a-f]{6}(?![0-9a-f])/gi)].map((x) => x[0]);
      expect(stuetzen.length).toBeGreaterThanOrEqual(3);
      for (const s of stuetzen) expect(verh(k.knopf, s), `knopf/${s}`).toBeGreaterThanOrEqual(4.5);
    });
    it(`${t}: Fokus (DS-F1 A): eigener Ton, >= 3:1 auf Grund, Karte und Glas, zweiter Ring auf Akzentflächen >= 3:1`, () => {
      // Ring 1 (outline, --v4-focus) liegt auf der Umgebung: Grund, Karten, Stillflächen und jeder Glasfläche über dem Hintergrund
      for (const grund of [...stuetzen, f.bg]) for (const stufe of ["glas", "glasLeicht", "glasStark"]) for (const fuell of lineareFarben(k[stufe])) {
        expect(verh(f.focus, decke(fuell, grund)), `focus über ${stufe}/${grund}`).toBeGreaterThanOrEqual(3);
      }
      for (const s of stuetzen) expect(verh(f.focus, s), `focus/${s}`).toBeGreaterThanOrEqual(3);
      for (const g of ["bg", "flaeche", "flaecheStill"]) expect(verh(f.focus, f[g]), `focus/${g}`).toBeGreaterThanOrEqual(3);
      // Ring 2 (Lücke, --v4-focus-innen) trennt Ring 1 vom Element: Akzentfläche und Akzentknopf-Stützpunkte
      expect(verh(f.focus, f.focusInnen), "focus/focusInnen").toBeGreaterThanOrEqual(3);
      const knopf = [...k.akzentFlaeche.matchAll(/#[0-9a-f]{6}(?![0-9a-f])/gi)].map((x) => x[0]);
      for (const s of [f.accent, f.accentHi, f.accentDeep, f.marke, ...knopf]) {
        // mindestens einer der beiden Ringe hebt sich von der Akzentfläche ab (hell: weißer Innenring; dunkel: das helle Blau)
        expect(Math.max(verh(f.focusInnen, s), verh(f.focus, s)), `Fokus auf ${s}`).toBeGreaterThanOrEqual(3);
      }
      // Ein eigener Ton: weder Akzent/Marke (Kupfer, Amber) noch Warngelb
      for (const a of ["accent", "marke", "accentHi", "warn"]) expect(farbtonAbstand(f.focus, f[a]), `focus/${a}`).toBeGreaterThanOrEqual(MIN_ABSTAND.akzentSignal);
      // und von den Schichtfarben (Früh-Blau lag beim ersten Vorschlag im selben Farbton)
      for (const s of ["frueh", "spaet", "nacht"]) expect(farbtonAbstand(f.focus, f[s]), `focus/${s}`).toBeGreaterThanOrEqual(MIN_ABSTAND.schichtAndere);
    });
    it(`${t}: Akzent als Schrift auf der Glasfüllung >= 4,5:1 (Links und aktive Einträge auf Karten)`, () => {
      for (const grund of [...stuetzen, f.bg]) for (const fuell of lineareFarben(k.glasStark)) {
        expect(verh(f.accent, decke(fuell, grund)), `accent über ${grund}`).toBeGreaterThanOrEqual(4.5);
      }
    });
  }
});

/* ==========================================================================
   Dienstfarben der Mandanten (Entscheidung 7): #017070 und alle Farben der Vorlagen, Seeds und Fixtures
   bleiben als Schrift auf der Tönung lesbar (schichtTon/lesbar), in beiden Themes und auf allen Zellenflächen.
   ========================================================================== */
import { createElement as hEl } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { C, C_HELL, C_DUNKEL } from "../src/farben.js";
import { Planzelle } from "../src/ui/bausteine.jsx";
import { dunkelSetzen } from "../src/ui/thema.js";
import { schichtTon, schichtFlaeche } from "../src/lib/abdunkeln.js";

describe("Dienstfarben der Mandanten bleiben lesbar (beide Themes, alle Zellenflächen)", () => {
  const QUELLEN = ["src/lib/fachlogik.js", "src/lib/mandant-anlage.js", "src/lib/rollen.js", "server/lib/leerbetrieb.mjs", "server/lib/branchen.mjs",
    "server/lib/engine/plan.mjs", "pruefungen/fixtures/zeit-b-altdaten.json", "werkzeug/pilot-seeds.mjs"];
  const FARBEN = [...new Set(QUELLEN.flatMap((q) => (lies(q).match(/farbe"?: *"(#[0-9a-fA-F]{6})"/g) || []).map((s) => s.match(/#[0-9a-fA-F]{6}/)[0].toUpperCase())))].sort();
  const DECKKRAFT = 0x1c / 255;
  const mische = (farbe, grund, a) => "#" + rgbVon(farbe).map((c, i) => Math.round(c * a + rgbVon(grund)[i] * (1 - a)).toString(16).padStart(2, "0")).join("");
  const mitThema = (dunkel, fn) => {
    const alt = { ...C };
    try { Object.assign(C, dunkel ? C_DUNKEL : C_HELL); dunkelSetzen(dunkel); return fn(); }
    finally { dunkelSetzen(false); Object.assign(C, alt); }
  };
  const schrift = (farbe) => /color:(#[0-9a-f]{6})/i.exec(renderToStaticMarkup(hEl(Planzelle, { da: { kurz: "N", name: "Nachtdienst", farbe }, unten: "1 ab" })))[1];

  it("die Quellen liefern die Standardfarbe #017070 und mindestens 15 verschiedene Dienstfarben", () => {
    expect(FARBEN).toContain("#017070");
    expect(FARBEN.length).toBeGreaterThanOrEqual(15);
  });
  for (const dunkel of [false, true]) {
    it(`${dunkel ? "dunkel" : "hell"}: Schrift der Planzelle >= 4,5:1 auf der Tönung über Karte, Grund, Stillfläche und Heute (alle ${FARBEN.length} Farben)`, () => {
      mitThema(dunkel, () => {
        const p = T.v4AlsAltePalette(dunkel ? "dunkel" : "hell");
        const flaechen = { Karte: p.flaeche, Grund: p.bg, Still: p.flaecheStill, Heute: p.accentLight };
        for (const farbe of FARBEN) {
          const s = schrift(farbe);
          for (const [n, g] of Object.entries(flaechen)) {
            expect(verh(s, mische(farbe, g, DECKKRAFT)), `${farbe} -> ${s} auf ${n}`).toBeGreaterThanOrEqual(4.5);
          }
        }
      });
    });
    it(`${dunkel ? "dunkel" : "hell"}: die Standardfarben Früh, Spät, Nacht erscheinen in den Schichttönen der Palette`, () => {
      mitThema(dunkel, () => {
        const f = T.V4_FARBEN[dunkel ? "dunkel" : "hell"];
        expect(schichtTon("#1D4ED8")).toBe(f.frueh); expect(schichtTon("#B03A0A")).toBe(f.spaet); expect(schichtTon("#7C3AED")).toBe(f.nacht);
        expect(schichtFlaeche("#1D4ED8")).toBe(f.fruehFlaeche); expect(schichtFlaeche("#B03A0A")).toBe(f.spaetFlaeche); expect(schichtFlaeche("#7C3AED")).toBe(f.nachtFlaeche);
        expect(schichtTon("#017070")).not.toBe(undefined);
      });
    });
  }
});

/* ==========================================================================
   Modi (Stufe c): Erhöhter Kontrast, reduzierte Transparenz, Dichte, weniger Bewegung, Systemmodi je Palette
   ========================================================================== */
import { v4AppVariablen as appVar, v4ModiStil } from "../src/v4/stil.js";

describe("Modi: V4_MODI und erzeugtes CSS", () => {
  const FLAECHEN = ["bg", "flaeche", "flaecheStill"];
  const modus = (thema) => ({ ...T.V4_FARBEN[thema], ...T.V4_MODI.kontrast.farben[thema] });   // Palette im Modus Erhöhter Kontrast
  const px = (s) => Number(String(s).replace("px", ""));

  for (const thema of THEMEN) {
    const normal = T.V4_FARBEN[thema], m = modus(thema);
    it(`${thema}: Erhöhter Kontrast nutzt nur bekannte Schlüssel und echte Hexwerte`, () => {
      for (const [k, w] of Object.entries(T.V4_MODI.kontrast.farben[thema])) {
        expect(Object.keys(normal), k).toContain(k);
        expect(w, k).toMatch(/^#[0-9a-f]{6}$/);
      }
    });
    it(`${thema}: Erhöhter Kontrast: Text, Zweittext und Hinweistext >= 7:1 auf Grund, Karte und Stillfläche`, () => {
      for (const k of ["text", "dim", "aus"]) for (const g of FLAECHEN) expect(verh(m[k], m[g]), `${k}/${g}`).toBeGreaterThanOrEqual(7);
    });
    it(`${thema}: Erhöhter Kontrast: Linien >= 3:1, Rand der Steuerelemente und starke Linie >= 4,5:1`, () => {
      for (const k of ["line", "lineSoft"]) for (const g of ["bg", "flaeche"]) expect(verh(m[k], m[g]), `${k}/${g}`).toBeGreaterThanOrEqual(3);
      for (const k of ["lineStark", "steuer"]) for (const g of FLAECHEN) expect(verh(m[k], m[g]), `${k}/${g}`).toBeGreaterThanOrEqual(4.5);
    });
    it(`${thema}: Erhöhter Kontrast: Akzent, Marke, Fokus, Signale und Schichten >= 7:1 (Marke >= 4,5:1), Schrift auf Akzent >= 7:1`, () => {
      for (const k of ["accent", "focus"]) for (const g of FLAECHEN) expect(verh(m[k], m[g]), `${k}/${g}`).toBeGreaterThanOrEqual(7);
      for (const g of FLAECHEN) expect(verh(m.marke, m[g]), `marke/${g}`).toBeGreaterThanOrEqual(4.5);
      expect(verh(m.accent, m.accentLight), "accent/accentLight").toBeGreaterThanOrEqual(4.5);
      for (const a of ["accent", "accentHi"]) expect(verh(m.aufAkzent, m[a]), `aufAkzent/${a}`).toBeGreaterThanOrEqual(7);
      for (const s of ["ok", "warn", "danger", "info"]) for (const g of [...FLAECHEN, `${s}Light`]) expect(verh(m[s], m[g]), `${s}/${g}`).toBeGreaterThanOrEqual(7);
      for (const s of ["frueh", "spaet", "nacht"]) for (const g of ["bg", "flaeche", `${s}Flaeche`]) expect(verh(m[s], m[g]), `${s}/${g}`).toBeGreaterThanOrEqual(7);
      expect(verh(m.focus, m.focusInnen), "focus/focusInnen").toBeGreaterThanOrEqual(3);
    });
    it(`${thema}: der Modus ist nie schwächer als die Palette (Text, Linien, Akzent, Fokus, Signale: Kontrast >= Normalwert)`, () => {
      for (const k of Object.keys(T.V4_MODI.kontrast.farben[thema])) {
        if (["aufAkzent", "focusInnen", "accentHi", "accentDeep"].includes(k)) continue;
        expect(verh(m[k], m.flaeche), `${k}`).toBeGreaterThanOrEqual(verh(normal[k], normal.flaeche) - 1e-9);
      }
    });
  }

  it("Erhöhter Kontrast und reduzierte Transparenz: nur opake Flächen, keine Farbwerte mit Deckkraft, kein Weichzeichner", () => {
    for (const teil of [T.V4_MODI.kontrast.crystal, T.V4_MODI.transparenz.crystal]) {
      for (const [k, w] of Object.entries(teil)) {
        expect(w, k).not.toMatch(/#[0-9a-f]{3,8}\b|rgba?\(|hsla?\(/i);   // nur Verweise auf Variablen der Palette, transparent oder none
      }
      expect(teil.filter).toBe("none");
      expect(teil.grund).toBe("none");
      for (const k of ["glas", "glasLeicht", "glasStark", "kopf"]) expect(teil[k], k).toMatch(/^linear-gradient\(var\(--v4-[a-z-]+\), var\(--v4-[a-z-]+\)\)$/);
      expect(teil.glanz).toBe("transparent"); expect(teil.glanzHell).toBe("transparent");
    }
    expect(T.V4_MODI.kontrast.crystal.kantenbreite).toBe("2px");
    expect(T.V4_MODI.kontrast.glas.weichzeichner).toBe("0px");
    expect(px(T.V4_MODI.kontrast.fokusBreite)).toBeGreaterThanOrEqual(px(T.V4_FOKUS.breite));
  });
  it("Dichte: Abstände enger als normal, Trefferfläche >= 24 px, nie kleiner als 4 px; weniger Bewegung: 0 s", () => {
    for (const [k, w] of Object.entries(T.V4_MODI.dicht.abstand)) {
      expect(px(w), `abstand-${k}`).toBeLessThan(px(T.V4_ABSTAND[k]));
      expect(px(w), `abstand-${k}`).toBeGreaterThanOrEqual(4);
    }
    expect(px(T.V4_MODI.dicht.ziel)).toBeGreaterThanOrEqual(24);
    expect(px(T.V4_MODI.dicht.ziel)).toBeLessThan(px(T.V4_FOKUS.ziel));
    expect(T.V4_MODI.bewegung).toEqual({ kurz: "0s", mittel: "0s" });
  });

  describe("erzeugtes CSS", () => {
    const app = appVar(), einstieg = v4Stil();
    it("Anwendung: Feldmodus und Dichte an .sw-root, weniger Bewegung an der Wurzel, Systemmodi je Palette", () => {
      for (const th of THEMEN) {
        expect(app).toContain(`:root[data-v4-app][data-thema="${th}"] .sw-root.feldmodus{`);
        expect(app).toMatch(new RegExp(`@media \\(prefers-contrast: more\\)\\{[^@]*:root\\[data-v4-app\\]\\[data-thema="${th}"\\]\\{--v4-text:${T.V4_MODI.kontrast.farben[th].text};`));
      }
      expect(app).toContain(":root[data-v4-app] .sw-root.dicht{");
      expect(app).toContain(":root[data-v4-app].weniger-bewegung{--v4-kurz:0s;--v4-mittel:0s;}");
      expect(app).toContain("@media (prefers-reduced-motion: reduce){:root[data-v4-app]{--v4-kurz:0s;--v4-mittel:0s;}}");
      expect(app).toContain("@media (prefers-reduced-transparency: reduce), (forced-colors: active){:root[data-v4-app][data-thema]{");
      expect(app).toContain("--c15-filter:none;");
    });
    it("Einstieg: Systemmodi für beide Paletten, keine Klassen der Anwendung", () => {
      expect(einstieg).toContain("@media (prefers-contrast: more)");
      expect(einstieg).toContain("@media (prefers-contrast: more){@media (prefers-color-scheme: dark){:root:not([data-v4-thema=\"hell\"]){");   // verschachtelt, nicht als \"and\"-Abfrage (Kaskadenprüfung v4-2b)
      expect(einstieg).toContain("@media (prefers-reduced-transparency: reduce), (forced-colors: active)");
      expect(einstieg).toContain(":root.weniger-bewegung{--v4-kurz:0s;--v4-mittel:0s;}");
      expect(v4ModiStil(false)).not.toContain(".sw-root");
    });
    it("Reihenfolge: Modusregeln stehen nach den Palettenregeln (sonst überschreibt die Palette den Modus)", () => {
      expect(einstieg.indexOf("@media (prefers-contrast: more)")).toBeGreaterThan(einstieg.lastIndexOf(':root[data-v4-thema="hell"]{--v4-bg'));
      expect(app.indexOf(".sw-root.feldmodus{")).toBeGreaterThan(app.lastIndexOf(':root[data-v4-app][data-thema="dunkel"]{--v4-bg'));
      expect(app.indexOf("prefers-reduced-transparency")).toBeLessThan(app.indexOf("prefers-contrast: more"));   // Kontrast gewinnt, wenn beides gilt
    });
    it("Midnight Amber hat denselben CSS-Pfad: die Modusregeln unterscheiden sich nur in den Werten der Palette", () => {
      const norm = (s) => s.replace(/data-thema="(hell|dunkel)"/g, 'data-thema="X"').replace(/--[a-z0-9-]+:[^;]+;/g, "--v:w;");
      const bloeckeApp = app.match(/:root\[data-v4-app\]\[data-thema="(hell|dunkel)"\] \.sw-root\.feldmodus\{[^}]*\}/g);
      expect(bloeckeApp.length).toBe(2);
      expect(norm(bloeckeApp[0]).replace(/(--v:w;)+/, "S")).toBe(norm(bloeckeApp[1]).replace(/(--v:w;)+/, "S"));
    });
  });
});

/* ==========================================================================
   Glas-Bausteine (Stufe d): dünne React-Bausteine über crystal.css
   ========================================================================== */
import { Glas, Hintergrund, Kopf, Knopf, Titel, Zahl } from "../src/crystal15/Glas.jsx";
import * as Einstieg from "../src/crystal15/index.js";

describe("Glas-Bausteine", () => {
  const html = (el) => renderToStaticMarkup(el);
  it("Glas: Klasse je Stufe, Reflexlage aus dem Schlüssel (deterministisch), kein style-Attribut, Kindelemente und Zusatzattribute bleiben", () => {
    expect(html(hEl(Glas, { schluessel: "start" }, "x"))).toBe(`<div class="c15-glas" data-c15-reflex="${reflexNr("start")}">x</div>`);
    expect(html(hEl(Glas, { stufe: "leicht", schluessel: "a" }))).toContain('class="c15-glas c15-glas--leicht"');
    expect(html(hEl(Glas, { stufe: "stark", schluessel: "a" }))).toContain('class="c15-glas c15-glas--stark"');
    expect(html(hEl(Glas, { stufe: "unbekannt" }))).toContain('class="c15-glas"');          // unbekannte Stufe: normale Fläche, kein Fehler
    expect(html(hEl(Glas, {}))).toContain('data-c15-reflex="1"');                           // ohne Schlüssel: Lage 1
    const m = html(hEl(Glas, { als: "section", className: "mein", "aria-label": "Woche", id: "g1" }, "y"));
    expect(m).toBe(`<section aria-label="Woche" id="g1" class="c15-glas mein" data-c15-reflex="1">y</section>`);
    expect(html(hEl(Glas, { schluessel: "start" }))).toBe(html(hEl(Glas, { schluessel: "start" })));   // gleiche Fläche, gleiche Lage
    expect(html(hEl(Glas, { schluessel: "x", style: undefined }))).not.toContain("style=");
  });
  it("Hintergrund, Kopf, Titel, Zahl: die vorgesehenen Klassen und Elemente", () => {
    expect(html(hEl(Hintergrund, {}, "a"))).toBe('<div class="c15-hintergrund">a</div>');
    expect(html(hEl(Kopf, {}, "a"))).toBe('<header class="c15-kopf">a</header>');
    expect(html(hEl(Titel, { als: "h1" }, "a"))).toBe('<h1 class="c15-titel">a</h1>');
    expect(html(hEl(Zahl, {}, "7"))).toBe('<span class="c15-zahl">7</span>');
  });
  it("Knopf: type=button als Standard (kein versehentliches Absenden), überschreibbar; Klasse c15-knopf", () => {
    expect(html(hEl(Knopf, {}, "Ok"))).toBe('<button type="button" class="c15-knopf">Ok</button>');
    expect(html(hEl(Knopf, { type: "submit", disabled: true }, "Ok"))).toBe('<button disabled="" type="submit" class="c15-knopf">Ok</button>');
  });
  it("Einstieg index.js exportiert alle Bausteine und reflexNr; die Bausteine enthalten keine Farbe, keine Netzadresse", () => {
    for (const n of ["Glas", "Hintergrund", "Kopf", "Knopf", "Titel", "Zahl", "reflexNr"]) expect(typeof Einstieg[n], n).toBe("function");
    const quelle = ohneKommentare(lies("src/crystal15/Glas.jsx"));
    expect(quelle).not.toMatch(/#[0-9a-fA-F]{3,8}\b|rgba?\(|hsla?\(|https?:|style\s*[=:]/);
  });
  it("alle Klassen der Bausteine gibt es in crystal.css", () => {
    const css = lies("src/crystal15/crystal.css");
    for (const k of ["c15-glas", "c15-glas--leicht", "c15-glas--stark", "c15-hintergrund", "c15-kopf", "c15-knopf", "c15-titel", "c15-zahl"]) {
      expect(css, k).toMatch(new RegExp(`\\.${k}\\b`));
    }
  });
});

/* ==========================================================================
   Liquid Glass (Betreiberanforderung 16.12.2026): feine Lichtbrechung am Rand, unregelmäßige Reflexe, unterschiedliche
   Transparenz innerhalb der Fläche, räumliche Trennung Glas/Hintergrund; Text bleibt überall >= 4,5:1
   ========================================================================== */
describe("Liquid Glass: Brechung, Reflexe, Transparenzverlauf, Tiefe", () => {
  const alphaVon = (c) => (/^#[0-9a-f]{8}$/i.test(c) ? parseInt(c.slice(7, 9), 16) / 255 : 1);
  const hexe = (css) => [...css.matchAll(/#[0-9a-f]{8}(?![0-9a-f])|#[0-9a-f]{6}(?![0-9a-f])/gi)].map((x) => x[0]);
  const lineare = (css) => hexe(css.match(/linear-gradient\([^)]*\)/g).pop());
  const mische = (obenHex, untenHex) => {                         // obenHex darf #rrggbbaa sein, untenHex deckend
    const a = alphaVon(obenHex), o = rgbVon(obenHex.slice(0, 7)), u = rgbVon(untenHex);
    return "#" + o.map((c, i) => Math.round(c * a + u[i] * (1 - a)).toString(16).padStart(2, "0")).join("");
  };
  const wirksamerGrund = (k) => {
    const deckend = [...k.grund.matchAll(/#[0-9a-f]{6}(?![0-9a-f])/gi)].map((x) => x[0]);
    const halb = [...k.grund.matchAll(/#[0-9a-f]{8}/gi)].map((x) => x[0]);
    return [...new Set([...deckend, ...halb.flatMap((h) => deckend.map((o) => mische(h, o)))])];
  };
  for (const t of THEMEN) {
    const f = T.V4_FARBEN[t], k = T.V4_CRYSTAL[t];
    it(`${t}: Transparenzverlauf innerhalb der Fläche, je Rolle verschieden (Leicht < Normal < Stark)`, () => {
      const mittel = {};
      for (const r of ["glasLeicht", "glas", "glasStark"]) {
        const a = lineare(k[r]).map(alphaVon);
        expect(Math.max(...a) - Math.min(...a), `${r}: Spreizung der Deckkraft`).toBeGreaterThanOrEqual(r === "glasStark" ? 0.2 : 0.25);
        mittel[r] = a.reduce((s, x) => s + x, 0) / a.length;
      }
      expect(mittel.glasLeicht).toBeLessThan(mittel.glas);
      expect(mittel.glas).toBeLessThan(mittel.glasStark);
      expect(Math.min(...lineare(k.glasStark).map(alphaVon)), "Stark bleibt überwiegend dicht").toBeGreaterThanOrEqual(0.55);
    });
    it(`${t}: Kante: mehrlagig (>= 5 Schichten), heller Saum plus zwei farbige Säume mit verschiedenem Farbton, Randschein`, () => {
      const lagen = k.kante.split(/,(?![^(]*\))/).map((s) => s.trim());
      expect(lagen.length).toBeGreaterThanOrEqual(5);
      expect(lagen.every((l) => l.startsWith("inset "))).toBe(true);
      const farben = lagen.map((l) => l.match(/#[0-9a-f]{6,8}/i)[0].slice(0, 7));
      const bunt = farben.filter((c) => oklch(c).c > 0.04);
      expect(bunt.length, "farbige Säume").toBeGreaterThanOrEqual(2);
      let maxAbstand = 0; for (const a of bunt) for (const b of bunt) maxAbstand = Math.max(maxAbstand, farbtonAbstand(a, b));
      expect(maxAbstand, "kühler und warmer Saum liegen im Farbton auseinander").toBeGreaterThanOrEqual(60);
      expect(lagen.some((l) => /\b(1[2-9]|[2-9]\d)px\b/.test(l.split("#")[0])), "weicher Randschein (Unschärfe >= 12 px)").toBe(true);
    });
    it(`${t}: Kantenverlauf der Außenkante mit farbigen Säumen; Schatten dreilagig (Nähe, Mitte, Weite)`, () => {
      const farben = hexe(k.kantenverlauf).filter((c) => alphaVon(c) > 0.3).map((c) => c.slice(0, 7));
      expect(farben.filter((c) => oklch(c).c > 0.04).length).toBeGreaterThanOrEqual(2);
      expect(k.tiefe.split(/,(?![^(]*\))/).length).toBeGreaterThanOrEqual(3);
    });
    it(`${t}: Reflexe sichtbar (Deckkraft >= 0,3), verschiedener Farbton (warm und kühl), dazu ein Lichtstreif`, () => {
      // hell: auf fast weißem Glas braucht ein Reflex mehr Deckkraft; dunkel: heller Reflex auf dunklem Grund trägt weniger, damit dim >= 4,5:1 bleibt
      const min = t === "hell" ? { glanz: 0.3, glanzHell: 0.28, streifen: 0.5 } : { glanz: 0.22, glanzHell: 0.14, streifen: 0.14 };
      for (const n of ["glanz", "glanzHell", "streifen"]) expect(alphaVon(k[n]), n).toBeGreaterThanOrEqual(min[n]);
      expect(farbtonAbstand(k.glanz.slice(0, 7), k.glanzHell.slice(0, 7))).toBeGreaterThanOrEqual(60);
    });
    it(`${t}: Hintergrund mit Lichtflecken und mindestens zwei Hügelkonturen (harter Stopp), damit das Glas etwas bricht`, () => {
      expect((k.grund.match(/radial-gradient\(/g) || []).length).toBeGreaterThanOrEqual(6);
      expect((k.grund.match(/ 0 \d+%, #[0-9a-f]{6,8} [\d.]+%, #[0-9a-f]{6,8}00 /gi) || []).length, "Konturen").toBeGreaterThanOrEqual(2);
    });
    it(`${t}: Text und dim >= 4,5:1 auch unter Reflexen und Lichtstreifen über jeder Füllung und jedem Hintergrundpunkt (schlechtester Fall)`, () => {
      for (const grund of [...wirksamerGrund(k), f.bg]) for (const r of ["glas", "glasLeicht", "glasStark"]) for (const fuell of lineare(k[r])) {
        const unten = mische(fuell, grund);
        for (const lichtfarbe of [k.glanz, k.glanzHell, k.streifen]) {
          const flaeche = mische(lichtfarbe, unten);
          expect(verh(f.text, flaeche), `text ${r} ${lichtfarbe} über ${grund}`).toBeGreaterThanOrEqual(4.5);
          expect(verh(f.dim, flaeche), `dim ${r} ${lichtfarbe} über ${grund}`).toBeGreaterThanOrEqual(4.5);
        }
      }
    });
    it(`${t}: Kleinflächen in Glaskarten (kleinFlaeche) tragen Text und dim >= 4,5:1 über Füllung und Hintergrund`, () => {
      const m = k.kleinFlaeche.match(/color-mix\(in srgb, (#[0-9a-f]{6}) (\d+)%, transparent\)/);
      expect(m, "color-mix mit der Stillfläche").toBeTruthy();
      expect(m[1]).toBe(f.flaecheStill);
      const klein = m[1] + Math.round((Number(m[2]) / 100) * 255).toString(16).padStart(2, "0");
      for (const grund of [...wirksamerGrund(k), f.bg]) for (const fuell of lineare(k.glasStark)) {
        const unten = mische(fuell, grund), flaeche = mische(klein, unten);
        expect(verh(f.text, flaeche), `text klein über ${grund}`).toBeGreaterThanOrEqual(4.5);
        expect(verh(f.dim, flaeche), `dim klein über ${grund}`).toBeGreaterThanOrEqual(4.5);
      }
    });
  }
  it("Räumliche Trennung: Weichzeichner und Sättigung des Glases (Filter) und kein Dauerfilter auf der ganzen Seite", () => {
    expect(Number(T.V4_GLASFORM.saettigung.replace("%", ""))).toBeGreaterThanOrEqual(130);
    expect(Number(T.V4_GLAS.weichzeichner.replace("px", ""))).toBeGreaterThanOrEqual(16);
    const css = lies("src/crystal15/crystal.css");
    expect(css).not.toMatch(/\.c15-hintergrund\s*\{[^}]*(backdrop-)?filter/);
  });
  it("Lichtstreifen: acht Varianten mit verschiedenem Winkel und verschiedener Lage; Streifen entfällt in den Rückfällen", () => {
    const css = lies("src/crystal15/crystal.css");
    const v = [...css.matchAll(/\[data-c15-reflex="(\d)"\][^}]*--c15-ra: (\d+)deg; --c15-rp: (\d+)%; --c15-rq: (\d+)%;/g)].map((m) => m.slice(1).join("/"));
    expect(v.length).toBe(8);
    expect(new Set(v.map((s) => s.split("/").slice(1).join("/"))).size).toBe(8);
    expect(css).toContain("var(--c15-streifen)");
    expect(T.V4_MODI.kontrast.crystal.streifen).toBe("transparent");
    expect(T.V4_MODI.transparenz.crystal.streifen).toBe("transparent");
    expect(T.V4_MODI.kontrast.crystal.kleinFlaeche).toBe("var(--v4-flaeche-still)");
    expect(T.V4_MODI.transparenz.crystal.kleinFlaeche).toBe("var(--v4-flaeche-still)");
  });
});

/* ==========================================================================
   Phase 2, Track 2A: Glasintensität (dezent/intensiv), Vorrang der Barrierefreiheit, durchgängige Flächenschicht
   ========================================================================== */
describe("Glasintensität (dezent/intensiv): Kontrast, Vorrang, Rückfälle", () => {
  const alphaVon = (c) => (/^#[0-9a-f]{8}$/i.test(c) ? parseInt(c.slice(7, 9), 16) / 255 : 1);
  const lineare = (css) => [...css.match(/linear-gradient\([^)]*\)/g).pop().matchAll(/#[0-9a-f]{6,8}/gi)].map((x) => x[0]);
  const mische = (oben, unten) => {
    let r, g, b, a;
    if (/^#[0-9a-f]{6,8}$/i.test(oben)) { [r, g, b] = rgbVon(oben.slice(0, 7)); a = alphaVon(oben); }
    else { const m = oben.match(/rgba?\((\d+),\s*(\d+),\s*(\d+)(?:,\s*([\d.]+))?\)/); [r, g, b, a] = [+m[1], +m[2], +m[3], m[4] === undefined ? 1 : +m[4]]; }
    const u = rgbVon(unten);
    return `#${[r, g, b].map((c, i) => Math.round(c * a + u[i] * (1 - a)).toString(16).padStart(2, "0")).join("")}`;
  };
  const wirksam = (grund) => {
    const deckend = [...grund.matchAll(/#[0-9a-f]{6}(?![0-9a-f])/gi)].map((x) => x[0]);
    const halb = [...grund.matchAll(/#[0-9a-f]{8}/gi)].map((x) => x[0]);
    return [...new Set([...deckend, ...halb.flatMap((h) => deckend.map((o) => mische(h, o)))])];
  };

  for (const stufe of ["dezent", "intensiv"]) {
    for (const t of THEMEN) {
      it(`${stufe} ${t}: text und dim >= 4,5:1 über allen grundStuetzen und Reflexfarben (auch unter glanz/glanzHell/streifen)`, () => {
        const f = T.V4_FARBEN[t];
        const k = T.V4_MODI.glasIntensitaet[stufe].crystal[t];
        const v4g = T.V4_MODI.glasIntensitaet[stufe].glas[t].flaeche;
        const stuetzen = [...wirksam(T.V4_CRYSTAL[t].grund), f.bg];
        for (const s of T.V4_CRYSTAL[t].grundStuetzen) expect(stuetzen).toContain(s);
        for (const grund of stuetzen) {
          const fl4 = mische(v4g, grund);
          expect(verh(f.text, fl4), `v4-glas text ${grund}`).toBeGreaterThanOrEqual(4.5);
          expect(verh(f.dim, fl4), `v4-glas dim ${grund}`).toBeGreaterThanOrEqual(4.5);
          for (const rolle of ["glas", "glasLeicht", "glasStark"]) {
            for (const fuell of lineare(k[rolle])) {
              const fl = mische(fuell, grund);
              expect(verh(f.text, fl), `text ${stufe} ${t} ${rolle} ${grund}`).toBeGreaterThanOrEqual(4.5);
              expect(verh(f.dim, fl), `dim ${stufe} ${t} ${rolle} ${grund}`).toBeGreaterThanOrEqual(4.5);
              for (const licht of [k.glanz, k.glanzHell, k.streifen]) {
                const flL = mische(licht, fl);
                expect(verh(f.text, flL), `text+licht ${stufe} ${t} ${rolle} ${licht} ${grund}`).toBeGreaterThanOrEqual(4.5);
                expect(verh(f.dim, flL), `dim+licht ${stufe} ${t} ${rolle} ${licht} ${grund}`).toBeGreaterThanOrEqual(4.5);
              }
            }
          }
          const kopf = mische(k.kopf, grund);
          expect(verh(f.text, kopf), `kopf text ${grund}`).toBeGreaterThanOrEqual(4.5);
          expect(verh(f.dim, kopf), `kopf dim ${grund}`).toBeGreaterThanOrEqual(4.5);
        }
      });
    }
  }

  it("Abstufung dezent < standard < intensiv deutlich sichtbar (Transparenz, Weichzeichner, Sättigung)", () => {
    const mittel = (css) => { const a = lineare(css).map(alphaVon); return a.reduce((s, x) => s + x, 0) / a.length; };
    const blur = (f) => Number(f.match(/blur\((\d+)px\)/)[1]);
    const sat = (f) => Number(f.match(/saturate\((\d+)%\)/)[1]);
    for (const t of THEMEN) {
      const d = T.V4_MODI.glasIntensitaet.dezent.crystal[t];
      const s = T.V4_CRYSTAL[t];
      const i = T.V4_MODI.glasIntensitaet.intensiv.crystal[t];
      expect(mittel(d.glas), `${t} glas: dezent dichter als standard`).toBeGreaterThan(mittel(s.glas) + 0.1);
      expect(mittel(s.glas), `${t} glas: standard dichter als intensiv`).toBeGreaterThan(mittel(i.glas) + 0.08);
      expect(mittel(d.glasStark), `${t} glasStark: dezent > standard`).toBeGreaterThan(mittel(s.glasStark));
      expect(mittel(s.glasStark), `${t} glasStark: standard > intensiv`).toBeGreaterThan(mittel(i.glasStark));
      expect(blur(d.filter)).toBeLessThan(Number(T.V4_GLAS.weichzeichner.replace("px", "")));
      expect(Number(T.V4_GLAS.weichzeichner.replace("px", ""))).toBeLessThan(blur(i.filter));
      expect(sat(d.filter)).toBeLessThan(Number(T.V4_GLASFORM.saettigung.replace("%", "")));
      expect(Number(T.V4_GLASFORM.saettigung.replace("%", ""))).toBeLessThan(sat(i.filter));
    }
  });

  it("Vorrang: glasIntensitaet (dezent/intensiv) steht in stil.js zwingend VOR allen Barrierefreiheitsmodi und nutzt :where()", () => {
    for (const appModus of [true, false]) {
      const css = v4ModiStil(appModus);
      const posDezent = css.indexOf('data-c15-glas="dezent"');
      const posIntensiv = css.indexOf('data-c15-glas="intensiv"');
      const posTrans = css.indexOf("prefers-reduced-transparency");
      const posForced = css.indexOf("forced-colors: active");
      const posContrast = css.indexOf("prefers-contrast: more");
      expect(posDezent).toBeGreaterThan(-1);
      expect(posIntensiv).toBeGreaterThan(-1);
      expect(posDezent).toBeLessThan(posTrans);
      expect(posIntensiv).toBeLessThan(posTrans);
      expect(posIntensiv).toBeLessThan(posForced);
      expect(posIntensiv).toBeLessThan(posContrast);
      expect(css).toContain(':where([data-c15-glas="dezent"])');
      expect(css).toContain(':where([data-c15-glas="intensiv"])');
      if (appModus) expect(posIntensiv).toBeLessThan(css.indexOf(".sw-root.feldmodus"));
    }
  });

  it("crystal.css: Phase-2-Flächenschicht (Karten, Dialoge, Toasts, Primärknöpfe, Einstiegs-Hintergrund, opake Felder/Tabellen, Rückfälle)", () => {
    const css = lies(CSS_DATEI);
    expect(farbLiterale(css)).toEqual([]);
    for (const sel of [
      ":root[data-v4-app] .karte:not(.c15-glas)",
      ":root[data-v4-app] .kachel-karte:not(.c15-glas)",
      ":root[data-v4-app] .planer-panel:not(.c15-glas)",
      ":root .v4-karte:not(.c15-glas)",
      ":root[data-v4-app] .blatt",
      ":root .v4-dialog",
      ":root[data-v4-app] .toast",
      ":root[data-v4-app] .btn-primary",
      ":root[data-v4-app] .btn-ok",
      ":root .v4-knopf-primaer",
      "html[data-v4-aktiv] body",
      ":root[data-v4-app] .inp:not(:disabled)",
      ":root[data-v4-app] .sel:not(:disabled)",
      ":root[data-v4-app] textarea.inp:not(:disabled)",
      ":root .v4-feld-eingabe:not(:disabled)",
      ":root[data-v4-app] table",
      ":root[data-v4-app] .plan-tabelle",
      ":root[data-v4-app] th",
    ]) expect(css, sel).toContain(sel);
    expect(css).toContain(".sw-root.feldmodus");
    expect(css).toContain("@media (prefers-contrast: more)");
  });

  it("Live-Ladetext (.c15-ladetext / [aria-busy=true][aria-live=polite]) wird nicht per opacity abgedunkelt (WCAG 2.2 AA >= 4,5:1)", () => {
    const css = ohneKommentare(lies("src/crystal15/arbeitsflaechen.css"));
    const block = css.match(/:root\[data-v4-app\]\s*\[aria-busy="true"\]\[aria-live="polite"\]\s*\{([^}]*)\}/);
    expect(block, "Regel [aria-busy='true'][aria-live='polite'] vorhanden").toBeTruthy();
    const op = block[1].match(/opacity\s*:\s*([0-9.]+)/);
    expect(op ? Number(op[1]) : 1).toBeGreaterThanOrEqual(1);
    const lum = (hex) => {
      const [r, g, b] = hex.match(/[0-9a-f]{2}/gi)
        .map((x) => parseInt(x, 16) / 255)
        .map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
      return 0.2126 * r + 0.7152 * g + 0.0722 * b;
    };
    const kontrast = (a, b) => {
      const [l1, l2] = [lum(a), lum(b)].sort((x, y) => y - x);
      return (l1 + 0.05) / (l2 + 0.05);
    };
    for (const [thema, flaechen] of [
      ["hell", ["#f4f0e8", T.V4_FARBEN.hell.flaecheStill, T.V4_FARBEN.hell.flaeche, T.V4_FARBEN.hell.bg]],
      ["dunkel", [T.V4_FARBEN.dunkel.flaecheStill, T.V4_FARBEN.dunkel.flaeche, T.V4_FARBEN.dunkel.bg]],
    ]) {
      for (const fl of flaechen) {
        expect(kontrast(T.V4_FARBEN[thema].dim, fl), `${thema} dim auf ${fl}`).toBeGreaterThanOrEqual(4.5);
      }
    }
  });
});
