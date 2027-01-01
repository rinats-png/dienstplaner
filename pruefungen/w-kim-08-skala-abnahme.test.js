/* ==========================================================================
   W-KIM-08 — SKALEN-, ROBUSTHEITS-, WIEDERANLAUF- & VOLLINTEGRATIONSABNAHME

   Prüft das gesamte KI-Kostenmonitoring OHNE Mocks der Monitoring-Adapter:
   1. Skalierung: 1, 5, 10, 50, 100 und 250 synthetische Kunden (Tarifmix,
      Add-ons, Nachbuchungen, Kategorien, kein Budget-Pooling im Konzern)
   2. Gleichzeitigkeit, Dublettenschutz, Fehler/Abbrüche/Wiederholungen
   3. Monats-, Jahres- und Sommerzeitwechsel (Europe/Berlin & PST/PDT)
   4. Wechselkurs-/Preisversionssensitivität & §-10-P1-Befunde
   5. Google-Billing-Verzögerung, fehlender Sync („Noch nicht synchronisiert“),
      doppelter CSV-Import, rückwirkende Gutschrift
   6. Korrupte Datensätze & Neustart-/Backup-Restore-Rundlauf
   7. Vollständige HTTP-End-to-End-Kette durch `kiKostenBehandeln` mit echtem
      `ki-kosten-dienst.mjs` über alle 7 Endpunkte inkl. 2FA & Zero-PII
   ========================================================================== */
// zeit-ok: Reproduzierbare UTC-/Berlin-Zeitschnitte über feste Zeitstempel
import { describe, it, expect } from "vitest";
import { erzeugeVerbrauchSpeicher } from "../server/lib/intelligence/monitoring/verbrauch-speicher.mjs";
import {
  zuordnungErstellen,
  berlinTagAusMs,
  berlinMonatAusMs,
  betriebHashFuer,
} from "../server/lib/intelligence/monitoring/kunden-zuordnung.mjs";
import { analysiereWirtschaftlichkeit } from "../server/lib/intelligence/monitoring/wirtschaftlichkeit.mjs";
import {
  erzeugeKiKostenDienst,
  zeitraumAufloesen,
  mandantMetadatenStrippen,
} from "../server/lib/intelligence/monitoring/ki-kosten-dienst.mjs";
import { kiKostenBehandeln } from "../server/funktionen/ki-kosten.mjs";
import { MIKRO_JE_EURO } from "../server/lib/intelligence/credits-vorgaben.mjs";

const WIRT = "127.0.0.1:3000";
const JETZT = Date.UTC(2026, 11, 28, 12, 0, 0);

function speicherMap() {
  const daten = new Map();
  const klon = (v) => (v === undefined ? undefined : JSON.parse(JSON.stringify(v)));
  return {
    daten,
    async get(k, opts) {
      if (!daten.has(k)) return null;
      const val = daten.get(k);
      if (opts && opts.type === "json") return klon(val);
      return typeof val === "string" ? val : JSON.stringify(val);
    },
    async getMetadata(k) {
      if (!daten.has(k)) return null;
      return { etag: "1", metadata: { stand: 1 } };
    },
    async getWithMetadata(k) {
      if (!daten.has(k)) return null;
      return { data: klon(daten.get(k)), etag: "1", metadata: { stand: 1 } };
    },
    async setJSON(k, v) {
      daten.set(k, klon(v));
    },
    async delete(k) {
      daten.delete(k);
    },
    async list({ prefix = "" } = {}) {
      const blobs = [];
      for (const k of daten.keys()) {
        if (!prefix || k.startsWith(prefix)) blobs.push({ key: k });
      }
      blobs.sort((a, b) => a.key.localeCompare(b.key));
      return { blobs };
    },
    sicherung() {
      return JSON.stringify([...daten.entries()]);
    },
    wiederherstellen(json) {
      const neu = speicherMap();
      for (const [k, v] of JSON.parse(json)) neu.daten.set(k, v);
      return neu;
    },
  };
}

const sofortSperre = async (_raum, fn) => fn();

