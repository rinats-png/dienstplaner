/* ==========================================================================
   PROD-18 — Onboarding, Demo-Selector & Crystal 1.5 Error/Empty/Loading UX

   Regressionspruefungen fuer:
   1. Demo-Auswahl (02.06): Alle 8 Live-Demos (5 demo-klinik + 3 demo-schau)
      in kanonischer Gruppierung (Klinik, Pflege, Produktion, Sicherheitsdienst),
      deterministischer Rollenreihenfolge, Tastaturnavigation (Pfeiltasten,
      Pos1, Ende), Crystal-1.5-Fokuszustaenden und 320/390/1024/1440-px-Schutz.
   2. Anmeldung (02.01), Abmelden (02.02) & Sitzungsende: Klare deutsche
      Fehlermeldungen (nie rohe Statuscodes, JSON oder englische Browserfehler),
      Fokus-Wiederherstellung, synchrones Leeren von Sitzungsresten & Ansicht
      vor dem Neuladen (kein Aufblitzen von Altdaten).
   3. Desktop-Schale (80, >= 1200 px, 6-Bereiche-Navigation) & Startbild:
      >= 44-px-Ziele, null Alt-Petrol-Farben, kein Unhandled Promise Rejection,
      synchrones ohneVerbindung-Timeout & Ladehinweis bei reduzierter Bewegung.
   ========================================================================== */
import { describe, it, expect, vi } from "vitest";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  DEMO_GRUPPEN_REIHENFOLGE,
  demosGruppieren,
  demoKartenTastatur,
  demoFehlerMeldung,
  sitzungsResteLeeren,
  ansichtVorNeuladenLeeren,
} from "../src/lib/demo-auswahl.js";
import { absageText } from "../src/betreiber-2fa.jsx";
import { demoKlinikKonten } from "../server/lib/demo-klinik.mjs";

