/* ==========================================================================
   V4 GLASS — TOKENS, die eine Quelle (Version 2)

   Alles Gestalterische der V4-Oberfläche steht hier und nur hier: Farben
   (Dunkel und Hell vollständig), Glas, Rahmen, Schatten, Typografie,
   Abstände, Radien, Breakpoints, Fokus. Stil (stil.js), Komponenten
   (komponenten.jsx) und Themenwahl (thema.js) lesen aus dieser Datei und
   erfinden keine Farbe.

   Werte nach design/v4-glass/DESIGNSYSTEM.md (Zeilen --bg … --warn), dort
   nicht genannte Töne abgeleitet und in pruefungen/v4-tokens.test.js auf
   WCAG 2.2 AA nachgerechnet. Änderung eines Wertes: V4_TOKENS_VERSION
   erhöhen, sonst schlägt der Test an.

   Version 2 (Designreferenz 2026-12-02, Betreiberentscheidung): Werte aus
   design/referenz-2026-12-02 (start-hell-styles.css / start-dunkel-styles.css,
   Instrument Sans). Zuordnung Referenz → Token: grund→bg, kachel→flaeche,
   kachel2→flaecheStill, linie→line, ink→text, muted→dim, leise→aus,
   akzent→accent, akzent-t→accentDeep, akzent-h→accentLight, auf-akzent→
   aufAkzent, hero→sidebar, hero-ink/-muted→heroText/heroDim, f/s/n→
   frueh/spaet/nacht, krit→danger, f→info. Abweichungen nur, wo ein Paar
   WCAG 2.2 AA in v4-tokens.test.js verfehlt (jeweils am Wert vermerkt,
   kleinstmöglicher Schritt zur Referenz hin).

   Regel: Auf hellem Türkis nie weiße Schrift. Auf dem Akzent steht
   `aufAkzent` — im Dunkeln dunkle Schrift auf Mint, im Hellen helle Schrift
   auf dunklem Petrol.
   ========================================================================== */

export const V4_TOKENS_VERSION = 2;

/* Farbtöne je Erscheinungsbild. Schlüssel = semantischer Name. */
export const V4_FARBEN = {
  hell: {
    bg: "#d9e4e8", flaeche: "#ffffff", flaecheStill: "#f1f5f6",
    /* dim: Referenz muted #55666D erreicht auf dem Verlauf der Titelzone (verlauf-a über grund) nur 3,4:1;
       Schritt Richtung ink2 bis 4,5:1. aus: Referenz leise #80919A erreicht auf der Kachel nur 3,3:1 (kontrast.test.js
       verlangt 4,5:1 für Kennzahl-Titel und Legenden); Schritt Richtung muted bis 4,5:1. */
    text: "#0e1a1f", dim: "#43535a", aus: "#687981",
    akzentAufDunkel: "#3fbfbf",                /* Akzent auf der dunklen Seitenleiste (hero), >= 4,5:1 dort */
    line: "#dce4e7", lineSoft: "#e8eef0", lineStark: "#c3d0d5",
    steuer: "#72838c",                       /* Rand von Bedienelementen, >= 3:1 (Referenz hat keinen; leise angehoben) */
    /* accentHi: Hover der Primärfläche, heller als der Textakzent (Selbsttest), Weiß darauf >= 4,5:1 */
    accent: "#017070", accentHi: "#0b7c7c", accentDeep: "#015757",
    accentLight: "#dff0f0", aufAkzent: "#ffffff",
    marke: "#0b7c7c",
    ok: "#0e6b45", warn: "#955410", danger: "#b1291d", info: "#1f4e99",
    okLight: "#dfefe7", warnLight: "#ffebd6", dangerLight: "#fbe4e0", infoLight: "#dfeafb",
    frueh: "#1f4e99", fruehLight: "#dfeafb", spaet: "#8a420c", spaetLight: "#fce7d4",
    nacht: "#463696", nachtLight: "#e8e2fa",
    focus: "#017070",                         /* Referenz: Fokusring im Akzent */
    sidebar: "#06363d", sidebarTief: "#042a30",
    heroText: "#e9f6f6", heroDim: "#9dc4c6",
  },
  dunkel: {
    bg: "#0b1418", flaeche: "#121e23", flaecheStill: "#18262c",
    /* dim: Referenz muted #93A6AD erreicht auf dem Verlauf (verlauf-a + -b über grund) nur 4,0:1; Schritt Richtung ink2.
       aus: Referenz leise #6D8189 erreicht auf der Kachel 4,2:1; Schritt Richtung muted bis 4,5:1. */
    text: "#e8f1f3", dim: "#9fb1b7", aus: "#73878e",
    akzentAufDunkel: "#3fbfbf",
    line: "#22343b", lineSoft: "#1b2a30", lineStark: "#2e454d",
    steuer: "#6d8189",                       /* Referenz leise; >= 3:1 auf grund und kachel */
    accent: "#3fbfbf", accentHi: "#8fe3e3", accentDeep: "#8fe3e3",
    accentLight: "#13292c", aufAkzent: "#04201f",
    marke: "#0b7c7c",
    ok: "#4ade9b", warn: "#f0b060", danger: "#f5958a", info: "#a2c3f6",
    okLight: "#0f2620", warnLight: "#2a2013", dangerLight: "#341613", infoLight: "#16243a",
    frueh: "#a2c3f6", fruehLight: "#16243a", spaet: "#f2b784", spaetLight: "#33230f",
    nacht: "#beb2f6", nachtLight: "#231e3c",
    focus: "#3fbfbf",
    sidebar: "#0f3238", sidebarTief: "#0b1418",
    heroText: "#e9f6f6", heroDim: "#93bec2",
  },
};

