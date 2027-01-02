/* ==========================================================================
   HL06-TARIFE-RABATTE-ENTSCHEID — Verbindliche Regressionstestsuite für alle
   Tarif-, Rabatt- und Großkunden-Entscheidungen (Stand 20.12.2026).

   Abgedeckte Pflichtbereiche:
     1. Entscheidungen #1/#2 (20.12.2026):
        - 1. aktiver planungsberechtigter Betriebsleiter kostenlos & NICHT
          gegen die 15/16-Schwelle
        - 15 gezählte + 1. BL = Standard; ab 16 gezählte = individuell
        - weitere BL (+1), subplaner mit eigenem Planungsrecht (+1),
          ohne Planungsrecht (0), Client-Umgehungsschutz, Betriebsrat = 0
        - Union-Find 1× je natürlicher Person (transitiv, standort- und
          rollenübergreifend, Vorrang leitung > planer > subplaner)
     2. Preise 2026-12-19:
        - Basis 79 € / Business 199 € / Enterprise 379 €
        - Pakete 79 / 39 / 129 / 59 € (Klinik inkl. Pflege, keine Doppelberechnung)
        - 1 Pl., 3 St. à 45 MA -> Enterprise 379 € (alt 167 €, Differenz +212 €)
        - 508 € Konsistenz über preisRechnen, fachlogik.preis, baueRechnung,
          rechnungenPruefen, rechnungPDF, rechnungHTML, testrechnung-html,
          angebotRechnen & datevCSV
        - Vorrang `inklusivPakete: []` vor altem Einzelfeld `inklusivPaket`
     3. kombinationsModus (server/funktionen/rabatte.mjs):
        - Standard 20 % vs. 10 % -> 80,00 € (nicht kumulativ)
        - "zusaetzlich" (10 % nach 20 %) -> 72,00 €
        - "ersetzen" (10 % statt 20 %) -> 90,00 €; 0 % -> 100,00 €
        - Wiederaufleben nach Befristungsende (Monatswechsel)
        - Fail-Closed, Persistenz/PATCH, Bereichstrennung, Aktionspakete,
          abgeschlossene Monate
     4. Tarifwechsel-Rücknahme (101→100), standortPersonen (101+50 → 379 €),
        historische Preisversionen bytegenau unverändert & Bestandsschutz
   ========================================================================== */
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { createHash } from "node:crypto";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import {
  PREISVERSIONEN,
  ALTE_PREISVERSION,
  PREISVERSION_1203,
  PREISVERSION_1211,
  PREISVERSION_1219,
  AKTUELLE_PREISVERSION,
  preisversion,
  preisRechnen,
  passenderTarif,
  tarifWechselVorschau,
  automatischeHochstufungZumFolgemonat,
  jahresVorauszahlungBerechnen,
  jahresUpgradeDifferenzBerechnen,
  inklusivPaketeVon,
  tarifVon,
} from "../server/lib/preise.mjs";
import {
  personAktivAm,
  hatPlanungsrecht,
  planerZugaengeZaehlen,
  planerEingabenFuerTarif,
} from "../server/lib/planer-zaehlung.mjs";
import { tarifwechselBehandeln } from "../server/funktionen/tarifwechsel.mjs";
import {
  rabatteBehandeln,
  rabatteLesen,
  rabatteAufPostenAnwenden,
  konditionValidieren,
} from "../server/funktionen/rabatte.mjs";
import {
  angebotRechnen,
  mandantGrenzpruefung,
} from "../server/funktionen/grosskunden.mjs";
import { preisAuswirkungBerechnen } from "../server/funktionen/einrichtungszugriff.mjs";
import { monatsRechnung } from "../server/lib/selbstbuchung.mjs";
import { rechnungenPruefen, RECHNUNG_CODE } from "../server/lib/rechnungsausgang.mjs";
import {
  testrechnungSummenBerechnen,
  testrechnungHtmlErzeugen,
} from "../server/lib/testrechnung-html.mjs";
import {
  BETREIBER_LEER,
  preis as flPreis,
  planerZugaenge,
  baueRechnung,
  rechnungPDF,
  rechnungHTML,
  datevCSV,
} from "../src/lib/fachlogik.js";
import { STUFEN, preisFuer, stufenFuer } from "../src/stufen.js";

const HEUTE = "2026-12-15";
const MONAT = "2026-12";
const JETZT = "2026-12-15T10:00:00.000Z";
const JETZT_MS = Date.parse(JETZT);
const ZUST_DATUM = "2026-11-15";
const ALLE_4 = ["sicherheit", "pflege", "klinik", "industrie"];
const PAKET_PREISE = Object.freeze({ sicherheit: 79, pflege: 39, klinik: 129, industrie: 59 });

const HIST_SHA256 = Object.freeze({
  [ALTE_PREISVERSION]: "5cfe8706e98aec680abfcdb5614077aba6acbb50daac1b9356389771a9ded60e",
  [PREISVERSION_1203]: "293c3f93d5cd4838f73307746f2e1b68fab5a10cb14f46b0c8ee91b78fb00e45",
  [PREISVERSION_1211]: "ba7126784333e61b81837fab2f8371b5fb606c2f4ab98a5caf34ad0d1b1230d5",
});

const sha256 = (o) => createHash("sha256").update(JSON.stringify(o)).digest("hex");

const betreiber = {
  ...BETREIBER_LEER,
  firma: "CENTRIC Prüfbetreiber GmbH",
  anschrift: "Testweg 1\n10115 Musterstadt",
  ustId: "DE123456789",
  iban: "DE89370400440532013000",
  steuersatz: 19,
  zahlungsziel: 14,
};

const dbMit = (m) => ({
  version: 9,
  stand: 1,
  betreiber,
  tarife: [],
  protokoll: [],
  rechnungen: [],
  mandanten: [m],
});

function baueBetrieb({
  id = "m-hl06",
  tarif = "enterprise",
  version = PREISVERSION_1219,
  standorteAnzahl = tarif === "enterprise" ? 4 : tarif === "pro" ? 2 : 1,
  betriebsleiter = 1,
  planer = 0,
  subMitRecht = 0,
  mitarbeiter = 0,
  personen = null,
  pakete = [],
  zustimmungen = pakete,
  preisgestaltung = {},
  mitDienst = false,
  extra = {},
} = {}) {
  const standorte = Array.from({ length: standorteAnzahl }, (_, i) => ({
    id: `s${i + 1}`,
    name: `Standort ${i + 1}`,
  }));
  const einheiten = standorte.map((s, i) => ({
    id: `e${i + 1}`,
    name: `Einheit ${i + 1}`,
    standortId: s.id,
  }));
  const liste = [];
  if (Array.isArray(personen)) {
    liste.push(...personen);
  } else {
    let seq = 0;
    const dazu = (rolle, zusatz = {}) => {
      seq++;
      const eid = einheiten[(seq - 1) % einheiten.length].id;
      liste.push({
        id: `p_${rolle}_${seq}`,
        personalnummer: String(1000 + seq),
        vorname: `Vor${seq}`,
        nachname: `Nach${seq}`,
        email: `p${seq}@example.invalid`,
        rolle,
        status: "aktiv",
        eintritt: "2025-01-01",
        einheitId: eid,
        zugehoerigkeit: [{ ab: "2025-01-01", einheitId: eid }],
        ...zusatz,
      });
    };
    for (let i = 0; i < betriebsleiter; i++) dazu("leitung");
    for (let i = 0; i < planer; i++) dazu("planer");
    for (let i = 0; i < subMitRecht; i++) dazu("subplaner");
    for (let i = 0; i < mitarbeiter; i++) dazu("mitarbeiter");
  }
  const dienstarten = mitDienst
    ? [{ id: "d-f", name: "Frühdienst", kuerzel: "F", beginn: "06:00", ende: "14:30", pause: 30, einheitId: einheiten[0].id }]
    : [];
  const plan = mitDienst && liste.length ? { [`${liste[0].id}|2026-12-01`]: "d-f" } : {};
  return {
    id,
    name: "HL06 Synthetik GmbH",
    branche: "sicherheit",
    status: "aktiv",
    seit: "2026-01-01",
    kontakt: "kunde@example.invalid",
    anschrift: "Musterstraße 1\n12345 Prüfstadt",
    tarif,
    preisversion: version,
    preisversionZustimmungen: [],
    rabattGrund: 0,
    pakete,
    paketZustimmungen: [...new Set(zustimmungen)].map((paket) => ({
      paket,
      datum: ZUST_DATUM,
      preis: PAKET_PREISE[paket],
      intervall: "monatlich",
      von: "Leitung",
    })),
    paketGrundlage: [],
    preisgestaltung,
    standorte,
    einheiten,
    dienstarten,
    personen: liste,
    plan,
    abweichungen: {},
    abwesenheiten: [],
    erfassung: {},
    einstempeln: {},
    anfragen: [],
    nachrichten: [],
    bestaetigungen: [],
    protokoll: [],
    ...extra,
  };
}

