/* ==========================================================================
   SURGE-W44 — Demo-403-Fetch-Guards (W18 P3-01)

   Stellt sicher, dass im öffentlichen Demomodus (`demo === true` über Prop,
   `sitz.demo === true` oder `SP.zugangsdaten()?.demo === true`) keine
   unnötigen Verwaltungs-GET-Abrufe abgefeuert werden, die der Server für
   Demositzungen erwartungsgemäß mit HTTP 403 abweist — während im regulären
   Nicht-Demomodus (`demo === false`) alle Abrufe unverändert laufen und
   die serverseitigen Fail-Closed-Prüfungen unangetastet bleiben.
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
  knoepfe: [],
  /** @type {Record<string, Function>} */
  sp: {},
}));

vi.mock("react", async (importOriginal) => {
  /** @type {any} */
  const orig = await importOriginal();
  const useEffect = (fn) => {
    spur.effekte.push(fn);
  };
  return { ...orig, useEffect, default: { ...orig, useEffect } };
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
  const namen = [
    "zugangsdaten",
    "angemeldet",
    "sitzungsToken",
    "sitzungsKopf",
    "kundenWachstumsschutzLesen",
    "kundenKonditionenLesen",
    "governanceLaden",
    "kalenderUmstellung",
    "einrichtungszugriffListe",
    "schluesselUebersicht",
    "zugaengeUebersicht",
    "preisverwaltungUebersicht",
    "preisverwaltungWachstumsschutzLesen",
    "preisverwaltungIndividualStaffelnLesen",
    "planhistorie",
  ];
  for (const name of namen) {
    ersatz[name] = (...args) => (spur.sp[name] || orig[name])(...args);
  }
  return ersatz;
});

const { TarifwechselKarte } = await import("../src/komponenten/tarifwechsel-karte.jsx");
const { KalenderUmstellung } = await import("../src/komponenten/kalender-umstellung.jsx");
const { RaumZugaenge } = await import("../src/komponenten/raum-zugaenge.jsx");
const { KundenKonditionenKarte } = await import("../src/komponenten/kundenkonditionen-karte.jsx");
const { KaufmaennischKonsole } = await import("../src/komponenten/kaufmaennisch-konsole.jsx");
const { Governance } = await import("../src/ansichten/intelligence/Governance.jsx");
const { Einrichtungszugriff } = await import("../src/ansichten/einrichtungszugriff.jsx");
const { SicherungAusserHaus } = await import("../src/ansichten/sicherungausserhaus.jsx");
const { Supportzugriff } = await import("../src/ansichten/supportzugriff.jsx");
const { Datenschutz } = await import("../src/ansichten/datenschutz.jsx");
const { Einstellungen } = await import("../src/ansichten/einstellungen.jsx");
const { demobestand } = await import("../src/lib/fachlogik.js");

function rendernUndEffekteStarten(Komponente, props) {
  spur.effekte = [];
  spur.knoepfe = [];
  const html = renderToStaticMarkup(h(Komponente, props));
  const aufr = [];
  for (const fn of [...spur.effekte]) {
    const r = fn();
    if (typeof r === "function") aufr.push(r);
  }
  return { html, aufr };
}

function demoLeitungSitz(extra = {}) {
  const db = demobestand();
  const mandant = db.mandanten[0];
  const person = mandant.personen.find((p) => p.rolle === "leitung") || mandant.personen[0];
  return {
    rolle: "kunde",
    zugangRolle: "leitung",
    db,
    mandant,
    person,
    ...extra,
  };
}

const BASIS_AKTIONEN = {
  sicherungenLaden: async () => [],
  zurueckspielen: async () => false,
  sicherungAnlegen: async () => true,
  kalenderEinrichten: async () => true,
  kalenderLoeschen: async () => true,
  setzeZustellung: () => {},
  tourAbKapitel: () => {},
  tourZuruecksetzen: () => {},
  setzeAufbewahrung: () => {},
  datenauskunft: () => {},
  anonymisiere: () => {},
  loeschlaufStarten: () => {},
};

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date("2026-12-26T12:00:00.000Z"));
  spur.effekte = [];
  spur.knoepfe = [];
  spur.sp = {};
});

afterEach(() => {
  for (const k of []) void k;
  vi.unstubAllGlobals();
  vi.useRealTimers();
  spur.sp = {};
});

