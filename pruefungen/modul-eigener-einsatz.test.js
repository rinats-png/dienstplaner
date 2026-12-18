/* ==========================================================================
   MEIN EINSATZ — Beschäftigte sehen Posten, Bereitschaft und Rotation in „Meine Schichten“ (17.12.2026)

   Geprüft wird die Karte „Mein Einsatz“ (src/module/eigener-einsatz.js, je eine Zeile in src/ansichten/meineschichten.jsx und
   src/ansichten/mobil.jsx) mit der Sicht, die der Server der Rolle liefert (bestandFuerRolle, rechte.mjs): nur der eigene Eintrag,
   nur wirkendes Modul, keine fremde Einteilung, kein Entwurf, keine rohe Kennung, keine Stufe und kein Faktor der Bereitschaft,
   kein Ziel und kein unbestätigter Wechsel der Rotation. Nur erfundene Daten. Browser: e2e/branchenmodule-rest.spec.mjs.
   Aufruf: npx vitest run pruefungen/modul-eigener-einsatz.test.js
   ========================================================================== */
import { describe, it, expect, beforeAll, afterAll, vi } from "vitest";
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { readFileSync } from "node:fs";
import { bestandFuerRolle } from "../server/lib/rechte.mjs";

const HEUTE = "2026-12-10";
// zeit-ok: Bezugstag der Prüfung (feste Uhr), keine Laufzeituhr.
const tagPlus = (n) => new Date(Date.parse(`${HEUTE}T12:00:00.000Z`) + n * 86400000).toISOString().slice(0, 10);
const T1 = tagPlus(2), T2 = tagPlus(3), T3 = tagPlus(4);
const YM = HEUTE.slice(0, 7);
const akt = new Proxy({}, { get: () => () => undefined });
let MS, E;
beforeAll(async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date(`${HEUTE}T10:00:00Z`));
  MS = await import("../src/ansichten/meineschichten.jsx");
  E = await import("../src/module/eigener-einsatz.js");
}, 120000);
afterAll(() => { vi.useRealTimers(); });

const TAGDIENST = { id: "T", name: "Tagdienst", start: "06:00", ende: "18:00", ort: "Objekt" };
const person = (id, rolle) => ({ id, vorname: `V${id}`, nachname: `N${id}`, rolle, bereich: rolle === "mitarbeiter" ? "e1" : "ALLE",
  status: "aktiv", qualifikationen: [], zugehoerigkeit: [{ ab: "2020-01-01", einheitId: "e1" }] });
