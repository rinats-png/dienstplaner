/* ==========================================================================
   W10-03B — Härtungstests D-01 Automatische Ausfallkette (L1, L2, L3, L5)

   Deckt ab (strikt offline, 0 Live-Mails/Push/Gemini, CENTRIC_AUSFALLKETTE_AN bleibt false):
   - L2 (P1): `versand.mjs` `nachfassen()` und `zustellen()` halten `n-ausfall-*`
     (sowohl `n-ausfall-<anfrageId>` als auch `n-ausfall-status-*`) bei inaktivem
     Master-Schalter oder abgeschaltetem Betriebs-Opt-in sicher zurück, ohne
     normale Benachrichtigungen zu blockieren oder Versuche/Claims zu verbrennen.
   - L1 (P1): `zustellpruefungImStoreBelegt()` verlangt echte, nicht-trockene
     `status === "gesendet"`-Belege für BOTH `:mail` und `:push` desselben Mandanten
     (fail-closed bei fehlendem Kanal, `trocken: true`, Fremdmandant, Zukunftszeit
     oder Ablagefehler); `PUT /api/bestand` in `server/funktionen/daten.mjs` weist
     Aktivierung ohne echten Nachweis ab.
   - L3 (P2): `MAX_KETTEN_PRO_SPEICHERN` (25) und `MAX_OFFENE_KETTEN_MANDANT` (100)
     begrenzen Ketten-Fluten, ohne Aktualisierungen offener Ketten oder normale
     Speichervorgänge zu blockieren.
   - L5/Default: `AUSFALLKETTE_AN` bleibt fail-closed `false`.
   ========================================================================== */

import { describe, it, expect, beforeAll, afterAll, beforeEach, vi } from "vitest";
import { randomBytes } from "node:crypto";
import { mkdtemp, rm, readFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";

const versandMock = vi.hoisted(() => ({ mails: [], pushes: [] }));
vi.mock("../server/lib/post.mjs", async (original) => ({
  ...(await original()),
  sendeMail: async (an, betreff, text, opt = {}) => {
    versandMock.mails.push({ an, betreff, text, opt });
    return { ok: true };
  },
}));
vi.mock("../server/lib/webpush.mjs", async (original) => ({
  ...(await original()),
  sendePush: async (anmeldung, titel, text, ziel, opt = {}) => {
    versandMock.pushes.push({ endpoint: anmeldung && anmeldung.endpoint, titel, text, ziel, opt });
    return { ok: true };
  },
}));

const WURZEL = path.resolve(import.meta.dirname, "..");
const RAUM_BASE = "w10-d01";
const DATUM = "2099-09-15";
const HEUTE = "2099-09-10";
const JETZT = new Date("2099-09-10T08:00:00Z");

let tmpDir;
let laden;
let B;
let V;
let AK;
let AKT;
let raumNr = 0;
let envAlt;

function basisBetrieb({ akAn = true, extra = {}, personen = null, nachrichten = [] } = {}) {
  const liste = personen || [
    { id: "lt1", vorname: "Leitung", nachname: "Eins", rolle: "leitung", email: "lt1@beispiel.invalid", bereich: "e1", eintritt: "2020-01-01", zugehoerigkeit: [{ ab: "2020-01-01", einheitId: "e1" }], qualifikationen: [] },
    { id: "x1", vorname: "Ausfall", nachname: "Eins", rolle: "mitarbeiter", email: "x1@beispiel.invalid", bereich: "e1", eintritt: "2020-01-01", zugehoerigkeit: [{ ab: "2020-01-01", einheitId: "e1" }], qualifikationen: [] },
    { id: "k1", vorname: "Ersatz", nachname: "Eins", rolle: "mitarbeiter", email: "k1@beispiel.invalid", bereich: "e1", eintritt: "2020-01-01", zugehoerigkeit: [{ ab: "2020-01-01", einheitId: "e1" }], qualifikationen: [] },
  ];
  return {
    id: "m1",
    name: "Pilotbetrieb Synthetisch",
    bundesland: "NW",
    einstellungen: {
      ausfallkette: {
        an: akAn,
        freigabeRef: "FG-W10-SYNTH",
        zustellpruefungOk: true,
        zustellpruefungAm: `${HEUTE}T07:00:00.000Z`,
        zustellpruefungRef: "ZP-W10-SYNTH",
      },
      ...extra,
    },
    einheiten: [{ id: "e1", name: "Einheit 1" }],
    dienstarten: [{ id: "F", name: "Früh", start: "06:00", ende: "14:00", stunden: 8, mindest: { mo_do: 1, fr: 1, sa: 1, so: 1 } }],
    personen: liste,
    abweichungen: {},
    abwesenheiten: [],
    anfragen: [],
    nachrichten,
  };
}

async function neuerRaum(mandant) {
  raumNr += 1;
  const raum = `${RAUM_BASE}-${raumNr}`;
  const store = laden();
  const bestand = { version: 2, mandanten: [mandant] };
  await B.bestandSchreiben(store, raum, bestand, { durch: "test" });
  return { raum, bestand, store };
}

beforeAll(async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(JETZT);
  envAlt = {
    CENTRIC_ABLAGE: process.env.CENTRIC_ABLAGE,
    CENTRIC_DATEN: process.env.CENTRIC_DATEN,
    CENTRIC_PFEFFER: process.env.CENTRIC_PFEFFER,
    CENTRIC_AUSFALLKETTE_AN: process.env.CENTRIC_AUSFALLKETTE_AN,
    AUSFALLKETTE_AN: process.env.AUSFALLKETTE_AN,
    CENTRIC_MAILBESTAETIGUNG: process.env.CENTRIC_MAILBESTAETIGUNG,
  };
  tmpDir = await mkdtemp(path.join(tmpdir(), "centric-w10-d01-"));
  process.env.CENTRIC_ABLAGE = "dateien";
  process.env.CENTRIC_DATEN = tmpDir;
  process.env.CENTRIC_PFEFFER = randomBytes(24).toString("hex");
  delete process.env.CENTRIC_AUSFALLKETTE_AN;
  delete process.env.AUSFALLKETTE_AN;
  process.env.CENTRIC_MAILBESTAETIGUNG = "aus";

  const ablage = await import("../server/lib/ablage.mjs");
  laden = () => ablage.getStore({ name: "centric", consistency: "strong" });
  B = await import("../server/lib/bestand.mjs");
  V = await import("../server/lib/versand.mjs");
  AK = await import("../server/lib/ausfallkette.mjs");
  AKT = await import("../server/lib/ausfallkette-takt.mjs");
});

