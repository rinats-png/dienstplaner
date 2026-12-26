/* W15-B: Echte Chromium-Playwright Browser-E2E für:
   1. <AusnahmeGesetzlichAbschluss /> (src/ansichten/monatskorrektur.jsx)
   2. <MonatsKlaerungZugang /> (src/ansichten/lohnausgabe.jsx)
   3. Aktive Schalter: ALTPLAN_VORSCHAU, VORGABEN_PROBELAUF, LEITSTAND_HINWEISE,
      SCHICHTMODELL_PFLEGE, PLAN_NACHTRAG, VERTRETUNG_ART
   4. Alle 12 Branchenmodule im Pilotbetrieb über alle 4 Pakete (sicherheit, pflege,
      klinik, industrie) mit PAKET_FREIGABEN = {} unverändert.

   Aufruf: node e2e/w15-lauf.mjs */
import { test, expect } from "@playwright/test";
import { dialogBestaetigen, exportDATEVDialogErlauben } from "./dialog-helfer.mjs";
import { tourKnopfMitSchreibenKlicken } from "./tour-helfer.mjs";
import { readFileSync } from "node:fs";
import { hotp, base32Dekodieren, schrittZu } from "../server/lib/zweifaktor.mjs";
import { pruefen } from "../src/lib/fachlogik.js";

const META_PFAD = process.env.E2E_W15_META;
const META = META_PFAD ? JSON.parse(readFileSync(META_PFAD, "utf8")) : null;

test.describe.configure({ mode: "serial", timeout: 180_000 });
test.beforeEach(() => {
  test.skip(!META, "Nur über node e2e/w15-lauf.mjs ausführbar (Wegwerf-Server mit W15-Schaltern).");
});

const letzteSchritte = new Map();
async function frischerCode(schluessel) {
  const z = META.zugaenge[schluessel];
  if (!z) throw new Error(`Unbekannter W15-Zugang: ${schluessel}`);
  const b = base32Dekodieren(z.geheimnis);
  const alt = letzteSchritte.get(schluessel) ?? z.letzterSchritt ?? (schrittZu(Date.now()) - 1);
  const s = Math.max(alt + 1, schrittZu(Date.now()));
  while (s > schrittZu(Date.now()) + 1) await new Promise((r) => setTimeout(r, 1000));
  letzteSchritte.set(schluessel, s);
  return hotp(b, s);
}

let ipNr = 1;
async function neueHerkunft(page) {
  ipNr += 1;
  await page.context().setExtraHTTPHeaders({ "x-forwarded-for": `10.150.1.${ipNr}` });
}

async function tourWeg(page) {
  const tour = page.getByRole("dialog", { name: "Geführte Tour" });
  if (await tour.count()) {
    await tourKnopfMitSchreibenKlicken(page, tour.getByRole("button", { name: "Später fortsetzen" }));
    await expect(tour).toBeHidden({ timeout: 5_000 }).catch(() => {});
    await page.waitForLoadState("networkidle", { timeout: 15_000 }).catch(() => {});
  }
}

async function anmelden(page, schluessel) {
  const z = META.zugaenge[schluessel];
  await neueHerkunft(page);
  await page.goto("/", { waitUntil: "load" });
  const codeFeld = page.locator("#code");
  await page.waitForSelector('#code, button:has-text("Ich habe einen Zugangscode")', { timeout: 20_000 });
  if (!(await codeFeld.isVisible().catch(() => false))) {
    await page.getByRole("button", { name: "Ich habe einen Zugangscode" }).click();
  }
  await expect(codeFeld).toBeVisible({ timeout: 20_000 });
  await codeFeld.fill(z.code);
  const r1P = page.waitForResponse((r) => r.url().includes("/api/anmelden"), { timeout: 20_000 });
  await page.getByRole("button", { name: /anmelden/i }).first().click();
  const r1 = await r1P;
  if (z.geheimnis) {
    if (r1.status() !== 401 && r1.status() !== 200) {
      throw new Error(`Anmeldung ${schluessel} Stufe 1 fehlgeschlagen (${r1.status()}): ${await r1.text()}`);
    }
    if (r1.status() === 401) {
      await expect(page.locator("#zweifaktor")).toBeVisible({ timeout: 20_000 });
      await page.locator("#zweifaktor").fill(await frischerCode(schluessel));
      const r2P = page.waitForResponse((r) => r.url().includes("/api/anmelden"), { timeout: 20_000 });
      await page.getByRole("button", { name: /anmelden/i }).first().click();
      const r2 = await r2P;
      if (r2.status() !== 200) {
        throw new Error(`Anmeldung ${schluessel} Stufe 2 fehlgeschlagen (${r2.status()}): ${await r2.text()}`);
      }
    }
  } else if (r1.status() !== 200) {
    throw new Error(`Anmeldung ${schluessel} fehlgeschlagen (${r1.status()}): ${await r1.text()}`);
  }
  await page.waitForSelector(".kopfleiste, .m-tabs, .tc-kopf", { timeout: 30_000 });
  await page.waitForLoadState("networkidle", { timeout: 15_000 }).catch(() => {});
  await tourWeg(page);
}

