/* ==========================================================================
   P31 W17 — `64-V4-A` Vertragsannahme-Anker-Prüfhelfer & `66` PSP-Webhook
   Fail-closed Unit- und Kantentests:
     - ZERO echte PSP-Aufrufe, ZERO echte Abbuchungen, ZERO statische Secrets
     - Alle synthetischen Geheimnisse werden dynamisch per `.join("-")` erzeugt
   ========================================================================== */
// zeit-ok: Uhr für deterministische Tests festgesetzt (nur Date / explizite Zeitstempel).
import { describe, it, expect, beforeAll, afterAll, afterEach, vi } from "vitest";
import { createHmac } from "node:crypto";
import { execFileSync } from "node:child_process";
import { mkdtemp, rm, readFile, writeFile, chmod, symlink } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const WURZEL = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const PRUEF_CLI = path.join(WURZEL, "server", "lib", "vertragsannahme-anker-pruef.mjs");

const START_ZEIT = "2026-12-25T19:00:00.000Z";
const START_SEK = Math.floor(Date.parse(START_ZEIT) / 1000);

const TEST_PFEFFER = ["synth", "p31", "w17", "anker", "0".repeat(12)].join("-");
const TEST_PFEFFER_ALT = ["synth", "p31", "w17", "anders", "9".repeat(12)].join("-");
const TEST_HOOK_GEHEIMNIS = ["synth", "p31", "w17", "hook", "1".repeat(16)].join("-");
const TEST_HOOK_SCHWACH = ["kurz", "123"].join("-");

const FREI_SYNTH = {
  fassung: "SYNTH-W17-V1",
  dokumente: [
    { id: "agb", sha256: "a".repeat(64) },
    { id: "avv", sha256: "b".repeat(64) },
  ],
};

let HOOK, ANKER, PRUEF, VA, VS, ZHT, ZA;
/** @type {string[]} */
const tempDirs = [];

function speicherAttrappe() {
  const daten = new Map();
  return {
    daten,
    async get(key) { return daten.has(key) ? structuredClone(daten.get(key)) : null; },
    async setJSON(key, val) { daten.set(key, structuredClone(val)); },
    async delete(key) { daten.delete(key); },
    async list({ prefix = "" } = {}) {
      return { blobs: [...daten.keys()].filter((k) => k.startsWith(prefix)).sort().map((key) => ({ key })) };
    },
  };
}

async function neuesVerz(name) {
  const d = await mkdtemp(path.join(tmpdir(), `centric-p31-w17-${name}-`));
  await chmod(d, 0o700);
  tempDirs.push(d);
  return d;
}

function aktiverVertrag(raum, mandantId) {
  const v0 = VS.vertragAnlegen({ raum, mandantId, heute: "2026-11-01", durch: "betreiber-synth" }).vertrag;
  return VS.statusWechseln(v0, {
    nach: "aktiv",
    am: "2026-11-01",
    heute: "2026-11-01",
    durch: "betreiber-synth",
    vertragsbeginn: "2026-11-01",
  }).vertrag;
}

function ketteAnnahme(basis, am = START_ZEIT) {
  VA.unterlagenFuerPruefungen(FREI_SYNTH);
  const r = VA.annehmen(basis, {
    person: "leitung-synth-w17",
    am,
    fassung: FREI_SYNTH.fassung,
    dokumente: FREI_SYNTH.dokumente,
    vertretungsberechtigt: true,
  });
  if (!r.ok) throw new Error(`annehmen fehlgeschlagen: ${r.code}`);
  return r.kette;
}

function ketteKuendigung(basis, vertrag, am, heute) {
  const r = VA.kuendigen(basis, {
    person: "leitung-synth-w17",
    am,
    heute,
    vertrag,
    jahresAb: null,
    vertretungsberechtigt: true,
  });
  if (!r.ok) throw new Error(`kuendigen fehlgeschlagen: ${r.code}`);
  return r.kette;
}

function signiere(rohtext, zeitstempelSek, geheimnis = TEST_HOOK_GEHEIMNIS) {
  return createHmac("sha256", geheimnis).update(`${zeitstempelSek}.${rohtext}`, "utf8").digest("hex");
}

