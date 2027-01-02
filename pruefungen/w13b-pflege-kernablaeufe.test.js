/* ==========================================================================
   W13-B — Gezielte Verhaltensprüfungen der P1-Pflegebetrieb-Kernabläufe:
     1. Import (CENTRIC_IMPORT_AKTIV=true, CENTRIC_IMPORT_PLANMUSTER=true):
        Rollen, 200-Personen-Übernahme + Reload, Wiederholschutz Fail-Closed (503).
     2. Ausfallmanagement & Krankmeldungen:
        Zweistufiger Ablauf (RB-2/RB-3), paralleles Bestätigen (Raumsperre 200/409),
        Ausfallvorschlag Fail-Closed (503 bei fehlender Scherbe), Krankmeldung ohne sitz.person.
     3. Monatsklärung (CENTRIC_LOHN_KLAERUNG=true):
        Alle 3 Schritte + Reload, ehrliches Audit-Protokoll (nie „wiedergeöffnet“),
        Rollenprüfung, Doppel-Submit-Schutz in monatsklaerung.jsx.
   ========================================================================== */
import { describe, it, expect, beforeAll, afterAll, afterEach, vi } from "vitest";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { readFileSync } from "node:fs";
import { MonatsKlaerung } from "../src/ansichten/monatsklaerung.jsx";
import { Krankmeldung } from "../src/ansichten/krankmeldung.jsx";
import { lohnSchalterSetzen } from "../src/lib/lohn-schalter.js";

const WIRT = "127.0.0.1:3000";
const JETZT = "2026-11-05T09:00:00Z";
const OKT = "2026-10";
const GRUND = "Lohnzeilen weichen vom bestätigten Export ab, Nachprüfung läuft";

let wurzel, laden, daten, imp, ausfallBehandeln, B, sitzungAnlegen, A, V, U, SU, spurStore;
let nr = 0;

const kopf = (token, extra = {}) => {
  nr += 1;
  return { host: WIRT, origin: `http://${WIRT}`, "x-forwarded-for": `10.91.${Math.floor(nr / 250) % 250}.${nr % 250}`,
    ...(token ? { authorization: `Bearer ${token}` } : {}), ...extra };
};

const api = async (pfad, { methode = "POST", rumpf, token } = {}) => {
  const r = await daten(new Request(`http://${WIRT}/api/${pfad}`, {
    method: methode,
    headers: kopf(token, rumpf !== undefined ? { "content-type": "application/json" } : {}),
    ...(rumpf !== undefined ? { body: JSON.stringify(rumpf) } : {}),
  }), {});
  const roh = await r.text();
  let d = {}; try { d = JSON.parse(roh); } catch { /* leer */ }
  return { status: r.status, roh, ...d };
};

const impUpload = async (token, datei, { art = "personal", name = "pflege-200.csv" } = {}) => {
  const r = await imp(new Request(`http://${WIRT}/api/import/upload?art=${art}`, {
    method: "POST",
    headers: kopf(token, { "content-type": "application/octet-stream", "x-dateiname": encodeURIComponent(name) }),
    body: datei,
  }), {});
  let d = {}; try { d = await r.json(); } catch { /* leer */ }
  return { status: r.status, ...d };
};

const impSchritt = async (token, weg, rumpf) => {
  const r = await imp(new Request(`http://${WIRT}/api/import/${weg}`, {
    method: "POST",
    headers: kopf(token, { "content-type": "application/json" }),
    body: JSON.stringify(rumpf),
  }), {});
  let d = {}; try { d = await r.json(); } catch { /* leer */ }
  return { status: r.status, ...d };
};

const spurZeilen = async () => {
  const out = [];
  const { blobs } = await spurStore.list();
  for (const b of blobs) {
    const t = await spurStore.get(b.key, { type: "text" }).catch(() => "");
    for (const z of String(t || "").split("\n")) {
      if (!z.trim()) continue;
      try { out.push(JSON.parse(z)); } catch { /* ignorieren */ }
    }
  }
  return out;
};

