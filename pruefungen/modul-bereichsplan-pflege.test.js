/* ==========================================================================
   WP-19.4 — Modul Bereichsplan: Zuordnung und Pflege der Bereiche (Pflege)

   Geprüft wird, was nach dem Server-Teilumfang (modul-bereichsplan.test.js) fehlte:
   - Server: neue oder geänderte Zuordnungen müssen auf einen Bereich des Betriebs zeigen, ein Bereich, der
     verschwindet, darf keine Zuordnung zurücklassen; Altbestand blockiert nicht; Ausnahmeweg Art. 16/17 wie beim Postenplan;
   - reine Pflegefunktionen (Bereich anlegen, ändern, Soll setzen, entfernen nur ohne Zuordnung, Zuordnung setzen und lösen);
   - Oberfläche: Zuordnung je Person (Leitung, Planung überall; Schichtverantwortung nur in der eigenen Einheit),
     Pflege der Bereiche nur Leitung und Planung, sonst nur Lesen; Beschäftigte und Betriebsrat sehen kein Feld;
   - Einhängepunkt (src/module/index.js) und Rollen am Server.
   Das Modul ist seit 2026-12-02 „vorlaeufig“ (echte Registry); der inerte Fall „geplant“ wird mit einer Registry-Kopie geprüft.
   ========================================================================== */
import { describe, it, expect } from "vitest";
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import {
  pruefeBereiche, bereichsplanZusammen, BEREICH_GRENZEN, bereichHinzufuegen, bereichAendern, bereichSollSetzen,
  bereichEntfernen, zuordnungSetzen,
} from "../server/lib/modul-bereichsplan.mjs";
import { BRANCHENMODULE, modulVon } from "../server/lib/branchenmodule.mjs";
import { bestandFuerRolle } from "../server/lib/rechte.mjs";
import { branchenbestand, schreibeAls as schreibeAlsEcht, SITZUNGEN } from "./hilfen/branchenbetrieb.mjs";
import { BereichsZuordnung, BereichsPflege, bereichsSchreibeVon, darfZuordnen } from "../src/module/bereichsplan-pflege.js";
import { MODUL_OBERFLAECHEN, pruefeOberflaechen } from "../src/module/index.js";
import { modulKontext, bereichSchreibenFuer } from "../src/module/zugriff.js";

const AKTIV = BRANCHENMODULE.map((x) => (x.id === "bereichsplan" ? { ...x, status: "vorlaeufig" } : x));
/* Der inerte Fall: Registry-Kopie mit „geplant“ (echt ist das Modul seit 2026-12-02 „vorlaeufig“; der Codepfad bleibt fail-closed). */
const GEPLANT = BRANCHENMODULE.map((x) => (x.id === "bereichsplan" ? { ...x, status: "geplant" } : x));
const schreibeAls = (g, r, aendern) => schreibeAlsEcht(g, r, aendern, { liste: AKTIV });
// zeit-ok: der Server prüft Tage gegen die echte Uhr (±2 Jahre); die Testtage sind fest und liegen im Fenster.
const T = "2026-11-10";
const E1 = [{ id: "b1", name: "Wohnbereich Nord", soll: { F: 2 } }, { id: "b2", name: "Wohnbereich Süd", soll: { F: 1 } }];
const E2 = [{ id: "b3", name: "Station 3", soll: { F: 1 } }];
const einheiten = () => [{ id: "e1", versatzTage: 0, bereiche: JSON.parse(JSON.stringify(E1)) }, { id: "e2", versatzTage: 0, bereiche: JSON.parse(JSON.stringify(E2)) }];
const pers = (id) => ({ id, vorname: "Vera", nachname: `Muster${id}` });
const gesamt = () => {
  const g = branchenbestand({ pakete: ["pflege"], branchenmodule: { bereichsplan: { an: true } } });
  const m = g.mandanten[0];
  m.einheiten = einheiten();
  m.dienstarten = [{ id: "F", name: "Früh", start: "06:00", ende: "14:00" }];
  m.bereichsPlan = {};
  return g;
};

