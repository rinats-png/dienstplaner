/* ==========================================================================
   F10-F18 & Governance — Gemini-Dispatcher-Verdrahtung, S1-Spezifikationen
   (54-F13, 54-F16, 54-F17, 54-F18), Gate, BR-Pause, Notschalter, RBAC & Batch
   ========================================================================== */
import { describe, it, expect, vi, beforeAll, afterAll, afterEach } from "vitest";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { randomBytes } from "node:crypto";
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import {
  F13_SPEZIFIKATION,
  F16_SPEZIFIKATION,
  F17_SPEZIFIKATION,
  F18_SPEZIFIKATION,
  S1_SPEZIFIKATIONEN_F13_F18,
  begutachten,
} from "../server/lib/intelligence/funktionen/gutachten.mjs";
import { leitstandMitDispatcher } from "../server/lib/intelligence/funktionen/leitstand-fakten.mjs";
import { personalansatzMitDispatcher } from "../server/lib/intelligence/funktionen/personalansatz-fakten.mjs";
import {
  erzeugeBatchLauf,
  erzeugeBatchDispatcherAdapter,
} from "../server/lib/intelligence/funktionen/batch-lauf.mjs";
import { erzeugeBatchNachtlauf } from "../server/lib/intelligence/funktionen/batch-nachtlauf.mjs";
import { erzeugeGeminiFunktionsDispatcher } from "../server/lib/intelligence/transport/gemini-dispatcher.mjs";
import { GEMINI_FUNKTIONS_KATALOG_19, GEMINI_ENV_NAMEN } from "../server/lib/intelligence/transport/gemini-status.mjs";
import { erzeugeSchluesselbund, SCHLUESSEL_NAMEN } from "../server/lib/intelligence/gateway/schluessel.mjs";
import { STARTSTUFE } from "../server/lib/intelligence/gateway/router.mjs";
import { funktionEintrag } from "../server/lib/intelligence/positivliste.mjs";
import { GutachtenText } from "../src/ansichten/intelligence/Gutachten.jsx";
import { Aenderungsuebersicht } from "../src/ansichten/intelligence/Aenderungsuebersicht.jsx";

vi.setConfig({ testTimeout: 30000 });

const WIRT = "127.0.0.1:3000";
const AM = "2026-12-01T08:00:00.000Z";
const HEUTE = "2026-11-16";
const TAG = "2099-03-04";
const ZR = { von: "2099-03-01", bis: "2099-03-31" };
const YM = "2099-03";
const BUND_ENV = {
  [SCHLUESSEL_NAMEN.alias]: randomBytes(32).toString("hex"),
  [SCHLUESSEL_NAMEN.mac]: randomBytes(32).toString("hex"),
};

const kiAn = (fnIds, extra = {}) => ({
  betrieb: { an: true, am: AM },
  betriebsratFrage: { antwort: "nein", am: AM, vonRolle: "leitung" },
  funktionen: Object.fromEntries(fnIds.map((f) => [f, { an: true, am: AM }])),
  ...extra,
});

const person = (id, rolle = "mitarbeiter") => ({
  id,
  vorname: `Vor${id}`,
  nachname: `Nach${id}`,
  rolle,
  bereich: "e1",
  wochenstunden: 35,
  imSchichtdienst: rolle === "mitarbeiter",
  qualifikationen: [],
  zugehoerigkeit: [{ ab: "2020-01-01", einheitId: "e1" }],
});

