/* ==========================================================================
   IDENTITÄTSKLÄRUNG — OBERFLÄCHE (Variante A, Entscheidung 12.12.2026 19:00 Nr. 6)
   Gerendert, was React ausgibt (renderToStaticMarkup): Betreiberkarte mit offenen und geklärten Leitungen, feste Auswahl
   ohne Freitextfeld für Ausweisdaten; Zugangsliste der Leitung mit Stand je Person und offenen Klärungen.
   Aufruf: npx vitest run pruefungen/identitaetsklaerung-oberflaeche.test.js
   ========================================================================== */
import { describe, it, expect, beforeAll } from "vitest";
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";

let IK, E;
beforeAll(async () => {
  IK = await import("../src/ansichten/lohnfreigabe-freigaben.jsx");
  E = await import("../src/ansichten/einladungen.jsx");
}, 60000);

const ARTEN = { "ausweis-vor-ort": "Amtlicher Ausweis persönlich vorgelegt (keine Kopie)", "persoenlich-bekannt": "Person dem Betreiber persönlich bekannt" };

describe("Betreiberkarte", () => {
  it("zeigt je Betrieb offene und geklärte Leitungen, Grund, Auswahl und Hinweis auf gleichen Namen", () => {
    const html = renderToStaticMarkup(h(IK.Identitaetsklaerung, { vorgabe: { arten: ARTEN, betriebe: [{ mandantId: "m1", betrieb: "Haus A",
      offen: 1 }], geoeffnet: { mandantId: "m1", betrieb: "Haus A", offen: 1, leitungen: [
        { person: "a", name: "Vera A", stand: "geklaert", art: "persoenlich-bekannt", am: "2026-12-12T10:00:00.000Z" },
        { person: "b", name: "Vera B", stand: "offen", grund: "Neuer Zugang seit der Bestätigung.", gleicherName: true }] } } }));
    expect(html).toContain("Identitätsklärung der Leitungen");
    expect(html).toContain("1 offen");
    expect(html).toContain("Person dem Betreiber persönlich bekannt · 2026-12-12");
    expect(html).toContain("Neuer Zugang seit der Bestätigung.");
    expect(html).toContain("gleicher Name");
    expect(html).toContain("Identität von Vera B bestätigen");
    expect(html).toContain("Bestätigung für Vera A zurücknehmen");
    /* Nur das Codefeld ist eine Texteingabe — kein Feld für Ausweisdaten. */
    expect((html.match(/<input/g) || []).length).toBe(1);
  });
  it("zeigt verknüpfte Einträge mit Stand und Trennweg (Variante A)", () => {
    const html = renderToStaticMarkup(h(IK.Identitaetsklaerung, { vorgabe: { arten: ARTEN, betriebe: [{ mandantId: "m1", betrieb: "Haus A",
      offen: 0 }], geoeffnet: { mandantId: "m1", betrieb: "Haus A", offen: 0, leitungen: [{ person: "a", name: "Vera A", stand: "geklaert", art: "ausweis-video", am: "2026-12-12T10:00:00.000Z" }],
      verknuepfungen: [{ a: "a", aName: "Vera A", b: "b", bName: "Vera B", stand: "verknuepft", grund: "x" },
        { a: "a", aName: "Vera A", b: "c", bName: "Vera C", stand: "getrennt", art: "ausweis-video", am: "2026-12-12T10:00:00.000Z" }] } } }));
    expect(html).toContain("Vera A ↔ Vera B");
    expect(html).toContain("als dieselbe Person verknüpft");
    expect(html).toContain("Vera A und Vera B als verschiedene Personen feststellen");
    expect(html).toContain("Trennung von Vera A und Vera C zurücknehmen");
  });

  it("Liste ohne Namen (wie W72): Betrieb, Zahl offener Klärungen, Öffnen; fremder Raum gekennzeichnet; nicht prüfbar", () => {
    const html = renderToStaticMarkup(h(IK.Identitaetsklaerung, { vorgabe: { arten: ARTEN, betriebe: [{ mandantId: "m1", betrieb: "Haus A",
      offen: 2 }, { raum: "t-x", fremd: true, mandantId: "m1", betrieb: "Haus B", offen: 1 }],
      nichtPruefbar: [{ raum: "t-y", betrieb: "Haus C", grund: "Nicht prüfbar: Ablage gerade nicht lesbar." }] } }));
    expect(html).toContain("Betrieb Haus A öffnen");
    expect(html).toContain("Betrieb Haus B öffnen");
    expect(html).toContain("eigener Raum des Betriebs");
    expect(html).toContain("3 offen");
    expect(html).toContain("Haus C: Nicht prüfbar");
    expect(html).not.toContain("bestätigen");
    expect((html.match(/<input/g) || []).length).toBe(1);
  });

  it("ohne Leitung mit Zugang: Leerhinweis", () => {
    const html = renderToStaticMarkup(h(IK.Identitaetsklaerung, { vorgabe: { arten: ARTEN, betriebe: [] } }));
    expect(html).toContain("Keine Leitung mit Zugang");
  });
});

describe("Zugangsliste der Leitung", () => {
  it("offene Klärungen mit Klartext und Stand je Zeile", () => {
    const html = renderToStaticMarkup(h("div", null,
      h(E.OffeneKlaerungen, { klaerungen: [{ person: { id: "b", name: "Vera B" }, stand: "offen", grund: "Noch nicht vom Betreiber bestätigt." },
        { person: { id: "a", name: "Vera A" }, stand: "geklaert" }] }),
      h(E.ZugangslisteTabelle, { zugaenge: [{ art: "code", stand: "aktiv", rolle: "leitung", person: { id: "b", name: "Vera B" },
        identitaet: { stand: "offen", grund: "Name seit der Bestätigung geändert." } }] })));
    expect(html).toContain("Offene Identitätsklärung");
    expect(html).toContain("Vera B: Noch nicht vom Betreiber bestätigt.");
    expect(html).not.toContain("Vera A:");
    expect(html).toContain("Identität offen: Name seit der Bestätigung geändert.");
  });
  it("alles geklärt: kurzer Hinweis", () => {
    const html = renderToStaticMarkup(h(E.OffeneKlaerungen, { klaerungen: [{ person: { id: "a", name: "Vera A" }, stand: "geklaert" }] }));
    expect(html).toContain("vom Betreiber bestätigt");
    expect(E.identitaetText({ stand: "geklaert", am: "2026-12-12T10:00:00.000Z" })).toContain("Identität vom Betreiber bestätigt");
  });
});
