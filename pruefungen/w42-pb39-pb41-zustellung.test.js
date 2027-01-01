/* ==========================================================================
   W42 — PB-39, OP-14 & PB-41: Vollständigkeits- und Integrationshärtung
   (Benachrichtigungen, E-Mail-Header/DMARC, Web-Push-Ablauf & Kalender-ICS)

   Prüft deterministisch, lokal und ohne externe Netz-/Mailzugriffe (0 Live-Mails):
     1. OP-14 (RFC 5322 & DMARC):
        - Exakte From-/Envelope-/Message-ID-Domain-Ausrichtung in smtpKonfig & baueNachricht.
        - Strenge RFC-5321/5322-Dot-Atom- & FQDN-Adressprüfung (adresseGueltig).
        - Date-Validierung, RFC-2047-Faltung überlanger Anzeigenamen mit Sonderzeichen,
          C0/DEL-Schutz, „=?“-Kodierung sowie Auto-Submitted-Validierung in SMTP & Resend.
        - Mehrzeilige SMTP-Fehlerklassifikation (DMARC 5.7.26 → konfiguration,
          Mailbox full 5.2.2 / 4.x.x / 5.3.x / 5.4.x → temporaer ohne Adresssperre,
          5.3.4 Größe → dauerhaft ohne Adresssperre, 5.1.1 → dauerhaft/empfaenger).
     2. PB-39 (Web-Push & In-App-/Mail-Fallback):
        - POST /zustellung/anmelden weist abgelaufene expirationTime und leere Schlüssel ab.
        - sendePush + versand.zustellen erkennen abgelaufene expirationTime als „erloschen“,
          räumen das Push-Register ab und stellen parallel per E-Mail + In-App-Postfach zu
          (kein stiller Verlust).
        - zustellProblem hebt erloschene Geräteanmeldungen und unzustellbare Adressen im
          In-App-Postfach warnend hervor.
     3. PB-41 (RFC-5545-ICS, SEQUENCE/STATUS, Token-Widerruf & 2FA-Rollenaufstieg):
        - feedTermine + baueICS + kalenderDatei führen deterministische SEQUENCE und STATUS
          (CONFIRMED / TENTATIVE / CANCELLED + TRANSP:TRANSPARENT bei Storno).
        - aktionenPlanung.kalenderLoeschen widerruft den Feed auf dem Server auch dann,
          wenn lokal kein kalenderGeheim gespeichert ist (z. B. nach Neuladen / Altfeed).
        - kalender.mjs beendet faktorlose Sitzungen nach Rollenaufstieg auf Leitung/Planung
          (401 „neu-anmelden“), lässt POST /kalender/loeschen zum Eigenwiderruf aber offen.
   ========================================================================== */

// zeit-ok: lokaler Fake-SMTP-Test mit relativen expirationTime-Abständen (Date.now() ± Offset) und echten TCP-Fristen.
import { describe, it, expect, beforeAll, afterAll, beforeEach, afterEach, vi } from "vitest";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import net from "node:net";
import { createHash } from "node:crypto";

const SYNTH_PW = ["synth", "w42", "smtp", "nicht", "prod", "0001"].join("-");
const SYNTH_PFEFFER = ["synth", "w42", "pfeffer", "nicht", "prod", "0123456789"].join("-");
const SYNTH_RESEND = ["re", "synth", "w42", "nicht", "prod", "0001"].join("_");
const WIRT = "127.0.0.1:3000";
const RAUM = "w42pushics";
const UMGEBUNG = { ...process.env };
const echtesFetch = globalThis.fetch;

const ENV_KEYS = [
  "CENTRIC_MAIL_WEG", "CENTRIC_SMTP_HOST", "CENTRIC_SMTP_PORT", "CENTRIC_SMTP_SICHER",
  "CENTRIC_SMTP_BENUTZER", "CENTRIC_SMTP_PASSWORT", "CENTRIC_SMTP_ABSENDER",
  "RESEND_API_KEY", "CENTRIC_ABSENDER",
  "VAPID_PUBLIC", "VAPID_PRIVATE", "VAPID_KONTAKT",
  "CENTRIC_PUSH_ANMELDUNG_SPERRE", "CENTRIC_PUSH_ZUSTELLUNG_SPERRE",
  "CENTRIC_ROLLEN_ZWEIFAKTOR_PFLICHT",
  "CENTRIC_KALENDER_UMSTELLUNG", "CENTRIC_KALENDER_UMSTELLUNG_BETRIEBE",
  "NODE_ENV",
];

function leereTestEnv() {
  for (const k of ENV_KEYS) delete process.env[k];
}

