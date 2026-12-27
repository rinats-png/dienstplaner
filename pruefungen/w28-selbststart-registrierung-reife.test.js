/* ==========================================================================
   W28-SELBST-AUDIT: Technische Reifeprüfung Selbststart, Registrierung,
   Vertragsannahme/Kündigung und Stapeleinladung.

   Alle harten Gates bleiben strikt ZU:
   - FREIGEGEBENER_STAND === null
   - FREIGEGEBENE_UNTERLAGEN === null
   - SELBSTBUCHUNG_FREIGEGEBEN === false
   - SELBSTSTART_BUCHT_PAKET === false
   - industrie/pflege/sicherheit/klinik Zustand 5 (nicht automatisch mitgebucht; paketFuerNeubuchung null)
   ========================================================================== */
import "./hilfen/ohne-produktschalter.mjs";
import { describe, it, expect, beforeAll, afterAll, beforeEach, vi } from "vitest";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { mitEinw, TESTSTAND } from "./hilfen/einwilligung.mjs";
import { VERSION } from "../src/migration.js";

vi.mock("../server/lib/konten.mjs", async (original) => {
  const m = await original();
  return { ...m, kontoSchreiben: async (...a) => {
    if (globalThis.__w28KontoFehler && --globalThis.__w28KontoFehler === 0) throw new Error("EIO beim Schreiben");
    return m.kontoSchreiben(...a);
  } };
});

vi.mock("../server/lib/registrierung.mjs", async (original) => {
  const m = await original();
  return { ...m, registrierungStarten: async (...a) => {
    if (globalThis.__w28RegThrow) throw new Error("EIO in registrierungStarten");
    return m.registrierungStarten(...a);
  } };
});

vi.setConfig({ testTimeout: 60000, hookTimeout: 60000 });

const WIRT = "127.0.0.1:3000";
const PFEFFER = "pfeffer-w28-selbst-audit-0123456789";
const T0 = Date.parse("2026-12-19T09:00:00Z");
let wurzel, zustand, getStore, laden, starten, regHandler, E, PS, VA, VS, RB, DR, KT, B, ES, MB, schutz, K, ablageSchluessel, daten, einladung, stapelHandler;

const envBackup = {};
const ENV_KEYS = [
  "CENTRIC_DATEN", "CENTRIC_ZUSTAND", "CENTRIC_ABLAGE", "CENTRIC_PFEFFER",
  "CENTRIC_SELBSTSTART", "CENTRIC_SELBSTSTART_PERSONENGEBUNDEN",
  "CENTRIC_PUBLIC_REGISTRATION", "CENTRIC_DEMO_REGISTRIERUNG",
  "CENTRIC_PRUEFLINK", "CENTRIC_EINLADUNG_STAPEL", "CENTRIC_MAILBESTAETIGUNG",
  "CENTRIC_BASIS", "NODE_ENV",
];

let ipNr = 0;
const nextIp = () => `10.28.${Math.floor(++ipNr / 250) % 250}.${(ipNr % 250) + 1}`;

beforeAll(async () => {
  for (const k of ENV_KEYS) envBackup[k] = process.env[k];
  wurzel = await mkdtemp(path.join(tmpdir(), "centric-w28-selbst-"));
  zustand = await mkdtemp(path.join(tmpdir(), "centric-w28-selbst-z-"));
  process.env.CENTRIC_DATEN = wurzel;
  process.env.CENTRIC_ZUSTAND = zustand;
  process.env.CENTRIC_ABLAGE = "dateien";
  process.env.CENTRIC_PFEFFER = PFEFFER;
  process.env.CENTRIC_BASIS = "https://app.example.invalid";

  ({ getStore } = await import("../server/lib/ablage.mjs"));
  laden = () => getStore({ name: "centric", consistency: "strong" });
  E = await import("../server/lib/einwilligung.mjs");
  PS = await import("../server/lib/paketstand.mjs");
  VA = await import("../server/lib/vertragsannahme.mjs");
  VS = await import("../server/lib/vertragsstatus.mjs");
  RB = await import("../server/lib/registrierung-bereit.mjs");
  DR = await import("../server/lib/demo-registrierung.mjs");
  KT = await import("../server/lib/kontakt.mjs");
  B = await import("../server/lib/bestand.mjs");
  ES = await import("../server/lib/einladung-stapel.mjs");
  MB = await import("../server/lib/mailbestaetigung.mjs");
  schutz = await import("../server/lib/schutz.mjs");
  K = await import("../server/lib/konten.mjs");
  ({ ablageSchluessel } = await import("../server/lib/codes.mjs"));
  starten = (await import("../server/funktionen/starten.mjs")).default;
  regHandler = (await import("../server/funktionen/registrierung.mjs")).default;
  daten = (await import("../server/funktionen/daten.mjs")).default;
  einladung = (await import("../server/funktionen/einladung.mjs")).default;
  stapelHandler = (await import("../server/funktionen/einladung-stapel.mjs")).default;
});

