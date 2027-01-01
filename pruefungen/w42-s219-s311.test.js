/* ==========================================================================
   W42 — S2-19 (`vorgabenBefunde` Server-Prüfung) & S3-11 (clientseitiges CSV-Audit)

   Prüft:
   1. S2-19:
      - `vorgabeMuss` steht in `SERVER_REGELN` (`serverSetztDurch("vorgabeMuss") === true`,
        `sperrtBefund("vorgabeMuss") === false`; `vorgabeSoll` und `vorgabeOffen` bleiben Hinweise).
      - `fachpruefungUebermittlung` / `fachpruefungUebermittlungAsync` berechnet interne Muss-Vorgaben
        autoritativ am Server (ausdrückliche Abweichung, gelöschte Abweichung B-H5, Strukturänderung),
        liefert neutrale Katalogtexte (kein Freitext-Leak aus `vorgabe.name`), lässt Altbestand
        unberührt, erkennt aber eine neu hinzukommende zweite Muss-Verletzung (`regelId`).
      - Voll-PUT (`/api/bestand`, inkl. Manipulationsversuch `vorgaben: []` durch `planer`),
        `sofortAktion` (`/api/plan-sofort`) und `veroeffentlichenAktion` (`/api/plan-veroeffentlichen`)
        weisen unbestätigte Muss-Verstöße mit 409 (`bestaetigung-noetig` / `fachbefunde`) ab und
        speichern mit gültiger Bestätigung (`bestaetigungen`) sauber durch.
   2. S3-11:
      - `csvExportAuditPruefen` & `POST /api/csv-export-audit`: geschlossenes Schema (422 bei
        unbekannten Feldern, Dateinamen, Personen- oder Nutzdaten), strenge Mandantentrennung
        (`m1` vs. `m2`), Rollenschutz je Exportart (`org.edit`, `account.view.all`, `account.view.own`,
        `plan.edit.unit`), Betreiber/Demo/Sicherungsschlüssel 403, Betriebsrat 403 ohne Spur (`W170/F18`).
      - PII-freie Protokollierung in `centric-spur` (`spurLesen` / `spurFuerBetreiber`) und Sichtbarkeit
        eigener Exporte in `GET /api/auskunft` (`protokollZurPerson`).
      - Client-Aktionen (`ausgaben.js`, `stammdaten.js`) wahren Formelschutz (`X1–X8`: BOM, CRLF,
        `=`, `+`, `-`, `@`), lösen im angemeldeten Zustand PII-freie Audit-Aufrufe aus und blockieren
        den CSV-Download weder offline noch bei Netzfehlern.
   ========================================================================== */
// zeit-ok: feste synthetische Prüfdaten (2026-11 / 2099-05); Wanduhr nur für Spur-Schlüssel des Tages.
import { describe, it, expect, beforeAll, afterAll, vi } from "vitest";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { BEFUND_KATALOG, SERVER_REGELN, serverSetztDurch, sperrtBefund } from "../server/lib/bestaetigungen.mjs";
import { fachpruefungUebermittlung, fachpruefungUebermittlungAsync } from "../server/lib/schutzdurchsetzung.mjs";
import { entwurfZellenHash, aufgeloesterMonat, planInhaltHash } from "../server/lib/entwurfsmodell.mjs";
import { sofortAktion } from "../server/lib/plan-sofort.mjs";
import { veroeffentlichenAktion } from "../server/lib/plan-veroeffentlichen.mjs";
import { CSV_EXPORT_RECHTE, CSV_EXPORT_TABELLEN, csvExportAuditPruefen } from "../server/lib/csv-export-audit.mjs";
import * as SP from "../src/speicher.js";

const DOWNLOADS = [];
vi.mock("../src/lib/download.js", async (original) => ({
  ...(await original()),
  lade: (name, inhalt, typ) => {
    DOWNLOADS.push({ name, inhalt: String(inhalt), typ });
    return true;
  },
}));

let aktionenAusgaben, aktionenStammdaten;

const WIRT = "127.0.0.1:3000";
const YM = "2099-05";
const HEUTE = "2099-05-10";
const JETZT = new Date("2099-05-10T10:00:00.000Z");

let wurzel, laden, daten, B, G, sitzungAnlegen, schutz, raumNr = 0;
const kopie = (x) => JSON.parse(JSON.stringify(x));

