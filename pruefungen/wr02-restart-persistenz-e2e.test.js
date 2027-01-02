// zeit-ok: Echter server.mjs-Prozess mit realer Uhr (TOTP-Einrichtung, HTTP-Neuanmeldung und Server-Prozess-Neustarts)
/* ==========================================================================
   W-R02 (#999) — Persistenz- & Neustart-E2E gegen echten `server.mjs`-Prozess

   Prüft ohne Mocks gegen einen realen `node server.mjs`-Prozess mit
   persistenter Dateisystem-Ablage (`CENTRIC_ABLAGE=dateien`, `CENTRIC_DATEN`,
   `CENTRIC_ZUSTAND`) und echter Betreiber-2FA (TOTP + Einmal-Wiederherstellungs-
   codes aus `/api/anmelden`):
     1. Excel-V4-Vorschau -> Einzel-Key `abr:vorschau:<id>` + schlanker Index
        auf Platte -> Übernahme (`modus: "test"`) -> IBAN-Maskierung auf Platte
     2. Neuladen (frische GETs) -> Abmelden (`/api/abmelden`, 401 auf Alttoken)
        -> Neuanmeldung (`/api/anmelden`) -> konsistente Bestandsdaten
     3. Echter Server-Prozess-Neustart (`SIGTERM` -> Exit -> neuer Prozess auf
        neuem Port mit derselben Dateiablage) -> Daten & `abr:vorschau:<id>`
        unverändert konsistent, bestehende Sitzung & Neuanmeldung gültig
     4. Dublettenschutz & idempotente Wiederholung nach Neustart (gleiche
        `vorschauId`, identische XLSX, Teilüberschneidung)
     5. Schutz vor inkonsistenten Teilübernahmen (Waise, `mandantId`-Widerspruch,
        Konflikt mit Bestand -> 422 ohne Teilschreibvorgang)
     6. Nahtlose Weiterverwendbarkeit in `W-R09`/Rechnungslauf (`modus: "test"`
        ohne übergebenes `kunden`-Array) inkl. Idempotenz & zweitem Neustart
     7. FIFO-20-Index über 21 echte HTTP-Vorschauen + Eviction auf Platte +
        Neustart + 404 für verdrängten/verwaisten Einzel-Key + Traversal-Sperre
        + Fail-Closed 503 bei beschädigtem Index
   ========================================================================== */
import { spawn } from "node:child_process";
import { randomBytes } from "node:crypto";
import { mkdtempSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync, existsSync } from "node:fs";
import net from "node:net";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { deflateRawSync, crc32 } from "node:zlib";
import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { V4_BLAETTER_15 } from "../server/lib/abrechnung/abrechnung-modell.mjs";
import { rechnungSiegelPruefen } from "../server/lib/abrechnung/rechnung-erstellung.mjs";
import { VERSION as BESTAND_VERSION } from "../server/lib/leerbetrieb.mjs";
import { hotp, base32Dekodieren, schrittZu } from "../server/lib/zweifaktor.mjs";
import { dateiname } from "../server/lib/ablage.mjs";
import { zufallscode } from "../werkzeug/qa-abnahme/seed-qa.mjs";

const WURZEL = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const RAUM = "qa-wr02-restart";
const MANDANT_ID = "m-wr02-seed";
const SYNTH_IBAN = "DE89370400440532013000";

const KUNDEN_KEY = "abrechnung:kunden:zustand";
const VERTRAEGE_KEY = "abrechnung:vertraege:zustand";
const VORSCHAU_KEY = "abrechnung:excel-vorschauen";
const VORSCHAU_INDEX_KEY = "abrechnung:excel-vorschauen:index";
const VORSCHAU_EINZEL_PRAEFIX = "abr:vorschau:";
const ZAHLUNG_KEY = "zahlung:zustand";
const LIVE_ZAEHLER_KEY = `abrechnung:zaehler:RE:${new Date().getUTCFullYear()}`;

const warte = (ms) => new Promise((r) => setTimeout(r, ms));

function freierPort() {
  return new Promise((resolve, reject) => {
    const srv = net.createServer();
    srv.unref();
    srv.on("error", reject);
    srv.listen(0, "127.0.0.1", () => {
      const addr = srv.address();
      const port = typeof addr === "object" && addr ? addr.port : 0;
      srv.close(() => resolve(port));
    });
  });
}

function xmlEscape(s) {
  return String(s)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll("\"", "&quot;");
}

function spaltenName(idx) {
  let n = idx + 1;
  let aus = "";
  while (n > 0) {
    const rem = (n - 1) % 26;
    aus = String.fromCharCode(65 + rem) + aus;
    n = Math.floor((n - 1) / 26);
  }
  return aus;
}

function baueZip(eintraege) {
  const lokaleTeile = [];
  const cdTeile = [];
  let offset = 0;

  for (const e of eintraege) {
    const nameBuf = Buffer.from(e.name, "utf8");
    const rohBuf = Buffer.isBuffer(e.inhalt) ? e.inhalt : Buffer.from(e.inhalt, "utf8");
    const compBuf = deflateRawSync(rohBuf);
    const crc = crc32(rohBuf);

    const lfh = Buffer.alloc(30);
    lfh.writeUInt32LE(0x04034b50, 0);
    lfh.writeUInt16LE(20, 4);
    lfh.writeUInt16LE(8, 8);
    lfh.writeUInt32LE(crc, 14);
    lfh.writeUInt32LE(compBuf.length, 18);
    lfh.writeUInt32LE(rohBuf.length, 22);
    lfh.writeUInt16LE(nameBuf.length, 26);
    lokaleTeile.push(lfh, nameBuf, compBuf);

    const cd = Buffer.alloc(46);
    cd.writeUInt32LE(0x02014b50, 0);
    cd.writeUInt16LE(20, 4);
    cd.writeUInt16LE(20, 6);
    cd.writeUInt16LE(8, 10);
    cd.writeUInt32LE(crc, 16);
    cd.writeUInt32LE(compBuf.length, 20);
    cd.writeUInt32LE(rohBuf.length, 24);
    cd.writeUInt16LE(nameBuf.length, 28);
    cd.writeUInt32LE(offset, 42);
    cdTeile.push(cd, nameBuf);
    offset += lfh.length + nameBuf.length + compBuf.length;
  }

  const cdGroesse = cdTeile.reduce((s, b) => s + b.length, 0);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(eintraege.length, 8);
  eocd.writeUInt16LE(eintraege.length, 10);
  eocd.writeUInt32LE(cdGroesse, 12);
  eocd.writeUInt32LE(offset, 16);
  return Buffer.concat([...lokaleTeile, ...cdTeile, eocd]);
}

