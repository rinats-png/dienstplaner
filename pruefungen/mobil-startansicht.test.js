/* ==========================================================================
   W3-B: person.startansicht in der Telefonschale sowie Tab-Reihenfolge und
   Kontrast (Hell/Dunkel) der Telefonschale.

   - mobilStartansichtFuer(sitz) baut auf startansichtFuer(sitz) auf: nur
     Ansichten aus NAV_KUNDE, die für die Sitzung erlaubt sind (ansichtErlaubt)
     UND in der Telefonschale als Reiter oder Eintrag unter „Mehr“ liegen.
   - Alles andere (unbekannt, gesperrt, rein am Rechner, „start“, leer,
     Prototyp-Schlüssel, Betreiber) ergibt null → Fallback „heute“.
   - MobilSchale öffnet die erlaubte Startansicht direkt beim ersten Zeichnen;
     ein gesetztes startTab (Verknüpfung /?ansicht=…) hat Vorrang.
   - Tab-Reihenfolge: kein tabIndex > 0, Sprunglink vor main#m-inhalt vor nav.m-tabs.
   - Kontrast: alle Kernpaare der Telefonschale in Hell und Dunkel >= 4,5:1
     (Fokusrahmen >= 3:1), einschließlich „Einstempeln“ allein auf --st-hero.
   ========================================================================== */
import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { mobilStartansichtFuer } from "../src/app/persoenliche-wirkung.js";
import { MobilSchale, M_TABS } from "../src/ansichten/mobil.jsx";
import { demobestand } from "../src/lib/fachlogik.js";
import { V4_FARBEN } from "../src/v4/tokens.js";
import { startStil } from "../src/app/start-stil.js";

const lies = (d) => readFileSync(new URL(`../${d}`, import.meta.url), "utf8");
const akt = new Proxy({}, { get: () => () => {} });
const tabIds = new Set(M_TABS.map((t) => t.id));

const lum = (hex) => {
  const k = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255)
    .map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
  return 0.2126 * k[0] + 0.7152 * k[1] + 0.0722 * k[2];
};
const kontrast = (a, b) => {
  const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p);
  return (x + 0.05) / (y + 0.05);
};
const misch = (grund, oben, alpha) => {
  const g = [1, 3, 5].map((i) => parseInt(grund.slice(i, i + 2), 16));
  const o = [1, 3, 5].map((i) => parseInt(oben.slice(i, i + 2), 16));
  return "#" + g.map((v, i) => Math.round(v * (1 - alpha) + o[i] * alpha).toString(16).padStart(2, "0")).join("");
};

function basisSitz(rolle = "mitarbeiter", personExtra = {}, mandantExtra = {}) {
  const db = demobestand();
  const m0 = db.mandanten[0];
  const m = { ...m0, ...mandantExtra };
  const p0 = (m0.personen || []).find((p) => p.rolle === rolle) || m0.personen[0];
  const p = { ...p0, rolle, imSchichtdienst: true, ...personExtra };
  return { rolle: "kunde", zugangRolle: rolle, db, mandant: m, person: p };
}

function mitWachbuch(sitz) {
  return {
    ...sitz,
    mandant: {
      ...sitz.mandant,
      pakete: ["sicherheit"],
      einstellungen: {
        ...(sitz.mandant.einstellungen || {}),
        branchenmodule: {
          ...((sitz.mandant.einstellungen || {}).branchenmodule || {}),
          wachbuch: { an: true, mitbestimmung: { bestaetigtAm: "2026-12-01T10:00:00Z" } },
        },
      },
    },
  };
}

function aktiverTab(html) {
  const nav = html.slice(html.indexOf('<nav class="m-tabs"'));
  const m = nav.match(/<button[^>]*aria-current="page"[^>]*>([\s\S]*?)<\/button>/);
  return m ? m[1].replace(/<[^>]+>/g, "").trim() : null;
}

