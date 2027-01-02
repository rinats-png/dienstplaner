/* Telefonmessung bei 390 x 844 px in Hell und Dunkel über die Hauptansichten (Messfunktionen: e2e/telefon-messung.mjs):
     Beschäftigte: Heute (Dienst, Stempeln), Mein Plan (Woche, Liste, Monat, Tagesblatt, Tauschrückfrage), Anliegen (Abwesenheit, Tausch),
                   Mehr mit den Blättern Verfügbarkeit, Nachweise, Offene Schichten, Wunschdienste, Mitteilungen; Rechneransicht
                   „Meine Schichten“, „Tauschbörse“;
     Planung und Leitung: Heute > Start, Planen > Monatsplan, Team > Personal (mit Blatt „Person hinzufügen“).
   Je Ansicht: Seite ohne Querscrollen, nichts über dem Fensterrand, Bedienelemente mindestens 24 px (2.5.8), kein beschnittener Text,
   axe WCAG 2.2 AA (serious/critical, Ausnahmen wie axePruefen in hilfen.mjs). Schreibversuche werden abgebrochen: der Bestand
   des Testservers bleibt unverändert; es wird nicht gestempelt und kein Gesuch veröffentlicht.
   Bremsen-Bilanz: 1 Anmeldung je Test (sechs Tests). */
import { test, expect, anmelden, geheZu, ausnahmeFuer } from "./hilfen.mjs";
import { AXE_GATE } from "./umgebung.mjs";
import { telefonMessen, zielGroesseBewerten, TELEFON_BREITE } from "./telefon-messung.mjs";

const THEMEN = [{ thema: "hell", system: "light" }, { thema: "dunkel", system: "dark" }];

async function themaWaehlen(page, { thema, system }) {
  await page.emulateMedia({ colorScheme: system });
  await page.addInitScript((w) => { try { localStorage.setItem("centric.thema", w); } catch { /* ohne Speicher */ } }, thema);
}

/** Messung der geöffneten Ansicht; Funde als „[fläche] klasse: text“. */
async function messen(page, testInfo, flaeche, funde) {
  await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
  await page.waitForTimeout(250);
  const m = await page.evaluate(telefonMessen);
  if (process.env.E2E_MESSUNG_ZEIGEN) console.log(`MESSUNG ${flaeche}: ${m.ziele.length} Ziele, kleinstes ${m.ziele.map((z) => Math.round(Math.min(z.b, z.h)) + ' ' + z.name).sort((a, b) => parseInt(a) - parseInt(b)).slice(0, 3).join(' | ')}`);
  const f = (klasse, liste) => liste.forEach((x) => funde.push(`[${flaeche}] ${klasse}: ${x}`));
  if (m.seite.scrollWidth > m.seite.clientWidth + 1) f("seite", [`${m.seite.scrollWidth} px breit bei ${m.seite.clientWidth} px Fenster`]);
  f("ausserhalb", m.ausserhalb);
  f("ziel", zielGroesseBewerten(m.ziele));
  f("abgeschnitten", m.abgeschnitten);
  f("gekuerzt", m.gekuerzt);
  f("verdeckt", m.verdeckt ? [m.verdeckt] : []);
  const erg = await page.evaluate(() => window.__axeLauf(document));
  const viewport = testInfo.project.name;
  for (const v of erg.violations.filter((x) => AXE_GATE.includes(x.impact) && !ausnahmeFuer(x.id, flaeche, viewport)))
    f("axe", [`${v.id} (${v.impact}): ${v.nodes.slice(0, 4).map((n) => n.target.join(" ")).join(" | ")}${v.nodes.length > 4 ? ` (+${v.nodes.length - 4})` : ""}`]);
}

/** Selbsttest: Die Messung schlägt an, wenn man die Fehler einbaut (Beweis durch Mutation, bei jedem Lauf). */
test("Telefon 390 px: die Messung erkennt eingebaute Fehler", async ({ page }) => {
  await page.goto("/", { waitUntil: "load" });
  const m = await page.evaluate(() => {
    const w = document.createElement("main");
    w.innerHTML = '<button style="position:fixed;bottom:2px;right:2px;width:16px;height:16px;min-height:0 !important;padding:0;box-sizing:border-box">x</button>'
      + '<button style="position:fixed;bottom:2px;right:20px;width:16px;height:16px;min-height:0 !important;padding:0;box-sizing:border-box">y</button>'
      + '<button style="position:absolute;top:100px;left:300px;width:200px;height:40px">weit draußen</button>'
      + '<span style="display:block;width:50px;overflow:hidden;white-space:nowrap">ein sehr langer abgeschnittener Text</span>'
      + '<span style="display:block;width:50px;overflow:hidden;white-space:nowrap;text-overflow:ellipsis">ein sehr langer gekürzter Text</span>'
      + '<div style="width:900px;height:2px"></div>';
    document.body.appendChild(w);
  }).then(() => page.evaluate(telefonMessen));
  expect(zielGroesseBewerten(m.ziele).some((x) => x.includes("16×16")), "zu kleine Ziele dicht beieinander").toBe(true);
  expect(m.ausserhalb.some((x) => x.includes("weit draußen")), "Element über dem Rand").toBe(true);
  expect(m.abgeschnitten.some((x) => x.includes("sehr langer abgeschnitten")), "beschnittener Text").toBe(true);
  expect(m.gekuerzt.some((x) => x.includes("gekürzter")), "gekürzter Text ohne Titel").toBe(true);
  expect(m.seite.scrollWidth, "Seite breiter als das Fenster").toBeGreaterThan(m.seite.clientWidth);
});