afterAll(async () => {
  vi.useRealTimers();
  ES.stapelMailWeg();
  for (const [k, v] of Object.entries(envBackup)) {
    if (v === undefined) delete process.env[k]; else process.env[k] = v;
  }
  await rm(wurzel, { recursive: true, force: true });
  await rm(zustand, { recursive: true, force: true });
});

beforeEach(async () => {
  vi.useRealTimers();
  globalThis.__w28KontoFehler = 0;
  globalThis.__w28RegThrow = false;
  delete process.env.CENTRIC_SELBSTSTART;
  delete process.env.CENTRIC_SELBSTSTART_PERSONENGEBUNDEN;
  delete process.env.CENTRIC_PUBLIC_REGISTRATION;
  delete process.env.CENTRIC_DEMO_REGISTRIERUNG;
  delete process.env.CENTRIC_PRUEFLINK;
  delete process.env.CENTRIC_EINLADUNG_STAPEL;
  delete process.env.CENTRIC_MAILBESTAETIGUNG;
  delete process.env.NODE_ENV;
  E.standFuerPruefungen(null);
  VA.unterlagenFuerPruefungen(null);
  const takt = getStore({ name: "centric-takt", consistency: "strong" });
  for (const b of (await takt.list({})).blobs) await takt.delete(b.key).catch(() => {});
});

describe("Harte Gates bleiben strikt geschlossen", () => {
  it("Code-Gates sind im Auslieferungszustand alle zu", async () => {
    const SB = await import("../server/lib/selbstbuchung.mjs");
    expect(E.FREIGEGEBENER_STAND).toBe(null);
    expect(VA.FREIGEGEBENE_UNTERLAGEN).toBe(null);
    expect(SB.SELBSTBUCHUNG_FREIGEGEBEN).toBe(false);
    expect(PS.SELBSTSTART_BUCHT_PAKET).toBe(false);
    expect(PS.paketZustand("industrie")).toBe(5);
    expect(PS.paketZustand("pflege")).toBe(5);
    expect(PS.paketZustand("sicherheit")).toBe(5);
    expect(PS.paketZustand("klinik")).toBe(5);
    expect(PS.paketFuerNeubuchung("industrie")).toBe(null);
    expect(PS.paketFuerNeubuchung("pflege")).toBe(null);
    expect(PS.paketFuerNeubuchung("sicherheit")).toBe(null);
    expect(PS.paketFuerNeubuchung("klinik")).toBe(null);
  });

  it("Selbststart und Registrierung bleiben ohne freigegebenen Stand geschlossen", async () => {
    process.env.CENTRIC_SELBSTSTART = "true";
    process.env.CENTRIC_PUBLIC_REGISTRATION = "true";
    const s = await starten(new Request(`http://${WIRT}/starten/modus`, { headers: { "x-forwarded-for": nextIp() } }));
    expect(s.status).toBe(403);
    for (const [m, p] of [["GET", "/api/registrierung/angebot"], ["POST", "/api/registrierung"], ["POST", "/api/registrierung/verifizieren"], ["POST", "/api/registrierung/passwort"]]) {
      const a = await regHandler(new Request(`http://${WIRT}${p}`, {
        method: m,
        headers: { host: WIRT, origin: `http://${WIRT}`, "content-type": "application/json", "x-forwarded-for": nextIp() },
        ...(m === "GET" ? {} : { body: "{}" }),
      }));
      expect(a.status, `${m} ${p}`).toBe(404);
    }
  });
});

