/* W69 (Koordinator 04.12.2026): Browser-E2E und WCAG-Prüfung der heute dunkel gebauten Oberflächen gegen den lokalen Testserver
   e2e/dunkel-testumgebung.mjs (Produktions-Einstieg server.mjs, Wegwerfablage, nur synthetische Daten aus e2e/dunkel-seed.mjs,
   CENTRIC_LOHN_FREIGABE_PERSON=true nur in diesem Kindprozess). Je Fläche eine positive und eine negative Sichtprüfung; axe wie in
   der wcag-matrix (WCAG 2.2 AA, serious/critical rot) bei 320/390/768/1440 px, hell und dunkel, auf der geöffneten Fläche.

   1. Monatsabschluss: Hinweis und Verlaufsvermerk „Selbstfreigaben“ (R9) — Leitung und zweite Leitung (zweite Freigabe) ja;
      Beschäftigte und Betriebsrat nein (keine Ansicht, und der Bestand ihrer Rolle trägt weder Verlauf noch Zahl).
   2. Lohnfreigabe-Einzelrecht (W59/W62/W65): Es gibt KEINE eigene Freigabeansicht in der Oberfläche; die Freigabeansicht ist der
      Serverweg POST /api/lohnfreigabe-freigabeansicht. Geprüft: Betreiber mit zweitem Faktor sieht die wartende Vergabe ohne Kontakt
      (Meldung), die verfallene nur als 409 ohne Namen; ohne Faktor, als Leitung: 403. In der Oberfläche: der Betreiberhinweis in
      „Selbststarts“ (Spur „lohnfreigabe“, ohne Namen); die Leitung hat diese Ansicht nicht.
   3. B3-2 Übergang der Zugänge (W61): Karte „Gemeinsame Zugangscodes“ (Tag 75 von 60, fällig) und die Mitteilung an die Leitung.
      Gegenprobe: Planung (gleicher Betrieb) und Leitung von Betrieb B (gemeinsamer Code, aber kein Übergang) sehen keine Karte. Einen
      eigenen Lagehinweis der Betreiberkonsole gibt es nicht (GET /lage liefert `uebergang` nur als Daten).
   4. Ablaufhinweis des Verwalterschlüssels (W55) in „Selbststarts“: ohne Schlüssel „keiner aktiv“; Schlüssel mit 10 Tagen →
      „Erneuerung fällig“ und Hinweis; ein weiterer mit 90 Tagen → kein Hinweis mehr.
   5. Stempel-Prüffall bei geteilter Schicht (Nr. 3): „zweites Stempelpaar des geteilten Dienstes — Ist-Zeit zur Prüfung“ unter
      Stempelbefunde für die Leitung; der gültige zweite Abschnitt am Folgetag ist kein Prüffall; Beschäftigte und Betriebsrat haben
      die Ansicht nicht.
   W72: Seit W72 gibt es die Oberfläche der Betreiberfreigabe in „Selbststarts“ (Liste ohne Namen, Öffnen nur „wartet“, Freigeben mit
      Kontoadresse und Ausweis, Ablehnen; verfallen ohne Öffnen und ohne Daten) — eigener Block am Ende, axe auf Liste und Ansicht.
   W73 (Flächen aus W71, Schalter CENTRIC_LOHNARTEN_EDITOR und CENTRIC_SCHICHTMODELL_WIRKUNG[_AB] nur im Kindprozess):
      S6 Regeleditor der Zuschläge in den Abrechnungsdaten (Leitung ändert, Verlauf zeigt den Eintrag; Planung kein Editor und 403;
      Beschäftigte nichts); Z11 Warnung bei mehr als einem Betreibercode in „Selbststarts“ (zwei Codes ja, nach dem Sperren des
      zweiten nein — deshalb ganz am Ende); P6 (3) /einrichten/wirkungsbeginn mit Nachweis „Name (Rolle)“ aus der Sitzung.
   Gegen einen fremden Container (Staging-Gate) gibt es die Testumgebung nicht: dann übersprungen. */
import { test, expect, anmeldenMitCode, geheZu, axePruefen } from "./hilfen.mjs";
import { dunkelUmgebung, DUNKEL_PROJEKT } from "./dunkel-testumgebung.mjs";
import { LF_WARTET, LF_VERFALLEN, LF_FREIGABE, PF3_ADRESSE, W73_RAUM, W73_LEITUNG, w73Bestand, GETEILT_PRUEF_TAG, GETEILT_OK_TAG, DUNKEL_ABSCHLUSS_YM } from "./dunkel-seed.mjs";
import { jetzt } from "./zeitbasis.mjs";
import { hotp, base32Dekodieren, schrittZu } from "../server/lib/zweifaktor.mjs";
import { SELBSTFREIGABE_HINWEIS, SELBSTFREIGABE_VERMERK } from "../server/lib/monatsabschluss.mjs";
import { EIGENKONTAKT_MELDUNG } from "../server/lib/lohnfreigabe-eigenkontakt.mjs";
import { MARKIERUNG_TEXT } from "../src/stempelvorgang.js";
import { baueLeerenBetrieb } from "../server/lib/leerbetrieb.mjs";
import { personenAngleichen } from "../server/lib/gestalt.mjs";

