/* ANW-T03-1 (Anwenderabnahme T03, P1): Eine vom Server abgewiesene Planänderung sah wie gespeichert aus.
   Nachgestellt im Tagesfenster (Monatsplan, Tag öffnen) am Telefon (390x844), Tablet (768x1024) und Rechner (1024x768,
   dazu 1440x900):
     1. Fall der Abnahme: Person mit Spätdienst am Vortag (endet 23:30) soll Frühdienst (06:00). Der Server weist das ab
        (Gegenprobe über die API: 403 „Ruhezeit unter 11 Stunden“, nicht gelockert). Das Tagesfenster nennt die Sperre
        schon an der Person; „+ F“ öffnet den Warndialog, der nicht bestätigen lässt — es geht nichts hinaus.
     2. Absage bei offenem Tagesfenster und gescrolltem Plan: Die Leiste „Nicht gespeichert“ steht im Fenster, ist im Bild
        und hat den Fokus; die Person ist als „Nicht gespeichert“ markiert. Die Absage kommt hier aus einer abgefangenen
        Antwort (page.route, Wortlaut und Form wie der Server), weil die Oberfläche den echten Fall vorher abfängt.
        Nach dem Schließen steht die Leiste in der Hauptansicht im Bild, der Monatsplan nennt die Einteilung;
        „Zurücknehmen“ speichert (echter Server) und räumt die Leiste.
   Der Raum ist der des Arbeiters (e2e/umgebung.mjs) und wird von anderen Specs mitbenutzt. Die Spec stellt ihre
   Ausgangslage deshalb selbst her (auch wenn keine Person um den Tag frei ist) und nimmt sie nach jedem Test wieder
   zurück, auch nach einem Fehlschlag; sonst verbrauchte jede Wiederholung eine der wenigen freien Personen.
   Gegen den Prüfserver aus e2e/global-setup.mjs (127.0.0.1, Wegwerfdaten, feste Abnahmeuhr). Nur erfundene Daten.
   Aufruf isoliert: werkzeug/isoliert.sh -- npx playwright test e2e/anw-t03-1-ablehnung.spec.mjs --trace off */
import { test, expect, anmelden, geheZu, zugangscode } from "./hilfen.mjs";
import { BASIS } from "./umgebung.mjs";
import { abnahmeHeute, tagPlus } from "./zeitbasis.mjs";
import { planDienst, einheitAm, imDienst } from "../server/lib/fachpruefung.mjs";

const PROJEKTE = ["390x844", "768x1024", "1024x768"];
const DOW_LANG = ["Montag", "Dienstag", "Mittwoch", "Donnerstag", "Freitag", "Samstag", "Sonntag"];
const DOW = ["Mo", "Di", "Mi", "Do", "Fr", "Sa", "So"];
const MON = ["Januar", "Februar", "März", "April", "Mai", "Juni", "Juli", "August", "September", "Oktober", "November", "Dezember"];
const wtag = (iso) => (new Date(`${iso}T12:00:00Z`).getUTCDay() + 6) % 7;
/** Wie fLang (src/lib/datum.js). */
const fLang = (iso) => { const d = new Date(`${iso}T12:00:00Z`);
  return `${DOW[wtag(iso)]}, ${d.getUTCDate()}. ${MON[d.getUTCMonth()]} ${d.getUTCFullYear()}`; };
const fKurz = (iso) => `${iso.slice(8, 10)}.${iso.slice(5, 7)}.`;

let xff = 0;
async function api(pfad, { methode = "GET", rumpf, token } = {}) {
  xff += 1;
  const a = await fetch(BASIS + pfad, { method: methode, headers: { "content-type": "application/json",
    "x-forwarded-for": `10.74.${Math.floor(xff / 250) % 250}.${(xff % 250) + 1}`, ...(token ? { authorization: `Bearer ${token}` } : {}) },
  body: methode === "GET" ? undefined : JSON.stringify(rumpf || {}) });
  return { status: a.status, ...(await a.json().catch(() => ({}))) };
}

/** Tag im Plan der Oberfläche (Abweichung, sonst Schichtfolge). */
const dienstAm = (m, p, d) => {
  const a = (m.abweichungen || {})[`${p.id}|${d}`];
  if (a !== undefined) return a === "-" ? null : a;
  return planDienst(m, p, d, einheitAm(p, d)) || null;
};

/** Setzt das Gesetzte wieder auf den Stand davor (test.afterEach); null, solange nichts zu räumen ist. */
let zuruecksetzen = null;

