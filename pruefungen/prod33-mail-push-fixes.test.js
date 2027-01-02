/* ==========================================================================
   PROD-33 — Benachrichtigungen, Krankmeldung, Mail-/Web-Push-Korrekturen

   Prüft alle 5 verifizierten Fehler aus PROD-25 (25.01, PB-39):
   1. krankUnmittelbar wartet auf echte Persistierung statt vorab zu bestätigen;
      Krankmeldung.jsx schreitet erst bei ok === true fort und meldet sonst
      ehrlich einen deutschen Fehlerzustand.
   2. krankUnmittelbar berücksichtigt subplaner über zugehoerigkeit (nicht nur
      x.bereich === einheitAm(p, von)) im gesamten Zeitraum [von..bis], ignoriert
      Pool-Einheiten, veraltetes bereich bei abweichender zugehoerigkeit und
      schließt die gemeldete Person selbst aus (keine Selbstbenachrichtigung).
   3. GET /zustellung/schluessel:
      - vapid nur wenn VAPID_PUBLIC und VAPID_PRIVATE beide gesetzt sind;
      - mail folgt exakt server/lib/post.mjs (smtp erfordert „konfiguriert“,
        Fehler blockt auch bei gesetztem RESEND_API_KEY; Resend erfordert
        RESEND_API_KEY + gültigen Absender ohne example.invalid / resend.dev).
   4. Push-Client (src/speicher.js):
      - pushEinschalten prüft applicationServerKey gegen den aktuellen
        Server-VAPID-Schlüssel und ersetzt ein veraltetes Abo;
      - localStorage („centric:pushgeraet“) wird bereinigt, wenn der Server
        Push deaktiviert (vapid: null), 404/410 oder grund „erloschen“ meldet
        (ohne eine nach dem „erloschen“ neu angelegte Anmeldung zu löschen),
        und bei rotiertem VAPID-Schlüssel im Abgleich.
   5. meineMitteilungen vergleicht personId typunabhängig via String(...)
      mit Schutz gegen null/undefined (wie server/lib/sicht.mjs).
   ========================================================================== */
import { describe, it, expect, beforeAll, afterAll, beforeEach, vi } from "vitest";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { readFileSync } from "node:fs";

import { meineMitteilungen } from "../src/lib/mitteilungsliste.js";
import { heute } from "../src/lib/datum.js";
import { addDays } from "../src/regelwerk.js";

const WURZEL = path.resolve(import.meta.dirname, "..");
const lies = (rel) => readFileSync(path.join(WURZEL, rel), "utf8");

const memStorage = (init = {}) => {
  const d = new Map(Object.entries(init));
  return {
    getItem: (k) => (d.has(k) ? d.get(k) : null),
    setItem: (k, v) => { d.set(k, String(v)); },
    removeItem: (k) => { d.delete(k); },
  };
};

const basis64Url = (bytes) => Buffer.from(bytes).toString("base64")
  .replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");

/* ===================== 5. meineMitteilungen ID-Vergleich ===================== */
describe("5. meineMitteilungen: ID-Vergleich wie server/lib/sicht.mjs", () => {
  it("findet Mitteilungen auch bei Zahl vs. Zeichenkette", () => {
    const m = {
      nachrichten: [
        { id: "n1", personId: 42, erstellt: "2026-12-01T10:00:00Z" },
        { id: "n2", personId: "42", erstellt: "2026-12-02T10:00:00Z" },
        { id: "n3", personId: "43", erstellt: "2026-12-03T10:00:00Z" },
      ],
    };
    expect(meineMitteilungen(m, "42").map((x) => x.id)).toEqual(["n2", "n1"]);
    expect(meineMitteilungen(m, 42).map((x) => x.id)).toEqual(["n2", "n1"]);
  });

  it("schließt null/undefined sicher aus (auch gegen Strings 'null'/'undefined')", () => {
    const m = {
      nachrichten: [
        { id: "a", personId: null, erstellt: "2026-12-01T10:00:00Z" },
        { id: "b", personId: undefined, erstellt: "2026-12-01T10:00:00Z" },
        { id: "c", personId: "null", erstellt: "2026-12-01T10:00:00Z" },
        { id: "d", personId: "undefined", erstellt: "2026-12-01T10:00:00Z" },
      ],
    };
    expect(meineMitteilungen(m, null)).toEqual([]);
    expect(meineMitteilungen(m, undefined)).toEqual([]);
  });
});

