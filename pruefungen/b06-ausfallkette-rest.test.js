/* ==========================================================================
   B-06 Rest — Gezielte Regressionstests für Ausfallkette-Härtung

   Prüft geschlossene Edge-Cases und Negativfälle gegen die echte Datei-Ablage:
   1. Runde 2+ Live-Nachprüfung (`rundeAusfuehren`): überspringt in anderen Ketten
      angefragte Personen, offene Krankmeldungen (RB-5), versetzte Personen,
      Eigendienst am selben Tag und Ruhezeitkonflikte (`folgeHinderung`).
   2. Live-Nachprüfung bei Zusage (`angebotZusagenInKette`): RB-5 offene
      Krankmeldung, Eigendienst-Sperre und Sitzungshärtung (demo/nurSicherung/
      intelligence/platzhalter -> 403).
   3. Pause -> Fortsetzen aus `ESKALIERT` (kein `KANDIDATEN_GEPRUEFT`-Deadlock)
      sowie sofortige Fälligkeit bei leerer Angebotsliste nach Pause.
   4. Neustart-/Konflikt-Härtung in `ausfallNachfassen`: Selbstheilung veralteter
      `ausfallwarte:*`, Claim-Freigabe bei `konflikt`/Ausnahme (kein Batch-Abbruch)
      und `409 konflikt` statt stillem Verlust bei fehlgeschlagenem `bestandSchreiben`.
   5. Paralleler Zustellfehler + Ablehnung: `absagenAktion` und `angebotAbsagenInKette`
      überschreiben ausstehenden `zustellung`-Auftrag nicht; `PAUSIERT` schreibt
      keinen `ausfallwarte:*`-Eintrag.
   6. `fehlt > 1` behält `besetztDurchListe` bei `BESETZT` und `C-13`-Rekonstruktion;
      unbekannter Weiterleitungsgrund & direkte Ablehnung schließen Altrunden-Angebote;
      ungültige Daten (`2026-02-31`), Frist-Deckel (`<= 10080`), fail-closed
      `sichtbareKetteFuerApi` ohne `imBereich` und `verlauf`-Eintrag bei `notfall_oeffnen`.
   ========================================================================== */
import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import {
  AUSFALLKETTE_ZUSTAENDE as Z,
  ausfallketteKonfig,
  erkenneUnterbesetzungen,
  sichtbareKetteFuerApi,
  ketteSteuern,
} from "../server/lib/ausfallkette.mjs";
import {
  ketteSchluessel,
  warteSchluessel,
  claimSchluessel,
  ketteStartenOderAktualisieren,
  ketteWeiterleiten,
  angebotZusagenInKette,
  angebotAbsagenInKette,
  ketteSteuernAktion,
  ausfallNachfassen,
} from "../server/lib/ausfallkette-takt.mjs";
import { absagenAktion, zusagenAktion, sitzungKannZusagen } from "../server/lib/einsatz-zusagen.mjs";
import { besetzung } from "../server/lib/engine/plan.mjs";

const DATUM = "2099-08-15";
const VOR_DATUM = "2099-08-14";
const JETZT = new Date("2099-08-10T08:00:00Z");

let tmpDir;
let laden;
let B;
let raumNr = 0;

const person = (id, einheitId = "e1", rolle = "mitarbeiter", extra = {}) => ({
  id,
  vorname: `Vor${id}`,
  nachname: `Nach${id}`,
  rolle,
  bereich: einheitId,
  qualifikationen: [],
  eintritt: "2020-01-01",
  zugehoerigkeit: [{ ab: "2020-01-01", einheitId }],
  ...extra,
});

const ZP = {
  zustellpruefungOk: true,
  zustellpruefungAm: "2099-08-01T09:00:00.000Z",
  zustellpruefungRef: "ZP-B06-01",
};

function basisBetrieb({
  personen,
  dienstarten,
  abweichungen = {},
  abwesenheiten = [],
  krankmeldungen = [],
  akKonfig = { an: true, freigabeRef: "FG-B06-01", ...ZP },
} = {}) {
  return {
    id: "m1",
    name: "B06 Testbetrieb",
    bundesland: "NW",
    standorte: [
      { id: "st1", name: "Nord", bundesland: "NW" },
      { id: "st2", name: "Süd", bundesland: "NW" },
    ],
    einheiten: [
      { id: "e1", name: "Station Nord", standortId: "st1", pool: false },
      { id: "e2", name: "Station Süd", standortId: "st2", pool: false },
    ],
    dienstarten: dienstarten || [
      { id: "F", name: "Früh", start: "06:00", ende: "14:00", mindest: { mo_do: 1, fr: 1, sa: 1, so: 1 } },
      { id: "S", name: "Spät", start: "14:00", ende: "22:00", mindest: { mo_do: 1, fr: 1, sa: 1, so: 1 } },
      { id: "N", name: "Nacht", start: "22:00", ende: "06:00", nacht: true },
    ],
    zyklus: { tage: ["-"] },
    anker: "2099-08-01",
    personen,
    abweichungen,
    abwesenheiten,
    krankmeldungen,
    erfassung: {},
    einstempeln: {},
    aenderungen: [],
    nachrichten: [],
    einspruenge: [],
    anfragen: [],
    freigaben: {},
    einstellungen: { ruhezeit: 11, maxFolge: 6, maxNachtFolge: 4, ...(akKonfig ? { ausfallkette: akKonfig } : {}) },
  };
}