function baueWebhookRequest(body, {
  method = "POST",
  contentType = "application/json; charset=utf-8",
  zeitstempelSek = START_SEK,
  signatur = undefined,
  extraHeaders = {},
} = {}) {
  const headers = new Headers();
  if (contentType !== null) headers.set("content-type", contentType);
  if (zeitstempelSek !== null) headers.set(HOOK.PSP_WEBHOOK_ZEITSTEMPEL_KOPF, String(zeitstempelSek));
  if (typeof body === "string") {
    const sig = signatur === undefined ? signiere(body, zeitstempelSek ?? START_SEK) : signatur;
    if (sig !== null) headers.set(HOOK.PSP_WEBHOOK_SIGNATUR_KOPF, sig);
  } else if (signatur) {
    headers.set(HOOK.PSP_WEBHOOK_SIGNATUR_KOPF, signatur);
  }
  for (const [k, v] of Object.entries(extraHeaders)) headers.set(k, v);
  return new Request("https://beispiel.invalid/api/psp-webhook", {
    method,
    headers,
    body: method === "GET" || method === "HEAD" ? undefined : body,
  });
}

beforeAll(async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date(START_ZEIT));
  HOOK = await import("../server/funktionen/psp-webhook.mjs");
  ANKER = await import("../server/lib/vertragsannahme-anker.mjs");
  PRUEF = await import("../server/lib/vertragsannahme-anker-pruef.mjs");
  VA = await import("../server/lib/vertragsannahme.mjs");
  VS = await import("../server/lib/vertragsstatus.mjs");
  ZHT = await import("../server/lib/zahlungs-http-transport.mjs");
  ZA = await import("../server/lib/zahlungsadapter.mjs");
});

afterEach(async () => {
  vi.setSystemTime(new Date(START_ZEIT));
  VA.unterlagenFuerPruefungen(null);
  delete process.env.CENTRIC_PSP_WEBHOOK_AN;
  delete process.env.CENTRIC_PSP_WEBHOOK_GEHEIMNIS;
  delete process.env.CENTRIC_PFEFFER;
  delete process.env.CENTRIC_ZUSTAND;
  delete process.env.CENTRIC_DATEN;
  for (const d of tempDirs.splice(0)) await rm(d, { recursive: true, force: true });
});

afterAll(() => {
  vi.useRealTimers();
});

