/* global document, sessionStorage */
/* ==========================================================================
   W-R16 — Echter lokaler Server + Playwright Chromium E2E-Nachweis (Mahnwesen)

   Ersetzt den früheren page.route-Mock-Beleg durch einen vollständigen Lauf
   gegen den echten lokalen server.mjs (127.0.0.1, Wegwerfdaten, CENTRIC_ABLAGE
   = dateien, kein SMTP/Live-Versand, AUTO_MAHNUNG_LIVE_FREIGEGEBEN=false).
   `page.route` blockiert ausschließlich externe Hosts außerhalb von 127.0.0.1.

   Geprüfter End-to-End-Ablauf:
     1. Echte Betreiber-2FA-Einrichtung (RFC 6238 TOTP) + echter UI-Login
        (#code -> #zweifaktor) gegen server.mjs.
     2. Synthetische überfällige TEST-Rechnung über POST /api/abrechnung/rechnungen
        (45 Tage alt, Zahlungsziel 14 Tage -> 31 Tage überfällig).
     3. Echte UI-Navigation Rechnungen -> Tab „Offene Posten“ (echtes GET
        /api/abrechnung/mahnwesen); 0 px Horizontal-Overflow und 0 Konsolen-
        /Seitenfehler in 1440×900 & 390×844 × hell & dunkel.
     4. Mahnstopp über UI setzen (echtes POST + TOTP) -> Pill „Mahnstopp aktiv“,
        Begründung sichtbar, „Mahnentwurf anlegen“ deaktiviert.
     5. Harter Reload + erneutes Öffnen von „Offene Posten“ -> Persistenz auf
        Platte bestätigt (auch in 390×844 dunkel).
     6. Direct-API-Check bei aktivem Mahnstopp -> 409 MAHNUNG_GESTOPPT.
     7. Mahnstopp über UI aufheben -> Reload bestätigt Persistenz.
     8. Mahnentwurf über UI anlegen (ohne Versand) -> Erfolgsmeldung.
     9. Direct-API-Checks fail-closed:
          - aktion: "pruefen" -> 403 AUTO_MAHNUNG_GESPERRT
          - aktion: "versenden" -> 403 LIVE_GESPERRT
          - aktion: "entwurf", modus: "produktiv" -> 403 LIVE_GESPERRT
    10. Plattenprüfung nach Server-Stopp: mahnverlauf === [], mahnstopp === false,
        Historie enthält mahnstopp_gesetzt, mahnstopp_aufgehoben und
        mahnentwurf_erstellt (versendet: false, liveFreigegeben: false).

   Aufruf (lokal, kein CI-Vitest-Shard, da Chromium nötig):
     npx vite build && node pruefungen/browser/wr16-mahnwesen-echt.mjs
   Optional: WR16_DIST=<Ordner mit gebautem Frontend>  PORT=<freier Port>
   ========================================================================== */

import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { randomBytes } from "node:crypto";
import { mkdtemp, rm, access } from "node:fs/promises";
import net from "node:net";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "@playwright/test";
import { hotp, base32Dekodieren, schrittZu } from "../../server/lib/zweifaktor.mjs";
import { ABRECHNUNG_ZUSTAND_KEY } from "../../server/lib/bank/bank-abgleich.mjs";

const WURZEL = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
const DIST = path.resolve(WURZEL, process.env.WR16_DIST || "dist");

const VIEWPORTS = [
  { width: 1440, height: 900 },
  { width: 390, height: 844 },
];
const THEMEN = ["hell", "dunkel"];