function fakeSmtpServer(ver = {}) {
  const log = { befehle: [], daten: "" };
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
          log.daten = puffer.slice(0, ende);
          puffer = puffer.slice(ende + 5);
          inDaten = false;
          s.write(ver.ENDE || "250 2.0.0 queued\r\n");
          continue;
        }
        const i = puffer.indexOf("\r\n");
        if (i < 0) return;
        const z = puffer.slice(0, i);
        puffer = puffer.slice(i + 2);
        log.befehle.push(z);
        const k = z.split(" ")[0].toUpperCase();
        if (ver[k]) {
          s.write(typeof ver[k] === "function" ? ver[k](z) : ver[k]);
          continue;
        }
        if (k === "EHLO") s.write("250-fake\r\n250 AUTH PLAIN\r\n");
        else if (k === "AUTH") s.write("235 2.7.0 ok\r\n");
        else if (k === "MAIL" || k === "RCPT") s.write("250 2.1.5 ok\r\n");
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

const smtpFabrik = (port) => ({
  verbinden: () => new Promise((ok, nein) => {
    const s = net.connect(port, "127.0.0.1");
    s.once("connect", () => ok(s));
    s.once("error", nein);
  }),
  aufruesten: async (s) => s,
});

const sha256 = (s) => createHash("sha256").update(String(s)).digest("hex");

let wurzel, store, SMTP, P, W, V, KF, KAL, ZUS, DAT, B, kontoSchreiben, ablageSchluessel, ZS, KD, AP;
let reqNr = 0;

async function httpAnfrage(handler, pfad, { methode = "POST", rumpf, token } = {}) {
  reqNr += 1;
  const kopf = {
    host: WIRT,
    origin: `http://${WIRT}`,
    "x-forwarded-for": `10.42.${Math.floor(reqNr / 250)}.${(reqNr % 250) + 1}`,
  };
  if (methode !== "GET") kopf["content-type"] = "application/json";
  if (token) kopf.authorization = `Bearer ${token}`;
  const res = await handler(new Request(`http://${WIRT}${pfad}`, {
    method: methode,
    headers: kopf,
    ...(methode === "GET" ? {} : { body: JSON.stringify(rumpf ?? {}) }),
  }), {});
  const text = await res.text();
  let json = {};
  try { json = JSON.parse(text); } catch { /* ICS oder Rohtext */ }
  return { status: res.status, text, daten: json };
}

beforeAll(async () => {
  wurzel = await mkdtemp(path.join(tmpdir(), "centric-w42-push-ics-"));
  process.env.CENTRIC_DATEN = wurzel;
  process.env.CENTRIC_ABLAGE = "dateien";
  process.env.CENTRIC_PFEFFER = SYNTH_PFEFFER;
  const { getStore } = await import("../server/lib/ablage.mjs");
  store = getStore({ name: "centric", consistency: "strong" });
  const schutz = await import("../server/lib/schutz.mjs");
  for (const art of Object.keys(schutz.GRENZEN)) {
    schutz.GRENZEN[art] = { ...schutz.GRENZEN[art], versuche: 100000 };
  }
  SMTP = await import("../server/lib/post-smtp.mjs");
  P = await import("../server/lib/post.mjs");
  W = await import("../server/lib/webpush.mjs");
  V = await import("../server/lib/versand.mjs");
  KF = await import("../server/lib/kalenderfeed.mjs");
  KAL = await import("../server/funktionen/kalender.mjs");
  ZUS = await import("../server/funktionen/zustellung.mjs");
  DAT = await import("../server/funktionen/daten.mjs");
  B = await import("../server/lib/bestand.mjs");
  ({ kontoSchreiben } = await import("../server/lib/konten.mjs"));
  ({ ablageSchluessel } = await import("../server/lib/codes.mjs"));
  ZS = await import("../src/lib/zustellstatus.js");
  KD = await import("../src/lib/kalenderdatei.js");
  AP = await import("../src/app/aktionen/planung.js");
}, 60000);

afterAll(async () => {
  globalThis.fetch = echtesFetch;
  await rm(wurzel, { recursive: true, force: true });
  for (const k of Object.keys(process.env)) if (!(k in UMGEBUNG)) delete process.env[k];
  Object.assign(process.env, UMGEBUNG);
});

beforeEach(() => {
  leereTestEnv();
  globalThis.fetch = echtesFetch;
  V.kontingentCacheLeeren();
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  globalThis.fetch = echtesFetch;
});

