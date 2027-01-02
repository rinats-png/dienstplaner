/* W70-Auftrag d: Regressionstests für Anmeldung & Onboarding (src/ansichten/*):
   A11y-Label in anmeldung.jsx, Doppel-Submit-Sperren (useRef), try/catch/finally & role=alert in mailbestaetigung.jsx,
   und try/finally in VertretungBenennungen (zugangsuebergang.jsx). Ohne Browser, ohne Netz. */
import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { Anmeldung } from "../src/ansichten/anmeldung.jsx";

const lies = (p) => readFileSync(new URL(`../${p}`, import.meta.url), "utf8");

describe("W70 Anmeldung & Onboarding Audit", () => {
  it("anmeldung.jsx: Betriebsauswahl trägt aria-label", () => {
    const db = {
      mandanten: [{
        id: "m1",
        name: "Testbetrieb",
        personen: [{ id: "p1", vorname: "Anna", nachname: "Test", rolle: "leitung", status: "aktiv" }],
      }],
    };
    const html = renderToStaticMarkup(h(Anmeldung, { db, onLogin: () => {} }));
    expect(html).toContain('aria-label="Betrieb auswählen"');
  });

  it("mailbestaetigung.jsx: useRef-Sperre, try/catch/finally und role=alert bei Fehlern", () => {
    const src = lies("src/ansichten/mailbestaetigung.jsx");
    expect(src).toContain("laeuftRef = useRef(false)");
    expect(src.match(/if \(laeuftRef\.current/g)?.length).toBe(2);
    expect(src.match(/try \{/g)?.length).toBe(2);
    expect(src.match(/catch \{/g)?.length).toBe(2);
    expect(src.match(/finally \{/g)?.length).toBe(2);
    expect(src).toContain('role={istFehler ? "alert" : "status"}');
  });

  it("einladungen-stapel.jsx & eigenzugang.jsx: synchrone useRef-Doppel-Submit-Sperre", () => {
    const stapel = lies("src/ansichten/einladungen-stapel.jsx");
    expect(stapel).toContain("laeuftRef = useRef(false)");
    expect(stapel).toContain("if (laeuftRef.current || laeuft) return;");
    expect(stapel).toContain("finally { laeuftRef.current = false;");
    expect(stapel).not.toMatch(/style=/);

    const eigen = lies("src/ansichten/eigenzugang.jsx");
    expect(eigen).toContain("laeuftRef = useRef(false)");
    expect(eigen).toContain("if (laeuftRef.current || wort.trim() !== SPERRWORT) return;");
    expect(eigen).toContain("finally { laeuftRef.current = false;");
  });

  it("einladungen.jsx: synchrone useRef-Sperren in Einladungen & EinladungAnnehmen", () => {
    const src = lies("src/ansichten/einladungen.jsx");
    expect(src.match(/laeuftRef = useRef\(false\)/g)?.length).toBe(3);
    expect(src.match(/laeuftRef\.current/g)?.length).toBeGreaterThanOrEqual(12);
  });

  it("zugangsuebergang.jsx: synchrone useRef-Sperren & finally um laden() in VertretungBenennungen", () => {
    const src = lies("src/ansichten/zugangsuebergang.jsx");
    expect(src.match(/laeuftRef = useRef\(false\)/g)?.length).toBe(4);
    expect(src).toContain("try { await laden(); } finally { laeuftRef.current = false; setLaeuft(false); }");
  });
});