const md = (n) => ({ mo_do: n, fr: n, sa: n, so: n });
const betrieb = (id, einstellungen, extra = {}) => ({
  id,
  name: `Betrieb ${id}`,
  bundesland: "HB",
  einheiten: [{ id: "e1", name: "Station Eins", bedarf: { F: md(2) } }],
  dienstarten: [
    { id: "F", kurz: "F", name: "Frueh", start: "06:00", ende: "14:00", pause: 0, mindest: md(2) },
  ],
  qualifikationen: [],
  personen: [
    person("lt", "leitung"),
    person("pl", "planer"),
    person("br", "betriebsrat"),
    person("sv", "subplaner"),
    person("m1", "mitarbeiter"),
    person("m2", "mitarbeiter"),
    person("m3", "mitarbeiter"),
    person("m4", "mitarbeiter"),
    person("m5", "mitarbeiter"),
  ],
  zyklus: { tage: ["F"] },
  anker: HEUTE,
  abweichungen: { [`m1|${TAG}`]: "F", [`m2|${TAG}`]: "F" },
  abwesenheiten: [],
  anfragen: [{ id: "a1", personId: "m1", typ: "tausch", status: "offen", von: HEUTE }],
  nachrichten: [],
  einstellungen: { ruhezeit: 11, maxFolge: 6, ...einstellungen },
  ...extra,
});

const fertigAntwort = (text, extraKz = {}) => ({
  ok: true,
  modus: "gemini_gateway",
  ergebnis: {
    status: "fertig",
    auftragId: "synth00001",
    ergebnis: { text },
    kennzeichnung: { kiGestuetzt: true, entwurf: true, veroeffentlicht: false, geprueft: true, ...extraKz },
  },
});

const fakeDispatcher = ({ bereit = true, ausfuehren } = {}) => ({
  status: vi.fn(() => ({ bereit })),
  ausfuehren: vi.fn(ausfuehren || (async () => fertigAntwort("Synthetischer Entwurfstext."))),
});

describe("S1-Spezifikationen für 54-F13, 54-F16, 54-F17 und 54-F18", () => {
  it("sind tief eingefroren und stimmen mit STARTSTUFE, Katalog und Positivliste überein", () => {
    expect(Object.isFrozen(S1_SPEZIFIKATIONEN_F13_F18)).toBe(true);
    const liste = [
      ["54-F13", F13_SPEZIFIKATION],
      ["54-F16", F16_SPEZIFIKATION],
      ["54-F17", F17_SPEZIFIKATION],
      ["54-F18", F18_SPEZIFIKATION],
    ];
    for (const [id, spec] of liste) {
      const code = id.slice(3);
      const kat = GEMINI_FUNKTIONS_KATALOG_19.find((e) => e.id === id);
      const pos = funktionEintrag(code);
      expect(Object.isFrozen(spec), id).toBe(true);
      expect(spec.id, id).toBe(id);
      expect(spec.code, id).toBe(code);
      expect(spec.stufe, id).toBe(STARTSTUFE[code]);
      expect(spec.modell, id).toBe(kat.modell);
      expect(spec.modus, id).toBe("deterministisch_plus_llm");
      expect(spec.rollen, id).toEqual([...pos.rollen]);
      expect(spec.personenbezug, id).toBe(pos.personenbezug);
      expect(spec.fremdtext, id).toBe(pos.fremdtext);
      expect(spec.felder, id).toEqual([...pos.felder]);
      expect(spec.pflichtKennzeichnung, id).toEqual({ kiGestuetzt: true, entwurf: true, veroeffentlicht: false });
      expect(Array.isArray(spec.schutzregeln) && spec.schutzregeln.length > 0, id).toBe(true);
      expect(S1_SPEZIFIKATIONEN_F13_F18[code], id).toBe(spec);
    }
    expect(F13_SPEZIFIKATION.rechtlichGeprueft).toBe(false);
    expect(F18_SPEZIFIKATION.rechtlichGeprueft).toBe(false);
  });
});

