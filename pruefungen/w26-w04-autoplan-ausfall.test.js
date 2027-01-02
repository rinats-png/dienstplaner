/* ==========================================================================
   W26 W04 — Autoplanung & Ausfallmanagement: deterministische E2E-Prüfungen
   Ziel-IDs: 18.01, 19.02, 20.01, 20.03, 21.01, 21.03, PB-38

   zeit-ok: Feste Testmonate 2099-03 / 2026-11; isolierte Dateiablage im Tempdir.
   ========================================================================== */
import { describe, it, expect, beforeAll, afterAll, afterEach, vi } from "vitest";
import React, { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { einsatzOptInEinstellungen } from "./hilfen/einsatzauswertung-optin.mjs";

globalThis.React = React;
vi.setConfig({ testTimeout: 30000 });

const DEMO_STATE = vi.hoisted(() => ({ demo: false }));
vi.mock("../src/speicher.js", async (importOriginal) => {
  const orig = /** @type {any} */ (await importOriginal());
  return {
    ...orig,
    zugangsdaten: () => ({ demo: DEMO_STATE.demo }),
  };
});

import { RECHENPOOL_FREIGABE, UMGEBUNG_ERLAUBT, umgebungFuerFaden } from "../server/lib/planer-rechenpool.mjs";
import { SPEICHER_BUDGET, planerPoolKonfiguration } from "../server/lib/planer-auftrag.mjs";
import { VERBESSERN_WEGE } from "../server/lib/planer-verbessern-aktion.mjs";
import { planerAutoNachSpeichern } from "../server/lib/planer-auto.mjs";
import { ausfallketteMasterAn } from "../server/lib/ausfallkette.mjs";
import { auswertungSchalterSetzen } from "../src/lib/auswertung-schalter.js";
import { PlanerVerbessernAnsicht, VERBESSERN_TEXTE } from "../src/komponenten/planer-verbessern.jsx";
import { LeitstandHinweise } from "../src/komponenten/leitstand-hinweise.jsx";
import { EinsatzAuswertungKarte } from "../src/komponenten/einsatz-auswertung.jsx";
import { AusfallketteLeitstand } from "../src/ansichten/automatisierung/AusfallketteLeitstand.jsx";
import { einsatzUebersicht } from "../server/lib/einsatz-uebersicht.mjs";

const WURZEL = path.resolve(import.meta.dirname, "..");
const WIRT = "127.0.0.1:3000";
const YM = "2099-03";
const AM = "2026-12-01T08:00:00.000Z";
const ZR = { von: "2099-03-01", bis: "2099-03-31" };
const AUFTRAG_ID = `pa-${"a".repeat(32)}`;
const RAUM = "w04raum";
const MANDANT_ID = "m-w04";
const lies = (rel) => readFile(path.join(WURZEL, rel), "utf8");

let wurzel, store, daten, ausfallBehandeln, aenderungenBehandeln, sitzungAnlegen, B, nr = 0;
let tok = {};

const anfrage = async (handler, pfad, { methode = "POST", rumpf, token } = {}) => {
  nr += 1;
  const kopf = {
    host: WIRT,
    origin: `http://${WIRT}`,
    "x-forwarded-for": `10.84.${Math.floor(nr / 250)}.${nr % 250}`,
  };
  if (methode !== "GET") kopf["content-type"] = "application/json";
  if (token) kopf.authorization = `Bearer ${token}`;
  const res = await handler(
    new Request(`http://${WIRT}${pfad}`, {
      method: methode,
      headers: kopf,
      ...(methode === "GET" ? {} : { body: JSON.stringify(rumpf ?? {}) }),
    }),
    {},
  );
  const text = await res.text();
  let json = {};
  try { json = JSON.parse(text); } catch { /* leer */ }
  return { ...json, status: res.status, roh: text };
};

const person = (id, rolle, extra = {}) => ({
  id,
  vorname: `V${id}`,
  nachname: `N${id}`,
  rolle,
  bereich: "ALLE",
  status: "aktiv",
  eintritt: "2020-01-01",
  wochenstunden: 40,
  qualifikationen: [],
  zugehoerigkeit: [{ ab: "2020-01-01", einheitId: "e1" }],
  ...extra,
});

const kiSteuerungAn = () => ({
  betrieb: { an: true, am: AM, vonRolle: "leitung" },
  betriebsratFrage: { antwort: "nein", am: AM, vonRolle: "leitung" },
  planerSchalter: { an: true, am: AM, vonRolle: "leitung" },
  funktionen: {
    F3: { an: true, am: AM, vonRolle: "leitung" },
    F15: { an: true, am: AM, vonRolle: "leitung" },
  },
});

const bauBestand = (modus = "knopfdruck") => ({
  version: 9,
  stand: 1,
  session: null,
  mandanten: [{
    id: MANDANT_ID,
    name: "W04 Testbetrieb GmbH",
    branche: "pflege",
    bundesland: "HE",
    status: "aktiv",
    einheiten: [{ id: "e1", name: "Station Eins", muster: ["F", "-"], anker: "2099-03-01", minProTag: { F: 1 } }],
    dienstarten: [{ id: "F", name: "Frühdienst", kurz: "F", start: "06:00", ende: "14:00", pause: 30, soll: 1 }],
    personen: [
      person("l1", "leitung"),
      person("pl1", "planer"),
      person("s1", "subplaner", { bereich: "e1" }),
      person("b1", "betriebsrat"),
      person("a1", "mitarbeiter", { bereich: "e1" }),
      person("a2", "mitarbeiter", { bereich: "e1" }),
      person("a3", "mitarbeiter", { bereich: "e1" }),
    ],
    abweichungen: {
      "a1|2099-03-04": "F",
      "a2|2099-03-04": "-",
      "a3|2099-03-04": "-",
    },
    abwesenheiten: [],
    krankmeldungen: [{ id: "km-w04", personId: "a3", von: "2099-03-04", bis: "2099-03-04", status: "eingegangen" }],
    vorgaben: [],
    anfragen: [],
    einstellungen: {
      ...einsatzOptInEinstellungen(),
      kiSteuerung: {
        ...kiSteuerungAn(),
        planerModus: { modus, am: AM, vonRolle: "leitung" },
      },
    },
  }],
});

beforeAll(async () => {
  wurzel = await mkdtemp(path.join(tmpdir(), "centric-w26-w04-"));
  process.env.CENTRIC_DATEN = wurzel;
  process.env.CENTRIC_ABLAGE = "dateien";
  process.env.CENTRIC_PFEFFER = "test-nur-lokal-0123456789abcdef";
  delete process.env.CENTRIC_LEITSTAND_HINWEISE;
  delete process.env.CENTRIC_EINSATZ_AUSWERTUNG;
  delete process.env.CENTRIC_AUSFALLKETTE_AN;
  delete process.env.AUSFALLKETTE_AN;

  const schutz = await import("../server/lib/schutz.mjs");
  for (const art of Object.keys(schutz.GRENZEN)) schutz.GRENZEN[art] = { ...schutz.GRENZEN[art], versuche: 1000000 };
  const { getStore } = await import("../server/lib/ablage.mjs");
  store = getStore({ name: "centric", consistency: "strong" });
  daten = (await import("../server/funktionen/daten.mjs")).default;
  ({ ausfallvorschlagBehandeln: ausfallBehandeln } = await import("../server/funktionen/ausfallvorschlag.mjs"));
  ({ planaenderungenBehandeln: aenderungenBehandeln } = await import("../server/funktionen/planaenderungen.mjs"));
  ({ sitzungAnlegen } = await import("../server/lib/sitzungen.mjs"));
  B = await import("../server/lib/bestand.mjs");
  const G = await import("../server/lib/gestalt.mjs");

  await B.bestandSchreiben(store, RAUM, G.personenAngleichen(bauBestand("knopfdruck")), { durch: "W04-Test" });

  const mkTok = async (pid, rolle, extra = {}) => (await sitzungAnlegen({
    bestand: RAUM,
    name: `Test ${pid}`,
    rolle,
    person: pid,
    betrieb: 0,
    mandantId: MANDANT_ID,
    einheit: rolle === "subplaner" ? "e1" : null,
    ...extra,
  }, 24 * 3600 * 1000)).token;

  tok = {
    LT: await mkTok("l1", "leitung"),
    PL: await mkTok("pl1", "planer"),
    SV: await mkTok("s1", "subplaner"),
    BR: await mkTok("b1", "betriebsrat"),
    MA: await mkTok("a1", "mitarbeiter"),
    DLT: await mkTok("l1", "leitung", { demo: true }),
  };
});

afterEach(() => {
  DEMO_STATE.demo = false;
  auswertungSchalterSetzen(null);
  delete process.env.CENTRIC_LEITSTAND_HINWEISE;
  delete process.env.CENTRIC_EINSATZ_AUSWERTUNG;
});

afterAll(async () => {
  await rm(wurzel, { recursive: true, force: true });
});

describe("W04 · 18.01 Autonome Hintergrundplanung (planer-auto.mjs)", () => {
  it("ist in server.mjs und daten.mjs verdrahtet und bleibt ohne Opt-in fail-closed", async () => {
    const srv = await lies("server.mjs");
    expect(srv).toContain("planerAutoSchedulerStarten(");
    expect(srv).toContain("planerAutoSchedulerStoppen()");
    const dtn = await lies("server/funktionen/daten.mjs");
    expect(dtn).toContain("planerAutoNachSpeichern(");

    const b = bauBestand("knopfdruck");
    const r = await planerAutoNachSpeichern(store, { raum: RAUM, nachherBestand: b, mandantId: MANDANT_ID, jetzt: new Date("2099-02-15T10:00:00Z") });
    expect(r.vorgemerkt).toBe(0);

    const st = await anfrage(daten, `/api/planer-auto-status?ym=${YM}`, { methode: "GET", token: tok.LT });
    expect(st.status, st.roh).toBe(200);
    expect(st.ok).toBe(true);
    expect(st.modus).toBe("knopfdruck");

    const aus = await anfrage(daten, "/api/planer-auto-ausloesen", { token: tok.LT, rumpf: { ym: YM } });
    expect(aus.status).toBe(409);
    expect(aus.code).toBe("nicht-automatisch");

    for (const [rolle, t] of [["DLT", tok.DLT], ["MA", tok.MA], ["BR", tok.BR], ["SV", tok.SV]]) {
      expect((await anfrage(daten, `/api/planer-auto-status?ym=${YM}`, { methode: "GET", token: t })).status, rolle).toBe(403);
      expect((await anfrage(daten, "/api/planer-auto-ausloesen", { token: t, rumpf: { ym: YM } })).status, rolle).toBe(403);
      expect((await anfrage(daten, "/api/planer-auto-uebernehmen", { token: t, rumpf: { ym: YM } })).status, rolle).toBe(403);
    }
  });
});

describe("W04 · 19.02 Rechenpool & Auftrag (planer-rechenpool.mjs / planer-auftrag.mjs)", () => {
  it("führt E2-Freigabe-Kennzeichen, erlaubt keine Geheimnisse im Faden und bleibt im 2048-MB-Budget", async () => {
    expect(RECHENPOOL_FREIGABE).toBe("freigegeben (E2, 2026-12-31)");
    expect(UMGEBUNG_ERLAUBT.some((k) => /PFEFFER|PASS|SCHLUESSEL|TOKEN|KEY|SECRET/i.test(k))).toBe(false);
    expect(umgebungFuerFaden({ CENTRIC_KETTE_AUS: "1", CENTRIC_FREMD_GEHEIM: "x", PATH: "/bin" })).toEqual({ CENTRIC_KETTE_AUS: "1" });

    const std = planerPoolKonfiguration({});
    expect(std.bedarfMb).toBeLessThanOrEqual(SPEICHER_BUDGET.containerMb);
    const zuGross = planerPoolKonfiguration({ CENTRIC_PLANER_FAEDEN: "8", CENTRIC_PLANER_HEAP_MB: "4096" });
    expect(zuGross.angepasst).toBe(true);
    expect(zuGross.bedarfMb).toBeLessThanOrEqual(SPEICHER_BUDGET.containerMb);

    const fremd = await anfrage(daten, `/api/planer-auftrag/${AUFTRAG_ID}`, { methode: "GET", token: tok.LT });
    expect(fremd.status).toBe(404);
    expect(fremd.code).toBe("auftrag-unbekannt");
    expect((await anfrage(daten, `/api/planer-auftrag/${AUFTRAG_ID}`, { methode: "GET", token: tok.DLT })).status).toBe(403);
    expect((await anfrage(daten, `/api/planer-auftrag/${AUFTRAG_ID}/abbrechen`, { token: tok.MA })).status).toBe(403);
  });
});

describe("W04 · 20.01 Verbessern-Modus: Einstieg, Rechenpool-Hinweis & Verdrahtung", () => {
  it("verdrahtet alle 5 Verbessern-Wege, zeigt Blockiergrund im zugeklappten Zustand und Rechenpool-Hinweis offen", async () => {
    expect(VERBESSERN_WEGE).toHaveLength(5);
    const mp = await lies("src/ansichten/monatsplan.jsx");
    expect(mp).toContain("{PLANER_AN && <PlanerVerbessern m={m} ym={ym} sitz={sitz} akt={akt} />}");

    const zuMitGrund = renderToStaticMarkup(h(PlanerVerbessernAnsicht, {
      ym: YM,
      offen: false,
      erstellenGrund: "Der Planer ist in diesem Betrieb ausgeschaltet.",
    }));
    expect(zuMitGrund).toContain('data-testid="planer-verbessern-einstieg-hinweis"');
    expect(zuMitGrund).toContain("Der Planer ist in diesem Betrieb ausgeschaltet.");
    expect(zuMitGrund).not.toContain('id="planer-verbessern-inhalt"');

    const offenBereit = renderToStaticMarkup(h(PlanerVerbessernAnsicht, { ym: YM, offen: true, erstellenGrund: null }));
    expect(offenBereit).toContain('data-testid="planer-verbessern-rechenpool"');
    expect(offenBereit).toContain(VERBESSERN_TEXTE.rechenpoolHinweis);

    for (const [rolle, t] of [["DLT", tok.DLT], ["MA", tok.MA], ["BR", tok.BR], ["SV", tok.SV]]) {
      expect((await anfrage(daten, "/api/planer-verbessern", { token: t, rumpf: { ym: YM } })).status, rolle).toBe(403);
    }
  });
});

describe("W04 · 20.03 Leitstand-Hinweise & Rechenkern-Gegenrechnung", () => {
  it("bleibt ohne Env-Schalter fail-closed und benennt beide Karten bei aktivem Schalter explizit", async () => {
    const aus = await anfrage(daten, "/api/bestand", { methode: "GET", token: tok.LT });
    expect(aus.status).toBe(200);
    expect("leitstandHinweise" in aus).toBe(false);
    expect("einsatzAuswertung" in aus).toBe(false);
    expect(renderToStaticMarkup(h(LeitstandHinweise, { sitz: { person: { id: "l1", rolle: "leitung" } } }))).toBe("");
    expect(renderToStaticMarkup(h(EinsatzAuswertungKarte, { sitz: { person: { id: "l1", rolle: "leitung" } }, personId: "a1", ym: "2026-11" }))).toBe("");

    process.env.CENTRIC_LEITSTAND_HINWEISE = "true";
    process.env.CENTRIC_EINSATZ_AUSWERTUNG = "true";
    const anLT = await anfrage(daten, "/api/bestand", { methode: "GET", token: tok.LT });
    expect(anLT.status).toBe(200);
    expect(anLT.leitstandHinweise).toBe(true);
    expect(anLT.einsatzAuswertung).toBe(true);
    const anPL = await anfrage(daten, "/api/bestand", { methode: "GET", token: tok.PL });
    expect(anPL.leitstandHinweise).toBe(true);
    expect("einsatzAuswertung" in anPL).toBe(false);
    expect("leitstandHinweise" in (await anfrage(daten, "/api/bestand", { methode: "GET", token: tok.DLT }))).toBe(false);

    auswertungSchalterSetzen({ leitstandHinweise: true, einsatzAuswertung: true });
    const lhHtml = renderToStaticMarkup(h(LeitstandHinweise, { sitz: { person: { id: "l1", rolle: "leitung" } } }));
    expect(lhHtml).toContain("Leitstand-Hinweise · Hinweise auf Abruf");
    expect(lhHtml).toContain("Wochenbriefing");
    const lhPlaner = renderToStaticMarkup(h(LeitstandHinweise, { sitz: { person: { id: "pl1", rolle: "planer" } } }));
    expect(lhPlaner).toContain("Leitstand-Hinweise · Hinweise auf Abruf");
    expect(lhPlaner).not.toContain("Wochenbriefing");

    const datenEa = einsatzUebersicht({
      einstellungen: {},
      erfassung: {},
      einstempeln: {
        "a1|2026-11-10": { start: "07:00", ende: "15:30", startAm: "2026-11-10T06:00:00.000Z", endeAm: "2026-11-10T14:30:00.000Z", pause: 30 },
      },
    }, { id: "a1" }, "2026-11");
    const eaHtml = renderToStaticMarkup(h(EinsatzAuswertungKarte, {
      sitz: { person: { id: "l1", rolle: "leitung" } },
      personId: "a1",
      ym: "2026-11",
      start: datenEa,
    }));
    expect(eaHtml).toContain("Einsätze im Monat · Rechenkern-Gegenrechnung");
    expect(eaHtml).toContain('aria-label="Einsätze im Monat"');

    expect((await anfrage(daten, "/api/leitstand-hinweise", { token: tok.LT, rumpf: { art: "fruehwarnungen" } })).status).toBe(200);
    expect((await anfrage(daten, "/api/leitstand-hinweise", { token: tok.LT, rumpf: { art: "briefing" } })).status).toBe(200);
    expect((await anfrage(daten, "/api/leitstand-hinweise", { token: tok.PL, rumpf: { art: "briefing" } })).status).toBe(403);
    expect((await anfrage(daten, "/api/leitstand-hinweise", { token: tok.MA, rumpf: { art: "fruehwarnungen" } })).status).toBe(403);
  });
});

describe("W04 · 21.01 Ausfallkette (ausfallkette.mjs)", () => {
  it("bleibt ohne Master-Schalter fail-closed (404) und AusfallketteLeitstand schützt Rollen & Demo", async () => {
    expect(ausfallketteMasterAn({})).toBe(false);
    expect(ausfallketteMasterAn({ CENTRIC_AUSFALLKETTE_AN: "true" })).toBe(true);
    expect(ausfallketteMasterAn({ CENTRIC_AUSFALLKETTE_AN: "false", AUSFALLKETTE_AN: "true" })).toBe(false);
    expect((await anfrage(daten, "/api/ausfallkette-status", { methode: "GET", token: tok.LT })).status).toBe(404);

    const lage = await lies("src/ansichten/lagebild.jsx");
    expect(lage).toContain("<AusfallketteLeitstand sitz={sitz} akt={akt} />");

    const m = bauBestand().mandanten[0];
    const okHtml = renderToStaticMarkup(h(AusfallketteLeitstand, { sitz: { mandant: m, person: { id: "l1", rolle: "leitung" } } }));
    expect(okHtml).toContain("Ausfallmanagement");
    expect(renderToStaticMarkup(h(AusfallketteLeitstand, { sitz: { mandant: m, person: { id: "a1", rolle: "mitarbeiter" } } }))).toBe("");
    expect(renderToStaticMarkup(h(AusfallketteLeitstand, { sitz: { mandant: m, person: { id: "l1", rolle: "leitung" }, demo: true } }))).toBe("");
  });
});

describe("W04 · 21.03 Ausfall-Vorschlag (F3)", () => {
  it("weist Demo/MA/BR/SV mit 403 ab und liefert Kandidaten ohne Abwesenheits-Leak", async () => {
    const hAus = (r) => ausfallBehandeln(r, true);
    for (const [rolle, t] of [["DLT", tok.DLT], ["MA", tok.MA], ["BR", tok.BR], ["SV", tok.SV]]) {
      expect((await anfrage(hAus, "/api/ausfallvorschlag/status", { methode: "GET", token: t })).status, rolle).toBe(403);
    }
    const st = await anfrage(hAus, "/api/ausfallvorschlag/status", { methode: "GET", token: tok.LT });
    expect(st.status, st.roh).toBe(200);
    expect(st.verfuegbar).toBe(true);

    const res = await anfrage(hAus, "/api/ausfallvorschlag", {
      token: tok.LT,
      rumpf: { ausfaelle: [{ personId: "a1", von: "2099-03-04" }] },
    });
    expect(res.status, res.roh).toBe(200);
    expect(res.funktion).toBe("F3");
    expect(res.ergebnisse[0].status).toBe("ok");
    const ids = [...res.ergebnisse[0].direkt, ...res.ergebnisse[0].nahe].map((k) => k.personId);
    expect(ids).not.toContain("a3"); // kollision-ok: Exakte Personenkennung a3 (offene Krankmeldung)
    expect(res.roh).not.toMatch(/krank|Urlaub|Diagnose/i);
  });
});

describe("W04 · PB-38 Änderungsmanagement (F15)", () => {
  it("weist Demo/BR/SV mit 403 ab, liefert rollenspezifische Art und prüft Optimistic-Lock (409/200)", async () => {
    const hAend = (r) => aenderungenBehandeln(r, true);
    for (const [rolle, t] of [["DLT", tok.DLT], ["BR", tok.BR], ["SV", tok.SV]]) {
      expect((await anfrage(hAend, "/api/planaenderungen/status", { methode: "GET", token: t })).status, rolle).toBe(403);
    }
    const sLT = await anfrage(hAend, "/api/planaenderungen/status", { methode: "GET", token: tok.LT });
    expect(sLT.status, sLT.roh).toBe(200);
    expect(sLT.art).toBe("planung");
    const sMA = await anfrage(hAend, "/api/planaenderungen/status", { methode: "GET", token: tok.MA });
    expect(sMA.status, sMA.roh).toBe(200);
    expect(sMA.art).toBe("eigene");

    const liste = await anfrage(hAend, "/api/planaenderungen", { token: tok.LT, rumpf: { zeitraum: ZR } });
    expect(liste.status, liste.roh).toBe(200);
    expect(typeof liste.stand).toBe("string");

    const alt = await anfrage(hAend, "/api/planaenderungen/gesehen", {
      token: tok.LT,
      rumpf: { zeitraum: ZR, stand: "0".repeat(32) },
    });
    expect(alt.status).toBe(409);

    const ok = await anfrage(hAend, "/api/planaenderungen/gesehen", {
      token: tok.LT,
      rumpf: { zeitraum: ZR, stand: liste.stand },
    });
    expect(ok.status, ok.roh).toBe(200);
    expect(ok.ok).toBe(true);
  });
});
