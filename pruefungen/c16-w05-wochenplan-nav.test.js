/* ==========================================================================
   W-C05 & W-C06 — Synchronisierte Monats-/Wochennavigation & ruhige Werkzeugleiste

   Geprüft:
     - W-C05:
       - ISO-Montagsanker (`wochenAnkerFuerMonat`), 7-Tage-Fenster (`wochenTage`),
         eindeutiger Datumsbereich (`wochenBereichText`, inkl. Monats-/Jahreswechsel).
       - `Wochenliste`: `Vorige Woche`, `Nächste Woche`, `Heute` (nie deaktiviert),
         sichtbarer Bereich inkl. KW, `aria-current="date"` auf heute, `aria-live="polite"`.
       - `Monatsplan` ↔ `Wochenliste` ↔ `Zeitwahl` (synchronisierter Wochenanker +
         Jahreswechsel `2026-12` → `2027-01`, `Heute`-Reset auch im aktuellen Monat,
         Monatsgrenz-Übergang ohne fehlende Besetzungsdaten).
       - `Zeitwahl`: `heuteAktiv`, `label`, `title`, rückwärtskompatibel.
     - W-C06:
       - `Monatskennzahlen`: kritische Werte (Besetzung/Unterbesetzungen, Prüfung/Verstöße)
         sofort sichtbar; sekundäre KPIs (Auslastung & Änderungen im Monat) einklappbar in
         `<details class="mk-sekundaer">` mit allen Labels & ARIA-Rollen.
       - `Monatsplan`: Freigabestatus, Verstöße/Unterbesetzungen, Planungsassistent,
         Tastaturkürzel und Standortwahl direkt erreichbar; seltene Aktionen
         (Aushang, Plan als CSV, Mehrfach ändern, Einrichtung) sauber unter „Weitere Aktionen“.
       - `TabletMonatsplanWerkzeugleiste`: `wocheModus` mit `Vorige Woche` / `Nächste Woche`
         und gruppierter Darstellung (Zoom + Dichte).
       - Keine Datenmutationen an `mandant`, keine CSS-Übergänge.
   ========================================================================== */
import { describe, it, expect, beforeAll, afterAll, vi } from "vitest";
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";

const HEUTE = "2026-12-29"; // Dienstag in KW 53 (28.12.2026 – 03.01.2027)
let F, MP, WL, MK, GA, TW;

beforeAll(async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date(`${HEUTE}T10:00:00Z`));
  F = await import("../src/lib/fachlogik.js");
  MP = await import("../src/ansichten/monatsplan.jsx");
  WL = await import("../src/ansichten/wochenliste.jsx");
  MK = await import("../src/komponenten/monatskopf.jsx");
  GA = await import("../src/gestalt/ansichten.jsx");
  TW = await import("../src/tablet/TabletMonatsplanWerkzeugleiste.jsx");
}, 120000);

afterAll(() => {
  vi.useRealTimers();
});

const lindenhof = () => F.demobestand().mandanten.find((m) => m.id === "m-lindenhof");
const sitzVon = (m, rolle = "leitung") => ({
  rolle: "kunde",
  mandant: m,
  person: m.personen.find((p) => p.rolle === rolle) || { ...m.personen[0], rolle, bereich: "ALLE" },
});
const akt = new Proxy({}, { get: () => () => undefined });

