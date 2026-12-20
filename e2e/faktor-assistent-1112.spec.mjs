/* Geführte 2FA-Einrichtung (Betreiberauftrag Nr. 47, 11.12.2026): der Assistent Ende zu Ende im Browser.

   Weg: Anmeldeseite → „Zweiten Faktor einrichten oder verwalten“ mit einem FRISCHEN Leitungscode. Den legt die Spec je
   Breite selbst an (Betreiber des Testservers, eigener Wegwerfbetrieb, wie e2e/hauptfunktionen-personal-plan.spec.mjs);
   geteilte Zugänge der Suite bleiben unberührt. Geprüft wird:
     Einführung (Begründung, drei Apps mit Play-Store- und App-Store-Verweis, nichts wird geöffnet) · QR-Code und Schlüssel
     stimmen überein · Weg für dasselbe Smartphone · falscher Code → Fehlerhilfe und Uhrzeitprüfung · richtiger Code →
     Wiederherstellungscodes (Speichern als Datei, Kopieren, Haken vor „Weiter“) · nach „Weiter“ sind die Codes aus der
     Seite weg · Abschluss mit künftiger Anmeldung, Gerätewechsel und Verlust · die künftige Anmeldung läuft so, wie der
     Abschluss sie beschreibt · kein waagerechter Überlauf bei 390 und 1024 · axe (WCAG 2.2 AA) auf den Schritten.
   Nur gegen den eigenen Testserver der Suite (e2e/global-setup.mjs, Loopback, Wegwerfdaten); Start isoliert:
     werkzeug/isoliert.sh -- npx playwright test e2e/faktor-assistent-1112.spec.mjs --project=1024x768 --trace off
   zeit-ok: TOTP nach der Zeitbasis der Abnahme (versatzMs), wie der Testserver rechnet; der Code des nächsten Zeitschritts
   vermeidet die Wiederholungssperre. Es werden keine Werte ausgegeben. */
import { test, expect, axePruefen } from "./hilfen.mjs";
import { BASIS, BETREIBER_VAR } from "./umgebung.mjs";
import { versatzMs } from "./zeitbasis.mjs";
import { hotp, base32Dekodieren, schrittZu } from "../server/lib/zweifaktor.mjs";
import { qrSvgPfad } from "../src/lib/qr.js";

const PROJEKT = "1024x768";
const BREITEN = [["1024", { width: 1024, height: 768 }], ["390", { width: 390, height: 844 }]];
const totp = (b32, d = 0) => hotp(base32Dekodieren(b32.replace(/\s+/g, "")), schrittZu(Date.now() + versatzMs()) + d);

let xff = 0;
async function api(pfad, { methode = "GET", rumpf, token } = {}) {
  xff += 1;
  const a = await fetch(BASIS + pfad, { method: methode, headers: { "content-type": "application/json",
    "x-forwarded-for": `10.74.${Math.floor(xff / 250) % 250}.${(xff % 250) + 1}`, ...(token ? { authorization: `Bearer ${token}` } : {}) },
  body: methode === "GET" ? undefined : JSON.stringify(rumpf || {}) });
  return { status: a.status, ...(await a.json().catch(() => ({}))) };
}

