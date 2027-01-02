/* ==========================================================================
   WR-11 — Technischer Rechnungsversand E2E über isoliertes Loopback-SMTP

   Ausschließlich `127.0.0.1` Port `0` (`node:net`), 0 echte Mails, 0 neue
   npm-Pakete, synthetische Daten in tmpdir(). Prüft `mimeNachrichtBauen`,
   `smtpTransportErstellen`, `versandStatusLesen`,
   `versandKonfigVoraussetzungen`, `rechnungVersenden` sowie die Verdrahtung
   in `server/funktionen/abrechnung.mjs` (`GET/POST /api/abrechnung/dokumente`).
   ========================================================================== */
import { describe, it, expect, beforeAll, afterAll, afterEach, vi } from "vitest";
import { createHash } from "node:crypto";
import { mkdtemp, rm } from "node:fs/promises";
import net from "node:net";
import { tmpdir } from "node:os";
import path from "node:path";

import {
  AUTO_RECHNUNGSVERSAND_LIVE_FREIGEGEBEN,
  RECHNUNG_VERSAND_MAX_VERSUCHE,
  abrechnungMailTransportAufloesen,
  archivAblegen,
  mahnungVersenden,
  mimeNachrichtBauen,
  smtpTransportErstellen,
  versandStatusLesen,
  versandKonfigVoraussetzungen,
  rechnungVersenden,
} from "../server/lib/abrechnung/rechnung-versand-archiv.mjs";
import {
  AUTO_MAHNUNG_LIVE_FREIGEGEBEN,
  zustandErstellen,
} from "../server/lib/abrechnung/korrektur-mahnwesen.mjs";
import {
  rechnungPdfErzeugen,
  xrechnungXmlErzeugen,
} from "../server/lib/abrechnung/rechnung-pdf-erechnung.mjs";
import { ABRECHNUNG_ZUSTAND_KEY } from "../server/lib/bank/bank-abgleich.mjs";
import {
  erzeugeAbrechnungHandler,
  fehlerStatusFuerCode,
} from "../server/funktionen/abrechnung.mjs";

const WIRT = "127.0.0.1:3000";
const FEST_ISO = "2026-12-28T10:00:00.000Z";
const SYNTH_SECRET = "0".repeat(32);
const ABSENDER = "CENTRIC Abrechnung <abrechnung@beispiel.invalid>";
const EMPFAENGER = "buchhaltung@kunde-nord.example";

const sha256Hex = (daten) => createHash("sha256").update(daten).digest("hex");

function musterRechnung(nummer = "RE-2026-1101", mandantId = "m-smtp-1") {
  return {
    nummer,
    art: "rechnung",
    status: "entwurf",
    datum: "2026-12-28",
    faellig: "2027-01-11",
    zeitraum: "Dezember 2026",
    monat: "2026-12",
    mandantId,
    vertragId: "v-smtp-1",
    mandant: "Kunde Nord GmbH",
    anschrift: "Musterstraße 1\n20095 Hamburg",
    steuersatz: 19,
    netto: 398,
    steuer: 75.62,
    brutto: 473.62,
    betreiber: {
      firma: "CENTRIC Dienstplanung",
      anschrift: "Hauptstraße 10, 10115 Berlin",
      ustId: "DE123456789",
      iban: "DE89370400440532013000",
      bic: "COBADEFFXXX",
      glaeubigerId: "DE98ZZZ09999999999",
      bankname: "Musterbank",
      email: "abrechnung@beispiel.invalid",
    },
    positionen: [
      { text: "Basispaket Dienstplanung", menge: "1", einzelCent: 29900, gesamtCent: 29900, steuersatz: 19 },
      { text: "Zusatzstandort", menge: "2", einzelCent: 4950, gesamtCent: 9900, steuersatz: 19 },
    ],
  };
}

function decodeEncodedWords(wert) {
  return wert
    .replace(/\r\n[ \t]+/g, " ")
    .replace(/(\?=)[ \t]+(=\?)/g, "$1$2")
    .replace(/=\?UTF-8\?B\?([A-Za-z0-9+/=]+)\?=/gi, (_, b64) => Buffer.from(b64, "base64").toString("utf8"));
}

function decodeQuotedPrintable(wert) {
  const zusammen = wert.replace(/=\r\n/g, "");
  const bytes = [];
  for (let i = 0; i < zusammen.length; i += 1) {
    if (zusammen[i] === "=" && /^[0-9A-Fa-f]{2}$/.test(zusammen.slice(i + 1, i + 3))) {
      bytes.push(Number.parseInt(zusammen.slice(i + 1, i + 3), 16));
      i += 2;
    } else {
      bytes.push(zusammen.charCodeAt(i));
    }
  }
  return Buffer.from(bytes).toString("utf8");
}

function parseMimeNachricht(rohDaten) {
  const trennerIdx = rohDaten.indexOf("\r\n\r\n");
  expect(trennerIdx).toBeGreaterThan(0);
  const kopfRoh = rohDaten.slice(0, trennerIdx);
  const rumpfRoh = rohDaten.slice(trennerIdx + 4);
  const kopfUngefaltet = kopfRoh.replace(/\r\n([ \t])/g, " ");
  const headers = new Map();
  for (const zeile of kopfUngefaltet.split("\r\n")) {
    const pos = zeile.indexOf(":");
    if (pos > 0) {
      headers.set(zeile.slice(0, pos).trim().toLowerCase(), zeile.slice(pos + 1).trim());
    }
  }
  const ct = headers.get("content-type") || "";
  const bMatch = /boundary="([^"]+)"/.exec(ct);
  expect(bMatch).not.toBeNull();
  const boundary = bMatch[1];
  const segmente = rumpfRoh
    .split(`--${boundary}`)
    .slice(1)
    .filter((s) => !s.startsWith("--"))
    .map((s) => s.replace(/^\r\n/, "").replace(/\r\n$/, ""));

  const teile = segmente.map((seg) => {
    const idx = seg.indexOf("\r\n\r\n");
    const pHead = seg.slice(0, idx);
    const pBody = seg.slice(idx + 4);
    const ph = new Map();
    for (const z of pHead.split("\r\n")) {
      const p = z.indexOf(":");
      if (p > 0) ph.set(z.slice(0, p).trim().toLowerCase(), z.slice(p + 1).trim());
    }
    const cte = (ph.get("content-transfer-encoding") || "").toLowerCase();
    return {
      headers: ph,
      contentType: ph.get("content-type") || "",
      disposition: ph.get("content-disposition") || "",
      cte,
      rawBody: pBody,
      decoded: cte === "base64"
        ? Buffer.from(pBody.replace(/\r\n/g, ""), "base64")
        : (cte === "quoted-printable" ? decodeQuotedPrintable(pBody) : pBody),
    };
  });

  return { headers, boundary, teile };
}

