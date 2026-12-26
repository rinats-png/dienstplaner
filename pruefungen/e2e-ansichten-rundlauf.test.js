/* ==========================================================================
   Browser-Rundlauf über alle Navigationsansichten (e2e/ansichten-rundlauf-200.spec.mjs, e2e/ansichten-rundlauf-lauf.mjs,
   playwright.rundlauf.config.mjs): Vertrag ohne Browser.

   Geprüft: Die Spec überspringt sich ohne E2E_RUNDLAUF_200=1 und gehört nicht in die Suite (eigene Konfiguration ohne globalSetup, nur diese Datei);
   der Lauf geht nur isoliert; die Schalterliste besteht aus bekannten Schaltern; der synthetische Betrieb liefert Freigaben mit Stand (vorher
   zeigte der Monatsplan „Stand undefined“); alle Rollen und alle Bereiche der Navigation kommen in der Spec vor.
   Rein deterministisch: kein Browser, kein Netz, feste Tage.
   Aufruf: npx vitest run pruefungen/e2e-ansichten-rundlauf.test.js
   ========================================================================== */
import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { BEREICHE } from "../src/app/navigation.js";
import { pflegebetriebBauen } from "../werkzeug/pflegebetrieb-synthetisch.mjs";

const lies = (rel) => readFileSync(new URL(`../${rel}`, import.meta.url), "utf8");
const SPEC = lies("e2e/ansichten-rundlauf-200.spec.mjs");
const LAUF = lies("e2e/ansichten-rundlauf-lauf.mjs");
const KONFIG = lies("playwright.rundlauf.config.mjs");
const PAKET = JSON.parse(lies("package.json"));
const RELEASE = JSON.parse(lies("docs/acc45/RELEASE-SCHALTER.json")).variablen;

