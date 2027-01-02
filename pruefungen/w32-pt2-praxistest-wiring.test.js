/* ==========================================================================
   W32-PT2 — E2E PRAXISTEST-VERDRAHTUNG, BUDGET-HÄRTUNG & BOOL (wahr|falsch)

   Prüft vollständig gemockt (0 echte Gemini-API-Calls, Praxistest bleibt
   im Produktivzustand `bereit` / `aktiv=false` / `aufrufe=0`):
   1. `erzeugeProduktivesGeminiGateway` reicht `praxistestSteuerung` an
      `erzeugeGeminiLaufzeit` weiter (fail-closed bei geschlossenem Gate).
   2. `erzeugeLaufzeitPraxistestSteuerung` löst `betriebKey` (`${raum}|${idx}`)
      strikt über `kontext` + `mandantId` + `kategorie === "test"` auf:
      - `bereit` / inaktiv → reguläre Grenzen (`10 / 2 / 0,50 / 70`), keine
        `praxistestLaufId` / `praxistestPhase` im Verbrauchsereignis.
      - aktives `pt-*` → erhöhte Grenzen (`20 / 2 / 40`), separate
        `2,00 €`-Fensterbuchung, `praxistestLaufId` & `praxistestPhase`
        im Verbrauchsereignis (gültig laut `aufrufEreignisPruefen`),
        0 Leaks in die HTTP-Nutzlast.
      - Phasenwechsel wird im Ereignis exakt abgebildet.
      - Nicht-`pt-*`-Raum, `pt-*` mit `kategorie: "kunde"` und gespoofter
        Quer-Raum bleiben fail-closed auf regulären Grenzen.
   3. `gateway.mjs` übernimmt `praxistestLaufId` / `praxistestPhase` nur bei
      `kategorie === "test"` und gültigem Format (sonst weggelassen).
   4. `berechnePraxistestStatus` + Laufzeit-Auto-Revert:
      - Hard-Stop bei `40 €` (`gesamt_budget_erreicht`)
      - Hard-Stop bei `70 €` (`projekt_obergrenze_erreicht`)
      - Geschützte Reserve `14,75 €` über mehrere Läufe & Nicht-Test-Verbrauch
        hinweg (keine Doppelzählung; `restPrepaidMikro` zieht `projektVerbrauchtMikro` ab)
      - Automatisches Zurückfallen auf reguläre Grenzen (`10 / 2 / 0,50 / 70`)
        nach Beendigung, Hard-Stop und TTL-Ablauf.
   5. `aktion: "zuruecksetzen"` (`ki-kosten-dienst.mjs` → `praxistestAbschliessen`)
      leert `laufId` / `aktiviertAmIso` / `gueltigBisIso` und bewahrt den
      historischen Verbrauch vollständig als `historischerVerbrauchMikro`.
   6. `pruefer.mjs` (`W32-KI1` P2): `BOOL_AUSSAGE_GLOBAL` erkennt auch
      deutsche `wahr|falsch`-Bool-Aussagen (Positiv- und Negativfälle).
   ========================================================================== */
// zeit-ok: Reproduzierbare UTC-/Berlin-Zeitschnitte über feste Zeitstempel
import { describe, it, expect, vi } from "vitest";
import { AsyncLocalStorage } from "node:async_hooks";
import { randomBytes } from "node:crypto";
import { erzeugeProduktivesGeminiGateway } from "../server/lib/intelligence/transport/gemini-server.mjs";
import { erzeugeLaufzeitPraxistestSteuerung, ladePraxistestSnapshot } from "../server/lib/intelligence/hilfe/gateway.mjs";
import { erzeugeSchluesselbund } from "../server/lib/intelligence/gateway/schluessel.mjs";
import { erzeugeAudit } from "../server/lib/intelligence/gateway/audit.mjs";
import { ausgabePruefen } from "../server/lib/intelligence/gateway/pruefer.mjs";
import {
  PRAXISTEST_SCHLUESSEL,
  PRAXISTEST_VORGABE_2026_12_31,
  berechnePraxistestStatus,
  praxistestAktivieren,
  praxistestPhaseWechseln,
  praxistestAbschliessen,
} from "../server/lib/intelligence/monitoring/praxistest-budget.mjs";
import { aufrufEreignisPruefen } from "../server/lib/intelligence/monitoring/verbrauch-speicher.mjs";
import { erzeugeKiKostenDienst } from "../server/lib/intelligence/monitoring/ki-kosten-dienst.mjs";
import { sperrlisteBilden } from "../server/lib/intelligence/leckpruefung.mjs";
import { bestand as fixtureBestand, NAMENSPOLITIK_TEST } from "./intelligence-gateway-fixture.mjs";

const T0 = Date.UTC(2026, 11, 31, 10, 0, 0);

