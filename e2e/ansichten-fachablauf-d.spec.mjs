/* Fachabläufe der Einstellungen, soweit sie Beschäftigte täglich nutzen und noch nicht belegt waren (18.12.2026, Worker G):
   Kalender-Abo (einrichten, abrufen, neu erzeugen, abschalten, Rechte des Feeds), Verfügbarkeit teilen, Tour-Schalter, Startansicht,
   Abmelden und erneutes Anmelden. Eigener Raum mit dem Testbetrieb „Testladen Eck“, nur erfundene Personen. Nur isoliert und von Hand:

     werkzeug/isoliert.sh --zeit 600 --env E2E_PORT -- node e2e/produktiv-lauf.mjs e2e/ansichten-fachablauf-d.spec.mjs --project=1024x768 --project=390x844 --workers=1 --trace off

     D0  Einrichtung
     D1  Kalender-Abo: einrichten, Feed liefert Kalender, Neuladen, neu erzeugen (alter Verweis tot), fremde Person kann nicht abschalten, entfernen
     D2  Verfügbarkeit teilen: Übersicht zeigt nur frei/belegt (Zwischenablage)
     D3  Tour-Schalter und Startansicht bleiben nach Neuladen; Abmelden und erneutes Anmelden (Beschäftigte)
     D4  Startansicht der Leitung wirkt nach erneutem Anmelden */
import { test, expect, geheZu, anmeldenMitCode } from "./hilfen.mjs";
import { produktivAn } from "./produktiv-schalter.mjs";
import { versatzMs } from "./zeitbasis.mjs";
import { BASIS } from "./umgebung.mjs";
import { api, anmeldenApi, mandant, testbetriebAnlegen, fehlerSammler, warteAufServer, ohneQuerscrollen, sitzungOeffnen } from "./nutzerablauf-hilfen.mjs";

const LEITUNG = "le-p01", MA = "le-p05", MA2 = "le-p06";
const C = {};
let folge = 100;
const sitzung = (browser, projekt, code) => sitzungOeffnen(browser, projekt, code, ++folge, "10.84");
const person = (m, id) => (m.personen || []).find((p) => p.id === id) || {};
const neuLaden = async (s) => { await s.reload({ waitUntil: "load" }); await s.waitForSelector(".m-tabs, .kopfleiste, .tc-kopf", { timeout: 30000 }); await s.waitForTimeout(1500); };
/** Beschäftigte am Telefon: „Mehr“ → „Rechneransicht“ öffnet die volle Schale (Einstellungen). Am Tisch gibt es das nicht. */
async function einstellungen(s) {
  if (await s.locator(".m-tabs button:visible").count()) {
    await geheZu(s, "Mehr"); await s.getByRole("button", { name: /^Rechneransicht/ }).first().click();
    await s.waitForSelector(".kopfleiste, .kopf-menue, .tc-kopf", { timeout: 15000 });
  }
  await geheZu(s, "Einstellungen");
  await expect(s.getByRole("heading", { name: "Einstellungen", level: 1 })).toBeVisible();
}
/** Ruft den Kalenderverweis wie ein Kalenderprogramm ab (ohne Anmeldung). */
async function feed(verweis) {
  const a = await fetch(BASIS + new URL(verweis).pathname, { headers: { "x-forwarded-for": `10.85.${Math.floor(Math.random() * 200)}.${1 + Math.floor(Math.random() * 200)}` } });
  return { status: a.status, text: await a.text().catch(() => ""), typ: a.headers.get("content-type") || "" };
}
async function bereit() {
  if (C.codes) return;
  const e = await testbetriebAnlegen("laden", `ansicht-d-${++C.n || (C.n = 1)}`);
  C.codes = e.codes;
  for (const [k, id] of [["leitungT", LEITUNG], ["maT", MA], ["ma2T", MA2]]) C[k] = await anmeldenApi(C.codes[id]);
}