const U = dunkelUmgebung();
test.use({ baseURL: U ? U.basis : undefined });
test.describe.configure({ mode: "serial", timeout: 240_000 });
test.beforeEach(async ({}, testInfo) => {
  test.skip(testInfo.project.name !== DUNKEL_PROJEKT, "Breite und Thema setzt die Spec selbst; ein Projekt genügt");
  test.skip(!U, "Keine Testumgebung der dunklen Flächen (fremder Container oder Echtserver-Modus)");
});

const BREITEN = Object.freeze([{ width: 320, height: 640 }, { width: 390, height: 844 }, { width: 768, height: 1024 }, { width: 1440, height: 900 }]);
const LAGE_TEXT = "Recht zur Lohnfreigabe vergeben oder entzogen";
const UEBERGANG_TITEL = "Gemeinsame Zugangscodes: bitte auf persönliche Zugänge umstellen";
const code = (k) => { if (!U || !U.codes[k]) throw new Error(`Kein Zugang ${k} der Testumgebung`); return U.codes[k]; };

let xff = 0;
async function api(pfad, { methode = "GET", rumpf, token } = {}) {
  xff += 1;
  const a = await fetch(U.basis + pfad, { method: methode, headers: { "content-type": "application/json",
    "x-forwarded-for": `10.69.${Math.floor(xff / 250) % 250}.${(xff % 250) + 1}`, ...(token ? { authorization: `Bearer ${token}` } : {}) },
  body: methode === "GET" ? undefined : JSON.stringify(rumpf || {}) });
  const text = await a.text();
  let d = {}; try { d = JSON.parse(text); } catch { /* kein JSON */ }
  return { status: a.status, text, d };
}
const token = async (k) => { const r = await api("/api/anmelden", { methode: "POST", rumpf: { zugangscode: code(k) } }); expect(r.status, `Anmeldung ${k}`).toBe(200); return r.d.token; };

async function themaSetzen(page, thema) {
  await page.emulateMedia({ colorScheme: thema === "dunkel" ? "dark" : "light" });
  await expect.poll(() => page.evaluate(() => document.documentElement.getAttribute("data-thema"))).toBe(thema);
}
/** axe auf der geöffneten Fläche bei allen Breiten, hell und dunkel; Funde gesammelt, am Ende gemeinsam gemeldet. Die Fläche muss
    bei jeder Breite sichtbar bleiben (`da`). Danach wieder 1024 × 768, hell. */
async function axeMatrix(page, testInfo, flaeche, da) {
  const befunde = [];
  for (const b of BREITEN) {
    await page.setViewportSize(b);
    await page.evaluate(() => new Promise((r) => { window.scrollTo(0, 0); requestAnimationFrame(() => requestAnimationFrame(r)); }));
    await expect(da, `${flaeche} bei ${b.width} px sichtbar`).toBeVisible();
    for (const thema of ["hell", "dunkel"]) {
      await themaSetzen(page, thema);
      try { await axePruefen(page, testInfo, `w69-${flaeche}-${b.width}-${thema}`); }
      catch (e) { befunde.push(`${b.width} ${thema}: ${String(e.message).split("\n").filter((z) => /serious|critical/.test(z)).join(" / ").slice(0, 600)}`); }
    }
  }
  await themaSetzen(page, "hell");
  await page.setViewportSize({ width: 1024, height: 768 });
  expect(befunde, `axe ${flaeche}:\n${befunde.join("\n")}`).toEqual([]);
}
/** Ist ein Navigationseintrag für die Ansicht vorhanden (Seitenleiste bei 1024 px)? */
async function hatAnsicht(page, name) {
  const menue = page.locator(".kopf-menue:visible").first();
  if (await menue.count() && !(await page.locator(".seitenleiste.offen").count())) { await menue.click(); await page.waitForTimeout(300); }
  return page.locator(".seitenleiste .slink").filter({ hasText: new RegExp(`^\\s*${name.replace(/[()]/g, "\\$&")}\\s*\\d*\\s*$`) }).count();
}
/** Postfach der Kopfzeile öffnen (Blatt „Mitteilungen“, src/ansichten/nachrichten.jsx). */
async function postfach(page) {
  await page.getByRole("button", { name: /^Mitteilungen/ }).first().click();
  await expect(page.getByRole("dialog", { name: "Mitteilungen" })).toBeVisible();
}
async function zuStempelbefunden(page, { vormonat }) {
  if (vormonat) {
    await geheZu(page, "Monatsplan");
    await page.getByRole("group", { name: "Zeitraum wechseln" }).getByRole("button", { name: "Zurück" }).first().click();
  }
  await geheZu(page, "Abrechnungsdaten");
  await page.getByRole("radio", { name: "Stempelbefunde" }).or(page.getByRole("button", { name: "Stempelbefunde" }))
    .or(page.getByRole("tab", { name: "Stempelbefunde" })).first().click();
}

