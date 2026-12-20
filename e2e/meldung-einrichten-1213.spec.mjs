/* Browserdurchgang 13.12., drei Befunde, gegen den Testserver der Suite (Loopback, Wegwerfbetrieb, erfundene Namen):
     M1  Abgewiesene Änderung: Die Meldung bietet kein „Rückgängig“ an (es nähme die frühere Änderung zurück).
     M2  „Neu einrichten“: Rückfrage mit Umfang der Planabweichungen und Sicherung.
     M3  Weist der Server die Einrichtung ab (§ 34a), bleiben die Eingaben, der Grund und der Weg stehen, nichts ist geändert.
   Start: werkzeug/isoliert.sh -- npx playwright test e2e/meldung-einrichten-1213.spec.mjs --project=1024x768 --trace off */
import { test, expect, geheZu, schreibvorgaengeVerfolgen } from "./hilfen.mjs";
import { BASIS, BETREIBER_VAR } from "./umgebung.mjs";
import { abnahmeHeute, tagPlus, versatzMs } from "./zeitbasis.mjs";

const PROJEKT = "1024x768";
const heute = abnahmeHeute();

let xff = 0;
async function api(pfad, { methode = "GET", rumpf, token } = {}) {
  xff += 1;
  const a = await fetch(BASIS + pfad, { method: methode, headers: { "content-type": "application/json",
    "x-forwarded-for": `10.79.0.${(xff % 250) + 1}`, ...(token ? { authorization: `Bearer ${token}` } : {}) },
  body: methode === "GET" ? undefined : JSON.stringify(rumpf || {}) });
  return { status: a.status, ...(await a.json().catch(() => ({}))) };
}
const anmeldenApi = async (code) => (await api("/api/anmelden", { methode: "POST", rumpf: { zugangscode: code } })).token;
const mandant = async (token) => (await api("/api/bestand", { token })).bestand.mandanten[0];
async function schreiben(token, aendern) {
  const g = await api("/api/bestand", { token });
  const b = JSON.parse(JSON.stringify(g.bestand));
  aendern(b.mandanten[0]);
  const a = await api("/api/bestand", { methode: "PUT", token, rumpf: { bestand: b, etag: g.etag } });
  if (a.status !== 200) throw new Error(`Speichern ${a.status}: ${a.text || a.fehler}`);
}