function memStore(initial = {}) {
  const map = new Map(Object.entries(initial).map(([k, v]) => [k, JSON.stringify(v)]));
  return {
    async get(key, opts) {
      if (!map.has(key)) return null;
      const raw = map.get(key);
      return opts && opts.type === "json" ? JSON.parse(raw) : raw;
    },
    async getWithMetadata(key, opts) {
      if (!map.has(key)) return null;
      const raw = map.get(key);
      return { data: opts && opts.type === "json" ? JSON.parse(raw) : raw, metadata: {}, etag: "1" };
    },
    async getMetadata(key) {
      return map.has(key) ? { metadata: {}, etag: "1" } : null;
    },
    async list({ prefix = "" } = {}) {
      const blobs = [];
      for (const key of map.keys()) {
        if (key.startsWith(prefix)) blobs.push({ key, etag: "1" });
      }
      return { blobs };
    },
    async setJSON(key, val) {
      map.set(key, JSON.stringify(val));
    },
    async set(key, val) {
      map.set(key, typeof val === "string" ? val : JSON.stringify(val));
    },
  };
}

function twClient(store, sessionOverride = {}) {
  const sessions = {
    betreiber: { rolle: "betreiber", name: "Betreiber", person: "bt-hl06", zweifaktor: true },
    leitungA: { rolle: "leitung", bestand: "raum-a", mandantId: "mA", person: "lt-hl06", zweifaktor: true },
    ...sessionOverride,
  };
  const sitzungLesenFn = async (req) => ({
    sitzung: sessions[req.headers.get("x-test-session")] || null,
  });
  const protokollFn = async () => {};
  return async (methode, pfad, session, body) => {
    const headers = new Headers({
      host: "127.0.0.1:3000",
      origin: "http://127.0.0.1:3000",
      "x-test-session": session,
      ...(body !== undefined ? { "content-type": "application/json" } : {}),
    });
    const req = new Request(`http://127.0.0.1:3000${pfad}`, {
      method: methode,
      headers,
      ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
    });
    const res = await tarifwechselBehandeln(req, { store, sitzungLesenFn, protokollFn });
    return { status: res.status, daten: await res.json() };
  };
}

function personenListe(anzahl, austrittBeiLetzter = null) {
  return Array.from({ length: anzahl }, (_, i) => ({
    id: `p${i + 1}`,
    status: "aktiv",
    eintritt: "2026-01-01",
    ...(austrittBeiLetzter && i === anzahl - 1 ? { austritt: austrittBeiLetzter } : {}),
    zugehoerigkeit: [{ ab: "2026-01-01", einheitId: "e1" }],
  }));
}

