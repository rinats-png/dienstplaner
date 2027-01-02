/* ==========================================================================
   W15-CR-REST-2 — Regressionstests für VISB7-F04-REST (aufgeklapptes
   TarifwechselFormular über volle Breite unterhalb der Aktionszeile) und
   VISB7-F10-REST (zentrierte Einstiegs-Fußlinks auf derselben Mittelachse
   wie KontoEinstieg).
   ========================================================================== */
import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import path from "node:path";
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { BetreiberMandanten, TarifwechselFormular } from "../src/ansichten/betreibermandanten.jsx";
import { EinladungEinstieg } from "../src/ansichten/einladungen.jsx";
import { demobestand, betreiberSicht } from "../src/lib/fachlogik.js";

const WURZEL = path.resolve(import.meta.dirname, "..");
const lies = (d) => readFileSync(path.join(WURZEL, d), "utf8").replace(/\r\n/g, "\n");
const ohneKommentar = (s) => s.replace(/\/\*[\s\S]*?\*\//g, "");
const FARB_RE = /#[0-9a-fA-F]{3,8}\b|\b(?:rgba?|hsla?|oklch|color-mix)\s*\(/;

describe("VISB7-F04-REST: aufgeklapptes TarifwechselFormular sauber unterhalb der Aktionszeile", () => {
  const css = lies("src/crystal15/betreiber-mobil.css");
  const block = css.slice(css.indexOf("/* VISB7-F04"));

  it("zwingt Aktions-Container und <section> über die volle Breite auf getrennte Zeilen ohne Inline-460px-Deckel", () => {
    expect(block).toMatch(
      /\.c15-bm-seite \.karte > div:first-child > div:last-child:has\(> section\[aria-label\^="Tarifwechsel "\]\)\s*\{[^}]*flex:\s*1 0 100%;[^}]*width:\s*100%;[^}]*min-width:\s*0;/,
    );
    expect(block).toMatch(
      /\.c15-bm-seite \.karte > div:first-child > div:last-child > section\[aria-label\^="Tarifwechsel "\]\s*\{[^}]*flex:\s*1 0 100%;[^}]*width:\s*100%;[^}]*max-width:\s*100% !important;[^}]*order:\s*10;[^}]*box-sizing:\s*border-box;/,
    );
    expect(block).toContain("border-top: 1px solid var(--v4-line-soft);");
    expect(block).toMatch(/:is\(\.inp, \.sel\)\s*\{[^}]*width:\s*100%;[^}]*max-width:\s*100%;[^}]*box-sizing:\s*border-box;/);
    expect(block).toMatch(/@media \(min-width: 768px\)[\s\S]*grid-template-columns:\s*repeat\(2, minmax\(0, 1fr\)\);/);
    expect(block).toMatch(/>\s*\[role="alert"\],\s*[\s\S]*>\s*div:last-child\s*\{[^}]*grid-column:\s*1 \/ -1;/);
    expect(FARB_RE.test(ohneKommentar(css))).toBe(false);
  });

  it("passt exakt zur gerenderten DOM-Struktur von BetreiberMandanten und TarifwechselFormular", () => {
    const db = demobestand();
    db.mandanten = db.mandanten.map((m) => ({ ...m, tarifVerlauf: [] }));
    const listeHtml = renderToStaticMarkup(h(BetreiberMandanten, { db, akt: {}, oeffne: () => {} }));
    expect(listeHtml).toContain('class="c15-bm-seite"');
    expect(listeHtml).toContain('class="karte');
    expect(listeHtml).toMatch(/aria-label="Status für /);
    expect(listeHtml).toContain(">Details<");

    const s = { ...betreiberSicht(db, db.mandanten[0]), tarif: "pro", tarifVerlauf: [] };
    const formHtml = renderToStaticMarkup(h(TarifwechselFormular, { s, akt: {}, offenVorgabe: true }));
    expect(formHtml).toMatch(/^<section aria-label="Tarifwechsel [^"]+"/);
    expect(formHtml).toMatch(/<div style="display:flex;gap:10px;justify-content:flex-end"><button[^>]*>Abbrechen<\/button><button[^>]*>Tarif wechseln<\/button><\/div><\/section>$/);
  });
});

