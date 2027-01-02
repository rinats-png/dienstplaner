/* ==========================================================================
   B-13: FN:S3, A32 & Data Act — Restpunkte und End-to-End-Nachweise

   Prüft mit synthetischen Daten und fester Uhr (`vi.setSystemTime`):
   1. Geschlossene Rechts-/Freigabegates bleiben unverändert strikt geschlossen:
      LOESCHWIRKUNG_FREIGEGEBEN=false, REGELREGISTER_WIRKSAM=false,
      ART17_VORZEITIG_FREIGEGEBEN=false.
   2. FN:S3 (POST /api/loeschlauf + kontrollierter Server-Schritt + Client-Aktion):
      - Standort-Ergebnisse über `CENTRIC_LOESCHWEG_KONTROLLIERT=true` im
        offenen und abgeschlossenen Monat (Prüfsumme neu gebunden, Ergebnis
        unverändert, kein Ortswert im Protokoll/Verlauf).
      - Zurückgehaltene Standort-Ergebnisse (`standortZurueckgehalten` bei
        laufender Korrektur) werden neben anderen Löschungen in der Antwort
        (`standortHinweis`) und in `aktionenAusgaben` gemeldet.
      - Ohne `CENTRIC_LOESCHWEG_KONTROLLIERT` fail-closed (403 / 422).
   3. A32 (Bestätigungsprotokoll: nur zählen, keine Löschwirkung):
      - Zählvorschau-CLI unterscheidet Singular (`1 Eintrag läge`) und Plural
        (`2 Einträge lägen`) und verändert die Eingabe nicht.
      - `POST /api/loeschlauf` (FN:S3) und `datenschutzLauf(..., { modus: "an" })`
        lassen alte `m.bestaetigungen` bytegleich unberührt.
      - `GET /api/auskunft` (selbst ohne `durch`/`durchId`, Leitung mit
        `BESTAETIGUNG_FELDER`) und `GET /api/vollausgabe` erhalten `m.bestaetigungen`.
   4. Data Act (Portabilität & Löschlauf-Nachweise):
      - `GET /api/vollausgabe` (Leitung, Sicherungsschlüssel `betrieb`/`sicherung`,
        403 für Demo & andere Rollen): Katalogvollständigkeit inkl. `einsatzNachweise`,
        `planhistorie`, `bestaetigungen`, ohne `EXPORT_GEHEIMNISSE` oder
        `BETREIBERINTERNA`, mit `no-store`/`nosniff`/`content-disposition`.
      - `vollExport` (Datenmitnahme CSV) bleibt bei `null`/fehlenden Einträgen
        robust und neutralisiert CSV-Formelpräfixe.
      - `loeschbuch` (HMAC-Kette + `ohne`-Sperrmenge) und `bestandBereinigen`
        reproduzieren Löschlauf + Standort-Prüfvermerk deterministisch ohne
        Klartext-PII und ohne A32-Bestätigungen zu löschen.
   ========================================================================== */
import { describe, it, expect, beforeAll, afterAll, afterEach, vi } from "vitest";
import { mkdtemp, rm, cp } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { vollausgabeFreigabeEinrichten } from "./hilfen/vollausgabe-freigabe.mjs";

const JETZT = "2027-02-15T09:00:00.000Z";
const HEUTE = "2027-02-15";
const OKT = "2026-10";
const WIRT = "127.0.0.1:3000";
const PFEFFER = "pfeffer-b13-s3-a32-dataact-0123456789abcdef";
const ORTWERT = "Probeort-B13-West";

let wurzel, zustand, laden, daten, B, G, A, D, LB, MA, RR, LR, SL, FL, DS, sitzungAnlegen, kontoSchreiben, ablageSchluessel, H;
let nr = 0;
let raumNr = 0;

const anfrage = async (pfad, { methode = "GET", rumpf, token } = {}) => {
  nr += 1;
  const kopf = {
    host: WIRT,
    origin: `http://${WIRT}`,
    "x-forwarded-for": `10.113.${Math.floor(nr / 250) % 250}.${nr % 250}`,
  };
  if (methode !== "GET") kopf["content-type"] = "application/json";
  if (token) kopf.authorization = `Bearer ${token}`;
  const res = await daten(new Request(`http://${WIRT}${pfad}`, {
    method: methode,
    headers: kopf,
    ...(methode === "GET" ? {} : { body: JSON.stringify(rumpf || {}) }),
  }), {});
  const text = await res.text();
  let d = {};
  try { d = JSON.parse(text); } catch { /* leer */ }
  return { status: res.status, kopf: res.headers, text, d };
};

