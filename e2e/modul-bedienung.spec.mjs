/* WP-19.13: Bedienprüfung der zwölf Branchenmodule bei 390 und 1280 px (isolierte Testumgebung, e2e/module-testumgebung.mjs; keine fachliche Abnahme). */
import { test, expect, anmeldenMitCode, geheZu } from "./hilfen.mjs";
import { moduleUmgebung, BEDIEN_BREITEN } from "./module-testumgebung.mjs";
import { MODULE_TAG, MODULE_PERSONEN } from "./module-seed.mjs";
import { herkunftFuerTest } from "./herkunft.mjs";
import { uhrVersetzen, versatzMs } from "./zeitbasis.mjs";

const U = moduleUmgebung();
test.use({ baseURL: U ? U.basis : undefined });
test.describe.configure({ timeout: 240_000 });
const [LERCHE] = MODULE_PERSONEN;
/** Abfragen, mit denen die App abgeschaltete Funktionen erkennt (kein Fehler der Module). */
const ABGESCHALTET = /\/status$|^\/starten\/modus$|^\/api\/registrierung\/angebot$/;

const bereich = (page) => page.getByRole("region", { name: "Branchenmodule", exact: true });
const zeile = (page, name) => bereich(page).getByRole("article", { name, exact: true });
const oberflaeche = (page, titel) => bereich(page).getByRole("region", { name: titel, exact: true });
const knopf = (ort, name) => ort.getByRole("button", { name, exact: true });

/** Abgeschnittene, herausragende und verdeckte Elemente in der Region „Branchenmodule“. */
async function layout(page) {
  return bereich(page).evaluate((wurzel) => {
    const funde = [];
    const name = (e) => `${e.tagName.toLowerCase()} „${(e.getAttribute("aria-label") || e.textContent || e.value || "").trim().replace(/\s+/g, " ").slice(0, 60)}“`;
    if (document.documentElement.scrollWidth > window.innerWidth) funde.push(`Seite scrollt waagrecht (${document.documentElement.scrollWidth} > ${window.innerWidth})`);
    const rollt = (e) => { for (let p = e.parentElement; p; p = p.parentElement) if (/(auto|scroll)/.test(getComputedStyle(p).overflowX) && p.scrollWidth > p.clientWidth) return true; return false; };
    for (const e of wurzel.querySelectorAll("button,input,select,textarea,label,h2,h3,h4,h5,p,li,td,th,dt,dd,legend,fieldset,article,table")) {
      const r = e.getBoundingClientRect();
      if (!r.width || !r.height) continue;
      const s = getComputedStyle(e);
      if ((r.right > window.innerWidth + 1 || r.left < -1) && !rollt(e)) funde.push(`ragt hinaus (${Math.round(r.left)}..${Math.round(r.right)}): ${name(e)}`);
      const rand = e.parentElement.closest("article,section,fieldset,div");
      if (rand && !rollt(e) && !["fieldset", "div"].includes(e.tagName.toLowerCase()) && r.right > rand.getBoundingClientRect().right + 2)
        funde.push(`ragt aus dem Rahmen (${Math.round(r.right - rand.getBoundingClientRect().right)} px): ${name(e)}`);
      if (/(hidden|clip)/.test(s.overflowX) && e.scrollWidth > e.clientWidth + 1 && !["INPUT", "SELECT", "TEXTAREA"].includes(e.tagName)) funde.push(`Text abgeschnitten: ${name(e)}`);
      if (["BUTTON", "INPUT", "SELECT", "TEXTAREA"].includes(e.tagName)) {
        if (!["checkbox", "radio"].includes(e.type) && r.width < 60 && e.tagName !== "BUTTON") funde.push(`Feld nur ${Math.round(r.width)} px breit: ${name(e)}`);
        e.scrollIntoView({ block: "center" });
        const q = e.getBoundingClientRect();
        const oben = document.elementFromPoint(q.left + q.width / 2, q.top + q.height / 2);
        if (oben && oben !== e && !e.contains(oben) && !(oben.closest("label") && oben.closest("label").contains(e))) funde.push(`verdeckt von ${name(oben)}: ${name(e)}`);
      }
    }
    return [...new Set(funde)];
  });
}