/* Zweiter Faktor des Betreibercodes „betreiberFaktor“: in W69-2 eingerichtet, in W72 weiter benutzt (serielle Reihenfolge). */
let faktorGeheimnis = null;
let letzterSchritt = 0;
/** Nächster ungenutzter Zeitschritt im erlaubten Fenster (±1); sonst bis zum nächsten Schritt warten. Jeder Code gilt nur einmal. */
async function frisch() {
  if (!faktorGeheimnis) throw new Error("Zweiter Faktor noch nicht eingerichtet (W69-2 zuerst)");
  const s = Math.max(letzterSchritt + 1, schrittZu(jetzt().getTime()) - 1);
  while (s > schrittZu(jetzt().getTime()) + 1) await new Promise((r) => setTimeout(r, 1000));
  letzterSchritt = s;
  return hotp(faktorGeheimnis, s);
}

/* ------------------------------------------------------------------ 1 ------------------------------------------------------------------ */
test.describe("W69-1 Monatsabschluss: Selbstfreigaben (R9)", () => {
  for (const k of ["leitung", "leitung2"]) {
    test(`${k} sieht Hinweis und Verlaufsvermerk im abgeschlossenen ${DUNKEL_ABSCHLUSS_YM}`, async ({ page }, testInfo) => {
      await anmeldenMitCode(page, code(k));
      await zuStempelbefunden(page, { vormonat: true });
      const vermerk = page.locator('[data-vermerk="selbstfreigaben"]');
      await expect(vermerk).toHaveText(SELBSTFREIGABE_HINWEIS(2));
      await expect(page.getByText(SELBSTFREIGABE_VERMERK(2).trim(), { exact: false })).toHaveCount(1);
      if (k === "leitung") await axeMatrix(page, testInfo, "selbstfreigaben", vermerk);
    });
  }
  for (const k of ["mitarbeiter", "betriebsrat"]) {
    test(`${k} sieht weder Ansicht noch Zahl`, async ({ page }) => {
      await anmeldenMitCode(page, code(k));
      expect(await hatAnsicht(page, "Abrechnungsdaten"), "Ansicht Abrechnungsdaten").toBe(0);
      await expect(page.locator('[data-vermerk="selbstfreigaben"]')).toHaveCount(0);
      await expect(page.getByText("ohne zweite Person", { exact: false })).toHaveCount(0);
      const t = await token(k);
      const b = await api("/api/bestand", { token: t });
      expect(b.status).toBe(200);
      const m = ((b.d.bestand || {}).mandanten || [])[0] || {};
      expect((m.monatsabschluss || {})[DUNKEL_ABSCHLUSS_YM]).toEqual({ abgeschlossen: true });
      /* Weder Verlauf noch Zahl (wie pruefungen/w67-selbstfreigabe-nachbesserung.test.js Nr. 5). Das Kennzeichen
         `selbstfreigabeMoeglich` an der Korrektur des EIGENEN Stempels sieht die betroffene Person (wie `wer`, das ohnehin „keine Person“
         zeigt) — gemeldet als Befund, nicht als Leck der Zahl. */
      expect(b.text).not.toContain("selbstfreigaben");
      if (k === "betriebsrat") expect(b.text).not.toContain("selbstfreigabe");
    });
  }
});