function isoTagVor(tage) {
  const d = new Date(Date.now() - tage * 86_400_000);
  const j = d.getUTCFullYear();
  const m = String(d.getUTCMonth() + 1).padStart(2, "0");
  const t = String(d.getUTCDate()).padStart(2, "0");
  return `${j}-${m}-${t}`;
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
  const headers = {
    origin: baseUrl,
  };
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

async function oeffneOffenePosten(page, baseUrl) {
  await page.goto(`${baseUrl}/`, { waitUntil: "networkidle", timeout: 60_000 });
  const navRechnungen = page.getByRole("button", { name: /^Rechnungen$/ }).first();
  const navSichtbar = await navRechnungen.isVisible().catch(() => false);
  if (!navSichtbar) {
    const menueBtn = page.getByRole("button", { name: /Menü|Navigation/i }).first();
    if (await menueBtn.isVisible().catch(() => false)) {
      await menueBtn.click();
    }
  }
  await navRechnungen.waitFor({ state: "visible", timeout: 30_000 });
  await navRechnungen.click();

  const tabOp = page.getByRole("tab", { name: "Offene Posten" });
  await tabOp.waitFor({ state: "visible", timeout: 30_000 });
  const [mahnRes] = await Promise.all([
    page.waitForResponse((r) => r.url().includes("/api/abrechnung/mahnwesen") && r.request().method() === "GET"),
    tabOp.click(),
  ]);
  assert.equal(mahnRes.status(), 200, `GET /api/abrechnung/mahnwesen erwartet 200, erhalten ${mahnRes.status()}`);
}

async function setzeThema(page, thema) {
  await page.evaluate((t) => {
    document.documentElement.setAttribute("data-thema", t);
    document.documentElement.setAttribute("data-v4-thema", t);
  }, thema);
  await page.waitForTimeout(80);
}

async function pruefeKeinOverflow(page, kontextLabel) {
  const overflowPx = await page.evaluate(() => Math.max(0, document.documentElement.scrollWidth - document.documentElement.clientWidth));
  assert.equal(overflowPx, 0, `${kontextLabel}: horizontaler Overflow ${overflowPx} px`);
  return overflowPx;
}

async function hauptlauf() {
  await access(path.join(DIST, "index.html"));

  const port = Number(process.env.PORT || 0) || (await freienPortSuchen());
  const baseUrl = `http://127.0.0.1:${port}`;
  const datenDir = await mkdtemp(path.join(tmpdir(), "centric-wr16-echt-"));
  const adminCode = `WR16-ADM-${randomBytes(8).toString("hex")}`;
  const betreiberCode = `WR16-BT-${randomBytes(8).toString("hex").toUpperCase()}`;
  const pfeffer = randomBytes(24).toString("hex");
  const raum = "wr16-echt";
  const mandantId = "m-wr16-echt";

  // Synthetischen leeren Raum + Betreiber-Zugangscode vor Serverstart in der Wegwerfablage anlegen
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
    name: "Synthetik WR16 Klinik",
    branche: "pflege",
    email: "wr16@example.invalid",
    land: "BE",
    raum,
  });
  seedBestand.mandanten[0].id = mandantId;
  seedBestand.mandanten[0].status = "aktiv";
  await B.bestandSchreiben(seedStore, raum, seedBestand, { durch: "WR16 E2E-Seed (synthetisch)" });
  await kontoSchreiben(seedStore, ablageSchluessel(betreiberCode), {
    name: "WR16 E2E Betreiber",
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

    // 1. Echte Betreiber-2FA einrichten
    const beg = await apiJson(baseUrl, "/api/anmelden", {
      methode: "POST",
      body: { zugangscode: betreiberCode, zweifaktorAktion: "beginnen" },
    });
    assert.equal(beg.status, 200, `2FA beginnen fehlgeschlagen (${beg.status}): ${beg.text.slice(0, 160)}`);
    assert.ok(beg.json && typeof beg.json.geheimnis === "string", "2FA Geheimnis fehlt");
    faktorGeheimnis = base32Dekodieren(beg.json.geheimnis);
    letzterSchritt = schrittZu(Date.now()) - 2;

    const best = await apiJson(baseUrl, "/api/anmelden", {
      methode: "POST",
      body: { zugangscode: betreiberCode, zweifaktorAktion: "bestaetigen", zweifaktor: await frisch() },
    });
    assert.equal(best.status, 200, `2FA bestätigen fehlgeschlagen (${best.status}): ${best.text.slice(0, 160)}`);

    // 2. Echter Browser-Login (#code -> #zweifaktor)
    browser = await chromium.launch({ headless: true });
    const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, serviceWorkers: "block" });
    const page = await context.newPage();

    const consoleErrors = [];
    const pageErrors = [];
    const blockedExternal = [];
    const expectedLogin401 = [];

    page.on("pageerror", (err) => pageErrors.push(err.message));
    page.on("response", (res) => {
      if (res.url().endsWith("/api/anmelden") && res.status() === 401) {
        expectedLogin401.push(res.status());
      }
    });
    page.on("console", (msg) => {
      if (msg.type() === "error") {
        const txt = msg.text();
        // Browser protokolliert die erwartete erste 401-2FA-Challenge beim Login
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
    const faktorFeld = page.locator("#zweifaktor");
    await faktorFeld.waitFor({ state: "visible", timeout: 15_000 });
    await faktorFeld.fill(await frisch());
    await page.getByRole("button", { name: /^Anmelden$/ }).click();

    await page.getByRole("button", { name: /^Rechnungen$/ }).first().waitFor({ state: "visible", timeout: 30_000 });
    const token = await page.evaluate(() => sessionStorage.getItem("centric:token"));
    assert.ok(token && token.length > 10, "Session-Token im Browser nicht gefunden");
    consoleErrors.length = 0;

    // 3. Überfällige synthetische TEST-Rechnung über echte API anlegen (45 Tage alt, Ziel 14 Tage)
    const ausstellungsDatum = isoTagVor(45);
    const abrechnungsMonat = ausstellungsDatum.slice(0, 7);
    const reErg = await apiJson(baseUrl, "/api/abrechnung/rechnungen", {
      methode: "POST",
      token,
      body: {
        art: "einmalig",
        modus: "test",
        mandantId: "m-wr16-echt",
        vertragId: "vt-wr16-echt",
        abrechnungsMonat,
        ausstellungsDatum,
        zahlungszielTage: 14,
        ustSatz: 19,
        betreiber: {
          firma: "CENTRIC Test GmbH",
          anschrift: "Musterweg 1, 10115 Berlin",
        },
        positionen: [{ text: "Synthetischer WR16 Testposten", mengeZahl: 1, einzelCent: 10000 }],
        zweifaktorCode: await frisch(),
      },
    });
    assert.equal(reErg.status, 201, `TEST-Rechnung anlegen fehlgeschlagen (${reErg.status}): ${reErg.text.slice(0, 200)}`);
    const rechnungsNummer = reErg.json?.daten?.rechnung?.nummer;
    assert.ok(typeof rechnungsNummer === "string" && rechnungsNummer.startsWith("TEST-"), `Unerwartete Rechnungsnummer: ${rechnungsNummer}`);

    // 4. Echte UI „Offene Posten“ öffnen & alle 4 Viewport×Thema-Zellen auf 0 px Overflow prüfen
    await oeffneOffenePosten(page, baseUrl);
    const panel = page.getByRole("tabpanel");
    await panel.getByText(rechnungsNummer).first().waitFor({ state: "visible", timeout: 20_000 });
    assert.equal(
      await panel.getByRole("button", { name: "Live-Mahnversand gesperrt" }).isDisabled(),
      true,
      "Live-Mahnversand-Schaltfläche muss deaktiviert bleiben",
    );

    const matrix = [];
    for (const vp of VIEWPORTS) {
      await page.setViewportSize(vp);
      for (const thema of THEMEN) {
        await setzeThema(page, thema);
        const overflowPx = await pruefeKeinOverflow(page, `${vp.width}x${vp.height} ${thema}`);
        matrix.push({ viewport: `${vp.width}x${vp.height}`, thema, overflowPx });
      }
    }

    await page.setViewportSize({ width: 1440, height: 900 });
    await setzeThema(page, "hell");

    const grundInput = panel.getByLabel(`Begründung Mahnstopp (${rechnungsNummer})`);
    const faktorInput = panel.getByLabel("2FA-Code (Mahnstopp & Entwurf)");

    // 5. Mahnstopp über echte UI setzen -> Reload-Persistenz (Desktop hell + Mobil dunkel)
    await faktorInput.fill(await frisch());
    await grundInput.fill("Kundenrückfrage offen (E2E)");
    const [stoppRes] = await Promise.all([
      page.waitForResponse((r) => r.url().includes("/api/abrechnung/mahnwesen") && r.request().method() === "POST"),
      panel.getByRole("button", { name: "Mahnstopp setzen" }).click(),
    ]);
    assert.equal(stoppRes.status(), 200, `POST mahnstopp erwartet 200, erhalten ${stoppRes.status()}`);
    await panel.getByText("Mahnstopp aktiv").first().waitFor({ state: "visible", timeout: 10_000 });
    await panel.getByText("Mahnstopp-Grund: Kundenrückfrage offen (E2E)").first().waitFor({ state: "visible", timeout: 10_000 });
    assert.equal(await panel.getByRole("button", { name: "Mahnentwurf anlegen" }).isDisabled(), true);

    await page.setViewportSize({ width: 390, height: 844 });
    await oeffneOffenePosten(page, baseUrl);
    await setzeThema(page, "dunkel");
    await panel.getByText("Mahnstopp aktiv").first().waitFor({ state: "visible", timeout: 15_000 });
    await panel.getByText("Mahnstopp-Grund: Kundenrückfrage offen (E2E)").first().waitFor({ state: "visible", timeout: 10_000 });
    assert.equal(await panel.getByRole("button", { name: "Mahnentwurf anlegen" }).isDisabled(), true);
    assert.equal(await panel.getByRole("button", { name: "Mahnstopp aufheben" }).isEnabled(), true);
    await pruefeKeinOverflow(page, "390x844 dunkel nach Reload (Mahnstopp)");

    // 6. Direct-API: Mahnentwurf während Mahnstopp -> 409 MAHNUNG_GESTOPPT
    const entwurfGestoppt = await apiJson(baseUrl, "/api/abrechnung/mahnwesen", {
      methode: "POST",
      token,
      body: { aktion: "entwurf", rechnungId: rechnungsNummer, stufe: 1, zweifaktorCode: await frisch() },
    });
    assert.equal(entwurfGestoppt.status, 409, `Erwartet 409, erhalten ${entwurfGestoppt.status}`);
    assert.equal(entwurfGestoppt.json?.code, "MAHNUNG_GESTOPPT");

    // 7. Mahnstopp über UI aufheben + Reload-Persistenz prüfen
    await page.setViewportSize({ width: 1440, height: 900 });
    await setzeThema(page, "hell");
    await panel.getByLabel("2FA-Code (Mahnstopp & Entwurf)").fill(await frisch());
    await panel.getByLabel(`Begründung Mahnstopp (${rechnungsNummer})`).fill("Rückfrage abgeschlossen");
    const [aufhRes] = await Promise.all([
      page.waitForResponse((r) => r.url().includes("/api/abrechnung/mahnwesen") && r.request().method() === "POST"),
      panel.getByRole("button", { name: "Mahnstopp aufheben" }).click(),
    ]);
    assert.equal(aufhRes.status(), 200, `POST mahnstopp_aufheben erwartet 200, erhalten ${aufhRes.status()}`);
    await panel
      .getByText(`Mahnstopp für Rechnung ${rechnungsNummer} aufgehoben.`)
      .waitFor({ state: "visible", timeout: 10_000 });
    assert.equal(await panel.getByText("Mahnstopp aktiv").count(), 0);
    await oeffneOffenePosten(page, baseUrl);
    await panel.getByText(rechnungsNummer).first().waitFor({ state: "visible", timeout: 15_000 });
    assert.equal(await panel.getByText("Mahnstopp aktiv").count(), 0);
    assert.equal(await panel.getByRole("button", { name: "Mahnentwurf anlegen" }).isEnabled(), true);

    // 8. Mahnentwurf über UI anlegen (ohne Versand)
    await panel.getByLabel("2FA-Code (Mahnstopp & Entwurf)").fill(await frisch());
    const [entwRes] = await Promise.all([
      page.waitForResponse((r) => r.url().includes("/api/abrechnung/mahnwesen") && r.request().method() === "POST"),
      panel.getByRole("button", { name: "Mahnentwurf anlegen" }).click(),
    ]);
    assert.equal(entwRes.status(), 200, `POST entwurf erwartet 200, erhalten ${entwRes.status()}`);
    const entwJson = await entwRes.json();
    assert.equal(entwJson?.daten?.versendet, false);
    assert.equal(entwJson?.daten?.liveFreigegeben, false);
    await panel
      .getByText(`Mahnentwurf für Rechnung ${rechnungsNummer} angelegt (kein Versand; Live-Mahnversand bleibt gesperrt).`)
      .waitFor({ state: "visible", timeout: 10_000 });

    // 9. Fail-closed Live-Sperren über echte HTTP-API prüfen
    const rPruefen = await apiJson(baseUrl, "/api/abrechnung/mahnwesen", {
      methode: "POST",
      token,
      body: { aktion: "pruefen", rechnungId: rechnungsNummer, stufe: 1, zweifaktorCode: await frisch() },
    });
    assert.equal(rPruefen.status, 403, `aktion:pruefen erwartet 403, erhalten ${rPruefen.status}`);
    assert.equal(rPruefen.json?.code, "AUTO_MAHNUNG_GESPERRT");

    const rVersenden = await apiJson(baseUrl, "/api/abrechnung/mahnwesen", {
      methode: "POST",
      token,
      body: { aktion: "versenden", rechnungId: rechnungsNummer, zweifaktorCode: await frisch() },
    });
    assert.equal(rVersenden.status, 403, `aktion:versenden erwartet 403, erhalten ${rVersenden.status}`);
    assert.equal(rVersenden.json?.code, "LIVE_GESPERRT");

    const rProduktiv = await apiJson(baseUrl, "/api/abrechnung/mahnwesen", {
      methode: "POST",
      token,
      body: { aktion: "entwurf", modus: "produktiv", rechnungId: rechnungsNummer, zweifaktorCode: await frisch() },
    });
    assert.equal(rProduktiv.status, 403, `modus:produktiv erwartet 403, erhalten ${rProduktiv.status}`);
    assert.equal(rProduktiv.json?.code, "LIVE_GESPERRT");

    assert.equal(consoleErrors.length, 0, `Unerwartete Browser-Konsolenfehler: ${consoleErrors.join(" | ")}`);
    assert.equal(pageErrors.length, 0, `Unerwartete PageErrors: ${pageErrors.join(" | ")}`);
    assert.equal(blockedExternal.length, 0, `Unerwartete externe Anfragen: ${blockedExternal.join(" | ")}`);

    await context.close();
    await browser.close();
    browser = null;

    // 10. Server stoppen & persistierten Dateizustand prüfen
    srv.kill("SIGTERM");
    await new Promise((resolve) => {
      const timer = setTimeout(resolve, 3000);
      srv.once("exit", () => {
        clearTimeout(timer);
        resolve();
      });
    });

    const store = getStore({ name: "centric", consistency: "strong" });
    const zustand = await store.get(ABRECHNUNG_ZUSTAND_KEY, { type: "json" });
    assert.ok(zustand && Array.isArray(zustand.rechnungen), "Persistierter Abrechnungszustand fehlt");
    assert.equal(zustand.mahnverlauf.length, 0, "mahnverlauf muss leer bleiben (0 Versand)");
    const zielRe = zustand.rechnungen.find((r) => r.rechnungsNummer === rechnungsNummer);
    assert.ok(zielRe, "Rechnung fehlt im persistierten Zustand");
    assert.equal(zielRe.mahnstopp, false, "mahnstopp muss nach Aufhebung false sein");
    assert.ok(zustand.historie.some((e) => e.aktion === "mahnstopp_gesetzt" && e.rechnungId === rechnungsNummer));
    assert.ok(zustand.historie.some((e) => e.aktion === "mahnstopp_aufgehoben" && e.rechnungId === rechnungsNummer));
    assert.ok(
      zustand.historie.some(
        (e) => e.aktion === "mahnentwurf_erstellt" && e.rechnungId === rechnungsNummer && e.versendet === false && e.liveFreigegeben === false,
      ),
    );

    console.log(JSON.stringify({
      ok: true,
      spec: "W-R16-mahnwesen-echt-server-browser-e2e",
      realBackend: true,
      pageRouteApiMocks: 0,
      realEmailsSent: 0,
      hardLockOpen: false,
      rechnungsNummer,
      matrix,
      stoppedDraft409: entwurfGestoppt.json.code,
      pruefen403: rPruefen.json.code,
      versenden403: rVersenden.json.code,
      produktiv403: rProduktiv.json.code,
      mahnstoppReloadPersisted: true,
      mahnstoppLiftReloadPersisted: true,
      entwurfCreatedNoSend: true,
      diskMahnverlaufLength: zustand.mahnverlauf.length,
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
  console.error("WR16_ECHT_E2E_FAILED:", err && err.stack ? err.stack : err);
  process.exit(1);
});
