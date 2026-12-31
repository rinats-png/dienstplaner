/* ==========================================================================
   W7-A Fachabläufe: Ende-zu-Ende-Nachweis (Server + Client) für die vier in
   Produktion aktivierten Bereiche:
     1. lohn-zweite-freigabe (alle 5 Schalter gemeinsam aktiv:
        _ZWEITE_FREIGABE, _STORNO, _FOLGEMONATE, _FREIGABE_PERSON, _AUSNAHME_GESETZLICH)
     2. zeitmodell-2 (CENTRIC_ZEITMODELL=2 & CENTRIC_ZEIT_PLAUSIBILITAET=true)
     3. klaerungsbericht (CENTRIC_KLAERUNGSBERICHT=true & CENTRIC_KORREKTUR_KLAERUNGSFRIST=true)
     4. einsatz-auswertung (CENTRIC_EINSATZ_AUSWERTUNG=true)

   Deckt insbesondere die behobenen Befunde (lohnexport-freigeben-Protokollzeile,
   503 EINZELRECHT_BUCH in lohnfreigabe-freigabeansicht, Notweg-Fehlermeldung bei
   Klärungsfrist, Selbstauskunft-Begründung bei nachträglicher Ablehnung) ab.
   Nur synthetische Daten, feste Uhr (Date), Wegwerfablage.
   ========================================================================== */
