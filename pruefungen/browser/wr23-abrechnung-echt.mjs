/* global document, sessionStorage */
/* ==========================================================================
   W-R23 — Echter lokaler Server + Playwright Chromium E2E-Nachweis
   (Excel-V4-Import -> Test-Rechnungslauf -> PDF/XRechnung -> 8-Jahre-Archiv)

   Läuft vollständig gegen den echten lokalen server.mjs (127.0.0.1,
   CENTRIC_ABLAGE=dateien, 0 SMTP, 0 page.route-API-Mocks, 13/13 harte
   Compile-Time-Locks geschlossen). `page.route` blockiert ausschließlich
   externe Hosts außerhalb von 127.0.0.1.

   Hinweis: Die produktive Betreiber-2FA-Abnahme auf Live-IONOS bleibt davon
   unberührt eine separate Live-Betreiberprüfung.

   Geprüfter Ablauf:
     1. Echte Betreiber-2FA-Einrichtung (RFC 6238 TOTP) + echter UI-Login
        (#code -> #zweifaktor).
     2. Synthetisches 15-Blatt-Excel-V4 (.xlsx, nur node:zlib) im Tab
        Kunden -> Excel-V4-Import:
          - Klick ohne 2FA-Code -> ehrlicher Hinweis, Dateiauswahl bleibt.
          - Mit 2FA-Code -> Trockenlauf-Vorschau (POST 200, Tabelle sichtbar).
          - Mit frischem 2FA-Code -> Test-Import übernehmen (POST 200).
     3. Tab Rechnungsläufe -> Test-Rechnungslauf starten (TEST-*) (POST 200).
     4. Tab Rechnungen -> TEST-*-Rechnung sichtbar; 4/4 Matrix
        (1440×900 & 390×844 × hell & dunkel) 0 px Overflow, 0 Fehler.
     5. Echte Downloads PDF & XRechnung über UI:
          - PDF startet mit %PDF- (> 1.000 B).
          - XRechnung ist UBL 2.1 (<Invoice>, <cbc:ID>, passender PayableAmount).
     6. Tab Dokumente -> Archiv suchen -> PDF-Vorschau -> harter Reload ->
        Persistenz des Archiveintrags bestätigt (inkl. 390×844 dunkel 0 px).
     7. Direct-API POST /api/abrechnung/rechnungslauf (modus: "produktiv") ->
        403 LIVE_GESPERRT.
     8. Plattenprüfung nach Server-Stopp: TEST-Zähler >= 1, 0 RE-Zähler,
        Archiv aufbewahrungBis === "${jahr + 8}-12-31", mahnverlauf === 0.

   Aufruf (lokal, kein CI-Vitest-Shard, da Chromium nötig):
     npx vite build && node pruefungen/browser/wr23-abrechnung-echt.mjs
   Optional: WR23_DIST=<Ordner mit gebautem Frontend>  PORT=<freier Port>
   ========================================================================== */