async function geheZu(page, name) {
  await page.waitForSelector(".m-tabs, .kopfleiste, .tc-kopf", { timeout: 30_000 });
  await tourWeg(page);
  const re = new RegExp(`^\\s*${name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}(?:\\s*\\d+(?:\\s+ungelesen)?)?\\s*$`);
  const kopf = page.getByRole("navigation", { name: "Bereiche" });
  if (await kopf.isVisible().catch(() => false) && !(await page.locator(".seitenleiste .slink:visible").count())) {
    const anzahl = await kopf.getByRole("button").count();
    let gefunden = false;
    for (let i = 0; i < anzahl && !gefunden; i++) {
      await kopf.getByRole("button").nth(i).click();
      const unter = page.getByRole("navigation", { name: /^Ansichten in/ });
      await unter.waitFor({ state: "visible", timeout: 5000 }).catch(() => {});
      const ziel = unter.getByRole("button").filter({ hasText: re });
      if (await ziel.count()) { await ziel.first().click(); gefunden = true; }
    }
    expect(gefunden, `Navigationseintrag ${name} (Kopfzeile)`).toBe(true);
  } else {
    const menue = page.locator(".kopf-menue:visible").first();
    if (await menue.count() && !(await page.locator(".seitenleiste.offen").count())) {
      await menue.click();
      await page.waitForTimeout(250);
    }
    const ziel = page.locator(".seitenleiste .slink").filter({ hasText: re }).first();
    await expect(ziel, `Navigationseintrag ${name}`).toHaveCount(1);
    await ziel.click();
  }
  await page.waitForTimeout(300);
}

async function neuLaden(page) {
  await page.reload({ waitUntil: "load" });
  await page.waitForSelector(".kopfleiste, .m-tabs, .tc-kopf", { timeout: 30_000 });
  await page.waitForLoadState("networkidle", { timeout: 15_000 }).catch(() => {});
  await tourWeg(page);
}

async function tokenVon(page) {
  return page.evaluate(() => {
    try { return sessionStorage.getItem("centric:token") || localStorage.getItem("centric:token"); } catch { return null; }
  });
}

async function serverBestand(page) {
  const token = await tokenVon(page);
  const res = await page.request.get("/api/bestand", { headers: token ? { authorization: `Bearer ${token}` } : {} });
  expect(res.status(), "GET /api/bestand").toBe(200);
  return res.json();
}

async function serverMandant(page, id) {
  const data = await serverBestand(page);
  return (data.bestand.mandanten || []).find((m) => m.id === id) || {};
}

async function warteSpeichern(page, aktion) {
  const resP = page.waitForResponse(
    (r) => (r.url().includes("/api/bestand/teile") && r.request().method() === "POST")
      || (new URL(r.url()).pathname === "/api/bestand" && ["PUT", "PATCH"].includes(r.request().method())),
    { timeout: 25_000 },
  );
  await aktion();
  const res = await resP;
  const txt = res.status() === 200 ? "" : await res.text().catch(() => "");
  expect(res.status(), `Speichern ${res.request().method()} ${res.url()} ${txt.slice(0, 200)}`).toBe(200);
  await page.waitForLoadState("networkidle", { timeout: 10_000 }).catch(() => {});
  return res;
}

async function warteAbschlussApi(page, aktion, erwartet = 200, { trotzPrueffaellen = false } = {}) {
  const istAbschluss = (r) => new URL(r.url()).pathname === "/api/monatsabschluss" && r.request().method() === "POST";
  const resP = page.waitForResponse(istAbschluss, { timeout: 25_000 });
  await aktion();
  let res = await resP;
  let body = await res.json().catch(() => ({}));
  if (trotzPrueffaellen && res.status() !== erwartet && body && body.code === "ABSCHLUSS_PRUEFFAELLE") {
    const resP2 = page.waitForResponse(istAbschluss, { timeout: 25_000 });
    await dialogBestaetigen(page, {
      titel: "Trotz Prüffällen abschließen?",
      knopf: "Trotzdem abschließen",
    });
    res = await resP2;
    body = await res.json().catch(() => ({}));
  }
  expect(res.status(), `POST /api/monatsabschluss: ${JSON.stringify(body).slice(0, 300)}`).toBe(erwartet);
  await page.waitForLoadState("networkidle", { timeout: 10_000 }).catch(() => {});
  return body;
}

async function wechselVormonat(page) {
  await geheZu(page, "Monatsplan");
  await page.getByRole("group", { name: "Zeitraum wechseln" }).getByRole("button", { name: "Zurück" }).first().click();
  await page.waitForTimeout(200);
}

async function tabKlick(page, label) {
  await page.getByRole("radio", { name: label })
    .or(page.getByRole("tab", { name: label }))
    .or(page.getByRole("button", { name: label, exact: true }))
    .first()
    .click();
  await page.waitForTimeout(250);
}

const bereich = (page) => page.getByRole("region", { name: "Branchenmodule", exact: true });
const zeile = (page, name) => bereich(page).getByRole("article", { name, exact: true });
const stand = (page, name) => zeile(page, name).locator("p", { hasText: /^Stand:/ }).locator("strong");
const oberflaeche = (page, titel) => bereich(page).getByRole("region", { name: titel, exact: true });

async function modulEinschalten(page, name, { grundlage = null } = {}) {
  const z = zeile(page, name);
  const knopf = z.getByRole("button", { name: "Einschalten", exact: true });
  if (grundlage) {
    await expect(z).toContainText("mitbestimmungsrelevant (§ 87 Abs. 1 Nr. 6 BetrVG)");
    await expect(knopf, `${name}: ohne Bestätigung gesperrt`).toBeDisabled();
    await z.getByLabel(/Dokumentierte Grundlage/).fill(grundlage);
    await expect(knopf, `${name}: ohne Haken gesperrt`).toBeDisabled();
    await z.getByRole("checkbox", { name: /Voraussetzungen der Mitbestimmung/ }).check();
    await expect(knopf).toBeEnabled();
  }
  await warteSpeichern(page, () => knopf.click());
  await neuLaden(page);
  await geheZu(page, "Betrieb");
  await expect(stand(page, name), `${name} nach Reload an`).toHaveText("an");
}