beforeEach(() => {
  versandMock.mails = [];
  versandMock.pushes = [];
  delete process.env.CENTRIC_AUSFALLKETTE_AN;
  delete process.env.AUSFALLKETTE_AN;
});

afterAll(async () => {
  for (const [k, v] of Object.entries(envAlt)) {
    if (v === undefined) delete process.env[k];
    else process.env[k] = v;
  }
  await rm(tmpDir, { recursive: true, force: true }).catch(() => {});
  vi.useRealTimers();
});

describe("W10-03B D-01 Ausfallkette Härtung", () => {
  it("Default/L5: AUSFALLKETTE_AN bleibt strikt false", () => {
    expect(AK.AUSFALLKETTE_AN).toBe(false);
    expect(AK.ausfallketteMasterAn({})).toBe(false);
    expect(AK.ausfallketteMasterAn({ CENTRIC_AUSFALLKETTE_AN: "false", AUSFALLKETTE_AN: "true" })).toBe(false);
  });

  it("L2: nachfassen() hält n-ausfall-* bei Master=false zurück, ohne normale Mitteilungen zu blockieren", async () => {
    const erstellt = JETZT.toISOString();
    const m = basisBetrieb({
      akAn: true,
      nachrichten: [
        { id: "n-ausfall-ak1", personId: "k1", art: "einspringen", titel: "Anfrage", text: "Bitte prüfen", erstellt },
        { id: "n-ausfall-status-k1-ESKALIERT-1-lt1", personId: "lt1", art: "einspringen", titel: "Status", text: "Eskaliert", erstellt },
        { id: "n-normal-1", personId: "k1", art: "antragEntschieden", titel: "Antrag", text: "Info", erstellt },
      ],
    });
    const { raum, store } = await neuerRaum(m);
    const faellig = new Date(JETZT.getTime() - 1000).toISOString();
    await store.setJSON(V.warteSchluessel(raum, "m1", "n-ausfall-ak1", "mail"), {
      raum, mandantId: "m1", nid: "n-ausfall-ak1", kanal: "mail", naechster: faellig,
    });
    await store.setJSON(V.warteSchluessel(raum, "m1", "n-ausfall-status-k1-ESKALIERT-1-lt1", "mail"), {
      raum, mandantId: "m1", nid: "n-ausfall-status-k1-ESKALIERT-1-lt1", kanal: "mail", naechster: faellig,
    });
    await store.setJSON(V.warteSchluessel(raum, "m1", "n-normal-1", "mail"), {
      raum, mandantId: "m1", nid: "n-normal-1", kanal: "mail", naechster: faellig,
    });

    await V.nachfassen(store, { jetzt: JETZT.getTime(), max: 1 });

    // Nur die normale Mitteilung darf zugestellt werden; beide n-ausfall-* werden zurückgestellt (nicht verworfen).
    expect(versandMock.mails.map((x) => x.an)).toEqual(["k1@beispiel.invalid"]);
    expect(await store.get(V.statusSchluessel(raum, "m1", "n-normal-1", "mail"), { type: "json" })).toMatchObject({ status: "gesendet" });
    expect(await store.get(V.statusSchluessel(raum, "m1", "n-ausfall-ak1", "mail"), { type: "json" })).toBeNull();
    expect(await store.get(V.statusSchluessel(raum, "m1", "n-ausfall-status-k1-ESKALIERT-1-lt1", "mail"), { type: "json" })).toBeNull();

    const w1 = await store.get(V.warteSchluessel(raum, "m1", "n-ausfall-ak1", "mail"), { type: "json" });
    const w2 = await store.get(V.warteSchluessel(raum, "m1", "n-ausfall-status-k1-ESKALIERT-1-lt1", "mail"), { type: "json" });
    expect(Date.parse(w1.naechster)).toBeGreaterThan(JETZT.getTime());
    expect(Date.parse(w2.naechster)).toBeGreaterThan(JETZT.getTime());
  });

  it("L2: zustellen() hält n-ausfall-* bei Master=false oder Betriebs-Opt-out zurück ohne Claim-/Versuchsverbrauch", async () => {
    const erstellt = JETZT.toISOString();
    const mAn = basisBetrieb({
      akAn: true,
      nachrichten: [{ id: "n-ausfall-direkt", personId: "k1", art: "einspringen", titel: "Anfrage", text: "Neutral", erstellt }],
    });
    const r1 = await neuerRaum(mAn);
    const ergAus = await V.zustellen(r1.store, { raum: r1.raum, bestand: r1.bestand, m: mAn, ids: ["n-ausfall-direkt"], jetzt: JETZT.getTime() });
    expect(ergAus.get("n-ausfall-direkt")).toBe("offen");
    expect(versandMock.mails).toHaveLength(0);
    expect(await r1.store.get(V.statusSchluessel(r1.raum, "m1", "n-ausfall-direkt", "mail"), { type: "json" })).toBeNull();

    // Auch bei explizitem master=true sperrt Betriebs-Opt-out (an: false) die Zustellung.
    const mAus = basisBetrieb({
      akAn: false,
      nachrichten: [{ id: "n-ausfall-optout", personId: "k1", art: "einspringen", titel: "Anfrage", text: "Neutral", erstellt }],
    });
    const r2 = await neuerRaum(mAus);
    const ergOptOut = await V.zustellen(r2.store, {
      raum: r2.raum, bestand: r2.bestand, m: mAus, ids: ["n-ausfall-optout"], jetzt: JETZT.getTime(), ausfallketteMaster: true,
    });
    expect(ergOptOut.get("n-ausfall-optout")).toBe("offen");
    expect(versandMock.mails).toHaveLength(0);

    // Mit master=true UND an=true wird normal zugestellt.
    const ergAktiv = await V.zustellen(r1.store, {
      raum: r1.raum, bestand: r1.bestand, m: mAn, ids: ["n-ausfall-direkt"], jetzt: JETZT.getTime(), ausfallketteMaster: true,
    });
    expect(ergAktiv.get("n-ausfall-direkt")).toBe("erledigt");
    expect(versandMock.mails).toHaveLength(1);
    expect(await r1.store.get(V.statusSchluessel(r1.raum, "m1", "n-ausfall-direkt", "mail"), { type: "json" })).toMatchObject({ status: "gesendet" });
  });

  it("L1: zustellpruefungImStoreBelegt() verlangt echte (nicht-trockene) Mail- UND Push-Belege je Mandant", async () => {
    const store = laden();
    const raum = `${RAUM_BASE}-l1`;
    const zeitOk = new Date(Date.now() - 60_000).toISOString();
    const zeitZukunft = new Date(Date.now() + 24 * 3600_000).toISOString();

    expect(await V.zustellpruefungImStoreBelegt(store, raum, "m1")).toMatchObject({ ok: false, mailOk: false, pushOk: false });

    // Trockenlauf und Fremdmandant zählen nicht.
    await store.setJSON(V.statusSchluessel(raum, "m1", "p-trocken", "mail"), { status: "gesendet", trocken: true, zeit: zeitOk });
    await store.setJSON(V.statusSchluessel(raum, "m1", "p-skip", "push"), { status: "uebersprungen", zeit: zeitOk });
    await store.setJSON(V.statusSchluessel(raum, "m2", "p-fremd", "mail"), { status: "gesendet", zeit: zeitOk });
    await store.setJSON(V.statusSchluessel(raum, "m2", "p-fremd", "push"), { status: "gesendet", zeit: zeitOk });
    await store.setJSON(V.statusSchluessel(raum, "m1", "p-zukunft", "push"), { status: "gesendet", zeit: zeitZukunft });
    expect(await V.zustellpruefungImStoreBelegt(store, raum, "m1")).toMatchObject({ ok: false, mailOk: false, pushOk: false });

    // Nur Mail reicht nicht.
    await store.setJSON(V.statusSchluessel(raum, "m1", "p-mail-ok", "mail"), { status: "gesendet", zeit: zeitOk });
    expect(await V.zustellpruefungImStoreBelegt(store, raum, "m1")).toMatchObject({ ok: false, mailOk: true, pushOk: false });

    // Erst mit echtem Push desselben Mandanten ist ok === true.
    await store.setJSON(V.statusSchluessel(raum, "m1", "p-push-ok", "push"), { status: "gesendet", zeit: zeitOk });
    expect(await V.zustellpruefungImStoreBelegt(store, raum, "m1")).toMatchObject({ ok: true, mailOk: true, pushOk: true });

    // Ablagefehler => fail-closed.
    const defektStore = { list: async () => { throw new Error("ablage down"); }, get: async () => null };
    expect(await V.zustellpruefungImStoreBelegt(defektStore, raum, "m1")).toMatchObject({ ok: false, fehler: true });
  });

  it("L3: exportiert klare Obergrenzen und deckelt neue Ketten je Mandant (Update bestehender Ketten bleibt erlaubt)", async () => {
    expect(AK.MAX_KETTEN_PRO_SPEICHERN).toBe(25);
    expect(AK.MAX_OFFENE_KETTEN_MANDANT).toBe(100);

    const m = basisBetrieb({ akAn: true });
    const { raum, store } = await neuerRaum(m);
    const protokoll = [];
    // Zwei bestehende offene Ketten anlegen (andere Tage/Dienste).
    await store.setJSON(AKT.ketteSchluessel(raum, "m1", "k-alt-1"), {
      id: "k-alt-1", schluessel: "2099-09-12|F|e1", status: AK.AUSFALLKETTE_ZUSTAENDE.WARTET_ANTWORT, version: 1,
    });
    await store.setJSON(AKT.ketteSchluessel(raum, "m1", "k-alt-2"), {
      id: "k-alt-2", schluessel: "2099-09-13|F|e1", status: AK.AUSFALLKETTE_ZUSTAENDE.WARTET_ANTWORT, version: 1,
    });

    // Neue Kette wird bei maxOffeneKetten: 2 fail-safe abgelehnt (null + Protokoll).
    const abgelehnt = await AKT.ketteStartenOderAktualisieren({
      store, raum, mandantId: "m1", datum: DATUM, dienstId: "F", einheitId: "e1",
      ausloeser: "planaenderung", ausfallPersonId: "x1", jetzt: JETZT,
      opt: { an: true, maxOffeneKetten: 2, protokoll: (z) => protokoll.push(z) },
    });
    expect(abgelehnt).toBeNull();
    expect(protokoll.some((z) => /gedeckelt/i.test(z))).toBe(true);

    // Bestehende Kette aktualisieren bleibt weiterhin erlaubt.
    const mUpdate = basisBetrieb({ akAn: true });
    await B.bestandSchreiben(store, raum, { version: 2, mandanten: [mUpdate] }, { durch: "test" });
    const aktualisiert = await AKT.ketteStartenOderAktualisieren({
      store, raum, mandantId: "m1", datum: "2099-09-12", dienstId: "F", einheitId: "e1",
      ausloeser: "planaenderung", ausfallPersonId: "x1", jetzt: JETZT,
      opt: { an: true, maxOffeneKetten: 2 },
    });
    expect(aktualisiert && aktualisiert.kette && aktualisiert.kette.id).toBe("k-alt-1");
  });

  it("L1 + L3: daten.mjs verdrahtet zustellpruefungImStoreBelegt und MAX_KETTEN_PRO_SPEICHERN in beiden Startwegen", async () => {
    const quelle = await readFile(path.join(WURZEL, "server/funktionen/daten.mjs"), "utf8");
    expect(quelle.includes("zustellpruefungImStoreBelegt")).toBe(true);
    expect(quelle.includes("AUSFALLKETTE_ZUSTELLPRUEFUNG_FEHLT")).toBe(true);
    expect(quelle.includes("AUSFALLKETTE_ZUSTELLPRUEFUNG_UNPRUEFBAR")).toBe(true);
    const trefferCap = quelle.match(/MAX_KETTEN_PRO_SPEICHERN/g) || [];
    expect(trefferCap.length).toBeGreaterThanOrEqual(3); // Import + PUT /api/bestand + krankmeldung endgueltig
  });
});
