/* ==========================================================================
   W10 — Abnahmepruefung Kalender, Betreiberkonsole, Einrichtungs-/Supportzugriff,
         Umgebungsbericht und Pilotkunden (IDs: PB-41, 04.01, 04.03, 05.04, 63)

   Rein synthetische Daten, Wegwerfablage, keine echten Geheimnisse.
   // zeit-ok: Bestimmte Integrationstests nutzen echte relative Zeitklammern; kritische Stichtage laufen ueber Fake-Timer.
   ========================================================================== */
import { describe, it, expect, beforeAll, afterAll, afterEach, vi } from "vitest";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { createHash } from "node:crypto";

const WIRT = "127.0.0.1:3000";
const PFEFFER = "pfeffer-w10-abnahme-synthetik-0123456789abcdef";
const ADMIN = "w10-admin-schluessel-nur-pruefung-0123456789";

let wurzel, zustand, store, datenH, einrichtenH, kalenderH, supportH, ezH, lageH;
let B, K, C, KA, KF, FH, S, EZ, V, TB, PS, PR, IB, BZ, ZF, sitzungAnlegen;
let nr = 0;
const envBackup = {};
const ENV_KEYS = [
  "CENTRIC_DATEN", "CENTRIC_ZUSTAND", "CENTRIC_ABLAGE", "CENTRIC_PFEFFER",
  "CENTRIC_ADMIN", "CENTRIC_KALENDER_UMSTELLUNG", "CENTRIC_KALENDER_UMSTELLUNG_BETRIEBE",
  "CENTRIC_ZWEIFAKTOR_PFLICHT", "CENTRIC_BETREIBER_ZWEIFAKTOR_PFLICHT", "NODE_ENV",
];

const sha256 = (s) => createHash("sha256").update(String(s)).digest("hex");

async function http(handler, pfad, { methode = "GET", rumpf = undefined, token = null, kopf = {} } = {}) {
  nr += 1;
  const headers = {
    host: WIRT,
    origin: `http://${WIRT}`,
    "x-forwarded-for": `10.110.${Math.floor(nr / 250) % 250}.${(nr % 250) + 1}`,
    ...kopf,
  };
  if (token) headers.authorization = `Bearer ${token}`;
  if (rumpf !== undefined && methode !== "GET") headers["content-type"] = "application/json";
  const res = await handler(new Request(`http://${WIRT}${pfad}`, {
    method: methode,
    headers,
    ...(rumpf !== undefined && methode !== "GET" ? { body: JSON.stringify(rumpf) } : {}),
  }), {});
  const text = await res.text();
  let json = {};
  try { json = JSON.parse(text); } catch { /* ICS oder Klartext */ }
  return { status: res.status, text, headers: res.headers, json };
}

function mandant(id, name, extra = {}) {
  return {
    id,
    name,
    branche: "pflege",
    status: "aktiv",
    tarif: "pro",
    bundesland: "HE",
    preisversion: "2026-12-11",
    preisversionZustimmungen: [],
    pakete: [],
    paketZustimmungen: [],
    paketGrundlage: [],
    preisgestaltung: {},
    einstellungen: {
      zeitzone: "Europe/Berlin",
      wochenbeginn: "montag",
      ruhezeitStunden: 11,
      geheimFeld: "NICHT-FUER-SUPPORT",
    },
    standorte: [{ id: "s1", name: "Hauptsitz", bundesland: "HE" }],
    einheiten: [{ id: "e1", name: "Station Eins", typ: "pflege", aktiv: true }],
    dienstarten: [{ id: "F", kurz: "F", name: "Frueh, kurz; Team", start: "06:00", ende: "14:00", pause: 30, ort: "Bau A; 1. OG\nRaum 2" }],
    schichtmodelle: [{ id: "sm1", name: "3-Schicht", aktiv: true }],
    personen: [
      {
        id: "lt1",
        vorname: "Lea",
        nachname: "Leitung",
        rolle: "leitung",
        bereich: "ALLE",
        status: "aktiv",
        email: "lea@example.invalid",
        iban: "DE89370400440532013000",
        zugehoerigkeit: [{ ab: "2025-01-01", einheitId: "e1" }],
      },
      {
        id: "ma1",
        vorname: "Max",
        nachname: "Muster",
        rolle: "mitarbeiter",
        bereich: "e1",
        status: "aktiv",
        zugehoerigkeit: [{ ab: "2025-01-01", einheitId: "e1" }],
      },
    ],
    abwesenheiten: [],
    abweichungen: { "ma1|2027-02-01": "F" },
    anfragen: [],
    notrufe: [],
    nachrichten: [],
    protokoll: [{ zeit: "2027-01-10T08:00:00.000Z", art: "plan_geaendert", bereich: "plan", text: "Geheimtext" }],
    ...extra,
  };
}

