/* ==========================================================================
   INTELLIGENCE — ZENTRALE PRODUKTIVE GOOGLE-GEMINI-LAUFZEIT (BE-02)

   Verdrahtet `gemini-katalog.mjs`, `http-transport.mjs`, `erzeugeLiveAnbieter`,
   `Limits`, `erzeugeGateway` und `erzeugeHilfeEinhaengung` (F9) zu einer
   einzigen, zentral wartbaren, mandantengetrennten Laufzeit-Factory.

   Invarianten:
   - Liest NIE `process.env` selbst (erhält `env` als Argument — wie `anbieter-live.mjs`).
   - Strikt fail-closed: ohne gesetztes `CENTRIC_KI_ANBIETER_LIVE=ja`, gültiges
     `CENTRIC_KI_AVV_DATUM`, gültigen Schlüssel, gültiges Monatsbudget und
     (bei Vertex AI) Projekt/Region wird kein Live-Aufruf ausgeführt.
   - Verbindliche §-2-Tarifdeckel je Kundenbetrieb (0 Querfinanzierung,
     0 Auto-Nachbuchung, atomare Reservierung über `Limits`).
   - Keine Schlüssel in Statusausgaben, Fehlermeldungen oder Protokollen.
   ========================================================================== */

import { AsyncLocalStorage } from "node:async_hooks";
import { erzeugeLiveAnbieter } from "../gateway/anbieter-live.mjs";
import { erzeugeGateway } from "../gateway/gateway.mjs";
import { EINGABE_GRENZEN, EINGABE_ZUSCHLAG_TOKEN, Limits, funktionsTokenLimit } from "../gateway/limits.mjs";
import { erzeugeHilfeEinhaengung } from "../funktionen/hilfe-einhaengung.mjs";
import { MIKRO_JE_EURO, PILOT_BUDGET_STANDARD_BE24, WARNSTUFEN_2027 } from "../credits-vorgaben.mjs";
import { kiBuchungAuswerten } from "../../intelligence-buchung.mjs";
import {
  GEMINI_ABRUFDATUM,
  GEMINI_PREISFAKTOREN,
  geminiKatalogFuerProfil,
  geminiRegistryAusKatalog,
  erzeugeGeminiKostenrechner,
} from "./gemini-katalog.mjs";
import { erzeugeHttpTransport } from "./http-transport.mjs";
import { erzeugeKostenfenster, kostenfensterTransport, istKostenfensterStopp } from "../limits/kostenfenster.mjs";
import { erzeugeCircuitBreaker, circuitBreakerTransport } from "../limits/circuit-breaker.mjs";
import {
  GEMINI_ENV_NAMEN,
  GEMINI_FUNKTIONS_KATALOG_19,
  mandantenBudgetGrenzen,
  endpunktAusEnv,
  geminiLaufzeitStatus,
} from "./gemini-status.mjs";

export { GEMINI_ENV_NAMEN, mandantenBudgetGrenzen, geminiLaufzeitStatus };