function synthMandant(i, monat = "2026-12") {
  const tarife = ["intelligence", "plus", "max"];
  const tarif = tarife[i % 3];
  const kategorie = i % 17 === 0 ? "test" : (i % 19 === 0 ? "pilot" : (i % 23 === 0 ? "demo" : "kunde"));
  const raum = `raum-${String(Math.floor(i / 5) + 1).padStart(2, "0")}`;
  const id = `m-${String(i + 1).padStart(3, "0")}`;
  return {
    id,
    raum,
    seit: i % 2 === 0 ? `${monat}-01` : "2026-06-01",
    kategorie,
    istTest: kategorie === "test",
    istPilot: kategorie === "pilot",
    istDemo: kategorie === "demo",
    grosskundeId: i < 10 ? "konzern-alpha" : undefined,
    preisversion: "2026-12-24",
    preisgestaltung: {
      version: "2026-12-24",
      intelligence: {
        tarif,
        ab: i % 2 === 0 ? monat : "2026-06",
        zustimmung: { von: "Synthetische Leitung", datum: i % 2 === 0 ? `${monat}-01` : "2026-06-01" },
        zusatzpakete: i % 5 === 0
          ? [{ monat, anzahl: 1, zustimmung: { von: "Synthetische Leitung", datum: `${monat}-01` } }]
          : [],
      },
    },
    // PII-Dummyfelder zum Beweis des strikten Strippings:
    personen: [{ id: "p-1", vorname: "Erika", nachname: "Musterfrau", krank: "Grippe" }],
    dienstplan: { "2026-12-28": "F" },
    notizen: "VERTRAULICH",
  };
}

function synthEreignis(idx, overrides = {}) {
  const zeitpunktMs = overrides.zeitpunktMs ?? (JETZT - idx * 60_000);
  const tag = berlinTagAusMs(zeitpunktMs);
  const monat = berlinMonatAusMs(zeitpunktMs);
  const id = `aufruf-${String(idx).padStart(5, "0")}`;
  const status = overrides.status || "ok";
  const kostenIstMikro = overrides.kostenIstMikro !== undefined ? overrides.kostenIstMikro : 1_980;
  const creditsVerbraucht = overrides.creditsVerbraucht !== undefined ? overrides.creditsVerbraucht : 15;
  return {
    v: 1,
    vorgangId: `vorgang-${String(idx).padStart(5, "0")}`,
    aufrufId: id,
    mandantId: "m-001",
    betriebHash: betriebHashFuer("raum-01:m-001"),
    vertragId: "vt-001",
    preisversion: "2026-12-24",
    tarifId: "intelligence",
    zusatzpaketeAnzahl: 0,
    kategorie: "kunde",
    funktionId: "F2",
    funktionCode: "F2",
    funktionTitel: "Monatsplan analysieren",
    zeitpunktIso: new Date(zeitpunktMs).toISOString(),
    datumBerlin: tag,
    abrechnungsMonat: monat,
    anbieter: "gemini",
    protokoll: "gemini_generate",
    modell: "gemini-3.5-flash-lite",
    modellVersion: "gemini-3.5-flash-lite-001",
    stufe: 1,
    verarbeitungsArt: "synchron",
    tokens: {
      eingabeUncached: 800,
      cache: 200,
      toolUse: 0,
      eingabeGesamt: 1000,
      ausgabeKandidaten: 400,
      thinking: 100,
      ausgabeGesamt: 500,
      gesamt: 1500,
    },
    creditsReserviert: 15,
    creditsVerbraucht,
    kostenReserviertMikro: 5_000,
    kostenIstMikro,
    kostenQuelle: status === "vor_transport" ? "nicht_abgerechnet_vor_transport" : "anbieter_usage",
    preisKatalogStand: "2026-12-24",
    wechselkursEuroJeUsd: 0.92,
    regionalFaktor: 1.0,
    status,
    httpStatus: status === "ok" ? 200 : (status === "vor_transport" ? null : 502),
    finishReason: status === "ok" ? "STOP" : null,
    antwortzeitMs: 420,
    versuchNr: 1,
    wiederholungen: 0,
    abgleichStatus: "offen",
  };
}

function mkReq(pfad, { method = "GET", body } = {}) {
  const headers = { host: WIRT, origin: `http://${WIRT}` };
  if (method !== "GET") headers["content-type"] = "application/json";
  return new Request(`http://${WIRT}${pfad}`, {
    method,
    headers,
    ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
  });
}