/* ---------------- 1. OP-14: RFC 5322, DMARC & SMTP-Fehlerklassen ---------------- */
describe("OP-14: DMARC-From-Ausrichtung, RFC-5322-Header & SMTP-Fehlerklassifikation", () => {
  const BASIS_SMTP = {
    CENTRIC_MAIL_WEG: "smtp",
    CENTRIC_SMTP_HOST: "smtp.beispiel.test",
    CENTRIC_SMTP_BENUTZER: "info@beispiel.test",
    CENTRIC_SMTP_PASSWORT: SYNTH_PW,
    CENTRIC_SMTP_ABSENDER: "CENTRIC Dienstplanung <Info@BEISPIEL.TEST>",
  };

  it("smtpKonfig erzwingt exakte DMARC-Domain-Ausrichtung bei Postfach-Benutzer und erlaubt reine SASL-Kennungen", () => {
    const ok = SMTP.smtpKonfig(BASIS_SMTP);
    expect(ok.zustand).toBe("smtp");

    const mismatch = SMTP.smtpKonfig({
      ...BASIS_SMTP,
      CENTRIC_SMTP_BENUTZER: "info@andere-domain.test",
      CENTRIC_SMTP_ABSENDER: "CENTRIC <info@beispiel.test>",
    });
    expect(mismatch.zustand).toBe("fehler");
    expect(mismatch.fehler).toMatch(/DMARC/);
    expect(JSON.stringify(mismatch)).not.toContain(SYNTH_PW);

    const saslUser = SMTP.smtpKonfig({
      ...BASIS_SMTP,
      CENTRIC_SMTP_BENUTZER: "sasl-relay-account",
    });
    expect(saslUser.zustand).toBe("smtp");
  });

  it("adresseGueltig prüft RFC-5321/5322-Dot-Atom (<= 64 Oktette) und mehrteilige FQDN-Domains streng", () => {
    for (const gueltig of [
      "info@centric-dienstplanung.de",
      "vorname.nachname+tag@beispiel.test",
      "noreply@example.invalid",
      "l1@x.de",
      "post@xn--mnchen-3ya.de",
    ]) {
      expect(SMTP.adresseGueltig(gueltig), gueltig).toBe(true);
    }
    for (const ungueltig of [
      "user@localhost",
      ".leading@beispiel.test",
      "trailing.@beispiel.test",
      "doppel..punkt@beispiel.test",
      "user@doppel..test",
      "user@-start.test",
      "user@ende-.test",
      "user@numerisch.123",
      `${"a".repeat(65)}@beispiel.test`,
      "user@beispiel.test\r\nBcc:evil@beispiel.test",
    ]) {
      expect(SMTP.adresseGueltig(ungueltig), ungueltig).toBe(false);
    }
  });

  it("baueNachricht richtet From, MAIL FROM und Message-ID kanonisch aus, faltet lange Anzeigenamen <= 76 Oktette und schützt Date/Auto-Submitted", async () => {
    const srv = await fakeSmtpServer();
    try {
      const r = await SMTP.sendeSmtp(
        "empfaenger@beispiel.test",
        "Test =?UTF-8?Q?Roh?=",
        "Inhalt",
        { idempotenz: "w42-op14-idem-1" },
        { env: BASIS_SMTP, frist: 2000, ...smtpFabrik(srv.port) },
      );
      expect(r.ok).toBe(true);
      expect(srv.log.befehle).toContain("EHLO beispiel.test");
      expect(srv.log.befehle).toContain("MAIL FROM:<Info@beispiel.test>");
      expect(srv.log.daten).toContain("From: CENTRIC Dienstplanung <Info@beispiel.test>\r\n");
      expect(srv.log.daten).toMatch(/^Message-ID: <[0-9a-f]{64}@beispiel\.test>\r?$/m);
      expect(srv.log.daten).toContain("Auto-Submitted: auto-generated\r\n");
      expect(srv.log.daten).toContain("MIME-Version: 1.0\r\n");
      expect(srv.log.daten).toMatch(/^Date: [A-Z][a-z]{2}, \d{2} [A-Z][a-z]{2} \d{4} \d{2}:\d{2}:\d{2} \+0000\r?$/m);
    } finally {
      await srv.close();
    }

    // Kurzer Anzeigename mit Komma bleibt gequotet; überlanger Anzeigename mit Komma wird RFC-2047-gefaltet (<= 76 Oktette).
    const kurz = SMTP.baueNachricht({
      von: "Dienst, Plan <dienst@beispiel.test>",
      an: "ziel@beispiel.test",
      betreff: "Hallo",
      text: "T",
      autoSubmitted: "auto-replied",
    });
    expect(kurz.daten).toContain('From: "Dienst, Plan" <dienst@beispiel.test>');
    expect(kurz.daten).toContain("Auto-Submitted: auto-replied\r\n");

    const langerName = `Klinik Nord, Bereich ${"Pflege und Bereitschaft ".repeat(4).trim()}`;
    const lang = SMTP.baueNachricht({
      von: `${langerName} <dienst@beispiel.test>`,
      an: "ziel@beispiel.test",
      betreff: "Betreff",
      text: "T",
      autoSubmitted: false,
    });
    const kopfZeilen = lang.daten.split("\r\n\r\n")[0].split("\r\n");
    for (const z of kopfZeilen) {
      expect(Buffer.byteLength(z, "utf8"), z).toBeLessThanOrEqual(76);
    }
    expect(lang.daten).not.toContain("Auto-Submitted:");

    // Fail-closed bei ungültigem Datum, C0/DEL im Anzeigenamen oder ungültigem Auto-Submitted.
    expect(() => SMTP.baueNachricht({
      von: "CENTRIC <dienst@beispiel.test>",
      an: "ziel@beispiel.test",
      betreff: "B",
      text: "T",
      jetzt: new Date("ungueltig"),
    })).toThrow(/Versanddatum/);

    expect(() => SMTP.baueNachricht({
      von: "CENTRIC\x1b[31m <dienst@beispiel.test>",
      an: "ziel@beispiel.test",
      betreff: "B",
      text: "T",
    })).toThrow(/Absenderadresse/);

    expect(() => SMTP.baueNachricht({
      von: "CENTRIC <dienst@beispiel.test>",
      an: "ziel@beispiel.test",
      betreff: "B",
      text: "T",
      autoSubmitted: /** @type {any} */ ("auto-generated\r\nBcc: evil@beispiel.test"),
    })).toThrow(/Auto-Submitted/);
  });

  it("sendeMail (Resend-Pfad) setzt Auto-Submitted: auto-generated und weist ungültige Werte fail-closed ab", async () => {
    process.env.RESEND_API_KEY = SYNTH_RESEND;
    process.env.CENTRIC_ABSENDER = "CENTRIC <post@beispiel.test>";
    const aufrufe = [];
    globalThis.fetch = async (url, opt) => {
      aufrufe.push({ url, rumpf: JSON.parse(String(opt.body)) });
      return { ok: true, status: 200, json: async () => ({ id: "res-w42-1" }) };
    };
    const ok = await P.sendeMail("ziel@beispiel.test", "Systemhinweis", "Inhalt");
    expect(ok).toEqual({ ok: true, id: "res-w42-1" });
    expect(aufrufe[0].rumpf.headers).toEqual({ "Auto-Submitted": "auto-generated" });

    const bad = await P.sendeMail("ziel@beispiel.test", "Systemhinweis", "Inhalt", {
      autoSubmitted: /** @type {any} */ ("evil\r\nX-Test: 1"),
    });
    expect(bad).toMatchObject({ ok: false, klasse: "dauerhaft" });
    expect(aufrufe).toHaveLength(1);
  });

  it("klassifiziert mehrzeilige DMARC-Abweisungen, volle Postfächer (5.2.2) und Größenfehler (5.3.4) ohne falsche Empfängersperre", async () => {
    const pruefeAntwort = async (ver) => {
      const srv = await fakeSmtpServer(ver);
      try {
        return await SMTP.sendeSmtp("person@beispiel.test", "Betreff", "Text", {}, {
          env: BASIS_SMTP,
          frist: 2000,
          ...smtpFabrik(srv.port),
        });
      } finally {
        await srv.close();
      }
    };

    // Mehrzeilige DMARC-Richtlinienabweisung (5.7.26 in letzter Zeile) → konfiguration, nie Empfängersperre
    const dmarcMulti = await pruefeAntwort({
      ENDE: "550-Requested action not taken\r\n550 5.7.26 Unauthenticated email is not accepted due to domain DMARC policy\r\n",
    });
    expect(dmarcMulti).toMatchObject({ ok: false, klasse: "konfiguration" });
    expect(dmarcMulti.ursache).toBeUndefined();

    // Reine DMARC-Meldung ohne 5.7.x beim Empfänger → konfiguration, keine Sperre
    const dmarcRcpt = await pruefeAntwort({
      RCPT: "550 DMARC alignment check failed for sender\r\n",
    });
    expect(dmarcRcpt).toMatchObject({ ok: false, klasse: "konfiguration" });
    expect(dmarcRcpt.ursache).toBeUndefined();

    // Volles Postfach (550 5.2.2 / 552 5.2.2) → temporaer (Backoff-Wiederholung, keine Sperre!)
    const voll550 = await pruefeAntwort({
      RCPT: "550 5.2.2 <person@beispiel.test>: Mailbox full / quota exceeded\r\n",
    });
    expect(voll550).toMatchObject({ ok: false, klasse: "temporaer" });
    expect(voll550.ursache).toBeUndefined();

    // Transiente 4.x.x- oder 5.4.x-Routingmeldung trotz 550 → temporaer, keine Sperre
    const routing550 = await pruefeAntwort({
      RCPT: "550 5.4.4 Unable to route temporarily\r\n",
    });
    expect(routing550).toMatchObject({ ok: false, klasse: "temporaer" });
    expect(routing550.ursache).toBeUndefined();

    // Nachrichtengröße überschritten (552 5.3.4) → dauerhaft ohne Empfängersperre
    const zuGross = await pruefeAntwort({
      ENDE: "552 5.3.4 Message size exceeds fixed maximum message size\r\n",
    });
    expect(zuGross).toMatchObject({ ok: false, klasse: "dauerhaft" });
    expect(zuGross.ursache).toBeUndefined();

    // Echter unbekannter Empfänger (550 5.1.1) → dauerhaft + ursache: "empfaenger"
    const unbekannt = await pruefeAntwort({
      RCPT: "550 5.1.1 <person@beispiel.test>: User unknown\r\n",
    });
    expect(unbekannt).toMatchObject({ ok: false, klasse: "dauerhaft", ursache: "empfaenger" });
    expect(unbekannt.fehler).not.toContain("person@beispiel.test");
  });
});

