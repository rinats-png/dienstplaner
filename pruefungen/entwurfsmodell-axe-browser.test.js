/* ==========================================================================
   P18-10c — axe-Probe der Entwurfsansicht mit eingeschaltetem Entwurfsmodell (W41, 2026-12-04)

   Warum hier und nicht in e2e/: ENTWURFSMODELL_AN ist eine Konstante im Code (server/lib/entwurfsmodell.mjs), kein
   Umgebungsschalter. Ein E2E-Server könnte sie nur über einen zweiten Lade-Haken umlegen; das verbietet Wächter W-1
   (pruefungen/intelligence-planer-testumgebung.test.js, ERLAUBTE_HAKEN = nur module-testfreigabe). Darum legt dieser
   Test den Schalter nur in seinem eigenen vitest-Prozess um (vi.mock, wie entwuerfe-p18-10b2/-10c), rendert die echten
   Komponenten auf dem Server (renderToStaticMarkup) mit dem globalen Stil der Anwendung (bauStyles) und lässt axe-core
   in Chromium (Playwright) darüber laufen: WCAG 2.2 AA (AXE_TAGS wie e2e/umgebung.mjs), hell und dunkel, 360 und 1280 px.

   Flächen:
     - Leitung: Monatsplan mit eingehängter EntwurfAnsicht (Differenzliste mit Konflikt, Vorschlag von CENTRIC,
       verfallener Zelle) und der leere Entwurf („Kein offener Entwurf in diesem Monat.“).
     - Beschäftigte: Meine Schichten (Freigabe-Pille „Stand vom … (Version N)“), Mein Plan (Telefon) und der
       Offline-Hinweis mit „Veröffentlichter Plan: Stand vom … (Version N).“
   Gate wie e2e/hilfen.mjs (axePruefen): kein Verstoß serious/critical; hier ohne Ausnahmeliste.

   Nicht abgedeckt (braucht Klicks im echten Client, also den Schalter im Bündel): der Prüfdialog „Veröffentlichung
   prüfen“, die Bestätigungsfrage, Fokusführung und der Zustand „läuft“ (deaktivierte Knöpfe).
   Braucht Chromium (npx playwright install chromium); kein Teil der vitest-Ketten der CI (dort gibt es kein Chromium).
   Alles synthetisch (Demo-Bestand Lindenhof).
   ========================================================================== */
import { describe, it, expect, beforeAll, afterAll, vi } from "vitest";
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { createRequire } from "node:module";
import { chromium } from "playwright";

vi.mock("../server/lib/entwurfsmodell.mjs", async (original) => ({ ...(await original()), ENTWURFSMODELL_AN: true }));

const AXE_TAGS = ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22a", "wcag22aa"];   // wie e2e/umgebung.mjs
const AXE_GATE = ["serious", "critical"];                                                 // wie e2e/umgebung.mjs
const BREITEN = [{ width: 360, height: 740 }, { width: 1280, height: 900 }];
const THEMEN = ["hell", "dunkel"];
const HEUTE = "2026-11-04";
const YM = HEUTE.slice(0, 7);
const AXE_PFAD = createRequire(import.meta.url).resolve("axe-core/axe.min.js");

let F, EM, FA, TH, A, MP, EA, MS, MO, SL, browser;
beforeAll(async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date(`${HEUTE}T10:00:00Z`));
  F = await import("../src/lib/fachlogik.js");
  EM = await import("../server/lib/entwurfsmodell.mjs");
  FA = await import("../src/farben.js");
  TH = await import("../src/ui/thema.js");
  A = await import("../src/App.jsx");
  MP = await import("../src/ansichten/monatsplan.jsx");
  EA = await import("../src/komponenten/entwurfsansicht.jsx");
  MS = await import("../src/ansichten/meineschichten.jsx");
  MO = await import("../src/ansichten/mobil.jsx");
  SL = await import("../src/ansichten/speicherlage.jsx");
  browser = await chromium.launch();
}, 180000);
afterAll(async () => {
  vi.useRealTimers();
  if (browser) await browser.close();
  if (FA && TH) { Object.assign(FA.C, FA.C_HELL); TH.dunkelSetzen(false); }
});

const lindenhof = () => F.demobestand().mandanten.find((x) => x.id === "m-lindenhof");
const markiert = (m) => ({ ...m, einstellungen: { ...(m.einstellungen || {}), entwurfsmodell: { aktiv: true, am: "2026-10-01T08:00:00Z", von: "x" } } });
const veroeffentlicht = (m) => ({ ...m, freigaben: { ...(m.freigaben || {}), [YM]: { stand: 2, zeit: "2026-11-01T08:00:00.000Z", durch: null } } });
const STAND = "Stand vom 01.11.2026, 09:00 (Version 2)";
const akt = new Proxy({}, { get: () => () => undefined });
const sitzVon = (m, rolle) => ({ rolle: "kunde", mandant: m,
  person: m.personen.find((p) => p.rolle === rolle) || { ...m.personen[0], rolle, bereich: "ALLE" } });

/** Markierter Betrieb mit veröffentlichter Version 2 und einem offenen Entwurf: eine Zelle ohne Konflikt (Vorschlag von
 *  CENTRIC), eine mit Konflikt (Basis weicht vom Veröffentlichten ab), eine verfallene (gestern). */