async function codeMit2FA(code, { bestand, rolle, person = null, betrieb = 0, mandantId = null }) {
  const schluessel = C.ablageSchluessel(code);
  await K.kontoSchreiben(store, schluessel, {
    name: `${rolle}-${code.slice(-4)}`,
    bestand,
    rolle,
    person,
    betrieb,
    mandantId,
    angelegt: "2026-01-01T00:00:00.000Z",
  });
  const fid = rolle === "betreiber" ? BZ.betreiberZweifaktorId(schluessel) : BZ.rollenZweifaktorId(schluessel);
  const beg = await ZF.zweifaktorBeginnen(store, fid, { name: rolle });
  const nowMs = Date.now() - 60_000;
  let letzterSchritt = ZF.schrittZu(nowMs);
  const codeFn = (ms) => {
    if (ms !== undefined) return ZF.hotp(ZF.base32Dekodieren(beg.geheimnis), ZF.schrittZu(ms));
    const minSchritt = ZF.schrittZu(Date.now()) - 1;
    letzterSchritt = Math.max(letzterSchritt + 1, minSchritt);
    return ZF.hotp(ZF.base32Dekodieren(beg.geheimnis), letzterSchritt);
  };
  const best = await ZF.zweifaktorBestaetigen(store, fid, ZF.hotp(ZF.base32Dekodieren(beg.geheimnis), letzterSchritt), nowMs);
  expect(best.ok, JSON.stringify(best)).toBe(true);
  const s = await sitzungAnlegen({
    bestand,
    name: `${rolle}-${code.slice(-4)}`,
    rolle,
    person,
    betrieb,
    mandantId,
    einheit: null,
    konto: schluessel,
    zweifaktor: true,
  }, 60 * 60 * 1000);
  return { code, schluessel, geheimnis: beg.geheimnis, token: s.token, totp: (ms) => codeFn(ms) };
}