describe("66 PSP-Webhook: fail-closed Guard, Signatur, Replay & Idempotenz", () => {
  it("Schutzkonstanten bleiben hart gesperrt und config.aktiv() ist standardmäßig false", () => {
    expect(ZA.LIVE_ZAHLUNG_FREIGEGEBEN).toBe(false);
    expect(ZA.BUCHUNG_AKTIV).toBe(false);
    expect(HOOK.config.path).toBe("/api/psp-webhook");
    expect(HOOK.config.aktiv()).toBe(false);
    expect(HOOK.pspWebhookAktiv({})).toBe(false);
    expect(HOOK.pspWebhookAktiv({ CENTRIC_PSP_WEBHOOK_AN: "0" })).toBe(false);
    expect(HOOK.pspWebhookAktiv({ CENTRIC_PSP_WEBHOOK_AN: "true" })).toBe(false);
    expect(HOOK.pspWebhookAktiv({ CENTRIC_PSP_WEBHOOK_AN: "1" })).toBe(true);
  });

  it("gibt 404 zurück, wenn CENTRIC_PSP_WEBHOOK_AN !== '1' (auch bei gültiger Signatur)", async () => {
    const body = JSON.stringify({ ereignisId: "evt-off-1", typ: "bezahlt" });
    const req = baueWebhookRequest(body);
    const res = await HOOK.default(req);
    expect(res.status).toBe(404);
    const json = await res.json();
    expect(json).toEqual({ ok: false, code: "NICHT_AKTIV", fehler: "Nicht gefunden." });
  });

  it("gibt 405 für Nicht-POST-Methoden zurück", async () => {
    const req = baueWebhookRequest(undefined, { method: "GET", zeitstempelSek: null });
    const res = await HOOK.pspWebhookBehandeln(req, {
      env: { CENTRIC_PSP_WEBHOOK_AN: "1", CENTRIC_PSP_WEBHOOK_GEHEIMNIS: TEST_HOOK_GEHEIMNIS },
    });
    expect(res.status).toBe(405);
    expect(res.headers.get("allow")).toBe("POST");
  });

  it("gibt 503 bei fehlendem oder zu schwachem Webhook-Geheimnis zurück und leakt nichts", async () => {
    const logs = [];
    const body = JSON.stringify({ ereignisId: "evt-nosecret-1", typ: "bezahlt" });
    for (const geheimnis of ["", "   ", TEST_HOOK_SCHWACH]) {
      const res = await HOOK.pspWebhookBehandeln(baueWebhookRequest(body), {
        env: { CENTRIC_PSP_WEBHOOK_AN: "1" },
        geheimnis,
        audit: (e) => logs.push(e),
      });
      expect(res.status).toBe(503);
      const text = await res.text();
      expect(text).not.toContain(TEST_HOOK_SCHWACH);
    }
    expect(JSON.stringify(logs)).not.toContain(TEST_HOOK_SCHWACH);
  });

  it("weist falschen Content-Type mit 415 und zu großen Rumpf mit 413 ab", async () => {
    const env = { CENTRIC_PSP_WEBHOOK_AN: "1", CENTRIC_PSP_WEBHOOK_GEHEIMNIS: TEST_HOOK_GEHEIMNIS };
    const body = JSON.stringify({ ereignisId: "evt-ct-1", typ: "bezahlt" });
    const r415 = await HOOK.pspWebhookBehandeln(
      baueWebhookRequest(body, { contentType: "text/plain" }),
      { env, jetztSek: START_SEK },
    );
    expect(r415.status).toBe(415);

    const r415b = await HOOK.pspWebhookBehandeln(
      baueWebhookRequest(body, { contentType: "application/json-patch+json" }),
      { env, jetztSek: START_SEK },
    );
    expect(r415b.status).toBe(415);

    const gross = JSON.stringify({ ereignisId: "evt-big-1", typ: "bezahlt", pad: "x".repeat(HOOK.PSP_WEBHOOK_MAX_BYTES) });
    const r413 = await HOOK.pspWebhookBehandeln(
      baueWebhookRequest(gross),
      { env, jetztSek: START_SEK },
    );
    expect(r413.status).toBe(413);

    const r413Header = await HOOK.pspWebhookBehandeln(
      baueWebhookRequest(body, { extraHeaders: { "content-length": String(HOOK.PSP_WEBHOOK_MAX_BYTES + 1) } }),
      { env, jetztSek: START_SEK },
    );
    expect(r413Header.status).toBe(413);
  });

  it("lehnt fehlenden/abgelaufenen Zeitstempel, ungültiges Signaturformat und manipulierte Signatur mit 403 ab", async () => {
    const logs = [];
    const env = { CENTRIC_PSP_WEBHOOK_AN: "1", CENTRIC_PSP_WEBHOOK_GEHEIMNIS: TEST_HOOK_GEHEIMNIS };
    const body = JSON.stringify({ ereignisId: "evt-sig-1", typ: "bezahlt" });

    const rOhneZeit = await HOOK.pspWebhookBehandeln(
      baueWebhookRequest(body, { zeitstempelSek: null }),
      { env, jetztSek: START_SEK, audit: (e) => logs.push(e) },
    );
    expect(rOhneZeit.status).toBe(403);

    const rAlt = await HOOK.pspWebhookBehandeln(
      baueWebhookRequest(body, { zeitstempelSek: START_SEK - 301 }),
      { env, jetztSek: START_SEK, audit: (e) => logs.push(e) },
    );
    expect(rAlt.status).toBe(403);
    expect((await rAlt.json()).code).toBe("ZEITFENSTER_ABGELAUFEN");

    const rZukunft = await HOOK.pspWebhookBehandeln(
      baueWebhookRequest(body, { zeitstempelSek: START_SEK + 301 }),
      { env, jetztSek: START_SEK, audit: (e) => logs.push(e) },
    );
    expect(rZukunft.status).toBe(403);

    const rFormat = await HOOK.pspWebhookBehandeln(
      baueWebhookRequest(body, { signatur: "keine-hex-signatur" }),
      { env, jetztSek: START_SEK, audit: (e) => logs.push(e) },
    );
    expect(rFormat.status).toBe(403);

    const falschSig = signiere(body, START_SEK, ["anderes", "geheimnis", "p31", "w17", "2".repeat(16)].join("-"));
    const rFalsch = await HOOK.pspWebhookBehandeln(
      baueWebhookRequest(body, { signatur: falschSig }),
      { env, jetztSek: START_SEK, audit: (e) => logs.push(e) },
    );
    expect(rFalsch.status).toBe(403);
    const jsonFalsch = await rFalsch.json();
    expect(jsonFalsch.code).toBe("SIGNATUR_UNGUELTIG");
    expect(JSON.stringify(jsonFalsch)).not.toContain(TEST_HOOK_GEHEIMNIS);
    expect(JSON.stringify(jsonFalsch)).not.toContain(falschSig);
    expect(JSON.stringify(logs)).not.toContain(TEST_HOOK_GEHEIMNIS);
    expect(JSON.stringify(logs)).not.toContain(falschSig);
  });

  it("weist leeren Rumpf, kaputtes JSON, Prototyp-Schlüssel, ungültige ID/Typ und Tiefenüberschreitung mit 400 ab", async () => {
    const env = { CENTRIC_PSP_WEBHOOK_AN: "1", CENTRIC_PSP_WEBHOOK_GEHEIMNIS: TEST_HOOK_GEHEIMNIS };
    const faelle = [
      "",
      "{nicht-json",
      "[]",
      JSON.stringify({ typ: "bezahlt" }),
      JSON.stringify({ ereignisId: "ungueltig leerzeichen", typ: "bezahlt" }),
      JSON.stringify({ ereignisId: "evt-typ-1", typ: "unbekannt" }),
      JSON.stringify({ ereignisId: "evt-betrag-1", typ: "bezahlt", betragCent: -1 }),
      `{"ereignisId":"evt-proto-1","typ":"bezahlt","__proto__":{"x":1}}`,
      `{"ereignisId":"evt-tief-1","typ":"bezahlt","x":${"[".repeat(70)}0${"]".repeat(70)}}`,
    ];
    for (const body of faelle) {
      const res = await HOOK.pspWebhookBehandeln(
        baueWebhookRequest(body),
        { env, jetztSek: START_SEK, idempotenzSpeicher: HOOK.erzeugeIdempotenzSpeicher() },
      );
      expect(res.status, body.slice(0, 60)).toBe(400);
    }
  });

  it("akzeptiert gültige Signatur ohne echte Netzaufrufe (202 LIVE_GESPERRT), ist idempotent (200 Duplikat) und loggt keine Secrets", async () => {
    const logs = [];
    const env = { CENTRIC_PSP_WEBHOOK_AN: "1", CENTRIC_PSP_WEBHOOK_GEHEIMNIS: TEST_HOOK_GEHEIMNIS };
    const idempotenz = HOOK.erzeugeIdempotenzSpeicher();
    const fetchSpy = vi.spyOn(globalThis, "fetch").mockImplementation(() => {
      throw new Error("Echter Netzaufruf ist verboten!");
    });
    try {
      const body = JSON.stringify({
        ereignisId: "evt-ok-1",
        typ: "bezahlt",
        mandantId: "mandant-synth-1",
        einzugId: "einzug-synth-1",
        betragCent: 4900,
      });
      const r1 = await HOOK.pspWebhookBehandeln(baueWebhookRequest(body), {
        env,
        jetztSek: START_SEK,
        idempotenzSpeicher: idempotenz,
        audit: (e) => logs.push(e),
      });
      expect(r1.status).toBe(202);
      const j1 = await r1.json();
      expect(j1).toEqual({
        ok: true,
        angenommen: true,
        verarbeitet: false,
        duplikat: false,
        ereignisId: "evt-ok-1",
        typ: "bezahlt",
        code: "LIVE_GESPERRT",
        liveZahlungFreigegeben: false,
        buchungAktiv: false,
      });

      const r2 = await HOOK.pspWebhookBehandeln(baueWebhookRequest(body), {
        env,
        jetztSek: START_SEK + 5,
        idempotenzSpeicher: idempotenz,
        audit: (e) => logs.push(e),
      });
      expect(r2.status).toBe(200);
      const j2 = await r2.json();
      expect(j2.duplikat).toBe(true);
      expect(j2.code).toBe("EREIGNIS_BEREITS_VERARBEITET");
      expect(fetchSpy).not.toHaveBeenCalled();
      expect(JSON.stringify(logs)).not.toContain(TEST_HOOK_GEHEIMNIS);
    } finally {
      fetchSpy.mockRestore();
    }
  });

  it("erkennt parallele Doppelanfragen (409) und leitet an injizierten Test-Adapter ohne Geheimnis-Leak weiter", async () => {
    const env = { CENTRIC_PSP_WEBHOOK_AN: "1", CENTRIC_PSP_WEBHOOK_GEHEIMNIS: TEST_HOOK_GEHEIMNIS };
    const idempotenz = HOOK.erzeugeIdempotenzSpeicher();
    const inArbeit = new Set(["evt-parallel-1"]);
    const bodyParallel = JSON.stringify({ ereignisId: "evt-parallel-1", typ: "eingereicht" });
    const r409 = await HOOK.pspWebhookBehandeln(baueWebhookRequest(bodyParallel), {
      env,
      jetztSek: START_SEK,
      idempotenzSpeicher: idempotenz,
      inArbeit,
    });
    expect(r409.status).toBe(409);

    const gesehenBodies = [];
    const mockAdapter = ZHT.erzeugePspHttpAdapter({
      anbieterId: "psp-synth-test",
      basisUrl: "https://psp.beispiel.invalid",
      apiSchluessel: ["synth", "api", "key", "w17", "3".repeat(16)].join("-"),
      testModusNurPruefung: true,
      fetchFn: async (_url, init) => {
        gesehenBodies.push(init && init.body ? String(init.body) : "");
        return new Response(JSON.stringify({ akzeptiert: true }), { status: 200 });
      },
    });
    const bodyMock = JSON.stringify({
      ereignisId: "evt-mock-1",
      typ: "ruecklastschrift",
      mandantId: "mandant-synth-2",
    });
    const r200 = await HOOK.pspWebhookBehandeln(baueWebhookRequest(bodyMock), {
      env,
      jetztSek: START_SEK,
      idempotenzSpeicher: idempotenz,
      adapter: mockAdapter,
    });
    expect(r200.status).toBe(200);
    expect((await r200.json()).verarbeitet).toBe(true);
    expect(gesehenBodies).toHaveLength(1);
    expect(gesehenBodies[0]).not.toContain(TEST_HOOK_GEHEIMNIS);

    // Transientes Fehlschlagen darf die ereignisId nicht blockieren
    const fehlerAdapter = {
      async ereignisVerarbeiten() {
        return { ok: false, code: "PSP_NICHT_VERFUEGBAR" };
      },
    };
    const bodyRetry = JSON.stringify({ ereignisId: "evt-retry-1", typ: "fehlgeschlagen" });
    const r503 = await HOOK.pspWebhookBehandeln(baueWebhookRequest(bodyRetry), {
      env,
      jetztSek: START_SEK,
      idempotenzSpeicher: idempotenz,
      adapter: fehlerAdapter,
    });
    expect(r503.status).toBe(503);
    expect(idempotenz.hat("evt-retry-1", START_SEK * 1000)).toBe(false);
  });

  it("begrenzt den Idempotenzspeicher per TTL und maxEintraege", () => {
    const s = HOOK.erzeugeIdempotenzSpeicher({ maxEintraege: 2, ttlMs: 1000 });
    s.merken("e1", 1000);
    s.merken("e2", 1100);
    s.merken("e3", 1200);
    expect(s.hat("e1", 1250)).toBe(false);
    expect(s.hat("e2", 1250)).toBe(true);
    expect(s.hat("e3", 1250)).toBe(true);
    expect(s.hat("e2", 2200)).toBe(false);
  });

  it("verwendet das getrimmte Geheimnis einheitlich für Länge, HMAC und Schwärzung", async () => {
    const geheimnisMitRand = `  ${TEST_HOOK_GEHEIMNIS}\n`;
    const env = { CENTRIC_PSP_WEBHOOK_AN: "1", CENTRIC_PSP_WEBHOOK_GEHEIMNIS: geheimnisMitRand };
    const idempotenz = HOOK.erzeugeIdempotenzSpeicher();
    const body = JSON.stringify({
      ereignisId: "evt-trim-1",
      typ: "bezahlt",
      mandantId: TEST_HOOK_GEHEIMNIS,
    });

    // Mit ungetrimmtem Geheimnis signiert -> muss abgelehnt werden (403).
    const rUngetrimmt = await HOOK.pspWebhookBehandeln(
      baueWebhookRequest(body, { signatur: signiere(body, START_SEK, geheimnisMitRand) }),
      { env, jetztSek: START_SEK, idempotenzSpeicher: idempotenz },
    );
    expect(rUngetrimmt.status).toBe(403);

    // Mit getrimmtem Geheimnis signiert -> 202 LIVE_GESPERRT und idempotentes 200.
    const r1 = await HOOK.pspWebhookBehandeln(
      baueWebhookRequest(body, { signatur: signiere(body, START_SEK, TEST_HOOK_GEHEIMNIS) }),
      { env, jetztSek: START_SEK, idempotenzSpeicher: idempotenz },
    );
    expect(r1.status).toBe(202);
    expect((await r1.json()).code).toBe("LIVE_GESPERRT");

    const r2 = await HOOK.pspWebhookBehandeln(
      baueWebhookRequest(body, { signatur: signiere(body, START_SEK, TEST_HOOK_GEHEIMNIS) }),
      { env, jetztSek: START_SEK + 1, idempotenzSpeicher: idempotenz },
    );
    expect(r2.status).toBe(200);
    expect((await r2.json()).duplikat).toBe(true);

    // geheimnisEntfernen schwärzt den getrimmten Kern auch bei Rand-Leerzeichen im Env-Geheimnis.
    const geseheneBodies = [];
    const mockAdapter = ZHT.erzeugePspHttpAdapter({
      anbieterId: "psp-synth-trim",
      basisUrl: "https://psp.beispiel.invalid",
      apiSchluessel: ["synth", "api", "key", "w17", "4".repeat(16)].join("-"),
      testModusNurPruefung: true,
      fetchFn: async (_url, init) => {
        geseheneBodies.push(init && init.body ? String(init.body) : "");
        return new Response(JSON.stringify({ akzeptiert: true }), { status: 200 });
      },
    });
    const bodyScrub = JSON.stringify({
      ereignisId: "evt-trim-scrub-1",
      typ: "bezahlt",
      mandantId: TEST_HOOK_GEHEIMNIS,
    });
    const rScrub = await HOOK.pspWebhookBehandeln(
      baueWebhookRequest(bodyScrub, { signatur: signiere(bodyScrub, START_SEK, TEST_HOOK_GEHEIMNIS) }),
      { env, jetztSek: START_SEK, idempotenzSpeicher: idempotenz, adapter: mockAdapter },
    );
    expect(rScrub.status).toBe(200);
    expect(geseheneBodies).toHaveLength(1);
    expect(geseheneBodies[0]).not.toContain(TEST_HOOK_GEHEIMNIS);
    expect(geseheneBodies[0]).toContain("[ENTFERNT]");

    // Durch Leerzeichen auf >= 24 aufgefülltes kurzes Geheimnis -> 503.
    const rKurz = await HOOK.pspWebhookBehandeln(
      baueWebhookRequest(body),
      {
        env: { CENTRIC_PSP_WEBHOOK_AN: "1", CENTRIC_PSP_WEBHOOK_GEHEIMNIS: `${" ".repeat(12)}${TEST_HOOK_SCHWACH}${" ".repeat(12)}` },
        jetztSek: START_SEK,
        idempotenzSpeicher: HOOK.erzeugeIdempotenzSpeicher(),
      },
    );
    expect(rKurz.status).toBe(503);
  });
});

