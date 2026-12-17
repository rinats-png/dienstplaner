/* ==========================================================================
   Bedienbarkeit jenseits des Telefons (17.12.2026, e2e/bedienbarkeit-messung.spec.mjs, Hilfen e2e/bedienbarkeit.mjs): Prüfung ohne Browser.

   Je Fehlerklasse, die der Browserlauf gefunden oder ausgeschlossen hat, ein Test:
     1. Schrift in Datenfarben (Dienstart, Einheit) im Tagesblatt des Monatsplans: Die Farbe ist ein Datum des Betriebs; als Schrift
        steht sie nur über lesbar() (≥ 4,5:1 auf der Tönung, hell und dunkel). Anlass: axe color-contrast bei 768 und 1024 px
        (#3C7C8C auf der Tönung 4,07:1 hell, 3,19:1 dunkel; #017070 auf dem Kartengrund 2,87:1 dunkel).
     2. Tab-Lauf: Auswertung fokusBewerten (Fokus außerhalb des Fensters, verdeckt, ohne Fläche; WCAG 2.4.11).
     3. Aufbau der Messspec: gemeinsame Messfunktionen der Telefonmessung, Breiten und Themen, keine Lade-Haken, Selbsttest der Messung.
   Rein deterministisch: kein Browser, kein Netz, keine Uhr.
   Aufruf: npx vitest run pruefungen/bedienbarkeit-messung.test.js
   ========================================================================== */
import { describe, it, expect, afterEach } from "vitest";
import { readFileSync } from "node:fs";
import { C_HELL, C_DUNKEL, C } from "../src/farben.js";
import { dunkelSetzen, lesbar } from "../src/ui/thema.js";
import { kontrastVon } from "../src/gestalt/lesbar.js";
import { merkeStelle, ersatzFokus } from "../src/ui/dialogfokus.js";
import { fokusBewerten, BREITEN, KLEIN, THEMEN } from "../e2e/bedienbarkeit-bewertung.mjs";

const lies = (rel) => readFileSync(new URL(`../${rel}`, import.meta.url), "utf8");
const mische = (farbe, grund, a) => "#" + [1, 3, 5].map((i) => Math.round(parseInt(farbe.slice(i, i + 2), 16) * a
  + parseInt(grund.slice(i, i + 2), 16) * (1 - a)).toString(16).padStart(2, "0")).join("");
const mitThema = (dunkel, fn) => {
  const alt = { ...C };
  try { Object.assign(C, dunkel ? C_DUNKEL : C_HELL); dunkelSetzen(dunkel); return fn(); } finally { dunkelSetzen(false); Object.assign(C, alt); }
};

describe("Tagesblatt: Datenfarben als Schrift nur über lesbar()", () => {
  const TAGESDETAIL = lies("src/ansichten/tagesdetail.jsx");
  /* Die Farben, bei denen der Browserlauf den Fehler zeigte (Standardfarbe einer Dienstart der Vorlage und eine Einheitsfarbe). */
  const FARBEN = ["#3C7C8C", "#017070"];

  it("der Reiter der Dienstart und der Name der Einheit tragen lesbar(…), nicht die rohe Farbe", () => {
    expect(TAGESDETAIL).toMatch(/color: on \? lesbar\(d\.farbe, [\d.]+\) : C\.dim/);
    expect(TAGESDETAIL).toMatch(/color: eh \? lesbar\(eh\.farbe\) : C\.dimmer/);
    expect(TAGESDETAIL, "keine rohe Datenfarbe als Schrift").not.toMatch(/color: (on \? d\.farbe|eh \? eh\.farbe)/);
  });

  for (const dunkel of [false, true]) {
    for (const farbe of FARBEN) {
      it(`${dunkel ? "dunkel" : "hell"} ${farbe}: lesbar() erreicht ≥ 4,5:1 auf der Tönung des Reiters und auf dem Kartengrund; die rohe Farbe nicht überall`, () => {
        mitThema(dunkel, () => {
          const schrift = lesbar(farbe, 5.5);
          const toenung = mische(farbe, dunkel ? C.flaeche : C.bg, 0x1E / 255);
          expect(kontrastVon(schrift, toenung), `Reiter ${schrift} auf ${toenung}`).toBeGreaterThanOrEqual(4.5);
          const name = lesbar(farbe);
          for (const grund of dunkel ? [C.flaeche, C.flaecheStill] : [C.bg, C.flaeche]) {
            expect(kontrastVon(name, grund), `Einheit ${name} auf ${grund}`).toBeGreaterThanOrEqual(4.5);
          }
        });
      });
    }
  }

  it("Gegenprobe (Mutation): die rohe Farbe fällt in den gemessenen Fällen unter 4,5:1", () => {
    mitThema(false, () => expect(kontrastVon("#3C7C8C", mische("#3C7C8C", C.bg, 0x1E / 255))).toBeLessThan(4.5));
    mitThema(true, () => {
      expect(kontrastVon("#3C7C8C", mische("#3C7C8C", C.flaeche, 0x1E / 255))).toBeLessThan(4.5);
      expect(kontrastVon("#017070", C.flaecheStill)).toBeLessThan(4.5);
    });
  });
});