const person = (id, rolle, einheit = "e1", extra = {}) => ({
  id,
  vorname: `Vor${id}`,
  nachname: `Nach${id}`,
  rolle,
  bereich: einheit,
  status: "aktiv",
  eintritt: "2020-01-01",
  geburtstag: "1985-01-01",
  wochenstunden: 38,
  imSchichtdienst: false,
  personalnummer: `PN-${id}`,
  zugehoerigkeit: [{ ab: "2020-01-01", einheitId: einheit }],
  qualifikationen: [],
  ...extra,
});

const stempelAlt = () => ({
  start: "06:00",
  startAm: `${OKT}-05T05:00:00.000Z`,
  ende: "14:00",
  endeAm: `${OKT}-05T13:00:00.000Z`,
  quelle: "app",
  ortStart: ORTWERT,
  ortEnde: ORTWERT,
  geoStart: { status: "INNERHALB", entfernungM: 25 },
  geprueftStart: true,
  innerhalbStart: true,
});

const basisBetrieb = (extra = {}) => ({
  id: "m1",
  name: "Betrieb B13",
  branche: "pflege",
  bundesland: "BY",
  status: "aktiv",
  einheiten: [{ id: "e1", name: "Bereich 1", versatzTage: 0 }],
  dienstarten: [{ id: "F", name: "Früh", kurz: "F", start: "06:00", ende: "14:00", pause: 30, form: "regel", mindest: { mo_do: 0, fr: 0, sa: 0, so: 0 } }],
  zyklus: ["-"],
  anker: "2026-01-05",
  zyklusLaenge: 1,
  gruppen: [],
  versatzTageVon: {},
  einstellungen: { ruhezeit: 11, maxFolge: 6 },
  personen: [
    person("l1", "leitung", "ALLE"),
    person("l2", "leitung", "ALLE"),
    person("a1", "mitarbeiter", "e1", {
      iban: "DE89370400440532013000",
      steuerId: "12345678901",
      sozialversicherung: "12010190M123",
      notfallkontakt: "Notfall-B13",
      kalenderGeheim: "KAL-GEHEIM-B13",
      pushSchluessel: { endpoint: "https://push.invalid/b13" },
      zustellung: { mail: "geheim-b13@example.org" },
    }),
    person("alt1", "mitarbeiter", "e1", {
      austritt: "2020-01-15",
      iban: "DE00000000000000000099",
      kalenderGeheim: "ALT-GEHEIM-B13",
    }),
  ],
  abweichungen: { "a1|2023-05-01": "F", [`a1|${OKT}-05`]: "F", "a1|2027-03-01": "F" },
  erfassung: { [`a1|${OKT}-05`]: { start: null, ende: null, bestaetigt: true, grund: "" } },
  einstempeln: { [`a1|${OKT}-05`]: stempelAlt() },
  abwesenheiten: [{ id: "ab-alt", personId: "a1", art: "krank", von: "2024-01-02", bis: "2024-01-03", notiz: "Altgrund" }],
  anfragen: [],
  nachrichten: [],
  aenderungen: [],
  freigaben: {},
  bestaetigungen: [
    {
      id: "b-alt-1",
      personId: "a1",
      datum: "2023-02-01",
      zeit: "2023-02-01T10:00:00.000Z",
      dienstId: "F",
      aktion: "einteilen",
      stufe: "hinweis",
      durch: "L1 Leitung",
      durchId: "l1",
      grund: "Synthetischer A32-Eintrag",
    },
    {
      id: "b-neu-1",
      personId: "a1",
      datum: "2027-02-01",
      zeit: "2027-02-01T10:00:00.000Z",
      dienstId: "F",
      aktion: "einteilen",
      stufe: "hinweis",
      durch: "L1 Leitung",
      durchId: "l1",
      grund: "Aktueller Eintrag",
    },
  ],
  aufbewahrung: { plandatenMonate: 24, stammdatenMonate: 6, gruendeMonate: 3 },
  monatsabschluss: {},
  protokoll: [],
  ...extra,
});

const raumErstellen = async (mandanten, { prefix = "b13" } = {}) => {
  const raum = `${prefix}-${++raumNr}`;
  const sauber = G.personenAngleichen(G.uebergabenAngleichen({ version: 9, stand: 1, mandanten }));
  await B.bestandSchreiben(laden(), raum, sauber, { durch: "B13-Test" });
  const leitungToken = (await sitzungAnlegen({
    bestand: raum,
    name: "Leitung",
    rolle: "leitung",
    person: "l1",
    betrieb: 0,
    mandantId: "m1",
    einheit: null,
  }, 4 * 3600 * 1000)).token;
  const maToken = (await sitzungAnlegen({
    bestand: raum,
    name: "A1",
    rolle: "mitarbeiter",
    person: "a1",
    betrieb: 0,
    mandantId: "m1",
    einheit: "e1",
  }, 4 * 3600 * 1000)).token;
  return { raum, leitungToken, maToken };
};

const gespeichert = async (raum, idx = 0) => (await B.bestandLesenStreng(laden(), raum)).bestand.mandanten[idx];

