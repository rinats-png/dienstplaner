/* ==========================================================================
   W07 Planung, Ausfall, Urlaub und Konflikte — Integrations- und Regressionstests

   zeit-ok: Plantage liegen fest in den Jahren 2026 / 2099; Sitzungen und Dateiablage
   arbeiten wie im Produktivbetrieb in einem temporären Verzeichnis.

   Abgedeckt:
   - 24.03: Teilurlaub (§§ 3–6 BUrlG), SBV-Zusatzurlaub (§ 208 SGB IX), UI-Anzeige & Rollenschutz
   - PB-38: Demo-403-Schutz in AenderungenKarte, Server-403 für Demo, 409 bei veraltetem stand
   - 21.03: Demo-403-Schutz in AusfallKarte, Server-403 für Demo, Kandidatensuche ohne Abwesenheits-Leak
   - 76:    ETag als numerischer String im GET-/api/bestand-JSON-Body & optimistischer 409-Konfliktschutz
   - 17.02: ArbZG-Ruhezeit (<11 h) & harte § 13 JArbSchG-Sperre (<12 h, E7.2, ohne Doppelbefund <11 h)
   ========================================================================== */
import { describe, it, expect, beforeAll, afterAll, afterEach, vi } from "vitest";
import React, { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";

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

import { urlaubsBerechnung, SBV_FELD, VORURLAUB_FELD, JAHRESANSPRUCH_FELD } from "../server/lib/urlaubsanspruch.mjs";
import { UrlaubsanspruchKarte } from "../src/ansichten/urlaubsanspruch.jsx";
import { AenderungenKarte, istDemoAenderungen, aenderungenAbfragen } from "../src/ansichten/intelligence/Aenderungsuebersicht.jsx";
import { AusfallKarte, istDemoAusfall } from "../src/ansichten/intelligence/AusfallVorschlag.jsx";
import { ausfallVorschlag } from "../server/lib/intelligence/funktionen/ausfallvorschlag.mjs";
import { offenePersonenAm } from "../server/lib/klaerung.mjs";
import { demobestand, pruefen } from "../src/lib/fachlogik.js";
import { jugendfreizeitSetzen } from "../server/lib/jarbschg13.mjs";
import { betrieb as kiBetrieb, bestand as kiBestand, S as kiS } from "./intelligence-gateway-fixture.mjs";

const WIRT = "127.0.0.1:3000";
const AM = "2026-12-01T08:00:00.000Z";
const TAG = "2099-03-04";
const ZR = { von: "2099-03-01", bis: "2099-03-31" };
let wurzel, laden, daten, ausfallBehandeln, aenderungenBehandeln, kontoSchreiben, ablageSchluessel, B, nr = 0;

const anfrage = async (handler, pfad, { methode = "POST", rumpf, token } = {}) => {
  nr += 1;
  const kopf = {
    host: WIRT,
    origin: `http://${WIRT}`,
    "x-forwarded-for": `10.47.${Math.floor(nr / 250)}.${nr % 250}`,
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

const personEintrag = (id, rolle, extra = {}) => ({
  id,
  vorname: `V${id}`,
  nachname: `N${id}`,
  rolle,
  bereich: "ALLE",
  status: "aktiv",
  qualifikationen: [],
  zugehoerigkeit: [{ ab: "2020-01-01", einheitId: "e1" }],
  ...extra,
});

const raumBestand = () => ({
  version: 9,
  stand: 1,
  session: null,
  mandanten: [{
    id: "m-w07",
    name: "W07 Synthetik GmbH",
    status: "aktiv",
    tarif: "pro",
    einheiten: [{ id: "e1", name: "Schicht 1" }],
    standorte: [],
    dienstarten: [{ id: "F", name: "Früh", kurz: "F", start: "06:00", ende: "14:00", pause: 30, mindest: { mo_do: 1, fr: 1, sa: 0, so: 0 } }],
    personen: [
      personEintrag("l1", "leitung"),
      personEintrag("p1", "planer"),
      personEintrag("m1", "mitarbeiter"),
    ],
    einstellungen: {
      kiSteuerung: {
        betrieb: { an: true, am: AM },
        funktionen: { F3: { an: true, am: AM }, F15: { an: true, am: AM } },
        betriebsratFrage: { antwort: "nein", am: AM, vonRolle: "leitung" },
      },
    },
    abweichungen: { [`m1|${TAG}`]: "F" },
    anfragen: [],
    notrufe: [],
    nachrichten: [],
    dienstbuch: [],
    abwesenheiten: [],
  }],
});

async function erzeugeSitzung(code, { raum, rolle, person, mandantId, demo = false }) {
  await kontoSchreiben(laden(), ablageSchluessel(code), {
    name: `W07 ${rolle}`,
    bestand: raum,
    rolle,
    person,
    betrieb: 0,
    mandantId,
    demo,
    angelegt: "2026-01-01T00:00:00.000Z",
  });
  const a = await anfrage(daten, "/api/anmelden", { rumpf: { zugangscode: code } });
  expect(a.status, a.roh).toBe(200);
  expect(a.token).toBeTruthy();
  return a.token;
}

beforeAll(async () => {
  wurzel = await mkdtemp(path.join(tmpdir(), "centric-w07-live-"));
  Object.assign(process.env, {
    CENTRIC_DATEN: wurzel,
    CENTRIC_ABLAGE: "dateien",
    CENTRIC_PFEFFER: "pfeffer-nur-fuer-w07-tests-0123456789",
    CENTRIC_ADMIN: "w07-admin-0123456789abcdef",
  });
  const { getStore } = await import("../server/lib/ablage.mjs");
  laden = () => getStore({ name: "centric", consistency: "strong" });
  const schutz = await import("../server/lib/schutz.mjs");
  for (const art of Object.keys(schutz.GRENZEN)) {
    schutz.GRENZEN[art] = { ...schutz.GRENZEN[art], versuche: 100000 };
  }
  daten = (await import("../server/funktionen/daten.mjs")).default;
  ausfallBehandeln = (await import("../server/funktionen/ausfallvorschlag.mjs")).ausfallvorschlagBehandeln;
  aenderungenBehandeln = (await import("../server/funktionen/planaenderungen.mjs")).planaenderungenBehandeln;
  ({ kontoSchreiben } = await import("../server/lib/konten.mjs"));
  ({ ablageSchluessel } = await import("../server/lib/codes.mjs"));
  B = await import("../server/lib/bestand.mjs");
  await B.bestandSchreiben(laden(), "w07raum", raumBestand(), { durch: "W07Test" });
});

afterEach(() => {
  DEMO_STATE.demo = false;
  delete process.env.CENTRIC_JARBSCHG13_HINWEIS;
  jugendfreizeitSetzen(undefined);
});

afterAll(async () => {
  await rm(wurzel, { recursive: true, force: true });
});

describe("24.03 Teilurlaub, Vorurlaub (§ 6 BUrlG) & SBV-Zusatzurlaub (§ 208 SGB IX)", () => {
  it("berechnet Teilurlaub bei Eintritt zum 01.07. mit SBV-Zusatzurlaub und offenem Mehrurlaub korrekt", () => {
    const r = urlaubsBerechnung({
      jahr: 2026,
      eintritt: "2026-07-01",
      arbeitstage: 5,
      referenz: 30,
      sbv: { ab: "2020-01-01" },
      vorurlaub: null,
      mehrurlaub: null,
    });
    expect(r.fehlt).toBeNull();
    expect(r.voll).toBe(false);
    expect(r.monate).toBe(6);
    expect(r.mindest).toBe(10);
    expect(r.zusatz).toBe(3); // 5 × 6/12 = 2,5 -> aufgerundet 3 (§ 208 Abs. 2 SGB IX)
    expect(r.gesetzlich).toBe(13);
    expect(r.mehr).toBeNull();
    expect(r.gesamt).toBeNull();
    expect(r.hinweise.join(" ")).toContain("Mehrurlaub offen");
    expect(r.hinweise.join(" ")).toContain("Gleichgestellte erhalten keinen Zusatzurlaub");
  });

  it("rendert UrlaubsanspruchKarte nur für Leitung/Kunde mit BUrlG- und § 208 SGB IX-Hinweisen", () => {
    const m = {
      id: "m-u",
      einstellungen: { urlaubsanspruch: 30 },
      einheiten: [{ id: "e1", name: "E1" }],
    };
    const p = {
      id: "p-u",
      vorname: "Lea",
      nachname: "Test",
      eintritt: "2026-07-01",
      urlaubsanspruch: 30,
      [SBV_FELD]: { ab: "2020-01-01" },
      [VORURLAUB_FELD]: { "2026": 4 },
      [JAHRESANSPRUCH_FELD]: {},
      arbeitszeitverteilung: [{ ab: "2026-01-01", wochentage: [1, 2, 3, 4, 5] }],
    };
    const htmlLeitung = renderToStaticMarkup(h(UrlaubsanspruchKarte, {
      sitz: { person: { id: "l1", rolle: "leitung" } },
      m,
      p,
      akt: { setzePerson: () => {} },
      jahr: 2026,
    }));
    expect(htmlLeitung).toContain("data-urlaubsanspruch");
    expect(htmlLeitung).toContain("BUrlG");
    expect(htmlLeitung).toContain("§ 208 SGB IX");
    expect(htmlLeitung).toContain("Zusatzurlaub");
    expect(htmlLeitung).toContain("Mehrurlaub");
    expect(htmlLeitung).toContain("früheren Arbeitgeber");

    for (const rolle of ["planer", "mitarbeiter", "betriebsrat"]) {
      const html = renderToStaticMarkup(h(UrlaubsanspruchKarte, {
        sitz: { person: { id: "x", rolle } },
        m,
        p,
        akt: { setzePerson: () => {} },
        jahr: 2026,
      }));
      expect(html, rolle).toBe("");
    }
  });
});

describe("PB-38 Änderungsübersicht: Demo-403-Schutz & 409 bei veraltetem Stand", () => {
  it("Client fragt /api/planaenderungen/status im Demo-Modus nicht ab und rendert leer", () => {
    DEMO_STATE.demo = true;
    expect(istDemoAenderungen()).toBe(true);
    expect(aenderungenAbfragen("leitung")).toBe(true);
    const html = renderToStaticMarkup(h(AenderungenKarte, { rolle: "leitung", status: () => new Promise(() => {}) }));
    expect(html).toBe("");
  });

  it("Server weist Demo mit 403 ab; echte Leitung erhält 200 und bei veraltetem stand 409", async () => {
    const tDemo = await erzeugeSitzung("W07-PB38-DEMO", { raum: "w07raum", rolle: "leitung", person: "l1", mandantId: "m-w07", demo: true });
    const sDemo = await anfrage((r) => aenderungenBehandeln(r, true), "/api/planaenderungen/status", { methode: "GET", token: tDemo });
    expect(sDemo.status).toBe(403);

    const tLeit = await erzeugeSitzung("W07-PB38-LEIT", { raum: "w07raum", rolle: "leitung", person: "l1", mandantId: "m-w07", demo: false });
    const sLeit = await anfrage((r) => aenderungenBehandeln(r, true), "/api/planaenderungen/status", { methode: "GET", token: tLeit });
    expect(sLeit.status, sLeit.roh).toBe(200);
    expect(sLeit.verfuegbar).toBe(true);
    expect(sLeit.art).toBe("planung");

    const l = await anfrage((r) => aenderungenBehandeln(r, true), "/api/planaenderungen", { token: tLeit, rumpf: { zeitraum: ZR } });
    expect(l.status, l.roh).toBe(200);
    expect(typeof l.stand).toBe("string");

    const veraltet = await anfrage((r) => aenderungenBehandeln(r, true), "/api/planaenderungen/gesehen", {
      token: tLeit,
      rumpf: { zeitraum: ZR, stand: "0".repeat(32) },
    });
    expect(veraltet.status).toBe(409);

    const ok = await anfrage((r) => aenderungenBehandeln(r, true), "/api/planaenderungen/gesehen", {
      token: tLeit,
      rumpf: { zeitraum: ZR, stand: l.stand },
    });
    expect(ok.status, ok.roh).toBe(200);
    expect(ok.ok).toBe(true);
  });
});

describe("21.03 Ausfall-Vorschlag: Demo-403-Schutz & Kandidatenlogik", () => {
  it("Client fragt /api/ausfallvorschlag/status im Demo-Modus nicht ab und rendert leer", () => {
    DEMO_STATE.demo = true;
    expect(istDemoAusfall()).toBe(true);
    const html = renderToStaticMarkup(h(AusfallKarte, { rolle: "leitung", personen: [], status: () => new Promise(() => {}) }));
    expect(html).toBe("");
  });

  it("Server weist Demo mit 403 ab; echte Leitung erhält status verfuegbar=true", async () => {
    const tDemo = await erzeugeSitzung("W07-2103-DEMO", { raum: "w07raum", rolle: "leitung", person: "l1", mandantId: "m-w07", demo: true });
    const sDemo = await anfrage((r) => ausfallBehandeln(r, true), "/api/ausfallvorschlag/status", { methode: "GET", token: tDemo });
    expect(sDemo.status).toBe(403);

    const tLeit = await erzeugeSitzung("W07-2103-LEIT", { raum: "w07raum", rolle: "leitung", person: "l1", mandantId: "m-w07", demo: false });
    const sLeit = await anfrage((r) => ausfallBehandeln(r, true), "/api/ausfallvorschlag/status", { methode: "GET", token: tLeit });
    expect(sLeit.status, sLeit.roh).toBe(200);
    expect(sLeit.verfuegbar).toBe(true);
  });

  it("Kern schließt Abwesende/offene Fälle aus und gibt keine Gründe oder Abwesenheitsarten aus", async () => {
    const m = kiBetrieb();
    m.krankmeldungen = [{ id: "km-w07", personId: "a3", von: "2026-11-03", bis: "2026-11-03", status: "eingegangen" }];
    const b = kiBestand(m);
    const erg = await ausfallVorschlag({
      ausgeschlossenAm: offenePersonenAm,
      sitzung: kiS.leitung,
      anfrage: { ausfaelle: [{ personId: "a1", von: "2026-11-03" }] },
      heute: "2026-11-02",
      ladeBestand: async () => b,
      schalter: { prozess: () => "an", laufzeit: () => "an" },
      funktionenFreigegeben: ["F3"],
    });
    expect(erg.funktion).toBe("F3");
    expect(erg.quelle).toBe("berechnet");
    expect(Array.isArray(erg.ergebnisse)).toBe(true);
    expect(erg.ergebnisse[0].status).toBe("ok");
    const kandidatIds = [...erg.ergebnisse[0].direkt, ...erg.ergebnisse[0].nahe].map((k) => k.personId);
    expect(kandidatIds).not.toContain("a3"); // kollision-ok: exakte Array-Element-Pruefung auf feste Fixture-Person-ID
    const roh = JSON.stringify(erg);
    expect(roh).not.toMatch(/krank|Urlaub|Diagnose|Grippe/i);
  });
});

describe("76 ETag im GET-/api/bestand-JSON-Body & optimistischer 409-Konfliktschutz", () => {
  it("liefert numerischen ETag im JSON-Body und schützt parallele Änderungen mit 409 konflikt", async () => {
    const t = await erzeugeSitzung("W07-76-LEIT", { raum: "w07raum", rolle: "leitung", person: "l1", mandantId: "m-w07", demo: false });
    const g = await anfrage(daten, "/api/bestand", { methode: "GET", token: t });
    expect(g.status, g.roh).toBe(200);
    expect(typeof g.etag).toBe("string");
    expect(g.etag).toMatch(/^\d+$/);

    const aendern = (standObj, nachname) => {
      const copy = structuredClone(standObj.bestand);
      copy.mandanten[0].personen.find((p) => p.id === "m1").nachname = nachname;
      return copy;
    };

    const ok1 = await anfrage(daten, "/api/bestand", { methode: "PUT", token: t, rumpf: { bestand: aendern(g, "ErsteAenderung"), etag: g.etag } });
    expect(ok1.status, ok1.roh).toBe(200);
    expect(ok1.etag).not.toBe(g.etag);

    // Veralteter ETag -> 409 konflikt, gespeicherte Änderung bleibt erhalten
    const konflikt = await anfrage(daten, "/api/bestand", { methode: "PUT", token: t, rumpf: { bestand: aendern(g, "Ueberschrieben"), etag: g.etag } });
    expect(konflikt.status).toBe(409);
    expect(konflikt.fehler).toBe("konflikt");
    expect(konflikt.etag).toBe(ok1.etag);
    expect(konflikt.bestand.mandanten[0].personen.find((p) => p.id === "m1").nachname).toBe("ErsteAenderung");

    // Ohne ETag -> ebenfalls 409 konflikt
    const ohneEtag = await anfrage(daten, "/api/bestand", { methode: "PUT", token: t, rumpf: { bestand: aendern(g, "OhneEtag") } });
    expect(ohneEtag.status).toBe(409);
    expect(ohneEtag.fehler).toBe("konflikt");
  });
});

describe("17.02 Planprüfung: ArbZG-Ruhezeit (<11 h) & § 13 JArbSchG harte 12-h-Sperre (E7.2)", () => {
  const mitJugend = (startFolgetag) => {
    const m = structuredClone(demobestand().mandanten[0]);
    m.dienstarten.push(
      { ...m.dienstarten[0], id: "W07J1", name: "Lang", kurz: "J1", start: "08:00", ende: "18:30", pause: 60 },
      { ...m.dienstarten[0], id: "W07J2", name: "Früh", kurz: "J2", start: startFolgetag, ende: "12:00", pause: 30 },
    );
    const p = m.personen[1];
    p.geburtstag = "2010-06-01";
    for (const d of ["2026-12-05", "2026-12-06", "2026-12-09"]) m.abweichungen[`${p.id}|${d}`] = "-";
    m.abweichungen[`${p.id}|2026-12-07`] = "W07J1";
    m.abweichungen[`${p.id}|2026-12-08`] = "W07J2";
    return { m, p };
  };

  it("meldet Ruhezeitverstoß unter 11 h für Jugendliche genau einmal als harte §-13-JArbSchG-Sperre (keine Doppelung)", () => {
    jugendfreizeitSetzen(true);
    const { m, p } = mitJugend("05:00"); // 10,5 h
    const befunde = pruefen(m, "2026-12-07", "2026-12-08").filter((b) => b.personId === p.id && b.art === "ruhezeit" && b.datum === "2026-12-08");
    expect(befunde).toHaveLength(1);
    expect(befunde[0]).toMatchObject({ art: "ruhezeit", schwere: "danger", datum: "2026-12-08", ref: `${p.id}|jarbschg13` });
  });

  it("meldet harte §-13-JArbSchG-Sperre (E7.2) bei 11,5 h Freizeit für Jugendliche", () => {
    jugendfreizeitSetzen(true);
    const { m, p } = mitJugend("06:00"); // 11,5 h
    const hinweise = pruefen(m, "2026-12-07", "2026-12-08").filter((b) => b.personId === p.id && String(b.ref).includes("jarbschg13"));
    expect(hinweise).toHaveLength(1);
    expect(hinweise[0]).toMatchObject({ art: "ruhezeit", schwere: "danger", datum: "2026-12-08" });
    expect(hinweise[0].titel).toContain("§ 13 JArbSchG");
  });
});
