/* ==========================================================================
   V4 GLASS — Oberflächenschicht der Hauptanwendung (Phase 2)

   Legt sich über den bestehenden Stil der App (bauStyles in App.jsx) und
   ändert nur Form und Zustand: Radien, Flächen, Ränder, Schatten, Fokus,
   Glas an Navigation und Dialogen, Mindestgrößen für Touch.

   Farben und Maße kommen ausschließlich aus den Tokens (var(--v4-…); die Tönungen
   der Seitenleiste als var(--sl-…) aus V4_SEITENLEISTE, App.jsx). Diese
   Datei enthält keinen Farbwert. Die Gültigkeit der Klassen prüft
   pruefungen/v4-app-stil.test.js gegen den tatsächlichen App-Stil.

   Scope: html[data-v4-app]. Die Anwendung setzt das Attribut beim Thema.
   Tabellen und Eingabeformulare bleiben opak (kein Glas), siehe DESIGNSYSTEM
   Qualitätsgate 5 und 1.
   ========================================================================== */

/** Klassen, die diese Schicht überschreibt. Der Test prüft, dass jede davon im App-Stil vorkommt. */
export const V4_APP_KLASSEN = [
  "sw-root", "seitenleiste", "slink", "karte", "karte-still", "untertitel", "btn-ok", "karte-hover", "noprint", "btn", "btn-primary", "btn-sm", "inp", "sel", "blatt", "sheet-back", "toast", "seg", "suchknopf", "inhalt",
];

