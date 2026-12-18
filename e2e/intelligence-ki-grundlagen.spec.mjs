/* Bedienweg der Intelligence-Steuerung (docs/acc45/KI-STEUERUNG-BEDIENWEG.md): Fläche „Planer: Voraussetzungen im Betrieb“ in den
   Einstellungen (src/komponenten/ki-grundlagen.jsx, eingehängt in src/ansichten/planer-steuerung.jsx), im Browser gegen den echten
   Produktions-Einstieg der Planer-Testumgebung (e2e/planer-testumgebung.mjs).

   Je Viewport-Projekt ein EIGENER Raum (planerRaumGrundlagen), geseedet OHNE Intelligence-Steuerung, ohne Aufbau-Übernahme; die Zugänge
   je Rolle legt der Seed einmal je Lauf an (kein Anlegen je Test, keine Betreiber-Anfrage, keine Bremse „zugaenge“ berührt). Die Tests
   einer Datei laufen nacheinander (fullyParallel: false); bei 2 Arbeitern trennt der Raum je Projekt.
   1. ki-grundlagen-leer: Leitung sieht „nicht eingerichtet“, keinen Hauptschalter, den Hinweis — axe
   2. Einrichten: „Nein“ nur mit Erklärung (Abbrechen geht zurück), Hauptschalter an, Pause setzen (Tastatur), Pause aufheben im zweiten
      Schritt; jede Änderung erst nach Serverbestätigung; die Planer-Karte nennt die Voraussetzungen erfüllt; Protokoll mit Rolle,
      ohne Personenkennung — axe (Protokoll offen)
   3. Planung liest nur; Betriebsrat sieht die Fläche nicht (Steuerungskarte nur Transparenz und Pause setzen); Leitung von Betrieb B sieht ihren eigenen, unberührten Stand
   4. Thema dunkel — axe
   Uhr: Zeitbasis der Suite (Server mit Uhr-Vorlauf); keine Kalendertage im Test, Datumsangaben nur als Maske \d{1,2}. */
import { test, expect, anmeldenMitCode, geheZu, axePruefen } from "./hilfen.mjs";
import { planerUmgebung } from "./planer-testumgebung.mjs";

const U = planerUmgebung();
test.use({ baseURL: U ? U.basis : undefined });
test.describe.configure({ timeout: 150_000 });

/** Die axe-Flächen dieser Datei (pruefungen/intelligence-ki-grundlagen.test.js hält sie eindeutig und neu). */
export const GRUNDLAGEN_FLAECHEN = Object.freeze(["ki-grundlagen-leer", "ki-grundlagen-eingerichtet", "ki-grundlagen-dunkel"]);

const raumVon = (testInfo) => (U && U.raeumeGrundlagen ? U.raeumeGrundlagen[testInfo.project.name] : null);
const zugang = (testInfo, k) => {
  const r = raumVon(testInfo);
  if (!r || !r.codes || !r.codes[k]) throw new Error(`Kein Zugang ${k} der Grundlagen-Räume für ${testInfo.project.name}`);
  return r.codes[k];
};
const karte = (page) => page.locator('[data-testid="ki-grundlagen"]');
const knopf = (page, name) => karte(page).getByRole("button", { name, exact: true });
const haupt = (page) => karte(page).getByRole("switch", { name: "Intelligence für diesen Betrieb", exact: true });
const OK = "Voraussetzung des Planers geändert.";
const istPut = (r) => r.request().method() === "PUT" && new URL(r.url()).pathname === "/api/bestand";

async function zuDenEinstellungen(page, testInfo, k) {
  await anmeldenMitCode(page, zugang(testInfo, k));
  await geheZu(page, "Einstellungen");
}
/** Eine Bedienung, die schreibt: wartet auf die PUT-Antwort (200) und auf die Bestätigung am zurückgelesenen Serverstand. */
async function schreibend(page, bedienen) {
  const [a] = await Promise.all([page.waitForResponse(istPut, { timeout: 60000 }), bedienen()]);
  expect(a.status(), "PUT /api/bestand").toBe(200);
  await expect(karte(page).getByRole("status")).toHaveText(OK, { timeout: 30000 });
}

