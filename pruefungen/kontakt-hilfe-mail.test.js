/* Regressionstest FC-P2-HILFEMAIL: Vorgabe in src/kontakt.js entspricht server/lib/kontakt.mjs. */
import { describe, it, expect, afterEach, vi } from "vitest";
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { HINWEIS_AUS, HINWEIS_AUSGELASTET, HINWEIS_GESPEICHERT, HINWEIS_VERSAND } from "../server/lib/kontakt.mjs";

const laden = async () => {
  vi.resetModules();
  return import("../src/kontakt.js");
};

afterEach(() => {
  vi.unstubAllEnvs();
  vi.resetModules();
});

describe("HILFE_MAIL Vorgabe und KONTAKT_UNGESETZT", () => {
  it("nutzt ohne VITE_KONTAKT_MAIL dieselbe Adresse wie server/lib/kontakt.mjs", async () => {
    vi.stubEnv("VITE_KONTAKT_MAIL", "");
    const K = await laden();
    expect(K.HILFE_MAIL).toBe("info@centric-dienstplanung.de");
    expect(K.KONTAKT_UNGESETZT).toBe(false);
    expect(K.hilfeVerweis({ betreff: "Test" })).toMatch(/^mailto:info@centric-dienstplanung\.de\?/);
    for (const hinweis of [HINWEIS_AUS, HINWEIS_AUSGELASTET, HINWEIS_GESPEICHERT, HINWEIS_VERSAND]) {
      expect(hinweis).toContain(K.HILFE_MAIL);
    }
  });

  it("übernimmt eine gesetzte VITE_KONTAKT_MAIL unverändert", async () => {
    vi.stubEnv("VITE_KONTAKT_MAIL", "support@betrieb.example");
    const K = await laden();
    expect(K.HILFE_MAIL).toBe("support@betrieb.example");
    expect(K.KONTAKT_UNGESETZT).toBe(false);
    expect(K.hilfeVerweis()).toMatch(/^mailto:support@betrieb\.example\?/);
  });

  it("meldet den früheren Platzhalter weiter als ungesetzt", async () => {
    vi.stubEnv("VITE_KONTAKT_MAIL", "kontakt@example.org");
    const K = await laden();
    expect(K.HILFE_MAIL).toBe("kontakt@example.org");
    expect(K.KONTAKT_UNGESETZT).toBe(true);
  });

  it("W9-C2e: Hilfe-Hinweis nennt bei ungesetzter Adresse keine internen Env-/Dateinamen", async () => {
    vi.stubEnv("VITE_KONTAKT_MAIL", "kontakt@example.org");
    vi.resetModules();
    const { Hilfe } = await import("../src/ansichten/hilfe.jsx");
    const html = renderToStaticMarkup(h(Hilfe, {
      sitz: { rolle: "leitung", person: { rolle: "leitung", vorname: "A", nachname: "B" }, mandant: { name: "Testbetrieb" } },
      gehZu: () => {},
    }));
    expect(html).toContain("Kontaktadresse noch nicht hinterlegt.");
    expect(html).toContain("zuständige Betreiberstelle");
    expect(html).not.toContain("VITE_KONTAKT_MAIL");
    expect(html).not.toContain("PLATZHALTER.md");
  });
});