beforeAll(async () => {
  for (const k of ENV_KEYS) envBackup[k] = process.env[k];
  wurzel = await mkdtemp(path.join(tmpdir(), "centric-w10-kal-admin-"));
  zustand = await mkdtemp(path.join(tmpdir(), "centric-w10-kal-admin-z-"));
  Object.assign(process.env, {
    CENTRIC_DATEN: wurzel,
    CENTRIC_ZUSTAND: zustand,
    CENTRIC_ABLAGE: "dateien",
    CENTRIC_PFEFFER: PFEFFER,
    CENTRIC_ADMIN: ADMIN,
    NODE_ENV: "test",
  });
  delete process.env.CENTRIC_KALENDER_UMSTELLUNG;
  delete process.env.CENTRIC_KALENDER_UMSTELLUNG_BETRIEBE;
  delete process.env.CENTRIC_ZWEIFAKTOR_PFLICHT;
  delete process.env.CENTRIC_BETREIBER_ZWEIFAKTOR_PFLICHT;

  const { getStore } = await import("../server/lib/ablage.mjs");
  store = getStore({ name: "centric", consistency: "strong" });
  const schutz = await import("../server/lib/schutz.mjs");
  for (const art of Object.keys(schutz.GRENZEN)) schutz.GRENZEN[art] = { ...schutz.GRENZEN[art], versuche: 100000 };
  schutz.WEITERE.einrichten = { gesamt: { versuche: 100000, fenster: 600 } };

  datenH = (await import("../server/funktionen/daten.mjs")).default;
  einrichtenH = (await import("../server/funktionen/einrichten.mjs")).default;
  kalenderH = (await import("../server/funktionen/kalender.mjs")).default;
  supportH = (await import("../server/funktionen/supportzugriff.mjs")).default;
  EZ = await import("../server/funktionen/einrichtungszugriff.mjs");
  ezH = EZ.default;
  lageH = (await import("../server/funktionen/lage.mjs")).default;

  B = await import("../server/lib/bestand.mjs");
  K = await import("../server/lib/konten.mjs");
  C = await import("../server/lib/codes.mjs");
  KA = await import("../server/lib/kalender-altlinks.mjs");
  KF = await import("../server/lib/kalenderfeed.mjs");
  FH = await import("../server/lib/feedherkunft.mjs");
  S = await import("../server/lib/supportzugriff.mjs");
  V = await import("../server/lib/verwalter.mjs");
  TB = await import("../server/lib/testbetrieb.mjs");
  PS = await import("../server/lib/paketstand.mjs");
  PR = await import("../server/lib/preise.mjs");
  IB = await import("../server/lib/intelligence-buchung.mjs");
  BZ = await import("../server/lib/betreiber-zweifaktor.mjs");
  ZF = await import("../server/lib/zweifaktor.mjs");
  ({ sitzungAnlegen } = await import("../server/lib/sitzungen.mjs"));
}, 120000);

afterEach(() => {
  delete process.env.CENTRIC_KALENDER_UMSTELLUNG;
  delete process.env.CENTRIC_KALENDER_UMSTELLUNG_BETRIEBE;
  process.env.CENTRIC_ADMIN = ADMIN;
  process.env.CENTRIC_PFEFFER = PFEFFER;
  S._supportUhrSetzen(() => Date.now());
  EZ._uhrSetzen(() => Date.now());
  vi.useRealTimers();
});

afterAll(async () => {
  for (const [k, v] of Object.entries(envBackup)) {
    if (v === undefined) delete process.env[k];
    else process.env[k] = v;
  }
  if (wurzel) await rm(wurzel, { recursive: true, force: true });
  if (zustand) await rm(zustand, { recursive: true, force: true });
});

