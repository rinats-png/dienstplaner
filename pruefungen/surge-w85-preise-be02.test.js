/* ==========================================================================
   SURGE-W85 — Live <Preise /> BE-02 (2026-12-24) P0-Fixes & W18 P3-03 in src/main.jsx

   Prüft lokal, deterministisch und ohne Netz:
     1. W62 P0-01: Specialized-Inklusanrechnung (z. B. Klinik 149,00 € mit 99,00 €
        Anrechnung in Enterprise/Corporate -> Einzelzeile 50,00 € statt 149,00 €;
        ohne Inklusivplatz volle 149,00 €; Klinik enthält Pflege ohne Doppelberechnung).
     2. W62 P0-02: Keine veralteten 2026-12-19-Grenzen (100/200/500 MA, max. 100 je
        Standort, 5 Standorte) und keine falsche Aussage „keine/ohne zusätzliche
        Standortpauschalen“; alle Grenzen und Zuschläge dynamisch aus der BE-02-SSOT
        websitePreise() (50/150/300/500 MA, 1/2/4/6 Standorte, +49 €/+29 €/+39 €).
     3. W62 P0-03: Individual-Karte sauber als „ab 1.299 € / Monat“ mit „Preis auf
        Anfrage · ab 501 aktiven MA oder 16 Planern“ und gefüllter Leistungsliste;
        bei > 500 MA oder >= 16 Planern keine null/NaN/Leerstellen-Lücken und keine
        fälschlichen Zusatzplaner-Zeilen.
     4. W62 P0-04 (+ P1-04): Standort-Zuschläge zeigen posten.menge („3 Standorte
        über dem Kontingent: 147,00 €“) statt posten.length („1 Standort“); Corporate
        nennt 3 Inklusivpakete und bietet 3 wählbare Inklusivpaket-Plätze an.
     5. W18 P3-03: BE-02-Intelligence-Tarife sauber aus SSOT (19 € / 39 € / 89 € für
        1.000 / 2.500 / 5.000 Credits) + einzige Nachbuchung (15 € je 500 Credits) +
        Freigabestand-Kennzeichnung, ohne Altpreise und ohne apiBudget-Leck.
   ========================================================================== */
import { describe, it, expect, vi, afterEach } from "vitest";
import { createElement as h } from "react";
import { AKTUELLE_PREISVERSION, PREISVERSION_BE02, websitePreise } from "../server/lib/preise.mjs";

function findeElemente(knoten, praedikat, aus = []) {
  if (!knoten || typeof knoten !== "object") return aus;
  if (Array.isArray(knoten)) {
    for (const k of knoten) findeElemente(k, praedikat, aus);
    return aus;
  }
  if (praedikat(knoten)) aus.push(knoten);
  const kinder = knoten.props && knoten.props.children;
  if (kinder !== undefined) findeElemente(kinder, praedikat, aus);
  return aus;
}

function textAusKnoten(knoten) {
  if (knoten == null || typeof knoten === "boolean") return "";
  if (typeof knoten === "string" || typeof knoten === "number") return String(knoten);
  if (Array.isArray(knoten)) return knoten.map(textAusKnoten).join("");
  if (typeof knoten === "object" && knoten.props) return textAusKnoten(knoten.props.children);
  return "";
}

const klartext = (html) => html
  .replace(/<[^>]+>/g, " ")
  .replace(/&amp;/g, "&")
  .replace(/&quot;/g, "\"")
  .replace(/\s+/g, " ")
  .trim();

afterEach(() => {
  vi.doUnmock("react");
  vi.doUnmock("react-dom/client");
  vi.doUnmock("../src/App.jsx");
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  vi.resetModules();
});