/* Glas: nur für Navigation, Dialoge und Karten. `grund` ist die opake
   Rückfalloberfläche (kein backdrop-filter, reduzierte Transparenz). */
export const V4_GLAS = {
  hell: { flaeche: "rgba(255,255,255,.82)", rand: "rgba(14,26,31,.10)", grund: "#ffffff" },
  dunkel: { flaeche: "rgba(18,30,35,.82)", rand: "rgba(232,241,243,.10)", grund: "#121e23" },
  weichzeichner: "10px",
};

/* Verlauf hinter der Titelzone (Referenz verlauf-a/-b/-c, radiale Ellipsen am oberen Rand); nur `text` und `dim` liegen darauf. */
export const V4_VERLAUF = {
  hell: { a: "rgba(2,160,160,.34)", b: "rgba(80,232,244,.16)", c: "rgba(2,52,65,.14)" },
  dunkel: { a: "rgba(63,191,191,.22)", b: "rgba(80,232,244,.08)", c: "rgba(127,224,224,.10)" },
};

/* Ebenen: karte (E2), hoch (E3, Karte im Hover), blatt (E5, Blatt und Menü),
   toast (E6), regler (Knopf im Schalter), schublade (Seitenleiste als Schublade).
   hoch/toast/regler/schublade (V4-2) übernehmen die bisherigen Werte aus App.jsx;
   im Hellen auf dem V4-Schattenton (7,30,34) statt (7,19,23). */
export const V4_SCHATTEN = {
  /* karte = Referenz --schatten; Hell auf dem Referenz-Schattenton (7,19,23). Dunkel: Karte als feiner Lichtring. */
  hell: { karte: "0 1px 2px rgba(7,19,23,.04), 0 8px 22px rgba(7,19,23,.05)",
    hoch: "0 4px 12px -2px rgba(7,19,23,.08), 0 16px 32px -12px rgba(7,19,23,.12)",
    blatt: "0 20px 48px rgba(7,19,23,.20), 0 0 0 1px rgba(7,19,23,.04)",
    toast: "0 12px 32px rgba(7,19,23,.10), 0 0 0 1px rgba(7,19,23,.04)",
    regler: "0 1px 3px rgba(0,0,0,.25)", schublade: "0 0 40px rgba(0,0,0,.3)" },
  dunkel: { karte: "0 0 0 1px rgba(255,255,255,.05)", hoch: "0 0 0 1px rgba(255,255,255,.08)",
    blatt: "0 16px 40px rgba(0,0,0,.5), 0 0 0 1px rgba(255,255,255,.06)",
    toast: "0 16px 40px rgba(0,0,0,.5), 0 0 0 1px rgba(255,255,255,.06)",
    regler: "0 1px 3px rgba(0,0,0,.25)", schublade: "0 0 40px rgba(0,0,0,.3)" },
};

/* Seitenleiste (Schublade der Hauptanwendung): in beiden Themes dunkel
   (V4_FARBEN.*.sidebar), daher ein Satz für beide. Schrifttöne `schrift…`
   erreichen auf der Seitenleiste >= 4,5:1 (pruefungen/v4-markenrest.test.js).
   Flächen sind Tönungen der Schrift über der Seitenleiste. V4-2: Werte aus
   App.jsx übernommen; `schriftGruppe` von .40 (3,5:1) auf .55 angehoben. */
