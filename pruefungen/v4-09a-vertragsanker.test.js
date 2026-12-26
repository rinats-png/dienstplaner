/* ==========================================================================
   V4-09-A: Externer Hash-Anker für Vertragsannahme (`vertragsannahme:*`)
   Reine Bibliotheks- und Dateispeicher-Prüfungen (fail-closed), dunkel:
   - Deterministischer kanonischer SHA-256-Nachweis (Vertrags-ID, Versions-Hash,
     Zeitstempel, Hash-Verkettung zum Vorgänger-Anker)
   - Manipulations-, Reihenfolge-, Rücksprung-, Leerzustand- und Parallelitäts-Tests
   - Keine Produktiv-Aktivierung, keine echten Daten; Schutzkonstanten unverändert.
   ========================================================================== */
// zeit-ok: Uhr fest (fake timers, nur Date).
import { describe, it, expect, beforeAll, afterAll, afterEach, vi } from "vitest";
import { mkdtemp, rm, readFile, writeFile, readdir, stat, symlink, chmod, mkdir } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";

const START_ZEIT = "2026-12-23T10:00:00.000Z";
const PFEFFER = "pfeffer-v4-09a-nur-synthetisch-0123456789";
const ANDERER_PFEFFER = "anderer-pfeffer-v4-09a-synthetisch-987654";
const FREI = {
  fassung: "SYNTH-V1",
  dokumente: [
    { id: "agb", sha256: "a".repeat(64) },
    { id: "avv", sha256: "b".repeat(64) },
  ],
};
const FREI_V2 = {
  fassung: "SYNTH-V2",
  dokumente: [
    { id: "agb", sha256: "c".repeat(64) },
    { id: "avv", sha256: "d".repeat(64) },
  ],
};

let VA, VS, SB, ANKER;
const tempDirs = [];

function speicherAttrappe() {
  const daten = new Map();
  return {
    daten,
    async get(key) { return daten.has(key) ? structuredClone(daten.get(key)) : null; },
    async setJSON(key, val) { daten.set(key, structuredClone(val)); },
    async delete(key) { daten.delete(key); },
    async list({ prefix = "" } = {}) {
      return { blobs: [...daten.keys()].filter((k) => k.startsWith(prefix)).sort().map((key) => ({ key })) };
    },
  };
}

async function neuesVerz(name) {
  const d = await mkdtemp(path.join(tmpdir(), `centric-v4-09a-${name}-`));
  tempDirs.push(d);
  return d;
}

function aktiverVertrag(raum, mandantId) {
  const v0 = VS.vertragAnlegen({ raum, mandantId, heute: "2026-11-01", durch: "betreiber-synth" }).vertrag;
  return VS.statusWechseln(v0, {
    nach: "aktiv",
    am: "2026-11-01",
    heute: "2026-11-01",
    durch: "betreiber-synth",
    vertragsbeginn: "2026-11-01",
  }).vertrag;
}

function ketteAnnahme(basis, am = START_ZEIT, frei = FREI) {
  VA.unterlagenFuerPruefungen(frei);
  const r = VA.annehmen(basis, {
    person: "leitung-synth-1",
    am,
    fassung: frei.fassung,
    dokumente: frei.dokumente,
    vertretungsberechtigt: true,
  });
  if (!r.ok) throw new Error(`annehmen fehlgeschlagen: ${r.code}`);
  return r.kette;
}

function ketteKuendigung(basis, vertrag, am, heute) {
  const r = VA.kuendigen(basis, {
    person: "leitung-synth-1",
    am,
    heute,
    vertrag,
    jahresAb: null,
    vertretungsberechtigt: true,
  });
  if (!r.ok) throw new Error(`kuendigen fehlgeschlagen: ${r.code}`);
  return r.kette;
}

function ketteRuecknahme(basis, vertrag, am, heute) {
  const r = VA.kuendigungZuruecknehmen(basis, {
    person: "leitung-synth-1",
    am,
    heute,
    vertrag,
    vertretungsberechtigt: true,
  });
  if (!r.ok) throw new Error(`kuendigungZuruecknehmen fehlgeschlagen: ${r.code}`);
  return r.kette;
}

beforeAll(async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date(START_ZEIT));
  VA = await import("../server/lib/vertragsannahme.mjs");
  VS = await import("../server/lib/vertragsstatus.mjs");
  SB = await import("../server/lib/selbstbuchung.mjs");
  ANKER = await import("../server/lib/vertragsannahme-anker.mjs");
});

afterEach(async () => {
  vi.setSystemTime(new Date(START_ZEIT));
  VA.unterlagenFuerPruefungen(null);
  delete process.env.CENTRIC_DATEN;
  delete process.env.CENTRIC_ZUSTAND;
  delete process.env.CENTRIC_PFEFFER;
  for (const d of tempDirs.splice(0)) await rm(d, { recursive: true, force: true });
});

afterAll(() => {
  vi.useRealTimers();
});

describe("V4-09-A: Schutzkonstanten unverändert dunkel", () => {
  it("FREIGEGEBENE_UNTERLAGEN bleibt null und SELBSTBUCHUNG_FREIGEGEBEN bleibt false", () => {
    expect(VA.FREIGEGEBENE_UNTERLAGEN).toBeNull();
    expect(SB.SELBSTBUCHUNG_FREIGEGEBEN).toBe(false);
    expect(ANKER.ANNAHME_ANKER_DATEI).toBe("vertragsannahme-anker.json");
    expect(ANKER.ANNAHME_ANKER_FORMAT).toBe(1);
    expect(ANKER.ANNAHME_NULL_HASH).toBe("0".repeat(64));
  });
});