const SCHALTER_AUS_404 = new Set([
  "/api/registrierung/angebot",
  "/api/einladung/stapel",
  "/api/klaerungsbericht",
  "/api/vertragsunterlagen",
  "/api/selbstbuchung",
]);

function fehlerSammler(page) {
  const fehler = [];
  page.on("pageerror", (e) => fehler.push(`pageerror: ${e.message}`));
  page.on("response", (r) => {
    const p = (() => { try { return new URL(r.url()).pathname; } catch { return ""; } })();
    if (r.status() >= 500) fehler.push(`http ${r.status()}: ${r.request().method()} ${p}`);
    else if (r.status() === 404 && !SCHALTER_AUS_404.has(p) && !p.includes("favicon")) {
      fehler.push(`http 404: ${r.request().method()} ${p}`);
    }
  });
  page.on("console", (msg) => {
    if (msg.type() === "error") {
      const t = msg.text();
      if (!/409|401|404|favicon/i.test(t)) fehler.push(`console.error: ${t}`);
    }
  });
  return fehler;
}

/* ============================================================================
   1 & 2. AusnahmeGesetzlichAbschluss + MonatsKlaerungZugang
   ========================================================================== */
test("1. AusnahmeGesetzlichAbschluss: gesetzliche Korrekturrevision mit einer Leitung abschließen + Protokoll nach Reload", async ({ page }) => {
  const fehler = fehlerSammler(page);
  const pruefeDialoge = exportDATEVDialogErlauben(page); // exportDATEV (stammdaten.js:295) ist noch nativ
  await anmelden(page, "l1");
  const initData = await serverBestand(page);
  expect(initData.lohn?.ausnahmeGesetzlich, "Server meldet ausnahmeGesetzlich").toBe(true);
  expect(initData.lohn?.klaerung, "Server meldet klaerung").toBe(true);

  await wechselVormonat(page);
  await geheZu(page, "Abrechnungsdaten");
  await tabKlick(page, "Stempelbefunde");

  // 1) Vormonat abschließen (Prüffall-Dialog ggf. bestätigen), Lohnausgabe erzeugen (EXPORT_STAND) + Lohnexport Revision 1 bestätigen.
  await warteAbschlussApi(page, () => page.getByRole("button", { name: "Monat abschließen" }).click(), 200, { trotzPrueffaellen: true });
  await tabKlick(page, "Lohnausgabe");
  const csvBtn = page.getByRole("button", { name: /^(Als CSV ausgeben|Zwischenstand als CSV)$/ });
  await expect(csvBtn).toBeVisible({ timeout: 15_000 });
  const dlP = page.waitForEvent("download", { timeout: 15_000 });
  await csvBtn.click();
  await dlP;
  await tabKlick(page, "Stempelbefunde");
  await expect(page.getByRole("button", { name: "Lohnexport bestätigen" })).toBeVisible({ timeout: 15_000 });
  await page.getByRole("button", { name: "Lohnexport bestätigen" }).click();
  const trotzBtn = page.getByRole("button", { name: "Trotz Vormonat bestätigen" });
  if (await trotzBtn.isVisible({ timeout: 2_000 }).catch(() => false)) {
    const kat = page.getByLabel("Kategorie der Begründung");
    const optVal = await kat.locator("option").nth(1).getAttribute("value");
    await kat.selectOption(optVal || "vor-inbetriebnahme");
    await page.getByLabel("Begründung für den Lohnexport trotz Vormonat").fill("W15 Vormonate lagen vor der Inbetriebnahme.");
    await warteAbschlussApi(page, async () => {
      await trotzBtn.click();
      await dialogBestaetigen(page, {
        titel: "Lohnexport bestätigen",
        knopf: "Lohnexport bestätigen",
        text: ["Lohnexport für", "Korrekturprozess"],
      });
    });
  } else {
    await dialogBestaetigen(page, {
      titel: "Lohnexport bestätigen",
      knopf: "Lohnexport bestätigen",
      text: ["Lohnexport für", "Korrekturprozess"],
    });
    // Nach der Bestätigung im Dialog „Lohnexport bestätigen“ wurde POST /api/monatsabschluss ausgelöst.
    await expect(page.getByRole("button", { name: "Korrektur beginnen" })).toBeVisible({ timeout: 20_000 });
  }

  // 2) Gesetzliche Korrekturrevision beginnen.
  await page.getByRole("button", { name: "Korrektur beginnen" }).click();
  await page.getByLabel("Anlass der Korrektur").selectOption("gesetzlich");
  await page.getByLabel("Grund der Korrektur").fill("Gesetzliche Berichtigung laut Bescheid W15");
  await warteAbschlussApi(page, () => page.getByRole("button", { name: "Korrektur beginnen" }).last().click());

  // 3) Fremde Ist-Zeit (a1, nicht l1) lohnrelevant ändern (Nachtstunden 23:00-23:55), sodass differenz.n > 0 entsteht.
  const token = await tokenVon(page);
  const korr = await page.request.post("/api/stempel-korrektur", {
    headers: { authorization: `Bearer ${token}`, origin: META.basis },
    data: {
      personId: "a1",
      datum: META.vormonatTag,
      start: "16:00",
      ende: "23:55",
      grund: "W15 gesetzliche Nachberechnung Nachtstunden",
    },
  });
  expect(korr.status(), `POST /api/stempel-korrektur: ${await korr.text()}`).toBe(200);

  await neuLaden(page);
  await wechselVormonat(page);
  await geheZu(page, "Abrechnungsdaten");
  await tabKlick(page, "Stempelbefunde");

  // 4) AusnahmeGesetzlichAbschluss bedienen: Pflichtbegründung prüfen (< 20 gesperrt, 20-500 gültig).
  const box = page.locator('[data-vermerk="ausnahme-gesetzlich"]');
  await expect(box).toBeVisible({ timeout: 15_000 });
  await box.getByRole("button", { name: "Ohne zweite Freigabe abschließen" }).click();
  const eingabe = box.getByLabel(/Begründung der gesetzlichen Berichtigung/);
  const abschliessen = box.getByRole("button", { name: "Gesetzliche Berichtigung abschließen" });
  await eingabe.fill("Zu kurz");
  await expect(abschliessen).toBeDisabled();
  const begruendung = "Gesetzliche Nachberechnung gemaess Pruefbescheid W15-2026-01.";
  await eingabe.fill(begruendung);
  await expect(abschliessen).toBeEnabled();
  await warteAbschlussApi(page, () => abschliessen.click(), 200, { trotzPrueffaellen: true });

  // 5) Reload + Protokoll & Serverstand prüfen.
  await neuLaden(page);
  await wechselVormonat(page);
  await geheZu(page, "Abrechnungsdaten");
  await tabKlick(page, "Stempelbefunde");
  await expect(page.locator("main")).toContainText("Revision 2");
  await expect(page.locator("main")).toContainText(begruendung);
  const m = await serverMandant(page, "m-lohn");
  const abs = m.monatsabschluss[META.vormonat];
  expect(abs.abgeschlossen).toBe(true);
  expect(abs.revision).toBe(2);
  const letzterAbschluss = (abs.verlauf || []).filter((x) => x.art === "abschluss").at(-1);
  expect(letzterAbschluss.ohneZweiteFreigabe).toEqual({ anlass: "gesetzlich", grund: begruendung });
  pruefeDialoge();
  expect(fehler).toEqual([]);
});