export const V4_SEITENLEISTE = {
  schrift: "#ffffff",
  schriftLeise: "rgba(255,255,255,.74)",
  schriftFuss: "rgba(255,255,255,.55)",
  schriftGruppe: "rgba(255,255,255,.55)",
  schriftKlein: "rgba(255,255,255,.53)",   /* Designreferenz 2026-12-02: .5 erreicht auf hero #06363D nur 4,46:1 */
  trenner: "rgba(255,255,255,.08)",
  griff: "rgba(255,255,255,.16)",
  hover: "rgba(255,255,255,.07)",
  an: "rgba(255,255,255,.13)",
  zahl: "rgba(255,255,255,.14)",
  kuerzel: "rgba(255,255,255,.12)",
};

/* Namenszeichen (Avatar): acht Paare [Fläche, Schrift] als Farbschlüssel aus
   V4_FARBEN, je Erscheinungsbild dieselben Schlüssel. Jedes Paar >= 4,5:1
   (kontrast.test.js, v4-markenrest.test.js). Ersetzt die V3-Töne in farben.js. */
const V4_AVATAR_SCHLUESSEL = [
  ["accentLight", "accent"], ["infoLight", "info"], ["accentLight", "accentDeep"], ["warnLight", "warn"],
  ["okLight", "ok"], ["flaecheStill", "dim"], ["infoLight", "text"], ["okLight", "text"],
];
/** Die acht Namenszeichen-Paare eines Erscheinungsbildes als Farbwerte. */
export const v4AvatarPaare = (thema) =>
  V4_AVATAR_SCHLUESSEL.map(([flaeche, schrift]) => [V4_FARBEN[thema][flaeche], V4_FARBEN[thema][schrift]]);

export const V4_UEBERLAGERUNG = { hell: "rgba(7,19,23,.40)", dunkel: "rgba(0,0,0,.60)" };

/* Referenz: Karte 24px, Eingabe 14px, Pille 999px. (V4-3b-Zuordnung alter Inline-Radien: pruefungen/v4-radiusstufen.mjs) */
export const V4_RADIEN = { klein: "8px", mittel: "14px", gross: "24px", pille: "999px" };

/* 4-px-Raster */
export const V4_ABSTAND = { 1: "4px", 2: "8px", 3: "12px", 4: "16px", 5: "24px", 6: "32px", 7: "48px" };

export const V4_SCHRIFT = {
  /* Instrument Sans liegt im eigenen Haus (src/schrift/, src/schrift.css) */
  familie: "'Instrument Sans', ui-sans-serif, system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif",
  /* Größe / Zeilenhöhe (Referenz: Text 14px/1.45, Begrüßung 34px) */
  klein: ["12.5px", "1.45"], text: ["14px", "1.45"], gross: ["16px", "1.4"],
  titel: ["22px", "1.25"], anzeige: ["34px", "1.1"],
  /* Referenz: Überschriften 600, Beschriftungen 550 */
  gewicht: { normal: 400, mittel: 550, halb: 600, fett: 700 },
};

/* Breite in CSS-Pixeln, an denen die Gestaltung geprüft wird (DESIGNSYSTEM Gate 2). */
export const V4_BREAKPOINTS = { s: 360, m: 430, tablet: 768, desktop: 1024, breit: 1440 };

export const V4_FOKUS = { breite: "3px", abstand: "2px", ziel: "44px" };

export const V4_BEWEGUNG = { kurz: ".14s", mittel: ".2s", kurve: "cubic-bezier(.4,0,.2,1)" };

/**
 * Die Palette in der Form, die die bestehende Oberfläche (src/farben.js, Objekt C)
 * erwartet. Alle Schlüssel der alten Palette sind belegt, damit ein späteres
 * `themaSetzen` der Anwendung nichts Übriges zurücklässt.
 */
export function v4AlsAltePalette(thema) {
  const f = V4_FARBEN[thema];
  const v = V4_VERLAUF[thema];
  return {
    bg: f.bg, flaeche: f.flaeche, flaecheStill: f.flaecheStill,
    sidebar: f.sidebar, sidebarTief: f.sidebarTief,
    text: f.text, dim: f.dim, dimmer: f.dim, aus: f.aus,
    line: f.line, lineSoft: f.lineSoft, lineStark: f.lineStark, steuer: f.steuer,
    aufAkzent: f.aufAkzent,
    accent: f.accent, accentHi: f.accentHi, accentOrig: f.akzentAufDunkel,
    accentDeep: f.accentDeep, accentLight: f.accentLight,
    accentGlanz: f.akzentAufDunkel, marke: f.marke,
    ok: f.ok, warn: f.warn, danger: f.danger, violet: f.info,
    okLight: f.okLight, warnLight: f.warnLight, dangerLight: f.dangerLight,
    verlaufA: v.a, verlaufB: v.b, verlaufC: v.c,
    kopfGrund: V4_GLAS[thema].flaeche, ueberlagerung: V4_UEBERLAGERUNG[thema],
  };
}