let reqNr = 0;
async function anfrage(pfad, { methode = "GET", rumpf, token } = {}) {
  reqNr += 1;
  const kopf = {
    host: WIRT,
    origin: `http://${WIRT}`,
    "x-forwarded-for": `10.84.${Math.floor(reqNr / 250) % 250}.${(reqNr % 250) + 1}`,
  };
  if (methode !== "GET") kopf["content-type"] = "application/json";
  if (token) kopf.authorization = `Bearer ${token}`;
  const res = await daten(new Request(`http://${WIRT}${pfad}`, {
    method: methode,
    headers: kopf,
    ...(methode === "GET" ? {} : { body: typeof rumpf === "string" ? rumpf : JSON.stringify(rumpf ?? {}) }),
  }), {});
  let body = {};
  try { body = await res.json(); } catch { /* leer */ }
  return { status: res.status, daten: body };
}

const bauePerson = (id, rolle = "mitarbeiter", einheit = "e1", extra = {}) => ({
  id,
  vorname: `Vor${id}`,
  nachname: `Nach${id}`,
  rolle,
  bereich: rolle === "leitung" || rolle === "planer" || rolle === "betriebsrat" ? "ALLE" : einheit,
  status: "aktiv",
  geburtstag: "1985-04-12",
  eintritt: "2020-01-01",
  wochenstunden: 40,
  urlaubsanspruch: 30,
  qualifikationen: [],
  qualNachweise: [],
  zugehoerigkeit: [{ ab: "2020-01-01", einheitId: einheit }],
  ...extra,
});

const mussFolgeVorgabe = (id = "v-keinf", name = "GEHEIMER-VORGABENAME-S219", von = ["S"], dann = ["F"]) => ({
  id,
  name,
  regelart: "musterregel",
  parameter: { art: "verbotenFolge", von, dann },
  geltung: { art: "betrieb" },
  bezug: "monat",
  staerke: "muss",
  prioritaet: 1,
  grundlage: { art: "hausregel" },
  status: "aktiv",
  geaendertAm: "2099-04-01T08:00:00.000Z",
  geaendertVon: "l1",
  aktiviertAm: "2099-04-01T08:00:00.000Z",
  aktiviertVon: "l1",
  version: 1,
});

function baueBetrieb(id = "m1", name = "Haus Eins", extra = {}) {
  return {
    id,
    name,
    branche: "pflege",
    bundesland: "BE",
    einheitLabel: "Station",
    status: "aktiv",
    tarif: "pro",
    einheiten: [{ id: "e1", name: "Station 1", versatzTage: 0 }, { id: "e2", name: "Station 2", versatzTage: 0 }],
    dienstarten: [
      { id: "F", name: "Früh", kurz: "F", start: "06:00", ende: "14:00", pause: 30 },
      { id: "S", name: "Spät", kurz: "S", start: "11:00", ende: "19:00", pause: 30 },
    ],
    zyklus: { tage: ["-", "-", "-", "-", "-", "-", "-"], wochen: 1 },
    anker: "2099-05-04",
    einstellungen: { ruhezeit: 11, maxFolge: 6 },
    qualifikationen: [],
    personen: [
      bauePerson("a1", "mitarbeiter", "e1"),
      bauePerson("a2", "mitarbeiter", "e2"),
      bauePerson("s1", "subplaner", "e1"),
      bauePerson("p1", "planer", "e1"),
      bauePerson("l1", "leitung", "e1"),
      bauePerson("r1", "betriebsrat", "e1"),
    ],
    abweichungen: {},
    abwesenheiten: [],
    krankmeldungen: [],
    anfragen: [],
    wuensche: [],
    einspruenge: [],
    ausschreibungen: [],
    selbstplanung: [],
    nachrichten: [],
    notrufe: [],
    erfassung: {},
    einstempeln: {},
    fahrzeiten: {},
    checks: {},
    ansichten: [],
    kompetenzen: [],
    einarbeitung: [],
    aenderungen: [],
    bestaetigungen: [],
    dienstbuch: [],
    uebergaben: [],
    protokoll: [],
    planstaende: {},
    freigaben: {},
    monatsabschluss: {},
    istEingefroren: {},
    standorte: [],
    zuschlaege: [],
    vorgaben: [mussFolgeVorgabe()],
    ...extra,
  };
}

