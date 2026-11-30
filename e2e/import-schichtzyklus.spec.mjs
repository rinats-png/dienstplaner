/* Import der Art `schichtzyklus` (A2) gegen den echten Server (docs/acc45/IMPORT-VERTRAG.md §9a „Übernahme der Schichtmodelle“).

   Gegen den echten Server aus e2e/global-setup.mjs (127.0.0.1, Wegwerfdaten; CENTRIC_IMPORT_AKTIV nur dort an). EIGENER leerer Betrieb
   über die API (keine Freigaben, kein Monatsabschluss). Nur erfundene Namen (Marke SzE2e). Antwortet der Importweg mit 404 (Schalter
   aus), werden die Tests übersprungen, nicht als grün gezählt.

     Z0  Einrichtung: Leitung meldet sich erstmals im Browser an; eine Beschäftigte mit Personalnummer über die API.
     Z1  Echter Server, echter Faden: XLSX hochladen → Analyse → Vorschau mit Prüfzeitraum (arbeitszeitrechtliche Prüfung im Faden
         des Serverprozesses) → Übernahme. Antworten ohne Modellname, Personalnummer, Name. Server-Gegenprobe: Modell mit Stempel,
         Zuordnungen der Person; zweite Übernahme derselben Datei 409, Bestand unverändert.
     Z2  Browser: Das importierte Modell erscheint in der bestehenden Pflege „Schichtfolge“ (Name, Zykluslänge) für die Leitung.
     Z3  Dialog „Schichtmodelle aus Datei“ im Browser: ÜBERSPRUNGEN — der Einhängepunkt liegt in der gepinnten
         src/ansichten/import.jsx (Pin-Antrag im PR). Die Komponente ist gegen den echten Handler in
         pruefungen/import-schicht-oberflaeche.test.js geprüft.
   Nur Projekt 1024x768 (schreibt Daten). zeit-ok: fester Prüfzeitraum weit in der Zukunft, Laufkennung nur als eindeutiger Raumname. */
import { test, expect, geheZu, schreibvorgaengeVerfolgen } from "./hilfen.mjs";
import { BASIS, BETREIBER_VAR } from "./umgebung.mjs";
import { mappe } from "../pruefungen/import-parser-hilfen.mjs";

const PROJEKT = "1024x768";
const MK = "SzE2e";
const MODELL = `Woche-${MK}`;
/** Fester Montag weit in der Zukunft (auch bei versetzter Uhr des Testservers „ab morgen“, Juni: genug freie Sonntage im Jahr). */
const VON = "2030-06-03", BIS = "2030-06-30";

