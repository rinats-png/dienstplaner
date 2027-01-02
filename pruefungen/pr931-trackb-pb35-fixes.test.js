/* ==========================================================================
   PR #931 (Track B + PB-35 Fixes) — Verifikation aller 9 behobenen Lücken:
     1. W-R18[1] + W-R10[0]: TrackBRechnungenListe (GET /api/abrechnung/rechnungen,
        Siegelprüfung, Demo-Isolation, Fehlerzustand, Download), einheitlicher
        PDF-/XRechnung-Weg in betreiberrechnungen.jsx (akt.rechnungPDF nur für
        Altbestand (!trackB), Word nur für Altbestand).
     2. W-R18 P3: Getrennte 2FA-Codes für Mahnstopp/Mahnentwurf vs. Korrekturen.
     3. W-R16[1]: Button „Mahnentwurf anlegen“ (POST aktion: "entwurf"),
        disabled bei Mahnstopp/Klärung/Demo; Live-Versand strikt gesperrt.
     4. W-R07[0]: mandatsRef/sepaEinzug/endToEndId-Projektion in
        ABRECHNUNG_ZUSTAND_KEY & korrektur-mahnwesen + <cac:PaymentMandate><cbc:ID>
        (BT-89) & PaymentID (BT-83) nach PayeeFinancialAccount in UBL 2.1.
     5. W-R08[0]: Listenroute GET /api/abrechnung/rechnungen liefert ehrliches
        siegelStatus: "unprueft_liste" bzw. geprüfte Siegel bei ?pruefeSiegel=1.
     6. W-R02[1]: excelV4ImportUebernehmen gibt ohne zielDepot tief gefrorene
        Arrays mit persistiert: false zurück und weist ungültiges zielDepot ab.
     7. PB-35-F1: Sichtbare Fehlermeldung bei fehlgeschlagenem GET in
        BranchenregelwerkeEditor + Read-Only-Anzeige von tarifdatenKatalog.
     8. PB-35-F2: versionsKette/versionsAuswahl auf speichern, importieren und
        loeschen in /api/branchenregelwerke + Stichtagsprüfung bei loeschen.
   Ausschließlich synthetische Daten.
   ========================================================================== */
import { describe, it, expect, vi, beforeAll, afterAll, afterEach } from "vitest";
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { readFileSync } from "node:fs";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

import {
  TrackBRechnungenListe,
  istTrackBRechnung,
  abrechnungDokumentHerunterladen,
} from "../src/ansichten/betreiberrechnungen.jsx";
import {
  OffenePostenExportPanel,
  ABRECHNUNG_SCHALTER_STANDARD,
} from "../src/komponenten/abrechnung/offene-posten-export-panel.jsx";
import {
  abrechnungBehandeln,
  ABRECHNUNG_SPERREN,
} from "../server/funktionen/abrechnung.mjs";
import { zustandErstellen } from "../server/lib/abrechnung/korrektur-mahnwesen.mjs";
import { xrechnungXmlErzeugen } from "../server/lib/abrechnung/rechnung-pdf-erechnung.mjs";
import { excelV4ImportUebernehmen } from "../server/lib/abrechnung/excel-v4-import.mjs";
import { ABRECHNUNG_ZUSTAND_KEY } from "../server/lib/bank/bank-abgleich.mjs";
import { vorlageKlonen } from "../server/lib/branchenregelwerke.mjs";

const WURZEL = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const lies = (rel) => readFileSync(path.join(WURZEL, rel), "utf8");
const WIRT = "127.0.0.1:3000";
const FEST_ISO = "2026-12-28T12:00:00.000Z";

function erstelleStore() {
  const map = new Map();
  return {
    map,
    async get(k, opts) {
      if (!map.has(k)) return null;
      const v = map.get(k);
      if (opts && opts.type === "json") return JSON.parse(JSON.stringify(v));
      return v;
    },
    async setJSON(k, v) {
      map.set(k, JSON.parse(JSON.stringify(v)));
    },
    async setJSONWennNeu(k, v) {
      if (map.has(k)) return false;
      map.set(k, JSON.parse(JSON.stringify(v)));
      return true;
    },
    async list({ prefix = "" } = {}) {
      return { blobs: [...map.keys()].filter((k) => k.startsWith(prefix)).map((key) => ({ key })) };
    },
    async delete(k) {
      map.delete(k);
    },
  };
}

function baueReq(pfad, { methode = "GET", body } = {}) {
  const init = {
    method: methode,
    headers: {
      host: WIRT,
      origin: `http://${WIRT}`,
      ...(body !== undefined ? { "content-type": "application/json" } : {}),
    },
  };
  if (body !== undefined) init.body = JSON.stringify(body);
  return new Request(`http://${WIRT}${pfad}`, init);
}