const blattZu = async (page) => { await page.keyboard.press("Escape"); await expect(page.getByRole("dialog")).toHaveCount(0); };

test.describe.configure({ timeout: 240_000 });
test.beforeEach(async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== "390x844", "Telefon 390 px");
  await page.route("**/api/bestand*", (route) => (route.request().method() === "GET" ? route.fallback() : route.abort()));
});

for (const t of THEMEN) {
  test(`Telefon 390 px ${t.thema}: Beschäftigte (Heute, Mein Plan, Anliegen, Mehr und Blätter)`, async ({ page }, testInfo) => {
    await themaWaehlen(page, t);
    await anmelden(page, "mitarbeiter");
    expect(page.viewportSize()).toEqual({ width: TELEFON_BREITE.w, height: TELEFON_BREITE.h });
    const funde = [];

    await geheZu(page, "Heute");
    await messen(page, testInfo, "heute", funde);

    await geheZu(page, "Mein Plan");
    for (const ansicht of ["Woche", "Liste", "Monat"]) {
      await page.getByRole("tab", { name: ansicht }).click();
      await messen(page, testInfo, `plan-${ansicht.toLowerCase()}`, funde);
    }
    await page.getByRole("tab", { name: "Liste" }).click();
    await page.getByRole("button", { name: "Nur Dienste", exact: true }).click();
    const tage = page.locator("main [role=button]").filter({ hasText: /\d{2}:\d{2} – \d{2}:\d{2}/ });
    if (await tage.count()) {
      await tage.last().click();
      await messen(page, testInfo, "plan-tagesblatt", funde);
      const suche = page.getByRole("dialog").first().getByRole("button", { name: "Tausch für diesen Tag suchen" });
      if (await suche.count()) { await suche.click(); await messen(page, testInfo, "tausch-rueckfrage", funde); }
      await blattZu(page);
    }

    await geheZu(page, "Anliegen");
    await messen(page, testInfo, "anliegen", funde);

    await geheZu(page, "Mehr");
    await messen(page, testInfo, "mehr", funde);
    for (const [zeile, flaeche] of [[/^Verfügbarkeit/, "blatt-verfuegbarkeit"], [/^Meine Nachweise/, "blatt-nachweise"], [/^Offene Schichten/, "blatt-offene"],
      [/^Wunschdienste/, "blatt-wuensche"], [/^Mitteilungen/, "blatt-mitteilungen"], [/^Schwarzes Brett/, "blatt-aushang"]]) {
      await page.getByRole("button", { name: zeile }).first().click();
      await expect(page.getByRole("dialog").first()).toBeVisible();
      await messen(page, testInfo, flaeche, funde);
      await blattZu(page);
    }

    await page.getByRole("button", { name: /^Rechneransicht/ }).click();
    await page.waitForSelector(".kopfleiste, .tc-kopf");
    for (const ansicht of ["Meine Schichten", "Tauschbörse"]) {
      await geheZu(page, ansicht);
      await messen(page, testInfo, `rechner-${ansicht.toLowerCase().replace(/\s+/g, "-")}`, funde);
    }
    expect(funde, `Telefon 390 px ${t.thema} (Beschäftigte)`).toEqual([]);
  });

  for (const rolle of ["planer", "leitung"]) {
    test(`Telefon 390 px ${t.thema}: ${rolle} (Start, Monatsplan, Personal)`, async ({ page }, testInfo) => {
      await themaWaehlen(page, t);
      await anmelden(page, rolle);
      const funde = [];
      for (const [flaeche, ansicht] of [["start", "Start"], ["monatsplan", "Monatsplan"], ["personal", "Personal"]]) {
        await geheZu(page, ansicht);
        await messen(page, testInfo, `${rolle}-${flaeche}`, funde);
        /* Je Ansicht das erste Blatt (Tageszelle des Plans, Person in der Liste), soweit die Ansicht eines öffnet. */
        const zelle = page.locator(flaeche === "monatsplan" ? "main table [role=button]" : flaeche === "personal" ? "main td[role=button]" : "main .st-bereich-knopf + *").first();
        if (flaeche !== "start" && await zelle.count()) {
          await zelle.click();
          if (await page.getByRole("dialog").count()) { await messen(page, testInfo, `${rolle}-${flaeche}-blatt`, funde); await blattZu(page); }
        }
      }
      const neu = page.getByRole("button", { name: "Person hinzufügen" }).first();
      if (await neu.count()) { await neu.click(); await messen(page, testInfo, `${rolle}-person-hinzufuegen`, funde); await blattZu(page); }
      expect(funde, `Telefon 390 px ${t.thema} (${rolle})`).toEqual([]);
    });
  }
}