/* ------------------------------------------------------------------ 2 ------------------------------------------------------------------ */
test.describe("W69-2 Lohnfreigabe-Einzelrecht: Freigabeansicht des Betreibers (W59/W62/W65)", () => {
  test("Serverweg: wartend ohne Kontakt (Meldung), verfallen nur 409 ohne Namen; ohne Faktor und als Leitung 403", async () => {
    const ansicht = (t, rumpf) => api("/api/lohnfreigabe-freigabeansicht", { methode: "POST", token: t, rumpf: { mandantId: "m-b", ...rumpf } });
    /* Negativ: Betreiber ohne zweiten Faktor, Leitung des Betriebs. */
    const ohne = (await api("/api/anmelden", { methode: "POST", rumpf: { zugangscode: code("betreiber") } })).d.token;
    expect((await ansicht(ohne, { kennung: LF_WARTET.kennung, zweifaktor: "000000" })).status).toBe(403);
    expect((await ansicht(await token("leitungB"), { kennung: LF_WARTET.kennung, zweifaktor: "000000" })).status).toBe(403);
    /* Betreiber richtet über /api/anmelden den zweiten Faktor ein (wie ein Betreiber mit der App) und meldet sich mit Code an. */
    const anm = (rumpf) => api("/api/anmelden", { methode: "POST", rumpf: { zugangscode: code("betreiberFaktor"), ...rumpf } });
    const b = await anm({ zweifaktorAktion: "beginnen" });
    expect(b.status, b.text.slice(0, 200)).toBe(200);
    faktorGeheimnis = base32Dekodieren(b.d.geheimnis);
    letzterSchritt = schrittZu(jetzt().getTime()) - 1;
    expect((await anm({ zweifaktorAktion: "bestaetigen", zweifaktor: await frisch() })).status).toBe(200);
    const mit = await anm({ zweifaktor: await frisch() });
    expect(mit.status, mit.text.slice(0, 200)).toBe(200);
    const t = mit.d.token;
    /* Positiv: wartende Vergabe — Name, keine Kontakte, Meldung. */
    const w = await ansicht(t, { kennung: LF_WARTET.kennung, zweifaktor: await frisch() });
    expect(w.status, w.text.slice(0, 200)).toBe(200);
    expect(w.d).toMatchObject({ ok: true, kennung: LF_WARTET.kennung, person: { name: "Probeperson Wartend" }, kontakte: [], meldung: EIGENKONTAKT_MELDUNG });
    /* Verfallen: 409, weder Name noch Kontakt. */
    const v = await ansicht(t, { kennung: LF_VERFALLEN.kennung, zweifaktor: await frisch() });
    expect({ status: v.status, code: v.d.code }).toEqual({ status: 409, code: "EINZELRECHT_FREIGABE_VERFALLEN" });
    expect(v.text).not.toContain("Verfallen\"");
    expect(v.d.person).toBeUndefined();
    expect(v.d.kontakte).toBeUndefined();
  });
  test("Betreiberkonsole „Selbststarts“: Hinweis zur Lohnfreigabe ohne Namen", async ({ page }, testInfo) => {
    await anmeldenMitCode(page, code("betreiber"));
    await geheZu(page, "Selbststarts");
    const hinweis = page.getByText(LAGE_TEXT, { exact: false });
    await expect(hinweis).toBeVisible();
    const block = hinweis.locator("xpath=..");
    await expect(block).toContainText(`Lohnfreigaberecht Freigabeansicht · Betrieb m-b · ${LF_WARTET.kennung}`);
    await expect(page.locator("body")).not.toContainText("Probeperson");
    await axeMatrix(page, testInfo, "lohnfreigabe-lage", hinweis);
  });
  test("Leitung: keine Betreiberansicht, kein Hinweis", async ({ page }) => {
    await anmeldenMitCode(page, code("leitungB"));
    expect(await hatAnsicht(page, "Selbststarts")).toBe(0);
    await expect(page.getByText(LAGE_TEXT, { exact: false })).toHaveCount(0);
  });
});

/* ------------------------------------------------------------------ 3 ------------------------------------------------------------------ */
test.describe("W69-3 B3-2: Übergang der Zugänge (W61)", () => {
  test("Leitung von Betrieb A: Karte mit Tag 75 von 60, fällig, Schritte; Mitteilung des Übergangslaufs", async ({ page }, testInfo) => {
    await anmeldenMitCode(page, code("leitung"));
    await geheZu(page, "Personal");
    const karte = page.locator("[data-zugangsuebergang]");
    await expect(karte).toBeVisible({ timeout: 20000 });
    await expect(karte).toContainText("Gemeinsame Zugangscodes");
    await expect(karte).toContainText("Tag 75 von 60");
    await expect(karte).toContainText("Fällig seit");
    await expect(karte.locator("tbody tr")).toHaveCount(1);
    await expect(karte.locator("tbody tr")).toContainText("ohne Person");
    await expect(karte.locator("[data-schritt]")).toHaveCount(4);
    await axeMatrix(page, testInfo, "zugangsuebergang", karte);
    await postfach(page);
    await expect(page.getByText(UEBERGANG_TITEL, { exact: false }).first()).toBeVisible();
  });
  test("Planung von Betrieb A: keine Karte", async ({ page }) => {
    await anmeldenMitCode(page, code("planer"));
    await geheZu(page, "Personal");
    await page.waitForLoadState("networkidle", { timeout: 15000 }).catch(() => {});
    await expect(page.locator("[data-zugangsuebergang]")).toHaveCount(0);
    await expect(page.getByText("Gemeinsame Zugangscodes", { exact: true })).toHaveCount(0);
  });
  test("Leitung von Betrieb B (gemeinsamer Code, kein Übergang): keine Karte, keine Mitteilung", async ({ page }) => {
    await anmeldenMitCode(page, code("leitungB"));
    await geheZu(page, "Personal");
    await page.waitForLoadState("networkidle", { timeout: 15000 }).catch(() => {});
    await expect(page.locator("[data-zugangsuebergang]")).toHaveCount(0);
    await postfach(page);
    await expect(page.getByText(UEBERGANG_TITEL, { exact: false })).toHaveCount(0);
  });
});

