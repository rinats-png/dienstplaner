/* ==========================================================================
   SURGE-W34 — 4 KERN-KORREKTUREN DER INTELLIGENCE-SCHICHT
   1. F18 & F3 creditsFreigabe-Durchreichung (STARTSTUFE = 2, >= 8 Credits,
      fail-closed KI_BESTAETIGUNG ohne/bei zu kleiner Freigabe)
   2. F14 parameter-Durchreichung durch personalansatzMitDispatcher ->
      dispatcher.ausfuehren -> aufrufFaktenSpeicher (Faktenquelle & P-10 synchron)
   3. F8 stichtag vs. heute()-Abgleich in schichtmodellFaktenquelle &
      rechenkernGegenrechnungErzeugen (Fallback heute() bei fehlendem zeitraum)
   4. Fail-closed creditsGesperrt(mandant) in erklaerer, ausfallvorschlag,
      fragendaten, schichtmodell-analyse und regel-erklaerer (analog gutachten)

   Strikt CENTRIC_KI_ANBIETER_LIVE=aus und 0 echte HTTP-/Netzaufrufe.
   ========================================================================== */
// zeit-ok: gleicht aktuelles Tagesdatum mit der echten Handler-Route ab
import { describe, it, expect, vi, beforeAll, afterAll, beforeEach, afterEach } from "vitest";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { erzeugeGateway } from "../server/lib/intelligence/gateway/gateway.mjs";
import { erzeugeAttrappe } from "../server/lib/intelligence/gateway/attrappe.mjs";
import { erzeugeAudit } from "../server/lib/intelligence/gateway/audit.mjs";
import { STARTSTUFE } from "../server/lib/intelligence/gateway/router.mjs";
import { BESTAETIGUNG_AB_CREDITS } from "../server/lib/intelligence/credits-vorgaben.mjs";
import { begutachten } from "../server/lib/intelligence/funktionen/gutachten.mjs";
import {
  personalansatzMitDispatcher,
  personalansatzKennzahlenGeprueft,
} from "../server/lib/intelligence/funktionen/personalansatz-fakten.mjs";
import {
  schichtmodellKennzahlenGeprueft,
  schichtmodellFaktenquelle,
  schichtmodellErklaeren,
} from "../server/lib/intelligence/funktionen/schichtmodell-fakten.mjs";
import { rechenkernGegenrechnungErzeugen } from "../server/lib/intelligence/funktionen/rechenkern-gegenrechnung.mjs";
import * as hilfeGwMod from "../server/lib/intelligence/hilfe/gateway.mjs";
import {
  VERSIONEN,
  schluesselbundTest,
  registryTest,
  KOSTEN_TEST,
  testLimits,
  NAMENSPOLITIK_TEST,
} from "./intelligence-gateway-fixture.mjs";

vi.setConfig({ testTimeout: 30000 });

const WIRT = "127.0.0.1:3000";
const AM = "2026-12-01T08:00:00.000Z";
const HEUTE = "2026-12-26";
const STICHTAG_ZUKUNFT = "2027-02-01";
const TAG = "2099-03-04";
const YM = "2099-03";
const SCHALTER_AN = Object.freeze({ prozess: () => "an", laufzeit: () => "an" });

const md = (n) => ({ mo_do: n, fr: n, sa: n, so: n });

const kiAn = (fnIds) => ({
  betrieb: { an: true, am: AM },
  betriebsratFrage: { antwort: "nein", am: AM, vonRolle: "leitung" },
  funktionen: Object.fromEntries(fnIds.map((f) => [f, { an: true, am: AM }])),
});

const person = (id, rolle = "mitarbeiter", extra = {}) => ({
  id,
  vorname: `Vor${id}`,
  nachname: `Nach${id}`,
  rolle,
  bereich: "e1",
  wochenstunden: 40,
  imSchichtdienst: rolle === "mitarbeiter",
  eintritt: "2020-01-01",
  qualifikationen: [],
  zugehoerigkeit: [{ ab: "2020-01-01", einheitId: "e1" }],
  ...extra,
});

function synthBetrieb(id = "m-w34-ok", extra = {}) {
  return {
    id,
    name: `Betrieb ${id}`,
    bundesland: "HB",
    tarif: "enterprise",
    einheiten: [{ id: "e1", name: "Station Eins", bedarf: { F: md(2), S: md(2) } }],
    dienstarten: [
      { id: "F", kurz: "F", name: "Frueh", start: "06:00", ende: "14:00", pause: 0, mindest: md(2) },
      { id: "S", kurz: "S", name: "Spaet", start: "14:00", ende: "22:00", pause: 0, mindest: md(2) },
    ],
    qualifikationen: [],
    personen: [
      person("lt", "leitung"),
      person("pl", "planer"),
      person("x1", "mitarbeiter"),
      person("k1", "mitarbeiter"),
      person("k2", "mitarbeiter"),
      person("k3", "mitarbeiter"),
      person("k4", "mitarbeiter"),
      person("k5", "mitarbeiter"),
    ],
    zyklus: { tage: ["F", "F", "S", "S", "-", "-", "-"] },
    anker: "2026-01-05",
    abweichungen: { [`x1|${TAG}`]: "F", [`k2|${TAG}`]: "S" },
    abwesenheiten: [],
    krankmeldungen: [],
    anfragen: [],
    nachrichten: [],
    einstellungen: {
      ruhezeit: 11,
      maxFolge: 6,
      kiSteuerung: kiAn(["F1", "F2", "F3", "F6", "F8", "F10", "F14", "F16", "F17", "F18"]),
    },
    ...extra,
  };
}

