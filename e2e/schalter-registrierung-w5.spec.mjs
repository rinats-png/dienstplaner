/* Schalterplan (W5, 2026-12-03, docs/acc45/SCHALTERPLAN.md): Selbstregistrierung Ende zu Ende im Browser mit
   eingeschalteten Schaltern und echtem (lokalem) Mailweg —
     Z4 Registrierung mit Bestätigungslink, Z20 Passwort vergessen/zurücksetzen, Z3 Konto-Anmeldung,
     Z21 Testbetrieb, Z22/Z8 zweiter Faktor am Konto, danach Betrieb öffnen als Leitung; Z19 Mailbestätigung.
   Nur über e2e/schalter-lauf.mjs (lokaler TLS-SMTP-Empfänger, Postfach E2E_POSTFACH, CENTRIC_PUBLIC_REGISTRATION=true,
   CENTRIC_MAIL_WEG=smtp auf localhost). Nichts verlässt den Rechner; Empfänger sind Adressen der eigenen Domain.
   Ohne diese Umgebung: übersprungen. Breiten 1440 und 390 setzt die Spec selbst.
   zeit-ok: TOTP nach der Zeitbasis der Abnahme (versatzMs), wie der Testserver rechnet; Mails kommen nach der Antwort
   (Versand im Hintergrund) und werden mit Wanduhr abgewartet. */
import { readdir, readFile } from "node:fs/promises";
import path from "node:path";
import { test, expect, anmelden } from "./hilfen.mjs";
import { versatzMs } from "./zeitbasis.mjs";
import { hotp, base32Dekodieren, schrittZu } from "../server/lib/zweifaktor.mjs";

const PROJEKT = "1024x768";
const POSTFACH = process.env.E2E_POSTFACH || "";
const AN = !!POSTFACH && process.env.CENTRIC_PUBLIC_REGISTRATION === "true" && process.env.CENTRIC_MAIL_WEG === "smtp";
const PFLICHT = process.env.CENTRIC_ROLLEN_ZWEIFAKTOR_PFLICHT === "1";
const PASSWORT = "lange wortfolge fuer den test";
const NEU = "noch eine lange wortfolge zum test";
const totp = (b32, d = 0) => hotp(base32Dekodieren(b32.replace(/\s+/g, "")), schrittZu(Date.now() + versatzMs()) + d);

/** Quoted-printable → Text. */
function qp(text) {
  const t = text.replace(/=\r\n/g, ""), b = [];
  for (let i = 0; i < t.length; i++) {
    if (t[i] === "=" && /^[0-9A-F]{2}$/i.test(t.slice(i + 1, i + 3))) { b.push(parseInt(t.slice(i + 1, i + 3), 16)); i += 2; }
    else b.push(...Buffer.from(t[i], "utf8"));
  }
  return Buffer.from(b).toString("utf8");
}
/** Wartet auf die n-te Mail an `an` und gibt ihren Text (Kopf und Rumpf, dekodiert) zurück. */
async function mailAn(an, n = 1) {
  for (let i = 0; i < 300; i++) {
    const mails = [];
    for (const f of (await readdir(POSTFACH)).filter((x) => x.endsWith(".json")).sort()) {
      const m = JSON.parse(await readFile(path.join(POSTFACH, f), "utf8"));
      if (m.an.includes(an)) mails.push(qp(m.roh.replace(/(^|\r\n)\.\./g, "$1.")));
    }
    if (mails.length >= n) return mails[n - 1];
    await new Promise((r) => setTimeout(r, 100));
  }
  throw new Error(`keine ${n}. Mail an ${an}`);
}
/** Token aus dem Link `pfad#token=…` der n-ten Mail an `an`. */
async function tokenAusMail(an, pfad, n = 1) {
  const t = new RegExp(`${pfad}#token=([A-Za-z0-9_%.-]+)`).exec(await mailAn(an, n));
  expect(t, `Link ${pfad} in der Mail`).not.toBeNull();
  return decodeURIComponent(/** @type {RegExpExecArray} */ (t)[1]);
}

/* Z19: Bestätigung der eigenen Mailadresse (CENTRIC_MAILBESTAETIGUNG=angebot) — Beschäftigte am Telefon, Mehr →
   E-Mail-Adresse → Code per Mail → Bestätigen. */