import { describe, it, expect, beforeAll, afterAll, afterEach, vi } from "vitest";
import { mkdtemp, rm, readFile, writeFile } from "node:fs/promises";
import { readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { VERSION } from "../src/migration.js";
import { einsatzOptInEinstellungen } from "./hilfen/einsatzauswertung-optin.mjs";

vi.setConfig({ testTimeout: 60000, hookTimeout: 60000 });

const WIRT = "127.0.0.1:3000";
const JETZT = "2027-04-10T09:00:00Z";
const PFEFFER = "pfeffer-w7a-nur-zum-pruefen-0123456789";
const SCHALTER_ALLE = [
  "CENTRIC_LOHN_ZWEITE_FREIGABE",
  "CENTRIC_LOHN_STORNO",
  "CENTRIC_LOHN_FOLGEMONATE",
  "CENTRIC_LOHN_FREIGABE_PERSON",
  "CENTRIC_LOHN_AUSNAHME_GESETZLICH",
  "CENTRIC_ZEITMODELL",
  "CENTRIC_ZEIT_PLAUSIBILITAET",
  "CENTRIC_KLAERUNGSBERICHT",
  "CENTRIC_KORREKTUR_KLAERUNGSFRIST",
  "CENTRIC_EINSATZ_AUSWERTUNG",
];

let wurzel, zustand, laden, daten, einsatzHandler, B, K, BZ, ZF, MA, LP, LZ, KB, schutz, sitzungAnlegen, A, FL, LS, ZH, AS, PUF;
let nr = 0;

const anfrage = async (handler, pfad, { methode = "POST", rumpf, token } = {}) => {
  nr += 1;
  const kopf = {
    host: WIRT,
    origin: `http://${WIRT}`,
    "x-forwarded-for": `10.77.${Math.floor(nr / 250) % 250}.${nr % 250}`,
  };
  if (methode !== "GET") kopf["content-type"] = "application/json";
  if (token) kopf.authorization = `Bearer ${token}`;
  const a = await handler(new Request(`http://${WIRT}${pfad}`, {
    method: methode,
    headers: kopf,
    ...(methode === "GET" ? {} : { body: JSON.stringify(rumpf ?? {}) }),
  }), {});
  const roh = await a.text();
  let d = {};
  try { d = JSON.parse(roh); } catch { /* leer */ }
  return { status: a.status, roh, kopf: a.headers, ...d };
};
const api = (pfad, o) => anfrage(daten, `/api/${pfad}`, o);

const zugangAnlegen = async (raum, person, rolle, alterTage = 120) => {
  const schluessel = `pruef-w7a-${raum}-${person || rolle}-${++nr}`;
  await K.kontoSchreiben(laden(), schluessel, {
    bestand: raum,
    rolle,
    person,
    betrieb: 0,
    mandantId: rolle === "betreiber" ? null : "m1",
    name: `Test ${person || rolle}`,
    angelegt: new Date(Date.now() - alterTage * 86400000).toISOString(),
  });
  if (rolle !== "betreiber") {
    const fid = BZ.rollenZweifaktorId(schluessel);
    await laden().setJSON(`zweifaktor:${fid}`, {
      stand: "aktiv",
      geheimnis: ZF.verschluesseln(Buffer.from(`g-${schluessel}`), fid),
      generation: 1,
      aktiviert: new Date(Date.now() - alterTage * 86400000).toISOString(),
    });
  }
  return schluessel;
};

const tokenFuer = async (raum, person, rolle, extra = {}) => {
  const konto = await zugangAnlegen(raum, person, rolle);
  return (await sitzungAnlegen({
    bestand: raum,
    name: `Test ${person || rolle}`,
    rolle,
    person,
    betrieb: 0,
    mandantId: rolle === "betreiber" ? null : "m1",
    einheit: null,
    konto,
    zweifaktor: true,
    ...extra,
  }, 24 * 3600 * 1000)).token;
};

const betreiberMitFaktor = async (raum) => {
  const konto = await zugangAnlegen(raum, null, "betreiber");
  const id = BZ.betreiberZweifaktorId(konto);
  const ein = await ZF.zweifaktorBeginnen(laden(), id, { name: "Betreiber" });
  const geheim = ZF.base32Dekodieren(ein.geheimnis);
  let ms = Date.now();
  await ZF.zweifaktorBestaetigen(laden(), id, ZF.hotp(geheim, ZF.schrittZu(ms)), ms);
  const code = () => {
    ms += 30_000;
    vi.setSystemTime(new Date(ms));
    return ZF.hotp(geheim, ZF.schrittZu(ms));
  };
  const token = (await sitzungAnlegen({
    bestand: raum,
    name: "Betreiber",
    rolle: "betreiber",
    person: null,
    betrieb: 0,
    mandantId: null,
    einheit: null,
    konto,
    zweifaktor: true,
  }, 3600000)).token;
  return { token, code };
};

const speichern = async (raum, mandant) => {
  const e = await B.bestandSchreiben(laden(), raum, { version: VERSION, mandanten: [mandant] }, { durch: "Pruefung" });
  expect(e.ok, JSON.stringify(e)).toBe(true);
};
const ladeMandant = async (raum) => (await B.bestandLesenStreng(laden(), raum)).bestand.mandanten[0];

const spurZeilen = async () => {
  const { getStore } = await import("../server/lib/ablage.mjs");
  const spur = getStore({ name: "centric-spur" });
  const aus = [];
  for (const b of (await spur.list({ prefix: "2027-04-10/schreiben/" })).blobs) {
    const z = await spur.get(b.key, { type: "json" }).catch(() => null);
    if (z) aus.push(z);
  }
  return aus;
};

const basisBetrieb = (id = "m1") => {
  const m = A.leererMandant("W7A Testbetrieb", "pflege");
  const e1 = m.einheiten[0].id;
  m.id = id;
  m.bundesland = "BY";
  m.dienstarten = [{
    ...m.dienstarten[0],
    id: "F",
    name: "Früh",
    kurz: "F",
    start: "06:00",
    ende: "14:00",
    pause: 30,
    form: "regel",
    mindest: { mo_do: 0, fr: 0, sa: 0, so: 0 },
    mindestQual: {},
  }];
  m.einstellungen = { ...m.einstellungen, nachtVon: "23:00", nachtBis: "06:00", ruhezeit: 11, ...einsatzOptInEinstellungen() };
  m.zuschlaege = [{ id: "z-sa", art: "samstag", name: "Samstag", prozent: 10, aktiv: true }];
  const person = (pid, rolle, i, extra = {}) => ({
    ...A.zugangsPerson(rolle, e1, i),
    id: pid,
    vorname: `Vorname${pid}`,
    nachname: `Nachname${pid}`,
    personalnummer: `PN-${pid}`,
    rolle,
    eintritt: "2020-01-01",
    zugehoerigkeit: [{ ab: "2020-01-01", einheitId: e1 }],
    imSchichtdienst: false,
    wochenstunden: 39,
    geburtstag: "1985-01-01",
    ...extra,
  });
  m.personen = [
    person("l1", "leitung", 1),
    person("l2", "leitung", 2),
    person("p1", "planer", 3),
    person("a1", "mitarbeiter", 4),
    person("br1", "betriebsrat", 5),
  ];
  m.abweichungen = {};
  m.erfassung = {};
  m.einstempeln = {};
  m.abwesenheiten = [];
  m.anfragen = [];
  m.nachrichten = [];
  m.monatsabschluss = {};
  return m;
};

const renderText = (el) => renderToStaticMarkup(el).replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();

beforeAll(async () => {
  wurzel = await mkdtemp(path.join(tmpdir(), "centric-w7a-"));
  zustand = await mkdtemp(path.join(tmpdir(), "centric-w7a-zustand-"));
  process.env.CENTRIC_DATEN = wurzel;
  process.env.CENTRIC_ZUSTAND = zustand;
  process.env.CENTRIC_ABLAGE = "dateien";
  process.env.CENTRIC_PFEFFER = PFEFFER;
  const { getStore } = await import("../server/lib/ablage.mjs");
  laden = () => getStore({ name: "centric", consistency: "strong" });
  schutz = await import("../server/lib/schutz.mjs");
  for (const art of Object.keys(schutz.GRENZEN)) schutz.GRENZEN[art] = { ...schutz.GRENZEN[art], versuche: 100000 };
  daten = (await import("../server/funktionen/daten.mjs")).default;
  einsatzHandler = (await import("../server/funktionen/einsatzauswertung.mjs")).default;
  B = await import("../server/lib/bestand.mjs");
  K = await import("../server/lib/konten.mjs");
  BZ = await import("../server/lib/betreiber-zweifaktor.mjs");
  ZF = await import("../server/lib/zweifaktor.mjs");
  MA = await import("../server/lib/monatsabschluss.mjs");
  LP = await import("../server/lib/lohnfreigabe-person.mjs");
  LZ = await import("../server/lib/lohnfreigabe-zugang.mjs");
  KB = await import("../server/lib/klaerungsbericht.mjs");
  ({ sitzungAnlegen } = await import("../server/lib/sitzungen.mjs"));
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date(JETZT));
  A = await import("../src/App.jsx");
  FL = await import("../src/lib/fachlogik.js");
  LS = await import("../src/lib/lohn-schalter.js");
  ZH = await import("../src/lib/zeit-hinweise.js");
  AS = await import("../src/lib/auswertung-schalter.js");
  PUF = await import("../src/stempelpuffer.js");
}, 120000);

