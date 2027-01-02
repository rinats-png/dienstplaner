/* ==========================================================================
   BE-24 — Kostenfreies KI-Pilotbudget: Domainlogik, UI & Sicherheitsgrenzen

   Rein synthetische Vitest-Suite ohne Netz, ohne echte KI-Aufrufe, ohne
   Produktionsdaten. Prüft:
   - Reine Vorgaben & Ausschöpfungsrechnung (75/90/100 %, max Credits/Kosten,
     Limit unter Verbrauch -> rest=0, niemals negativ, fail-closed)
   - Einmalige idempotente Initialisierung (Ausschluss demo / pt-* / non-pilot,
     Übernahme historischen Verbrauchs bei Migration)
   - Nebenläufige atomare Reservierungen (kein Double-Spend gegen Credits,
     individuelles Kostenlimit, globales Monatslimit 100 EUR, Gesamtlimit
     400 EUR oder zugewiesene Pilotfinanzierung)
   - vor_transport -> 0, Fehler nach Transport -> konservative Belastung,
     idempotente Abrechnung
   - Reduzierung unter Verbrauch blockiert kostenpflichtige KI ohne Datenverlust
   - Monatswechsel setzt NUR das globale Monatslimit zurück, nie 60d-Kontingent
   - Deduplizierte Warnungen bei 75/90/100 % (keine Flut)
   - Kostenfreie Nachbewilligung + Betreiberentscheidung (keine Auto-Freigabe,
     keine Auto-Verlängerung von 60 Tagen oder globalem Limit)
   - Strikte Kundenansicht ohne EUR/Kosten/Margen/Globalwerte/internVermerk
   - Fail-Closed bei finanzierungFehlt (zugewiesenePilotFinanzierungMikroEuro=0)
   - Lokale 0-Credit-Funktionen auch bei Erschöpfung unbeeinträchtigt
   - CSV-Formel-Neutralisierung im Export
   - SSR-Darstellung & Hygiene von BetreiberPilotBudgetAnsicht &
     PilotKontingentAnzeige (0 Inline-Stile, 0 Farb-Literale, 0 node:-Importe)
   ========================================================================== */

import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import {
  CREDITS_JE_ART,
  MIKRO_JE_EURO,
  PILOT_BUDGET_STANDARD_BE24,
  pilotAusschoepfungBerechnen,
} from "../server/lib/intelligence/credits-vorgaben.mjs";
import {
  PILOT_KONFIG_KEY,
  PILOT_INDEX_KEY,
  pilotGlobalKey,
  pilotBetriebKey,
  pilotWarnungenBearbeiten,
  pilotBudgetKonfigLesen,
  pilotBudgetKonfigAktualisieren,
  pilotBudgetEinmaligInitialisieren,
  pilotBudgetAktivPruefen,
  pilotBudgetReservieren,
  pilotBudgetAnheben,
  pilotBudgetAbgleichen,
  pilotBudgetAbrechnen,
  pilotBudgetBetreiberAktion,
  pilotNachbewilligungAnfragen,
  pilotNachbewilligungEntscheiden,
  pilotBudgetUebersicht,
  pilotBudgetDetail,
  pilotBudgetKundenSicht,
  pilotBudgetExportDaten,
} from "../server/lib/intelligence/monitoring/pilot-budget.mjs";
import { pilotBudgetBewerten } from "../server/lib/intelligence/monitoring/budget-ueberwachung.mjs";
import { erzeugeStandardPilotBudgetSteuerung } from "../server/lib/intelligence/transport/gemini-server.mjs";
import { pilotStartVerknuepfen } from "../server/lib/pilot-start.mjs";
import {
  pilotKontingentAnzeige,
  pilotAktionKostenVorschau,
} from "../src/lib/intelligence-kontingent.js";
import {
  PilotKontingentAnzeige,
  PILOT_KONTINGENT_TEXTE,
} from "../src/komponenten/intelligence-kontingent.jsx";
import {
  BetreiberPilotBudgetAnsicht,
  euroTextZuMikro,
} from "../src/komponenten/betreiber-pilot-budget.jsx";

const h = React.createElement;
const WURZEL = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const lies = (p) => readFileSync(path.join(WURZEL, p), "utf8");

function memStore() {
  const map = new Map();
  return {
    map,
    async get(key) {
      return map.has(key) ? structuredClone(map.get(key)) : null;
    },
    async setJSON(key, val) {
      map.set(key, structuredClone(val));
    },
    async list({ prefix = "" } = {}) {
      return {
        blobs: [...map.keys()]
          .filter((k) => k.startsWith(prefix))
          .map((key) => ({ key })),
      };
    },
  };
}

async function initMitFinanzierung(store, {
  raum = "pilot-a",
  mandantId = "m1",
  pilotBeginn = "2027-01-01",
  pilotEnde = "2027-03-01",
  finanzierungMikroEuro = 400 * MIKRO_JE_EURO,
  standardKostenLimitMikroEuro = undefined,
  globalesMonatsLimitMikroEuro = 100 * MIKRO_JE_EURO,
  gesamtBetriebsLimitMikroEuro = 400 * MIKRO_JE_EURO,
  bereitsVerbrauchtCredits = 0,
  bereitsVerbrauchtMikroEuro = 0,
  unternehmensName = "Synthetik Pilot GmbH",
  pilotNummer = 1,
} = {}) {
  await pilotBudgetKonfigAktualisieren(store, {
    von: "betreiber-test",
    begruendung: "Synthetische Pilotfinanzierung",
    ...(standardKostenLimitMikroEuro !== undefined ? { standardKostenLimitMikroEuro } : {}),
    zugewiesenePilotFinanzierungMikroEuro: finanzierungMikroEuro,
    globalesMonatsLimitMikroEuro,
    gesamtBetriebsLimitMikroEuro,
    jetzt: "2027-01-05T10:00:00.000Z",
  });
  return pilotBudgetEinmaligInitialisieren(store, {
    raum,
    mandantId,
    unternehmensName,
    pilotNummer,
    pilotBeginn,
    pilotEnde,
    bereitsVerbrauchtCredits,
    bereitsVerbrauchtMikroEuro,
    kategorie: "pilot",
    demo: false,
    jetzt: "2027-01-05T10:00:00.000Z",
  });
}