function baueSynthetischeV4Xlsx(blattInhalte = {}) {
  const sst = [];
  const sstIdx = new Map();
  const addSst = (s) => {
    if (!sstIdx.has(s)) {
      sstIdx.set(s, sst.length);
      sst.push(s);
    }
    return sstIdx.get(s);
  };

  const sheetEintraege = [];
  const wbSheetsXml = [];
  const relsXml = [];

  V4_BLAETTER_15.forEach((def, idx) => {
    const sheetNr = idx + 1;
    const rid = `rId${sheetNr}`;
    wbSheetsXml.push(`<sheet name="${xmlEscape(def.name)}" sheetId="${sheetNr}" r:id="${rid}"/>`);
    relsXml.push(`<Relationship Id="${rid}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet${sheetNr}.xml"/>`);

    const custom = blattInhalte[def.name] || {};
    const kopf = custom.kopf || def.pflichtSpalten;
    const zeilen = custom.zeilen || [];
    const renderRow = (rowNr, zellen, inline = false) => {
      const cellsXml = [];
      for (let ci = 0; ci < zellen.length; ci += 1) {
        const val = zellen[ci];
        if (val === null || val === undefined) continue;
        const ref = `${spaltenName(ci)}${rowNr}`;
        if (typeof val === "number") {
          cellsXml.push(`<c r="${ref}"><v>${val}</v></c>`);
        } else if (inline) {
          cellsXml.push(`<c r="${ref}" t="inlineStr"><is><t>${xmlEscape(val)}</t></is></c>`);
        } else {
          cellsXml.push(`<c r="${ref}" t="s"><v>${addSst(String(val))}</v></c>`);
        }
      }
      return `<row r="${rowNr}">${cellsXml.join("")}</row>`;
    };

    const rowsXml = [renderRow(4, kopf, false), ...zeilen.map((z, zi) => renderRow(5 + zi, z, zi % 2 === 1))];
    sheetEintraege.push({
      name: `xl/worksheets/sheet${sheetNr}.xml`,
      inhalt: `<?xml version="1.0" encoding="UTF-8"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData>${rowsXml.join("")}</sheetData></worksheet>`,
    });
  });

  return baueZip([
    {
      name: "xl/workbook.xml",
      inhalt: `<?xml version="1.0" encoding="UTF-8"?><workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets>${wbSheetsXml.join("")}</sheets></workbook>`,
    },
    {
      name: "xl/_rels/workbook.xml.rels",
      inhalt: `<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${relsXml.join("")}</Relationships>`,
    },
    {
      name: "xl/sharedStrings.xml",
      inhalt: `<?xml version="1.0" encoding="UTF-8"?><sst xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">${sst.map((s) => `<si><t>${xmlEscape(s)}</t></si>`).join("")}</sst>`,
    },
    ...sheetEintraege,
  ]);
}

function standardXlsx(tag = "") {
  return baueSynthetischeV4Xlsx({
    Kunden: {
      kopf: ["Kunden-ID", "Firma", "PLZ", "Strasse", "Ort", "Land", "CENTRIC Betriebs-ID", "Raum", "Bemerkung"],
      zeilen: [
        ["K-901", "Muster Klinik Nord GmbH", "10115", "Testweg 1", "Berlin", "DE", "m-klinik-901", "r-nord", `Hinweis ${SYNTH_IBAN}${tag}`],
        ["K-902", "Sicherheit Sued AG", "80331", "Musterstr. 2", "Muenchen", "DE", "m-sued-902", "r-sued", `Synthetisch${tag}`],
      ],
    },
    Vertraege: {
      kopf: ["Vertrags-ID", "Angebots-ID", "Kunden-ID", "CENTRIC Betriebs-ID", "Tarif", "Status", "Beginn", "Raum"],
      zeilen: [
        ["V-2027-901", "A-2027-901", "K-901", "m-klinik-901", "basis", "aktiv", "2027-01-01", "r-nord"],
        ["V-2027-902", "A-2027-902", "K-902", "", "team", "aktiv", "2027-01-01", "r-sued"],
      ],
    },
  });
}

let xffZaehler = 1;
const naechsteIp = () => {
  const n = xffZaehler++;
  return `10.92.${Math.floor(n / 250) % 250}.${(n % 250) + 1}`;
};

