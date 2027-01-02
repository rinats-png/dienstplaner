/* ==========================================================================
   PROD-10 — Tarifdurchsetzung (strikt vs. protokoll), Jahreswechsel
   2026-12-31 -> 2027-01-01 & Zeitumstellung 2027, Krankmeldung/Zustellung
   (0-PII, Rückzug-Abbruch) sowie 60-Tage-Pilot, Hashketten, Hintergrundjobs
   und Alarm-Fail-Safe.

   Ausschließlich synthetische Testdaten in Wegwerf-Dateispeichern, kein Netz,
   keine Änderung an Betreiber-Gates (CENTRIC_TARIFDURCHSETZUNG bleibt im
   Standard "protokoll").
   ========================================================================== */
// zeit-ok: Deterministischer Jahreswechsel 2026-12-31 -> 2027-01-01 und Zeitumstellung 2027.
import { describe, it, expect, beforeAll, afterAll, afterEach, vi } from "vitest";
import { mkdtemp, rm, mkdir, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";

import { demobestand, pruefen } from "../src/lib/fachlogik.js";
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
} from "../server/lib/tarif-weg.mjs";
import { PAKET_FREIGABEN } from "../server/lib/paketstand.mjs";
import { BRANCHENMODULE } from "../server/lib/branchenmodule.mjs";
import { PREISVERSION_2027, preisCacheInvalidieren, preisRechnen } from "../server/lib/preise.mjs";
import { kundenOverrideSpeichern } from "../server/lib/preisverwaltung.mjs";
import { TEILWEG_FORMAT } from "../server/lib/teilweg.mjs";

import {
  lohnStandardFuer,
  zweiteFreigabeAn,
  zweiteFreigabeFuer,
  lohnfreigabePersonAn,
} from "../server/lib/schalter.mjs";
import { vierAugenAendern } from "../server/lib/lohn-standard.mjs";
import { bruttoAm, dauerAm, ruhezeitStunden } from "../server/lib/regelwerk.mjs";
import { regelHinweise } from "../server/lib/zeitregeln.mjs";
import {
  JUGEND_FREIZEIT_STUNDEN,
  jugendfreizeitAn,
  jugendfreizeitSetzen,
} from "../server/lib/jarbschg13.mjs";
import { bestandTarifbindungFehler } from "../server/lib/tarifbindung.mjs";
import {
  ERSTES_UEBERTRAG_JAHR,
  jahresAnfang,
  regelAnwenden,
} from "../server/lib/stundenkonto-uebertrag.mjs";
import { stundenkonto } from "../server/lib/engine/plan.mjs";
import { abschliessen } from "../server/lib/monatsabschluss.mjs";
import { IST_EINGEFROREN } from "../server/lib/isteinfrieren.mjs";
import { urlaubsfristenRechnen, verbrauchAusTagen } from "../server/lib/urlaubsfristen.mjs";
import { urlaubskontoAktion } from "../server/lib/urlaubskonto.mjs";
import { betriebstag } from "../server/lib/betriebszeit.mjs";

import {
  KRANK_ART,
  KRANK_HINWEIS_TEXT,
  KRANK_HINWEIS_TITEL,
  KRANK_STATUS,
  krankBenachrichtigungZeilen,
  krankmeldungMelden,
  krankmeldungMitteilungen,
  krankmeldungSchritt,
  svZustaendig,
} from "../server/lib/krankmeldung.mjs";
import { HINWEIS_TITEL, hinweis } from "../server/lib/zustellregeln.mjs";

import {
  PILOT_FREITAGE,
  TESTTAGE,
  testphaseTagAusDatum,
  testphaseZustand,
} from "../server/lib/testbetrieb.mjs";
import { SELBSTBUCHUNG_FREIGEGEBEN, sonderfall } from "../server/lib/selbstbuchung.mjs";
import {
  eintragAnhaengen,
  loeschbuchNeu,
  loeschbuchPruefen,
  loeschbuchSiegel,
} from "../server/lib/loeschbuch.mjs";
import {
  KARENZ_TAGE,
  LOESCHWIRKUNG_FREIGEGEBEN,
  REGELREGISTER_WIRKSAM,
  aenderungAnwenden,
  antragPruefen,
  auswirkungsvorschau,
  registerLeer,
  registerPruefen,
} from "../server/lib/regelregister.mjs";
import {
  LOESCHUNG_DURCH_VERTRAGSENDE,
  abrechnungPruefen,
  statusWechseln,
  vertragAnlegen,
  vertragPruefen,
} from "../server/lib/vertragsstatus.mjs";
import {
  FREIGEGEBENE_UNTERLAGEN,
  annehmen,
  kettePruefen,
  kuendigen,
  unterlagenFuerPruefungen,
} from "../server/lib/vertragsannahme.mjs";
import { tarifRabattLauf } from "../server/lib/tarif-rabatt-takt.mjs";
import { verfallLauf } from "../server/lib/lohnfreigabe-verfall.mjs";
import { alarmEinstellungen, alarmWebhookUrlPruefen, webhookSender } from "../server/lib/gesund.mjs";
import { kanaeleSender } from "../server/lib/alarm-kanaele.mjs";
import { dateiKanal, lenovoLauf, serverLauf } from "../werkzeug/sicherung-alarm.mjs";
import { probeLauf, zielHost } from "../werkzeug/alarm-probe.mjs";

const AKTIVE_Z5_PAKETE = Object.freeze([
  "sicherheit",
  "pflege",
  "klinik",
  "industrie",
  "ambulante_pflege",
  "logistik",
  "werk_objektschutz",
  "komplexe_wechselschicht",
]);

const MODUL_ZU_FN = Object.freeze({
  posten: "M1",
  wachbuch: "M2",
  objektbericht: "M3",
  bereichsplan: "M4",
  pflegequal: "M5",
  bereitschaftsdienst: "M6",
  geteilterdienst: "M7",
  funktionsdienst: "M8",
  rotation: "M9",
  anlagen: "M10",
  maschinenqual: "M11",
  kontimodelle: "M12",
  tourenplan: "tourenplan",
  lagerwellen: "lagerwellen",
  revierkontrolle: "revierkontrolle",
  wechselschicht: "wechselschicht",
});

const ORI = "https://centric.test";
const PFEFFER_TEST = "pfeffer-nur-zum-pruefen-prod10-0123456789";

async function httpAnfrage(handler, pfad, { methode = "GET", token, rumpf, origin = ORI, extraHeaders = {} } = {}) {
  const headers = { host: "centric.test", ...extraHeaders };
  if (origin !== null) headers.origin = origin;
  if (token) headers.authorization = `Bearer ${token}`;
  if (rumpf !== undefined) headers["content-type"] = "application/json";
  const req = new Request(`${ORI}${pfad}`, {
    method: methode,
    headers,
    body: rumpf !== undefined ? JSON.stringify(rumpf) : undefined,
  });
  const res = await handler(req, {});
  const text = await res.text();
  let json = null;
  try {
    json = JSON.parse(text);
  } catch {
    json = null;
  }
  return { status: res.status, text, json, headers: res.headers };
}

function synthBetrieb(id, { tarif = "basis", pakete = [], branchenmodule = {}, betriebsmittel = [] } = {}) {
  return {
    id,
    name: `Betrieb ${id}`,
    branche: "industrie",
    bundesland: "NW",
    anker: "2026-12-28",
    zyklus: { wochen: 1, tage: ["F", "F", "F", "F", "F", "-", "-"] },
    tarif,
    preisversion: PREISVERSION_2027,
    preisversionZustimmungen: [],
    pakete,
    paketZustimmungen: [],
    preisgestaltung: {},
    standorte: [{ id: "st-1", name: "Werk Nord", bundesland: "NW" }],
    einheiten: [
      { id: "e-1", name: "Linie 1", standortId: "st-1" },
      { id: "e-2", name: "Linie 2", standortId: "st-1" },
      { id: "e-pool", name: "Springerpool", standortId: "st-1", pool: true },
    ],
    dienstarten: [
      { id: "F", name: "Frühschicht", kurz: "F", start: "06:00", ende: "14:30", pause: 30, mindest: { mo_do: 1, fr: 1, sa: 0, so: 0 } },
      { id: "N", name: "Nachtschicht", kurz: "N", start: "22:00", ende: "06:00", pause: 30, mindest: { mo_do: 0, fr: 0, sa: 0, so: 0 } },
    ],
    qualifikationen: [],
    betriebsmittel,
    uebergaben: [],
    personen: [
      {
        id: "lt-1",
        vorname: "Lea",
        nachname: "Leitung",
        rolle: "leitung",
        status: "aktiv",
        eintritt: "2024-01-01",
        wochenstunden: 40,
        urlaubstage: 30,
        email: "lt1@beispiel.invalid",
        zugehoerigkeit: [{ ab: "2024-01-01", einheitId: "e-1" }],
        qualifikationen: [],
      },
      {
        id: "pl-1",
        vorname: "Pia",
        nachname: "Planung",
        rolle: "planer",
        status: "aktiv",
        eintritt: "2024-01-01",
        wochenstunden: 40,
        urlaubstage: 30,
        email: "pl1@beispiel.invalid",
        zugehoerigkeit: [{ ab: "2024-01-01", einheitId: "e-1" }],
        qualifikationen: [],
      },
      {
        id: "sv-1",
        vorname: "Sven",
        nachname: "Schicht",
        rolle: "subplaner",
        status: "aktiv",
        eintritt: "2024-01-01",
        wochenstunden: 40,
        urlaubstage: 30,
        email: "sv1@beispiel.invalid",
        zugehoerigkeit: [{ ab: "2024-01-01", einheitId: "e-1" }],
        qualifikationen: [],
      },
      {
        id: "ma-1",
        vorname: "Max",
        nachname: "Muster",
        rolle: "mitarbeiter",
        status: "aktiv",
        eintritt: "2024-01-01",
        wochenstunden: 40,
        urlaubstage: 30,
        email: "ma1@beispiel.invalid",
        zugehoerigkeit: [{ ab: "2024-01-01", einheitId: "e-1" }],
        qualifikationen: [],
      },
    ],
    abweichungen: {},
    abwesenheiten: [],
    anfragen: [],
    nachrichten: [],
    einstempeln: {},
    erfassung: {},
    einstellungen: {
      ruhezeit: 11,
      kiSteuerung: {},
      branchenmodule,
    },
  };
}

