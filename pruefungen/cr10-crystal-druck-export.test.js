/* ==========================================================================
   CR-10-FIX: Regressionstests für Crystal-1.5-Druck-, Rechnungs-, Angebots-
   und Exportvorlagen (Marke, Tokens, Geist-Stack, XSS-Filter, strikte CSP).
   ========================================================================== */
import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  CRYSTAL_DRUCK_CSP,
  CRYSTAL_DRUCK_CSP_STRENG,
  CRYSTAL_LOGO_DATA_URI,
} from "../server/lib/crystal-druckmarke.mjs";
import { handbuchDruck } from "../src/lib/handbuch.js";
import { aushangHtml, farbeSicher, DRUCK_CSP } from "../src/lib/aushang.js";
import { baueRechnung, rechnungHTML, rechnungPDF, BETREIBER_LEER } from "../src/lib/fachlogik.js";
import { testrechnungHtmlErzeugen } from "../server/lib/testrechnung-html.mjs";
import { angebotHtmlRendern } from "../server/funktionen/grosskunden.mjs";
import { DIENST_VORLAGEN_BIBLIOTHEK } from "../server/lib/engine/dienstmodell-bibliothek.mjs";
import { urlaubsfristenDruckHtml } from "../src/ansichten/urlaubsfristen.jsx";

const WURZEL = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const ALT_HEX = ["#0f766e", "#017070", "#0b7c7c", "#10222a", "#2c4e5c", "#3e6478", "#115e59", "#14b8a6", "#0a6b6b", "#133840"];
const XSS_PROBE = `<script>alert(1)</script><img src=x onerror="alert(2)">'&`;

const beispielRechnung = () => {
  const m = {
    id: "m-cr10-test",
    name: "Musterbetrieb CR10",
    branche: "pflege",
    status: "aktiv",
    seit: "2026-10-01",
    anschrift: "Musterweg 1\n12345 Musterstadt",
    tarif: "basis",
    standorte: [{ id: "st1", name: "Hauptstandort" }],
    einheiten: [{ id: "e1", name: "Bereich 1", standortId: "st1", versatzTage: 0 }],
    dienstarten: [{ id: "F", name: "Früh", kurz: "F", start: "06:00", ende: "14:00", pause: 30, farbe: "#1f4e99", mindest: { mo_do: 0, fr: 0, sa: 0, so: 0 } }],
    personen: [{ id: "p1", vorname: "Anna", nachname: "Test", rolle: "leitung", status: "aktiv", zugehoerigkeit: [{ ab: "2020-01-01", einheitId: "e1" }] }],
    pakete: [],
    paketZustimmungen: [],
    preisgestaltung: {},
  };
  return baueRechnung(
    { betreiber: { ...BETREIBER_LEER, firma: "CENTRIC GmbH", anschrift: "Straße 1\n10000 Berlin", ustId: "DE000000000", iban: "DE00000000000000000000" } },
    m,
    "2027-02",
  );
};

const beispielAngebot = () => ({
  nummer: "ANG-2027-001",
  version: 1,
  status: "entwurf",
  titel: "Großkundenpaket Test",
  mandantName: "Testklinik",
  erstelltAm: "2026-12-20T10:00:00Z",
  gueltigBis: "2027-01-31",
  konfiguration: { preisversion: "2026-12-19", zahlweise: "monat" },
  berechnung: {
    preisversion: "2026-12-19",
    standardPosten: [{ text: "Enterprise", menge: 1, betrag: 379 }],
    sonderPosten: [],
    zwischensumme: 379,
    umsatzsteuerProzent: 19,
    steuerBetrag: 72.01,
    gesamtNetto: 379,
    gesamtBrutto: 451.01,
    jahreswertNetto: 4548,
    jahreswertBrutto: 5412.12,
    quelleHinweis: "Test",
  },
});

const beispielAushang = (farbe = "#1f4e99") => aushangHtml({
  m: {
    name: "Musterbetrieb",
    einheiten: [{ id: "e1", name: "Station A" }],
    dienstarten: [{ id: "d1", kurz: "F", start: "06:00", ende: "14:00", farbe }],
    zyklus: { tage: ["d1"] },
    anker: "2026-01-01",
    bundesland: "HE",
  },
  e: { name: "Station A" },
  ym2: "2026-12",
  einheitId: "e1",
  fg: null,
});

function pruefeCspOhneAufweichung(csp) {
  expect(csp).toContain("default-src 'none'");
  expect(csp).toContain("style-src 'unsafe-inline'");
  expect(csp).toContain("img-src data:");
  expect(csp).not.toMatch(/script-src|unsafe-eval|https?:|\*/i);
}