describe("SURGE-W44: Einzelne Verwaltungs-Unterkomponenten im Demomodus (0 unnötige 403-Fetches)", () => {
  it("1. TarifwechselKarte: feuert im Demomodus (SP.zugangsdaten().demo === true oder demo-Prop) keinen GET /api/tarifwechsel/status", async () => {
    const fetchMock = vi.fn(async () => new Response(JSON.stringify({}), { status: 200 }));
    spur.sp.zugangsdaten = () => ({ demo: true, rolle: "leitung" });

    const { html } = rendernUndEffekteStarten(TarifwechselKarte, {
      mandant: { id: "m-nordwacht", tarif: "pro", preisversion: "2026-12-24" },
      kennzahlen: { aktiveMitarbeiter: 40, standorte: 2, planer: 2 },
      stichtag: "2026-12-26",
      mitServer: true,
      fetchFn: fetchMock,
    });
    await Promise.resolve();
    expect(fetchMock).not.toHaveBeenCalled();
    expect(html).not.toContain("Auf Server prüfen");

    const fetchPropDemo = vi.fn(async () => new Response(JSON.stringify({}), { status: 200 }));
    spur.sp.zugangsdaten = () => ({ demo: false, rolle: "leitung" });
    rendernUndEffekteStarten(TarifwechselKarte, {
      mandant: { id: "m-nordwacht", tarif: "pro", preisversion: "2026-12-24" },
      kennzahlen: { aktiveMitarbeiter: 40, standorte: 2, planer: 2 },
      stichtag: "2026-12-26",
      mitServer: true,
      demo: true,
      fetchFn: fetchPropDemo,
    });
    await Promise.resolve();
    expect(fetchPropDemo).not.toHaveBeenCalled();

    // Gegenprobe Nicht-Demo: GET /api/tarifwechsel/status wird regulär abgefeuert
    const fetchLive = vi.fn(async () => new Response(JSON.stringify({ vorgemerkt: null }), { status: 200 }));
    rendernUndEffekteStarten(TarifwechselKarte, {
      mandant: { id: "m-nordwacht", tarif: "pro", preisversion: "2026-12-24" },
      kennzahlen: { aktiveMitarbeiter: 40, standorte: 2, planer: 2 },
      stichtag: "2026-12-26",
      mitServer: true,
      demo: false,
      fetchFn: fetchLive,
    });
    await Promise.resolve();
    expect(fetchLive).toHaveBeenCalledTimes(1);
    expect(String(fetchLive.mock.calls[0][0])).toContain("/api/tarifwechsel/status");
  });

  it("2. KalenderUmstellung: feuert im Demomodus keinen GET /kalender/umstellung", async () => {
    const umstellungMock = vi.fn(async () => null);
    spur.sp.kalenderUmstellung = umstellungMock;
    spur.sp.zugangsdaten = () => ({ demo: true, rolle: "leitung" });

    const { html } = rendernUndEffekteStarten(KalenderUmstellung, { titel: "Kalender-Links" });
    await Promise.resolve();
    expect(umstellungMock).not.toHaveBeenCalled();
    expect(html).toBe("");

    // Gegenprobe Nicht-Demo
    spur.sp.zugangsdaten = () => ({ demo: false, rolle: "leitung" });
    rendernUndEffekteStarten(KalenderUmstellung, { titel: "Kalender-Links" });
    await Promise.resolve();
    expect(umstellungMock).toHaveBeenCalledTimes(1);
  });

  it("3. KundenKonditionenKarte: feuert im Demomodus keinen GET /api/rabatte", async () => {
    const konditionenMock = vi.fn(async () => ({ konditionen: [], benachrichtigungen: [] }));
    spur.sp.kundenKonditionenLesen = konditionenMock;
    spur.sp.angemeldet = () => true;
    spur.sp.zugangsdaten = () => ({ demo: true, rolle: "leitung" });

    const sitz = demoLeitungSitz();
    const { html } = rendernUndEffekteStarten(KundenKonditionenKarte, { sitz });
    await Promise.resolve();
    expect(konditionenMock).not.toHaveBeenCalled();
    expect(html).toBe("");

    // Gegenprobe Nicht-Demo
    spur.sp.zugangsdaten = () => ({ demo: false, rolle: "leitung" });
    rendernUndEffekteStarten(KundenKonditionenKarte, { sitz });
    await Promise.resolve();
    expect(konditionenMock).toHaveBeenCalledTimes(1);
  });

  it("4. Governance: feuert im Demomodus keinen GET /api/governance", async () => {
    const ladenMock = vi.fn(async () => null);
    spur.sp.zugangsdaten = () => ({ demo: true, rolle: "leitung" });

    const sitz = demoLeitungSitz();
    const { html } = rendernUndEffekteStarten(Governance, { sitz, laden: ladenMock });
    await Promise.resolve();
    expect(ladenMock).not.toHaveBeenCalled();
    expect(html).toBe("");

    // Gegenprobe Nicht-Demo
    spur.sp.zugangsdaten = () => ({ demo: false, rolle: "leitung" });
    rendernUndEffekteStarten(Governance, { sitz, laden: ladenMock });
    await Promise.resolve();
    expect(ladenMock).toHaveBeenCalledTimes(1);
  });

  it("5. Einrichtungszugriff: feuert im Demomodus keinen GET /api/einrichtungszugriff/liste", async () => {
    const listeMock = vi.fn(async () => ({ vorgaenge: [] }));
    spur.sp.einrichtungszugriffListe = listeMock;
    spur.sp.zugangsdaten = () => ({ demo: true, rolle: "leitung" });

    const sitz = demoLeitungSitz();
    rendernUndEffekteStarten(Einrichtungszugriff, { modus: "kunde", sitz });
    rendernUndEffekteStarten(Einrichtungszugriff, { modus: "betreiber", db: { mandanten: [] } });
    await Promise.resolve();
    expect(listeMock).not.toHaveBeenCalled();

    // Gegenprobe Nicht-Demo
    spur.sp.zugangsdaten = () => ({ demo: false, rolle: "leitung" });
    rendernUndEffekteStarten(Einrichtungszugriff, { modus: "kunde", sitz });
    await Promise.resolve();
    expect(listeMock).toHaveBeenCalledTimes(1);
  });

  it("6. SicherungAusserHaus: feuert im Demomodus keinen GET /api/sicherungsschluessel", async () => {
    const schluesselMock = vi.fn(async () => ({
      schluessel: [],
      widerrufen: [],
      aktiv: 0,
      grenze: 5,
      standardTage: 90,
      warnung: "",
      zwecke: [],
    }));
    spur.sp.schluesselUebersicht = schluesselMock;
    spur.sp.zugangsdaten = () => ({ demo: true, rolle: "leitung" });

    const sitz = demoLeitungSitz();
    const { html } = rendernUndEffekteStarten(SicherungAusserHaus, { sitz, melde: () => {} });
    await Promise.resolve();
    expect(schluesselMock).not.toHaveBeenCalled();
    expect(html).toContain("Vollausgabe herunterladen");

    // Gegenprobe Nicht-Demo
    spur.sp.zugangsdaten = () => ({ demo: false, rolle: "leitung" });
    rendernUndEffekteStarten(SicherungAusserHaus, { sitz, melde: () => {} });
    await Promise.resolve();
    expect(schluesselMock).toHaveBeenCalledTimes(1);
  });

  it("7. Supportzugriff & Datenschutz: feuern im Demomodus keinen GET /api/support-freigabe", async () => {
    const supportApiMock = vi.fn(async () => ({ ok: true, grants: [], audit: [] }));
    const fetchMock = vi.fn(async (url) => {
      throw new Error(`Unerwarteter Fetch im Demomodus: ${String(url)}`);
    });
    vi.stubGlobal("fetch", fetchMock);
    spur.sp.zugangsdaten = () => ({ demo: true, rolle: "leitung" });
    spur.sp.planhistorie = async () => ({ eintraege: [] });

    const eingebettet = rendernUndEffekteStarten(Supportzugriff, {
      apiAufruf: supportApiMock,
      eingebettet: true,
    });
    await Promise.resolve();
    expect(supportApiMock).not.toHaveBeenCalled();
    expect(eingebettet.html).toBe("");

    const sitz = demoLeitungSitz();
    const ds = rendernUndEffekteStarten(Datenschutz, { sitz, akt: BASIS_AKTIONEN });
    await Promise.resolve();
    expect(fetchMock).not.toHaveBeenCalled();
    expect(ds.html).not.toContain("Zeitbegrenzter Support-Lesezugriff");

    // Gegenprobe Nicht-Demo
    spur.sp.zugangsdaten = () => ({ demo: false, rolle: "leitung" });
    rendernUndEffekteStarten(Supportzugriff, { apiAufruf: supportApiMock, eingebettet: true });
    await Promise.resolve();
    expect(supportApiMock).toHaveBeenCalledTimes(1);
    expect(supportApiMock.mock.calls[0][0]).toBe("/api/support-freigabe");
  });

  it("8. RaumZugaenge: blendet im Demomodus aus und feuert keinen GET /api/zugaenge-uebersicht", async () => {
    const uebersichtMock = vi.fn(async () => ({ zugaenge: [] }));
    spur.sp.zugangsdaten = () => ({ demo: true, rolle: "betreiber" });

    const { html } = rendernUndEffekteStarten(RaumZugaenge, {
      raum: "t-demo",
      api: { zugaengeUebersicht: uebersichtMock, zugangSperren: async () => ({}) },
    });
    expect(html).toBe("");
    expect(uebersichtMock).not.toHaveBeenCalled();

    // Gegenprobe Nicht-Demo
    spur.sp.zugangsdaten = () => ({ demo: false, rolle: "betreiber" });
    const live = rendernUndEffekteStarten(RaumZugaenge, {
      raum: "t-echt",
      api: { zugaengeUebersicht: uebersichtMock, zugangSperren: async () => ({}) },
    });
    expect(live.html).toContain("Zugänge anzeigen");
  });

  it("9. KaufmaennischKonsole: überspringt im Demomodus GET /api/preisverwaltung/wachstumsschutz", async () => {
    const pvMock = vi.fn(async () => ({}));
    const wsMock = vi.fn(async () => ({ eintraege: [] }));
    const stMock = vi.fn(async () => ({ staffeln: [] }));
    spur.sp.preisverwaltungUebersicht = pvMock;
    spur.sp.preisverwaltungWachstumsschutzLesen = wsMock;
    spur.sp.preisverwaltungIndividualStaffelnLesen = stMock;
    spur.sp.zugangsdaten = () => ({ demo: true, rolle: "betreiber" });

    rendernUndEffekteStarten(KaufmaennischKonsole, { heuteTag: "2026-12-26" });
    await Promise.resolve();
    expect(wsMock).not.toHaveBeenCalled();
    expect(pvMock).not.toHaveBeenCalled();
    expect(stMock).not.toHaveBeenCalled();

    // Gegenprobe Nicht-Demo
    spur.sp.zugangsdaten = () => ({ demo: false, rolle: "betreiber" });
    rendernUndEffekteStarten(KaufmaennischKonsole, { heuteTag: "2026-12-26" });
    await Promise.resolve();
    expect(wsMock).toHaveBeenCalledTimes(1);
  });
});

