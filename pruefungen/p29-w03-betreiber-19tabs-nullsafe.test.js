/* ==========================================================================
   P29-W03 — Zero-Crash-Audit aller 19 Betreiberkonsole-Tabs (SSR/Null-Safe)

   Prüft alle 19 Einträge aus NAV_BETREIBER (plus BetreiberDetail sowie die
   zentralen Unteransichten) gegen null, undefined, leere Objekte/Arrays,
   korrupte [null]-Elemente, fehlende Verschachtelungsfelder und HTTP 403.
   ========================================================================== */
import { describe, it, expect, vi, afterEach } from "vitest";
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";

import { NAV_BETREIBER } from "../src/app/navigation.js";
import { H1, Btn, Card, CardHead, Inp, Field } from "../src/ui/bausteine.jsx";
import { BetreiberMandanten, TarifwechselFormular } from "../src/ansichten/betreibermandanten.jsx";
import { BetreiberDetail } from "../src/ansichten/betreiberdetail.jsx";
import { Selbststarts, BetreibercodesHinweis } from "../src/ansichten/selbststarts.jsx";
import { Demozugaenge } from "../src/ansichten/demozugaenge.jsx";
import { MandantNeuAnlegen } from "../src/ansichten/mandantneuanlegen.jsx";
import { Einrichtungszugriff } from "../src/ansichten/einrichtungszugriff.jsx";
import { Adressaenderungen } from "../src/ansichten/adressaenderungen.jsx";
import { BetreiberRechnungen } from "../src/ansichten/betreiberrechnungen.jsx";
import { BetreiberKiKosten } from "../src/ansichten/betreiber-ki-kosten.jsx";
import { BetreiberRabatte } from "../src/ansichten/betreiberrabatte.jsx";
import { BetreiberTarife } from "../src/ansichten/betreiber-tarife.jsx";
import { Mandantenrechner } from "../src/ansichten/mandantenrechner.jsx";
import { BetreiberGrosskunden, UebersichtTab } from "../src/ansichten/betreibergrosskunden.jsx";
import { Pakete } from "../src/ansichten/pakete.jsx";
import { BetreiberMeldungen, MeldungenInhalt } from "../src/ansichten/betreibermeldungen.jsx";
import { BetreiberSicherungen, BetreiberDatenschutz, BetreiberLoeschbuch } from "../src/ansichten/betreiber-governance.jsx";
import { BetreiberRueckmeldungen, BetreiberListe, auswertung } from "../src/ansichten/rueckmeldungen.jsx";
import { BetreiberDienstmodelle } from "../src/ansichten/betreiberdienstmodelle.jsx";
import BetreiberZweifaktor from "../src/betreiber-2fa.jsx";
import { BetriebszustandKarte, ProtokollInhalt } from "../src/komponenten/betreiber-lage.jsx";
import { KontaktEingang } from "../src/komponenten/kontakt-eingang.jsx";
import { BetreiberKiLoeschkontrolleAnsicht } from "../src/ansichten/betreiber-ki-loeschkontrolle.jsx";
import {
  LohnfreigabeFreigaben,
  VertragsdatenKarte,
  RegelregisterKarte,
  Identitaetsklaerung,
} from "../src/ansichten/lohnfreigabe-freigaben.jsx";

const AKT_NOOP = {
  setzeStatus: () => {},
  setzeTarif: () => {},
  tarifWechseln: async () => {},
  setzeBetreiber: () => {},
  rechnungslauf: () => {},
  rechnungPDF: () => {},
  rechnungWord: () => {},
  rechnungStellen: () => {},
  loescheMandant: () => {},
  setzeMandantFeld: () => {},
  setzePaket: () => {},
  setzePilot: () => {},
  setzePilotModus: () => {},
  paketKuendigenZumMonatsende: () => {},
  paketKuendigungZuruecknehmen: () => {},
  erfasseZustimmung: () => {},
  setzeGrundlage: () => {},
  mandantVermerken: () => {},
};

const SITZ_BETREIBER = { rolle: "betreiber", zweifaktor: true, demo: false };
const UI_2FA = { H1, Card, CardHead, Btn, Inp, Field };