test("2. MonatsKlaerungZugang: Direktwechsel mit Fokus auf [data-vermerk='klaerung'] und Inline-Aufklappen (aria-expanded)", async ({ page }) => {
  const fehler = fehlerSammler(page);
  await anmelden(page, "l1");
  await wechselVormonat(page);
  await geheZu(page, "Abrechnungsdaten");
  await tabKlick(page, "Lohnausgabe");

  const zugang = page.locator("[data-monatsklaerung-zugang]");
  await expect(zugang).toBeVisible({ timeout: 15_000 });

  // Inline-Aufklappen (aria-expanded) im abgeschlossenen Monat.
  const toggleAuf = zugang.getByRole("button", { name: "Klärungsvorgang hier öffnen" });
  await expect(toggleAuf).toHaveAttribute("aria-expanded", "false");
  await toggleAuf.click();
  const toggleZu = zugang.getByRole("button", { name: "Klärungsvorgang ausblenden" });
  await expect(toggleZu).toHaveAttribute("aria-expanded", "true");
  await expect(zugang.locator('[data-vermerk="klaerung"]')).toBeVisible();
  await toggleZu.click();
  await expect(toggleAuf).toHaveAttribute("aria-expanded", "false");
  await expect(zugang.locator('[data-vermerk="klaerung"]')).toHaveCount(0);

  // Direktwechsel zu Stempelbefunde mit Fokus auf [data-vermerk="klaerung"].
  await zugang.getByRole("button", { name: "Zu den Stempelbefunden" }).click();
  const klaerung = page.locator('[data-vermerk="klaerung"]');
  await expect(klaerung).toBeVisible({ timeout: 15_000 });
  const fokusDrin = await page.evaluate(() => {
    const el = document.querySelector('[data-vermerk="klaerung"]');
    return !!el && !!document.activeElement && (el === document.activeElement || el.contains(document.activeElement));
  });
  expect(fokusDrin, "Fokus liegt innerhalb von [data-vermerk='klaerung']").toBe(true);
  expect(fehler).toEqual([]);
});

/* ============================================================================
   3. Aktive Schalter im Browser
   ========================================================================== */
test("3a. Schalter ALTPLAN_VORSCHAU, LEITSTAND_HINWEISE, VORGABEN_PROBELAUF", async ({ page }) => {
  const fehler = fehlerSammler(page);
  await anmelden(page, "l1");
  const initData = await serverBestand(page);
  expect(initData.altplanVorschau).toBe(true);
  expect(initData.leitstandHinweise).toBe(true);
  expect(initData.vorgabenProbelauf).toBe(true);

  const vorherAbw = JSON.stringify((await serverMandant(page, "m-lohn")).abweichungen || {});

  // LEITSTAND_HINWEISE
  await geheZu(page, "Lagebild");
  const lh = page.locator("[data-leitstand-hinweise]");
  await expect(lh).toBeVisible({ timeout: 15_000 });
  for (const [knopf, art] of [["Frühwarnungen", "fruehwarnungen"], ["Wochenbriefing", "briefing"], ["Abschluss-Prüfliste", "abschluss"]]) {
    const resP = page.waitForResponse((r) => new URL(r.url()).pathname === "/api/leitstand-hinweise" && r.request().method() === "POST", { timeout: 20_000 });
    await lh.getByRole("button", { name: knopf, exact: true }).click();
    const res = await resP;
    expect(res.status(), `POST /api/leitstand-hinweise (${art})`).toBe(200);
    await expect(lh.locator(`[data-hinweise="${art}"]`)).toBeVisible();
  }

  // ALTPLAN_VORSCHAU
  const ap = page.locator("[data-altplan-vorschau]");
  await expect(ap).toBeVisible({ timeout: 15_000 });
  await ap.locator("summary", { hasText: "Altplan einlesen" }).click();
  await ap.locator("textarea.altplan-text").fill(`Personalnummer;Datum;Schicht\nPN-10;${META.heuteTag};F\n`);
  const apResP = page.waitForResponse((r) => new URL(r.url()).pathname === "/api/altplan-vorschau" && r.request().method() === "POST", { timeout: 20_000 });
  await ap.getByRole("button", { name: "Vorschau anzeigen" }).click();
  const apRes = await apResP;
  expect(apRes.status(), "POST /api/altplan-vorschau").toBe(200);
  await expect(ap.getByRole("status").first()).toBeVisible();
  expect(JSON.stringify((await serverMandant(page, "m-lohn")).abweichungen || {}), "Altplan speichert nichts").toBe(vorherAbw);

  // VORGABEN_PROBELAUF
  await geheZu(page, "Einstellungen");
  const vp = page.locator("[data-vorgaben-probelauf]");
  await expect(vp).toBeVisible({ timeout: 15_000 });
  const vpResP = page.waitForResponse((r) => new URL(r.url()).pathname === "/api/vorgaben-probelauf" && r.request().method() === "POST", { timeout: 20_000 });
  await vp.getByRole("button", { name: "Probelauf rechnen" }).click();
  const vpRes = await vpResP;
  expect(vpRes.status(), "POST /api/vorgaben-probelauf").toBe(200);
  await expect(vp.getByRole("status")).toContainText(/Einteilungen geprüft|wirkt derzeit nicht/);
  expect(fehler).toEqual([]);
});