async function neuerRaum(mandanten) {
  const raum = `w42-raum-${++raumNr}`;
  const roh = { version: 9, stand: 1, mandanten };
  await B.bestandSchreiben(laden(), raum, G.personenAngleichen(G.uebergabenAngleichen(roh)), { durch: "Pruefung" });
  return raum;
}

beforeAll(async () => {
  wurzel = await mkdtemp(path.join(tmpdir(), "centric-w42-s219-s311-"));
  process.env.CENTRIC_DATEN = wurzel;
  process.env.CENTRIC_ABLAGE = "dateien";
  process.env.CENTRIC_PFEFFER = ["pfeffer", "w42", "synthetisch", "pruefung", "0001"].join("-");
  schutz = await import("../server/lib/schutz.mjs");
  for (const art of Object.keys(schutz.GRENZEN)) {
    schutz.GRENZEN[art] = { ...schutz.GRENZEN[art], versuche: 100000 };
  }
  const { getStore } = await import("../server/lib/ablage.mjs");
  laden = () => getStore({ name: "centric", consistency: "strong" });
  daten = (await import("../server/funktionen/daten.mjs")).default;
  B = await import("../server/lib/bestand.mjs");
  G = await import("../server/lib/gestalt.mjs");
  ({ sitzungAnlegen } = await import("../server/lib/sitzungen.mjs"));
  ({ aktionenAusgaben } = await import("../src/app/aktionen/ausgaben.js"));
  ({ aktionenStammdaten } = await import("../src/app/aktionen/stammdaten.js"));
}, 120000);

afterAll(async () => {
  vi.restoreAllMocks();
  SP.abmelden(true);
  if (wurzel) await rm(wurzel, { recursive: true, force: true });
});

