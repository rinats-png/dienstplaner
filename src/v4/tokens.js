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

   Crystal-Gerüst (Pilot 2026-12-16, Paket „Designsystem“): Diese Datei bleibt die EINE Quelle für beide Varianten.
   „Crystal 1.5 Light“ ist die Palette `hell`, „Midnight Amber“ die Palette `dunkel` (Themenschlüssel, gemerkte Wahl
   `centric.thema`, Serverwert `thema` und `data-thema` bleiben unverändert). Neu: V4_FARBGRUPPEN (Akzent, Signal, Schicht,
   Kachel getrennt), V4_CRYSTAL (Hintergrund, Glas, Kante, Reflex), V4_ABSTAND um Stufe 0 und 8 erweitert. Es wird nur
   erweitert, nie zurückgestuft (V4_TOKENS_VERSION steigt nur). Die Werte der Familie V4_FARBEN ändern erst der Wertwechsel.

   Regel: Auf hellem Türkis nie weiße Schrift. Auf dem Akzent steht
   `aufAkzent` — im Dunkeln dunkle Schrift auf Türkis, im Hellen weiße Schrift
   auf dunklem Petrol.
   ========================================================================== */

export const V4_TOKENS_VERSION = 4;

/* Farbtöne je Erscheinungsbild. Schlüssel = semantischer Name. */
export const V4_FARBEN = {
  /* Crystal 1.5 Light (Version 4). Werte aus dem Paket (Patch/vorschau), Abweichungen und Vorschläge: Abschnitt
     „Crystal-Wertwechsel“ im Kopf dieser Datei und die lokale Zuordnungstabelle alt -> neu (token-mapping.md, nicht im Repository). */
  hell: {
    bg: "#f0ece5", flaeche: "#fffbf5", flaecheStill: "#f5f1e9",
    text: "#302721", dim: "#625950", aus: "#716459",
    akzentAufDunkel: "#ffcdab",                /* Akzent auf der dunklen Seitenleiste (sidebar), >= 3:1 dort */
    line: "#d7cdc0", lineSoft: "#e3dbd0", lineStark: "#a38976",
    steuer: "#927763",                       /* Rand von Bedienelementen, >= 3:1 */
    accent: "#97462f", accentHi: "#823b2a", accentDeep: "#5c2a1d",
    accentLight: "#f7dece", aufAkzent: "#fffcf8",
    marke: "#a74d31",
    /* Signal (Rot = kritisch/Unterbesetzung, Gelb = Prüfbedarf, Grün = erfüllt, Info neutral): eigene Töne, im Farbton vom
       Kupfer-Akzent getrennt (Vorschlag zur Sichtabnahme; Paketwerte: warn #764800, danger #a51f28 lagen 17 bis 28 Grad am Akzent). */
    ok: "#397659", warn: "#69580d", danger: "#a6204b", info: "#147077",
    okLight: "#e6f2e8", warnLight: "#fff1cd", dangerLight: "#ffeaec", infoLight: "#e1eeec",
    focus: "#006d91", focusInnen: "#fffbf5",   /* Fokusring: eigener Blauton (DS-F1 A), mindestens 25 Grad von Kupfer-Akzent, Gelb und den Schichtfarben (Früh 30 Grad), innen ein zweiter Ring in focusInnen (auf Akzent-, Glas- und dunklen Flächen trägt mindestens einer der beiden >= 3:1); Vorschlag zur Sichtabnahme */
    sidebar: "#321c16", sidebarTief: "#281711",
    /* Schicht: Früh Blau wie bisher; Nacht Violett (Farbton 292 statt 285, 33 Grad von Früh); Spät Pflaume statt Orangebraun
       (Orangebraun = Akzent). Vorschlag zur Sichtabnahme. */
    frueh: "#1f4e99", fruehFlaeche: "#dfeafb", spaet: "#854078", spaetFlaeche: "#f7e3f0",
    nacht: "#6049a3", nachtFlaeche: "#e8e2fa",
    akzent1: "#f7dece", akzent2: "#efe0d4", akzent3: "#e9e4f5", akzent4: "#dcebf2", akzent5: "#dcefe3",
  },
  /* Crystal 1.5 Midnight Amber (Version 4). */
  dunkel: {
    bg: "#060b13", flaeche: "#101b2c", flaecheStill: "#18263c",
    text: "#f7f9ff", dim: "#c2cede", aus: "#adbed4",
    akzentAufDunkel: "#ffda8b",
    line: "#34455d", lineSoft: "#24344a", lineStark: "#5b7598",
    steuer: "#8199bb",                       /* Bedienrand vor der Trennlinie */
    accent: "#ffd88c", accentHi: "#ffe4b4", accentDeep: "#ffb56a",
    accentLight: "#33241a", aufAkzent: "#101520",
    marke: "#ffb066",
    /* Signal: ok #9df6c3 und danger #ffacaa wie das Paket der App (midnight.css); warn #ecee55 statt #ffea8b (lag 14 Grad am Akzent
       #ffd88c, jetzt 27 Grad); focus #73d3f1 statt #ffda8b (2 Grad am Akzent, DS-F1 A). Vorschlag zur Sichtabnahme. */
    ok: "#9df6c3", warn: "#ecee55", danger: "#ffacaa", info: "#76c7ce",
    okLight: "#082419", warnLight: "#3b3611", dangerLight: "#521f29", infoLight: "#12343f",
    focus: "#75caf2", focusInnen: "#060b13",
    sidebar: "#111e2f", sidebarTief: "#080c13",
    frueh: "#a2c3f6", fruehFlaeche: "#16243a", spaet: "#f08cc4", spaetFlaeche: "#3a1b31",
    nacht: "#beb2f6", nachtFlaeche: "#231e3c",
    akzent1: "#3a2a1d", akzent2: "#1d2b44", akzent3: "#2b2542", akzent4: "#17353b", akzent5: "#1c3a2e",
  },
};

