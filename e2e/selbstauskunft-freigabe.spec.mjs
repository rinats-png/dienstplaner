/* WP-15 Browser-E2E — Selbstauskunft wird Antrag; Abweichung markiert; erst nach Freigabe Ist (docs/acc45/wp15-nachweis.md).

   Gegen den echten Server aus e2e/global-setup.mjs (127.0.0.1, Wegwerfdaten, feste Zeitbasis). Je Projekt ein EIGENER leerer
   Betrieb über die API des synthetischen Betreibers; nur erfundene Namen (Marke SaE2e), keine Daten der Demo-Räume.

     S0  Einrichtung: Leitung, Planung und zwei Beschäftigte (Serverseite), Plan für die Vortage. (Stempel lassen sich nur über die Stempeluhr des laufenden Tages anlegen; die Abweisung eines
         gestempelten Tags bleibt in pruefungen/selbstauskunft.test.js, hier nur der Hinweis „Stempelabgleich“ auf der Karte.)
     S1  Gutweg: die Beschäftigte stellt „Wie geplant“; der Tag zeigt „offen — zählt noch nicht“, Ist ist leer (Server-Gegenprobe).
         Telefon (390) und Tablet quer (1024); axe auf der Fläche mit dem Antrag.
     S1b (nur Telefon) „Abweichend“ im Blatt „Zeiten bestätigen“: eigenes Ende und Grund; der Antrag liegt auf dem Server.
     S2  (nur 1024) Abweichung: abweichende Zeit; der Server markiert Ende und Dauer, die Freigabekarte der Leitung zeigt die
         Abweichung vom Plan und den Stempelabgleich.
     S3  (nur 1024) Leitung gibt den Antrag „wie geplant“ frei: erst danach ist Ist gesetzt (Server-Gegenprobe), die Beschäftigte sieht
         „freigegeben“.
     S4  (nur 1024) Ablehnung mit Begründung: der Tag wird der Beschäftigten wieder angeboten (offeneErfassung), Ist bleibt leer.
     S5  (nur 1024) Vier-Augen-Grenze: Eine Person mit staff.edit (Planung) stellt eine Selbstauskunft; die Karte bietet ihr weder
         Freigeben noch Ablehnen für die eigene an, und der Server antwortet 403 VIER_AUGEN (F15-2 A).
     S6  (nur 1024) Monatsabschluss: Ein offener Antrag sperrt den Abschluss des vergangenen Monats (409 ABSCHLUSS_ANTRAEGE_OFFEN).
   Schreibt Daten; je Projekt eigener Betrieb, deshalb keine Abhängigkeit zwischen den Projekten. zeit-ok: Laufkennung nur als
   eindeutiger Raumname. */
import { test, expect, geheZu, schreibvorgaengeVerfolgen, axePruefen, anmeldenMitCode as anmelden } from "./hilfen.mjs";
import { BASIS, BETREIBER_IMPORT_VAR } from "./umgebung.mjs";
import { abnahmeHeute } from "./zeitbasis.mjs";
import { tagePlus } from "../server/lib/zeiterfassung.mjs";

const MK = "SaE2e";
const TELEFON = "390x844";
const DESKTOP = "1024x768";