describe("S2-19 — vorgabenBefunde Server-Prüfung", () => {
  it("klassifiziert vorgabeMuss in SERVER_REGELN als bestätigungspflichtig (nicht sperrend) und lässt Soll/Offen als Hinweis", () => {
    expect(SERVER_REGELN).toContain("vorgabeMuss");
    expect(serverSetztDurch("vorgabeMuss")).toBe(true);
    expect(sperrtBefund("vorgabeMuss")).toBe(false);
    expect(BEFUND_KATALOG.vorgabeMuss).toMatchObject({ stufe: "achtung", sperrt: false });
    expect(SERVER_REGELN).not.toContain("vorgabeSoll");
    expect(SERVER_REGELN).not.toContain("vorgabeOffen");
    expect(serverSetztDurch("vorgabeSoll")).toBe(false);
    expect(serverSetztDurch("vorgabeOffen")).toBe(false);
  });

  it("prüft Muss-Vorgaben in fachpruefungUebermittlung (sync/async), schützt vor Freitext-Leak und respektiert Altbestand vs. neue Zweitregel", async () => {
    // S endet 19:00, F beginnt 06:00 -> 11 h Ruhezeit eingehalten, aber verbotenFolge S -> F verletzt!
    const alt = baueBetrieb("m1", "Haus Eins", {
      abweichungen: { "a1|2099-05-12": "S" },
    });
    const neu = kopie(alt);
    neu.abweichungen["a1|2099-05-13"] = "F";

    const erg = fachpruefungUebermittlung(alt, neu, HEUTE);
    expect(erg).not.toBeNull();
    expect(erg.sperre).toBeUndefined();
    expect(erg.warnungen).toHaveLength(1);
    expect(erg.warnungen[0]).toMatchObject({
      personId: "a1",
      datum: "2099-05-13",
      dienstId: "F",
      befunde: [{ regel: "vorgabeMuss", stufe: "achtung", text: BEFUND_KATALOG.vorgabeMuss.text }],
    });
    expect(JSON.stringify(erg)).not.toContain("GEHEIMER-VORGABENAME-S219");

    const asyncErg = await fachpruefungUebermittlungAsync(alt, neu, HEUTE);
    expect(asyncErg).toEqual(erg);

    // Mit Einzelbestätigung → zulässig (null)
    const mitBest = kopie(neu);
    mitBest.bestaetigungen = [{
      id: "best-s219-1",
      personId: "a1",
      datum: "2099-05-13",
      dienstId: "F",
      befunde: [{ regel: "vorgabeMuss", stufe: "achtung" }],
    }];
    expect(fachpruefungUebermittlung(alt, mitBest, HEUTE)).toBeNull();

    // Soll-Vorgabe allein verlangt serverseitig keine Bestätigung
    const altSoll = baueBetrieb("m1", "Haus Eins", {
      abweichungen: { "a1|2099-05-12": "S" },
      vorgaben: [{ ...mussFolgeVorgabe("v-soll"), staerke: "soll" }],
    });
    const neuSoll = kopie(altSoll);
    neuSoll.abweichungen["a1|2099-05-13"] = "F";
    expect(fachpruefungUebermittlung(altSoll, neuSoll, HEUTE)).toBeNull();

    // Altbestand blockiert nicht; kommt jedoch eine zweite Muss-Vorgabe (z. B. Zählregel max 1 F im Monat) neu verletzt hinzu, greift die Warnung!
    const zaehlMuss = {
      id: "v-maxf1",
      name: "Hoechstens ein Fruehdienst",
      regelart: "zaehlregel",
      parameter: { ereignis: "F", richtung: "hoechstens", grenze: 1, fenster: { art: "kalendermonat" } },
      geltung: { art: "betrieb" },
      bezug: "monat",
      staerke: "muss",
      prioritaet: 2,
      grundlage: { art: "hausregel" },
      status: "aktiv",
      version: 1,
    };
    const altBestehend = baueBetrieb("m1", "Haus Eins", {
      abweichungen: { "a1|2099-05-12": "S", "a1|2099-05-13": "F" },
      vorgaben: [mussFolgeVorgabe("v-keinf"), zaehlMuss],
    });
    // Strukturelle Änderung (Einheit-Versatz an unbeteiligter Einheit e2), a1|2099-05-13 hat weiter nur den alten Befund VORGABE-V-KEINF -> kein neuer Befund
    const neuUnveraendert = kopie(altBestehend);
    neuUnveraendert.einheiten[1].versatzTage = 1;
    expect(fachpruefungUebermittlung(altBestehend, neuUnveraendert, HEUTE)).toBeNull();

    // Kommt am 2099-05-20 ein zweiter Frühdienst über den Zyklus hinzu, verletzt auch 2099-05-13 nun neu VORGABE-V-MAXF1 -> Warnung + Sammelbestätigung möglich!
    const neuStrukturVerletzt = kopie(altBestehend);
    neuStrukturVerletzt.zyklus = { tage: ["F", "-", "-", "-", "-", "-", "-"], wochen: 1 };
    const strukturErg = fachpruefungUebermittlung(altBestehend, neuStrukturVerletzt, HEUTE);
    expect(strukturErg && Array.isArray(strukturErg.warnungen)).toBe(true);
    expect(strukturErg.sammelVorschlag.some((s) => s.regel === "vorgabeMuss" && s.einheitId === "e1")).toBe(true);
  });

  it("setzt Muss-Vorgaben auf PUT /api/bestand (inkl. Manipulationsversuch vorgaben: []), plan-sofort und plan-veroeffentlichen durch", async () => {
    const m1 = baueBetrieb("m1", "Haus Eins", {
      abweichungen: { "a1|2099-05-12": "S" },
      freigaben: { [YM]: { stand: 1, zeit: "2099-05-01T08:00:00.000Z", durch: null } },
      einstellungen: {
        ruhezeit: 11,
        maxFolge: 6,
        entwurfsmodell: { aktiv: true, am: "2099-04-01T08:00:00.000Z", von: "l1" },
      },
    });
    const inhalt0 = planInhaltHash(aufgeloesterMonat(m1, YM));
    m1.veroeffentlichung = {
      [YM]: {
        version: 1,
        inhalt: inhalt0,
        am: "2099-05-01T08:00:00.000Z",
        von: "l1",
        rolle: "leitung",
        art: "veroeffentlichung",
        verlauf: [{ version: 1, art: "veroeffentlichung", am: "2099-05-01T08:00:00.000Z", von: "l1", inhalt: inhalt0, geaendert: 0 }],
      },
    };
    const raum = await neuerRaum([m1]);
    const plSitz = { bestand: raum, name: "VorP1 NachP1", rolle: "planer", person: "p1", betrieb: 0, mandantId: "m1" };

    // 1. PUT /api/bestand (unveröffentlichter Betrieb): Planer versucht vorgaben: [] mitzuschicken, um vorgabeMuss ohne Bestätigung zu umgehen → 409!
    const mPut = baueBetrieb("m1", "Haus Eins", {
      abweichungen: { "a1|2099-05-12": "S" },
    });
    const raumPut = await neuerRaum([mPut]);
    const plPutToken = (await sitzungAnlegen({ bestand: raumPut, name: "VorP1 NachP1", rolle: "planer", person: "p1", betrieb: 0, mandantId: "m1" }, 3600000)).token;
    const gelesen = await anfrage("/api/bestand", { token: plPutToken });
    expect(gelesen.status).toBe(200);
    const putManipuliert = kopie(gelesen.daten.bestand);
    putManipuliert.mandanten[0].vorgaben = [];
    putManipuliert.mandanten[0].abweichungen["a1|2099-05-13"] = "F";
    const abgewiesenPut = await anfrage("/api/bestand", {
      methode: "PUT",
      token: plPutToken,
      rumpf: { bestand: putManipuliert, etag: gelesen.daten.etag, durch: "Pruefung" },
    });
    expect(abgewiesenPut.status).toBe(409);
    expect(abgewiesenPut.daten.fachbefunde).toHaveLength(1);
    expect(abgewiesenPut.daten.fachbefunde[0].befunde[0].regel).toBe("vorgabeMuss");

    // 2. Sofortweg (sofortAktion): ohne Bestätigung 409 bestaetigung-noetig, mit Bestätigung 200
    const sofortOhne = await sofortAktion({
      store: laden(),
      sitzung: plSitz,
      rumpf: { ym: YM, basisVersion: 1, zellen: [{ person: "a1", tag: "2099-05-13", wert: "F" }] },
      jetzt: JETZT,
    }, true);
    expect(sofortOhne.status).toBe(409);
    expect(sofortOhne.daten.code).toBe("bestaetigung-noetig");
    expect(sofortOhne.daten.fachbefunde[0].befunde[0].regel).toBe("vorgabeMuss");

    const sofortMit = await sofortAktion({
      store: laden(),
      sitzung: plSitz,
      rumpf: {
        ym: YM,
        basisVersion: 1,
        zellen: [{ person: "a1", tag: "2099-05-13", wert: "F" }],
        bestaetigungen: [{
          id: "best-sofort-s219",
          personId: "a1",
          datum: "2099-05-13",
          dienstId: "F",
          aktion: "plan",
          befunde: [{ regel: "vorgabeMuss" }],
          grundArt: "sonstiges",
          grund: "Abgesprochener Einsatz trotz Hausregel",
        }],
      },
      jetzt: JETZT,
    }, true);
    expect(sofortMit.status).toBe(200);

    // 3. Plan veröffentlichen (veroeffentlichenAktion): Entwurf mit neuem Muss-Verstoß am 2099-05-20/21 → Prüfmodus warnend: 1, Schreiben ohne Bestätigung 409, mit Bestätigung 200
    const nachSofort = await B.bestandLesenStreng(laden(), raum);
    const mAkt = nachSofort.bestand.mandanten[0];
    mAkt.abweichungen["a1|2099-05-20"] = "S";
    mAkt.veroeffentlichung[YM].inhalt = planInhaltHash(aufgeloesterMonat(mAkt, YM));
    mAkt.entwurfAbweichungen = {
      "a1|2099-05-21": { wert: "F", basis: "-", herkunft: "mensch", am: "2099-05-10T09:00:00.000Z", von: "p1" },
    };
    const eHash = entwurfZellenHash(mAkt, YM);
    mAkt.entwuerfe = {
      [YM]: { status: "offen", basisVersion: mAkt.veroeffentlichung[YM].version, entwurf: eHash, geaendertAm: "2099-05-10T09:00:00.000Z", zurPruefung: null },
    };
    await B.bestandSchreiben(laden(), raum, nachSofort.bestand, { durch: "Pruefung" });

    const basisV = mAkt.veroeffentlichung[YM].version;
    const pruefPub = await veroeffentlichenAktion({
      store: laden(),
      sitzung: plSitz,
      rumpf: { ym: YM, basisVersion: basisV, entwurf: eHash },
      jetzt: JETZT,
    }, true);
    expect(pruefPub.status).toBe(200);
    expect(pruefPub.daten.befunde).toEqual({ sperrend: 0, warnend: 1 });

    const pubOhne = await veroeffentlichenAktion({
      store: laden(),
      sitzung: plSitz,
      rumpf: { ym: YM, basisVersion: basisV, entwurf: eHash, bestaetigt: true },
      jetzt: JETZT,
    }, true);
    expect(pubOhne.status).toBe(409);
    expect(pubOhne.daten.code).toBe("bestaetigung-noetig");

    const pubMit = await veroeffentlichenAktion({
      store: laden(),
      sitzung: plSitz,
      rumpf: {
        ym: YM,
        basisVersion: basisV,
        entwurf: eHash,
        bestaetigt: true,
        bestaetigungen: [{
          id: "best-pub-s219",
          personId: "a1",
          datum: "2099-05-21",
          dienstId: "F",
          aktion: "veroeffentlichen",
          befunde: [{ regel: "vorgabeMuss" }],
        }],
      },
      jetzt: JETZT,
    }, true);
    expect(pubMit.status).toBe(200);
    expect(pubMit.daten.geschrieben).toBe(true);
  });
});