describe("BE-24: Reine Vorgaben & Ausschöpfungsrechnung", () => {
  it("enthält die verbindlichen Standardwerte ohne Auto-Verlängerung/-Nachbuchung", () => {
    expect(PILOT_BUDGET_STANDARD_BE24).toMatchObject({
      credits: 2500,
      kostenLimitEuro: 20,
      kostenLimitMikroEuro: 20 * MIKRO_JE_EURO,
      laufzeitTage: 60,
      globalesMonatsLimitEuro: 100,
      globalesMonatsLimitMikroEuro: 100 * MIKRO_JE_EURO,
      gesamtBetriebsLimitEuro: 400,
      gesamtBetriebsLimitMikroEuro: 400 * MIKRO_JE_EURO,
      warnstufen: [75, 90, 100],
      autoErneuerung: false,
      autoNachbuchung: false,
      zahlungsdatenPflicht: false,
      autoFortsetzung: false,
    });
    expect(pilotAktionKostenVorschau("lokal")).toBe(0);
    expect(pilotAktionKostenVorschau("einfach")).toBe(1);
    expect(pilotAktionKostenVorschau("erweitert")).toBe(8);
    expect(pilotAktionKostenVorschau("tiefenanalyse")).toBe(40);
  });

  it("berechnet 75/90/100 %, nimmt das Maximum aus Credits und Kosten und fällt sicher auf rest=0 zurück", () => {
    const w75 = pilotAusschoepfungBerechnen({
      verbrauchtCredits: 1875,
      zugewiesenCredits: 2500,
      verbrauchtMikroEuro: 2 * MIKRO_JE_EURO,
      kostenLimitMikroEuro: 20 * MIKRO_JE_EURO,
    });
    expect(w75).toMatchObject({
      creditProzent: 75,
      kostenProzent: 10,
      maxProzent: 75,
      warnstufe: 75,
      erschoepft: false,
      restCredits: 625,
    });

    const w90Kosten = pilotAusschoepfungBerechnen({
      verbrauchtCredits: 100,
      zugewiesenCredits: 2500,
      verbrauchtMikroEuro: 18 * MIKRO_JE_EURO,
      kostenLimitMikroEuro: 20 * MIKRO_JE_EURO,
    });
    expect(w90Kosten).toMatchObject({
      kostenProzent: 90,
      maxProzent: 90,
      warnstufe: 90,
      erschoepft: false,
      restMikroEuro: 2 * MIKRO_JE_EURO,
    });

    const unterVerbrauch = pilotAusschoepfungBerechnen({
      verbrauchtCredits: 900,
      zugewiesenCredits: 500,
      verbrauchtMikroEuro: 12 * MIKRO_JE_EURO,
      kostenLimitMikroEuro: 10 * MIKRO_JE_EURO,
    });
    expect(unterVerbrauch).toMatchObject({
      restCredits: 0,
      restMikroEuro: 0,
      warnstufe: 100,
      erschoepft: true,
      erschoepfungsGrund: "beide",
    });

    const kaputt = pilotAusschoepfungBerechnen({
      verbrauchtCredits: -1,
      zugewiesenCredits: 2500,
      verbrauchtMikroEuro: 0,
      kostenLimitMikroEuro: 20 * MIKRO_JE_EURO,
    });
    expect(kaputt).toMatchObject({ warnstufe: 100, erschoepft: true, restCredits: 0, restMikroEuro: 0 });
  });

  it("wandelt Euro-Eingaben ohne Gleitkommafehler in ganzzahlige Mikroeuro um", () => {
    expect(euroTextZuMikro("20")).toBe(20 * MIKRO_JE_EURO);
    expect(euroTextZuMikro("19,95")).toBe(19_950_000);
    expect(euroTextZuMikro("0.000001")).toBe(1);
    expect(euroTextZuMikro("-1")).toBeNull();
    expect(euroTextZuMikro("1.1234567")).toBeNull();
    expect(euroTextZuMikro("abc")).toBeNull();
  });
});

describe("BE-24: Einmalige Initialisierung & Ausschlussregeln", () => {
  it("initialisiert genau einmal idempotent, schließt demo/pt-*/non-pilot aus und übernimmt Altverbrauch", async () => {
    const store = memStore();
    expect((await pilotBudgetEinmaligInitialisieren(store, {
      raum: "demo-test", mandantId: "m1", pilotBeginn: "2027-01-01", pilotEnde: "2027-03-01",
    })).grund).toBe("kein_pilotbetrieb");
    expect((await pilotBudgetEinmaligInitialisieren(store, {
      raum: "raum-x", mandantId: "pt-01", pilotBeginn: "2027-01-01", pilotEnde: "2027-03-01",
    })).grund).toBe("kein_pilotbetrieb");
    expect((await pilotBudgetEinmaligInitialisieren(store, {
      raum: "raum-x", mandantId: "m1", demo: true, pilotBeginn: "2027-01-01", pilotEnde: "2027-03-01",
    })).grund).toBe("kein_pilotbetrieb");
    expect((await pilotBudgetEinmaligInitialisieren(store, {
      raum: "raum-x", mandantId: "m1", kategorie: "kunde", pilotBeginn: "2027-01-01", pilotEnde: "2027-03-01",
    })).grund).toBe("kein_pilotbetrieb");

    const erst = await pilotBudgetEinmaligInitialisieren(store, {
      raum: "pilot-mig",
      mandantId: "m-mig",
      pilotBeginn: "2027-01-01",
      pilotEnde: "2027-03-01",
      bereitsVerbrauchtCredits: 320,
      bereitsVerbrauchtMikroEuro: 2_500_000,
      jetzt: "2027-01-05T10:00:00.000Z",
    });
    expect(erst.ok).toBe(true);
    expect(erst.bereitsInitialisiert).toBe(false);
    expect(erst.betrieb.verbrauchtCredits).toBe(320);
    expect(erst.betrieb.verbrauchtMikroEuro).toBe(2_500_000);

    // Wiederholter Login / Gerätewechsel darf weder neu zuweisen noch Altverbrauch löschen
    const erneut = await pilotBudgetEinmaligInitialisieren(store, {
      raum: "pilot-mig",
      mandantId: "m-mig",
      pilotBeginn: "2027-02-01",
      pilotEnde: "2027-05-01",
      bereitsVerbrauchtCredits: 0,
      bereitsVerbrauchtMikroEuro: 0,
      jetzt: "2027-02-02T10:00:00.000Z",
    });
    expect(erneut.ok).toBe(true);
    expect(erneut.bereitsInitialisiert).toBe(true);
    expect(erneut.betrieb.verbrauchtCredits).toBe(320);
    expect(erneut.betrieb.pilotEnde).toBe("2027-03-01");
  });
});

