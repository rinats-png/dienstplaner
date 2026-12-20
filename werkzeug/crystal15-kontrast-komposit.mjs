/* ==========================================================================
   CRYSTAL 1.5 — COMPOSITED-CONTRAST-PRÜFMODUL (W73 / W14, V3 § 13)

   Berechnet WCAG-2.2-AA-Kontraste über der tatsächlich zusammengesetzten
   Hintergrundfarbe per exaktem Porter-Duff Source-Over Alpha-Compositing:
     - Alle 3 Glasintensitäten (dezent, standard, intensiv)
     - Crystal Light (hell) & Midnight Amber (dunkel)
     - Hellste & dunkelste Aurora-Lichtpunkte des Hintergrunds (zusammengesetzt
       über grundStuetzen inkl. radial-gradient-Hotspots & Konturstreifen)
     - Reflex-/Lichtstreif-Überlagerungen (glanz, glanzHell, streifen)
     - Barrierefreiheitsmodi: feldmodus, prefers-contrast: more,
       prefers-reduced-transparency: reduce, forced-colors: active
     - Fließtext >= 4,5:1 | Großtext & UI-Grenzen / Fokus >= 3,0:1

   Reines Analysewerkzeug: liest src/v4/tokens.js & src/crystal15/crystal.css,
   verändert keine Tokens und rechnet Schwachpunkte NICHT still weg.

   Aufruf:
     node werkzeug/crystal15-kontrast-komposit.mjs
     node werkzeug/crystal15-kontrast-komposit.mjs --bericht <pfad.md>
     node werkzeug/crystal15-kontrast-komposit.mjs --json
   ========================================================================== */

import { readFileSync, writeFileSync, mkdirSync, readdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import {
  V4_FARBEN,
  V4_CRYSTAL,
  V4_MODI,
  V4_SEITENLEISTE,
} from "../src/v4/tokens.js";

const WURZEL = join(dirname(fileURLToPath(import.meta.url)), "..");
const CRYSTAL_CSS_PFAD = join(WURZEL, "src/crystal15/crystal.css");

const KEBAB_MAP = {
  "var(--v4-flaeche)": "flaeche",
  "var(--v4-flaeche-still)": "flaecheStill",
  "var(--v4-bg)": "bg",
  "var(--v4-glas-grund)": "glasGrund",
  "var(--v4-sidebar)": "sidebar",
  "var(--v4-line-stark)": "lineStark",
  "var(--v4-accent)": "accent",
  "var(--v4-auf-akzent)": "aufAkzent",
};

const clamp01 = (x) => Math.max(0, Math.min(1, x));

/** Parst Hex (#rgb/#rgba/#rrggbb/#rrggbbaa), rgb()/rgba(), transparent, color-mix(..., transparent) und bekannte var(--v4-*). */
export function parseFarbe(wert, palette = null) {
  if (typeof wert !== "string") return null;
  const s = wert.trim().toLowerCase();
  if (!s || s === "none") return null;
  if (s === "transparent") return { r: 0, g: 0, b: 0, a: 0 };

  if (s.startsWith("var(") && palette) {
    const key = KEBAB_MAP[s];
    if (key) {
      const ziel = key === "glasGrund" ? palette.flaeche : palette[key];
      return ziel ? parseFarbe(ziel, palette) : null;
    }
    return null;
  }

  /* color-mix(in srgb, #f5f1e9 58%, transparent) */
  const cm = /^color-mix\(\s*in\s+srgb\s*,\s*([^,]+?)\s+([0-9.]+)%\s*,\s*transparent\s*\)$/.exec(s);
  if (cm) {
    const basis = parseFarbe(cm[1].trim(), palette);
    if (!basis) return null;
    const pct = clamp01(Number(cm[2]) / 100);
    return { r: basis.r, g: basis.g, b: basis.b, a: basis.a * pct };
  }

  /* Hex */
  const hx = /^#([0-9a-f]{3}|[0-9a-f]{4}|[0-9a-f]{6}|[0-9a-f]{8})$/.exec(s);
  if (hx) {
    let h = hx[1];
    if (h.length === 3 || h.length === 4) h = [...h].map((c) => c + c).join("");
    const r = parseInt(h.slice(0, 2), 16);
    const g = parseInt(h.slice(2, 4), 16);
    const b = parseInt(h.slice(4, 6), 16);
    const a = h.length === 8 ? parseInt(h.slice(6, 8), 16) / 255 : 1;
    return { r, g, b, a };
  }

  /* rgb() / rgba() (Komma- oder Leerzeichen-Syntax) */
  const rg = /^rgba?\(\s*([0-9.]+)[\s,]+([0-9.]+)[\s,]+([0-9.]+)(?:[\s,/]+([0-9.]+%?))?\s*\)$/.exec(s);
  if (rg) {
    const r = Math.max(0, Math.min(255, Number(rg[1])));
    const g = Math.max(0, Math.min(255, Number(rg[2])));
    const b = Math.max(0, Math.min(255, Number(rg[3])));
    let a = 1;
    if (rg[4] !== undefined) {
      a = rg[4].endsWith("%") ? clamp01(Number(rg[4].slice(0, -1)) / 100) : clamp01(Number(rg[4]));
    }
    return { r, g, b, a };
  }

  return null;
}

/** Exaktes Porter-Duff Source-Over Alpha-Compositing: src über dst (im sRGB-Raum, wie CSS-Compositor). */
export function porterDuffUeber(src, dst) {
  const sa = clamp01(src.a);
  const da = clamp01(dst.a);
  const outA = sa + da * (1 - sa);
  if (outA <= 0) return { r: 0, g: 0, b: 0, a: 0 };
  const r = (src.r * sa + dst.r * da * (1 - sa)) / outA;
  const g = (src.g * sa + dst.g * da * (1 - sa)) / outA;
  const b = (src.b * sa + dst.b * da * (1 - sa)) / outA;
  return { r, g, b, a: outA };
}

/** Faltet eine CSS-Layer-Liste (oberste Schicht zuerst -> von unten nach oben compositen). */
export function falteSchichten(schichtenVonOben, basisOpaque) {
  let acc = { ...basisOpaque, a: 1 };
  for (let i = schichtenVonOben.length - 1; i >= 0; i--) {
    const s = schichtenVonOben[i];
    if (!s || s.a <= 0) continue;
    acc = porterDuffUeber(s, acc);
  }
  return acc;
}

/** Relative Luminanz nach WCAG 2.2 (0..1). */
export function relativeLuminanz(c) {
  const lin = (v) => {
    const x = clamp01(v / 255);
    return x <= 0.04045 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * lin(c.r) + 0.7152 * lin(c.g) + 0.0722 * lin(c.b);
}

/** Kontrastverhältnis nach WCAG 2.2 (1..21). */
export function kontrastVerhaeltnis(vordergrund, hintergrund) {
  const fg = vordergrund.a < 1 ? porterDuffUeber(vordergrund, hintergrund) : vordergrund;
  const l1 = relativeLuminanz(fg);
  const l2 = relativeLuminanz(hintergrund);
  return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
}

export function zuHex(c) {
  const h = (n) => Math.round(Math.max(0, Math.min(255, n))).toString(16).padStart(2, "0");
  return `#${h(c.r)}${h(c.g)}${h(c.b)}`;
}

/** Extrahiert sämtliche Farb-Stops eines CSS-Hintergrund-Strings (radial-/linear-gradient, Hex, rgba, color-mix, var). */
export function farbenAusGradient(cssWert, palette) {
  if (typeof cssWert !== "string") return [];
  const funde = [];
  const muster = /color-mix\([^)]+\)|var\([^)]+\)|rgba?\([^)]+\)|#[0-9a-fA-F]{3,8}\b/g;
  for (const m of cssWert.matchAll(muster)) {
    const c = parseFarbe(m[0], palette);
    if (c && c.a > 0) funde.push({ roh: m[0], farbe: c });
  }
  return funde;
}