describe("F18 & F15 HTTP-Verdrahtung: Gate, BR-Pause, Notschalter und RBAC", () => {
  let wurzel, laden, daten, gutachtenMod, aenderungenMod, B, kontoSchreiben, ablageSchluessel, schutz, standMod;
  let gutGrenze, aenGrenze;
  let seq = 0;
  const T = {};

  const reqSenden = async (handler, pfad, { methode = "POST", rumpf, token } = {}) => {
    seq += 1;
    const headers = {
      host: WIRT,
      origin: `http://${WIRT}`,
      "x-forwarded-for": `10.77.${Math.floor(seq / 250)}.${seq % 250}`,
    };
    if (methode !== "GET") headers["content-type"] = "application/json";
    if (token) headers.authorization = `Bearer ${token}`;
    const res = await handler(new Request(`http://${WIRT}${pfad}`, {
      method: methode,
      headers,
      ...(methode === "GET" ? {} : { body: JSON.stringify(rumpf ?? {}) }),
    }), {});
    const text = await res.text();
    let json = {};
    try { json = JSON.parse(text); } catch { /* leer */ }
    return { status: res.status, json, text };
  };

  async function sitzung(code, rolle, personId, mandantId, raum) {
    await kontoSchreiben(laden(), ablageSchluessel(code), {
      name: `${rolle} ${personId}`,
      bestand: raum,
      rolle,
      person: personId,
      betrieb: 0,
      mandantId,
      angelegt: "2026-01-01T00:00:00.000Z",
    });
    const r = await reqSenden(daten, "/api/anmelden", { rumpf: { zugangscode: code } });
    expect(r.json.token, JSON.stringify(r)).toBeTruthy();
    return r.json.token;
  }

  const schreiben = (raum, m) => B.bestandSchreiben(laden(), raum, { version: 9, mandanten: [m] }, { durch: "Test" });

  beforeAll(async () => {
    wurzel = await mkdtemp(path.join(tmpdir(), "centric-f10-f18-wiring-"));
    process.env.CENTRIC_DATEN = wurzel;
    process.env.CENTRIC_ABLAGE = "dateien";
    process.env.CENTRIC_PFEFFER = "pfeffer-nur-fuer-pruefung-0123456789";
    const { getStore } = await import("../server/lib/ablage.mjs");
    laden = () => getStore({ name: "centric", consistency: "strong" });
    schutz = await import("../server/lib/schutz.mjs");
    gutGrenze = { ...schutz.GRENZEN.gutachten };
    aenGrenze = { ...schutz.GRENZEN.planaenderungen };
    schutz.GRENZEN.gutachten = { ...gutGrenze, versuche: 10000 };
    schutz.GRENZEN.planaenderungen = { ...aenGrenze, versuche: 10000 };
    daten = (await import("../server/funktionen/daten.mjs")).default;
    gutachtenMod = await import("../server/funktionen/gutachten.mjs");
    aenderungenMod = await import("../server/funktionen/planaenderungen.mjs");
    B = await import("../server/lib/bestand.mjs");
    ({ kontoSchreiben } = await import("../server/lib/konten.mjs"));
    ({ ablageSchluessel } = await import("../server/lib/codes.mjs"));
    standMod = await import("../server/lib/aenderungsstand.mjs");

    await schreiben("r-ok", betrieb("m-ok", { kiSteuerung: kiAn(["F15", "F18"]) }));
    await schreiben("r-pause", betrieb("m-pause", {
      kiSteuerung: kiAn(["F15", "F18"], { pause: { aktiv: true, nr: 1, am: AM, vonRolle: "betriebsrat" } }),
    }));
    await schreiben("r-mid", betrieb("m-mid", { kiSteuerung: kiAn(["F15", "F18"]) }));

    const vorStand = {
      version: "aenderungen-0.1",
      von: ZR.von,
      bis: ZR.bis,
      personen: ["m1", "m2"],
      dienste: { F: { kurz: "F", beginn: "06:00", ende: "14:00" } },
      zellen: {
        m1: Array.from({ length: 31 }, () => ""),
        m2: Array.from({ length: 31 }, () => "F"),
      },
    };
    const eigenVorStand = {
      ...vorStand,
      personen: ["m1"],
      zellen: { m1: Array.from({ length: 31 }, () => "") },
    };
    expect(await standMod.standSchreiben(laden(), { raum: "r-ok", person: "lt", betrieb: "m-ok", art: "voll" }, vorStand)).toBe(true);
    expect(await standMod.standSchreiben(laden(), { raum: "r-ok", person: "m1", betrieb: "m-ok", art: "eigen" }, eigenVorStand)).toBe(true);
    expect(await standMod.standSchreiben(laden(), { raum: "r-mid", person: "lt", betrieb: "m-mid", art: "voll" }, vorStand)).toBe(true);

    T.lt = await sitzung("FWIR-LT00-0001", "leitung", "lt", "m-ok", "r-ok");
    T.pl = await sitzung("FWIR-PL00-0002", "planer", "pl", "m-ok", "r-ok");
    T.br = await sitzung("FWIR-BR00-0003", "betriebsrat", "br", "m-ok", "r-ok");
    T.sv = await sitzung("FWIR-SV00-0004", "subplaner", "sv", "m-ok", "r-ok");
    T.ma = await sitzung("FWIR-MA00-0005", "mitarbeiter", "m1", "m-ok", "r-ok");
    T.ltPause = await sitzung("FWIR-LP00-0006", "leitung", "lt", "m-pause", "r-pause");
    T.ltMid = await sitzung("FWIR-LM00-0007", "leitung", "lt", "m-mid", "r-mid");
  });

  afterEach(() => {
    delete process.env.CENTRIC_KI_NOTSCHALTER;
  });

  afterAll(async () => {
    if (schutz && gutGrenze) schutz.GRENZEN.gutachten = gutGrenze;
    if (schutz && aenGrenze) schutz.GRENZEN.planaenderungen = aenGrenze;
    delete process.env.CENTRIC_KI_NOTSCHALTER;
    delete process.env.CENTRIC_DATEN;
    delete process.env.CENTRIC_ABLAGE;
    delete process.env.CENTRIC_PFEFFER;
    if (wurzel) await rm(wurzel, { recursive: true, force: true }).catch(() => {});
  });

  it("F18: Gate geschlossen liefert unveränderten deterministischen Kern mit 0 Dispatcher-Aufrufen", async () => {
    const d = fakeDispatcher({ bereit: false });
    const r = await reqSenden((req) => gutachtenMod.gutachtenBehandeln(req, true, { dispatcher: d }), "/api/gutachten", {
      token: T.lt,
      rumpf: { ym: YM },
    });
    expect(r.status).toBe(200);
    expect(r.json.quelle).toBe("berechnet");
    expect(r.json.zusammenfassung).toBeUndefined();
    expect(d.ausfuehren).not.toHaveBeenCalled();
  });

  it("F18: Gate offen liefert geprüften KI-Entwurf; fehlende Kennzeichnung fällt fail-closed zurück", async () => {
    const dOk = fakeDispatcher({ bereit: true, ausfuehren: async () => fertigAntwort("<b>Gutachten</b>") });
    const r = await reqSenden((req) => gutachtenMod.gutachtenBehandeln(req, true, { dispatcher: dOk }), "/api/gutachten", {
      token: T.lt,
      rumpf: { ym: YM },
    });
    expect(r.status).toBe(200);
    expect(dOk.ausfuehren).toHaveBeenCalledTimes(1);
    expect(dOk.ausfuehren.mock.calls[0][0].funktion).toBe("F18");
    expect(r.json.zusammenfassung).toEqual({
      verfuegbar: true,
      quelle: "gemini",
      text: "<b>Gutachten</b>",
      kennzeichnung: { kiGestuetzt: true, entwurf: true, veroeffentlicht: false, geprueft: true },
    });
    const html = renderToStaticMarkup(h(GutachtenText, { ergebnis: r.json }));
    expect(html).toContain("KI-Entwurf (nicht veröffentlicht)");
    expect(html).toContain("&lt;b&gt;Gutachten&lt;/b&gt;");

    const dBad = fakeDispatcher({
      bereit: true,
      ausfuehren: async () => fertigAntwort("Darf nicht erscheinen", { veroeffentlicht: true }),
    });
    const rBad = await reqSenden((req) => gutachtenMod.gutachtenBehandeln(req, true, { dispatcher: dBad }), "/api/gutachten", {
      token: T.pl,
      rumpf: { ym: YM },
    });
    expect(rBad.status).toBe(200);
    expect(rBad.json.zusammenfassung).toBeUndefined();
  });

  it("F18: BR-Pause, Notschalter und RBAC blockieren strikt mit 0 Dispatcher-Aufrufen", async () => {
    const d = fakeDispatcher({ bereit: true });
    expect((await reqSenden((req) => gutachtenMod.gutachtenBehandeln(req, true, { dispatcher: d }), "/api/gutachten", {
      token: T.ltPause,
      rumpf: { ym: YM },
    })).status).toBe(404);

    process.env.CENTRIC_KI_NOTSCHALTER = "true";
    expect((await reqSenden((req) => gutachtenMod.gutachtenBehandeln(req, true, { dispatcher: d }), "/api/gutachten", {
      token: T.lt,
      rumpf: { ym: YM },
    })).status).toBe(404);
    delete process.env.CENTRIC_KI_NOTSCHALTER;

    for (const tok of [T.br, T.sv, T.ma]) {
      expect((await reqSenden((req) => gutachtenMod.gutachtenBehandeln(req, true, { dispatcher: d }), "/api/gutachten", {
        token: tok,
        rumpf: { ym: YM },
      })).status).toBe(403);
    }
    expect((await reqSenden((req) => gutachtenMod.gutachtenBehandeln(req, true, { dispatcher: d }), "/api/gutachten", {
      rumpf: { ym: YM },
    })).status).toBe(401);
    expect(d.ausfuehren).not.toHaveBeenCalled();
  });

  it("F18: begutachten blockiert Fremd-/Demo-Sitzung für den Dispatcher", async () => {
    const d = fakeDispatcher({ bereit: true });
    const r = await begutachten({
      sitzung: { rolle: "leitung", person: "lt", bestand: "r-ok", betrieb: 0, demo: true },
      anfrage: { ym: YM },
      heute: HEUTE,
      ladeBestand: async () => ({ version: 9, mandanten: [betrieb("m-ok", { kiSteuerung: kiAn(["F18"]) })] }),
      freigegeben: true,
      dispatcher: d,
    });
    expect(r.zusammenfassung).toBeUndefined();
    expect(d.ausfuehren).not.toHaveBeenCalled();
  });

  it("F15: Gate aus vs. an, Beschäftigte ohne KI, BR-Pause und Notschalter", async () => {
    const dAus = fakeDispatcher({ bereit: false });
    const rAus = await reqSenden((req) => aenderungenMod.planaenderungenBehandeln(req, true, { dispatcher: dAus }), "/api/planaenderungen", {
      token: T.lt,
      rumpf: { zeitraum: ZR },
    });
    expect(rAus.status).toBe(200);
    expect(rAus.json.zusammenfassung.verfuegbar).toBe(false);
    expect(dAus.ausfuehren).not.toHaveBeenCalled();

    const dAn = fakeDispatcher({ bereit: true, ausfuehren: async () => fertigAntwort("1 Änderung erkannt.") });
    const rAn = await reqSenden((req) => aenderungenMod.planaenderungenBehandeln(req, true, { dispatcher: dAn }), "/api/planaenderungen", {
      token: T.lt,
      rumpf: { zeitraum: ZR },
    });
    expect(rAn.status).toBe(200);
    expect(rAn.json.zusammenfassung).toEqual({
      verfuegbar: true,
      quelle: "gemini",
      text: "1 Änderung erkannt.",
      kennzeichnung: { kiGestuetzt: true, entwurf: true, veroeffentlicht: false, geprueft: true },
    });
    const html = renderToStaticMarkup(h(Aenderungsuebersicht, { rolle: "leitung", uebersicht: rAn.json }));
    expect(html).toContain("Sprachvorschlag (Entwurf, nicht veröffentlicht)");
    expect(html).toContain("1 Änderung erkannt.");

    const dMa = fakeDispatcher({ bereit: true });
    const rMa = await reqSenden((req) => aenderungenMod.planaenderungenBehandeln(req, true, { dispatcher: dMa }), "/api/planaenderungen", {
      token: T.ma,
      rumpf: { zeitraum: ZR },
    });
    expect(rMa.status).toBe(200);
    expect(dMa.ausfuehren).not.toHaveBeenCalled();

    const dPause = fakeDispatcher({ bereit: true });
    expect((await reqSenden((req) => aenderungenMod.planaenderungenBehandeln(req, true, { dispatcher: dPause }), "/api/planaenderungen", {
      token: T.ltPause,
      rumpf: { zeitraum: ZR },
    })).status).toBe(404);
    process.env.CENTRIC_KI_NOTSCHALTER = "true";
    expect((await reqSenden((req) => aenderungenMod.planaenderungenBehandeln(req, true, { dispatcher: dPause }), "/api/planaenderungen", {
      token: T.lt,
      rumpf: { zeitraum: ZR },
    })).status).toBe(404);
    delete process.env.CENTRIC_KI_NOTSCHALTER;
    expect(dPause.ausfuehren).not.toHaveBeenCalled();
  });

  it("F18 & F15: Notschalter während laufendem KI-Aufruf bricht fail-closed mit 404 ab", async () => {
    const dGut = fakeDispatcher({
      bereit: true,
      ausfuehren: async () => {
        process.env.CENTRIC_KI_NOTSCHALTER = "true";
        return fertigAntwort("Darf nicht ausgeliefert werden.");
      },
    });
    const rGut = await reqSenden((req) => gutachtenMod.gutachtenBehandeln(req, true, { dispatcher: dGut }), "/api/gutachten", {
      token: T.ltMid,
      rumpf: { ym: YM },
    });
    expect(rGut.status).toBe(404);
    delete process.env.CENTRIC_KI_NOTSCHALTER;

    const dAen = fakeDispatcher({
      bereit: true,
      ausfuehren: async () => {
        process.env.CENTRIC_KI_NOTSCHALTER = "true";
        return fertigAntwort("Darf nicht ausgeliefert werden.");
      },
    });
    const rAen = await reqSenden((req) => aenderungenMod.planaenderungenBehandeln(req, true, { dispatcher: dAen }), "/api/planaenderungen", {
      token: T.ltMid,
      rumpf: { zeitraum: ZR },
    });
    expect(rAen.status).toBe(404);
  });
});