export const v4AppStil = () => `
/* ---- V4 Oberflächenschicht (Phase 2) ---- */
html[data-v4-app] :focus-visible{
  outline:var(--v4-fokus-breite) solid var(--v4-focus); outline-offset:var(--v4-fokus-abstand);
  box-shadow:0 0 0 var(--v4-fokus-abstand) var(--v4-focus-innen);}

/* Inhalt: auf schmalen Breiten ohne Überlauf (Innenabstand zählt zur Breite) */
html[data-v4-app] main.bereich{box-sizing:border-box; max-width:100%; min-width:0;}
html[data-v4-app] .inhalt{min-width:0; max-width:100%;}
/* Raster ohne eigene Spaltenvorgabe: Kinder dürfen schmaler werden als ihr Inhalt (Formularfelder
   mit Platzhaltertext weiteten sonst die Spalte über das Fenster, belegt in der Betreiberkonsole „Neuer Mandant“) */
/* Zeilen, die umbrechen dürfen, begrenzen ihre Kinder auf die Zeilenbreite (Jahresansicht-Kopf auf 320 px) */
html[data-v4-app] main.bereich [style*="flex-wrap: wrap"] > *{max-width:100%;}
html[data-v4-app] main.bereich [style*="display: grid"]:not([style*="grid-template-columns"]) > *{min-width:0;}

/* Navigation: dunkle Seitenleiste; aktiver Eintrag als helle Tönung mit Akzentkante.
   V4-2c: Hover und Aktiv tragen die Tönungen der Seitenleiste (V4_SEITENLEISTE.hover/.an), nicht das Glas des
   Inhalts (--v4-glas): das ergab im hellen Thema weiße Schrift auf heller Glasfläche = 1,76:1 (WCAG 1.4.3).
   --sl-hover/--sl-an setzt der App-Stil aus V4_SEITENLEISTE (App.jsx seitenleisteVariablen), in beiden Themen gleich. */
html[data-v4-app] .seitenleiste{background:var(--v4-sidebar); border-right:1px solid var(--v4-glas-rand);}
html[data-v4-app] .slink{min-height:var(--v4-ziel); border-radius:var(--v4-r-mittel);}
html[data-v4-app] .slink:hover{background:var(--sl-hover);}
html[data-v4-app] .slink.on{background:var(--sl-an);
  border:1px solid var(--v4-glas-rand);}
html[data-v4-app] .slink.on::before{background:var(--v4-akzent-auf-dunkel);}

/* Karten im Raster: Rasterspalte darf schmaler werden als der Inhalt (kein Überlauf) */
html[data-v4-app] .karte, html[data-v4-app] .karte-hover, html[data-v4-app] .karte-still{min-width:0; max-width:100%; box-sizing:border-box;}
/* Auswahlleisten und Behälter im Inhalt: nicht breiter als die Spalte (Personal, 320 px) */
html[data-v4-app] .noprint, html[data-v4-app] .seg{min-width:0; max-width:100%; box-sizing:border-box;}

/* Karten: opake Fläche, Rand 1px, Kachelradius (24 px, Designreferenz), V4-Schatten */
html[data-v4-app] .karte{background:var(--v4-flaeche); border:1px solid var(--v4-line);
  border-radius:var(--v4-r-kachel); box-shadow:var(--v4-schatten);}
html[data-v4-app] .karte-still{background:var(--v4-flaeche-still); border-color:var(--v4-line-soft);
  border-radius:var(--v4-r-kachel);}

/* Planer-Panels im Monatsplan (Angeheftete Einteilungen, Planvorschlag übernehmen, Plan verbessern; Klasse planer-panel):
   Kachel der Designreferenz (.k: Kachelfläche, 24 px, Innenabstand 22 px, Abstand 12 px, Kartenschatten), leise Knöpfe als
   graue Pille (.knopf.grau.klein: kachel2, 34 px). Primärknöpfe bleiben .btn-primary. Schrift text auf flaecheStill:
   >= 4,5:1 (v4-tokens.test.js, Text auf allen Flächen). Neue Klasse der Ansichten, keine Überschreibung des App-Stils:
   darum :root statt html und nicht in V4_APP_KLASSEN. */
:root[data-v4-app] .planer-panel{background:var(--v4-flaeche); border:1px solid var(--v4-line); box-shadow:var(--v4-schatten);
  padding:22px; display:flex; flex-direction:column; align-items:stretch; gap:12px; margin-bottom:16px;}
:root[data-v4-app] .planer-panel > *, :root[data-v4-app] .planer-panel p, :root[data-v4-app] .planer-panel ul{margin:0;}
:root[data-v4-app] .planer-panel ul{padding-left:20px;}
:root[data-v4-app] .planer-panel section, :root[data-v4-app] .planer-panel [id$="-inhalt"], :root[data-v4-app] .planer-panel #anheften-formular{
  display:flex; flex-direction:column; align-items:flex-start; gap:10px;}
:root[data-v4-app] .planer-panel > .btn{align-self:flex-start;}
:root[data-v4-app] .planer-panel .btn-quiet{background:var(--v4-flaeche-still); border-color:var(--v4-flaeche-still);
  color:var(--v4-text); font-weight:600;}
:root[data-v4-app] .planer-panel .btn-quiet:hover{background:var(--v4-line-soft); border-color:var(--v4-line); color:var(--v4-text);}

/* Knöpfe: Primär trägt aufAkzent auf accent (dunkle Schrift auf Mint im Dunkeln, helle im Hellen) */
html[data-v4-app] .btn{min-height:var(--v4-ziel); border-radius:var(--v4-r-pille); transition:background var(--v4-kurz) var(--v4-kurve), border-color var(--v4-kurz) var(--v4-kurve);}
html[data-v4-app] .btn-primary{background:var(--v4-accent); border-color:var(--v4-accent); color:var(--v4-auf-akzent);}
html[data-v4-app] .btn-primary:hover{background:var(--v4-accent-hi); border-color:var(--v4-accent-hi); color:var(--v4-auf-akzent);}
html[data-v4-app] .btn:focus-visible{outline:var(--v4-fokus-breite) solid var(--v4-focus); outline-offset:var(--v4-fokus-abstand);}
/* V4-2c: Fokusring auf der dunklen Seitenleiste im Akzent für dunkle Flächen (>= 3:1 gegen Leiste und Füllung der
   Einträge, beide Themen). Steht nach .btn:focus-visible: gleiche Spezifität (0,3,1), daher gewinnt diese Regel. */
html[data-v4-app] .seitenleiste :focus-visible{outline-color:var(--v4-akzent-auf-dunkel);}
html[data-v4-app] .btn-sm{min-height:34px;}

/* Auswahlfelder in der Akzentfarbe statt Systemblau */
html[data-v4-app] input[type="checkbox"], html[data-v4-app] input[type="radio"]{accent-color:var(--v4-accent);}

/* Eingabe: Rand mindestens 3:1, Fokus als Ring (nicht nur Randfarbe) */
html[data-v4-app] .inp,
html[data-v4-app] .sel,
html[data-v4-app] textarea.inp{background:var(--v4-flaeche); border:1px solid var(--v4-steuer);
  border-radius:var(--v4-r-mittel); color:var(--v4-text);}
/* Aufklapppfeil für Sel (W9-Befund 41): Die Kurzschreibweise background oben löschte das Pfeilbild aus App.jsx in
   jeder V4-Auswahl. Der Pfeil kommt aus zwei Verläufen in --v4-dim (passt in hell und dunkel, ohne Bilddatei). */
html[data-v4-app] .sel{padding-right:34px; background-repeat:no-repeat;
  background-image:linear-gradient(45deg, transparent 50%, var(--v4-dim) 50%), linear-gradient(135deg, var(--v4-dim) 50%, transparent 50%);
  background-position:right 18px center, right 13px center; background-size:5px 5px, 5px 5px;}
html[data-v4-app] .inp:focus,
html[data-v4-app] .sel:focus,
html[data-v4-app] textarea.inp:focus{outline:var(--v4-fokus-breite) solid var(--v4-focus);
  outline-offset:var(--v4-fokus-abstand); border-color:var(--v4-steuer);}

/* Dialoge und Blätter: opak für Formulare; Überlagerung über den Inhalt */
html[data-v4-app] .sheet-back{background:var(--v4-ueberlagerung);}
html[data-v4-app] .blatt{background:var(--v4-glas-grund); border:1px solid var(--v4-line);
  border-radius:var(--v4-r-gross); box-shadow:var(--v4-schatten-blatt);}

/* Verfügbarkeit: Am Telefon steht der Name des Zeitfensters über den sieben Tagen, sonst liefe der Sonntag aus dem Blatt. */
:root[data-v4-app] .vf-raster{display:grid; grid-template-columns:104px repeat(7,minmax(0,1fr)); gap:7px;}
@media (max-width:520px){
  :root[data-v4-app] .vf-raster{grid-template-columns:repeat(7,minmax(0,1fr)); gap:4px;}
  :root[data-v4-app] .vf-raster > .vf-zeile{grid-column:1 / -1;}
  :root[data-v4-app] .vf-raster > .vf-leer{display:none;}
}

/* Hinweise und Auswahl */
html[data-v4-app] .toast{background:var(--v4-glas-grund); color:var(--v4-text); border:1px solid var(--v4-line);
  border-radius:var(--v4-r-mittel); box-shadow:var(--v4-schatten);}
/* Rücknahmeknopf: Der Grundstil (App.jsx) färbt ihn für den dunklen Streifen (accentGlanz); auf dem hellen Glasgrund
   ergab das rund 2:1 (axe color-contrast, WP-33 Teil 4). Der Akzent erreicht auf dem Grund in beiden Themen >= 4,5:1. */
html[data-v4-app] .toast button{color:var(--v4-accent);}
html[data-v4-app] .seg button{min-height:var(--v4-ziel);}
html[data-v4-app] .suchknopf{background:var(--v4-flaeche); border-color:var(--v4-steuer);}

/* Touch: Ziele mindestens 44 px, wo ein grober Zeiger genutzt wird */
@media (pointer: coarse){
  html[data-v4-app] .btn, html[data-v4-app] .slink, html[data-v4-app] .seg button{min-height:var(--v4-ziel);}
}
/* Telefonbreite: Eingabefelder und Auswahllisten mit derselben Untergrenze wie Schaltflächen (e2e/nutzerablaeufe-2-telefon.spec.mjs) */
@media (max-width: 560px){
  html[data-v4-app] .inp, html[data-v4-app] .sel, html[data-v4-app] input[type="file"]{min-height:var(--v4-ziel);}
}

/* WP-40 (WCAG 1.4.10 Reflow, gemessen bei 320 px): Die Seitenüberschrift (h1.titel, 38 px) ragte bei langen Wörtern
   ("Belastungsverteilung": 336 px Text in 310 px Platz) über den Rand und schob die ganze Seite 26 px nach rechts. Ein zu
   langes Wort bricht jetzt (mit Trennung, wo lang="de" sie kennt); kurze Wörter bleiben unverändert. */
html[data-v4-app] h1.titel{overflow-wrap:break-word; hyphens:auto;}

/* Version 3 — Seiten der Bereiche Entscheiden, Team und Prüfung nach den Referenzansichten 15–36 (design/referenz,
   hell und dunkel): nur Tokens, keine eigenen Farben oder Radien.
   Seitenkopf: Titel halbfett statt dünn (Referenz „Anträge“, „Prüfung“: 32 px, 600), Untertitel 15 px in dim. */
html[data-v4-app] h1.titel{font-size:clamp(26px, 1.2vw + 15px, 32px); font-weight:640; letter-spacing:-.03em; line-height:1.12;
  margin:0 0 6px;}
html[data-v4-app] h1.titel b{font-weight:640;}
html[data-v4-app] .untertitel{font-size:15px; line-height:1.5;}
/* Umschalter (Offen/Genehmigt/…; Woche/Monat): eine Glas-Pille mit Kartenschatten, darin die Einträge ohne Rand; der
   gewählte Eintrag als graue Pille (Referenz) — zusätzlich halbfett und mit Innenrand in steuer (>= 3:1, WCAG 1.4.11),
   damit die Wahl nicht nur an einem Flächenton hängt. */
html[data-v4-app] .seg{gap:2px; padding:4px; background:var(--v4-glas); border-radius:var(--v4-r-pille);
  box-shadow:var(--v4-schatten);}
html[data-v4-app] .seg button{border-color:transparent; background:transparent; color:var(--v4-text);
  border-radius:var(--v4-r-pille);}
html[data-v4-app] .seg button:hover{background:var(--v4-flaeche-still); border-color:transparent;}
html[data-v4-app] .seg button.on{background:var(--v4-flaeche-still); color:var(--v4-text); border-color:transparent;
  box-shadow:inset 0 0 0 1px var(--v4-steuer); font-weight:660;}
/* Zustimmen (Genehmigen, Mitzeichnen): Akzent wie in der Referenz statt Grün; aufAkzent auf accent >= 4,5:1. */
html[data-v4-app] .btn-ok{background:var(--v4-accent); border-color:var(--v4-accent); color:var(--v4-auf-akzent);}
html[data-v4-app] .btn-ok:hover{background:var(--v4-accent-hi); border-color:var(--v4-accent-hi); color:var(--v4-auf-akzent);
  filter:none;}
/* Version 3, Kartenbausteine der Referenzansichten 18, 22, 25, 27, 28, 32 (Team, Tausch, Belastung): eine Karte je Gegenstand
   statt Tabellenzeile. Nur Tokens: Fläche, Kachelradius, Kartenschatten, Akzentflächen a1–a5 (Text darauf >= 4,5:1,
   v4-tokens.test), Hinweisflächen warn/warnLight (>= 4,5:1, kontrast.test). */
:root[data-v4-app] .kartenraster{display:grid; grid-template-columns:repeat(auto-fill, minmax(min(100%, 330px), 1fr)); gap:16px; align-items:start;}
:root[data-v4-app] .personenraster{display:grid; grid-template-columns:repeat(auto-fill, minmax(min(100%, 280px), 1fr)); gap:16px; align-items:start;}
:root[data-v4-app] .kategorieraster{display:grid; grid-template-columns:repeat(auto-fit, minmax(min(100%, 200px), 1fr)); gap:16px; margin-bottom:16px;}
:root[data-v4-app] .kachel-karte{border-radius:var(--v4-r-kachel); border-color:transparent; padding:22px; display:flex; flex-direction:column;
  gap:14px; min-width:0;}
:root[data-v4-app] .kachel-karte-breit{grid-column:1 / -1;}
:root[data-v4-app] .kachel-karte-leer{align-items:center; text-align:center; justify-content:center;}
:root[data-v4-app] .kachel-karte-kopf{display:flex; align-items:center; gap:12px; min-width:0;}
:root[data-v4-app] .kachel-karte-werte{display:flex; gap:22px; flex-wrap:wrap; padding-top:12px; border-top:1px solid var(--v4-line-soft);}
:root[data-v4-app] .kachel-karte-knopf{all:unset; box-sizing:border-box; display:flex; flex-direction:column; gap:14px; cursor:pointer;
  color:var(--v4-text); border-radius:var(--v4-r-mittel);}
:root[data-v4-app] .kachel-karte-knopf:focus-visible{outline:var(--v4-fokus-breite) solid var(--v4-focus); outline-offset:4px;}
:root[data-v4-app] .symbolfeld{display:inline-flex; align-items:center; justify-content:center; width:40px; height:40px; flex-shrink:0;
  border-radius:var(--v4-r-mittel); color:var(--v4-text); background:var(--v4-flaeche-still);}
:root[data-v4-app] .symbolfeld.a1{background:var(--v4-akzent1);} :root[data-v4-app] .symbolfeld.a2{background:var(--v4-akzent2);}
:root[data-v4-app] .symbolfeld.a3{background:var(--v4-akzent3);} :root[data-v4-app] .symbolfeld.a4{background:var(--v4-akzent4);}
:root[data-v4-app] .symbolfeld.a5{background:var(--v4-akzent5);}
:root[data-v4-app] .hinweisfeld{display:flex; gap:10px; align-items:flex-start; padding:12px 14px; border-radius:var(--v4-r-mittel);
  font-size:13px; line-height:1.5;}
:root[data-v4-app] .hinweisfeld.warn{background:var(--v4-warn-light); color:var(--v4-warn);}
:root[data-v4-app] .hinweisfeld.danger{background:var(--v4-danger-light); color:var(--v4-danger);}
:root[data-v4-app] .hinweisfeld svg{flex-shrink:0; margin-top:2px;}
/* WP-40 (1.4.10): Der Rollbereich ist Bezugsrahmen seiner absolut gesetzten Kinder. Sonst entkommt ein nur für
   Vorlesesoftware sichtbarer Spaltenkopf (.nurLeser) dem Beschnitt und verbreitert die Seite (Personal bei 320 px: 676 px). */
:root[data-v4-app] .scrollbereich{position:relative;}
:root[data-v4-app] .plaus-hinweis{flex-basis:100%; font-size:12.5px; color:var(--v4-dim); line-height:1.45; margin-top:4px;}
/* Auswertungskarten der Leitung: Abstand zu den Nachbarkarten ohne Inline-Stil. */
:root[data-v4-app] .auswertung-karte{margin-top:16px; margin-bottom:16px;}
/* Altplan-Vorschau (WP-I19): Formular untereinander, Ergebnistabellen rollen in sich statt die Seite zu verbreitern. */
:root[data-v4-app] .altplan-formular{display:flex; flex-direction:column; align-items:flex-start; gap:var(--v4-abstand-3); margin-top:var(--v4-abstand-3);}
:root[data-v4-app] .altplan-formular > div{align-self:stretch; min-width:0;}
:root[data-v4-app] .altplan-text{width:100%; box-sizing:border-box;}
:root[data-v4-app] .altplan-ergebnis{display:flex; flex-direction:column; gap:var(--v4-abstand-3); min-width:0;}
:root[data-v4-app] .altplan-rollfeld{overflow:auto; max-height:420px; min-width:0;}
:root[data-v4-app] .altplan-tabelle{width:100%; border-collapse:collapse; text-align:left; font-size:13px;}
:root[data-v4-app] .altplan-tabelle caption{text-align:left; font-weight:640; padding-bottom:var(--v4-abstand-2);}
:root[data-v4-app] .altplan-tabelle th, :root[data-v4-app] .altplan-tabelle td{text-align:left; vertical-align:top;
  padding:var(--v4-abstand-2); border-bottom:1px solid var(--v4-line-soft);}
:root[data-v4-app] .zeilenkacheln{display:flex; flex-direction:column; gap:8px; padding:0 22px 22px;}
:root[data-v4-app] .zeilenkachel{display:flex; align-items:center; gap:12px; padding:12px 14px; border-radius:var(--v4-r-mittel);
  background:var(--v4-flaeche-still); min-width:0; flex-wrap:wrap;}
:root[data-v4-app] .kategorie-wert{display:flex; align-items:baseline; gap:4px; font-size:17px; color:var(--v4-dim);}
:root[data-v4-app] .kategorie-wert b{font-size:34px; font-weight:640; letter-spacing:-.03em; color:var(--v4-text);}

/* Version 3, Referenzansichten 15, 16, 19, 20, 21, 26, 34 (Notrufe, Offene Schichten, Wunschdienste, Schwarzes Brett,
   Dienstbuch, Einarbeitung, Planstand). Nur Tokens; Statusflächen danger/warn auf ihrer hellen Fläche (>= 4,5:1, kontrast.test). */
:root[data-v4-app] .kartenraster.breit{grid-template-columns:repeat(auto-fill, minmax(min(100%, 520px), 1fr));}
:root[data-v4-app] .symbolfeld.klein{width:34px; height:34px;}
:root[data-v4-app] .symbolfeld.danger{background:var(--v4-danger-light); color:var(--v4-danger);}
:root[data-v4-app] .symbolfeld.warn{background:var(--v4-warn-light); color:var(--v4-warn);}
:root[data-v4-app] .karte-alarm{border:2px solid var(--v4-danger);}
:root[data-v4-app] .aushangraster > .kachel-karte{min-height:260px;}
:root[data-v4-app] .aushang.wichtig{border:2px solid var(--v4-danger);}
:root[data-v4-app] .aushang-neu{all:unset; box-sizing:border-box; display:flex; flex-direction:column; align-items:center; justify-content:center;
  gap:8px; text-align:center; cursor:pointer; color:var(--v4-text); border:1.5px dashed var(--v4-line-stark); padding:22px;
  border-radius:var(--v4-r-kachel);}
:root[data-v4-app] .aushang-neu:hover{background:var(--v4-flaeche-still);}
:root[data-v4-app] .aushang-neu:focus-visible, :root[data-v4-app] .auswahlkarte:focus-visible{outline:var(--v4-fokus-breite) solid var(--v4-focus); outline-offset:3px;}
:root[data-v4-app] .auswahlkarte{font:inherit; color:var(--v4-text); text-align:left; cursor:pointer; gap:8px; padding:18px; width:100%;
  border:2px solid transparent;}
:root[data-v4-app] .auswahlkarte.an{border-color:var(--v4-accent);}
:root[data-v4-app] .punktreihe > span + span::before{content:"·"; margin-right:8px;}
:root[data-v4-app] .stufenzeile{display:flex; gap:12px; align-items:flex-start; padding:12px 14px; border-radius:var(--v4-r-mittel);
  background:var(--st-hero-fl);}
:root[data-v4-app] .meldungkarte{display:flex; flex-direction:column; gap:12px; padding:20px; border-radius:var(--v4-r-kachel);
  background:var(--v4-flaeche-still); border:2px solid transparent; min-width:0;}
:root[data-v4-app] .meldungkarte.vorschlag{background:var(--v4-flaeche); border-color:var(--v4-accent);}
:root[data-v4-app] .saeulen-fest{margin:0;} /* Säulen aus komponenten/uebersichten.jsx mit fester Höhe je Säule */
:root[data-v4-app] .saeulen-fest .uv-saeule .flaeche{flex:none;}
:root[data-v4-app] .wunschtag{font:inherit; color:var(--v4-text); display:flex; flex-direction:column; gap:6px; align-items:stretch; text-align:left;
  min-height:64px; padding:9px 10px; border:none; border-radius:var(--v4-r-mittel); background:var(--v4-flaeche-still); cursor:pointer; min-width:0;}
:root[data-v4-app] .wunschtag:disabled{cursor:default;}
/* W105 (Referenz 19): Die Kalenderkarte reicht in der breiten Ansicht wie in der Referenz bis an den unteren Rand. */
@media (min-width:1025px){:root[data-v4-app] .wunsch-kalender{min-height:calc(100dvh - 325px); box-sizing:border-box;}}
:root[data-v4-app] .wunschtag-art{font-size:11.5px; font-weight:620; line-height:1.2; overflow-wrap:anywhere;}

/* Kopfknopf (H1, Designreferenz): Primärknopf im Seitenkopf als Tinten-Pille — text auf flaeche (>= 4,5:1 in beiden Themen,
   w4-kopf-und-verwaltung.test.js); im Dunkelthema ist text hell, die Pille also hell. Knöpfe in Karten bleiben Akzent.
   Getroffen wird die Knopfgruppe rechts neben dem Titelblock von H1 (src/ui/bausteine.jsx: div mit h1.titel, daneben die
   Gruppe); nur H1 rendert h1.titel. Über :has statt einer Klasse, damit bausteine.jsx byte-gleich zur Basis der
   Radius-Pins bleibt (v4-3b-querschnitt-2). Ausnahme kopf-akzent: Wo die Referenz den Kopfknopf im Akzent zeigt
   (06 Lagebild, „Krankmeldung erfassen“), bleibt er Akzent. „+“ nur bei Anlegen-Knöpfen (mit-plus); der Ersatztext "" hält es aus dem
   zugänglichen Namen. */
:root[data-v4-app] div:has(> h1.titel) + div .btn-primary:not(.kopf-akzent){background:var(--v4-text); border-color:var(--v4-text); color:var(--v4-flaeche);}
:root[data-v4-app] div:has(> h1.titel) + div .btn-primary:not(.kopf-akzent):hover{background:var(--v4-dim); border-color:var(--v4-dim); color:var(--v4-flaeche);}
/* W103 Kopfdatum (Referenz 04, 21) und Kopfmonat (19): Glas-Pille wie der Umschalter (.seg) mit Kalendersymbol.
   Bedienelement bleibt das native Datumsfeld bzw. die Knöpfe; der Fokusring liegt an der ganzen Pille (focus-within),
   das Feld selbst zeichnet keinen zweiten Ring. Zielgröße --v4-ziel. */
:root[data-v4-app] .kopf-datum{display:inline-flex; align-items:center; gap:8px; min-height:var(--v4-ziel); padding:0 8px 0 16px;
  box-sizing:border-box; background:var(--v4-glas); border-radius:var(--v4-r-pille); box-shadow:var(--v4-schatten);
  color:var(--v4-text); cursor:pointer;}
:root[data-v4-app] .kopf-datum:focus-within{outline:var(--v4-fokus-breite) solid var(--v4-focus); outline-offset:var(--v4-fokus-abstand);}
:root[data-v4-app] .kopf-datum .inp{border:none; background:transparent; box-shadow:none; padding:0; min-height:var(--v4-ziel);
  width:auto; min-width:0; font-weight:640; color:var(--v4-text); cursor:pointer;}
:root[data-v4-app] .kopf-datum .inp:focus{outline:none;}
:root[data-v4-app] .kopf-monat{display:inline-flex; align-items:center;}
:root[data-v4-app] .kopf-monat-text{display:inline-flex; align-items:center; gap:8px; padding:0 6px; font-weight:640;
  font-size:14.5px; color:var(--v4-text); white-space:nowrap;}
:root[data-v4-app] div:has(> h1.titel) + div .btn-primary.mit-plus::before{content:"+" / ""; font-size:1.25em; font-weight:500; line-height:1; margin-right:8px;}

/* 36 Zuschlagsregeln kompakt, 38 Dienstarten (Stift, Platzhalterkarte), 42 Rechtstexte als Karten. Nur Tokens. */
:root[data-v4-app] .zuschlag-zeile{display:flex; align-items:center; gap:10px; padding:10px 14px; border-radius:var(--v4-r-mittel);
  background:var(--v4-flaeche-still); min-width:0; flex-wrap:wrap; margin-bottom:8px;}
:root[data-v4-app] .zuschlag-zeile.aus{color:var(--v4-dim);}
/* Kartenkopf mit Symbolfeld, Titel und Unterzeile (Referenz 36 „Je Person“, „Zuschlagsregeln“). */
:root[data-v4-app] .kartenkopf{display:flex; align-items:center; gap:12px; min-width:0;}
:root[data-v4-app] .kartenkopf small{display:block; margin-top:2px; font-size:12.5px; font-weight:400; letter-spacing:0; color:var(--v4-dim);}
/* 41 Datenschutz: Fristen über die volle Breite, darunter Löschlauf und Auskunft gleich breit (unter 1100 px untereinander). */
:root[data-v4-app] .ds-raster{display:grid; gap:18px; min-width:0;}
:root[data-v4-app] .ds-zwei{display:grid; grid-template-columns:repeat(2, minmax(0, 1fr)); gap:18px; align-items:start;}
:root[data-v4-app] .ds-notiz{margin:-8px 2px 0; font-size:12.5px; line-height:1.5; color:var(--v4-dim); max-width:90ch;}
/* 41 (W9-Befund): Personenauswahl als graues Feld wie die Referenz; nur die Grundfarbe, der Pfeil bleibt. */
:root[data-v4-app] .ds-zwei .sel{background-color:var(--v4-flaeche-still);}
@media (max-width: 1100px){ :root[data-v4-app] .ds-zwei{grid-template-columns:minmax(0, 1fr);} }
:root[data-v4-app] .zuschlag-pille{display:inline-flex; align-items:center; padding:3px 11px; border-radius:var(--v4-r-pille);
  background:var(--v4-flaeche); border:1px solid var(--v4-line); font-size:13px; font-weight:620; color:var(--v4-text);
  font-variant-numeric:tabular-nums;}
:root[data-v4-app] .stiftknopf{display:inline-flex; align-items:center; justify-content:center; width:40px; height:40px; flex-shrink:0;
  border:none; border-radius:var(--v4-r-pille); background:var(--v4-flaeche-still); color:var(--v4-text); cursor:pointer;}
:root[data-v4-app] .stiftknopf:hover{background:var(--v4-line-soft);}
:root[data-v4-app] .stiftknopf:focus-visible, :root[data-v4-app] .dienstart-neu:focus-visible,
:root[data-v4-app] .rechtskarte:focus-visible{outline:var(--v4-fokus-breite) solid var(--v4-focus); outline-offset:3px;}
:root[data-v4-app] .dienstart-neu{font:inherit; display:flex; flex-direction:column; align-items:center; justify-content:center; gap:8px;
  text-align:center; cursor:pointer; color:var(--v4-text); background:transparent; border:1.5px dashed var(--v4-line-stark);
  padding:22px; min-height:200px; border-radius:var(--v4-r-kachel);}
:root[data-v4-app] .dienstart-neu:hover{background:var(--v4-flaeche-still);}
/* 38 Abgleich (W4): Löschen in der Dienstartkarte als leiser Textknopf (Gefahrfarbe auf Kartenfläche, >= 4,5:1). */
:root[data-v4-app] .btn.loeschen-leise{background:transparent; border-color:transparent;}
:root[data-v4-app] .btn.loeschen-leise:hover{background:var(--v4-danger-light); border-color:var(--v4-danger-light);}
/* 35 Leistungsnachweis (W4): Vorschau als Blatt auf eingelassener Fläche, Titelzeile halbfett. */
:root[data-v4-app] .nachweis-blatt{margin:18px var(--pad-x) 22px; padding:26px 30px; border-radius:var(--v4-r-kachel);
  background:var(--v4-flaeche-still); min-width:0;}
:root[data-v4-app] .nachweis-blatt h2{margin:0 0 8px; font-size:16px; font-weight:640; letter-spacing:-.01em;}
@media (max-width: 600px){ :root[data-v4-app] .nachweis-blatt{margin:14px; padding:18px;} }
/* WCAG 1.4.12: Auf dem Telefon sind die Balkenspalten schmaler als das Monatskürzel mit vergrößertem Zeichenabstand.
   Die Beschriftungen stehen dort versetzt in zwei Zeilen und ragen in die Nachbarspalte, statt abgeschnitten zu werden. */
@media (max-width: 420px){
  :root[data-v4-app] .balken-achse{padding-bottom:1.6em;}
  :root[data-v4-app] .balken-achse > span{display:flex; justify-content:center; min-width:0; overflow:visible !important;}
  :root[data-v4-app] .balken-achse > span:nth-child(even){position:relative; top:1.6em;}
}
/* 40 Datenmitnahme (W4): ab 1181 px (Umbruch des W8-Rasters .uv-daten) steht „Sicherung außer Haus“ unter der dunklen
   Karte, das Kachelraster rechts über beide Zeilen. Der Bausatz bleibt unverändert: .uv-daten gibt seine Kinder per
   display:contents an .dm-raster ab. „Alles herunterladen“ im Akzent wie die Referenz (Paar accent/auf-akzent wie
   .btn-primary, >= 4,5:1). */
:root[data-v4-app] .dm-sicherung{margin-bottom:16px; min-width:0;}
:root[data-v4-app] .dm-raster .uv-k.dunkel .uv-knopf.voll{background:var(--v4-accent); color:var(--v4-auf-akzent);}
@media (min-width: 1181px){
  :root[data-v4-app] .dm-raster{display:grid; grid-template-columns:minmax(0, 1fr) minmax(0, 2fr); gap:16px; align-items:start; margin-bottom:16px;}
  :root[data-v4-app] .dm-raster > .uv-daten{display:contents;}
  :root[data-v4-app] .dm-raster .uv-alles{grid-column:1; grid-row:1;}
  :root[data-v4-app] .dm-raster > .uv-daten > .uv-innen{grid-column:2; grid-row:1;}
  :root[data-v4-app] .dm-raster > .dm-sicherung{grid-column:1 / -1; grid-row:2; margin:0;}
}
/* 37 Tarifwerk (W4, mit W3 abgestimmt): Vorlagen als getönte Zeilen ohne Schatten; die aktive mit Akzentrand. Die
   gewählte Vorlage (Vorschau offen) setzt ihren Rand weiter inline (borderColor). */
:root[data-v4-app] .tarif-zeile{background:var(--v4-flaeche-still); border:2px solid transparent;}
:root[data-v4-app] .tarif-zeile.an{border-color:var(--v4-accent);}
:root[data-v4-app] .tarif-zeile .btn-plain{background:var(--v4-flaeche); border-color:var(--v4-flaeche);}
:root[data-v4-app] .dienstart-neu .symbolfeld{width:56px; height:56px; background:var(--v4-accent-light); color:var(--v4-accent-deep);}
:root[data-v4-app] .rechtsraster-karten{display:grid; grid-template-columns:minmax(280px, 400px) 1fr; gap:16px; align-items:start;}
:root[data-v4-app] .rechtsinhalt{min-width:0; padding:28px 32px 34px;}
:root[data-v4-app] .rechtskarten{display:flex; flex-direction:column; gap:10px; position:sticky; top:128px;}
:root[data-v4-app] .rechtskarte{font:inherit; display:flex; flex-direction:column; gap:6px; text-align:left; cursor:pointer; width:100%;
  padding:16px 16px 18px; color:var(--v4-text); background:var(--v4-flaeche); border:2px solid transparent;
  border-radius:var(--v4-r-kachel); box-shadow:var(--v4-schatten);}
:root[data-v4-app] .rechtskarte.an{border-color:var(--v4-accent);}
:root[data-v4-app] .rechtskarte-kopf{display:flex; align-items:center; justify-content:space-between; margin-bottom:2px;}
:root[data-v4-app] .rechtskarte-pfeil{display:inline-flex; align-items:center; justify-content:center; width:32px; height:32px;
  border-radius:var(--v4-r-pille); background:var(--v4-flaeche-still);}
:root[data-v4-app] .rechtskarte b{font-size:14.5px; font-weight:640;}
:root[data-v4-app] .rechtskarte small{font-size:12.5px; color:var(--v4-dim);}
:root[data-v4-app] .btn.frist-knopf{background:var(--v4-flaeche-still); border-color:var(--v4-flaeche-still); color:var(--v4-text); font-weight:600;}
:root[data-v4-app] .btn.frist-knopf:hover{background:var(--v4-line-soft); border-color:var(--v4-line-soft);}
:root[data-v4-app] .rechtskarte .symbolfeld{background:var(--v4-akzent4); font-weight:700;}
/* 42 Abgleich (W4): Pfeil schräg nach oben wie die Referenz (dasselbe Symbol, gedreht; nur Darstellung, aria-hidden). */
:root[data-v4-app] .rechtskarte-pfeil svg{transform:rotate(-45deg);}
@media (max-width: 900px){ :root[data-v4-app] .rechtskarten .rechtskarte{flex:0 0 220px;} }

/* Einfache Knöpfe in Karten: graue Pille ohne Rand (Referenz .knopf.grau, „Ablehnen“). */
html[data-v4-app] .karte .btn-plain{background:var(--v4-flaeche-still); border-color:var(--v4-flaeche-still);}
html[data-v4-app] .karte .btn-plain:hover{background:var(--v4-line-soft); border-color:var(--v4-line);}

/* W36 Bildabgleich (Referenz 15–42, gemessen 1440×1024 hell): Untertitel des Seitenkopfs einzeilig wie die Referenz, wo
   der Text es zulässt (vorher 680 px, die Referenz setzt ihn bis gut 720 px). Kennzahlen halbfett wie in allen
   Referenzansichten (36 „362,5 h“, 41 „24 Monate“). Platzhalterkarten „Neue Dienstart“ (38) und „Neuer Aushang“ (20) ohne
   gestrichelten Rand wie die Referenz; der Rand bleibt durchsichtig (gleiche Maße), Fokus und Hover unverändert.
   Aushänge (20) in Karten wie die Referenz: drei Spalten bei 1440 px, gleich hoch. Fristzahlen (41) groß. Nur Tokens. */
html[data-v4-app] .untertitel{max-width:820px;}
:root[data-v4-app] .kachel-wert .zahl{font-weight:640;}
:root[data-v4-app] .dienstart-neu, :root[data-v4-app] .aushang-neu{border-color:transparent;}
:root[data-v4-app] .kartenraster.aushangraster{grid-template-columns:repeat(auto-fill, minmax(min(100%, 400px), 1fr)); align-items:stretch;}
:root[data-v4-app] .aushangraster > .kachel-karte{min-height:360px;}
:root[data-v4-app] .uv-frist .uv-zahl{font-size:40px;}

/* W70 Designabnahme 41/42 (Referenz 41 Datenschutz, 42 Rechtliches; nur vorhandene Tokens, keine neue Komponente).
   41: Kartenköpfe von Löschlauf und Auskunft ohne Trennlinie wie die Referenz. 42: Text der Rechtstexte über die volle
   Kartenbreite (in der Anwendung; das Rechtsfenster der Anmeldung behält 760 px, rechtstexte.jsx bleibt byte-gleich, Pin
   v4-3b-einstieg unverändert), Entwurfshinweis als ruhige Fläche ohne Seitenstrich, Dokumenttitel größer, §-Zeichen in
   der Farbe seiner Fläche (Paar nacht/akzent4 wie die Referenz). Inline-Stile des gepinnten Bausteins nur hier überstimmt. */
:root[data-v4-app] .ds-zwei > .karte > div:first-child{border-bottom-color:transparent !important; padding-bottom:4px !important;}
:root[data-v4-app] .rechtsinhalt > div{max-width:none !important;}
/* Zwischenabnahme B-2: lange Wörter in Überschriften („Verarbeitungstätigkeiten“ bei 28 px) sprengten bei 360 px die Seitenbreite; umbrechen statt überlaufen (Reflow 1.4.10). */
:root[data-v4-app] .rechtsinhalt h2, :root[data-v4-app] .rechtsinhalt h3, :root[data-v4-app] .rechtsinhalt h4{overflow-wrap:break-word; hyphens:auto;}
:root[data-v4-app] .rechtsinhalt [role="note"]{border:0 !important; border-radius:var(--v4-r-mittel) !important; margin-bottom:22px !important;}
:root[data-v4-app] .rechtsinhalt h2:first-of-type{font-size:28px !important; letter-spacing:-.02em;}
:root[data-v4-app] .rechtskarte .symbolfeld{color:var(--v4-nacht);}

/* W37 Abrechnungsdaten (Referenz 36, table.dicht): Spaltenkopf ohne Versalien auf der Kartenfläche (34 px) und Zeilen um
   41 px statt der Rasterzeile (--zeile 48 px). Nur diese Tabelle — raster-stapel trägt allein „Je Person“
   (abrechnungsdaten.jsx); die gemeinsame Rasterregel (App.jsx table.raster) bleibt für alle anderen. Ab 481 px, darunter
   gilt die Stapelung (WP-35) unverändert. Nur Tokens. */
@media (min-width: 481px){
  :root[data-v4-app] table.raster-stapel th{text-transform:none; letter-spacing:normal;
    padding:var(--v4-abstand-2) var(--v4-abstand-3); background:var(--v4-flaeche);}
  :root[data-v4-app] table.raster-stapel td{height:auto; padding:var(--v4-abstand-2) var(--v4-abstand-3);}
}

/* W27-06 (Live-E2E Befund #1): Bei 1440×900 ließ die 480-px-Seitenkarte „Zuschlagsregeln“ für „Je Person“ (minWidth 760 px)
   nur 602 px übrig (158 px Clipping). Unter 1640 px stapelt das Leitraster in Abrechnungsdaten auf volle Breite; der
   Scrollhinweis bleibt dort bei tatsächlichem Überlauf auch über 1024 px sichtbar. Bestehende Tabellen-/Scroll-Struktur unverändert. */
@media (max-width: 1640px){
  :root[data-v4-app] main[data-ansicht="abrechnung"] .leitraster{grid-template-columns:minmax(0, 1fr);}
}
:root[data-v4-app] main[data-ansicht="abrechnung"] .scrollhinweis{display:block;}

/* Einladen (einladungen.jsx): Zustimmung einer weiteren Leitung, nur auf Anforderung des Servers. Nur Tokens. */
:root[data-v4-app] .zweite-leitung{display:flex; flex-wrap:wrap; gap:var(--v4-abstand-3); min-width:0;
  margin:var(--v4-abstand-3) 0 0; padding:var(--v4-abstand-3) var(--v4-abstand-4);
  border:1px solid var(--v4-line); border-radius:var(--v4-r-mittel);}
:root[data-v4-app] .zweite-leitung legend{font-size:var(--v4-schrift-klein); color:var(--v4-text);}
:root[data-v4-app] .zweite-leitung p{flex-basis:100%; margin:0; font-size:var(--v4-schrift-klein); color:var(--v4-dim);}
:root[data-v4-app] .zweite-leitung label{display:flex; flex-direction:column; flex:1 1 220px; min-width:0;
  gap:var(--v4-abstand-2); font-size:var(--v4-schrift-klein); color:var(--v4-dim);}

/* Modi (Crystal, Stufe c): Die Werte kommen als Variablen aus V4_MODI (stil.js v4ModiStil); hier nur Struktur. */
/* Erhöhter Kontrast (.sw-root.feldmodus): kräftigere Ränder und Trennlinien, stärkerer Fokusring, Glas ohne Kante aus Verlauf. */
html[data-v4-app] .sw-root.feldmodus .karte, html[data-v4-app] .sw-root.feldmodus .karte-still{
  border-color:var(--v4-line-stark);}
html[data-v4-app] .sw-root.feldmodus table.raster td{border-bottom-color:var(--v4-line-stark);}
html[data-v4-app] .sw-root.feldmodus .c15-glas::before{display:none;}
/* Dichte (.sw-root.dicht): Abstände und --v4-ziel (Knöpfe: min-height:var(--v4-ziel), mindestens 24 px) kommen aus V4_MODI.dicht. */

/* Crystal, Kleinflächen in Glaskarten: Pillen und Zeilen innerhalb der Startkacheln und Glasflächen scheinen wie die Karte
   durch (Variable --c15-klein-flaeche aus V4_CRYSTAL, color-mix). Nur mit Weichzeichner und color-mix und nur auf dem
   Bildschirm; bei Erhöhtem Kontrast, reduzierter Transparenz und forced-colors setzt V4_MODI dieselbe Variable auf die deckende
   Stillfläche (keine Medienabfrage nötig, die nicht jeder Browser kennt). */
@media screen{
  @supports (((backdrop-filter:blur(1px)) or (-webkit-backdrop-filter:blur(1px))) and (color:color-mix(in srgb, red 50%, transparent))){
    html[data-v4-app] .sw-root:not(.feldmodus) :is(.st-k, .st-aktion, .mk-k, .c15-glas){
      --v4-flaeche-still:var(--c15-klein-flaeche); --st-still:var(--c15-klein-flaeche);}
  }
}

/* Bewegung und Transparenz: reduziert, ohne Glas */
@media (prefers-reduced-motion: reduce){
  html[data-v4-app] .btn, html[data-v4-app] .slink{transition:none;}
}
/* Persönliche Einstellung „Bewegung reduzieren“ (src/app/persoenliche-wirkung.js, Wurzelklasse an <html>): dieselben
   Regeln wie die beiden prefers-reduced-motion-Blöcke (App.jsx und oben); die Systemeinstellung wirkt unabhängig davon. */
html.weniger-bewegung *{animation-duration:.01ms !important; animation-iteration-count:1 !important;
  transition-property:none !important; transition-duration:.01ms !important;}
html.weniger-bewegung .toast-uhr i{animation:none; opacity:.5;}
html.weniger-bewegung .toast{animation:none;}
html.weniger-bewegung .sheet-back{animation:none;}
html.weniger-bewegung *{scroll-behavior:auto !important;}
html.weniger-bewegung[data-v4-app] .btn, html.weniger-bewegung[data-v4-app] .slink{transition:none;}
@media (prefers-reduced-transparency: reduce){
  html[data-v4-app] .seitenleiste, html[data-v4-app] .slink.on, html[data-v4-app] .slink:hover{backdrop-filter:none;}
}

/* Druckzustand (Apple-Design-Prüfung, docs/acc45/W9-AGENT-BROWSER.md Abschnitt 4): Telefonkarten und Reiter geben beim
   Antippen sichtbar nach. Nur transform/opacity, ohne Übergang (V4-2d: kein neuer Übergang an den .m-Regeln). Bei
   reduzierter Bewegung (System oder Einstellung) nur die Deckkraft. */
html[data-v4-app] div.m-schale :is([role="button"], button.uv-k, button.th-k, button.th-tag):active,
html[data-v4-app] nav.m-tabs button:active{transform:scale(.97); opacity:.85;}
@media (prefers-reduced-motion: reduce){
  html[data-v4-app] div.m-schale :is([role="button"], button.uv-k, button.th-k, button.th-tag):active,
  html[data-v4-app] nav.m-tabs button:active{transform:none;}
}
html.weniger-bewegung[data-v4-app] div.m-schale :is([role="button"], button.uv-k, button.th-k, button.th-tag):active,
html.weniger-bewegung[data-v4-app] nav.m-tabs button:active{transform:none;}

/* W53: Schmale Bildschirme und WCAG 1.4.12 Textabstände — Aktionszeilen in Dienstart-Karten und Rechnungszeilen der
   Betreiber-Detailansicht dürfen bei <= 480 px umbrechen, ohne die bestehenden Ansichten per Inline-Stil zu ändern. */
@media (max-width: 480px){
  :root[data-v4-app] main.bereich .karte-hover > div[style*="display: flex"][style*="gap: 9px"],
  :root[data-v4-app] main.bereich .karte > div > .row[style*="display: flex"][style*="gap: 12px"]{
    flex-wrap:wrap;
  }
  :root[data-v4-app] main.bereich .karte > div > .row[style*="display: flex"][style*="gap: 12px"] > div{
    min-width:0;
  }
}
/* W59: Qualifikationen (WCAG 1.4.12 Textabstände) — Einheiten-Kacheln in .qa-karte erhalten Mindestbreite 144 px,
   damit „Schichtgruppe 2/3/4“ bei 0,12 em Buchstaben- und 0,16 em Wortabstand nicht über Nachbarkacheln läuft.
   Bei sehr langen Namen darf der Titel umbrechen (kein Range-Überlappen trotz text-overflow: ellipsis). */
:root[data-v4-app] .qa-karte > div:nth-child(2){
  grid-template-columns:repeat(auto-fit, minmax(min(100%, 144px), 1fr)) !important;
}
:root[data-v4-app] .qa-karte .karte-still > div:first-child{
  white-space:normal !important;
  overflow-wrap:anywhere;
}
`;