describe("V4-09-A: Deterministischer kanonischer SHA-256-Nachweis & Verkettung", () => {
  it("erzeugt deterministische Nachweise und kettet Folgeeinträge über vorgaengerHash", () => {
    const v = aktiverVertrag("r-synth", "m-synth");
    const k1 = ketteAnnahme([], "2026-12-23T10:00:00.000Z");
    const k2 = ketteKuendigung(k1, v, "2026-12-23T11:00:00.000Z", "2026-12-23");
    const k3 = ketteRuecknahme(k2, v, "2026-12-23T12:00:00.000Z", "2026-12-23");

    const n1a = ANKER.annahmeNachweisErstellen(k1, { vertragsId: "v-synth-1", zeitstempel: "2026-12-23T10:00:00Z" });
    const n1b = ANKER.annahmeNachweisErstellen(k1, { vertragsId: "v-synth-1", zeitstempel: "2026-12-23T11:00:00+01:00" });
    expect(n1a).toEqual(n1b);
    expect(n1a).toMatchObject({
      nr: 1,
      vertragsId: "v-synth-1",
      anzahl: 1,
      kopfHash: k1[0].hash,
      hashes: [k1[0].hash],
      zeitstempel: "2026-12-23T10:00:00.000Z",
      vorgaengerHash: ANKER.ANNAHME_NULL_HASH,
    });
    expect(n1a.versionsHash).toBe(ANKER.annahmeVersionsHash(k1));
    expect(ANKER.annahmeNachweisPruefen(n1a, { vertragsId: "v-synth-1", vorgaenger: null })).toEqual({ ok: true });

    const n2 = ANKER.annahmeNachweisErstellen(k2, { vertragsId: "v-synth-1", zeitstempel: "2026-12-23T11:00:00.000Z", vorgaenger: n1a });
    const n3 = ANKER.annahmeNachweisErstellen(k3, { vertragsId: "v-synth-1", zeitstempel: "2026-12-23T12:00:00.000Z", vorgaenger: n2 });
    expect(n2.nr).toBe(2);
    expect(n2.vorgaengerHash).toBe(n1a.nachweisHash);
    expect(n3.nr).toBe(3);
    expect(n3.vorgaengerHash).toBe(n2.nachweisHash);

    expect(ANKER.annahmeNachweisPruefen(n2, { vertragsId: "v-synth-1", vorgaenger: n1a })).toEqual({ ok: true });
    expect(ANKER.annahmeNachweisKettePruefen([n1a, n2, n3], { vertragsId: "v-synth-1" })).toEqual({ ok: true });
  });

  it("weist Manipulation an Vertrags-ID, Versions-Hash, Zeitstempel, Kopf-Hash, Zusatzfeld und Verkettung ab", () => {
    const v = aktiverVertrag("r-synth", "m-synth");
    const k1 = ketteAnnahme([], "2026-12-23T10:00:00.000Z");
    const k2 = ketteKuendigung(k1, v, "2026-12-23T11:00:00.000Z", "2026-12-23");
    const n1 = ANKER.annahmeNachweisErstellen(k1, { vertragsId: "v-synth-1", zeitstempel: "2026-12-23T10:00:00.000Z" });
    const n2 = ANKER.annahmeNachweisErstellen(k2, { vertragsId: "v-synth-1", zeitstempel: "2026-12-23T11:00:00.000Z", vorgaenger: n1 });

    expect(ANKER.annahmeNachweisPruefen({ ...n1, vertragsId: "v-fremd" }).ok).toBe(false);
    expect(ANKER.annahmeNachweisPruefen(n1, { vertragsId: "v-fremd" }).ok).toBe(false);
    expect(ANKER.annahmeNachweisPruefen({ ...n1, versionsHash: "f".repeat(64) }).ok).toBe(false);
    expect(ANKER.annahmeNachweisPruefen({ ...n1, kopfHash: "e".repeat(64) }).ok).toBe(false);
    expect(ANKER.annahmeNachweisPruefen({ ...n1, zeitstempel: "2026-12-23T10:00:01.000Z" }).ok).toBe(false);
    expect(ANKER.annahmeNachweisPruefen({ ...n1, extra: true }).ok).toBe(false);
    expect(ANKER.annahmeNachweisPruefen({ ...n1, nachweisHash: "1".repeat(64) }).ok).toBe(false);
    expect(ANKER.annahmeNachweisPruefen({ ...n2, vorgaengerHash: "2".repeat(64) }, { vorgaenger: n1 }).ok).toBe(false);

    // Falsche Reihenfolge / übersprungener Vorgänger / fremde Vertrags-ID in Kette
    expect(ANKER.annahmeNachweisKettePruefen([n2, n1]).ok).toBe(false);
    expect(ANKER.annahmeNachweisKettePruefen([n2]).ok).toBe(false);
    expect(ANKER.annahmeNachweisPruefen(n2, { vorgaenger: null }).ok).toBe(false);
    expect(ANKER.annahmeNachweisKettePruefen([n1, ANKER.annahmeNachweisErstellen(k2, { vertragsId: "v-synth-2", zeitstempel: "2026-12-23T11:00:00.000Z", vorgaenger: null })]).ok).toBe(false);
    // Ungültiger Kalender-Zeitstempel und leere/ungültige Vertrags-ID
    expect(() => ANKER.annahmeNachweisErstellen(k1, { vertragsId: "v-1", zeitstempel: "2026-02-30T10:00:00Z" })).toThrow(ANKER.VertragsannahmeAnkerFehler);
    expect(() => ANKER.annahmeNachweisErstellen(k1, { vertragsId: "v-1", zeitstempel: "2026-12-23" })).toThrow(ANKER.VertragsannahmeAnkerFehler);
    expect(() => ANKER.annahmeNachweisErstellen(k1, { vertragsId: "", zeitstempel: START_ZEIT })).toThrow(ANKER.VertragsannahmeAnkerFehler);
  });

  it("weist Rücksprung bei Zeitstempel, Länge und umgeschriebener Historie ab", () => {
    const v = aktiverVertrag("r-synth", "m-synth");
    const k1 = ketteAnnahme([], "2026-12-23T10:00:00.000Z");
    const k2 = ketteKuendigung(k1, v, "2026-12-23T11:00:00.000Z", "2026-12-23");
    const k1Andere = ketteAnnahme([], "2026-12-23T10:05:00.000Z");
    const k2Fork = ketteKuendigung(k1Andere, v, "2026-12-23T11:00:00.000Z", "2026-12-23");

    const n1 = ANKER.annahmeNachweisErstellen(k1, { vertragsId: "v-1", zeitstempel: "2026-12-23T10:00:00.000Z" });
    // Zeitstempel-Rücksprung
    expect(() => ANKER.annahmeNachweisErstellen(k2, { vertragsId: "v-1", zeitstempel: "2026-12-23T09:59:59.999Z", vorgaenger: n1 })).toThrow(/Zeitstempel/);
    // Gleiche Länge (nicht wachsend)
    expect(() => ANKER.annahmeNachweisErstellen(k1, { vertragsId: "v-1", zeitstempel: "2026-12-23T10:01:00.000Z", vorgaenger: n1 })).toThrow(/verlängert/);
    // Kürzung auf []
    expect(() => ANKER.annahmeNachweisErstellen([], { vertragsId: "v-1", zeitstempel: "2026-12-23T10:01:00.000Z", vorgaenger: n1 })).toThrow(/Kürzung|Rücksprung/);
    // Historien-Fork (Hash-Abweichung an Position 1)
    expect(() => ANKER.annahmeNachweisErstellen(k2Fork, { vertragsId: "v-1", zeitstempel: "2026-12-23T11:00:00.000Z", vorgaenger: n1 })).toThrow(/Hash-Abweichung/);
    // Manipulierte Eingabekette
    const kaputt = structuredClone(k1);
    kaputt[0].person = "fremd";
    expect(() => ANKER.annahmeVersionsHash(kaputt)).toThrow(ANKER.VertragsannahmeAnkerFehler);
    expect(() => ANKER.annahmeNachweisErstellen(kaputt, { vertragsId: "v-1", zeitstempel: START_ZEIT })).toThrow(ANKER.VertragsannahmeAnkerFehler);
  });
});

