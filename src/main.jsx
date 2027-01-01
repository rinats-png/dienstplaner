import React, { useState, useEffect, useRef } from "react";
import { createRoot } from "react-dom/client";
const appLaden = () => import("./App.jsx");
const App = React.lazy(appLaden);
if (SP.angemeldet()) appLaden().catch(() => {});
let appVorab = SP.angemeldet();
const appVorladen = () => { if (!appVorab) { appVorab = true; appLaden().catch(() => {}); } };
import * as SP from "./speicher.js";
import { websiteEinstieg } from "./lib/website-einstieg.js";
import "./schrift.css";
import "./crystal15/index.js";
import { C, dunkelAktiv } from "./farben.js";
import { RechtFenster, RechtLeiste } from "./rechtstexte.jsx";
import { MarkenLockup } from "./marke.jsx";
import Startbild from "./startbild.jsx";
import { ANWENDUNG_URL } from "./kontakt.js";
import Ringregler from "./ringregler.jsx";
import { Icon } from "./gestalt/icons.jsx";
import { STUFEN, paketeAngebot, buchbareAuswahl, preisFuer, passendeStufe, branchenpaketeHinweis, leistungenAnzeige,
  oeffentlicherPreishinweis, TESTTAGE, preisKennzeichnung, paketBuchbar } from "./stufen.js";
import { STANDORT_BAENDER } from "./standorte.js";
import { websitePreise } from "../server/lib/preise.mjs";
import { ZweifaktorFeld, ZugangZweifaktor, anmeldeFaktorLage, fehlerNachEinrichtung } from "./betreiber-2fa.jsx";
import { CODEFELD } from "./lib/eingabefelder.js";
import { useVerlustSperre } from "./verlustweg.jsx";
import { halter as verlustHalter } from "./lib/verlustweg-halter.js";
import { v4EinstiegAnwenden, v4EinstiegVerlassen, v4ThemaGemerkt, v4SystemthemaBeobachten, v4GlasAnwenden } from "./v4/thema.js";
import { sitzungsendeBeobachten, sitzungsendeHinweisAbholen, sitzungsendeKontoweg } from "./app/sitzungsende.js";
import { AnwendungsFehlerSchutz, SwUpdateBanner } from "./komponenten/sw-update-banner.jsx";
import { demosGruppieren, demoKartenTastatur, demoFehlerMeldung } from "./lib/demo-auswahl.js";

/* Befund B-L4: der Hinweis nach dem Neuladen wegen Sitzungsende — einmal je Laden gelesen (nicht im Zustand, StrictMode). */
const SITZUNGSENDE_BEIM_START = sitzungsendeHinweisAbholen();
const SITZUNGSENDE_KONTO = !!SITZUNGSENDE_BEIM_START && sitzungsendeKontoweg();
/* Einladungslink bei bestehender Anmeldung (einmal je Laden, wie oben). */
const EINLADUNG_BEIM_ANGEMELDETEN = SP.angemeldet() && !!mitgebrachteEinladung();

/* ==========================================================================
   EINSTIEG
   Vor der Anwendung steht die Anmeldung. Für die Testrunde lassen sich die
   Demozugänge direkt antippen — niemand soll Codes abtippen müssen.
   Alle übrigen Zugänge brauchen weiterhin einen Code.
   ========================================================================== */

const ROLLENNAME = {
  betreiber: "Betreiberkonsole", leitung: "Organisationsleitung", planer: "Planung",
  subplaner: "Schichtverantwortung", mitarbeiter: "Beschäftigte",
  betriebsrat: "Betriebsrat", kunde: "Vollzugriff",
};
const ROLLENTEXT = {
  betreiber: "Mandanten, Rechnungen, Tarife, Rechner",
  leitung: "Alles: Betrieb einrichten, Personal, Regelwerk",
  planer: "Schichtfolge, Monatsplan, Freigabe, Anträge",
  subplaner: "Nur die eigene Einheit, fährt selbst mit",
  mitarbeiter: "Telefonansicht: Dienste, Anträge, Stempeluhr",
  betriebsrat: "Nur lesen: Verteilung, Prüfung, Protokoll",
  kunde: "Eigener Datenraum zum freien Ausprobieren",
};
/* Rahmen der öffentlichen Seiten: Grund, Verlauf hinter der Titelzone (dieselben Tokens
   wie in der Anwendung; nur text und dim liegen darauf) und die Markenzeile. Die Klassen
   der Anwendung sind hier noch nicht geladen — alles läuft über Inline-Werte und C. */
const SEITE = { minHeight: "100vh", position: "relative", isolation: "isolate", backgroundColor: "var(--v4-bg)",
  padding: "min(4vh, 28px) 20px 6vh", fontFamily: "var(--v4-schrift)", color: "var(--v4-text)" };
const VERLAUF = { position: "absolute", left: 0, right: 0, top: 0, height: 440, zIndex: -1,
  pointerEvents: "none",
  background: "radial-gradient(ellipse 46% 60% at 46% 0%, var(--v4-verlauf-a), var(--v4-verlauf-b) 48%, transparent 76%),"
    + " radial-gradient(ellipse 28% 44% at 82% 14%, var(--v4-verlauf-c), transparent 74%)" };
const KARTE = { background: "var(--v4-flaeche)", border: "1px solid var(--v4-line)", borderRadius: "var(--v4-r-gross)",
  boxShadow: "var(--v4-schatten)" };
const GLAS_KARTE = { borderStyle: "solid", borderWidth: 1, borderRadius: KARTE.borderRadius };
const Markenzeile = () => (
  <div className="c16-marke">
    <MarkenLockup dunkel={dunkelAktiv()} hoehe={38} data-marke-ziel="" />
    <div style={{ fontSize: 13, color: C.dim }}>Dienstplanung im Schichtbetrieb</div>
  </div>);
const ruhig = () => typeof window !== "undefined" && !!window.matchMedia?.("(prefers-reduced-motion: reduce)")?.matches;
const EINSTIEG_STIL = `
html[data-v4-aktiv] a.sprung{position:absolute;left:12px;top:-64px;z-index:100;display:inline-flex;align-items:center;min-height:var(--v4-ziel);padding:0 var(--v4-abstand-4);background:var(--v4-accent);color:var(--v4-auf-akzent);border-radius:var(--v4-r-pille);font-size:var(--v4-schrift-text);font-weight:600;text-decoration:none;}
html[data-v4-aktiv] a.sprung:focus,html[data-v4-aktiv] a.sprung:focus-visible{top:12px;}
.c15-hintergrund [data-demos-bremse]{margin:var(--v4-abstand-4) auto 0;max-width:430px;box-sizing:border-box;}
.c16-marke{display:flex;flex-direction:column;align-items:flex-start;gap:5px;max-width:430px;margin:0 auto 20px;}
.c16-einstieg-fluss{width:100%;margin:0 auto;}
.c16-einstieg-karte{position:relative;isolation:isolate;padding:24px 26px;max-width:430px;margin:0 auto;box-sizing:border-box;border:var(--c15-kantenbreite) solid var(--c15-licht);background-image:linear-gradient(122deg, transparent 22%, var(--c15-streifen) 31%, transparent 40%),radial-gradient(ellipse 160px 80px at 88% 0%, var(--c15-glanz), transparent),radial-gradient(ellipse 120px 64px at 8% 100%, var(--c15-glanz-hell), transparent),var(--c15-glas-stark);box-shadow:var(--c15-kante), var(--c15-tiefe);-webkit-backdrop-filter:var(--c15-filter);backdrop-filter:var(--c15-filter);}
.c16-einstieg-karte::before{content:"";position:absolute;inset:calc(-1 * var(--c15-kantenbreite));z-index:1;padding:var(--c15-kantenbreite);border-radius:inherit;background:var(--c15-kantenverlauf);-webkit-mask:linear-gradient(currentColor 0 0) content-box, linear-gradient(currentColor 0 0);-webkit-mask-composite:xor;mask:linear-gradient(currentColor 0 0) content-box, linear-gradient(currentColor 0 0);mask-composite:exclude;pointer-events:none;}
.c16-einstieg-karte > *{position:relative;z-index:2;}
.c16-konto-zeile > [data-konto-einstieg]{margin-top:12px !important;}
.c16-einladung-zeile{max-width:430px;margin:8px auto 0;text-align:center;}
.c16-einladung-zeile > div{margin-top:0 !important;margin-left:auto;margin-right:auto;text-align:center;}
.c16-einladung-zeile > div > div{text-align:left;}
.c16-demo-panel{position:relative;isolation:isolate;max-width:430px;margin:14px auto 0;box-sizing:border-box;border:var(--c15-kantenbreite) solid var(--c15-licht);border-radius:var(--v4-r-gross);background-image:linear-gradient(128deg, transparent 30%, var(--c15-streifen) 42%, transparent 52%),var(--c15-glas);box-shadow:var(--c15-kante), var(--c15-tiefe);-webkit-backdrop-filter:var(--c15-filter);backdrop-filter:var(--c15-filter);}
.c16-demo-panel[open]{max-width:680px;}
.c16-demo-summary{list-style:none;display:flex;align-items:center;gap:10px;min-height:var(--v4-ziel);padding:10px 16px;box-sizing:border-box;cursor:pointer;color:var(--v4-text);font-family:inherit;border-radius:var(--v4-r-gross);}
.c16-demo-summary::-webkit-details-marker{display:none;}
.c16-demo-summary:hover{background-color:var(--v4-accent-light);}
.c16-demo-summary:focus-visible{outline:var(--v4-fokus-breite) solid var(--v4-focus);outline-offset:var(--v4-fokus-abstand);box-shadow:0 0 0 var(--v4-fokus-abstand) var(--v4-focus-innen);}
.c16-demo-summary-icon{display:flex;align-items:center;justify-content:center;width:28px;height:28px;border-radius:var(--v4-r-klein);background:var(--v4-accent-light);color:var(--v4-accent);flex-shrink:0;}
.c16-demo-summary-text{flex:1 1 auto;min-width:0;display:flex;flex-direction:column;gap:1px;text-align:left;}
.c16-demo-summary-titel{font-size:14px;font-weight:600;line-height:1.25;}
.c16-demo-summary-unter{font-size:12px;color:var(--v4-dim);line-height:1.3;}
.c16-demo-chevron{display:flex;color:var(--v4-accent);flex-shrink:0;}
.c16-demo-panel[open] .c16-demo-chevron{transform:rotate(90deg);}
.c16-demo-koerper{padding:4px 16px 16px;border-top:1px solid var(--v4-line-soft);}
.c16-demo-kopf{font-size:16px;font-weight:600;letter-spacing:-.02em;margin:12px 0 4px;}
.c16-demo-einleitung{font-size:13px;color:var(--v4-dim);line-height:1.5;margin:0 0 16px;}
.c16-demo-panel .c15-demo-gruppe:last-of-type{margin-bottom:14px;}
.c16-demo-hinweis{font-size:12px;color:var(--v4-dim);line-height:1.5;margin:0;}
.c16-selbst-karte{position:relative;isolation:isolate;max-width:430px;margin:16px auto 0;padding:20px 22px;box-sizing:border-box;border:1px solid var(--v4-accent);border-radius:var(--v4-r-gross);background-image:radial-gradient(ellipse 140px 64px at 90% 0%, var(--c15-glanz), transparent),var(--c15-glas-stark);box-shadow:var(--c15-kante), var(--c15-tiefe);-webkit-backdrop-filter:var(--c15-filter);backdrop-filter:var(--c15-filter);}
.c16-selbst-ruhig{max-width:430px;margin:14px auto 0;font-size:12.5px;color:var(--v4-dim);line-height:1.5;text-align:center;}
.c16-preise-wrap{max-width:430px;margin:8px auto 0;text-align:center;}
.c16-preise-link{display:inline-flex;align-items:center;justify-content:center;gap:6px;min-height:var(--v4-ziel);padding:8px 10px;box-sizing:border-box;border:none;background:transparent;color:var(--v4-accent);font-family:inherit;font-size:13.5px;font-weight:600;cursor:pointer;border-radius:var(--v4-r-klein);}
.c16-betreiber-wrap{max-width:430px;margin:6px auto 0;text-align:center;}
.c16-fuss-wrap{max-width:430px;margin:0 auto;}
html[data-v4-aktiv] .c15-hintergrund input.v4-feld-eingabe[type="number"]{font-size:14px;}
@media (max-width: 480px){
  .c16-einstieg-karte{padding:20px 18px;}
  .c16-demo-summary{padding:10px 12px;}
  .c16-demo-koerper{padding:4px 12px 14px;}
  .c16-selbst-karte{padding:18px 16px;}
}
@media (forced-colors: active), (prefers-reduced-transparency: reduce){
  .c16-einstieg-karte,.c16-demo-panel,.c16-selbst-karte{background-image:none;background-color:var(--v4-flaeche);-webkit-backdrop-filter:none;backdrop-filter:none;}
  .c16-einstieg-karte::before{display:none;}
}
@media (pointer: coarse), (max-width: 1024px){
  html[data-v4-aktiv] .c15-hintergrund button:not([class]),
  html[data-v4-aktiv] .c15-hintergrund a:not([class]),
  html[data-v4-aktiv] .c15-hintergrund summary{min-height:var(--v4-ziel) !important;min-width:var(--v4-ziel);box-sizing:border-box;}
  html[data-v4-aktiv] .c15-hintergrund label:has(input[type="checkbox"]),
  html[data-v4-aktiv] .c15-hintergrund [data-einwilligung] > div:first-child{min-height:var(--v4-ziel);box-sizing:border-box;}
  html[data-v4-aktiv] .c15-hintergrund input.v4-feld-eingabe:not([type="checkbox"]):not([type="radio"]){font-size:16px;}
  html[data-v4-aktiv] nav[aria-label="Rechtliche Hinweise"]{align-items:center;}
}`;
const Sprunglink = () => (
  <a href="#einstieg-inhalt" className="sprung" onClick={(e) => {
    const z = typeof document !== "undefined" ? document.getElementById("einstieg-inhalt") : null;
    if (z) { e.preventDefault(); z.focus(); }
  }}>Zum Inhalt springen</a>);