describe("F4/F10/F11/F12/F14 Dispatcher-Brücken (fail-closed)", () => {
  const m = betrieb("m1", {});
  const zr = { von: HEUTE, bis: "2026-11-22" };

  it("F10/F14: ohne Tarif oder bei geschlossenem Gate 0 Aufrufe; Gegenrechnung blockiert Halluzinationen & Sperrwörter", async () => {
    const d = fakeDispatcher({ bereit: true, ausfuehren: async () => fertigAntwort("Deckungsgrad 0.") });
    const ohneTarif = await personalansatzMitDispatcher({ dispatcher: d, funktion: "F10", sicht: m, zeitraum: zr, heute: HEUTE, imTarif: false });
    expect(ohneTarif.ok).toBe(true);
    expect(ohneTarif.zusammenfassung).toBeNull();
    expect(d.ausfuehren).not.toHaveBeenCalled();

    const dAus = fakeDispatcher({ bereit: false });
    const geschlossen = await personalansatzMitDispatcher({ dispatcher: dAus, funktion: "F14", sicht: m, zeitraum: zr, heute: HEUTE, parameter: { personalansatz: 1 }, imTarif: true });
    expect(geschlossen.ok).toBe(true);
    expect(geschlossen.zusammenfassung).toBeNull();
    expect(dAus.ausfuehren).not.toHaveBeenCalled();

    const dBadNum = fakeDispatcher({ bereit: true, ausfuehren: async () => fertigAntwort("Deckungsgrad liegt bei 999.") });
    const badNum = await personalansatzMitDispatcher({ dispatcher: dBadNum, funktion: "F10", sicht: m, zeitraum: zr, heute: HEUTE, imTarif: true });
    expect(badNum.zusammenfassung).toBeNull();

    const dSperr = fakeDispatcher({ bereit: true, ausfuehren: async () => fertigAntwort("Personal abbauen hilft.") });
    const sperr = await personalansatzMitDispatcher({ dispatcher: dSperr, funktion: "F10", sicht: m, zeitraum: zr, heute: HEUTE, imTarif: true });
    expect(sperr.zusammenfassung).toBeNull();

    const dOk = fakeDispatcher({ bereit: true, ausfuehren: async () => fertigAntwort("Aktuell ohne Zusatzwerte.") });
    const ok = await personalansatzMitDispatcher({ dispatcher: dOk, funktion: "F10", sicht: m, zeitraum: zr, heute: HEUTE, imTarif: true });
    expect(ok.zusammenfassung).toEqual({
      verfuegbar: true,
      quelle: "gemini",
      text: "Aktuell ohne Zusatzwerte.",
      kennzeichnung: { kiGestuetzt: true, entwurf: true, veroeffentlicht: false, geprueft: true },
    });
  });

  it("F4/F11/F12: kein Ereignis → 0 Aufrufe; Gate geschlossen → 0 Aufrufe; Gate offen → geprüfter Entwurf", async () => {
    const ruhig = betrieb("m-ruhig", {}, { dienstarten: [], anfragen: [] });
    const d = fakeDispatcher({ bereit: true, ausfuehren: async () => fertigAntwort("Lagehinweis.") });
    const leer = await leitstandMitDispatcher({ dispatcher: d, funktion: "F11", sicht: ruhig, zeitraum: zr, heute: HEUTE });
    expect(leer.ok).toBe(true);
    expect(leer.zusammenfassung).toBeNull();
    expect(d.ausfuehren).not.toHaveBeenCalled();

    const dAus = fakeDispatcher({ bereit: false });
    const zu = await leitstandMitDispatcher({ dispatcher: dAus, funktion: "F4", sicht: m, zeitraum: zr, heute: HEUTE });
    expect(zu.ok).toBe(true);
    expect(zu.zusammenfassung).toBeNull();
    expect(dAus.ausfuehren).not.toHaveBeenCalled();

    const ok = await leitstandMitDispatcher({ dispatcher: d, funktion: "F12", sicht: m, zeitraum: { von: "2026-11-01", bis: "2026-11-30" }, heute: HEUTE });
    expect(ok.ok).toBe(true);
    expect(ok.zusammenfassung).toEqual({
      verfuegbar: true,
      quelle: "gemini",
      text: "Lagehinweis.",
      kennzeichnung: { kiGestuetzt: true, entwurf: true, veroeffentlicht: false, geprueft: true },
    });
  });
});