/* Fokusrückgabe, wenn der Auslöser beim Schließen nicht mehr da ist (Plan-Nachtrag über dem Tagesblatt: das Raus der Karte war beim
   Öffnen schon weg, der Fokus lag am body und fiel beim Schließen auf die Seite). Ohne Browser: ein kleines Modell des Dokuments. */
describe("Dialogfokus: Ersatz für einen ersetzten oder gesperrten Auslöser", () => {
  const alt = globalThis.document;
  afterEach(() => { globalThis.document = alt; });
  /** Knoten mit focus(): setzt activeElement nur, wenn nicht gesperrt (wie der Browser). */
  const knoten = (tag, o = {}) => {
    const k = { tagName: tag, isConnected: true, children: [], gesperrt: false, contains: (x) => x === k || k.children.some((c) => c.contains && c.contains(x)), ...o };
    k.focus = () => { if (!k.gesperrt && k.isConnected) globalThis.document.activeElement = k; };
    return k;
  };
  const dokument = (blaetter) => {
    const body = knoten("BODY");
    const doc = { body, activeElement: body, querySelectorAll: () => blaetter };
    globalThis.document = doc;
    return doc;
  };

  it("body oder fehlender Auslöser ergibt keine Stelle", () => {
    const doc = dokument([]);
    expect(merkeStelle(doc.body)).toBeNull();
    expect(merkeStelle(null)).toBeNull();
  });
  it("derselbe Platz im Elternknoten bekommt den Fokus, wenn der Auslöser ersetzt wurde", () => {
    const zelle = knoten("TD"), neu = knoten("TD");
    const zeile = knoten("TR", { children: [knoten("TD"), neu] });
    dokument([]);
    const spur = { eltern: zeile, platz: 1, tag: zelle.tagName };
    ersatzFokus(spur, null);
    expect(globalThis.document.activeElement).toBe(neu);
  });
  it("ist die Stelle gesperrt oder fort, bekommt das oberste offene Blatt den Fokus (nicht der body)", () => {
    const blatt = knoten("DIV"), nachtrag = knoten("DIV");
    const zeile = knoten("TR", { children: [knoten("BUTTON", { gesperrt: true })] });
    dokument([blatt, nachtrag]);
    ersatzFokus({ eltern: zeile, platz: 0, tag: "BUTTON" }, nachtrag);
    expect(globalThis.document.activeElement, "das Fenster selbst ist ausgenommen").toBe(blatt);
    globalThis.document.activeElement = globalThis.document.body;
    ersatzFokus(null, null);
    expect(globalThis.document.activeElement).toBe(nachtrag);
  });
  it("kein offenes Blatt und keine Stelle: nichts geschieht, kein Fehler", () => {
    const doc = dokument([]);
    expect(() => ersatzFokus(null, null)).not.toThrow();
    expect(doc.activeElement).toBe(doc.body);
  });
  it("beide Blätter (Sheet und Fenster) rufen den Ersatz auf, auch wenn der Auslöser der body war", () => {
    const hook = lies("src/ui/dialogfokus.js"), sheet = lies("src/ui/leisten.jsx");
    expect(hook).toMatch(/vorher === document\.body \|\| document\.activeElement !== vorher\) ersatzFokus\(spur, knoten\)/);
    expect(sheet).toMatch(/z === document\.body \|\| document\.activeElement !== z\) ersatzFokus\(spurVorher\.current, knoten\)/);
  });
});

