/* ==========================================================================
   CRYSTAL 1.5, PAKET „SCHALE“ — einklappbare Seitenleiste ohne doppelte Navigation (Betreiberauftrag 16.12.2026, O11)

   Ab 1025 px steht die Seitenleiste fest (die Bereiche, einmal); die Ansichten des Bereichs stehen in der Unterleiste der
   Kopfzeile. Bis 1024 px ist die Seitenleiste die Schublade (eine Ebene: alle Ansichten), Bereichsleiste und Unterleiste
   werden dann nicht gerendert. Der Zustand „eingeklappt“ ist reine Darstellung dieses Geräts (localStorage), nie eine
   Einstellung beim Server; Rechte und Rollenumfang hängen nicht daran (navigation.js bleibt, der Server entscheidet).

   Geprüft wird hier ohne Browser: der Zustandsbaustein, das gerenderte Markup je Breite, der Rollenumfang aus der echten
   Serversicht, die Quelltext-Verdrahtung und die Rahmenschicht (Variablen statt Farben, Rückfälle der Systemmodi). Der Browser
   (Fokus, Tastatur, axe, beide Themes, Modi) steht in e2e/crystal-schale.spec.mjs.
   ========================================================================== */
import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { bestandFuerRolle } from "../server/lib/rechte.mjs";
import { branchenbestand, SITZUNGEN } from "./hilfen/branchenbetrieb.mjs";
import { BEREICHE, NAV_BETREIBER, ansichtErlaubt } from "../src/app/navigation.js";
import { Kopfblock, Bereichsleiste } from "../src/gestalt/rahmen.jsx";
import { rahmenStil } from "../src/app/rahmen-stil.js";
import { V4_FARBEN, V4_SEITENLEISTE } from "../src/v4/tokens.js";
import {
  LEISTE_SCHLUESSEL, LEISTE_FEST_AB, leisteEingeklappt, leisteMerken, leistenKnopfText, istBreit,
} from "../src/app/leistenzustand.js";

const lies = (p) => readFileSync(new URL(`../${p}`, import.meta.url), "utf8").replace(/\r\n/g, "\n");

/** Ersatz für localStorage. */
const speicher = (start = {}) => {
  const d = { ...start };
  return { d, getItem: (k) => (k in d ? d[k] : null), setItem: (k, v) => { d[k] = String(v); }, removeItem: (k) => { delete d[k]; } };
};
const nichts = () => {};
const konto = { name: "A B", kurz: "AB", rolle: "Leitung" };
const kopf = (p) => renderToStaticMarkup(h(Kopfblock, {
  betrieb: "Betrieb", bereiche: BEREICHE.slice(0, 2), aktiveView: "start", zaehler: {}, zaehlerWarn: {}, konto, ...p,
}));
const leiste = (p) => renderToStaticMarkup(h(Bereichsleiste, {
  bereiche: BEREICHE, aktiveView: "plan", zaehler: { antraege: 5 }, zaehlerWarn: { antraege: true }, onAnsicht: nichts, ...p,
}));
const zaehle = (html, teil) => html.split(teil).length - 1;

