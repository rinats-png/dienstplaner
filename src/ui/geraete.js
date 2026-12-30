/* WP-21 Smartphone/Tablet fuer alle Rollen, Teil 1: die Zahlen und Stilregeln, an denen sich die Geraetematrix misst.
   Reine Daten und Zeichenketten ohne Browserbezug; die Matrix steht in docs/acc45/WP-21-GERAETEMATRIX.md, die Messung in
   pruefungen/browser/geraete-wp21.mjs, die Vertragspruefung in pruefungen/geraete-wp21.test.js. */
import { C } from "../farben.js";

/** Pruefviewports der Geraetematrix (Breite x Hoehe in CSS-px). Hochformat-Telefone plus Tablet hoch und quer. */
export const GERAETE_VIEWPORTS = Object.freeze([
  Object.freeze({ id: "360x740", w: 360, h: 740, art: "telefon" }),
  Object.freeze({ id: "390x844", w: 390, h: 844, art: "telefon" }),
  Object.freeze({ id: "430x932", w: 430, h: 932, art: "telefon" }),
  Object.freeze({ id: "768x1024", w: 768, h: 1024, art: "tablet" }),
  Object.freeze({ id: "1024x768", w: 1024, h: 768, art: "tablet" }),
]);

/** Querformat der Telefone (WP-21 Teil 2): dieselben Geraete um 90 Grad gedreht. Hoehe 360 bis 430 px, Tastatur und Leiste unten nehmen davon viel weg. */
export const GERAETE_VIEWPORTS_QUER = Object.freeze([
  Object.freeze({ id: "740x360", w: 740, h: 360, art: "telefon-quer" }),
  Object.freeze({ id: "844x390", w: 844, h: 390, art: "telefon-quer" }),
  Object.freeze({ id: "932x430", w: 932, h: 430, art: "telefon-quer" }),
]);

/** Die Umbruchpunkte der Oberflaeche (max-width, CSS-px). Sie stehen in src/App.jsx (bauStyles) und werden hier nur benannt. */
export const UMBRUCH = Object.freeze({ telefon: 560, schmal: 820, seitenleiste: 1024 });

/** WCAG 2.5.8 (Stufe AA): kleinste Zielgroesse in CSS-px, sofern die Ausnahme "Abstand" nicht greift. */
export const ZIEL_MINDEST = 24;

/** Beschriftung der Abdunkelung hinter der geoeffneten Seitenleiste (nur Telefon und Tablet). */
export const SEITENLEISTE_SCHLIESSEN = "Navigation schließen";

/** Ansichten (Kennungen aus src/app/navigation.js), die auf dem Telefon und schmalen Tablets ohne den Hinweis
 *  „Für Tablet und Rechner ausgelegt“ erscheinen. Eine Ansicht kommt nur hinein, wenn ihre Kernaufgaben mit
 *  pruefungen/browser/geraete-wp21-ablaeufe.mjs an allen acht Viewports bestanden haben; der Beleg steht in
 *  docs/acc45/WP-21-GERAETEMATRIX.md, Abschnitt 9 (ein Test prüft, dass jede Kennung dort steht). */
export const TELEFON_ANSICHTEN = Object.freeze(["meine", "plan", "antraege", "lage", "hilfe", "rechtliches", "boerse", "pruef",
  /* WP-21 Teil 6 (Abschnitt 12 der Matrix): Schichtverantwortung und Beschäftigte, Planung und Leitung im Alltag, übrige */
  "uebergabe", "zeitachse", "einsatz", "jahr", "bereitschaft", "notrufe", "offene", "aushang", "wuensche", "selbstplan", "sonder", "planstand",
  "untergrenzen", "belastung", "mittel", "buch", "einstellungen", "quals", "nachweise",
  "personal", "kompetenzen", "einarbeitung", "verteilung", "abrechnung", "dienste", "datenschutz", "mitnahme", "nachweis", "belastbarkeit",
  "start", "ablauf", "handbuch", "folge", "lenkzeiten", "brauswertung",
  /* WP-21 Teil 7 (Abschnitt 12.7 der Matrix): Betrieb und die drei Ansichten der Branchenmodule */
  "betrieb", "module", "modulplan", "brmodule", "einrichtung"]);