describe("W-C05: ISO-Wochenanker & Jahreswechsel-Navigation", () => {
  it("berechnet ISO-Montagsanker, 7-Tage-Woche und Datumsbereich über Monats-/Jahreswechsel", () => {
    expect(WL.wochenAnkerFuerMonat("2026-12", "2026-12-29")).toBe("2026-12-28");
    expect(WL.wochenAnkerFuerMonat("2027-01", "2026-12-29")).toBe("2026-12-28");
    expect(WL.wochenAnkerFuerMonat("2027-02", "2026-12-29")).toBe("2027-02-01");
    expect(WL.wochenAnkerFuerMonat("2026-11", "2026-12-29")).toBe("2026-10-26");
    expect(WL.wochenAnkerFuerMonat("ungueltig", "2026-12-29")).toBeNull();
    expect(WL.wochenTage("ungueltig")).toEqual([]);

    const tage = WL.wochenTage("2026-12-29");
    expect(tage).toEqual([
      "2026-12-28", "2026-12-29", "2026-12-30", "2026-12-31",
      "2027-01-01", "2027-01-02", "2027-01-03",
    ]);
    expect(WL.wochenBereichText(tage)).toBe("28.12.2026 – 03.01.2027");
  });

  it("Wochenliste zeigt exakten Datumsbereich, KW, Vorige/Nächste Woche, Heute-Knopf und aria-current auf heute", () => {
    const m = lindenhof();
    const tage = WL.wochenTage("2026-12-28");
    const bes = Object.fromEntries(tage.map((d) => [d, F.besetzung(m, d)]));
    const html = renderToStaticMarkup(h(WL.Wochenliste, {
      sitz: sitzVon(m),
      ym: "2026-12",
      oeffneTag() {},
      bes,
      lage: { tage: [] },
      stufe: true,
      wochenAnker: "2026-12-28",
      onWochenAnkerChange() {},
      onHeute() {},
    }));
    expect(html).toContain("KW 53 · 28.12.2026 – 03.01.2027");
    expect(html).toContain('aria-label="Vorige Woche"');
    expect(html).toContain('aria-label="Nächste Woche"');
    expect(html).toMatch(/Vorige Woche<\/button>/);
    expect(html).toMatch(/Nächste Woche <svg/);
    expect(html).toContain(">Heute<");
    expect(html).toContain('aria-live="polite"');
    expect(html).toContain('aria-current="date"');
    // Kein Deaktivieren am Monatsrand mehr
    expect(html).not.toMatch(/aria-label="Vorige Woche"[^>]*disabled/);
    expect(html).not.toMatch(/aria-label="Nächste Woche"[^>]*disabled/);
    expect(html).not.toMatch(/disabled[^>]*aria-label="Vorige Woche"/);
    // Jahreswechsel: 1. Januar 2027 mit Feiertag Neujahr enthalten
    expect(html).toContain("Neujahr");
  });

  it("Monatsplan im Wochenmodus (schmal) synchronisiert Monatsübergang inkl. Besetzungsdaten ohne Mutation", () => {
    const m = lindenhof();
    const vorher = JSON.stringify(m);
    const html = renderToStaticMarkup(h(MP.Monatsplan, {
      sitz: sitzVon(m),
      ym: "2026-12",
      setYm() {},
      oeffneTag() {},
      akt,
      schmal: true,
    }));
    expect(html).toContain("28.12.2026 – 03.01.2027");
    expect(html).toContain("KW 53");
    expect(html).toContain('aria-label="Zeitraum wechseln"');
    expect(html).toContain('aria-label="Vorige Woche"');
    expect(html).toContain('aria-label="Nächste Woche"');
    expect(html).toContain('aria-current="date"');
    expect(JSON.stringify(m)).toBe(vorher);
  });

  it("Zeitwahl nimmt Vorige/Nächste Woche, Heute und Datumsbereich über bestehende Schnittstelle an", () => {
    const html = renderToStaticMarkup(h(GA.Zeitwahl, {
      onZurueck() {},
      onWeiter() {},
      onHeute() {},
      zurueck: "Vorige Woche",
      weiter: "Nächste Woche",
      mitte: "28.12.2026 – 03.01.2027",
    }));
    expect(html).toContain('aria-label="Zeitraum wechseln"');
    expect(html).toContain('aria-label="Vorige Woche"');
    expect(html).toContain('aria-label="Nächste Woche"');
    expect(html).toContain(">Heute<");
    expect(html).toContain("28.12.2026 – 03.01.2027");
  });

  it("Monatsplan nutzt kontrollierten Wochenanker & Heute-Reset auch im aktuellen Monat (Quelltextvertrag)", async () => {
    const { readFileSync } = await import("node:fs");
    const mp = readFileSync(new URL("../src/ansichten/monatsplan.jsx", import.meta.url), "utf8");
    expect(mp).toContain("setWochenAnker(montag(d0));");
    expect(mp).toContain("setHeuteSignal((s) => s + 1);");
    expect(mp).toContain("wochenAnker={wochenAnker}");
    expect(mp).toContain("onWochenAnkerChange={setzeWochenAnker}");
    expect(mp).toContain("onHeute={geheZuHeute}");
    expect(mp).toContain("heuteSignal={heuteSignal}");
    // Keine Übergänge / Animationen für hochfrequenten Wechsel
    expect(mp).not.toMatch(/transition\s*:/);
    const wl = readFileSync(new URL("../src/ansichten/wochenliste.jsx", import.meta.url), "utf8");
    expect(wl).not.toMatch(/transition\s*:/);
  });

  it("Wochenliste im Monatswechsel zeigt bei gesteuertem Anker außerhalb des Monats genau diese 7 Tage", () => {
    const m = lindenhof();
    const bes = Object.fromEntries(WL.wochenTage("2027-01-04").map((d) => [d, F.besetzung(m, d)]));
    const html = renderToStaticMarkup(h(WL.Wochenliste, {
      sitz: sitzVon(m),
      ym: "2026-12",
      oeffneTag() {},
      bes,
      lage: { tage: [] },
      stufe: true,
      wochenAnker: "2027-01-04",
      onWochenAnkerChange() {},
    }));
    expect(html).toContain("KW 1 · 04.01.2027 – 10.01.2027");
    expect(html).not.toContain('aria-current="date"');
  });
});

