/* ==========================================================================
   WP-I35 — Kontingent, Preise & Zukauf (bedingt): rein lesende Vorschau & Guard
   Basis: server/lib/preise.mjs (Preisversion 2026-12-19, ohne Rückwirkung auf Altverträge).
   Alle Buchungs- und Freigabesperren bleiben unangetastet.
   ========================================================================== */
import { describe, it, expect } from "vitest";
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  PREISVERSION_1219,
  PREISVERSION_1203,
  ALTE_PREISVERSION,
  FREIGABE_STAND,
  preisversion,
} from "../server/lib/preise.mjs";
import { ZUSATZPAKET } from "../server/lib/intelligence/gateway/credits.mjs";
import { SELBSTBUCHUNG_FREIGEGEBEN } from "../server/lib/selbstbuchung.mjs";
import {
  zukaufGuard,
  intelligencePreisvorschau,
  kontingentVorschau,
  zukaufVorschauRechnen,
  ZUKAUF_SPERRGRUENDE,
} from "../src/lib/intelligence-kontingent.js";
import { IntelligenceKontingentVorschau, KONTINGENT_TEXTE } from "../src/komponenten/intelligence-kontingent.jsx";

const WURZEL = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const lies = (p) => readFileSync(path.join(WURZEL, p), "utf8");
const ZU = (datum = "2026-12-01") => ({ von: "Leitung (synthetisch)", datum });
const betrieb = (extra = {}) => ({
  id: "b1",
  tarif: "pro",
  preisversion: PREISVERSION_1219,
  preisversionZustimmungen: [],
  preisgestaltung: {
    intelligence: {
      tarif: "plus",
      ab: "2026-12",
      zustimmung: ZU("2026-11-25"),
      zusatzpakete: [{ monat: "2026-12", anzahl: 1, zustimmung: ZU("2026-12-02") }],
    },
  },
  ...extra,
});

describe("WP-I35: Sperren bleiben unangetastet (Guard fail closed)", () => {
  it("alle globalen Buchungs- und Freigabesperren stehen weiter auf aus / geplant", () => {
    expect(SELBSTBUCHUNG_FREIGEGEBEN).toBe(false);
    expect(ZUSATZPAKET.buchbar).toBe(false);
    expect(FREIGABE_STAND.intelligence).toBe("geplant");
    expect(FREIGABE_STAND.creditZusatzpaket).toBe("geplant");
    const gk = lies("server/funktionen/grosskunden.mjs");
    expect(gk).toContain("buchungAktiv: false");
    expect(gk).not.toMatch(/buchungAktiv:\s*true/);
  });

  it("zukaufGuard sperrt, sobald auch nur eine Freigabe fehlt", () => {
    expect(zukaufGuard()).toMatchObject({ erlaubt: false });
    expect(zukaufGuard().gruende).toHaveLength(4);
    expect(zukaufGuard({
      selbstbuchungFreigegeben: true,
      zusatzpaket: { buchbar: true },
      freigabe: { intelligence: "buchbar", creditZusatzpaket: "freigegeben" },
    })).toMatchObject({ erlaubt: false, gruende: [ZUKAUF_SPERRGRUENDE.freigabePaket] });
    expect(zukaufGuard({
      selbstbuchungFreigegeben: false,
      zusatzpaket: { buchbar: true },
      freigabe: { intelligence: "buchbar", creditZusatzpaket: "buchbar" },
    })).toMatchObject({ erlaubt: false, gruende: [ZUKAUF_SPERRGRUENDE.selbstbuchung] });
  });
});

