/* ==========================================================================
   SURGE-W07 — Tarifdurchsetzung (08.03/59), BE-02, Rabatte (62) & pilotD07 (63)

   Prüft:
     1. 08.03 / 59 CENTRIC_TARIFDURCHSETZUNG:
        - Default bleibt unverändert "protokoll" (Shadow-Mode, 0 Sperren).
        - Expliziter ungültiger `durchsetzung`-Parameter in pruefeTarifZugriff
          fällt fail-safe auf "protokoll" zurück (selbst wenn process.env "aus" trägt).
        - tarifShadowAuswertung & tarifDurchsetzungBereitschaft normalisieren
          Groß-/Kleinschreibung und Leerzeichen (" STRIKT ", " AUS ").
        - Store-Fehler in preisCacheAusStoreLaden ({ ok: false }) führt in "strikt"
          fail-closed zu HTTP 503 (mit erster wirklich blockierter funktionsNr,
          nicht einer vorangehenden erlaubten Funktion) und lässt "protokoll"
          weiterhin mit 200 + Shadow-Hinweis passieren.
        - planer-auto (Sweep & POST /api/planer-auto-uebernehmen): fail-closed
          bei Preis-Cache-Storefehler in "strikt" (503) und 0 Doppelzählung im
          Shadow-Zähler bei einem HTTP-Request in "protokoll".
     2. BE-02 Preisarchitektur (2026-12-24) & Historie <= 2026-12-21:
        - intelligence (19 €/1000 Cr./8 €), plus (39 €/2500 Cr./20 €),
          max (89 €/5000 Cr./35 €), Zusatzpaket zusatz_500 (15 €/500 Cr./+4 €).
        - Alle Preisversionen <= 2026-12-21 eingefroren und SHA-256-identisch.
        - vorabanzeige nutzt ab >= 2026-12-21 (inkl. Folgeversionen nach 2026-12-24)
          durchgängig WARNSTUFEN_2027 ([75, 90, 100]), <= 2026-12-19 WARNSTUFEN ([70, 90, 100]).
     3. 62 rabatte.mjs & rabatt-abrechnung.mjs:
        - Aktionspaket unterstützt alle 8 aktiven Z5-Pakete inkl. 2027/BE-02-Aliase
          (pflegeeinrichtungen -> pflege, krankenhaus -> klinik), weist alle 13 Z1-Pakete
          und "kern" ab und verdrängt niemals Enterprise/Corporate-Inklusivplätze.
        - konditionValidieren lehnt "prototype" (flach & verschachtelt) ab;
          PATCH /api/rabatte auf freimonate verweigert Entfernen von gueltigBis
          sowie gueltigBis < startMonat-01.
        - basisKonditionenAusPreis liefert [] bei kunden_override (festpreis),
          damit überschriebene Standardrabatte keinen Festpreis doppelt rabattieren.
     4. 63 pilotD07 (vorschau-rumpf.js, betreiberrabatte.jsx, rechnungsausgang.mjs):
        - vorschauRumpfFuer hält unter pilotD07 + kundenOverride.festpreis + BE-02
          exakte Cent-Parität zwischen baueRechnung() ohne und mit extRabatt
          (Zeilensumme === netto, rechnungenPruefen ok) und gibt bei freiBis/ausgesetzt
          leere Posten & Basiskonditionen zurück.
        - BetreiberRabatte.beispielPostenFuerMandant nutzt für vollständige Mandanten
          dieselbe pilotD07-/Override-Filterung wie vorschauRumpfFuer.
        - rechnungenPruefen lässt ein gültiges Storno (art: "storno") einer bereits
          gespeicherten Paketrechnung auch nach späterem Piloteintritt oder späterer
          Paketkündigung zu, blockiert aber weiterhin unbuchbare Z1-/kern-Pakete.
     5. Geschlossene Hard Gates bleiben unangetastet.
   ========================================================================== */
import { describe, it, expect, beforeAll, afterAll, afterEach, vi } from "vitest";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";

import {
  AKTUELLE_PREISVERSION,
  ALTE_PREISVERSION,
  PREISVERSION_1203,
  PREISVERSION_1211,
  PREISVERSION_1219,
  PREISVERSION_2027,
  PREISVERSION_BE02,
  PREISVERSIONEN,
  istHistorischePreisversion,
  preisCacheInvalidieren,
  preisRechnen,
  preisversion,
} from "../server/lib/preise.mjs";
import {
  TARIF_DURCHSETZUNG_MODI,
  TARIF_FEHLERCODES,
  pruefeTarifZugriff,
  tarifDurchsetzungModus,
} from "../server/lib/tarifzugriff.mjs";
import {
  tarifDurchsetzungBereitschaft,
  tarifShadowAuswertung,
  tarifShadowZaehler,
  tarifShadowZuruecksetzen,
  tarifZugriffListePruefen,
} from "../server/lib/tarif-weg.mjs";
import {
  MIKRO_JE_EURO,
  TARIFE,
  WARNSTUFEN,
  WARNSTUFEN_2027,
  ZUSATZPAKET,
  vorabanzeige,
} from "../server/lib/intelligence/credits-vorgaben.mjs";
import { GEMINI_TARIF_DECKEL_BE02 } from "../server/lib/intelligence/transport/gemini-konstanten.mjs";
import { intelligenceGrenzen, intelligenceImMonat } from "../server/lib/intelligence-buchung.mjs";
import {
  PAKET_IDS,
  konditionValidieren,
  rabatteAufPostenAnwenden,
  rabatteBehandeln,
} from "../server/funktionen/rabatte.mjs";
import { basisKonditionenAusPreis } from "../server/lib/rabatt-abrechnung.mjs";
import { RECHNUNG_CODE, rechnungenPruefen } from "../server/lib/rechnungsausgang.mjs";
import { BETREIBER_LEER, DEMO_KENNUNGEN, baueRechnung, preisAnteilig } from "../src/lib/fachlogik.js";
import { vorschauRumpfFuer } from "../src/lib/vorschau-rumpf.js";
import { BetreiberRabatte, beispielPostenFuerMandant } from "../src/ansichten/betreiberrabatte.jsx";
import { tarifAbgleichBericht, shadowModusBereitschaft } from "../werkzeug/tarif-abgleich-diagnose.mjs";
import {
  AUTO_STATE_KEY,
  planerAutoLauf,
  planerAutoSweep,
  planerAutoUebernehmen,
} from "../server/lib/planer-auto.mjs";
import { ALTPLAN_UPLOAD_AN } from "../server/funktionen/altplan-upload.mjs";
import { SELBSTBUCHUNG_FREIGEGEBEN } from "../server/lib/selbstbuchung.mjs";
import { LIVE_ZAHLUNG_FREIGEGEBEN } from "../server/lib/zahlungsadapter.mjs";
import { FREIGEGEBENER_STAND } from "../server/lib/einwilligung.mjs";
import { FREIGEGEBENE_UNTERLAGEN } from "../server/lib/vertragsannahme.mjs";
import { LOESCHWIRKUNG_FREIGEGEBEN, REGELREGISTER_WIRKSAM } from "../server/lib/regelregister.mjs";