/* Glas: nur für Navigation, Dialoge und Karten (Referenz --glas). `grund` ist
   die opake Rückfalloberfläche (kein backdrop-filter, reduzierte Transparenz). */
export const V4_GLAS = {
  hell: { flaeche: "rgba(255,251,245,.83)", rand: "rgba(87,42,18,.18)", grund: "#fffbf5" },
  dunkel: { flaeche: "rgba(16,27,44,.84)", rand: "rgba(213,230,255,.28)", grund: "#101b2c" },
  weichzeichner: "19px",
};

/* Verlauf hinter der Titelzone (Referenz --verlauf-a/b/c); nur `text` und `dim` liegen darauf. */
export const V4_VERLAUF = {
  hell: { a: "rgba(255,181,125,.18)", b: "rgba(215,155,130,.08)", c: "rgba(120,169,231,.12)" },
  dunkel: { a: "rgba(116,172,255,.12)", b: "rgba(255,161,66,.08)", c: "rgba(48,86,138,.20)" },
};

/* Ebenen: karte (E2), hoch (E3, Karte im Hover), blatt (E5, Blatt und Menü),
   toast (E6), regler (Knopf im Schalter), schublade (Seitenleiste als Schublade).
   hoch/toast/regler/schublade (V4-2) übernehmen die bisherigen Werte aus App.jsx;
   Version 2: karte nach der Referenz (--schatten). hoch bleibt: --schatten2 der Referenz ist in der kräftigsten
   Schicht schwächer als die bisherige Hover-Kante (V4-3b Einstieg, „nicht schwächer“). */