async function api(basis, pfad, { methode = "GET", token = null, body = undefined } = {}) {
  const res = await fetch(`${basis}${pfad}`, {
    method: methode,
    headers: {
      origin: basis,
      "x-forwarded-for": naechsteIp(),
      ...(body !== undefined ? { "content-type": "application/json" } : {}),
      ...(token ? { authorization: `Bearer ${token}` } : {}),
    },
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  let data = {};
  try { data = JSON.parse(text); } catch { /* leer */ }
  return { status: res.status, ok: res.ok, headers: res.headers, text, data };
}

function naechsterTotp(konto) {
  const jetzt = schrittZu(Date.now());
  const boden = konto.letzterSchritt >= 0 ? jetzt : jetzt - 1;
  const s = Math.max(konto.letzterSchritt + 1, boden);
  konto.letzterSchritt = s;
  return hotp(base32Dekodieren(konto.geheimnis), s);
}

function naechsterFaktorCode(konto) {
  const c = konto.codes.shift();
  if (!c) throw new Error(`Keine Einmal-Wiederherstellungscodes mehr für ${konto.name}`);
  return c;
}

async function richte2FAEinUndMeldeAn(basis, konto) {
  const restMs = 30_000 - (Date.now() % 30_000);
  if (restMs < 8_000) {
    await warte(restMs + 150);
  }
  const beg = await api(basis, "/api/anmelden", {
    methode: "POST",
    body: { zugangscode: konto.code, zweifaktorAktion: "beginnen" },
  });
  if (!beg.ok || !beg.data.geheimnis) {
    throw new Error(`2FA beginnen (${konto.name}) fehlgeschlagen: HTTP ${beg.status} ${beg.text}`);
  }
  konto.geheimnis = beg.data.geheimnis;
  konto.letzterSchritt = -1;

  const best = await api(basis, "/api/anmelden", {
    methode: "POST",
    body: { zugangscode: konto.code, zweifaktorAktion: "bestaetigen", zweifaktor: naechsterTotp(konto) },
  });
  if (!best.ok || !Array.isArray(best.data.wiederherstellung) || best.data.wiederherstellung.length < 5) {
    throw new Error(`2FA bestaetigen (${konto.name}) fehlgeschlagen: HTTP ${best.status} ${best.text}`);
  }
  konto.codes = [...best.data.wiederherstellung];

  const login = await api(basis, "/api/anmelden", {
    methode: "POST",
    body: { zugangscode: konto.code, zweifaktor: naechsterTotp(konto) },
  });
  if (!login.ok || !login.data.token) {
    throw new Error(`Login (${konto.name}) fehlgeschlagen: HTTP ${login.status} ${login.text}`);
  }
  konto.token = login.data.token;
  return konto.token;
}

async function neuAnmeldenMitWiederherstellung(basis, konto) {
  const login = await api(basis, "/api/anmelden", {
    methode: "POST",
    body: { zugangscode: konto.code, zweifaktor: naechsterFaktorCode(konto) },
  });
  if (!login.ok || !login.data.token) {
    throw new Error(`Neuanmeldung (${konto.name}) fehlgeschlagen: HTTP ${login.status} ${login.text}`);
  }
  konto.token = login.data.token;
  return konto.token;
}

describe("W-R02 (#999) — Persistenz- & Neustart-E2E (echter server.mjs-Prozess)", () => {
  let workDir = null;
  let datenDir = null;
  let zustandDir = null;
  let statikDir = null;
  let storeDir = null;
  let admin = null;
  let pfeffer = null;
  let proc = null;
  let basis = null;
  let logs = [];
  let serverStarts = 0;

  const betreiber = {};

  function storeDateiPfad(schluessel) {
    return path.join(storeDir, dateiname(schluessel));
  }

  function leseStoreUmschlag(schluessel) {
    const p = storeDateiPfad(schluessel);
    if (!existsSync(p)) return null;
    return JSON.parse(readFileSync(p, "utf8"));
  }

  function leseStoreDaten(schluessel) {
    const u = leseStoreUmschlag(schluessel);
    return u ? u.daten : null;
  }

  function schreibeStoreUmschlag(schluessel, daten) {
    const p = storeDateiPfad(schluessel);
    writeFileSync(p, JSON.stringify({
      fassung: 1,
      etag: randomBytes(8).toString("hex"),
      typ: "json",
      metadata: {},
      daten,
    }), "utf8");
  }

  async function stoppeServer() {
    if (!proc) return;
    const p = proc;
    proc = null;
    if (p.exitCode === null && p.signalCode === null) {
      p.kill("SIGTERM");
      await new Promise((res) => {
        const t = setTimeout(() => {
          try { p.kill("SIGKILL"); } catch { /* bereits beendet */ }
          res();
        }, 5000);
        p.once("exit", () => { clearTimeout(t); res(); });
      });
    }
    expect(p.exitCode !== null || p.signalCode !== null).toBe(true);
  }

  async function starteServer() {
    const port = await freierPort();
    const zielBasis = `http://127.0.0.1:${port}`;
    const env = {
      ...process.env,
      NODE_ENV: "development",
      CENTRIC_LAUSCHADRESSE: "127.0.0.1",
      PORT: String(port),
      CENTRIC_STATIK: statikDir,
      CENTRIC_DATEN: datenDir,
      CENTRIC_ZUSTAND: zustandDir,
      CENTRIC_ABLAGE: "dateien",
      CENTRIC_ADMIN: admin,
      CENTRIC_PFEFFER: pfeffer,
      CENTRIC_BASIS: zielBasis,
      CENTRIC_VERTRAUTE_PROXYS: "127.0.0.1,::1",
      CENTRIC_TESTRAUM_MAIL: "nein",
    };

    logs = [];
    const child = spawn(process.execPath, ["server.mjs"], { cwd: WURZEL, env, stdio: ["ignore", "pipe", "pipe"] });
    child.stdout.on("data", (d) => logs.push(String(d)));
    child.stderr.on("data", (d) => logs.push(String(d)));

    let gesund = false;
    for (let i = 0; i < 100 && !gesund; i++) {
      try { gesund = (await fetch(`${zielBasis}/gesund`)).ok; } catch { /* warten */ }
      if (!gesund) await warte(150);
    }
    if (!gesund) {
      child.kill("SIGKILL");
      throw new Error(`server.mjs startet nicht auf ${zielBasis}. Logs:\n${logs.join("").slice(-1500)}`);
    }
    proc = child;
    basis = zielBasis;
    serverStarts += 1;
    return { pid: child.pid, basis: zielBasis };
  }

  async function serverNeuStarten() {
    const alterPid = proc ? proc.pid : null;
    await stoppeServer();
    const neu = await starteServer();
    expect(neu.pid).not.toBe(alterPid);
    return neu;
  }

  async function vorschauPerHttp(konto, xlsxBuf) {
    const res = await api(basis, "/api/abrechnung/excel-import", {
      methode: "POST",
      token: konto.token,
      body: {
        aktion: "vorschau",
        modus: "vorschau",
        xlsxBase64: xlsxBuf.toString("base64"),
        zweifaktor: naechsterFaktorCode(konto),
      },
    });
    return res;
  }

  async function uebernehmenPerHttp(konto, vorschauId, modus = "test", vorschauBestaetigt = true) {
    const res = await api(basis, "/api/abrechnung/excel-import", {
      methode: "POST",
      token: konto.token,
      body: {
        aktion: "uebernehmen",
        modus,
        vorschauId,
        vorschauBestaetigt,
        zweifaktor: naechsterFaktorCode(konto),
      },
    });
    return res;
  }

  beforeAll(async () => {
    workDir = mkdtempSync(path.join(tmpdir(), "centric-wr02-restart-"));
    datenDir = path.join(workDir, "daten");
    zustandDir = path.join(workDir, "zustand");
    statikDir = path.join(workDir, "statik");
    storeDir = path.join(datenDir, "centric");
    mkdirSync(datenDir, { recursive: true });
    mkdirSync(zustandDir, { recursive: true });
    mkdirSync(statikDir, { recursive: true });
    writeFileSync(path.join(statikDir, "index.html"), "<!doctype html><html><body>CENTRIC Test</body></html>");

    admin = randomBytes(24).toString("hex");
    pfeffer = randomBytes(24).toString("hex");

    for (const name of ["b1", "b2", "b3", "b4", "b5"]) {
      betreiber[name] = { name, code: zufallscode(), geheimnis: "", letzterSchritt: -1, token: "", codes: [] };
    }

    const altD = process.env.CENTRIC_DATEN;
    const altA = process.env.CENTRIC_ABLAGE;
    const altP = process.env.CENTRIC_PFEFFER;
    const altZ = process.env.CENTRIC_ZUSTAND;
    process.env.CENTRIC_DATEN = datenDir;
    process.env.CENTRIC_ZUSTAND = zustandDir;
    process.env.CENTRIC_ABLAGE = "dateien";
    process.env.CENTRIC_PFEFFER = pfeffer;
    try {
      const { getStore } = await import("../server/lib/ablage.mjs");
      const { bestandSchreiben } = await import("../server/lib/bestand.mjs");
      const { kontoSchreiben } = await import("../server/lib/konten.mjs");
      const { ablageSchluessel } = await import("../server/lib/codes.mjs");

      const store = getStore({ name: "centric", consistency: "strong" });
      await bestandSchreiben(store, RAUM, {
        version: BESTAND_VERSION,
        mandanten: [{ id: MANDANT_ID, name: "Musterbetrieb WR02" }],
      }, { durch: "WR02 Restart-E2E Seed" });

      for (const k of Object.values(betreiber)) {
        k.schluessel = ablageSchluessel(k.code);
        await kontoSchreiben(store, k.schluessel, {
          name: `QA Betreiber ${k.name}`,
          bestand: RAUM,
          rolle: "betreiber",
          person: null,
          betrieb: 0,
          mandantId: null,
          demo: false,
          angelegt: "2026-12-28T06:00:00.000Z",
        });
      }

      // Synthetische Betreiberstammdaten für W-R09-Rechnungslauf (modus: "test")
      await store.setJSON(ZAHLUNG_KEY, {
        betreiberdaten: {
          firma: "Synthetik Abrechnung GmbH",
          anschrift: "Musterstrasse 1\n10115 Berlin",
          ustId: "DE123456789",
          bankname: "Musterbank AG",
          iban: SYNTH_IBAN,
          bic: "COBADEFFXXX",
          email: "abrechnung@beispiel.invalid",
          steuersatz: 19,
          zahlungsziel: 14,
          kleinunternehmer: false,
        },
      });
    } finally {
      if (altD === undefined) delete process.env.CENTRIC_DATEN; else process.env.CENTRIC_DATEN = altD;
      if (altA === undefined) delete process.env.CENTRIC_ABLAGE; else process.env.CENTRIC_ABLAGE = altA;
      if (altP === undefined) delete process.env.CENTRIC_PFEFFER; else process.env.CENTRIC_PFEFFER = altP;
      if (altZ === undefined) delete process.env.CENTRIC_ZUSTAND; else process.env.CENTRIC_ZUSTAND = altZ;
    }

    await starteServer();
    for (const k of Object.values(betreiber)) {
      await richte2FAEinUndMeldeAn(basis, k);
    }
  }, 60_000);

  afterAll(async () => {
    await stoppeServer();
    if (workDir) {
      try { rmSync(workDir, { recursive: true, force: true }); } catch { /* weg */ }
    }
  });

  it("1. durchläuft Vorschau -> Einzel-Key -> Übernahme -> Neuladen -> Ab-/Neuanmeldung -> echten Server-Neustart -> Idempotenz -> Fehlschlagschutz -> W-R09 -> zweiten Neustart", async () => {
    // 0) Fail-Closed ohne Anmeldung
    const unauth = await api(basis, "/api/abrechnung/kunden");
    expect(unauth.status).toBe(401);

    // 1) Vorschau über echtes HTTP (schreibt Einzel-Key + schlanken Index, keine Kunden/Verträge)
    const xlsx1 = standardXlsx();
    const rVor = await vorschauPerHttp(betreiber.b1, xlsx1);
    expect(rVor.status, rVor.text).toBe(200);
    expect(rVor.data.ok).toBe(true);
    const vorschauId1 = rVor.data.daten.vorschauId;
    expect(vorschauId1).toMatch(/^vor_[0-9a-f]+$/);

    expect(existsSync(storeDateiPfad(`${VORSCHAU_EINZEL_PRAEFIX}${vorschauId1}`))).toBe(true);
    const idxNachVor = leseStoreDaten(VORSCHAU_INDEX_KEY);
    expect(idxNachVor.eintraege.map((e) => e.id)).toEqual([vorschauId1]);
    expect(leseStoreDaten(KUNDEN_KEY)).toBeNull();
    expect(leseStoreDaten(VERTRAEGE_KEY)).toBeNull();

    // 2) Live-Sperre bleibt strikt geschlossen (modus=produktiv -> 403 LIVE_GESPERRT)
    const rProd = await uebernehmenPerHttp(betreiber.b1, vorschauId1, "produktiv", true);
    expect(rProd.status, rProd.text).toBe(403);
    expect(rProd.data.code).toBe("LIVE_GESPERRT");
    expect(leseStoreDaten(KUNDEN_KEY)).toBeNull();

    // 3) Übernahme in Testmodus
    const rImp = await uebernehmenPerHttp(betreiber.b1, vorschauId1, "test", true);
    expect(rImp.status, rImp.text).toBe(200);
    expect(rImp.data.daten).toMatchObject({
      ok: true,
      ausgefuehrt: true,
      persistiert: true,
      bereitsUebernommen: false,
      modus: "test",
      vorschauId: vorschauId1,
      kundenAnzahl: 2,
      vertraegeAnzahl: 2,
      angelegteKundenIds: ["K-901", "K-902"],
      angelegteVertraegeIds: ["V-2027-901", "V-2027-902"],
      duplikate: [],
    });

    // Keine Klartext-IBAN in importierten Kunden-, Vertrags- oder Vorschaudateien auf Platte
    for (const key of [KUNDEN_KEY, VERTRAEGE_KEY, `${VORSCHAU_EINZEL_PRAEFIX}${vorschauId1}`, VORSCHAU_INDEX_KEY]) {
      expect(readFileSync(storeDateiPfad(key), "utf8")).not.toContain(SYNTH_IBAN);
    }

    // 4) Neuladen (frische GETs)
    const kReload = await api(basis, "/api/abrechnung/kunden", { token: betreiber.b1.token });
    const vReload = await api(basis, "/api/abrechnung/vertraege", { token: betreiber.b1.token });
    expect(kReload.status).toBe(200);
    expect(vReload.status).toBe(200);
    expect(kReload.data.daten.eintraege.map((k) => k.kundenNr)).toEqual(["K-901", "K-902"]);
    expect(vReload.data.daten.eintraege.map((v) => v.vertragId)).toEqual(["V-2027-901", "V-2027-902"]);

    // 5) Abmelden + Alttoken verworfen + Neuanmeldung mit echtem 2FA-Code
    const altToken = betreiber.b1.token;
    const rOut = await api(basis, "/api/abmelden", { methode: "POST", token: altToken });
    expect(rOut.status, rOut.text).toBe(200);
    const rTot = await api(basis, "/api/abrechnung/kunden", { token: altToken });
    expect(rTot.status).toBe(401);

    await neuAnmeldenMitWiederherstellung(basis, betreiber.b1);
    const kReLogin = await api(basis, "/api/abrechnung/kunden", { token: betreiber.b1.token });
    expect(kReLogin.status).toBe(200);
    expect(kReLogin.data.daten.eintraege.map((k) => k.kundenNr)).toEqual(["K-901", "K-902"]);

    // 6) Echter Server-Prozess-Neustart #1 (SIGTERM -> Exit -> neuer Prozess auf neuem Port, selbe Dateiablage)
    await serverNeuStarten();

    // Bestehende Sitzung (b2) bleibt über Neustart gültig; b1 meldet sich frisch neu an
    const kB2 = await api(basis, "/api/abrechnung/kunden", { token: betreiber.b2.token });
    expect(kB2.status, kB2.text).toBe(200);
    expect(kB2.data.daten.eintraege).toHaveLength(2);

    await neuAnmeldenMitWiederherstellung(basis, betreiber.b1);
    const kNachRestart = await api(basis, "/api/abrechnung/kunden", { token: betreiber.b1.token });
    const vNachRestart = await api(basis, "/api/abrechnung/vertraege", { token: betreiber.b1.token });
    expect(kNachRestart.status).toBe(200);
    expect(vNachRestart.status).toBe(200);
    expect(kNachRestart.data.daten.eintraege).toEqual(kReload.data.daten.eintraege);
    expect(vNachRestart.data.daten.eintraege).toEqual(vReload.data.daten.eintraege);

    const vorDisk = leseStoreDaten(`${VORSCHAU_EINZEL_PRAEFIX}${vorschauId1}`);
    expect(vorDisk.uebernommen).toBe(true);
    expect(vorDisk.uebernommenErgebnis.angelegteKundenIds).toEqual(["K-901", "K-902"]);

    // 7) Dublettenschutz & idempotente Wiederholung nach Neustart
    // 7a) Gleiche vorschauId erneut übernehmen
    const rSame = await uebernehmenPerHttp(betreiber.b1, vorschauId1, "test", true);
    expect(rSame.status, rSame.text).toBe(200);
    expect(rSame.data.daten).toMatchObject({
      ausgefuehrt: false,
      persistiert: false,
      bereitsUebernommen: true,
      kundenAnzahl: 0,
      vertraegeAnzahl: 0,
      uebersprungeneKunden: 2,
      uebersprungeneVertraege: 2,
    });
    expect(rSame.data.daten.duplikate.every((d) => d.grund === "bereits_uebernommen")).toBe(true);

    // 7b) Neue Vorschau aus identischer XLSX -> alle Einträge als bereits_vorhanden übersprungen
    const rVor2 = await vorschauPerHttp(betreiber.b1, xlsx1);
    expect(rVor2.status, rVor2.text).toBe(200);
    const rDup = await uebernehmenPerHttp(betreiber.b1, rVor2.data.daten.vorschauId, "test", true);
    expect(rDup.status, rDup.text).toBe(200);
    expect(rDup.data.daten).toMatchObject({
      ausgefuehrt: true,
      persistiert: true,
      bereitsUebernommen: false,
      kundenAnzahl: 0,
      vertraegeAnzahl: 0,
      uebersprungeneKunden: 2,
      uebersprungeneVertraege: 2,
    });
    expect(rDup.data.daten.duplikate.every((d) => d.grund === "bereits_vorhanden")).toBe(true);

    // 7c) Teilüberschneidung: 1 bekannter + 1 neuer Kunde/Vertrag
    const xlsxMix = baueSynthetischeV4Xlsx({
      Kunden: {
        kopf: ["Kunden-ID", "Firma", "PLZ", "Strasse", "Ort", "Land", "CENTRIC Betriebs-ID", "Raum"],
        zeilen: [
          ["K-901", "Muster Klinik Nord GmbH", "10115", "Testweg 1", "Berlin", "DE", "m-klinik-901", "r-nord"],
          ["K-903", "Pflege West GmbH", "50667", "Ring 3", "Koeln", "DE", "m-west-903", "r-west"],
        ],
      },
      Vertraege: {
        kopf: ["Vertrags-ID", "Angebots-ID", "Kunden-ID", "CENTRIC Betriebs-ID", "Tarif", "Status", "Beginn", "Raum"],
        zeilen: [
          ["V-2027-901", "A-2027-901", "K-901", "m-klinik-901", "basis", "aktiv", "2027-01-01", "r-nord"],
          ["V-2027-903", "A-2027-903", "K-903", "m-west-903", "team", "aktiv", "2027-01-01", "r-west"],
        ],
      },
    });
    const rVorMix = await vorschauPerHttp(betreiber.b1, xlsxMix);
    expect(rVorMix.status, rVorMix.text).toBe(200);
    const rMix = await uebernehmenPerHttp(betreiber.b2, rVorMix.data.daten.vorschauId, "test", true);
    expect(rMix.status, rMix.text).toBe(200);
    expect(rMix.data.daten).toMatchObject({
      persistiert: true,
      kundenAnzahl: 1,
      vertraegeAnzahl: 1,
      angelegteKundenIds: ["K-903"],
      angelegteVertraegeIds: ["V-2027-903"],
      uebersprungeneKunden: 1,
      uebersprungeneVertraege: 1,
    });
    expect(leseStoreDaten(KUNDEN_KEY)).toHaveLength(3);
    expect(leseStoreDaten(VERTRAEGE_KEY)).toHaveLength(3);

    // 8) Schutz vor inkonsistenten Teilübernahmen (fail-closed 422, keine Teilschreibvorgänge)
    const xlsxWaise = baueSynthetischeV4Xlsx({
      Kunden: {
        kopf: ["Kunden-ID", "Firma", "PLZ", "CENTRIC Betriebs-ID"],
        zeilen: [["K-904", "Waise GmbH", "20095", "m-waise-904"]],
      },
      Vertraege: {
        kopf: ["Vertrags-ID", "Kunden-ID"],
        zeilen: [["V-904", "K-UNBEKANNT"]],
      },
    });
    const rVorWaise = await vorschauPerHttp(betreiber.b2, xlsxWaise);
    expect(rVorWaise.status, rVorWaise.text).toBe(200);
    const rWaise = await uebernehmenPerHttp(betreiber.b2, rVorWaise.data.daten.vorschauId, "test", true);
    expect(rWaise.status, rWaise.text).toBe(422);
    expect(rWaise.data.code).toBe("EXCEL_REFERENZ_UNGUELTIG");
    expect(leseStoreDaten(KUNDEN_KEY)).toHaveLength(3);
    expect(leseStoreDaten(VERTRAEGE_KEY)).toHaveLength(3);

    const xlsxMismatch = baueSynthetischeV4Xlsx({
      Kunden: {
        kopf: ["Kunden-ID", "Firma", "PLZ", "CENTRIC Betriebs-ID"],
        zeilen: [["K-905", "Mismatch GmbH", "30159", "m-match-905"]],
      },
      Vertraege: {
        kopf: ["Vertrags-ID", "Kunden-ID", "CENTRIC Betriebs-ID"],
        zeilen: [["V-905", "K-905", "m-fremd-999"]],
      },
    });
    const rVorMis = await vorschauPerHttp(betreiber.b2, xlsxMismatch);
    expect(rVorMis.status, rVorMis.text).toBe(200);
    const rMis = await uebernehmenPerHttp(betreiber.b2, rVorMis.data.daten.vorschauId, "test", true);
    expect(rMis.status, rMis.text).toBe(422);
    expect(rMis.data.code).toBe("EXCEL_REFERENZ_UNGUELTIG");
    expect(leseStoreDaten(KUNDEN_KEY)).toHaveLength(3);
    expect(leseStoreDaten(VERTRAEGE_KEY)).toHaveLength(3);

    const xlsxKonflikt = baueSynthetischeV4Xlsx({
      Kunden: {
        kopf: ["Kunden-ID", "Firma", "PLZ", "CENTRIC Betriebs-ID"],
        zeilen: [["K-901", "Muster Klinik Nord GmbH", "10115", "m-anderer-901"]],
      },
    });
    const rVorKonf = await vorschauPerHttp(betreiber.b2, xlsxKonflikt);
    expect(rVorKonf.status, rVorKonf.text).toBe(200);
    const rKonf = await uebernehmenPerHttp(betreiber.b2, rVorKonf.data.daten.vorschauId, "test", true);
    expect(rKonf.status, rKonf.text).toBe(422);
    expect(rKonf.data.code).toBe("EXCEL_REFERENZ_UNGUELTIG");
    expect(leseStoreDaten(KUNDEN_KEY).find((k) => k.kundenNr === "K-901").mandantId).toBe("m-klinik-901");

    // 9) W-R09/Rechnungslauf über echtes HTTP OHNE übergebenes `kunden`-Array
    const rLaufProd = await api(basis, "/api/abrechnung/rechnungslauf", {
      methode: "POST",
      token: betreiber.b2.token,
      body: {
        aktion: "starten",
        modus: "produktiv",
        monat: "2027-02",
        abrechnungstag: 1,
        zweifaktor: naechsterFaktorCode(betreiber.b2),
      },
    });
    expect(rLaufProd.status, rLaufProd.text).toBe(403);
    expect(rLaufProd.data.code).toBe("LIVE_GESPERRT");

    const laufBody = {
      aktion: "starten",
      modus: "test",
      monat: "2027-02",
      abrechnungstag: 1,
      rechnungVorlage: {
        ustSatz: 19,
        positionen: [{ text: "CENTRIC Monatslauf (Synthetisch)", mengeZahl: 1, einzelCent: 8900 }],
      },
    };
    const rLauf1 = await api(basis, "/api/abrechnung/rechnungslauf", {
      methode: "POST",
      token: betreiber.b2.token,
      body: { ...laufBody, zweifaktor: naechsterFaktorCode(betreiber.b2) },
    });
    expect(rLauf1.status, rLauf1.text).toBe(200);
    expect(rLauf1.data.daten).toMatchObject({
      ok: true,
      erstellt: 3,
      bereitsErledigt: 0,
      fehler: 0,
      liveZaehlerVerbraucht: false,
    });
    expect(leseStoreDaten(LIVE_ZAEHLER_KEY)).toBeNull();

    // Idempotente Wiederholung desselben Rechnungslaufs (alle 3 bereits erledigt, 0 neue Rechnungen)
    const rLauf2 = await api(basis, "/api/abrechnung/rechnungslauf", {
      methode: "POST",
      token: betreiber.b2.token,
      body: { ...laufBody, zweifaktor: naechsterFaktorCode(betreiber.b2) },
    });
    expect(rLauf2.status, rLauf2.text).toBe(200);
    expect(rLauf2.data.daten).toMatchObject({
      ok: true,
      erstellt: 3,
      bereitsErledigt: 3,
      fehler: 0,
      liveZaehlerVerbraucht: false,
    });

    // 10) Zweiter echter Server-Prozess-Neustart -> Rechnungen, Siegel & Kunden weiterhin konsistent
    await serverNeuStarten();
    await neuAnmeldenMitWiederherstellung(basis, betreiber.b1);
    const rRech = await api(basis, "/api/abrechnung/rechnungen", { token: betreiber.b1.token });
    expect(rRech.status, rRech.text).toBe(200);
    const rechnungen = rRech.data.daten.eintraege;
    expect(rechnungen).toHaveLength(3);
    expect(rechnungen.map((r) => r.mandantId).sort()).toEqual(["m-klinik-901", "m-sued-902", "m-west-903"]);
    const testJahr = new Date().getUTCFullYear();
    expect(rechnungen.map((r) => r.rechnungsNummer).sort()).toEqual([
      `TEST-${testJahr}-000001`,
      `TEST-${testJahr}-000002`,
      `TEST-${testJahr}-000003`,
    ]);
    for (const eintrag of rechnungen) {
      expect(eintrag.istTestrechnung).toBe(true);
      const detail = await api(basis, `/api/abrechnung/rechnungen?nummer=${encodeURIComponent(eintrag.rechnungsNummer)}`, { token: betreiber.b1.token });
      expect(detail.status, detail.text).toBe(200);
      expect(detail.text).not.toContain(SYNTH_IBAN);
      const diskRechnung = leseStoreDaten(`abrechnung:rechnung:${eintrag.rechnungsNummer}`);
      expect(diskRechnung).toBeTruthy();
      expect(rechnungSiegelPruefen(diskRechnung).gueltig).toBe(true);
    }
    const rSiegel = await api(basis, "/api/abrechnung/rechnungen?pruefeSiegel=1", { token: betreiber.b1.token });
    expect(rSiegel.status, rSiegel.text).toBe(200);
    expect(rSiegel.data.daten.eintraege.every((e) => e.siegelStatus === "gueltig")).toBe(true);
    expect(readdirSync(storeDir).filter((f) => f.startsWith("abrechnung%3Azaehler%3ARE%3A"))).toEqual([]);
    expect(leseStoreDaten(LIVE_ZAEHLER_KEY)).toBeNull();
    expect(serverStarts).toBe(3);
  }, 60_000);

  it("2. erzwingt FIFO-20-Einzel-Keys über 21 echte HTTP-Vorschauen + Neustart + Fail-Closed-Schranken", async () => {
    const startIds = [];
    const kontenListe = [betreiber.b3, betreiber.b4, betreiber.b5];
    let codeIdx = 0;
    const naechstesKonto = () => kontenListe[Math.floor((codeIdx++) / 8)];

    // 21 echte HTTP-Vorschauen erzeugen (FIFO-Grenze = 20 -> mindestens die ältesten aus Test 1 + startIds[0] werden verdrängt).
    // Die 21. Vorschau nutzt frische, noch nicht importierte IDs für die nachgelagerte Vorschau-Übernahmeprüfung.
    for (let i = 0; i < 21; i += 1) {
      const k = naechstesKonto();
      const xlsx = i === 20
        ? baueSynthetischeV4Xlsx({
          Kunden: {
            kopf: ["Kunden-ID", "Firma", "PLZ", "CENTRIC Betriebs-ID"],
            zeilen: [["K-F20", "Muster FIFO Zwanzig GmbH", "70173", "m-fifo-20"]],
          },
          Vertraege: {
            kopf: ["Vertrags-ID", "Kunden-ID", "CENTRIC Betriebs-ID", "Tarif", "Status", "Beginn"],
            zeilen: [["V-2027-F20", "K-F20", "m-fifo-20", "basis", "aktiv", "2027-01-01"]],
          },
        })
        : standardXlsx(`-fifo-${i}`);
      const res = await vorschauPerHttp(k, xlsx);
      expect(res.status, `vorschau ${i}: ${res.text}`).toBe(200);
      startIds.push(res.data.daten.vorschauId);
      await warte(20);
    }

    const idxVorRestart = leseStoreDaten(VORSCHAU_INDEX_KEY);
    expect(idxVorRestart.eintraege).toHaveLength(20);
    expect(idxVorRestart.eintraege.some((e) => e.id === startIds[0])).toBe(false);
    expect(idxVorRestart.eintraege.some((e) => e.id === startIds[20])).toBe(true);

    // Dateisystem-Prüfung: verdrängter Einzel-Key gelöscht, exakt 20 Einzel-Key-Dateien erhalten
    const einzelDateien = readdirSync(storeDir).filter((f) => f.startsWith("abr%3Avorschau%3A") && f.endsWith(".json"));
    expect(einzelDateien).toHaveLength(20);
    expect(existsSync(storeDateiPfad(`${VORSCHAU_EINZEL_PRAEFIX}${startIds[0]}`))).toBe(false);
    for (const id of startIds.slice(1)) {
      expect(existsSync(storeDateiPfad(`${VORSCHAU_EINZEL_PRAEFIX}${id}`))).toBe(true);
    }
    expect(leseStoreDaten(VORSCHAU_KEY)).toBeNull();

    // Echter Server-Prozess-Neustart #3
    await serverNeuStarten();

    // Nach Neustart: verdrängte ID -> 404 NICHT_GEFUNDEN; jüngste überlebende ID -> 200 (modus=vorschau)
    const rEvicted = await uebernehmenPerHttp(betreiber.b3, startIds[0], "test", true);
    expect(rEvicted.status, rEvicted.text).toBe(404);
    expect(rEvicted.data.code).toBe("NICHT_GEFUNDEN");

    const rAlive = await uebernehmenPerHttp(betreiber.b4, startIds[20], "vorschau", true);
    expect(rAlive.status, rAlive.text).toBe(200);
    expect(rAlive.data.daten.ausgefuehrt).toBe(false);

    // Traversal-/Verbotsschlüssel-Schutz nach Neustart
    for (const [badId, erwartet] of [["../kunden:zustand", 403], ["id mit leerzeichen", 403], ["__proto__", 404]]) {
      const rBad = await uebernehmenPerHttp(betreiber.b5, badId, "test", true);
      expect(rBad.status, `${badId}: ${rBad.text}`).toBe(erwartet);
    }

    // Verwaister Einzel-Key ohne Index-Eintrag (simuliert gescheitertes Best-Effort-Delete) -> 404
    const musterEintrag = leseStoreDaten(`${VORSCHAU_EINZEL_PRAEFIX}${startIds[20]}`);
    schreibeStoreUmschlag(`${VORSCHAU_EINZEL_PRAEFIX}vor_waise_e2e`, musterEintrag);
    const rOrphan = await uebernehmenPerHttp(betreiber.b5, "vor_waise_e2e", "test", true);
    expect(rOrphan.status, rOrphan.text).toBe(404);
    expect(rOrphan.data.code).toBe("NICHT_GEFUNDEN");

    // Beschädigter Index auf Platte -> 503 STORE_BESCHAEDIGT (fail-closed)
    const indexBackup = leseStoreUmschlag(VORSCHAU_INDEX_KEY);
    try {
      schreibeStoreUmschlag(VORSCHAU_INDEX_KEY, { v: 1, eintraege: [{ id: "../kunden:zustand", erstelltAm: "2026-12-29T00:00:00.000Z", bytes: 1 }] });
      const rCorrupt = await uebernehmenPerHttp(betreiber.b5, startIds[20], "test", true);
      expect(rCorrupt.status, rCorrupt.text).toBe(503);
      expect(rCorrupt.data.code).toBe("STORE_BESCHAEDIGT");
    } finally {
      writeFileSync(storeDateiPfad(VORSCHAU_INDEX_KEY), JSON.stringify(indexBackup), "utf8");
    }

    // Nach Wiederherstellung des Index wieder lesbar & Kunden-/Vertragszahl unverändert 3/3
    const rRecover = await uebernehmenPerHttp(betreiber.b3, startIds[20], "vorschau", true);
    expect(rRecover.status, rRecover.text).toBe(200);
    expect(leseStoreDaten(KUNDEN_KEY)).toHaveLength(3);
    expect(leseStoreDaten(VERTRAEGE_KEY)).toHaveLength(3);
    expect(serverStarts).toBe(4);
  }, 60_000);
});