describe("PB-41: Kalenderintegration (ICS-Export, Feed-Herkunft, Altlinks)", () => {
  it("istAltfeed weist Arrays, Primitive und Neufeeds mit Herkunft ab", () => {
    expect(KA.istAltfeed({ bestand: "r1" })).toBe(true);
    expect(KA.istAltfeed({ bestand: "r1", herkunft: null })).toBe(true);
    expect(KA.istAltfeed({ bestand: "r1", herkunft: { art: "code", konto: "abc" } })).toBe(false);
    expect(KA.istAltfeed([])).toBe(false);
    expect(KA.istAltfeed(null)).toBe(false);
    expect(KA.istAltfeed("feed")).toBe(false);
  });

  it("ICS-Export maskiert RFC-5545-Sonderzeichen und nutzt deterministisches DTSTAMP; Altlink-Bereinigung ab +90 Tage", async () => {
    const kalMod = await import("../server/funktionen/kalender.mjs");
    const m = mandant("m-kal", "Haus Nord, Test; EG");
    const termine = KF.feedTermine(m, "ma1", "2027-02-01", 2);
    expect(termine.length).toBeGreaterThan(0);
    expect(termine.every((t) => kalMod.terminFehler(t) === null)).toBe(true);
    const ics = kalMod.baueICS(m.name, termine, new Date("2027-01-31T12:00:00Z"));
    expect(ics).toContain("X-WR-CALNAME:Dienstplan Haus Nord\\, Test\\; EG\r\n");
    expect(ics).toContain("SUMMARY:Frueh\\, kurz\\; Team\r\n");
    expect(ics).toContain("LOCATION:Bau A\\; 1. OG\\nRaum 2\r\n");
    expect(ics).toContain("DTSTAMP:20270131T120000Z\r\n");
    expect(FH.feedHerkunftAus({ herkunft: { art: "account", accountId: "acc1", generation: 1, epoche: 2 } }))
      .toEqual({ art: "account", accountId: "acc1", generation: 1, epoche: 2 });
    expect(FH.feedHerkunftAus({ herkunft: { art: "account", accountId: "acc1", generation: 1, epoche: 0 } })).toBeNull();

    process.env.CENTRIC_KALENDER_UMSTELLUNG_BETRIEBE = "r-kal-w10/m-kal=2027-02-01";
    expect(KA.altlinkBereinigenAb({ bestand: "r-kal-w10", mandantId: "m-kal" }))
      .toEqual({ stichtag: "2027-02-01", ab: "2027-05-02" });
    expect(KA.altlinkBereinigenAb({ bestand: "r-kal-w10", mandantId: "m-kal", herkunft: { art: "code", konto: "x" } })).toBeNull();

    const raum = "r-kal-w10";
    await B.bestandSchreiben(store, raum, { version: 9, mandanten: [m] }, { durch: "W10" });
    const ma = await codeMit2FA("W10K-ALEN-0001", { bestand: raum, rolle: "mitarbeiter", person: "ma1", betrieb: 0, mandantId: "m-kal" });
    const um = await http(kalenderH, "/kalender/umstellung", { token: ma.token });
    expect(um.status, um.text).toBe(200);
    expect(um.json.stichtag).toBe("2027-02-01");
    expect(um.json).not.toHaveProperty("betriebAltLinks");

    const ein = await http(kalenderH, "/kalender/einrichten", { methode: "POST", token: ma.token, rumpf: {} });
    expect(ein.status, ein.text).toBe(200);
    const fKey = `feed:${sha256(ein.json.geheim)}`;
    const eintrag = await store.get(fKey, { type: "json" });
    delete eintrag.herkunft;
    await store.setJSON(fKey, eintrag);
    expect((await http(kalenderH, `/kalender/feed/${ein.json.geheim}.ics`)).status).toBe(200);

    // Nach Stichtag: 404, ohne Loeschung vor Tag 90
    vi.useFakeTimers({ toFake: ["Date"], now: new Date("2027-02-01T12:00:00Z") });
    expect((await http(kalenderH, `/kalender/feed/${ein.json.geheim}.ics`)).status).toBe(404);
    expect(await store.get(fKey, { type: "json" })).toBeTruthy();

    // Vorschau zählt ohne zu löschen; Reihenfolge beim Entfernen: feedperson: & feeddaten: vor feed:
    const vermerk = { fehler: [], kalenderAltlinksFaellig: 0, kalenderAltlinksBereinigt: 0, kalenderAltlinksZurueckgehalten: 0 };
    await KA.altlinksBereinigen(store, { heute: "2027-05-02", loeschen: false, vermerk });
    expect(vermerk.kalenderAltlinksFaellig).toBe(1);
    expect(vermerk.kalenderAltlinksBereinigt).toBe(0);
    expect(await store.get(fKey, { type: "json" })).toBeTruthy();

    // Entfernen bei echtem Hash: feedperson:-Index und feeddaten: werden vor feed: entfernt
    const h = sha256(ein.json.geheim);
    await store.setJSON(`feeddaten:${h}`, { alt: true });
    const reih = [];
    const echtDelete = store.delete.bind(store);
    const traceStore = new Proxy(store, {
      get(target, prop) {
        if (prop === "delete") return async (key) => { reih.push(key); return echtDelete(key); };
        const v = target[prop];
        return typeof v === "function" ? v.bind(target) : v;
      },
    });
    await KA.altlinkEntfernen(traceStore, h, eintrag);
    expect(reih.at(-1)).toBe(fKey);
    expect(reih.indexOf(`feeddaten:${h}`)).toBeLessThan(reih.indexOf(fKey));
    expect(reih.some((k) => k.startsWith(`feedperson:${raum}:m-kal:ma1`))).toBe(true);
  });
});