describe("V4-09-A: Leerzustand, Dateianker (HMAC-Siegel, kein Klartext) und Rücksprungschutz", () => {
  it("Leerzustand ohne Ankerdatei liefert ok:true, verankert:false; Anker auf Leerzustand schützt vor unbemerktem Fortschritt/Manipulation", async () => {
    const zustand = await neuesVerz("leer");
    const store = speicherAttrappe();

    const ohne = await ANKER.annahmeLesenVerankert(store, "raum-leer", "m1", { zustandVerz: zustand, pfeffer: PFEFFER });
    expect(ohne).toEqual({ ok: true, kette: [], verankert: false });
    expect(await readdir(zustand)).toEqual([]);

    // Explizite Verankerung des Leerzustands
    const leerAnker = await ANKER.annahmeAnkerSchreiben("raum-leer", "m1", [], { zustandVerz: zustand, pfeffer: PFEFFER });
    const k = ANKER.annahmeAnkerKennung("raum-leer", "m1", PFEFFER);
    expect(leerAnker.annahmen[k]).toMatchObject({ anzahl: 0, kopfHash: ANKER.ANNAHME_NULL_HASH, hashes: [] });
    expect((await ANKER.annahmeLesenVerankert(store, "raum-leer", "m1", { zustandVerz: zustand, pfeffer: PFEFFER }))).toEqual({ ok: true, kette: [], verankert: true });
    expect(store.daten.size).toBe(0);

    // Nachfolgende Annahme verlängert den Leerzustands-Anker sauber (nr: 1 -> nr: 2)
    const k1 = ketteAnnahme([]);
    vi.setSystemTime(new Date("2026-12-23T10:05:00.000Z"));
    await ANKER.annahmeSchreibenVerankert(store, "raum-leer", "m1", k1, { zustandVerz: zustand, pfeffer: PFEFFER });
    const danach = await ANKER.annahmeAnkerLesen({ zustandVerz: zustand, pfeffer: PFEFFER });
    expect(danach.annahmen[k].nachweise).toHaveLength(2);
    expect(danach.annahmen[k].nachweise[1].vorgaengerHash).toBe(danach.annahmen[k].nachweise[0].nachweisHash);
  });

  it("speichert mit 0600 ohne Klartext-Kennungen, ist idempotent und blockiert Manipulation, Rücksprung, Löschung & falschen Pfeffer", async () => {
    const zustand = await neuesVerz("datei");
    const store = speicherAttrappe();
    const raum = "raum-geheim-v409a";
    const mandant = "betrieb-geheim-42";
    const v = aktiverVertrag(raum, mandant);
    const k1 = ketteAnnahme([], "2026-12-23T10:00:00.000Z");
    const k2 = ketteKuendigung(k1, v, "2026-12-23T11:00:00.000Z", "2026-12-23");

    // Nicht-leere Kette im Store ohne Ankerdatei -> fail-closed
    await VA.annahmeSchreiben(store, raum, mandant, k1);
    const fehlt = await ANKER.annahmeLesenVerankert(store, raum, mandant, { zustandVerz: zustand, pfeffer: PFEFFER });
    expect(fehlt.ok).toBe(false);
    expect(fehlt.grund).toMatch(/Anker fehlt/);

    // Anker schreiben + Idempotenz (auch bei identischer Zeit)
    const a1 = await ANKER.annahmeAnkerSchreiben(raum, mandant, k1, { zustandVerz: zustand, pfeffer: PFEFFER });
    const a1Repeat = await ANKER.annahmeAnkerSchreiben(raum, mandant, k1, { zustandVerz: zustand, pfeffer: PFEFFER });
    expect(a1Repeat).toEqual(a1);
    expect((await ANKER.annahmeLesenVerankert(store, raum, mandant, { zustandVerz: zustand, pfeffer: PFEFFER }))).toMatchObject({ ok: true, verankert: true });

    const ankerDatei = path.join(zustand, ANKER.ANNAHME_ANKER_DATEI);
    const rohText = await readFile(ankerDatei, "utf8");
    expect(rohText).not.toContain(raum);
    expect(rohText).not.toContain(mandant);
    expect(rohText).not.toContain("leitung-synth-1");
    expect(rohText).not.toContain(PFEFFER);
    if (process.platform !== "win32") {
      expect((await stat(ankerDatei)).mode & 0o777).toBe(0o600);
    }

    // Backdating beim idempotenten Wiederaufruf -> abgewiesen
    await expect(ANKER.annahmeAnkerSchreiben(raum, mandant, k1, {
      zustandVerz: zustand,
      pfeffer: PFEFFER,
      am: "2026-12-23T09:59:00.000Z",
    })).rejects.toThrow(/Zeitstempel/);

    // Fortschreibung auf k2
    vi.setSystemTime(new Date("2026-12-23T11:00:00.000Z"));
    await ANKER.annahmeSchreibenVerankert(store, raum, mandant, k2, { zustandVerz: zustand, pfeffer: PFEFFER });
    expect((await ANKER.annahmeLesenVerankert(store, raum, mandant, { zustandVerz: zustand, pfeffer: PFEFFER })).kette).toHaveLength(2);

    // Rücksprung im Store (k1 gegen Anker mit k2) -> fail-closed
    const schluessel = `vertragsannahme:${raum}:${mandant}`;
    await store.setJSON(schluessel, { eintraege: k1 });
    expect((await ANKER.annahmeLesenVerankert(store, raum, mandant, { zustandVerz: zustand, pfeffer: PFEFFER })).ok).toBe(false);
    await expect(ANKER.annahmeAnkerSchreiben(raum, mandant, k1, { zustandVerz: zustand, pfeffer: PFEFFER })).rejects.toThrow(/Kürzung|Rücksprung/);

    // Gelöschter Store-Eintrag bei vorhandenem Anker -> fail-closed
    await store.delete(schluessel);
    expect((await ANKER.annahmeLesenVerankert(store, raum, mandant, { zustandVerz: zustand, pfeffer: PFEFFER })).ok).toBe(false);

    // Reihenfolge-Manipulation im Store (Eintrag 2 vor Eintrag 1) -> fail-closed
    await store.setJSON(schluessel, { eintraege: [k2[1], k2[0]] });
    expect((await ANKER.annahmeLesenVerankert(store, raum, mandant, { zustandVerz: zustand, pfeffer: PFEFFER })).ok).toBe(false);

    // Falscher Pfeffer -> Siegel schlägt fehl
    await store.setJSON(schluessel, { eintraege: k2 });
    const falschP = await ANKER.annahmeLesenVerankert(store, raum, mandant, { zustandVerz: zustand, pfeffer: ANDERER_PFEFFER });
    expect(falschP.ok).toBe(false);
    expect(falschP.grund).toMatch(/Siegel/);

    // Manipulierte Ankerdatei (inkonsistenter kopfHash & korruptes JSON) -> fail-closed, nie still überschrieben
    const parsed = JSON.parse(await readFile(ankerDatei, "utf8"));
    const k = ANKER.annahmeAnkerKennung(raum, mandant, PFEFFER);
    parsed.annahmen[k].kopfHash = "f".repeat(64);
    await writeFile(ankerDatei, JSON.stringify(parsed));
    expect((await ANKER.annahmeLesenVerankert(store, raum, mandant, { zustandVerz: zustand, pfeffer: PFEFFER })).ok).toBe(false);
    await expect(ANKER.annahmeAnkerSchreiben(raum, mandant, k2, { zustandVerz: zustand, pfeffer: PFEFFER })).rejects.toThrow(ANKER.VertragsannahmeAnkerFehler);

    await writeFile(ankerDatei, "{kaputt");
    expect((await ANKER.annahmeLesenVerankert(store, raum, mandant, { zustandVerz: zustand, pfeffer: PFEFFER })).ok).toBe(false);
    expect(await readFile(ankerDatei, "utf8")).toBe("{kaputt");
  });

  it("weist vorhandene Ankerdatei mit lockeren Rechten (0644) fail-closed ab", async () => {
    const zustand = await neuesVerz("mode");
    const store = speicherAttrappe();
    const k1 = ketteAnnahme([], "2026-12-23T10:00:00.000Z");
    const ankerDatei = path.join(zustand, ANKER.ANNAHME_ANKER_DATEI);

    await ANKER.annahmeSchreibenVerankert(store, "r-mode", "m1", k1, { zustandVerz: zustand, pfeffer: PFEFFER });
    expect((await ANKER.annahmeLesenVerankert(store, "r-mode", "m1", { zustandVerz: zustand, pfeffer: PFEFFER })).ok).toBe(true);

    if (process.platform !== "win32") {
      await chmod(ankerDatei, 0o644);
      const vor = await readFile(ankerDatei, "utf8");
      await expect(ANKER.annahmeAnkerLesen({ zustandVerz: zustand, pfeffer: PFEFFER })).rejects.toThrow(/Dateirechte/);
      const lesen = await ANKER.annahmeLesenVerankert(store, "r-mode", "m1", { zustandVerz: zustand, pfeffer: PFEFFER });
      expect(lesen.ok).toBe(false);
      expect(lesen.grund).toMatch(/Dateirechte/);
      await expect(ANKER.annahmeAnkerSchreiben("r-mode", "m1", k1, { zustandVerz: zustand, pfeffer: PFEFFER })).rejects.toThrow(/Dateirechte/);
      expect(await readFile(ankerDatei, "utf8")).toBe(vor);
    }
  });

  it("weist neu gültig gesiegelte, aber inhaltlich inkonsistente Ankerdatei ab und prüft Siegel vor Inhalt", async () => {
    const zustand = await neuesVerz("resigned");
    const store = speicherAttrappe();
    const k1 = ketteAnnahme([], "2026-12-23T10:00:00.000Z");
    const ankerDatei = path.join(zustand, ANKER.ANNAHME_ANKER_DATEI);

    await ANKER.annahmeSchreibenVerankert(store, "r-resign", "m1", k1, { zustandVerz: zustand, pfeffer: PFEFFER });
    const k = ANKER.annahmeAnkerKennung("r-resign", "m1", PFEFFER);
    const manipuliert = JSON.parse(await readFile(ankerDatei, "utf8"));
    manipuliert.annahmen[k].kopfHash = "f".repeat(64);
    manipuliert.siegel = ANKER.annahmeAnkerSiegel(manipuliert, PFEFFER);

    // Gültiges HMAC-Siegel, aber inkonsistenter kopfHash -> fail-closed
    expect(() => ANKER.annahmeAnkerValidieren(manipuliert, { pfeffer: PFEFFER })).toThrow(/inkonsistent/);
    await writeFile(ankerDatei, JSON.stringify(manipuliert), { mode: 0o600 });
    await expect(ANKER.annahmeAnkerLesen({ zustandVerz: zustand, pfeffer: PFEFFER })).rejects.toThrow(/inkonsistent/);
    const erg = await ANKER.annahmeLesenVerankert(store, "r-resign", "m1", { zustandVerz: zustand, pfeffer: PFEFFER });
    expect(erg.ok).toBe(false);
    expect(erg.grund).toMatch(/inkonsistent/);

    // Falsches Siegel bei kaputtem Inhalt -> Siegelprüfung feuert VOR der Inhaltsprüfung
    const fremdInhalt = { fassung: 999, kaputt: true, siegel: "0".repeat(64) };
    expect(() => ANKER.annahmeAnkerValidieren(fremdInhalt, { pfeffer: PFEFFER })).toThrow(/Siegel/);
  });

  it("verweigert fehlenden Pfeffer, überlappende Verzeichnisse (inkl. Symlink) und rollt Store bei Ankerfehler zurück", async () => {
    const daten = await neuesVerz("ov-daten");
    const aussen = await neuesVerz("ov-aussen");
    const zustand = await neuesVerz("ov-zustand");
    const link = path.join(aussen, "link-daten");
    await symlink(daten, link);
    const store = speicherAttrappe();
    const k1 = ketteAnnahme([]);
    const k2 = ketteAnnahme(k1, "2026-12-23T10:10:00.000Z", FREI_V2);

    // Fehlendes CENTRIC_PFEFFER (sowohl direkt als auch über Umgebung)
    await expect(ANKER.annahmeAnkerSchreiben("r1", "m1", k1, { zustandVerz: zustand, pfeffer: "" })).rejects.toThrow(/PFEFFER|Pfeffer/);
    process.env.CENTRIC_DATEN = daten;
    process.env.CENTRIC_ZUSTAND = zustand;
    await expect(ANKER.annahmeAnkerPfad()).rejects.toThrow(/CENTRIC_PFEFFER/);

    // Überlappendes CENTRIC_ZUSTAND
    process.env.CENTRIC_PFEFFER = PFEFFER;
    for (const bad of [daten, path.join(daten, "zustand"), link]) {
      process.env.CENTRIC_ZUSTAND = bad;
      await expect(ANKER.annahmeAnkerPfad()).rejects.toThrow(/liegt in der Ablage/);
      expect((await ANKER.annahmeLesenVerankert(store, "r1", "m1", { mitAnker: true })).ok).toBe(false);
    }

    // Store-Schreibfehler lässt Anker unberührt
    const ankerPfad = path.join(zustand, "rollen.json");
    const kaputtStore = {
      get: async (k) => store.get(k),
      setJSON: async () => { throw new Error("Store kaputt"); },
      delete: async (k) => store.delete(k),
    };
    await expect(ANKER.annahmeSchreibenVerankert(kaputtStore, "r1", "m1", k1, { ankerPfad, pfeffer: PFEFFER })).rejects.toThrow("Store kaputt");
    expect(await ANKER.annahmeAnkerLesen({ ankerPfad, pfeffer: PFEFFER })).toBeNull();

    // Reguläres Schreiben von k1, dann Anker-Schreibfehler bei k2 (Pfad ist Verzeichnis) -> Store rollt auf k1 zurück
    await ANKER.annahmeSchreibenVerankert(store, "r1", "m1", k1, { ankerPfad, pfeffer: PFEFFER });
    await expect(ANKER.annahmeSchreibenVerankert(store, "r1", "m1", k2, { ankerPfad: zustand, pfeffer: PFEFFER })).rejects.toThrow(ANKER.VertragsannahmeAnkerFehler);
    expect((await VA.annahmeLesen(store, "r1", "m1")).kette).toHaveLength(1);
  });
});