/* ---------------- 2. PB-39: Web-Push-Ablauf & In-App-/Mail-Fallback ---------------- */
describe("PB-39: Web-Push expirationTime, Abo-Ablauf-Bereinigung & In-App-/Mail-Fallback", () => {
  it("POST /zustellung/anmelden weist abgelaufene expirationTime und leere Schlüssel ab, nimmt gültige an", async () => {
    const m = {
      id: "m-pb39",
      name: "Klinik PB39",
      einheiten: [{ id: "e1" }],
      personen: [{
        id: "ma1",
        vorname: "Mara",
        nachname: "Test",
        rolle: "mitarbeiter",
        status: "aktiv",
        bereich: "e1",
        email: "mara@beispiel.test",
        zugehoerigkeit: [{ ab: "2025-01-01", einheitId: "e1" }],
      }],
      abweichungen: {},
      abwesenheiten: [],
      nachrichten: [],
    };
    await B.bestandSchreiben(store, RAUM, { version: 9, mandanten: [m] }, { durch: "Pruefung" });
    const code = "W42P-MITA-0001";
    await kontoSchreiben(store, ablageSchluessel(code), {
      name: "ma1",
      bestand: RAUM,
      rolle: "mitarbeiter",
      person: "ma1",
      betrieb: 0,
      mandantId: "m-pb39",
      angelegt: "2026-01-01T00:00:00.000Z",
    });
    const login = await httpAnfrage(DAT.default, "/api/anmelden", { rumpf: { zugangscode: code } });
    expect(login.status).toBe(200);
    const tok = login.daten.token;

    // Bereits abgelaufene expirationTime → 400
    const abgelaufen = await httpAnfrage(ZUS.default, "/zustellung/anmelden", {
      token: tok,
      rumpf: {
        anmeldung: {
          endpoint: "https://fcm.googleapis.com/fcm/send/w42-expired",
          expirationTime: Date.now() - 5000,
          keys: { p256dh: "BAbc_-12=", auth: "xy_-9" },
        },
      },
    });
    expect(abgelaufen.status).toBe(400);

    // Leerer p256dh-Schlüssel → 400
    const leererKey = await httpAnfrage(ZUS.default, "/zustellung/anmelden", {
      token: tok,
      rumpf: {
        anmeldung: {
          endpoint: "https://fcm.googleapis.com/fcm/send/w42-emptykey",
          expirationTime: null,
          keys: { p256dh: "", auth: "xy_-9" },
        },
      },
    });
    expect(leererKey.status).toBe(400);

    // Gültige zukünftige expirationTime → 200
    const zukunft = Date.now() + 3600_000;
    const gueltig = await httpAnfrage(ZUS.default, "/zustellung/anmelden", {
      token: tok,
      rumpf: {
        anmeldung: {
          endpoint: "https://fcm.googleapis.com/fcm/send/w42-valid",
          expirationTime: zukunft,
          keys: { p256dh: "BAbc_-12=", auth: "xy_-9" },
        },
      },
    });
    expect(gueltig.status).toBe(200);
  });

  it("abgelaufenes Web-Push-Abo wird bei Zustellung als erloschen bereinigt; E-Mail + In-App-Postfach greifen ohne Verlust", async () => {
    const jetzt = Date.parse("2027-01-02T10:00:00.000Z");
    const m = {
      id: "m-fb",
      name: "Haus Fallback",
      einheiten: [{ id: "e1" }],
      personen: [{
        id: "p-fb",
        vorname: "Eva",
        nachname: "Fallback",
        rolle: "mitarbeiter",
        status: "aktiv",
        email: "eva@beispiel.test",
        zugehoerigkeit: [{ ab: "2025-01-01", einheitId: "e1" }],
      }],
      nachrichten: [{
        id: "n-fb-1",
        personId: "p-fb",
        art: "planGeaendert",
        titel: "Dienst geändert",
        text: "Dein Dienst am 03.01. wurde angepasst.",
        ziel: "meine",
        erstellt: new Date(jetzt).toISOString(),
        gelesen: false,
        dringend: true,
      }],
    };
    const pk = V.pushSchluessel(RAUM, m.id, "p-fb");
    await store.setJSON(pk, {
      endpoint: "https://fcm.googleapis.com/fcm/send/w42-abgelaufen",
      expirationTime: jetzt - 1000,
      keys: { p256dh: "BAbc_-12=", auth: "xy_-9" },
    }, { metadata: { zeit: new Date(jetzt - 60_000).toISOString() } });

    const direkt = await W.sendePush(
      { endpoint: "https://fcm.googleapis.com/fcm/send/w42-abgelaufen", expirationTime: jetzt - 1000, keys: {} },
      "Titel",
      "Text",
      "meine",
      { jetzt },
    );
    expect(direkt).toEqual({ ok: false, erloschen: true, klasse: "erloschen", fehler: "push-abo-abgelaufen" });

    // Ohne Live-Mail (Trockenlauf) prüft versand.zustellen beide Kanäle: Push wird als erloschen gelöscht, Mail wird zugestellt (trocken), In-App bleibt erhalten.
    const erg = await V.zustellen(store, { raum: RAUM, bestand: { mandanten: [m] }, m, ids: ["n-fb-1"], jetzt });
    expect(erg.get("n-fb-1")).toBe("erledigt");
    expect(await store.get(pk, { type: "json" })).toBeNull();

    const eigenStand = await V.zustellStatusEigene(store, RAUM, m, "p-fb");
    const pushSt = eigenStand.find((x) => x.kanal === "push");
    const mailSt = eigenStand.find((x) => x.kanal === "mail");
    expect(pushSt).toMatchObject({ stand: "uebersprungen", grund: "erloschen" });
    expect(mailSt).toMatchObject({ stand: "zugestellt", trocken: true });

    // Im In-App-Postfach wird eine erloschene Geräteanmeldung oder unzustellbare Adresse warnend hervorgehoben; bloßes „keinWeg“ bei zugestellter Mail nicht.
    const mErloschen = ZS.statusJeMitteilung([
      { nachricht: "n-fb-1", kanal: "mail", stand: "zugestellt" },
      { nachricht: "n-fb-1", kanal: "push", stand: "uebersprungen", grund: "erloschen" },
    ]);
    expect(ZS.zustellProblem(mErloschen.get("n-fb-1"))).toBe(true);

    const mUnzustellbar = ZS.statusJeMitteilung([
      { nachricht: "n-fb-2", kanal: "mail", stand: "uebersprungen", grund: "unzustellbar" },
    ]);
    expect(ZS.zustellProblem(mUnzustellbar.get("n-fb-2"))).toBe(true);

    const mKeinPushGeraet = ZS.statusJeMitteilung([
      { nachricht: "n-fb-3", kanal: "mail", stand: "zugestellt" },
      { nachricht: "n-fb-3", kanal: "push", stand: "uebersprungen", grund: "keinWeg" },
    ]);
    expect(ZS.zustellProblem(mKeinPushGeraet.get("n-fb-3"))).toBe(false);
  });
});

