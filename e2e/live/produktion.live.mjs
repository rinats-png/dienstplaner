/* ==========================================================================
   LIVE-PRÜFUNG DER PRODUKTION — wiederholbarer Ablauf (Rahmen: e2e/live/live-umgebung.mjs)

   L0  Vorab: /gesund, Startseite, öffentliche Demoliste
   L1  Selbststart Betrieb A über die Oberfläche („Eigenen Betrieb anlegen“, alle Zusatzrollen) — oder zwischengespeichert
   L2  Selbststart Betrieb B über POST /starten (nur Leitung/Planung) — oder zwischengespeichert
   L3  Anmeldung je Rolle (Oberfläche: Erstanmeldung der Leitung; API: Bestand mit ETag je Rolle)
   L4  Navigation je Rolle × 1440/390 × hell/dunkel: jeder Bereich, Konsole/Netz/Fehlerseite, ein Bild je Bereich
   L5  Speichern – Neuladen – Lesen: Personal (Oberfläche), Plan und Abwesenheit (API, danach Oberfläche neu geladen)
   L6  Import-Upload (Personal aus CSV, Vorschau, Übernahme)
   L7  Exporte (Downloads der Oberfläche)
   L8  Paket/Module (Bereiche öffnen, soweit für den Betrieb sichtbar)
   L9  Demo-Zugang (nur lesen, keine Tour schließen: der Demobestand ist geteilt)
   L10 Mandantengrenze: Zugang von Betrieb A liest Betrieb B nicht

   Ein Fehlschlag einer Probe ist ein Befund (befunde.jsonl/.md), kein Abbruch der übrigen Proben: Jeder Test hält seine Proben
   fest und scheitert am Ende, wenn eine davon abweicht. Ein Arbeiter, Abstände zwischen Anmeldungen und Schreibvorgängen.
   ========================================================================== */
import { test, expect } from "@playwright/test";
import {
  BASIS, PRAEFIX, ROLLEN, VIEWPORTS, api, token, warte, maskieren, merkeGeheim, heuteIso, tagPlus, betriebName,
  zugaengeLesen, zugangSpeichern, ausStartAntwort, betriebGeprueft, befund, bildPfad, befundBericht,
} from "./live-umgebung.mjs";

const Z = zugaengeLesen();          // { A: {...}, B: {...} } aus einem früheren Lauf, falls frisch
const LAUF = Date.now().toString(36).slice(-5);   // Kennung dieses Laufs in Prüfnamen
/* CENTRIC_LIVE_OHNE_SELBSTSTART=1: kein Selbststart in diesem Lauf (Bremse greift, oder es sollen nur vorhandene
   Prüfbetriebe aus der Zugangsdatei genutzt werden). L1 und ein fehlender Betrieb B werden dann übersprungen. */
const OHNE_SELBSTSTART = process.env.CENTRIC_LIVE_OHNE_SELBSTSTART === "1";
const abweichungen = [];            // Abweichungen des laufenden Tests

/** Probe festhalten; eine Abweichung lässt den laufenden Test am Ende scheitern. */
function probe(b) {
  const e = befund(b);
  if (!e.ok) abweichungen.push(`#${e.nr} ${e.bereich} ${e.route} ${e.rolle}: erwartet ${e.erwartet}, tatsächlich ${e.tatsaechlich}`);
  return e;
}
test.beforeEach(() => { abweichungen.length = 0; });
test.afterEach(() => { expect(abweichungen, "Abweichungen dieses Tests (Details in befunde.md)").toEqual([]); });
test.afterAll(() => { befundBericht(); });

/* ----------------------------- Browserhilfen ------------------------------ */
/** Sammelt Konsolenfehler, Seitenfehler und Antworten ≥ 400 des eigenen Ursprungs. */
function beobachten(page) {
  let liste = [];
  page.on("console", (m) => { if (m.type() === "error") liste.push(`console: ${m.text().slice(0, 200)}`); });
  page.on("pageerror", (e) => liste.push(`pageerror: ${String(e && e.message).slice(0, 200)}`));
  page.on("response", (r) => {
    const u = new URL(r.url());
    if (u.origin === BASIS && r.status() >= 400) liste.push(`http ${r.status()} ${r.request().method()} ${u.pathname}`);
  });
  page.on("requestfailed", (r) => {
    const u = new URL(r.url());
    const f = r.failure() && r.failure().errorText;
    if (u.origin === BASIS && f !== "net::ERR_ABORTED") liste.push(`netz: ${f} ${u.pathname}`);
  });
  page.on("dialog", (d) => d.accept().catch(() => {}));
  return { nehmen: () => { const l = liste.map(maskieren); liste = []; return l; } };
}
const schwer = (fehler) => fehler.filter((f) => /^pageerror|^http [45]\d\d|^netz|^console: (?!Failed to load resource)/.test(f));

async function ruhe(page) {
  await page.waitForLoadState("networkidle", { timeout: 15000 }).catch(() => {});
  await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)))).catch(() => {});
  await page.waitForTimeout(250);
}
async function tourZu(page) {
  for (const zu of ['[aria-label="Tour schließen"]', 'button:has-text("Später")', 'button:has-text("Tour überspringen")']) {
    const t = page.locator(zu).first();
    if (await t.count() && await t.isVisible().catch(() => false)) await t.click().catch(() => {});
  }
}
/** Sichtbare Anwendungsschale: Kopfleiste (V4-Rahmen) oder Reiter (Beschäftigte/Telefon). */
const schale = (page) => page.locator(".kopfleiste:visible, .m-tabs:visible").first();
const text = (t) => String(t || "").replace(/\s+/g, " ").trim();

/** Anmeldung über die echte Anmeldeseite. Kein Bild, solange der Code im Feld steht. Öffnet die Anwendung nicht (etwa
    „Ihr Zugang ist keiner Person zugeordnet“), wirft sie mit dem geschwärzten Seitentext. */
async function anmeldenUI(page, code) {
  merkeGeheim(code);
  await warte();
  await page.goto("/", { waitUntil: "load" });
  await page.evaluate(() => { try { sessionStorage.clear(); localStorage.clear(); } catch { /* leer */ } });
  await page.goto("/", { waitUntil: "load" });
  const mitCode = page.getByRole("button", { name: "Ich habe einen Zugangscode" });
  await mitCode.or(page.locator("#code")).first().waitFor({ timeout: 20000 });
  if (await mitCode.isVisible().catch(() => false)) await mitCode.click();
  await page.locator("#code").fill(code);
  await page.getByRole("button", { name: "Anmelden", exact: true }).click();
  const offen = await schale(page).waitFor({ timeout: 30000 }).then(() => true).catch(() => false);
  if (!offen) {
    const t = maskieren(text(await page.locator("body").innerText().catch(() => ""))).slice(0, 220);
    throw new Error(`Anwendung öffnet nicht: „${t}“`);
  }
  await ruhe(page);
  await tourZu(page);
}
async function neuGeladen(page) {
  await page.reload({ waitUntil: "load" });
  await schale(page).waitFor({ timeout: 30000 });
  await ruhe(page);
  await tourZu(page);
}

