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
import { DIENSTMODELL_BIBLIOTHEK, modelleFuerBranche as bibModelleFuerBranche } from "../server/lib/engine/dienstmodell-bibliothek.mjs";
import { MODELLE, modellFuerBranche } from "../src/lib/fachlogik.js";
import { baueAusAnlage } from "../src/lib/mandant-anlage.js";
import { ppugvBrancheAktiv } from "../src/lib/planhilfen.js";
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

const NEUE_BRANCHEN_3 = Object.freeze([
  "ambulante_pflege",
  "werk_objektschutz",
  "komplexe_wechselschicht",
]);

const ZURUECKGESTELLT_13_Z1 = Object.freeze([
  "gastronomie",
  "hotellerie",
  "einzelhandel",
  "reinigung",
  "veranstaltung",
  "freizeit_sport",
  "transport_verkehr",
  "feuerwehr",
  "krankentransport",
  "leitstellen",
  "rettungsdienst",
  "luftrettung",
  "komplexe_bos",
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

  it("alle 13 zurückgestellten Z1-Pakete fehlen in PAKET_FREIGABEN und lösen paketFuer() === null auf", () => {
    for (const id of ZURUECKGESTELLT_13_Z1) {
      expect(Object.hasOwn(PAKET_FREIGABEN, id), id).toBe(false);
      expect(paketFuer(id), id).toBeNull();
    }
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

  it("DIENSTMODELL_BIBLIOTHEK deckt alle 3 neuen Branchen ab, hält Parität mit MODELLE und plant ambulante_pflege wochenendfähig", () => {
    expect(MODELLE).toHaveLength(9);
    expect(DIENSTMODELL_BIBLIOTHEK).toHaveLength(15);
    const bibById = new Map(DIENSTMODELL_BIBLIOTHEK.map((x) => [x.id, x]));
    for (const mo of MODELLE) {
      const bib = bibById.get(mo.id);
      expect(bib, `DIENSTMODELL_BIBLIOTHEK fehlt ${mo.id}`).toBeTruthy();
      expect([...bib.branchen].sort(), `branchen-Parität ${mo.id}`).toEqual([...mo.branchen].sort());
    }
    for (const id of NEUE_BRANCHEN_3) {
      const bibIds = bibModelleFuerBranche(id).map((x) => x.id);
      expect(bibIds.length, `DIENSTMODELL_BIBLIOTHEK für ${id}`).toBeGreaterThanOrEqual(1);
      for (const mo of modellFuerBranche(id)) {
        expect(bibIds, `${id}: ${mo.id}`).toContain(mo.id);
      }
    }

    const ambBibIds = bibModelleFuerBranche("ambulante_pflege").map((x) => x.id);
    expect(ambBibIds).toContain("geteilter-dienst-flex");
    expect(ambBibIds).toContain("zwei-schicht-sa");
    const zweiSa = bibById.get("zwei-schicht-sa");
    expect(zweiSa.tage.some((t, i) => i % 7 >= 5 && t !== "-")).toBe(true);

    const ambModelle = modellFuerBranche("ambulante_pflege");
    expect(ambModelle.some((mo) => mo.vollkonti === true)).toBe(true);
    expect(ambModelle[0].vollkonti).toBe(true);
    const angelegt = baueAusAnlage({
      name: "Synthetik Ambulant",
      branche: "ambulante_pflege",
      einheitLabel: "Pflegeteam",
      modellId: ambModelle[0].id,
      qualifikationen: qualifikationenFuer("ambulante_pflege"),
    });
    expect(angelegt.dienstarten.length).toBeGreaterThanOrEqual(1);
    for (const da of angelegt.dienstarten) {
      expect(da.mindest.sa > 0 || da.mindest.so > 0, `Wochenendabdeckung ${da.id}`).toBe(true);
    }
  });

  it("ambulante_pflege erfindet keine stationäre Quote/IfSG-Pflicht; werk_objektschutz spiegelt § 34a GewO exakt ohne Duplikate", () => {
    expect(quoteFuer("ambulante_pflege")).toBeNull();
    expect(ppugvBrancheAktiv("ambulante_pflege")).toBe(false);
    const ambQuals = qualifikationenFuer("ambulante_pflege");
    const ambMsg = ambQuals.find((q) => q.kurz === "MSG");
    expect(ambMsg?.nurStatus).toBe(true);
    expect(ambMsg?.nachweisPflicht).toBe(false);
    expect(ambMsg?.grundlage).toContain("§ 20 Abs. 8, 9 i.V.m. § 23 Abs. 3 Satz 1 Nr. 11 IfSG");
    expect(ambMsg?.grundlage).toContain("ambulanter Intensivpflege");
    expect(ambMsg?.grundlage).toContain("keine Impfdaten");
    const ambHyg = ambQuals.find((q) => q.kurz === "HYG");
    expect(ambHyg?.grundlage).toContain("§ 23 Abs. 3 Satz 1 Nr. 11 IfSG");
    expect(ambHyg?.grundlage).toContain("MedHygVO");

    // Regression: stationäre pflege darf nicht versehentlich durch MASERN_AMBULANT überschrieben werden.
    const pflegeQuals = qualifikationenFuer("pflege");
    const pflegeMsg = pflegeQuals.find((q) => q.kurz === "MSG");
    expect(pflegeMsg?.nachweisPflicht).toBe(true);
    expect(pflegeMsg?.bezug).toBe("einrichtung");
    expect(pflegeMsg?.grundlage).toContain("§ 20 Abs. 8, 9 IfSG");
    const pflegeHyg = pflegeQuals.find((q) => q.kurz === "HYG");
    expect(pflegeHyg?.grundlage).toBe("§ 23 IfSG in Verbindung mit dem Hygieneplan der Einrichtung");
    expect(pflegeHyg?.grundlage).not.toContain("Pflegedienstes");

    expect(s34aBranche("werk_objektschutz")).toBe(true);
    const wosQuals = qualifikationenFuer("werk_objektschutz");
    const sichQuals = qualifikationenFuer("sicherheit");
    expect(new Set(wosQuals.map((q) => q.id)).size).toBe(wosQuals.length);
    expect(new Set(wosQuals.map((q) => q.kurz)).size).toBe(wosQuals.length);
    const wos34a = wosQuals.filter((q) => q.s34a);
    const sich34a = sichQuals.filter((q) => q.s34a);
    expect(wos34a).toHaveLength(5);
    expect(sich34a).toHaveLength(5);
    const sichMap = new Map(sich34a.map((q) => [q.s34a, q]));
    for (const q of wos34a) {
      expect(q, `§ 34a ${q.s34a}`).toEqual(sichMap.get(q.s34a));
    }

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
      if (id === "ambulante_pflege") {
        expect(m.einstellungen.quote).toBeNull();
      }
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
