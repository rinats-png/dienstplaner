/* ==========================================================================
   W17D-CR-FINAL-POLISH — Regressionstests für die schmale, pin-freie
   Nachbesserung (rabatte, zahlungsstatus, crystal-formen, tauschboerse).
   Rein deterministisch: kein Browser, kein Netz, keine Uhr im Prüfwert.
   ========================================================================== */
import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { ZahlungsstatusKarte } from "../src/komponenten/zahlungsstatus-karte.jsx";
import { Tauschboerse } from "../src/ansichten/tauschboerse.jsx";
import { heute } from "../src/lib/datum.js";
import { addDays } from "../src/regelwerk.js";

const WURZEL = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const lies = (d) => readFileSync(path.join(WURZEL, d), "utf8").replace(/\r\n/g, "\n");
const ohneKommentar = (s) => s.replace(/\/\*[\s\S]*?\*\//g, " ");
const FARB_RE = /#[0-9a-fA-F]{3,8}\b|\b(?:rgba?|hsla?|hwb|lab|lch|oklab|oklch|color-mix)\s*\(/i;

describe("W17D-CR-FINAL-POLISH: CSS-Feinschliff ohne Farbliterale", () => {
  it("rabatte.css behält 2-spaltiges Formular bei 1440 px und stellt nur die Mandant-Reihe 1-spaltig", () => {
    const rab = ohneKommentar(lies("src/crystal15/rabatte.css"));
    expect(rab).toMatch(/\.c15-rab-form-reihe\s*\{[^}]*minmax\(min\(100%, 200px\), 1fr\)/);
    expect(rab).toMatch(/\.c15-rab-form-reihe:has\(select\[aria-label="Mandant"\]\)\s*\{[^}]*grid-template-columns:\s*1fr;/);
    expect(FARB_RE.test(rab)).toBe(false);
  });

  it("zahlungsstatus.css beruhigt den Primärbutton in .c15-zahl-aktionen rein über Tokens und schützt forced-colors", () => {
    const zahl = ohneKommentar(lies("src/crystal15/zahlungsstatus.css"));
    expect(zahl).toMatch(/@media screen and \(forced-colors: none\)\s*\{[\s\S]*:root\[data-v4-app\] \.c15-zahl-aktionen \.btn-primary:not\(:disabled\)\s*\{[^}]*background-color:\s*var\(--v4-accent\);[^}]*background-image:\s*none;[^}]*color:\s*var\(--v4-auf-akzent\);[^}]*border-color:\s*var\(--v4-accent\);[^}]*box-shadow:\s*none;/);
    expect(zahl).toMatch(/:root\[data-v4-app\] \.c15-zahl-aktionen \.btn-primary:hover:not\(:disabled\)\s*\{[^}]*background-color:\s*var\(--v4-accent-hi\);[^}]*background-image:\s*none;[^}]*filter:\s*none;/);
    expect(zahl).toMatch(/:root\[data-v4-app\] \.c15-zahl-aktionen \.btn-primary:focus-visible:not\(:disabled\)\s*\{[^}]*outline:\s*var\(--v4-fokus-breite\) solid var\(--v4-focus\);/);
    expect(FARB_RE.test(zahl)).toBe(false);
  });

  it("crystal-formen.css skaliert .c15f-leer-mulde .st-mittel ohne 3-zeiligen Umbruch und ohne Overflow", () => {
    const cf = ohneKommentar(lies("src/crystal15/crystal-formen.css"));
    expect(cf).toMatch(/\.c15f-leer-mulde \.st-mittel\s*\{[^}]*font-size:\s*clamp\(18px, 2vw, 24px\);[^}]*line-height:\s*1\.2;[^}]*max-width:\s*100%;[^}]*text-wrap:\s*balance;/);
    expect(FARB_RE.test(cf)).toBe(false);
  });
});

