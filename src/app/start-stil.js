/* ==========================================================================
   STARTSEITEN — Bento-Aufbau nach der Designreferenz (design/referenz/, Ansicht 00 „Start“ und 43 „Telefon Heute“)

   Desktop (src/komponenten/startkacheln.jsx, eingehängt in src/ansichten/prioritaeten.jsx):
     Gruß · Schnellwege (Kacheln mit Symbolchip und Pfeil) · Raster aus 12 Spalten mit der dunklen Heldenkachel
     „Heute im Dienst“, „Heute zu erledigen“, „Diese Woche“ und „Prüfung“.
   Telefon (src/komponenten/telefon-heute.jsx, eingehängt in MHeute): Kopf mit Gruß und Kürzel, Heldenkachel des
     Dienstes, Wochenleiste, zwei Kacheln (Stunden, Tausch).

   Nur Variablen: die Tokens von W4 (--v4-…, Rückfall --c-…), die Rahmenwerte (--rahmen-…, rahmen-stil.js), die
   Seitenleistenwerte (--sl-…, Referenz --hero-ink/--hero-muted/--hero-fl) und die Radiusstufen. Keine Literale.
   Die Heldenfläche ist die Referenzfarbe --hero (tokens.js: hero → sidebar).
   ========================================================================== */