/** Lädt src/main.jsx im isolierten Minimal-DOM und öffnet die <Preise />-Ansicht. */
async function oeffnePreiseAnsicht() {
  let wurzelBaum = null;
  vi.doMock("react-dom/client", () => ({
    createRoot: () => ({
      render: (el) => { wurzelBaum = el; },
    }),
  }));
  vi.doMock("../src/App.jsx", () => ({
    default: () => h("div", null, "App"),
  }));

  const zustaende = [];
  const effekte = [];
  let slot = 0;
  let fangen = false;

  vi.doMock("react", async (original) => {
    const echt = await original();
    const useState = (init) => {
      if (!fangen) return echt.useState(init);
      const idx = slot++;
      if (!(idx in zustaende)) zustaende[idx] = typeof init === "function" ? init() : init;
      const setze = (neu) => {
        zustaende[idx] = typeof neu === "function" ? neu(zustaende[idx]) : neu;
      };
      return [zustaende[idx], setze];
    };
    const useRef = (init) => {
      if (!fangen) return echt.useRef(init);
      const idx = slot++;
      if (!(idx in zustaende)) zustaende[idx] = { current: init };
      return zustaende[idx];
    };
    const useEffect = (fn, deps) => {
      if (!fangen) return echt.useEffect(fn, deps);
      effekte.push(fn);
    };
    const useSyncExternalStore = (sub, lesen) => {
      if (!fangen) return echt.useSyncExternalStore(sub, lesen);
      return lesen();
    };
    const ersatz = { ...echt, useState, useRef, useEffect, useSyncExternalStore };
    return { ...ersatz, default: ersatz };
  });

  const speicherMap = new Map();
  const webStorage = {
    getItem: (k) => (speicherMap.has(k) ? speicherMap.get(k) : null),
    setItem: (k, v) => { speicherMap.set(k, String(v)); },
    removeItem: (k) => { speicherMap.delete(k); },
  };
  const doc = {
    documentElement: {
      dataset: {},
      setAttribute(k, v) { this[k] = v; },
      removeAttribute(k) { delete this[k]; },
      getAttribute(k) { return this[k] ?? null; },
      classList: { add() {}, remove() {}, toggle() {}, contains: () => false },
    },
    head: { appendChild() {}, querySelector: () => null },
    body: { id: "BODY" },
    activeElement: null,
    fonts: { ready: Promise.resolve() },
    getElementById: (id) => (id === "root" ? { id: "root" } : null),
    querySelector: () => null,
    createElement: (tag) => ({ tagName: tag.toUpperCase(), setAttribute() {}, remove() {}, style: {} }),
    addEventListener() {},
    removeEventListener() {},
  };
  const win = {
    location: { pathname: "/", search: "", hash: "", origin: "https://app.centric-dienstplanung.de" },
    history: { replaceState() {} },
    matchMedia: () => ({ matches: false, addEventListener() {}, removeEventListener() {} }),
    addEventListener() {},
    removeEventListener() {},
  };

  vi.stubGlobal("sessionStorage", webStorage);
  vi.stubGlobal("localStorage", webStorage);
  vi.stubGlobal("document", doc);
  vi.stubGlobal("window", win);
  vi.stubGlobal("navigator", {});
  vi.stubGlobal("fetch", vi.fn(async (url) => {
    const pfad = String(url);
    if (pfad.includes("/api/demos")) {
      return new Response(JSON.stringify({
        demos: [{ id: "d1", rolle: "leitung", gruppe: "PFLEGE" }],
      }), { status: 200, headers: { "content-type": "application/json" } });
    }
    if (pfad.includes("/starten/modus")) {
      return new Response(JSON.stringify({ fehler: "geschlossen" }), { status: 403 });
    }
    return new Response(JSON.stringify({ registrierung: false }), { status: 200 });
  }));

  const { renderToStaticMarkup: ssr } = await import("react-dom/server");
  await import("../src/main.jsx");

  const einstiegEl = wurzelBaum && wurzelBaum.props ? wurzelBaum.props.children : wurzelBaum;
  const EinstiegFn = einstiegEl.type;

  const zeichneEinstieg = () => {
    slot = 0;
    effekte.length = 0;
    fangen = true;
    let baum;
    try {
      baum = EinstiegFn({});
    } finally {
      fangen = false;
    }
    for (const ef of [...effekte]) ef();
    return baum;
  };

  zeichneEinstieg();
  await Promise.resolve();
  await Promise.resolve();
  await Promise.resolve();
  const startBaum = zeichneEinstieg();
  const preiseKnopf = findeElemente(startBaum, (el) => el.type === "button" && textAusKnoten(el).includes("Was kostet das?"))[0];
  expect(preiseKnopf).toBeTruthy();

  /* Nach Öffnen von <Preise /> eine eigene Zustandsbank für Preise führen, damit Haken-Indizes stabil bleiben. */
  preiseKnopf.props.onClick({ currentTarget: null });
  const wrapperBaum = zeichneEinstieg();
  const preiseEl = findeElemente(wrapperBaum, (el) => typeof el.type === "function" && el.type.name === "Preise")[0];
  expect(preiseEl).toBeTruthy();
  const PreiseFn = preiseEl.type;
  const preiseProps = preiseEl.props;

  zustaende.length = 0;
  const zeichne = () => {
    slot = 0;
    effekte.length = 0;
    fangen = true;
    let baum;
    try {
      baum = PreiseFn(preiseProps);
    } finally {
      fangen = false;
    }
    for (const ef of [...effekte]) ef();
    const html = ssr(baum);
    return { baum, html, text: klartext(html) };
  };

  const reglerSetzen = (baum, beschriftung, wert) => {
    const r = findeElemente(baum, (el) => typeof el.type === "function" && el.props && el.props.beschriftung === beschriftung)[0];
    expect(r, `Ringregler ${beschriftung}`).toBeTruthy();
    r.props.onChange(wert);
  };

  const paketUmschalten = (baum, paketName) => {
    const label = findeElemente(baum, (el) => el.type === "label" && textAusKnoten(el).includes(paketName))[0];
    expect(label, `Paket-Label ${paketName}`).toBeTruthy();
    const cb = findeElemente(label, (el) => el.type === "input" && el.props.type === "checkbox")[0];
    expect(cb, `Checkbox ${paketName}`).toBeTruthy();
    cb.props.onChange({});
  };

  return { zeichne, reglerSetzen, paketUmschalten };
}