/* ============= 2. krankUnmittelbar: Empfängerkreis & kein Selbst ============= */
describe("2. krankUnmittelbar: subplaner über zugehoerigkeit, [von..bis], keine Selbstbenachrichtigung", () => {
  it("berücksichtigt zugehoerigkeit über [von..bis], ignoriert veraltetes bereich/Pool und schließt p selbst aus", async () => {
    vi.resetModules();
    vi.stubGlobal("localStorage", memStorage());
    vi.stubGlobal("sessionStorage", memStorage());
    const { aktionenPlan } = await import("../src/app/aktionen/plan.js");
    const von = heute();
    const mitte = addDays(von, 1);
    const bis = addDays(von, 2);

    const basis = {
      id: "m1",
      name: "Testbetrieb",
      einheiten: [
        { id: "e1", name: "Bereich 1" },
        { id: "e2", name: "Bereich 2" },
        { id: "pool", name: "Springerpool", pool: true },
      ],
      dienstarten: [{ id: "F", name: "Früh", start: "06:00", ende: "14:00" }],
      personen: [
        // Gemeldete Person: selbst Planerin, wechselt an `bis` von e1 nach e2.
        {
          id: "p_krank",
          vorname: "Paula",
          nachname: "Plan",
          rolle: "planer",
          bereich: "e1",
          status: "aktiv",
          zugehoerigkeit: [{ ab: "2020-01-01", einheitId: "e1" }, { ab: bis, einheitId: "e2" }],
        },
        // Andere Planerin -> muss benachrichtigt werden.
        { id: "p_ok", vorname: "Peter", nachname: "Plan", rolle: "planer", bereich: "ALLE", status: "aktiv" },
        // Subplaner über zugehoerigkeit in e1 (ohne bereich-Feld) -> muss benachrichtigt werden.
        {
          id: "sv_zug_e1",
          vorname: "Sina",
          nachname: "Zug1",
          rolle: "subplaner",
          status: "aktiv",
          zugehoerigkeit: [{ ab: "2020-01-01", einheitId: "e1" }],
        },
        // Subplaner über zugehoerigkeit in e2 (erst am Tag `bis` relevant!) -> muss benachrichtigt werden.
        {
          id: "sv_zug_e2",
          vorname: "Sven",
          nachname: "Zug2",
          rolle: "subplaner",
          status: "aktiv",
          zugehoerigkeit: [{ ab: "2020-01-01", einheitId: "e2" }],
        },
        // Subplaner mit veraltetem bereich="e1", laut zugehoerigkeit aber in pool -> darf nicht benachrichtigt werden.
        {
          id: "sv_stale_pool",
          vorname: "Sabine",
          nachname: "Alt",
          rolle: "subplaner",
          bereich: "e1",
          status: "aktiv",
          zugehoerigkeit: [{ ab: "2020-01-01", einheitId: "pool" }],
        },
        // Subplaner nur mit bereich="e1" (keine zugehoerigkeit) -> Altfall bleibt kompatibel.
        {
          id: "sv_nur_bereich",
          vorname: "Stefan",
          nachname: "Bereich",
          rolle: "subplaner",
          bereich: "e1",
          status: "aktiv",
        },
        // Subplaner mit zukünftiger zugehoerigkeit (im Zeitraum noch null) und veraltetem bereich="e1" -> kein Rückfall auf bereich!
        {
          id: "sv_zukunft_alt_bereich",
          vorname: "Sandra",
          nachname: "Zukunft",
          rolle: "subplaner",
          bereich: "e1",
          status: "aktiv",
          zugehoerigkeit: [{ ab: addDays(bis, 5), einheitId: "e2" }],
        },
        // Subplaner wechselt erst an `mitte` nach e1 -> innerhalb [von..bis] zuständig.
        {
          id: "sv_wechsel",
          vorname: "Silke",
          nachname: "Wechsel",
          rolle: "subplaner",
          bereich: "pool",
          status: "aktiv",
          zugehoerigkeit: [{ ab: "2020-01-01", einheitId: "pool" }, { ab: mitte, einheitId: "e1" }],
        },
      ],
      abweichungen: {},
      abwesenheiten: [],
      nachrichten: [],
      protokoll: [],
      einstellungen: {},
    };

    let m = basis;
    const akt = aktionenPlan({
      sitz: { mandant: m, person: m.personen[1], rolle: "planer" },
      melde: () => {},
      mUpd: (fn) => { m = fn(m); },
      ref: { current: null },
      akt: {},
    });
    await akt.krankUnmittelbar("p_krank", von, bis, "");
    const an = m.nachrichten.map((n) => n.personId).sort();
    expect(an).not.toContain("p_krank");
    expect(an).not.toContain("sv_stale_pool");
    expect(an).not.toContain("sv_zukunft_alt_bereich");
    expect(an).toEqual(["p_ok", "sv_nur_bereich", "sv_wechsel", "sv_zug_e1", "sv_zug_e2"].sort());
    vi.unstubAllGlobals();
  });
});