/* ==========================================================================
   WAS WÄHREND DER STARTSEQUENZ GELADEN WIRD

   Die Aufrufe stehen hier, beim Auswerten des Moduls — nicht in einem
   Effekt. Die Startsequenz ist kein Ladebalken, der auf Antworten wartet;
   sie ist das Zeitfenster, in dem die Antworten eintreffen sollen. Stünde
   der Aufruf im Effekt, liefe er erst nach dem ersten Bild und das Fenster
   wäre verschenkt.

   Notwendig sind zwei Dinge: die Demozugänge, ohne die die Anmeldung eine
   Lücke zeigt, wo Kacheln erscheinen sollen — und die Schriften, denn
   läuft die Anmeldung vorher an, springt die Schrift sichtbar um. Wer
   bereits angemeldet ist, braucht die Demoliste nicht; den Bestand holt
   sich App selbst.
   ========================================================================== */
/* V4: Erscheinungsbild des Einstiegs noch vor dem ersten Bild setzen (Startbild,
   Anmeldung, Registrierung, Fehlermeldungen). Wer schon angemeldet ist, bekommt
   gleich die Anwendung mit ihrem eigenen Thema. */
if (!SP.angemeldet()) v4EinstiegAnwenden(); else v4GlasAnwenden();

const schriftenBereit = (() => {
  try {
    return document.fonts ? document.fonts.ready.then(() => {}, () => {}) : Promise.resolve();
  } catch { return Promise.resolve(); }
})();
const demosBereit = SP.angemeldet() ? Promise.resolve([]) : SP.demos().catch(() => []);
const startBereit = Promise.all([schriftenBereit, demosBereit]);


/* ==========================================================================
   SELBST STARTEN
   Ein Interessent legt sich seinen Testbetrieb an, ohne dass jemand
   mitwirken muss. Drei Angaben, ein Knopf, danach die Zugangscodes.
   ========================================================================== */

/* ==========================================================================
   PREISE — öffentlich, vor der Anmeldung

   Wer den Preis versteckt, wirkt teuer. Das gilt besonders hier: Der Preis
   ist das stärkste Argument gegen die Kopfpauschalen des Wettbewerbs. Ihn
   erst im Verkaufsgespräch zu nennen, verschenkt genau diesen Vorteil —
   und ein Verkaufsgespräch gibt es ohnehin nicht.

   Der Rechner steht vor der Tabelle. Eine Zahl ohne den eigenen Fall
   dahinter sagt niemandem etwas.
   ========================================================================== */
/**
 * Preisrechner für die öffentliche Seite.
 *
 * Bewusst dieselben drei Größen wie im Betreiber-Rechenkern
 * (`STUFEN`, `ZUSATZ_PLANER`, `STANDORT_BAENDER` in App.jsx bzw.
 * src/standorte.js) — eine zweite, abweichende Rechnung an dieser Stelle
 * wäre ein Preisversprechen, das die Anwendung selbst nicht einhält.
 *
 * Die vorige Fassung ließ „Beschäftigte" und „Standorte" eingeben und
 * multiplizierte daraus einen Preis je Standort mit Mengenstaffel. Das
 * bestrafte genau das, wofür CENTRIC gedacht ist: mehr Personal, mehr
 * Einsatzorte. Hier zählt nur, was ein Betrieb selbst entscheidet — wie
 * viele Personen zentral mitplanen, wie viele eigenständige, große
 * Standorte er führt.
 */
const zahlDe = (n) => Number(n).toLocaleString("de-DE");
const eurGanz = (n) => `${zahlDe(n)} €`;
const blockKennz = (b) => {
  const st = b && ["geplant", "technisch verfügbar", "freigegeben", "buchbar"].includes(b.stufe)
    && !(b.stufe === "buchbar" && b.alsPreis !== true) ? b.stufe : "geplant";
  return st === "buchbar" ? "" : `${st[0].toUpperCase()}${st.slice(1)} – noch nicht buchbar`;
};
const inkPlWort = (n) => ({ 1: "ein", 2: "zwei", 3: "drei", 4: "vier" }[n] || String(n));
const corporateInklusivZusatz = (w) => {
  const tarife = (w && w.tarife && Array.isArray(w.tarife.liste)) ? w.tarife.liste : [];
  const corp = tarife.find((t) => t.id === "corporate" && typeof t.paketeInklusive === "number" && t.paketeInklusive > 0);
  const spec = (w && w.pakete && Array.isArray(w.pakete.liste))
    ? w.pakete.liste.find((p) => p.kategorie === "specialized" && typeof p.anrechnung === "number")
    : null;
  const teile = [];
  if (corp) teile.push(`In ${corp.name} sind ${corp.paketeInklusive} Pakete nach Kundenwahl enthalten.`);
  if (spec) teile.push(`Bei Specialized-Paketen (z. B. Klinik, ${eurGanz(spec.preis)}) werden je Inklusivplatz ${eurGanz(spec.anrechnung)} angerechnet.`);
  return teile.join(" ");
};
const stufenKarteFuer = (a, w) => {
  const s = a.stufe;
  const ind = w && w.individual && w.individual.id === s.id ? w.individual : null;
  const istIndiv = Boolean(ind || s.id === "individual" || typeof s.planerInklusive !== "number" || typeof s.standorteInklusive !== "number");
  if (!istIndiv) {
    return {
      ...a,
      kontingentText: `${zahlDe(s.planerInklusive)} Planer-Zug${s.planerInklusive === 1 ? "ang" : "änge"}, ${zahlDe(s.standorteInklusive)} Standort${s.standorteInklusive === 1 ? "" : "e"}${typeof s.maxMitarbeiter === "number" ? `, bis ${zahlDe(s.maxMitarbeiter)} aktive MA` : ""} inklusive`,
      stufe: { ...s, grund: zahlDe(s.grund) },
    };
  }
  const schw = (w && w.individuellAb) || {};
  const abTeile = [];
  if (typeof schw.aktiveMitarbeiter === "number") abTeile.push(`${zahlDe(schw.aktiveMitarbeiter)} aktiven MA`);
  if (typeof schw.standorte === "number") abTeile.push(`${zahlDe(schw.standorte)} Standorten`);
  if (typeof schw.planer === "number") abTeile.push(`${zahlDe(schw.planer)} Planern`);
  const grundPraefix = !ind || ind.abPreis !== false ? "ab " : "";
  return {
    ...a,
    kontingentText: `Preis auf Anfrage${abTeile.length ? ` · ab ${abTeile.length > 1 ? `${abTeile.slice(0, -1).join(", ")} oder ${abTeile[abTeile.length - 1]}` : abTeile[0]}` : ""}`,
    stufe: {
      ...s,
      grund: `${grundPraefix}${zahlDe(s.grund)}`,
      leistungen: Array.isArray(s.leistungen) && s.leistungen.length > 0
        ? s.leistungen
        : ["Alles aus Corporate", "Planer-Zugänge, Standorte und Branchenpakete nach Einzelangebot", "Individuelle Vereinbarung auf Anfrage"],
    },
  };
};
const standortTarifgrenzenText = (w) => {
  const tarife = (w && w.tarife && Array.isArray(w.tarife.liste)) ? w.tarife.liste : [];
  const stufenSatz = tarife.map((t) => {
    const teile = [`${zahlDe(t.standorteInklusive)} Standort${t.standorteInklusive === 1 ? "" : "e"}`,
      `${zahlDe(t.planerInklusive)} Planer-Zug${t.planerInklusive === 1 ? "ang" : "änge"}`];
    if (typeof t.paketeInklusive === "number" && t.paketeInklusive > 0) {
      teile.push(`${zahlDe(t.paketeInklusive)} Inklusivpaket${t.paketeInklusive === 1 ? "" : "e"}`);
    }
    return `${t.name} bis ${zahlDe(t.maxMitarbeiter)} aktive Beschäftigte (${teile.join(", ")})`;
  }).join(", ");
  const zusatz = [];
  if (w && w.zusatzStandort && typeof w.zusatzStandort.preis === "number") {
    zusatz.push(`zusätzlicher Standort über dem Kontingent +${eurGanz(w.zusatzStandort.preis)}`);
  }
  if (w && w.zusatzPlaner && typeof w.zusatzPlaner.preis === "number") {
    zusatz.push(`zusätzlicher Planer-Zugang +${eurGanz(w.zusatzPlaner.preis)}`);
  }
  if (w && w.zusatzBetriebsleiter && typeof w.zusatzBetriebsleiter.preis === "number") {
    zusatz.push(`weiterer aktiver Betriebsleiter ab dem zweiten +${eurGanz(w.zusatzBetriebsleiter.preis)} (der erste ist inklusive)`);
  }
  const schw = (w && w.individuellAb) || {};
  const ab = [];
  if (typeof schw.aktiveMitarbeiter === "number") ab.push(`${zahlDe(schw.aktiveMitarbeiter)} aktiven Beschäftigten`);
  if (typeof schw.standorte === "number") ab.push(`${zahlDe(schw.standorte)} Standorten`);
  if (typeof schw.planer === "number") ab.push(`${zahlDe(schw.planer)} gezählten Planern`);
  const abSatz = ab.length > 1 ? `${ab.slice(0, -1).join(", ")} oder ${ab[ab.length - 1]}` : (ab[0] || "");
  const ind = (w && w.individual) || { name: "Individual", grund: 1299, abPreis: true };
  const indPreis = `${ind.abPreis !== false ? "ab " : ""}${eurGanz(ind.grund)} / Monat, Preis auf Anfrage`;
  return `${stufenSatz}.${zusatz.length ? ` Zuschläge: ${zusatz.join(", ")}.` : ""}${abSatz ? ` Ab ${abSatz} gilt ${ind.name} (${indPreis}).` : ""}`;
};
const werGeplantWirdText = (w) => {
  const tarife = (w && w.tarife && Array.isArray(w.tarife.liste)) ? w.tarife.liste : [];
  const grenzen = tarife.map((t) => `${t.name} bis ${zahlDe(t.maxMitarbeiter)} MA`).join(", ");
  const schw = (w && w.individuellAb) || {};
  const ind = (w && w.individual) || { name: "Individual", grund: 1299, abPreis: true };
  const indZusatz = typeof schw.aktiveMitarbeiter === "number"
    ? `; ab ${zahlDe(schw.aktiveMitarbeiter)} MA ${ind.name} (${ind.abPreis !== false ? "ab " : ""}${eurGanz(ind.grund)})`
    : "";
  return `SUB-Planer mit eigenem Planungsrecht zählen mit; Beschäftigte und Betriebsrat ohne Planungsrecht gehen nicht als Planer-Zugang in den Preis ein. Die Gesamtzahl aktiver Beschäftigter bestimmt den passenden Standardtarif (${grenzen}${indZusatz}).`;
};
const intelligenceUebersichtText = (w) => {
  const liste = (w && w.intelligence && Array.isArray(w.intelligence.liste)) ? w.intelligence.liste : [];
  if (!liste.length) return "";
  const stufenText = liste.map((i) => {
    const cr = typeof i.credits === "number" ? i.credits : i.einheiten;
    const pr = `${i.abPreis ? "ab " : ""}${eurGanz(i.preis)} / Monat`;
    return `${i.name}: ${pr}${typeof cr === "number" ? ` (${zahlDe(cr)} Credits)` : ""}`;
  }).join(" · ");
  const zusatz = w && w.creditZusatzpaket && typeof w.creditZusatzpaket.preis === "number"
    ? `Zusatzpaket: ${eurGanz(w.creditZusatzpaket.preis)} je ${zahlDe(w.creditZusatzpaket.credits ?? w.creditZusatzpaket.einheiten)} Credits`
    : "";
  const nachListe = (w && w.creditNachbuchungen && Array.isArray(w.creditNachbuchungen.liste) && w.creditNachbuchungen.liste.length)
    ? w.creditNachbuchungen.liste
    : [];
  const nachText = nachListe.map((n) => `${eurGanz(n.preis)} je ${zahlDe(n.credits ?? n.einheiten)} Credits`).join(", ");
  const kennz = blockKennz(w && w.intelligence);
  return `${stufenText}.${zusatz ? ` ${zusatz}.` : ""}${nachText ? ` Einmal-Nachbuchung bei Bedarf (netto): ${nachText}.` : ""}${kennz ? ` ${kennz}.` : ""}`;
};

