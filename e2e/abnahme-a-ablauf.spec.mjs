/* ABNAHME V4 STRANG A (lokale Integrationsabnahme, keine Staging-Abnahme) — Browserablauf über zwei Betriebe.

   Der Betreiber legt über die API zwei leere Betriebe an (Nord, Süd) und je einen Leitungszugang. Die Leitung Nord meldet
   sich zuerst im Browser im leeren Betrieb an (die Oberfläche legt ihre Person an), legt dann über die API Dienstart und
   Personal an und lädt Planung und eine Beschäftigte ein; die Planung legt einen Entwurf an.
   Im Browser (echte Anmeldeseite, echte Oberfläche):
     1  Leitung Nord sieht ihren Betrieb und ihr Personal — nichts aus Süd.
     2  Die Beschäftigte sieht den Entwurf NICHT (Mein Plan: „Entwurf“, ohne den Dienst).
     3  Die Planung gibt den Monat über „Plan freigeben“ frei (axe auf „Monatsplan“); der Server hat die Freigabe.
     4  Die Beschäftigte sieht danach ihren Dienst (Telefonbreite 390 px, axe auf „Mein Plan“).
     5  Leitung Süd sieht in Personal und Monatsplan nichts aus Nord.
   Nur ein Viewport (1024x768; Schritt 2/4 auf 390x844 umgestellt): Der Ablauf schreibt Daten, die Rasterprüfung je Viewport
   macht barrierefreiheit.spec.mjs. Nur erfundene Daten; Codes nie ausgegeben. */
import { test, expect, geheZu, axePruefen, schreibvorgaengeVerfolgen } from "./hilfen.mjs";
import { abnahmeBasis, BETREIBER_ABNAHME_VAR } from "./umgebung.mjs";
import { abnahmeHeute } from "./zeitbasis.mjs";

/* Eigener Testserver dieser Abläufe (umgebung.mjs BETREIBER_ABNAHME_VAR): API und Browser gegen dieselbe Adresse. */
const BASIS = abnahmeBasis();
test.use({ baseURL: BASIS });
const PROJEKT = "1024x768";
const MK_NORD = "NordMKe2e", MK_SUED = "SuedMKe2e";
const DIENST = `Frühdienst ${MK_NORD}`;
const heute = abnahmeHeute();                         // QS-ZEIT: gemeinsame Zeitbasis (e2e/zeitbasis.mjs)
const plusTage = (t, n) => new Date(Date.parse(`${t}T12:00:00Z`) + n * 86400000).toISOString().slice(0, 10);
/* Zehn Tage voraus: sicher Zukunft (Entwurfstag) und in der Sechs-Wochen-Liste von „Mein Plan“. */
const TAG = plusTage(heute, 10);
/** Montag der Woche von TAG und „TT.MM.“ wie der Wochenkopf (PlanWoche, fKurz). */
const montagVon = (d) => plusTage(d, -((new Date(`${d}T12:00:00Z`).getUTCDay() + 6) % 7));
const kurz = (d) => `${d.slice(8, 10)}.${d.slice(5, 7)}.`;
/** W60 (Review Opus): In der Wochenansicht (Vorgabe, design.json Nr. 44) bis zur Woche von TAG blättern; gibt die Tageskarte
    von TAG zurück. Die Woche heute liegt vor TAG (TAG = heute + 10), also nur vorwärts, höchstens drei Wochen. */
async function wocheVonTag(page) {
  const kopf = page.getByText(`${kurz(montagVon(TAG))} – ${kurz(plusTage(montagVon(TAG), 6))}`, { exact: true });
  for (let i = 0; i < 3 && !(await kopf.isVisible()); i++) await page.getByRole("button", { name: "Nächste Woche", exact: true }).click();
  await expect(kopf).toBeVisible();
  const karte = page.locator(".uv-pw-tag").filter({ has: page.locator(".datum b", { hasText: new RegExp(`^${Number(TAG.slice(8))}$`) }) });
  await expect(karte).toHaveCount(1);
  return karte;
}
const MONAT = TAG.slice(0, 7);
/* Ein Tag ohne Einteilung neben TAG, in derselben Woche und im freigegebenen Monat. Beim festen Abnahmetag TAG + 1; fehlt ein
   solcher Nachbar (nur mit echter Uhr an Wochen- und Monatsgrenze zugleich), entfällt allein diese Gegenprobe. */
