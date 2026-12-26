/* ==========================================================================
   SURGE W09 — End-to-End-Abnahme Branchenpakete 1–4 (Pflege, Sicherheit, Klinik, Industrie)

   Eigenständige, deterministische End-to-End-Prüfsuite über den echten
   Anwendungs- und Serverkern ohne Mocks der Fachlogik:
     - Echte HTTP-Handler (`server/funktionen/daten.mjs` und
       `server/funktionen/branchenregelwerke.mjs`) gegen isolierte Dateiablage
       (`CENTRIC_ABLAGE=dateien`), echte Konten/Sitzungen (`/api/anmelden`,
       Bearer-Tokens), ETag-Konfliktschutz (409), Stempelpfad (`/api/stempeln`),
       Monatsabschluss (`/api/monatsabschluss`), Wachbuch (`POST /api/wachbuch`),
       Objektbericht (`GET /api/objektbericht`, JSON + CSV) und Branchenregelwerke
       (`GET/POST /api/branchenregelwerke`).
     - Alle 4 Kern-Branchenpakete (BP 1 Pflege, BP 2 Sicherheit, BP 3 Klinik,
       BP 4 Industrie) inkl. 2027-Aliase (`pflegeeinrichtungen`, `krankenhaus`),
       Inklusivregel (`klinik` enthält `pflege` ohne Doppelberechnung) und
       strikter Tarifdurchsetzung (`pruefeTarifZugriff`, Modus „strikt“).
     - Besetzungs- und Qualifikationsregeln (`einteilungsBefunde`,
       `hindernisBefunde`, `sperrtBefund === false`, § 43b SGB XI, § 113c PeBeM,
       § 34a GewO, Postenwechsel, Alleinarbeit, Funktionsdienst, Rotation,
       Anlagen-Mindestbesetzung & Feiertagsausnahme, Maschinenqualifikation).
     - Schichtmodelle (`MODELLE`, `modellFuerBranche`, `modellPruefen`,
       `kontiKennzahlen`, `versatzVorschlag`, `jahresabgleich`,
       Geteilter Dienst mit 2 Stempelpaaren, Bereitschafts-/Rufbereitschaftsstufen).
     - Zuschläge (`TARIFWERKE` TVöD-P, TVöD-K, AVR Caritas, Gesetzlich;
       `zuschlagStunden`, `zuschlagWert`, `zuschlagTagAddieren`, Sonn-/Feiertags-
       Exklusivität, Nachtfenster, 2. Abschnitt geteilter Dienste,
       Einfrieren im Monatsabschluss und fail-closed `prozent: null`).
     - Rollen- & Sichtprüfungen (`leitung`, `planer`, `subplaner`,
       `mitarbeiter`, `betriebsrat`, `demo`) inkl. React-SSR aller BP-1–4-Ansichten.

   Ausschließlich synthetische Testdaten, keine echten Personendaten, kein Netz.
   ========================================================================== */
// zeit-ok: deterministische Systemuhr über vi.useFakeTimers({ toFake: ["Date"] }) für Tagesfenster, Stempel und Stichtage.
import { describe, it, expect, beforeAll, afterAll, vi } from "vitest";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";

import {
  BRANCHENMODULE,
  modulAktiv,
  modulGebucht,
  modulZustand,
  pruefeModulRegistry,
  pruefeModulStatus,
} from "../server/lib/branchenmodule.mjs";
import { REGELN_BRANCHEN, pruefeBranchenkatalog } from "../server/lib/branchenkatalog.mjs";
import {
  PAKET_FREIGABEN,
  PAKET_MERKMALE,
  istPaketAlias,
  kanonischesPaket,
  paketBuchbar,
  paketZustand,
} from "../server/lib/paketstand.mjs";
import { kannMerkmal } from "../server/lib/paketliste.mjs";
import { pruefeTarifZugriff, TARIF_FEHLERCODES } from "../server/lib/tarifzugriff.mjs";
import { AKTUELLE_PREISVERSION } from "../server/lib/preise.mjs";
import { SELBSTBUCHUNG_FREIGEGEBEN, monatsRechnung } from "../server/lib/selbstbuchung.mjs";
import { REGELREGISTER_WIRKSAM } from "../server/lib/regelregister.mjs";
import {
  vorlageFuerBranchenpaket,
  validiereBranchenregelwerk,
  regelwerkWirkungStatus,
} from "../server/lib/branchenregelwerke.mjs";
import { einteilungsBefunde } from "../server/lib/fachpruefung.mjs";
import { hindernisBefunde } from "../server/lib/engine/einsatz.mjs";
import { qualGueltig } from "../server/lib/engine/plan.mjs";
import { sperrtBefund } from "../server/lib/bestaetigungen.mjs";
import { istZeitFuer } from "../server/lib/istdaten.mjs";

import { bereichsLage } from "../server/lib/modul-bereichsplan.mjs";
import { pflegeVerteilung } from "../server/lib/modul-pflegequal.mjs";
import { PEBEM_STANDARD_VERSIONEN, bewertePebemEinheit } from "../server/lib/modul-pebem.mjs";
import { postenLage, alleinarbeitHinweis } from "../server/lib/modul-posten.mjs";
import { s34aBranche, s34aEinrichten, s34aNachweise } from "../server/lib/s34a.mjs";
import {
  bereitschaftAnrechnung,
  bereitschaftWochenBefunde,
  bereitschaftRuheBefunde,
} from "../server/lib/modul-bereitschaftsdienst.mjs";
import { rotationUnbestaetigt, einheitAm as rotationEinheitAm } from "../server/lib/modul-rotation.mjs";
import { anlageLaeuft } from "../server/lib/modul-anlagen.mjs";
import { qualifikationsMatrix, anlagenMerkmale } from "../server/lib/modul-maschinenqual.mjs";
import { MODELLE_FELD } from "../server/lib/schichtzuordnung.mjs";
import {
  kontiKennzahlen,
  versatzVorschlag,
  jahresabgleich,
  kontiHinweise,
} from "../server/lib/modul-kontimodelle.mjs";

import {
  mandantPaketkosten,
  zustimmungErfassen,
  paketPositionen,
  paketSchalten,
} from "../src/paketlogik.js";
import { anwenden as tarifwerkAnwenden, vorlagenFuer } from "../src/tarifwerke.js";
import {
  DEMO_KENNUNGEN,
  DIENST_VORLAGEN,
  MODELLE,
  modellFuerBranche,
  modellPruefen,
  zuschlagStunden,
  zuschlagWert,
} from "../src/lib/fachlogik.js";
import { kompetenzStand } from "../src/regelwerk.js";
import { darf } from "../src/lib/berechtigung.js";

import { BranchenModule } from "../src/module/kern.jsx";
import { BereichsUebersicht } from "../src/module/bereichsplan.jsx";
import { PflegeVerteilung } from "../src/module/pflegequal.jsx";
import { PostenUebersicht } from "../src/module/posten.jsx";
import { WachbuchTages } from "../src/module/wachbuch.jsx";
import { ObjektberichtVorschau } from "../src/module/objektbericht.jsx";
import { BereitschaftsUebersicht } from "../src/module/bereitschaftsdienst.jsx";
import { FunktionsUebersicht } from "../src/module/funktionsdienst.jsx";
import { AbschnittsAnzeige } from "../src/module/geteilterdienst.jsx";
import { AnlagenUebersicht } from "../src/module/anlagen.jsx";
import { AnlagenPflege } from "../src/module/anlagen-pflege.js";
import { QualifikationsMatrix } from "../src/module/maschinenqual.jsx";
import { KontiAssistent } from "../src/module/kontimodelle.jsx";
import { darfKontiUebernehmen, kontiAlsSchichtmodell } from "../src/module/kontimodelle-uebernehmen.js";

const JETZT_BASIS = "2026-12-14T09:00:00.000Z";
const HEUTE = "2026-12-14"; // Montag
const DI = "2026-12-15";    // Dienstag
const MI = "2026-12-23";    // Mittwoch
const FEIERTAG = "2026-12-25"; // 1. Weihnachtstag (Freitag)
const SA_DEZ = "2026-12-26";   // 2. Weihnachtstag (Samstag, Feiertag)
const SO_DEZ = "2026-12-27";   // Sonntag

const BP1_4 = Object.freeze(["pflege", "sicherheit", "klinik", "industrie"]);
const BP1_4_MODULE = Object.freeze({
  pflege: ["bereichsplan", "pflegequal"],
  sicherheit: ["posten", "wachbuch", "objektbericht"],
  klinik: ["bereitschaftsdienst", "geteilterdienst", "funktionsdienst", "rotation", "bereichsplan", "pflegequal"],
  industrie: ["anlagen", "maschinenqual", "kontimodelle"],
});
const MODUL_ZU_TARIFFUNKTION = Object.freeze({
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
});

const FRUEH = { id: "F", name: "Früh", start: "06:00", ende: "14:00", pause: 30, mindest: { mo_do: 0, fr: 0, sa: 0, so: 0 } };
const SPAET = { id: "S", name: "Spät", start: "14:00", ende: "22:00", pause: 30, mindest: { mo_do: 0, fr: 0, sa: 0, so: 0 } };
const NACHT = { id: "N", name: "Nacht", start: "22:00", ende: "06:00", pause: 30, mindest: { mo_do: 0, fr: 0, sa: 0, so: 0 } };

const WIRT = "127.0.0.1:3000";
const ADMIN = "w09-bp14-verwaltung-nur-zum-pruefen-0123456789";

let wurzel;
let laden;
let datenHandler;
let branchenregelwerkeHandler;
let kontoSchreiben;
let ablageSchluessel;
let sitzungAnlegen;
let B;
let ipZaehler = 0;

function naechsteIp() {
  ipZaehler += 1;
  return `10.90.${Math.floor(ipZaehler / 240) % 250}.${(ipZaehler % 240) + 1}`;
}

async function httpAufruf(handler, pfad, { methode = "POST", rumpf, token } = {}) {
  const kopf = {
    host: WIRT,
    origin: `http://${WIRT}`,
    "x-forwarded-for": naechsteIp(),
  };
  if (methode !== "GET") kopf["content-type"] = "application/json";
  if (token) kopf.authorization = `Bearer ${token}`;
  const req = new Request(`http://${WIRT}${pfad}`, {
    method: methode,
    headers: kopf,
    ...(methode === "GET" ? {} : { body: JSON.stringify(rumpf ?? {}) }),
  });
  const res = await handler(req, {});
  const roh = await res.text();
  let json = {};
  try {
    json = JSON.parse(roh);
  } catch {
    /* CSV oder Nicht-JSON-Antwort */
  }
  return { status: res.status, headers: res.headers, roh, ...json };
}

const api = (pfad, opt) => httpAufruf(datenHandler, pfad, opt);
const apiRegelwerke = (pfad, opt) => httpAufruf(branchenregelwerkeHandler, pfad, opt);

const bauePerson = (id, rolle, einheit = "e1", extra = {}) => ({
  id,
  vorname: `Vor${id}`,
  nachname: `Nach${id}`,
  rolle,
  bereich: rolle === "mitarbeiter" || rolle === "subplaner" ? einheit : "ALLE",
  status: "aktiv",
  wochenstunden: 38.5,
  eintritt: "2022-01-01",
  qualifikationen: [],
  zugehoerigkeit: [{ ab: "2022-01-01", einheitId: einheit }],
  ...extra,
});

async function raumAnlegen(raum, mandant) {
  await B.bestandSchreiben(
    laden(),
    raum,
    { version: 9, stand: 1, session: null, mandanten: [mandant] },
    { durch: "Pruefung-W09" },
  );
}

async function anmeldenUeberCode(raum, code, rolle, personId, mandantId = "m-1", extra = {}) {
  await kontoSchreiben(laden(), ablageSchluessel(code), {
    name: `Pruefung ${personId}`,
    bestand: raum,
    rolle,
    person: personId,
    betrieb: 0,
    mandantId,
    angelegt: "2026-01-01T00:00:00.000Z",
    ...extra,
  });
  const res = await api("/api/anmelden", { rumpf: { zugangscode: code } });
  expect(res.status, res.roh).toBe(200);
  expect(res.token).toBeTruthy();
  return res.token;
}