describe("Ansichten-Rundlauf: Aufruf und Abgrenzung", () => {
  it("die Spec überspringt sich ohne E2E_RUNDLAUF_200=1; der Lauf setzt die Variable selbst und nimmt die eigene Konfiguration", () => {
    expect(SPEC).toContain('process.env.E2E_RUNDLAUF_200 === "1"');
    expect(SPEC).toContain("test.skip(!AN,");
    expect(LAUF).toContain('E2E_RUNDLAUF_200: "1"');
    expect(LAUF).toContain("playwright.rundlauf.config.mjs");
  });
  it("die eigene Konfiguration kennt nur diese Spec und kein globalSetup (die Spec startet ihren Wegwerfserver selbst)", () => {
    expect(KONFIG).toContain('testMatch: "**/ansichten-rundlauf-200.spec.mjs"');
    expect(KONFIG.replace(/\/\*[\s\S]*?\*\//g, "")).not.toMatch(/globalSetup/);
    expect(KONFIG).toContain("workers: 1");
    expect(KONFIG).toMatch(/trace: "off"/);
  });
  it("das npm-Skript geht über werkzeug/isoliert.sh; der Lauf verweigert NODE_ENV=production", () => {
    expect(PAKET.scripts["pruefung:ansichten-rundlauf"]).toMatch(/^werkzeug\/isoliert\.sh .*node e2e\/ansichten-rundlauf-lauf\.mjs/);
    expect(LAUF).toContain('process.env.NODE_ENV === "production"');
  });
  it("der Wegwerfserver lauscht nur auf Loopback, mit fester Uhr; die Spec spricht nur 127.0.0.1 an und kennt keine Zugangsdaten", () => {
    expect(SPEC).toContain('CENTRIC_LAUSCHADRESSE: "127.0.0.1"');
    expect(SPEC).toContain("http://127.0.0.1:");
    expect(SPEC).toContain("uhr-vorlauf.mjs");
    expect(SPEC.replace(/127\.0\.0\.1/g, "")).not.toMatch(/https?:\/\/[a-z]/i);
    expect(SPEC).not.toMatch(/--no-sandbox|NODE_ENV: "production"/);
  });
  it("jeder Schalter der Spec ist bekannt (RELEASE-SCHALTER.json) und steht in der Entscheidung vom 17.12.2026", () => {
    const liste = /const SCHALTER = (\[[^\]]*\]);/.exec(SPEC);
    expect(liste).not.toBeNull();
    const schalter = JSON.parse(liste[1]);
    const entscheidung = lies("docs/acc45/PRODUKTIV-SCHALTER-1217.md");
    expect(new Set(schalter).size).toBe(schalter.length);
    for (const n of schalter) {
      expect(n, n).toMatch(/^CENTRIC_[A-Z0-9_]+$/);
      expect(RELEASE[n], n).toBeTruthy();
    }
    for (const n of schalter.filter((x) => !/LOHN|TARIFWECHSEL/.test(x))) expect(entscheidung, n).toContain(`\`${n}\``);
  });
});

describe("Ansichten-Rundlauf: Abdeckung", () => {
  it("alle fünf Rollen des Betriebs werden angemeldet und durchlaufen", () => {
    for (const rolle of ["leitung", "planung", "schichtverantwortung", "betriebsrat", "beschaeftigte"]) expect(SPEC, rolle).toContain(`${rolle}: await sitzung(`);
    for (const name of ["Leitung", "Planung", "Schichtverantwortung", "Betriebsrat", "Beschäftigte"]) expect(SPEC, name).toContain(`"${name}"`);
  });
  it("die Spec liest die Ansichten aus BEREICHE (nichts Festes) und vergleicht jede geöffnete Ansicht mit dem Bereich der Navigation", () => {
    expect(SPEC).toContain('from "../src/app/navigation.js"');
    expect(SPEC).toContain("b.views.some(([v]) => v === id)");
    expect(BEREICHE.map((b) => b.id)).toEqual(["heute", "planung", "anliegen", "team", "auswertung", "verwaltung"]);
  });
  it("jede Prüfung je Ansicht ist vorhanden: Seitenfehler, console.error, Antworten, Querscrollen, leere Fläche, Absturzgrenze, Fensterrand, Zeit", () => {
    for (const teil of ["pageerror", "m.type() !== \"error\"", "r.status() < 400", "z.ueberlauf > 0", "leere Fläche", "Da ist etwas schiefgegangen", "telefonMessen", "LANGSAM_MS", "GRENZE_MS"])
      expect(SPEC, teil).toContain(teil);
    expect(SPEC).toMatch(/const LANGSAM_MS = 4000;/);
  });
  it("Beschäftigte werden zusätzlich am Telefon 390 x 844 geprüft (Plan, Anliegen, Mehr und die lesenden Blätter)", () => {
    expect(SPEC).toContain("const TELEFON = { width: 390, height: 844 };");
    for (const t of ["Offene Schichten", "Wunschdienste", "Meine Nachweise", "Schwarzes Brett", "Benachrichtigungen"]) expect(SPEC, t).toContain(`"${t}"`);
  });
  it("nur lesend: kein Speichern, Stempeln, Beantragen oder Absenden", () => {
    const q = SPEC.replace(/\/\*[\s\S]*?\*\//g, "").replace(/\/\/.*$/gm, "");
    expect(q).not.toMatch(/method: "(POST|PUT|PATCH|DELETE)"|\.fill\((?!"Wie beantrage ich Urlaub\?")/);
    expect(q).not.toMatch(/Stempel|Antrag stellen|Absenden|Speichern|Frei beantragen|Krank melden/);
  });
  it("die zugelassenen Antworten >= 400 sind reine Zustandsabfragen mit Begründung; die Konsole hat keine Ausnahmen", () => {
    const liste = /const AUS_ANTWORTEN = Object\.freeze\((\[[\s\S]*?\n\])\);/.exec(SPEC);
    expect(liste).not.toBeNull();
    const eintraege = [...liste[1].matchAll(/\["(GET [^"]+)", (\d{3})\],\s*\/\/ \S/g)];
    expect(eintraege.length).toBe(4);
    for (const [, pfad, status] of eintraege) { expect(pfad).toMatch(/^GET \//); expect([403, 404]).toContain(Number(status)); }
    for (const aktivPfad of [
      "/api/nachrichtenwerkstatt/status",
      "/api/fragendaten/status",
      "/api/gutachten/status",
      "/api/erklaerer/status",
      "/api/governance",
      "/kalender/umstellung",
    ]) expect(liste[1], aktivPfad).not.toContain(aktivPfad);
    expect(SPEC).toContain("const KONSOLE_ERLAUBT = Object.freeze([]);");
    expect(SPEC).not.toContain("/api/planaenderungen/status\", 403");   // behoben: die Karte fragt nur Rollen mit Karte
  });
});

describe("Synthetischer Pflegebetrieb: Daten, die der Rundlauf voraussetzt", () => {
  const b = pflegebetriebBauen({ n: 60, heute: "2026-12-17", raum: "pflege-test" });
  it("jede Freigabe trägt den Stand als ganze Zahl (der Monatsplan zeigte sonst „Stand undefined“)", () => {
    const ym = Object.keys(b.mandant.freigaben);
    expect(ym.length).toBeGreaterThan(0);
    for (const k of ym) {
      expect(Number.isInteger(b.mandant.freigaben[k].stand), k).toBe(true);
      expect(b.mandant.freigaben[k].stand, k).toBeGreaterThanOrEqual(1);
      expect(typeof b.mandant.freigaben[k].zeit, k).toBe("string");
    }
  });
  it("alle Rollen des Rundlaufs sind besetzt (Leitung, Planung, Schichtverantwortung, Betriebsrat, Beschäftigte, Springerpool)", () => {
    const id = (x) => b.mandant.personen.find((p) => p.id === x);
    expect([id("LEI001").rolle, id("PLA001").rolle, id("SVA001").rolle, id("BRA001").rolle]).toEqual(["leitung", "planer", "subplaner", "betriebsrat"]);
    expect(id("MIT003").rolle).toBe("mitarbeiter");
  });
});