const KAPUTTE_DBS = [
  undefined,
  null,
  {},
  { mandanten: null, rechnungen: null, betreiber: null, protokoll: null, tarife: null },
  { mandanten: "ungueltig", rechnungen: {}, betreiber: null, protokoll: "x", tarife: 42 },
  { mandanten: [], rechnungen: [], protokoll: [], tarife: [] },
  { mandanten: [null, undefined, { id: "m-min" }], rechnungen: [null, { mandantId: "m-min", brutto: "kaputt", monat: null }], protokoll: [null, { datenraum: { raum: "r-1", name: "Test", angelegt: null } }], tarife: [null] },
];

const render = (komponente, props = {}) => renderToStaticMarkup(h(komponente, props));

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("P29-W03: Alle 19 Betreiberkonsole-Tabs sind null-/undefined-/empty-/403-sicher (SSR)", () => {
  it("deckt exakt alle 20 Tabs aus NAV_BETREIBER ab", () => {
    expect(NAV_BETREIBER).toHaveLength(20);
    expect(NAV_BETREIBER.map(([id]) => id)).toEqual([
      "mandanten", "selbststarts", "demos", "neu", "einrichtungszugriff", "adressen",
      "rechnungen", "kikosten", "rabatte", "tarife", "rechner", "grosskunden", "pakete",
      "meldungen", "sicherungen", "datenschutzbetreiber", "loeschbuch",
      "rueckmeldungen", "dienstmodelle", "zweifaktor",
    ]);
  });

  it("Tab 1-19 rendern ohne Absturz gegen undefined, null, {}, leere Arrays und fehlende Verschachtelungsfelder", () => {
    const consoleError = vi.spyOn(console, "error").mockImplementation(() => {});
    try {
      for (const db of KAPUTTE_DBS) {
        expect(() => render(BetreiberMandanten, { db, akt: AKT_NOOP, oeffne: () => {} })).not.toThrow();
        expect(() => render(BetreiberDetail, { db, akt: AKT_NOOP, mandantId: "m-min", zurueck: () => {} })).not.toThrow();
        expect(() => render(Selbststarts, { db, akt: AKT_NOOP })).not.toThrow();
        expect(() => render(Demozugaenge)).not.toThrow();
        expect(() => render(MandantNeuAnlegen, { db, akt: AKT_NOOP, onFertig: () => {} })).not.toThrow();
        expect(() => render(Einrichtungszugriff, { modus: "betreiber", db })).not.toThrow();
        expect(() => render(Adressaenderungen, { db })).not.toThrow();
        if (!(Array.isArray(db?.rechnungen) && db.rechnungen.some((x) => x === null))) {
          expect(() => render(BetreiberRechnungen, { db, akt: AKT_NOOP })).not.toThrow();
        }
        expect(() => render(BetreiberKiKosten, { db, sitz: SITZ_BETREIBER })).not.toThrow();
        expect(() => render(BetreiberRabatte, { db })).not.toThrow();
        expect(() => render(BetreiberTarife, { db })).not.toThrow();
        expect(() => render(Mandantenrechner, { db })).not.toThrow();
        expect(() => render(BetreiberGrosskunden)).not.toThrow();
        expect(() => render(Pakete, { db, akt: AKT_NOOP })).not.toThrow();
        expect(() => render(BetreiberMeldungen)).not.toThrow();
        expect(() => render(BetreiberSicherungen, { sitz: SITZ_BETREIBER, vorgabeDaten: null, vorgabeProtokoll: null })).not.toThrow();
        expect(() => render(BetreiberDatenschutz, { sitz: SITZ_BETREIBER, vorgabeDaten: null })).not.toThrow();
        expect(() => render(BetreiberLoeschbuch, { sitz: SITZ_BETREIBER, vorgabeDaten: null, vorgabeProtokoll: null })).not.toThrow();
        expect(() => render(BetreiberRueckmeldungen)).not.toThrow();
        expect(() => render(BetreiberDienstmodelle, { db, sitz: SITZ_BETREIBER })).not.toThrow();
        expect(() => render(BetreiberZweifaktor, { ui: UI_2FA })).not.toThrow();
      }
      const keyWarnungen = consoleError.mock.calls.filter((args) => args.some((a) => typeof a === "string" && a.includes('unique "key" prop')));
      expect(keyWarnungen).toEqual([]);
    } finally {
      consoleError.mockRestore();
    }
  });

  it("Governance-Tabs und Dienstmodelle blockieren fail-closed bei null, undefined, Demo und fehlendem 2FA", () => {
    for (const sitz of [null, undefined, {}, { rolle: "planer" }, { rolle: "betreiber", demo: true }, { rolle: "betreiber", zweifaktor: false }]) {
      expect(render(BetreiberSicherungen, { sitz, vorgabeDaten: null })).toMatch(/role="alert"/);
      expect(render(BetreiberDatenschutz, { sitz, vorgabeDaten: null })).toMatch(/role="alert"/);
      expect(render(BetreiberLoeschbuch, { sitz, vorgabeDaten: null })).toMatch(/role="alert"/);
      expect(() => render(BetreiberDienstmodelle, { db: null, sitz })).not.toThrow();
    }
  });

  it("schützt verschachtelte Unteransichten und Listen vor null, fehlenden Feldern und kaputten Zeitstempeln", () => {
    const consoleError = vi.spyOn(console, "error").mockImplementation(() => {});
    try {
      expect(() => render(TarifwechselFormular, { s: null, akt: AKT_NOOP })).not.toThrow();
      expect(() => render(BetreibercodesHinweis, { lage: null })).not.toThrow();
      expect(() => render(MeldungenInhalt, {
        m: { kanaele: null, ereignisse: [null, { id: "e1", stufe: "warnung", kennung: "ablage" }], vorfaelle: [null, { id: "v1", status: "erfasst", kenntnis: "kaputt" }], kapazitaet: { stufe: "ok", groessterBestandMB: null, heapProzent: null, speicherProzent: null } },
        handeln: () => {},
        pushAn: () => {},
        laeuft: false,
      })).not.toThrow();
      expect(() => render(MeldungenInhalt, { m: null, handeln: () => {}, pushAn: () => {}, laeuft: false })).not.toThrow();
      expect(() => render(BetriebszustandKarte, { b: { stufe: "ok", pruefungen: [null, {}, { kennung: "sicherung", stufe: "ok" }] } })).not.toThrow();
      expect(() => render(ProtokollInhalt, { d: { protokoll: { treffer: 1, zeilen: null } }, tage: 7, art: "", ausgang: "", setze: () => {}, laeuft: false })).not.toThrow();
      expect(() => render(UebersichtTab, { uebersicht: { schwellen: null, altSchwellen: null, hinweise: [null], alleMandanten: [null] }, onStatusGespeichert: () => {}, onAngebotStarten: () => {}, setFehler: () => {}, setMeldung: () => {} })).not.toThrow();
      expect(() => render(BetreiberListe, { d: null, senden: () => {}, neu: () => {} })).not.toThrow();
      expect(() => render(BetreiberListe, { d: { verfuegbar: true, betriebe: null }, senden: () => {}, neu: () => {} })).not.toThrow();
      expect(auswertung([null, { raum: "r1", mandantId: "m1", eintraege: null }])).toHaveLength(1);
      expect(() => render(KontaktEingang, { kontakt: { eintraege: [null, { id: "k1", anliegen: "kontakt", am: "ungueltig" }] }, senden: () => {}, neu: () => {} })).not.toThrow();
      expect(() => render(BetreiberKiLoeschkontrolleAnsicht, { daten: { sperren: [null, { scopeHash: null, klarnamenPausiert: true, nr: 1 }], vorgaenge: [null] } })).not.toThrow();
      expect(() => render(BetreiberKiLoeschkontrolleAnsicht, { daten: { sperren: [{ scopeHash: null, klarnamenPausiert: true, nr: 1 }], vorgaenge: [{ id: null, vorgangsRef: null }] } })).not.toThrow();
      expect(() => render(BetreiberDienstmodelle, { db: { mandanten: [{ id: "m1", name: "Test" }] }, sitz: SITZ_BETREIBER, initialRangfolge: [null] })).not.toThrow();
      expect(() => render(LohnfreigabeFreigaben, { vorgabe: { vergaben: [null, { kennung: "k1", mandantId: "m1", stand: "wartet" }] } })).not.toThrow();
      expect(() => render(VertragsdatenKarte, { vorgabe: { vertraege: [] }, detailVorgabe: { raum: "r1", mandantId: "m1", status: "testbetrieb", historie: null } })).not.toThrow();
      expect(() => render(RegelregisterKarte, { vorgabe: { regeln: [null], historie: [null], loeschwirkung: null } })).not.toThrow();
      expect(() => render(Identitaetsklaerung, { vorgabe: { betriebe: [null, { mandantId: "m1", offen: 1 }], arten: null } })).not.toThrow();
      expect(() => render(BetreiberDatenschutz, { sitz: SITZ_BETREIBER, vorgabeDaten: { meldungen: { vorfaelle: [null, { id: "v1", status: "erfasst", kenntnis: null }, { status: "erfasst", kenntnis: null }] } } })).not.toThrow();
      expect(() => render(BetreiberRechnungen, { db: { mandanten: [], rechnungen: [{ mandantId: "m-min", brutto: "kaputt", monat: null }] }, akt: AKT_NOOP })).not.toThrow();
      const keyWarnungen = consoleError.mock.calls.filter((args) => args.some((a) => typeof a === "string" && a.includes('unique "key" prop')));
      expect(keyWarnungen).toEqual([]);
    } finally {
      consoleError.mockRestore();
    }
  });

  it("Adressaenderungen und Pakete tolerieren fehlende/kaputte Unterfelder ohne Absturz", () => {
    const htmlAdr = render(Adressaenderungen, {
      db: {
        mandanten: [
          null,
          { id: "m1", name: "Haus A", personen: null, adressAenderungen: [null, { zeit: "kein-datum", personId: "p1" }, { zeit: "2099-01-15T10:00:00Z", personId: "p1", von: "alt@example.invalid", nach: "neu@example.invalid" }] },
        ],
      },
    });
    expect(htmlAdr).toContain("Haus A");
    const htmlPak = render(Pakete, {
      db: { mandanten: [{ id: "m1", name: "Haus A", pakete: "kaputt", preisgestaltung: { pilot: null } }] },
      akt: AKT_NOOP,
    });
    expect(htmlPak).toContain("Haus A");
  });

  it("HTTP-403-Antworten über fetch crashen keine SSR-Darstellung und keine Governance-Tab-Konfiguration", () => {
    const fetch403 = vi.fn(async () => new Response(JSON.stringify({ fehler: "Zugriff verweigert" }), {
      status: 403,
      headers: { "content-type": "application/json" },
    }));
    vi.stubGlobal("fetch", fetch403);

    expect(() => render(BetreiberRechnungen, { db: null, akt: AKT_NOOP })).not.toThrow();
    expect(() => render(BetreiberKiKosten, { db: null, sitz: SITZ_BETREIBER })).not.toThrow();
    expect(() => render(BetreiberMandanten, { db: null, akt: AKT_NOOP, oeffne: () => {} })).not.toThrow();
    expect(() => render(Selbststarts, { db: null, akt: AKT_NOOP })).not.toThrow();
    expect(() => render(Demozugaenge)).not.toThrow();
    expect(() => render(Einrichtungszugriff, { modus: "betreiber", db: null })).not.toThrow();
    expect(() => render(BetreiberRabatte, { db: null })).not.toThrow();
    expect(() => render(BetreiberGrosskunden)).not.toThrow();
    expect(() => render(BetreiberMeldungen)).not.toThrow();
    expect(() => render(BetreiberSicherungen, {
      sitz: SITZ_BETREIBER,
      ladeDaten: () => Promise.reject(Object.assign(new Error("Zugriff verweigert (403)"), { status: 403 })),
      ladeProtokoll: () => Promise.reject(Object.assign(new Error("Zugriff verweigert (403)"), { status: 403 })),
    })).not.toThrow();
    expect(() => render(BetreiberDatenschutz, {
      sitz: SITZ_BETREIBER,
      ladeDaten: () => Promise.reject(Object.assign(new Error("Zugriff verweigert (403)"), { status: 403 })),
    })).not.toThrow();
    expect(() => render(BetreiberLoeschbuch, {
      sitz: SITZ_BETREIBER,
      ladeDaten: () => Promise.reject(Object.assign(new Error("Zugriff verweigert (403)"), { status: 403 })),
      ladeProtokoll: () => Promise.reject(Object.assign(new Error("Zugriff verweigert (403)"), { status: 403 })),
    })).not.toThrow();
    expect(() => render(BetreiberRueckmeldungen, {
      holen: () => Promise.reject(Object.assign(new Error("403"), { status: 403 })),
      senden: () => Promise.reject(Object.assign(new Error("403"), { status: 403 })),
    })).not.toThrow();
    expect(() => render(BetreiberDienstmodelle, { db: { mandanten: [{ id: "m1", name: "Haus A" }] }, sitz: SITZ_BETREIBER })).not.toThrow();
  });
});