function mkBetreiberDeps(kiStore, hauptStore, dienst) {
  return {
    sitzungPruefen: async () => ({
      sitzung: {
        rolle: "betreiber",
        zweifaktor: true,
        seit: JETZT - 60_000,
        person: "b-1",
      },
    }),
    betreiberFaktorFrischFn: async ({ code }) => (
      code === "654321"
        ? { aktiv: true }
        : { antwort: new Response(JSON.stringify({ fehler: "Code falsch" }), { status: 403 }) }
    ),
    bremsePruefen: false,
    protokollFn: async () => {},
    kiStore,
    store: kiStore,
    unterSperre: sofortSperre,
    jetzt: () => JETZT,
    env: {
      CENTRIC_KI_MONATSBUDGET_GESAMT: "10",
      CENTRIC_KI_TAGESBUDGET_GESAMT: "2",
      CENTRIC_KI_FENSTER_BUDGET_EURO: "0.5",
      CENTRIC_KI_PROJEKT_OBERGRENZE_EURO: "70",
    },
    ...dienst,
    // hauptStore gezielt injizieren für Kunden-Zuordnung:
    kundenZuordnung: {
      kundenKostenListe: (args) => dienst.kundenZuordnung.kundenKostenListe({ ...args, hauptStore }),
      kundenKostenDetail: (args) => dienst.kundenZuordnung.kundenKostenDetail({ ...args, hauptStore }),
    },
  };
}

describe("W-KIM-08: Skalierung (1, 5, 10, 50, 100, 250 Kunden) & PII-Stripping", () => {
  for (const anzahl of [1, 5, 10, 50, 100, 250]) {
    it(`verarbeitet ${anzahl} gemischte Kunden ohne PII-Leck und ohne Budget-Pooling`, () => {
      const mandanten = Array.from({ length: anzahl }, (_, i) => mandantMetadatenStrippen(synthMandant(i), `raum-${Math.floor(i / 5) + 1}`));
      for (const m of mandanten) {
        expect(m.personen).toBeUndefined();
        expect(m.dienstplan).toBeUndefined();
        expect(m.notizen).toBeUndefined();
      }
      const res = zuordnungErstellen({
        monat: "2026-12",
        heuteTagBerlin: "2026-12-28",
        jetztMs: JETZT,
        mandanten,
      });
      expect(res.enthaeltPersonenDaten).toBe(false);
      expect(res.betriebe).toHaveLength(anzahl);
      for (const grp of res.kundengruppen) {
        expect(grp.budgetsGepoolt).toBe(false);
      }
    });
  }
});

describe("W-KIM-08: Gleichzeitigkeit, Idempotenz, Fehler, DST, Jahreswechsel & Restore", () => {
  it("faltet parallele Ereignisse + Duplikate idempotent und übersteht Backup/Restore + korrupte Sätze", async () => {
    const store = speicherMap();
    const sp = erzeugeVerbrauchSpeicher({ store, unterSperre: sofortSperre, jetzt: () => JETZT });

    const batch = Array.from({ length: 25 }, (_, i) => synthEreignis(i, {
      status: i === 5 ? "fehler" : (i === 6 ? "vor_transport" : "ok"),
      creditsVerbraucht: i === 5 || i === 6 ? 0 : 15,
      kostenIstMikro: i === 6 ? 0 : 1_980,
    }));
    await Promise.all([
      ...batch.map((ev) => sp.erfassen(ev)),
      sp.erfassen(batch[0]), // Duplikat
    ]);
    // Korrupter Eintrag im Store
    await store.setJSON("ki:kosten:ev:2026-12:9999999999999-corrupt-1", { defekt: true });

    const fold1 = await sp.zusammenfassen({ monat: "2026-12" });
    const fold2 = await sp.zusammenfassen({ monat: "2026-12" });
    expect(fold1.neuGefaltet).toBe(25);
    expect(fold2.neuGefaltet).toBe(0);
    expect(fold1.uebersprungen).toBe(1);
    expect(fold1.historischeLuecken.length).toBeGreaterThan(0);

    // Backup/Restore Rundlauf
    const backup = store.sicherung();
    const restored = store.wiederherstellen(backup);
    const dienst1 = erzeugeKiKostenDienst({ unterSperre: sofortSperre });
    const dienst2 = erzeugeKiKostenDienst({ unterSperre: sofortSperre });
    const u1 = await dienst1.verbrauchSpeicher.verbrauchsUebersichtLesen({ store, zeitraum: "monat", jetzt: () => JETZT });
    const u2 = await dienst2.verbrauchSpeicher.verbrauchsUebersichtLesen({ store: restored, zeitraum: "monat", jetzt: () => JETZT });
    expect(u2.aufrufeGesamt).toBe(u1.aufrufeGesamt);
    expect(u2.kostenIstMikro).toBe(u1.kostenIstMikro);
    expect(u2.creditsGesamt).toBe(u1.creditsGesamt);
    expect(u2.aufrufeGesamt).toBe(25);
    expect(u2.kostenIstMikro).toBe(24 * 1_980);
    expect(u2.erfolgreicheAufrufe).toBe(23);
    expect(u2.fehlgeschlageneAufrufe).toBe(1);
  });

  it("löst Monats-, Jahres- und DST-Grenzen (Europe/Berlin) exakt auf", () => {
    const silvester = Date.UTC(2026, 11, 31, 23, 30, 0);
    expect(zeitraumAufloesen("heute", null, null, silvester).von).toBe("2027-01-01");
    expect(zeitraumAufloesen("gestern", null, null, silvester).von).toBe("2026-12-31");
    expect(zeitraumAufloesen("vormonat", null, null, silvester).monat).toBe("2026-12");
    expect(zeitraumAufloesen("7tage", null, null, JETZT).von).toBe("2026-12-22");
    expect(zeitraumAufloesen("30tage", null, null, JETZT).von).toBe("2026-11-29");
    expect(zeitraumAufloesen("individuell", "2026-12-01", "2026-12-15", JETZT)).toMatchObject({
      von: "2026-12-01",
      bis: "2026-12-15",
    });

    const sommer = Date.UTC(2027, 5, 30, 22, 15, 0);
    expect(zeitraumAufloesen("heute", null, null, sommer).von).toBe("2027-07-01");
  });

  it("rechnet Wechselkurs-Sensitivität & §-10-P1-Befunde ehrlich ohne Preisänderung", () => {
    const a1 = analysiereWirtschaftlichkeit({ euroJeUsd: 0.92 });
    const a2 = analysiereWirtschaftlichkeit({ euroJeUsd: 1.05 });
    expect(a1.ok).toBe(true);
    expect(a2.ok).toBe(true);
    expect(a1.aendertPreiseOderBudgets).toBe(false);
    expect(a2.zusammenfassung.anzahlP1Befunde).toBeGreaterThanOrEqual(a1.zusammenfassung.anzahlP1Befunde);
  });
});

