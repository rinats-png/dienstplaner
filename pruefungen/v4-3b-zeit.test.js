/* ==========================================================================
   V4-3b (dritter Schnitt) — Hauptansicht Zeit/Abrechnung: Form-Literale auf Tokens

   Akzeptanz (docs/acc45/work-packages.json, V4-3b): Inline-borderRadius/boxShadow-Literale der Hauptansicht durch
   Tokens ersetzt; keine Änderung an Fachlogik, Rollen, Accessible Names oder Klassennamen.
   Nur das bestehende V4-System: Radiusstufen V4_RADIEN (src/v4/tokens.js) als var(--v4-r-…). Keine Neugestaltung,
   keine Farbänderung (Zeit/Abrechnung ist schon farbrein). Zuordnung wie Plan und Personal
   (pruefungen/v4-radiusstufen.mjs). Die Abrechnungslogik ist nicht Gegenstand; nur Inline-Stile ändern sich.

   Geprüft:
     - Messung (werkzeug/v4-inventar.mjs): Form-Literale nur die begründete Ausnahme (Legendenfeld der Belastbarkeit:
       26×16 px, Radius 4; die kleinste Stufe 8 px ist >= halbe Kante und machte das Feld zur Kapsel); „ohne V4-Form“
       nur noch ungeplanthinweis.jsx (Inhalt ohne eigene Fläche, die Form trägt der Aufrufer, Nachtrag V4-3b Zeit);
     - feste Tabelle je Datei: Stufe jeder Stelle; die Regel prüft die Tabelle; alt/kante gegen die Basis (B2);
     - kein neuer Übergang (V4-2d): einziger Übergang bleibt wörtlich `width .25s` (Urlaubsplanung geteilt);
     - Darstellung (serverseitig gerendert): Kontoblatt mit großer Stufe, Endpunkt als Pille, Text unverändert.

   Keine Uhr, kein Netz.
   ========================================================================== */
import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { inventar, jeHauptansicht, hauptansicht, ohneKommentare } from "../werkzeug/v4-inventar.mjs";
import { V4_RADIEN } from "../src/v4/tokens.js";
import { Kontoblatt } from "../src/ansichten/kontoblatt.jsx";
import { regelStufe, stufenIn, ladeBasisFixture, abgleichMitFixture, gitGegenprobe } from "./v4-radiusstufen.mjs";
import { ohneWCrystalB } from "./w-crystal-b-nachtrag.mjs";   // W-CRYSTAL-B: CR12-117 (belastbarkeit.jsx)
import { ohneW291402Kapazitaet } from "./w29-1402-kapazitaet-nachtrag.mjs";   // W29-1402: Kapazitaetsvorschau in AntraegeGeteilt

const WURZEL = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const lies = (d) => readFileSync(path.join(WURZEL, d), "utf8").replace(/\r\n/g, "\n");

/** Basis des Schnitts (origin/integration/release-v4 mit V4-3b Plan #440 und Personal #442). */
const BASIS = "c11a6a72";

/** W-CRYSTAL-B: CR12-117 Legendenfeld in belastbarkeit.jsx jetzt auf var(--v4-r-klein); 0 Ausnahmen in dieser Zeile. */
const AUSNAHMEN = {};

/** Ohne V4-Form bleibt nur der Inhaltsbaustein ohne eigene Fläche (Rahmen: Card in dienstkarte.jsx, MKarte in mobil.jsx). */
const OHNE_FORM = ["src/ansichten/ungeplanthinweis.jsx"];

/** Feste Zuordnung je Stelle (Quelltextreihenfolge). alt = Radius vorher (px; "50 %" als halbe Kante);
 *  kante = kleinere Kante, falls fest. */
/** Neu seit der Basis des Schnitts (wie W107): nicht in Tabelle und Fixture. 13.12.: F10/F14. */
const NEU_SEIT_BASIS = ["src/ansichten/personalansatz.jsx"];