describe("SURGE-W85 (1): W62 P0-01 — Specialized-Branchenpakete (Klinik 149 € -> 50 € nach 99 € Anrechnung)", () => {
  it("zeigt in Enterprise (599 €) bei Wahl von Klinik den angerechneten Restbetrag 50,00 € (Summe 649,00 €) und ohne Doppelberechnung von Pflege", async () => {
    const { zeichne, reglerSetzen, paketUmschalten } = await oeffnePreiseAnsicht();
    let stand = zeichne();

    // 200 aktive MA (1 Standort à 200) -> Enterprise (599 €)
    reglerSetzen(stand.baum, "Personen je Standort", 200);
    stand = zeichne();
    expect(stand.text).toContain("Grundgebühr Enterprise 599,00 €");

    // Klinik (149 €, Specialized, 99 € Inklusivanrechnung) aktivieren -> Zeile 50,00 €, Summe 649,00 €
    paketUmschalten(stand.baum, "Klinik");
    stand = zeichne();
    expect(stand.text).toContain("Branchenpaket Klinik (149,00 € abzgl. 99,00 € Inklusivanrechnung) 50,00 €");
    expect(stand.text).not.toContain("Branchenpaket Klinik 149,00 €");
    expect(stand.text).toContain("649,00 € im Monat");

    // Pflege zusätzlich aktivieren -> in Klinik ohne Doppelberechnung enthalten, Summe bleibt 649,00 €
    paketUmschalten(stand.baum, "Pflege");
    stand = zeichne();
    expect(stand.text).toContain("649,00 € im Monat");
  });

  it("zeigt für Klinik ohne freien Inklusivplatz (Basis oder explizit anderweitig belegte Plätze) volle 149,00 €", async () => {
    const { zeichne, reglerSetzen, paketUmschalten } = await oeffnePreiseAnsicht();
    let stand = zeichne();

    // Basis (25 MA, 0 Inklusivpakete) + Klinik -> 89,00 € + 149,00 € = 238,00 €
    paketUmschalten(stand.baum, "Klinik");
    stand = zeichne();
    expect(stand.text).toContain("Grundgebühr Basis 89,00 €");
    expect(stand.text).toContain("Branchenpaket Klinik 149,00 €");
    expect(stand.text).toContain("238,00 € im Monat");

    // Enterprise (200 MA, 2 Inklusivplätze) + Klinik + Sicherheitsdienst + Industrie -> explizit Sicherheitsdienst & Industrie als Inklusiv wählen
    reglerSetzen(stand.baum, "Personen je Standort", 200);
    stand = zeichne();
    paketUmschalten(stand.baum, "Sicherheitsdienst");
    stand = zeichne();
    paketUmschalten(stand.baum, "Industrie");
    stand = zeichne();

    const selects = findeElemente(stand.baum, (el) => el.type === "select");
    expect(selects).toHaveLength(2);
    selects[0].props.onChange({ target: { value: "sicherheit" } });
    stand = zeichne();
    const selects2 = findeElemente(stand.baum, (el) => el.type === "select");
    selects2[1].props.onChange({ target: { value: "industrie" } });
    stand = zeichne();

    expect(stand.text).toContain("Branchenpaket Klinik 149,00 €");
    expect(stand.text).toContain("748,00 € im Monat");
  });
});