describe("Selbststart (/starten): Eingabeprüfung, Z5-Schutz, Identitätsbindung, Rollback", () => {
  const starte = async (rumpf) => {
    process.env.CENTRIC_SELBSTSTART = "true";
    E.standFuerPruefungen(TESTSTAND);
    const a = await starten(new Request(`http://${WIRT}/starten`, {
      method: "POST",
      headers: { host: WIRT, origin: `http://${WIRT}`, "content-type": "application/json", "x-forwarded-for": nextIp() },
      body: JSON.stringify(mitEinw(rumpf)),
    }));
    return { status: a.status, daten: await a.json() };
  };

  it("weist Nicht-Strings für name/email sowie Steuerzeichen und überlange E-Mail ab (400, kein Raum)", async () => {
    const vorher = (await laden().list({ prefix: "kern:" })).blobs.length;
    for (const badName of [["a", "b", "c"], { a: 1 }, 12345, true]) {
      const r = await starte({ name: badName, branche: "pflege" });
      expect(r.status, JSON.stringify(badName)).toBe(400);
      expect(r.daten.fehler).toMatch(/Betriebsnamen/);
    }
    for (const badEmail of [["a@b"], { x: "a@b" }, 42, "a@b\r\nBcc:evil@example.invalid", "a@b\nInjected: 1", `${"a".repeat(250)}@b.de`]) {
      const r = await starte({ name: "Gueltige Firma", branche: "pflege", email: badEmail });
      expect(r.status, JSON.stringify(badEmail)).toBe(400);
      expect(r.daten.fehler).toMatch(/E-Mail-Adresse/);
    }
    expect((await laden().list({ prefix: "kern:" })).blobs.length).toBe(vorher);
  });

  it("bucht auch bei Zustand-5-Paketen (industrie, pflege) NIEMALS ein Paket automatisch mit", async () => {
    for (const branche of ["industrie", "pflege", "sicherheit", "klinik"]) {
      const r = await starte({ name: `Z5 Schutz ${branche}`, branche, email: "ok@example.invalid" });
      expect(r.status, JSON.stringify(r.daten)).toBe(200);
      const g = await B.bestandLesen(laden(), r.daten.raum);
      const m = g.bestand.mandanten[0];
      expect(m.einstellungen.pakete, branche).toEqual([]);
      expect(m.pakete || [], branche).toEqual([]);
    }
  });

  it("CENTRIC_SELBSTSTART_PERSONENGEBUNDEN=true erzeugt genau einen an die Leitung gebundenen Code", async () => {
    process.env.CENTRIC_SELBSTSTART_PERSONENGEBUNDEN = "true";
    const r = await starte({ name: "Nur Leitung GmbH", branche: "industrie", rollen: ["subplaner", "mitarbeiter", "betriebsrat"] });
    expect(r.status, JSON.stringify(r.daten)).toBe(200);
    expect(r.daten.zugaenge).toHaveLength(1);
    expect(r.daten.zugaenge[0].rolle).toBe("leitung");
    expect(r.daten.einladen).toBe(true);
    const m = (await B.bestandLesen(laden(), r.daten.raum)).bestand.mandanten[0];
    expect(m.personen).toHaveLength(1);
    expect(m.einstellungen.pakete).toEqual([]);
    expect(m.pakete || []).toEqual([]);
    const k = await K.kontoLesen(laden(), ablageSchluessel(r.daten.zugaenge[0].code));
    expect(k.person).toBe(m.personen[0].id);
  });

  it("Teilanlage (2. Code scheitert) löscht den Raum und alle Codes vollständig (raumLoeschen)", async () => {
    const vorher = (await laden().list({ prefix: "kern:" })).blobs.map((b) => b.key).sort();
    globalThis.__w28KontoFehler = 2;
    const r = await starte({ name: "Rollback Firma", branche: "pflege", rollen: ["mitarbeiter"] });
    expect(r.status).toBe(500);
    expect(r.daten.zugaenge).toBeUndefined();
    const nachher = (await laden().list({ prefix: "kern:" })).blobs.map((b) => b.key).sort();
    expect(nachher).toEqual(vorher);
  });
});

