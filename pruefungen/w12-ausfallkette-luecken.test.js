/* ==========================================================================
   W12 — Regressionstests für § 3 D-01 Automatische Ausfallkette (Teil A)

   Deckt alle behobenen Lücken aus W12-W13-Audit ab:
   1. Standort-/Einsatzbereich-Filter (`einheitId` + Pool/Springer, kein festes "ALLE")
   2. Doppelbesetzungs-Schutz bei `fehlt > 1` (erst BESETZT, wenn !lueckeOffen)
   3. Endgültige Zustellfehler (`keinWeg`, `aus`, `unbestaetigt`, `push-gesperrt`, `testraum`),
      Kennungs-Reservierung (`n-ausfall-*`) und `SYSTEM_AKTEUR_VON`
   4. `beiEskalation` / `bauePlanungStatusMitteilungen` + `protokoll`-Rückkanal ohne Rohfehler
   5. Technische Zustellprüfung (`zustellpruefungOk`, `zustellpruefungAm`, `zustellpruefungRef`)
      fail-closed vor `an: true` in `ausfallketteZusammen` & `AutomatikEinstellungen`
   6. Datenschutz-Hygiene (`sicht.mjs` filtert `einstellungen.ausfallkette` für MA/BR/SV,
      keine Krankheitsgründe an Ersatzkräfte), UI-Bugfixes (`fristBis` + `verlauf` + Buttons
      bei `phase === "abgeschlossen"` ausblenden)
   ========================================================================== */
