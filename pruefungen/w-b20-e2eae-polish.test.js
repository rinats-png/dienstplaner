/* ==========================================================================
   W-B20 — E2E-A/E Polish (FINDING-01, FINDING-02, FINDING-04)

   Verifiziert alle drei UX-/Konsolenfehler-Behebungen ohne Abschwächung
   serverseitiger Fail-Closed-Sperren:
   1. FINDING-01: LohnfreigabeFreigaben fragt /api/lohnfreigabe-wartend erst ab,
      wenn GET /api/bestand `lohnfreigabeWartend: true` meldet.
   2. FINDING-02: Supportzugriff feuert keinen GET /api/support-freigabe bei
      `zweifaktor === false`, sondern zeigt den ehrlichen 2FA-Hinweis.
   3. FINDING-04: KontoEinstieg kennzeichnet eine nicht verfügbare Demo-/
      Standard-Registrierung ehrlich vor dem Klick.
   ========================================================================== */
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const WURZEL = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const lies = (rel) => readFileSync(path.join(WURZEL, rel), "utf8");

const spur = vi.hoisted(() => ({
  /** @type {Function[]} */
  effekte: [],
  /** @type {any[]} */
  states: [],
  stateIdx: 0,
  /** @type {Record<string, Function>} */
  sp: {},
  /** @type {any[]} */
  knoepfe: [],
}));

vi.mock("react", async (importOriginal) => {
  /** @type {any} */
  const orig = await importOriginal();
  const useEffect = (fn) => {
    spur.effekte.push(fn);
  };
  const useState = (init) => {
    const i = spur.stateIdx++;
    if (!(i in spur.states)) {
      spur.states[i] = typeof init === "function" ? init() : init;
    }
    const set = (wert) => {
      spur.states[i] = typeof wert === "function" ? wert(spur.states[i]) : wert;
    };
    return [spur.states[i], set];
  };
  return {
    ...orig,
    useEffect,
    useState,
    default: { ...orig, useEffect, useState },
  };
});

vi.mock("../src/ui/bausteine.jsx", async (importOriginal) => {
  /** @type {any} */
  const orig = await importOriginal();
  return {
    ...orig,
    Btn: (props) => {
      spur.knoepfe.push(props);
      return orig.Btn(props);
    },
  };
});

vi.mock("../src/speicher.js", async (importOriginal) => {
  /** @type {any} */
  const orig = await importOriginal();
  const ersatz = { ...orig };
  for (const name of ["zugangsdaten", "lohnfreigabeWartend", "vertretungListe", "datenrettungNotwegListe", "sitzungsKopf"]) {
    ersatz[name] = (...args) => (spur.sp[name] || orig[name])(...args);
  }
  return ersatz;
});

const { auswertungAn, auswertungSchalterSetzen } = await import("../src/lib/auswertung-schalter.js");
const { LohnfreigabeFreigaben } = await import("../src/ansichten/lohnfreigabe-freigaben.jsx");
const { Supportzugriff } = await import("../src/ansichten/supportzugriff.jsx");
const { KontoEinstieg } = await import("../src/konto.jsx");
const { DEMO_STAND, DEMO_PFLICHT, DEMO_KONTAKT } = await import("../src/lib/demo-rechtstexte.js");
const { RECHTSTEXT_STAND, RECHTSTEXTE_PFLICHT } = await import("../src/lib/rechtstext-stand.js");

function renderMitEffekten(Komponente, props) {
  spur.states = [];
  spur.stateIdx = 0;
  spur.effekte = [];
  spur.knoepfe = [];
  const ersteHtml = renderToStaticMarkup(h(Komponente, props));
  const effekte = [...spur.effekte];
  for (const fn of effekte) fn();
  return { ersteHtml, effekte };
}

async function nachFlushRerendern(Komponente, props) {
  await Promise.resolve();
  await Promise.resolve();
  spur.stateIdx = 0;
  spur.effekte = [];
  spur.knoepfe = [];
  return renderToStaticMarkup(h(Komponente, props));
}

beforeEach(() => {
  spur.sp = {};
  auswertungSchalterSetzen({});
});

afterEach(() => {
  auswertungSchalterSetzen({});
  vi.unstubAllGlobals();
});