/* ==========================================================================
   GRUPPE 1 — 07.03, 08.03, 59: CENTRIC_TARIFDURCHSETZUNG strikt vs. protokoll
   ========================================================================== */
describe("PROD-10 Gruppe 1 (07.03, 08.03, 59): Tarifdurchsetzung strikt vs. protokoll & Anlagen/Betriebsmittel", () => {
  let wurzel;
  let laden;
  let daten;
  let B;
  let kontoSchreiben;
  let ablageSchluessel;
  let schutz;
  let grenzeLesen;
  let grenzeSchreiben;
  const envAlt = {};
  const tokens = {};

  beforeAll(async () => {
    for (const k of ["CENTRIC_DATEN", "CENTRIC_ABLAGE", "CENTRIC_PFEFFER", "CENTRIC_TARIFDURCHSETZUNG", "CENTRIC_TEILSPEICHERUNG"]) {
      envAlt[k] = process.env[k];
    }
    wurzel = await mkdtemp(path.join(tmpdir(), "centric-prod10-g1-"));
    process.env.CENTRIC_DATEN = wurzel;
    process.env.CENTRIC_ABLAGE = "dateien";
    process.env.CENTRIC_PFEFFER = PFEFFER_TEST;
    process.env.CENTRIC_TEILSPEICHERUNG = "true";
    delete process.env.CENTRIC_TARIFDURCHSETZUNG;

    const { getStore } = await import("../server/lib/ablage.mjs");
    laden = () => getStore({ name: "centric", consistency: "strong" });
    schutz = await import("../server/lib/schutz.mjs");
    grenzeLesen = { ...schutz.GRENZEN.lesen };
    grenzeSchreiben = { ...schutz.GRENZEN.schreiben };
    schutz.GRENZEN.lesen = { ...grenzeLesen, versuche: 50000 };
    schutz.GRENZEN.schreiben = { ...grenzeSchreiben, versuche: 50000 };

    daten = (await import("../server/funktionen/daten.mjs")).default;
    B = await import("../server/lib/bestand.mjs");
    ({ kontoSchreiben } = await import("../server/lib/konten.mjs"));
    ({ ablageSchluessel } = await import("../server/lib/codes.mjs"));

    const anlagenKonfig = {
      anlagen: {
        an: true,
        geaendertAm: "2026-12-20T08:00:00.000Z",
        eingeschaltetAm: "2026-12-20T08:00:00.000Z",
      },
    };

    await B.bestandSchreiben(
      laden(),
      "raum-basis-ind",
      {
        version: 9,
        mandanten: [
          synthBetrieb("m-basis-ind", {
            tarif: "basis",
            pakete: ["industrie"],
            branchenmodule: anlagenKonfig,
            betriebsmittel: [
              {
                id: "anl-alt",
                name: "Bestandsanlage",
                art: "anlage",
                kennung: "ANL-0",
                mindestBesetzung: { F: 1 },
                grundlage: "GBU Linie 1",
                laufzeit: { wochentage: [true, true, true, true, true, false, false], ausnahmen: [] },
              },
            ],
          }),
        ],
      },
      { durch: "Setup" },
    );

    await B.bestandSchreiben(
      laden(),
      "raum-basis-log",
      {
        version: 9,
        mandanten: [
          synthBetrieb("m-basis-log", {
            tarif: "basis",
            pakete: ["logistik"],
            branchenmodule: anlagenKonfig,
          }),
        ],
      },
      { durch: "Setup" },
    );

    await B.bestandSchreiben(
      laden(),
      "raum-pro-m10aus",
      {
        version: 9,
        mandanten: [
          synthBetrieb("m-pro-m10aus", {
            tarif: "pro",
            pakete: ["industrie"],
            branchenmodule: anlagenKonfig,
          }),
        ],
      },
      { durch: "Setup" },
    );
    const ovSave = await kundenOverrideSpeichern(laden(), {
      raum: "raum-pro-m10aus",
      mandantId: "m-pro-m10aus",
      override: {
        funktionsumfang: { M10: false },
        begruendung: "Synthetischer Vertrag ohne Anlagenmodul",
      },
      sitzung: { rolle: "betreiber" },
      jetzt: "2026-12-20T09:00:00.000Z",
      faktorPruefFn: async () => true,
    });
    expect(ovSave.ok).toBe(true);

    const sitzungAnlegen = async (code, raum, mandantId) => {
      await kontoSchreiben(laden(), ablageSchluessel(code), {
        name: `Leitung ${mandantId}`,
        bestand: raum,
        rolle: "leitung",
        person: "lt-1",
        betrieb: 0,
        mandantId,
        angelegt: "2026-12-01T08:00:00.000Z",
      });
      const r = await httpAnfrage(daten, "/api/anmelden", { methode: "POST", rumpf: { zugangscode: code } });
      expect(r.status).toBe(200);
      return r.json.token;
    };

    tokens.basisInd = await sitzungAnlegen("PR10-BIND-0001", "raum-basis-ind", "m-basis-ind");
    tokens.basisLog = await sitzungAnlegen("PR10-BLOG-0002", "raum-basis-log", "m-basis-log");
    tokens.proM10Aus = await sitzungAnlegen("PR10-PM10-0003", "raum-pro-m10aus", "m-pro-m10aus");
  }, 60000);

  afterEach(() => {
    delete process.env.CENTRIC_TARIFDURCHSETZUNG;
    tarifShadowZuruecksetzen();
  });

  afterAll(async () => {
    schutz.GRENZEN.lesen = grenzeLesen;
    schutz.GRENZEN.schreiben = grenzeSchreiben;
    for (const [k, v] of Object.entries(envAlt)) {
      if (v === undefined) delete process.env[k];
      else process.env[k] = v;
    }
    preisCacheInvalidieren();
    if (wurzel) await rm(wurzel, { recursive: true, force: true });
  });

  it("M22-NEW-D08 Gate: Standard bleibt 'protokoll'; Bereitschaft verlangt >= 14 Tage, 0 Befunde & Betreiberfreigabe", () => {
    expect(TARIF_DURCHSETZUNG_MODI).toEqual(["aus", "protokoll", "strikt"]);
    expect(tarifDurchsetzungModus({})).toBe("protokoll");
    expect(tarifDurchsetzungModus({ CENTRIC_TARIFDURCHSETZUNG: "unbekannt" })).toBe("protokoll");

    expect(
      tarifDurchsetzungBereitschaft([], {
        zaehler: {},
        durchsetzung: "protokoll",
        beobachtungsTage: 13,
        betreiberFreigabe: true,
      }).fehlend,
    ).toContain("BEOBACHTUNGSZEITRAUM_ZU_KURZ");

    expect(
      tarifDurchsetzungBereitschaft([], {
        zaehler: {},
        durchsetzung: "protokoll",
        beobachtungsTage: 14,
        betreiberFreigabe: false,
      }).fehlend,
    ).toContain("BETREIBERFREIGABE_FEHLT");

    expect(
      tarifDurchsetzungBereitschaft([], {
        zaehler: {},
        durchsetzung: "protokoll",
        beobachtungsTage: 14,
        betreiberFreigabe: true,
      }).bereit,
    ).toBe(true);
  });

  it("Parität strikt vs. protokoll über alle 8 Z5-Pakete auf basis zum Jahreswechsel 2027-01-01 (0 False Blocks)", () => {
    expect(Object.keys(PAKET_FREIGABEN).sort()).toEqual([...AKTIVE_Z5_PAKETE].sort());

    for (const paketId of AKTIVE_Z5_PAKETE) {
      const betrieb = synthBetrieb(`m-${paketId}`, { tarif: "basis", pakete: [paketId] });
      for (const mod of BRANCHENMODULE) {
        const erwartet = mod.pakete.includes(paketId);
        const fnNr = MODUL_ZU_FN[mod.id];

        tarifShadowZuruecksetzen();
        const prot = pruefeTarifZugriff({
          betrieb,
          funktionsNr: fnNr,
          stichtag: "2027-01-01",
          durchsetzung: "protokoll",
        });
        const strikt = pruefeTarifZugriff({
          betrieb,
          funktionsNr: fnNr,
          stichtag: "2027-01-01",
          durchsetzung: "strikt",
        });

        // Im Shadow-Mode ("protokoll") ist erlaubt immer true (0 Sperren), waereBlockiert zeigt den Befund;
        // im strikt-Modus entspricht erlaubt exakt der Paketbuchung.
        expect(prot.erlaubt, `${paketId}/${fnNr} protokoll erlaubt`).toBe(true);
        expect(strikt.erlaubt, `${paketId}/${fnNr} strikt erlaubt`).toBe(erwartet);

        if (erwartet) {
          expect(prot.blockiert).toBe(false);
          expect(prot.waereBlockiert).toBe(false);
          expect(strikt.blockiert).toBe(false);
          expect(strikt.status).toBe(200);
          expect(tarifShadowZaehler()).toEqual({});
        } else {
          expect(prot.blockiert).toBe(false);
          expect(prot.waereBlockiert).toBe(true);
          expect(strikt.blockiert).toBe(true);
          expect(strikt.status).toBe(403);
          expect(strikt.code).toBe(TARIF_FEHLERCODES.PAKET_NICHT_GEBUCHT);
        }
      }
    }
  });

  it("PUT /api/bestand & POST /api/bestand/teile: Anlagen (M10) auf basis+industrie/logistik ohne False-Block, T6 & M10-Override sauber getrennt", async () => {
    // 1. basis + industrie: Anlage (art="anlage") anlegen/ändern im protokoll- und strikt-Modus -> 0 False Blocks, 0 Shadow-Treffer
    tarifShadowZuruecksetzen();
    delete process.env.CENTRIC_TARIFDURCHSETZUNG;
    const g1 = await httpAnfrage(daten, "/api/bestand", { token: tokens.basisInd });
    const b1 = structuredClone(g1.json.bestand);
    b1.mandanten[0].betriebsmittel.push({
      id: "anl-neu-prot",
      name: "Abfüllanlage 2",
      art: "anlage",
      kennung: "ANL-2",
      mindestBesetzung: { F: 1 },
      grundlage: "GBU Linie 2",
      laufzeit: { wochentage: [true, true, true, true, true, false, false], ausnahmen: [] },
    });
    const rProtAnlage = await httpAnfrage(daten, "/api/bestand", {
      methode: "PUT",
      token: tokens.basisInd,
      rumpf: { bestand: b1, etag: g1.json.etag, durch: "Anlage Protokoll" },
    });
    expect(rProtAnlage.status, rProtAnlage.text).toBe(200);
    expect(rProtAnlage.headers.get("x-centric-tarif-pruefung")).toBeNull();
    expect(tarifShadowZaehler()).toEqual({});

    process.env.CENTRIC_TARIFDURCHSETZUNG = "strikt";
    const g2 = await httpAnfrage(daten, "/api/bestand", { token: tokens.basisInd });
    const b2 = structuredClone(g2.json.bestand);
    b2.mandanten[0].betriebsmittel.push({
      id: "anl-neu-strikt",
      name: "Verpackungslinie 3",
      art: "anlage",
      kennung: "ANL-3",
      mindestBesetzung: { F: 1 },
      grundlage: "GBU Linie 3",
      laufzeit: { wochentage: [true, true, true, true, true, false, false], ausnahmen: [] },
    });
    const rStriktAnlage = await httpAnfrage(daten, "/api/bestand", {
      methode: "PUT",
      token: tokens.basisInd,
      rumpf: { bestand: b2, etag: g2.json.etag, durch: "Anlage Strikt" },
    });
    expect(rStriktAnlage.status, rStriktAnlage.text).toBe(200);
    expect(rStriktAnlage.headers.get("x-centric-tarif-pruefung")).toBeNull();

    // 2. basis + logistik über Teilweg POST /api/bestand/teile: Anlage schreiben im strikt-Modus -> 200 OK
    const gLog = await httpAnfrage(daten, "/api/bestand", { token: tokens.basisLog });
    const neueAnlageLog = [
      {
        id: "anl-sorter-1",
        name: "Paketsorter Nord",
        art: "anlage",
        kennung: "SRT-1",
        mindestBesetzung: { F: 1 },
        grundlage: "GBU Logistik",
        laufzeit: { wochentage: [true, true, true, true, true, false, false], ausnahmen: [] },
      },
    ];
    const rTeilLog = await httpAnfrage(daten, "/api/bestand/teile", {
      methode: "POST",
      token: tokens.basisLog,
      rumpf: {
        format: TEILWEG_FORMAT,
        epoche: gLog.json.teile.epoche,
        kern: {
          betriebsmittel: {
            basis: gLog.json.teile.versionen["kern:betriebsmittel"],
            wert: neueAnlageLog,
          },
        },
      },
    });
    expect(rTeilLog.status, rTeilLog.text).toBe(200);

    // 3. basis + industrie: reguläres Betriebsmittel (art="geraet", T6) bleibt im strikt-Modus 403 und im protokoll-Modus waere-blockiert
    const g3 = await httpAnfrage(daten, "/api/bestand", { token: tokens.basisInd });
    const b3 = structuredClone(g3.json.bestand);
    b3.mandanten[0].betriebsmittel.push({
      id: "bm-funk-1",
      name: "Handfunkgerät",
      art: "geraet",
      kennung: "FNK-1",
    });
    const rStriktGeraet = await httpAnfrage(daten, "/api/bestand", {
      methode: "PUT",
      token: tokens.basisInd,
      rumpf: { bestand: b3, etag: g3.json.etag, durch: "Geraet Strikt" },
    });
    expect(rStriktGeraet.status).toBe(403);
    expect(rStriktGeraet.json.code).toBe(TARIF_FEHLERCODES.NICHT_ENTHALTEN);

    // Auch Umwandlung art="anlage" -> art="geraet" auf basis wird als T6-"nutzen" erkannt und abgewiesen
    const bUmwandlung = structuredClone(g3.json.bestand);
    bUmwandlung.mandanten[0].betriebsmittel[0] = {
      id: bUmwandlung.mandanten[0].betriebsmittel[0].id,
      name: "Umdeklariert",
      art: "geraet",
      kennung: "UMD-1",
    };
    const rUmwandlung = await httpAnfrage(daten, "/api/bestand", {
      methode: "PUT",
      token: tokens.basisInd,
      rumpf: { bestand: bUmwandlung, etag: g3.json.etag, durch: "Artwechsel" },
    });
    expect(rUmwandlung.status).toBe(403);
    expect(rUmwandlung.json.code).toBe(TARIF_FEHLERCODES.NICHT_ENTHALTEN);

    // 4. pro + industrie mit kundenOverride.funktionsumfang.M10 = false: reguläres Gerät (T6) erlaubt, Anlage (M10) blockiert!
    const gPro = await httpAnfrage(daten, "/api/bestand", { token: tokens.proM10Aus });
    const bProGeraet = structuredClone(gPro.json.bestand);
    bProGeraet.mandanten[0].betriebsmittel.push({
      id: "bm-pro-ok",
      name: "Scanner Pro",
      art: "geraet",
      kennung: "SCN-1",
    });
    const rProGeraet = await httpAnfrage(daten, "/api/bestand", {
      methode: "PUT",
      token: tokens.proM10Aus,
      rumpf: { bestand: bProGeraet, etag: gPro.json.etag, durch: "Pro T6 OK" },
    });
    expect(rProGeraet.status, rProGeraet.text).toBe(200);

    const gPro2 = await httpAnfrage(daten, "/api/bestand", { token: tokens.proM10Aus });
    const bProAnlage = structuredClone(gPro2.json.bestand);
    bProAnlage.mandanten[0].betriebsmittel.push({
      id: "anl-pro-gesperrt",
      name: "Gesperrte Anlage",
      art: "anlage",
      kennung: "ANL-X",
      mindestBesetzung: { F: 1 },
      grundlage: "GBU X",
      laufzeit: { wochentage: [true, true, true, true, true, false, false], ausnahmen: [] },
    });

    delete process.env.CENTRIC_TARIFDURCHSETZUNG;
    tarifShadowZuruecksetzen();
    const rProAnlageStrikt = await (async () => {
      process.env.CENTRIC_TARIFDURCHSETZUNG = "strikt";
      return httpAnfrage(daten, "/api/bestand", {
        methode: "PUT",
        token: tokens.proM10Aus,
        rumpf: { bestand: bProAnlage, etag: gPro2.json.etag, durch: "Pro M10 Sperre" },
      });
    })();
    expect(rProAnlageStrikt.status).toBe(403);
    expect(rProAnlageStrikt.json.code).toBe(TARIF_FEHLERCODES.NICHT_ENTHALTEN);

    delete process.env.CENTRIC_TARIFDURCHSETZUNG;
    tarifShadowZuruecksetzen();
    const rProAnlageProt = await httpAnfrage(daten, "/api/bestand", {
      methode: "PUT",
      token: tokens.proM10Aus,
      rumpf: { bestand: bProAnlage, etag: gPro2.json.etag, durch: "Pro M10 Shadow" },
    });
    expect(rProAnlageProt.status).toBe(200);
    expect(rProAnlageProt.headers.get("x-centric-tarif-pruefung")).toBe("waere-blockiert");
    const ausw = tarifShadowAuswertung([], { zaehler: tarifShadowZaehler(), durchsetzung: "protokoll" });
    expect(ausw.befundeImFenster).toBe(true);
  });
});

