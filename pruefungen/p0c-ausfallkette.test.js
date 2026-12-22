/* ==========================================================================
   P0-C — Vollautomatische Ausfall- & Nachbesetzungskette (Tests D–L)

   Prüft §§ 6.1–6.9 gegen die echte Datei-Ablage (`setJSONWennNeu`,
   `unterRaumsperre`, `bestandLesenStreng`, `bestandSchreiben`):
   - TEST D: Auslöser-Erkennung, RB-5 fail-closed & striktes Opt-in (AUSFALLKETTE_AN = false)
   - TEST E: Harte Eignung, Nicht-Domino, fairer deterministischer FIFO-Tie-Break & DST-Sicherheit
   - TEST F: Datenschutzsichere Push-/In-App-Texte & Weiterleitung bei Zustellfehler
   - TEST G: Weiterleitung bei Ablehnung (`absagenAktion`) & Fristablauf + Eskalation
   - TEST H: Live-Nachprüfung bei Zusage (Domino-Sperre), fail-closed Übergänge & Steuerrechte
   - TEST I: Notfall-Parallelausschreibung nur bei explizitem Betriebsschalter
   - TEST J: Neustart-Festigkeit & Stale-Claim-Recovery (0 RAM-Timer, 0 Doppelanfragen)
   - TEST K: Gleichzeitige Annahme (First-Commit-Wins, atomare Einfachbesetzung)
   - TEST L: Rücknahme der Abwesenheit -> GELOEST_EXTERN & Schließen offener Angebote
   ========================================================================== */
import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import {
  AUSFALLKETTE_AN,
  AUSFALLKETTE_ZUSTAENDE as Z,
  istAusfallketteAktiv,
  zustandWechseln,
  bestimmeDringlichkeit,
  berechneFristBis,
  waehleRundenGroesse,
  erkenneUnterbesetzungen,
  berechneKandidatenRangliste,
  baueNeutraleAnfrageMitteilung,
} from "../server/lib/ausfallkette.mjs";
import {
  AUSFALL_CLAIM_FRIST_MS,
  ketteSchluessel,
  warteSchluessel,
  claimSchluessel,
  lueckeOffen,
  ketteStartenOderAktualisieren,
  angebotZusagenInKette,
  ketteSteuernAktion,
  ausfallNachfassen,
} from "../server/lib/ausfallkette-takt.mjs";
import { absagenAktion } from "../server/lib/einsatz-zusagen.mjs";
import { ersatzVorschlaege } from "../server/lib/engine/einsatz.mjs";
import { istSystemAngebot } from "../server/lib/einsatzangebot.mjs";

const DATUM = "2099-05-15";
const JETZT = new Date("2099-05-10T08:00:00Z");
let wurzel;
let laden;
let B;
let raumNr = 0;

const person = (id, rolle = "mitarbeiter", extra = {}) => ({
  id,
  vorname: `Vor${id}`,
  nachname: `Nach${id}`,
  rolle,
  bereich: "e1",
  qualifikationen: [],
  eintritt: "2020-01-01",
  zugehoerigkeit: [{ ab: "2020-01-01", einheitId: "e1" }],
  ...extra,
});