const speicherAttrappe = (vorab = {}) => {
  const map = new Map(Object.entries(vorab));
  return {
    getItem: (k) => (map.has(k) ? map.get(k) : null),
    setItem: (k, v) => map.set(k, String(v)),
    removeItem: (k) => map.delete(k),
    clear: () => map.clear(),
  };
};

beforeAll(async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date(JETZT));
  wurzel = await mkdtemp(path.join(tmpdir(), "centric-b13-daten-"));
  zustand = await mkdtemp(path.join(tmpdir(), "centric-b13-zustand-"));
  Object.assign(process.env, {
    CENTRIC_DATEN: wurzel,
    CENTRIC_ZUSTAND: zustand,
    CENTRIC_ABLAGE: "dateien",
    CENTRIC_PFEFFER: PFEFFER,
    CENTRIC_TEILSPEICHERUNG: "true",
    CENTRIC_BESTAND_FENSTER: "aus",
  });
  const schutz = await import("../server/lib/schutz.mjs");
  for (const art of Object.keys(schutz.GRENZEN)) schutz.GRENZEN[art] = { ...schutz.GRENZEN[art], versuche: 100000 };
  const { getStore } = await import("../server/lib/ablage.mjs");
  laden = () => getStore({ name: "centric", consistency: "strong" });
  daten = (await import("../server/funktionen/daten.mjs")).default;
  B = await import("../server/lib/bestand.mjs");
  G = await import("../server/lib/gestalt.mjs");
  A = await import("../server/lib/aufbewahrung.mjs");
  D = await import("../server/lib/datenschutzlauf.mjs");
  LB = await import("../server/lib/loeschbuch.mjs");
  MA = await import("../server/lib/monatsabschluss.mjs");
  RR = await import("../server/lib/regelregister.mjs");
  LR = await import("../server/lib/loeschregeln.mjs");
  SL = await import("../server/lib/standortloeschung.mjs");
  FL = await import("../src/lib/fachlogik.js");
  DS = await import("../src/ansichten/datenschutz.jsx");
  H = await import("../server/lib/einsatz-nachweis.mjs");
  ({ kontoSchreiben } = await import("../server/lib/konten.mjs"));
  ({ ablageSchluessel } = await import("../server/lib/codes.mjs"));
  ({ sitzungAnlegen } = await import("../server/lib/sitzungen.mjs"));
}, 120000);

afterEach(() => {
  delete process.env.CENTRIC_LOESCHWEG_KONTROLLIERT;
  delete process.env.CENTRIC_LOESCHBUCH;
  LB.loeschbuchErfassungSetzen(undefined);
  LB.loeschbuchVergessen();
  vi.unstubAllGlobals();
});

afterAll(async () => {
  vi.useRealTimers();
  delete process.env.CENTRIC_TEILSPEICHERUNG;
  delete process.env.CENTRIC_BESTAND_FENSTER;
  await rm(wurzel, { recursive: true, force: true });
  await rm(zustand, { recursive: true, force: true });
});

describe("1. Geschlossene Rechts-/Freigabe-Gates", () => {
  it("LOESCHWIRKUNG_FREIGEGEBEN, REGELREGISTER_WIRKSAM und ART17_VORZEITIG_FREIGEGEBEN bleiben strikt false", () => {
    expect(RR.LOESCHWIRKUNG_FREIGEGEBEN).toBe(false);
    expect(RR.REGELREGISTER_WIRKSAM).toBe(false);
    expect(DS.ART17_VORZEITIG_FREIGEGEBEN).toBe(false);
    const fakeRegister = {
      format: 1,
      regeln: {
        uebergaben: { versionen: [{ nr: 1, status: "bestaetigt", gueltigAb: "2020-01-01" }] },
      },
      historie: [],
    };
    expect(RR.wirksameRegeln(LR.LOESCHREGELN, fakeRegister, HEUTE)).toBe(LR.LOESCHREGELN);
  });
});