beforeAll(async () => {
  wurzel = await mkdtemp(path.join(tmpdir(), "centric-w13b-"));
  process.env.CENTRIC_DATEN = wurzel;
  process.env.CENTRIC_ABLAGE = "dateien";
  process.env.CENTRIC_PFEFFER = "pfeffer-w13b-nur-zum-pruefen-0123456789";
  process.env.CENTRIC_IMPORT_AKTIV = "true";
  process.env.CENTRIC_IMPORT_PLANMUSTER = "true";
  process.env.CENTRIC_LOHN_KLAERUNG = "true";
  const { getStore } = await import("../server/lib/ablage.mjs");
  laden = () => getStore({ name: "centric", consistency: "strong" });
  spurStore = getStore({ name: "centric-spur" });
  const schutz = await import("../server/lib/schutz.mjs");
  for (const art of Object.keys(schutz.GRENZEN)) schutz.GRENZEN[art] = { ...schutz.GRENZEN[art], versuche: 100000 };
  daten = (await import("../server/funktionen/daten.mjs")).default;
  imp = (await import("../server/funktionen/import.mjs")).default;
  ({ ausfallvorschlagBehandeln: ausfallBehandeln } = await import("../server/funktionen/ausfallvorschlag.mjs"));
  B = await import("../server/lib/bestand.mjs");
  ({ sitzungAnlegen } = await import("../server/lib/sitzungen.mjs"));
  V = await import("../server/lib/import/vorgaenge.mjs");
  U = await import("../server/lib/import/uebernahme.mjs");
  SU = await import("../server/lib/import/schichtuebernahme.mjs");
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date(JETZT));
  A = await import("../src/App.jsx");
}, 120000);

afterAll(async () => {
  vi.useRealTimers();
  delete process.env.CENTRIC_IMPORT_AKTIV;
  delete process.env.CENTRIC_IMPORT_PLANMUSTER;
  delete process.env.CENTRIC_LOHN_KLAERUNG;
  if (wurzel) await rm(wurzel, { recursive: true, force: true });
});

afterEach(() => {
  V._zuruecksetzen();
  U._pruefhaken.ablage = null;
  lohnSchalterSetzen(undefined);
  process.env.CENTRIC_IMPORT_AKTIV = "true";
  process.env.CENTRIC_IMPORT_PLANMUSTER = "true";
  process.env.CENTRIC_LOHN_KLAERUNG = "true";
});

function pflegeBetrieb() {
  const m = A.leererMandant("Pflegeheim W13B", "pflege");
  const e1 = m.einheiten[0].id;
  m.einheiten = [{ ...m.einheiten[0], id: e1, name: "Wohnbereich 1", pool: false }];
  m.id = "m1";
  m.bundesland = "BY";
  m.dienstarten = [{ ...m.dienstarten[0], id: "F", name: "Früh", kurz: "F", start: "06:00", ende: "14:00", pause: 30, form: "regel",
    mindest: { mo_do: 0, fr: 0, sa: 0, so: 0 }, mindestQual: {} }];
  const stempel = { am: JETZT, vonRolle: "leitung", vonPerson: "l1" };
  m.einstellungen = { ...m.einstellungen, nachtVon: "23:00", nachtBis: "06:00", ruhezeit: 11, maxFolge: 6,
    kiSteuerung: { betrieb: { an: true, ...stempel }, betriebsratFrage: { antwort: "nein", ...stempel },
      funktionen: { F3: { an: true, ...stempel } } } };
  m.zuschlaege = [{ id: "z-sa", art: "samstag", name: "Samstag", prozent: 10, aktiv: true }];
  const rollen = [
    ["l1", "leitung", "ALLE"],
    ["p1", "planer", "ALLE"],
    ["sv1", "subplaner", e1],
    ["a1", "mitarbeiter", e1],
    ["a2", "mitarbeiter", e1],
    ["br1", "betriebsrat", "ALLE"],
  ];
  m.personen = rollen.map(([id, rolle, bereich], i) => ({
    ...A.zugangsPerson(rolle, e1, i + 1),
    id, vorname: `V${id}`, nachname: `N${id}`, personalnummer: `B${100 + i}`,
    rolle, bereich, status: "aktiv", eintritt: "2020-01-01",
    zugehoerigkeit: [{ ab: "2020-01-01", einheitId: e1 }],
    imSchichtdienst: rolle === "mitarbeiter" || rolle === "subplaner",
    wochenstunden: 39, geburtstag: "1985-01-01",
  }));
  m.abweichungen = {};
  m.erfassung = {};
  for (const id of ["a1", "a2"]) {
    for (const t of ["05", "06", "07", "08", "09", "18", "31"]) {
      m.abweichungen[`${id}|2026-10-${t}`] = "F";
      m.erfassung[`${id}|2026-10-${t}`] = { start: null, ende: null, bestaetigt: true, grund: "" };
    }
  }
  m.abweichungen["a1|2026-11-06"] = "F";
  m.einstempeln = {};
  m.abwesenheiten = [];
  m.krankmeldungen = [];
  m.anfragen = [];
  m.nachrichten = [];
  m.monatsabschluss = {};
  return { m, e1 };
}