describe("HL06-1: Entscheidungen #1/#2 (20.12.2026) — Betriebsleiter, Sub-Planer, 15/16-Schwelle & Union-Find", () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date(JETZT));
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it("1. BL kostenlos & nicht gegen 15/16-Schwelle; 15 = Standard (604 €), ab 16 = individuell (629 €) über alle Verbraucher", () => {
    const matrix = [
      ["Basis 1BL+2PL", { tarif: "basis", betriebsleiter: 1, planer: 2 }, 79, false, 2],
      ["Basis 2BL+2PL", { tarif: "basis", betriebsleiter: 2, planer: 2 }, 104, false, 3],
      ["Basis 1BL+3PL", { tarif: "basis", betriebsleiter: 1, planer: 3 }, 104, false, 3],
      ["Basis 1BL+2PL+1SUB", { tarif: "basis", betriebsleiter: 1, planer: 2, subMitRecht: 1 }, 104, false, 3],
      ["Business 1BL+3PL", { tarif: "pro", betriebsleiter: 1, planer: 3 }, 199, false, 3],
      ["Business 2BL+3PL", { tarif: "pro", betriebsleiter: 2, planer: 3 }, 224, false, 4],
      ["Business 1BL+4PL", { tarif: "pro", betriebsleiter: 1, planer: 4 }, 224, false, 4],
      ["Enterprise 1BL+6PL", { tarif: "enterprise", betriebsleiter: 1, planer: 6 }, 379, false, 6],
      ["Enterprise 2BL+6PL", { tarif: "enterprise", betriebsleiter: 2, planer: 6 }, 404, false, 7],
      ["Enterprise 1BL+7PL", { tarif: "enterprise", betriebsleiter: 1, planer: 7 }, 404, false, 7],
      ["Enterprise 15 gezählte + 1. BL = Standard", { tarif: "enterprise", betriebsleiter: 1, planer: 15 }, 604, false, 15],
      ["Enterprise 14 PL + 1 SUB + 1. BL = Standard", { tarif: "enterprise", betriebsleiter: 1, planer: 14, subMitRecht: 1 }, 604, false, 15],
      ["Enterprise 16 (15 PL + 2 BL) = individuell", { tarif: "enterprise", betriebsleiter: 2, planer: 15 }, 629, true, 16],
      ["Enterprise 16 (16 PL + 1 BL) = individuell", { tarif: "enterprise", betriebsleiter: 1, planer: 16 }, 629, true, 16],
      ["Enterprise 16 (14 PL + 2 SUB + 1 BL) = individuell", { tarif: "enterprise", betriebsleiter: 1, planer: 14, subMitRecht: 2 }, 629, true, 16],
    ];

    for (const [label, cfg, sollEur, sollInd, sollGezaehlt] of matrix) {
      const m = baueBetrieb(cfg);
      const tObj = tarifVon(preisversion(PREISVERSION_1219), cfg.tarif);
      const pe = planerEingabenFuerTarif(m, tObj, HEUTE);
      expect(pe.gezaehltePlaner, `${label} gezaehltePlaner`).toBe(sollGezaehlt);

      const pr = preisRechnen(PREISVERSION_1219, {
        tarif: cfg.tarif,
        planer: pe.planer,
        betriebsleiter: pe.betriebsleiter,
        standortPersonen: [10],
      });
      expect(pr.gesamt, `${label} preisRechnen`).toBe(sollEur);
      expect(pr.individuellesAngebot, `${label} preisRechnen.ind`).toBe(sollInd);

      const fl = flPreis(dbMit(m), m, MONAT);
      expect(fl.gesamt, `${label} fachlogik`).toBe(sollEur);
      expect(fl.kontaktEmpfohlen, `${label} fachlogik.ind`).toBe(sollInd);

      const sb = monatsRechnung(m, MONAT, HEUTE);
      expect(sb.gesamt, `${label} selbstbuchung`).toBe(sollEur);
      expect(sb.individuellesAngebot, `${label} selbstbuchung.ind`).toBe(sollInd);

      const rg = baueRechnung(dbMit(m), m, MONAT);
      expect(rg.netto, `${label} baueRechnung`).toBe(sollEur);

      const ez = preisAuswirkungBerechnen({ personal: [], rollenEntwurf: {} }, m, JETZT_MS);
      expect(ez.vorher.gesamt, `${label} einrichtung`).toBe(sollEur);

      const stufe = stufenFuer(PREISVERSION_1219).find((s) => s.id === cfg.tarif);
      const pf = preisFuer(stufe, pe.planer, [10], [], undefined, undefined, false, null, pe.betriebsleiter);
      expect(pf.gesamt, `${label} stufen.preisFuer`).toBe(sollEur);

      const gk = angebotRechnen({
        preisversion: PREISVERSION_1219,
        tarif: cfg.tarif,
        planer: pe.planer,
        betriebsleiter: pe.betriebsleiter,
        standortPersonen: [10],
      });
      expect(gk.ok, `${label} angebotRechnen.ok`).toBe(true);
      expect(gk.berechnung.gesamtNetto, `${label} angebotRechnen`).toBe(sollEur);
      expect(gk.berechnung.individuellesAngebotEmpfohlen, `${label} angebotRechnen.ind`).toBe(sollInd);

      expect(mandantGrenzpruefung(m, HEUTE).planerUeberschritten, `${label} grenzpruefung`).toBe(sollInd);
    }
  });

  it("subplaner mit eigenem Planungsrecht (+1), ohne Planungsrecht (0), Betriebsrat = 0, keine Client-Umgehung", () => {
    const personen = [
      { id: "bl1", email: "bl1@example.invalid", rolle: "leitung", status: "aktiv", eintritt: "2025-01-01" },
      { id: "sub1", email: "sub1@example.invalid", rolle: "subplaner", rechte: ["plan.view.unit"], planungsrecht: false, status: "aktiv", eintritt: "2025-01-01" },
      { id: "sub2", email: "sub2@example.invalid", rolle: "subplaner", status: "aktiv", eintritt: "2025-01-01" },
      { id: "br1", email: "br1@example.invalid", rolle: "betriebsrat", rechte: ["plan.edit.all"], status: "aktiv", eintritt: "2025-01-01" },
      { id: "ma1", email: "ma1@example.invalid", rolle: "mitarbeiter", status: "aktiv", eintritt: "2025-01-01" },
    ];
    const m = baueBetrieb({ tarif: "basis", personen });

    // Ohne matrixBeachten / darfPlanen: Server-MATRIX vergibt subplaner plan.edit.unit -> p.rechte/planungsrecht: false umgehen nicht!
    const zStd = planerZugaengeZaehlen(m, HEUTE, { kostenloseBetriebsleiter: 1 });
    expect(zStd.betriebsleiter).toBe(1);
    expect(zStd.subplaner).toBe(2);
    expect(zStd.subplanerOhneRecht).toBe(0);
    expect(zStd.gezaehltePlaner).toBe(2);
    expect(hatPlanungsrecht(m, personen[3], "betriebsrat")).toBe(false);
    expect(hatPlanungsrecht(m, personen[1], "subplaner")).toBe(true);

    // Mit expliziter matrixBeachten: true und subplaner ohne Planungsrecht -> zählt 0
    const mOhneSubRecht = { ...m, matrix: { subplaner: ["plan.view.unit"] } };
    const zMatrix = planerZugaengeZaehlen(mOhneSubRecht, HEUTE, { kostenloseBetriebsleiter: 1, matrixBeachten: true });
    expect(zMatrix.subplaner).toBe(0);
    expect(zMatrix.subplanerOhneRecht).toBe(2);
    expect(zMatrix.gezaehltePlaner).toBe(0);

    // Mit injizierter Server-Rechtefunktion: nur sub2 hat Planungsrecht -> +1
    const zFn = planerZugaengeZaehlen(m, HEUTE, {
      kostenloseBetriebsleiter: 1,
      darfPlanen: (_m, p, r) => r === "leitung" || (r === "subplaner" && p.id === "sub2"),
    });
    expect(zFn.subplaner).toBe(1);
    expect(zFn.subplanerOhneRecht).toBe(1);
    expect(zFn.gezaehltePlaner).toBe(1);
  });

  it("Union-Find dedupliziert transitiv 1× je natürlicher Person (leitung > planer > subplaner) und schließt Inaktive aus", () => {
    const personen = [
      // Transitive Kette über Email & natuerlichePersonId über 3 Standorte -> 1 Person mit höchster Rolle leitung
      { id: "a1", email: "anna@example.invalid", rolle: "subplaner", status: "aktiv", eintritt: "2025-01-01" },
      { id: "a2", email: "ANNA@example.invalid", natuerlichePersonId: "np-anna", rolle: "planer", status: "aktiv", eintritt: "2025-01-01" },
      { id: "a3", email: "anna.zweit@example.invalid", natuerlichePersonId: "np-anna", rolle: "leitung", status: "aktiv", eintritt: "2025-01-01" },
      // 2. natürliche Person: subplaner (ohne Recht) + planer (mit Recht) -> zählt 1× als planer, nicht als subplanerOhneRecht
      { id: "b1", personId: "np-ben", rolle: "subplaner", status: "aktiv", eintritt: "2025-01-01" },
      { id: "b2", personId: "np-ben", email: "ben@example.invalid", rolle: "planer", status: "aktiv", eintritt: "2025-01-01" },
      // 3. natürliche Person: nur subplaner ohne Recht -> subplanerOhneRecht = 1, gezaehltePlaner +0
      { id: "c1", email: "clara@example.invalid", rolle: "subplaner", status: "aktiv", eintritt: "2025-01-01" },
      { id: "c2", email: "clara@example.invalid", rolle: "mitarbeiter", status: "aktiv", eintritt: "2025-01-01" },
      // Auszuschließende Zustände (alle 0)
      { id: "x1", rolle: "planer", status: "inaktiv", eintritt: "2025-01-01" },
      { id: "x2", rolle: "planer", status: "aktiv", archiviert: true, eintritt: "2025-01-01" },
      { id: "x3", rolle: "planer", status: "aktiv", deaktiviert: true, eintritt: "2025-01-01" },
      { id: "x4", rolle: "planer", status: "aktiv", gesperrt: true, eintritt: "2025-01-01" },
      { id: "x5", rolle: "planer", status: "aktiv", anonym: true, eintritt: "2025-01-01" },
      { id: "x6", rolle: "planer", status: "aktiv", zugangRuht: true, eintritt: "2025-01-01" },
      { id: "x7", rolle: "planer", status: "aktiv", eintritt: "2025-01-01", austritt: HEUTE },
      { id: "x8", rolle: "planer", status: "aktiv", eintritt: "2026-12-16" },
      { id: "x9", rolle: "planer", status: "aktiv", eintritt: "2025-01-01", gueltigBis: "2026-12-14" },
      { id: "x10", rolle: "planer", status: "aktiv", eintritt: "2025-01-01", luecken: [{ von: "2026-12-01", bis: "2026-12-31" }] },
    ];
    const m = baueBetrieb({ tarif: "basis", personen });
    const z = planerZugaengeZaehlen(m, HEUTE, {
      kostenloseBetriebsleiter: 1,
      darfPlanen: (_m, _p, r) => r !== "subplaner",
    });
    expect(z.betriebsleiter).toBe(1);
    expect(z.planer).toBe(1);
    expect(z.subplaner).toBe(0);
    expect(z.subplanerOhneRecht).toBe(1);
    expect(z.personenGesamt).toBe(2);
    expect(z.gezaehltePlaner).toBe(1);

    // Historische Preisversion 2026-12-11: kein kostenloser BL-Abzug, nur reguläre Planer
    const mAlt = baueBetrieb({ tarif: "basis", version: PREISVERSION_1211, personen });
    expect(planerZugaenge(mAlt, HEUTE)).toBe(1);
    expect(personAktivAm({ status: "aktiv", eintritt: "2025-01-01", austritt: HEUTE }, HEUTE)).toBe(false);
    expect(personAktivAm({ status: "aktiv", eintritt: "2025-01-01", austritt: "2026-12-16" }, HEUTE)).toBe(true);
  });
});