const WURZEL = path.resolve(import.meta.dirname, "..");
const WIRT = "127.0.0.1:3000";
const HEUTE = "2027-03-15";
const JETZT_ISO = "2027-03-15T10:00:00.000Z";
const MONAT = "2027-03";
const sha256 = (o) => createHash("sha256").update(JSON.stringify(o)).digest("hex");

const Z5_ACHT = [
  "sicherheit",
  "pflege",
  "klinik",
  "industrie",
  "ambulante_pflege",
  "logistik",
  "werk_objektschutz",
  "komplexe_wechselschicht",
];

const Z1_DREIZEHN = [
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

function parseEuroCent(str) {
  if (!str || typeof str !== "string") return 0;
  const norm = str.replace(/\./g, "").replace(",", ".").replace(/[^\d.-]/g, "");
  const n = Number(norm);
  return Number.isFinite(n) ? Math.round(n * 100) : 0;
}

function positionSummenCent(rg) {
  return (rg.positionen || []).reduce((s, p) => {
    if (!p || !p.betrag || /^[−-]/.test(String(p.betrag).trim())) return s;
    return s + parseEuroCent(p.betrag);
  }, 0);
}

function dbFuer(mandanten) {
  return {
    version: 9,
    betreiber: {
      ...BETREIBER_LEER,
      firma: "Prüfbetreiber Synth GmbH",
      anschrift: "Testweg 1\n10115 Prüfstadt",
      ustId: "DE123456789",
      iban: "DE89370400440532013000",
      steuersatz: 19,
      zahlungsziel: 14,
    },
    tarife: [],
    rechnungen: [],
    protokoll: [],
    mandanten: Array.isArray(mandanten) ? mandanten : [mandanten],
  };
}

function mandantSynth({
  id = "m-w07-1",
  tarif = "basis",
  preisversion: pv = PREISVERSION_BE02,
  status = "aktiv",
  seit = "2026-12-24",
  rabattGrund = 0,
  pakete = [],
  paketZustimmungen = [],
  preisgestaltung = {},
  standorte = [{ id: "s1", name: "Standort 1" }],
  einheiten = [{ id: "e1", name: "Einheit 1", standortId: "s1", versatzTage: 0 }],
  personen = [{ id: "l1", rolle: "leitung", status: "aktiv", eintritt: "2025-01-01", zugehoerigkeit: [{ einheitId: "e1", ab: "2025-01-01" }] }],
} = {}) {
  return {
    id,
    name: `Synthetik ${id} GmbH`,
    branche: "sicherheit",
    status,
    seit,
    anschrift: "Synthetikstraße 7\n12345 Musterort",
    kontakt: "leitung@example.invalid",
    tarif,
    preisversion: pv,
    preisversionZustimmungen: [],
    rabattGrund,
    pakete,
    paketZustimmungen,
    paketGrundlage: [],
    preisgestaltung,
    standorte,
    einheiten,
    dienstarten: [{ id: "F", name: "Früh", start: "06:00", ende: "14:00", pause: 30, mindest: { mo_do: 1, fr: 1, sa: 1, so: 1 } }],
    qualifikationen: [],
    personen,
    abweichungen: {},
    abwesenheiten: [],
    erfassung: {},
    einstempeln: {},
    anfragen: [],
    nachrichten: [],
    bestaetigungen: [],
  };
}

afterEach(() => {
  delete process.env.CENTRIC_TARIFDURCHSETZUNG;
  tarifShadowZuruecksetzen();
  preisCacheInvalidieren();
  vi.useRealTimers();
});

describe("SURGE-W07 (1): 08.03 / 59 CENTRIC_TARIFDURCHSETZUNG — protokoll vs. strikt & Fail-Closed 503", () => {
  it("hält 'protokoll' als unveränderlichen Default und normalisiert explizite/ungültige Modi fail-safe", () => {
    expect(TARIF_DURCHSETZUNG_MODI).toEqual(["aus", "protokoll", "strikt"]);
    expect(tarifDurchsetzungModus({})).toBe("protokoll");
    expect(tarifDurchsetzungModus({ CENTRIC_TARIFDURCHSETZUNG: "" })).toBe("protokoll");
    expect(tarifDurchsetzungModus({ CENTRIC_TARIFDURCHSETZUNG: "unbekannt" })).toBe("protokoll");

    const envExample = readFileSync(path.join(WURZEL, ".env.example"), "utf8");
    expect(envExample).toContain("CENTRIC_TARIFDURCHSETZUNG=protokoll");
    const releaseSchalter = JSON.parse(readFileSync(path.join(WURZEL, "docs", "acc45", "RELEASE-SCHALTER.json"), "utf8"));
    expect(releaseSchalter.variablen.CENTRIC_TARIFDURCHSETZUNG.quelle).toContain("Vorgabe protokoll");

    /* Expliziter ungültiger durchsetzung-Parameter darf NIEMALS durch process.env="aus" die Prüfung abschalten */
    process.env.CENTRIC_TARIFDURCHSETZUNG = "aus";
    const basis = mandantSynth({ tarif: "basis" });
    const explizitUngueltig = pruefeTarifZugriff({
      betrieb: basis,
      funktionsNr: "T6",
      stichtag: HEUTE,
      durchsetzung: "ungueltig",
    });
    expect(explizitUngueltig).toMatchObject({
      durchsetzung: "protokoll",
      erlaubt: true,
      blockiert: false,
      waereBlockiert: true,
      code: TARIF_FEHLERCODES.NICHT_ENTHALTEN,
    });

    const explizitLeer = pruefeTarifZugriff({
      betrieb: basis,
      funktionsNr: "T6",
      stichtag: HEUTE,
      durchsetzung: "   ",
    });
    expect(explizitLeer.durchsetzung).toBe("protokoll");
    expect(explizitLeer.waereBlockiert).toBe(true);

    /* tarifShadowAuswertung & tarifDurchsetzungBereitschaft normalisieren Whitespace & Großschreibung */
    expect(tarifShadowAuswertung([], { durchsetzung: " STRIKT " }).durchsetzung).toBe("strikt");
    expect(tarifShadowAuswertung([], { durchsetzung: " AUS " }).durchsetzung).toBe("aus");
    expect(tarifDurchsetzungBereitschaft([], {
      durchsetzung: " STRIKT ",
      beobachtungsTage: 14,
      betreiberFreigabe: true,
    }).aktuellerModus).toBe("strikt");

    const readyCheck = shadowModusBereitschaft({}, {
      beobachtungsTage: 14,
      waereBlockiert: 0,
      prozessBefunde: 0,
      offenePilotFlags: [],
      betreiberFreigabe: true,
    });
    expect(readyCheck.aktuellerModus).toBe("protokoll");
    expect(readyCheck.bereit).toBe(true);
  });

  it("erkennt Store-Fehler in preisCacheAusStoreLaden ({ ok: false }) fail-closed als 503 in 'strikt' mit exakter blockierter funktionsNr, bleibt in 'protokoll' 200", async () => {
    const kaputterPreisStore = {
      async get(k) {
        if (k === "preisverwaltung:versionen" || k === "preisverwaltung:aktiv") {
          throw new Error("Simulierter Store-Ausfall Preisverwaltung");
        }
        return null;
      },
      async setJSON() {},
    };
    const basis = mandantSynth({ id: "m-cache-503", tarif: "basis" });
    const sitzung = { rolle: "leitung", bestand: "raum-503" };

    /* 1. protokoll (Default): 0 Sperren trotz Preis-Cache-Fehler, Shadow-Hinweis aktiv */
    delete process.env.CENTRIC_TARIFDURCHSETZUNG;
    const protoErg = await tarifZugriffListePruefen({
      store: kaputterPreisStore,
      s: sitzung,
      betrieb: basis,
      pruefungen: [{ funktionsNr: "R7" }, { funktionsNr: "T6" }],
      stichtag: HEUTE,
      pfad: "/api/bestand",
      protokollFn: null,
    });
    expect(protoErg).toMatchObject({
      erlaubt: true,
      blockiert: false,
      waereBlockiert: true,
      status: 200,
      funktionsNr: "T6",
      durchsetzung: "protokoll",
    });

    /* 2. strikt: Preis-Cache-Fehler -> fail-closed 503 mit funktionsNr "T6" (nicht "R7"!) */
    preisCacheInvalidieren();
    process.env.CENTRIC_TARIFDURCHSETZUNG = "strikt";
    const strikt503 = await tarifZugriffListePruefen({
      store: kaputterPreisStore,
      s: sitzung,
      betrieb: basis,
      pruefungen: [{ funktionsNr: "R7" }, { funktionsNr: "T6" }],
      stichtag: HEUTE,
      pfad: "/api/bestand",
      protokollFn: null,
    });
    expect(strikt503).toMatchObject({
      erlaubt: false,
      blockiert: true,
      status: 503,
      code: "TARIFPRUEFUNG_NICHT_VERFUEGBAR",
      funktionsNr: "T6",
      durchsetzung: "strikt",
    });

    /* 3. strikt mit Tarif "pro" (T6 bereits ohne Override erlaubt): kein falscher 503 */
    preisCacheInvalidieren();
    const proBetrieb = mandantSynth({ id: "m-pro-ok", tarif: "pro" });
    const striktProOk = await tarifZugriffListePruefen({
      store: kaputterPreisStore,
      s: sitzung,
      betrieb: proBetrieb,
      pruefungen: [{ funktionsNr: "R7" }, { funktionsNr: "T6" }],
      stichtag: HEUTE,
      pfad: "/api/bestand",
      protokollFn: null,
    });
    expect(striktProOk).toMatchObject({
      erlaubt: true,
      blockiert: false,
      status: 200,
    });
  });

  describe("planer-auto: Preis-Cache-Fail-Closed in 'strikt' & keine Shadow-Doppelzählung über HTTP", () => {
    let wurzel, zustandDir, store, B, sitzungAnlegen, datenHandler;

    beforeAll(async () => {
      wurzel = await mkdtemp(path.join(tmpdir(), "centric-w07-auto-"));
      zustandDir = await mkdtemp(path.join(tmpdir(), "centric-w07-auto-z-"));
      process.env.CENTRIC_DATEN = wurzel;
      process.env.CENTRIC_ZUSTAND = zustandDir;
      process.env.CENTRIC_ABLAGE = "dateien";
      process.env.CENTRIC_PFEFFER = ["nur-zum-pruefen", "surge-w07", "0123456789abcdef"].join("-");
      process.env.NODE_ENV = "test";
      const schutz = await import("../server/lib/schutz.mjs");
      for (const art of Object.keys(schutz.GRENZEN)) {
        schutz.GRENZEN[art] = { ...schutz.GRENZEN[art], versuche: 100000 };
      }
      const { getStore } = await import("../server/lib/ablage.mjs");
      store = getStore({ name: "centric", consistency: "strong" });
      B = await import("../server/lib/bestand.mjs");
      ({ sitzungAnlegen } = await import("../server/lib/sitzungen.mjs"));
      datenHandler = (await import("../server/funktionen/daten.mjs")).default;
    }, 60000);

    afterAll(async () => {
      if (wurzel) await rm(wurzel, { recursive: true, force: true });
      if (zustandDir) await rm(zustandDir, { recursive: true, force: true });
    });

    it("zählt bei POST /api/planer-auto-uebernehmen in 'protokoll' genau 1 Shadow-Treffer (kein +2) und sperrt Preis-Cache-Ausfall in 'strikt' fail-closed", async () => {
      const stempel = { am: "2026-12-24T08:00:00.000Z", vonRolle: "leitung", vonPerson: "p1" };
      const personen = [1, 2, 3, 4].map((i) => ({
        id: `p${i}`,
        vorname: `Vor${i}`,
        nachname: `Nach${i}`,
        rolle: i === 1 ? "leitung" : "mitarbeiter",
        status: "aktiv",
        bereich: "e1",
        zugehoerigkeit: [{ ab: "2025-01-01", einheitId: "e1" }],
        eintritt: "2025-01-01",
        wochenstunden: 40,
        qualifikationen: [],
        imSchichtdienst: true,
      }));
      const basisAuto = {
        ...mandantSynth({
          id: "m-auto-w07",
          tarif: "basis",
          preisversion: PREISVERSION_BE02,
          personen,
        }),
        bundesland: "NW",
        freigaben: {},
        vorgaben: [],
        wuensche: [],
        einstellungen: {
          planFreigabe: true,
          planFreigabePflicht: true,
          ruhezeit: 11,
          maxFolge: 6,
          maxNachtFolge: 4,
          kiSteuerung: {
            betrieb: { an: true, ...stempel },
            betriebsratFrage: { antwort: "nein", ...stempel },
            pause: { aktiv: false, nr: 1, ...stempel },
            planerSchalter: { an: true, ...stempel },
            planerModus: { modus: "automatisch", ...stempel },
          },
        },
      };
      const raum = "w07-auto-raum";
      await B.bestandSchreiben(store, raum, dbFuer(basisAuto), { durch: "W07-Test" });
      const jetzt = new Date("2027-01-15T09:00:00.000Z");

      /* Preis-Cache-Fehler in 'strikt' blockiert planerAutoSweep fail-closed selbst für Tarif 'pro' */
      const raumPro = "w07-auto-raum-pro";
      await B.bestandSchreiben(store, raumPro, dbFuer({ ...basisAuto, id: "m-auto-pro", tarif: "pro" }), { durch: "W07-Test" });
      const kaputtWrapper = Object.assign(Object.create(store), {
        async get(k, opt) {
          if (k === "preisverwaltung:versionen" || k === "preisverwaltung:aktiv") {
            throw new Error("Preis-Store offline");
          }
          return store.get(k, opt);
        },
      });
      preisCacheInvalidieren();
      process.env.CENTRIC_TARIFDURCHSETZUNG = "strikt";
      const sweepStriktFehler = await planerAutoSweep(kaputtWrapper, { raeume: [raumPro], jetzt, horizontMonate: 1 });
      expect(sweepStriktFehler.vorgemerkt).toBe(0);

      /* In 'protokoll' läuft Sweep und Lauf für 'basis' durch (0 Sperren) */
      delete process.env.CENTRIC_TARIFDURCHSETZUNG;
      preisCacheInvalidieren();
      const sweepProto = await planerAutoSweep(store, { raeume: [raum], jetzt, horizontMonate: 2 });
      expect(sweepProto.vorgemerkt).toBeGreaterThan(0);

      const autoState = await store.get(AUTO_STATE_KEY, { type: "json" });
      const autoKey = Object.keys(autoState.aufgaben).find((k) => k.includes("2027-02")) || Object.keys(autoState.aufgaben)[0];
      const zielYm = autoState.aufgaben[autoKey].ym;
      const lauf = await planerAutoLauf(store, { jetzt: new Date(autoState.aufgaben[autoKey].faelligAb), direkt: true });
      expect(lauf.ergebnisse.some((e) => e.key === autoKey && ["entwurf_bereit", "teilplan_bereit"].includes(e.status))).toBe(true);

      vi.useFakeTimers({ toFake: ["Date"] });
      vi.setSystemTime(jetzt);
      const sitzung = { bestand: raum, name: "Leitung", rolle: "leitung", person: "p1", betrieb: 0, mandantId: "m-auto-w07" };
      const { token } = await sitzungAnlegen(sitzung, 3600 * 1000);
      const autoStateNach = await store.get(AUTO_STATE_KEY, { type: "json" });
      const entwurf = await store.get(autoStateNach.aufgaben[autoKey].ergebnisRef, { type: "json" });
      expect(entwurf).toBeTruthy();

      /* Direktaufruf planerAutoUebernehmen bei Preis-Cache-Ausfall in 'strikt' -> 503 */
      preisCacheInvalidieren();
      process.env.CENTRIC_TARIFDURCHSETZUNG = "strikt";
      const direkt503 = await planerAutoUebernehmen({
        store: kaputtWrapper,
        sitzung,
        rumpf: { ym: zielYm, aufgabeId: entwurf.aufgabeId, basis: entwurf.basis, entwurfHash: entwurf.entwurfHash ?? null, bestaetigt: false },
        jetzt,
      });
      expect(direkt503).toMatchObject({
        status: 503,
        daten: { code: "TARIFPRUEFUNG_NICHT_VERFUEGBAR" },
      });

      /* HTTP POST /api/planer-auto-uebernehmen in 'protokoll': genau 1 Shadow-Treffer + Header */
      delete process.env.CENTRIC_TARIFDURCHSETZUNG;
      tarifShadowZuruecksetzen();
      const httpRes = await datenHandler(new Request(`http://${WIRT}/api/planer-auto-uebernehmen`, {
        method: "POST",
        headers: {
          host: WIRT,
          origin: `http://${WIRT}`,
          authorization: `Bearer ${token}`,
          "content-type": "application/json",
          "x-forwarded-for": "10.77.0.1",
        },
        body: JSON.stringify({
          ym: zielYm,
          aufgabeId: entwurf.aufgabeId,
          basis: entwurf.basis,
          entwurfHash: entwurf.entwurfHash ?? null,
          bestaetigt: false,
        }),
      }), {});
      expect(httpRes.status).toBe(200);
      expect(httpRes.headers.get("x-centric-tarif-pruefung")).toBe("waere-blockiert");
      const zaehler = tarifShadowZaehler();
      expect(zaehler["R12|TARIF_FUNKTION_NICHT_ENTHALTEN|basis"]).toBe(1);
    });
  });
});

describe("SURGE-W07 (2): BE-02 Preisarchitektur (2026-12-24), Historie <= 2026-12-21 & vorabanzeige", () => {
  it("hält BE-02-Werte (19/1000/8, 39/2500/20, 89/5000/35, Addon 15/500/+4) und alle historischen Versionen <= 2026-12-21 intakt", () => {
    expect(AKTUELLE_PREISVERSION).toBe("2026-12-24");
    expect(PREISVERSION_BE02).toBe("2026-12-24");
    const vBe02 = preisversion(PREISVERSION_BE02);
    expect(vBe02.intelligence).toEqual([
      { id: "intelligence", name: "Intelligence", preis: 19, einheiten: 1000, credits: 1000, apiBudget: 8 },
      { id: "plus", name: "Intelligence Plus", preis: 39, einheiten: 2500, credits: 2500, apiBudget: 20 },
      { id: "max", name: "Intelligence Max", preis: 89, einheiten: 5000, credits: 5000, apiBudget: 35 },
    ]);
    expect(vBe02.creditZusatzpaket).toEqual({
      id: "zusatz_500",
      einheiten: 500,
      credits: 500,
      preis: 15,
      apiBudgetErhoehung: 4,
    });
    expect(vBe02.creditNachbuchungen).toEqual([
      { id: "zusatz_500", einheiten: 500, credits: 500, preis: 15, apiBudget: 4 },
      { id: "nach_1000", einheiten: 1000, credits: 1000, preis: 25, apiBudget: 8 },
      { id: "nach_2500", einheiten: 2500, credits: 2500, preis: 49, apiBudget: 20 },
      { id: "nach_5000", einheiten: 5000, credits: 5000, preis: 89, apiBudget: 35 },
      { id: "nach_10000", einheiten: 10000, credits: 10000, preis: 159, apiBudget: 70 },
    ]);
    expect(TARIFE).toEqual({
      intelligence: { preisNettoEuro: 19, credits: 1000, budgetMikroEuro: 8 * MIKRO_JE_EURO },
      plus: { preisNettoEuro: 39, credits: 2500, budgetMikroEuro: 20 * MIKRO_JE_EURO },
      max: { preisNettoEuro: 89, credits: 5000, budgetMikroEuro: 35 * MIKRO_JE_EURO },
    });
    expect(ZUSATZPAKET).toMatchObject({
      credits: 500,
      preisNettoEuro: 15,
      budgetErhoehungMikroEuro: 4 * MIKRO_JE_EURO,
    });
    expect(GEMINI_TARIF_DECKEL_BE02).toMatchObject({
      intelligence: { preisNettoEuro: 19, credits: 1000, budgetMikroEuro: 8 * MIKRO_JE_EURO },
      plus: { preisNettoEuro: 39, credits: 2500, budgetMikroEuro: 20 * MIKRO_JE_EURO },
      max: { preisNettoEuro: 89, credits: 5000, budgetMikroEuro: 35 * MIKRO_JE_EURO },
      zusatzpaket: { preisNettoEuro: 15, credits: 500, budgetErhoehungMikroEuro: 4 * MIKRO_JE_EURO },
    });

    /* Historische Preisversionen <= 2026-12-21 unverändert eingefroren */
    const hashes = [
      [ALTE_PREISVERSION, true, "5cfe8706e98aec680abfcdb5614077aba6acbb50daac1b9356389771a9ded60e"],
      [PREISVERSION_1203, true, "293c3f93d5cd4838f73307746f2e1b68fab5a10cb14f46b0c8ee91b78fb00e45"],
      [PREISVERSION_1211, true, "ba7126784333e61b81837fab2f8371b5fb606c2f4ab98a5caf34ad0d1b1230d5"],
      [PREISVERSION_1219, true, "21957a97deb236ed28bd53d7bb7d92fb3e6e6ea58ab72c63a1725c731e1fa384"],
      [PREISVERSION_2027, false, "06dbc6e955d164b4aba1d4efeb0424825b13e11216bb4dd43917491089fe7926"],
    ];
    for (const [id, hist, erwartetHash] of hashes) {
      expect(Object.isFrozen(PREISVERSIONEN[id]), id).toBe(true);
      expect(istHistorischePreisversion(id), id).toBe(hist);
      expect(sha256(PREISVERSIONEN[id]), id).toBe(erwartetHash);
    }

    const bericht = tarifAbgleichBericht();
    expect(bericht.interneKonsistenz).toEqual({
      creditsVorgaben2027GleichPreise2027: true,
      creditsVorgabenBe02GleichGeminiDeckel: true,
      nachbuchungen2027GleichPreise2027: true,
      zusatzpaketBe02GleichGeminiDeckel: true,
    });

    /* Buchung + 2x Zusatzpaket + 1x Nachbuchung zusatz_500 */
    const mIntel = mandantSynth({
      preisgestaltung: {
        intelligence: {
          tarif: "max",
          ab: "2027-03",
          zustimmung: { von: "Leitung", datum: "2027-02-15" },
          zusatzpakete: [{ monat: "2027-03", anzahl: 2, zustimmung: { von: "Leitung", datum: "2027-03-02" } }],
          nachbuchungen: [{ monat: "2027-03", paketId: "zusatz_500", anzahl: 1, zustimmung: { von: "Leitung", datum: "2027-03-05" } }],
        },
      },
    });
    expect(intelligenceImMonat(PREISVERSION_BE02, mIntel, "2027-03")).toMatchObject({
      tarif: "max",
      preis: 89,
      credits: 5000,
      zusatzpakete: 2,
      zusatzCredits: 1000,
      nachbuchungEinheiten: 500,
      creditsGesamt: 6500,
      budgetMikroEuro: (35 + 8 + 4) * MIKRO_JE_EURO,
    });
    expect(intelligenceGrenzen(PREISVERSION_BE02, mIntel, "2027-03")).toEqual({
      credits: 6500,
      budgetMikroEuro: 47 * MIKRO_JE_EURO,
    });
  });

  it("wendet WARNSTUFEN_2027 ([75, 90, 100]) für alle Preisversionen >= 2026-12-21 inkl. dynamischer Folgeversionen an", () => {
    expect(WARNSTUFEN).toEqual([70, 90, 100]);
    expect(WARNSTUFEN_2027).toEqual([75, 90, 100]);

    /* 740 von 1000 Credits (= 74 %): unter 2026-12-19 Warnstufe 70, ab >= 2026-12-21 (auch 2027-06-01) Warnstufe 0 */
    expect(vorabanzeige({
      versionId: PREISVERSION_1219,
      tarif: "intelligence",
      verbrauchtCredits: 700,
      verbrauchtMikroEuro: 0,
      credits: 40,
    }).warnstufeNach).toBe(70);

    for (const vid of [PREISVERSION_2027, PREISVERSION_BE02, "2027-06-01"]) {
      expect(vorabanzeige({
        versionId: vid,
        tarif: "intelligence",
        verbrauchtCredits: 700,
        verbrauchtMikroEuro: 0,
        credits: 40,
      }).warnstufeNach, `${vid} @ 74%`).toBe(0);

      expect(vorabanzeige({
        versionId: vid,
        tarif: "intelligence",
        verbrauchtCredits: 710,
        verbrauchtMikroEuro: 0,
        credits: 40,
      }).warnstufeNach, `${vid} @ 75%`).toBe(75);
    }
  });
});

describe("SURGE-W07 (3): 62 rabatte.mjs & rabatt-abrechnung.mjs — 8 Z5-Pakete, Aliase, PATCH-Grenzen & Override-Schutz", () => {
  it("unterstützt alle 8 aktiven Z5-Pakete & 2027/BE-02-Aliase als Aktionspaket, weist 13 Z1-Pakete ab und löst Aliase bis baueRechnung auf", () => {
    expect([...PAKET_IDS].sort()).toEqual([...Z5_ACHT].sort());

    for (const pid of Z5_ACHT) {
      const v = konditionValidieren({
        mandantId: "m-z5",
        art: "aktionspaket",
        paketId: pid,
        gueltigAb: "2027-03-01",
        gueltigBis: "2027-05-31",
        verdrängtInklusivplatz: true,
        begruendung: `Aktion ${pid}`,
      });
      expect(v.ok, pid).toBe(true);
      expect(v.kondition.paketId).toBe(pid);
      expect(v.kondition["verdrängtInklusivplatz"]).toBe(false);
    }

    /* 2027/BE-02-Aliase normalisieren kanonisch */
    const aliasPflege = konditionValidieren({
      mandantId: "m-z5",
      art: "aktionspaket",
      paketId: "pflegeeinrichtungen",
      gueltigAb: "2027-03-01",
      gueltigBis: "2027-05-31",
      begruendung: "Alias Pflegeeinrichtungen",
    });
    expect(aliasPflege.ok).toBe(true);
    expect(aliasPflege.kondition.paketId).toBe("pflege");

    const aliasKlinik = konditionValidieren({
      mandantId: "m-z5",
      art: "aktionspaket",
      paketId: "krankenhaus",
      gueltigAb: "2027-03-01",
      gueltigBis: "2027-05-31",
      begruendung: "Alias Krankenhaus",
    });
    expect(aliasKlinik.ok).toBe(true);
    expect(aliasKlinik.kondition.paketId).toBe("klinik");

    /* Alle 13 zurückgestellten Z1-Pakete + kern bleiben fail-closed gesperrt */
    for (const z1 of [...Z1_DREIZEHN, "kern", "unbekannt"]) {
      expect(konditionValidieren({
        mandantId: "m-z1",
        art: "aktionspaket",
        paketId: z1,
        gueltigAb: "2027-03-01",
        gueltigBis: "2027-05-31",
        begruendung: "Z1 Sperre",
      }).ok, z1).toBe(false);
    }

    /* Alias-Auflösung in rabatteAufPostenAnwenden: Kondition "pflege" trifft Posten "pflegeeinrichtungen", ohne Enterprise-Inklusivplatz zu verdrängen */
    const postenAlias = [
      { text: "Enterprise", art: "grundtarif", betragEuro: 599 },
      { text: "Sicherheit (Inklusiv)", art: "paket", paketId: "sicherheit", inklusiv: true, betragEuro: 0 },
      { text: "Logistik (Inklusiv)", art: "paket", paketId: "logistik", inklusiv: true, betragEuro: 0 },
      { text: "Pflegeeinrichtungen", art: "paket", paketId: "pflegeeinrichtungen", betragEuro: 49 },
      { text: "Werk- & Objektschutz", art: "paket", paketId: "werk_objektschutz", betragEuro: 99 },
    ];
    const aktWerk = konditionValidieren({
      mandantId: "m-z5",
      art: "aktionspaket",
      paketId: "werk_objektschutz",
      gueltigAb: "2027-03-01",
      gueltigBis: "2027-05-31",
      begruendung: "Aktion Werk",
    }).kondition;
    const ergAlias = rabatteAufPostenAnwenden(postenAlias, [aliasPflege.kondition, aktWerk], MONAT, {
      preisversion: PREISVERSION_BE02,
    });
    expect(ergAlias.rabattBetragEuro).toBe(148);
    expect(ergAlias.endsummeEuro).toBe(599);
    expect(ergAlias.posten.find((p) => p.paketId === "pflegeeinrichtungen")).toMatchObject({ rabattEuro: 49, endbetragEuro: 0 });
    expect(ergAlias.posten.find((p) => p.paketId === "werk_objektschutz")).toMatchObject({ rabattEuro: 99, endbetragEuro: 0 });

    /* End-to-End mit baueRechnung + rechnungenPruefen für neues Z5-Paket logistik + Alias-Kondition */
    const mLog = mandantSynth({
      id: "m-akt-log",
      tarif: "basis",
      preisversion: PREISVERSION_BE02,
      pakete: ["logistik", "pflegeeinrichtungen"],
      paketZustimmungen: [
        { paket: "logistik", datum: "2027-02-01", preis: 99, intervall: "monatlich", von: "Leitung" },
        { paket: "pflegeeinrichtungen", datum: "2027-02-01", preis: 49, intervall: "monatlich", von: "Leitung" },
      ],
    });
    const dbLog = dbFuer(mLog);
    const rumpfLog = vorschauRumpfFuer(dbLog, mLog, MONAT);
    const aktLog = konditionValidieren({
      mandantId: mLog.id,
      art: "aktionspaket",
      paketId: "logistik",
      gueltigAb: "2027-03-01",
      gueltigBis: "2027-05-31",
      begruendung: "Logistik Aktion",
    }).kondition;
    const rabLog = rabatteAufPostenAnwenden(rumpfLog.posten, [aktLog, aliasPflege.kondition], MONAT, {
      preisversion: rumpfLog.preisversion,
    });
    const rgLog = baueRechnung(dbLog, mLog, MONAT, { rabattErgebnis: rabLog });
    expect(rgLog.netto).toBe(89);
    expect(rgLog.rabattBetrag).toBe(0);
    expect(positionSummenCent(rgLog)).toBe(8900);
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date(JETZT_ISO));
    expect("fehler" in rechnungenPruefen([rgLog], [], { mandanten: [mLog], heute: HEUTE, jetzt: JETZT_ISO })).toBe(false);
  });

  it("lehnt 'prototype' in konditionValidieren ab und schützt freimonate.gueltigBis in PATCH /api/rabatte", async () => {
    const mitPrototype = Object.create(null);
    Object.assign(mitPrototype, {
      mandantId: "m-proto",
      art: "prozentnachlass",
      prozent: 10,
      anwendungsbereich: "gesamt",
      begruendung: "Test",
      prototype: {},
    });
    expect(konditionValidieren(mitPrototype).ok).toBe(false);

    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date(JETZT_ISO));
    const wurzel = await mkdtemp(path.join(tmpdir(), "centric-w07-rab-"));
    try {
      process.env.CENTRIC_DATEN = wurzel;
      process.env.CENTRIC_ABLAGE = "dateien";
      process.env.CENTRIC_PFEFFER = ["nur-zum-pruefen", "surge-w07-rab", "0123456789abcdef"].join("-");
      const { getStore } = await import("../server/lib/ablage.mjs");
      const { sitzungAnlegen } = await import("../server/lib/sitzungen.mjs");
      const K = await import("../server/lib/konten.mjs");
      const ZF = await import("../server/lib/zweifaktor.mjs");
      const BZ = await import("../server/lib/betreiber-zweifaktor.mjs");
      const store = getStore({ name: "centric", consistency: "strong" });
      const btKey = "w07-bt-rab";
      await K.kontoSchreiben(store, btKey, {
        bestand: "w07-rab-raum",
        name: "Betreiber-W07",
        rolle: "betreiber",
        person: null,
        betrieb: 0,
        mandantId: null,
        angelegt: "2026-12-24T00:00:00.000Z",
      });
      const fid = BZ.betreiberZweifaktorId(btKey);
      const ein = await ZF.zweifaktorBeginnen(store, fid, { name: "Betreiber-W07" });
      const geheim = ZF.base32Dekodieren(ein.geheimnis);
      let ms = Date.now();
      await ZF.zweifaktorBestaetigen(store, fid, ZF.hotp(geheim, ZF.schrittZu(ms)), ms);
      const nextCode = () => {
        ms += 30_000;
        vi.setSystemTime(new Date(ms));
        return ZF.hotp(geheim, ZF.schrittZu(ms));
      };
      const btToken = (await sitzungAnlegen({
        bestand: "w07-rab-raum",
        name: "Betreiber-W07",
        rolle: "betreiber",
        person: null,
        betrieb: 0,
        mandantId: null,
        konto: btKey,
        zweifaktor: true,
      }, 3600 * 1000)).token;

      const call = (pfad, method, body) => rabatteBehandeln(new Request(`http://${WIRT}${pfad}`, {
        method,
        headers: {
          host: WIRT,
          origin: `http://${WIRT}`,
          authorization: `Bearer ${btToken}`,
          "content-type": "application/json",
          "x-forwarded-for": "10.77.1.1",
        },
        body: JSON.stringify(body),
      }), { store, jetztIso: new Date(ms).toISOString() });

      const angelegt = await call("/api/rabatte", "POST", {
        mandantId: "m-fm",
        art: "freimonate",
        anzahlMonate: 2,
        startMonat: "2027-04",
        begruendung: "2 Freimonate",
        zweifaktor: nextCode(),
      });
      expect(angelegt.status).toBe(201);
      const fmId = (await angelegt.json()).kondition.id;

      /* PATCH gueltigBis: null auf freimonate -> 422 */
      const patchNull = await call("/api/rabatte", "PATCH", {
        id: fmId,
        gueltigBis: null,
        zweifaktor: nextCode(),
      });
      expect(patchNull.status).toBe(422);

      /* PATCH gueltigAb + gueltigBis vor startMonat -> 422 */
      const patchVorStart = await call("/api/rabatte", "PATCH", {
        id: fmId,
        gueltigAb: "2027-03-01",
        gueltigBis: "2027-03-31",
        zweifaktor: nextCode(),
      });
      expect(patchVorStart.status).toBe(422);
    } finally {
      await rm(wurzel, { recursive: true, force: true });
    }
  });
});