/* ==========================================================================
   GRUPPE 2 — 08.04, 05.01, PB-33: Jahreswechsel 2026-12-31 -> 2027-01-01 & DST 2027
   ========================================================================== */
describe("PROD-10 Gruppe 2 (08.04, 05.01, PB-33): Jahreswechsel 2026->2027, Lohnfreigabe 2027-01, DST 2027, § 13 JArbSchG & § 7 Abs. 3 ArbZG", () => {
  afterEach(() => {
    delete process.env.CENTRIC_LOHN_FREIGABE_STANDARD_AB;
    delete process.env.CENTRIC_LOHN_FREIGABE_PERSON;
    delete process.env.CENTRIC_JARBSCHG13_HINWEIS;
    jugendfreizeitSetzen(undefined);
    vi.useRealTimers();
  });

  it("Urlaubsübertrag & Stundenkonto-Übertrag 2026-12-31 -> 2027-01-01 (voll, grenzen, neustart & Idempotenz)", () => {
    expect(ERSTES_UEBERTRAG_JAHR).toBe(2027);
    expect(betriebstag(new Date("2026-12-31T22:59:59.000Z"))).toBe("2026-12-31");
    expect(betriebstag(new Date("2026-12-31T23:00:00.000Z"))).toBe("2027-01-01");

    // 1. Stundenkonto-Übertragsregeln 2026 -> 2027
    expect(regelAnwenden(18.5, { ab: 2027, art: "voll" })).toEqual({ anfang: 18.5, nichtUebertragen: 0 });
    expect(regelAnwenden(18.5, { ab: 2027, art: "grenzen", plus: 10, minus: 5 })).toEqual({ anfang: 10, nichtUebertragen: 8.5 });
    expect(regelAnwenden(-9, { ab: 2027, art: "grenzen", plus: 10, minus: 5 })).toEqual({ anfang: -5, nichtUebertragen: -4 });
    expect(regelAnwenden(18.5, { ab: 2027, art: "neustart" })).toEqual({ anfang: 0, nichtUebertragen: 18.5 });

    const mKonto = synthBetrieb("m-jw-konto", { tarif: "pro" });
    mKonto.einstellungen.kontoBeginn = "2026-01-01";
    mKonto.einstellungen.stundenkontoUebertrag = { "2027": { art: "grenzen", plus: 12, minus: 4 } };
    const pKonto = mKonto.personen.find((x) => x.id === "ma-1");
    const anf = jahresAnfang(mKonto, pKonto, 2027, () => 20);
    expect(anf.anfang).toBe(12);
    expect(anf.nichtUebertragen).toBe(8);
    expect(Number.isFinite(stundenkonto(mKonto, pKonto, "2027-01"))).toBe(true);

    // 2. Urlaubskonto-Jahreswechsel am 2027-01-01 hält Stand 2026-12-31 exakt einmal fest (idempotent)
    let mUrl = synthBetrieb("m-jw-url", { tarif: "pro" });
    const darfAlles = () => true;
    const einRes = urlaubskontoAktion(
      mUrl,
      { aktion: "einstellung", einstellung: { ab: 2026 } },
      { personId: "lt-1", name: "Lea Leitung", rolle: "leitung" },
      darfAlles,
      { jetzt: new Date("2026-12-31T10:00:00.000Z"), heute: "2026-12-31" },
    );
    expect("mandant" in einRes).toBe(true);
    mUrl = einRes.mandant;

    const fristenRechner = (m, p, stichtag) =>
      urlaubsfristenRechnen({
        einstellung: m.einstellungen.urlaubsfristen,
        stichtag,
        bisJahr: 2027,
        ansprueche: { 2026: p.urlaubstage || 30, 2027: p.urlaubstage || 30 },
        verbrauch: verbrauchAusTagen(["2026-07-06", "2026-07-07", "2026-07-08", "2026-07-09", "2026-07-10"]),
        ereignisse: m.urlaubskonten?.[p.id]?.ereignisse || [],
      });

    const jw1 = urlaubskontoAktion(
      mUrl,
      { aktion: "jahreswechsel", jahr: 2026 },
      { personId: "lt-1", name: "Lea Leitung", rolle: "leitung" },
      darfAlles,
      { jetzt: new Date("2027-01-01T08:00:00.000Z"), heute: "2027-01-01", fristen: fristenRechner },
    );
    expect("mandant" in jw1).toBe(true);
    expect(jw1.ereignisse.length).toBe(mUrl.personen.length);
    const maStand = jw1.ereignisse.find((e) => e.personId === "ma-1");
    expect(maStand.rest).toBe(25);

    const jw2 = urlaubskontoAktion(
      jw1.mandant,
      { aktion: "jahreswechsel", jahr: 2026 },
      { personId: "lt-1", name: "Lea Leitung", rolle: "leitung" },
      darfAlles,
      { jetzt: new Date("2027-01-01T08:05:00.000Z"), heute: "2027-01-01", fristen: fristenRechner },
    );
    expect("mandant" in jw2).toBe(true);
    expect(jw2.ereignisse).toEqual([]);

    const stand2027 = fristenRechner(jw2.mandant, mUrl.personen.find((p) => p.id === "ma-1"), "2027-01-01");
    expect(stand2027.jahre[2026].rest).toBe(25);
    expect(stand2027.jahre[2027].rest).toBe(55); // 25 Resturlaub aus 2026 + 30 Neuanspruch 2027
    expect(stand2027.posten.find((p) => p.jahr === 2026).rest).toBe(25);
    expect(stand2027.posten.find((p) => p.jahr === 2027).rest).toBe(30);
  });

  it("Silvester-Nachtschicht 2026-12-31 22:00 -> 2027-01-01 06:00: Freeze in 2026-12 & Ruhezeit nach 2027-01-01", () => {
    const m = synthBetrieb("m-silvester", { tarif: "pro" });
    m.abweichungen["ma-1|2026-12-31"] = "N";
    m.abweichungen["ma-1|2027-01-01"] = "F"; // 06:00 am Neujahrsmorgen direkt nach Nachtschichtende 06:00 -> 0 h Ruhezeit!
    m.erfassung["ma-1|2026-12-31"] = { bestaetigt: true, start: "22:00", ende: "06:00", pause: 30 };

    // Ruhezeit-Verstoß über Mitternacht Silvester -> Neujahr wird erkannt
    const befunde = pruefen(m, "2026-12-31", "2027-01-02");
    expect(befunde.some((b) => b.personId === "ma-1" && b.art === "ruhezeit" && b.datum === "2027-01-01" && b.schwere === "danger")).toBe(true);

    // Monatsabschluss 2026-12 friert Silvester-Schicht (Starttag-Prinzip: 7,5 h netto in 2026-12) unveränderlich ein
    const abs = abschliessen(
      m,
      { monat: "2026-12", trotzPrueffaelle: true, grund: "Jahresabschluss 2026" },
      { personId: "lt-1", name: "Lea Leitung", rolle: "leitung" },
      new Date("2027-01-02T09:00:00.000Z"),
      "abs-2026-12",
    );
    expect(abs.eintrag?.abgeschlossen).toBe(true);
    const freezeDez = abs.mandant[IST_EINGEFROREN]["ma-1|2026-12-31"];
    expect(freezeDez).toBeTruthy();
    expect(freezeDez.std).toBe(7.5);
  });

  it("08.04 Gate (Variante C): Standard aus, Selbstverwaltung ohne Frist, keine Rückwirkung auf abgeschlossene/frühere Vorgänge & Altformat", () => {
    expect(zweiteFreigabeAn()).toBe(false);
    expect(lohnfreigabePersonAn()).toBe(false);

    // Altformat (Bestandskunde ab 2027-01): 2026-12 bleibt unberührt, 2027-01 verlangt zweite Freigabe — unabhängig von Env.
    const mAlt = { ...synthBetrieb("m-lohn-alt", { tarif: "pro" }), einstellungen: { lohnFreigabeStandard: { ab: "2027-01" } } };
    expect(lohnStandardFuer(mAlt, "2026-12")).toBe(false);
    expect(zweiteFreigabeFuer(mAlt, "2026-12")).toBe(false);
    expect(lohnStandardFuer(mAlt, "2027-01")).toBe(true);
    expect(zweiteFreigabeFuer(mAlt, "2027-01")).toBe(true);

    // Variante C: ohne Wartefrist sofort aktivierbar (nur mit >=2 verfügbaren Personen), Env erzeugt keine Sperre.
    process.env.CENTRIC_LOHN_FREIGABE_STANDARD_AB = "2027-09";
    const m = synthBetrieb("m-lohn-2027", { tarif: "pro" });
    const jetzt = new Date("2026-12-31T10:00:00.000Z");
    const eingef = vierAugenAendern(m, { aktiv: true, wirksam: "sofort" }, { personId: "l1", name: "L1" }, jetzt, "2026-12-31", { verfuegbar: 2 });
    expect("mandant" in eingef).toBe(true);
    expect(lohnStandardFuer(eingef.mandant, "2027-01", jetzt)).toBe(true);
    expect(zweiteFreigabeFuer({ ...eingef.mandant, monatsabschluss: { "2026-12": { abgeschlossen: true, am: "2026-12-30T10:00:00.000Z", regel: { version: 0, zweiteFreigabe: false, am: "2026-12-30T10:00:00.000Z" } } } }, "2026-12")).toBe(false);
    delete process.env.CENTRIC_LOHN_FREIGABE_STANDARD_AB;
    expect(lohnStandardFuer(eingef.mandant, "2027-01", jetzt)).toBe(true);
  });

  it("Zeitumstellung 2027 (Frühjahr 2027-03-28 & Herbst 2027-10-31), § 13 JArbSchG (A-7), geburtsdatum in regelHinweise & § 7 Abs. 3 ArbZG (R-6)", () => {
    // 1. Sommerzeit-Beginn 2027-03-28 (02:00 -> 03:00): Nachtschicht 22:00-06:00 ab 2027-03-27 dauert real 7 h brutto (6,5 h netto)
    const nachtDst = { start: "22:00", ende: "06:00", pause: 30 };
    expect(bruttoAm("2027-03-27", nachtDst)).toBe(7);
    expect(dauerAm("2027-03-27", nachtDst)).toBe(6.5);
    // Winterzeit-Rückstellung 2027-10-31 (03:00 -> 02:00): Nachtschicht 22:00-06:00 ab 2027-10-30 dauert real 9 h brutto (8,5 h netto)
    expect(bruttoAm("2027-10-30", nachtDst)).toBe(9);
    expect(dauerAm("2027-10-30", nachtDst)).toBe(8.5);

    // 2. § 13 JArbSchG (A-7 Gate: Vorgabe aus; eingeschaltet = info-Hinweis unter 12 h realer Freizeit, keine Sperre)
    expect(jugendfreizeitAn()).toBe(false);
    expect(JUGEND_FREIZEIT_STUNDEN).toBe(12);

    const mDst = structuredClone(demobestand().mandanten[0]);
    mDst.dienstarten.push(
      { ...mDst.dienstarten[0], id: "JS", name: "Jugend Spät", kurz: "JS", start: "10:00", ende: "19:00", pause: 60 },
      { ...mDst.dienstarten[0], id: "JF7", name: "Jugend Früh 7", kurz: "JF7", start: "07:00", ende: "15:00", pause: 60 },
      { ...mDst.dienstarten[0], id: "JF6", name: "Jugend Früh 6", kurz: "JF6", start: "06:00", ende: "14:00", pause: 60 },
    );
    const jug = mDst.personen[1];
    delete jug.geburtstag;
    jug.geburtsdatum = "2010-05-15"; // 16 Jahre alt in 2026/2027

    // Frühjahr 2027-03-27 19:00 -> 2027-03-28 07:00: auf der Uhr 12 h, real wegen Sommerzeit nur 11 h (< 12 h!)
    expect(ruhezeitStunden("2027-03-27", { start: "10:00", ende: "19:00" }, { start: "07:00", ende: "15:00" }, 1)).toBe(11);
    for (const d of ["2027-03-25", "2027-03-26", "2027-03-29"]) mDst.abweichungen[`${jug.id}|${d}`] = "-";
    mDst.abweichungen[`${jug.id}|2027-03-27`] = "JS";
    mDst.abweichungen[`${jug.id}|2027-03-28`] = "JF7";

    // Seit E7.2 (2026-12-31) immer hart gesperrt (art: ruhezeit, schwere: danger) am Sommerzeit-Sonntag 2027-03-28
    const bOhne = pruefen(mDst, "2027-03-27", "2027-03-28").filter(
      (b) => b.personId === jug.id && String(b.ref).includes("jarbschg13"),
    );
    expect(bOhne).toHaveLength(1);
    expect(bOhne[0]).toMatchObject({ art: "ruhezeit", schwere: "danger", datum: "2027-03-28" });
    expect(bOhne[0].text).toContain("11,0 h");

    process.env.CENTRIC_JARBSCHG13_HINWEIS = "true";
    const mDstAn = structuredClone(mDst);
    const bFruehjahr = pruefen(mDstAn, "2027-03-27", "2027-03-28").filter(
      (b) => b.personId === jug.id && String(b.ref).includes("jarbschg13"),
    );
    expect(bFruehjahr).toHaveLength(1);
    expect(bFruehjahr[0]).toMatchObject({ art: "ruhezeit", schwere: "danger", datum: "2027-03-28" });
    expect(bFruehjahr[0].text).toContain("11,0 h");

    // Herbst 2027-10-30 19:00 -> 2027-10-31 06:00: auf der Uhr 11 h, real wegen Winterzeit 12 h -> KEIN Fehlalarm!
    expect(ruhezeitStunden("2027-10-30", { start: "10:00", ende: "19:00" }, { start: "06:00", ende: "14:00" }, 1)).toBe(12);
    const mHerbst = structuredClone(mDst);
    for (const d of ["2027-10-28", "2027-10-29", "2027-11-01"]) mHerbst.abweichungen[`${jug.id}|${d}`] = "-";
    mHerbst.abweichungen[`${jug.id}|2027-10-30`] = "JS";
    mHerbst.abweichungen[`${jug.id}|2027-10-31`] = "JF6";
    expect(
      pruefen(mHerbst, "2027-10-30", "2027-10-31").filter((b) => b.personId === jug.id && String(b.ref).includes("jarbschg13")),
    ).toEqual([]);

    // 3. Bug-Regression: regelHinweise (zeitregeln.mjs) erkennt Minderjährige auch über p.geburtsdatum (ohne p.geburtstag)
    const mIst = synthBetrieb("m-ist-jug", { tarif: "pro" });
    const pJug = mIst.personen.find((p) => p.id === "ma-1");
    pJug.geburtsdatum = "2010-05-15"; // kein p.geburtstag gesetzt!
    const hinwSilvester = regelHinweise(mIst, "ma-1", "2026-12-31", {
      start: "15:00",
      ende: "22:00",
      pause: 30, // 7 h Anwesenheit / 6,5 h netto -> Jugendliche brauchen 60 min (§ 11 JArbSchG) + Arbeit nach 20:00 (§ 14 JArbSchG)
    });
    expect(hinwSilvester.some((h) => h.code === "PAUSE" && h.text.includes("§ 11 JArbSchG"))).toBe(true);
    expect(hinwSilvester.some((h) => h.code === "JUGENDSCHUTZ" && h.text.includes("§ 14 JArbSchG"))).toBe(true);

    // 4. § 7 Abs. 3 ArbZG / R-6 Gate: Tarifbindung ohne Beleg wird abgewiesen; hinterlegte Tarifbindung schaltet § 3 / § 7 Warnung (>10 h) nicht stumm
    expect(
      bestandTarifbindungFehler(
        { mandanten: [] },
        { mandanten: [{ id: "m1", einstellungen: { tarifbindung: { gebunden: true, art: "verbandstarif", bezeichnung: "" } } }] },
      ),
    ).toBeTruthy();

    const mTarif = synthBetrieb("m-r6", { tarif: "pro" });
    mTarif.einstellungen.tarifbindung = {
      gebunden: true,
      art: "verbandstarif",
      bezeichnung: "TVöD-K Synthetik",
      fundstelle: "§ 7 Abs. 3",
      gueltigVon: "2026-01-01",
    };
    expect(bestandTarifbindungFehler({ mandanten: [] }, { mandanten: [mTarif] })).toBeNull();
    mTarif.dienstarten.push({
      id: "L11",
      name: "Langschicht 11h",
      kurz: "L11",
      start: "07:00",
      ende: "18:45",
      pause: 45,
      mindest: { mo_do: 0, fr: 0, sa: 0, so: 0 },
    });
    mTarif.abweichungen["ma-1|2027-01-04"] = "L11";
    const r6Befunde = pruefen(mTarif, "2027-01-04", "2027-01-04");
    expect(
      r6Befunde.some(
        (b) => b.personId === "ma-1" && b.art === "tagesgrenze" && b.text.includes("§ 7 ArbZG"),
      ),
    ).toBe(true);
  });
});