/* ========== 1. krankUnmittelbar + krankmeldung.jsx: echte Speicherung ========== */
describe("1. krankUnmittelbar wartet auf echte Server-Speicherung", () => {
  beforeEach(() => {
    vi.resetModules();
    vi.stubGlobal("localStorage", memStorage());
    vi.stubGlobal("sessionStorage", memStorage({ "centric:token": "tok-prod33" }));
  });

  afterAll(() => { vi.unstubAllGlobals(); });

  it("bestätigt erst nach echtem 200-PUT und liefert true (vorher noch pending)", async () => {
    let putAufloesen;
    const putGestartet = new Promise((ja) => {
      vi.stubGlobal("fetch", (url, opt = {}) => {
        if (String(url).includes("/api/bestand") && opt.method === "PUT") {
          ja(true);
          return new Promise((resolve) => {
            putAufloesen = () => resolve(new Response(JSON.stringify({ ok: true, etag: "e2" }), {
              status: 200,
              headers: { "content-type": "application/json" },
            }));
          });
        }
        return Promise.resolve(new Response("{}", { status: 200, headers: { "content-type": "application/json" } }));
      });
    });

    const SP = await import("../src/speicher.js");
    const { aktionenPlan } = await import("../src/app/aktionen/plan.js");
    const meldungen = [];
    const tag = heute();
    let db = {
      version: 9,
      session: { mandantId: "m1", personId: "l1" },
      mandanten: [{
        id: "m1",
        name: "Haus",
        einheiten: [{ id: "e1", name: "E1" }],
        dienstarten: [],
        personen: [
          { id: "l1", vorname: "Lina", nachname: "Leit", rolle: "leitung", bereich: "ALLE", status: "aktiv" },
          { id: "a1", vorname: "Anna", nachname: "A", rolle: "mitarbeiter", bereich: "e1", status: "aktiv", zugehoerigkeit: [{ ab: "2020-01-01", einheitId: "e1" }] },
        ],
        abweichungen: {},
        abwesenheiten: [],
        nachrichten: [],
        protokoll: [],
        einstellungen: {},
      }],
    };
    const akt = aktionenPlan({
      sitz: { mandant: db.mandanten[0], person: db.mandanten[0].personen[0], rolle: "leitung" },
      melde: (t) => meldungen.push(t),
      mUpd: (fn) => {
        const nextM = fn(db.mandanten[0]);
        db = { ...db, mandanten: [nextM] };
        SP.schreib(db, { durch: "Lina", onFehler: () => {} });
      },
      ref: { current: db },
      akt: {},
    });

    let fertig = false;
    const versprechen = Promise.resolve(akt.krankUnmittelbar("a1", tag, tag, "")).then((r) => {
      fertig = true;
      return r;
    });

    await putGestartet;
    expect(fertig).toBe(false);
    expect(meldungen).toEqual([]);

    putAufloesen();
    expect(await versprechen).toBe(true);
    expect(meldungen.some((t) => t.includes("Krankmeldung erfasst"))).toBe(true);
  });

  it("liefert false und ehrliche deutsche Fehlermeldung, wenn PUT fehlschlägt", async () => {
    vi.stubGlobal("fetch", (url, opt = {}) => {
      if (String(url).includes("/api/bestand") && opt.method === "PUT") {
        return Promise.resolve(new Response(JSON.stringify({ fehler: "Datenbank nicht erreichbar." }), {
          status: 500,
          headers: { "content-type": "application/json" },
        }));
      }
      return Promise.resolve(new Response("{}", { status: 200, headers: { "content-type": "application/json" } }));
    });

    const SP = await import("../src/speicher.js");
    const { aktionenPlan } = await import("../src/app/aktionen/plan.js");
    const meldungen = [];
    const tag = heute();
    let db = {
      version: 9,
      session: { mandantId: "m1", personId: "l1" },
      mandanten: [{
        id: "m1",
        name: "Haus",
        einheiten: [{ id: "e1", name: "E1" }],
        dienstarten: [],
        personen: [
          { id: "l1", vorname: "Lina", nachname: "Leit", rolle: "leitung", bereich: "ALLE", status: "aktiv" },
          { id: "a1", vorname: "Anna", nachname: "A", rolle: "mitarbeiter", bereich: "e1", status: "aktiv", zugehoerigkeit: [{ ab: "2020-01-01", einheitId: "e1" }] },
        ],
        abweichungen: {},
        abwesenheiten: [],
        nachrichten: [],
        protokoll: [],
        einstellungen: {},
      }],
    };
    const akt = aktionenPlan({
      sitz: { mandant: db.mandanten[0], person: db.mandanten[0].personen[0], rolle: "leitung" },
      melde: (t) => meldungen.push(t),
      mUpd: (fn) => {
        const nextM = fn(db.mandanten[0]);
        db = { ...db, mandanten: [nextM] };
        SP.schreib(db, { durch: "Lina", onFehler: () => {} });
      },
      ref: { current: db },
      akt: {},
    });

    const ok = await akt.krankUnmittelbar("a1", tag, tag, "");
    expect(ok).toBe(false);
    expect(meldungen.some((t) => t.includes("Krankmeldung erfasst"))).toBe(false);
    expect(meldungen.length).toBeGreaterThan(0);
  });

  it("krankmeldung.jsx schreitet fail-closed nur bei ok === true fort (nicht bei undefined)", () => {
    const q = lies("src/ansichten/krankmeldung.jsx");
    expect(q).toContain("if (ok !== true)");
    expect(q).not.toContain("if (ok === false)");
  });
});

