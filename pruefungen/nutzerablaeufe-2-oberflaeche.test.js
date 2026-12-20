/* Nutzerabläufe 2 (e2e/nutzerablaeufe-2.spec.mjs): Befunde, die dort im Browser auffielen, hier als schnelle Prüfungen der Oberfläche.
   Kein jsdom im Repository: Komponenten mit Zustand laufen mit einem kleinen Ersatz für die Hooks (Muster e7w-aktionen-ui.test.js),
   reine Anzeige mit renderToStaticMarkup. Synthetische Daten, kein Netz, keine Uhr.
   1  werName: Person statt Betriebsname (Verlauf des Monats, zweite Zustimmung, Lohnarten)
   2  Verlauf des Monats: jedes Ereignis heißt, was es ist (früher stand fast alles als „abgeschlossen“ da)
   3  Klärung und Tarifwechsel: „Abbrechen“ verwirft die Eingaben
   4  Fragen an die Daten: die Beispiele stehen nach einer Absage nur einmal da
   5  Tagesfenster und Import alter Dienstpläne: Quelltextanker (der Ablauf selbst steht in der e2e-Spec)
   6  Vertrag der Browser-Spec (e2e/nutzerablaeufe-2.spec.mjs) ohne Browser: Abläufe, Reihenfolge, Überspringen, keine Reste der Fehlersuche
   Browserlauf von Hand und nur isoliert (Kopf der Spec). Aufruf dieser Datei: npx vitest run pruefungen/nutzerablaeufe-2-oberflaeche.test.js */
import { describe, it, expect, vi } from "vitest";
import { readFileSync } from "node:fs";
import { renderToStaticMarkup } from "react-dom/server";

const RT = vi.hoisted(() => ({ i: 0, slots: [] }));
vi.mock("react", async (original) => {
  const R = /** @type {any} */ (await original());
  const useState = (init) => {
    const i = RT.i++;
    if (!(i in RT.slots)) RT.slots[i] = { w: typeof init === "function" ? init() : init };
    const s = RT.slots[i];
    return [s.w, (x) => { s.w = typeof x === "function" ? x(s.w) : x; }];
  };
  const useRef = (init) => {
    const i = RT.i++;
    if (!(i in RT.slots)) RT.slots[i] = { current: init };
    return RT.slots[i];
  };
  return { ...R, useState, useRef };
});

import { createElement as h } from "react";
import { werName } from "../src/lib/wer-name.js";
import { verlaufArtText } from "../src/ansichten/monatsabschluss.jsx";
import { MonatsKlaerung, klaerungVerlauf } from "../src/ansichten/monatsklaerung.jsx";
import { TarifwechselFormular } from "../src/ansichten/betreibermandanten.jsx";
import { FragenFormular, FRAGEN_TEXTE } from "../src/ansichten/intelligence/FragenAnDaten.jsx";
import { lohnSchalterSetzen } from "../src/lib/lohn-schalter.js";

const lies = (p) => readFileSync(new URL(`../${p}`, import.meta.url), "utf8");
const finde = (n, test, aus = []) => {
  if (!n || typeof n !== "object") return aus;
  if (Array.isArray(n)) { n.forEach((x) => finde(x, test, aus)); return aus; }
  if (n.props) { if (test(n)) aus.push(n); finde(n.props.children, test, aus); }
  return aus;
};
const textVon = (c) => (Array.isArray(c) ? c.map(textVon).join("") : typeof c === "string" || typeof c === "number" ? String(c)
  : c && c.props ? textVon(c.props.children) : "");
/** Komponente mit Zustand: `zeichne()` ruft sie neu auf (gleiche Plätze), Knöpfe und Felder werden im Ergebnis gesucht. */
function aufbau(Komponente, props) {
  RT.slots = [];
  const zeichne = () => { RT.i = 0; return Komponente(props); };
  const knopf = (name) => finde(zeichne(), (n) => typeof n.props.onClick === "function" && textVon(n.props.children) === name)[0];
  return { zeichne, knopf, klick: (name) => knopf(name).props.onClick(), text: () => textVon(zeichne()),
    feld: (test) => finde(zeichne(), (n) => typeof n.props.onChange === "function" && test(n.props))[0] };
}

