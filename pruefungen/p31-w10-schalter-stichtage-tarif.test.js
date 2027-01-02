/* ==========================================================================
   P31-W10 — Schalter, Stichtage, Tarifdurchsetzung & Paket-Gates (§ 7)

   Prüft end-to-end und deterministisch (nur synthetische Testdaten):
     1. 08.03 / 59: CENTRIC_TARIFDURCHSETZUNG (`protokoll` Shadow-Mode vs.
        `strikt` HTTP 403/503 vs. `aus`), Pflichtausnahmen & Shadow-Telemetrie.
     2. 60: Branchenpakete (8x Z5 aktiv/buchbar, 13x Z1 zurückgestellt/gesperrt,
        Alias-Auflösung & Kündigungs-Gate).
     3. 12.03 / 12.04: Schichtmodell-Pflege, Import-Schalter (`=== "true"`),
        Planwirkung (`!== "aus"`), Stichtag-Untergrenze `2027-01-01` sowie
        Fail-Closed-Nachweis zu Demo1 (`schichtmodellPflege: true`,
        `schichtmodellWirkung: true`, `schichtmodellWirkungAb: null`).
     4. PB-41: Kalenderumstellung (`CENTRIC_KALENDER_UMSTELLUNG`,
        `CENTRIC_KALENDER_UMSTELLUNG_BETRIEBE`, Stichtag `2027-02-01` für Altfeeds
        vs. Neufeeds mit Herkunft).
   ========================================================================== */
import { describe, it, expect, beforeAll, afterAll, afterEach, vi } from "vitest";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { createHash } from "node:crypto";
import { heuteBerlin } from "../server/lib/zeiterfassung.mjs";

import {
  TARIF_DURCHSETZUNG_MODI,
  TARIF_FEHLERCODES,
  pruefeTarifZugriff,
  tarifDurchsetzungModus,
  tarifShadowEreignis,
} from "../server/lib/tarifzugriff.mjs";
import {
  mitTarifHinweis,
  tarifDurchsetzungBereitschaft,
  tarifShadowAuswertung,
  tarifShadowErfassen,
  tarifShadowZaehler,
  tarifShadowZuruecksetzen,
  tarifWegPruefen,
  tarifZugriffPruefen,
} from "../server/lib/tarif-weg.mjs";
import {
  AKTUELLE_PREISVERSION,
  PREISVERSION_2027,
  websitePreise,
} from "../server/lib/preise.mjs";
import {
  PAKET_FREIGABEN,
  paketBuchbar,
  paketZustand,
  paketZubuchenErlaubt,
  paketeNachServerregel,
  pruefePaketFreigaben,
} from "../server/lib/paketstand.mjs";
import { BRANCHENMODULE } from "../server/lib/branchenmodule.mjs";
import { PAKETE } from "../server/lib/paketliste.mjs";
import {
  KALENDER_UMSTELLUNG_FRUEHESTENS,
  SCHICHTMODELL_WIRKUNG_FRUEHESTENS,
  importAn,
  kalenderUmstellungAn,
  kalenderUmstellungBetriebe,
  kalenderUmstellungStichtag,
  planmusterAn,
  schichtmodellPflegeAn,
  schichtmodellWirkungAb,
  schichtmodellWirkungAn,
  schichtmodellWirkungBetriebStichtag,
  schichtmodellWirkungBetriebe,
  schichtmodellWirkungWirksam,
} from "../server/lib/schalter.mjs";
import {
  NACHWEIS_FELD,
  WIRKUNG_AB_FELD,
  imWirkungsRaum,
  wirkungsbeginnFestschreiben,
  wirkungsbeginnServer,
} from "../server/lib/schichtmodell-sperre.mjs";

const WIRT = "127.0.0.1:3000";
const PFEFFER = ["pfeffer", "p31", "w10", "synthetik", "0123456789abcdef"].join("-");

const AKTIVE_8_Z5 = [
  "sicherheit",
  "pflege",
  "klinik",
  "industrie",
  "ambulante_pflege",
  "logistik",
  "werk_objektschutz",
  "komplexe_wechselschicht",
];

const ZURUECKGESTELLTE_13_Z1 = [
  "gastronomie",
  "hotellerie",
  "einzelhandel",
  "reinigung",
  "veranstaltung",
  "freizeit_sport",
  "transport_verkehr",
  "feuerwehr",
  "krankentransport",
  "leitstellen",
  "rettungsdienst",
  "luftrettung",
  "komplexe_bos",
];