describe("04.01: Betreiberkonsole (Mandanten, Neuanlage, Selbststarts, Kundenraumschutz)", () => {
  it("erzwingt Betreiber-Rolle auf /api/bestand-anlegen, prueft S-7-Kennungen und schuetzt bestehende Kundenraeume", async () => {
    const raum = "r-w10-0401-basis";
    await B.bestandSchreiben(store, raum, { version: 9, mandanten: [mandant("m-b1", "Alpha W10")] }, { durch: "W10" });
    const lt = await codeMit2FA("W10A-LEIT-0001", { bestand: raum, rolle: "leitung", person: "lt1", betrieb: 0, mandantId: "m-b1" });
    const be = await codeMit2FA("W10A-BETR-0001", { bestand: raum, rolle: "betreiber" });

    expect((await http(datenH, "/api/bestand-anlegen", {
      methode: "POST", token: lt.token, rumpf: { neu: true, vorlage: "leer", name: "Verboten", branche: "pflege" },
    })).status).toBe(403);

    const neu = await http(datenH, "/api/bestand-anlegen", {
      methode: "POST", token: be.token, rumpf: { neu: true, vorlage: "leer", name: "Neu W10 Pflege", branche: "pflege" },
    });
    expect(neu.status, neu.text).toBe(200);
    expect(neu.json.bestand).toMatch(/^r-/);

    // S-7: explizite t-Kennung fuer Betreibercode abgewiesen
    const s7 = await http(einrichtenH, "/einrichten", {
      methode: "POST", token: ADMIN, rumpf: { name: "Testbetrieb", bestand: "t-verboten-w10", rolle: "betreiber" },
    });
    expect(s7.status).toBe(400);

    // Kundenraumschutz: bestehender Raum mit Zugangscode sperrt weitere Kundenzugaenge
    const kSperre = await http(einrichtenH, "/einrichten", {
      methode: "POST", token: ADMIN, rumpf: { name: "Unerlaubt", bestand: raum, rolle: "leitung", betrieb: 0 },
    });
    expect(kSperre.status).toBe(409);
    expect(kSperre.json.grund).toBe("kundenraum_gesperrt");

    // /einrichten/uebersicht liefert Raumstand ohne Codes
    const ueb = await http(einrichtenH, `/einrichten/uebersicht?bestand=${raum}`, { token: ADMIN });
    expect(ueb.status, ueb.text).toBe(200);
    expect(ueb.text).not.toContain(lt.code);

    // GET /lage liefert selbststarts & verwalterablauf nur fuer Betreiber (403 fuer Leitung)
    expect((await http(lageH, "/lage", { token: lt.token })).status).toBe(403);
    const lage = await http(lageH, "/lage", { token: be.token });
    expect(lage.status, lage.text).toBe(200);
    expect(Array.isArray(lage.json.selbststarts)).toBe(true);
    expect(lage.json.verwalterablauf).toBeTruthy();
  });
});

