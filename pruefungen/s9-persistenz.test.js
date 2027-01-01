/* ==========================================================================
   S-9-Persistenz: Verankerte Löschfreigaben, Sperren, Löschbuch-Nachweise,
   zweckgebundene Kontaktsnapshots und fail-closed Invarianten.
   ========================================================================== */
// zeit-ok: feste synthetische Uhrzeit über vi.useFakeTimers (nur Date).
import { describe, it, expect, beforeAll, afterAll, beforeEach, vi } from "vitest";
import { createHash } from "node:crypto";
import { mkdtemp, rm, readFile, writeFile, stat, chmod, symlink, unlink } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const PFEFFER = "pfeffer-s9-persist-nur-synthetisch-0123456789";
const ANDERER_PFEFFER = "anderer-pfeffer-s9-persist-synth-9876543210";
const HEUTE_ISO = "2027-03-10T10:00:00.000Z";
const RAUM = "kunde-s9-synth";
const MANDANT = "m-s9-1";
const RAUM_OHNE_PILOT = "kunde-s9-nonpilot";
const MANDANT_OHNE_PILOT = "m-s9-np";

const ENV_SCHLUESSEL = [
  "CENTRIC_DATEN",
  "CENTRIC_ZUSTAND",
  "CENTRIC_PFEFFER",
  "CENTRIC_VERTRAGSDATEN",
  "CENTRIC_VERTRAGSBENACHRICHTIGUNG",
  "CENTRIC_DATENSCHUTZLAUF",
  "CENTRIC_LOESCHBUCH",
];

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

function pilotProfil(mandantId) {
  return {
    mandantId,
    hauptkontakt: { id: "p-haupt", kanal: "email", adresseRef: "haupt-ref" },
    vertretung: { id: "p-vertr", kanal: "email", adresseRef: "vertr-ref" },
    vertragsempfaenger: {
      id: "p-vertrag",
      kanal: "email",
      adresseRef: "vertrag-ref",
      ausdruecklichBenannt: true,
      benanntAm: "2026-11-01",
      benanntDurch: "betreiber-synth",
      getrenntVonRechnungsempfaenger: true,
    },
    exportberechtigte: [{
      id: "p-haupt",
      kanal: "email",
      adresseRef: "haupt-ref",
      ausdruecklichBenannt: true,
      benanntAm: "2026-11-01",
      benanntDurch: "betreiber-synth",
    }],
    loeschberechtigte: [{
      id: "p-haupt",
      kanal: "email",
      adresseRef: "haupt-ref",
      ausdruecklichBenannt: true,
      benanntAm: "2026-11-01",
      benanntDurch: "betreiber-synth",
    }],
  };
}

function antragFuer(mandantId) {
  return {
    mandantId,
    berechtigtePersonId: "p-haupt",
    primaerKanal: "email",
    bestaetigungsKanal: "telefon",
    zweiterKontaktwegBestaetigt: true,
    bestaetigtAm: "2027-03-08T10:00:00.000Z",
    bestaetigungsRef: "ref-s9-001",
  };
}

let wurzelDaten;
let wurzelZustand;
let gesicherteEnv;
let S9;
let VS;
let VSA;
let LESER;
let LAUF;
let VB;
let LB;
let RR;
let BR;
let LR;