const CODES = {};
test.describe.serial("Geführte 2FA-Einrichtung (Nr. 47)", () => {
  test.beforeAll(async ({}, testInfo) => {
    if (testInfo.project.name !== PROJEKT) return;
    const bcode = process.env[BETREIBER_VAR];
    if (!bcode) throw new Error("Kein Betreibercode (global-setup.mjs gelaufen?)");
    const bt = (await api("/api/anmelden", { methode: "POST", rumpf: { zugangscode: bcode } })).token;
    /* Je Breite ein eigener Betrieb: Ein Erstanmeldecode (Leitung ohne Person) legt bei der ersten Anmeldung die erste Leitungsperson
       des leeren Betriebs an; ein zweiter Code im selben Betrieb gilt danach nicht mehr (erstleitung.mjs, grund „belegt“). */
    for (const [name] of BREITEN) {
      const raum = `faktor-e2e-${name}-${Date.now().toString(36)}`;     // zeit-ok: nur eindeutiger Raumname je Lauf
      const a = await api("/api/bestand-anlegen", { methode: "POST", token: bt, rumpf: { bestand: raum, vorlage: "leer", name: `Haus Faktor E2E ${name}` } });
      if (a.status !== 200) throw new Error(`Betrieb ${a.status}`);
      const z = await api("/api/zugaenge", { methode: "POST", token: bt, rumpf: { bestand: raum, eintraege: [{ rolle: "leitung", personId: null }] } });
      if (z.status !== 200) throw new Error(`Zugang ${z.status}`);
      CODES[name] = z.zugaenge[0].code;
    }
  });

  test.beforeEach(async ({}, testInfo) => {
    test.skip(testInfo.project.name !== PROJEKT, "Ablauf einmal je Lauf; die Breiten stellt die Spec selbst ein");
    test.skip(!versatzMs(), "braucht die feste Abnahmeuhr des eigenen Testservers");
  });

  for (const [name, groesse] of BREITEN) {
    test(`Einrichtung vom QR-Code bis zur künftigen Anmeldung @${name}`, async ({ page, context }, testInfo) => {
      test.setTimeout(180000);
      await context.grantPermissions(["clipboard-read", "clipboard-write"], { origin: new URL(BASIS).origin }).catch(() => {});
      await page.setViewportSize(groesse);
      const ohneUeberlauf = async (wo) => {
        const [breit, fenster] = await page.evaluate(() => [document.documentElement.scrollWidth, window.innerWidth]);
        expect(breit, `${wo}: kein waagerechter Überlauf`).toBeLessThanOrEqual(fenster);
      };
      await page.goto("/", { waitUntil: "load" });
      await page.getByRole("button", { name: "Zweiten Faktor einrichten oder verwalten" }).click();

      /* 1 und 2 und 3: Begründung, Apps, offizielle Bezugsquellen — nur lesen, nichts öffnen. */
      const einf = page.locator("[data-faktor-einfuehrung]");
      await expect(einf).toBeVisible();
      await einf.getByText("Warum ein zweiter Faktor?").click();
      await expect(einf).toContainText("Ohne den Code von deinem Smartphone");
      await expect(einf).toContainText("Mitarbeiter-Zugänge brauchen keine zusätzliche App");
      await einf.getByText("Welche App brauche ich?").click();
      for (const id of ["google", "microsoft", "2fas"]) {
        const app = einf.locator(`[data-faktor-app="${id}"]`);
        await expect(app).toBeVisible();
        expect(await app.locator('a[href^="https://play.google.com/store/apps/details?id="]').count(), `${id}: Google Play`).toBe(1);
        expect(await app.locator('a[href^="https://apps.apple.com/app/"]').count(), `${id}: App Store`).toBe(1);
        for (const href of await app.locator("a").evaluateAll((l) => l.map((a) => a.href)))
          expect(href, `${id}: nur https`).toMatch(/^https:\/\//);
      }
      await ohneUeberlauf("Einführung");
      await axePruefen(page, testInfo, "faktor-assistent-einfuehrung");

      /* Stand abfragen → Einrichten */
      await page.getByLabel("Zugangscode").last().fill(CODES[name]);   // der Abschnitt steht unter dem Anmeldefeld
      await page.getByRole("button", { name: "Stand abfragen" }).click();
      await expect(page.getByText("Stand: nicht eingerichtet")).toBeVisible();
      await page.getByRole("button", { name: "Einrichten", exact: true }).click();

      /* 4 und 5: QR-Code und derselbe Schlüssel zum Abtippen und für dasselbe Smartphone */
      const schluessel = page.locator("[data-faktor-schluessel]");
      await expect(schluessel).toBeVisible();
      await expect(page.locator('[data-faktor-schritt="app"]')).toHaveText("Schritt 2 von 4: In der App einrichten");
      const qr = schluessel.locator("[data-faktor-qr]");
      await expect(qr).toBeVisible();
      const kasten = await qr.boundingBox();
      expect(kasten && kasten.width, "QR-Code mindestens 150 px breit").toBeGreaterThanOrEqual(150);
      const geheimnis = (await schluessel.locator("[data-faktor-geheimnis]").innerText()).trim();
      expect(geheimnis).toMatch(/^([A-Z2-7]{4} ?)+$/);
      const adresse = await schluessel.locator("[data-faktor-in-app]").getAttribute("href");
      expect(adresse).toMatch(/^otpauth:\/\/totp\//);
      expect(new URL(adresse).searchParams.get("secret"), "Schlüssel im QR gleich dem angezeigten").toBe(geheimnis.replace(/\s+/g, ""));
      const erwartet = qrSvgPfad(adresse);
      expect(await qr.locator("path").getAttribute("d"), "der gezeichnete QR-Code ist der der Adresse").toBe(erwartet.pfad);
      await expect(schluessel.locator("[data-faktor-gleiches-geraet]")).toContainText("In der App öffnen");
      await ohneUeberlauf("QR-Code");
      await axePruefen(page, testInfo, "faktor-assistent-qr");

      /* Kopieren des Schlüssels (nur wenn der Browser die Zwischenablage freigibt; sonst die Meldung dazu) */
      await schluessel.locator("[data-faktor-kopieren]").click();
      await expect(schluessel.getByRole("status").first()).toBeVisible();

      /* 6, 7 und 14: falscher Code → Fehlerhilfe, Uhrzeitprüfung */
      await page.getByLabel("Code aus der App").fill("000000");
      await page.getByRole("button", { name: "Mit Code bestätigen" }).click();
      const hilfe = page.locator('[data-faktor-code-hilfe="falsch"]');
      await expect(hilfe).toBeVisible();
      await expect(hilfe).toContainText("Der Code wurde nicht angenommen");
      await expect(hilfe).toContainText("Warte auf den nächsten Code");
      await expect(hilfe.locator("[data-faktor-uhr]"), "bei falschem Code ist die Uhrhilfe schon offen").toHaveAttribute("open", "");
      await hilfe.locator("[data-faktor-uhr-pruefen]").click();
      await expect(hilfe.locator("[data-faktor-uhr-befund]")).toBeVisible();
      await expect(hilfe).toContainText("Datum und Uhrzeit automatisch");
      await ohneUeberlauf("Fehlerhilfe");

      /* 6: richtiger Code → Wiederherstellungscodes (8 und 9) */
      await page.getByLabel("Code aus der App").fill(totp(geheimnis));
      await page.getByRole("button", { name: "Mit Code bestätigen" }).click();
      const verwahren = page.locator("[data-faktor-verwahren]");
      await expect(verwahren).toBeVisible();
      await expect(page.locator('[data-faktor-schritt="codes"]')).toHaveText("Schritt 3 von 4: Wiederherstellungscodes sichern");
      const codes = (await verwahren.locator("div > span").allInnerTexts()).map((t) => t.trim()).filter(Boolean);
      expect(codes.length, "zehn Wiederherstellungscodes").toBe(10);
      await expect(verwahren).toContainText("nicht noch einmal anzeigen");
      await expect(verwahren.locator("[data-faktor-verwahrung]")).toContainText("Screenshot");
      const weiter = page.getByRole("button", { name: "Weiter", exact: true });
      await expect(weiter, "ohne Haken kein Weiter").toBeDisabled();

      const [datei] = await Promise.all([page.waitForEvent("download"), verwahren.locator("[data-faktor-codes-datei]").click()]);
      expect(datei.suggestedFilename()).toBe("centric-wiederherstellungscodes.txt");
      const pfad = await datei.path();
      const inhalt = (await import("node:fs")).readFileSync(pfad, "utf8");
      for (const c of codes) expect(inhalt).toContain(c);
      await expect(verwahren.getByText("Datei gespeichert")).toBeVisible();

      await verwahren.locator("[data-faktor-codes-kopieren]").click();
      await expect(verwahren.getByRole("status").last()).toBeVisible();
      await ohneUeberlauf("Wiederherstellungscodes");
      await axePruefen(page, testInfo, "faktor-assistent-codes");

      /* Haken → Weiter → Codes sind aus der Seite verschwunden, Abschluss (10 bis 13) */
      await verwahren.getByLabel("Ich habe die Wiederherstellungscodes sicher abgelegt.").check();
      await expect(weiter).toBeEnabled();
      await weiter.click();
      const nachher = page.locator('[data-faktor-nachher="zugang"]');
      await expect(nachher).toBeVisible();
      await expect(nachher.locator("[data-faktor-erfolg]")).toContainText("Der zweite Faktor ist eingerichtet");
      await expect(nachher.locator("[data-faktor-anmeldung]")).toContainText("Zugangscode");
      await nachher.locator("summary", { hasText: "Neues Smartphone" }).click();
      await expect(nachher.locator("[data-faktor-wechsel]")).toContainText("Leitung oder den Betreiber");
      await nachher.locator("summary", { hasText: "Smartphone verloren oder kaputt" }).click();
      await expect(nachher.locator("[data-faktor-verlust]")).toContainText("Wiederherstellungscodes");
      await expect(nachher.locator('a[href^="mailto:"]')).toBeVisible();
      await expect(page.locator("[data-faktor-verwahren]"), "Codes nicht mehr im Dokument").toHaveCount(0);
      const seite = await page.locator("body").innerText();
      for (const c of codes) expect(seite.includes(c), "kein Wiederherstellungscode mehr auf der Seite").toBe(false);
      await ohneUeberlauf("Abschluss");
      await axePruefen(page, testInfo, "faktor-assistent-abschluss");

      /* Künftige Anmeldung, wie der Abschluss sie beschreibt: Zugangscode, dann Code aus der App. */
      await page.goto("/", { waitUntil: "load" });
      await page.locator("#code").fill(CODES[name]);
      await page.getByRole("button", { name: "Anmelden", exact: true }).first().click();
      const feld = page.locator("#zweifaktor");
      await expect(feld, "nach dem Zugangscode fragt CENTRIC nach dem Code aus der App").toBeVisible();
      await feld.fill(totp(geheimnis, 1));
      await page.getByRole("button", { name: "Anmelden", exact: true }).first().click();
      await page.waitForSelector(".m-tabs, .kopfleiste, .tc-kopf", { timeout: 30000 });
    });
  }
});