describe("VISB7-F10-REST: übrige Einstiegs-Fußlinks zentriert wie KontoEinstieg", () => {
  const css = lies("src/crystal15/crystal.css");
  const start = css.indexOf("/* W15-CR-REST-2 (VISB7-F10-REST):");
  const block = css.slice(start);
  const ohneKomm = ohneKommentar(block);

  const ZUGANG_SEL = '.c15-hintergrund > main > div > label:has(> input[type="checkbox"]) + button:not([class]):has(+ p + div > button:not([class])[aria-expanded]):has(~ nav[aria-label="Rechtliche Hinweise"])';
  const EINL_NORMAL_SEL = '.c15-hintergrund > main > div > div:not(.v4-karte):not([data-konto-einstieg]):not([data-verifizieren]):not([data-zuruecksetzen]):has(> button:not([class])[aria-expanded]):has(+ [data-konto-einstieg] + div > button:not([class]):only-child):has(+ [data-konto-einstieg] + div + nav[aria-label="Rechtliche Hinweise"])';
  const EINL_KONTO_SEL = '.c15-hintergrund > main > div > [data-konto-einstieg] + div:not(.v4-karte):not([data-verifizieren]):not([data-zuruecksetzen]):has(> button:not([class])[aria-expanded]):has(+ div > button:not([class]):only-child):has(+ div + nav[aria-label="Rechtliche Hinweise"])';
  const BETREIBER_SEL = '.c15-hintergrund > main > div > div:not(.v4-karte):not([data-konto-einstieg]):not([data-verifizieren]):not([data-zuruecksetzen]):has(> button:only-child):has(+ nav[aria-label="Rechtliche Hinweise"])';

  it("richtet Zugangscode-, Einladungs- und Betreiberkonsole-Verweis über exakte Geschwisteranker mittig aus", () => {
    expect(start).toBeGreaterThan(-1);
    expect(ohneKomm).toContain(`${ZUGANG_SEL} {\n  display: block;\n  width: fit-content;\n  margin: 0 auto;\n  text-align: center;\n}`);
    expect(ohneKomm).toContain(`${EINL_NORMAL_SEL},\n${EINL_KONTO_SEL} {\n  margin-left: auto;\n  margin-right: auto;\n  text-align: center;\n}`);
    expect(ohneKomm).toContain(`${EINL_NORMAL_SEL} > div,\n${EINL_KONTO_SEL} > div {\n  text-align: left;\n}`);
    expect(ohneKomm).toContain(`${BETREIBER_SEL} {\n  text-align: center;\n}`);
    expect(FARB_RE.test(ohneKomm)).toBe(false);
    expect(ohneKomm).not.toMatch(/url\s*\(|https?:/i);
  });

  it("schließt zu breite Selektoren für fremde direkte <button>- oder Aufklapp-Container explizit aus", () => {
    expect(ohneKomm).not.toMatch(/\.c15-hintergrund > main > div > button\s*\{/);
    expect(ohneKomm).not.toMatch(/\.c15-hintergrund > main > div > div:has\(> button\[aria-expanded\]\)\s*\{/);

    const el = (tag, opts = {}) => ({
      tag,
      classes: opts.classes || [],
      attrs: opts.attrs || {},
      children: opts.children || [],
    });
    const istRechtNav = (n) => !!n && n.tag === "nav" && n.attrs["aria-label"] === "Rechtliche Hinweise";
    const istKonto = (n) => !!n && n.tag === "div" && "data-konto-einstieg" in n.attrs;
    const istBetreiberBox = (n) => !!n && n.tag === "div"
      && !n.classes.includes("v4-karte")
      && !("data-konto-einstieg" in n.attrs)
      && !("data-verifizieren" in n.attrs)
      && !("data-zuruecksetzen" in n.attrs)
      && n.children.length === 1
      && n.children[0].tag === "button"
      && n.children[0].classes.length === 0;
    const hatUngeklasstenToggle = (n) => !!n && n.tag === "div"
      && !n.classes.includes("v4-karte")
      && !("data-konto-einstieg" in n.attrs)
      && !("data-verifizieren" in n.attrs)
      && !("data-zuruecksetzen" in n.attrs)
      && n.children.some((c) => c.tag === "button" && c.classes.length === 0 && "aria-expanded" in c.attrs);

    const trifftZugangscode = (kinder, i) => {
      const vor = kinder[i - 1];
      const akt = kinder[i];
      const p = kinder[i + 1];
      const einl = kinder[i + 2];
      return !!vor && vor.tag === "label" && vor.children.some((c) => c.tag === "input" && c.attrs.type === "checkbox")
        && !!akt && akt.tag === "button" && akt.classes.length === 0
        && !!p && p.tag === "p"
        && hatUngeklasstenToggle(einl)
        && kinder.slice(i + 1).some(istRechtNav);
    };
    const trifftEinladung = (kinder, i) => {
      const normal = hatUngeklasstenToggle(kinder[i])
        && istKonto(kinder[i + 1])
        && istBetreiberBox(kinder[i + 2])
        && istRechtNav(kinder[i + 3]);
      const kontoZuerst = istKonto(kinder[i - 1])
        && hatUngeklasstenToggle(kinder[i])
        && istBetreiberBox(kinder[i + 1])
        && istRechtNav(kinder[i + 2]);
      return normal || kontoZuerst;
    };

    const marke = el("div");
    const karte = el("div", { classes: ["v4-karte"] });
    const checkboxLabel = el("label", { children: [el("input", { attrs: { type: "checkbox" } })] });
    const zugangBtn = el("button");
    const hinweisP = el("p");
    const einl = el("div", { children: [el("button", { attrs: { "aria-expanded": "false" } })] });
    const konto = el("div", { attrs: { "data-konto-einstieg": "" } });
    const betreiber = el("div", { children: [el("button")] });
    const recht = el("nav", { attrs: { "aria-label": "Rechtliche Hinweise" } });
    const fremdBtn = el("button");
    const fremdBtnKlasse = el("button", { classes: ["sekundaer"] });
    const fremdExpand = el("div", { children: [el("button", { attrs: { "aria-expanded": "false" } })] });

    // Positiv: Demo-Liste, Code-Anmeldung (2FA) und Konto-zuerst
    const demoBaum = [marke, fremdBtn, fremdExpand, karte, checkboxLabel, zugangBtn, hinweisP, einl, konto, betreiber, recht];
    expect(trifftZugangscode(demoBaum, demoBaum.indexOf(zugangBtn))).toBe(true);
    expect(trifftEinladung(demoBaum, demoBaum.indexOf(einl))).toBe(true);
    const codeBaum = [marke, fremdExpand, karte, einl, konto, betreiber, recht];
    expect(trifftEinladung(codeBaum, codeBaum.indexOf(einl))).toBe(true);
    const kontoBaum = [marke, fremdExpand, konto, einl, betreiber, recht];
    expect(trifftEinladung(kontoBaum, kontoBaum.indexOf(einl))).toBe(true);

    // Negativ: fremde Buttons und fremde aufklappbare Container bleiben unberührt
    expect(trifftZugangscode(demoBaum, demoBaum.indexOf(fremdBtn))).toBe(false);
    expect(trifftEinladung(demoBaum, demoBaum.indexOf(fremdExpand))).toBe(false);
    expect(trifftEinladung(codeBaum, codeBaum.indexOf(fremdExpand))).toBe(false);
    expect(trifftEinladung(kontoBaum, kontoBaum.indexOf(fremdExpand))).toBe(false);
    const klassiertBaum = [marke, checkboxLabel, fremdBtnKlasse, hinweisP, einl, konto, betreiber, recht];
    expect(trifftZugangscode(klassiertBaum, klassiertBaum.indexOf(fremdBtnKlasse))).toBe(false);
    const ohneNavBaum = [marke, checkboxLabel, zugangBtn, hinweisP, einl, konto, betreiber];
    expect(trifftZugangscode(ohneNavBaum, ohneNavBaum.indexOf(zugangBtn))).toBe(false);
    expect(trifftEinladung(ohneNavBaum, ohneNavBaum.indexOf(einl))).toBe(false);
  });

  it("passt zur unveränderten DOM-Struktur in main.jsx, einladungen.jsx und rechtstexte.jsx", () => {
    const main = lies("src/main.jsx");
    expect(main).toContain('<div className="c15-hintergrund" style={SEITE}>');
    expect(main).toContain('<main style={{ width: "min(680px, 100%)", margin: "0 auto" }}>');
    expect(main).toContain("Ich habe einen Zugangscode");
    expect(main).toMatch(/<KontoEinstieg[\s\S]*?<EinladungEinstieg F=\{C\} onAnmelden=\{zurAnmeldung\} \/>[\s\S]*?data-demo-panel=""[\s\S]*?data-selbststart-zu=""[\s\S]*?Was kostet das\?[\s\S]*?Betreiberkonsole[\s\S]*?\{fuss\}/);
    expect(lies("src/rechtstexte.jsx")).toContain('<nav aria-label="Rechtliche Hinweise"');

    const einlHtml = renderToStaticMarkup(h(EinladungEinstieg, {}));
    expect(einlHtml).toMatch(/^<div style="margin-top:18px;max-width:430px"><button type="button" aria-expanded="false"[^>]*>Ich habe eine Einladung<\/button><\/div>$/);
  });
});