/* ---------------- 3. PB-41: ICS RFC 5545 SEQUENCE/STATUS, Widerruf & 2FA ---------------- */
describe("PB-41: RFC-5545 SEQUENCE/STATUS, Storno-Export, Client-Widerruf & 2FA-Rollenaufstieg", () => {
  const STEMPEL = new Date("2027-01-10T08:00:00.000Z");

  it("feedTermine, baueICS und kalenderDatei führen deterministische SEQUENCE & STATUS (inkl. TENTATIVE/CANCELLED)", () => {
    const m = {
      id: "m-ics",
      name: "Klinik Berlin",
      einheiten: [{ id: "e1", name: "Station 1", versatzTage: 0 }],
      dienstarten: [
        { id: "F", name: "Frühdienst", start: "06:00", ende: "14:00", pause: 30, ort: "Haus A" },
        { id: "N", name: "Nachtdienst", start: "22:00", ende: "06:00", pause: 30, ort: "Haus A" },
      ],
      zyklus: { tage: ["F"], wochen: 1 },
      anker: "2027-01-04",
      personen: [{
        id: "p1",
        vorname: "Lena",
        nachname: "Plan",
        rolle: "mitarbeiter",
        status: "aktiv",
        zugehoerigkeit: [{ ab: "2025-01-01", einheitId: "e1" }],
      }],
      abweichungen: { "p1|2027-01-15": "N" },
      abwesenheiten: [],
      einstellungen: { planFreigabePflicht: true },
      freigaben: { "2027-01": true },
      veroeffentlichung: { "2027-01": { version: 3 } },
      aenderungen: [
        { datum: "2027-01-15", personId: "p1", dienstId: "N" },
      ],
    };

    // Version 3 => Basis 2 + 1 Änderung am 2027-01-15 = SEQUENCE 3; am 2027-01-16 ohne Einzeländerung = SEQUENCE 2; Februar nicht freigegeben = HINWEIS_ENTWURF mit STATUS:TENTATIVE
    const termine = KF.feedTermine(m, "p1", "2027-01-15", 20);
    expect(termine.every((t) => KAL.terminFehler(t) === null)).toBe(true);
    const t15 = termine.find((t) => t.datum === "2027-01-15");
    const t16 = termine.find((t) => t.datum === "2027-01-16");
    const tEntwurf = termine.find((t) => t.titel === KF.HINWEIS_ENTWURF);
    expect(t15).toMatchObject({ sequence: 3, status: "CONFIRMED", endDatum: "2027-01-16" });
    expect(t16).toMatchObject({ sequence: 2, status: "CONFIRMED" });
    expect(tEntwurf).toMatchObject({ sequence: 0, status: "TENTATIVE" });

    // Storno-VEVENT in baueICS + Validierung in terminFehler
    expect(KAL.terminFehler({ ...t15, sequence: -1 })).toBe("sequence");
    expect(KAL.terminFehler({ ...t15, status: "UNGUELTIG" })).toBe("status");
    const icsFeed = KAL.baueICS(m.name, [
      t15,
      tEntwurf,
      { ...t16, status: "CANCELLED", sequence: 4 },
    ], STEMPEL);
    expect(icsFeed).toContain("SEQUENCE:3\r\nSTATUS:CONFIRMED\r\nTRANSP:OPAQUE\r\n");
    expect(icsFeed).toContain("SEQUENCE:0\r\nSTATUS:TENTATIVE\r\nTRANSP:OPAQUE\r\n");
    expect(icsFeed).toContain("SEQUENCE:4\r\nSTATUS:CANCELLED\r\nTRANSP:TRANSPARENT\r\n");

    // Client-ICS-Download (kalenderDatei): aktive Schicht + stornierte Schicht (2027-01-17) mit STATUS:CANCELLED & TRANSP:TRANSPARENT
    m.abweichungen["p1|2027-01-17"] = "F0";
    const icsDownload = KD.kalenderDatei(m, m.personen[0], ["2027-01-15", "2027-01-17"], {
      stempel: STEMPEL,
      storniert: [
        { datum: "2027-01-17", dienstId: "F", sequence: 3 },
        { datum: "2027-02-30", dienstId: "F", sequence: 1 }, // ungültiges Datum wird ignoriert
        { datum: "2027-01-15", dienstId: "F", sequence: 9 }, // aktiver Tag wird nicht storniert
      ],
    });
    expect(icsDownload).toContain("UID:p1-2027-01-15@centric\r\n");
    expect(icsDownload).toContain("SEQUENCE:3\r\nSTATUS:CONFIRMED\r\nTRANSP:OPAQUE\r\n");
    expect(icsDownload).toContain("UID:p1-2027-01-17@centric\r\n");
    expect(icsDownload).toContain("SEQUENCE:3\r\nSTATUS:CANCELLED\r\nTRANSP:TRANSPARENT\r\n");
    expect(icsDownload).not.toContain("20270230");
  });

  it("aktionenPlanung.kalenderLoeschen ruft POST /kalender/loeschen auch ohne lokales kalenderGeheim auf", async () => {
    const gesendet = [];
    vi.stubGlobal("fetch", async (url, opt) => {
      gesendet.push({ url: String(url), body: JSON.parse(String(opt.body)) });
      return new Response(JSON.stringify({ ok: true }), { status: 200, headers: { "content-type": "application/json" } });
    });
    const personOhneGeheim = { id: "p1", kalenderVerweis: "https://app.centric-dienstplanung.de/kalender/feed/alt.ics", kalenderGeheim: null };
    let mandant = { id: "m1", personen: [personOhneGeheim], dienstarten: [], abwesenheiten: [], abweichungen: {} };
    const akt = AP.aktionenPlanung({
      melde: () => {},
      mUpd: (fn) => { mandant = fn(mandant); },
      ref: { current: { session: { mandantId: "m1", personId: "p1" }, mandanten: [mandant] } },
      sitz: { person: personOhneGeheim },
      setAusgabe: () => {},
    });
    expect(await akt.kalenderLoeschen()).toBe(true);
    expect(gesendet).toEqual([{ url: "/kalender/loeschen", body: { geheim: null } }]);
    expect(mandant.personen[0].kalenderVerweis).toBeNull();
  });

  it("kalender.mjs setzt 2FA-Pflicht nach Rollenaufstieg auf /umstellung und /einrichten durch, lässt /loeschen aber zum Eigenwiderruf zu", async () => {
    const raum2fa = "w42kal2fa";
    const basisBestand = (rolleInBestand) => ({
      version: 9,
      mandanten: [{
        id: "m-2fa",
        name: "Haus 2FA",
        einheiten: [{ id: "e1" }],
        dienstarten: [{ id: "F", name: "Früh", start: "06:00", ende: "14:00" }],
        personen: [{
          id: "u1",
          vorname: "Ute",
          nachname: "Aufstieg",
          rolle: rolleInBestand,
          status: "aktiv",
          bereich: "ALLE",
          zugehoerigkeit: [{ ab: "2025-01-01", einheitId: "e1" }],
        }],
        abweichungen: {},
        abwesenheiten: [],
      }],
    });

    await B.bestandSchreiben(store, raum2fa, basisBestand("mitarbeiter"), { durch: "Pruefung" });
    const code1 = "W42K-2FA1-0001";
    const code2 = "W42K-2FA2-0002";
    for (const c of [code1, code2]) {
      await kontoSchreiben(store, ablageSchluessel(c), {
        name: "u1",
        bestand: raum2fa,
        rolle: "mitarbeiter",
        person: "u1",
        betrieb: 0,
        mandantId: "m-2fa",
        angelegt: "2026-01-01T00:00:00.000Z",
      });
    }

    // Als Mitarbeiter ohne 2FA anmelden und einen Feed einrichten
    process.env.CENTRIC_ROLLEN_ZWEIFAKTOR_PFLICHT = "1";
    const s1 = (await httpAnfrage(DAT.default, "/api/anmelden", { rumpf: { zugangscode: code1 } })).daten.token;
    const s2 = (await httpAnfrage(DAT.default, "/api/anmelden", { rumpf: { zugangscode: code2 } })).daten.token;
    const eingerichtet = await httpAnfrage(KAL.default, "/kalender/einrichten", { token: s1, rumpf: {} });
    expect(eingerichtet.status).toBe(200);
    const geheim = eingerichtet.daten.geheim;
    expect(typeof geheim).toBe("string");

    // Rollenaufstieg im Bestand auf „leitung“: faktorlose Sitzung s1 darf eigenen Feed noch löschen (/loeschen → 200),
    // aber Sitzung s2 wird bei /umstellung (und /einrichten) sofort mit 401 „neu-anmelden“ beendet!
    await B.bestandSchreiben(store, raum2fa, basisBestand("leitung"), { durch: "Pruefung" });

    const geloescht = await httpAnfrage(KAL.default, "/kalender/loeschen", { token: s1, rumpf: {} });
    expect(geloescht.status).toBe(200);
    expect(await store.get(`feed:${sha256(geheim)}`, { type: "json" })).toBeNull();

    const umst = await httpAnfrage(KAL.default, "/kalender/umstellung", { methode: "GET", token: s2 });
    expect(umst.status).toBe(401);
    expect(umst.daten.zweifaktor).toBe("neu-anmelden");

    // Sitzung s2 wurde serverseitig beendet → Folgeaufruf liefert 401
    const nachEnde = await httpAnfrage(KAL.default, "/kalender/einrichten", { token: s2, rumpf: {} });
    expect(nachEnde.status).toBe(401);
  });
});