export const V4_SCHATTEN = {
  hell: { karte: "0 1px 2px rgba(60,28,12,.05), 0 8px 22px rgba(60,28,12,.07)",
    hoch: "0 4px 12px -2px rgba(60,28,12,.10), 0 16px 32px -12px rgba(60,28,12,.15)",
    blatt: "0 20px 48px rgba(49,26,22,.22)",
    toast: "0 12px 32px rgba(49,26,22,.30)",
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

export const V4_UEBERLAGERUNG = { hell: "rgba(49,26,22,.40)", dunkel: "rgba(0,0,0,.60)" };

export const V4_RADIEN = { klein: "8px", mittel: "12px", gross: "18px", pille: "999px" };

/* Kachelradius (Version 2): Radius der Kacheln/Karten nach der Designreferenz, 24 px, als CSS-Variable
   --v4-r-kachel. Bewusst keine fünfte Stufe in V4_RADIEN: Die Stufen sind die Ziele der festgeschriebenen
   Radius-Zuordnung (V4-3b, nächstliegende Stufe eines alten Literals) für Blätter, Dialoge und Bausteine im
   Inhalt; die Kachel betrifft nur die Karte selbst (.karte, .karte-still, .v4-karte). */
export const V4_RADIUS_KACHEL = "24px";

/* 4-px-Raster (Stufe 0 und 8 sind Crystal-Erweiterungen; 1 bis 7 unverändert) */
export const V4_ABSTAND = { 0: "0px", 1: "4px", 2: "8px", 3: "12px", 4: "16px", 5: "24px", 6: "32px", 7: "48px", 8: "64px" };

export const V4_SCHRIFT = {
  /* Betreiberentscheidung O6 A (16.12.2026): Geist (OFL 1.1, lokal, src/crystal15/Geist.woff2 mit Lizenztext Geist-OFL.txt,
     @font-face aus v4SchriftStil()) ist die erste Familie; Instrument Sans (src/schrift.css) bleibt die lokale Rückfallschrift. */
  familie: "Geist, 'Instrument Sans', -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, system-ui, sans-serif",
  /* Größe / Zeilenhöhe */
  klein: ["12.5px", "1.5"], text: ["14.5px", "1.55"], gross: ["17px", "1.5"],
  titel: ["22px", "1.25"], anzeige: ["30px", "1.15"],
  gewicht: { normal: 400, mittel: 550, fett: 700 },
};

/* Breite in CSS-Pixeln, an denen die Gestaltung geprüft wird (DESIGNSYSTEM Gate 2). */
export const V4_BREAKPOINTS = { s: 360, m: 430, tablet: 768, desktop: 1024, breit: 1440 };

export const V4_FOKUS = { breite: "3px", abstand: "2px", ziel: "44px" };

export const V4_BEWEGUNG = { kurz: ".14s", mittel: ".2s", kurve: "cubic-bezier(.4,0,.2,1)" };

/* Farbgruppen (Crystal-Gerüst): Die Schlüssel von V4_FARBEN sind getrennt nach ihrer Aufgabe. Marke und Akzent tragen
   Bedienung und Wiedererkennung; Signal trägt Bedeutung (Rot = kritisch/Unterbesetzung, Gelb = Prüfbedarf,
   Grün = erfüllt, Info neutral); Schicht trägt Früh/Spät/Nacht und die Dienstfarben; Kachel sind die Flächen der
   Namenszeichen und Symbolfelder. pruefungen/crystal15-designsystem.test.js prüft, dass die Gruppen zusammen
   genau V4_FARBEN abdecken, sich nicht überschneiden und im Farbton auseinanderliegen (Marke gegen Signal gegen Schicht). */
export const V4_FARBGRUPPEN = {
  flaeche: ["bg", "flaeche", "flaecheStill", "sidebar", "sidebarTief"],
  text: ["text", "dim", "aus"],
  linie: ["line", "lineSoft", "lineStark", "steuer"],
  akzent: ["accent", "accentHi", "accentDeep", "accentLight", "aufAkzent", "marke", "akzentAufDunkel", "focus", "focusInnen"],
  signal: ["ok", "warn", "danger", "info", "okLight", "warnLight", "dangerLight", "infoLight"],
  schicht: ["frueh", "fruehFlaeche", "spaet", "spaetFlaeche", "nacht", "nachtFlaeche"],
  kachel: ["akzent1", "akzent2", "akzent3", "akzent4", "akzent5"],
};

/* Crystal: Hintergrund, Glas, Kante und Reflex als eigene Gruppe, damit crystal.css keinen Farbwert braucht (Variablen
   --c15-…, erzeugt in stil.js). Alle Werte sind CSS-Werte; Reihenfolge der Ebenen von oben nach unten.
     grund       Seitenhintergrund (feststehend hinter dem Glas: räumliche Trennung Hintergrund/Glas);
                 grundStuetzen = die deckenden Stützfarben (halbtransparente Reflexfarben des Hintergrunds prüft der Test im
                 schlechtesten Fall über jeder deckenden Stützfarbe)
     glas        Glasfläche normal, glasLeicht (dekorativ, wenig Text), glasStark (viel Text, fast deckend)
     licht       Rand der Glasfläche (hell)
     kopf        Fläche der Kopf- und Tableiste
     kante       Innenlicht an den Kanten (inset), tiefe: Schlagschatten (Abstand zum Hintergrund)
     kantenverlauf  feine Lichtbrechung an der Außenkante (Ring von 1 px, schräger Farbverlauf)
     akzentFlaeche  Akzentknopf (Verlauf), knopf: Schrift darauf
     kleinFlaeche  Kleinflächen (Pillen, Zeilen) innerhalb einer Glaskarte: durchscheinend wie die Karte (color-mix, nur mit @supports)
     glanz, glanzHell  zwei Reflexe (Lage je Fläche deterministisch, crystal.css); streifen: dünner Lichtstreif (Winkel und Lage je Fläche)
   Kontrast: pruefungen/crystal15-designsystem.test.js rechnet Text auf allen Glasfeldern über jedem Stützpunkt von
   `grund` nach (schlechtester Fall), nicht nur über der Grundfarbe. */
export const V4_CRYSTAL = {
  hell: {
    /* Hintergrund (Lichtflecken und weiche Hügel mit hellem Konturstreifen): Das Glas davor weichzeichnet und sättigt
       sie, an den Kanten und Konturen "bricht" sich das Bild sichtbar (räumliche Trennung Hintergrund/Glas). */
    grund: "radial-gradient(circle 64px at 71% 27%, #ffffffb0, transparent), radial-gradient(circle 44px at 39% 81%, #ffd6b8b0, transparent), "
      + "radial-gradient(circle 92px at 24% 38%, #cfe0f68c, transparent), radial-gradient(circle 58px at 91% 55%, #ffd2b0a0, transparent), "
      + "radial-gradient(ellipse 34% 40% at 84% 8%, #ffd8bf70, transparent 72%), radial-gradient(ellipse 30% 40% at 6% 72%, #cbd9ee, transparent 72%), "
      + "radial-gradient(ellipse 28% 36% at 6% 14%, #d6e4f58c, transparent 72%), "
      + "radial-gradient(ellipse 82% 58% at 102% -8%, #fbe0cf66 0 60%, #ffffffa6 60.4%, #ffffff00 63%), "
      + "radial-gradient(ellipse 70% 50% at -8% 42%, #dde6f666 0 58%, #ffffff99 58.4%, #ffffff00 61%), "
      + "radial-gradient(ellipse 150% 62% at 18% 122%, #fbe0cf80 0 61%, #ffffffa6 61.4%, #ffffff00 64%), "
      + "radial-gradient(ellipse 100% 64% at 104% 104%, #f9d9c680 0 58%, #ffffff99 58.4%, #ffffff00 61%), "
      + "linear-gradient(152deg, #e1e6f4, #f8eae1 49%, #f4c9ae)",
    grundStuetzen: ["#cbd9ee", "#e1e6f4", "#f8eae1", "#f4c9ae"],
    /* Glasfüllung: von stärker durchscheinend (oben links) zu dichter (unten rechts); je Rolle verschieden:
       glas = Karte, glasLeicht = dekorativ (wenig Text), glasStark = viel Text (Start-Kacheln, Listen) */
    glas: "radial-gradient(ellipse 52% 64% at 92% 6%, #fffef866, transparent), linear-gradient(138deg, #eef4ff7a, #fffcf8b4 46%, #ffeee0e6)",
    glasLeicht: "linear-gradient(138deg, #eef4ff8c, #fffcf84a 52%, #ffefe3b8)",
    glasStark: "linear-gradient(138deg, #f1f6ffa8, #fffcf8d8 46%, #fff0e4ee)",
    licht: "#fffffff0", kopf: "#fffbf5d9",
    /* Kante (Lichtbrechung): heller Saum, innen weicher Randschein, farbiger Saum gegenüber (kühl oben links, warm unten rechts) */
    kante: "inset 1px 1.5px 1px #ffffff, inset 3px 3px 5px -2px #ffffffe6, inset 1.5px 1.5px 0 -0.5px #b9d3ffd9, inset -1.5px -1.5px 0 -0.5px #ffb98fd9, inset 0 0 16px #ffffff80, inset 0 -12px 20px -14px #ffa874a6",
    tiefe: "0 0 0 1px #c9a58e3d, 0 1px 2px #69320e14, 0 6px 14px -4px #95462026, 0 22px 44px -12px #95462033",
    kantenverlauf: "linear-gradient(135deg, #ffffffe6, #bcd6ffa6 10%, #ffffff00 34%, #ffffff00 56%, #ffc9a4b3 74%, #ffffffe6 92%)",
    akzentFlaeche: "linear-gradient(154deg, #ab471f, #822f0f 61%, #60230f)", knopf: "#fffaf6",
    glanz: "#ffa66a52", glanzHell: "#8fc2ff4d", streifen: "#ffffffcc",
    kleinFlaeche: "color-mix(in srgb, #f5f1e9 58%, transparent)",
  },
  dunkel: {
    grund: "radial-gradient(circle 70px at 66% 30%, #ffb8671f, transparent), radial-gradient(circle 52px at 33% 76%, #8fb8ff2e, transparent), "
      + "radial-gradient(circle 84px at 80% 52%, #ffa04a24, transparent), radial-gradient(circle 96px at 18% 30%, #6fa0ff26, transparent), "
      + "radial-gradient(ellipse 28% 42% at 98% 17%, #f7894949, transparent), radial-gradient(ellipse 44% 49% at 14% 94%, #37548c9c, transparent), "
      + "radial-gradient(ellipse 53% 24% at 56% -4%, #293954, transparent), "
      + "radial-gradient(ellipse 82% 58% at 102% -8%, #16263cb0 0 60%, #cde7ff24 60.4%, #cde7ff00 63%), "
      + "radial-gradient(ellipse 70% 50% at -8% 42%, #1b2d4aa0 0 58%, #ffb86724 58.4%, #ffb86700 61%), "
      + "radial-gradient(ellipse 150% 62% at 22% 124%, #16263ccc 0 60%, #cde7ff24 60.4%, #cde7ff00 63%), "
      + "radial-gradient(ellipse 100% 64% at 106% 106%, #1b2d4acc 0 57%, #ffb86728 57.4%, #ffb86700 60%), "
      + "linear-gradient(150deg, #111d31, #060b13 54%, #121d32)",
    grundStuetzen: ["#293954", "#111d31", "#060b13", "#121d32"],
    glas: "radial-gradient(ellipse 54% 46% at 1% 0%, #9ccdff22, transparent), linear-gradient(142deg, #1d3047a0, #0b1423cc 46%, #182b42e6)",
    glasLeicht: "linear-gradient(142deg, #1d3047bc, #0b142370 48%, #182b42b8)",
    glasStark: "linear-gradient(142deg, #1d3047a8, #0b1423e0 46%, #182b42f0)",
    licht: "#d5e6ff7a", kopf: "#142237de",
    kante: "inset 1px 1.5px 1px #e4f0ffa6, inset 3px 3px 5px -2px #cde7ff66, inset 1.5px 1.5px 0 -0.5px #8fb8ff8c, inset -1.5px -1.5px 0 -0.5px #ffb86799, inset 0 0 18px #94bcff26, inset 0 -14px 22px -16px #ffb86752",
    tiefe: "0 2px 4px #01061359, 0 12px 26px -6px #00081766, 0 28px 54px -14px #00040d80",
    kantenverlauf: "linear-gradient(135deg, #e4f0ffa6, #8fb8ff8c 10%, #cde7ff00 34%, #cde7ff00 56%, #ffb867a6 74%, #cde7ff80 92%)",
    akzentFlaeche: "radial-gradient(ellipse 44% 55% at 9% 123%, #ffb86784, transparent), linear-gradient(158deg, #544039, #253044 38%, #0b111d 72%, #35445c)",
    knopf: "#fffaf1",
    glanz: "#ff974b3d", glanzHell: "#cde7ff26", streifen: "#cde7ff26",
    kleinFlaeche: "color-mix(in srgb, #18263c 62%, transparent)",
  },
};

/* Glasform (nicht Farbe): Weichzeichner kommt aus V4_GLAS.weichzeichner. Rundung der Glasfläche = Kachelradius
   (V4_RADIUS_KACHEL), Rückfall border-radius; `squircle` nur, wo der Browser corner-shape kennt. */
export const V4_GLASFORM = { saettigung: "150%", kantenbreite: "1px", reflexVarianten: 8 };

/* Modi (Crystal, Stufe c): Überlagerungen als Variablen, ein Pfad für beide Varianten (kein zweites CSS für Midnight).
   Erzeugt in stil.js (v4ModiStil), gebunden an
     kontrast     .sw-root.feldmodus (Erhöhter Kontrast, persönliche Einstellung) und @media (prefers-contrast: more)
     transparenz  @media (prefers-reduced-transparency: reduce) und (forced-colors: active)
     dicht        .sw-root.dicht
     bewegung     html.weniger-bewegung und @media (prefers-reduced-motion: reduce)
   Erhöhter Kontrast: Text, Linien und Signalfarben je Palette (Vorschlag zur Sichtabnahme); Text >= 7:1, Linien und
   Steuerelemente >= 3:1 bzw. 4,5:1 (pruefungen/crystal15-designsystem.test.js rechnet beide Paletten nach). Glas, Reflexe,
   Kantenlicht und Schatten entfallen, die Flächen sind opak, die Kante ist eine durchgehende Linie von 2 px.
   Werte, die mit "var(" beginnen, verweisen auf Variablen der gewählten Palette (damit beide Paletten dieselbe Regel nutzen). */
const OPAK = (farbe) => `linear-gradient(${farbe}, ${farbe})`;
export const V4_MODI = {
  kontrast: {
    farben: {
      hell: {
        text: "#1a0d08", dim: "#4a3228", aus: "#54423a",
        line: "#908179", lineSoft: "#8c827b", lineStark: "#76645a", steuer: "#6c564a",
        accent: "#7e3413", accentHi: "#6e2a0c", accentDeep: "#4d1a07", aufAkzent: "#ffffff", marke: "#8e3a14",
        ok: "#0c5636", warn: "#584a0b", danger: "#8d1b40", info: "#015362",
        focus: "#1f3a74", focusInnen: "#ffffff",
        frueh: "#1d4990", spaet: "#703665", nacht: "#513d89",
      },
      dunkel: {
        text: "#ffffff", dim: "#d9e2f0", aus: "#b4c2d8",
        line: "#66748a", lineSoft: "#66748a", lineStark: "#8fa3c0", steuer: "#9bb0cf",
        accent: "#ffe0a0", accentHi: "#fff0cf", accentDeep: "#ffc680", aufAkzent: "#060b13", marke: "#ffbe80",
        ok: "#b5fad4", warn: "#f4f56a", danger: "#ffc2c0", info: "#9ad9df",
        focus: "#a8dcff", focusInnen: "#060b13",
        frueh: "#b4d0fa", spaet: "#f5a4d2", nacht: "#cdc4f9",
      },
    },
    /* Glas wird zur opaken Fläche mit durchgehender Kante (Verweise auf die Variablen der Palette) */
    crystal: {
      grund: "none", glas: OPAK("var(--v4-flaeche)"), glasLeicht: OPAK("var(--v4-flaeche)"), glasStark: OPAK("var(--v4-flaeche)"),
      licht: "var(--v4-line-stark)", kopf: OPAK("var(--v4-flaeche)"),
      kante: "0 0 0 0 transparent", tiefe: "0 0 0 0 transparent", kantenverlauf: OPAK("var(--v4-line-stark)"),
      akzentFlaeche: OPAK("var(--v4-accent)"), knopf: "var(--v4-auf-akzent)", glanz: "transparent", glanzHell: "transparent", streifen: "transparent", kleinFlaeche: "var(--v4-flaeche-still)",
      filter: "none", kantenbreite: "2px",
    },
    glas: { flaeche: "var(--v4-flaeche)", rand: "var(--v4-line-stark)", grund: "var(--v4-flaeche)", weichzeichner: "0px" },
    fokusBreite: "4px",
  },
  /* Reduzierte Transparenz und Windows-Kontrastfarben: gleiche Farben, aber opake Flächen ohne Weichzeichner und Reflexe */
  transparenz: {
    crystal: {
      grund: "none", glas: OPAK("var(--v4-glas-grund)"), glasLeicht: OPAK("var(--v4-flaeche-still)"), glasStark: OPAK("var(--v4-glas-grund)"),
      kopf: OPAK("var(--v4-glas-grund)"), glanz: "transparent", glanzHell: "transparent", streifen: "transparent", kleinFlaeche: "var(--v4-flaeche-still)", filter: "none",
    },
    glas: { flaeche: "var(--v4-glas-grund)", weichzeichner: "0px" },
  },
  /* Glasintensität (Crystal 1.5 Phase 2, Track 2A): „standard“ nutzt die Basistokens (kein Attribut).
     „dezent“ = ruhigerer Weichzeichner, höhere Deckkraft, zurückhaltendere Reflexe;
     „intensiv“ = stärkerer Liquid-Glass-Eindruck, aber >= 4,5:1 für text/dim über allen grundStuetzen in beiden Themen.
     Wird in stil.js VOR Barrierefreiheitsmodi ausgegeben (geringere/gleiche Spezifität via :where). */
  glasIntensitaet: {
    dezent: {
      crystal: {
        hell: {
          glas: "radial-gradient(ellipse 52% 64% at 92% 6%, #fffef840, transparent), linear-gradient(138deg, #f3f7ffcf, #fffcf8e6 46%, #fff2e8f5)",
          glasLeicht: "linear-gradient(138deg, #f2f6ffbf, #fffcf8c8 52%, #fff1e6e8)",
          glasStark: "linear-gradient(138deg, #f5f8ffe6, #fffcf8f0 46%, #fff4eaf8)",
          kopf: "#fffbf5f2",
          kante: "inset 1px 1px 1px #ffffffcc, inset 0 0 12px #ffffff52, inset 0 -8px 16px -14px #ffa87452",
          tiefe: "0 0 0 1px #c9a58e2e, 0 1px 2px #69320e0f, 0 8px 20px -6px #9546201f",
          kantenverlauf: "linear-gradient(135deg, #ffffffa6, #bcd6ff52 14%, #ffffff00 38%, #ffffff00 60%, #ffc9a45c 78%, #ffffffa6 94%)",
          glanz: "#ffa66a24", glanzHell: "#8fc2ff21", streifen: "#ffffff66",
          filter: "blur(12px) saturate(120%)",
        },
        dunkel: {
          glas: "radial-gradient(ellipse 54% 46% at 1% 0%, #9ccdff14, transparent), linear-gradient(142deg, #1d3047d4, #0b1423eb 46%, #182b42f5)",
          glasLeicht: "linear-gradient(142deg, #1d3047d9, #0b1423bf 48%, #182b42e0)",
          glasStark: "linear-gradient(142deg, #1d3047de, #0b1423f2 46%, #182b42fa)",
          kopf: "#142237f2",
          kante: "inset 1px 1px 1px #e4f0ff5c, inset 0 0 12px #94bcff1a, inset 0 -10px 18px -16px #ffb8672e",
          tiefe: "0 1px 3px #01061347, 0 8px 20px -6px #00081752",
          kantenverlauf: "linear-gradient(135deg, #e4f0ff5c, #8fb8ff47 14%, #cde7ff00 38%, #cde7ff00 60%, #ffb86752 78%, #cde7ff47 94%)",
          glanz: "#ff974b1f", glanzHell: "#cde7ff14", streifen: "#cde7ff14",
          filter: "blur(12px) saturate(120%)",
        },
      },
      glas: {
        hell: { flaeche: "rgba(255,251,245,.93)" },
        dunkel: { flaeche: "rgba(16,27,44,.94)" },
        weichzeichner: "12px",
      },
    },
    intensiv: {
      crystal: {
        hell: {
          glas: "radial-gradient(ellipse 52% 64% at 92% 6%, #fffef87a, transparent), linear-gradient(138deg, #eef4ff6b, #fffcf8a8 46%, #ffeee0db)",
          glasLeicht: "linear-gradient(138deg, #eef4ff80, #fffcf84c 52%, #ffefe3ad)",
          glasStark: "linear-gradient(138deg, #f1f6ffa0, #fffcf8cf 46%, #fff0e4e6)",
          kopf: "#fffbf5c9",
          kante: "inset 1px 1.5px 1px #ffffff, inset 3px 3px 6px -1px #fffffff2, inset 1.8px 1.8px 0 -0.5px #a8c9fff0, inset -1.8px -1.8px 0 -0.5px #ffb07df0, inset 0 0 20px #ffffff99, inset 0 -14px 24px -14px #ffa874c2",
          tiefe: "0 0 0 1px #c9a58e4d, 0 2px 4px #69320e1a, 0 8px 18px -4px #95462030, 0 26px 52px -12px #95462040",
          kantenverlauf: "linear-gradient(135deg, #fffffff5, #adcaffcc 10%, #ffffff00 34%, #ffffff00 54%, #ffbf94d9 74%, #fffffff5 92%)",
          glanz: "#ffa66a54", glanzHell: "#8fc2ff50", streifen: "#ffffffd9",
          filter: "blur(28px) saturate(190%)",
        },
        dunkel: {
          glas: "radial-gradient(ellipse 54% 46% at 1% 0%, #9ccdff26, transparent), linear-gradient(142deg, #1d30479e, #0b1423c2 46%, #182b42de)",
          glasLeicht: "linear-gradient(142deg, #1d3047b3, #0b14236b 48%, #182b42ad)",
          glasStark: "linear-gradient(142deg, #1d3047a3, #0b1423d6 46%, #182b42eb)",
          kopf: "#142237cf",
          kante: "inset 1px 1.5px 1px #e4f0ffc2, inset 3px 3px 6px -1px #cde7ff80, inset 1.8px 1.8px 0 -0.5px #8fb8ffab, inset -1.8px -1.8px 0 -0.5px #ffb867b8, inset 0 0 22px #94bcff36, inset 0 -16px 26px -16px #ffb8676b",
          tiefe: "0 3px 6px #0106136b, 0 14px 30px -6px #0008177a, 0 32px 62px -14px #00040d94",
          kantenverlauf: "linear-gradient(135deg, #e4f0ffcc, #8fb8ffb3 10%, #cde7ff00 34%, #cde7ff00 54%, #ffb867cc 74%, #cde7ffa6 92%)",
          glanz: "#ff974b3d", glanzHell: "#cde7ff26", streifen: "#cde7ff26",
          filter: "blur(28px) saturate(190%)",
        },
      },
      glas: {
        hell: { flaeche: "rgba(255,251,245,.75)" },
        dunkel: { flaeche: "rgba(16,27,44,.76)" },
        weichzeichner: "28px",
      },
    },
  },
  /* Dichte: engerer Abstand; die Trefferfläche bleibt >= 24 px (WCAG 2.5.8) */
  dicht: { abstand: { 3: "10px", 4: "12px", 5: "16px", 6: "24px", 7: "32px" }, ziel: "36px" },
  /* Weniger Bewegung: keine Übergänge über die Variablen */
  bewegung: { kurz: "0s", mittel: "0s" },
};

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
