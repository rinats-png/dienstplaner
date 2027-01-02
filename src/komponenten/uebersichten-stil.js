/* ==========================================================================
   ÜBERSICHTEN — Aussehen nach der Designreferenz (Ansichten 10, 11, 12, 29, 30, 31, 33)

   Nur Variablen, keine Literale für Farbe oder Radius: die Kachelwerte der Startseite (--st-…, src/app/start-stil.js,
   global unter :root), die Tokens (--v4-…, Rückfall --c-…) und die Radiusstufen (--v4-r-…). Hell und dunkel folgen
   damit dem Thema, ohne eigene Regel. Unter 760 px (Telefon 390) stehen die Kacheln untereinander.
   Eingebunden über <UebersichtStil /> (src/komponenten/uebersichten.jsx) in den Ansichten selbst.
   ========================================================================== */

export const uebersichtStil = () => `
.uv, .uv-k, .uv-schichtring, .uv-ringzeile{--uv-ok:var(--v4-ok, var(--c-ok)); --uv-ok-h:var(--v4-ok-light, var(--c-ok-light));
  --uv-warn:var(--v4-warn, var(--c-warn)); --uv-warn-h:var(--v4-warn-light, var(--c-warn-light));
  --uv-rot:var(--v4-danger, var(--c-danger)); --uv-rot-h:var(--v4-danger-light, var(--c-danger-light));
  --uv-info-h:var(--v4-info-light, var(--st-still));}
.uv{display:grid; gap:16px; margin:0 0 16px; color:var(--st-text);}
.uv-3{grid-template-columns:repeat(3, minmax(0, 1fr));}
.uv-4{grid-template-columns:repeat(4, minmax(0, 1fr));}
.uv-6{grid-template-columns:repeat(6, minmax(0, 1fr));}   /* 01 Ablauf: sechs Schritte in einer Reihe (Referenz) */
.uv-pruef{grid-template-columns:repeat(3, minmax(0, 1fr));}
.uv-pruef .uv-befunde{grid-column:3; grid-row:1 / span 2;}
.uv-sp{grid-template-columns:minmax(0, 1fr) minmax(0, 2fr) minmax(0, 1fr); align-items:stretch;}
.uv-sp > div{align-self:start;}   /* W111 (Referenz 12): Rundenkarte und „Eingetragen“ über die volle Höhe, die Mitte oben */
.uv-2-1{grid-template-columns:minmax(0, 2fr) minmax(0, 1fr); align-items:start;}
.uv-k{background:var(--st-kachel); border-radius:var(--st-r); box-shadow:var(--schatten); padding:22px; min-width:0;
  display:flex; flex-direction:column; gap:16px; color:var(--st-text);}
.uv-k.dunkel{background:var(--st-hero); color:var(--st-hero-ink);}
.uv-k.dunkel .uv-leise, .uv-k.dunkel .uv-kopf small{color:var(--st-hero-leise);}
/* Fokusrahmen auf der dunklen Fläche: --v4-focus erreicht dort im hellen Thema nur 2,83:1 (WCAG 1.4.11), der Akzent auf Dunkel 5,2:1. */
html[data-v4-app] .uv-k.dunkel:focus-visible, html[data-v4-app] .uv-k.dunkel :focus-visible, html[data-v4-app] .uv-k.dunkel .btn:focus-visible{outline-color:var(--v4-akzent-auf-dunkel, var(--c-accent-orig));}
.uv-kopf{display:flex; align-items:center; gap:12px;}
.uv-kopf h2{margin:0; font-size:16px; font-weight:600; letter-spacing:-.01em;}
.uv-kopf small{display:block; color:var(--st-dim); font-size:13px; margin-top:1px;}
.uv-kopf .rechts{margin-left:auto;}
.uv-chip{width:40px; height:40px; border-radius:var(--v4-r-mittel); display:grid; place-items:center; flex:none;
  background:var(--st-akzent-h); color:var(--st-akzent);}
.uv-chip.rot{background:var(--uv-rot-h); color:var(--uv-rot);} .uv-chip.warn{background:var(--uv-warn-h); color:var(--uv-warn);}
.uv-chip.ok{background:var(--uv-ok-h); color:var(--uv-ok);} .uv-chip.blau{background:var(--uv-info-h); color:var(--st-akzent);}
.uv-k.dunkel .uv-chip{background:var(--st-hero-fl); color:var(--st-hero-ink);}
.uv-leise{color:var(--st-dim);}
.uv-zahl{font-size:34px; font-weight:600; letter-spacing:-.035em; line-height:1; font-variant-numeric:tabular-nums;}
.uv-zahl small{font-size:15px; font-weight:500; color:var(--st-dim); margin-left:3px; letter-spacing:0;}
.uv-zahl.gross{font-size:54px; letter-spacing:-.045em;}
.uv-zahl.ok{color:var(--st-text);} .uv-zahl.warn{color:var(--uv-warn);} .uv-zahl.rot{color:var(--uv-rot);}
.uv-zeile-k{display:flex; align-items:flex-start; justify-content:space-between; gap:10px; flex-wrap:wrap;}
.uv-kz{display:flex; flex-direction:column; gap:6px; padding:18px 20px;}
.uv-kz .l{display:flex; align-items:center; gap:8px; font-size:12.5px; color:var(--st-dim);}
.uv-kz .u{font-size:12.5px; color:var(--st-dim);}
.uv-punkt{width:8px; height:8px; border-radius:var(--v4-r-pille); flex:none; background:var(--uv-ok);}
.uv-punkt.warn{background:var(--uv-warn);} .uv-punkt.rot{background:var(--uv-rot);} .uv-punkt.grau{background:var(--st-dim);}

.uv-pill{display:inline-flex; align-items:center; gap:6px; padding:4px 10px; border-radius:var(--v4-r-pille); font-size:12.5px;
  font-weight:600; white-space:nowrap; background:var(--st-still); color:var(--st-dim); width:max-content;}
.uv-pill::before{content:""; width:6px; height:6px; border-radius:var(--v4-r-pille); background:currentColor;}
.uv-pill.ok{background:var(--uv-ok-h); color:var(--uv-ok);} .uv-pill.warn{background:var(--uv-warn-h); color:var(--uv-warn);}
.uv-pill.rot{background:var(--uv-rot-h); color:var(--uv-rot);}
.uv-pill.still{background:var(--st-hero-fl); color:var(--st-hero-ink);} .uv-pill.still::before{display:none;}
.uv-pillen{display:flex; flex-direction:column; gap:8px; align-items:flex-start;}

.uv-ring{position:relative; flex:none;}
.uv-ring svg{display:block; transform:rotate(-90deg);}
.uv-ring .spur{stroke:var(--st-still);} .uv-ring .wert{stroke:var(--st-akzent);}
.uv-k.dunkel .uv-ring .spur{stroke:var(--st-hero-an);} .uv-k.dunkel .uv-ring .wert{stroke:var(--v4-akzent-auf-dunkel, var(--c-accent-orig));}
.uv-ring > div{position:absolute; inset:0; display:grid; place-content:center; text-align:center;}
.uv-ring b{font-size:32px; font-weight:600; letter-spacing:-.03em; font-variant-numeric:tabular-nums; line-height:1.05;}
.uv-ring small{font-size:12.5px; color:inherit; opacity:.8;}
.uv-ringzeile{display:flex; align-items:center; gap:22px; flex-wrap:wrap;}

.uv-halb{position:relative; width:100%; max-width:260px; margin:0 auto;}
.uv-halb svg{display:block; width:100%; height:auto;}
.uv-halb .spur{stroke:var(--st-still);} .uv-halb .wert{stroke:var(--st-akzent);} .uv-halb .wert.warn{stroke:var(--uv-warn);}
.uv-halb .wert.rot{stroke:var(--uv-rot);}
.uv-halb > div{position:absolute; left:0; right:0; bottom:0; text-align:center;}
.uv-halb b{display:block; font-size:34px; font-weight:600; letter-spacing:-.035em; font-variant-numeric:tabular-nums; line-height:1;}
.uv-halb small{display:block; color:var(--st-dim); font-size:12.5px; margin-top:4px;}
.uv-werte{display:grid; grid-template-columns:repeat(3, minmax(0, 1fr)); gap:10px; margin-top:auto;}
.uv-wert{padding:12px 14px; border-radius:var(--v4-r-gross); background:var(--st-still); min-width:0;}
.uv-wert small{display:block; color:var(--st-dim); font-size:12.5px;}
.uv-wert b{display:block; font-size:18px; font-weight:600; margin-top:3px; font-variant-numeric:tabular-nums;}

.uv-liste{display:grid; gap:8px;}
.uv-eintrag{display:flex; align-items:center; gap:12px; width:100%; padding:12px 14px; border:0; border-radius:var(--v4-r-gross);
  background:var(--st-still); color:var(--st-text); font-family:inherit; font-size:14px; text-align:left; min-width:0;}
button.uv-eintrag{cursor:pointer;}
.uv-eintrag b{display:block; font-weight:600;} .uv-eintrag small{display:block; color:var(--st-dim); font-size:12.5px; margin-top:1px;}
.uv-eintrag > span{min-width:0;}
.uv-eintrag .uv-chip{width:34px; height:34px;}
.uv-ava{width:34px; height:34px; border-radius:var(--v4-r-pille); display:grid; place-items:center; flex:none; font-size:12px;
  font-weight:600; background:var(--st-akzent-h); color:var(--st-akzent);}
.uv-knopf{display:flex; align-items:center; justify-content:center; gap:8px; width:100%; min-height:42px; padding:10px 16px; border:0;
  border-radius:var(--v4-r-pille); background:var(--st-still); color:var(--st-text); font-family:inherit; font-size:14px; font-weight:600;
  cursor:pointer;}
.uv-knopf.voll{background:var(--rahmen-an-grund); color:var(--rahmen-an-schrift);}
.uv-k.dunkel .uv-knopf{background:var(--st-hero-fl); color:var(--st-hero-ink);}
.uv-unten{margin-top:auto;}

.uv-raster{display:grid; gap:6px; align-items:center; font-size:12.5px;}
.uv-raster .kopf{color:var(--st-dim); text-align:center;}
.uv-raster .zeile{color:var(--st-dim); white-space:nowrap; overflow:hidden; text-overflow:ellipsis;}
.uv-zelle{height:44px; border:0; border-radius:var(--v4-r-mittel); display:grid; place-items:center; font-family:inherit;
  background:var(--st-still); color:var(--st-dim); min-width:0; padding:0;}
button.uv-zelle{cursor:pointer;}
.uv-zelle.ok{background:var(--uv-ok-h); color:var(--uv-ok);} .uv-zelle.warn{background:var(--uv-warn-h); color:var(--uv-warn);}
.uv-zelle.rot{background:var(--uv-rot-h); color:var(--uv-rot);}
.uv-zelle.hoch{height:68px;}

.uv-saeulen{display:flex; align-items:flex-end; gap:10px; min-height:120px;}
.uv-saeule{flex:1; min-width:0; display:flex; flex-direction:column; align-items:center; gap:6px; height:100%;}
.uv-saeule .w{font-size:12px; font-weight:600; font-variant-numeric:tabular-nums; white-space:nowrap;}
.uv-saeule .w.leise{font-weight:500; color:var(--st-dim);}
.uv-saeule .flaeche{flex:none; width:100%; display:flex; align-items:flex-end; justify-content:center; position:relative;}
.uv-saeule .balken{display:block; width:100%; max-width:40px; border-radius:var(--v4-r-mittel); background:var(--st-akzent); min-height:3px;}
.uv-saeule .balken.warn{background:var(--uv-warn);} .uv-saeule .balken.rot{background:var(--uv-rot);}
.uv-saeule .balken.ok{background:var(--uv-ok);} .uv-saeule .balken.blass{background:var(--st-akzent-h);}
.uv-saeule .balken.leer{background:transparent; border-bottom:3px dashed var(--st-still);}
.uv-saeule .l{font-size:12px; color:var(--st-dim); white-space:nowrap;}
.uv-saeule .ava{width:28px; height:28px; border-radius:var(--v4-r-pille); display:grid; place-items:center; font-size:11px;
  font-weight:600; background:var(--st-still); color:var(--st-text);}
.uv-diagramm{position:relative;}
.uv-linie{position:absolute; left:0; right:0; border-top:2px dashed var(--uv-rot); pointer-events:none;}
.uv-linie span{position:absolute; right:0; top:-20px; font-size:11.5px; color:var(--uv-rot); font-weight:600;}
.uv-legende{display:flex; flex-wrap:wrap; gap:6px 16px; font-size:12.5px; color:var(--st-dim);}
.uv-legende span{display:inline-flex; align-items:center; gap:6px;}

.uv-bloecke{display:flex; flex-direction:column-reverse; gap:6px; width:100%;}
.uv-block{height:32px; border-radius:var(--v4-r-mittel); background:var(--uv-ok);}
.uv-block.warn{background:var(--uv-warn);} .uv-block.rot{background:var(--uv-rot);}

.uv-tag{display:flex; flex-direction:column; gap:12px; padding:18px;}
.uv-tag .datum small{display:block; font-size:12.5px; color:var(--st-dim);}
.uv-tag .datum b{display:block; font-size:24px; font-weight:600; letter-spacing:-.03em; font-variant-numeric:tabular-nums;}
.uv-tag .person{display:flex; align-items:center; gap:10px;}
.uv-tag .person b{display:block; font-size:14px;} .uv-tag .person small{display:block; color:var(--st-dim); font-size:12.5px;}
.uv-tag.heute{outline:2px solid var(--st-akzent); outline-offset:-2px;}
.uv-tag[role="button"]{cursor:pointer;}

.uv-fortschritt{height:6px; border-radius:var(--v4-r-pille); background:var(--st-still); overflow:hidden;}
.uv-fortschritt span{display:block; height:100%; background:var(--st-akzent); border-radius:var(--v4-r-pille);}
.uv-rubrik{font-size:12px; font-weight:600; letter-spacing:.1em; text-transform:uppercase; color:var(--st-dim); margin:0 0 8px;}
.uv-hinweis{display:flex; align-items:center; gap:14px; flex-wrap:wrap;}
.uv-hinweis > span:not(.uv-chip){flex:1; min-width:180px;}

/* Zweiter Auftrag: 01, 06, 10, 40, 41, 46 */
.uv-innen{margin:0; align-content:start;}
.uv-fuellt{flex:1; min-width:200px;}
.uv-text{margin:0; font-size:14px; line-height:1.55;}
.uv-k .titel{display:block; font-size:16px; font-weight:600; letter-spacing:-.01em;}
.uv-k small.uv-leise{display:block; font-size:12.5px; margin-top:3px;}
.uv-chip.violett{background:var(--v4-nacht-flaeche, var(--st-still)); color:var(--v4-nacht, var(--st-akzent));}
.uv-schritt{gap:10px; padding:18px; overflow-wrap:anywhere;}
.uv-schritt.jetzt{outline:2px solid var(--st-akzent); outline-offset:-2px;}
/* .uv-schritt.fremd: keine Abdunklung mehr (opacity .72 unterschritt 4,5:1, WCAG 1.4.3); die zuständige Rolle steht als Text im Schritt. */
.uv-eintrag.dunkel{background:var(--st-hero-fl); color:var(--st-hero-ink);}
.uv-k.dunkel .uv-eintrag small{color:var(--st-hero-leise);}
.uv-schichtring{display:flex; align-items:center; gap:14px; margin-top:14px;}
.uv-ring.ok .wert{stroke:var(--uv-ok, var(--v4-ok, var(--c-ok)));}
.uv-ring.warn .wert{stroke:var(--v4-warn, var(--c-warn));} .uv-ring.rot .wert{stroke:var(--v4-danger, var(--c-danger));}
.uv-ring.klein b{font-size:17px;} .uv-ring.klein small{font-size:11px;}
.uv-jahr{gap:12px; padding:18px; cursor:pointer;}
.uv-jahr .uv-kopf h2{font-size:14.5px;}
.uv-jahr-h{font-size:14px; font-weight:600; font-variant-numeric:tabular-nums; white-space:nowrap; flex-shrink:0;}
.uv-jahr .uv-saeulen{min-height:0; gap:3px;}
.uv-jahr .uv-saeule .w{display:none;}
.uv-jahr .uv-saeule .flaeche{flex:none;}
.uv-jahr .uv-saeule .balken{border-radius:var(--v4-r-klein);}
.uv-jahr-fuss{font-size:12.5px; font-variant-numeric:tabular-nums;}
.uv-daten{grid-template-columns:minmax(0, 1fr) minmax(0, 2fr); align-items:start;}
.uv-alles{min-height:320px;}
.uv-tabelle{gap:18px;}
.uv-knopf.klein{width:auto; min-height:34px; padding:6px 14px; font-size:13px;}
.uv-knopf:disabled{opacity:.5; cursor:default;}
.uv-frist{gap:10px;}
.uv-frist .uv-rubrik{margin:0;}
.uv-mehr{display:grid; gap:10px; margin:0 0 14px;}
.uv-mehr-k{flex-direction:row; align-items:center; gap:14px; padding:14px 16px; border:0; text-align:left; font-family:inherit;
  cursor:pointer; width:100%;}
.uv-mehr-k .text{flex:1; min-width:0;}
.uv-mehr-k .text b{display:block; font-size:15px; font-weight:600;}
.uv-mehr-k .text small{display:block; font-size:12.5px; color:var(--st-dim); margin-top:2px;}
.uv-mehr-k .rechts{font-size:13px; font-weight:600; font-variant-numeric:tabular-nums;}

/* Vierter Auftrag: 04 Übergabe */
.uv-ueb-marken{display:flex; gap:8px; flex-wrap:wrap; margin-top:6px;}
.uv-ueb-marken .uv-pill{border:0; font-family:inherit; font-weight:600; cursor:pointer;}
.uv-ueb-marken .uv-pill::before{display:none;}
.uv-ueb-kopf{gap:12px; justify-content:flex-start;}
.uv-ueb-kopf b{display:block;} .uv-ueb-kopf small{display:block; font-weight:400;}
.uv-ueb-felder{display:grid; grid-template-columns:repeat(2, minmax(0, 1fr)); gap:18px; padding:20px;}
.uv-ueb-felder > *{grid-column:1 / -1;}
.uv-ueb-felder > :nth-child(2), .uv-ueb-felder > :nth-child(3){grid-column:auto;}
.uv-ueb-fuss{display:flex; gap:12px; align-items:center; justify-content:flex-end; flex-wrap:wrap;}
.uv-ueb-fuss small{flex:1; min-width:200px;}
.uv-ueb-besetzung{gap:8px;}
.uv-ueb-besetzung .uv-zeile-k{justify-content:flex-start; gap:12px; margin-bottom:6px;}
.uv-ueb-besetzung .titel{display:block;} .uv-ueb-besetzung .uv-zeile-k small{display:block;}
.uv-ueb-person{display:flex; align-items:center; gap:12px; padding:10px 12px; border-radius:var(--v4-r-mittel);
  background:var(--st-still); font-size:13.5px;}
.uv-ueb-person b{flex:1; font-weight:600;}

/* Fünfter Auftrag: 31 Lenkzeiten (Regelkarte) */
.uv-regeln{gap:10px;}
.uv-regel{display:block; padding:12px 14px; border-radius:var(--v4-r-mittel); background:var(--st-still);}
.uv-regel b{display:block; font-size:14px; font-weight:600;} .uv-regel small{display:block; font-size:12.5px; color:var(--st-dim); margin-top:2px;}
.uv-regeln .uv-fuss{font-size:12.5px; line-height:1.55; color:var(--st-dim); margin:4px 0 0;}

/* Fünfter Auftrag: 33 Belastbarkeit */
.uv-band{display:flex; align-items:center; gap:14px; padding:14px 18px; margin-bottom:16px; border-radius:var(--v4-r-gross);
  background:var(--st-kachel); border:2px solid var(--uv-rot);}
.uv-band{flex-wrap:wrap;} .uv-band .text{flex:1; min-width:200px;} .uv-band .text b{display:block; font-size:14.5px; font-weight:650;}
.uv-band .text small{display:block; font-size:13px; color:var(--st-dim); margin-top:2px;}
.uv-band .uv-knopf{width:auto; flex:none;}
.uv-welle{gap:14px; min-height:100%;}
.uv-welle .uv-zahl.gross{font-size:64px; color:var(--st-hero-ink);}
.uv-welle-satz{margin:0; font-size:14px; line-height:1.55; color:var(--st-hero-leise);}
.uv-welle-wahl{display:flex; gap:6px; flex-wrap:wrap;}
.uv-welle-wahl button{border:0; border-radius:var(--v4-r-pille); padding:6px 12px; font-family:inherit; font-size:12.5px;
  font-weight:600; cursor:pointer; background:var(--st-hero-fl); color:var(--st-hero-ink);}
.uv-welle-wahl button.an{background:var(--st-hero-ink); color:var(--st-hero);}
.uv-welle-fakten{display:grid; gap:8px; margin-top:auto; padding-top:12px; border-top:1px solid var(--st-hero-an);}
.uv-welle-fakten span{display:flex; justify-content:space-between; gap:10px; font-size:13px;}
.uv-welle-fakten small{color:var(--st-hero-leise); font-size:13px;} .uv-welle-fakten b{font-variant-numeric:tabular-nums;}

/* Dritter Auftrag: 02, 03, 07, 39, 44 */
.uv-weg{border:0; text-align:left; font-family:inherit; cursor:pointer; gap:18px;}
.uv-pfeil.klein{width:36px; height:36px; box-shadow:none; background:var(--st-still);}
.uv-pfeil{width:40px; height:40px; border:0; border-radius:var(--v4-r-pille); display:grid; place-items:center; flex:none;
  background:var(--st-kachel); color:var(--st-text); box-shadow:var(--schatten); cursor:pointer; font-family:inherit;}
.uv-hb{grid-template-columns:repeat(2, minmax(0, 1fr)); margin:0; align-content:start;}
.uv-hb-kachel{border:0; text-align:left; font-family:inherit; cursor:pointer; gap:12px; min-height:170px; padding:18px;}
.uv-hb-kachel .titel{font-size:15px;}
.uv-hb-kachel.an{outline:2px solid var(--st-akzent); outline-offset:-2px;}
.handbuchraster.uv-hbraster{grid-template-columns:minmax(0, .77fr) minmax(0, 1fr);}
/* Design-Abgleich 02 (W3): in der Kachelform steht der Stand des Kapitels als Pille im Kopf des Kapitels (Referenz), die
   dritte Spalte „In diesem Kapitel“ entfällt dort; die Haken je Abschnitt bleiben. In der Listenform bleibt sie. */
.handbuchraster.uv-hbraster > .rechts{display:none;}
.uv-hb-kopf{display:flex; align-items:center; justify-content:space-between; gap:12px; flex-wrap:wrap;}
.uv-hb-stand{font-size:12px; font-weight:600; padding:4px 10px; border-radius:var(--v4-r-pille); background:var(--st-still);
  color:var(--st-text); font-variant-numeric:tabular-nums;}
.uv-za{gap:10px; overflow-x:auto;}
.uv-za-achse, .uv-za-tag{display:grid; grid-template-columns:56px minmax(640px, 1fr); gap:12px; align-items:center;}
.uv-za-achse .skala{position:relative; height:18px; font-size:11.5px; color:var(--st-dim); font-variant-numeric:tabular-nums;}
.uv-za-achse .skala span{position:absolute; top:0; transform:translateX(-50%);}
.uv-za-achse .skala span:first-child{transform:none;} .uv-za-achse .skala span:last-child{transform:translateX(-100%);}
.uv-za-tag .datum, .uv-za-achse > span:first-child{position:sticky; left:0; z-index:2; background:var(--st-kachel);}
.uv-za-tag .datum small{display:block; font-size:12px; color:var(--st-dim);}
.uv-za-tag .datum b{display:block; font-size:19px; font-weight:600; font-variant-numeric:tabular-nums;}
.uv-za-tag .spur{position:relative; border-radius:var(--v4-r-gross); background:var(--st-still);}
.uv-za-tag.heute .spur{outline:2px solid var(--st-akzent); outline-offset:1px;}
.uv-za-tag.aus{opacity:.3;}
/* Deckende Rückfälle ohne color-mix() (z. B. Safari < 16.2): bewahren Kontrast und Dienstmarkierung. */
.uv-za-band{position:absolute; height:40px; margin-top:2px; border:0; border-radius:var(--v4-r-mittel); padding:0 10px;
  background:var(--st-kachel); box-shadow:inset 0 0 0 1px var(--f); font-family:inherit; font-size:12.5px; font-weight:600;
  text-align:left; white-space:nowrap; overflow:hidden; text-overflow:ellipsis; cursor:pointer;}
.uv-za-ohne{position:absolute; left:0; bottom:0; max-width:100%; display:flex; gap:4px; overflow-x:auto;}
.uv-za-ohne .uv-za-band{position:static; flex:none; margin-bottom:2px;}
.uv-za-band.weiter{background:var(--st-kachel); border:1px dashed var(--f); box-shadow:none;}
@supports (color: color-mix(in srgb, red 50%, blue)){
  .uv-za-band{background:color-mix(in srgb, var(--f) 18%, var(--st-kachel)); box-shadow:none;}
  .uv-za-band.weiter{background:color-mix(in srgb, var(--f) 12%, var(--st-kachel)); border:1px dashed color-mix(in srgb, var(--f) 60%, transparent);}
}
.uv-za-band.rot{background:var(--uv-rot-h); color:var(--uv-rot) !important; box-shadow:inset 0 0 0 1.5px var(--uv-rot);}
.uv-za-band.warn{box-shadow:inset 0 0 0 1.5px var(--uv-warn);}
.uv-za-band{color:var(--st-text);}
.uv-za-jetzt{position:absolute; top:-4px; bottom:-4px; width:2px; margin-left:-1px; background:var(--uv-rot); pointer-events:none;}
.uv-spalten3{display:grid; grid-template-columns:repeat(3, minmax(0, 1fr)); gap:16px; align-items:start;}
.uv-spalten3 > div{display:flex; flex-direction:column; gap:16px; min-width:0;}
.uv-spalten3 > .uv-spalten3-rest:empty{display:none;}
.uv-spalten3 > .uv-spalten3-rest > div:empty{display:none;}
.uv-spalten3 > .uv-spalten3-rest > :only-child{grid-column:1 / -1;}
.uv-einst-zeile{display:flex; gap:16px; margin:0 var(--pad-x) 8px; padding:14px 16px; border-radius:var(--v4-r-gross);
  background:var(--st-still); align-items:center; flex-wrap:wrap;}
.uv-einst-zeile:first-of-type{margin-top:4px;}
.uv-einst-zeile .titel{font-size:14.5px; font-weight:600;}
.uv-einst-zeile .text{font-size:12.5px; color:var(--st-dim); margin-top:2px; line-height:1.45;}
.uv-einst-zeile .seg{flex-wrap:wrap; overflow-x:visible; border-radius:var(--v4-r-gross); max-width:100%;}
.uv-einst-zeile .seg button{white-space:normal;}
.uv-pw{gap:8px; margin:0 0 14px;}
.uv-pw-kopf{display:flex; align-items:center; gap:10px;}
.uv-pw-kopf > div{flex:1;} .uv-pw-kopf b{display:block; font-size:24px; font-weight:650; letter-spacing:-.02em;}
.uv-pw-tag{flex-direction:row; align-items:center; gap:14px; padding:12px 16px; border:0; text-align:left; font-family:inherit;
  cursor:pointer; width:100%; flex-wrap:wrap;}
.uv-pw-tag .datum{width:36px; text-align:center;} .uv-pw-tag .datum small{display:block; font-size:12px; color:var(--st-dim);}
.uv-pw-tag .datum b{display:block; font-size:19px; font-weight:650; font-variant-numeric:tabular-nums;}
.uv-pw-tag.heute{outline:2px solid var(--st-text); outline-offset:-2px;}
.uv-pw-tag .uv-pill.fest{background:var(--st-still); color:var(--st-text); white-space:normal; max-width:100%; width:auto; line-height:1.35;}
.uv-pw-tag .uv-pill.fest::before{display:none;}
/* Deckender Rückfall ohne color-mix() (z. B. Safari < 16.2): hebt die Dienstpille auf der Tageskarte ab. */
.uv-pw-dienst{padding:6px 12px; border-radius:var(--v4-r-pille); font-size:13px; font-weight:650;
  background:var(--st-still);}
@supports (color: color-mix(in srgb, red 50%, blue)){
  .uv-pw-dienst{background:color-mix(in srgb, var(--f) 18%, var(--st-kachel));}
}

@media (max-width: 1440px){
  .uv-spalten3{grid-template-columns:repeat(2, minmax(0, 1fr));}
  .uv-spalten3 > .uv-spalten3-rest{grid-column:1 / -1; display:grid; grid-template-columns:repeat(auto-fit, minmax(min(100%, 420px), 1fr)); gap:16px; align-items:start;}
  .uv-spalten3 > .uv-spalten3-rest > div:empty{display:none;}
  .uv-spalten3 > .uv-spalten3-rest:has(> :only-child){grid-template-columns:minmax(0, 1fr);}
}
@media (max-width: 1180px){
  .uv-6{grid-template-columns:repeat(3, minmax(0, 1fr));}
  .uv-spalten3{grid-template-columns:repeat(2, minmax(0, 1fr));}
  .handbuchraster.uv-hbraster{grid-template-columns:minmax(0, 1fr) minmax(0, 1.25fr);}
  .uv-daten{grid-template-columns:minmax(0, 1fr);}
  .uv-pruef, .uv-sp{grid-template-columns:repeat(2, minmax(0, 1fr));}
  .uv-pruef .uv-befunde{grid-column:auto; grid-row:auto;}
  .uv-4{grid-template-columns:repeat(2, minmax(0, 1fr));}
}
@media (max-width: 760px){
  .uv-6{grid-template-columns:repeat(2, minmax(0, 1fr));}
  .uv-ueb-felder{grid-template-columns:minmax(0, 1fr); padding:16px;}
  .uv-ueb-felder > :nth-child(2), .uv-ueb-felder > :nth-child(3){grid-column:1 / -1;}
  .uv-3, .uv-4, .uv-pruef, .uv-sp, .uv-2-1{grid-template-columns:minmax(0, 1fr);}
  .uv-k{padding:18px;}
  .uv-zahl.gross{font-size:44px;}
  .uv-saeulen{gap:6px;}
  .uv-werte{grid-template-columns:repeat(3, minmax(0, 1fr)); gap:6px;}
  .uv-zelle{height:38px;}
  .uv-alles{min-height:0;}
  .uv-spalten3{grid-template-columns:minmax(0, 1fr);}
  .uv-spalten3 > .uv-spalten3-rest{grid-template-columns:minmax(0, 1fr);}
  .uv-hb{grid-template-columns:repeat(2, minmax(0, 1fr)); gap:10px;}
  .uv-hb-kachel{min-height:0;}
  .handbuchraster.uv-hbraster{grid-template-columns:minmax(0, 1fr);}
  /* W9-B10: am Telefon schmalere Tagesspalte und Spur (mehr Bänder ohne Wischen); die Tagesspalte bleibt fixiert (sticky). */
  .uv-za-achse, .uv-za-tag{grid-template-columns:40px minmax(520px, 1fr); gap:8px;}
  .uv-za-tag .datum b{font-size:16px;}
}
`;