/** Trennt Top-Level-CSS-Background-Layer (durch Kommas außerhalb von Klammern getrennt). */
export function backgroundLayerTrennen(cssWert) {
  if (typeof cssWert !== "string") return [];
  const layer = [];
  let tiefe = 0;
  let start = 0;
  for (let i = 0; i < cssWert.length; i++) {
    const ch = cssWert[i];
    if (ch === "(") tiefe++;
    else if (ch === ")") tiefe = Math.max(0, tiefe - 1);
    else if (ch === "," && tiefe === 0) {
      layer.push(cssWert.slice(start, i).trim());
      start = i + 1;
    }
  }
  const rest = cssWert.slice(start).trim();
  if (rest) layer.push(rest);
  return layer;
}

/**
 * Ermittelt alle relevanten Hintergrundpunkte (grundStuetzen + hellste/dunkelste
 * zusammengesetzte Aurora-Hotspots aus allen radial-/linear-gradient-Layern).
 */
export function hintergrundPunkteBestimmen(thema, palette, grundCss) {
  const stuetzen = V4_CRYSTAL[thema].grundStuetzen.map((hex) => ({
    label: `stuetze:${hex}`,
    farbe: parseFarbe(hex, palette),
  }));
  if (!grundCss || grundCss === "none") {
    return [
      { label: "opak:flaeche", farbe: parseFarbe(palette.flaeche, palette) },
      { label: "opak:bg", farbe: parseFarbe(palette.bg, palette) },
    ];
  }

  const allePunkte = [...stuetzen];
  const layer = backgroundLayerTrennen(grundCss);
  /* Jeder Aurora-Spot (transparente radial-gradient-Schicht über einer Stützfarbe) */
  for (const l of layer) {
    const farben = farbenAusGradient(l, palette);
    for (const f of farben) {
      if (f.farbe.a >= 0.999) {
        allePunkte.push({ label: `aurora:${f.roh}`, farbe: f.farbe });
      } else {
        for (const s of stuetzen) {
          const komp = porterDuffUeber(f.farbe, s.farbe);
          allePunkte.push({ label: `aurora:${f.roh}@${zuHex(s.farbe)}`, farbe: komp });
        }
      }
    }
  }

  allePunkte.sort((a, b) => relativeLuminanz(a.farbe) - relativeLuminanz(b.farbe));
  const dunkelste = allePunkte[0];
  const hellste = allePunkte[allePunkte.length - 1];

  /* Stützpunkte + hellster & dunkelster zusammengesetzter Aurora-Lichtpunkt (eindeutig nach Hex). */
  const map = new Map();
  for (const s of stuetzen) map.set(zuHex(s.farbe), s);
  map.set(`min:${zuHex(dunkelste.farbe)}`, { label: `aurora-min(${dunkelste.label})`, farbe: dunkelste.farbe });
  map.set(`max:${zuHex(hellste.farbe)}`, { label: `aurora-max(${hellste.label})`, farbe: hellste.farbe });
  return [...map.values()];
}

/**
 * Erzeugt alle zusammengesetzten Oberflächen-Farbwerte einer CSS-Schichtfolge
 * (z. B. `glas` mit `radial-gradient` + `linear-gradient`) über einem Hintergrundpunkt.
 */
function flaechenFarbenUeber(flaechenCss, palette, hintergrund, extras = []) {
  const layer = backgroundLayerTrennen(flaechenCss);
  if (!layer.length) return [];

  /* Basis-Layer (letzter Layer, meist linear-gradient): jeder Stop repräsentiert eine Ecke der Karte. */
  const basisLayer = layer[layer.length - 1];
  const basisStops = farbenAusGradient(basisLayer, palette);
  const basisErgebnisse = (basisStops.length ? basisStops : [{ roh: flaechenCss, farbe: { r: 0, g: 0, b: 0, a: 0 } }])
    .map((s) => ({
      stopLabel: s.roh,
      farbe: porterDuffUeber(s.farbe, hintergrund),
    }));

  /* Optionale obere Layer (z. B. radial-gradient Glanz auf glas oder explizite extras glanz/glanzHell/streifen). */
  const ergebnisse = [...basisErgebnisse];
  const obereStops = [];
  for (let i = 0; i < layer.length - 1; i++) {
    for (const s of farbenAusGradient(layer[i], palette)) obereStops.push(s);
  }
  for (const e of extras) {
    const c = parseFarbe(e.wert, palette);
    if (c && c.a > 0) obereStops.push({ roh: `${e.name}:${e.wert}`, farbe: c });
  }
  for (const b of basisErgebnisse) {
    for (const o of obereStops) {
      ergebnisse.push({
        stopLabel: `${b.stopLabel}+${o.roh}`,
        farbe: porterDuffUeber(o.farbe, b.farbe),
      });
    }
  }
  return ergebnisse;
}

/** Baut die effektive Crystal- & Farb-Konfiguration für (thema, intensitaet, modus). */
export function konfigurationFuer(thema, intensitaet, modus) {
  let palette = { ...V4_FARBEN[thema] };
  let crystal = { ...V4_CRYSTAL[thema] };

  if (intensitaet === "dezent" || intensitaet === "intensiv") {
    crystal = { ...crystal, ...V4_MODI.glasIntensitaet[intensitaet].crystal[thema] };
  }
  if (modus === "prefers-reduced-transparency" || modus === "forced-colors") {
    crystal = { ...crystal, ...V4_MODI.transparenz.crystal };
  }
  if (modus === "feldmodus" || modus === "prefers-contrast:more") {
    palette = { ...palette, ...V4_MODI.kontrast.farben[thema] };
    crystal = { ...crystal, ...V4_MODI.kontrast.crystal };
  }
  return { palette, crystal };
}

