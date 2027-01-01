/* ==========================================================================
   P0-C — Edge- & Sicherheits-Härtung (Regressionstests C-01..C-08 & C-12)

   Prüft alle kritischen/hohen P0-C-Audit-Befunde deterministisch gegen die
   echte Datei-Ablage:
   - C-01: Teilabsage in `notfall_parallel` stellt `ausfallwarte:*` auf
           `{ faelligAt: kette.fristBis, grund: "frist", erwarteteVersion: halb.version }`
           wieder her, sodass spätere Fristabläufe die Kette weiterleiten/eskalieren.
   - C-02: `angebotZusagenInKette` weist `PAUSIERT`, `ESKALIERT` und `KONFLIKT_MANUELL`
           kontrolliert mit `409` ab (kein 500); `bestaetigung-noetig` schließt alle
           offenen Parallel-Geschwister sauber; `dominoRegel` & harte `f.absage` in
           `notfall_parallel` warten auf verbleibende Geschwister (keine Doppelrunde)
           und wechseln sauber über `zustandWechseln`.
   - C-03: Bei `AUSFALLKETTE_AN === false` ODER `!m.einstellungen.ausfallkette.an`
           weisen `offenesAngebot`, `zusagenAktion`, `absagenAktion`,
           `angebotAbsagenInKette` und HTTP `POST /api/einsatz-zusagen` gespeicherte
           `angebotTyp: "system"`-Angebote fail-closed ab (0 Bypass, 0 `ausfallwarte:*`).
   - C-04: `sichtbareKetteFuerApi` neutralisiert `ausloeser`/`verlauf[*].grund`
           (kein `"krankmeldung_endgueltig"` / `"krank"`), filtert fremde Einheiten
           und fremde Personen für `plan.edit.unit` (SV); `ketteSteuernAktion` blockt
           fremde Einheiten mit `403`.
   - C-05: `versandAktiv: true` legt `zustellwarte:*` persistent an; bei inaktiver
           Ausfallkette führt `ausfallUeberVersandZustellen` keinen Versand aus.
   - C-06: Einzelner endgültiger Zustellfehler in `notfall_parallel` schließt nur die
           betroffene `anfrageId` und lässt gesunde Parallel-Anfragen + Frist-Timer offen.
   - C-07: `ketteWeiterleiten` bricht nach Tageswechsel (Mitternacht) bzw.
           Monatsabschluss mit `ABGEBROCHEN` ab statt neue Runden zu senden.
   - C-08: `ausfallkette:*` und `ausfallwarte:*` werden VOR `bestandSchreiben`
           persistiert; ein Schreibfehler rollt sauber zurück (0 verwaiste Angebote).
   - C-12: `baueNeutraleAnfrageMitteilung` formatiert `fristBis` in `Europe/Berlin`
           (CET/CEST, ohne `UTC`); `angebotZusagenInKette` liefert `zustellen` mit
           `einsatzZugesagt`-Mitteilung(en) an die Planung.
   ========================================================================== */
import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { readFileSync } from "node:fs";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import {
  AUSFALLKETTE_AN,
  AUSFALLKETTE_ZUSTAENDE as Z,
  baueNeutraleAnfrageMitteilung,
  erkenneUnterbesetzungen,
  sichtbareKetteFuerApi,
} from "../server/lib/ausfallkette.mjs";
import {
  ketteSchluessel,
  warteSchluessel,
  claimSchluessel,
  bereinigeAusfallClaims,
  ladeBetriebsketten,
  ketteStartenOderAktualisieren,
  ketteWeiterleiten,
  angebotZusagenInKette,
  angebotAbsagenInKette,
  ketteSteuernAktion,
  ausfallNachfassen,
  ausfallUeberVersandZustellen,
} from "../server/lib/ausfallkette-takt.mjs";
import {
  offenesAngebot,
  zusagenAktion,
  absagenAktion,
} from "../server/lib/einsatz-zusagen.mjs";
import { systemAngebotsmarke } from "../server/lib/einsatzangebot.mjs";
import { warteSchluessel as zustellWarteSchluessel, statusSchluessel as zustellStatusSchluessel } from "../server/lib/versand.mjs";
import { ausfallketteZusammen, ausfallketteVerwerfen, eigeneEinheit, schichtBereich } from "../server/lib/rechte.mjs";
import { aktivePerson } from "../server/lib/personengueltig.mjs";
import { AusfallketteLeitstand } from "../src/ansichten/automatisierung/AusfallketteLeitstand.jsx";
import { auswertungSchalterSetzen } from "../src/lib/auswertung-schalter.js";

const DATUM = "2099-05-15";
const JETZT = new Date("2099-05-10T08:00:00Z");
let wurzel;
let laden;
let B;
let raumNr = 0;

const person = (id, rolle = "mitarbeiter", extra = {}) => {
  const einheitId = extra.bereich || "e1";
  return {
    id,
    vorname: `Vor${id}`,
    nachname: `Nach${id}`,
    rolle,
    bereich: einheitId,
    qualifikationen: [],
    eintritt: "2020-01-01",
    zugehoerigkeit: [{ ab: "2020-01-01", einheitId }],
    ...extra,
  };
};