afterAll(async () => {
  vi.useRealTimers();
  for (const k of SCHALTER_ALLE) delete process.env[k];
  if (wurzel) await rm(wurzel, { recursive: true, force: true });
  if (zustand) await rm(zustand, { recursive: true, force: true });
});

afterEach(() => {
  for (const k of SCHALTER_ALLE) delete process.env[k];
  vi.setSystemTime(new Date(JETZT));
  LS.lohnSchalterSetzen(null);
  ZH.zeitHinweiseZuruecksetzen();
  AS.auswertungSchalterSetzen(null);
});

describe("1. lohn-zweite-freigabe (alle 5 Lohnschalter gemeinsam)", () => {
  const alleAn = () => {
    process.env.CENTRIC_LOHN_ZWEITE_FREIGABE = "true";
    process.env.CENTRIC_LOHN_STORNO = "true";
    process.env.CENTRIC_LOHN_FOLGEMONATE = "true";
    process.env.CENTRIC_LOHN_FREIGABE_PERSON = "true";
    process.env.CENTRIC_LOHN_AUSNAHME_GESETZLICH = "true";
  };

  it("zweite Freigabe, korrektes Protokoll, Storno-Korrektur, Folgemonatsvermerk und UI-Anzeige", async () => {
    alleAn();
    const { Monatsabschluss } = await import("../src/ansichten/monatsabschluss.jsx");
    const { MonatsKorrektur } = await import("../src/ansichten/monatskorrektur.jsx");
    const raum = "w7a-lohn-voll";
    const m = basisBetrieb();
    for (const [mon, tage] of [["2027-01", ["11", "12", "13", "14", "16"]], ["2027-02", ["01", "02", "03", "04", "06"]]]) {
      for (const t of tage) {
        m.abweichungen[`a1|${mon}-${t}`] = "F";
        m.erfassung[`a1|${mon}-${t}`] = { start: null, ende: null, bestaetigt: true, grund: "" };
      }
    }
    await speichern(raum, m);
    const tL1 = await tokenFuer(raum, "l1", "leitung");
    const tL2 = await tokenFuer(raum, "l2", "leitung");

    const bestandAntwort = await api("bestand", { methode: "GET", token: tL1 });
    expect(bestandAntwort.status).toBe(200);
    expect(bestandAntwort.lohn).toMatchObject({ zweiteFreigabe: true, storno: true });
    LS.lohnSchalterSetzen(bestandAntwort.lohn);

    const exportStand = async (monat) => {
      const lm = await ladeMandant(raum);
      const e = lm.monatsabschluss[monat];
      return {
        abdruck: e.abdruck,
        stand: e.stand,
        revision: e.revision || 1,
        zeilen: MA.datevZeilenAbdruck(MA.exportZeilenFuer(lm, monat).zeilen),
      };
    };

    for (const monat of ["2027-01", "2027-02"]) {
      const abs = await api("monatsabschluss", { token: tL1, rumpf: { aktion: "abschliessen", monat } });
      expect(abs.status, abs.roh).toBe(200);
      const st = await exportStand(monat);
      if (monat === "2027-01") {
        const sitzL1 = { rolle: "kunde", mandant: await ladeMandant(raum), person: m.personen[0] };
        const html = renderText(h(Monatsabschluss, {
          sitz: sitzL1,
          ym: monat,
          akt: { lohnexportFreigeben: async () => true, lohnexportBestaetigen: async () => true },
        }));
        expect(html).toContain("Lohnexport freigeben");
      }
      const fg = await api("monatsabschluss", { token: tL1, rumpf: { aktion: "lohnexport-freigeben", monat, ...st } });
      expect(fg.status, fg.roh).toBe(200);
      const ex = await api("monatsabschluss", {
        token: tL2,
        rumpf: {
          aktion: "lohnexport",
          monat,
          ...st,
          trotzVormonat: true,
          vormonatKategorie: "abgestimmt",
          vormonatGrund: "Mit dem Lohnbüro abgestimmt für diesen Testmonat",
        },
      });
      expect(ex.status, ex.roh).toBe(200);
    }

    const alle = await spurZeilen();
    expect(alle.filter((z) => z.ausgang === "erfolg" && /^Monatsabschluss 2027-01 Lohnexport freigegeben ma-[0-9a-f]+ · Revision 1$/.test(z.zusatz || ""))).toHaveLength(1);
    expect(alle.filter((z) => z.ausgang === "erfolg" && /^Monatsabschluss 2027-01 wiedergeöffnet/.test(z.zusatz || ""))).toHaveLength(0);

    const kor = await api("monatsabschluss", {
      token: tL1,
      rumpf: { aktion: "korrektur-beginnen", monat: "2027-01", anlass: "nachtrag", exportform: "storno", grund: "Nachmeldung eines vergessenen Einsatzes" },
    });
    expect(kor.status, kor.roh).toBe(200);
    expect(kor.eintrag.korrektur.exportform).toBe("storno");

    const sitzKor = { rolle: "kunde", mandant: await ladeMandant(raum), person: m.personen[0] };
    const korHtml = renderText(h(MonatsKorrektur, {
      sitz: sitzKor,
      ym: "2027-01",
      akt: { monatKorrektur: async () => ({ ok: true }) },
    }));
    expect(korHtml).toContain("Storno und Neubuchung");

    const lmEdit = await ladeMandant(raum);
    delete lmEdit.abweichungen["a1|2027-01-16"];
    delete lmEdit.erfassung["a1|2027-01-16"];
    await speichern(raum, lmEdit);

    const vorschau = await api("monatsabschluss", { token: tL2, rumpf: { aktion: "korrektur-freigeben", monat: "2027-01" } });
    expect(vorschau.status).toBe(409);
    expect(vorschau.code).toBe("KORREKTUR_DIFFERENZ_FEHLT");
    const freigabe = await api("monatsabschluss", { token: tL2, rumpf: { aktion: "korrektur-freigeben", monat: "2027-01", differenz: vorschau.differenz.abdruck } });
    expect(freigabe.status, freigabe.roh).toBe(200);
    const zu2 = await api("monatsabschluss", { token: tL1, rumpf: { aktion: "abschliessen", monat: "2027-01" } });
    expect(zu2.status, zu2.roh).toBe(200);

    const nach = await ladeMandant(raum);
    expect(nach.monatsabschluss["2027-02"].kontoVeraltet).toEqual([
      expect.objectContaining({ durch: "2027-01", revision: 2 }),
    ]);
    const folgeHtml = renderText(h(Monatsabschluss, {
      sitz: { rolle: "kunde", mandant: nach, person: m.personen[0] },
      ym: "2027-02",
      akt: { monatAbschliessen: async () => true },
    }));
    expect(folgeHtml).toContain(FL.KONTO_VERALTET_TEXT);
  });

  it("Ausnahmeweg gesetzlich zählt Einzelrecht mit und Freigabeansicht meldet 503 bei kaputtem Widerrufbuch", async () => {
    alleAn();
    await LZ.widerrufbuchLaden();
    const gen = LP.buchGeneration();
    const raum = "w7a-lohn-einzel";
    const m = basisBetrieb();
    const kennungLf = `lf-${"a".repeat(24)}`;
    m.personen = m.personen.filter((p) => p.id !== "l2").map((p) => (p.id === "p1"
      ? {
        ...p,
        angelegtAm: "2026-12-01T00:00:00.000Z",
        lohnfreigabe: {
          am: "2027-02-01T08:00:00.000Z",
          von: "l1",
          rolle: "planer",
          kennung: kennungLf,
          buch: gen,
          betreiberFreigabe: { status: "freigegeben", seit: "2027-02-01T08:00:00.000Z", am: "2027-02-02T08:00:00.000Z" },
        },
      }
      : p));
    m.abweichungen["a1|2027-01-16"] = "F";
    m.erfassung["a1|2027-01-16"] = { start: null, ende: null, bestaetigt: true, grund: "" };
    await speichern(raum, m);
    const tL1 = await tokenFuer(raum, "l1", "leitung");
    const tP1 = await tokenFuer(raum, "p1", "planer");

    expect((await api("monatsabschluss", { token: tL1, rumpf: { aktion: "abschliessen", monat: "2027-01" } })).status).toBe(200);
    const lm0 = await ladeMandant(raum);
    const e0 = lm0.monatsabschluss["2027-01"];
    const st0 = { abdruck: e0.abdruck, stand: e0.stand, revision: 1, zeilen: MA.datevZeilenAbdruck(MA.exportZeilenFuer(lm0, "2027-01").zeilen) };
    // Einzelrecht p1 zählt in freigabeBerechtigte mit (2 Berechtigte → kein Ausnahmeweg).
    expect(e0.freigabeBerechtigte.sort()).toEqual(["l1", "p1"]);
    // Zweite Freigabe durch Planer mit Einzelrecht, Bestätigung durch Leitung → Korrektur (gesetzlich) → Ausnahmeweg gesperrt (409 ZWEITE_FREIGABE_MOEGLICH).
    const fgP1 = await api("monatsabschluss", { token: tP1, rumpf: { aktion: "lohnexport-freigeben", monat: "2027-01", ...st0 } });
    expect(fgP1.status, fgP1.roh).toBe(200);
    const exL1 = await api("monatsabschluss", {
      token: tL1,
      rumpf: {
        aktion: "lohnexport",
        monat: "2027-01",
        ...st0,
        trotzVormonat: true,
        vormonatKategorie: "abgestimmt",
        vormonatGrund: "Mit dem Lohnbüro abgestimmt für diesen Testmonat",
      },
    });
    expect(exL1.status, exL1.roh).toBe(200);
    expect((await api("monatsabschluss", {
      token: tL1,
      rumpf: { aktion: "korrektur-beginnen", monat: "2027-01", anlass: "gesetzlich", exportform: "storno", grund: "Gesetzliche Berichtigung der Arbeitszeit" },
    })).status).toBe(200);
    const lmEdit = await ladeMandant(raum);
    delete lmEdit.abweichungen["a1|2027-01-16"];
    delete lmEdit.erfassung["a1|2027-01-16"];
    await speichern(raum, lmEdit);
    const ausnahmeAbgelehnt = await api("monatsabschluss", {
      token: tL1,
      rumpf: { aktion: "abschliessen", monat: "2027-01", ohneZweiteFreigabe: true, ohneZweiteFreigabeGrund: "Gesetzlich erforderliche Korrektur ohne zweite Leitung" },
    });
    expect(ausnahmeAbgelehnt.status, ausnahmeAbgelehnt.roh).toBe(409);
    expect(ausnahmeAbgelehnt.code).toBe("ZWEITE_FREIGABE_MOEGLICH");

    // Direkter Nachweis für 503 EINZELRECHT_BUCH in lohnfreigabe-freigabeansicht bei unlesbarem Widerrufbuch:
    const mWart = await ladeMandant(raum);
    const wartKennung = `lf-${"b".repeat(24)}`;
    mWart.personen = mWart.personen.map((p) => (p.id === "p1"
      ? { ...p, lohnfreigabe: { am: "2027-04-08T08:00:00.000Z", von: "l1", rolle: "planer", kennung: wartKennung, buch: gen, betreiberFreigabe: { status: "ausstehend", seit: "2027-04-08T08:00:00.000Z" } } }
      : p));
    await speichern(raum, mWart);
    const { token: tBetr, code } = await betreiberMitFaktor(raum);
    const datei = path.join(zustand, "lohnfreigabe-widerruf.json");
    const vorher = await readFile(datei, "utf8");
    try {
      await writeFile(datei, "{ kaputt");
      LZ.widerrufbuchVergessen();
      const r = await api("lohnfreigabe-freigabeansicht", {
        token: tBetr,
        rumpf: { mandantId: "m1", kennung: wartKennung, zweifaktor: code() },
      });
      expect(r.status, r.roh).toBe(503);
      expect(r.code).toBe("EINZELRECHT_BUCH");
    } finally {
      await writeFile(datei, vorher);
      LZ.widerrufbuchVergessen();
    }
  });
});