const ZP_TEST = { zustellpruefungOk: true, zustellpruefungAm: "2099-05-01T09:00:00.000Z", zustellpruefungRef: "ZP-2099-01" };
function basisBetrieb({ extra = {}, akKonfig = { an: true, freigabeRef: "FG-2099-01", ...ZP_TEST }, personen } = {}) {
  const liste = personen || [
    person("x1"), // ausgefallene Person (Früh am DATUM)
    person("k1"), // verfügbarer Kandidat 1
    person("k2"), // verfügbarer Kandidat 2
    person("k3"), // verfügbarer Kandidat 3
    person("p1", "planer"),
  ];
  return {
    id: "m1",
    name: "Musterbetrieb",
    bundesland: "NW",
    einheiten: [{ id: "e1", name: "Einheit 1" }],
    dienstarten: [
      { id: "F", name: "Früh", start: "06:00", ende: "14:00", mindest: { mo_do: 1, fr: 1, sa: 1, so: 1 } },
      { id: "S", name: "Spät", start: "14:00", ende: "22:00" },
      { id: "N", name: "Nacht", start: "22:00", ende: "06:00", nacht: true },
    ],
    zyklus: { tage: ["-"] },
    anker: "2099-05-01",
    personen: liste,
    abweichungen: { [`x1|${DATUM}`]: "F" },
    abwesenheiten: [],
    krankmeldungen: [],
    erfassung: {},
    einstempeln: {},
    aenderungen: [],
    nachrichten: [],
    einspruenge: [],
    anfragen: [],
    freigaben: {},
    einstellungen: akKonfig ? { ruhezeit: 11, maxFolge: 6, maxNachtFolge: 4, ausfallkette: akKonfig } : { ruhezeit: 11, maxFolge: 6, maxNachtFolge: 4 },
    ...extra,
  };
}

async function neuerRaum(mandant) {
  const raum = `p0c-raum-${++raumNr}`;
  await B.bestandSchreiben(laden(), raum, { version: 9, mandanten: [mandant] }, { durch: "Pruefung" });
  return raum;
}

const lies = (key) => laden().get(key, { type: "json" });
const MA = (raum, id) => ({ rolle: "mitarbeiter", person: id, bestand: raum, betrieb: 0, mandantId: "m1" });
const PL = (raum, id = "p1", extra = {}) => ({ rolle: "planer", person: id, bestand: raum, betrieb: 0, mandantId: "m1", ...extra });

beforeAll(async () => {
  wurzel = await mkdtemp(path.join(tmpdir(), "centric-p0c-"));
  process.env.CENTRIC_DATEN = wurzel;
  process.env.CENTRIC_ABLAGE = "dateien";
  process.env.CENTRIC_PFEFFER = "pfeffer-nur-zum-pruefen-0123456789";
  const schutz = await import("../server/lib/schutz.mjs");
  for (const art of Object.keys(schutz.GRENZEN)) schutz.GRENZEN[art] = { ...schutz.GRENZEN[art], versuche: 100000 };
  const { getStore } = await import("../server/lib/ablage.mjs");
  laden = () => getStore({ name: "centric", consistency: "strong" });
  B = await import("../server/lib/bestand.mjs");
}, 60000);

afterAll(async () => {
  await rm(wurzel, { recursive: true, force: true });
});