const NACHBAR = [plusTage(TAG, 1), plusTage(TAG, -1)].find((d) => montagVon(d) === montagVon(TAG) && d.startsWith(MONAT));

let xff = 0;
async function api(pfad, { methode = "GET", rumpf, token } = {}) {
  xff += 1;
  const a = await fetch(BASIS + pfad, { method: methode, headers: { "content-type": "application/json",
    "x-forwarded-for": `10.62.${Math.floor(xff / 250) % 250}.${(xff % 250) + 1}`, ...(token ? { authorization: `Bearer ${token}` } : {}) },
  body: methode === "GET" ? undefined : JSON.stringify(rumpf || {}) });
  return { status: a.status, ...(await a.json().catch(() => ({}))) };
}
const anmeldenApi = async (code) => (await api("/api/anmelden", { methode: "POST", rumpf: { zugangscode: code } })).token;
async function schreiben(token, aendern) {
  const g = await api("/api/bestand", { token });
  const b = JSON.parse(JSON.stringify(g.bestand));
  aendern(b.mandanten[0]);
  const a = await api("/api/bestand", { methode: "PUT", token, rumpf: { bestand: b, etag: g.etag } });
  if (a.status !== 200) throw new Error(`Speichern ${a.status}: ${a.text || a.fehler}`);
}

/** Anmeldung über die echte Anmeldeseite (wie hilfen.anmelden, aber mit dem Code dieses Ablaufs). */
async function anmeldenBrowser(page, code) {
  await page.goto("/", { waitUntil: "load" });
  await page.locator("input").first().fill(code, { timeout: 30000 });
  await page.getByRole("button", { name: /anmelden/i }).first().click();
  await page.waitForSelector(".m-tabs, .kopfleiste, .tc-kopf", { timeout: 30000 });
  await page.waitForLoadState("networkidle", { timeout: 15000 }).catch(() => {});
  for (const zu of ['[aria-label="Tour schließen"]', 'button:has-text("Später")', 'button:has-text("Tour überspringen")']) {
    const t = page.locator(zu).first();
    if (await t.count()) await t.click().catch(() => {});
  }
}
const seitenText = (page) => page.evaluate(() => document.body.innerText);

