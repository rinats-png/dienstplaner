/* ==========================================================================
   CR-14-GUARD — Dauerhafte Crystal-1.5-CI-Wächter (Teil von
   pruefung:crystal-designsystem / CI-V3).

   Prüfregeln:
   1. Kein Alt-Petrol (#0B7C7C, #10222A, #017070, #0F766E, #2C4E5C, #3E6478,
      inkl. 8-stelliger Alpha-Hexwerte) und keine alten
      centric-(bildmarke|logo|wortmarke)*.svg-Pfade (mit oder ohne führendes
      `/`) in src/, public/, index.html, ausgewählten server/-Druckvorlagen,
      website/quelle/, website/assets/ und CSS/HTML-Ausgabeteilen von
      website/build.py (Kommentare nur innerhalb einzelner String-Literale bzw.
      als Python-#-Kommentare außerhalb von Strings entfernt).
   2. 5 kanonische Marken-SVGs byte-identisch zwischen public/marke/ und
      website/assets/marke/ sowie public/icon.svg === centric15-icon.svg.
   3. Schrift-Vorrang Geist vor Instrument Sans in den Kern-App-/Druckdateien.
      Bekannte, bewusst nicht hier geänderte Ausnahmen stehen in
      SCHRIFT_AUSNAHMEN (src/startbild.jsx: FB7-02 / d680e4526;
      src/pruefung.jsx:56: interne Selbsttest-Kopie).
   4. Keine undefinierten --v4-violet*-Tokens in src/.
   5. Wirkbedingung hasC15Icons: Sobald mindestens eine public/icon-c15-*.png
      vorliegt (ab CR-13-FIX / PR #762), sind 0 icon-v4--Referenzen in
      public/manifest.webmanifest, index.html, public/sw.js und src/ erlaubt,
      damit keine immutable-Cache-Kollision zurückkehrt. Vor CR-13-FIX prüft
      der Test das Manifest und die reine Wächterfunktion ohne skip/Rot.
   6. Negativ-Selbsttest aller Wächter-Helferfunktionen gegen synthetische
      Verstoß- und Positivbeispiele.
   ========================================================================== */
import { describe, it, expect } from "vitest";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { V4_SCHRIFT } from "../src/v4/tokens.js";

const WURZEL = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const lies = (rel) => readFileSync(path.join(WURZEL, rel), "utf8").replace(/\r\n/g, "\n");
const liesBytes = (rel) => readFileSync(path.join(WURZEL, rel));

const ALT_PETROL_HEX_RE = /#(?:0b7c7c|10222a|017070|0f766e|2c4e5c|3e6478)(?:[0-9a-f]{2})?(?![0-9a-f])/gi;
const ALT_SVG_PFAD_RE = /(?<![a-z0-9])centric-(?:bildmarke|logo|wortmarke)[^"'\s)]*\.svg/gi;
const VIOLET_TOKEN_RE = /--v4-violet[\w-]*/gi;
const ICON_V4_RE = /icon-v4-[\w.-]*/gi;
const TEXT_ENDUNG_RE = /\.(?:js|jsx|mjs|cjs|css|html|htm|svg|py|json|webmanifest)$/i;
const SRC_ENDUNG_RE = /\.(?:js|jsx|mjs|cjs|css)$/i;

/**
 * Bewusst erlaubte Alt-Petrol-Treffer (je Datei auf exakte Zeilennummer,
 * Code-Muster, exakten Hexwert und Höchstzahl 1 gepinnt, sodass jeder neue
 * Treffer, Kommentar-Treffer oder doppelte Hexwert sofort rot wird).
 * Zusätzlich ohne Alt-Hex-Treffer im Stand c7730f93d dokumentiert:
 * - ALTBESTAND_DIENSTFARBEN: derzeit nicht als Datei vorhanden.
 * - src/lib/fachlogik.js PALETTE_NAMEN „Petrol“ (#2C6B63): Indexstabilität.
 */
export const ALT_PETROL_ALLOWLIST = Object.freeze({
  "src/lib/aushang.js": {
    grund: "ALT_DIENSTFARBE_DRUCK: Remap-Keys für gespeicherte Alt-Petrol-Bestandsdaten auf Crystal-Töne",
    regeln: [
      { zeile: 23, muster: /^"#017070":\s*"#1f4e99",$/i, wert: "#017070", maxTreffer: 1 },
      { zeile: 24, muster: /^"#0f766e":\s*"#126369",$/i, wert: "#0f766e", maxTreffer: 1 },
    ],
  },
  "src/pruefung.jsx": {
    grund: "Interne Selbsttest-Kopie leererMandant() (nur über selbsttestLaden()); produktive Anlage in mandant-anlage.js und leerbetrieb.mjs bereinigt (CR-12)",
    regeln: [
      { zeile: 5043, muster: /^pool:\s*false,\s*farbe:\s*"#017070"\s*\}\],$/i, wert: "#017070", maxTreffer: 1 },
      { zeile: 5049, muster: /^pause:\s*30,\s*farbe:\s*"#017070",\s*ort:\s*"",\s*posten:\s*false,\s*quelle:\s*null,$/i, wert: "#017070", maxTreffer: 1 },
    ],
  },
});

