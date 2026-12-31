import {
  V4_FARBEN, V4_GLAS, V4_VERLAUF, V4_SCHATTEN, V4_UEBERLAGERUNG, V4_RADIEN, V4_RADIUS_KACHEL, V4_RADIUS_MIKRO, V4_ABSTAND,
  V4_SCHRIFT, V4_FOKUS, V4_BEWEGUNG, V4_BREAKPOINTS, V4_CRYSTAL, V4_GLASFORM, V4_MODI,
} from "./tokens.js";

/* ==========================================================================
   V4 GLASS — CSS aus den Tokens

   Zwei Teile: die Variablen (--v4-…) je Erscheinungsbild und die Klassen der
   Basiskomponenten (.v4-karte, .v4-knopf, .v4-feld, .v4-dialog, .v4-hinweis).

   Auswahl des Erscheinungsbildes:
     html[data-v4-thema="dunkel"|"hell"]  — ausdrückliche Wahl (thema.js)
     ohne Attribut                        — prefers-color-scheme, sonst hell
   ========================================================================== */

const kebab = (s) => s.replace(/[A-Z]/g, (x) => `-${x.toLowerCase()}`);

/* Crystal-Gerüst: Schrift Geist (SIL OFL 1.1, selbst gehostet, src/crystal15/Geist.woff2, Lizenztext daneben). Die Datei
   kommt über new URL(…, import.meta.url): Vite legt sie mit Hashnamen in assets/ ab (font-src 'self', keine Netzanfrage);
   unter node/vitest ist es die Dateiadresse (nur Text). Die Familie steht erst mit dem Wertwechsel in V4_SCHRIFT. */
const GEIST_ADRESSE = new URL("../crystal15/Geist.woff2", import.meta.url).href;
export const v4SchriftStil = () =>
  `@font-face{font-family:"Geist";font-style:normal;font-weight:100 900;font-display:swap;src:url("${GEIST_ADRESSE}") format("woff2");}`;

/** Crystal-Variablen --c15-… eines Erscheinungsbildes (Schlüssel von V4_CRYSTAL in kebab-case; Stützpunktliste ausgenommen). */
const crystalVariablen = (thema) => Object.entries(V4_CRYSTAL[thema])
  .filter(([k]) => k !== "grundStuetzen")
  .map(([k, w]) => `--c15-${kebab(k)}:${w};`).join("");

const farbVariablen = (thema) => {
  const f = V4_FARBEN[thema];
  const v = V4_VERLAUF[thema];
  const g = V4_GLAS[thema];
  const s = V4_SCHATTEN[thema];
  const zeilen = Object.entries(f).map(([k, w]) => `--v4-${kebab(k)}:${w};`);
  zeilen.push(`--v4-glas:${g.flaeche};--v4-glas-rand:${g.rand};--v4-glas-grund:${g.grund};`);
  zeilen.push(`--v4-verlauf-a:${v.a};--v4-verlauf-b:${v.b};--v4-verlauf-c:${v.c};`);
  zeilen.push(`--v4-schatten:${s.karte};--v4-schatten-blatt:${s.blatt};`);
  zeilen.push(`--v4-ueberlagerung:${V4_UEBERLAGERUNG[thema]};`);
  zeilen.push(crystalVariablen(thema));
  return zeilen.join("");
};

/** Radiusstufen als --v4-r-…. V4-3a: auch im Grundstil der Anwendung (App.jsx :root), damit Querschnittsklassen
 *  sie vor dem ersten themaSetzen (ohne data-v4-app) und auf der Fehlerseite lesen können. */
export const v4RadienVariablen = () => Object.entries(V4_RADIEN).map(([k, w]) => `--v4-r-${k}:${w};`).join("")
  + `--v4-r-kachel:${V4_RADIUS_KACHEL};--v4-r-mikro:${V4_RADIUS_MIKRO};`;