test.describe("Ansichten-Fachabläufe D", () => {
  test.beforeEach(async ({}, ti) => {
    test.skip(!produktivAn(), "Schalter der produktiven Funktionen nicht gesetzt (nur über e2e/produktiv-lauf.mjs)");
    test.skip(!versatzMs(), "braucht die feste Abnahmeuhr des eigenen Testservers");
    await bereit();
  });

  test("D0 Einrichtung", async () => {
    expect(person(await mandant(C.maT), MA).id).toBe(MA);
    expect(person(await mandant(C.maT), MA2).id).toBe(MA2);
  });

  test("D1 Kalender-Abo: einrichten, Feed, Neuladen, neu erzeugen, Rechte, entfernen", async ({ browser }, ti) => {
    const t = await sitzung(browser, ti.project.name, C.codes[MA]);
    const fehler = fehlerSammler(t.s);
    await einstellungen(t.s);
    await expect(t.s.getByText("Kalender und Weckzeiten")).toBeVisible();
    await t.s.getByRole("button", { name: "Einrichten" }).click();
    await expect(t.s.getByText("Kalender eingerichtet.")).toBeVisible();
    const code = t.s.locator("code").filter({ hasText: "/kalender/feed/" });
    await expect(code).toBeVisible();
    const verweis1 = (await code.textContent()).trim();
    expect(verweis1).toMatch(/\/kalender\/feed\/[\w-]+\.ics$/);
    const f1 = await feed(verweis1);
    expect(f1.status, "der Kalenderfeed antwortet ohne Anmeldung nur mit dem Verweis").toBe(200);
    expect(f1.text).toContain("BEGIN:VCALENDAR");
    expect(f1.text, "keine Adresse im Feed").not.toContain("beispiel.invalid");
    expect((await feed(verweis1.replace(/\/[\w-]+\.ics$/, "/falsch.ics"))).status, "falscher Verweis").toBe(404);
    await ohneQuerscrollen(t.s, "Kalender eingerichtet");
    /* Neuladen: der Verweis steht noch (Server hat ihn) */
    await warteAufServer(C.maT, (m) => !!person(m, MA).kalenderVerweis, true);
    await neuLaden(t.s);
    await einstellungen(t.s);
    await expect(t.s.locator("code").filter({ hasText: "/kalender/feed/" })).toHaveText(verweis1);
    /* Neu erzeugen: der alte Verweis ist sofort tot, der neue gilt */
    await t.s.getByRole("button", { name: "Neu erzeugen" }).click();
    await expect(t.s.getByText("Neuer Verweis erzeugt.")).toBeVisible();
    await expect(t.s.locator("code").filter({ hasText: "/kalender/feed/" })).not.toHaveText(verweis1);
    const verweis2 = (await t.s.locator("code").filter({ hasText: "/kalender/feed/" }).textContent()).trim();
    expect((await feed(verweis1)).status, "alter Verweis nach „Neu erzeugen“").toBe(404);
    expect((await feed(verweis2)).status).toBe(200);
    /* Rechte: eine andere Beschäftigte kann den Feed nicht abschalten (keine Wirkung), der Feed bleibt */
    const geheim2 = new URL(verweis2).pathname.split("/").pop().replace(/\.ics$/, "");
    await api("/kalender/loeschen", { methode: "POST", token: C.ma2T, rumpf: { geheim: geheim2 } });
    expect((await feed(verweis2)).status, "fremdes Abschalten ohne Wirkung").toBe(200);
    expect((await api("/kalender/einrichten", { methode: "POST", rumpf: {} })).status, "ohne Anmeldung").toBe(401);
    /* Entfernen */
    await t.s.getByRole("button", { name: "Entfernen" }).click();
    await expect(t.s.getByText("Kalender abgeschaltet.")).toBeVisible();
    expect((await feed(verweis2)).status, "abgeschalteter Verweis").toBe(404);
    await expect(t.s.getByRole("button", { name: "Einrichten" })).toBeVisible();
    await warteAufServer(C.maT, (m) => !!person(m, MA).kalenderVerweis, false);
    await neuLaden(t.s);
    await einstellungen(t.s);
    await expect(t.s.getByRole("button", { name: "Einrichten" })).toBeVisible();
    await expect(t.s.locator("code").filter({ hasText: "/kalender/feed/" })).toHaveCount(0);
    expect(fehler, "keine Konsolen-, Seiten- oder Netzfehler").toEqual([]);
    await t.cx.close();
  });

  test("D2 Verfügbarkeit teilen: nur frei oder grobe Lage", async ({ browser }, ti) => {
    const t = await sitzung(browser, ti.project.name, C.codes[MA]);
    await t.cx.grantPermissions(["clipboard-read", "clipboard-write"], { origin: BASIS });
    const fehler = fehlerSammler(t.s);
    await einstellungen(t.s);
    await t.s.getByRole("button", { name: "Nächste 14 Tage" }).click();
    await expect(t.s.getByText(/Übersicht in die Zwischenablage kopiert|Kopieren nicht möglich/)).toBeVisible();
    const text = await t.s.evaluate(() => navigator.clipboard.readText().catch(() => ""));
    if (text) {
      expect(text).toContain("Wann ich Zeit habe:");
      const zeilen = text.split("\n").filter((z) => /\s(frei|vormittags|nachmittags|nachts)$/.test(z));
      expect(zeilen.length, "vierzehn Tage").toBe(14);
      const m = await mandant(C.maT);
      for (const da of m.dienstarten || []) expect(text, "keine Dienstart in der Übersicht").not.toContain(da.name);
      expect(text).not.toContain("Testladen");
    } else await expect(t.s.getByText("Wann ich Zeit habe:")).toBeVisible();
    expect(fehler).toEqual([]);
    await t.cx.close();
  });

  test("D4 Startansicht der Leitung: wirkt nach Abmelden und erneutem Anmelden", async ({ browser }, ti) => {
    test.skip(ti.project.name !== "1024x768", "Rechnerschale der Leitung; Tischformat");
    const l = await sitzung(browser, "1024x768", C.codes[LEITUNG]);
    const fehler = fehlerSammler(l.s);
    await geheZu(l.s, "Einstellungen");
    await l.s.getByRole("combobox", { name: "Startansicht" }).selectOption({ label: "Hilfe" });
    await warteAufServer(C.leitungT, (m) => person(m, LEITUNG).startansicht, "hilfe");
    await l.s.getByRole("button", { name: "Abmelden" }).first().click();
    await expect(l.s.locator(".kopfleiste")).toHaveCount(0, { timeout: 15000 });
    await anmeldenMitCode(l.s, C.codes[LEITUNG]);
    await expect(l.s.getByRole("heading", { name: /Hilfe/, level: 1 })).toBeVisible();
    /* zurück auf „Start“: öffnet wieder mit dem Start */
    await geheZu(l.s, "Einstellungen");
    await l.s.getByRole("combobox", { name: "Startansicht" }).selectOption("start");
    await warteAufServer(C.leitungT, (m) => person(m, LEITUNG).startansicht, "start");
    await neuLaden(l.s);
    await expect(l.s.getByRole("heading", { name: /Hilfe/, level: 1 })).toHaveCount(0);
    expect(fehler, "keine Konsolen-, Seiten- oder Netzfehler").toEqual([]);
    await l.cx.close();
  });

  test("D3 Tour-Schalter und Startansicht: Neuladen, erneut anmelden; Abmelden", async ({ browser }, ti) => {
    const t = await sitzung(browser, ti.project.name, C.codes[MA]);
    const fehler = fehlerSammler(t.s);
    await einstellungen(t.s);
    const schalter = t.s.getByRole("switch", { name: "Tour beim Anmelden" });
    const war = (await schalter.getAttribute("aria-checked")) === "true";
    await schalter.click();
    await expect(t.s.getByText(war ? "Tour wird nicht mehr angezeigt." : "Tour wird wieder angezeigt.")).toBeVisible();
    await warteAufServer(C.maT, (m) => !!(person(m, MA).tour || {}).nichtMehr, war);
    const wahl = t.s.getByRole("combobox", { name: "Startansicht" });
    const optionen = await wahl.locator("option").allTextContents();
    expect(optionen.length, "Startansichten zur Wahl").toBeGreaterThan(1);
    await wahl.selectOption({ label: "Hilfe" });
    await expect(t.s.getByText("Startansicht geändert.")).toBeVisible();
    await warteAufServer(C.maT, (m) => person(m, MA).startansicht, "hilfe");
    await neuLaden(t.s);
    await einstellungen(t.s);
    await expect(t.s.getByRole("switch", { name: "Tour beim Anmelden" })).toHaveAttribute("aria-checked", war ? "false" : "true");
    await expect(t.s.getByRole("combobox", { name: "Startansicht" })).toHaveValue("hilfe");
    await ohneQuerscrollen(t.s, "Einstellungen mit Tour");
    /* Abmelden: Anmeldemaske; derselbe Zugangscode meldet wieder an. Die Telefonschale der Beschäftigten öffnet immer mit „Heute“
       (die Startansicht gilt nur für die Rechneransicht, siehe Bericht). */
    await t.s.getByRole("button", { name: "Abmelden" }).first().click();
    await expect(t.s.locator("input").first()).toBeVisible({ timeout: 15000 });
    await expect(t.s.locator(".m-tabs, .kopfleiste")).toHaveCount(0);
    await anmeldenMitCode(t.s, C.codes[MA]);
    await expect(t.s.getByRole("heading", { name: /^Hallo, /, level: 1 })).toBeVisible();
    expect(fehler, "keine Konsolen-, Seiten- oder Netzfehler").toEqual([]);
    await t.cx.close();
  });
});