/** Kennzeichnung am Betrag (W14 M-2): „<Stufe> – noch nicht buchbar“ aus FREIGABE_STAND, wie auf der Website. */
function Kennz({ t, zeile }) {
  if (!t) return null;
  /* zeile: unter der Summe als eigene Zeile (src/v4/stil.js .preis-kennz-zeile), ohne führenden Trennpunkt */
  return zeile ? <span className="preis-kennz preis-kennz-zeile">{t}</span> : <span className="preis-kennz"> · {t}</span>;
}

function Preise({ onZurueck, onStarten }) {
  const K = preisKennzeichnung();
  useEffect(() => {
    const h = typeof document !== "undefined" ? document.getElementById("einstieg-inhalt") : null;
    if (h && typeof h.focus === "function") h.focus();
  }, []);
  const [planer, setPlaner] = useState(1);
  const [standorte, setStandorte] = useState([25]);
  const [pakete, setPakete] = useState([]);
  const [inklusivPakete, setInklusivPakete] = useState([]);

  /* Die Zahlen kommen aus stufen.js — derselben Datei, aus der die
     Abrechnung rechnet. Hier stand einmal eine eigene Kopie; sie war
     schon auseinandergelaufen (kein paketeFrei, anderer Leistungstext),
     und eine zweite Preisliste ist am Ende ein Preisversprechen, das die
     Anwendung nicht einhält. */
  const W = websitePreise();
  const buchbarePakete = buchbareAuswahl(pakete);
  const hatKlinikAuswahl = buchbarePakete.includes("klinik");
  const eigenstaendigePakete = paketeAngebot().filter(
    (p) => p.buchbar && buchbarePakete.includes(p.id) && !(hatKlinikAuswahl && p.id === "pflege"),
  );
  const aktuelleStufe = passendeStufe(planer, standorte);
  const maxInklSlots = typeof aktuelleStufe.paketeFrei === "number" && aktuelleStufe.paketeFrei > 0 ? aktuelleStufe.paketeFrei : 0;
  const wahlInklAktiv = maxInklSlots > 0
    ? inklusivPakete.filter((id, idx) => eigenstaendigePakete.some((p) => p.id === id) && inklusivPakete.indexOf(id) === idx).slice(0, maxInklSlots)
    : [];
  const alle = STUFEN.map((s) => s.id === aktuelleStufe.id && maxInklSlots > 0 && wahlInklAktiv.length
    ? preisFuer(s, planer, standorte, buchbarePakete, undefined, undefined, false, wahlInklAktiv)
    : preisFuer(s, planer, standorte, buchbareAuswahl(pakete)));
  const passend = alle.find((a) => a.stufe.id === aktuelleStufe.id) || alle[alle.length - 1];
  const istIndivPassend = passend.stufe.id === "individual"
    || typeof passend.stufe.planerInklusive !== "number"
    || typeof passend.stufe.standorteInklusive !== "number";
  const zusatzStandorte = passend.zuschlaege.posten.reduce(
    (sum, posten) => sum + (typeof posten.menge === "number" ? posten.menge : 1),
    0,
  );
  const zahlendePakete = passend.pakete.zahlend.map((p) => (
    p.angerechnet ? { ...p, listenpreis: p.aufpreis, aufpreis: p.restbetrag } : p
  ));
  const stufenKarten = alle.map((a) => stufenKarteFuer(a, W));
  const specAnrechnung = ((W.pakete && W.pakete.liste) || [])
    .find((p) => p.kategorie === "specialized" && typeof p.anrechnung === "number")?.anrechnung ?? null;
  const S = K.summeFuer([...passend.pakete.zahlend, ...passend.pakete.frei].map((p) => p.id));
  const setzeInklusivSlot = (idx, wert) => {
    const slots = Array.from({ length: maxInklSlots }, (_, j) => wahlInklAktiv[j] || "");
    slots[idx] = wert;
    const bereinigt = [];
    for (const id of slots) {
      if (id && !bereinigt.includes(id) && eigenstaendigePakete.some((p) => p.id === id)) bereinigt.push(id);
    }
    setInklusivPakete(bereinigt);
  };

  const aendereStandort = (i, wert) =>
    setStandorte((s) => s.map((x, ix) => ix === i ? Math.max(0, wert) : x));

  /* Die beiden Standort-Ringe fassen die Liste zu ihren zwei Kennzahlen
     zusammen: wie viele Standorte, und wie groß. Die Liste selbst bleibt
     darunter erreichbar — ein Betrieb mit einer großen Zentrale und drei
     kleinen Außenstellen zahlt nicht dasselbe wie einer mit vier gleich
     großen Häusern, und genau das soll der Rechner weiter abbilden. Der
     Ring zeigt in diesem Fall den größten Standort und sagt darunter,
     dass die Liste abweicht. */
  const gleichGross = standorte.every((n) => n === standorte[0]);
  const leitgroesse = standorte.length ? Math.max(...standorte) : 25;
  const setzeAnzahl = (n) => setStandorte((s) => (n <= s.length
    ? s.slice(0, n)
    : [...s, ...Array(n - s.length).fill(s.length ? s[s.length - 1] : 25)]));
  const setzeGroesse = (g) => setStandorte((s) => s.map(() => g));

  /* Beträge deutsch: Komma statt Punkt. `toFixed(2)` schrieb hier
     „279.00 €" zwei Zeilen über einem „279,00 €". */
  const eur = (n) => n.toLocaleString("de-DE",
    { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + " €";
  const paketBetragText = (betrag, kennz) => `${eur(betrag)}${kennz ? ` · ${kennz}` : ""}`;

  const Zahl = ({ wert, einheit, gross }) => (
    <span style={{ fontVariantNumeric: "tabular-nums" }}>
      <span style={{ fontSize: gross ? 40 : 22, fontWeight: 300,
        letterSpacing: "-.04em" }}>{wert}</span>
      {einheit && <span style={{ fontSize: gross ? 17 : 13, color: C.dim,
        marginLeft: 5 }}>{einheit}</span>}
    </span>);

  return (
    <div>
      <h1 id="einstieg-inhalt" tabIndex={-1} style={{ fontSize: 32, fontWeight: 300, letterSpacing: "-.04em", margin: "0 0 12px" }}>
        Was CENTRIC kostet</h1>
      <p style={{ fontSize: 15.5, color: C.dim, lineHeight: 1.6, margin: "0 0 8px",
        maxWidth: 560 }}>
        Klare Standardtarife mit festen Inklusivkontingenten für Standorte und Planer-Zugänge. <b style={{ color: C.text }}>Der Tarif richtet sich nach
        aktiven Beschäftigten und Planer-Zugängen</b> — der erste Betriebsleiter ist zusätzlich inklusive.
      </p>
      <p style={{ fontSize: 14, color: C.dim, lineHeight: 1.6, margin: "0 0 32px",
        maxWidth: 560 }}>
        Alle Preise monatlich, netto. Vertragsbedingungen nach Vereinbarung; vor der Freigabe
        von Vertrag und AGB gelten keine Zusagen.
      </p>

      {/* ------------------------- Der Rechner ------------------------- */}
      <div style={{ background: C.flaeche, border: `1px solid ${C.accent}`, borderRadius: "var(--v4-r-gross)",
        padding: 26, marginBottom: 40 }}>
        <div style={{ fontSize: 12.5, fontWeight: 700, letterSpacing: ".09em",
          textTransform: "uppercase", color: C.accent, marginBottom: 20 }}>
          Dein Preis</div>
        {/* Freigabestand (W14 M-2): derselbe Stufenhinweis wie auf der Website, aus FREIGABE_STAND. */}
        {oeffentlicherPreishinweis() && <p><strong>{oeffentlicherPreishinweis()}</strong></p>}

        {/* Drei Ringe statt Schieber und Zahlenfelder — dieselbe Darstellung
            wie im Preisrechner der Website. Ein Ring zeigt Wert und Skala in
            einem Bild; auf dem Telefon ist jede Raste einzeln antippbar,
            was ein waagerechter Schieber neben dem Daumen nicht leistet. */}
        <div style={{ display: "grid", gap: 26, marginBottom: 24,
          gridTemplateColumns: "repeat(auto-fit,minmax(210px,1fr))" }}>
          <Ringregler
            beschriftung="Planer-Zugänge" einheit="Zugänge"
            min={1} max={20} schritt={1} wert={planer} onChange={setPlaner}
            hinweis="Wer zentral mitplant — nicht wer geplant wird. Die meisten kleinen und mittleren Betriebe kommen mit einem aus." />
          <Ringregler
            beschriftung="Standorte" einheit="Standorte"
            min={1} max={30} schritt={1} wert={standorte.length} onChange={setzeAnzahl}
            hinweis="Eigenständige Einsatzorte mit eigenem Plan. Innerhalb des Kontingents gehen sie nicht in den Preis ein." />
          <Ringregler
            beschriftung="Personen je Standort" einheit="Personen"
            min={5} max={300} schritt={5} wert={leitgroesse} onChange={setzeGroesse}
            hinweis={gleichGross
              ? `Die Gesamtzahl aktiver Beschäftigter bestimmt den Standardtarif; Standorte über dem Tarifkontingent werden mit +${eurGanz(W.zusatzStandort.preis)} berechnet.`
              : "Die Standorte unten sind unterschiedlich groß; der Ring zeigt den größten. Wer ihn bewegt, setzt alle auf dieselbe Größe."} />
        </div>

        {/* Ungleiche Standorte bleiben möglich — sie ändern den Preis, weil
            jeder Standort über dem Kontingent nach seiner eigenen Größe
            eingestuft wird. Deshalb liegt die Liste weiter bereit, nur
            zusammengeklappt statt vorneweg. */}
        <details style={{ marginBottom: 24 }}>
          <summary style={{ cursor: "pointer", fontSize: 13.5, color: C.dim,
            padding: "6px 0" }}>
            Standorte einzeln angeben</summary>
          <div style={{ display: "grid", gap: 8, marginTop: 12 }}>
            {standorte.map((n, i) => (
              <div key={i} style={{ display: "flex", alignItems: "center", gap: 8 }}>
                <input className="v4-feld-eingabe" type="number" min={0} value={n}
                  aria-label={`Personen an Standort ${i + 1}`}
                  onChange={(e) => aendereStandort(i, Number(e.target.value))}
                  style={{ width: 76, padding: "8px 10px", borderRadius: "var(--v4-r-klein)",
                    border: `1px solid ${C.steuer}`, fontFamily: "inherit" }} />
                <span style={{ fontSize: 13, color: C.dim }}>Personen</span>
                <span style={{ flex: 1 }} />
                {standorte.length > 1 && (
                  <button onClick={() => setStandorte((s) => s.filter((_, ix) => ix !== i))}
                    style={{ border: "none", background: "transparent", color: C.dim,
                      fontFamily: "inherit", fontSize: 13, cursor: "pointer" }}>Entfernen</button>)}
              </div>))}
            {standorte.length < 30 && (
              <button onClick={() => setStandorte((s) => [...s, 15])}
                style={{ alignSelf: "flex-start", padding: "8px 14px", borderRadius: "var(--v4-r-klein)",
                  border: `1px solid ${C.line}`, background: "transparent", color: C.text,
                  fontFamily: "inherit", fontSize: 13, cursor: "pointer" }}>
                Standort hinzufügen</button>)}
          </div>
        </details>

        {/* Branchenpakete — je Betrieb, nicht je Standort und nicht je Kopf.
            Sie standen bisher nur im Rechner der Website; damit zeigten die
            beiden Rechner für denselben Betrieb verschiedene Zahlen. */}
        <fieldset style={{ border: "none", padding: 0, margin: "0 0 24px" }}>
          <legend style={{ fontSize: 12.5, fontWeight: 700, letterSpacing: ".09em",
            textTransform: "uppercase", color: C.dim, padding: 0, marginBottom: 12 }}>
            Branchenpakete</legend>
          <div style={{ display: "grid", gap: 9,
            gridTemplateColumns: "repeat(auto-fit,minmax(190px,1fr))" }}>
            {paketeAngebot().map((p) => {
              const an = p.buchbar && pakete.includes(p.id);
              return (
                <label key={p.id} style={{ display: "flex", flexWrap: "wrap", alignItems: "baseline",
                  justifyContent: "space-between", gap: 10, padding: "12px 14px",
                  borderRadius: "var(--v4-r-mittel)", cursor: p.buchbar ? "pointer" : "default",
                  opacity: p.buchbar ? 1 : 0.7,
                  border: `1px solid ${an ? C.accent : C.line}`,
                  background: an ? C.accentLight : "transparent" }}>
                  <input type="checkbox" checked={an} disabled={!p.buchbar}
                    style={{ position: "absolute", opacity: 0, width: 1, height: 1 }}
                    onChange={() => setPakete((s) => an
                      ? s.filter((x) => x !== p.id) : [...s, p.id])} />
                  <span style={{ fontSize: 13.5 }}>{p.name}</span>
                  {/* G9: Was nicht nutzbar ist, wird nicht angeboten und trägt keinen Preis. */}
                  {p.buchbar
                    ? <span style={{ fontSize: 12.5, fontVariantNumeric: "tabular-nums",
                        color: an ? C.accent : C.dim }}>+{p.aufpreis} €<Kennz t={K.paket(p.id)} /></span>
                    : <span style={{ fontSize: 12.5, color: C.dim }}>{p.preisText} – nicht buchbar</span>}
                  {p.inVorbereitung.length > 0 && (
                    <span style={{ flexBasis: "100%", fontSize: 12, color: C.dim, lineHeight: 1.5 }}>
                      In Vorbereitung: {p.inVorbereitung.join(", ")}</span>)}
                </label>);
            })}
          </div>
          <div style={{ fontSize: 12.5, color: C.dim, lineHeight: 1.55, marginTop: 10 }}>
            Je Betrieb, nicht je Standort und nicht je Kopf. {branchenpaketeHinweis()}{corporateInklusivZusatz(W) ? ` ${corporateInklusivZusatz(W)}` : ""}
          </div>
          {maxInklSlots > 0 && eigenstaendigePakete.length > maxInklSlots && (
            <div>
              <div className="v4-feld-label">Inklusivpakete in {passend.stufe.name} ({maxInklSlots} Plätze nach Wahl)</div>
              {Array.from({ length: maxInklSlots }, (_, idx) => (
                <label key={idx} className="v4-feld">
                  <span className="v4-feld-label">{idx + 1}. Inklusivpaket</span>
                  <select
                    className="v4-feld-eingabe"
                    value={wahlInklAktiv[idx] || ""}
                    onChange={(e) => setzeInklusivSlot(idx, e.target.value)}
                  >
                    <option value="">Automatisch (teuerstes Paket)</option>
                    {eigenstaendigePakete.map((p) => (
                      <option
                        key={p.id}
                        value={p.id}
                        disabled={wahlInklAktiv.some((g, j) => j !== idx && g === p.id)}
                      >
                        {p.name} ({paketBetragText(p.aufpreis, K.paket(p.id))})
                      </option>
                    ))}
                  </select>
                </label>
              ))}
              <div className="v4-feld-hinweis">
                Ohne Auswahl werden automatisch die {inkPlWort(maxInklSlots)} teuersten eigenständigen Branchenpakete angerechnet{typeof specAnrechnung === "number" ? ` (Specialized mit ${eur(specAnrechnung)} Anrechnung je Platz)` : ""}.
              </div>
            </div>
          )}
        </fieldset>

        <div style={{ borderTop: `1px solid ${C.line}`, paddingTop: 20 }}>
          <div style={{ display: "grid", gap: 9, fontSize: 14, marginBottom: 18 }}>
            <div style={{ display: "flex", justifyContent: "space-between" }}>
              <span style={{ color: C.dim }}>Grundgebühr {passend.stufe.name}{istIndivPassend ? " (auf Anfrage)" : ""}</span>
              <span style={{ fontVariantNumeric: "tabular-nums" }}>
                {istIndivPassend ? "ab " : ""}{eur(passend.stufe.grund)}<Kennz t={K.tarife} /></span>
            </div>
            {!istIndivPassend && passend.zusatzPlaner > 0 && (
              <div style={{ display: "flex", justifyContent: "space-between" }}>
                <span style={{ color: C.dim }}>
                  {passend.zusatzPlaner} zusätzliche{passend.zusatzPlaner === 1 ? "r" : ""} Planer</span>
                <span style={{ fontVariantNumeric: "tabular-nums" }}>
                  {eur(passend.summePlaner)}<Kennz t={K.zusatzPlaner} /></span>
              </div>)}
            {!istIndivPassend && zusatzStandorte > 0 && (
              <div style={{ display: "flex", justifyContent: "space-between" }}>
                <span style={{ color: C.dim }}>
                  {zusatzStandorte} Standort{zusatzStandorte === 1 ? "" : "e"} über dem Kontingent</span>
                <span style={{ fontVariantNumeric: "tabular-nums" }}>
                  {eur(passend.zuschlaege.summe)}<Kennz t={K.standortStaffel} /></span>
              </div>)}
            {zahlendePakete.map((p) => (
              <div key={p.id} style={{ display: "flex", justifyContent: "space-between" }}>
                <span style={{ color: C.dim }}>
                  Branchenpaket {p.name}{p.angerechnet ? ` (${eur(p.listenpreis)} abzgl. ${eur(p.anrechnung)} Inklusivanrechnung)` : ""}</span>
                <span style={{ fontVariantNumeric: "tabular-nums" }}>
                  {eur(p.aufpreis)}<Kennz t={K.paket(p.id)} /></span>
              </div>))}
            {passend.pakete.frei.map((p) => (
              <div key={p.id} style={{ display: "flex", justifyContent: "space-between" }}>
                <span style={{ color: C.dim }}>Branchenpaket {p.name} — in {passend.stufe.name} enthalten</span>
                <span style={{ fontVariantNumeric: "tabular-nums", color: C.ok }}>0,00 €<Kennz t={K.paket(p.id)} /></span>
              </div>))}
          </div>

          <div aria-live="polite" aria-atomic="true">
          {passend.kontaktEmpfohlen ? (
            <div style={{ fontSize: 15, fontWeight: 600 }}>Sprich uns an</div>
          ) : (
            <div style={{ display: "flex", alignItems: "baseline", justifyContent: "space-between",
              flexWrap: "wrap", gap: 14 }}>
              <span>{S.summeName}</span>
              <Zahl wert={eur(passend.gesamt)} einheit="im Monat" gross /><Kennz t={S.summe} zeile />
            </div>)}
          </div>

          <div style={{ marginTop: 14, fontSize: 13, color: C.dim, lineHeight: 1.5 }}>
            {istIndivPassend
              ? `${passend.stufe.name} (ab ${eurGanz(passend.stufe.grund)} / Monat, Preis auf Anfrage): Planer-Zugänge, Standorte und Branchenpakete werden individuell vereinbart.`
              : `${passend.stufe.name} enthält ${passend.stufe.planerInklusive} Planer-Zug${passend.stufe.planerInklusive === 1 ? "ang" : "änge"} und ${passend.stufe.standorteInklusive} Standort${passend.stufe.standorteInklusive === 1 ? "" : "e"}${typeof passend.stufe.paketeFrei === "number" && passend.stufe.paketeFrei > 0 ? ` sowie ${passend.stufe.paketeFrei} Branchenpaket${passend.stufe.paketeFrei === 1 ? "" : "e"} nach Wahl` : ""}${passend.stufe.maxMitarbeiter ? ` (bis ${zahlDe(passend.stufe.maxMitarbeiter)} aktive Beschäftigte)` : ""}. Jeder weitere Standort über dem Kontingent wird mit +${eurGanz(W.zusatzStandort.preis)}, jeder weitere Planer-Zugang mit +${eurGanz(W.zusatzPlaner.preis)} berechnet.`}
          </div>
        </div>
      </div>

      {/* ------------------------- Die Stufen -------------------------- */}
      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit,minmax(240px,1fr))",
        gap: 16, marginBottom: 36 }}>
        {stufenKarten.map((a) => {
          const an = a.stufe.id === passend.stufe.id;
          return (
            <div key={a.stufe.id} style={{ padding: 24, borderRadius: "var(--v4-r-gross)",
              border: `1px solid ${an ? C.accent : C.line}`,
              background: an ? C.accentLight : C.flaeche }}>
              <div style={{ fontSize: 12.5, fontWeight: 700, letterSpacing: ".09em",
                textTransform: "uppercase", color: an ? C.accent : C.dim,
                marginBottom: 12 }}>{a.stufe.name}</div>
              <Zahl wert={a.stufe.grund + " €"} einheit="/ Monat" /><Kennz t={K.tarife} />
              <div style={{ fontSize: 13, color: C.dim, marginTop: 8, marginBottom: 18 }}>
                {a.kontingentText}
              </div>
              <ul style={{ margin: 0, padding: 0, listStyle: "none", display: "grid", gap: 9 }}>
                {leistungenAnzeige(a.stufe.leistungen, undefined, undefined, a.stufe.paketeFrei).map((w, i) => (
                  <li key={i} style={{ display: "flex", gap: 9, fontSize: 13.5,
                    lineHeight: 1.5 }}>
                    <span style={{ color: C.accent, flexShrink: 0, display: "flex", marginTop: 2 }}><Icon n="haken" size={16} /></span>
                    <span>{w}</span>
                  </li>))}
              </ul>
            </div>);
        })}
      </div>

      {/* ------------------------- Standorte & Grenzen -------------------------- */}
      <div style={{ background: C.flaeche, border: `1px solid ${C.line}`, borderRadius: "var(--v4-r-mittel)",
        padding: 24, marginBottom: 36 }}>
        <div style={{ fontSize: 16, fontWeight: 640, marginBottom: 8 }}>Standorte &amp; Tarifgrenzen</div>
        {STANDORT_BAENDER.length > 0 ? (
          <>
            <div style={{ fontSize: 13.5, color: C.dim, lineHeight: 1.6, marginBottom: 18 }}>
              Gilt nur für Standorte über dem Kontingent der Stufe — die größten zählen
              automatisch dazu, unabhängig von ihrer Größe. Maßgeblich sind Zahl und
              Größe der Standorte über dem Kontingent, nicht das Wachstum an einem Ort; erst ein
              weiterer, eigenständiger Standort ab fünfzehn Personen macht einen Unterschied.
            </div>
            <div style={{ display: "flex", gap: 10, flexWrap: "wrap" }}>
              {STANDORT_BAENDER.map((b, i) => (
                <div key={i} style={{ flex: "1 1 130px", padding: "13px 15px", borderRadius: "var(--v4-r-mittel)",
                  border: `1px solid ${C.line}` }}>
                  <div style={{ fontSize: 12.5, color: C.dim }}>{b.label}</div>
                  <div style={{ fontSize: 19, fontWeight: 600, marginTop: 4,
                    fontVariantNumeric: "tabular-nums",
                    color: b.zuschlag ? C.accent : C.dim }}>{b.zuschlag ? `+${b.zuschlag} €` : "0 €"}<Kennz t={K.standortStaffel} /></div>
                </div>))}
            </div>
          </>
        ) : (
          <div style={{ fontSize: 13.5, color: C.dim, lineHeight: 1.6 }}>
            {standortTarifgrenzenText(W)}
          </div>
        )}
      </div>

      {/* ------------------------ Was dazukommt ------------------------ */}
      <div style={{ display: "grid", gap: 16, marginBottom: 36 }}>
        {[["Betriebsrat",
          "Ein lesender Zugang für die Mitbestimmung ist vorgesehen; er geht nicht in den Preis dieses Rechners ein."],
          ["Wer geplant wird",
            werGeplantWirdText(W)],
          ...(intelligenceUebersichtText(W) ? [["Intelligence (freiwillig)", intelligenceUebersichtText(W)]] : []),
          ["Export in offenen Formaten",
            "Sieben Tabellen als CSV. Eine Dienstplanung ist betriebskritisch — die Frage, wie man wieder herauskommt, gehört an den Anfang."],
          ["Testbetrieb",
            `${K.testTage} Tage, ${K.testKosten} € — ohne Zahlungsdaten, ohne automatische Verlängerung.`
              + (K.testbetrieb ? ` ${K.testbetrieb}.` : "")]].map(
          ([titel, text], i) => (
          <div key={i} style={{ display: "flex", gap: 14, alignItems: "flex-start" }}>
            <span style={{ color: C.accent, flexShrink: 0, display: "flex", marginTop: 2 }}><Icon n="haken" size={17} /></span>
            <div>
              <div style={{ fontSize: 15, fontWeight: 600 }}>{titel}</div>
              <div style={{ fontSize: 13.5, color: C.dim, marginTop: 4,
                lineHeight: 1.55 }}>{text}</div>
            </div>
          </div>))}
      </div>

      {/* SELBSTSTART-1: Knopf und Zusage nur, wenn der Server den Selbststart anbietet (onStarten ist sonst null). */}
      {onStarten && (<>
      <button onClick={onStarten} className="v4-knopf-primaer"
        style={{ width: "100%", padding: 15, fontSize: 15.5, fontWeight: 600, borderRadius: "var(--v4-r-pille)",
          borderStyle: "solid", borderWidth: 1, fontFamily: "inherit",
          cursor: "pointer", marginBottom: 14 }}>
        Betrieb anlegen und testen</button>
      <div style={{ fontSize: 12, color: C.dim, textAlign: "center", marginBottom: 24 }}>
        Keine Zahlungsdaten · {K.testTage} Tage, {K.testKosten} €<Kennz t={K.testbetrieb} />
      </div>
      </>)}

      <button onClick={onZurueck}
        style={{ border: "none", background: "transparent", color: C.accent, fontFamily: "inherit",
          fontSize: 14, fontWeight: 600, cursor: "pointer", padding: "8px 0" }}>
        Zurück</button>
    </div>);
}