describe("HL06-2: Preise 2026-12-19, 3×45→379 €, 508-€-Parität (PDF/HTML/DATEV/Angebot/Rechnungsausgang)", () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date(JETZT));
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it("Tarif- und Paketpreise 2026-12-19 sowie Regression 1 Pl., 3 St. à 45 MA -> Enterprise 379 € (alt 167 €, +212 €)", () => {
    const v19 = preisversion(PREISVERSION_1219);
    expect(PREISVERSION_1219).toBe("2026-12-19");
    expect(v19.tarife.map((t) => [t.id, t.grund, t.planerInklusive, t.standorteInklusive, t.paketeInklusive, t.maxMitarbeiter, t.kostenloseBetriebsleiter])).toEqual([
      ["basis", 79, 2, 1, 0, 100, 1],
      ["pro", 199, 3, 2, 0, 200, 1],
      ["enterprise", 379, 6, 4, 2, 500, 1],
    ]);
    expect(v19.pakete).toEqual({ sicherheit: 79, pflege: 39, klinik: 129, industrie: 59 });
    expect(v19.paketEnthaelt).toEqual({ klinik: ["pflege"] });
    expect(v19.standortStaffel).toEqual([]);
    expect(v19.rabatte.jahresvorauszahlungProzent).toBe(10);
    expect(v19.rabatte.pilot.prozent).toBe(20);
    expect(jahresVorauszahlungBerechnen(79).jahresNetto).toBe(853.2);
    expect(jahresUpgradeDifferenzBerechnen(79, 199, 6)).toMatchObject({ differenzCent: 64800, differenzEuro: 648 });

    // Regression: 1 Planer, 3 Standorte à 45 MA -> Enterprise 379 € ohne Standortzuschläge
    const pt = passenderTarif(PREISVERSION_1219, { planer: 1, standortPersonen: [45, 45, 45] });
    expect(pt.tarif).toBe("enterprise");
    expect(pt.individuellesAngebot).toBe(false);
    const prNeu = preisRechnen(PREISVERSION_1219, { tarif: pt.tarif, planer: 1, standortPersonen: [45, 45, 45] });
    expect(prNeu.gesamt).toBe(379);
    expect(prNeu.posten.filter((p) => p.art === "standort")).toEqual([]);

    const prAlt = preisRechnen(PREISVERSION_1211, { tarif: "basis", planer: 1, standortPersonen: [45, 45, 45] });
    expect(prAlt.gesamt).toBe(167);
    expect(prNeu.gesamt - prAlt.gesamt).toBe(212);

    // Klinik enthält Pflege ohne Doppelberechnung; Pilot 20 % schlägt Jahr 10 %, Intelligence nicht rabattfähig
    const prPilot = preisRechnen(PREISVERSION_1219, {
      tarif: "enterprise",
      planer: 1,
      standortPersonen: [100],
      pakete: ["klinik", "pflege"],
      zahlweise: "jahr",
      pilotrabatt: { nummer: 1, seit: "2026-11-01" },
      intelligence: "intelligence",
      stichtag: HEUTE,
    });
    expect(prPilot.rabatt.art).toBe("pilot");
    expect(prPilot.rabatt.prozent).toBe(20);
    expect(prPilot.gesamt).toBe(322.2); // 379 * 0,8 + 19 € Intelligence
  });

  it("508-€-Parität über preisRechnen, fachlogik, baueRechnung, rechnungenPruefen, PDF, HTML, Testrechnung, Angebot & DATEV", () => {
    const m = baueBetrieb({
      tarif: "enterprise",
      standorteAnzahl: 4,
      betriebsleiter: 1,
      planer: 6,
      pakete: ALLE_4,
      preisgestaltung: { inklusivPakete: ["sicherheit", "industrie"] },
      mitDienst: true,
    });

    const inkl = inklusivPaketeVon(m);
    expect(inkl).toEqual(["sicherheit", "industrie"]);
    expect(preisRechnen(PREISVERSION_1219, {
      tarif: "enterprise",
      planer: 6,
      betriebsleiter: 1,
      standortPersonen: [45, 45, 45, 45],
      pakete: ALLE_4,
      inklusivPakete: inkl,
    }).gesamt).toBe(508);

    expect(flPreis(dbMit(m), m, MONAT).gesamt).toBe(508);
    expect(monatsRechnung(m, MONAT, HEUTE).gesamt).toBe(508);

    const rg = baueRechnung(dbMit(m), m, MONAT);
    expect([rg.netto, rg.steuer, rg.brutto]).toEqual([508, 96.52, 604.52]);

    const pruef = rechnungenPruefen([rg], [], { mandanten: [m], heute: HEUTE, jetzt: JETZT });
    expect("fehler" in pruef).toBe(false);

    // Doppelberechnung (pflege zusätzlich zu klinik) und nachträgliche Mutation müssen abgewiesen werden
    const doppelt = {
      ...rg,
      nummer: "202612-DOPPEL01",
      positionen: [...rg.positionen, { text: "Branchenpaket Pflege", paketId: "pflege", einzel: "39,00 €", betrag: "39,00 €" }],
      netto: 547,
      steuer: 103.93,
      brutto: 650.93,
    };
    expect(rechnungenPruefen([doppelt], [], { mandanten: [m], heute: HEUTE, jetzt: JETZT }).fehler?.code).toBe(RECHNUNG_CODE.PAKET);
    expect(rechnungenPruefen([{ ...rg, brutto: 1 }], pruef.rechnungen, { mandanten: [m], heute: HEUTE, jetzt: JETZT }).fehler?.code).toBe(RECHNUNG_CODE.UNVERAENDERLICH);

    // PDF & HTML Konsistenz
    const pdfRaw = Buffer.from(rechnungPDF(rg)).toString("latin1");
    expect(pdfRaw.startsWith("%PDF-")).toBe(true);
    expect(pdfRaw).toContain("508,00");
    expect(pdfRaw).toContain("604,52");

    const html = rechnungHTML(rg);
    expect(html).toContain("508,00");
    expect(html).toContain("604,52");

    // Testrechnung (normalisiert pflege in klinik auf 0,00 €)
    const trInput = {
      rechnungsNummer: "TR-508",
      istTestrechnung: true,
      positionen: [
        { text: "Grundtarif Enterprise", art: "grundtarif", betragEuro: 379 },
        { text: "Branchenpaket Sicherheit", art: "paket", paketId: "sicherheit", inklusiv: true, betragEuro: 0 },
        { text: "Branchenpaket Industrie", art: "paket", paketId: "industrie", inklusiv: true, betragEuro: 0 },
        { text: "Branchenpaket Klinik", art: "paket", paketId: "klinik", betragEuro: 129 },
        { text: "Branchenpaket Pflege", art: "paket", paketId: "pflege", betragEuro: 39 },
      ],
    };
    const trSum = testrechnungSummenBerechnen(trInput);
    expect([trSum.nettoEuro, trSum.steuerEuro, trSum.bruttoEuro]).toEqual([508, 96.52, 604.52]);
    const trHtml = testrechnungHtmlErzeugen(trInput);
    expect(trHtml).toContain("508,00");
    expect(trHtml).toContain("604,52");
    expect(trHtml).toContain("TESTRECHNUNG");

    // Großkunden-Angebot
    const ang = angebotRechnen({
      preisversion: PREISVERSION_1219,
      tarif: "enterprise",
      planer: 6,
      betriebsleiter: 1,
      standortPersonen: [45, 45, 45, 45],
      pakete: ALLE_4,
      inklusivPakete: ["sicherheit", "industrie"],
    });
    expect(ang.ok).toBe(true);
    expect([ang.berechnung.gesamtNetto, ang.berechnung.steuerBetrag, ang.berechnung.gesamtBrutto]).toEqual([508, 96.52, 604.52]);

    // DATEV CSV
    const csv = datevCSV(m, MONAT, { mitPlan: true });
    expect(csv.startsWith("\uFEFFPersonalnummer;Nachname;Vorname;Lohnart;Bezeichnung;Stunden;Monat;Jahr")).toBe(true);
  });

  it("Parität: ausdrückliches inklusivPakete: [] überschreibt historisches inklusivPaket auch in angebotRechnen (438 €)", () => {
    const pr = preisRechnen(PREISVERSION_1219, {
      tarif: "enterprise",
      planer: 6,
      betriebsleiter: 1,
      standortPersonen: [100],
      pakete: ALLE_4,
      inklusivPaket: "industrie",
      inklusivPakete: [],
    });
    const ang = angebotRechnen({
      preisversion: PREISVERSION_1219,
      tarif: "enterprise",
      planer: 6,
      betriebsleiter: 1,
      standortPersonen: [100],
      pakete: ALLE_4,
      inklusivPaket: "industrie",
      inklusivPakete: [],
    });
    expect(pr.gesamt).toBe(438);
    expect(ang.ok).toBe(true);
    expect(ang.berechnung.gesamtNetto).toBe(438);
  });
});