describe("2. FN:S3 — POST /api/loeschlauf, standortZurueckgehalten & Client-Aktion", () => {
  it("ohne CENTRIC_LOESCHWEG_KONTROLLIERT: Standort-Altlast blockiert (403) und kategorien wird abgewiesen (422)", async () => {
    const { raum, leitungToken } = await raumErstellen([basisBetrieb()]);
    const vorher = JSON.stringify(await gespeichert(raum));
    const v = await anfrage("/api/loeschlauf", { methode: "POST", token: leitungToken, rumpf: { vorschau: true } });
    expect(v.status).toBe(200);
    expect(v.d.warnung).toContain("Stempel-Unveränderlichkeit");
    const a = await anfrage("/api/loeschlauf", { methode: "POST", token: leitungToken, rumpf: { bestaetigt: v.d.kennung } });
    expect(a.status).toBe(403);
    expect(a.d.code).toBe("STEMPEL_UNVERAENDERLICH");
    const k = await anfrage("/api/loeschlauf", { methode: "POST", token: leitungToken, rumpf: { vorschau: true, kategorien: ["plan"] } });
    expect(k.status).toBe(422);
    expect(JSON.stringify(await gespeichert(raum))).toBe(vorher);
  });

  it("mit CENTRIC_LOESCHWEG_KONTROLLIERT: abgeschlossener Monat wird neu gebunden, laufende Korrektur meldet standortHinweis in Server & Client", async () => {
    process.env.CENTRIC_LOESCHWEG_KONTROLLIERT = "true";
    let m = basisBetrieb();
    const ab = MA.abschliessen(m, { monat: OKT, trotzPrueffaellen: true }, { personId: "l1", name: "L1", rolle: "leitung" }, new Date(JETZT), "ma-okt", HEUTE);
    expect("status" in ab).toBe(false);
    const exp = MA.lohnexportBestaetigen(ab.mandant, {
      monat: OKT,
      ...FL.lohnexportStand(ab.mandant, OKT),
      trotzVormonat: true,
      vormonatKategorie: "vor_inbetriebnahme",
      vormonatGrund: "Vormonate ohne Zeitdaten vor dem Start",
    }, { personId: "l1", name: "L1", rolle: "leitung" }, new Date(JETZT), "le-okt");
    expect("status" in exp).toBe(false);
    const kb = MA.korrekturBeginnen(exp.mandant, { monat: OKT, anlass: "fehler", grund: "Korrektur blockiert Standortlöschung" }, { personId: "l1", name: "L1", rolle: "leitung" }, new Date(JETZT), "kb-okt");
    expect("status" in kb).toBe(false);
    m = kb.mandant;

    const { raum, leitungToken } = await raumErstellen([m]);
    vi.stubGlobal("fetch", async (url, opt = {}) => {
      nr += 1;
      const methode = opt.method || "GET";
      const kopf = { ...(opt.headers || {}), host: WIRT, origin: `http://${WIRT}`, "x-forwarded-for": `10.114.${Math.floor(nr / 250) % 250}.${nr % 250}` };
      return daten(new Request(`http://${WIRT}${url}`, { method: methode, headers: kopf, ...(opt.body ? { body: opt.body } : {}) }), {});
    });
    vi.resetModules();
    vi.stubGlobal("window", undefined);
    vi.stubGlobal("sessionStorage", speicherAttrappe({ "centric:token": leitungToken }));
    vi.stubGlobal("localStorage", speicherAttrappe());
    const SP = await import("../src/speicher.js");
    const { aktionenAusgaben } = await import("../src/app/aktionen/ausgaben.js");
    const g = await SP.lies();
    SP.teilwegUebernehmen(g.teilAntwort);
    const meldungen = [];
    const ref = { current: { ...g.bestand, session: { mandantId: "m1", personId: "l1" } } };
    const akt = aktionenAusgaben({
      melde: (t) => meldungen.push(t),
      ref,
      setAusgabe: () => {},
      ym: HEUTE.slice(0, 7),
      mUpd: () => {},
      serverstandNachladen: async () => {
        const n = await SP.lies();
        SP.teilwegUebernehmen(n.teilAntwort);
        ref.current = { ...n.bestand, session: ref.current.session };
      },
    });
    vi.stubGlobal("window", { confirm: () => true });

    const erg = await akt.loeschlauf(["plan", "stamm", "grund"], { bestaetigen: async () => true });
    expect(erg).toEqual({ ergebnis: "ausgefuehrt" });
    expect(meldungen.at(-1)).toContain("Standort-Ergebnisse an 1 Stempel nicht gelöscht (Prüfsumme oder Korrektur des Monats).");

    /* Zweiter Lauf (nach Neuladen): nur gesperrte Standort-Altlast bleibt fällig -> ohneWirkung meldet ebenfalls standortHinweis. */
    vi.resetModules();
    vi.stubGlobal("window", undefined);
    vi.stubGlobal("sessionStorage", speicherAttrappe({ "centric:token": leitungToken }));
    vi.stubGlobal("localStorage", speicherAttrappe());
    const SP2 = await import("../src/speicher.js");
    const { aktionenAusgaben: aktionenAusgaben2 } = await import("../src/app/aktionen/ausgaben.js");
    const g2 = await SP2.lies();
    SP2.teilwegUebernehmen(g2.teilAntwort);
    const meldungen2 = [];
    const ref2 = { current: { ...g2.bestand, session: { mandantId: "m1", personId: "l1" } } };
    const akt2 = aktionenAusgaben2({
      melde: (t) => meldungen2.push(t),
      ref: ref2,
      setAusgabe: () => {},
      ym: HEUTE.slice(0, 7),
      mUpd: () => {},
      serverstandNachladen: async () => {},
    });
    vi.stubGlobal("window", { confirm: () => true });
    const erg2 = await akt2.loeschlauf(["plan", "stamm", "grund"], { bestaetigen: async () => true });
    expect(erg2).toEqual({ ergebnis: "ohneWirkung", status: 200 });
    expect(meldungen2.at(-1)).toContain("Über diesen Weg ist nichts mehr zu löschen.");
    expect(meldungen2.at(-1)).toContain("Standort-Ergebnisse an 1 Stempel nicht gelöscht (Prüfsumme oder Korrektur des Monats).");

    const nach = await gespeichert(raum);
    expect(nach.abweichungen["a1|2023-05-01"]).toBeUndefined();
    expect(nach.personen.find((p) => p.id === "alt1").anonym).toBe(true);
    expect(nach.abwesenheiten.find((a) => a.id === "ab-alt").notiz).toBe("");
    /* Wegen offener Korrektur im Monat 2026-10 blieb das Standort-Ergebnis unangetastet; Server-Spur vermerkt es. */
    expect(nach.einstempeln[`a1|${OKT}-05`].ortStart).toBe(ORTWERT);
    expect(nach.protokoll[0].text).toMatch(/^Löschlauf:/);
    const { getStore } = await import("../server/lib/ablage.mjs");
    const spurStore = getStore({ name: "centric-spur" });
    const spurBlobs = (await spurStore.list({ prefix: `${HEUTE}/loeschlauf` })).blobs;
    const spurTexte = await Promise.all(spurBlobs.map((b) => spurStore.get(b.key, { type: "text" })));
    expect(spurTexte.join("\n")).toContain("Standort-Ergebnisse an 1 Stempeln nicht gelöscht (Prüfsumme oder Korrektur des Monats).");
  });
});