async function tokenFuer(raum, rolle, person, mandantId = "m1") {
  const s = await sitzungAnlegen({ name: `T-${rolle}`, rolle, bestand: raum, betrieb: 0, mandantId, person, zweifaktor: true });
  return s.token;
}

describe("W13-B (1): Import — Rollen, 200 Personen, Planhistorie, Wiederholschutz Fail-Closed", () => {
  it("erlaubt nur Leitung/Planung; 200-Personen-CSV übernimmt und überlebt Reload; Planhistorie bleibt reine Analyse", async () => {
    const raum = "w13b-imp-200";
    const { m } = pflegeBetrieb();
    await B.bestandSchreiben(laden(), raum, { version: 9, mandanten: [m] }, { durch: "Prüfung" });
    const tL = await tokenFuer(raum, "leitung", "l1");
    const tP = await tokenFuer(raum, "planer", "p1");
    const tM = await tokenFuer(raum, "mitarbeiter", "a1");
    const tK = await tokenFuer(raum, "kunde", null);
    const tSV = await tokenFuer(raum, "subplaner", "sv1");
    const tBR = await tokenFuer(raum, "betriebsrat", "br1");

    const zeilen = [["Personalnummer", "Nachname", "Vorname", "Einheit", "Eintritt", "Wochenstunden"]];
    for (let i = 1; i <= 200; i++) zeilen.push([`P200-${i}`, `Nach${i}`, `Vor${i}`, "Wohnbereich 1", "2026-01-01", "38.5"]);
    const csvBuf = Buffer.from(zeilen.map((z) => z.join(";")).join("\n"), "utf8");

    for (const tok of [tM, tK, tSV, tBR]) {
      expect((await impUpload(tok, csvBuf)).status).toBe(403);
    }

    const up = await impUpload(tL, csvBuf);
    expect(up.status).toBe(201);
    const an = await impSchritt(tL, "analyse", { vorgang: up.vorgang });
    expect(an.status).toBe(200);
    expect(an.datensaetze).toHaveLength(200);
    const entscheidungen = Object.fromEntries(an.datensaetze.map((d) => [String(d.datensatz), "neu"]));
    const vo = await impSchritt(tL, "vorschau", { vorgang: up.vorgang, entscheidungen, bestaetigungen: {}, einheitenAnlegen: false });
    expect(vo.status).toBe(200);
    expect(vo.zaehler.neu).toBe(200);
    const ue = await impSchritt(tL, "uebernahme", { vorgang: up.vorgang, bestaetigung: vo.bestaetigung });
    expect(ue.status).toBe(200);
    expect(ue.zaehler.neu).toBe(200);

    const nach = await api("bestand", { methode: "GET", token: tL });
    expect(nach.status).toBe(200);
    expect(nach.bestand.mandanten[0].personen).toHaveLength(206);

    const phCsv = Buffer.from("Personalnummer;Datum;Dienst\nB103;2026-10-05;F\nB103;2026-10-06;F\n", "utf8");
    const upPh = await impUpload(tP, phCsv, { art: "planhistorie", name: "plan.csv" });
    expect(upPh.status).toBe(201);
    const anPh = await impSchritt(tP, "analyse", { vorgang: upPh.vorgang });
    expect(anPh.status).toBe(200);
    expect(anPh.nurAnalyse).toBe(true);
    const uePh = await impSchritt(tP, "uebernahme", { vorgang: upPh.vorgang, bestaetigung: "egal" });
    expect(uePh.status).toBe(422);
    expect(uePh.code).toBe("NUR_ANALYSE");
  });

  it("Wiederholschutz Fail-Closed (503 WIEDERHOLSCHUTZ_UNLESBAR), wenn Ablage beim Lesen des Vermerks wirft", async () => {
    const raum = "w13b-imp-503";
    const { m } = pflegeBetrieb();
    await B.bestandSchreiben(laden(), raum, { version: 9, mandanten: [m] }, { durch: "Prüfung" });
    const tL = await tokenFuer(raum, "leitung", "l1");
    const csvBuf = Buffer.from("Personalnummer;Nachname;Vorname;Einheit;Eintritt;Wochenstunden\nN-1;Neu;Erika;Wohnbereich 1;2026-01-01;38.5\n", "utf8");
    const up = await impUpload(tL, csvBuf);
    expect(up.status).toBe(201);
    const an = await impSchritt(tL, "analyse", { vorgang: up.vorgang });
    const vo = await impSchritt(tL, "vorschau", { vorgang: up.vorgang, entscheidungen: { 1: "neu" }, bestaetigungen: {}, einheitenAnlegen: false });
    expect(vo.status).toBe(200);

    const basisStore = laden();
    const kaputtStore = {
      ...basisStore,
      get: async (k, opt) => {
        if (String(k).startsWith(U.ERLEDIGT_PRAEFIX)) throw new Error("Ablage defekt");
        return basisStore.get(k, opt);
      },
    };
    const rP = await U.uebernehmen({
      store: kaputtStore,
      sitzung: { rolle: "leitung", bestand: raum, betrieb: 0, mandantId: "m1", person: "l1" },
      vorgang: V._roh(up.vorgang),
      bestaetigung: vo.bestaetigung,
      momentaufnahme: { zeilen: V._roh(up.vorgang).zeilen, zuordnung: V._roh(up.vorgang).zuordnung,
        dateiHash: V._roh(up.vorgang).dateiHash, entscheidungen: { 1: "neu" }, bestaetigungen: {}, einheitenAnlegen: false },
      heute: "2026-11-05", orgEdit: true, protokolliere: async () => {},
    });
    expect(rP).toMatchObject({ ok: false, status: 503, code: "WIEDERHOLSCHUTZ_UNLESBAR" });

    const rS = await SU.schichtUebernehmen({
      store: kaputtStore,
      sitzung: { rolle: "leitung", bestand: raum, betrieb: 0, mandantId: "m1", person: "l1" },
      vorgang: { besitz: { raum, mandantId: "m1" } },
      bestaetigung: "h1",
      momentaufnahme: { plan: { neueModelle: [], personen: [] }, hash: "h1", mandantHash: "x", zaehler: {}, dateiHash: "d1" },
      protokolliere: async () => {},
    });
    expect(rS).toMatchObject({ ok: false, status: 503, code: "WIEDERHOLSCHUTZ_UNLESBAR" });

    const nach = await B.bestandLesen(laden(), raum);
    expect(nach.bestand.mandanten[0].personen).toHaveLength(6);
  });
});