describe("W-C06: Grid-Priorität, kompakte Kennzahlen & ruhige Werkzeugleisten", () => {
  it("Monatskennzahlen hält kritische Kacheln oben sichtbar und klappt sekundäre KPIs ein", () => {
    const m = lindenhof();
    const sitz = sitzVon(m);
    const ym = "2026-12";
    const tage = Array.from({ length: 31 }, (_, i) => `${ym}-${String(i + 1).padStart(2, "0")}`);
    const bes = Object.fromEntries(tage.map((d) => [d, F.besetzung(m, d)]));
    const ta = F.teamAuslastung(m, ym, tage[0]);
    const html = renderToStaticMarkup(h(MK.Monatskennzahlen, { sitz, ym, tage, bes, ta }));

    const sekIdx = html.indexOf('<details class="mk-sekundaer"');
    expect(sekIdx).toBeGreaterThan(0);
    // Primäre KPIs stehen VOR <details class="mk-sekundaer">
    const primaer = html.slice(0, sekIdx);
    const sekundaer = html.slice(sekIdx);
    expect(primaer).toContain('aria-label="Tage voll besetzt"');
    expect(primaer).toContain('aria-label="Prüfung"');
    expect(sekundaer).toContain("Weitere Kennzahlen");
    expect(sekundaer).toContain('aria-label="Auslastung"');
    expect(sekundaer).toContain('aria-label="Änderungen im Monat"');
  });

  it("Monatsplan zeigt Freigabestatus, Planungsassistent, Tastaturkürzel & Standortwahl direkt; seltene Aktionen in „Weitere Aktionen“", async () => {
    const m = lindenhof();
    const html = renderToStaticMarkup(h(MP.Monatsplan, {
      sitz: sitzVon(m),
      ym: "2026-12",
      setYm() {},
      oeffneTag() {},
      akt,
      schmal: false,
    }));
    expect(html).toContain('class="mp-status-zeile"');
    expect(html).toContain("Kennzahlen, Freigabe &amp; Standorte");
    expect(html).toContain("Planungsassistent");
    expect(html).toContain("Tastaturkürzel");
    expect(html).toContain("Weitere Aktionen");
    expect(html).not.toContain("Pfeiltasten:");
    // Seltene Aktionen und Tastaturkürzel liegen in bedingt gerenderten Panels (nicht in geschlossenen <details>)
    const aktIdx = html.indexOf('class="mp-aktionen"');
    expect(aktIdx).toBeGreaterThan(-1);
    expect(html).toContain('aria-expanded="false" aria-controls="mp-aktionen-panel"');
    expect(html).not.toContain('role="group" aria-label="Weitere Aktionen"');
    const mp = (await import("node:fs")).readFileSync(new URL("../src/ansichten/monatsplan.jsx", import.meta.url), "utf8");
    expect(mp).toContain('aria-label="Tastaturkürzel im Monatsplan"');
    expect(mp).toContain("Pfeiltasten:");
    const grpIdx = mp.indexOf('aria-label="Weitere Aktionen"');
    const grpEnde = mp.indexOf("</div>", grpIdx);
    const aktBlock = mp.slice(grpIdx, grpEnde);
    expect(aktBlock).toContain("Aushang");
    expect(aktBlock).toContain("Plan als CSV");
    expect(aktBlock).toContain("Mehrfach ändern");
    expect(aktBlock).toContain("Einrichtung");
    // Planungsassistent bleibt direkt außerhalb von „Weitere Aktionen“
    expect(aktBlock).not.toContain("Planungsassistent");
    // Alle 31 Tage bleiben unverändert im Grid
    expect((html.match(/aria-label="Tag · /g) || []).length).toBe(31);
  });

  it("TabletMonatsplanWerkzeugleiste unterstützt wocheModus und ruhige Darstellungsgruppe", () => {
    const html = renderToStaticMarkup(h(TW.TabletMonatsplanWerkzeugleiste, {
      wocheModus: true,
      monatLabel: "28.12.2026 – 03.01.2027",
      onVorherigerMonat() {},
      onNaechsterMonat() {},
      onHeute() {},
      zoom: 1,
      dichte: "kompakt",
    }));
    expect(html).toContain('aria-label="Wochenwechsel"');
    expect(html).toContain('aria-label="Vorige Woche"');
    expect(html).toContain('aria-label="Nächste Woche"');
    expect(html).toContain('aria-label="Darstellung"');
    expect(html).toContain("28.12.2026 – 03.01.2027");
  });
});