async function tokenDirekt(raum, rolle, personId, mandantId = "m-1", extra = {}) {
  const s = await sitzungAnlegen(
    {
      bestand: raum,
      name: `Direkt ${personId}`,
      rolle,
      person: personId,
      betrieb: 0,
      mandantId,
      einheit: null,
      zweifaktor: true,
      ...extra,
    },
    90 * 24 * 60 * 60 * 1000,
  );
  return s.token;
}

const bestandHolen = (token) => api("/api/bestand", { methode: "GET", token });
const bestandSpeichern = (token, gelesen, mutiere) => {
  const kopie = JSON.parse(JSON.stringify(gelesen.bestand));
  mutiere(kopie.mandanten[0], kopie);
  return api("/api/bestand", {
    methode: "PUT",
    token,
    rumpf: { bestand: kopie, etag: gelesen.etag },
  });
};

beforeAll(async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date(JETZT_BASIS));
  wurzel = await mkdtemp(path.join(tmpdir(), "centric-surge-w09-bp14-"));
  Object.assign(process.env, {
    CENTRIC_DATEN: wurzel,
    CENTRIC_ABLAGE: "dateien",
    CENTRIC_PFEFFER: "pfeffer-w09-nur-zum-pruefen-0123456789",
    CENTRIC_ADMIN: ADMIN,
  });
  const { getStore } = await import("../server/lib/ablage.mjs");
  laden = () => getStore({ name: "centric", consistency: "strong" });
  const schutz = await import("../server/lib/schutz.mjs");
  for (const art of Object.keys(schutz.GRENZEN)) {
    schutz.GRENZEN[art] = { ...schutz.GRENZEN[art], versuche: 100000 };
  }
  datenHandler = (await import("../server/funktionen/daten.mjs")).default;
  branchenregelwerkeHandler = (await import("../server/funktionen/branchenregelwerke.mjs")).default;
  ({ kontoSchreiben } = await import("../server/lib/konten.mjs"));
  ({ ablageSchluessel } = await import("../server/lib/codes.mjs"));
  ({ sitzungAnlegen } = await import("../server/lib/sitzungen.mjs"));
  B = await import("../server/lib/bestand.mjs");
});

afterAll(async () => {
  vi.setSystemTime(new Date(JETZT_BASIS));
  vi.useRealTimers();
  if (wurzel) await rm(wurzel, { recursive: true, force: true });
});

/* ==========================================================================
   1. BP 1–4 VERTRAG, ISOLATION, ALIASE, INKLUSIVREGEL & HARTE GATES
   ========================================================================== */
describe("W09-0: BP 1–4 Vertragsintegrität, 4×12-Isolationsmatrix, Aliase & harte Gates", () => {
  it("hält alle harten Sicherheits-Gates geschlossen und bewahrt DEMO_KENNUNGEN", () => {
    expect(SELBSTBUCHUNG_FREIGEGEBEN).toBe(false);
    expect(REGELREGISTER_WIRKSAM).toBe(false);
    expect(DEMO_KENNUNGEN).toEqual(["m-nordwacht", "m-lindenhof", "m-steinbach"]);
    expect(pruefeModulRegistry(BRANCHENMODULE, { regelIds: REGELN_BRANCHEN.map((r) => r.id) })).toEqual([]);
    expect(pruefeModulStatus(BRANCHENMODULE)).toEqual([]);
    expect(pruefeBranchenkatalog(REGELN_BRANCHEN)).toEqual([]);
  });

  it("führt BP 1–4 auf Zustand 5 (buchbar), löst Aliase bidirektional auf und verhindert Klinik/Pflege-Doppelberechnung", () => {
    for (const pid of BP1_4) {
      expect(paketZustand(pid), pid).toBe(5);
      expect(paketBuchbar(pid), pid).toBe(true);
      expect(PAKET_FREIGABEN[pid].stufe, pid).toBe("buchbar");
    }
    expect(istPaketAlias("pflegeeinrichtungen")).toBe(true);
    expect(kanonischesPaket("pflegeeinrichtungen")).toBe("pflege");
    expect(istPaketAlias("krankenhaus")).toBe(true);
    expect(kanonischesPaket("krankenhaus")).toBe("klinik");

    /* Klinik enthält alle Pflege-Merkmale ohne eigene Pflege-Rechnungsposition */
    for (const merkmal of PAKET_MERKMALE.pflege) {
      expect(PAKET_MERKMALE.klinik).toContain(merkmal);
    }

    const mBeide = {
      id: "m-inkl",
      tarif: "basis",
      preisversion: AKTUELLE_PREISVERSION,
      pakete: ["krankenhaus", "pflegeeinrichtungen"],
      paketZustimmungen: [],
      paketGrundlage: [],
      preisgestaltung: {},
      standorte: [{ id: "st1", name: "Haus 1" }],
      personen: [bauePerson("l1", "leitung")],
    };
    const zKlinik = zustimmungErfassen(mBeide, "krankenhaus", "2026-12-10", "Leitung");
    const zPflege = zustimmungErfassen(mBeide, "pflegeeinrichtungen", "2026-12-10", "Leitung");
    expect(zKlinik.ok).toBe(true);
    expect(zPflege.ok).toBe(true);
    mBeide.paketZustimmungen = [zKlinik.eintrag, zPflege.eintrag];

    const kosten = mandantPaketkosten(mBeide, 0, BRANCHENMODULE, PAKET_FREIGABEN, "2027-01-01");
    expect(kosten.enthalten.map((p) => p.id)).toEqual(["pflege"]);
    expect(kosten.zahlend.map((p) => p.id)).toEqual(["klinik"]);

    const pos = paketPositionen({
      pakete: kosten.gewaehlt,
      paketeFrei: kosten.frei,
      paketeNichtBerechnet: kosten.nichtBerechnet,
      paketeEnthalten: kosten.enthalten,
      paketeZahlend: kosten.zahlend,
      anteil: 1,
    });
    expect(pos.map((x) => x.paketId)).toEqual(["klinik"]);

    const mr = monatsRechnung(
      {
        ...mBeide,
        pakete: ["klinik", "pflege"],
      },
      "2027-01",
      "2027-01-15",
    );
    const paketPosten = mr.posten.filter((p) => p.art === "paket" && p.status === "berechnet");
    expect(paketPosten.map((p) => p.id)).toEqual(["klinik"]);
    expect(mr.posten.find((p) => p.art === "paket" && p.id === "pflege")?.status).toBe("in Klinik enthalten");
  });

  it("isoliert alle 12 Kernmodule exakt über BP 1–4 (4×12 = 48 Zellen) inkl. strikter Tarifdurchsetzung & Kündigungs-Gate", () => {
    const kern12Ids = Object.keys(MODUL_ZU_TARIFFUNKTION);
    expect(kern12Ids).toHaveLength(12);
    const alleSchalterAn = Object.fromEntries(
      kern12Ids.map((id) => [
        id,
        {
          an: true,
          eingeschaltetAm: JETZT_BASIS,
          mitbestimmung: { grundlage: "BV § 87", bestaetigtAm: JETZT_BASIS, bestaetigtVon: "l1" },
        },
      ]),
    );

    let gepruefteZellen = 0;
    for (const paket of BP1_4) {
      const erwartetSet = new Set(BP1_4_MODULE[paket]);
      const m = {
        id: `m-${paket}`,
        tarif: "pro",
        preisversion: AKTUELLE_PREISVERSION,
        pakete: [paket],
        einstellungen: { branchenmodule: alleSchalterAn },
      };
      for (const modId of kern12Ids) {
        gepruefteZellen += 1;
        const soll = erwartetSet.has(modId);
        const mod = BRANCHENMODULE.find((x) => x.id === modId);
        expect(modulGebucht(m, modId, BRANCHENMODULE, HEUTE), `${paket}×${modId}`).toBe(soll);
        expect(modulAktiv(m, modId, BRANCHENMODULE, new Set(), HEUTE), `${paket}×${modId}`).toBe(soll);
        expect(kannMerkmal(m, mod.merkmal), `${paket}×${modId} merkmal`).toBe(soll);

        const tz = pruefeTarifZugriff({
          betrieb: m,
          funktionsNr: MODUL_ZU_TARIFFUNKTION[modId],
          durchsetzung: "strikt",
          stichtag: "2027-01-15",
        });
        expect(tz.erlaubt, `${paket}×${modId} strikt`).toBe(soll);
        if (!soll) expect(tz.code).toBe(TARIF_FEHLERCODES.PAKET_NICHT_GEBUCHT);
      }

      /* Wirksame Paketkündigung zum 2027-02 entzieht ab 2027-02-01 sowohl modulAktiv als auch strikten Tarifzugriff */
      const mGekuendigt = {
        ...m,
        preisgestaltung: {
          paketKuendigungen: {
            [paket]: { bis: "2027-01", zum: "2027-02", von: "Leitung", datum: "2027-01-10" },
          },
        },
      };
      for (const modId of BP1_4_MODULE[paket]) {
        expect(modulAktiv(mGekuendigt, modId, BRANCHENMODULE, new Set(), "2027-01-31")).toBe(true);
        expect(modulAktiv(mGekuendigt, modId, BRANCHENMODULE, new Set(), "2027-02-01")).toBe(false);
        const tzFeb = pruefeTarifZugriff({
          betrieb: mGekuendigt,
          funktionsNr: MODUL_ZU_TARIFFUNKTION[modId],
          durchsetzung: "strikt",
          stichtag: "2027-02-01",
        });
        expect(tzFeb.erlaubt).toBe(false);
      }
    }
    expect(gepruefteZellen).toBe(48);
    expect(paketSchalten({ pakete: [] }, "kern", true).ok).toBe(false);
    expect(paketSchalten({ pakete: [] }, "gastronomie", true).ok).toBe(false);
  });
});

/* ==========================================================================
   2. BP 1 — PFLEGE (bereichsplan, pflegequal, § 43b, § 113c PeBeM, TVöD-P/AVR)
   ========================================================================== */