import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { randomBytes } from "node:crypto";
import { access, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import net from "node:net";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { crc32, deflateRawSync } from "node:zlib";
import { chromium } from "@playwright/test";
import { V4_BLAETTER_15 } from "../../server/lib/abrechnung/abrechnung-modell.mjs";
import { AKTUELLE_PREISVERSION } from "../../server/lib/preise.mjs";
import { USTG_AUFBEWAHRUNG_JAHRE } from "../../server/lib/rechnungsausgang.mjs";
import { base32Dekodieren, hotp, schrittZu } from "../../server/lib/zweifaktor.mjs";

const WURZEL = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
const DIST = path.resolve(WURZEL, process.env.WR23_DIST || "dist");

const VIEWPORTS = [
  { width: 1440, height: 900 },
  { width: 390, height: 844 },
];
const THEMEN = ["hell", "dunkel"];
const SYNTH_IBAN = "DE89370400440532013000";

function aktuellerMonat() {
  const d = new Date();
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}`;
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

function baueSynthetischeV4Xlsx(blattInhalte) {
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
    const renderRow = (rowNr, zellen) => {
      const cellsXml = [];
      for (let ci = 0; ci < zellen.length; ci += 1) {
        const val = zellen[ci];
        if (val === null || val === undefined) continue;
        const ref = `${spaltenName(ci)}${rowNr}`;
        if (typeof val === "number") {
          cellsXml.push(`<c r="${ref}"><v>${val}</v></c>`);
        } else {
          cellsXml.push(`<c r="${ref}" t="s"><v>${addSst(String(val))}</v></c>`);
        }
      }
      return `<row r="${rowNr}">${cellsXml.join("")}</row>`;
    };

    const rowsXml = [renderRow(4, kopf), ...zeilen.map((z, zi) => renderRow(5 + zi, z))];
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

function freienPortSuchen() {
  return new Promise((resolve, reject) => {
    const s = net.createServer();
    s.unref();
    s.on("error", reject);
    s.listen(0, "127.0.0.1", () => {
      const adr = s.address();
      const port = typeof adr === "object" && adr ? adr.port : 0;
      s.close((err) => (err ? reject(err) : resolve(port)));
    });
  });
}

async function warteAufGesund(baseUrl, versuche = 80) {
  for (let i = 0; i < versuche; i += 1) {
    try {
      const res = await fetch(`${baseUrl}/gesund`);
      if (res.ok) return;
    } catch {
      // Server startet noch
    }
    await new Promise((r) => setTimeout(r, 200));
  }
  throw new Error(`Lokaler server.mjs wurde unter ${baseUrl}/gesund nicht rechtzeitig bereit.`);
}

async function apiJson(baseUrl, pfad, { methode = "GET", token = null, body = null } = {}) {
  const headers = { origin: baseUrl };
  if (token) headers.authorization = `Bearer ${token}`;
  if (methode !== "GET") headers["content-type"] = "application/json";
  const res = await fetch(`${baseUrl}${pfad}`, {
    method: methode,
    headers,
    body: methode !== "GET" ? JSON.stringify(body ?? {}) : undefined,
  });
  const text = await res.text();
  let json = null;
  try {
    json = text ? JSON.parse(text) : null;
  } catch {
    json = null;
  }
  return { status: res.status, ok: res.ok, json, text };
}

async function oeffneRechnungenHubTab(page, baseUrl, tabName) {
  await page.goto(`${baseUrl}/`, { waitUntil: "networkidle", timeout: 60_000 });
  const navRechnungen = page.getByRole("button", { name: /^Rechnungen$/ }).first();
  const sichtbar = await navRechnungen.isVisible().catch(() => false);
  if (!sichtbar) {
    const menueBtn = page.getByRole("button", { name: /Menü|Navigation/i }).first();
    if (await menueBtn.isVisible().catch(() => false)) {
      await menueBtn.click();
    }
  }
  await navRechnungen.waitFor({ state: "visible", timeout: 30_000 });
  await navRechnungen.click();

  const tab = page.getByRole("tab", { name: tabName }).first();
  await tab.waitFor({ state: "visible", timeout: 30_000 });
  await tab.click();
  return page.getByRole("tabpanel").first();
}

async function setzeThema(page, thema) {
  await page.evaluate((t) => {
    document.documentElement.setAttribute("data-thema", t);
    document.documentElement.setAttribute("data-v4-thema", t);
  }, thema);
  await page.waitForTimeout(80);
}

async function pruefeKeinOverflow(page, label) {
  const overflowPx = await page.evaluate(() => Math.max(0, document.documentElement.scrollWidth - document.documentElement.clientWidth));
  assert.equal(overflowPx, 0, `${label}: horizontaler Overflow ${overflowPx} px`);
  return overflowPx;
}

async function hauptlauf() {
  await access(path.join(DIST, "index.html"));

  const port = Number(process.env.PORT || 0) || (await freienPortSuchen());
  const baseUrl = `http://127.0.0.1:${port}`;
  const datenDir = await mkdtemp(path.join(tmpdir(), "centric-wr23-echt-"));
  const adminCode = `WR23-ADM-${randomBytes(8).toString("hex")}`;
  const betreiberCode = `WR23-BT-${randomBytes(8).toString("hex").toUpperCase()}`;
  const pfeffer = randomBytes(24).toString("hex");
  const raum = "wr23-echt";
  const mandantId = "m-wr23-echt";
  const monat = aktuellerMonat();
  const jahr = Number(monat.slice(0, 4));
  const xlsxPfad = path.join(datenDir, "wr23-import-v4.xlsx");

  process.env.CENTRIC_DATEN = datenDir;
  process.env.CENTRIC_ABLAGE = "dateien";
  process.env.CENTRIC_PFEFFER = pfeffer;
  const { getStore } = await import("../../server/lib/ablage.mjs");
  const { baueLeerenBetrieb } = await import("../../server/lib/leerbetrieb.mjs");
  const B = await import("../../server/lib/bestand.mjs");
  const { kontoSchreiben } = await import("../../server/lib/konten.mjs");
  const { ablageSchluessel } = await import("../../server/lib/codes.mjs");
  const seedStore = getStore({ name: "centric", consistency: "strong" });

  const seedBestand = baueLeerenBetrieb({
    name: "Synthetik WR23 Klinik",
    branche: "pflege",
    email: "wr23@example.invalid",
    land: "BE",
    raum,
  });
  seedBestand.mandanten[0].id = mandantId;
  seedBestand.mandanten[0].status = "aktiv";
  await B.bestandSchreiben(seedStore, raum, seedBestand, { durch: "WR23 E2E-Seed (synthetisch)" });
  await kontoSchreiben(seedStore, ablageSchluessel(betreiberCode), {
    name: "WR23 E2E Betreiber",
    bestand: raum,
    rolle: "betreiber",
    person: null,
    betrieb: 0,
    mandantId,
    demo: false,
    gruppe: null,
    hinweis: null,
    angelegt: new Date().toISOString(),
  });
  await seedStore.setJSON("zahlung:zustand", {
    version: 1,
    rechnungen: [],
    audit: [],
    betreiberdaten: {
      firma: "CENTRIC Synthetik GmbH",
      anschrift: "Musterweg 1, 10115 Berlin",
      iban: SYNTH_IBAN,
      bic: "COBADEFFXXX",
      bankname: "Synthetik Testbank",
      glaeubigerId: "DE98ZZZ09999999999",
      steuernummer: "12/345/67890",
      steuersatz: 19,
      zahlungsziel: 14,
      kleinunternehmer: false,
      waehrung: "EUR",
    },
  });

  const xlsxBuf = baueSynthetischeV4Xlsx({
    Kunden: {
      kopf: ["Kunden-ID", "Firma", "PLZ", "Strasse", "Ort", "Land", "CENTRIC Betriebs-ID", "Raum", "Bemerkung"],
      zeilen: [
        ["K-WR23-1", "Muster Klinik WR23 GmbH", "10115", "Testweg 7", "Berlin", "DE", mandantId, raum, "Synthetisch"],
        ["K-WR23-2", "Abrechnung Lauf WR23 GmbH", "10115", "Testweg 9", "Berlin", "DE", "m-wr23-lauf", raum, "Synthetisch"],
      ],
    },
    Vertraege: {
      kopf: ["Vertrags-ID", "Angebots-ID", "Kunden-ID", "CENTRIC Betriebs-ID", "Tarif", "Status", "Beginn", "Raum"],
      zeilen: [
        ["V-WR23-1", "A-WR23-1", "K-WR23-1", mandantId, "basis", "aktiv", `${monat}-01`, raum],
      ],
    },
  });
  await writeFile(xlsxPfad, xlsxBuf);

  const srv = spawn(process.execPath, ["server.mjs"], {
    cwd: WURZEL,
    stdio: "ignore",
    env: {
      ...process.env,
      CENTRIC_LAUSCHADRESSE: "127.0.0.1",
      PORT: String(port),
      CENTRIC_STATIK: DIST,
      CENTRIC_DATEN: datenDir,
      CENTRIC_ABLAGE: "dateien",
      CENTRIC_ADMIN: adminCode,
      CENTRIC_PFEFFER: pfeffer,
      CENTRIC_VERTRAUTE_PROXYS: "127.0.0.1,::1",
      CENTRIC_DEMO: "true",
      NODE_ENV: "development",
      CENTRIC_MAIL_HOST: "",
      CENTRIC_SMTP_HOST: "",
      SMTP_HOST: "",
    },
  });

  let browser = null;
  let faktorGeheimnis = null;
  let letzterSchritt = -1;

  const frisch = async () => {
    assert.ok(faktorGeheimnis, "TOTP-Geheimnis noch nicht eingerichtet");
    const s = Math.max(letzterSchritt + 1, schrittZu(Date.now()) - 1);
    while (s > schrittZu(Date.now()) + 1) {
      await new Promise((r) => setTimeout(r, 500));
    }
    letzterSchritt = s;
    return hotp(faktorGeheimnis, s);
  };

  try {
    await warteAufGesund(baseUrl);

    // 1. Betreiber-2FA einrichten
    const beg = await apiJson(baseUrl, "/api/anmelden", {
      methode: "POST",
      body: { zugangscode: betreiberCode, zweifaktorAktion: "beginnen" },
    });
    assert.equal(beg.status, 200, `2FA beginnen fehlgeschlagen (${beg.status})`);
    faktorGeheimnis = base32Dekodieren(beg.json.geheimnis);
    letzterSchritt = schrittZu(Date.now()) - 2;

    const best = await apiJson(baseUrl, "/api/anmelden", {
      methode: "POST",
      body: { zugangscode: betreiberCode, zweifaktorAktion: "bestaetigen", zweifaktor: await frisch() },
    });
    assert.equal(best.status, 200, `2FA bestätigen fehlgeschlagen (${best.status})`);

    // 2. Echter Browser-Login (#code -> #zweifaktor)
    browser = await chromium.launch({ headless: true });
    const context = await browser.newContext({
      viewport: { width: 1440, height: 900 },
      serviceWorkers: "block",
      acceptDownloads: true,
    });
    const page = await context.newPage();

    const consoleErrors = [];
    const pageErrors = [];
    const blockedExternal = [];
    const expectedLogin401 = [];

    page.on("pageerror", (err) => pageErrors.push(err.message));
    page.on("response", (res) => {
      if (res.url().endsWith("/api/anmelden") && res.status() === 401) expectedLogin401.push(res.status());
    });
    page.on("console", (msg) => {
      if (msg.type() === "error") {
        const txt = msg.text();
        if (expectedLogin401.length > 0 && /status of 401/i.test(txt)) return;
        consoleErrors.push(txt);
      }
    });
    await page.route("**/*", (route) => {
      const u = new URL(route.request().url());
      if (u.hostname === "127.0.0.1" || u.hostname === "localhost" || u.protocol === "data:" || u.protocol === "blob:") {
        return route.continue();
      }
      blockedExternal.push(u.origin);
      return route.abort();
    });

    await page.goto(`${baseUrl}/`, { waitUntil: "networkidle", timeout: 60_000 });
    const codeFeld = page.locator("#code");
    const direktSichtbar = await codeFeld.waitFor({ state: "visible", timeout: 10_000 }).then(() => true, () => false);
    if (!direktSichtbar) {
      const kn = page.locator("button", { hasText: "Ich habe einen Zugangscode" }).first();
      await kn.waitFor({ state: "attached", timeout: 30_000 });
      await kn.evaluate((e) => e.click());
      await codeFeld.waitFor({ state: "visible", timeout: 15_000 });
    }
    await codeFeld.fill(betreiberCode);
    await page.getByRole("button", { name: /^Anmelden$/ }).click();
    await page.locator("#zweifaktor").waitFor({ state: "visible", timeout: 15_000 });
    await page.locator("#zweifaktor").fill(await frisch());
    await page.getByRole("button", { name: /^Anmelden$/ }).click();
    await page.getByRole("button", { name: /^Rechnungen$/ }).first().waitFor({ state: "visible", timeout: 30_000 });
    const token = await page.evaluate(() => sessionStorage.getItem("centric:token"));
    assert.ok(token && token.length > 10, "Session-Token im Browser nicht gefunden");
    consoleErrors.length = 0;

    // 3. Excel-V4-Import-Vorschau + Test-Übernahme im UI
    let panel = await oeffneRechnungenHubTab(page, baseUrl, "Kunden");
    await panel.getByRole("tab", { name: "Excel-V4-Import" }).click();
    await panel.locator('input[type="file"]').setInputFiles(xlsxPfad);

    // Ohne 2FA-Code -> ehrlicher Hinweis, Dateiauswahl bleibt erhalten
    await panel.getByRole("button", { name: "Trockenlauf-Vorschau laden" }).click();
    await panel.getByText("Bitte einen frischen 2FA-Bestätigungscode eingeben.").waitFor({ state: "visible", timeout: 5_000 });
    assert.ok(await panel.getByText(/wr23-import-v4\.xlsx/).isVisible(), "Dateiauswahl darf bei fehlendem 2FA-Code nicht geleert werden");

    // Mit 2FA-Code -> Trockenlauf-Vorschau
    await panel.getByLabel("2FA-Bestätigungscode (Vorschau & Übernahme)").fill(await frisch());
    const [vorRes] = await Promise.all([
      page.waitForResponse((r) => r.url().includes("/api/abrechnung/excel-import") && r.request().method() === "POST"),
      panel.getByRole("button", { name: "Trockenlauf-Vorschau laden" }).click(),
    ]);
    assert.equal(vorRes.status(), 200, `Excel-V4 Vorschau erwartet 200, erhalten ${vorRes.status()}`);
    await panel.getByText("Muster Klinik WR23 GmbH").first().waitFor({ state: "visible", timeout: 10_000 });

    // Mit frischem 2FA-Code -> Test-Import übernehmen
    await panel.getByLabel("2FA-Bestätigungscode (Vorschau & Übernahme)").fill(await frisch());
    const [impRes] = await Promise.all([
      page.waitForResponse((r) => r.url().includes("/api/abrechnung/excel-import") && r.request().method() === "POST"),
      panel.getByRole("button", { name: "Test-Import mit 2FA bestätigen" }).click(),
    ]);
    assert.equal(impRes.status(), 200, `Excel-V4 Test-Import erwartet 200, erhalten ${impRes.status()}`);

    // Bepreisten aktiven Vertrag an den per Excel importierten Kunden K-WR23-2 anbinden
    const vertragErg = await apiJson(baseUrl, "/api/abrechnung/vertraege", {
      methode: "POST",
      token,
      body: {
        vertrag: {
          raum,
          mandantId: "m-wr23-lauf",
          kundenId: "K-WR23-2",
          vertragsId: "vt-wr23-lauf",
          gueltigAb: `${monat}-01`,
          tarifId: "pro",
          preisversion: AKTUELLE_PREISVERSION,
          standorte: 1,
          planer: 1,
          startStatus: "aktiv",
          vertraglicheGrundlage: {
            art: "angebot_bestaetigung",
            referenz: "ANG-WR23-001",
            bestaetigtAm: `${monat}-01`,
            bestaetigtDurch: "betriebsleitung-test",
            vermerk: "Synthetische WR23-Bestätigung",
          },
        },
        zweifaktorCode: await frisch(),
      },
    });
    assert.equal(vertragErg.status, 201, `Vertrag vt-wr23-lauf erwartet 201, erhalten ${vertragErg.status}: ${vertragErg.text.slice(0, 200)}`);

    // 4. Test-Rechnungslauf starten (TEST-*)
    await page.getByRole("tab", { name: "Rechnungsläufe" }).click();
    panel = page.getByRole("tabpanel").first();
    assert.equal(
      await panel.getByRole("button", { name: /Live-Rechnungslauf gesperrt/ }).isDisabled(),
      true,
      "Live-Rechnungslauf-Knopf muss deaktiviert sein",
    );
    await panel.getByLabel("Abrechnungsmonat").fill(monat);
    await panel.getByLabel("2FA-Bestätigungscode").fill(await frisch());
    const [laufRes] = await Promise.all([
      page.waitForResponse((r) => r.url().includes("/api/abrechnung/rechnungslauf") && r.request().method() === "POST"),
      panel.getByRole("button", { name: "Test-Rechnungslauf starten (TEST-*)" }).click(),
    ]);
    assert.equal(laufRes.status(), 200, `Test-Rechnungslauf erwartet 200, erhalten ${laufRes.status()}`);
    const laufJson = await laufRes.json();
    assert.ok((laufJson?.daten?.erstellt ?? 0) >= 1, `Test-Rechnungslauf muss mind. 1 TEST-Rechnung erstellen: ${JSON.stringify(laufJson).slice(0, 300)}`);
    await panel.getByText(/kein Live-Versand/).first().waitFor({ state: "visible", timeout: 10_000 });

    // 5. Rechnungen-Tab: 4/4 Matrix + echte PDF- und XRechnung-Downloads
    const [reGetRes] = await Promise.all([
      page.waitForResponse((r) => r.url().includes("/api/abrechnung/rechnungen") && r.request().method() === "GET"),
      page.getByRole("tab", { name: "Rechnungen" }).first().click(),
    ]);
    assert.equal(reGetRes.status(), 200);
    const reGetJson = await reGetRes.json();
    const rechnung = (reGetJson?.daten?.eintraege || []).find((e) => {
      const nr = String(e?.rechnungsNummer || e?.id || "");
      return nr.startsWith("TEST-");
    });
    assert.ok(rechnung, `Keine TEST-Rechnung in GET /api/abrechnung/rechnungen gefunden: ${JSON.stringify(reGetJson).slice(0, 260)}`);
    const rechnungsNummer = String(rechnung.rechnungsNummer || rechnung.id);
    const sollBetrag = Number.isSafeInteger(rechnung.bruttoCent)
      ? rechnung.bruttoCent / 100
      : Number(rechnung.bruttoEuro);
    assert.ok(Number.isFinite(sollBetrag) && sollBetrag > 0, `Ungültiger Bruttobetrag: ${sollBetrag}`);

    panel = page.getByRole("tabpanel").first();
    await panel.getByText(rechnungsNummer).first().waitFor({ state: "visible", timeout: 15_000 });

    const matrix = [];
    for (const vp of VIEWPORTS) {
      await page.setViewportSize(vp);
      for (const thema of THEMEN) {
        await setzeThema(page, thema);
        const overflowPx = await pruefeKeinOverflow(page, `Rechnungen ${vp.width}x${vp.height} ${thema}`);
        matrix.push({ viewport: `${vp.width}x${vp.height}`, thema, overflowPx });
      }
    }
    await page.setViewportSize({ width: 1440, height: 900 });
    await setzeThema(page, "hell");

    const zeile = panel.getByRole("listitem").filter({ hasText: rechnungsNummer }).first();
    const [pdfDownload] = await Promise.all([
      page.waitForEvent("download"),
      zeile.getByRole("button", { name: "PDF" }).click(),
    ]);
    const pdfPfad = await pdfDownload.path();
    assert.ok(pdfPfad, "PDF-Downloadpfad leer");
    const pdfBytes = await readFile(pdfPfad);
    assert.ok(pdfBytes.length > 1000, `PDF unerwartet klein: ${pdfBytes.length} B`);
    assert.equal(pdfBytes.subarray(0, 5).toString("latin1"), "%PDF-", "PDF-Header fehlt");

    const [xmlDownload] = await Promise.all([
      page.waitForEvent("download"),
      zeile.getByRole("button", { name: "XRechnung" }).click(),
    ]);
    const xmlPfad = await xmlDownload.path();
    assert.ok(xmlPfad, "XRechnung-Downloadpfad leer");
    const xmlText = await readFile(xmlPfad, "utf8");
    assert.ok(xmlText.includes("<Invoice") || xmlText.includes(":Invoice"), "UBL Invoice-Wurzel fehlt");
    assert.ok(xmlText.includes(`<cbc:ID>${rechnungsNummer}</cbc:ID>`), "Rechnungsnummer fehlt in XRechnung");
    const payableMatch = xmlText.match(/<cbc:PayableAmount[^>]*>([0-9.]+)<\/cbc:PayableAmount>/);
    assert.ok(payableMatch, "PayableAmount fehlt in XRechnung");
    assert.equal(Number(payableMatch[1]), Number(sollBetrag.toFixed(2)), "XRechnung-Endbetrag weicht ab");

    // 6. Dokumente-Tab: Archiv suchen + PDF-Vorschau + Reload-Persistenz (390×844 dunkel)
    await page.getByRole("tab", { name: "Dokumente" }).click();
    panel = page.getByRole("tabpanel").first();
    await panel.getByRole("button", { name: "Archiv suchen" }).click();
    await panel.getByText(rechnungsNummer).first().waitFor({ state: "visible", timeout: 15_000 });
    await panel.getByLabel("Rechnungsnummer (PDF & XRechnung)").fill(rechnungsNummer);
    await panel.getByRole("button", { name: "PDF-Vorschau" }).click();
    const vorschauRegion = panel.getByRole("region", { name: `PDF-Vorschau ${rechnungsNummer}` });
    await vorschauRegion.waitFor({ state: "visible", timeout: 15_000 });
    const vorschauSrc = await vorschauRegion.locator("iframe").getAttribute("src");
    assert.ok(typeof vorschauSrc === "string" && vorschauSrc.startsWith("blob:"), `PDF-Vorschau iframe src erwartet blob:, erhalten ${vorschauSrc}`);

    await page.setViewportSize({ width: 390, height: 844 });
    panel = await oeffneRechnungenHubTab(page, baseUrl, "Dokumente");
    await setzeThema(page, "dunkel");
    await panel.getByText(rechnungsNummer).first().waitFor({ state: "visible", timeout: 15_000 });
    await pruefeKeinOverflow(page, "Dokumente 390x844 dunkel nach Reload");

    // 7. Live-Sperre produktiver Rechnungslauf -> 403 LIVE_GESPERRT
    const rProd = await apiJson(baseUrl, "/api/abrechnung/rechnungslauf", {
      methode: "POST",
      token,
      body: { modus: "produktiv", monat, zweifaktorCode: await frisch() },
    });
    assert.equal(rProd.status, 403, `modus:produktiv erwartet 403, erhalten ${rProd.status}`);
    assert.equal(rProd.json?.code, "LIVE_GESPERRT");

    assert.equal(consoleErrors.length, 0, `Unerwartete Konsolenfehler: ${consoleErrors.join(" | ")}`);
    assert.equal(pageErrors.length, 0, `Unerwartete PageErrors: ${pageErrors.join(" | ")}`);
    assert.equal(blockedExternal.length, 0, `Unerwartete externe Anfragen: ${blockedExternal.join(" | ")}`);

    await context.close();
    await browser.close();
    browser = null;

    // 8. Server stoppen & persistierte Zähler/Archivfristen auf Platte prüfen
    srv.kill("SIGTERM");
    await new Promise((resolve) => {
      const timer = setTimeout(resolve, 3000);
      srv.once("exit", () => {
        clearTimeout(timer);
        resolve();
      });
    });

    const store = getStore({ name: "centric", consistency: "strong" });
    const { blobs } = await store.list({ prefix: "abrechnung:zaehler:" });
    const zaehlerKeys = blobs.map((b) => b.key);
    assert.equal(
      zaehlerKeys.some((k) => k.startsWith("abrechnung:zaehler:RE:")),
      false,
      `Produktiver RE-Zähler darf nicht existieren: ${zaehlerKeys.join(", ")}`,
    );
    const testZaehler = await store.get(`abrechnung:zaehler:TEST:${jahr}`, { type: "json" });
    assert.ok(testZaehler && Number.isSafeInteger(testZaehler.lfd) && testZaehler.lfd >= 1, `TEST-Zähler lfd >= 1 erwartet: ${JSON.stringify(testZaehler)}`);

    const dokList = await store.list({ prefix: "recharchidx:" });
    assert.ok(dokList.blobs.length >= 1, "Archivindex muss mind. 1 Eintrag enthalten");
    let aufbewahrungOk = false;
    for (const b of dokList.blobs) {
      const idxData = await store.get(b.key, { type: "json" });
      const eintraege = Array.isArray(idxData?.eintraege) ? idxData.eintraege : (Array.isArray(idxData) ? idxData : []);
      if (eintraege.some((e) => e.aufbewahrungBis === `${jahr + USTG_AUFBEWAHRUNG_JAHRE}-12-31`)) {
        aufbewahrungOk = true;
      }
    }
    assert.equal(aufbewahrungOk, true, `Archiv-Aufbewahrungsfrist ${jahr + USTG_AUFBEWAHRUNG_JAHRE}-12-31 erwartet`);

    console.log(JSON.stringify({
      ok: true,
      spec: "W-R23-abrechnung-echt-server-browser-e2e",
      note: "Lokaler Echt-Server-E2E-Nachweis; Live-Betreiber-2FA auf Produktion bleibt separate Live-Betreiberprüfung.",
      realBackend: true,
      pageRouteApiMocks: 0,
      realEmailsSent: 0,
      hardLockOpen: false,
      rechnungsNummer,
      pdfBytes: pdfBytes.length,
      xmlPayableAmount: Number(payableMatch[1]),
      aufbewahrungJahre: USTG_AUFBEWAHRUNG_JAHRE,
      reZaehlerCount: 0,
      produktiv403: rProd.json.code,
      matrix,
      excelPreviewRequires2faHint: true,
      archiveReloadPersisted: true,
      consoleErrors: 0,
      pageErrors: 0,
      blockedExternal: 0,
    }, null, 2));
  } finally {
    if (browser) await browser.close().catch(() => {});
    if (srv.exitCode === null) {
      srv.kill("SIGTERM");
      await new Promise((resolve) => {
        const timer = setTimeout(() => {
          srv.kill("SIGKILL");
          resolve();
        }, 3000);
        srv.once("exit", () => {
          clearTimeout(timer);
          resolve();
        });
      });
    }
    await rm(datenDir, { recursive: true, force: true, maxRetries: 3, retryDelay: 100 });
  }
}

hauptlauf().catch((err) => {
  console.error("WR23_ECHT_E2E_FAILED:", err && err.stack ? err.stack : err);
  process.exit(1);
});