describe("mobilStartansichtFuer", () => {
  it("Beschäftigte im Schichtdienst: erlaubte Telefon-Ziele liefern gültige Reiter", () => {
    const erwartet = {
      meine: "plan",
      boerse: "anliegen",
      offene: "mehr",
      wuensche: "mehr",
      aushang: "mehr",
      hilfe: "mehr",
      einstellungen: "mehr",
    };
    for (const [ansicht, reiter] of Object.entries(erwartet)) {
      const z = mobilStartansichtFuer(basisSitz("mitarbeiter", { startansicht: ansicht }));
      expect(z, ansicht).toBe(reiter);
      expect(tabIds.has(z), `${ansicht} → ${z}`).toBe(true);
    }
  });

  it("Rechte und Schichtdienst-Flag werden beachtet (module, antraege, meine, wuensche)", () => {
    /* module nur mit wirkendem Modul */
    expect(mobilStartansichtFuer(basisSitz("mitarbeiter", { startansicht: "module" }))).toBeNull();
    expect(mobilStartansichtFuer(mitWachbuch(basisSitz("mitarbeiter", { startansicht: "module" })))).toBe("mehr");
    /* antraege: für Beschäftigte gesperrt (req.approve.unit), für Schichtverantwortung erlaubt */
    expect(mobilStartansichtFuer(basisSitz("mitarbeiter", { startansicht: "antraege" }))).toBeNull();
    expect(mobilStartansichtFuer(basisSitz("subplaner", { startansicht: "antraege" }))).toBe("anliegen");
    /* ohne Schichtdienst: keine schichtbezogene Startansicht */
    expect(mobilStartansichtFuer(basisSitz("mitarbeiter", { startansicht: "meine", imSchichtdienst: false }))).toBeNull();
    expect(mobilStartansichtFuer(basisSitz("mitarbeiter", { startansicht: "wuensche", imSchichtdienst: false }))).toBeNull();
    /* Betriebsrat (Prüfzugang): keine Wünsche */
    expect(mobilStartansichtFuer(basisSitz("betriebsrat", { startansicht: "wuensche" }))).toBeNull();
    /* Betrieb / Personal / Dienste sind für Beschäftigte gesperrt */
    for (const gesperrt of ["betrieb", "personal", "dienste", "nachweise", "mitnahme", "datenschutz"]) {
      expect(mobilStartansichtFuer(basisSitz("mitarbeiter", { startansicht: gesperrt })), gesperrt).toBeNull();
    }
  });

  it("reine Rechneransichten, leer, „start“, unbekannt, Prototyp-Schlüssel und Betreiber → null", () => {
    const rechnerNur = ["ablauf", "handbuch", "lage", "zeitachse", "einsatz", "jahr", "bereitschaft",
      "sonder", "notrufe", "mittel", "untergrenzen", "lenkzeiten", "planstand", "plan", "rechtliches"];
    for (const id of rechnerNur) {
      expect(mobilStartansichtFuer(basisSitz("mitarbeiter", { startansicht: id })), id).toBeNull();
    }
    for (const w of [undefined, null, "", "start", "meinplan", "gibtsnicht", "__proto__", "constructor", "toString", 42, { id: "meine" }]) {
      expect(mobilStartansichtFuer(basisSitz("mitarbeiter", { startansicht: w })), String(w)).toBeNull();
    }
    expect(mobilStartansichtFuer({ rolle: "betreiber", person: { id: "b", startansicht: "meine" }, mandant: null })).toBeNull();
    expect(mobilStartansichtFuer({ rolle: "kunde", person: null, mandant: demobestand().mandanten[0] })).toBeNull();
    expect(mobilStartansichtFuer(null)).toBeNull();
  });
});