const ENV_GESICHERT = {};
const ENV_KEYS = [
  "CENTRIC_DATEN",
  "CENTRIC_ZUSTAND",
  "CENTRIC_ABLAGE",
  "CENTRIC_PFEFFER",
  "CENTRIC_TARIFDURCHSETZUNG",
  "CENTRIC_SCHICHTMODELL_PFLEGE",
  "CENTRIC_SCHICHTMODELL_WIRKUNG",
  "CENTRIC_SCHICHTMODELL_WIRKUNG_AB",
  "CENTRIC_SCHICHTMODELL_WIRKUNG_BETRIEBE",
  "CENTRIC_IMPORT_AKTIV",
  "CENTRIC_IMPORT_PLANMUSTER",
  "CENTRIC_KALENDER_UMSTELLUNG",
  "CENTRIC_KALENDER_UMSTELLUNG_BETRIEBE",
  "NODE_ENV",
];

const sha256 = (s) => createHash("sha256").update(String(s)).digest("hex");

function memStore(initial = {}) {
  const map = new Map(Object.entries(initial));
  return {
    async get(k) {
      return map.has(k) ? structuredClone(map.get(k)) : null;
    },
    async setJSON(k, v) {
      map.set(k, structuredClone(v));
    },
  };
}

let wurzel;
let zustand;
let store;
let datenH;
let kalenderH;
let B;
let K;
let C;
let sitzungAnlegen;
let reqNr = 0;

async function http(handler, pfad, { methode = "GET", rumpf, token = null, raumKontext = false } = {}) {
  reqNr += 1;
  const headers = {
    host: WIRT,
    origin: `http://${WIRT}`,
    "x-forwarded-for": `10.131.${Math.floor(reqNr / 250) % 250}.${(reqNr % 250) + 1}`,
  };
  if (token) headers.authorization = `Bearer ${token}`;
  if (rumpf !== undefined && methode !== "GET") headers["content-type"] = "application/json";
  const req = new Request(`http://${WIRT}${pfad}`, {
    method: methode,
    headers,
    ...(rumpf !== undefined && methode !== "GET" ? { body: JSON.stringify(rumpf) } : {}),
  });
  const res = raumKontext
    ? await imWirkungsRaum(null, () => handler(req, {}))
    : await handler(req, {});
  const text = await res.text();
  let json = null;
  try {
    json = JSON.parse(text);
  } catch {
    json = null;
  }
  return { status: res.status, text, json, headers: res.headers };
}

beforeAll(async () => {
  for (const k of ENV_KEYS) ENV_GESICHERT[k] = process.env[k];
  wurzel = await mkdtemp(path.join(tmpdir(), "centric-p31-w10-"));
  zustand = await mkdtemp(path.join(tmpdir(), "centric-p31-w10-z-"));
  Object.assign(process.env, {
    CENTRIC_DATEN: wurzel,
    CENTRIC_ZUSTAND: zustand,
    CENTRIC_ABLAGE: "dateien",
    CENTRIC_PFEFFER: PFEFFER,
    NODE_ENV: "test",
  });

  const { getStore } = await import("../server/lib/ablage.mjs");
  store = getStore({ name: "centric", consistency: "strong" });
  const schutz = await import("../server/lib/schutz.mjs");
  for (const art of Object.keys(schutz.GRENZEN)) {
    schutz.GRENZEN[art] = { ...schutz.GRENZEN[art], versuche: 100000 };
  }

  datenH = (await import("../server/funktionen/daten.mjs")).default;
  kalenderH = (await import("../server/funktionen/kalender.mjs")).default;
  B = await import("../server/lib/bestand.mjs");
  K = await import("../server/lib/konten.mjs");
  C = await import("../server/lib/codes.mjs");
  ({ sitzungAnlegen } = await import("../server/lib/sitzungen.mjs"));
}, 120000);

afterEach(() => {
  tarifShadowZuruecksetzen();
  vi.useRealTimers();
  for (const k of [
    "CENTRIC_TARIFDURCHSETZUNG",
    "CENTRIC_SCHICHTMODELL_PFLEGE",
    "CENTRIC_SCHICHTMODELL_WIRKUNG",
    "CENTRIC_SCHICHTMODELL_WIRKUNG_AB",
    "CENTRIC_SCHICHTMODELL_WIRKUNG_BETRIEBE",
    "CENTRIC_IMPORT_AKTIV",
    "CENTRIC_IMPORT_PLANMUSTER",
    "CENTRIC_KALENDER_UMSTELLUNG",
    "CENTRIC_KALENDER_UMSTELLUNG_BETRIEBE",
  ]) {
    delete process.env[k];
  }
});

afterAll(async () => {
  for (const [k, v] of Object.entries(ENV_GESICHERT)) {
    if (v === undefined) delete process.env[k];
    else process.env[k] = v;
  }
  if (wurzel) await rm(wurzel, { recursive: true, force: true });
  if (zustand) await rm(zustand, { recursive: true, force: true });
});

