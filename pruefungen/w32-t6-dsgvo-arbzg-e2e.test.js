/* ==========================================================================
   W32-T6 — E2E: DSGVO, Aufbewahrung, Art. 16, Einwilligung, Sicherungen/B-20,
   Data-Act-Haken sowie ArbZG / JArbSchG (Mitternacht, DST 23 h/25 h, < 18, E7.2)

   Alle Daten sind synthetisch; feste Uhrzeiten; keine Geheimnisse oder echten
   Personendaten. Prüft ausdrücklich, dass alle Rechts-/Löschfreigaben
   fail-closed bleiben (FREIGEGEBENER_STAND === null, LOESCHWIRKUNG_FREIGEGEBEN === false).
   ========================================================================== */
// zeit-ok: alle Stichtage und Zeitstempel sind fest übergeben; zusätzlich vi.useFakeTimers().
import { describe, it, expect, beforeAll, afterAll, afterEach, vi } from "vitest";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";

import {
  FREIGEGEBENER_STAND,
  DEMO_STAND,
  RECHTSTEXTE_PFLICHT,
  DEMO_RECHTSTEXTE_PFLICHT,
  freigegebenerStand,
  rechtstextStand,
  demoStandAktiv,
  standFuerPruefungen,
  einwilligungPruefen,
  einwilligungHinweis,
} from "../server/lib/einwilligung.mjs";
import {
  LOESCHWIRKUNG_FREIGEGEBEN,
  REGELREGISTER_WIRKSAM,
  registerLeer,
  wirksameRegeln,
} from "../server/lib/regelregister.mjs";
import { LOESCHREGELN } from "../server/lib/loeschregeln.mjs";
import { LOESCHUNG_DURCH_VERTRAGSENDE } from "../server/lib/vertragsstatus.mjs";
import { vertragsendeFristen } from "../server/lib/vertragsfristen.mjs";
import { demoLoeschungFreigegeben } from "../server/lib/demo-registrierung.mjs";
import {
  PLANDATEN_MINDEST,
  aufbewahrungFehler,
  vorschau,
  raeumen,
  anonymisiere,
} from "../server/lib/aufbewahrung.mjs";
import { datenschutzLauf, demoAltDatenPruefen } from "../server/lib/datenschutzlauf.mjs";
import { loeschlaufVorbereiten } from "../server/lib/loeschlauf.mjs";
import { loeschVorschau } from "../server/lib/loeschvorschau.mjs";
import {
  betriebWiederherstellen,
  exportBetrieb,
  EXPORT_GEHEIMNISSE,
} from "../server/lib/sicherungen.mjs";
import {
  loeschbuchNeu,
  eintragAnhaengen,
  loeschbuchPruefen,
  loeschbuchSiegel,
  bestandBereinigen,
} from "../server/lib/loeschbuch.mjs";
import {
  berichtigungenWirken,
  berichtigungenAbgleichen,
  berichtigungAusGespeichert,
  berichtigungenZurPerson,
} from "../server/lib/modul-berichtigung.mjs";
import { planerRechenstandAus } from "../server/lib/planer-berichtigung.mjs";
import { auskunftBauen } from "../server/lib/auskunft.mjs";
import { JUGEND_FREIZEIT_STUNDEN, jugendfreizeitSetzen } from "../server/lib/jarbschg13.mjs";
import {
  alterFuerPerson,
  istMinderjaehrigAm,
  schutzBefunde,
} from "../server/lib/schutzpruefung.mjs";
import {
  dauerAm,
  pausenLuecke,
  pausenAnwesenheitAm,
  pauseGenuegt,
  ruhezeitStunden,
  ruhezeitLageFuer,
  ruhezeitVerletzt,
} from "../server/lib/regelwerk.mjs";
import { regelHinweise } from "../server/lib/zeitregeln.mjs";
import { planungsregelnAbleiten } from "../server/lib/planungsregeln.mjs";
import { ruheNachEinsatz } from "../server/lib/einsatz.mjs";
import { ruhezeitUnterschreitungen } from "../server/lib/ruhezeit-freigabe.mjs";
import { abs2PersonAusgeschlossen } from "../server/lib/ruhezeit-ausnahme.mjs";
import { selbstEintragPruefen } from "../server/lib/selbstplanung-sperre.mjs";
import { schutzkonflikteSchritte } from "../server/lib/fachpruefung.mjs";
import { nachweisBefunde } from "../server/lib/einsatz-nachweis.mjs";
import { pruefen } from "../server/lib/engine/befunde.mjs";

const JETZT_ISO = "2026-12-31T10:00:00.000Z";
const HEUTE = "2026-12-31";
const TEST_PFEFFER = "w32-t6-synthetischer-pfeffer-nur-fuer-pruefung-0001";

function memoryStore() {
  const map = new Map();
  let etagNr = 0;
  return {
    map,
    async get(k) {
      return map.has(k) ? structuredClone(map.get(k).wert) : null;
    },
    async getWithMetadata(k) {
      if (!map.has(k)) return null;
      const e = map.get(k);
      return { data: structuredClone(e.wert), etag: e.etag, metadata: structuredClone(e.metadata) };
    },
    async getMetadata(k) {
      if (!map.has(k)) return null;
      const e = map.get(k);
      return { etag: e.etag, metadata: structuredClone(e.metadata) };
    },
    async setJSON(k, v, opt = {}) {
      etagNr += 1;
      map.set(k, { wert: structuredClone(v), etag: `etag-${etagNr}`, metadata: structuredClone(opt.metadata || {}) });
    },
    async setJSONWennNeu(k, v, opt = {}) {
      if (map.has(k)) return false;
      etagNr += 1;
      map.set(k, { wert: structuredClone(v), etag: `etag-${etagNr}`, metadata: structuredClone(opt.metadata || {}) });
      return true;
    },
    async delete(k) {
      map.delete(k);
    },
    async list({ prefix = "" } = {}) {
      return {
        blobs: [...map.keys()].filter((k) => k.startsWith(prefix)).sort().map((key) => ({ key })),
      };
    },
  };
}