describe("04.03: Einrichtungs- & Supportzugriff (Fail-Closed-Haertung)", () => {
  it("weist nicht-textuelle Eingaben in Supportzugriff-Validatoren ab", () => {
    expect(S.zweckPruefen({}).ok).toBe(false);
    expect(S.zweckPruefen(["Pruefung der Konfiguration"]).ok).toBe(false);
    expect(S.umfangPruefen([["konfiguration"]]).ok).toBe(false);
    expect(S.berechtigungPruefen(["sup-alpha-01"]).ok).toBe(false);
    expect(S.supportfallIdPruefen(["SUP-001"]).ok).toBe(false);
    expect(S.zweckPruefen("Pruefung der allgemeinen Schichtstruktur").ok).toBe(true);
    expect(S.umfangPruefen(["konfiguration"]).ok).toBe(true);
  });

  it("supportEinsichtLesen schliesst fail-closed mit 503, wenn die Pflichtmitteilung an die Leitung nicht gespeichert wird", async () => {
    const raum = "r-w10-0403-sup";
    await B.bestandSchreiben(store, raum, { version: 9, mandanten: [mandant("m-s1", "Klinik W10")] }, { durch: "W10" });
    const be = await codeMit2FA("W10S-BETR-0001", { bestand: raum, rolle: "betreiber" });
    const grant = await S.supportGrantErstellen({
      store,
      raum,
      mandantId: "m-s1",
      freigeber: { personId: "lt1", kennung: "lt1-kennung", rolle: "leitung" },
      supportfallId: "SUP-W10-FAIL",
      berechtigung: be.schluessel,
      zweck: "Pruefung der Schichtstruktur und Einstellungen",
      umfang: ["konfiguration"],
      dauerMs: 3600_000,
    });

    // Direkter Konflikttest analog W62/W20: bestandSchreiben liefert { ok: false, grund: "konflikt" } -> fail-closed 503
    vi.resetModules();
    vi.doMock("../server/lib/bestand.mjs", async () => {
      const echt = await vi.importActual("../server/lib/bestand.mjs");
      return {
        ...echt,
        bestandSchreiben: vi.fn(async () => ({ ok: false, grund: "konflikt", streit: ["kern"] })),
      };
    });
    try {
      const sMock = await import("../server/lib/supportzugriff.mjs");
      await expect(sMock.supportEinsichtLesen({
        store,
        raum,
        mandantId: "m-s1",
        grantId: grant.id,
        betreiberSitzung: { rolle: "betreiber", konto: be.schluessel },
      })).rejects.toMatchObject({ status: 503, code: "MITTEILUNG_FEHLER" });
    } finally {
      vi.doUnmock("../server/lib/bestand.mjs");
      vi.resetModules();
    }

    // Zugriffszaehler wurde nicht erhoeht, Grant bleibt widerrufbar
    const liste = await S.supportGrantsAuflisten({ store, raum, mandantId: "m-s1" });
    expect(liste.grants.find((g) => g.id === grant.id).zugriffsZaehler).toBe(0);

    const wid = await S.supportGrantWiderrufen({
      store, raum, mandantId: "m-s1", grantId: grant.id,
      akteur: { personId: "lt1", kennung: "lt1-kennung", rolle: "leitung" },
    });
    expect(wid.status).toBe("widerrufen");
  });

  it("Einrichtungszugriff: Genehmigung -> 4h-Grenze -> Uebergabe sperrt Betreiber sofort (403)", async () => {
    const t0 = Date.parse("2027-05-01T08:00:00.000Z");
    EZ._uhrSetzen(() => t0);
    const raum = "r-w10-0403-ez";
    await B.bestandSchreiben(store, raum, { version: 9, mandanten: [mandant("m-ez1", "EZ Betrieb W10")] }, { durch: "W10" });
    const be = await codeMit2FA("W10E-BETR-0001", { bestand: raum, rolle: "betreiber" });
    const lt = await codeMit2FA("W10E-LEIT-0001", { bestand: raum, rolle: "leitung", person: "lt1", betrieb: 0, mandantId: "m-ez1" });

    const req = await http(ezH, "/api/einrichtungszugriff/anfragen", {
      methode: "POST", token: be.token, rumpf: { raum, mandantId: "m-ez1", grund: "Ersteinrichtung Personal", zweifaktor: be.totp() },
    });
    expect(req.status, req.text).toBe(201);
    const id = req.json.vorgang.id;

    const gen = await http(ezH, "/api/einrichtungszugriff/entscheiden", {
      methode: "POST", token: lt.token, rumpf: { id, zustimmen: true },
    });
    expect(gen.status, gen.text).toBe(200);
    expect(gen.json.vorgang.status).toBe("aktiv");
    expect(Date.parse(gen.json.vorgang.gueltigBisIso) - t0).toBe(4 * 3600_000);

    const ueb = await http(ezH, "/api/einrichtungszugriff/uebergeben", {
      methode: "POST", token: be.token, rumpf: { id, zweifaktor: be.totp() },
    });
    expect(ueb.status, ueb.text).toBe(200);
    expect(ueb.json.vorgang.zugriffAktiv).toBe(false);

    const nachUeb = await http(ezH, "/api/einrichtungszugriff/rollen", {
      methode: "POST", token: be.token, rumpf: { id, rollen: {}, zweifaktor: be.totp() },
    });
    expect(nachUeb.status).toBe(403);
    expect((await http(supportH, "/api/support-einsicht", { methode: "POST", token: be.token, rumpf: {} })).status).toBe(405);
  });
});