describe("SURGE-W44: Gesamtansicht Einstellungen im Demomodus & Server-Fail-Closed-Invariante", () => {
  it("Einstellungen als Demo-OL feuert keinen der 6 Einstellungs-403-Endpunkte (wachstumsschutz, tarifwechsel, rabatte, zahlungsstatus, governance, kalender/umstellung)", async () => {
    const wsKundeMock = vi.fn(async () => null);
    const konditionenMock = vi.fn(async () => null);
    const govMock = vi.fn(async () => null);
    const kalMock = vi.fn(async () => null);
    const fetchMock = vi.fn(async (url) => {
      throw new Error(`Unerwarteter Fetch in Einstellungen (Demo): ${String(url)}`);
    });
    vi.stubGlobal("fetch", fetchMock);

    spur.sp.zugangsdaten = () => ({ demo: true, rolle: "leitung" });
    spur.sp.angemeldet = () => true;
    spur.sp.sitzungsToken = () => "demo-token";
    spur.sp.sitzungsKopf = () => ({ authorization: "Bearer demo-token" });
    spur.sp.kundenWachstumsschutzLesen = wsKundeMock;
    spur.sp.kundenKonditionenLesen = konditionenMock;
    spur.sp.governanceLaden = govMock;
    spur.sp.kalenderUmstellung = kalMock;

    const sitz = demoLeitungSitz();
    const { html } = rendernUndEffekteStarten(Einstellungen, {
      sitz,
      akt: BASIS_AKTIONEN,
      gehZu: () => {},
    });
    await Promise.resolve();

    expect(wsKundeMock).not.toHaveBeenCalled();
    expect(konditionenMock).not.toHaveBeenCalled();
    expect(govMock).not.toHaveBeenCalled();
    expect(kalMock).not.toHaveBeenCalled();
    expect(fetchMock).not.toHaveBeenCalled();
    expect(html).not.toContain("Rechnungen &amp; Zahlungsstatus");

    // Gegenprobe Nicht-Demo: reguläre Leitung lädt alle Server-Karten wie vorgesehen
    const liveUrls = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url) => {
        liveUrls.push(String(url));
        return new Response(JSON.stringify({ rechnungen: [] }), { status: 200 });
      }),
    );
    spur.sp.zugangsdaten = () => ({ demo: false, rolle: "leitung" });
    rendernUndEffekteStarten(Einstellungen, {
      sitz,
      akt: BASIS_AKTIONEN,
      gehZu: () => {},
    });
    await Promise.resolve();

    expect(wsKundeMock).toHaveBeenCalledTimes(1);
    expect(konditionenMock).toHaveBeenCalledTimes(1);
    expect(govMock).toHaveBeenCalledTimes(1);
    expect(kalMock).toHaveBeenCalledTimes(1);
    expect(liveUrls.some((u) => u.includes("/api/tarifwechsel/status"))).toBe(true);
    expect(liveUrls.some((u) => u.includes("/api/zahlungsstatus"))).toBe(true);
  });

  it("Serverseitige s.demo === true 403-Schutzprüfungen bleiben vollständig fail-closed aktiv", () => {
    const serverDateien = [
      ["server/funktionen/preisverwaltung.mjs", /s\.demo === true/],
      ["server/funktionen/tarifwechsel.mjs", /s\.demo === true/],
      ["server/funktionen/rabatte.mjs", /s\.demo === true/],
      ["server/funktionen/zahlungsstatus.mjs", /s\.demo === true/],
      ["server/funktionen/governance.mjs", /s\.demo === true/],
      ["server/funktionen/einrichtungszugriff.mjs", /s\.demo === true/],
      ["server/funktionen/supportzugriff.mjs", /s\.demo === true/],
    ];
    for (const [rel, muster] of serverDateien) {
      expect(lies(rel), rel).toMatch(muster);
    }
  });
});