describe("64-V4-A Vertragsannahme-Anker-Prüfhelfer: Dateirechte, Hashkette, Manipulation & Wächter", () => {
  it("prüft chmod 0600, lehnt 0644/0400/Symlink/fehlend fail-closed ab", async () => {
    const dir = await neuesVerz("rechte");
    const pfad = path.join(dir, ANKER.ANNAHME_ANKER_DATEI);
    const linkPfad = path.join(dir, "link-anker.json");

    const fehlend = await PRUEF.vertragsannahmeAnkerDateirechtePruefen(pfad);
    expect(fehlend).toMatchObject({ ok: false, code: "ANKER_DATEI_FEHLT" });

    const leer = await PRUEF.vertragsannahmeAnkerDateirechtePruefen("");
    expect(leer).toMatchObject({ ok: false, code: "ANKER_PFAD_UNGUELTIG" });

    const k1 = ketteAnnahme([]);
    await ANKER.annahmeAnkerSchreiben("r-w17", "m-w17", k1, { ankerPfad: pfad, pfeffer: TEST_PFEFFER, am: START_ZEIT });

    const ok = await PRUEF.vertragsannahmeAnkerDateirechtePruefen(pfad);
    expect(ok).toMatchObject({ ok: true, code: "ANKER_DATEIRECHTE_OK", modusOktal: "0600", dateiTypOk: true, rechteOk: true });

    await chmod(pfad, 0o644);
    const offen = await PRUEF.vertragsannahmeAnkerDateirechtePruefen(pfad);
    expect(offen).toMatchObject({ ok: false, code: "ANKER_DATEIRECHTE_ZU_OFFEN", rechteOk: false });

    await chmod(pfad, 0o400);
    const eng = await PRUEF.vertragsannahmeAnkerDateirechtePruefen(pfad);
    expect(eng).toMatchObject({ ok: false, code: "ANKER_DATEIRECHTE_UNGUELTIG", rechteOk: false });

    await chmod(pfad, 0o600);
    await symlink(pfad, linkPfad);
    const sym = await PRUEF.vertragsannahmeAnkerDateirechtePruefen(linkPfad);
    expect(sym).toMatchObject({ ok: false, code: "ANKER_SYMLINK", dateiTypOk: false });
  });

  it("verifiziert intakte append-only Hashkette und erkennt Kürzung, Manipulation, falschen Pfeffer und offene Rechte", async () => {
    const dir = await neuesVerz("kette");
    const pfad = path.join(dir, ANKER.ANNAHME_ANKER_DATEI);
    const store = speicherAttrappe();
    const v = aktiverVertrag("r-w17", "m-w17");

    const k1 = ketteAnnahme([], "2026-12-25T19:00:00.000Z");
    const k2 = ketteKuendigung(k1, v, "2026-12-25T20:00:00.000Z", "2026-12-25");

    await ANKER.annahmeSchreibenVerankert(store, "r-w17", "m-w17", k1, {
      mitAnker: true,
      ankerPfad: pfad,
      pfeffer: TEST_PFEFFER,
      am: "2026-12-25T19:00:00.000Z",
    });

    const pr1 = await PRUEF.vertragsannahmeAnkerKetteVerifizieren({
      ankerPfad: pfad,
      pfeffer: TEST_PFEFFER,
      store,
      raum: "r-w17",
      mandantId: "m-w17",
      kette: k1,
      erwarteDatei: true,
    });
    expect(pr1.ok).toBe(true);
    expect(pr1.nurLesend).toBe(true);
    expect(pr1.trocken).toBe(true);
    expect(pr1.dateirechte).toMatchObject({ ok: true, modusOktal: "0600" });
    expect(pr1.kettenpruefung).toMatchObject({ ok: true, code: "KETTE_SYNCHRON", standSynchron: true });
    expect(JSON.stringify(pr1)).not.toContain(TEST_PFEFFER);
    expect(JSON.stringify(pr1)).not.toContain(pfad);

    // Gültige Verlängerung vor Anker-Update wird als KETTE_VERLAENGERT erkannt
    const pr2 = await PRUEF.vertragsannahmeAnkerKetteVerifizieren({
      ankerPfad: pfad,
      pfeffer: TEST_PFEFFER,
      raum: "r-w17",
      mandantId: "m-w17",
      kette: k2,
      erwarteDatei: true,
    });
    expect(pr2.ok).toBe(true);
    expect(pr2.kettenpruefung).toMatchObject({ ok: true, code: "KETTE_VERLAENGERT", standSynchron: false });

    // Anker auf Stand k2 fortschreiben, dann Kürzung k1 anbieten → fail-closed
    await ANKER.annahmeSchreibenVerankert(store, "r-w17", "m-w17", k2, {
      mitAnker: true,
      ankerPfad: pfad,
      pfeffer: TEST_PFEFFER,
      am: "2026-12-25T20:00:00.000Z",
    });
    const prKuerz = await PRUEF.vertragsannahmeAnkerKetteVerifizieren({
      ankerPfad: pfad,
      pfeffer: TEST_PFEFFER,
      raum: "r-w17",
      mandantId: "m-w17",
      kette: k1,
      erwarteDatei: true,
    });
    expect(prKuerz.ok).toBe(false);
    expect(prKuerz.stufe).toBe("kritisch");
    expect(prKuerz.code).toBe("ANKER_ABWEICHEND");

    // Falscher Pfeffer → ANKER_SIEGEL_UNGUELTIG
    const prPfeffer = await PRUEF.vertragsannahmeAnkerKetteVerifizieren({
      ankerPfad: pfad,
      pfeffer: TEST_PFEFFER_ALT,
      erwarteDatei: true,
    });
    expect(prPfeffer.ok).toBe(false);
    expect(prPfeffer.code).toBe("ANKER_SIEGEL_UNGUELTIG");

    // Manipulierter Ankerinhalt → ANKER_SIEGEL_UNGUELTIG
    const original = JSON.parse(await readFile(pfad, "utf8"));
    const manipuliert = { ...original, aktualisiert: "2026-12-25T21:00:00.000Z" };
    await writeFile(pfad, JSON.stringify(manipuliert), { mode: 0o600 });
    const prTamper = await PRUEF.vertragsannahmeAnkerKetteVerifizieren({
      ankerPfad: pfad,
      pfeffer: TEST_PFEFFER,
      erwarteDatei: true,
    });
    expect(prTamper.ok).toBe(false);
    expect(prTamper.code).toBe("ANKER_SIEGEL_UNGUELTIG");

    // Offene Dateirechte (0644) → ANKER_DATEIRECHTE_ZU_OFFEN
    await writeFile(pfad, JSON.stringify(original), { mode: 0o600 });
    await chmod(pfad, 0o644);
    const prRechte = await PRUEF.vertragsannahmeAnkerKetteVerifizieren({
      ankerPfad: pfad,
      pfeffer: TEST_PFEFFER,
      erwarteDatei: true,
    });
    expect(prRechte.ok).toBe(false);
    expect(prRechte.code).toBe("ANKER_DATEIRECHTE_ZU_OFFEN");
    await chmod(pfad, 0o600);

    // Beschädigte Kette → KETTE_BESCHAEDIGT
    const prKetteKaputt = await PRUEF.vertragsannahmeAnkerKetteVerifizieren({
      ankerPfad: pfad,
      pfeffer: TEST_PFEFFER,
      raum: "r-w17",
      mandantId: "m-w17",
      kette: [{ nr: 1, hash: "kaputt" }],
      erwarteDatei: true,
    });
    expect(prKetteKaputt.ok).toBe(false);
    expect(prKetteKaputt.code).toBe("KETTE_BESCHAEDIGT");
  });

  it("Wächter sperrt standardmäßig (FREIGEGEBENE_UNTERLAGEN === null) und prüft mit aktivierten Test-Unterlagen fail-closed", async () => {
    const dir = await neuesVerz("waechter");
    const pfad = path.join(dir, ANKER.ANNAHME_ANKER_DATEI);
    const store = speicherAttrappe();

    expect(VA.FREIGEGEBENE_UNTERLAGEN).toBeNull();
    const gesperrt = await PRUEF.vertragsannahmeAnkerWaechter({
      ankerPfad: pfad,
      pfeffer: TEST_PFEFFER,
      store,
      raum: "r-w17",
      mandantId: "m-w17",
    });
    expect(gesperrt).toMatchObject({ ok: false, erlaubt: false, code: "UNTERLAGEN_NICHT_FREIGEGEBEN" });

    // Erst mit synthetisch freigegebenen Test-Unterlagen greift die Ankerprüfung
    const k1 = ketteAnnahme([]);
    const ohneDatei = await PRUEF.vertragsannahmeAnkerWaechter({
      ankerPfad: pfad,
      pfeffer: TEST_PFEFFER,
      store,
      raum: "r-w17",
      mandantId: "m-w17",
    });
    expect(ohneDatei).toMatchObject({ ok: false, erlaubt: false, code: "ANKER_DATEI_FEHLT" });

    const erstStart = await PRUEF.vertragsannahmeAnkerWaechter({
      ankerPfad: pfad,
      pfeffer: TEST_PFEFFER,
      store,
      raum: "r-w17",
      mandantId: "m-w17",
      erlaubtOhneDatei: true,
    });
    expect(erstStart).toMatchObject({ ok: true, erlaubt: true });

    await ANKER.annahmeSchreibenVerankert(store, "r-w17", "m-w17", k1, {
      mitAnker: true,
      ankerPfad: pfad,
      pfeffer: TEST_PFEFFER,
      am: START_ZEIT,
    });
    const erlaubt = await PRUEF.vertragsannahmeAnkerWaechter({
      ankerPfad: pfad,
      pfeffer: TEST_PFEFFER,
      store,
      raum: "r-w17",
      mandantId: "m-w17",
      kette: k1,
    });
    expect(erlaubt).toMatchObject({ ok: true, erlaubt: true });

    // Store wird nachträglich manipuliert → Wächter sperrt
    await store.delete("vertragsannahme:r-w17:m-w17");
    const abw = await PRUEF.vertragsannahmeAnkerWaechter({
      ankerPfad: pfad,
      pfeffer: TEST_PFEFFER,
      store,
      raum: "r-w17",
      mandantId: "m-w17",
    });
    expect(abw).toMatchObject({ ok: false, erlaubt: false, code: "ANKER_ABWEICHEND" });
  });

  it("Trockenlauf-CLI lehnt Schreibflags ab (Exit 2) und prüft intakte Ankerdatei rein lesend (Exit 0)", async () => {
    const dir = await neuesVerz("cli");
    const pfad = path.join(dir, ANKER.ANNAHME_ANKER_DATEI);
    const k1 = ketteAnnahme([]);
    await ANKER.annahmeAnkerSchreiben("r-w17", "m-w17", k1, { ankerPfad: pfad, pfeffer: TEST_PFEFFER, am: START_ZEIT });

    expect(PRUEF.argumenteParsen(["--schreiben"]).ok).toBe(false);
    expect(PRUEF.argumenteParsen(["--unbekannt"]).ok).toBe(false);
    expect(PRUEF.argumenteParsen(["--trocken", "--json", "--erwarte-datei", "--anker-pfad", pfad])).toMatchObject({
      ok: true,
      modus: "trocken",
      json: true,
      erwarteDatei: true,
      ankerPfad: pfad,
    });

    const out = execFileSync(process.execPath, [PRUEF_CLI, "--trocken", "--json", "--erwarte-datei", "--anker-pfad", pfad], {
      env: { ...process.env, CENTRIC_PFEFFER: TEST_PFEFFER },
      encoding: "utf8",
    });
    const parsed = JSON.parse(out);
    expect(parsed.ok).toBe(true);
    expect(parsed.nurLesend).toBe(true);
    expect(parsed.trocken).toBe(true);
    expect(out).not.toContain(TEST_PFEFFER);
    expect(out).not.toContain(pfad);

    const ausgaben = [];
    const exitSchreib = await PRUEF.trockenLaufAusfuehren(["--schreiben"], {
      pfeffer: TEST_PFEFFER,
      ausgabe: (t) => ausgaben.push(t),
    });
    expect(exitSchreib).toBe(2);
    expect(JSON.parse(ausgaben[0]).code).toBe("ARGUMENT_UNGUELTIG");
  });
});