/**
 * Alle Ansichten der Sitzung als Ziele. Drei Formen der Oberfläche:
 *   reiter  Beschäftigte (MobilSchale, .m-tabs)
 *   breit   V4-Rahmen ab Tabletbreite: Bereichspillen (.bereiche .bpille) und darunter die Ansichten (.unterleiste .utab)
 *   schmal  V4-Rahmen am Telefon: Menütaste, Seitenleiste mit allen Ansichten (.seitenleiste .slink)
 * @returns {Promise<{name: string, art: string, i: number, j?: number}[]>}
 */
async function navZiele(page) {
  if (await page.locator(".m-tabs button:visible").count())
    return (await page.locator(".m-tabs button").allInnerTexts()).map((n, i) => ({ name: text(n), art: "reiter", i }));
  const pillen = page.locator(".bereiche .bpille");
  if (await pillen.first().isVisible().catch(() => false)) {
    const ziele = [];
    const namen = (await pillen.allInnerTexts()).map((n) => text(n).replace(/\s*\d+$/, ""));
    for (let i = 0; i < namen.length; i++) {
      await pillen.nth(i).click();
      await page.waitForTimeout(300);
      const tabs = (await page.locator(".unterleiste .utab").allInnerTexts()).map((n) => text(n).replace(/\s*\d+$/, ""));
      tabs.forEach((t, j) => ziele.push({ name: `${namen[i]} › ${t}`, art: "breit", i, j }));
    }
    return ziele;
  }
  await menueAuf(page);
  const ziele = (await page.locator(".seitenleiste .slink").allInnerTexts()).map((n, i) => ({ name: text(n).replace(/\s*\d+$/, ""), art: "schmal", i }));
  await page.keyboard.press("Escape").catch(() => {});
  return ziele;
}
async function menueAuf(page) {
  const menue = page.locator(".kopf-menue:visible").first();
  if (await menue.count() && !(await page.locator(".seitenleiste.offen").count())) { await menue.click(); await page.waitForTimeout(300); }
}
async function oeffne(page, z) {
  if (z.art === "reiter") await page.locator(".m-tabs button").nth(z.i).click();
  else if (z.art === "breit") { await page.locator(".bereiche .bpille").nth(z.i).click(); await page.waitForTimeout(200); await page.locator(".unterleiste .utab").nth(z.j).click(); }
  else { await menueAuf(page); await page.locator(".seitenleiste .slink").nth(z.i).click(); }
  await ruhe(page);
  await tourZu(page);
}
/** Eine Ansicht nach dem Namen ihres letzten Teils öffnen; null, wenn die Rolle sie nicht hat. */
async function nachNamen(page, muster) {
  const z = (await navZiele(page)).find((x) => muster.test(x.name.split(" › ").at(-1)));
  if (!z) return null;
  await oeffne(page, z);
  return z.name;
}
const fehlerseite = (page) => page.getByText("Da ist etwas schiefgegangen").count();

async function neuerKontext(browser, vp, schema = "light") {
  const ctx = await browser.newContext({ viewport: { width: vp.width, height: vp.height }, colorScheme: schema,
    locale: "de-DE", timezoneId: "Europe/Berlin", serviceWorkers: "block", reducedMotion: "reduce", acceptDownloads: true });
  const page = await ctx.newPage();
  page.setDefaultTimeout(15000);
  return { ctx, page, beo: beobachten(page) };
}

/** Betrieb B über POST /starten. Die Bremse des Selbststarts (drei je Stunde und Herkunft) kann greifen: dann 429 als Befund,
    und L10 versucht es am Ende des Laufs noch einmal. Die Probe „leerer Rumpf“ läuft nur nach einem gelungenen Start (sie
    zählt selbst in der Bremse). */
async function betriebBAnlegen() {
  if (OHNE_SELBSTSTART) return;
  await warte(3000);
  const name = betriebName(`B-${LAUF}`);
  const a = await api("/starten", { methode: "POST", rumpf: { name, branche: "sonstige", land: "HE", rollen: [] } });
  const eintrag = a.status === 200 ? ausStartAntwort(a, name) : null;
  if (eintrag) { zugangSpeichern("B", eintrag); Z.B = eintrag; }
  probe({ bereich: "Selbststart", route: "POST /starten (API)", rolle: "öffentlich", erwartet: "200, Codes leitung und planer",
    tatsaechlich: `${a.status}${eintrag ? `, Raum ${eintrag.raum}` : `, ${maskieren(a.fehler || "")}${a.wartet ? ` (wartet ${a.wartet} s)` : ""}`}`,
    ok: !!eintrag && !!eintrag.codes.leitung });
  if (!eintrag) return;
  const leer = await api("/starten", { methode: "POST", roh: "" });
  probe({ bereich: "Selbststart", route: "POST /starten leerer Rumpf", erwartet: "400 (Befund W1-1, ab Bild mit a0e775d0)", tatsaechlich: String(leer.status), ok: leer.status === 400 });
}

/* --------------------------------- Ablauf --------------------------------- */
/* Kein serial-Modus: Eine Abweichung soll die übrigen Proben nicht überspringen. Ein Arbeiter hält die Reihenfolge; nach einem
   Fehlschlag startet Playwright den Arbeiter neu, die Prüfbetriebe kommen dann aus der Zugangsdatei. */
