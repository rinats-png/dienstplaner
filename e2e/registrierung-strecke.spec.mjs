/* P1-D1: Onboarding-Strecke im Browser, Ende zu Ende, gegen die lokale Mail-Attrappe (dunkel: Schalter nur im Wegwerfserver).

     Registrierung → Mail → Bestätigungslink (einmalig) → erstes Passwort → Anmeldung → Konto-Testbetrieb →
     zweiter Faktor am Konto (falscher Code, richtiger Code, Wiederherstellungscodes) → Anmeldung mit Code →
     neue Wiederherstellungscodes (alte ungültig) → Betrieb öffnen → Wiederherstellungscode am zweiten Gerät (einmalig)
     und: Passwort vergessen → Rücksetzlink (einmalig).

   Nur über e2e/registrierung-lauf.mjs unter werkzeug/isoliert.sh (Loopback, lokaler TLS-SMTP-Empfänger in
   E2E_POSTFACH, CENTRIC_PUBLIC_REGISTRATION=true, Rollenpflicht, Rechtstextstand nur im Wegwerfserver geöffnet).
   Ohne diese Umgebung: übersprungen. Nichts verlässt den Rechner; die Adressen gehören der reservierten Domain example.org.

   Das Registrierungsformular selbst bleibt in dieser Spec geschlossen — und das ist der erste Prüfpunkt: Die
   eingebauten Rechtstexte (rechtliches/agb.md, datenschutz.md) tragen Entwurfsstatus und offene Marken; die Oberfläche bietet
   dann keine Registrierung an (src/konto.jsx, rechtstexteFreigegeben). Die Anlage selbst geht deshalb über den
   Serverweg (POST /api/registrierung mit der Zustimmung zum Stand der Oberfläche); alles danach läuft in der Oberfläche.
   zeit-ok: TOTP nach der Zeitbasis der Abnahme (versatzMs), wie der Testserver rechnet. */
import { test, expect } from "./hilfen.mjs";
import { BASIS } from "./umgebung.mjs";
import { versatzMs } from "./zeitbasis.mjs";
import { hotp, base32Dekodieren, schrittZu } from "../server/lib/zweifaktor.mjs";
import { RECHTSTEXT_STAND, RECHTSTEXTE_PFLICHT } from "../src/lib/rechtstext-stand.js";
import { mailAn, mailsAn, tokenAusMail } from "./registrierung-postfach.mjs";

const PROJEKT = "1024x768";
const POSTFACH = process.env.E2E_POSTFACH || "";
const AN = !!POSTFACH && process.env.E2E_REGISTRIERUNG_STRECKE === "ja" && process.env.CENTRIC_PUBLIC_REGISTRATION === "true"
  && process.env.CENTRIC_MAIL_WEG === "smtp" && process.env.CENTRIC_ROLLEN_ZWEIFAKTOR_PFLICHT === "1";
const PASSWORT = "lange wortfolge fuer den test";
const NEU = "noch eine lange wortfolge zum test";
/** Code aus der App; d = Zeitschritte vor (+) oder zurück (−) — jeder Schritt wird höchstens einmal angenommen. */
const totp = (b32, d = 0) => hotp(base32Dekodieren(b32.replace(/\s+/g, "")), schrittZu(Date.now() + versatzMs()) + d);
let nr = 0;
const eindeutig = (stamm) => `${stamm}${Date.now().toString(36)}${++nr}@example.org`;

/** Registrierung über den Serverweg (siehe Kopf); der Browser-Kontext trägt dabei nichts mit. */
async function registrieren(page, email) {
  const r = await page.request.post("/api/registrierung", {
    headers: { origin: BASIS, "x-forwarded-for": `10.20.${nr % 200}.${(nr * 7) % 200 + 1}` },
    data: { email, vorname: "Jörg", nachname: "Weiß", betriebsname: "Prüfhaus Süd",
      einwilligung: { stand: RECHTSTEXT_STAND, texte: [...RECHTSTEXTE_PFLICHT] } } });
  expect(r.status(), await r.text()).toBe(200);
}