function SelbstStarten({ onZurueck, onFertig }) {
  const [name, setName] = useState("");
  const [branche, setBranche] = useState("");
  const [email, setEmail] = useState("");
  const [rollen, setRollen] = useState(["subplaner", "mitarbeiter"]);
  const [laeuft, setLaeuft] = useState(false);
  const [fehler, setFehler] = useState(null);
  const [fertig, setFertig] = useState(null);
  /* W74 (Z14/B3-3): Unter CENTRIC_SELBSTSTART_PERSONENGEBUNDEN entsteht nur der Leitungscode. Ohne Antwort bleibt die
     bisherige Auswahl stehen; der Server entscheidet ohnehin. */
  const [nurLeitung, setNurLeitung] = useState(false);
  /* SELBSTSTART-1: Antwort des Servers (undefined = noch offen, null = keine). Das Formular erscheint nur, wenn der Server den
     Selbststart anbietet, sein Rechtstextstand zu den eingebauten Texten passt und diese frei von Entwurf und Platzhaltern sind. */
  const [modus, setModus] = useState(() => (rechtstexteFreigegeben() ? undefined : null));
  const [angenommen, setAngenommen] = useState(false);
  const [einwFehler, setEinwFehler] = useState(null);
  const [recht, setRecht] = useState(null);
  const bereit = selbststartBereit(modus);
  useEffect(() => {
    if (bereit) return;
    const h = typeof document !== "undefined" ? document.getElementById("einstieg-inhalt") : null;
    if (h && typeof h.focus === "function") h.focus();
  }, [bereit]);
  useEffect(() => {
    if (!rechtstexteFreigegeben()) return undefined;
    let weg = false;
    fetch("/starten/modus").then((a) => a.json().then((d) => (a.ok ? d : null)))
      .then((d) => { if (weg) return; setModus(d || null); if (d && d.personengebunden === true) setNurLeitung(true); },
        () => { if (!weg) setModus(null); });
    return () => { weg = true; };
  }, []);

  const paketHinweis = (id) => (paketBuchbar(id)
    ? "– als Branchenpaket zubuchbar (im Selbststart nicht automatisch gebucht)"
    : "im Pilot nach Freischaltung durch den Betreiber");
  const BRANCHEN = [
    /* G9: nur Nutzbares wird beschrieben. E-6 E6-2 / W29: Zustandstext wird unten dynamisch anhand paketBuchbar ergänzt
       (Zustand 5 → zubuchbar, im Selbststart nicht automatisch gebucht; Zustand 3 → im Pilot nach Freischaltung). */
    ["sicherheit", "Sicherheitsdienst", "Objektschutz, Sachkunde nach § 34a; Posten, Wachbuch, Objektbericht"],
    ["pflege", "Pflege", "Fachkraftquote, Übergabe, Bereichsplanung, Pflegequalifikationen"],
    ["klinik", "Klinik", "Enthält Pflege (Fachkraftquote, Übergabe, Bereichsplanung, Pflegequalifikationen), dazu Bereitschaft und Rufbereitschaft, geteilte Dienste, Funktionsdienste, Rotationen"],
    ["industrie", "Produktion", "Die Grundfunktionen; Anlagen, Maschinenqualifikationen, Kontischicht"],
    ["sonstige", "Etwas anderes", "Die Grundfunktionen ohne Branchenzusatz"],
  ].map(([id, titel, text]) => [id, titel, id === "sonstige" ? text : `${text} ${paketHinweis(id)}`]);
  const ROLLENNAMEN = { leitung: "Organisationsleitung", planer: "Planung",
    subplaner: "Schichtverantwortung", mitarbeiter: "Beschäftigte", betriebsrat: "Betriebsrat" };

  const starten = async () => {
    if (!name.trim() || !branche || laeuft || !bereit) return;
    /* Ohne Zustimmung geht nichts hinaus; der Hinweis steht sichtbar am Feld statt eines stumm gesperrten Knopfs. */
    if (!angenommen) { setEinwFehler(EINWILLIGUNG_FEHLT); return; }
    setLaeuft(true); setFehler(null);
    try {
      const a = await fetch("/starten", { method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ name: name.trim(), branche, email: email.trim(), ...(nurLeitung ? {} : { rollen }),
          einwilligung: selbststartEinwilligung() }) });
      let d = null;
      try { d = await a.json(); } catch { /* keine JSON-Antwort */ }
      if (!a.ok || !d) throw new Error(demoFehlerMeldung((d && (d.text || d.fehler)) || "", "Das hat nicht geklappt. Bitte versuche es erneut."));
      setFertig(d);
    } catch (e) { setFehler(demoFehlerMeldung(e, "Das hat nicht geklappt. Bitte versuche es erneut.")); }
    finally { setLaeuft(false); }
  };

  if (fertig) return (
    <div>
      <div id="einstieg-inhalt" tabIndex={-1} style={{ padding: "22px 24px", borderRadius: "var(--v4-r-mittel)", background: C.okLight,
        border: `1px solid ${C.line}`, marginBottom: 24 }}>
        <div style={{ fontSize: 19, fontWeight: 640, marginBottom: 7 }}>
          {name.trim()} steht bereit</div>
        <div style={{ fontSize: 14.5, color: C.dim, lineHeight: 1.6 }}>
          Der Betrieb ist leer — kein Beispielpersonal, keine erfundenen Dienstpläne.
          Beim ersten Öffnen führt dich eine Tour durch alles Nötige.
        </div>
        {fertig.einladen && fertig.hinweis && (
          <div style={{ fontSize: 14.5, color: C.dim, lineHeight: 1.6, marginTop: 7 }}>{fertig.hinweis}</div>)}
      </div>

      <div className="v4-karte" style={{ ...GLAS_KARTE, padding: 24, marginBottom: 20 }}>
        <div style={{ fontSize: 13.5, color: C.danger, lineHeight: 1.55, marginBottom: 18,
          fontWeight: 550 }}>
          Notier dir die Codes jetzt. Sie werden nur als Prüfsumme gespeichert
          und lassen sich nicht wiederherstellen.
        </div>
        {fertig.zugaenge.map((z, i) => (
          <div key={i} style={{ display: "flex", alignItems: "center", gap: 14,
            padding: "13px 0", borderTop: i ? `1px solid ${C.line}` : "none" }}>
            <span style={{ flex: 1, fontSize: 14.5, fontWeight: 550 }}>
              {ROLLENNAMEN[z.rolle] || z.rolle}</span>
            <code style={{ fontSize: 15, fontWeight: 700, letterSpacing: ".07em",
              padding: "8px 13px", borderRadius: "var(--v4-r-klein)", background: C.bg,
              border: `1px solid ${C.line}`, fontVariantNumeric: "tabular-nums" }}>{z.code}</code>
          </div>))}
        <button onClick={() => {
          const txt = [`CENTRIC — Zugänge für ${name.trim()}`, "",
            ...fertig.zugaenge.map((z) => `${(ROLLENNAMEN[z.rolle] || z.rolle).padEnd(24)} ${z.code}`),
            "", ANWENDUNG_URL,
            `Testzeitraum: ${fertig.testtage} Tage.`].join("\n");
          const b = new Blob([txt], { type: "text/plain;charset=utf-8" });
          const u = URL.createObjectURL(b);
          const a = document.createElement("a");
          a.href = u; a.download = `centric-zugaenge.txt`; a.click();
          setTimeout(() => URL.revokeObjectURL(u), 1000);
        }} style={{ marginTop: 18, padding: "11px 18px", borderRadius: "var(--v4-r-pille)",
          border: `1px solid ${C.line}`, background: "transparent", color: C.text,
          fontFamily: "inherit", fontSize: 14, fontWeight: 600, cursor: "pointer" }}>
          Als Datei sichern</button>
      </div>

      <div style={{ fontSize: 13, color: C.dim, lineHeight: 1.6, marginBottom: 22 }}>
        Der Testzeitraum läuft {fertig.testtage} Tage. {email.trim() ? "Danach melden wir uns — oder du meldest dich, wenn es passt."
          : "Du hast keine E-Mail-Adresse angegeben: Melde dich, wenn es passt."}
      </div>

      <button onClick={() => onFertig(fertig.zugaenge[0].code)} className="v4-knopf-primaer"
        style={{ width: "100%", padding: 15, fontSize: 15.5, fontWeight: 600, borderRadius: "var(--v4-r-pille)",
          borderStyle: "solid", borderWidth: 1, fontFamily: "inherit",
          cursor: "pointer" }}>
        Mit der Organisationsleitung anmelden</button>
    </div>);

  return (
    <div>
      <h1 id="einstieg-inhalt" tabIndex={-1} style={{ fontSize: 30, fontWeight: 300, letterSpacing: "-.04em", margin: "0 0 10px" }}>
        Selbst starten</h1>
      <p style={{ fontSize: 15, color: C.dim, lineHeight: 1.6, margin: "0 0 12px", maxWidth: 520 }}>
        Kein Verkaufsgespräch, keine Zahlungsdaten. Drei Angaben, dann steht dein
        Betrieb — leer, mit geführter Tour.
      </p>

      {/* Was der Interessent nach welcher Zeit hat. Das sagt mehr als jede
          Funktionsliste, weil es den Weg beschreibt statt den Umfang. */}
      <div style={{ display: "grid", gap: 11, margin: "0 0 30px", maxWidth: 520 }}>
        {[["Nach 15 Minuten", "steht deine Schichtfolge — aus einem der neun geprüften Modelle."],
          ["Nach einer Stunde", "ist dein Personal drin und der erste Monat gerechnet."],
          ["Nach der ersten Woche", "bestätigt dein Team die Zeiten selbst."],
          ["Am Monatsende", "liegt die Lohnausgabe fertig da — eine Datei statt sechs Mails."]].map(
          ([wann, was], i) => (
          <div key={i} style={{ display: "flex", gap: 13, fontSize: 14, lineHeight: 1.55 }}>
            <span style={{ color: C.accent, fontWeight: 700, flexShrink: 0, minWidth: 118 }}>{wann}</span>
            <span style={{ color: C.dim }}>{was}</span>
          </div>))}
      </div>

      {!bereit ? (
        <Hinweis F={C}><span data-selbststart-zu="">{modus === undefined ? "Wird geladen …"
          : "Der Selbststart ist derzeit nicht verfügbar. Zugang gibt es nur mit Zugangscode."}</span></Hinweis>
      ) : (
      <div className="v4-karte" style={{ ...GLAS_KARTE, padding: 26, display: "grid", gap: 20 }}>
        <div>
          <label htmlFor="betrieb-name" style={{ display: "block", fontSize: 12.5, fontWeight: 600,
            color: C.dim, marginBottom: 7 }}>Wie heißt dein Betrieb?</label>
          <input id="betrieb-name" className="v4-feld-eingabe" value={name} autoFocus onChange={(e) => setName(e.target.value)}
            placeholder="z. B. Nordwacht Sicherheitsdienste"
            style={{ width: "100%", padding: "13px 15px", fontSize: 16, borderRadius: "var(--v4-r-mittel)",
              border: `1px solid ${C.steuer}`, fontFamily: "inherit", boxSizing: "border-box",
              color: C.text }} />
        </div>

        <div>
          <div id="branche-titel" style={{ display: "block", fontSize: 12.5, fontWeight: 600,
            color: C.dim, marginBottom: 9 }}>Was für ein Betrieb ist das?</div>
          {/* Gruppe mit Titel; die gewählte Branche steht als aria-pressed, nicht nur in der Farbe (WCAG 1.4.1). */}
          <div role="group" aria-labelledby="branche-titel" style={{ display: "grid", gap: 9 }}>
            {BRANCHEN.map(([id, label, text]) => (
              <button key={id} type="button" aria-pressed={branche === id} onClick={() => setBranche(id)}
                style={{ display: "block", width: "100%", textAlign: "left", cursor: "pointer",
                  padding: "13px 16px", borderRadius: "var(--v4-r-mittel)", fontFamily: "inherit",
                  border: `1px solid ${branche === id ? C.accent : C.line}`,
                  background: branche === id ? C.accentLight : "transparent", color: C.text }}>
                <span style={{ display: "block", fontSize: 14.5, fontWeight: 600 }}>{label}</span>
                <span style={{ display: "block", fontSize: 12.5, color: C.dim, marginTop: 3,
                  lineHeight: 1.45 }}>{text}</span>
              </button>))}
          </div>
        </div>

        {nurLeitung && (
          <div style={{ fontSize: 12.5, color: C.dim, lineHeight: 1.5 }}>
            Es entsteht nur der Zugang der Organisationsleitung. Weitere Personen lädt sie nach der Anmeldung
            persönlich ein.
          </div>)}

        {!nurLeitung && (
        <div>
          <div id="zugaenge-titel" style={{ display: "block", fontSize: 12.5, fontWeight: 600,
            color: C.dim, marginBottom: 9 }}>Welche Zugänge brauchst du?</div>
          <div id="zugaenge-hinweis" style={{ fontSize: 12.5, color: C.dim, marginBottom: 11, lineHeight: 1.5 }}>
            Organisationsleitung und Planung entstehen immer. Weitere kannst du
            gleich mitnehmen, um die anderen Blickwinkel zu sehen.
          </div>
          <div role="group" aria-labelledby="zugaenge-titel" aria-describedby="zugaenge-hinweis" style={{ display: "grid", gap: 8 }}>
            {[["subplaner", "Schichtverantwortung"], ["mitarbeiter", "Beschäftigte"],
              ["betriebsrat", "Betriebsrat"]].map(([id, label]) => (
              <label key={id} style={{ display: "flex", alignItems: "center", gap: 11,
                padding: "10px 14px", borderRadius: "var(--v4-r-mittel)", cursor: "pointer",
                border: `1px solid ${rollen.includes(id) ? C.accent : C.line}`,
                background: rollen.includes(id) ? C.accentLight : "transparent" }}>
                <input type="checkbox" checked={rollen.includes(id)}
                  onChange={(e) => setRollen(e.target.checked
                    ? [...rollen, id] : rollen.filter((x) => x !== id))}
                  style={{ width: 17, height: 17, accentColor: C.accent }} />
                <span style={{ fontSize: 14 }}>{label}</span>
              </label>))}
          </div>
        </div>)}

        <div>
          <label htmlFor="betrieb-email" style={{ display: "block", fontSize: 12.5, fontWeight: 600,
            color: C.dim, marginBottom: 7 }}>E-Mail (freiwillig)</label>
          <input id="betrieb-email" className="v4-feld-eingabe" type="email" value={email} onChange={(e) => setEmail(e.target.value)}
            placeholder="damit wir dich erreichen können"
            style={{ width: "100%", padding: "13px 15px", fontSize: 16, borderRadius: "var(--v4-r-mittel)",
              border: `1px solid ${C.steuer}`, fontFamily: "inherit", boxSizing: "border-box",
              color: C.text }} />
        </div>

        <EinwilligungFeld F={C} id="selbst-einwilligung" angenommen={angenommen}
          onAendern={(b) => { setAngenommen(b); if (b) setEinwFehler(null); }} fehler={einwFehler} onLesen={setRecht} />

        {fehler && (
          <div role="alert" style={{ padding: "13px 16px", borderRadius: "var(--v4-r-mittel)",
            background: C.dangerLight, color: C.danger, fontSize: 13.5, lineHeight: 1.5 }}>
            {fehler}</div>)}

        <button onClick={starten} className="v4-knopf-primaer" disabled={!name.trim() || !branche || laeuft}
          style={{ width: "100%", padding: 15, fontSize: 15.5, fontWeight: 600, borderRadius: "var(--v4-r-pille)",
            borderStyle: "solid", borderWidth: 1, fontFamily: "inherit",
            cursor: name.trim() && branche && !laeuft ? "pointer" : "default" }}>
          {laeuft ? "Wird angelegt …" : "Betrieb anlegen"}</button>

        <div style={{ fontSize: 12, color: C.dim, textAlign: "center", lineHeight: 1.5 }}>
          Kostenlos · Keine Zahlungsdaten · {TESTTAGE} Tage Testzeitraum
        </div>
        {recht && <RechtFenster start={recht} onClose={() => setRecht(null)} />}
      </div>)}

      <button onClick={onZurueck}
        style={{ border: "none", background: "transparent", color: C.accent, fontFamily: "inherit",
          fontSize: 14, fontWeight: 600, cursor: "pointer", marginTop: 10, padding: "8px 0" }}>
        Zurück
      </button>
    </div>);
}