test("Z19 Mailbestätigung @390: Code an die eigene Adresse, einlösen, bestätigt", async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== PROJEKT, "Breiten setzt die Spec selbst");
  test.skip(!AN || !["angebot", "pflicht"].includes(String(process.env.CENTRIC_MAILBESTAETIGUNG)), "nur über e2e/schalter-lauf.mjs");
  test.setTimeout(120000);
  await page.setViewportSize({ width: 390, height: 844 });
  const adresse = `w5mailbest${testInfo.retry}@centric-dienstplanung.de`;
  await anmelden(page, "mitarbeiter");
  await page.locator(".m-tabs button", { hasText: "Mehr" }).first().click();
  await page.getByRole("button", { name: /^Benachrichtigungen/ }).click();
  const feld = page.getByLabel("E-Mail-Adresse", { exact: true });
  await feld.fill(adresse);
  await feld.blur();
  await page.waitForLoadState("networkidle", { timeout: 15000 }).catch(() => {});
  const senden = page.getByRole("button", { name: "Code per E-Mail senden" });
  await expect(senden).toBeVisible({ timeout: 15000 });
  await senden.click();
  const text = await mailAn(adresse);
  const code = (/Bestätigungscode: ([A-Z0-9-]+)/.exec(text) || [])[1];
  expect(code, "Code in der Mail").toBeTruthy();
  expect(text, "kein Name in der Mail").not.toMatch(/Ines|Sommer/);
  await page.getByLabel("Bestätigungscode").fill(code);
  await page.getByRole("button", { name: "Bestätigen", exact: true }).click();
  await expect(page.getByText("Adresse bestätigt.")).toBeVisible();
});