/** Link aus der Mail öffnen, bestätigen, Passwort setzen. */
async function bestaetigenUndPasswort(page, email, passwort) {
  const token = await tokenAusMail(POSTFACH, email, "/verifizieren");
  expect(token, "Link in der Bestätigungsmail").toBeTruthy();
  await page.goto(`/verifizieren#token=${encodeURIComponent(token)}`, { waitUntil: "load" });
  await page.getByRole("button", { name: "Adresse bestätigen" }).click();
  await page.getByLabel("Neues Passwort").fill(passwort);
  await page.getByLabel("Passwort wiederholen").fill(passwort);
  await page.getByRole("button", { name: "Passwort speichern" }).click();
  await expect(page.locator('[data-verifizieren="fertig"]')).toBeVisible();
  expect(new URL(page.url()).hash, "Token bleibt nicht in der Adresszeile").toBe("");
  return token;
}

/** Anmeldemaske öffnen (aus „Zur Anmeldung“ oder frisch von der Startseite). */
async function maske(page) {
  if (!(await page.locator("#konto-email").isVisible().catch(() => false))) {
    await page.goto("/", { waitUntil: "load" });
    if (!(await page.locator("#konto-email").isVisible().catch(() => false)))
      await page.getByRole("button", { name: "Mit E-Mail und Passwort anmelden" }).click();
  }
  await expect(page.locator("#konto-email")).toBeVisible();
}
const anmeldeKnopf = (page) => page.locator("[data-konto-einstieg]").getByRole("button", { name: "Anmelden", exact: true });

