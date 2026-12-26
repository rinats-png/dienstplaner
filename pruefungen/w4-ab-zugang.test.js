/* W4 (2026-12-03): Befunde AB-2 und AB-3 aus docs/acc45/W9-AGENT-BROWSER.md und der Druckzustand aus der
   Apple-Design-Prüfung (dort Abschnitt 4).
   - AB-2: Die Telefonschale hat einen Sprunglink „Zum Inhalt springen“, der Inhalt ist sein Ziel (id m-inhalt,
     tabIndex -1), und ein Reiterwechsel setzt den Fokus an den Anfang des neuen Inhalts.
   - AB-3: Die Textknöpfe der Anmeldeseite (transparent, inline gestaltet) haben mindestens 24 px Zielhöhe (WCAG 2.5.8).
   - Druckzustand: Telefonkarten und Reiter geben bei :active nach, ohne Übergang, bei reduzierter Bewegung nur Deckkraft.
   Im Browser gemessen (lokal, 390 px): Anmeldeseite vier Textknöpfe 24 px hoch; Tab nach Reiterwechsel landet im Inhalt. */
import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { MobilSchale, M_TABS } from "../src/ansichten/mobil.jsx";
import { v4Stil } from "../src/v4/stil.js";
import { v4AppStil } from "../src/v4/app-stil.js";
import { demobestand } from "../src/lib/fachlogik.js";

/* Wie pruefungen/v4-3b-telefonschale.test.js: eine Beschäftigte aus dem Demo-Bestand (nur gelesen). */
const sitzung = () => {
  const db = demobestand();
  const m = db.mandanten[0];
  const ich = (m.personen || []).find((p) => p.rolle === "mitarbeiter") || m.personen[0];
  return { rolle: "mitarbeiter", db, mandant: m, person: ich };
};
const akt = new Proxy({}, { get: () => () => {} });
const lies = (p) => readFileSync(new URL(`../${p}`, import.meta.url), "utf8");

describe("AB-2: Sprunglink und Fokus nach dem Reiterwechsel (Telefonschale)", () => {
  it("jeder Reiter: Sprunglink vor dem Inhalt, Inhalt als Ziel mit tabIndex -1", () => {
    for (const t of M_TABS) {
      const x = renderToStaticMarkup(h(MobilSchale, { sitz: sitzung(), akt, dialoge: null, aufRechner: () => {}, startTab: t.id }));
      expect(x, t.id).toContain('<div class="m-schale"><a href="#m-inhalt" class="sprung">Zum Inhalt springen</a><main id="m-inhalt" tabindex="-1"');
    }
  });

  it("Reiterwechsel fokussiert den Inhalt (ohne zu springen)", () => {
    const q = lies("src/ansichten/mobil.jsx");
    expect(q).toContain("const wechsle = (id) => { setTab(id); if (inhalt.current) inhalt.current.focus({ preventScroll: true }); };");
    expect(q).toContain("onClick={() => wechsle(t.id)}");
    expect(q).not.toContain("onClick={() => setTab(t.id)}");
  });
});

describe("AB-3: Zielgröße der Textknöpfe auf der Anmeldeseite", () => {
  it("Einstiegsstil hebt Knöpfe ohne Klasse auf mindestens 24 px", () => {
    expect(v4Stil()).toContain('html[data-v4-aktiv] button:not([class]){min-height:24px;}');
  });

  it("die vier Textknöpfe tragen keine Klasse (sonst griffe die Regel nicht)", () => {
    expect(lies("src/konto.jsx")).toMatch(/<button type="button" style=\{\{ \.\.\.verweisStil\(F\), padding: 0 \}\} onClick=\{\(\) => setModus\("anmelden"\)\}>/);
    expect(lies("src/konto.jsx")).toMatch(/<button type="button" style=\{\{ \.\.\.verweisStil\(F\), padding: 0 \}\} onClick=\{\(\) => setModus\("registrieren"\)\}>/);
    expect(lies("src/ansichten/einladungen.jsx")).toMatch(/<button type="button" onClick=\{umschalten\} aria-expanded=\{offen\}\n\s+style=/);
    expect(lies("src/main.jsx")).toMatch(/<button type="button" onClick=\{\(e\) => \{ merkeAusloeser\(e\); setKontoZuerst\(false\); setMitCode\(true\); setBetreiber\(true\); setFehler\(null\); \}\}\n\s+style=/);
  });
});

describe("Druckzustand: Telefonkarten und Reiter", () => {
  const css = v4AppStil();
  it(":active mit transform und Deckkraft, ohne Übergang", () => {
    expect(css).toContain('html[data-v4-app] div.m-schale :is([role="button"], button.uv-k, button.th-k, button.th-tag):active,\nhtml[data-v4-app] nav.m-tabs button:active{transform:scale(.97); opacity:.85;}');
    const block = css.slice(css.indexOf("/* Druckzustand"));
    expect(block).not.toMatch(/transition/);
  });
  it("reduzierte Bewegung (System und Einstellung): kein transform", () => {
    expect(css).toMatch(/@media \(prefers-reduced-motion: reduce\)\{\n  html\[data-v4-app\] div\.m-schale [^\n]+\n  html\[data-v4-app\] nav\.m-tabs button:active\{transform:none;\}/);
    expect(css).toContain("html.weniger-bewegung[data-v4-app] nav.m-tabs button:active{transform:none;}");
  });
});
