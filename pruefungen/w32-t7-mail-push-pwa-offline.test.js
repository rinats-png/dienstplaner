/* ==========================================================================
   W32-T7 — Mail, Web-Push, Service Worker, PWA-Manifest & Offline-Sync (E2E)

   Prüft lokal, deterministisch und ohne externes Netz:
     1. SMTP/Resend-Header-Hygiene, Vorlagen ohne interne `.md`-Leaks,
        NUL-/CRLF-Schutz, PII-Schwärzung in Fehlertexten, sicherer Rückfall.
     2. Web-Push-Lebenszyklus: halbkonfiguriertes VAPID (fail-closed),
        410-Gone-Bereinigung ohne Löschen einer neueren Anmeldung, Opt-out,
        VAPID-Rotation in betreiberPushEinschalten().
     3. PWA-Manifest, Service Worker (`public/sw.js`) & Offline-Sync:
        Icon-/Shortcut-Integrität, kein Auth-/PII-/Teilantwort-Caching,
        401/403-Bereinigung, Race-Schutz bei Logout/Mandantenwechsel
        (`datenLoeschStand`), sofortiger Cache-Löschstart in
        `offlineDatenLoeschen()`, Stempelpuffer-Konfliktauflösung.
   ========================================================================== */

import { describe, it, expect, beforeAll, afterAll, beforeEach, afterEach, vi } from "vitest";
import { readFileSync, existsSync } from "node:fs";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import net from "node:net";
import vm from "node:vm";

const wp = vi.hoisted(() => ({ gesendet: [], antwort: null }));
vi.mock("web-push", () => ({
  setVapidDetails: () => {},
  sendNotification: async (anmeldung, nutzlast, opt) => {
    wp.gesendet.push({ anmeldung, nutzlast, opt });
    if (wp.antwort) {
      if (typeof wp.antwort === "function") return wp.antwort(anmeldung, nutzlast, opt);
      throw wp.antwort;
    }
    return { statusCode: 201 };
  },
}));

const WURZEL = path.resolve(import.meta.dirname, "..");
const lies = (rel) => readFileSync(path.join(WURZEL, rel), "utf8");
const liesBuf = (rel) => readFileSync(path.join(WURZEL, rel));
const HERKUNFT = "https://beispiel.invalid";
const UMGEBUNG = { ...process.env };
const echtesFetch = globalThis.fetch;
const PW = "nur-test-kennwort-w32-t7";
const SMTP_ENV = {
  CENTRIC_MAIL_WEG: "smtp",
  CENTRIC_SMTP_HOST: "smtp.beispiel.test",
  CENTRIC_SMTP_BENUTZER: "mailer@beispiel.test",
  CENTRIC_SMTP_PASSWORT: PW,
  CENTRIC_SMTP_ABSENDER: "CENTRIC <mailer@beispiel.test>",
};
const ENV_KEYS = [
  "CENTRIC_MAIL_WEG", "CENTRIC_SMTP_HOST", "CENTRIC_SMTP_PORT", "CENTRIC_SMTP_SICHER",
  "CENTRIC_SMTP_BENUTZER", "CENTRIC_SMTP_PASSWORT", "CENTRIC_SMTP_ABSENDER",
  "RESEND_API_KEY", "CENTRIC_ABSENDER",
  "VAPID_PUBLIC", "VAPID_PRIVATE", "VAPID_KONTAKT",
  "CENTRIC_PUSH_HOSTS", "CENTRIC_PUSH_ANMELDUNG_SPERRE", "CENTRIC_PUSH_ZUSTELLUNG_SPERRE",
  "CENTRIC_ALARM_EMPFAENGER", "CENTRIC_ZUSTELL_BACKOFF", "NODE_ENV",
];

const leereEnv = () => { for (const k of ENV_KEYS) delete process.env[k]; };
const basis64Url = (bytes) => Buffer.from(bytes).toString("base64")
  .replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");