describe("Zuordnung auf einen unbekannten Bereich (Server)", () => {
  const alt = { einheiten: einheiten(), bereichsPlan: {} };
  it("ein neuer oder geänderter Eintrag auf einen unbekannten Bereich wird abgewiesen", () => {
    expect(bereichsplanZusammen({ ...alt, bereichsPlan: { [`a1|${T}`]: "b9" } }, alt).grund).toMatch(/gibt es im Betrieb nicht/);
    expect(bereichsplanZusammen({ ...alt, bereichsPlan: { [`a1|${T}`]: "b1" } }, alt)).toEqual({});
    const alt2 = { ...alt, bereichsPlan: { [`a1|${T}`]: "b1" } };
    expect(bereichsplanZusammen({ ...alt2, bereichsPlan: { [`a1|${T}`]: "b9" } }, alt2).grund).toMatch(/gibt es im Betrieb nicht/);
  });
  it("Altbestand blockiert nicht: ein unveränderter Eintrag auf einen längst entfernten Bereich bleibt", () => {
    const a = { einheiten: [{ id: "e1", bereiche: [] }], bereichsPlan: { [`a1|${T}`]: "bAlt" } };
    expect(bereichsplanZusammen({ ...a, bereichsPlan: { ...a.bereichsPlan, [`a2|${T}`]: "bAlt" } }, a).grund).toMatch(/gibt es im Betrieb nicht/);
    expect(bereichsplanZusammen({ ...a }, a)).toEqual({});
    expect(bereichsplanZusammen({ einheiten: a.einheiten, bereichsPlan: {} }, a)).toEqual({});
  });
  it("neue Bereiche und Zuordnung im selben Speichern: der neue Bereich ist bekannt", () => {
    const neu = { einheiten: einheiten(), bereichsPlan: { [`a1|${T}`]: "b2" } };
    expect(bereichsplanZusammen(neu, { einheiten: [{ id: "e1" }], bereichsPlan: {} })).toEqual({});
  });
  it("auf dem Ausnahmeweg Art. 16/17 prüft das Wertschema der Berichtigung, nicht der bekannte Bereich", () => {
    const a = { ...alt, bereichsPlan: { [`a1|${T}`]: "b1" } };
    const neu = { ...a, bereichsPlan: { [`a1|${T}`]: "GARBAGE" } };
    expect(bereichsplanZusammen(neu, a).grund).toMatch(/gibt es im Betrieb nicht/);
    expect(bereichsplanZusammen(neu, a, { bekannt: false })).toEqual({});
  });
  it("ein Bereich, der entfällt, darf keine Zuordnung zurücklassen", () => {
    const a = { einheiten: einheiten(), bereichsPlan: { [`a1|${T}`]: "b2" } };
    const ohneB2 = [{ id: "e1", versatzTage: 0, bereiche: [E1[0]] }, a.einheiten[1]];
    expect(bereichsplanZusammen({ einheiten: ohneB2, bereichsPlan: a.bereichsPlan }, a).grund).toMatch(/entfernter Bereich/);
    expect(bereichsplanZusammen({ einheiten: ohneB2, bereichsPlan: {} }, a)).toEqual({});
  });
  it("B-2: eine Kennung, die es vorher nicht gab, darf nicht auf eine unveränderte Altzuordnung zeigen; neue Zuordnung im selben Schreiben bleibt erlaubt", () => {
    const alt = { einheiten: [einheiten()[0]], bereichsPlan: { [`a1|${T}`]: "b3" } };
    const neuB3 = [{ ...alt.einheiten[0], bereiche: [...alt.einheiten[0].bereiche, { id: "b3", name: "Neu", soll: {} }] }];
    expect(bereichsplanZusammen({ einheiten: neuB3, bereichsPlan: alt.bereichsPlan }, alt).grund).toMatch(/gelöschten Bereichs/);
    /* dieselbe Einheit mit demselben Bereich neu angelegt: kein stilles Wiederaufleben */
    expect(bereichsplanZusammen({ einheiten: [...alt.einheiten, einheiten()[1]], bereichsPlan: alt.bereichsPlan }, alt).grund).toMatch(/gelöschten Bereichs/);
    /* Zuordnung vorher lösen oder neu setzen ist erlaubt */
    expect(bereichsplanZusammen({ einheiten: neuB3, bereichsPlan: {} }, alt)).toEqual({});
    expect(bereichsplanZusammen({ einheiten: neuB3, bereichsPlan: { [`a1|${T}`]: "b3", [`a2|${T}`]: "b3" } }, { ...alt, bereichsPlan: {} })).toEqual({});
    /* die Freigabe aus B-1 bleibt: Einheit mit Altzuordnung löschen */
    const mit = { einheiten: einheiten(), bereichsPlan: { [`a1|${T}`]: "b3" } };
    expect(bereichsplanZusammen({ einheiten: [mit.einheiten[0]], bereichsPlan: mit.bereichsPlan }, mit)).toEqual({});
  });
  it("B-2a: Löschen der Einheit und dieselbe Kennung im selben Schreiben neu vergeben, oder verschieben, wird abgewiesen; legitime Wege bleiben frei", () => {
    const alt = { einheiten: einheiten(), bereichsPlan: { [`a1|${T}`]: "b3" } };
    const plan = alt.bereichsPlan;
    const e1 = alt.einheiten[0];
    /* P1: e2 löschen, b3 in e1 neu anlegen */
    const p1 = [{ ...e1, bereiche: [...e1.bereiche, { id: "b3", name: "Neu", soll: { F: 1 } }] }];
    expect(bereichsplanZusammen({ einheiten: p1, bereichsPlan: plan }, alt).grund).toMatch(/wechselt die Einheit oder wird neu vergeben/);
    /* P2: e2 löschen, neue Einheit e3 mit b3 und anderem Namen */
    const p2 = [e1, { id: "e3", versatzTage: 0, bereiche: [{ id: "b3", name: "Anders", soll: { F: 2 } }] }];
    expect(bereichsplanZusammen({ einheiten: p2, bereichsPlan: plan }, alt).grund).toMatch(/wechselt die Einheit oder wird neu vergeben/);
    /* P3: b3 mit gleicher Kennung von e2 nach e1 verschieben, e2 leer */
    const p3 = [{ ...e1, bereiche: [...e1.bereiche, alt.einheiten[1].bereiche[0]] }, { ...alt.einheiten[1], bereiche: [] }];
    expect(bereichsplanZusammen({ einheiten: p3, bereichsPlan: plan }, alt).grund).toMatch(/wechselt die Einheit oder wird neu vergeben/);
    /* frei: Verschieben ohne Altzuordnung, neue Zuordnung im selben Schreiben, Umbenennen in bleibender Einheit, neuer Bereich ohne Altlast */
    expect(bereichsplanZusammen({ einheiten: p3, bereichsPlan: {} }, alt)).toEqual({});
    expect(bereichsplanZusammen({ einheiten: p1, bereichsPlan: {} }, alt)).toEqual({});
    expect(bereichsplanZusammen({ einheiten: p1, bereichsPlan: { [`a2|${T}`]: "b3" } }, { ...alt, bereichsPlan: {} })).toEqual({});
    const umbenannt = [{ ...e1, bereiche: [{ ...e1.bereiche[0], name: "Anders" }, e1.bereiche[1]] }, alt.einheiten[1]];
    expect(bereichsplanZusammen({ einheiten: umbenannt, bereichsPlan: { [`a1|${T}`]: "b1" } }, { ...alt, bereichsPlan: { [`a1|${T}`]: "b1" } })).toEqual({});
    expect(bereichsplanZusammen({ einheiten: [e1], bereichsPlan: plan }, alt)).toEqual({});
  });
  it("B-1: eine ganze Einheit zu löschen bleibt erlaubt, auch mit Altzuordnung auf ihre Bereiche; ein Bereich einer bleibenden Einheit nicht", () => {
    const a = { einheiten: einheiten(), bereichsPlan: { [`a1|${T}`]: "b3" } };
    const ohneE2 = [a.einheiten[0]];
    expect(bereichsplanZusammen({ einheiten: ohneE2, bereichsPlan: a.bereichsPlan }, a)).toEqual({});
    expect(bereichsplanZusammen({ einheiten: ohneE2, bereichsPlan: { ...a.bereichsPlan, [`a2|${T}`]: "b3" } }, a).grund).toMatch(/gibt es im Betrieb nicht/);
    const b = { einheiten: einheiten(), bereichsPlan: { [`a1|${T}`]: "b3" } };
    const ohneB3 = [b.einheiten[0], { ...b.einheiten[1], bereiche: [] }];
    expect(bereichsplanZusammen({ einheiten: ohneB3, bereichsPlan: b.bereichsPlan }, b).grund).toMatch(/entfernter Bereich/);
  });
});

