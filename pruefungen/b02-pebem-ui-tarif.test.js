/* ==========================================================================
   W-B02 — PeBeM-Richtwerte im BranchenregelwerkeEditor & BDSW-BY-Quellenabgleich

   Prüft:
     1. Inline Crystal-1.5-Eingabefelder für `pflegePersonalbemessungS113c.fachkraftAnteilZiel`
        und `pflegePersonalbemessungS113c.anhaltswerte` (PG 1–5) im BranchenregelwerkeEditor:
        - leer/nullable (fail-closed, "Richtwerte offen", "noch zu pflegen")
        - gesperrt bei fehlendem Schreibrecht (`darfSchreibenOverride: false`)
        - gültige gesetzte Werte (Anzeige in %, "eingetragen", kein "Richtwerte offen")
        - ungültige Werte (`-0.2`, `1.5`) mit `aria-invalid="true"`, `role="alert"` und "ungültig"
        - Trennung bei `ambulante_pflege` (FN-12) und `bdsw-wach-sicherheit`
        - keine `✓`/`✕`, keine Inline-Stile, keine Farb-Literale, kein `window.confirm/prompt`
     2. Server-seitige Validierung (`validiereBranchenregelwerk` & `pruefePflegePersonalquoteS113c`)
        weist `NaN`, negative Anhaltswerte und Zielanteile > 1 fail-closed ab.
     3. Wahrhaftiger Querverweis BDSW Bayern Sonntagszuschlag zwischen
        `tarifvorlagen.mjs` (`wert: null`) und `bdsw-quellen-2026-2027.mjs` (`26 %` / `3 %`,
        `quellenHinweis` ohne direkten PDF-Deep-Link).
   ========================================================================== */
import { describe, it, expect } from "vitest";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { BranchenregelwerkeEditor } from "../src/ansichten/BranchenregelwerkeEditor.jsx";
import {
  pruefePflegePersonalquoteS113c,
  validiereBranchenregelwerk,
  vorlageFuerBranchenpaket,
  vorlageKlonen,
} from "../server/lib/branchenregelwerke.mjs";
import { TARIFVORLAGEN_REGIONAL_ENTWUERFE } from "../server/lib/tarifvorlagen.mjs";
import {
  BDSW_LAENDER_QUELLEN,
  bdswValidiereQuellenbestand,
} from "../server/lib/tarifdaten/bdsw-quellen-2026-2027.mjs";

const WURZEL = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