describe("HL06-3: kombinationsModus (zusaetzlich 72 € vs. ersetzen 90 € vs. Standard 80 €) inkl. Wiederaufleben", () => {
  it("berechnet Standard 80 €, zusaetzlich 72 €, ersetzen 90 €, ersetzen 0 % = 100 € & Wiederaufleben Cent-genau", () => {
    const posten = [{ text: "Grundtarif", art: "grundtarif", betragEuro: 100 }];

    // Standard nicht kumulativ (20 % vs. 10 % -> 80,00 €)
    expect(rabatteAufPostenAnwenden(posten, [
      { id: "std20", art: "prozentnachlass", status: "aktiv", prozent: 20, anwendungsbereich: "gesamt", gueltigAb: "2026-12-01", gueltigBis: "2027-03-31" },
      { id: "std10", art: "prozentnachlass", status: "aktiv", prozent: 10, anwendungsbereich: "gesamt", gueltigAb: "2026-12-01", gueltigBis: "2027-03-31" },
    ], "2026-12").endsummeEuro).toBe(80);

    // "zusaetzlich": 100 * 0,8 * 0,9 = 72,00 €; nach Ablauf Wiederaufleben auf 80,00 €; nach Standard-Ende 100,00 €
    const kondZus = [
      { id: "std", art: "prozentnachlass", status: "aktiv", prozent: 20, anwendungsbereich: "gesamt", gueltigAb: "2026-12-01", gueltigBis: "2027-03-31" },
      { id: "zus", art: "prozentnachlass", status: "aktiv", prozent: 10, anwendungsbereich: "gesamt", individuell: true, kombinationsModus: "zusaetzlich", gueltigAb: "2026-12-01", gueltigBis: "2027-01-31" },
    ];
    expect(rabatteAufPostenAnwenden(posten, kondZus, "2026-12").endsummeEuro).toBe(72);
    expect(rabatteAufPostenAnwenden(posten, kondZus, "2027-01").endsummeEuro).toBe(72);
    expect(rabatteAufPostenAnwenden(posten, kondZus, "2027-02").endsummeEuro).toBe(80);
    expect(rabatteAufPostenAnwenden(posten, kondZus, "2027-04").endsummeEuro).toBe(100);

    // Zwei "zusaetzlich" sequenziell in Cent: 8000 -> 7200 -> 6840 ct
    expect(rabatteAufPostenAnwenden(posten, [
      ...kondZus,
      { id: "zus2", art: "prozentnachlass", status: "aktiv", prozent: 5, anwendungsbereich: "gesamt", individuell: true, kombinationsModus: "zusaetzlich", gueltigAb: "2026-12-01", gueltigBis: "2027-01-31", erstelltAm: "2026-12-02T00:00:00.000Z" },
    ], "2026-12").endsummeEuro).toBe(68.4);

    // "ersetzen": 100 * 0,9 = 90,00 €; nach Ablauf Wiederaufleben auf 80,00 €; nach Standard-Ende 100,00 €
    const kondErs = [
      { id: "std", art: "prozentnachlass", status: "aktiv", prozent: 20, anwendungsbereich: "gesamt", gueltigAb: "2026-12-01", gueltigBis: "2027-03-31" },
      { id: "ers", art: "prozentnachlass", status: "aktiv", prozent: 10, anwendungsbereich: "gesamt", individuell: true, kombinationsModus: "ersetzen", gueltigAb: "2026-12-01", gueltigBis: "2027-01-31" },
    ];
    expect(rabatteAufPostenAnwenden(posten, kondErs, "2026-12").endsummeEuro).toBe(90);
    expect(rabatteAufPostenAnwenden(posten, kondErs, "2027-02").endsummeEuro).toBe(80);
    expect(rabatteAufPostenAnwenden(posten, kondErs, "2027-04").endsummeEuro).toBe(100);

    // "ersetzen" mit 0 % unterdrückt Standard explizit
    expect(rabatteAufPostenAnwenden(posten, [
      { id: "std", art: "prozentnachlass", status: "aktiv", prozent: 20, anwendungsbereich: "gesamt", gueltigAb: "2026-12-01", gueltigBis: "2027-03-31" },
      { id: "ers0", art: "prozentnachlass", status: "aktiv", prozent: 0, anwendungsbereich: "gesamt", individuell: true, kombinationsModus: "ersetzen", gueltigAb: "2026-12-01", gueltigBis: "2027-01-31" },
    ], "2026-12").endsummeEuro).toBe(100);

    // Bereichstrennung & Intelligence nie rabattfähig & Aktionspaket verdrängt nicht & abgeschlossener Monat gesperrt
    const misch = rabatteAufPostenAnwenden([
      { text: "Grundtarif", art: "grundtarif", betragEuro: 100 },
      { text: "Paket", art: "paket", paketId: "sicherheit", betragEuro: 100 },
      { text: "Intelligence", art: "intelligence", betragEuro: 19 },
    ], [
      { id: "std_g", art: "prozentnachlass", status: "aktiv", prozent: 20, anwendungsbereich: "grundtarif", gueltigAb: "2026-12-01", gueltigBis: "2027-03-31" },
      { id: "ers_p", art: "prozentnachlass", status: "aktiv", prozent: 10, anwendungsbereich: "paket", individuell: true, kombinationsModus: "ersetzen", gueltigAb: "2026-12-01", gueltigBis: "2027-01-31" },
    ], "2026-12");
    expect(misch.posten[0].endbetragEuro).toBe(80);
    expect(misch.posten[1].endbetragEuro).toBe(90);
    expect(misch.posten[2].endbetragEuro).toBe(19);
    expect(misch.endsummeEuro).toBe(189);

    expect(rabatteAufPostenAnwenden(posten, kondZus, "2026-12", { rechnungAbgeschlossen: true })).toMatchObject({
      rueckwirkendGesperrt: true,
      endsummeEuro: 100,
    });

    // Fail-Closed Validierung
    const bad = rabatteAufPostenAnwenden(posten, [
      { id: "std", art: "prozentnachlass", status: "aktiv", prozent: 20, anwendungsbereich: "gesamt", gueltigAb: "2026-12-01", gueltigBis: null },
      { id: "bad_bis", art: "prozentnachlass", status: "aktiv", prozent: 10, anwendungsbereich: "gesamt", individuell: true, kombinationsModus: "zusaetzlich", gueltigAb: "2026-12-01", gueltigBis: null },
    ], "2026-12");
    expect(bad.endsummeEuro).toBe(80);
    expect(bad.ungueltigeKonditionen).toHaveLength(1);
    expect(konditionValidieren({ mandantId: "m1", art: "prozentnachlass", prozent: 10, anwendungsbereich: "gesamt", begruendung: "Test", individuell: true, kombinationsModus: "stapeln", gueltigAb: "2026-12-01", gueltigBis: "2027-01-31" }).ok).toBe(false);
  });

  it("Persistenz & PATCH über rabatteBehandeln erhalten kombinationsModus und unterstützen Wiederaufleben", async () => {
    const vorherDaten = process.env.CENTRIC_DATEN;
    const vorherAblage = process.env.CENTRIC_ABLAGE;
    const vorherPfeffer = process.env.CENTRIC_PFEFFER;
    const wurzel = await mkdtemp(path.join(tmpdir(), "centric-hl06-rabatte-"));
    try {
      vi.useFakeTimers({ toFake: ["Date"] });
      vi.setSystemTime(new Date(JETZT));
      process.env.CENTRIC_DATEN = wurzel;
      process.env.CENTRIC_ABLAGE = "dateien";
      process.env.CENTRIC_PFEFFER = "pfeffer-hl06-nur-fuer-pruefung-0123456789";

      const { getStore } = await import("../server/lib/ablage.mjs");
      const { sitzungAnlegen } = await import("../server/lib/sitzungen.mjs");
      const K = await import("../server/lib/konten.mjs");
      const ZF = await import("../server/lib/zweifaktor.mjs");
      const BZ = await import("../server/lib/betreiber-zweifaktor.mjs");
      const store = getStore({ name: "centric", consistency: "strong" });
      const btSchluessel = "pruef-hl06-bt";
      await K.kontoSchreiben(store, btSchluessel, {
        bestand: "hl06-raum",
        name: "Betreiber-HL06",
        rolle: "betreiber",
        person: null,
        betrieb: 0,
        mandantId: null,
        angelegt: "2026-01-01T00:00:00.000Z",
      });
      const btFid = BZ.betreiberZweifaktorId(btSchluessel);
      const btEin = await ZF.zweifaktorBeginnen(store, btFid, { name: "Betreiber-HL06" });
      const btGeheim = ZF.base32Dekodieren(btEin.geheimnis);
      const startMs = JETZT_MS - 120_000;
      let letzterSchritt = ZF.schrittZu(startMs);
      await ZF.zweifaktorBestaetigen(store, btFid, ZF.hotp(btGeheim, letzterSchritt), startMs);
      const code = () => {
        const next = Math.max(letzterSchritt + 1, ZF.schrittZu(Date.now()));
        vi.setSystemTime(new Date(next * 30_000));
        letzterSchritt = next;
        return ZF.hotp(btGeheim, next);
      };
      const betreiberToken = (await sitzungAnlegen({
        bestand: "hl06-raum",
        name: "Betreiber-HL06",
        rolle: "betreiber",
        person: null,
        betrieb: 0,
        mandantId: null,
        konto: btSchluessel,
        zweifaktor: true,
      })).token;

      const req = (pfad, method, body) => new Request(`http://127.0.0.1:3000${pfad}`, {
        method,
        headers: {
          origin: "http://127.0.0.1:3000",
          host: "127.0.0.1:3000",
          "x-forwarded-for": "10.66.0.1",
          authorization: `Bearer ${betreiberToken}`,
          ...(body !== undefined ? { "content-type": "application/json" } : {}),
        },
        ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
      });

      const std = await rabatteBehandeln(req("/api/rabatte", "POST", {
        mandantId: "m-hl06",
        art: "prozentnachlass",
        prozent: 20,
        anwendungsbereich: "gesamt",
        gueltigAb: "2026-12-01",
        gueltigBis: "2027-03-31",
        begruendung: "Standard 20 %",
        zweifaktor: code(),
      }), { store, jetztIso: JETZT });
      expect(std.status).toBe(201);

      const ind = await rabatteBehandeln(req("/api/rabatte", "POST", {
        mandantId: "m-hl06",
        art: "prozentnachlass",
        prozent: 10,
        anwendungsbereich: "gesamt",
        individuell: true,
        kombinationsModus: "zusaetzlich",
        gueltigAb: "2026-12-01",
        gueltigBis: "2027-01-31",
        begruendung: "Einzelvereinbarung 10 %",
        zweifaktor: code(),
      }), { store, jetztIso: JETZT });
      expect(ind.status).toBe(201);
      const indId = (await ind.json()).kondition.id;

      // Reload prüft Persistenz
      const reloaded = (await rabatteLesen(store)).konditionen.find((k) => k.id === indId);
      expect(reloaded.individuell).toBe(true);
      expect(reloaded.kombinationsModus).toBe("zusaetzlich");

      // PATCH ohne gueltigBis auf Einzelvereinbarung -> 422
      const patchBad = await rabatteBehandeln(req("/api/rabatte", "PATCH", { id: indId, gueltigBis: null, zweifaktor: code() }), { store, jetztIso: JETZT });
      expect(patchBad.status).toBe(422);

      const posten = [{ text: "Grundtarif", art: "grundtarif", betragEuro: 100 }];
      const dezZus = await (await rabatteBehandeln(req("/api/rabatte/vorschau", "POST", { mandantId: "m-hl06", abrechnungsMonat: "2026-12", posten }), { store, jetztIso: JETZT })).json();
      expect(dezZus.endsummeEuro).toBe(72);

      // Wechsel auf "ersetzen" -> 90 €, Feb 2027 Wiederaufleben -> 80 €, Apr 2027 -> 100 €
      const patchErs = await rabatteBehandeln(req("/api/rabatte", "PATCH", { id: indId, kombinationsModus: "ersetzen", zweifaktor: code() }), { store, jetztIso: JETZT });
      expect(patchErs.status).toBe(200);
      expect((await (await rabatteBehandeln(req("/api/rabatte/vorschau", "POST", { mandantId: "m-hl06", abrechnungsMonat: "2026-12", posten }), { store, jetztIso: JETZT })).json()).endsummeEuro).toBe(90);
      expect((await (await rabatteBehandeln(req("/api/rabatte/vorschau", "POST", { mandantId: "m-hl06", abrechnungsMonat: "2027-02", posten }), { store, jetztIso: JETZT })).json()).endsummeEuro).toBe(80);
      expect((await (await rabatteBehandeln(req("/api/rabatte/vorschau", "POST", { mandantId: "m-hl06", abrechnungsMonat: "2027-04", posten }), { store, jetztIso: JETZT })).json()).endsummeEuro).toBe(100);
    } finally {
      vi.useRealTimers();
      if (vorherDaten === undefined) delete process.env.CENTRIC_DATEN; else process.env.CENTRIC_DATEN = vorherDaten;
      if (vorherAblage === undefined) delete process.env.CENTRIC_ABLAGE; else process.env.CENTRIC_ABLAGE = vorherAblage;
      if (vorherPfeffer === undefined) delete process.env.CENTRIC_PFEFFER; else process.env.CENTRIC_PFEFFER = vorherPfeffer;
      await rm(wurzel, { recursive: true, force: true });
    }
  });
});

