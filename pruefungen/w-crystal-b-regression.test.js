/* ==========================================================================
   W-CRYSTAL-B — Regressionstests für CR-12 (C.violet, 8 UI-Radien),
   CR-14 (obsolete startbild.jsx-Ausnahme), FB7-09/12/13/14/15/17/18
   und die 404-on-Mount-Guards (Stapeleinladung, Selbstbuchung,
   Vertragsunterlagen, Registrierungsangebot).
   ========================================================================== */
import { describe, it, expect, afterEach } from "vitest";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { V4_FARBEN } from "../src/v4/tokens.js";
import { kontrastVon } from "../src/gestalt/lesbar.js";
import { SCHRIFT_AUSNAHMEN, findeSchriftVorrangVerstoesse } from "./cr14-crystal-waechter.test.js";
import { Ladefehlerseite } from "../src/ansichten/ladefehler.jsx";
import { Seg } from "../src/ui/bausteine.jsx";
import { Zelle } from "../src/ui/leisten.jsx";
import { ROLLE_FARBE } from "../src/ansichten/ablauf.jsx";
import { auswertungAn, auswertungSchalterSetzen } from "../src/lib/auswertung-schalter.js";
import { registrierungAngebot, registrierungAngebotenSetzen } from "../src/lib/konto-api.js";
import { rahmenStil } from "../src/app/rahmen-stil.js";

const WURZEL = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const lies = (rel) => readFileSync(path.join(WURZEL, rel), "utf8").replace(/\r\n/g, "\n");

afterEach(() => {
  auswertungSchalterSetzen({});
  registrierungAngebotenSetzen(null);
});

describe("CR-12: C.violet semantisch bereinigt & WCAG-Kontrast", () => {
  it("Nachtarbeit nutzt var(--v4-nacht), Hinweis/Planer nutzt var(--v4-info), 0 C.violet", () => {
    for (const rel of [
      "src/ansichten/assistent2.jsx",
      "src/ansichten/dienstarten.jsx",
      "src/ansichten/mobil.jsx",
    ]) {
      const q = lies(rel);
      expect(q, rel).not.toContain("C.violet");
      expect(q, rel).toContain('"var(--v4-nacht)"');
    }
    for (const rel of [
      "src/ansichten/pruefung.jsx",
      "src/ansichten/jahresansicht.jsx",
      "src/ansichten/ablauf.jsx",
    ]) {
      const q = lies(rel);
      expect(q, rel).not.toContain("C.violet");
      expect(q, rel).toContain("var(--v4-info)");
    }
    expect(ROLLE_FARBE.planer).toBe("var(--v4-info)");
    expect(lies("src/ansichten/ablauf.jsx")).toContain('st.rolle === "planer" ? "var(--v4-info-light)" : `${ROLLE_FARBE[st.rolle]}18`');
  });

  it("var(--v4-nacht) und var(--v4-info) erfüllen >= 4,5:1 Kontrast auf Flächen in Hell und Dunkel", () => {
    for (const thema of ["hell", "dunkel"]) {
      const f = V4_FARBEN[thema];
      expect(kontrastVon(f.nacht, f.flaeche), `${thema} nacht/flaeche`).toBeGreaterThanOrEqual(4.5);
      expect(kontrastVon(f.nacht, f.flaecheStill), `${thema} nacht/flaecheStill`).toBeGreaterThanOrEqual(4.5);
      expect(kontrastVon(f.info, f.flaeche), `${thema} info/flaeche`).toBeGreaterThanOrEqual(4.5);
    }
  });
});

describe("CR-12: 8 UI-Inline-Radien (4–6 px) auf var(--v4-r-klein)", () => {
  it("alle 8 Zielstellen verwenden var(--v4-r-klein) statt numerischer 4–6 px Literale", () => {
    expect(lies("src/ui/bausteine.jsx")).toContain('height: 14, borderRadius: "var(--v4-r-klein)"');
    expect(lies("src/ansichten/belastbarkeit.jsx")).toContain('width: 26, height: 16, borderRadius: "var(--v4-r-klein)"');
    expect(lies("src/ansichten/pruefung.jsx")).toContain('padding: "1px 7px", borderRadius: "var(--v4-r-klein)"');
    const verf = lies("src/ansichten/verfuegbarkeit.jsx");
    expect((verf.match(/width: 15, height: 15, borderRadius: "var\(--v4-r-klein\)"/g) || []).length).toBe(2);
    expect(lies("src/ansichten/zeitachse.jsx")).toContain('width: 14, height: 14, borderRadius: "var(--v4-r-klein)"');
    expect(lies("src/App.jsx")).toContain('width: 320, height: 16, borderRadius: "var(--v4-r-klein)"');
    expect(lies("src/main.jsx")).toContain('height: 15, borderRadius: "var(--v4-r-klein)"');
    expect(lies("src/rechtstexte.jsx")).toContain('padding: "1px 5px", borderRadius: "var(--v4-r-klein)"');
  });
});