async function neuerRaum(mandant) {
  const raum = `b06-ak-${++raumNr}`;
  await B.bestandSchreiben(laden(), raum, { version: 9, mandanten: [mandant] }, { durch: "Pruefung" });
  return raum;
}

const lies = (key) => laden().get(key, { type: "json" });
const MA = (raum, id, extra = {}) => ({ rolle: "mitarbeiter", person: id, bestand: raum, betrieb: 0, mandantId: "m1", ...extra });
const PL = (raum, id = "p1") => ({ rolle: "planer", person: id, bestand: raum, betrieb: 0, mandantId: "m1" });

beforeAll(async () => {
  tmpDir = await mkdtemp(path.join(tmpdir(), "centric-b06-ak-"));
  process.env.CENTRIC_DATEN = tmpDir;
  process.env.CENTRIC_ABLAGE = "dateien";
  process.env.CENTRIC_PFEFFER = "pfeffer-b06-ausfallkette-test-0123456789";
  const schutz = await import("../server/lib/schutz.mjs");
  for (const art of Object.keys(schutz.GRENZEN)) schutz.GRENZEN[art] = { ...schutz.GRENZEN[art], versuche: 100000 };
  const { getStore } = await import("../server/lib/ablage.mjs");
  laden = () => getStore({ name: "centric", consistency: "strong" });
  B = await import("../server/lib/bestand.mjs");
}, 60000);

afterAll(async () => {
  await rm(tmpDir, { recursive: true, force: true });
});

