/* ==========================================================================
   W12 — Teil B: § 18 Pilot-Onboarding-Modus ("fuehrend" | "parallelbetrieb")

   Prüft:
   - Server-Validierung (fail-closed bei ungültigem Wert / ohne aktiven Pilot)
   - `pilotNachServerregel`, `preisgestaltungFuerKunde`, `paketAenderungen`
   - `rechte.mjs`: nur Betreiber schreibt (`KAUFMAENNISCHE_FELDER` -> `preisgestaltung`)
   - `sicht.mjs`: lesender Hinweis `pilotModus` für Leitung & Planung, nicht für MA/BR/SV
   - Frontend: `src/paketlogik.js`, `src/ansichten/pakete.jsx`, `src/ansichten/betreiberdetail.jsx`
     (keine Hex-Farben / Inline-Radius-Literale in den neuen Blöcken)
   ========================================================================== */
import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import path from "node:path";
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import {
  PILOT_MODI,
  pilotModusGueltig,
  pilotModusVon,
  pilotModusFehler,
  pilotNachServerregel,
  preisgestaltungFuerKunde,
  paketAenderungen,
} from "../server/lib/paketstand.mjs";
import { zusammenfuehren } from "../server/lib/rechte.mjs";
import { betriebSichtVoll, betriebSicht, betriebSichtSchicht, schichtKontext } from "../server/lib/sicht.mjs";
import { pilotSetzen, pilotModusSetzen } from "../src/paketlogik.js";
import { Pakete } from "../src/ansichten/pakete.jsx";
import { BetreiberDetail } from "../src/ansichten/betreiberdetail.jsx";

const WURZEL = path.resolve(import.meta.dirname, "..");

const basisMandant = (pg = {}) => ({
  id: "m1",
  name: "Pilotbetrieb GmbH",
  branche: "sicherheit",
  status: "aktiv",
  tarif: "pro",
  seit: "2026-01-01",
  einheiten: [{ id: "e1", name: "Einheit 1", pool: false }],
  dienstarten: [{ id: "F", name: "Früh", start: "06:00", ende: "14:00" }],
  standorte: [{ id: "st1", name: "Nord", bundesland: "NW" }],
  personen: [
    { id: "lt1", vorname: "Lena", nachname: "Leitung", rolle: "leitung", bereich: "e1", zugehoerigkeit: [{ ab: "2026-01-01", einheitId: "e1" }] },
    { id: "p1", vorname: "Paul", nachname: "Planer", rolle: "planer", bereich: "e1", zugehoerigkeit: [{ ab: "2026-01-01", einheitId: "e1" }] },
    { id: "sv1", vorname: "Sven", nachname: "Schicht", rolle: "subplaner", bereich: "e1", zugehoerigkeit: [{ ab: "2026-01-01", einheitId: "e1" }] },
    { id: "ma1", vorname: "Maja", nachname: "Kraft", rolle: "mitarbeiter", bereich: "e1", zugehoerigkeit: [{ ab: "2026-01-01", einheitId: "e1" }] },
  ],
  pakete: ["sicherheit"],
  preisgestaltung: pg,
  abwesenheiten: [],
  abweichungen: {},
  erfassung: {},
  einstellungen: { ruhezeit: 11, maxFolge: 6 },
});

const PILOT = { seit: "2026-12-01", von: "Betreiber", grund: "Startkunde" };