const basisBetrieb = (extra = {}) => ({
  id: "b-t6",
  name: "Pflegehaus Synthetik",
  branche: "pflege",
  bundesland: "BY",
  status: "aktiv",
  einheiten: [{ id: "e1", name: "Bereich 1", versatzTage: 0 }],
  dienstarten: [
    { id: "F", name: "Früh", kurz: "F", start: "06:00", ende: "14:00", pause: 30, form: "regel", mindest: { mo_do: 0, fr: 0, sa: 0, so: 0 } },
    { id: "S", name: "Spät", kurz: "S", start: "14:00", ende: "22:00", pause: 30, form: "regel", mindest: { mo_do: 0, fr: 0, sa: 0, so: 0 } },
    { id: "N", name: "Nacht", kurz: "N", start: "22:00", ende: "06:00", pause: 30, form: "regel", mindest: { mo_do: 0, fr: 0, sa: 0, so: 0 } },
    { id: "A20", name: "Abend", kurz: "A20", start: "15:00", ende: "22:30", pause: 30, form: "regel", mindest: { mo_do: 0, fr: 0, sa: 0, so: 0 } },
    { id: "L9", name: "Lang", kurz: "L9", start: "06:00", ende: "15:30", pause: 30, form: "regel", mindest: { mo_do: 0, fr: 0, sa: 0, so: 0 } },
    { id: "D10", name: "Zehn", kurz: "D10", start: "09:00", ende: "17:00", pause: 30, form: "regel", mindest: { mo_do: 0, fr: 0, sa: 0, so: 0 } },
    { id: "F8", name: "Früh8", kurz: "F8", start: "08:00", ende: "16:00", pause: 30, form: "regel", mindest: { mo_do: 0, fr: 0, sa: 0, so: 0 } },
  ],
  zyklus: { tage: ["-"], wochen: 1 },
  anker: "2026-01-05",
  einstellungen: { ruhezeit: 11, maxFolge: 6, maxNachtFolge: 4, sollWochenstunden: 40 },
  personen: [
    {
      id: "l1",
      vorname: "Lea",
      nachname: "Leitung",
      rolle: "leitung",
      bereich: "ALLE",
      status: "aktiv",
      eintritt: "2020-01-01",
      geburtstag: "1985-04-10",
      wochenstunden: 40,
      zugehoerigkeit: [{ ab: "2020-01-01", einheitId: "e1" }],
      qualifikationen: [],
    },
    {
      id: "p1",
      vorname: "Max",
      nachname: "Muster",
      rolle: "mitarbeiter",
      bereich: "e1",
      status: "aktiv",
      eintritt: "2022-01-01",
      geburtstag: "1992-06-15",
      wochenstunden: 38,
      personalnummer: "PN-101",
      zugehoerigkeit: [{ ab: "2022-01-01", einheitId: "e1" }],
      qualifikationen: [],
      kalenderGeheim: "SYNTH-KAL-GEHEIM",
      kalenderVerweis: "SYNTH-KAL-VERWEIS",
      pushSchluessel: { endpoint: "https://push.invalid/t6" },
      zustellung: { email: "synth-t6@example.invalid" },
    },
  ],
  abweichungen: {},
  erfassung: {},
  einstempeln: {},
  abwesenheiten: [],
  anfragen: [],
  nachrichten: [],
  aenderungen: [],
  freigaben: {},
  bestaetigungen: [],
  aufbewahrung: { plandatenMonate: 24, stammdatenMonate: 6, gruendeMonate: 3 },
  monatsabschluss: {},
  protokoll: [],
  ...extra,
});

let envAlt = {};
let zustandVerz = null;
let datenVerz = null;

beforeAll(async () => {
  envAlt = {
    DEMO: process.env.CENTRIC_DEMO_REGISTRIERUNG,
    JUGEND: process.env.CENTRIC_JARBSCHG13_HINWEIS,
    ZUSTAND: process.env.CENTRIC_ZUSTAND,
    DATEN: process.env.CENTRIC_DATEN,
    ABLAGE: process.env.CENTRIC_ABLAGE,
    PFEFFER: process.env.CENTRIC_PFEFFER,
  };
  zustandVerz = await mkdtemp(path.join(tmpdir(), "centric-w32-t6-zustand-"));
  datenVerz = await mkdtemp(path.join(tmpdir(), "centric-w32-t6-daten-"));
  process.env.CENTRIC_ZUSTAND = zustandVerz;
  process.env.CENTRIC_DATEN = datenVerz;
  process.env.CENTRIC_ABLAGE = "dateien";
  process.env.CENTRIC_PFEFFER = TEST_PFEFFER;
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date(JETZT_ISO));
});