/** Speichern abwarten; Absagen werden als Fund gemeldet, nicht als Abbruch. */
async function speichern(page, funde, was, bedienen) {
  const antwort = page.waitForResponse((r) => ["PUT", "POST", "PATCH"].includes(r.request().method()) && new URL(r.url()).pathname.startsWith("/api/"), { timeout: 20000 }).catch(() => null);
  await bedienen();
  const a = await antwort;
  if (!a) funde.push(`${was}: nichts gesendet`);
  else if (a.status() >= 300) funde.push(`${was}: ${a.status()} ${(await a.text()).slice(0, 160)}`);
}

async function pruefen(page, funde, was) { for (const f of await layout(page)) funde.push(`${was}: ${f}`); }
/** Nach dem Übernehmen muss der Knopf wieder gesperrt sein (Entwurf = gespeichert). */
async function ruhtNachSpeichern(funde, was, k) {
  await expect(k).toBeDisabled({ timeout: 4000 }).catch(() => funde.push(`${was}: „Übernehmen“ bleibt nach dem Speichern bedienbar`));
}

for (const breite of BEDIEN_BREITEN) {
  test.describe(`Bedienung der Branchenmodule @ ${breite}`, () => {
    const [width, height] = breite.split("x").map(Number);
    test.use({ viewport: { width, height }, hasTouch: width < 1000 });
    test.beforeEach(({}, testInfo) => {
      test.skip(!U || !U.bedienung, "Testumgebung der Module nicht gestartet (fremder Container)");
      test.skip(testInfo.project.name !== "390x844", "setzt die Breite selbst; läuft nur einmal");
    });

    test("je Modul: einschalten, eine Aktion, Anzeige und Erreichbarkeit", async ({ page, browser }, testInfo) => {
      const funde = [];
      const beobachten = (p, wer) => {
        p.on("pageerror", (e) => funde.push(`${wer}: Seitenfehler ${e.message.slice(0, 160)}`));
        p.on("console", (m) => { if ((m.type() === "error" || m.type() === "warning") && !/^Failed to load resource|blocked by Playwright/.test(m.text())) funde.push(`${wer}: Konsole ${m.type()} ${m.text().slice(0, 160)}`); });
        p.on("response", (r) => { const pfad = new URL(r.url()).pathname; if (r.status() >= 400 && !(r.request().method() === "GET" && ABGESCHALTET.test(pfad)) && !(r.status() === 404 && r.request().method() === "POST" && pfad === "/api/einladung/stapel")) funde.push(`${wer}: ${r.status()} ${r.request().method()} ${pfad}`); });
      };
      beobachten(page, "Leitung");
      const schritt = async (was, fn) => { try { await fn(); } catch (e) { funde.push(`${was}: ABBRUCH ${String(e.message).replace(/\s+/g, " ").slice(0, 250)}`); } };
      const codes = U.bedienung[breite].codes;
      await anmeldenMitCode(page, codes.leitung);
      await geheZu(page, "Betrieb");
      await expect(bereich(page)).toBeVisible({ timeout: 20000 });

      for (const name of ["Objektbezogene Posten", "Anlagenbindung", "Maschinenqualifikationen", "Geteilte Dienste", "Funktionsdienste",
        "Bereitschaftsdienst und Rufbereitschaft mit Anrechnung", "Rotationen", "Pflegequalifikationen", "Bereichs- und Wachabteilungsplanung", "Kontischichtmodelle mit Stufenversatz"]) {
        const z = zeile(page, name);
        if (!(await z.count())) { funde.push(`Modulzeile fehlt: ${name} (vorhanden: ${(await bereich(page).getByRole("article").evaluateAll((a) => a.map((x) => x.getAttribute("aria-label")))).join(", ")})`); continue; }
        await speichern(page, funde, `${name} einschalten`, () => knopf(z, "Einschalten").click());
      }
      for (const name of ["Wachbuch", "Objektbericht"]) {
        const z = zeile(page, name);
        await z.getByLabel(/Dokumentierte Grundlage/).fill("BV synthetisch");
        await z.getByRole("checkbox", { name: /Voraussetzungen der Mitbestimmung/ }).check();
        await speichern(page, funde, `${name} einschalten`, () => knopf(z, "Einschalten").click());
      }
      await pruefen(page, funde, "Modulzeilen");

      await schritt("Posten", async () => {
        const posten = oberflaeche(page, "Posten je Objekt").getByRole("region", { name: "Objekte und Posten pflegen" });
        await knopf(posten, "Objekt hinzufügen").click();
        await posten.getByLabel("Name des Objekts").fill("Verwaltungsgebäude Nordwestliches Gewerbegebiet");
        await knopf(posten, "Posten hinzufügen").click();
        await posten.getByLabel("Name des Postens").fill("Pforte Haupteingang");
        await posten.getByLabel("Soll im Dienst Frühdienst").fill("1");
        await pruefen(page, funde, "Posten (Entwurf)");
        await speichern(page, funde, "Posten übernehmen", () => knopf(posten, "Änderungen übernehmen").click());
        await ruhtNachSpeichern(funde, "Posten", knopf(posten, "Änderungen übernehmen"));
        await speichern(page, funde, "Posten einteilen", () => page.getByRole("combobox", { name: `Posten für ${LERCHE.name} am ${MODULE_TAG}` }).selectOption({ index: 1 }));
        const wechsel = oberflaeche(page, "Posten je Objekt").getByRole("region", { name: `Postenwechsel am ${MODULE_TAG}` });
        await wechsel.getByLabel(`Wechsel ab (Uhrzeit) für ${LERCHE.name}`).fill("10:00");
        await wechsel.getByLabel(`Neuer Posten für ${LERCHE.name}`).selectOption({ index: 1 });
        await knopf(wechsel, "Wechsel hinzufügen").click();
        await pruefen(page, funde, "Posten");
      });

      await schritt("Objektbericht", async () => {
        const bericht = oberflaeche(page, "Objektbericht (Vorschau)");
        const datei = page.waitForEvent("download", { timeout: 8000 }).catch(() => null);
        await knopf(bericht, "Als CSV herunterladen").click();
        if (!(await datei)) funde.push("Objektbericht: kein Download");
        await pruefen(page, funde, "Objektbericht");
      });

      await schritt("Anlagen", async () => {
        const anlagen = oberflaeche(page, "Anlagen").getByRole("region", { name: "Anlagen pflegen" });
        await knopf(anlagen, "Anlage hinzufügen").click();
        await anlagen.getByLabel("Name der Anlage").fill("Verpackungsstraße Halle 3 Ost");
        await anlagen.getByLabel("Mindestbesetzung im Dienst Frühdienst").fill("1");
        await anlagen.getByRole("checkbox", { name: /^Laufzeitkalender/ }).check();
        await anlagen.getByRole("button", { name: /^Ausnahme für .* hinzufügen$/ }).click();
        await pruefen(page, funde, "Anlagen (Entwurf)");
        await speichern(page, funde, "Anlagen übernehmen", () => knopf(anlagen, "Anlagen übernehmen").click());
        await ruhtNachSpeichern(funde, "Anlagen", knopf(anlagen, "Anlagen übernehmen"));
        const mq = oberflaeche(page, "Qualifikationen je Anlage");
        await speichern(page, funde, "Bedienung anlegen", () => mq.getByRole("button", { name: /^Bedienung für .* anlegen$/ }).click());
        await pruefen(page, funde, "Maschinenqualifikation");
      });

      await schritt("Geteilter Dienst", async () => {
        const geteilt = oberflaeche(page, "Abschnitte des geteilten Dienstes");
        await knopf(geteilt, "Zweiten Abschnitt für Frühdienst anlegen").click();
        await geteilt.getByLabel("Beginn des zweiten Abschnitts von Frühdienst").fill("18:00");
        await geteilt.getByLabel("Ende des zweiten Abschnitts von Frühdienst").fill("21:00");
        await speichern(page, funde, "Zweiter Abschnitt", () => knopf(geteilt, "Zweiten Abschnitt von Frühdienst übernehmen").click());
        await pruefen(page, funde, "Geteilter Dienst");
      });

      await schritt("Funktionsdienst", async () => {
        const funktion = oberflaeche(page, "Funktionsbereiche");
        const fb = funktion.getByRole("region", { name: "Funktionsbereiche pflegen" });
        await knopf(fb, "Funktionsbereich hinzufügen").click();
        await fb.getByLabel("Name des Funktionsbereichs").fill("Leitstelle und Alarmempfang");
        await fb.getByLabel(/^Soll von .* im Dienst Frühdienst$/).fill("1");
        await speichern(page, funde, "Funktionsbereiche übernehmen", () => knopf(fb, "Funktionsbereiche übernehmen").click());
        await ruhtNachSpeichern(funde, "Funktionsbereiche", knopf(fb, "Funktionsbereiche übernehmen"));
        await speichern(page, funde, "Funktion einteilen", () => funktion.getByRole("combobox", { name: `Funktionsbereich für ${LERCHE.name} am ${MODULE_TAG}` }).selectOption({ index: 1 }));
        await pruefen(page, funde, "Funktionsdienst");
      });

      await schritt("Bereitschaft", async () => {
        const bereit = oberflaeche(page, "Bereitschaft");
        const stufen = bereit.getByRole("region", { name: "Bereitschaftsstufen pflegen" });
        await knopf(stufen, "Stufe hinzufügen").click();
        await stufen.getByLabel("Name der Stufe").fill("Stufe A");
        await stufen.getByLabel(/^Faktor von/).fill("0.5");
        await speichern(page, funde, "Stufen übernehmen", () => knopf(stufen, "Stufen übernehmen").click());
        await ruhtNachSpeichern(funde, "Stufen", knopf(stufen, "Stufen übernehmen"));
        const ein = bereit.getByRole("region", { name: `Bereitschaft eintragen am ${MODULE_TAG}` });
        await ein.getByLabel("Person", { exact: true }).selectOption({ label: LERCHE.name });
        await ein.getByLabel("Beginn", { exact: true }).fill("20:00");
        await ein.getByLabel("Ende", { exact: true }).fill("06:00");
        await knopf(ein, "Inanspruchnahme hinzufügen").click();
        await ein.getByLabel("Inanspruchnahme 1 von").fill("23:00");
        await ein.getByLabel("Inanspruchnahme 1 bis").fill("23:30");
        await pruefen(page, funde, "Bereitschaft (Entwurf)");
        await speichern(page, funde, "Bereitschaft eintragen", () => knopf(ein, "Bereitschaft eintragen").click());
        await pruefen(page, funde, "Bereitschaft");
      });

      await schritt("Pflegequalifikation", async () => {
        const niv = oberflaeche(page, "Pflegeniveaus im Dienst").getByRole("region", { name: "Pflegeniveaus pflegen" });
        await knopf(niv, "Niveau hinzufügen").click();
        await niv.getByLabel("Name des Niveaus").fill("Hilfskräfte");
        await speichern(page, funde, "Niveaus übernehmen", () => knopf(niv, "Niveaus übernehmen").click());
        await ruhtNachSpeichern(funde, "Niveaus", knopf(niv, "Niveaus übernehmen"));
        await pruefen(page, funde, "Pflegequalifikation");
      });

      await schritt("Rotation", async () => {
        const rot = oberflaeche(page, "Rotation").getByRole("region", { name: "Rotation eintragen" });
        await rot.getByLabel("Person", { exact: true }).selectOption({ label: LERCHE.name });
        await rot.getByLabel("Art", { exact: true }).selectOption("zugehoerigkeit");
        await rot.getByLabel("Von", { exact: true }).fill("2026-12-01");
        await speichern(page, funde, "Rotation eintragen", () => knopf(rot, "Rotation eintragen").click());
        await rot.getByLabel(/^Vermerk zur Bestätigung/).fill("Testvermerk");
        await speichern(page, funde, "Rotation bestätigen", () => rot.getByRole("button", { name: /^Wechsel bestätigen/ }).click());
        await pruefen(page, funde, "Rotation");
      });

      await schritt("Bereichsplan", async () => {
        const bp = oberflaeche(page, "Bereiche");
        const bpp = bp.getByRole("region", { name: "Bereiche pflegen" });
        await knopf(bpp, "Bereich hinzufügen").click();
        await bpp.getByLabel("Name des Bereichs").fill("Wohnbereich Gartenflügel");
        await bpp.getByLabel("Soll im Dienst Frühdienst").fill("2");
        await speichern(page, funde, "Bereich übernehmen", () => knopf(bpp, "Änderungen übernehmen").click());
        await ruhtNachSpeichern(funde, "Bereichsplan", knopf(bpp, "Änderungen übernehmen"));
        await speichern(page, funde, "Bereich zuordnen", () => bp.getByRole("combobox", { name: new RegExp(LERCHE.name) }).first().selectOption({ index: 1 }));
        await pruefen(page, funde, "Bereichsplan");
      });

      await schritt("Kontimodelle", async () => {
        const konti = oberflaeche(page, "Kontischicht-Assistent");
        await konti.getByLabel(/^Dienstfolge/).fill("F F S S N N - -");
        await konti.getByLabel("Gruppen").fill("4");
        await konti.getByLabel("Versatz in Tagen").fill("2");
        const uebernehmen = knopf(konti, "Als Schichtfolge übernehmen");
        if (await uebernehmen.count()) {
          await uebernehmen.click();
          await speichern(page, funde, "Schichtmodell anlegen", () => knopf(konti, "Schichtmodell anlegen").click());
        } else funde.push("Kontimodelle: kein Übernehmen");
        /* FB3-18: „Einstellungen speichern“ ist bewusst gesperrt, bis ein Parameter geändert wird (Vorgabe 40 h). */
        await konti.getByLabel("Vertragliche Wochenarbeitszeit (Stunden)").fill("38.5");
        await speichern(page, funde, "Kontimodelle Einstellungen", () => knopf(konti, "Einstellungen speichern").click());
        await pruefen(page, funde, "Kontimodelle");
      });

      await schritt("Regelwert", async () => {
        await bereich(page).getByRole("button", { name: "Regelwert bearbeiten" }).first().click();
        await pruefen(page, funde, "Regelwert");
      });

      await schritt("Tag leer", async () => {
        /* Tag leeren (Datumsfeld „löschen“ am Telefon): die Ansicht darf nicht abstürzen. */
        await bereich(page).getByLabel("Tag", { exact: true }).fill("");
        await page.waitForTimeout(500);
        if (!(await bereich(page).count())) funde.push("Tag geleert: Modulansicht verschwindet");
        else {
          await pruefen(page, funde, "Tag leer");
          const ohneTag = (await bereich(page).locator("h3,h4").allTextContents()).filter((t) => / am $/.test(t));
        if (ohneTag.length) funde.push(`Tag geleert, Überschriften ohne Datum: ${ohneTag.join(" | ")}`);
        }
      });

      await schritt("Ausschalten", async () => {
        /* Ausschalten: nur lesen. */
        await page.reload();
        await page.waitForSelector(".m-tabs, .kopfleiste, .tc-kopf", { timeout: 30000 });
        await geheZu(page, "Betrieb");
        await speichern(page, funde, "Posten ausschalten", () => knopf(zeile(page, "Objektbezogene Posten"), "Ausschalten").click());
        await pruefen(page, funde, "Posten aus");
      });

      /* Beschäftigte: Wachbucheintrag; Schichtverantwortung und Betriebsrat: eigene Ansicht. */
      await speichern(page, funde, "Posten wieder an", () => knopf(zeile(page, "Objektbezogene Posten"), "Einschalten").click());
      await schritt("Rollenansichten", async () => {
        for (const rolle of ["mitarbeiter", "schichtverantwortung"]) {
          const kontext = await browser.newContext({ baseURL: U.basis, viewport: { width, height }, hasTouch: width < 1000, serviceWorkers: "block", locale: "de-DE",
            extraHTTPHeaders: { "x-forwarded-for": herkunftFuerTest(`${testInfo.testId}-${rolle}`, testInfo.retry) } });
          const p = await kontext.newPage();
          beobachten(p, rolle);
          await p.addInitScript(uhrVersetzen, versatzMs());
          await anmeldenMitCode(p, codes[rolle]);
          const mehr = p.locator(".m-tabs").getByRole("button", { name: /^\s*Mehr/ });
          if (rolle === "mitarbeiter" && (await mehr.count())) await mehr.click();
          const ziel = p.getByRole("button", { name: /Wachbuch|Branchenmodule|Bereiche/ }).first();
          if (rolle === "schichtverantwortung") await geheZu(p, "Branchenmodule");
          if (rolle === "mitarbeiter" && !(await ziel.count())) funde.push(`${rolle}: kein Weg zur Modulansicht`);
          else {
            if (rolle === "mitarbeiter") await ziel.click();
            await expect(bereich(p)).toBeVisible();
            const form = bereich(p).getByRole("form", { name: "Wachbucheintrag" });
            if (rolle === "mitarbeiter") {
              if (!(await form.count())) funde.push(`Wachbuch: kein Formular — ${(await bereich(p).innerText()).replace(/\s+/g, " ").slice(0, 300)}`);
              else {
                await form.getByLabel("Uhrzeit des Ereignisses").fill("07:30");
                await form.getByLabel("Text", { exact: true }).fill("Kontrollgang ohne Befund (synthetisch)");
                await speichern(p, funde, "Wachbuch eintragen", () => knopf(form, "Eintragen").click());
              }
            }
            await pruefen(p, funde, `${rolle}: Modulansicht`);
          }
          await kontext.close();
        }
      });
      expect(funde).toEqual([]);
    });
  });
}