const ZEIT_ZUORDNUNG = {
  "src/ansichten/abrechnungsdaten.jsx": [],
  "src/ansichten/antraege.jsx": [{ wo: "Statusleiste Breite 4", alt: 2, kante: 4, stufe: "pille" }],
  "src/ansichten/antraegegeteilt.jsx": [{ wo: "Wochenzeile", alt: 9, stufe: "klein" },
    { wo: "Auslastungsbalken Höhe 22", alt: 6, kante: 22, stufe: "klein" }],
  "src/ansichten/auftraggeberbericht.jsx": [],
  "src/ansichten/belastbarkeit.jsx": [{ wo: "Wochenzeile", alt: 10, stufe: "mittel" },
    { wo: "Dienstbalken Höhe 26", alt: 6, kante: 26, stufe: "klein" }, { wo: "Tabelle Raster", alt: 8, stufe: "klein" }],
  "src/ansichten/belastung.jsx": [],
  "src/ansichten/datenmitnahme.jsx": [],
  "src/ansichten/kontoblatt.jsx": [{ wo: "Hinweis ohne Werte", alt: 24, stufe: "gross" },
    { wo: "Blatt", alt: 24, stufe: "gross" }, { wo: "Endpunkt 10×10 (50 %)", alt: 5, kante: 10, stufe: "pille" }],
  "src/ansichten/korrekturantraege.jsx": [],
  "src/ansichten/korrekturen.jsx": [],
  "src/ansichten/korrekturoffene.jsx": [],
  "src/ansichten/krankmeldung.jsx": [],
  "src/ansichten/krankmeldungen-offen.jsx": [],
  "src/ansichten/lohnausgabe.jsx": [],
  "src/ansichten/monatsabschluss.jsx": [{ wo: "Rückfrage-Kasten", alt: 6, stufe: "klein" }],
  "src/ansichten/monatskorrektur.jsx": [],
  "src/ansichten/stempelpuffer.jsx": [],
  "src/ansichten/stempeluhr.jsx": [],
  "src/ansichten/tauschboerse.jsx": [],
  "src/ansichten/therapieminuten.jsx": [],
  "src/ansichten/ungeplanthinweis.jsx": [],
  "src/ansichten/urlaubsrunde.jsx": [],
  "src/ansichten/wunschdienste.jsx": [{ wo: "Tagesknopf", alt: 11, stufe: "mittel" },
    { wo: "Legendenmarke 17×17", alt: 6, kante: 17, stufe: "klein" }, { wo: "Marke 24×24", alt: 8, kante: 24, stufe: "klein" }],
};

/** Übergänge je Datei vor V4-3b (Zeit), wörtlich; dürfen sich nicht ändern (V4-2d). */
const UEBERGAENGE = { "src/ansichten/antraegegeteilt.jsx": ['transition: "width .25s"'] };