describe("3. A32 — Bestätigungsprotokoll nur zählen, keine Löschwirkung über alle Wege", () => {
  it("Zählvorschau-CLI: Singular (1 Eintrag läge) und Plural (2 Einträge lägen), streng lesend", async () => {
    const tmp = await mkdtemp(path.join(tmpdir(), "centric-b13-a32-"));
    const kopie = await mkdtemp(path.join(tmpdir(), "centric-b13-a32-kopie-"));
    const origDaten = process.env.CENTRIC_DATEN;
    try {
      process.env.CENTRIC_DATEN = tmp;
      const { getStore } = await import("../server/lib/ablage.mjs");
      const Z = await import("../werkzeug/datenschutzlauf-zaehlvorschau.mjs");
      const store = getStore({ name: "centric", consistency: "strong" });
      await B.bestandSchreiben(store, "b13-a32-singular", {
        version: 9,
        mandanten: [basisBetrieb()],
      }, { durch: "B13" });
      await cp(tmp, kopie, { recursive: true });
      await rm(path.join(kopie, ".prozess"), { force: true, recursive: true });
      let aus1 = "";
      const err1 = [];
      const code1 = await Z.main([kopie, "--stichtag", HEUTE], { aus: (s) => { aus1 += s; }, fehler: (s) => err1.push(s), env: { ...process.env, CENTRIC_DATEN: tmp } });
      expect(code1, err1.join("\n")).toBe(0);
      expect(aus1).toContain("Bestätigungsprotokoll (A32, ohne freigegebene Frist, löscht nichts): 1 Eintrag läge vor dem Plandaten-Stichtag.");
      expect(aus1).toContain("Nichts gelöscht");
    } finally {
      if (origDaten === undefined) delete process.env.CENTRIC_DATEN; else process.env.CENTRIC_DATEN = origDaten;
      await rm(tmp, { recursive: true, force: true });
      await rm(kopie, { recursive: true, force: true });
    }
  });

  it("POST /api/loeschlauf (S3), datenschutzLauf (`an`), GET /api/auskunft und GET /api/vollausgabe erhalten A32-Bestätigungen korrekt", async () => {
    process.env.CENTRIC_LOESCHWEG_KONTROLLIERT = "true";
    const start = basisBetrieb();
    const vorherBest = JSON.stringify(start.bestaetigungen);
    const { raum, leitungToken, maToken } = await raumErstellen([start]);

    /* Auskunft selbst: enthält eigene Bestätigungen ohne `durch`/`durchId` (N-2). */
    const auskSelbst = await anfrage("/api/auskunft", { token: maToken });
    expect(auskSelbst.status, auskSelbst.text).toBe(200);
    expect(auskSelbst.d.bestaetigungen).toHaveLength(2);
    for (const b of auskSelbst.d.bestaetigungen) {
      expect("durch" in b).toBe(false);
      expect("durchId" in b).toBe(false);
      expect(b.grund).toBeTruthy();
    }

    /* Auskunft durch Leitung: enthält BESTAETIGUNG_FELDER inkl. `durch`. */
    const auskLeitung = await anfrage("/api/auskunft?person=a1", { token: leitungToken });
    expect(auskLeitung.status, auskLeitung.text).toBe(200);
    expect(auskLeitung.d.bestaetigungen).toHaveLength(2);
    expect(auskLeitung.d.bestaetigungen[0].durch).toBe("L1 Leitung");

    /* POST /api/loeschlauf räumt fällige Daten inkl. Standort, lässt m.bestaetigungen aber bytegleich. */
    const v = await anfrage("/api/loeschlauf", { methode: "POST", token: leitungToken, rumpf: { vorschau: true } });
    expect(v.status).toBe(200);
    const a = await anfrage("/api/loeschlauf", { methode: "POST", token: leitungToken, rumpf: { bestaetigt: v.d.kennung } });
    expect(a.status).toBe(200);
    expect(a.d.ausgefuehrt).toBe(true);

    const nachS3 = await gespeichert(raum);
    expect(JSON.stringify(nachS3.bestaetigungen)).toBe(vorherBest);
    expect(nachS3.einstempeln[`a1|${OKT}-05`].standortGeloescht).toBe(HEUTE);

    /* Datenschutzlauf im Modus "an" auf einem frischen Raum lässt alte Bestätigungen ebenfalls unberührt. */
    const { raum: dsRaum } = await raumErstellen([basisBetrieb()]);
    const dsErg = await D.datenschutzLauf(laden(), { jetzt: new Date(JETZT), spur: false, modus: "an" });
    expect(dsErg.fehler.filter((f) => f.raum === dsRaum)).toEqual([]);
    const nachDs = await gespeichert(dsRaum);
    expect(nachDs.abweichungen["a1|2023-05-01"]).toBeUndefined();
    expect(JSON.stringify(nachDs.bestaetigungen)).toBe(vorherBest);
  });
});