describe("S3-11 — Clientseitiges CSV-Audit (Server & Client)", () => {
  it("erzwingt geschlossenes Schema, Rollenschutz, Mandantentrennung, W170/F18-BR-Schutz und PII-freie Spur auf POST /api/csv-export-audit", async () => {
    const m1 = baueBetrieb("m1", "Haus Alpha");
    const m2 = baueBetrieb("m2", "Haus Beta", {
      personen: [bauePerson("b-lt", "leitung", "e1"), bauePerson("b-ma", "mitarbeiter", "e1")],
    });
    const raum = await neuerRaum([m1, m2]);

    const tok = async (rolle, person, extra = {}) => (await sitzungAnlegen({
      bestand: raum,
      name: `${rolle}-${person || "x"}`,
      rolle,
      person,
      betrieb: 0,
      mandantId: "m1",
      ...extra,
    }, 3600000)).token;

    const tLeitung = await tok("leitung", "l1");
    const tPlaner = await tok("planer", "p1");
    const tMitarbeiter = await tok("mitarbeiter", "a1");
    const tBr = await tok("betriebsrat", "r1");
    const tDemo = await tok("leitung", "l1", { demo: true });
    const tBetreiber = await tok("betreiber", null, { mandantId: null });
    const tM2Leitung = await tok("leitung", "b-lt", { betrieb: 1, mandantId: "m2" });

    // Ohne Anmeldung → 401
    expect((await anfrage("/api/csv-export-audit", { methode: "POST", rumpf: { art: "dienstplan" } })).status).toBe(401);

    // Geschlossenes Schema: PII-/Nutzdaten-Felder werden mit 422 abgewiesen
    for (const verboten of [
      { art: "dienstplan", dateiname: "dienstplan_Mueller.csv" },
      { art: "dienstplan", inhalt: "Nachname;Vorname\r\nMueller;Eva" },
      { art: "zeitnachweis", person: "a1" },
      { art: "dienstplan", mandantId: "m2" },
      { art: "unbekannt" },
      { art: "dienstplan", zeitraum: "2026-11-15" },
      { art: "datenmitnahme-tabelle", tabelle: "geheime_liste" },
      { art: "dienstplan", zeilen: -1 },
    ]) {
      const r = await anfrage("/api/csv-export-audit", { methode: "POST", token: tLeitung, rumpf: verboten });
      expect(r.status, JSON.stringify(verboten)).toBe(422);
      expect(r.daten.code).toBe("anfrage-ungueltig");
    }

    // Rollenschutz: Mitarbeiter darf eigenen Zeitnachweis protokollieren (200), aber weder Dienstplan noch Lohnausgabe (403)
    const maOk = await anfrage("/api/csv-export-audit", {
      methode: "POST",
      token: tMitarbeiter,
      rumpf: { art: "zeitnachweis", zeitraum: "2026-11", zeilen: 18 },
    });
    expect(maOk.status).toBe(200);
    expect(maOk.daten).toEqual({ ok: true, protokolliert: true, art: "zeitnachweis" });

    expect((await anfrage("/api/csv-export-audit", {
      methode: "POST",
      token: tMitarbeiter,
      rumpf: { art: "lohnausgabe", zeitraum: "2026-11" },
    })).status).toBe(403);
    expect((await anfrage("/api/csv-export-audit", {
      methode: "POST",
      token: tPlaner,
      rumpf: { art: "datenmitnahme-alles", dateien: 5, zeilen: 42 },
    })).status).toBe(403);
    expect((await anfrage("/api/csv-export-audit", {
      methode: "POST",
      token: tPlaner,
      rumpf: { art: "lohnausgabe", zeitraum: "2026-11", layout: "standard", zeilen: 12, vorlaeufig: true },
    })).status).toBe(200);

    // Leitung: Datenmitnahme & Dienstplan → 200; Mandant 2 strikt getrennt unter m2
    expect((await anfrage("/api/csv-export-audit", {
      methode: "POST",
      token: tLeitung,
      rumpf: { art: "datenmitnahme-tabelle", tabelle: "personen", zeilen: 6 },
    })).status).toBe(200);
    expect((await anfrage("/api/csv-export-audit", {
      methode: "POST",
      token: tM2Leitung,
      rumpf: { art: "dienstplan", zeitraum: "2026-11", zeilen: 2 },
    })).status).toBe(200);

    // Demo & Betreiber → 403; Betriebsrat → 403 OHNE Spurzeile (W170 / F18)
    const spurVorBr = (await schutz.spurLesen(1)).filter((z) => z.art === "csv-export").length;
    expect((await anfrage("/api/csv-export-audit", { methode: "POST", token: tBr, rumpf: { art: "dienstplan" } })).status).toBe(403);
    expect((await anfrage("/api/csv-export-audit", { methode: "POST", token: tDemo, rumpf: { art: "dienstplan" } })).status).toBe(403);
    expect((await anfrage("/api/csv-export-audit", { methode: "POST", token: tBetreiber, rumpf: { art: "dienstplan" } })).status).toBe(403);
    const spurNachBr = (await schutz.spurLesen(1)).filter((z) => z.art === "csv-export");
    // Nur Betreiber schreibt eine Abweisungszeile; BR und Demo schreiben 0 Zeilen
    expect(spurNachBr.some((z) => z.rolle === "betriebsrat")).toBe(false);
    expect(spurNachBr.length).toBe(spurVorBr + 1);

    // Spur-Prüfung: Betreibersicht ohne Personenbezug; Art.-15-Auskunft von a1 enthält nur eigene m1-Zeilen, keine m2-Zeilen
    for (const z of spurNachBr.map(schutz.spurFuerBetreiber)) {
      expect(z.person).toBeUndefined();
      expect(String(z.zusatz || "")).not.toMatch(/Nach|Vor|Haus Alpha|Haus Beta|\.csv/);
    }
    const auskunftMa = await anfrage("/api/auskunft", { token: tMitarbeiter });
    expect(auskunftMa.status).toBe(200);
    const eigeneCsvSpur = (auskunftMa.daten.protokoll || []).filter((z) => z.art === "csv-export");
    expect(eigeneCsvSpur.some((z) => z.ausgang === "erfolg" && String(z.zusatz).includes("CSV-Export · zeitnachweis · 2026-11 · Zeilen 18"))).toBe(true);
    expect(eigeneCsvSpur.some((z) => String(z.zusatz).includes("datenmitnahme"))).toBe(false);
    expect(Object.keys(CSV_EXPORT_RECHTE).length).toBeGreaterThanOrEqual(10);
    expect(CSV_EXPORT_TABELLEN).toContain("personen");
    expect(csvExportAuditPruefen({ sitzung: null, bestand: null, rumpf: {} }).status).toBe(403);
  });

  it("wahrt CSV-Formelschutz (X1–X8), sendet PII-freie Client-Audits und blockiert Downloads weder offline noch bei Netzfehler", async () => {
    DOWNLOADS.length = 0;
    const auditPayloads = [];
    const prevWindow = globalThis.window;
    globalThis.window = { ...(prevWindow || {}), confirm: () => true };

    const origFetch = globalThis.fetch;
    let netzAusfall = false;
    let loginProfil = { token: "w42-client-sitzung", rolle: "leitung", person: "a1", betrieb: 0, name: "Haus", demo: false };
    globalThis.fetch = vi.fn(async (url, init) => {
      if (String(url) === "/api/anmelden") {
        return new Response(JSON.stringify(loginProfil), {
          status: 200,
          headers: { "content-type": "application/json" },
        });
      }
      if (String(url) === "/api/csv-export-audit") {
        if (netzAusfall) throw new TypeError("Failed to fetch");
        auditPayloads.push({
          auth: init && init.headers ? init.headers.Authorization || init.headers.authorization : null,
          body: JSON.parse(String(init.body)),
        });
        return new Response(JSON.stringify({ ok: true, protokolliert: true }), {
          status: 200,
          headers: { "content-type": "application/json" },
        });
      }
      throw new Error(`Unerwarteter Fetch: ${url}`);
    });

    try {
      const m = baueBetrieb("m-csv", "Haus Süd; West", {
        einheiten: [{ id: "e1", name: "@Station Ost", versatzTage: 0 }],
        personen: [
          bauePerson("a1", "leitung", "e1", {
            vorname: "+Eva",
            nachname: "=CMD|' /C calc'!A0",
            personalnummer: "@1001",
          }),
        ],
        abweichungen: { "a1|2026-11-02": "F" },
        erfassung: { "a1|2026-11-02": { start: "06:00", ende: "14:00", pause: 30, status: "bestaetigt" } },
      });

      const sitz = { rolle: "leitung", mandant: m, person: m.personen[0] };
      const k = {
        ref: { current: { mandanten: [m], session: { mandantId: m.id } } },
        ym: "2026-11",
        mUpd: () => {},
        melde: () => {},
        setAusgabe: () => {},
        sitz,
      };
      const ausg = aktionenAusgaben(k);
      const stamm = aktionenStammdaten(k);

      // 1. Ohne Anmeldung (Offline-/Vorführstand): Downloads gelingen sofort, kein Fetch, Formelschutz greift
      SP.abmelden(true);
      ausg.exportCSV();
      ausg.exportZuschlaege("2026-11");
      ausg.exportKontoVerlauf("a1", "2026-11");
      ausg.exportZeitkonten("2026-11");
      ausg.exportZeitnachweis("a1", "2026-11");
      stamm.exportTabelle("personen", [{ nachname: "=SUM(1;2)", stunden: -2.5 }]);
      stamm.exportAlles();
      stamm.exportDATEV("2026-11", { layout: "standard" });

      expect(DOWNLOADS.length).toBeGreaterThanOrEqual(8);
      expect(auditPayloads).toHaveLength(0);
      for (const dl of DOWNLOADS.filter((d) => d.typ.startsWith("text/csv"))) {
        expect(dl.inhalt.startsWith("\uFEFF"), dl.name).toBe(true);
        const zeilen = dl.inhalt.replace(/^\uFEFF/, "").split(/\r?\n/).filter(Boolean);
        for (const z of zeilen) {
          expect(/(^|;)[=+@]/.test(z), `${dl.name}: ${z}`).toBe(false);
        }
      }

      // 2. Angemeldet als Leitung: echter Fetch an /api/csv-export-audit mit Bearer-Header und ohne PII/Nutzdaten
      await SP.anmelden("W42-CODE", false);
      ausg.exportCSV();
      stamm.exportTabelle("personen", [{ nachname: "=SUM(1;2)", stunden: -2.5 }]);
      stamm.exportDATEV("2026-11", { layout: "standard" });
      await new Promise((r) => setTimeout(r, 10));

      expect(auditPayloads.map((x) => x.body.art)).toEqual(["dienstplan", "datenmitnahme-tabelle", "lohnausgabe"]);
      for (const p of auditPayloads) {
        expect(p.auth).toBe("Bearer w42-client-sitzung");
        expect(JSON.stringify(p.body)).not.toMatch(/CMD|Eva|Haus Süd|\.csv|a1|1001/);
      }

      // 3. Simulierter Netzausfall & Betriebsrat/Demo-Schutz im Client: kein Wurf, Download läuft trotzdem durch
      netzAusfall = true;
      const dlVorher = DOWNLOADS.length;
      ausg.exportCSV();
      expect(DOWNLOADS.length).toBe(dlVorher + 1);
      await expect(SP.csvExportAudit({ art: "dienstplan", zeitraum: "2026-11", zeilen: 1 })).resolves.toBe(false);

      netzAusfall = false;
      loginProfil = { token: "w42-br", rolle: "betriebsrat", person: "r1", betrieb: 0, name: "Haus", demo: false };
      await SP.anmelden("W42-BR", false);
      const auditsVorBr = auditPayloads.length;
      await expect(SP.csvExportAudit({ art: "dienstplan", zeitraum: "2026-11", zeilen: 1 })).resolves.toBe(false);
      expect(auditPayloads.length).toBe(auditsVorBr);
    } finally {
      SP.abmelden(true);
      globalThis.fetch = origFetch;
      if (prevWindow === undefined) delete globalThis.window;
      else globalThis.window = prevWindow;
    }
  });
});