const festeVariablen = () => {
  const z = [`--v4-glas-blur:${V4_GLAS.weichzeichner};`, v4RadienVariablen()];
  for (const [k, w] of Object.entries(V4_ABSTAND)) z.push(`--v4-abstand-${k}:${w};`);
  z.push(`--v4-schrift:${V4_SCHRIFT.familie};`);
  for (const k of ["klein", "text", "gross", "titel", "anzeige"])
    z.push(`--v4-schrift-${k}:${V4_SCHRIFT[k][0]};--v4-zeile-${k}:${V4_SCHRIFT[k][1]};`);
  z.push(`--v4-fokus-breite:${V4_FOKUS.breite};--v4-fokus-abstand:${V4_FOKUS.abstand};--v4-ziel:${V4_FOKUS.ziel};`);
  z.push(`--c15-filter:blur(${V4_GLAS.weichzeichner}) saturate(${V4_GLASFORM.saettigung});--c15-radius:${V4_RADIUS_KACHEL};`
    + `--c15-radius-klein:${V4_RADIEN.mittel};--c15-kantenbreite:${V4_GLASFORM.kantenbreite};`);
  z.push(`--v4-kurz:${V4_BEWEGUNG.kurz};--v4-mittel:${V4_BEWEGUNG.mittel};--v4-kurve:${V4_BEWEGUNG.kurve};`);
  for (const [k, w] of Object.entries(V4_BREAKPOINTS)) z.push(`--v4-bp-${k}:${w}px;`);
  return z.join("");
};

/* Modi (V4_MODI, Stufe c): Überlagerungen der Variablen. Kein Wert steht hier, alle kommen aus tokens.js.
   Spezifität: Die Modusregeln stehen nach den Palettenregeln und haben dieselbe oder eine höhere Spezifität, damit sie
   die Palette überschreiben (Einstieg: :root:not([data-v4-thema="…"]) (0,2,0); App: :root[data-v4-app][data-thema] (0,3,0)). */
const eigenschaften = (vorsatz, objekt) => Object.entries(objekt).map(([k, w]) => `--${vorsatz}-${kebab(k)}:${w};`).join("");
const kontrastVariablen = (thema) => {
  const m = V4_MODI.kontrast;
  return eigenschaften("v4", m.farben[thema]) + eigenschaften("c15", m.crystal)
    + `--v4-glas:${m.glas.flaeche};--v4-glas-rand:${m.glas.rand};--v4-glas-grund:${m.glas.grund};--v4-glas-blur:${m.glas.weichzeichner};`
    + `--v4-fokus-breite:${m.fokusBreite};`;
};
const transparenzVariablen = () => {
  const m = V4_MODI.transparenz;
  return eigenschaften("c15", m.crystal) + `--v4-glas:${m.glas.flaeche};--v4-glas-blur:${m.glas.weichzeichner};`;
};
const glasIntensitaetVariablen = (stufe, thema) => {
  const m = V4_MODI.glasIntensitaet[stufe];
  return eigenschaften("c15", m.crystal[thema])
    + `--v4-glas:${m.glas[thema].flaeche};--v4-glas-blur:${m.glas.weichzeichner};`;
};
const dichteVariablen = () => Object.entries(V4_MODI.dicht.abstand).map(([k, w]) => `--v4-abstand-${k}:${w};`).join("")
  + `--v4-ziel:${V4_MODI.dicht.ziel};`;
const bewegungVariablen = () => eigenschaften("v4", V4_MODI.bewegung);

/** CSS der Modi. app = true: Anwendung (data-v4-app, Klassen .sw-root.feldmodus/.dicht, html.weniger-bewegung);
 *  sonst Einstiegsseiten (nur Systemmodi und html.weniger-bewegung). */