/* =========== 3. /zustellung/schluessel: ehrliche Bereitschaftsflags =========== */
describe("3. /zustellung/schluessel: vapid-Paar und mail-Routing wie post.mjs", () => {
  const WIRT = "127.0.0.1:3000";
  const ENV_KEYS = [
    "VAPID_PUBLIC", "VAPID_PRIVATE", "RESEND_API_KEY", "CENTRIC_ABSENDER",
    "CENTRIC_MAIL_WEG", "CENTRIC_SMTP_HOST", "CENTRIC_SMTP_BENUTZER",
    "CENTRIC_SMTP_PASSWORT", "CENTRIC_SMTP_ABSENDER", "CENTRIC_SMTP_PORT", "CENTRIC_SMTP_SICHER",
  ];
  let wurzel, zustellung, tok, vorherEnv, nr = 0;

  const frageSchluessel = async () => {
    nr += 1;
    const a = await zustellung(new Request(`http://${WIRT}/zustellung/schluessel`, {
      method: "GET",
      headers: {
        host: WIRT,
        origin: `http://${WIRT}`,
        authorization: `Bearer ${tok}`,
        "x-forwarded-for": `10.33.0.${nr}`,
      },
    }), {});
    return { status: a.status, ...(await a.json()) };
  };

  const leereEnv = () => { for (const k of ENV_KEYS) delete process.env[k]; };

  beforeAll(async () => {
    vorherEnv = Object.fromEntries(ENV_KEYS.map((k) => [k, process.env[k]]));
    wurzel = await mkdtemp(path.join(tmpdir(), "centric-prod33-"));
    process.env.CENTRIC_DATEN = wurzel;
    process.env.CENTRIC_ABLAGE = "dateien";
    process.env.CENTRIC_PFEFFER = "pfeffer-prod33-nur-zum-pruefen-0123456789";
    const { getStore } = await import("../server/lib/ablage.mjs");
    const B = await import("../server/lib/bestand.mjs");
    const { sitzungAnlegen } = await import("../server/lib/sitzungen.mjs");
    await B.bestandSchreiben(getStore({ name: "centric", consistency: "strong" }), "p33", {
      version: 9,
      mandanten: [{
        id: "m1",
        name: "Haus",
        einheiten: [{ id: "e1", name: "E1" }],
        personen: [{ id: "a1", vorname: "A", nachname: "B", rolle: "mitarbeiter", bereich: "e1", status: "aktiv" }],
        abwesenheiten: [],
        nachrichten: [],
      }],
    }, { durch: "Pruefung" });
    tok = (await sitzungAnlegen({ bestand: "p33", name: "a1", rolle: "mitarbeiter", person: "a1", betrieb: 0, mandantId: "m1" }, 3600_000)).token;
    zustellung = (await import("../server/funktionen/zustellung.mjs")).default;
  });

  afterAll(async () => {
    for (const k of ENV_KEYS) {
      if (vorherEnv[k] === undefined) delete process.env[k];
      else process.env[k] = vorherEnv[k];
    }
    await rm(wurzel, { recursive: true, force: true });
  });

  beforeEach(leereEnv);

  it("vapid ist nur gesetzt, wenn VAPID_PUBLIC UND VAPID_PRIVATE vorhanden sind", async () => {
    process.env.VAPID_PUBLIC = "BPUB-ONLY";
    expect((await frageSchluessel()).vapid).toBeNull();

    process.env.VAPID_PRIVATE = "   ";
    expect((await frageSchluessel()).vapid).toBeNull();

    process.env.VAPID_PRIVATE = "BPRIV-VALID";
    expect((await frageSchluessel()).vapid).toBe("BPUB-ONLY");
  });

  it("mail prüft exakt das Routing aus server/lib/post.mjs (Resend + gültiger Absender, SMTP ohne Mischkonfig)", async () => {
    // Resend ohne Absender -> false
    process.env.RESEND_API_KEY = "re_test_1";
    expect((await frageSchluessel()).mail).toBe(false);

    // Resend mit example.invalid -> false
    process.env.CENTRIC_ABSENDER = "CENTRIC <kein-absender@example.invalid>";
    expect((await frageSchluessel()).mail).toBe(false);

    // Resend mit resend.dev -> false
    process.env.CENTRIC_ABSENDER = "CENTRIC <onboarding@resend.dev>";
    expect((await frageSchluessel()).mail).toBe(false);

    // Resend mit ungültiger Adresse -> false
    process.env.CENTRIC_ABSENDER = "kein-at-zeichen";
    expect((await frageSchluessel()).mail).toBe(false);

    // Resend mit gültiger Adresse -> true
    process.env.CENTRIC_ABSENDER = "CENTRIC <post@example.org>";
    expect((await frageSchluessel()).mail).toBe(true);

    // CENTRIC_MAIL_WEG=smtp + RESEND_API_KEY -> Konfigurationsfehler -> false
    process.env.CENTRIC_MAIL_WEG = "smtp";
    process.env.CENTRIC_SMTP_HOST = "smtp.example.org";
    process.env.CENTRIC_SMTP_BENUTZER = "user";
    process.env.CENTRIC_SMTP_PASSWORT = "pw";
    process.env.CENTRIC_SMTP_ABSENDER = "post@example.org";
    expect((await frageSchluessel()).mail).toBe(false);

    // Reines SMTP vollständig -> true
    delete process.env.RESEND_API_KEY;
    delete process.env.CENTRIC_ABSENDER;
    expect((await frageSchluessel()).mail).toBe(true);

    // Unvollständiges SMTP mit RESEND_API_KEY -> false
    delete process.env.CENTRIC_SMTP_PASSWORT;
    process.env.RESEND_API_KEY = "re_test_1";
    process.env.CENTRIC_ABSENDER = "CENTRIC <post@example.org>";
    expect((await frageSchluessel()).mail).toBe(false);
  });
});

