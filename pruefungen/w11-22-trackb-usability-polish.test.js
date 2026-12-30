/* ==========================================================================
   W11-22 — Track-B Usability-, Fehlertext- und Randfall-Regressionstests
   (rein synthetische Daten, 0 Quelltext-Greps, alle Live-Sperren geschlossen)
   ========================================================================== */
import { describe, it, expect, beforeAll, afterAll, afterEach, vi } from "vitest";
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";

import {
  KundenVertraegePanel,
  excelImportAntwortMeldung,
  excelVorschauAusApiNormalisieren,
} from "../src/komponenten/abrechnung/kunden-vertraege-panel.jsx";
import { laeufeAusApiNormalisieren } from "../src/komponenten/abrechnung/rechnungslauf-archiv-panel.jsx";
import {
  OffenePostenExportPanel,
  euroZuCent,
} from "../src/komponenten/abrechnung/offene-posten-export-panel.jsx";
import {
  abrechnungBehandeln,
  exportFehlerText,
  ABRECHNUNG_SPERREN,
} from "../server/funktionen/abrechnung.mjs";
import { csvKontoauszugParsen } from "../server/lib/bank/csv-kontoauszug-leser.mjs";
import { ABRECHNUNG_ZUSTAND_KEY } from "../server/lib/bank/bank-abgleich.mjs";
import { zustandErstellen } from "../server/lib/abrechnung/korrektur-mahnwesen.mjs";

const WIRT = "127.0.0.1:3000";
const FEST_ISO = "2026-12-28T09:00:00.000Z";
const SYNTH_SECRET = "0".repeat(32);

let wurzel;
let store;

beforeAll(async () => {
  wurzel = await mkdtemp(path.join(tmpdir(), "centric-w11-22-"));
  process.env.CENTRIC_DATEN = wurzel;
  process.env.CENTRIC_ABLAGE = "dateien";
  process.env.CENTRIC_PFEFFER = SYNTH_SECRET;
  const { getStore } = await import("../server/lib/ablage.mjs");
  store = getStore({ name: "centric", consistency: "strong" });
});

afterAll(async () => {
  await rm(wurzel, { recursive: true, force: true }).catch(() => {});
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.doUnmock("react");
});

function baueDeps() {
  return {
    store,
    jetztIso: FEST_ISO,
    sitzungLesenFn: async () => ({ sitzung: { rolle: "betreiber", konto: "k-betreiber-1", zweifaktor: true } }),
    sitzungBeendenFn: async () => {},
    merkmalAusFn: () => "merkmal-test",
    betreiberPflichtFn: () => true,
    faktorPruefFn: async () => ({ aktiv: true }),
    bremseFn: async () => ({ frei: true, wartet: 0 }),
    herkunftFn: (req) => req.headers.get("origin") === `http://${WIRT}`,
    protokollFn: async () => {},
  };
}

function erstelleHooksTreiber() {
  const states = [];
  const refs = [];
  let sIdx = 0;
  let rIdx = 0;
  const reactMock = {
    Fragment: Symbol.for("react.fragment"),
    createElement: h,
    useId: () => "t",
    useState(init) {
      const i = sIdx++;
      if (!(i in states)) states[i] = typeof init === "function" ? init() : init;
      return [states[i], (v) => { states[i] = typeof v === "function" ? v(states[i]) : v; }];
    },
    useRef(init) {
      const i = rIdx++;
      if (!(i in refs)) refs[i] = { current: init };
      return refs[i];
    },
    useCallback: (fn) => fn,
    useEffect: () => {},
  };
  return {
    reactMock,
    render(Komponente, props) {
      sIdx = 0;
      rIdx = 0;
      return Komponente(props);
    },
  };
}

function textInhalt(node) {
  if (node === null || node === undefined || typeof node === "boolean") return "";
  if (typeof node === "string" || typeof node === "number") return String(node);
  if (Array.isArray(node)) return node.map(textInhalt).join("");
  if (node && typeof node === "object" && node.props) return textInhalt(node.props.children);
  return "";
}

function findeAlle(node, pred, acc = []) {
  if (!node || typeof node !== "object") return acc;
  if (Array.isArray(node)) {
    for (const el of node) findeAlle(el, pred, acc);
    return acc;
  }
  if (pred(node)) acc.push(node);
  if (node.props && node.props.children !== undefined) findeAlle(node.props.children, pred, acc);
  return acc;
}