describe("W09-BP1: Branchenpaket Pflege — E2E HTTP, Besetzung, § 43b/§ 113c, Schichtmodelle, Zuschläge & Rollen", () => {
  const RAUM = "w09bp1pflege";
  const T = {};
  const QUALS = [
    { id: "q-pfk", name: "Pflegefachfrau/-mann", fachkraft: true },
    { id: "q-pa", name: "Pflegeassistenz", fachkraft: false },
    { id: "q-43b", name: "Betreuungskraft § 43b SGB XI", fachkraft: false },
  ];
  const NIVEAUS = [
    { id: "niv-fk", name: "Fachkraft", gruppe: "fachkraft", versorgung: "vollstationaer", qualifikationen: ["q-pfk"] },
    { id: "niv-as", name: "Assistenz", gruppe: "assistenz", versorgung: null, qualifikationen: ["q-pa"] },
    { id: "niv-bt", name: "Betreuung § 43b", gruppe: "betreuung", versorgung: null, qualifikationen: ["q-43b"] },
  ];
  const BEREICHE_E1 = [
    { id: "wb1", name: "Wohnbereich Süd", soll: { F: 1 } },
    { id: "wb2", name: "Wohnbereich Demenz", soll: { F: 2 } },
  ];
  const BEREICHE_E2 = [{ id: "wb3", name: "Wohnbereich Nord", soll: { F: 1 } }];

  beforeAll(async () => {
    vi.setSystemTime(new Date(JETZT_BASIS));
    const mandant = tarifwerkAnwenden({
      id: "m-pflege",
      name: "Seniorenzentrum W09",
      status: "aktiv",
      tarif: "pro",
      branche: "pflege",
      bundesland: "NW",
      pakete: ["pflegeeinrichtungen"], // 2027-Alias auf "pflege"
      einstellungen: {
        ruhezeit: 11,
        maxFolge: 6,
        branchenmodule: {
          bereichsplan: { an: true },
          pflegequal: {
            an: true,
            parameter: { mindestFachkraefte: 2, mindestPflegekraefte: 3 },
          },
        },
      },
      einheiten: [
        { id: "e1", name: "Haus A", versatzTage: 0, bereiche: BEREICHE_E1 },
        { id: "e2", name: "Haus B", versatzTage: 0, bereiche: BEREICHE_E2 },
      ],
      standorte: [],
      dienstarten: [FRUEH, SPAET, NACHT],
      zyklus: { tage: ["-", "-", "-", "-", "-", "-", "-"] },
      anker: "2026-01-05",
      qualifikationen: QUALS,
      pflegeNiveaus: NIVEAUS,
      kompetenzen: [],
      betriebsmittel: [],
      personen: [
        bauePerson("el", "leitung", "e1"),
        bauePerson("ep", "planer", "e1"),
        bauePerson("sv1", "subplaner", "e1"),
        bauePerson("sv2", "subplaner", "e2"),
        bauePerson("br", "betriebsrat", "e1"),
        bauePerson("p-fk1", "mitarbeiter", "e1", { qualifikationen: ["q-pfk"] }),
        bauePerson("p-pa1", "mitarbeiter", "e1", { qualifikationen: ["q-pa"] }),
        bauePerson("p-43b", "mitarbeiter", "e1", { qualifikationen: ["q-43b"] }),
        bauePerson("p-e2", "mitarbeiter", "e2", { qualifikationen: ["q-pfk"] }),
      ],
      abweichungen: {
        [`p-fk1|${HEUTE}`]: "F",
        [`p-pa1|${HEUTE}`]: "F",
        [`p-43b|${HEUTE}`]: "F",
      },
      erfassung: {},
      bereichsPlan: {},
      anfragen: [],
      notrufe: [],
      nachrichten: [],
      dienstbuch: [],
      abwesenheiten: [],
    }, "tvoed-p", HEUTE).mandant;

    await raumAnlegen(RAUM, mandant);
    T.LT = await anmeldenUeberCode(RAUM, "W09P-LEIT-0001", "leitung", "el", "m-pflege");
    T.PL = await anmeldenUeberCode(RAUM, "W09P-PLAN-0002", "planer", "ep", "m-pflege");
    T.SV1 = await anmeldenUeberCode(RAUM, "W09P-SVER-0003", "subplaner", "sv1", "m-pflege");
    T.MA = await anmeldenUeberCode(RAUM, "W09P-MITA-0004", "mitarbeiter", "p-fk1", "m-pflege");
    T.BR = await anmeldenUeberCode(RAUM, "W09P-BETR-0005", "betriebsrat", "br", "m-pflege");
    T.DEMO = await tokenDirekt(RAUM, "leitung", "el", "m-pflege", { demo: true });
  });

  it("speichert Wohnbereichs-Zuordnung über SV1 trotz Unterbesetzung (200), meldet BEREICH- & PFLEGEQUAL-Hinweise ohne § 43b-Mitzählung und sperrt nie", async () => {
    const g = await bestandHolen(T.SV1);
    const w = await bestandSpeichern(T.SV1, g, (m) => {
      m.bereichsPlan = {
        [`p-fk1|${HEUTE}`]: "wb1",
        [`p-pa1|${HEUTE}`]: "wb2",
        [`p-43b|${HEUTE}`]: "wb1",
      };
    });
    expect(w.status, w.roh).toBe(200);

    const m = (await bestandHolen(T.LT)).bestand.mandanten[0];
    const imDienst = m.personen.filter((p) => ["p-fk1", "p-pa1", "p-43b"].includes(p.id));

    /* Wohnbereich Demenz (wb2): Soll 2, Ist 1 -> fehlt 1 */
    const lage = bereichsLage(m, "e1", HEUTE, "F", imDienst);
    expect(lage.bereiche.map((b) => [b.name, b.soll, b.ist.length, b.fehlt])).toEqual([
      ["Wohnbereich Süd", 1, 2, 0],
      ["Wohnbereich Demenz", 2, 1, 1],
    ]);

    /* Pflegequalifikation: 1 Fachkraft + 1 Assistenz = 2 Pflegekräfte; § 43b zählt NIE als Pflegekraft oder Fachkraft */
    const vert = pflegeVerteilung(m, imDienst, { qualGueltig, heute: HEUTE });
    expect(vert.fachkraefte).toBe(1);
    expect(vert.pflegekraefte).toBe(2);
    expect(vert.betreuung).toBe(1);

    /* Einteilungsprüfung: Hinweise aus BEREICH-BESETZUNG-01 und PFLEGEQUAL-BESETZUNG-01, aber niemals Sperre */
    const pPa = m.personen.find((p) => p.id === "p-pa1");
    const befunde = einteilungsBefunde(m, pPa, FRUEH, HEUTE, {
      dienstAm: () => FRUEH,
      alleinOhnePartner: () => false,
      heute: HEUTE,
      branchen: { personenImDienst: () => imDienst },
    }).filter((b) => b.regel === "branche");

    expect(befunde.map((b) => b.regelId)).toEqual(
      expect.arrayContaining(["BEREICH-BESETZUNG-01", "PFLEGEQUAL-BESETZUNG-01"]),
    );
    for (const b of befunde) {
      expect(b.stufe).toBe("hinweis");
      expect(b.art).toBe("branche");
      expect(sperrtBefund(b.regel)).toBe(false);
    }

    /* UI-SSR: BereichsUebersicht & PflegeVerteilung zeigen Unterbesetzung & getrennte § 43b-Betreuung */
    const htmlBereich = renderToStaticMarkup(
      h(BereichsUebersicht, { m, einheitId: "e1", datum: HEUTE, dienstId: "F", personenImDienst: imDienst }),
    );
    expect(htmlBereich).toContain("Wohnbereich Demenz");
    expect(htmlBereich).toContain("fehlt");

    const htmlQual = renderToStaticMarkup(
      h(PflegeVerteilung, {
        m,
        personenImDienst: imDienst,
        qualGueltig,
        heute: HEUTE,
      }),
    );
    expect(htmlQual).toContain("Fachkraft");
    expect(htmlQual).toContain("Betreuung");
  });

  it("setzt Rollengrenzen, Datenschutzsicht und ETag-Konfliktschutz (409) strikt durch", async () => {
    /* SV1 darf weder Personen aus Einheit e2 noch Bereiche aus e2 zuordnen (403); Planung darf es (200) */
    const gSv = await bestandHolen(T.SV1);
    const fremdPerson = await bestandSpeichern(T.SV1, gSv, (m) => {
      m.bereichsPlan = { ...m.bereichsPlan, [`p-e2|${HEUTE}`]: "wb1" };
    });
    expect(fremdPerson.status).toBe(403);

    const fremdBereich = await bestandSpeichern(T.SV1, gSv, (m) => {
      m.bereichsPlan = { ...m.bereichsPlan, [`p-fk1|${DI}`]: "wb3" };
    });
    expect(fremdBereich.status).toBe(403);

    const gPl = await bestandHolen(T.PL);
    const plOk = await bestandSpeichern(T.PL, gPl, (m) => {
      m.bereichsPlan = { ...m.bereichsPlan, [`p-e2|${DI}`]: "wb3" };
    });
    expect(plOk.status, plOk.roh).toBe(200);

    /* Veraltetes ETag (gSv vor plOk) -> 409 Konflikt, kein Datenverlust */
    const veraltet = await bestandSpeichern(T.SV1, gSv, (m) => {
      m.bereichsPlan = { ...m.bereichsPlan, [`p-fk1|${DI}`]: "wb1" };
    });
    expect(veraltet.status).toBe(409);

    /* Beschäftigte sehen ausschließlich ihre eigene Bereichszuordnung; Betriebsrat sieht gar keine Einzelzuordnungen */
    const sichtMa = (await bestandHolen(T.MA)).bestand.mandanten[0];
    expect(Object.keys(sichtMa.bereichsPlan)).toEqual([`p-fk1|${HEUTE}`]);

    const gBr = await bestandHolen(T.BR);
    expect(gBr.bestand.mandanten[0].bereichsPlan || {}).toEqual({});
    const brSchreib = await bestandSpeichern(T.BR, gBr, (m) => {
      m.bereichsPlan = { [`p-fk1|${DI}`]: "wb1" };
    });
    expect(brSchreib.status).toBe(403);
  });

  it("prüft /api/branchenregelwerke (AVR Diakonie & § 113c PeBeM) über alle Rollen inkl. Demo- und ArbZG-Sperre", async () => {
    /* Lesen erlaubt für Leitung, Planung, Betriebsrat; gesperrt für Beschäftigte (403) und ohne Token (401) */
    expect((await apiRegelwerke("/api/branchenregelwerke", { methode: "GET" })).status).toBe(401);
    expect((await apiRegelwerke("/api/branchenregelwerke", { methode: "GET", token: T.MA })).status).toBe(403);

    const lesLt = await apiRegelwerke("/api/branchenregelwerke", { methode: "GET", token: T.LT });
    const lesPl = await apiRegelwerke("/api/branchenregelwerke", { methode: "GET", token: T.PL });
    const lesBr = await apiRegelwerke("/api/branchenregelwerke", { methode: "GET", token: T.BR });
    expect(lesLt.status).toBe(200);
    expect(lesLt.darfSchreiben).toBe(true);
    expect(lesPl.status).toBe(200);
    expect(lesPl.darfSchreiben).toBe(false);
    expect(lesBr.status).toBe(200);
    expect(lesBr.darfSchreiben).toBe(false);
    expect(lesLt.pebem.sperrt).toBe(false);
    expect(PEBEM_STANDARD_VERSIONEN[0].anhaltswerte).toBeNull();

    /* Fremde mandantId -> 404 (Mandantenisolation) */
    expect((await apiRegelwerke("/api/branchenregelwerke?mandantId=m-fremd", { methode: "GET", token: T.LT })).status).toBe(404);

    const rwPflege = vorlageFuerBranchenpaket("pflege");
    expect(validiereBranchenregelwerk(rwPflege).ok).toBe(true);
    expect(regelwerkWirkungStatus(rwPflege).tarifWirkung).toBe("keine");

    /* Schreiben gesperrt für Planung, Betriebsrat, Beschäftigte und Demo-Sitzung */
    for (const tok of [T.PL, T.BR, T.MA, T.DEMO]) {
      const abw = await apiRegelwerke("/api/branchenregelwerke", {
        methode: "POST",
        token: tok,
        rumpf: { aktion: "speichern", regelwerk: rwPflege },
      });
      expect(abw.status).toBe(403);
    }

    /* ArbZG-Unterschreitung (Ruhezeit 9 h < 11 h) -> 422 ARBZG_VERLETZUNG */
    const rwVerstoss = vorlageFuerBranchenpaket("pflege");
    rwVerstoss.pausenUndRuhezeit.betrieblicheRuhezeitStunden.wert = 9;
    const arbzgRes = await apiRegelwerke("/api/branchenregelwerke", {
      methode: "POST",
      token: T.LT,
      rumpf: { aktion: "speichern", regelwerk: rwVerstoss },
    });
    expect(arbzgRes.status).toBe(422);
    expect(arbzgRes.code).toBe("ARBZG_VERLETZUNG");

    /* Gültiges AVR-Diakonie-Grundgerüst speichern, exportieren und § 113c-PeBeM ohne Sperre bewerten */
    const okSave = await apiRegelwerke("/api/branchenregelwerke", {
      methode: "POST",
      token: T.LT,
      rumpf: { aktion: "speichern", regelwerk: rwPflege },
    });
    expect(okSave.status, okSave.roh).toBe(200);
    expect(okSave.eintrag.pruefstatus).toBe("vorlaeufig");

    const pebem = bewertePebemEinheit(
      { versorgungsform: "vollstationaer", fachkraefte: 2, pflegekraefte: 4 },
      { heute: HEUTE },
    );
    expect(pebem.ok).toBe(true);
    expect(pebem.sperrt).toBe(false);
    expect(pebem.kennzahlen.fachkraftAnteilIst).toBe(0.5);
    expect(pebem.kennzahlen.anhaltswerte).toBeNull();
  });

  it("rechnet Pflege-Schichtmodelle (Stufe-8) und Zuschläge für TVöD-P sowie AVR Caritas (Feiertag-vor-Sonntag, Nacht ab 21 Uhr)", async () => {
    const pflegeModelle = modellFuerBranche("pflege");
    expect(pflegeModelle.map((m) => m.id)).toEqual(
      expect.arrayContaining(["vier-x-vier-entzerrt", "stufe-8", "stufe-11"]),
    );
    const stufe8 = pflegeModelle.find((m) => m.id === "stufe-8");
    const geprueft = modellPruefen(stufe8);
    expect(geprueft).toMatchObject({
      len: 8,
      wochenstunden: 42,
      maxSerie: 6,
      maxNacht: 2,
      luecken: 0,
      ruhe: 0,
      mind: { F: 2, S: 2, N: 2 },
    });

    const vorlagen = vorlagenFuer("pflege");
    expect(vorlagen.slice(0, 2).map((v) => v.id)).toEqual(["tvoed-p", "avr-caritas"]);

    /* Zuschläge im Dezember 2026 für p-fk1:
       - Mi 23.12.2026 Nacht 22:00–06:00 (Pause 30 min): 8 h im Nachtfenster 21–06 Uhr
       - Fr 25.12.2026 (1. Weihnachtstag, Feiertag) Früh 06:00–14:00: 8 h Feiertag (kein Sonntag)
       - So 27.12.2026 Früh 06:00–14:00: 8 h Sonntag
       - So 26.04.2026 / Feiertag-auf-Sonntag-Prüfung über 01.01. oder Sonntag-Feiertag:
         26.12.2026 ist Samstag UND 2. Weihnachtstag -> zählt als Feiertag (8 h), NICHT als Samstag! */
    const mBasis = JSON.parse(JSON.stringify((await bestandHolen(T.LT)).bestand.mandanten[0]));
    mBasis.abweichungen = {
      "p-fk1|2026-12-23": "N",
      "p-fk1|2026-12-25": "F",
      "p-fk1|2026-12-26": "F", // Samstag + 2. Weihnachtstag -> Feiertag schlägt Samstag
      "p-fk1|2026-12-27": "F", // Sonntag
    };
    mBasis.erfassung = {
      "p-fk1|2026-12-23": { start: "22:00", ende: "06:00", pause: 30, bestaetigt: true },
      "p-fk1|2026-12-25": { start: "06:00", ende: "14:00", pause: 30, bestaetigt: true },
      "p-fk1|2026-12-26": { start: "06:00", ende: "14:00", pause: 30, bestaetigt: true },
      "p-fk1|2026-12-27": { start: "06:00", ende: "14:00", pause: 30, bestaetigt: true },
    };
    const pFk = mBasis.personen.find((p) => p.id === "p-fk1");

    /* TVöD-P: 38.5 h, Nacht 21–06 (20 %), Sonntag (25 %), Feiertag (135 %), Samstag (20 %) */
    const stdTvoed = zuschlagStunden(mBasis, pFk, "2026-12");
    expect(stdTvoed).toMatchObject({
      nacht: 8,
      feiertag: 16, // 25.12. + 26.12. (Samstag an Feiertag wird exklusiv als Feiertag gezählt)
      sonntag: 8,   // 27.12.
      samstag: 0,
      gesamt: 30,   // 4 × 7,5 h Netto-Arbeitszeit
    });
    const wertTvoed = zuschlagWert(mBasis, pFk, "2026-12");
    expect(wertTvoed.nichtVerfuegbar).toBeUndefined();
    // 8 * 0.20 (1.6) + 8 * 0.25 (2.0) + 16 * 1.35 (21.6) = 25.2 Ausgleichsstunden
    expect(wertTvoed.summe).toBe(25.2);

    /* AVR Caritas: 39 h, Nacht 0 % (Stunden gezählt für festen Eurobetrag), Sonntag 25 %, Feiertag 50 % */
    const mAvr = tarifwerkAnwenden(mBasis, "avr-caritas", HEUTE).mandant;
    expect(mAvr.einstellungen.wochenstunden).toBe(39);
    const wertAvr = zuschlagWert(mAvr, mAvr.personen.find((p) => p.id === "p-fk1"), "2026-12");
    const nachtZeile = wertAvr.zeilen.find((z) => z.regel.art === "nacht");
    expect(nachtZeile).toMatchObject({ stunden: 8, wert: 0 });
    // 8 * 0 + 8 * 0.25 (2.0) + 16 * 0.50 (8.0) = 10.0
    expect(wertAvr.summe).toBe(10);
  });
});