const C = {};
test.describe.serial("Abnahme Strang A: Betrieb → Personal → Plan → Freigabe → Beschäftigte, zwei Betriebe", () => {
  test.beforeAll(async ({}, testInfo) => {
    if (testInfo.project.name !== PROJEKT) return;
    const bcode = process.env[BETREIBER_ABNAHME_VAR];   // eigene „zugaenge“-Zählung (W238)
    if (!bcode) throw new Error("Kein Betreibercode (global-setup.mjs gelaufen?)");
    const bt = await anmeldenApi(bcode);
    const lauf = Date.now().toString(36);
    const NORD = `abn-a-e2e-nord-${lauf}`, SUED = `abn-a-e2e-sued-${lauf}`;
    for (const [raum, name, k] of [[NORD, `Haus ${MK_NORD}`, "lN"], [SUED, `Haus ${MK_SUED}`, "lS"]]) {
      const a = await api("/api/bestand-anlegen", { methode: "POST", token: bt, rumpf: { bestand: raum, vorlage: "leer", name } });
      if (a.status !== 200) throw new Error(`Betrieb ${a.status}`);
      const z = await api("/api/zugaenge", { methode: "POST", token: bt, rumpf: { bestand: raum, eintraege: [{ rolle: "leitung", personId: null }] } });
      if (z.status !== 200) throw new Error(`Zugang ${z.status}`);
      C[k] = z.zugaenge[0].code;
    }
  });

  test.beforeEach(async ({}, testInfo) => {
    test.skip(testInfo.project.name !== PROJEKT, "Ablauf einmal je Lauf (schreibt Daten)");
  });

  test("0 Leitung Nord meldet sich erstmals im leeren Betrieb an; danach Personal, Einladungen und Entwurf (API)", async ({ page }) => {
    /* Erste Anmeldung im leeren Betrieb mit dem Erstanmeldecode: Der SERVER legt die Person der Leitung bei der
       Anmeldung an und speichert sie (A-3, lib/erstleitung.mjs) — die Oberfläche legt keine Person mehr an. */
    const seiteSchreibt = await schreibvorgaengeVerfolgen(page);
    await anmeldenBrowser(page, C.lN);
    const ln = await anmeldenApi(C.lN);
    await expect.poll(async () => ((await api("/api/bestand", { token: ln })).bestand.mandanten[0].personen || [])
      .filter((p) => p.rolle === "leitung").length, { timeout: 20000 }).toBe(1);
    await page.goto("about:blank");          // Seite zu, bevor die API schreibt (kein „Gleichzeitig bearbeitet“)
    /* Das Verlassen schreibt Ausstehendes noch weg (speicher.js: beforeunload/visibilitychange, keepalive) — hier den
       Urlaubshinweis, den die Oberfläche beim Öffnen anlegt. Erst wenn der Server diesen PUT beantwortet hat, liest die
       API den Stand; sonst landet er zwischen GET und PUT von schreiben(), und dessen PUT bekommt mit veraltetem ETag einen
       409 „Stammdaten geändert“ (CI-Lauf 44073724126). */
    await seiteSchreibt.abgeschlossen();
    const pers = (id, rolle, nach) => ({ id, vorname: rolle === "planer" ? "Pia" : "Mara", nachname: nach, rolle,
      bereich: rolle === "planer" ? "ALLE" : "e1", status: "aktiv", geburtstag: "1988-03-03", qualifikationen: [],
      zugehoerigkeit: [{ ab: "2020-01-01", einheitId: rolle === "planer" ? "ALLE" : "e1" }] });
    await schreiben(ln, (m) => {
      m.dienstarten = [...(m.dienstarten || []).filter((d) => d.id !== "FX"), { id: "FX", name: DIENST, kurz: "FX", farbe: "#017070",
        start: "06:00", ende: "14:00", pause: 30, ort: "", posten: false, quelle: null, faktor: 1, ruhezeitNeutral: false,
        /* Wie die Oberfläche (assistent2.jsx). Ohne `mindest` stürzt die Oberfläche ab — Befund A-4. */
        rufbereitschaft: false, mindest: { mo_do: 0, fr: 0, sa: 0, so: 0 }, mindestQual: {} }];
      m.personen = [...m.personen, pers("p1", "planer", `Planung-${MK_NORD}`), pers("a1", "mitarbeiter", `Mitarbeiterin-${MK_NORD}`)];
    });
    for (const pid of ["p1", "a1"]) {
      const e = await api("/api/einladung", { methode: "POST", token: ln, rumpf: { personId: pid, bestaetigung: { zugangscode: C.lN } } });
      if (e.status !== 200) throw new Error(`Einladung ${e.status}`);
      C[pid] = (await api("/api/einladung/annehmen", { methode: "POST", rumpf: { einladung: e.einladung } })).zugangscode;
    }
    C.pT = await anmeldenApi(C.p1);
    await schreiben(C.pT, (m) => { m.abweichungen = { ...m.abweichungen, [`a1|${TAG}`]: "FX" }; });
  });

  test("1 Leitung Nord: eigener Betrieb und Personal, nichts aus Süd", async ({ page }) => {
    await anmeldenBrowser(page, C.lN);
    await geheZu(page, "Personal");
    const t = await seitenText(page);
    expect(t).toContain(`Mitarbeiterin-${MK_NORD}`);
    expect(t).toContain(`Planung-${MK_NORD}`);
    expect(t).not.toContain(MK_SUED);
    /* Kein axe-Gate auf „Personal“: Die Fläche hat noch keinen Eintrag in barrierefreiheit.spec.mjs; der erste Scan fand
       select-name (critical, Rollenauswahl ohne Namen) — Befund A-5, Behebung in eigenem PR. */
  });

  test("2 Beschäftigte sieht den Entwurf nicht", async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await anmeldenBrowser(page, C.a1);
    await geheZu(page, "Mein Plan");
    const t = await seitenText(page);
    expect(t).toMatch(/entwurf/i);          // Rubrik in Großbuchstaben (CSS), daher ohne Groß-/Kleinschreibung
    /* W60 (Review Opus): die Woche mit TAG — dort steht der Entwurfsdienst. Seit W160–W168 heißt ein Entwurfstag „noch nicht
       veröffentlicht“, nicht „frei“; alle sieben Tage dieser künftigen Woche, ob eingeteilt oder nicht, sehen gleich aus.
       Gegenprobe mit demselben Weg nach der Freigabe in Schritt 4 (Dienst am TAG, „frei“ am Nachbartag). */
    const karte = await wocheVonTag(page);
    await expect(karte).toContainText("noch nicht veröffentlicht");
    await expect(karte).not.toContainText("frei");
    await expect(karte).not.toContainText(DIENST);
    await expect(page.locator(".uv-pw-tag")).toHaveCount(7);
    await expect(page.locator(".uv-pw-tag").filter({ hasText: "noch nicht veröffentlicht" })).toHaveCount(7);
    expect(await seitenText(page)).not.toContain(DIENST);
    /* W60: Vorgabe ist seit W3 die Woche (docs/kennzahlen/design.json Nr. 44: „Woche“ ist Vorgabe wie Referenz, „Liste“ und
       „Monat“ wählbar). Die sechs Wochen ab heute (TAG liegt darin) zeigt die Liste — dort prüfen. Seit W160 nennt die Liste
       Entwurfstage „noch nicht veröffentlicht“ statt „Keine Dienste in den nächsten sechs Wochen“ (src/ansichten/mobil.jsx). */
    await page.getByRole("tab", { name: "Liste", exact: true }).click();
    await expect(page.getByRole("tab", { name: "Liste", exact: true })).toHaveAttribute("aria-selected", "true");
    const liste = await seitenText(page);
    /* W168: Heute zählt nicht als Entwurf, alle späteren Tage schon — der Zeitraum ist also teils unveröffentlicht. */
    expect(liste).toContain("Teile des Zeitraums sind noch nicht veröffentlicht");
    expect(liste).not.toContain("Keine Dienste in den nächsten sechs Wochen");
    expect(liste).not.toContain(DIENST);
  });

  test("3 Planung gibt den Monat im Browser frei", async ({ page }, testInfo) => {
    await anmeldenBrowser(page, C.p1);
    await geheZu(page, "Monatsplan");
    if (MONAT !== heute.slice(0, 7)) await page.getByRole("group", { name: "Zeitraum wechseln" }).getByRole("button", { name: "Weiter" }).first().click();
    await expect(page.getByText("Entwurf", { exact: true }).first()).toBeVisible();
    await page.getByRole("button", { name: "Plan freigeben" }).click();
    await expect(page.getByText("Freigegeben · Stand 1").first()).toBeVisible({ timeout: 15000 });
    await expect.poll(async () => {
      const g = await api("/api/bestand", { token: C.pT });
      return !!((g.bestand.mandanten[0].freigaben || {})[MONAT]);
    }, { timeout: 15000 }).toBe(true);
    /* Dieselbe Ansicht wie die Fläche plan-planer (barrierefreiheit.spec.mjs) — deren begründete Ausnahmen gelten hier. */
    await axePruefen(page, testInfo, "plan-planer");
  });

  test("4 Beschäftigte sieht nach der Freigabe ihren Dienst (Telefonbreite)", async ({ page }, testInfo) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await anmeldenBrowser(page, C.a1);
    await geheZu(page, "Mein Plan");
    /* W60: TAG liegt zehn Tage voraus, also nicht in der Vorgabe-Woche (design.json Nr. 44). Positive Gegenprobe zu Schritt 2
       auf demselben Weg: dieselbe Tageskarte zeigt jetzt den freigegebenen Dienst; danach wie dort die Liste. */
    const karte = await wocheVonTag(page);
    await expect(karte).toContainText(DIENST, { timeout: 15000 });
    await expect(karte).not.toContainText("noch nicht veröffentlicht");
    if (NACHBAR) {
      const daneben = page.locator(".uv-pw-tag").filter({ has: page.locator(".datum b", { hasText: new RegExp(`^${Number(NACHBAR.slice(8))}$`) }) });
      await expect(daneben).toContainText("frei");
      await expect(daneben).not.toContainText("noch nicht veröffentlicht");
    }
    await page.getByRole("tab", { name: "Liste", exact: true }).click();
    await expect(page.getByText(DIENST).first()).toBeVisible({ timeout: 15000 });
    expect(await seitenText(page)).toMatch(/freigegeben · stand 1/i);
    await page.evaluate(() => new Promise((r) => { window.scrollTo(0, 0); requestAnimationFrame(() => requestAnimationFrame(r)); }));
    await axePruefen(page, testInfo, "plan-mitarbeiter");
  });

  test("5 Leitung Süd sieht in Personal und Monatsplan nichts aus Nord", async ({ page }) => {
    await anmeldenBrowser(page, C.lS);
    for (const ansicht of ["Personal", "Monatsplan"]) {
      await geheZu(page, ansicht);
      const t = await seitenText(page);
      expect(t, ansicht).not.toContain(MK_NORD);
    }
    expect(await seitenText(page)).toContain(MK_SUED);
  });
});