const bestand = (aendern = () => {}) => {
  const m = { id: "m-e", name: "Betrieb Einsatz", status: "aktiv", tarif: "pro", branche: "sicherheit", pakete: ["sicherheit", "klinik"],
    einstellungen: { ruhezeit: 11, maxFolge: 6, branchenmodule: { posten: { an: true }, bereitschaftsdienst: { an: true }, rotation: { an: true } } },
    einheiten: [{ id: "e1", name: "Station Nord", versatzTage: 0 }, { id: "e2", name: "Station Süd", versatzTage: 0 }],
    standorte: [], dienstarten: [TAGDIENST], zyklus: { tage: ["-", "-", "-", "-", "-", "-", "-"] }, anker: "2026-01-05", qualifikationen: [], kompetenzen: [], betriebsmittel: [],
    personen: [person("el", "leitung"), person("w1", "mitarbeiter"), person("w2", "mitarbeiter")],
    abweichungen: { [`w1|${T1}`]: "T", [`w1|${T2}`]: "T", [`w2|${T1}`]: "T" },
    objekte: [{ id: "ob1", name: "Hafenpark", posten: [{ id: "po1", name: "Haupttor", soll: { T: 1 } }, { id: "po2", name: "Streife", soll: { T: 1 }, alleinarbeit: true }] },
      { id: "ob2", name: "Lager", posten: [{ id: "po3", name: "Pforte", soll: { T: 1 } }] }],
    postenPlan: { [`w1|${T1}`]: "po1", [`w1|${T2}`]: [{ posten: "po1" }, { ab: "14:00", posten: "po2" }], [`w2|${T1}`]: "po3" },
    bereitschaftStufen: [{ id: "bs1", name: "Rufbereitschaft Ärztlicher Dienst", art: "rufbereitschaft", faktor: 0.25 }],
    bereitschaft: { [`w1|${T3}`]: { stufe: "bs1", beginn: "16:00", ende: "07:00", inanspruchnahmen: [{ von: "20:00", bis: "21:00" }] }, [`w2|${T3}`]: { stufe: "bs1", beginn: "17:00", ende: "08:00" } },
    rotationen: {
      [`r1|${tagPlus(5)}`]: { id: "r1", personId: "w1", art: "einsatz", einheitId: "e2", von: tagPlus(5), bis: tagPlus(12) },
      [`r2|${tagPlus(6)}`]: { id: "r2", personId: "w1", art: "zugehoerigkeit", einheitId: "e2", von: tagPlus(6) },
      [`r3|${tagPlus(7)}`]: { id: "r3", personId: "w1", art: "ziel", einheitId: "e2", von: tagPlus(7), pflicht: false },
      [`r4|${tagPlus(5)}`]: { id: "r4", personId: "w2", art: "einsatz", einheitId: "e2", von: tagPlus(5), bis: tagPlus(9) },
      [`r5|${tagPlus(1)}`]: { id: "r5", personId: "w1", art: "zugehoerigkeit", einheitId: "e2", von: tagPlus(1), bestaetigt: tagPlus(0), vermerk: "Mit der Leitung abgestimmt" },
    },
    anfragen: [], notrufe: [], nachrichten: [], dienstbuch: [], abwesenheiten: [] };
  aendern(m);
  return m;
};
const sitz = (m, rolle, personId) => {
  const s = bestandFuerRolle({ version: 9, mandanten: [m] }, { rolle, person: personId, betrieb: 0 }).mandanten[0];
  return { rolle: "kunde", zugangRolle: rolle, mandant: s, person: s.personen.find((p) => p.id === personId) };
};
const seite = (s) => renderToStaticMarkup(h(MS.MeineSchichten, { sitz: s, akt, ym: YM }));
const karte = (html) => { const i = html.indexOf('aria-label="Mein Einsatz"'); return i < 0 ? "" : html.slice(i, html.indexOf("Kommende Dienste", i)); };