function mkEnv(extra = {}) {
  return {
    CENTRIC_KI_ANBIETER_LIVE: "ja",
    CENTRIC_KI_ANBIETER_SCHLUESSEL: "SYNTH-KEY-W32-PT2-WIRING-0123456789abcdef",
    CENTRIC_GEMINI_ENDPUNKT: "vertex_gemini",
    CENTRIC_GEMINI_PROJEKT: "synth-projekt-w32-pt2",
    CENTRIC_GEMINI_REGION: "europe-west3",
    CENTRIC_KI_AVV_DATUM: "2026-01-15",
    CENTRIC_KI_MONATSBUDGET_GESAMT: "10",
    CENTRIC_KI_TAGESBUDGET_GESAMT: "2",
    CENTRIC_KI_FENSTER_BUDGET_EURO: "0.50",
    CENTRIC_KI_PROJEKT_OBERGRENZE_EURO: "70",
    CENTRIC_KI_ALIAS_SCHLUESSEL: randomBytes(32).toString("hex"),
    CENTRIC_KI_MAC_SCHLUESSEL: randomBytes(32).toString("hex"),
    ...extra,
  };
}

function mkMapStore() {
  const daten = new Map();
  return {
    daten,
    async get(k) {
      return daten.has(k) ? structuredClone(daten.get(k)) : null;
    },
    async setJSON(k, v) {
      daten.set(k, structuredClone(v));
    },
    async delete(k) {
      daten.delete(k);
    },
    async list({ prefix = "" } = {}) {
      return {
        blobs: [...daten.keys()]
          .filter((k) => k.startsWith(prefix))
          .sort()
          .map((key) => ({ key })),
      };
    },
  };
}

function mkEreignis(over = {}) {
  return {
    v: 1,
    vorgangId: "vorgang-w32-pt2",
    aufrufId: "aufruf-1",
    mandantId: "pt-01",
    betriebHash: "0123456789abcdef01234567",
    vertragId: null,
    preisversion: null,
    tarifId: "max",
    zusatzpaketeAnzahl: 0,
    kategorie: "test",
    funktionId: "F9",
    funktionCode: "F9",
    funktionTitel: "Hilfe-Assistent",
    zeitpunktIso: new Date(T0 + 60_000).toISOString(),
    datumBerlin: "2026-12-31",
    abrechnungsMonat: "2026-12",
    anbieter: "google_gemini",
    protokoll: "vertex_gemini",
    modell: "gemini-2.5-flash",
    modellVersion: null,
    stufe: 1,
    verarbeitungsArt: "synchron",
    tokens: {
      eingabeUncached: 120,
      cache: 0,
      toolUse: 0,
      eingabeGesamt: 120,
      ausgabeKandidaten: 30,
      thinking: 0,
      ausgabeGesamt: 30,
      gesamt: 150,
    },
    creditsReserviert: 1,
    creditsVerbraucht: 1,
    kostenReserviertMikro: 100_000,
    kostenIstMikro: 100_000,
    kostenQuelle: "anbieter_usage",
    preisKatalogStand: null,
    wechselkursEuroJeUsd: 0.92,
    regionalFaktor: 1,
    status: "ok",
    httpStatus: 200,
    finishReason: "STOP",
    antwortzeitMs: 120,
    versuchNr: 1,
    wiederholungen: 0,
    abgleichStatus: "offen",
    ...over,
  };
}

function mkAktiveKonfig(over = {}) {
  return {
    ...PRAXISTEST_VORGABE_2026_12_31,
    v: 1,
    status: "aktiv",
    laufId: "w32-pt2-lauf-1",
    aktivePhase: "erstlauf",
    aktiviertAmIso: new Date(T0).toISOString(),
    gueltigBisIso: new Date(T0 + 24 * 3_600_000).toISOString(),
    abgeschlossenAmIso: null,
    abschlussGrund: null,
    zusammenfassung: null,
    erlaubteTestMandanten: ["pt-01"],
    ...over,
  };
}