test.describe("Intelligence-Steuerung: Voraussetzungen des Planers in der Oberfläche", () => {
  test.beforeEach(({}, testInfo) => {
    test.skip(!U, "Testumgebung des Planers nicht gestartet (fremder Container im Staging-Gate)");
    test.skip(!raumVon(testInfo), "nur in den Viewport-Projekten");
  });

  test("ki-grundlagen-leer: Leitung sieht „nicht eingerichtet“, ohne Hauptschalter", async ({ page }, testInfo) => {
    await zuDenEinstellungen(page, testInfo, "leitung");
    await expect(karte(page)).toBeVisible();
    await expect(karte(page)).toContainText("nicht eingerichtet");
    await expect(karte(page)).toContainText("Antwort: noch nicht beantwortet");
    await expect(haupt(page)).toHaveCount(0);
    await expect(karte(page)).toContainText("Einschalten ist möglich, sobald die Frage nach der Vertretung beantwortet ist.");
    await expect(page.locator('[data-testid="planer-steuerung"]')).toContainText("Intelligence für diesen Betrieb: aus — fehlt");
    await axePruefen(page, testInfo, "ki-grundlagen-leer");
  });

  test("Einrichten: Nein mit Erklärung, Hauptschalter, Pause setzen und aufheben; Planer-Karte und Protokoll", async ({ page }, testInfo) => {
    await zuDenEinstellungen(page, testInfo, "leitung");
    /* „Nein“: erster Klick schreibt nichts; Abbrechen führt zurück. */
    let puts = 0;
    page.on("request", (r) => { if (r.method() === "PUT" && new URL(r.url()).pathname === "/api/bestand") puts += 1; });
    await knopf(page, "Nein").click();
    await expect(karte(page)).toContainText("In diesem Betrieb gibt es keinen Betriebsrat, keinen Personalrat und keine Mitarbeitervertretung.");
    await knopf(page, "Abbrechen").click();
    await expect(knopf(page, "Erklärung abgeben: Nein")).toHaveCount(0);
    expect(puts, "kein Schreiben vor der Erklärung").toBe(0);
    await knopf(page, "Nein").click();
    await schreibend(page, () => knopf(page, "Erklärung abgeben: Nein").click());
    await expect(karte(page)).toContainText("Antwort: Nein");
    /* Hauptschalter erscheint erst jetzt. */
    await expect(haupt(page)).toHaveAttribute("aria-checked", "false");
    await schreibend(page, () => haupt(page).click());
    await expect(haupt(page)).toHaveAttribute("aria-checked", "true");
    const planer = page.locator('[data-testid="planer-steuerung"]');
    await expect(planer).toContainText("Intelligence für diesen Betrieb: an — erfüllt");
    await expect(planer).toContainText("beantwortet (nein) — erfüllt");
    /* Pause der Leitung per Tastatur setzen, dann im zweiten Schritt aufheben. */
    await knopf(page, "Pause setzen").focus();
    await schreibend(page, () => page.keyboard.press("Enter"));
    await expect(karte(page)).toContainText("Pause der Leitung aktiv");
    await expect(planer).toContainText("Intelligence ist pausiert");
    await knopf(page, "Pause der Leitung aufheben").click();
    await expect(karte(page)).toContainText("Die Pause der Leitung wird aufgehoben.");
    await schreibend(page, () => knopf(page, "Aufheben bestätigen").click());
    await expect(karte(page)).toContainText("Pause der Leitung: keine");
    await expect(karte(page)).toContainText("eingerichtet");
    /* Protokoll: neueste zuerst, nur Rolle. */
    await karte(page).getByRole("button", { name: /^Protokoll der Steuerung anzeigen/ }).click();
    const eintraege = karte(page).getByRole("list", { name: "Protokoll der Steuerung", exact: true }).locator(":scope > li");
    await expect(eintraege).toHaveCount(4);
    await expect(eintraege.first()).toHaveText(/^\d{1,2}\.\d{1,2}\.\d{4}: Pause der Leitung aufgehoben \(Leitung\)$/);
    await expect(eintraege.last()).toHaveText(/^\d{1,2}\.\d{1,2}\.\d{4}: Frage nach der Vertretung beantwortet: Nein \(Leitung\)$/);
    await expect(karte(page)).not.toContainText("l1");
    await axePruefen(page, testInfo, "ki-grundlagen-eingerichtet");
  });

  test("Planung liest nur", async ({ page }, testInfo) => {
    test.skip(!["1024x768", "390x844"].includes(testInfo.project.name), "Rollen je ein breites und ein schmales Gerät");
    await zuDenEinstellungen(page, testInfo, "planer");
    await expect(karte(page)).toBeVisible();
    await expect(karte(page)).toContainText("Nur lesen: Ändern kann die Leitung.");
    await expect(haupt(page)).toHaveCount(0);
    for (const n of ["Ja", "Nein", "Pause setzen", "Pause der Leitung aufheben"]) await expect(knopf(page, n), n).toHaveCount(0);
  });

  /* Seit 7ae99807 (Betreiberentscheidung 2026-12-02, KI_STEUERUNG_PROZESS = "an") ist die Karte „Intelligence: Steuerung und
     Transparenz“ sichtbar; der Betriebsrat sieht sie zur Transparenz, nur lesend bis auf „Pause setzen“ (Variante A, P2-8).
     Die Fläche „Planer: Voraussetzungen“ (ki-grundlagen) bleibt ihm verborgen. Der Test schreibt nichts.
     W60: Seit ENTSCHEIDUNG-ABSCHLUSS-2026-12-03.md Abschnitt 6 („`CENTRIC_KI_BR_PAUSE` bleibt aus; stattdessen Weg
     „Pausierung bei der Leitung verlangen““, umgesetzt in 8cfe0333) zeigt die Karte bei ausgeschaltetem Schalter (so in der
     Browserabnahme) keinen Knopf „Pause setzen“ mehr, sondern das Verlangen. */
  test("Betriebsrat sieht die Fläche nicht; die Karte „Intelligence: Steuerung“ zeigt ihm nur Transparenz und das Verlangen der Pausierung", async ({ page }, testInfo) => {
    test.skip(!["1024x768", "390x844"].includes(testInfo.project.name), "Rollen je ein breites und ein schmales Gerät");
    await zuDenEinstellungen(page, testInfo, "betriebsrat");
    await expect(page.getByText("Intelligence: Steuerung und Transparenz", { exact: true })).toBeVisible();
    await expect(page.getByText("Dieser Bereich ist für diesen Betrieb derzeit nicht verfügbar.", { exact: true })).toHaveCount(0);
    await expect(page.getByText("Nur lesen: Schalten kann die Leitung.", { exact: true })).toBeVisible();
    await expect(page.getByText("Über die Pausierung entscheidet die Leitung.", { exact: true })).toBeVisible();
    await expect(page.getByText(/^Der Betriebsrat kann alle Intelligence-Funktionen dieses Betriebs sofort pausieren\./)).toHaveCount(0);
    await expect(page.getByRole("switch", { name: "Intelligence für diesen Betrieb", exact: true })).toHaveCount(0);
    for (const n of ["Ja", "Nein", "Pause aufheben", "Pause setzen", "Pausieren", "Ablehnen"])
      await expect(page.getByRole("button", { name: n, exact: true }), n).toHaveCount(0);
    await expect(page.getByRole("button", { name: "Pausierung bei der Leitung verlangen", exact: true })).toBeVisible();
    await expect(karte(page)).toHaveCount(0);
  });

  test("Mandantentrennung: Leitung von Betrieb B sieht ihren eigenen, unberührten Stand", async ({ page }, testInfo) => {
    test.skip(!["1024x768", "390x844"].includes(testInfo.project.name), "je ein breites und ein schmales Gerät");
    await zuDenEinstellungen(page, testInfo, "leitungB");
    await expect(karte(page)).toContainText("nicht eingerichtet");
    await expect(karte(page)).toContainText("Antwort: noch nicht beantwortet");
    await karte(page).getByRole("button", { name: /^Protokoll der Steuerung anzeigen/ }).click();
    await expect(karte(page)).toContainText("Noch keine Änderung protokolliert.");
  });

  test("ki-grundlagen-dunkel: Fläche im dunklen Thema", async ({ page }, testInfo) => {
    test.skip(!["1024x768", "360x740"].includes(testInfo.project.name), "Thema dunkel an einem breiten und dem kleinsten Gerät");
    await page.emulateMedia({ colorScheme: "dark" });
    await page.addInitScript(() => { try { localStorage.setItem("centric.thema", "dunkel"); } catch { /* ohne Speicher */ } });
    await zuDenEinstellungen(page, testInfo, "leitung");
    await expect.poll(() => page.evaluate(() => document.documentElement.getAttribute("data-thema"))).toBe("dunkel");
    await expect(karte(page)).toBeVisible();
    await axePruefen(page, testInfo, "ki-grundlagen-dunkel");
  });
});
