/* ==========================================================================
   W19-PIN-FIXES — Deterministische Regressionstests für die 3 legitimen
   Pin-Nachtrag-Fixes (sys-speicher-nachtrag, zug-betreiber-anmeldung,
   mod-ausnahmeweg), den Fail-Closed-Nachtrag und den design.json-Sync
   376/34/15/0 (App #54 @ 12e8805a9).
   Kein Browser, kein Netz, keine Uhr im Prüfwert.
   ========================================================================== */
import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import path from "node:path";
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { NichtGespeichert } from "../src/ansichten/speicherlage.jsx";
import { AusnahmewegKarte } from "../src/module/kern.jsx";
import { modulVon } from "../server/lib/branchenmodule.mjs";
import { V4_FARBEN, V4_MODI } from "../src/v4/tokens.js";
import { ohneW19PinFixes } from "./w19-pin-fixes-nachtrag.mjs";
import { ohneC16W01 } from "./c16-w01-einstieg-nachtrag.mjs";

const WURZEL = path.resolve(import.meta.dirname, "..");
const lies = (d) => readFileSync(path.join(WURZEL, d), "utf8").replace(/\r\n/g, "\n");
const ohneKommentar = (s) => s.replace(/\/\*[\s\S]*?\*\//g, "");
const ohneTags = (s) => s.replace(/<[^>]+>/g, " ");
const FARB_RE = /#[0-9a-fA-F]{3,8}\b|\b(?:rgba?|hsla?|hwb|lab|lch|oklab|oklch|color-mix)\s*\(/i;

const luminanz = (hex) => {
  const c = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255)
    .map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
  return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
};
const kontrast = (a, b) => {
  const l1 = Math.max(luminanz(a), luminanz(b));
  const l2 = Math.min(luminanz(a), luminanz(b));
  return (l1 + 0.05) / (l2 + 0.05);
};

describe("W19-PIN-FIXES Produktionsfixes", () => {
  it("sys-speicher-nachtrag: kein Doppeltext bei lage.text === lage.grund, Begründung bleibt erhalten", () => {
    const doppelText = "Vergangener Tag ohne Grund.";
    const nachtragHtml = renderToStaticMarkup(h(NichtGespeichert, {
      lage: { art: "nachtrag", text: doppelText, grund: doppelText, status: 409, zeit: "2026-12-21T10:00:00Z" },
      melde() {},
      aufGeloest() {},
    }));
    const sichtText = ohneTags(nachtragHtml);
    expect(sichtText).toContain(`Begründung: ${doppelText}`);
    expect(sichtText.split(doppelText)).toHaveLength(2);

    const ohneGrundHtml = renderToStaticMarkup(h(NichtGespeichert, {
      lage: { art: "nachtrag", text: "Vergangener Dienstplan.", grund: "", status: 409, zeit: "2026-12-21T10:00:00Z" },
      melde() {},
      aufGeloest() {},
    }));
    expect(ohneTags(ohneGrundHtml)).toContain("Vergangener Dienstplan.");
    expect(ohneTags(ohneGrundHtml)).not.toContain("Begründung:");

    const rechtHtml = renderToStaticMarkup(h(NichtGespeichert, {
      lage: { art: "keinRecht", text: "Keine Schreibberechtigung.", grund: "Ruhezeit unter 11 Stunden.", status: 403, zeit: "2026-12-21T10:00:00Z" },
      melde() {},
      aufGeloest() {},
    }));
    expect(ohneTags(rechtHtml)).toContain("Begründung: Ruhezeit unter 11 Stunden.");
    expect(ohneTags(rechtHtml)).toContain("Keine Schreibberechtigung.");

    const netzHtml = renderToStaticMarkup(h(NichtGespeichert, {
      lage: { art: "netz" },
      melde() {},
      aufGeloest() {},
    }));
    expect(netzHtml).not.toContain("margin-left:auto");
  });

  it("zug-betreiber-anmeldung: Fußlink Betreiberkonsole wird im Betreibermodus ausgeblendet", () => {
    const main = lies("src/main.jsx");
    expect(main).toContain(
      "{!begruessung && !verifizieren && !betreiber && (\n"
      + '          <div className="c16-betreiber-wrap">\n'
      + '            <button type="button" onClick={(e) => { merkeAusloeser(e); setKontoZuerst(false); setBetreiber(true); setFehler(null); setFehlerBereich("login"); }}',
    );
    expect(main).not.toContain(
      "{!begruessung && !verifizieren && (\n"
      + '          <div className="c16-betreiber-wrap">',
    );
  });

  it("mod-ausnahmeweg: nativer Button nur bei Löschung als btn btn-danger + Crystal-Tokens mit >= 4,5:1", () => {
    const m = { id: "m1", personen: [], postenPlan: { "p1|2026-11-02": "po1" }, objekte: [{ id: "o1", name: "Nord", posten: [{ id: "po1", name: "Tor" }, { id: "po2", name: "Halle" }] }] };
    const mod = modulVon("posten");
    const loeschHtml = renderToStaticMarkup(h(AusnahmewegKarte, {
      m,
      mod,
      onAusfuehren() {},
      anfang: { art: "loeschung", grund: "art17", aktenzeichen: "", auswahl: { postenPlan: { "p1|2026-11-02": true } }, schritt: "bestaetigen" },
    }));
    expect(loeschHtml).toMatch(/<button type="button" class="btn btn-danger">Löschen bestätigen<\/button>/);

    const berichtHtml = renderToStaticMarkup(h(AusnahmewegKarte, {
      m,
      mod,
      onAusfuehren() {},
      anfang: { art: "berichtigung", grund: "art16", aktenzeichen: "", auswahl: { postenPlan: { "p1|2026-11-02": true } }, neu: { postenPlan: { "p1|2026-11-02": "po2" } }, schritt: "bestaetigen" },
    }));
    expect(berichtHtml).toMatch(/<button type="button">Berichtigung bestätigen<\/button>/);
    expect(berichtHtml).not.toContain("btn-danger");

    const css = ohneKommentar(lies("src/crystal15/crystal.css"));
    const blockStart = css.indexOf(':root[data-v4-app] section[aria-label^="Datenschutz-Ausnahmeweg "] button.btn-danger');
    expect(blockStart).toBeGreaterThan(-1);
    const block = css.slice(blockStart, css.indexOf("/* 5. mod-grenze-zahl", blockStart) > -1
      ? css.indexOf("/* 5. mod-grenze-zahl", blockStart)
      : css.indexOf(':root[data-v4-app] section:has(> div > label > input[id^="grenze-"])', blockStart));
    expect(block).toMatch(/button\.btn-danger\s*\{[^}]*background-color:\s*var\(--v4-danger-light\);[^}]*color:\s*var\(--v4-danger\);[^}]*border-color:\s*var\(--v4-danger\);/);
    expect(block).toMatch(/button\.btn-danger:hover:not\(:disabled\)\s*\{[^}]*background-color:\s*var\(--v4-danger\);[^}]*color:\s*var\(--v4-flaeche\);[^}]*border-color:\s*var\(--v4-danger\);/);
    expect(block).toMatch(/button\.btn-danger:focus-visible\s*\{[^}]*outline:\s*var\(--v4-fokus-breite\) solid var\(--v4-focus\);[^}]*outline-offset:\s*var\(--v4-fokus-abstand\);/);
    expect(FARB_RE.test(block)).toBe(false);

    for (const thema of ["hell", "dunkel"]) {
      const f = V4_FARBEN[thema];
      const fk = V4_MODI.kontrast.farben[thema];
      expect(kontrast(f.danger, f.dangerLight), `${thema} Ruhe`).toBeGreaterThanOrEqual(4.5);
      expect(kontrast(f.flaeche, f.danger), `${thema} Hover`).toBeGreaterThanOrEqual(4.5);
      expect(kontrast(fk.danger, f.dangerLight), `${thema} Kontrast Ruhe`).toBeGreaterThanOrEqual(4.5);
      expect(kontrast(f.flaeche, fk.danger), `${thema} Kontrast Hover`).toBeGreaterThanOrEqual(4.5);
    }
  });
});