/** Dokumentierte, bewusst nicht in Guard 3 blockierte Alt-Schriftstellen. */
export const SCHRIFT_AUSNAHMEN = Object.freeze({
  "src/startbild.jsx": "Startbild wird separat in FB7-02 (d680e4526) auf Geist umgestellt.",
  "src/pruefung.jsx": "Zeile 56 (const FONT = \"'Instrument Sans', ...\"): interne Selbsttest-Kopie (nur über selbsttestLaden()), wird hier nicht geändert.",
});

const KANONISCHE_MARKEN_SVGS = [
  "centric15-logo.svg",
  "centric15-icon.svg",
  "centric15-inverse.svg",
  "amber-icon.svg",
  "amber-inverse.svg",
];

const SERVER_DRUCKDATEIEN = [
  "server/lib/crystal-druckmarke.mjs",
  "server/lib/testrechnung-html.mjs",
  "server/lib/leerbetrieb.mjs",
  "server/funktionen/grosskunden.mjs",
];

const SCHRIFT_PFLICHTDATEIEN = [
  "src/schrift.css",
  "src/ui/schriftart.js",
  "src/main.jsx",
  "src/App.jsx",
  "src/ansichten/kommandoleiste.jsx",
  "src/ansichten/schnellbesetzung.jsx",
  "server/lib/crystal-druckmarke.mjs",
];

function sammleDateien(relDir, endungRe) {
  const start = path.join(WURZEL, relDir);
  if (!existsSync(start)) return [];
  const ergebnis = [];
  const lauf = (dir) => {
    for (const eintrag of readdirSync(dir, { withFileTypes: true })) {
      const voll = path.join(dir, eintrag.name);
      if (eintrag.isDirectory()) lauf(voll);
      else if (endungRe.test(eintrag.name)) ergebnis.push(path.relative(WURZEL, voll).replace(/\\/g, "/"));
    }
  };
  lauf(start);
  return ergebnis.sort();
}

const ersetzeZeilenNeutral = (treffer) => treffer.replace(/[^\n]/g, " ");