describe("P0-C — Ausfall- & Nachbesetzungskette (Tests D–L)", () => {
  it("TEST D: striktes Opt-in (AUSFALLKETTE_AN = false, freigabeRef) & RB-5 fail-closed bei offener Krankmeldung", async () => {
    expect(AUSFALLKETTE_AN).toBe(false);
    const mOhneRef = basisBetrieb({ akKonfig: { an: true } });
    expect(istAusfallketteAktiv(mOhneRef, true)).toBe(false);
    const mMitRef = basisBetrieb();
    expect(istAusfallketteAktiv(mMitRef, false)).toBe(false);
    expect(istAusfallketteAktiv(mMitRef, true)).toBe(true);

    const raum = await neuerRaum(basisBetrieb({
      extra: {
        krankmeldungen: [{ id: "km1", personId: "x1", von: DATUM, bis: DATUM, status: "eingegangen" }],
      },
    }));
    // Offene Krankmeldung erzeugt noch keine Unterbesetzung (RB-5).
    const stand0 = (await B.bestandLesen(laden(), raum)).bestand.mandanten[0];
    expect(erkenneUnterbesetzungen(stand0, { heute: DATUM, tage: 1 })).toEqual([]);
    // Standard (Master-Schalter aus): es passiert nichts.
    expect(await ketteStartenOderAktualisieren({
      store: laden(), raum, mandantId: "m1", datum: DATUM, dienstId: "F", ausloeser: "krankmeldung_endgueltig", jetzt: JETZT,
    })).toBeNull();

    // Endgültige Abwesenheit + explizit aktivierter Schalter startet die Kette.
    const abw = { ...stand0, abwesenheiten: [{ id: "ab1", personId: "x1", art: "krank", von: DATUM, bis: DATUM }] };
    await B.bestandSchreiben(laden(), raum, { version: 9, mandanten: [abw] }, { durch: "Pruefung" });
    const start = await ketteStartenOderAktualisieren({
      store: laden(), raum, mandantId: "m1", datum: DATUM, dienstId: "F",
      ausloeser: "krankmeldung_endgueltig", ausfallPersonId: "x1", jetzt: JETZT, opt: { an: true },
    });
    expect(start).not.toBeNull();
    expect(start.kette.status).toBe(Z.WARTET_ANTWORT);
    expect(start.kette.offeneAnfragen).toHaveLength(1);
    const nach = (await B.bestandLesen(laden(), raum)).bestand.mandanten[0];
    const angebot = nach.anfragen.find((a) => a.id === start.kette.offeneAnfragen[0].anfrageId);
    expect(istSystemAngebot(angebot)).toBe(true);
    expect(angebot.freigabeRef).toBe("FG-2099-01");
  });

  it("TEST E: faire deterministische Rangfolge (0 Array-Order-Bias, FIFO, Nicht-Domino) & DST-Sicherheit", () => {
    const abw = [{ id: "ab1", personId: "x1", art: "krank", von: DATUM, bis: DATUM }];
    const pA = person("k1");
    const pB = person("k2");
    const pGebucht = person("k3");
    const pOffenKrank = person("k4");
    const m1 = basisBetrieb({
      personen: [person("x1"), pB, pA, pGebucht, pOffenKrank],
      extra: {
        abwesenheiten: abw,
        abweichungen: { [`x1|${DATUM}`]: "F", [`k3|${DATUM}`]: "S" },
        krankmeldungen: [{ id: "km4", personId: "k4", von: DATUM, bis: DATUM, status: "eingegangen" }],
      },
    });
    const m2 = { ...m1, personen: [person("x1"), pA, pB, pGebucht, pOffenKrank] };

    const r1 = berechneKandidatenRangliste(m1, DATUM, "F", { heute: "2099-05-10", ausfallPersonId: "x1" });
    const r2 = berechneKandidatenRangliste(m2, DATUM, "F", { heute: "2099-05-10", ausfallPersonId: "x1" });
    expect(r1.map((x) => x.personId)).toEqual(["k1", "k2"]);
    expect(r2.map((x) => x.personId)).toEqual(["k1", "k2"]);

    // FIFO: k2 wurde länger nicht angefragt -> steht vor k1 (keine Ablehnungs- oder Krankheitsabwertung).
    const rFifo = berechneKandidatenRangliste(m1, DATUM, "F", {
      heute: "2099-05-10",
      ausfallPersonId: "x1",
      letzteAnfrageJePerson: new Map([["k1", "2099-05-09T08:00:00.000Z"], ["k2", "2099-05-01T08:00:00.000Z"]]),
    });
    expect(rFifo.map((x) => x.personId)).toEqual(["k2", "k1"]);

    // engine/einsatz.mjs ersatzVorschlaege ist ebenfalls unabhängig von der Array-Reihenfolge.
    const ev1 = ersatzVorschlaege(m1, DATUM, "F").map((v) => v.person.id);
    const ev2 = ersatzVorschlaege(m2, DATUM, "F").map((v) => v.person.id);
    expect(ev1).toEqual(ev2);

    // DST-Sicherheit (Sommerzeit Europe/Berlin = UTC+2): 06:00 am 15.07. ist 04:00Z.
    const sommerJetzt = new Date("2099-07-14T16:30:00Z"); // 11.5h vor 04:00Z -> kritisch (<12h)
    expect(bestimmeDringlichkeit("2099-07-15", { start: "06:00" }, sommerJetzt)).toBe("kritisch");
    const fristSommer = berechneFristBis("2099-07-15", { start: "06:00" }, "kritisch", { fristenMin: { kritisch: 15 } }, sommerJetzt);
    expect(Date.parse(fristSommer)).toBeLessThan(Date.parse("2099-07-15T04:00:00Z"));
  });

  it("TEST F: neutraler Push-/In-App-Text (0 Name/Grund) & Sofort-Weiterleitung bei Zustellfehler", async () => {
    const kette = { id: "ak-test", datum: DATUM, dienstId: "F", dringlichkeit: "dringend", runden: [] };
    const { nachricht, push } = baueNeutraleAnfrageMitteilung({
      kette, personId: "k1", da: { name: "Früh", start: "06:00", ende: "14:00" }, fristBis: "2099-05-10T09:00:00.000Z", anfrageId: "ak-1",
    });
    expect(push.titel).toBe("Dringende Anfrage");
    expect(push.text).toBe("Bitte in CENTRIC öffnen.");
    const roh = JSON.stringify({ nachricht, push }).toLowerCase();
    expect(roh).not.toContain("vorx1");
    expect(roh).not.toContain("nachx1");
    expect(roh).not.toContain("krank");
    expect(roh).not.toContain("rang");

    const raum = await neuerRaum(basisBetrieb({
      extra: { abwesenheiten: [{ id: "ab1", personId: "x1", art: "krank", von: DATUM, bis: DATUM }] },
    }));
    const start = await ketteStartenOderAktualisieren({
      store: laden(), raum, mandantId: "m1", datum: DATUM, dienstId: "F",
      ausloeser: "abwesenheit", ausfallPersonId: "x1", jetzt: JETZT,
      opt: { an: true, sendePush: async () => ({ ok: false, endgueltig: true, fehler: "410" }) },
    });
    const warte = await lies(warteSchluessel(raum, "m1", start.kette.id));
    expect(warte.grund).toBe("zustellung");
    await ausfallNachfassen(laden(), { jetzt: new Date(JETZT.getTime() + 1000), opt: { an: true } });
    const kNach = await lies(ketteSchluessel(raum, "m1", start.kette.id));
    expect(kNach.runden).toHaveLength(2);
    expect(kNach.offeneAnfragen[0].personId).not.toBe(start.kette.offeneAnfragen[0].personId);
  });

  it("TEST G: Weiterleitung bei Ablehnung (`absagenAktion`) & Fristablauf bis Eskalation", async () => {
    const raum = await neuerRaum(basisBetrieb({
      personen: [person("x1"), person("k1"), person("k2"), person("p1", "planer", { imSchichtdienst: false })],
      extra: { abwesenheiten: [{ id: "ab1", personId: "x1", art: "krank", von: DATUM, bis: DATUM }] },
    }));
    const start = await ketteStartenOderAktualisieren({
      store: laden(), raum, mandantId: "m1", datum: DATUM, dienstId: "F",
      ausloeser: "abwesenheit", ausfallPersonId: "x1", jetzt: JETZT, opt: { an: true },
    });
    const erst = start.kette.offeneAnfragen[0];
    // Ablehnung über bestehenden Endpoint `absagenAktion` setzt automatisch `ausfallwarte`.
    const abs = await absagenAktion({ store: laden(), sitzung: MA(raum, erst.personId), rumpf: { anfrage: erst.anfrageId }, jetzt: JETZT, ausfallAn: true });
    expect(abs.status).toBe(200);
    await ausfallNachfassen(laden(), { jetzt: new Date(JETZT.getTime() + 1000), opt: { an: true } });

    const k2 = await lies(ketteSchluessel(raum, "m1", start.kette.id));
    expect(k2.runden).toHaveLength(2);
    expect(k2.offeneAnfragen[0].personId).not.toBe(erst.personId);

    // Fristablauf des letzten Kandidaten -> ESKALIERT mit Alternativen.
    await ausfallNachfassen(laden(), { jetzt: new Date(Date.parse(k2.fristBis) + 1000), opt: { an: true } });
    const esk = await lies(ketteSchluessel(raum, "m1", start.kette.id));
    expect(esk.status).toBe(Z.ESKALIERT);
    expect(esk.eskalation.alternativen.optionen).toContain("offene_schicht_ausschreiben");
  });

  it("TEST H: Live-Nachprüfung bei Zusage (Domino-Sperre), fail-closed Übergänge & Steuerrechte", async () => {
    const raum = await neuerRaum(basisBetrieb({
      personen: [person("x1"), person("k1"), person("k2"), person("p1", "planer")],
      extra: { abwesenheiten: [{ id: "ab1", personId: "x1", art: "krank", von: DATUM, bis: DATUM }] },
    }));
    const start = await ketteStartenOderAktualisieren({
      store: laden(), raum, mandantId: "m1", datum: DATUM, dienstId: "F",
      ausloeser: "abwesenheit", ausfallPersonId: "x1", jetzt: JETZT, opt: { an: true },
    });
    const oa = start.kette.offeneAnfragen[0];
    // Zwischenzeitliche Kollision: k1 bekommt am Vortag Nachtdienst (Verstoß gegen Nicht-Domino/Ruhezeit).
    const mit = await B.bestandLesen(laden(), raum);
    const m = mit.bestand.mandanten[0];
    const mKoll = { ...m, abweichungen: { ...m.abweichungen, [`${oa.personId}|2099-05-14`]: "N" } };
    await B.bestandSchreiben(laden(), raum, { ...mit.bestand, mandanten: [mKoll] }, { erwarteterStand: mit.stand, durch: "Pruefung" });

    const erg = await angebotZusagenInKette({
      store: laden(), sitzung: MA(raum, oa.personId), ketteId: start.kette.id, anfrageId: oa.anfrageId, jetzt: JETZT, opt: { an: true },
    });
    expect(erg.status).toBe(409);
    expect(erg.daten.code).toBe("befund-sperrt");
    expect(erg.kette.runden).toHaveLength(2);

    // Unzulässiger Zustandsübergang & unberechtigte Steueraktion schlagen fail-closed fehl.
    expect(() => zustandWechseln({ status: Z.BESETZT, version: 1, verlauf: [] }, Z.WARTET_ANTWORT, { jetzt: JETZT })).toThrow();
    expect((await ketteSteuernAktion({ store: laden(), sitzung: MA(raum, "k1"), ketteId: start.kette.id, aktion: "pause", jetzt: JETZT })).status).toBe(403);
    expect((await ketteSteuernAktion({ store: laden(), sitzung: PL(raum, "p1", { demo: true }), ketteId: start.kette.id, aktion: "pause", jetzt: JETZT })).status).toBe(403);
    expect((await ketteSteuernAktion({ store: laden(), sitzung: PL(raum), ketteId: start.kette.id, aktion: "pause", jetzt: JETZT })).status).toBe(200);
  });

  it("TEST I: Notfall-Parallelausschreibung nur bei explizitem Betriebsschalter", async () => {
    expect(waehleRundenGroesse({ modus: "notfall_parallel" }, { notfallParallel: false, notfallParallelMax: 3 })).toBe(1);
    expect(waehleRundenGroesse({ modus: "notfall_parallel" }, { notfallParallel: true, notfallParallelMax: 2 })).toBe(2);

    const raumAus = await neuerRaum(basisBetrieb({
      extra: { abwesenheiten: [{ id: "ab1", personId: "x1", art: "krank", von: DATUM, bis: DATUM }] },
    }));
    const startAus = await ketteStartenOderAktualisieren({
      store: laden(), raum: raumAus, mandantId: "m1", datum: DATUM, dienstId: "F",
      ausloeser: "abwesenheit", ausfallPersonId: "x1", jetzt: JETZT, opt: { an: true, notfallParallel: true },
    });
    expect(startAus.kette.offeneAnfragen).toHaveLength(1);
    const verboten = await ketteSteuernAktion({ store: laden(), sitzung: PL(raumAus), ketteId: startAus.kette.id, aktion: "notfall_oeffnen", jetzt: JETZT });
    expect(verboten.status).toBe(409);

    const raumAn = await neuerRaum(basisBetrieb({
      akKonfig: { an: true, freigabeRef: "FG-2099-NP", ...ZP_TEST, notfallParallel: true, notfallParallelMax: 2 },
      extra: { abwesenheiten: [{ id: "ab1", personId: "x1", art: "krank", von: DATUM, bis: DATUM }] },
    }));
    const startAn = await ketteStartenOderAktualisieren({
      store: laden(), raum: raumAn, mandantId: "m1", datum: DATUM, dienstId: "F",
      ausloeser: "abwesenheit", ausfallPersonId: "x1", jetzt: JETZT, opt: { an: true, notfallParallel: true },
    });
    expect(startAn.kette.modus).toBe("notfall_parallel");
    expect(startAn.kette.offeneAnfragen).toHaveLength(2);
  });

  it("TEST J: Neustart-Festigkeit & Stale-Claim-Recovery ohne Doppelanfrage", async () => {
    const raum = await neuerRaum(basisBetrieb({
      personen: [person("x1"), person("k1"), person("k2"), person("p1", "planer")],
      extra: { abwesenheiten: [{ id: "ab1", personId: "x1", art: "krank", von: DATUM, bis: DATUM }] },
    }));
    const start = await ketteStartenOderAktualisieren({
      store: laden(), raum, mandantId: "m1", datum: DATUM, dienstId: "F",
      ausloeser: "abwesenheit", ausfallPersonId: "x1", jetzt: JETZT, opt: { an: true },
    });
    const faellig = new Date(Date.parse(start.kette.fristBis) + 1000);
    const cKey = claimSchluessel(raum, "m1", start.kette.id, start.kette.version);

    // Frischer aktiver Claim -> wird übersprungen (kein paralleles Doppelsenden).
    await laden().setJSON(cKey, { claimedAt: new Date(faellig.getTime() - 10_000).toISOString(), grund: "frist" });
    const skip = await ausfallNachfassen(laden(), { jetzt: faellig, opt: { an: true } });
    expect(skip.uebersprungen).toBeGreaterThanOrEqual(1);
    expect((await lies(ketteSchluessel(raum, "m1", start.kette.id))).runden).toHaveLength(1);

    // Abgestürzter Claim älter als AUSFALL_CLAIM_FRIST_MS -> nach Neustart genau einmal weitergeleitet.
    await laden().setJSON(cKey, { claimedAt: new Date(faellig.getTime() - AUSFALL_CLAIM_FRIST_MS - 5000).toISOString(), grund: "frist" });
    const erg = await ausfallNachfassen(laden(), { jetzt: faellig, opt: { an: true } });
    expect(erg.bearbeitet).toBeGreaterThanOrEqual(1);
    const nach = await lies(ketteSchluessel(raum, "m1", start.kette.id));
    expect(nach.runden).toHaveLength(2);
    expect(nach.offeneAnfragen).toHaveLength(1);
  });

  it("TEST K: gleichzeitige Annahme in notfall_parallel besetzt atomar genau einmal", async () => {
    const raum = await neuerRaum(basisBetrieb({
      akKonfig: { an: true, freigabeRef: "FG-2099-K", ...ZP_TEST, notfallParallel: true, notfallParallelMax: 2 },
      extra: { abwesenheiten: [{ id: "ab1", personId: "x1", art: "krank", von: DATUM, bis: DATUM }] },
    }));
    const start = await ketteStartenOderAktualisieren({
      store: laden(), raum, mandantId: "m1", datum: DATUM, dienstId: "F",
      ausloeser: "abwesenheit", ausfallPersonId: "x1", jetzt: JETZT, opt: { an: true, notfallParallel: true },
    });
    const [a1, a2] = start.kette.offeneAnfragen;
    const [r1, r2] = await Promise.all([
      angebotZusagenInKette({ store: laden(), sitzung: MA(raum, a1.personId), ketteId: start.kette.id, anfrageId: a1.anfrageId, jetzt: JETZT, opt: { an: true } }),
      angebotZusagenInKette({ store: laden(), sitzung: MA(raum, a2.personId), ketteId: start.kette.id, anfrageId: a2.anfrageId, jetzt: JETZT, opt: { an: true } }),
    ]);
    const statusListe = [r1.status, r2.status].sort();
    expect(statusListe).toEqual([200, 409]);
    const kNach = await lies(ketteSchluessel(raum, "m1", start.kette.id));
    expect(kNach.status).toBe(Z.BESETZT);
    const mNach = (await B.bestandLesen(laden(), raum)).bestand.mandanten[0];
    const genehmigt = mNach.anfragen.filter((a) => a.ketteId === start.kette.id && a.status === "genehmigt");
    const verfallen = mNach.anfragen.filter((a) => a.ketteId === start.kette.id && a.status === "abgelehnt");
    expect(genehmigt).toHaveLength(1);
    expect(verfallen).toHaveLength(1);
    expect(verfallen[0].antwort).toBe("anderweitig besetzt");
  });

  it("TEST L: Rücknahme der Abwesenheit schließt Lücke -> GELOEST_EXTERN & offene Angebote verfallen", async () => {
    const raum = await neuerRaum(basisBetrieb({
      extra: { abwesenheiten: [{ id: "ab1", personId: "x1", art: "krank", von: DATUM, bis: DATUM }] },
    }));
    const start = await ketteStartenOderAktualisieren({
      store: laden(), raum, mandantId: "m1", datum: DATUM, dienstId: "F",
      ausloeser: "abwesenheit", ausfallPersonId: "x1", jetzt: JETZT, opt: { an: true },
    });
    const mit = await B.bestandLesen(laden(), raum);
    const m = mit.bestand.mandanten[0];
    await B.bestandSchreiben(laden(), raum, { ...mit.bestand, mandanten: [{ ...m, abwesenheiten: [] }] }, { erwarteterStand: mit.stand, durch: "Pruefung" });
    expect(lueckeOffen({ ...m, abwesenheiten: [] }, DATUM, "F")).toBe(false);

    const erg = await angebotZusagenInKette({
      store: laden(),
      sitzung: MA(raum, start.kette.offeneAnfragen[0].personId),
      ketteId: start.kette.id,
      anfrageId: start.kette.offeneAnfragen[0].anfrageId,
      jetzt: JETZT,
      opt: { an: true },
    });
    expect(erg.status).toBe(409);
    expect(erg.daten.code).toBe("luecke-geschlossen");
    expect(erg.kette.status).toBe(Z.GELOEST_EXTERN);
    expect(await lies(warteSchluessel(raum, "m1", start.kette.id))).toBeNull();
  });

  it("Dunkel-Schalter HTTP-Sonde: /api/ausfallkette-status und /api/ausfallkette-steuern liefern 404 solange AUSFALLKETTE_AN false ist", async () => {
    const { default: datenHandler } = await import("../server/funktionen/daten.mjs");
    const { sitzungAnlegen } = await import("../server/lib/sitzungen.mjs");
    const raum = await neuerRaum(basisBetrieb());
    const { token } = await sitzungAnlegen({
      bestand: raum, name: "V Np1", rolle: "planer", person: "p1", betrieb: 0, mandantId: "m1",
    }, 3600 * 1000);
    const hdr = { host: "localhost:3000", origin: "http://localhost:3000", authorization: `Bearer ${token}` };
    const rStatus = await datenHandler(new Request("http://localhost:3000/api/ausfallkette-status", { method: "GET", headers: hdr }), {});
    expect(rStatus.status).toBe(404);
    const rSteuern = await datenHandler(new Request("http://localhost:3000/api/ausfallkette-steuern", {
      method: "POST",
      headers: { ...hdr, "content-type": "application/json" },
      body: JSON.stringify({ ketteId: "ak-1", aktion: "pause" }),
    }), {});
    expect(rSteuern.status).toBe(404);
  });
});