afterEach(() => {
  standFuerPruefungen(null);
  jugendfreizeitSetzen(undefined);
  delete process.env.CENTRIC_DEMO_REGISTRIERUNG;
  delete process.env.CENTRIC_JARBSCHG13_HINWEIS;
});

afterAll(async () => {
  vi.useRealTimers();
  for (const [k, v] of [
    ["CENTRIC_DEMO_REGISTRIERUNG", envAlt.DEMO],
    ["CENTRIC_JARBSCHG13_HINWEIS", envAlt.JUGEND],
    ["CENTRIC_ZUSTAND", envAlt.ZUSTAND],
    ["CENTRIC_DATEN", envAlt.DATEN],
    ["CENTRIC_ABLAGE", envAlt.ABLAGE],
    ["CENTRIC_PFEFFER", envAlt.PFEFFER],
  ]) {
    if (v === undefined) delete process.env[k];
    else process.env[k] = v;
  }
  if (zustandVerz) await rm(zustandVerz, { recursive: true, force: true });
  if (datenVerz) await rm(datenVerz, { recursive: true, force: true });
});

describe("1. Fail-closed Rechts- und Freigabeschranken", () => {
  it("FREIGEGEBENER_STAND === null und alle Löschfreigaben bleiben strikt geschlossen", () => {
    expect(FREIGEGEBENER_STAND).toBeNull();
    standFuerPruefungen(null); // vorangegangene Prüfungen im selben Prozess zurücksetzen
    expect(freigegebenerStand()).toBeNull();
    expect(rechtstextStand()).toBeNull();
    expect(demoStandAktiv()).toBe(false);
    expect(LOESCHWIRKUNG_FREIGEGEBEN).toBe(false);
    expect(REGELREGISTER_WIRKSAM).toBe(false);
    expect(LOESCHUNG_DURCH_VERTRAGSENDE).toBe(false);
    expect(demoLoeschungFreigegeben()).toBe(false);
    expect(wirksameRegeln(LOESCHREGELN, registerLeer(), HEUTE)).toBe(LOESCHREGELN);
  });
});

describe("2. Einwilligung / Consent Tracking (einwilligung.mjs)", () => {
  it("weist ohne Freigabe alles ab und trennt Demo-Stand strikt von Rechtsfreigabe", () => {
    expect(einwilligungPruefen({ stand: DEMO_STAND, texte: [...DEMO_RECHTSTEXTE_PFLICHT] })).toEqual({
      ok: false,
      grund: "geschlossen",
    });

    process.env.CENTRIC_DEMO_REGISTRIERUNG = "true";
    expect(demoStandAktiv()).toBe(true);
    expect(freigegebenerStand()).toBeNull();
    expect(rechtstextStand()).toBe(DEMO_STAND);
    // Alter Selbststart (`nurFreigegeben: true`) bleibt trotz Demo-Schalter geschlossen.
    expect(einwilligungPruefen({ stand: DEMO_STAND, texte: [...DEMO_RECHTSTEXTE_PFLICHT] }, { nurFreigegeben: true })).toEqual({
      ok: false,
      grund: "geschlossen",
    });
    expect(einwilligungPruefen(true)).toEqual({ ok: false, grund: "fehlt" });
    expect(einwilligungPruefen([])).toEqual({ ok: false, grund: "fehlt" });
    expect(einwilligungPruefen({ stand: "FALSCH-1", texte: [...DEMO_RECHTSTEXTE_PFLICHT] })).toEqual({
      ok: false,
      grund: "stand",
    });
    expect(einwilligungPruefen({ stand: DEMO_STAND, texte: [DEMO_RECHTSTEXTE_PFLICHT[0]] })).toEqual({
      ok: false,
      grund: "unvollstaendig",
    });
    const okDemo = einwilligungPruefen(
      { stand: DEMO_STAND, texte: [...DEMO_RECHTSTEXTE_PFLICHT, "nicht-uebernehmen"] },
      { jetzt: () => Date.parse(JETZT_ISO) },
    );
    expect(okDemo).toEqual({
      ok: true,
      nachweis: { stand: DEMO_STAND, texte: [...DEMO_RECHTSTEXTE_PFLICHT], am: JETZT_ISO },
    });
    expect(einwilligungHinweis("fehlt")).toContain("vorläufigen Demo-Nutzungsbedingungen");

    // Auch unter Vitest zählt ein DEMO-Präfix niemals als freigegebener Stand.
    standFuerPruefungen("DEMO-FAKE-9999");
    expect(freigegebenerStand()).toBeNull();
    standFuerPruefungen("R99-synth1234");
    expect(freigegebenerStand()).toBe("R99-synth1234");
    expect(einwilligungPruefen({ stand: "R99-synth1234", texte: [...RECHTSTEXTE_PFLICHT] }, { nurFreigegeben: true }).ok).toBe(true);
    expect(einwilligungHinweis("fehlt")).toContain("Allgemeinen Geschäftsbedingungen");
  });
});