describe("SURGE-W85 (2): W62 P0-02 — BE-02-Tarifgrenzen & Standortpauschalen aus SSOT statt 2026-12-19", () => {
  it("enthält keine veralteten 2026-12-19-Grenzen oder Standortpauschalen-Falschaussagen und spiegelt websitePreise() (2026-12-24)", async () => {
    expect(AKTUELLE_PREISVERSION).toBe(PREISVERSION_BE02);
    const W = websitePreise();
    expect(W.version).toBe("2026-12-24");

    const { zeichne } = await oeffnePreiseAnsicht();
    const { text } = zeichne();

    // Veraltete 2026-12-19-Aussagen dürfen nirgends mehr erscheinen
    for (const veraltet of [
      "ohne zusätzliche Standortpauschalen",
      "keine zusätzlichen Standortpauschalen",
      "fällt keine zusätzliche Standortpauschale an",
      "Basis bis 100",
      "Basis bis 1 Standort / 100",
      "Business bis 200",
      "max. 100 je Standort",
      "höchstens 100 MA je Standort",
      "Enterprise bis 500",
      "Enterprise bis 4 Standorte / 500",
      "5 Standorten oder 16 gezählten Planern",
    ]) {
      expect(text).not.toContain(veraltet);
    }

    // Aktuelle BE-02-Grenzen und Zuschläge aus SSOT vorhanden
    expect(text).toContain("Basis bis 50 aktive Beschäftigte (1 Standort, 2 Planer-Zugänge)");
    expect(text).toContain("Business bis 150 aktive Beschäftigte (2 Standorte, 3 Planer-Zugänge)");
    expect(text).toContain("Enterprise bis 300 aktive Beschäftigte (4 Standorte, 6 Planer-Zugänge, 2 Inklusivpakete)");
    expect(text).toContain("Corporate bis 500 aktive Beschäftigte (6 Standorte, 10 Planer-Zugänge, 3 Inklusivpakete)");
    expect(text).toContain(`+${W.zusatzStandort.preis} €`);
    expect(text).toContain(`+${W.zusatzPlaner.preis} €`);
    expect(text).toContain(`+${W.zusatzBetriebsleiter.preis} €`);
    expect(text).toContain(`Ab ${W.individuellAb.aktiveMitarbeiter} aktiven Beschäftigten oder ${W.individuellAb.planer} gezählten Planern gilt Individual (ab 1.299 € / Monat, Preis auf Anfrage).`);
  });
});