describe("W12 Teil B — § 18 Pilot-Onboarding-Modus", () => {
  it("validiert pilotModus fail-closed und unterstützt beide zulässigen Werte", () => {
    expect(PILOT_MODI).toEqual(["fuehrend", "parallelbetrieb"]);
    expect(pilotModusGueltig("fuehrend")).toBe(true);
    expect(pilotModusGueltig("parallelbetrieb")).toBe(true);
    expect(pilotModusGueltig("sonstwas")).toBe(false);
    expect(pilotModusGueltig("")).toBe(false);

    const ohnePilot = basisMandant({ pilotModus: "fuehrend" });
    expect(pilotModusVon(ohnePilot)).toBeNull();
    expect(pilotModusFehler(ohnePilot, null)).toMatch(/aktivem Pilotbetrieb/);

    const ungueltig = basisMandant({ pilot: PILOT, pilotModus: "hybrid" });
    expect(pilotModusFehler(ungueltig, null)).toMatch(/fuehrend.*parallelbetrieb/);

    const ok = basisMandant({ pilot: PILOT, pilotModus: "parallelbetrieb" });
    expect(pilotModusFehler(ok, null)).toBeNull();
    expect(pilotModusVon(ok)).toBe("parallelbetrieb");

    // pilotNachServerregel: entfernt ungültigen Modus und entfernt Modus beim Pilot-Ende
    expect(pilotNachServerregel({ pilot: PILOT, pilotModus: "invalid" }, {}, "2026-12-22").pilotModus).toBeUndefined();
    expect(pilotNachServerregel({ pilot: PILOT, pilotModus: "fuehrend" }, {}, "2026-12-22").pilotModus).toBe("fuehrend");
    expect(pilotNachServerregel({}, { pilot: PILOT, pilotModus: "fuehrend" }, "2026-12-22").pilotModus).toBeUndefined();

    // preisgestaltungFuerKunde behält gültigen pilotModus, streicht ungültigen/verwaisten
    expect(preisgestaltungFuerKunde({ pilot: PILOT, pilotModus: "fuehrend" }).pilotModus).toBe("fuehrend");
    expect(preisgestaltungFuerKunde({ pilot: PILOT, pilotModus: "falsch" }).pilotModus).toBeUndefined();
    expect(preisgestaltungFuerKunde({ pilotModus: "fuehrend" }).pilotModus).toBeUndefined();

    // paketAenderungen protokolliert Wechsel ohne Freitext
    const altB = { mandanten: [basisMandant({ pilot: PILOT, pilotModus: "parallelbetrieb" })] };
    const neuB = { mandanten: [basisMandant({ pilot: PILOT, pilotModus: "fuehrend" })] };
    expect(paketAenderungen(altB, neuB)).toContain("m1: Pilotmodus auf fuehrend gesetzt");
  });

  it("rechte.mjs: nur Betreiber schreibt pilotModus; ungültiger Wert wird mit 400 abgewiesen", () => {
    const altBestand = { version: 9, mandanten: [basisMandant({ pilot: PILOT, pilotModus: "parallelbetrieb" })] };
    const neuOk = { version: 9, mandanten: [basisMandant({ pilot: PILOT, pilotModus: "fuehrend" })] };
    const neuBad = { version: 9, mandanten: [basisMandant({ pilot: PILOT, pilotModus: "unsinn" })] };

    const betreiber = { rolle: "betreiber", bestand: "r1" };
    const ergOk = zusammenfuehren(altBestand, neuOk, betreiber);
    expect(ergOk.mandanten[0].preisgestaltung.pilotModus).toBe("fuehrend");

    const ergBad = zusammenfuehren(altBestand, neuBad, betreiber);
    expect(ergBad.status).toBe(400);
    expect(ergBad.verweigert).toMatch(/Pilotmodus/);

    // Leitung darf preisgestaltung.pilotModus nicht ändern (Vertragsfeld bleibt beim gespeicherten Stand)
    const leitung = { rolle: "leitung", person: "lt1", bestand: "r1", betrieb: 0, mandantId: "m1" };
    const ergLeitung = zusammenfuehren(altBestand, neuOk, leitung);
    expect(ergLeitung.mandanten[0].preisgestaltung.pilotModus).toBe("parallelbetrieb");
  });

  it("sicht.mjs: liefert pilotModus lesend für Leitung/Planung, aber nicht für MA/BR/SV", () => {
    const m = basisMandant({ pilot: PILOT, pilotModus: "fuehrend" });
    expect(betriebSichtVoll(m, { rolle: "leitung", person: "lt1" }).pilotModus).toBe("fuehrend");
    expect(betriebSichtVoll(m, { rolle: "planer", person: "p1" }).pilotModus).toBe("fuehrend");
    expect(betriebSicht(m, { rolle: "mitarbeiter", ich: "ma1", heute: "2026-12-22" }).pilotModus).toBeUndefined();
    expect(betriebSicht(m, { rolle: "betriebsrat", ich: "br1", heute: "2026-12-22" }).pilotModus).toBeUndefined();
    expect(betriebSichtSchicht(m, schichtKontext(m, { person: "sv1" }, "e1", "2026-12-22")).pilotModus).toBeUndefined();
  });

  it("UI & paketlogik.js: Modus setzen, auswählen in Pakete, anzeigen in BetreiberDetail ohne Hex-/Radius-Literale", () => {
    const mAn = { ...basisMandant(), preisgestaltung: pilotSetzen(basisMandant(), true, "2026-12-22", "Pilotkunde", "parallelbetrieb") };
    expect(pilotModusVon(mAn)).toBe("parallelbetrieb");
    expect(pilotModusSetzen(mAn, "fuehrend").pilotModus).toBe("fuehrend");
    expect(pilotModusSetzen(mAn, "ungueltig")).toBeNull();
    expect(pilotModusSetzen(basisMandant(), "fuehrend")).toBeNull();
    expect(pilotSetzen(mAn, false, "2026-12-25").pilotModus).toBeUndefined();

    const db = { mandanten: [{ ...mAn, preisgestaltung: pilotModusSetzen(mAn, "fuehrend") }], rechnungen: [], betreiber: {} };
    const paketeHtml = renderToStaticMarkup(h(Pakete, { db, akt: {} }));
    expect(paketeHtml).toContain("Onboarding-Modus");
    expect(paketeHtml).toContain("Parallelbetrieb");
    expect(paketeHtml).toContain("Führend");
    expect(paketeHtml).toContain("führendes Planungssystem");

    const detailHtml = renderToStaticMarkup(h(BetreiberDetail, { db, akt: {}, mandantId: "m1", zurueck: () => {}, ym: "2026-12" }));
    expect(detailHtml).toContain("Pilotbetrieb · Führend");

    // Minor: bei leerem pilotModus bleibt der erste Tab per Tastatur erreichbar (tabIndex="0")
    const dbOhneModus = { mandanten: [{ ...basisMandant({ pilot: PILOT }) }], rechnungen: [], betreiber: {} };
    const paketeOhneModusHtml = renderToStaticMarkup(h(Pakete, { db: dbOhneModus, akt: {} }));
    expect(paketeOhneModusHtml).toMatch(/role="tab"[^>]*tabindex="0"[^>]*>Parallelbetrieb<\/button>/i);

    // Minor: bestand-anlegen prüft pilotModusFehler bei eigenem Inhalt (vorlage === undefined)
    const datenSrc = readFileSync(path.join(WURZEL, "server/funktionen/daten.mjs"), "utf8");
    expect(datenSrc).toContain("const pmf = pilotModusFehler(m, null);");

    const paketeSrc = readFileSync(path.join(WURZEL, "src/ansichten/pakete.jsx"), "utf8");
    const detailSrc = readFileSync(path.join(WURZEL, "src/ansichten/betreiberdetail.jsx"), "utf8");
    const pilotBlock = paketeSrc.slice(paketeSrc.indexOf("Onboarding-Modus"));
    expect(pilotBlock).not.toMatch(/#[0-9a-fA-F]{3,8}\b/);
    expect(pilotBlock).not.toMatch(/borderRadius\s*:\s*["']?\d+/);
    const detailBlock = detailSrc.slice(detailSrc.indexOf("Pilotbetrieb · Führend") - 200, detailSrc.indexOf("Pilotbetrieb · Führend") + 300);
    expect(detailBlock).not.toMatch(/#[0-9a-fA-F]{3,8}\b/);
    expect(detailBlock).not.toMatch(/borderRadius\s*:\s*["']?\d+/);
  });
});
