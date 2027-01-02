/* ==========================================================================
   PR #929 (C2 Abrechnung UI) — Prüfungen für:
   1. JD160-02: 390px-Umbruchregeln für .c15-abr-kopf-gruppe & Versand-Pill
   2. W-R18:    laufMonat-Sync auf standardMonat-Änderungen (bis manuell editiert)
   3. W-R15:    rechnungenAuswahl inkl. bezahlter & offener Rechnungen mit Status
   4. W-R16:    Mahnstopp setzen/aufheben (POST /api/abrechnung/mahnwesen) &
                weiterhin strikt gesperrter Live-Mahnversand
   Ausschließlich synthetische Daten.
   ========================================================================== */
import { describe, it, expect, vi, afterEach } from "vitest";
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import {
  RechnungslaufArchivPanel,
  AUTO_RECHNUNGSVERSAND_LIVE_FREIGEGEBEN,
} from "../src/komponenten/abrechnung/rechnungslauf-archiv-panel.jsx";
import {
  OffenePostenExportPanel,
  ABRECHNUNG_SCHALTER_STANDARD,
  postenAusApiNormalisieren,
} from "../src/komponenten/abrechnung/offene-posten-export-panel.jsx";

const WURZEL = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const lies = (rel) => readFileSync(path.join(WURZEL, rel), "utf8");

function erzeugeHooksTreiber() {
  const states = [];
  const effects = [];
  let cursor = 0;
  let effectCursor = 0;

  const reactMock = {
    createElement: h,
    isValidElement: (x) => Boolean(x && typeof x === "object" && "$$typeof" in x),
    cloneElement: (el, props) => ({ ...el, props: { ...el.props, ...props } }),
    useId: () => "pr929-id",
    useRef: (init) => {
      const idx = cursor;
      cursor += 1;
      if (!(idx in states)) states[idx] = { current: init };
      return states[idx];
    },
    useState: (init) => {
      const idx = cursor;
      cursor += 1;
      if (!(idx in states)) states[idx] = typeof init === "function" ? init() : init;
      const setState = (wert) => {
        states[idx] = typeof wert === "function" ? wert(states[idx]) : wert;
      };
      return [states[idx], setState];
    },
    useCallback: (fn) => fn,
    useEffect: (fn, deps) => {
      const idx = effectCursor;
      effectCursor += 1;
      const alt = effects[idx];
      const geaendert = !alt
        || !Array.isArray(deps)
        || !Array.isArray(alt.deps)
        || deps.length !== alt.deps.length
        || deps.some((d, i) => !Object.is(d, alt.deps[i]));
      if (geaendert) effects[idx] = { fn, deps, pending: true };
    },
  };

  const render = (Komponente, props) => {
    cursor = 0;
    effectCursor = 0;
    const baum = Komponente(props);
    for (const eff of effects) {
      if (eff && eff.pending) {
        eff.pending = false;
        eff.fn();
      }
    }
    return baum;
  };

  return { reactMock, render };
}

function findeAlleElemente(knoten, praedikat, ergebnis = []) {
  if (!knoten || typeof knoten !== "object") return ergebnis;
  if (Array.isArray(knoten)) {
    for (const k of knoten) findeAlleElemente(k, praedikat, ergebnis);
    return ergebnis;
  }
  if (praedikat(knoten)) ergebnis.push(knoten);
  if (knoten.props && knoten.props.children) {
    findeAlleElemente(knoten.props.children, praedikat, ergebnis);
  }
  return ergebnis;
}

function textInhalt(knoten) {
  if (knoten === null || knoten === undefined || typeof knoten === "boolean") return "";
  if (typeof knoten === "string" || typeof knoten === "number") return String(knoten);
  if (Array.isArray(knoten)) return knoten.map(textInhalt).join("");
  if (typeof knoten === "object" && knoten.props && knoten.props.children !== undefined) {
    return textInhalt(knoten.props.children);
  }
  return "";
}