async function starteLoopbackSmtp(konfig = {}) {
  const protokoll = {
    verbindungen: 0,
    empfangeneBytes: 0,
    befehle: [],
    nachrichten: [],
  };
  let offeneSockets = new Set();

  const server = net.createServer((socket) => {
    offeneSockets.add(socket);
    socket.on("close", () => offeneSockets.delete(socket));
    protokoll.verbindungen += 1;
    if (konfig.stumm === true) {
      return;
    }

    let puffer = "";
    let inData = false;
    let dataPuffer = "";
    let aktuell = { mailFrom: "", rcptTo: [], rawData: "" };

    socket.write("220 localhost ESMTP centric-mock\r\n");

    socket.on("data", (chunk) => {
      protokoll.empfangeneBytes += chunk.length;
      puffer += chunk.toString("utf8");

      while (!socket.destroyed) {
        if (inData) {
          const ende = puffer.indexOf("\r\n.\r\n");
          if (ende < 0) return;
          const roh = dataPuffer + puffer.slice(0, ende) + "\r\n";
          puffer = puffer.slice(ende + 5);
          dataPuffer = "";
          inData = false;
          // RFC 5321 § 4.5.2 un-dot-stuffing
          const entpolstert = roh.replace(/(^|\r\n)\.\./g, "$1.");
          aktuell.rawData = entpolstert;
          const antwort = typeof konfig.beiDataEnde === "function"
            ? konfig.beiDataEnde(protokoll.verbindungen, aktuell)
            : { code: 250, text: "OK queued" };
          if (antwort && antwort.abbruch === true) {
            socket.destroy();
            continue;
          }
          if (antwort.code >= 200 && antwort.code < 300) {
            protokoll.nachrichten.push({ ...aktuell });
          }
          socket.write(`${antwort.code} ${antwort.text}\r\n`);
          continue;
        }
        const nl = puffer.indexOf("\r\n");
        if (nl < 0) return;
        const zeile = puffer.slice(0, nl);
        puffer = puffer.slice(nl + 2);
        protokoll.befehle.push(zeile);
        const upper = zeile.toUpperCase();
        if (upper.startsWith("EHLO ") || upper.startsWith("HELO ")) {
          socket.write("250-localhost\r\n250-SIZE 10485760\r\n250 OK\r\n");
        } else if (upper.startsWith("MAIL FROM:")) {
          aktuell = { mailFrom: zeile.slice(10).trim(), rcptTo: [], rawData: "" };
          socket.write("250 OK\r\n");
        } else if (upper.startsWith("RCPT TO:")) {
          aktuell.rcptTo.push(zeile.slice(8).trim());
          const rcptAntw = typeof konfig.beiRcptTo === "function"
            ? konfig.beiRcptTo(protokoll.verbindungen, zeile.slice(8).trim())
            : { code: 250, text: "OK" };
          socket.write(`${rcptAntw.code} ${rcptAntw.text}\r\n`);
        } else if (upper === "DATA") {
          inData = true;
          dataPuffer = "";
          socket.write("354 End data with <CR><LF>.<CR><LF>\r\n");
        } else if (upper === "QUIT") {
          socket.write("221 Bye\r\n");
          socket.end();
          return;
        } else {
          socket.write("250 OK\r\n");
        }
      }
    });
  });

  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const addr = server.address();
  const port = typeof addr === "object" && addr ? addr.port : 0;

  return {
    host: "127.0.0.1",
    port,
    protokoll,
    async schliessen() {
      for (const s of offeneSockets) s.destroy();
      offeneSockets = new Set();
      await new Promise((resolve) => server.close(() => resolve()));
    },
  };
}

function baueReq(pfad, { methode = "GET", body = null } = {}) {
  const koepfe = { host: WIRT };
  if (methode === "POST") {
    koepfe.origin = `http://${WIRT}`;
    koepfe["content-type"] = "application/json";
  }
  return new Request(`http://${WIRT}${pfad}`, {
    method: methode,
    headers: koepfe,
    body: methode === "POST" ? JSON.stringify(body ?? {}) : undefined,
  });
}

function basisDeps(store, extra = {}) {
  const sitzung = extra.sitzung !== undefined
    ? extra.sitzung
    : { rolle: "betreiber", konto: "k-betreiber-wr11", zweifaktor: true };
  return {
    store,
    jetztIso: FEST_ISO,
    sitzungLesenFn: async () => (sitzung ? { sitzung } : { sitzung: null }),
    sitzungBeendenFn: async () => {},
    merkmalAusFn: () => "merkmal-wr11",
    betreiberPflichtFn: () => true,
    faktorPruefFn: async () => ({ aktiv: true }),
    bremseFn: async () => ({ frei: true, wartet: 0 }),
    herkunftFn: (req) => req.headers.get("origin") === `http://${WIRT}`,
    protokollFn: async () => {},
    ...(extra.deps || {}),
  };
}

let wurzel;
let store;
let B;
const aktiveServer = [];

async function merkeServer(s) {
  aktiveServer.push(s);
  return s;
}

beforeAll(async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(Date.parse(FEST_ISO));
  wurzel = await mkdtemp(path.join(tmpdir(), "centric-wr11-"));
  process.env.CENTRIC_DATEN = wurzel;
  process.env.CENTRIC_ABLAGE = "dateien";
  process.env.CENTRIC_PFEFFER = SYNTH_SECRET;
  const { getStore } = await import("../server/lib/ablage.mjs");
  store = getStore({ name: "centric", consistency: "strong" });
  B = await import("../server/lib/bestand.mjs");
});

afterEach(async () => {
  while (aktiveServer.length > 0) {
    const s = aktiveServer.pop();
    await s.schliessen();
  }
});

afterAll(async () => {
  vi.useRealTimers();
  if (wurzel) await rm(wurzel, { recursive: true, force: true });
});

async function kundeUndArchivAnlegen(handler, {
  mandantId,
  kundeId,
  kundenNummer,
  rechnungNummer,
  empfaenger = EMPFAENGER,
}) {
  const rKunde = await handler(baueReq("/api/abrechnung/kunden", {
    methode: "POST",
    body: {
      kunde: {
        kundeId,
        kundenNummer,
        mandantId,
        unternehmensname: "Kunde Nord GmbH",
        rechnungsAnschrift: {
          strasse: "Musterstraße 1",
          plz: "20095",
          ort: "Hamburg",
          land: "DE",
        },
        rechnungsempfaenger: empfaenger,
      },
    },
  }));
  expect(rKunde.status).toBe(201);

  const re = musterRechnung(rechnungNummer, mandantId);
  const { pdf } = rechnungPdfErzeugen(re);
  const { xml } = xrechnungXmlErzeugen(re);
  const arch = await archivAblegen(store, {
    mandantId,
    vertragId: re.vertragId,
    jahr: "2026",
    monat: "12",
    rechnungNummer,
    istTestrechnung: true,
    pdf,
    xml,
    zeit: FEST_ISO,
  });
  expect(arch.ok).toBe(true);
  return {
    arch: arch.eintrag,
    pdf,
    xml,
    pdfSha256: sha256Hex(pdf),
    xmlSha256: sha256Hex(Buffer.from(xml, "utf8")),
  };
}