describe("werName", () => {
  const m = { personen: [{ id: "p1", vorname: "Anna", nachname: "Muster" }, { id: 7, vorname: "", nachname: "Nurname" }, { id: "p3", vorname: "  ", nachname: "" }] };
  it("nimmt die Person aus der Personalliste, nicht den Namen des Zugangs", () => {
    expect(werName(m, { personId: "p1", name: "Testladen Eck" })).toBe("Anna Muster");
    expect(werName(m, { personId: 7, name: "Testladen Eck" })).toBe("Nurname");
    expect(werName(m, { personId: "7", name: "x" })).toBe("Nurname");
  });
  it("fällt auf den Namen des Ereignisses zurück, sonst leer", () => {
    expect(werName(m, { personId: "unbekannt", name: "Zugang" })).toBe("Zugang");
    expect(werName(m, { personId: "p3", name: "Zugang" })).toBe("Zugang");
    expect(werName(null, { personId: "p1", name: "Zugang" })).toBe("Zugang");
    expect(werName(m, { name: "Zugang" })).toBe("Zugang");
    for (const w of [null, undefined, "x", 5, {}, { name: 3 }]) expect(werName(m, w), String(w)).toBe("");
  });
});

describe("Verlauf des Monats", () => {
  it("jedes Ereignis trägt seinen Namen", () => {
    const erwartet = { abschluss: "abgeschlossen", wiederoeffnung: "wiedergeöffnet", lohnexport: "Lohnexport bestätigt",
      "lohnexport-freigabe": "Lohnexport freigegeben", "korrektur-beginn": "Korrektur begonnen", "korrektur-freigabe": "Korrektur freigegeben",
      "korrektur-verwerfen": "Korrektur verworfen", "konto-veraltet": "Konto als veraltet vermerkt", "konto-neu-gerechnet": "Konto neu gerechnet" };
    for (const [art, t] of Object.entries(erwartet)) expect(verlaufArtText({ art }), art).toBe(t);
    expect(verlaufArtText({ art: "klaerung", schritt: "eroeffnet" })).toBe("Klärung eröffnet");
    expect(verlaufArtText({ art: "klaerung", schritt: "vermerk" })).toBe("Vermerk zur Klärung");
    expect(verlaufArtText({ art: "klaerung", schritt: "geschlossen", ergebnis: "nicht-klaerbar" })).toBe("Klärung geschlossen: nicht klärbar");
    expect(verlaufArtText({ art: "klaerung", schritt: "geschlossen" })).toBe("Klärung geschlossen");
  });
  it("Unbekanntes und Fehlendes bleibt „abgeschlossen“ (wie bisher), nie ein Text der Eingabe", () => {
    for (const x of [null, undefined, {}, { art: "constructor" }, { art: "__proto__" }, { art: "<b>x</b>" }]) expect(verlaufArtText(x), JSON.stringify(x)).toBe("abgeschlossen");
  });
  it("Klärungsverlauf: die handelnde Person mit Namen, ohne Personalliste der Name des Ereignisses", () => {
    const v = [{ art: "klaerung", schritt: "eroeffnet", text: "Zeilen fehlen", am: "2026-11-02", wer: { personId: "p1", name: "Testladen Eck" } }];
    const m = { personen: [{ id: "p1", vorname: "Anna", nachname: "Muster" }] };
    expect(klaerungVerlauf(v, m)[0].wer).toBe("Anna Muster");
    expect(klaerungVerlauf(v)[0].wer).toBe("Testladen Eck");
  });
});

describe("Abbrechen verwirft die Eingaben", () => {
  it("Klärung: Text und Ergebnis sind nach dem Abbrechen leer", () => {
    lohnSchalterSetzen({ klaerung: true });
    try {
      const sitz = { rolle: "leitung", person: { id: "p1", rolle: "leitung" },
        mandant: { id: "m1", personen: [], monatsabschluss: { "2026-10": { abgeschlossen: true, klaerung: { status: "offen", anlaesse: ["EXPORT_ABWEICHEND"] } } } } };
      const a = aufbau(MonatsKlaerung, { sitz, ym: "2026-10", akt: { monatKorrektur: async () => ({ ok: true }) } });
      a.klick("Vermerk oder Abschluss");
      const eingabe = () => a.feld((p) => typeof p.value === "string" && !p["aria-label"]);
      eingabe().props.onChange({ target: { value: "Angefangener Text" } });
      finde(a.zeichne(), (n) => n.props["aria-label"] === "Ergebnis des Klärungsvorgangs")[0].props.onChange({ target: { value: "nicht-klaerbar" } });
      expect(eingabe().props.value).toBe("Angefangener Text");
      a.klick("Abbrechen");
      a.klick("Vermerk oder Abschluss");
      expect(eingabe().props.value, "Text").toBe("");
      expect(finde(a.zeichne(), (n) => n.props["aria-label"] === "Ergebnis des Klärungsvorgangs")[0].props.value, "Ergebnis").toBe("");
    } finally { lohnSchalterSetzen(undefined); }
  });

  it("Tarifwechsel: Bezug, Tarif, Monat und Code sind nach dem Abbrechen zurückgesetzt", () => {
    const s = { id: "m1", name: "Haus", tarif: "basis", tarifVerlauf: [] };
    const a = aufbau(TarifwechselFormular, { s, akt: { tarifWechseln: async () => {} } });
    a.klick("Tarif wechseln");
    const bezug = () => a.feld((p) => p.maxLength === 120);
    const code = () => a.feld((p) => p.maxLength === 16);
    bezug().props.onChange({ target: { value: "Zustimmung laut Akte 17" } });
    code().props.onChange({ target: { value: "123456" } });
    expect(bezug().props.value).toBe("Zustimmung laut Akte 17");
    a.klick("Abbrechen");
    a.klick("Tarif wechseln");
    expect(bezug().props.value, "Bezug").toBe("");
    expect(code().props.value, "Code").toBe("");
  });
});