/* ------------------------------------------------------------------ 4 ------------------------------------------------------------------ */
test.describe("W69-4 Ablaufhinweis des Verwalterschlüssels (W55)", () => {
  const verwalter = async (tage) => {
    const a = await fetch(U.basis + "/einrichten/verwalter", { method: "POST", headers: { "content-type": "application/json", "x-forwarded-for": "10.69.250.1" },
      body: JSON.stringify({ verwaltung: U.admin, neuerName: `E2E Verwalter ${tage} Tage`, tage }) });
    expect(a.status).toBe(200);
  };
  const karte = (page) => page.getByText(/^Verwalterschlüssel/).locator("xpath=ancestor::div[contains(@class,'karte')][1]");
  test("ohne Schlüssel „keiner aktiv“; mit 10 Tagen „Erneuerung fällig“; mit weiterem 90-Tage-Schlüssel kein Hinweis", async ({ page }, testInfo) => {
    await anmeldenMitCode(page, code("betreiber"));
    await geheZu(page, "Selbststarts");
    await expect(karte(page)).toContainText("Verwalterschlüssel: keiner aktiv");
    await expect(karte(page).getByText("Erneuerung fällig")).toHaveCount(0);
    await verwalter(10);
    await page.reload({ waitUntil: "load" });
    await page.waitForSelector(".m-tabs, .kopfleiste, .tc-kopf", { timeout: 30000 });
    await geheZu(page, "Selbststarts");
    await expect(karte(page)).toContainText(/Verwalterschlüssel gültig bis \d{4}-\d{2}-\d{2} \(noch 9 Tage\)/);
    await expect(karte(page).getByText("Erneuerung fällig")).toBeVisible();
    await expect(karte(page)).toContainText("neue Schlüssel gelten 90 Tage.");
    await axeMatrix(page, testInfo, "verwalterablauf", karte(page));
    await verwalter(90);
    await page.reload({ waitUntil: "load" });
    await page.waitForSelector(".m-tabs, .kopfleiste, .tc-kopf", { timeout: 30000 });
    await geheZu(page, "Selbststarts");
    await expect(karte(page)).toContainText(/\(noch 89 Tage\)/);
    await expect(karte(page).getByText("Erneuerung fällig")).toHaveCount(0);
    await expect(karte(page)).not.toContainText("neue Schlüssel gelten 90 Tage.");
  });
  test("Leitung: keine Betreiberansicht, kein Ablaufhinweis", async ({ page }) => {
    await anmeldenMitCode(page, code("leitung"));
    expect(await hatAnsicht(page, "Selbststarts")).toBe(0);
    await expect(page.getByText(/^Verwalterschlüssel/)).toHaveCount(0);
  });
});

/* ------------------------------------------------------------------ 5 ------------------------------------------------------------------ */
test.describe("W69-5 Stempel-Prüffall bei geteilter Schicht (Nr. 3)", () => {
  const kurzTag = (t) => `${t.slice(8, 10)}.${t.slice(5, 7)}.`;
  test("Leitung: Prüffall am geteilten Dienst; gültiger zweiter Abschnitt am Folgetag ist keiner", async ({ page }, testInfo) => {
    await anmeldenMitCode(page, code("leitung"));
    await zuStempelbefunden(page, { vormonat: false });
    const pille = page.getByText(MARKIERUNG_TEXT.GETEILT_PRUEFEN, { exact: true });
    await expect(pille.first()).toBeVisible();
    await expect(page.getByText("1 Ist-Zeit zur Prüfung", { exact: true })).toBeVisible();
    const zeile = pille.first().locator("xpath=..");
    await expect(zeile).toContainText(`Testperson Ahornblatt · ${kurzTag(GETEILT_PRUEF_TAG)}`);
    await expect(zeile).toContainText("15:00–19:00");
    for (let i = 0; i < await pille.count(); i++) await expect(pille.nth(i).locator("xpath=..")).not.toContainText(kurzTag(GETEILT_OK_TAG));
    await axeMatrix(page, testInfo, "geteilt-prueffall", pille.first());
  });
  for (const k of ["mitarbeiter", "betriebsrat"]) {
    test(`${k}: keine Stempelbefunde, kein Prüffall`, async ({ page }) => {
      await anmeldenMitCode(page, code(k));
      expect(await hatAnsicht(page, "Abrechnungsdaten")).toBe(0);
      await expect(page.getByText(MARKIERUNG_TEXT.GETEILT_PRUEFEN, { exact: false })).toHaveCount(0);
    });
  }
});