/* ==========================================================================
   GRUPPE 3 — 25.01, PB-39: Krankmeldung Submit/Withdraw, 0-PII & Versand-Retry
   ========================================================================== */
describe("PROD-10 Gruppe 3 (25.01, PB-39): Krankmeldung melden/zurückziehen, 0-PII-Vorschau & Warteschlangen-Abbruch", () => {
  it("svZustaendig über den Jahreswechsel 2026-12-30..2027-01-03: Zwischenwechsel in Fremd-/Pool-Einheit und bis < von werden abgewiesen", () => {
    const m = synthBetrieb("m-sv-jw", { tarif: "pro" });
    const sv = m.personen.find((p) => p.id === "sv-1");
    const ma = m.personen.find((p) => p.id === "ma-1");

    expect(svZustaendig(m, sv, "ma-1", "2026-12-30", "2027-01-03")).toBe(true);
    // Invertierter Zeitraum bis < von muss fail-closed false liefern
    expect(svZustaendig(m, sv, "ma-1", "2027-01-03", "2026-12-30")).toBe(false);

    // Vorübergehender Wechsel der Person in fremde Einheit e-2 über Silvester/Neujahr (31.12. - 01.01.), Rückkehr am 02.01.
    ma.zugehoerigkeit = [
      { ab: "2024-01-01", einheitId: "e-1" },
      { ab: "2026-12-31", einheitId: "e-2" },
      { ab: "2027-01-02", einheitId: "e-1" },
    ];
    expect(svZustaendig(m, sv, "ma-1", "2026-12-30", "2027-01-03")).toBe(false);
    expect(
      krankmeldungMelden(
        m,
        { personId: "sv-1", rolle: "subplaner" },
        { personId: "ma-1", von: "2026-12-30", bis: "2027-01-03" },
        new Date("2026-12-30T07:00:00.000Z"),
        "km-jw-1",
      ).status,
    ).toBe(403);
  });

  it("0-PII in In-App, SMTP, Web-Push & Protokoll; Rückzug bricht offene Retry-Zustellung (nachfassen/zustellen) sofort ab", async () => {
    const wurzel = await mkdtemp(path.join(tmpdir(), "centric-prod10-g3-"));
    const envSicherung = {};
    for (const k of ["CENTRIC_DATEN", "CENTRIC_ABLAGE", "CENTRIC_PFEFFER", "CENTRIC_TESTRAUM_MAIL"]) {
      envSicherung[k] = process.env[k];
    }
    process.env.CENTRIC_DATEN = wurzel;
    process.env.CENTRIC_ABLAGE = "dateien";
    process.env.CENTRIC_PFEFFER = PFEFFER_TEST;
    process.env.CENTRIC_TESTRAUM_MAIL = "ja";

    const mailAufrufe = [];
    const pushAufrufe = [];
    let mailModus = "temporaer";
    let pushModus = "temporaer";

    vi.resetModules();
    vi.doMock("../server/lib/post.mjs", async (importOriginal) => {
      const orig = await importOriginal();
      return {
        ...orig,
        sendeMail: async (an, betreff, text, opt) => {
          mailAufrufe.push({ an, betreff, text, opt });
          if (mailModus === "temporaer") return { ok: false, status: 503, klasse: "temporaer" };
          if (mailModus === "empfaenger") return { ok: false, status: 422, klasse: "dauerhaft", ursache: "empfaenger" };
          return { ok: true };
        },
      };
    });
    vi.doMock("../server/lib/webpush.mjs", async (importOriginal) => {
      const orig = await importOriginal();
      return {
        ...orig,
        sendePush: async (anmeldung, titel, text, ziel, opt) => {
          pushAufrufe.push({ endpoint: anmeldung?.endpoint, titel, text, ziel, opt });
          if (pushModus === "temporaer") return { ok: false, status: 503, klasse: "temporaer" };
          if (pushModus === "erloschen") return { ok: false, status: 410, klasse: "dauerhaft", erloschen: true };
          return { ok: true };
        },
      };
    });

    try {
      vi.useFakeTimers({ toFake: ["Date"] });
      vi.setSystemTime(new Date("2027-01-01T08:00:00.000Z"));
      const { getStore } = await import("../server/lib/ablage.mjs");
      const store = getStore({ name: "centric", consistency: "strong" });
      const B = await import("../server/lib/bestand.mjs");
      const { kontoSchreiben } = await import("../server/lib/konten.mjs");
      const { ablageSchluessel } = await import("../server/lib/codes.mjs");
      const V = await import("../server/lib/versand.mjs");
      const daten = (await import("../server/funktionen/daten.mjs")).default;

      const m0 = synthBetrieb("m-abw", { tarif: "pro" });
      m0.abweichungen["ma-1|2027-01-01"] = "F";
      await B.bestandSchreiben(store, "kunde-abw-prod10", { version: 9, mandanten: [m0] }, { durch: "Setup" });

      // Push-Subscriptions für Leitung & Planung hinterlegen
      for (const pid of ["lt-1", "pl-1", "sv-1"]) {
        await store.setJSON(V.pushSchluessel("kunde-abw-prod10", "m-abw", pid), {
          endpoint: `https://push.beispiel.invalid/${pid}`,
          keys: { p256dh: "p256dh-synthetisch", auth: "auth-synthetisch" },
        });
      }

      await kontoSchreiben(store, ablageSchluessel("PR10-KMA1-0001"), {
        name: "Max Muster",
        bestand: "kunde-abw-prod10",
        rolle: "mitarbeiter",
        person: "ma-1",
        betrieb: 0,
        mandantId: "m-abw",
        angelegt: "2026-12-01T08:00:00.000Z",
      });
      const loginMa = await httpAnfrage(daten, "/api/anmelden", {
        methode: "POST",
        rumpf: { zugangscode: "PR10-KMA1-0001" },
      });
      expect(loginMa.status).toBe(200);
      const tokenMa = loginMa.json.token;

      // 1. Krankmeldung mit hochsensibler Diagnose-Notiz einreichen, während SMTP & Push temporär (503) ausfallen
      const DIAGNOSE_GEHEIM = "Akute Influenza ICD-J10.1 Fieber 39,4 Dr. Beispiel";
      const rMelden = await httpAnfrage(daten, "/api/krankmeldung", {
        methode: "POST",
        token: tokenMa,
        rumpf: {
          aktion: "melden",
          von: "2026-12-31",
          bis: "2027-01-02",
          notiz: DIAGNOSE_GEHEIM,
          clientEventId: "ev-jw-2027-001",
        },
      });
      expect(rMelden.status, rMelden.text).toBe(200);
      const fallId = rMelden.json.fall.id;

      // Idempotente Wiederholung mit derselben clientEventId legt keinen zweiten Fall an
      const rDup = await httpAnfrage(daten, "/api/krankmeldung", {
        methode: "POST",
        token: tokenMa,
        rumpf: {
          aktion: "melden",
          von: "2026-12-31",
          bis: "2027-01-02",
          notiz: DIAGNOSE_GEHEIM,
          clientEventId: "ev-jw-2027-001",
        },
      });
      expect(rDup.status).toBe(200);
      expect(rDup.json.wiederholt).toBe(true);
      expect(rDup.json.fall.id).toBe(fallId);

      // 0-PII-Prüfung über alle ersten Zustellversuche (Mail + Web-Push) und In-App-Mitteilungen
      expect(mailAufrufe.length).toBeGreaterThan(0);
      expect(pushAufrufe.length).toBeGreaterThan(0);
      const verboten = [DIAGNOSE_GEHEIM, "Influenza", "ICD-J10", "Max", "Muster", "ma-1", "2026-12-31", "2027-01-02", "krank"];
      for (const mCall of mailAufrufe) {
        for (const wort of verboten) {
          expect(`${mCall.betreff} ${mCall.text}`.toLowerCase()).not.toContain(wort.toLowerCase());
        }
      }
      for (const pCall of pushAufrufe) {
        expect(pCall.titel).toBe(HINWEIS_TITEL[KRANK_ART]);
        expect(pCall.text).toBe("Bitte in CENTRIC öffnen.");
        for (const wort of verboten) {
          expect(`${pCall.titel} ${pCall.text} ${pCall.ziel}`.toLowerCase()).not.toContain(wort.toLowerCase());
        }
      }
      expect(hinweis({ art: KRANK_ART, titel: DIAGNOSE_GEHEIM, text: "Max Muster" })).toEqual({
        titel: "Neue Meldung zur Abwesenheit",
        text: "Bitte in CENTRIC öffnen.",
      });

      const nachMelden = (await B.bestandLesen(store, "kunde-abw-prod10")).bestand.mandanten[0];
      const krNachrichten = nachMelden.nachrichten.filter((n) => n.art === KRANK_ART);
      expect(krNachrichten.length).toBe(3); // lt-1, pl-1, sv-1
      for (const n of krNachrichten) {
        expect(n.titel).toBe(KRANK_HINWEIS_TITEL);
        expect(n.text).toBe(KRANK_HINWEIS_TEXT);
      }
      for (const zeile of krankBenachrichtigungZeilen({ nachrichten: [] }, nachMelden)) {
        for (const wort of ["Influenza", "Max", "Muster", "ma-1", "lt-1", "pl-1", "sv-1", "2026-12-31"]) {
          expect(zeile).not.toContain(wort);
        }
      }

      // Wegen 503 stehen Wartesätze in zustellwarte: bereit
      const warteVorRueckzug = await store.list({ prefix: "zustellwarte:kunde-abw-prod10:" });
      expect(warteVorRueckzug.blobs.length).toBeGreaterThan(0);

      // 2. Beschäftigter zieht die Krankmeldung zurück, BEVOR nachfassen() die Wiederholung sendet
      mailAufrufe.length = 0;
      pushAufrufe.length = 0;
      mailModus = "ok";
      pushModus = "ok";

      const rZurueck = await httpAnfrage(daten, "/api/krankmeldung", {
        methode: "POST",
        token: tokenMa,
        rumpf: { aktion: "zurueckziehen", id: fallId },
      });
      expect(rZurueck.status, rZurueck.text).toBe(200);
      expect(rZurueck.json.fall.status).toBe(KRANK_STATUS.ZURUECKGEZOGEN);

      // Warteschlange ist geräumt und weder nachfassen() noch ein direkter zustellen()-Aufruf senden verspätete Mails/Pushes!
      const warteNachRueckzug = await store.list({ prefix: "zustellwarte:kunde-abw-prod10:" });
      expect(warteNachRueckzug.blobs).toEqual([]);

      const zukunft = Date.now() + 30 * 60 * 1000;
      await V.nachfassen(store, { jetzt: zukunft });
      const nachRueckStand = (await B.bestandLesen(store, "kunde-abw-prod10")).bestand;
      await V.zustellen(store, {
        raum: "kunde-abw-prod10",
        bestand: nachRueckStand,
        m: nachRueckStand.mandanten[0],
        ids: krNachrichten.map((n) => n.id),
        jetzt: zukunft + 60_000,
      });
      expect(mailAufrufe).toEqual([]);
      expect(pushAufrufe).toEqual([]);

      const stLtMail = await store.get(V.statusSchluessel("kunde-abw-prod10", "m-abw", `n-krank-${fallId}-lt-1`, "mail"), {
        type: "json",
      });
      expect(stLtMail.status).toBe("uebersprungen");

      // 3. Dauerhafte Fehlerbehandlung bei neuem offenen Fall: Push 410 -> erloschen (Abo gelöscht), Mail 422 empfaenger -> gescheitert + Sperre
      mailModus = "empfaenger";
      pushModus = "erloschen";
      const rNeu = krankmeldungMelden(
        nachRueckStand.mandanten[0],
        { personId: "ma-1", rolle: "mitarbeiter" },
        { von: "2027-01-05", bis: "2027-01-05" },
        new Date("2027-01-05T07:00:00.000Z"),
        "km-dauerhaft-1",
      );
      const mMitNeu = krankmeldungMitteilungen(nachRueckStand.mandanten[0], rNeu.mandant, "ma-1", "2027-01-05");
      await B.bestandSchreiben(store, "kunde-abw-prod10", { version: 9, mandanten: [mMitNeu] }, { durch: "Test2" });
      await V.zustellen(store, {
        raum: "kunde-abw-prod10",
        bestand: { version: 9, mandanten: [mMitNeu] },
        m: mMitNeu,
        ids: ["n-krank-km-dauerhaft-1-lt-1"],
      });

      const stPermMail = await store.get(V.statusSchluessel("kunde-abw-prod10", "m-abw", "n-krank-km-dauerhaft-1-lt-1", "mail"), {
        type: "json",
      });
      const stPermPush = await store.get(V.statusSchluessel("kunde-abw-prod10", "m-abw", "n-krank-km-dauerhaft-1-lt-1", "push"), {
        type: "json",
      });
      expect(stPermMail).toMatchObject({ status: "gescheitert", grund: "dauerhaft" });
      expect(stPermPush).toMatchObject({ status: "uebersprungen", grund: "erloschen" });
      expect(await store.get(V.pushSchluessel("kunde-abw-prod10", "m-abw", "lt-1"), { type: "json" })).toBeNull();
    } finally {
      vi.useRealTimers();
      vi.doUnmock("../server/lib/post.mjs");
      vi.doUnmock("../server/lib/webpush.mjs");
      vi.resetModules();
      for (const [k, v] of Object.entries(envSicherung)) {
        if (v === undefined) delete process.env[k];
        else process.env[k] = v;
      }
      await rm(wurzel, { recursive: true, force: true });
    }
  });
});