describe("2. zeitmodell-2 (CENTRIC_ZEITMODELL=2 & CENTRIC_ZEIT_PLAUSIBILITAET=true)", () => {
  it("meldet zeitPlausibilitaet, stempelt Modell 2 inkl. Plaus-Befund und rendert Hinweise; Modell-1-Ende bleibt Modell 1", async () => {
    process.env.CENTRIC_ZEITMODELL = "2";
    process.env.CENTRIC_ZEIT_PLAUSIBILITAET = "true";
    const { StempelBefunde } = await import("../src/ansichten/korrekturen.jsx");
    const { StempelPuffer } = await import("../src/ansichten/stempelpuffer.jsx");
    const raum = "w7a-zeit2";
    const m = basisBetrieb();
    m.abweichungen["a1|2027-04-10"] = "F";
    m.einstempeln["a1|2027-04-09"] = { start: "22:00", startAm: "2027-04-09T20:00:00.000Z" };
    await speichern(raum, m);
    vi.setSystemTime(new Date("2027-04-10T04:00:00Z"));
    const tA1 = await tokenFuer(raum, "a1", "mitarbeiter");
    const tBetr = await tokenFuer(raum, null, "betreiber");

    const bestandA1 = await api("bestand", { methode: "GET", token: tA1 });
    expect(bestandA1.zeitPlausibilitaet).toBe(true);
    expect((await api("bestand", { methode: "GET", token: tBetr })).zeitPlausibilitaet).toBeUndefined();

    // R-S2: Offener Modell-1-Stempel vom Vortag wird auch bei Schalter AN ohne Modell-2-Felder beendet.
    const endeAlt = await api("stempeln", { token: tA1, rumpf: { art: "ende", datum: "2027-04-09" } });
    expect(endeAlt.status, endeAlt.roh).toBe(200);
    const lmAlt = await ladeMandant(raum);
    expect(lmAlt.einstempeln["a1|2027-04-09"].zeitmodell).toBeUndefined();
    expect(lmAlt.einstempeln["a1|2027-04-09"].zeitEnde).toBeUndefined();

    // Client-Hinweis + Stempelpuffer-Rumpf → echter Handler: VOR_KONTAKT ergibt Marke GERAETEZEIT_PRUEFEN.
    ZH.zeitPlausibilitaetSetzen(true);
    ZH.kontaktMerken({ ok: true, headers: new Headers({ date: "Sat, 10 Apr 2027 04:15:00 GMT" }) }, 1000);
    const kontakt = ZH.kontaktHinweise(6000);
    expect(kontakt).toEqual({ letzterKontaktAm: "2027-04-10T04:15:00.000Z", monotonMs: 5000 });
    vi.setSystemTime(new Date("2027-04-10T04:20:00Z"));
    const ev = await PUF.erfassen(PUF.speicherFluechtig(), {
      art: "start",
      datum: "2027-04-10",
      inhaber: bestandA1.inhaber,
      offline: true,
      jetzt: new Date("2027-04-10T04:05:00Z"),
      kennung: () => "11111111-1111-4111-8111-111111111111",
      kontakt,
    });
    const stStart = await api("stempeln", { token: tA1, rumpf: PUF.rumpfFuer(ev, new Date("2027-04-10T04:20:00Z")) });
    expect(stStart.status, stStart.roh).toBe(200);
    vi.setSystemTime(new Date("2027-04-10T04:40:00Z"));
    const stEnde = await api("stempeln", { token: tA1, rumpf: { art: "ende", datum: "2027-04-10" } });
    expect(stEnde.status, stEnde.roh).toBe(200);

    const lm = await ladeMandant(raum);
    const st = lm.einstempeln["a1|2027-04-10"];
    expect(st.zeitmodell).toBe(2);
    expect(st.zeitzone).toBe("Europe/Berlin");
    expect(st.startKalendertag).toBe("2027-04-10");
    expect(st.endeKalendertag).toBe("2027-04-10");
    expect(st.zeitStart.plaus.gruende).toContain("VOR_KONTAKT");
    expect(st.markierungen).toContain("GERAETEZEIT_PRUEFEN");
    expect(lm.erfassung["a1|2027-04-10"].bestaetigt).toBe(false);

    const leitungHtml = renderText(h(StempelBefunde, {
      sitz: { rolle: "kunde", mandant: lm, person: lm.personen.find((p) => p.id === "l1") },
      ym: "2027-04",
      akt: new Proxy({}, { get: () => async () => true }),
    }));
    expect(leitungHtml).toContain("VOR_KONTAKT");
    expect(leitungHtml).toContain("Technische Plausibilität, kein Vorwurf.");
    expect(renderText(h(StempelPuffer, { akt: {} }))).toContain("Uhrprüfung beim Stempeln");
  });
});