/* ======== 4. Push-Client: VAPID-Rotation und 404/410-Synchronisation ======== */
describe("4. Push-Client: VAPID-Prüfung und Bereinigung veralteter Merker", () => {
  const OLD_BYTES = new Uint8Array([1, 2, 3, 4]);
  const NEW_BYTES = new Uint8Array([9, 8, 7, 6]);
  const NEW_VAPID = basis64Url(NEW_BYTES);

  beforeEach(() => {
    vi.resetModules();
    vi.stubGlobal("localStorage", memStorage());
    vi.stubGlobal("sessionStorage", memStorage({ "centric:token": "tok-push-33" }));
    vi.stubGlobal("Notification", { permission: "granted", requestPermission: async () => "granted" });
    vi.stubGlobal("document", { addEventListener: () => {}, removeEventListener: () => {}, visibilityState: "visible" });
    vi.stubGlobal("window", { PushManager: function PushManager() {}, addEventListener: () => {}, removeEventListener: () => {} });
  });

  afterAll(() => { vi.unstubAllGlobals(); });

  it("pushEinschalten ersetzt vorhandenes Abo bei rotiertem applicationServerKey", async () => {
    const abgemeldet = [];
    const angemeldetOpts = [];
    const altAbo = {
      endpoint: "https://fcm.googleapis.com/fcm/send/alt",
      options: { applicationServerKey: OLD_BYTES.buffer },
      unsubscribe: async () => { abgemeldet.push("alt"); return true; },
      toJSON: () => ({ endpoint: "https://fcm.googleapis.com/fcm/send/alt", keys: { p256dh: "a", auth: "b" } }),
    };
    const neuAbo = {
      endpoint: "https://fcm.googleapis.com/fcm/send/neu",
      options: { applicationServerKey: NEW_BYTES.buffer },
      unsubscribe: async () => { abgemeldet.push("neu"); return true; },
      toJSON: () => ({ endpoint: "https://fcm.googleapis.com/fcm/send/neu", keys: { p256dh: "c", auth: "d" } }),
    };
    const reg = {
      pushManager: {
        getSubscription: async () => altAbo,
        subscribe: async (opts) => { angemeldetOpts.push(opts); return neuAbo; },
      },
    };
    Object.defineProperty(globalThis, "navigator", {
      configurable: true,
      writable: true,
      value: { serviceWorker: { register: async () => reg, getRegistration: async () => reg, ready: Promise.resolve(reg) } },
    });
    const gesendet = [];
    vi.stubGlobal("fetch", async (url, opt = {}) => {
      if (url === "/zustellung/schluessel") {
        return new Response(JSON.stringify({ vapid: NEW_VAPID, pushAnmeldung: true, mail: false, mailbestaetigung: false }),
          { status: 200, headers: { "content-type": "application/json" } });
      }
      if (url === "/zustellung/anmelden") {
        gesendet.push(JSON.parse(opt.body));
        return new Response(JSON.stringify({ ok: true }), { status: 200, headers: { "content-type": "application/json" } });
      }
      return new Response("{}", { status: 404, headers: { "content-type": "application/json" } });
    });

    const SP = await import("../src/speicher.js");
    localStorage.setItem("centric:pushgeraet", JSON.stringify({ endpoint: altAbo.endpoint }));
    await SP.pushEinschalten("p1");

    expect(abgemeldet).toEqual(["alt"]);
    expect(angemeldetOpts).toHaveLength(1);
    expect([...angemeldetOpts[0].applicationServerKey]).toEqual([...NEW_BYTES]);
    expect(gesendet[0].anmeldung.endpoint).toBe(neuAbo.endpoint);
    expect(JSON.parse(localStorage.getItem("centric:pushgeraet")).endpoint).toBe(neuAbo.endpoint);
    expect(SP.pushAktiv()).toBe(true);
  });

  it("zustellwerte() bereinigt localStorage, wenn der Server Push deaktiviert (vapid: null)", async () => {
    vi.stubGlobal("fetch", async () => new Response(JSON.stringify({ vapid: null, pushAnmeldung: true, mail: false, mailbestaetigung: false }),
      { status: 200, headers: { "content-type": "application/json" } }));
    const SP = await import("../src/speicher.js");
    localStorage.setItem("centric:pushgeraet", JSON.stringify({ endpoint: "https://fcm.googleapis.com/fcm/send/alt" }));
    expect(SP.pushAktiv()).toBe(true);
    await SP.zustellwerte();
    expect(SP.pushAktiv()).toBe(false);
  });

  it("zustellStatusLaden() bereinigt veralteten Merker bei grund 'erloschen' (404/410), behält aber neuere Anmeldung", async () => {
    vi.stubGlobal("fetch", async () => new Response(JSON.stringify({
      stand: [{ nachricht: "n1", kanal: "push", stand: "uebersprungen", grund: "erloschen", zeit: "2026-12-20T10:00:00.000Z" }],
    }), { status: 200, headers: { "content-type": "application/json" } }));
    const SP = await import("../src/speicher.js");

    // Ältere Anmeldung (oder ohne Zeitstempel) -> wird bereinigt.
    localStorage.setItem("centric:pushgeraet", JSON.stringify({ endpoint: "https://fcm.googleapis.com/fcm/send/alt", zeit: "2026-12-20T09:00:00.000Z" }));
    await SP.zustellStatusLaden();
    expect(SP.pushAktiv()).toBe(false);

    // Neuere Anmeldung nach dem erloschen-Eintrag -> bleibt erhalten.
    localStorage.setItem("centric:pushgeraet", JSON.stringify({ endpoint: "https://fcm.googleapis.com/fcm/send/neu", zeit: "2026-12-20T11:00:00.000Z" }));
    await SP.zustellStatusLaden();
    expect(SP.pushAktiv()).toBe(true);
  });

  it("zustellStatusLaden() ruft GET /zustellung/status nicht auf, wenn zugang.person null ist (Demo-/Kontozugang ohne Person)", async () => {
    const anfragen = [];
    vi.stubGlobal("fetch", async (url) => {
      anfragen.push(String(url));
      if (url === "/api/anmelden") {
        return new Response(JSON.stringify({
          token: "demo-tok-ohne-person",
          rolle: "leitung",
          person: null,
          betrieb: "b1",
          name: "Demo Leitung",
          demo: true,
        }), { status: 200, headers: { "content-type": "application/json" } });
      }
      return new Response(JSON.stringify({ stand: [] }), { status: 200, headers: { "content-type": "application/json" } });
    });
    const SP = await import("../src/speicher.js");
    await SP.anmelden("DEMO-CODE", false);
    anfragen.length = 0;
    expect(await SP.zustellStatusLaden()).toEqual([]);
    expect(anfragen).toEqual([]);
  });

  it("pushEinschalten räumt Merker und Abo bei 410 vom Server", async () => {
    const abgemeldet = [];
    const abo = {
      endpoint: "https://fcm.googleapis.com/fcm/send/gone",
      options: { applicationServerKey: NEW_BYTES.buffer },
      unsubscribe: async () => { abgemeldet.push("gone"); return true; },
      toJSON: () => ({ endpoint: "https://fcm.googleapis.com/fcm/send/gone", keys: { p256dh: "a", auth: "b" } }),
    };
    const reg = { pushManager: { getSubscription: async () => abo, subscribe: async () => abo } };
    Object.defineProperty(globalThis, "navigator", {
      configurable: true,
      writable: true,
      value: { serviceWorker: { register: async () => reg, getRegistration: async () => reg, ready: Promise.resolve(reg) } },
    });
    vi.stubGlobal("fetch", async (url) => {
      if (url === "/zustellung/schluessel") {
        return new Response(JSON.stringify({ vapid: NEW_VAPID, pushAnmeldung: true, mail: false, mailbestaetigung: false }),
          { status: 200, headers: { "content-type": "application/json" } });
      }
      return new Response(JSON.stringify({ fehler: "weg" }), { status: 410, headers: { "content-type": "application/json" } });
    });

    const SP = await import("../src/speicher.js");
    localStorage.setItem("centric:pushgeraet", JSON.stringify({ endpoint: abo.endpoint }));
    await expect(SP.pushEinschalten("p1")).rejects.toThrow();
    expect(abgemeldet).toEqual(["gone"]);
    expect(SP.pushAktiv()).toBe(false);
  });

  it("pushGeraetAuffrischen() bereinigt Merker und Abo bei rotiertem Server-VAPID-Schlüssel", async () => {
    const abgemeldet = [];
    const altAbo = {
      endpoint: "https://fcm.googleapis.com/fcm/send/alt",
      options: { applicationServerKey: OLD_BYTES.buffer },
      unsubscribe: async () => { abgemeldet.push("alt"); return true; },
    };
    const reg = { pushManager: { getSubscription: async () => altAbo } };
    Object.defineProperty(globalThis, "navigator", {
      configurable: true,
      writable: true,
      value: { serviceWorker: { getRegistration: async () => reg } },
    });
    vi.stubGlobal("fetch", async (url) => {
      if (url === "/zustellung/schluessel") {
        return new Response(JSON.stringify({ vapid: NEW_VAPID, pushAnmeldung: true, mail: false, mailbestaetigung: false }),
          { status: 200, headers: { "content-type": "application/json" } });
      }
      return new Response(JSON.stringify({ stand: [] }), { status: 200, headers: { "content-type": "application/json" } });
    });

    const SP = await import("../src/speicher.js");
    localStorage.setItem("centric:pushgeraet", JSON.stringify({ endpoint: altAbo.endpoint }));
    expect(SP.pushAktiv()).toBe(true);
    await SP.pushGeraetAuffrischen();
    expect(abgemeldet).toEqual(["alt"]);
    expect(SP.pushAktiv()).toBe(false);
  });

  it("pushGeraetAuffrischen() bewahrt zeit, sodass ein späteres zustellStatusLaden() eine neuere Anmeldung nicht durch altes 'erloschen' löscht", async () => {
    const neuAbo = {
      endpoint: "https://fcm.googleapis.com/fcm/send/neu",
      options: { applicationServerKey: NEW_BYTES.buffer },
      unsubscribe: async () => true,
    };
    const reg = { pushManager: { getSubscription: async () => neuAbo } };
    Object.defineProperty(globalThis, "navigator", {
      configurable: true,
      writable: true,
      value: { serviceWorker: { getRegistration: async () => reg } },
    });
    vi.stubGlobal("fetch", async (url) => {
      if (url === "/zustellung/schluessel") {
        return new Response(JSON.stringify({ vapid: NEW_VAPID, pushAnmeldung: true, mail: false, mailbestaetigung: false }),
          { status: 200, headers: { "content-type": "application/json" } });
      }
      return new Response(JSON.stringify({
        stand: [{ nachricht: "n1", kanal: "push", stand: "uebersprungen", grund: "erloschen", zeit: "2026-12-20T10:00:00.000Z" }],
      }), { status: 200, headers: { "content-type": "application/json" } });
    });

    const SP = await import("../src/speicher.js");
    const neuZeit = "2026-12-20T11:00:00.000Z";
    localStorage.setItem("centric:pushgeraet", JSON.stringify({ endpoint: neuAbo.endpoint, zeit: neuZeit }));
    await SP.pushGeraetAuffrischen();
    expect(JSON.parse(localStorage.getItem("centric:pushgeraet"))).toEqual({ endpoint: neuAbo.endpoint, zeit: neuZeit });
    await SP.zustellStatusLaden();
    expect(SP.pushAktiv()).toBe(true);
    expect(JSON.parse(localStorage.getItem("centric:pushgeraet"))).toEqual({ endpoint: neuAbo.endpoint, zeit: neuZeit });
  });

  it("pushGeraetAuffrischen() fragt GET /zustellung/status nicht ab, wenn kein Push-Merker gesetzt ist (verhindert 400-Rennen bei zugang===null)", async () => {
    const abo = {
      endpoint: "https://fcm.googleapis.com/fcm/send/neu-ohne-merker",
      options: { applicationServerKey: NEW_BYTES.buffer },
      unsubscribe: async () => true,
    };
    const reg = { pushManager: { getSubscription: async () => abo } };
    Object.defineProperty(globalThis, "navigator", {
      configurable: true,
      writable: true,
      value: { serviceWorker: { getRegistration: async () => reg } },
    });
    const aufrufe = [];
    vi.stubGlobal("fetch", async (url) => {
      aufrufe.push(String(url));
      if (url === "/zustellung/schluessel") {
        return new Response(JSON.stringify({ vapid: NEW_VAPID, pushAnmeldung: true, mail: false, mailbestaetigung: false }),
          { status: 200, headers: { "content-type": "application/json" } });
      }
      return new Response(JSON.stringify({ fehler: "Dieser Zugang ist keiner Person zugeordnet." }),
        { status: 400, headers: { "content-type": "application/json" } });
    });

    const SP = await import("../src/speicher.js");
    expect(localStorage.getItem("centric:pushgeraet")).toBeNull();
    await SP.pushGeraetAuffrischen();
    expect(aufrufe).toEqual(["/zustellung/schluessel"]);
    expect(aufrufe).not.toContain("/zustellung/status");
  });

  it("pushEinschalten() stellt vorherGeraet wieder her, wenn passt === true und Server nicht mit 404/410 ablehnt", async () => {
    const abo = {
      endpoint: "https://fcm.googleapis.com/fcm/send/gleich",
      options: { applicationServerKey: NEW_BYTES.buffer },
      unsubscribe: async () => true,
      toJSON: () => ({ endpoint: "https://fcm.googleapis.com/fcm/send/gleich", keys: { p256dh: "a", auth: "b" } }),
    };
    const reg = { pushManager: { getSubscription: async () => abo, subscribe: async () => abo } };
    Object.defineProperty(globalThis, "navigator", {
      configurable: true,
      writable: true,
      value: { serviceWorker: { register: async () => reg, getRegistration: async () => reg, ready: Promise.resolve(reg) } },
    });
    let status = 500;
    let body = { fehler: "kurzer ausfall" };
    vi.stubGlobal("fetch", async (url) => {
      if (url === "/zustellung/schluessel") {
        return new Response(JSON.stringify({ vapid: NEW_VAPID, pushAnmeldung: true, mail: false, mailbestaetigung: false }),
          { status: 200, headers: { "content-type": "application/json" } });
      }
      return new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
    });

    const SP = await import("../src/speicher.js");
    const altZeit = "2026-12-20T09:00:00.000Z";
    localStorage.setItem("centric:pushgeraet", JSON.stringify({ endpoint: abo.endpoint, zeit: altZeit }));
    await expect(SP.pushEinschalten("p1")).rejects.toThrow();
    expect(JSON.parse(localStorage.getItem("centric:pushgeraet"))).toEqual({ endpoint: abo.endpoint, zeit: altZeit });

    status = 423;
    body = { grund: "push-anmeldung-gesperrt" };
    await expect(SP.pushEinschalten("p1")).rejects.toThrow();
    expect(JSON.parse(localStorage.getItem("centric:pushgeraet"))).toEqual({ endpoint: abo.endpoint, zeit: altZeit });
  });
});