describe("FINDING-01: lohnfreigabeWartend Capability-Guard", () => {
  it("auswertungAn('lohnfreigabeWartend') ist fail-closed", () => {
    expect(auswertungAn("lohnfreigabeWartend")).toBe(false);
    for (const wert of [null, undefined, 1, "true", {}, []]) {
      auswertungSchalterSetzen({ lohnfreigabeWartend: wert });
      expect(auswertungAn("lohnfreigabeWartend"), String(wert)).toBe(false);
    }
    auswertungSchalterSetzen({ lohnfreigabeWartend: true });
    expect(auswertungAn("lohnfreigabeWartend")).toBe(true);
  });

  it("LohnfreigabeFreigaben feuert keinen GET /api/lohnfreigabe-wartend ohne Schalter", () => {
    const wartendMock = vi.fn(async () => ({ vergaben: [] }));
    spur.sp.lohnfreigabeWartend = wartendMock;
    spur.sp.vertretungListe = async () => null;
    spur.sp.datenrettungNotwegListe = async () => null;

    renderMitEffekten(LohnfreigabeFreigaben, {});
    expect(wartendMock).not.toHaveBeenCalled();

    auswertungSchalterSetzen({ lohnfreigabeWartend: true });
    renderMitEffekten(LohnfreigabeFreigaben, {});
    expect(wartendMock).toHaveBeenCalledTimes(1);
  });

  it("Server liefert lohnfreigabeWartend nur an 2FA-Betreiber mit Schalter und hält 404 auf dem Endpunkt", () => {
    const q = lies("server/funktionen/daten.mjs");
    expect(q).toContain(
      'const lohnfreigabeWartendG = s.rolle === "betreiber" && s.demo !== true && s.nurSicherung !== true\n'
      + '        && s.intelligence !== true && s.platzhalter !== true && s0.zweifaktor === true && lohnfreigabePersonAn();',
    );
    expect(q).toContain('if (pfad === "lohnfreigabe-wartend" && req.method === "GET") {\n      if (!lohnfreigabePersonAn()) return antwort({ fehler: "Nicht gefunden." }, 404);');
  });
});

describe("FINDING-02: Supportzugriff ohne 2FA feuert keinen 403-Request", () => {
  it("bei sitz.zweifaktor === false: 0 Requests, ehrlicher Crystal-1.5-Hinweis, Aktualisieren gesperrt", async () => {
    const apiMock = vi.fn(async () => ({ ok: true, grants: [], audit: [] }));
    spur.sp.zugangsdaten = () => ({ demo: false, rolle: "leitung", zweifaktor: true });

    const { ersteHtml } = renderMitEffekten(Supportzugriff, {
      apiAufruf: apiMock,
      eingebettet: true,
      sitz: { rolle: "kunde", zweifaktor: false },
    });
    await Promise.resolve();
    expect(apiMock).not.toHaveBeenCalled();
    expect(ersteHtml).toContain("data-supportzugriff-2fa-hinweis");
    expect(ersteHtml).toContain("Zwei-Faktor-Anmeldung erforderlich");
    expect(ersteHtml).not.toContain("Keine Support-Freigaben vorhanden");
    expect(ersteHtml).not.toMatch(/<h1\b/i);
    const aktualisieren = spur.knoepfe.find((k) => k.children === "Aktualisieren");
    expect(aktualisieren?.disabled).toBe(true);
  });

  it("bei zugangsdaten().zweifaktor === false (ohne sitz.zweifaktor): 0 Requests und 2FA-Hinweis", async () => {
    const apiMock = vi.fn(async () => ({ ok: true, grants: [], audit: [] }));
    spur.sp.zugangsdaten = () => ({ demo: false, rolle: "leitung", zweifaktor: false });

    const { ersteHtml } = renderMitEffekten(Supportzugriff, {
      apiAufruf: apiMock,
      eingebettet: true,
      sitz: { rolle: "kunde" },
    });
    await Promise.resolve();
    expect(apiMock).not.toHaveBeenCalled();
    expect(ersteHtml).toContain("data-supportzugriff-2fa-hinweis");
  });

  it("bei zweifaktor === true (und Alt-Sitzungen ohne Feld): fragt GET /api/support-freigabe ab", async () => {
    const apiMock = vi.fn(async () => ({ ok: true, grants: [], audit: [] }));
    spur.sp.zugangsdaten = () => ({ demo: false, rolle: "leitung", zweifaktor: true });

    renderMitEffekten(Supportzugriff, {
      apiAufruf: apiMock,
      eingebettet: true,
      sitz: { rolle: "kunde", zweifaktor: true },
    });
    await Promise.resolve();
    expect(apiMock).toHaveBeenCalledTimes(1);
    expect(apiMock.mock.calls[0][0]).toBe("/api/support-freigabe");

    apiMock.mockClear();
    spur.sp.zugangsdaten = () => ({ demo: false, rolle: "leitung" });
    renderMitEffekten(Supportzugriff, {
      apiAufruf: apiMock,
      eingebettet: true,
    });
    await Promise.resolve();
    expect(apiMock).toHaveBeenCalledTimes(1);
  });

  it("GET /api/bestand, speicher.js und App.jsx reichen zweifaktor boolesch durch; Server-403 bleibt erhalten", () => {
    const daten = lies("server/funktionen/daten.mjs");
    expect((daten.match(/zweifaktor: s0\.zweifaktor === true,/g) || []).length).toBeGreaterThanOrEqual(2);
    expect(lies("src/speicher.js")).toContain('...(typeof daten.zweifaktor === "boolean" ? { zweifaktor: daten.zweifaktor } : {}),');
    expect(lies("src/App.jsx")).toContain('...(typeof zweifaktor === "boolean" ? { zweifaktor } : {})');
    expect(lies("server/funktionen/supportzugriff.mjs")).toContain('fehlerAntwort(403, "ZWEIFAKTOR_PFLICHT"');
  });
});