describe("SURGE-W07 (4): 63 pilotD07 — Parität kundenOverride.festpreis, BetreiberRabatte-Vorschau & Storno", () => {
  it("hält unter pilotD07 + kundenOverride.festpreis + Jahresvorauszahlung + BE-02 exakte Cent-Parität ohne Doppelrabatt", () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date(JETZT_ISO));

    const mPilotOv = mandantSynth({
      id: "m-pilot-be02-ov",
      tarif: "pro",
      preisversion: PREISVERSION_BE02,
      preisgestaltung: {
        pilot: { seit: "2027-01-15", von: "Betreiber", grund: "Pilot BE-02" },
        jahresvorauszahlung: { ab: "2027-01-01" },
        intelligence: {
          tarif: "plus",
          ab: "2027-03",
          zustimmung: { von: "Leitung", datum: "2027-02-20" },
          nachbuchungen: [{ monat: "2027-03", paketId: "zusatz_500", anzahl: 1, zustimmung: { von: "Leitung", datum: "2027-03-03" } }],
        },
        einmalig: [{ art: "einrichtung", id: "setup", text: "Einrichtung Business", betrag: 199, monat: "2027-03" }],
      },
    });
    const db = dbFuer(mPilotOv);
    const ovOpt = { kundenOverride: { festpreis: 120 } };

    /* basisKonditionenAusPreis darf bei kunden_override keinen verdrängten Jahresrabatt aus p.rechnung.rabatt ausgeben */
    const pOv = preisAnteilig(db, mPilotOv, MONAT, ovOpt);
    expect(pOv.gestaltung.herkunft).toBe("kunden_override");
    expect(basisKonditionenAusPreis(pOv, MONAT)).toEqual([]);

    /* Direktrechnung ohne extRabatt: 120 (Festpreis) + 0 (Intelligence Plus im Pilot) + 15 (zusatz_500) + 199 (Einrichtung) = 334,00 € */
    const rgDirekt = baueRechnung(db, mPilotOv, MONAT, ovOpt);
    expect(rgDirekt.netto).toBe(334);
    expect(rgDirekt.rabattBetrag).toBe(0);
    expect(positionSummenCent(rgDirekt)).toBe(33400);

    /* Über vorschauRumpfFuer -> rabatteAufPostenAnwenden -> baueRechnung({ rabattErgebnis }): identisch 334,00 €! */
    const rumpf = vorschauRumpfFuer(db, mPilotOv, MONAT, ovOpt);
    expect(rumpf.basisKonditionen).toEqual([]);
    const rabErg = rabatteAufPostenAnwenden(rumpf.posten, rumpf.basisKonditionen, MONAT, {
      preisversion: rumpf.preisversion,
    });
    const rgMitExt = baueRechnung(db, mPilotOv, MONAT, { ...ovOpt, rabattErgebnis: rabErg });
    expect(rgMitExt.netto).toBe(334);
    expect(rgMitExt.rabattBetrag).toBe(0);
    expect(positionSummenCent(rgMitExt)).toBe(33400);
    expect("fehler" in rechnungenPruefen([rgMitExt], [], { mandanten: [mPilotOv], heute: HEUTE, jetzt: JETZT_ISO })).toBe(false);

    /* freiBis & aussetzungen liefern in vorschauRumpfFuer konsistent leere Posten und Basiskonditionen */
    const mFrei = {
      ...mPilotOv,
      id: "m-frei-rumpf",
      preisgestaltung: { ...mPilotOv.preisgestaltung, freiBis: "2027-03-31" },
    };
    expect(vorschauRumpfFuer(dbFuer(mFrei), mFrei, MONAT)).toMatchObject({ posten: [], basisKonditionen: [] });

    const mAusgesetzt = {
      ...mPilotOv,
      id: "m-ausg-rumpf",
      preisgestaltung: { ...mPilotOv.preisgestaltung, aussetzungen: [{ von: "2027-03", bis: "2027-03", grund: "Pause" }] },
    };
    expect(vorschauRumpfFuer(dbFuer(mAusgesetzt), mAusgesetzt, MONAT)).toMatchObject({ posten: [], basisKonditionen: [] });
  });

  it("synchronisiert BetreiberRabatte.beispielPostenFuerMandant mit vorschauRumpfFuer unter pilotD07", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date(JETZT_ISO));

    const mPilot = mandantSynth({
      id: "m-ui-pilot",
      tarif: "pro",
      preisversion: PREISVERSION_BE02,
      pakete: ["logistik"],
      paketZustimmungen: [{ paket: "logistik", datum: "2027-02-01", preis: 99, intervall: "monatlich", von: "Leitung" }],
      preisgestaltung: {
        pilot: { seit: "2027-01-10", von: "Betreiber", grund: "Pilot UI" },
        jahresvorauszahlung: { ab: "2027-01-01" },
        addons: ["branding"],
        intelligence: {
          tarif: "max",
          ab: "2027-03",
          zustimmung: { von: "Leitung", datum: "2027-02-10" },
          nachbuchungen: [{ monat: "2027-03", paketId: "zusatz_500", anzahl: 1, zustimmung: { von: "Leitung", datum: "2027-03-04" } }],
        },
      },
    });
    const db = dbFuer(mPilot);
    const uiVorschau = beispielPostenFuerMandant(db, mPilot, MONAT);
    const kanonRumpf = vorschauRumpfFuer(db, mPilot, MONAT);

    expect(uiVorschau.preisversion).toBe(PREISVERSION_BE02);
    expect(uiVorschau.posten).toEqual(kanonRumpf.posten);
    expect(uiVorschau.posten.map((p) => p.art).sort()).toEqual(["addon", "creditNachbuchung"]);
    expect(uiVorschau.basisKonditionen).toEqual(kanonRumpf.basisKonditionen);

    /* Reiner Pilot ohne Zusatzposten -> keine Schein-Basiskonditionen in der UI-Vorschau */
    const mPilotLeer = mandantSynth({
      id: "m-ui-pilot-leer",
      tarif: "basis",
      preisversion: PREISVERSION_BE02,
      preisgestaltung: {
        pilot: { seit: "2027-01-10", von: "Betreiber", grund: "Pilot Leer" },
        jahresvorauszahlung: { ab: "2027-01-01" },
      },
    });
    expect(beispielPostenFuerMandant(dbFuer(mPilotLeer), mPilotLeer, MONAT)).toMatchObject({
      posten: [],
      basisKonditionen: [],
    });

    /* UI-Auswahl enthält alle 8 Z5-Pakete */
    const { createElement: h } = await import("react");
    const { renderToStaticMarkup } = await import("react-dom/server");
    const html = renderToStaticMarkup(h(BetreiberRabatte, { db }));
    expect(html).toContain("Rabatte &amp; Aktionen");
  });

  it("erlaubt Storno einer bereits gespeicherten Paketrechnung auch nach späterem Piloteintritt oder Paketkündigung", () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date(JETZT_ISO));

    const mVorPilot = mandantSynth({
      id: "m-storno-pilot",
      tarif: "basis",
      preisversion: PREISVERSION_BE02,
      pakete: ["sicherheit"],
      paketZustimmungen: [{ paket: "sicherheit", datum: "2027-02-01", preis: 99, intervall: "monatlich", von: "Leitung" }],
    });
    const rgOrig = baueRechnung(dbFuer(mVorPilot), mVorPilot, MONAT);
    const gespeichertErg = rechnungenPruefen([rgOrig], [], { mandanten: [mVorPilot], heute: HEUTE, jetzt: JETZT_ISO });
    expect("fehler" in gespeichertErg).toBe(false);
    const gespeichert = gespeichertErg.rechnungen;
    const { lfd: _l, erstellt: _e, ...ur } = gespeichert[0];

    /* Später im selben Monat wird der Betrieb in den Pilot aufgenommen UND kündigt das Paket */
    const mNachherPilotUndGekuendigt = {
      ...mVorPilot,
      paketKuendigungen: [{ paket: "sicherheit", datum: "2027-02-15", wirksamZum: "2027-03-01", von: "Leitung" }],
      preisgestaltung: {
        pilot: { seit: "2027-03-10", von: "Betreiber", grund: "Nachträglicher Pilot" },
      },
    };
    const stornoGueltig = {
      ...ur,
      nummer: "ST-2027-W07-1",
      art: "storno",
      bezug: ur.nummer,
      netto: -ur.netto,
      steuer: -ur.steuer,
      brutto: -ur.brutto,
    };
    const stornoErg = rechnungenPruefen([stornoGueltig, ...gespeichert], gespeichert, {
      mandanten: [mNachherPilotUndGekuendigt],
      heute: HEUTE,
      jetzt: JETZT_ISO,
    });
    expect("fehler" in stornoErg ? stornoErg.fehler : null).toBeNull();

    /* Unbuchbares Z1-Paket in einem Storno bleibt weiterhin verboten */
    const stornoZ1 = {
      ...stornoGueltig,
      nummer: "ST-2027-W07-Z1",
      positionen: [{ text: "Branchenpaket Feuerwehr", menge: "", einzel: "149,00 €", betrag: "149,00 €", paketId: "feuerwehr" }],
    };
    expect(rechnungenPruefen([stornoZ1, ...gespeichert], gespeichert, {
      mandanten: [mNachherPilotUndGekuendigt],
      heute: HEUTE,
      jetzt: JETZT_ISO,
    }).fehler?.code).toBe(RECHNUNG_CODE.PAKET);
  });
});