/** Prüft strukturelle Rückfälle in src/crystal15/crystal.css (ohne es zu ändern). */
export function pruefeCrystalCssRueckfaelle() {
  const css = readFileSync(CRYSTAL_CSS_PFAD, "utf8");
  return {
    hatFeldmodus: /\.feldmodus/.test(css),
    hatReducedTransparency: /prefers-reduced-transparency:\s*reduce/.test(css),
    hatForcedColors: /forced-colors:\s*active/.test(css),
    hatOhneBackdropFilter: /@supports\s+not\s*\(\s*\(backdrop-filter/.test(css),
    hatBackdropNoneImRueckfall: /backdrop-filter:\s*none/.test(css),
  };
}

const TEXT_TOKENS = [
  { key: "text", min: 4.5, art: "fliesstext" },
  { key: "dim", min: 4.5, art: "fliesstext" },
  { key: "aus", min: 4.5, art: "fliesstext" },
  { key: "accent", min: 4.5, art: "fliesstext" },
  { key: "ok", min: 4.5, art: "fliesstext" },
  { key: "warn", min: 4.5, art: "fliesstext" },
  { key: "danger", min: 4.5, art: "fliesstext" },
  { key: "info", min: 4.5, art: "fliesstext" },
  { key: "frueh", min: 4.5, art: "fliesstext" },
  { key: "spaet", min: 4.5, art: "fliesstext" },
  { key: "nacht", min: 4.5, art: "fliesstext" },
  { key: "steuer", min: 3.0, art: "ui-grenze" },
  { key: "focus", min: 3.0, art: "ui-grenze" },
];

const LEISTE_TOKENS = [
  { label: "seitenleiste.schrift", wert: V4_SEITENLEISTE.schrift, min: 4.5, art: "fliesstext" },
  { label: "seitenleiste.schriftLeise", wert: V4_SEITENLEISTE.schriftLeise, min: 4.5, art: "fliesstext" },
  { label: "seitenleiste.schriftFuss", wert: V4_SEITENLEISTE.schriftFuss, min: 4.5, art: "fliesstext" },
  { label: "seitenleiste.schriftGruppe", wert: V4_SEITENLEISTE.schriftGruppe, min: 4.5, art: "fliesstext" },
  { label: "seitenleiste.schriftKlein", wert: V4_SEITENLEISTE.schriftKlein, min: 4.5, art: "fliesstext" },
];

const KARTEN_FLAECHEN = ["glas", "glasLeicht", "glasStark", "kopf", "kopfFlaeche", "kleinFlaeche"];

/**
 * Führt die vollständige Composited-Contrast-Prüfung über alle Themen,
 * Glasintensitäten, Modi und Aurora-Hintergrundpunkte durch.
 */
export function pruefeKompositKontrast() {
  const themen = ["hell", "dunkel"];
  const intensitaeten = ["dezent", "standard", "intensiv"];
  const modi = [
    "normal",
    "feldmodus",
    "prefers-contrast:more",
    "prefers-reduced-transparency",
    "forced-colors",
  ];

  const schwachpunkte = [];
  const gruppen = new Map();
  let gesamt = 0;
  let bestanden = 0;

  for (const thema of themen) {
    for (const intensitaet of intensitaeten) {
      for (const modus of modi) {
        const { palette, crystal } = konfigurationFuer(thema, intensitaet, modus);
        const hgPunkte = hintergrundPunkteBestimmen(thema, palette, crystal.grund);
        const gKey = `${thema}|${intensitaet}|${modus}`;
        const gStat = { thema, intensitaet, modus, gesamt: 0, bestanden: 0, verfehlt: 0, minText: 21, minUi: 21 };

        const bewerte = (flaeche, hgLabel, stopLabel, fgToken, fgFarbe, bgFarbe, min, art) => {
          const ratio = kontrastVerhaeltnis(fgFarbe, bgFarbe);
          gesamt++;
          gStat.gesamt++;
          if (art === "fliesstext") gStat.minText = Math.min(gStat.minText, ratio);
          else gStat.minUi = Math.min(gStat.minUi, ratio);
          if (ratio >= min) {
            bestanden++;
            gStat.bestanden++;
          } else {
            gStat.verfehlt++;
            schwachpunkte.push({
              thema,
              intensitaet,
              modus,
              flaeche,
              hintergrund: hgLabel,
              stop: stopLabel,
              token: fgToken,
              art,
              min,
              kontrast: Math.round(ratio * 100) / 100,
              fgHex: zuHex(fgFarbe),
              bgHex: zuHex(bgFarbe),
            });
          }
        };

        /* 1. Karten-/Kopf-/Kleinflächen inkl. Reflex- und Lichtstreif-Überlagerungen */
        for (const fl of KARTEN_FLAECHEN) {
          const css = crystal[fl];
          if (!css) continue;
          const extras = (fl === "glas" || fl === "glasLeicht" || fl === "glasStark") && modus === "normal"
            ? [
              { name: "glanz", wert: crystal.glanz },
              { name: "glanzHell", wert: crystal.glanzHell },
              { name: "streifen", wert: crystal.streifen },
            ]
            : [];

          for (const hg of hgPunkte) {
            const schichten = flaechenFarbenUeber(css, palette, hg.farbe, extras);
            for (const s of schichten) {
              for (const tok of TEXT_TOKENS) {
                const fg = parseFarbe(palette[tok.key], palette);
                if (!fg) continue;
                bewerte(fl, hg.label, s.stopLabel, tok.key, fg, s.farbe, tok.min, tok.art);
              }
            }
          }
        }

        /* 2. Seitenleiste (dunkles Glas in beiden Themes) */
        for (const hg of hgPunkte) {
          const leisteSchichten = flaechenFarbenUeber(crystal.leiste, palette, hg.farbe);
          for (const s of leisteSchichten) {
            for (const lt of LEISTE_TOKENS) {
              const fg = parseFarbe(lt.wert, palette);
              if (!fg) continue;
              bewerte("leiste", hg.label, s.stopLabel, lt.label, fg, s.farbe, lt.min, lt.art);
            }
            const akzentD = parseFarbe(palette.akzentAufDunkel, palette);
            if (akzentD) bewerte("leiste", hg.label, s.stopLabel, "akzentAufDunkel", akzentD, s.farbe, 4.5, "fliesstext");
          }
        }

        /* 3. Akzentknopf (knopf auf akzentFlaeche) */
        const knopfFg = parseFarbe(crystal.knopf, palette);
        if (knopfFg) {
          for (const s of flaechenFarbenUeber(crystal.akzentFlaeche, palette, parseFarbe(palette.flaeche, palette))) {
            bewerte("akzentFlaeche", "basis", s.stopLabel, "knopf", knopfFg, s.farbe, 4.5, "fliesstext");
          }
        }

        gruppen.set(gKey, gStat);
      }
    }
  }

  /* Verdichtung der schlimmsten Schwachpunkte je eindeutigem (thema, intensitaet, modus, flaeche, token). */
  const worstMap = new Map();
  for (const sp of schwachpunkte) {
    const k = `${sp.thema}|${sp.intensitaet}|${sp.modus}|${sp.flaeche}|${sp.token}`;
    const alt = worstMap.get(k);
    if (!alt || sp.kontrast < alt.kontrast) worstMap.set(k, sp);
  }
  const schlimmste = [...worstMap.values()].sort((a, b) => a.kontrast - b.kontrast);

  return {
    gesamt,
    bestanden,
    verfehlt: gesamt - bestanden,
    eindeutigeSchwachpunkte: schlimmste.length,
    schlimmste,
    gruppen: [...gruppen.values()],
    crystalCssPruefung: pruefeCrystalCssRueckfaelle(),
  };
}

/**
 * Fokusindikator-Kontrast (WCAG 2.2 AA 1.4.11 / 2.4.11 / DS-F1 A):
 * Prüft `--v4-focus` und den Doppelring (`max(--v4-focus, --v4-focus-innen)`)
 * gegen zusammengesetzte Glasflächen (Light & Midnight × 3 Intensitäten × Aurora-Min/Max).
 */
export function pruefeFokusKontrast() {
  const themen = ["hell", "dunkel"];
  const intensitaeten = ["dezent", "standard", "intensiv"];
  const modi = ["normal", "feldmodus", "prefers-contrast:more", "prefers-reduced-transparency", "forced-colors"];
  const flaechen = [...KARTEN_FLAECHEN, "leiste", "akzentFlaeche"];
  const schwachpunkteEinfach = [];
  const schwachpunkteDoppelring = [];
  let gesamt = 0;

  for (const thema of themen) {
    for (const intensitaet of intensitaeten) {
      for (const modus of modi) {
        const { palette, crystal } = konfigurationFuer(thema, intensitaet, modus);
        const focusFg = parseFarbe(palette.focus, palette);
        const innenFg = parseFarbe(palette.focusInnen, palette);
        const hgPunkte = hintergrundPunkteBestimmen(thema, palette, crystal.grund);

        for (const fl of flaechen) {
          const css = crystal[fl];
          if (!css) continue;
          const extras = (fl === "glas" || fl === "glasLeicht" || fl === "glasStark") && modus === "normal"
            ? [{ name: "glanz", wert: crystal.glanz }, { name: "glanzHell", wert: crystal.glanzHell }, { name: "streifen", wert: crystal.streifen }]
            : [];
          const punkte = fl === "akzentFlaeche" ? [{ label: "basis", farbe: parseFarbe(palette.flaeche, palette) }] : hgPunkte;
          for (const hg of punkte) {
            for (const s of flaechenFarbenUeber(css, palette, hg.farbe, extras)) {
              const rFocus = kontrastVerhaeltnis(focusFg, s.farbe);
              const rInnen = kontrastVerhaeltnis(innenFg, s.farbe);
              const rDoppel = Math.max(rFocus, rInnen);
              gesamt++;
              if (rFocus < 3.0) {
                schwachpunkteEinfach.push({
                  thema, intensitaet, modus, flaeche: fl, hintergrund: hg.label,
                  kontrast: Math.round(rFocus * 100) / 100,
                  innenKontrast: Math.round(rInnen * 100) / 100,
                  doppelKontrast: Math.round(rDoppel * 100) / 100,
                  focusHex: zuHex(focusFg), bgHex: zuHex(s.farbe),
                });
              }
              if (rDoppel < 3.0) {
                schwachpunkteDoppelring.push({
                  thema, intensitaet, modus, flaeche: fl, hintergrund: hg.label,
                  kontrast: Math.round(rDoppel * 100) / 100,
                  focusHex: zuHex(focusFg), innenHex: zuHex(innenFg), bgHex: zuHex(s.farbe),
                });
              }
            }
          }
        }
      }
    }
  }

  const verdichte = (liste) => {
    const m = new Map();
    for (const x of liste) {
      const k = `${x.thema}|${x.intensitaet}|${x.modus}|${x.flaeche}`;
      if (!m.has(k) || x.kontrast < m.get(k).kontrast) m.set(k, x);
    }
    return [...m.values()].sort((a, b) => a.kontrast - b.kontrast);
  };

  const einfachSchlimmste = verdichte(schwachpunkteEinfach);
  const doppelSchlimmste = verdichte(schwachpunkteDoppelring);
  return {
    gesamt,
    einfachVerfehlt: schwachpunkteEinfach.length,
    einfachEindeutig: einfachSchlimmste.length,
    einfachSchlimmste,
    doppelVerfehlt: schwachpunkteDoppelring.length,
    doppelSchlimmste,
  };
}

/**
 * WCAG 1.4.12 Textabstands- & 200%-Reflow-Statikprüfung:
 * Findet CSS-Regeln mit `overflow: hidden` + fester `height` (px) sowie feste `height` auf Eingaben/Textcontainern
 * in `src/crystal15/` und `src/app/` (ohne Dateien zu verändern).
 */
export function pruefeReflowTextabstand() {
  const dateien = [
    "src/crystal15/crystal.css",
    "src/crystal15/rabatte.css",
    "src/crystal15/zahlungsstatus.css",
    "src/crystal15/betreiber-mobil.css",
    "src/crystal15/PlanGlas.jsx",
    "src/app/rahmen-stil.js",
    "src/app/start-stil.js",
  ];
  const befunde = [];
  let gepruefteRegeln = 0;

  for (const rel of dateien) {
    let inhalt;
    try { inhalt = readFileSync(join(WURZEL, rel), "utf8"); } catch { continue; }
    const ohneKom = inhalt.replace(/\/\*[\s\S]*?\*\//g, "");
    const regelRe = /([^{};]+)\{([^{}]+)\}/g;
    for (const m of ohneKom.matchAll(regelRe)) {
      const selektor = m[1].trim().replace(/\s+/g, " ");
      const block = m[2];
      gepruefteRegeln++;
      const hatOverflowHidden = /overflow(?:-[xy])?\s*:\s*hidden\b/i.test(block);
      const heightMatch = /(?:^|[;\s])height\s*:\s*([0-9]+(?:\.[0-9]+)?px)\b/i.exec(block);
      const hatMinHeight = /min-height\s*:/i.test(block);
      if (heightMatch) {
        const px = Number(heightMatch[1].replace("px", ""));
        if (px <= 6 || /sr-only|nurLeser|clip|1px|punkt|balken|strich|dot|indikator|trenner|linie|bname/i.test(selektor)) {
          continue; // rein dekorativ oder Screenreader-Helper
        }
        if (hatOverflowHidden) {
          befunde.push({
            datei: rel,
            selektor: selektor.slice(0, 120),
            art: "overflow-hidden+fixe-height",
            wert: heightMatch[1],
            risiko: "hoch",
          });
        } else if (/\.(?:inp|sel|btn|bpille|tab|kopf|pill|pille|st-eintrag|st-aktion|c15-stufe)/i.test(selektor)) {
          const minMatch = /min-height\s*:\s*([0-9]+(?:\.[0-9]+)?px)\b/i.exec(block);
          const capped = !hatMinHeight || (minMatch && Number(minMatch[1].replace("px", "")) >= px);
          if (capped) {
            befunde.push({
              datei: rel,
              selektor: selektor.slice(0, 120),
              art: "fixe-height-textkontrolle",
              wert: heightMatch[1],
              risiko: "mittel",
            });
          }
        }
      }
    }
  }
  return { dateien: dateien.length, gepruefteRegeln, befunde };
}

/**
 * Lesendes Tastatur-/ARIA-/Reduced-Motion-Audit auf GlasSchicht.jsx, PlanGlas.jsx und startkacheln.jsx.
 */
export function pruefeKomponentenA11yAudit() {
  const lies = (rel) => readFileSync(join(WURZEL, rel), "utf8");
  const gs = lies("src/crystal15/GlasSchicht.jsx");
  const gr = lies("src/crystal15/glas-renderer.js");
  const pg = lies("src/crystal15/PlanGlas.jsx");
  const sk = lies("src/komponenten/startkacheln.jsx");

  const hinweise = [];
  if (!/aria-hidden="true"/.test(gs)) {
    hinweise.push({ datei: "src/crystal15/GlasSchicht.jsx", schwachpunkt: "Canvas ohne aria-hidden=\"true\"" });
  }
  if (!/prefers-reduced-motion/.test(gs + gr)) {
    hinweise.push({ datei: "src/crystal15/GlasSchicht.jsx", schwachpunkt: "Keine prefers-reduced-motion-Abschaltung gefunden" });
  }
  if (/\.filterleiste[^}]*height\s*:\s*36px/.test(pg)) {
    hinweise.push({ datei: "src/crystal15/PlanGlas.jsx", schwachpunkt: "Feste height: 36px auf .inp/.sel in .filterleiste (kann bei 200 % Text / 1.4.12 abschneiden)" });
  }
  if (/function SchichtChip[\s\S]{0,600}title=/.test(pg) && !/function SchichtChip[\s\S]{0,600}aria-label=/.test(pg)) {
    hinweise.push({ datei: "src/crystal15/PlanGlas.jsx", schwachpunkt: "SchichtChip nutzt title ohne aria-label (Touch/Vorlesesoftware)" });
  }
  const nichtButtonClick = [...sk.matchAll(/<(div|span|li|section|article)\b[^>]*onClick=/g)].map((m) => m[1]);
  if (nichtButtonClick.length) {
    hinweise.push({ datei: "src/komponenten/startkacheln.jsx", schwachpunkt: `Nicht-native Klickziele: ${nichtButtonClick.join(", ")}` });
  }

  return {
    glasSchicht: {
      canvasAriaHidden: /aria-hidden="true"/.test(gs),
      reducedMotionImRenderer: /prefers-reduced-motion/.test(gr),
      reducedTransparencyImRenderer: /prefers-reduced-transparency/.test(gr),
      contrastMoreImRenderer: /prefers-contrast/.test(gr),
      cleanupListenerVorhanden: /removeEventListener/.test(gs) && /mo\.disconnect\(\)/.test(gs),
      keineDauerSchleife: !/while\s*\(true\)|setInterval/.test(gs),
    },
    planGlas: {
      filterGruppeBenannt: /role="group"\s+aria-label=/.test(pg),
      touchZielMindest44: /pointer:coarse[\s\S]{0,200}var\(--v4-ziel\)/.test(pg),
      svgAriaHidden: /<svg[^>]*aria-hidden="true"/.test(pg),
      forcedColorsRueckfall: /forced-colors:active/.test(pg),
      schichtChipOhneAriaLabel: !/function SchichtChip[\s\S]{0,600}aria-label=/.test(pg),
      filterFixeHoehe36px: /\.filterleiste[^}]*height\s*:\s*36px/.test(pg),
    },
    startkacheln: {
      nativeButtonsVerwendet: /<button\b/.test(sk),
      nichtNativeKlickziele: nichtButtonClick.length,
      meterMitAria: /role="meter"[\s\S]{0,120}aria-valuetext=/.test(sk),
      tabelleMitAriaRollen: /role="table"/.test(sk) && /role="columnheader"/.test(sk),
      gaugeMitAriaLabel: /role="img"\s+aria-label=/.test(sk),
    },
    hinweise,
  };
}

/** Erzeugt den strukturierten Markdown-Befundbericht für R1/R2/R3. */
export function berichtAlsMarkdown(ergebnis, extra = {}) {
  const fokus = extra.fokus || pruefeFokusKontrast();
  const reflow = extra.reflow || pruefeReflowTextabstand();
  const audit = extra.audit || pruefeKomponentenA11yAudit();
  const website = extra.website || pruefeWebsiteKontrast();
  const restCss = extra.restCss || pruefeRestCssReflow();
  const zeilen = [
    "# Crystal 1.5 — Composited-Contrast-Befundbericht (W73 / Worker 14)",
    "",
    `- Quelle: \`src/v4/tokens.js\` & \`src/crystal15/crystal.css\``,
    `- Methode: Exaktes Porter-Duff Source-Over Alpha-Compositing (sRGB) + WCAG 2.2 AA (\`>= 4,5:1\` Fließtext, \`>= 3,0:1\` Großtext/UI-Grenzen)`,
    `- Geprüfte Kombinationen: **${ergebnis.gesamt}**`,
    `- Bestanden: **${ergebnis.bestanden}**`,
    `- Verfehlt: **${ergebnis.verfehlt}** (**${ergebnis.eindeutigeSchwachpunkte}** eindeutige \`(thema, intensitaet, modus, flaeche, token)\`-Paare)`,
    "",
    "## Strukturelle Rückfälle in `src/crystal15/crystal.css`",
    "",
    ...Object.entries(ergebnis.crystalCssPruefung).map(([k, v]) => `- \`${k}\`: ${v ? "OK" : "FEHLT"}`),
    "",
    "## Übersicht je `(Theme × Glasintensität × Modus)`",
    "",
    "| Theme | Intensität | Modus | Geprüft | Bestanden | Verfehlt | Min Text | Min UI |",
    "| --- | --- | --- | ---: | ---: | ---: | ---: | ---: |",
  ];
  for (const g of ergebnis.gruppen) {
    zeilen.push(
      `| ${g.thema} | ${g.intensitaet} | ${g.modus} | ${g.gesamt} | ${g.bestanden} | ${g.verfehlt} | ${g.minText.toFixed(2)}:1 | ${g.minUi.toFixed(2)}:1 |`,
    );
  }
  zeilen.push(
    "",
    "## Konkrete Schwachpunkte (Worst-Case je eindeutigem Token-Paar)",
    "",
  );
  if (!ergebnis.schlimmste.length) {
    zeilen.push("Keine Schwachpunkte unter WCAG 2.2 AA gefunden.");
  } else {
    zeilen.push(
      "| Kontrast | Soll | Art | Theme | Intensität | Modus | Fläche | Token | Vordergrund | Komposit-Hintergrund | Aurora-Punkt / Stop |",
      "| ---: | ---: | --- | --- | --- | --- | --- | --- | --- | --- | --- |",
    );
    for (const s of ergebnis.schlimmste) {
      zeilen.push(
        `| **${s.kontrast.toFixed(2)}:1** | ${s.min.toFixed(1)}:1 | ${s.art} | ${s.thema} | ${s.intensitaet} | ${s.modus} | \`${s.flaeche}\` | \`${s.token}\` | \`${s.fgHex}\` | \`${s.bgHex}\` | \`${s.hintergrund}\` / \`${s.stop}\` |`,
      );
    }
  }
  zeilen.push(
    "",
    "## Fokus-Kontrast & 200%-Reflow-/Textabstand-Audit (Runde 1b)",
    "",
    "### Fokusindikator-Kontrast (`--v4-focus` & Doppelring `--v4-focus-innen`, >= 3,0:1)",
    "",
    `- Geprüfte Fokus-Kombinationen: **${fokus.gesamt}**`,
    `- Einfachring (\`--v4-focus\`) verfehlt: **${fokus.einfachVerfehlt}** (**${fokus.einfachEindeutig}** eindeutige Paare)`,
    `- Doppelring (\`max(--v4-focus, --v4-focus-innen)\`) verfehlt: **${fokus.doppelVerfehlt}**`,
    "",
  );
  if (fokus.einfachSchlimmste.length) {
    zeilen.push(
      "| Einfachring | Innenring | Doppelring | Theme | Intensität | Modus | Fläche | Hintergrund |",
      "| ---: | ---: | ---: | --- | --- | --- | --- | --- |",
    );
    for (const f of fokus.einfachSchlimmste.slice(0, 15)) {
      zeilen.push(
        `| **${f.kontrast.toFixed(2)}:1** | ${f.innenKontrast.toFixed(2)}:1 | ${f.doppelKontrast.toFixed(2)}:1 | ${f.thema} | ${f.intensitaet} | ${f.modus} | \`${f.flaeche}\` | \`${f.hintergrund}\` |`,
      );
    }
    zeilen.push("");
  }

  zeilen.push(
    "### WCAG 1.4.12 Textabstands- & 200%-Reflow-Statikprüfung (`src/crystal15/`, `src/app/`)",
    "",
    `- Geprüfte Dateien: **${reflow.dateien}** | CSS-Regeln: **${reflow.gepruefteRegeln}** | Befunde: **${reflow.befunde.length}**`,
    "",
  );
  if (reflow.befunde.length) {
    zeilen.push(
      "| Risiko | Art | Höhe | Datei | Selektor |",
      "| --- | --- | ---: | --- | --- |",
    );
    for (const b of reflow.befunde) {
      zeilen.push(`| ${b.risiko} | \`${b.art}\` | \`${b.wert}\` | \`${b.datei}\` | \`${b.selektor}\` |`);
    }
    zeilen.push("");
  }

  zeilen.push(
    "### Tastatur- / ARIA- / Reduced-Motion-Audit (`GlasSchicht.jsx`, `PlanGlas.jsx`, `startkacheln.jsx`)",
    "",
    `- \`GlasSchicht.jsx\`: canvas \`aria-hidden\`: ${audit.glasSchicht.canvasAriaHidden ? "OK" : "FEHLT"}, \`prefers-reduced-motion\`: ${audit.glasSchicht.reducedMotionImRenderer ? "OK" : "FEHLT"}, \`prefers-reduced-transparency\`: ${audit.glasSchicht.reducedTransparencyImRenderer ? "OK" : "FEHLT"}, \`prefers-contrast\`: ${audit.glasSchicht.contrastMoreImRenderer ? "OK" : "FEHLT"}, Listener-Cleanup: ${audit.glasSchicht.cleanupListenerVorhanden ? "OK" : "FEHLT"}, keine Dauerschleife: ${audit.glasSchicht.keineDauerSchleife ? "OK" : "FEHLT"}`,
    `- \`PlanGlas.jsx\`: Filtergruppe benannt: ${audit.planGlas.filterGruppeBenannt ? "OK" : "FEHLT"}, Touch >= 44px: ${audit.planGlas.touchZielMindest44 ? "OK" : "FEHLT"}, SVG \`aria-hidden\`: ${audit.planGlas.svgAriaHidden ? "OK" : "FEHLT"}, \`forced-colors\`: ${audit.planGlas.forcedColorsRueckfall ? "OK" : "FEHLT"}, \`SchichtChip\` ohne \`aria-label\`: ${audit.planGlas.schichtChipOhneAriaLabel ? "OFFEN" : "OK"}, feste \`height: 36px\`: ${audit.planGlas.filterFixeHoehe36px ? "OFFEN" : "OK"}`,
    `- \`startkacheln.jsx\`: native Buttons: ${audit.startkacheln.nativeButtonsVerwendet ? "OK" : "FEHLT"}, nicht-native Klickziele: **${audit.startkacheln.nichtNativeKlickziele}**, \`role=meter\`: ${audit.startkacheln.meterMitAria ? "OK" : "FEHLT"}, \`role=table\`: ${audit.startkacheln.tabelleMitAriaRollen ? "OK" : "FEHLT"}, Gauge \`aria-label\`: ${audit.startkacheln.gaugeMitAriaLabel ? "OK" : "FEHLT"}`,
    "",
  );
  if (audit.hinweise.length) {
    for (const h of audit.hinweise) {
      zeilen.push(`- **${h.datei}**: ${h.schwachpunkt}`);
    }
  }

  zeilen.push(
    "",
    "## Website & Rest-CSS A11y-Audit (Runde 1c)",
    "",
    "### Website Composited-Contrast (`website/build.py` + `website/quelle/crystal.css`)",
    "",
    `- Geprüfte Kombinationen: **${website.gesamt}** | Bestanden: **${website.bestanden}** | Verfehlt: **${website.verfehlt}** (**${website.eindeutigeSchwachpunkte}** eindeutige Paare)`,
    "",
  );
  if (website.schlimmste.length) {
    zeilen.push(
      "| Kontrast | Soll | Art | Theme | Fläche | Token | Vordergrund | Komposit-Hintergrund | Aurora-Punkt |",
      "| ---: | ---: | --- | --- | --- | --- | --- | --- | --- |",
    );
    for (const s of website.schlimmste.slice(0, 30)) {
      zeilen.push(
        `| **${s.kontrast.toFixed(2)}:1** | ${s.min.toFixed(1)}:1 | ${s.art} | ${s.thema} | \`${s.flaeche}\` | \`${s.token}\` | \`${s.fgHex}\` | \`${s.bgHex}\` | \`${s.hintergrund}\` |`,
      );
    }
    zeilen.push("");
  }

  zeilen.push(
    "### WCAG 1.4.12 Reflow-/Fixed-Height-/Nowrap-Scan (`src/v4/`, `src/gestalt/`, `src/module/`, `website/quelle/`)",
    "",
    `- Geprüfte Dateien: **${restCss.dateien}** | Befunde gesamt: **${restCss.befunde.length}** (davon \`overflow-hidden+fixe-height\`: **${restCss.counts.overflowHiddenHeight}**, \`fixe-height-textkontrolle\`: **${restCss.counts.fixeHeight}**, \`white-space-nowrap\`: **${restCss.counts.nowrap}**)`,
    "",
  );
  if (restCss.befunde.length) {
    zeilen.push(
      "| Risiko | Art | Wert | Datei | Selektor |",
      "| --- | --- | --- | --- | --- |",
    );
    for (const b of restCss.befunde.slice(0, 40)) {
      zeilen.push(`| ${b.risiko} | \`${b.art}\` | \`${b.wert}\` | \`${b.datei}\` | \`${b.selektor}\` |`);
    }
    if (restCss.befunde.length > 40) {
      zeilen.push(`| … | *(+${restCss.befunde.length - 40} weitere in \`--json\`)* | | | |`);
    }
    zeilen.push("");
  }
  zeilen.push("");
  return zeilen.join("\n");
}

/** Parst das `CRYSTAL = { "hell": { ... }, "dunkel": { ... } }`-Objekt direkt aus `website/build.py`. */
export function ladeWebsiteTokens() {
  const py = readFileSync(join(WURZEL, "website/build.py"), "utf8");
  const start = py.indexOf("CRYSTAL = {");
  if (start === -1) throw new Error("CRYSTAL-Block in website/build.py nicht gefunden.");
  const ausschnitt = py.slice(start, py.indexOf("\n\ndef _token_werte", start));
  const tokens = { hell: {}, dunkel: {} };
  let aktThema = null;
  for (const zeile of ausschnitt.split("\n")) {
    const t = zeile.trim();
    if (t.startsWith('"hell":')) { aktThema = "hell"; continue; }
    if (t.startsWith('"dunkel":')) { aktThema = "dunkel"; continue; }
    if (!aktThema || t.startsWith("#")) continue;
    for (const m of t.matchAll(/"([a-z0-9-]+)"\s*:\s*"([^"]*)"/g)) {
      tokens[aktThema][m[1]] = m[2];
    }
  }
  return tokens;
}