/* ------------------------------------------------------------------ W72 ----------------------------------------------------------------- */
/* W72: Oberfläche der Betreiberfreigabe in „Selbststarts“ (src/ansichten/lohnfreigabe-freigaben.jsx). Liste ohne Namen; Öffnen nur bei
   „wartet“ (Name und eigene Kontakte); Freigeben mit Kontoadresse und Ausweis; Ablehnen; verfallen: kein Öffnen, keine Daten. */
test.describe("W72 Betreiberkonsole: Betreiberfreigabe des Lohnfreigaberechts", () => {
  const kurz = (k) => `${k.slice(0, 9)}…`;
  async function betreiberMitFaktor(page) {
    await page.goto("/", { waitUntil: "load" });
    await page.locator("input").first().fill(code("betreiberFaktor"));
    await page.getByRole("button", { name: /anmelden/i }).first().click();
    await page.locator("#zweifaktor").fill(await frisch());
    await page.getByRole("button", { name: /anmelden/i }).first().click();
    await page.waitForSelector(".kopfleiste, .m-tabs, .tc-kopf", { timeout: 30000 });
    await geheZu(page, "Selbststarts");
    const karte = page.locator("[data-lohnfreigabe-freigaben]");
    await expect(karte).toBeVisible();
    return karte;
  }
  const codeEingeben = async (karte) => karte.getByLabel("Code aus der Authenticator-App (zweiter Faktor)").fill(await frisch());

  test("Liste ohne Namen; verfallen ohne Öffnen; Ansicht ohne Eigenkontakt: Meldung, kein Freigeben", async ({ page }, testInfo) => {
    const karte = await betreiberMitFaktor(page);
    const liste = karte.getByRole("list", { name: "Wartende Vergaben" });
    await expect(liste.getByRole("listitem")).toHaveCount(3);
    await expect(page.locator("body")).not.toContainText("Probeperson");
    await expect(page.locator("body")).not.toContainText(PF3_ADRESSE);
    /* Negativ: verfallen — kein Öffnen, nur Ablehnen. */
    await expect(karte.getByRole("button", { name: `Vergabe ${kurz(LF_VERFALLEN.kennung)} öffnen` })).toHaveCount(0);
    await expect(karte.getByRole("button", { name: `Vergabe ${kurz(LF_VERFALLEN.kennung)} ablehnen` })).toBeVisible();
    /* Öffnen ohne Code: abgewiesen in der Oberfläche, keine Daten. */
    await karte.getByRole("button", { name: `Vergabe ${kurz(LF_WARTET.kennung)} öffnen` }).click();
    await expect(karte.getByRole("alert")).toContainText("Code aus der Authenticator-App");
    await expect(page.locator("body")).not.toContainText("Probeperson");
    await axeMatrix(page, testInfo, "w72-freigaben-liste", karte);
    /* Wartend ohne Eigenkontakt: Name und Meldung, kein Freigeben. */
    await codeEingeben(karte);
    await karte.getByRole("button", { name: `Vergabe ${kurz(LF_WARTET.kennung)} öffnen` }).click();
    const ansicht = karte.getByRole("region", { name: "Freigabeansicht" });
    await expect(ansicht).toContainText("Probeperson Wartend");
    await expect(ansicht).toContainText(EIGENKONTAKT_MELDUNG);
    await expect(ansicht.getByRole("button", { name: "Freigeben" })).toHaveCount(0);
    /* Verfallen über den Serverweg: 409, keine Daten (die Oberfläche bietet das Öffnen gar nicht an). */
    const t = (await api("/api/anmelden", { methode: "POST", rumpf: { zugangscode: code("betreiberFaktor"), zweifaktor: await frisch() } })).d.token;
    const v = await api("/api/lohnfreigabe-freigabeansicht", { methode: "POST", token: t,
      rumpf: { mandantId: "m-b", kennung: LF_VERFALLEN.kennung, zweifaktor: await frisch() } });
    expect(v.status).toBe(409);
    expect(v.d.person).toBeUndefined();
    const l = await api("/api/lohnfreigabe-wartend", { token: t });
    expect(l.status).toBe(200);
    expect(l.text).not.toMatch(/Probeperson|pf[123]|@/);
  });

  test("Öffnen mit Eigenkontakt, Freigeben mit Kontoadresse und Ausweis; verfallene Vergabe ablehnen", async ({ page }, testInfo) => {
    const karte = await betreiberMitFaktor(page);
    await codeEingeben(karte);
    await karte.getByRole("button", { name: `Vergabe ${kurz(LF_FREIGABE.kennung)} öffnen` }).click();
    const ansicht = karte.getByRole("region", { name: "Freigabeansicht" });
    await expect(ansicht).toContainText("Probeperson Freigabe");
    await expect(ansicht).toContainText(PF3_ADRESSE);
    await axeMatrix(page, testInfo, "w72-freigabeansicht", ansicht);
    await ansicht.getByRole("radio", { name: PF3_ADRESSE }).check();
    await ansicht.getByLabel("Nachweis über die Kontoadresse").fill("Rückfrage am 14.11. an die bestätigte Kontoadresse der Person, Antwort aus ihrem Konto");
    await ansicht.getByLabel("Nachweis über den Ausweis").fill("Personalausweis am 14.11. im Videogespräch vorgezeigt, Lichtbild und Name passen");
    await codeEingeben(karte);
    await ansicht.getByRole("button", { name: "Freigeben" }).click();
    await expect(karte.getByRole("status")).toContainText(`Vergabe ${kurz(LF_FREIGABE.kennung)} freigegeben.`);
    await expect(karte.getByRole("region", { name: "Freigabeansicht" })).toHaveCount(0);
    const liste = karte.getByRole("list", { name: "Wartende Vergaben" });
    await expect(liste.getByRole("listitem")).toHaveCount(2);
    /* Ablehnen der verfallenen Vergabe. */
    await codeEingeben(karte);
    await karte.getByRole("button", { name: `Vergabe ${kurz(LF_VERFALLEN.kennung)} ablehnen` }).click();
    await expect(karte.getByRole("status")).toContainText(`Vergabe ${kurz(LF_VERFALLEN.kennung)} abgelehnt.`);
    await expect(liste.getByRole("listitem")).toHaveCount(1);
    await expect(page.locator("body")).not.toContainText("Probeperson");
  });
});