describe("W13-B (2): Krankmeldung zweistufig, Sperre & Ausfallvorschlag Fail-Closed", () => {
  it("eingegangen -> vorlaeufig (SV, noch unwirksam) -> endgueltig (Planung, parallel 200/409); mitarbeiter/kunde 403", async () => {
    const raum = "w13b-krank";
    const { m } = pflegeBetrieb();
    await B.bestandSchreiben(laden(), raum, { version: 9, mandanten: [m] }, { durch: "Prüfung" });
    const tM = await tokenFuer(raum, "mitarbeiter", "a1");
    const tSV = await tokenFuer(raum, "subplaner", "sv1");
    const tP = await tokenFuer(raum, "planer", "p1");
    const tK = await tokenFuer(raum, "kunde", "a2");

    const mel = await api("krankmeldung", { token: tM, rumpf: { aktion: "melden", personId: "a1", von: "2026-11-06", bis: "2026-11-06" } });
    expect(mel.status, mel.roh).toBe(200);
    expect(mel.fall.status).toBe("eingegangen");

    expect((await api("krankmeldung", { token: tM, rumpf: { aktion: "endgueltig", id: mel.fall.id } })).status).toBe(403);
    expect((await api("krankmeldung", { token: tK, rumpf: { aktion: "endgueltig", id: mel.fall.id } })).status).toBe(403);
    expect((await api("krankmeldung", { token: tSV, rumpf: { aktion: "endgueltig", id: mel.fall.id } })).status).toBe(403);

    const vor = await api("krankmeldung", { token: tSV, rumpf: { aktion: "vorlaeufig", id: mel.fall.id } });
    expect(vor.status, vor.roh).toBe(200);
    expect(vor.fall.status).toBe("vorlaeufig_bestaetigt");
    const zw = await B.bestandLesen(laden(), raum);
    expect(zw.bestand.mandanten[0].abwesenheiten).toHaveLength(0);

    const [e1, e2] = await Promise.all([
      api("krankmeldung", { token: tP, rumpf: { aktion: "endgueltig", id: mel.fall.id } }),
      api("krankmeldung", { token: tP, rumpf: { aktion: "endgueltig", id: mel.fall.id } }),
    ]);
    expect([e1.status, e2.status].sort()).toEqual([200, 409]);
    const nach = await api("bestand", { methode: "GET", token: tP });
    expect(nach.bestand.mandanten[0].abwesenheiten.filter((a) => a.art === "krank")).toHaveLength(1);
    expect(nach.bestand.mandanten[0].krankmeldungen[0].status).toBe("endgueltig_bestaetigt");
  });

  it("Ausfallvorschlag: 503 Fail-Closed bei fehlender/unlesbarer Scherbe; Krankmeldung ohne sitz.person wirft nicht", async () => {
    const raum = "w13b-ausfall-503";
    const { m } = pflegeBetrieb();
    await B.bestandSchreiben(laden(), raum, { version: 9, mandanten: [m] }, { durch: "Prüfung" });
    const tL = await tokenFuer(raum, "leitung", "l1");
    const gesund = await ausfallBehandeln(new Request(`http://${WIRT}/api/ausfallvorschlag`, {
      method: "POST",
      headers: kopf(tL, { "content-type": "application/json" }),
      body: JSON.stringify({ ausfaelle: [{ personId: "a1", von: "2026-11-06" }] }),
    }), true);
    expect(gesund.status).toBe(200);

    const { scherbenSchluessel } = await import("../server/lib/scherben.mjs");
    const scherbe = scherbenSchluessel(raum, "m1", OKT);
    expect(await laden().get(scherbe, { type: "json" })).toBeTruthy();
    await laden().set(scherbe, "{kaputt");

    const r = await ausfallBehandeln(new Request(`http://${WIRT}/api/ausfallvorschlag`, {
      method: "POST",
      headers: kopf(tL, { "content-type": "application/json" }),
      body: JSON.stringify({ ausfaelle: [{ personId: "a1", von: "2026-11-06" }] }),
    }), true);
    expect(r.status).toBe(503);

    const html = renderToStaticMarkup(h(Krankmeldung, {
      sitz: { rolle: "kunde", person: null, mandant: m },
      akt: { krankmelden: async () => true },
      onClose: () => {},
    }));
    expect(html).toContain("Krankmeldung");
  });
});