function erstelleFakeSmtp(ver = {}) {
  const log = { befehle: [] };
  const server = net.createServer((s) => {
    let inDaten = false;
    let puffer = "";
    s.on("error", () => {});
    s.write("220 fake ESMTP\r\n");
    s.on("data", (d) => {
      puffer += d.toString("utf8");
      for (;;) {
        if (inDaten) {
          const ende = puffer.indexOf("\r\n.\r\n");
          if (ende < 0) return;
          puffer = puffer.slice(ende + 5);
          inDaten = false;
          s.write(ver.ENDE || "250 2.0.0 ok\r\n");
          continue;
        }
        const i = puffer.indexOf("\r\n");
        if (i < 0) return;
        const z = puffer.slice(0, i);
        puffer = puffer.slice(i + 2);
        log.befehle.push(z);
        const k = z.split(" ")[0].toUpperCase();
        if (ver[k]) { s.write(typeof ver[k] === "function" ? ver[k](z) : ver[k]); continue; }
        if (k === "EHLO") s.write("250-fake\r\n250 AUTH PLAIN\r\n");
        else if (k === "AUTH") s.write("235 ok\r\n");
        else if (k === "MAIL" || k === "RCPT") s.write("250 ok\r\n");
        else if (k === "DATA") { s.write("354 go\r\n"); inDaten = true; }
        else if (k === "QUIT") s.end("221 bye\r\n");
      }
    });
  });
  return new Promise((ok) => server.listen(0, "127.0.0.1", () => ok({
    log,
    port: /** @type {import("node:net").AddressInfo} */ (server.address()).port,
    close: () => new Promise((r) => server.close(r)),
  })));
}

function swUmgebung({ netzFn, fassung = "w32t7build01", aktiv = true } = {}) {
  const cachesMap = new Map();
  const pfad = (k) => (typeof k === "string" ? k : new URL(k.url).pathname);
  const netz = { fn: netzFn || (async () => new Response('{"ok":true}', { status: 200 })) };
  const caches = {
    alle: cachesMap,
    open: async (n) => {
      if (!cachesMap.has(n)) cachesMap.set(n, new Map());
      const m = cachesMap.get(n);
      return {
        put: async (k, r) => { m.set(pfad(k), r); },
        match: async (k) => m.get(pfad(k))?.clone(),
        delete: async (k) => m.delete(pfad(k)),
      };
    },
    keys: async () => [...cachesMap.keys()],
    delete: async (n) => cachesMap.delete(n),
  };
  const quelle = lies("public/sw.js").replace("__CENTRIC_BUILD__", fassung);
  const hoerer = {};
  const self = {
    addEventListener: (n, f) => { hoerer[n] = f; },
    location: { origin: HERKUNFT },
    registration: { active: aktiv ? {} : null, showNotification: async () => {} },
    clients: { claim: async () => {}, matchAll: async () => [], openWindow: async () => {} },
    skipWaiting: async () => {},
  };
  vm.runInNewContext(quelle, {
    self,
    caches,
    fetch: (a, opt) => netz.fn(typeof a === "string" ? a : new URL(a.url).pathname + new URL(a.url).search, opt),
    URL,
    Response,
    Headers,
    crypto: globalThis.crypto,
    TextEncoder,
    Promise,
    console,
  });
  const startFetch = (p, { method = "GET", mode = "cors", headers = {} } = {}) => {
    let antwort = null;
    const nach = [];
    hoerer.fetch({
      request: { method, url: HERKUNFT + p, mode, headers: new Headers(headers) },
      respondWith: (x) => { antwort = Promise.resolve(x); antwort.catch(() => {}); },
      waitUntil: (x) => nach.push(x),
    });
    return { antwort, nach };
  };
  const fetch = async (p, opt) => {
    const { antwort, nach } = startFetch(p, opt);
    if (!antwort) return null;
    const res = await antwort;
    await Promise.all(nach);
    return res;
  };
  const nachricht = async (data) => {
    const nach = [];
    hoerer.message({ data, waitUntil: (x) => nach.push(x) });
    await Promise.all(nach);
  };
  return { cachesMap, caches, netz, startFetch, fetch, nachricht };
}

function memStorage(init = {}) {
  const m = new Map(Object.entries(init));
  return {
    get length() { return m.size; },
    key: (i) => [...m.keys()][i] ?? null,
    getItem: (k) => (m.has(k) ? m.get(k) : null),
    setItem: (k, v) => { m.set(k, String(v)); },
    removeItem: (k) => { m.delete(k); },
  };
}

