/* ==========================================================================
   Bedienbarkeit jenseits des Telefons (17.12.2026, e2e/bedienbarkeit-messung.spec.mjs, Hilfen e2e/bedienbarkeit.mjs): Prüfung ohne Browser.

   Je Fehlerklasse, die der Browserlauf gefunden oder ausgeschlossen hat, ein Test:
     1. Schrift in Datenfarben (Dienstart, Einheit) im Tagesblatt des Monatsplans: Die Farbe ist ein Datum des Betriebs; als Schrift
        steht sie nur über lesbar() (≥ 4,5:1 auf der Tönung, hell und dunkel). Anlass: axe color-contrast bei 768 und 1024 px
        (#3C7C8C auf der Tönung 4,07:1 hell, 3,19:1 dunkel; #017070 auf dem Kartengrund 2,87:1 dunkel).
     2. Tab-Lauf: Auswertung fokusBewerten (Fokus außerhalb des Fensters, verdeckt, ohne Fläche; WCAG 2.4.11).
     3. Datenfarben als Schrift an fünf weiteren Stellen (Diagramm der Schichtmodelle, Assistent, Personalakte, Zeitachse, Ziehbegleiter),
        Monatsklärung (sichtbare Begründung) und Plan-Nachtrag nach „Abbrechen“ (Lage in Worten): Abschnitt „Lesbarkeit und Rückmeldungen“.
     4. Aufbau der Messspec: gemeinsame Messfunktionen der Telefonmessung, Breiten und Themen, keine Lade-Haken, Selbsttest der Messung.
   Rein deterministisch: kein Browser, kein Netz, keine Uhr.
   Aufruf: npx vitest run pruefungen/bedienbarkeit-messung.test.js
   ========================================================================== */
import { describe, it, expect, afterEach } from "vitest";
import { readFileSync } from "node:fs";
import { C_HELL, C_DUNKEL, C } from "../src/farben.js";
import { dunkelSetzen, lesbar } from "../src/ui/thema.js";
import { kontrastVon } from "../src/gestalt/lesbar.js";
import { schriftAuf } from "../src/lib/schrift-auf.js";
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { MonatsKlaerung, klaerungVerlauf } from "../src/ansichten/monatsklaerung.jsx";
import { NichtGespeichert, SPEICHERLAGE } from "../src/ansichten/speicherlage.jsx";
import { lohnSchalterSetzen } from "../src/lib/lohn-schalter.js";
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

