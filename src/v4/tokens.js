/* ==========================================================================
   V4 GLASS — TOKENS, die eine Quelle (Version 2)

   Alles Gestalterische der V4-Oberfläche steht hier und nur hier: Farben
   (Dunkel und Hell vollständig), Glas, Rahmen, Schatten, Typografie,
   Abstände, Radien, Breakpoints, Fokus. Stil (stil.js), Komponenten
   (komponenten.jsx) und Themenwahl (thema.js) lesen aus dieser Datei und
   erfinden keine Farbe.

   Version 2 (2026-12-03): Werte nach der Designreferenz des Betreibers
   (design/referenz, „CENTRIC _ Neues Design“ hell und „(1)“ dunkel; CSS-
   Variablen der Ansichten, in allen 47 Ansichten gleich). Zuordnung
   Referenz -> Schlüssel: grund->bg, kachel->flaeche, kachel2->flaecheStill,
   ink->text, ink2->dim, linie->line, akzent->accent, akzent-h->accentLight,
   akzent-t->accentHi/accentDeep, auf-akzent->aufAkzent, hero->sidebar,
   ok/warn/krit/f (je mit -bg)->ok/warn/danger/info (…Light),
   leise->lineStark (nur nicht-textlich). Dort nicht genannte Töne (aus,
   steuer, lineSoft, sidebarTief, focus) sind abgeleitet; alle Paare werden
   in pruefungen/v4-tokens.test.js und kontrast.test.js auf WCAG 2.2 AA
   nachgerechnet. Version 1 folgte design/v4-glass/DESIGNSYSTEM.md.
   Änderung eines Wertes: V4_TOKENS_VERSION erhöhen, sonst schlägt der Test an.

   `aus` (leise Schrift): Der Referenzton --leise (#80919a / #6d8189) erreicht
   als Text nicht 4,5:1 (hell 3,26:1 auf kachel, 2,52:1 auf grund; dunkel
   4,17:1 auf kachel). Entscheidung des Koordinators 2026-12-03: der
   Referenzton bleibt für nicht-textliche Elemente (lineStark), als Text gilt
   der nächstliegende Ton gleicher Farbrichtung, der 4,5:1 auf kachel UND grund
   erreicht (nur die Helligkeit verschoben): hell #58676f, dunkel #7a8e95.
   `steuer` (Rand von Bedienelementen, 1.4.11 >= 3:1) ist nach derselben
   Regel aus --leise abgeleitet (hell #71848e; dunkel #74888f, eine Stufe über dem Referenzton,
   damit der Bedienrand kräftiger bleibt als die Trennlinie lineStark).

   Version 3 (2026-12-03): Schichtfarben und Kachelakzente der Referenz als
   eigene Schlüssel: --f/--s/--n (je mit -bg) -> frueh/spaet/nacht
   (…Flaeche), --a1…--a5 -> akzent1…akzent5 (Flächen der Namenszeichen, Schrift
   dort ink2 = dim). Jede Schichtschrift erreicht auf ihrer Fläche, auf kachel
   und auf grund >= 4,5:1 (v4-tokens.test.js). Die Standard-Dienstfarben der
   Vorlagen (lib/fachlogik.js) sind diese Töne; ältere Standardwerte zeigt
   `schichtTon` (lib/abdunkeln.js) in ihnen an.

   Regel: Auf hellem Türkis nie weiße Schrift. Auf dem Akzent steht
   `aufAkzent` — im Dunkeln dunkle Schrift auf Türkis, im Hellen weiße Schrift
   auf dunklem Petrol.
   ========================================================================== */

export const V4_TOKENS_VERSION = 3;

