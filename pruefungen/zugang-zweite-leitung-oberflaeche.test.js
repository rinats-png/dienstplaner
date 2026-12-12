/* ==========================================================================
   EINLADEN MIT ZUSTIMMUNG EINER WEITEREN LEITUNG — Oberfläche
   (src/ansichten/einladungen.jsx)

   Die Felder erscheinen erst, wenn der Server sie verlangt (Vorgabe an, CENTRIC_ZUGANG_ZWEITE_LEITUNG). Ohne DOM (hilfen/mini-render):
   geprüft wird die Zustandsfolge, kein Browserlauf. Nur erfundene Daten.

   Aufruf: npx vitest run pruefungen/zugang-zweite-leitung-oberflaeche.test.js
   ========================================================================== */
import { describe, it, expect, beforeEach, vi } from "vitest";
import { createElement as h } from "react";
import { rendern, zuruecksetzen, alle, knopf, mitAttribut, text } from "./hilfen/mini-render.mjs";

vi.mock("react", async (original) => {
  const R = /** @type {any} */ (await original());
  const { haken } = await import("./hilfen/mini-render.mjs");
  return { ...R, ...haken, default: { ...(R.default || R), ...haken } };
});
vi.mock("../src/speicher.js", () => ({}));

import { Einladungen } from "../src/ansichten/einladungen.jsx";

const person = (id, rolle) => ({ id, vorname: `Test${id}`, nachname: "Person", rolle, status: "aktiv" });
const personen = [person("al", "leitung"), person("ap", "planer"), person("am", "mitarbeiter")];
const sitz = { rolle: "kunde", mandant: { id: "m-a", personen }, person: personen[0] };

const verlangt = () => Object.assign(new Error("Eine weitere Leitung muss zustimmen."),
  { status: 403, bestaetigung: null, zweiteLeitung: "erforderlich" });
const nachlauf = () => new Promise((r) => setTimeout(r, 0));

let api, baum;
const zeigen = () => { baum = rendern(h(Einladungen, { sitz, api })); return baum; };
const waehlen = (id) => { alle(baum, (n) => n.tag === "select")[0].props.onChange({ target: { value: id } }); zeigen(); };
const druecken = async () => { knopf(baum, "Einladung ausstellen").props.onClick(); await nachlauf(); zeigen(); };
const felder = () => { const f = mitAttribut(baum, "data-zweite-leitung"); return f ? alle(f, (n) => n.tag === "input") : []; };
const tippen = (i, wert) => { felder()[i].props.onChange({ target: { value: wert } }); zeigen(); };

beforeEach(() => { zuruecksetzen(); api = { einladungAusstellen: vi.fn() }; });

describe("Einladen mit Zustimmung einer weiteren Leitung", () => {
  it("ohne Anforderung des Servers gibt es die Felder nicht", async () => {
    api.einladungAusstellen.mockResolvedValue({ einladung: "x".repeat(40), bis: Date.UTC(2026, 11, 1),
      person: { name: "Testap Person" }, rolle: "planer" });
    zeigen(); waehlen("ap");
    expect(felder()).toHaveLength(0);
    await druecken();
    expect(felder()).toHaveLength(0);
    expect(api.einladungAusstellen).toHaveBeenCalledWith("ap", undefined, undefined);
  });

  it("verlangt der Server sie, erscheinen beschriftete Felder; der zweite Versuch schickt beide Angaben mit", async () => {
    api.einladungAusstellen.mockRejectedValueOnce(verlangt()).mockResolvedValueOnce({ einladung: "y".repeat(40),
      bis: Date.UTC(2026, 11, 1), person: { name: "Testap Person" }, rolle: "planer" });
    zeigen(); waehlen("ap");
    await druecken();
    expect(felder()).toHaveLength(2);
    expect(felder()[0].props.type).toBe("password");
    expect(text(mitAttribut(baum, "data-zweite-leitung"))).toContain("Zugangscode der weiteren Leitung");
    expect(knopf(baum, "Einladung ausstellen").props.disabled).toBe(true);
    tippen(0, " ZWEI-TE00-LEIT ");
    expect(knopf(baum, "Einladung ausstellen").props.disabled).toBe(true);
    tippen(1, "123456");
    expect(knopf(baum, "Einladung ausstellen").props.disabled).toBe(false);
    await druecken();
    expect(api.einladungAusstellen).toHaveBeenLastCalledWith("ap", undefined,
      { zugangscode: "ZWEI-TE00-LEIT", zweifaktor: "123456" });
    expect(felder()).toHaveLength(0);
  });

  it("nach einem abgewiesenen Versuch sind die Felder wieder leer; ein Wechsel der Person blendet sie aus", async () => {
    api.einladungAusstellen.mockRejectedValue(verlangt());
    zeigen(); waehlen("ap");
    await druecken();
    tippen(0, "ZWEI-TE00-LEIT"); tippen(1, "000000");
    await druecken();
    expect(felder().map((f) => f.props.value)).toEqual(["", ""]);
    waehlen("am");
    expect(felder()).toHaveLength(0);
  });

  it("die Felder nennen die eingeladene Person und dass die Zustimmung nur dafür gilt", async () => {
    api.einladungAusstellen.mockRejectedValue(verlangt());
    zeigen(); waehlen("ap");
    await druecken();
    const t = text(mitAttribut(baum, "data-zweite-leitung"));
    expect(t).toContain("Testap Person");
    expect(t).toContain("nur für diese eine Einladung");
  });

  it("keine Antwort beim zweiten Versuch: Meldung bleibt, Felder leer, nichts gilt als gelungen", async () => {
    api.einladungAusstellen.mockRejectedValueOnce(verlangt())
      .mockRejectedValueOnce(Object.assign(new Error("Keine Antwort vom Server."), { status: 0, offen: true }));
    zeigen(); waehlen("ap");
    await druecken();
    tippen(0, "ZWEI-TE00-LEIT"); tippen(1, "123456");
    await druecken();
    expect(felder().map((f) => f.props.value)).toEqual(["", ""]);
    expect(text(baum)).toContain("Keine Antwort vom Server.");
    expect(mitAttribut(baum, "data-ohne-zweite-leitung")).toBeFalsy();
  });

  it("ohne weitere Leitung sagt das Ergebnis, dass niemand zustimmen konnte", async () => {
    api.einladungAusstellen.mockResolvedValue({ einladung: "z".repeat(40), bis: Date.UTC(2026, 11, 1),
      person: { name: "Testap Person" }, rolle: "planer", ohneZweiteLeitung: true });
    zeigen(); waehlen("ap");
    await druecken();
    expect(text(mitAttribut(baum, "data-ohne-zweite-leitung"))).toContain("steht im Protokoll");
  });
});