describe("P31-W10 § 7 — Schalter, Stichtage & Tarifdurchsetzung", () => {
  describe("08.03 / 59: CENTRIC_TARIFDURCHSETZUNG (protokoll vs. strikt vs. aus)", () => {
    it("Default ist 'protokoll'; unbekannte Werte fallen fail-safe auf 'protokoll' zurück", () => {
      expect(TARIF_DURCHSETZUNG_MODI).toEqual(["aus", "protokoll", "strikt"]);
      expect(tarifDurchsetzungModus({})).toBe("protokoll");
      expect(tarifDurchsetzungModus({ CENTRIC_TARIFDURCHSETZUNG: "" })).toBe("protokoll");
      expect(tarifDurchsetzungModus({ CENTRIC_TARIFDURCHSETZUNG: "ungueltig" })).toBe("protokoll");
      expect(tarifDurchsetzungModus({ CENTRIC_TARIFDURCHSETZUNG: " STRIKT " })).toBe("strikt");
      expect(tarifDurchsetzungModus({ CENTRIC_TARIFDURCHSETZUNG: " AUS " })).toBe("aus");
    });

    it("trennt Shadow-Mode ('protokoll': 200 + Hinweis-Header + PII-freie Telemetrie) von 'strikt' (HTTP 403)", async () => {
      const basisBetrieb = {
        id: "m-tarif-0803",
        tarif: "basis",
        preisversion: AKTUELLE_PREISVERSION,
        pakete: [],
      };
      const sitzung = { rolle: "leitung", bestand: "raum-t" };
      const leerStore = memStore();
      const spur = [];
      const protokollFn = async (art, kennung, ausgang, zusatz, wer) => {
        spur.push({ art, kennung, ausgang, zusatz, weg: wer?.weg, rolle: wer?.rolle, zeit: "2027-01-15T10:00:00.000Z" });
      };

      /* 1. Modus protokoll (Default): nicht enthaltene Funktion & fehlendes Paket/Intelligence liefern 200 + Shadow-Header */
      delete process.env.CENTRIC_TARIFDURCHSETZUNG;
      const shadowT6 = await tarifWegPruefen({
        store: leerStore,
        s: sitzung,
        betrieb: basisBetrieb,
        funktionsNr: "T6",
        stichtag: "2027-01-15",
        pfad: "/api/betriebsmittel",
        protokollFn,
      });
      expect(shadowT6.ok).toBe(true);
      expect(shadowT6.erg).toMatchObject({
        erlaubt: true,
        blockiert: false,
        waereBlockiert: true,
        status: 200,
        pruefStatus: 403,
        code: TARIF_FEHLERCODES.NICHT_ENTHALTEN,
        durchsetzung: "protokoll",
      });
      const resHinweis = mitTarifHinweis(new Response(JSON.stringify({ ok: true }), { status: 200 }), shadowT6.erg);
      expect(resHinweis.headers.get("x-centric-tarif-pruefung")).toBe("waere-blockiert");

      const shadowR16 = await tarifZugriffPruefen({
        store: leerStore,
        s: sitzung,
        betrieb: basisBetrieb,
        funktionsNr: "R16",
        stichtag: "2027-01-15",
        pfad: "/api/erklaerer",
        protokollFn,
      });
      expect(shadowR16).toMatchObject({
        erlaubt: true,
        blockiert: false,
        waereBlockiert: true,
        code: TARIF_FEHLERCODES.INTELLIGENCE_NICHT_GEBUCHT,
      });

      const ausw = tarifShadowAuswertung(spur, { zaehler: tarifShadowZaehler() });
      expect(ausw.durchsetzung).toBe("protokoll");
      expect(ausw.befundeImFenster).toBe(true);
      expect(ausw.gesamt).toBe(2);
      expect(ausw.prozessZaehler.gesamt).toBe(2);
      expect(JSON.stringify(ausw)).not.toContain("m-tarif-0803");

      const ber = tarifDurchsetzungBereitschaft(spur, {
        zaehler: tarifShadowZaehler(),
        beobachtungsTage: 7,
        betreiberFreigabe: false,
      });
      expect(ber.bereit).toBe(false);
      expect(ber.fehlend).toEqual([
        "BEOBACHTUNGSZEITRAUM_ZU_KURZ",
        "SHADOW_BEFUNDE_OFFEN",
        "BETREIBERFREIGABE_FEHLT",
      ]);

      /* 2. Modus strikt: Blockade mit HTTP 403 (kein Shadow-Header, kein Shadow-Ereignis) */
      process.env.CENTRIC_TARIFDURCHSETZUNG = "strikt";
      const striktT6 = await tarifWegPruefen({
        store: leerStore,
        s: sitzung,
        betrieb: basisBetrieb,
        funktionsNr: "T6",
        stichtag: "2027-01-15",
        pfad: "/api/betriebsmittel",
        protokollFn,
      });
      expect(striktT6.ok).toBe(false);
      expect(striktT6.erg).toMatchObject({
        erlaubt: false,
        blockiert: true,
        status: 403,
        code: TARIF_FEHLERCODES.NICHT_ENTHALTEN,
        durchsetzung: "strikt",
      });
      expect(striktT6.response.status).toBe(403);
      expect(tarifShadowEreignis(striktT6.erg, { pfad: "/api/betriebsmittel", rolle: "leitung" })).toBeNull();

      const striktM2 = await tarifWegPruefen({
        store: leerStore,
        s: sitzung,
        betrieb: basisBetrieb,
        funktionsNr: "M2",
        stichtag: "2027-01-15",
        pfad: "/api/wachbuch",
        protokollFn,
      });
      expect(striktM2.ok).toBe(false);
      expect(striktM2.response.status).toBe(403);
      expect(await striktM2.response.json()).toMatchObject({
        ok: false,
        code: TARIF_FEHLERCODES.PAKET_NICHT_GEBUCHT,
      });

      /* Pflicht-, DSGVO-, Basis- (R7/R8), Entfernen- & BR-Governance-Wege bleiben in strikt frei */
      for (const freieFn of ["dsgvo", "sperreGesetz", "R7", "R8"]) {
        const freiErg = await tarifWegPruefen({
          store: leerStore,
          s: sitzung,
          betrieb: basisBetrieb,
          funktionsNr: freieFn,
          stichtag: "2027-01-15",
          protokollFn,
        });
        expect(freiErg.ok, freieFn).toBe(true);
      }
      expect(pruefeTarifZugriff({
        betrieb: basisBetrieb,
        funktionsNr: "T6",
        modus: "entfernen",
        stichtag: "2027-01-15",
        durchsetzung: "strikt",
      }).erlaubt).toBe(true);
      expect(pruefeTarifZugriff({
        betrieb: basisBetrieb,
        funktionsNr: "R6",
        rolle: "betriebsrat",
        stichtag: "2027-01-15",
        durchsetzung: "strikt",
      }).erlaubt).toBe(true);

      /* BE-02 Intelligence-Buchung erlaubt R16 in strikt */
      const intelBetrieb = {
        ...basisBetrieb,
        preisgestaltung: {
          intelligence: {
            tarif: "plus",
            ab: "2027-01",
            zustimmung: { von: "Leitung", datum: "2026-12-24" },
          },
        },
      };
      const striktIntelOk = await tarifWegPruefen({
        store: leerStore,
        s: sitzung,
        betrieb: intelBetrieb,
        funktionsNr: "R16",
        stichtag: "2027-01-15",
        protokollFn,
      });
      expect(striktIntelOk.ok).toBe(true);

      /* Store-Fehler in strikt -> fail-closed 503 für gesperrte Funktion, Pflichtfunktion bleibt 200 */
      const kaputterStore = {
        async get() {
          throw new Error("Ablage nicht erreichbar");
        },
      };
      const fehler503 = await tarifWegPruefen({
        store: kaputterStore,
        s: sitzung,
        betrieb: basisBetrieb,
        funktionsNr: "T6",
        stichtag: "2027-01-15",
        protokollFn,
      });
      expect(fehler503.ok).toBe(false);
      expect(fehler503.response.status).toBe(503);
      const fehlerDsgvo = await tarifWegPruefen({
        store: kaputterStore,
        s: sitzung,
        betrieb: basisBetrieb,
        funktionsNr: "dsgvo",
        stichtag: "2027-01-15",
        protokollFn,
      });
      expect(fehlerDsgvo.ok).toBe(true);

      /* Modus aus: alles erlaubt ohne Shadow-Hinweis */
      tarifShadowZuruecksetzen();
      process.env.CENTRIC_TARIFDURCHSETZUNG = "aus";
      const ausErg = await tarifZugriffPruefen({
        store: leerStore,
        s: sitzung,
        betrieb: basisBetrieb,
        funktionsNr: "T6",
        stichtag: "2027-01-15",
        protokollFn,
      });
      expect(ausErg).toMatchObject({ erlaubt: true, blockiert: false, waereBlockiert: false, durchsetzung: "aus" });
      await tarifShadowErfassen(ausErg, { pfad: "/api/betriebsmittel", rolle: "leitung", protokollFn });
      expect(tarifShadowZaehler()).toEqual({});
    });
  });

  describe("60: Branchenpakete (8x Z5 aktiv, 13x Z1 blockiert)", () => {
    it("hält genau 8 Pakete auf Zustand 5 (buchbar) und 13 zurückgestellte Pakete fail-closed auf Zustand 1", () => {
      expect(Object.keys(PAKET_FREIGABEN).sort()).toEqual([...AKTIVE_8_Z5].sort());
      expect(pruefePaketFreigaben(PAKET_FREIGABEN, BRANCHENMODULE)).toEqual([]);

      const web = websitePreise(AKTUELLE_PREISVERSION);
      for (const pid of AKTIVE_8_Z5) {
        expect(paketZustand(pid), pid).toBe(5);
        expect(paketBuchbar(pid), pid).toBe(true);
        expect(paketZubuchenErlaubt(pid, false), pid).toBe(true);
        expect(PAKETE.find((p) => p.id === pid)?.buchbar, `PAKETE.${pid}`).toBe(true);
        const wEintrag = web.pakete.liste.find((p) => p.id === pid);
        expect(wEintrag, `website.${pid}`).toMatchObject({ stufe: "buchbar", alsPreis: true });
      }

      for (const pid of ZURUECKGESTELLTE_13_Z1) {
        expect(paketZustand(pid), pid).toBe(1);
        expect(paketBuchbar(pid), pid).toBe(false);
        expect(paketZubuchenErlaubt(pid, false), pid).toBe(false);
        expect(PAKETE.some((p) => p.id === pid), `PAKETE ohne Z1 ${pid}`).toBe(false);
        const wEintrag = web.pakete.liste.find((p) => p.id === pid);
        expect(wEintrag, `website.${pid}`).toBeTruthy();
        expect(wEintrag.stufe).not.toBe("buchbar");
        expect(wEintrag.alsPreis).toBe(false);
      }

      /* Serverregel verhindert das Zubuchen von Z1-Paketen im Regelbetrieb; bereits gebuchte Z5-Pakete bleiben */
      const gefiltert = paketeNachServerregel(["sicherheit"], ["sicherheit", "werk_objektschutz", ...ZURUECKGESTELLTE_13_Z1], false);
      expect(gefiltert).toEqual(["sicherheit", "werk_objektschutz"]);

      /* Kündigungsgate im strikten Tarifzugriff */
      const gekuendigt = pruefeTarifZugriff({
        betrieb: {
          id: "m-z5-k",
          tarif: "basis",
          preisversion: PREISVERSION_2027,
          pakete: ["sicherheit"],
          preisgestaltung: {
            paketKuendigungen: {
              sicherheit: { bis: "2027-01", zum: "2027-02", von: "Leitung", datum: "2027-01-10" },
            },
          },
        },
        funktionsNr: "M2",
        stichtag: "2027-02-01",
        durchsetzung: "strikt",
      });
      expect(gekuendigt).toMatchObject({ blockiert: true, status: 403, code: TARIF_FEHLERCODES.PAKET_GEKUENDIGT });
    });
  });

  describe("12.03 / 12.04: Schichtmodell-Pflege, Planwirkung ab 2027-01-01 & Demo1 Fail-Closed-Diagnose", () => {
    it("prüft Schalterformen (=== 'true' vs !== 'aus') und Stichtag-Untergrenze 2027-01-01", () => {
      expect(SCHICHTMODELL_WIRKUNG_FRUEHESTENS).toBe("2027-01-01");

      for (const [name, fn] of [
        ["CENTRIC_SCHICHTMODELL_PFLEGE", schichtmodellPflegeAn],
        ["CENTRIC_IMPORT_AKTIV", importAn],
        ["CENTRIC_IMPORT_PLANMUSTER", planmusterAn],
      ]) {
        delete process.env[name];
        expect(fn(), `${name} unset`).toBe(false);
        process.env[name] = "TRUE";
        expect(fn(), `${name}=TRUE`).toBe(false);
        process.env[name] = "true";
        expect(fn(), `${name}=true`).toBe(true);
      }

      expect(schichtmodellWirkungAn()).toBe(true);
      process.env.CENTRIC_SCHICHTMODELL_WIRKUNG = "aus";
      expect(schichtmodellWirkungAn()).toBe(false);
      delete process.env.CENTRIC_SCHICHTMODELL_WIRKUNG;

      for (const schlecht of [undefined, "", "2026-12-01", "2026-12-31", "2027-01-15", "2027-02-30"]) {
        if (schlecht === undefined) delete process.env.CENTRIC_SCHICHTMODELL_WIRKUNG_AB;
        else process.env.CENTRIC_SCHICHTMODELL_WIRKUNG_AB = schlecht;
        expect(schichtmodellWirkungAb(), String(schlecht)).toBeNull();
        expect(schichtmodellWirkungWirksam(), String(schlecht)).toBe(false);
      }

      process.env.CENTRIC_SCHICHTMODELL_WIRKUNG_AB = "2027-01-01";
      expect(schichtmodellWirkungAb()).toBe("2027-01-01");
      expect(schichtmodellWirkungWirksam()).toBe(true);
    });

    it("reproduziert Demo1 fail-closed: schichtmodellPflege=true, schichtmodellWirkung=true, schichtmodellWirkungAb=null ohne _BETRIEBE-Eintrag", async () => {
      const [jahrHeute, monatHeute] = heuteBerlin().slice(0, 7).split("-").map(Number);
      const wirkungsAb = new Date(Date.UTC(jahrHeute, monatHeute, 1)).toISOString().slice(0, 10);
      process.env.CENTRIC_SCHICHTMODELL_PFLEGE = "true";
      process.env.CENTRIC_SCHICHTMODELL_WIRKUNG_AB = wirkungsAb;
      process.env.CENTRIC_SCHICHTMODELL_WIRKUNG_BETRIEBE = `echt-raum/m-echt=${wirkungsAb}`;

      const demoRaum = "demo-p31-w10";
      const echtRaum = "echt-raum";
      const basisBetrieb = (id) => ({
        id,
        name: `Betrieb ${id}`,
        status: "aktiv",
        tarif: "pro",
        einheiten: [{ id: "e1", name: "Station 1" }],
        dienstarten: [{ id: "F", name: "Früh", start: "06:00", ende: "14:00", pause: 0.5 }],
        personen: [
          {
            id: "lt1",
            vorname: "Lea",
            nachname: "Leitung",
            rolle: "leitung",
            status: "aktiv",
            zugehoerigkeit: [{ ab: "2025-01-01", einheitId: "e1" }],
          },
        ],
        abweichungen: {},
        anfragen: [],
        abwesenheiten: [],
        einstellungen: {},
      });

      /* 1. Pure Sperr-Logik: Demo-Mandant wird weder festgeschrieben noch freigegeben */
      const demoBestand = { version: 9, mandanten: [basisBetrieb("demo-1")] };
      const nachDemo = wirkungsbeginnFestschreiben(demoBestand, demoBestand, {
        wirksam: true,
        stichtag: wirkungsAb,
        heute: "2026-12-25",
        raum: demoRaum,
      });
      expect(nachDemo).toBe(demoBestand);
      expect(nachDemo.mandanten[0][WIRKUNG_AB_FELD]).toBeUndefined();
      expect(nachDemo.mandanten[0][NACHWEIS_FELD]).toBeUndefined();
      expect(wirkungsbeginnServer(nachDemo.mandanten[0], wirkungsAb, { raum: demoRaum })).toBe(false);

      /* 2. Freigegebener Betrieb im passenden Raum wird ab wirkungsAb festgeschrieben */
      expect(schichtmodellWirkungBetriebe().eintraege.size).toBe(1);
      expect(schichtmodellWirkungBetriebStichtag(demoRaum, "demo-1")).toBeNull();
      expect(schichtmodellWirkungBetriebStichtag(echtRaum, "m-echt")).toBe(wirkungsAb);

      const echtBestand = { version: 9, mandanten: [basisBetrieb("m-echt")] };
      const nachEcht = wirkungsbeginnFestschreiben(echtBestand, echtBestand, {
        wirksam: true,
        stichtag: wirkungsAb,
        heute: "2026-12-25",
        raum: echtRaum,
        durch: "P31-W10 Test",
      });
      expect(nachEcht.mandanten[0][WIRKUNG_AB_FELD]).toBe(wirkungsAb);
      expect(nachEcht.mandanten[0][NACHWEIS_FELD]).toBeTruthy();
      expect(wirkungsbeginnServer(nachEcht.mandanten[0], wirkungsAb, { raum: echtRaum })).toBe(wirkungsAb);
      expect(wirkungsbeginnServer(nachEcht.mandanten[0], wirkungsAb, { raum: "fremd-raum" })).toBe(false);

      /* 3. HTTP GET /api/bestand über daten.mjs: Demo1-Symptom exakt reproduziert */
      await B.bestandSchreiben(store, demoRaum, demoBestand, { durch: "P31-W10 Demo" });
      await B.bestandSchreiben(store, echtRaum, echtBestand, { durch: "P31-W10 Echt" });

      const sDemo = await sitzungAnlegen({
        bestand: demoRaum,
        name: "Demo Leitung",
        rolle: "leitung",
        person: "lt1",
        betrieb: 0,
        mandantId: "demo-1",
        demo: true,
      }, 60 * 60 * 1000);
      const resDemo = await http(datenH, "/api/bestand", { token: sDemo.token, raumKontext: true });
      expect(resDemo.status, resDemo.text).toBe(200);
      expect(resDemo.json.schichtmodellPflege).toBe(true);
      expect(resDemo.json.schichtmodellWirkung).toBe(true);
      expect(resDemo.json.schichtmodellWirkungAb).toBeNull();

      const sEcht = await sitzungAnlegen({
        bestand: echtRaum,
        name: "Echt Leitung",
        rolle: "leitung",
        person: "lt1",
        betrieb: 0,
        mandantId: "m-echt",
      }, 60 * 60 * 1000);
      const resEcht = await http(datenH, "/api/bestand", { token: sEcht.token, raumKontext: true });
      expect(resEcht.status, resEcht.text).toBe(200);
      expect(resEcht.json.schichtmodellPflege).toBe(true);
      expect(resEcht.json.schichtmodellWirkung).toBe(true);
      expect(resEcht.json.schichtmodellWirkungAb).toBe(wirkungsAb);
    });
  });

  describe("PB-41: Kalenderumstellung (2027-02-01 Stichtag je Betrieb, Altfeed vs. Neufeed)", () => {
    it("sperrt Altfeeds ab 2027-02-01 nur für Betriebe mit gültigem Stichtag und lässt Neufeeds & fremde Betriebe aktiv", async () => {
      expect(KALENDER_UMSTELLUNG_FRUEHESTENS).toBe("2026-12-25");
      expect(kalenderUmstellungAn()).toBe(true);

      const kalRaum = "kal-p31-w10";
      await B.bestandSchreiben(store, kalRaum, {
        version: 9,
        mandanten: [
          {
            id: "m-kal-a",
            name: "Kalender Betrieb A",
            status: "aktiv",
            einheiten: [{ id: "e1" }],
            dienstarten: [{ id: "F", name: "Früh", start: "06:00", ende: "14:00" }],
            personen: [{ id: "a1", vorname: "Ada", nachname: "Alt", rolle: "mitarbeiter", status: "aktiv", zugehoerigkeit: [{ ab: "2025-01-01", einheitId: "e1" }] }],
            abweichungen: { "a1|2027-02-01": "F" },
            anfragen: [],
            abwesenheiten: [],
          },
          {
            id: "m-kal-b",
            name: "Kalender Betrieb B",
            status: "aktiv",
            einheiten: [{ id: "e1" }],
            dienstarten: [{ id: "F", name: "Früh", start: "06:00", ende: "14:00" }],
            personen: [{ id: "b1", vorname: "Berta", nachname: "Basis", rolle: "mitarbeiter", status: "aktiv", zugehoerigkeit: [{ ab: "2025-01-01", einheitId: "e1" }] }],
            abweichungen: { "b1|2027-02-01": "F" },
            anfragen: [],
            abwesenheiten: [],
          },
        ],
      }, { durch: "P31-W10 Kal" });

      for (const [code, person, betrieb, mandantId] of [
        ["P31K-ALTA-0001", "a1", 0, "m-kal-a"],
        ["P31K-BASI-0002", "b1", 1, "m-kal-b"],
      ]) {
        await K.kontoSchreiben(store, C.ablageSchluessel(code), {
          name: person,
          bestand: kalRaum,
          rolle: "mitarbeiter",
          person,
          betrieb,
          mandantId,
          angelegt: "2026-01-01T00:00:00.000Z",
        });
      }

      const sA = await sitzungAnlegen({
        bestand: kalRaum,
        name: "a1",
        rolle: "mitarbeiter",
        person: "a1",
        betrieb: 0,
        mandantId: "m-kal-a",
        konto: C.ablageSchluessel("P31K-ALTA-0001"),
      }, 60 * 60 * 1000);
      const sB = await sitzungAnlegen({
        bestand: kalRaum,
        name: "b1",
        rolle: "mitarbeiter",
        person: "b1",
        betrieb: 1,
        mandantId: "m-kal-b",
        konto: C.ablageSchluessel("P31K-BASI-0002"),
      }, 60 * 60 * 1000);

      /* Altfeed für a1 erzeugen (herkunft entfernen, wie vor WP-24) */
      const einAltA = await http(kalenderH, "/kalender/einrichten", { methode: "POST", token: sA.token, rumpf: {} });
      expect(einAltA.status, einAltA.text).toBe(200);
      const fKeyAltA = `feed:${sha256(einAltA.json.geheim)}`;
      const eintragAltA = await store.get(fKeyAltA, { type: "json" });
      delete eintragAltA.herkunft;
      await store.setJSON(fKeyAltA, eintragAltA);

      /* Altfeed für b1 erzeugen (Betrieb B ohne Stichtag) */
      const einAltB = await http(kalenderH, "/kalender/einrichten", { methode: "POST", token: sB.token, rumpf: {} });
      expect(einAltB.status, einAltB.text).toBe(200);
      const fKeyAltB = `feed:${sha256(einAltB.json.geheim)}`;
      const eintragAltB = await store.get(fKeyAltB, { type: "json" });
      delete eintragAltB.herkunft;
      await store.setJSON(fKeyAltB, eintragAltB);

      /* Ungültiger / zu früher Eintrag (< 2026-12-25) wird verworfen; gültiger 2027-02-01 für m-kal-a zählt */
      process.env.CENTRIC_KALENDER_UMSTELLUNG_BETRIEBE = [
        `${kalRaum}/m-kal-a=2027-02-01`,
        `${kalRaum}/m-kal-b=2026-12-24`,
      ].join(",");
      const umst = kalenderUmstellungBetriebe();
      expect(umst.zuFrueh).toBe(1);
      expect(kalenderUmstellungStichtag(kalRaum, "m-kal-a")).toBe("2027-02-01");
      expect(kalenderUmstellungStichtag(kalRaum, "m-kal-b")).toBeNull();

      /* Vor Stichtag (2027-01-31): Altfeed liefert 200, Status nennt Stichtag 2027-02-01 & gesperrt: false */
      vi.useFakeTimers({ toFake: ["Date"], now: new Date("2027-01-31T10:00:00Z") });
      const sAVor = await sitzungAnlegen({
        bestand: kalRaum,
        name: "a1",
        rolle: "mitarbeiter",
        person: "a1",
        betrieb: 0,
        mandantId: "m-kal-a",
        konto: C.ablageSchluessel("P31K-ALTA-0001"),
      }, 60 * 60 * 1000);
      expect((await http(kalenderH, `/kalender/feed/${einAltA.json.geheim}.ics`)).status).toBe(200);
      const statusVor = await http(kalenderH, "/kalender/umstellung", { token: sAVor.token });
      expect(statusVor.status, statusVor.text).toBe(200);
      expect(statusVor.json).toMatchObject({
        stichtag: "2027-02-01",
        fruehestens: "2026-12-25",
        gesperrt: false,
        eigeneAltLinks: 1,
      });

      /* Ab Stichtag (2027-02-01): Altfeed von m-kal-a liefert 404, Altfeed von m-kal-b bleibt 200 */
      vi.setSystemTime(new Date("2027-02-01T08:00:00Z"));
      const sAAb = await sitzungAnlegen({
        bestand: kalRaum,
        name: "a1",
        rolle: "mitarbeiter",
        person: "a1",
        betrieb: 0,
        mandantId: "m-kal-a",
        konto: C.ablageSchluessel("P31K-ALTA-0001"),
      }, 60 * 60 * 1000);
      expect((await http(kalenderH, `/kalender/feed/${einAltA.json.geheim}.ics`)).status).toBe(404);
      expect((await http(kalenderH, `/kalender/feed/${einAltB.json.geheim}.ics`)).status).toBe(200);
      const statusAb = await http(kalenderH, "/kalender/umstellung", { token: sAAb.token });
      expect(statusAb.status, statusAb.text).toBe(200);
      expect(statusAb.json).toMatchObject({ stichtag: "2027-02-01", gesperrt: true, eigeneAltLinks: 1 });

      /* Schalter 'aus': Altfeed von m-kal-a liefert wieder 200 (nichts gelöscht) */
      process.env.CENTRIC_KALENDER_UMSTELLUNG = "aus";
      expect(kalenderUmstellungAn()).toBe(false);
      expect((await http(kalenderH, `/kalender/feed/${einAltA.json.geheim}.ics`)).status).toBe(200);

      /* Wechselweg: neuen Feed mit Herkunft erzeugen -> neuer Feed sofort 200, alter Feed widerrufen (404) */
      delete process.env.CENTRIC_KALENDER_UMSTELLUNG;
      const einNeuA = await http(kalenderH, "/kalender/einrichten", { methode: "POST", token: sAAb.token, rumpf: {} });
      expect(einNeuA.status, einNeuA.text).toBe(200);
      expect((await http(kalenderH, `/kalender/feed/${einNeuA.json.geheim}.ics`)).status).toBe(200);
      expect((await http(kalenderH, `/kalender/feed/${einAltA.json.geheim}.ics`)).status).toBe(404);
    });
  });
});