describe("Registrierung: Freischaltprüfung und Demo-Ausnahmerollback", () => {
  it("registrierungBereit täuscht im Demo-Stand keine Rechtsfreigabe vor und achtet auf das übergebene env", async () => {
    process.env.CENTRIC_DEMO_REGISTRIERUNG = "true";
    const demoEnv = {
      NODE_ENV: "production",
      CENTRIC_PFEFFER: PFEFFER,
      CENTRIC_BASIS: "https://app.example.invalid",
      RESEND_API_KEY: "re_test_w28",
      CENTRIC_ABSENDER: "CENTRIC <noreply@example.invalid>",
      CENTRIC_DEMO_REGISTRIERUNG: "true",
    };
    const rDemo = await RB.registrierungBereit(laden(), { env: demoEnv });
    expect(rDemo.punkte.find((p) => p.id === "rechtstexte").ok).toBe(false);
    expect(rDemo.punkte.find((p) => p.id === "demo-stand").text).toMatch(/an: es gelten die vorläufigen Demotexte, keine Rechtsfreigabe/);
    expect(rDemo.bereit).toBe(false);

    /* Übergebenes env ohne Demo-Schalter überschreibt process.env.CENTRIC_DEMO_REGISTRIERUNG. */
    const rAus = await RB.registrierungBereit(laden(), { env: { ...demoEnv, CENTRIC_DEMO_REGISTRIERUNG: "false" } });
    expect(rAus.punkte.find((p) => p.id === "demo-stand").text).toMatch(/\) aus \(Auskunft\)$/);
    expect(rAus.punkte.find((p) => p.id === "rechtstexte").ok).toBe(false);
  });

  it("Demo-Registrierung gibt Marke und Tagesplatz zurück, wenn registrierungStarten wirft", async () => {
    process.env.CENTRIC_PUBLIC_REGISTRATION = "true";
    process.env.CENTRIC_DEMO_REGISTRIERUNG = "true";
    process.env.CENTRIC_PRUEFLINK = "ja";
    const tagSchl = "demo-registrierung-tag";
    await laden().delete(tagSchl).catch(() => {});

    const reifeMarke = KT.markeAusstellen(Date.now() - 10_000, DR.DEMO_MARKE_ZWECK);
    const body = {
      email: "demo-err@example.invalid",
      vorname: "Test",
      nachname: "Person",
      betriebsname: "Demo Err GmbH",
      marke: reifeMarke,
      einwilligung: { stand: E.DEMO_STAND, texte: [...E.DEMO_RECHTSTEXTE_PFLICHT] },
    };

    /* 1. Wurf in registrierungStarten → 500, Tagesplatz wieder 0, Marke wieder frei! */
    globalThis.__w28RegThrow = true;
    const r1 = await regHandler(new Request(`http://${WIRT}/api/registrierung`, {
      method: "POST",
      headers: { host: WIRT, origin: `http://${WIRT}`, "content-type": "application/json", "x-forwarded-for": nextIp() },
      body: JSON.stringify(body),
    }));
    expect(r1.status).toBe(500);
    const stand = await laden().get(tagSchl, { type: "json" });
    expect(stand ? stand.n : 0).toBe(0);
    expect(KT.markePruefen(reifeMarke, Date.now(), DR.DEMO_MARKE_ZWECK)).toBe("gut");

    /* 2. Danach mit derselben Marke erfolgreich → kein Leck, Marke war nicht verbrannt! */
    globalThis.__w28RegThrow = false;
    const r2 = await regHandler(new Request(`http://${WIRT}/api/registrierung`, {
      method: "POST",
      headers: { host: WIRT, origin: `http://${WIRT}`, "content-type": "application/json", "x-forwarded-for": nextIp() },
      body: JSON.stringify(body),
    }));
    expect(r2.status).toBe(200);
    expect((await r2.json()).ok).toBe(true);
    expect((await laden().get(tagSchl, { type: "json" })).n).toBe(1);
  });
});