test("3b. Schalter SCHICHTMODELL_PFLEGE: Modell anlegen + Reload-Persistenz", async ({ page }) => {
  const fehler = fehlerSammler(page);
  await anmelden(page, "l1");
  expect((await serverBestand(page)).schichtmodellPflege).toBe(true);

  await geheZu(page, "Schichtfolge");
  const sm = page.getByTestId("schichtmodell-pflege");
  await expect(sm).toBeVisible({ timeout: 15_000 });
  await sm.getByRole("button", { name: "Neues Schichtmodell" }).click();
  await sm.getByLabel("Name des Schichtmodells").fill("W15 Pflege 3-Schicht");
  await sm.getByRole("button", { name: "F (Früh) als nächsten Zyklustag anhängen" }).click();
  await sm.getByRole("button", { name: "S (Spät) als nächsten Zyklustag anhängen" }).click();
  await sm.getByRole("button", { name: "frei (freier Tag) als nächsten Zyklustag anhängen" }).click();
  await warteSpeichern(page, () => sm.getByTestId("schichtmodell-editor").getByRole("button", { name: "Übernehmen", exact: true }).click());

  await neuLaden(page);
  await geheZu(page, "Schichtfolge");
  await expect(page.getByTestId("schichtmodell-pflege")).toContainText("W15 Pflege 3-Schicht");
  const m = await serverMandant(page, "m-lohn");
  expect((m.schichtmodelle || []).some((x) => x.name === "W15 Pflege 3-Schicht")).toBe(true);
  expect(fehler).toEqual([]);
});

test("3c. Schalter PLAN_NACHTRAG: vergangene Abweichung nur mit Grund ändern + Reload-Persistenz", async ({ page }) => {
  const fehler = fehlerSammler(page);
  await anmelden(page, "l1");
  await geheZu(page, "Monatsplan");
  const tagNum = String(Number(META.nachtragTag.slice(8, 10)));
  const tagDe = `${META.nachtragTag.slice(8, 10)}.${META.nachtragTag.slice(5, 7)}.${META.nachtragTag.slice(0, 4)}`;
  // Zelle für nachtragTag über aria-label der Einheit (fLang enthält "<tagNum>. <Monat> <Jahr>").
  const zelle = page.locator(`table[role='grid'] td[aria-label*=" ${tagNum}. "][aria-label*="Station Alpha"]`).first();
  await expect(zelle, `Monatsplan-Zelle für ${tagDe}`).toBeVisible({ timeout: 15_000 });
  await zelle.click();

  // Im Tagesdetail-Dialog (Früh) Anna Muster mit „Raus“ herausnehmen -> 409 ABWEICHUNG_VERGANGEN.
  const dlg = page.getByRole("dialog").first();
  await expect(dlg, "Tagesdetail-Dialog").toBeVisible({ timeout: 15_000 });
  const annaKarte = dlg.locator(".karte", { hasText: "Anna Muster" }).first();
  await expect(annaKarte, "Karte Anna Muster").toBeVisible({ timeout: 10_000 });
  const r409P = page.waitForResponse(
    (r) => r.status() === 409 && (r.url().includes("/api/bestand/teile") || new URL(r.url()).pathname === "/api/bestand"),
    { timeout: 15_000 },
  );
  await annaKarte.getByRole("button", { name: "Raus", exact: true }).click();
  const r409 = await r409P;
  const b409 = await r409.json().catch(() => ({}));
  expect(b409.code, `409 Code für ${tagDe}`).toBe("ABWEICHUNG_VERGANGEN");

  // Plan-Nachtrag-Fenster: Pflichtgrund eingeben und speichern.
  const nachtragDlg = page.getByRole("dialog", { name: "Plan-Nachtrag" });
  await expect(nachtragDlg, "Plan-Nachtrag-Dialog").toBeVisible({ timeout: 10_000 });
  const speichern = nachtragDlg.getByRole("button", { name: "Mit Grund speichern" });
  await expect(speichern).toBeDisabled();
  await nachtragDlg.locator("textarea").first().fill("W15 Nachtrag nach Schichtwechsel");
  await warteSpeichern(page, () => speichern.click());

  await neuLaden(page);
  const m = await serverMandant(page, "m-lohn");
  expect(["-", undefined]).toContain(m.abweichungen[`a1|${META.nachtragTag}`]);
  expect((m.planNachtraege || []).some((e) => e.k === `a1|${META.nachtragTag}` && e.alt === "F" && e.grund === "W15 Nachtrag nach Schichtwechsel")).toBe(true);
  expect(fehler).toEqual([]);
});