const ZP_TEST = { zustellpruefungOk: true, zustellpruefungAm: "2099-05-01T09:00:00.000Z", zustellpruefungRef: "ZP-EDGE-01" };
function basisBetrieb({
  extra = {},
  akKonfig = { an: true, freigabeRef: "FG-EDGE-01", ...ZP_TEST, notfallParallel: true, notfallParallelMax: 3 },
  personen,
} = {}) {
  const liste = personen || [
    person("x1"),
    person("k1"),
    person("k2"),
    person("k3"),
    person("p1", "planer", { imSchichtdienst: false }),
  ];
  return {
    id: "m1",
    name: "Edgebetrieb",
    bundesland: "NW",
    einheiten: [{ id: "e1", name: "Einheit 1" }, { id: "e2", name: "Einheit 2" }],
    dienstarten: [
      { id: "F", name: "Früh", start: "06:00", ende: "14:00", mindest: { mo_do: 1, fr: 1, sa: 1, so: 1 } },
      { id: "S", name: "Spät", start: "14:00", ende: "22:00" },
      { id: "N", name: "Nacht", start: "22:00", ende: "06:00", nacht: true },
    ],
    zyklus: { tage: ["-"] },
    anker: "2099-05-01",
    personen: liste,
    abweichungen: { [`x1|${DATUM}`]: "F" },
    abwesenheiten: [{ id: "ab1", personId: "x1", art: "krank", von: DATUM, bis: DATUM }],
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
  const raum = `p0c-edge-${++raumNr}`;
  await B.bestandSchreiben(laden(), raum, { version: 9, mandanten: [mandant] }, { durch: "Pruefung" });
  return raum;
}

const lies = (key) => laden().get(key, { type: "json" });
const MA = (raum, id) => ({ rolle: "mitarbeiter", person: id, bestand: raum, betrieb: 0, mandantId: "m1" });
const SV = (raum, id) => ({ rolle: "subplaner", person: id, bestand: raum, betrieb: 0, mandantId: "m1" });
const PL = (raum, id = "p1") => ({ rolle: "planer", person: id, bestand: raum, betrieb: 0, mandantId: "m1" });

beforeAll(async () => {
  wurzel = await mkdtemp(path.join(tmpdir(), "centric-p0c-edge-"));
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

describe("P0-C Edge- & Sicherheits-Härtung (C-01..C-08, C-12)", () => {
  it("C-01: Teilabsage in notfall_parallel stellt ausfallwarte auf fristBis + neue Version wieder her", async () => {
    const raum = await neuerRaum(basisBetrieb());
    const start = await ketteStartenOderAktualisieren({
      store: laden(), raum, mandantId: "m1", datum: DATUM, dienstId: "F",
      ausloeser: "abwesenheit", ausfallPersonId: "x1", jetzt: JETZT,
      opt: { an: true, notfallParallel: true },
    });
    expect(start.kette.offeneAnfragen).toHaveLength(3);
    const [a1, a2, a3] = start.kette.offeneAnfragen;

    // Kandidat 1 lehnt ab -> absagenAktion setzt ausfallwarte mit grund: "ablehnung".
    const abs = await absagenAktion({
      store: laden(), sitzung: MA(raum, a1.personId), rumpf: { anfrage: a1.anfrageId },
      jetzt: JETZT, ausfallAn: true,
    });
    expect(abs.status).toBe(200);
    const wVor = await lies(warteSchluessel(raum, "m1", start.kette.id));
    expect(wVor.grund).toBe("ablehnung");

    // Takt leitet Teilabsage weiter -> wartetAufRest: true & zwingender Frist-Timer mit neuer Version!
    const teil = await ketteWeiterleiten({
      store: laden(), raum, mandantId: "m1", ketteId: start.kette.id,
      grund: "ablehnung", anfrageId: a1.anfrageId, erwarteteVersion: start.kette.version,
      jetzt: new Date(JETZT.getTime() + 1000), opt: { an: true },
    });
    expect(teil.wartetAufRest).toBe(true);
    expect(teil.kette.offeneAnfragen.map((x) => x.anfrageId)).toEqual([a2.anfrageId, a3.anfrageId]);

    const wNach = await lies(warteSchluessel(raum, "m1", start.kette.id));
    expect(wNach).toMatchObject({
      faelligAt: start.kette.fristBis,
      grund: "frist",
      erwarteteVersion: teil.kette.version,
    });

    // Antworten die übrigen Kandidaten nie, eskaliert die Kette nach Ablauf von fristBis zuverlässig.
    const nachFrist = new Date(Date.parse(start.kette.fristBis) + 1000);
    await ausfallNachfassen(laden(), { jetzt: nachFrist, opt: { an: true } });
    const kEnd = await lies(ketteSchluessel(raum, "m1", start.kette.id));
    expect(kEnd.status).toBe(Z.ESKALIERT);
    expect(await lies(warteSchluessel(raum, "m1", start.kette.id))).toBeNull();
  });

  it("C-02a: pause/ESKALIERT/KONFLIKT_MANUELL ↔ Zusage liefert kontrolliert 409 (kein 500)", async () => {
    const raum = await neuerRaum(basisBetrieb());
    const start = await ketteStartenOderAktualisieren({
      store: laden(), raum, mandantId: "m1", datum: DATUM, dienstId: "F",
      ausloeser: "abwesenheit", ausfallPersonId: "x1", jetzt: JETZT,
      opt: { an: true, notfallParallel: true },
    });
    const oa = start.kette.offeneAnfragen[0];

    // Pause -> Zusage gibt 409 kette-pausiert.
    expect((await ketteSteuernAktion({ store: laden(), sitzung: PL(raum), ketteId: start.kette.id, aktion: "pause", jetzt: JETZT })).status).toBe(200);
    const rPause = await angebotZusagenInKette({
      store: laden(), sitzung: MA(raum, oa.personId), ketteId: start.kette.id, anfrageId: oa.anfrageId, jetzt: JETZT, opt: { an: true },
    });
    expect(rPause.status).toBe(409);
    expect(rPause.daten.code).toBe("kette-pausiert");

    // ESKALIERT & KONFLIKT_MANUELL -> jeweils 409 (kein Throw/500).
    for (const status of [Z.ESKALIERT, Z.KONFLIKT_MANUELL]) {
      const k = await lies(ketteSchluessel(raum, "m1", start.kette.id));
      await laden().setJSON(ketteSchluessel(raum, "m1", start.kette.id), { ...k, status });
      const r = await angebotZusagenInKette({
        store: laden(), sitzung: MA(raum, oa.personId), ketteId: start.kette.id, anfrageId: oa.anfrageId, jetzt: JETZT, opt: { an: true },
      });
      expect(r.status).toBe(409);
      expect(r.daten.code).toBe("kette-nicht-offen");
    }
  });

  it("C-02b: bestaetigung-noetig schließt offene Parallel-Geschwister sauber (0 500 bei Folgeklick)", async () => {
    const raum = await neuerRaum(basisBetrieb({
      akKonfig: { an: true, freigabeRef: "FG-EDGE-WARN", ...ZP_TEST, notfallParallel: true, notfallParallelMax: 2 },
      personen: [
        person("x1"),
        person("k1"),
        person("k2"),
        person("p1", "planer", { imSchichtdienst: false }),
      ],
    }));
    const start = await ketteStartenOderAktualisieren({
      store: laden(), raum, mandantId: "m1", datum: DATUM, dienstId: "F",
      ausloeser: "abwesenheit", ausfallPersonId: "x1", jetzt: JETZT,
      opt: { an: true, notfallParallel: true },
    });
    const [a1, a2] = start.kette.offeneAnfragen;

    // Warnung (kein folgeHinderung, aber fachlich warn -> bestaetigung-noetig): maxDiensteWocheBetrieblich=true.
    const mit = await B.bestandLesen(laden(), raum);
    const m0 = mit.bestand.mandanten[0];
    const mWarn = {
      ...m0,
      personen: m0.personen.map((p) => (p.id === a1.personId
        ? { ...p, einschraenkungen: { maxDiensteWoche: 1, maxDiensteWocheBetrieblich: true } }
        : p)),
      abweichungen: { ...m0.abweichungen, [`${a1.personId}|2099-05-12`]: "S" },
    };
    await B.bestandSchreiben(laden(), raum, { ...mit.bestand, mandanten: [mWarn] }, { erwarteterStand: mit.stand, durch: "Pruefung" });

    const r1 = await angebotZusagenInKette({
      store: laden(), sitzung: MA(raum, a1.personId), ketteId: start.kette.id, anfrageId: a1.anfrageId, jetzt: JETZT, opt: { an: true },
    });
    expect(r1.status).toBe(409);
    expect(r1.daten.code).toBe("planung-entscheidet");
    expect(r1.kette.status).toBe(Z.KONFLIKT_MANUELL);
    expect(r1.kette.offeneAnfragen).toEqual([]);
    expect(await lies(warteSchluessel(raum, "m1", start.kette.id))).toBeNull();

    const mNach = (await B.bestandLesen(laden(), raum)).bestand.mandanten[0];
    const offenDanach = mNach.anfragen.filter((x) => x.ketteId === start.kette.id && x.status === "offen");
    expect(offenDanach).toHaveLength(0);

    // Nachfolgende Zusage des Geschwisterangebots crasht nicht mit 500 sondern antwortet kontrolliert mit 409.
    const r2 = await angebotZusagenInKette({
      store: laden(), sitzung: MA(raum, a2.personId), ketteId: start.kette.id, anfrageId: a2.anfrageId, jetzt: JETZT, opt: { an: true },
    });
    expect(r2.status).toBe(409);
  });

  it("C-02c: dominoRegel in notfall_parallel wartet auf offene Geschwister & nutzt zustandWechseln + warteSetzen", async () => {
    const raum = await neuerRaum(basisBetrieb({
      akKonfig: { an: true, freigabeRef: "FG-EDGE-DOM", ...ZP_TEST, notfallParallel: true, notfallParallelMax: 2 },
      personen: [
        person("x1"),
        person("k1"),
        person("k2"),
        person("k3"),
        person("p1", "planer", { imSchichtdienst: false }),
      ],
    }));
    const start = await ketteStartenOderAktualisieren({
      store: laden(), raum, mandantId: "m1", datum: DATUM, dienstId: "F",
      ausloeser: "abwesenheit", ausfallPersonId: "x1", jetzt: JETZT,
      opt: { an: true, notfallParallel: true },
    });
    const [a1, a2] = start.kette.offeneAnfragen;

    const mit = await B.bestandLesen(laden(), raum);
    const m0 = mit.bestand.mandanten[0];
    const mKoll = { ...m0, abweichungen: { ...m0.abweichungen, [`${a1.personId}|2099-05-14`]: "N" } };
    await B.bestandSchreiben(laden(), raum, { ...mit.bestand, mandanten: [mKoll] }, { erwarteterStand: mit.stand, durch: "Pruefung" });

    const r1 = await angebotZusagenInKette({
      store: laden(), sitzung: MA(raum, a1.personId), ketteId: start.kette.id, anfrageId: a1.anfrageId, jetzt: JETZT, opt: { an: true },
    });
    expect(r1.status).toBe(409);
    expect(r1.daten.code).toBe("befund-sperrt");
    expect(r1.kette.status).toBe(Z.WARTET_ANTWORT);
    // Keine zweite Parallelrunde gestartet!
    expect(r1.kette.runden).toHaveLength(1);
    expect(r1.kette.offeneAnfragen.map((x) => x.anfrageId)).toEqual([a2.anfrageId]);
    // Verlauf enthält expliziten Übergang ZUSAGE_NACHPRUEFUNG -> WARTET_ANTWORT.
    const letzter = r1.kette.verlauf.at(-1);
    expect(letzter.von).toBe(Z.ZUSAGE_NACHPRUEFUNG);
    expect(letzter.nach).toBe(Z.WARTET_ANTWORT);
    // Warteauftrag zeigt auf aktualisierte Version.
    const w = await lies(warteSchluessel(raum, "m1", start.kette.id));
    expect(w.erwarteteVersion).toBe(r1.kette.version);
    expect(w.grund).toBe("frist");
  });

  it("C-02d: harte fachlich-Absage in notfall_parallel wartet auf offene Geschwister (keine Doppelrunde)", async () => {
    const raum = await neuerRaum(basisBetrieb({
      akKonfig: { an: true, freigabeRef: "FG-EDGE-HARD", ...ZP_TEST, notfallParallel: true, notfallParallelMax: 2 },
      personen: [
        person("x1"),
        person("k1"),
        person("k2"),
        person("k3"),
        person("p1", "planer", { imSchichtdienst: false }),
      ],
    }));
    const start = await ketteStartenOderAktualisieren({
      store: laden(), raum, mandantId: "m1", datum: DATUM, dienstId: "F",
      ausloeser: "abwesenheit", ausfallPersonId: "x1", jetzt: JETZT,
      opt: { an: true, notfallParallel: true },
    });
    const [a1, a2] = start.kette.offeneAnfragen;

    // Harte fachlich-Sperre ohne folgeHinderung: maxDiensteWoche=1 (vertraglich, nicht betrieblich) + Spät am 12.05.
    const mit = await B.bestandLesen(laden(), raum);
    const m0 = mit.bestand.mandanten[0];
    const mHard = {
      ...m0,
      personen: m0.personen.map((p) => (p.id === a1.personId ? { ...p, einschraenkungen: { maxDiensteWoche: 1 } } : p)),
      abweichungen: { ...m0.abweichungen, [`${a1.personId}|2099-05-12`]: "S" },
    };
    await B.bestandSchreiben(laden(), raum, { ...mit.bestand, mandanten: [mHard] }, { erwarteterStand: mit.stand, durch: "Pruefung" });

    const r1 = await angebotZusagenInKette({
      store: laden(), sitzung: MA(raum, a1.personId), ketteId: start.kette.id, anfrageId: a1.anfrageId, jetzt: JETZT, opt: { an: true },
    });
    expect(r1.status).toBe(409);
    expect(r1.daten.code).toBe("befund-sperrt");
    expect(r1.kette.status).toBe(Z.WARTET_ANTWORT);
    expect(r1.kette.runden).toHaveLength(1);
    expect(r1.kette.offeneAnfragen.map((x) => x.anfrageId)).toEqual([a2.anfrageId]);
    const letzter = r1.kette.verlauf.at(-1);
    expect(letzter.von).toBe(Z.ZUSAGE_NACHPRUEFUNG);
    expect(letzter.nach).toBe(Z.WARTET_ANTWORT);
    const w = await lies(warteSchluessel(raum, "m1", start.kette.id));
    expect(w.erwarteteVersion).toBe(r1.kette.version);
    expect(w.grund).toBe("frist");
  });

  it("C-03: AUSFALLKETTE_AN=false oder fehlendes Betriebs-Opt-in sperrt System-Angebote fail-closed", async () => {
    expect(AUSFALLKETTE_AN).toBe(false);
    const raum = await neuerRaum(basisBetrieb());
    const start = await ketteStartenOderAktualisieren({
      store: laden(), raum, mandantId: "m1", datum: DATUM, dienstId: "F",
      ausloeser: "abwesenheit", ausfallPersonId: "x1", jetzt: JETZT, opt: { an: true },
    });
    const oa = start.kette.offeneAnfragen[0];
    const mStand = (await B.bestandLesen(laden(), raum)).bestand.mandanten[0];
    const ich = aktivePerson(mStand, oa.personId, "2099-05-10");

    // 1. offenesAngebot weist bei AUSFALLKETTE_AN=false und bei deaktiviertem Betriebsschalter ab.
    expect(offenesAngebot(mStand, oa.anfrageId, ich)).toBeNull();
    const mAus = { ...mStand, einstellungen: { ...mStand.einstellungen, ausfallkette: { an: false } } };
    expect(offenesAngebot(mAus, oa.anfrageId, ich, { ausfallAn: true })).toBeNull();

    // 2. zusagenAktion lässt System-Angebot nie durchfallen.
    const rZ = await zusagenAktion({ store: laden(), sitzung: MA(raum, oa.personId), rumpf: { anfrage: oa.anfrageId }, jetzt: JETZT });
    expect(rZ.status).toBe(404);
    expect(rZ.daten.code).toBe("angebot-unbekannt");

    // 3. absagenAktion weist ab und überschreibt/schreibt KEIN ausfallwarte:*.
    await laden().delete(warteSchluessel(raum, "m1", start.kette.id));
    const rA = await absagenAktion({ store: laden(), sitzung: MA(raum, oa.personId), rumpf: { anfrage: oa.anfrageId }, jetzt: JETZT });
    expect(rA.status).toBe(404);
    expect(await lies(warteSchluessel(raum, "m1", start.kette.id))).toBeNull();

    // 4. angebotAbsagenInKette ebenfalls fail-closed bei aus.
    const rAK = await angebotAbsagenInKette({
      store: laden(), sitzung: MA(raum, oa.personId), ketteId: start.kette.id, anfrageId: oa.anfrageId, jetzt: JETZT, opt: { an: false },
    });
    expect(rAK.status).toBe(404);

    // 5. HTTP POST /api/einsatz-zusagen darf bei AUSFALLKETTE_AN=false nicht auf zusagenAktion durchfallen.
    const { default: datenHandler } = await import("../server/funktionen/daten.mjs");
    const { sitzungAnlegen } = await import("../server/lib/sitzungen.mjs");
    const { token } = await sitzungAnlegen({
      bestand: raum, name: `Vor${oa.personId} Nach${oa.personId}`, rolle: "mitarbeiter",
      person: oa.personId, betrieb: 0, mandantId: "m1",
    }, 3600 * 1000);
    const res = await datenHandler(new Request("http://localhost:3000/api/einsatz-zusagen", {
      method: "POST",
      headers: {
        host: "localhost:3000",
        origin: "http://localhost:3000",
        authorization: `Bearer ${token}`,
        "content-type": "application/json",
      },
      body: JSON.stringify({ anfrage: oa.anfrageId }),
    }), {});
    expect(res.status).toBe(404);

    // Angebot mit bloßem angebotTyp: "system" (ohne vollständige Marke) wird ebenfalls geblockt.
    const mit = await B.bestandLesen(laden(), raum);
    const mFake = {
      ...mit.bestand.mandanten[0],
      anfragen: [
        {
          id: "fake-sys-1",
          personId: oa.personId,
          typ: "einsatz",
          status: "offen",
          von: DATUM,
          bis: DATUM,
          dienstId: "F",
          ...systemAngebotsmarke({ ketteId: start.kette.id, freigabeRef: "FG-1", am: JETZT.toISOString() }),
        },
        ...mit.bestand.mandanten[0].anfragen,
      ],
    };
    expect(offenesAngebot(mFake, "fake-sys-1", ich, { ausfallAn: false })).toBeNull();
  });

  it("C-04: Status-API neutralisiert krankmeldung_endgueltig & erzwingt Unit-Scoping für SV", async () => {
    const personen = [
      person("x1", "mitarbeiter", { bereich: "e1" }),
      person("x2", "mitarbeiter", { bereich: "e2" }),
      person("k1", "mitarbeiter", { bereich: "e1" }),
      person("k2", "mitarbeiter", { bereich: "e2" }),
      person("sv1", "subplaner", { bereich: "e1", imSchichtdienst: false }),
      person("p1", "planer", { imSchichtdienst: false }),
    ];
    const raum = await neuerRaum(basisBetrieb({
      personen,
      extra: {
        abweichungen: { [`x1|${DATUM}`]: "F", [`x2|${DATUM}`]: "S" },
        abwesenheiten: [
          { id: "ab1", personId: "x1", art: "krank", von: DATUM, bis: DATUM },
          { id: "ab2", personId: "x2", art: "krank", von: DATUM, bis: DATUM },
        ],
        dienstarten: [
          { id: "F", name: "Früh", start: "06:00", ende: "14:00", mindest: { mo_do: 1, fr: 1, sa: 1, so: 1 } },
          { id: "S", name: "Spät", start: "14:00", ende: "22:00", mindest: { mo_do: 1, fr: 1, sa: 1, so: 1 } },
        ],
      },
    }));
    const sE1 = await ketteStartenOderAktualisieren({
      store: laden(), raum, mandantId: "m1", datum: DATUM, dienstId: "F",
      ausloeser: "krankmeldung_endgueltig", ausfallPersonId: "x1", jetzt: JETZT, opt: { an: true },
    });
    const sE2 = await ketteStartenOderAktualisieren({
      store: laden(), raum, mandantId: "m1", datum: DATUM, dienstId: "S",
      ausloeser: "krankmeldung_endgueltig", ausfallPersonId: "x2", jetzt: JETZT, opt: { an: true },
    });

    const m = (await B.bestandLesen(laden(), raum)).bestand.mandanten[0];
    const sv = SV(raum, "sv1");
    const ichSv = aktivePerson(m, "sv1", "2099-05-10");
    const eigene = eigeneEinheit(m, ichSv);
    const imBereich = schichtBereich(m, sv);

    // 1. Neutralisierung für Planer (voll) und SV (unit): nirgendwo "krank" oder "ausfallPersonId".
    const sichtPlaner = sichtbareKetteFuerApi(sE1.kette, { voll: true });
    expect(sichtPlaner.ausloeser).toBe("abwesenheit");
    expect(JSON.stringify(sichtPlaner).toLowerCase()).not.toContain("krank");
    expect(sichtPlaner.ausfallPersonId).toBeUndefined();

    // 2. Unit-Scoping: SV aus e1 sieht nur Kette von e1 (und darin nur Personen aus e1), nicht Kette aus e2.
    const ketten = await ladeBetriebsketten(laden(), raum, "m1");
    const sichtSv = ketten.map((k) => sichtbareKetteFuerApi(k, { voll: false, eigene, imBereich })).filter(Boolean);
    expect(sichtSv.map((k) => k.id)).toEqual([sE1.kette.id]);
    expect(sichtSv[0].rangliste.every((r) => imBereich(r.personId, DATUM))).toBe(true);
    expect(sichtSv[0].offeneAnfragen.every((oa) => imBereich(oa.personId, DATUM))).toBe(true);
    expect(JSON.stringify(sichtSv[0]).toLowerCase()).not.toContain("k2"); // kollision-ok: feste Person-Kennung aus Fixture

    // 3. Steuerung: SV aus e1 darf e2 NICHT pausieren (403), e1 aber schon (200).
    const rFremd = await ketteSteuernAktion({ store: laden(), sitzung: sv, ketteId: sE2.kette.id, aktion: "pause", jetzt: JETZT });
    expect(rFremd.status).toBe(403);
    const rEigen = await ketteSteuernAktion({ store: laden(), sitzung: sv, ketteId: sE1.kette.id, aktion: "pause", jetzt: JETZT });
    expect(rEigen.status).toBe(200);
  });

  it("C-05: versandAktiv legt zustellwarte:* an & ausfallUeberVersandZustellen bleibt ohne Schalter dunkel", async () => {
    const raum = await neuerRaum(basisBetrieb({
      akKonfig: { an: true, freigabeRef: "FG-EDGE-V", ...ZP_TEST, notfallParallel: false },
    }));
    // Ohne aktiven Master-Schalter: kein Versand, kein zustellung:*-Eintrag.
    const resAus = await ausfallUeberVersandZustellen(laden(), {
      raum, mandantId: "m1", anfrageId: "ak-ohne", masterAn: false, jetzt: JETZT,
    });
    expect(resAus).toEqual({ ok: true, uebersprungen: true });
    expect(await lies(zustellStatusSchluessel(raum, "m1", "n-ausfall-ak-ohne", "push"))).toBeNull();

    // Mit versandAktiv: true werden zustellwarte:* angelegt und über versand.mjs verarbeitet (ohne Weg -> sauber uebersprungen).
    const start = await ketteStartenOderAktualisieren({
      store: laden(), raum, mandantId: "m1", datum: DATUM, dienstId: "F",
      ausloeser: "abwesenheit", ausfallPersonId: "x1", jetzt: JETZT,
      opt: { an: true, versandAktiv: true, sendePush: async () => ({ ok: true }) },
    });
    const aid = start.kette.offeneAnfragen[0].anfrageId;
    expect(await lies(zustellWarteSchluessel(raum, "m1", `n-ausfall-${aid}`, "push"))).toBeTruthy();
    expect(await lies(zustellWarteSchluessel(raum, "m1", `n-ausfall-${aid}`, "mail"))).toBeTruthy();
  });

  it("C-06: einzelner Zustellfehler in notfall_parallel reißt erfolgreiche Geschwister nicht ab", async () => {
    const raum = await neuerRaum(basisBetrieb());
    let aufruf = 0;
    let fehlgeschlagen = null;
    const start = await ketteStartenOderAktualisieren({
      store: laden(), raum, mandantId: "m1", datum: DATUM, dienstId: "F",
      ausloeser: "abwesenheit", ausfallPersonId: "x1", jetzt: JETZT,
      opt: {
        an: true,
        notfallParallel: true,
        sendePush: async (p) => {
          aufruf++;
          if (aufruf === 1) {
            fehlgeschlagen = p.anfrageId;
            return { ok: false, endgueltig: true, fehler: "410" };
          }
          return { ok: true };
        },
      },
    });
    expect(start.kette.offeneAnfragen).toHaveLength(3);
    const w = await lies(warteSchluessel(raum, "m1", start.kette.id));
    expect(w.grund).toBe("zustellung");
    expect(w.anfrageId).toBe(fehlgeschlagen);

    await ausfallNachfassen(laden(), { jetzt: new Date(JETZT.getTime() + 1000), opt: { an: true } });
    const kNach = await lies(ketteSchluessel(raum, "m1", start.kette.id));
    expect(kNach.runden).toHaveLength(1);
    expect(kNach.offeneAnfragen).toHaveLength(2);
    expect(kNach.offeneAnfragen.some((oa) => oa.anfrageId === fehlgeschlagen)).toBe(false);

    // Nur die fehlgeschlagene Anfrage ist geschlossen; die beiden erfolgreichen sind weiter offen.
    const mNach = (await B.bestandLesen(laden(), raum)).bestand.mandanten[0];
    expect(mNach.anfragen.find((x) => x.id === fehlgeschlagen).status).toBe("abgelehnt");
    expect(mNach.anfragen.find((x) => x.id === fehlgeschlagen).antwort).toBe("Nicht zustellbar");
    for (const oa of kNach.offeneAnfragen) {
      expect(mNach.anfragen.find((x) => x.id === oa.anfrageId).status).toBe("offen");
    }
    const wRest = await lies(warteSchluessel(raum, "m1", start.kette.id));
    expect(wRest).toMatchObject({ grund: "frist", faelligAt: start.kette.fristBis, erwarteteVersion: kNach.version });
  });

  it("C-07: ketteWeiterleiten blockiert Weiterleitung nach Tageswechsel & Monatsabschluss", async () => {
    // 1. Nach Mitternacht (datum < betriebstag(jetzt)) -> ABGEBROCHEN.
    const raumTag = await neuerRaum(basisBetrieb());
    const sTag = await ketteStartenOderAktualisieren({
      store: laden(), raum: raumTag, mandantId: "m1", datum: DATUM, dienstId: "F",
      ausloeser: "abwesenheit", ausfallPersonId: "x1", jetzt: JETZT, opt: { an: true },
    });
    const nachMitternacht = new Date("2099-05-15T22:05:00Z"); // 16.05. 00:05 CEST in Europe/Berlin
    const wTag = await ketteWeiterleiten({
      store: laden(), raum: raumTag, mandantId: "m1", ketteId: sTag.kette.id,
      grund: "frist", jetzt: nachMitternacht, opt: { an: true },
    });
    expect(wTag.kette.status).toBe(Z.ABGEBROCHEN);
    expect(wTag.kette.runden).toHaveLength(1);
    expect(await lies(warteSchluessel(raumTag, "m1", sTag.kette.id))).toBeNull();

    // 2. Nach Monatsabschluss -> ABGEBROCHEN.
    const raumMonat = await neuerRaum(basisBetrieb());
    const sMonat = await ketteStartenOderAktualisieren({
      store: laden(), raum: raumMonat, mandantId: "m1", datum: DATUM, dienstId: "F",
      ausloeser: "abwesenheit", ausfallPersonId: "x1", jetzt: JETZT, opt: { an: true },
    });
    const mit = await B.bestandLesen(laden(), raumMonat);
    const mAbg = { ...mit.bestand.mandanten[0], monatsabschluss: { "2099-05": { abgeschlossen: true } } };
    await B.bestandSchreiben(laden(), raumMonat, { ...mit.bestand, mandanten: [mAbg] }, { erwarteterStand: mit.stand, durch: "Pruefung" });
    const wMonat = await ketteWeiterleiten({
      store: laden(), raum: raumMonat, mandantId: "m1", ketteId: sMonat.kette.id,
      grund: "frist", jetzt: new Date(JETZT.getTime() + 5000), opt: { an: true },
    });
    expect(wMonat.kette.status).toBe(Z.ABGEBROCHEN);
    expect(wMonat.kette.runden).toHaveLength(1);
  });

  it("C-08: ausfallkette:* & ausfallwarte:* werden vor bestandSchreiben geschrieben und bei Fehler zurückgerollt", async () => {
    const raum = await neuerRaum(basisBetrieb());
    const basisStore = laden();
    const reihenfolge = [];
    let failNaechstesBestand = false;

    let aktiverRaum = raum;
    const spyStore = {
      get: (k, o) => basisStore.get(k, o),
      getMetadata: (k) => basisStore.getMetadata(k),
      getWithMetadata: (k, o) => basisStore.getWithMetadata(k, o),
      list: (o) => basisStore.list(o),
      delete: (k) => basisStore.delete(k),
      setJSONWennNeu: (k, v, o) => basisStore.setJSONWennNeu(k, v, o),
      setJSON: async (k, v, o) => {
        if (k.startsWith("ausfallkette:")) reihenfolge.push("ausfallkette");
        else if (k.startsWith("ausfallwarte:")) reihenfolge.push("ausfallwarte");
        else if (k.includes(aktiverRaum) && !k.startsWith("ausfallmeta:") && !k.startsWith("zustellwarte:")) {
          reihenfolge.push("bestand");
          if (failNaechstesBestand) throw new Error("simulierter Schreibfehler");
        }
        return basisStore.setJSON(k, v, o);
      },
    };

    const okStart = await ketteStartenOderAktualisieren({
      store: spyStore, raum, mandantId: "m1", datum: DATUM, dienstId: "F",
      ausloeser: "abwesenheit", ausfallPersonId: "x1", jetzt: JETZT, opt: { an: true },
    });
    expect(okStart.kette.status).toBe(Z.WARTET_ANTWORT);
    const idxK = reihenfolge.indexOf("ausfallkette");
    const idxW = reihenfolge.indexOf("ausfallwarte");
    const idxB = reihenfolge.indexOf("bestand");
    expect(idxK).toBeGreaterThanOrEqual(0);
    expect(idxW).toBeGreaterThanOrEqual(0);
    expect(idxB).toBeGreaterThan(idxK);
    expect(idxB).toBeGreaterThan(idxW);

    // Fehler beim zweiten Raum -> Rollback verhindert verwaiste Kette/Warteauftrag/Angebote/Zustellwarte.
    const raumFail = await neuerRaum(basisBetrieb());
    aktiverRaum = raumFail;
    failNaechstesBestand = true;
    await expect(ketteStartenOderAktualisieren({
      store: spyStore, raum: raumFail, mandantId: "m1", datum: DATUM, dienstId: "F",
      ausloeser: "abwesenheit", ausfallPersonId: "x1", jetzt: JETZT, opt: { an: true, versandAktiv: true },
    })).rejects.toThrow();
    expect(await ladeBetriebsketten(basisStore, raumFail, "m1")).toEqual([]);
    const zwRest = await basisStore.list({ prefix: `zustellwarte:${raumFail}:` });
    const zwBlobs = Array.isArray(zwRest) ? zwRest : (zwRest && zwRest.blobs) || [];
    expect(zwBlobs).toEqual([]);
    const mFail = (await B.bestandLesen(basisStore, raumFail)).bestand.mandanten[0];
    expect(mFail.anfragen).toEqual([]);
  });

  it("C-12: Europe/Berlin-Fristformatierung (CET/CEST) & zustellen-Mitteilung an Planung bei Zusage", async () => {
    const ketteWinter = { id: "ak-w", datum: "2026-01-15", dienstId: "F", dringlichkeit: "normal", runden: [] };
    const w = baueNeutraleAnfrageMitteilung({
      kette: ketteWinter, personId: "k1", da: { name: "Früh", start: "06:00", ende: "14:00" },
      fristBis: "2026-01-15T09:00:00.000Z", anfrageId: "a-w",
    });
    expect(w.nachricht.text).toContain("15.01. 10:00 Uhr");
    expect(w.nachricht.text).not.toContain("UTC"); // kollision-ok: feste Zeitzonenangabe, keine Zufalls-ID

    const ketteSommer = { id: "ak-s", datum: "2099-07-10", dienstId: "F", dringlichkeit: "normal", runden: [] };
    const s = baueNeutraleAnfrageMitteilung({
      kette: ketteSommer, personId: "k1", da: { name: "Früh", start: "06:00", ende: "14:00" },
      fristBis: "2099-07-10T09:00:00.000Z", anfrageId: "a-s",
    });
    expect(s.nachricht.text).toContain("10.07. 11:00 Uhr");
    expect(s.nachricht.text).not.toContain("UTC"); // kollision-ok: feste Zeitzonenangabe, keine Zufalls-ID

    // angebotZusagenInKette liefert zustellen (einsatzZugesagt an aktive Planung, nie an zusagende Person).
    const raum = await neuerRaum(basisBetrieb());
    const start = await ketteStartenOderAktualisieren({
      store: laden(), raum, mandantId: "m1", datum: DATUM, dienstId: "F",
      ausloeser: "abwesenheit", ausfallPersonId: "x1", jetzt: JETZT, opt: { an: true },
    });
    const oa = start.kette.offeneAnfragen[0];
    const erg = await angebotZusagenInKette({
      store: laden(), sitzung: MA(raum, oa.personId), ketteId: start.kette.id, anfrageId: oa.anfrageId, jetzt: JETZT, opt: { an: true },
    });
    expect(erg.status).toBe(200);
    expect(Array.isArray(erg.zustellen)).toBe(true);
    expect(erg.zustellen).toContain(`n-einsatz-${oa.anfrageId}-p1`);
    const mNach = (await B.bestandLesen(laden(), raum)).bestand.mandanten[0];
    const msg = mNach.nachrichten.find((n) => n.id === `n-einsatz-${oa.anfrageId}-p1`);
    expect(msg).toMatchObject({ personId: "p1", art: "einsatzZugesagt", ziel: "plan" });
  });

  it("C-09: rechte.mjs validiert/strippt einstellungen.ausfallkette & RECHTEMATRIX.md nennt Env-Default false", () => {
    const altM = basisBetrieb({ akKonfig: null });
    const neuOhneRef = { ...altM, einstellungen: { ...altM.einstellungen, ausfallkette: { an: true } } };
    expect(ausfallketteZusammen(altM, neuOhneRef, { person: "lt1" }, "leitung").grund).toMatch(/freigabeRef/);

    const neuFremd = { ...altM, einstellungen: { ...altM.einstellungen, ausfallkette: { an: false, extra: 1 } } };
    expect(ausfallketteZusammen(altM, neuFremd, { person: "lt1" }, "leitung").grund).toMatch(/unbekannt/);

    const neuMax = { ...altM, einstellungen: { ...altM.einstellungen, ausfallkette: { an: true, freigabeRef: "FG-1", zustellpruefungOk: true, zustellpruefungAm: "2026-12-22T09:00:00.000Z", zustellpruefungRef: "ZP-1", notfallParallelMax: 1 } } };
    expect(ausfallketteZusammen(altM, neuMax, { person: "lt1" }, "leitung").grund).toMatch(/notfallParallelMax/);

    const neuOhneZp = { ...altM, einstellungen: { ...altM.einstellungen, ausfallkette: { an: true, freigabeRef: "FG-1" } } };
    expect(ausfallketteZusammen(altM, neuOhneZp, { person: "lt1" }, "leitung").grund).toMatch(/Zustellprüfung/);

    const neuOk = { ...altM, einstellungen: { ...altM.einstellungen, ausfallkette: { an: true, freigabeRef: "FG-1", zustellpruefungOk: true, zustellpruefungAm: "2026-12-22T09:00:00.000Z", zustellpruefungRef: "ZP-1", notfallParallel: true, notfallParallelMax: 4, fristNormalMin: 120 } } };
    // Nicht-org.edit (Planung) darf nicht aktivieren.
    const vonPlaner = ausfallketteZusammen(altM, neuOk, { person: "p1" }, "planer");
    expect(vonPlaner.mandant.einstellungen.ausfallkette).toBeUndefined();
    // Leitung darf aktivieren; Server setzt geaendertAm / geaendertVon.
    const vonLeitung = ausfallketteZusammen(altM, neuOk, { person: "lt1" }, "leitung");
    expect(vonLeitung.grund).toBeUndefined();
    expect(vonLeitung.mandant.einstellungen.ausfallkette).toMatchObject({
      an: true, freigabeRef: "FG-1", zustellpruefungOk: true, zustellpruefungAm: "2026-12-22T09:00:00.000Z", zustellpruefungRef: "ZP-1",
      notfallParallel: true, notfallParallelMax: 4, fristNormalMin: 120, geaendertVon: "lt1",
    });
    expect(typeof vonLeitung.mandant.einstellungen.ausfallkette.geaendertAm).toBe("string");

    // Neuer Betrieb verwirft mitgeschicktes einstellungen.ausfallkette.
    expect(ausfallketteVerwerfen(neuOk).einstellungen.ausfallkette).toBeUndefined();

    // RECHTEMATRIX.md spiegelt primär CENTRIC_AUSFALLKETTE_AN und den Alt-Fallback AUSFALLKETTE_AN (Default false).
    const rmText = readFileSync(path.resolve(process.cwd(), "RECHTEMATRIX.md"), "utf8");
    expect(rmText).toContain('process.env.CENTRIC_AUSFALLKETTE_AN === "true"');
    expect(rmText).toContain('process.env.AUSFALLKETTE_AN === "true"');
  });

  it("C-10: erkenneUnterbesetzungen mit personId filtert fremde Lücken & unterstützt > 14 Tage", () => {
    const m = basisBetrieb({
      extra: {
        dienstarten: [
          { id: "F", name: "Früh", start: "06:00", ende: "14:00", mindest: { mo_do: 1, fr: 1, sa: 1, so: 1 } },
          { id: "S", name: "Spät", start: "14:00", ende: "22:00", mindest: { mo_do: 1, fr: 1, sa: 1, so: 1 } },
        ],
        abweichungen: {
          "x1|2099-05-15": "F",
          "x1|2099-06-01": "F", // Tag 18 ab 2099-05-15 (> 14 Tage!)
        },
        abwesenheiten: [{ id: "ab1", personId: "x1", art: "krank", von: "2099-05-15", bis: "2099-06-03" }],
      },
    });
    // Ohne personId werden auch vorbestehende fremde S-Lücken gemeldet.
    const alle = erkenneUnterbesetzungen(m, { heute: "2099-05-15", tage: 20, ausloeser: "krankmeldung_endgueltig" });
    expect(alle.some((f) => f.dienstId === "S")).toBe(true);
    // Mit personId: "x1" werden ausschließlich die von x1 verlassenen F-Dienste (inkl. Tag 18) gemeldet.
    const gezielt = erkenneUnterbesetzungen(m, { heute: "2099-05-15", tage: 20, ausloeser: "krankmeldung_endgueltig", personId: "x1" });
    expect(gezielt.map((f) => `${f.datum}|${f.dienstId}`)).toEqual(["2099-05-15|F", "2099-06-01|F"]);
  });

  it("C-11: fail-closed ohne setJSONWennNeu, Erhalt von ausfallwarte bei schalterAus & Claim-Aufräumen", async () => {
    const raum = await neuerRaum(basisBetrieb());
    const start = await ketteStartenOderAktualisieren({
      store: laden(), raum, mandantId: "m1", datum: DATUM, dienstId: "F",
      ausloeser: "abwesenheit", ausfallPersonId: "x1", jetzt: JETZT, opt: { an: true },
    });
    const nachFrist = new Date(Date.parse(start.kette.fristBis) + 1000);
    const basisStore = laden();

    // 1. Store ohne setJSONWennNeu -> fail-closed (keine Ausführung, kein unsicherer Claim).
    const ohneAtomar = {
      get: (k, o) => basisStore.get(k, o),
      setJSON: (k, v, o) => basisStore.setJSON(k, v, o),
      delete: (k) => basisStore.delete(k),
      list: (o) => basisStore.list(o),
    };
    const rFailClosed = await ausfallNachfassen(ohneAtomar, { jetzt: nachFrist, opt: { an: true } });
    expect(rFailClosed.bearbeitet).toBe(0);
    expect(rFailClosed.uebersprungen).toBeGreaterThanOrEqual(1);
    expect(await lies(claimSchluessel(raum, "m1", start.kette.id, start.kette.version))).toBeNull();

    // 2. Vorübergehend abgeschalteter Schalter (opt.an=false) -> ausfallwarte bleibt erhalten, Claim wird freigegeben.
    await ausfallNachfassen(basisStore, { jetzt: nachFrist, opt: { an: false } });
    expect(await lies(warteSchluessel(raum, "m1", start.kette.id))).not.toBeNull();
    expect(await lies(claimSchluessel(raum, "m1", start.kette.id, start.kette.version))).toBeNull();

    // 3. Überholte/beendete ausfallclaim:*-Schlüssel werden bereinigt.
    const altClaimKey = claimSchluessel(raum, "m1", start.kette.id, 1);
    await basisStore.setJSON(altClaimKey, { claimedAt: JETZT.toISOString(), grund: "frist" });
    const geloescht = await bereinigeAusfallClaims(basisStore, { jetzt: nachFrist });
    expect(geloescht).toBeGreaterThanOrEqual(1);
    expect(await lies(altClaimKey)).toBeNull();
  });

  it("C-13: Crash nach bestandSchreiben (Angebot genehmigt) rekonstruiert BESETZT statt GELOEST_EXTERN", async () => {
    const raum = await neuerRaum(basisBetrieb());
    const start = await ketteStartenOderAktualisieren({
      store: laden(), raum, mandantId: "m1", datum: DATUM, dienstId: "F",
      ausloeser: "abwesenheit", ausfallPersonId: "x1", jetzt: JETZT, opt: { an: true },
    });
    const oa = start.kette.offeneAnfragen[0];
    // Simuliere Zustand direkt nach bestandSchreiben() vor schreibJSON(BESETZT).
    const mit = await B.bestandLesen(laden(), raum);
    const m0 = mit.bestand.mandanten[0];
    const mNachZusage = {
      ...m0,
      abweichungen: { ...m0.abweichungen, [`${oa.personId}|${DATUM}`]: "F" },
      anfragen: m0.anfragen.map((a) => (a.id === oa.anfrageId ? { ...a, status: "genehmigt" } : a)),
    };
    await B.bestandSchreiben(laden(), raum, { ...mit.bestand, mandanten: [mNachZusage] }, { erwarteterStand: mit.stand, durch: "Pruefung" });

    const rec = await ketteWeiterleiten({
      store: laden(), raum, mandantId: "m1", ketteId: start.kette.id,
      grund: "frist", jetzt: new Date(JETZT.getTime() + 5000), opt: { an: true },
    });
    expect(rec.kette.status).toBe(Z.BESETZT);
    expect(rec.kette.besetztDurch).toBe(oa.personId);
  });

  it("C-14: AusfallketteLeitstand entfernt m.nachbesetzungsketten-Fallback & zeigt notfall_oeffnen nur bei Freigabe", () => {
    const h = React.createElement;
    const mOhneParallel = basisBetrieb({
      akKonfig: { an: true, freigabeRef: "FG-1", ...ZP_TEST, notfallParallel: false },
      extra: { nachbesetzungsketten: [{ id: "dead-1", datum: DATUM, dienstId: "F", status: "WARTET_ANTWORT" }] },
    });
    const sitzOhne = { mandant: mOhneParallel, rolle: "planer", person: { id: "p1", rolle: "planer", bereich: "ALLE" } };
    auswertungSchalterSetzen({ ausfallketteMaster: true });
    try {
      const htmlLeer = renderToStaticMarkup(h(AusfallketteLeitstand, { sitz: sitzOhne }));
      expect(htmlLeer).not.toContain("dead-1");
      expect(htmlLeer).toContain("Keine automatische Kette aktiv");

      const ketteOffen = { id: "ak-ui-1", datum: DATUM, dienstId: "F", status: "WARTET_ANTWORT", modus: "sequenziell", verlauf: [] };
      const htmlOhneBtn = renderToStaticMarkup(h(AusfallketteLeitstand, { sitz: sitzOhne, initialKetten: [ketteOffen] }));
      expect(htmlOhneBtn).not.toContain("Notfall parallel öffnen");

      const mMitParallel = basisBetrieb({ akKonfig: { an: true, freigabeRef: "FG-1", ...ZP_TEST, notfallParallel: true } });
      const sitzMit = { mandant: mMitParallel, rolle: "planer", person: { id: "p1", rolle: "planer", bereich: "ALLE" } };
      const htmlMitBtn = renderToStaticMarkup(h(AusfallketteLeitstand, { sitz: sitzMit, initialKetten: [ketteOffen] }));
      expect(htmlMitBtn).toContain("Notfall parallel öffnen");
    } finally {
      auswertungSchalterSetzen(null);
    }
  });
});
