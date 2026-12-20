/* ==========================================================================
   W36-KUNDEN-UX-FIX — Fokussierte Verhaltenstests für:
   1. „Planer-Zugänge“ statt „Planer-Zugange“ in mandantanlegen & mandantenrechner
   2. handbuchDruck: vollständiges esc inkl. null/undefined, esc(fLang(heute())),
      saubere Druck-Seitenumbrüche (break-after / section + section break-before),
      Standard-Schriftgewicht 600 statt 650
   3. aushangHtml: overflow-wrap:anywhere auf td
   4. pakete.jsx: kundenverständlicher Text statt „unter Zustand 5“ sowie
      Enterprise-Inklusivpaket-Hinweis
   ========================================================================== */
import { describe, it, expect } from "vitest";
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { Mandantenrechner } from "../src/ansichten/mandantenrechner.jsx";
import { Pakete } from "../src/ansichten/pakete.jsx";
import { handbuchDruck } from "../src/lib/handbuch.js";
import { aushangHtml } from "../src/lib/aushang.js";
import { BETREIBER_LEER } from "../src/lib/fachlogik.js";
import { AKTUELLE_PREISVERSION } from "../server/lib/preise.mjs";
import { VERSION } from "../src/migration.js";

const WURZEL = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const lies = (rel) => readFileSync(path.join(WURZEL, rel), "utf8");

const mandant = (extra = {}) => ({
  id: "m1",
  name: "W36 Prüfbetrieb",
  branche: "industrie",
  status: "aktiv",
  seit: "2026-10-01",
  kontakt: "kontakt@example.invalid",
  anschrift: "Testweg 1\n00000 Prüfstadt",
  tarif: "basis",
  preisversion: AKTUELLE_PREISVERSION,
  preisversionZustimmungen: [],
  rabattGrund: 0,
  pakete: [],
  paketZustimmungen: [],
  paketGrundlage: [],
  preisgestaltung: {},
  standorte: [{ id: "s1", name: "Hauptsitz" }],
  einheiten: [{ id: "e1", name: "Bereich 1", standortId: "s1", versatzTage: 0 }],
  dienstarten: [{ id: "F", name: "Früh", start: "06:00", ende: "14:00", pause: 30, mindest: { mo_do: 0, fr: 0, sa: 0, so: 0 } }],
  qualifikationen: [],
  zyklus: { tage: ["F", "-", "-", "-", "-", "-", "-"] },
  anker: "2026-01-05",
  einstellungen: { ruhezeit: 11, maxFolge: 6 },
  personen: [],
  abweichungen: {},
  abwesenheiten: [],
  erfassung: {},
  einstempeln: {},
  anfragen: [],
  nachrichten: [],
  bestaetigungen: [],
  protokoll: [],
  ...extra,
});

const dbMit = (m) => ({
  version: VERSION,
  stand: 1,
  betreiber: { ...BETREIBER_LEER, firma: "W36 Betreiber GmbH" },
  tarife: [],
  protokoll: [],
  rechnungen: [],
  mandanten: [m],
});

describe("W36-KUNDEN-UX-FIX: Planer-Zugänge", () => {
  it("mandantenrechner rendert „Planer-Zugänge“ und niemals „Planer-Zugange“", () => {
    const html = renderToStaticMarkup(h(Mandantenrechner, { db: dbMit(mandant()), akt: {} }));
    expect(html).not.toContain("Planer-Zugange");
    expect(html).toContain("Planer-Zugänge");
  });

  it("mandantanlegen und mandantenrechner nutzen korrekte Singular/Plural-Form ohne fehlenden Umlaut", () => {
    for (const datei of ["src/ansichten/mandantanlegen.jsx", "src/ansichten/mandantenrechner.jsx"]) {
      const src = lies(datei);
      expect(src, datei).not.toContain('Planer-Zugang{');
      expect(src, datei).toContain('"Planer-Zugang" : "Planer-Zugänge"');
    }
  });
});

describe("W36-KUNDEN-UX-FIX: handbuchDruck und aushangHtml", () => {
  it("handbuchDruck maskiert alle HTML-Sonderzeichen inkl. Anführungszeichen und verträgt null/undefined", () => {
    const alle = [{
      id: "k1",
      titel: null,
      dauer: undefined,
      einleitung: `"Test" & 'Probe' <x>`,
      abschnitte: [{ titel: undefined, text: null, schritte: [null, `'a' "b"`], pruefen: null, merke: undefined }],
    }];
    const html = handbuchDruck({ name: `"A" & 'B' <C>` }, alle);
    expect(html).toContain("&quot;A&quot; &amp; &#39;B&#39; &lt;C&gt;");
    expect(html).toContain("&quot;Test&quot; &amp; &#39;Probe&#39; &lt;x&gt;");
    expect(html).not.toContain("undefined");
    expect(html).not.toContain(">null<");
  });

  it("handbuchDruck nutzt break-after/section+section break-before, esc(fLang(heute())) und font-weight:600", () => {
    const html = handbuchDruck({ name: "Test" }, []);
    expect(html).toContain(".deckel{break-after:page;padding-top:66mm}");
    expect(html).toContain(".inhalt{break-after:page}");
    expect(html).toContain("section + section{break-before:page}");
    expect(html).not.toContain("page-break-after");
    expect(html).not.toContain("page-break-before");
    expect(html).toContain("h3{font-size:12.5pt;font-weight:600;margin:0 0 6px}");
    expect(html).not.toContain("font-weight:650");
    expect(lies("src/lib/handbuch.js")).toContain("${esc(fLang(heute()))}");
  });

  it("aushangHtml setzt overflow-wrap:anywhere auf td", () => {
    const html = aushangHtml({
      m: mandant(),
      e: { id: "e1", name: "Bereich 1" },
      ym2: "2026-12",
      einheitId: "e1",
      fg: null,
    });
    expect(html).toMatch(/td\{[^}]*overflow-wrap:anywhere[^}]*\}/);
  });
});

describe("W36-KUNDEN-UX-FIX: pakete.jsx Verständlichkeit & Enterprise-Hinweis", () => {
  it("nennt nie internes „unter Zustand 5“ und zeigt den Enterprise-Hinweis nur im Tarif enterprise", () => {
    const htmlBasis = renderToStaticMarkup(h(Pakete, { db: dbMit(mandant({ tarif: "basis" })), akt: {} }));
    expect(htmlBasis).not.toContain("unter Zustand 5");
    expect(htmlBasis).not.toContain("Im Tarif Enterprise sind 2 Branchenpakete inklusive");

    const htmlEnt = renderToStaticMarkup(h(Pakete, { db: dbMit(mandant({ tarif: "enterprise" })), akt: {} }));
    expect(htmlEnt).not.toContain("unter Zustand 5");
    expect(htmlEnt).not.toContain("vor Freiplatzabzug");
    expect(htmlEnt).toContain("Im Tarif Enterprise sind 2 Branchenpakete inklusive (werden direkt abgezogen).");
  });
});