describe("V4-09-A: Parallelität (kein Lost-Update, deterministische Reihenfolge, Fork-Abweisung)", () => {
  it("serialisiert parallele Schreibvorgänge mehrerer Betriebe und derselben Kette ohne Datenverlust", async () => {
    const zustand = await neuesVerz("parallel");
    const store = speicherAttrappe();
    const opt = { zustandVerz: zustand, pfeffer: PFEFFER };

    // 5 verschiedene Betriebe parallel verankern
    const betriebe = ["m1", "m2", "m3", "m4", "m5"];
    await Promise.all(betriebe.map((m, i) => {
      const k = ketteAnnahme([], `2026-12-23T10:00:0${i}.000Z`);
      return ANKER.annahmeSchreibenVerankert(store, "r-par", m, k, opt);
    }));
    const ankerAlle = await ANKER.annahmeAnkerLesen(opt);
    expect(Object.keys(ankerAlle.annahmen)).toHaveLength(betriebe.length);
    for (const m of betriebe) {
      expect((await ANKER.annahmeLesenVerankert(store, "r-par", m, opt))).toMatchObject({ ok: true, verankert: true });
    }

    // Parallele Verlängerung vs. Fork auf demselben Betrieb (m1)
    const k1 = (await VA.annahmeLesen(store, "r-par", "m1")).kette;
    const v = aktiverVertrag("r-par", "m1");
    const k2 = ketteKuendigung(k1, v, "2026-12-23T10:10:00.000Z", "2026-12-23");
    const k1Fork = ketteAnnahme([], "2026-12-23T10:11:00.000Z");

    const ergebnisse = await Promise.allSettled([
      ANKER.annahmeSchreibenVerankert(store, "r-par", "m1", k2, opt),
      ANKER.annahmeSchreibenVerankert(store, "r-par", "m1", k1Fork, opt),
    ]);
    expect(ergebnisse[0].status).toBe("fulfilled");
    expect(ergebnisse[1].status).toBe("rejected");

    const nachPar = await ANKER.annahmeLesenVerankert(store, "r-par", "m1", opt);
    expect(nachPar.ok).toBe(true);
    expect(nachPar.verankert).toBe(true);
    expect(nachPar.kette).toEqual(k2);

    // Nach dem parallelen Lauf bleibt die gesamte Nachweiskette lückenlos
    const finalAnker = await ANKER.annahmeAnkerLesen(opt);
    const keyM1 = ANKER.annahmeAnkerKennung("r-par", "m1", PFEFFER);
    expect(ANKER.annahmeNachweisKettePruefen(finalAnker.annahmen[keyM1].nachweise, { vertragsId: keyM1 })).toEqual({ ok: true });
    expect(finalAnker.annahmen[keyM1].nachweise).toHaveLength(2);
  });
});