describe("W19-PIN-FIXES Fail-Closed-Nachtrag", () => {
  it("wirft bei fehlender oder doppelter Stelle und lässt fremde Dateien unverändert", () => {
    const dateien = [
      "src/ansichten/speicherlage.jsx",
      "src/main.jsx",
      "src/module/kern.jsx",
    ];
    for (const d of dateien) {
      const q = ohneC16W01(d, lies(d));
      const zurueck = ohneW19PinFixes(d, q);
      expect(zurueck, d).not.toBe(q);
      expect(() => ohneW19PinFixes(d, zurueck), `${d} fehlend`).toThrow(/nicht genau einmal/);
      expect(() => ohneW19PinFixes(d, `${q}\n${q}`), `${d} doppelt`).toThrow(/nicht genau einmal/);
    }
    expect(ohneW19PinFixes("src/unbekannt.js", "unveraendert")).toBe("unveraendert");
  });
});

describe("W19-PIN-FIXES design.json-Synchronisation (376/34/15/0)", () => {
  it("ist einzeilig, ohne Privatpfade und summenkonsistent", () => {
    const raw = lies("docs/kennzahlen/design.json");
    const zeilen = raw.split("\n");
    expect(zeilen[1].startsWith('"stand": {')).toBe(true);
    expect(zeilen[1]).not.toContain(["/home/", "p15/"].join(""));
    const dj = JSON.parse(raw);
    const cr = dj.stand.crystal15Uebergang.cr425Zusammenfassung;
    const bs = cr.befundStatus;
    const sv = cr.offenSchweregradVerteilung;
    expect(bs).toEqual({ abgenommen: 376, offen: 34, nicht_erreichbar: 15, behoben_lokal: 0 });
    expect(sv).toEqual({ hoch: 0, mittel: 6, niedrig: 26, info: 2, ok: 0 });
    expect(bs.abgenommen + bs.offen + bs.nicht_erreichbar + bs.behoben_lokal).toBe(425);
    expect(sv.hoch + sv.mittel + sv.niedrig + sv.info + sv.ok).toBe(34);
    expect(cr.shardCommits["W18C-PRECHECK"]).toBe("f35e58569");
    expect(cr.shardCommits["W18C-CR-RECAP-5"]).toBe("9c1f79b0d");
  });
});