describe("BE-24: Atomare Nebenläufigkeit, Abrechnung & Grenzen", () => {
  it("verhindert Double-Spend bei gleichzeitigen Reservierungen gegen alle 5 Obergrenzen", async () => {
    // 1) Individuelles Credit-Limit
    const sCr = memStore();
    await initMitFinanzierung(sCr);
    await pilotBudgetBetreiberAktion(sCr, {
      raum: "pilot-a", mandantId: "m1", aktion: "credits_setzen", credits: 100,
      grund: "Testgrenze Credits", von: "betreiber", jetzt: "2027-01-05T10:00:00.000Z",
    });
    const resCr = await Promise.all(Array.from({ length: 5 }, () => pilotBudgetReservieren(sCr, {
      raum: "pilot-a", mandantId: "m1", funktion: "test", credits: 40, kostenMaxMikroEuro: 100_000,
      jetzt: "2027-01-05T10:01:00.000Z",
    })));
    expect(resCr.filter((r) => r.ok)).toHaveLength(2);
    expect(resCr.filter((r) => !r.ok && r.code === "credits_erschoepft")).toHaveLength(3);

    // 2) Individuelles Kostenlimit (EUR)
    const sKosten = memStore();
    await initMitFinanzierung(sKosten);
    await pilotBudgetBetreiberAktion(sKosten, {
      raum: "pilot-a", mandantId: "m1", aktion: "kostenlimit_setzen", kostenLimitMikroEuro: 1_000_000,
      grund: "Testgrenze Kosten", von: "betreiber", jetzt: "2027-01-05T10:00:00.000Z",
    });
    const resKosten = await Promise.all(Array.from({ length: 5 }, () => pilotBudgetReservieren(sKosten, {
      raum: "pilot-a", mandantId: "m1", funktion: "test", credits: 10, kostenMaxMikroEuro: 400_000,
      jetzt: "2027-01-05T10:01:00.000Z",
    })));
    expect(resKosten.filter((r) => r.ok)).toHaveLength(2);
    expect(resKosten.filter((r) => !r.ok && r.code === "kostenlimit_erreicht")).toHaveLength(3);

    // 3) Globales Monatslimit (100 EUR) über mehrere Betriebe (BUG-11: std <= globalMonat <= gesamt)
    const sMonat = memStore();
    await initMitFinanzierung(sMonat, {
      raum: "p1", mandantId: "m1",
      standardKostenLimitMikroEuro: 15 * MIKRO_JE_EURO,
      globalesMonatsLimitMikroEuro: 15 * MIKRO_JE_EURO,
    });
    await pilotBudgetEinmaligInitialisieren(sMonat, {
      raum: "p2", mandantId: "m2", pilotBeginn: "2027-01-01", pilotEnde: "2027-03-01",
    });
    const resMonat = await Promise.all([
      pilotBudgetReservieren(sMonat, { raum: "p1", mandantId: "m1", credits: 10, kostenMaxMikroEuro: 10 * MIKRO_JE_EURO, jetzt: "2027-01-05T10:01:00.000Z" }),
      pilotBudgetReservieren(sMonat, { raum: "p2", mandantId: "m2", credits: 10, kostenMaxMikroEuro: 10 * MIKRO_JE_EURO, jetzt: "2027-01-05T10:01:00.000Z" }),
    ]);
    expect(resMonat.filter((r) => r.ok)).toHaveLength(1);
    expect(resMonat.filter((r) => !r.ok && r.code === "globales_monatslimit_erreicht")).toHaveLength(1);

    // 4) Gesamt-Betriebslimit (400 EUR -> skaliert; BUG-11: std <= globalMonat <= gesamt, finanz <= gesamt)
    const sGesamt = memStore();
    await initMitFinanzierung(sGesamt, {
      raum: "p1", mandantId: "m1",
      standardKostenLimitMikroEuro: 15 * MIKRO_JE_EURO,
      globalesMonatsLimitMikroEuro: 15 * MIKRO_JE_EURO,
      gesamtBetriebsLimitMikroEuro: 15 * MIKRO_JE_EURO,
      finanzierungMikroEuro: 15 * MIKRO_JE_EURO,
    });
    await pilotBudgetEinmaligInitialisieren(sGesamt, {
      raum: "p2", mandantId: "m2", pilotBeginn: "2027-01-01", pilotEnde: "2027-03-01",
    });
    const resGesamt = await Promise.all([
      pilotBudgetReservieren(sGesamt, { raum: "p1", mandantId: "m1", credits: 10, kostenMaxMikroEuro: 10 * MIKRO_JE_EURO, jetzt: "2027-01-05T10:01:00.000Z" }),
      pilotBudgetReservieren(sGesamt, { raum: "p2", mandantId: "m2", credits: 10, kostenMaxMikroEuro: 10 * MIKRO_JE_EURO, jetzt: "2027-01-05T10:01:00.000Z" }),
    ]);
    expect(resGesamt.filter((r) => r.ok)).toHaveLength(1);
    expect(resGesamt.filter((r) => !r.ok && r.code === "gesamtlimit_erreicht")).toHaveLength(1);

    // 5) Zugewiesene Pilotfinanzierung
    const sFin = memStore();
    await initMitFinanzierung(sFin, {
      raum: "p1", mandantId: "m1",
      gesamtBetriebsLimitMikroEuro: 400 * MIKRO_JE_EURO,
      finanzierungMikroEuro: 12 * MIKRO_JE_EURO,
    });
    await pilotBudgetEinmaligInitialisieren(sFin, {
      raum: "p2", mandantId: "m2", pilotBeginn: "2027-01-01", pilotEnde: "2027-03-01",
    });
    const resFin = await Promise.all([
      pilotBudgetReservieren(sFin, { raum: "p1", mandantId: "m1", credits: 10, kostenMaxMikroEuro: 8 * MIKRO_JE_EURO, jetzt: "2027-01-05T10:01:00.000Z" }),
      pilotBudgetReservieren(sFin, { raum: "p2", mandantId: "m2", credits: 10, kostenMaxMikroEuro: 8 * MIKRO_JE_EURO, jetzt: "2027-01-05T10:01:00.000Z" }),
    ]);
    expect(resFin.filter((r) => r.ok)).toHaveLength(1);
    expect(resFin.filter((r) => !r.ok && r.code === "finanzierung_erschoepft")).toHaveLength(1);
  });

  it("rechnet vor_transport mit 0 ab, Fehler konservativ, und vermeidet Doppelbuchung", async () => {
    const store = memStore();
    await initMitFinanzierung(store);
    const rVor = await pilotBudgetReservieren(store, {
      raum: "pilot-a", mandantId: "m1", funktion: "erklaerer", credits: 8, kostenMaxMikroEuro: 500_000,
      jetzt: "2027-01-05T10:00:00.000Z",
    });
    const aVor = await pilotBudgetAbrechnen(store, {
      raum: "pilot-a", mandantId: "m1", reservierungId: rVor.reservierungId, status: "vor_transport",
      jetzt: "2027-01-05T10:00:05.000Z",
    });
    expect(aVor).toMatchObject({ ok: true, chargeCredits: 0, chargeMikroEuro: 0 });

    const rErr = await pilotBudgetReservieren(store, {
      raum: "pilot-a", mandantId: "m1", funktion: "gutachten", credits: 40, kostenMaxMikroEuro: 900_000,
      jetzt: "2027-01-05T10:01:00.000Z",
    });
    const aErr = await pilotBudgetAbrechnen(store, {
      raum: "pilot-a", mandantId: "m1", reservierungId: rErr.reservierungId, status: "fehler",
      jetzt: "2027-01-05T10:01:10.000Z",
    });
    expect(aErr).toMatchObject({ ok: true, chargeCredits: 40, chargeMikroEuro: 900_000 });

    // Zweite Abrechnung derselben ID ist ein idempotenter No-Op
    const aDup = await pilotBudgetAbrechnen(store, {
      raum: "pilot-a", mandantId: "m1", reservierungId: rErr.reservierungId, status: "ok",
      jetzt: "2027-01-05T10:01:20.000Z",
    });
    expect(aDup).toMatchObject({ ok: true, bereitsAbgerechnet: true });
    const d = await pilotBudgetDetail(store, { raum: "pilot-a", mandantId: "m1", jetzt: "2027-01-05T10:02:00.000Z" });
    expect(d.verbrauchtCredits).toBe(40);
    expect(d.verbrauchtMikroEuro).toBe(900_000);
    expect(d.fehlerAufrufe).toBe(1);
    expect((await pilotBudgetAbrechnen(store, {
      raum: "pilot-a", mandantId: "m1", reservierungId: "unbekannt", status: "ok",
    })).ok).toBe(false);
  });

  it("Reduzierung unter Verbrauch sperrt kostenpflichtige KI ohne Datenverlust; lokale 0-Credit-Aktion läuft weiter", async () => {
    const store = memStore();
    await initMitFinanzierung(store);
    const r1 = await pilotBudgetReservieren(store, {
      raum: "pilot-a", mandantId: "m1", credits: 100, kostenMaxMikroEuro: 2_000_000,
      jetzt: "2027-01-05T10:00:00.000Z",
    });
    await pilotBudgetAbrechnen(store, {
      raum: "pilot-a", mandantId: "m1", reservierungId: r1.reservierungId, status: "ok",
      jetzt: "2027-01-05T10:00:10.000Z",
    });
    await pilotBudgetBetreiberAktion(store, {
      raum: "pilot-a", mandantId: "m1", aktion: "credits_setzen", credits: 50,
      grund: "Nachträgliche Reduzierung", von: "betreiber", jetzt: "2027-01-05T10:01:00.000Z",
    });
    const d = await pilotBudgetDetail(store, { raum: "pilot-a", mandantId: "m1", jetzt: "2027-01-05T10:02:00.000Z" });
    expect(d.verbrauchtCredits).toBe(100);
    expect(d.restCredits).toBe(0);
    expect(d.ausschoepfung.erschoepft).toBe(true);

    const block = await pilotBudgetReservieren(store, {
      raum: "pilot-a", mandantId: "m1", credits: 1, kostenMaxMikroEuro: 10_000,
      jetzt: "2027-01-05T10:02:00.000Z",
    });
    expect(block).toMatchObject({ ok: false, code: "credits_erschoepft" });

    // Lokale 0-Credit-Funktionen bleiben unbeeinträchtigt
    const lokal = await pilotBudgetReservieren(store, {
      raum: "pilot-a", mandantId: "m1", funktion: "lokal-check", credits: 0, kostenMaxMikroEuro: 0,
      jetzt: "2027-01-05T10:02:00.000Z",
    });
    expect(lokal.ok).toBe(true);
  });

  it("Monatswechsel setzt nur das globale Monatslimit zurück, niemals das individuelle 60-Tage-Kontingent", async () => {
    const store = memStore();
    await initMitFinanzierung(store, {
      standardKostenLimitMikroEuro: 10 * MIKRO_JE_EURO,
      globalesMonatsLimitMikroEuro: 10 * MIKRO_JE_EURO,
    });
    await pilotBudgetBetreiberAktion(store, {
      raum: "pilot-a", mandantId: "m1", aktion: "kostenlimit_setzen", kostenLimitMikroEuro: 20 * MIKRO_JE_EURO,
      grund: "Individuelles Testlimit über Monatslimit", von: "betreiber-test", jetzt: "2027-01-05T10:00:00.000Z",
    });
    const rJan = await pilotBudgetReservieren(store, {
      raum: "pilot-a", mandantId: "m1", credits: 1000, kostenMaxMikroEuro: 10 * MIKRO_JE_EURO,
      jetzt: "2027-01-20T10:00:00.000Z",
    });
    await pilotBudgetAbrechnen(store, {
      raum: "pilot-a", mandantId: "m1", reservierungId: rJan.reservierungId, status: "ok",
      jetzt: "2027-01-20T10:01:00.000Z",
    });
    const rJanBlock = await pilotBudgetReservieren(store, {
      raum: "pilot-a", mandantId: "m1", credits: 1, kostenMaxMikroEuro: 1000,
      jetzt: "2027-01-25T10:00:00.000Z",
    });
    expect(rJanBlock).toMatchObject({ ok: false, code: "globales_monatslimit_erreicht" });

    // Februar: globales Limit wieder frei, aber individueller Verbrauch (1000 Cr / 10 EUR) bleibt bestehen!
    const rFeb = await pilotBudgetReservieren(store, {
      raum: "pilot-a", mandantId: "m1", credits: 50, kostenMaxMikroEuro: 1 * MIKRO_JE_EURO,
      jetzt: "2027-02-02T10:00:00.000Z",
    });
    expect(rFeb.ok).toBe(true);
    const dFeb = await pilotBudgetDetail(store, { raum: "pilot-a", mandantId: "m1", jetzt: "2027-02-02T10:01:00.000Z" });
    expect(dFeb.verbrauchtCredits).toBe(1000);
    expect(dFeb.verbrauchtMikroEuro).toBe(10 * MIKRO_JE_EURO);
  });

  it("dedupliziert Warnungen bei 75/90/100 % ohne Benachrichtigungsflut", async () => {
    const store = memStore();
    await initMitFinanzierung(store);
    const schritt = async (credits, mikro, ts) => {
      const r = await pilotBudgetReservieren(store, {
        raum: "pilot-a", mandantId: "m1", credits, kostenMaxMikroEuro: mikro, jetzt: ts,
      });
      return pilotBudgetAbrechnen(store, {
        raum: "pilot-a", mandantId: "m1", reservierungId: r.reservierungId, status: "ok", jetzt: ts,
      });
    };
    const w1 = await schritt(1875, 1_000_000, "2027-01-05T10:00:00.000Z"); // 75 %
    expect(w1.warnungenNeu.filter((w) => w.bereich === "betrieb").map((w) => w.stufe)).toEqual([75]);
    const w2 = await schritt(25, 100_000, "2027-01-05T10:01:00.000Z"); // 76 % -> keine Wiederholung!
    expect(w2.warnungenNeu.filter((w) => w.bereich === "betrieb")).toEqual([]);
    const w3 = await schritt(350, 100_000, "2027-01-05T10:02:00.000Z"); // 90 %
    expect(w3.warnungenNeu.filter((w) => w.bereich === "betrieb").map((w) => w.stufe)).toEqual([90]);
    const w4 = await schritt(250, 100_000, "2027-01-05T10:03:00.000Z"); // 100 %
    expect(w4.warnungenNeu.filter((w) => w.bereich === "betrieb").map((w) => w.stufe)).toEqual([100]);
  });

  it("sperrt Live-KI fail-closed bei finanzierungFehlt (0 EUR) und lässt Pool unangetastet", async () => {
    const store = memStore();
    await pilotBudgetEinmaligInitialisieren(store, {
      raum: "pilot-nofin", mandantId: "m1", pilotBeginn: "2027-01-01", pilotEnde: "2027-03-01",
    });
    const aktiv = await pilotBudgetAktivPruefen(store, {
      raum: "pilot-nofin", mandantId: "m1", jetzt: "2027-01-05T10:00:00.000Z",
    });
    expect(aktiv.aktiv).toBe(false);
    const res = await pilotBudgetReservieren(store, {
      raum: "pilot-nofin", mandantId: "m1", credits: 1, kostenMaxMikroEuro: 1000,
      jetzt: "2027-01-05T10:00:00.000Z",
    });
    expect(res).toMatchObject({ ok: false, code: "finanzierung_fehlt" });
    const ue = await pilotBudgetUebersicht(store, { jetzt: "2027-01-05T10:00:00.000Z" });
    expect(ue.finanzierungFehlt).toBe(true);
    expect(ue.zugewiesenePilotFinanzierungMikroEuro).toBe(0);
    expect(store.map.has("ki:guthaben:stand")).toBe(false);
    expect(store.map.get(PILOT_KONFIG_KEY)).toBeUndefined();
    // 0-Credit-Lokalaufruf bleibt nutzbar
    expect((await pilotBudgetReservieren(store, {
      raum: "pilot-nofin", mandantId: "m1", credits: 0, kostenMaxMikroEuro: 0,
      jetzt: "2027-01-05T10:00:00.000Z",
    })).ok).toBe(true);
  });
});