/* Farbtöne je Erscheinungsbild. Schlüssel = semantischer Name. */
export const V4_FARBEN = {
  hell: {
    bg: "#d9e4e8", flaeche: "#ffffff", flaecheStill: "#f1f5f6",
    text: "#0e1a1f", dim: "#334249", aus: "#58676f",
    akzentAufDunkel: "#3fbfbf",                /* Akzent auf der dunklen Seitenleiste (hero), 5,9:1 dort */
    line: "#dce4e7", lineSoft: "#e6edef", lineStark: "#80919a",
    steuer: "#71848e",                       /* Rand von Bedienelementen, >= 3:1 */
    accent: "#017070", accentHi: "#015757", accentDeep: "#015757",
    accentLight: "#dff0f0", aufAkzent: "#ffffff",
    marke: "#017070",
    ok: "#0e6b45", warn: "#955410", danger: "#b1291d", info: "#1f4e99",
    okLight: "#dfefe7", warnLight: "#ffebd6", dangerLight: "#fbe4e0", infoLight: "#dfeafb",
    focus: "#ac670e",
    sidebar: "#06363d", sidebarTief: "#042a30",
    frueh: "#1f4e99", fruehFlaeche: "#dfeafb", spaet: "#8a420c", spaetFlaeche: "#fce7d4",
    nacht: "#463696", nachtFlaeche: "#e8e2fa",
    akzent1: "#dff0f0", akzent2: "#e4edf1", akzent3: "#ffe0c0", akzent4: "#eceaf3", akzent5: "#dfefe7",
  },
  dunkel: {
    bg: "#0b1418", flaeche: "#121e23", flaecheStill: "#18262c",
    text: "#e8f1f3", dim: "#c2d0d4", aus: "#7a8e95",
    akzentAufDunkel: "#3fbfbf",
    line: "#22343b", lineSoft: "#1b2a30", lineStark: "#6d8189",
    steuer: "#74888f",                       /* eine Stufe heller als --leise: Bedienrand vor der Trennlinie */
    accent: "#3fbfbf", accentHi: "#8fe3e3", accentDeep: "#8fe3e3",
    accentLight: "#13292c", aufAkzent: "#04201f",
    marke: "#3fbfbf",
    ok: "#4ade9b", warn: "#f0b060", danger: "#f5958a", info: "#a2c3f6",
    okLight: "#0f2620", warnLight: "#2a2013", dangerLight: "#341613", infoLight: "#16243a",
    focus: "#ffd77b",
    sidebar: "#0f3238", sidebarTief: "#070f12",
    frueh: "#a2c3f6", fruehFlaeche: "#16243a", spaet: "#f2b784", spaetFlaeche: "#33230f",
    nacht: "#beb2f6", nachtFlaeche: "#231e3c",
    akzent1: "#13292c", akzent2: "#152a33", akzent3: "#2a2013", akzent4: "#1e1b2c", akzent5: "#0f2620",
  },
};

/* Glas: nur für Navigation, Dialoge und Karten (Referenz --glas). `grund` ist
   die opake Rückfalloberfläche (kein backdrop-filter, reduzierte Transparenz). */
export const V4_GLAS = {
  hell: { flaeche: "rgba(255,255,255,.82)", rand: "rgba(14,26,31,.10)", grund: "#ffffff" },
  dunkel: { flaeche: "rgba(18,30,35,.82)", rand: "rgba(232,241,243,.10)", grund: "#121e23" },
  weichzeichner: "14px",
};

/* Verlauf hinter der Titelzone (Referenz --verlauf-a/b/c); nur `text` und `dim` liegen darauf. */
export const V4_VERLAUF = {
  hell: { a: "rgba(2,160,160,.34)", b: "rgba(80,232,244,.16)", c: "rgba(2,52,65,.14)" },
  dunkel: { a: "rgba(63,191,191,.22)", b: "rgba(80,232,244,.08)", c: "rgba(127,224,224,.10)" },
};

/* Ebenen: karte (E2), hoch (E3, Karte im Hover), blatt (E5, Blatt und Menü),
   toast (E6), regler (Knopf im Schalter), schublade (Seitenleiste als Schublade).
   hoch/toast/regler/schublade (V4-2) übernehmen die bisherigen Werte aus App.jsx;
   Version 2: karte nach der Referenz (--schatten). hoch bleibt: --schatten2 der Referenz ist in der kräftigsten
   Schicht schwächer als die bisherige Hover-Kante (V4-3b Einstieg, „nicht schwächer“). */