const C = {};
test.describe.serial("Meldung und Einrichtung", () => {
  test.beforeAll(async ({}, testInfo) => {
    if (testInfo.project.name !== PROJEKT) return;
    const bt = await anmeldenApi(process.env[BETREIBER_VAR]);
    const raum = `meldung-e2e-${Date.now().toString(36)}`;     // zeit-ok: nur eindeutiger Raumname je Lauf
    const a = await api("/api/bestand-anlegen", { methode: "POST", token: bt, rumpf: { bestand: raum, vorlage: "leer", name: "Wache MeldungE2e" } });
    if (a.status !== 200) throw new Error(`Betrieb ${a.status}`);
    const z = await api("/api/zugaenge", { methode: "POST", token: bt, rumpf: { bestand: raum, eintraege: [{ rolle: "leitung", personId: null }] } });
    if (z.status !== 200) throw new Error(`Zugang ${z.status}`);
    C.l = z.zugaenge[0].code;
  });

  test.beforeEach(async ({}, testInfo) => {
    test.skip(testInfo.project.name !== PROJEKT, "Ablauf einmal je Lauf (schreibt Daten)");
    test.skip(!versatzMs(), "braucht die feste Abnahmeuhr des eigenen Testservers");
  });

  test("M1 bis M3", async ({ page }) => {
    test.setTimeout(180000);
    const v = await schreibvorgaengeVerfolgen(page);
    await page.goto("/", { waitUntil: "load" });
    await page.locator("input").first().fill(C.l);
    await page.getByRole("button", { name: /anmelden/i }).first().click();
    await page.waitForSelector(".m-tabs, .kopfleiste, .tc-kopf", { timeout: 30000 });
    await page.waitForLoadState("networkidle").catch(() => {});
    await page.goto("about:blank");
    await v.abgeschlossen();

    /* Vorbereitung über die API: Person mit drei Planabweichungen. */
    const t = await anmeldenApi(C.l);
    await schreiben(t, (m) => {
      const einheit = m.einheiten.find((e) => !e.pool).id;
      m.personen.push({ id: "w1", vorname: "Lia", nachname: "Wache-MeldungE2e", rolle: "mitarbeiter", bereich: einheit, status: "aktiv",
        geburtstag: "1988-03-03", qualifikationen: [], eintritt: "2020-01-01", urlaubsanspruch: 30, wochenstunden: 39,
        zugehoerigkeit: [{ ab: "2020-01-01", einheitId: einheit }] });
      m.abweichungen = { [`w1|${tagPlus(heute, 3)}`]: "F", [`w1|${tagPlus(heute, 9)}`]: "F", [`w1|${tagPlus(heute, 10)}`]: "F" };
    });

    await page.goto("/", { waitUntil: "load" });
    await page.waitForSelector(".m-tabs, .kopfleiste, .tc-kopf", { timeout: 30000 });
    for (const zu of ['[aria-label="Tour schließen"]', 'button:has-text("Später")', 'button:has-text("Tour überspringen")']) {
      const k = page.locator(zu).first();
      if (await k.count()) await k.click().catch(() => {});
    }

    /* M1: erst eine angenommene Änderung (Knopf da), dann eine abgewiesene (kein Knopf). */
    await geheZu(page, "Personal");
    await page.getByRole("button", { name: "Person hinzufügen" }).first().click();
    const neu = page.getByRole("dialog", { name: "Person hinzufügen" });
    await neu.getByLabel("Vorname").fill("Nora");
    await neu.getByLabel("Nachname").fill("Zweit-MeldungE2e");
    await neu.getByLabel("Eintritt").fill("2025-01-01");
    await neu.getByRole("button", { name: "Hinzufügen" }).click();
    const meldung = page.locator(".toast");
    await expect(meldung).toContainText("wurde angelegt");
    await expect(meldung.getByRole("button", { name: "Rückgängig" })).toBeVisible();
    await expect.poll(async () => (await mandant(t)).personen.some((p) => p.nachname === "Zweit-MeldungE2e"), { timeout: 20000 }).toBe(true);
    await geheZu(page, "Dienstarten");
    await page.getByRole("button", { name: "Frühdienst löschen" }).click();
    await expect(meldung).toContainText("verwendet");
    await expect(meldung.getByRole("button", { name: "Rückgängig" })).toHaveCount(0);

    /* § 34a erst jetzt: Bestandsbetrieb ohne Nachweise. */
    await page.goto("about:blank");
    await v.abgeschlossen();
    await schreiben(t, (m) => { m.einstellungen.s34a = { aktiv: true, bestaetigt: true }; });
    const vorher = await mandant(t);
    const anzahl = Object.keys(vorher.abweichungen).length;
    await page.goto("/", { waitUntil: "load" });
    await page.waitForSelector(".m-tabs, .kopfleiste, .tc-kopf", { timeout: 30000 });

    /* M2: Assistent bis zum Abschluss — die Rückfrage nennt den Umfang und bietet Sicherungen an. */
    await geheZu(page, "Schichtfolge");
    await page.getByRole("button", { name: "Neu einrichten" }).click();
    const blatt = page.getByRole("dialog", { name: "Schichtplanung einrichten" });
    await blatt.getByRole("button", { name: "Weiter zu den Modellen" }).click();
    await blatt.getByRole("button", { name: /^Modell wählen: / }).first().click();
    await blatt.getByRole("button", { name: "Weiter zu den Dienstarten" }).click();
    await blatt.getByRole("button", { name: "Weiter zu den Gruppen" }).click();
    await blatt.getByRole("button", { name: "Weiter zum Personal" }).click();
    await blatt.getByRole("textbox").first().fill("Nachname;Vorname\nNeu-MeldungE2e;Kim");
    await blatt.getByRole("button", { name: "Liste prüfen" }).click();
    await blatt.getByRole("button", { name: "Einrichtung abschließen" }).click();
    const frage = blatt.getByRole("alertdialog");
    await expect(frage).toContainText(`${anzahl} Planabweichungen werden gelöscht`);
    await expect(frage).toContainText("1 Person");
    await expect(frage.getByRole("button", { name: "Vorher auf dem Server sichern" })).toBeVisible();
    await expect(frage.getByRole("button", { name: "Als Datei herunterladen" })).toBeVisible();
    await frage.getByRole("button", { name: "Vorher auf dem Server sichern" }).click();
    await expect(frage).toContainText("Sicherung angelegt");

    /* M3: Der Server weist ab — Eingaben, Grund und Weg bleiben, nichts gespeichert, keine hängende Speicherlage. */
    await frage.getByRole("button", { name: "Löschen und einrichten" }).click();
    const absage = blatt.getByRole("alert").filter({ hasText: "abgewiesen" });
    await expect(absage).toContainText("§ 34a", { timeout: 30000 });
    await expect(absage).toContainText("Team → Nachweise");
    await expect(blatt).toContainText("1 Personen werden angelegt");
    await expect(page.getByText("Eine Regel lässt diese Änderung nicht zu")).toHaveCount(0);
    const nachher = await mandant(t);
    expect(nachher.abweichungen).toEqual(vorher.abweichungen);
    expect(nachher.personen.length).toBe(vorher.personen.length);
    await absage.getByRole("button", { name: "Zu den Nachweisen" }).click();
    await expect(blatt).toBeHidden();
    await expect(page.getByText("§ 34a GewO — Bewachungsaufgaben")).toBeVisible();
    await geheZu(page, "Schichtfolge");
    await page.getByRole("button", { name: "Neu einrichten" }).click();
    await expect(blatt).toContainText("1 Personen werden angelegt");
    await expect(blatt.getByRole("alert").filter({ hasText: "abgewiesen" })).toBeVisible();
    await page.goto("about:blank");
    await v.abgeschlossen();
  });
});