export const v4ModiStil = (app = false) => {
  const wurzel = app ? ":root[data-v4-app][data-thema]" : ':root:not([data-v4-thema="hell"]), :root:not([data-v4-thema="dunkel"])';
  const themen = (th) => `:root[data-v4-app][data-thema="${th}"]`;   // nur in der Anwendung
  const z = [];
  // Glasintensität (dezent/intensiv) steht ZWINGEND vor allen Barrierefreiheitsmodi und nutzt :where(...),
  // damit die Spezifität gleich der Basispalette bleibt und reduzierte Transparenz, Kontrastfarben, prefers-contrast
  // und .feldmodus IMMER gewinnen.
  for (const stufe of ["dezent", "intensiv"]) {
    if (app) {
      for (const th of ["hell", "dunkel"]) {
        z.push(`${themen(th)}:where([data-c15-glas="${stufe}"]){${glasIntensitaetVariablen(stufe, th)}}`);
      }
    } else {
      z.push(`:root:where([data-c15-glas="${stufe}"]){${glasIntensitaetVariablen(stufe, "hell")}}`);
      z.push(`:root[data-v4-thema="hell"]:where([data-c15-glas="${stufe}"]){${glasIntensitaetVariablen(stufe, "hell")}}`);
      z.push(`@media (prefers-color-scheme: dark){:root:not([data-v4-thema="hell"]):where([data-c15-glas="${stufe}"]){${glasIntensitaetVariablen(stufe, "dunkel")}}}`);
      z.push(`:root[data-v4-thema="dunkel"]:where([data-c15-glas="${stufe}"]){${glasIntensitaetVariablen(stufe, "dunkel")}}`);
    }
  }
  // Reduzierte Transparenz (System) und Windows-Kontrastfarben: opake Flächen
  z.push(`@media (prefers-reduced-transparency: reduce), (forced-colors: active){${wurzel}{${transparenzVariablen()}}}`);
  // Systemkontrast je Palette; im Einstieg folgt die Palette der Systemwahl, wenn kein Attribut gesetzt ist
  if (app) {
    z.push(`@media (prefers-contrast: more){${themen("hell")}{${kontrastVariablen("hell")}}${themen("dunkel")}{${kontrastVariablen("dunkel")}}}`);
    for (const th of ["hell", "dunkel"]) z.push(`${themen(th)} .sw-root.feldmodus{${kontrastVariablen(th)}}`);
    z.push(`:root[data-v4-app] .sw-root.dicht{${dichteVariablen()}}`);
    z.push(`:root[data-v4-app].weniger-bewegung{${bewegungVariablen()}}`);
    z.push(`@media (prefers-reduced-motion: reduce){:root[data-v4-app]{${bewegungVariablen()}}}`);
  } else {
    z.push(`@media (prefers-contrast: more){:root{${kontrastVariablen("hell")}}`
      + `:root[data-v4-thema="hell"]{${kontrastVariablen("hell")}}:root[data-v4-thema="dunkel"]{${kontrastVariablen("dunkel")}}}`);
    z.push(`@media (prefers-contrast: more){@media (prefers-color-scheme: dark){:root:not([data-v4-thema="hell"]){${kontrastVariablen("dunkel")}}}}`);
    z.push(`:root.weniger-bewegung{${bewegungVariablen()}}`);
    z.push(`@media (prefers-reduced-motion: reduce){:root{${bewegungVariablen()}}}`);
  }
  return z.join("\n");
};

export const v4Variablen = () => `${v4SchriftStil()}
:root{${festeVariablen()}${farbVariablen("hell")}color-scheme:light;}
@media (prefers-color-scheme: dark){
  :root:not([data-v4-thema="hell"]){${farbVariablen("dunkel")}color-scheme:dark;}
}
:root[data-v4-thema="dunkel"]{${farbVariablen("dunkel")}color-scheme:dark;}
:root[data-v4-thema="hell"]{${farbVariablen("hell")}color-scheme:light;}
@media print{
  :root,:root[data-v4-thema="dunkel"]{${farbVariablen("hell")}color-scheme:light !important;}
}
${v4ModiStil(false)}
`;

/* V4-2b: Variablen der Anwendung. Die App-Schicht (app-stil.js, html[data-v4-app]) liest nur var(--v4-…).
   Der Einstiegsstil (<style id="v4-stil">) fehlt nach Neuladen mit Sitzung und folgt dem System bzw.
   data-v4-thema. Darum bringt der App-Stil die Variablen selbst mit, gebunden an data-thema der Anwendung.
   Spezifität (0,3,0) liegt über allen Regeln des Einstiegsstils, auch wenn dieser noch eingehängt ist. */
export const v4AppVariablen = () => `${v4SchriftStil()}
:root[data-v4-app]{${festeVariablen()}}
:root[data-v4-app][data-thema="hell"]{${farbVariablen("hell")}}
:root[data-v4-app][data-thema="dunkel"]{${farbVariablen("dunkel")}}
@media print{
  :root[data-v4-app],:root[data-v4-app][data-thema="dunkel"]{${farbVariablen("hell")}color-scheme:light !important;}
}
${v4ModiStil(true)}
`;

