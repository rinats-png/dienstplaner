/* ==========================================================================
   W-B17 (W-AUD-02) — Pro-Key Tarifdurchsetzung (08.03, 07.04, 09.02, 09.03, 11.02, 12.03)

   Prüft alle neu verdrahteten Pro-Schlüssel in `server/funktionen/daten.mjs`:
     - T3 (Nachweise und Nachweispflege: personen[].qualNachweise; nurStatus mit ablauf=null frei)
     - T4 (Kompetenzen: m.kompetenzen & personen[].kompetenzNachweise inkl. zurueckgenommen als entfernen)
     - T5 (Einarbeitung: m.einarbeitung)
     - P6 (Planwirkung der Schichtmodelle je Person: m.schichtmodelle, m.schichtmodellFassungen,
           personen[].schichtmodellZuordnungen; einfaches m.zyklus bleibt Basis)
     - P9 (Selbstplanung: m.selbstplanung; Austragen, Runde schließen & Löschen als entfernen)
     - P10 (Sondereinsätze: m.sondereinsaetze)
     - P21 (Ausgleich planen: m.abwesenheiten mit art === "ausgleich"; urlaub/krank bleiben Basis)
     - S7 (Korrekturrevisionen: POST /api/monatsabschluss korrektur-beginnen/freigeben/verwerfen)
     - S8 (Abrechnungsdaten/Zuschläge: PUT /api/bestand m.zuschlaege sowie POST /api/zuschlagsbasis
           und POST /api/zuschlagsregeln)

   Beide Modi:
     - Default / "protokoll": erlaubt + Header `x-centric-tarif-pruefung: waere-blockiert` + Shadow-Zähler
     - "strikt": blockiert `basis` mit HTTP 403 (`TARIF_FUNKTION_NICHT_ENTHALTEN`), erlaubt `pro`
   Wegwerfablage, synthetische Daten, feste Systemzeit.
   ========================================================================== */
// zeit-ok: feste Systemzeit (fake timers, nur Date) für deterministische Stichtage.
import { describe, it, expect, beforeAll, afterAll, afterEach, vi } from "vitest";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { PREISVERSION_2027, preisCacheInvalidieren } from "../server/lib/preise.mjs";
import { TARIF_FEHLERCODES, tarifDurchsetzungModus } from "../server/lib/tarifzugriff.mjs";
import { tarifShadowZaehler, tarifShadowZuruecksetzen } from "../server/lib/tarif-weg.mjs";
import { preisverwaltungVertragKey } from "../server/lib/preisverwaltung.mjs";
import { BETREIBER_LEER } from "../src/lib/fachlogik.js";
import { VERSION } from "../src/migration.js";

const WIRT = "127.0.0.1:3000";
const JETZT_ISO = "2027-01-15T09:00:00.000Z";
const ENV_KEYS = [
  "CENTRIC_DATEN",
  "CENTRIC_ABLAGE",
  "CENTRIC_PFEFFER",
  "CENTRIC_TARIFDURCHSETZUNG",
  "CENTRIC_LOHNARTEN_EDITOR",
  "CENTRIC_LOHN_ZUSCHLAGSBASIS",
];
const envBackup = Object.fromEntries(ENV_KEYS.map((k) => [k, process.env[k]]));

const betreiber = {
  ...BETREIBER_LEER,
  firma: "Synth B17 Tarif GmbH",
  anschrift: "Teststraße 1\n00000 Prüfstadt",
  ustId: "DE000000000",
  iban: "DE00000000000000000000",
  steuersatz: 19,
  zahlungsziel: 14,
};

const person = (id, rolle = "mitarbeiter", extra = {}) => ({
  id,
  vorname: "V",
  nachname: `N${id}`,
  rolle,
  bereich: "ALLE",
  status: "aktiv",
  geburtstag: "1985-01-01",
  qualifikationen: [],
  qualNachweise: [],
  kompetenzNachweise: [],
  zugehoerigkeit: [{ ab: "2020-01-01", einheitId: "e1" }],
  ...extra,
});