/** Dasselbe für die Betreiberkonsole (eigene Kennungen). */
export const TELEFON_ANSICHTEN_BETREIBER = Object.freeze(["mandanten", "neu", "rechnungen", "zweifaktor",
  /* WP-21 Teil 8 (Abschnitt 12.8 der Matrix): die übrigen acht Ansichten der Betreiberkonsole */
  "selbststarts", "demos", "adressen", "tarife", "rechner", "grosskunden", "rabatte", "einrichtungszugriff", "pakete", "meldungen", "sicherungen", "datenschutzbetreiber", "loeschbuch", "rueckmeldungen", "dienstmodelle", "kikosten"]);
/** Zeigt die Ansicht ohne den Hinweis „Für Tablet und Rechner ausgelegt“? */
export function telefonTauglich(ansicht, istBetreiber) {
  return (istBetreiber ? TELEFON_ANSICHTEN_BETREIBER : TELEFON_ANSICHTEN).includes(ansicht);
}

/** Kennung der Seitenleiste (aria-controls der Menütaste). */
export const SEITENLEISTE_ID = "seitenleiste";

/**
 * Fokusführung der Seitenleiste auf Telefon und Tablet (WP-21 Teil 2). Beim Öffnen springt der Fokus auf den aktuellen
 * Eintrag (die Menütaste liegt dann unter der Leiste; wer mit Tab weitergeht, landete sonst im Inhalt hinter der Abdunkelung).
 * Beim Schließen kehrt er zur Menütaste zurück, sofern er in der Leiste lag oder verloren war (Escape, Abdunkelung, Auswahl
 * eines Eintrags). Liegt der Fokus schon im Inhalt, bleibt er dort. `dok` ist document (oder ein Ersatz im Test).
 * @returns {"hinein"|"zurueck"|"nichts"}
 */
export function seitenleisteFokus(dok, offen, warOffen) {
  const leiste = `#${SEITENLEISTE_ID}`;
  if (offen) {
    const ziel = dok.querySelector(`${leiste} .slink[aria-current="page"]`) || dok.querySelector(`${leiste} .slink`);
    if (ziel) { ziel.focus(); return "hinein"; }
    return "nichts";
  }
  if (!warOffen) return "nichts";
  const a = dok.activeElement;
  const verloren = !a || a === dok.body || a === dok.documentElement;
  const inLeiste = !!a && typeof a.closest === "function" && !!a.closest(leiste);
  if (verloren || inLeiste) {
    const taste = dok.querySelector(".kopf-menue");
    if (taste) { taste.focus(); return "zurueck"; }
  }
  return "nichts";
}

/** Braucht ein Bereich mit eigenem Querscroll den Hinweis und die Tastaturerreichbarkeit? Ein Pixel Toleranz fuer Rundung. */
export function scrollHinweisNoetig(scrollBreite, sichtbareBreite) {
  const s = Number(scrollBreite), k = Number(sichtbareBreite);
  if (!Number.isFinite(s) || !Number.isFinite(k)) return false;
  return s > k + 1;
}