test("3d. Schalter VERTRETUNG_ART: Umbenennung Personalrat und Mitarbeitervertretung nach Reload", async ({ page }) => {
  const fehler = fehlerSammler(page);
  await anmelden(page, "l1");
  await geheZu(page, "Betrieb");
  const karte = page.locator("div.card, section, div").filter({ hasText: "Art der Vertretung" }).first();
  await expect(karte).toBeVisible({ timeout: 15_000 });

  await warteSpeichern(page, () => page.getByRole("button", { name: "Personalrat", exact: true }).click());
  await neuLaden(page);
  await geheZu(page, "Betrieb");
  expect((await serverMandant(page, "m-lohn")).einstellungen.vertretungArt.art).toBe("personalrat");
  await expect(page.getByText("Personalrat").first()).toBeVisible();

  await warteSpeichern(page, () => page.getByRole("button", { name: "Mitarbeitervertretung", exact: true }).click());
  await neuLaden(page);
  await geheZu(page, "Betrieb");
  expect((await serverMandant(page, "m-lohn")).einstellungen.vertretungArt.art).toBe("mav");
  await expect(page.getByText("Mitarbeitervertretung").first()).toBeVisible();
  expect(fehler).toEqual([]);
});

/* ============================================================================
   4. Alle 12 Branchenmodule im Pilotbetrieb (sicherheit, pflege, klinik, industrie)
   ========================================================================== */
test("4a. Sicherheit: posten, wachbuch (Mitbestimmung), objektbericht (Mitbestimmung) + Reload-Persistenz", async ({ page }) => {
  const fehler = fehlerSammler(page);
  await anmelden(page, "lp1");
  const m0 = await serverMandant(page, "m-pilot");
  expect(m0.pakete).toEqual(["sicherheit", "pflege", "klinik", "industrie"]);
  expect(m0.preisgestaltung?.pilot?.grund).toBeTruthy();

  await geheZu(page, "Betrieb");
  await expect(bereich(page)).toBeVisible({ timeout: 20_000 });
  await expect(bereich(page).getByRole("article")).toHaveCount(12);

  // 1) posten
  await modulEinschalten(page, "Objektbezogene Posten");
  const posten = oberflaeche(page, "Posten je Objekt");
  const pflege = posten.getByRole("region", { name: "Objekte und Posten pflegen" });
  await pflege.getByRole("button", { name: "Objekt hinzufügen", exact: true }).click();
  await pflege.getByLabel("Name des Objekts").fill("Objekt Nord");
  await pflege.getByRole("button", { name: "Posten hinzufügen", exact: true }).click();
  await pflege.getByLabel("Name des Postens").fill("Pforte");
  await pflege.getByLabel("Soll im Dienst Früh").fill("1");
  await warteSpeichern(page, () => pflege.getByRole("button", { name: "Änderungen übernehmen", exact: true }).click());

  await warteSpeichern(page, () => posten.getByRole("combobox", { name: `Posten für Lina Pilot am ${META.heuteTag}` }).selectOption({ label: "Objekt Nord: Pforte" }));
  await warteSpeichern(page, () => posten.getByRole("combobox", { name: `Posten für Mila Wache am ${META.heuteTag}` }).selectOption({ label: "Objekt Nord: Pforte" }));
  await neuLaden(page);
  await geheZu(page, "Betrieb");
  await expect(oberflaeche(page, "Posten je Objekt")).toContainText("Objekt Nord");
  expect((await serverMandant(page, "m-pilot")).objekte.map((o) => o.name)).toEqual(["Objekt Nord"]);

  // 2) wachbuch (mitbestimmung: true)
  await modulEinschalten(page, "Wachbuch", { grundlage: "BV Wachbuch W15 (synthetisch)" });
  const wb = oberflaeche(page, "Wachbuch");
  const form = wb.getByRole("form", { name: "Wachbucheintrag" });
  await expect(form).toBeVisible({ timeout: 15_000 });
  await form.getByLabel("Uhrzeit des Ereignisses").fill("08:15");
  await form.getByLabel("Art").selectOption("kontrollgang");
  await form.getByLabel("Text").fill("W15 Kontrollgang Nordtor ohne Befund.");
  const wbResP = page.waitForResponse((r) => new URL(r.url()).pathname === "/api/wachbuch" && r.request().method() === "POST", { timeout: 20_000 });
  await form.getByRole("button", { name: "Eintragen", exact: true }).click();
  expect((await wbResP).status(), "POST /api/wachbuch").toBe(200);
  await expect(form.getByRole("status")).toContainText("Eingetragen");
  await neuLaden(page);
  await geheZu(page, "Betrieb");
  await expect(oberflaeche(page, "Wachbuch")).toContainText("W15 Kontrollgang Nordtor ohne Befund.");

  // 3) objektbericht (mitbestimmung: true, abhängig von posten)
  await modulEinschalten(page, "Objektbericht", { grundlage: "BV Objektbericht W15 (synthetisch)" });
  const bericht = oberflaeche(page, "Objektbericht (Vorschau)");
  await expect(bericht.getByRole("heading", { name: `Objekt Nord · ${META.heuteTag} bis ${META.heuteTag}` })).toBeVisible();
  await bericht.getByRole("button", { name: "Vorschau für diesen Zeitraum", exact: true }).click();
  await expect(bericht).toContainText("Pforte: Soll");
  await expect(bericht).not.toContainText("Mila Wache");
  expect(fehler).toEqual([]);
});