const basisMandant = (id, extra = {}) => ({
  id,
  name: `B17 ${id}`,
  branche: "sicherheit",
  status: "aktiv",
  seit: "2026-10-01",
  kontakt: "kontakt@example.invalid",
  anschrift: "Testweg 1\n00000 Prüfstadt",
  tarif: "basis",
  preisversion: PREISVERSION_2027,
  preisversionZustimmungen: [],
  rabattGrund: 0,
  pakete: [],
  paketZustimmungen: [],
  paketGrundlage: [],
  preisgestaltung: {},
  standorte: [{ id: "s1", name: "Hauptsitz" }],
  einheiten: [{ id: "e1", name: "Team 1", standortId: "s1", versatzTage: 0 }],
  dienstarten: [{ id: "F", name: "Früh", start: "06:00", ende: "14:00", pause: 30, mindest: { mo_do: 0, fr: 0, sa: 0, so: 0 } }],
  qualifikationen: [
    { id: "q-ablauf", name: "Ersthelfer", gueltigMonate: 24 },
    { id: "q-status", name: "Masernschutz", nurStatus: true },
  ],
  zyklus: { tage: ["F", "-", "-", "-", "-", "-", "-"] },
  anker: "2026-01-05",
  einstellungen: { ruhezeit: 11, maxFolge: 6 },
  personen: [
    person("l1", "leitung"),
    person("ma1", "mitarbeiter"),
  ],
  betriebsmittel: [],
  kompetenzen: [],
  einarbeitung: [],
  selbstplanung: [],
  sondereinsaetze: [],
  zuschlaege: [],
  abweichungen: {},
  abwesenheiten: [],
  erfassung: {},
  einstempeln: {},
  anfragen: [],
  nachrichten: [],
  bestaetigungen: [],
  protokoll: [],
  ...extra,
});

const dbMit = (m) => ({ version: VERSION, stand: 1, betreiber, tarife: [], protokoll: [], rechnungen: [], mandanten: [m] });

let wurzel;
let laden;
let B;
let daten;
let kontoSchreiben;
let ablageSchluessel;
let nr = 0;
const ctx = {};

const reqAuf = async (pfad, { methode = "POST", rumpf, token } = {}) => {
  nr += 1;
  const kopf = {
    host: WIRT,
    origin: `http://${WIRT}`,
    "x-forwarded-for": `10.91.${Math.floor(nr / 250) % 250}.${nr % 250}`,
  };
  if (methode !== "GET") kopf["content-type"] = "application/json";
  if (token) kopf.authorization = `Bearer ${token}`;
  const res = await daten(new Request(`http://${WIRT}${pfad}`, {
    method: methode,
    headers: kopf,
    ...(methode === "GET" ? {} : { body: JSON.stringify(rumpf ?? {}) }),
  }), {});
  const roh = await res.text();
  let json = {};
  try { json = JSON.parse(roh); } catch { /* leer */ }
  return { status: res.status, headers: res.headers, json, roh };
};

const putAenderung = async (token, mutiere) => {
  const g = await reqAuf("/api/bestand", { methode: "GET", token });
  expect(g.status, g.roh).toBe(200);
  const b = structuredClone(g.json.bestand);
  mutiere(b.mandanten[0], b);
  return reqAuf("/api/bestand", { methode: "PUT", token, rumpf: { bestand: b, etag: g.json.etag, durch: "B17-Test" } });
};

async function raumAnlegen(key, mandantExtra) {
  const raum = `b17-${key}`;
  const mandantId = `m-${key}`;
  await B.bestandSchreiben(laden(), raum, dbMit(basisMandant(mandantId, mandantExtra)), { durch: "B17-Test" });
  const code = `B17T-${key.slice(0, 4).toUpperCase().padEnd(4, "X")}-LT01`;
  await kontoSchreiben(laden(), ablageSchluessel(code), {
    name: `leitung-${key}`,
    bestand: raum,
    rolle: "leitung",
    person: "l1",
    betrieb: 0,
    mandantId,
    angelegt: "2026-01-01T00:00:00.000Z",
  });
  const login = await reqAuf("/api/anmelden", { rumpf: { zugangscode: code } });
  expect(login.status, `${key}: ${login.roh}`).toBe(200);
  ctx[key] = { raum, mandantId, token: login.json.token };
}