describe("Zustand der Seitenleiste: nur lokal im Gerät", () => {
  it("Schlüssel, Umbruchbreite und Vorgabe (ausgeklappt)", () => {
    expect(LEISTE_SCHLUESSEL).toBe("centric.seitenleiste");
    expect(LEISTE_FEST_AB).toBe(1025);
    expect(leisteEingeklappt(speicher())).toBe(false);
  });
  it("einklappen merkt „zu“, ausklappen entfernt den Eintrag (kein dauerhafter „auf“-Wert)", () => {
    const s = speicher();
    leisteMerken(true, s);
    expect(s.d).toEqual({ "centric.seitenleiste": "zu" });
    expect(leisteEingeklappt(s)).toBe(true);
    leisteMerken(false, s);
    expect(s.d).toEqual({});
    expect(leisteEingeklappt(s)).toBe(false);
  });
  it("Unbekannte Werte gelten als ausgeklappt; ein gesperrter Speicher ist kein Fehler", () => {
    expect(leisteEingeklappt(speicher({ "centric.seitenleiste": "1" }))).toBe(false);
    expect(leisteEingeklappt(speicher({ "centric.seitenleiste": "ja" }))).toBe(false);
    const kaputt = { getItem() { throw new Error("gesperrt"); }, setItem() { throw new Error("gesperrt"); }, removeItem() { throw new Error("gesperrt"); } };
    expect(leisteEingeklappt(kaputt)).toBe(false);
    expect(() => leisteMerken(true, kaputt)).not.toThrow();
    expect(() => leisteMerken(false, kaputt)).not.toThrow();
  });
  it("istBreit liest die Medienabfrage ab 1025 px; ohne Browser gilt „breit“", () => {
    const abfragen = [];
    const fenster = (an) => ({ matchMedia: (q) => { abfragen.push(q); return { matches: an }; } });
    expect(istBreit(fenster(true))).toBe(true);
    expect(istBreit(fenster(false))).toBe(false);
    expect(abfragen).toEqual(["(min-width: 1025px)", "(min-width: 1025px)"]);
    expect(istBreit({})).toBe(true);
  });
  it("Beschriftung des Knopfes: Schublade „Navigation öffnen“, breit nach Zustand", () => {
    expect(leistenKnopfText(false, false)).toBe("Navigation öffnen");
    expect(leistenKnopfText(false, true)).toBe("Navigation öffnen");
    expect(leistenKnopfText(true, false)).toBe("Seitenleiste einklappen");
    expect(leistenKnopfText(true, true)).toBe("Seitenleiste ausklappen");
  });
  it("keine neue Einstellung beim Server: weder der Client noch die Whitelist kennen die Leiste", () => {
    expect(lies("src/app/leistenzustand.js")).not.toMatch(/setzeMeineEinstellung|fetch\(|\/api\//);
    for (const d of ["server/funktionen/einstellungen.mjs", "server/lib/rechte.mjs", "server/lib/schalter.mjs"]) {
      let q = ""; try { q = lies(d); } catch { continue; }
      expect(q, d).not.toMatch(/seitenleiste/i);
    }
  });
});

describe("Kopfzeile: ein Knopf, zwei Aufgaben; Unterleiste und Marke nach Breite", () => {
  it("breit, ausgeklappt: Klappknopf mit aria-expanded=true und Beschriftung, Unterleiste, keine Marke, keine Bereichsleiste", () => {
    const html = kopf({ breit: true, leisteZu: false, drawerOffen: true });
    expect(html).toMatch(/class="btn btn-sm btn-quiet leiste-knopf"/);
    expect(html).toContain('aria-label="Seitenleiste einklappen"');
    expect(html).toContain('aria-expanded="true"');
    expect(html).toContain('aria-controls="seitenleiste"');
    expect(html).toContain("unterleiste");
    expect(html).not.toContain("kopf-menue");
    expect(html).not.toContain('class="kopf-marke');
    expect(html).not.toContain('aria-label="Bereiche"');
  });
  it("breit, eingeklappt: aria-expanded=false, „ausklappen“, der Betrieb steht in der Kopfzeile", () => {
    const html = kopf({ breit: true, leisteZu: true, drawerOffen: false });
    expect(html).toContain('aria-label="Seitenleiste ausklappen"');
    expect(html).toContain('aria-expanded="false"');
    expect(html).toContain("kopf-betrieb");
    expect(html).toContain(">Betrieb</span>");
  });
  it("Schublade (schmal): Menüknopf „Navigation öffnen“, Marke in der Kopfzeile, Unterleiste wird nicht gerendert", () => {
    const zu = kopf({ breit: false, drawerOffen: false });
    expect(zu).toMatch(/class="btn btn-sm btn-quiet nur-schmal kopf-menue"/);
    expect(zu).toContain('aria-label="Navigation öffnen"');
    expect(zu).toContain('aria-expanded="false"');
    expect(zu).toContain('class="kopf-marke"');
    expect(zu).not.toContain("unterleiste");
    expect(zu).not.toContain("leiste-knopf");
    expect(kopf({ breit: false, drawerOffen: true })).toContain('aria-expanded="true"');
  });
  it("die Kopfzeile trägt die Crystal-Fläche (.c15-kopf)", () => {
    expect(kopf({})).toContain('class="kopfblock c15-kopf"');
  });
});

describe("Bereichsleiste: jeder Bereich genau einmal, eingeklappt mit Namen", () => {
  it("ausgeklappt: eine Navigation „Bereiche“, sechs Pillen mit Symbol, Name und Zähler; aktiver Bereich mit aria-current", () => {
    const html = leiste({});
    expect(zaehle(html, 'aria-label="Bereiche"')).toBe(1);
    expect(zaehle(html, "<button"), "sechs Bereiche, sechs Pillen").toBe(BEREICHE.length);
    for (const b of BEREICHE) expect(html, b.label).toContain(`<span class="bname">${b.label}</span>`);
    expect(zaehle(html, 'aria-current="page"')).toBe(1);
    expect(html).toMatch(/bpille on"[^>]*aria-current="page"[^>]*>(?:(?!<\/button>).)*Planen/);
    expect(html).not.toContain("title=");
    expect(html).toMatch(/bzahl warn">5</);   // Entscheiden: Zähler der Anträge, Warnton
  });
  it("eingeklappt: derselbe Umfang, jede Pille trägt den Namen als Tooltip (title)", () => {
    const aus = leiste({});
    const zu = leiste({ zu: true });
    for (const b of BEREICHE) expect(zu, b.label).toMatch(new RegExp(`title="${b.label}( \\(\\d+\\))?"`));
    expect(zaehle(zu, "<button")).toBe(zaehle(aus, "<button"));
    expect(zu.replace(/ title="[^"]*"/g, "")).toBe(aus);
  });
  it("ohne Bereiche nichts; die Betreiberkonsole ist ein Bereich mit den Betreiberansichten", () => {
    expect(leiste({ bereiche: [] })).toBe("");
    const b = [{ id: "betreiber", label: "Betreiberkonsole", views: NAV_BETREIBER }];
    expect(zaehle(leiste({ bereiche: b, aktiveView: "mandanten" }), "bpille")).toBe(1);
    const k = kopf({ breit: true, istBetreiber: true, bereiche: b, aktiveView: "meldungen" });
    for (const [, name] of NAV_BETREIBER) expect(k, name).toContain(name);
    for (const fehlend of ["Meldungen", "Rückmeldungen"]) expect(k).toContain(fehlend);
  });
});

describe("Zählerabzeichen der eingeklappten Leiste: kompakt, überdeckt das Symbol nicht, voller Zähler bleibt", () => {
  const gross = { zaehler: { antraege: 615 }, zaehlerWarn: { antraege: true } };
  const css = rahmenStil().replace(/\/\*[\s\S]*?\*\//g, " ");
  it("eingeklappt ab 100: sichtbar „99+“, der volle Zähler bleibt im Namen (Lesetext) und im Tooltip", () => {
    const zu = leiste({ ...gross, zu: true });
    expect(zu).toContain('<span class="bzahl warn"><span aria-hidden="true">99+</span><span class="bname">615</span></span>');
    expect(zu).toMatch(/title="[^"]*\(615\)"/);
  });
  it("bis 99 und ausgeklappt steht die Zahl unverändert (keine gekürzte Anzeige, kein verdoppelter Text)", () => {
    expect(leiste({ ...gross })).toContain('<span class="bzahl warn">615</span>');
    expect(leiste({ zaehler: { antraege: 99 }, zaehlerWarn: {}, zu: true })).toContain('<span class="bzahl">99</span>');
    expect(leiste({ zaehler: { antraege: 100 }, zaehlerWarn: {}, zu: true })).toContain("99+");
  });
  it("das Abzeichen sitzt oberhalb des Symbols in der Ecke (negativer Versatz), nicht über der Mitte", () => {
    const m = /\.leiste-zu \.seitenleiste \.bereiche \.bpille \.bzahl\{([^}]*)\}/.exec(css);
    expect(m, "Regel vorhanden").toBeTruthy();
    expect(m[1]).toMatch(/top:-\d+px;/);
    expect(m[1]).toMatch(/right:-\d+px;/);
    expect(m[1]).toMatch(/pointer-events:none;/);
  });
});

describe("Rollenumfang: jede Rolle erreicht dieselben Ansichten wie vorher (Bereichsleiste plus Unterleiste)", () => {
  const g = branchenbestand({ pakete: ["sicherheit", "pflege"] });
  const rollen = Object.keys(SITZUNGEN);
  it("die Zuordnung der Ansichten zu Bereichen bleibt: je Bereich zeigt die Unterleiste genau dessen Ansichten", () => {
    for (const s of rollen) {
      const m = bestandFuerRolle(g, SITZUNGEN[s]).mandanten[0];
      const person = m.personen.find((p) => p.id === SITZUNGEN[s].person);
      const sitz = { rolle: "kunde", zugangRolle: SITZUNGEN[s].zugangRolle, mandant: m, person };
      const erlaubt = BEREICHE.map((b) => ({ ...b, views: b.views.filter(([, , recht]) => ansichtErlaubt(sitz, recht)) })).filter((b) => b.views.length);
      const erreichbar = [];
      for (const b of erlaubt) {
        const html = kopf({ breit: true, bereiche: erlaubt, aktiveView: b.views[0][0] });
        const reiter = [...html.matchAll(/<button type="button" class="utab[^"]*"[^>]*>([^<]*)</g)].map((x) => x[1].trim());
        expect(reiter, `${s}: ${b.label}`).toEqual(b.views.map(([, name]) => name));
        erreichbar.push(...b.views.map(([id]) => id));
      }
      /* Dieselbe Liste hat vorher die Schublade (App.jsx, bis 1024 px) und die Pillen der Kopfzeile erreicht. */
      expect(new Set(erreichbar).size, `${s}: keine Ansicht doppelt`).toBe(erreichbar.length);
      expect(erreichbar, s).toEqual(erlaubt.flatMap((b) => b.views.map(([id]) => id)));
      const pillen = zaehle(leiste({ bereiche: erlaubt, aktiveView: erlaubt[0].views[0][0] }), "<button");
      expect(pillen, `${s}: ein Bereich, eine Pille`).toBe(erlaubt.length);
    }
  });
  it("die vier im Entwurf fehlenden Bereiche bleiben in der Navigation: meldungen, rueckmeldungen, module, brmodule", () => {
    expect(NAV_BETREIBER.map((v) => v[0])).toEqual(expect.arrayContaining(["meldungen", "rueckmeldungen"]));
    const ids = BEREICHE.flatMap((b) => b.views.map((v) => v[0]));
    expect(ids).toEqual(expect.arrayContaining(["module", "brmodule"]));
    /* Die Schublade (bis 1024 px) listet sie weiter: dieselbe Quelle, nur einmal gerendert. */
    expect(lies("src/App.jsx")).toContain("nav.map(([id, label]) => (");
  });
});

describe("Verdrahtung: eine Seitenleiste, eine Navigation je Breite, Crystal-Grund", () => {
  const app = lies("src/App.jsx");
  it("App.jsx rendert die Seitenleiste einmal; die Bereichsleiste nur ab 1025 px, die Schubladenliste nur darunter", () => {
    expect(zaehle(app, "<aside id={SEITENLEISTE_ID}")).toBe(1);
    expect(zaehle(app, "<Bereichsleiste")).toBe(1);
    expect(zaehle(app, '<nav className="snav" aria-label="Hauptnavigation">')).toBe(1);
    const i = app.indexOf("{breit ? (");
    expect(i).toBeGreaterThan(app.indexOf("<aside id={SEITENLEISTE_ID}"));
    expect(app.indexOf("<Bereichsleiste")).toBeGreaterThan(i);
    expect(app.indexOf('<nav className="snav" aria-label="Hauptnavigation">')).toBeGreaterThan(app.indexOf("<Bereichsleiste"));
  });
  it("der Knopf klappt ab 1025 px die Leiste, darunter öffnet er die Schublade; Wechsel auf breit schließt die Schublade", () => {
    expect(app).toContain("onDrawer={breit ? leisteUmschalten : () => setSeiteOffen(!seiteOffen)} drawerOffen={breit ? !leisteZu : seiteOffen}");
    expect(app).toContain("const f = () => { setBreit(mq.matches); if (mq.matches) setSeiteOffen(false); };");
    expect(app).toContain("const leisteUmschalten = () => { setLeisteZu(!leisteZu); leisteMerken(!leisteZu); };");
    expect(app).toContain('${breit && leisteZu ? " leiste-zu" : ""}');
  });
  it("die Telefonschale (4 Tabs) bleibt eine eigene Schale ohne Seitenleiste", () => {
    const i = app.indexOf("if (zeigeMobil) return (");
    const j = app.indexOf("return (<BlattHinweis.Provider", i + 20);
    expect(app.slice(i, j)).not.toMatch(/seitenleiste|Bereichsleiste/);
    expect(app.slice(i, j)).toContain("c15-hintergrund");
  });
  it("main.jsx lädt die Crystal-Klassen einmal; die Wurzel trägt .c15-hintergrund", () => {
    expect(zaehle(lies("src/main.jsx"), 'import "./crystal15/index.js";')).toBe(1);
    expect(zaehle(app, "sw-root c15-hintergrund")).toBe(2);
  });
});

describe("Rahmenschicht: Variablen statt Farben, Rückfälle für Systemmodi und persönliche Modi", () => {
  const css = rahmenStil();
  const ohne = css.replace(/\/\*[\s\S]*?\*\//g, " ");
  it("ab 1025 px steht die Leiste fest, ein- und ausgeklappt (Breite aus --leiste-b), der Inhalt rückt nach", () => {
    expect(ohne).toContain("@media (min-width: 1025px){");
    expect(ohne).toContain("html[data-v4-app] .sw-root .seitenleiste{display:flex;");
    expect(ohne).toContain(".sw-root{--leiste-b:var(--sidebar-breite); --leiste-rand:12px;}");
    expect(ohne).toContain(".sw-root.leiste-zu{--leiste-b:72px;}");
    expect(ohne).toContain(".sw-root .inhalt{margin-left:calc(var(--leiste-b) + 2 * var(--leiste-rand));");
  });
  it("Fokusmodus blendet die feste Leiste auch aus Tastaturreihenfolge und Vorlesesoftware (visibility)", () => {
    expect(ohne).toMatch(/\.sw-root\.fokus \.seitenleiste\{[^}]*visibility:hidden;/);
    expect(ohne).toContain(".sw-root.fokus .inhalt{margin-left:0;}");
    expect(ohne).toContain(".sw-root.fokus .leiste-knopf{display:none;}");
  });
  it("Hintergrund und Kopf aus den Crystal-Variablen; Erhöhter Kontrast, reduzierte Transparenz, Kontrastfarben, Druck ohne Bild", () => {
    expect(ohne).toContain("background-image:var(--c15-grund)");
    expect(ohne).toContain("--c-kopf-grund:var(--c15-kopf)");
    expect(ohne).toContain("backdrop-filter:var(--c15-filter)");
    expect(ohne).toContain(".sw-root.c15-hintergrund.feldmodus{background-image:none;}");
    expect(ohne).toContain("@media (prefers-reduced-transparency: reduce), (prefers-contrast: more){");
    expect(ohne).toMatch(/\.feldmodus \.kopfblock[^{]*\{--c-kopf-grund:var\(--v4-bg\);/);
    expect(ohne).toMatch(/@media \(forced-colors: active\)\{[^@]*Canvas/);
    expect(ohne).toContain("@media print{ .sw-root.c15-hintergrund{background:none;} }");
    expect(ohne).toContain("@media print{ .sw-root .inhalt{margin-left:0;} }");
  });
  it("weniger Bewegung: kein Übergang an Leiste und Inhalt; die Übergänge selbst stehen nur in der festen Leiste", () => {
    expect(ohne).toContain("@media (prefers-reduced-motion: reduce){ .seitenleiste, .inhalt{transition:none !important;} }");
  });
  it("keine Farbwerte (kein Hex, rgb, hsl) in der Schale; Systemfarben nur in forced-colors", () => {
    expect(ohne).not.toMatch(/#[0-9a-fA-F]{3,8}\b|rgba?\(|hsla?\(/);
    const aussen = ohne.replace(/@media \(forced-colors: ?active\)[^{]*\{[\s\S]*?\n\}/g, "");
    expect(aussen).not.toMatch(/\b(Canvas|CanvasText|ButtonFace|Highlight)\b/);
  });
  it("Schrift der Einträge folgt der persönlichen Größe (--schrift: Standard, kompakt, Erhöhter Kontrast)", () => {
    expect(ohne).toMatch(/\.bpille\{[^}]*font-size:var\(--schrift\);/);
  });
});

describe("Tastaturfokus der Schale: Doppelring, nicht nur Akzentfarbe (Betreiberbestätigung 16.12.2026)", () => {
  const ohne = rahmenStil().replace(/\/\*[\s\S]*?\*\//g, " ");
  it("Kopf, Tableisten und Seitenleiste tragen neben dem Fokusring einen inneren Ring in Schrift- bzw. Leistenschriftfarbe", () => {
    expect(ohne).toMatch(/\.kopfblock :focus-visible, \.m-tabs :focus-visible[^{]*\{\s*box-shadow:0 0 0 var\(--v4-fokus-abstand\) var\(--v4-text\);\}/);
    expect(ohne).toContain(".seitenleiste :focus-visible{box-shadow:0 0 0 var(--v4-fokus-abstand) var(--sl-schrift);}");
  });
  it("Windows-Kontrastfarben: Systemfarbe Highlight statt Schatten", () => {
    expect(ohne).toMatch(/@media \(forced-colors: active\)\{\s*\.kopfblock :focus-visible[^}]*box-shadow:none; outline:var\(--v4-fokus-breite\) solid Highlight;/);
  });
});

describe("Kontrast: Leiste und Marke in beiden Varianten (Midnight Amber = dunkel, Crystal Light = hell)", () => {
  const hex = (x) => [1, 3, 5].map((i) => parseInt(x.slice(i, i + 2), 16));
  const kanal = (v) => { const s = v / 255; return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4; };
  const lum = ([r, g, b]) => 0.2126 * kanal(r) + 0.7152 * kanal(g) + 0.0722 * kanal(b);
  const verh = (x, y) => { const [a, b] = [lum(x), lum(y)].sort((p, q) => q - p); return (a + 0.05) / (b + 0.05); };
  const rgba = (s) => { const t = /rgba?\(([^)]+)\)/.exec(s)[1].split(",").map((v) => parseFloat(v)); return { rgb: t.slice(0, 3), a: t.length > 3 ? t[3] : 1 }; };
  const mische = (o, u) => o.rgb.map((x, i) => x * o.a + u[i] * (1 - o.a));
  const MARKE = { grund: "#10222A", c: "#FFFFFF", punkt: "#0B7C7C" };   // marke.jsx, fest in beiden Varianten
  for (const thema of ["hell", "dunkel"]) {
    it(`${thema}: Marke-Rand (--sl-schrift-leise) hebt das dunkle Quadrat von der Leiste ab (>= 3:1); C >= 4,5:1, Punkt >= 3:1`, () => {
      const leisteRgb = hex(V4_FARBEN[thema].sidebar);
      expect(verh(hex(MARKE.grund), leisteRgb), "Quadrat ohne Rand (Begründung für den Rand)").toBeLessThan(1.5);
      const rand = mische(rgba(V4_SEITENLEISTE.schriftLeise), leisteRgb);
      expect(verh(rand, leisteRgb), "Rand gegen Leiste").toBeGreaterThanOrEqual(3);
      expect(verh(hex(MARKE.c), hex(MARKE.grund))).toBeGreaterThanOrEqual(4.5);
      expect(verh(hex(MARKE.punkt), hex(MARKE.grund))).toBeGreaterThanOrEqual(3);
    });
  }
  it("die Crystal-1.5-Marke nutzt unveränderte Original-SVGs ohne weißen Hilfsrand (marke-ring entfernt)", () => {
    expect(lies("src/ui/logo.jsx")).toContain("dunkel={istDunkel}");
    expect(lies("src/App.jsx")).toContain("<MarkenLockup dunkel={istDunkel()} dunkleFlaeche hoehe={28} />");
    expect(lies("src/App.jsx")).toContain("<Logo size={28} hell dunkel={istDunkel()} />");
    expect(lies("src/gestalt/rahmen.jsx")).toContain("<MarkenLockup dunkel={dunkelAktiv()} hoehe={24} />");
    expect(ohneKommentar(rahmenStil())).not.toContain(".marke-ring");
    expect(lies("src/marke.jsx")).not.toMatch(/#0B7C7C|#10222A/i);
  });
});
const ohneKommentar = (s) => s.replace(/\/\*[\s\S]*?\*\//g, " ");