describe("W11-22 Track-B Usability & Fehlertexte", () => {
  it("hält alle harten Abrechnungssperren strikt geschlossen", () => {
    for (const [name, wert] of Object.entries(ABRECHNUNG_SPERREN)) {
      expect(wert, name).toBe(false);
    }
  });

  it("Excel-V4-Import: verarbeitet Server-Ganzzahlen (uebersprungeneKunden/Vertraege), 2FA-Position und einzelnen Test-Import-Button", () => {
    const htmlGesperrt = renderToStaticMarkup(h(KundenVertraegePanel, {
      initialTab: "import",
      demo: false,
      daten: { kunden: [], angebote: [], vertraege: [] },
    }));
    const pos2fa = htmlGesperrt.indexOf("2FA-Bestätigungscode (Vorschau &amp; Übernahme)");
    const posVorschauBtn = htmlGesperrt.indexOf("Trockenlauf-Vorschau laden");
    expect(pos2fa).toBeGreaterThan(-1);
    expect(posVorschauBtn).toBeGreaterThan(-1);
    expect(pos2fa).toBeLessThan(posVorschauBtn);
    expect(htmlGesperrt.match(/Test-Import mit 2FA bestätigen/g)).toHaveLength(1);
    expect(htmlGesperrt).toMatch(/<button[^>]*disabled=""[^>]*>Import gesperrt \(LIVE_GESPERRT\)<\/button>/);

    // Auch wenn ein Aufrufer alle Sperren synthetisch auf true setzt, erscheint kein doppelter Button
    const htmlOffen = renderToStaticMarkup(h(KundenVertraegePanel, {
      initialTab: "import",
      demo: false,
      sperren: {
        LIVE_ZAHLUNG_FREIGEGEBEN: true,
        SEPA_AUTO_EINZUG_ERLAUBT: true,
        BUCHUNG_AKTIV: true,
        SELBSTBUCHUNG_FREIGEGEBEN: true,
      },
      daten: { kunden: [], angebote: [], vertraege: [] },
    }));
    expect(htmlOffen.match(/Test-Import mit 2FA bestätigen/g)).toHaveLength(1);
    expect(htmlOffen).not.toContain("Import gesperrt (LIVE_GESPERRT)");

    // Echtes Serverformat: Ganzzahlen für uebersprungeneKunden / uebersprungeneVertraege + duplikate-Array
    const mitGanzzahlen = excelImportAntwortMeldung({
      ausgefuehrt: true,
      persistiert: true,
      kundenAnzahl: 1,
      vertraegeAnzahl: 0,
      uebersprungeneKunden: 2,
      uebersprungeneVertraege: 1,
      duplikate: [{ art: "mandantId" }],
    });
    expect(mitGanzzahlen).toEqual({
      text: "Test-Import gespeichert: 1 Kunden, 0 Verträge (2 Kunden übersprungen, 1 Verträge übersprungen, 1 Duplikat erkannt).",
      persistiert: true,
      ton: "warn",
    });

    // Null-Fall bleibt unverändert "ok" ohne Zusatz
    expect(excelImportAntwortMeldung({
      ausgefuehrt: true,
      persistiert: true,
      kundenAnzahl: 2,
      vertraegeAnzahl: 1,
      uebersprungeneKunden: 0,
      uebersprungeneVertraege: 0,
      duplikate: [],
    })).toEqual({
      text: "Test-Import gespeichert: 2 Kunden, 1 Verträge.",
      persistiert: true,
      ton: "ok",
    });

    const blattFallback = excelVorschauAusApiNormalisieren({
      vorschauId: "vor_blatt",
      blaetter: {
        Tarife: { vorhanden: true, zeilenAnzahl: 5, eintraege: [] },
      },
    });
    expect(blattFallback.vorschau).toHaveLength(1);
    expect(blattFallback.vorschau[0].zeile).toBe("—");
    expect(blattFallback.vorschau[0].kundeName).toBe("Tarife (5 Zeilen)");
  });

  it("euroZuCent: prüft 3-stellige Tausendergruppierung und MAX_SAFE_INTEGER strikt", () => {
    expect(euroZuCent("1.234,56")).toBe(123456);
    expect(euroZuCent("1,234.56")).toBe(123456);
    expect(euroZuCent("90071992547409.91")).toBe(Number.MAX_SAFE_INTEGER);
    for (const bad of [
      "1.2,34",
      "1,2.34",
      "10.5,00",
      "1.234",
      "1,234",
      "10,123",
      "-10,00",
      "0,00",
      "90071992547409.92",
    ]) {
      expect(euroZuCent(bad), bad).toBeNull();
    }
  });

  it("Rechnungslauf/Archiv: sendet Laufmonat beim Retry, nutzt gemeinsamen Betragsparser, trennt filterKunde von mandantId und benachrichtigt onDatenGeaendert", async () => {
    const norm = laeufeAusApiNormalisieren({
      test: {
        laeufe: {
          "2026-11": {
            ausfuehrungsId: "lauf-nov",
            monat: "2026-11",
            status: "teilweise",
            kunden: {
              "m-1": { mandantId: "m-1", raum: "r1", status: "fehler", fehlerCode: "ERR_TEST", fehler: "Testfehler" },
            },
          },
        },
      },
    });
    expect(norm.kundenfehler).toHaveLength(1);
    expect(norm.kundenfehler[0].monat).toBe("2026-11");

    const fetchAufrufe = [];
    vi.stubGlobal("fetch", async (url, init) => {
      fetchAufrufe.push({ url: String(url), init });
      return {
        ok: true,
        status: 200,
        headers: { get: () => "application/json" },
        async json() {
          return {
            ok: true,
            daten: {
              buchung: { id: "zb-1" },
              saldo: { status: "bezahlt" },
              voraussetzungen: { aktiverMailweg: "keiner" },
            },
          };
        },
      };
    });

    const treiber = erstelleHooksTreiber();
    vi.resetModules();
    vi.doMock("react", () => ({ default: treiber.reactMock, ...treiber.reactMock }));
    const mod = await import("../src/komponenten/abrechnung/rechnungslauf-archiv-panel.jsx");

    const geaendertSpy = vi.fn();
    const props = {
      demo: false,
      standardMonat: "2026-12",
      onDatenGeaendert: geaendertSpy,
      initialDaten: {
        test: {
          laeufe: {
            "2026-11": {
              ausfuehrungsId: "lauf-nov",
              monat: "2026-11",
              status: "teilweise",
              kunden: {
                "m-1": { mandantId: "m-1", raum: "r1", status: "fehler", fehlerCode: "ERR_1", fehler: "Fehler R1" },
              },
            },
          },
        },
        archiv: [{ id: "arch-1", rechnungNummer: "TEST-1", kunde: "Pflegeheim Nord", mandantId: "", vertragId: "v1", jahr: "2026", monat: "11" }],
      },
    };

    let baum = treiber.render(mod.RechnungslaufArchivPanel, props);
    const retryBtn = findeAlle(baum, (el) => el?.props && textInhalt(el.props.children) === "Erneut versuchen")[0];
    expect(retryBtn).toBeTruthy();
    await retryBtn.props.onClick();
    expect(JSON.parse(fetchAufrufe[0].init.body).monat).toBe("2026-11");

    // Eindeutige Keys für identische laufId+kundenId in verschiedenen Räumen
    const treiber2 = erstelleHooksTreiber();
    vi.resetModules();
    vi.doMock("react", () => ({ default: treiber2.reactMock, ...treiber2.reactMock }));
    const mod2 = await import("../src/komponenten/abrechnung/rechnungslauf-archiv-panel.jsx");
    const doppelt = findeAlle(
      treiber2.render(mod2.RechnungslaufArchivPanel, {
        ...props,
        bereich: "laeufe",
        initialDaten: {
          kundenfehler: [
            { laufId: "l1", raum: "rA", kundenId: "m-1", fehlerCode: "E1" },
            { laufId: "l1", raum: "rB", kundenId: "m-1", fehlerCode: "E2" },
          ],
        },
      }),
      (el) => el?.props?.className === "c15-abr-zeile",
    );
    expect(doppelt.map((el) => el.key)).toEqual(["rA-l1-m-1", "rB-l1-m-1"]);

    // filterKunde darf nicht als mandantId im ZIP-Download landen
    baum = treiber.render(mod.RechnungslaufArchivPanel, props);
    const eingaben = findeAlle(baum, (el) => el?.props && typeof el.props.onChange === "function");
    const sucheByPlaceholder = (ph) => eingaben.find((el) => el.props.placeholder === ph);
    sucheByPlaceholder("Name oder ID").props.onChange({ target: { value: "Pflegeheim Nord" } });
    sucheByPlaceholder("z. B. TEST-2026-000001").props.onChange({ target: { value: "TEST-1" } });
    baum = treiber.render(mod.RechnungslaufArchivPanel, props);

    const versandBtn = findeAlle(baum, (el) => el?.props && textInhalt(el.props.children) === "Versandstatus prüfen")[0];
    await versandBtn.props.onClick();
    baum = treiber.render(mod.RechnungslaufArchivPanel, props);
    expect(textInhalt(baum)).toContain("Für den Status einer einzelnen Rechnung zusätzlich „Mandant filtern“ angeben.");

    const zipBtn = findeAlle(baum, (el) => el?.props && textInhalt(el.props.children) === "Batch-ZIP herunterladen")[0];
    await zipBtn.props.onClick();
    const zipBody = JSON.parse(fetchAufrufe[fetchAufrufe.length - 1].init.body);
    expect(zipBody.mandantId).toBeUndefined();

    // Testzahlung parst "1.234,56" -> 123456 Cent und ruft onDatenGeaendert auf
    const felderZahl = findeAlle(baum, (el) => el?.props && typeof el.props.onChange === "function");
    const findPhLetztes = (ph) => felderZahl.filter((el) => el.props.placeholder === ph).at(-1);
    findPhLetztes("z. B. TEST-2026-000001").props.onChange({ target: { value: "TEST-2026-000001" } });
    findPhLetztes("z. B. 119,00").props.onChange({ target: { value: "1.234,56" } });
    findPhLetztes("z. B. TEST-REF-001").props.onChange({ target: { value: "REF-1" } });
    baum = treiber.render(mod.RechnungslaufArchivPanel, props);
    const zahlForm = findeAlle(baum, (el) => el?.type === "form" && typeof el.props.onSubmit === "function")[1];
    await zahlForm.props.onSubmit({ preventDefault() {} });
    const zahlBody = JSON.parse(fetchAufrufe[fetchAufrufe.length - 1].init.body);
    expect(zahlBody.betragCent).toBe(123456);
    expect(geaendertSpy).toHaveBeenCalledTimes(1);
  });

  it("Offene Posten & Export: deaktiviert Mahnentwurf bei inKlaerung und DATEV EXTF für Aggregate mit sichtbarem Hinweis", () => {
    const html = renderToStaticMarkup(h(OffenePostenExportPanel, {
      demo: false,
      initialDaten: {
        stichtag: "2026-12-28",
        offenePosten: [
          {
            id: "re-kl",
            rechnungsNummer: "RE-KL-1",
            kunde: "Kunde Klärung",
            faelligAm: "2026-12-01",
            ueberfaelligTage: 27,
            offenEuro: 100,
            mahnstufe: "keine",
            mahnstopp: false,
            inKlaerung: true,
          },
          {
            id: "re-ok",
            rechnungsNummer: "RE-OK-1",
            kunde: "Kunde Offen",
            faelligAm: "2026-12-01",
            ueberfaelligTage: 27,
            offenEuro: 100,
            mahnstufe: "keine",
            mahnstopp: false,
            inKlaerung: false,
          },
        ],
        alterung: [],
      },
    }));
    expect(html).toContain("In Klärung");
    const entwurfBtns = [...html.matchAll(/<button[^>]*>Mahnentwurf anlegen<\/button>/g)].map((m) => m[0]);
    expect(entwurfBtns).toHaveLength(2);
    expect(entwurfBtns[0]).toContain('disabled=""');
    expect(entwurfBtns[1]).not.toContain('disabled=""');

    const datevBtns = [...html.matchAll(/<button[^>]*>DATEV EXTF CSV<\/button>/g)].map((m) => m[0]);
    expect(datevBtns).toHaveLength(5);
    expect(datevBtns[0]).not.toContain('disabled=""');
    expect(datevBtns[1]).not.toContain('disabled=""');
    expect(datevBtns[2]).not.toContain('disabled=""');
    expect(datevBtns[3]).toContain('disabled=""');
    expect(datevBtns[4]).toContain('disabled=""');
    expect(html).toContain("Hinweis: DATEV EXTF CSV ist für aggregierte Monats- und Jahresauswertungen nicht zulässig");
  });

  it("Export- & KPI-API: liefert verständliche deutsche Fehlermeldungen für alle Export-Fehlercodes", async () => {
    for (const art of ["monatsauswertung", "jahresauswertung"]) {
      const rDatev = await abrechnungBehandeln(
        new Request(`http://${WIRT}/api/abrechnung/export?art=${art}&format=datev_extf&jahr=2026`, {
          headers: { host: WIRT },
        }),
        baueDeps(),
      );
      expect(rDatev.status).toBe(422);
      const jDatev = await rDatev.json();
      expect(jDatev.code).toBe("DATEV_AGGREGAT_NICHT_ERLAUBT");
      expect(jDatev.fehler).toContain("DATEV EXTF ist für Monats- und Jahresauswertungen nicht zulässig");
    }

    // USD-Rechnung -> DATEV_NUR_EUR_UNTERSTUETZT
    await store.setJSON(ABRECHNUNG_ZUSTAND_KEY, zustandErstellen({
      rechnungen: [{
        id: "r-usd-only",
        rechnungsNummer: "RE-2026-900010",
        mandantId: "m-usd",
        ausgestelltAm: "2026-12-02",
        faelligAm: "2026-12-16",
        nettoCent: 10000,
        bruttoCent: 10000,
        waehrung: "USD",
        istEntwurf: false,
        istTestrechnung: false,
      }],
    }));
    const rNurEur = await abrechnungBehandeln(
      new Request(`http://${WIRT}/api/abrechnung/export?art=rechnungsjournal&format=datev_extf&jahr=2026`, {
        headers: { host: WIRT },
      }),
      baueDeps(),
    );
    expect(rNurEur.status).toBe(422);
    const jNurEur = await rNurEur.json();
    expect(jNurEur.code).toBe("DATEV_NUR_EUR_UNTERSTUETZT");
    expect(jNurEur.fehler).toContain("DATEV EXTF unterstützt ausschließlich Buchungen in EUR.");

    // Gemischte Währungen -> GEMISCHTE_WAEHRUNGEN
    await store.setJSON(ABRECHNUNG_ZUSTAND_KEY, zustandErstellen({
      rechnungen: [
        {
          id: "r-eur",
          rechnungsNummer: "RE-2026-900001",
          mandantId: "m-eur",
          ausgestelltAm: "2026-12-01",
          faelligAm: "2026-12-15",
          nettoCent: 10000,
          bruttoCent: 11900,
          waehrung: "EUR",
          istEntwurf: false,
          istTestrechnung: false,
        },
        {
          id: "r-usd",
          rechnungsNummer: "RE-2026-900002",
          mandantId: "m-usd",
          ausgestelltAm: "2026-12-02",
          faelligAm: "2026-12-16",
          nettoCent: 10000,
          bruttoCent: 10000,
          waehrung: "USD",
          istEntwurf: false,
          istTestrechnung: false,
        },
      ],
    }));
    const rMix = await abrechnungBehandeln(
      new Request(`http://${WIRT}/api/abrechnung/uebersicht?jahr=2026`, {
        headers: { host: WIRT },
      }),
      baueDeps(),
    );
    expect(rMix.status).toBe(422);
    const jMix = await rMix.json();
    expect(jMix.code).toBe("GEMISCHTE_WAEHRUNGEN");
    expect(jMix.fehler).toContain("Gemischte Währungen erkannt");

    // Ungültige Währung -> WAEHRUNG_UNGUELTIG & interner DATEV-Strukturfehler direkt über exportFehlerText
    expect(exportFehlerText(new Error("WAEHRUNG_UNGUELTIG"))).toContain("Ungültiger Währungscode");
    expect(exportFehlerText(new Error("DATEV_WAEHRUNG_SPALTE_FEHLT"))).toContain("Währungsspalte fehlt");
  });

  it("CSV-Kontoauszug: erkennt den deutschen Spaltenkopf „E-Referenz“ (ereferenz)", () => {
    const res = csvKontoauszugParsen("Buchungstag;Betrag;E-Referenz\n2026-12-28;119,00;E2E-DE-001");
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.eintraege[0].endToEndId).toBe("E2E-DE-001");
  });
});