beforeAll(async () => {
  wurzel = await mkdtemp(path.join(tmpdir(), "centric-b17-"));
  process.env.CENTRIC_DATEN = wurzel;
  process.env.CENTRIC_ABLAGE = "dateien";
  process.env.CENTRIC_PFEFFER = ["pfeffer", "b17", "tarifzugriff", "test", "0123456789"].join("-");
  delete process.env.CENTRIC_TARIFDURCHSETZUNG;
  delete process.env.CENTRIC_LOHNARTEN_EDITOR;
  delete process.env.CENTRIC_LOHN_ZUSCHLAGSBASIS;

  const { getStore } = await import("../server/lib/ablage.mjs");
  laden = () => getStore({ name: "centric", consistency: "strong" });
  const schutz = await import("../server/lib/schutz.mjs");
  for (const art of Object.keys(schutz.GRENZEN)) {
    schutz.GRENZEN[art] = { ...schutz.GRENZEN[art], versuche: 100000 };
  }
  B = await import("../server/lib/bestand.mjs");
  daten = (await import("../server/funktionen/daten.mjs")).default;
  ({ kontoSchreiben } = await import("../server/lib/konten.mjs"));
  ({ ablageSchluessel } = await import("../server/lib/codes.mjs"));

  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date(JETZT_ISO));

  await raumAnlegen("bas", { tarif: "basis" });
  await raumAnlegen("pro", { tarif: "pro" });
  await raumAnlegen("bs6", { tarif: "basis" });
  await laden().setJSON(preisverwaltungVertragKey(ctx.bs6.raum, ctx.bs6.mandantId), {
    aktuell: {
      gueltigAb: "2027-01-01",
      gueltigBis: "2027-12-31",
      funktionsumfang: { S6: true },
    },
  });
}, 120000);

afterEach(() => {
  delete process.env.CENTRIC_TARIFDURCHSETZUNG;
  delete process.env.CENTRIC_LOHNARTEN_EDITOR;
  delete process.env.CENTRIC_LOHN_ZUSCHLAGSBASIS;
  tarifShadowZuruecksetzen();
});

afterAll(async () => {
  vi.useRealTimers();
  for (const k of ENV_KEYS) {
    if (envBackup[k] === undefined) delete process.env[k];
    else process.env[k] = envBackup[k];
  }
  preisCacheInvalidieren();
  if (wurzel) await rm(wurzel, { recursive: true, force: true });
});