describe("Fragen an die Daten: Beispiele", () => {
  const props = { rolle: "planer", katalog: [{ id: "a", beispiel: "Wer hat im November Urlaub?" }], frage: "", busy: false, meldung: "", onFrage() {}, onLos() {} };
  const zaehle = (m, t) => m.split(t).length - 1;
  it("ohne Antwort stehen die Beispiele unter dem Feld", () => {
    expect(zaehle(renderToStaticMarkup(h(FragenFormular, { ...props, ergebnis: null })), "Wer hat im November Urlaub?")).toBe(1);
  });
  it("nennt die Absage die möglichen Fragen selbst, folgt keine zweite Liste; bei Erfolg stehen sie wieder da", () => {
    const abgelehnt = { status: "keine_abfrage", verfuegbareAbfragen: [{ id: "a", beispiel: "Wer hat im November Urlaub?" }] };
    const m = renderToStaticMarkup(h(FragenFormular, { ...props, ergebnis: abgelehnt }));
    expect(m).not.toContain(FRAGEN_TEXTE.beispiele);
    expect(zaehle(m, "Wer hat im November Urlaub?"), "höchstens einmal (in der Antwort)").toBeLessThanOrEqual(1);
    const ok = renderToStaticMarkup(h(FragenFormular, { ...props, ergebnis: { status: "ok", verfuegbareAbfragen: abgelehnt.verfuegbareAbfragen } }));
    expect(ok).toContain(FRAGEN_TEXTE.beispiele);
  });
});

describe("Quelltextanker", () => {
  it("Tagesfenster: Escape fragt nicht nach „Eingaben verwerfen“ (nur die Auswahl der Person, nichts Ungespeichertes)", () => {
    expect(lies("src/ansichten/tagesdetail.jsx")).toMatch(/<Sheet open onClose=\{onClose\} titel=\{fLang\(datum\)\} width=\{840\} sofort>/);
  });
  it("Import alter Dienstpläne: nach einer Datei mit falschen Spalten führt ein Knopf zur Dateiauswahl zurück", () => {
    expect(lies("src/ansichten/import-schicht.jsx")).toMatch(/Andere Datei wählen/);
  });
  it("Lohnarten: der Verlauf nennt die Person über werName", () => {
    expect(lies("src/komponenten/lohnvorbereitung.jsx")).toMatch(/werName\(m, v\.geaendertVon\)/);
  });
});

describe("Browser-Spec e2e/nutzerablaeufe-2.spec.mjs: Vertrag", () => {
  const SPEC = lies("e2e/nutzerablaeufe-2.spec.mjs");
  const HILFEN = lies("e2e/nutzerablauf-hilfen.mjs");
  it("hat die Abläufe B0 bis B9 (ohne B4) in dieser Reihenfolge; der Tarifwechsel mit zweitem Faktor kommt zuletzt", () => {
    const nummern = [...SPEC.matchAll(/^\s+test\("B(\d+) /gm)].map((x) => Number(x[1]));
    expect(nummern).toEqual([0, 1, 2, 3, 5, 6, 7, 8, 9]);
  });
  it("läuft nur im Tischformat, überspringt sich ohne Schalter und ohne Festuhr", () => {
    expect(SPEC).toMatch(/const PROJEKTE = \["1024x768"\];/);
    expect(SPEC).toMatch(/test\.skip\([^)]*produktivAn\(\)/);
    expect(SPEC).toContain("versatzMs()");
  });
  it("legt einen eigenen Raum an (der Demo-Betrieb bleibt unberührt); kein Netz außer der Schleife, keine Zugangswerte, keine Reste der Fehlersuche", () => {
    expect(SPEC).toContain("testbetriebAnlegen(");
    for (const q of [SPEC, HILFEN]) {
      expect(q).not.toMatch(/https?:\/\/(?!127\.0\.0\.1|localhost)/);
      expect(q).not.toMatch(/centric-dienstplanung\.de/);
      expect(q).not.toMatch(/console\.log|\.only\(|debugger|waitForTimeout\(\s*\d{5,}/);
      expect(q).not.toMatch(/\b[A-Z0-9]{4}-[A-Z0-9]{4}-[A-Z0-9]{4}\b/);
    }
  });
});