describe("Reine Pflegefunktionen", () => {
  it("B-2: eine neue Bereichskennung meidet Kennungen, auf die der Bereichsplan noch zeigt (Bereiche gelöschter Einheiten)", () => {
    const nurE1 = [einheiten()[0]];
    const ohnePlan = bereichHinzufuegen(nurE1, "e1", "Neu");
    expect(ohnePlan[0].bereiche.at(-1).id).toBe("b3");
    const mitPlan = bereichHinzufuegen(nurE1, "e1", "Neu", { [`a1|${T}`]: "b3" });
    expect(mitPlan[0].bereiche.at(-1).id).not.toBe("b3");
    expect(pruefeBereiche(mitPlan)).toBeNull();
  });
  it("Bereich anlegen: eindeutige Kennung über alle Einheiten, Standardname, nichts wird verändert; Grenzen", () => {
    const e = einheiten();
    const kopie = JSON.stringify(e);
    const n = bereichHinzufuegen(e, "e1", "");
    expect(JSON.stringify(e)).toBe(kopie);
    const neu = n[0].bereiche[n[0].bereiche.length - 1];
    expect(neu).toEqual({ id: expect.any(String), name: "Neuer Bereich", soll: {} });
    expect(["b1", "b2", "b3"]).not.toContain(neu.id);
    expect(pruefeBereiche(n)).toBeNull();
    const zwei = bereichHinzufuegen(n, "e2", "Wache  ");
    const ids = zwei.flatMap((x) => x.bereiche.map((b) => b.id));
    expect(new Set(ids).size).toBe(ids.length);
    expect(zwei[1].bereiche.at(-1).name).toBe("Wache");
    expect(bereichHinzufuegen(e, "unbekannt", "X")).toBe(e);
    const voll = [{ id: "e1", bereiche: Array.from({ length: BEREICH_GRENZEN.bereicheJeEinheit }, (_, i) => ({ id: `v${i}`, name: "V" })) }];
    expect(bereichHinzufuegen(voll, "e1", "X")).toBe(voll);
  });
  it("Bereich ändern: nur Name und Soll, die Kennung nie; Soll je Dienstart setzen und entfernen", () => {
    const e = einheiten();
    const n = bereichAendern(e, "e1", "b1", { name: "Nord 2", id: "böse", soll: bereichSollSetzen(E1[0].soll, "S", 3), fremd: 1 });
    expect(n[0].bereiche[0]).toEqual({ id: "b1", name: "Nord 2", soll: { F: 2, S: 3 } });
    expect(n[0].bereiche[1]).toEqual(E1[1]);
    expect(n[1]).toEqual(e[1]);
    expect(bereichSollSetzen({ F: 2 }, "F", undefined)).toEqual({});
    expect(bereichSollSetzen({ F: 2 }, "F", Number.NaN)).toEqual({});
    expect(bereichSollSetzen(undefined, "F", 1)).toEqual({ F: 1 });
    expect(pruefeBereiche(bereichAendern(e, "e1", "b1", { soll: { F: -1 } }))).toMatch(/Sollbesetzung/);
  });
  it("Entfernen ist nur ohne Zuordnung im Bereichsplan möglich (sonst bleibt der Plan ohne Bereich)", () => {
    const m = { einheiten: einheiten(), bereichsPlan: { [`a1|${T}`]: "b1", [`a2|${T}`]: "b1" } };
    expect(bereichEntfernen(m, "b1")).toEqual({ grund: expect.stringMatching(/noch 2 Zuordnungen/) });
    expect(bereichEntfernen({ ...m, bereichsPlan: { [`a1|${T}`]: "b1" } }, "b1")).toEqual({ grund: expect.stringMatching(/noch 1 Zuordnung im/) });
    expect(bereichEntfernen(m, "b9")).toEqual({ grund: "Bereich unbekannt." });
    const frei = bereichEntfernen(m, "b2");
    expect(frei.einheiten[0].bereiche.map((b) => b.id)).toEqual(["b1"]);
    expect(frei.einheiten[1].bereiche.map((b) => b.id)).toEqual(["b3"]);
    expect(m.einheiten[0].bereiche).toHaveLength(2);
  });
  it("Zuordnung setzen und lösen: neuer Plan, Prüfung von Person, Tag, Bereich und Einheit, Eingabe bleibt unverändert", () => {
    const m = { einheiten: einheiten(), bereichsPlan: { [`a1|${T}`]: "b1" } };
    expect(zuordnungSetzen(m, "a2", T, "b2", "e1")).toEqual({ plan: { [`a1|${T}`]: "b1", [`a2|${T}`]: "b2" } });
    expect(zuordnungSetzen(m, "a1", T, "", "e1")).toEqual({ plan: {} });
    expect(zuordnungSetzen(m, "a1", T, null)).toEqual({ plan: {} });
    expect(m.bereichsPlan).toEqual({ [`a1|${T}`]: "b1" });
    expect(zuordnungSetzen(m, "a2", T, "b9", "e1")).toEqual({ grund: "Bereich unbekannt." });
    expect(zuordnungSetzen(m, "a2", T, "b3", "e1")).toEqual({ grund: "Der Bereich gehört nicht zu dieser Einheit." });
    expect(zuordnungSetzen(m, "a2", T, "b3")).toEqual({ plan: expect.any(Object) });
    expect(zuordnungSetzen(m, "a|2", T, "b1")).toEqual({ grund: "Person ungültig." });
    expect(zuordnungSetzen(m, "", T, "b1")).toEqual({ grund: "Person ungültig." });
    expect(zuordnungSetzen(m, "a2", "2026-13-40", "b1")).toEqual({ grund: expect.stringMatching(/Tag ungültig/) });
    expect(zuordnungSetzen(m, "a2", "2031-01-01", "b1")).toEqual({ grund: expect.stringMatching(/zwei Jahre/) });
  });
});