let xff = 0;
async function api(pfad, { methode = "GET", rumpf, token } = {}) {
  xff += 1;
  const a = await fetch(BASIS + pfad, { method: methode, headers: { "content-type": "application/json",
    "x-forwarded-for": `10.76.${Math.floor(xff / 250) % 250}.${(xff % 250) + 1}`, ...(token ? { authorization: `Bearer ${token}` } : {}) },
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
const eintrag = async (token, pid, datum) => ((await mandant(token)).erfassung || {})[`${pid}|${datum}`];

/** Die Freigabekarte steht unter Abrechnungsdaten → Stempelbefunde (src/ansichten/korrekturen.jsx, StempelBefunde). */
async function zurFreigabe(page) {
  await geheZu(page, "Abrechnungsdaten");
  await page.getByText("Stempelbefunde", { exact: true }).click();
}

/** Anmelden als andere Person im selben Test: erst die alte Sitzung des Browsers vergessen (nur Speicher dieser Herkunft). */
async function loginAls(page, code) {
  await page.goto("/", { waitUntil: "load" });
  await page.evaluate(() => { localStorage.clear(); sessionStorage.clear(); });
  await page.context().clearCookies();
  await anmelden(page, code);
}

const C = {};
test.describe.serial("WP-15 Selbstauskunft im Browser: Antrag, Abweichung, Freigabe", () => {
  const projekt = (testInfo) => testInfo.project.name;
  const nurDesktop = (testInfo) => test.skip(projekt(testInfo) !== DESKTOP, "Leitungsabläufe einmal je Lauf (1024x768)");

  test.beforeAll(async ({}, testInfo) => {
    if (![TELEFON, DESKTOP].includes(projekt(testInfo))) return;
    const bcode = process.env[BETREIBER_IMPORT_VAR];
    if (!bcode) throw new Error("Kein Betreibercode (global-setup.mjs gelaufen?)");
    const bt = await anmeldenApi(bcode);
    const raum = `sa-e2e-${projekt(testInfo).replace(/\D/g, "")}-${Date.now().toString(36)}`;     // zeit-ok: nur eindeutiger Raumname je Lauf
    const a = await api("/api/bestand-anlegen", { methode: "POST", token: bt, rumpf: { bestand: raum, vorlage: "leer", name: `Haus ${MK}` } });
    if (a.status !== 200) throw new Error(`Betrieb ${a.status}`);
    /* Leitung ohne Person (Erstanmeldecode legt sie an); die übrigen Personen trägt die Leitung ein, danach ihre Zugänge. */
    const z = await api("/api/zugaenge", { methode: "POST", token: bt, rumpf: { bestand: raum, eintraege: [{ rolle: "leitung", personId: null },
      { rolle: "mitarbeiter", personId: "sa1" }, { rolle: "mitarbeiter", personId: "sa2" }, { rolle: "planer", personId: "sa3" }] } });
    if (z.status !== 200) throw new Error(`Zugang ${z.status}`);
    [C.l, C.s1, C.s2, C.p] = z.zugaenge.map((x) => x.code);
    C.lT = await anmeldenApi(C.l);
    await expect.poll(async () => ((await mandant(C.lT)).personen || []).filter((p) => p.rolle === "leitung").length, { timeout: 20000 }).toBe(1);
    const m0 = await mandant(C.lT);
    const einheit = m0.einheiten[0];
    const dienst = m0.dienstarten.find((d) => !d.posten);
    C.dienst = dienst;
    C.heute = abnahmeHeute();
    const tag = (n) => tagePlus(C.heute, n);
    C.tag = tag;
    const person = (id, vorname, rolle) => ({ id, vorname, nachname: `Probe-${MK}`, rolle, bereich: einheit.id, status: "aktiv",
      geburtstag: "1990-04-04", qualifikationen: [], eintritt: "2021-01-01", urlaubsanspruch: 30, wochenstunden: 39,
      zugehoerigkeit: [{ ab: "2021-01-01", einheitId: einheit.id }] });
    await schreiben(C.lT, (m) => {
      m.personen = [...m.personen, person("sa1", "Sina", "mitarbeiter"), person("sa2", "Sven", "mitarbeiter"), person("sa3", "Susi", "planer")];
      const plan = {};
      for (const id of ["sa1", "sa2", "sa3"]) for (let n = 1; n <= 5; n++) plan[`${id}|${tag(-n)}`] = dienst.id;
      plan[`sa2|${tag(-14)}`] = dienst.id;
      m.abweichungen = { ...(m.abweichungen || {}), ...plan };
    });
    C.s1T = await anmeldenApi(C.s1); C.s2T = await anmeldenApi(C.s2); C.pT = await anmeldenApi(C.p);
  });

  test.beforeEach(async ({}, testInfo) => { test.skip(![TELEFON, DESKTOP].includes(projekt(testInfo)), "Projekte: Telefon und 1024x768"); });

  test("S1 Gutweg: Beschäftigte stellt „Wie geplant“; offen, Ist leer", async ({ page }, testInfo) => {
    const v = await schreibvorgaengeVerfolgen(page);
    await loginAls(page, C.s1);
    await geheZu(page, "Mein Plan");
    await page.getByText(/\d+ Zeiten bestätigen/).first().click();
    await page.getByRole("button", { name: "Wie geplant" }).first().click();     // der Tag mit der frühesten Planzeit steht zuerst (neuester Tag)
    await expect(page.getByText("offen — zählt noch nicht").first()).toBeVisible();
    /* Server-Gegenprobe: Antrag offen, kein Ist. */
    /* Die Karte „Zeiten bestätigen“ führt die Tage von alt nach neu auf; der erste ist der älteste geplante (hier Tag −5). */
    await expect.poll(async () => Object.keys((await mandant(C.s1T)).erfassung || {}).filter((k) => k.startsWith("sa1|")).length,
      { timeout: 20000, message: "Antrag der Beschäftigten" }).toBe(1);
    C.s1Tag = Object.keys((await mandant(C.s1T)).erfassung).find((k) => k.startsWith("sa1|")).split("|")[1];
    const e = await eintrag(C.s1T, "sa1", C.s1Tag);
    expect(e).toMatchObject({ start: null, ende: null, bestaetigt: false });
    expect(e.selbstauskunft).toMatchObject({ status: "offen", wieGeplant: true, stempel: "keiner", entschieden: null,
      abweichung: { abweichend: false } });
    await axePruefen(page, testInfo, "selbstauskunft-antrag-beschaeftigte");
    await page.goto("about:blank");
    await v.abgeschlossen();
  });

  test("S1b Telefon: abweichende Zeit im Blatt „Zeiten bestätigen“ stellen", async ({ page }, testInfo) => {
    test.skip(projekt(testInfo) !== TELEFON, "Das Blatt gibt es nur in der Telefonschale");
    const v = await schreibvorgaengeVerfolgen(page);
    await loginAls(page, C.s1);
    await geheZu(page, "Mein Plan");
    await page.getByText(/\d+ Zeiten bestätigen/).first().click();
    const blatt = page.getByRole("dialog", { name: "Zeiten bestätigen" });
    await blatt.getByRole("button", { name: "Abweichend" }).first().click();
    await blatt.getByLabel("Ende").fill("23:15");
    await blatt.getByLabel("Grund").fill("Übergabe verlängert");
    await axePruefen(page, testInfo, "selbstauskunft-abweichend-telefon");
    await blatt.getByRole("button", { name: "Bestätigen", exact: true }).click();
    await expect.poll(async () => Object.values((await mandant(C.s1T)).erfassung || {})
      .filter((e) => e.selbstauskunft && !e.selbstauskunft.wieGeplant && e.selbstauskunft.vorschlag.ende === "23:15").length,
    { timeout: 20000, message: "abweichender Antrag vom Telefon" }).toBe(1);
    await page.goto("about:blank");
    await v.abgeschlossen();
  });

  test("S2 Abweichung: Server markiert, Freigabekarte der Leitung zeigt Abweichung und Stempelabgleich", async ({ page }, testInfo) => {
    nurDesktop(testInfo);
    const d = C.dienst;
    const spaet = (u) => { const [h, mi] = u.split(":").map(Number); return `${String((h + 1) % 24).padStart(2, "0")}:${String(mi).padStart(2, "0")}`; };
    const tag = C.tag(-2);
    /* Die Beschäftigte stellt eine abweichende Zeit, hier über den Serverweg der App (den Weg über die Oberfläche prüft S1b). */
    const r = await api("/api/zeit-bestaetigen", { methode: "POST", token: C.s1T,
      rumpf: { datum: tag, start: d.start, ende: spaet(d.ende), grund: "Übergabe verlängert" } });
    expect(r.status, JSON.stringify(r)).toBe(200);
    const e = await eintrag(C.s1T, "sa1", tag);
    expect(e).toMatchObject({ start: null, ende: null, bestaetigt: false });
    expect(e.selbstauskunft.status).toBe("offen");
    expect(e.selbstauskunft.wieGeplant).toBe(false);
    expect(e.selbstauskunft.abweichung.abweichend).toBe(true);
    expect(e.selbstauskunft.abweichung.marken).toEqual(expect.arrayContaining(["ENDE"]));
    let v;
    /* Leitung im Browser: Karte mit Abweichung vom Plan und Stempelabgleich. */
    v = await schreibvorgaengeVerfolgen(page);
    await loginAls(page, C.l);
    await zurFreigabe(page);
    await expect(page.getByText("Selbstauskünfte zur Freigabe")).toBeVisible();
    await expect(page.getByText("Abweichung vom Plan").first()).toBeVisible();
    await expect(page.getByText("Ende", { exact: false }).first()).toBeVisible();
    await expect(page.getByText(/Stempelabgleich beim Stellen: kein Stempel für diesen Tag/).first()).toBeVisible();
    await expect(page.getByText("keine Abweichung vom Plan").first()).toBeVisible();   // der „wie geplant“-Antrag von S1
    await axePruefen(page, testInfo, "selbstauskunft-freigabe-leitung");
    await page.goto("about:blank"); await v.abgeschlossen();
  });

  test("S3 Freigabe: erst danach ist Ist gesetzt", async ({ page }, testInfo) => {
    nurDesktop(testInfo);
    const tag = C.s1Tag;
    expect(await eintrag(C.lT, "sa1", tag)).toMatchObject({ bestaetigt: false, start: null });   // vorher: kein Ist
    let v = await schreibvorgaengeVerfolgen(page);
    await loginAls(page, C.l);
    await zurFreigabe(page);
    const kZeile = page.locator("div").filter({ hasText: "keine Abweichung vom Plan" }).filter({ has: page.getByRole("button", { name: "Freigeben" }) })
      .filter({ hasNotText: "Selbstauskünfte zur Freigabe" }).last();
    await kZeile.getByRole("button", { name: "Freigeben" }).click();
    await expect.poll(async () => (await eintrag(C.lT, "sa1", tag)).bestaetigt, { timeout: 20000 }).toBe(true);
    const e = await eintrag(C.lT, "sa1", tag);
    /* „Wie geplant“: Ist ist bestätigt (bestaetigt: true) und zählt mit der Planzeit; Zeiten bleiben leer. */
    expect(e).toMatchObject({ bestaetigt: true, start: null, ende: null });
    expect(e.selbstauskunft).toMatchObject({ status: "genehmigt" });
    expect(e.selbstauskunft.entschieden.durch.personId).not.toBe("sa1");
    await page.goto("about:blank"); await v.abgeschlossen();
    v = await schreibvorgaengeVerfolgen(page);
    await loginAls(page, C.s1);
    await geheZu(page, "Mein Plan");
    await expect(page.getByText("freigegeben", { exact: true }).first()).toBeVisible();
    await page.goto("about:blank"); await v.abgeschlossen();
  });

  test("S4 Ablehnung: Begründung Pflicht, der Tag wird wieder angeboten, Ist bleibt leer", async ({ page }, testInfo) => {
    nurDesktop(testInfo);
    const tag = C.tag(-2);
    let v = await schreibvorgaengeVerfolgen(page);
    await loginAls(page, C.l);
    await zurFreigabe(page);
    await page.getByRole("button", { name: "Ablehnen" }).first().click();       // ohne Begründung: der Server lehnt ab, nichts entschieden
    await expect.poll(async () => (await eintrag(C.lT, "sa1", tag)).selbstauskunft.status).toBe("offen");
    await page.getByLabel(/Begründung für/).first().fill("Zeiten passen nicht zum Dienstbuch");
    await page.getByRole("button", { name: "Ablehnen" }).first().click();
    await expect.poll(async () => (await eintrag(C.lT, "sa1", tag)).selbstauskunft.status, { timeout: 20000 }).toBe("abgelehnt");
    const e = await eintrag(C.lT, "sa1", tag);
    expect(e).toMatchObject({ bestaetigt: false, start: null, ende: null });
    expect(e.selbstauskunft.entschieden.begruendung).toBe("Zeiten passen nicht zum Dienstbuch");
    await page.goto("about:blank"); await v.abgeschlossen();
    v = await schreibvorgaengeVerfolgen(page);
    await loginAls(page, C.s1);
    await geheZu(page, "Mein Plan");
    await expect(page.getByText("abgelehnt", { exact: true }).first()).toBeVisible();
    await expect(page.getByText("Begründung: Zeiten passen nicht zum Dienstbuch")).toBeVisible();
    await expect(page.getByText(/Zeiten bestätigen/).first()).toBeVisible();      // offeneErfassung bietet den Tag erneut an
    await axePruefen(page, testInfo, "selbstauskunft-status-abgelehnt");
    await page.goto("about:blank"); await v.abgeschlossen();
  });

  test("S5 Vier-Augen: Planung entscheidet die eigene Selbstauskunft nicht (Karte und Server)", async ({ page }, testInfo) => {
    nurDesktop(testInfo);
    const tag = C.tag(-1);
    const r = await api("/api/zeit-bestaetigen", { methode: "POST", token: C.pT, rumpf: { datum: tag, start: null, ende: null, grund: "" } });
    expect(r.status, JSON.stringify(r)).toBe(200);
    const v = await schreibvorgaengeVerfolgen(page);
    await loginAls(page, C.p);
    await zurFreigabe(page);
    await expect(page.getByText("Die eigene Selbstauskunft gibt eine andere Person frei.")).toBeVisible();
    await expect(page.getByRole("button", { name: "Freigeben" })).toHaveCount(0);
    await expect(page.getByRole("button", { name: "Ablehnen" })).toHaveCount(0);
    await page.goto("about:blank"); await v.abgeschlossen();
    const e = await eintrag(C.pT, "sa3", tag);
    for (const [entscheidung, begruendung] of [["genehmigt", ""], ["abgelehnt", "Eigene Auskunft selbst abgelehnt"]]) {
      const a = await api("/api/selbstauskunft-entscheiden", { methode: "POST", token: C.pT,
        rumpf: { personId: "sa3", datum: tag, antragId: e.selbstauskunft.id, entscheidung, begruendung } });
      expect(a.status, JSON.stringify(a)).toBe(403);
      expect(a.fehler).toMatch(/eigene Selbstauskunft/);
    }
    expect((await eintrag(C.lT, "sa3", tag)).selbstauskunft.status).toBe("offen");
    /* Auch eine andere Person entscheidet sie hier nicht: Im frisch angelegten Betrieb ist die Leitung noch keine 30 Tage eingerichtet
       (W78 F4, ENTSCHEIDENDE_NEU). Die Sperre gilt für Anträge von Leitung und Planung und ist gewollt; der Antrag bleibt offen. */
    const frei = await api("/api/selbstauskunft-entscheiden", { methode: "POST", token: C.lT,
      rumpf: { personId: "sa3", datum: tag, antragId: e.selbstauskunft.id, entscheidung: "genehmigt" } });
    expect(frei.status, JSON.stringify(frei)).toBe(403);
    expect(frei.code).toBe("ENTSCHEIDENDE_NEU");
    expect((await eintrag(C.lT, "sa3", tag)).selbstauskunft.status).toBe("offen");
  });

  test("S6 Monatsabschluss: ein offener Antrag sperrt den Abschluss des vergangenen Monats", async ({}, testInfo) => {
    nurDesktop(testInfo);
    const alt = C.tag(-14);
    const monat = alt.slice(0, 7);
    test.skip(monat >= C.heute.slice(0, 7), "Vor 14 Tagen liegt kein vergangener Monat (Zeitbasis).");
    const a = await api("/api/zeit-bestaetigen", { methode: "POST", token: C.s2T, rumpf: { datum: alt, start: null, ende: null, grund: "" } });
    expect(a.status, JSON.stringify(a)).toBe(200);
    const z = await api("/api/monatsabschluss", { methode: "POST", token: C.lT, rumpf: { aktion: "abschliessen", monat } });
    expect(z.status, JSON.stringify(z)).toBe(409);
    expect(z.code).toBe("ABSCHLUSS_ANTRAEGE_OFFEN");
    const m = await mandant(C.lT);
    expect(((m.monatsabschluss || {})[monat] || {}).abgeschlossen).not.toBe(true);
  });
});