afterEach(() => {
  vi.doUnmock("react");
  vi.resetModules();
  vi.unstubAllGlobals();
});

describe("PR #929 JD160-02: 390px-Umbruch & Crystal-1.5-Hygiene", () => {
  it("erzwingt Umbruch für .c15-abr-kopf-gruppe und Pills darin ohne Farb-/Radius-Literale", () => {
    const css = lies("src/crystal15/abrechnung-modul.css");
    const bereinigt = css.replace(/\/\*[\s\S]*?\*\//g, "");

    expect(bereinigt).toMatch(/\.c15-abr-kopf-gruppe[\s\S]*?max-width:\s*100%/);
    expect(bereinigt).toMatch(/\.c15-abr-kopf-gruppe[\s\S]*?min-width:\s*0/);
    expect(bereinigt).toMatch(/\.c15-abr-kopf-gruppe[\s\S]*?box-sizing:\s*border-box/);
    expect(bereinigt).toMatch(/\.c15-abr-kopf-gruppe\s+\.pille[\s\S]*?max-width:\s*100%/);
    expect(bereinigt).toMatch(/\.c15-abr-kopf-gruppe\s+\.pille[\s\S]*?min-width:\s*0/);
    expect(bereinigt).toMatch(/\.c15-abr-kopf-gruppe\s+\.pille[\s\S]*?white-space:\s*normal/);
    expect(bereinigt).toMatch(/\.c15-abr-kopf-gruppe\s+\.pille[\s\S]*?overflow-wrap:\s*anywhere/);
    expect(bereinigt).toMatch(/\.c15-abr-kopf-gruppe\s+\.pille[\s\S]*?box-sizing:\s*border-box/);
    expect(bereinigt).toMatch(/\.c15-abr-bereich[\s\S]*?grid-template-columns:\s*minmax\(0,\s*1fr\)/);
    expect(bereinigt).toMatch(/@media\s*\(max-width:\s*600px\)[\s\S]*?\.c15-abr-kopf-gruppe\s+\.pille[\s\S]*?overflow-wrap:\s*anywhere/);

    // 0 Farb-Literale, 0 rohe border-radius-Literale, 0 rohe box-shadow-Literale
    expect(bereinigt).not.toMatch(/#[0-9a-fA-F]{3,8}\b|\b(?:rgb|rgba|hsl|hsla|oklch)\(/i);
    for (const m of bereinigt.matchAll(/border-radius\s*:\s*([^;]+);/gi)) {
      expect(m[1].trim(), m[0]).toMatch(/^(?:0|var\(--(?:v4|c15)-[a-z0-9-]+\))$/);
    }
    for (const m of bereinigt.matchAll(/box-shadow\s*:\s*([^;]+);/gi)) {
      expect(m[1].trim(), m[0]).toMatch(/^(?:none|var\(--(?:v4|c15)-[a-z0-9-]+\))$/);
    }
    expect(bereinigt).not.toMatch(/transition\s*:[^;]*\ball\b/i);
    expect(bereinigt).toMatch(/@media\s*\(max-width:\s*560px\),\s*\(pointer:\s*coarse\)[\s\S]*?\.c15-abr-karte\s+\.btn[\s\S]*?min-height:\s*44px/);
  });

  it("behält die exakte Versand-Sperre-Pill im Tab Dokumente innerhalb von .c15-abr-kopf-gruppe", () => {
    expect(AUTO_RECHNUNGSVERSAND_LIVE_FREIGEGEBEN).toBe(false);
    const html = renderToStaticMarkup(h(RechnungslaufArchivPanel, {
      demo: true,
      bereich: "archiv",
      initialDaten: { archiv: [] },
    }));
    expect(html).toMatch(
      /<div class="c15-abr-kopf-gruppe"><span class="pille [^"]*">Versand gesperrt \(AUTO_RECHNUNGSVERSAND_LIVE_FREIGEGEBEN=false\)<\/span>/,
    );
  });

  it("verletzt keine Crystal-1.5- oder Sicherheitsregeln in den geänderten JSX-Dateien", () => {
    for (const rel of [
      "src/komponenten/abrechnung/rechnungslauf-archiv-panel.jsx",
      "src/komponenten/abrechnung/offene-posten-export-panel.jsx",
    ]) {
      const code = lies(rel)
        .replace(/\/\*[\s\S]*?\*\//g, "")
        .replace(/PR\s+#\d+/g, "");
      expect(code, rel).not.toMatch(/style\s*=\s*\{\{/);
      expect(code, rel).not.toMatch(/#[0-9a-fA-F]{3,8}\b|\b(?:rgb|rgba|hsl|hsla|oklch)\(/i);
      expect(code, rel).not.toMatch(/box-shadow|boxShadow|dangerouslySetInnerHTML|innerHTML|transition\s*:\s*all/i);
      expect(code, rel).not.toMatch(/[✓✕]/);
    }
  });
});

describe("PR #929 W-R18: laufMonat-Sync auf standardMonat", () => {
  it("rendert standardMonat im SSR-Eingabefeld und enthält laufMonatManuell-Schutz", () => {
    const html = renderToStaticMarkup(h(RechnungslaufArchivPanel, {
      demo: true,
      bereich: "laeufe",
      standardMonat: "2027-01",
    }));
    expect(html).toMatch(/type="month"[^>]*value="2027-01"/);

    const src = lies("src/komponenten/abrechnung/rechnungslauf-archiv-panel.jsx");
    expect(src).toMatch(/const \[laufMonatManuell,\s*setLaufMonatManuell\]\s*=\s*useState\(false\)/);
    expect(src).toMatch(/useEffect\(\(\) => \{\s*if \(!laufMonatManuell\)/);
    expect(src).toContain("setLaufMonatManuell(true);");
  });

  it("synchronisiert laufMonat bei standardMonat-Wechsel und überschreibt manuelle Eingabe nicht", async () => {
    const treiber = erzeugeHooksTreiber();
    vi.resetModules();
    vi.doMock("react", () => ({
      default: treiber.reactMock,
      ...treiber.reactMock,
    }));
    const mod = await import("../src/komponenten/abrechnung/rechnungslauf-archiv-panel.jsx");
    const Panel = mod.RechnungslaufArchivPanel;

    const monatInput = (baum) => findeAlleElemente(
      baum,
      (el) => el && el.props && el.props.type === "month",
    )[0];

    let baum = treiber.render(Panel, { demo: true, bereich: "laeufe", standardMonat: "" });
    expect(monatInput(baum).props.value).toBe("");

    // standardMonat ändert sich vor manueller Bearbeitung -> folgt automatisch
    baum = treiber.render(Panel, { demo: true, bereich: "laeufe", standardMonat: "2027-02" });
    baum = treiber.render(Panel, { demo: true, bereich: "laeufe", standardMonat: "2027-02" });
    expect(monatInput(baum).props.value).toBe("2027-02");

    // Nutzerin ändert Monat manuell
    monatInput(baum).props.onChange({ target: { value: "2027-09" } });
    baum = treiber.render(Panel, { demo: true, bereich: "laeufe", standardMonat: "2027-02" });
    expect(monatInput(baum).props.value).toBe("2027-09");

    // Späterer standardMonat-Wechsel darf manuelle Auswahl nicht überschreiben
    baum = treiber.render(Panel, { demo: true, bereich: "laeufe", standardMonat: "2027-05" });
    baum = treiber.render(Panel, { demo: true, bereich: "laeufe", standardMonat: "2027-05" });
    expect(monatInput(baum).props.value).toBe("2027-09");
  });
});

describe("PR #929 W-R15 + W-R16: rechnungenAuswahl, Mahnstopp & gesperrter Live-Versand", () => {
  it("normalisiert und zeigt bezahlte und offene Rechnungen inkl. Status-Hinweis ohne Doppeln", () => {
    const norm = postenAusApiNormalisieren({
      stichtag: "2026-12-28",
      posten: [
        {
          rechnungId: "re-off-1",
          rechnungsNummer: "RE-OFF-1",
          mandantId: "m-alpha",
          faelligAm: "2026-12-10",
          tageUeberfaellig: 18,
          offenerSaldoCent: 23800,
          ursprungBruttoCent: 23800,
          ustSatzProzent: 19,
          status: "offen",
        },
        {
          rechnungId: "re-stop-2",
          rechnungsNummer: "RE-STOP-2",
          mandantId: "m-beta",
          faelligAm: "2026-12-01",
          tageUeberfaellig: 27,
          offenerSaldoCent: 11900,
          mahnstopp: true,
          mahnstoppGrund: "Kundenrückfrage offen",
          stoppGrund: "mahnstopp",
          status: "teilbezahlt",
        },
      ],
      rechnungenAuswahl: [
        {
          rechnungId: "re-bez-1",
          rechnungsNummer: "RE-BEZ-1",
          offenerSaldoCent: 0,
          bruttoCent: 11900,
          ustSatzProzent: 19,
          status: "bezahlt",
        },
      ],
    });

    expect(norm.rechnungenAuswahl.map((r) => r.id)).toEqual(["re-bez-1", "re-off-1", "re-stop-2"]);
    expect(norm.rechnungenAuswahl[0].bruttoEuro).toBe(119);
    expect(norm.rechnungenAuswahl[0].offenEuro).toBe(0);
    expect(norm.rechnungenAuswahl[0].status).toBe("bezahlt");
    expect(norm.offenePosten[1].mahnstopp).toBe(true);
    expect(norm.offenePosten[1].mahnstoppGrund).toBe("Kundenrückfrage offen");

    const html = renderToStaticMarkup(h(OffenePostenExportPanel, {
      demo: true,
      bereich: "offene-posten",
      initialDaten: {
        offenePosten: norm.offenePosten,
        rechnungenAuswahl: norm.rechnungenAuswahl,
        alterung: norm.alterung,
      },
    }));

    expect(html).toContain("RE-BEZ-1 (119,00\u00a0€ · bezahlt)");
    expect(html).toContain("RE-OFF-1 (238,00\u00a0€ · offen)");
    expect(html).toContain("RE-STOP-2 (119,00\u00a0€ · teilbezahlt)");
    expect(html).toContain("Mahnstopp aktiv");
    expect(html).toContain("Mahnstopp-Grund: Kundenrückfrage offen");
    expect(html).toContain("Mahnstopp setzen");
    expect(html).toContain("Mahnstopp aufheben");
    expect(html).toMatch(/<button[^>]*disabled=""[^>]*>Mahnstopp setzen<\/button>/);
    expect(html).toMatch(/<button[^>]*disabled=""[^>]*>Mahnstopp aufheben<\/button>/);
    expect(ABRECHNUNG_SCHALTER_STANDARD.AUTO_MAHNUNG_LIVE_FREIGEGEBEN).toBe(false);
    expect(html).toMatch(/<button[^>]*disabled=""[^>]*>Live-Mahnversand gesperrt<\/button>/);
  });

  it("führt Deduplizierung auch im offenePosten-Zweig durch und leitet bezahlt/offen aus offenEuro ab", () => {
    const norm = postenAusApiNormalisieren({
      offenePosten: [
        { id: "re-1", rechnungsNummer: "RE-1", offenEuro: 50, mahnstopp: false },
      ],
      rechnungenAuswahl: [
        { id: "re-2", rechnungsNummer: "RE-2", offenEuro: 0, bruttoEuro: 80 },
        { id: "re-1", rechnungsNummer: "RE-1", offenEuro: 50 },
      ],
    });
    expect(norm.rechnungenAuswahl.map((r) => r.id)).toEqual(["re-2", "re-1"]);
    expect(norm.rechnungenAuswahl[0].status).toBe("bezahlt");
    expect(norm.rechnungenAuswahl[1].status).toBe("offen");
  });

  it("sendet POST /api/abrechnung/mahnwesen mit mahnstopp / mahnstopp_aufheben und prüft Mindestgrund", async () => {
    const fetchSpy = vi.fn(async () => ({
      ok: true,
      json: async () => ({ ok: true, daten: { ok: true } }),
    }));
    vi.stubGlobal("fetch", fetchSpy);

    const treiber = erzeugeHooksTreiber();
    vi.resetModules();
    vi.doMock("react", () => ({
      default: treiber.reactMock,
      ...treiber.reactMock,
    }));
    const mod = await import("../src/komponenten/abrechnung/offene-posten-export-panel.jsx");
    const Panel = mod.OffenePostenExportPanel;

    const props = {
      demo: false,
      bereich: "offene-posten",
      initialDaten: {
        alterung: [],
        offenePosten: [
          { id: "re-off", rechnungsNummer: "RE-OFF", kunde: "K1", offenEuro: 100, mahnstopp: false },
          { id: "re-ms", rechnungsNummer: "RE-MS", kunde: "K2", offenEuro: 200, mahnstopp: true, mahnstoppGrund: "Altgrund" },
        ],
      },
    };

    const findeBtn = (baum, label) => findeAlleElemente(
      baum,
      (el) => el && el.props && textInhalt(el.props.children) === label && typeof el.props.onClick === "function",
    )[0];
    const findeGrundInput = (baum, platzhalter) => findeAlleElemente(
      baum,
      (el) => el && el.props && el.props.placeholder === platzhalter && typeof el.props.onChange === "function",
    );
    const findeZfa = (baum) => findeAlleElemente(
      baum,
      (el) => el && el.props && el.props.placeholder === "6-stelliger Code" && typeof el.props.onChange === "function",
    )[0];

    let baum = treiber.render(Panel, props);
    // Live-Mahnversand bleibt auch außerhalb Demo strikt disabled
    const liveBtn = findeAlleElemente(
      baum,
      (el) => el && el.props && textInhalt(el.props.children) === "Live-Mahnversand gesperrt",
    )[0];
    expect(liveBtn.props.disabled).toBe(true);

    // Zu kurzer Grund -> kein Fetch, Fehlermeldung im DOM-Baum
    findeGrundInput(baum, "z. B. Kundenrückfrage offen")[0].props.onChange({ target: { value: "ab" } });
    baum = treiber.render(Panel, props);
    await findeBtn(baum, "Mahnstopp setzen").props.onClick();
    baum = treiber.render(Panel, props);
    expect(fetchSpy).not.toHaveBeenCalled();
    expect(textInhalt(baum)).toContain("mindestens 3 Zeichen");

    // Gültiger Grund + 2FA -> POST mahnstopp
    findeGrundInput(baum, "z. B. Kundenrückfrage offen")[0].props.onChange({ target: { value: "Rückfrage läuft" } });
    findeZfa(baum).props.onChange({ target: { value: "123456" } });
    baum = treiber.render(Panel, props);
    await findeBtn(baum, "Mahnstopp setzen").props.onClick();
    expect(fetchSpy).toHaveBeenCalledTimes(1);
    const [url1, opt1] = fetchSpy.mock.calls[0];
    expect(url1).toBe("/api/abrechnung/mahnwesen");
    expect(opt1.method).toBe("POST");
    expect(opt1.credentials).toBe("same-origin");
    expect(JSON.parse(opt1.body)).toEqual({
      aktion: "mahnstopp",
      rechnungId: "re-off",
      grund: "Rückfrage läuft",
      zweifaktorCode: "123456",
    });

    // Mahnstopp aufheben -> POST mahnstopp_aufheben
    baum = treiber.render(Panel, props);
    findeGrundInput(baum, "z. B. Kundenrückfrage offen")[1].props.onChange({ target: { value: "Klärung abgeschlossen" } });
    baum = treiber.render(Panel, props);
    await findeBtn(baum, "Mahnstopp aufheben").props.onClick();
    expect(fetchSpy).toHaveBeenCalledTimes(2);
    const [url2, opt2] = fetchSpy.mock.calls[1];
    expect(url2).toBe("/api/abrechnung/mahnwesen");
    expect(opt2.method).toBe("POST");
    expect(opt2.credentials).toBe("same-origin");
    expect(JSON.parse(opt2.body)).toEqual({
      aktion: "mahnstopp_aufheben",
      rechnungId: "re-ms",
      grund: "Klärung abgeschlossen",
    });
  });

  it("blockiert doppelten Submit in korrekturSpeichern solange laeuft === true", async () => {
    let resolveFetch;
    const fetchSpy = vi.fn(() => new Promise((resolve) => {
      resolveFetch = resolve;
    }));
    vi.stubGlobal("fetch", fetchSpy);

    const treiber = erzeugeHooksTreiber();
    vi.resetModules();
    vi.doMock("react", () => ({
      default: treiber.reactMock,
      ...treiber.reactMock,
    }));
    const mod = await import("../src/komponenten/abrechnung/offene-posten-export-panel.jsx");
    const Panel = mod.OffenePostenExportPanel;

    const props = {
      demo: false,
      bereich: "offene-posten",
      initialDaten: {
        alterung: [],
        offenePosten: [
          { id: "re-kor", rechnungsNummer: "RE-KOR-1", kunde: "K1", offenEuro: 100, mahnstopp: false },
        ],
      },
    };

    let baum = treiber.render(Panel, props);
    const rechnungsFeld = findeAlleElemente(
      baum,
      (el) => el && el.props && el.props.label === "Originalrechnung (verknüpft)",
    )[0];
    rechnungsFeld.props.children.props.onChange({ target: { value: "re-kor" } });

    const grundArea = findeAlleElemente(
      baum,
      (el) => el && el.type === "textarea" && el.props && typeof el.props.onChange === "function",
    )[0];
    grundArea.props.onChange({ target: { value: "Dokumentierter Stornogrund für Testlauf" } });

    baum = treiber.render(Panel, props);
    const form = findeAlleElemente(
      baum,
      (el) => el && el.type === "form" && el.props && typeof el.props.onSubmit === "function",
    )[0];
    const submitPromise = form.props.onSubmit({ preventDefault: vi.fn() });
    baum = treiber.render(Panel, props);

    const submitBtnWaehrend = findeAlleElemente(
      baum,
      (el) => el && el.props && el.props.type === "submit" && textInhalt(el.props.children) === "Korrekturbeleg als Entwurf anlegen",
    )[0];
    expect(submitBtnWaehrend.props.disabled).toBe(true);

    // Zweites Submit (z. B. Enter-Taste im Formular) waehrend laeuft === true darf keinen zweiten POST ausloesen.
    const formWaehrend = findeAlleElemente(
      baum,
      (el) => el && el.type === "form" && el.props && typeof el.props.onSubmit === "function",
    )[0];
    const prevent2 = vi.fn();
    await formWaehrend.props.onSubmit({ preventDefault: prevent2 });
    expect(prevent2).toHaveBeenCalledTimes(1);
    expect(fetchSpy).toHaveBeenCalledTimes(1);

    resolveFetch({
      ok: true,
      json: async () => ({ ok: true, daten: { ok: true } }),
    });
    await submitPromise;

    baum = treiber.render(Panel, props);
    const submitBtnDanach = findeAlleElemente(
      baum,
      (el) => el && el.props && el.props.type === "submit" && textInhalt(el.props.children) === "Korrekturbeleg als Entwurf anlegen",
    )[0];
    expect(submitBtnDanach.props.disabled).toBe(false);
    expect(textInhalt(baum)).toContain("Korrektur (storno) zur Rechnung re-kor als Entwurf protokolliert.");
  });
});