function erstelleHooksTreiber() {
  const states = [];
  const callbacks = [];
  const effects = [];
  let cursor = 0;
  let cbCursor = 0;
  let effectCursor = 0;

  const reactMock = {
    createElement: h,
    isValidElement: (x) => Boolean(x && typeof x === "object" && "$$typeof" in x),
    cloneElement: (el, props) => ({ ...el, props: { ...el.props, ...props } }),
    useId: () => "pr931-id",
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
    useCallback: (fn, deps) => {
      const idx = cbCursor;
      cbCursor += 1;
      const alt = callbacks[idx];
      const geaendert = !alt
        || !Array.isArray(deps)
        || !Array.isArray(alt.deps)
        || deps.length !== alt.deps.length
        || deps.some((d, i) => !Object.is(d, alt.deps[i]));
      if (geaendert) callbacks[idx] = { fn, deps };
      return callbacks[idx].fn;
    },
    useMemo: (fn) => fn(),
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
    cbCursor = 0;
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

function findeAlle(knoten, praedikat, ergebnis = []) {
  if (!knoten || typeof knoten !== "object") return ergebnis;
  if (Array.isArray(knoten)) {
    for (const k of knoten) findeAlle(k, praedikat, ergebnis);
    return ergebnis;
  }
  if (praedikat(knoten)) ergebnis.push(knoten);
  if (knoten.props && knoten.props.children) findeAlle(knoten.props.children, praedikat, ergebnis);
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

describe("PR #931 W-R18[1] + W-R10[0]: TrackBRechnungenListe & einheitlicher Download-Weg", () => {
  it("hält alle harten kommerziellen Schalter strikt geschlossen", () => {
    for (const val of Object.values(ABRECHNUNG_SPERREN)) {
      expect(val).toBe(false);
    }
    for (const val of Object.values(ABRECHNUNG_SCHALTER_STANDARD)) {
      expect(val).toBe(false);
    }
  });

  it("erkennt Track-B-Rechnungen zuverlässig und trennt Altbestand sauber ab", () => {
    expect(istTrackBRechnung({ nummer: "TEST-2026-0001" })).toBe(true);
    expect(istTrackBRechnung({ nummer: "ENTWURF-2026-0002" })).toBe(true);
    expect(istTrackBRechnung({ nummer: "RE-2026-0003" })).toBe(true);
    expect(istTrackBRechnung({ nummer: "LEGACY-1", siegel: "a".repeat(64) })).toBe(true);
    expect(istTrackBRechnung({ nummer: "LEGACY-1", bruttoCent: 11900 })).toBe(true);
    expect(istTrackBRechnung({ nummer: "LEGACY-1", vertragId: "v-1" })).toBe(true);
    expect(istTrackBRechnung({ nummer: "R-2026-ALT", mandant: "Altbetrieb" })).toBe(false);
  });

  it("trennt Track-B-Downloadweg strikt von Altbestand-PDF und hält Crystal-1.5-Hygiene ein", () => {
    const src = lies("src/ansichten/betreiberrechnungen.jsx");
    expect(src).toMatch(/!trackB && typeof akt\?\.rechnungPDF === "function"/);
    expect(src).toMatch(/!trackB && typeof akt\?\.rechnungWord === "function"/);
    expect(src).toContain("/rechnungen?nummer=");
    expect(src).toContain("TrackBRechnungenListe");
    expect(src.slice(src.indexOf("export function TrackBRechnungenListe"))).not.toContain("akt.rechnungPDF");
    expect(src).not.toContain("\u2713");
    expect(src).not.toContain("\u2715");

    const abTrackB = src.slice(src.indexOf("export function istTrackBRechnung"), src.indexOf("export function BetreiberRechnungen"));
    expect(abTrackB.length).toBeGreaterThan(200);
    expect(abTrackB).not.toMatch(/style\s*=\s*\{\{/);
    expect(abTrackB).not.toMatch(/#[0-9a-fA-F]{3,8}\b|\b(?:rgb|rgba|hsl|hsla|oklch)\(/i);
    expect(abTrackB).not.toMatch(/box-shadow|boxShadow|dangerouslySetInnerHTML|innerHTML/);
  });

  it("macht 0 Fetches im Demo-Modus und rendert SSR-sicher", () => {
    const fetchSpy = vi.fn(() => { throw new Error("fetch im Demo-Modus verboten"); });
    vi.stubGlobal("fetch", fetchSpy);
    const html = renderToStaticMarkup(h(TrackBRechnungenListe, { demo: true, standardMonat: "2026-12" }));
    expect(fetchSpy).not.toHaveBeenCalled();
    expect(html).toContain("Demo-Ansicht");
    expect(html).toContain("Keine Abrechnungsrechnungen");
  });

  it("lädt Liste über GET /api/abrechnung/rechnungen, prüft Siegel über ?pruefeSiegel=1 und zeigt Fehler sichtbar", async () => {
    let aufruf = 0;
    const fetchSpy = vi.fn(async (url) => {
      aufruf += 1;
      if (aufruf === 1) {
        return {
          ok: true,
          json: async () => ({
            ok: true,
            daten: {
              eintraege: [{
                id: "TEST-2026-0001",
                rechnungsNummer: "TEST-2026-0001",
                mandantId: "m-alpha",
                ausgestelltAm: "2026-12-28",
                faelligAm: "2027-01-11",
                bruttoCent: 23800,
                mandatsRef: "MAND-UI-01",
                istTestrechnung: true,
                siegelStatus: "unprueft_liste",
              }],
              siegelPruefung: { geprueft: false, status: "unprueft_liste" },
            },
          }),
        };
      }
      if (String(url).includes("pruefeSiegel=1")) {
        return {
          ok: true,
          json: async () => ({
            ok: true,
            daten: {
              eintraege: [{
                id: "TEST-2026-0001",
                rechnungsNummer: "TEST-2026-0001",
                mandantId: "m-alpha",
                ausgestelltAm: "2026-12-28",
                faelligAm: "2027-01-11",
                bruttoCent: 23800,
                istTestrechnung: true,
                siegelStatus: "gueltig",
              }],
              siegelPruefung: { geprueft: true, ok: true, gueltig: 1, ungueltig: 0, nichtGefunden: 0 },
            },
          }),
        };
      }
      return {
        ok: false,
        status: 500,
        json: async () => ({ ok: false, fehler: "Serverfehler Test" }),
      };
    });
    vi.stubGlobal("fetch", fetchSpy);

    const treiber = erstelleHooksTreiber();
    vi.resetModules();
    vi.doMock("react", () => ({ default: treiber.reactMock, ...treiber.reactMock }));
    const mod = await import("../src/ansichten/betreiberrechnungen.jsx");

    treiber.render(mod.TrackBRechnungenListe, { demo: false, standardMonat: "2026-12", refreshKey: 0 });
    await new Promise((r) => setTimeout(r, 0));
    let baum = treiber.render(mod.TrackBRechnungenListe, { demo: false, standardMonat: "2026-12", refreshKey: 0 });
    expect(fetchSpy.mock.calls[0][0]).toBe("/api/abrechnung/rechnungen");
    const txt1 = textInhalt(baum);
    expect(txt1).toContain("TEST-2026-0001");
    expect(txt1).toContain("Siegel ungeprüft");
    expect(txt1).toContain("MAND-UI-01");

    const siegelBtn = findeAlle(baum, (el) => el?.props && textInhalt(el.props.children) === "Siegel prüfen" && typeof el.props.onClick === "function")[0];
    await siegelBtn.props.onClick();
    baum = treiber.render(mod.TrackBRechnungenListe, { demo: false, standardMonat: "2026-12", refreshKey: 0 });
    expect(fetchSpy.mock.calls[1][0]).toBe("/api/abrechnung/rechnungen?pruefeSiegel=1");
    expect(textInhalt(baum)).toContain("Siegel gültig");
    expect(textInhalt(baum)).toContain("Siegel geprüft (1)");

    const refreshBtn = findeAlle(baum, (el) => el?.props && textInhalt(el.props.children) === "Aktualisieren" && typeof el.props.onClick === "function")[0];
    await refreshBtn.props.onClick();
    baum = treiber.render(mod.TrackBRechnungenListe, { demo: false, standardMonat: "2026-12", refreshKey: 0 });
    expect(textInhalt(baum)).toContain("Serverfehler Test");
  });

  it("lädt PDF/XRechnung über die einheitliche Billing-Route und lehnt ungültige Formate/404 ab", async () => {
    const fetchSpy = vi.fn(async (url) => {
      if (String(url).includes("TEST-404")) {
        return { ok: false, status: 404, headers: { get: () => "application/json" }, json: async () => ({ ok: false }) };
      }
      return {
        ok: true,
        status: 200,
        headers: { get: () => "application/json" },
        json: async () => ({
          ok: true,
          daten: {
            dateiname: "TEST-2026-0001.xml",
            mime: "application/xml; charset=utf-8",
            kodierung: "utf8",
            inhalt: "<Invoice/>",
          },
        }),
      };
    });
    vi.stubGlobal("fetch", fetchSpy);

    const erg = await abrechnungDokumentHerunterladen({ nummer: "TEST-2026-0001", format: "xrechnung" });
    expect(erg).toEqual({ dateiname: "TEST-2026-0001.xml", format: "xrechnung" });
    expect(fetchSpy.mock.calls[0][0]).toBe("/api/abrechnung/rechnungen?nummer=TEST-2026-0001&format=xrechnung");
    await expect(abrechnungDokumentHerunterladen({ nummer: "TEST-2026-0001", format: "doc" })).rejects.toThrow(/Erlaubte Formate/);
    await expect(abrechnungDokumentHerunterladen({ nummer: "TEST-404", format: "pdf" })).rejects.toThrow(/Altbestand/);
  });
});

describe("PR #931 W-R18 zweifaktorCode-Split + W-R16[1] Mahnentwurf-Button", () => {
  it("trennt 2FA-State zwischen Mahnwesen und Korrektur und sendet aktion: 'entwurf'", async () => {
    const fetchSpy = vi.fn(async () => ({
      ok: true,
      json: async () => ({ ok: true, daten: { entwurf: { id: "mhe-1" }, versendet: false, liveFreigegeben: false } }),
    }));
    vi.stubGlobal("fetch", fetchSpy);

    const treiber = erstelleHooksTreiber();
    vi.resetModules();
    vi.doMock("react", () => ({ default: treiber.reactMock, ...treiber.reactMock }));
    const mod = await import("../src/komponenten/abrechnung/offene-posten-export-panel.jsx");

    const props = {
      demo: false,
      bereich: "offene-posten",
      initialDaten: {
        alterung: [],
        offenePosten: [
          { id: "re-open", rechnungsNummer: "RE-OPEN", kunde: "K1", offenEuro: 100, mahnstopp: false, inKlaerung: false },
          { id: "re-stop", rechnungsNummer: "RE-STOP", kunde: "K2", offenEuro: 200, mahnstopp: true, inKlaerung: false },
        ],
      },
    };

    let baum = treiber.render(mod.OffenePostenExportPanel, props);
    const zfaFelder = findeAlle(baum, (el) => el?.props?.placeholder === "6-stelliger Code" && typeof el.props.onChange === "function");
    expect(zfaFelder).toHaveLength(2);

    // Nur oberes Feld (Mahnstopp & Entwurf) befüllen -> unteres Korrektur-Feld bleibt leer
    zfaFelder[0].props.onChange({ target: { value: "654321" } });
    baum = treiber.render(mod.OffenePostenExportPanel, props);
    const zfaNachher = findeAlle(baum, (el) => el?.props?.placeholder === "6-stelliger Code");
    expect(zfaNachher[0].props.value).toBe("654321");
    expect(zfaNachher[1].props.value).toBe("");

    // Mahnentwurf-Buttons: aktiv für re-open, disabled für re-stop
    const entwurfBtns = findeAlle(baum, (el) => el?.props && textInhalt(el.props.children) === "Mahnentwurf anlegen");
    expect(entwurfBtns).toHaveLength(2);
    expect(entwurfBtns[0].props.disabled).toBe(false);
    expect(entwurfBtns[1].props.disabled).toBe(true);

    await entwurfBtns[0].props.onClick();
    expect(fetchSpy).toHaveBeenCalledTimes(1);
    const [url, opt] = fetchSpy.mock.calls[0];
    expect(url).toBe("/api/abrechnung/mahnwesen");
    expect(opt.method).toBe("POST");
    expect(JSON.parse(opt.body)).toEqual({
      aktion: "entwurf",
      rechnungId: "re-open",
      zweifaktorCode: "654321",
    });

    // Live-Mahnversand bleibt strikt deaktiviert
    const liveBtn = findeAlle(baum, (el) => el?.props && textInhalt(el.props.children) === "Live-Mahnversand gesperrt")[0];
    expect(liveBtn.props.disabled).toBe(true);
  });
});

describe("PR #931 W-R07[0] + W-R08[0]: SEPA-Projektion, BT-89/BT-83 XML & Listen-Siegelprüfung", () => {
  it("behält mandatsRef, sepaEinzug und endToEndId in zustandErstellen und emittiert PaymentMandate nach PayeeFinancialAccount", () => {
    const z = zustandErstellen({
      rechnungen: [{
        id: "r-sepa",
        mandantId: "m-1",
        rechnungsNummer: "TEST-2026-0099",
        ausgestelltAm: "2026-12-28",
        nettoCent: 10000,
        bruttoCent: 11900,
        mandatsRef: "MAND-TEST-099\u0000",
        sepaEinzug: true,
        endToEndId: "E2E-TEST-099",
      }],
    });
    expect(z.rechnungen[0]).toMatchObject({
      mandatsRef: "MAND-TEST-099",
      sepaEinzug: true,
      endToEndId: "E2E-TEST-099",
    });

    const xmlErg = xrechnungXmlErzeugen({
      nummer: "TEST-2026-0099",
      datum: "2026-12-28",
      faellig: "2027-01-11",
      mandant: "Klinik Test GmbH",
      strasse: "Alsterufer 1",
      plz: "20354",
      ort: "Hamburg",
      land: "DE",
      endpointId: "ap@example.test",
      endpointScheme: "EM",
      leitwegId: "992-54321-01",
      mandatsRef: "MAND-TEST-099",
      sepaEinzug: true,
      endToEndId: "E2E-TEST-099",
      steuersatz: 19,
      nettoCent: 10000,
      steuerCent: 1900,
      bruttoCent: 11900,
      betreiber: {
        firma: "CENTRIC Test GmbH",
        strasse: "Musterstraße 1",
        plz: "10115",
        ort: "Berlin",
        land: "DE",
        ustId: "DE123456789",
        iban: "DE89370400440532013000",
        bic: "COBADEFFXXX",
        email: "seller@example.test",
        endpointId: "seller@example.test",
        endpointScheme: "EM",
        telefon: "+49 30 123456",
      },
      positionen: [{ text: "Basis", mengeZahl: 1, einzelCent: 10000 }],
    }, { zeit: FEST_ISO });

    const xml = xmlErg.xml;
    expect(xml).toContain("<cbc:PaymentMeansCode>59</cbc:PaymentMeansCode>");
    expect(xml).toContain("<cbc:PaymentID>E2E-TEST-099</cbc:PaymentID>");
    expect(xml).toContain("<cac:PaymentMandate>\n      <cbc:ID>MAND-TEST-099</cbc:ID>\n    </cac:PaymentMandate>");
    expect(xml.indexOf("<cac:PayeeFinancialAccount>")).toBeLessThan(xml.indexOf("<cac:PaymentMandate>"));

    // Ohne mandatsRef/endToEndId: PaymentMeansCode 58, PaymentID = nummer, kein PaymentMandate
    const xmlOhne = xrechnungXmlErzeugen({
      nummer: "TEST-2026-0100",
      datum: "2026-12-28",
      faellig: "2027-01-11",
      mandant: "Klinik Test GmbH",
      strasse: "Alsterufer 1",
      plz: "20354",
      ort: "Hamburg",
      land: "DE",
      endpointId: "ap@example.test",
      endpointScheme: "EM",
      leitwegId: "992-54321-01",
      steuersatz: 19,
      nettoCent: 10000,
      steuerCent: 1900,
      bruttoCent: 11900,
      betreiber: {
        firma: "CENTRIC Test GmbH",
        strasse: "Musterstraße 1",
        plz: "10115",
        ort: "Berlin",
        land: "DE",
        ustId: "DE123456789",
        iban: "DE89370400440532013000",
        email: "seller@example.test",
        endpointId: "seller@example.test",
        endpointScheme: "EM",
        telefon: "+49 30 123456",
      },
      positionen: [{ text: "Basis", mengeZahl: 1, einzelCent: 10000 }],
    }, { zeit: FEST_ISO }).xml;
    expect(xmlOhne).toContain("<cbc:PaymentMeansCode>58</cbc:PaymentMeansCode>");
    expect(xmlOhne).toContain("<cbc:PaymentID>TEST-2026-0100</cbc:PaymentID>");
    expect(xmlOhne).not.toContain("<cac:PaymentMandate>");
  });

  it("projiziert mandatsRef/endToEndId in ABRECHNUNG_ZUSTAND_KEY und prüft Siegel auf der Listenroute", async () => {
    const store = erstelleStore();
    const deps = {
      store,
      jetztIso: FEST_ISO,
      sitzungLesenFn: async () => ({ sitzung: { rolle: "betreiber", konto: "k-pr931-betreiber", zweifaktor: true } }),
      sitzungBeendenFn: async () => {},
      merkmalAusFn: () => "merkmal-pr931",
      betreiberPflichtFn: () => true,
      faktorPruefFn: async () => ({ aktiv: true }),
      bremseFn: async () => ({ frei: true, wartet: 0 }),
      herkunftFn: (req) => req.headers.get("origin") === `http://${WIRT}`,
      protokollFn: async () => {},
    };

    const rPost = await abrechnungBehandeln(baueReq("/api/abrechnung/rechnungen", {
      methode: "POST",
      body: {
        modus: "test",
        rechnung: {
          art: "einmalig",
          mandantId: "m-p931",
          vertragId: "v-p931",
          abrechnungsMonat: "2026-12",
          ausstellungsDatum: "2026-12-28",
          ustSatz: 19,
          mandatsRef: "MAND-P931-01",
          sepaEinzug: true,
          endToEndId: "E2E-P931-01",
          betreiber: { firma: "CENTRIC Test", anschrift: "Musterstr. 1, 10115 Berlin" },
          positionen: [{ text: "Testpaket", mengeZahl: 1, einzelCent: 10000 }],
        },
      },
    }), deps);
    expect(rPost.status).toBe(201);
    const nr = (await rPost.json()).daten.rechnung.nummer;

    const zustand = await store.get(ABRECHNUNG_ZUSTAND_KEY, { type: "json" });
    const proj = zustand.rechnungen.find((r) => r.rechnungsNummer === nr);
    expect(proj).toMatchObject({
      mandatsRef: "MAND-P931-01",
      sepaEinzug: true,
      endToEndId: "E2E-P931-01",
    });

    // Listenroute ohne pruefeSiegel -> ehrlich unprueft_liste
    const rUnpr = await abrechnungBehandeln(baueReq("/api/abrechnung/rechnungen"), deps);
    expect(rUnpr.status).toBe(200);
    const jUnpr = await rUnpr.json();
    expect(jUnpr.daten.siegelPruefung).toMatchObject({ geprueft: false, status: "unprueft_liste" });
    expect(jUnpr.daten.eintraege[0].siegelStatus).toBe("unprueft_liste");

    // Ungültiges pruefeSiegel -> 422
    const rBad = await abrechnungBehandeln(baueReq("/api/abrechnung/rechnungen?pruefeSiegel=invalid"), deps);
    expect(rBad.status).toBe(422);

    // Mit pruefeSiegel=1 -> gueltig
    const rOk = await abrechnungBehandeln(baueReq("/api/abrechnung/rechnungen?pruefeSiegel=1"), deps);
    expect(rOk.status).toBe(200);
    const jOk = await rOk.json();
    expect(jOk.daten.siegelPruefung).toMatchObject({
      geprueft: true, ok: true, vollstaendig: true, warnung: false, gueltig: 1, ungueltig: 0, fehler: 0, nichtGefunden: 0, nichtGeprueftLimit: 0,
    });
    expect(jOk.daten.eintraege[0].siegelStatus).toBe("gueltig");

    // Manipuliertes Einzelrechnungs-Siegel -> ungueltig
    const rawKey = `abrechnung:rechnung:${nr}`;
    const orig = await store.get(rawKey, { type: "json" });
    await store.setJSON(rawKey, { ...orig, bruttoCent: orig.bruttoCent + 1 });
    const rTamper = await abrechnungBehandeln(baueReq("/api/abrechnung/rechnungen?pruefeSiegel=1"), deps);
    expect(rTamper.status).toBe(200);
    const jTamper = await rTamper.json();
    expect(jTamper.daten.siegelPruefung).toMatchObject({ geprueft: true, ok: false, warnung: false, gueltig: 0, ungueltig: 1 });
    expect(jTamper.daten.eintraege[0].siegelStatus).toBe("ungueltig");

    // Fehlender Einzelbeleg -> ok: false, warnung: true (nie irreführend grün)
    await store.setJSON(rawKey, orig);
    await store.delete(rawKey);
    const rMissing = await abrechnungBehandeln(baueReq("/api/abrechnung/rechnungen?pruefeSiegel=1"), deps);
    expect(rMissing.status).toBe(200);
    const jMissing = await rMissing.json();
    expect(jMissing.daten.siegelPruefung).toMatchObject({ geprueft: true, ok: false, warnung: true, gueltig: 0, nichtGefunden: 1 });
    expect(jMissing.daten.eintraege[0].siegelStatus).toBe("nicht_gefunden");
  });
});

describe("PR #931 W-R02[1]: excelV4ImportUebernehmen ohne zielDepot & Depot-Validierung", () => {
  it("liefert ohne zielDepot tief gefrorene Arrays mit persistiert: false und lehnt ungültiges zielDepot ab", () => {
    const vorschau = {
      ok: true,
      quelleHash: "b".repeat(64),
      fehler: [],
      dubletten: [],
      blaetter: {
        Kunden: { eintraege: [{ kundeId: "K-1", meta: { hinweis: "ok" } }] },
        Vertraege: { eintraege: [{ vertragId: "V-1" }] },
      },
    };
    const ohneDepot = excelV4ImportUebernehmen(vorschau, { bestaetigt: true, modus: "test" });
    expect(ohneDepot.ok).toBe(true);
    expect(ohneDepot.ausgefuehrt).toBe(true);
    expect(ohneDepot.persistiert).toBe(false);
    expect(Object.isFrozen(ohneDepot.kunden)).toBe(true);
    expect(Object.isFrozen(ohneDepot.kunden[0].meta)).toBe(true);
    expect(Object.isFrozen(ohneDepot.vertraege)).toBe(true);

    expect(excelV4ImportUebernehmen(vorschau, { bestaetigt: true, modus: "test", zielDepot: [] }).code).toBe("ZIELDEPOT_UNGUELTIG");
    expect(excelV4ImportUebernehmen(vorschau, { bestaetigt: true, modus: "test", zielDepot: { kunden: "kaputt" } }).code).toBe("ZIELDEPOT_UNGUELTIG");

    const depot = { kunden: [], vertraege: [], importHistorie: [] };
    const mitDepot = excelV4ImportUebernehmen(vorschau, { bestaetigt: true, modus: "test", zielDepot: depot });
    expect(mitDepot.ok).toBe(true);
    expect(mitDepot.persistiert).toBe(true);
    expect(mitDepot.kunden).toBeUndefined();
    expect(depot.kunden).toHaveLength(1);
  });
});

describe("PR #931 PB-35-F1 & PB-35-F2: Branchenregelwerke Editor & Backend", () => {
  let wurzel;
  let zustand;
  let handler;
  let token;

  beforeAll(async () => {
    wurzel = await mkdtemp(path.join(tmpdir(), "dp-pr931-"));
    zustand = `${wurzel}-zustand`;
    process.env.CENTRIC_DATEN = wurzel;
    process.env.CENTRIC_ZUSTAND = zustand;
    process.env.CENTRIC_ABLAGE = "dateien";
    process.env.CENTRIC_PFEFFER = "pfeffer-pr931-nur-test-0123456789";
    const schutz = await import("../server/lib/schutz.mjs");
    for (const art of Object.keys(schutz.GRENZEN)) {
      schutz.GRENZEN[art] = { ...schutz.GRENZEN[art], versuche: 100000 };
    }
    const { getStore } = await import("../server/lib/ablage.mjs");
    const B = await import("../server/lib/bestand.mjs");
    const G = await import("../server/lib/gestalt.mjs");
    const { sitzungAnlegen } = await import("../server/lib/sitzungen.mjs");
    handler = (await import("../server/funktionen/branchenregelwerke.mjs")).default;
    const bestand = G.personenAngleichen(G.uebergabenAngleichen({
      version: 9,
      mandanten: [{
        id: "m-p931",
        name: "Testbetrieb",
        einheiten: [],
        personen: [{ id: "l1", vorname: "Ada", nachname: "Test", rolle: "leitung", status: "aktiv" }],
        dienstarten: [],
        abwesenheiten: [],
      }],
    }));
    await B.bestandSchreiben(getStore({ name: "centric", consistency: "strong" }), "pr931-br", bestand, { durch: "Pruefung" });
    token = (await sitzungAnlegen({
      bestand: "pr931-br",
      name: "Test Leitung",
      rolle: "leitung",
      person: "l1",
      betrieb: 0,
      mandantId: "m-p931",
    }, 3600 * 1000)).token;
  }, 60000);

  afterAll(async () => {
    for (const d of [wurzel, zustand]) if (d) await rm(d, { recursive: true, force: true });
    delete process.env.CENTRIC_ZUSTAND;
  });

  const anfrage = async (body) => {
    const req = new Request(`http://${WIRT}/api/branchenregelwerke`, {
      method: "POST",
      headers: {
        host: WIRT,
        origin: `http://${WIRT}`,
        "content-type": "application/json",
        authorization: `Bearer ${token}`,
      },
      body: JSON.stringify(body),
    });
    const res = await handler(req);
    return { status: res.status, daten: await res.json() };
  };

  it("PB-35-F1: zeigt GET-Fehler sichtbar als Alert an und blendet tarifdatenKatalog read-only ein", async () => {
    const treiber = erstelleHooksTreiber();
    vi.resetModules();
    vi.doMock("react", () => ({ default: treiber.reactMock, ...treiber.reactMock }));
    const { BranchenregelwerkeEditor } = await import("../src/ansichten/BranchenregelwerkeEditor.jsx");

    const apiFail = vi.fn(async () => ({
      ok: false,
      status: 503,
      json: async () => ({ ok: false, fehler: "Speicher vorübergehend nicht erreichbar." }),
    }));
    treiber.render(BranchenregelwerkeEditor, {
      sitz: { person: { rolle: "leitung" } },
      apiFetch: apiFail,
      stichtag: "2026-12-28",
    });
    await new Promise((r) => setTimeout(r, 0));
    let baum = treiber.render(BranchenregelwerkeEditor, {
      sitz: { person: { rolle: "leitung" } },
      apiFetch: apiFail,
      stichtag: "2026-12-28",
    });
    expect(textInhalt(baum)).toContain("Speicher vorübergehend nicht erreichbar.");

    const apiOk = vi.fn(async () => ({
      ok: true,
      status: 200,
      json: async () => ({
        ok: true,
        regelwerke: [],
        tarifdatenKatalog: {
          pruefstatus: "vorlaeufig",
          sperrt: false,
          pakete: { industrie: {}, pflege: {} },
          bdsw: { laenderGesamt: 16 },
        },
      }),
    }));
    treiber.render(BranchenregelwerkeEditor, {
      sitz: { person: { rolle: "leitung" } },
      apiFetch: apiOk,
      stichtag: "2026-12-29",
    });
    await new Promise((r) => setTimeout(r, 0));
    baum = treiber.render(BranchenregelwerkeEditor, {
      sitz: { person: { rolle: "leitung" } },
      apiFetch: apiOk,
      stichtag: "2026-12-29",
    });
    expect(textInhalt(baum)).not.toContain("Speicher vorübergehend nicht erreichbar.");
    expect(textInhalt(baum)).toContain("Tarifdaten-Referenzregister (nur lesend)");
    expect(textInhalt(baum)).toContain("Sicherheitsgewerbe-Länderregister: 16 Länder");
  });

  it("PB-35 (Demo auto-GET): lädt GET /api/branchenregelwerke im Demobetrieb lesend und hält alle Schreibaktionen gesperrt", async () => {
    const treiber = erstelleHooksTreiber();
    vi.resetModules();
    vi.doMock("react", () => ({ default: treiber.reactMock, ...treiber.reactMock }));
    const { BranchenregelwerkeEditor } = await import("../src/ansichten/BranchenregelwerkeEditor.jsx");

    const apiDemo = vi.fn(async (_url, opt = {}) => ({
      ok: true,
      status: 200,
      json: async () => ({
        ok: true,
        regelwerke: [],
        // Defense-in-depth: selbst ein fehlerhaftes darfSchreiben=true darf im Demomodus nichts öffnen.
        darfSchreiben: opt.method === "GET",
        tarifdatenKatalog: {
          pruefstatus: "vorlaeufig",
          sperrt: false,
          pakete: { pflege: {} },
          bdsw: { laenderGesamt: 16 },
        },
      }),
    }));

    const demoSitz = { demo: true, rolle: "leitung", person: { rolle: "leitung" } };
    treiber.render(BranchenregelwerkeEditor, {
      sitz: demoSitz,
      apiFetch: apiDemo,
      stichtag: "2026-12-29",
    });
    await new Promise((r) => setTimeout(r, 0));
    const baum = treiber.render(BranchenregelwerkeEditor, {
      sitz: demoSitz,
      apiFetch: apiDemo,
      stichtag: "2026-12-29",
    });

    expect(apiDemo).toHaveBeenCalledTimes(1);
    expect(apiDemo.mock.calls[0][0]).toBe("/api/branchenregelwerke?stichtag=2026-12-29");
    expect(apiDemo.mock.calls[0][1]?.method).toBe("GET");

    const txt = textInhalt(baum);
    expect(txt).toContain("Tarifdaten-Referenzregister (nur lesend)");
    expect(txt).toContain("Sicherheitsgewerbe-Länderregister: 16 Länder");
    expect(txt).toContain("Nur-Lesen-Ansicht:");

    const speichernBtn = findeAlle(baum, (el) => el?.props && textInhalt(el.props.children).trim() === "Speichern")[0];
    const pruefenBtn = findeAlle(baum, (el) => el?.props && textInhalt(el.props.children).trim() === "Gegen Server prüfen")[0];
    expect(speichernBtn?.props?.disabled).toBe(true);
    expect(pruefenBtn?.props?.disabled).toBe(true);
    expect(txt).not.toContain("Nachfolgefassung anlegen");
    expect(txt).not.toContain("Auf Grundgerüst zurücksetzen");
    expect(txt).not.toContain("Regelwerk löschen");

    await speichernBtn.props.onClick();
    expect(apiDemo).toHaveBeenCalledTimes(1);
  });

  it("PB-35-F2: liefert versionsKette/versionsAuswahl auf speichern, importieren und loeschen (inkl. Stichtag-Prüfung)", async () => {
    const rw = vorlageKlonen("bdsw-wach-sicherheit");
    rw.gueltigAb = "2026-01-01";
    rw.gueltigBis = "2027-12-31";

    const sp = await anfrage({ aktion: "speichern", regelwerk: rw, stichtag: "2026-12-28" });
    expect(sp.status).toBe(200);
    expect(sp.daten.versionsKette).toBeTruthy();
    expect(sp.daten.versionsAuswahl).toBeTruthy();
    expect(sp.daten.versionsAuswahl.code).toBe("AKTIV");

    const exp = await anfrage({ aktion: "exportieren", id: rw.id });
    expect(exp.status).toBe(200);

    const imp = await anfrage({ aktion: "importieren", paket: exp.daten.json, uebernehmen: false, stichtag: "2026-12-28" });
    expect(imp.status).toBe(200);
    expect(imp.daten.versionsAuswahl).toBeTruthy();

    const badLoesch = await anfrage({ aktion: "loeschen", id: rw.id, stichtag: "ungueltig" });
    expect([badLoesch.status, badLoesch.daten.code]).toEqual([422, "STICHTAG_UNGUELTIG"]);

    const okLoesch = await anfrage({ aktion: "loeschen", id: rw.id, stichtag: "2026-12-28" });
    expect(okLoesch.status).toBe(200);
    expect(okLoesch.daten.versionsKette).toBeTruthy();
    expect(okLoesch.daten.versionsAuswahl).toBeTruthy();
    expect(okLoesch.daten.ueberlappungen).toEqual([]);
  }, 60000);
});