/* ==========================================================================
   3. BP 2 — SICHERHEIT (posten, wachbuch, objektbericht, § 87 BetrVG, § 34a)
   ========================================================================== */
describe("W09-BP2: Branchenpaket Sicherheit — E2E HTTP, § 87-Gate, Postenwechsel, Wachbuch, Objektbericht, § 34a & Zuschläge", () => {
  const RAUM = "w09bp2sicherheit";
  const T = {};
  const QUALS = [
    { id: "q-34a", name: "Sachkundeprüfung § 34a GewO", fachkraft: false, gueltigMonate: 24, nachweisPflicht: false },
  ];
  const OBJEKTE = [
    {
      id: "obj-nord",
      name: "Werk Nord",
      einheitId: "e1",
      posten: [
        { id: "po-pforte", name: "Hauptpforte", soll: { F: 2 }, qualifikationen: ["q-34a"], alleinarbeit: true },
        { id: "po-streife", name: "Streife; Tor=HYPERLINK(1)", soll: { F: 1 }, qualifikationen: [] },
      ],
    },
  ];

  beforeAll(async () => {
    vi.setSystemTime(new Date(JETZT_BASIS));
    const basis = s34aEinrichten(
      {
        id: "m-sich",
        name: "Nordwacht Sicherheit W09",
        status: "aktiv",
        tarif: "pro",
        branche: "sicherheit",
        bundesland: "NW",
        pakete: ["sicherheit"],
        einstellungen: {
          ruhezeit: 11,
          maxFolge: 6,
          nachtVon: "23:00",
          nachtBis: "06:00",
          /* Bewusst OHNE Mitbestimmung starten, um das § 87 BetrVG-Gate real über HTTP zu beweisen */
          branchenmodule: {
            posten: { an: true },
            wachbuch: { an: true },
            objektbericht: { an: true },
          },
        },
        zuschlaege: [
          { name: "Nachtarbeit 23–6 Uhr", art: "nacht", prozent: 25, aktiv: true },
          { name: "Sonntagsarbeit", art: "sonntag", prozent: 50, aktiv: true },
          { name: "Feiertagsarbeit", art: "feiertag", prozent: 100, aktiv: true },
        ],
        einheiten: [{ id: "e1", name: "Objektschutz 1", versatzTage: 0 }],
        standorte: [],
        dienstarten: [
          FRUEH,
          { id: "N12", name: "Nacht 12h", start: "18:00", ende: "06:00", pause: 60, mindest: { mo_do: 0, fr: 0, sa: 0, so: 0 } },
        ],
        zyklus: { tage: ["-", "-", "-", "-", "-", "-", "-"] },
        anker: "2026-01-05",
        qualifikationen: QUALS,
        kompetenzen: [],
        betriebsmittel: [],
        objekte: OBJEKTE,
        postenPlan: {},
        wachbuch: {},
        personen: [
          bauePerson("el", "leitung", "e1"),
          bauePerson("ep", "planer", "e1"),
          bauePerson("sv1", "subplaner", "e1"),
          bauePerson("br", "betriebsrat", "e1"),
          bauePerson("g1", "mitarbeiter", "e1", {
            qualifikationen: ["q-34a"],
            qualNachweise: [{ qualId: "q-34a", ablauf: "2026-05-01" }], // abgelaufen
          }),
          bauePerson("g2", "mitarbeiter", "e1", {
            qualifikationen: ["q-34a"],
            qualNachweise: [{ qualId: "q-34a", ablauf: "2028-05-01" }], // gültig
          }),
        ],
        abweichungen: {
          [`g1|${HEUTE}`]: "F",
          [`g2|${DI}`]: "F",
        },
        erfassung: {
          [`g1|${HEUTE}`]: { start: "06:00", ende: "14:00", pause: 30, bestaetigt: true },
        },
        anfragen: [],
        notrufe: [],
        nachrichten: [],
        dienstbuch: [],
        abwesenheiten: [],
      },
      { seit: HEUTE },
    );

    await raumAnlegen(RAUM, basis);
    T.LT = await anmeldenUeberCode(RAUM, "W09S-LEIT-0001", "leitung", "el", "m-sich");
    T.PL = await anmeldenUeberCode(RAUM, "W09S-PLAN-0002", "planer", "ep", "m-sich");
    T.SV = await anmeldenUeberCode(RAUM, "W09S-SVER-0003", "subplaner", "sv1", "m-sich");
    T.G1 = await anmeldenUeberCode(RAUM, "W09S-WACH-0004", "mitarbeiter", "g1", "m-sich");
    T.BR = await anmeldenUeberCode(RAUM, "W09S-BETR-0005", "betriebsrat", "br", "m-sich");
  });

  it("blockiert POST /api/wachbuch & GET /api/objektbericht ohne § 87 BetrVG-Bestätigung fail-closed (403) und schaltet erst nach Leitungsbestätigung frei", async () => {
    const mVorher = (await bestandHolen(T.LT)).bestand.mandanten[0];
    expect(modulZustand(mVorher, "wachbuch")).toBe("mitbestimmung-offen");
    expect(modulZustand(mVorher, "objektbericht")).toBe("mitbestimmung-offen");
    expect(modulAktiv(mVorher, "wachbuch")).toBe(false);

    /* Planung eilt vor und teilt g1 auf Hauptpforte ein (posten braucht keine § 87-Bestätigung) */
    const gPl = await bestandHolen(T.PL);
    expect(
      (await bestandSpeichern(T.PL, gPl, (m) => {
        m.postenPlan = { [`g1|${HEUTE}`]: "po-pforte" };
      })).status,
    ).toBe(200);

    /* Ohne § 87-Bestätigung scheitern Wachbuch und Objektbericht hart mit 403 */
    const wbBlock = await api("/api/wachbuch", {
      token: T.G1,
      rumpf: { objektId: "obj-nord", datum: HEUTE, uhrzeit: "08:00", art: "kontrollgang", text: "Runde 1" },
    });
    expect(wbBlock.status).toBe(403);

    const obBlock = await api(`/api/objektbericht?objekt=obj-nord&von=${HEUTE}&bis=${HEUTE}`, {
      methode: "GET",
      token: T.LT,
    });
    expect(obBlock.status).toBe(403);

    /* Planung darf § 87-Mitbestimmung NICHT bestätigen (nur org.edit / Leitung) */
    const gPlMb = await bestandHolen(T.PL);
    await bestandSpeichern(T.PL, gPlMb, (m) => {
      m.einstellungen.branchenmodule.wachbuch.mitbestimmung = { grundlage: "Versuch Planung", bestaetigt: true };
    });
    expect(modulZustand((await bestandHolen(T.LT)).bestand.mandanten[0], "wachbuch")).toBe("mitbestimmung-offen");

    /* Leitung bestätigt § 87 BetrVG für Wachbuch und Objektbericht -> Server stempelt Zeitpunkt & Person */
    const gLt = await bestandHolen(T.LT);
    const mbOk = await bestandSpeichern(T.LT, gLt, (m) => {
      m.einstellungen.branchenmodule.wachbuch.mitbestimmung = { grundlage: "BV Wachbuch 2026-12 § 4", bestaetigt: true };
      m.einstellungen.branchenmodule.objektbericht.mitbestimmung = { grundlage: "BV Objektbericht 2026-12 § 5", bestaetigt: true };
    });
    expect(mbOk.status, mbOk.roh).toBe(200);

    const mNachher = (await bestandHolen(T.LT)).bestand.mandanten[0];
    expect(modulZustand(mNachher, "wachbuch")).toBe("an");
    expect(modulZustand(mNachher, "objektbericht")).toBe("an");
    expect(mNachher.einstellungen.branchenmodule.wachbuch.mitbestimmung.bestaetigtVon).toBe("el");
  });

  it("prüft Posten-Unterbesetzung, abgelaufene § 34a-Sachkunde, Alleinarbeit, Postenwechsel und Rollensperren", async () => {
    const m = (await bestandHolen(T.PL)).bestand.mandanten[0];
    const pG1 = m.personen.find((p) => p.id === "g1");
    expect(s34aBranche(m.branche)).toBe(true);
    expect(s34aNachweise(m, pG1, (p, qid) => qualGueltig(m, p, qid, HEUTE)).zuverlaessigkeit).toBe(false);

    /* g1 allein auf Hauptpforte (Soll 2, q-34a abgelaufen, alleinarbeit: true) */
    const befunde = einteilungsBefunde(m, pG1, FRUEH, HEUTE, {
      dienstAm: () => FRUEH,
      alleinOhnePartner: () => false,
      heute: HEUTE,
      branchen: { personenImDienst: () => [pG1] },
    }).filter((b) => b.regel === "branche");

    expect(befunde.map((b) => b.regelId)).toEqual(
      expect.arrayContaining(["POSTEN-BESETZUNG-01", "POSTEN-QUAL-01"]),
    );
    for (const b of befunde) {
      expect(b.stufe).toBe("hinweis");
      expect(sperrtBefund(b.regel)).toBe(false);
      expect(JSON.stringify(b)).not.toContain("Nachg1");
    }

    const allein = alleinarbeitHinweis(m.objekte[0].posten[0], 1);
    expect(typeof allein).toBe("string");
    expect(allein).toContain("Alleinarbeit");
    expect(allein).not.toContain("Nachg1");

    /* Postenwechsel innerhalb des Dienstes 06:00–14:00 am Dienstag: 06–10 Pforte, 10–14 Streife */
    const gPl = await bestandHolen(T.PL);
    const wechselOk = await bestandSpeichern(T.PL, gPl, (m2) => {
      m2.postenPlan = {
        ...m2.postenPlan,
        [`g2|${DI}`]: [{ posten: "po-pforte" }, { ab: "10:00", posten: "po-streife" }],
      };
    });
    expect(wechselOk.status, wechselOk.roh).toBe(200);

    /* Wechsel außerhalb der Dienstzeit (15:00 nach 14:00 Ende) -> 403 */
    const gPl2 = await bestandHolen(T.PL);
    const wechselFalsch = await bestandSpeichern(T.PL, gPl2, (m2) => {
      m2.postenPlan = {
        ...m2.postenPlan,
        [`g2|${DI}`]: [{ posten: "po-pforte" }, { ab: "15:00", posten: "po-streife" }],
      };
    });
    expect(wechselFalsch.status).toBe(403);

    /* Schichtverantwortung darf keinen Postenplan schreiben (403); Beschäftigte sehen nur eigenen Posten */
    const gSv = await bestandHolen(T.SV);
    const svSchreib = await bestandSpeichern(T.SV, gSv, (m2) => {
      m2.postenPlan = { ...m2.postenPlan, [`g1|${DI}`]: "po-pforte" };
    });
    expect(svSchreib.status).toBe(403);

    const sichtG1 = (await bestandHolen(T.G1)).bestand.mandanten[0];
    expect(Object.keys(sichtG1.postenPlan)).toEqual([`g1|${HEUTE}`]);

    const mAkt = (await bestandHolen(T.LT)).bestand.mandanten[0];
    const pG2 = mAkt.personen.find((p) => p.id === "g2");
    const lageDi = postenLage(mAkt, DI, "F", [pG2]);
    expect(lageDi).toHaveLength(2);
    const htmlPosten = renderToStaticMarkup(
      h(PostenUebersicht, { m: mAkt, datum: DI, dienstId: "F", personenImDienst: [pG2] }),
    );
    expect(htmlPosten).toContain("Hauptpforte");
  });

  it("führt Wachbuch (POST /api/wachbuch inkl. Nachtrag & Unveränderbarkeit) und Objektbericht (GET JSON/CSV ohne Personendaten) E2E aus", async () => {
    /* Nicht eingeteilte Leitung & Betriebsrat dürfen keinen Wachbucheintrag anlegen (403) */
    for (const tok of [T.LT, T.BR]) {
      const abw = await api("/api/wachbuch", {
        token: tok,
        rumpf: { objektId: "obj-nord", datum: HEUTE, uhrzeit: "07:30", art: "hinweis", text: "Unberechtigt" },
      });
      expect(abw.status).toBe(403);
    }

    /* Eingeteilte Wachperson g1 schreibt Kontrollgang; Spoofing des Serverfelds vonId wird hart mit 400 abgewiesen */
    const spoof = await api("/api/wachbuch", {
      token: T.G1,
      rumpf: { objektId: "obj-nord", datum: HEUTE, uhrzeit: "08:15", art: "kontrollgang", text: "Vertraulicher Rundgangstext Nordtor", vonId: "el" },
    });
    expect(spoof.status).toBe(400);

    const wb1 = await api("/api/wachbuch", {
      token: T.G1,
      rumpf: { objektId: "obj-nord", datum: HEUTE, uhrzeit: "08:15", art: "kontrollgang", text: "Vertraulicher Rundgangstext Nordtor" },
    });
    expect(wb1.status, wb1.roh).toBe(200);
    expect(wb1.eintrag.vonId).toBe("g1");

    /* Nachtrag zum Ursprungseintrag gelingt (200), Nachtrag-zu-Nachtrag scheitert */
    const wbNachtrag = await api("/api/wachbuch", {
      token: T.G1,
      rumpf: {
        objektId: "obj-nord",
        datum: HEUTE,
        uhrzeit: "09:05",
        art: "hinweis",
        nachtragZu: wb1.eintrag.id,
        text: "Schloss geölt",
      },
    });
    expect(wbNachtrag.status, wbNachtrag.roh).toBe(200);

    const wbNachtrag2 = await api("/api/wachbuch", {
      token: T.G1,
      rumpf: {
        objektId: "obj-nord",
        datum: HEUTE,
        uhrzeit: "09:30",
        art: "hinweis",
        nachtragZu: wbNachtrag.eintrag.id,
        text: "Kette verboten",
      },
    });
    expect(wbNachtrag2.status).toBeGreaterThanOrEqual(400);

    /* Bestehender Wachbucheintrag ist über PUT /api/bestand unveränderbar und unlöschbar (W2 a) */
    const gLt = await bestandHolen(T.LT);
    const loeschVersuch = await bestandSpeichern(T.LT, gLt, (m) => {
      m.wachbuch = {};
    });
    expect(loeschVersuch.status).toBe(403);

    /* Objektbericht: gesperrt für Beschäftigte & Betriebsrat (403), offen für Planung & Leitung (200 JSON + CSV) */
    expect((await api(`/api/objektbericht?objekt=obj-nord&von=${HEUTE}&bis=${HEUTE}`, { methode: "GET", token: T.G1 })).status).toBe(403);
    expect((await api(`/api/objektbericht?objekt=obj-nord&von=${HEUTE}&bis=${HEUTE}`, { methode: "GET", token: T.BR })).status).toBe(403);

    const obJson = await api(`/api/objektbericht?objekt=obj-nord&von=${HEUTE}&bis=${HEUTE}`, {
      methode: "GET",
      token: T.PL,
    });
    expect(obJson.status, obJson.roh).toBe(200);
    /* Datenschutz: weder Personenkennungen/Namen noch Freitext des Wachbuchs im Bericht; Nachtrag zählt nicht doppelt */
    expect(obJson.roh).not.toContain("Vertraulicher Rundgangstext");
    expect(obJson.roh).not.toContain("Schloss geölt");
    expect(obJson.roh).not.toContain("Nachg1");
    expect(obJson.roh).not.toContain('"g1"');
    const berichtDaten = obJson.bericht || obJson;
    expect(berichtDaten.ereignisse).toEqual([{ datum: HEUTE, uhrzeit: "08:15", art: "kontrollgang" }]);

    const obCsv = await api(`/api/objektbericht?objekt=obj-nord&von=${HEUTE}&bis=${HEUTE}&format=csv`, {
      methode: "GET",
      token: T.LT,
    });
    expect(obCsv.status).toBe(200);
    expect(obCsv.roh).not.toContain("Vertraulicher Rundgangstext");
    /* CSV-Injection-Schutz: kein Feld beginnt ungeschützt mit =HYPERLINK */
    for (const zelle of obCsv.roh.split(/[\r\n;]+/)) {
      expect(zelle.startsWith("=HYPERLINK")).toBe(false);
    }

    const mAkt = (await bestandHolen(T.LT)).bestand.mandanten[0];
    const htmlWb = renderToStaticMarkup(h(WachbuchTages, { m: mAkt, datum: HEUTE, zugriff: "voll" }));
    expect(htmlWb).toContain("Vertraulicher Rundgangstext Nordtor");
    const htmlOb = renderToStaticMarkup(
      h(ObjektberichtVorschau, { m: mAkt, von: HEUTE, bis: HEUTE, zugriff: "voll", dienstzeit: () => ["g1"] }),
    );
    expect(htmlOb).toContain("Werk Nord");
  });

  it("prüft Sicherheits-Schichtmodelle (Panama 12h, 24/72), BDSW-Null-Ehrlichkeit (16 Länder) und fail-closed Zuschlagswert bei prozent: null", () => {
    const sichModelle = modellFuerBranche("sicherheit");
    expect(sichModelle.map((m) => m.id)).toEqual(
      expect.arrayContaining(["panama", "fuenf-schicht", "24-72", "vier-x-vier-entzerrt"]),
    );
    const panama = sichModelle.find((m) => m.id === "panama");
    expect(modellPruefen(panama)).toMatchObject({
      len: 28,
      wochenstunden: 42,
      maxSerie: 3,
      maxNacht: 3,
      luecken: 0,
    });

    /* BDSW-Grundgerüst: 16 Bundesländer, alle Zuschlagsprozente ehrlich null */
    const bdsw = vorlageFuerBranchenpaket("sicherheit");
    expect(bdsw.familie).toBe("bdsw");
    expect(bdsw.regionalStruktur).toHaveLength(16);
    for (const feld of Object.values(bdsw.zuschlaege)) {
      expect(feld.wert).toBeNull();
    }

    /* Fail-closed in zuschlagWert: aktive Zuschlagsregel mit prozent: null liefert summe: null, nichtVerfuegbar: true */
    const mTest = {
      id: "m-sich-z",
      bundesland: "NW",
      einheiten: [{ id: "e1", name: "Wache" }],
      einstellungen: { nachtVon: "23:00", nachtBis: "06:00" },
      dienstarten: [{ id: "N12", name: "Nacht 12h", start: "18:00", ende: "06:00", pause: 60 }],
      zyklus: { tage: ["-", "-", "-", "-", "-", "-", "-"] },
      anker: "2026-01-05",
      personen: [bauePerson("g1", "mitarbeiter", "e1")],
      abweichungen: { "g1|2026-12-14": "N12" },
      erfassung: { "g1|2026-12-14": { start: "18:00", ende: "06:00", pause: 60, bestaetigt: true } },
      abwesenheiten: [],
      zuschlaege: [{ name: "BDSW Nacht offen", art: "nacht", prozent: null, aktiv: true }],
    };
    const p = mTest.personen[0];
    expect(zuschlagStunden(mTest, p, "2026-12").nacht).toBe(7); // 23:00–06:00 = 7 h
    const unbestimmt = zuschlagWert(mTest, p, "2026-12");
    expect(unbestimmt.nichtVerfuegbar).toBe(true);
    expect(unbestimmt.summe).toBeNull();

    /* Mit gepflegtem 25-%-Satz: 7 h × 25 % = 1,75 Ausgleichsstunden */
    const mGepflegt = {
      ...mTest,
      zuschlaege: [{ name: "Nachtarbeit 23–6 Uhr", art: "nacht", prozent: 25, aktiv: true }],
    };
    expect(zuschlagWert(mGepflegt, mGepflegt.personen[0], "2026-12").summe).toBe(1.75);
  });
});

