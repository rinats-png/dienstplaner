/* ==========================================================================
   BP-B1 — Beschäftigte sehen ihren eigenen Bereich in „Meine Schichten“ (WP-19.4, Abnahme Pflege, Befund BP-B1)

   Geprüft wird die Karte „Mein Bereich“ (src/module/eigener-bereich.js, eine Zeile in src/ansichten/meineschichten.jsx) mit der
   Sicht, die der Server der Rolle liefert (bestandFuerRolle, rechte.mjs): nur der eigene Eintrag, nur wirkendes Modul, keine fremde
   Zuordnung, kein Entwurf, keine rohe Kennung. Nur erfundene Daten. Browser: e2e/bp1-eigener-bereich.spec.mjs.
   ========================================================================== */
import { describe, it, expect, beforeAll, afterAll, vi } from "vitest";
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { readFileSync } from "node:fs";
import { bestandFuerRolle } from "../server/lib/rechte.mjs";

const HEUTE = "2026-12-10";
const tagPlus = (n) => new Date(Date.parse(`${HEUTE}T12:00:00.000Z`) + n * 86400000).toISOString().slice(0, 10);
const T1 = tagPlus(3), T2 = tagPlus(4), T3 = tagPlus(5);
const YM = HEUTE.slice(0, 7);
const akt = new Proxy({}, { get: () => () => undefined });
let MS, E, MO;
beforeAll(async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date(`${HEUTE}T10:00:00Z`));
  MS = await import("../src/ansichten/meineschichten.jsx");
  E = await import("../src/module/eigener-bereich.js");
  MO = await import("../src/ansichten/mobil.jsx");
}, 120000);
afterAll(() => { vi.useRealTimers(); });

const FRUEH = { id: "F", name: "Frühdienst", start: "06:00", ende: "14:00", ort: "Haus" };
const person = (id, rolle, einheit) => ({ id, vorname: `V${id}`, nachname: `N${id}`, rolle, bereich: rolle === "mitarbeiter" || rolle === "subplaner" ? einheit : "ALLE",
  status: "aktiv", qualifikationen: [], zugehoerigkeit: [{ ab: "2020-01-01", einheitId: einheit }] });
const bestand = (aendern = () => {}) => {
  const m = { id: "m-a", name: "Pflegeheim Abnahme", status: "aktiv", tarif: "pro", branche: "pflege", pakete: ["pflege"],
    einstellungen: { ruhezeit: 11, maxFolge: 6, branchenmodule: { bereichsplan: { an: true } } },
    einheiten: [{ id: "e1", name: "Haus Nord", versatzTage: 0, bereiche: [{ id: "b1", name: "Wohnbereich 1", soll: { F: 2 } }, { id: "b2", name: "Wohnbereich 2", soll: { F: 2 } }] },
      { id: "e2", name: "Haus Süd", versatzTage: 0, bereiche: [{ id: "b4", name: "Station Süd", soll: { F: 1 } }] }],
    standorte: [], dienstarten: [FRUEH], zyklus: { tage: ["-", "-", "-", "-", "-", "-", "-"] }, anker: "2026-01-05", qualifikationen: [], kompetenzen: [], betriebsmittel: [],
    personen: [person("el", "leitung", "e1"), person("ep", "planer", "e1"), person("w1", "mitarbeiter", "e1"), person("w2", "mitarbeiter", "e1"), person("x1", "mitarbeiter", "e2")],
    abweichungen: { [`w1|${T1}`]: "F", [`w1|${T2}`]: "F", [`w2|${T1}`]: "F", [`x1|${T1}`]: "F" },
    anfragen: [], notrufe: [], nachrichten: [], dienstbuch: [], abwesenheiten: [],
    bereichsPlan: { [`w1|${T1}`]: "b1", [`w1|${T2}`]: "b2", [`w2|${T1}`]: "b2", [`x1|${T1}`]: "b4" } };
  aendern(m);
  return m;
};
/** Was der Server der Rolle liefert (Sicht), als Sitzung der Oberfläche. */
const sitz = (m, rolle, personId) => {
  const s = bestandFuerRolle({ version: 9, mandanten: [m] }, { rolle, person: personId, betrieb: 0 }).mandanten[0];
  return { rolle: "kunde", zugangRolle: rolle, mandant: s, person: s.personen.find((p) => p.id === personId) };
};
const seite = (s) => renderToStaticMarkup(h(MS.MeineSchichten, { sitz: s, akt, ym: YM }));
const karte = (html) => { const i = html.indexOf('aria-label="Mein Bereich"'); return i < 0 ? "" : html.slice(i, html.indexOf("Kommende Dienste", i)); };

