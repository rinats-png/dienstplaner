/* ==========================================================================
   W26-W13 — Regressionstest: Betreiberverwaltung (19 Tabs), Tarife & Credits
   Ziel-IDs: 04.01, 04.03, 05.04, 59, 61, 62, 63, PB-51, PB-52.
   Prüft:
   1. Alle 19 Betreiber-Tabs (+ BetreiberDetail & KI-Löschkontrolle) rendern
      mit leerer/unvollständiger/ungültiger db ohne Absturz (0 throws).
   2. Reine Inhalts-/Auswertungsfunktionen crashen nicht bei leeren/partiellen
      Server-Antworten.
   3. Credit-/Budget-Tracking (8 / 20 / 35 € und +4 € Zusatzpaket, 2027 fail-closed
      auf null) sowie strikte Demo-/2FA-Abgrenzung.
   ========================================================================== */
import { describe, it, expect, vi } from "vitest";
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";

import { H1, Card, CardHead, Btn, Inp, Field } from "../src/ui/bausteine.jsx";
import { BetreiberMandanten } from "../src/ansichten/betreibermandanten.jsx";
import { MandantNeuAnlegen } from "../src/ansichten/mandantneuanlegen.jsx";
import { Selbststarts } from "../src/ansichten/selbststarts.jsx";
import { Einrichtungszugriff } from "../src/ansichten/einrichtungszugriff.jsx";
import { Demozugaenge } from "../src/ansichten/demozugaenge.jsx";
import { Adressaenderungen } from "../src/ansichten/adressaenderungen.jsx";
import { BetreiberRechnungen } from "../src/ansichten/betreiberrechnungen.jsx";
import { BetreiberRabatte } from "../src/ansichten/betreiberrabatte.jsx";
import { BetreiberTarife } from "../src/ansichten/betreiber-tarife.jsx";
import { Mandantenrechner } from "../src/ansichten/mandantenrechner.jsx";
import { BetreiberGrosskunden, UebersichtTab } from "../src/ansichten/betreibergrosskunden.jsx";
import { Pakete } from "../src/ansichten/pakete.jsx";
import { BetreiberMeldungen, MeldungenInhalt } from "../src/ansichten/betreibermeldungen.jsx";
import { BetreiberSicherungen, BetreiberDatenschutz, BetreiberLoeschbuch } from "../src/ansichten/betreiber-governance.jsx";
import { BetreiberKiLoeschkontrolle, BetreiberKiLoeschkontrolleAnsicht } from "../src/ansichten/betreiber-ki-loeschkontrolle.jsx";
import { BetreiberRueckmeldungen, BetreiberListe, auswertung } from "../src/ansichten/rueckmeldungen.jsx";
import { BetreiberDienstmodelle } from "../src/ansichten/betreiberdienstmodelle.jsx";
import { BetreiberDetail } from "../src/ansichten/betreiberdetail.jsx";
import BetreiberZweifaktor from "../src/betreiber-2fa.jsx";
import { IntelligenceKontingentVorschau } from "../src/komponenten/intelligence-kontingent.jsx";
import { intelligencePreisvorschau, zukaufGuard } from "../src/lib/intelligence-kontingent.js";
import { betreiberMandantenAuswahl, eigeneDatenraeumeAusProtokoll } from "../src/lib/eigene-datenraeume.js";
import {
  PREISVERSION_1219,
  PREISVERSION_2027,
  PREISVERSIONEN,
} from "../server/lib/preise.mjs";
import {
  MIKRO_JE_EURO,
  TARIFE,
  TARIFE_2027,
  ZUSATZPAKET,
  vorabanzeige,
} from "../server/lib/intelligence/credits-vorgaben.mjs";
import { intelligenceImMonat } from "../server/lib/intelligence-buchung.mjs";
import { Limits } from "../server/lib/intelligence/gateway/limits.mjs";

const UI_2FA = { H1, Card, CardHead, Btn, Inp, Field };
const AKT = {
  setzeBetreiber: () => {},
  rechnungslauf: () => {},
  rechnungPDF: () => {},
  rechnungWord: () => {},
  setzeStatus: () => {},
  setzeTarif: () => {},
  tarifWechseln: async () => {},
  mandantVermerken: () => {},
  rechnungStellen: () => {},
  loescheMandant: () => {},
  setzeMandantFeld: () => {},
  setzePaket: () => {},
  paketKuendigenZumMonatsende: () => {},
  paketKuendigungZuruecknehmen: () => {},
  erfasseZustimmung: () => {},
  setzeGrundlage: () => {},
  setzePilot: () => {},
  setzePilotModus: () => {},
};