test("4b. Pflege & Klinik: bereichsplan, pflegequal, bereitschaftsdienst, geteilterdienst, funktionsdienst, rotation", async ({ page }) => {
  const fehler = fehlerSammler(page);
  await anmelden(page, "lp1");
  await geheZu(page, "Betrieb");

  // 4) bereichsplan
  await modulEinschalten(page, "Bereichs- und Wachabteilungsplanung");
  const bp = oberflaeche(page, "Bereiche");
  const bpPflege = bp.getByRole("region", { name: "Bereiche pflegen" });
  await bpPflege.getByRole("button", { name: "Bereich hinzufügen", exact: true }).click();
  await bpPflege.getByLabel("Name des Bereichs").fill("Station Ost");
  await bpPflege.getByLabel("Soll im Dienst Früh").fill("1");
  await warteSpeichern(page, () => bpPflege.getByRole("button", { name: "Änderungen übernehmen", exact: true }).click());
  await warteSpeichern(page, () => bp.getByRole("combobox", { name: `Bereich für Mila Wache am ${META.heuteTag}` }).selectOption({ label: "Station Ost" }));
  await neuLaden(page);
  await geheZu(page, "Betrieb");
  await expect(oberflaeche(page, "Bereiche")).toContainText("Station Ost: 1 von 1 besetzt");

  // 5) pflegequal
  await modulEinschalten(page, "Pflegequalifikationen");
  const pq = oberflaeche(page, "Pflegeniveaus im Dienst").getByRole("region", { name: "Pflegeniveaus pflegen" });
  await pq.getByRole("button", { name: "Niveau hinzufügen", exact: true }).click();
  await pq.getByLabel("Name des Niveaus").fill("Fachpflege W15");
  await warteSpeichern(page, () => pq.getByRole("button", { name: "Niveaus übernehmen", exact: true }).click());
  await neuLaden(page);
  await geheZu(page, "Betrieb");
  expect((await serverMandant(page, "m-pilot")).pflegeNiveaus.map((n) => n.name)).toContain("Fachpflege W15");

  // 6) bereitschaftsdienst
  await modulEinschalten(page, "Bereitschaftsdienst und Rufbereitschaft mit Anrechnung");
  const br = oberflaeche(page, "Bereitschaft");
  const stufen = br.getByRole("region", { name: "Bereitschaftsstufen pflegen" });
  await stufen.getByRole("button", { name: "Stufe hinzufügen", exact: true }).click();
  await stufen.getByLabel("Name der Stufe").fill("Stufe A W15");
  await warteSpeichern(page, () => stufen.getByRole("button", { name: "Stufen übernehmen", exact: true }).click());
  const ein = br.getByRole("region", { name: `Bereitschaft eintragen am ${META.heuteTag}` });
  await ein.getByLabel("Person", { exact: true }).selectOption({ label: "Mila Wache" });
  await ein.getByLabel("Beginn", { exact: true }).fill("20:00");
  await ein.getByLabel("Ende", { exact: true }).fill("06:00");
  await warteSpeichern(page, () => ein.getByRole("button", { name: "Bereitschaft eintragen", exact: true }).click());
  await neuLaden(page);
  await geheZu(page, "Betrieb");
  await expect(oberflaeche(page, "Bereitschaft")).toContainText("Stufe A W15, 20:00–06:00");

  // 7) geteilterdienst
  await modulEinschalten(page, "Geteilte Dienste");
  const gd = oberflaeche(page, "Abschnitte des geteilten Dienstes");
  await gd.getByRole("button", { name: "Zweiten Abschnitt für Früh anlegen", exact: true }).click();
  await gd.getByLabel("Beginn des zweiten Abschnitts von Früh").fill("18:00");
  await gd.getByLabel("Ende des zweiten Abschnitts von Früh").fill("21:00");
  await warteSpeichern(page, () => gd.getByRole("button", { name: "Zweiten Abschnitt von Früh übernehmen", exact: true }).click());
  await neuLaden(page);
  await geheZu(page, "Betrieb");
  await expect(oberflaeche(page, "Abschnitte des geteilten Dienstes")).toContainText("18:00–21:00");

  // 8) funktionsdienst
  await modulEinschalten(page, "Funktionsdienste");
  const fd = oberflaeche(page, "Funktionsbereiche");
  const fb = fd.getByRole("region", { name: "Funktionsbereiche pflegen" });
  await fb.getByRole("button", { name: "Funktionsbereich hinzufügen", exact: true }).click();
  await fb.getByLabel("Name des Funktionsbereichs").fill("OP Nord");
  await fb.getByLabel("Soll von OP Nord im Dienst Früh").fill("1");
  await warteSpeichern(page, () => fb.getByRole("button", { name: "Funktionsbereiche übernehmen", exact: true }).click());
  await warteSpeichern(page, () => fd.getByRole("combobox", { name: `Funktionsbereich für Mila Wache am ${META.heuteTag}` }).selectOption({ label: "OP Nord" }));
  await neuLaden(page);
  await geheZu(page, "Betrieb");
  await expect(oberflaeche(page, "Funktionsbereiche")).toContainText("1 von 1 besetzt");

  // 9) rotation
  await modulEinschalten(page, "Rotationen");
  const rot = oberflaeche(page, "Rotation").getByRole("region", { name: "Rotation eintragen" });
  await rot.getByLabel("Person", { exact: true }).selectOption({ label: "Mila Wache" });
  await rot.getByLabel("Von", { exact: true }).fill(META.heuteTag);
  await rot.getByLabel("Bis", { exact: true }).fill(META.rotationBis);
  await warteSpeichern(page, () => rot.getByRole("button", { name: "Rotation eintragen", exact: true }).click());
  await neuLaden(page);
  await geheZu(page, "Betrieb");
  const m = await serverMandant(page, "m-pilot");
  expect(Object.values(m.rotationen || {}).some((r) => r.personId === "mp1" && r.von === META.heuteTag && r.bis === META.rotationBis)).toBe(true);
  expect(fehler).toEqual([]);
});