describe("CR-14: Obsolete SCHRIFT_AUSNAHMEN-Eintrag entfernt", () => {
  it("src/startbild.jsx steht nicht mehr in SCHRIFT_AUSNAHMEN und verletzt den Schrift-Vorrang nicht", () => {
    expect(Object.hasOwn(SCHRIFT_AUSNAHMEN, "src/startbild.jsx")).toBe(false);
    expect(findeSchriftVorrangVerstoesse(lies("src/startbild.jsx"), "src/startbild.jsx")).toEqual([]);
  });
});

describe("FB7-09 / FB7-12 / FB7-13 / FB7-14 / FB7-15 / FB7-17 / FB7-18", () => {
  it("FB7-09: Toast berücksichtigt env(safe-area-inset-bottom) und Querformat", () => {
    expect(lies("src/App.jsx")).toContain('bottom: "calc(104px + env(safe-area-inset-bottom))"');
    expect(lies("src/App.jsx")).toContain('className="toast-hinweis"');
    expect(rahmenStil()).toContain(".toast-hinweis{bottom:calc(68px + env(safe-area-inset-bottom)) !important;}");
  });

  it("FB7-12: CrystalAussparung respektiert html.weniger-bewegung und beobachtet dynamische Kinder", () => {
    const q = lies("src/crystal15/CrystalFormen.jsx");
    expect(q).toContain('classList?.contains("weniger-bewegung")');
    expect(q).toContain("new MutationObserver(");
  });

  it("FB7-13: Ladefehlerseite rendert <main> und <h1>", () => {
    const html = renderToStaticMarkup(h(Ladefehlerseite, {
      ladefehler: "Testfehler",
      onNeuLaden: () => {},
      onAbmelden: () => {},
    }));
    expect(html).toContain("<main");
    expect(html).toContain("<h1");
    expect(html).toContain("Die Daten lassen sich nicht laden</h1>");
    expect(html).toContain('role="alert"');
  });

  it("FB7-14: Seg bietet roving tabIndex, optionales aria-controls & Pfeiltasten; Umschalter ist radiogroup", () => {
    const ohnePanel = renderToStaticMarkup(h(Seg, {
      value: "b",
      onChange: () => {},
      options: [{ id: "a", label: "A" }, { id: "b", label: "B" }],
    }));
    expect(ohnePanel).toContain('<div class="seg" role="tablist">');
    expect(ohnePanel).toContain('aria-selected="true"');
    expect(ohnePanel).toContain('tabindex="0"');
    expect(ohnePanel).toContain('tabindex="-1"');
    expect(ohnePanel).not.toContain("aria-controls");

    const mitPanel = renderToStaticMarkup(h(Seg, {
      value: "a",
      onChange: () => {},
      panelId: "mein-panel",
      options: [{ id: "a", label: "A" }, { id: "b", label: "B", controls: "panel-b" }],
    }));
    expect(mitPanel).toContain('aria-controls="mein-panel"');
    expect(mitPanel).toContain('aria-controls="panel-b"');

    const rahmen = lies("src/gestalt/rahmen.jsx");
    expect(rahmen).toContain('role="radiogroup"');
    expect(rahmen).toContain('role="radio"');
    expect(rahmen).toContain("aria-checked={aktiv}");
    expect(rahmen).toContain('e.key === "ArrowRight"');
  });

  it("FB7-15: Zelle setzt role=img und aria-label für Leer-, Abwesenheits- und Dienstzellen", () => {
    const leer = renderToStaticMarkup(h(Zelle, {}));
    expect(leer).toContain('role="img"');
    expect(leer).toContain('aria-label="Kein Dienst"');

    const abw = renderToStaticMarkup(h(Zelle, { abw: { art: "urlaub" } }));
    expect(abw).toContain('role="img"');
    expect(abw).toContain('aria-label="Urlaub"');

    const dienst = renderToStaticMarkup(h(Zelle, {
      da: { name: "Frühdienst", kurz: "F", start: "06:00", ende: "14:00", farbe: "#1f4e99" },
    }));
    expect(dienst).toContain('role="img"');
    expect(dienst).toContain('aria-label="Frühdienst 06:00–14:00"');
  });

  it("FB7-17: .m-tabs und .tabbar haben keine permanente 4-%-Fade-Maske mehr", () => {
    const css = rahmenStil();
    expect(css).not.toContain("96%, transparent 100%");
    expect(css).not.toContain("-webkit-mask-image:linear-gradient(to right");
  });

  it("FB7-18: Druck-/PDF-Dateien nutzen Geist statt Instrument Sans", () => {
    expect(lies("src/lib/handbuch.js")).toContain("CRYSTAL_DRUCK_FONT");
    expect(lies("src/lib/aushang.js")).toContain("CRYSTAL_DRUCK_FONT");
    expect(lies("src/ui/schriftart.js")).toContain("V4_SCHRIFT.familie");
    expect(lies("src/main.jsx")).toContain('fontFamily: "var(--v4-schrift)"');
    expect(lies("src/pruefung.jsx")).toContain("body{font-family:Geist,");
  });
});

