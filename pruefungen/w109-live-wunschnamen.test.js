/* ==========================================================================
   W109 (Opus, mittel): Live-Probe F6 Wunschdienste (e2e/live/funktionen.live.mjs) gegen die Knopfnamen der Oberfläche.
   Seit W103/W105 heißen die Blätterknöpfe „Vorheriger/Nächster Monat“ und die Tagesknöpfe tragen kein aria-label mehr (Name aus
   dem sichtbaren Text plus .nurLeser). Die Namensmuster der Probe stehen in e2e/live/wunsch-namen.mjs; hier werden sie gegen das
   gerenderte Blatt und die Seite geprüft (zugänglicher Name nachgebildet: Text ohne aria-hidden). Kein Server, keine Produktion.
   ========================================================================== */
import { describe, it, expect, beforeAll, afterAll, vi } from "vitest";
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { readFileSync, readdirSync } from "node:fs";

const HEUTE = "2026-11-04";
let F, N;
beforeAll(async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date(`${HEUTE}T10:00:00Z`));
  F = await import("../src/lib/fachlogik.js");
  N = await import("../e2e/live/wunsch-namen.mjs");
}, 120000);
afterAll(() => { vi.useRealTimers(); });

const lies = (d) => readFileSync(new URL(`../${d}`, import.meta.url), "utf8");
const akt = new Proxy({}, { get: () => () => undefined });
const sitzung = () => {
  const m = F.demobestand().mandanten.find((x) => x.id === "m-lindenhof");
  const person = m.personen.find((p) => p.rolle === "mitarbeiter");
  return { rolle: "kunde", mandant: m, person };
};
/** Zugänglicher Name eines Knopfs ohne aria-label: Text ohne aria-hidden-Teile, Leerraum zusammengefasst. */
const nameAus = (knopf) => {
  const a = knopf.match(/^<button[^>]*aria-label="([^"]*)"/);
  if (a) return a[1];
  return knopf.replace(/<span aria-hidden="true">[\s\S]*?<\/span>/g, "").replace(/<svg[\s\S]*?<\/svg>/g, "")
    .replace(/<[^>]+>/g, "").replace(/\s+/g, " ").trim();
};
const knoepfe = (html) => (html.match(/<button[\s\S]*?<\/button>/g) || []);