test.describe("Live-Prüfung Produktion", () => {
  test("L0 Vorab: Gesundheit, Startseite, Demoliste", async ({ browser }) => {
    const g = await api("/gesund");
    probe({ bereich: "Vorab", route: "GET /gesund", erwartet: "200", tatsaechlich: String(g.status), ok: g.status === 200 });
    const d = await api("/api/demos");
    probe({ bereich: "Vorab", route: "GET /api/demos", erwartet: "200 mit Liste", tatsaechlich: `${d.status}, ${Array.isArray(d.demos) ? d.demos.length : "?"} Einträge`, ok: d.status === 200 && Array.isArray(d.demos) });
    for (const vp of VIEWPORTS) for (const schema of ["light", "dark"]) {
      const { ctx, page, beo } = await neuerKontext(browser, vp, schema);
      await page.goto("/", { waitUntil: "load" });
      await ruhe(page);
      const bild = bildPfad(`L0-start-${vp.id}-${schema}`);
      await page.screenshot({ path: bild });
      const f = beo.nehmen();
      const knopf = await page.getByRole("button", { name: "Selbst starten" }).count();
      probe({ bereich: "Vorab", route: "/ (Startseite)", rolle: "öffentlich", viewport: vp.id, schema, erwartet: "lädt, „Selbst starten“ sichtbar, keine Fehler",
        tatsaechlich: `Selbst starten: ${knopf ? "ja" : "nein"}, Fehler: ${schwer(f).length}`, ok: knopf > 0 && !schwer(f).length, bild, details: f });
      await ctx.close();
    }
  });

  test("L1 Selbststart Betrieb A über die Oberfläche", async ({ browser }) => {
    const { ctx, page, beo } = await neuerKontext(browser, VIEWPORTS[0]);
    await page.goto("/", { waitUntil: "load" });
    await page.getByRole("button", { name: "Selbst starten" }).click();
    await expect(page.locator("#betrieb-name")).toBeVisible();
    const bildForm = bildPfad("L1-selbststart-formular-1440-light");
    await page.screenshot({ path: bildForm });
    if (Z.A) {
      probe({ bereich: "Selbststart", route: "/ → Selbst starten (Formular)", rolle: "öffentlich", erwartet: "Formular erscheint",
        tatsaechlich: "Formular erscheint; Betrieb A aus früherem Lauf wiederverwendet (kein neuer Start)", ok: true, bild: bildForm });
      await ctx.close();
      return;
    }
    test.skip(OHNE_SELBSTSTART, "CENTRIC_LIVE_OHNE_SELBSTSTART=1 und kein Betrieb A in der Zugangsdatei");
    const name = betriebName(`A-${LAUF}`);
    await page.locator("#betrieb-name").fill(name);
    await page.locator('[role="group"][aria-labelledby="branche-titel"] button').first().click();
    const betriebsrat = page.getByRole("checkbox", { name: "Betriebsrat" });
    if (!(await betriebsrat.isChecked())) await betriebsrat.check();
    const antwortP = page.waitForResponse((r) => new URL(r.url()).pathname === "/starten" && r.request().method() === "POST", { timeout: 30000 });
    await page.getByRole("button", { name: "Betrieb anlegen" }).click();
    const antwort = await antwortP;
    const d = await antwort.json().catch(() => ({}));
    const eintrag = antwort.status() === 200 ? ausStartAntwort(d, name) : null;
    if (eintrag) { zugangSpeichern("A", eintrag); Z.A = eintrag; }
    await ruhe(page);
    /* Die Ergebnisseite zeigt Codes: KEIN Bild davon. */
    const f = beo.nehmen();
    probe({ bereich: "Selbststart", route: "POST /starten (Oberfläche)", rolle: "öffentlich", erwartet: "200, Raum t-…, Codes für leitung, planer, subplaner, mitarbeiter, betriebsrat",
      tatsaechlich: `${antwort.status()}${eintrag ? `, Raum ${eintrag.raum}, Rollen ${Object.keys(eintrag.codes).join(",")}` : `, ${maskieren(d.fehler || "")}`}`,
      ok: !!eintrag && ROLLEN.every((r) => eintrag.codes[r]), bild: bildForm, details: f });
    await ctx.close();
  });

  test("L2 Selbststart Betrieb B über POST /starten", async () => {
    if (Z.B) {
      probe({ bereich: "Selbststart", route: "POST /starten (API)", erwartet: "Betrieb B vorhanden", tatsaechlich: "aus früherem Lauf wiederverwendet", ok: true });
      return;
    }
    await betriebBAnlegen();
  });

  test("L3 Anmeldung je Rolle (Erstanmeldung Leitung im Browser, alle Rollen über die API)", async ({ browser }) => {
    test.skip(!Z.A, "Betrieb A fehlt (L1)");
    const { ctx, page, beo } = await neuerKontext(browser, VIEWPORTS[0]);
    let ok = true;
    try { await anmeldenUI(page, Z.A.codes.leitung); } catch { ok = false; }
    const bild = ok ? bildPfad("L3-leitung-erstanmeldung-1440-light") : null;
    if (bild) await page.screenshot({ path: bild });
    const name = ok ? await page.locator(".kopf-marke .betrieb").innerText().catch(() => "") : "";
    probe({ bereich: "Anmeldung", route: "/ Anmeldung (Erstanmeldung)", rolle: "leitung", viewport: "1440", schema: "light",
      erwartet: `Anwendung öffnet, Betriebsname ${PRAEFIX} …`, tatsaechlich: ok ? `geöffnet, Kopf: ${text(name).slice(0, 80)}` : "Anmeldung fehlgeschlagen",
      ok: ok && name.includes(PRAEFIX), bild, details: beo.nehmen() });
    /* Die übrigen Codes aus dem Selbststart: öffnet die Anwendung im Browser? (Befund W1-L1: seit dem Fix trägt jeder
       Code eine Platzhalterperson „… (bitte umbenennen)“.) Gemerkt wird, welche Codes öffnen — L4 nimmt dann sie. */
    const ui = {};
    for (const rolle of ROLLEN.filter((r) => r !== "leitung" && Z.A.codes[r])) {
      let erg = "ok";
      try { await anmeldenUI(page, Z.A.codes[rolle]); } catch (e) { erg = maskieren(e.message).slice(0, 220); }
      let bildR = null;
      if (erg === "ok") {
        ui[rolle] = true;
        const platzhalter = await page.getByText("(bitte umbenennen)").count().catch(() => 0);
        erg = `ok, Platzhalterperson sichtbar: ${platzhalter ? "ja" : "nein"}`;
        bildR = bildPfad(`L3-${rolle}-selbststartcode-1440-light`);
        await page.screenshot({ path: bildR });
      }
      probe({ bereich: "Anmeldung", route: "/ Anmeldung mit Code aus dem Selbststart", rolle, viewport: "1440", schema: "light",
        erwartet: "Anwendung öffnet für die Rolle", tatsaechlich: erg, ok: erg.startsWith("ok"), bild: bildR, details: beo.nehmen() });
    }
    Z.A.ui = ui;
    zugangSpeichern("A", Z.A);
    await ctx.close();
    for (const rolle of ROLLEN) {
      if (!Z.A.codes[rolle]) continue;
      let st = "", okR = false;
      try {
        const t = await token(Z.A.codes[rolle]);
        const g = await api("/api/bestand", { token: t });
        /* Befund W1-L1: Jeder Selbststart-Code trägt eine Person (vorher nur die Leitung nach der Erstanmeldung). */
        okR = g.status === 200 && typeof g.etag === "string" && betriebGeprueft(g.bestand) && g.person != null;
        st = `Bestand ${g.status}, ETag ${typeof g.etag === "string" ? "ja" : "nein"}, Rolle laut Server ${g.rolle}, Person ${g.person != null ? "ja" : "keine"}`;
      } catch (e) { st = maskieren(e.message); }
      probe({ bereich: "Anmeldung", route: "POST /api/anmelden + GET /api/bestand", rolle, erwartet: "200, eigener Prüfbetrieb mit ETag, Sitzung mit Person", tatsaechlich: st, ok: okR });
    }
  });

  test("L3b Personengebundene Zugänge: Leitung legt je Rolle eine Person an und lädt sie ein", async () => {
    test.skip(!Z.A, "Betrieb A fehlt");
    /* Nur nötig, solange Selbststart-Codes die Anwendung nicht öffnen (Stand vor Befund W1-L1). */
    test.skip(!!Z.A.ui && ROLLEN.filter((r) => r !== "leitung").every((r) => Z.A.ui[r]), "Selbststart-Codes öffnen die Anwendung (L3)");
    if (Z.A.personen && ROLLEN.filter((r) => r !== "leitung").every((r) => Z.A.personen[r])) {
      probe({ bereich: "Einladung", route: "POST /api/einladung + /annehmen", erwartet: "Codes je Rolle", tatsaechlich: "aus früherem Lauf wiederverwendet", ok: true });
      return;
    }
    const t = await token(Z.A.codes.leitung);
    const g = await api("/api/bestand", { token: t });
    expect(betriebGeprueft(g.bestand), "Schreibschutz: nur Prüfbetriebe").toBe(true);
    const m0 = g.bestand.mandanten[0];
    const einheit = (m0.einheiten || [])[0];
    const neu = ROLLEN.filter((r) => r !== "leitung").map((rolle, k) => ({ id: `pr-${rolle}`, vorname: ["Paul", "Sara", "Mia", "Ben"][k], nachname: `Pruef-${rolle}`,
      rolle, bereich: ["planer", "betriebsrat"].includes(rolle) ? "ALLE" : einheit && einheit.id, status: "aktiv", geburtstag: "1990-01-01",
      qualifikationen: [], eintritt: "2026-01-01", urlaubsanspruch: 30, wochenstunden: 39, zugehoerigkeit: einheit ? [{ ab: "2026-01-01", einheitId: einheit.id }] : [] }));
    const b = JSON.parse(JSON.stringify(g.bestand));
    b.mandanten[0].personen = [...(m0.personen || []).filter((p) => !neu.some((n) => n.id === p.id)), ...neu];
    const p = await api("/api/bestand", { methode: "PUT", token: t, rumpf: { bestand: b, etag: g.etag } });
    probe({ bereich: "Einladung", route: "PUT /api/bestand (4 Personen je Rolle)", rolle: "leitung", erwartet: "200", tatsaechlich: `${p.status} ${maskieren(p.text || p.fehler || "")}`.trim(), ok: p.status === 200 });
    const personen = {};
    for (const n of neu) {
      await warte();
      const e = await api("/api/einladung", { methode: "POST", token: t, rumpf: { personId: n.id, bestaetigung: { zugangscode: Z.A.codes.leitung } } });
      let code = null, st = `Einladung ${e.status}`;
      if (e.status === 200 && e.einladung) {
        merkeGeheim(e.einladung);
        const a = await api("/api/einladung/annehmen", { methode: "POST", rumpf: { einladung: e.einladung } });
        code = a.zugangscode || null;
        st += `, Annehmen ${a.status}`;
      }
      if (code) { merkeGeheim(code); personen[n.rolle] = code; }
      probe({ bereich: "Einladung", route: "POST /api/einladung → /api/einladung/annehmen", rolle: n.rolle, erwartet: "200, personengebundener Code",
        tatsaechlich: `${st}${code ? ", Code erhalten" : `, ${maskieren(e.fehler || e.text || "")}`}`, ok: !!code });
    }
    Z.A.personen = personen;
    zugangSpeichern("A", Z.A);
  });

  /* Prüfbetriebe aus Bildern vor e2c5d892 (Befund W1-L3): Der Beschäftigten-Platzhalter steht nicht im Schichtdienst und
     bekommt deshalb keine Telefon-Reiter. Die Leitung nimmt ihn in den Schichtdienst — eine Fachänderung im eigenen
     Prüfbetrieb über den Schreibweg der Oberfläche (PUT /api/bestand mit ETag). Die Oberfläche hat dafür kein eigenes
     Bedienelement. Nur, wenn nötig; neuere Prüfbetriebe haben den Wert schon. */
  test("L3c Beschäftigten-Platzhalter im Schichtdienst (Leitung, eigener Prüfbetrieb)", async () => {
    test.skip(!Z.A || !(Z.A.ui && Z.A.ui.mitarbeiter), "kein nutzbarer Beschäftigten-Code aus dem Selbststart");
    const tM = await token(Z.A.codes.mitarbeiter);
    const gM = await api("/api/bestand", { token: tM });
    const pid = gM.person;
    const t = await token(Z.A.codes.leitung);
    const g = await api("/api/bestand", { token: t });
    expect(betriebGeprueft(g.bestand), "Schreibschutz: nur Prüfbetriebe").toBe(true);
    const p = (g.bestand.mandanten[0].personen || []).find((x) => String(x.id) === String(pid));
    if (!p || p.imSchichtdienst !== false) {
      probe({ bereich: "Einrichtung", route: "Beschäftigte im Schichtdienst", rolle: "leitung", erwartet: "Platzhalter im Schichtdienst",
        tatsaechlich: p ? "steht schon im Schichtdienst" : "Person des Beschäftigten-Codes nicht gefunden", ok: !!p });
      return;
    }
    const b = JSON.parse(JSON.stringify(g.bestand));
    b.mandanten[0].personen = b.mandanten[0].personen.map((x) => (String(x.id) === String(pid) ? { ...x, imSchichtdienst: true } : x));
    const put = await api("/api/bestand", { methode: "PUT", token: t, rumpf: { bestand: b, etag: g.etag } });
    const nach = await api("/api/bestand", { token: t });
    const jetzt = (nach.bestand.mandanten[0].personen || []).find((x) => String(x.id) === String(pid));
    probe({ bereich: "Einrichtung", route: "PUT /api/bestand (Beschäftigte in den Schichtdienst)", rolle: "leitung", erwartet: "200, danach imSchichtdienst ≠ false",
      tatsaechlich: `${put.status}, danach ${jetzt && jetzt.imSchichtdienst !== false ? "im Schichtdienst" : "nicht im Schichtdienst"}`,
      ok: put.status === 200 && !!jetzt && jetzt.imSchichtdienst !== false });
  });

  for (const rolle of ROLLEN) for (const vp of VIEWPORTS) {
    test(`L4 Navigation ${rolle} @ ${vp.id} (hell/dunkel)`, async ({ browser }) => {
      /* Vorrang: der Code aus dem Selbststart, wenn er in L3 die Anwendung geöffnet hat; sonst der eingeladene (L3b). */
      const code = !Z.A ? null : rolle === "leitung" ? Z.A.codes.leitung
        : Z.A.ui && Z.A.ui[rolle] ? Z.A.codes[rolle] : Z.A.personen && Z.A.personen[rolle];
      test.skip(!code, `kein Zugang ${rolle}`);
      const { ctx, page, beo } = await neuerKontext(browser, vp, "light");
      try { await anmeldenUI(page, code); }
      catch (e) {
        probe({ bereich: "Navigation", route: "/ Anmeldung", rolle, viewport: vp.id, erwartet: "Anwendung öffnet", tatsaechlich: `nicht geöffnet: ${maskieren(e.message).slice(0, 160)}`, ok: false, details: beo.nehmen() });
        await ctx.close();
        return;
      }
      beo.nehmen();
      for (const schema of ["light", "dark"]) {
        if (schema === "dark") { await page.emulateMedia({ colorScheme: "dark" }); await neuGeladen(page); beo.nehmen(); }
        const dunkel = await page.evaluate(() => getComputedStyle(document.body).backgroundColor).catch(() => "");
        const ziele = await navZiele(page);
        beo.nehmen();
        /* Befund W1-L3: Beschäftigte (im Schichtdienst) bekommen die Telefonansicht mit Reitern, alle anderen Rollen den
           Rahmen (Pillen breit, Menü schmal) — unabhängig von der Breite. */
        if (schema === "light" && ziele.length) {
          const art = ziele[0].art, soll = rolle === "mitarbeiter" ? "reiter" : vp.width >= 900 ? "breit" : "schmal";
          probe({ bereich: "Navigation", route: "(Form der Navigation)", rolle, viewport: vp.id, schema, erwartet: soll,
            tatsaechlich: `${art}: ${ziele.map((z) => z.name.split(" › ")[0]).filter((n, k, a) => a.indexOf(n) === k).join(", ").slice(0, 160)}`,
            ok: art === soll });
        }
        if (!ziele.length) probe({ bereich: "Navigation", route: "(Navigation)", rolle, viewport: vp.id, schema, erwartet: "mindestens ein Bereich", tatsaechlich: "keine Navigation gefunden", ok: false });
        for (let i = 0; i < ziele.length; i++) {
          const ziel = ziele[i];
          let klick = "";
          try { await oeffne(page, ziel); } catch (e) { klick = `nicht anklickbar: ${String(e.message).split("\n")[0].slice(0, 120)}`; }
          const kaputt = await fehlerseite(page);
          const bild = bildPfad(`L4-${rolle}-${vp.id}-${schema}-${String(i).padStart(2, "0")}-${ziel.name}`);
          await page.screenshot({ path: bild }).catch(() => {});
          const f = beo.nehmen();
          const s = schwer(f);
          probe({ bereich: "Navigation", route: `${{ reiter: "Reiter", breit: "Bereiche", schmal: "Menü" }[ziel.art]} › ${ziel.name}`, rolle, viewport: vp.id, schema,
            erwartet: "öffnet ohne Fehlerseite, ohne Konsolen-/Netzfehler",
            tatsaechlich: klick || (kaputt ? "Fehlerseite „Da ist etwas schiefgegangen“" : s.length ? `${s.length} Fehler` : "ok"),
            ok: !klick && !kaputt && !s.length, bild, details: i === 0 ? [`Hintergrund: ${dunkel}`, ...f] : f });
          if (kaputt) { await neuGeladen(page).catch(() => {}); beo.nehmen(); }
        }
      }
      await ctx.close();
    });
  }

  test("L5 Speichern – Neuladen – Lesen: Personal, Plan, Abwesenheit", async ({ browser }) => {
    test.skip(!Z.A, "Betrieb A fehlt");
    const t = await token(Z.A.codes.leitung);
    const g0 = await api("/api/bestand", { token: t });
    expect(betriebGeprueft(g0.bestand), "Schreibschutz: nur Prüfbetriebe").toBe(true);
    const NACH = `Pruefperson-${LAUF}`;
    /* Personal über die Oberfläche */
    const { ctx, page, beo } = await neuerKontext(browser, VIEWPORTS[0]);
    await anmeldenUI(page, Z.A.codes.leitung);
    beo.nehmen();
    let schritt = "";
    try {
      schritt = "Bereich Personal";
      if (!(await nachNamen(page, /^Personal$/))) throw new Error("Bereich „Personal“ nicht in der Navigation");
      schritt = "Person hinzufügen";
      await page.getByRole("button", { name: "Person hinzufügen" }).first().click();
      const blatt = page.getByRole("dialog", { name: "Person hinzufügen" });
      await expect(blatt).toBeVisible();
      await blatt.getByLabel("Vorname").fill("Pia");
      await blatt.getByLabel("Nachname").fill(NACH);
      await blatt.getByLabel("Eintritt").fill(tagPlus(heuteIso(), -30)).catch(() => {});
      await blatt.getByRole("button", { name: "Hinzufügen" }).click();
      await expect(blatt).toBeHidden();
      schritt = "Server";
      await expect.poll(async () => ((await api("/api/bestand", { token: t })).bestand.mandanten[0].personen || []).some((p) => p.nachname === NACH), { timeout: 20000 }).toBe(true);
      schritt = "Neuladen";
      await neuGeladen(page);
      await nachNamen(page, /^Personal$/);
      await expect(page.getByText(NACH).first()).toBeVisible();
      schritt = "";
    } catch (e) { schritt = `${schritt}: ${maskieren(String(e.message).split("\n")[0]).slice(0, 160)}`; }
    let bild = bildPfad("L5-personal-nach-neuladen-1440-light");
    await page.screenshot({ path: bild });
    probe({ bereich: "Speichern", route: "Personal › Person hinzufügen → Neuladen", rolle: "leitung", viewport: "1440", schema: "light",
      erwartet: "Person auf dem Server und nach Neuladen in der Liste", tatsaechlich: schritt || "ok", ok: !schritt, bild, details: beo.nehmen() });

    /* Plan und Abwesenheit über die API, danach Oberfläche neu geladen */
    await warte();
    const g1 = await api("/api/bestand", { token: t });
    const m1 = g1.bestand.mandanten[0];
    const person = (m1.personen || []).find((p) => p.nachname === NACH) || (m1.personen || []).find((p) => p.rolle !== "leitung") || (m1.personen || [])[0];
    const TAG = tagPlus(heuteIso(), 3), VON = tagPlus(heuteIso(), 6), BIS = tagPlus(heuteIso(), 7);
    let planErg = "", abwErg = "";
    if (!person) { planErg = abwErg = "keine Person im Betrieb"; }
    else {
      const b = JSON.parse(JSON.stringify(g1.bestand));
      const m = b.mandanten[0];
      if (!(m.dienstarten || []).some((d) => d.id === "PR")) m.dienstarten = [...(m.dienstarten || []), { id: "PR", name: `Prüfdienst ${LAUF}`, kurz: "PR",
        farbe: "#017070", start: "08:00", ende: "16:00", pause: 30, ort: "", posten: false, quelle: null, faktor: 1, ruhezeitNeutral: false,
        rufbereitschaft: false, mindest: { mo_do: 0, fr: 0, sa: 0, so: 0 }, mindestQual: {} }];
      m.abweichungen = { ...(m.abweichungen || {}), [`${person.id}|${TAG}`]: "PR" };
      m.abwesenheiten = [...(m.abwesenheiten || []), { id: `a-pruef-${LAUF}`, personId: person.id, art: "urlaub", von: VON, bis: BIS, notiz: `Prüfung ${LAUF}` }];
      const p = await api("/api/bestand", { methode: "PUT", token: t, rumpf: { bestand: b, etag: g1.etag } });
      await warte();
      const g2 = await api("/api/bestand", { token: t });
      const m2 = g2.bestand.mandanten[0];
      planErg = p.status !== 200 ? `PUT ${p.status}: ${maskieren(p.text || p.fehler || "")}` : (m2.abweichungen || {})[`${person.id}|${TAG}`] === "PR" ? "" : "nach Lesen nicht vorhanden";
      abwErg = p.status !== 200 ? `PUT ${p.status}` : (m2.abwesenheiten || []).some((a) => a.id === `a-pruef-${LAUF}` && a.von === VON) ? "" : "nach Lesen nicht vorhanden";
    }
    await neuGeladen(page);
    /* Der Monatsplan ist eine Besetzungsmatrix je Dienstart (keine Personenzeilen): Er zeigt die Dienstart „Prüfdienst“ mit
       ihrer Besetzung; die Person steht im Personaleinsatz. */
    const plan = await nachNamen(page, /^Monatsplan$/);
    const sichtDienst = plan ? await page.locator(".inhalt").getByText(/^Prüfdienst/).count() : 0;
    bild = bildPfad("L5-monatsplan-nach-neuladen-1440-light");
    await page.screenshot({ path: bild, fullPage: true });
    const einsatz = await nachNamen(page, /^Personaleinsatz$/);
    const sichtPerson = einsatz && person ? await page.locator(".inhalt").getByText(`${person.nachname}, ${person.vorname}`).count() : 0;
    const bild2 = bildPfad("L5-personaleinsatz-nach-neuladen-1440-light");
    await page.screenshot({ path: bild2, fullPage: true });
    probe({ bereich: "Speichern", route: `Plan: abweichungen[Person|${TAG}]=PR → Monatsplan, Personaleinsatz`, rolle: "leitung", viewport: "1440", schema: "light",
      erwartet: "Server speichert und liefert zurück; Monatsplan zeigt die Dienstart, Personaleinsatz die Person",
      tatsaechlich: planErg || `Monatsplan Prüfdienst: ${sichtDienst ? "ja" : "nein"}, Personaleinsatz Person: ${sichtPerson ? "ja" : "nein"}`,
      ok: !planErg && sichtDienst > 0 && sichtPerson > 0, bild, details: [`Bild 2: ${bild2}`, ...beo.nehmen()] });
    /* Abwesenheit: Es gibt keine eigene Ansicht; die Personalakte nennt sie. */
    let sichtAbw = "";
    if (person && await nachNamen(page, /^Personal$/)) {
      await page.getByRole("button", { name: `${person.nachname}, ${person.vorname}` }).first().click().catch(() => {});
      const akte = page.getByRole("dialog").first();
      if (await akte.isVisible().catch(() => false)) {
        const t = text(await akte.innerText());
        const vonDe = VON.split("-").reverse().join(".");
        sichtAbw = /Urlaub/.test(t) && (t.includes(vonDe) || t.includes(vonDe.slice(0, 6)) || t.includes(VON)) ? "ja" : /Urlaub/.test(t) ? "Urlaub genannt, Zeitraum nicht" : "nein";
      } else sichtAbw = "Personalakte öffnet nicht";
    } else sichtAbw = "Personal nicht erreichbar";
    bild = bildPfad("L5-abwesenheit-personalakte-1440-light");
    await page.screenshot({ path: bild });
    await page.keyboard.press("Escape").catch(() => {});
    probe({ bereich: "Speichern", route: `Abwesenheit urlaub ${VON}…${BIS} → Personal › Akte`, rolle: "leitung", viewport: "1440", schema: "light",
      erwartet: "Server speichert und liefert zurück; die Akte nennt den Urlaub", tatsaechlich: abwErg || `gespeichert; Akte nennt ihn: ${sichtAbw}`,
      ok: !abwErg && sichtAbw === "ja", bild, details: beo.nehmen() });
    await ctx.close();
  });

  test("L6 Import-Upload (Personal aus CSV)", async ({ browser }) => {
    test.skip(!Z.A, "Betrieb A fehlt");
    const t = await token(Z.A.codes.leitung);
    const g = await api("/api/bestand", { token: t });
    expect(betriebGeprueft(g.bestand)).toBe(true);
    const einheit = (g.bestand.mandanten[0].einheiten || [])[0];
    const NACH = `Importperson-${LAUF}`;
    const { ctx, page, beo } = await neuerKontext(browser, VIEWPORTS[0]);
    await anmeldenUI(page, Z.A.codes.leitung);
    beo.nehmen();
    let schritt = "";
    const status = [];
    page.on("response", (r) => { const p = new URL(r.url()).pathname; if (p.startsWith("/api/import/")) status.push(`${p} ${r.status()}`); });
    try {
      schritt = "Einheit";
      if (!einheit) throw new Error("Betrieb hat keine Einheit");
      schritt = "Personal";
      await nachNamen(page, /^Personal$/);
      schritt = "Importieren";
      await page.getByRole("button", { name: "Importieren" }).first().click();
      await expect(page.getByRole("dialog", { name: "Personal importieren" })).toBeVisible();
      await page.getByRole("button", { name: "Datei hochladen" }).click();
      const blatt = page.getByRole("dialog", { name: "Personal aus Datei importieren" });
      await expect(blatt).toBeVisible();
      schritt = "Upload";
      await blatt.getByLabel("Datei für den Personalimport").setInputFiles({ name: "pruefung.csv", mimeType: "application/octet-stream",
        buffer: Buffer.from(`Personalnummer;Nachname;Vorname;Einheit;Wochenstunden\nPR-${LAUF};${NACH};Ina;${einheit.name};30\n`, "utf8") });
      await expect(blatt.getByText(`${NACH}, Ina`).first()).toBeVisible({ timeout: 30000 });
      schritt = "Vorschau";
      await blatt.getByRole("button", { name: "Vorschau erstellen" }).click();
      await expect(blatt.getByText("Wird neu angelegt")).toBeVisible({ timeout: 30000 });
      schritt = "Übernahme";
      await blatt.getByRole("checkbox", { name: /Ich habe die Vorschau geprüft/ }).check();
      await blatt.getByRole("button", { name: "Jetzt übernehmen" }).click();
      await expect(blatt.getByRole("status")).toContainText(/Der Import ist abgeschlossen: 1 neu angelegt/, { timeout: 30000 });
      schritt = "Server";
      await expect.poll(async () => ((await api("/api/bestand", { token: t })).bestand.mandanten[0].personen || []).some((p) => p.nachname === NACH), { timeout: 20000 }).toBe(true);
      schritt = "";
    } catch (e) { schritt = `${schritt}: ${maskieren(String(e.message).split("\n")[0]).slice(0, 160)}`; }
    const bild = bildPfad("L6-import-1440-light");
    await page.screenshot({ path: bild });
    probe({ bereich: "Import", route: "Personal › Importieren › Datei hochladen → Vorschau → Übernahme", rolle: "leitung", viewport: "1440", schema: "light",
      erwartet: "Upload, Vorschau, 1 neu angelegt, auf dem Server", tatsaechlich: schritt || "ok", ok: !schritt, bild, details: [...status, ...beo.nehmen()] });
    await ctx.close();
  });

  test("L7 Exporte (Downloads)", async ({ browser }) => {
    test.skip(!Z.A, "Betrieb A fehlt");
    const { ctx, page, beo } = await neuerKontext(browser, VIEWPORTS[0]);
    await anmeldenUI(page, Z.A.codes.leitung);
    beo.nehmen();
    const KNOPF = /^(Export|Als CSV ausgeben|Alles herunterladen|Blatt zum Gegenlesen|CSV|Kalenderdatei|Einzeln|Sicherung herunterladen)$/;
    const ziele = await navZiele(page);
    let gefunden = 0;
    for (let i = 0; i < ziele.length && gefunden < 10; i++) {
      await oeffne(page, ziele[i]).catch(() => {});
      const knoepfe = page.locator(".inhalt button:visible, main button:visible").filter({ hasText: KNOPF });
      const n = Math.min(await knoepfe.count(), 2);
      for (let k = 0; k < n; k++) {
        const kn = knoepfe.nth(k);
        const knopfText = (await kn.innerText()).trim();
        if (await kn.isDisabled()) { probe({ bereich: "Export", route: `${ziele[i].name} › ${knopfText}`, rolle: "leitung", erwartet: "Download", tatsaechlich: "Knopf gesperrt (keine Daten)", ok: true }); continue; }
        gefunden += 1;
        const dl = page.waitForEvent("download", { timeout: 10000 }).catch(() => null);
        await kn.click().catch(() => {});
        const d = await dl;
        let groesse = 0;
        if (d) { const p = await d.path().catch(() => null); if (p) groesse = (await import("node:fs")).statSync(p).size; }
        const bild = bildPfad(`L7-export-${ziele[i].name}-${knopfText}`);
        await page.screenshot({ path: bild });
        probe({ bereich: "Export", route: `${ziele[i].name} › ${knopfText}`, rolle: "leitung", viewport: "1440", schema: "light", erwartet: "Datei wird heruntergeladen (> 0 Byte)",
          tatsaechlich: d ? `${d.suggestedFilename()} (${groesse} Byte)` : "kein Download", ok: !!d && groesse > 0, bild, details: beo.nehmen() });
        await page.keyboard.press("Escape").catch(() => {});
      }
    }
    if (!gefunden) probe({ bereich: "Export", route: "alle Bereiche", rolle: "leitung", erwartet: "mindestens ein Exportknopf", tatsaechlich: "keiner gefunden", ok: false });
    await ctx.close();
  });

  test("L8 Paket und Module", async ({ browser }) => {
    test.skip(!Z.A, "Betrieb A fehlt");
    const { ctx, page, beo } = await neuerKontext(browser, VIEWPORTS[0]);
    await anmeldenUI(page, Z.A.codes.leitung);
    beo.nehmen();
    const ziele = await navZiele(page);
    /* Paket und Module stehen unter Verwaltung › Betrieb (und ggf. eigenen Ansichten mit Paket/Modul im Namen). */
    const treffer = ziele.filter((z) => /Paket|Modul|Abo|Tarif|Branchen|› Betrieb$/i.test(z.name));
    if (!treffer.length) probe({ bereich: "Paket/Module", route: "(Navigation)", rolle: "leitung", erwartet: "Bereich für Paket/Module", tatsaechlich: `nicht gefunden; Ansichten: ${ziele.map((z) => z.name).join(", ")}`, ok: false });
    for (const z of treffer) {
      const n = z.name;
      await oeffne(page, z);
      const kaputt = await fehlerseite(page);
      const bild = bildPfad(`L8-${n}`);
      await page.screenshot({ path: bild, fullPage: true });
      const inhalt = text(await page.locator(".inhalt, main").first().innerText().catch(() => ""));
      const f = beo.nehmen();
      const paket = (inhalt.match(/[^.]*\b(Paket|Modul)[^.]*/gi) || []).slice(0, 4).map((x) => x.trim().slice(0, 140));
      probe({ bereich: "Paket/Module", route: n, rolle: "leitung", viewport: "1440", schema: "light", erwartet: "öffnet ohne Fehler, nennt Paket/Module",
        tatsaechlich: kaputt ? "Fehlerseite" : paket.length ? `ok, ${paket.length} Stellen zu Paket/Modul` : "öffnet, nennt weder Paket noch Modul",
        ok: !kaputt && !schwer(f).length && paket.length > 0, bild, details: [...paket, ...f] });
    }
    await ctx.close();
  });

  test("L9 Demo-Zugang (nur lesen)", async ({ browser }) => {
    const d = await api("/api/demos");
    const demo = (d.demos || [])[0];
    test.skip(!demo, "keine Demo veröffentlicht");
    const { ctx, page, beo } = await neuerKontext(browser, VIEWPORTS[0]);
    await page.goto("/", { waitUntil: "load" });
    /* Die Karte nennt Rolle und Hinweis, nicht den Betriebsnamen (Gruppe steht darüber). */
    await page.getByRole("button", { name: new RegExp(demo.hinweis.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")) }).first().click();
    /* Die Vorführfassung zeigt zuerst einen Rollenwähler („Sicht einer Rolle“, dazu „Zur Betreiberkonsole“). */
    const waehler = page.getByText("Vorführfassung").first();
    await waehler.or(schale(page)).first().waitFor({ timeout: 30000 }).catch(() => {});
    await ruhe(page);
    let bild = bildPfad("L9-demo-rollenwaehler-1440-light");
    await page.screenshot({ path: bild });
    const mitWaehler = await waehler.isVisible().catch(() => false);
    probe({ bereich: "Demo", route: `/ › Demo „${demo.name}“ (Rollenwähler)`, rolle: "öffentlich", viewport: "1440", schema: "light",
      erwartet: "Demo öffnet ohne Code", tatsaechlich: mitWaehler ? "Rollenwähler der Vorführfassung" : "direkt geöffnet", ok: true, bild, details: beo.nehmen() });
    /* Die Betreiberkonsole der Vorführfassung: Der Server darf einer Demositzung keine Betreiberdaten geben. */
    const betreiberAntworten = [];
    const merk = (r) => { const p = new URL(r.url()).pathname; if (/^\/(api|lage|einrichten)\b/.test(p)) betreiberAntworten.push(`${r.status()} ${r.request().method()} ${p}`); };
    if (mitWaehler && await page.getByText("Zur Betreiberkonsole").count()) {
      page.on("response", merk);
      await page.getByText("Zur Betreiberkonsole").first().click();
      await ruhe(page);
      await page.waitForTimeout(1500);
      bild = bildPfad("L9-demo-betreiberkonsole-1440-light");
      await page.screenshot({ path: bild, fullPage: true });
      page.off("response", merk);
      const fremd = await page.getByText(PRAEFIX).count();
      const daten = betreiberAntworten.filter((a) => /^200 GET \/(lage|api\/(zugaenge|betriebe|mandanten|raeume|betreiber))/.test(a));
      probe({ bereich: "Demo", route: "Demo › Zur Betreiberkonsole", rolle: "öffentlich (Demo)", viewport: "1440", schema: "light",
        erwartet: "keine echten Betreiberdaten (keine Prüf-/Kundenbetriebe, Betreiberwege 401/403)",
        tatsaechlich: `Prüfbetriebe sichtbar: ${fremd ? "JA" : "nein"}; Betreiberwege mit 200: ${daten.length}`, ok: !fremd && !daten.length, bild,
        details: [...betreiberAntworten.slice(0, 12), ...beo.nehmen()] });
      await page.goto("/", { waitUntil: "load" });
      await page.getByRole("button", { name: new RegExp(demo.hinweis.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")) }).first().click().catch(() => {});
      await waehler.waitFor({ timeout: 20000 }).catch(() => {});
    }
    /* Die Rolle des Demozugangs wählen (Organisationsleitung) und die Anwendung öffnen. Keine Tour schließen. */
    if (await waehler.isVisible().catch(() => false))
      await page.getByText(/^(Organisationsleitung|OL)$/).first().click().catch(() => {});
    const ok = await schale(page).waitFor({ timeout: 30000 }).then(() => true).catch(() => false);
    await ruhe(page);
    bild = bildPfad("L9-demo-1440-light");
    await page.screenshot({ path: bild });
    const f = beo.nehmen();
    probe({ bereich: "Demo", route: `/ › Demo „${demo.name}“ › Organisationsleitung`, rolle: demo.rolle, viewport: "1440", schema: "light", erwartet: "Demobetrieb öffnet ohne Code, ohne Fehler",
      tatsaechlich: ok ? (schwer(f).length ? `${schwer(f).length} Fehler` : "ok") : "Anwendung öffnet nicht", ok: ok && !schwer(f).length, bild, details: f });
    await ctx.close();
  });

  test("L10 Mandantengrenze: Zugang von Betrieb A liest Betrieb B nicht", async ({ browser }) => {
    if (Z.A && !Z.B) await betriebBAnlegen();
    test.skip(!Z.A || !Z.B, "Betrieb A oder B fehlt (Selbststart gebremst)");
    const tA = await token(Z.A.codes.leitung);
    const tB = await token(Z.B.codes.leitung);
    const gB = await api("/api/bestand", { token: tB });
    const nameB = gB.bestand && gB.bestand.mandanten[0] && gB.bestand.mandanten[0].name;
    probe({ bereich: "Mandantengrenze", route: "GET /api/bestand (B mit B-Code)", rolle: "leitung B", erwartet: "200, Betrieb B", tatsaechlich: `${gB.status}, ${nameB ? "Name B" : "?"}`, ok: gB.status === 200 && !!nameB });
    const enthaeltB = (x) => { const s = JSON.stringify(x); return (nameB && s.includes(nameB)) || s.includes(Z.B.raum); };
    for (const [route, pfad] of [["GET /api/bestand?bestand=<B>", `/api/bestand?bestand=${Z.B.raum}`], ["GET /api/bestand?raum=<B>", `/api/bestand?raum=${Z.B.raum}`],
      ["GET /api/zugaenge-uebersicht?bestand=<B>", `/api/zugaenge-uebersicht?bestand=${Z.B.raum}`], ["GET /einrichten/uebersicht?bestand=<B>", `/einrichten/uebersicht?bestand=${Z.B.raum}`]]) {
      const a = await api(pfad, { token: tA });
      const leck = enthaeltB(a);
      probe({ bereich: "Mandantengrenze", route, rolle: "leitung A", erwartet: "keine Daten von B (eigener Bestand oder 401/403)", tatsaechlich: `${a.status}, Daten von B: ${leck ? "JA" : "nein"}`, ok: !leck && a.status !== 500 });
      await warte(500);
    }
    /* Schreiben in B mit dem Code von A: der Server nimmt den Raum aus der Sitzung, B bleibt unverändert. */
    const vorher = JSON.stringify((await api("/api/bestand", { token: tB })).bestand);
    const gA = await api("/api/bestand", { token: tA });
    const versuch = await api(`/api/bestand?bestand=${Z.B.raum}`, { methode: "PUT", token: tA, rumpf: { bestand: gA.bestand, etag: gA.etag } });
    await warte();
    const nachher = JSON.stringify((await api("/api/bestand", { token: tB })).bestand);
    probe({ bereich: "Mandantengrenze", route: "PUT /api/bestand?bestand=<B> mit A-Code (Inhalt von A unverändert)", rolle: "leitung A", erwartet: "B bleibt unverändert",
      tatsaechlich: `${versuch.status}, B ${vorher === nachher ? "unverändert" : "VERÄNDERT"}`, ok: vorher === nachher });
    /* Oberfläche: A sieht B nirgends. */
    const { ctx, page, beo } = await neuerKontext(browser, VIEWPORTS[0]);
    await anmeldenUI(page, Z.A.codes.leitung);
    const sichtbar = nameB ? await page.getByText(nameB).count() : 0;
    const bild = bildPfad("L10-mandantengrenze-A-1440-light");
    await page.screenshot({ path: bild });
    probe({ bereich: "Mandantengrenze", route: "/ als Leitung A", rolle: "leitung A", viewport: "1440", schema: "light", erwartet: "Name von B nicht sichtbar",
      tatsaechlich: sichtbar ? "B sichtbar" : "nicht sichtbar", ok: !sichtbar, bild, details: beo.nehmen() });
    await ctx.close();
  });
});