describe("Vertragsannahme & Kündigung (server/lib/vertragsannahme.mjs)", () => {
  const FREI = { fassung: "W28-1", dokumente: [{ id: "agb", sha256: "1".repeat(64) }, { id: "avv", sha256: "2".repeat(64) }] };

  it("blockiert Zustimmung ohne Freigabe (NICHT_FREIGEGEBEN) und erkennt manipulierte Hashketten", async () => {
    expect(VA.annehmen([], { person: "l1", am: "2026-12-19T09:00:00.000Z", ...FREI, vertretungsberechtigt: true }))
      .toMatchObject({ ok: false, code: "NICHT_FREIGEGEBEN", status: 409 });

    VA.unterlagenFuerPruefungen(FREI);
    const ok1 = VA.annehmen([], { person: "l1", am: "2026-12-19T09:00:00.000Z", ...FREI, vertretungsberechtigt: true });
    expect(ok1.ok).toBe(true);
    expect(VA.kettePruefen(ok1.kette)).toBe(true);

    const kaputt = structuredClone(ok1.kette);
    kaputt[0].person = "fremd";
    expect(VA.kettePruefen(kaputt)).toBe(false);
    await expect(VA.annahmeSchreiben(laden(), "w28-va", "m1", kaputt)).rejects.toThrow(/nicht unversehrt/);

    await VA.annahmeSchreiben(laden(), "w28-va", "m1", ok1.kette);
    expect((await VA.annahmeLesen(laden(), "w28-va", "m1")).ok).toBe(true);
    await laden().setJSON("vertragsannahme:w28-va:m1", { eintraege: kaputt });
    expect((await VA.annahmeLesen(laden(), "w28-va", "m1")).ok).toBe(false);
  });

  it("Kündigung prüft Aktiv-Status, Vertretungserklärung, Doppelerklärung und Rücknahme an späterem Tag", () => {
    let v = VS.vertragAnlegen({ raum: "w28-k", mandantId: "m1", heute: "2026-10-01", durch: "betreiber-1" }).vertrag;
    expect(VA.kuendigen([], { person: "l1", am: "2026-12-01T10:00:00.000Z", heute: "2026-12-01", vertrag: v, jahresAb: null, vertretungsberechtigt: true }))
      .toMatchObject({ ok: false, code: "KEIN_LAUFENDER_VERTRAG" });

    v = VS.statusWechseln(v, { nach: "aktiv", am: "2026-10-01", heute: "2026-12-19", durch: "betreiber-1", vertragsbeginn: "2026-10-01" }).vertrag;
    expect(VA.kuendigen([], { person: "l1", am: "2026-12-01T10:00:00.000Z", heute: "2026-12-01", vertrag: v, jahresAb: null, vertretungsberechtigt: false }))
      .toMatchObject({ ok: false, code: "VERTRETUNG", status: 422 });

    const k1 = VA.kuendigen([], { person: "l1", am: "2026-12-01T10:00:00.000Z", heute: "2026-12-01", vertrag: v, jahresAb: null, vertretungsberechtigt: true });
    expect(k1.ok).toBe(true);
    expect(VA.kuendigen(k1.kette, { person: "l1", am: "2026-12-02T10:00:00.000Z", heute: "2026-12-02", vertrag: v, jahresAb: null, vertretungsberechtigt: true }))
      .toMatchObject({ ok: false, code: "SCHON_GEKUENDIGT" });

    v = VS.statusWechseln(v, { nach: "gekuendigt", am: "2026-12-03", heute: "2026-12-19", durch: "betreiber-1", vertragsendeAm: "2026-12-31" }).vertrag;
    v = VS.statusWechseln(v, { nach: "aktiv", am: "2026-12-05", heute: "2026-12-19", durch: "betreiber-1" }).vertrag;
    const k2 = VA.kuendigen(k1.kette, { person: "l1", am: "2026-12-06T10:00:00.000Z", heute: "2026-12-06", vertrag: v, jahresAb: null, vertretungsberechtigt: true });
    expect(k2.ok).toBe(true);
    expect(VA.kettePruefen(k2.kette)).toBe(true);
    expect(VA.kuendigen(k2.kette, { person: "l1", am: "2026-12-07T10:00:00.000Z", heute: "2026-12-07", vertrag: v, jahresAb: null, vertretungsberechtigt: true }))
      .toMatchObject({ ok: false, code: "SCHON_GEKUENDIGT" });
  });
});