/* WP-18: Einlösen einer Einladung auf der Anmeldeseite (hier statt oben, fern der Kopfzeilen anderer Arbeit). */
import { EinladungEinstieg, EinladungWaehrendAnmeldung, mitgebrachteEinladung } from "./ansichten/einladungen.jsx";
/* W5: Konto mit E-Mail und Passwort (Registrierung, Bestätigungslink, erstes Passwort, Arbeitsbereich) — src/konto.jsx. */
import { KontoEinstieg, VerifizierenSeite, ZuruecksetzenSeite, EinwilligungFeld, Hinweis, Fehler, rechtstexteFreigegeben, selbststartBereit, selbststartEinwilligung, EINWILLIGUNG_FEHLT } from "./konto.jsx";
import { istVerifizierungsAdresse, istZuruecksetzAdresse } from "./lib/konto-api.js";

function Einstieg() {
  const [an, setAn] = useState(SP.angemeldet());
  /* Erscheinungsbild des Einstiegs (V4): Nutzereinstellung dieses Geräts, sonst
     Systemeinstellung, sonst hell (v4/thema.js). Ohne feste Wahl folgt die Seite
     einer Umstellung des Systems; nach der Anmeldung übernimmt die Anwendung. */
  const [, setThemaZaehler] = useState(0);
  useEffect(() => {
    if (an) { v4EinstiegVerlassen(); return undefined; }
    v4EinstiegAnwenden();
    const w = v4ThemaGemerkt();
    if (w === "hell" || w === "dunkel") return undefined;
    return v4SystemthemaBeobachten(() => { v4EinstiegAnwenden(); setThemaZaehler((n) => n + 1); });
  }, [an]);
  /* Solange dies falsch ist, liegt die Startsequenz über der Seite. */
  const [gestartet, setGestartet] = useState(false);
  /* Die Dauer der Markenreise, gesetzt sobald sie beginnt — zugleich das
     Zeichen, dass die Seite darunter aufblenden darf. */
  const [enthuellung, setEnthuellung] = useState(null);
  const [code, setCode] = useState("");
  const [fehler, setFehler] = useState(null);
  const [demoFehler, setDemoFehler] = useState(null);
  const [laeuft, setLaeuft] = useState(false);
  const [aktiverDemoId, setAktiverDemoId] = useState(null);
  const [begruessung, setBegruessung] = useState(null);
  const [demos, setDemos] = useState(null);
  const [website] = useState(() => !an && !SITZUNGSENDE_BEIM_START ? websiteEinstieg(window.location) : null);
  const [demosOffen, setDemosOffen] = useState(website?.demo === true);
  /* B-L4: nach dem Sitzungsende (src/app/sitzungsende.js) gleich die Anmeldung mit Code und dem Hinweis. */
  const [mitCode, setMitCode] = useState(!!SITZUNGSENDE_BEIM_START);
  /* Konto-Nutzer sehen nach dem Sitzungsende zuerst ihren Anmeldeweg, nicht das Codefeld. */
  const [kontoZuerst, setKontoZuerst] = useState(SITZUNGSENDE_KONTO);
  const [betreiber, setBetreiber] = useState(false);
  const [selbst, setSelbst] = useState(false);
  const [preise, setPreise] = useState(false);
  /* SELBSTSTART-1: „Selbst starten“ und „Betrieb anlegen und testen“ gibt es nur, wenn der Server den Selbststart anbietet
     (GET /starten/modus, wie konto.jsx mit dem Angebot der Registrierung) und die eingebauten Rechtstexte dazu passen. */
  const [selbstOffen, setSelbstOffen] = useState(false);
  useEffect(() => {
    if (!rechtstexteFreigegeben()) return undefined;
    let weg = false;
    fetch("/starten/modus").then((a) => a.json().then((d) => (a.ok ? d : null)))
      .then((d) => { if (!weg) setSelbstOffen(selbststartBereit(d)); }, () => {});
    return () => { weg = true; };
  }, []);
  const [merken, setMerken] = useState(SP.wirdGemerkt());
  /* W5: Bestätigungslink aus der Mail (CENTRIC_BASIS + /verifizieren#token=…) — eigene Seite vor allem anderen. */
  const [verifizieren, setVerifizieren] = useState(() => istVerifizierungsAdresse(window.location.pathname)
    || istZuruecksetzAdresse(window.location.pathname));
  /* Rücksetzlink aus der Mail (CENTRIC_BASIS + /zuruecksetzen#token=…) — dieselbe Stelle, eigene Seite. */
  const [zuruecksetzen] = useState(() => istZuruecksetzAdresse(window.location.pathname));
  const [kontoStart, setKontoStart] = useState(null);
  /* WP-32b: Betreibercode mit zweitem Faktor — erst nach Rückfrage des Servers sichtbar. */
  const [zfNoetig, setZfNoetig] = useState(false);
  const [zfCode, setZfCode] = useState("");
  /* SI-P4: Einrichtung des zweiten Faktors für den eigenen Zugangscode. */
  const [zfVerwalten, setZfVerwalten] = useState(false);
  /* WR-6: Verweis „Zugang verloren" im Feld für den Code aus der App öffnet den Verlustweg gleich aufgeklappt. */
  const [zfVerlust, setZfVerlust] = useState(0);
  /* Solange ein einmalig angezeigter Wert (neues Geheimnis, Wiederherstellungscodes, Abschlusstoken) sichtbar ist, darf der Bereich nicht geschlossen werden. */
  const verlustSperre = useVerlustSperre();
  /* § 5 DDG verlangt „leicht erkennbar, unmittelbar erreichbar und
     ständig verfügbar". Das gilt für die öffentliche Seite zuerst — hier
     steht jemand, der die Anwendung noch gar nicht betreten hat. */
  const [recht, setRecht] = useState(null);
  const fuss = <div className="c16-fuss-wrap">
    <RechtLeiste onOeffnen={setRecht} style={{ marginTop: 28, paddingTop: 18,
      borderTop: `1px solid ${C.line}` }} />
    {recht && <RechtFenster start={recht} onClose={() => setRecht(null)} />}
  </div>;

  /* Der Aufruf läuft längst — hier wird nur noch sein Ergebnis abgeholt.
     Ein zweiter SP.demos() an dieser Stelle wäre eine zweite Anfrage und
     träfe zudem später ein als die Sequenz, die auf ihn wartet. */
  useEffect(() => { if (!an) demosBereit.then(setDemos, () => setDemos([])); }, [an]);

  const rueckFokus = useRef(null);
  const merkeAusloeser = (e) => {
    rueckFokus.current = (e && e.currentTarget) || (typeof document !== "undefined" ? document.activeElement : null);
  };
  const fokusZurueck = (ersatz) => {
    const ziel = rueckFokus.current;
    rueckFokus.current = null;
    setTimeout(() => {
      if (ziel && ziel.isConnected && typeof ziel.focus === "function") { ziel.focus(); return; }
      if (ersatz && typeof document !== "undefined") {
        const k = document.querySelector(ersatz);
        if (k && typeof k.focus === "function") k.focus();
      }
    }, 0);
  };
  useEffect(() => {
    if (an && !verifizieren) return undefined;
    const beiTaste = (e) => {
      if (e.key !== "Escape" || e.defaultPrevented || recht) return;
      const einl = typeof document !== "undefined"
        ? document.querySelector('.c15-hintergrund main button[aria-expanded="true"]:not([aria-controls])')
        : null;
      if (einl) {
        e.preventDefault();
        einl.click();
        if (typeof einl.focus === "function") einl.focus();
        return;
      }
      if (preise) { e.preventDefault(); setPreise(false); fokusZurueck("[data-preise-ausloeser]"); return; }
      if (selbst && !laeuft) { e.preventDefault(); setSelbst(false); fokusZurueck("[data-selbst-ausloeser]"); return; }
      if (demosOffen && !laeuft) { e.preventDefault(); setDemosOffen(false); fokusZurueck("[data-demo-summary]"); return; }
      if (betreiber && !laeuft && !verlustSperre) {
        e.preventDefault();
        setBetreiber(false); setMitCode(false); setFehler(null);
        fokusZurueck("[data-betreiber-ausloeser]");
      }
    };
    window.addEventListener("keydown", beiTaste);
    return () => window.removeEventListener("keydown", beiTaste);
  }, [an, verifizieren, recht, preise, selbst, demosOffen, laeuft, verlustSperre, betreiber]);

  const oeffne = (versprechen, demoId = null) => {
    appVorladen();
    setLaeuft(true); setAktiverDemoId(demoId);
    if (demoId) setDemoFehler(null); else setFehler(null);
    versprechen
      .then((d) => { verlustHalter.leeren(); setAktiverDemoId(null); setBegruessung(d); setTimeout(() => setAn(true), 800); })
      .catch((e) => {
        /* W3: Pflicht ohne eingerichteten Faktor — Einrichtung aufklappen statt eines Codefelds ohne Code (anmeldeFaktorLage). */
        const lage = anmeldeFaktorLage(e);
        if (demoId) setDemoFehler(demoFehlerMeldung(lage.text || e));
        else setFehler(demoFehlerMeldung(lage.text || e));
        setLaeuft(false); setAktiverDemoId(null);
        /* Der Knopf war während der Prüfung gesperrt und verliert dabei den Fokus: nach einer Abweisung zurück ins Codefeld oder auf die geklickte Demo-Karte (Wiederholen ohne Maus). */
        if (!lage.codeFeld) setTimeout(() => {
          const feld = (demoId ? document.querySelector(`button[data-demo-id="${demoId}"]`) : null)
            || document.getElementById("code");
          if (feld && typeof feld.focus === "function") feld.focus();
        }, 0);
        if (lage.codeFeld) { setZfNoetig(true); setZfCode(""); }
        if (lage.einrichtungOffen) setZfVerwalten(true); });
  };
  /* Nach dem Einlösen einer Einladung: den Code ins Anmeldefeld übernehmen — angemeldet wird erst mit „Anmelden“. */
  const zurAnmeldung = (neu) => {
    appVorladen();
    setKontoZuerst(false); setMitCode(true); setBetreiber(false); setFehler(null); setCode(String(neu).toUpperCase());
    setTimeout(() => { const feld = document.getElementById("code"); if (feld) feld.focus(); }, 0);
  };
  const senden = () => { if (code.trim() && !laeuft)
    oeffne(SP.anmelden(code.trim().toUpperCase(), merken, zfNoetig ? zfCode.trim() : undefined)); };

  /* Die Seite wird gebaut, während die Startsequenz noch darüberliegt.
     Sie ist damit fertig, sobald die Sequenz hochfährt — der Sinn der
     Übung: die zwei Sekunden gehören der Marke, nicht dem Warten. */
  const seite = (() => {
  if (an && !verifizieren) return <><AnwendungsFehlerSchutz><React.Suspense fallback={null}><App /></React.Suspense></AnwendungsFehlerSchutz>{EINLADUNG_BEIM_ANGEMELDETEN && <EinladungWaehrendAnmeldung F={C} />}</>;

  if (preise) return (
    <div className="c15-hintergrund" style={SEITE}>
      <style>{EINSTIEG_STIL}</style>
      <Sprunglink />
      <div aria-hidden="true" style={VERLAUF} />
      <div style={{ width: "min(760px, 100%)", margin: "0 auto" }}>
        <Markenzeile />
        <Preise onZurueck={() => { setPreise(false); fokusZurueck("[data-preise-ausloeser]"); }}
          onStarten={selbstOffen ? () => { setPreise(false); setSelbst(true); } : null} />
        {fuss}
      </div>
    </div>);

  if (selbst) return (
    <div className="c15-hintergrund" style={SEITE}>
      <style>{EINSTIEG_STIL}</style>
      <Sprunglink />
      <div aria-hidden="true" style={VERLAUF} />
      <div style={{ width: "min(680px, 100%)", margin: "0 auto" }}>
        <Markenzeile />
        <SelbstStarten onZurueck={() => { setSelbst(false); fokusZurueck("[data-selbst-ausloeser]"); }}
          onFertig={(code) => { appVorladen(); setSelbst(false); setCode(code); }} />
        {fuss}
      </div>
    </div>);

  /* Nach Gruppen ordnen, damit zusammengehörige Zugänge beieinander stehen */
  const gruppenListe = demosGruppieren(demos);

  const schmalEinstieg = verifizieren || kontoZuerst;
  const demoBremse = !betreiber && ((demos && demos.status === 429) || SP.demosWartezeit()?.status === 429);

  return (
    <div className="c15-hintergrund" style={SEITE}>
      <style>{EINSTIEG_STIL}</style>
      <Sprunglink />
      <div aria-hidden="true" style={VERLAUF} />
      <main style={{ width: "min(680px, 100%)", margin: "0 auto" }}>
        <div className={schmalEinstieg ? "c15-einstieg-schmal" : "c16-einstieg-fluss"}>

        <Markenzeile />
        <div id="einstieg-inhalt" tabIndex={-1} />

        {verifizieren ? (zuruecksetzen ? (
          <ZuruecksetzenSeite F={C} onFertig={() => {
            try { window.history.replaceState(null, "", "/"); } catch { /* egal */ }
            setVerifizieren(false); setKontoStart("anmelden"); }} />
        ) : (
          <VerifizierenSeite F={C} onFertig={() => {
            try { window.history.replaceState(null, "", "/"); } catch { /* egal */ }
            setVerifizieren(false); setKontoStart("anmelden"); }} />)
        ) : begruessung ? (
          <div className="v4-karte c16-einstieg-karte" style={{ ...GLAS_KARTE, padding: "44px 28px", textAlign: "center" }}>
            <div style={{ color: C.ok, marginBottom: 14, display: "flex", justifyContent: "center" }}><Icon n="kreis-haken" size={40} /></div>
            <div style={{ fontSize: 19, fontWeight: 640, marginBottom: 7 }}>{begruessung.name}</div>
            <div style={{ fontSize: 14.5, color: C.dim }}>
              {ROLLENNAME[begruessung.rolle] || begruessung.rolle} — wird geöffnet …</div>
          </div>
        ) : kontoZuerst ? (
          <KontoEinstieg F={C} start="anmelden" hinweis={SITZUNGSENDE_BEIM_START} onCode={() => setKontoZuerst(false)} />
        ) : (<>
          {/* 1. Reguläre Anmeldung & 2. Zugangscode eingeben — sofort über dem Falz sichtbar */}
          <div className="v4-karte c16-einstieg-karte" style={GLAS_KARTE}>
            <h1 style={{ fontSize: 26, fontWeight: 300, letterSpacing: "-.04em", margin: "0 0 6px" }}>
              {betreiber ? "Betreiberkonsole" : "Anmelden"}</h1>
            <p style={{ fontSize: 13.5, color: C.dim, lineHeight: 1.5, margin: "0 0 18px" }}>
              {betreiber
                ? "Für die Verwaltung von Mandanten, Zugängen und Rechnungen. Die Sitzung läuft nach zwei Stunden ab."
                : "Melde dich mit deinem Zugangscode oder einem bestehenden E-Mail-Konto an."}
            </p>
            {!betreiber && !mitCode && website && (!website.demo || demos?.length > 0) && (
              <p className="c16-selbst-ruhig">{website.text}{" "}
                {!website.demo && <button type="button" className="c16-preise-link"
                  onClick={(e) => { merkeAusloeser(e); setPreise(true); }}>Preise ansehen</button>}
              </p>)}
            {SITZUNGSENDE_BEIM_START && (
              <p id="sitzungsende-hinweis" role="status" style={{ fontSize: 13.5, color: C.text, lineHeight: 1.55, margin: "-8px 0 16px" }}>
                {SITZUNGSENDE_BEIM_START}</p>)}
            <label htmlFor="code" style={{ display: "block", fontSize: 12.5, fontWeight: 600,
              color: C.dim, marginBottom: 6 }}>Zugangscode</label>
            <input id="code" className="v4-feld-eingabe" {...CODEFELD} value={code} autoFocus autoCapitalize="characters"
              aria-describedby={SITZUNGSENDE_BEIM_START ? "sitzungsende-hinweis" : undefined}
              onChange={(e) => { const w = e.target.value.toUpperCase(); setCode(w); if (w.trim()) appVorladen(); }}
              onKeyDown={(e) => e.key === "Enter" && !e.nativeEvent.isComposing && e.keyCode !== 229 && senden()}
              placeholder="XXXX-XXXX-XXXX"
              style={{ width: "100%", padding: "13px 15px", fontSize: 17, borderRadius: "var(--v4-r-mittel)",
                border: `1px solid ${fehler ? C.danger : C.steuer}`, fontFamily: "inherit",
                letterSpacing: ".06em", fontVariantNumeric: "tabular-nums", boxSizing: "border-box",
                color: C.text }} />
            {zfNoetig && <ZweifaktorFeld wert={zfCode} setWert={setZfCode} senden={senden} F={C} />}
            {zfNoetig && !betreiber && (
              <button type="button" onClick={() => { setZfVerwalten(true); if (!verlustSperre) setZfVerlust((n) => n + 1); }}
                style={{ border: "none", background: "transparent", color: C.accent, fontFamily: "inherit",
                  fontSize: 13.5, fontWeight: 600, cursor: "pointer", marginTop: 6, padding: "8px 0", minHeight: 44, display: "block",
                  textAlign: "left" }}>
                Gerät oder Wiederherstellungscodes verloren?</button>)}
            {fehler && (
              <div role="alert" style={{ display: "flex", gap: 8, marginTop: 10, fontSize: 13,
                color: C.danger, lineHeight: 1.45 }}>
                <span style={{ display: "flex", flexShrink: 0, marginTop: 1 }}><Icon n="warnung" size={16} /></span><span>{fehler}</span></div>)}
            <button onClick={senden} className="v4-knopf-primaer" disabled={!code.trim() || laeuft}
              style={{ width: "100%", marginTop: 14, padding: 13, fontSize: 15, fontWeight: 600,
                borderRadius: "var(--v4-r-pille)", borderStyle: "solid", borderWidth: 1, fontFamily: "inherit",
                cursor: code.trim() && !laeuft ? "pointer" : "default" }}>
              {laeuft ? "Wird geprüft …" : "Anmelden"}</button>

            {/* Ohne dieses Häkchen endet der Zugang mit dem Schließen des
                Fensters. Das ist die richtige Voreinstellung: An einem
                Stationsrechner soll nicht der Nächste im Plan des Vorigen
                landen. */}
            <label style={{ display: "flex", alignItems: "flex-start", gap: 10, marginTop: 12,
              cursor: "pointer", fontSize: 13, color: C.dim, lineHeight: 1.45 }}>
              <input type="checkbox" checked={merken}
                onChange={(e) => setMerken(e.target.checked)}
                style={{ width: 24, height: 24, marginTop: 1, accentColor: C.accent,
                  cursor: "pointer", flexShrink: 0 }} />
              <span>
                <span style={{ display: "block", fontWeight: 550, color: C.text }}>
                  Zugang auf diesem Gerät merken</span>
                <span style={{ display: "block", marginTop: 2 }}>
                  Nur auf einem Gerät, das niemand sonst benutzt. Ohne Häkchen musst du
                  dich nach dem Schließen erneut anmelden. Leitung, Planung und Kunde
                  werden nur mit eingerichtetem zweitem Faktor gemerkt.</span>
              </span>
            </label>

            {betreiber && (
              <button type="button" onClick={() => { setBetreiber(false); setMitCode(false); setFehler(null); fokusZurueck("[data-betreiber-ausloeser]"); }}
                style={{ border: "none", background: "transparent", color: C.accent,
                  fontFamily: "inherit", fontSize: 13.5, fontWeight: 600, cursor: "pointer",
                  marginTop: 6, padding: "8px 0", minHeight: 44, display: "block" }}>
                Zurück zur Anmeldung</button>)}

            {/* SI-P4: zweiter Faktor für den eigenen Zugangscode (Leitung, Planung, Kunde). */}
            <button onClick={() => setZfVerwalten((v) => !v)} disabled={zfVerwalten && verlustSperre}
              style={{ border: "none", background: "transparent", color: C.accent,
                fontFamily: "inherit", fontSize: 13.5, fontWeight: 600, cursor: zfVerwalten && verlustSperre ? "default" : "pointer",
                opacity: zfVerwalten && verlustSperre ? 0.55 : 1, marginTop: 4, padding: "6px 0", display: "block", textAlign: "left" }}>
              {zfVerwalten ? (verlustSperre ? "Schließen erst nach dem Sichern des angezeigten Werts" : "Zwei-Faktor-Einrichtung schließen")
                : "Zweiten Faktor einrichten oder verwalten"}</button>
            {zfVerwalten && <ZugangZweifaktor key={zfVerlust} F={C} verlustStart={zfVerlust > 0 && !betreiber} betreiber={betreiber}
              onEingerichtet={() => setFehler(fehlerNachEinrichtung)} />}
          </div>

          {/* 1. Weiteres bestehendes Anmeldeverfahren: E-Mail und Passwort */}
          <div className="c16-konto-zeile">
            <KontoEinstieg key={kontoStart || "zu"} F={C} start={kontoStart} />
          </div>
        </>)}

        {/* 3. Einladung einlösen (persönlicher Zugangscode) */}
        {!begruessung && !verifizieren && (
          <div className="c16-einladung-zeile">
            <EinladungEinstieg F={C} onAnmelden={zurAnmeldung} />
          </div>)}

        {/* 4. CENTRIC ausprobieren / Beispielbetrieb öffnen — kompakt eingeklappt, alle Rollen erhalten */}
        {!begruessung && !verifizieren && demoBremse && (
          <div className="v4-hinweis v4-hinweis-warn" role="status" data-demos-bremse="">
            <span className="v4-hinweis-symbol" aria-hidden="true"><Icon n="warnung" size={18} /></span>
            <span>{(demos && demos.hinweis) || SP.demosWartezeit()?.hinweis}</span>
          </div>)}

        {!begruessung && !verifizieren && demos === null && (
          <div className="c16-demo-panel" aria-busy="true">
            <div className="c16-demo-summary">
              <span className="c16-demo-summary-icon" aria-hidden="true"><Icon n="raster" size={16} /></span>
              <span className="c16-demo-summary-text">
                <span className="c16-demo-summary-titel">CENTRIC ausprobieren</span>
                <span className="c16-demo-summary-unter">Beispielbetriebe werden geladen …</span>
              </span>
            </div>
          </div>)}

        {!begruessung && !verifizieren && demos && demos.length > 0 && !mitCode && (
          <details className="c16-demo-panel" open={demosOffen} data-demo-panel=""
            onToggle={(e) => setDemosOffen(e.currentTarget.open)}>
            <summary className="c16-demo-summary" data-demo-summary="">
              <span className="c16-demo-summary-icon" aria-hidden="true"><Icon n="raster" size={16} /></span>
              <span className="c16-demo-summary-text">
                <span className="c16-demo-summary-titel">CENTRIC ausprobieren</span>
                <span className="c16-demo-summary-unter">
                  Beispielbetrieb öffnen ({demos.length} {demos.length === 1 ? "Zugang" : "Zugänge"})
                </span>
              </span>
              <span className="c16-demo-chevron" aria-hidden="true"><Icon n="chevron-rechts" size={18} /></span>
            </summary>
            <div className="c16-demo-koerper">
              <h2 className="c16-demo-kopf">Oder erst umsehen</h2>
              <p className="c16-demo-einleitung">
                Fertig eingerichtete Beispielbetriebe zum Durchklicken. Antippen genügt,
                kein Code nötig — jede Rolle zeigt einen anderen Blickwinkel auf denselben Plan.
              </p>

              {/* Sonst bliebe ein abgewiesener Demozugang (429, kein Netz) ohne jede Meldung. */}
              <Fehler text={demoFehler} F={C} />

              {gruppenListe.map(([gruppe, liste], gi) => {
                const gruppenId = `demo-gruppe-${gi}`;
                return (
                <section key={gruppe} aria-labelledby={gruppenId} className="c15-demo-gruppe">
                  <h3 id={gruppenId} className="c15-demo-titel">{gruppe}</h3>
                  <div className={`c15-demo-raster${liste.length > 1 ? " c15-demo-raster-mehr" : ""}`}>
                    {liste.map((d) => {
                      const rollenTitel = ROLLENNAME[d.rolle] || d.rolle;
                      const betriebName = typeof d.name === "string" && d.name.trim() && d.name.trim() !== rollenTitel
                        ? d.name.trim() : null;
                      return (
                      <button key={d.id} type="button" disabled={laeuft}
                        data-demo-id={d.id}
                        aria-busy={aktiverDemoId === d.id ? "true" : undefined}
                        className="c15-demo-karte"
                        onKeyDown={demoKartenTastatur}
                        onClick={() => oeffne(SP.demoOeffnen(d.id, merken), d.id)}
                        style={{ borderRadius: "var(--v4-r-gross)",
                          transition: ruhig() ? "none" : "border-color .14s, background-color .14s" }}>
                        <span style={{ width: 40, height: 40, borderRadius: "var(--v4-r-mittel)", flexShrink: 0,
                          display: "flex", alignItems: "center", justifyContent: "center" }}
                          aria-hidden="true" className="c15-demo-kuerzel">
                          {(ROLLENNAME[d.rolle] || "?").slice(0, 2).toUpperCase()}</span>
                        <span className="c15-demo-inhalt">
                          <span className="c15-demo-rolle">
                            {rollenTitel}</span>
                          {betriebName && (
                            <span className="c15-demo-betrieb">{betriebName}</span>)}
                          <span className="c15-demo-hinweis">{d.hinweis || ROLLENTEXT[d.rolle] || ""}</span>
                        </span>
                        <span aria-hidden="true" className="c15-demo-pfeil"><Icon n="chevron-rechts" size={20} /></span>
                      </button>);
                    })}
                  </div>
                </section>);
              })}

              <label style={{ display: "flex", alignItems: "center", gap: 10, minHeight: 44, marginBottom: 8,
                cursor: "pointer", fontSize: 13.5, color: C.dim }}>
                <input type="checkbox" checked={merken}
                  onChange={(e) => setMerken(e.target.checked)}
                  style={{ width: 24, height: 24, accentColor: C.accent, cursor: "pointer", flexShrink: 0 }} />
                Zugang auf diesem Gerät merken
              </label>

              <button type="button" onClick={(e) => { merkeAusloeser(e); appVorladen(); setMitCode(true); setDemosOffen(false); setBetreiber(false); setFehler(null); setDemoFehler(null); setTimeout(() => { const feld = typeof document !== "undefined" ? document.getElementById("code") : null; if (feld && typeof feld.focus === "function") feld.focus(); }, 0); }} data-code-ausloeser=""
                style={{ border: "none", background: "transparent", color: C.accent, fontFamily: "inherit",
                  fontSize: 14, fontWeight: 600, cursor: "pointer", padding: "8px 0", minHeight: 44 }}>
                Ich habe einen Zugangscode
              </button>

              <p className="c16-demo-hinweis">
                Die Daten sind erfunden — Namen und Dienstpläne sind erzeugt, keine echten Personen.
                Bitte auch keine echten Personaldaten eingeben.
              </p>
            </div>
          </details>)}

        {/* 5. Eigenen Betrieb anlegen — nur prominent, wenn Selbststart freigeschaltet ist */}
        {!begruessung && !verifizieren && (selbstOffen ? (
          <div className="c16-selbst-karte">
            <h2 style={{ fontSize: 20, fontWeight: 400, letterSpacing: "-.03em", margin: "0 0 8px" }}>
              Eigenen Betrieb anlegen</h2>
            <p style={{ fontSize: 13.5, color: C.dim, lineHeight: 1.55, margin: "0 0 14px" }}>
              Leer, mit geführter Tour. Kein Verkaufsgespräch, keine Zahlungsdaten —
              in einer Viertelstunde steht deine erste Schichtfolge.
            </p>
            <button type="button" onClick={(e) => { merkeAusloeser(e); setSelbst(true); }} data-selbst-ausloeser="" className="v4-knopf-primaer"
              style={{ width: "100%", padding: 13, fontSize: 15, fontWeight: 600,
                borderRadius: "var(--v4-r-pille)", borderStyle: "solid", borderWidth: 1,
                fontFamily: "inherit", cursor: "pointer" }}>
              Selbst starten</button>
            <div style={{ fontSize: 12, color: C.dim, textAlign: "center", marginTop: 9 }}>
              Kostenlos · {TESTTAGE} Tage Testzeitraum
            </div>
          </div>
        ) : (
          <p className="c16-selbst-ruhig" data-selbststart-zu="">
            Eigenen Betrieb anlegen ist derzeit nicht freigeschaltet. Zugang gibt es nur mit Zugangscode oder Einladung.
          </p>
        ))}

        {/* 6. Weitere Informationen & Preise */}
        {!begruessung && !verifizieren && (
          <div className="c16-preise-wrap">
            <button type="button" onClick={(e) => { merkeAusloeser(e); setPreise(true); }}
              data-preise-ausloeser="" className="c16-preise-link">
              Was kostet das? <Icon n="pfeil-rechts" size={15} />
            </button>
          </div>)}

        {/* Der Betreiberzugang steht bewusst nicht bei den Testzugängen: Wer
            Datenräume anlegen kann, darf nicht mit einem Antippen erreichbar
            sein. Der Verweis hier führt nur zum Codefeld — ohne gültigen Code
            geht nichts. */}
        {!begruessung && !verifizieren && !betreiber && (
          <div className="c16-betreiber-wrap">
            <button type="button" onClick={(e) => { merkeAusloeser(e); setKontoZuerst(false); setMitCode(true); setBetreiber(true); setFehler(null); }}
              style={{ border: "none", background: "transparent", color: C.dim, fontFamily: "inherit", fontSize: 12.5, cursor: "pointer", padding: "10px 8px", minHeight: 44 }} data-betreiber-ausloeser="">
              Betreiberkonsole
            </button>
          </div>)}

        {fuss}
        </div>
      </main>
    </div>);
  })();

  /* Nur die Deckkraft wird geblendet, ausdrücklich kein transform: Ein
     transformierter Vorfahr wird zum Bezugsrahmen für alles Feste darin —
     Seitenleiste und Dialoge der Anwendung säßen dann falsch. Deckkraft
     erzeugt einen Stapelkontext, aber keinen solchen Bezugsrahmen.

     Aufgeblendet wird, sobald die Marke ihre Reise antritt — nicht erst am
     Ende. Sie soll auf einer fertigen Seite ankommen und sich dort auf die
     Marke des Seitenkopfs legen, statt über eine leere Fläche zu fliegen,
     die hinterher aufpoppt. */
  const reise = enthuellung || 180;
  return (<>
    <div style={{ opacity: enthuellung ? 1 : 0,
      transition: ruhig() ? "none" : `opacity ${Math.round(reise * 0.45)}ms cubic-bezier(.33,0,.67,1)`
        + ` ${Math.round(reise * 0.15)}ms` }}>{seite}</div>
    {!gestartet && (
      <Startbild bereit={startBereit}
        onAbgang={setEnthuellung}
        onFertig={() => setGestartet(true)} />)}
    <SwUpdateBanner />
  </>);
}

/* Der Dienstarbeiter wird hier eingerichtet, nicht erst nach der Anmeldung.

   Zuerst stand er in AppInnen — also hinter der Anmeldung. Damit war die
   Schale genau dann nicht gespeichert, wenn sie gebraucht wird: beim ersten
   Öffnen ohne Netz. Wer die Anwendung einmal besucht hat, soll sie danach
   auch im Keller starten können.

   Er fragt nichts ab und zeigt nichts an. Schlägt die Einrichtung fehl —
   privater Modus, alter Browser —, ändert sich für die Anwendung nichts. */
SP.offlineEinrichten();

/* Befund B-L4: Endet die Sitzung beim Server (401), erscheint die Anmeldung — ohne Ausstehendes über ein Neuladen,
   mit Ausstehendem bleibt die Seite (Leiste „nicht gespeichert": Anmelden und senden, Als Datei sichern). */
sitzungsendeBeobachten();

createRoot(document.getElementById("root")).render(
  <React.StrictMode><Einstieg /></React.StrictMode>);