/** Liest frisch, ändert die Abweichungen des Betriebs und speichert. */
async function abweichungenSchreiben(token, aendern) {
  const g = await api("/api/bestand", { token });
  const b = JSON.parse(JSON.stringify(g.bestand));
  const a = { ...b.mandanten[0].abweichungen };
  aendern(a);
  b.mandanten[0].abweichungen = a;
  return api("/api/bestand", { methode: "PUT", token, rumpf: { bestand: b, etag: g.etag } });
}

test.afterEach(async () => {
  const z = zuruecksetzen;
  zuruecksetzen = null;
  if (z) await z();
});

/** Ausgangslage über die API (vor der Anmeldung im Browser): eine Person ohne Dienst an D bekommt den Spätdienst am
    Vortag. Gegenprobe: Frühdienst an D weist der Server ab. */
async function ausgangslage(D) {
  const anm = await api("/api/anmelden", { methode: "POST", rumpf: { zugangscode: zugangscode("planer") } });
  const token = anm.token;
  const g = await api("/api/bestand", { token });
  const m = g.bestand.mandanten[0];
  const tage = [-2, -1, 0].map((n) => tagPlus(D, n));
  /* Ohne Einschränkungen und Abwesenheit. Bevorzugt frei an D und am Vortag, am Tag davor kein Nachtdienst (sonst wiese
     schon der Spätdienst am Vortag ab); ist niemand so frei, räumt die Spec diese Tage selbst frei. */
  const geeignet = m.personen.filter((x) => x.rolle === "mitarbeiter" && x.imSchichtdienst !== false && tage.every((t) => imDienst(x, t))
    && !Object.values(x.einschraenkungen || {}).some(Boolean)
    && !(m.abwesenheiten || []).some((a) => a.personId === x.id && a.von <= D && a.bis >= tage[0]));
  const stoert = (x) => [dienstAm(m, x, tage[0]) === "N" && tage[0], dienstAm(m, x, tage[1]) && tage[1], dienstAm(m, x, D) && D].filter(Boolean);
  const p = geeignet.find((x) => !stoert(x).length) || geeignet[0];
  expect(p, "geeignete Person im Demo-Bestand").toBeTruthy();
  const setzen = { ...Object.fromEntries(stoert(p).map((t) => [`${p.id}|${t}`, "-"])), [`${p.id}|${tage[1]}`]: "S" };
  const vorher = Object.keys(setzen).map((k) => [k, (m.abweichungen || {})[k]]);
  const w = await abweichungenSchreiben(token, (a) => Object.assign(a, setzen));
  expect(w.status, `Ausgangslage gespeichert: ${w.text || w.fehler || ""}`).toBe(200);
  /* Die Seite des Tests ist beim Zurücksetzen noch offen und kann gerade schreiben: bei 409 frisch lesen und erneut. */
  zuruecksetzen = () => expect(async () => {
    const r = await abweichungenSchreiben(token, (a) => { for (const [k, v] of vorher) { if (v === undefined) delete a[k]; else a[k] = v; } });
    expect(r.status, `Ausgangslage zurückgesetzt: ${r.text || r.fehler || ""}`).toBe(200);
  }).toPass({ timeout: 20000 });
  /* Gegenprobe: dieselbe Regel auf dem Server, unverändert streng. */
  const w2 = await abweichungenSchreiben(token, (a) => { a[`${p.id}|${D}`] = "F"; });
  expect(w2.status).toBe(403);
  expect(w2.code).toBe("REGEL_SPERRE");
  expect(String(w2.text)).toContain(`Einteilung am ${D} nicht möglich: Ruhezeit unter 11 Stunden.`);
  const amTag = setzen[`${p.id}|${D}`] ?? (m.abweichungen || {})[`${p.id}|${D}`];   // Stand an D, der so bleiben muss
  return { token, p, amTag, personen: m.personen };
}

async function tagOeffnen(page, D) {
  const zellen = page.locator(`[role=gridcell][aria-label*="${fLang(D)}"]`);
  if ((page.viewportSize()?.width ?? 0) > 820) {
    await expect(zellen.last()).toBeVisible();
    await zellen.last().click();                                     // unterste Zeile: der Plan ist dabei gescrollt
  } else {
    const tagBtn = page.getByRole("button", { name: new RegExp(`^${Number(D.slice(8))}\\. ${DOW_LANG[wtag(D)]}`) }).first();
    const naechsteWoche = page.getByRole("button", { name: "Nächste Woche" }).first();
    await expect(zellen.first().or(tagBtn).or(naechsteWoche)).toBeVisible();
    if (await zellen.count()) await zellen.last().click();           // unterste Zeile: der Plan ist dabei gescrollt
    else {
      if (!(await tagBtn.isVisible().catch(() => false))) {
        await naechsteWoche.click();
      }
      await tagBtn.click();
    }
  }
  const blatt = page.getByRole("dialog", { name: fLang(D) });
  await expect(blatt).toBeVisible();
  await blatt.getByRole("button", { name: /^F \d+\/[\d–]+/ }).click();
  return blatt;
}