/* ==========================================================================
   4. BP 3 — KLINIK (geteilterdienst, bereitschaftsdienst, funktionsdienst, rotation)
   ========================================================================== */
describe("W09-BP3: Branchenpaket Klinik — Geteilter Dienst (2 Stempelpaare + Freeze), Bereitschaft, Funktionsdienst & Rotation", () => {
  const RAUM = "w09bp3klinik";
  const TAG_GD = "2026-11-07"; // Samstag im November 2026 (MEZ = UTC+1)
  const MON_GD = "2026-11";
  const GETEILT = {
    id: "G",
    name: "Geteilter Stationsdienst",
    start: "07:00",
    ende: "11:00",
    pause: 0,
    zweiterAbschnitt: { start: "18:00", ende: "22:00" },
  };
  const STUFEN_BD = [
    { id: "BD2", name: "Bereitschaft Stufe II", art: "bereitschaft", faktor: 0.75, quelle: "TV-Ärzte/TVöD-K BV 2026" },
    { id: "RUF", name: "Rufbereitschaft Hintergrund", art: "rufbereitschaft", faktor: 0.125, quelle: "TVöD-K § 8" },
    { id: "OFFEN", name: "Stufe ohne Faktor", art: "bereitschaft", faktor: null },
  ];
  const tokKlinik = (rolle, pid) => tokenDirekt(RAUM, rolle, pid, "m-klinik");

  beforeAll(async () => {
    vi.setSystemTime(new Date(JETZT_BASIS));
    const mandant = tarifwerkAnwenden({
      id: "m-klinik",
      name: "Klinikum W09",
      status: "aktiv",
      tarif: "enterprise",
      branche: "klinik",
      bundesland: "BY",
      pakete: ["krankenhaus"], // 2027-Alias auf "klinik" (schaltet auch Pflege-Module frei!)
      einstellungen: {
        ruhezeit: 11,
        maxFolge: 6,
        branchenmodule: {
          geteilterdienst: {
            an: true,
            parameter: { hoechstSpanneStunden: 14 },
            grundlagen: {
              hoechstSpanneStunden: { art: "tarifvertrag", bezeichnung: "DV Geteilter Dienst", fundstelle: "§ 3", gueltigVon: "2026-01-01" },
            },
          },
          bereitschaftsdienst: {
            an: true,
            parameter: { hoechstArbeitszeitStunden: 48, ruhezeitNachEinsatzStunden: 11 },
            grundlagen: {
              hoechstArbeitszeitStunden: { art: "tarifvertrag", bezeichnung: "TVöD-K", fundstelle: "§ 7", gueltigVon: "2026-01-01" },
              ruhezeitNachEinsatzStunden: { art: "tarifvertrag", bezeichnung: "TVöD-K", fundstelle: "§ 5", gueltigVon: "2026-01-01" },
            },
          },
          funktionsdienst: { an: true },
          rotation: { an: true },
          bereichsplan: { an: true },
        },
      },
      einheiten: [
        { id: "e-innere", name: "Innere Medizin", versatzTage: 0, bereiche: [{ id: "st-1a", name: "Station 1A", soll: { F: 1 } }] },
        { id: "e-chir", name: "Chirurgie", versatzTage: 0, bereiche: [] },
      ],
      standorte: [],
      dienstarten: [FRUEH, SPAET, NACHT, GETEILT],
      zyklus: { tage: ["-", "-", "-", "-", "-", "-", "-"] },
      anker: "2026-01-05",
      qualifikationen: [{ id: "q-op", name: "Fachweiterbildung OP", fachkraft: true }],
      funktionsbereiche: [{ id: "fb-op1", name: "OP-Saal 1", soll: { F: 3 }, qualifikationen: ["q-op"] }],
      funktionsPlan: {},
      bereitschaftStufen: STUFEN_BD,
      bereitschaft: {},
      rotationen: {},
      bereichsPlan: {},
      kompetenzen: [],
      betriebsmittel: [],
      personen: [
        bauePerson("el", "leitung", "e-innere"),
        bauePerson("ep", "planer", "e-innere"),
        bauePerson("sv-in", "subplaner", "e-innere"),
        bauePerson("sv-ch", "subplaner", "e-chir"),
        bauePerson("br", "betriebsrat", "e-innere"),
        bauePerson("k1", "mitarbeiter", "e-innere", { qualifikationen: ["q-op"] }),
        bauePerson("k2", "mitarbeiter", "e-innere", { qualifikationen: [] }),
      ],
      abweichungen: {
        [`k1|${TAG_GD}`]: "G",
      },
      erfassung: {},
      einstempeln: {},
      anfragen: [],
      notrufe: [],
      nachrichten: [],
      dienstbuch: [],
      abwesenheiten: [],
    }, "tvoed-k", "2026-11-01").mandant;

    await raumAnlegen(RAUM, mandant);
  });

  it("stempelt zwei Paare im Geteilten Dienst über POST /api/stempeln, berechnet TVöD-K-Zuschläge des 2. Abschnitts und friert den Monat ein (danach 409)", async () => {
    const evId = (n) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
    /* 07:00–11:00 MEZ (= 06:00–10:00 UTC) und 18:00–22:00 MEZ (= 17:00–21:00 UTC) am Samstag 07.11.2026.
       Jeder Stempel erzeugt eine frische Sitzung zur jeweiligen Uhrzeit (30-Minuten-Inaktivitätsgrenze). */
    const schritte = [
      ["start", `${TAG_GD}T06:00:00.000Z`, 901],
      ["ende", `${TAG_GD}T10:00:00.000Z`, 902],
      ["start", `${TAG_GD}T17:00:00.000Z`, 903],
      ["ende", `${TAG_GD}T21:00:00.000Z`, 904],
    ];
    const antworten = [];
    for (const [art, iso, nr] of schritte) {
      vi.setSystemTime(new Date(iso));
      const tokK1 = await tokKlinik("mitarbeiter", "k1");
      antworten.push(await api("/api/stempeln", { token: tokK1, rumpf: { art, clientEventId: evId(nr) } }));
    }
    expect(antworten.map((x) => x.status)).toEqual([200, 200, 200, 200]);
    expect(antworten.map((x) => x.abschnitt || 1)).toEqual([1, 1, 2, 2]);
    expect(antworten[3].erfassung).toMatchObject({
      start: "07:00",
      ende: "11:00",
      bestaetigt: true,
      zweiterAbschnitt: { start: "18:00", ende: "22:00" },
    });

    /* Ist-Arbeitszeit = 4 h + 4 h = 8 h; 7 h Lücke (11–18 Uhr) zählt nicht als Arbeitszeit */
    const tokLtNov = await tokKlinik("leitung", "el");
    const mOffen = (await bestandHolen(tokLtNov)).bestand.mandanten[0];
    const pK1 = mOffen.personen.find((p) => p.id === "k1");
    expect(istZeitFuer(mOffen, pK1, TAG_GD, GETEILT)).toMatchObject({ std: 8, erfasst: true });

    /* TVöD-K Zuschläge (§ 8 Abs. 1 Satz 2 Buchst. f TVöD, SURGE-W42: Samstag 13:00–21:00 Uhr, nachtVon 21:00):
       2. Abschnitt 18:00–22:00 am Samstag liefert 1 h Nacht (21–22 Uhr) + 3 h Samstag (18–21 Uhr) */
    const zsOffen = zuschlagStunden(mOffen, pK1, MON_GD);
    expect(zsOffen).toMatchObject({ nacht: 1, samstag: 3, sonntag: 0, feiertag: 0, gesamt: 8 });
    const zwOffen = zuschlagWert(mOffen, pK1, MON_GD);
    // 1 h × 20 % (0.2) + 3 h × 20 % (0.6) = 0.8 Ausgleichsstunden
    expect(zwOffen.summe).toBe(0.8);

    /* Monatsabschluss im Dezember 2026 friert beide Abschnitte & Zuschläge revisionssicher ein */
    vi.setSystemTime(new Date(JETZT_BASIS));
    const tokLtDez = await tokKlinik("leitung", "el");
    const abschl = await api("/api/monatsabschluss", {
      token: tokLtDez,
      rumpf: { aktion: "abschliessen", monat: MON_GD },
    });
    expect(abschl.status, abschl.roh).toBe(200);

    const mZu = (await bestandHolen(tokLtDez)).bestand.mandanten[0];
    expect(zuschlagStunden(mZu, mZu.personen.find((p) => p.id === "k1"), MON_GD)).toEqual(zsOffen);

    /* Nachträgliches Stempeln im abgeschlossenen Monat wird mit 409 MONAT_ABGESCHLOSSEN abgewiesen */
    vi.setSystemTime(new Date(`${TAG_GD}T21:30:00.000Z`));
    const tokK1Nach = await tokKlinik("mitarbeiter", "k1");
    const gesperrt = await api("/api/stempeln", {
      token: tokK1Nach,
      rumpf: { art: "start", clientEventId: evId(905) },
    });
    expect(gesperrt.status).toBe(409);
    expect(gesperrt.code).toBe("MONAT_ABGESCHLOSSEN");
    vi.setSystemTime(new Date(JETZT_BASIS));
  });

  it("prüft Bereitschaftsdienst vs. Rufbereitschaft (Vereinigung überlappender Einsätze, Faktor null, Wochen- & Ruhehinweise) sowie Funktionsdienst", async () => {
    vi.setSystemTime(new Date(JETZT_BASIS));
    const tokLt = await tokKlinik("leitung", "el");
    const tokPl = await tokKlinik("planer", "ep");
    /* Bereitschaft vs. Rufbereitschaft: Arbeitszeit und Vergütung streng getrennt */
    const bdEintrag = { stufe: "BD2", beginn: "16:00", ende: "08:00" }; // 16 h = 960 min
    expect(bereitschaftAnrechnung(bdEintrag, STUFEN_BD[0])).toEqual({
      dauerMinuten: 960,
      arbeitszeitMinuten: 960,     // Bereitschaft zählt voll als Arbeitszeit
      verguetungsMinuten: 720,     // 960 × 0.75
      status: "ok",
    });

    /* Rufbereitschaft mit zwei überlappenden Einsätzen (22:00–23:30 und 23:00–00:30 = 150 min Vereinigung, nie 180 min!) */
    const rufEintrag = {
      stufe: "RUF",
      beginn: "16:00",
      ende: "08:00",
      inanspruchnahmen: [
        { von: "22:00", bis: "23:30" },
        { von: "23:00", bis: "00:30" },
      ],
    };
    expect(bereitschaftAnrechnung(rufEintrag, STUFEN_BD[1])).toEqual({
      dauerMinuten: 960,
      arbeitszeitMinuten: 150,     // Nur tatsächliche Inanspruchnahme (Vereinigung)
      verguetungsMinuten: 120,     // 960 × 0.125 Pauschale
      status: "ok",
    });
    expect(bereitschaftAnrechnung({ stufe: "OFFEN", beginn: "16:00", ende: "08:00" }, STUFEN_BD[2])).toEqual({
      dauerMinuten: 960,
      arbeitszeitMinuten: 960,
      verguetungsMinuten: null,    // Kein erfundener Faktor!
      status: "ungeklaert",
    });

    /* Planung speichert Bereitschaftswoche (> 48 h) + OP-Saal-Zuordnung (2 von 3, k2 ohne q-op) über PUT /api/bestand */
    const gPl = await bestandHolen(tokPl);
    const w = await bestandSpeichern(tokPl, gPl, (m) => {
      m.bereitschaft = {
        [`k1|${HEUTE}`]: { stufe: "BD2", beginn: "16:00", ende: "08:00", inanspruchnahmen: [{ von: "22:00", bis: "02:00" }] },
        [`k1|${DI}`]: { stufe: "BD2", beginn: "16:00", ende: "08:00" },
        "k1|2026-12-16": { stufe: "BD2", beginn: "16:00", ende: "08:00" },
        "k1|2026-12-17": { stufe: "BD2", beginn: "16:00", ende: "08:00" }, // 4 × 16 h = 64 h > 48 h Grenze
      };
      m.funktionsPlan = {
        [`k1|${DI}`]: "fb-op1",
        [`k2|${DI}`]: "fb-op1",
      };
    });
    expect(w.status, w.roh).toBe(200);

    const m = (await bestandHolen(tokLt)).bestand.mandanten[0];
    const wochenBef = bereitschaftWochenBefunde(m, { personId: "k1" });
    expect(wochenBef.some((x) => x.zustand === "verletzt" && x.befund.regelId === "BEREIT-HOECHST-01")).toBe(true);

    /* Ruhezeit nach Inanspruchnahme bis 02:00 Uhr, wenn Folgedienst um 06:00 Uhr beginnt (4 h < 11 h) */
    const ruheBef = bereitschaftRuheBefunde(m, {
      personId: "k1",
      von: HEUTE,
      bis: DI,
      dienstStart: (tag) => (tag === DI ? "06:00" : null),
    });
    expect(ruheBef.length).toBeGreaterThan(0);
    expect(ruheBef[0].tag).toBe(DI);

    /* Funktionsdienst OP-Saal 1: Soll 3 (2 besetzt) + k2 fehlt Fachweiterbildung OP */
    const imOp = m.personen.filter((p) => ["k1", "k2"].includes(p.id));
    const pK2 = m.personen.find((p) => p.id === "k2");
    const opBefunde = einteilungsBefunde(m, pK2, FRUEH, DI, {
      dienstAm: () => FRUEH,
      alleinOhnePartner: () => false,
      heute: DI,
      branchen: { personenImDienst: () => imOp },
    }).filter((b) => b.regel === "branche");

    expect(opBefunde.map((b) => b.regelId)).toEqual(
      expect.arrayContaining(["FUNKTION-BESETZUNG-01", "FUNKTION-QUAL-01"]),
    );
    expect(opBefunde.every((b) => b.stufe === "hinweis" && !sperrtBefund(b.regel))).toBe(true);

    /* UI-SSR für Klinik-Module */
    expect(renderToStaticMarkup(h(AbschnittsAnzeige, { da: GETEILT }))).toContain("18:00");
    expect(renderToStaticMarkup(h(BereitschaftsUebersicht, { m, datum: HEUTE }))).toContain("Bereitschaft Stufe II");
    expect(renderToStaticMarkup(h(FunktionsUebersicht, { m, datum: DI, dienstId: "F", personenImDienst: imOp }))).toContain("OP-Saal 1");
  });

  it("setzt Rotation tagesgenau auf Sicht- und Schreibgrenzen der Stationsleitungen um und schützt unbestätigte Wechsel", async () => {
    vi.setSystemTime(new Date(JETZT_BASIS));
    const tokLt = await tokKlinik("leitung", "el");
    const tokPl = await tokKlinik("planer", "ep");
    const tokSvIn = await tokKlinik("subplaner", "sv-in");
    const tokSvCh = await tokKlinik("subplaner", "sv-ch");

    const T_VOR = "2026-12-18";
    const T_ROT_VON = "2026-12-20";
    const T_ROT_MITTE = "2026-12-21";
    const T_ROT_BIS = "2026-12-22";
    const T_WECHSEL = "2026-12-28";

    /* Planung darf rotationen NICHT schreiben (403, nur org.edit / Leitung); Leitung speichert Rotationseinsatz + unbestätigten Wechsel (200) */
    const gPl = await bestandHolen(tokPl);
    const rotPlAbw = await bestandSpeichern(tokPl, gPl, (m) => {
      m.rotationen = {
        [`rot1|${T_ROT_VON}`]: { id: "rot1", personId: "k1", art: "einsatz", einheitId: "e-chir", von: T_ROT_VON, bis: T_ROT_BIS },
      };
    });
    expect(rotPlAbw.status).toBe(403);

    const gLtRot = await bestandHolen(tokLt);
    const rotSave = await bestandSpeichern(tokLt, gLtRot, (m) => {
      m.rotationen = {
        [`rot1|${T_ROT_VON}`]: { id: "rot1", personId: "k1", art: "einsatz", einheitId: "e-chir", von: T_ROT_VON, bis: T_ROT_BIS },
        [`wech1|${T_WECHSEL}`]: { id: "wech1", personId: "k1", art: "zugehoerigkeit", einheitId: "e-chir", von: T_WECHSEL, bis: null },
      };
    });
    expect(rotSave.status, rotSave.roh).toBe(200);

    const mUnbest = (await bestandHolen(tokLt)).bestand.mandanten[0];
    expect(rotationUnbestaetigt(mUnbest.rotationen, T_WECHSEL)).toHaveLength(1);
    expect(rotationEinheitAm(mUnbest.rotationen, "k1", T_VOR)).toBeNull();
    expect(rotationEinheitAm(mUnbest.rotationen, "k1", T_ROT_MITTE)).toBe("e-chir");
    /* Unbestätigter Wechsel wirkt am 28.12. NICHT -> kein Rotationswechsel (null, Stammeinheit Innere gilt) */
    expect(rotationEinheitAm(mUnbest.rotationen, "k1", T_WECHSEL)).toBeNull();

    /* Vor Einsatzbeginn (18.12.): SV Chirurgie darf k1 NICHT planen (403), SV Innere darf (200) */
    const gSvChVor = await bestandHolen(tokSvCh);
    expect(
      (await bestandSpeichern(tokSvCh, gSvChVor, (m) => {
        m.abweichungen[`k1|${T_VOR}`] = "F";
      })).status,
    ).toBe(403);

    const gSvInVor = await bestandHolen(tokSvIn);
    expect(
      (await bestandSpeichern(tokSvIn, gSvInVor, (m) => {
        m.abweichungen[`k1|${T_VOR}`] = "F";
      })).status,
    ).toBe(200);

    /* Während des Rotationseinsatzes (21.12.): SV Innere bekommt 403, SV Chirurgie plant k1 mit 200 */
    const gSvInMitte = await bestandHolen(tokSvIn);
    expect(
      (await bestandSpeichern(tokSvIn, gSvInMitte, (m) => {
        m.abweichungen[`k1|${T_ROT_MITTE}`] = "S";
      })).status,
    ).toBe(403);

    const gSvChMitte = await bestandHolen(tokSvCh);
    expect(
      (await bestandSpeichern(tokSvCh, gSvChMitte, (m) => {
        m.abweichungen[`k1|${T_ROT_MITTE}`] = "S";
      })).status,
    ).toBe(200);

    /* Leitung bestätigt den Wechsel mit Vermerk -> ab 28.12. Chirurgie, historische zugehoerigkeit bleibt unangetastet */
    const gLt = await bestandHolen(tokLt);
    const bestOk = await bestandSpeichern(tokLt, gLt, (m) => {
      m.rotationen[`wech1|${T_WECHSEL}`] = {
        ...m.rotationen[`wech1|${T_WECHSEL}`],
        bestaetigt: HEUTE,
        vermerk: "Freigabe Ärztliche Direktion",
      };
    });
    expect(bestOk.status, bestOk.roh).toBe(200);

    const mBest = (await bestandHolen(tokLt)).bestand.mandanten[0];
    const pK1 = mBest.personen.find((p) => p.id === "k1");
    expect(rotationUnbestaetigt(mBest.rotationen, T_WECHSEL)).toHaveLength(0);
    expect(rotationEinheitAm(mBest.rotationen, "k1", T_WECHSEL)).toBe("e-chir");
    expect(pK1.zugehoerigkeit).toEqual([{ ab: "2022-01-01", einheitId: "e-innere" }]);
  });
});