export const v4Komponenten = () => `
/* Fokus: überall sichtbar, nie nur Farbe — Ring mit Abstand */
html[data-v4-aktiv] :focus-visible,
.v4-karte :focus-visible, .v4-dialog :focus-visible{
  outline:var(--v4-fokus-breite) solid var(--v4-focus); outline-offset:var(--v4-fokus-abstand);
  box-shadow:0 0 0 var(--v4-fokus-abstand) var(--v4-focus-innen);}
/* Zweiter Ring (DS-F1 A): Der Fokus ist ein eigener Ton (blau, nie Amber/Kupfer) und trägt innen einen zweiten Ring in
   --v4-focus-innen; auf Akzent-, Glas- und dunklen Flächen erreicht mindestens einer der beiden 3:1. */

/* Karte. Glas nur als ausdrückliche Variante, sonst opake Fläche. */
.v4-karte{background:var(--v4-flaeche); color:var(--v4-text); border:1px solid var(--v4-line);
  border-radius:var(--v4-r-kachel); box-shadow:var(--v4-schatten); padding:var(--v4-abstand-5);
  font-family:var(--v4-schrift);}
.v4-karte.v4-glas{background:var(--v4-glas); border-color:var(--v4-glas-rand);
  -webkit-backdrop-filter:blur(var(--v4-glas-blur)) saturate(140%);
  backdrop-filter:blur(var(--v4-glas-blur)) saturate(140%);}

/* Knopf: Primär trägt aufAkzent auf accent (nie Weiß auf hellem Türkis) */
.v4-knopf{display:inline-flex; align-items:center; justify-content:center; gap:var(--v4-abstand-2);
  min-height:var(--v4-ziel); padding:0 var(--v4-abstand-5); border-radius:var(--v4-r-pille);
  border:1px solid transparent; font-family:var(--v4-schrift); font-size:var(--v4-schrift-text);
  font-weight:${V4_SCHRIFT.gewicht.mittel}; cursor:pointer;
  transition:background var(--v4-kurz) var(--v4-kurve), border-color var(--v4-kurz) var(--v4-kurve);}
.v4-knopf-primaer{background:var(--v4-accent); color:var(--v4-auf-akzent);}
.v4-knopf-primaer:hover:not(:disabled){background:var(--v4-accent-hi);}
.v4-knopf-sekundaer{background:transparent; color:var(--v4-text); border-color:var(--v4-steuer);}
.v4-knopf-sekundaer:hover:not(:disabled){background:var(--v4-flaeche-still);}
.v4-knopf-leise{background:transparent; color:var(--v4-accent);}
.v4-knopf-leise:hover:not(:disabled){background:var(--v4-accent-light);}
.v4-knopf:disabled{cursor:not-allowed; background:var(--v4-flaeche-still); color:var(--v4-aus);
  border-color:var(--v4-line);}
.v4-knopf[aria-busy="true"]{cursor:progress;}

/* Eingabefeld: Rand >= 3:1, Fehler mit Text und Symbol, nie nur Farbe */
.v4-feld{display:block; font-family:var(--v4-schrift);}
.v4-feld-label{display:block; font-size:var(--v4-schrift-klein); font-weight:${V4_SCHRIFT.gewicht.mittel};
  color:var(--v4-dim); margin-bottom:var(--v4-abstand-2);}
.v4-feld-eingabe{width:100%; box-sizing:border-box; min-height:var(--v4-ziel); padding:0 var(--v4-abstand-4);
  background:var(--v4-flaeche); color:var(--v4-text); border:1px solid var(--v4-steuer);
  border-radius:var(--v4-r-mittel); font-family:inherit; font-size:var(--v4-schrift-text);}
.v4-feld-eingabe[aria-invalid="true"]{border-color:var(--v4-danger); border-width:2px;}
.v4-feld-eingabe:disabled{background:var(--v4-flaeche-still); color:var(--v4-aus);}
.v4-feld-hinweis{margin-top:var(--v4-abstand-2); font-size:var(--v4-schrift-klein); color:var(--v4-dim);}

/* Stufenhinweis am Betrag (App-Rechner, W14 M-2): klein und normal gewichtet, auch an großen, fetten Beträgen.
   Unter der Summe (Flexzeile mit Umbruch) eine eigene, volle Zeile ohne Trennpunkt. */
.preis-kennz{font-size:var(--v4-schrift-klein); font-weight:${V4_SCHRIFT.gewicht.normal};}
.preis-kennz-zeile{flex-basis:100%;}
.v4-feld-fehler{margin-top:var(--v4-abstand-2); font-size:var(--v4-schrift-klein); color:var(--v4-danger);
  display:flex; gap:var(--v4-abstand-2); align-items:flex-start;}

/* Dialog-Rahmen */
.v4-dialog-rueck{position:fixed; inset:0; z-index:100; display:flex; align-items:center;
  justify-content:center; padding:var(--v4-abstand-4); background:var(--v4-ueberlagerung);}
.v4-dialog{width:min(520px, 100%); max-height:calc(100dvh - 32px); overflow:auto; box-sizing:border-box;
  background:var(--v4-glas-grund); color:var(--v4-text); border:1px solid var(--v4-line);
  border-radius:var(--v4-r-gross); box-shadow:var(--v4-schatten-blatt); padding:var(--v4-abstand-5);
  font-family:var(--v4-schrift);}
.v4-dialog-titel{margin:0 0 var(--v4-abstand-3); font-size:var(--v4-schrift-gross); font-weight:${V4_SCHRIFT.gewicht.fett};}
@supports ((backdrop-filter: blur(1px)) or (-webkit-backdrop-filter: blur(1px))){
  .v4-dialog.v4-glas{background:var(--v4-glas); border-color:var(--v4-glas-rand);
    -webkit-backdrop-filter:blur(var(--v4-glas-blur)); backdrop-filter:blur(var(--v4-glas-blur));}
}

/* Statushinweis: Symbol + Text + Tönung; Farbe ist nie das einzige Merkmal */
.v4-hinweis{display:flex; gap:var(--v4-abstand-3); align-items:flex-start; padding:var(--v4-abstand-3) var(--v4-abstand-4);
  border-radius:var(--v4-r-mittel); border:1px solid var(--v4-line); font-family:var(--v4-schrift);
  font-size:var(--v4-schrift-text); line-height:var(--v4-zeile-text); color:var(--v4-text);}
.v4-hinweis > .v4-hinweis-symbol{flex-shrink:0; margin-top:2px;}
.v4-hinweis-info{background:var(--v4-info-light);} .v4-hinweis-info .v4-hinweis-symbol{color:var(--v4-info);}
.v4-hinweis-ok{background:var(--v4-ok-light);} .v4-hinweis-ok .v4-hinweis-symbol{color:var(--v4-ok);}
.v4-hinweis-warn{background:var(--v4-warn-light);} .v4-hinweis-warn .v4-hinweis-symbol{color:var(--v4-warn);}
.v4-hinweis-danger{background:var(--v4-danger-light);} .v4-hinweis-danger .v4-hinweis-symbol{color:var(--v4-danger);}

/* Ohne Weichzeichner oder bei reduzierter Transparenz: vollständig opak */
@media (prefers-reduced-transparency: reduce){
  .v4-karte.v4-glas, .v4-dialog.v4-glas{background:var(--v4-glas-grund);
    -webkit-backdrop-filter:none; backdrop-filter:none;}
}
@media (prefers-reduced-motion: reduce){
  .v4-knopf{transition:none;}
}

/* AB-3 (W9, WCAG 2.5.8): Die Textknöpfe der Anmeldeseite („Ich habe eine Einladung", „Mit E-Mail und Passwort
   anmelden", „Konto registrieren", „Betreiberkonsole") tragen ihre Form inline (transparent, ohne Rand). Ihre
   Trefferfläche wird hier auf mindestens 24 px gehoben, ohne main.jsx, konto.jsx oder einladungen.jsx anzufassen
   (Byte-Pins v4-3b-einstieg/querschnitt). Gilt nur im Einstieg (data-v4-aktiv) und nur für Knöpfe ohne Klasse — das
   sind dort genau die inline gestalteten; alle anderen sind ohnehin höher, min-height ändert sie nicht. Nicht über das
   style-Attribut ausgewählt: Der Browser schreibt „background: transparent“ als „background: none“ um. */
html[data-v4-aktiv] button:not([class]){min-height:24px;}
@media (pointer: coarse){
  html[data-v4-aktiv] button:not([class]){min-height:44px !important;}
}

/* W21-05: iOS-Safari-Auto-Zoom im Einstieg verhindern (z. B. ZInp in betreiber-2fa.jsx auf main.jsx, wo rahmenStil() fehlt);
   Desktop mit feinem Zeiger (> 560 px, Höhe > 500 px) bleibt unverändert. */
@media (max-width: 560px), (max-height: 500px) and (orientation: landscape), (pointer: coarse){
  html[data-v4-aktiv] :is(.inp:not([type="checkbox"]):not([type="radio"]):not([type="range"]), .sel, select, textarea, input:not([type="checkbox"]):not([type="radio"]):not([type="range"]):not([type="button"]):not([type="submit"]):not([type="reset"]):not([type="color"]):not([type="hidden"]):not([type="file"])){font-size:16px !important;}
}
`;

export const v4Stil = () => v4Variablen() + v4Komponenten();