describe("W17D-CR-FINAL-POLISH: Komponenten & Formate", () => {
  it("ZahlungsstatusKarte kürzt die Klinik-Option kompakt ohne langen Zusatztext", () => {
    const html = renderToStaticMarkup(h(ZahlungsstatusKarte, {
      modus: "betreiber",
      mandanten: [{ id: "m-1", name: "Nordwacht Sicherheitsdienste GmbH", tarif: "pro", preisversion: "2026-12-19" }],
    }));
    expect(html).toMatch(/<option[^>]*value="klinik"[^>]*>Klinik \(129 €, inkl\. Pflege\)<\/option>/);
    expect(html).toContain("Klinik enthält Pflege ohne Doppelberechnung.");
  });

  it("Tauschboerse formatiert ISO-Daten deutsch, erhält fertige Texte und sichert Umbruch gegen Überlauf", () => {
    const tag1 = addDays(heute(), 5);
    const tag2 = addDays(heute(), 6);
    const tag3 = addDays(heute(), 7);
    const m = {
      id: "m1",
      name: "Testbetrieb",
      einheitLabel: "Bereich",
      einheiten: [{ id: "e1", name: "Nord" }],
      standorte: [{ id: "s1", name: "Hauptstandort" }],
      dienstarten: [
        { id: "F", name: "Früh", kurz: "F", start: "06:00", ende: "14:00", pause: 30, farbe: "#1D4ED8" },
        { id: "S", name: "Spät", kurz: "S", start: "14:00", ende: "22:00", pause: 30, farbe: "#854078" },
      ],
      qualifikationen: [],
      zyklus: { tage: [] },
      anker: tag1,
      abwesenheiten: [],
      erfassung: {},
      einstellungen: {},
      freigaben: {},
      personen: [
        { id: "p1", vorname: "Anna", nachname: "Berg", rolle: "mitarbeiter", status: "aktiv", imSchichtdienst: true, einheitId: "e1", zugehoerigkeit: [{ ab: "2020-01-01", einheitId: "e1" }], qualifikationen: [], eintritt: "2020-01-01" },
        { id: "p2", vorname: "Ben", nachname: "Tal", rolle: "mitarbeiter", status: "aktiv", imSchichtdienst: true, einheitId: "e1", zugehoerigkeit: [{ ab: "2020-01-01", einheitId: "e1" }], qualifikationen: [], eintritt: "2020-01-01" },
      ],
      abweichungen: { [`p1|${tag1}`]: "F", [`p1|${tag2}`]: "F", [`p1|${tag3}`]: "F", [`p2|${tag1}`]: "S" },
      anfragen: [
        { id: "r1", typ: "tausch", status: "offen", personId: "p1", partnerId: null, interessenten: [], von: tag1, bis: tag1, erstellt: "2026-12-20", text: "" },
        { id: "r2", typ: "tausch", status: "offen", personId: "p1", partnerId: null, interessenten: [], von: tag2, bis: tag2, erstellt: "2026-12-20T14:03:00.000Z", text: "SehrLangesWortOhneUmbruch".repeat(4) },
        { id: "r3", typ: "tausch", status: "offen", personId: "p1", partnerId: null, interessenten: [], von: tag3, bis: tag3, erstellt: "29.09.2026", text: "" },
      ],
    };
    const html = renderToStaticMarkup(h(Tauschboerse, {
      sitz: { mandant: m, person: m.personen[1], rolle: "kunde", zugangRolle: "mitarbeiter" },
      akt: {},
    }));
    expect(html).toContain("eingestellt 20.12.2026");
    expect(html).toContain("eingestellt 20.12.2026, 15:03");
    expect(html).toContain("eingestellt 29.09.2026");
    expect(html).not.toContain("eingestellt 2026-12-20");
    expect(html).toContain("flex-wrap:wrap");
    expect(html).toContain("overflow-wrap:anywhere");
    expect(html).toContain("min-width:0");
    expect(html).toContain("SehrLangesWortOhneUmbruch");
    expect(lies("src/ansichten/tauschboerse.jsx")).not.toContain('overflowX: "auto"');
  });
});