function mitEntwurf() {
  const m = veroeffentlicht(markiert(lindenhof()));
  const pub = EM.aufgeloesterMonat(m, YM);
  const leute = m.personen.filter((p) => p.rolle === "mitarbeiter").slice(0, 2);
  const ids = (m.dienstarten || []).map((d) => d.id);
  const anders = (w) => ids.find((x) => x !== w) || "-";
  const k1 = `${leute[0].id}|2026-11-12`, k2 = `${leute[1].id}|2026-11-13`, k3 = `${leute[0].id}|2026-11-03`;
  const v1 = typeof pub[k1] === "string" ? pub[k1] : "-", v2 = typeof pub[k2] === "string" ? pub[k2] : "-";
  const zelle = (wert, basis, herkunft) => ({ wert, basis, herkunft, am: "2026-11-03T08:00:00Z", von: "x" });
  return { ...m,
    entwurfAbweichungen: { [k1]: zelle(anders(v1), v1, "centric-vorschlag"), [k2]: zelle(anders(v2), anders(v2), "mensch"),
      [k3]: zelle(anders("-"), "-", "mensch") },
    entwuerfe: { [YM]: { status: "offen", basisVersion: 2, entwurf: "a".repeat(64), marke: "mk-1" } } };
}

const FLAECHEN = {
  "leitung-monatsplan-entwurf": (schmal) => {
    const m = mitEntwurf(); const sitz = sitzVon(m, "leitung");
    return h(MP.Monatsplan, { sitz, ym: YM, setYm() {}, oeffneTag() {}, akt, schmal,
      entwurf: h(EA.EntwurfAnsicht, { sitz, ym: YM, kontext: {} }) });
  },
  "leitung-monatsplan-entwurf-leer": (schmal) => {
    const m = veroeffentlicht(markiert(lindenhof())); const sitz = sitzVon(m, "leitung");
    return h(MP.Monatsplan, { sitz, ym: YM, setYm() {}, oeffneTag() {}, akt, schmal,
      entwurf: h(EA.EntwurfAnsicht, { sitz, ym: YM, kontext: {} }) });
  },
  "beschaeftigte-meine-schichten": () => { const m = veroeffentlicht(markiert(lindenhof())); return h(MS.MeineSchichten, { sitz: sitzVon(m, "mitarbeiter"), akt, ym: YM }); },
  "beschaeftigte-mein-plan": () => { const m = veroeffentlicht(markiert(lindenhof())); return h(MO.MPlan, { sitz: sitzVon(m, "mitarbeiter"), akt, oeffnen() {} }); },
  "beschaeftigte-offline-hinweis": () => { const m = veroeffentlicht(markiert(lindenhof())); return h(SL.Offlineleiste, { lage: { geholt: null }, m, ym: YM }); },
};
/** Was die Fläche mit Schalter zeigen muss — sonst prüfte axe den dunklen Zustand. */
const SOLL = {
  "leitung-monatsplan-entwurf": ["Entwurf · 2 Änderungen", "1 Konflikt", "1 verfallen", "Vorschlag von CENTRIC", "Meinen Entwurf behalten"],
  "leitung-monatsplan-entwurf-leer": ["Entwurf · 0 Änderungen", "Kein offener Entwurf in diesem Monat."],
  "beschaeftigte-meine-schichten": [STAND],
  "beschaeftigte-mein-plan": [STAND],
  "beschaeftigte-offline-hinweis": [`Veröffentlichter Plan: ${STAND}.`],
};

function seite(thema, flaeche, schmal) {
  const dunkel = thema === "dunkel";
  Object.assign(FA.C, dunkel ? FA.C_DUNKEL : FA.C_HELL);
  TH.dunkelSetzen(dunkel);
  try {
    const inhalt = renderToStaticMarkup(FLAECHEN[flaeche](schmal));
    return { inhalt, html: `<!doctype html><html lang="de" data-thema="${thema}" data-v4-app="" style="color-scheme:${dunkel ? "dark" : "light"}">`
      + `<head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Entwurfsmodell axe-Probe</title>`
      + `<style>${A.bauStyles()}</style></head><body style="background:${FA.C.bg};margin:0"><main id="inhalt" style="padding:12px">${inhalt}</main></body></html>` };
  } finally {
    Object.assign(FA.C, FA.C_HELL);
    TH.dunkelSetzen(false);
  }
}

describe("P18-10c: axe (WCAG 2.2 AA) mit ENTWURFSMODELL_AN, nur in diesem Testprozess", () => {
  it("Schalter nur hier an", () => { expect(EM.ENTWURFSMODELL_AN).toBe(true); });
  for (const flaeche of Object.keys(FLAECHEN)) {
    it(`${flaeche}: hell und dunkel, 360 und 1280 px ohne Verstoß serious/critical`, async () => {
      const befunde = [];
      for (const thema of THEMEN) {
        for (const vp of BREITEN) {
          const { inhalt, html } = seite(thema, flaeche, vp.width < 768);
          for (const t of SOLL[flaeche]) expect(inhalt, `${flaeche} ${thema} ${vp.width}`).toContain(t);
          const ctx = await browser.newContext({ viewport: vp, colorScheme: thema === "dunkel" ? "dark" : "light" });
          try {
            const page = await ctx.newPage();
            await page.setContent(html, { waitUntil: "load" });
            await page.addScriptTag({ path: AXE_PFAD });
            const erg = await page.evaluate((tags) => window.axe.run(document, { runOnly: { type: "tag", values: tags }, resultTypes: ["violations"] }), AXE_TAGS);
            for (const v of erg.violations) {
              if (!AXE_GATE.includes(v.impact)) continue;
              befunde.push(`${thema} ${vp.width}px ${v.id} (${v.impact}): ${v.nodes.slice(0, 3).map((n) => `${n.target.join(" ")} ${String(n.failureSummary || "").split("\n").slice(1, 2).join("").trim()}`).join(" | ")}`);
            }
          } finally { await ctx.close(); }
        }
      }
      expect(befunde).toEqual([]);
    }, 120000);
  }
});