const SITZ_BETREIBER = { rolle: "betreiber", zweifaktor: true, zweifaktorFrisch: true, demo: false };
const SITZ_DEMO = { rolle: "betreiber", demo: true };
const LEERE_DBS = [
  {},
  { mandanten: undefined, rechnungen: undefined, protokoll: undefined, tarife: undefined, betreiber: undefined },
  { mandanten: null, rechnungen: null, protokoll: null, tarife: null, betreiber: null },
  { mandanten: "ungueltig", rechnungen: {}, protokoll: 42, tarife: "x", betreiber: null },
  { mandanten: [], rechnungen: [], protokoll: [{ datenraum: { raum: "r-1", id: "m-ext", name: "Extern" } }] },
];

describe("W13: Alle 19 Betreiber-Tabs + Detail/KI-Löschkontrolle mit leerem/ungültigem db", () => {
  const tabs = [
    ["mandanten", (db) => h(BetreiberMandanten, { db, akt: AKT, oeffne: () => {} })],
    ["selbststarts", (db) => h(Selbststarts, { db, akt: AKT })],
    ["demos", () => h(Demozugaenge)],
    ["neu", (db) => h(MandantNeuAnlegen, { db, akt: AKT, onFertig: () => {} })],
    ["einrichtungszugriff", (db) => h(Einrichtungszugriff, { modus: "betreiber", db })],
    ["adressen", (db) => h(Adressaenderungen, { db })],
    ["rechnungen", (db) => h(BetreiberRechnungen, { db, akt: AKT })],
    ["rabatte", (db) => h(BetreiberRabatte, { db })],
    ["tarife", (db) => h(BetreiberTarife, { db, akt: AKT })],
    ["rechner", (db) => h(Mandantenrechner, { db })],
    ["grosskunden", () => h(BetreiberGrosskunden)],
    ["pakete", (db) => h(Pakete, { db, akt: AKT })],
    ["meldungen", () => h(BetreiberMeldungen)],
    ["sicherungen", () => h(BetreiberSicherungen, { sitz: SITZ_BETREIBER, vorgabeDaten: {} })],
    ["datenschutzbetreiber", () => h(BetreiberDatenschutz, { sitz: SITZ_BETREIBER, vorgabeDaten: { meldungen: { vorfaelle: [null] } } })],
    ["loeschbuch", () => h(BetreiberLoeschbuch, { sitz: SITZ_BETREIBER, vorgabeDaten: {} })],
    ["rueckmeldungen", () => h(BetreiberRueckmeldungen)],
    ["dienstmodelle", (db) => h(BetreiberDienstmodelle, { db, sitz: SITZ_BETREIBER })],
    ["zweifaktor", () => h(BetreiberZweifaktor, { ui: UI_2FA })],
    ["detail", (db) => h(BetreiberDetail, { db, akt: AKT, mandantId: "nicht-vorhanden", zurueck: () => {} })],
    ["ki-loeschkontrolle", () => h(BetreiberKiLoeschkontrolle, { sitz: SITZ_BETREIBER, vorgabeDaten: {} })],
  ];

  for (const [name, baue] of tabs) {
    it(`Tab „${name}“ rendert ohne Exception für leere/ungültige db-Varianten`, () => {
      for (const db of LEERE_DBS) {
        const html = renderToStaticMarkup(baue(db));
        expect(typeof html, `${name}`).toBe("string");
      }
    });
  }

  it("Reine Unteransichten und Auswertungshelfer crashen nicht bei partiellen/ungültigen Daten", () => {
    expect(renderToStaticMarkup(h(MeldungenInhalt, { m: {}, handeln: () => {}, pushAn: () => {}, laeuft: false }))).toContain("Keine offenen Meldungen.");
    expect(renderToStaticMarkup(h(BetreiberListe, { d: { verfuegbar: true, betriebe: null }, senden: () => {}, neu: () => {} }))).toContain("Noch keine Meldungen.");
    expect(renderToStaticMarkup(h(BetreiberListe, { d: { verfuegbar: true, betriebe: [{ raum: "r1", mandantId: "m1", betrieb: "Test", eintraege: null }] }, senden: () => {}, neu: () => {} }))).toContain("Test");
    expect(auswertung([{ raum: "r1", mandantId: "m1", betrieb: "B1" }])[0].offen).toEqual([]);
    expect(renderToStaticMarkup(h(UebersichtTab, {
      uebersicht: {},
      onStatusGespeichert: () => {},
      onAngebotStarten: () => {},
      setFehler: () => {},
      setMeldung: () => {},
    }))).toContain("Aktuell keine Grenzüberschreitung");
    expect(renderToStaticMarkup(h(BetreiberKiLoeschkontrolleAnsicht, {
      daten: { sperren: [null, { scopeHash: null, klarnamenPausiert: true, nr: 1, grund: "Test" }], vorgaenge: [null] },
    }))).toContain("Pausierte Klarnamen-Bereiche");
    expect(renderToStaticMarkup(h(BetreiberMandanten, {
      db: { mandanten: [], protokoll: [{ datenraum: { raum: "r-x", id: "m-x", name: "Ohne Datum", branche: "sicherheit", zugaenge: 2 } }] },
      akt: AKT,
      oeffne: () => {},
    }))).toContain("Ohne Datum");
  });
});