describe("W-R11: Loopback-SMTP E2E, Idempotenz, Retries & Fail-Closed", () => {
  it("sendet PDF + XRechnung über echtes Loopback-SMTP mit verifizierten SHA-256-Prüfsummen und blockiert Doppelversand", async () => {
    const smtp = await merkeServer(await starteLoopbackSmtp());
    const transport = smtpTransportErstellen({
      host: smtp.host,
      port: smtp.port,
      von: ABSENDER,
      timeoutMs: 3000,
      testTransport: true,
    });
    const handler = erzeugeAbrechnungHandler(basisDeps(store, {
      deps: { versandTestTransport: transport },
    }));

    const setup = await kundeUndArchivAnlegen(handler, {
      mandantId: "m-wr11-ok",
      kundeId: "k-wr11-ok",
      kundenNummer: "KD-1101",
      rechnungNummer: "RE-2026-1101",
    });

    const betreff = "Ihre Rechnung RE-2026-1101 — Übersicht Dezember";
    const text = "Guten Tag,\r\n.\r\n.Punktzeile im Textkörper.\r\nMit freundlichen Grüßen";
    const rVersand = await handler(baueReq("/api/abrechnung/dokumente", {
      methode: "POST",
      body: {
        aktion: "versenden",
        mandantId: "m-wr11-ok",
        archId: setup.arch.archId,
        betreff,
        text,
      },
    }));
    const jVersand = await rVersand.json();
    expect(rVersand.status).toBe(200);
    expect(jVersand.ok).toBe(true);
    expect(jVersand.daten).toMatchObject({
      ok: true,
      status: "gesendet",
      versuche: 1,
      testTransport: true,
      archId: setup.arch.archId,
      rechnungNummer: "RE-2026-1101",
      version: 1,
    });
    expect(JSON.stringify(jVersand)).not.toContain(EMPFAENGER);

    expect(smtp.protokoll.nachrichten).toHaveLength(1);
    const empfangen = smtp.protokoll.nachrichten[0];
    expect(empfangen.mailFrom).toBe("<abrechnung@beispiel.invalid>");
    expect(empfangen.rcptTo).toEqual([`<${EMPFAENGER}>`]);
    expect(empfangen.rawData).not.toMatch(/(?<!\r)\n/);

    const parsed = parseMimeNachricht(empfangen.rawData);
    expect(decodeEncodedWords(parsed.headers.get("subject"))).toBe(betreff);
    expect(parsed.headers.get("to")).toBe(EMPFAENGER);
    expect(parsed.headers.get("x-idempotency-key")).toBe(sha256Hex("centric-smtp-idempotency-key:m-wr11-ok:RE-2026-1101:v1"));
    expect(parsed.teile).toHaveLength(3);

    expect(parsed.teile[0].contentType).toContain("text/plain");
    expect(parsed.teile[0].decoded).toBe(text);

    const pdfTeil = parsed.teile[1];
    expect(pdfTeil.contentType).toContain("application/pdf");
    for (const zeile of pdfTeil.rawBody.split("\r\n")) {
      expect(zeile.length).toBeLessThanOrEqual(76);
    }
    expect(sha256Hex(pdfTeil.decoded)).toBe(setup.pdfSha256);

    const xmlTeil = parsed.teile[2];
    expect(xmlTeil.contentType).toContain("application/xml");
    for (const zeile of xmlTeil.rawBody.split("\r\n")) {
      expect(zeile.length).toBeLessThanOrEqual(76);
    }
    expect(sha256Hex(xmlTeil.decoded)).toBe(setup.xmlSha256);

    // Wiederholter Versand: idempotent blockiert, weiterhin exakt 1 Mail beim SMTP-Server
    const rDup = await handler(baueReq("/api/abrechnung/dokumente", {
      methode: "POST",
      body: {
        aktion: "versenden",
        mandantId: "m-wr11-ok",
        rechnungNummer: "RE-2026-1101",
        version: 1,
      },
    }));
    const jDup = await rDup.json();
    expect(rDup.status).toBe(409);
    expect(jDup.code).toBe("DOPPELVERSAND_BLOCKIERT");
    expect(smtp.protokoll.nachrichten).toHaveLength(1);
    expect(smtp.protokoll.verbindungen).toBe(1);

    // Versandstatus + Voraussetzungen über GET abrufen (keine Klartext-E-Mail!)
    const rStatus = await handler(baueReq(
      "/api/abrechnung/dokumente?ansicht=versandstatus&mandantId=m-wr11-ok&rechnungNummer=RE-2026-1101",
    ));
    const jStatus = await rStatus.json();
    expect(rStatus.status).toBe(200);
    expect(JSON.stringify(jStatus)).not.toContain(EMPFAENGER);
    expect(jStatus.daten.status).toMatchObject({
      ok: true,
      gefunden: true,
      mandantId: "m-wr11-ok",
      rechnungNummer: "RE-2026-1101",
      version: 1,
      status: "gesendet",
      versuche: 1,
      maxVersuche: RECHNUNG_VERSAND_MAX_VERSUCHE,
      letzteKlasse: null,
      dauerhaftAbgebrochen: false,
      zeit: FEST_ISO,
      idempotenzKey: "m-wr11-ok:RE-2026-1101:v1",
    });
    expect(jStatus.daten.status.empfaengerHash).toMatch(/^[a-f0-9]{16}$/);
    expect(jStatus.daten.status.anhaenge.map((a) => a.sha256)).toEqual([setup.pdfSha256, setup.xmlSha256]);
    expect(jStatus.daten.voraussetzungen).toMatchObject({
      liveSchalterOffen: false,
      erforderlicheBetreiberhandlung: ["AUTO_RECHNUNGSVERSAND_LIVE_FREIGEGEBEN"],
      erforderlicheUmgebungsvariablen: {
        alternativResend: ["RESEND_API_KEY", "CENTRIC_ABSENDER"],
        alternativSmtp: [
          "CENTRIC_MAIL_WEG=smtp",
          "CENTRIC_SMTP_HOST",
          "CENTRIC_SMTP_BENUTZER",
          "CENTRIC_SMTP_PASSWORT",
          "CENTRIC_SMTP_ABSENDER",
        ],
      },
    });
  });

  it("wiederholt temporäre 451-Fehler und liefert beim 3. Versuch erfolgreich aus", async () => {
    const smtp = await merkeServer(await starteLoopbackSmtp({
      beiDataEnde: (versuch) => (versuch < 3
        ? { code: 451, text: "Try again later" }
        : { code: 250, text: "OK accepted" }),
    }));
    const handler = erzeugeAbrechnungHandler(basisDeps(store, {
      deps: {
        versandTestTransport: smtpTransportErstellen({
          host: smtp.host,
          port: smtp.port,
          von: ABSENDER,
          testTransport: true,
        }),
      },
    }));
    await kundeUndArchivAnlegen(handler, {
      mandantId: "m-wr11-451-ok",
      kundeId: "k-wr11-451-ok",
      kundenNummer: "KD-1102",
      rechnungNummer: "RE-2026-1102",
    });

    const r1 = await handler(baueReq("/api/abrechnung/dokumente", {
      methode: "POST",
      body: { aktion: "versenden", mandantId: "m-wr11-451-ok", rechnungNummer: "RE-2026-1102" },
    }));
    expect(r1.status).toBe(503);
    expect((await r1.json()).details).toMatchObject({ klasse: "temporaer", versuche: 1 });

    const r2 = await handler(baueReq("/api/abrechnung/dokumente", {
      methode: "POST",
      body: { aktion: "versenden", mandantId: "m-wr11-451-ok", rechnungNummer: "RE-2026-1102" },
    }));
    expect(r2.status).toBe(503);
    expect((await r2.json()).details).toMatchObject({ klasse: "temporaer", versuche: 2 });

    const r3 = await handler(baueReq("/api/abrechnung/dokumente", {
      methode: "POST",
      body: { aktion: "versenden", mandantId: "m-wr11-451-ok", rechnungNummer: "RE-2026-1102" },
    }));
    const j3 = await r3.json();
    expect(r3.status).toBe(200);
    expect(j3.daten).toMatchObject({ ok: true, status: "gesendet", versuche: 3 });
    expect(smtp.protokoll.verbindungen).toBe(3);
    expect(smtp.protokoll.nachrichten).toHaveLength(1);
  });

  it("begrenzt anhaltende 451-Fehler strikt auf maxVersuche (VERSUCHE_ERSCHOEPFT)", async () => {
    const smtp = await merkeServer(await starteLoopbackSmtp({
      beiDataEnde: () => ({ code: 451, text: "Mailbox temporarily unavailable" }),
    }));
    const handler = erzeugeAbrechnungHandler(basisDeps(store, {
      deps: {
        versandTestTransport: smtpTransportErstellen({
          host: smtp.host,
          port: smtp.port,
          von: ABSENDER,
          testTransport: true,
        }),
      },
    }));
    await kundeUndArchivAnlegen(handler, {
      mandantId: "m-wr11-451-max",
      kundeId: "k-wr11-451-max",
      kundenNummer: "KD-1103",
      rechnungNummer: "RE-2026-1103",
    });

    for (let i = 1; i <= RECHNUNG_VERSAND_MAX_VERSUCHE; i += 1) {
      const r = await handler(baueReq("/api/abrechnung/dokumente", {
        methode: "POST",
        body: { aktion: "versenden", mandantId: "m-wr11-451-max", rechnungNummer: "RE-2026-1103" },
      }));
      expect(r.status).toBe(503);
      expect((await r.json()).details.versuche).toBe(i);
    }

    const rStop = await handler(baueReq("/api/abrechnung/dokumente", {
      methode: "POST",
      body: { aktion: "versenden", mandantId: "m-wr11-451-max", rechnungNummer: "RE-2026-1103" },
    }));
    const jStop = await rStop.json();
    expect(rStop.status).toBe(429);
    expect(jStop.code).toBe("VERSUCHE_ERSCHOEPFT");
    expect(smtp.protokoll.verbindungen).toBe(RECHNUNG_VERSAND_MAX_VERSUCHE);
    expect(smtp.protokoll.nachrichten).toHaveLength(0);
  });

  it("bricht bei dauerhaftem 550-Fehler sofort ab ohne weitere Retry-Schleife", async () => {
    const smtp = await merkeServer(await starteLoopbackSmtp({
      beiRcptTo: () => ({ code: 550, text: "User unknown" }),
    }));
    const handler = erzeugeAbrechnungHandler(basisDeps(store, {
      deps: {
        versandTestTransport: smtpTransportErstellen({
          host: smtp.host,
          port: smtp.port,
          von: ABSENDER,
          testTransport: true,
        }),
      },
    }));
    await kundeUndArchivAnlegen(handler, {
      mandantId: "m-wr11-550",
      kundeId: "k-wr11-550",
      kundenNummer: "KD-1104",
      rechnungNummer: "RE-2026-1104",
    });

    const r1 = await handler(baueReq("/api/abrechnung/dokumente", {
      methode: "POST",
      body: { aktion: "versenden", mandantId: "m-wr11-550", rechnungNummer: "RE-2026-1104" },
    }));
    const j1 = await r1.json();
    expect(r1.status).toBe(422);
    expect(j1.code).toBe("VERSAND_FEHLGESCHLAGEN");
    expect(j1.details).toMatchObject({ klasse: "dauerhaft", dauerhaftAbgebrochen: true, versuche: 1 });

    // Zweiter Versuch wird hart geblockt, SMTP wird NICHT erneut kontaktiert
    const r2 = await handler(baueReq("/api/abrechnung/dokumente", {
      methode: "POST",
      body: { aktion: "versenden", mandantId: "m-wr11-550", rechnungNummer: "RE-2026-1104" },
    }));
    const j2 = await r2.json();
    expect(r2.status).toBe(422);
    expect(j2.code).toBe("DAUERHAFT_ABGELEHNT");
    expect(j2.details).toMatchObject({ klasse: "dauerhaft", dauerhaftAbgebrochen: true, versuche: 1 });
    expect(smtp.protokoll.verbindungen).toBe(1);

    const status = await versandStatusLesen(store, {
      mandantId: "m-wr11-550",
      rechnungNummer: "RE-2026-1104",
    });
    expect(status).toMatchObject({
      ok: true,
      gefunden: true,
      status: "fehler",
      letzteKlasse: "dauerhaft",
      dauerhaftAbgebrochen: true,
      versuche: 1,
    });
    expect(JSON.stringify(status)).not.toContain(EMPFAENGER);
  });

  it("bleibt im Produktionspfad (ohne versandTestTransport sowie bei NODE_ENV=production) fail-closed bei 0 Bytes SMTP", async () => {
    expect(AUTO_RECHNUNGSVERSAND_LIVE_FREIGEGEBEN).toBe(false);
    const smtp = await merkeServer(await starteLoopbackSmtp());
    const handlerOhneTransport = erzeugeAbrechnungHandler(basisDeps(store));

    await kundeUndArchivAnlegen(handlerOhneTransport, {
      mandantId: "m-wr11-closed",
      kundeId: "k-wr11-closed",
      kundenNummer: "KD-1105",
      rechnungNummer: "RE-2026-1105",
    });

    // 1. Ohne versandTestTransport -> 403 LIVE_GESPERRT
    const rClosed = await handlerOhneTransport(baueReq("/api/abrechnung/dokumente", {
      methode: "POST",
      body: { aktion: "versenden", mandantId: "m-wr11-closed", rechnungNummer: "RE-2026-1105" },
    }));
    expect(rClosed.status).toBe(403);
    expect((await rClosed.json()).code).toBe("LIVE_GESPERRT");

    // 2. Direkter Aufruf von rechnungVersenden ohne testTransport -> VERSAND_GESPERRT
    const { pdf } = rechnungPdfErzeugen(musterRechnung("RE-2026-1105", "m-wr11-closed"));
    const rLib = await rechnungVersenden(store, {
      mandantId: "m-wr11-closed",
      empfaenger: EMPFAENGER,
      rechnungNummer: "RE-2026-1105",
      betreff: "Test",
      pdf,
    }, {
      sendeMail: smtpTransportErstellen({ host: smtp.host, port: smtp.port, von: ABSENDER, testTransport: true }),
    });
    expect(rLib).toMatchObject({ ok: false, code: "VERSAND_GESPERRT", liveFreigegeben: false });

    // 3. NODE_ENV=production sperrt selbst injizierten versandTestTransport
    const altNodeEnv = process.env.NODE_ENV;
    process.env.NODE_ENV = "production";
    try {
      const handlerProd = erzeugeAbrechnungHandler(basisDeps(store, {
        deps: {
          versandTestTransport: smtpTransportErstellen({ host: smtp.host, port: smtp.port, von: ABSENDER, testTransport: true }),
        },
      }));
      const rProd = await handlerProd(baueReq("/api/abrechnung/dokumente", {
        methode: "POST",
        body: { aktion: "versenden", mandantId: "m-wr11-closed", rechnungNummer: "RE-2026-1105" },
      }));
      expect(rProd.status).toBe(403);
      expect((await rProd.json()).code).toBe("LIVE_GESPERRT");
    } finally {
      if (altNodeEnv === undefined) delete process.env.NODE_ENV;
      else process.env.NODE_ENV = altNodeEnv;
    }

    expect(smtp.protokoll.verbindungen).toBe(0);
    expect(smtp.protokoll.empfangeneBytes).toBe(0);
  });

  it("weist Header-Injection ab, bevor irgendeine SMTP-Verbindung entsteht", async () => {
    const smtp = await merkeServer(await starteLoopbackSmtp());
    const transport = smtpTransportErstellen({ host: smtp.host, port: smtp.port, von: ABSENDER, testTransport: true });
    const handler = erzeugeAbrechnungHandler(basisDeps(store, {
      deps: { versandTestTransport: transport },
    }));

    await kundeUndArchivAnlegen(handler, {
      mandantId: "m-wr11-inj",
      kundeId: "k-wr11-inj",
      kundenNummer: "KD-1106",
      rechnungNummer: "RE-2026-1106",
    });

    const rBadBetreff = await handler(baueReq("/api/abrechnung/dokumente", {
      methode: "POST",
      body: {
        aktion: "versenden",
        mandantId: "m-wr11-inj",
        rechnungNummer: "RE-2026-1106",
        betreff: "Rechnung\r\nBcc: evil@example.com",
      },
    }));
    expect(rBadBetreff.status).toBe(422);
    expect((await rBadBetreff.json()).code).toBe("BETREFF_UNGUELTIG");

    const rBadEmpf = await handler(baueReq("/api/abrechnung/dokumente", {
      methode: "POST",
      body: {
        aktion: "versenden",
        mandantId: "m-wr11-inj",
        rechnungNummer: "RE-2026-1106",
        empfaenger: "ok@example.com\r\nBcc: evil@example.com",
      },
    }));
    expect(rBadEmpf.status).toBe(422);
    expect((await rBadEmpf.json()).code).toBe("HEADER_INJECTION");

    expect(() => mimeNachrichtBauen({
      von: ABSENDER,
      an: "ok@example.com\r\nBcc: evil@example.com",
      betreff: "Test",
    })).toThrow(/HEADER_UNGUELTIG/);

    const rDirect = await transport(
      EMPFAENGER,
      "Test\r\nBcc: evil@example.com",
      "Hallo",
      { anhaenge: [] },
    );
    expect(rDirect).toMatchObject({ ok: false, klasse: "dauerhaft" });

    expect(smtp.protokoll.verbindungen).toBe(0);
    expect(smtp.protokoll.empfangeneBytes).toBe(0);
  });

  it("schützt versandstatus im QA-Raum und leakt niemals Umgebungswerte", async () => {
    const mkBetrieb = (id) => ({
      id,
      name: `Betrieb ${id}`,
      einheiten: [{ id: "e1" }],
      dienstarten: [{ id: "F", kurz: "F", name: "Früh", start: "06:00", ende: "14:00" }],
      personen: [{ id: "p1", vorname: "Test", nachname: "Person", rolle: "leitung", zugehoerigkeit: [{ ab: "2020-01-01", einheitId: "e1" }] }],
      abweichungen: {},
      abwesenheiten: [],
      nachrichten: [],
      notrufe: [],
      anfragen: [],
      einstellungen: {},
    });
    await B.bestandSchreiben(store, "qa-wr11-a", { version: 9, mandanten: [mkBetrieb("m-qa-wr11-einzel"), mkBetrieb("m-qa-wr11-shared")] }, { durch: "Test" });
    await B.bestandSchreiben(store, "qa-wr11-b", { version: 9, mandanten: [mkBetrieb("m-qa-wr11-fremd"), mkBetrieb("m-qa-wr11-shared")] }, { durch: "Test" });

    const altQaModus = process.env.CENTRIC_QA_MODUS;
    process.env.CENTRIC_QA_MODUS = "1";
    try {
      const qaHandler = erzeugeAbrechnungHandler(basisDeps(store, {
        sitzung: { rolle: "betreiber", konto: "k-qa-wr11", zweifaktor: true, bestand: "qa-wr11-a" },
      }));

      const rEigen = await qaHandler(baueReq(
        "/api/abrechnung/dokumente?ansicht=versandstatus&mandantId=m-qa-wr11-einzel&rechnungNummer=RE-1",
      ));
      expect(rEigen.status).toBe(200);
      const jEigen = await rEigen.json();
      expect(jEigen.daten.status).toMatchObject({ ok: true, gefunden: false, status: "ausstehend" });

      const rShared = await qaHandler(baueReq(
        "/api/abrechnung/dokumente?ansicht=versandstatus&mandantId=m-qa-wr11-shared&rechnungNummer=RE-1",
      ));
      expect(rShared.status).toBe(403);

      const rFremd = await qaHandler(baueReq(
        "/api/abrechnung/dokumente?ansicht=versandstatus&mandantId=m-qa-wr11-fremd&rechnungNummer=RE-1",
      ));
      expect(rFremd.status).toBe(403);
    } finally {
      if (altQaModus === undefined) delete process.env.CENTRIC_QA_MODUS;
      else process.env.CENTRIC_QA_MODUS = altQaModus;
    }

    const konfig = versandKonfigVoraussetzungen({
      CENTRIC_MAIL_WEG: "smtp",
      CENTRIC_SMTP_HOST: "smtp.beispiel.invalid",
      CENTRIC_SMTP_PASSWORT: "platzhalter-beispiel-nie-leaken",
      RESEND_API_KEY: "re_platzhalter_beispiel_nie_leaken",
    });
    expect(konfig.mailwegKonfiguriert).toBe(false);
    expect(konfig.konflikt).toBe(true);
    expect(konfig.liveSchalterOffen).toBe(false);
    const konfigJson = JSON.stringify(konfig);
    expect(konfigJson).not.toContain("platzhalter-beispiel-nie-leaken");
    expect(konfigJson).not.toContain("re_platzhalter_beispiel_nie_leaken");
    expect(konfigJson).not.toContain("smtp.beispiel.invalid");
  });

  it("klassifiziert hängenden SMTP-Server sicher als temporaer (Timeout)", async () => {
    const smtp = await merkeServer(await starteLoopbackSmtp({ stumm: true }));
    const transport = smtpTransportErstellen({
      host: smtp.host,
      port: smtp.port,
      von: ABSENDER,
      timeoutMs: 120,
      testTransport: true,
    });
    const r = await transport(
      EMPFAENGER,
      "Timeout-Test",
      "Test",
      { anhaenge: [] },
    );
    expect(r).toMatchObject({ ok: false, klasse: "temporaer", fehler: "SMTP_TIMEOUT" });
  });

  it("sperrt Klartext-smtpTransportErstellen ohne testTransport: true und für Nicht-Loopback-Hosts", () => {
    expect(() => smtpTransportErstellen({
      host: "127.0.0.1",
      port: 2525,
      von: ABSENDER,
    })).toThrow(/SMTP_KLARTEXT_GESPERRT/);
    expect(() => smtpTransportErstellen({
      host: "127.0.0.1",
      port: 2525,
      von: ABSENDER,
      testTransport: false,
    })).toThrow(/SMTP_KLARTEXT_GESPERRT/);
    expect(() => smtpTransportErstellen({
      host: "smtp.beispiel.invalid",
      port: 2525,
      von: ABSENDER,
      testTransport: true,
    })).toThrow(/SMTP_KLARTEXT_GESPERRT/);
    expect(() => smtpTransportErstellen({
      host: "10.0.0.1",
      port: 2525,
      von: ABSENDER,
      testTransport: true,
    })).toThrow(/SMTP_KLARTEXT_GESPERRT/);
    expect(() => smtpTransportErstellen({
      host: "[::1]",
      port: 2525,
      von: ABSENDER,
      testTransport: true,
    })).not.toThrow();
    expect(() => smtpTransportErstellen({
      host: "localhost",
      port: 2525,
      von: ABSENDER,
      testTransport: true,
    })).not.toThrow();
  });

  it("persistiert Abbruch nach DATA als unsicher und sperrt Folgeversuch ohne zweiten Socket", async () => {
    const smtp = await merkeServer(await starteLoopbackSmtp({
      beiDataEnde: () => ({ abbruch: true }),
    }));
    const transport = smtpTransportErstellen({
      host: smtp.host,
      port: smtp.port,
      von: ABSENDER,
      timeoutMs: 1000,
      testTransport: true,
    });
    const auftrag = {
      mandantId: "m-wr11-data-abbruch",
      empfaenger: EMPFAENGER,
      rechnungNummer: "RE-2026-1199",
      version: 1,
      betreff: "Rechnung RE-2026-1199",
      text: "Test nach DATA-Abbruch",
      pdf: Buffer.from("%PDF-1.4\n%%EOF\n", "utf8"),
      idempotenzKey: "m-wr11-data-abbruch:RE-2026-1199:v1",
    };

    const r1 = await rechnungVersenden(store, auftrag, { testTransport: true, sendeMail: transport });
    expect(r1).toMatchObject({
      ok: false,
      code: "VERSAND_UNSICHER",
      status: "unsicher",
      klasse: "unsicher",
      unsicher: true,
    });
    expect(smtp.protokoll.verbindungen).toBe(1);

    const status = await versandStatusLesen(store, {
      mandantId: auftrag.mandantId,
      idempotenzKey: auftrag.idempotenzKey,
    });
    expect(status).toMatchObject({
      ok: true,
      status: "unsicher",
      unsicher: true,
      letzteKlasse: "unsicher",
    });

    const r2 = await rechnungVersenden(store, auftrag, { testTransport: true, sendeMail: transport });
    expect(r2).toMatchObject({
      ok: false,
      code: "VERSAND_UNSICHER_GESPERRT",
      status: "unsicher",
      klasse: "unsicher",
      unsicher: true,
    });
    expect(smtp.protokoll.verbindungen).toBe(1);
  });
});