describe("W13-B (3): Monatsklärung — alle 3 Schritte, Reload, Protokoll, Doppel-Submit-Schutz", () => {
  it("eröffnen/vermerken/schließen mit Reload-Beständigkeit, Rollenprüfung und ohne falsches „wiedergeöffnet“ im Protokoll", async () => {
    const raum = "w13b-klaerung";
    const { m } = pflegeBetrieb();
    await B.bestandSchreiben(laden(), raum, { version: 9, mandanten: [m] }, { durch: "Prüfung" });
    const tL = await tokenFuer(raum, "leitung", "l1");
    const tP = await tokenFuer(raum, "planer", "p1");
    const tM = await tokenFuer(raum, "mitarbeiter", "a1");

    const zu = await api("monatsabschluss", { token: tL, rumpf: { aktion: "abschliessen", monat: OKT } });
    expect(zu.status, zu.roh).toBe(200);

    const st = await B.bestandLesen(laden(), raum);
    const mStoer = structuredClone(st.bestand.mandanten[0]);
    mStoer.monatsabschluss[OKT].lohnexport = { id: "ex-1", revision: 1, zeilen: "0000", abdruck: "abc" };
    await B.bestandSchreiben(laden(), raum, { ...st.bestand, mandanten: [mStoer] }, { erwarteterStand: st.stand, durch: "Prüfung" });

    for (const tok of [tP, tM]) {
      for (const aktion of ["klaerung-oeffnen", "klaerung-vermerken", "klaerung-schliessen"]) {
        expect((await api("monatsabschluss", { token: tok, rumpf: { aktion, monat: OKT, grund: GRUND, ergebnis: "geklaert" } })).status).toBe(403);
      }
    }

    expect((await api("monatsabschluss", { token: tL, rumpf: { aktion: "klaerung-oeffnen", monat: OKT, grund: GRUND } })).status).toBe(200);
    expect((await api("monatsabschluss", { token: tL, rumpf: { aktion: "klaerung-vermerken", monat: OKT, grund: "Rückfrage beim Lohnbüro dokumentiert" } })).status).toBe(200);
    expect((await api("monatsabschluss", { token: tL, rumpf: { aktion: "klaerung-schliessen", monat: OKT, grund: "Klärung abgeschlossen, Export bleibt maßgeblich", ergebnis: "nicht-klaerbar" } })).status).toBe(200);

    const nach = await api("bestand", { methode: "GET", token: tL });
    const k = nach.bestand.mandanten[0].monatsabschluss[OKT].klaerung;
    expect(k.status).toBe("geschlossen");
    expect(k.ergebnis).toBe("nicht-klaerbar");
    expect(k.verlauf.map((x) => x.art)).toEqual(["eroeffnet", "vermerk", "geschlossen"]);

    const spur = (await spurZeilen()).filter((z) => z.ausgang === "erfolg" && String(z.zusatz || "").startsWith(`Monatsabschluss ${OKT}`));
    expect(spur.some((z) => z.zusatz.includes("wiedergeöffnet"))).toBe(false);
    expect(spur.some((z) => z.zusatz.includes("Klärung eröffnet"))).toBe(true);
    expect(spur.some((z) => z.zusatz.includes("Klärung vermerkt"))).toBe(true);
    expect(spur.some((z) => z.zusatz.includes("Klärung geschlossen") && z.zusatz.includes("nicht-klaerbar"))).toBe(true);

    lohnSchalterSetzen({ klaerung: true });
    const html = renderToStaticMarkup(h(MonatsKlaerung, {
      sitz: { rolle: "leitung", person: { id: "l1", rolle: "leitung" }, mandant: nach.bestand.mandanten[0] },
      ym: OKT,
      akt: { monatKorrektur: async () => ({ ok: true }) },
    }));
    expect(html).toContain("geschlossen: nicht klärbar");
    const src = readFileSync(new URL("../src/ansichten/monatsklaerung.jsx", import.meta.url), "utf8");
    expect(src).toContain("if (laeuft) return;");
    expect(src).toContain("disabled={laeuft || !textOk}");
  });
});