function baueVertragPruefung(raum, mandantId, { mitPilot = true } = {}) {
  const v0 = VS.vertragAnlegen({
    raum,
    mandantId,
    heute: "2026-11-01",
    durch: "betreiber-synth",
    ...(mitPilot ? { pilotRichtlinie: pilotProfil(mandantId) } : {}),
  });
  expect(v0.ok).toBe(true);
  const v1 = VS.statusWechseln(v0.vertrag, {
    nach: "aktiv", am: "2026-11-01", heute: "2026-11-01", durch: "betreiber-synth", vertragsbeginn: "2026-11-01",
  });
  const v2 = VS.statusWechseln(v1.vertrag, {
    nach: "gekuendigt", am: "2026-12-01", heute: "2026-12-01", durch: "betreiber-synth", vertragsendeAm: "2027-01-05",
  });
  const v3 = VS.statusWechseln(v2.vertrag, {
    nach: "vertragsende", am: "2027-01-05", heute: "2027-01-05", durch: "betreiber-synth",
  });
  const v4 = VS.statusWechseln(v3.vertrag, {
    nach: "abwicklung", am: "2027-01-06", heute: "2027-01-06", durch: "betreiber-synth",
  });
  const v5 = VS.statusWechseln(v4.vertrag, {
    nach: "pruefung", am: "2027-02-05", heute: "2027-02-05", durch: "betreiber-synth",
  });
  expect(v5.ok).toBe(true);
  return v5.vertrag;
}

async function schreibeLoeschbuch(store, eintraege = []) {
  const buch = LB.loeschbuchNeu();
  for (const e of eintraege) {
    LB.eintragAnhaengen(buch, e.daten, e.am, PFEFFER);
  }
  const fertig = await LB.loeschbuchSchreiben(wurzelZustand, buch, { pfeffer: PFEFFER });
  await store.setJSON(LB.LOESCHBUCH_ANKER, { id: fertig.id });
  return fertig;
}