describe("W13: Credit-/Budget-Tracking (59/61/62/63: 8/20/35/4 €) & 2027-Fail-Closed", () => {
  it("hält die bestätigten 12-19-Grenzen (8/20/35 € + 4 € Zusatzpaket) und lässt 2027-Tarife auf null (BE-02)", () => {
    expect(TARIFE.intelligence.budgetMikroEuro).toBe(8 * MIKRO_JE_EURO);
    expect(TARIFE.plus.budgetMikroEuro).toBe(20 * MIKRO_JE_EURO);
    expect(TARIFE.max.budgetMikroEuro).toBe(35 * MIKRO_JE_EURO);
    expect(ZUSATZPAKET.budgetErhoehungMikroEuro).toBe(4 * MIKRO_JE_EURO);
    expect(ZUSATZPAKET.buchbar).toBe(false);
    expect(ZUSATZPAKET.status).toBe("vorbereitet");

    for (const id of ["assist", "smart", "intel_pro", "advanced", "intel_enterprise"]) {
      expect(TARIFE_2027[id].budgetMikroEuro, id).toBeNull();
    }
    expect(PREISVERSIONEN[PREISVERSION_2027].creditZusatzpaket.apiBudgetErhoehung).toBeNull();
  });

  it("berechnet Monatsgrenzen nur mit gültiger Zustimmung und sperrt Budget-Überschreitung hart", () => {
    const ohneZustimmung = { preisgestaltung: { intelligence: { tarif: "intelligence", ab: "2026-12" } } };
    expect(intelligenceImMonat(PREISVERSION_1219, ohneZustimmung, "2026-12")).toBeNull();

    const mitZusatz = {
      preisgestaltung: {
        intelligence: {
          tarif: "intelligence",
          ab: "2026-12",
          zustimmung: { von: "Leitung", datum: "2026-12-01" },
          zusatzpakete: [{ monat: "2026-12", anzahl: 2, zustimmung: { von: "Leitung", datum: "2026-12-02" } }],
        },
      },
    };
    const g = intelligenceImMonat(PREISVERSION_1219, mitZusatz, "2026-12");
    expect(g.creditsGesamt).toBe(2000);
    expect(g.budgetMikroEuro).toBe(16 * MIKRO_JE_EURO);

    const g2027 = intelligenceImMonat(PREISVERSION_2027, {
      preisgestaltung: {
        intelligence: {
          tarif: "assist",
          ab: "2026-12",
          zustimmung: { von: "Leitung", datum: "2026-12-01" },
        },
      },
    }, "2026-12");
    expect(g2027.budgetMikroEuro).toBeNull();
    expect(vorabanzeige({
      tarif: "assist",
      versionId: PREISVERSION_2027,
      verbrauchtCredits: 0,
      verbrauchtMikroEuro: 0,
      credits: 1,
      kostenMaxMikroEuro: 1000,
    })).toMatchObject({ moeglich: false, grund: "budget_nicht_freigegeben" });

    const lim = new Limits({
      jetzt: () => Date.UTC(2026, 11, 15, 10, 0, 0),
      tarifFuer: () => "intelligence",
      grenzenFuer: () => ({ credits: g.creditsGesamt, budgetMikroEuro: g.budgetMikroEuro }),
      gesamtTagesCredits: 5000,
      gesamtHartTagesCredits: 5000,
    });
    const zuTeuer = lim.reservieren({
      betrieb: "b1",
      person: "p1",
      rolle: "leitung",
      klasse: "B",
      tokens: 100,
      fingerprint: "fp1",
      credits: 8,
      kostenMaxMikroEuro: 16 * MIKRO_JE_EURO + 1,
    });
    expect(zuTeuer).toEqual({ ok: false, code: "KI_KONTINGENT", grund: "budget" });
  });

  it("hält Selbstbuchung/Zukauf gesperrt und versteckt interne API-Budgets standardmäßig", () => {
    expect(zukaufGuard().erlaubt).toBe(false);
    const vorschau = intelligencePreisvorschau(PREISVERSION_1219);
    expect(vorschau.buchbar).toBe(false);
    expect(vorschau.nurLesend).toBe(true);
    expect(vorschau.tarife.every((t) => t.apiBudgetNetto === undefined)).toBe(true);

    const html = renderToStaticMarkup(h(IntelligenceKontingentVorschau, { mandant: null, monat: "2026-12" }));
    expect(html).toContain("Nur Vorschau");
    expect(html).not.toContain("API-Budget");
  });
});