describe("SURGE-W85 (3): W62 P0-03 — Individual sauber als „ab 1.299 €“ ohne null-/NaN-Lücken", () => {
  it("rendert die Individual-Stufenkarte mit „ab 1.299 € / Monat“, Anfrage-Hinweis und Leistungszeilen ohne null-Slots", async () => {
    const { zeichne, reglerSetzen } = await oeffnePreiseAnsicht();
    let stand = zeichne();

    expect(stand.text).toContain("Individual ab 1.299 € / Monat");
    expect(stand.text).toContain("Preis auf Anfrage · ab 501 aktiven MA oder 16 Planern");
    expect(stand.text).toContain("Alles aus Corporate");
    expect(stand.text).not.toContain("1299 € / Monat");
    expect(stand.html).not.toMatch(/\bnull\b|\bundefined\b|\bNaN\b/);
    expect(stand.html).not.toMatch(/ {2,}Planer-Zug|,\s+Standorte inklusive/);

    // Wechsel auf > 500 aktive Beschäftigte (2 Standorte à 260 = 520 MA) -> Individual aktiv
    reglerSetzen(stand.baum, "Standorte", 2);
    stand = zeichne();
    reglerSetzen(stand.baum, "Personen je Standort", 260);
    stand = zeichne();

    expect(stand.text).toContain("Grundgebühr Individual (auf Anfrage) ab 1.299,00 €");
    expect(stand.text).toContain("Sprich uns an");
    expect(stand.text).toContain("Individual (ab 1.299 € / Monat, Preis auf Anfrage): Planer-Zugänge, Standorte und Branchenpakete werden individuell vereinbart.");
    expect(stand.text).not.toContain("1 zusätzlicher Planer");
    expect(stand.text).not.toContain("Individual enthält");
    expect(stand.html).not.toMatch(/\bnull\b|\bundefined\b|\bNaN\b/);

    // Gegenprobe über Planer-Schwelle (16 Planer bei nur 25 MA) -> ebenfalls Individual ohne null-Lücken
    reglerSetzen(stand.baum, "Standorte", 1);
    stand = zeichne();
    reglerSetzen(stand.baum, "Personen je Standort", 25);
    stand = zeichne();
    reglerSetzen(stand.baum, "Planer-Zugänge", 16);
    stand = zeichne();

    expect(stand.text).toContain("Grundgebühr Individual (auf Anfrage) ab 1.299,00 €");
    expect(stand.text).toContain("Sprich uns an");
    expect(stand.text).not.toContain("16 zusätzliche Planer");
    expect(stand.html).not.toMatch(/\bnull\b|\bundefined\b|\bNaN\b/);
  });
});

describe("SURGE-W85 (4): W62 P0-04 (+ P1-04) — Standort-Zuschläge mit posten.menge & Corporate 3 Inklusivpakete", () => {
  it("zeigt bei 4 Standorten in Basis „3 Standorte über dem Kontingent: 147,00 €“ statt „1 Standort“ und bei 2 Standorten „1 Standort: 49,00 €“", async () => {
    const { zeichne, reglerSetzen } = await oeffnePreiseAnsicht();
    let stand = zeichne();

    // 4 Standorte à 10 Personen = 40 MA -> Basis (1 Standort inklusive -> 3 Zusatzstandorte = 147,00 €)
    reglerSetzen(stand.baum, "Personen je Standort", 10);
    stand = zeichne();
    reglerSetzen(stand.baum, "Standorte", 4);
    stand = zeichne();

    expect(stand.text).toContain("Grundgebühr Basis 89,00 €");
    expect(stand.text).toContain("3 Standorte über dem Kontingent 147,00 €");
    expect(stand.text).not.toContain("1 Standort über dem Kontingent");
    expect(stand.text).toContain("236,00 € im Monat");

    // 2 Standorte à 20 Personen = 40 MA -> Basis (1 Zusatzstandort = 49,00 €)
    reglerSetzen(stand.baum, "Standorte", 2);
    stand = zeichne();
    reglerSetzen(stand.baum, "Personen je Standort", 20);
    stand = zeichne();

    expect(stand.text).toContain("1 Standort über dem Kontingent 49,00 €");
    expect(stand.text).toContain("138,00 € im Monat");
  });

  it("nennt in Corporate 3 Inklusivpakete, rechnet 3 Pakete automatisch an und zeigt ab 4 gewählten Paketen 3 Auswahlplätze", async () => {
    const { zeichne, reglerSetzen, paketUmschalten } = await oeffnePreiseAnsicht();
    let stand = zeichne();
    expect(stand.text).toContain("In Corporate sind 3 Pakete nach Kundenwahl enthalten.");

    // 2 Standorte à 200 Personen = 400 MA -> Corporate (999 €, 6 Standorte, 3 Inklusivpakete)
    reglerSetzen(stand.baum, "Standorte", 2);
    stand = zeichne();
    reglerSetzen(stand.baum, "Personen je Standort", 200);
    stand = zeichne();
    expect(stand.text).toContain("Grundgebühr Corporate 999,00 €");
    expect(stand.text).toContain("sowie 3 Branchenpakete nach Wahl");

    // 4 eigenständige Pakete wählen -> 3 Auswahl-Dropdowns in Corporate sichtbar
    for (const p of ["Sicherheitsdienst", "Logistik", "Industrie", "Ambulante Pflege"]) {
      paketUmschalten(stand.baum, p);
      stand = zeichne();
    }

    expect(stand.text).toContain("Inklusivpakete in Corporate (3 Plätze nach Wahl)");
    expect(stand.text).toContain("Ohne Auswahl werden automatisch die drei teuersten eigenständigen Branchenpakete angerechnet");
    const selects = findeElemente(stand.baum, (el) => el.type === "select");
    expect(selects).toHaveLength(3);
    // 3× 99 € frei + 1× 49 € zahlend -> 999 + 49 = 1.048,00 €
    expect(stand.text).toContain("1.048,00 € im Monat");
  });
});