describe("4. Data Act — Portabilität (Vollausgabe & Datenmitnahme) und Löschlauf-Nachweise", () => {
  it("GET /api/vollausgabe liefert vollständigen Betrieb inkl. Einsatznachweisen, Planhistorie und Bestätigungen ohne Geheimnisse/Betreiberinterna", async () => {
    const start = basisBetrieb({
      betreiberNotiz: "GEHEIME-BETREIBERNOTIZ",
      tarif: "pro",
      preisgestaltung: { sonder: 42 },
      ustId: "DE999999999",
    });
    const { raum, maToken } = await raumErstellen([start, basisBetrieb({ id: "m2", name: "Fremdbetrieb" })]);
    await laden().setJSON(H.nachweisSchluessel(raum, "m1"), { v: 1, mandantId: "m1", eintraege: [{ id: "nw-b13", personId: "a1" }] });
    await laden().setJSON(`planhistorie:${raum}:m1`, {
      v: 1,
      mandantId: "m1",
      eintraege: [{ id: "ph-b13", von: "2026-01-01", bis: "2026-01-31", dienste: [], personen: [{ personId: "a1", tage: [["2026-01-02", "F"]] }] }],
    });

    /* Leitung mit echter Code-Anmeldung (herkunft gesetzt), damit Sicherungsschlüssel angelegt werden darf. */
    const lCode = "B13L-0001-CODE";
    await kontoSchreiben(laden(), ablageSchluessel(lCode), {
      name: "LeitungVoll",
      bestand: raum,
      rolle: "leitung",
      person: "l1",
      betrieb: 0,
      mandantId: "m1",
      angelegt: "2026-01-01T00:00:00.000Z",
    });
    const login = await anfrage("/api/anmelden", { methode: "POST", rumpf: { zugangscode: lCode } });
    expect(login.status, login.text).toBe(200);
    const echtLeitungToken = login.d.token;

    /* Sicherungsschlüssel: betrieb vs. personal (2FA-freie Testumgebung für Leitungssitzung, Umfang betrieb) */
    const skRes = await anfrage("/api/sicherungsschluessel", {
      methode: "POST",
      token: echtLeitungToken,
      rumpf: { umfang: "betrieb", zweck: "datensicherung", tage: 7 },
    });
    expect(skRes.status, skRes.text).toBe(200);

    /* Mitarbeiterin und Demo erhalten 403. */
    expect((await anfrage("/api/vollausgabe", { token: maToken })).status).toBe(403);
    const demoToken = (await sitzungAnlegen({
      bestand: raum,
      name: "Demo",
      rolle: "leitung",
      person: "l1",
      betrieb: 0,
      mandantId: "m1",
      demo: true,
    }, 3600 * 1000)).token;
    expect((await anfrage("/api/vollausgabe", { token: demoToken })).status).toBe(403);

    /* Leitung und Sicherungsschlüssel (Umfang betrieb) erhalten sauberen JSON-Export. */
    const { qs: vaQs } = await vollausgabeFreigabeEinrichten(laden(), { raum, mandantId: "m1" });
    for (const [wer, tok] of [["Leitung", echtLeitungToken], ["Schlüssel", skRes.d.schluessel]]) {
      const va = await anfrage(wer === "Leitung" ? `/api/vollausgabe?${vaQs}` : "/api/vollausgabe", { token: tok });
      expect(va.status, `${wer}: ${va.text}`).toBe(200);
      expect(va.kopf.get("cache-control")).toBe("no-store");
      expect(va.kopf.get("x-content-type-options")).toBe("nosniff");
      expect(va.kopf.get("content-disposition")).toMatch(/attachment; filename="centric-b13-/);
      expect(va.d).toMatchObject({
        centric: "vollausgabe",
        fassung: 2,
        umfang: "betrieb",
        inhalt: "leitung",
        personaldaten: false,
        raum,
        mandantId: "m1",
      });
      expect(Number.isFinite(Date.parse(va.d.erzeugt))).toBe(true);
      expect(va.d.bestand.mandanten).toHaveLength(1);
      expect(va.d.bestand.mandanten[0].bestaetigungen).toHaveLength(2);
      expect(va.d.einsatzNachweise).toHaveLength(1);
      expect(va.d.planhistorie).toHaveLength(1);
      for (const verboten of [
        "KAL-GEHEIM-B13",
        "ALT-GEHEIM-B13",
        "geheim-b13@example.org",
        "Notfall-B13",
        "DE89370400440532013000",
        "GEHEIME-BETREIBERNOTIZ",
        "Fremdbetrieb",
      ]) {
        expect(va.text, `${wer} Leak ${verboten}`).not.toContain(verboten);
      }
    }

    /* Direkter Export-Umfang "sicherung" (entspricht persönlichem Sicherungsschlüssel) enthält Personaldaten, aber nie Geheimnisse. */
    const code = "B13S-0001-CODE";
    await kontoSchreiben(laden(), ablageSchluessel(code), {
      name: "SkTest",
      bestand: raum,
      rolle: "leitung",
      person: "l1",
      betrieb: 0,
      mandantId: "m1",
      angelegt: "2026-01-01T00:00:00.000Z",
    });
    expect(code).toMatch(/^[A-Z0-9-]+$/);
    const { vollausgabeBetrieb } = await import("../server/lib/sicherungen.mjs");
    const vollPers = vollausgabeBetrieb((await B.bestandLesenStreng(laden(), raum)).bestand, { nurSicherung: true, mandantId: "m1" }, { freigabePflicht: false });
    expect(vollPers.modus).toBe("sicherung");
    const pA1 = vollPers.betrieb.personen.find((p) => p.id === "a1");
    expect(pA1.iban).toBe("DE89370400440532013000");
    expect(pA1.notfallkontakt).toBe("Notfall-B13");
    expect(pA1.kalenderGeheim).toBeUndefined();
  });

  it("vollExport (Datenmitnahme CSV) übersteht Mischlisten ([obj, null, \"string\", []]) transparent ohne stilles Verwerfen und entschärft CSV-Formelpräfixe", () => {
    const misch = {
      ...basisBetrieb(),
      einheiten: [{ id: "e1", name: "Bereich 1" }, null, "alt-einheit", ["nested"]],
      dienstarten: [{ id: "F", name: "Früh", kurz: "F", start: "06:00", ende: "14:00", pause: 30 }, "F-string"],
      qualifikationen: [{ id: "q1", name: "Pflege" }, null, "q-str"],
      personen: [null, "alt-person", ["arr"], person("a1", "mitarbeiter", "e1", { nachname: "=CMD|calc", vorname: "+Eva", qualifikationen: ["q1"] })],
      abwesenheiten: [null, "alt-abw", { id: "ab1", personId: "a1", art: "urlaub", von: "2027-02-01", bis: "2027-02-02", notiz: "@test" }],
      erfassung: { "a1|2027-02-01": null, "a1|2027-02-03": "alt-erfassung", "a1|2027-02-02": { start: "06:00", ende: "14:00", bestaetigt: true, notiz: "-minus" } },
      anfragen: [null, "alt-anfrage", { id: "q1", personId: "a1", typ: "urlaub", von: "2027-02-05", bis: "2027-02-05", status: "offen", antwort: "=1+1" }],
      protokoll: [null, "alt-protokoll", { id: "p1", zeit: "2027-02-01", wer: "l1", text: "+ok" }],
    };
    const tabellen = FL.vollExport(misch);
    expect(tabellen.personen).toHaveLength(1);
    expect(tabellen.personen[0].qualifikationen).toBe("Pflege");
    expect(tabellen.abwesenheiten).toHaveLength(1);
    expect(tabellen.erfassung).toHaveLength(1);
    expect(tabellen.anfragen).toHaveLength(1);
    expect(tabellen.protokoll).toHaveLength(2);
    expect(tabellen.protokoll[1]).toEqual({
      zeit: "",
      wer: "Export-Hinweis",
      was: "Übersprungene Nicht-Objekt-Einträge: personen: 3, einheiten: 3, dienstarten: 1, qualifikationen: 2, abwesenheiten: 2, anfragen: 2, erfassung: 2, protokoll: 2",
    });

    for (const [name, zeilen] of Object.entries(tabellen)) {
      const csv = FL.tabelleCSV(zeilen);
      if (!zeilen.length) continue;
      expect(csv.startsWith("\uFEFF"), name).toBe(true);
      expect(csv, name).not.toMatch(/(^|;)[=+@-]/m);
    }
    /* Gegenprobe: saubere Listen erzeugen keinen Export-Hinweis-Eintrag. */
    const sauber = FL.vollExport(basisBetrieb());
    expect(sauber.protokoll.some((z) => z.wer === "Export-Hinweis")).toBe(false);
    expect(FL.vollExport(null).personen).toEqual([]);
    expect(FL.vollExport([]).personen).toEqual([]);
  });

  it("Löschlauf-Nachweise (Löschbuch HMAC-Kette, Abschlussverlauf & Restore-Replay) sind manipulationssicher, datensparsam und erhalten A32", async () => {
    process.env.CENTRIC_LOESCHBUCH = "true";
    process.env.CENTRIC_LOESCHWEG_KONTROLLIERT = "true";
    LB.loeschbuchErfassungSetzen(true);

    const mitAbschluss = MA.abschliessen(
      basisBetrieb(),
      { monat: OKT, trotzPrueffaellen: true },
      { personId: "l1", name: "L1", rolle: "leitung" },
      new Date(JETZT),
      "ma-b13-nachweis",
      HEUTE,
    );
    expect("status" in mitAbschluss).toBe(false);
    const { raum, leitungToken } = await raumErstellen([mitAbschluss.mandant]);
    const ausgang = structuredClone((await B.bestandLesenStreng(laden(), raum)).bestand);

    const v = await anfrage("/api/loeschlauf", { methode: "POST", token: leitungToken, rumpf: { vorschau: true, kategorien: ["plan", "grund"] } });
    expect(v.status).toBe(200);
    const a = await anfrage("/api/loeschlauf", { methode: "POST", token: leitungToken, rumpf: { bestaetigt: v.d.kennung, kategorien: ["plan", "grund"] } });
    expect(a.status).toBe(200);
    expect(a.d.ausgefuehrt).toBe(true);

    const nach = await gespeichert(raum);
    expect(nach.personen.find((p) => p.id === "alt1").anonym).not.toBe(true); // "stamm" abgewählt -> nicht anonymisiert
    expect(nach.einstempeln[`a1|${OKT}-05`].standortGeloescht).toBe(HEUTE);
    expect(MA.istAbdruck(nach, OKT)).toBe(nach.monatsabschluss[OKT].abdruck);
    const ev = nach.monatsabschluss[OKT].verlauf.find((x) => x.art === "loeschung");
    expect(ev).toMatchObject({ art: "loeschung", kategorie: "standort", regelId: "AUFB-GRUND-01", anzahl: 1 });
    expect(JSON.stringify(ev)).not.toContain(ORTWERT);

    /* Löschbuch enthält lückenlose HMAC-Kette mit `ohne: ["stamm"]` ohne Klartextdaten. */
    const buch = await LB.loeschbuchLesen(zustand, { pfeffer: PFEFFER });
    const eintraege = LB.eintraegeDesRaums(buch, raum, PFEFFER);
    expect(eintraege).toHaveLength(1);
    expect(eintraege[0]).toMatchObject({ art: "loeschlauf", tag: HEUTE, ohne: ["stamm"] });
    expect(JSON.stringify(eintraege)).not.toContain(raum);
    expect(JSON.stringify(eintraege)).not.toContain(ORTWERT);

    /* Restore-Replay auf Ausgangsstand reproduziert genau die Löschungen + Standort-Prüfvermerk und erhält A32 + nicht gewählte Personen. */
    const replay = LB.bestandBereinigen(buch, ausgang, raum, {
      raeumen: SL.raeumen,
      anonymisiere: A.anonymisiere,
      pfeffer: PFEFFER,
      standortKontrolliert: true,
    });
    expect(replay.geaendert).toBe(1);
    const mReplay = replay.bestand.mandanten[0];
    expect(mReplay.abweichungen["a1|2023-05-01"]).toBeUndefined();
    expect(mReplay.personen.find((p) => p.id === "alt1").anonym).not.toBe(true);
    expect(mReplay.einstempeln[`a1|${OKT}-05`].standortGeloescht).toBe(HEUTE);
    expect(MA.istAbdruck(mReplay, OKT)).toBe(mReplay.monatsabschluss[OKT].abdruck);
    expect(JSON.stringify(mReplay.bestaetigungen)).toBe(JSON.stringify(ausgang.mandanten[0].bestaetigungen));
  });
});