describe("Batch-Lauf & Nachtlauf mit echtem Gemini-Dispatcher & Budgetabbruch", () => {
  const limitsOk = () => ({
    konfig: () => ({ tagesCredits: 1000 }),
    stand: () => ({ credits: { verbraucht: 0, rest: 100 }, tagesRest: 100, budget: { restMikroEuro: 8_000_000 } }),
    gesamtStand: () => ({ creditsTag: 0 }),
  });

  it("echter erzeugeGeminiFunktionsDispatcher mit geschlossenem Gate bricht fail-closed mit 0 Netzaufrufen ab", async () => {
    const fetchFn = vi.fn();
    const dispatcher = erzeugeGeminiFunktionsDispatcher({
      env: { [GEMINI_ENV_NAMEN.liveSchalter]: "aus" },
      ladeBestand: async () => ({ version: 9, mandanten: [] }),
      schluesselbund: erzeugeSchluesselbund({ env: BUND_ENV }),
      audit: { pflicht: async () => true, melden: async () => true },
      versionen: { engine: "1.0", regelstand: "1.0", tarifstand: "2026-12" },
      tarifFuer: () => "intelligence",
      fetchFn,
    });
    const batch = erzeugeBatchLauf({
      dispatcher,
      limits: limitsOk(),
      schalter: { prozess: () => "an", laufzeit: () => "an" },
      funktionenFreigegeben: ["F11"],
      kostenMaxJeStufe: () => 0,
    });
    const s = { rolle: "leitung", person: "lt", bestand: "r-ok", betrieb: 0 };
    const start = await batch.starten(s, {
      schluessel: "gemini-batch-01",
      eintraege: [
        { funktion: "F11", eingabe: { zeitraum: { von: HEUTE, bis: "2026-11-22" } } },
        { funktion: "F11", eingabe: { zeitraum: { von: "2026-11-23", bis: "2026-11-29" } } },
      ],
    });
    const ende = await batch.warten(s, start.id);
    expect(ende.status).toBe("ausgeschaltet");
    expect(ende.grund).toBe("KI_AUS");
    expect(batch.ergebnis(s, start.id).eintraege.map((e) => e.status)).toEqual(["nicht_verfuegbar", "nicht_ausgefuehrt"]);
    expect(fetchFn).not.toHaveBeenCalled();
  });

  it("Budgetabbruch (KI_KONTINGENT) im Dispatcher-Adapter stoppt restliche Einträge und im Nachtlauf nur den betroffenen Betrieb", async () => {
    const adapter = erzeugeBatchDispatcherAdapter({
      status: () => ({ bereit: true }),
      ausfuehren: async () => ({ ok: false, modus: "fehler", grund: "KI_KONTINGENT", ergebnis: null }),
    });
    expect(await adapter.ausfuehren({}, { funktion: "F11" })).toEqual({ status: "rueckfall", rueckfall: { code: "KI_KONTINGENT" } });

    const calls = [];
    const disp = {
      status: () => ({ bereit: true }),
      ausfuehren: async ({ funktion, sitzung }) => {
        calls.push(`${sitzung.bestand}:${funktion}`);
        if (sitzung.bestand === "raum-a") return { ok: false, modus: "fehler", grund: "KI_KONTINGENT", ergebnis: null };
        return fertigAntwort("Kurzbericht.");
      },
    };
    const buch = new Map();
    const erg = new Map();
    const nacht = erzeugeBatchNachtlauf({
      dispatcher: disp,
      limits: limitsOk(),
      schalter: { prozess: () => "an", laufzeit: () => "an" },
      prozessSchalter: "an",
      funktionenFreigegeben: ["F4", "F11", "F12"],
      kostenMaxJeStufe: () => 0,
      hauptbuch: { lesen: (k) => buch.get(k) || null, schreiben: (k, v) => { buch.set(k, v); } },
      ablage: { speichern: (k, v) => { erg.set(k, v); } },
    });
    const mA = betrieb("mA", { kiSteuerung: kiAn(["F4", "F11", "F12"]) });
    const mB = betrieb("mB", { kiSteuerung: kiAn(["F4", "F11", "F12"]) });
    const bericht = await nacht.laufen({
      heute: HEUTE,
      betriebe: () => [
        { bestand: "raum-a", betrieb: 0, mandant: mA, sicht: mA },
        { bestand: "raum-b", betrieb: 0, mandant: mB, sicht: mB },
      ],
    });
    expect(bericht.abbruch).toBeNull();
    expect(calls.filter((x) => x.startsWith("raum-a:"))).toHaveLength(1);
    expect(calls.filter((x) => x.startsWith("raum-b:")).length).toBeGreaterThanOrEqual(1);
    expect(bericht.fertig).toBeGreaterThanOrEqual(1);
  });
});