describe("S-9-Persistenz — Anker, Sperren, Löschbuch-Nachweise & Invarianten", () => {
  beforeAll(async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date(HEUTE_ISO));
    gesicherteEnv = Object.fromEntries(ENV_SCHLUESSEL.map((k) => [k, process.env[k]]));
    wurzelDaten = await mkdtemp(path.join(tmpdir(), "centric-s9-daten-"));
    wurzelZustand = await mkdtemp(path.join(tmpdir(), "centric-s9-zustand-"));
    process.env.CENTRIC_DATEN = wurzelDaten;
    process.env.CENTRIC_ZUSTAND = wurzelZustand;
    process.env.CENTRIC_PFEFFER = PFEFFER;
    process.env.CENTRIC_VERTRAGSDATEN = "true";
    process.env.CENTRIC_VERTRAGSBENACHRICHTIGUNG = "true";
    process.env.CENTRIC_DATENSCHUTZLAUF = "an";
    process.env.CENTRIC_LOESCHBUCH = "true";

    S9 = await import("../server/lib/s9-ablage.mjs");
    VS = await import("../server/lib/vertragsstatus.mjs");
    VSA = await import("../server/lib/vertragsstatus-ablage.mjs");
    LESER = await import("../server/lib/vertragsereignis-s9-leser.mjs");
    LAUF = await import("../server/lib/vertragsereignis-lauf.mjs");
    VB = await import("../server/lib/vertrags-benachrichtigung.mjs");
    LB = await import("../server/lib/loeschbuch.mjs");
    RR = await import("../server/lib/regelregister.mjs");
    BR = await import("../server/lib/betriebs-richtlinien.mjs");
    LR = await import("../server/lib/loeschregeln.mjs");
    LB.loeschbuchErfassungSetzen(true);
  });

  beforeEach(async () => {
    vi.setSystemTime(new Date(HEUTE_ISO));
    for (const datei of [S9.S9_ANKER_DATEI, VSA.VERTRAG_ANKER_DATEI, LB.LOESCHBUCH_DATEI]) {
      await rm(path.join(wurzelZustand, datei), { force: true }).catch(() => {});
    }
  });

  afterAll(async () => {
    LB?.loeschbuchErfassungSetzen(undefined);
    for (const k of ENV_SCHLUESSEL) {
      if (gesicherteEnv[k] === undefined) delete process.env[k];
      else process.env[k] = gesicherteEnv[k];
    }
    vi.useRealTimers();
    await rm(wurzelDaten, { recursive: true, force: true }).catch(() => {});
    await rm(wurzelZustand, { recursive: true, force: true }).catch(() => {});
  });

  it("harte Schutzkonstanten und Rechtstext-Ausgabe bleiben unverändert", async () => {
    expect(RR.LOESCHWIRKUNG_FREIGEGEBEN).toBe(false);
    expect(VB.VERTRAGS_LOESCHLAUF_AKTIV).toBe(false);
    expect(VS.VERTRAG_FELDER_OHNE_PERSONEN).toBe(true);
    const rtPfad = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "src/lib/rechtstext-ausgabe.json");
    const rt = await readFile(rtPfad, "utf8");
    expect(JSON.parse(rt)).toEqual({ stand: null, dateien: {}, agb: null, avv: null });
    expect(LR.LOESCHREGELN.vertragsKommunikation.regelId).toBe("AUFB-VERTRAG-KOMM-01");
    expect(LR.LOESCHREGELN.vertragsKommunikation.status).toBe("vorlaeufig");
    expect(LR.LOESCHREGELN.vertragsKommunikation.arten.some((a) => a.includes("s9:*"))).toBe(true);
    expect(LR.LOESCHREGELN.vertragsKommunikation.arten.some((a) => a.includes("s9kontakt:*"))).toBe(true);
  });

  it("quelle=null bleibt auch bei vollständigem Vertrag und Löschbuch fail-closed", async () => {
    const store = speicherAttrappe();
    const v = baueVertragPruefung(RAUM, MANDANT);
    await VSA.vertragSchreiben(store, v, { mitAnker: true });
    await schreibeLoeschbuch(store, [{ daten: { art: "raum", raum: RAUM }, am: "2027-03-10" }]);
    const leser = LESER.erstelleVertragsereignisS9Leser(store);
    const erg = await leser({
      raum: RAUM,
      mandantId: MANDANT,
      vorgangId: VS.kuendigungsVorgangId(v),
      anker: v.historie.at(-1).hash,
    });
    expect(erg).toBeNull();
  });

  it("Anker-Integrität: 0600, kein Klartext, Manipulation, Symlink, Rollback und falscher Pfeffer", async () => {
    const store = speicherAttrappe();
    const v = baueVertragPruefung(RAUM, MANDANT);
    await VSA.vertragSchreiben(store, v, { mitAnker: true });
    await schreibeLoeschbuch(store);
    const vorgangId = VS.kuendigungsVorgangId(v);
    const anker = v.historie.at(-1).hash;

    const gen = await S9.s9GenehmigungSpeichern(store, {
      raum: RAUM,
      mandantId: MANDANT,
      vorgangId,
      anker,
      am: "2027-03-08",
      durch: "betreiber-synth",
      vermerk: "Aufbewahrung und Frist geprueft",
      zulaessigAm: "2027-03-08",
      antrag: antragFuer(MANDANT),
      hauptkontakt: { personId: "p-haupt", email: "Haupt@Example.Invalid" },
      vertretung: { personId: "p-vertr", email: "Vertr@Example.Invalid" },
    });
    expect(gen.ok).toBe(true);

    const ankerDatei = path.join(wurzelZustand, S9.S9_ANKER_DATEI);
    const rohAnker = await readFile(ankerDatei, "utf8");
    expect(rohAnker).not.toContain(RAUM);
    expect(rohAnker).not.toContain(MANDANT);
    expect(rohAnker).not.toContain("example.invalid");
    expect(rohAnker).not.toContain("Aufbewahrung");
    if (process.platform !== "win32") {
      const st = await stat(ankerDatei);
      expect(st.mode & 0o777).toBe(0o600);
    }

    const quelle = S9.erstelleS9AblageQuelle(store);
    expect((await quelle({ raum: RAUM, mandantId: MANDANT, vorgangId, anker }))?.freigegeben).toBe(true);

    // Falscher Pfeffer
    expect((await S9.s9LesenVerankert(store, RAUM, MANDANT, { mitAnker: true, pfeffer: ANDERER_PFEFFER })).ok).toBe(false);

    // Manipuliertes Siegel
    const geparsed = JSON.parse(rohAnker);
    await writeFile(ankerDatei, JSON.stringify({ ...geparsed, aktualisiert: "2027-03-10T11:00:00.000Z" }), { mode: 0o600 });
    expect((await S9.s9LesenVerankert(store, RAUM, MANDANT)).ok).toBe(false);
    expect(await quelle({ raum: RAUM, mandantId: MANDANT, vorgangId, anker })).toBeNull();

    // Zu offene Dateirechte (0644)
    await writeFile(ankerDatei, rohAnker, { mode: 0o600 });
    if (process.platform !== "win32") {
      await chmod(ankerDatei, 0o644);
      expect((await S9.s9LesenVerankert(store, RAUM, MANDANT)).ok).toBe(false);
      expect(await quelle({ raum: RAUM, mandantId: MANDANT, vorgangId, anker })).toBeNull();
      await chmod(ankerDatei, 0o600);
    }

    // Symlink-Anker
    const zielKopie = path.join(wurzelZustand, "s9-anker-ziel.json");
    await writeFile(zielKopie, rohAnker, { mode: 0o600 });
    await unlink(ankerDatei);
    await symlink(zielKopie, ankerDatei);
    expect((await S9.s9LesenVerankert(store, RAUM, MANDANT)).ok).toBe(false);
    expect(await quelle({ raum: RAUM, mandantId: MANDANT, vorgangId, anker })).toBeNull();
    await unlink(ankerDatei);
    await rm(zielKopie, { force: true });
    await writeFile(ankerDatei, rohAnker, { mode: 0o600 });

    // Rollback des Store-Ledgers nach Sperre wird erkannt
    const snap1 = await store.get(S9.s9Schluessel(RAUM, MANDANT));
    const sp = await S9.s9SperreSetzen(store, {
      raum: RAUM,
      mandantId: MANDANT,
      vorgangId,
      anker,
      am: "2027-03-09",
      durch: "betreiber-synth",
      vermerk: "Vorlaeufige Ruecksprache offen",
    });
    expect(sp.ok).toBe(true);
    await store.setJSON(S9.s9Schluessel(RAUM, MANDANT), snap1);
    expect((await S9.s9LesenVerankert(store, RAUM, MANDANT)).ok).toBe(false);
    expect(await quelle({ raum: RAUM, mandantId: MANDANT, vorgangId, anker })).toBeNull();
  });

  it("Sperre stoppt S-9 ohne s9kontakt zu veraendern; Vertragsaenderung entwertet alte Genehmigung", async () => {
    const store = speicherAttrappe();
    const v = baueVertragPruefung(RAUM, MANDANT);
    await VSA.vertragSchreiben(store, v, { mitAnker: true });
    await schreibeLoeschbuch(store, [{ daten: { art: "raum", raum: RAUM }, am: "2027-03-10" }]);
    const vorgangId = VS.kuendigungsVorgangId(v);
    const ankerAlt = v.historie.at(-1).hash;

    const gen = await S9.s9GenehmigungSpeichern(store, {
      raum: RAUM,
      mandantId: MANDANT,
      vorgangId,
      anker: ankerAlt,
      am: "2027-03-08",
      durch: "betreiber-synth",
      vermerk: "Genehmigung fuer Kündigungsvorgang",
      zulaessigAm: "2027-03-08",
      antrag: antragFuer(MANDANT),
      hauptkontakt: { personId: "p-haupt", email: "Haupt@Example.Invalid" },
      vertretung: { personId: "p-vertr", email: "Vertr@Example.Invalid" },
    });
    expect(gen.ok).toBe(true);
    const kontaktVorher = await store.get(S9.s9KontaktSchluessel(RAUM, MANDANT));
    expect(kontaktVorher).toEqual({
      format: 1,
      zweck: "loeschung_bestaetigt",
      raum: RAUM,
      mandantId: MANDANT,
      hauptkontakt: { personId: "p-haupt", email: "haupt@example.invalid", inAppErreichbar: false },
      vertretung: { personId: "p-vertr", email: "vertr@example.invalid", inAppErreichbar: false },
    });

    // Vertragsänderung -> neuer Kopf-Hash entwertet alte Genehmigung
    const vNeu = VS.kennungenAktualisieren(v, {
      kundenId: "K-NEU-99",
      am: "2027-03-09",
      heute: "2027-03-10",
      durch: "betreiber-synth",
      vermerk: "Kundenkennung aktualisiert",
    });
    expect(vNeu.ok).toBe(true);
    await VSA.vertragSchreiben(store, vNeu.vertrag, { mitAnker: true });
    const ankerNeu = vNeu.vertrag.historie.at(-1).hash;
    expect(ankerNeu).not.toBe(ankerAlt);

    const quelle = S9.erstelleS9AblageQuelle(store);
    const leser = LESER.erstelleVertragsereignisS9Leser(store, { quelle });
    expect(await leser({ raum: RAUM, mandantId: MANDANT, vorgangId, anker: ankerNeu })).toBeNull();
    expect(await S9.s9NachweisAusLoeschbuchErfassen(store, {
      raum: RAUM, mandantId: MANDANT, vorgangId, anker: ankerNeu, durch: "betreiber-synth",
    })).toMatchObject({ ok: false, status: 409, code: "KEINE_GENEHMIGUNG" });

    // Sperre für den alten Vorgang/Anker lässt s9kontakt unverändert und stoppt S-9
    const sp = await S9.s9SperreSetzen(store, {
      raum: RAUM,
      mandantId: MANDANT,
      vorgangId,
      anker: ankerAlt,
      am: "2027-03-09",
      durch: "betreiber-synth",
      vermerk: "Rechtliche Nachpruefung offen",
    });
    expect(sp.ok).toBe(true);
    expect(await store.get(S9.s9KontaktSchluessel(RAUM, MANDANT))).toEqual(kontaktVorher);
    expect(await quelle({ raum: RAUM, mandantId: MANDANT, vorgangId, anker: ankerAlt })).toBeNull();
    expect(await S9.s9NachweisAusLoeschbuchErfassen(store, {
      raum: RAUM, mandantId: MANDANT, vorgangId, anker: ankerAlt, durch: "betreiber-synth",
    })).toMatchObject({ ok: false, status: 409, code: "S9_GESPERRT" });
  });

  it("kein synthetischer Nachweis ohne echtes loeschungen.json art:'raum' oder bei LOESCHBUCH_NACHTRAG", async () => {
    const store = speicherAttrappe();
    const v = baueVertragPruefung(RAUM, MANDANT);
    await VSA.vertragSchreiben(store, v, { mitAnker: true });
    const buchOhneRaum = await schreibeLoeschbuch(store);
    const vorgangId = VS.kuendigungsVorgangId(v);
    const anker = v.historie.at(-1).hash;

    expect((await S9.s9GenehmigungSpeichern(store, {
      raum: RAUM,
      mandantId: MANDANT,
      vorgangId,
      anker,
      am: "2027-03-08",
      durch: "betreiber-synth",
      vermerk: "Aufbewahrung vollstaendig geprueft",
      zulaessigAm: "2027-03-08",
      antrag: antragFuer(MANDANT),
      hauptkontakt: { personId: "p-haupt", email: "haupt@example.invalid" },
      vertretung: { personId: "p-vertr", email: "vertr@example.invalid" },
    })).ok).toBe(true);

    // Ohne art:"raum"-Eintrag -> 409 KEIN_LOESCHBUCH_EINTRAG & kein Kontakt-Fallback
    const ohneEintrag = await S9.s9NachweisAusLoeschbuchErfassen(store, {
      raum: RAUM, mandantId: MANDANT, vorgangId, anker, durch: "betreiber-synth",
      belegId: "fake-client-beleg", am: "2027-03-08", loeschbuchN: 99, loeschbuchMac: "a".repeat(64),
    });
    expect(ohneEintrag).toMatchObject({ ok: false, status: 409, code: "KEIN_LOESCHBUCH_EINTRAG" });
    expect(await S9.s9KontaktNachweisLesen(store, v)).toBeNull();
    expect(buchOhneRaum.eintraege).toHaveLength(0);

    // Echtes art:"raum", aber offener LOESCHBUCH_NACHTRAG -> blockiert
    const buch = await schreibeLoeschbuch(store, [{ daten: { art: "raum", raum: RAUM }, am: "2027-03-10" }]);
    await store.setJSON(LB.LOESCHBUCH_NACHTRAG, [{ art: "raum", raum: "anderer-raum" }]);
    expect(await S9.s9NachweisAusLoeschbuchErfassen(store, {
      raum: RAUM, mandantId: MANDANT, vorgangId, anker, durch: "betreiber-synth",
    })).toMatchObject({ ok: false, status: 409, code: "LOESCHBUCH_NICHT_PRUEFBAR" });
    expect(await S9.s9KontaktNachweisLesen(store, v)).toBeNull();

    // Ohne Nachtrag -> serverseitiger Nachweis + idempotent
    await store.delete(LB.LOESCHBUCH_NACHTRAG);
    const nw = await S9.s9NachweisAusLoeschbuchErfassen(store, {
      raum: RAUM, mandantId: MANDANT, vorgangId, anker, durch: "betreiber-synth",
      belegId: "fake-client-beleg", am: "2027-03-08", loeschbuchN: 99, loeschbuchMac: "a".repeat(64),
    });
    expect(nw.ok).toBe(true);
    expect(nw.idempotent).toBe(false);
    const buchEintrag = buch.eintraege[0];
    const erwarteteBelegId = `s9-${buchEintrag.n}-${createHash("sha256")
      .update(JSON.stringify([buch.id, buchEintrag.mac, RAUM, MANDANT, vorgangId])).digest("hex").slice(0, 16)}`;
    expect(nw.eintrag.belegId).toBe(erwarteteBelegId);
    expect(nw.eintrag.am).toBe("2027-03-10");
    expect(nw.eintrag.umfang).toBe(`Datenraum vollständig gelöscht (Löschbuch-Eintrag #${buchEintrag.n})`);

    const nw2 = await S9.s9NachweisAusLoeschbuchErfassen(store, {
      raum: RAUM, mandantId: MANDANT, vorgangId, anker, durch: "betreiber-synth",
    });
    expect(nw2.ok).toBe(true);
    expect(nw2.idempotent).toBe(true);

    // Deterministische Rückgabe (keine freie Uhr)
    const quelle = S9.erstelleS9AblageQuelle(store);
    const q1 = await quelle({ raum: RAUM, mandantId: MANDANT, vorgangId, anker });
    vi.setSystemTime(new Date("2027-03-10T15:30:00.000Z"));
    const q2 = await quelle({ raum: RAUM, mandantId: MANDANT, vorgangId, anker });
    expect(JSON.stringify(q1)).toBe(JSON.stringify(q2));
    expect(q1.nachweis.belegId).toBe(erwarteteBelegId);

    // End-to-end über den unveränderten S-9-Leser
    const leser = LESER.erstelleVertragsereignisS9Leser(store, { quelle });
    const stand = await leser({ raum: RAUM, mandantId: MANDANT, vorgangId, anker });
    expect(stand?.nachweis?.belegId).toBe(erwarteteBelegId);
    expect(stand?.nachweis?.vollzogen).toBe(true);
  });

  it("Kontakt-Hash-Abweichung und Nicht-Pilot-Vertrag schlagen fail-closed fehl", async () => {
    const store = speicherAttrappe();
    const v = baueVertragPruefung(RAUM, MANDANT);
    await VSA.vertragSchreiben(store, v, { mitAnker: true });
    await schreibeLoeschbuch(store, [{ daten: { art: "raum", raum: RAUM }, am: "2027-03-10" }]);
    const vorgangId = VS.kuendigungsVorgangId(v);
    const anker = v.historie.at(-1).hash;

    expect((await S9.s9GenehmigungSpeichern(store, {
      raum: RAUM, mandantId: MANDANT, vorgangId, anker, am: "2027-03-08",
      durch: "betreiber-synth", vermerk: "Aufbewahrung und Frist geprueft",
      zulaessigAm: "2027-03-08", antrag: antragFuer(MANDANT),
      hauptkontakt: { personId: "p-haupt", email: "haupt@example.invalid" },
      vertretung: { personId: "p-vertr", email: "vertr@example.invalid" },
    })).ok).toBe(true);
    expect((await S9.s9NachweisAusLoeschbuchErfassen(store, {
      raum: RAUM, mandantId: MANDANT, vorgangId, anker, durch: "betreiber-synth",
    })).ok).toBe(true);

    // Gültiger Zustand liefert beide Kontakte mit inAppErreichbar: false
    expect(await S9.s9KontaktNachweisLesen(store, v)).toEqual({
      hauptkontakt: { personId: "p-haupt", email: "haupt@example.invalid", inAppErreichbar: false },
      vertretung: { personId: "p-vertr", email: "vertr@example.invalid", inAppErreichbar: false },
    });

    // Manipulierter Kontaktsnapshot (Hash-Abweichung) -> null
    const kontaktKey = S9.s9KontaktSchluessel(RAUM, MANDANT);
    const origKontakt = await store.get(kontaktKey);
    await store.setJSON(kontaktKey, {
      ...origKontakt,
      hauptkontakt: { ...origKontakt.hauptkontakt, email: "manipuliert@example.invalid" },
    });
    expect(await S9.s9KontaktNachweisLesen(store, v)).toBeNull();

    // Manipuliertes inAppErreichbar: true -> null
    await store.setJSON(kontaktKey, {
      ...origKontakt,
      hauptkontakt: { ...origKontakt.hauptkontakt, inAppErreichbar: true },
    });
    expect(await S9.s9KontaktNachweisLesen(store, v)).toBeNull();
    await store.setJSON(kontaktKey, origKontakt);

    // Nicht-Pilot-Vertrag (pilotRichtlinie === null) bleibt fail-closed
    expect(BR.loeschfreigabePruefen(null, antragFuer(MANDANT_OHNE_PILOT)).ok).toBe(false);
    const vNp = baueVertragPruefung(RAUM_OHNE_PILOT, MANDANT_OHNE_PILOT, { mitPilot: false });
    await VSA.vertragSchreiben(store, vNp, { mitAnker: true });
    const leser = LESER.erstelleVertragsereignisS9Leser(store, { quelle: S9.erstelleS9AblageQuelle(store) });
    expect(await leser({
      raum: RAUM_OHNE_PILOT,
      mandantId: MANDANT_OHNE_PILOT,
      vorgangId: VS.kuendigungsVorgangId(vNp),
      anker: vNp.historie.at(-1).hash,
    })).toBeNull();
  });

  it("loeschung_bestaetigt ueberlebt post-raumLoeschen ohne Fehlalarm nach Zustellung", async () => {
    const store = speicherAttrappe();
    const v = baueVertragPruefung(RAUM, MANDANT);
    await VSA.vertragSchreiben(store, v, { mitAnker: true });
    await schreibeLoeschbuch(store, [{ daten: { art: "raum", raum: RAUM }, am: "2027-03-10" }]);
    const vorgangId = VS.kuendigungsVorgangId(v);
    const anker = v.historie.at(-1).hash;

    expect((await S9.s9GenehmigungSpeichern(store, {
      raum: RAUM, mandantId: MANDANT, vorgangId, anker, am: "2027-03-08",
      durch: "betreiber-synth", vermerk: "Aufbewahrung und Frist geprueft",
      zulaessigAm: "2027-03-08", antrag: antragFuer(MANDANT),
      hauptkontakt: { personId: "p-haupt", email: "haupt@example.invalid" },
      vertretung: { personId: "p-vertr", email: "vertr@example.invalid" },
    })).ok).toBe(true);
    expect((await S9.s9NachweisAusLoeschbuchErfassen(store, {
      raum: RAUM, mandantId: MANDANT, vorgangId, anker, durch: "betreiber-synth",
    })).ok).toBe(true);

    const empfaenger = await S9.s9KontaktNachweisLesen(store, v);
    const q = await S9.erstelleS9AblageQuelle(store)({ raum: RAUM, mandantId: MANDANT, vorgangId, anker });
    const plan = VB.vertragsEreignissePlanen({
      raum: RAUM,
      mandantId: MANDANT,
      vertrag: v,
      empfaenger,
      loeschungGesperrt: false,
      zulaessigAm: q.zulaessigAm,
      loeschNachweis: q.nachweis,
    });
    expect(plan.ok).toBe(true);
    const mailEintraege = plan.termine.filter((e) => e.ereignis === "loeschung_bestaetigt" && e.kanal === "mail");
    const appEintraege = plan.termine.filter((e) => e.ereignis === "loeschung_bestaetigt" && e.kanal === "in_app");
    expect(mailEintraege).toHaveLength(2);
    expect(mailEintraege.every((e) => e.status === "geplant")).toBe(true);
    expect(appEintraege).toHaveLength(2);
    expect(appEintraege.every((e) => e.status === "nicht_erreichbar")).toBe(true);

    // Vor Zustellung löst kontakte() === null den Alarm aus
    const alarmeVorher = [];
    await store.setJSON(VB.vertragsBenachrSchluessel(RAUM, MANDANT), {
      v: 1, raum: RAUM, mandantId: MANDANT, eintraege: mailEintraege, betreiberMeldungen: [],
    });
    await LAUF.vertragsereignisLauf(store, {
      heute: "2027-03-10",
      kontakte: async () => null,
      inApp: async () => ({ ok: false }),
      alarm: async (m) => { alarmeVorher.push(m); },
    });
    expect(alarmeVorher.some((m) => m.grund === "vertrag_kontakte_fehlen")).toBe(true);

    // Nach Zustellung beider loeschung_bestaetigt-Mails (und art:"raum") kein Fehlalarm
    const alarmeNachher = [];
    await store.setJSON(VB.vertragsBenachrSchluessel(RAUM, MANDANT), {
      v: 1,
      raum: RAUM,
      mandantId: MANDANT,
      eintraege: mailEintraege.map((e) => ({ ...e, status: "zugestellt", zugestelltAm: "2027-03-10" })),
      betreiberMeldungen: [],
    });
    await LAUF.vertragsereignisLauf(store, {
      heute: "2027-03-10",
      kontakte: async () => null,
      inApp: async () => ({ ok: false }),
      alarm: async (m) => { alarmeNachher.push(m); },
    });
    expect(alarmeNachher).toHaveLength(0);
  });

  it("HTTP-Endpunkte /api/s9-genehmigung und /api/s9-nachweis-erfassen weisen Anfragen ohne Sitzung mit 401 ab", async () => {
    const vorherAblage = process.env.CENTRIC_ABLAGE;
    process.env.CENTRIC_ABLAGE = "dateien";
    try {
      const { default: datenHandler } = await import("../server/funktionen/daten.mjs");
      const basis = "http://127.0.0.1:3000";
      const hdr = { host: "127.0.0.1:3000", origin: basis, "content-type": "application/json", "x-forwarded-for": "10.9.9.9" };
      for (const pfad of ["/api/s9-genehmigung", "/api/s9-nachweis-erfassen"]) {
        const res = await datenHandler(new Request(`${basis}${pfad}`, { method: "POST", headers: hdr, body: "{}" }), {});
        expect(res.status, pfad).toBe(401);
      }
    } finally {
      if (vorherAblage === undefined) delete process.env.CENTRIC_ABLAGE;
      else process.env.CENTRIC_ABLAGE = vorherAblage;
    }
  });
});
