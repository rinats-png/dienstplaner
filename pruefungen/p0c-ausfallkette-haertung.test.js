/* ==========================================================================
   P0-C — Härte-Suite (Step 2: TEST K, TEST H, TEST J, Rekursiver Datenschutz-Scan)

   Prüft unter echter Parallelität gegen die Datei-Ablage (`setJSONWennNeu`,
   `unterRaumsperre`, `bestandLesenStreng`, `bestandSchreiben`):
   - TEST K: 10 gleichzeitige Zusagen auf dieselbe Lücke -> exakt 1 Gewinner, 9 Ablehnungen, 0 Doppelbesetzung
   - TEST H: 5 gleichzeitige Krankmeldungen über 3 Standorte mit überlappenden Kandidaten
             -> 0 Doppelverplanung, 0 Ruhezeitbruch
   - TEST J: Neustart-Wiederanlauf mitten in laufender Kette -> exakte Restfristen erhalten, 0 doppelte Angebote
   - Privacy: rekursiver Datenschutz-Scan über jede Push-Payload, In-App-Mitteilung,
              Anfrage & Status-API-Antwort (0 Name/ID/Krankheitsgrund/Rang)
   ========================================================================== */
import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { mkdtemp, rm } from "node:fs/promises";
import { readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import {
  AUSFALLKETTE_ZUSTAENDE as Z,
  sichtbareKetteFuerApi,
} from "../server/lib/ausfallkette.mjs";
import {
  AUSFALL_CLAIM_FRIST_MS,
  ketteSchluessel,
  warteSchluessel,
  claimSchluessel,
  ladeBetriebsketten,
  ketteStartenOderAktualisieren,
  angebotZusagenInKette,
  ketteSteuernAktion,
  ausfallNachfassen,
} from "../server/lib/ausfallkette-takt.mjs";
import { besetzung } from "../server/lib/engine/plan.mjs";
import { folgeHinderung } from "../server/lib/engine/einsatz.mjs";

const DATUM = "2099-06-15";
const VOR_DATUM = "2099-06-14";
const JETZT = new Date("2099-06-10T08:00:00Z");
const WURZEL = path.resolve(import.meta.dirname, "..");

let tmpDir;
let laden;
let B;
let raumNr = 0;

const person = (id, rolle = "mitarbeiter", einheitId = "e1", extra = {}) => ({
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

const ZP_TEST = { zustellpruefungOk: true, zustellpruefungAm: "2099-06-01T09:00:00.000Z", zustellpruefungRef: "ZP-HAERTUNG-01" };
function basisBetrieb({
  personen,
  dienstarten,
  einheiten,
  standorte,
  abweichungen = {},
  abwesenheiten = [],
  krankmeldungen = [],
  akKonfig = { an: true, freigabeRef: "FG-HAERTUNG-01", ...ZP_TEST },
} = {}) {
  return {
    id: "m1",
    name: "Härtebetrieb",
    bundesland: "NW",
    standorte: standorte || [{ id: "st1", name: "Standort 1", bundesland: "NW" }],
    einheiten: einheiten || [{ id: "e1", name: "Einheit 1", standortId: "st1" }],
    dienstarten: dienstarten || [
      { id: "F", name: "Früh", start: "06:00", ende: "14:00", mindest: { mo_do: 1, fr: 1, sa: 1, so: 1 } },
      { id: "S", name: "Spät", start: "14:00", ende: "22:00" },
      { id: "N", name: "Nacht", start: "22:00", ende: "06:00", nacht: true },
    ],
    zyklus: { tage: ["-"] },
    anker: "2099-06-01",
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
    einstellungen: { ruhezeit: 11, maxFolge: 6, maxNachtFolge: 4, ausfallkette: akKonfig },
  };
}

async function neuerRaum(mandant) {
  const raum = `p0c-haert-${++raumNr}`;
  await B.bestandSchreiben(laden(), raum, { version: 9, mandanten: [mandant] }, { durch: "Haertung" });
  return raum;
}

const lies = (key) => laden().get(key, { type: "json" });
const MA = (raum, id) => ({ rolle: "mitarbeiter", person: id, bestand: raum, betrieb: 0, mandantId: "m1" });
const PL = (raum, id = "p1") => ({ rolle: "planer", person: id, bestand: raum, betrieb: 0, mandantId: "m1" });

function sammleTexte(wert, pfad = "$", aus = []) {
  if (wert === null || wert === undefined) return aus;
  if (typeof wert === "string" || typeof wert === "number" || typeof wert === "boolean") {
    aus.push({ pfad, text: String(wert) });
    return aus;
  }
  if (Array.isArray(wert)) {
    wert.forEach((v, i) => sammleTexte(v, `${pfad}[${i}]`, aus));
    return aus;
  }
  if (typeof wert === "object") {
    for (const [k, v] of Object.entries(wert)) {
      aus.push({ pfad: `${pfad}.${k}`, text: k });
      sammleTexte(v, `${pfad}.${k}`, aus);
    }
  }
  return aus;
}

beforeAll(async () => {
  tmpDir = await mkdtemp(path.join(tmpdir(), "centric-p0c-haert-"));
  process.env.CENTRIC_DATEN = tmpDir;
  process.env.CENTRIC_ABLAGE = "dateien";
  process.env.CENTRIC_PFEFFER = "pfeffer-haertung-nur-test-0123456789";
  const schutz = await import("../server/lib/schutz.mjs");
  for (const art of Object.keys(schutz.GRENZEN)) schutz.GRENZEN[art] = { ...schutz.GRENZEN[art], versuche: 100000 };
  const { getStore } = await import("../server/lib/ablage.mjs");
  laden = () => getStore({ name: "centric", consistency: "strong" });
  B = await import("../server/lib/bestand.mjs");
}, 60000);

afterAll(async () => {
  await rm(tmpDir, { recursive: true, force: true });
});

describe("P0-C Härte-Suite (TEST K, H, J & rekursiver Datenschutz-Scan)", () => {
  it("TEST K: 10 gleichzeitige Zusagen auf dieselbe Lücke -> exakt 1 Gewinner, 9 Ablehnungen, 0 Doppelbesetzung", async () => {
    const kandidaten = Array.from({ length: 10 }, (_, i) => person(`k${String(i + 1).padStart(2, "0")}`));
    const m = basisBetrieb({
      personen: [person("x1"), ...kandidaten, person("p1", "planer", "e1", { imSchichtdienst: false })],
      abweichungen: { [`x1|${DATUM}`]: "F" },
      abwesenheiten: [{ id: "ab-x1", personId: "x1", art: "krank", von: DATUM, bis: DATUM }],
      akKonfig: { an: true, freigabeRef: "FG-K10", ...ZP_TEST, notfallParallel: true, notfallParallelMax: 10 },
    });
    const raum = await neuerRaum(m);
    const start = await ketteStartenOderAktualisieren({
      store: laden(), raum, mandantId: "m1", datum: DATUM, dienstId: "F",
      ausloeser: "krankmeldung_endgueltig", ausfallPersonId: "x1", jetzt: JETZT,
      opt: { an: true, notfallParallel: true },
    });
    expect(start.kette.status).toBe(Z.WARTET_ANTWORT);
    expect(start.kette.offeneAnfragen).toHaveLength(10);

    const ergebnisse = await Promise.all(
      start.kette.offeneAnfragen.map((oa) =>
        angebotZusagenInKette({
          store: laden(),
          sitzung: MA(raum, oa.personId),
          ketteId: start.kette.id,
          anfrageId: oa.anfrageId,
          jetzt: JETZT,
          opt: { an: true },
        })),
    );

    const gewinner = ergebnisse.filter((e) => e.status === 200);
    const ablehnungen = ergebnisse.filter((e) => e.status === 409 && e.daten.code === "luecke-geschlossen");
    expect(gewinner).toHaveLength(1);
    expect(ablehnungen).toHaveLength(9);

    const mNach = (await B.bestandLesen(laden(), raum)).bestand.mandanten[0];
    const besetzteAmTag = Object.entries(mNach.abweichungen || {})
      .filter(([k, v]) => k.endsWith(`|${DATUM}`) && !k.startsWith("x1|") && v === "F");
    expect(besetzteAmTag).toHaveLength(1);
    expect(besetzung(mNach, DATUM).F.diff).toBe(0);

    const kAnfragen = mNach.anfragen.filter((a) => a.ketteId === start.kette.id);
    expect(kAnfragen).toHaveLength(10);
    expect(kAnfragen.filter((a) => a.status === "genehmigt")).toHaveLength(1);
    expect(kAnfragen.filter((a) => a.status === "abgelehnt" && a.antwort === "anderweitig besetzt")).toHaveLength(9);

    const kNach = await lies(ketteSchluessel(raum, "m1", start.kette.id));
    expect(kNach.status).toBe(Z.BESETZT);
    expect(await lies(warteSchluessel(raum, "m1", start.kette.id))).toBeNull();
  });

  it("TEST H: 5 gleichzeitige Krankmeldungen über 3 Standorte mit überlappenden Kandidaten -> 0 Doppelverplanung, 0 Ruhezeitbruch", async () => {
    const standorte = [
      { id: "st1", name: "Nord", bundesland: "NW" },
      { id: "st2", name: "Süd", bundesland: "NW" },
      { id: "st3", name: "West", bundesland: "NW" },
    ];
    const einheiten = [
      { id: "e1", name: "Station Nord", standortId: "st1" },
      { id: "e2", name: "Station Süd", standortId: "st2" },
      { id: "e3", name: "Station West", standortId: "st3" },
    ];
    const dienstarten = [
      { id: "F1", name: "Früh Nord", start: "06:00", ende: "14:00", mindest: { mo_do: 1, fr: 1, sa: 1, so: 1 } },
      { id: "F2", name: "Früh Süd", start: "06:30", ende: "14:30", mindest: { mo_do: 1, fr: 1, sa: 1, so: 1 } },
      { id: "F3", name: "Früh West", start: "07:00", ende: "15:00", mindest: { mo_do: 1, fr: 1, sa: 1, so: 1 } },
      { id: "S1", name: "Spät Nord", start: "14:00", ende: "22:00", mindest: { mo_do: 1, fr: 1, sa: 1, so: 1 } },
      { id: "S2", name: "Spät Süd", start: "14:30", ende: "22:30", mindest: { mo_do: 1, fr: 1, sa: 1, so: 1 } },
      { id: "N1", name: "Nacht", start: "22:00", ende: "06:00", nacht: true },
    ];
    const ausfaelle = [
      { id: "x1", einheit: "e1", dienst: "F1" },
      { id: "x2", einheit: "e2", dienst: "F2" },
      { id: "x3", einheit: "e3", dienst: "F3" },
      { id: "x4", einheit: "e1", dienst: "S1" },
      { id: "x5", einheit: "e2", dienst: "S2" },
    ];
    // k01..k07 frei, k08 hat am Vortag Nachtdienst (Ruhezeitsperre für Frühschichten!).
    const kandidaten = [
      person("k01", "mitarbeiter", "e1"),
      person("k02", "mitarbeiter", "e2"),
      person("k03", "mitarbeiter", "e3"),
      person("k04", "mitarbeiter", "e1"),
      person("k05", "mitarbeiter", "e2"),
      person("k06", "mitarbeiter", "e3"),
      person("k07", "mitarbeiter", "e1"),
      person("k08", "mitarbeiter", "e1"),
    ];
    const abweichungen = { [`k08|${VOR_DATUM}`]: "N1" };
    const abwesenheiten = [];
    for (const a of ausfaelle) {
      abweichungen[`${a.id}|${DATUM}`] = a.dienst;
      abwesenheiten.push({ id: `ab-${a.id}`, personId: a.id, art: "krank", von: DATUM, bis: DATUM });
    }
    const m = basisBetrieb({
      standorte,
      einheiten,
      dienstarten,
      personen: [
        ...ausfaelle.map((a) => person(a.id, "mitarbeiter", a.einheit)),
        ...kandidaten,
        person("p1", "planer", "e1", { imSchichtdienst: false }),
      ],
      abweichungen,
      abwesenheiten,
    });
    const raum = await neuerRaum(m);

    const starts = await Promise.all(
      ausfaelle.map((a) =>
        ketteStartenOderAktualisieren({
          store: laden(), raum, mandantId: "m1", datum: DATUM, dienstId: a.dienst, einheitId: a.einheit,
          ausloeser: "krankmeldung_endgueltig", ausfallPersonId: a.id, jetzt: JETZT, opt: { an: true },
        })),
    );

    const angefragtePersonen = new Set();
    const zusagen = [];
    for (const s of starts) {
      expect(s).not.toBeNull();
      expect(s.kette.status).toBe(Z.WARTET_ANTWORT);
      expect(s.kette.offeneAnfragen).toHaveLength(1);
      const oa = s.kette.offeneAnfragen[0];
      // Keine Doppelverplanung / keine doppelte gleichzeitige Anfrage derselben Person am selben Tag.
      expect(angefragtePersonen.has(oa.personId)).toBe(false);
      angefragtePersonen.add(oa.personId);
      // Ruhezeit / Nicht-Domino vor Annahme: k08 darf keine Frühschicht bekommen!
      const da = dienstarten.find((d) => d.id === s.kette.dienstId);
      const pObj = m.personen.find((p) => p.id === oa.personId);
      expect(folgeHinderung(m, pObj, DATUM, da)).toBeNull();
      if (oa.personId === "k08") {
        expect(["F1", "F2", "F3"]).not.toContain(s.kette.dienstId);
      }
      zusagen.push(
        angebotZusagenInKette({
          store: laden(), sitzung: MA(raum, oa.personId), ketteId: s.kette.id, anfrageId: oa.anfrageId, jetzt: JETZT, opt: { an: true },
        }),
      );
    }

    const zErg = await Promise.all(zusagen);
    expect(zErg.every((e) => e.status === 200)).toBe(true);

    // Nach allen 5 gleichzeitigen Zusagen: jede Person arbeitet höchstens 1 Schicht am DATUM.
    const mNach = (await B.bestandLesen(laden(), raum)).bestand.mandanten[0];
    const schichtenJePerson = new Map();
    for (const [k, v] of Object.entries(mNach.abweichungen)) {
      if (!k.endsWith(`|${DATUM}`) || !v || v === "-") continue;
      const pid = k.split("|")[0];
      schichtenJePerson.set(pid, (schichtenJePerson.get(pid) || 0) + 1);
    }
    for (const [, count] of schichtenJePerson) {
      expect(count).toBe(1);
    }
    // k08 wurde nicht auf Früh am DATUM nach Nacht am VOR_DATUM gesetzt.
    const k08Dienst = mNach.abweichungen[`k08|${DATUM}`];
    expect(["F1", "F2", "F3"]).not.toContain(k08Dienst);
  });

  it("TEST J: Neustart-Wiederanlauf mitten in laufender Kette -> exakte Restfristen erhalten, 0 doppelte Angebote", async () => {
    const m = basisBetrieb({
      personen: [person("x1"), person("k1"), person("k2"), person("k3"), person("p1", "planer", "e1", { imSchichtdienst: false })],
      abweichungen: { [`x1|${DATUM}`]: "F" },
      abwesenheiten: [{ id: "ab-x1", personId: "x1", art: "krank", von: DATUM, bis: DATUM }],
    });
    const raum = await neuerRaum(m);
    const start = await ketteStartenOderAktualisieren({
      store: laden(), raum, mandantId: "m1", datum: DATUM, dienstId: "F",
      ausloeser: "abwesenheit", ausfallPersonId: "x1", jetzt: JETZT, opt: { an: true },
    });
    const kKey = ketteSchluessel(raum, "m1", start.kette.id);
    const wKey = warteSchluessel(raum, "m1", start.kette.id);
    const fristAlt = start.kette.fristBis;

    // 1. Neustart VOR Fristablauf (1 Minute Restzeit): exakte Restfrist bleibt unverändert, 0 doppelte Angebote.
    const vorAblauf = new Date(Date.parse(fristAlt) - 60_000);
    const rVor = await ausfallNachfassen(laden(), { jetzt: vorAblauf, opt: { an: true } });
    expect(rVor.bearbeitet).toBe(0);
    expect((await lies(kKey)).fristBis).toBe(fristAlt);
    expect((await lies(wKey)).faelligAt).toBe(fristAlt);
    expect((await lies(kKey)).runden).toHaveLength(1);

    // 2. Pause + Fortsetzen mitten in der Kette erhält exakte Restfrist `fristAlt`.
    const pRes = await ketteSteuernAktion({ store: laden(), sitzung: PL(raum), ketteId: start.kette.id, aktion: "pause", jetzt: vorAblauf });
    expect(pRes.status).toBe(200);
    expect(await lies(wKey)).toBeNull();
    const fRes = await ketteSteuernAktion({ store: laden(), sitzung: PL(raum), ketteId: start.kette.id, aktion: "fortsetzen", jetzt: vorAblauf });
    expect(fRes.status).toBe(200);
    expect((await lies(wKey)).faelligAt).toBe(fristAlt);
    expect((await lies(kKey)).fristBis).toBe(fristAlt);

    // 3. Abgestürzter Worker-Claim nach Fristablauf -> 3 parallele Neustart-Nachfassläufe erzeugen exakt 1 Weiterleitung.
    const nachAblauf = new Date(Date.parse(fristAlt) + 1_000);
    const cKey = claimSchluessel(raum, "m1", start.kette.id, (await lies(kKey)).version);
    await laden().setJSON(cKey, { claimedAt: new Date(nachAblauf.getTime() - AUSFALL_CLAIM_FRIST_MS - 10_000).toISOString(), grund: "frist" });

    await Promise.all([
      ausfallNachfassen(laden(), { jetzt: nachAblauf, opt: { an: true } }),
      ausfallNachfassen(laden(), { jetzt: nachAblauf, opt: { an: true } }),
      ausfallNachfassen(laden(), { jetzt: nachAblauf, opt: { an: true } }),
    ]);

    const kNach = await lies(kKey);
    expect(kNach.runden).toHaveLength(2);
    expect(kNach.offeneAnfragen).toHaveLength(1);
    const mNach = (await B.bestandLesen(laden(), raum)).bestand.mandanten[0];
    const akAnfragen = mNach.anfragen.filter((a) => a.ketteId === start.kette.id);
    expect(akAnfragen).toHaveLength(2);
    expect(akAnfragen.filter((a) => a.status === "offen")).toHaveLength(1);
    expect(akAnfragen.filter((a) => a.status === "abgelehnt")).toHaveLength(1);
    expect(new Set(akAnfragen.map((a) => a.personId)).size).toBe(2);
  });

  it("Rekursiver Datenschutz-Scan: 0 Name/ID/Krankheitsgrund/Rang in Push, In-App, Anfrage & Status-API", async () => {
    const geheimPerson = person("ausfall-intern-99", "mitarbeiter", "e1", {
      vorname: "GeheimVornameX99",
      nachname: "GeheimNachnameX99",
    });
    const m = basisBetrieb({
      personen: [geheimPerson, person("k1"), person("k2"), person("p1", "planer", "e1", { imSchichtdienst: false })],
      abweichungen: { [`ausfall-intern-99|${DATUM}`]: "F" },
      abwesenheiten: [{
        id: "ab-geheim",
        personId: "ausfall-intern-99",
        art: "krank",
        grund: "AkutKrank99",
        anmerkung: "BandscheibenvorfallDiagnose99",
        von: DATUM,
        bis: DATUM,
      }],
      krankmeldungen: [{
        id: "km-geheim",
        personId: "ausfall-intern-99",
        status: "endgueltig",
        grund: "AkutKrank99",
        anmerkung: "BandscheibenvorfallDiagnose99",
        von: DATUM,
        bis: DATUM,
      }],
    });
    const raum = await neuerRaum(m);
    const pushPayloads = [];
    const start = await ketteStartenOderAktualisieren({
      store: laden(), raum, mandantId: "m1", datum: DATUM, dienstId: "F",
      ausloeser: "krankmeldung_endgueltig", ausfallPersonId: "ausfall-intern-99", jetzt: JETZT,
      opt: {
        an: true,
        sendePush: async (p) => { pushPayloads.push(p); return { ok: true }; },
      },
    });
    expect(pushPayloads).toHaveLength(1);
    expect(pushPayloads[0].titel).toBe("Dringende Anfrage");
    expect(pushPayloads[0].text).toBe("Bitte in CENTRIC öffnen.");

    const mNach = (await B.bestandLesen(laden(), raum)).bestand.mandanten[0];
    const inApp = mNach.nachrichten.filter((n) => String(n.id).startsWith("n-ausfall-"));
    const anfragen = mNach.anfragen.filter((a) => a.ketteId === start.kette.id);
    expect(inApp).toHaveLength(1);
    expect(anfragen).toHaveLength(1);

    // Status-API-Projektion (exakt wie server/funktionen/daten.mjs: sichtbareKetteFuerApi + ausfallPersonId entfernt).
    const datenQuelle = readFileSync(path.join(WURZEL, "server/funktionen/daten.mjs"), "utf8");
    expect(datenQuelle).toContain("delete sichtbar.ausfallPersonId;");
    const statusAntwort = {
      ok: true,
      ketten: (await ladeBetriebsketten(laden(), raum, "m1")).map((k) => {
        const sichtbar = sichtbareKetteFuerApi(k, { voll: true });
        delete sichtbar.ausfallPersonId;
        return sichtbar;
      }),
    };

    const verboten = [
      "geheimvornamex99",
      "geheimnachnamex99",
      "ausfall-intern-99",
      "bandscheibenvorfalldiagnose99",
      "akutkrank99",
      "krank",
      "diagnose",
      "arbeitsunfähig",
      "au-bescheinigung",
      "rangliste",
      "kandidatenanzahl",
      "ausfallpersonid",
    ];
    for (const [label, objekt] of [
      ["push", pushPayloads],
      ["inApp", inApp],
      ["anfragen", anfragen],
    ]) {
      const eintraege = sammleTexte(objekt);
      for (const e of eintraege) {
        const low = e.text.toLowerCase();
        for (const wort of verboten) {
          expect(low, `Datenschutz-Leck in ${label} (${e.pfad}): "${wort}"`).not.toContain(wort);
        }
      }
    }
    // Status-API darf `ausfallPersonId` und Krankheitsgrund niemals ausliefern (interne Rangliste für Planung ist erlaubt).
    const statusEintraege = sammleTexte(statusAntwort);
    for (const e of statusEintraege) {
      const low = e.text.toLowerCase();
      for (const wort of ["geheimvornamex99", "geheimnachnamex99", "ausfall-intern-99", "bandscheibenvorfalldiagnose99", "akutkrank99", "ausfallpersonid", "krank"]) {
        expect(low, `Datenschutz-Leck in statusAPI (${e.pfad}): "${wort}"`).not.toContain(wort);
      }
    }
  });
});