describe("SicherungAusserHaus & Demozugaenge: sichtbare Ladefehler statt stillem Catch", () => {
  it("SicherungAusserHaus zeigt Ladefehler mit role=alert/Retry und fängt Rejects ohne UnhandledRejection ab", async () => {
    const q = lies("src/ansichten/sicherungausserhaus.jsx");
    expect(q).not.toMatch(/\.catch\(\(\) => \{\}\)/);
    expect(q).toContain("setLadeFehler(");
    expect(q).toContain('role="alert"');
    expect(q).toContain("data-sk-ladefehler=");
    expect(q).toContain("Stand nicht geladen");
    expect(q).toContain("Erneut laden");

    const fehlerMock = vi.fn(async () => { throw new Error("Server nicht erreichbar"); });
    spur.sp.schluesselUebersicht = fehlerMock;
    spur.sp.zugangsdaten = () => ({ demo: false, rolle: "leitung" });
    rendernUndEffekteStarten(SicherungAusserHaus, { sitz: demoLeitungSitz(), melde: () => {} });
    await Promise.resolve();
    await Promise.resolve();
    expect(fehlerMock).toHaveBeenCalledTimes(1);
  });

  it("Demozugaenge leitet Reload-Fehler von zugaengeUebersicht in setKontenFehler mit role=alert weiter", () => {
    const q = lies("src/ansichten/demozugaenge.jsx");
    expect(q).not.toMatch(/\.catch\(\(\) => \{\}\)/);
    expect(q).toContain("setKontenFehler(e?.message || \"Konten konnten nicht aktualisiert werden.\")");
    expect(q).toMatch(/kontenFehler && \(\s*<div role="alert"/);
  });
});