describe("WP-I35: Preisvorschau aus preise.mjs (2026-12-19, keine interne Budget-Weitergabe)", () => {
  it("liest Tarife und Zusatzpaket exakt aus der Preisversion 2026-12-19", () => {
    const v = preisversion(PREISVERSION_1219);
    const pv = intelligencePreisvorschau(PREISVERSION_1219);
    expect(pv.version).toBe("2026-12-19");
    expect(pv.nurLesend).toBe(true);
    expect(pv.buchbar).toBe(false);
    expect(pv.sperre.erlaubt).toBe(false);
    expect(pv.tarife).toEqual(v.intelligence.map((t) => ({ id: t.id, name: t.name, preisNetto: t.preis, credits: t.credits })));
    expect(pv.zusatzpaket).toEqual({
      credits: 500,
      preisNetto: 15,
      verfuegbarInVersion: true,
      status: "vorbereitet",
      buchbar: false,
    });
    expect(JSON.stringify(pv)).not.toMatch(/apiBudget/i);

    const intern = intelligencePreisvorschau(PREISVERSION_1219, { mitInternBudget: true });
    expect(intern.tarife[0].apiBudgetNetto).toBe(8);
    expect(intern.zusatzpaket.apiBudgetErhoehungNetto).toBe(4);
  });
});

describe("WP-I35: Kontingentvorschau & unverbindliche Zukauf-Vorschau", () => {
  it("berechnet Verbrauch, Rest, Warnstufe 70/90/100 und Vorabanzeige ohne Zukauf-Freigabe", () => {
    const m = betrieb();
    const k = kontingentVorschau(m, "2026-12", { verbrauchtCredits: 2200, aktionCredits: 40 });
    expect(k.ok).toBe(true);
    expect(k.gebucht).toBe(true);
    expect(k.creditsGesamt).toBe(3000);
    expect(k.zusatzCredits).toBe(500);
    expect(k.restCredits).toBe(800);
    expect(k.warnstufe).toBe(70);
    expect(k.vorab).toMatchObject({ credits: 40, restNach: 760, bestaetigen: true, moeglich: true });
    expect(k.zukaufMoeglich).toBe(false);

    const kaputt = kontingentVorschau(m, "2026-12", { verbrauchtCredits: NaN });
    expect(kaputt.verbrauchtCredits).toBeNull();
    expect(kaputt.warnstufe).toBe(100);
    expect(kaputt.restCredits).toBe(0);

    expect(kontingentVorschau(m, "2026-13").ok).toBe(false);
    const ohne = kontingentVorschau({ id: "x", preisversion: PREISVERSION_1219 }, "2026-12");
    expect(ohne).toMatchObject({ ok: true, gebucht: false, zukaufMoeglich: false });
    expect(ohne.zukaufSperrgruende).toContain(ZUKAUF_SPERRGRUENDE.keinTarif);
  });

  it("zukaufVorschauRechnen nutzt preisRechnen und markiert strikt nurVorschau/nicht buchbar", () => {
    const m = betrieb();
    const z = zukaufVorschauRechnen(m, "2026-12", 2);
    expect(z).toMatchObject({
      ok: true,
      nurVorschau: true,
      buchbar: false,
      ausfuehrbar: false,
      version: "2026-12-19",
      anzahl: 2,
      creditsDazu: 1000,
      creditsDanach: 4000,
      einzelpreisNetto: 15,
      aufpreisNetto: 30,
      nichtRabattfaehig: true,
    });
    expect(z.sperre.erlaubt).toBe(false);

    expect(zukaufVorschauRechnen(m, "2026-12", 0).ok).toBe(false);
    expect(zukaufVorschauRechnen(m, "2026-12", 1.5).ok).toBe(false);
    expect(zukaufVorschauRechnen({ id: "alt", preisversion: PREISVERSION_1203 }, "2026-12", 1))
      .toMatchObject({ ok: false, grund: "version-ohne-zusatzpaket", buchbar: false, ausfuehrbar: false });
    expect(zukaufVorschauRechnen({ id: "ganz-alt", preisversion: ALTE_PREISVERSION }, "2026-12", 1))
      .toMatchObject({ ok: false, grund: "version-ohne-zusatzpaket", buchbar: false, ausfuehrbar: false });
    expect(zukaufVorschauRechnen({ id: "leer", preisversion: PREISVERSION_1219 }, "2026-12", 1))
      .toMatchObject({ ok: false, grund: "kein-tarif", buchbar: false, ausfuehrbar: false });
  });
});