describe("BE-24: Nachbewilligung, Kundensicht-Redaktion & CSV-Schutz", () => {
  it("behandelt Nachbewilligungen ohne Auto-Genehmigung und ohne Verlängerung von 60d/Global-Limit", async () => {
    const store = memStore();
    await initMitFinanzierung(store);
    const anfrage = await pilotNachbewilligungAnfragen(store, {
      raum: "pilot-a", mandantId: "m1", von: "leitung",
      begruendung: "Weitere Schichtplan-Analysen im Pilot", gewuenschteCredits: 1000,
      jetzt: "2027-01-10T10:00:00.000Z",
    });
    expect(anfrage.ok).toBe(true);
    expect(anfrage.anfrage.status).toBe("offen");

    // Noch nicht gutgeschrieben
    let d = await pilotBudgetDetail(store, { raum: "pilot-a", mandantId: "m1", jetzt: "2027-01-10T10:01:00.000Z" });
    expect(d.zugewiesenCredits).toBe(2500);

    const teil = await pilotNachbewilligungEntscheiden(store, {
      anfrageId: anfrage.anfrage.anfrageId,
      entscheidung: "teilgenehmigt",
      bewilligteCredits: 500,
      bewilligteKostenLimitErhoehungMikroEuro: 4 * MIKRO_JE_EURO,
      kommentarKunde: "500 Zusatzcredits wurden kostenfrei bereitgestellt.",
      internVermerk: "GEHEIM_INTERN_4EUR",
      von: "betreiber",
      begruendung: "Teilgenehmigung nach Prüfung",
      jetzt: "2027-01-11T10:00:00.000Z",
    });
    expect(teil.ok).toBe(true);
    d = await pilotBudgetDetail(store, { raum: "pilot-a", mandantId: "m1", jetzt: "2027-01-11T10:01:00.000Z" });
    expect(d.zugewiesenCredits).toBe(3000);
    expect(d.kostenLimitMikroEuro).toBe(24 * MIKRO_JE_EURO);
    expect(d.pilotEnde).toBe("2027-03-01"); // niemals verlängert!

    const ue = await pilotBudgetUebersicht(store, { jetzt: "2027-01-11T10:01:00.000Z" });
    expect(ue.globalesMonatsLimitMikroEuro).toBe(100 * MIKRO_JE_EURO); // niemals erhöht!

    // Zweite Entscheidung derselben Anfrage abgewiesen
    expect((await pilotNachbewilligungEntscheiden(store, {
      anfrageId: anfrage.anfrage.anfrageId, entscheidung: "genehmigt", bewilligteCredits: 500,
      von: "betreiber", begruendung: "Doppelt",
    })).grund).toBe("bereits_entschieden");

    // Strikte Kundensicht-Redaktion (ZERO EUR/Kosten/Margen/Global/internVermerk!)
    const kundensicht = await pilotBudgetKundenSicht(store, {
      raum: "pilot-a", mandantId: "m1", jetzt: "2027-01-11T10:01:00.000Z",
    });
    const json = JSON.stringify(kundensicht);
    expect(json).not.toMatch(/kostenLimit|verbrauchtMikroEuro|reserviertMikroEuro|internVermerk|GEHEIM_INTERN|globalesMonatsLimit|marge|EUR|€/i);
    expect(kundensicht.nachbewilligungen[0].kommentarKunde).toContain("500 Zusatzcredits");
    expect(kundensicht.creditLogik).toEqual(CREDITS_JE_ART);
  });

  it("neutralisiert CSV-Formelinjektionen im Export", async () => {
    const store = memStore();
    await initMitFinanzierung(store, { unternehmensName: "=HYPERLINK(\"http://evil\")" });
    await pilotBudgetBetreiberAktion(store, {
      raum: "pilot-a", mandantId: "m1", aktion: "pausieren",
      grund: "+CMD|' /C calc'!A0", von: "betreiber", jetzt: "2027-01-05T10:00:00.000Z",
    });
    const exp = await pilotBudgetExportDaten(store, { format: "csv", jetzt: "2027-01-05T10:01:00.000Z" });
    expect(exp.ok).toBe(true);
    expect(exp.csv).toContain("\"'=HYPERLINK");
    expect(exp.csv).toContain("\"'+CMD");
  });
});