export const startStil = () => `
:root{ --st-kachel:var(--rahmen-kachel); --st-r:var(--rahmen-r-kachel);
  --st-hero:var(--v4-sidebar, var(--c-sidebar)); --st-hero-ink:var(--sl-schrift); --st-hero-leise:var(--sl-schrift-leise);
  --st-hero-fl:var(--sl-hover); --st-hero-an:var(--sl-an);
  --st-akzent:var(--v4-accent, var(--c-accent)); --st-akzent-h:var(--v4-accent-light, var(--c-accent-light));
  --st-still:var(--v4-flaeche-still, var(--c-flaeche-still)); --st-text:var(--v4-text, var(--c-text));
  --st-dim:var(--v4-dim, var(--c-dim)); }

/* ------------------------------- Desktop -------------------------------- */
.st-gruss{display:flex; align-items:flex-end; gap:16px; flex-wrap:wrap; margin:0 0 12px;}
.st-gruss h1{margin:0; font-size:34px; font-weight:600; letter-spacing:-.025em; line-height:1.1; color:var(--st-text);}
.st-gruss p{margin:6px 0 0; color:var(--st-dim); font-size:15px;}
/* W-C02: Kompakte Leitzeile direkt unter Begrüßung + Datum mit Bereichsauswahl und direktem Dienstplanzugang. */
.st-leitbar{display:flex; align-items:center; justify-content:space-between; gap:12px; flex-wrap:wrap; margin:0 0 16px;}
.st-leitbar:empty{display:none; margin:0;}
.st-planlink{display:inline-flex; align-items:center; gap:8px; min-height:40px; padding:0 16px; border:var(--c15-kantenbreite, 1px) solid var(--c15-licht, var(--st-akzent));
  border-radius:var(--v4-r-pille); background:var(--c15-akzent-flaeche, var(--st-akzent)); color:var(--c15-knopf, var(--v4-auf-akzent));
  font:inherit; font-size:13.5px; font-weight:600; cursor:pointer; box-shadow:var(--c15-kante), var(--c15-tiefe); margin-left:auto; white-space:nowrap;}
.st-planlink:hover{filter:brightness(1.06);}
.st-planlink:focus-visible{outline:var(--v4-fokus-breite, 3px) solid var(--v4-focus); outline-offset:var(--v4-fokus-abstand, 2px); box-shadow:0 0 0 var(--v4-fokus-abstand, 2px) var(--v4-focus-innen);}
@media (max-width: 640px){ .st-leitbar{align-items:stretch;} .st-planlink{margin-left:0; justify-content:center;} }
/* W36 (Referenz 00): Bereichsumschalter oben rechts im Seitenkopf als eine Pille wie der Umschalter .seg — gewählter
   Bereich graue Pille, halbfett, mit Innenrand in steuer (die Wahl hängt nicht nur am Flächenton). */
.st-gruss{justify-content:space-between;}
.st-bereich{display:flex; flex-wrap:wrap; gap:2px; padding:4px; background:var(--st-kachel); box-shadow:var(--schatten);
  border-radius:var(--v4-r-pille); max-width:100%;}
.st-bereich-knopf{border:0; background:transparent; color:var(--st-text); border-radius:var(--v4-r-pille);
  padding:7px 14px; font:inherit; font-size:13.5px; cursor:pointer;}
.st-bereich-knopf:hover{background:var(--st-still);}
/* Telefon: Die Leiste bricht in Zeilen um; eine Pille über mehrere Zeilen würde zum Oval, das die Namen anschneidet. */
@media (max-width: 640px){ .st-bereich, .st-bereich-knopf{border-radius:var(--v4-r-gross);} .st-gruss, .th-kopf{padding-inline:6px;} }
.st-bereich-knopf[aria-pressed="true"]{background:var(--st-still); color:var(--st-text); font-weight:660;
  box-shadow:inset 0 0 0 1px var(--v4-steuer);}
.st-aktionen{display:grid; grid-template-columns:repeat(auto-fit, minmax(220px, 1fr)); gap:16px; margin:0 0 16px;}
.st-aktion{display:flex; align-items:center; gap:14px; min-height:68px; padding:14px 16px 14px 18px; border:0;
  background:var(--st-kachel); border-radius:var(--st-r); box-shadow:var(--schatten); color:var(--st-text);
  font-family:inherit; text-align:left; cursor:pointer;}
.st-aktion b{display:block; font-size:15px; font-weight:600;}
.st-aktion small{display:block; color:var(--st-dim); font-size:13px; margin-top:1px;}
.st-chip{width:40px; height:40px; border-radius:var(--v4-r-mittel); display:grid; place-items:center; flex:none;
  background:var(--st-akzent-h); color:var(--st-akzent);}
.st-chip.rot{background:var(--v4-danger-light, var(--c-danger-light)); color:var(--v4-danger, var(--c-danger));}
.st-chip.orange{background:var(--v4-warn-light, var(--c-warn-light)); color:var(--v4-warn, var(--c-warn));}
.st-chip.blau{background:var(--v4-info-light, var(--st-still)); color:var(--v4-info, var(--c-violet));}
.st-pfeil{margin-left:auto; width:38px; height:38px; border-radius:var(--v4-r-pille); display:grid; place-items:center;
  background:var(--st-still); color:var(--st-text); flex:none;}
.st-k .st-pfeil{border:0; cursor:pointer; font-family:inherit;}

.st-bento{display:grid; grid-template-columns:repeat(12, minmax(0, 1fr)); gap:16px; margin:0 0 var(--block);}
.st-k{background:var(--st-kachel); border-radius:var(--st-r); padding:22px; display:flex; flex-direction:column; gap:16px;
  box-shadow:var(--schatten); min-width:0; color:var(--st-text);}
.st-kk{display:flex; align-items:center; gap:12px;}
.st-kk h2{margin:0; font-size:16px; font-weight:600; letter-spacing:-.01em;}
.st-kk small{display:block; color:var(--st-dim); font-size:13px; margin-top:1px;}
.st-held{grid-column:span 5; grid-row:span 2;
  /* Crystal 1.5: die Heldenkachel „Heute im Dienst“ ist Glas wie die übrigen Kacheln: Tinte und Einsätze aus den Flächenvariablen
     statt aus der dunklen Seitenleiste (die Telefon-Heldenkachel .th-held behält ihre Werte). */
  --st-hero:var(--st-kachel); --st-hero-ink:var(--v4-text, var(--c-text)); --st-hero-leise:var(--v4-dim, var(--c-dim));
  --st-hero-fl:var(--v4-flaeche-still, var(--c-flaeche-still)); --st-hero-an:var(--v4-line, var(--c-line));
  background:var(--st-hero); color:var(--st-hero-ink);}
.st-held .st-kk small, .st-held .leise{color:var(--st-hero-leise);}
.st-held .st-chip, .st-held .st-pfeil{background:var(--st-hero-fl); color:var(--st-hero-ink);}
.st-erledigen{grid-column:span 7;} .st-woche{grid-column:span 7;} .st-pruefung{grid-column:1 / -1;} .st-lage{grid-column:span 4;}
.st-bento.ohne-held .st-erledigen{grid-column:1 / -1;} .st-bento.ohne-held .st-woche{grid-column:span 6;}
@media (max-width: 1180px){ .st-bento > .st-k, .st-bento > .st-held-wrap{grid-column:1 / -1; grid-row:auto;} }
.st-held-wrap{grid-column:span 5; grid-row:span 2; display:flex; flex-direction:column; min-width:0;
  --st-hero-ink:var(--v4-text, var(--c-text)); --st-hero-leise:var(--v4-dim, var(--c-dim)); --st-hero-an:var(--v4-line, var(--c-line)); color:var(--v4-text, var(--c-text));}
.st-held-wrap > .st-held{flex:1 1 auto; grid-column:auto; grid-row:auto;}
.st-gross{font-size:56px; font-weight:600; letter-spacing:-.045em; line-height:1; font-variant-numeric:tabular-nums;}
.st-mittel{font-size:30px; font-weight:600; letter-spacing:-.03em; line-height:1; font-variant-numeric:tabular-nums;}
.st-leise{color:var(--st-dim);}
.st-unten{margin-top:auto;}

/* Crystal 1.5: Besetzung statt Ring — Zahl, Balken, Statusbaustein. Rot/Gelb/Grün sind Signalfarben (Unterbesetzung,
   Prüfbedarf, erfüllt); der Zustand steht zusätzlich als Wort und Zeichen im Baustein, der Balken trägt den Anteil als Länge. */
.st-held-wrap .c15-stufe-inhalt .st-bes{flex:none; min-width:0; width:100%; grid-template-columns:minmax(0, 1fr); grid-template-areas:"zahl" "balken" "pille"; align-items:center; gap:10px 16px;}
.st-held-wrap .st-bes-zahl{grid-area:zahl;} .st-held-wrap .st-bes-balken{grid-area:balken;} .st-held-wrap .st-bes-pille{grid-area:pille; justify-self:start; max-width:100%;}
.st-bes{display:grid; gap:10px; min-width:min(100%, 190px); flex:0 1 240px;}
.st-bes-zahl{display:flex; align-items:baseline; gap:10px;}
.st-bes-zahl b{font-size:52px; font-weight:600; letter-spacing:-.04em; line-height:1; font-variant-numeric:tabular-nums;}
.st-bes-zahl span{color:var(--st-hero-leise); font-size:14px;}
.st-bes-balken{height:10px; border-radius:var(--v4-r-pille); background:var(--st-hero-an); overflow:hidden;}
.st-bes-balken i{display:block; height:100%; border-radius:var(--v4-r-pille); background:var(--v4-ok, var(--c-ok));}
.st-bes[data-ton="warn"] .st-bes-balken i{background:var(--v4-warn, var(--c-warn));}
.st-bes[data-ton="danger"] .st-bes-balken i{background:var(--v4-danger, var(--c-danger));}
.st-bes-pille{justify-self:start; white-space:normal;}
.st-bes-pille::before{display:none;}
.st-bes-pille .zeichen{font-size:11px; line-height:1;}
.st-bes-detail{font-weight:500;}
.st-status small{display:block; font-size:12px; font-weight:600; letter-spacing:.1em; text-transform:uppercase;
  color:var(--st-hero-leise);}
.st-status b{display:block; font-size:22px; font-weight:600; letter-spacing:-.02em; line-height:1.2; margin-top:6px;}
.st-status-luecken{display:flex; flex-wrap:wrap; gap:6px; margin-top:10px;}
.st-zeilen{display:grid; gap:0;}
.st-zeile{display:flex; flex-wrap:wrap; align-items:center; gap:10px 12px; padding:10px 2px; border-bottom:1px solid var(--v4-line-soft);
  background:transparent; min-width:0;}
.st-zeile:last-of-type{border-bottom:0;}
.st-zeile .name{font-weight:600; min-width:0; overflow-wrap:anywhere;} .st-zeile .zeit{color:var(--st-hero-leise); font-variant-numeric:tabular-nums;}
.st-mehr-zeile{display:inline-flex; align-items:center; justify-content:center; gap:6px; margin-top:8px; padding:7px 12px; border:1px solid var(--v4-line-soft);
  border-radius:var(--v4-r-pille); background:transparent; color:var(--st-text); font:inherit; font-size:12.5px; font-weight:600; cursor:pointer; justify-self:start;}
.st-mehr-zeile:hover{background:var(--st-still); border-color:var(--v4-steuer);}
.st-punkt{width:8px; height:8px; border-radius:50%; flex:none;}
.st-leute{margin-left:auto; display:flex; padding-left:6px;}
.st-ava{width:30px; height:30px; border-radius:50%; display:grid; place-items:center; font-size:11px; font-weight:600;
  margin-left:-6px; background:var(--st-hero-an); color:var(--st-hero-ink); box-shadow:0 0 0 2px var(--st-hero);}
.st-ava-mehr{min-width:30px; width:auto; padding:0 5px; border-radius:var(--v4-r-pille); font-size:10.5px; font-weight:700; font-variant-numeric:tabular-nums; background:var(--st-still); color:var(--st-text);}
.st-anz{padding:3px 9px; border-radius:var(--v4-r-pille); background:var(--st-hero-an); font-size:12px; font-weight:600;
  font-variant-numeric:tabular-nums; flex:none;}
.st-anz.leise{color:var(--v4-text, var(--c-text));}
.st-anz.fehlt{background:var(--v4-danger-light, var(--c-danger-light)); color:var(--v4-danger, var(--c-danger));}
.st-anz-zeichen{font-size:10px; line-height:1;}
.st-werte{display:grid; grid-template-columns:repeat(3, minmax(0, 1fr)); gap:8px 14px; border-top:1px solid var(--v4-line-soft); padding-top:12px;}
.st-wert{padding:2px 0; background:transparent;}
.st-wert small{display:block; color:var(--st-hero-leise); font-size:13px;}
.st-wert b{display:block; font-size:20px; font-weight:600; margin-top:4px; font-variant-numeric:tabular-nums;}
/* Telefon, lange Namen. Lagebild gestapelt auf volle Breite: mit flex-start wüchsen die Namen auf ihre Textlänge und schöben
   die Seite breiter. Umbrechende Reiterleisten (.seg-umbruch): lange Einheitsnamen brechen im Knopf um. */
@media (max-width: 560px){ div.dienstliste .zeile{align-items:stretch;} }
.seg-umbruch{min-width:0; max-width:100%; overflow-x:auto;}
html[data-v4-app] .seg-umbruch .seg{max-width:100%; flex-wrap:wrap; border-radius:var(--v4-r-gross); gap:4px; padding:6px;}
html[data-v4-app] .seg-umbruch .seg button{white-space:normal; overflow-wrap:anywhere; flex-shrink:1; max-width:100%; border-radius:var(--v4-r-mittel);}
/* Telefon: drei Kacheln sind schmaler als „Eingestempelt“ – zwei nebeneinander, die letzte über die volle Breite. */
@media (max-width: 420px){ .st-werte{grid-template-columns:repeat(2, minmax(0, 1fr));} .st-wert:last-child{grid-column:1 / -1;} }
.st-knoepfe{display:flex; gap:10px; flex-wrap:wrap;}
.st-held .st-glas{background:var(--st-hero-fl); border-color:transparent; color:var(--st-hero-ink);}
.st-held .st-glas:hover{background:var(--st-hero-an); border-color:transparent; color:var(--st-hero-ink);}

.st-liste{display:grid; gap:10px;}
.st-eintrag{display:flex; align-items:center; gap:12px; width:100%; padding:11px 12px; border:0; border-bottom:1px solid var(--v4-line-soft); border-radius:var(--v4-r-mittel);
  background:transparent; color:var(--st-text); font-family:inherit; font-size:14px; text-align:left; cursor:pointer;}
.st-eintrag:last-child{border-bottom:0;}
.st-eintrag:hover{background:var(--st-still);}
.st-eintrag-koerper{min-width:0; flex:1 1 auto;}
.st-eintrag b{display:block; font-weight:600;} .st-eintrag small{display:block; color:var(--st-dim); font-size:12.5px; margin-top:2px;}
.st-eintrag-detail{display:block; color:var(--st-dim); font-size:12px; margin-top:3px; line-height:1.35; overflow-wrap:anywhere;}
.st-antraege-zeile{display:flex; align-items:center; justify-content:space-between; gap:12px; width:100%; padding:10px 4px 2px;
  border:0; border-top:1px solid var(--v4-line-soft); background:transparent; color:var(--st-text); font:inherit; font-size:13.5px; text-align:left; cursor:pointer;}
.st-antraege-zeile:hover b{text-decoration:underline; text-underline-offset:3px;}
.st-antraege-zeile b{display:block; font-weight:600;}
.st-antraege-zeile small{display:block; color:var(--st-dim); font-size:12.5px; margin-top:2px;}
.st-antraege-ruhig{font-size:12.5px; color:var(--st-dim); border-top:1px solid var(--v4-line-soft); padding-top:8px;}
.st-eintrag .st-pill, .st-antraege-zeile .st-pill{margin-left:auto; flex:none;}
.st-k .c15f-standort-zeile{background:transparent; border:0; border-bottom:1px solid var(--v4-line-soft); box-shadow:none; padding:8px 2px;}
.st-k .c15f-standort-zeile:last-of-type{border-bottom:0;}
.st-pill{display:inline-flex; align-items:center; gap:6px; padding:4px 10px; border-radius:var(--v4-r-pille); font-size:12.5px;
  font-weight:600; white-space:nowrap; background:var(--st-akzent-h); color:var(--st-akzent);}
.st-pill::before{content:""; width:6px; height:6px; border-radius:50%; background:currentColor;}
.st-pill.rot{background:var(--v4-danger-light, var(--c-danger-light)); color:var(--v4-danger, var(--c-danger));}
.st-pill.gelb{background:var(--v4-warn-light, var(--c-warn-light)); color:var(--v4-warn, var(--c-warn));}
.st-pill.gruen{background:var(--v4-ok-light, var(--c-ok-light)); color:var(--v4-ok, var(--c-ok));}
.st-eintrag .st-pill{margin-left:auto;}
/* Signalstufen nie nur über die Farbe: jede Pille trägt neben dem Wort ein eigenes Zeichen (Rot ▲, Gelb ◆, Grün als Haken-Icon aus dem Symbolsatz, nicht als Textzeichen). */
.st-pill.rot::before, .st-pill.gelb::before{width:auto; height:auto; background:none; font-size:10px; line-height:1;}
/* Das Zeichen ist Zierde, der Text trägt die Aussage: erst ohne, dann mit leerem Alternativtext (Vorleser lesen es nicht mit). */
.st-pill.rot::before{content:"\\25B2"; content:"\\25B2" / "";} .st-pill.gelb::before{content:"\\25C6"; content:"\\25C6" / "";}
.st-pill.gruen::before{display:none;}
/* Intelligence (Referenz 00) — nur bei wirksamem Planer (startkacheln.jsx); ausgewogen mit Prüfung darunter. */
.st-intelligence{grid-column:span 6;} .st-bento.mit-intelligence .st-pruefung{grid-column:span 6;}
.st-intelligence .st-ava{margin-left:0; flex:none; background:var(--st-still); color:var(--st-text); box-shadow:none;}
/* Betrieb (Referenz 37, src/komponenten/betrieb-ueberblick.jsx): links dunkle Betriebskarte und Einheiten, rechts kompakte Tarifwerk-Zusammenfassung; voller Editor darunter. */
.bt-raster{display:grid; grid-template-columns:minmax(0,560px) minmax(0,1fr); gap:16px; align-items:start; margin-bottom:20px;}
@media (max-width: 1200px){ .bt-raster{grid-template-columns:minmax(0,1fr);} }
.bt-links{display:flex; flex-direction:column; gap:16px; min-width:0;}
.bt-held{grid-column:auto; grid-row:auto;}
.bt-held .st-kk b{display:block; font-size:16px; font-weight:600;}
.bt-werte{display:grid; grid-template-columns:repeat(2,minmax(0,1fr)); gap:8px;}
.bt-rubrik{margin:6px 0 -4px; font-size:12px; font-weight:600; letter-spacing:.08em; text-transform:uppercase; color:var(--st-dim);}
.bt-liste{list-style:none; margin:0; padding:0; display:grid; gap:12px;}
.bt-einheit{display:flex; align-items:center; gap:14px; padding:16px 18px; background:var(--st-kachel); border-radius:var(--st-r);
  box-shadow:var(--schatten); color:var(--st-text);}
.bt-einheit b{display:block; font-weight:600;} .bt-einheit small{display:block; color:var(--st-dim); font-size:13px; margin-top:1px;}
.bt-rechts{min-width:0;}
.bt-tarif-kurz{display:flex; flex-direction:column; gap:14px;}
.bt-tarif-kurz .st-kk b{display:block; font-size:16px; font-weight:600; color:var(--st-text);}
.bt-tarif-kurz .st-kk small{display:block; color:var(--st-dim); font-size:13px; margin-top:2px; overflow-wrap:anywhere;}
.bt-tarif-kurz .st-wert small{color:var(--st-dim);}
.bt-tarif-kurz .st-wert b{color:var(--st-text);}
.bt-tarif-aktionen{display:flex; flex-wrap:wrap; gap:8px;}
.bt-tarif-link{text-decoration:none;}
.bt-tarifwerk{min-width:0; margin-bottom:28px; scroll-margin-top:96px;}
.bt-tarifwerk .tarif-zeile > div:first-child{min-width:0 !important;}
@media (max-width: 420px){
  .bt-tarif-kurz .bt-werte{grid-template-columns:minmax(0,1fr);}
  html[data-v4-app] .bt-tarif-aktionen .bt-tarif-link, .bt-tarif-link{min-height:44px; display:inline-flex; align-items:center;}
}
.st-chip.gruen{background:var(--v4-ok-light, var(--c-ok-light)); color:var(--v4-ok, var(--c-ok));}
.st-chip.violett{background:var(--v4-nacht-flaeche, var(--st-still)); color:var(--v4-nacht, var(--c-violet));}
/* Monatsknopf im Seitenkopf (Referenz 34, src/komponenten/monatsknopf.jsx) */
.mk-monat{display:inline-flex; align-items:center; gap:4px;}
.mk-monat button{display:inline-flex; align-items:center; gap:8px; height:40px; border:0; cursor:pointer; font:inherit;
  background:var(--st-kachel); color:var(--st-text); box-shadow:var(--schatten); border-radius:var(--v4-r-pille);}
.mk-monat-pfeil{width:40px; justify-content:center; padding:0;}
.mk-monat-knopf{padding:0 18px; font-size:14.5px; font-weight:600;}
.mk-monat-knopf:disabled{cursor:default;}
.mk-monat button:hover:not(:disabled){background:var(--st-still);}
/* Prüfung: Halbkreis des Ausgleichszeitraums (Referenz 00) */
.st-halb{position:relative; width:220px; max-width:100%; margin:0 auto;}
.st-halb svg{display:block; width:100%; height:auto;}
.st-halb .spur{stroke:var(--st-still);} .st-halb .wert{stroke:var(--st-akzent);}
.st-halb.warn .wert{stroke:var(--v4-warn, var(--c-warn));}
.st-halb div{position:absolute; left:0; right:0; bottom:4px; display:grid; justify-items:center; text-align:center;}
.st-halb b{font-size:30px; font-weight:600; letter-spacing:-.03em; line-height:1; font-variant-numeric:tabular-nums;}
.st-halb small{font-size:12.5px; color:var(--st-dim); margin-top:4px;}

.st-woche-scroll{overflow-x:auto; max-width:100%; min-width:0; overscroll-behavior-x:contain; padding-bottom:2px;}
.st-wgrid{display:grid; grid-template-columns:repeat(7, minmax(0, 1fr)); gap:6px; text-align:center; font-size:12.5px;}
.st-wgrid.st-wgrid-8{grid-template-columns:minmax(144px, 1.6fr) repeat(7, minmax(46px, 1fr)); gap:6px; align-items:center; min-width:508px;}
.st-wgrid .kopf{color:var(--st-dim); font-weight:600; font-size:12px;}
.st-wgrid .kopf-name{text-align:left;}
.st-wgrid .tag{font-weight:600; font-variant-numeric:tabular-nums;}
.st-wgrid .tag-leer{min-height:1px;}
.st-wgrid .tag.heute{color:var(--st-akzent); display:inline-flex; flex-wrap:wrap; min-width:0; align-items:center; justify-content:center; gap:1px 2px; text-decoration:underline; text-underline-offset:3px;}
.st-wgrid .tag.heute .st-heute-zeichen{flex:none;}
.st-wname{display:flex; flex-direction:column; align-items:flex-start; gap:3px; min-width:0; text-align:left; padding:4px 4px 4px 0;}
.st-wname-oben{display:flex; align-items:center; gap:7px; min-width:0; width:100%;}
.st-wname-text{font-weight:600; font-size:13px; color:var(--st-text); min-width:0; overflow:hidden; text-overflow:ellipsis; white-space:nowrap;}
.st-wname-fehlt{display:inline-flex; align-items:center; gap:4px; padding:1px 7px; border:1px solid var(--v4-danger, var(--c-danger));
  border-radius:var(--v4-r-pille); background:var(--v4-danger-light, var(--c-danger-light)); color:var(--v4-danger, var(--c-danger));
  font:inherit; font-size:11.5px; font-weight:650; line-height:1.3; font-variant-numeric:tabular-nums;}
button.st-wname-fehlt{cursor:pointer;}
button.st-wname-fehlt:hover{filter:brightness(0.96);}
.st-wz-zelle{display:flex; min-width:0;}
.st-wz{display:flex; flex-direction:column; align-items:center; justify-content:center; gap:1px; width:100%; min-height:28px; min-width:28px; padding:3px 4px;
  border:1px solid transparent; border-radius:var(--v4-r-klein); background:var(--st-still); color:var(--st-text); font:inherit; font-size:11.5px; font-weight:600;
  font-variant-numeric:tabular-nums; box-sizing:border-box; line-height:1.15;}
.st-wz.voll{border-bottom:3px solid var(--st-akzent);}
.st-wz.leer{background:transparent; color:var(--st-dim); border-color:var(--v4-line-soft);}
.st-wz.offen{background:var(--v4-danger-light, var(--c-danger-light)); color:var(--v4-danger, var(--c-danger)); border-color:var(--v4-danger, var(--c-danger));}
.st-wz-btn{cursor:pointer;}
.st-wz-btn:hover{border-color:var(--v4-steuer);}
.st-wz-btn.offen:hover{filter:brightness(0.96);}
.st-wz-wert{white-space:nowrap;}
.st-wz-fehlt{font-size:10.5px; font-weight:700; opacity:.92;}
.st-woche-status-hinweis{display:inline-flex; align-items:center; gap:6px; margin:0; font-size:12.5px; font-weight:600; color:var(--v4-danger, var(--c-danger));}
.st-woche-meta{display:flex; align-items:center; gap:10px; flex-wrap:wrap;}
.st-woche-mehr{display:inline-flex; align-items:center; gap:6px; min-height:34px; padding:5px 12px; border:1px solid var(--v4-line-soft);
  border-radius:var(--v4-r-pille); background:var(--st-still); color:var(--st-text); font:inherit; font-size:12.5px; font-weight:600; cursor:pointer;}
.st-woche-mehr:hover{border-color:var(--v4-steuer);}
.st-wgrid-8.c15f-woche-mulde{padding:0; background:transparent; border:0; box-shadow:none;}
.st-wz-muster{display:inline-grid; place-items:center; width:16px; height:14px; border-radius:var(--v4-r-klein); font-size:10px; font-weight:700; line-height:1; box-sizing:border-box;}
.st-wz-muster.voll{background:var(--st-still); border-bottom:3px solid var(--st-akzent);}
.st-wz-muster.offen{background:var(--v4-danger-light, var(--c-danger-light)); color:var(--v4-danger, var(--c-danger)); border:1px solid var(--v4-danger, var(--c-danger));}
.st-wz-muster.leer{border:1px solid var(--v4-line-soft); color:var(--st-dim);}
.st-legende{display:flex; flex-wrap:wrap; gap:6px 14px; font-size:12.5px; color:var(--st-dim);}
.st-wz-tag{display:none; font-size:10px; font-weight:600; color:var(--st-dim); white-space:nowrap;}
.st-legende span{display:inline-flex; align-items:center; gap:6px;}
@media (max-width: 599px){
  .st-woche-scroll{overflow-x:visible;}
  .st-wgrid.st-wgrid-8{grid-template-columns:repeat(7, minmax(0, 1fr)); min-width:0; gap:4px;}
  .st-wgrid.st-wgrid-8 .kopf-name, .st-wgrid.st-wgrid-8 .kopf, .st-wgrid.st-wgrid-8 .tag-leer, .st-wgrid.st-wgrid-8 .tag{position:absolute; width:1px; height:1px; padding:0; margin:-1px; overflow:hidden; clip:rect(0, 0, 0, 0); white-space:nowrap; border:0;}
  .st-wgrid.st-wgrid-8 .st-wname{grid-column:1 / -1; flex-direction:row; align-items:center; justify-content:space-between; padding:6px 0 2px; border-top:1px solid var(--v4-line-soft);}
  .st-wgrid.st-wgrid-8 .st-wz{min-width:0; padding:4px 2px; font-size:11px;}
  .st-wgrid.st-wgrid-8 .st-wz-tag{display:block;}
}
@media (max-width: 419px){
  .st-wgrid.st-wgrid-8{grid-template-columns:repeat(4, minmax(44px, 1fr));}
  .st-wgrid.st-wgrid-8 .st-wz-btn{min-width:44px;}
}

/* ------------------- Crystal 1.5: Kacheln der Startseite als Glas -------------------
   Nur Variablen (--c15-…, --v4-…). Glas mit Kantenring und je Kachel unregelmäßig gesetzten Reflexen (nth-child, keine
   Zufallszahl); darunter Rückfälle ohne Weichzeichner, im Modus „Erhöhter Kontrast“ (.feldmodus), bei erhöhtem Kontrast
   und reduzierter Transparenz des Systems, bei forced-colors und im Druck. Dichte (.dicht) und Zoom (--schrift) wirken über
   die Abstandsvariablen. */
html[data-v4-app] .st-k, html[data-v4-app] .st-aktion, html[data-v4-app] .mk-k{border:var(--c15-kantenbreite, 1px) solid var(--v4-line-soft);}
@media screen and (forced-colors:none){
  @supports ((backdrop-filter:blur(1px)) or (-webkit-backdrop-filter:blur(1px))){
    html[data-v4-app] .sw-root:not(.feldmodus) :is(.st-k, .st-aktion, .mk-k){position:relative; isolation:isolate;
      background-color:transparent;
      background-image:radial-gradient(ellipse 148px 82px at 88% 0%, var(--c15-glanz-hell), transparent),
        radial-gradient(ellipse 112px 62px at 10% 100%, var(--c15-glanz), transparent), var(--c15-glas);
      border-color:var(--c15-licht); box-shadow:inset 0 1px 0 var(--c15-licht), var(--c15-kante), var(--c15-tiefe);
      -webkit-backdrop-filter:var(--c15-filter); backdrop-filter:var(--c15-filter);}
    html[data-v4-app] .sw-root:not(.feldmodus) .st-held{--st-hero:transparent;}
    html[data-v4-app] .sw-root:not(.feldmodus) .st-k:nth-child(3n+2){
      background-color:transparent;
      background-image:radial-gradient(ellipse 93px 56px at 0% 98%, var(--c15-glanz), transparent), var(--c15-glas);}
    html[data-v4-app] .sw-root:not(.feldmodus) .st-k:nth-child(4n+3){
      background-color:transparent;
      background-image:radial-gradient(ellipse 110px 60px at 14% -2%, var(--c15-glanz-hell), transparent), var(--c15-glas);}
    html[data-v4-app] .sw-root:not(.feldmodus) :is(.st-k, .st-aktion, .mk-k)::before{content:""; position:absolute; inset:calc(-1 * var(--c15-kantenbreite, 1px));
      padding:var(--c15-kantenbreite, 1px); border-radius:var(--st-r); background:var(--c15-kantenverlauf); pointer-events:none; z-index:1;
      -webkit-mask:linear-gradient(currentColor 0 0) content-box, linear-gradient(currentColor 0 0); -webkit-mask-composite:xor;
      mask:linear-gradient(currentColor 0 0) content-box, linear-gradient(currentColor 0 0); mask-composite:exclude;}
    @supports (corner-shape:squircle){ html[data-v4-app] .sw-root:not(.feldmodus) :is(.st-k, .st-aktion, .mk-k), html[data-v4-app] .sw-root:not(.feldmodus) :is(.st-k, .st-aktion, .mk-k)::before, html[data-v4-app] .sw-root:not(.feldmodus) :is(.st-zeile, .st-wert, .st-eintrag){corner-shape:squircle;} }
  }
}
html[data-v4-app] .feldmodus :is(.st-k, .st-aktion, .mk-k){background:var(--v4-flaeche); border-color:var(--v4-line-stark); box-shadow:none;}
html[data-v4-app] .feldmodus .st-planlink{background:var(--v4-accent); color:var(--v4-auf-akzent); border-color:var(--v4-line-stark); box-shadow:none;}
html[data-v4-app] .feldmodus .st-anz.leise{background:var(--v4-flaeche); color:var(--v4-text); box-shadow:inset 0 0 0 1px var(--v4-line-stark);}
@media screen and (prefers-reduced-transparency:reduce), screen and (prefers-contrast:more){
  html[data-v4-app] .sw-root :is(.st-k, .st-aktion, .mk-k){background-image:none; background-color:var(--v4-flaeche); border-color:var(--v4-line-stark);
    box-shadow:none; -webkit-backdrop-filter:none; backdrop-filter:none;}
  html[data-v4-app] .sw-root :is(.st-k, .st-aktion, .mk-k)::before{display:none;}
  html[data-v4-app] .sw-root .st-planlink{background:var(--v4-accent); color:var(--v4-auf-akzent); border-color:var(--v4-line-stark); box-shadow:none;}
}
@media (forced-colors:active), print{
  html[data-v4-app] :is(.st-k, .st-aktion, .mk-k){background:Canvas; color:CanvasText; border-color:CanvasText; box-shadow:none; backdrop-filter:none;}
  html[data-v4-app] :is(.st-k, .st-aktion, .mk-k)::before{display:none;}
  html[data-v4-app] .st-planlink{background:ButtonFace; color:ButtonText; border-color:ButtonText; box-shadow:none;}
  html[data-v4-app] .st-wz, html[data-v4-app] .st-wname-fehlt, html[data-v4-app] .st-woche-mehr{background:Canvas; color:CanvasText; border-color:CanvasText;}
}
/* Dichte (.dicht, persönliche Einstellung): engere Kacheln. */
html[data-v4-app] .dicht :is(.st-k, .mk-k){padding:var(--pad-x, 14px); gap:var(--pad-y, 8px);}
html[data-v4-app] .dicht .st-bento, html[data-v4-app] .dicht .st-aktionen{gap:var(--pad-x, 14px);}
/* Touch: die runden Pfeilknöpfe der Kacheln mindestens --v4-ziel (44 px). */
@media (pointer: coarse){ .st-k .st-pfeil{width:var(--v4-ziel); height:var(--v4-ziel);} }
/* Besetzung und Woche: Zeichen + Zahl im Feld tragen den Zustand (nie nur Farbe). */
@media (max-width: 420px){ .st-bes-zahl b{font-size:40px;} }

/* ------------------------------- Telefon -------------------------------- */
.th-kopf{display:flex; align-items:flex-start; justify-content:space-between; gap:12px; margin:4px 0 18px;}
.th-kopf small{display:block; color:var(--st-dim); font-size:14px;}
.th-kopf h1{margin:4px 0 0; font-size:26px; font-weight:600; letter-spacing:-.02em; line-height:1.15; color:var(--st-text);}
.th-ava{width:38px; height:38px; border-radius:50%; display:grid; place-items:center; flex:none; font-size:12.5px; font-weight:600;
  background:var(--st-kachel); color:var(--st-text); box-shadow:var(--schatten);}
/* W4-Abnahme 44/45: kleine Filterpillen in „Mein Plan“; „Frei beantragen“ dunkel (Tinte auf Fläche, im Dunkelthema damit
   hell), „Krank melden“ neutral wie die Referenz. */
.m-filter{font:inherit; font-size:13px; font-weight:500; padding:5px 12px; border-radius:var(--v4-r-pille); cursor:pointer;
  background:var(--v4-flaeche); border:1px solid var(--v4-steuer); color:var(--st-dim);}
.m-filter.an{background:var(--v4-accent); border-color:var(--v4-accent); color:var(--v4-auf-akzent); font-weight:600;}
.btn.m-tinte{background:var(--v4-text); border-color:var(--v4-text); color:var(--v4-flaeche);}
.btn.m-tinte:hover{background:var(--v4-text); color:var(--v4-flaeche); opacity:.9;}
.btn.m-neutral{background:var(--v4-flaeche-still); border-color:var(--v4-flaeche-still); color:var(--v4-text); gap:8px;}
/* Design-Runde 1 (07.12.2026), drei Messbefunde:
   1. „Mein Plan“: Der Umschalter Liste/Woche/Monat schrumpfte neben der Überschrift und schnitt „Monat“ ab (320 und 390 px).
   2. Telefonblatt: Wischen auf der Abdeckung oder am Blattende rollte die Seite dahinter mit.
   3. Zeitwahl (Monat zurück/vor): 34 px hoch, die 44-px-Regel für grobe Zeiger (v4/app-stil.js) erfasste sie nicht. */
/* W4-VIS-POLISH (mob-plan): Überschrift und Rubrik stapeln über dem Seg-Umschalter, damit „FREIGEGEBEN · STAND 1“ nicht mit verwaistem „1“ umbricht. */
html[data-v4-app] .m-schale div:has(> .seg):has(> div > h1){flex-direction:column; align-items:flex-start;}
html[data-v4-app] .m-schale div:has(> .seg) > div:has(> h1){width:100%;}
html[data-v4-app] .m-schale div:has(> div > h1) > .seg{flex:0 0 auto;}
/* W4-VIS-POLISH (mob-blatt-post): gerader Ungelesen-Punkt neben dem Titel statt sichelförmigem borderLeft auf runden Karten. */
.m-post-titel{display:flex; align-items:center; gap:8px;}
.m-ungelesen-punkt{width:8px; height:8px; border-radius:var(--v4-r-pille); flex-shrink:0; background:var(--v4-accent, var(--c-accent));}
.m-ungelesen-punkt.warn{background:var(--v4-warn, var(--c-warn));}
html[data-v4-app]:has(.m-blattrahmen){overflow:hidden;}
html[data-v4-app] .m-blatt{overscroll-behavior:contain;}
@media (pointer: coarse){
  html[data-v4-app] .zeitwahl button{min-height:var(--v4-ziel); min-width:var(--v4-ziel);}
  html[data-v4-app] .m-filter{min-height:var(--v4-ziel);}
}
/* W3-Abgleich 05: Stundenkonto und „Zeiten bestätigen“ nebeneinander (Referenz), schmal untereinander. */
.ms-paar{display:grid; grid-template-columns:minmax(0, 1fr) minmax(0, 1fr); gap:16px; align-items:start;}
@media (max-width: 900px){ .ms-paar{grid-template-columns:minmax(0, 1fr);} }
/* W3-Abgleich 23: Abdeckung je Qualifikation als Karten im Zweierraster. */
.qa-kopf{display:flex; align-items:baseline; justify-content:space-between; gap:12px; margin:0 2px 12px;}
.qa-kopf b{font-size:16px; font-weight:600;}
.qa-kopf small{color:var(--st-dim); font-size:13px;}
.qa-raster{display:grid; grid-template-columns:repeat(2, minmax(0, 1fr)); gap:16px; align-items:start;}
.qa-karte{padding:20px; display:grid; gap:14px; min-width:0;}
.qa-chip{width:36px; height:36px; border-radius:var(--v4-r-mittel); display:grid; place-items:center; flex:none;
  background:var(--st-still); color:var(--st-akzent);}
@media (max-width: 900px){ .qa-raster{grid-template-columns:minmax(0, 1fr);} }
/* Crystal 1.5: Keine CSS-Umfärbung der Marke mehr (früherer E-12-Override ließ den Kreis-Punkt alt-petrol).
   Die passenden unveränderten Original-SVGs kommen direkt aus public/marke/ via src/marke.jsx. */
/* W3-Abgleich 14: Zyklusraster breiter als „Vorlagen und Versatz“, schmal untereinander. */
.sf-raster{display:grid; grid-template-columns:minmax(0, 1.6fr) minmax(0, 1fr); gap:16px; align-items:start;}
.sf-raster > *{min-width:0;}
@media (max-width: 1100px){ .sf-raster{grid-template-columns:minmax(0, 1fr);} }
.th-held{background:var(--st-hero); color:var(--st-hero-ink); border-radius:var(--st-r); padding:20px; margin-bottom:12px;}
.th-held .th-oben{display:flex; align-items:center; justify-content:space-between; gap:10px;}
.th-rubrik{font-size:12px; font-weight:600; letter-spacing:.1em; text-transform:uppercase; color:var(--st-hero-leise);}
.th-marke{padding:4px 10px; border-radius:var(--v4-r-pille); background:var(--st-hero-an); font-size:12.5px; font-weight:600;}
.th-zeit{font-size:38px; font-weight:600; letter-spacing:-.03em; line-height:1.05; margin:12px 0 6px; font-variant-numeric:tabular-nums;}
.th-ort{color:var(--st-hero-leise); font-size:14px;}
/* Dunkle Karte als Knopf (Nächster Dienst): ohne eigene Fläche, Aussehen wie die Karte. */
.th-heldknopf{display:block; width:100%; padding:0; border:0; background:none; color:inherit; font-family:inherit; text-align:left; cursor:pointer;}
.th-heldknopf > span{display:block;}
/* Fokus auf .th-heldknopf muss gegen das helle Glas (<= 640 px, --v4-bg) und gegen das dunkle --st-hero (>= 641 px, --v4-sidebar) >= 3:1 tragen: --v4-steuer erreicht hell 3,99:1 / 3,41:1, dunkel 8,14:1 / 6,93:1. */
html[data-v4-app] .th-heldknopf:focus-visible{outline-color:var(--v4-steuer); box-shadow:0 0 0 var(--v4-fokus-abstand) var(--v4-focus-innen);}
/* Ebenso „Einstempeln“ allein in .th-stempel: ohne Kachelfläche liegt der Knopf direkt auf --st-hero. */
html[data-v4-app] .th-stempel:has(> .btn-primary:only-child) > .btn:focus-visible{outline-color:var(--v4-akzent-auf-dunkel);}
/* Die Heute-Karte (.st-held) ist seit Crystal 1.5 Glas wie die übrigen Kacheln: Fokus im Fokuston des Themas (kein Akzent auf Dunkel mehr);
   .btn:focus-visible hat dieselbe Spezifität, daher eigene Zeile. */
html[data-v4-app] .st-held:focus-visible, html[data-v4-app] .st-held :focus-visible, html[data-v4-app] .st-held .btn:focus-visible{outline-color:var(--v4-focus); box-shadow:0 0 0 var(--v4-fokus-abstand) var(--v4-focus-innen);}
.th-heldknopf .th-weiter{display:flex; align-items:center; gap:4px; margin-top:10px; font-size:13px; font-weight:600;}
.th-aktion{width:100%; min-height:50px; border-radius:var(--v4-r-gross); font-size:15.5px;}
.th-frage{font-size:14px; line-height:1.5;}
.th-zeitform{display:grid; gap:14px;} .th-abweichend{margin-top:10px;}
.th-zeilenende{display:flex; flex-direction:column; align-items:flex-end; gap:6px; flex-shrink:0;}
.th-zurueck{min-height:44px;}
.th-sprungziel{outline:none; scroll-margin-top:12px;}
.th-frei{padding:30px 20px 34px; min-height:200px; display:flex; flex-direction:column; justify-content:center;} .th-frei .th-zeit{margin-top:0; margin-bottom:10px;} .th-frei .th-ort{line-height:1.45;}
/* Stempelfläche: eigene Kachelfläche in der Heldenkachel — die Bausteine darin (MStempel, Pausenfeld, Puffer) setzen
   ihre Schriftfarben für die Kachel, nicht für die dunkle Fläche. */
.th-stempel{margin-top:16px; padding:12px; border-radius:var(--v4-r-gross); background:var(--st-kachel); color:var(--st-text);}
.th-stempel:has(> .btn-primary:only-child){padding:0; background:none;}
.th-woche{display:grid; grid-template-columns:repeat(7, minmax(0, 1fr)); gap:6px; margin:0 0 12px;}
.th-tag{display:flex; flex-direction:column; align-items:center; gap:2px; padding:8px 0 9px; border:0; border-radius:var(--v4-r-gross);
  background:var(--st-kachel); color:var(--st-text); box-shadow:var(--schatten); font-family:inherit; cursor:pointer; min-width:0;}
.th-tag small{font-size:12px; color:var(--st-dim);} .th-tag b{font-size:17px; font-weight:600; font-variant-numeric:tabular-nums;}
.th-tag.heute{background:var(--rahmen-an-grund); color:var(--rahmen-an-schrift);} .th-tag.heute small{color:inherit;}
.th-punkt{width:6px; height:6px; border-radius:50%; margin-top:3px; background:var(--v4-line, var(--c-line));}
.th-paar{display:grid; grid-template-columns:minmax(0, 1fr) minmax(0, 1fr); gap:10px; margin:0 0 12px;}
.th-k{display:flex; flex-direction:column; align-items:flex-start; gap:8px; padding:16px; border:0; border-radius:var(--st-r);
  background:var(--st-kachel); color:var(--st-text); box-shadow:var(--schatten); font-family:inherit; font-size:14px; text-align:left;
  min-width:0;}
button.th-k{cursor:pointer;}
.th-chip{display:flex; align-items:center; justify-content:center; width:40px; height:40px; border-radius:var(--v4-r-mittel); background:var(--st-akzent-h); color:var(--st-akzent);}
.th-k.mitte{align-items:center; text-align:center;}
.th-k b{font-size:16px; font-weight:600; line-height:1.25;} .th-k small{color:var(--st-dim); font-size:13px;}
.th-ring{position:relative; width:96px; height:96px;}
.th-ring svg{display:block; transform:rotate(-90deg);}
.th-ring .spur{stroke:var(--st-still);} .th-ring .wert{stroke:var(--st-akzent);}
.th-ring div{position:absolute; inset:0; display:grid; place-content:center; text-align:center;}
.th-ring b{font-size:22px;} .th-ring small{font-size:12px;}

/* ---------------------- Monatsplan (Referenz 08) ------------------------ */
/* Kennzahlen über dem Plan (src/komponenten/monatskopf.jsx): .raster mit .k.kz der Referenz. */
.mk-kacheln{display:grid; grid-template-columns:repeat(auto-fit, minmax(200px, 1fr)); gap:16px; margin:0 0 16px;}
.mk-k{display:flex; flex-direction:column; gap:6px; padding:18px 20px; background:var(--st-kachel); border-radius:var(--st-r);
  box-shadow:var(--schatten); color:var(--st-text); min-width:0;}
.mk-l{display:flex; align-items:center; gap:8px; font-size:12.5px; color:var(--st-dim);}
.mk-w{font-size:32px; font-weight:600; letter-spacing:-.035em; line-height:1.05; font-variant-numeric:tabular-nums;}
.mk-w small{font-size:15px; font-weight:500; color:var(--st-dim); margin-left:4px; letter-spacing:0;}
.mk-u{font-size:12.5px; color:var(--st-dim);}
.mk-punkt{width:8px; height:8px; border-radius:50%; background:var(--v4-ok, var(--c-ok));}
.mk-punkt.warn{background:var(--v4-warn, var(--c-warn));} .mk-punkt.krit{background:var(--v4-danger, var(--c-danger));}
/* Woche/Monat: der Umschalter (.seg) trägt W4s globale Form nach der Referenz (src/v4/app-stil.js); hier nichts Eigenes. */
/* Planfläche: Filterleiste in der Karte über dem Raster (Referenz 08), Abstand wie die Kopfzeile der Planfläche. */
.mk-raster > .filterleiste{padding:16px 20px 6px; margin:0;}
/* Design-Abgleich 08 (W3): die Kopfzeile der Planfläche kompakt in einer Zeile wie die Referenz — Suche und Dienstart als
   Pillen in Kopfzeilenhöhe, die Dienstartwahl nur so breit wie ihr Text (vorher volle Breite, Schalter darunter). */
.mk-raster > .filterleiste .suchfeld{flex:0 1 280px;}
.mk-raster > .filterleiste .suchfeld .inp, .mk-raster > .filterleiste .sel{min-height:36px; height:auto; font-size:13px;}
.mk-raster > .filterleiste .sel{width:auto; flex:none; border-radius:var(--v4-r-pille); padding-top:0; padding-bottom:0;}
.mk-raster{margin:0 0 16px;}
.mk-besetzung{font-weight:600;}

/* ------------ Crystal 1.5 R4: Kompakte Plan-Arbeitsflächen -------------- */
/* Gemeinsamer kompakter Seitenkopf für Monatsplan, Wochenplan, Jahresansicht, Personaleinsatz und Schichtfolge.
   Nur Tokens (--v4-…), keine Farbliterale, keine Inline-Übergänge; Touch-Ziele bleiben bei grobem Zeiger >= --v4-ziel. */
.mp-kompakt > div:first-child,
.plan-kompakt > div:first-child{margin-bottom:10px !important; gap:8px 14px !important; align-items:center !important;}
.mp-kompakt > div:first-child > div:first-child,
.plan-kompakt > div:first-child > div:first-child{flex:1 1 220px !important;}
.mp-kompakt > div:first-child h1.titel,
.plan-kompakt > div:first-child h1.titel{font-size:22px; line-height:1.15; margin:0;}
.mp-kompakt > div:first-child p.untertitel,
.plan-kompakt > div:first-child p.untertitel{font-size:12.5px; line-height:1.3; margin:2px 0 0;}
@media (min-width: 1025px){
  .mp-kompakt > div:first-child h1.titel,
  .plan-kompakt > div:first-child h1.titel{display:inline;}
  .mp-kompakt > div:first-child p.untertitel,
  .plan-kompakt > div:first-child p.untertitel{display:inline; margin:0 0 0 10px;}
  /* B3-F02: Langer Untertitel in Nachweise sauber unter h1 stapeln. */
  .nw-kompakt > div:first-child h1.titel,
  .nw-kompakt > div:first-child p.untertitel{display:block; margin-left:0;}
  .nw-kompakt > div:first-child p.untertitel{margin-top:4px;}
}
.mp-kompakt > div:first-child > div:last-child,
.plan-kompakt > div:first-child > div:last-child{gap:6px !important;}
.mp-kompakt > div:first-child .btn,
.plan-kompakt > div:first-child .btn{min-height:32px; height:auto; padding:0 10px; font-size:12.5px;}
.mp-kompakt > div:first-child .sel,
.plan-kompakt > div:first-child .sel{min-height:32px; height:auto; padding-top:0; padding-bottom:0; font-size:12.5px;}
.mp-kompakt > div:first-child .seg button,
.plan-kompakt > div:first-child .seg button{min-height:28px; padding:0 10px; font-size:12.5px;}
.mp-kompakt > div:first-child .zeitwahl button,
.plan-kompakt > div:first-child .zeitwahl button{min-height:30px; height:auto;}
/* Befund #3 (R4): Monatsplan-Aktionsleiste inkl. „Plan freigeben“ sitzt bei 1280–1799 px auf EINER Zeile (kein Umbruch). */
@media (min-width: 1200px){
  .mp-kompakt .mp-werkzeugleiste{gap:5px !important; align-items:center;}
  .mp-kompakt .mp-werkzeugleiste > *{flex-shrink:0;}
  .mp-kompakt .mp-werkzeugleiste .btn{padding:0 8px; font-size:12px; white-space:nowrap;}
  .mp-kompakt .mp-werkzeugleiste .btn-primary{padding:0 11px;}
  .mp-kompakt .mp-werkzeugleiste .sel{width:auto !important; min-width:0 !important; max-width:150px; padding:0 24px 0 8px; font-size:12px;}
  .mp-kompakt .mp-werkzeugleiste .seg button{padding:0 8px; font-size:12px; white-space:nowrap;}
  .mp-kompakt .mp-werkzeugleiste .zeitwahl button{padding:0 8px; font-size:12px; white-space:nowrap;}
}
@media (min-width: 1200px) and (max-width: 1799px){
  .mp-kompakt > div:first-child{gap:6px 12px !important;}
  .mp-kompakt > div:first-child > div:first-child{flex:1 1 100% !important;}
  .mp-kompakt > div:first-child > div:last-child{flex:1 1 100% !important; max-width:100%;}
  .mp-kompakt .mp-werkzeugleiste{width:100%; justify-content:flex-start;}
  .mp-kompakt .mp-werkzeugleiste > .btn-primary{margin-left:auto;}
}
@media (min-width: 1200px) and (max-width: 1439px){
  .mp-kompakt .mp-werkzeugleiste .sel{max-width:136px;}
}
@media (min-width: 1200px) and (max-width: 1519px){
  .mp-kompakt .mp-werkzeugleiste{gap:3px !important;}
  .mp-kompakt .mp-werkzeugleiste .btn{padding:0 6px;}
  .mp-kompakt .mp-werkzeugleiste .seg button{padding:0 6px;}
  .mp-kompakt .mp-werkzeugleiste .zeitwahl button{padding:0 6px;}
}

/* Monatsplan: sekundäre Kennzahlen, Freigabe-Details und Standortleiste platzsparend aufklappbar. */
.mp-details{margin:0 0 8px;}
.mp-details-kopf{display:flex; align-items:center; justify-content:space-between; gap:10px; flex-wrap:wrap;
  min-height:30px; padding:4px 12px; list-style:none; cursor:pointer; font-size:12.5px; line-height:1.25;
  background:var(--v4-flaeche); border:1px solid var(--v4-line-soft); border-radius:var(--v4-r-mittel); color:var(--v4-dim);}
.mp-details-kopf::-webkit-details-marker{display:none;}
.mp-details-kopf:hover{background:var(--v4-flaeche-still); color:var(--v4-text);}
.mp-details-titel{display:inline-flex; align-items:center; gap:6px; font-weight:600; color:var(--v4-text);}
.mp-details-titel::before{content:"▸"; font-size:11px; color:var(--v4-dim);}
.mp-details[open] .mp-details-titel::before{content:"▾";}
.mp-details-meta{font-variant-numeric:tabular-nums; color:var(--v4-dim);}
.mp-details-inhalt{margin-top:8px;}
.mp-details:not([open]) > .mp-details-inhalt{display:none;}
.mp-details-inhalt .mk-kacheln{gap:10px; margin:0 0 10px;}
.mp-details-inhalt .mk-k{padding:10px 14px; gap:3px;}
.mp-details-inhalt .mk-w{font-size:24px;}

/* Monatsplan: kompaktes Raster, klebende 31 Tagesköpfe, >= 9 Schichtzeilen Ziel bei 1440×900. */
.mp-kompakt .c15-plan{margin:0 0 10px;}
.mp-kompakt .c15-stufe-inhalt .filterleiste{gap:6px 10px;}
.mp-kompakt .c15-stufe-inhalt .filterleiste .suchfeld{flex:1 1 260px; max-width:340px; min-width:0;}
.mp-kompakt .c15-stufe-inhalt .filterleiste .suchfeld .lupe{left:11px;}
.mp-kompakt .c15-stufe-inhalt .filterleiste .suchfeld .inp{padding-left:34px; padding-right:10px; font-size:12px;}
.mp-kompakt .c15-stufe-inhalt .filterleiste .sel{min-height:32px; height:auto; font-size:12.5px;}
.mp-kompakt table[role="grid"]{font-variant-numeric:tabular-nums;}
.mp-kompakt table[role="grid"] thead{position:sticky; top:0; z-index:3; background:var(--c15-plan-kopf, var(--c15-plan-fix, var(--v4-flaeche)));}
.mp-kompakt table[role="grid"] thead th{background-color:var(--c15-plan-kopf, var(--c15-plan-fix, var(--v4-flaeche)));}
.mp-kompakt table[role="grid"] thead th:first-child{position:sticky; left:0; z-index:4; background:var(--c15-plan-kopf, var(--c15-plan-fix, var(--v4-flaeche)));}
.mp-kompakt table[role="grid"] thead tr:first-child th{padding-top:5px !important; padding-bottom:2px !important;}
.mp-kompakt table[role="grid"] thead tr:last-child th{padding-top:4px !important; padding-bottom:4px !important;}
.mp-kompakt table[role="grid"] tbody td{padding-top:5px !important; padding-bottom:5px !important;}
@media (min-width: 1025px){
  .mp-kompakt .c15-plan > .karte .scrollbereich{max-height:calc(100dvh - 220px); min-height:360px; overflow:auto; overscroll-behavior-x:contain;}
}

/* Zielauflösungen V3 § 8: 1280×720, 1366×768, 1440×900, 1536×864, 1920×1080, 2560×1440, 3840×2160. */
/* 1280–1519 px Breite: alle 31 Tagesköpfe ohne Querscroll sichtbar (276 px Leiste links + kompakte Seitenränder). */
@media (min-width: 1200px) and (max-width: 1519px){
  html[data-v4-app] main.bereich:has(.mp-kompakt){padding-left:14px; padding-right:14px;}
  .mp-kompakt table[role="grid"]{min-width:0 !important;}
  .mp-kompakt table[role="grid"] thead th:first-child,
  .mp-kompakt table[role="grid"] tbody td:first-child{min-width:124px !important; max-width:168px; padding-left:10px !important; padding-right:8px !important;}
  .mp-kompakt table[role="grid"] thead th:not(:first-child),
  .mp-kompakt table[role="grid"] tbody td:not(:first-child){min-width:24px !important; padding-left:0 !important; padding-right:0 !important;}
  .mp-kompakt table[role="grid"] tbody tr.mk-person th{min-width:124px !important; max-width:168px; padding-left:10px !important; padding-right:8px !important;}
  .mp-kompakt table[role="grid"] tbody tr.mk-person th > div{gap:6px !important; min-width:0;}
  .mp-kompakt table[role="grid"] tbody tr.mk-person th > div > div{min-width:0; overflow:hidden;}
  .mp-kompakt table[role="grid"] tbody tr.mk-person th > div > div > div{overflow:hidden; text-overflow:ellipsis;}
  .mp-kompakt table[role="grid"] thead tr:last-child th:not([data-zelle]):not(:first-child),
  .mp-kompakt table[role="grid"] tbody tr.mk-person td:not([data-zelle]){min-width:52px !important; padding-left:6px !important; padding-right:8px !important; white-space:nowrap;}
  /* W17C-CR-REST-POLISH: Monatsplan-Personenzeilen mit Std.-Spalte ohne Querscroll bei 1280–1519 px. */
  .mp-kompakt table[role="grid"] thead th:first-child,
  .mp-kompakt table[role="grid"] tbody td:first-child,
  .mp-kompakt table[role="grid"] tbody tr.mk-person th{width:152px; max-width:152px; min-width:120px !important; padding-left:8px !important; padding-right:6px !important; box-sizing:border-box;}
  .mp-kompakt table[role="grid"] tbody tr.row td:first-child > div > div,
  .mp-kompakt table[role="grid"] tbody tr:not(.row):not(.mk-person) td:first-child > div > div{min-width:0; overflow-wrap:anywhere;}
  .mp-kompakt table[role="grid"] thead th[data-zelle],
  .mp-kompakt table[role="grid"] tbody td[data-zelle]{min-width:22px !important; padding-left:0 !important; padding-right:0 !important;}
  .mp-kompakt table[role="grid"] thead tr:last-child th[data-zelle] > div:first-child{font-size:9.5px !important;}
  .mp-kompakt table[role="grid"] thead tr:last-child th[data-zelle] > div:last-child{font-size:11.5px !important;}
  .mp-kompakt table[role="grid"] tbody tr.row td[data-zelle] .planzelle .oben{font-size:11.5px; line-height:1.15;}
  .mp-kompakt table[role="grid"] tbody tr.row td[data-zelle] .planzelle .unten{font-size:9.5px; line-height:1.1; white-space:nowrap;}
  .mp-kompakt table[role="grid"] tbody tr.mk-person td[data-zelle] > div > div{width:22px !important; height:22px !important; font-size:10px !important; box-sizing:border-box;}
  .mp-kompakt table[role="grid"] tbody tr:not(.row):not(.mk-person) td[data-zelle] span{font-size:10px !important;}
  .mp-kompakt table[role="grid"] thead tr:last-child th:not([data-zelle]):not(:first-child),
  .mp-kompakt table[role="grid"] tbody tr.mk-person td:not([data-zelle]){min-width:46px !important; padding-left:4px !important; padding-right:6px !important; font-size:11.5px !important; white-space:nowrap;}
  html[data-v4-app] main.bereich:has(.ep-kompakt){padding-left:14px; padding-right:14px;}
  .ep-kompakt .einsatz-stapel{min-width:0 !important;}
  .ep-kompakt .einsatz-stapel thead th:first-child,
  .ep-kompakt .einsatz-stapel tbody td.einsatz-name{min-width:152px !important; padding-left:12px !important; padding-right:10px !important;}
  .ep-kompakt .einsatz-stapel thead th:not(:first-child):not(:last-child),
  .ep-kompakt .einsatz-stapel tbody td.einsatz-tag{min-width:25px !important; padding-left:0 !important; padding-right:0 !important;}
  .ep-kompakt .einsatz-stapel thead th:last-child,
  .ep-kompakt .einsatz-stapel tbody td.einsatz-summe{padding-left:10px !important; padding-right:12px !important;}
}
/* 720–768 px Höhe (1280×720, 1366×768): Scrollbereich innerhalb des Viewports, kompaktere Zeilen. */
@media (min-width: 1025px) and (max-height: 780px){
  .mp-kompakt > div:first-child{margin-bottom:6px !important;}
  .mp-details{margin-bottom:6px;}
  .mp-kompakt .c15-plan > .karte .scrollbereich{max-height:calc(100dvh - 200px); min-height:280px;}
  .mp-kompakt table[role="grid"] tbody td{padding-top:3px !important; padding-bottom:3px !important;}
  .ep-kompakt .scrollbereich,
  .ja-kompakt [data-jahresuebersicht] .scrollbereich,
  :is(.sp-kompakt, .ug-kompakt, .bb-kompakt, .nw-kompakt, .ps-kompakt) .scrollbereich{max-height:calc(100dvh - 200px);}
}
/* Große Monitore (1920–3840 px): Planflächen nutzen den Platz kontrolliert statt schmaler Spalte. */
@media (min-width: 1800px){
  html[data-v4-app] main.bereich:has(:is(.mp-kompakt, .ep-kompakt, .ja-kompakt)){max-width:min(100%, 1920px);}
}
@media (min-width: 2200px){
  html[data-v4-app] main.bereich:has(:is(.mp-kompakt, .ep-kompakt, .ja-kompakt)){max-width:min(100%, 2480px);}
}

/* Wochenplan: kompaktere Tagesköpfe und Schichtzeilen. */
.wl-kompakt .c15-wtag-kopf{padding:7px 12px 6px !important;}
.wl-kompakt .c15-wochen > .karte > div:last-child > div{padding:6px 12px !important; min-height:38px !important;}

/* Personaleinsatz & Jahresansicht (Tabelle): klebende Kopfzeilen und kompakte Zellen. */
.ep-kompakt > div:nth-child(2){margin-bottom:8px !important;}
.ep-kompakt .einsatz-stapel thead{position:sticky; top:0; z-index:3; background:var(--v4-flaeche);}
.ep-kompakt .einsatz-stapel thead th{padding-top:5px !important; padding-bottom:5px !important;}
.ep-kompakt .einsatz-stapel thead th:first-child{position:sticky; left:0; z-index:4; background:var(--v4-flaeche);}
@media (min-width: 561px){
  .ep-kompakt .einsatz-stapel tbody td{padding-top:4px !important; padding-bottom:4px !important;}
}
.ja-kompakt [data-jahresuebersicht] .raster thead th{position:sticky; top:0; z-index:2; background:var(--v4-flaeche); padding:7px 10px;}
.ja-kompakt [data-jahresuebersicht] .raster tbody td{padding:6px 10px;}
.ja-kompakt [data-jahresuebersicht] .karte{margin-top:10px !important;}
@media (min-width: 1025px){
  .ep-kompakt .scrollbereich,
  .ja-kompakt [data-jahresuebersicht] .scrollbereich{max-height:calc(100dvh - 220px); overflow:auto;}
}

/* Schichtfolge & Schichtmodelle: kompaktere Kartenköpfe und Tabellenführung. */
.sf-kompakt .sf-raster{gap:12px;}
.sf-kompakt .sf-raster .karte > div:last-child{padding:14px 16px;}
.sf-kompakt .raster thead th{position:sticky; top:0; z-index:2; background:var(--v4-flaeche); padding:7px 10px;}
.sf-kompakt .raster tbody td{padding:6px 10px;}

/* Weitere planungsnahe Arbeitsflächen (R4 Runde 1b): Selbstplanung, Bereitschaft, Untergrenzen,
   Belastung, Belastbarkeit, Planstand, Sondereinsätze, Nachweise. */
:is(.sp-kompakt, .ug-kompakt, .bb-kompakt, .nw-kompakt, .ps-kompakt) :is(table, .raster) thead{
  position:sticky; top:0; z-index:2; background:var(--v4-flaeche);}
:is(.sp-kompakt, .ug-kompakt, .bb-kompakt, .nw-kompakt, .ps-kompakt) :is(table, .raster) thead th{
  padding:7px 10px; background:var(--v4-flaeche);}
:is(.sp-kompakt, .ug-kompakt, .bb-kompakt, .nw-kompakt, .ps-kompakt) :is(table, .raster) tbody td{
  padding:6px 10px;}
:is(.br-kompakt, .bl-kompakt, .se-kompakt) .kartenraster{gap:12px;}
:is(.br-kompakt, .bl-kompakt, .se-kompakt, .sp-kompakt, .ug-kompakt, .bb-kompakt, .nw-kompakt, .ps-kompakt) .karte{margin-bottom:12px;}
@media (min-width: 1025px){
  :is(.sp-kompakt, .ug-kompakt, .bb-kompakt, .nw-kompakt, .ps-kompakt, .lz-kompakt, .pr-kompakt) .scrollbereich{max-height:calc(100dvh - 220px); overflow:auto;}
}

/* Restliche Auswertungs-/Planungsflächen (R4 Runde 1c): Zeitachse, Arbeitszeitverteilung, Kontoblatt, Lenkzeiten, Prüfung. */
:is(.lz-kompakt, .pr-kompakt) :is(table, .raster) thead{
  position:sticky; top:0; z-index:2; background:var(--v4-flaeche);}
:is(.lz-kompakt, .pr-kompakt) :is(table, .raster) thead th{
  padding:7px 10px; background:var(--v4-flaeche);}
:is(.lz-kompakt, .pr-kompakt) :is(table, .raster) tbody td{
  padding:6px 10px;}
:is(.lz-kompakt, .azv-kompakt, .pr-kompakt, .za-kompakt) :is(.inp, .sel){min-height:36px; height:auto;}
:is(.za-kompakt, .lz-kompakt, .pr-kompakt) .karte{margin-bottom:12px;}
.kb-kompakt{padding:18px 20px !important;}
.azv-kompakt .hint{margin-top:6px;}
@media (min-width: 1025px) and (max-height: 780px){
  :is(.lz-kompakt, .pr-kompakt) .scrollbereich{max-height:calc(100dvh - 200px);}
}

/* Touch: bei grobem Zeiger bleiben alle Bedienelemente mindestens --v4-ziel (44 px) hoch. */
@media (pointer: coarse){
  .mp-kompakt > div:first-child .btn,
  .plan-kompakt > div:first-child .btn,
  .mp-kompakt > div:first-child .sel,
  .plan-kompakt > div:first-child .sel,
  .mp-kompakt > div:first-child .seg button,
  .plan-kompakt > div:first-child .seg button,
  .mp-kompakt > div:first-child .zeitwahl button,
  .plan-kompakt > div:first-child .zeitwahl button,
  .mp-details-kopf,
  .mp-kompakt .c15-stufe-inhalt .filterleiste .suchfeld .inp,
  .mp-kompakt .c15-stufe-inhalt .filterleiste .sel{min-height:var(--v4-ziel); height:auto;}
  .wl-kompakt .c15-wochen > .karte > div:last-child > div{min-height:var(--v4-ziel) !important;}
}

/* PB-49 / 78: Segment-Schalter in kompakten Plan-Köpfen auch ohne pointer:coarse (<= 1199 px) >= 44×44 px. */
@media (pointer: coarse), (max-width: 1199px){
  html[data-v4-app] .mp-kompakt > div:first-child .seg button,
  html[data-v4-app] .plan-kompakt > div:first-child .seg button{min-height:var(--v4-ziel, 44px); min-width:var(--v4-ziel, 44px); height:auto; box-sizing:border-box;}
  .st-planlink, .st-woche-mehr, .st-mehr-zeile, button.st-wname-fehlt, .st-wz-btn{min-height:var(--v4-ziel, 44px);}
}

/* W12-F01 (PB-49/79/81): Personaleinsatz-Raster auf Tablet/Touch (>= 561 px, <= 1199 px oder pointer: coarse) >= 44×44 px;
   Desktop (>= 1200 px, feiner Zeiger) behält kompakte Dichte, Telefon (<= 560 px) behält 7-Spalten-Kalenderkarten. */
@media (pointer: coarse) and (min-width: 561px), (min-width: 561px) and (max-width: 1199px){
  html[data-v4-app] .ep-kompakt .einsatz-stapel thead th:not(:first-child):not(:last-child),
  html[data-v4-app] .ep-kompakt .einsatz-stapel tbody td.einsatz-tag{min-width:44px !important; height:44px; box-sizing:border-box;}
  html[data-v4-app] .ep-kompakt .einsatz-stapel tbody td.einsatz-name{height:44px; box-sizing:border-box;}
}
/* W13-D1 (PB-49): Personaleinsatz-Karten auf Telefonen (<= 560 px): Name >= 44 px hoch, 7 Tageszellen >= 44 px breit (auch bei 320 px ohne docOverflowX). */
@media (max-width: 560px){
  html[data-v4-app] .ep-kompakt .einsatz-stapel tbody td.einsatz-name{min-height:44px; padding:8px 10px 6px !important; box-sizing:border-box;}
  html[data-v4-app] .ep-kompakt .einsatz-stapel tbody td.einsatz-tag{min-width:44px; box-sizing:border-box;}
}
@media (max-width: 360px){
  html[data-v4-app] .sw-root main.bereich:has(.ep-kompakt){padding-left:max(4px, env(safe-area-inset-left)); padding-right:max(4px, env(safe-area-inset-right));}
  html[data-v4-app] .ep-kompakt .einsatz-stapel tr{padding-left:0; padding-right:0;}
}

/* Telefon: Zahl ungelesener Mitteilungen am Reiter „Mehr“ (statt Postknopf in einer Kopfleiste, Referenz 43–46). */
.m-tabs button{position:relative;}
.m-tabs .m-zahl{top:4px; right:calc(50% - 26px);}

/* W26-W15 (PB-49): Touch-Ziele >= 44×44 px fuer pruef (820×1180), MonatsKnopf,
   Befund-/Untergrenzen-Raster und Feldmodus-Schalter (320×700) ohne Desktop-Regression (>= 1200 px, feiner Zeiger). */
@media (pointer: coarse), (min-width: 600px) and (max-width: 1199px), (max-width: 599px){
  html[data-v4-app] .mp-kompakt > div:first-child .btn,
  html[data-v4-app] .plan-kompakt > div:first-child .btn,
  html[data-v4-app] .mp-kompakt > div:first-child .sel,
  html[data-v4-app] .plan-kompakt > div:first-child .sel,
  html[data-v4-app] .mp-details-kopf,
  html[data-v4-app] .pr-kompakt > div:first-child .btn,
  html[data-v4-app] .pr-kompakt .btn-sm,
  html[data-v4-app] .pr-kompakt .seg button,
  html[data-v4-app] .st-bereich-knopf,
  html[data-v4-app] .mk-monat button,
  html[data-v4-app] .mk-monat-pfeil,
  html[data-v4-app] .uv-knopf,
  html[data-v4-app] .uv-zelle{min-width:44px; min-height:44px; box-sizing:border-box;}
  html[data-v4-app] .mp-kompakt > div:first-child .btn,
  html[data-v4-app] .plan-kompakt > div:first-child .btn,
  html[data-v4-app] .pr-kompakt > div:first-child .btn,
  html[data-v4-app] .mk-monat button{height:auto; justify-content:center;}
  html[data-v4-app] .mp-kompakt > div:first-child .sel,
  html[data-v4-app] .plan-kompakt > div:first-child .sel,
  html[data-v4-app] .mp-details-kopf{height:auto;}
  html[data-v4-app] .uv-raster{overflow-x:auto; -webkit-overflow-scrolling:touch; overscroll-behavior-x:contain;
    max-width:100%; min-width:0; padding-bottom:4px; gap:4px !important;
    grid-template-columns:minmax(48px, 76px) repeat(7, minmax(44px, 1fr)) !important;}
  html[data-v4-app] .schalter{min-width:44px; min-height:44px; width:44px; height:44px; background:transparent;
    display:inline-flex; align-items:center; justify-content:center; box-sizing:border-box;}
  html[data-v4-app] .schalter::before{content:""; position:absolute; top:50%; left:50%; width:40px; height:24px;
    transform:translate(-50%, -50%); border-radius:var(--v4-r-pille); background:var(--v4-steuer);}
  html[data-v4-app] .schalter.on{background:transparent;}
  html[data-v4-app] .schalter.on::before{background:var(--v4-accent);}
  html[data-v4-app] .schalter i{top:50%; left:calc(50% - 17.5px); transform:translateY(-50%);}
  html[data-v4-app] .schalter.on i{transform:translate(17px, -50%);}
}
@media (forced-colors: active) and (pointer: coarse), (forced-colors: active) and (min-width: 600px) and (max-width: 1199px), (forced-colors: active) and (max-width: 599px){
  html[data-v4-app] .schalter::before{border:1px solid ButtonText;}
  html[data-v4-app] .schalter.on::before{background:Highlight; border-color:Highlight;}
}

/* W10: Notschalter-Anzeige in ki-steuerung.jsx ohne zusätzliche Inline-Stile (v4-3b-einstellungen / w109 Pin). */
.ki-notschalter-section{margin-bottom:18px;}
.ki-notschalter-row{display:flex;align-items:center;gap:12px;flex-wrap:wrap;}
.ki-notschalter-label{color:var(--v4-text, inherit);}

/* CR425-LANDSCAPE-POLISH (P1-8.5): Beim Drucken keine abgeschnittenen Scrollcontainer. */
@media print{
  .scrollbereich,
  .mp-kompakt .c15-plan > .karte .scrollbereich,
  .ep-kompakt .scrollbereich,
  .ja-kompakt [data-jahresuebersicht] .scrollbereich,
  :is(.sp-kompakt, .ug-kompakt, .bb-kompakt, .nw-kompakt, .ps-kompakt) .scrollbereich,
  :is(.lz-kompakt, .pr-kompakt) .scrollbereich{
    max-height:none !important; height:auto !important; overflow:visible !important; min-height:0 !important;
  }
  .mk-raster{break-inside:auto;}
}
`;