import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { mkdtemp, rm, readFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import {
  AUSFALLKETTE_ZUSTAENDE as Z,
  SYSTEM_AKTEUR_VON,
  ausfallketteMasterAn,
  ausfallketteKonfig,
  ausfallketteSicht,
  sichtbareKetteFuerApi,
  erkenneUnterbesetzungen,
  berechneKandidatenRangliste,
  kandidatPasstZurEinheit,
  baueNeutraleAnfrageMitteilung,
} from "../server/lib/ausfallkette.mjs";
import {
  ketteSchluessel,
  warteSchluessel,
  ketteStartenOderAktualisieren,
  angebotZusagenInKette,
  ketteSteuernAktion,
  ausfallUeberVersandZustellen,
  ausfallStatusPlanungBenachrichtigen,
  bauePlanungStatusMitteilungen,
} from "../server/lib/ausfallkette-takt.mjs";
import { nurVomServer } from "../server/lib/mitteilungen.mjs";
import { ausfallketteZusammen } from "../server/lib/rechte.mjs";
import { betriebSicht, betriebSichtSchicht, schichtKontext } from "../server/lib/sicht.mjs";
import { statusSchluessel as zustellStatusSchluessel } from "../server/lib/versand.mjs";
import { besetzung } from "../server/lib/engine/plan.mjs";
import { EinsatzangeboteKarte } from "../src/ansichten/automatisierung/EinsatzangeboteKarte.jsx";
import { AusfallketteLeitstand } from "../src/ansichten/automatisierung/AusfallketteLeitstand.jsx";
import { AutomatikEinstellungen } from "../src/ansichten/automatisierung/AutomatikEinstellungen.jsx";
import { aktionenEinstellungen } from "../src/app/aktionen/einstellungen.js";

const DATUM = "2099-07-15";
const JETZT = new Date("2099-07-10T08:00:00Z");
const HEUTE = "2099-07-10";
const WURZEL = path.resolve(import.meta.dirname, "..");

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

function basisBetrieb({
  personen,
  einheiten,
  standorte,
  dienstarten,
  abweichungen = {},
  abwesenheiten = [],
  akKonfig = {
    an: true,
    freigabeRef: "FG-W12-01",
    zustellpruefungOk: true,
    zustellpruefungAm: "2099-07-01T09:00:00.000Z",
    zustellpruefungRef: "ZP-W12-01",
  },
} = {}) {
  return {
    id: "m1",
    name: "W12 Testbetrieb",
    bundesland: "NW",
    standorte: standorte || [
      { id: "st1", name: "Nord", bundesland: "NW" },
      { id: "st2", name: "Süd", bundesland: "NW" },
    ],
    einheiten: einheiten || [
      { id: "e1", name: "Station Nord", standortId: "st1", pool: false },
      { id: "e2", name: "Station Süd", standortId: "st2", pool: false },
      { id: "pool1", name: "Pool Nord", standortId: "st1", pool: true },
    ],
    dienstarten: dienstarten || [
      { id: "F", name: "Früh", start: "06:00", ende: "14:00", mindest: { mo_do: 1, fr: 1, sa: 1, so: 1 } },
    ],
    zyklus: { tage: ["-"] },
    anker: "2099-07-01",
    personen,
    abweichungen,
    abwesenheiten,
    krankmeldungen: [],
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
  const raum = `w12-ak-${++raumNr}`;
  await B.bestandSchreiben(laden(), raum, { version: 9, mandanten: [mandant] }, { durch: "Pruefung" });
  return raum;
}

const MA = (raum, id) => ({ rolle: "mitarbeiter", person: id, bestand: raum, betrieb: 0, mandantId: "m1" });
const PL = (raum, id = "p1") => ({ rolle: "planer", person: id, bestand: raum, betrieb: 0, mandantId: "m1" });

beforeAll(async () => {
  tmpDir = await mkdtemp(path.join(tmpdir(), "centric-w12-ak-"));
  process.env.CENTRIC_DATEN = tmpDir;
  process.env.CENTRIC_ABLAGE = "dateien";
  process.env.CENTRIC_PFEFFER = "pfeffer-w12-ausfallkette-test-0123456789";
  const schutz = await import("../server/lib/schutz.mjs");
  for (const art of Object.keys(schutz.GRENZEN)) schutz.GRENZEN[art] = { ...schutz.GRENZEN[art], versuche: 100000 };
  const { getStore } = await import("../server/lib/ablage.mjs");
  laden = () => getStore({ name: "centric", consistency: "strong" });
  B = await import("../server/lib/bestand.mjs");
}, 60000);

afterAll(async () => {
  await rm(tmpDir, { recursive: true, force: true });
});

describe("W12 Teil A — Automatische Ausfallkette (Pilot-Vollabnahme)", () => {
  it("A1: erkenneUnterbesetzungen reicht einheitId durch und Kandidatenfilter beschränkt auf Einheit/Standort/Pool", () => {
    const personen = [
      person("x1", "e1"),
      person("k-nord", "e1"),
      person("k-pool", "pool1"),
      person("k-springer-sued", "e2", "mitarbeiter", { springer: true }),
      person("k-sued", "e2"),
      person("p1", "e1", "planer", { imSchichtdienst: false }),
    ];
    const m = basisBetrieb({
      personen,
      abweichungen: { [`x1|${DATUM}`]: "F" },
      abwesenheiten: [{ id: "ab1", personId: "x1", art: "krank", von: DATUM, bis: DATUM }],
    });

    const funde = erkenneUnterbesetzungen(m, { heute: DATUM, tage: 1, ausloeser: "krankmeldung_endgueltig", personId: "x1" });
    expect(funde).toHaveLength(1);
    expect(funde[0].einheitId).toBe("e1");
    expect(funde[0].schluessel).toBe(`${DATUM}|F|e1`);

    const rang = berechneKandidatenRangliste(m, DATUM, "F", {
      heute: HEUTE,
      ausfallPersonId: "x1",
      einheitId: funde[0].einheitId,
    });
    const ids = rang.map((r) => r.personId);
    expect(ids).toContain("k-nord");
    expect(ids).toContain("k-pool");
    expect(ids).not.toContain("k-sued");
    expect(ids).not.toContain("k-springer-sued"); // anderer Standort!
    expect(kandidatPasstZurEinheit(m, personen.find((p) => p.id === "k-pool"), DATUM, "e1")).toBe(true);
    expect(kandidatPasstZurEinheit(m, personen.find((p) => p.id === "k-sued"), DATUM, "e1")).toBe(false);
  });

  it("A2: fehlt > 1 schließt Geschwisterangebote erst, wenn !lueckeOffen gilt", async () => {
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
      akKonfig: {
        an: true,
        freigabeRef: "FG-W12-MULTI",
        zustellpruefungOk: true,
        zustellpruefungAm: "2099-07-01T09:00:00.000Z",
        zustellpruefungRef: "ZP-W12-MULTI",
        notfallParallel: true,
        notfallParallelMax: 3,
      },
    });
    const raum = await neuerRaum(m);
    const start = await ketteStartenOderAktualisieren({
      store: laden(), raum, mandantId: "m1", datum: DATUM, dienstId: "F", einheitId: "e1",
      ausloeser: "abwesenheit", ausfallPersonId: "x1", jetzt: JETZT,
      opt: { an: true, notfallParallel: true },
    });
    expect(start.kette.fehlt).toBe(2);
    expect(start.kette.offeneAnfragen).toHaveLength(3);

    const [oa1, oa2, oa3] = start.kette.offeneAnfragen;
    const z1 = await angebotZusagenInKette({
      store: laden(), sitzung: MA(raum, oa1.personId), ketteId: start.kette.id, anfrageId: oa1.anfrageId, jetzt: JETZT, opt: { an: true },
    });
    expect(z1.status).toBe(200);
    expect(z1.daten.status).toBe(Z.WARTET_ANTWORT);
    expect(z1.kette.status).toBe(Z.WARTET_ANTWORT);
    expect(z1.kette.fehlt).toBe(1);
    expect(z1.kette.offeneAnfragen).toHaveLength(2);

    const mHalb = (await B.bestandLesen(laden(), raum)).bestand.mandanten[0];
    expect(mHalb.anfragen.find((a) => a.id === oa2.anfrageId).status).toBe("offen");
    expect(mHalb.anfragen.find((a) => a.id === oa3.anfrageId).status).toBe("offen");

    const z2 = await angebotZusagenInKette({
      store: laden(), sitzung: MA(raum, oa2.personId), ketteId: start.kette.id, anfrageId: oa2.anfrageId, jetzt: JETZT, opt: { an: true },
    });
    expect(z2.status).toBe(200);
    expect(z2.daten.status).toBe(Z.BESETZT);
    expect(z2.kette.status).toBe(Z.BESETZT);
    expect(z2.kette.fehlt).toBe(0);

    const mZu = (await B.bestandLesen(laden(), raum)).bestand.mandanten[0];
    expect(besetzung(mZu, DATUM).F.diff).toBe(0);
    expect(mZu.anfragen.find((a) => a.id === oa3.anfrageId).status).toBe("abgelehnt");
    expect(mZu.anfragen.find((a) => a.id === oa3.anfrageId).antwort).toBe("anderweitig besetzt");
    // SYSTEM_AKTEUR_VON beim Schreiben
    const kettePersist = await laden().get(ketteSchluessel(raum, "m1", start.kette.id), { type: "json" });
    expect(kettePersist.status).toBe(Z.BESETZT);
  });

  it("A3: reserviert n-ausfall-* in nurVomServer, nutzt SYSTEM_AKTEUR_VON und wertet endgültige Zustellgründe sofort aus", async () => {
    expect(nurVomServer({ id: "n-ausfall-ak123", art: "einspringen" })).toBe(true);
    expect(nurVomServer({ id: "n-ausfall-status-k1-ESKALIERT-p1", art: "einspringen" })).toBe(true);
    expect(nurVomServer({ id: "n-frei-123", art: "aushang" })).toBe(false);

    const taktSrc = await readFile(path.join(WURZEL, "server/lib/ausfallkette-takt.mjs"), "utf8");
    expect(taktSrc).not.toContain('durch: "Einsatz zugesagt (Ausfallkette)"');
    expect(taktSrc).toContain("durch: SYSTEM_AKTEUR_VON");

    const datenSrc = await readFile(path.join(WURZEL, "server/funktionen/daten.mjs"), "utf8");
    expect(datenSrc).toContain("einheitId: fund.einheitId");
    expect(datenSrc).toContain("beiEskalation:");
    expect(datenSrc).not.toMatch(/protokoll\("fehler",\s*kK,\s*"ausfallkette",\s*String\(e && e\.message/);

    const serverSrc = await readFile(path.join(WURZEL, "server.mjs"), "utf8");
    expect(serverSrc).toContain("beiEskalation:");
    expect(serverSrc).toContain("ausfallStatusPlanungBenachrichtigen");

    for (const grund of ["keinWeg", "aus", "unbestaetigt", "push-gesperrt", "testraum", "erloschen", "unzustellbar"]) {
      const m = basisBetrieb({ personen: [person("x1", "e1"), person("k1", "e1")] });
      const raum = await neuerRaum(m);
      const nid = `n-ausfall-ak-${grund}`;
      await laden().setJSON(zustellStatusSchluessel(raum, "m1", nid, "push"), { status: "uebersprungen", grund });
      await laden().setJSON(zustellStatusSchluessel(raum, "m1", nid, "mail"), { status: "uebersprungen", grund });
      const res = await ausfallUeberVersandZustellen(laden(), {
        raum, mandantId: "m1", anfrageId: `ak-${grund}`, masterAn: true, jetzt: JETZT,
      });
      expect(res.ok, grund).toBe(false);
      expect(res.endgueltig, grund).toBe(true);
      expect(res.fehler, grund).toBe(grund);
    }

    // Minor: endgültigen Grund bevorzugen (nicht zufällig "kontingent" vom anderen Kanal)
    const mMix = basisBetrieb({ personen: [person("x1", "e1"), person("k1", "e1")] });
    const raumMix = await neuerRaum(mMix);
    await laden().setJSON(zustellStatusSchluessel(raumMix, "m1", "n-ausfall-ak-mix", "push"), { status: "uebersprungen", grund: "kontingent" });
    await laden().setJSON(zustellStatusSchluessel(raumMix, "m1", "n-ausfall-ak-mix", "mail"), { status: "uebersprungen", grund: "unbestaetigt" });
    const resMix = await ausfallUeberVersandZustellen(laden(), {
      raum: raumMix, mandantId: "m1", anfrageId: "ak-mix", masterAn: true, jetzt: JETZT,
    });
    expect(resMix).toEqual({ ok: false, endgueltig: true, fehler: "unbestaetigt" });
  });

  it("A4: benachrichtigt aktive plan.edit.*-Rollen bei ESKALIERT/ABGEBROCHEN und schreibt neutrales Protokoll", async () => {
    const personen = [
      person("x1", "e1"),
      person("p1", "e1", "planer", { imSchichtdienst: false }),
      person("sv1", "e1", "subplaner", { imSchichtdienst: false }),
      person("sv2", "e2", "subplaner", { imSchichtdienst: false }),
      person("ma1", "e1", "mitarbeiter"),
    ];
    const m = basisBetrieb({
      personen,
      abweichungen: { [`x1|${DATUM}`]: "F", [`ma1|${DATUM}`]: "F" },
      dienstarten: [{ id: "F", name: "Früh", start: "06:00", ende: "14:00", mindest: { mo_do: 2, fr: 2, sa: 2, so: 2 } }],
      abwesenheiten: [{ id: "ab1", personId: "x1", art: "krank", von: DATUM, bis: DATUM }],
    });
    const raum = await neuerRaum(m);
    const protokollLog = [];
    const eskalationen = [];

    const start = await ketteStartenOderAktualisieren({
      store: laden(), raum, mandantId: "m1", datum: DATUM, dienstId: "F", einheitId: "e1",
      ausloeser: "krankmeldung_endgueltig", ausfallPersonId: "x1", jetzt: JETZT,
      opt: {
        an: true,
        protokoll: (zeile) => protokollLog.push(zeile),
        beiEskalation: async (kette) => {
          eskalationen.push(kette.status);
          await ausfallStatusPlanungBenachrichtigen(laden(), {
            raum, mandantId: "m1", kette, jetzt: JETZT, masterAn: true, versandAktiv: false,
          });
        },
      },
    });
    expect(start.kette.status).toBe(Z.ESKALIERT);
    expect(eskalationen).toEqual([Z.ESKALIERT]);
    expect(protokollLog.length).toBeGreaterThanOrEqual(1);
    expect(protokollLog.join(" ").toLowerCase()).not.toContain("krank");
    expect(protokollLog.join(" ")).not.toContain("x1"); // kollision-ok: feste Test-ID im synthetischen Protokoll

    const mNach = (await B.bestandLesen(laden(), raum)).bestand.mandanten[0];
    const statusMsgs = mNach.nachrichten.filter((n) => n.id.startsWith(`n-ausfall-status-${start.kette.id}-ESKALIERT-`));
    expect(statusMsgs.map((n) => n.personId).sort()).toEqual(["p1", "sv1"]);
    expect(statusMsgs.every((n) => n.art === "einspringen" && n.ziel === "plan")).toBe(true);
    expect(JSON.stringify(statusMsgs).toLowerCase()).not.toContain("krank");
    expect(JSON.stringify(statusMsgs)).not.toContain("x1"); // kollision-ok: feste Test-ID im synthetischen Statuslog

    const abb = await ketteSteuernAktion({
      store: laden(), sitzung: PL(raum, "p1"), ketteId: start.kette.id, aktion: "abbrechen", jetzt: JETZT,
      opt: {
        beiEskalation: (kette) => ausfallStatusPlanungBenachrichtigen(laden(), {
          raum, mandantId: "m1", kette, jetzt: JETZT, masterAn: true, versandAktiv: false,
        }),
        protokoll: (z) => protokollLog.push(z),
      },
    });
    expect(abb.status).toBe(200);
    const mt = bauePlanungStatusMitteilungen(mNach, abb.kette, HEUTE);
    expect(mt.ids).toHaveLength(2);
    // Minor: Version in Mitteilungs-ID — gleiche Version wird dedupliziert, erneute Eskalation nach notfall_oeffnen nicht
    const eskGleiche = bauePlanungStatusMitteilungen(mNach, { ...start.kette, version: start.kette.version }, HEUTE);
    expect(eskGleiche.ids).toHaveLength(0);
    const eskV1 = bauePlanungStatusMitteilungen(mNach, { ...start.kette, version: start.kette.version + 1 }, HEUTE);
    const eskV2 = bauePlanungStatusMitteilungen(mNach, { ...start.kette, version: start.kette.version + 5 }, HEUTE);
    expect(eskV1.ids[0]).toContain(`-${start.kette.version + 1}-`);
    expect(eskV2.ids[0]).toContain(`-${start.kette.version + 5}-`);
    expect(eskV2.ids[0]).not.toBe(eskV1.ids[0]);

    // Minor: notfall_oeffnen in WARTET_ANTWORT zieht erwarteteVersion im Warteauftrag mit
    const mNp = basisBetrieb({
      personen: [person("x1", "e1"), person("k1", "e1"), person("k2", "e1"), person("p1", "e1", "planer", { imSchichtdienst: false })],
      abweichungen: { [`x1|${DATUM}`]: "F" },
      abwesenheiten: [{ id: "ab1", personId: "x1", art: "krank", von: DATUM, bis: DATUM }],
      akKonfig: {
        an: true,
        freigabeRef: "FG-W12-NP",
        zustellpruefungOk: true,
        zustellpruefungAm: "2099-07-01T09:00:00.000Z",
        zustellpruefungRef: "ZP-W12-NP",
        notfallParallel: true,
        notfallParallelMax: 2,
      },
    });
    const raumNp = await neuerRaum(mNp);
    const sNp = await ketteStartenOderAktualisieren({
      store: laden(), raum: raumNp, mandantId: "m1", datum: DATUM, dienstId: "F", einheitId: "e1",
      ausloeser: "abwesenheit", ausfallPersonId: "x1", jetzt: JETZT, opt: { an: true },
    });
    const nf = await ketteSteuernAktion({ store: laden(), sitzung: PL(raumNp, "p1"), ketteId: sNp.kette.id, aktion: "notfall_oeffnen", jetzt: JETZT });
    expect(nf.status).toBe(200);
    expect(nf.kette.version).toBe(sNp.kette.version + 1);
    const wNp = await laden().get(warteSchluessel(raumNp, "m1", sNp.kette.id), { type: "json" });
    expect(wNp.erwarteteVersion).toBe(nf.kette.version);
  });

  it("A5: fordert technische Zustellprüfung vor an:true fail-closed und behält Default aus", () => {
    expect(ausfallketteMasterAn({})).toBe(false);
    const altM = basisBetrieb({ personen: [person("lt1", "e1", "leitung")], akKonfig: null });
    const basis = { an: true, freigabeRef: "FG-1" };
    expect(ausfallketteZusammen(altM, { ...altM, einstellungen: { ...altM.einstellungen, ausfallkette: basis } }, { person: "lt1" }, "leitung").grund).toMatch(/Zustellprüfung/);
    expect(ausfallketteZusammen(altM, { ...altM, einstellungen: { ...altM.einstellungen, ausfallkette: { ...basis, zustellpruefungOk: true, zustellpruefungRef: "ZP-1" } } }, { person: "lt1" }, "leitung").grund).toMatch(/Zustellprüfung/);
    expect(ausfallketteZusammen(altM, { ...altM, einstellungen: { ...altM.einstellungen, ausfallkette: { ...basis, zustellpruefungOk: true, zustellpruefungAm: "2099-07-01" } } }, { person: "lt1" }, "leitung").grund).toMatch(/Zustellprüfung/);
    expect(ausfallketteKonfig({ einstellungen: { ausfallkette: { an: true, freigabeRef: "FG-1", zustellpruefungOk: false } } }).an).toBe(false);
    // Medium #2: strikte fail-closed-Parität — fehlende Pflichtfelder oder ungültiger Kalendertag sperren auch in ausfallketteKonfig
    expect(ausfallketteKonfig({ einstellungen: { ausfallkette: { an: true, freigabeRef: "FG-1" } } }).an).toBe(false);
    expect(ausfallketteKonfig({ einstellungen: { ausfallkette: { an: true, freigabeRef: "FG-1", zustellpruefungOk: true, zustellpruefungRef: "ZP-1" } } }).an).toBe(false);
    expect(ausfallketteKonfig({ einstellungen: { ausfallkette: { an: true, freigabeRef: "FG-1", zustellpruefungOk: true, zustellpruefungAm: "2026-02-31", zustellpruefungRef: "ZP-1" } } }).an).toBe(false);
    expect(ausfallketteKonfig({ einstellungen: { ausfallkette: { an: true, freigabeRef: "FG-1", zustellpruefungOk: true, zustellpruefungAm: "2099-07-01T10:00:00.000Z" } } }).an).toBe(false);
    expect(ausfallketteKonfig({ einstellungen: { ausfallkette: { an: true, freigabeRef: "FG-1", zustellpruefungOk: true, zustellpruefungAm: "2099-07-01T10:00:00.000Z", zustellpruefungRef: "ZP-1" } } }).an).toBe(true);

    const ok = ausfallketteZusammen(altM, {
      ...altM,
      einstellungen: {
        ...altM.einstellungen,
        ausfallkette: { ...basis, zustellpruefungOk: true, zustellpruefungAm: "2099-07-01T10:00:00.000Z", zustellpruefungRef: "ZP-1" },
      },
    }, { person: "lt1" }, "leitung");
    expect(ok.grund).toBeUndefined();
    expect(ok.mandant.einstellungen.ausfallkette).toMatchObject({
      an: true,
      freigabeRef: "FG-1",
      zustellpruefungOk: true,
      zustellpruefungAm: "2099-07-01T10:00:00.000Z",
      zustellpruefungRef: "ZP-1",
    });

    const html = renderToStaticMarkup(h(AutomatikEinstellungen, {
      sitz: { mandant: ok.mandant, person: { id: "lt1", rolle: "leitung" } },
      akt: {},
    }));
    expect(html).toContain("Technische Zustellprüfung");
    expect(html).toContain("ZP-1");

    // Minor: echte Kalendertagsprüfung in setzeAutomatisierung weist "2026-02-31" ab
    let mandantAkt = altM;
    const akt = aktionenEinstellungen({
      mUpd: (fn) => { mandantAkt = fn(mandantAkt); },
      melde: () => {},
      ref: { current: { mandanten: [mandantAkt] } },
      sitz: { mandant: mandantAkt, person: { id: "lt1", rolle: "leitung" } },
    });
    const badDate = akt.setzeAutomatisierung({
      ausfallketteAn: true,
      freigabeRef: "FG-1",
      zustellpruefungOk: true,
      zustellpruefungAm: "2026-02-31",
      zustellpruefungRef: "ZP-1",
    });
    return badDate.then((res) => {
      expect(res.ok).toBe(false);
      expect(res.text).toMatch(/Zustellprüfung/);
    });
  });

  it("A6: filtert ausfallkette in sicht.mjs, zeigt keine Krankheitsgründe und behebt UI-Anzeigen", () => {
    const m = basisBetrieb({
      personen: [
        person("ma1", "e1", "mitarbeiter"),
        person("br1", "e1", "betriebsrat"),
        person("sv1", "e1", "subplaner"),
      ],
      akKonfig: {
        an: true,
        freigabeRef: "GEHEIM-REF-42",
        geaendertVon: "lt-geheim",
        zustellpruefungOk: true,
        zustellpruefungAm: "2099-07-01T09:00:00.000Z",
        zustellpruefungRef: "ZP-GEHEIM-42",
        notfallParallel: true,
      },
    });
    expect(ausfallketteSicht(m.einstellungen, "mitarbeiter").ausfallkette).toBeUndefined();
    expect(ausfallketteSicht(m.einstellungen, "betriebsrat").ausfallkette).toBeUndefined();
    expect(ausfallketteSicht(m.einstellungen, "subplaner").ausfallkette).toEqual({ an: true, notfallParallel: true });

    const maSicht = betriebSicht(m, { rolle: "mitarbeiter", ich: "ma1", heute: HEUTE });
    expect(JSON.stringify(maSicht)).not.toContain("GEHEIM-REF-42");
    expect(JSON.stringify(maSicht)).not.toContain("lt-geheim");
    expect(JSON.stringify(maSicht)).not.toContain("ZP-GEHEIM-42");

    const brSicht = betriebSicht(m, { rolle: "betriebsrat", ich: "br1", heute: HEUTE });
    expect(JSON.stringify(brSicht)).not.toContain("GEHEIM-REF-42");

    const svSicht = betriebSichtSchicht(m, schichtKontext(m, { person: "sv1" }, "e1", HEUTE));
    expect(svSicht.einstellungen.ausfallkette).toEqual({ an: true, notfallParallel: true });
    expect(JSON.stringify(svSicht)).not.toContain("GEHEIM-REF-42");

    // Medium #1: sichtbareKetteFuerApi filtert besetztDurchListe gegen imBereich für plan.edit.unit
    const unitKette = sichtbareKetteFuerApi({
      id: "k-unit",
      datum: DATUM,
      dienstId: "F",
      einheitId: "e1",
      besetztDurch: "k-sued",
      besetztDurchListe: ["k-nord", "k-sued"],
    }, {
      voll: false,
      eigene: "e1",
      imBereich: (pid) => pid === "k-nord",
    });
    expect(unitKette.besetztDurch).toBeUndefined();
    expect(unitKette.besetztDurchListe).toEqual(["k-nord"]);

    // Keine Krankheitsgründe an Ersatzkräfte
    const { nachricht, push } = baueNeutraleAnfrageMitteilung({
      kette: { id: "ak-1", datum: DATUM, dienstId: "F", dringlichkeit: "dringend", runden: [], ausfallPersonId: "x-krank" },
      personId: "k1",
      da: { id: "F", name: "Früh", start: "06:00", ende: "14:00" },
      fristBis: "2099-07-10T12:00:00.000Z",
      anfrageId: "anf-1",
    });
    expect(JSON.stringify({ nachricht, push }).toLowerCase()).not.toContain("krank");
    expect(JSON.stringify({ nachricht, push })).not.toContain("x-krank");

    // EinsatzangeboteKarte zeigt fristBis statt frist
    const mAnf = {
      ...m,
      anfragen: [{ id: "a1", personId: "ma1", typ: "einsatz", status: "offen", von: DATUM, bis: DATUM, dienstId: "F", fristBis: "2099-07-10T12:00:00.000Z" }],
    };
    const karteHtml = renderToStaticMarkup(h(EinsatzangeboteKarte, { sitz: { mandant: mAnf, person: { id: "ma1", rolle: "mitarbeiter" } }, akt: {} }));
    expect(karteHtml).toContain("Antwort bis");
    expect(karteHtml).toContain("10.07.");

    // AusfallketteLeitstand: verlauf-Objekte rendern & Buttons bei abgeschlossen ausblenden
    const leitstandHtml = renderToStaticMarkup(h(AusfallketteLeitstand, {
      sitz: { mandant: m, person: { id: "sv1", rolle: "subplaner" } },
      initialKetten: [{
        id: "k-end",
        datum: DATUM,
        dienstId: "F",
        status: Z.BESETZT,
        verlauf: [{ von: "ZUSAGE_NACHPRUEFUNG", nach: "BESETZT", zeit: "2099-07-10T09:00:00.000Z", durch: SYSTEM_AKTEUR_VON, grund: "zugesagt" }],
      }],
    }));
    expect(leitstandHtml).toContain("ZUSAGE_NACHPRUEFUNG → BESETZT (zugesagt)");
    expect(leitstandHtml).toContain(SYSTEM_AKTEUR_VON);
    expect(leitstandHtml).not.toContain(">Pause<");
    expect(leitstandHtml).not.toContain(">Übernehmen<");
    expect(leitstandHtml).not.toContain(">Abbruch<");
  });
});