describe("BE-24: Kunden-UI, Betreiber-UI (SSR) & statische Hygiene", () => {
  it("pilotKontingentAnzeige & PilotKontingentAnzeige leaken keine internen Werte und zeigen 75/90/100 %", () => {
    const rohMitIntern = {
      istPilot: true,
      zugewiesenCredits: 2500,
      verbrauchtCredits: 2300,
      restCredits: 200,
      prozent: 92,
      warnstufe: 90,
      erschoepft: false,
      erschoepfungsGrundKunde: "Internes Kostenlimit von 20 € erreicht", // darf nicht durchrutschen!
      kostenLimitMikroEuro: 20_000_000,
      verbrauchtMikroEuro: 18_000_000,
      globalesMonatsLimitMikroEuro: 100_000_000,
      marge: 0.72,
      pilotBeginn: "2027-01-01",
      pilotEnde: "2027-03-01",
      verbleibendeTage: 40,
      abgelaufen: false,
      pausiert: false,
      nachbewilligungen: [{
        anfrageId: "pna_1",
        status: "offen",
        angefragtAm: "2027-01-10T10:00:00.000Z",
        begruendung: "Mehr Analysen",
        gewuenschteCredits: 500,
        internVermerk: "STRENG_GEHEIM",
        bewilligteKostenLimitErhoehungMikroEuro: 4_000_000,
      }],
    };
    const norm = pilotKontingentAnzeige(rohMitIntern);
    expect(JSON.stringify(norm)).not.toMatch(/kostenLimit|verbrauchtMikroEuro|globalesMonatsLimit|marge|STRENG_GEHEIM|20 €|mikroeuro/i);
    expect(norm.hinweisStufe).toBe("deutlich");

    const html90 = renderToStaticMarkup(h(PilotKontingentAnzeige, {
      pilotBudget: rohMitIntern,
      aktionCredits: 40,
      onNachbewilligungAnfragen: () => {},
    }));
    expect(html90).toContain("Wichtiger Hinweis (90 %)");
    expect(html90).toContain("2300 von 2500 Credits");
    expect(html90).toContain("40 Tage Restlaufzeit");
    expect(html90).toContain("danach 160 Credits verbleibend");
    expect(html90).toContain(PILOT_KONTINGENT_TEXTE.anfrageTitel);
    expect(html90).toContain("In Prüfung");
    expect(html90).not.toMatch(/STRENG_GEHEIM|20 €|Kostenlimit|Marge|Monatslimit/i);

    const html100 = renderToStaticMarkup(h(PilotKontingentAnzeige, {
      pilotBudget: {
        ...rohMitIntern,
        verbrauchtCredits: 1000,
        restCredits: 1500,
        prozent: 100,
        warnstufe: 100,
        erschoepft: true,
        erschoepfungsGrundKunde: "Internes Kostenlimit von 20 € erreicht",
      },
    }));
    expect(html100).toContain("Kontingent ausgeschöpft (100 %)");
    expect(html100).toContain("100 % ausgeschöpft");
    expect(html100).toContain("Ihr verfügbares KI-Pilotkontingent ist ausgeschöpft");
    expect(html100).not.toMatch(/20 €|Kostenlimit|Marge|STRENG_GEHEIM/i);
  });

  it("BetreiberPilotBudgetAnsicht rendert alle 18 Übersichts- & 20 Einzelansichtskennzahlen barrierefrei", () => {
    const uebersicht = {
      ok: true,
      monat: "2027-01",
      aktivePiloten: 2,
      abgelaufenePiloten: 1,
      gesperrteKontingente: 1,
      offeneAnfragen: 1,
      creditsZugewiesenGesamt: 5000,
      creditsVerbrauchtGesamt: 1200,
      creditsRestGesamt: 3800,
      kostenMonatMikroEuro: 8_500_000,
      kostenSeitBeginnMikroEuro: 14_200_000,
      globalesMonatsLimitMikroEuro: 100_000_000,
      globalesMonatsRestMikroEuro: 91_500_000,
      gesamtBetriebsLimitMikroEuro: 400_000_000,
      reserviertGesamtMikroEuro: 500_000,
      reserviertMonatMikroEuro: 500_000,
      zugesagteBudgetsGesamtMikroEuro: 40_000_000,
      rechnerischeUeberbelegungMikroEuro: 0,
      rechnerischeUeberbelegungFinanzierungMikroEuro: 40_000_000,
      prognoseMonatMikroEuro: 25_000_000,
      zugewiesenePilotFinanzierungMikroEuro: 0,
      finanzierungRestMikroEuro: 0,
      finanzierungFehlt: true,
      guthabenStand: null,
      globalPausiert: true,
      warnungenUndSperrgruende: [{ ebene: "global", code: "finanzierung_fehlt", text: "Keine Pilotfinanzierung zugewiesen." }],
      konfig: {
        standardCredits: 2500,
        standardKostenLimitMikroEuro: 20_000_000,
        globalesMonatsLimitMikroEuro: 100_000_000,
        gesamtBetriebsLimitMikroEuro: 400_000_000,
        zugewiesenePilotFinanzierungMikroEuro: 0,
        globalPausiert: true,
      },
      piloten: [{
        raum: "pilot-a",
        mandantId: "m1",
        unternehmensName: "Synthetik Pilot GmbH",
        pilotNummer: 1,
        pilotBeginn: "2027-01-01",
        pilotEnde: "2027-03-01",
        verbleibendeTage: 45,
        abgelaufen: false,
        pausiert: false,
        sperrgrund: null,
        zugewiesenCredits: 2500,
        verbrauchtCredits: 600,
        restCredits: 1900,
        kostenLimitMikroEuro: 20_000_000,
        verbrauchtMikroEuro: 4_000_000,
        restMikroEuro: 16_000_000,
        warnstufe: 0,
        letzteNutzungAm: "2027-01-05T10:00:00.000Z",
      }],
    };
    const detail = {
      raum: "pilot-a",
      mandantId: "m1",
      unternehmensName: "Synthetik Pilot GmbH",
      pilotNummer: 1,
      pilotBeginn: "2027-01-01",
      pilotEnde: "2027-03-01",
      verbleibendeTage: 45,
      abgelaufen: false,
      zugewiesenCredits: 2500,
      verbrauchtCredits: 600,
      reserviertCredits: 0,
      restCredits: 1900,
      kostenLimitMikroEuro: 20_000_000,
      verbrauchtMikroEuro: 4_000_000,
      reserviertMikroEuro: 0,
      restMikroEuro: 16_000_000,
      ausschoepfung: { creditProzent: 24, kostenProzent: 20, maxProzent: 24, warnstufe: 0, erschoepft: false, erschoepfungsGrund: null },
      verbrauchHeute: { credits: 40, mikroEuro: 500_000, aufrufe: 2 },
      verbrauchMonat: { credits: 600, mikroEuro: 4_000_000, aufrufe: 18 },
      jeFunktion: { gutachten: { credits: 400, mikroEuro: 2_500_000, aufrufe: 10, fehler: 1 } },
      erfolgAufrufe: 17,
      fehlerAufrufe: 1,
      letzteNutzungAm: "2027-01-05T10:00:00.000Z",
      pausiert: false,
      sperrgrund: null,
      warnungenGesendet: [],
      offeneReservierungenAnzahl: 0,
      nachbewilligungen: [],
      aenderungsHistorie: [{
        am: "2027-01-01T08:00:00.000Z",
        von: "Pilotstart",
        aktion: "initialisiert",
        vorher: null,
        neu: { zugewiesenCredits: 2500, kostenLimitMikroEuro: 20_000_000 },
        begruendung: "Einmalige Initialisierung",
      }],
    };
    const html = renderToStaticMarkup(h(BetreiberPilotBudgetAnsicht, {
      uebersicht,
      auswahlSchluessel: "pilot-a::m1",
      detail,
    }));
    expect(html).toContain('data-testid="ki-pilot-finanzierung-fehlt"');
    expect(html).toContain('data-testid="ki-pilot-global-pausiert-banner"');
    expect(html).toContain("Noch nicht synchronisiert");
    expect(html).toContain("54,75 €");
    expect(html).toContain("Synthetik Pilot GmbH");
    expect(html).toContain("gutachten");
    expect(html).toContain("17 / 1");
    expect(html).toContain("initialisiert");
    expect(html).toContain("data-testid=\"ki-pilot-konfig-form\"");
    expect(html).toContain("data-testid=\"ki-pilot-aktion-form\"");
    expect(html).toContain("data-testid=\"ki-pilot-entscheid-form\"");
    const ths = [...html.matchAll(/<th\b[^>]*>/g)].map((m) => m[0]);
    expect(ths.length).toBeGreaterThanOrEqual(15);
    for (const th of ths) expect(th).toContain('scope="col"');
  });

  it("hält Reinheit, zero-inline-styles, Crystal-1.5-Hygiene & keine node:-Importe in src/lib ein", () => {
    const lib = lies("src/lib/intelligence-kontingent.js");
    const kundenUi = lies("src/komponenten/intelligence-kontingent.jsx");
    const betreiberUi = lies("src/komponenten/betreiber-pilot-budget.jsx");

    expect(lib).not.toMatch(/from\s+["']node:/);
    expect(lib).not.toMatch(/\/gateway\//);
    expect(lib).not.toMatch(/process\.env/);

    expect(kundenUi).not.toMatch(/fetch\(|XMLHttpRequest|console\.|dangerouslySetInnerHTML|onClick=/);
    expect(betreiberUi).not.toMatch(/style=\{\{/);
    expect(betreiberUi).not.toMatch(/#[0-9a-f]{3,8}\b|rgba?\(|hsla?\(|color-mix\(/i);
    expect(betreiberUi).not.toMatch(/[✓✔✗✘]/);
    const wraps = [...betreiberUi.matchAll(/<div className="c15-kik-tabellen-wrap"[^>]*>/g)].map((m) => m[0]);
    expect(wraps.length).toBeGreaterThanOrEqual(4);
    for (const w of wraps) {
      expect(w).toContain('role="region"');
      expect(w).toContain("tabIndex={0}");
      expect(w).toMatch(/aria-label="[^"]+"/);
    }
  });

  it("HTTP-Endpunkt /api/governance/pilot-nachbewilligung schließt bei deaktiviertem Modul fail-closed mit 404 ab", async () => {
    const { governanceBehandeln } = await import("../server/funktionen/governance.mjs");
    const basis = "http://127.0.0.1:3000";
    const res = await governanceBehandeln(new Request(`${basis}/api/governance/pilot-nachbewilligung`, {
      method: "POST",
      headers: { host: "127.0.0.1:3000", origin: basis, "content-type": "application/json", "x-forwarded-for": "10.9.9.10" },
      body: "{}",
    }), false);
    expect(res.status).toBe(404);
  });
});

describe("BE-24 § 9: Fail-Closed-Status, Auto-Heal, Anhebung, Rollover & Teilabschluss-Abstimmung", () => {
  it("trennt fehlenden Erstwert von Lesefehler und beschädigtem Datensatz (niemals 0 Finanzierung vortäuschen)", async () => {
    const leer = memStore();
    expect(await pilotBudgetAktivPruefen(leer, {
      raum: "kunde-reg", mandantId: "m-reg", jetzt: "2027-01-05T10:00:00.000Z",
    })).toMatchObject({ ok: true, status: "kein_pilot", istPilot: false, aktiv: false });

    const kaputt = memStore();
    kaputt.map.set(pilotBetriebKey("pilot-err", "m1"), { raum: "pilot-err", mandantId: "m1", verbrauchtCredits: -5, pilotBeginn: "2027-01-01", pilotEnde: "2027-03-01" });
    expect(await pilotBudgetAktivPruefen(kaputt, {
      raum: "pilot-err", mandantId: "m1", jetzt: "2027-01-05T10:00:00.000Z",
    })).toMatchObject({ ok: false, status: "ungueltig", istPilot: null, aktiv: false });

    const leseErr = {
      async get() { throw new Error("io_error"); },
      async setJSON() {},
      async list() { throw new Error("io_error"); },
    };
    expect(await pilotBudgetAktivPruefen(leseErr, {
      raum: "pilot-err", mandantId: "m1", jetzt: "2027-01-05T10:00:00.000Z",
    })).toMatchObject({ ok: false, status: "lesefehler", istPilot: null, aktiv: false });

    const kErr = await pilotBudgetKonfigLesen(leseErr);
    expect(kErr.ok).toBe(false);
    expect(kErr.zugewiesenePilotFinanzierungMikroEuro).toBeNull();
    expect(kErr.finanzierungFehlt).toBeNull();
    expect(kErr.globalPausiert).toBe(true);

    const ueErr = await pilotBudgetUebersicht(leseErr, { jetzt: "2027-01-05T10:00:00.000Z" });
    expect(ueErr.ok).toBe(false);
    expect(ueErr.zugewiesenePilotFinanzierungMikroEuro).toBeNull();
    expect(ueErr.finanzierungFehlt).toBeNull();
    const bew = pilotBudgetBewerten(ueErr);
    expect(bew).toMatchObject({
      datenFehler: true,
      zugewiesenePilotFinanzierungMikroEuro: null,
      finanzierungFehlt: null,
      status: "kritisch",
    });

    const ksErr = await pilotBudgetKundenSicht(leseErr, { raum: "pilot-err", mandantId: "m1" });
    expect(ksErr).toMatchObject({ ok: false, status: "lesefehler", istPilot: null });
    expect(typeof pilotWarnungenBearbeiten).toBe("function");
  });

  it("pilotBudgetAnheben deckt Folgeversuche über alle Grenzen ab und stoppt bei fehlender Deckung", async () => {
    const store = memStore();
    await initMitFinanzierung(store, {
      standardKostenLimitMikroEuro: 1_500_000,
      globalesMonatsLimitMikroEuro: 1_500_000,
    });
    await pilotBudgetBetreiberAktion(store, {
      raum: "pilot-a", mandantId: "m1", aktion: "kostenlimit_setzen", kostenLimitMikroEuro: 20 * MIKRO_JE_EURO,
      grund: "Individuelles Testlimit über Monatslimit", von: "betreiber-test", jetzt: "2027-01-05T10:00:00.000Z",
    });
    const r = await pilotBudgetReservieren(store, {
      raum: "pilot-a", mandantId: "m1", funktion: "F2", credits: 1, kostenMaxMikroEuro: 600_000,
      jetzt: "2027-01-05T10:00:00.000Z",
    });
    expect(r.ok).toBe(true);

    const anhOk = await pilotBudgetAnheben(store, {
      raum: "pilot-a", mandantId: "m1", reservierungId: r.reservierungId,
      credits: 8, kostenMaxMikroEuro: 1_200_000,
      jetzt: "2027-01-05T10:00:05.000Z",
    });
    expect(anhOk).toMatchObject({ ok: true, credits: 8, kostenMaxMikroEuro: 1_200_000, deltaCredits: 7, deltaMikro: 600_000 });

    const anhFail = await pilotBudgetAnheben(store, {
      raum: "pilot-a", mandantId: "m1", reservierungId: r.reservierungId,
      credits: 40, kostenMaxMikroEuro: 1_800_000,
      jetzt: "2027-01-05T10:00:10.000Z",
    });
    expect(anhFail).toMatchObject({ ok: false, code: "globales_monatslimit_erreicht" });

    // Unbekannte Kosten halten den gesamten gedeckten Höchstbetrag (1.200.000 µ€), erstattete Credits getrennt!
    const abr = await pilotBudgetAbrechnen(store, {
      raum: "pilot-a", mandantId: "m1", reservierungId: r.reservierungId,
      status: "fehler", tatsaechlichCredits: 0, erstatteteCredits: 8,
      bekannteKostenMikroEuro: 150_000, gedecktMikroEuro: 1_200_000,
      kostenUnbekannt: true, versuchAnzahl: 2,
      jetzt: "2027-01-05T10:00:20.000Z",
    });
    expect(abr).toMatchObject({
      ok: true,
      chargeCredits: 0,
      chargeMikroEuro: 1_200_000,
      freigegebenMikroEuro: 0,
      erstatteteCredits: 8,
      kostenUnbekannt: true,
    });
    const d = await pilotBudgetDetail(store, { raum: "pilot-a", mandantId: "m1", jetzt: "2027-01-05T10:01:00.000Z" });
    expect(d.verbrauchtCredits).toBe(0);
    expect(d.verbrauchtMikroEuro).toBe(1_200_000);
  });

  it("stimmt Teilabschlüsse über Jahreswechsel (Europe/Berlin) ohne Doppelbelastung ab und sperrt ungeklärte Differenzen", async () => {
    const base = memStore();
    await initMitFinanzierung(base, { pilotBeginn: "2026-12-01", pilotEnde: "2027-01-29" });
    // 2026-12-31T22:55:00Z == 2026-12-31 23:55 CET (Monat 2026-12)
    const r = await pilotBudgetReservieren(base, {
      raum: "pilot-a", mandantId: "m1", credits: 8, kostenMaxMikroEuro: 500_000,
      jetzt: "2026-12-31T22:55:00.000Z",
    });
    expect(r).toMatchObject({ ok: true, monat: "2026-12" });

    // Einmaligen Fehler beim zweiten Schreibschritt (gKey) während Abrechnung simulieren
    let failGlobalOnce = true;
    const flakyStore = {
      map: base.map,
      get: (k) => base.get(k),
      list: (o) => base.list(o),
      async setJSON(k, v) {
        if (failGlobalOnce && k === pilotGlobalKey("2026-12")) {
          failGlobalOnce = false;
          throw new Error("split_write_abort");
        }
        return base.setJSON(k, v);
      },
    };
    // 2026-12-31T23:05:00Z == 2027-01-01 00:05 CET (Monat 2027-01!)
    await expect(pilotBudgetAbrechnen(flakyStore, {
      raum: "pilot-a", mandantId: "m1", reservierungId: r.reservierungId,
      status: "ok", tatsaechlichCredits: 8, tatsaechlichMikroEuro: 200_000,
      jetzt: "2026-12-31T23:05:00.000Z",
    })).rejects.toThrow("split_write_abort");

    // Im Folgemonat blockiert der offene Teilabschluss aus 2026-12 neue kostenpflichtige Aufrufe
    const blocked = await pilotBudgetReservieren(base, {
      raum: "pilot-a", mandantId: "m1", credits: 1, kostenMaxMikroEuro: 100_000,
      jetzt: "2027-01-01T10:00:00.000Z",
    });
    expect(blocked).toMatchObject({ ok: false, code: "abgleich_offen" });

    // Wiederholung der Abrechnung / expliziter Abgleich beendet NUR die globale Hälfte in 2026-12 ohne Doppelbelastung
    const abg = await pilotBudgetAbgleichen(base, {
      raum: "pilot-a", mandantId: "m1", monat: "2026-12", jetzt: "2027-01-01T10:05:00.000Z",
    });
    expect(abg).toMatchObject({ ok: true, monat: "2026-12", abgeglichen: true, offenDifferenzen: [] });
    const gDez = await base.get(pilotGlobalKey("2026-12"));
    const gJan = await base.get(pilotGlobalKey("2027-01"));
    expect(gDez.verbrauchtMikroEuro).toBe(200_000);
    expect(gDez.reserviertMikroEuro).toBe(0);
    expect(gJan).toBeNull();
    const d = await pilotBudgetDetail(base, { raum: "pilot-a", mandantId: "m1", jetzt: "2027-01-01T10:06:00.000Z" });
    expect(d.verbrauchtCredits).toBe(8);
    expect(d.verbrauchtMikroEuro).toBe(200_000);
    expect(d.abgleichOffen).toBe(false);
    expect(base.map.has(PILOT_INDEX_KEY)).toBe(true);
  });

  it("pilotStartVerknuepfen wertet pilotBudgetInit aus und heilt fehlende Initialisierung ohne Fristverlängerung", async () => {
    const base = memStore();
    const store = {
      ...base,
      async getMetadata(key) {
        return base.map.has(key) ? { metadata: { stand: "s1" } } : null;
      },
      async getWithMetadata(key) {
        return base.map.has(key) ? { data: structuredClone(base.map.get(key)), metadata: { stand: "s1" }, etag: "e1" } : null;
      },
    };
    await store.setJSON("kern:pilot-heal", {
      version: 9,
      mandanten: [{
        id: "m-heal",
        name: "Heal GmbH",
        preisgestaltung: {
          pilot: { seit: "2027-01-01", von: "Betreiber", grund: "Pilotstart", pilotTage: 60 },
        },
      }],
    });
    const failErg = await pilotStartVerknuepfen(store, {
      raum: "pilot-heal", mandantId: "m-heal", seit: "2027-01-10",
      von: "Betreiber", grund: "Nachholen", dubletteGeklaert: true, einrichtungAbgeschlossen: true,
      pilotBudgetInit: async () => ({ ok: false, grund: "lesefehler" }),
    });
    expect(failErg).toMatchObject({ ok: false, grund: "pilotbudget-init:lesefehler", pilotBudgetInitialisiert: false });

    const healErg = await pilotStartVerknuepfen(store, {
      raum: "pilot-heal", mandantId: "m-heal", seit: "2027-01-20",
      von: "Betreiber", grund: "Nachholen", dubletteGeklaert: true, einrichtungAbgeschlossen: true,
      pilotBudgetInit: pilotBudgetEinmaligInitialisieren,
    });
    expect(healErg).toMatchObject({ ok: true, bereitsGestartet: true, seit: "2027-01-01", pilotBudgetInitialisiert: true, pilotBudgetBereitsInitialisiert: false });
    const d = await pilotBudgetDetail(store, { raum: "pilot-heal", mandantId: "m-heal", jetzt: "2027-01-20T10:00:00.000Z" });
    expect(d.pilotBeginn).toBe("2027-01-01");
    expect(d.pilotEnde).toBe("2027-03-01");
  });

  it("erzeugeStandardPilotBudgetSteuerung blockiert bei fehlendem Store, ungültigen Pilotdaten und offenem Prüffall", async () => {
    const ohneStore = erzeugeStandardPilotBudgetSteuerung({ storeHolen: () => { throw new Error("kein_store"); } });
    expect(await ohneStore.statusPruefen({ raum: "raum-x", mandantId: "m1", mandant: { id: "m1" } }))
      .toMatchObject({ ok: false, status: "store_nicht_verfuegbar", istPilot: null });
    expect((await ohneStore.reservieren({ raum: "raum-x", mandantId: "m1", credits: 1, kostenMaxMikroEuro: 1 })).code)
      .toBe("store_nicht_verfuegbar");

    const store = memStore();
    await store.setJSON("dublette-fall:df-0000000000000001", {
      fallId: "df-0000000000000001", raum: "raum-offen", mandantId: "m1", status: "offen",
    });
    const st = erzeugeStandardPilotBudgetSteuerung({ storeHolen: () => store });
    expect(await st.statusPruefen({ raum: "raum-offen", mandantId: "m1", mandant: { id: "m1" } }))
      .toMatchObject({ ok: true, status: "pruefung_offen", istPilot: null });
    expect(await st.statusPruefen({ raum: "raum-bad", mandantId: "m1", mandant: { id: "m1", preisgestaltung: { pilot: { seit: "kaputt" } } } }))
      .toMatchObject({ ok: false, status: "ungueltig", istPilot: null });
  });
});