describe("BP-B1 Karte „Mein Bereich“ für Beschäftigte", () => {
  it("zeigt nur den eigenen Bereich je Tag mit Dienst, nichts von anderen Personen oder Einheiten", () => {
    const html = seite(sitz(bestand(), "mitarbeiter", "w1"));
    const k = karte(html);
    expect(k).toContain("Mein Bereich");
    expect(k).toContain("Wohnbereich 1");
    expect(k).toContain("Wohnbereich 2");
    expect(k.indexOf("Wohnbereich 1"), "Tagesfolge").toBeLessThan(k.indexOf("Wohnbereich 2"));
    expect(k).toContain("Frühdienst");
    expect(k).not.toMatch(/Vw2|Nw2|Vx1|Station Süd/);
    expect(k.match(/<li\b/g).length, "genau zwei Tage (T1, T2)").toBe(2);
  });
  it("die Sicht der Beschäftigten enthält keine fremde Zuordnung; die Funktion filtert zusätzlich nach der eigenen Person", () => {
    const voll = bestand();
    const s = sitz(voll, "mitarbeiter", "w2");
    expect(Object.keys(s.mandant.bereichsPlan || {})).toEqual([`w2|${T1}`]);
    expect(E.eigeneBereicheAnTagen(s.mandant, s.person, [T1, T2, T3]).map((z) => [z.datum, z.bereich])).toEqual([[T1, "Wohnbereich 2"]]);
    /* Auch mit der vollen Sicht (Planung, Leitung) bleibt es bei der eigenen Person. */
    const w1 = voll.personen.find((p) => p.id === "w1");
    expect(E.eigeneBereicheAnTagen(voll, w1, [T1, T2, T3]).map((z) => [z.datum, z.bereich])).toEqual([[T1, "Wohnbereich 1"], [T2, "Wohnbereich 2"]]);
  });
  it("Modul ausgeschaltet, nicht gebucht oder geplant: keine Karte, Meine Schichten unverändert", () => {
    const ohneKarte = seite(sitz(bestand((m) => { m.bereichsPlan = {}; m.einstellungen.branchenmodule = {}; }), "mitarbeiter", "w1"));
    expect(ohneKarte).not.toContain("Mein Bereich");
    const aus = seite(sitz(bestand((m) => { m.einstellungen.branchenmodule.bereichsplan = { an: false }; }), "mitarbeiter", "w1"));
    expect(aus).not.toContain("Mein Bereich");
    expect(aus, "ausgeschaltet: identisch zur Seite ohne Zuordnung").toBe(ohneKarte);
    const ungebucht = seite(sitz(bestand((m) => { m.pakete = []; }), "mitarbeiter", "w1"));
    expect(ungebucht).not.toContain("Mein Bereich");
    expect(ungebucht).not.toContain("Wohnbereich");
  });
  it("Modul wirkt, aber keine Zuordnung in den kommenden Tagen: ruhiger Hinweis, keine Liste", () => {
    const k = karte(seite(sitz(bestand(), "mitarbeiter", "el")));
    expect(k).toContain("noch keinem Bereich zugeordnet");
    expect(k).not.toMatch(/<li\b/);
  });
  it("Entwurfsmonat und Abwesenheit: kein Bereich an diesem Tag; freigegebener Monat: Bereich sichtbar", () => {
    const entwurf = (m) => { m.einstellungen.planFreigabePflicht = true; };
    const alsEntwurf = sitz(bestand(entwurf), "mitarbeiter", "w1");
    alsEntwurf.mandant = { ...alsEntwurf.mandant, sichtEntwuerfe: { heute: HEUTE } };
    expect(E.eigeneBereicheAnTagen(alsEntwurf.mandant, alsEntwurf.person, [T1, T2])).toEqual([]);
    const frei = sitz(bestand((m) => { entwurf(m); m.freigaben = { [YM]: { stand: 1, zeit: "2026-12-01T08:00:00.000Z", durch: null } }; }), "mitarbeiter", "w1");
    frei.mandant = { ...frei.mandant, sichtEntwuerfe: { heute: HEUTE } };
    expect(E.eigeneBereicheAnTagen(frei.mandant, frei.person, [T1, T2]).length).toBe(2);
    const krank = sitz(bestand((m) => { m.abwesenheiten = [{ id: "a1", personId: "w1", art: "urlaub", von: T1, bis: T1 }]; }), "mitarbeiter", "w1");
    expect(E.eigeneBereicheAnTagen(krank.mandant, krank.person, [T1, T2]).map((z) => z.datum)).toEqual([T2]);
  });
  it("unbekannte Bereichskennung oder kein Dienst am Tag: nichts, nie die rohe Kennung", () => {
    const s = sitz(bestand((m) => { m.bereichsPlan[`w1|${T1}`] = "geloescht-42"; m.bereichsPlan[`w1|${T3}`] = "b1"; }), "mitarbeiter", "w1");
    const z = E.eigeneBereicheAnTagen(s.mandant, s.person, [T1, T2, T3]);
    expect(z.map((x) => x.datum), "T1 unbekannt, T3 ohne Dienst").toEqual([T2]);
    expect(seite(s)).not.toContain("geloescht-42");
  });
  it("Telefonansicht „Mein Plan“ (die Vorgabe der Beschäftigten im Schichtdienst): dieselbe Karte, ohne Modul keine", () => {
    const plan = (m) => renderToStaticMarkup(h(MO.MPlan, { sitz: sitz(m, "mitarbeiter", "w1"), akt, oeffnen() {} }));
    const k = karte(plan(bestand()));
    expect(k).toContain("Mein Bereich");
    expect(k).toContain("Wohnbereich 1");
    expect(k).not.toMatch(/Vw2|Nw2|Station Süd/);
    const aus = plan(bestand((m) => { m.einstellungen.branchenmodule.bereichsplan = { an: false }; }));
    expect(aus).not.toContain("Mein Bereich");
    expect(aus).not.toContain("Wohnbereich");
  });
  it("Schreiben ist nicht vorgesehen: die Karte hat weder Eingabefelder noch Knöpfe", () => {
    const k = karte(seite(sitz(bestand(), "mitarbeiter", "w1")));
    expect(k).not.toMatch(/<(input|select|button|textarea)\b/);
  });
  it("Quelltext: nur vorhandene Bausteine und Tokens, keine Farb- oder Formliterale", () => {
    const q = readFileSync(new URL("../src/module/eigener-bereich.js", import.meta.url), "utf8").replace(/\/\*[\s\S]*?\*\//g, "");
    expect(q).not.toMatch(/#[0-9a-fA-F]{3,8}\b|rgba?\(|hsla?\(|borderRadius|border-radius/);
    expect(q).toMatch(/from "\.\.\/ui\/bausteine\.jsx"/);
  });
});

describe("E2E-Spec BP-B1: axe-Flächen eindeutig, eigene Räume im Seed der Abnahme Pflege", () => {
  const lies = (datei) => readFileSync(new URL(`../${datei}`, import.meta.url), "utf8");
  const flaechen = (datei, konst) => {
    const q = lies(datei);
    const block = new RegExp(`${konst} = Object\\.freeze\\(\\[([\\s\\S]*?)\\]\\)`).exec(q);
    expect(block, datei).not.toBeNull();
    const n = [...block[1].matchAll(/"([^"]+)"/g)].map((x) => x[1]);
    for (const x of n) expect(q, x).toContain(`"${x}")`);
    return n;
  };
  it("drei Flächen, nirgends sonst vergeben, keine Ausnahme in axe-ausnahmen.json", () => {
    const a = flaechen("e2e/bp1-eigener-bereich.spec.mjs", "EIGENER_BEREICH_FLAECHEN");
    const alt = [["e2e/branchenmodule-ablauf.spec.mjs", "MODULE_FLAECHEN"], ["e2e/branchenmodule-rest.spec.mjs", "MODULE_REST_FLAECHEN"],
      ["e2e/wp19-abnahme-anlagen-konti.spec.mjs", "ABNAHME_FLAECHEN"], ["e2e/wp19-abnahme-pflege.spec.mjs", "ABNAHME_PFLEGE_FLAECHEN"]].flatMap(([d, k]) => flaechen(d, k));
    expect(a.length).toBe(3);
    expect(new Set([...a, ...alt]).size).toBe(a.length + alt.length);
    for (const x of a) expect(x).toMatch(/^module-eigener-bereich-[a-z0-9-]+$/);
    for (const x of JSON.parse(lies("e2e/axe-ausnahmen.json")).ausnahmen) expect(a).not.toContain(x.flaeche);
  });
  it("Räume „abnahme-pflege-bereich“ je Projekt (390x844, 1024x768) tragen das Präfix der Abnahme Pflege und sind von den anderen Räumen verschieden", async () => {
    const T = await import("../e2e/module-testumgebung.mjs");
    const S = await import("../e2e/module-seed.mjs");
    expect([...T.EIGENER_BEREICH_PROJEKTE]).toEqual(["390x844", "1024x768"]);
    for (const p of T.EIGENER_BEREICH_PROJEKTE) {
      const r = T.moduleRaum(p, "abnahme-pflege-bereich");
      expect(r).toBe(`e2e-module-abnahme-pflege-bereich-${p}`);
      expect(r.startsWith(S.ABNAHME_PFLEGE_PRAEFIX)).toBe(true);
      for (const anders of ["", "rest", "abnahme", "abnahme-pflege"]) expect(r).not.toBe(T.moduleRaum(p, anders));
    }
    expect(S.EIGENER_BEREICH_PRAEFIX.startsWith(S.ABNAHME_PFLEGE_PRAEFIX)).toBe(true);
    const betrieb = S.eigenerBereichErgaenzen(S.pflegeAbnahmeErgaenzen({ einheiten: [{ id: "e1" }], personen: [{ id: "p1" }, { id: "p2" }], abweichungen: {}, qualifikationen: [] }));
    expect(betrieb.personen.find((p) => p.id === "p1")).toMatchObject({ rolle: "mitarbeiter", bereich: "e1" });
    expect(betrieb.personen.find((p) => p.id === "p2").rolle, "andere Personen unverändert").toBeUndefined();
    const q = lies("e2e/module-testumgebung.mjs");
    expect(q).toMatch(/\.\.\.Object\.values\(bereichRaeume\)\], \{ cwd/);
    expect(q).toMatch(/eigenerBereich: je\(bereichRaeume\)/);
  });
});