describe("W-R11 + W-R16: Gemeinsamer fail-closed Mail-Transport-Adapter & Mahnungsversand", () => {
  it("respektiert opt.sendeMail, liefert fail-closed TRANSPORT_FEHLT ohne SMTP/Resend und schaltet Resend-Anhänge durch post.mjs", async () => {
    expect(fehlerStatusFuerCode("TRANSPORT_FEHLT")).toBe(503);

    const stub = async () => ({ ok: true, id: "stub-1" });
    const ausStub = abrechnungMailTransportAufloesen({ sendeMail: stub });
    expect(ausStub).toEqual({ ok: true, sendeMail: stub, quelle: "stub" });

    // Fehlende Konfiguration -> TRANSPORT_FEHLT (kein Trockenlauf-OK!)
    const ohneKonfig = abrechnungMailTransportAufloesen({ env: {} });
    expect(ohneKonfig).toMatchObject({ ok: false, code: "TRANSPORT_FEHLT", klasse: "konfiguration" });

    // Widersprüchliche / unvollständige SMTP-Konfiguration -> TRANSPORT_FEHLT ohne Geheimnis-Leak
    const synthSmtpPass = ["smtp", "test", "nur", "lokal", "0000"].join("-");
    const synthResendKey = ["re", "test", "nur", "lokal", "0000"].join("_");
    const konflikt = abrechnungMailTransportAufloesen({
      env: {
        CENTRIC_MAIL_WEG: "smtp",
        CENTRIC_SMTP_HOST: "smtp.beispiel.invalid",
        CENTRIC_SMTP_BENUTZER: "rechnungen@beispiel.invalid",
        CENTRIC_SMTP_PASSWORT: synthSmtpPass,
        RESEND_API_KEY: synthResendKey,
      },
    });
    expect(konflikt).toMatchObject({ ok: false, code: "TRANSPORT_FEHLT", klasse: "konfiguration" });
    expect(JSON.stringify(konflikt)).not.toContain(synthSmtpPass);
    expect(JSON.stringify(konflikt)).not.toContain(synthResendKey);

    // Fremdes env-Objekt mit Resend -> fail-closed statt Zugriff auf process.env
    const fremdEnv = abrechnungMailTransportAufloesen({
      env: {
        RESEND_API_KEY: ["re", "test", "nur", "lokal", "0000"].join("_"),
        CENTRIC_ABSENDER: "CENTRIC <abrechnung@beispiel.invalid>",
      },
    });
    expect(fremdEnv).toMatchObject({ ok: false, code: "TRANSPORT_FEHLT", klasse: "konfiguration" });

    // Gültiges SMTP-env -> löst realen post-smtp-Pfad auf (kein Socket geöffnet beim Auflösen)
    const smtpAufgeloest = abrechnungMailTransportAufloesen({
      env: {
        CENTRIC_MAIL_WEG: "smtp",
        CENTRIC_SMTP_HOST: "smtp.beispiel.invalid",
        CENTRIC_SMTP_BENUTZER: "abrechnung@beispiel.invalid",
        CENTRIC_SMTP_PASSWORT: ["smtp", "test", "nur", "lokal", "0000"].join("-"),
        CENTRIC_SMTP_ABSENDER: "CENTRIC <abrechnung@beispiel.invalid>",
      },
    });
    expect(smtpAufgeloest.ok).toBe(true);
    expect(smtpAufgeloest.quelle).toBe("post");
    expect(typeof smtpAufgeloest.sendeMail).toBe("function");

    // Echter post.mjs-Resend-Pfad mit lokal gestubbtem fetch (0 externe Aufrufe) + Trockenlauf-Abwehr
    const altFetch = globalThis.fetch;
    const altKey = process.env.RESEND_API_KEY;
    const altAbs = process.env.CENTRIC_ABSENDER;
    const altWeg = process.env.CENTRIC_MAIL_WEG;
    try {
      delete process.env.CENTRIC_MAIL_WEG;
      process.env.RESEND_API_KEY = ["re", "test", "nur", "lokal", "0000"].join("_");
      process.env.CENTRIC_ABSENDER = "CENTRIC <abrechnung@beispiel.invalid>";
      const gesehen = [];
      globalThis.fetch = async (url, init) => {
        gesehen.push({ url, init });
        return { ok: true, json: async () => ({ id: "resend-lokal-1" }) };
      };
      const postAdapter = abrechnungMailTransportAufloesen();
      expect(postAdapter.ok).toBe(true);
      expect(postAdapter.quelle).toBe("post");
      const { pdf } = rechnungPdfErzeugen(musterRechnung("RE-2026-POST-1", "m-post-1"));
      const { xml } = xrechnungXmlErzeugen(musterRechnung("RE-2026-POST-1", "m-post-1"));
      const rOk = await postAdapter.sendeMail(
        EMPFAENGER,
        "Rechnung RE-2026-POST-1",
        "Anbei PDF und XML.",
        {
          idempotenz: "m-post-1:RE-2026-POST-1:v1",
          anhaenge: [
            { dateiname: "RE-2026-POST-1_v1.pdf", contentType: "application/pdf", inhaltBase64: Buffer.from(pdf).toString("base64") },
            { dateiname: "RE-2026-POST-1_v1.xml", contentType: "application/xml", inhaltBase64: Buffer.from(xml, "utf8").toString("base64") },
          ],
        },
      );
      expect(rOk).toEqual({ ok: true, id: "resend-lokal-1" });
      expect(gesehen).toHaveLength(1);
      const rumpf = JSON.parse(gesehen[0].init.body);
      expect(gesehen[0].init.headers["idempotency-key"]).toBe("m-post-1:RE-2026-POST-1:v1");
      expect(rumpf.attachments.map((x) => [x.filename, x.content_type])).toEqual([
        ["RE-2026-POST-1_v1.pdf", "application/pdf"],
        ["RE-2026-POST-1_v1.xml", "application/xml"],
      ]);

      // Falls Schlüssel zur Sendezeit entfernt werden -> Trockenlauf wird fail-closed abgewiesen!
      delete process.env.RESEND_API_KEY;
      const rTrocken = await postAdapter.sendeMail(EMPFAENGER, "Test", "Text");
      expect(rTrocken).toMatchObject({ ok: false, code: "TRANSPORT_FEHLT", klasse: "konfiguration" });
      expect(gesehen).toHaveLength(1);
    } finally {
      globalThis.fetch = altFetch;
      if (altKey === undefined) delete process.env.RESEND_API_KEY; else process.env.RESEND_API_KEY = altKey;
      if (altAbs === undefined) delete process.env.CENTRIC_ABSENDER; else process.env.CENTRIC_ABSENDER = altAbs;
      if (altWeg === undefined) delete process.env.CENTRIC_MAIL_WEG; else process.env.CENTRIC_MAIL_WEG = altWeg;
    }
  });

  it("versendet Mahnungen fail-closed über denselben Adapter (Sperren zu, Template ohne Entwurfspfad, Idempotenz, optionales PDF/XML)", async () => {
    expect(AUTO_MAHNUNG_LIVE_FREIGEGEBEN).toBe(false);
    expect(AUTO_RECHNUNGSVERSAND_LIVE_FREIGEGEBEN).toBe(false);

    const smtp = await merkeServer(await starteLoopbackSmtp());
    const transport = smtpTransportErstellen({
      host: smtp.host,
      port: smtp.port,
      von: ABSENDER,
      timeoutMs: 3000,
      testTransport: true,
    });
    const handlerOhneTransport = erzeugeAbrechnungHandler(basisDeps(store));
    const handler = erzeugeAbrechnungHandler(basisDeps(store, {
      deps: { versandTestTransport: transport },
    }));

    // Kunde + offene überfällige Rechnung im Abrechnungszustand anlegen
    const setup = await kundeUndArchivAnlegen(handler, {
      mandantId: "m-wr16-ok",
      kundeId: "k-wr16-ok",
      kundenNummer: "KD-1601",
      rechnungNummer: "RE-2026-1601",
    });
    const zustandBasis = zustandErstellen({
      rechnungen: [
        {
          id: "re-wr16-1",
          mandantId: "m-wr16-ok",
          rechnungsNummer: "RE-2026-1601",
          ausgestelltAm: "2026-12-01",
          faelligAm: "2026-12-15",
          nettoCent: 39800,
          bruttoCent: 47362,
          istTestrechnung: true,
        },
        {
          id: "re-wr16-stop",
          mandantId: "m-wr16-ok",
          rechnungsNummer: "RE-2026-1602",
          ausgestelltAm: "2026-12-01",
          faelligAm: "2026-12-15",
          nettoCent: 10000,
          bruttoCent: 11900,
          mahnstopp: true,
          istTestrechnung: true,
        },
      ],
    });
    await store.setJSON(ABRECHNUNG_ZUSTAND_KEY, zustandBasis);

    // 1. Ohne versandTestTransport -> 403 LIVE_GESPERRT (0 Bytes SMTP)
    const rLockedHttp = await handlerOhneTransport(baueReq("/api/abrechnung/mahnwesen", {
      methode: "POST",
      body: { aktion: "versenden", rechnungId: "re-wr16-1", stufe: 1 },
    }));
    expect(rLockedHttp.status).toBe(403);
    expect((await rLockedHttp.json()).code).toBe("LIVE_GESPERRT");

    // 2. Direkter Aufruf ohne testTransport: true -> AUTO_MAHNUNG_GESPERRT
    const rLockedLib = await mahnungVersenden(store, {
      mandantId: "m-wr16-ok",
      empfaenger: EMPFAENGER,
      rechnungNummer: "RE-2026-1601",
      stufe: 1,
      offenerSaldoCent: 47362,
    }, { sendeMail: transport });
    expect(rLockedLib).toMatchObject({ ok: false, code: "AUTO_MAHNUNG_GESPERRT", liveFreigegeben: false });

    // 3. NODE_ENV=production sperrt selbst injizierten versandTestTransport
    const altNodeEnv = process.env.NODE_ENV;
    process.env.NODE_ENV = "production";
    try {
      const handlerProd = erzeugeAbrechnungHandler(basisDeps(store, {
        deps: { versandTestTransport: transport },
      }));
      const rProd = await handlerProd(baueReq("/api/abrechnung/mahnwesen", {
        methode: "POST",
        body: { aktion: "versenden", rechnungId: "re-wr16-1", stufe: 1 },
      }));
      expect(rProd.status).toBe(403);
      expect((await rProd.json()).code).toBe("LIVE_GESPERRT");
    } finally {
      if (altNodeEnv === undefined) delete process.env.NODE_ENV;
      else process.env.NODE_ENV = altNodeEnv;
    }
    expect(smtp.protokoll.verbindungen).toBe(0);

    // 4. Mahnstopp blockiert Versand (409 MAHNUNG_GESTOPPT)
    const rStop = await handler(baueReq("/api/abrechnung/mahnwesen", {
      methode: "POST",
      body: { aktion: "versenden", rechnungId: "re-wr16-stop", stufe: 1 },
    }));
    expect(rStop.status).toBe(409);
    expect((await rStop.json()).code).toBe("MAHNUNG_GESTOPPT");

    // 5. Header-Injection blockiert (422)
    const rInj = await handler(baueReq("/api/abrechnung/mahnwesen", {
      methode: "POST",
      body: { aktion: "versenden", rechnungId: "re-wr16-1", stufe: 1, empfaenger: "a@b.example\r\nBcc: evil@example.com" },
    }));
    expect(rInj.status).toBe(422);
    expect((await rInj.json()).code).toBe("HEADER_INJECTION");
    expect(smtp.protokoll.verbindungen).toBe(0);

    // 6. Testtransport über HTTP sendet Crystal-Mahnung (inkl. Inline-Logo, ohne DATENSCHUTZ-ENTWURF.md, ohne Klartext-E-Mail)
    const rOk = await handler(baueReq("/api/abrechnung/mahnwesen", {
      methode: "POST",
      body: { aktion: "versenden", rechnungId: "re-wr16-1", stufe: 1 },
    }));
    const jOk = await rOk.json();
    expect(rOk.status).toBe(200);
    expect(jOk.ok).toBe(true);
    expect(jOk.daten).toMatchObject({
      ok: true,
      status: "gesendet",
      stufe: 1,
      versuche: 1,
      testTransport: true,
      rechnungNummer: "RE-2026-1601",
    });
    expect(JSON.stringify(jOk)).not.toContain(EMPFAENGER);
    expect(smtp.protokoll.nachrichten).toHaveLength(1);
    const rohMahn = smtp.protokoll.nachrichten[0].rawData;
    expect(decodeEncodedWords(rohMahn)).toContain("1. Mahnung");
    expect(rohMahn).toContain("Content-ID: <centric-logo@centric-dienstplanung.de>");
    expect(rohMahn).toMatch(/Content-Type:\s*image\/png/i);
    expect(rohMahn).toMatch(/Content-Disposition:\s*inline/i);
    expect(rohMahn).not.toContain("DATENSCHUTZ-ENTWURF.md");

    // 6b. Fortgeschriebener Mahnstatus im ABRECHNUNG_ZUSTAND_KEY (ohne Klartext-E-Mail)
    const zustandNach = await store.get(ABRECHNUNG_ZUSTAND_KEY, { type: "json" });
    expect(JSON.stringify(zustandNach)).not.toContain(EMPFAENGER);
    expect(zustandNach.mahnverlauf).toHaveLength(1);
    expect(zustandNach.mahnverlauf[0]).toMatchObject({
      rechnungId: "re-wr16-1",
      mandantId: "m-wr16-ok",
      stufe: 1,
      schluessel: "erinnerung_1",
      mahngebuehrCent: 0,
      offenerSaldoCent: 47362,
      status: "gesendet",
      versendet: true,
      idempotenzKey: "m-wr16-ok:RE-2026-1601:mahnung-s1",
      testTransport: true,
    });
    expect(zustandNach.audit.some((a) => a.aktion === "mahnung_versendet" && a.rechnungId === "re-wr16-1" && a.stufe === 1 && a.versendet === true)).toBe(true);
    expect(zustandNach.historie.some((h) => h.aktion === "mahnung_versendet" && h.rechnungId === "re-wr16-1" && h.stufe === 1 && h.versendet === true)).toBe(true);

    // 7. Doppelversand idempotent blockiert (auch bei abweichendem Caller-idempotenzKey über HTTP und direkt!)
    const rDup = await handler(baueReq("/api/abrechnung/mahnwesen", {
      methode: "POST",
      body: { aktion: "versenden", rechnungId: "re-wr16-1", stufe: 1 },
    }));
    expect(rDup.status).toBe(409);
    expect((await rDup.json()).code).toBe("DOPPELVERSAND_BLOCKIERT");

    const rDupKey = await handler(baueReq("/api/abrechnung/mahnwesen", {
      methode: "POST",
      body: { aktion: "versenden", rechnungId: "re-wr16-1", stufe: 1, idempotenzKey: "anderer-key-bypass-versuch" },
    }));
    expect(rDupKey.status).toBe(409);
    expect((await rDupKey.json()).code).toBe("DOPPELVERSAND_BLOCKIERT");

    const rDupDirect = await mahnungVersenden(store, {
      mandantId: "m-wr16-ok",
      empfaenger: EMPFAENGER,
      rechnungNummer: "RE-2026-1601",
      stufe: 1,
      idempotenzKey: "direkter-bypass-versuch",
      offenerSaldoCent: 47362,
    }, { testTransport: true, sendeMail: transport });
    expect(rDupDirect).toMatchObject({
      ok: false,
      code: "DOPPELVERSAND_BLOCKIERT",
      idempotenzKey: "m-wr16-ok:RE-2026-1601:mahnung-s1",
    });
    expect(smtp.protokoll.nachrichten).toHaveLength(1);

    // 7b. Abweichendes gültiges daten.empfaenger überschreibt niemals die Store-Rechnungsadresse
    const rEmpf = await handler(baueReq("/api/abrechnung/mahnwesen", {
      methode: "POST",
      body: { aktion: "versenden", rechnungId: "re-wr16-1", stufe: 0, empfaenger: "fremd@beispiel.invalid" },
    }));
    expect(rEmpf.status).toBe(200);
    expect(smtp.protokoll.nachrichten).toHaveLength(2);
    expect(smtp.protokoll.nachrichten[1].rcptTo).toEqual([`<${EMPFAENGER}>`]);
    expect(smtp.protokoll.nachrichten[1].rawData).not.toContain("fremd@beispiel.invalid");

    // 8. Direktaufruf mahnungVersenden mit optionalem PDF + XML über Loopback-SMTP
    const rPdf = await mahnungVersenden(store, {
      mandantId: "m-wr16-ok",
      empfaenger: EMPFAENGER,
      rechnungNummer: "RE-2026-1601",
      stufe: 2,
      betreff: "2. Mahnung RE-2026-1601",
      text: "Bitte gleichen Sie den offenen Betrag aus.",
      pdf: setup.pdf,
      xml: setup.xml,
      zeit: FEST_ISO,
    }, { testTransport: true, sendeMail: transport });
    expect(rPdf).toMatchObject({ ok: true, status: "gesendet", stufe: 2, versuche: 1 });
    expect(smtp.protokoll.nachrichten).toHaveLength(3);
    const parsedMahn = parseMimeNachricht(smtp.protokoll.nachrichten[2].rawData);
    expect(parsedMahn.teile).toHaveLength(3);
    expect(sha256Hex(parsedMahn.teile[1].decoded)).toBe(setup.pdfSha256);
    expect(sha256Hex(parsedMahn.teile[2].decoded)).toBe(setup.xmlSha256);
  });
});