for (const [name, groesse] of [["1440", { width: 1440, height: 900 }], ["390", { width: 390, height: 844 }]]) {
  test(`Registrierung → Mail → Passwort → Zurücksetzen → Testbetrieb → zweiter Faktor → Betrieb @${name}`, async ({ page }, testInfo) => {
    test.skip(testInfo.project.name !== PROJEKT, "Breiten setzt die Spec selbst");
    test.skip(!AN, "nur über e2e/schalter-lauf.mjs (Schalter an, lokaler Mailweg)");
    test.setTimeout(180000);
    await page.setViewportSize(groesse);
    /* Eigenes Postfach je Lauf: Plus-Adressen derselben Adresse teilen sich den einen Testbetrieb (W6e, Anspruch je
       Postfach) — die zweite Breite bekäme sonst zu Recht „kein Testbetrieb mehr“. Zugestellt wird nur lokal. */
    const email = `w5schalter${name}r${testInfo.retry}@centric-dienstplanung.de`;

    /* Z4: Registrierung über die Anmeldeseite */
    await page.goto("/", { waitUntil: "load" });
    await page.getByRole("button", { name: "Konto registrieren" }).click();
    await page.getByLabel("E-Mail-Adresse").fill(email);
    await page.getByLabel("Vorname").fill("Jörg");
    await page.getByLabel("Nachname").fill("Weiß");
    await page.getByLabel("Name des Betriebs").fill("Prüfhaus Süd");
    await page.getByRole("button", { name: "Registrieren", exact: true }).click();
    await expect(page.locator("[data-konto-hinweis]")).toBeVisible();

    /* Z4: Bestätigungslink aus der Mail, erstes Passwort */
    const tReg = await tokenAusMail(email, "/verifizieren");
    await page.goto(`/verifizieren#token=${encodeURIComponent(tReg)}`, { waitUntil: "load" });
    await page.getByRole("button", { name: "Adresse bestätigen" }).click();
    await page.getByLabel("Neues Passwort").fill(PASSWORT);
    await page.getByLabel("Passwort wiederholen").fill(PASSWORT);
    await page.getByRole("button", { name: "Passwort speichern" }).click();
    await expect(page.locator('[data-verifizieren="fertig"]')).toBeVisible();
    expect(new URL(page.url()).hash, "Token bleibt nicht in der Adresszeile").toBe("");
    await page.getByRole("button", { name: "Zur Anmeldung" }).click();

    /* Z20: Passwort vergessen → Rücksetzlink → neues Passwort */
    await page.locator("[data-passwort-vergessen-verweis]").click();
    await page.locator("#vergessen-email").fill(email);
    await page.getByRole("button", { name: "Link anfordern" }).click();
    await expect(page.locator('[data-passwort-vergessen="gesendet"]')).toBeVisible();
    const tZr = await tokenAusMail(email, "/zuruecksetzen", 2);
    await page.goto(`/zuruecksetzen#token=${encodeURIComponent(tZr)}`, { waitUntil: "load" });
    await page.getByLabel("Neues Passwort").fill(NEU);
    await page.getByLabel("Passwort wiederholen").fill(NEU);
    await page.getByRole("button", { name: "Passwort speichern" }).click();
    await expect(page.locator('[data-zuruecksetzen="fertig"]')).toBeVisible();
    await page.getByRole("button", { name: "Zur Anmeldung" }).click();

    /* Z3: Konto-Anmeldung (altes Passwort gilt nicht mehr); Konto ohne Betrieb */
    await page.locator("#konto-email").fill(email);
    await page.locator("#konto-passwort").fill(PASSWORT);
    await page.locator("[data-konto-einstieg]").getByRole("button", { name: "Anmelden", exact: true }).click();
    await expect(page.locator("[data-konto-einstieg]").getByRole("alert")).toBeVisible();
    await page.locator("#konto-passwort").fill(NEU);
    await page.locator("[data-konto-einstieg]").getByRole("button", { name: "Anmelden", exact: true }).click();
    await expect(page.locator("[data-konto-leer]")).toBeVisible();

    /* Z21: Testbetrieb anlegen. Ohne CENTRIC_ROLLEN_ZWEIFAKTOR_PFLICHT=1 gleich in der Liste (kein Faktor); mit der
       Pflicht (Z8/Z22) erst die Ersteinrichtung des zweiten Faktors am Konto. */
    await page.getByRole("button", { name: "Testbetrieb anlegen" }).click();
    if (!PFLICHT) {
      await expect(page.locator("[data-konto-ersteinrichtungscode]")).toHaveCount(0);
      const b = page.locator("[data-konto-angemeldet] button[data-raum]").first();
      await expect(b).toHaveText("Prüfhaus Süd");
      await b.click();
      await page.waitForSelector(".m-tabs, .kopfleiste, .tc-kopf", { timeout: 30000 });
      return;
    }
    await expect(page.locator("[data-konto-ersteinrichtungscode]")).toBeVisible();
    /* Nr. 47: geführte Einrichtung — Schritt 1 mit Begründung und Apps, Schritt 2 mit QR-Code, Fehlerhilfe bei falschem Code */
    await expect(page.locator('[data-faktor-schritt="vorbereiten"]')).toHaveText("Schritt 1 von 4: App holen");
    await expect(page.locator("[data-faktor-einfuehrung]")).toContainText("Warum ein zweiter Faktor?");
    await page.locator("#konto-faktor-passwort").fill(NEU);
    await page.getByRole("button", { name: "Einrichtung beginnen" }).click();
    const geheimnis = (await page.locator("[data-konto-geheimnis]").innerText()).trim();
    await expect(page.locator("[data-faktor-qr]")).toBeVisible();
    await page.locator("#konto-faktor-code").fill("000000");
    await page.getByRole("button", { name: "Mit Code bestätigen" }).click();
    await expect(page.locator('[data-faktor-code-hilfe="falsch"]')).toBeVisible();
    await page.locator("#konto-faktor-code").fill(totp(geheimnis));
    await page.getByRole("button", { name: "Mit Code bestätigen" }).click();
    await expect(page.locator("[data-konto-wiederherstellung] span").first()).toBeVisible();
    await page.getByLabel("Ich habe die Wiederherstellungscodes sicher abgelegt.").check();
    await page.getByRole("button", { name: "Weiter", exact: true }).click();   // Nr. 47: danach der Abschluss mit den künftigen Abläufen
    await expect(page.locator("[data-faktor-erfolg]")).toBeVisible();
    await page.getByRole("button", { name: "Weiter zur Anmeldung" }).click();

    /* Z22/Z8: Anmeldung mit Passwort und Code aus der App (nächster Zeitschritt: kein Wiedergebrauch) */
    await expect(page.locator("[data-konto-faktor-fertig]")).toBeVisible();
    await page.locator("#konto-passwort").fill(NEU);
    await page.locator("#konto-zf").fill(totp(geheimnis, 1));
    await page.locator("[data-konto-einstieg]").getByRole("button", { name: "Anmelden", exact: true }).click();
    const betrieb = page.locator("[data-konto-angemeldet] button[data-raum]").first();
    await expect(betrieb).toBeVisible();

    /* Betrieb öffnen: die Anwendung lädt als Leitung des Testbetriebs */
    await betrieb.click();
    await page.waitForSelector(".m-tabs, .kopfleiste, .tc-kopf", { timeout: 30000 });
  });
}