test.describe("Onboarding-Strecke (dunkel, Mail-Attrappe)", () => {
  test.skip(!AN, "nur über e2e/registrierung-lauf.mjs (Schalter an, lokaler Mailweg, freigegebener Rechtstextstand)");
  test.setTimeout(240000);

  test("Registrierung bis Wiederherstellung @1440", async ({ page, browser }, testInfo) => {
    test.skip(testInfo.project.name !== PROJEKT, "Breite setzt die Spec selbst");
    await page.setViewportSize({ width: 1440, height: 900 });
    const email = eindeutig("strecke");

    /* 0. Das Formular der Oberfläche bleibt geschlossen: die Rechtstexte sind Entwürfe mit offenen Marken. */
    await page.goto("/", { waitUntil: "load" });
    await page.getByRole("button", { name: "Konto registrieren" }).click();
    await expect(page.locator("[data-konto-hinweis]")).toContainText("Rechtstexte freigegeben");
    await expect(page.locator("#reg-email")).toHaveCount(0);

    /* 1. Registrierung (Serverweg) → genau eine Bestätigungsmail, ohne Namen */
    await registrieren(page, email);
    const mail = await mailAn(POSTFACH, email, 1);
    expect(mail).toContain("/verifizieren#token=");
    expect(mail).not.toMatch(/Jörg|Weiß|Prüfhaus/);

    /* 2. Bestätigen und erstes Passwort; der Link ist danach verbraucht */
    const token = await bestaetigenUndPasswort(page, email, PASSWORT);
    const zweitePage = await page.context().newPage();
    await zweitePage.goto(`/verifizieren#token=${encodeURIComponent(token)}`, { waitUntil: "load" });
    await zweitePage.getByRole("button", { name: "Adresse bestätigen" }).click();
    await expect(zweitePage.locator('[data-verifizieren="ohne"]')).toBeVisible();
    await expect(zweitePage.getByRole("alert")).toBeVisible();
    await zweitePage.close();

    /* 3. Anmeldung (falsches Passwort scheitert), Konto ohne Betrieb, Testbetrieb mit Ersteinrichtung */
    await page.getByRole("button", { name: "Zur Anmeldung" }).click();
    await page.locator("#konto-email").fill(email);
    await page.locator("#konto-passwort").fill("ganz falsches passwort");
    await anmeldeKnopf(page).click();
    await expect(page.locator("[data-konto-einstieg]").getByRole("alert")).toBeVisible();
    await page.locator("#konto-passwort").fill(PASSWORT);
    await anmeldeKnopf(page).click();
    await expect(page.locator("[data-konto-leer]")).toBeVisible();
    await page.getByRole("button", { name: "Testbetrieb anlegen" }).click();
    await expect(page.locator("[data-konto-ersteinrichtungscode]")).toBeVisible();

    /* 4. Zweiter Faktor am Konto: falscher Code, richtiger Code, Wiederherstellungscodes */
    await page.locator("#konto-faktor-passwort").fill(PASSWORT);
    await page.getByRole("button", { name: "Einrichtung beginnen" }).click();
    const geheimnis = (await page.locator("[data-konto-geheimnis]").innerText()).trim();
    await expect(page.locator("[data-faktor-qr]")).toBeVisible();
    await page.locator("#konto-faktor-code").fill("000000");
    await page.getByRole("button", { name: "Mit Code bestätigen" }).click();
    await expect(page.locator('[data-faktor-code-hilfe="falsch"]')).toBeVisible();
    await page.locator("#konto-faktor-code").fill(totp(geheimnis, -1));
    await page.getByRole("button", { name: "Mit Code bestätigen" }).click();
    const spans = page.locator("[data-konto-wiederherstellung] span");
    await expect(spans.first()).toBeVisible();
    const codesAlt = (await spans.allInnerTexts()).map((t) => t.trim()).filter(Boolean);
    expect(codesAlt.length).toBeGreaterThanOrEqual(8);
    await page.getByLabel("Ich habe die Wiederherstellungscodes sicher abgelegt.").check();
    await page.getByRole("button", { name: "Weiter", exact: true }).click();
    await expect(page.locator("[data-faktor-erfolg]")).toBeVisible();
    await page.getByRole("button", { name: "Weiter zur Anmeldung" }).click();

    /* 5. Anmeldung: Passwort allein reicht nicht, falscher Code scheitert, Code aus der App gilt */
    await expect(page.locator("[data-konto-faktor-fertig]")).toBeVisible();
    await page.locator("#konto-passwort").fill(PASSWORT);
    await page.locator("#konto-zf").fill("123456");
    await anmeldeKnopf(page).click();
    await expect(page.locator("[data-konto-einstieg]").getByRole("alert")).toBeVisible();
    await page.locator("#konto-zf").fill(totp(geheimnis, 0));
    await anmeldeKnopf(page).click();
    const betrieb = page.locator("[data-konto-angemeldet] button[data-raum]").first();
    await expect(betrieb).toBeVisible();
    await expect(betrieb).toHaveText("Prüfhaus Süd");

    /* 6. Neue Wiederherstellungscodes: nur mit Passwort und frischem Code aus der App; ein Wiederherstellungscode genügt nicht */
    await page.locator("[data-konto-wh-neu-start]").click();
    await page.locator("#konto-wh-passwort").fill(PASSWORT);
    await page.locator("#konto-wh-code").fill(codesAlt[1]);
    await page.getByRole("button", { name: "Neue Codes erzeugen" }).click();
    await expect(page.locator("[data-konto-wh-neu]").getByRole("alert")).toBeVisible();
    await page.locator("#konto-wh-code").fill(totp(geheimnis, 1));
    await page.getByRole("button", { name: "Neue Codes erzeugen" }).click();
    const neuSpans = page.locator("[data-konto-wh-neu-codes] span");
    await expect(neuSpans.first()).toBeVisible();
    const codesNeu = (await neuSpans.allInnerTexts()).map((t) => t.trim()).filter(Boolean);
    expect(codesNeu).toHaveLength(codesAlt.length);
    expect(codesNeu.some((c) => codesAlt.includes(c))).toBe(false);
    await page.getByLabel("Ich habe die neuen Wiederherstellungscodes sicher abgelegt.").check();
    await page.getByRole("button", { name: "Fertig", exact: true }).click();

    /* 7. Betrieb öffnen: die Anwendung lädt als Leitung des Testbetriebs */
    await betrieb.click();
    await page.waitForSelector(".m-tabs, .kopfleiste, .tc-kopf", { timeout: 30000 });

    /* 8. Zweites Gerät (frischer Kontext): alter Wiederherstellungscode ungültig, neuer genau einmal gültig */
    const geraet2 = await browser.newContext({ baseURL: BASIS, locale: "de-DE", serviceWorkers: "block", viewport: { width: 1440, height: 900 } });
    try {
      const p2 = await geraet2.newPage();
      const einmal = async (code) => {
        await maske(p2);
        await p2.locator("#konto-email").fill(email);
        await p2.locator("#konto-passwort").fill(PASSWORT);
        await anmeldeKnopf(p2).click();                       // ohne Code: der Server verlangt den zweiten Faktor
        await expect(p2.locator("#konto-zf")).toBeVisible();
        await p2.locator("#konto-zf").fill(code);
        await anmeldeKnopf(p2).click();
      };
      await einmal(codesAlt[0]);                                                                  // vor der Neuerzeugung gültig, jetzt nicht mehr
      await expect(p2.locator("[data-konto-einstieg]").getByRole("alert")).toBeVisible();
      await p2.locator("#konto-zf").fill(codesNeu[0]);
      await anmeldeKnopf(p2).click();
      await expect(p2.locator("[data-konto-angemeldet] button[data-raum]").first()).toBeVisible();
      await p2.getByRole("button", { name: "Vom Konto abmelden" }).click();
      await einmal(codesNeu[0]);                                                                  // verbraucht
      await expect(p2.locator("[data-konto-einstieg]").getByRole("alert")).toBeVisible();
      await p2.locator("#konto-zf").fill(codesNeu[1]);                                            // ein anderer neuer Code gilt
      await anmeldeKnopf(p2).click();
      await expect(p2.locator("[data-konto-angemeldet] button[data-raum]").first()).toBeVisible();
    } finally { await geraet2.close(); }

    /* Die erste Mail ist die Bestätigung; keine weitere trägt einen Link, und keine nennt einen Code oder das Geheimnis. */
    const alle = await mailsAn(POSTFACH, email);
    expect(alle[0]).toContain("/verifizieren#token=");
    for (const m of alle.slice(1)) expect(m).not.toContain("#token=");
    for (const m of alle) for (const geheim of [geheimnis, ...codesAlt, ...codesNeu]) expect(m).not.toContain(geheim);
  });

  test("Passwort vergessen: Rücksetzlink einmalig, altes Passwort tot @390", async ({ page }, testInfo) => {
    test.skip(testInfo.project.name !== PROJEKT, "Breite setzt die Spec selbst");
    await page.setViewportSize({ width: 390, height: 844 });
    const email = eindeutig("reset");
    await registrieren(page, email);
    await bestaetigenUndPasswort(page, email, PASSWORT);
    await page.getByRole("button", { name: "Zur Anmeldung" }).click();

    /* unbekannte Adresse: dieselbe Antwort, keine Mail */
    const fremd = eindeutig("unbekannt");
    await page.locator("[data-passwort-vergessen-verweis]").click();
    await page.locator("#vergessen-email").fill(fremd);
    await page.getByRole("button", { name: "Link anfordern" }).click();
    await expect(page.locator('[data-passwort-vergessen="gesendet"]')).toBeVisible();
    await page.getByRole("button", { name: "Zur Anmeldung" }).click();

    /* bekannte Adresse: Link kommt, Einlösen setzt das Passwort */
    await page.locator("[data-passwort-vergessen-verweis]").click();
    await page.locator("#vergessen-email").fill(email);
    await page.getByRole("button", { name: "Link anfordern" }).click();
    await expect(page.locator('[data-passwort-vergessen="gesendet"]')).toBeVisible();
    const token = await tokenAusMail(POSTFACH, email, "/zuruecksetzen", 2);
    expect(token, "Rücksetzlink in der Mail").toBeTruthy();
    expect(await mailsAn(POSTFACH, fremd), "keine Mail an die unbekannte Adresse").toHaveLength(0);

    await page.goto(`/zuruecksetzen#token=${encodeURIComponent(token)}`, { waitUntil: "load" });
    await page.getByLabel("Neues Passwort").fill(NEU);
    await page.getByLabel("Passwort wiederholen").fill(NEU);
    await page.getByRole("button", { name: "Passwort speichern" }).click();
    await expect(page.locator('[data-zuruecksetzen="fertig"]')).toBeVisible();
    expect(new URL(page.url()).hash, "Token bleibt nicht in der Adresszeile").toBe("");

    /* zweiter Gebrauch desselben Links: abgewiesen (erst weg von der Seite: nur das Fragment zu ändern lädt sie nicht neu) */
    await page.goto("/", { waitUntil: "load" });
    await page.goto(`/zuruecksetzen#token=${encodeURIComponent(token)}`, { waitUntil: "load" });
    await page.getByLabel("Neues Passwort").fill(PASSWORT + " zwei");
    await page.getByLabel("Passwort wiederholen").fill(PASSWORT + " zwei");
    await page.getByRole("button", { name: "Passwort speichern" }).click();
    await expect(page.locator('[data-zuruecksetzen="ohne"]')).toBeVisible();
    await expect(page.getByRole("alert")).toBeVisible();

    /* altes Passwort tot, neues gilt (Konto ohne Betrieb) */
    await page.getByRole("button", { name: "Zur Anmeldeseite" }).click();
    await maske(page);
    await page.locator("#konto-email").fill(email);
    await page.locator("#konto-passwort").fill(PASSWORT);
    await anmeldeKnopf(page).click();
    await expect(page.locator("[data-konto-einstieg]").getByRole("alert")).toBeVisible();
    await page.locator("#konto-passwort").fill(NEU);
    await anmeldeKnopf(page).click();
    await expect(page.locator("[data-konto-leer]")).toBeVisible();
  });
});
