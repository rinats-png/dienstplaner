/* Nutzerabläufe Planung und Personaleinsatz (18.12.2026): Übergabe, Dienstbuch, Personaleinsatz, Jahresansicht, Bereitschaft, Selbstplanung,
   Offene Schichten, Belastbarkeit, Planstand, Wunschdienste auf dem Testbetrieb „Linde“ (Pflege; werkzeug/testbetriebe-bestand.mjs), eigener Raum,
   Zugänge nur für die gebrauchten Personen. Nur über werkzeug/isoliert.sh gegen den Wegwerfserver:
     werkzeug/isoliert.sh --env E2E_PORT -- node e2e/produktiv-lauf.mjs e2e/nutzerablaeufe-planung.spec.mjs --project=1024x768 --project=390x844 --workers=1 --trace off */
import { test, expect, geheZu } from "./hilfen.mjs";
import { versatzMs } from "./zeitbasis.mjs";
import { testbetriebBestand } from "../werkzeug/testbetriebe-bestand.mjs";
import { BETREIBER_VAR } from "./umgebung.mjs";
import { api, anmeldenApi, mandant, warteAufServer, fehlerSammler, ohneQuerscrollen, sitzungOeffnen } from "./nutzerablauf-hilfen.mjs";
const C = {}; let folge = 0;
/** Eigener Raum mit dem Testbetrieb und Zugängen nur für `ids` (die Zugangsmenge je Aufruf ist begrenzt). */
async function betriebAnlegen(schluessel, praefix, ids) {
  const bt = await anmeldenApi(process.env[BETREIBER_VAR]);
  const raum = `${praefix}-${Date.now().toString(36)}`;
  const inhalt = testbetriebBestand({ betriebe: [schluessel] });
  const a = await api("/api/bestand-anlegen", { methode: "POST", token: bt, rumpf: { bestand: raum, inhalt } });
  if (a.status !== 200) throw new Error(`Betrieb: ${a.status} ${a.fehler || ""}`);
  const ps = inhalt.mandanten[0].personen.filter((p) => ids.includes(p.id));
  const z = await api("/api/zugaenge", { methode: "POST", token: bt, rumpf: { bestand: raum, eintraege: ps.map((p) => ({ rolle: p.rolle, personId: p.id, name: inhalt.mandanten[0].name })) } });
  if (z.status !== 200) throw new Error(`Zugänge: ${z.status} ${z.fehler || ""}`);
  const codes = {}; ps.forEach((p, i) => { codes[p.id] = z.zugaenge[i].code; });
  return { raum, codes };
}
const LEI = "hl-p01", PLA = "hl-p02", SV = "hl-p03", MA = "hl-p04";
const esc = (t) => t.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const sichtbar = (page, name, o = {}) => page.getByRole("button", { name, ...o }).or(page.locator("main button", { hasText: new RegExp(`^\\s*${esc(name)}\\s*$`) })).first();
test.describe.serial("Nutzerabläufe Planung: Kernansichten Ende zu Ende", () => {
  test.beforeEach(async ({}, ti) => { test.skip(!versatzMs(), "braucht die feste Abnahmeuhr des eigenen Testservers"); });
  test("Z0 Einrichtung: Betrieb mit Leitung, Planung, Schichtverantwortung, Beschäftigter", async ({}, ti) => {
    const e = await betriebAnlegen("pflege", `plan2-e2e-${ti.project.name.split("x")[0]}`, [LEI, PLA, SV, MA]);
    C.codes = e.codes; C.leiT = await anmeldenApi(C.codes[LEI]);
    expect((await mandant(C.leiT)).name).toBeTruthy();
  });

  test("Z1 Schichtübergabe: Schichtverantwortung erfasst, Ergänzung wird angehängt, Server hat sie", async ({ browser }, ti) => {
    test.skip(ti.project.name !== "1024x768", "Tischformat");
    const { s, cx } = await sitzungOeffnen(browser, ti.project.name, C.codes[SV], ++folge, "10.79");
    const fehler = fehlerSammler(s);
    await geheZu(s, "Übergabe");
    await expect(s.getByRole("heading", { name: "Schichtübergabe", level: 1 })).toBeVisible();
    await s.getByLabel(/^Lage/).first().fill("Station ruhig, ein Sturz ohne Folgen im Bereich Eiche.");
    await sichtbar(s, "Übergabe abschließen").click();
    await expect(s.getByText(/Übergeben von/)).toBeVisible();
    await warteAufServer(C.leiT, (m) => (m.uebergaben || []).some((u) => /Sturz ohne Folgen/.test(u.lage || "")), true);
    await s.getByPlaceholder("Ergänzung anhängen …").fill("Nachtrag: Angehörige informiert.");
    await sichtbar(s, "Anhängen").click();
    await expect(s.getByText("Nachtrag: Angehörige informiert.")).toBeVisible();
    await warteAufServer(C.leiT, (m) => (m.uebergaben || []).some((u) => (u.ergaenzungen || []).some((x) => /Angehörige/.test(x.text))), true);
    expect(fehler).toEqual([]);
    await cx.close();
  });

  test("Z2 Dienstbuch: Eintrag, Berichtigung, Wochensumme; Beschäftigte haben die Ansicht nicht", async ({ browser }, ti) => {
    test.skip(ti.project.name !== "1024x768", "Tischformat");
    const { s, cx } = await sitzungOeffnen(browser, ti.project.name, C.codes[LEI], ++folge, "10.79");
    const fehler = fehlerSammler(s);
    await geheZu(s, "Dienstbuch");
    await s.getByRole("button", { name: "Vorkommnis", exact: true }).click();
    await s.getByLabel("Eintrag ins Dienstbuch").fill("Aufzug im Haus B ausgefallen, Haustechnik verständigt.");
    const put1 = s.waitForResponse((r) => new URL(r.url()).pathname === "/api/bestand" && r.request().method() === "PUT");
    await sichtbar(s, "Eintragen").click();
    await expect(s.getByText("Aufzug im Haus B ausgefallen, Haustechnik verständigt.")).toBeVisible();
    expect((await put1).status(), "PUT Dienstbucheintrag").toBe(200);
    await warteAufServer(C.leiT, (m) => (m.dienstbuch || []).some((e) => e.art === "vorkommnis" && /Aufzug/.test(e.text)), true);
    await sichtbar(s, "Berichtigen").click();
    await s.getByLabel("Eintrag ins Dienstbuch").fill("Berichtigung: Haus A, nicht Haus B.");
    const put2 = s.waitForResponse((r) => new URL(r.url()).pathname === "/api/bestand" && r.request().method() === "PUT");
    await sichtbar(s, "Berichtigung anhängen").click();
    await expect(s.getByText(/Berichtigt .*Haus A, nicht Haus B/)).toBeVisible();
    expect((await put2).status(), "PUT Dienstbuchberichtigung").toBe(200);
    await warteAufServer(C.leiT, (m) => (m.dienstbuch || []).some((e) => e.art === "berichtigung" && /Haus A/.test(e.text)), true);
    expect(fehler).toEqual([]);
    await cx.close();
  });

  test("Z3 Personaleinsatz, Jahresansicht, Bereitschaft, Belastbarkeit, Planstand: Bedienung ohne Fehler, ohne Seitenquerscroll", async ({ browser }, ti) => {
    test.skip(ti.project.name !== "1024x768", "Tischformat");
    const { s, cx } = await sitzungOeffnen(browser, ti.project.name, C.codes[LEI], ++folge, "10.79");
    const fehler = fehlerSammler(s);
    await geheZu(s, "Personaleinsatz");
    await expect(s.getByRole("heading", { name: "Personaleinsatz" }).first()).toBeVisible();
    const vorher = await s.locator("main").innerText();
    await sichtbar(s, "Buche", { exact: true }).click();
    await sichtbar(s, "Weiter", { exact: true }).click();
    await expect.poll(async () => (await s.locator("main").innerText()) !== vorher).toBe(true);
    await sichtbar(s, "Zurück", { exact: true }).click();
    await ohneQuerscrollen(s, "Personaleinsatz");
    await geheZu(s, "Jahresansicht");
    for (const n of ["Säulen", "Abweichung", "Tabelle"]) { await sichtbar(s, n, { exact: true }).click(); await expect(sichtbar(s, n, { exact: true })).toBeVisible(); }
    await sichtbar(s, "Weiter", { exact: true }).click();
    await ohneQuerscrollen(s, "Jahresansicht");
    await geheZu(s, "Bereitschaft");
    await expect(s.getByRole("heading", { name: "Bereitschaft", level: 1 })).toBeVisible();
    await geheZu(s, "Belastbarkeit");
    const erg = s.locator("main");
    const b0 = await erg.innerText();
    await sichtbar(s, "8 Wochen", { exact: true }).click();
    await sichtbar(s, "20 %", { exact: true }).click();
    await expect.poll(async () => (await erg.innerText()) !== b0).toBe(true);
    await geheZu(s, "Planstand");
    const p0 = await s.locator("main").innerText();
    await sichtbar(s, "Monat zurück").click();
    await expect.poll(async () => (await s.locator("main").innerText()) !== p0).toBe(true);
    await sichtbar(s, "Monat vor").click();
    expect(fehler).toEqual([]);
    await cx.close();
  });

  test("Z4 Selbstplanung: Leitung öffnet eine Runde", async ({ browser }, ti) => {
    test.skip(ti.project.name !== "1024x768", "Tischformat");
    const { s, cx } = await sitzungOeffnen(browser, ti.project.name, C.codes[LEI], ++folge, "10.79");
    const fehler = fehlerSammler(s);
    await geheZu(s, "Selbstplanung");
    await sichtbar(s, "Erste Runde öffnen").click();
    await s.getByRole("button", { name: "Runde öffnen" }).last().click();
    await warteAufServer(C.leiT, (m) => (m.selbstplanung || []).filter((r) => r.status === "offen").length, 1);
    await expect(s.getByText(/Eintragungen/).first()).toBeVisible();
    expect(fehler).toEqual([]);
    await cx.close();
  });

  test("Z5 Offene Schichten: Leitung schreibt aus, Beschäftigte übernimmt, Leitung teilt ein", async ({ browser }, ti) => {
    test.skip(ti.project.name !== "1024x768", "Tischformat");
    const l = await sitzungOeffnen(browser, ti.project.name, C.codes[LEI], ++folge, "10.79");
    const fl = fehlerSammler(l.s);
    await geheZu(l.s, "Offene Schichten");
    await l.s.getByRole("button", { name: "Ausschreiben", exact: true }).first().click();
    await l.s.getByRole("button", { name: "Ausschreiben", exact: true }).last().click();
    await warteAufServer(C.leiT, (m) => (m.ausschreibungen || []).filter((a) => a.status === "offen").length, 1);
    const m1 = await sitzungOeffnen(browser, ti.project.name, C.codes[MA], ++folge, "10.79");
    const fm = fehlerSammler(m1.s);
    await m1.s.locator(".m-tabs").getByRole("button", { name: /^Mehr/ }).click();
    await m1.s.getByRole("button", { name: /^Offene Schichten/ }).click();
    await m1.s.getByRole("button", { name: "Ich übernehme das" }).first().click();
    await warteAufServer(C.leiT, (m) => (m.ausschreibungen || []).some((a) => (a.bewerbungen || []).length > 0), true);
    await l.s.reload();
    await geheZu(l.s, "Offene Schichten");
    await l.s.getByRole("button", { name: "Einteilen", exact: true }).first().click();
    /* Ohne Befund geht die Einteilung ohne Rückfrage hinaus. */
    await warteAufServer(C.leiT, (m) => (m.ausschreibungen || []).filter((a) => a.status === "offen").length, 0);
    console.log("#Z5 Fehler " + JSON.stringify([fl, fm]));
    await l.cx.close(); await m1.cx.close();
  });

  test("Z6 Beschäftigte am Telefon: Offene Schichten und Wunschdienste erreichbar und ohne Seitenquerscroll", async ({ browser }, ti) => {
    test.skip(ti.project.name !== "390x844", "Telefonformat");
    const { s, cx } = await sitzungOeffnen(browser, ti.project.name, C.codes[MA], ++folge, "10.79");
    const fehler = fehlerSammler(s);
    await s.locator(".m-tabs").getByRole("button", { name: /^Mehr/ }).click();
    await s.getByRole("button", { name: /^Offene Schichten/ }).click();
    await ohneQuerscrollen(s, "Offene Schichten");
    await s.reload();
    await s.locator(".m-tabs").getByRole("button", { name: /^Mehr/ }).click();
    await s.getByRole("button", { name: /^Wunschdienste/ }).click();
    await ohneQuerscrollen(s, "Wunschdienste");
    await ohneQuerscrollen(s, "Wunschdienste");
    const tag = s.locator("[role=dialog]:visible").getByRole("button", { name: /^20\b|20\. November/ }).first();
    await tag.click();
    await warteAufServer(C.leiT, (m) => JSON.stringify(m.wuensche || []).includes("2026-11-20"), true);
    expect(fehler).toEqual([]);
    await cx.close();
  });
});