describe("HL06-4: Tarifwechsel-Rücknahme (101→100), standortPersonen (101+50→379 €) & historische Preisversionen", () => {
  it("101→100 verwirft Vormerkung über /vormerken und /stichtag-pruefen; manuelle Rücknahme nach Stichtag 409", async () => {
    const store = memStore({
      "bestand:raum-a": {
        mandanten: [{
          id: "mA",
          tarif: "basis",
          preisversion: PREISVERSION_1219,
          standorte: [{ id: "st1", name: "St1" }],
          einheiten: [{ id: "e1", standortId: "st1" }],
          personen: personenListe(101),
        }],
      },
    });
    const call = twClient(store);

    // 1. Vormerken bei 101 MA -> pro ab 2027-01-01
    const vm1 = await call("POST", "/api/tarifwechsel/vormerken", "leitungA", {
      kennzahlen: { aktiveMitarbeiter: 101, standorte: 1, standortPersonen: [101] },
      stichtag: "2026-12-10",
    });
    expect(vm1.status).toBe(200);
    expect(vm1.daten.vorgemerkt).toMatchObject({ vonTarif: "basis", zielTarif: "pro", wirksamAb: "2027-01-01" });

    // 2. Rückgang auf 100 vor Stichtag -> automatisch verworfen
    const vmDrop = await call("POST", "/api/tarifwechsel/vormerken", "leitungA", {
      kennzahlen: { aktiveMitarbeiter: 100, standorte: 1, standortPersonen: [100] },
      stichtag: "2026-12-20",
    });
    expect(vmDrop.status).toBe(200);
    expect(vmDrop.daten.status).toBe("im_rahmen");
    expect(vmDrop.daten.vorgemerkt).toBeNull();
    expect(vmDrop.daten.verworfen).toMatchObject({ vonTarif: "basis", zielTarif: "pro" });

    // 3. Erneute Vormerkung, dann Rückgang nur im Store (Austritt 31.12.) -> stichtag-pruefen verwirft & Replay ist No-Op
    const vm2 = await call("POST", "/api/tarifwechsel/vormerken", "leitungA", {
      kennzahlen: { aktiveMitarbeiter: 101, standorte: 1, standortPersonen: [101] },
      stichtag: "2026-12-22",
    });
    expect(vm2.status).toBe(200);
    await store.setJSON("bestand:raum-a", {
      mandanten: [{
        id: "mA",
        tarif: "basis",
        preisversion: PREISVERSION_1219,
        standorte: [{ id: "st1", name: "St1" }],
        einheiten: [{ id: "e1", standortId: "st1" }],
        personen: personenListe(101, "2026-12-31"),
      }],
    });
    const st1 = await call("POST", "/api/tarifwechsel/stichtag-pruefen", "betreiber", { stichtag: "2027-01-01" });
    expect(st1.daten.angewendet).toEqual([]);
    expect(st1.daten.verworfen).toHaveLength(1);
    expect(st1.daten.verworfen[0]).toMatchObject({ ereignis: "am_stichtag_verworfen", vonTarif: "basis", zielTarif: "pro" });
    const st2 = await call("POST", "/api/tarifwechsel/stichtag-pruefen", "betreiber", { stichtag: "2027-01-01" });
    expect(st2.daten.angewendet).toEqual([]);
    expect(st2.daten.verworfen).toEqual([]);

    // 4. Manuelle Rücknahme: vor Stichtag 200, am Stichtag 409
    await call("POST", "/api/tarifwechsel/vormerken", "leitungA", {
      kennzahlen: { aktiveMitarbeiter: 101, standorte: 1, standortPersonen: [101] },
      stichtag: "2026-12-25",
    });
    expect((await call("POST", "/api/tarifwechsel/zuruecknehmen", "leitungA", { stichtag: "2027-01-01" })).status).toBe(409);
    expect((await call("POST", "/api/tarifwechsel/zuruecknehmen", "leitungA", { stichtag: "2026-12-28" })).status).toBe(200);
  });

  it("standortPersonen [101, 50] erzwingt Enterprise 379 € (+180 €), [100, 100] bleibt Business 199 €", async () => {
    expect(passenderTarif(PREISVERSION_1219, { planer: 1, standortPersonen: [100, 100] }).tarif).toBe("pro");
    expect(passenderTarif(PREISVERSION_1219, { planer: 1, standortPersonen: [101, 50] }).tarif).toBe("enterprise");
    expect(passenderTarif(PREISVERSION_1219, { planer: 1, standortPersonen: [200] }).tarif).toBe("pro");
    expect(passenderTarif(PREISVERSION_1219, { planer: 1, standortPersonen: [201] }).tarif).toBe("enterprise");
    expect(passenderTarif(PREISVERSION_1219, { planer: 1, standortPersonen: [125, 125, 125, 126] }).individuellesAngebot).toBe(true);
    expect(passenderTarif(PREISVERSION_1219, { planer: 1, standortPersonen: [10, 10, 10, 10, 10] }).individuellesAngebot).toBe(true);

    expect(automatischeHochstufungZumFolgemonat(
      { tarif: "pro", preisversion: PREISVERSION_1219 },
      { standortPersonen: [101, 50] },
      "2026-12-15",
    )).toMatchObject({ hochstufung: true, zielTarif: "enterprise", monatlichePreisdifferenz: 180, wirksamAb: "2027-01-01" });

    const store = memStore({
      "bestand:raum-a": {
        mandanten: [{ id: "mA", tarif: "pro", preisversion: PREISVERSION_1219, personen: [] }],
      },
    });
    const call = twClient(store);
    const v101 = await call("POST", "/api/tarifwechsel/vorschau", "leitungA", {
      tarif: "pro",
      preisversion: PREISVERSION_1219,
      kennzahlen: { aktiveMitarbeiter: 151, standorte: 2, standortPersonen: [101, 50] },
      stichtag: "2026-12-15",
    });
    expect(v101.status).toBe(200);
    expect(v101.daten.vorschau).toMatchObject({ zielTarif: "enterprise", wechselErforderlich: true, monatlichePreisdifferenz: 180 });
    expect(preisRechnen(PREISVERSION_1219, { tarif: v101.daten.vorschau.zielTarif, planer: 1, standortPersonen: [101, 50] }).gesamt).toBe(379);

    const v100 = await call("POST", "/api/tarifwechsel/vorschau", "leitungA", {
      tarif: "pro",
      preisversion: PREISVERSION_1219,
      kennzahlen: { aktiveMitarbeiter: 200, standorte: 2, standortPersonen: [100, 100] },
      stichtag: "2026-12-15",
    });
    expect(v100.status).toBe(200);
    expect(v100.daten.vorschau).toMatchObject({ zielTarif: "pro", wechselErforderlich: false, monatlichePreisdifferenz: 0 });
  });

  it("historische Preisversionen 2026-11-24, 2026-12-03 & 2026-12-11 sind bytegenau unverändert & bestandgeschützt", async () => {
    expect(sha256(PREISVERSIONEN[ALTE_PREISVERSION])).toBe(HIST_SHA256[ALTE_PREISVERSION]);
    expect(sha256(PREISVERSIONEN[PREISVERSION_1203])).toBe(HIST_SHA256[PREISVERSION_1203]);
    expect(sha256(PREISVERSIONEN[PREISVERSION_1211])).toBe(HIST_SHA256[PREISVERSION_1211]);

    expect(preisRechnen(ALTE_PREISVERSION, { tarif: "basis", planer: 1, standortPersonen: [30, 20] }).gesamt).toBe(118);
    expect(PREISVERSIONEN[PREISVERSION_1203].rabatte.jahresvorauszahlungProzent).toBe(10);
    expect(PREISVERSIONEN[PREISVERSION_1211].rabatte.jahresvorauszahlungProzent).toBe(15);
    expect(preisRechnen(PREISVERSION_1211, { tarif: "basis", planer: 1, standortPersonen: [45, 45, 45] }).gesamt).toBe(167);

    // Bestandsschutz: 2026-12-11 löst keine harten Standort-/MA-Zwangsgrenzen in tarifWechselVorschau aus
    expect(tarifWechselVorschau(
      { tarif: "basis", preisversion: PREISVERSION_1211 },
      { aktiveMitarbeiter: 101, standorte: 5 },
      { stichtag: "2026-12-15" },
    )).toMatchObject({ version: PREISVERSION_1211, zielTarif: "basis", wechselErforderlich: false, istGrosskunde: false });
  });

  it("Regression: Prä-2026-12-03-Alt-Mandant ohne preisversion wird bei stichtag-pruefen nicht auf pro hochgestuft", async () => {
    const store = memStore({
      "bestand:raum-a": {
        mandanten: [{
          id: "mAlt",
          tarif: "basis",
          standorte: [{ id: "st1", name: "St1" }],
          einheiten: [{ id: "e1", standortId: "st1" }],
          personen: personenListe(101),
        }],
      },
      "tarifwechsel:zustand": {
        mandanten: {
          "raum-a::mAlt": {
            mandantId: "mAlt",
            bestand: "raum-a",
            tarif: "basis",
            preisversion: PREISVERSION_1219,
            vorgemerkt: {
              id: "vm-legacy-2411",
              vonTarif: "basis",
              zielTarif: "pro",
              grund: "ma_grenze",
              wirksamAb: "2027-01-01",
              monatlichePreisdifferenz: 120,
              istGrosskunde: false,
              automatischWirksam: true,
              klaerungErforderlich: false,
              vorgemerktAm: "2026-12-15",
              version: PREISVERSION_1219,
              kennzahlen: { aktiveMitarbeiter: 101, standorte: 1 },
            },
            rueckgangHinweis: null,
            klaerungOffen: false,
            historie: [],
          },
        },
        audit: [],
      },
    });
    const call = twClient(store, {
      leitungA: { rolle: "leitung", bestand: "raum-a", mandantId: "mAlt", person: "lt-alt", zweifaktor: true },
    });
    const st = await call("POST", "/api/tarifwechsel/stichtag-pruefen", "betreiber", { stichtag: "2027-01-01" });
    expect(st.status).toBe(200);
    expect(st.daten.angewendet).toEqual([]);
    expect(st.daten.verworfen).toHaveLength(1);
    expect(st.daten.verworfen[0]).toMatchObject({
      mandantId: "mAlt",
      ereignis: "am_stichtag_verworfen",
      version: ALTE_PREISVERSION,
      vonTarif: "basis",
      zielTarif: "pro",
    });
    const status = await call("GET", "/api/tarifwechsel/status?mandantId=mAlt&bestand=raum-a", "betreiber");
    expect(status.daten.eintraege[0].tarif).toBe("basis");
    expect(status.daten.eintraege[0].vorgemerkt).toBeNull();
  });

  it("Regression: fachlogik.preis nutzt personenStichtag statt heute für standortStaffel in Altversionen (vergangener & künftiger Monat)", () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date(JETZT));
    try {
      const personen = [
        // Standort 1: 50 Personen ganzjährig (größter Standort -> belegt immer das 1 Inklusiv-Kontingent in basis)
        ...Array.from({ length: 50 }, (_, i) => ({
          id: `s1_p${i + 1}`,
          rolle: "mitarbeiter",
          status: "aktiv",
          eintritt: "2025-01-01",
          zugehoerigkeit: [{ ab: "2025-01-01", einheitId: "e1" }],
        })),
        // Standort 2: 10 Personen ganzjährig
        ...Array.from({ length: 10 }, (_, i) => ({
          id: `s2_alt_${i + 1}`,
          rolle: "mitarbeiter",
          status: "aktiv",
          eintritt: "2025-01-01",
          zugehoerigkeit: [{ ab: "2025-01-01", einheitId: "e2" }],
        })),
        // Standort 2: 10 weitere Personen ab 2026-11-15 (am 2026-10-01 noch 10 -> 0 €, heute 2026-12-15 -> 20 -> +29 €)
        ...Array.from({ length: 10 }, (_, i) => ({
          id: `s2_nov_${i + 1}`,
          rolle: "mitarbeiter",
          status: "aktiv",
          eintritt: "2026-11-15",
          zugehoerigkeit: [{ ab: "2026-11-15", einheitId: "e2" }],
        })),
        // Standort 2: 25 weitere Personen ab 2027-01-01 (heute 20 -> +29 €, am 2027-01-01 dann 45 -> +49 €)
        ...Array.from({ length: 25 }, (_, i) => ({
          id: `s2_jan_${i + 1}`,
          rolle: "mitarbeiter",
          status: "aktiv",
          eintritt: "2027-01-01",
          zugehoerigkeit: [{ ab: "2027-01-01", einheitId: "e2" }],
        })),
      ];
      const m = baueBetrieb({
        id: "m-alt-staffel",
        tarif: "basis",
        version: PREISVERSION_1211,
        standorteAnzahl: 2,
        personen,
      });
      const db = dbMit(m);
      // 2026-10-01: Standort 2 hat 10 MA -> 0 € Zuschlag -> 69 €
      expect(flPreis(db, m, "2026-10").summeStandorte).toBe(0);
      expect(flPreis(db, m, "2026-10").gesamt).toBe(69);
      // 2026-12-15 (laufender Monat): Standort 2 hat 20 MA -> +29 € Zuschlag -> 98 €
      expect(flPreis(db, m, "2026-12").summeStandorte).toBe(29);
      expect(flPreis(db, m, "2026-12").gesamt).toBe(98);
      // 2027-01-01 (künftiger Monat): Standort 2 hat 45 MA -> +49 € Zuschlag -> 118 €
      expect(flPreis(db, m, "2027-01").summeStandorte).toBe(49);
      expect(flPreis(db, m, "2027-01").gesamt).toBe(118);
    } finally {
      vi.useRealTimers();
    }
  });
});