describe("Stapeleinladung (server/lib/einladung-stapel.mjs): Adressschutz & RAM-Token-Bereinigung", () => {
  const RAUM = "w28-stapel";
  const BEST = { zugangscode: "W28L-EIT1-0001" };
  let tokenL;
  let gesendet = [];
  let antwortMail = () => ({ ok: true });

  const linkToken = (text) => decodeURIComponent(/#einladung=([A-Za-z0-9_%-]+)/.exec(text)[1]);
  const api = (rumpf) => stapelHandler(new Request(`http://${WIRT}/api/einladung/stapel`, {
    method: "POST",
    headers: { host: WIRT, origin: `http://${WIRT}`, "content-type": "application/json", authorization: `Bearer ${tokenL}`, "x-forwarded-for": nextIp() },
    body: JSON.stringify(rumpf),
  })).then(async (a) => ({ status: a.status, ...(await a.json()) }));

  const anmelden = async () => {
    const a = await daten(new Request(`http://${WIRT}/api/anmelden`, {
      method: "POST",
      headers: { host: WIRT, origin: `http://${WIRT}`, "content-type": "application/json", "x-forwarded-for": nextIp() },
      body: JSON.stringify({ zugangscode: BEST.zugangscode }),
    }));
    const d = await a.json();
    expect(d.token).toBeTruthy();
    tokenL = d.token;
  };

  const bestaetigen = async (personId, email) => {
    await laden().setJSON(MB.bestaetigtSchluessel(RAUM, "m-w28", personId), { adresse: MB.adressWert(email), am: new Date().toISOString() });
  };
  const widerrufen = async (personId) => {
    await laden().delete(MB.bestaetigtSchluessel(RAUM, "m-w28", personId));
  };

  it("vergisst gecachte RAM-Token sofort bei widerrufener Adresse und bei Token-Ablauf (>60 min)", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(T0);
    process.env.CENTRIC_EINLADUNG_STAPEL = "true";
    for (const art of Object.keys(schutz.GRENZEN)) {
      if (art === "einladung" || art === "einladung-nachweis") continue;
      schutz.GRENZEN[art] = { ...schutz.GRENZEN[art], versuche: 100000 };
    }
    const mailWeg = async (an, betreff, text) => {
      const a = antwortMail(an);
      if (a.ok) gesendet.push({ an, betreff, text });
      return a;
    };
    ES.stapelMailWeg(mailWeg, () => true);

    const bestand = {
      version: VERSION, stand: 1, session: null,
      mandanten: [{
        id: "m-w28", name: "Stapel Reife Test", status: "aktiv", tarif: "pro",
        einheiten: [{ id: "e1" }], standorte: [], dienstarten: [{ id: "F", name: "F" }],
        personen: [
          { id: "l1", vorname: "Leitung", nachname: "W28", rolle: "leitung", bereich: "ALLE", status: "aktiv", zugehoerigkeit: [{ ab: "2020-01-01", einheitId: "e1" }] },
          { id: "p1", vorname: "P1", nachname: "Test", rolle: "mitarbeiter", bereich: "e1", status: "aktiv", email: "p1@example.invalid", zugehoerigkeit: [{ ab: "2020-01-01", einheitId: "e1" }] },
          { id: "p2", vorname: "P2", nachname: "Test", rolle: "mitarbeiter", bereich: "e1", status: "aktiv", email: "p2@example.invalid", zugehoerigkeit: [{ ab: "2020-01-01", einheitId: "e1" }] },
        ],
        abweichungen: {}, anfragen: [], notrufe: [], nachrichten: [], dienstbuch: [], abwesenheiten: [],
      }],
    };
    await B.bestandSchreiben(laden(), RAUM, bestand, { durch: "Pruefung" });
    await K.kontoSchreiben(laden(), ablageSchluessel(BEST.zugangscode), {
      name: "Leitung", bestand: RAUM, rolle: "leitung", person: "l1", betrieb: 0, mandantId: "m-w28", demo: false, angelegt: "2026-01-01T00:00:00.000Z",
    });
    await bestaetigen("p1", "p1@example.invalid");
    await bestaetigen("p2", "p2@example.invalid");
    await anmelden();

    /* Temporärer Fehler für p1 & p2 → beide Tokens liegen nur im RAM, keine Mail gesendet. */
    gesendet = [];
    antwortMail = () => ({ ok: false, klasse: "temporaer" });
    expect((await api({ aktion: "start", personIds: ["p1", "p2"], bestaetigung: BEST })).status).toBe(200);
    vi.setSystemTime(Date.now() + 601_000);
    await ES.stapelLauf(laden(), { mail: mailWeg });
    expect(gesendet).toHaveLength(0);

    const vorWiderruf = await anmelden().then(() => einladung(new Request(`http://${WIRT}/api/einladung/liste`, {
      method: "POST",
      headers: { host: WIRT, origin: `http://${WIRT}`, "content-type": "application/json", authorization: `Bearer ${tokenL}`, "x-forwarded-for": nextIp() },
      body: "{}",
    })).then((r) => r.json()));
    const einlIdP1Alt = vorWiderruf.einladungen.find((x) => x.person.id === "p1").id;
    const einlIdP2Alt = vorWiderruf.einladungen.find((x) => x.person.id === "p2").id;

    /* Fall A: p1-Adresse wird widerrufen → Fehler adresse-unbestaetigt & RAM-Token verworfen. */
    await widerrufen("p1");
    /* Fall B: p2-Token läuft im RAM nach >60 min ab → neues Token muss entstehen. */
    vi.setSystemTime(Date.now() + 61 * 60_000);
    antwortMail = () => ({ ok: true });
    await ES.stapelLauf(laden(), { mail: mailWeg });
    expect(gesendet.map((x) => x.an)).toEqual(["p2@example.invalid"]);
    const st1 = await anmelden().then(() => api({ aktion: "status" }));
    expect(st1.stapel.posten.find((x) => x.person.id === "p1")).toMatchObject({ stand: "fehler", grund: "adresse-unbestaetigt" });

    /* Jetzt p1 wieder bestätigen und wiederholen → muss eine NEUE Einladung erzeugen (RAM-Token war weg). */
    await bestaetigen("p1", "p1@example.invalid");
    await api({ aktion: "wiederholen" });
    vi.setSystemTime(Date.now() + 601_000);
    await ES.stapelLauf(laden(), { mail: mailWeg });
    expect(gesendet.map((x) => x.an)).toEqual(["p2@example.invalid", "p1@example.invalid"]);

    const nachher = await anmelden().then(() => einladung(new Request(`http://${WIRT}/api/einladung/liste`, {
      method: "POST",
      headers: { host: WIRT, origin: `http://${WIRT}`, "content-type": "application/json", authorization: `Bearer ${tokenL}`, "x-forwarded-for": nextIp() },
      body: "{}",
    })).then((r) => r.json()));
    expect(nachher.einladungen.find((x) => x.person.id === "p1").id).not.toBe(einlIdP1Alt);
    expect(nachher.einladungen.find((x) => x.person.id === "p2").id).not.toBe(einlIdP2Alt);

    /* Keine Klartext-Token oder Adressen in der Ablage. */
    const raw = JSON.stringify(await laden().get(ES.stapelSchluessel(RAUM, "m-w28"), { type: "json" }));
    expect(raw).not.toContain("example.invalid");
    for (const g of gesendet) expect(raw).not.toContain(linkToken(g.text));
  });
});