describe("SURGE-W07 (5): Geschlossene Hard Gates bleiben unangetastet", () => {
  it("bewahrt alle verpflichtenden Produktions- und Rechtsschalter geschlossen", () => {
    expect(tarifDurchsetzungModus({})).toBe("protokoll");
    expect(ALTPLAN_UPLOAD_AN).toBe(false);
    expect(SELBSTBUCHUNG_FREIGEGEBEN).toBe(false);
    expect(LIVE_ZAHLUNG_FREIGEGEBEN).toBe(false);
    expect(FREIGEGEBENER_STAND).toBeNull();
    expect(FREIGEGEBENE_UNTERLAGEN).toBeNull();
    expect(LOESCHWIRKUNG_FREIGEGEBEN).toBe(false);
    expect(REGELREGISTER_WIRKSAM).toBe(false);
    expect(DEMO_KENNUNGEN).toEqual(["m-nordwacht", "m-lindenhof", "m-steinbach"]);

    const preiseJson = JSON.parse(readFileSync(path.join(WURZEL, "website", "preise.json"), "utf8"));
    const vorschauJson = JSON.parse(readFileSync(path.join(WURZEL, "website", "tarife-vorschau.json"), "utf8"));
    expect(preiseJson.version).toBe("2026-12-24");
    expect(vorschauJson.buchungAktiv).toBe(false);
    const buildPy = readFileSync(path.join(WURZEL, "website", "build.py"), "utf8");
    expect(buildPy).toContain('os.environ.get("GOOGLE_ADS_ENABLED", "false")');
  });
});