const strippeStringKommentare = (inhalt) => inhalt
  .replace(/\/\*[\s\S]*?\*\//g, ersetzeZeilenNeutral)
  .replace(/<!--[\s\S]*?-->/g, ersetzeZeilenNeutral);

/**
 * Entfernt Python-#-Kommentare außerhalb von Strings sowie CSS-/HTML-Kommentare
 * ausschließlich innerhalb einzelner String-Literale (nie string-übergreifend!),
 * sodass ungeschlossene "/*"-Anker keinen folgenden Python-Code blinden.
 * Zeilennummern bleiben 1:1 erhalten.
 */
export function extrahiereAusgabeTeilePython(quelltext) {
  let out = "";
  let i = 0;
  while (i < quelltext.length) {
    const ch = quelltext[i];
    if (ch === "#") {
      while (i < quelltext.length && quelltext[i] !== "\n") {
        out += " ";
        i += 1;
      }
      continue;
    }
    if (quelltext.startsWith('"""', i) || quelltext.startsWith("'''", i) || ch === '"' || ch === "'") {
      const quote = quelltext.startsWith('"""', i) || quelltext.startsWith("'''", i)
        ? quelltext.slice(i, i + 3)
        : ch;
      let j = i + quote.length;
      while (j < quelltext.length) {
        if (quelltext[j] === "\\" && j + 1 < quelltext.length) {
          j += 2;
          continue;
        }
        if (quelltext.startsWith(quote, j)) break;
        j += 1;
      }
      const innen = quelltext.slice(i + quote.length, j);
      out += quote + strippeStringKommentare(innen);
      if (quelltext.startsWith(quote, j)) {
        out += quote;
        i = j + quote.length;
      } else {
        i = j;
      }
      continue;
    }
    out += ch;
    i += 1;
  }
  return out;
}

function strippeJsCssKommentare(quelltext) {
  return quelltext
    .replace(/\/\*[\s\S]*?\*\//g, ersetzeZeilenNeutral)
    .replace(/<!--[\s\S]*?-->/g, ersetzeZeilenNeutral)
    .replace(/(?<!:)\/\/[^\n]*/g, ersetzeZeilenNeutral);
}

/** Findet verbotene Alt-Petrol-Hexwerte (6- und 8-stellig) und alte Marken-SVG-Pfade außerhalb der Allowlist. */
export function findeAltPetrol(quelltext, relPfad, { allowlist = ALT_PETROL_ALLOWLIST, pythonAusgabeNur = false } = {}) {
  const bereinigt = pythonAusgabeNur ? extrahiereAusgabeTeilePython(quelltext) : quelltext;
  const erlaubnis = allowlist[relPfad];
  const genutzt = erlaubnis ? erlaubnis.regeln.map(() => 0) : [];
  const funde = [];
  const zeilen = bereinigt.split("\n");
  for (let i = 0; i < zeilen.length; i += 1) {
    const zeilenNr = i + 1;
    const zeile = zeilen[i];
    const trim = zeile.trim();
    for (const m of zeile.matchAll(ALT_PETROL_HEX_RE)) {
      const wert = m[0].toLowerCase();
      let istErlaubt = false;
      if (erlaubnis) {
        const idx = erlaubnis.regeln.findIndex((r, ri) => (
          r.zeile === zeilenNr
          && r.wert === wert
          && r.muster.test(trim)
          && genutzt[ri] < r.maxTreffer
        ));
        if (idx >= 0) {
          genutzt[idx] += 1;
          istErlaubt = true;
        }
      }
      if (!istErlaubt) funde.push(`${relPfad}:${zeilenNr}: ${m[0]}`);
    }
    for (const m of zeile.matchAll(ALT_SVG_PFAD_RE)) {
      funde.push(`${relPfad}:${zeilenNr}: ${m[0]}`);
    }
  }
  return funde;
}

/** Findet alle Referenzen auf undefinierte --v4-violet*-Tokens. */
export function findeVioletTokens(quelltext, relPfad = "eingabe") {
  const funde = [];
  const zeilen = quelltext.split("\n");
  for (let i = 0; i < zeilen.length; i += 1) {
    for (const m of zeilen[i].matchAll(VIOLET_TOKEN_RE)) {
      funde.push(`${relPfad}:${i + 1}: ${m[0]}`);
    }
  }
  return funde;
}

/** Prüft, dass keine font-family-/fontFamily-Deklaration (außer @font-face) Instrument Sans vor oder ohne Geist setzt. */
export function findeSchriftVorrangVerstoesse(quelltext, relPfad = "eingabe") {
  const ohneKommentare = strippeJsCssKommentare(quelltext)
    .replace(/@font-face\s*\{[^}]*\}/gi, ersetzeZeilenNeutral);
  const verstoesse = [];
  const pruefeWert = (wert, index) => {
    const instrIdx = wert.search(/instrument\s*sans/i);
    if (instrIdx < 0) return;
    const geistIdx = wert.search(/\bgeist\b/i);
    if (geistIdx < 0 || instrIdx < geistIdx) {
      const zeile = ohneKommentare.slice(0, index).split("\n").length;
      verstoesse.push(`${relPfad}:${zeile}: ${wert.trim()}`);
    }
  };
  for (const m of ohneKommentare.matchAll(/font-family\s*:\s*([^;}\n]+)/gi)) {
    pruefeWert(m[1], m.index);
  }
  for (const m of ohneKommentare.matchAll(/fontFamily\s*:\s*(["'`])((?:\\.|(?!\1)[^\\])*)\1/g)) {
    pruefeWert(m[2], m.index);
  }
  return verstoesse;
}

/** Findet icon-v4--Referenzen (erst scharf, sobald public/icon-c15-*.png vorhanden ist). */
export function findeIconV4(quelltext, relPfad = "eingabe") {
  const funde = [];
  const zeilen = quelltext.split("\n");
  for (let i = 0; i < zeilen.length; i += 1) {
    for (const m of zeilen[i].matchAll(ICON_V4_RE)) {
      funde.push(`${relPfad}:${i + 1}: ${m[0]}`);
    }
  }
  return funde;
}

/** Wirkbedingung hasC15Icons: aktiv -> 0 icon-v4--Referenzen erlaubt (keine immutable-Kollision). */
export function pruefeIconV4Guard(dateiEintraege, hasC15Icons) {
  if (!hasC15Icons) return [];
  const funde = [];
  for (const [relPfad, inhalt] of dateiEintraege) {
    funde.push(...findeIconV4(inhalt, relPfad));
  }
  return funde;
}

describe("CR-14-GUARD 1: Kein Alt-Petrol und keine alten Marken-SVGs", () => {
  it("App, public, index.html, Server-Druckvorlagen, website/quelle, website/assets und website/build.py sind frei von Alt-Petrol/Alt-SVGs", () => {
    const ziele = [
      ...sammleDateien("src", SRC_ENDUNG_RE),
      ...sammleDateien("public", TEXT_ENDUNG_RE),
      "index.html",
      ...SERVER_DRUCKDATEIEN,
      ...sammleDateien("website/quelle", TEXT_ENDUNG_RE),
      ...sammleDateien("website/assets", TEXT_ENDUNG_RE),
    ];
    const funde = [];
    for (const rel of ziele) {
      funde.push(...findeAltPetrol(lies(rel), rel));
    }
    const buildPy = lies("website/build.py");
    const buildAusgabe = extrahiereAusgabeTeilePython(buildPy);
    expect(buildAusgabe).toContain("--schrift:Geist,");
    expect(buildAusgabe).toContain("THEMA_JS =");
    expect(buildAusgabe).toContain('KONTAKT_WEG != "server"');
    expect(buildAusgabe).toContain("def _kompaktiere_css(text):");
    funde.push(...findeAltPetrol(buildPy, "website/build.py", { pythonAusgabeNur: true }));
    expect(funde).toEqual([]);
  });
});

describe("CR-14-GUARD 2: Kanonische Marken-SVGs byte-identisch", () => {
  it("alle 5 Marken-SVGs sind in public/marke/ und website/assets/marke/ byte-identisch vorhanden", () => {
    for (const name of KANONISCHE_MARKEN_SVGS) {
      const appPfad = path.join(WURZEL, "public/marke", name);
      const webPfad = path.join(WURZEL, "website/assets/marke", name);
      expect(existsSync(appPfad), `fehlt: public/marke/${name}`).toBe(true);
      expect(existsSync(webPfad), `fehlt: website/assets/marke/${name}`).toBe(true);
      const appBytes = liesBytes(`public/marke/${name}`);
      const webBytes = liesBytes(`website/assets/marke/${name}`);
      expect(appBytes.length, `leer: public/marke/${name}`).toBeGreaterThan(0);
      expect(appBytes.equals(webBytes), `Abweichung bei ${name}`).toBe(true);
    }
  });

  it("public/icon.svg ist byte-identisch zu public/marke/centric15-icon.svg", () => {
    expect(existsSync(path.join(WURZEL, "public/icon.svg"))).toBe(true);
    expect(liesBytes("public/icon.svg").equals(liesBytes("public/marke/centric15-icon.svg"))).toBe(true);
  });
});

describe("CR-14-GUARD 3: Schrift-Vorrang Geist vor Instrument Sans", () => {
  it("Kern-App- und Druckdateien setzen Geist vor Instrument Sans (Ausnahmen dokumentiert in SCHRIFT_AUSNAHMEN)", () => {
    const verstoesse = [];
    for (const rel of SCHRIFT_PFLICHTDATEIEN) {
      verstoesse.push(...findeSchriftVorrangVerstoesse(lies(rel), rel));
    }
    expect(verstoesse).toEqual([]);
    for (const [rel, grund] of Object.entries(SCHRIFT_AUSNAHMEN)) {
      expect(existsSync(path.join(WURZEL, rel)), `Ausnahme fehlt: ${rel}`).toBe(true);
      expect(grund.length, `Grund fehlt: ${rel}`).toBeGreaterThan(20);
    }

    const schriftCss = lies("src/schrift.css");
    expect(existsSync(path.join(WURZEL, "src/crystal15/Geist.woff2"))).toBe(true);
    expect(schriftCss).toMatch(/@font-face\s*\{[^}]*font-family:\s*"Geist";[^}]*url\("\.\/crystal15\/Geist\.woff2"\)/s);
    expect(lies("src/ui/schriftart.js")).toContain("export const FONT = V4_SCHRIFT.familie;");
    expect(V4_SCHRIFT.familie.startsWith("Geist,")).toBe(true);
    expect(V4_SCHRIFT.familie.indexOf("Geist")).toBeLessThan(V4_SCHRIFT.familie.indexOf("Instrument Sans"));
    expect(lies("src/main.jsx")).toContain('fontFamily: "var(--v4-schrift)"');
    expect(lies("src/App.jsx")).toContain('fontFamily: "var(--v4-schrift)"');
    expect(lies("src/ansichten/kommandoleiste.jsx")).toContain('fontFamily: "inherit"');
    expect(lies("src/ansichten/schnellbesetzung.jsx")).toContain('fontFamily: "inherit"');
    const druck = lies("server/lib/crystal-druckmarke.mjs");
    expect(druck).toMatch(/CRYSTAL_DRUCK_FONT\s*=\s*"Geist,/);
    expect(druck).toMatch(/CRYSTAL_WORD_FONT\s*=\s*"Geist,/);
  });
});

describe("CR-14-GUARD 4: Keine undefinierten --v4-violet*-Tokens", () => {
  it("in src/ existiert keine Referenz auf --v4-violet*", () => {
    const funde = [];
    for (const rel of sammleDateien("src", SRC_ENDUNG_RE)) {
      funde.push(...findeVioletTokens(lies(rel), rel));
    }
    expect(funde).toEqual([]);
  });
});

describe("CR-14-GUARD 5: Keine icon-v4-Referenzen ab public/icon-c15-*.png (hasC15Icons)", () => {
  /* Wirkbedingung hasC15Icons: Erst sobald mindestens eine public/icon-c15-*.png
     vorhanden ist (ab CR-13-FIX / PR #762), sind 0 icon-v4--Referenzen in
     public/manifest.webmanifest, index.html, public/sw.js und src/ zulässig.
     So bleibt dieser Stand vor CR-13-FIX ohne skip grün und schlägt nach dem
     Merge von CR-13-FIX sofort bei jeder immutable-Kollision an. */
  it("verhindert icon-v4--Kollisionen sobald icon-c15-*.png ausgeliefert werden", () => {
    const c15Icons = readdirSync(path.join(WURZEL, "public")).filter((n) => /^icon-c15-.*\.png$/.test(n));
    const hasC15Icons = c15Icons.length > 0;
    const manifestText = lies("public/manifest.webmanifest");
    const manifest = JSON.parse(manifestText);
    expect(Array.isArray(manifest.icons) && manifest.icons.some((i) => i.src === "/icon.svg")).toBe(true);

    const ziele = [
      "public/manifest.webmanifest",
      "index.html",
      "public/sw.js",
      ...sammleDateien("src", SRC_ENDUNG_RE),
    ].map((rel) => [rel, rel === "public/manifest.webmanifest" ? manifestText : lies(rel)]);
    expect(pruefeIconV4Guard(ziele, hasC15Icons)).toEqual([]);
  });
});

describe("CR-14-GUARD 6: Negativ-Selbsttest der Wächter-Helferfunktionen", () => {
  it("findeAltPetrol erkennt 6-/8-stellige Alt-Hexwerte und alte Logo-SVGs (mit und ohne führendes /)", () => {
    const synthetisch = [
      "a{color:#0B7C7C;background:#10222a}",
      "b{border-color:#017070;outline-color:#0F766E;box-shadow:0 0 0 #01707080}",
      "c{fill:#2C4E5C;stroke:#3e6478}",
      '<img src="/centric-bildmarke.svg"><img src="centric-logo.svg"><img src="assets/centric-wortmarke-v3.svg">',
    ].join("\n");
    expect(findeAltPetrol(synthetisch, "src/probe.css")).toHaveLength(10);
    expect(findeAltPetrol("a{color:#01707080}", "src/alpha.css")).toEqual(["src/alpha.css:1: #01707080"]);
    expect(findeAltPetrol('<img src="centric-logo.svg">', "src/logo.jsx")).toEqual(["src/logo.jsx:1: centric-logo.svg"]);
    expect(findeAltPetrol("a{color:#1f4e99;background:#8f412b}<img src='/marke/centric15-logo.svg'>", "src/ok.css")).toEqual([]);
  });

  it("Allowlist für aushang.js und pruefung.jsx ist zeilen-, muster- und mengenexakt gepinnt", () => {
    const aushangDoppelt = `${"\n".repeat(22)}  "#017070": "#1f4e99",\n  "#017070": "#1f4e99",`;
    expect(findeAltPetrol(aushangDoppelt, "src/lib/aushang.js")).toEqual(["src/lib/aushang.js:24: #017070"]);
    const aushangAlpha = `${"\n".repeat(22)}  "#01707080": "#1f4e99",`;
    expect(findeAltPetrol(aushangAlpha, "src/lib/aushang.js")).toEqual(["src/lib/aushang.js:23: #01707080"]);
    const aushangOk = `${"\n".repeat(22)}  "#017070": "#1f4e99",\n  "#0f766e": "#126369",`;
    expect(findeAltPetrol(aushangOk, "src/lib/aushang.js")).toEqual([]);

    const pruefungZeilen = Array(5050).fill("");
    pruefungZeilen[5042] = '      pool: false, farbe: "#017070" }],';
    pruefungZeilen[5048] = '        pause: 30, farbe: "#017070", ort: "", posten: false, quelle: null,';
    expect(findeAltPetrol(pruefungZeilen.join("\n"), "src/pruefung.jsx")).toEqual([]);
    pruefungZeilen[10] = '/* Kommentar mit #017070 */';
    expect(findeAltPetrol(pruefungZeilen.join("\n"), "src/pruefung.jsx")).toEqual(["src/pruefung.jsx:11: #017070"]);
  });

  it("extrahiereAusgabeTeilePython ignoriert Kommentare, ohne bei ungeschlossenem /* folgenden Code zu blinden", () => {
    const py = [
      "# Kommentar: ehemals #0B7C7C",
      'ANKER = "  /* Preisrechner"',
      'HTML = "<div style=\'color:#0B7C7C\'>x</div>"',
      'CSS = """',
      "/* früher #10222A */",
      ".kopf { color: #017070; }",
      '"""',
      'REST = "<!-- ehemals #2C4E5C --><div>ok</div>"',
    ].join("\n");
    expect(findeAltPetrol(py, "website/build.py", { pythonAusgabeNur: true })).toEqual([
      "website/build.py:3: #0B7C7C",
      "website/build.py:6: #017070",
    ]);
  });

  it("findeVioletTokens, findeSchriftVorrangVerstoesse und pruefeIconV4Guard schlagen beweisbar an", () => {
    expect(findeVioletTokens("color:var(--v4-violet);bg:var(--v4-violet-bg);", "src/x.css")).toHaveLength(2);
    expect(findeVioletTokens("color:var(--v4-nacht);", "src/x.css")).toEqual([]);

    expect(findeSchriftVorrangVerstoesse('body{font-family:"Instrument Sans","Geist",sans-serif;}', "src/x.css")).toHaveLength(1);
    expect(findeSchriftVorrangVerstoesse('const s = { fontFamily: "\'Instrument Sans\', sans-serif" };', "src/x.jsx")).toHaveLength(1);
    expect(findeSchriftVorrangVerstoesse('/* früher Instrument Sans */\n@font-face{font-family:"Instrument Sans";src:url(x.woff2);}\nbody{font-family:"Geist","Instrument Sans",sans-serif;}', "src/x.css")).toEqual([]);

    const eintraege = [["public/manifest.webmanifest", '{"icons":[{"src":"/icon-v4-192.png"}]}']];
    expect(pruefeIconV4Guard(eintraege, true)).toEqual(["public/manifest.webmanifest:1: icon-v4-192.png"]);
    expect(pruefeIconV4Guard(eintraege, false)).toEqual([]);
    expect(pruefeIconV4Guard([["public/manifest.webmanifest", '{"icons":[{"src":"/icon-c15-192.png"}]}']], true)).toEqual([]);
  });
});