const WURZEL = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const lies = (rel) => readFileSync(path.join(WURZEL, rel), "utf8").replace(/\r\n/g, "\n");
const ohneKommentare = (s) => s.replace(/\/\*[\s\S]*?\*\//g, "");

const DEMO_SCHAU_DREI = [
  {
    id: "demo-schau-sicherheit",
    name: "Nordwacht Sicherheitsdienste",
    rolle: "leitung",
    gruppe: "Sicherheitsdienst",
    hinweis: "Zwei Standorte, Rufbereitschaft, Sachkunde nach 34a GewO",
  },
  {
    id: "demo-schau-produktion",
    name: "Steinbach Fertigung",
    rolle: "leitung",
    gruppe: "Produktion",
    hinweis: "Vollkonti im Werk, Staplerschein mit Ablaufdatum",
  },
  {
    id: "demo-schau-pflege",
    name: "Seniorenzentrum Lindenhof",
    rolle: "leitung",
    gruppe: "Pflege",
    hinweis: "Drei Wohnbereiche, Pflegefachkraftquote, Wechselschicht",
  },
];

describe("PROD-18 (02.06) — Demo-Selector: 8 Live-Demos, Gruppierung & Tastatur", () => {
  it("gruppiert alle 8 Live-Demos (5 demo-klinik + 3 demo-schau) in fester Reihenfolge Klinik -> Pflege -> Produktion -> Sicherheitsdienst", () => {
    const klinik = demoKlinikKonten().map((e) => e.konto).reverse();
    const gemischt = [DEMO_SCHAU_DREI[0], klinik[3], DEMO_SCHAU_DREI[1], klinik[0], DEMO_SCHAU_DREI[2], klinik[4], klinik[1], klinik[2]];
    const gruppen = demosGruppieren(gemischt);

    expect(gruppen.map(([name]) => name)).toEqual([...DEMO_GRUPPEN_REIHENFOLGE]);
    expect(gruppen.reduce((sum, [, liste]) => sum + liste.length, 0)).toBe(8);

    const klinikRollen = gruppen[0][1].map((d) => d.rolle);
    expect(klinikRollen).toEqual(["leitung", "planer", "subplaner", "mitarbeiter", "betriebsrat"]);
    expect(gruppen[1][1]).toHaveLength(1);
    expect(gruppen[2][1]).toHaveLength(1);
    expect(gruppen[3][1]).toHaveLength(1);
  });

  it("ordnet unbekannte Gruppen alphabetisch ein und Weitere stets ans Ende", () => {
    const erg = demosGruppieren([
      { id: "d1", rolle: "leitung", gruppe: "" },
      { id: "d2", rolle: "leitung", gruppe: "Rettungsdienst" },
      { id: "d3", rolle: "leitung", gruppe: "Klinik" },
    ]);
    expect(erg.map(([g]) => g)).toEqual(["Klinik", "Rettungsdienst", "Weitere"]);
  });

  it("navigiert per Pfeiltasten, Home und End ueber aktivierte Demo-Karten", () => {
    const fokussiert = [];
    const karten = ["demo-1", "demo-2", "demo-3"].map((id) => ({
      id,
      focus: () => fokussiert.push(id),
      closest: () => container,
    }));
    const container = {
      querySelectorAll: (sel) => (sel === "button[data-demo-id]:not(:disabled)" ? karten : []),
    };

    const druck = (key, idx) => {
      const preventDefault = vi.fn();
      demoKartenTastatur({ key, currentTarget: karten[idx], preventDefault });
      return preventDefault;
    };

    expect(druck("ArrowDown", 0)).toHaveBeenCalledTimes(1);
    expect(druck("ArrowUp", 0)).toHaveBeenCalledTimes(1);
    expect(druck("End", 0)).toHaveBeenCalledTimes(1);
    expect(druck("Home", 2)).toHaveBeenCalledTimes(1);
    expect(fokussiert).toEqual(["demo-2", "demo-3", "demo-3", "demo-1"]);
  });

  it("verwendet Crystal-1.5-Kartenklassen ohne Farbliterale und mit 320/390/1024/1440-px-Schutz", () => {
    const css = lies("src/crystal15/crystal.css");
    const start = css.indexOf("/* === PROD-18:");
    const ende = css.indexOf("/* === P32-W04-TOUCH-44PX-320PX === */");
    expect(start).toBeGreaterThan(0);
    expect(ende).toBeGreaterThan(start);
    const abschnitt = ohneKommentare(css.slice(start, ende));

    expect(abschnitt).not.toMatch(/#[0-9a-fA-F]{3,8}\b|\b(?:rgba?|hsla?|color-mix)\s*\(/i);
    expect(abschnitt).not.toMatch(/\burl\s*\(|https?:|@import/i);
    expect(abschnitt).toContain(".c15-demo-karte");
    expect(abschnitt).toContain("min-height: var(--v4-ziel);");
    expect(abschnitt).toContain("overflow-wrap: break-word;");
    expect(abschnitt).toContain(".c15-demo-karte:focus-visible");
    expect(abschnitt).toContain("@media (min-width: 640px)");
    expect(abschnitt).toContain("@media (max-width: 389px)");
    expect(abschnitt).toContain("@media (prefers-reduced-motion: reduce)");
  });
});

describe("PROD-18 (02.01 / 02.02) — Login, Logout & Sitzungsende UX", () => {
  it("liefert immer klare deutsche Fehlermeldungen — nie rohe Codes, JSON oder englische Browserfehler", () => {
    expect(demoFehlerMeldung("nicht-angemeldet")).toMatch(/Sitzung ist beendet/i);
    expect(demoFehlerMeldung(new TypeError("Failed to fetch"))).toMatch(/Keine Verbindung/i);
    expect(demoFehlerMeldung(new SyntaxError("Unexpected token '<'"))).toMatch(/nicht geklappt/i);
    expect(demoFehlerMeldung('{"fehler":"INTERNAL"}')).toMatch(/nicht geklappt/i);
    expect(demoFehlerMeldung("Fehler 502")).toMatch(/nicht geklappt/i);
    expect(demoFehlerMeldung("INTERNAL_ERROR")).toMatch(/nicht geklappt/i);
    expect(demoFehlerMeldung("Der Zugangscode ist abgelaufen.")).toBe("Der Zugangscode ist abgelaufen.");

    expect(absageText({ status: 500 })).not.toMatch(/Fehler 500/);
    expect(absageText({ status: 500 })).toMatch(/nicht abgeschlossen/i);
    expect(absageText({ status: 400, fehler: "RAW_CODE", text: "Bitte prüfe deine Eingabe." })).toBe("Bitte prüfe deine Eingabe.");
  });

  it("leert Sitzungsreste und DOM vor dem Neuladen beim Abmelden und Sitzungsende", () => {
    const entfernt = [];
    const ablage = { removeItem: (k) => entfernt.push(k) };
    sitzungsResteLeeren(ablage);
    expect(entfernt).toEqual(["centric:anmeldeweg", "centric:sitzungsende", "centric:arbeitsbereich-wechsel"]);

    const attrs = {};
    const wurzel = {
      style: { visibility: "visible" },
      textContent: "Alte Schichtdaten",
      setAttribute: (k, v) => { attrs[k] = v; },
    };
    ansichtVorNeuladenLeeren({ getElementById: (id) => (id === "root" ? wurzel : null) });
    expect(attrs["aria-busy"]).toBe("true");
    expect(wurzel.style.visibility).toBe("hidden");
    expect(wurzel.textContent).toBe("");

    const abm = lies("src/app/abmelden.js");
    expect(abm).toContain("sitzungsResteLeeren()");
    expect(abm).toContain("ansichtVorNeuladenLeeren()");
    const sitz = lies("src/app/sitzungsende.js");
    expect(sitz).toContain("ansichtVorNeuladenLeeren()");
  });

  it("stellt Fokus bei Einstieg, Demo-Fehlern und Rueckkehr wieder her und vermeidet Unhandled Promise Rejections", () => {
    const main = lies("src/main.jsx");
    expect(main).toContain("if (SP.angemeldet()) appLaden().catch(() => {});");
    expect(main).toContain("demosGruppieren(demos)");
    expect(main).toContain('button[data-demo-id="${demoId}"]');
    expect(main).toContain("merkeAusloeser(e); setSelbst(true)");
    expect(main).toContain("merkeAusloeser(e); setKontoZuerst(false); setMitCode(true); setBetreiber(true)");
  });
});

describe("PROD-18 (80 & Startbild) — Desktop-Schale >= 44 px, Startbild-Timeout & null Alt-Petrol", () => {
  it("erzwingt >= 44-px-Ziele fuer die Desktop-Schale (>= 1200 px) ueber var(--v4-ziel)", () => {
    const css = lies("src/crystal15/crystal.css");
    expect(css).toContain("@media (min-width: 1200px) and (min-height: 501px)");
    expect(css).toContain(":root[data-v4-app] .kopfleiste :is(.leiste-knopf, .ikn, .suchknopf, .avatarknopf)");
    expect(css).toContain(":root[data-v4-app] .seitenleiste .sfuss button");
    expect(css).toContain(":root[data-v4-app] .unterleiste .utab");
    expect(css).toContain(":root[data-v4-app] .menue-punkt");
  });

  it("setzt ohneVerbindungRef in src/startbild.jsx synchron vor abgang() und zeigt Ladehinweis auch bei reduzierter Bewegung", () => {
    const sb = lies("src/startbild.jsx");
    expect(sb.match(/ohneVerbindungRef\.current = true; setOhneVerbindung\(true\); abgang\(\);/g)).toHaveLength(2);
    expect(sb.match(/if \(!hinweisAn && t >= T\.hinweisAb\)/g)).toHaveLength(2);
    expect(sb).not.toMatch(/#(?:0b7c7c|10222a|017070|0f766e|2c4e5c|3e6478)/i);
  });
});