describe("Karte „Mein Einsatz“ für Beschäftigte", () => {
  it("zeigt Posten (mit Postenwechsel und Alleinarbeit), Bereitschaft (nur das Fenster) und Rotation — nur die eigenen", () => {
    const k = karte(seite(sitz(bestand(), "mitarbeiter", "w1")));
    expect(k).toContain("Mein Einsatz");
    expect(k).toContain("Hafenpark, Haupttor");
    expect(k).toContain("ab 14:00 Uhr: Hafenpark, Streife");
    expect(k).toContain("(Alleinarbeit)");
    expect(k).toContain("Tagdienst");
    expect(k).toContain("Bereitschaft 16:00 bis 07:00 Uhr");
    expect(k).toContain("Einsatz: Station Süd");
    expect(k).not.toMatch(/Pforte|Lager|17:00 bis 08:00|Vw2|Nw2/);
    expect(k.indexOf("Haupttor"), "Tagesfolge").toBeLessThan(k.indexOf("Streife"));
  });
  it("Bereitschaft nennt weder Stufe noch Faktor noch Inanspruchnahme; die Sicht der Beschäftigten enthält sie auch nicht", () => {
    const s = sitz(bestand(), "mitarbeiter", "w1");
    const k = karte(seite(s));
    expect(k).not.toMatch(/Rufbereitschaft|0[.,]25|20:00|21:00|Inanspruch/);
    expect(s.mandant.bereitschaftStufen || []).toEqual([]);
    expect(Object.keys(s.mandant.bereitschaft || {})).toEqual([`w1|${T3}`]);
  });
  it("Rotation: ein Einsatz und ein bestätigter Wechsel erscheinen, ein Ziel und ein unbestätigter Wechsel nicht", () => {
    const s = sitz(bestand(), "mitarbeiter", "w1");
    const r = E.eigeneRotationen(s.mandant, s.person, Array.from({ length: 28 }, (_, i) => tagPlus(i)));
    expect(r.map((x) => [x.art, x.von, x.bis, x.einheit])).toEqual([
      ["zugehoerigkeit", tagPlus(1), null, "Station Süd"],
      ["einsatz", tagPlus(5), tagPlus(12), "Station Süd"],
    ]);
    const k = karte(seite(s));
    expect(k).toContain("Zugehörigkeit: Station Süd");
    expect(k.match(/Station Süd/g).length, "r5 + r1, nicht r2 (unbestätigt) und nicht r3 (Ziel)").toBe(2);
  });
  it("die Funktionen filtern nach der eigenen Person, auch mit der vollen Sicht (Planung, Leitung)", () => {
    const voll = bestand();
    const w1 = voll.personen.find((p) => p.id === "w1");
    const tage = [T1, T2, T3];
    expect(E.eigenePostenAnTagen(voll, w1, tage).map((z) => [z.datum, z.teile.map((t) => t.text)])).toEqual([[T1, ["Hafenpark, Haupttor"]], [T2, ["Hafenpark, Haupttor", "Hafenpark, Streife"]]]);
    expect(E.eigeneBereitschaftAnTagen(voll, w1, tage)).toEqual([{ datum: T3, beginn: "16:00", ende: "07:00" }]);
    expect(E.eigeneRotationen(voll, w1, [tagPlus(5)]).every((x) => x.art === "einsatz")).toBe(true);
  });
  it("kein Modul wirkt (ausgeschaltet, nicht gebucht): keine Karte, Meine Schichten unverändert", () => {
    const ohne = seite(sitz(bestand((m) => { m.einstellungen.branchenmodule = {}; m.postenPlan = {}; m.bereitschaft = {}; m.rotationen = {}; }), "mitarbeiter", "w1"));
    expect(ohne).not.toContain("Mein Einsatz");
    const aus = seite(sitz(bestand((m) => { m.einstellungen.branchenmodule = { posten: { an: false }, bereitschaftsdienst: { an: false }, rotation: { an: false } }; }), "mitarbeiter", "w1"));
    expect(aus).not.toContain("Mein Einsatz");
    expect(aus, "ausgeschaltet: identisch zur Seite ohne Daten").toBe(ohne);
    const ungebucht = seite(sitz(bestand((m) => { m.pakete = []; }), "mitarbeiter", "w1"));
    expect(ungebucht).not.toContain("Mein Einsatz");
  });
  it("nur ein Modul wirkt: nur dessen Abschnitt; wirkt ein Modul, aber nichts ist eingetragen: ruhiger Hinweis, keine Liste", () => {
    const nurPosten = karte(seite(sitz(bestand((m) => { m.einstellungen.branchenmodule = { posten: { an: true } }; }), "mitarbeiter", "w1")));
    expect(nurPosten).toContain("Hafenpark, Haupttor");
    expect(nurPosten).not.toMatch(/Bereitschaft 16|Einsatz: Station/);
    const leer = karte(seite(sitz(bestand(), "mitarbeiter", "el")));
    expect(leer).toContain("kein Posten, keine Bereitschaft und keine Rotation eingetragen");
    expect(leer).not.toMatch(/<li\b/);
  });
  it("unbekannter Posten und fehlender Dienst: nie eine rohe Kennung, kein Eintrag", () => {
    const m = bestand((x) => { x.postenPlan[`w1|${T1}`] = "po-gibt-es-nicht"; x.abweichungen[`w1|${T2}`] = "-"; });
    const k = karte(seite(sitz(m, "mitarbeiter", "w1")));
    expect(k).not.toMatch(/po-gibt-es-nicht|po1|po2/);
    expect(k).not.toContain("Haupttor");
  });
  it("Entwurfsmonat: der Server liefert Beschäftigten keine Einteilung, die Karte zeigt keinen Posten und keine Bereitschaft", () => {
    const s = sitz(bestand((m) => { m.einstellungen.planFreigabePflicht = true; }), "mitarbeiter", "w1");
    const k = karte(seite(s));
    expect(k).not.toMatch(/Haupttor|Bereitschaft 16/);
  });
});

describe("Einhängung", () => {
  it("meineschichten.jsx und mobil.jsx binden die Karte je einmal ein, neben „Mein Bereich“", () => {
    for (const d of ["src/ansichten/meineschichten.jsx", "src/ansichten/mobil.jsx"]) {
      const q = readFileSync(new URL(`../${d}`, import.meta.url), "utf8");
      expect(q.split("<EigenerEinsatz m={m} ich={ich} />").length, d).toBe(2);
      expect(q.indexOf("<EigenerBereich"), d).toBeLessThan(q.indexOf("<EigenerEinsatz"));
    }
  });
  it("die Karte schreibt nichts und zeigt keine Schreibknöpfe", () => {
    const q = readFileSync(new URL("../src/module/eigener-einsatz.js", import.meta.url), "utf8");
    expect(q).not.toMatch(/setzeFeld|onClick|button|fetch\(/);
  });
});