describe("3. Aufbewahrungsvorschau (vorschau) & Lösch-Dry-Run", () => {
  it("erzwingt 24 Monate Mindestfrist, hält Lohn/Übergaben zurück und mutiert die Eingabe nicht", () => {
    const m = basisBetrieb({
      aufbewahrung: { plandatenMonate: 6, stammdatenMonate: 6, gruendeMonate: 3 },
      personen: [
        ...basisBetrieb().personen,
        {
          id: "alt1",
          vorname: "Alt",
          nachname: "Person",
          rolle: "mitarbeiter",
          bereich: "e1",
          status: "ausgeschieden",
          austritt: "2025-01-15",
          geburtstag: "1980-01-01",
          iban: "DE00000000000000000001",
          steuerId: "12345678901",
          kalenderGeheim: "ALT-GEHEIM",
        },
      ],
      abweichungen: {
        "p1|2024-06-01": "F", // > 24 Monate → fällig
        "p1|2026-01-01": "F", // 12 Monate → geschützt durch PLANDATEN_MINDEST (24)
      },
      einstempeln: {
        "p1|2026-08-01": { start: "06:00", ende: "14:00", ortStart: "Werk-West", geoStart: { status: "INNERHALB" } },
      },
      abwesenheiten: [{ id: "ab1", personId: "p1", art: "krank", von: "2026-08-01", bis: "2026-08-02", notiz: "Attest" }],
      istEingefroren: {
        "p1|2024-05": { s: 160, nm: ["PN-101", "Muster", "Max"] },
      },
      monatsabschluss: {
        "2024-05": { lohnexportiert: true, revisionen: [{ id: "rev1", zeilen: [{ stunden: 160 }] }] },
      },
      uebergaben: [{ id: "u1", datum: "2024-01-10", text: "Alte Übergabe" }],
    });
    const vorher = structuredClone(m);
    const v = vorschau(m, HEUTE);
    expect(m).toEqual(vorher);
    expect(PLANDATEN_MINDEST).toBe(24);
    expect(v.stichtage.plan).toBe("2024-12-31");
    expect(v.plandaten.abweichungen).toBe(1);
    expect(v.plandaten.istEingefroren).toBe(0);
    expect(v.lohnStichtag).toBeNull();
    expect(v.lohnunterlagenZurueckgehalten).toBeGreaterThanOrEqual(2);
    expect(v.uebergaben).toBe(0);
    expect(v.uebergabenZurueckgehalten).toBe(1);
    expect(v.standort).toBe(1);
    expect(v.gruende).toBe(1);
    expect(v.personen.map((p) => p.id)).toEqual(["alt1"]);
    expect(v.warnung).toContain("6 Monaten");

    // Ungültige Fristen → fail-closed in aufbewahrungFehler & loeschlaufVorbereiten.
    expect(aufbewahrungFehler({ plandatenMonate: Infinity })).toBeTruthy();
    expect(aufbewahrungFehler({ gruendeMonate: 1.5 })).toBeTruthy();
    expect(aufbewahrungFehler({ stammdatenMonate: 601 })).toBeTruthy();
    const sicht = { version: 9, mandanten: [{ ...m, aufbewahrung: { plandatenMonate: 1.5 } }] };
    expect("ungueltig" in loeschlaufVorbereiten(sicht, "b-t6", HEUTE, { vorschau: true })).toBe(true);

    // Dry-run mit Kennung; falsche/veraltete Bestätigung wird abgewiesen.
    const vor = loeschlaufVorbereiten({ version: 9, mandanten: [m] }, "b-t6", HEUTE, { vorschau: true });
    expect(vor.vorschau).toBe(true);
    expect(vor.kennung).toMatch(/^[0-9a-f]{32}$/);
    const veraltet = loeschlaufVorbereiten({ version: 9, mandanten: [m] }, "b-t6", HEUTE, { bestaetigt: "0".repeat(32) });
    expect(veraltet.veraltet).toBe(true);
  });

  it("datenschutzLauf Dry-Run & Modus „an“ halten vorläufige Regeln und Demo-Altdaten strikt zurück", async () => {
    const store = memoryStore();
    const m = basisBetrieb({
      abweichungen: { "p1|2024-01-10": "F" },
      uebergaben: [{ id: "u1", datum: "2024-01-10", text: "Übergabe" }],
      planerRueckgaengig: [{ id: "r1", monat: "2024-01", angelegt: "2024-01-15" }],
    });
    await store.setJSON("kern:t-synth-demo", { version: 9, stand: 1, mandanten: [{ ...m, status: "test", selbstAngelegt: true, seit: "2026-11-01" }] });
    await store.setJSON("stand:t-synth-demo", 1);
    await store.setJSON("selbststarts", [{ raum: "t-synth-demo", demo: true, angelegt: "2026-11-01T10:00:00.000Z", einwilligung: { stand: DEMO_STAND } }]);
    await store.setJSON("feeddaten:alt-1", { eintraege: ["alt"] });
    await store.setJSON("sicherung:t-synth-demo:2026-01-01-10-00-00-0001", { centric: "sicherung" }, { metadata: { zeit: "2026-01-01T10:00:00.000Z", automatisch: "nein", mandantId: "b-t6" } });

    const dry = await datenschutzLauf(store, { jetzt: new Date(JETZT_ISO), modus: "vorschau", spur: false });
    expect(dry.modus).toBe("vorschau");
    expect(dry.feeddatenFaellig).toBe(1);
    expect(dry.feeddatenGeloescht).toBe(0);
    expect(await store.get("feeddaten:alt-1")).not.toBeNull();
    expect(dry.demoAltDaten.modus).toBe("vorschau");
    expect(dry.demoAltDaten.loeschwirkungFreigegeben).toBe(false);
    expect(dry.demoAltDaten.faellig).toBe(1);
    expect(dry.demoAltDaten.geloescht).toBe(0);

    // Auch mit modus: "an" bleiben Demo-Altdaten (LOESCHWIRKUNG_FREIGEGEBEN=false) und vorläufige Regeln unangetastet.
    const demoNur = await demoAltDatenPruefen(store, { jetzt: new Date(JETZT_ISO) });
    expect(demoNur.geloescht).toBe(0);
    expect(demoNur.kandidaten[0].kennung).toMatch(/^t-\*\*\*[0-9a-f]{10}$/);
    const aktiv = await datenschutzLauf(store, { jetzt: new Date(JETZT_ISO), modus: "an", spur: false });
    expect(aktiv.feeddatenGeloescht).toBe(1);
    expect(await store.get("feeddaten:alt-1")).toBeNull();
    expect(aktiv.demoAltDaten.geloescht).toBe(0);
    expect(await store.get("kern:t-synth-demo")).not.toBeNull();
    expect(await store.get("sicherung:t-synth-demo:2026-01-01-10-00-00-0001")).not.toBeNull();
  });
});