describe("05.04: Verwalterschluessel & Umgebungsbericht", () => {
  it("begrenzt neue Schluessel auf 90 Tage, blockiert Selbstsperre-Umgehung & Praefix-Massensperre und leakt keine Secrets", async () => {
    const v1 = await http(einrichtenH, "/einrichten/verwalter", {
      methode: "POST", token: ADMIN, rumpf: { neuerName: "Verwalter Eins W10", tage: 365 },
    });
    const v2 = await http(einrichtenH, "/einrichten/verwalter", {
      methode: "POST", token: ADMIN, rumpf: { neuerName: "Verwalter Zwei W10", tage: 15 },
    });
    expect(v1.status).toBe(200);
    expect(v2.status).toBe(200);
    const laufzeitTage = (Date.parse(v1.json.laeuftAb) - Date.now()) / 86400000;
    expect(laufzeitTage).toBeGreaterThan(89);
    expect(laufzeitTage).toBeLessThanOrEqual(90.01);

    const vollHashV1 = sha256(v1.json.schluessel);
    // Selbstsperre-Umgehung per Grossschreibung oder laengerem Praefix (12 Hex-Zeichen) -> 400
    expect((await http(einrichtenH, "/einrichten/verwalter", {
      methode: "DELETE", token: v1.json.schluessel, rumpf: { kennung: v1.json.kennung.toUpperCase() },
    })).status).toBe(400);
    expect((await http(einrichtenH, "/einrichten/verwalter", {
      methode: "DELETE", token: v1.json.schluessel, rumpf: { kennung: vollHashV1.slice(0, 12) },
    })).status).toBe(400);

    // Kurzes Hex-Praefix darf keinen Schluessel sperren (weder eigenen noch fremden)
    const kurzPraefix = await http(einrichtenH, "/einrichten/verwalter", {
      methode: "DELETE", token: v1.json.schluessel, rumpf: { kennung: vollHashV1.slice(0, 2) },
    });
    expect(kurzPraefix.status).toBe(200);
    expect(kurzPraefix.json.gesperrt).toBe(0);
    expect(await V.verwalterPruefen(store, v1.json.schluessel)).toBeTruthy();
    expect(await V.verwalterPruefen(store, v2.json.schluessel)).toBeTruthy();

    // Umgebungsbericht zeigt Booleans/Warnungen, niemals Geheimwerte
    process.env.CENTRIC_KALENDER_UMSTELLUNG_BETRIEBE = "kaputt";
    const umg = await http(einrichtenH, "/einrichten/umgebung", { token: v1.json.schluessel });
    expect(umg.status, umg.text).toBe(200);
    expect(umg.json.umgebung.pfeffer).toBe(true);
    expect(umg.json.inOrdnung).toBe(false);
    expect(umg.json.warnungen.some((w) => w.includes("CENTRIC_KALENDER_UMSTELLUNG_BETRIEBE"))).toBe(true);
    expect(umg.text).not.toContain(PFEFFER);
    expect(umg.text).not.toContain(ADMIN);
    expect(umg.text).not.toContain(v1.json.schluessel);

    // Aufraeumen: v2 sperren, danach sofort 401
    const sperre = await http(einrichtenH, "/einrichten/verwalter", {
      methode: "DELETE", token: ADMIN, rumpf: { kennung: v2.json.kennung },
    });
    expect(sperre.status).toBe(200);
    expect(sperre.json.gesperrt).toBe(1);
    expect((await http(einrichtenH, "/einrichten/umgebung", { token: v2.json.schluessel })).status).toBe(401);
  });
});