/**
 * Baut die vollständige, mandantengetrennte Gemini-Gateway-Laufzeit (inkl. F9-Einhängung).
 * @param {{
 *   env?: Record<string, string | undefined>,
 *   ladeBestand: (raum: string) => any | Promise<any>,
 *   schluesselbund: any,
 *   audit: any,
 *   versionen: { engine: string, regelstand: string, tarifstand: string },
 *   tarifFuer: (betrieb: string) => "intelligence"|"plus"|"max"|null,
 *   zusatzpaketeFuer?: (betrieb: string) => number,
 *   funktionenFreigegeben?: Iterable<string>,
 *   schalter?: { prozess: () => unknown, laufzeit: () => unknown },
 *   betriebAktiv?: (sitzung: any) => boolean | Promise<boolean>,
 *   namenspolitik?: any,
 *   senke?: any,
 *   startStand?: { betriebe: Record<string, any>, gesamt: { tag?: string, credits?: number, kostenTag?: number } },
 *   gesamtTagesCredits?: number,
 *   gesamtHartTagesCredits?: number,
 *   gesamtHartTagesKostenMikroEuro?: number,
 *   gesamtHartMonatsKostenMikroEuro?: number,
 *   personJeStunde?: Record<string, number>,
 *   personJeTag?: Record<string, number>,
 *   parallelJeBetrieb?: number,
 *   gleicheAnfrageJe10Min?: number,
 *   tageslimitAnteil?: number,
 *   tageslimitMinCredits?: number,
 *   warnstufen?: readonly number[],
 *   praxistestSteuerung?: { istTestMandant: Function, pruefeUndGrenzen: Function } | null,
 *   pilotBudgetSteuerung?: { istPilot?: Function, reservieren: Function, abrechnen: Function, warnungHaken?: Function } | null,
 *   kiBuchungAuswerten?: (mandant: any, monat: string | null) => { quelle: string | null, creditsGesamt: number, budgetMikroEuro: number },
 *   requirePilotBudget?: boolean,
 *   ausgabeTokenMax?: number,
 *   fristMs?: number,
 *   zeiten?: Record<string, any>,
 *   schlafen?: (ms: number) => Promise<void>,
 *   alarmHaken?: (alarme: any[]) => void,
 *   bausteinKatalog?: Record<string, any>,
 *   faktenquelle?: Function,
 *   gegenrechnung?: (a: { ausgabe: any, paket: any }) => { ok: boolean },
 *   hoechsteStufe?: 1|2|3,
 *   fetchFn?: typeof fetch,
 *   jetzt?: () => number,
 *   katalog?: Record<string, any>,
 *   aufrufProtokollSenke?: (ereignis: object) => void | Promise<void>,
 *   aufrufMetaKontext?: (sitzung: any, funktion: string) => Record<string, any> | null,
 *   kategorie?: string,
 *   verarbeitungsArt?: string,
 * }} deps
 */