describe("4. Art. 16 Berichtigung als Nachtrag & Auskunft (Art. 15)", () => {
  it("erhält Original bytegleich, überholt nach Originaländerung, und baut Auskunft ohne Geheimnisse", () => {
    const roh = basisBetrieb({
      postenPlan: { "p1|2026-10-01": "Posten-Alt" },
    });
    const mMitNachtrag = {
      ...roh,
      modulBerichtigungen: [{
        id: "mb1",
        modul: "postenplan",
        feld: "postenPlan",
        schluessel: "p1|2026-10-01",
        wert: "Posten-Neu",
        grund: "art16",
        aktenzeichen: "AZ-2026-16",
        am: "2026-11-02T08:00:00.000Z",
        von: "l1",
        originalPruef: "p1:0000000000000000", // Platzhalter, unten mit echtem Wert
      }],
    };
    // Zunächst ohne passenden Prüfwert → fail-closed (keine Wirkung).
    expect(berichtigungenWirken(mMitNachtrag).postenPlan["p1|2026-10-01"]).toBe("Posten-Alt");

    const pruefEcht = (() => {
      // Berechnet denselben Prüfwert über das Original-Modul ohne Duplizierung der Logik.
      return import("../server/lib/modul-berichtigung.mjs").then((mod) => mod.originalPruefwert("Posten-Alt"));
    });
    return pruefEcht().then((originalPruef) => {
      const mAktiv = {
        ...roh,
        modulBerichtigungen: [{ ...mMitNachtrag.modulBerichtigungen[0], originalPruef }],
      };
      const wirkend = berichtigungenWirken(mAktiv);
      expect(wirkend.postenPlan["p1|2026-10-01"]).toBe("Posten-Neu");
      expect(mAktiv.postenPlan["p1|2026-10-01"]).toBe("Posten-Alt");

      // Planer-Rechenstand: dunkel aus → Rohstand; an → berichtigter Stand + sha256-Hash.
      expect(planerRechenstandAus(mAktiv, { an: false })).toEqual({ m: mAktiv, nachtraege: null });
      const pr = planerRechenstandAus(mAktiv, { an: true });
      expect(pr.m.postenPlan["p1|2026-10-01"]).toBe("Posten-Neu");
      expect(pr.nachtraege).toMatch(/^sha256:[0-9a-f]{64}$/);

      // Schreibweg verwirft untergeschobene Nachträge und bewahrt das Original bei unveränderter Rücksendung.
      const clientMitGefaelsche = {
        ...wirkend,
        modulBerichtigungen: [{ ...mAktiv.modulBerichtigungen[0], wert: "GEFAELSCHT" }],
      };
      const bereinigt = berichtigungAusGespeichert(mAktiv, clientMitGefaelsche, { an: true });
      expect(bereinigt.modulBerichtigungen[0].wert).toBe("Posten-Neu");
      expect(bereinigt.postenPlan["p1|2026-10-01"]).toBe("Posten-Alt");

      // Auskunft (Art. 15) liefert Original + Berichtigung und entfernt Geheimnisse.
      const art16 = berichtigungenZurPerson(mAktiv, "p1");
      expect(art16).toHaveLength(1);
      expect(art16[0]).toMatchObject({ original: "Posten-Alt", berichtigt: "Posten-Neu", grund: "Art. 16 DSGVO" });
      const auskunft = auskunftBauen(wirkend, mAktiv.personen[1], {
        raum: "r-t6",
        erstellt: JETZT_ISO,
        umfang: "selbst",
        berichtigungen: art16,
      });
      expect(auskunft.modulberichtigungen).toEqual(art16);
      for (const g of EXPORT_GEHEIMNISSE) expect(auskunft.person[g]).toBeUndefined();

      // Wird das Original nachträglich geändert, gilt der Nachtrag dauerhaft als überholt.
      const geaendert = { ...mAktiv, postenPlan: { "p1|2026-10-01": "Posten-Spaeter" } };
      const abgeglichen = berichtigungenAbgleichen(geaendert);
      expect(abgeglichen.modulBerichtigungen[0].ueberholt).toBe(true);
      expect(berichtigungenWirken(abgeglichen).postenPlan["p1|2026-10-01"]).toBe("Posten-Spaeter");
    });
  });
});