/* ==========================================================================
   5. BP 4 — INDUSTRIE (anlagen, maschinenqual, kontimodelle, Zuschläge & Rollen)
   ========================================================================== */
describe("W09-BP4: Branchenpaket Industrie — Anlagen, Maschinenqualifikation, Kontimodelle, Zuschläge & Rollen", () => {
  const RAUM = "w09bp4industrie";
  const T = {};
  const WOCHE_MO_FR = [true, true, true, true, true, false, false];
  const PRESSE = {
    id: "bm-presse",
    art: "anlage",
    name: "Tiefziehpresse 1",
    mindestBesetzung: { N: 2 },
    grundlage: "Gefährdungsbeurteilung GB-2026-11 § 4",
    laufzeit: {
      wochentage: WOCHE_MO_FR,
      ausnahmen: [{ datum: FEIERTAG, laeuft: false }],
    },
  };
  const KOMP_PRESSE = {
    id: "komp-presse",
    name: "Bedienung Tiefziehpresse 1",
    art: "geraet",
    betriebsmittelId: "bm-presse",
    wiederholungMonate: 12,
    befaehigtePerson: false,
    pflichtFuer: [],
    zugedacht: [],
  };
  const KOMP_BEFAEHIGT = {
    id: "komp-befaehigt",
    name: "Befähigte Person Tiefziehpresse 1",
    art: "geraet",
    betriebsmittelId: "bm-presse",
    wiederholungMonate: 12,
    befaehigtePerson: true,
    pflichtFuer: [],
    zugedacht: [],
  };

  beforeAll(async () => {
    vi.setSystemTime(new Date(JETZT_BASIS));
    const mandant = {
      id: "m-ind",
      name: "Stahlwerk Steinbach W09",
      status: "aktiv",
      tarif: "enterprise",
      branche: "produktion",
      bundesland: "NW",
      pakete: ["industrie"],
      einstellungen: {
        wochenstunden: 37.5,
        ruhezeit: 11,
        maxFolge: 6,
        nachtVon: "22:00",
        nachtBis: "06:00",
        branchenmodule: {
          anlagen: { an: true },
          maschinenqual: { an: true },
          kontimodelle: { an: true },
        },
      },
      zuschlaege: [
        { name: "Nachtarbeit 22–6 Uhr", art: "nacht", prozent: 25, aktiv: true },
        { name: "Sonntagsarbeit", art: "sonntag", prozent: 50, aktiv: true },
        { name: "Feiertagsarbeit", art: "feiertag", prozent: 125, aktiv: true },
        { name: "Samstagsarbeit", art: "samstag", prozent: 15, aktiv: true },
      ],
      einheiten: [{ id: "e-fert", name: "Presswerk", versatzTage: 0 }],
      standorte: [],
      dienstarten: [FRUEH, SPAET, NACHT],
      zyklus: { tage: ["-", "-", "-", "-", "-", "-", "-"] },
      anker: "2026-01-05",
      qualifikationen: [],
      kompetenzen: [KOMP_PRESSE, KOMP_BEFAEHIGT],
      betriebsmittel: [PRESSE],
      personen: [
        bauePerson("el", "leitung", "e-fert", { wochenstunden: 37.5 }),
        bauePerson("ep", "planer", "e-fert", { wochenstunden: 37.5 }),
        bauePerson("sv", "subplaner", "e-fert", { wochenstunden: 37.5 }),
        bauePerson("br", "betriebsrat", "e-fert", { wochenstunden: 37.5 }),
        bauePerson("i-gueltig", "mitarbeiter", "e-fert", {
          wochenstunden: 37.5,
          kompetenzNachweise: [{ kompetenzId: "komp-presse", ab: "2026-06-01" }],
        }),
        bauePerson("i-abgelaufen", "mitarbeiter", "e-fert", {
          wochenstunden: 37.5,
          kompetenzNachweise: [{ kompetenzId: "komp-presse", ab: "2024-03-01" }], // > 12 Monate alt -> abgelaufen
        }),
      ],
      abweichungen: {
        [`i-abgelaufen|${MI}`]: "N",
      },
      erfassung: {},
      anfragen: [],
      notrufe: [],
      nachrichten: [],
      dienstbuch: [],
      abwesenheiten: [],
    };

    await raumAnlegen(RAUM, mandant);
    T.LT = await anmeldenUeberCode(RAUM, "W09I-LEIT-0001", "leitung", "el", "m-ind");
    T.PL = await anmeldenUeberCode(RAUM, "W09I-PLAN-0002", "planer", "ep", "m-ind");
    T.SV = await anmeldenUeberCode(RAUM, "W09I-SVER-0003", "subplaner", "sv", "m-ind");
    T.MA = await anmeldenUeberCode(RAUM, "W09I-MITA-0004", "mitarbeiter", "i-gueltig", "m-ind");
    T.BR = await anmeldenUeberCode(RAUM, "W09I-BETR-0005", "betriebsrat", "br", "m-ind");
  });

  it("meldet ANLAGEN- & MASCHQUAL-Hinweise bei Unterbesetzung/abgelaufener Unterweisung, schweigt bei Feiertagsstillstand und respektiert Abhängigkeits-Gate", async () => {
    const m = (await bestandHolen(T.LT)).bestand.mandanten[0];
    const pAlt = m.personen.find((p) => p.id === "i-abgelaufen");
    const pOk = m.personen.find((p) => p.id === "i-gueltig");

    /* Matrix Person × Anlage: gültig vs. abgelaufen */
    const matrix = qualifikationsMatrix(m, MI, kompetenzStand);
    const zelleVon = (pid) => matrix.zeilen.find((z) => z.personId === pid).zellen["bm-presse"].stand;
    expect(zelleVon("i-gueltig")).toBe("gueltig");
    expect(zelleVon("i-abgelaufen")).toBe("abgelaufen");
    expect(anlagenMerkmale(m, pOk, MI, kompetenzStand)).toEqual(["anlage:bm-presse"]);
    expect(anlagenMerkmale(m, pAlt, MI, kompetenzStand)).toEqual([]);

    /* Mittwoch 23.12.2026 Nacht: Presse läuft (Mindestbesetzung 2), nur i-abgelaufen eingeteilt -> beide Hinweise, keine Sperre */
    const befMi = hindernisBefunde(m, pAlt, MI, NACHT, {}).filter((b) => b.regel === "branche");
    expect(befMi.map((b) => b.regelId)).toEqual(
      expect.arrayContaining(["ANLAGEN-BESETZUNG-01", "MASCHQUAL-BESETZUNG-01"]),
    );
    const anlBef = befMi.find((b) => b.regelId === "ANLAGEN-BESETZUNG-01");
    expect(anlBef.quelle).toContain("Gefährdungsbeurteilung GB-2026-11 § 4");
    expect(befMi.every((b) => b.stufe === "hinweis" && b.sperrt === false)).toBe(true);

    /* Feiertagsausnahme 25.12.2026 (laeuft: false): kein Bedarf, null Hinweise */
    expect(anlageLaeuft(PRESSE, FEIERTAG)).toEqual({ laeuft: false, offen: false });
    const befFeiertag = hindernisBefunde(m, pAlt, FEIERTAG, NACHT, {}).filter((b) => b.regel === "branche");
    expect(befFeiertag).toEqual([]);

    /* Abhängigkeits-Gate: Schaltet die Leitung „anlagen“ ab, wirkt auch „maschinenqual“ sofort nicht mehr */
    const mAnlagenAus = {
      ...m,
      einstellungen: {
        ...m.einstellungen,
        branchenmodule: { ...m.einstellungen.branchenmodule, anlagen: { an: false } },
      },
    };
    expect(modulAktiv(mAnlagenAus, "anlagen")).toBe(false);
    expect(modulAktiv(mAnlagenAus, "maschinenqual")).toBe(false);
    expect(hindernisBefunde(mAnlagenAus, pAlt, MI, NACHT, {}).filter((b) => b.regel === "branche")).toEqual([]);
  });

  it("rechnet 5-Gruppen-Vollkonti (FFSSNN----), Jahresabgleich, Vorlagen-Parität und Rollen-Gate der Modellübernahme exakt", () => {
    const konti5 = {
      tage: ["F", "F", "S", "S", "N", "N", "-", "-", "-", "-"],
      gruppen: 5,
      versatzTage: 2,
      vollkonti: true,
      dienste: ["F", "S", "N"],
    };
    const vorschlag = versatzVorschlag(konti5.tage, 5);
    expect(vorschlag).toEqual({
      versatzTage: 2,
      gleichmaessig: true,
      besetzung: { F: 1, S: 1, N: 1 },
    });

    const kz = kontiKennzahlen(konti5, DIENST_VORLAGEN);
    expect(kz).toMatchObject({
      zyklus: 10,
      wochenstunden: 33.6, // 6 × 8 h = 48 h in 10 Tagen -> 33,6 h/Woche
      luecken: 0,
      maxSerie: 6,
      maxNacht: 2,
      ruheUnter11: 0,
      rueckwaerts: 0,
      mindestJeDienst: { F: 1, S: 1, N: 1 },
      sonntagsarbeit: true,
    });

    /* Hinweise: Serie 6 > Richtwert 5 + neutraler Sonn-/Feiertagshinweis (§§ 9–13 ArbZG) */
    const hinw = kontiHinweise(kz, konti5);
    expect(hinw.map((x) => x.kennung)).toEqual(expect.arrayContaining(["serie", "sonntag"]));

    /* Jahresabgleich: ohne Sollzeit offen; bei 42-h-4x4-Modell gegen 37,5 h Sollzeit -> Freischicht-Vorschlag, nie eingetragen */
    expect(jahresabgleich(kz, null, 8)).toMatchObject({ offen: true, eingetragen: false });

    const vierMalVier = MODELLE.find((x) => x.id === "vier-x-vier-entzerrt");
    const kz4x4 = kontiKennzahlen(vierMalVier, DIENST_VORLAGEN);
    expect(kz4x4.wochenstunden).toBe(42);
    const abgl = jahresabgleich(kz4x4, 37.5, 8);
    expect(abgl).toMatchObject({
      offen: false,
      differenzJahr: 234,          // (42 - 37.5) × 52 = 234 h/Jahr
      freischichtenVorschlag: 29,  // floor(234 / 8) = 29 Freischichten
      eingetragen: false,
    });

    /* Parität zwischen kontiKennzahlen und modellPruefen über alle Industrie-Vorlagen */
    for (const vorl of modellFuerBranche("produktion")) {
      const mp = modellPruefen(vorl);
      const kk = kontiKennzahlen(vorl, DIENST_VORLAGEN);
      expect(mp.wochenstunden, vorl.id).toBe(kk.wochenstunden);
      expect(mp.luecken, vorl.id).toBe(kk.luecken);
      expect(mp.maxSerie, vorl.id).toBe(kk.maxSerie);
      expect(mp.maxNacht, vorl.id).toBe(kk.maxNacht);
    }

    /* Rollenprüfung für Modellübernahme: Leitung & Planung ja, SV/Mitarbeitende/Betriebsrat nein, fehlendes staff.edit nein */
    const darfRolle = (rolle) => (recht) => darf({ rolle, person: { id: "x", rolle, bereich: "e-fert" }, mandant: {} }, recht);
    expect(darfKontiUebernehmen(darfRolle("leitung"))).toBe(true);
    expect(darfKontiUebernehmen(darfRolle("planer"))).toBe(true);
    expect(darfKontiUebernehmen(darfRolle("subplaner"))).toBe(false);
    expect(darfKontiUebernehmen(darfRolle("mitarbeiter"))).toBe(false);
    expect(darfKontiUebernehmen(darfRolle("betriebsrat"))).toBe(false);
    expect(darfKontiUebernehmen((r) => r === "org.edit")).toBe(false); // ohne staff.edit -> fail-closed
  });

  it("speichert Kontimodell & Weihnachts-/Wochenend-Schichtfolge über HTTP, rechnet Industrie-Zuschläge und rendert alle BP-4-Oberflächen", async () => {
    /* Beschäftigte und Betriebsrat dürfen weder Anlagen noch Schichtmodelle ändern */
    const gBr = await bestandHolen(T.BR);
    expect(
      (await bestandSpeichern(T.BR, gBr, (m) => {
        m.betriebsmittel = [];
      })).status,
    ).toBe(403);

    const gPl = await bestandHolen(T.PL);
    const uebernommen = kontiAlsSchichtmodell(
      gPl.bestand.mandanten[0],
      { tage: ["F", "F", "S", "S", "N", "N", "-", "-", "-", "-"], gruppen: 5, versatzTage: 2 },
      "5-Gruppen Vollkonti Presswerk",
      HEUTE,
      () => 0.42,
    );
    expect("fehler" in uebernommen).toBe(false);
    expect(uebernommen.liste).toHaveLength(1);

    /* Planung trägt eine Vollkonti-Weihnachtsfolge für i-gueltig ein:
       - Do 24.12.2026 Nacht 22:00–06:00 (in Fr 25.12. 1. Weihnachtstag hinein -> 2 h Do + 6 h Feiertag am 25.12., 8 h Nacht)
       - Sa 19.12.2026 Spät 14:00–22:00 (regulärer Samstag -> 8 h Samstag, 0 h Nacht da Nacht ab 22:00)
       - So 27.12.2026 Nacht 22:00–06:00 (2 h Sonntag + 6 h Montag, 8 h Nacht) */
    const saveOk = await bestandSpeichern(T.PL, gPl, (m) => {
      m[MODELLE_FELD] = uebernommen.liste;
      m.abweichungen = {
        ...m.abweichungen,
        "i-gueltig|2026-12-19": "S",
        "i-gueltig|2026-12-24": "N",
        [`i-gueltig|${SO_DEZ}`]: "N",
      };
      m.erfassung = {
        "i-gueltig|2026-12-19": { start: "14:00", ende: "22:00", pause: 30, bestaetigt: true },
        "i-gueltig|2026-12-24": { start: "22:00", ende: "06:00", pause: 30, bestaetigt: true },
        [`i-gueltig|${SO_DEZ}`]: { start: "22:00", ende: "06:00", pause: 30, bestaetigt: true },
      };
    });
    expect(saveOk.status, saveOk.roh).toBe(200);

    const mAkt = (await bestandHolen(T.LT)).bestand.mandanten[0];
    const pOk = mAkt.personen.find((p) => p.id === "i-gueltig");
    const zs = zuschlagStunden(mAkt, pOk, "2026-12");
    expect(zs).toEqual({
      nacht: 16,    // 24.12. (8 h) + 27.12. (8 h)
      feiertag: 6,  // 25.12. 00:00–06:00 aus der Heiligabend-Nachtschicht
      sonntag: 2,   // 27.12. 22:00–24:00
      samstag: 8,   // 19.12. 14:00–22:00
      gesamt: 22.5, // 3 × 7,5 h Netto
    });
    const zw = zuschlagWert(mAkt, pOk, "2026-12");
    // 16×0.25 (4.0) + 2×0.50 (1.0) + 6×1.25 (7.5) + 8×0.15 (1.2) = 13.7 Ausgleichsstunden
    expect(zw.summe).toBe(13.7);

    /* UI-SSR aller BP-4-Komponenten + Gesamtschale BranchenModule */
    expect(renderToStaticMarkup(h(AnlagenUebersicht, { m: mAkt, datum: MI }))).toContain("Tiefziehpresse 1");
    expect(renderToStaticMarkup(h(AnlagenPflege, { m: mAkt, datum: MI, schreibe: () => {} }))).toContain("Grundlage der Mindestbesetzung");
    expect(renderToStaticMarkup(h(QualifikationsMatrix, { m: mAkt, datum: MI, stand: kompetenzStand }))).toContain("Tiefziehpresse 1");
    const htmlKonti = renderToStaticMarkup(
      h(KontiAssistent, { dienstarten: DIENST_VORLAGEN, sollWochenstunden: 37.5, stichtag: HEUTE }),
    );
    expect(htmlKonti).toContain("Kontischichtmodell");
    expect(htmlKonti).toContain("Gruppen");
    expect(htmlKonti).not.toContain("Dienstarten ohne Zeiten");

    const htmlSchaleLeitung = renderToStaticMarkup(
      h(BranchenModule, {
        sitz: { rolle: "kunde", zugangRolle: "leitung", person: mAkt.personen[0], mandant: mAkt },
        akt: { setzeEinstellung: () => {} },
        darf: (r) => darf({ rolle: "leitung", person: mAkt.personen[0], mandant: mAkt }, r),
        kontext: { personenImDienst: () => [pOk] },
      }),
    );
    expect(htmlSchaleLeitung).toContain("Anlagenbindung");
    expect(htmlSchaleLeitung).toContain("Maschinenqualifikationen");
    expect(htmlSchaleLeitung).toContain("Kontischichtmodelle mit Stufenversatz");
    expect(htmlSchaleLeitung).toContain("Paket nicht gebucht"); // fremde Pakete bleiben sauber gesperrt
    expect(SA_DEZ).toBe("2026-12-26");
  });
});