/** Stilregeln der Geraetematrix; bauStyles() in src/App.jsx haengt sie an. */
export function geraeteStil() {
  return `
/* WP-21: breite Tabellen und Raster behalten ihren eigenen Querscroll (Reflow, WCAG 1.4.10, laesst Datentabellen zu),
   aber der Bereich ist dann per Tastatur erreichbar (Fokusrahmen), benannt (Region) und der Hinweis darunter nennt das Wischen
   (der Hinweis erscheint nur auf Telefon und Tablet; die Rechneransicht bleibt unveraendert). */
.scrollbereich{overflow-x:auto; border-radius:inherit; max-width:100%; -webkit-overflow-scrolling:touch; overscroll-behavior-x:contain;}
.scrollbereich:focus-visible{outline:2px solid ${C.accent}; outline-offset:-2px; border-radius:4px;}
.scrollhinweis{display:none; font-size:12.5px; line-height:1.4; color:${C.dim}; padding:6px 14px 8px; border-top:1px solid ${C.lineSoft};}

/* WP-21: Seitenleiste auf Telefon und Tablet.
   Zugeklappt ist sie nicht nur aus dem Bild geschoben, sondern auch aus Tastaturreihenfolge und Vorlesesoftware genommen
   (sonst landet der Fokus in unsichtbaren Eintraegen). Offen steht dahinter eine Abdunkelung, die beim Antippen schliesst;
   die Menuetaste selbst liegt unter der Leiste und war bisher nicht mehr erreichbar. */
@media (max-width: ${UMBRUCH.seitenleiste}px){
  .seitenleiste{visibility:hidden; transition:transform .24s cubic-bezier(.4,0,.2,1), visibility 0s linear .24s;}
  .seitenleiste.offen{visibility:visible; transition-delay:0s;}
  /* V4-2d (WCAG 2.4.3, Fokus beim Oeffnen): Bei "Bewegung reduzieren" setzt App.jsx global transition-duration:.01ms !important.
     Die Kinder der Leiste (.marke, .snav, .sfuss) haben die Vorgabe transition-property:all; damit wurde der geerbte Wechsel
     hidden -> visible zu einem Uebergang. Beim focus() in seitenleisteFokus() stand er noch am Anfang, der Eintrag erbte
     "hidden", der Browser verwarf den Fokus (er blieb auf der Menuetaste). Offen daher ohne Uebergang in Leiste und Inhalt;
     sichtbar gleich (0,01 ms gegen 0 ms). Das Zuklappen bleibt unveraendert. */
  @media (prefers-reduced-motion: reduce){ .seitenleiste.offen, .seitenleiste.offen *{transition:none !important;} }
  .seiten-abdunkelung{position:fixed; inset:0; z-index:39; border:0; padding:0; margin:0; cursor:pointer;
    background:var(--c-ueberlagerung);}
  .scrollhinweis{display:block;}
}
@media (min-width: ${UMBRUCH.seitenleiste + 1}px){ .seiten-abdunkelung{display:none !important;} }

/* WP-21 Teil 2: Schaltflaechen im Meldungsstreifen (Rueckgaengig) waren 75x16 px gross (gemessen); jetzt mindestens 24 px,
   auf Telefon und Tablet 36 px. Der Streifen selbst und sein Platz bleiben unveraendert. */
.toast button{min-height:24px; min-width:24px; padding:4px 8px;}
@media (max-width: ${UMBRUCH.seitenleiste}px){ .toast button{min-height:36px; padding:6px 10px;} }

/* WP-21 Teil 2: Schnellfilter in "Mein Plan" (Telefon) umbrechen statt innen zu scrollen: 475 px in 324 px breitem Bereich liess
   den fuenften Filter hinter dem Rand verschwinden. Reflow nach WCAG 1.4.10; ab ${UMBRUCH.telefon + 1} px passt die Reihe in eine Zeile. */
@media (max-width: ${UMBRUCH.telefon}px){ .reiterreihe-umbruch{flex-wrap:wrap; overflow-x:visible;} }

/* WP-21 Teil 2: Schalter (Ein/Aus) waren 40x23 px gross (gemessen im Monatsplan bei 932x430); auf Telefon und Tablet 24 px hoch; seit Zwischenabnahme B-3 in jeder Breite (WCAG 2.5.8, 24 px). */
.schalter{height:24px;} .schalter i{top:3px;}

/* WP-21: Auswahlkaestchen in Listen (Sammelentscheidung ueber Antraege) waren 15 px gross; auf Telefon und Tablet mindestens ZIEL_MINDEST. */
@media (max-width: ${UMBRUCH.seitenleiste}px){ .ziel-haken{width:${ZIEL_MINDEST}px !important; height:${ZIEL_MINDEST}px !important;} }

/* WP-21 Teil 6 (Telefonfreigabe weiterer Ansichten): gemeinsame Regeln, die die Ansichten bis 820 px ohne Querscrollen und mit Daumenzielen bedienbar machen.
   Umschaltgruppen (.seg) brechen um statt innen zu scrollen (eine abgeschnittene Reihe versteckt Optionen, WCAG 1.4.10);
   Auswahl- und Eingabefelder, Filterchips und kleine Knoepfe sind auf dem Telefon mindestens 40 bis 44 px hoch (Daumen; WCAG 2.5.8 verlangt 24 px);
   Auswahlkaestchen und Auswahlpunkte in der Ansicht mindestens ZIEL_MINDEST. */
/* Zeitachse der Woche: die Karte liegt im benannten Scrollbereich und ist so breit wie ihr Inhalt (Datumsspalte klebt links). */
.scrollbereich > .uv-za{overflow:visible; min-width:max-content;}
@media (max-width: ${UMBRUCH.schmal}px){
  .seg{flex-wrap:wrap; overflow-x:visible;}
  /* Adressänderungen (Betreiberkonsole): eine Adresse ohne Trennstelle verbreiterte die Seite; die rechte Spalte umbricht überall. */
  main div[style*="text-align: right"][style*="min-width: 0"]{overflow-wrap:anywhere;}
  /* Untergrenzen-Raster (Pruefung, Lagebild): die Namensspalte nahm bei langen Dienstnamen fast die ganze Breite, die Tageszellen wurden 12 px breit. */
  .uv-raster{grid-template-columns:minmax(40px, 15%) repeat(7, minmax(0, 1fr)) !important; gap:4px !important;}
}
@media (max-width: ${UMBRUCH.seitenleiste}px){
  main input[type="checkbox"], main input[type="radio"], [role=dialog] input[type="checkbox"], [role=dialog] input[type="radio"]{width:${ZIEL_MINDEST}px; height:${ZIEL_MINDEST}px; flex:none;}
  main summary, [role=dialog] summary{min-height:32px; box-sizing:border-box; padding-top:6px; padding-bottom:6px; cursor:pointer;}
}
@media (max-width: ${UMBRUCH.telefon}px){
  main .chip, main .uv-pill, main .uv-knopf.klein, main .st-bereich-knopf{min-height:40px;}
  main .st-pfeil{min-width:44px; min-height:44px;}
  main .inp, main .sel{min-height:44px !important;}
  main select, main textarea, main input:not([type="checkbox"]):not([type="radio"]):not([type="range"]):not([type="hidden"]){min-height:44px;}
  main .uv-welle-wahl button{min-height:40px;}
  main button[aria-label^="Als erledigt markieren"], main button[aria-label^="Als ungelesen markieren"]{width:40px !important; height:40px !important;}
  /* WP-21 Teil 8 (Betreiberkonsole): Einzelschritte der Ringregler im Rechner (34 px, Inline-Stil) die E-Mail-Adresse in der Liste der Selbststarts (16 px hoch) und die Zusammenfassungen (32 px) auf Daumengröße. */
  main button[aria-label$=" erhöhen"], main button[aria-label$=" verringern"]{width:44px !important; height:44px !important;}
  main a[href^="mailto:"][style*="display: inline-block"]{display:inline-flex; align-items:center; min-height:44px; box-sizing:border-box;}
  main summary{min-height:44px; padding-top:13px; padding-bottom:13px;}
  /* Personaleinsatz: je Person eine Karte mit dem Monat als Kalender (sieben Spalten) statt 31 Spalten neben der Namensspalte. */
  table.einsatz-stapel, table.einsatz-stapel tbody, table.einsatz-stapel tr{display:block; min-width:0 !important; width:100%;}
  table.einsatz-stapel thead{position:absolute; width:1px; height:1px; overflow:hidden; clip:rect(0 0 0 0);}
  table.einsatz-stapel tr{display:flex; flex-wrap:wrap; padding:6px 4px 10px; border-bottom:1px solid ${C.line};}
  table.einsatz-stapel td{display:block; border-bottom:0 !important; border-left:0 !important;}
  table.einsatz-stapel td.einsatz-name{position:static !important; flex:0 0 100%; min-height:44px; box-sizing:border-box; padding:8px 10px 6px !important;}
  table.einsatz-stapel td.einsatz-tag:nth-child(2){margin-left:calc(14.2857% * var(--einsatz-versatz, 0));}
  table.einsatz-stapel td.einsatz-tag{flex:0 0 14.2857%; box-sizing:border-box; min-width:44px; min-height:52px; padding:2px 0 !important; text-align:center;}
  table.einsatz-stapel td.einsatz-tag::before{content:attr(data-tag); display:block; white-space:pre-line; font-size:11px; line-height:1.15; color:${C.dim}; margin-bottom:3px;}
  table.einsatz-stapel td.einsatz-summe{flex:0 0 100%; padding:8px 10px 0 !important; white-space:normal !important;}
}

/* WP-21 Teil 7 (Betrieb am Telefon): Die Matrix "Rollen und Rechte" (780 px breit) wird bis 820 px zur Karte je Recht: Bezeichnung oben, darunter die fuenf Rollen als
   Schalter mit Kurzname (44 px); die Kopfzeile bleibt als Legende mit der Zahl der Rechte je Rolle. Die Kurznamen (OL, PL, SP, MA, BR) stehen in ROLLEN (src/lib/rollen.js)
   in der Reihenfolge der Spalten. Startsalden und Vorschau des Jahreswechsel stehen bis 480 px als gestapelte Zeilen (raster-stapel) ohne eigenen Scrollbereich. */
@media (max-width: ${UMBRUCH.schmal}px){
${(() => { const M = '.scrollbereich > table[style*="min-width: 780px"]:has(button[aria-pressed])'; return [
  `${M}{min-width:0 !important; display:block; margin-top:8px !important;}`,
  `${M} thead, ${M} tbody{display:block;}`,
  `${M} tbody tr{display:block;}`,
  `${M} thead tr, ${M} tbody tr.row{display:grid; grid-template-columns:repeat(5, minmax(0, 1fr)); gap:2px 4px; padding:8px;}`,
  `${M} tbody tr.row{padding:10px 8px 12px; border-bottom:1px solid ${C.line};}`,
  `${M} th, ${M} td{display:block; min-width:0 !important; padding:0 !important; border-bottom:0 !important;}`,
  `${M} th:first-child{position:absolute; width:1px; height:1px; overflow:hidden; clip:rect(0 0 0 0);}`,
  `${M} tbody td:first-child{grid-column:1 / -1; padding:2px 6px 8px !important;}`,
  `${M} tbody td[colspan]{padding:13px 6px 6px !important;}`,
  `${M} tbody td:not(:first-child){display:flex; flex-direction:column; align-items:center; gap:4px;}`,
  `${M} tbody td:not(:first-child)::before{font-size:11.5px; font-weight:600; letter-spacing:.04em; color:${C.dim};}`,
  ...["OL", "PL", "SP", "MA", "BR"].map((k, i) => `${M} tbody td:nth-child(${i + 2})::before{content:"${k}";}`),
  `${M} button{width:44px !important; height:44px !important;}`,
].join("\n"); })()}
}
@media (max-width: ${UMBRUCH.schmal}px){
  /* Schrittleiste des Mandantenassistenten (724 px): umbrechen statt innen zu scrollen; die Verbindungslinien entfallen, wenn die Schritte untereinander stehen. */
  .reiterreihe:has(> div > span[style*="height: 1.5px"]){flex-wrap:wrap; overflow-x:visible;}
  .reiterreihe > div > span[style*="height: 1.5px"]{display:none;}
}
@media (max-width: 480px){
  table.raster-stapel td[colspan]::before{content:none;}
  .tabellenbereich{max-height:none !important; overflow-y:visible !important;}
}

/* WP-19.13 (Befund B2): Schaltflaechen, Auswahl- und Eingabefelder und Auswahlkaestchen der Branchenmodule (src/module/kern.jsx) waren
   unformatierte Standardelemente (Browservorgabe unter 24 px). Jetzt in jeder Breite mindestens ZIEL_MINDEST (WCAG 2.5.8). */
[aria-label="Branchenmodule"] button{min-height:${ZIEL_MINDEST}px; min-width:${ZIEL_MINDEST}px;}
[aria-label="Branchenmodule"] select, [aria-label="Branchenmodule"] textarea, [aria-label="Branchenmodule"] input:not([type="checkbox"]){min-height:${ZIEL_MINDEST}px;}
[aria-label="Branchenmodule"] input[type="checkbox"]{width:${ZIEL_MINDEST}px; height:${ZIEL_MINDEST}px;}
`;
}