describe("3. klaerungsbericht (CENTRIC_KLAERUNGSBERICHT=true & CENTRIC_KORREKTUR_KLAERUNGSFRIST=true)", () => {
  it("erstellt Klärungsbericht mit Hash, sperrt Betreiberweg und korrigiert Notweg-/Selbstauskunft-Pfad", async () => {
    vi.setSystemTime(new Date("2026-12-06T09:00:00Z"));
    process.env.CENTRIC_KLAERUNGSBERICHT = "true";
    process.env.CENTRIC_KORREKTUR_KLAERUNGSFRIST = "true";
    const { Klaerungsbericht } = await import("../src/ansichten/lohnausgabe.jsx");
    const raum = "w7a-klaerung";
    const m = basisBetrieb();
    m.personen = [m.personen[0]]; // Ein-Personen-Betrieb
    m.abweichungen["l1|2026-11-10"] = "F";
    m.abweichungen["l1|2026-11-12"] = "F";
    m.einstempeln["l1|2026-11-10"] = { start: "06:00", startAm: "2026-11-10T05:00:00.000Z", ende: "14:00", endeAm: "2026-11-10T13:00:00.000Z" };
    m.erfassung["l1|2026-11-10"] = { start: "06:00", ende: "14:00", pause: 30, bestaetigt: true, grund: "" };
    await speichern(raum, m);
    const tL1 = await tokenFuer(raum, "l1", "leitung");
    const tBetr = await tokenFuer(raum, null, "betreiber");

    const ka = await api("korrektur-antrag", {
      token: tL1,
      rumpf: { datum: "2026-11-10", start: "05:45", ende: "14:15", pause: 30, grund: "Frühere Übergabe im Ein-Personen-Betrieb" },
    });
    expect(ka.status, ka.roh).toBe(200);
    expect(ka.antrag.selbstKlaerung).toBe(true);
    expect(ka.antrag.klaerungBis).toBe("2027-01");
    expect(ka.hinweis).toContain("Januar 2027");

    const kb = await api("klaerungsbericht?monat=2026-11", { methode: "GET", token: tL1 });
    expect(kb.status, kb.roh).toBe(200);
    expect(KB.berichtPasst(kb.bericht)).toBe(true);
    expect(kb.bericht.summe).toEqual({ offen: 1, abgelaufen: 0 });
    expect(kb.roh).not.toContain("Vorname");

    const kbHtml = renderText(h(Klaerungsbericht, { m: await ladeMandant(raum), ym: "2026-11", daVorgabe: true, berichtVorgabe: kb.bericht }));
    expect(kbHtml).toContain("1 offener Fall");
    expect(kbHtml).toContain("PN-l1");
    expect(kbHtml).not.toContain("Vorname");

    // Betreiberweg ohne Notweg → 409 BETREIBERWEG_GESPERRT; Notweg mit kurzem Grund → 422 "Der Notweg ..."
    const gesperrt = await api("korrektur-betreiberfreigabe", {
      token: tBetr,
      rumpf: { mandantId: "m1", personId: "l1", datum: "2026-11-10", antragId: ka.antrag.id, grund: "Versuch einer gewöhnlichen Freigabe ohne Notweg", zweifaktor: "000000" },
    });
    expect(gesperrt.status).toBe(409);
    expect(gesperrt.code).toBe("BETREIBERWEG_GESPERRT");

    const zuKurz = await api("korrektur-betreiberfreigabe", {
      token: tBetr,
      rumpf: { mandantId: "m1", personId: "l1", datum: "2026-11-10", antragId: ka.antrag.id, notweg: "datenrettung", grund: "Zu kurz für Notweg", zweifaktor: "000000" },
    });
    expect(zuKurz.status).toBe(422);
    expect(zuKurz.code).toBe("BETREIBERFREIGABE_GRUND");
    expect(zuKurz.fehler).toContain("Der Notweg braucht einen Grund (40–300 Zeichen).");

    // Pin auf Fix in selbstauskunft.jsx: bei nachträglicher Ablehnung wird grund[k] frisch gelesen.
    const saQuelltext = readFileSync(new URL("../src/ansichten/selbstauskunft.jsx", import.meta.url), "utf8");
    expect(saQuelltext).toContain(`const grundAkt = nachklaerung && entscheidung === "abgelehnt" && (grund[k] || "").trim() ? grund[k] : begruendung;`);
  });
});