describe("FINDING-04: KontoEinstieg kennzeichnet geschlossene Registrierung ehrlich", () => {
  const demoOffen = { rechtstextStand: DEMO_STAND, rechtstexte: [...DEMO_PFLICHT], demo: true, mailweg: true, marke: "x" };

  it("Demo offen (mailweg: true, passender Stand): normales Label ohne Sperrhinweis", async () => {
    const api = { registrierungAngebot: vi.fn(async () => demoOffen) };
    renderMitEffekten(KontoEinstieg, { api });
    const html = await nachFlushRerendern(KontoEinstieg, { api });
    expect(html).toContain("Demo-Konto registrieren");
    expect(html).not.toContain("konto-reg-hinweis");
  });

  it("Demo ohne Mailweg: klares Label und Hinweis mit Kontaktadresse", async () => {
    const api = { registrierungAngebot: vi.fn(async () => ({ ...demoOffen, mailweg: false })) };
    renderMitEffekten(KontoEinstieg, { api });
    const html = await nachFlushRerendern(KontoEinstieg, { api });
    expect(html).toContain("Demo-Registrierung (derzeit nicht verfügbar)");
    expect(html).toContain('id="konto-reg-hinweis"');
    expect(html).toContain("kein E-Mail-Versand eingerichtet");
    expect(html).toContain(DEMO_KONTAKT);
  });

  it("Demo mit veraltetem Stand: klares Label und Neuladen-Hinweis", async () => {
    const api = { registrierungAngebot: vi.fn(async () => ({ ...demoOffen, rechtstextStand: "DEMO-0-alt" })) };
    renderMitEffekten(KontoEinstieg, { api });
    const html = await nachFlushRerendern(KontoEinstieg, { api });
    expect(html).toContain("Demo-Registrierung (derzeit nicht verfügbar)");
    expect(html).toContain("Bitte lade die Seite neu");
  });

  it("Standard-Angebot mit nicht freigegebenen Texten: klares Label und versteckter Registrieren-Link im Anmelden-Modus", async () => {
    const api = {
      registrierungAngebot: vi.fn(async () => ({ rechtstextStand: RECHTSTEXT_STAND, rechtstexte: [...RECHTSTEXTE_PFLICHT] })),
      sitzung: vi.fn(async () => ({ angemeldet: false })),
    };
    renderMitEffekten(KontoEinstieg, { api, start: "anmelden" });
    const html = await nachFlushRerendern(KontoEinstieg, { api, start: "anmelden" });
    expect(html).not.toContain("Noch kein Konto? Registrieren");

    renderMitEffekten(KontoEinstieg, { api });
    const htmlStart = await nachFlushRerendern(KontoEinstieg, { api });
    expect(htmlStart).toContain("Registrierung (derzeit nicht verfügbar)");
    expect(htmlStart).toContain('id="konto-reg-hinweis"');
  });
});

describe("Sonderzeichen-Prüfung in geänderten src/-Dateien", () => {
  it("keine literalen Haken- oder Kreuz-Glyphen in den geänderten src/-Dateien", () => {
    for (const rel of [
      "src/lib/auswertung-schalter.js",
      "src/speicher.js",
      "src/App.jsx",
      "src/ansichten/lohnfreigabe-freigaben.jsx",
      "src/ansichten/supportzugriff.jsx",
      "src/konto.jsx",
    ]) {
      const q = lies(rel);
      expect(q, rel).not.toMatch(/[\u2713\u2715]/);
    }
  });
});