describe("W-B02: BranchenregelwerkeEditor § 113c-Eingabefelder (Crystal 1.5, fail-closed)", () => {
  it("rendert leere, editierbare Felder für Fachkraft-Zielanteil und PG 1–5 bei vollstationärer Pflege; AVR-Rahmen bleibt ohne Annahme offen", () => {
    const html = renderToStaticMarkup(h(BranchenregelwerkeEditor, {
      initialVorlageId: "pflege",
      darfSchreibenOverride: true,
    }));
    expect(html).toContain("Betriebliche / LRV-Richtwerte (§ 113c SGB XI)");
    expect(html).toContain("Fachkraft-Zielanteil (0–1)");
    for (const pg of ["PG 1", "PG 2", "PG 3", "PG 4", "PG 5"]) {
      expect(html).toContain(`Anhaltswert ${pg}`);
    }
    expect(html).toContain("Richtwerte offen");
    expect(html).toContain("noch zu pflegen");
    expect(html).toContain('placeholder="noch zu pflegen"');
    expect(html).toContain('placeholder="offen"');
    expect(html).not.toMatch(/id="[^"]*-pebem-ziel"[^>]*disabled/);
    expect(html).not.toMatch(/[✓✕]/);

    // W32-T9: avr-diakonie-rahmen hat versorgungsform: null und darf nicht still als vollstationär gelten
    const avrHtml = renderToStaticMarkup(h(BranchenregelwerkeEditor, {
      initialVorlageId: "avr-diakonie-rahmen",
      darfSchreibenOverride: true,
    }));
    expect(avrHtml).toContain("Versorgungsform offen");
    expect(avrHtml).toContain("keine automatische Annahme als vollstationäre Pflege");
    expect(avrHtml).not.toContain("Betriebliche / LRV-Richtwerte (§ 113c SGB XI)");
  });

  it("deaktiviert die § 113c-Richtwertfelder im Nur-Lesen-Modus", () => {
    const html = renderToStaticMarkup(h(BranchenregelwerkeEditor, {
      initialVorlageId: "pflege",
      darfSchreibenOverride: false,
    }));
    expect(html).toMatch(/id="[^"]*-pebem-ziel"[^>]*disabled/);
    for (const pg of ["pg1", "pg2", "pg3", "pg4", "pg5"]) {
      expect(html).toMatch(new RegExp(`id="[^"]*-pebem-ah-${pg}"[^>]*disabled`));
    }
  });

  it("zeigt gültige gesetzte Richtwerte ohne 'Richtwerte offen' und berechnet die Zielquote", () => {
    const rw = vorlageFuerBranchenpaket("pflege");
    rw.pflegePersonalbemessungS113c.versorgungsform = "vollstationaer";
    rw.pflegePersonalbemessungS113c.anhaltswerte = { pg1: 0.12, pg2: 0.25 };
    rw.pflegePersonalbemessungS113c.fachkraftAnteilZiel = 0.5;
    const html = renderToStaticMarkup(h(BranchenregelwerkeEditor, {
      initialRegelwerk: rw,
      darfSchreibenOverride: true,
    }));
    expect(html).toContain("eingetragen");
    expect(html).toContain("50.0 %");
    expect(html).toContain('value="0.5"');
    expect(html).toContain('value="0.12"');
    expect(html).toContain('value="0.25"');
    expect(html).not.toContain("Richtwerte offen");
    expect(validiereBranchenregelwerk(rw).ok).toBe(true);
  });

  it("markiert ungültige § 113c-Werte mit aria-invalid, role='alert' und weist sie serverseitig ab", () => {
    const rw = vorlageKlonen("avr-diakonie-rahmen");
    rw.pflegePersonalbemessungS113c.versorgungsform = "vollstationaer";
    rw.pflegePersonalbemessungS113c.anhaltswerte = { pg1: -0.2 };
    rw.pflegePersonalbemessungS113c.fachkraftAnteilZiel = 1.5;
    const html = renderToStaticMarkup(h(BranchenregelwerkeEditor, {
      initialRegelwerk: rw,
      darfSchreibenOverride: true,
    }));
    expect(html).toContain('aria-invalid="true"');
    expect(html).toContain('role="alert"');
    expect(html).toContain("ungültig");
    expect(html).toContain("Der Fachkraft-Zielanteil muss zwischen 0 und 1 liegen");
    expect(html).toContain("Der Anhaltswert muss eine Zahl größer oder gleich 0 sein");
    expect(validiereBranchenregelwerk(rw).ok).toBe(false);
    expect(pruefePflegePersonalquoteS113c(rw, { einheit: { versorgungsform: "vollstationaer" } }).ok).toBe(false);

    const rwNan = vorlageKlonen("avr-diakonie-rahmen");
    rwNan.pflegePersonalbemessungS113c.anhaltswerte = { pg2: Number.NaN };
    rwNan.pflegePersonalbemessungS113c.fachkraftAnteilZiel = Number.NaN;
    expect(validiereBranchenregelwerk(rwNan).ok).toBe(false);
    expect(pruefePflegePersonalquoteS113c(rwNan, { einheit: { versorgungsform: "vollstationaer" } }).ok).toBe(false);
  });

  it("blendet § 113c-Richtwertfelder bei ambulanter Pflege (FN-12) und BDSW aus", () => {
    const ambHtml = renderToStaticMarkup(h(BranchenregelwerkeEditor, {
      initialVorlageId: "ambulante_pflege",
      darfSchreibenOverride: true,
    }));
    expect(ambHtml).not.toContain("Betriebliche / LRV-Richtwerte (§ 113c SGB XI)");
    expect(ambHtml).not.toContain("Fachkraft-Zielanteil (0–1)");

    const bdswHtml = renderToStaticMarkup(h(BranchenregelwerkeEditor, {
      initialVorlageId: "bdsw-wach-sicherheit",
      darfSchreibenOverride: true,
    }));
    expect(bdswHtml).not.toContain("Betriebliche / LRV-Richtwerte (§ 113c SGB XI)");
  });

  it("enthält keine ✓/✕-Symbole, Inline-Stile, Farb-Literale oder Browser-Popups", async () => {
    const quelle = await readFile(path.join(WURZEL, "src/ansichten/BranchenregelwerkeEditor.jsx"), "utf8");
    expect(quelle).not.toMatch(/[✓✕]/);
    const ohneKommentar = quelle.replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");
    expect(ohneKommentar).not.toMatch(/style\s*=\s*\{\{/);
    expect(ohneKommentar).not.toMatch(/#[0-9a-fA-F]{3,8}\b/);
    expect(ohneKommentar).not.toMatch(/window\.(?:confirm|prompt)\s*\(/);
  });
});

describe("W-B02: BDSW Bayern Sonntagszuschlag — wahrhaftiger Quellenabgleich", () => {
  it("hält tarifvorlagen.mjs (bdsw-by-2025) konservativ null und verweist auf das BDSW-Tarifregister ohne Dateinamen-Leak", () => {
    const byVorlage = TARIFVORLAGEN_REGIONAL_ENTWUERFE.find((v) => v.id === "bdsw-by-2025");
    expect(byVorlage).toBeDefined();
    for (const id of ["sonntag-tag", "sonntag-nacht"]) {
      const z = byVorlage.zuschlagssaetze.find((e) => e.id === id);
      expect(z?.wert).toBeNull();
      expect(z?.aktiv).toBe(false);
      expect(z?.pruefstatus).toBe("vorlaeufig");
      expect(z?.bedingung).toMatch(/BDSW-Tarifregister/);
      expect(z?.bedingung).not.toMatch(/bdsw-quellen-2026-2027\.mjs/);
      expect(z?.bedingung).toMatch(/bdsw\.de\/tarifuebersichten/);
      expect(z?.bedingung).toMatch(/ohne direkten PDF-Link/);
    }

    expect(bdswValidiereQuellenbestand().ok).toBe(true);
    const byQuellen = BDSW_LAENDER_QUELLEN.BY.eintraege;
    for (const [schluessel, wert] of [["zuschlag.sonntag_tag", 26], ["zuschlag.sonntag_nacht", 3]]) {
      const e = byQuellen.find((x) => x.schluessel === schluessel);
      expect(e?.wert).toBe(wert);
      expect(e?.quellenUrl).toBe("https://www.bdsw.de/tarifuebersichten");
      expect(e?.quellenHinweis).toMatch(/kein direkter PDF-Deep-Link/);
      expect(e?.quellenHinweis).toMatch(/tarifvorlagen\.mjs/);
      expect(e?.quellenHinweis).toMatch(/wert: null/);
    }
  });
});
