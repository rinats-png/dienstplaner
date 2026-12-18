/* ==========================================================================
   LIVE-PRÜFUNG QUERSCHNITT — nur in Prüfbetrieb A aus der Zugangsdatei, KEIN Selbststart (Regeln: docs/acc45/LIVEPRUEFLISTE.md).
   Läuft nach funktionen.live.mjs (Playwright ordnet die Dateien nach Namen).

   Q1  S1  Speichern mit Konfliktschutz: zwei Stände derselben Zelle, der zweite (veraltete) wird abgewiesen
   Q2  Z14 Zugangscode über eine Einladung (nur Link) erzeugen, anmelden, sperren, Anmeldung abgewiesen
   Q3  Z2  Abmelden: Anmeldeseite, Zurück zeigt keine Daten, die alte Sitzung antwortet 401
   Q4  D4  Mitteilungen der Beschäftigten (Glocke; Planänderungen nach der Freigabe aus funktionen.live.mjs)
   Q5  D17 Schnellsuche (Strg K, „Urlaub“ → Anträge)
   Q6  D8  Handbuch: als erledigt markieren und zurück
   Q7  D10 Einstellungen: Dichte „Kompakt“, nach Neuladen erhalten, zurück
   Q8  D9  Geführte Tour (Beschäftigte): starten und schließen
   Q9  D7  Hilfe: Seite und Kopfkarten
   Q10 D11 Telefonschale: kein Querscrollen, Reiter ≥ 24 px
   Q11 D12 PWA: Service Worker, offline neu laden → Lesestand

   Nicht hier: D6 Web-Push (ein Abo ginge an den Push-Dienst des Browsers; im kopflosen Prüfbrowser nicht prüfbar, ohne ein
   echtes Abo anzulegen). Angelegtes trägt LIVEPRUEF- und wird zurückgenommen (Konfliktprobe, Einstellung, Handbuch);
   die Person „LIVEPRUEF-Code-…“ bleibt mit gesperrtem Code stehen.
   ========================================================================== */
import { test, expect } from "@playwright/test";
import { BASIS, VIEWPORTS, api, token, warte, maskieren, merkeGeheim, heuteIso, tagPlus, zugaengeLesen, betriebGeprueft, bildPfad } from "./live-umgebung.mjs";
import { probe, probenRahmen, ruhe, tourZu, text, anmeldenUI, neuGeladen, neuerKontext, schale, beobachten, schwer } from "./live-browser.mjs";

const Z = zugaengeLesen();
const LAUF = (Date.parse(process.env.CENTRIC_LIVE_LAUFSTART || "") || Date.now()).toString(36).slice(-5);
const TELEFON = VIEWPORTS[1];
const BREIT = VIEWPORTS[0];
probenRahmen();

const fehlerText = (e) => maskieren(String(e && e.message).split("\n")[0]).slice(0, 180);
let tL = null;
async function leitung() { if (!tL) tL = await token(Z.A.codes.leitung); return tL; }
async function lesen(tok) { return api("/api/bestand", { token: tok || await leitung() }); }
async function ansicht(page, bereich, name) {
  await page.locator(".bereiche .bpille", { hasText: bereich }).first().click();
  await page.waitForTimeout(200);
  await page.locator(".unterleiste .utab").filter({ hasText: new RegExp(`^${name}(\\s*\\d+)?$`) }).first().click();
  await ruhe(page);
  await tourZu(page);
}
async function bild(page, name) { const p = bildPfad(name); await page.screenshot({ path: p }); return p; }
const reiter = (page, n) => page.locator(".m-tabs button", { hasText: n }).first().click().then(() => ruhe(page));

