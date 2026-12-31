/* ==========================================================================
   W32-T9 — Regressionstests für drei verifizierte W32-R6-UX-/Code-Befunde

   1. SicherungAusserHaus: „Vollausgabe herunterladen“ im Demomodus deaktiviert
      und Handler-geschützt (kein unnötiges GET /api/vollausgabe → 403), Label
      bleibt sichtbar, Nicht-Demo bleibt aktiv.
   2. BranchenregelwerkeEditor + branchenregelwerke.mjs: `versorgungsform: null`
      (z. B. `klinik`, `avr-diakonie-rahmen`) wird NICHT still als
      `vollstationaer` behandelt; expliziter Zustand „Versorgungsform offen“.
      `vorlageFuerBranchenpaket("pflege")` setzt explizit `vollstationaer`.
   3. Krankmeldung: konsistentes `schliessLabel={null}` über alle Schritte
      (kein konkurrierender „Schließen“-Kopfknopf neben „Fertig“ in Schritt 3,
      `Sheet` bleibt `role="dialog" aria-modal="true"`).
   ========================================================================== */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";

const WURZEL = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const lies = (rel) => readFileSync(path.join(WURZEL, rel), "utf8");

const spur = vi.hoisted(() => ({
  /** @type {any[]} */
  knoepfe: [],
  /** @type {Record<string, Function>} */
  sp: {},
  /** @type {any[]} */
  sheets: [],
}));

vi.mock("../src/ui/bausteine.jsx", async (importOriginal) => {
  /** @type {any} */
  const orig = await importOriginal();
  return {
    ...orig,
    Btn: (props) => {
      spur.knoepfe.push(props);
      return orig.Btn(props);
    },
  };
});

vi.mock("../src/ui/leisten.jsx", async (importOriginal) => {
  /** @type {any} */
  const orig = await importOriginal();
  return {
    ...orig,
    Sheet: (props) => {
      spur.sheets.push(props);
      return orig.Sheet(props);
    },
  };
});

vi.mock("../src/speicher.js", async (importOriginal) => {
  /** @type {any} */
  const orig = await importOriginal();
  const ersatz = { ...orig };
  for (const name of ["zugangsdaten", "schluesselUebersicht", "vollausgabe"]) {
    ersatz[name] = (...args) => (spur.sp[name] || orig[name])(...args);
  }
  return ersatz;
});

const { SicherungAusserHaus } = await import("../src/ansichten/sicherungausserhaus.jsx");
const { BranchenregelwerkeEditor } = await import("../src/ansichten/BranchenregelwerkeEditor.jsx");
const { Krankmeldung } = await import("../src/ansichten/krankmeldung.jsx");
const {
  vorlageKlonen,
  vorlageFuerBranchenpaket,
  validiereBranchenregelwerk,
  pruefePflegePersonalquoteS113c,
} = await import("../server/lib/branchenregelwerke.mjs");
const { demobestand } = await import("../src/lib/fachlogik.js");

const lindenhof = () => demobestand().mandanten.find((m) => m.id === "m-lindenhof");
const leitungSitz = (demo) => {
  const m = lindenhof();
  return {
    demo,
    rolle: "kunde",
    mandant: m,
    person: m.personen.find((p) => p.rolle === "leitung") || { ...m.personen[0], rolle: "leitung", bereich: "ALLE" },
  };
};

beforeEach(() => {
  spur.knoepfe = [];
  spur.sp = {};
  spur.sheets = [];
});

describe("W32-T9 (1): SicherungAusserHaus Demo-Guard für Vollausgabe", () => {
  it("deaktiviert 'Vollausgabe herunterladen' im Demomodus und blockt SP.vollausgabe()", async () => {
    const vollausgabeMock = vi.fn(async () => ({ centric: "vollausgabe", bestand: {} }));
    spur.sp.vollausgabe = vollausgabeMock;
    spur.sp.zugangsdaten = () => ({ demo: true, rolle: "leitung" });

    const html = renderToStaticMarkup(h(SicherungAusserHaus, {
      sitz: leitungSitz(true),
      melde: () => {},
    }));
    expect(html).toContain("Vollausgabe herunterladen");
    expect(html).toContain("data-sk-demo-hinweis=");
    expect(html).toContain("Im Vorführbetrieb nicht verfügbar.");

    const btn = spur.knoepfe.find((p) => p.children === "Vollausgabe herunterladen");
    expect(btn).toBeTruthy();
    expect(btn.disabled).toBe(true);
    await btn.onClick();
    expect(vollausgabeMock).not.toHaveBeenCalled();

    // Gegenprobe über sitz.demo allein (auch wenn zugangsdaten().demo false liefert)
    spur.knoepfe = [];
    spur.sp.zugangsdaten = () => ({ demo: false, rolle: "leitung" });
    renderToStaticMarkup(h(SicherungAusserHaus, {
      sitz: leitungSitz(true),
      melde: () => {},
    }));
    const btnSitzDemo = spur.knoepfe.find((p) => p.children === "Vollausgabe herunterladen");
    expect(btnSitzDemo.disabled).toBe(true);
    await btnSitzDemo.onClick();
    expect(vollausgabeMock).not.toHaveBeenCalled();

    // Gegenprobe Nicht-Demo: Knopf bleibt aktiv
    spur.knoepfe = [];
    spur.sp.zugangsdaten = () => ({ demo: false, rolle: "leitung" });
    const htmlLive = renderToStaticMarkup(h(SicherungAusserHaus, {
      sitz: leitungSitz(false),
      melde: () => {},
    }));
    expect(htmlLive).not.toContain("data-sk-demo-hinweis=");
    const btnLive = spur.knoepfe.find((p) => p.children === "Vollausgabe herunterladen");
    expect(btnLive.disabled).toBe(false);
  });
});