/* ------------------------------------------------------------------ W73 ----------------------------------------------------------------- */
test.describe("W73 S6: Regeleditor der Zuschläge in den Abrechnungsdaten (CENTRIC_LOHNARTEN_EDITOR)", () => {
  const KARTE = "Zuschlagsregeln mit Quelle";
  const QUELLE = "Haustarif Probehaus § 7 (erfunden)";
  test("Leitung ändert eine Regel; der Verlauf zeigt den Eintrag mit Person", async ({ page }, testInfo) => {
    await anmeldenMitCode(page, code("leitung"));
    await geheZu(page, "Abrechnungsdaten");
    const karte = page.locator(".karte").filter({ hasText: KARTE });
    await expect(karte).toBeVisible();
    await expect(karte).toContainText("Noch keine Änderung über diesen Weg.");
    const prozent = karte.getByLabel(/in Prozent$/).first();
    await prozent.fill("27");
    await karte.getByLabel(/: Quelle$/).first().fill(QUELLE);
    await karte.getByRole("button", { name: "Zuschlagsregeln speichern" }).click();
    const verlauf = page.locator(".karte").filter({ hasText: KARTE }).getByRole("button", { name: "1 Änderung" });
    await expect(verlauf).toBeVisible();
    await verlauf.click();
    const neu = page.locator(".karte").filter({ hasText: KARTE });
    await expect(neu).toContainText("27 %");
    await expect(neu).toContainText(QUELLE);
    await expect(neu).toContainText("E2E leitung");
    await axeMatrix(page, testInfo, "w73-zuschlagsregeln", neu);
  });
  test("Planung: kein Editor, der Serverweg antwortet 403", async ({ page }) => {
    await anmeldenMitCode(page, code("planer"));
    if (await hatAnsicht(page, "Abrechnungsdaten")) {
      await geheZu(page, "Abrechnungsdaten");
      await expect(page.locator("main, body").first()).toBeVisible();
    }
    await expect(page.getByText(KARTE)).toHaveCount(0);
    const r = await api("/api/zuschlagsregeln", { methode: "POST", token: await token("planer"), rumpf: { zuschlaege: [] } });
    expect(r.status, r.text.slice(0, 200)).toBe(403);
  });
  test("Beschäftigte: keine Abrechnungsdaten, kein Editor, 403", async ({ page }) => {
    await anmeldenMitCode(page, code("mitarbeiter"));
    expect(await hatAnsicht(page, "Abrechnungsdaten")).toBe(0);
    await expect(page.getByText(KARTE)).toHaveCount(0);
    const r = await api("/api/zuschlagsregeln", { methode: "POST", token: await token("mitarbeiter"), rumpf: { zuschlaege: [] } });
    expect(r.status, r.text.slice(0, 200)).toBe(403);
  });
});