describe("W32-PT2: E2E Praxistest-Verdrahtung über gemini-server → gemini-laufzeit → gateway → verbrauch", () => {
  it("verdrahtet bereit/inaktiv (reguläre Grenzen), aktives pt-* (20/2/40 + Lauf/Phase), Isolation & Auto-Revert", async () => {
    const env = mkEnv();
    const kontext = new Map();
    const snapshotSpeicher = new AsyncLocalStorage();
    const praxistestSteuerung = erzeugeLaufzeitPraxistestSteuerung({
      kontext,
      snapshotSpeicher,
    });
    const protokollierteEvents = [];
    const fetchBodies = [];
    let aktuelleZeit = T0 + 1_000;
    let aktuellesMeta = { kategorie: "kunde", mandantId: "reg-01" };

    const bestaende = {
      "raum-pt": { version: 1, mandanten: [{ id: "pt-01", name: "Testbetrieb", personen: [{ id: "p-pt", vorname: "Testa", nachname: "Pruefung", rolle: "leitung" }] }] },
      "raum-pt-kunde": { version: 1, mandanten: [{ id: "pt-01", name: "FalschKunde", kategorie: "kunde", personen: [{ id: "p-pk", vorname: "Kunda", nachname: "Markiert", rolle: "leitung" }] }] },
      "raum-reg": { version: 1, mandanten: [{ id: "reg-01", name: "Regelbetrieb", personen: [{ id: "p-reg", vorname: "Regula", nachname: "Normal", rolle: "leitung" }] }] },
      "raum-mix": { version: 1, mandanten: [{ id: "reg-01", name: "Falschbetrieb", personen: [{ id: "p-mix", vorname: "Mixa", nachname: "Kontrast", rolle: "leitung" }] }] },
    };

    const fetchFn = vi.fn(async (url, init) => {
      fetchBodies.push(`${String(url)}\n${String(init?.body ?? "")}`);
      return {
        status: 200,
        headers: new Headers({ "content-type": "application/json" }),
        text: async () => JSON.stringify({
          candidates: [{ finishReason: "STOP", content: { parts: [{ text: JSON.stringify({ text: "Hilfe ok" }) }] } }],
          usageMetadata: { promptTokenCount: 120, candidatesTokenCount: 30, thoughtsTokenCount: 0 },
        }),
      };
    });

    const produkt = erzeugeProduktivesGeminiGateway({
      env,
      schluesselbund: erzeugeSchluesselbund({ env }),
      audit: erzeugeAudit({ senke: () => {}, jetzt: () => aktuelleZeit }),
      ladeBestand: async (raum) => bestaende[raum] || { version: 1, mandanten: [] },
      tarifFuer: () => "max",
      pilotBudgetStore: { get: async () => null, setJSON: async () => {}, list: async () => ({ blobs: [] }) },
      senke: () => {},
      startStand: { betriebe: {}, gesamt: { tag: "", credits: 0, kostenTag: 0 } },
      schalter: { prozess: () => "an", laufzeit: () => "an" },
      betriebAktiv: () => true,
      namenspolitik: NAMENSPOLITIK_TEST,
      funktionenFreigegeben: ["F9"],
      hoechsteStufe: 1,
      jetzt: () => aktuelleZeit,
      fetchFn,
      praxistestSteuerung,
      aufrufProtokollSenke: (ev) => { protokollierteEvents.push(ev); },
      aufrufMetaKontext: () => {
        const snap = snapshotSpeicher.getStore();
        const ptAktiv = Boolean(
          aktuellesMeta.kategorie === "test"
          && snap?.konfig
          && snap?.status?.erhoehteGrenzenWirksam === true
          && snap.mandantId === aktuellesMeta.mandantId,
        );
        return {
          ...aktuellesMeta,
          tarifId: "max",
          zusatzpaketeAnzahl: 0,
          ...(ptAktiv && !aktuellesMeta.overridePraxistest ? {
            praxistestLaufId: snap.konfig.laufId,
            praxistestPhase: snap.konfig.aktivePhase,
          } : {}),
        };
      },
    });

    expect(produkt).not.toBeNull();
    expect(produkt.laufzeit.praxistestKostenfenster).toBeDefined();

    // Reguläres 0,50-€-Fenster nahezu erschöpfen -> nur echte Praxistest-Freigabe kommt durch!
    expect(produkt.kostenfenster.reservieren(499_999)).not.toBeNull();

    const sPt = { bestand: "raum-pt", betrieb: 0, mandantId: "pt-01", person: "p-pt", rolle: "leitung" };
    const sPtKunde = { bestand: "raum-pt-kunde", betrieb: 0, mandantId: "pt-01", person: "p-pk", rolle: "leitung" };
    const sReg = { bestand: "raum-reg", betrieb: 0, mandantId: "reg-01", person: "p-reg", rolle: "leitung" };
    const sMix = { bestand: "raum-mix", betrieb: 0, mandantId: "pt-01", person: "p-mix", rolle: "leitung" };
    let anfrageNr = 0;
    const f9Anfrage = () => ({ funktion: "F9", eingabe: { fremdtext: [`Frage ${++anfrageNr} ` + "Text ".repeat(200)] } });

    const ausfuehrenMit = async ({ sitzung, betriebKey, mandantId, kategorie, snap, extraMeta = {} }) => {
      kontext.set(betriebKey, { mandantId, kategorie, aktiv: true });
      aktuellesMeta = { mandantId, kategorie, ...extraMeta };
      try {
        return await snapshotSpeicher.run(snap, () => produkt.gateway.ausfuehren(sitzung, f9Anfrage()));
      } finally {
        kontext.delete(betriebKey);
      }
    };

    // 1. Default bereit/inaktiv -> fail-closed auf 0,50-€-Regelfenster
    const rBereit = await ausfuehrenMit({
      sitzung: sPt,
      betriebKey: "raum-pt|0",
      mandantId: "pt-01",
      kategorie: "test",
      snap: null,
    });
    expect(rBereit.status).toBe("rueckfall");
    expect(fetchFn).toHaveBeenCalledTimes(0);

    // 2. Aktives pt-* (erstlauf) -> läuft über 2,00-€-Fenster & 20/40-€-Limits + protokolliert Lauf/Phase
    const kErst = mkAktiveKonfig({ aktivePhase: "erstlauf" });
    const stErst = berechnePraxistestStatus(kErst, { ereignisse: [], jetzt: aktuelleZeit });
    const snapErst = { konfig: kErst, status: stErst, betriebKey: "raum-pt|0", mandantId: "pt-01", kategorie: "test" };
    const rErst = await ausfuehrenMit({
      sitzung: sPt,
      betriebKey: "raum-pt|0",
      mandantId: "pt-01",
      kategorie: "test",
      snap: snapErst,
    });
    expect(rErst.status).toBe("fertig");
    expect(fetchFn).toHaveBeenCalledTimes(1);
    const evErst = protokollierteEvents[protokollierteEvents.length - 1];
    expect(evErst.kategorie).toBe("test");
    expect(evErst.praxistestLaufId).toBe("w32-pt2-lauf-1");
    expect(evErst.praxistestPhase).toBe("erstlauf");
    expect(aufrufEreignisPruefen(evErst).ok).toBe(true);

    // Zero-Leak an Google HTTP-Nutzlast
    expect(fetchBodies[0]).not.toMatch(/pt-01|raum-pt|w32-pt2-lauf-1|erstlauf|betriebKey/);

    // 3. Phasenwechsel (wiederholung) -> wird exakt im neuen Ereignis gespeichert
    const kWdh = mkAktiveKonfig({ aktivePhase: "wiederholung" });
    const stWdh = berechnePraxistestStatus(kWdh, { ereignisse: [evErst], jetzt: aktuelleZeit });
    const snapWdh = { konfig: kWdh, status: stWdh, betriebKey: "raum-pt|0", mandantId: "pt-01", kategorie: "test" };
    const rWdh = await ausfuehrenMit({
      sitzung: sPt,
      betriebKey: "raum-pt|0",
      mandantId: "pt-01",
      kategorie: "test",
      snap: snapWdh,
    });
    expect(rWdh.status).toBe("fertig");
    const evWdh = protokollierteEvents[protokollierteEvents.length - 1];
    expect(evWdh.praxistestLaufId).toBe("w32-pt2-lauf-1");
    expect(evWdh.praxistestPhase).toBe("wiederholung");
    expect(aufrufEreignisPruefen(evWdh).ok).toBe(true);

    // 4. Isolation: reg-01, pt-01 mit kategorie="kunde", gespoofter Quer-Raum -> alle fail-closed!
    const rReg = await ausfuehrenMit({
      sitzung: sReg,
      betriebKey: "raum-reg|0",
      mandantId: "reg-01",
      kategorie: "kunde",
      snap: { ...snapWdh, betriebKey: "raum-reg|0", mandantId: "reg-01", kategorie: "kunde" },
      extraMeta: { praxistestLaufId: "w32-pt2-lauf-1", praxistestPhase: "wiederholung" },
    });
    expect(rReg.status).toBe("rueckfall");
    expect(Object.hasOwn(protokollierteEvents[protokollierteEvents.length - 1], "praxistestLaufId")).toBe(false);
    expect(Object.hasOwn(protokollierteEvents[protokollierteEvents.length - 1], "praxistestPhase")).toBe(false);

    const rPtKunde = await ausfuehrenMit({
      sitzung: sPtKunde,
      betriebKey: "raum-pt-kunde|0",
      mandantId: "pt-01",
      kategorie: "kunde",
      snap: { ...snapWdh, betriebKey: "raum-pt-kunde|0", mandantId: "pt-01", kategorie: "kunde" },
    });
    expect(rPtKunde.status).toBe("rueckfall");

    const rMixMismatch = await ausfuehrenMit({
      sitzung: sMix,
      betriebKey: "raum-mix|0",
      mandantId: "reg-01",
      kategorie: "kunde",
      snap: snapWdh,
    }).catch((err) => ({ status: "fehler", code: err?.code }));
    expect(rMixMismatch.code).toBe("KI_NICHT_GEFUNDEN");

    const rMixSpoofSnap = await ausfuehrenMit({
      sitzung: { bestand: "raum-mix", betrieb: 0, mandantId: "reg-01", person: "p-mix", rolle: "leitung" },
      betriebKey: "raum-mix|0",
      mandantId: "reg-01",
      kategorie: "kunde",
      snap: snapWdh,
    });
    expect(rMixSpoofSnap.status).toBe("rueckfall");
    expect(fetchFn).toHaveBeenCalledTimes(2);

    // 5. gateway.mjs verwirft ungültige / Proto-Schlüssel in praxistestLaufId/praxistestPhase
    const rBadMeta = await ausfuehrenMit({
      sitzung: sPt,
      betriebKey: "raum-pt|0",
      mandantId: "pt-01",
      kategorie: "test",
      snap: snapWdh,
      extraMeta: { overridePraxistest: true, praxistestLaufId: "__proto__", praxistestPhase: "fantasie" },
    });
    expect(rBadMeta.status).toBe("fertig");
    const evBadMeta = protokollierteEvents[protokollierteEvents.length - 1];
    // Bei ungültigem extraMeta darf weder "__proto__" noch "fantasie" ins Ereignis gelangen
    expect(Object.hasOwn(evBadMeta, "praxistestLaufId")).toBe(false);
    expect(Object.hasOwn(evBadMeta, "praxistestPhase")).toBe(false);
    expect(aufrufEreignisPruefen(evBadMeta).ok).toBe(true);

    // 6. Auto-Revert bei Hard-Stop (40 €)
    const st40 = berechnePraxistestStatus(kWdh, {
      ereignisse: [mkEreignis({ aufrufId: "hs-40", praxistestLaufId: kWdh.laufId, kostenIstMikro: 40_000_000 })],
      jetzt: aktuelleZeit,
    });
    expect(st40.hardStopGrund).toBe("gesamt_budget_erreicht");
    expect(st40.erhoehteGrenzenWirksam).toBe(false);
    expect(st40.regulaereGrenzenAktiv).toBe(true);
    const rNachHs = await ausfuehrenMit({
      sitzung: sPt,
      betriebKey: "raum-pt|0",
      mandantId: "pt-01",
      kategorie: "test",
      snap: { ...snapWdh, status: st40 },
    });
    expect(rNachHs.status).toBe("rueckfall");

    // 7. Auto-Revert nach Beendigung (status="abgeschlossen", Uhr bleibt monoton)
    aktuelleZeit = T0 + 5_000;
    const kBeendet = mkAktiveKonfig({ status: "abgeschlossen", aktivePhase: null, abgeschlossenAmIso: new Date(aktuelleZeit).toISOString() });
    const stBeendet = berechnePraxistestStatus(kBeendet, { ereignisse: [], jetzt: aktuelleZeit });
    expect(stBeendet.erhoehteGrenzenWirksam).toBe(false);
    expect(stBeendet.regulaereGrenzenAktiv).toBe(true);
    const rNachEnde = await ausfuehrenMit({
      sitzung: sPt,
      betriebKey: "raum-pt|0",
      mandantId: "pt-01",
      kategorie: "test",
      snap: { konfig: kBeendet, status: stBeendet, betriebKey: "raum-pt|0", mandantId: "pt-01", kategorie: "test" },
    });
    expect(rNachEnde.status).toBe("rueckfall");

    // 8. Auto-Revert bei TTL-Ablauf (Uhr läuft vorwärts)
    aktuelleZeit = T0 + 24 * 3_600_000 + 1;
    const stTtl = berechnePraxistestStatus(kWdh, { ereignisse: [], jetzt: aktuelleZeit });
    expect(stTtl.abgelaufen).toBe(true);
    expect(stTtl.erhoehteGrenzenWirksam).toBe(false);
    expect(stTtl.regulaereGrenzenAktiv).toBe(true);
    const rNachTtl = await ausfuehrenMit({
      sitzung: sPt,
      betriebKey: "raum-pt|0",
      mandantId: "pt-01",
      kategorie: "test",
      snap: { ...snapWdh, status: stTtl },
    });
    expect(rNachTtl.status).toBe("rueckfall");
    expect(fetchFn).toHaveBeenCalledTimes(3);
  });

  it("erzwingt Hard-Stop 70 € (projektObergrenzeMikro) und kumulative 14,75-€-Reserve ohne Doppelzählung", () => {
    const k = mkAktiveKonfig({ laufId: "lauf-2" });
    const evsReserve = [
      mkEreignis({ aufrufId: "h-1", praxistestLaufId: "lauf-1", kostenIstMikro: 25_000_000 }),
      mkEreignis({ aufrufId: "nt-1", kategorie: "kunde", mandantId: "reg-01", kostenIstMikro: 5_000_000 }),
      mkEreignis({ aufrufId: "c-1", praxistestLaufId: "lauf-2", kostenIstMikro: 10_000_000 }),
      // Duplikat darf nicht doppelt abgezogen werden
      mkEreignis({ aufrufId: "c-1", praxistestLaufId: "lauf-2", kostenIstMikro: 10_000_000 }),
    ];
    const stRes = berechnePraxistestStatus(k, { ereignisse: evsReserve, jetzt: T0 + 120_000 });
    expect(stRes.gesamtVerbrauchtMikro).toBe(10_000_000);
    expect(stRes.historischerVerbrauchMikro).toBe(25_000_000);
    expect(stRes.nichtTestVerbrauchMikro).toBe(5_000_000);
    expect(stRes.projektVerbrauchtMikro).toBe(40_000_000);
    expect(stRes.restPrepaidMikro).toBe(14_750_000);
    expect(stRes.verfuegbarVorReserveMikro).toBe(0);
    expect(stRes.hardStopErreicht).toBe(true);
    expect(stRes.hardStopGrund).toBe("restreserve_erreicht");
    expect(stRes.erhoehteGrenzenWirksam).toBe(false);
    expect(stRes.regulaereGrenzenAktiv).toBe(true);

    // Zweiter Lauf bei 0 € aktuellem Verbrauch nach 40 € historischem Verbrauch bleibt sofort gesperrt
    const stZweitlauf = berechnePraxistestStatus(k, {
      ereignisse: [mkEreignis({ aufrufId: "h-full", praxistestLaufId: "lauf-1", kostenIstMikro: 40_000_000 })],
      jetzt: T0 + 120_000,
    });
    expect(stZweitlauf.gesamtVerbrauchtMikro).toBe(0);
    expect(stZweitlauf.restPrepaidMikro).toBe(14_750_000);
    expect(stZweitlauf.hardStopErreicht).toBe(true);
    expect(stZweitlauf.hardStopGrund).toBe("restreserve_erreicht");

    // 70-€-Projektobergrenze direkt in berechnePraxistestStatus (auch ohne Reserve-Verletzung)
    const kGross = mkAktiveKonfig({ laufId: "lauf-proj", prepaidBasisMikro: 100_000_000 });
    const stProj = berechnePraxistestStatus(kGross, {
      ereignisse: [
        mkEreignis({ aufrufId: "p-1", praxistestLaufId: "lauf-proj", kostenIstMikro: 10_000_000 }),
        mkEreignis({ aufrufId: "p-2", kategorie: "kunde", mandantId: "reg-01", kostenIstMikro: 60_000_000 }),
      ],
      jetzt: T0 + 120_000,
    });
    expect(stProj.projektVerbrauchtMikro).toBe(70_000_000);
    expect(stProj.hardStopErreicht).toBe(true);
    expect(stProj.hardStopGrund).toBe("projekt_obergrenze_erreicht");
    expect(stProj.erhoehteGrenzenWirksam).toBe(false);
    expect(stProj.regulaereGrenzenAktiv).toBe(true);
  });

  it("zuruecksetzen leert laufId/aktiviertAmIso/gueltigBisIso und erhält historischen Verbrauch", async () => {
    const store = mkMapStore();
    const sperre = async (_r, fn) => fn();
    const dienst = erzeugeKiKostenDienst({ unterSperre: sperre });

    const akt = await praxistestAktivieren(store, sperre, {
      laufId: "lauf-reset-1",
      phase: "erstlauf",
      erlaubteTestMandanten: ["pt-01"],
      jetzt: () => T0,
    });
    expect(akt.ok).toBe(true);
    const ph = await praxistestPhaseWechseln(store, sperre, { phase: "wiederholung", jetzt: () => T0 + 1_000 });
    expect(ph.ok).toBe(true);

    const altEv = mkEreignis({
      aufrufId: "ev-reset-1",
      praxistestLaufId: "lauf-reset-1",
      praxistestPhase: "wiederholung",
      kostenIstMikro: 3_500_000,
      zeitpunktIso: new Date(T0 + 2_000).toISOString(),
    });
    await store.setJSON("ki:kosten:ev:2026-12:pt-01:ev-reset-1", altEv);

    const rst = await dienst.praxistestBudget.praxistestAktionAusfuehren({
      store,
      aktion: "zuruecksetzen",
      eingabe: { abschlussGrund: "w32-reset" },
      unterSperre: sperre,
      jetzt: () => T0 + 5_000,
    });
    expect(rst.ok).toBe(true);
    expect(rst.konfig.status).toBe("bereit");
    expect(rst.konfig.laufId).toBeNull();
    expect(rst.konfig.aktivePhase).toBeNull();
    expect(rst.konfig.aktiviertAmIso).toBeNull();
    expect(rst.konfig.gueltigBisIso).toBeNull();

    // Direkt gespeichert im Store
    const gespeichert = await store.get(PRAXISTEST_SCHLUESSEL, { type: "json" });
    expect(gespeichert.laufId).toBeNull();
    expect(gespeichert.aktiviertAmIso).toBeNull();
    expect(gespeichert.gueltigBisIso).toBeNull();

    // Verbrauch bleibt erhalten, zählt aber ausschließlich historisch & mindert restPrepaidMikro
    const nachStatus = await dienst.praxistestBudget.praxistestStatusLesen({
      store,
      jetzt: () => T0 + 6_000,
    });
    expect(nachStatus.effektiverStatus).toBe("bereit");
    expect(nachStatus.aktiv).toBe(false);
    expect(nachStatus.erhoehteGrenzenWirksam).toBe(false);
    expect(nachStatus.regulaereGrenzenAktiv).toBe(true);
    expect(nachStatus.gesamtVerbrauchtMikro).toBe(0);
    expect(nachStatus.historischerVerbrauchMikro).toBe(3_500_000);
    expect(nachStatus.historischeEreignisseAnzahl).toBe(1);
    expect(nachStatus.restPrepaidMikro).toBe(54_750_000 - 3_500_000);

    // praxistestAbschliessen mit status="abgeschlossen" bewahrt Metadaten für Audit
    const akt2 = await praxistestAktivieren(store, sperre, {
      laufId: "lauf-end-2",
      phase: "erstlauf",
      erlaubteTestMandanten: ["pt-01"],
      jetzt: () => T0 + 10_000,
    });
    expect(akt2.ok).toBe(true);
    const ende = await praxistestAbschliessen(store, sperre, { status: "abgeschlossen", grund: "fertig", jetzt: () => T0 + 12_000 });
    expect(ende.ok).toBe(true);
    expect(ende.konfig.laufId).toBe("lauf-end-2");
    expect(ende.konfig.aktiviertAmIso).not.toBeNull();
  });

  it("W32-KI1 P2: pruefer.mjs erkennt deutsche wahr|falsch Bool-Halluzinationen (positiv & negativ)", () => {
    const f10Paket = {
      funktion: "F10",
      schemaVersion: "1.0",
      versionen: { schema: "1.0", positivliste: "1.0", engine: "1.0", regelstand: "2026-12", tarifstand: "2026-12" },
      zeitraum: { von: "2026-12-31", bis: "2027-01-27" },
      fakten: [
        { id: "f.0", feld: "einheit.pool", art: "wahr", wert: false, alias: "E_HQWQRVMP" },
        { id: "f.1", feld: "einheit.vorhanden", art: "wahr", wert: true, alias: "E_HQWQRVMP" },
        { id: "f.2", feld: "kennzahl.wert", art: "zahl", wert: 140.8, ref: "kapazitaetStunden" },
        { id: "f.3", feld: "kennzahl.wert", art: "zahl", wert: 0, ref: "qualOhneReserve" },
      ],
    };
    const sperr = sperrlisteBilden(fixtureBestand().mandanten[0], { raum: "raum-a" });

    // Positivfälle (passend zum Paket)
    for (const okText of [
      "einheit.pool ist falsch.",
      "einheit.vorhanden ist wahr.",
      "einheit.pool: falsch, einheit.vorhanden: wahr.",
      "kapazitaetStunden: 140.8 h, qualOhneReserve: 0. einheit.pool ist falsch.",
      "kapazitaetStunden: 140.8 h, qualOhneReserve: 0, einheit.pool ist falsch.",
      "kapazitaetStunden: 140.8 h, qualOhneReserve: 0, einheit.vorhanden ist wahr.",
    ]) {
      const r = ausgabePruefen({ ausgabe: { text: okText }, paket: f10Paket, sperrliste: sperr });
      expect(r.ok, okText).toBe(true);
    }

    // Negativfälle (Bool-Halluzinationen mit wahr/falsch)
    for (const badText of [
      "einheit.pool ist wahr.",
      "einheit.pool: wahr.",
      "einheit.pool: WAHR.",
      "einheit.vorhanden ist falsch.",
      "einheit.vorhanden: falsch.",
      "euro ist wahr.",
      "kapazitaetStunden: 140.8 h, qualOhneReserve: 0, einheit.pool ist wahr.",
    ]) {
      const r = ausgabePruefen({ ausgabe: { text: badText }, paket: f10Paket, sperrliste: sperr });
      expect(r.ok, badText).toBe(false);
      expect(r.codes, badText).toContain("P-02");
      expect(r.ursachen, badText).toContain("bool");
    }
  });

  it("ladePraxistestSnapshot lädt alle Monate (inkl. 2026-12 am 2027-02-01) und schlägt bei korruptem Ereignis fail-closed auf null zurück", async () => {
    const tFeb = Date.UTC(2027, 1, 1, 10, 0, 0);
    const store = mkMapStore();
    const kFeb = mkAktiveKonfig({
      laufId: "lauf-feb-1",
      aktiviertAmIso: new Date(tFeb - 3_600_000).toISOString(),
      gueltigBisIso: new Date(tFeb + 24 * 3_600_000).toISOString(),
    });
    await store.setJSON(PRAXISTEST_SCHLUESSEL, kFeb);

    // (a) Älteres 2026-12-Ereignis zählt am 2027-02-01 weiter voll mit (kein 2-Monats-Verlust!)
    await store.setJSON(
      "ki:kosten:ev:2026-12:pt-01:ev-alt",
      mkEreignis({
        aufrufId: "ev-alt",
        praxistestLaufId: "lauf-2026-12",
        kostenIstMikro: 3_500_000,
        zeitpunktIso: "2026-12-15T10:00:00.000Z",
        datumBerlin: "2026-12-15",
        abrechnungsMonat: "2026-12",
      }),
    );
    // Duplikat derselben aufrufId unter anderem Key darf nicht doppelt gezählt werden
    await store.setJSON(
      "ki:kosten:ev:2026-12:pt-01:ev-alt-dup",
      mkEreignis({
        aufrufId: "ev-alt",
        praxistestLaufId: "lauf-2026-12",
        kostenIstMikro: 3_500_000,
        zeitpunktIso: "2026-12-15T10:00:00.000Z",
        datumBerlin: "2026-12-15",
        abrechnungsMonat: "2026-12",
      }),
    );
    const snapMitAlt = await ladePraxistestSnapshot(store, {
      mandantId: "pt-01",
      kategorie: "test",
      betriebKey: "raum-pt|0",
      jetztMs: tFeb,
    });
    expect(snapMitAlt).not.toBeNull();
    expect(snapMitAlt.status.historischerVerbrauchMikro).toBe(3_500_000);
    expect(snapMitAlt.status.restPrepaidMikro).toBe(54_750_000 - 3_500_000);

    // 40 € aus 2026-12 sperrt den Lauf am 2027-02-01 komplett (fail-closed null -> rueckfall)
    await store.setJSON(
      "ki:kosten:ev:2026-12:pt-01:ev-alt-gross",
      mkEreignis({
        aufrufId: "ev-alt-gross",
        praxistestLaufId: "lauf-2026-12",
        kostenIstMikro: 36_500_000,
        zeitpunktIso: "2026-12-20T10:00:00.000Z",
        datumBerlin: "2026-12-20",
        abrechnungsMonat: "2026-12",
      }),
    );
    const snapErschoepft = await ladePraxistestSnapshot(store, {
      mandantId: "pt-01",
      kategorie: "test",
      betriebKey: "raum-pt|0",
      jetztMs: tFeb,
    });
    expect(snapErschoepft).toBeNull();

    // (b) Korruptes ki:kosten:ev:-Ereignis -> fail-closed null -> Laufzeit fällt auf 0,50-€-Regelfenster zurück (rueckfall)
    const storeKorrupt = mkMapStore();
    await storeKorrupt.setJSON(PRAXISTEST_SCHLUESSEL, kFeb);
    await storeKorrupt.setJSON("ki:kosten:ev:2027-01:pt-01:kaputt", { v: 99, kaputt: true });
    const snapKorrupt = await ladePraxistestSnapshot(storeKorrupt, {
      mandantId: "pt-01",
      kategorie: "test",
      betriebKey: "raum-pt|0",
      jetztMs: tFeb,
    });
    expect(snapKorrupt).toBeNull();

    const env = mkEnv();
    const kontext = new Map([["raum-pt|0", { mandantId: "pt-01", kategorie: "test", aktiv: true }]]);
    const snapshotSpeicher = new AsyncLocalStorage();
    const fetchFn = vi.fn(async () => ({
      status: 200,
      headers: new Headers({ "content-type": "application/json" }),
      text: async () => JSON.stringify({
        candidates: [{ finishReason: "STOP", content: { parts: [{ text: JSON.stringify({ text: "Hilfe ok" }) }] } }],
        usageMetadata: { promptTokenCount: 120, candidatesTokenCount: 30, thoughtsTokenCount: 0 },
      }),
    }));
    const produkt = erzeugeProduktivesGeminiGateway({
      env,
      schluesselbund: erzeugeSchluesselbund({ env }),
      audit: erzeugeAudit({ senke: () => {}, jetzt: () => tFeb }),
      ladeBestand: async () => ({
        version: 1,
        mandanten: [{ id: "pt-01", name: "Testbetrieb", personen: [{ id: "p-pt", vorname: "Testa", nachname: "Pruefung", rolle: "leitung" }] }],
      }),
      tarifFuer: () => "max",
      pilotBudgetStore: { get: async () => null, setJSON: async () => {}, list: async () => ({ blobs: [] }) },
      senke: () => {},
      startStand: { betriebe: {}, gesamt: { tag: "", credits: 0, kostenTag: 0 } },
      schalter: { prozess: () => "an", laufzeit: () => "an" },
      betriebAktiv: () => true,
      namenspolitik: NAMENSPOLITIK_TEST,
      funktionenFreigegeben: ["F9"],
      hoechsteStufe: 1,
      jetzt: () => tFeb,
      fetchFn,
      praxistestSteuerung: erzeugeLaufzeitPraxistestSteuerung({ kontext, snapshotSpeicher }),
    });
    expect(produkt.kostenfenster.reservieren(499_999)).not.toBeNull();
    const rKorrupt = await snapshotSpeicher.run(
      snapKorrupt,
      () => produkt.gateway.ausfuehren(
        { bestand: "raum-pt", betrieb: 0, mandantId: "pt-01", person: "p-pt", rolle: "leitung" },
        { funktion: "F9", eingabe: { fremdtext: ["Frage ".repeat(200)] } },
      ),
    );
    expect(rKorrupt.status).toBe("rueckfall");
    expect(fetchFn).toHaveBeenCalledTimes(0);
  });
});