let auftragSeq = 0;
function baueAttrappenDispatcher({
  ladeBestand,
  textFuer = () => "Gepruefter Entwurf ohne Rohdaten.",
  faktenquelle,
  gegenrechnung,
  funktionenFreigegeben = ["F1", "F2", "F3", "F6", "F8", "F10", "F14", "F16", "F17", "F18"],
  mitKontext,
} = {}) {
  const erzeugeSpy = vi.fn(async (aufruf) => ({
    ausgabe: { text: textFuer(aufruf) },
    nutzung: { eingabeToken: 40, ausgabeToken: 20 },
  }));
  const basisAnbieter = erzeugeAttrappe({ modus: "ok" });
  const anbieter = { ...basisAnbieter, erzeuge: erzeugeSpy };
  const limits = testLimits({
    tarifFuer: () => "intelligence",
    gesamtTagesCredits: 5000,
    gesamtHartTagesCredits: 10000,
  });
  const auditEreignisse = [];
  const gw = erzeugeGateway({
    ...KOSTEN_TEST,
    anbieter,
    ladeBestand,
    schluesselbund: schluesselbundTest(),
    registry: registryTest(),
    versionen: VERSIONEN,
    limits,
    audit: erzeugeAudit({ senke: (e) => auditEreignisse.push(e) }),
    schalter: SCHALTER_AN,
    betriebAktiv: () => true,
    funktionenFreigegeben,
    namenspolitik: NAMENSPOLITIK_TEST,
    ...(faktenquelle ? { faktenquelle } : {}),
    ...(gegenrechnung ? { gegenrechnung } : {}),
    zeiten: { stufeMs: 5000, deadlineMs: 20000, maxWiederholungen: 0, minRestMs: 0 },
    schlafen: () => Promise.resolve(),
    zufallId: () => `W34Auftrag${String(++auftragSeq).padStart(6, "0")}`,
  });

  const antworten = [];
  const eingaben = [];
  const dispatcher = {
    status: () => ({ bereit: true }),
    ausfuehren: vi.fn(async (eingabe) => {
      eingaben.push(eingabe);
      const lauf = async () => {
        const funktion = eingabe.funktion;
        const anfrage = eingabe.anfrage || {};
        return gw.ausfuehren(eingabe.sitzung, { ...anfrage, funktion });
      };
      try {
        const ergebnis = typeof mitKontext === "function" ? await mitKontext(eingabe, lauf) : await lauf();
        const erg = { ok: true, modus: "gemini_gateway", funktion: eingabe.funktion, stufe: STARTSTUFE[eingabe.funktion], ergebnis };
        antworten.push(erg);
        return erg;
      } catch (err) {
        const grund = err && typeof err.code === "string" ? err.code : "GATEWAY_FEHLER";
        if (typeof eingabe.deterministischerRueckfall === "function") {
          const ergebnis = await eingabe.deterministischerRueckfall();
          const erg = { ok: true, modus: "deterministisch_rueckfall", grund, ergebnis };
          antworten.push(erg);
          return erg;
        }
        const erg = { ok: false, modus: "fehler", grund, ergebnis: null };
        antworten.push(erg);
        return erg;
      }
    }),
  };
  return { gw, dispatcher, erzeugeSpy, limits, auditEreignisse, antworten, eingaben };
}