describe("MobilSchale: person.startansicht beim Rendern", () => {
  const renderTab = (startansicht, startTab) => {
    const sitz = basisSitz("mitarbeiter", { startansicht });
    return aktiverTab(renderToStaticMarkup(h(MobilSchale, { sitz, akt, dialoge: null, aufRechner: () => {}, startTab })));
  };

  it("öffnet den gewählten gültigen Reiter direkt", () => {
    expect(renderTab("meine")).toBe("Plan");
    expect(renderTab("boerse")).toBe("Anliegen");
    expect(renderTab("offene")).toContain("Mehr");
    expect(renderTab("aushang")).toContain("Mehr");
    expect(renderTab("hilfe")).toContain("Mehr");
  });

  it("fällt bei unbekannter, gesperrter oder rechnergebundener Startansicht sicher auf „Heute“ zurück", () => {
    for (const w of [undefined, null, "", "start", "meinplan", "gibtsnicht", "betrieb", "antraege", "lage", "rechtliches"]) {
      expect(renderTab(w), String(w)).toBe("Heute");
    }
  });

  it("startTab (Verknüpfung) hat Vorrang vor person.startansicht", () => {
    expect(renderTab("meine", "anliegen")).toBe("Anliegen");
    expect(renderTab("boerse", "heute")).toBe("Heute");
  });
});

describe("Telefonschale: Tab-Reihenfolge und Kontrast (Hell/Dunkel)", () => {
  it("kein tabIndex > 0; Sprunglink vor Inhalt vor Reiterleiste", () => {
    const quelle = lies("src/ansichten/mobil.jsx");
    const treffer = [...quelle.matchAll(/tabIndex=\{\s*(\d+)\s*\}/g)];
    expect(treffer.filter((m) => Number(m[1]) > 0)).toEqual([]);
    const html = renderToStaticMarkup(h(MobilSchale, { sitz: basisSitz(), akt, dialoge: null, aufRechner: () => {} }));
    const sprung = html.indexOf('href="#m-inhalt"');
    const inhalt = html.indexOf('<main id="m-inhalt"');
    const tabs = html.indexOf('<nav class="m-tabs"');
    expect(sprung).toBeGreaterThan(-1);
    expect(inhalt).toBeGreaterThan(sprung);
    expect(tabs).toBeGreaterThan(inhalt);
  });

  it("Kern-Kontrastpaare der Telefonschale in Hell und Dunkel WCAG AA; Fokus auf dunkler Dienstkarte >= 3:1", () => {
    expect(startStil()).toContain(
      "html[data-v4-app] .th-stempel:has(> .btn-primary:only-child) > .btn:focus-visible{outline-color:var(--v4-akzent-auf-dunkel);}",
    );
    for (const thema of ["hell", "dunkel"]) {
      const f = V4_FARBEN[thema];
      const textPaare = [
        ["m-tabs inaktiv", f.dim, f.flaeche],
        ["m-tabs aktiv", f.flaeche, f.text],
        ["m-zahl", f.aufAkzent, f.danger],
        ["m-filter inaktiv", f.dim, f.flaeche],
        ["m-filter aktiv", f.aufAkzent, f.accent],
        ["btn.m-tinte", f.flaeche, f.text],
        ["btn.m-neutral", f.text, f.flaecheStill],
        ["th-held Schrift", "#ffffff", f.sidebar],
        ["th-held leise", misch(f.sidebar, "#ffffff", 0.74), f.sidebar],
        ["th-marke", "#ffffff", misch(f.sidebar, "#ffffff", 0.13)],
        ["th-tag.heute", f.flaeche, f.text],
      ];
      for (const [name, fg, bg] of textPaare) {
        expect(kontrast(fg, bg), `${thema} ${name}`).toBeGreaterThanOrEqual(4.5);
      }
      expect(kontrast(f.akzentAufDunkel, f.sidebar), `${thema} Fokus auf th-held`).toBeGreaterThanOrEqual(3);
      expect(kontrast(f.focus, f.flaeche), `${thema} Fokus auf Karte`).toBeGreaterThanOrEqual(3);
    }
  });
});