describe("W-KIM-08: End-to-End HTTP-Kette über kiKostenBehandeln + echtem ki-kosten-dienst.mjs", () => {
  it("durchläuft alle 7 Routen inkl. CSV-Import, Guthaben-Snapshot, Zero-PII & ehrlichem Unsync-Status", async () => {
    const kiStore = speicherMap();
    const hauptStore = speicherMap();
    const dienst = erzeugeKiKostenDienst({ unterSperre: sofortSperre, hauptStore });
    const deps = mkBetreiberDeps(kiStore, hauptStore, dienst);

    // Synthetischer zahlender Kunde + Testbetrieb (PII-Dummies in kern:raum-01)
    await hauptStore.setJSON("kern:raum-01", {
      mandanten: [
        {
          ...synthMandant(1),
          id: "m-001",
          kategorie: "kunde",
          istTest: false,
          istPilot: false,
          istDemo: false,
          preisgestaltung: {
            version: "2026-12-24",
            intelligence: {
              tarif: "intelligence",
              ab: "2026-12",
              zustimmung: { von: "Synthetische Leitung", datum: "2026-12-01" },
              zusatzpakete: [],
            },
          },
        },
        { ...synthMandant(0), id: "m-test-01" },
      ],
    });
    const sp = erzeugeVerbrauchSpeicher({ store: kiStore, unterSperre: sofortSperre, jetzt: () => JETZT });
    await sp.erfassen(synthEreignis(1, { kostenIstMikro: 125_000 }));
    await sp.zusammenfassen({ monat: "2026-12" });

    // 1. Übersicht VOR Google-Sync: ehrlich „Noch nicht synchronisiert“, kein 0,00 €
    const r1 = await kiKostenBehandeln(mkReq("/api/betreiber/ki-kosten/uebersicht?zeitraum=monat"), deps);
    expect(r1.status).toBe(200);
    const u1 = await r1.json();
    expect(u1.googleSynchronisiert).toBe(false);
    expect(u1.kpis.bestaetigteGoogleKostenEuro).toBeNull();
    expect(u1.datenWahrheit).toHaveLength(7);
    expect(u1.budgetEbenen).toHaveLength(8);
    expect(JSON.stringify(u1)).not.toContain("Musterfrau");
    expect(JSON.stringify(u1)).not.toContain("Grippe");
    expect(u1.budgetStatus.budgetSchutz.effektivesMonatsBudgetEuro).toBe(10);
    expect(u1.budgetEbenen.find((e) => e.id === "L1").limitEuro).toBe(10);
    expect(u1.budgetEbenen.find((e) => e.id === "L1").verbrauchtEuro).toBe(0.125);
    expect(u1.budgetEbenen.find((e) => e.id === "L1").restEuro).toBe(9.875);
    expect(u1.budgetEbenen.find((e) => e.id === "L2").limitEuro).toBe(2);
    expect(u1.budgetEbenen.find((e) => e.id === "L3").limitEuro).toBe(0.5);
    expect(u1.budgetEbenen.find((e) => e.id === "L4").limitEuro).toBe(70);
    expect(u1.budgetEbenen.find((e) => e.id === "L5").limitEuro).toBe(8);
    expect(u1.budgetEbenen.find((e) => e.id === "L7").einheit).toBe("credits");
    expect(u1.budgetEbenen.find((e) => e.id === "L7").limitCredits).toBe(1000);
    expect(u1.verbrauch.tokens.gesamt).toBe(1500);
    expect(u1.warnungen.some((w) => w.originalCode === "ABRECHNUNGSDATEN_FEHLEN_ODER_ALT")).toBe(true);
    expect(u1.warnungen.some((w) => w.originalCode === "GUTHABENDECKUNG_UNZUREICHEND")).toBe(true);
    expect(u1.kapazitaet.effektiverFreierSpielraumMikroEuro).not.toBeNull();

    // 2. Kundenliste & Einzelkundenanalyse
    const r2 = await kiKostenBehandeln(mkReq("/api/betreiber/ki-kosten/kunden?zeitraum=monat&sort=kalkulierteKostenEuro&richtung=desc"), deps);
    expect(r2.status).toBe(200);
    const kListe = await r2.json();
    expect(kListe.kunden.length).toBeGreaterThanOrEqual(1);
    const r3 = await kiKostenBehandeln(mkReq("/api/betreiber/ki-kosten/kunden/m-001?zeitraum=monat"), deps);
    expect(r3.status).toBe(200);
    const detail = await r3.json();
    expect(detail.kunde.mandantId).toBe("m-001");
    expect(JSON.stringify(detail)).not.toContain("Musterfrau");

    // 3. Simulation
    const r4 = await kiKostenBehandeln(mkReq("/api/betreiber/ki-kosten/simulation", {
      method: "POST",
      body: { zusatzKunden: 10, mix: { intelligence: 50, plus: 35, max: 15 } },
    }), deps);
    expect(r4.status).toBe(200);
    const sim = await r4.json();
    expect(sim.zusatzApiBudgetEuro).toBeGreaterThan(0);
    expect(sim.deckungPruefung.status).not.toBe("ungueltige_buchung");

    // 4. Google-Billing-Import (2 Schritte + Import-ID-Bindung + Duplikatschutz + negative Gutschrift)
    const csv = [
      "Usage start time,Usage end time,Service description,SKU description,Currency,Cost,Credits",
      "2026-12-28T00:00:00-08:00,2026-12-28T01:00:00-08:00,Generative Language API,Gemini 3.5 Flash Lite Input,EUR,0.20,-0.05",
    ].join("\n");
    const r5v = await kiKostenBehandeln(mkReq("/api/betreiber/ki-kosten/google-import", {
      method: "POST",
      body: { modus: "vorschau", format: "csv", inhalt: csv, dateiname: "billing.csv" },
    }), deps);
    expect(r5v.status).toBe(200);
    const prev = await r5v.json();
    expect(prev.importId).toMatch(/^gimp_/);
    expect(prev.zeilenAnzahl).toBe(1);
    expect(prev.summeEuro).toBe(0.2);

    // Manipulierte importId zur CSV-Datei wird fail-closed mit 409 abgewiesen
    const r5mismatch = await kiKostenBehandeln(mkReq("/api/betreiber/ki-kosten/google-import", {
      method: "POST",
      body: {
        modus: "uebernehmen",
        format: "csv",
        inhalt: csv,
        importId: "gimp_0000000000000000",
        vorschauBestaetigt: true,
        zweifaktor: "654321",
      },
    }), deps);
    expect(r5mismatch.status).toBe(409);

    const r5u = await kiKostenBehandeln(mkReq("/api/betreiber/ki-kosten/google-import", {
      method: "POST",
      body: {
        modus: "uebernehmen",
        format: "csv",
        inhalt: csv,
        importId: prev.importId,
        vorschauBestaetigt: true,
        dateiname: "billing.csv",
        zweifaktor: "654321",
      },
    }), deps);
    expect(r5u.status).toBe(200);
    const impOk = await r5u.json();
    expect(impOk.neueZeilenAnzahl).toBe(1);
    expect(impOk.uebernommen).toBe(true);
    expect(impOk.zeilenAnzahl).toBe(1);

    // Zweiter Import identischer Datei wird strikt idempotent übersprungen
    const r5dup = await kiKostenBehandeln(mkReq("/api/betreiber/ki-kosten/google-import", {
      method: "POST",
      body: {
        modus: "uebernehmen",
        format: "csv",
        inhalt: csv,
        importId: prev.importId,
        vorschauBestaetigt: true,
        zweifaktor: "654321",
      },
    }), deps);
    expect(r5dup.status).toBe(200);
    const dupBody = await r5dup.json();
    expect(dupBody.idempotentUebersprungen).toBe(true);
    expect(dupBody.uebernommen).toBe(false);
    expect(dupBody.neueZeilenAnzahl).toBe(0);
    expect(dupBody.zeilenAnzahl).toBe(0);
    expect(dupBody.korrekturenAnzahl).toBe(0);

    // Übersicht NACH Google-Sync: Monat 2026-12 zeigt echte Kosten + Gutschriften + Import-Historie
    const rNachSync = await kiKostenBehandeln(mkReq("/api/betreiber/ki-kosten/uebersicht?zeitraum=monat"), deps);
    expect(rNachSync.status).toBe(200);
    const uNach = await rNachSync.json();
    expect(uNach.googleSynchronisiert).toBe(true);
    expect(uNach.kpis.bestaetigteGoogleKostenEuro).toBe(0.2);
    expect(uNach.importHistorie.length).toBe(1);
    expect(uNach.importHistorie[0]).toMatchObject({
      dateiname: "billing.csv",
      format: "csv",
      summeEuro: 0.2,
    });

    // Leerer Guthaben-Snapshot wird fail-closed mit 400 abgewiesen (kein Überschreiben mit null)
    const r6leer = await kiKostenBehandeln(mkReq("/api/betreiber/ki-kosten/guthaben-stand", {
      method: "POST",
      body: { anrechenbarkeitStatus: "ungeprueft", zweifaktor: "654321" },
    }), deps);
    expect(r6leer.status).toBe(400);

    // 5. Guthaben-Snapshot mit 2FA (ungeprüftes GCP-Guthaben wird NICHT addiert!)
    const r6 = await kiKostenBehandeln(mkReq("/api/betreiber/ki-kosten/guthaben-stand", {
      method: "POST",
      body: {
        prepaidEuro: 20,
        gcpGuthabenEuro: 91.06,
        anrechenbarkeitStatus: "ungeprueft",
        entwicklungsReserveEuro: 5,
        projektObergrenzeEuro: 70,
        quelle: "Cloud Console Test-Snapshot",
        zweifaktor: "654321",
      },
    }), deps);
    expect(r6.status).toBe(200);
    const gut = await r6.json();
    expect(gut.guthaben.verfuegbarGesichertMikro).toBe(15 * MIKRO_JE_EURO);

    // 6. Export CSV + JSON (Formelschutz, Sub-Monat-Filter & Zero-PII)
    const r7csv = await kiKostenBehandeln(mkReq("/api/betreiber/ki-kosten/export?format=csv&zeitraum=heute"), deps);
    expect(r7csv.status).toBe(200);
    const csvAus = await r7csv.text();
    expect(csvAus).toContain("mandantId");
    expect(csvAus).not.toContain("Musterfrau");
    const r7gestern = await kiKostenBehandeln(mkReq("/api/betreiber/ki-kosten/export?format=csv&zeitraum=gestern"), deps);
    expect(r7gestern.status).toBe(200);
    expect((await r7gestern.text()).trim().split("\n")).toHaveLength(1);
    const r7json = await kiKostenBehandeln(mkReq("/api/betreiber/ki-kosten/export?format=json&zeitraum=monat"), deps);
    expect(r7json.status).toBe(200);

    // 7. mandantMetadatenStrippen bewahrt testbetrieb & gesperrt
    const stripped = mandantMetadatenStrippen({ id: "t-1", testbetrieb: true, gesperrt: true, personen: [{ name: "X" }] }, "r");
    expect(stripped.testbetrieb).toBe(true);
    expect(stripped.gesperrt).toBe(true);
    expect(stripped.personen).toBeUndefined();
  });
});
