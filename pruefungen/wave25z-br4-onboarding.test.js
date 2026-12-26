/* ==========================================================================
   WAVE 25Z / BR4 — Onboarding-Parität für alle 8 aktiven Z5-Branchenpakete
   (inkl. der 4 BE-12-Pakete: ambulante_pflege, logistik, werk_objektschutz,
   komplexe_wechselschicht).

   Prüft:
     1. BRANCHEN / brancheVon / paketFuer decken alle 8 Z5-Pakete aus
        PAKET_FREIGABEN lückenlos ab (inkl. logistik -> paket: "logistik"
        und industrie -> produktion -> paket: "industrie"); "sonstiges"
        bleibt letzter Fallback-Eintrag.
     2. Fachliche & rechtliche Basisprofile der 4 BE-12-Branchen:
        Pflichtfelder, regelMaengel ohne echte Warnung, § 34a GewO bei
        werk_objektschutz (inkl. s34aBranche + baueLeerenBetrieb ohne
        Duplikate), keine erfundene stationäre Quote bei ambulante_pflege,
        Schichtmodell-Vorschläge (modellFuerBranche) nicht leer,
        SELBSTSTART_BUCHT_PAKET=false bleibt gewahrt.
     3. BrancheWahl (Demo-Registrierung) bietet alle 8 Z5-Pakete (über
        ihre Branchenkennungen; industrie über produktion) im Auswahlfeld
        an, sobald der Server demo: true meldet, und bleibt sonst leer.
   ========================================================================== */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";

const hookState = vi.hoisted(() => ({
  demo: false,
  wahl: "",
  effects: [],
  setDemo: vi.fn(),
  setWahl: vi.fn(),
}));

vi.mock("react", async (importOriginal) => {
  const actual = await importOriginal();
  let call = 0;
  return {
    ...actual,
    useState: (initial) => {
      const idx = call++;
      if (idx % 2 === 0) return [hookState.demo, hookState.setDemo];
      return [typeof initial === "string" ? hookState.wahl : initial, hookState.setWahl];
    },
    useEffect: (fn) => {
      hookState.effects.push(fn);
    },
    __resetHookCall: () => { call = 0; },
  };
});

import * as ReactMock from "react";
import {
  BRANCHEN,
  brancheVon,
  branchenListe,
  paketFuer,
  qualifikationenFuer,
  quoteFuer,
} from "../server/lib/branchen.mjs";
import { PAKET_FREIGABEN, SELBSTSTART_BUCHT_PAKET, paketBuchbar, paketZustand } from "../server/lib/paketstand.mjs";
import { PAKETE } from "../server/lib/paketliste.mjs";
import { baueLeerenBetrieb } from "../server/lib/leerbetrieb.mjs";
import { s34aBranche } from "../server/lib/s34a.mjs";
import { regelMaengel } from "../server/lib/regelwerk.mjs";
import { modellFuerBranche } from "../src/lib/fachlogik.js";
import { BrancheWahl } from "../src/komponenten/demo-registrierung.jsx";

const Z5_PAKETE_8 = Object.freeze([
  "sicherheit",
  "pflege",
  "klinik",
  "industrie",
  "ambulante_pflege",
  "logistik",
  "werk_objektschutz",
  "komplexe_wechselschicht",
]);

const BE12_PAKETE_4 = Object.freeze([
  "ambulante_pflege",
  "logistik",
  "werk_objektschutz",
  "komplexe_wechselschicht",
]);