let xff = 0;
async function api(pfad, { methode = "GET", rumpf, token, roh, typ } = {}) {
  xff += 1;
  const a = await fetch(BASIS + pfad, { method: methode, headers: { "content-type": typ || "application/json",
    "x-forwarded-for": `10.78.${Math.floor(xff / 250) % 250}.${(xff % 250) + 1}`, ...(token ? { authorization: `Bearer ${token}` } : {}) },
  body: methode === "GET" ? undefined : roh !== undefined ? roh : JSON.stringify(rumpf || {}) });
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
async function anmeldenBrowser(page, code) {
  await page.goto("/", { waitUntil: "load" });
  await page.locator("input").first().fill(code, { timeout: 30000 });
  await page.getByRole("button", { name: /anmelden/i }).first().click();
  await page.waitForSelector(".m-tabs, .kopfleiste", { timeout: 30000 });
  await page.waitForLoadState("networkidle", { timeout: 15000 }).catch(() => {});
  for (const zu of ['[aria-label="Tour schließen"]', 'button:has-text("Später")', 'button:has-text("Tour überspringen")']) {
    const t = page.locator(zu).first();
    if (await t.count()) await t.click().catch(() => {});
  }
}
const upload = (token, datei) => api("/api/import/upload?art=schichtzyklus", { methode: "POST", token, typ: "application/octet-stream", roh: datei });
const GEHEIM = [MODELL, "SZ-4711", `Probe-${MK}`];
const ohneGeheimes = (x) => { const s = JSON.stringify(x); for (const g of GEHEIM) expect(s, g).not.toContain(g); };

const C = {};
test.describe.serial("Import Schichtzyklus (A2): echter Server, Faden, Übernahme, Sichtbarkeit in der Pflege", () => {
  test.beforeAll(async ({}, testInfo) => {
    if (testInfo.project.name !== PROJEKT) return;
    const bcode = process.env[BETREIBER_VAR];
    if (!bcode) throw new Error("Kein Betreibercode (global-setup.mjs gelaufen?)");
    const bt = await anmeldenApi(bcode);
    const raum = `schicht-e2e-${Date.now().toString(36)}`;     // zeit-ok: nur eindeutiger Raumname je Lauf
    const a = await api("/api/bestand-anlegen", { methode: "POST", token: bt, rumpf: { bestand: raum, vorlage: "leer", name: `Haus ${MK}` } });
    if (a.status !== 200) throw new Error(`Betrieb ${a.status}`);
    const z = await api("/api/zugaenge", { methode: "POST", token: bt, rumpf: { bestand: raum, eintraege: [{ rolle: "leitung", personId: null }] } });
    if (z.status !== 200) throw new Error(`Zugang ${z.status}`);
    C.l = z.zugaenge[0].code;
  });
  test.beforeEach(async ({}, testInfo) => {
    test.skip(testInfo.project.name !== PROJEKT, "Ablauf einmal je Lauf (schreibt Daten)");
  });

  test("Z0 Einrichtung: Leitung im Browser, eine Beschäftigte mit Personalnummer über die API", async ({ page }) => {
    const v = await schreibvorgaengeVerfolgen(page);
    await anmeldenBrowser(page, C.l);
    C.lT = await anmeldenApi(C.l);
    await expect.poll(async () => ((await mandant(C.lT)).personen || []).filter((p) => p.rolle === "leitung").length, { timeout: 20000 }).toBe(1);
    await page.waitForLoadState("networkidle", { timeout: 15000 }).catch(() => {});
    await page.goto("about:blank");
    await v.abgeschlossen();
    const m0 = await mandant(C.lT);
    C.einheit = m0.einheiten[0];
    const tag = m0.dienstarten.find((d) => !d.posten && /^0[5-8]:/.test(d.start || "")) || m0.dienstarten.find((d) => !d.posten);
    C.kurz = tag.kurz;
    await schreiben(C.lT, (m) => { m.personen = [...m.personen, { id: "sz1", vorname: "Sina", nachname: `Probe-${MK}`, personalnummer: "SZ-4711",
      rolle: "mitarbeiter", bereich: C.einheit.id, status: "aktiv", geburtstag: "1990-04-04", qualifikationen: [], eintritt: "2021-01-01",
      urlaubsanspruch: 30, wochenstunden: 39, zugehoerigkeit: [{ ab: "2021-01-01", einheitId: C.einheit.id }] }]; });
  });

  test("Z1 echter Server: Vorschau mit Prüfzeitraum im Faden, Übernahme, Wiederholschutz", async () => {
    const datei = mappe({ Modelle: [["Modell", "Tag", "Dienst"], ...[1, 2, 3, 4, 5].map((d) => [MODELL, d, C.kurz]), [MODELL, 6, "-"], [MODELL, 7, "-"]],
      Zuordnungen: [["Personalnummer", "Modell", "Beginn", "Versatz"], ["SZ-4711", MODELL, VON, 0]] });
    const up = await upload(C.lT, datei);
    test.skip(up.status === 404, "Importweg aus (Server-Schalter): nicht als grün gezählt");
    expect(up.status).toBe(201);
    const an = await api("/api/import/analyse", { methode: "POST", token: C.lT, rumpf: { vorgang: up.vorgang } });
    expect(an).toMatchObject({ status: 200, unterstuetzt: true, zyklenGesamt: 1 });
    const vs = await api("/api/import/vorschau", { methode: "POST", token: C.lT, rumpf: { vorgang: up.vorgang, von: VON, bis: BIS } });
    expect(vs, JSON.stringify(vs).slice(0, 300)).toMatchObject({ status: 200, nurVorschau: false, bereit: true, zaehler: { modelleNeu: 1, zuordnungenNeu: 1 } });
    expect(vs.vorschau.pruefung.zaehler.pruefTage).toBeGreaterThan(0);
    ohneGeheimes(vs);
    const ue = await api("/api/import/uebernahme", { methode: "POST", token: C.lT, rumpf: { vorgang: up.vorgang, bestaetigung: vs.bestaetigung } });
    expect(ue).toMatchObject({ status: 200, ok: true });
    ohneGeheimes(ue);
    const m = await mandant(C.lT);
    const mod = (m.schichtmodelle || []).find((x) => x.name === MODELL);
    expect(mod).toMatchObject({ tage: [...Array(5)].map(() => m.dienstarten.find((d) => d.kurz === C.kurz).id).concat(["-", "-"]), version: 1 });
    const zu = m.personen.find((p) => p.id === "sz1").schichtmodellZuordnungen;
    expect(zu.at(-1)).toMatchObject({ modellId: mod.id, gueltigAb: VON, gueltigBis: null, versatz: 0 });
    C.modellId = mod.id;
    /* Wiederholschutz: dieselbe Datei noch einmal → 409, Bestand unverändert. */
    const vorher = JSON.stringify(await mandant(C.lT));
    const up2 = await upload(C.lT, datei);
    await api("/api/import/analyse", { methode: "POST", token: C.lT, rumpf: { vorgang: up2.vorgang } });
    const vs2 = await api("/api/import/vorschau", { methode: "POST", token: C.lT, rumpf: { vorgang: up2.vorgang, von: VON, bis: BIS } });
    expect(vs2.zaehler).toMatchObject({ modelleNeu: 0, modelleVorhanden: 1 });
    const ue2 = await api("/api/import/uebernahme", { methode: "POST", token: C.lT, rumpf: { vorgang: up2.vorgang, bestaetigung: vs2.bestaetigung } });
    expect(ue2).toMatchObject({ status: 409, code: "DATEI_BEREITS_UEBERNOMMEN" });
    expect(JSON.stringify(await mandant(C.lT))).toBe(vorher);
  });

  test("Z2 Browser: das importierte Modell steht in der Pflege „Schichtfolge“", async ({ page }) => {
    test.skip(!C.modellId, "Z1 hat nichts übernommen (Importweg aus)");
    /* Die Pflege ist hinter CENTRIC_SCHICHTMODELL_PFLEGE (Vorgabe aus); wie e2e/imp6-schichtmodelle.spec.mjs nur für diese Seite an. */
    await page.route("**/api/bestand", async (route) => {
      if (route.request().method() !== "GET") return route.fallback();
      const r = await route.fetch();
      const j = await r.json();
      return route.fulfill({ response: r, json: { ...j, schichtmodellPflege: true } });
    });
    await anmeldenBrowser(page, C.l);
    await geheZu(page, "Schichtfolge");
    const b = page.getByTestId("schichtmodell-pflege");
    await expect(b.getByRole("heading", { name: "Schichtmodelle je Person" })).toBeVisible();
    await expect(b.getByText(MODELL).first()).toBeVisible();
    await expect(b.getByRole("button", { name: `Schichtmodell ${MODELL} bearbeiten` })).toBeVisible();
  });

  test("Z3 Dialog „Schichtmodelle aus Datei“ im Browser", async () => {
    test.skip(true, "Einhängepunkt in der gepinnten src/ansichten/import.jsx fehlt (Pin-Antrag A2); Komponente geprüft in pruefungen/import-schicht-oberflaeche.test.js");
  });
});