describe("63: Pilotkundenverwaltung (60 Tage, keine Auto-Umwandlung, Eindeutigkeit)", () => {
  it("setzt 60 kostenlose Pilottage vs. 30 regulaer durch, ohne automatische Umwandlung nach Tag 60", () => {
    expect(TB.TESTTAGE).toBe(30);
    expect(TB.PILOT_FREITAGE).toBe(60);
    expect(TB.testphaseZustand({ istPilot: true, startDatum: "2027-01-01", stichtag: "2027-01-01" }))
      .toMatchObject({ aktiv: true, abgelaufen: false, tagNr: 1, restTage: 59, automatischeUmwandlung: false });
    expect(TB.testphaseZustand({ istPilot: true, startDatum: "2027-01-01", stichtag: "2027-03-01" }))
      .toMatchObject({ aktiv: true, abgelaufen: false, tagNr: 60, restTage: 0, automatischeUmwandlung: false });
    expect(TB.testphaseZustand({ istPilot: true, startDatum: "2027-01-01", stichtag: "2027-03-02" }))
      .toMatchObject({ aktiv: false, abgelaufen: true, tagNr: 61, restTage: 0, automatischeUmwandlung: false });

    const eingabe = {
      tarif: "enterprise",
      planer: 6,
      standortPersonen: [80, 60, 40, 20],
      pakete: ["sicherheit", "pflege"],
      intelligence: "smart",
    };
    const tag60 = PR.preisRechnen(PR.PREISVERSION_2027, {
      ...eingabe,
      testphase: { istPilot: true, startDatum: "2027-01-01", stichtag: "2027-03-01" },
    });
    expect(tag60.gesamt).toBe(0);
    const tag61 = PR.preisRechnen(PR.PREISVERSION_2027, {
      ...eingabe,
      testphase: { istPilot: true, startDatum: "2027-01-01", stichtag: "2027-03-02" },
    });
    expect(tag61.gesamt).toBe(0);
    expect(tag61.testphase).toMatchObject({ status: "klaerung_erforderlich", automatischeUmwandlung: false });

    // Pilotrabatt: max. 10, 20 % fuer 12 Monate, nicht kumuliert mit 10 % Jahresvorauszahlung
    const mitRabatt = PR.preisRechnen(PR.PREISVERSION_2027, {
      tarif: "pro",
      planer: 2,
      standortPersonen: [50],
      zahlweise: "jahr",
      pilotrabatt: { nummer: 1, seit: "2027-03-02" },
      stichtag: "2027-03-15",
    });
    expect(mitRabatt.rabatt).toMatchObject({ art: "pilot", prozent: 20 });
    expect(IB.pilotNummernDoppeltGlobal([
      { raum: "r1", mandanten: [{ id: "m1", preisgestaltung: { pilotrabatt: { nummer: 1 } } }] },
      { raum: "r2", mandanten: [{ id: "m2", preisgestaltung: { pilotrabatt: { nummer: 1 } } }] },
    ])).toMatchObject({ nummer: 1, erst: { raum: "r1", mandantId: "m1" }, zweit: { raum: "r2", mandantId: "m2" } });

    // Serverregel Pilot-Ende + Pilotmodus-Validierung
    const altPg = { pilot: { seit: "2027-01-01", von: "Betreiber", grund: "Pilotprogramm" }, pilotModus: "fuehrend" };
    expect(PS.pilotModusFehler({ preisgestaltung: { pilot: altPg.pilot, pilotModus: "falsch" } }, null)).toMatch(/fuehrend/);
    const beendet = PS.pilotNachServerregel({}, altPg, "2027-03-02");
    expect(beendet.pilot).toBeUndefined();
    expect(beendet.pilotModus).toBeUndefined();
    expect(beendet.pilotHistorie).toEqual([{ seit: "2027-01-01", bis: "2027-03-02", von: "Betreiber", grund: "Pilotprogramm" }]);
    expect(PS.pilotImZeitraum({ preisgestaltung: beendet }, "2027-02-01")).toBe(true);
    expect(PS.pilotImZeitraum({ preisgestaltung: beendet }, "2027-04-01")).toBe(false);
  });
});