/* ------------------------------ Lesbarkeit und Rückmeldungen (17.12.2026) ------------------------------ */
describe("Lesbarkeit: Datenfarben als Schrift nur über lesbar() (weitere Stellen)", () => {
  const FARBEN = ["#3C7C8C", "#017070", "#F2C94C", "#1D4ED8"];
  const STELLEN = [
    ["src/ui/diagramme.jsx", /color: v \? lesbar\(v\.farbe, [\d.]+\) : C\.dimmer/, /color: v \? v\.farbe/],
    ["src/ansichten/assistent2.jsx", /color: d \? lesbar\(d\.farbe, [\d.]+\) : C\.dimmer/, /color: d \? d\.farbe/],
    ["src/ansichten/personalakte.jsx", /color: an \? lesbar\(q\.farbe, [\d.]+\) : C\.dimmer/, /color: an \? q\.farbe/],
    ["src/ansichten/zeitachse.jsx", /color: lesbar\(abwArt\(z\.abw\.art\)\.farbe, [\d.]+\) \}/, /color: abwArt\(z\.abw\.art\)\.farbe/],
  ];
  for (const [datei, mit, roh] of STELLEN) {
    it(`${datei}: die Farbe steht als Schrift nur über lesbar(), nicht roh`, () => {
      const q = lies(datei);
      expect(q).toMatch(mit);
      expect(q, "keine rohe Datenfarbe als Schrift").not.toMatch(roh);
      expect(q).toMatch(/import \{[^}]*\blesbar\b[^}]*\} from "(\.\.\/ui\/|\.\/)thema\.js"/);
    });
  }
  for (const dunkel of [false, true]) {
    it(`${dunkel ? "dunkel" : "hell"}: lesbar(farbe, 5.5) erreicht ≥ 4,5:1 auf der Tönung (Zelle, Reiter, Abwesenheit) in allen vier Farben`, () => {
      mitThema(dunkel, () => {
        for (const farbe of FARBEN) {
          const schrift = lesbar(farbe, 5.5);
          const grund = dunkel ? C.flaeche : C.bg;
          for (const a of [0x12, 0x1C, 0x22]) {
            const toenung = mische(farbe, grund, a / 255);
            expect(kontrastVon(schrift, toenung), `${farbe}: ${schrift} auf ${toenung}`).toBeGreaterThanOrEqual(4.5);
          }
        }
      });
    });
  }
  it("Ziehbegleiter: schriftAuf() behält die bevorzugte Schrift, solange sie 4,5:1 erreicht, sonst Weiß oder Fast-Schwarz mit dem größeren Kontrast", () => {
    for (const farbe of [...FARBEN, "#FFFFFF", "#000000", "#E8D44D", "#7C3AED", "#B03A0A"]) {
      const s = schriftAuf(farbe, "#ffffff");
      const beste = Math.max(kontrastVon("#ffffff", farbe), kontrastVon("#111111", farbe));
      expect(kontrastVon(s, farbe), `${farbe}: ${s}`).toBeGreaterThanOrEqual(Math.min(4.5, beste) - 0.001);
    }
    expect(schriftAuf("#F2C94C", "#ffffff"), "helle Fläche: dunkle Schrift (Weiß nur 1,7:1)").toBe("#111111");
    expect(schriftAuf("#1D4ED8", "#ffffff"), "dunkle Fläche: Weiß bleibt").toBe("#ffffff");
    expect(schriftAuf("keine-farbe", "#ffffff"), "kein Hexwert: bevorzugte Farbe wie bisher").toBe("#ffffff");
    const q = lies("src/ui/ziehen.jsx");
    expect(q).toContain('color: last.farbe ? schriftAuf(last.farbe, "#ffffff") : C.aufAkzent');
    expect(q).not.toMatch(/color: last\.farbe \? "#fff"/);
  });
});