describe("W13: Demo- & Datenraum-Abgrenzung", () => {
  it("sperrt BetreiberDienstmodelle und Governance/KI-Löschkontrolle im Demo-Modus fail-closed", () => {
    const dmHtml = renderToStaticMarkup(h(BetreiberDienstmodelle, { db: {}, sitz: SITZ_DEMO }));
    expect(dmHtml).toContain("nur mit einer aktiven Betreibersitzung");

    for (const Komponente of [BetreiberSicherungen, BetreiberDatenschutz, BetreiberLoeschbuch, BetreiberKiLoeschkontrolle]) {
      const html = renderToStaticMarkup(h(Komponente, { sitz: SITZ_DEMO, vorgabeDaten: {} }));
      expect(html).toContain("Zugriff verweigert");
    }
  });

  it("trennt eigene Datenräume aus db.protokoll strikt vom Mandantenbestand", () => {
    expect(eigeneDatenraeumeAusProtokoll(null)).toEqual([]);
    const auswahl = betreiberMandantenAuswahl({
      mandanten: [{ id: "m1", name: "Bestand" }],
      protokoll: [{ datenraum: { raum: "r-eigen", id: "m2", name: "Eigen" } }],
    });
    expect(auswahl.find((x) => x.id === "m1").eigenerDatenraum).toBe(false);
    expect(auswahl.find((x) => x.id === "m2").eigenerDatenraum).toBe(true);
  });

  it("wertet Adressänderungen am Jahreswechsel nach Europe/Berlin-Kalendertag aus (nicht UTC)", () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    try {
      vi.setSystemTime(new Date("2026-12-31T23:00:00.000Z"));
      const html = renderToStaticMarkup(h(Adressaenderungen, {
        db: {
          mandanten: [{
            id: "m1",
            name: "Klinik Nord",
            personen: [{ id: "p1", rolle: "leitung" }],
            adressAenderungen: [
              { personId: "p1", zeit: "2026-12-31T23:00:00.000Z", von: "alt1@x.de", nach: "neu1@x.de" },
              { personId: "p1", zeit: "2026-12-31T22:59:59.000Z", von: "alt2@x.de", nach: "neu2@x.de" },
              { personId: "p1", zeit: "2026-10-02T22:00:00.000Z", von: "alt3@x.de", nach: "drin@x.de" },
              { personId: "p1", zeit: "2026-10-02T21:59:59.000Z", von: "alt4@x.de", nach: "raus@x.de" },
            ],
          }],
        },
      }));
      expect(html).toContain("Fr, 1. Januar 2027");
      expect(html).toContain("Do, 31. Dezember 2026");
      expect(html).toContain("drin@x.de");
      expect(html).not.toContain("raus@x.de");
    } finally {
      vi.useRealTimers();
    }
  });
});