describe("W32-T9 (2): BranchenregelwerkeEditor & branchenregelwerke.mjs ohne stillen vollstationaer-Fallback", () => {
  it("hält avr-diakonie-rahmen und klinik ehrlich bei versorgungsform: null, pflege explizit vollstationaer, ambulante_pflege ambulant", () => {
    const avr = vorlageKlonen("avr-diakonie-rahmen");
    expect(avr.pflegePersonalbemessungS113c.versorgungsform).toBeNull();
    expect(avr.pflegePersonalbemessungS113c.anwendbar).toBeNull();
    expect(validiereBranchenregelwerk(avr).ok).toBe(true);

    const klinik = vorlageFuerBranchenpaket("klinik");
    expect(klinik.pflegePersonalbemessungS113c.versorgungsform).toBeNull();
    expect(klinik.pflegePersonalbemessungS113c.anwendbar).toBeNull();
    expect(validiereBranchenregelwerk(klinik).ok).toBe(true);
    expect(pruefePflegePersonalquoteS113c(klinik, { stichtag: "2026-12-31" }).zustand).toBe("nicht_anwendbar");

    const pflege = vorlageFuerBranchenpaket("pflege");
    expect(pflege.pflegePersonalbemessungS113c.versorgungsform).toBe("vollstationaer");
    expect(validiereBranchenregelwerk(pflege).ok).toBe(true);

    const amb = vorlageFuerBranchenpaket("ambulante_pflege");
    expect(amb.pflegePersonalbemessungS113c.versorgungsform).toBe("ambulant");
    expect(amb.pflegePersonalbemessungS113c.anwendbar).toBe(false);
    expect(validiereBranchenregelwerk(amb).ok).toBe(true);
  });

  it("zeigt bei klinik und avr-diakonie-rahmen 'Versorgungsform offen' statt still vollstationärer § 113c-Felder", () => {
    for (const id of ["klinik", "avr-diakonie-rahmen"]) {
      const html = renderToStaticMarkup(h(BranchenregelwerkeEditor, {
        initialVorlageId: id,
        darfSchreibenOverride: true,
        eingebettet: true,
      }));
      expect(html, id).toContain("Versorgungsform offen");
      expect(html, id).toContain("keine automatische Annahme als vollstationäre Pflege");
      expect(html, id).not.toContain("15 gesetzliche Richtwerte");
      expect(html, id).not.toContain("Betriebliche / LRV-Richtwerte (§ 113c SGB XI)");
      expect(html, id).not.toContain("Bewohner PG 1");
    }

    const pflegeHtml = renderToStaticMarkup(h(BranchenregelwerkeEditor, {
      initialVorlageId: "pflege",
      darfSchreibenOverride: true,
      eingebettet: true,
    }));
    expect(pflegeHtml).not.toContain("Versorgungsform offen");
    expect(pflegeHtml).toContain("15 gesetzliche Richtwerte");
    expect(pflegeHtml).toContain("Betriebliche / LRV-Richtwerte (§ 113c SGB XI)");
    expect(pflegeHtml).toContain("Bewohner PG 1");

    const quelle = lies("src/ansichten/BranchenregelwerkeEditor.jsx");
    expect(quelle).not.toMatch(/!pebemKonfig\.versorgungsform\s*\|\|\s*pebemKonfig\.versorgungsform\s*===\s*"vollstationaer"/);
    expect(quelle).not.toMatch(/!pebemEingabe\.versorgungsform\s*\|\|\s*pebemEingabe\.versorgungsform\s*===\s*"vollstationaer"/);
    const ohneKommentar = quelle.replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");
    expect(ohneKommentar).not.toMatch(/style\s*=\s*\{\{/);
    expect(ohneKommentar).not.toMatch(/#[0-9a-fA-F]{3,8}\b/);
    expect(ohneKommentar).not.toMatch(/[✓✕]/);
  });
});

describe("W32-T9 (3): Krankmeldung konsistentes schliessLabel={null} ohne konkurrierenden Kopfknopf", () => {
  it("übergibt Sheet schliessLabel={null} und behält dialog/aria-modal-Semantik", () => {
    const html = renderToStaticMarkup(h(Krankmeldung, {
      sitz: leitungSitz(false),
      akt: { krankmelden: async () => true },
      onClose: () => {},
    }));
    expect(spur.sheets).toHaveLength(1);
    expect(spur.sheets[0].schliessLabel).toBeNull();
    expect(html).toContain('role="dialog"');
    expect(html).toContain('aria-modal="true"');
    expect(html).not.toContain(">Schließen<");

    const quelle = lies("src/ansichten/krankmeldung.jsx");
    expect(quelle).toContain("schliessLabel={null}");
    expect(quelle).not.toContain('schliessLabel={schritt === 3 ? "Schließen" : null}');
  });
});