describe("404-on-Mount-Guards: keine blinden Anfragen bei ausgeschalteten Schaltern", () => {
  it("auswertung-schalter führt einladungStapel, vertragsunterlagen und selbstbuchung fail-closed", () => {
    for (const k of ["einladungStapel", "vertragsunterlagen", "selbstbuchung"]) {
      expect(auswertungAn(k), `${k} default`).toBe(false);
    }
    auswertungSchalterSetzen({ einladungStapel: 1, vertragsunterlagen: "true", selbstbuchung: null });
    for (const k of ["einladungStapel", "vertragsunterlagen", "selbstbuchung"]) {
      expect(auswertungAn(k), `${k} non-boolean`).toBe(false);
    }
    auswertungSchalterSetzen({ einladungStapel: true, vertragsunterlagen: true, selbstbuchung: true });
    for (const k of ["einladungStapel", "vertragsunterlagen", "selbstbuchung"]) {
      expect(auswertungAn(k), `${k} true`).toBe(true);
    }
  });

  it("registrierungAngebot() fragt ohne f nur ab, wenn registrierungStatus/Meta-Tag offen meldet", async () => {
    const origFetch = globalThis.fetch;
    let aufrufe = 0;
    globalThis.fetch = async () => { aufrufe += 1; return new Response("{}", { status: 404 }); };
    try {
      expect(await registrierungAngebot()).toBeNull();
      expect(aufrufe).toBe(0);

      registrierungAngebotenSetzen(false);
      expect(await registrierungAngebot()).toBeNull();
      expect(aufrufe).toBe(0);

      registrierungAngebotenSetzen(true);
      await registrierungAngebot();
      expect(aufrufe).toBe(1);
    } finally {
      globalThis.fetch = origFetch;
    }
  });

  it("Client-Komponenten, server.mjs und Server-Handler sind über die Status-/Bestandsflags verdrahtet", () => {
    const stapel = lies("src/ansichten/einladungen-stapel.jsx");
    expect(stapel).toContain('auswertungAn("einladungStapel")');
    expect(stapel).toContain("if (api.einladungStapel && aktivSchalter) laden(false);");

    const lf = lies("src/ansichten/lohnfreigabe-freigaben.jsx");
    expect(lf).toContain('auswertungAn("selbstbuchung")');
    expect(lf).toContain('auswertungAn("vertragsunterlagen")');

    const srv = lies("server.mjs");
    expect(srv).toContain('rel === "/index.html" && oeffentlicheRegistrierungOffen()');
    expect(srv).toContain('<meta name="centric-registrierung" content="1">');

    const daten = lies("server/funktionen/daten.mjs");
    expect(daten).toContain("einladungStapel: true");
    expect(daten).toContain("vertragsunterlagen: true");
    expect(daten).toContain("selbstbuchung: true");
  });
});