/* ==========================================================================
   GRUPPE 4 — 63, 73, 83, 84: 60-Tage-Pilot, Hashketten, Job-Idempotenz & Alarm-Fail-Safe
   ========================================================================== */
describe("PROD-10 Gruppe 4 (63, 73, 83, 84): 60-Tage-Pilot, Audit-Hashketten, Hintergrundjob-Idempotenz & CENTRIC_ALARM_WEBHOOK Fail-Safe", () => {
  afterEach(() => {
    unterlagenFuerPruefungen(FREIGEGEBENE_UNTERLAGEN);
  });

  it("63 — 60-Tage-Pilot über den Jahreswechsel 2026-12-15 -> 2027-02-13: Tag 1..60 kostenfrei, Tag 61 abgelaufen ohne Auto-Umwandlung", () => {
    expect(PILOT_FREITAGE).toBe(60);
    expect(TESTTAGE).toBe(30);
    expect(SELBSTBUCHUNG_FREIGEGEBEN).toBe(false);

    // Start 2026-12-15: 17 Tage im Dez + 31 Tage im Jan + 12 Tage im Feb = Tag 60 am 2027-02-12, Tag 61 am 2027-02-13
    expect(testphaseTagAusDatum("2026-12-15", "2027-01-01")).toBe(18);
    expect(testphaseTagAusDatum("2026-12-15", "2027-02-12")).toBe(60);
    expect(testphaseTagAusDatum("2026-12-15", "2027-02-13")).toBe(61);

    const tag60 = testphaseZustand({ istPilot: true, startDatum: "2026-12-15", stichtag: "2027-02-12" });
    expect(tag60).toMatchObject({ aktiv: true, abgelaufen: false, tagNr: 60, restTage: 0, automatischeUmwandlung: false });

    const tag61 = testphaseZustand({ istPilot: true, startDatum: "2026-12-15", stichtag: "2027-02-13" });
    expect(tag61).toMatchObject({ aktiv: false, abgelaufen: true, tagNr: 61, restTage: 0, automatischeUmwandlung: false });

    // Ungültige Datumsangaben schalten fail-closed keine Gratisphase frei
    expect(testphaseZustand({ istPilot: true, startDatum: "2026-02-30", stichtag: "2027-01-01" }).aktiv).toBe(false);

    // Preisrechnung: im Pilotfenster (Tag 60) Grundtarif + Pakete + Intelligence = 0 €; Nachbuchung bleibt separat berechenbar
    const prTag60 = preisRechnen(PREISVERSION_2027, {
      tarif: "pro",
      planer: 2,
      standortPersonen: [25],
      pakete: ["industrie", "logistik"],
      intelligence: "assist",
      testphase: { istPilot: true, startDatum: "2026-12-15", stichtag: "2027-02-12" },
    });
    expect(prTag60.gesamt).toBe(0);
    expect(prTag60.testbetrieb).toBe(true);

    const prTag61 = preisRechnen(PREISVERSION_2027, {
      tarif: "pro",
      planer: 2,
      standortPersonen: [25],
      pakete: ["industrie", "logistik"],
      intelligence: "assist",
      testphase: { istPilot: true, startDatum: "2026-12-15", stichtag: "2027-02-13" },
    });
    expect(prTag61.testbetrieb).toBe(false);
    expect(prTag61.gesamt).toBe(0);
    expect(prTag61.testphase).toMatchObject({
      modus: "pilot",
      tagNr: 61,
      aktiv: false,
      abgelaufen: true,
      status: "klaerung_erforderlich",
      automatischeUmwandlung: false,
    });

    // Nach Ablauf (Tag 61) ohne ausdrückliche Vertragsaktivierung: Selbstbuchung bleibt gesperrt und Vertragsstatus 'testbetrieb' sperrt Produktivabrechnung (409)
    const pilotMandant = synthBetrieb("m-pilot-60", { tarif: "pro", pakete: ["industrie"] });
    pilotMandant.preisgestaltung = {
      pilot: {
        seit: "2026-12-15",
        von: "Betreiber",
        grund: "Synthetischer 60-Tage-Pilot",
      },
    };
    expect(sonderfall(pilotMandant, "2027-02-13")).toContain("Pilotbetrieb");
    const pilotVertrag = vertragAnlegen({
      raum: "r-pilot-60",
      mandantId: "m-pilot-60",
      heute: "2026-12-15",
      durch: "betreiber:1",
    });
    expect(pilotVertrag.ok).toBe(true);
    const abr = abrechnungPruefen(pilotVertrag.vertrag);
    expect(abr.ok).toBe(false);
    expect(abr.status).toBe(409);
  });

  it("73 — Audit-Hashketten (Löschbuch, Regelregister, Vertragsstatus, Vertragsannahme): Integrität & Manipulationsschutz", () => {
    expect(LOESCHWIRKUNG_FREIGEGEBEN).toBe(false);
    expect(REGELREGISTER_WIRKSAM).toBe(false);
    expect(LOESCHUNG_DURCH_VERTRAGSENDE).toBe(false);
    expect(FREIGEGEBENE_UNTERLAGEN).toBeNull();

    // 1. Löschbuch-Hashkette & Siegel über Jahreswechsel
    const buch = loeschbuchNeu();
    expect(eintragAnhaengen(buch, { art: "person", raum: "r1", mandantId: "m1", personId: "p1" }, "2026-12-31", PFEFFER_TEST)).toBe(true);
    expect(eintragAnhaengen(buch, { art: "loeschlauf", raum: "r1", mandantId: "m1", tag: "2027-01-01" }, "2027-01-01", PFEFFER_TEST)).toBe(true);
    // Idempotenz: gleicher Eintrag wird nicht doppelt angehängt
    expect(eintragAnhaengen(buch, { art: "person", raum: "r1", mandantId: "m1", personId: "p1" }, "2027-01-01", PFEFFER_TEST)).toBe(false);
    buch.siegel = loeschbuchSiegel(buch, PFEFFER_TEST);
    expect(loeschbuchPruefen(buch, PFEFFER_TEST)).toBe(buch);

    // Manipulation: falscher Pfeffer, Kürzung (Truncation), Vor-Hash-Bruch
    expect(() => loeschbuchPruefen(buch, "falscher-pfeffer-nur-zum-pruefen")).toThrow();
    const gekuerzt = structuredClone(buch);
    gekuerzt.eintraege.pop();
    expect(() => loeschbuchPruefen(gekuerzt, PFEFFER_TEST)).toThrow();
    const gebrochen = structuredClone(buch);
    gebrochen.eintraege[1].vor = "0".repeat(64);
    expect(() => loeschbuchPruefen(gebrochen, PFEFFER_TEST)).toThrow();

    // 2. Regelregister-Hashkette (Karenz >= 30 Tage über Jahreswechsel)
    expect(KARENZ_TAGE).toBe(30);
    const ant = antragPruefen(
      {
        name: "plandaten",
        status: "bestaetigt",
        monate: 36,
        begruendung: "Synthetische Dokumentationsprüfung zum Jahreswechsel 2027",
        rechtsgrundlage: {
          quelle: "ArbZG",
          fundstelle: "§ 16 Abs. 2",
          fassung: "2026",
          geprueftAm: "2026-12-31",
        },
        gueltigAb: "2027-02-01",
      },
      { register: registerLeer(), heute: "2026-12-31" },
    );
    expect(ant.ok).toBe(true);
    const vor = auswirkungsvorschau([], ant.antrag, { heute: "2026-12-31", sperren: new Set() });
    const ang = aenderungAnwenden(registerLeer(), ant.antrag, vor, {
      heute: "2026-12-31",
      durch: "betreiber-1",
    });
    expect(ang.ok).toBe(true);
    expect(registerPruefen(ang.register)).toEqual({ ok: true });
    const regManip = structuredClone(ang.register);
    regManip.historie[0].begruendung = "Nachträglich manipulierter Begründungstext";
    expect(registerPruefen(regManip).ok).toBe(false);

    // 3. Vertragsstatus-Hashkette über Jahreswechsel 2026-12-31 -> 2027-01-01
    const vStart = vertragAnlegen({ raum: "r1", mandantId: "m1", heute: "2026-12-15", durch: "betreiber:1" });
    expect(vStart.ok).toBe(true);
    const vAktiv = statusWechseln(vStart.vertrag, {
      nach: "aktiv",
      am: "2027-01-01",
      heute: "2027-01-01",
      durch: "betreiber:1",
      vertragsbeginn: "2027-01-01",
    });
    expect(vAktiv.ok).toBe(true);
    expect(vertragPruefen(vAktiv.vertrag)).toEqual({ ok: true });
    const vManip = structuredClone(vAktiv.vertrag);
    vManip.vertragsbeginn = "2027-02-01"; // Kopffeld weicht von Historie ab
    expect(vertragPruefen(vManip).ok).toBe(false);

    // 4. Vertragsannahme-Hashkette
    const doks = [
      { id: "agb", sha256: "a".repeat(64) },
      { id: "avv", sha256: "b".repeat(64) },
    ];
    unterlagenFuerPruefungen({ fassung: "2027-01", dokumente: doks });
    const k1 = annehmen([], {
      person: "lt-1",
      am: "2026-12-31T18:00:00Z",
      fassung: "2027-01",
      dokumente: doks,
      vertretungsberechtigt: true,
    });
    expect(k1.ok).toBe(true);
    const k2 = kuendigen(k1.kette, {
      person: "lt-1",
      am: "2027-01-01T09:00:00Z",
      heute: "2027-01-01",
      vertrag: vAktiv.vertrag,
      vertretungsberechtigt: true,
    });
    expect(k2.ok).toBe(true);
    expect(kettePruefen(k2.kette)).toBe(true);
    const kLuecke = structuredClone(k2.kette);
    kLuecke[1].nr = 3;
    expect(kettePruefen(kLuecke)).toBe(false);
  });

  it("83 — Hintergrundjobs (tarifRabattLauf, nachfassen, zustellungAufraeumen, verfallLauf) sind über 2027-01-01 strikt idempotent", async () => {
    const wurzel = await mkdtemp(path.join(tmpdir(), "centric-prod10-g4j-"));
    const alt = {
      CENTRIC_DATEN: process.env.CENTRIC_DATEN,
      CENTRIC_ABLAGE: process.env.CENTRIC_ABLAGE,
      CENTRIC_PFEFFER: process.env.CENTRIC_PFEFFER,
      CENTRIC_LOHN_FREIGABE_PERSON: process.env.CENTRIC_LOHN_FREIGABE_PERSON,
    };
    process.env.CENTRIC_DATEN = wurzel;
    process.env.CENTRIC_ABLAGE = "dateien";
    process.env.CENTRIC_PFEFFER = PFEFFER_TEST;
    process.env.CENTRIC_LOHN_FREIGABE_PERSON = "true";

    try {
      const { getStore } = await import("../server/lib/ablage.mjs");
      const store = getStore({ name: "centric", consistency: "strong" });
      const B = await import("../server/lib/bestand.mjs");
      const V = await import("../server/lib/versand.mjs");

      const m = synthBetrieb("m-jobs", { tarif: "pro" });
      // Wartendes Lohnfreigabe-Einzelrecht, dessen 30-Tage-Wartezeit vor 2027-01-01 verfallen ist
      const pl = m.personen.find((p) => p.id === "pl-1");
      pl.lohnfreigabe = {
        am: "2026-11-15T08:00:00.000Z",
        von: "lt-1",
        betreiberFreigabe: { status: "ausstehend", seit: "2026-11-15" },
      };
      await B.bestandSchreiben(store, "kunde-jobs", { version: 9, mandanten: [m] }, { durch: "Setup" });

      const jetzt = new Date("2027-01-01T00:05:00.000Z");
      const jetztMs = jetzt.getTime();

      // 1. verfallLauf: erster Lauf lässt wartendes Recht verfallen (1), zweiter Lauf ändert nichts (0)
      const vf1 = await verfallLauf(store, { jetzt });
      const vf2 = await verfallLauf(store, { jetzt });
      expect(vf1.verfallen).toBe(1);
      expect(vf2.verfallen).toBe(0);

      // 2. tarifRabattLauf: doppelter Lauf am 2027-01-01 erzeugt 0 Duplikate und wirft nie
      const loggerStumm = { log: () => {}, error: () => {} };
      const tr1 = await tarifRabattLauf(store, { jetzt, stichtag: "2027-01-01", logger: loggerStumm });
      const tr2 = await tarifRabattLauf(store, { jetzt, stichtag: "2027-01-01", logger: loggerStumm });
      expect(tr1.ok).toBe(true);
      expect(tr2.ok).toBe(true);
      expect(tr2.rabatte?.neuErzeugt || 0).toBe(0);

      // 3. nachfassen & zustellungAufraeumen: doppelter Lauf ist idempotent
      const nf1 = await V.nachfassen(store, { jetzt: jetztMs });
      const nf2 = await V.nachfassen(store, { jetzt: jetztMs });
      expect(nf1).toEqual({ geprueft: 0, angestossen: 0, entfallen: 0, fehler: 0 });
      expect(nf2).toEqual({ geprueft: 0, angestossen: 0, entfallen: 0, fehler: 0 });

      await store.setJSON("zustellquote:kunde-jobs:m-jobs:2026-12-31:b-1", { zeit: "2026-12-31T10:00:00.000Z" });
      const ar1 = await V.zustellungAufraeumen(store, { jetzt: jetztMs });
      const ar2 = await V.zustellungAufraeumen(store, { jetzt: jetztMs });
      expect(ar1.kontingent).toBe(1);
      expect(ar2.kontingent).toBe(0);
      expect(ar2.fehler).toBe(0);
    } finally {
      for (const [k, v] of Object.entries(alt)) {
        if (v === undefined) delete process.env[k];
        else process.env[k] = v;
      }
      await rm(wurzel, { recursive: true, force: true });
    }
  });

  it("84 (UB-06) — CENTRIC_ALARM_WEBHOOK & Sicherungs-/Wiederherstellungsalarme: Fail-Safe wenn ungesetzt & SSRF-Schutz in alarm-probe", async () => {
    const wurzel = await mkdtemp(path.join(tmpdir(), "centric-prod10-g4a-"));
    const altWebhook = process.env.CENTRIC_ALARM_WEBHOOK;
    delete process.env.CENTRIC_ALARM_WEBHOOK;

    const fetchOrig = globalThis.fetch;
    const netzAufrufe = [];
    globalThis.fetch = async (url, opt) => {
      netzAufrufe.push({ url, opt });
      throw new Error("Unerwarteter Netzaufruf im Fail-Safe-Test");
    };

    try {
      // 1. Standard (CENTRIC_ALARM_WEBHOOK ungesetzt): leer, URL_LEER, kein Wurf, kein Netzaufruf
      expect(alarmEinstellungen().webhook).toBe("");
      expect(alarmWebhookUrlPruefen("")).toEqual({ ok: false, grund: "URL_LEER" });
      expect(alarmWebhookUrlPruefen("   ")).toEqual({ ok: false, grund: "URL_LEER" });
      expect(alarmWebhookUrlPruefen("http://alarm.example.org/hook")).toEqual({ ok: false, grund: "NUR_HTTPS" });
      const urlMitZugang = ["https://", "nutzer", ":", "nur-zum-pruefen", "@alarm.example.org/hook"].join("");
      expect(alarmWebhookUrlPruefen(urlMitZugang)).toEqual({
        ok: false,
        grund: "ZUGANGSDATEN_IN_URL",
      });
      expect(alarmWebhookUrlPruefen("https://alarm.example.org/hook?token=1")).toEqual({
        ok: false,
        grund: "QUERY_ODER_HASH_VERBOTEN",
      });
      for (const ssrf of [
        "https://127.0.0.1:8443/hook",
        "https://localhost/hook",
        "https://169.254.169.254/latest/meta-data",
        "https://10.0.0.5/hook",
        "https://[::1]/hook",
        "https://0x7f000001/hook",
      ]) {
        expect(alarmWebhookUrlPruefen(ssrf), ssrf).toEqual({ ok: false, grund: "ZIEL_NICHT_ERLAUBT" });
      }

      // webhookSender & kanaeleSender ohne eingerichteten Kanal: kein Wurf, 0 fetch-Aufrufe
      const errSpy = vi.spyOn(console, "error").mockImplementation(() => {});
      const warnSpy = vi.spyOn(console, "warn").mockImplementation(() => {});
      try {
        await webhookSender("")({ dienst: "CENTRIC", art: "alarm", stufe: "kritisch", betroffen: ["sicherung"], zeit: "2027-01-01T00:00:00Z" });
        const leerStore = { get: async () => null, setJSON: async () => {} };
        const sender = kanaeleSender({ store: leerStore, webhook: null });
        await sender({ dienst: "CENTRIC", art: "alarm", stufe: "warnung", betroffen: ["sicherung"], zeit: "2027-01-01T00:00:00Z" });
      } finally {
        errSpy.mockRestore();
        warnSpy.mockRestore();
      }
      expect(netzAufrufe).toEqual([]);

      // 2. werkzeug/alarm-probe.mjs: Fail-Safe wenn CENTRIC_ALARM_WEBHOOK leer ODER auf privates/lokales SSRF-Ziel zeigt!
      expect(zielHost("https://alarm.example.org:8443/pfad")).toBe("alarm.example.org:8443");
      for (const env of [
        {},
        { CENTRIC_ALARM_WEBHOOK: "" },
        { CENTRIC_ALARM_WEBHOOK: "https://127.0.0.1:8443/geheim" },
        { CENTRIC_ALARM_WEBHOOK: "https://localhost/geheim" },
        { CENTRIC_ALARM_WEBHOOK: "https://169.254.169.254/latest/meta-data" },
        { CENTRIC_ALARM_WEBHOOK: "https://[::1]:8443/geheim" },
      ]) {
        const ausgaben = [];
        const probeFetch = vi.fn(async () => ({ ok: true, status: 200 }));
        const code = await probeLauf({
          argv: ["--senden"],
          env,
          holen: probeFetch,
          ausgabe: (z) => ausgaben.push(z),
          jetzt: Date.parse("2027-01-01T00:00:00Z"),
        });
        expect(code, JSON.stringify(env)).toBe(2);
        expect(probeFetch).not.toHaveBeenCalled();
        expect(ausgaben.join("\n")).not.toContain("/geheim");
        expect(ausgaben.join("\n")).not.toContain("meta-data");
      }

      // 3. Backup-/Restore-Alarm (sicherung-alarm.mjs): Trockenlauf ohne Mailkanal & Lenovo-Dateikanal erkennen überfällige Sicherung/Probe fail-safe
      const statusVerz = path.join(wurzel, "status");
      const zustandServer = path.join(wurzel, "zustand-server");
      const zustandLenovo = path.join(wurzel, "zustand-lenovo");
      await mkdir(statusVerz, { recursive: true });
      const jetztAlarm = Date.parse("2027-01-01T08:00:00.000Z");
      const veraltetIso = "2026-12-29T01:00:00.000Z";
      await writeFile(
        path.join(statusVerz, "sicherung.json"),
        JSON.stringify({ zeit: veraltetIso, letzte_erfolgreiche: veraltetIso, ergebnis: "fehler" }),
      );

      const srv = await serverLauf({
        statusVerz,
        zustandVerz: zustandServer,
        jetzt: jetztAlarm,
        kanaele: [],
        senden: false,
      });
      expect(srv.rc).toBe(0);
      expect(srv.lagebericht.modus).toBe("trocken");
      expect(srv.befunde.some((b) => b.id.startsWith("sicherung:"))).toBe(true);

      const abholungDatei = path.join(wurzel, "abholung.json");
      await writeFile(abholungDatei, JSON.stringify({ zeit: veraltetIso, letzte_erfolgreiche: veraltetIso, ergebnis: "fehler" }));
      const len = await lenovoLauf({
        abholungStatus: abholungDatei,
        lageberichtDatei: path.join(zustandServer, "lagebericht.json"),
        zustandVerz: zustandLenovo,
        abruf: "ok",
        timer: "aktiv",
        erwartet: true,
        jetzt: jetztAlarm,
        kanaele: [dateiKanal({ verz: zustandLenovo })],
        senden: true,
      });
      expect(len.rc).toBe(0);
      expect(len.befunde.some((b) => b.id.startsWith("abholung:"))).toBe(true);
      expect(netzAufrufe).toEqual([]);
    } finally {
      globalThis.fetch = fetchOrig;
      if (altWebhook === undefined) delete process.env.CENTRIC_ALARM_WEBHOOK;
      else process.env.CENTRIC_ALARM_WEBHOOK = altWebhook;
      await rm(wurzel, { recursive: true, force: true });
    }
  });
});