test("4c. Industrie: anlagen (inkl. Filter 'Anlagenbesetzung' & ANLAGEN-BESETZUNG-01), maschinenqual, kontimodelle", async ({ page }) => {
  const fehler = fehlerSammler(page);
  await anmelden(page, "lp1");
  await geheZu(page, "Betrieb");

  // 10) anlagen — Mindestbesetzung Früh = 3 (nur 2 eingeteilt -> ANLAGEN-BESETZUNG-01 sicher ausgelöst!)
  await modulEinschalten(page, "Anlagenbindung");
  const anl = oberflaeche(page, "Anlagen");
  const anlPflege = anl.getByRole("region", { name: "Anlagen pflegen" });
  await anlPflege.getByRole("button", { name: "Anlage hinzufügen", exact: true }).click();
  await anlPflege.getByLabel("Name der Anlage").fill("Presse 1");
  await anlPflege.getByLabel("Mindestbesetzung im Dienst Früh").fill("3");
  await anlPflege.getByRole("checkbox", { name: /^Laufzeitkalender für Presse 1 hinterlegen/ }).check();
  await anlPflege.getByRole("checkbox", { name: "läuft Samstag" }).check();
  await anlPflege.getByRole("checkbox", { name: "läuft Sonntag" }).check();
  await warteSpeichern(page, () => anlPflege.getByRole("button", { name: "Anlagen übernehmen", exact: true }).click());
  await neuLaden(page);
  await geheZu(page, "Betrieb");
  await expect(oberflaeche(page, "Anlagen").getByRole("heading", { name: "Presse 1" })).toBeVisible();

  // Filterkategorie "Anlagenbesetzung" & Befund ANLAGEN-BESETZUNG-01 in Prüfung
  await geheZu(page, "Prüfung");
  const filterBar = page.getByRole("group", { name: "Befunde filtern" });
  const filterBtn = filterBar.getByRole("button", { name: /^Anlagenbesetzung/ });
  await expect(filterBtn, "Filterkategorie Anlagenbesetzung").toBeVisible({ timeout: 15_000 });
  await filterBtn.click();
  await expect(filterBtn).toHaveAttribute("aria-pressed", "true");
  await expect(page.locator(".befund-zeile").first()).toContainText(/Anlagenbesetzung unterschritten/);
  const anlBefunde = page.locator(".befund-zeile");
  expect(await anlBefunde.count()).toBeGreaterThan(0);
  // Regel-ID ANLAGEN-BESETZUNG-01 über Rechenkern gegen denselben Serverstand prüfen.
  const mAnl = await serverMandant(page, "m-pilot");
  const befundeAnl = pruefen(mAnl, META.heuteTag, META.heuteTag);
  expect(befundeAnl.some((b) => b.art === "branche" && b.regelId === "ANLAGEN-BESETZUNG-01"), "ANLAGEN-BESETZUNG-01 im Rechenkern").toBe(true);

  // 11) maschinenqual
  await geheZu(page, "Betrieb");
  await modulEinschalten(page, "Maschinenqualifikationen");
  const mq = oberflaeche(page, "Qualifikationen je Anlage");
  await warteSpeichern(page, () => mq.getByRole("button", { name: "Bedienung für Presse 1 anlegen", exact: true }).click());
  await neuLaden(page);
  await geheZu(page, "Betrieb");
  await expect(oberflaeche(page, "Qualifikationen je Anlage").getByRole("columnheader", { name: "Presse 1" })).toBeVisible();

  // 12) kontimodelle (Rechnen + Übernahme als Schichtmodell dank CENTRIC_SCHICHTMODELL_PFLEGE=true)
  await modulEinschalten(page, "Kontischichtmodelle mit Stufenversatz");
  const km = oberflaeche(page, "Kontischicht-Assistent");
  await km.getByLabel(/^Dienstfolge einer Gruppe/).fill("F F S S N N - - - -");
  await km.getByRole("spinbutton", { name: "Gruppen" }).fill("5");
  await km.getByRole("spinbutton", { name: "Versatz in Tagen" }).fill("2");
  await expect(km).toContainText("Gleichmäßig besetzt mit Versatz 2");
  await expect(km).toContainText(/Wochenstunden\s*33,6/);
  await km.getByRole("button", { name: "Als Schichtfolge übernehmen" }).click();
  const feld = km.getByTestId("konti-uebernehmen");
  await feld.getByLabel("Name des Schichtmodells").fill("Konti Pilot 5G");
  await warteSpeichern(page, () => feld.getByRole("button", { name: "Schichtmodell anlegen" }).click());
  await neuLaden(page);
  const m = await serverMandant(page, "m-pilot");
  expect((m.schichtmodelle || []).some((x) => x.name === "Konti Pilot 5G")).toBe(true);
  expect((m.einstellungen.branchenmodule ? Object.keys(m.einstellungen.branchenmodule).filter((k) => m.einstellungen.branchenmodule[k]?.an === true).length : 0)).toBe(12);
  expect(fehler).toEqual([]);
});