describe("W109 Live-Probe F6: Namen wie in der Oberfläche", () => {
  it("Blätterknöpfe: die Muster der Probe treffen Blatt und Seite der Wunschdienste", async () => {
    const { Wunschdienste } = await import("../src/ansichten/wunschdienste.jsx");
    for (const html of [renderToStaticMarkup(h(Wunschdienste, { sitz: sitzung(), akt })),
      renderToStaticMarkup(h(Wunschdienste, { sitz: sitzung(), akt, onClose: () => {} }))]) {
      const namen = knoepfe(html).map(nameAus);
      expect(namen.filter((n) => N.MONAT_VOR.test(n))).toEqual(["Nächster Monat"]);
      expect(namen.filter((n) => N.MONAT_ZURUECK.test(n))).toEqual(["Vorheriger Monat"]);
    }
  });
  it("Blätterknöpfe aller Ansichten: jedes aria-label eines Monatsknopfs in src/ trifft eines der Muster", () => {
    const dateien = (d) => readdirSync(new URL(`../${d}`, import.meta.url), { withFileTypes: true })
      .flatMap((e) => (e.isDirectory() ? dateien(`${d}/${e.name}`) : /\.jsx?$/.test(e.name) ? [`${d}/${e.name}`] : []));
    const labels = new Set();
    for (const d of dateien("src")) for (const m of lies(d).matchAll(/aria-label="((?:Vorheriger|Nächster) Monat|Monat (?:vor|zurück))"/g)) labels.add(m[1]);
    expect([...labels].sort()).toEqual(["Monat vor", "Monat zurück", "Nächster Monat", "Vorheriger Monat"]);
    for (const l of labels) expect(N.MONAT_VOR.test(l) || N.MONAT_ZURUECK.test(l), l).toBe(true);
  });
  it("Tagesknopf: genau ein Knopf je Tag (auch 1. vs. 11.), Art aus dem Namen", async () => {
    const { Wunschdienste } = await import("../src/ansichten/wunschdienste.jsx");
    const sitz = sitzung();
    sitz.mandant.wuensche = [{ personId: sitz.person.id, datum: "2026-11-20", art: "moechte" },
      { personId: sitz.person.id, datum: "2026-11-21", art: "lieber_nicht" }];
    const html = renderToStaticMarkup(h(Wunschdienste, { sitz, akt, onClose: () => {} }));
    const namen = knoepfe(html).filter((k) => /class="wunschtag"/.test(k)).map(nameAus);
    expect(namen).toHaveLength(30);
    for (const [iso, art] of [["2026-11-01", null], ["2026-11-11", null], ["2026-11-20", "moechte"], ["2026-11-21", "lieber_nicht"]]) {
      const treffer = namen.filter((n) => N.wunschtagName(iso).test(n));
      expect(treffer, iso).toHaveLength(1);
      expect(N.wunschArtAus(treffer[0]), iso).toBe(art);
    }
  });
  it("Probe F6 liest kein aria-label an Tagesknöpfen und nutzt die gemeinsamen Muster", () => {
    const q = lies("e2e/live/funktionen.live.mjs");
    const f6 = q.slice(q.indexOf('test("F6 Wunschdienste'), q.indexOf('test("F7 '));
    expect(f6.length).toBeGreaterThan(500);
    expect(f6).not.toMatch(/getAttribute\("aria-label"\)/);
    expect(f6).toMatch(/wunschtagName\(/);
    expect(f6).toMatch(/wunschArtAus\(/);
    expect(q).toMatch(/from "\.\/wunsch-namen\.mjs"/);
    expect(q).toMatch(/name: diff > 0 \? MONAT_VOR : MONAT_ZURUECK/);
    expect(q).not.toMatch(/\^\(Weiter\|Monat vor\)\$/);
  });
});

/* W109 (Opus, niedrig): Die Inline-Stile der zehn umgezogenen W107-Dateien (vorher in der Summe der Querschnittszeile gepinnt,
   565 → 388) sind je Datei im Nachtrag gepinnt und werden in ihrer Zeile mit befundeNeuW107 geprüft; konto.jsx (57) war schon
   in der Einstiegszeile gepinnt. Abdeckung nicht schmaler als vorher: 120 + 57 = 177 = 565 − 388. */
describe("W109 Inline-Stile der W107-Dateien gepinnt", () => {
  it("je Datei festgehalten, Summe wie die Abnahme der Querschnittszeile; Abweichung → Befund in der Zeile", async () => {
    const W = await import("./w107-nachtrag.mjs");
    const { inventar } = await import("../werkzeug/v4-inventar.mjs");
    expect(Object.keys(W.INLINE_STIL_W107).sort()).toEqual([...W.DATEIEN_W107]);
    const summe = (f) => Object.entries(W.INLINE_STIL_W107).filter(([d]) => f(d)).reduce((a, [, n]) => a + n, 0);
    expect(summe((d) => d !== "src/konto.jsx")).toBe(596); /* W-KIM-04 (28.12.2026): +3 betreiber-ki-kosten.jsx (vorher 593). */ /* W-KI-06 + REV-930 P3-4 (28.12.2026): +10 lohnfreigabe-freigaben.jsx (vorher 583). */ /* M22 W10+W13 (22.12.2026): +0 betreiber-ki-loeschkontrolle.jsx, +37 supportzugriff.jsx (vorher 546). */ /* FB6-08 (20.12.2026): +5 betreiberdienstmodelle.jsx (vorher 541). */ /* CRYSTAL-R8/W12 (20.12.2026, 87e9aeb77): +3 einrichtungszugriff.jsx (91→94, vorher 538). */ /* W69-TELEFON-BETREIBER-WP21 (19.12.2026): −8 betreibergrosskunden.jsx, −9 einrichtungszugriff.jsx (vorher 555). */ /* W62-W65 Sammelintegration (19.12.2026): +111 betreibergrosskunden.jsx, +100 einrichtungszugriff.jsx (vorher 344). */ /* 17.12.: +18 in entwurfsmodell-steuerung.jsx (neue Karte Freigabemodell, nur vorhandene Bausteine; Ursache der Abweichung 326 → 344). */ /* Nr. 67/WP-I35 13.12.: +9 in lohnfreigabe-freigaben.jsx. */ /* Nr. 69/73 13.12.: +6 in lohnfreigabe-freigaben.jsx. */ /* Nr. 63/75 und 65/66/70 13.12.: +14 in lohnfreigabe-freigaben.jsx. */ /* Meldungen 13.12.: +13 in betreibermeldungen.jsx. */ /* Urlaubsfristen 13.12.: +46 in urlaubsfristen.jsx. +1: Verlauf der Anrechnung (8B). */ /* WP-48 Größenwarnung 13.12.: +1 in resturlaub-hinweise.jsx. */ /* Identitätsklärung in eigenen Räumen 12.12.: +1 in lohnfreigabe-freigaben.jsx (Hinweisliste „nicht prüfbar“). */ /* Identitätsklärung (Variante A) 12.12.: +19 in lohnfreigabe-freigaben.jsx (Karte der Betreiberkonsole). */ /* Urlaubsanspruch 12.12.: +13 in urlaubsanspruch.jsx. */ /* Hinweis „Keine Gutschrift“ 12.12.: +2 in arbeitszeitverteilung.jsx. */ /* Vertretungskarten 12.12.: +1 in zugangsuebergang.jsx (Innenabstand). */ /* § 34a 12.12.: +19 in s34a.jsx. */ /* Eigensperre 12.12.: +3 in eigenzugang.jsx. */ /* W215 (06.12.2026): 120 + 43 Inline-Stile der Karten Vertragsdaten und Aufbewahrungsregister in lohnfreigabe-freigaben.jsx (je Datei in INLINE_STIL_W107 festgehalten: 22 → 65). */
    /* W215: +43 in lohnfreigabe-freigaben.jsx (W107-Datei, nicht in der Querschnittssumme). Nr. 47 (11.12.2026, geführte 2FA-Einrichtung): −12 in
       src/konto.jsx (45 statt 57), die Anzeige von Schlüssel und Codes steht im Baustein src/komponenten/faktor-assistent.jsx. */
    expect(summe(() => true)).toBe(565 - 388 + 43 - 12 + 3 + 16 + 19 + 1 + 1 + 13 + 19 + 1 + 1 + 46 + 1 + 13 + 5 + 9 + 6 + 9 + 18 - 2 + 111 + 100 - 8 - 9 + 3 + 5 + 37 + 10 + 3); /* W-KIM-04 (28.12.2026): +3 betreiber-ki-kosten.jsx. */ /* W-KI-06 + REV-930 P3-4 (28.12.2026): +10 lohnfreigabe-freigaben.jsx. */ /* M22 W10+W13 (22.12.2026): +0 betreiber-ki-loeschkontrolle.jsx, +37 supportzugriff.jsx. */ /* FB6-08 (20.12.2026): +5 betreiberdienstmodelle.jsx (vorher 541). */ /* CRYSTAL-R8/W12 (20.12.2026, 87e9aeb77): +3 einrichtungszugriff.jsx (91→94). */ /* W69-TELEFON-BETREIBER-WP21 (19.12.2026): −8 betreibergrosskunden.jsx, −9 einrichtungszugriff.jsx. */ /* W62-W65 Sammelintegration (19.12.2026): +111 betreibergrosskunden.jsx, +100 einrichtungszugriff.jsx. */ /* W52 (19.12.2026): −2 in src/konto.jsx (WiederherstellungNeu nutzt FaktorCodesVerwahren). */ /* 17.12.: +18 in entwurfsmodell-steuerung.jsx (neue Karte Freigabemodell). */ /* +9: Selbstbuchung. */ /* +6: Ankündigungen Nr. 69/73. */ /* +14: Vertragsdaten. */ /* +46: urlaubsfristen.jsx. +1: WP-48 Größenwarnung. */ /* +19: Identitätsklärung (Variante A) in lohnfreigabe-freigaben.jsx. +1: Hinweisliste „nicht prüfbar“ (eigene Räume). */
    const inv = await inventar();
    const fx = { schnitte: {} };
    const echt = (d) => lies(d);
    /* gegen ein verändertes Inventar: +1 Inline-Stil in einer Datei der Zeile Plan → Befund */
    const anders = { ...inv, eintraege: inv.eintraege.map((x) => (x.datei === "src/ansichten/monatsplan-personen.jsx" ? { ...x, inlineStil: x.inlineStil + 1 } : x)) };
    expect(W.befundeNeuW107("Plan/Dienstplan", anders, fx, echt).filter((b) => /Inline-Stile/.test(b)))
      .toEqual(["src/ansichten/monatsplan-personen.jsx: Inline-Stile 11 statt 10"]);
    for (const z of Object.keys(W.NEU_SEIT_BASIS_W107))
      expect(W.befundeNeuW107(z, inv, fx, echt).filter((b) => /Inline-Stile/.test(b)), z).toEqual([]);
  }, 300000);
});

/* W109 (Opus, niedrig): design.json Nr. 19 — der Messwert im Feld `messung` folgt dem jüngsten Beleg (W105: 8,9 % / 0,696);
   die Stufe bleibt bis zur Abnahme. */
describe("W109 design.json Nr. 19", () => {
  it("messung = jüngster Beleg im Text, Stufe unverändert", () => {
    const a = JSON.parse(lies("docs/kennzahlen/design.json")).ansichten.find((x) => x.nr === "19");
    expect(a.messung).toEqual({ abweichungProzent: 8.9, rasterKorrelation: 0.696, h1: "32px", karten: 3 });
    expect(a.abnahmeBeleg).toMatch(/Gemessen 8\.9 % \/ 0\.696/);
    expect(a.abnahme).toBe("geringe Abweichung");
    expect(a.status).toBe("umgesetzt");
  });
});