test.describe("Live-Querschnitt im Prüfbetrieb A", () => {
  test.beforeAll(async () => {
    test.skip(!Z.A || !Z.A.codes.leitung || !Z.A.codes.mitarbeiter, "Prüfbetrieb A mit Leitungs- und Beschäftigtencode fehlt");
    expect(betriebGeprueft((await lesen()).bestand), "Schreibschutz: nur Prüfbetriebe").toBe(true);
  });

  test("Q1 Speichern mit Konfliktschutz (S1)", async () => {
    const t = await leitung();
    const g0 = await lesen(t);
    const ma = g0.bestand.mandanten[0].personen.find((p) => p.rolle === "mitarbeiter");
    const TAG = tagPlus(heuteIso(), 50), KEY = `${ma.id}|${TAG}`;
    const mit = (g, wert) => { const b = JSON.parse(JSON.stringify(g.bestand)); const m = b.mandanten[0]; m.abweichungen = { ...(m.abweichungen || {}) };
      if (wert === undefined) delete m.abweichungen[KEY]; else m.abweichungen[KEY] = wert; return b; };
    /* Fenster 1 und 2 lesen denselben Stand; 1 speichert S, 2 danach mit dem alten Stand N. */
    const p1 = await api("/api/bestand", { methode: "PUT", token: t, rumpf: { bestand: mit(g0, "S"), etag: g0.etag } });
    await warte();
    const p2 = await api("/api/bestand", { methode: "PUT", token: t, rumpf: { bestand: mit(g0, "N"), etag: g0.etag } });
    await warte();
    const g1 = await lesen(t);
    const wert = (g1.bestand.mandanten[0].abweichungen || {})[KEY];
    probe({ bereich: "Speichern", route: `PUT /api/bestand zweimal mit demselben ETag, Zelle ${TAG}`, rolle: "leitung", erwartet: "erste 200, zweite 409 (Konflikt), Wert bleibt S",
      tatsaechlich: `${p1.status}, ${p2.status}${p2.fehler ? ` (${maskieren(p2.fehler)})` : ""}, Wert ${JSON.stringify(wert)}`, ok: p1.status === 200 && p2.status === 409 && wert === "S" });
    /* Rücknahme */
    const p3 = await api("/api/bestand", { methode: "PUT", token: t, rumpf: { bestand: mit(g1, undefined), etag: g1.etag } });
    await warte();
    const rest = ((await lesen(t)).bestand.mandanten[0].abweichungen || {})[KEY];
    probe({ bereich: "Speichern", route: "PUT /api/bestand Rücknahme mit aktuellem ETag", rolle: "leitung", erwartet: "200, Zelle wieder leer",
      tatsaechlich: `${p3.status}, Wert ${JSON.stringify(rest)}`, ok: p3.status === 200 && rest === undefined });
  });

  test("Q2 Zugangscode über Einladung, Sperre (Z14)", async ({ browser }) => {
    const NACH = `LIVEPRUEF-Code-${LAUF}`;
    const { ctx, page, beo } = await neuerKontext(browser, BREIT);
    await anmeldenUI(page, Z.A.codes.leitung);
    beo.nehmen();
    let s = "", link = "";
    try {
      s = "Person anlegen";
      await ansicht(page, "Team", "Personal");
      await page.getByRole("button", { name: "Person hinzufügen" }).first().click();
      const blatt = page.getByRole("dialog", { name: "Person hinzufügen" });
      await blatt.getByLabel("Vorname").fill("Uli");
      await blatt.getByLabel("Nachname").fill(NACH);
      await blatt.getByRole("button", { name: "Hinzufügen" }).click();
      await expect(blatt).toBeHidden();
      s = "Einladung ausstellen";
      await page.waitForTimeout(1500);
      const wahl = page.getByRole("combobox", { name: "Person für die Einladung" });
      const opt = await wahl.locator("option", { hasText: NACH }).first().getAttribute("value");
      await wahl.selectOption(opt);
      await page.getByRole("button", { name: "Einladung ausstellen" }).click();
      const best = page.getByLabel("Eigener Zugangscode");
      if (await best.waitFor({ timeout: 4000 }).then(() => true).catch(() => false)) {
        await best.fill(Z.A.codes.leitung);
        await page.getByRole("button", { name: "Einladung ausstellen" }).click();
      }
      const l = page.locator("code[data-link]").first();
      await l.waitFor({ timeout: 15000 });
      link = (await l.innerText()).trim();
      merkeGeheim(link, (await page.locator("code[data-einladung]").first().innerText()).trim());
      s = "";
    } catch (e) { s = `${s}: ${fehlerText(e)}`; }
    /* kein Bild, solange Einladung und Link sichtbar sind */
    probe({ bereich: "Zugang", route: "Team › Personal › Zugang einladen (Link)", rolle: "leitung", viewport: "1440", erwartet: "Einladungslink ausgestellt, kein Mailversand",
      tatsaechlich: s || (link.startsWith(BASIS) ? "Link ausgestellt" : "Link fremd"), ok: !s && link.startsWith(BASIS), details: beo.nehmen() });
    await ctx.close();
    test.skip(!link, "keine Einladung");
    /* Einlösen in einem fremden Browser → persönlicher Zugangscode */
    const k = await neuerKontext(browser, TELEFON);
    let code = "";
    try {
      await k.page.goto(link.replace(BASIS, ""), { waitUntil: "load" });
      const knopf = k.page.getByRole("button", { name: "Einladung einlösen" });
      if (await knopf.waitFor({ timeout: 15000 }).then(() => true).catch(() => false)) await knopf.click();
      const c = k.page.locator("code[data-zugangscode]").first();
      await c.waitFor({ timeout: 20000 });
      code = (await c.innerText()).trim();
      merkeGeheim(code);
    } catch (e) { code = ""; s = fehlerText(e); }
    probe({ bereich: "Zugang", route: "Einladungslink › Einlösen", rolle: "öffentlich", viewport: "390", erwartet: "persönlicher Zugangscode",
      tatsaechlich: s || (code ? "Code erhalten" : "kein Code"), ok: !!code, details: k.beo.nehmen() });
    await k.ctx.close();
    test.skip(!code, "kein Code");
    await warte();
    const vorher = await api("/api/anmelden", { methode: "POST", rumpf: { zugangscode: code } });
    probe({ bereich: "Zugang", route: "POST /api/anmelden mit dem neuen Code", rolle: "mitarbeiter (neu)", erwartet: "200 mit Sitzung", tatsaechlich: String(vorher.status), ok: vorher.status === 200 && !!vorher.token });
    if (vorher.token) merkeGeheim(vorher.token);
    await warte();
    const sp = await api("/api/zugang-sperren", { methode: "POST", token: await token(Z.A.codes.leitung), rumpf: { code } });
    await warte();
    const nachher = await api("/api/anmelden", { methode: "POST", rumpf: { zugangscode: code } });
    const alt = vorher.token ? await api("/api/bestand", { token: vorher.token }) : { status: 0 };
    probe({ bereich: "Zugang", route: "POST /api/zugang-sperren (nur dieser Code) → Anmeldung", rolle: "leitung", erwartet: "Sperre 200; Anmeldung abgewiesen; alte Sitzung 401",
      tatsaechlich: `Sperre ${sp.status}, Anmeldung ${nachher.status}, alte Sitzung ${alt.status}`, ok: sp.status === 200 && nachher.status >= 400 && !nachher.token && alt.status === 401 });
  });

  test("Q3 Abmelden, Sitzungsende (Z2)", async ({ browser }) => {
    const { ctx, page, beo } = await neuerKontext(browser, TELEFON);
    let tok = null;
    page.on("request", (r) => { const a = r.headers().authorization; if (a && /^Bearer /.test(a) && new URL(r.url()).pathname === "/api/bestand") { tok = a.slice(7); merkeGeheim(tok); } });
    await anmeldenUI(page, Z.A.codes.mitarbeiter);
    beo.nehmen();
    let s = "";
    try {
      await reiter(page, "Mehr");
      await page.getByRole("button", { name: "Abmelden" }).click();
      await page.locator("#code").or(page.getByRole("button", { name: "Ich habe einen Zugangscode" })).first().waitFor({ timeout: 20000 });
    } catch (e) { s = fehlerText(e); }
    await page.goBack().catch(() => {});
    await ruhe(page);
    const schaleDa = await schale(page).isVisible().catch(() => false);
    const alt = tok ? await api("/api/bestand", { token: tok }) : { status: 0 };
    probe({ bereich: "Zugang", route: "Mehr › Abmelden → Zurück im Browser", rolle: "mitarbeiter", viewport: "390", erwartet: "Anmeldeseite; Zurück zeigt keine Anwendung; alte Sitzung 401",
      tatsaechlich: s || `Anwendung nach Zurück: ${schaleDa ? "JA" : "nein"}; alte Sitzung ${alt.status}`, ok: !s && !schaleDa && alt.status === 401,
      bild: await bild(page, "Q3-abgemeldet-390"), details: beo.nehmen() });
    await ctx.close();
  });

  test("Q4 Mitteilungen der Beschäftigten (D4)", async ({ browser }) => {
    const { ctx, page, beo } = await neuerKontext(browser, TELEFON);
    await anmeldenUI(page, Z.A.codes.mitarbeiter);
    beo.nehmen();
    let s = "", liste = "";
    try {
      /* Telefonschale: Mehr › Mitteilungen (die Karte auf „Heute“ springt zum Ziel der neuesten Mitteilung) */
      await reiter(page, "Mehr");
      await page.getByRole("button", { name: /^Mitteilungen/ }).first().click();
      await ruhe(page);
      liste = text(await page.getByRole("dialog").first().innerText().catch(async () => page.locator("main").innerText()));
    } catch (e) { s = fehlerText(e); }
    /* F12 in funktionen.live.mjs nimmt im freigegebenen Monat die Einteilungen am 11. und 14. des Folgemonats zurück: Das
       löst je eine Mitteilung „Dienst am TT.MM. geändert“ an die Beschäftigten aus. */
    const fm = (() => { const m = Number(heuteIso().slice(5, 7)); return String(m === 12 ? 1 : m + 1).padStart(2, "0"); })();
    const plan = new RegExp(`Dienst am (11|14)\\.${fm}\\. geändert`).test(liste);
    probe({ bereich: "Mitteilungen", route: "Glocke › Mitteilungen", rolle: "mitarbeiter", viewport: "390", erwartet: "Mitteilung „Dienst am … geändert“ aus F12 dieses Laufs",
      tatsaechlich: s || (plan ? `ja: ${liste.slice(0, 140)}` : `keine Planmitteilung: ${liste.slice(0, 140)}`), ok: !s && plan, bild: await bild(page, "Q4-mitteilungen-390"), details: beo.nehmen() });
    await ctx.close();
  });

  test("Q5–Q9 Schnellsuche, Handbuch, Einstellungen, Tour, Hilfe (D17, D8, D10, D9, D7)", async ({ browser }) => {
    const { ctx, page, beo } = await neuerKontext(browser, BREIT);
    await anmeldenUI(page, Z.A.codes.leitung);
    beo.nehmen();
    /* D17: einmal über den Namen der Ansicht, einmal über das Fachwort aus der Liveprüfliste */
    const suche = async (wort) => {
      await page.keyboard.press("Control+k");
      const feld = page.getByRole("dialog").getByRole("textbox").or(page.getByRole("dialog").getByRole("combobox")).first();
      await feld.fill(wort);
      await page.waitForTimeout(600);
      const leer = await page.getByRole("dialog").getByText(/Nichts gefunden/).count();
      await page.keyboard.press(leer ? "Escape" : "Enter");
      await ruhe(page);
      return { leer: leer > 0, h: text(await page.locator("main h1").first().innerText()) };
    };
    for (const [wort, ziel] of [["Anträge", /Antr/], ["Urlaub", /Antr/]]) {
      let s = "", e = { leer: false, h: "" };
      try { e = await suche(wort); } catch (x) { s = fehlerText(x); }
      probe({ bereich: "Schnellsuche", route: `Strg K › „${wort}“ › Eingabe`, rolle: "leitung", viewport: "1440", erwartet: "Sprungziel öffnet Anträge",
        tatsaechlich: s || (e.leer ? "„Nichts gefunden“" : `Ansicht „${e.h}“`), ok: !s && !e.leer && ziel.test(e.h), bild: await bild(page, `Q5-schnellsuche-${wort}`), details: beo.nehmen() });
      await page.keyboard.press("Escape").catch(() => {});
    }
    let s = "";
    /* D8 */
    const zaehler = async () => (text(await page.locator("main").innerText()).match(/(\d+) von (\d+) als erledigt markiert/) || [])[1];
    s = ""; let a = null, b = null, c = null;
    try {
      await ansicht(page, "Heute", "Handbuch");
      const kachel = page.locator("main").getByRole("button").filter({ hasText: /\S/ }).nth(0);
      if (!(await page.getByRole("button", { name: "Als erledigt markieren" }).count())) await kachel.click();
      await ruhe(page);
      a = await zaehler();
      await page.getByRole("button", { name: "Als erledigt markieren" }).first().click();
      await page.waitForTimeout(500); b = await zaehler();
      await page.getByRole("button", { name: "Als ungelesen markieren" }).first().click();
      await page.waitForTimeout(500); c = await zaehler();
    } catch (e) { s = fehlerText(e); }
    probe({ bereich: "Handbuch", route: "Heute › Handbuch › Als erledigt markieren / ungelesen", rolle: "leitung", viewport: "1440", erwartet: "Zähler +1, danach wieder wie vorher",
      tatsaechlich: s || `${a} → ${b} → ${c}`, ok: !s && a !== undefined && Number(b) === Number(a) + 1 && c === a, bild: await bild(page, "Q6-handbuch"), details: beo.nehmen() });
    /* D10 */
    const gewaehlt = async (n) => { const x = page.locator("main").getByRole("button", { name: n, exact: true }).or(page.locator("main").getByRole("tab", { name: n, exact: true })).or(page.locator("main").getByRole("radio", { name: n, exact: true })).first();
      return (await x.getAttribute("aria-pressed")) === "true" || (await x.getAttribute("aria-selected")) === "true" || (await x.getAttribute("aria-checked")) === "true"; };
    const waehle = (n) => page.locator("main").getByRole("button", { name: n, exact: true }).or(page.locator("main").getByRole("tab", { name: n, exact: true })).or(page.locator("main").getByRole("radio", { name: n, exact: true })).first().click();
    s = ""; let nachLaden = false, zurueck = false;
    try {
      await ansicht(page, "Verwaltung", "Einstellungen");
      await waehle("Kompakt");
      await page.waitForTimeout(1500);
      await neuGeladen(page);
      await ansicht(page, "Verwaltung", "Einstellungen");
      nachLaden = await gewaehlt("Kompakt");
      await waehle("Komfortabel");
      await page.waitForTimeout(1500);
      zurueck = await gewaehlt("Komfortabel");
    } catch (e) { s = fehlerText(e); }
    probe({ bereich: "Einstellungen", route: "Verwaltung › Einstellungen › Dichte Kompakt → Neuladen → Komfortabel", rolle: "leitung", viewport: "1440",
      erwartet: "Kompakt nach Neuladen erhalten, danach zurückgestellt", tatsaechlich: s || `nach Neuladen kompakt: ${nachLaden}; zurück: ${zurueck}`, ok: !s && nachLaden && zurueck,
      bild: await bild(page, "Q7-einstellungen"), details: beo.nehmen() });
    /* D9 am Rechner: Heute › Ablauf › Rundgang starten */
    s = ""; let tourL = false, zuL = false, rolleL = 0;
    try {
      await ansicht(page, "Heute", "Ablauf");
      await page.getByRole("button", { name: "Rundgang starten" }).click();
      const ueb = page.getByRole("button", { name: "Überspringen", exact: true }).first();
      tourL = await ueb.waitFor({ timeout: 10000 }).then(() => true).catch(() => false);
      rolleL = tourL ? await page.getByRole("dialog").count() : 0;
      if (tourL) await ueb.click();
      zuL = await ueb.waitFor({ state: "hidden", timeout: 8000 }).then(() => true).catch(() => false);
    } catch (e) { s = fehlerText(e); }
    probe({ bereich: "Tour", route: "Heute › Ablauf › Rundgang starten → schließen", rolle: "leitung", viewport: "1440", erwartet: "Tour startet und lässt sich schließen",
      tatsaechlich: s || `gestartet: ${tourL}, geschlossen: ${zuL}`, ok: !s && tourL && zuL, bild: await bild(page, "Q8-tour-1440"),
      details: [`Dialogrolle während der Tour: ${rolleL ? "ja" : "nein"}`, ...beo.nehmen()] });
    /* D7 */
    s = ""; let karten = 0, ziel = "";
    try {
      await ansicht(page, "Heute", "Hilfe");
      karten = await page.locator("main").getByRole("button").count();
      ziel = text(await page.locator("main h1").first().innerText());
    } catch (e) { s = fehlerText(e); }
    const fH = beo.nehmen();
    probe({ bereich: "Hilfe", route: "Heute › Hilfe", rolle: "leitung", viewport: "1440", erwartet: "Hilfe lädt ohne Fehler, Bedienelemente vorhanden",
      tatsaechlich: s || `„${ziel}“, ${karten} Knöpfe, Fehler ${schwer(fH).length}`, ok: !s && karten >= 3 && !schwer(fH).length, bild: await bild(page, "Q9-hilfe"), details: fH });
    await ctx.close();
    /* D9 (Beschäftigte, Telefon) */
    const k = await neuerKontext(browser, TELEFON);
    await anmeldenUI(k.page, Z.A.codes.mitarbeiter);
    k.beo.nehmen();
    s = ""; let tour = false, zu = false;
    try {
      await reiter(k.page, "Mehr");
      await k.page.getByRole("button", { name: /^Rundgang wiederholen/ }).click();
      const ueb = k.page.getByRole("button", { name: "Überspringen", exact: true }).first();
      tour = await ueb.waitFor({ timeout: 10000 }).then(() => true).catch(() => false);
      if (tour) await ueb.click();
      zu = await ueb.waitFor({ state: "hidden", timeout: 8000 }).then(() => true).catch(() => false);
    } catch (e) { s = fehlerText(e); }
    probe({ bereich: "Tour", route: "Mehr › Rundgang wiederholen → schließen", rolle: "mitarbeiter", viewport: "390", erwartet: "Tour startet und lässt sich schließen",
      tatsaechlich: s || `gestartet: ${tour}, geschlossen: ${zu}`, ok: !s && tour && zu, bild: await bild(k.page, "Q8-tour-390"), details: k.beo.nehmen() });
    await k.ctx.close();
  });

  test("Q10 Telefonschale (D11)", async ({ browser }) => {
    const { ctx, page, beo } = await neuerKontext(browser, TELEFON);
    await anmeldenUI(page, Z.A.codes.mitarbeiter);
    beo.nehmen();
    for (const n of ["Heute", "Plan", "Anliegen", "Mehr"]) {
      let s = "", quer = 0, klein = [];
      try {
        await reiter(page, n);
        quer = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
        klein = await page.locator(".m-tabs button").evaluateAll((l) => l.map((b) => b.getBoundingClientRect()).filter((r) => r.width < 24 || r.height < 24).map((r) => `${Math.round(r.width)}×${Math.round(r.height)}`));
      } catch (e) { s = fehlerText(e); }
      probe({ bereich: "Telefonschale", route: `Reiter ${n}`, rolle: "mitarbeiter", viewport: "390", erwartet: "kein Querscrollen, Reiter ≥ 24 px",
        tatsaechlich: s || `Überstand ${quer} px, kleine Reiter ${klein.length}`, ok: !s && quer <= 1 && !klein.length, bild: await bild(page, `Q10-${n}-390`), details: beo.nehmen() });
    }
    await ctx.close();
  });

  test("Q11 PWA, Offline-Lesestand (D12)", async ({ browser }) => {
    const ctx = await browser.newContext({ viewport: { width: TELEFON.width, height: TELEFON.height }, locale: "de-DE", timezoneId: "Europe/Berlin",
      serviceWorkers: "allow", reducedMotion: "reduce" });
    const page = await ctx.newPage();
    page.setDefaultTimeout(15000);
    const beo = beobachten(page);
    await anmeldenUI(page, Z.A.codes.mitarbeiter);
    beo.nehmen();
    let s = "", sw = false, offen = false, hinweis = "";
    try {
      sw = await page.evaluate(() => Promise.race([navigator.serviceWorker.ready.then(() => true), new Promise((r) => setTimeout(() => r(false), 15000))]));
      /* Der Service Worker legt den Bestand erst ab, wenn er die Seite steuert: einmal mit Netz neu laden (zweiter Besuch). */
      await page.reload({ waitUntil: "load" });
      await schale(page).waitFor({ timeout: 30000 });
      await ruhe(page);
      await page.waitForTimeout(2000);
      await ctx.setOffline(true);
      await page.reload({ waitUntil: "load" }).catch(() => {});
      offen = await schale(page).waitFor({ timeout: 20000 }).then(() => true).catch(() => false);
      /* Offlineleiste (src/ansichten/speicherlage.jsx): „Keine Verbindung — Der Plan ist lesbar …“ */
      const leiste = page.getByRole("status").filter({ hasText: "Keine Verbindung" }).first();
      hinweis = (await leiste.waitFor({ timeout: 20000 }).then(() => true).catch(() => false)) ? text(await leiste.innerText()).slice(0, 120) : "";
    } catch (e) { s = fehlerText(e); }
    const p = bildPfad("Q11-offline-390");
    await page.screenshot({ path: p }).catch(() => {});
    await ctx.setOffline(false);
    probe({ bereich: "PWA", route: "Service Worker → offline → Neuladen", rolle: "mitarbeiter", viewport: "390", erwartet: "Service Worker aktiv; offline zeigt die Anwendung den Lesestand mit Hinweis",
      tatsaechlich: s || `SW ${sw ? "aktiv" : "nicht aktiv"}; Anwendung offline ${offen ? "sichtbar" : "nicht sichtbar"}; Hinweis „${hinweis}“`, ok: !s && sw && offen && !!hinweis, bild: p,
      details: beo.nehmen().filter((x) => !/netz: net::ERR_INTERNET_DISCONNECTED/.test(x)) });
    await ctx.close();
  });
});