describe("5. Sicherung vs. Aktivbestand (B-20), Löschbuch & Data-Act-Export", () => {
  it("trennt Sicherung von aktivem Bestand, verhindert Wiederaufleben von Anonymisierungen und hält Exporte geheimnisfrei", async () => {
    // B-20: Reine Terminberechnung ohne automatische Löschwirkung (Tag 30 einschließlich).
    expect(vertragsendeFristen("2026-12-31", "2027-01-29")?.lage).toBe("export_vorgesehen");
    expect(vertragsendeFristen("2026-12-31", "2027-01-30")?.lage).toBe("export_vorgesehen");
    expect(vertragsendeFristen("2026-12-31", "2027-01-31")?.lage).toBe("export_beendet");
    expect(vertragsendeFristen("2026-12-31", "2027-03-01")?.lage).toBe("loeschpruefung");

    const store = memoryStore();
    await store.setJSON("kern:demo-unlesbar", { version: 9, stand: 1, mandanten: [basisBetrieb({ status: "test" })] });
    const stur = { ...store, get: (k, o) => (k === "konten" ? Promise.reject(new Error("io")) : store.get(k, o)) };
    const lv = await loeschVorschau(stur, "demo-unlesbar");
    expect(lv.art).toBe("kunde");
    expect(lv.bestaetigung).toBe("KUNDENRAUM demo-unlesbar");
    expect(lv.s9Hinweis.loeschungDurchVertragsende).toBe(false);

    const aktivM = basisBetrieb({
      personen: [
        basisBetrieb().personen[0],
        anonymisiere({ ...basisBetrieb().personen[1], austritt: "2025-01-01" }),
      ],
      erfassung: { "p1|2026-10-01": { start: "06:00", ende: "14:00", bestaetigt: true } },
    });
    const sicherungAlt = {
      centric: "sicherung",
      fassung: 2,
      umfang: "betrieb",
      mandantId: "b-t6",
      erzeugt: "2026-01-01T10:00:00.000Z",
      mandant: basisBetrieb({
        abweichungen: { "p1|2024-01-10": "F" },
        erfassung: { "p1|2026-10-01": { start: "07:00", ende: "15:00", bestaetigt: true } },
      }),
    };
    const restore = betriebWiederherstellen(
      { version: 9, mandanten: [aktivM] },
      sicherungAlt,
      { rolle: "leitung", person: "l1", mandantId: "b-t6", betrieb: 0 },
      { marke: "2026-01-01-10-00-00-0001", heute: new Date(JETZT_ISO), datenschutz: "an" },
    );
    expect(restore.verweigert).toBeUndefined();
    const restoredM = restore.bestand.mandanten[0];
    // Anonymisierte Person und aktuelle Ist-Zeit bleiben erhalten; Altplan > 24 Mon. wird direkt wieder geräumt.
    expect(restoredM.personen[1].anonym).toBe(true);
    expect(restoredM.personen[1].nachname).toMatch(/^Ausgeschieden /);
    expect(restoredM.erfassung["p1|2026-10-01"].start).toBe("06:00");
    expect(restoredM.abweichungen["p1|2024-01-10"]).toBeUndefined();

    // Löschbuch-Kette & Replay nach Restore.
    const buch = loeschbuchNeu();
    expect(eintragAnhaengen(buch, { art: "person", raum: "r-t6", mandantId: "b-t6", personId: "p1" }, HEUTE, TEST_PFEFFER)).toBe(true);
    expect(eintragAnhaengen(buch, { art: "person", raum: "r-t6", mandantId: "b-t6", personId: "p1" }, HEUTE, TEST_PFEFFER)).toBe(false);
    buch.siegel = loeschbuchSiegel(buch, TEST_PFEFFER);
    expect(() => loeschbuchPruefen(buch, TEST_PFEFFER)).not.toThrow();
    const kaputt = structuredClone(buch);
    kaputt.eintraege[0].am = "2025-01-01";
    expect(() => loeschbuchPruefen(kaputt, TEST_PFEFFER)).toThrow();
    const replay = bestandBereinigen(
      buch,
      { version: 9, mandanten: [basisBetrieb()] },
      "r-t6",
      { raeumen, anonymisiere, pfeffer: TEST_PFEFFER },
    );
    expect(replay.geaendert).toBe(1);
    expect(replay.bestand.mandanten[0].personen[1].anonym).toBe(true);

    // Data-Act-Portabilitätsexport entfernt alle Geheimnisse in beiden Umfängen.
    for (const modus of ["leitung", "sicherung"]) {
      const ex = exportBetrieb(basisBetrieb(), { modus, an: false });
      for (const p of ex.personen) {
        for (const g of EXPORT_GEHEIMNISSE) expect(p[g]).toBeUndefined();
      }
    }
  });
});