describe("Oberfläche", () => {
  const m = { einheiten: einheiten(), bereichsPlan: { [`a1|${T}`]: "b1" }, dienstarten: [{ id: "F", name: "Früh" }] };
  const personen = [pers("a1"), pers("a2")];
  const markup = (el) => renderToStaticMarkup(el);
  it("ohne Schreibweg keine Zuordnungsfelder; mit Schreibweg je Person ein beschriftetes Auswahlfeld nur mit den Bereichen der Einheit", () => {
    const lesen = markup(h(BereichsZuordnung, { m, einheitId: "e1", datum: T, personenImDienst: personen, schreibe: null }));
    expect(lesen).not.toMatch(/<select/);
    const html = markup(h(BereichsZuordnung, { m, einheitId: "e1", datum: T, personenImDienst: personen, schreibe: () => {} }));
    expect(html.match(/<select/g)).toHaveLength(2);
    expect(html).toMatch(/aria-label="Bereich für Vera Musteraa?1/);
    expect(html).toMatch(/<option value="b1" selected/);
    expect(html).toMatch(/Wohnbereich Süd/);
    expect(html).not.toMatch(/Station 3/);
    expect(markup(h(BereichsZuordnung, { m, einheitId: "e9", datum: T, personenImDienst: personen, schreibe: () => {} }))).toBe("");
  });
  it("Pflege ohne Schreibweg: nur der Hinweis, keine Eingabefelder", () => {
    const html = markup(h(BereichsPflegeOhne()));
    expect(html).toMatch(/Leitung oder die Planung/);
    expect(html).not.toMatch(/<input|<button|<select|<textarea/);
  });
  it("Pflege mit Schreibweg: Bereiche der Einheit bearbeitbar, Soll je Dienstart; fremde Einheit nicht", () => {
    const html = markup(h(BereichsPflege, { m, einheitId: "e1", schreibe: () => {} }));
    expect(html).toMatch(/Wohnbereich Nord/);
    expect(html).toMatch(/Soll im Dienst Früh/);
    expect(html).toMatch(/Bereich hinzufügen/);
    expect(html).toMatch(/Änderungen übernehmen/);
    expect(html).not.toMatch(/Station 3/);
    expect(html).not.toMatch(/width:\s*\d{3,}px/);
    expect(html).not.toMatch(/#[0-9a-f]{3,6}\b|rgb\(/i);
  });
  it("Schreibweg aus dem Kontext: nur mit Recht der Rolle und Aktion; einheiten nur mit vollem Recht", () => {
    const gesetzt = [];
    const akt = { setzeFeld: (feld, wert) => gesetzt.push([feld, wert]) };
    expect(bereichsSchreibeVon({ bereichSchreiben: null, akt })).toBeNull();
    expect(bereichsSchreibeVon({ bereichSchreiben: "voll" })).toBeNull();
    expect(bereichsSchreibeVon({ bereichSchreiben: "voll", akt: {} })).toBeNull();
    expect(bereichsSchreibeVon({ bereichSchreiben: "alle", akt })).toBeNull();
    expect(bereichsSchreibeVon(null)).toBeNull();
    const voll = bereichsSchreibeVon({ bereichSchreiben: "voll", akt });
    voll("name", "x"); voll("objekte", []); voll("einheiten", [1]); voll("bereichsPlan", {});
    expect(gesetzt).toEqual([["einheiten", [1]], ["bereichsPlan", {}]]);
    gesetzt.length = 0;
    const sv = bereichsSchreibeVon({ bereichSchreiben: "einheit", akt });
    sv("einheiten", [1]); sv("bereichsPlan", { a: 1 });
    expect(gesetzt).toEqual([["bereichsPlan", { a: 1 }]]);
  });
  it("Schichtverantwortung ordnet nur in der eigenen Einheit zu; Leitung und Planung überall; sonst nie", () => {
    expect(darfZuordnen({ bereichSchreiben: "voll" }, "e2")).toBe(true);
    expect(darfZuordnen({ bereichSchreiben: "einheit", eigeneEinheit: "e1" }, "e1")).toBe(true);
    expect(darfZuordnen({ bereichSchreiben: "einheit", eigeneEinheit: "e1" }, "e2")).toBe(false);
    expect(darfZuordnen({ bereichSchreiben: "einheit", eigeneEinheit: null }, "e1")).toBe(false);
    expect(darfZuordnen({ bereichSchreiben: "einheit", eigeneEinheit: "" }, "")).toBe(false);
    expect(darfZuordnen({ bereichSchreiben: null, eigeneEinheit: "e1" }, "e1")).toBe(false);
    expect(darfZuordnen(null, "e1")).toBe(false);
  });
  it("Einhängepunkt: genau eine Oberfläche (Tag) mit Übersicht, Zuordnung und Pflege; Rollen sehen nur, was sie dürfen", () => {
    expect(pruefeOberflaechen()).toEqual([]);
    const e = MODUL_OBERFLAECHEN.filter((x) => x.modul === "bereichsplan");
    expect(e.map((x) => x.ort)).toEqual(["tag"]);
    const k = { m, einheitId: "e1", datum: T, dienstId: "F", personenImDienst: personen, akt: { setzeFeld: () => {} } };
    const lt = markup(e[0].ansicht({ ...k, bereichSchreiben: "voll" }));
    expect(lt).toMatch(/Zuordnung am/);
    expect(lt).toMatch(/Bereich hinzufügen/);
    const sv = markup(e[0].ansicht({ ...k, bereichSchreiben: "einheit", eigeneEinheit: "e1" }));
    expect(sv).toMatch(/Zuordnung am/);
    expect(sv).not.toMatch(/Bereich hinzufügen|Änderungen übernehmen/);
    const svFremd = markup(e[0].ansicht({ ...k, bereichSchreiben: "einheit", eigeneEinheit: "e2" }));
    expect(svFremd).not.toMatch(/<select|<input|<button/);
    const ohne = markup(e[0].ansicht({ ...k, bereichSchreiben: null }));
    expect(ohne).not.toMatch(/<select|<input|<button/);
    expect(ohne).toMatch(/Wohnbereich Nord/);
  });
});
function BereichsPflegeOhne() { return () => h(BereichsPflege, { m: { einheiten: einheiten() }, einheitId: "e1", schreibe: null }); }

describe("Rollen (Schreibweg der Oberfläche und Server)", () => {
  it("Leitung und Planung voll, Schichtverantwortung nur Einheit; Beschäftigte, Betriebsrat, Altrollen und Unbekanntes nichts", () => {
    expect(bereichSchreibenFuer("leitung")).toBe("voll");
    expect(bereichSchreibenFuer("planer")).toBe("voll");
    expect(bereichSchreibenFuer("subplaner")).toBe("einheit");
    for (const r of ["mitarbeiter", "betriebsrat", "kunde", "betreiber", "", null, undefined, "LT", "SV"]) expect(bereichSchreibenFuer(r), String(r)).toBeNull();
    expect(modulKontext({ sitz: { rolle: "planer", person: { id: "p1" }, mandant: {} } }).bereichSchreiben).toBe("voll");
    expect(modulKontext({ sitz: { rolle: "subplaner", person: { id: "s1", bereich: "e1" }, mandant: {} } })).toMatchObject({ bereichSchreiben: "einheit", eigeneEinheit: "e1" });
    expect(modulKontext({ sitz: { rolle: "mitarbeiter", person: { id: "a1" }, mandant: {} } }).bereichSchreiben).toBeNull();
    expect(modulKontext({}).bereichSchreiben).toBeNull();
  });
  it("Server: Planung speichert Bereiche und Zuordnung; Beschäftigte und Betriebsrat nicht", () => {
    const g = gesamt();
    const pl = schreibeAls(g, "PL", (m) => {
      m.einheiten[0].bereiche = [...m.einheiten[0].bereiche, { id: "b7", name: "Neu", soll: { F: 1 } }];
      m.bereichsPlan = { [`a1|${T}`]: "b7" };
    });
    expect(pl.verweigert).toBeUndefined();
    expect(pl.mandanten[0].bereichsPlan).toEqual({ [`a1|${T}`]: "b7" });
    expect(pl.mandanten[0].einheiten[0].bereiche.map((b) => b.id)).toContain("b7");
    for (const r of ["MA", "BR"]) {
      const v = schreibeAls(g, r, (m) => { m.bereichsPlan = { [`a1|${T}`]: "b1" }; });
      expect(v === null || !!v.verweigert || Object.keys(v.mandanten[0].bereichsPlan || {}).length === 0, r).toBe(true);
    }
  });
  it("Server: Planung kann keine Zuordnung auf einen unbekannten Bereich speichern und keinen zugeordneten Bereich entfernen", () => {
    const g = gesamt();
    expect(schreibeAls(g, "PL", (m) => { m.bereichsPlan = { [`a1|${T}`]: "b9" }; }).verweigert).toMatch(/gibt es im Betrieb nicht/);
    const mit = schreibeAls(g, "LT", (m) => { m.bereichsPlan = { [`a1|${T}`]: "b2" }; });
    expect(mit.verweigert).toBeUndefined();
    expect(schreibeAls(mit, "LT", (m) => { m.einheiten[0].bereiche = [m.einheiten[0].bereiche[0]]; }).verweigert).toMatch(/entfernter Bereich/);
    const frei = schreibeAls(mit, "LT", (m) => { m.einheiten[0].bereiche = [m.einheiten[0].bereiche[0]]; m.bereichsPlan = {}; });
    expect(frei.verweigert).toBeUndefined();
  });
  it("B-1 Server: Die Leitung löscht eine Einheit samt Bereichen und Altzuordnung, mit wirkendem und mit geplantem Modul", () => {
    const g = gesamt();
    g.mandanten[0].bereichsPlan = { [`a1|${T}`]: "b3" };
    const weg = (m) => { m.einheiten = m.einheiten.filter((e) => e.id !== "e2"); };
    const an = schreibeAls(g, "LT", weg);
    expect(an && an.verweigert, an && an.verweigert).toBeFalsy();
    expect(an.mandanten[0].einheiten.map((e) => e.id)).toEqual(["e1"]);
    const geplant = schreibeAlsEcht(g, "LT", weg, { liste: GEPLANT });
    expect(geplant && geplant.verweigert, geplant && geplant.verweigert).toBeFalsy();
    expect(geplant.mandanten[0].einheiten.map((e) => e.id)).toEqual(["e1"]);
    const bleibt = schreibeAls(g, "LT", (m) => { m.einheiten[1].bereiche = []; });
    expect(bleibt.verweigert).toMatch(/entfernter Bereich/);
  });
  it("B-2 Server: Nach dem Löschen der Einheit lebt die Altzuordnung in einem neuen Bereich mit gleicher Kennung nicht wieder auf", () => {
    const g = gesamt();
    g.mandanten[0].bereichsPlan = { [`a1|${T}`]: "b3" };
    const ohneE2 = schreibeAls(g, "LT", (m) => { m.einheiten = m.einheiten.filter((e) => e.id !== "e2"); });
    expect(ohneE2.verweigert).toBeUndefined();
    expect(ohneE2.mandanten[0].bereichsPlan).toEqual({ [`a1|${T}`]: "b3" });
    const neu = schreibeAls(ohneE2, "LT", (m) => { m.einheiten[0].bereiche = [...m.einheiten[0].bereiche, { id: "b3", name: "Neu", soll: { F: 1 } }]; });
    expect(neu.verweigert).toMatch(/gelöschten Bereichs/);
    const e2neu = schreibeAls(ohneE2, "LT", (m) => { m.einheiten = [...m.einheiten, { id: "e2", versatzTage: 0, bereiche: JSON.parse(JSON.stringify(E2)) }]; });
    expect(e2neu.verweigert).toMatch(/gelöschten Bereichs/);
    const ok = schreibeAls(ohneE2, "LT", (m) => { m.einheiten[0].bereiche = bereichHinzufuegen(m.einheiten, "e1", "Neu", m.bereichsPlan)[0].bereiche; });
    expect(ok.verweigert).toBeUndefined();
    expect(ok.mandanten[0].einheiten[0].bereiche.map((b) => b.id)).not.toContain("b3"); // kollision-ok: feste Kennung b3 des gelöschten Bereichs, kein Zufallswert
  });
  it("B-2b: Nur die Ausnahmeangabe des eigenen Moduls nimmt die Bekannt-Prüfung zurück (P6 Posten-Ausnahme, Bereichsplan-Ausnahme)", () => {
    const g = branchenbestand({ pakete: ["sicherheit", "pflege"], branchenmodule: { posten: { an: false, eingeschaltetAm: "2026-10-01T08:00:00.000Z", geaendertAm: "2026-10-01T08:00:00.000Z", geaendertVon: "l1" }, bereichsplan: { an: true } } });
    const m = g.mandanten[0];
    m.einheiten = einheiten();
    m.bereichsPlan = { [`a1|${T}`]: "b3" };
    m.objekte = [{ id: "ob1", name: "Werk", posten: [{ id: "po1", name: "Tor", soll: { F: 1 } }] }];
    m.postenPlan = { "a1|2026-11-02": "po1", "a1|2026-11-03": "po1" };
    const loesch = { modul: "posten", art: "loeschung", grund: "art17", eintraege: { postenPlan: ["a1|2026-11-02"] } };
    /* P6: Posten-Ausnahme, im selben Schreiben wird b3 in e1 angelegt und e2 gelöscht */
    const p6 = (ausnahme) => schreibeAls(g, "LT", (x) => {
      delete x.postenPlan["a1|2026-11-02"];
      x.einheiten = [{ ...x.einheiten[0], bereiche: [...x.einheiten[0].bereiche, { id: "b3", name: "Neu", soll: { F: 1 } }] }];
      if (ausnahme) x.moduldatenAusnahme = ausnahme;
    });
    expect(p6(null).verweigert).toMatch(/wechselt die Einheit oder wird neu vergeben/);
    expect(p6(loesch).verweigert).toMatch(/wechselt die Einheit oder wird neu vergeben/);
    /* der Ausnahmeweg des eigenen Moduls (Posten) bleibt unberührt */
    const eigen = schreibeAls(g, "LT", (x) => { delete x.postenPlan["a1|2026-11-02"]; x.moduldatenAusnahme = loesch; });
    expect(eigen.verweigert).toBeUndefined();
    expect(eigen.mandanten[0].postenPlan).toEqual({ "a1|2026-11-03": "po1" });
    /* Bekannt-Prüfung des Bereichsplans greift auch bei Posten-Ausnahme (unbekannter Bereich) */
    const unbekannt = schreibeAls(g, "LT", (x) => { delete x.postenPlan["a1|2026-11-02"]; x.moduldatenAusnahme = loesch; x.bereichsPlan = { ...x.bereichsPlan, [`a2|${T}`]: "b9" }; });
    expect(unbekannt.verweigert).toMatch(/gibt es im Betrieb nicht/);
  });
  it("B-2b: Die Ausnahmeangabe des Bereichsplans nimmt die Bekannt-Prüfung des Postenplans nicht zurück", () => {
    const liste = BRANCHENMODULE.map((x) => (x.id === "bereichsplan" || x.id === "posten" ? { ...x, status: "vorlaeufig" } : x));
    const EIN = "2026-10-01T08:00:00.000Z";
    const g = branchenbestand({ pakete: ["sicherheit", "pflege"], branchenmodule: { posten: { an: true }, bereichsplan: { an: false, eingeschaltetAm: EIN, geaendertAm: EIN, geaendertVon: "l1" } } });
    const m = g.mandanten[0];
    m.einheiten = einheiten();
    m.bereichsPlan = { [`a1|${T}`]: "b3", [`a2|${T}`]: "b1" };
    m.objekte = [{ id: "ob1", name: "Werk", posten: [{ id: "po1", name: "Tor", soll: { F: 1 } }] }];
    m.postenPlan = {};
    const loesch = { modul: "bereichsplan", art: "loeschung", grund: "art17", eintraege: { bereichsPlan: [`a1|${T}`] } };
    const v = schreibeAlsEcht(g, "LT", (x) => { delete x.bereichsPlan[`a1|${T}`]; x.moduldatenAusnahme = loesch; x.postenPlan = { [`a1|${T}`]: "po9" }; }, { liste });
    expect(v.verweigert).toMatch(/Posten/);
    const eigen = schreibeAlsEcht(g, "LT", (x) => { delete x.bereichsPlan[`a1|${T}`]; x.moduldatenAusnahme = loesch; }, { liste });
    expect(eigen.verweigert, eigen.verweigert).toBeUndefined();
    expect(eigen.mandanten[0].bereichsPlan).toEqual({ [`a2|${T}`]: "b1" });
  });
  it("Server: Bei Status geplant (Fixture-Liste) bleibt der Schreibweg geschlossen (Platte unverändert)", () => {
    const g = gesamt();
    const vorher = JSON.stringify(g);
    for (const r of ["PL", "LT"]) {
      const v = schreibeAlsEcht(g, r, (m) => { m.bereichsPlan = { [`a1|${T}`]: "b1" }; }, { liste: GEPLANT });
      expect(v.verweigert, r).toMatch(/wirkt in diesem Betrieb nicht/);
    }
    expect(JSON.stringify(g)).toBe(vorher);
  });
  it("Server: echte Registry (vorlaeufig) — Modul an: Schreibweg offen; Schalter aus: geschlossen", () => {
    expect(modulVon("bereichsplan").status).toBe("vorlaeufig");
    const g = gesamt();
    for (const r of ["PL", "LT"]) {
      const v = schreibeAlsEcht(g, r, (m) => { m.bereichsPlan = { [`a1|${T}`]: "b1" }; });
      expect(v.verweigert, r).toBeFalsy();
    }
    const aus = gesamt();
    aus.mandanten[0].einstellungen.branchenmodule = {};
    const v = schreibeAlsEcht(aus, "PL", (m) => { m.bereichsPlan = { [`a1|${T}`]: "b1" }; });
    expect(v.verweigert).toMatch(/wirkt in diesem Betrieb nicht/);
  });
  it("Server: Die Sicht der Beschäftigten bleibt unverändert (kein fremder Bereichsplan)", () => {
    const g = gesamt();
    g.mandanten[0].bereichsPlan = { [`a1|${T}`]: "b1", [`a2|${T}`]: "b2" };
    const a1 = bestandFuerRolle(g, SITZUNGEN.MA).mandanten[0].bereichsPlan || {};
    expect(Object.keys(a1).filter((k) => !k.startsWith("a1|"))).toEqual([]);
  });
});