test.describe("W73 P6 (3): /einrichten/wirkungsbeginn mit Nachweis", () => {
  const einrichten = (raum) => api(`/einrichten/wirkungsbeginn?bestand=${raum}`, { token: U.admin });
  test("erster Schreibvorgang der Leitung: Nachweis „Name (Rolle)“ aus der Sitzung, nie `durch` aus dem Rumpf", async () => {
    const vorher = await einrichten(W73_RAUM);
    expect(vorher.status, vorher.text.slice(0, 200)).toBe(200);
    expect(vorher.d.betriebe.map((b) => [b.id, b.stand, b.freigabe]), vorher.text.slice(0, 600)).toEqual([["m-w73", "offen", "2027-01-01"]]);
    const t = await token(W73_LEITUNG.schluessel);
    /* Wie die Oberfläche ohne vorheriges Laden: ohne ETag 409 mit dem Stand der Sitzung — das schreibt noch nichts fest. */
    const ohne = await api("/api/bestand", { methode: "PUT", token: t,
      rumpf: { bestand: w73Bestand(baueLeerenBetrieb, personenAngleichen), etag: null, durch: "Gefälscht im Rumpf" } });
    expect(ohne.status, ohne.text.slice(0, 300)).toBe(409);
    expect((await einrichten(W73_RAUM)).d.betriebe[0].stand).toBe("offen");
    /* Erneut mit dem gemeldeten Stand und ETag: erster Schreibvorgang unter Wirkung, `durch` im Rumpf gefälscht. */
    const put = await api("/api/bestand", { methode: "PUT", token: t,
      rumpf: { bestand: ohne.d.bestand, etag: ohne.d.etag, durch: "Gefälscht im Rumpf" } });
    expect(put.status, put.text.slice(0, 300)).toBe(200);
    const nach = await einrichten(W73_RAUM);
    const b = nach.d.betriebe[0];
    expect(b.stand).toBe("festgeschrieben");
    expect(b.wirkungsbeginn).toBe("2027-01-01");
    expect(b.nachweis).toMatchObject({ durch: `${W73_LEITUNG.name} (leitung)`, grundlage: { stichtag: "2027-01-01", wirkungsbeginn: "2027-01-01" } });
    expect(nach.text).not.toContain("Gefälscht");
    /* Gegenprobe: im gelesenen Raum schrieb die erste Beobachtung fest — dort steht keine Sitzung. */
    const g = await einrichten("e2e-dunkel");
    const a = g.d.betriebe.find((x) => x.id === "m-a");
    expect(a.nachweis.durch).toBe("Wirkungsbeginn der Schichtmodelle (erste Beobachtung)");
    /* W71 P6 (1): Betrieb B steht nicht in der Liste — trotz globalem Schalter und Beobachtung nichts festgeschrieben. */
    const ohneFreigabe = g.d.betriebe.find((x) => x.id === "m-b");
    expect([ohneFreigabe.stand, ohneFreigabe.wirkungsbeginn, ohneFreigabe.freigabe]).toEqual(["offen", null, null]);
    /* Ohne Verwalterschlüssel: 401. */
    expect((await api(`/einrichten/wirkungsbeginn?bestand=${W73_RAUM}`)).status).toBe(401);
  });
});

test.describe("W73 Z11: Warnung bei mehr als einem Betreibercode (Selbststarts)", () => {
  const TITEL = "Mehr als ein Betreibercode aktiv";
  test("zwei aktive Betreibercodes: Karte mit Zahl, ohne Codes; axe", async ({ page }, testInfo) => {
    await anmeldenMitCode(page, code("betreiber"));
    await geheZu(page, "Selbststarts");
    const titel = page.getByText(TITEL, { exact: true });
    await expect(titel).toBeVisible();
    const karte = page.locator(".karte, .karte-still").filter({ hasText: TITEL });
    await expect(karte).toContainText("2 aktiv");
    for (const k of ["betreiber", "betreiberFaktor"]) await expect(karte).not.toContainText(code(k));
    await axeMatrix(page, testInfo, "w73-betreibercodes", karte);
  });
  test("ein aktiver Betreibercode (zweiter gesperrt): keine Karte; /lage stufe ok", async ({ page }) => {
    const t = await token("betreiber");
    const sp = await api("/api/zugang-sperren", { methode: "POST", token: t, rumpf: { code: code("betreiberFaktor") } });
    expect(sp.status, sp.text.slice(0, 200)).toBe(200);
    const lage = await api("/lage?tage=30", { token: t });
    expect(lage.d.betreibercodes).toEqual({ aktiv: 1, stufe: "ok", hinweis: null });
    await anmeldenMitCode(page, code("betreiber"));
    await geheZu(page, "Selbststarts");
    await expect(page.getByRole("heading", { name: "Selbststarts" })).toBeVisible();
    await expect(page.getByText("Insgesamt").first()).toBeVisible();
    await expect(page.getByText(TITEL, { exact: true })).toHaveCount(0);
  });
});