/**
 * Composited-Contrast-Prüfung der Website (Light & Midnight Amber) über allen
 * Glasflächen (`web-glas-karte`, `web-glas-stark`, `web-glas-kopf`, `web-feld`, `web-hinweis`),
 * CTAs (`knopf`), Nav-Badges (`akzent-flaeche`) und Aurora-Hotspots (`bild` + `himmel`).
 */
export function pruefeWebsiteKontrast() {
  const webTokens = ladeWebsiteTokens();
  const schwachpunkte = [];
  let gesamt = 0;
  let bestanden = 0;

  const textPaare = [
    { key: "text", min: 4.5, art: "fliesstext" },
    { key: "text-dim", min: 4.5, art: "fliesstext" },
    { key: "text-schwach", min: 4.5, art: "fliesstext" },
    { key: "akzent", min: 4.5, art: "fliesstext" },
    { key: "ok", min: 4.5, art: "fliesstext" },
    { key: "warn", min: 4.5, art: "fliesstext" },
    { key: "kritisch", min: 4.5, art: "fliesstext" },
    { key: "fruh-text", min: 4.5, art: "fliesstext" },
    { key: "spat-text", min: 4.5, art: "fliesstext" },
    { key: "nacht-text", min: 4.5, art: "fliesstext" },
    { key: "steuer", min: 3.0, art: "ui-grenze" },
    { key: "fokus", min: 3.0, art: "ui-grenze" },
  ];

  for (const thema of ["hell", "dunkel"]) {
    const wt = webTokens[thema];
    const basisGrund = parseFarbe(wt.grund);
    const himmelStops = farbenAusGradient(wt.himmel, null).map((s) => ({
      label: `himmel:${s.roh}`,
      farbe: s.farbe.a >= 0.999 ? s.farbe : porterDuffUeber(s.farbe, basisGrund),
    }));
    const stuetzen = [{ label: `grund:${wt.grund}`, farbe: basisGrund }, ...himmelStops];
    const bildLayer = backgroundLayerTrennen(wt.bild);
    const alleHg = [...stuetzen];
    for (const l of bildLayer) {
      for (const f of farbenAusGradient(l, null)) {
        if (f.farbe.a >= 0.999) {
          alleHg.push({ label: `bild:${f.roh}`, farbe: f.farbe });
        } else {
          for (const st of stuetzen) {
            alleHg.push({ label: `bild:${f.roh}@${zuHex(st.farbe)}`, farbe: porterDuffUeber(f.farbe, st.farbe) });
          }
        }
      }
    }
    alleHg.sort((a, b) => relativeLuminanz(a.farbe) - relativeLuminanz(b.farbe));
    const hgPunkte = [
      { label: `grund:${wt.grund}`, farbe: basisGrund },
      { label: `aurora-min(${alleHg[0].label})`, farbe: alleHg[0].farbe },
      { label: `aurora-max(${alleHg[alleHg.length - 1].label})`, farbe: alleHg[alleHg.length - 1].farbe },
    ];

    const bewerte = (flaeche, hgLabel, token, fgFarbe, bgFarbe, min, art) => {
      const ratio = kontrastVerhaeltnis(fgFarbe, bgFarbe);
      gesamt++;
      if (ratio >= min) bestanden++;
      else {
        schwachpunkte.push({
          thema, flaeche, hintergrund: hgLabel, token, art, min,
          kontrast: Math.round(ratio * 100) / 100,
          fgHex: zuHex(fgFarbe), bgHex: zuHex(bgFarbe),
        });
      }
    };

    const glasFlaechen = ["web-glas-karte", "web-glas-stark", "web-glas-kopf", "web-feld", "web-hinweis"];
    for (const fl of glasFlaechen) {
      const css = wt[fl];
      if (!css) continue;
      const extras = fl === "web-glas-karte"
        ? [{ name: "glanz-licht", wert: wt["web-glanz-licht"] }, { name: "glanz-warm", wert: wt["web-glanz-warm"] }]
        : [];
      for (const hg of hgPunkte) {
        const schichten = flaechenFarbenUeber(css, null, hg.farbe, extras);
        for (const s of schichten) {
          for (const tp of textPaare) {
            const fg = parseFarbe(wt[tp.key]);
            if (fg) bewerte(fl, hg.label, tp.key, fg, s.farbe, tp.min, tp.art);
          }
        }
      }
    }

    /* CTA: knopf-text auf knopf */
    const knopfFg = parseFarbe(wt["knopf-text"]);
    if (knopfFg && wt.knopf) {
      for (const s of flaechenFarbenUeber(wt.knopf, null, basisGrund)) {
        bewerte("knopf", "basis", "knopf-text", knopfFg, s.farbe, 4.5, "fliesstext");
      }
    }

    /* Aktive Navigationspille: akzent auf akzent-flaeche */
    const akzentFg = parseFarbe(wt.akzent);
    const akzentBg = parseFarbe(wt["akzent-flaeche"]);
    if (akzentFg && akzentBg) bewerte("akzent-flaeche", "basis", "akzent", akzentFg, akzentBg, 4.5, "fliesstext");
  }

  const worst = new Map();
  for (const sp of schwachpunkte) {
    const k = `${sp.thema}|${sp.flaeche}|${sp.token}`;
    if (!worst.has(k) || sp.kontrast < worst.get(k).kontrast) worst.set(k, sp);
  }
  const schlimmste = [...worst.values()].sort((a, b) => a.kontrast - b.kontrast);
  return { gesamt, bestanden, verfehlt: gesamt - bestanden, eindeutigeSchwachpunkte: schlimmste.length, schlimmste };
}