describe("V4-3b Zeit/Abrechnung: Messung", () => {
  it("Form-Literale nur die begründete Ausnahme, keine Farbliterale, ohne V4-Form nur der Inhaltsbaustein", async () => {
    const inv = await inventar();
    const zeit = jeHauptansicht(inv)["Zeit/Abrechnung"];
    expect(zeit.ohneForm).toEqual(OHNE_FORM);
    expect(zeit.farbLiterale).toBe(0);
    expect(zeit.formErreicht).toBe(zeit.sichtbar - OHNE_FORM.length);
    const mitLiteral = Object.fromEntries(inv.eintraege
      .filter((x) => hauptansicht(x) === "Zeit/Abrechnung" && x.formLiterale > 0).map((x) => [x.datei, x.formLiterale]));
    expect(mitLiteral).toEqual(AUSNAHMEN);
    expect(zeit.voll).toBe(zeit.sichtbar - Object.keys(AUSNAHMEN).length - OHNE_FORM.length);
  }, 60000);

  it("feste Tabelle: jede Stelle trägt genau die Stufe der Zuordnungsregel", async () => {
    const inv = await inventar();
    const dateien = inv.eintraege.filter((e) => hauptansicht(e) === "Zeit/Abrechnung").map((e) => e.datei)
      .filter((d) => !NEU_SEIT_BASIS.includes(d)).sort();
    expect(Object.keys(ZEIT_ZUORDNUNG).sort()).toEqual(dateien);
    for (const [datei, stellen] of Object.entries(ZEIT_ZUORDNUNG)) {
      for (const s of stellen) expect(regelStufe(s.alt, s.kante), `${datei}: ${s.wo} (${s.alt})`).toBe(s.stufe);
      expect(stufenIn(ohneW291402Kapazitaet(datei, ohneWCrystalB(datei, lies(datei)))), datei).toEqual(stellen.map((s) => s.stufe));
    }
    expect(Object.values(ZEIT_ZUORDNUNG).flat()).toHaveLength(13);
  }, 60000);

  /* Review #443 (B1): immer gegen die eingecheckte Fixture (auch im flachen CI-Checkout); git show nur als Gegenprobe. */
  it("Tabellenwerte alt/kante stimmen mit der Basis überein, ohne Git aus der Fixture (Review #442 B2, #443 B1)", () => {
    const fx = ladeBasisFixture(WURZEL);
    expect(fx.schnitte["Zeit/Abrechnung"].basis.startsWith(BASIS)).toBe(true);
    expect(abgleichMitFixture(fx, "Zeit/Abrechnung", ZEIT_ZUORDNUNG, (d) => ohneW291402Kapazitaet(d, ohneWCrystalB(d, lies(d))))).toEqual([]);
  });

  it("Gegenprobe: Fixture gleich dem Basis-Quelltext (git show); ohne Git-Verlauf sichtbar übersprungen", (ctx) => {
    const g = gitGegenprobe(WURZEL, ladeBasisFixture(WURZEL), "Zeit/Abrechnung");
    if (g === null) return ctx.skip("kein Git-Verlauf: der Fixture-Abgleich oben hat geprüft");
    expect(g).toEqual([]);
  });

  it("W-CRYSTAL-B: Legendenfeld nutzt var(--v4-r-mikro) (4 px) statt Literal 4 px", () => {
    const q = ohneKommentare(lies("src/ansichten/belastbarkeit.jsx"));
    expect(q.match(/width: 26, height: 16, borderRadius: "var\(--v4-r-mikro\)"/g)).toHaveLength(1);
    expect(q).not.toMatch(/width: 26, height: 16, borderRadius: 4\b/);
  });

  it("kein neuer Übergang (V4-2d): Anzahl und Wert je Datei wie vorher", () => {
    for (const datei of Object.keys(ZEIT_ZUORDNUNG)) {
      const q = ohneKommentare(lies(datei));
      expect((q.match(/transition/gi) || []).length, datei).toBe((UEBERGAENGE[datei] || []).length);
      expect(q.match(/transition:\s*("[^"]*"|'[^']*'|`[^`]*`)/g) || [], datei).toEqual(UEBERGAENGE[datei] || []);
    }
  });
});

describe("V4-3b Zeit/Abrechnung: Darstellung", () => {
  const m = { einstellungen: { ausgleichGrenze: 40 } };
  const verlauf = [{ kto: 2, label: "Jan" }, { kto: 5, label: "Feb" }, { kto: 8, label: "Mär" }];

  it("Kontoblatt: Blatt mit großer Stufe, Endpunkt als Pille, kein fester Radius, Text unverändert", () => {
    const x = renderToStaticMarkup(h(Kontoblatt, { m, verlauf, jetzt: 8, trend: 6 }));
    expect(x).toContain("border-radius:var(--v4-r-gross)");
    expect(x).toContain("border-radius:var(--v4-r-pille)");
    expect(x).not.toMatch(/border-radius:(?!var\()/);
    expect(x).toContain(`aria-hidden="true"`);
    expect(x).toContain("Grenze");
  });

  it("Kontoblatt ohne Werte: ehrlicher Hinweis mit großer Stufe", () => {
    const x = renderToStaticMarkup(h(Kontoblatt, { m, verlauf: [], jetzt: NaN, trend: NaN }));
    expect(x).toContain("Für dein Stundenkonto liegen noch keine Werte vor.");
    expect(x).toContain("border-radius:var(--v4-r-gross)");
    expect(x).not.toMatch(/border-radius:(?!var\()/);
  });
});