describe("Tab-Lauf: Auswertung (WCAG 2.4.11, 2.4.3)", () => {
  const s = (name, o = {}) => ({ name, innen: true, verdeckt: null, sichtbar: true, ...o });
  it("saubere Schritte ergeben keinen Fund", () => {
    expect(fokusBewerten([s("a"), s("b")])).toEqual([]);
  });
  it("Fokus außerhalb des Fensters, verdeckt und ohne Fläche werden benannt, doppelte nur einmal", () => {
    const f = fokusBewerten([s("a", { innen: false }), s("a", { innen: false }), s("b", { verdeckt: "div.decke" }), s("c", { sichtbar: false, innen: false })]);
    expect(f).toEqual(["a: Fokus außerhalb des Fensters", "b: Fokus verdeckt von div.decke", "c: Fokus auf einem Element ohne Fläche"]);
  });
});

describe("Aufbau der Messspec", () => {
  const SPEC = lies("e2e/bedienbarkeit-messung.spec.mjs");
  const HILFEN = lies("e2e/bedienbarkeit.mjs");
  it("Breiten: Tablet hoch, Tablet quer, Desktop; niedrige Fenster für Dialoge; Hell und Dunkel", () => {
    expect(BREITEN.map((b) => b.id)).toEqual(["768x1024", "1024x768", "1440x900"]);
    expect(KLEIN.every((b) => b.h <= 480)).toBe(true);
    expect(THEMEN.map((t) => t.thema)).toEqual(["hell", "dunkel"]);
  });
  it("die Spec nutzt die Messfunktionen der Telefonmessung (kein zweites Messwerkzeug) und die Rollen Leitung, Planung, Beschäftigte", () => {
    expect(HILFEN).toContain('from "./telefon-messung.mjs"');
    expect(HILFEN).toMatch(/telefonMessen/);
    expect(HILFEN).toMatch(/zielGroesseBewerten/);
    for (const rolle of ["leitung", "planer", "mitarbeiter"]) expect(SPEC, rolle).toContain(rolle);
  });
  it("sie läuft nur mit den Schaltern der produktiven Funktionen, mit eigenem Betrieb, ohne Lade-Haken und ohne Echtserver", () => {
    expect(SPEC).toContain("produktivAn()");
    expect(SPEC).not.toMatch(/--import|NODE_OPTIONS|E2E_BASIS_URL|E2E_EXTERN_ADMIN/);
    expect(SPEC).toMatch(/Date\.now\(\)[^\n]*zeit-ok/);
  });
  it("sie misst die neuen Ansichten: Monatsklärung, Freigabemodell, Ausfall-Vorschlag, Änderungsübersicht, Plan-Nachtrag, Leitstand, Altplan, Art der Vertretung", () => {
    for (const k of ["leitung-monatsklaerung", "leitung-freigabemodell-ausgefuellt", "ausfall-ergebnis", "aenderungen", "plan-nachtrag", "hinweise-", "altplan-vorschau", "leitung-betrieb"])
      expect(SPEC, k).toContain(k);
  });
  it("sie misst die Branchenmodule in der Testumgebung der Module (zwölf Zeilen, Oberflächen), ohne eigenen Lade-Haken", () => {
    expect(SPEC).toContain("moduleUmgebung()");
    expect(SPEC).toContain("betrieb-branchenmodule");
    expect(SPEC).toMatch(/zeilen < 12 \|\| n < 5/);
  });
  it("sie prüft Dialoge (Fokusfalle, Escape, Fokus zurück, kleine Höhe), Eingaben, Navigation und PWA (Manifest, Offline-Hinweis)", () => {
    for (const k of ["dialogProbe", "KLEIN", "Anmeldung @", "person-hinzufuegen-fehler", "seitenleiste-offen", "W1 Manifest", "W2 Offline-Hinweis"])
      expect(SPEC, k).toContain(k);
  });
  it("Selbsttest der Messung: Der Tab-Lauf und die Dialogprobe schlagen bei eingebauten Fehlern an", () => {
    expect(SPEC).toContain("erkennen eingebaute Fehler");
    const selbsttest = SPEC.slice(SPEC.indexOf("erkennen eingebaute Fehler"), SPEC.indexOf('test.describe("Bedienbarkeit Tablet und Desktop: Messung"'));
    for (const k of ["verdeckt", "außerhalb", "ohne zugänglichen Namen", "verlässt den Dialog", "rollt nicht"]) expect(selbsttest, k).toContain(k);
  });
});