describe("V4-09-A: Operative Selbstprüfung (nur lesend, fail-closed, ohne Pfade/Secrets)", () => {
  it("meldet unkonfiguriert, fehlenden Pfeffer, Überlappung (inkl. Symlink) und legt bei fehlender Datei nichts an", async () => {
    const unkonf = await ANKER.annahmeAnkerSelbstpruefung();
    expect(unkonf).toMatchObject({ ok: false, stufe: "warnung", konfiguriert: false, code: "ANKER_NICHT_KONFIGURIERT" });

    const basis = await neuesVerz("selbst-basis");
    const nichtDa = path.join(basis, "noch-nicht-da");
    const keinPfeffer = await ANKER.annahmeAnkerSelbstpruefung({ zustandVerz: nichtDa });
    expect(keinPfeffer).toMatchObject({ ok: false, stufe: "kritisch", konfiguriert: true, pfefferVorhanden: false, code: "ANKER_PFEFFER_FEHLT" });

    const fehlend = await ANKER.annahmeAnkerSelbstpruefung({ zustandVerz: nichtDa, pfeffer: PFEFFER });
    expect(fehlend).toMatchObject({ ok: true, stufe: "ok", vorhanden: false, verzeichnisSchreibbar: true, code: "ANKER_OK" });
    expect(await readdir(basis)).toEqual([]); // rein lesend: nichts angelegt
    expect(JSON.stringify(fehlend)).not.toContain(basis);
    expect(JSON.stringify(fehlend)).not.toContain(PFEFFER);

    const fehlendPflicht = await ANKER.annahmeAnkerSelbstpruefung({ zustandVerz: nichtDa, pfeffer: PFEFFER, erwarteDatei: true });
    expect(fehlendPflicht).toMatchObject({ ok: false, stufe: "kritisch", vorhanden: false, code: "ANKER_DATEI_FEHLT" });

    const daten = await neuesVerz("selbst-daten");
    const link = path.join(basis, "daten-link");
    await symlink(daten, link);
    process.env.CENTRIC_DATEN = daten;
    process.env.CENTRIC_ZUSTAND = link;
    process.env.CENTRIC_PFEFFER = PFEFFER;
    const ueberlapp = await ANKER.annahmeAnkerSelbstpruefung();
    expect(ueberlapp).toMatchObject({ ok: false, stufe: "kritisch", code: "ANKER_UEBERLAPPUNG" });
    expect(JSON.stringify(ueberlapp)).not.toContain(daten);
    expect(JSON.stringify(ueberlapp)).not.toContain(link);
    expect(JSON.stringify(ueberlapp)).not.toContain(PFEFFER);
  });

  it("prüft 0600-Dateirechte, Verzeichnisrechte, Symlink/Verzeichnis-Falle, Siegel, Nachweiskette und Store-Abgleich ohne Datenleck", async () => {
    const zustand = await neuesVerz("selbst-ok");
    const store = speicherAttrappe();
    const raum = "raum-geheim-diag";
    const mandant = "betrieb-geheim-99";
    const v = aktiverVertrag(raum, mandant);
    const k1 = ketteAnnahme([], "2026-12-23T10:00:00.000Z");
    const k2 = ketteKuendigung(k1, v, "2026-12-23T11:00:00.000Z", "2026-12-23");
    const opt = { zustandVerz: zustand, pfeffer: PFEFFER };
    const ankerDatei = path.join(zustand, ANKER.ANNAHME_ANKER_DATEI);

    await ANKER.annahmeSchreibenVerankert(store, raum, mandant, k1, opt);
    const ok = await ANKER.annahmeAnkerSelbstpruefung({ ...opt, store });
    expect(ok).toMatchObject({
      ok: true,
      stufe: "ok",
      code: "ANKER_OK",
      konfiguriert: true,
      vorhanden: true,
      pfefferVorhanden: true,
      dateiTypOk: true,
      dateiRechteOk: true,
      dateiSchreibbar: true,
      verzeichnisSchreibbar: true,
      verzeichnisRechteOk: true,
      siegelOk: true,
      ketteOk: true,
      eintraege: 1,
      nachweise: 1,
      aktualisiert: START_ZEIT,
      abgleich: { synchron: 1, abweichend: 0, nurImSpeicher: 0, nurImAnker: 0, beschaedigt: 0 },
    });
    expect(Object.isFrozen(ok)).toBe(true);
    expect(Object.isFrozen(ok.abgleich)).toBe(true);
    const text = JSON.stringify(ok);
    for (const geheim of [zustand, PFEFFER, raum, mandant, "leitung-synth-1", ANKER.annahmeAnkerKennung(raum, mandant, PFEFFER)]) {
      expect(text).not.toContain(geheim);
    }

    // Store-Abgleich: Store weiter als Anker -> abweichend; zweiter Betrieb nur im Store -> nurImSpeicher; gelöscht -> nurImAnker; korrupt -> beschaedigt
    await VA.annahmeSchreiben(store, raum, mandant, k2);
    expect(await ANKER.annahmeAnkerSelbstpruefung({ ...opt, store })).toMatchObject({
      ok: false, stufe: "kritisch", code: "ANKER_ABWEICHEND",
      abgleich: { synchron: 0, abweichend: 1, nurImSpeicher: 0, nurImAnker: 0, beschaedigt: 0 },
    });
    await VA.annahmeSchreiben(store, raum, "m2-unverankert", k1);
    expect(await ANKER.annahmeAnkerSelbstpruefung({ ...opt, store })).toMatchObject({
      ok: false, stufe: "kritisch", code: "ANKER_ABWEICHEND",
      abgleich: { synchron: 0, abweichend: 1, nurImSpeicher: 1, nurImAnker: 0, beschaedigt: 0 },
    });
    await store.delete(`vertragsannahme:${raum}:${mandant}`);
    await store.delete(`vertragsannahme:${raum}:m2-unverankert`);
    expect(await ANKER.annahmeAnkerSelbstpruefung({ ...opt, store })).toMatchObject({
      ok: false, stufe: "kritisch", code: "ANKER_ABWEICHEND",
      abgleich: { synchron: 0, abweichend: 0, nurImSpeicher: 0, nurImAnker: 1, beschaedigt: 0 },
    });
    await store.setJSON("vertragsannahme:kaputt:m1", { eintraege: [{ kaputt: true }] });
    expect(await ANKER.annahmeAnkerSelbstpruefung({ ...opt, store })).toMatchObject({
      ok: false, stufe: "kritisch", code: "ANKER_ABWEICHEND",
      abgleich: { synchron: 0, abweichend: 0, nurImSpeicher: 0, nurImAnker: 1, beschaedigt: 1 },
    });

    // Falscher Pfeffer -> ANKER_SIEGEL_UNGUELTIG
    expect(await ANKER.annahmeAnkerSelbstpruefung({ zustandVerz: zustand, pfeffer: ANDERER_PFEFFER })).toMatchObject({
      ok: false, stufe: "kritisch", code: "ANKER_SIEGEL_UNGUELTIG", siegelOk: false,
    });

    // Neu gesiegelte inkonsistente Ankerdatei -> ANKER_INKONSISTENT; kaputte Nachweiskette -> ANKER_KETTE_UNGUELTIG
    const k = ANKER.annahmeAnkerKennung(raum, mandant, PFEFFER);
    const ink = JSON.parse(await readFile(ankerDatei, "utf8"));
    ink.annahmen[k].kopfHash = "f".repeat(64);
    ink.siegel = ANKER.annahmeAnkerSiegel(ink, PFEFFER);
    await writeFile(ankerDatei, JSON.stringify(ink), { mode: 0o600 });
    expect(await ANKER.annahmeAnkerSelbstpruefung(opt)).toMatchObject({
      ok: false, stufe: "kritisch", code: "ANKER_INKONSISTENT", siegelOk: true, ketteOk: false,
    });

    const kapKette = JSON.parse(await readFile(ankerDatei, "utf8"));
    kapKette.annahmen[k].kopfHash = kapKette.annahmen[k].nachweise[0].kopfHash;
    kapKette.annahmen[k].nachweise[0].nr = 2;
    kapKette.siegel = ANKER.annahmeAnkerSiegel(kapKette, PFEFFER);
    await writeFile(ankerDatei, JSON.stringify(kapKette), { mode: 0o600 });
    expect(await ANKER.annahmeAnkerSelbstpruefung(opt)).toMatchObject({
      ok: false, stufe: "kritisch", code: "ANKER_KETTE_UNGUELTIG", siegelOk: true, ketteOk: false,
    });

    // Kaputtes JSON -> ANKER_BESCHAEDIGT
    await writeFile(ankerDatei, "{kaputt", { mode: 0o600 });
    expect(await ANKER.annahmeAnkerSelbstpruefung(opt)).toMatchObject({
      ok: false, stufe: "kritisch", code: "ANKER_BESCHAEDIGT", siegelOk: false, ketteOk: false,
    });

    // Dateirechte (0644 / 0400 / 0700) und Verzeichnisrechte (0777)
    if (process.platform !== "win32") {
      await chmod(ankerDatei, 0o644);
      expect(await ANKER.annahmeAnkerSelbstpruefung(opt)).toMatchObject({
        ok: false, stufe: "kritisch", code: "ANKER_DATEIRECHTE_ZU_OFFEN", dateiRechteOk: false,
      });
      await chmod(ankerDatei, 0o400);
      expect(await ANKER.annahmeAnkerSelbstpruefung(opt)).toMatchObject({
        ok: false, stufe: "kritisch", code: "ANKER_DATEIRECHTE_UNGUELTIG", dateiRechteOk: false, dateiSchreibbar: false,
      });
      await chmod(ankerDatei, 0o700);
      expect(await ANKER.annahmeAnkerSelbstpruefung(opt)).toMatchObject({
        ok: false, stufe: "kritisch", code: "ANKER_DATEIRECHTE_UNGUELTIG", dateiRechteOk: false,
      });
      await chmod(ankerDatei, 0o600);
      await chmod(zustand, 0o777);
      expect(await ANKER.annahmeAnkerSelbstpruefung(opt)).toMatchObject({
        ok: false, stufe: "kritisch", code: "ANKER_VERZEICHNIS_ZU_OFFEN", verzeichnisRechteOk: false,
      });
      await chmod(zustand, 0o700);
    }

    // Symlink und Verzeichnis am Ankerpfad
    const symVerz = await neuesVerz("selbst-sym");
    const symZiel = path.join(symVerz, ANKER.ANNAHME_ANKER_DATEI);
    await symlink(ankerDatei, symZiel);
    expect(await ANKER.annahmeAnkerSelbstpruefung({ zustandVerz: symVerz, pfeffer: PFEFFER })).toMatchObject({
      ok: false, stufe: "kritisch", code: "ANKER_SYMLINK", dateiTypOk: false,
    });

    const dirVerz = await neuesVerz("selbst-dir");
    await mkdir(path.join(dirVerz, ANKER.ANNAHME_ANKER_DATEI), { mode: 0o700 });
    expect(await ANKER.annahmeAnkerSelbstpruefung({ zustandVerz: dirVerz, pfeffer: PFEFFER })).toMatchObject({
      ok: false, stufe: "kritisch", code: "ANKER_KEINE_DATEI", dateiTypOk: false,
    });
  });
});