describe("SURGE-W85 (5): W18 P3-03 — BE-02-Intelligence (19 € / 39 € / 89 € + 15 € / 500 Credits)", () => {
  it("listet die drei BE-02-Intelligence-Tarife, K01-Zusatzpaket und alle 5 K02-Einmal-Nachbuchungen aus websitePreise() ohne Altpreise und ohne apiBudget-Leck", async () => {
    const W = websitePreise();
    expect(W.intelligence.liste.map((x) => [x.name, x.preis, x.credits])).toEqual([
      ["Intelligence", 19, 1000],
      ["Intelligence Plus", 39, 2500],
      ["Intelligence Max", 89, 5000],
    ]);
    expect(W.creditNachbuchungen.liste).toEqual([
      { id: "zusatz_500", einheiten: 500, credits: 500, preis: 15 },
      { id: "nach_1000", einheiten: 1000, credits: 1000, preis: 25 },
      { id: "nach_2500", einheiten: 2500, credits: 2500, preis: 49 },
      { id: "nach_5000", einheiten: 5000, credits: 5000, preis: 89 },
      { id: "nach_10000", einheiten: 10000, credits: 10000, preis: 159 },
    ]);

    const { zeichne } = await oeffnePreiseAnsicht();
    const { text } = zeichne();

    expect(text).toContain("Intelligence (freiwillig)");
    expect(text).toContain("Intelligence: 19 € / Monat (1.000 Credits) · Intelligence Plus: 39 € / Monat (2.500 Credits) · Intelligence Max: 89 € / Monat (5.000 Credits).");
    expect(text).toContain("Zusatzpaket: 15 € je 500 Credits.");
    expect(text).toContain("Einmal-Nachbuchung bei Bedarf (netto): 15 € je 500 Credits, 25 € je 1.000 Credits, 49 € je 2.500 Credits, 89 € je 5.000 Credits, 159 € je 10.000 Credits.");
    expect(text).toContain("Geplant – noch nicht buchbar.");

    // Keine verworfenen 2026-12-21-Intelligence-Tarife und kein internes API-Budget
    for (const altOderIntern of [
      "Intelligence Assist",
      "Intelligence Smart",
      "Intelligence Pro",
      "Intelligence Advanced",
      "Intelligence Enterprise",
      "199 €",
      "399 €",
      "API-Budget",
      "apiBudget",
    ]) {
      expect(text).not.toContain(altOderIntern);
    }
  });
});