for (const breite of [null, { width: 1440, height: 900 }]) {
  test(`ANW-T03-1: Sperre im Tagesfenster und sichtbare Absage${breite ? " (1440 px)" : ""}`, async ({ page }, testInfo) => {
    test.skip(!PROJEKTE.includes(testInfo.project.name) || (breite && testInfo.project.name !== "1024x768"), "Telefon, Tablet, Rechner");
    test.setTimeout(150_000);
    const D = tagPlus(abnahmeHeute(), 3);
    const { token, p, amTag, personen } = await ausgangslage(D);
    const name = `${p.vorname} ${p.nachname}`;
    const schreibend = [];
    page.on("request", (r) => { if (r.method() !== "GET" && new URL(r.url()).pathname.startsWith("/api/bestand")) schreibend.push(r.postData() || ""); });

    await anmelden(page, "planer");
    await geheZu(page, "Monatsplan");
    if (breite) await page.setViewportSize(breite);
    let blatt = await tagOeffnen(page, D);

    /* 1. Die Sperre steht an der Person; der Warndialog lässt nicht bestätigen; nichts geht hinaus. */
    const karteP = blatt.locator(".karte").filter({ hasText: name });
    await expect(karteP).toContainText("Sperrt: Ruhezeit");
    await karteP.getByRole("button", { name: "+ F" }).click();
    const warn = page.getByRole("dialog", { name: "Einteilung prüfen" });
    await expect(warn).toBeVisible();
    await expect(warn).toContainText("lässt sich nicht bestätigen");
    await expect(warn.getByRole("button", { name: "Einteilen" })).toBeDisabled();
    await warn.getByRole("button", { name: "Ändern" }).click();
    await expect(warn).toBeHidden();
    await page.waitForTimeout(1500);                                   // Entprellung des Speicherns abgewartet
    /* Andere Schreibvorgänge der Seite (etwa die Tour) dürfen sein; die gesperrte Einteilung geht nicht hinaus. */
    expect(schreibend.filter((b) => b.includes(`"${p.id}|${D}":"F"`)), "gesperrte Einteilung nicht gesendet").toEqual([]);
    await expect(blatt.locator(".karte").filter({ hasText: name }).getByRole("button", { name: "+ F" })).toBeVisible();

    /* 2. Absage bei offenem Fenster: eine Person ohne Befund einteilen, die Antwort des Servers ist eine Regelsperre. */
    const verfuegbar = blatt.locator(".karte").filter({ has: page.getByRole("button", { name: "+ F" }) })
      .filter({ hasNotText: /Sperrt:|Nur mit Bestätigung:/ });
    const karteB = verfuegbar.first();
    await expect(karteB).toBeVisible();
    const nameB = (await karteB.evaluate((el) => el.firstElementChild.firstElementChild.textContent)).trim();
    const pB = personen.find((x) => `${x.vorname} ${x.nachname}` === nameB);
    expect(pB, `Person ${nameB}`).toBeTruthy();
    let abgefangen = 0;
    let freigeben; const bereit = new Promise((r) => { freigeben = r; });
    await page.route("**/api/bestand**", async (route) => {
      if (route.request().method() === "GET") return route.fallback();
      abgefangen++;
      await bereit;                                                    // die Absage kommt, während jemand tippt
      return route.fulfill({ status: 403, contentType: "application/json", body: JSON.stringify({
        fehler: "Eine Regel lässt diese Änderung nicht zu.", code: "REGEL_SPERRE",
        text: `Einteilung am ${D} nicht möglich: Ruhezeit unter 11 Stunden. Sperrende Regeln lassen sich nicht bestätigen.`,
        ziel: { personId: pB.id, datum: D } }) });
    });
    await karteB.getByRole("button", { name: "+ F" }).click();
    /* B1 (Review): Wer gerade in ein Feld tippt, verliert den Fokus nicht an die Leiste. Ein Prüffeld im Fenster steht für
       jedes Eingabefeld (Fokus liegt in einem INPUT). Erst beim Verlassen des Felds rückt die Leiste in den Fokus. */
    await blatt.evaluate((el) => { const i = document.createElement("input"); i.id = "prueffeld"; i.setAttribute("aria-label", "Prüffeld"); el.querySelector(".karte").before(i); });
    await page.locator("#prueffeld").focus();
    await page.keyboard.type("Ömer ");
    await expect.poll(() => abgefangen, { timeout: 20000 }).toBeGreaterThan(0);
    freigeben();
    const leisteImBlatt = blatt.getByRole("alert").filter({ hasText: "Eine Regel lässt diese Änderung nicht zu" });
    await expect(leisteImBlatt).toBeVisible();
    await page.keyboard.type("Yılmaz");
    await expect(page.locator("#prueffeld")).toHaveValue("Ömer Yılmaz");
    await expect(page.locator("#prueffeld")).toBeFocused();
    /* W-FEAT-GEO12 ergänzt ein <select> (Einsatzort) in derselben .karte; Tab würde dort landen, und
       speicherlage.jsx:331 hält den Fokus bei Eingabefeldern/SELECT absichtlich zurück. Shift+Tab verlässt
       #prueffeld auf den vorangehenden Knopf im Tagesdetail (kein Eingabefeld), sodass die Leiste fokussiert wird. */
    await page.keyboard.press("Shift+Tab");
    await expect(leisteImBlatt).toBeInViewport();
    await expect(leisteImBlatt).toContainText("Ruhezeit unter 11 Stunden");
    await expect.poll(() => page.evaluate(() => !!document.activeElement && !!document.activeElement.closest(".blatt [role=alert]")),
      { message: "Fokus auf der Leiste im Fenster" }).toBe(true);
    const markiert = blatt.locator(".karte").filter({ hasText: nameB }).filter({ hasText: "Nicht gespeichert:" });
    await expect(markiert).toBeVisible();
    await expect(blatt).toContainText("davon 1 nicht gespeichert");
    await page.locator("#prueffeld").evaluate((el) => el.remove());

    /* B1 (Review): Öffnet bei offener Absage ein weiteres Blatt, steht die Leiste nur im obersten; die Leiste nimmt dem
       neuen Blatt den Fokus nicht, und beim Schließen kehrt er zum Auslöser zurück. */
    const ausloeser = blatt.locator(".karte").filter({ hasText: name }).getByRole("button", { name: "+ F" });
    await ausloeser.focus();
    await page.keyboard.press("Enter");
    const warn2 = page.getByRole("dialog", { name: "Einteilung prüfen" });
    await expect(warn2).toBeVisible();
    const hinweisJeBlatt = () => page.evaluate(() => [...document.querySelectorAll(".blatt")].map((b) =>
      [...b.querySelectorAll("[role=alert]")].filter((a) => a.closest(".blatt") === b && /Eine Regel lässt/.test(a.textContent)).length));
    await expect.poll(hinweisJeBlatt).toEqual([0, 1]);
    await expect.poll(() => page.evaluate(() => !!document.activeElement && !document.activeElement.closest("[role=alert]")
      && document.activeElement.closest(".blatt") === [...document.querySelectorAll(".blatt")].pop()), { message: "Fokus im obersten Blatt, nicht auf der Leiste" }).toBe(true);
    await page.keyboard.press("Escape");
    await expect(warn2).toBeHidden();
    await expect(ausloeser).toBeFocused();
    await expect.poll(hinweisJeBlatt).toEqual([1]);

    /* Nach dem Schließen: Leiste in der Hauptansicht im Bild, Monatsplan nennt die Einteilung. */
    await blatt.getByRole("button", { name: "Fertig" }).click();
    await expect(blatt).toBeHidden();
    const leisteMain = page.locator("main").getByRole("alert").filter({ hasText: "Eine Regel lässt diese Änderung nicht zu" });
    await expect(leisteMain).toBeInViewport();
    await expect(page.locator("main")).toContainText(`am ${fKurz(D)}:`);

    /* Zurücknehmen: speichert gegen den echten Server, die Leiste verschwindet, gespeichert bleibt der Tag ohne F. */
    await page.unroute("**/api/bestand**");
    await page.getByRole("button", { name: `Tag ${fKurz(D)} öffnen` }).click();
    blatt = page.getByRole("dialog", { name: fLang(D) });
    await expect(blatt).toBeVisible();
    await blatt.getByRole("button", { name: /^F \d+\/[\d–]+/ }).click();
    await blatt.locator(".karte").filter({ hasText: nameB }).getByRole("button", { name: "Zurücknehmen" }).click();
    await expect(page.getByRole("alert").filter({ hasText: "Eine Regel lässt diese Änderung nicht zu" })).toHaveCount(0, { timeout: 20000 });
    await expect(blatt.locator(".karte").filter({ hasText: nameB }).getByRole("button", { name: "+ F" })).toBeVisible();
    const m = (await api("/api/bestand", { token })).bestand.mandanten[0];
    expect((m.abweichungen || {})[`${pB.id}|${D}`], "abgewiesene Einteilung nicht gespeichert").not.toBe("F");
    expect((m.abweichungen || {})[`${p.id}|${D}`], "gesperrte Person nicht eingeteilt").toBe(amTag);
  });
}