export const V4_SCHATTEN = {
  hell: { karte: "0 1px 2px rgba(7,19,23,.04), 0 8px 22px rgba(7,19,23,.05)",
    hoch: "0 4px 12px -2px rgba(7,30,34,.10), 0 16px 32px -12px rgba(7,30,34,.14)",
    blatt: "0 20px 48px rgba(7,30,34,.20)",
    toast: "0 12px 32px rgba(7,30,34,.28)",
    regler: "0 1px 2px rgba(0,0,0,.2)", schublade: "0 0 40px rgba(0,0,0,.3)" },
  dunkel: { karte: "0 0 0 1px rgba(255,255,255,.05)", hoch: "0 1px 2px rgba(0,0,0,.30)",
    blatt: "0 20px 48px rgba(0,0,0,.55)", toast: "0 12px 32px rgba(0,0,0,.5)",
    regler: "0 1px 2px rgba(0,0,0,.2)", schublade: "0 0 40px rgba(0,0,0,.3)" },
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
  schriftKlein: "rgba(255,255,255,.52)",   /* Version 2: .5 -> .52, damit 4,5:1 auf dem Referenz-Hero (#06363d) bleibt */
  trenner: "rgba(255,255,255,.08)",
  griff: "rgba(255,255,255,.16)",
  hover: "rgba(255,255,255,.07)",
  an: "rgba(255,255,255,.13)",
  zahl: "rgba(255,255,255,.14)",
  kuerzel: "rgba(255,255,255,.12)",
};

/* Namenszeichen (Avatar): Paare [Fläche, Schrift] als Farbschlüssel aus
   V4_FARBEN, je Erscheinungsbild dieselben Schlüssel. Jedes Paar >= 4,5:1
   (kontrast.test.js, v4-markenrest.test.js). Version 3: wie die Referenz
   (.ava.a1…a5) die fünf Kachelakzente als Fläche, Schrift ink2 (dim). */
const V4_AVATAR_SCHLUESSEL = [
  ["akzent1", "dim"], ["akzent2", "dim"], ["akzent3", "dim"], ["akzent4", "dim"], ["akzent5", "dim"],
];
/** Die Namenszeichen-Paare eines Erscheinungsbildes als Farbwerte. */
export const v4AvatarPaare = (thema) =>
  V4_AVATAR_SCHLUESSEL.map(([flaeche, schrift]) => [V4_FARBEN[thema][flaeche], V4_FARBEN[thema][schrift]]);

export const V4_UEBERLAGERUNG = { hell: "rgba(7,30,34,.40)", dunkel: "rgba(0,0,0,.60)" };

export const V4_RADIEN = { klein: "8px", mittel: "12px", gross: "18px", pille: "999px" };

/* Kachelradius (Version 2): Radius der Kacheln/Karten nach der Designreferenz, 24 px, als CSS-Variable
   --v4-r-kachel. Bewusst keine fünfte Stufe in V4_RADIEN: Die Stufen sind die Ziele der festgeschriebenen
   Radius-Zuordnung (V4-3b, nächstliegende Stufe eines alten Literals) für Blätter, Dialoge und Bausteine im
   Inhalt; die Kachel betrifft nur die Karte selbst (.karte, .karte-still, .v4-karte). */
export const V4_RADIUS_KACHEL = "24px";

/* 4-px-Raster */
export const V4_ABSTAND = { 1: "4px", 2: "8px", 3: "12px", 4: "16px", 5: "24px", 6: "32px", 7: "48px" };

export const V4_SCHRIFT = {
  /* Instrument Sans (OFL 1.1), selbst gehostet: src/schrift.css, Dateien in src/schrift/ (Version 2; vorher Inter). */
  familie: "'Instrument Sans', -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, system-ui, sans-serif",
  /* Größe / Zeilenhöhe */
  klein: ["12.5px", "1.5"], text: ["14.5px", "1.55"], gross: ["17px", "1.5"],
  titel: ["22px", "1.25"], anzeige: ["30px", "1.15"],
  gewicht: { normal: 400, mittel: 550, fett: 700 },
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
