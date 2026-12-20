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
  hell: { flaeche: "rgba(255,251,245,.78)", rand: "rgba(87,42,18,.16)", grund: "#fffbf5" },
  dunkel: { flaeche: "rgba(16,27,44,.78)", rand: "rgba(213,230,255,.28)", grund: "#101b2c" },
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
       glas = Karte, glasLeicht = dekorativ (wenig Text), glasStark = viel Text (Start-Kacheln, Listen).
       Abgeglichen mit Original-Crystal-1.5-Referenz (crystal.css/cards.css) unter WCAG 2.2 AA (Worst-Case über grundStuetzen). */
    glas: "radial-gradient(ellipse 52% 64% at 92% 6%, #fffef85c, transparent), linear-gradient(138deg, #eef4ff66, #fffcf899 46%, #ffede0cf)",
    glasLeicht: "linear-gradient(138deg, #eef4ff5c, #fffcf84c 52%, #ffece0a6)",
    glasStark: "linear-gradient(138deg, #f1f6ff8f, #fffcf8c7 46%, #fff0e4e8)",
    licht: "#fffdf5c7", kopf: "#fffbf5a8",
    kopfFlaeche: "linear-gradient(180deg, #fff9f0c9, #fffcf466)",
    /* Seitenleiste (räumliche Tiefe statt flachem Block, angelehnt an crystal.css/porcelain.css): durchscheinendes dunkles Glas */
    leiste: "linear-gradient(175deg, #211927d9, #2b1a14c7 57%, #221212e6)",
    leisteKante: "inset -1px 0 0 #ffffff47, 3px 0 20px #2c140e1a",
    /* Kante (hauchfeiner, gerichteter Haarlinien-Reflex oben/Schulter statt 360°-Rahmen) */
    kante: "inset 0 1px 0 #ffffffd9, inset 1px 1.5px 2px #ffffffb8, inset 1px 1.5px 3px -1px #b9d3ff4d, inset -1px -1px 2px -1px #ffb98f38, inset 0 0 12px #ffffff38, inset 0 -6px 14px -10px #ffa87429",
    tiefe: "0 0 0 1px #8e512914, 0 1px 2px #5c37191a, 0 8px 20px -4px #6233151c, 0 20px 40px -12px #62331520",
    kantenverlauf: "linear-gradient(135deg, #ffffffc9, #bcd6ff52 10%, #ffffff00 28%, #ffffff00 68%, #ffc9a44d 86%, #ffffff8c 98%)",
    akzentFlaeche: "linear-gradient(154deg, #ab471f, #822f0f 61%, #60230f)", knopf: "#fffaf6",
    glanz: "#ffa66a4d", glanzHell: "#8fc2ff48", streifen: "#ffffffc0",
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
    /* Glasfüllung Midnight Amber: tiefes Rauchglas nach midnight.css, echte Transparenz bei >= 4,5:1 über grundStuetzen */
    glas: "radial-gradient(ellipse 54% 46% at 1% 0%, #9ccdff1c, transparent), linear-gradient(142deg, #14243885, #080f1cbf 46%, #112036e0)",
    glasLeicht: "linear-gradient(142deg, #1424388a, #080f1c73 48%, #112036cf)",
    glasStark: "linear-gradient(142deg, #14243899, #080f1cd6 46%, #112036ed)",
    licht: "#d5e6ff2e", kopf: "#101b2ca3",
    kopfFlaeche: "linear-gradient(180deg, #142237c9, #0e19296b)",
    /* Seitenleiste Midnight Amber: durchscheinendes Rauchglas nach midnight.css mit warmem Bodenschein */
    leiste: "radial-gradient(ellipse 140% 29% at 16% 95%, #a15e363d, transparent), linear-gradient(175deg, #05070ae0, #0e1929cc 65%, #161922db)",
    leisteKante: "inset -1px 0 0 #d5e6ff24, 5px 0 22px #0106133d",
    /* Hauchfeiner gerichteter Haarlinien-Reflex wie midnight.css --rim (kein harter Amber-Kunststoffrahmen) */
    kante: "inset 0 1px 0 #dcebff5c, inset 1px 1.5px 2px #cde7ff42, inset 1px 1.5px 3px -1px #8fb8ff2e, inset -1px -1px 2px -1px #ffb86724, inset 0 0 12px #94bcff14, inset 0 -8px 16px -12px #ffb8671c",
    tiefe: "0 2px 4px #01061342, 0 12px 24px -6px #0008174f, 0 24px 48px -14px #00040d66",
    kantenverlauf: "linear-gradient(135deg, #e4f0ff59, #8fb8ff4f 10%, #cde7ff00 28%, #cde7ff00 68%, #ffb8674f 86%, #cde7ff38 98%)",
    akzentFlaeche: "radial-gradient(ellipse 44% 55% at 9% 123%, #ffb86784, transparent), linear-gradient(158deg, #544039, #253044 38%, #0b111d 72%, #35445c)",
    knopf: "#fffaf1",
    glanz: "#ff974b3a", glanzHell: "#cde7ff26", streifen: "#cde7ff26",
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
      licht: "var(--v4-line-stark)", kopf: OPAK("var(--v4-flaeche)"), kopfFlaeche: OPAK("var(--v4-flaeche)"),
      leiste: OPAK("var(--v4-sidebar)"), leisteKante: "0 0 0 0 transparent",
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
      kopf: OPAK("var(--v4-glas-grund)"), kopfFlaeche: OPAK("var(--v4-glas-grund)"),
      leiste: OPAK("var(--v4-sidebar)"), leisteKante: "0 0 0 0 transparent",
      glanz: "transparent", glanzHell: "transparent", streifen: "transparent", kleinFlaeche: "var(--v4-flaeche-still)", filter: "none",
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
          glas: "radial-gradient(ellipse 52% 64% at 92% 6%, #fffef826, transparent), linear-gradient(138deg, #f5f8ffcf, #fffcf8eb 46%, #fff3eaff)",
          glasLeicht: "linear-gradient(138deg, #f4f7ffc2, #fffcf8db 52%, #fff1e7f5)",
          glasStark: "linear-gradient(138deg, #f7f9ffdb, #fffcf8f2 46%, #fff5edff)",
          kopf: "#fffbf5f2",
          kopfFlaeche: "linear-gradient(180deg, #fffbf5fa, #fff8f0e8)",
          leiste: "linear-gradient(175deg, #211927fc, #321c16f7 57%, #241310ff)",
          leisteKante: "inset -1px 0 0 #ffffff1f, 2px 0 12px #2c140e14",
          kante: "inset 0 1px 0 #ffffff8c, inset 0 0 6px #ffffff24, inset 0 -4px 10px -10px #ffa8741f",
          tiefe: "0 0 0 1px #8e51290f, 0 1px 2px #5c37190a, 0 4px 12px -6px #62331512",
          kantenverlauf: "linear-gradient(135deg, #ffffff59, #bcd6ff24 12%, #ffffff00 32%, #ffffff00 72%, #ffc9a429 88%, #ffffff52 98%)",
          glanz: "#ffa66a14", glanzHell: "#8fc2ff12", streifen: "#ffffff40",
          filter: "blur(8px) saturate(108%)",
        },
        dunkel: {
          glas: "radial-gradient(ellipse 54% 46% at 1% 0%, #9ccdff0a, transparent), linear-gradient(142deg, #1b2d45d4, #0b1423f0 46%, #14243aff)",
          glasLeicht: "linear-gradient(142deg, #1b2d45bd, #0b1423db 48%, #14243af2)",
          glasStark: "linear-gradient(142deg, #1d3047db, #0b1423f5 46%, #16273eff)",
          kopf: "#101b2cf2",
          kopfFlaeche: "linear-gradient(180deg, #142237fa, #0e1929e8)",
          leiste: "radial-gradient(ellipse 140% 29% at 16% 95%, #a15e3617, transparent), linear-gradient(175deg, #05070afc, #0e1929f7 65%, #141720fc)",
          leisteKante: "inset -1px 0 0 #d5e6ff12, 3px 0 14px #01061329",
          kante: "inset 0 1px 0 #cde7ff24, inset 0 0 6px #94bcff0a, inset 0 -6px 12px -12px #ffb86712",
          tiefe: "0 1px 2px #0106132e, 0 6px 14px -6px #00081736",
          kantenverlauf: "linear-gradient(135deg, #e4f0ff24, #8fb8ff1a 12%, #cde7ff00 32%, #cde7ff00 72%, #ffb8671c 88%, #cde7ff1f 98%)",
          glanz: "#ff974b12", glanzHell: "#cde7ff0c", streifen: "#cde7ff0c",
          filter: "blur(8px) saturate(108%)",
        },
      },
      glas: {
        hell: { flaeche: "rgba(255,251,245,.95)" },
        dunkel: { flaeche: "rgba(16,27,44,.95)" },
        weichzeichner: "8px",
      },
    },
    intensiv: {
      crystal: {
        hell: {
          glas: "radial-gradient(ellipse 52% 64% at 92% 6%, #fffef880, transparent), linear-gradient(138deg, #f3f7ff57, #fffcf85e 46%, #fff1e499)",
          glasLeicht: "linear-gradient(138deg, #f5f9ff5e, #fffcf854 52%, #fff2e68c)",
          glasStark: "linear-gradient(138deg, #f3f7ff5c, #fffcf880 46%, #ffeedca8)",
          kopf: "#fffbf559",
          kopfFlaeche: "linear-gradient(180deg, #fff9f080, #fffcf426)",
          leiste: "linear-gradient(175deg, #241418c7, #361910bc 55%, #1f0e0bdb)",
          leisteKante: "inset -1px 0 0 #ffffff75, 5px 0 30px #2c140e2e",
          kante: "inset 0 1px 0 #ffffff, inset 1px 2px 3px #ffffffeb, inset 1.5px 1.5px 3.5px -1px #a8c9ff8a, inset -1px -1.5px 3px -1px #ffb07d6e, inset 0 0 18px #ffffff66, inset 0 -10px 20px -12px #ffa87459",
          tiefe: "0 0 0 1px #8e512924, 0 2px 5px #5c371926, 0 12px 30px -4px #6233152e, 0 30px 60px -12px #62331538",
          kantenverlauf: "linear-gradient(135deg, #ffffff, #adcaff94 11%, #ffffff00 30%, #ffffff00 66%, #ffbf948a 85%, #ffffffd1 98%)",
          glanz: "#ffa66a52", glanzHell: "#8fc2ff54", streifen: "#ffffffeb",
          filter: "blur(32px) saturate(215%)",
        },
        dunkel: {
          glas: "radial-gradient(ellipse 54% 46% at 1% 0%, #9ccdff33, transparent), linear-gradient(142deg, #0b16266b, #060b168c 46%, #0a1729ad)",
          glasLeicht: "linear-gradient(142deg, #0b162670, #060b166b 48%, #0a172999)",
          glasStark: "linear-gradient(142deg, #0b162670, #060b1696 46%, #0a1729b5)",
          kopf: "#101b2c59",
          kopfFlaeche: "linear-gradient(180deg, #14223780, #0e192929)",
          leiste: "radial-gradient(ellipse 140% 29% at 16% 95%, #a15e3666, transparent), linear-gradient(175deg, #05070ab8, #0e19299e 65%, #181a24b8)",
          leisteKante: "inset -1px 0 0 #d5e6ff47, 7px 0 32px #0106135c",
          kante: "inset 0 1px 0 #dcebff9e, inset 1px 2px 3px #cde7ff7a, inset 1.5px 1.5px 3.5px -1px #8fb8ff5c, inset -1px -1.5px 3px -1px #ffb86752, inset 0 0 18px #94bcff2e, inset 0 -12px 20px -12px #ffb86742",
          tiefe: "0 3px 6px #0106135c, 0 16px 36px -6px #00081770, 0 34px 68px -14px #00040d87",
          kantenverlauf: "linear-gradient(135deg, #e4f0ff9e, #8fb8ff7a 11%, #cde7ff00 30%, #cde7ff00 66%, #ffb86775 85%, #cde7ff6b 98%)",
          glanz: "#ff974b38", glanzHell: "#cde7ff29", streifen: "#cde7ff29",
          filter: "blur(32px) saturate(215%)",
        },
      },
      glas: {
        hell: { flaeche: "rgba(255,251,245,.52)" },
        dunkel: { flaeche: "rgba(16,27,44,.52)" },
        weichzeichner: "32px",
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