describe("CR-10-FIX: Crystal-1.5-Branding, Geist, keine Alt-Petrol-Farben", () => {
  it("CRYSTAL_LOGO_DATA_URI ist byte-identisch zu public/marke/centric15-logo.svg", () => {
    const svg = readFileSync(path.join(WURZEL, "public/marke/centric15-logo.svg"));
    expect(CRYSTAL_LOGO_DATA_URI).toBe(`data:image/svg+xml;base64,${svg.toString("base64")}`);
  });

  it("alle Druck-/HTML-Vorlagen nutzen Crystal 1.5, Geist, Logo und strikte CSP ohne Alt-Petrol", () => {
    const dokumente = [
      ["handbuchDruck", handbuchDruck({ name: "Testbetrieb" }, []), CRYSTAL_DRUCK_CSP],
      ["aushangHtml", beispielAushang(), DRUCK_CSP],
      ["testrechnungHtml", testrechnungHtmlErzeugen({ rechnungsNummer: "TR-1", istTestrechnung: true, positionen: [{ text: "Basis", menge: "1", betragEuro: 79 }] }), CRYSTAL_DRUCK_CSP_STRENG],
      ["angebotHtmlRendern", angebotHtmlRendern(beispielAngebot()), CRYSTAL_DRUCK_CSP_STRENG],
      ["urlaubsfristenDruckHtml", urlaubsfristenDruckHtml("Resturlaub 2026: 5 Tage"), CRYSTAL_DRUCK_CSP_STRENG],
    ];

    for (const [name, html, erwartetCsp] of dokumente) {
      const low = html.toLowerCase();
      expect(html, `${name}: Logo`).toContain(CRYSTAL_LOGO_DATA_URI);
      expect(html, `${name}: Geist`).toContain("Geist");
      expect(low, `${name}: Akzent`).toContain("#8f412b");
      expect(low, `${name}: Text`).toContain("#302721");
      expect(html, `${name}: kein Instrument Sans`).not.toMatch(/instrument\s*sans/i);
      for (const hex of ALT_HEX) expect(low, `${name}: kein ${hex}`).not.toContain(hex);
      expect(html, `${name}: Meta-CSP`).toContain(`<meta http-equiv="Content-Security-Policy" content="${erwartetCsp}"`);
      pruefeCspOhneAufweichung(erwartetCsp);
    }

    const docHtml = rechnungHTML(beispielRechnung());
    expect(docHtml).toContain(CRYSTAL_LOGO_DATA_URI);
    expect(docHtml).toContain("Geist");
    expect(docHtml.toLowerCase()).toContain("#8f412b");
    expect(docHtml.toLowerCase()).toContain("#302721");
    for (const hex of ALT_HEX) expect(docHtml.toLowerCase()).not.toContain(hex);
  });

  it("rechnungPDF enthält gültige PDF-Struktur, Crystal-RGB-Marke und korrekten Gesamtbetrag", () => {
    const rg = beispielRechnung();
    const bytes = rechnungPDF(rg);
    const raw = Buffer.from(bytes).toString("latin1");
    expect(raw.startsWith("%PDF-1.4\n")).toBe(true);
    expect(raw.endsWith("%%EOF")).toBe(true);
    expect(raw).toContain("xref");
    expect(raw).toContain("0.561 0.255 0.169 rg"); // #8f412b
    expect(raw).toContain("0.561 0.255 0.169 RG"); // #8f412b
    expect(raw).toContain("1.000 0.690 0.400 rg"); // #ffb066
    expect(raw).toContain("(CENTRIC) Tj");
    expect(raw).toContain(rg.nummer);
    const m = raw.match(/startxref\n(\d+)\n%%EOF$/);
    expect(m).not.toBeNull();
    expect(raw.slice(Number(m[1]), Number(m[1]) + 4)).toBe("xref");
  });

  it("DIENST_VORLAGEN_BIBLIOTHEK.GD nutzt Crystal-Info statt Alt-Petrol #0F766E", () => {
    expect(DIENST_VORLAGEN_BIBLIOTHEK.GD.farbe.toLowerCase()).toBe("#126369");
    expect(DIENST_VORLAGEN_BIBLIOTHEK.GD.farbe.toLowerCase()).not.toBe("#0f766e");
  });

  it("API-CSP-Header (zahlungsstatus & grosskunden) erweitern nur um img-src data:", () => {
    pruefeCspOhneAufweichung(CRYSTAL_DRUCK_CSP_STRENG);
    expect(CRYSTAL_DRUCK_CSP_STRENG).toContain("base-uri 'none'");
    expect(CRYSTAL_DRUCK_CSP_STRENG).toContain("form-action 'none'");
    for (const datei of ["server/funktionen/zahlungsstatus.mjs", "server/funktionen/grosskunden.mjs"]) {
      const q = readFileSync(path.join(WURZEL, datei), "utf8");
      expect(q, datei).toContain("CRYSTAL_DRUCK_CSP_STRENG");
    }
  });
});

describe("CR-10-FIX: XSS-Schutz und Alt-Farb-Abbildung in Druckausgaben", () => {
  it("farbeSicher akzeptiert nur strenge Hexfarben und blockiert Injektionen", () => {
    expect(farbeSicher("#fff")).toBe("#fff");
    expect(farbeSicher("#1f4e99")).toBe("#1f4e99");
    expect(farbeSicher("#1f4e99cc")).toBe("#1f4e99cc");
    expect(farbeSicher(" #8f412b ")).toBe("#8f412b");
    for (const boese of ["red;background:url(x)", '#fff" onmouseover=x', "#12345", "#1234567", "javascript:alert(1)", "url(//x)"]) {
      expect(farbeSicher(boese), boese).toBe("inherit");
      const html = beispielAushang(boese);
      expect(html).toContain('style="color:inherit"');
      expect(html).not.toContain("onmouseover");
      expect(html).not.toContain("javascript:");
    }
  });

  it("aushangHtml mappt gespeicherte Alt-Petrol-Werte #017070 und #0F766E auf Crystal-Töne", () => {
    const html1 = beispielAushang("#017070");
    expect(html1).toContain('style="color:#1f4e99"');
    expect(html1.toLowerCase()).not.toContain("#017070");
    const html2 = beispielAushang("#0F766E");
    expect(html2).toContain('style="color:#126369"');
    expect(html2.toLowerCase()).not.toContain("#0f766e");
  });

  it("urlaubsfristenDruckHtml escaped HTML-Sonderzeichen vollständig", () => {
    const html = urlaubsfristenDruckHtml(XSS_PROBE);
    expect(html).not.toContain("<script>");
    expect(html).not.toContain("<img src=x");
    expect(html).toContain("&lt;script&gt;alert(1)&lt;/script&gt;");
    expect(html).toContain("&lt;img src=x onerror=&quot;alert(2)&quot;&gt;&#39;&amp;");
  });
});