describe("Wave-25Z BR4: Onboarding-Parität der 8 aktiven Z5-Pakete", () => {
  beforeEach(() => {
    hookState.demo = false;
    hookState.wahl = "";
    hookState.effects = [];
    hookState.setDemo.mockReset();
    hookState.setWahl.mockReset();
    ReactMock.__resetHookCall();
  });

  it("alle 8 PAKET_FREIGABEN sind Z5-buchbar und werden über paketFuer() exakt aufgelöst", () => {
    expect(Object.keys(PAKET_FREIGABEN).sort()).toEqual([...Z5_PAKETE_8].sort());
    for (const id of Z5_PAKETE_8) {
      expect(paketZustand(id), id).toBe(5);
      expect(paketBuchbar(id), id).toBe(true);
      expect(paketFuer(id), id).toBe(id);
      expect(brancheVon(id).paket, id).toBe(id);
    }
    expect(brancheVon("industrie").id).toBe("produktion");
    expect(paketFuer("produktion")).toBe("industrie");
  });

  it("jedes zugeordnete Paket in BRANCHEN existiert in PAKETE und PAKET_FREIGABEN; sonstiges bleibt letzter Fallback", () => {
    const paketIds = new Set(PAKETE.map((p) => p.id));
    for (const b of BRANCHEN) {
      if (!b.paket) continue;
      expect(paketIds.has(b.paket), `${b.id} -> ${b.paket}`).toBe(true);
      expect(Object.hasOwn(PAKET_FREIGABEN, b.paket), `${b.id} -> ${b.paket}`).toBe(true);
    }
    expect(BRANCHEN[BRANCHEN.length - 1].id).toBe("sonstiges");
  });

  it("die 4 BE-12-Branchen stehen eigenständig in BRANCHEN mit gültigen Qualifikationen und ohne echte regelMaengel-Warnungen", () => {
    for (const id of BE12_PAKETE_4) {
      const eintrag = BRANCHEN.find((b) => b.id === id);
      expect(eintrag, id).toBeTruthy();
      expect(eintrag.paket, id).toBe(id);
      expect(typeof eintrag.name).toBe("string");
      expect(eintrag.name.trim().length).toBeGreaterThan(3);
      expect(typeof eintrag.einheit).toBe("string");
      expect(eintrag.einheit.trim().length).toBeGreaterThan(2);
      expect(eintrag.qualifikationen.length, id).toBeGreaterThanOrEqual(2);
      for (const q of eintrag.qualifikationen) {
        const echte = regelMaengel(q).filter((m) => m.schwere === "warn" && m.art !== "landOhneLand");
        expect(echte, `${id}/${q.name}`).toEqual([]);
      }
      expect(modellFuerBranche(id).length, `MODELLE für ${id}`).toBeGreaterThanOrEqual(1);
    }
  });

  it("ambulante_pflege erfindet keine stationäre Quote; werk_objektschutz aktiviert § 34a GewO korrekt ohne Duplikate", () => {
    expect(quoteFuer("ambulante_pflege")).toBeNull();
    expect(s34aBranche("werk_objektschutz")).toBe(true);
    const wosQuals = qualifikationenFuer("werk_objektschutz");
    const unt = wosQuals.find((q) => q.kurz === "UNT");
    const sk = wosQuals.find((q) => q.kurz === "SK");
    const zuv = wosQuals.find((q) => q.kurz === "ZUV");
    expect(unt?.s34a).toBe("unterrichtung");
    expect(unt?.nachweisPflicht).toBe(true);
    expect(sk?.s34a).toBe("sachkunde");
    expect(sk?.nachweisPflicht).toBe(false);
    expect(zuv?.s34a).toBe("zuverlaessigkeit");
    expect(zuv?.nurStatus).toBe(true);
    expect(wosQuals.some((q) => q.s34a === "gleichUnterrichtung")).toBe(true);
    expect(wosQuals.some((q) => q.s34a === "gleichSachkunde")).toBe(true);

    expect(SELBSTSTART_BUCHT_PAKET).toBe(false);
    for (const id of BE12_PAKETE_4) {
      const m = baueLeerenBetrieb({
        name: `Synthetik ${id}`,
        branche: id,
        email: "demo@example.org",
        land: "HE",
        raum: `r-${id}`,
      }).mandanten[0];
      expect(m.branche, id).toBe(id);
      expect(m.einheitLabel, id).toBe(brancheVon(id).einheit);
      expect(m.einstellungen.pakete, id).toEqual([]);
      if (id === "werk_objektschutz") {
        expect(m.einstellungen.s34a?.aktiv).toBe(true);
        const s34aIds = m.qualifikationen.map((q) => q.s34a).filter(Boolean);
        expect(new Set(s34aIds).size).toBe(s34aIds.length);
      }
    }
  });

  it("BrancheWahl zeigt im Demo-Modus alle 8 Z5-Pakete (industrie via produktion) und bleibt ohne Demo leer", async () => {
    const leer = renderToStaticMarkup(createElement(BrancheWahl, { api: { registrierungAngebot: async () => ({ demo: false }) } }));
    expect(leer).toBe("");

    hookState.effects = [];
    hookState.demo = true;
    ReactMock.__resetHookCall();
    const api = { registrierungAngebot: vi.fn().mockResolvedValue({ demo: true }) };
    const html = renderToStaticMarkup(createElement(BrancheWahl, { api }));
    expect(html).toContain('id="demo-branche"');
    const optionValues = [...html.matchAll(/<option value="([^"]+)"/g)].map((m) => m[1]);
    expect(optionValues).not.toContain("sonstiges");
    expect(optionValues.length).toBe(branchenListe().filter(([id]) => id !== "sonstiges").length);

    const paketeInAuswahl = new Set(optionValues.map((id) => paketFuer(id)).filter(Boolean));
    for (const id of Z5_PAKETE_8) {
      expect(paketeInAuswahl.has(id), `BrancheWahl deckt Paket ${id} ab`).toBe(true);
    }

    // Effekt prüft registrierungAngebot und setzt demo-Flag korrekt
    const el = BrancheWahl({ api });
    expect(el).toBeTruthy();
    expect(hookState.effects.length).toBeGreaterThan(0);
    hookState.effects[hookState.effects.length - 1]();
    await Promise.resolve();
    await Promise.resolve();
    expect(api.registrierungAngebot).toHaveBeenCalled();
    expect(hookState.setDemo).toHaveBeenCalledWith(true);
  });
});