describe("Surge W34: Kern-Korrekturen der Intelligence-Schicht (CENTRIC_KI_ANBIETER_LIVE=aus, 0 HTTP)", () => {
  let wurzel;
  let laden;
  let daten;
  let B;
  let kontoSchreiben;
  let ablageSchluessel;
  let schutz;
  let gutachtenMod;
  let ausfallMod;
  let erklaererMod;
  let fragenMod;
  let personalansatzMod;
  let schichtmodellMod;
  let regelErklaererMod;
  let vorLiveEnv;
  let fetchWache;
  let seq = 0;
  const T = {};
  const sicherGrenzen = {};

  const reqSenden = async (handler, pfad, { rumpf, token } = {}) => {
    seq += 1;
    const headers = {
      host: WIRT,
      origin: `http://${WIRT}`,
      "content-type": "application/json",
      "x-forwarded-for": `10.34.${Math.floor(seq / 250)}.${(seq % 250) + 1}`,
    };
    if (token) headers.authorization = `Bearer ${token}`;
    const req = new Request(`http://${WIRT}${pfad}`, {
      method: "POST",
      headers,
      body: JSON.stringify(rumpf ?? {}),
    });
    const res = await handler(req);
    const text = await res.text();
    let json = {};
    try { json = JSON.parse(text); } catch { /* leer */ }
    return { status: res.status, json, text };
  };

  async function legeSitzungAn(code, rolle, personId, mandantId, raum) {
    await kontoSchreiben(laden(), ablageSchluessel(code), {
      name: `${rolle} ${personId}`,
      bestand: raum,
      rolle,
      person: personId,
      betrieb: 0,
      mandantId,
      angelegt: "2026-01-01T00:00:00.000Z",
    });
    const r = await reqSenden(daten, "/api/anmelden", { rumpf: { zugangscode: code } });
    expect(r.json.token, JSON.stringify(r)).toBeTruthy();
    return r.json.token;
  }

  beforeAll(async () => {
    vorLiveEnv = process.env.CENTRIC_KI_ANBIETER_LIVE;
    process.env.CENTRIC_KI_ANBIETER_LIVE = "aus";
    wurzel = await mkdtemp(path.join(tmpdir(), "centric-surge-w34-"));
    process.env.CENTRIC_DATEN = wurzel;
    process.env.CENTRIC_ABLAGE = "dateien";
    process.env.CENTRIC_PFEFFER = ["pfeffer", "nur", "fuer", "w34", "0123456789"].join("-");

    const { getStore } = await import("../server/lib/ablage.mjs");
    laden = () => getStore({ name: "centric", consistency: "strong" });
    schutz = await import("../server/lib/schutz.mjs");
    for (const k of ["gutachten", "ausfallvorschlag", "erklaerer", "fragendaten"]) {
      if (schutz.GRENZEN[k]) {
        sicherGrenzen[k] = { ...schutz.GRENZEN[k] };
        schutz.GRENZEN[k] = { ...schutz.GRENZEN[k], versuche: 10000 };
      }
    }

    daten = (await import("../server/funktionen/daten.mjs")).default;
    B = await import("../server/lib/bestand.mjs");
    ({ kontoSchreiben } = await import("../server/lib/konten.mjs"));
    ({ ablageSchluessel } = await import("../server/lib/codes.mjs"));
    gutachtenMod = await import("../server/funktionen/gutachten.mjs");
    ausfallMod = await import("../server/funktionen/ausfallvorschlag.mjs");
    erklaererMod = await import("../server/funktionen/erklaerer.mjs");
    fragenMod = await import("../server/funktionen/fragendaten.mjs");
    personalansatzMod = await import("../server/funktionen/personalansatz.mjs");
    schichtmodellMod = await import("../server/funktionen/schichtmodell-analyse.mjs");
    regelErklaererMod = await import("../server/funktionen/regel-erklaerer.mjs");

    await B.bestandSchreiben(laden(), "w34-ok", { version: 9, mandanten: [synthBetrieb("m-w34-ok")] }, { durch: "Test" });
    await B.bestandSchreiben(laden(), "w34-bad-tarif", {
      version: 9,
      mandanten: [synthBetrieb("m-w34-bt", { intelligenceBuchung: { tarif: "unbekannt", zusatzpakete: 0, verbrauchCredits: 0 } })],
    }, { durch: "Test" });
    await B.bestandSchreiben(laden(), "w34-bad-credits", {
      version: 9,
      mandanten: [synthBetrieb("m-w34-bc", { intelligenceBuchung: { tarif: "intelligence", zusatzpakete: 0, verbrauchCredits: "99999" } })],
    }, { durch: "Test" });
    await B.bestandSchreiben(laden(), "w34-bad-zusatz", {
      version: 9,
      mandanten: [synthBetrieb("m-w34-bz", { intelligenceBuchung: { tarif: "intelligence", zusatzpakete: 1.5, verbrauchCredits: 0 } })],
    }, { durch: "Test" });

    T.ok = await legeSitzungAn("W34K-OK00-0001", "leitung", "lt", "m-w34-ok", "w34-ok");
    T.badTarif = await legeSitzungAn("W34K-BT00-0002", "leitung", "lt", "m-w34-bt", "w34-bad-tarif");
    T.badCredits = await legeSitzungAn("W34K-BC00-0003", "leitung", "lt", "m-w34-bc", "w34-bad-credits");
    T.badZusatz = await legeSitzungAn("W34K-BZ00-0004", "leitung", "lt", "m-w34-bz", "w34-bad-zusatz");
  });

  beforeEach(() => {
    process.env.CENTRIC_KI_ANBIETER_LIVE = "aus";
    fetchWache = vi.fn(() => {
      throw new Error("Unerlaubter echter HTTP-Aufruf in surge-w34-ki-core-fixes!");
    });
    vi.stubGlobal("fetch", fetchWache);
  });

  afterEach(() => {
    expect(process.env.CENTRIC_KI_ANBIETER_LIVE).toBe("aus");
    expect(fetchWache).not.toHaveBeenCalled();
    vi.unstubAllGlobals();
    delete process.env.CENTRIC_PERSONALANSATZ_AN;
  });

  afterAll(async () => {
    for (const [k, v] of Object.entries(sicherGrenzen)) schutz.GRENZEN[k] = v;
    if (vorLiveEnv === undefined) delete process.env.CENTRIC_KI_ANBIETER_LIVE;
    else process.env.CENTRIC_KI_ANBIETER_LIVE = vorLiveEnv;
    delete process.env.CENTRIC_PERSONALANSATZ_AN;
    delete process.env.CENTRIC_DATEN;
    delete process.env.CENTRIC_ABLAGE;
    delete process.env.CENTRIC_PFEFFER;
    if (wurzel) await rm(wurzel, { recursive: true, force: true }).catch(() => {});
  });

  describe("1. F18 & F3 creditsFreigabe-Durchreichung (STARTSTUFE = 2, KI_BESTAETIGUNG fail-closed)", () => {
    it("F18 (POST /api/gutachten & begutachten): ohne oder mit < 8 creditsFreigabe greift KI_BESTAETIGUNG (0 Aufrufe); mit creditsFreigabe: 8 läuft F18 durch", async () => {
      expect(STARTSTUFE.F18).toBe(2);
      expect(BESTAETIGUNG_AB_CREDITS).toBe(8);

      const ladeBestand = async (raum) => (await B.bestandLesen(laden(), raum)).bestand;
      const t = baueAttrappenDispatcher({
        ladeBestand,
        textFuer: () => "Das Monatsgutachten wurde geprueft.",
      });

      // 1) Ohne creditsFreigabe im HTTP-Rumpf -> Gateway lehnt fail-closed mit KI_BESTAETIGUNG ab, 0 Anbieteraufrufe, 0 Credits.
      const rOhne = await reqSenden((req) => gutachtenMod.default(req, { dispatcher: t.dispatcher }), "/api/gutachten", {
        token: T.ok,
        rumpf: { ym: YM },
      });
      expect(rOhne.status).toBe(200);
      expect(rOhne.json.zusammenfassung).toBeUndefined();
      expect(t.antworten.at(-1)).toMatchObject({ ok: false, grund: "KI_BESTAETIGUNG" });
      expect(t.erzeugeSpy).not.toHaveBeenCalled();
      expect(t.limits.stand("w34-ok|0").credits.verbraucht).toBe(0);

      // 2) Mit unzureichender creditsFreigabe (7 < 8) im HTTP-Rumpf -> KI_BESTAETIGUNG, 0 Anbieteraufrufe, 0 Credits.
      const rZuKlein = await reqSenden((req) => gutachtenMod.default(req, { dispatcher: t.dispatcher }), "/api/gutachten", {
        token: T.ok,
        rumpf: { ym: YM, creditsFreigabe: 7 },
      });
      expect(rZuKlein.status).toBe(200);
      expect(rZuKlein.json.zusammenfassung).toBeUndefined();
      expect(t.antworten.at(-1)).toMatchObject({ ok: false, grund: "KI_BESTAETIGUNG" });
      expect(t.erzeugeSpy).not.toHaveBeenCalled();
      expect(t.limits.stand("w34-ok|0").credits.verbraucht).toBe(0);

      // 3) Ungültige creditsFreigabe-Werte im HTTP-Rumpf -> 400 vor jedem Dispatcher-Aufruf.
      const vorAufrufe = t.dispatcher.ausfuehren.mock.calls.length;
      for (const ungueltig of ["8", -1, 41, 1.5, null, true]) {
        const rBad = await reqSenden((req) => gutachtenMod.default(req, { dispatcher: t.dispatcher }), "/api/gutachten", {
          token: T.ok,
          rumpf: { ym: YM, creditsFreigabe: ungueltig },
        });
        expect(rBad.status, String(ungueltig)).toBe(400);
      }
      expect(t.dispatcher.ausfuehren.mock.calls.length).toBe(vorAufrufe);

      // 4) Explizite creditsFreigabe: 8 im HTTP-Rumpf -> sauber bis ins Gateway durchgereicht.
      const rOk = await reqSenden((req) => gutachtenMod.default(req, { dispatcher: t.dispatcher }), "/api/gutachten", {
        token: T.ok,
        rumpf: { ym: YM, creditsFreigabe: 8 },
      });
      expect(rOk.status).toBe(200);
      expect(t.eingaben.at(-1).anfrage.creditsFreigabe).toBe(8);
      expect(t.erzeugeSpy).toHaveBeenCalledTimes(1);
      expect(t.limits.stand("w34-ok|0").credits.verbraucht).toBe(8);
      expect(rOk.json.zusammenfassung).toEqual({
        verfuegbar: true,
        quelle: "gemini",
        text: "Das Monatsgutachten wurde geprueft.",
        kennzeichnung: { kiGestuetzt: true, entwurf: true, veroeffentlicht: false, geprueft: true },
      });

      // 5) Auch direkter Aufruf von begutachten({ ..., creditsFreigabe: 8 }) reicht die Freigabe durch.
      const rDirekt = await begutachten({
        sitzung: { rolle: "leitung", person: "lt", bestand: "w34-ok", betrieb: 0 },
        anfrage: { ym: YM },
        heute: HEUTE,
        ladeBestand,
        freigegeben: true,
        dispatcher: t.dispatcher,
        creditsFreigabe: 8,
      });
      expect(rDirekt.zusammenfassung?.verfuegbar).toBe(true);
      expect(t.erzeugeSpy).toHaveBeenCalledTimes(2);
    });

    it("F3 (POST /api/ausfallvorschlag): ohne oder mit < 8 creditsFreigabe greift KI_BESTAETIGUNG (0 Aufrufe); mit creditsFreigabe: 8 im HTTP-Rumpf läuft F3 durch", async () => {
      expect(STARTSTUFE.F3).toBe(2);

      const ladeBestand = async (raum) => (await B.bestandLesen(laden(), raum)).bestand;
      const t = baueAttrappenDispatcher({
        ladeBestand,
        textFuer: () => "Die Ersatzvorschlaege wurden geprueft.",
      });
      const ausfaelle = [{ personId: "x1", von: TAG }];

      // 1) Ohne creditsFreigabe im HTTP-Rumpf -> KI_BESTAETIGUNG, 0 Anbieteraufrufe, deterministischer Rückfall.
      const rOhne = await reqSenden((req) => ausfallMod.default(req, { dispatcher: t.dispatcher }), "/api/ausfallvorschlag", {
        token: T.ok,
        rumpf: { ausfaelle },
      });
      expect(rOhne.status).toBe(200);
      expect(rOhne.json.zusammenfassung.verfuegbar).toBe(false);
      expect(t.antworten.at(-1)).toMatchObject({ modus: "deterministisch_rueckfall", grund: "KI_BESTAETIGUNG" });
      expect(t.erzeugeSpy).not.toHaveBeenCalled();
      expect(t.limits.stand("w34-ok|0").credits.verbraucht).toBe(0);

      // 2) Mit unzureichender creditsFreigabe (4 < 8) im HTTP-Rumpf -> KI_BESTAETIGUNG, 0 Anbieteraufrufe.
      const rZuKlein = await reqSenden((req) => ausfallMod.default(req, { dispatcher: t.dispatcher }), "/api/ausfallvorschlag", {
        token: T.ok,
        rumpf: { ausfaelle, creditsFreigabe: 4 },
      });
      expect(rZuKlein.status).toBe(200);
      expect(rZuKlein.json.zusammenfassung.verfuegbar).toBe(false);
      expect(t.antworten.at(-1)).toMatchObject({ modus: "deterministisch_rueckfall", grund: "KI_BESTAETIGUNG" });
      expect(t.erzeugeSpy).not.toHaveBeenCalled();
      expect(t.limits.stand("w34-ok|0").credits.verbraucht).toBe(0);

      // 3) Ungültige creditsFreigabe-Werte im HTTP-Rumpf -> 400 vor jedem Dispatcher-Aufruf.
      const vorAufrufe = t.dispatcher.ausfuehren.mock.calls.length;
      for (const ungueltig of ["8", -1, 41, 1.5, null, true]) {
        const rBad = await reqSenden((req) => ausfallMod.default(req, { dispatcher: t.dispatcher }), "/api/ausfallvorschlag", {
          token: T.ok,
          rumpf: { ausfaelle, creditsFreigabe: ungueltig },
        });
        expect(rBad.status, String(ungueltig)).toBe(400);
      }
      expect(t.dispatcher.ausfuehren.mock.calls.length).toBe(vorAufrufe);

      // 4) Explizite creditsFreigabe: 8 im HTTP-Rumpf -> sauber bis ins Gateway durchgereicht.
      const rOk = await reqSenden((req) => ausfallMod.default(req, { dispatcher: t.dispatcher }), "/api/ausfallvorschlag", {
        token: T.ok,
        rumpf: { ausfaelle, creditsFreigabe: 8 },
      });
      expect(rOk.status).toBe(200);
      expect(t.eingaben.at(-1).anfrage.creditsFreigabe).toBe(8);
      expect(t.erzeugeSpy).toHaveBeenCalledTimes(1);
      expect(t.limits.stand("w34-ok|0").credits.verbraucht).toBe(8);
      expect(rOk.json.zusammenfassung).toEqual({
        verfuegbar: true,
        text: "Die Ersatzvorschlaege wurden geprueft.",
        quelle: "gemini",
        kennzeichnung: { kiGestuetzt: true, entwurf: true, veroeffentlicht: false, geprueft: true },
      });
    });
  });

  describe("2. F14 parameter-Durchreichung (personalansatzMitDispatcher -> dispatcher -> aufrufFaktenSpeicher / P-10)", () => {
    it("reicht o.parameter in dispatcher.ausfuehren und aufrufFaktenSpeicher durch, sodass Faktenquelle und P-10-Gegenrechnung übereinstimmen", async () => {
      // Mit CENTRIC_KI_ANBIETER_LIVE=aus bleibt laufenderKiDispatcher strikt null (fail-closed).
      expect(hilfeGwMod.laufenderKiDispatcher()).toBeNull();
      expect(typeof hilfeGwMod.erzeugeProzessFaktenUndGegenrechnung).toBe("function");
      expect(typeof hilfeGwMod.mitAufrufFaktenKontext).toBe("function");

      const m = synthBetrieb("m-w34-ok");
      const ladeBestand = async () => ({ version: 9, mandanten: [m] });
      const parameter = { personalansatz: 2 };
      const zeitraum = { von: HEUTE, bis: "2027-01-08" };
      const erwarteteFakten = personalansatzKennzahlenGeprueft("F14", m, zeitraum, HEUTE, { parameter, imTarif: true });
      expect(Array.isArray(erwarteteFakten) && erwarteteFakten.length > 0).toBe(true);
      const kapVariante = erwarteteFakten.find((f) => f.ref === "variante_kapazitaetStunden");
      expect(kapVariante).toBeTruthy();

      const { faktenquelle, gegenrechnung } = hilfeGwMod.erzeugeProzessFaktenUndGegenrechnung();
      const erwarteterText = `Das Szenario ergibt ${String(kapVariante.wert).replace(".", ",")} Stunden.`;
      const t = baueAttrappenDispatcher({
        ladeBestand,
        faktenquelle,
        gegenrechnung,
        textFuer: () => erwarteterText,
        mitKontext: (eingabe, arbeit) => hilfeGwMod.mitAufrufFaktenKontext(
          { sicht: m, heute: HEUTE, imTarif: true, parameter: eingabe.parameter },
          arbeit,
        ),
      });

      const sitzung = { rolle: "leitung", person: "lt", bestand: "w34-ok", betrieb: 0 };
      const erg = await personalansatzMitDispatcher({
        dispatcher: t.dispatcher,
        sitzung,
        funktion: "F14",
        sicht: m,
        zeitraum,
        heute: HEUTE,
        parameter,
        imTarif: true,
      });

      expect(erg.ok).toBe(true);
      expect(t.eingaben.at(-1).parameter).toEqual(parameter);
      expect(t.erzeugeSpy).toHaveBeenCalledTimes(1);
      expect(erg.zusammenfassung).toEqual({
        verfuegbar: true,
        quelle: "gemini",
        text: erwarteterText,
        kennzeichnung: { kiGestuetzt: true, entwurf: true, veroeffentlicht: false, geprueft: true },
      });

      // Gegenprobe: ginge parameter verloren (undefined im Speicher), schlägt P-10 / Gegenrechnung fail-closed fehl (zusammenfassung: null).
      const tOhneParam = baueAttrappenDispatcher({
        ladeBestand,
        faktenquelle,
        gegenrechnung,
        textFuer: () => erwarteterText,
        mitKontext: (_eingabe, arbeit) => hilfeGwMod.mitAufrufFaktenKontext(
          { sicht: m, heute: HEUTE, imTarif: true, parameter: undefined },
          arbeit,
        ),
      });
      const ergOhneParam = await personalansatzMitDispatcher({
        dispatcher: tOhneParam.dispatcher,
        sitzung,
        funktion: "F14",
        sicht: m,
        zeitraum,
        heute: HEUTE,
        parameter,
        imTarif: true,
      });
      expect(ergOhneParam.ok).toBe(true);
      expect(ergOhneParam.zusammenfassung).toBeNull();

      // Auch über die HTTP-Route POST /api/personalansatz wird parameter durchgereicht.
      process.env.CENTRIC_PERSONALANSATZ_AN = "true";
      const heuteRoute = (await import("../server/lib/betriebszeit.mjs")).betriebstag(new Date());
      const tRoute = baueAttrappenDispatcher({
        ladeBestand: async (raum) => (await B.bestandLesen(laden(), raum)).bestand,
        faktenquelle,
        gegenrechnung,
        textFuer: () => "Das Szenario wurde anhand der Kennzahlen zusammengefasst.",
        mitKontext: (eingabe, arbeit) => hilfeGwMod.mitAufrufFaktenKontext(
          { sicht: m, heute: heuteRoute, imTarif: true, parameter: eingabe.parameter },
          arbeit,
        ),
      });
      const rHttp = await reqSenden((req) => personalansatzMod.default(req, { dispatcher: tRoute.dispatcher }), "/api/personalansatz", {
        token: T.ok,
        rumpf: { funktion: "F14", von: HEUTE, tage: 14, parameter: { personalansatz: 2 } },
      });
      expect(rHttp.status).toBe(200);
      expect(rHttp.json.kiGestuetzt).toBe(true);
      expect(tRoute.eingaben.at(-1).parameter).toMatchObject({ personalansatz: 2 });
    });
  });

  describe("3. F8 stichtag vs. heute()-Abgleich in Faktenquelle und P-10-Gegenrechnung", () => {
    it("nutzt zeitraum.von (stichtag) konsistent in schichtmodellFaktenquelle, P-10 und schichtmodellErklaeren (Fallback heute())", async () => {
      const m = synthBetrieb("m-w34-f8", {
        personen: [
          person("lt", "leitung"),
          person("m1", "mitarbeiter"),
          person("m2", "mitarbeiter"),
          person("m3", "mitarbeiter"),
          person("m4", "mitarbeiter"),
          person("m5", "mitarbeiter"),
          person("m6", "mitarbeiter"),
          // Treten erst nach HEUTE (2026-12-26), aber vor STICHTAG_ZUKUNFT (2027-02-01) ein:
          person("m7", "mitarbeiter", { eintritt: "2027-01-15", zugehoerigkeit: [{ ab: "2027-01-15", einheitId: "e1" }] }),
          person("m8", "mitarbeiter", { eintritt: "2027-01-15", zugehoerigkeit: [{ ab: "2027-01-15", einheitId: "e1" }] }),
        ],
      });

      const faktenHeute = schichtmodellKennzahlenGeprueft(m, HEUTE);
      const faktenStichtag = schichtmodellKennzahlenGeprueft(m, STICHTAG_ZUKUNFT);
      const kapHeute = faktenHeute.find((f) => f.ref === "machbarkeit.kapazitaetStundenJeWoche")?.wert;
      const kapStichtag = faktenStichtag.find((f) => f.ref === "machbarkeit.kapazitaetStundenJeWoche")?.wert;
      expect(kapHeute).toBe(240);
      expect(kapStichtag).toBe(320);

      // 1) Faktenquelle: mit zeitraum.von -> Stichtag (320); ohne zeitraum -> Fallback heute() (240).
      const fq = schichtmodellFaktenquelle(() => HEUTE);
      expect(fq({ funktion: "F8", sicht: m, zeitraum: { von: STICHTAG_ZUKUNFT, bis: STICHTAG_ZUKUNFT } })).toEqual(faktenStichtag);
      expect(fq({ funktion: "F8", sicht: m })).toEqual(faktenHeute);

      // 2) P-10-Gegenrechnung: akzeptiert Fakten zum Stichtag (zeitraum.von) und lehnt veraltete heute()-Fakten ab.
      const gr = rechenkernGegenrechnungErzeugen({ sichtFuer: () => m, heute: () => HEUTE });
      expect(gr({
        ausgabe: { text: "Schichtfolge geprueft." },
        paket: { funktion: "F8", zeitraum: { von: STICHTAG_ZUKUNFT, bis: STICHTAG_ZUKUNFT }, fakten: faktenStichtag },
      })).toEqual({ ok: true });
      expect(gr({
        ausgabe: { text: "Schichtfolge geprueft." },
        paket: { funktion: "F8", zeitraum: { von: STICHTAG_ZUKUNFT, bis: STICHTAG_ZUKUNFT }, fakten: faktenHeute },
      })).toEqual({ ok: false });

      // 3) End-to-End durch schichtmodellErklaeren + echtes Gateway mit HEUTE != STICHTAG_ZUKUNFT:
      const t = baueAttrappenDispatcher({
        ladeBestand: async () => ({ version: 9, mandanten: [m] }),
        faktenquelle: fq,
        gegenrechnung: gr,
        textFuer: () => "Die Schichtfolge am Zielstichtag wurde anhand der Kennzahlen zusammengefasst.",
      });
      const sitzung = { rolle: "leitung", person: "lt", bestand: "w34-f8", betrieb: 0 };
      const r8 = await schichtmodellErklaeren({
        sitzung,
        m,
        stichtag: STICHTAG_ZUKUNFT,
        dispatcher: t.dispatcher,
        schalter: SCHALTER_AN,
        funktionenFreigegeben: ["F8"],
      });
      expect(r8.ok).toBe(true);
      expect(r8.erklaerung).toMatchObject({
        verfuegbar: true,
        quelle: "gemini",
        text: "Die Schichtfolge am Zielstichtag wurde anhand der Kennzahlen zusammengefasst.",
      });
    });
  });

  describe("4. Fail-closed creditsGesperrt(mandant) in den 5 Zielrouten", () => {
    it("erklaerer, ausfallvorschlag, fragendaten, schichtmodell-analyse und regel-erklaerer sperren jede ungültige oder erschöpfte Buchung fail-closed", () => {
      const moduleListe = [
        ["erklaerer", erklaererMod],
        ["ausfallvorschlag", ausfallMod],
        ["fragendaten", fragenMod],
        ["schichtmodell-analyse", schichtmodellMod],
        ["regel-erklaerer", regelErklaererMod],
      ];

      const freiFaelle = [
        ["kein Mandant", null],
        ["intelligenceBuchung undefined", {}],
        ["intelligenceBuchung null", { intelligenceBuchung: null }],
        ["gültig aktiv", { intelligenceBuchung: { tarif: "intelligence", zusatzpakete: 0, verbrauchCredits: 12 } }],
        ["gültig ohne optionale Zähler", { intelligenceBuchung: { tarif: "plus" } }],
      ];

      const sperrFaelle = [
        ["Kontingent erschöpft", { intelligenceBuchung: { tarif: "intelligence", zusatzpakete: 0, verbrauchCredits: 5000 } }],
        ["unbekannter Tarif (!stand)", { intelligenceBuchung: { tarif: "unbekannt", zusatzpakete: 0, verbrauchCredits: 0 } }],
        ["fehlender Tarif (!stand)", { intelligenceBuchung: { zusatzpakete: 0, verbrauchCredits: 0 } }],
        ["zusatzpakete Dezimalzahl", { intelligenceBuchung: { tarif: "intelligence", zusatzpakete: 1.5, verbrauchCredits: 0 } }],
        ["zusatzpakete String", { intelligenceBuchung: { tarif: "intelligence", zusatzpakete: "2", verbrauchCredits: 0 } }],
        ["zusatzpakete negativ", { intelligenceBuchung: { tarif: "intelligence", zusatzpakete: -1, verbrauchCredits: 0 } }],
        ["zusatzpakete null", { intelligenceBuchung: { tarif: "intelligence", zusatzpakete: null, verbrauchCredits: 0 } }],
        ["verbrauchCredits NaN", { intelligenceBuchung: { tarif: "intelligence", zusatzpakete: 0, verbrauchCredits: Number.NaN } }],
        ["verbrauchCredits Infinity", { intelligenceBuchung: { tarif: "intelligence", zusatzpakete: 0, verbrauchCredits: Number.POSITIVE_INFINITY } }],
        ["verbrauchCredits String", { intelligenceBuchung: { tarif: "intelligence", zusatzpakete: 0, verbrauchCredits: "5000" } }],
        ["verbrauchCredits negativ", { intelligenceBuchung: { tarif: "intelligence", zusatzpakete: 0, verbrauchCredits: -1 } }],
        ["verbrauchCredits null", { intelligenceBuchung: { tarif: "intelligence", zusatzpakete: 0, verbrauchCredits: null } }],
        ["intelligenceBuchung Array", { intelligenceBuchung: [] }],
        ["intelligenceBuchung String", { intelligenceBuchung: "kaputt" }],
        ["intelligenceBuchung Zahl", { intelligenceBuchung: 42 }],
      ];

      for (const [modName, mod] of moduleListe) {
        expect(typeof mod.creditsGesperrt, modName).toBe("function");
        for (const [fallName, mandant] of freiFaelle) {
          expect(mod.creditsGesperrt(mandant), `${modName}: ${fallName}`).toBe(false);
        }
        for (const [fallName, mandant] of sperrFaelle) {
          expect(mod.creditsGesperrt(mandant), `${modName}: ${fallName}`).toBe(true);
        }
      }
    });

    it("HTTP-Routen (erklaerer, ausfallvorschlag, fragendaten) blockieren den Dispatcher bei korrupter intelligenceBuchung mit 0 Aufrufen", async () => {
      const d = {
        status: () => ({ bereit: true }),
        ausfuehren: vi.fn(async () => {
          throw new Error("Dispatcher hätte bei korrupter Buchung nicht gerufen werden dürfen!");
        }),
      };

      for (const tok of [T.badTarif, T.badCredits, T.badZusatz]) {
        const r1 = await reqSenden((req) => erklaererMod.erklaererBehandeln(req, true, { dispatcher: d }), "/api/erklaerer", {
          token: tok,
          rumpf: { art: "zelle", personId: "x1", datum: TAG },
        });
        expect(r1.status).toBe(200);
        expect(r1.json.zusammenfassung.verfuegbar).toBe(false);

        const r3 = await reqSenden((req) => ausfallMod.ausfallvorschlagBehandeln(req, true, { dispatcher: d }), "/api/ausfallvorschlag", {
          token: tok,
          rumpf: { ausfaelle: [{ personId: "x1", von: TAG }], creditsFreigabe: 8 },
        });
        expect(r3.status).toBe(200);
        expect(r3.json.zusammenfassung.verfuegbar).toBe(false);

        const r6 = await reqSenden((req) => fragenMod.fragendatenBehandeln(req, true, { dispatcher: d }), "/api/fragendaten", {
          token: tok,
          rumpf: { frage: `Wie ist die Besetzung am ${TAG}?` },
        });
        expect(r6.status).toBe(200);
      }
      expect(d.ausfuehren).not.toHaveBeenCalled();
    });
  });
});
