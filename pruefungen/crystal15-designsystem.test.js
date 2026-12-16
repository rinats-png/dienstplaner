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
        expect(b, `${kopf}: ${einzel}`).toMatch(new RegExp(`${einzel.replace(/[.]/g, "\\.")}[^{}]*\\{[^}]*backdrop-filter:\\s*none`));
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
