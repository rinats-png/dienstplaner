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
    expect(text(mitAttribut(baum, "data-ohne-zweite-leitung"))).toContain("an der Einladung in der Liste und im Protokoll");
  });

  /* Betreiberentscheidung 12.12.2026 (Nachtrag): auch eine Leitung mit E-Mail-Konto stimmt zu; der Grund des
     Entfalls steht beim Auslösen und an der Einladung. */
  it("E-Mail-Konto als Anmeldeweg: Adresse, Passwort, Code aus der App — nur diese Angaben gehen mit", async () => {
    api.einladungAusstellen.mockRejectedValueOnce(verlangt()).mockResolvedValueOnce({ einladung: "k".repeat(40),
      bis: Date.UTC(2026, 11, 1), person: { name: "Testap Person" }, rolle: "planer" });
    zeigen(); waehlen("ap");
    await druecken();
    mitAttribut(baum, "data-zweite-art").props.onChange({ target: { value: "konto" } }); zeigen();
    expect(felder()).toHaveLength(3);
    expect(felder()[1].props.type).toBe("password");
    tippen(0, " leitung@example.invalid "); tippen(1, "geheim-geheim");
    expect(knopf(baum, "Einladung ausstellen").props.disabled).toBe(true);
    tippen(2, "654321");
    expect(knopf(baum, "Einladung ausstellen").props.disabled).toBe(false);
    await druecken();
    expect(api.einladungAusstellen).toHaveBeenLastCalledWith("ap", undefined,
      { email: "leitung@example.invalid", passwort: "geheim-geheim", zweifaktor: "654321" });
  });

  it("der Grund des Entfalls steht beim Auslösen", async () => {
    api.einladungAusstellen.mockResolvedValue({ einladung: "z".repeat(40), bis: Date.UTC(2026, 11, 1),
      person: { name: "Testap Person" }, rolle: "planer", ohneZweiteLeitung: true,
      ohneZweiteLeitungGrund: "Keine weitere Leitung mit zweitem Faktor (Code oder E-Mail-Konto), die zustimmen könnte." });
    zeigen(); waehlen("ap");
    await druecken();
    expect(text(mitAttribut(baum, "data-ohne-zweite-leitung"))).toContain("Code oder E-Mail-Konto");
  });
});

describe("Liste: zweite Zustimmung am Vorgang", () => {
  it("zeigt Entfall mit Grund und die erteilte Zustimmung", async () => {
    const { EinladungsListe } = await import("../src/ansichten/einladungen.jsx");
    const b = rendern(h(EinladungsListe, { laeuft: false, liste: [
      { id: "e1", person: { name: "A" }, rolle: "planer", ausgestellt: "2026-12-01T00:00:00Z", bis: 1, status: "eingeloest",
        zweiteLeitung: { stand: "entfallen", grund: "Keine weitere Leitung." } },
      { id: "e2", person: { name: "B" }, rolle: "planer", ausgestellt: "2026-12-01T00:00:00Z", bis: 1, status: "offen",
        zweiteLeitung: { stand: "bestaetigt" } }] }));
    expect(text(mitAttribut(b, "data-zweite-entfallen"))).toContain("Keine weitere Leitung.");
    expect(text(mitAttribut(b, "data-zweite-bestaetigt"))).toContain("Mit Zustimmung");
  });
});