describe("WP-I35: Crystal-1.5-Komponente IntelligenceKontingentVorschau", () => {
  it("rendert Kontingent, Tarife und gesperrten Zukauf-Knopf ohne Schreibweg oder Budget-Leak", () => {
    const html = renderToStaticMarkup(h(IntelligenceKontingentVorschau, {
      mandant: betrieb(),
      monat: "2026-12",
      verbrauchtCredits: 2750,
      aktionCredits: 40,
      zukaufAnzahl: 1,
    }));
    expect(html).toContain("c15f-karte c15k-karte");
    expect(html).toContain("2026-12-19");
    expect(html).toContain(KONTINGENT_TEXTE.nurVorschau);
    expect(html).toContain("Warnstufe 90 %");
    expect(html).toContain("2750 von 3000 Credits verbraucht");
    expect(html).toContain("Intelligence Plus");
    expect(html).toContain(KONTINGENT_TEXTE.zukaufKnopf);
    expect(html).toContain('disabled=""');
    expect(html).toContain('aria-disabled="true"');
    expect(html).not.toMatch(/API-Budget/i);

    const ohne = renderToStaticMarkup(h(IntelligenceKontingentVorschau, { mandant: null, monat: "2026-12" }));
    expect(ohne).toContain(KONTINGENT_TEXTE.keinTarif);
    expect(ohne).toContain("2026-12-19");
    expect(ohne).toContain('disabled=""');

    expect(renderToStaticMarkup(h(IntelligenceKontingentVorschau, { mandant: null, monat: "kaputt" }))).toBe("");
  });

  it("BE-02 (2026-12-24): Warnstufen 75/90/100 und Nachbuchungspakete (15/25/49/89/159 €) ohne API-Budget-Leak", () => {
    const pv = intelligencePreisvorschau("2026-12-24");
    expect(pv.warnstufen).toEqual([75, 90, 100]);
    expect(pv.nachbuchungen.map((n) => [n.id, n.credits, n.preisNetto, n.verfuegbarInVersion])).toEqual([
      ["zusatz_500", 500, 15, true],
      ["nach_1000", 1000, 25, true],
      ["nach_2500", 2500, 49, true],
      ["nach_5000", 5000, 89, true],
      ["nach_10000", 10000, 159, true],
    ]);
    expect(JSON.stringify(pv)).not.toMatch(/apiBudget/i);

    const k74 = kontingentVorschau({
      id: "be02", tarif: "basis", preisversion: "2026-12-24",
      preisgestaltung: { intelligence: { tarif: "intelligence", ab: "2027-01", zustimmung: ZU("2026-12-12") } },
    }, "2027-01", { verbrauchtCredits: 740 });
    expect(k74.warnstufe).toBe(0);
    const k75 = kontingentVorschau({
      id: "be02", tarif: "basis", preisversion: "2026-12-24",
      preisgestaltung: { intelligence: { tarif: "intelligence", ab: "2027-01", zustimmung: ZU("2026-12-12") } },
    }, "2027-01", { verbrauchtCredits: 750 });
    expect(k75.warnstufe).toBe(75);

    const html = renderToStaticMarkup(h(IntelligenceKontingentVorschau, {
      mandant: null, monat: "2027-01", preisversion: "2026-12-24",
    }));
    expect(html).toContain("Einmalige Nachbuchungspakete");
    expect(html).toContain("1000 Credits");
    expect(html).toContain("25,00");
    expect(html).toContain("159,00");
    expect(html).not.toMatch(/API-Budget/i);
  });

  it("Quelltext ist browserfähig, rein lesend und die CSS nutzt nur Tokens", () => {
    const lib = lies("src/lib/intelligence-kontingent.js");
    const ui = lies("src/komponenten/intelligence-kontingent.jsx");
    const css = lies("src/crystal15/intelligence-kontingent.css").replace(/\/\*[\s\S]*?\*\//g, "");
    expect(lib).not.toMatch(/from\s+["']node:/);
    expect(ui).not.toMatch(/fetch\(|XMLHttpRequest|console\.|dangerouslySetInnerHTML|onClick=/);
    expect(css).not.toMatch(/#[0-9a-f]{3,8}\b|rgba?\(|hsla?\(|color-mix\(|transition/i);
  });
});