function dateienRekursiv(relDir) {
  const voll = join(WURZEL, relDir);
  const out = [];
  const gang = (d, rel) => {
    let eintraege;
    try { eintraege = readdirSync(d, { withFileTypes: true }); } catch { return; }
    for (const e of eintraege) {
      const r = `${rel}/${e.name}`;
      if (e.isDirectory()) gang(join(d, e.name), r);
      else if (/\.(css|js|jsx|mjs)$/.test(e.name)) out.push(r);
    }
  };
  gang(voll, relDir);
  return out;
}

/**
 * WCAG 1.4.12 Reflow-/Fixed-Height-/Nowrap-Scan über `src/v4/`, `src/gestalt/`,
 * `src/module/` und `website/quelle/`.
 */
export function pruefeRestCssReflow() {
  const dateien = [
    ...dateienRekursiv("src/v4"),
    ...dateienRekursiv("src/gestalt"),
    ...dateienRekursiv("src/module"),
    "website/quelle/crystal.css",
  ];
  const befunde = [];
  const counts = { overflowHiddenHeight: 0, fixeHeight: 0, nowrap: 0 };

  for (const rel of dateien) {
    let text;
    try { text = readFileSync(join(WURZEL, rel), "utf8"); } catch { continue; }
    const ohneKom = text.replace(/\/\*[\s\S]*?\*\//g, "");
    for (const m of ohneKom.matchAll(/([^{};`]+)\{([^{}]+)\}/g)) {
      const selektor = m[1].trim().replace(/\s+/g, " ");
      const block = m[2];
      if (/^[\s]*$/.test(selektor) || selektor.includes("=>") || /\bfunction\b|\bif\s*\(|\breturn\b|\bconst\b/.test(selektor)) continue;
      const hatOverflowHidden = /overflow(?:-[xy])?\s*:\s*hidden\b/i.test(block);
      const heightMatch = /(?:^|[;\s])height\s*:\s*([0-9]+(?:\.[0-9]+)?px)\b/i.exec(block);
      const hatNowrap = /white-space\s*:\s*nowrap\b/i.test(block);
      const istDeko = /\.sr\b|sr-only|nurLeser|clip|punkt|balken|strich|dot|indikator|trenner|linie|bname|burger\s+span/i.test(selektor);

      if (heightMatch && !istDeko) {
        const px = Number(heightMatch[1].replace("px", ""));
        if (px > 6) {
          if (hatOverflowHidden) {
            counts.overflowHiddenHeight++;
            befunde.push({ datei: rel, selektor: selektor.slice(0, 100), art: "overflow-hidden+fixe-height", wert: heightMatch[1], risiko: "hoch" });
          } else if (/\.(?:inp|sel|btn|bpille|tab|kopf|pill|pille|chip|tag|link|titel|label|name)/i.test(selektor)) {
            const minMatch = /min-height\s*:\s*([0-9]+(?:\.[0-9]+)?px)\b/i.exec(block);
            if (!minMatch || Number(minMatch[1].replace("px", "")) >= px) {
              counts.fixeHeight++;
              befunde.push({ datei: rel, selektor: selektor.slice(0, 100), art: "fixe-height-textkontrolle", wert: heightMatch[1], risiko: "mittel" });
            }
          }
        }
      }
      if (hatNowrap && !istDeko && /(?:^|\s|,)(?:h[1-6]|p|a|label|button|th|td)\b|\.(?:titel|name|label|btn|link|chip|pill|pille)/i.test(selektor)) {
        counts.nowrap++;
        befunde.push({ datei: rel, selektor: selektor.slice(0, 100), art: "white-space-nowrap", wert: "nowrap", risiko: "hinweis" });
      }
    }
  }
  return { dateien: dateien.length, counts, befunde };
}

/* CLI-Einstiegspunkt */
if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const args = process.argv.slice(2);
  const ergebnis = pruefeKompositKontrast();
  const fokus = pruefeFokusKontrast();
  const reflow = pruefeReflowTextabstand();
  const audit = pruefeKomponentenA11yAudit();
  const website = pruefeWebsiteKontrast();
  const restCss = pruefeRestCssReflow();
  const berichtIdx = args.indexOf("--bericht");
  if (berichtIdx !== -1 && args[berichtIdx + 1]) {
    const ziel = args[berichtIdx + 1];
    mkdirSync(dirname(ziel), { recursive: true });
    writeFileSync(ziel, berichtAlsMarkdown(ergebnis, { fokus, reflow, audit, website, restCss }), "utf8");
  }
  if (args.includes("--json")) {
    console.log(JSON.stringify({ ...ergebnis, fokus, reflow, audit, website, restCss }, null, 2));
  } else {
    console.log(`Crystal 1.5 Composited Contrast: ${ergebnis.gesamt} geprüft, ${ergebnis.bestanden} bestanden, ${ergebnis.verfehlt} verfehlt (${ergebnis.eindeutigeSchwachpunkte} eindeutige Paare).`);
    console.log(`Fokus-Kontrast: ${fokus.gesamt} geprüft, Einfachring verfehlt=${fokus.einfachVerfehlt} (${fokus.einfachEindeutig} eindeutig), Doppelring verfehlt=${fokus.doppelVerfehlt}.`);
    console.log(`Reflow/1.4.12-Statik (App): ${reflow.dateien} Dateien, ${reflow.gepruefteRegeln} Regeln, ${reflow.befunde.length} Befunde.`);
    console.log(`Website Composited Contrast: ${website.gesamt} geprüft, ${website.bestanden} bestanden, ${website.verfehlt} verfehlt (${website.eindeutigeSchwachpunkte} eindeutige Paare).`);
    console.log(`Rest-CSS/Website Reflow: ${restCss.dateien} Dateien, ${restCss.befunde.length} Befunde (overflow+h=${restCss.counts.overflowHiddenHeight}, h=${restCss.counts.fixeHeight}, nowrap=${restCss.counts.nowrap}).`);
    console.log(`Komponenten-A11y-Audit: ${audit.hinweise.length} Hinweise.`);
  }
}