describe("Monatsklärung: die Begründung ist sichtbar", () => {
  const sitz = (abschnitt) => ({ rolle: "leitung", person: { id: "p1", rolle: "leitung" }, mandant: { id: "m1", monatsabschluss: { "2026-10": abschnitt } } });
  const akt = { monatKorrektur: async () => ({ ok: true }) };
  const ZEIT = "2026-11-03T09:15:00.000Z";
  const VERLAUF = [
    { art: "eroeffnet", am: ZEIT, wer: { name: "Test Leitung", rolle: "leitung" }, text: "Eine Person fehlt im Export, Lohnbüro fragt nach." },
    { art: "vermerk", am: "2026-11-04T10:00:00.000Z", wer: { name: null }, text: "Rückmeldung des Lohnbüros liegt vor." },
  ];
  const html = (abschnitt) => { lohnSchalterSetzen({ klaerung: true }); return renderToStaticMarkup(h(MonatsKlaerung, { sitz: sitz(abschnitt), ym: "2026-10", akt })); };
  const nurText = (x) => x.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ");
  afterEach(() => lohnSchalterSetzen(undefined));

  it("der Verlauf des Servers (Art, Datum, Name, eingegebener Text) steht in Worten da; Fremdes und leere Texte fallen weg", () => {
    expect(klaerungVerlauf(VERLAUF)).toEqual([
      { art: "Eröffnet", am: "03.11.2026", wer: "Test Leitung", text: VERLAUF[0].text },
      { art: "Vermerk", am: "04.11.2026", wer: "", text: VERLAUF[1].text }]);
    expect(klaerungVerlauf(null)).toEqual([]);
    expect(klaerungVerlauf([null, 3, { art: "vermerk", text: "" }, { art: "vermerk", text: 7 }])).toEqual([]);
    const t = nurText(html({ abgeschlossen: true, klaerung: { status: "offen", anlaesse: [{ code: "ZEILEN_FEHLEN" }], verlauf: VERLAUF } }));
    expect(t).toContain("Eröffnet am 03.11.2026, Test Leitung: Eine Person fehlt im Export, Lohnbüro fragt nach.");
    expect(t).toContain("Vermerk am 04.11.2026: Rückmeldung des Lohnbüros liegt vor.");
    expect(t).toContain("offen (Zeilen fehlen)");
  });
  it("ohne Vorgang kein Verlauf; der Hinweis sagt, wer den Anlass nennt", () => {
    const x = html({ abgeschlossen: true });
    expect(x).not.toContain("Verlauf des Klärungsvorgangs");
    expect(nurText(x)).toContain("er nennt ihn nach dem Eröffnen hier");
  });
  it("das Eingabefeld hat eine sichtbare Beschriftung samt Pflichtangabe und Zeichenzahl (nicht nur Platzhalter oder aria-label)", () => {
    const q = lies("src/ansichten/monatsklaerung.jsx");
    expect(q).toContain('label="Beschreibung des Klärungsvorgangs (Begründung)"');
    expect(q).toMatch(/Pflicht, \$\{KLAERUNG_TEXT\.min\}–\$\{KLAERUNG_TEXT\.max\} Zeichen \(jetzt \$\{laenge\}\)/);
    expect(q).not.toMatch(/placeholder=/);
    expect(q).not.toContain('aria-label="Beschreibung des Klärungsvorgangs"');
  });
});

describe("Plan-Nachtrag: nach „Abbrechen“ steht die Lage in Worten", () => {
  const zeige = (lage) => renderToStaticMarkup(h(NichtGespeichert, { lage, melde: () => {}, aufGeloest: () => {} })).replace(/<[^>]+>/g, " ").replace(/\s+/g, " ");
  const LAGE = { art: "nachtrag", text: "Der Dienstplan vom 2026-12-10 liegt in der Vergangenheit. Eine Änderung braucht einen Plan-Nachtrag mit Grund.",
    grund: "", status: 409, zeit: "2026-12-17T08:00:00.000Z", tag: "2026-12-10", monat: null, zellen: ["p1|2026-12-10"] };
  it("die Lage „nachtrag“ hat einen eigenen Eintrag (nicht die unbekannte Lage mit „nicht zu erkennen“) mit „Noch einmal senden“", () => {
    expect(SPEICHERLAGE.nachtrag).toBeDefined();
    expect(SPEICHERLAGE.nachtrag.nochmal).toBe(true);
    const t = zeige(LAGE);
    expect(t).toContain("Die Änderung an einem vergangenen Tag ist nicht gespeichert");
    expect(t).toContain("Plan-Nachtrag");
    expect(t).toContain("Noch einmal senden");
    expect(t).toContain("Als Datei sichern");
    expect(t).not.toContain("von hier aus nicht zu erkennen");
    expect(t, "keine technische Lagebezeichnung").not.toMatch(/Lage: nachtrag|ABWEICHUNG_VERGANGEN/);
  });
  it("Gegenprobe: eine wirklich unbekannte Lage behält ihren Text", () => {
    expect(zeige({ art: "gibt-es-nicht", text: "x" })).toContain("von hier aus nicht zu erkennen");
  });
  it("Abbrechen im Fenster lässt die Änderung als „nicht gespeichert“ stehen (Schutz vor stillem Verlust), Schließen und Abbrechen setzen dieselbe Lage", () => {
    const app = lies("src/App.jsx");
    const block = app.slice(app.indexOf("{nachtragFrage && ("), app.indexOf("{/* W196 Ende */}"));
    expect(block.match(/setNichtGespeichert\(SP\.ausstehend\(\)\)/g)).toHaveLength(2);
  });
});