let wurzel, store, V, W, P, SMTP, ED;
beforeAll(async () => {
  wurzel = await mkdtemp(path.join(tmpdir(), "centric-w32-t7-"));
  process.env.CENTRIC_DATEN = wurzel;
  process.env.CENTRIC_ABLAGE = "dateien";
  process.env.CENTRIC_PFEFFER = "pfeffer-w32-t7-synthetisch-0123456789";
  const { getStore } = await import("../server/lib/ablage.mjs");
  store = getStore({ name: "centric", consistency: "strong" });
  V = await import("../server/lib/versand.mjs");
  W = await import("../server/lib/webpush.mjs");
  P = await import("../server/lib/post.mjs");
  SMTP = await import("../server/lib/post-smtp.mjs");
  ED = await import("../server/lib/email-design/index.mjs");
});

afterAll(async () => {
  globalThis.fetch = echtesFetch;
  await rm(wurzel, { recursive: true, force: true });
  for (const k of Object.keys(process.env)) if (!(k in UMGEBUNG)) delete process.env[k];
  Object.assign(process.env, UMGEBUNG);
});

beforeEach(() => {
  leereEnv();
  globalThis.fetch = echtesFetch;
  wp.gesendet.length = 0;
  wp.antwort = null;
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

/* ---------------- 1. SMTP, Vorlagen, Header-Hygiene & PII ---------------- */
describe("W32-T7 (1): SMTP-Header-Hygiene, Vorlagen-Leaks & PII-freie Fehler", () => {
  it("alle registrierten E-Mail-Vorlagen leaken weder DATENSCHUTZ-ENTWURF.md noch docs/-Pfade noch CRLF im Betreff", () => {
    const ids = ED.alleVorlagenIds();
    expect(ids.length).toBeGreaterThanOrEqual(30);
    const alarmEnv = { CENTRIC_ALARM_EMPFAENGER: "ops@beispiel.test" };
    for (const id of ids) {
      const r = ED.vorlageRendern(id, {
        name: "Testperson\r\nBcc: inj@beispiel.test",
        betrieb: "Testbetrieb\r\nX-Inj: 1",
        nachricht: "Probe <script>alert(1)</script>",
        empfaenger: id === "ki_kostenwarnung" ? "ops@beispiel.test" : undefined,
        mail: "probe@beispiel.test",
        link: "https://app.centric-dienstplanung.de/einladen",
        code: "ABCD-EFGH-JKLM",
      }, alarmEnv);
      expect(/[\r\n\0]/.test(r.betreff), `Betreff CRLF bei ${id}`).toBe(false);
      const gesamt = `${r.betreff}\n${r.text}\n${r.html || ""}`;
      expect(gesamt, `Leak .md in ${id}`).not.toMatch(/DATENSCHUTZ-ENTWURF|\.md\b|docs\/legal\//i);
      expect(r.html || "", `Unescaped script in ${id}`).not.toContain("<script>");
    }
  });

  it("smtpKonfig weist NUL-Zeichen im Anzeigenamen von CENTRIC_SMTP_ABSENDER ab", () => {
    const k = SMTP.smtpKonfig({
      ...SMTP_ENV,
      CENTRIC_SMTP_ABSENDER: "CENTRIC\x00Fake <mailer@beispiel.test>",
    });
    expect(k.zustand).toBe("fehler");
  });

  it("sendeSmtp schwärzt E-Mail-Adressen und Passwort in SMTP-Fehlertexten, behält aber Klasse/Ursache", async () => {
    const srv = await erstelleFakeSmtp({
      RCPT: `550 5.1.1 <zielperson@beispiel.test>: User unknown (${PW})\r\n`,
    });
    try {
      const r = await SMTP.sendeSmtp(
        "zielperson@beispiel.test",
        "Betreff",
        "Inhalt",
        {},
        {
          env: SMTP_ENV,
          frist: 2000,
          verbinden: () => new Promise((ok, nein) => {
            const s = net.connect(srv.port, "127.0.0.1");
            s.once("connect", () => ok(s));
            s.once("error", nein);
          }),
        },
      );
      expect(r).toMatchObject({ ok: false, klasse: "dauerhaft", ursache: "empfaenger" });
      expect(r.fehler).not.toContain("zielperson@beispiel.test");
      expect(r.fehler).not.toContain(PW);
      expect(r.fehler).toContain("[adresse]");
    } finally {
      await srv.close();
    }
  });

  it("sendeSmtp behält bei 550 5.7.1 Relaying denied Klasse konfiguration ohne Empfängersperre und ohne PII", async () => {
    const srv = await erstelleFakeSmtp({
      RCPT: "550 5.7.1 <zielperson@beispiel.test>: Relaying denied\r\n",
    });
    try {
      const r = await SMTP.sendeSmtp(
        "zielperson@beispiel.test",
        "Betreff",
        "Inhalt",
        {},
        {
          env: SMTP_ENV,
          frist: 2000,
          verbinden: () => new Promise((ok, nein) => {
            const s = net.connect(srv.port, "127.0.0.1");
            s.once("connect", () => ok(s));
            s.once("error", nein);
          }),
        },
      );
      expect(r.ok).toBe(false);
      expect(r.klasse).toBe("konfiguration");
      expect(r.ursache).toBeUndefined();
      expect(r.fehler).not.toContain("zielperson@beispiel.test");
    } finally {
      await srv.close();
    }
  });

  it("sendeMail (Resend-Weg) schwärzt E-Mail-Adressen in Provider-Fehlertexten, behält aber mailFehler-Zuordnung", async () => {
    process.env.RESEND_API_KEY = "re_test_nur_zum_pruefen";
    process.env.CENTRIC_ABSENDER = "CENTRIC <post@beispiel.test>";
    globalThis.fetch = async () => ({
      ok: false,
      status: 422,
      text: async () => JSON.stringify({
        name: "validation_error",
        message: "Invalid `to` field: opfer@beispiel.test",
      }),
      headers: new Headers(),
    });
    const r = await P.sendeMail("opfer@beispiel.test", "Betreff", "Text");
    expect(r).toMatchObject({ ok: false, status: 422, klasse: "dauerhaft", ursache: "empfaenger" });
    expect(r.fehler).not.toContain("opfer@beispiel.test");
    expect(r.fehler).toContain("[adresse]");
  });

  it("PII-Schwärzung greift auch, wenn E-Mail-Adressen die 120-/200-Zeichen-Abschnittsgrenze kreuzen (und richtlinie prüft volle SMTP-Zeile)", async () => {
    const mailGrenze = "vorname.nachname@beispiel.test";
    const smtpPrefix = "x".repeat(100);
    const srv = await erstelleFakeSmtp({
      RCPT: `550 5.1.1 ${smtpPrefix} <${mailGrenze}> ${"z".repeat(40)} relaying denied\r\n`,
    });
    try {
      const rSmtp = await SMTP.sendeSmtp(
        mailGrenze,
        "Betreff",
        "Inhalt",
        {},
        {
          env: SMTP_ENV,
          frist: 2000,
          verbinden: () => new Promise((ok, nein) => {
            const s = net.connect(srv.port, "127.0.0.1");
            s.once("connect", () => ok(s));
            s.once("error", nein);
          }),
        },
      );
      expect(rSmtp.ok).toBe(false);
      expect(rSmtp.klasse).toBe("konfiguration");
      expect(rSmtp.ursache).toBeUndefined();
      expect(rSmtp.fehler).not.toContain("vorname.nachname");
      expect(rSmtp.fehler).not.toContain("@beispiel");
      expect(rSmtp.fehler).toContain("[adresse]");
    } finally {
      await srv.close();
    }

    process.env.RESEND_API_KEY = "re_test_nur_zum_pruefen";
    process.env.CENTRIC_ABSENDER = "CENTRIC <post@beispiel.test>";
    const resendPrefix = "y".repeat(130);
    globalThis.fetch = async () => ({
      ok: false,
      status: 422,
      text: async () => JSON.stringify({
        name: "validation_error",
        message: `${resendPrefix} Invalid \`to\` field: ${mailGrenze}`,
      }),
      headers: new Headers(),
    });
    const rResend = await P.sendeMail(mailGrenze, "Betreff", "Text");
    expect(rResend).toMatchObject({ ok: false, status: 422, klasse: "dauerhaft", ursache: "empfaenger" });
    expect(rResend.fehler).not.toContain("vorname");
    expect(rResend.fehler).not.toContain("@beispiel");
    expect(rResend.fehler).toContain("[adresse]");
  });

  it("sendeMail fällt bei nicht erreichbarem SMTP-Server sicher auf temporaer zurück (ohne Exception)", async () => {
    const srv = await erstelleFakeSmtp();
    const port = srv.port;
    await srv.close();
    const r = await SMTP.sendeSmtp(
      "ziel@beispiel.test",
      "Betreff",
      "Text",
      {},
      {
        env: SMTP_ENV,
        frist: 1000,
        verbinden: () => new Promise((ok, nein) => {
          const s = net.connect(port, "127.0.0.1");
          s.once("connect", () => ok(s));
          s.once("error", nein);
        }),
      },
    );
    expect(r).toMatchObject({ ok: false, klasse: "temporaer" });
    expect(r.fehler).not.toContain(PW);
  });
});

/* ---------------- 2. Web-Push-Lebenszyklus & Opt-out ---------------- */
describe("W32-T7 (2): Web-Push VAPID-Prüfung, 410-Race, Opt-out & Betreiber-Rotation", () => {
  it("halbkonfiguriertes VAPID (nur public oder nur private) liefert Konfigurationsfehler statt Trockenlauf-OK", async () => {
    const anm = { endpoint: "https://fcm.googleapis.com/fcm/send/a", keys: { p256dh: "k", auth: "a" } };

    process.env.VAPID_PUBLIC = "nur-public";
    delete process.env.VAPID_PRIVATE;
    expect(await W.sendePush(anm, "T", "X", null)).toEqual({
      ok: false,
      erloschen: false,
      klasse: "konfiguration",
      fehler: "vapid",
    });

    delete process.env.VAPID_PUBLIC;
    process.env.VAPID_PRIVATE = "nur-private";
    expect(await W.sendePush(anm, "T", "X", null)).toEqual({
      ok: false,
      erloschen: false,
      klasse: "konfiguration",
      fehler: "vapid",
    });

    delete process.env.VAPID_PRIVATE;
    expect(await W.sendePush(anm, "T", "X", null)).toEqual({ ok: true, trocken: true });
  });

  it("versand.mjs löscht bei 410 Gone eine abgelaufene Push-Anmeldung, aber NICHT eine inzwischen erneuerte Anmeldung", async () => {
    process.env.VAPID_PUBLIC = "pub-w32";
    process.env.VAPID_PRIVATE = "priv-w32";
    const raum = "w32push";
    const jetzt = Date.parse("2026-12-31T10:00:00.000Z");
    const m = {
      id: "m-p",
      name: "Betrieb",
      personen: [
        { id: "p1", vorname: "A", nachname: "B", rolle: "mitarbeiter" },
        { id: "p2", vorname: "C", nachname: "D", rolle: "mitarbeiter", zustellung: { kanal: { push: false } } },
      ],
      nachrichten: [
        { id: "n-race", personId: "p1", art: "offeneSchicht", titel: "T", text: "X", ziel: "meine", erstellt: new Date(jetzt).toISOString() },
        { id: "n-optout", personId: "p2", art: "offeneSchicht", titel: "T", text: "X", ziel: "meine", erstellt: new Date(jetzt).toISOString() },
      ],
    };
    const keyP1 = V.pushSchluessel(raum, m.id, "p1");
    const keyP2 = V.pushSchluessel(raum, m.id, "p2");
    await store.setJSON(keyP1, { endpoint: "https://fcm.googleapis.com/fcm/send/alt", keys: {} });
    await store.setJSON(keyP2, { endpoint: "https://fcm.googleapis.com/fcm/send/optout", keys: {} });

    wp.antwort = async () => {
      // Simuliert gleichzeitige Neuanmeldung mit anderem Endpunkt während des laufenden Push-Versands.
      await store.setJSON(keyP1, { endpoint: "https://fcm.googleapis.com/fcm/send/neu", keys: {} });
      throw Object.assign(new Error("gone"), { statusCode: 410 });
    };

    await V.zustellen(store, { raum, bestand: { mandanten: [m] }, m, ids: ["n-race", "n-optout"], jetzt });

    expect(await store.get(keyP1, { type: "json" })).toEqual({
      endpoint: "https://fcm.googleapis.com/fcm/send/neu",
      keys: {},
    });
    expect(await store.get(V.statusSchluessel(raum, m.id, "n-race", "push"), { type: "json" }))
      .toMatchObject({ status: "uebersprungen", grund: "erloschen" });
    expect(await store.get(V.statusSchluessel(raum, m.id, "n-optout", "push"), { type: "json" }))
      .toMatchObject({ status: "uebersprungen", grund: "aus" });
    expect(wp.gesendet).toHaveLength(1);
  });

  it("betreiberPushEinschalten ersetzt vorhandenes Abo bei rotiertem VAPID-Schlüssel", async () => {
    const oldBytes = new Uint8Array([1, 2, 3, 4]);
    const newBytes = new Uint8Array([5, 6, 7, 8]);
    const newVapid = basis64Url(newBytes);
    const abgemeldet = [];
    const subscribeOpts = [];
    const altAbo = {
      endpoint: "https://fcm.googleapis.com/fcm/send/betr-alt",
      options: { applicationServerKey: oldBytes.buffer },
      unsubscribe: async () => { abgemeldet.push("betr-alt"); return true; },
      toJSON: () => ({ endpoint: "https://fcm.googleapis.com/fcm/send/betr-alt", keys: { p256dh: "a", auth: "b" } }),
    };
    const neuAbo = {
      endpoint: "https://fcm.googleapis.com/fcm/send/betr-neu",
      options: { applicationServerKey: newBytes.buffer },
      unsubscribe: async () => true,
      toJSON: () => ({ endpoint: "https://fcm.googleapis.com/fcm/send/betr-neu", keys: { p256dh: "c", auth: "d" } }),
    };
    const reg = {
      pushManager: {
        getSubscription: async () => altAbo,
        subscribe: async (opts) => { subscribeOpts.push(opts); return neuAbo; },
      },
    };
    vi.stubGlobal("localStorage", memStorage());
    vi.stubGlobal("sessionStorage", memStorage({ "centric:token": "tok-betr" }));
    vi.stubGlobal("Notification", { permission: "granted", requestPermission: async () => "granted" });
    vi.stubGlobal("document", { addEventListener: () => {}, removeEventListener: () => {}, visibilityState: "visible" });
    vi.stubGlobal("window", { PushManager: function PushManager() {}, addEventListener: () => {}, removeEventListener: () => {} });
    vi.stubGlobal("navigator", {
      serviceWorker: { register: async () => reg, getRegistration: async () => reg, ready: Promise.resolve(reg) },
    });
    const lagePayloads = [];
    vi.stubGlobal("fetch", async (url, opt = {}) => {
      if (url === "/lage") {
        lagePayloads.push(JSON.parse(opt.body));
        return new Response(JSON.stringify({ ok: true }), { status: 200, headers: { "content-type": "application/json" } });
      }
      return new Response("{}", { status: 404 });
    });

    vi.resetModules();
    const SP = await import("../src/speicher.js");
    const r = await SP.betreiberPushEinschalten(newVapid);
    expect(r).toEqual({ ok: true });
    expect(abgemeldet).toEqual(["betr-alt"]);
    expect(subscribeOpts).toHaveLength(1);
    expect([...subscribeOpts[0].applicationServerKey]).toEqual([...newBytes]);
    expect(lagePayloads[0].anmeldung.endpoint).toBe(neuAbo.endpoint);
  });
});

/* ---------------- 3. PWA-Manifest, Service Worker & Offline-Sync ---------------- */
describe("W32-T7 (3): PWA-Manifest, Service-Worker-Isolation & Stempelpuffer", () => {
  it("Manifest-Icons existieren mit echten PNG-/SVG-Maßen und alle Shortcuts sind über verknuepfungsZiel gültig", async () => {
    vi.stubGlobal("document", { addEventListener: () => {}, removeEventListener: () => {}, visibilityState: "visible" });
    vi.stubGlobal("window", { addEventListener: () => {}, removeEventListener: () => {} });
    const { verknuepfungsZiel } = await import("../src/verknuepfung.js");
    const m = JSON.parse(lies("public/manifest.webmanifest"));
    expect(m.start_url).toBe("/");
    expect(m.scope).toBe("/");
    expect(m.display).toBe("standalone");
    expect(m.lang).toBe("de");
    expect(m.icons.some((i) => i.purpose === "maskable")).toBe(true);
    for (const icon of [...m.icons, ...m.shortcuts.flatMap((s) => s.icons || [])]) {
      const rel = path.join("public", icon.src.replace(/^\//, ""));
      expect(existsSync(path.join(WURZEL, rel)), icon.src).toBe(true);
      if (icon.src.endsWith(".png")) {
        const buf = liesBuf(rel);
        expect(buf.subarray(0, 8).toString("hex"), icon.src).toBe("89504e470d0a1a0a");
        const [w, h] = icon.sizes.split("x").map(Number);
        expect(buf.readUInt32BE(16), `${icon.src} width`).toBe(w);
        expect(buf.readUInt32BE(20), `${icon.src} height`).toBe(h);
      }
    }
    for (const s of m.shortcuts) {
      expect(verknuepfungsZiel(new URL(s.url, HERKUNFT).search), s.url).not.toBeNull();
    }
  });

  it("sw.js räumt centric-daten-* bei 403 genauso wie bei 401 und cacht weder 204/206 noch Auth-/Zustell-Pfade", async () => {
    const sw = swUmgebung({
      netzFn: async () => new Response('{"sitzung":"a"}', { status: 200, headers: { "content-type": "application/json" } }),
    });
    const auth = { authorization: "Bearer tok-a", "x-centric-offline-erlaubt": "ja" };
    await sw.fetch("/api/bestand", { headers: auth });
    expect(sw.cachesMap.has("centric-daten-w32t7build01")).toBe(true);

    // 403 muss den Daten-Cache leeren.
    sw.netz.fn = async () => new Response('{"fehler":"gesperrt"}', { status: 403, headers: { "content-type": "application/json" } });
    expect((await sw.fetch("/api/bestand", { headers: auth })).status).toBe(403);
    expect(sw.cachesMap.has("centric-daten-w32t7build01")).toBe(false);

    // 206 Partial Content darf keinen Cache-Eintrag anlegen.
    sw.netz.fn = async () => new Response('{"teil":1}', { status: 206, headers: { "content-type": "application/json" } });
    expect((await sw.fetch("/api/bestand", { headers: auth })).status).toBe(206);
    expect(sw.cachesMap.has("centric-daten-w32t7build01")).toBe(false);

    // Auth-, Account-, Zustell- und Stempel-Pfade werden nicht abgefangen.
    for (const p of ["/api/anmelden", "/api/abmelden", "/api/account/anmelden", "/api/stempeln", "/zustellung/status"]) {
      expect(await sw.fetch(p, { headers: auth }), p).toBeNull();
    }
  });

  it("sw.js verhindert das Wiederanlegen von centric-daten-* durch eine laufende Anfrage nach Logout/daten-loeschen", async () => {
    let loeseAlt;
    let gestartet;
    const imFlug = new Promise((ok) => { gestartet = ok; });
    const sw = swUmgebung({
      netzFn: () => new Promise((ok) => {
        loeseAlt = () => ok(new Response('{"tenant":"alt"}', { status: 200, headers: { "content-type": "application/json" } }));
        gestartet();
      }),
    });
    const flugAlt = sw.startFetch("/api/bestand", {
      headers: { authorization: "Bearer tok-alt", "x-centric-offline-erlaubt": "ja" },
    });
    await imFlug;
    // Nutzer meldet sich ab, bevor das laufende GET /api/bestand zurückkehrt.
    await sw.nachricht({ art: "daten-loeschen" });
    loeseAlt();
    expect((await flugAlt.antwort).status).toBe(200);
    await Promise.all(flugAlt.nach);
    expect(sw.cachesMap.has("centric-daten-w32t7build01")).toBe(false);

    // Eine spätere Anmeldung derselben oder einer neuen Sitzung darf normal cachen.
    sw.netz.fn = async () => new Response('{"tenant":"neu"}', { status: 200, headers: { "content-type": "application/json" } });
    await sw.fetch("/api/bestand", {
      headers: { authorization: "Bearer tok-neu", "x-centric-offline-erlaubt": "ja" },
    });
    const gespeichert = await (await sw.caches.open("centric-daten-w32t7build01")).match("bestand");
    expect(await gespeichert.text()).toBe('{"tenant":"neu"}');
  });

  it("offlineDatenLoeschen() startet das Löschen von centric-daten-* sofort, auch wenn IndexedDB noch hängt", async () => {
    const geloeschteCaches = [];
    const gepostet = [];
    let oeffnenAufgerufen = false;
    vi.stubGlobal("localStorage", memStorage());
    vi.stubGlobal("sessionStorage", memStorage({ "centric:token": "tok-logout" }));
    vi.stubGlobal("document", { addEventListener: () => {}, removeEventListener: () => {}, visibilityState: "visible" });
    vi.stubGlobal("window", { addEventListener: () => {}, removeEventListener: () => {} });
    vi.stubGlobal("caches", {
      keys: async () => ["centric-daten-alt", "centric-schale-alt"],
      delete: async (n) => { geloeschteCaches.push(n); return true; },
    });
    vi.stubGlobal("navigator", {
      serviceWorker: {
        getRegistration: async () => ({ active: { postMessage: (msg) => gepostet.push(msg) } }),
      },
    });
    vi.stubGlobal("indexedDB", {
      open: () => {
        oeffnenAufgerufen = true;
        return {}; // hängt absichtlich (weder onsuccess noch onerror)
      },
    });

    vi.resetModules();
    const SP = await import("../src/speicher.js");
    SP.offlineDatenLoeschen("inhaber-1");
    await new Promise((r) => setTimeout(r, 20));
    expect(oeffnenAufgerufen).toBe(true);
    expect(gepostet).toContainEqual({ art: "daten-loeschen" });
    expect(geloeschteCaches).toEqual(["centric-daten-alt"]);
  });

  it("Stempelpuffer behandelt 409 STEMPEL_KONFLIKT als vorübergehend, sonstige 409 als abgelehnt und trennt Inhaber bei 401", async () => {
    const PUF = await import("../src/stempelpuffer.js");
    const speicher = PUF.speicherFluechtig();
    const e1 = await PUF.erfassen(speicher, { art: "start", inhaber: "p-a", jetzt: new Date("2026-12-30T06:00:00Z"), koord: { lat: 52.5, lon: 13.4, accuracy: 10 } });
    const e2 = await PUF.erfassen(speicher, { art: "ende", inhaber: "p-a", jetzt: new Date("2026-12-30T14:00:00Z") });
    await PUF.erfassen(speicher, { art: "start", inhaber: "p-b", jetzt: new Date("2026-12-30T07:00:00Z") });

    // 409 STEMPEL_KONFLIKT hält die Reihe an (e2 überholt e1 nicht) und behält die Idempotenz-ID.
    const rKonflikt = await PUF.abarbeiten(
      speicher,
      "p-a",
      async () => ({ status: 409, daten: { code: "STEMPEL_KONFLIKT" } }),
      { jetzt: () => Date.parse("2026-12-30T14:05:00Z"), zufall: () => 0 },
    );
    expect(rKonflikt.angehalten).toBe("voruebergehend");
    expect(rKonflikt.ergebnisse[e1.id]).toMatchObject({ art: "wartet", status: 409, code: "STEMPEL_KONFLIKT" });
    expect(rKonflikt.ergebnisse[e2.id]).toEqual({ art: "wartet" });

    // 401 stoppt ohne Versuchszähler-Erhöhung und berührt p-b nicht.
    const r401 = await PUF.abarbeiten(
      speicher,
      "p-a",
      async () => ({ status: 401, daten: null }),
      { jetzt: () => Date.parse("2026-12-30T14:20:00Z") },
    );
    expect(r401.angehalten).toBe("abgemeldet");
    const nach401 = await PUF.ereignisseVon(speicher, "p-a");
    expect(nach401[0].versuche).toBe(1);

    // Nicht-Konflikt-409 wird ehrlich abgelehnt (nicht verworfen) und blockiert e2 nicht.
    const rEnd = await PUF.abarbeiten(
      speicher,
      "p-a",
      async (ev) => (ev.id === e1.id
        ? { status: 409, daten: { fehler: "Monat abgeschlossen." } }
        : { status: 200, daten: { ok: true, datum: "2026-12-30", zeit: "14:00" } }),
      { jetzt: () => Date.parse("2026-12-30T14:30:00Z") },
    );
    expect(rEnd.ergebnisse[e1.id]).toMatchObject({ art: "abgelehnt", grund: "Monat abgeschlossen." });
    expect(rEnd.ergebnisse[e2.id]).toMatchObject({ art: "ok" });
    expect(await PUF.ereignisseVon(speicher, "p-b")).toHaveLength(1);

    // Logout nach > 24 h entfernt bestätigte Einträge und alte Geo-Koordinaten, behält aber abgelehnte sichtbar.
    const wartend = await PUF.abmeldenAufraeumen(speicher, "p-a", {
      jetzt: () => Date.parse("2027-01-01T15:00:00Z"),
    });
    expect(wartend).toBe(0);
    const rest = await PUF.ereignisseVon(speicher, "p-a");
    expect(rest).toHaveLength(1);
    expect(rest[0]).toMatchObject({ id: e1.id, zustand: "abgelehnt", koord: null });
  });
});