describe("4. einsatz-auswertung (CENTRIC_EINSATZ_AUSWERTUNG=true)", () => {
  it("liefert Schalter, Einsatzübersicht und Vier-Augen-Nachweis Ende-zu-Ende bis in beide UI-Karten", async () => {
    process.env.CENTRIC_EINSATZ_AUSWERTUNG = "true";
    const { EinsatzAuswertungKarte, EinsatzNachweisKarte } = await import("../src/komponenten/einsatz-auswertung.jsx");
    const raum = "w7a-einsatz";
    const m = basisBetrieb();
    m.einstempeln["a1|2027-03-31"] = { start: "22:00", startAm: "2027-03-31T20:00:00.000Z", ende: "06:00", endeAm: "2027-04-01T04:00:00.000Z" };
    await speichern(raum, m);
    const tL1 = await tokenFuer(raum, "l1", "leitung");
    const tL2 = await tokenFuer(raum, "l2", "leitung");
    const tA1 = await tokenFuer(raum, "a1", "mitarbeiter");
    const tBR = await tokenFuer(raum, "br1", "betriebsrat");

    const bL1 = await api("bestand", { methode: "GET", token: tL1 });
    const bA1 = await api("bestand", { methode: "GET", token: tA1 });
    const bBR = await api("bestand", { methode: "GET", token: tBR });
    expect(bL1.einsatzAuswertung).toBe(true);
    expect(bL1.einsatzNachweis).toBe(true);
    expect(bA1.einsatzAuswertung).toBeUndefined();
    expect(bA1.einsatzNachweis).toBe(true);
    expect(bBR.einsatzAuswertung).toBeUndefined();
    expect(bBR.einsatzNachweis).toBeUndefined();

    const ausw = await anfrage(einsatzHandler, "/api/einsatzauswertung?person=a1&monat=2027-04", { methode: "GET", token: tL1 });
    expect(ausw.status, ausw.roh).toBe(200);
    expect(ausw.einsaetze).toHaveLength(1);
    expect(ausw.einsaetze[0].tag).toBe("2027-03-31");

    const erfasst = await anfrage(einsatzHandler, "/api/einsatzauswertung", {
      token: tA1,
      rumpf: { aktion: "erfassen", person: "a1", beginn: "2027-04-05T06:00", ende: "2027-04-05T19:00", pauseMin: 45, anlass: "sonstiges", begruendung: "Ablösung fiel kurzfristig aus" },
    });
    expect(erfasst.status, erfasst.roh).toBe(200);

    const selbst = await anfrage(einsatzHandler, "/api/einsatzauswertung", {
      token: tL1,
      rumpf: { aktion: "entscheiden", id: erfasst.nachweis.id, entscheidung: "bestaetigen", begruendung: "Geprüft und bestätigt" },
    });
    expect(selbst.status, selbst.roh).toBe(200);
    expect(selbst.nachweis.status).toBe("bestaetigt");

    const listeL2 = await anfrage(einsatzHandler, "/api/einsatzauswertung?nachweise=1", { methode: "GET", token: tL2 });
    expect(listeL2.status, listeL2.roh).toBe(200);
    expect(listeL2.nachweise).toHaveLength(1);

    AS.auswertungSchalterSetzen({ einsatzAuswertung: true, einsatzNachweis: true });
    const lm = await ladeMandant(raum);
    const auswHtml = renderText(h(EinsatzAuswertungKarte, {
      sitz: { rolle: "kunde", person: lm.personen.find((p) => p.id === "l1") },
      personId: "a1",
      ym: "2027-04",
      start: ausw,
    }));
    expect(auswHtml).toContain("Einsätze im Monat");
    expect(auswHtml).toContain("31.03.");

    const nachweisHtml = renderText(h(EinsatzNachweisKarte, {
      sitz: { rolle: "kunde", person: lm.personen.find((p) => p.id === "l1") },
      m: lm,
      personId: "a1",
      start: listeL2.nachweise,
    }));
    expect(nachweisHtml).toContain("Verlängerte Einsätze nachweisen");
    expect(nachweisHtml).toContain("bestätigt");
    expect(nachweisHtml).toContain("Ablösung fiel kurzfristig aus");
  });
});