describe("B-06 Rest — Ausfallkette Edge-Cases, Recovery & Negativtests", () => {
  it("1. Runde 2+ überspringt doppelt geblockte, kranke (RB-5), versetzte, eigendienst- & ruhezeitgesperrte Kandidaten", async () => {
    const personen = [
      person("x1", "e1"),
      person("x2", "e1"),
      person("k1", "e1"), // Runde 1 Kette A -> sagt ab
      person("k2", "e1"), // In Kette B bereits offen angefragt
      person("k3", "e1"), // Bekommt offene Krankmeldung (RB-5) vor Runde 2
      person("k4", "e1"), // Wird nach e2 (anderer Standort) versetzt vor Runde 2
      person("k5", "e1"), // Bekommt Nachtdienst am Vortag vor Runde 2 (Ruhezeitbruch)
      person("k6", "e1"), // Bekommt eigenen Dienst S am DATUM vor Runde 2
      person("k7", "e1"), // Einziger sauberer Kandidat für Runde 2
      person("p1", "e1", "planer", { imSchichtdienst: false }),
    ];
    const m = basisBetrieb({
      personen,
      abweichungen: { [`x1|${DATUM}`]: "F", [`x2|${DATUM}`]: "S" },
      abwesenheiten: [
        { id: "ab1", personId: "x1", art: "krank", von: DATUM, bis: DATUM },
        { id: "ab2", personId: "x2", art: "krank", von: DATUM, bis: DATUM },
      ],
    });
    const raum = await neuerRaum(m);

    const ketteA = await ketteStartenOderAktualisieren({
      store: laden(), raum, mandantId: "m1", datum: DATUM, dienstId: "F", einheitId: "e1",
      ausloeser: "abwesenheit", ausfallPersonId: "x1", jetzt: JETZT, opt: { an: true },
    });
    expect(ketteA.kette.offeneAnfragen[0].personId).toBe("k1");

    // Kette B startet danach -> k1 geblockt -> fragt k2 an.
    const ketteB = await ketteStartenOderAktualisieren({
      store: laden(), raum, mandantId: "m1", datum: DATUM, dienstId: "S", einheitId: "e1",
      ausloeser: "abwesenheit", ausfallPersonId: "x2", jetzt: JETZT, opt: { an: true },
    });
    expect(ketteB.kette.offeneAnfragen[0].personId).toBe("k2");

    // Zwischen Runde 1 und Runde 2 fallen k3..k6 aus unterschiedlichen Gründen aus.
    const mit = await B.bestandLesen(laden(), raum);
    const m0 = mit.bestand.mandanten[0];
    const mGeaendert = {
      ...m0,
      krankmeldungen: [{ id: "km-k3", personId: "k3", von: DATUM, bis: DATUM, status: "eingegangen" }],
      personen: m0.personen.map((p) => (p.id === "k4"
        ? { ...p, bereich: "e2", zugehoerigkeit: [{ ab: "2020-01-01", einheitId: "e2" }] }
        : p)),
      abweichungen: {
        ...m0.abweichungen,
        [`k5|${VOR_DATUM}`]: "N",
        [`k6|${DATUM}`]: "S",
      },
    };
    await B.bestandSchreiben(laden(), raum, { ...mit.bestand, mandanten: [mGeaendert] }, { erwarteterStand: mit.stand, durch: "Pruefung" });

    // k1 sagt Kette A ab -> Runde 2 muss direkt bei k7 landen (k2..k6 übersprungen).
    const abs = await angebotAbsagenInKette({
      store: laden(), sitzung: MA(raum, "k1"), ketteId: ketteA.kette.id,
      anfrageId: ketteA.kette.offeneAnfragen[0].anfrageId, jetzt: JETZT, opt: { an: true },
    });
    expect(abs.status).toBe(200);

    const kANach = await lies(ketteSchluessel(raum, "m1", ketteA.kette.id));
    expect(kANach.status).toBe(Z.WARTET_ANTWORT);
    expect(kANach.offeneAnfragen).toHaveLength(1);
    expect(kANach.offeneAnfragen[0].personId).toBe("k7");
    expect(kANach.verlauf.some((e) => e.grund === "kandidat_nicht_mehr_geeignet")).toBe(true);
  });

  it("2. Live-Nachprüfung bei Zusage: RB-5 offene Krankmeldung, Eigendienst & Sitzungshärtung (403)", async () => {
    const personen = [
      person("x1", "e1"),
      person("k1", "e1"),
      person("k2", "e1"),
      person("k3", "e1"),
      person("p1", "e1", "planer", { imSchichtdienst: false }),
    ];
    const m = basisBetrieb({
      personen,
      abweichungen: { [`x1|${DATUM}`]: "F" },
      abwesenheiten: [{ id: "ab1", personId: "x1", art: "krank", von: DATUM, bis: DATUM }],
    });
    const raum = await neuerRaum(m);
    const start = await ketteStartenOderAktualisieren({
      store: laden(), raum, mandantId: "m1", datum: DATUM, dienstId: "F", einheitId: "e1",
      ausloeser: "abwesenheit", ausfallPersonId: "x1", jetzt: JETZT, opt: { an: true },
    });
    const oa1 = start.kette.offeneAnfragen[0];

    // Negative Sitzungen -> 403 fail-closed.
    for (const bad of [{ demo: true }, { nurSicherung: true }, { intelligence: true }, { platzhalter: true }, { person: "" }]) {
      const rz = await angebotZusagenInKette({
        store: laden(), sitzung: MA(raum, oa1.personId, bad), ketteId: start.kette.id, anfrageId: oa1.anfrageId, jetzt: JETZT, opt: { an: true },
      });
      expect(rz.status).toBe(403);
      const ra = await angebotAbsagenInKette({
        store: laden(), sitzung: MA(raum, oa1.personId, bad), ketteId: start.kette.id, anfrageId: oa1.anfrageId, jetzt: JETZT, opt: { an: true },
      });
      expect(ra.status).toBe(403);
    }

    // k1 reicht nach Anfrage eine offene Krankmeldung ein (RB-5) -> Zusage gesperrt, Weiterleitung an k2.
    const mit1 = await B.bestandLesen(laden(), raum);
    const m1 = mit1.bestand.mandanten[0];
    await B.bestandSchreiben(laden(), raum, {
      ...mit1.bestand,
      mandanten: [{ ...m1, krankmeldungen: [{ id: "km-k1", personId: oa1.personId, von: DATUM, bis: DATUM, status: "eingegangen" }] }],
    }, { erwarteterStand: mit1.stand, durch: "Pruefung" });

    const rKrank = await angebotZusagenInKette({
      store: laden(), sitzung: MA(raum, oa1.personId), ketteId: start.kette.id, anfrageId: oa1.anfrageId, jetzt: JETZT, opt: { an: true },
    });
    expect(rKrank.status).toBe(409);
    expect(rKrank.daten).toMatchObject({ ok: false, code: "befund-sperrt", regel: "abwesenheit_offen" });
    expect(rKrank.kette.offeneAnfragen[0].personId).toBe("k2");
    expect(JSON.stringify(rKrank).toLowerCase()).not.toContain("krank");
    const mNachKrank = (await B.bestandLesen(laden(), raum)).bestand.mandanten[0];
    expect(JSON.stringify(mNachKrank.anfragen).toLowerCase()).not.toContain("krank");
    expect(mNachKrank.anfragen.find((a) => a.id === oa1.anfrageId).antwort).toBe("Regelprüfung: abwesenheit_offen");

    // P3: sitzungKannZusagen / zusagenAktion / absagenAktion sperren platzhalter: true fail-closed.
    expect(sitzungKannZusagen(MA(raum, oa1.personId, { platzhalter: true }))).toBe(false);
    expect((await zusagenAktion({ store: laden(), sitzung: MA(raum, oa1.personId, { platzhalter: true }), rumpf: { anfrage: oa1.anfrageId }, jetzt: JETZT })).status).toBe(403);
    expect((await absagenAktion({ store: laden(), sitzung: MA(raum, oa1.personId, { platzhalter: true }), rumpf: { anfrage: oa1.anfrageId }, jetzt: JETZT })).status).toBe(403);

    // k2 wird zwischen Anfrage und Zusage auf Spät am DATUM eingeteilt -> Zusage gesperrt, Spät nicht überschrieben.
    const oa2 = rKrank.kette.offeneAnfragen[0];
    const mit2 = await B.bestandLesen(laden(), raum);
    const m2 = mit2.bestand.mandanten[0];
    await B.bestandSchreiben(laden(), raum, {
      ...mit2.bestand,
      mandanten: [{ ...m2, abweichungen: { ...m2.abweichungen, [`${oa2.personId}|${DATUM}`]: "S" } }],
    }, { erwarteterStand: mit2.stand, durch: "Pruefung" });

    const rEigen = await angebotZusagenInKette({
      store: laden(), sitzung: MA(raum, oa2.personId), ketteId: start.kette.id, anfrageId: oa2.anfrageId, jetzt: JETZT, opt: { an: true },
    });
    expect(rEigen.status).toBe(409);
    expect(rEigen.daten).toMatchObject({ ok: false, code: "befund-sperrt", regel: "bereits_eingeteilt" });
    expect(rEigen.kette.offeneAnfragen[0].personId).toBe("k3");
    const mNach = (await B.bestandLesen(laden(), raum)).bestand.mandanten[0];
    expect(mNach.abweichungen[`${oa2.personId}|${DATUM}`]).toBe("S");
  });

  it("3. Pause -> Fortsetzen aus ESKALIERT vermeidet Deadlock; leere Angebote triggern sofort", async () => {
    const mEsk = basisBetrieb({
      personen: [person("x1", "e1"), person("p1", "e1", "planer", { imSchichtdienst: false })],
      abweichungen: { [`x1|${DATUM}`]: "F" },
      abwesenheiten: [{ id: "ab1", personId: "x1", art: "krank", von: DATUM, bis: DATUM }],
    });
    const raumEsk = await neuerRaum(mEsk);
    const sEsk = await ketteStartenOderAktualisieren({
      store: laden(), raum: raumEsk, mandantId: "m1", datum: DATUM, dienstId: "F", einheitId: "e1",
      ausloeser: "abwesenheit", ausfallPersonId: "x1", jetzt: JETZT, opt: { an: true },
    });
    expect(sEsk.kette.status).toBe(Z.ESKALIERT);

    expect((await ketteSteuernAktion({ store: laden(), sitzung: PL(raumEsk), ketteId: sEsk.kette.id, aktion: "pause", jetzt: JETZT })).status).toBe(200);
    const resFort = await ketteSteuernAktion({ store: laden(), sitzung: PL(raumEsk), ketteId: sEsk.kette.id, aktion: "fortsetzen", jetzt: JETZT });
    expect(resFort.status).toBe(200);
    expect(resFort.kette.status).toBe(Z.ESKALIERT);

    // Pause in WARTET_ANTWORT, während Angebot extern abgelehnt wurde -> fortsetzen setzt faelligAt sofort auf jetzt.
    const mW = basisBetrieb({
      personen: [person("x1", "e1"), person("k1", "e1"), person("k2", "e1"), person("p1", "e1", "planer", { imSchichtdienst: false })],
      abweichungen: { [`x1|${DATUM}`]: "F" },
      abwesenheiten: [{ id: "ab1", personId: "x1", art: "krank", von: DATUM, bis: DATUM }],
    });
    const raumW = await neuerRaum(mW);
    const sW = await ketteStartenOderAktualisieren({
      store: laden(), raum: raumW, mandantId: "m1", datum: DATUM, dienstId: "F", einheitId: "e1",
      ausloeser: "abwesenheit", ausfallPersonId: "x1", jetzt: JETZT, opt: { an: true },
    });
    await ketteSteuernAktion({ store: laden(), sitzung: PL(raumW), ketteId: sW.kette.id, aktion: "pause", jetzt: JETZT });
    const mit = await B.bestandLesen(laden(), raumW);
    const m0 = mit.bestand.mandanten[0];
    await B.bestandSchreiben(laden(), raumW, {
      ...mit.bestand,
      mandanten: [{ ...m0, anfragen: m0.anfragen.map((a) => ({ ...a, status: "abgelehnt" })) }],
    }, { erwarteterStand: mit.stand, durch: "Pruefung" });

    const rFortW = await ketteSteuernAktion({ store: laden(), sitzung: PL(raumW), ketteId: sW.kette.id, aktion: "fortsetzen", jetzt: JETZT });
    expect(rFortW.status).toBe(200);
    const w = await lies(warteSchluessel(raumW, "m1", sW.kette.id));
    expect(w.faelligAt).toBe(JETZT.toISOString());
    expect(w.erwarteteVersion).toBe(rFortW.kette.version);
  });

  it("4. ausfallNachfassen: heilt veraltete ausfallwarte, gibt Claim bei Konflikt/Fehler frei und bricht Batch nicht ab", async () => {
    const personen = [person("x1", "e1"), person("k1", "e1"), person("k2", "e1"), person("p1", "e1", "planer", { imSchichtdienst: false })];
    const m = basisBetrieb({
      personen,
      abweichungen: { [`x1|${DATUM}`]: "F" },
      abwesenheiten: [{ id: "ab1", personId: "x1", art: "krank", von: DATUM, bis: DATUM }],
    });

    // 4a. Veralteter Warteauftrag (Crash nach Version-Bump) wird selbst geheilt und alter Claim gelöscht.
    const raumStale = await neuerRaum(m);
    const sStale = await ketteStartenOderAktualisieren({
      store: laden(), raum: raumStale, mandantId: "m1", datum: DATUM, dienstId: "F", einheitId: "e1",
      ausloeser: "abwesenheit", ausfallPersonId: "x1", jetzt: JETZT, opt: { an: true },
    });
    const neuVer = sStale.kette.version + 2;
    await laden().setJSON(ketteSchluessel(raumStale, "m1", sStale.kette.id), { ...sStale.kette, version: neuVer });
    await laden().setJSON(warteSchluessel(raumStale, "m1", sStale.kette.id), {
      raum: raumStale,
      mandantId: "m1",
      ketteId: sStale.kette.id,
      faelligAt: JETZT.toISOString(),
      erwarteteVersion: sStale.kette.version,
      grund: "frist",
    });
    await ausfallNachfassen(laden(), { jetzt: new Date(JETZT.getTime() + 1000), opt: { an: true } });
    const wHealed = await lies(warteSchluessel(raumStale, "m1", sStale.kette.id));
    expect(wHealed).toMatchObject({ erwarteteVersion: neuVer, faelligAt: sStale.kette.fristBis, grund: "frist" });
    expect(await lies(claimSchluessel(raumStale, "m1", sStale.kette.id, sStale.kette.version))).toBeNull();

    // 4a-2. Veraltete ausfallwarte:* bei ESKALIERT und KONFLIKT_MANUELL wird bereinigt (kein Endlos-Retry).
    for (const zielStatus of [Z.ESKALIERT, Z.KONFLIKT_MANUELL]) {
      const raumEnd = await neuerRaum(m);
      const sEnd = await ketteStartenOderAktualisieren({
        store: laden(), raum: raumEnd, mandantId: "m1", datum: DATUM, dienstId: "F", einheitId: "e1",
        ausloeser: "abwesenheit", ausfallPersonId: "x1", jetzt: JETZT, opt: { an: true },
      });
      const verNeu = sEnd.kette.version + 1;
      await laden().setJSON(ketteSchluessel(raumEnd, "m1", sEnd.kette.id), { ...sEnd.kette, status: zielStatus, version: verNeu });
      await laden().setJSON(warteSchluessel(raumEnd, "m1", sEnd.kette.id), {
        raum: raumEnd,
        mandantId: "m1",
        ketteId: sEnd.kette.id,
        faelligAt: JETZT.toISOString(),
        erwarteteVersion: sEnd.kette.version,
        grund: "frist",
      });
      await ausfallNachfassen(laden(), { jetzt: new Date(JETZT.getTime() + 1000), opt: { an: true } });
      expect(await lies(warteSchluessel(raumEnd, "m1", sEnd.kette.id)), zielStatus).toBeNull();
      expect(await lies(claimSchluessel(raumEnd, "m1", sEnd.kette.id, sEnd.kette.version)), zielStatus).toBeNull();
    }

    // 4b. Konflikt beim Schließen von Altrunden-Angeboten -> keine Doppelrunde, Claim frei, Warteauftrag erhalten.
    const raumKonfl = await neuerRaum(m);
    const sKonfl = await ketteStartenOderAktualisieren({
      store: laden(), raum: raumKonfl, mandantId: "m1", datum: DATUM, dienstId: "F", einheitId: "e1",
      ausloeser: "abwesenheit", ausfallPersonId: "x1", jetzt: JETZT, opt: { an: true },
    });
    const basisStore = laden();
    const konfliktStore = {
      get: (k, o) => basisStore.get(k, o),
      getMetadata: (k) => basisStore.getMetadata(k),
      getWithMetadata: async (k, o) => {
        const res = await basisStore.getWithMetadata(k, o);
        if (k.startsWith("kern:") && k.includes(raumKonfl) && res && res.metadata) {
          return { ...res, metadata: { ...res.metadata, stand: 0, epoche: "stale-epoche" } };
        }
        return res;
      },
      list: (o) => basisStore.list(o),
      delete: (k) => basisStore.delete(k),
      setJSONWennNeu: (k, v, o) => basisStore.setJSONWennNeu(k, v, o),
      setJSON: (k, v, o) => basisStore.setJSON(k, v, o),
    };
    const nachFrist = new Date(Date.parse(sKonfl.kette.fristBis) + 1000);
    // Direkter Abbruch bei echtem erwarteterStand-Konflikt -> sauberes 409 konflikt ohne Throw, Kette bleibt WARTET_ANTWORT.
    const rAbb = await ketteSteuernAktion({ store: konfliktStore, sitzung: PL(raumKonfl), ketteId: sKonfl.kette.id, aktion: "abbrechen", jetzt: JETZT });
    expect(rAbb.status).toBe(409);
    expect(rAbb.daten.code).toBe("konflikt");
    expect((await lies(ketteSchluessel(raumKonfl, "m1", sKonfl.kette.id))).status).toBe(Z.WARTET_ANTWORT);
    // Auch ketteWeiterleiten liefert bei echtem Schreibkonflikt sauber konflikt: true (ohne Doppelrunde).
    const rKWeiter = await ketteWeiterleiten({
      store: konfliktStore, raum: raumKonfl, mandantId: "m1", ketteId: sKonfl.kette.id,
      grund: "frist", jetzt: nachFrist, opt: { an: true },
    });
    expect(rKWeiter).toMatchObject({ uebersprungen: true, konflikt: true });
    expect((await lies(ketteSchluessel(raumKonfl, "m1", sKonfl.kette.id))).runden).toHaveLength(1);

    // Ausnahme während ausfallNachfassen auf Raum 1 darf Raum 2 nicht blockieren und muss Claim freigeben.
    const raumOk = await neuerRaum(m);
    const sOk = await ketteStartenOderAktualisieren({
      store: laden(), raum: raumOk, mandantId: "m1", datum: DATUM, dienstId: "F", einheitId: "e1",
      ausloeser: "abwesenheit", ausfallPersonId: "x1", jetzt: JETZT, opt: { an: true },
    });
    const flakeyStore = {
      get: (k, o) => basisStore.get(k, o),
      getMetadata: (k) => basisStore.getMetadata(k),
      getWithMetadata: (k, o) => basisStore.getWithMetadata(k, o),
      list: async (o) => {
        const res = await basisStore.list(o);
        const blobs = Array.isArray(res) ? res : (res && res.blobs) || [];
        const keys = blobs.map((b) => (typeof b === "string" ? b : b.key));
        if (o && o.prefix === "ausfallwarte:") {
          return keys.filter((k) => k.includes(raumKonfl) || k.includes(raumOk));
        }
        return res;
      },
      delete: (k) => basisStore.delete(k),
      setJSONWennNeu: (k, v, o) => basisStore.setJSONWennNeu(k, v, o),
      setJSON: async (k, v, o) => {
        if (k.startsWith("ausfallkette:") && k.includes(raumKonfl)) throw new Error("transiente ablage");
        return basisStore.setJSON(k, v, o);
      },
    };
    const rBatch = await ausfallNachfassen(flakeyStore, { jetzt: new Date(Math.max(nachFrist.getTime(), Date.parse(sOk.kette.fristBis) + 1000)), opt: { an: true } });
    expect(rBatch.bearbeitet).toBeGreaterThanOrEqual(1);
    expect((await lies(ketteSchluessel(raumOk, "m1", sOk.kette.id))).runden).toHaveLength(2);
    // Konflikt-Raum hat keinen hängenden Claim und keinen unberechtigten Rundenwechsel.
    expect((await lies(ketteSchluessel(raumKonfl, "m1", sKonfl.kette.id))).runden).toHaveLength(1);
    expect(await lies(warteSchluessel(raumKonfl, "m1", sKonfl.kette.id))).not.toBeNull();
  });

  it("5. Paralleler Zustellfehler bleibt bei Ablehnung erhalten; PAUSIERT schreibt keinen Warteauftrag", async () => {
    const personen = [
      person("x1", "e1"),
      person("k1", "e1"),
      person("k2", "e1"),
      person("k3", "e1"),
      person("p1", "e1", "planer", { imSchichtdienst: false }),
    ];
    const m = basisBetrieb({
      personen,
      abweichungen: { [`x1|${DATUM}`]: "F" },
      abwesenheiten: [{ id: "ab1", personId: "x1", art: "krank", von: DATUM, bis: DATUM }],
      akKonfig: { an: true, freigabeRef: "FG-B06-NP", ...ZP, notfallParallel: true, notfallParallelMax: 3 },
    });
    const raum = await neuerRaum(m);
    let idx = 0;
    let fehlId = null;
    const start = await ketteStartenOderAktualisieren({
      store: laden(), raum, mandantId: "m1", datum: DATUM, dienstId: "F", einheitId: "e1",
      ausloeser: "abwesenheit", ausfallPersonId: "x1", jetzt: JETZT,
      opt: {
        an: true,
        notfallParallel: true,
        sendePush: async (p) => {
          idx++;
          if (idx === 1) {
            fehlId = p.anfrageId;
            return { ok: false, endgueltig: true, fehler: "keinWeg" };
          }
          return { ok: true };
        },
      },
    });
    const rest = start.kette.offeneAnfragen.filter((oa) => oa.anfrageId !== fehlId);
    expect(rest).toHaveLength(2);

    // rest[0] lehnt via absagenAktion ab, während zustellung für fehlId noch ansteht.
    const rAbs = await absagenAktion({
      store: laden(), sitzung: MA(raum, rest[0].personId), rumpf: { anfrage: rest[0].anfrageId },
      jetzt: new Date(JETZT.getTime() + 1000), ausfallAn: true,
    });
    expect(rAbs.status).toBe(200);
    const wVor = await lies(warteSchluessel(raum, "m1", start.kette.id));
    expect(wVor.grund).toBe("zustellung");
    expect(wVor.anfrageId).toBe(fehlId);

    // Nachfassen schließt fehlId ("Nicht zustellbar"), hält rest[0] abgelehnt und nur rest[1] offen.
    await ausfallNachfassen(laden(), { jetzt: new Date(JETZT.getTime() + 2000), opt: { an: true } });
    const kNach = await lies(ketteSchluessel(raum, "m1", start.kette.id));
    expect(kNach.offeneAnfragen.map((oa) => oa.anfrageId)).toEqual([rest[1].anfrageId]);
    const mNach = (await B.bestandLesen(laden(), raum)).bestand.mandanten[0];
    expect(mNach.anfragen.find((a) => a.id === fehlId)).toMatchObject({ status: "abgelehnt", antwort: "Nicht zustellbar" });
    expect(mNach.anfragen.find((a) => a.id === rest[0].anfrageId).status).toBe("abgelehnt");
    expect(mNach.anfragen.find((a) => a.id === rest[1].anfrageId).status).toBe("offen");

    // PAUSIERT -> angebotAbsagenInKette schreibt keinen neuen ausfallwarte:*.
    await ketteSteuernAktion({ store: laden(), sitzung: PL(raum), ketteId: start.kette.id, aktion: "pause", jetzt: JETZT });
    const rAbsPause = await angebotAbsagenInKette({
      store: laden(), sitzung: MA(raum, rest[1].personId), ketteId: start.kette.id,
      anfrageId: rest[1].anfrageId, jetzt: JETZT, opt: { an: true, sofortWeiterleiten: false },
    });
    expect(rAbsPause.status).toBe(200);
    expect(await lies(warteSchluessel(raum, "m1", start.kette.id))).toBeNull();

    // P2: angebotAbsagenInKette mit Standard sofortWeiterleiten überschreibt laufenden zustellung-Auftrag NICHT.
    const raumZust = await neuerRaum(m);
    let zIdx = 0;
    let fehlZustId = null;
    const sZust = await ketteStartenOderAktualisieren({
      store: laden(), raum: raumZust, mandantId: "m1", datum: DATUM, dienstId: "F", einheitId: "e1",
      ausloeser: "abwesenheit", ausfallPersonId: "x1", jetzt: JETZT,
      opt: {
        an: true,
        notfallParallel: true,
        sendePush: async (p) => {
          zIdx++;
          if (zIdx === 1) {
            fehlZustId = p.anfrageId;
            return { ok: false, endgueltig: true, fehler: "keinWeg" };
          }
          return { ok: true };
        },
      },
    });
    const restZust = sZust.kette.offeneAnfragen.filter((oa) => oa.anfrageId !== fehlZustId);
    const rAbsSofort = await angebotAbsagenInKette({
      store: laden(), sitzung: MA(raumZust, restZust[0].personId), ketteId: sZust.kette.id,
      anfrageId: restZust[0].anfrageId, jetzt: new Date(JETZT.getTime() + 1000), opt: { an: true },
    });
    expect(rAbsSofort.status).toBe(200);
    expect(rAbsSofort.zustellungLaeuft).toBe(true);
    const wZust = await lies(warteSchluessel(raumZust, "m1", sZust.kette.id));
    expect(wZust).toMatchObject({ grund: "zustellung", anfrageId: fehlZustId });
    await ausfallNachfassen(laden(), { jetzt: new Date(JETZT.getTime() + 2000), opt: { an: true } });
    const kZustNach = await lies(ketteSchluessel(raumZust, "m1", sZust.kette.id));
    expect(kZustNach.offeneAnfragen.map((oa) => oa.anfrageId)).toEqual([restZust[1].anfrageId]);
    const mZustNach = (await B.bestandLesen(laden(), raumZust)).bestand.mandanten[0];
    expect(mZustNach.anfragen.find((a) => a.id === fehlZustId)).toMatchObject({ status: "abgelehnt", antwort: "Nicht zustellbar" });
    expect(mZustNach.anfragen.find((a) => a.id === restZust[0].anfrageId).status).toBe("abgelehnt");
    expect(mZustNach.anfragen.find((a) => a.id === restZust[1].anfrageId).status).toBe("offen");
  });

  it("6. fehlt > 1 besetztDurchListe, unbekannter Grund, ungültiges Datum, Frist-Cap, Unit-Fail-Closed & Verlauf", async () => {
    const personen = [
      person("x1", "e1"),
      person("x2", "e1"),
      person("k1", "e1"),
      person("k2", "e1"),
      person("k3", "e1"),
      person("p1", "e1", "planer", { imSchichtdienst: false }),
    ];
    const m = basisBetrieb({
      personen,
      dienstarten: [{ id: "F", name: "Früh", start: "06:00", ende: "14:00", mindest: { mo_do: 2, fr: 2, sa: 2, so: 2 } }],
      abweichungen: { [`x1|${DATUM}`]: "F", [`x2|${DATUM}`]: "F" },
      abwesenheiten: [
        { id: "ab1", personId: "x1", art: "krank", von: DATUM, bis: DATUM },
        { id: "ab2", personId: "x2", art: "krank", von: DATUM, bis: DATUM },
      ],
      akKonfig: { an: true, freigabeRef: "FG-B06-M", ...ZP, notfallParallel: true, notfallParallelMax: 3 },
    });
    const raum = await neuerRaum(m);
    const start = await ketteStartenOderAktualisieren({
      store: laden(), raum, mandantId: "m1", datum: DATUM, dienstId: "F", einheitId: "e1",
      ausloeser: "abwesenheit", ausfallPersonId: "x1", jetzt: JETZT, opt: { an: true, notfallParallel: true },
    });
    const [oa1, oa2] = start.kette.offeneAnfragen;
    const z1 = await angebotZusagenInKette({
      store: laden(), sitzung: MA(raum, oa1.personId), ketteId: start.kette.id, anfrageId: oa1.anfrageId, jetzt: JETZT, opt: { an: true },
    });
    expect(z1.status).toBe(200);
    const z2 = await angebotZusagenInKette({
      store: laden(), sitzung: MA(raum, oa2.personId), ketteId: start.kette.id, anfrageId: oa2.anfrageId, jetzt: JETZT, opt: { an: true },
    });
    expect(z2.status).toBe(200);
    expect(z2.kette.status).toBe(Z.BESETZT);
    expect(z2.kette.besetztDurchListe).toEqual([oa1.personId, oa2.personId]);
    const mZu = (await B.bestandLesen(laden(), raum)).bestand.mandanten[0];
    expect(besetzung(mZu, DATUM).F.diff).toBe(0);

    // Direkte Weiterleitung mit unbekanntem Grund schließt offene Altrunden-Angebote vor Runde 2.
    const raumG = await neuerRaum(basisBetrieb({
      personen: [person("x1", "e1"), person("k1", "e1"), person("k2", "e1"), person("p1", "e1", "planer", { imSchichtdienst: false })],
      abweichungen: { [`x1|${DATUM}`]: "F" },
      abwesenheiten: [{ id: "ab1", personId: "x1", art: "krank", von: DATUM, bis: DATUM }],
    }));
    const sG = await ketteStartenOderAktualisieren({
      store: laden(), raum: raumG, mandantId: "m1", datum: DATUM, dienstId: "F", einheitId: "e1",
      ausloeser: "abwesenheit", ausfallPersonId: "x1", jetzt: JETZT, opt: { an: true },
    });
    const altAnfId = sG.kette.offeneAnfragen[0].anfrageId;
    const wG = await ketteWeiterleiten({
      store: laden(), raum: raumG, mandantId: "m1", ketteId: sG.kette.id,
      grund: "konflikt", jetzt: new Date(JETZT.getTime() + 1000), opt: { an: true },
    });
    expect(wG.kette.runden).toHaveLength(2);
    const mG = (await B.bestandLesen(laden(), raumG)).bestand.mandanten[0];
    expect(mG.anfragen.find((a) => a.id === altAnfId).status).toBe("abgelehnt");

    // Ungültige Kalendertage & Frist-Cap (<= 10080).
    expect(erkenneUnterbesetzungen(m, { heute: "2026-02-31", tage: 3 })).toEqual([]);
    expect(await ketteStartenOderAktualisieren({
      store: laden(), raum: raumG, mandantId: "m1", datum: "2026-02-31", dienstId: "F",
      ausloeser: "abwesenheit", jetzt: JETZT, opt: { an: true },
    })).toBeNull();
    expect(ausfallketteKonfig({ einstellungen: { ausfallkette: { an: false, fristNormalMin: 999999 } } }).fristenMin.normal).toBe(240);

    // sichtbareKetteFuerApi ohne imBereich filtert bei voll=false fail-closed alle Personenlisten leer.
    const proj = sichtbareKetteFuerApi({
      id: "k-fc",
      datum: DATUM,
      dienstId: "F",
      einheitId: "e1",
      ausfallPersonId: "x1",
      rangliste: [{ personId: "k1" }],
      offeneAnfragen: [{ personId: "k1" }],
      runden: [{ nr: 1, anfragen: [{ personId: "k1" }] }],
      besetztDurch: "k1",
      besetztDurchListe: ["k1"],
      eskalation: { grund: "krank", alternativen: { nearMiss: [{ personId: "k1" }] } },
    }, { voll: false, eigene: "e1", imBereich: null });
    expect(proj.ausfallPersonId).toBeUndefined();
    expect(proj.rangliste).toEqual([]);
    expect(proj.offeneAnfragen).toEqual([]);
    expect(proj.runden[0].anfragen).toEqual([]);
    expect(proj.besetztDurch).toBeUndefined();
    expect(proj.besetztDurchListe).toEqual([]);
    expect(proj.eskalation.grund).toBe("abwesenheit");
    expect(proj.eskalation.alternativen.nearMiss).toEqual([]);

    // ketteSteuern("notfall_oeffnen") im laufenden WARTET_ANTWORT schreibt Verlaufseintrag.
    const nf = ketteSteuern(
      { id: "k-v", status: Z.WARTET_ANTWORT, modus: "sequenziell", version: 2, verlauf: [] },
      "notfall_oeffnen",
      { durch: "p1", jetzt: JETZT, konfig: { notfallParallel: true } },
    );
    expect(nf.modus).toBe("notfall_parallel");
    expect(nf.verlauf).toHaveLength(1);
    expect(nf.verlauf[0]).toMatchObject({ von: Z.WARTET_ANTWORT, nach: Z.WARTET_ANTWORT, durch: "p1", grund: "notfall_parallel" });
  });
});