export function erzeugeGeminiLaufzeit(deps) {
  const env = deps && deps.env && typeof deps.env === "object" ? deps.env : {};
  const jetztFn = deps && typeof deps.jetzt === "function" ? deps.jetzt : Date.now;
  const e = endpunktAusEnv(env, jetztFn);
  const status = geminiLaufzeitStatus(env, jetztFn);
  const euResidenzOk = e.euResidenz === true;
  const residenzGateOk = euResidenzOk || e.globalFreigabe === true;
  const gateOffen = status.bereit && residenzGateOk;
  const katalog = deps.katalog ?? geminiKatalogFuerProfil(e.profil);
  const registry = geminiRegistryAusKatalog({ katalog });
  const ausgabeTokenMax = deps.ausgabeTokenMax ?? 8_000;
  const fristMsEff = deps.fristMs !== undefined ? deps.fristMs : (e.profil === "qualitaet" ? 60_000 : undefined);
  const kostenrechner = erzeugeGeminiKostenrechner({
    registry,
    katalog,
    ausgabeTokenMax,
    aufschlag: (e.protokoll === "vertex_gemini" && e.region !== "global")
      ? GEMINI_PREISFAKTOREN.datenresidenzEu.faktor
      : GEMINI_PREISFAKTOREN.global.faktor,
    euroJeUsd: e.eurJeUsd,
  });

  const zusatzFn = typeof deps.zusatzpaketeFuer === "function" ? deps.zusatzpaketeFuer : () => 0;
  const grenzenFuer = (betrieb) => {
    const tarifId = deps.tarifFuer(betrieb);
    if (!tarifId) return null;
    const g = mandantenBudgetGrenzen({ tarifId, zusatzpakete: zusatzFn(betrieb) });
    return g ? { credits: g.credits, budgetMikroEuro: g.budgetMikroEuro } : null;
  };

  /* BE-24 Sicherheitsreferenz (400 EUR/Monat): deckelt nur nach oben, hebt niemals niedrigere Caps an. */
  const monatsKostenDachRoh = Number.isSafeInteger(deps.gesamtHartMonatsKostenMikroEuro) && deps.gesamtHartMonatsKostenMikroEuro > 0
    ? deps.gesamtHartMonatsKostenMikroEuro
    : Math.max(1, e.budgetFehler ? 1 : Math.floor(e.effektivesMonatsBudgetEuro * MIKRO_JE_EURO));
  const monatsKostenDach = Math.min(monatsKostenDachRoh, PILOT_BUDGET_STANDARD_BE24.gesamtBetriebsLimitMikroEuro);
  const tagesKostenDach = Number.isSafeInteger(deps.gesamtHartTagesKostenMikroEuro) && deps.gesamtHartTagesKostenMikroEuro > 0
    ? deps.gesamtHartTagesKostenMikroEuro
    : Math.max(1, e.budgetFehler ? 1 : Math.floor(e.effektivesTagesBudgetEuro * MIKRO_JE_EURO));
  const zeitenEff = e.profil === "qualitaet"
    ? { stufeMs: 60_000, ...(deps.zeiten && typeof deps.zeiten === "object" ? deps.zeiten : {}) }
    : deps.zeiten;

  const limits = new Limits({
    jetzt: deps.jetzt,
    tarifFuer: deps.tarifFuer,
    grenzenFuer,
    gesamtTagesCredits: deps.gesamtTagesCredits ?? 50_000,
    gesamtHartTagesCredits: deps.gesamtHartTagesCredits ?? 100_000,
    gesamtHartTagesKostenMikroEuro: tagesKostenDach,
    gesamtHartMonatsKostenMikroEuro: monatsKostenDach,
    ...(deps.personJeStunde !== undefined ? { personJeStunde: deps.personJeStunde } : {}),
    ...(deps.personJeTag !== undefined ? { personJeTag: deps.personJeTag } : {}),
    ...(deps.parallelJeBetrieb !== undefined ? { parallelJeBetrieb: deps.parallelJeBetrieb } : {}),
    ...(deps.gleicheAnfrageJe10Min !== undefined ? { gleicheAnfrageJe10Min: deps.gleicheAnfrageJe10Min } : {}),
    ...(deps.tageslimitAnteil !== undefined ? { tageslimitAnteil: deps.tageslimitAnteil } : {}),
    ...(deps.tageslimitMinCredits !== undefined ? { tageslimitMinCredits: deps.tageslimitMinCredits } : {}),
    warnstufen: deps.warnstufen ?? WARNSTUFEN_2027,
    ...(deps.praxistestSteuerung !== undefined ? { praxistestSteuerung: deps.praxistestSteuerung } : {}),
    ...(deps.pilotBudgetSteuerung !== undefined ? { pilotBudgetSteuerung: deps.pilotBudgetSteuerung } : {}),
    senke: deps.senke,
  });
  if (deps.startStand !== undefined) limits.ladeStand(deps.startStand);

  const fensterBudgetMikro = Number.isSafeInteger(deps.fensterBudgetMikroEuro) && deps.fensterBudgetMikroEuro > 0
    ? deps.fensterBudgetMikroEuro
    : (e.budgetFehler || e.fensterBudgetEuro <= 0 ? 0 : Math.floor(e.fensterBudgetEuro * MIKRO_JE_EURO));
  const kostenfenster = erzeugeKostenfenster({
    budgetMikroEuro: fensterBudgetMikro,
    jetzt: jetztFn,
  });
  const praxistestSteuerung = deps.praxistestSteuerung ?? null;
  const praxistestKostenfenster = praxistestSteuerung
    ? erzeugeKostenfenster({ budgetMikroEuro: 2_000_000, jetzt: jetztFn })
    : null;
  const praxistestKontextSpeicher = praxistestSteuerung ? new AsyncLocalStorage() : null;
  const mitKostenfensterKontext = praxistestKontextSpeicher
    ? (ctx, fn) => praxistestKontextSpeicher.run(ctx, fn)
    : undefined;
  const circuitBreaker = erzeugeCircuitBreaker({
    ...(deps.circuitBreaker && typeof deps.circuitBreaker === "object" ? deps.circuitBreaker : {}),
    jetzt: jetztFn,
  });

  const stufeFuerTransportEingabe = (eingabe) => {
    if (eingabe && Number.isInteger(eingabe.stufe) && eingabe.stufe >= 1 && eingabe.stufe <= 3) {
      return eingabe.stufe;
    }
    if (eingabe && typeof eingabe.modell === "string" && Object.hasOwn(katalog, eingabe.modell)) {
      return katalog[eingabe.modell].stufe;
    }
    return null;
  };

  const maxEingabeFuerTransportEingabe = (eingabe) => {
    const fLimit = funktionsTokenLimit(eingabe && eingabe.funktion);
    const basis = fLimit ? Math.min(fLimit.maxEingabeTokens, EINGABE_GRENZEN.gross) : EINGABE_GRENZEN.gross;
    if (!eingabe || typeof eingabe !== "object") return EINGABE_GRENZEN.gross;
    try {
      const json = JSON.stringify({
        funktion: eingabe.funktion,
        stufe: eingabe.stufe,
        schemaVersion: eingabe.schemaVersion,
        paket: eingabe.paket ?? null,
        fremdtext: eingabe.fremdtext ?? null,
      });
      if (typeof json !== "string") return Infinity;
      const payloadObergrenze = Buffer.byteLength(json, "utf8") + EINGABE_ZUSCHLAG_TOKEN;
      if (!Number.isSafeInteger(payloadObergrenze) || payloadObergrenze <= 0) return Infinity;
      const hatPayload = (eingabe.paket !== undefined && eingabe.paket !== null)
        || (eingabe.fremdtext !== undefined && eingabe.fremdtext !== null);
      return hatPayload ? payloadObergrenze : Math.max(basis, payloadObergrenze);
    } catch {
      return Infinity;
    }
  };

  let transport = null;
  if (e.urlOk && e.vertexOk && residenzGateOk && (typeof deps.fetchFn === "function" || status.bereit)) {
    const httpTransport = erzeugeHttpTransport({
      basisUrl: e.basisUrl,
      protokoll: e.protokoll,
      projekt: e.protokoll === "vertex_gemini" ? e.projekt : undefined,
      region: e.protokoll === "vertex_gemini" ? e.region : undefined,
      ...(fristMsEff !== undefined ? { fristMs: fristMsEff } : {}),
      striktJson: true,
      fetchFn: deps.fetchFn,
      netzFreigabe: gateOffen,
    });
    const berechneKostenMax = (eingabe) => {
      const maxEingabeTokens = maxEingabeFuerTransportEingabe(eingabe);
      if (!Number.isSafeInteger(maxEingabeTokens) || maxEingabeTokens <= 0) return Infinity;
      const grenzen = { maxEingabeTokens };
      if (eingabe && Number.isInteger(eingabe.maxAusgabeTokens) && eingabe.maxAusgabeTokens > 0) {
        grenzen.maxAusgabeTokens = eingabe.maxAusgabeTokens;
      }
      return kostenrechner.kostenMaxJeStufe(stufeFuerTransportEingabe(eingabe), grenzen);
    };
    const berechneKostenIst = (eingabe, res) => kostenrechner.kostenIst(
      stufeFuerTransportEingabe(eingabe),
      res && res.daten ? res.daten.nutzung : null,
    );
    const transportOhneKontext = (eingabe) => {
      if (!eingabe || typeof eingabe !== "object") return httpTransport(eingabe);
      return httpTransport({
        modell: eingabe.modell,
        maxAusgabeTokens: eingabe.maxAusgabeTokens,
        funktion: eingabe.funktion,
        stufe: eingabe.stufe,
        schemaVersion: eingabe.schemaVersion,
        paket: eingabe.paket,
        fremdtext: eingabe.fremdtext,
        schluessel: eingabe.schluessel,
        signal: eingabe.signal,
        ...(eingabe.zeroTraining !== undefined ? { zeroTraining: eingabe.zeroTraining } : {}),
        ...(eingabe.loeschfristTage !== undefined ? { loeschfristTage: eingabe.loeschfristTage } : {}),
        ...(eingabe.missbrauchsAusnahmeAktiv !== undefined ? { missbrauchsAusnahmeAktiv: eingabe.missbrauchsAusnahmeAktiv } : {}),
        ...(eingabe.missbrauchsUeberwachungTage !== undefined ? { missbrauchsUeberwachungTage: eingabe.missbrauchsUeberwachungTage } : {}),
      });
    };
    const regulaeresFensterTransport = kostenfensterTransport(transportOhneKontext, {
      fenster: kostenfenster,
      kostenMax: berechneKostenMax,
      kostenIst: berechneKostenIst,
    });
    const praxistestFensterTransport = praxistestKostenfenster
      ? kostenfensterTransport(transportOhneKontext, {
        fenster: praxistestKostenfenster,
        kostenMax: berechneKostenMax,
        kostenIst: berechneKostenIst,
      })
      : null;
    const istAktiverPraxistestAufruf = (eingabe) => {
      if (!praxistestSteuerung || !praxistestFensterTransport) return false;
      const ctx = praxistestKontextSpeicher ? praxistestKontextSpeicher.getStore() : null;
      const t = jetztFn();
      if (ctx && typeof ctx === "object") {
        const mId = typeof ctx.mandantId === "string" ? ctx.mandantId.trim() : "";
        const bId = typeof ctx.betriebKey === "string" ? ctx.betriebKey.trim() : "";
        if (!mId && !bId) return false;
        try {
          if (mId && bId) {
            return praxistestSteuerung.istTestMandant(mId, t) === true
              && praxistestSteuerung.istTestMandant(bId, t) === true;
          }
          return praxistestSteuerung.istTestMandant(mId || bId, t) === true;
        } catch {
          return false;
        }
      }
      const mId = typeof eingabe?.mandantId === "string" ? eingabe.mandantId.trim() : "";
      const bId = typeof eingabe?.betrieb === "string" ? eingabe.betrieb.trim() : "";
      /* P1-1: widersprüchliche Kennungen im direkten Transportaufruf sofort fail-closed auf 0,50 €. */
      if (mId && bId && mId !== bId) return false;
      const kennung = mId || bId;
      if (!kennung) return false;
      try {
        return praxistestSteuerung.istTestMandant(kennung, t) === true;
      } catch {
        return false;
      }
    };
    const fensterTransport = praxistestFensterTransport
      ? (eingabe) => (istAktiverPraxistestAufruf(eingabe)
        ? praxistestFensterTransport(eingabe)
        : regulaeresFensterTransport(eingabe))
      : regulaeresFensterTransport;
    transport = circuitBreakerTransport(fensterTransport, {
      breaker: circuitBreaker,
      istLokaleSperre: istKostenfensterStopp,
    });
  }

  const klarnamenAktiv = Boolean(deps.klarnamenPolitik && deps.klarnamenUebermittlung);
  const anbieterKlarnamenGate = deps.anbieterKlarnamenGate !== undefined
    ? deps.anbieterKlarnamenGate
    : (klarnamenAktiv ? deps.klarnamenUebermittlung : undefined);

  const anbieter = erzeugeLiveAnbieter({
    env,
    konfig: {
      freigabe: gateOffen,
      monatsbudget: e.effektivesMonatsBudgetEuro,
      avv: e.avvOk ? { status: "bestaetigt", datum: e.avvDatum } : undefined,
    },
    ...(anbieterKlarnamenGate !== undefined ? { klarnamenGate: anbieterKlarnamenGate } : {}),
    transport: transport || undefined,
    jetzt: deps.jetzt,
  });

  const regionalFaktor = (e.protokoll === "vertex_gemini" && e.region !== "global")
    ? GEMINI_PREISFAKTOREN.datenresidenzEu.faktor
    : GEMINI_PREISFAKTOREN.global.faktor;
  const funktionByCode = new Map(GEMINI_FUNKTIONS_KATALOG_19.map((f) => [f.code, f]));
  const funktionInfoFuer = (code) => {
    const f = funktionByCode.get(code);
    return f ? { id: f.id, code: f.code, titel: f.titel } : { id: code, code, titel: code };
  };
  const aufrufKostenInfo = Object.freeze({
    anbieter: "google_gemini",
    protokoll: e.protokoll,
    preisKatalogStand: GEMINI_ABRUFDATUM,
    wechselkursEuroJeUsd: e.eurJeUsd,
    regionalFaktor,
    ...(typeof deps.kategorie === "string" ? { kategorie: deps.kategorie } : {}),
    ...(typeof deps.verarbeitungsArt === "string" ? { verarbeitungsArt: deps.verarbeitungsArt } : {}),
  });

  const gateway = erzeugeGateway({
    anbieter,
    ladeBestand: deps.ladeBestand,
    schluesselbund: deps.schluesselbund,
    registry,
    ausgabeTokenMax,
    versionen: deps.versionen,
    limits,
    ...(deps.pilotBudgetSteuerung !== undefined ? { pilotBudgetSteuerung: deps.pilotBudgetSteuerung } : {}),
    kiBuchungAuswerten: typeof deps.kiBuchungAuswerten === "function" ? deps.kiBuchungAuswerten : kiBuchungAuswerten,
    ...(deps.requirePilotBudget !== undefined ? { requirePilotBudget: deps.requirePilotBudget } : {}),
    audit: deps.audit,
    schalter: deps.schalter,
    betriebAktiv: deps.betriebAktiv,
    funktionenFreigegeben: deps.funktionenFreigegeben,
    namenspolitik: deps.namenspolitik,
    ...(deps.klarnamenPolitik !== undefined ? { klarnamenPolitik: deps.klarnamenPolitik } : {}),
    ...(deps.klarnamenUebermittlung !== undefined ? { klarnamenUebermittlung: deps.klarnamenUebermittlung } : {}),
    ...(deps.klarnamenGate !== undefined ? { klarnamenGate: deps.klarnamenGate } : {}),
    ...(zeitenEff !== undefined ? { zeiten: zeitenEff } : {}),
    ...(deps.schlafen !== undefined ? { schlafen: deps.schlafen } : {}),
    ...(deps.alarmHaken !== undefined ? { alarmHaken: deps.alarmHaken } : {}),
    ...(deps.bausteinKatalog !== undefined ? { bausteinKatalog: deps.bausteinKatalog } : {}),
    ...(deps.faktenquelle !== undefined ? { faktenquelle: deps.faktenquelle } : {}),
    ...(deps.gegenrechnung !== undefined ? { gegenrechnung: deps.gegenrechnung } : {}),
    ...(deps.hoechsteStufe !== undefined ? { hoechsteStufe: deps.hoechsteStufe } : {}),
    ...(typeof deps.aufrufProtokollSenke === "function" ? { aufrufProtokollSenke: deps.aufrufProtokollSenke } : {}),
    ...(typeof deps.aufrufMetaKontext === "function" ? { aufrufMetaKontext: deps.aufrufMetaKontext } : {}),
    ...(mitKostenfensterKontext ? { mitKostenfensterKontext } : {}),
    aufrufKostenInfo,
    funktionInfoFuer,
    jetzt: deps.jetzt,
    requireHartTagesKosten: true,
    kostenMaxJeStufe: (stufe, grenzen) => kostenrechner.kostenMaxJeStufe(stufe, grenzen),
    kostenIst: (stufe, nutzung) => kostenrechner.kostenIst(stufe, nutzung),
  });

  const hilfeEinhaengung = erzeugeHilfeEinhaengung({
    anbieter,
    ladeBestand: deps.ladeBestand,
    schluesselbund: deps.schluesselbund,
    registry,
    ausgabeTokenMax,
    versionen: deps.versionen,
    limits,
    ...(deps.pilotBudgetSteuerung !== undefined ? { pilotBudgetSteuerung: deps.pilotBudgetSteuerung } : {}),
    kiBuchungAuswerten: typeof deps.kiBuchungAuswerten === "function" ? deps.kiBuchungAuswerten : kiBuchungAuswerten,
    ...(deps.requirePilotBudget !== undefined ? { requirePilotBudget: deps.requirePilotBudget } : {}),
    audit: deps.audit,
    schalter: deps.schalter,
    betriebAktiv: deps.betriebAktiv,
    namenspolitik: deps.namenspolitik,
    ...(deps.klarnamenPolitik !== undefined ? { klarnamenPolitik: deps.klarnamenPolitik } : {}),
    ...(deps.klarnamenUebermittlung !== undefined ? { klarnamenUebermittlung: deps.klarnamenUebermittlung } : {}),
    ...(deps.klarnamenGate !== undefined ? { klarnamenGate: deps.klarnamenGate } : {}),
    ...(zeitenEff !== undefined ? { zeiten: zeitenEff } : {}),
    ...(deps.schlafen !== undefined ? { schlafen: deps.schlafen } : {}),
    ...(typeof deps.aufrufProtokollSenke === "function" ? { aufrufProtokollSenke: deps.aufrufProtokollSenke } : {}),
    ...(typeof deps.aufrufMetaKontext === "function" ? { aufrufMetaKontext: deps.aufrufMetaKontext } : {}),
    ...(mitKostenfensterKontext ? { mitKostenfensterKontext } : {}),
    aufrufKostenInfo,
    funktionInfoFuer,
    jetzt: deps.jetzt,
    requireHartTagesKosten: true,
    kostenMaxJeStufe: (stufe, grenzen) => kostenrechner.kostenMaxJeStufe(stufe, grenzen),
    kostenIst: (stufe, nutzung) => kostenrechner.kostenIst(stufe, nutzung),
  });

  return Object.freeze({
    status,
    euResidenzOk,
    gateOffen,
    namensModus: klarnamenAktiv ? "klarnamen" : "alias",
    registry,
    kostenrechner,
    kostenfenster,
    ...(praxistestKostenfenster ? { praxistestKostenfenster } : {}),
    circuitBreaker,
    anbieter,
    limits,
    gateway,
    hilfeGateway: hilfeEinhaengung.hilfeGateway,
  });
}