/* ================= 6. webpush.mjs: VAPID-Werte trimmen ================== */
describe("6. sendePush: trimmt VAPID_PUBLIC und VAPID_PRIVATE wie /zustellung/schluessel", () => {
  it("läuft bei Leerzeichen-VAPID trocken und übergibt getrimmte Schlüssel an setVapidDetails", async () => {
    const vorher = {
      VAPID_PUBLIC: process.env.VAPID_PUBLIC,
      VAPID_PRIVATE: process.env.VAPID_PRIVATE,
    };
    const aufrufe = [];
    vi.resetModules();
    vi.doMock("web-push", () => ({
      setVapidDetails: (...args) => aufrufe.push(args),
      sendNotification: async () => ({ statusCode: 201 }),
    }));
    try {
      const { sendePush } = await import("../server/lib/webpush.mjs");
      process.env.VAPID_PUBLIC = "   ";
      process.env.VAPID_PRIVATE = "  \n ";
      const trocken = await sendePush({ endpoint: "https://fcm.googleapis.com/fcm/send/t", keys: {} }, "T", "X", null);
      expect(trocken).toEqual({ ok: true, trocken: true });
      expect(aufrufe).toEqual([]);

      process.env.VAPID_PUBLIC = "  BPUB-TRIM \n";
      process.env.VAPID_PRIVATE = "\tBPRIV-TRIM  ";
      const ok = await sendePush({ endpoint: "https://fcm.googleapis.com/fcm/send/t", keys: {} }, "T", "X", null);
      expect(ok).toEqual({ ok: true });
      expect(aufrufe).toHaveLength(1);
      expect(aufrufe[0][1]).toBe("BPUB-TRIM");
      expect(aufrufe[0][2]).toBe("BPRIV-TRIM");
    } finally {
      vi.doUnmock("web-push");
      if (vorher.VAPID_PUBLIC === undefined) delete process.env.VAPID_PUBLIC;
      else process.env.VAPID_PUBLIC = vorher.VAPID_PUBLIC;
      if (vorher.VAPID_PRIVATE === undefined) delete process.env.VAPID_PRIVATE;
      else process.env.VAPID_PRIVATE = vorher.VAPID_PRIVATE;
    }
  });
});