describe("6. ArbZG & JArbSchG Grenz- und Randfälle (Mitternacht, DST 23 h/25 h, < 18, E7.2)", () => {
  it("rechnet Nachtschichten über Mitternacht und DST Frühjahr (23 h) / Herbst (25 h) exakt", () => {
    const nacht = { start: "22:00", ende: "06:00", pause: 0 };
    expect(dauerAm("2026-03-27", nacht)).toBe(8); // Normaltag
    expect(dauerAm("2026-03-28", nacht)).toBe(7); // Frühjahrsnacht 2026-03-29 (-1 h)
    expect(dauerAm("2026-10-24", nacht)).toBe(9); // Herbstnacht 2026-10-25 (+1 h)

    // Ruhezeit über Frühjahrs-Zeitumstellung: 14–22 -> 09–17 zeigt 11 h Uhrzeit, real nur 10 h!
    expect(ruhezeitStunden("2026-03-28", { start: "14:00", ende: "22:00" }, { start: "09:00", ende: "17:00" }, 1)).toBe(10);
    expect(ruhezeitStunden("2026-03-28", { start: "14:00", ende: "22:00" }, { start: "10:00", ende: "18:00" }, 1)).toBe(11);
    // Ruhezeit über Herbst-Zeitumstellung: 14–22 -> 08–16 zeigt 10 h Uhrzeit, real 11 h!
    expect(ruhezeitStunden("2026-10-24", { start: "14:00", ende: "22:00" }, { start: "08:00", ende: "16:00" }, 1)).toBe(11);
    expect(ruhezeitStunden("2026-10-24", { start: "14:00", ende: "22:00" }, { start: "09:00", ende: "17:00" }, 1)).toBe(12);

    // Regression: geteilter Dienst mit DST-Sprung INNERHALB der Lücke (2026-03-28 -> 2026-03-29)
    const geteiltKurz = { start: "22:00", ende: "01:55", pause: 0, zweiterAbschnitt: { start: "03:05", ende: "06:00" } };
    expect(pausenLuecke(geteiltKurz)).toBe(70); // ohne Datum: reine Uhrzeitdifferenz
    expect(pausenLuecke(geteiltKurz, "2026-03-28")).toBe(0); // real nur 10 min (< 15 min) → keine Ruhepause!
    expect(pausenAnwesenheitAm("2026-03-28", geteiltKurz)).toBe(7); // 8 h Uhrzeit − 1 h Sprung
    expect(pauseGenuegt(geteiltKurz, false, "2026-03-28")).toBe(false);
    const m = basisBetrieb();
    expect(regelHinweise(m, "p1", "2026-03-28", geteiltKurz).some((h) => h.code === "PAUSE")).toBe(true);

    // Exakte 15-min-Grenze im Frühjahr: 01:45 -> 03:00 (75 min Uhrzeit, 15 min real)
    const geteilt15 = { start: "22:00", ende: "01:45", pause: 15, zweiterAbschnitt: { start: "03:00", ende: "06:00" } };
    expect(pausenLuecke(geteilt15, "2026-03-28")).toBe(15);
    expect(pauseGenuegt(geteilt15, false, "2026-03-28")).toBe(true);

    // Herbstnacht: 01:55 -> 02:05 (10 min Uhrzeit, 70 min real über Sprungpunkt 02:00)
    const geteiltHerbst = { start: "22:00", ende: "01:55", pause: 0, zweiterAbschnitt: { start: "02:05", ende: "06:00" } };
    expect(pausenLuecke(geteiltHerbst, "2026-10-24")).toBe(70);
    expect(pauseGenuegt(geteiltHerbst, false, "2026-10-24")).toBe(true);
  });

  it("erzwingt E7.2 (12 h Freizeit hart für < 18) über alle Pfade auch ohne Alt-Schalter und am 18. Geburtstag", () => {
    expect(JUGEND_FREIZEIT_STUNDEN).toBe(12);
    process.env.CENTRIC_JARBSCHG13_HINWEIS = "false";
    jugendfreizeitSetzen(false);

    const geb18 = { id: "j1", vorname: "Jo", nachname: "Jugend", geburtstag: "2008-03-29", rolle: "mitarbeiter", bereich: "e1", status: "aktiv", eintritt: "2025-01-01", zugehoerigkeit: [{ ab: "2025-01-01", einheitId: "e1" }], qualifikationen: [] };
    // Am Vortag des 18. Geburtstags: minderjährig → 12 h hart, selbst bei Betriebsvorgabe 10 h.
    expect(istMinderjaehrigAm(geb18, "2026-03-28")).toBe(true);
    expect(ruhezeitLageFuer(10, geb18, "2026-03-28")).toMatchObject({ stunden: 12, jugendlich: true, gesetzlich: 12, angehoben: "jugendschutz" });
    expect(ruhezeitVerletzt({ ruhezeit: 10 }, "2026-03-28", { start: "14:00", ende: "22:00" }, { start: "10:00", ende: "18:00" }, 1, geb18)).toBe(true); // 11 h real < 12 h
    expect(ruhezeitVerletzt({ ruhezeit: 10 }, "2026-03-28", { start: "14:00", ende: "22:00" }, { start: "11:00", ende: "19:00" }, 1, geb18)).toBe(false); // 12 h real

    // Am 18. Geburtstag: volljährig → 11 h Gesetz.
    expect(istMinderjaehrigAm(geb18, "2026-03-29")).toBe(false);
    expect(ruhezeitLageFuer(10, geb18, "2026-03-29")).toMatchObject({ stunden: 11, jugendlich: false, gesetzlich: 11, angehoben: "unter" });

    // Herbstnacht: 14–22 -> 08–16 sind 11 h real (Erwachsene OK, < 18 Verstoß); 09–17 sind 12 h real (< 18 OK).
    const geb17Herbst = { ...geb18, geburtstag: "2009-01-15" }; // 17 Jahre am 2026-10-24
    const rHerbst11 = ruheNachEinsatz("2026-10-24T20:00:00.000Z", "2026-10-25T07:00:00.000Z", { einstellung: 11, person: geb17Herbst, startAm: "2026-10-24T12:00:00.000Z" });
    expect(rHerbst11).toMatchObject({ bewertbar: true, stunden: 11, noetigStunden: 12, unterschritten: true });
    expect(rHerbst11.befund?.schwere).toBe("danger");
    const rHerbst12 = ruheNachEinsatz("2026-10-24T20:00:00.000Z", "2026-10-25T08:00:00.000Z", { einstellung: 11, person: geb17Herbst, startAm: "2026-10-24T12:00:00.000Z" });
    expect(rHerbst12).toMatchObject({ bewertbar: true, stunden: 12, noetigStunden: 12, unterschritten: false });
    expect(rHerbst12.befund).toBeUndefined();

    // Jugendliche sind von § 5 Abs. 2 ArbZG-Verkürzungen ausgeschlossen.
    expect(abs2PersonAusgeschlossen(geb18, "2026-03-28")).toContain("JArbSchG");
    const mFrei = basisBetrieb({
      personen: [geb18],
      abweichungen: { "j1|2026-03-27": "S", "j1|2026-03-28": "F8" }, // 10 h Ruhe (< 12 h)
    });
    expect(ruhezeitUnterschreitungen(mFrei, "2026-03", { heute: "2026-03-01" }).unterschreitungen).toBe(1);

    // Selbstplanung sperrt < 12 h für Jugendliche.
    const runde = { status: "offen", monat: "2026-03", eintraege: [{ personId: "j1", datum: "2026-03-27", dienstId: "S" }] };
    const sp = selbstEintragPruefen(mFrei, runde, "j1", "2026-03-28", "F8");
    expect(sp.grund).toContain("12 Stunden");
  });

  it("Regression: ungültiges Truthy-Feld `geburtstag` blockiert nicht den Rückfall auf gültiges `geburtsdatum`", () => {
    const jugendFallback = {
      id: "jf1",
      vorname: "Kim",
      nachname: "Fallback",
      rolle: "mitarbeiter",
      bereich: "e1",
      status: "aktiv",
      eintritt: "2025-01-01",
      geburtstag: "2009-02-30", // ungültiger Kalendertag, aber truthy!
      geburtsdatum: "2010-05-01", // 15 Jahre am 2026-03-28
      wochenstunden: 35,
      zugehoerigkeit: [{ ab: "2025-01-01", einheitId: "e1" }],
      qualifikationen: [],
    };
    expect(alterFuerPerson(jugendFallback, "2026-03-28")).toBe(15);
    expect(istMinderjaehrigAm(jugendFallback, "2026-03-28")).toBe(true);

    // schutzBefunde: harte Verbote statt offenem „Geburtsdatum fehlt“-Hinweis.
    const bNacht = schutzBefunde(jugendFallback, { start: "14:00", ende: "21:00", pause: 60 }, "2026-03-28");
    expect(bNacht.some((b) => b.regel === "JArbSchG § 14" && b.hart === true)).toBe(true);
    const bLang = schutzBefunde(jugendFallback, { start: "06:00", ende: "15:30", pause: 30 }, "2026-03-28");
    expect(bLang.some((b) => b.regel === "JArbSchG § 8" && b.hart === true)).toBe(true);

    // planungsregelnAbleiten: harte Regeln statt alterNichtBewertbar.
    const regeln = planungsregelnAbleiten(jugendFallback, { von: "2026-03-01", heute: "2026-03-01" });
    expect(regeln.some((r) => r.regel === "nachtNichtZulaessig" && r.hart === true)).toBe(true);
    expect(regeln.some((r) => r.regel === "hoechstens8hTag" && r.hart === true)).toBe(true);
    expect(regeln.some((r) => r.regel === "alterNichtBewertbar")).toBe(false);

    // zeitregeln: § 11 JArbSchG (60 min statt 30 min) und § 14 JArbSchG Hinweis.
    const m = basisBetrieb({
      personen: [jugendFallback],
      abweichungen: { "jf1|2026-03-28": "L9" },
    });
    const hw = regelHinweise(m, "jf1", "2026-03-28", { start: "14:00", ende: "21:00", pause: 30 });
    expect(hw.some((h) => h.code === "PAUSE" && h.text.includes("§ 11 JArbSchG"))).toBe(true);
    expect(hw.some((h) => h.code === "JUGENDSCHUTZ")).toBe(true);

    // Engine (befunde.mjs): erkennt § 11 JArbSchG-Pausenverstoß (60 min nötig statt 30 min).
    const bef = pruefen(m, "2026-03-28", "2026-03-28");
    expect(bef.some((b) => b.art === "pause" && b.personId === "jf1" && b.text.includes("60 min"))).toBe(true);

    // schutzkonflikteSchritte filtert den Jugendlichen nicht mehr heraus.
    const mKonf = basisBetrieb({
      personen: [{ ...jugendFallback, geburtstag: "unbekannt", geburtsdatum: "2010-05-01" }],
      abweichungen: { "jf1|2026-03-28": "N" },
    });
    const gen = schutzkonflikteSchritte(mKonf, {
      heute: "2026-03-28",
      tageVoraus: 7,
      dienstAm: (p, d) => mKonf.abweichungen[`${p.id}|${d}`] || null,
    });
    let step = gen.next();
    while (!step.done) step = gen.next();
    expect(step.value.size).toBeGreaterThan(0);

    // nachweisBefunde erkennt jugendlich === true über Fallback.
    const nb = nachweisBefunde(m, {
      personId: "jf1",
      startAm: "2026-03-28T07:00:00.000Z",
      endeAm: "2026-03-28T14:00:00.000Z",
      pauseMin: 30,
    });
    expect(nb.some((b) => b.art === "pause" || String(b.text || "").includes("60"))).toBe(true);
  });
});