describe("W-B17: Pro-Key Tarifdurchsetzung (protokoll + strikt + entfernen)", () => {
  it("behält CENTRIC_TARIFDURCHSETZUNG Default 'protokoll'", () => {
    delete process.env.CENTRIC_TARIFDURCHSETZUNG;
    expect(tarifDurchsetzungModus()).toBe("protokoll");
  });

  const faelle = [
    [
      "T3",
      "qualNachweise mit Ablaufdatum",
      (m, tag) => {
        m.personen[1].qualNachweise.push({ qualId: "q-ablauf", ablauf: "2028-01-15", datei: `nachweis-${tag}.pdf` });
      },
      (m) => { m.personen[1].qualNachweise = []; },
    ],
    [
      "T4",
      "m.kompetenzen",
      (m, tag) => {
        m.kompetenzen.push({ id: `k-${tag}`, name: `Kompetenz ${tag}`, art: "sonst", pflichtFuer: [], zugedacht: [] });
      },
      (m) => { m.kompetenzen = []; },
    ],
    [
      "T4",
      "personen[].kompetenzNachweise",
      (m, tag) => {
        m.personen[1].kompetenzNachweise.push({ kompetenzId: `kn-${tag}`, ab: "2027-01-15", bis: null, zurueckgenommen: null, durch: "Leitung" });
      },
      (m) => {
        if (m.personen[1].kompetenzNachweise[0]) {
          m.personen[1].kompetenzNachweise[0].zurueckgenommen = "2027-01-15";
        }
      },
    ],
    [
      "T5",
      "m.einarbeitung",
      (m, tag) => {
        m.einarbeitung.push({ personId: "ma1", mentorId: "l1", von: "2027-02-01", bis: "2027-02-28", ziel: `Einarbeitung ${tag}` });
      },
      (m) => { m.einarbeitung = []; },
    ],
    [
      "P6",
      "m.schichtmodelle",
      (m, tag) => {
        m.schichtmodelle = [...(m.schichtmodelle || []), { id: `sm-${tag}`, name: `Modell ${tag}`, tage: ["F", "-"] }];
      },
      (m) => { m.schichtmodelle = []; },
    ],
    [
      "P6",
      "personen[].schichtmodellZuordnungen",
      (m, tag) => {
        if (!Array.isArray(m.schichtmodelle) || !m.schichtmodelle.some((s) => s.id === "sm-ref")) {
          m.schichtmodelle = [...(m.schichtmodelle || []), { id: "sm-ref", name: "Ref", tage: ["F", "-"] }];
        }
        const bisher = Array.isArray(m.personen[1].schichtmodellZuordnungen) ? m.personen[1].schichtmodellZuordnungen : [];
        if (bisher.length === 0) {
          m.personen[1].schichtmodellZuordnungen = [
            { id: "z-alt", modellId: "betrieb", gueltigAb: null, gueltigBis: "2027-02-28" },
            { id: `z-${tag}`, modellId: "sm-ref", gueltigAb: "2027-03-01", gueltigBis: null, versatz: 0 },
          ];
        } else {
          const letztes = bisher[bisher.length - 1];
          const trenntag = tag === "strikt" ? "2027-03-31" : "2027-04-30";
          const starttag = tag === "strikt" ? "2027-04-01" : "2027-05-01";
          m.personen[1].schichtmodellZuordnungen = [
            ...bisher.slice(0, -1),
            { ...letztes, gueltigBis: trenntag },
            { id: `z-${tag}`, modellId: "sm-ref", gueltigAb: starttag, gueltigBis: null, versatz: 0 },
          ];
        }
      },
      (m) => {
        m.personen[1].schichtmodellZuordnungen = [
          { id: "z-alt", modellId: "betrieb", gueltigAb: null, gueltigBis: "2027-02-28" },
        ];
      },
    ],
    [
      "P9",
      "m.selbstplanung (Runde öffnen)",
      (m, tag) => {
        m.selbstplanung.push({
          id: `sp-${tag}`,
          monat: tag === "prot" ? "2027-03" : tag === "strikt" ? "2027-04" : "2027-05",
          status: "offen",
          deckelung: true,
          geoeffnet: JETZT_ISO,
          schliesst: "2027-01-22",
          eintraege: [],
        });
      },
      (m) => { m.selbstplanung = []; },
    ],
    [
      "P10",
      "m.sondereinsaetze",
      (m, tag) => {
        m.sondereinsaetze.push({ id: `se-${tag}`, titel: `Sonder ${tag}`, datum: "2027-02-10", start: "10:00", ende: "14:00", pause: 0, zugeteilt: [] });
      },
      (m) => { m.sondereinsaetze = []; },
    ],
    [
      "P21",
      "m.abwesenheiten (art: ausgleich)",
      (m, tag) => {
        m.abwesenheiten.push({ id: `abw-${tag}`, personId: "ma1", art: "ausgleich", von: "2027-02-12", bis: "2027-02-12", notiz: "" });
      },
      (m) => { m.abwesenheiten = m.abwesenheiten.filter((a) => a.art !== "ausgleich"); },
    ],
    [
      "S8",
      "m.zuschlaege (PUT ohne Lohnarten-Editor)",
      (m, tag) => {
        m.zuschlaege.push({ id: `zu-${tag}`, name: `Nacht ${tag}`, art: "nacht", satz: 25, aktiv: true });
      },
      (m) => { m.zuschlaege = []; },
    ],
  ];

  for (const [key, beschreibung, hinzufuegen, entfernen] of faelle) {
    it(`${key} (${beschreibung}): protokoll loggt, strikt blockiert basis & erlaubt pro, entfernen bleibt frei`, async () => {
      // 1. protokoll (Default) auf basis: 200 + Header + Shadow-Zähler
      delete process.env.CENTRIC_TARIFDURCHSETZUNG;
      tarifShadowZuruecksetzen();
      const rProt = await putAenderung(ctx.bas.token, (m) => hinzufuegen(m, "prot"));
      expect(rProt.status, `${key} protokoll basis: ${rProt.roh}`).toBe(200);
      expect(rProt.headers.get("x-centric-tarif-pruefung"), `${key} protokoll header`).toBe("waere-blockiert");
      expect(tarifShadowZaehler()[`${key}|${TARIF_FEHLERCODES.NICHT_ENTHALTEN}|basis`], `${key} shadow zaehler`).toBe(1);

      // 2. strikt auf basis: 403 neutral
      process.env.CENTRIC_TARIFDURCHSETZUNG = "strikt";
      const rStrikt = await putAenderung(ctx.bas.token, (m) => hinzufuegen(m, "strikt"));
      expect(rStrikt.status, `${key} strikt basis: ${rStrikt.roh}`).toBe(403);
      expect(rStrikt.json.code, `${key} strikt code`).toBe(TARIF_FEHLERCODES.NICHT_ENTHALTEN);
      expect(rStrikt.json.ok).toBe(false);

      // 3. strikt auf basis: entfernen / zurücknehmen bleibt erlaubt
      const rEntf = await putAenderung(ctx.bas.token, (m) => entfernen(m));
      expect(rEntf.status, `${key} strikt basis entfernen: ${rEntf.roh}`).toBe(200);

      // 4. strikt auf pro: 200 ohne Sperre
      const rPro = await putAenderung(ctx.pro.token, (m) => hinzufuegen(m, "pro"));
      expect(rPro.status, `${key} strikt pro: ${rPro.roh}`).toBe(200);
      expect(rPro.headers.get("x-centric-tarif-pruefung")).toBeNull();
    });
  }

  it("P9: Runde schließen & eigenen Eintrag zurücknehmen bleiben als entfernen frei", async () => {
    delete process.env.CENTRIC_TARIFDURCHSETZUNG;
    const add = await putAenderung(ctx.bas.token, (m) => {
      m.selbstplanung.push({
        id: "sp-close",
        monat: "2027-06",
        status: "offen",
        deckelung: true,
        geoeffnet: JETZT_ISO,
        schliesst: "2027-01-22",
        eintraege: [{ personId: "ma1", datum: "2027-06-02", dienstId: "F", zeit: JETZT_ISO }],
      });
    });
    expect(add.status, add.roh).toBe(200);

    process.env.CENTRIC_TARIFDURCHSETZUNG = "strikt";
    const austragen = await putAenderung(ctx.bas.token, (m) => {
      const r = m.selbstplanung.find((x) => x.id === "sp-close");
      r.eintraege = [];
    });
    expect(austragen.status, austragen.roh).toBe(200);

    const schliessen = await putAenderung(ctx.bas.token, (m) => {
      const r = m.selbstplanung.find((x) => x.id === "sp-close");
      r.status = "geschlossen";
      r.geschlossen = JETZT_ISO;
    });
    expect(schliessen.status, schliessen.roh).toBe(200);
  });

  it("T3/P21/P6: Basis-Pflicht- und Grundfunktionen bleiben frei (nurStatus, urlaub/krank, zyklus)", async () => {
    process.env.CENTRIC_TARIFDURCHSETZUNG = "strikt";
    const rBasis = await putAenderung(ctx.bas.token, (m) => {
      m.personen[1].qualNachweise.push({ qualId: "q-status", ablauf: null, datei: null, vorhanden: true });
      m.abwesenheiten.push({ id: "u1", personId: "ma1", art: "urlaub", von: "2027-03-01", bis: "2027-03-02", notiz: "" });
      m.zyklus = { tage: ["-", "F", "-", "-", "-", "-", "-"] };
    });
    expect(rBasis.status, rBasis.roh).toBe(200);
    expect(rBasis.headers.get("x-centric-tarif-pruefung")).toBeNull();
  });

  it("T3: Ablaufdatum an einer nurStatus-Qualifikation wird in strikt blockiert (fail-closed)", async () => {
    process.env.CENTRIC_TARIFDURCHSETZUNG = "strikt";
    const r = await putAenderung(ctx.bas.token, (m) => {
      m.personen[1].qualNachweise = [{ qualId: "q-status", ablauf: "2028-06-01", datei: null, vorhanden: true }];
    });
    expect(r.status, r.roh).toBe(403);
    expect(r.json.code).toBe(TARIF_FEHLERCODES.NICHT_ENTHALTEN);
  });

  it("P6: schichtmodellFassungen (Änderung & Nicht-Objekt) werden fail-closed geprüft", async () => {
    delete process.env.CENTRIC_TARIFDURCHSETZUNG;
    tarifShadowZuruecksetzen();
    const rProt = await putAenderung(ctx.bas.token, (m) => {
      m.schichtmodelle = [{ id: "sm-f", name: "Fassung", tage: ["F", "-"] }];
      m.schichtmodellFassungen = { "sm-f": [{ gueltigAb: "2027-02-01", tage: ["F", "-"] }] };
    });
    expect(rProt.status, rProt.roh).toBe(200);
    expect(rProt.headers.get("x-centric-tarif-pruefung")).toBe("waere-blockiert");
    expect(tarifShadowZaehler()[`P6|${TARIF_FEHLERCODES.NICHT_ENTHALTEN}|basis`]).toBe(1);

    process.env.CENTRIC_TARIFDURCHSETZUNG = "strikt";
    const rBad = await putAenderung(ctx.bas.token, (m) => {
      m.schichtmodellFassungen = [];
    });
    expect(rBad.status, rBad.roh).toBe(403);
    expect(["SCHICHTMODELL_FORM", TARIF_FEHLERCODES.NICHT_ENTHALTEN]).toContain(rBad.json.code);
  });

  it("S7 & S8: feuern eigenständig trotz S6-Override auf korrektur-beginnen, zuschlagsbasis & zuschlagsregeln", async () => {
    process.env.CENTRIC_LOHNARTEN_EDITOR = "true";
    process.env.CENTRIC_LOHN_ZUSCHLAGSBASIS = "true";

    const routen = [
      ["S7", "/api/monatsabschluss", { aktion: "korrektur-beginnen", monat: "2026-12", anlass: "fehler", grund: "Pruefung" }],
      ["S8", "/api/zuschlagsbasis", { zuschlagsbasis: { nacht: "grundlohn" } }],
      ["S8", "/api/zuschlagsregeln", { zuschlaege: [] }],
    ];

    for (const [erwarteterKey, pfad, body] of routen) {
      delete process.env.CENTRIC_TARIFDURCHSETZUNG;
      tarifShadowZuruecksetzen();
      const rProt = await reqAuf(pfad, { token: ctx.bs6.token, rumpf: body });
      expect(rProt.headers.get("x-centric-tarif-pruefung"), `${erwarteterKey} ${pfad} protokoll header`).toBe("waere-blockiert");
      expect(tarifShadowZaehler()[`${erwarteterKey}|${TARIF_FEHLERCODES.NICHT_ENTHALTEN}|basis`], `${erwarteterKey} ${pfad} zaehler`).toBe(1);

      process.env.CENTRIC_TARIFDURCHSETZUNG = "strikt";
      const rStrikt = await reqAuf(pfad, { token: ctx.bs6.token, rumpf: body });
      expect(rStrikt.status, `${erwarteterKey} ${pfad} strikt basis`).toBe(403);
      expect(rStrikt.json.code).toBe(TARIF_FEHLERCODES.NICHT_ENTHALTEN);

      const rPro = await reqAuf(pfad, { token: ctx.pro.token, rumpf: body });
      expect(rPro.json.code, `${erwarteterKey} ${pfad} strikt pro`).not.toBe(TARIF_FEHLERCODES.NICHT_ENTHALTEN);
      expect(rPro.headers.get("x-centric-tarif-pruefung")).toBeNull();
    }

    // S7 korrektur-verwerfen bleibt als entfernen frei.
    process.env.CENTRIC_TARIFDURCHSETZUNG = "strikt";
    const rVerw = await reqAuf("/api/monatsabschluss", {
      token: ctx.bs6.token,
      rumpf: { aktion: "korrektur-verwerfen", monat: "2026-12", grund: "Abbruch" },
    });
    expect(rVerw.json.code).not.toBe(TARIF_FEHLERCODES.NICHT_ENTHALTEN);
  });
});
