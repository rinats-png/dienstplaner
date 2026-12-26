/* Bedienbarkeit jenseits des Telefons, 17.12.2026: Messung bei Tablet hoch (768 x 1024), Tablet quer (1024 x 768) und Desktop (1440 x 900),
   in Hell und Dunkel, für Leitung, Planung und Beschäftigte (Messwerkzeug: e2e/telefon-messung.mjs, Ergänzungen: e2e/bedienbarkeit.mjs).
   Gemessen wird je Ansicht und Breite: Seite ohne Querscrollen, nichts über dem Fensterrand, Bedienelemente mindestens 24 px (2.5.8),
   kein beschnittener oder unlesbar gekürzter Text, axe WCAG 2.2 AA (serious/critical; Kontrast in Hell und Dunkel), Tab-Lauf (Fokus nicht
   außerhalb und nicht verdeckt, 2.4.11). Die Ansichten sind die neuen Funktionen vom 17.12.2026 (Monatsklärung, Freigabemodell-Karte,
   Ausfall-Vorschlag, Änderungsübersicht, Plan-Nachtrag, Leitstand-Hinweise und Altplan-Vorschau, Art der Vertretung) und die Hauptansichten
   Start, Monatsplan, Personal, Einstellungen, Betrieb. Dialoge, Eingaben und Navigation: weitere Tests am Ende der Datei.
   Eigener leerer Betrieb über die API (erfundene Namen, Marke Bed); der Demo-Betrieb bleibt unberührt. Nichts wird abgeschickt, was Daten
   ändert (außer der Einrichtung in B0 und B1). Läuft nur über e2e/produktiv-lauf.mjs unter werkzeug/isoliert.sh (die Schalter der neuen
   Funktionen müssen an sein), Projekt 1024x768; die Breite setzt die Spec selbst. */
import { mkdirSync, writeFileSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { test, expect, geheZu, anmeldenMitCode } from "./hilfen.mjs";
import { BETREIBER_VAR } from "./umgebung.mjs";
import { abnahmeHeute, versatzMs } from "./zeitbasis.mjs";
import { moduleUmgebung } from "./module-testumgebung.mjs";
import { produktivAn } from "./produktiv-schalter.mjs";
import { baueLeerenBetrieb } from "../server/lib/leerbetrieb.mjs";
import { personenAngleichen } from "../server/lib/gestalt.mjs";
import { BREITEN, KLEIN, THEMEN, themaWaehlen, breiteSetzen, messen, dialogProbe, fokusLauf, api, anmeldenApi, mandant, schreiben, person } from "./bedienbarkeit.mjs";

const MK = "Bed";
const heute = abnahmeHeute();
const OKT = "2026-10";
const VERGANGEN = "2026-11-10";
const ZUKUNFT = "2026-11-17";
const DOW = ["Mo", "Di", "Mi", "Do", "Fr", "Sa", "So"];
const MON = ["Januar", "Februar", "März", "April", "Mai", "Juni", "Juli", "August", "September", "Oktober", "November", "Dezember"];
const fLang = (iso) => { const d = new Date(`${iso}T12:00:00Z`); return `${DOW[(d.getUTCDay() + 6) % 7]}, ${d.getUTCDate()}. ${MON[d.getUTCMonth()]} ${d.getUTCFullYear()}`; };
const reiter = (page, name) => page.getByRole("radio", { name }).or(page.getByRole("tab", { name })).or(page.getByRole("button", { name, exact: true })).first();

const AUSGABE = path.join(path.dirname(fileURLToPath(import.meta.url)), "ergebnisse", "bedienbarkeit");
/* Der Zustand der Einrichtung (Zugangscodes des Wegwerf-Betriebs, Tokens) geht über eine Datei im Wegwerf-Temp des isolierten Laufs, weil Playwright
   nach einem fehlgeschlagenen Test den Arbeiter neu startet; so laufen die übrigen Messungen weiter und die Funde kommen in einem Lauf zusammen.
   CI-2: Kennung über E2E_LAUF_ID / E2E_SHARD_ID / process.ppid isoliert parallele Läufe & Shards, bleibt aber bei Arbeiter-Neustart innerhalb eines Laufs stabil. */
const ZUSTAND_KENNUNG = String(process.env.E2E_LAUF_ID || process.env.E2E_SHARD_ID || process.ppid).replace(/[^a-zA-Z0-9._-]+/g, "-");
const ZUSTAND = path.join(tmpdir(), `centric-bedienbarkeit-zustand-${ZUSTAND_KENNUNG}.json`);
const C = new Proxy({}, {
  get: (_, k) => { try { return JSON.parse(readFileSync(ZUSTAND, "utf8"))[k]; } catch { return undefined; } },
  set: (_, k, v) => { let z = {}; try { z = JSON.parse(readFileSync(ZUSTAND, "utf8")); } catch { /* neu */ } z[k] = v; writeFileSync(ZUSTAND, JSON.stringify(z), { mode: 0o600 }); return true; },
});
/** „Heute“ im Zeitraumwechsel des Plans (am Schreibtisch gibt es daneben die Bereichstaste „Heute“ der Kopfzeile). */
const zeitraumHeute = (page) => page.getByRole("group", { name: "Zeitraum wechseln" }).getByRole("button", { name: "Heute", exact: true }).click();
/** Neu laden: Sitzung bleibt, Ansichtszustand (Monat, Reiter, offene Blätter, nicht gespeicherte Änderung) beginnt von vorn. */
async function neuLaden(page) {
  await page.reload({ waitUntil: "load" });
  await page.waitForSelector(".m-tabs, .kopfleiste, .tc-kopf", { timeout: 30000 });
  await page.waitForLoadState("networkidle", { timeout: 15000 }).catch(() => {});
}
/** Ein Messschritt; scheitert die Bedienung (Element fehlt, Zeitgrenze), steht das als Fund da und die übrigen Schritte laufen weiter. */
async function schritt(funde, was, fn, page) {
  try { await fn(); } catch (e) {
    funde.push(`[${was}] ABBRUCH ${String(e && e.message).replace(/\s+/g, " ").slice(0, 900)}`);
    if (page) funde.push(`[${was}] Zustand: ${await page.evaluate(() => { const a = document.activeElement; return `${a && a.tagName}.${a && a.className} „${a && (a.textContent || "").slice(0, 30)}“`; }).catch(() => "?")}`);
    /* Zum Nachsehen: Seitenstruktur des Abbruchs (e2e/ergebnisse ist nicht versioniert). */
    if (page) await page.locator("body").ariaSnapshot().then((t) => { mkdirSync(AUSGABE, { recursive: true }); writeFileSync(path.join(AUSGABE, `abbruch-${was.replace(/[^\p{L}\p{N}]+/gu, "_")}.txt`), t); }).catch(() => {});
    await page.reload().catch(() => {});
  }
}
/** Namen mit Umlauten und ein sehr langer Name: Tabellen und Karten müssen sie tragen (nur erfundene Namen). */
const NAMEN = [["Ada", `Plan-${MK}`], ["Gea", `Ersatz-${MK}`], ["Sina", `Spaet-${MK}`], ["Jörg", "Müller-Lüdenscheidt"], ["Åsa", "Öztürk"], ["Maria-Theresia", "von Hohenstein-Wolkenstein-Sonnenberg"],
  ["Li", "Wu"], ["Bernhard", "Schmidt-Rottluff"], ["Yvonne", "Zimmermann"], ["Ole", "Petersen"], ["Zoë", "Wiśniewska"], ["Tim", "Kowalski"]];

/** Selbsttest: Der Tab-Lauf und die Dialogprobe schlagen an, wenn man die Fehler einbaut (Beweis durch Mutation, bei jedem Lauf). */
test("Bedienbarkeit: der Tab-Lauf und die Dialogprobe erkennen eingebaute Fehler", async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== "1024x768", "ein Projekt genügt");
  await page.goto("/", { waitUntil: "load" });
  await page.evaluate(() => {
    document.body.innerHTML = '<button id="a">unter der Decke</button><button id="b" style="position:absolute;left:-600px;top:20px">weit links</button>'
      + '<div style="position:fixed;inset:0;background:#fff;z-index:50"></div>';
  });
  const funde = await fokusLauf(page, 3);
  expect(funde.some((x) => x.includes("verdeckt")), `Fokus unter einer Decke: ${funde.join(" | ")}`).toBe(true);
  expect(funde.some((x) => x.includes("außerhalb")), `Fokus außerhalb des Fensters: ${funde.join(" | ")}`).toBe(true);
  await page.evaluate(() => {
    document.body.innerHTML = '<button id="draussen">draußen</button><div role="dialog" aria-modal="true" tabindex="-1" style="position:fixed;top:300px;left:10px;width:300px;height:1200px;background:#fff">'
      + '<button id="ok">ein Knopf</button></div>';
    document.getElementById("ok").focus();
  });
  const d = await dialogProbe(page, null, { schliessen: null });
  expect(d.some((x) => x.includes("ohne zugänglichen Namen")), d.join(" | ")).toBe(true);
  expect(d.some((x) => x.includes("verlässt den Dialog") || x.includes("Fokus liegt nach dem Öffnen")), d.join(" | ")).toBe(true);
  expect(d.some((x) => x.includes("rollt nicht")), d.join(" | ")).toBe(true);
});

test.describe("Bedienbarkeit Tablet und Desktop: Messung", () => {
  test.use({ timezoneId: "Europe/Berlin" });
  test.describe.configure({ timeout: 480_000 });
  test.beforeEach(async ({}, testInfo) => {
    test.skip(!produktivAn(), "Schalter der produktiven Funktionen nicht gesetzt (nur über e2e/produktiv-lauf.mjs)");
    test.skip(testInfo.project.name !== "1024x768", "ein Projekt genügt; die Spec setzt die Breite selbst");
    test.skip(!versatzMs(), "braucht die feste Abnahmeuhr des eigenen Testservers");
  });

  test("B0 Einrichtung: eigener Betrieb mit Leitung, Planung und Beschäftigter, Pläne, abgeschlossener Monat mit Klärungsvorgang", async ({ page }) => {
    expect(heute, "fester Abnahmetag (e2e/zeitbasis.mjs)").toBe("2026-11-14");
    const bcode = process.env[BETREIBER_VAR];
    if (!bcode) throw new Error("Kein Betreibercode (global-setup.mjs gelaufen?)");
    const bt = await anmeldenApi(bcode);
    const raum = `bed-e2e-${Date.now().toString(36)}`;     // zeit-ok: nur eindeutiger Raumname je Lauf
    /* Der Betrieb entsteht mit allen Personen auf einmal (Inhalt aus dem Leerbetrieb): Für einen bestehenden Betrieb legt der Betreiber
       keine neuen Zugänge an, und Zugänge der Beschäftigten brauchen eine vorhandene Person. */
    const roh = baueLeerenBetrieb({ name: `Haus ${MK}`, branche: "sonstiges", land: "HE", raum });
    const m1 = roh.mandanten[0];
    C.einheit = m1.einheiten[0].id;
    C.einheitName = m1.einheiten[0].name;
    const arten = (m1.dienstarten || []).map((d) => d.id);
    expect(arten.includes("F"), "Frühdienst der Vorlage „leer“").toBe(true);
    const tage = (von, bis) => { const r = []; for (let d = new Date(`${von}T12:00:00Z`); d <= new Date(`${bis}T12:00:00Z`); d = new Date(d.getTime() + 86400000)) r.push(d.toISOString().slice(0, 10)); return r; };
    const ab = {};
    NAMEN.slice(0, 2).forEach((_, i) => {
      for (const tag of tage("2026-11-01", "2026-11-30")) if ((Number(tag.slice(8)) + i) % 3 !== 0) ab[`a${i + 1}|${tag}`] = "F";
    });
    ab[`a1|${VERGANGEN}`] = "F"; ab[`a1|${ZUKUNFT}`] = "F"; ab[`a1|${OKT}-05`] = "F"; ab[`a2|${OKT}-06`] = "F";
    delete ab[`a2|${ZUKUNFT}`];
    m1.personen = [...m1.personen, person("a1", NAMEN[0][1], C.einheit, NAMEN[0][0]), person("a2", NAMEN[1][1], C.einheit, NAMEN[1][0]),
      { ...person("l1", "Leitung-Bed", C.einheit, "Lea", "leitung"), bereich: "ALLE" }, person("pl1", "Planung-Bed", C.einheit, "Pia", "planer"), ...NAMEN.slice(3).map(([v, n], i) => person(`b${i + 1}`, n, C.einheit, v))];
    m1.abweichungen = { ...(m1.abweichungen || {}), ...ab };
    const a = await api("/api/bestand-anlegen", { methode: "POST", token: bt, rumpf: { bestand: raum, inhalt: personenAngleichen(roh), name: `Haus ${MK}` } });
    if (a.status !== 200) throw new Error(`Betrieb ${a.status} ${a.fehler || ""} ${a.text || ""}`);
    const z = await api("/api/zugaenge", { methode: "POST", token: bt, rumpf: { bestand: raum, eintraege: [{ rolle: "leitung", personId: "l1" },
      { rolle: "planer", personId: "pl1" }, { rolle: "mitarbeiter", personId: "a1" }] } });
    if (z.status !== 200) throw new Error(`Zugänge ${z.status} ${z.fehler || ""}`);
    C.l = z.zugaenge[0].code; C.p = z.zugaenge[1].code; C.m = z.zugaenge[2].code;
    C.lT = await anmeldenApi(C.l);
    await expect.poll(async () => ((await mandant(C.lT)).personen || []).filter((p) => p.rolle === "leitung").length, { timeout: 20000 }).toBe(1);
    /* Oktober abschließen, danach eine Person mit früherem Eintritt anlegen (Anlass „Zeilen fehlen“), Klärungsvorgang eröffnen. */
    const r = await api("/api/monatsabschluss", { methode: "POST", token: C.lT, rumpf: { monat: OKT, aktion: "abschliessen", trotzPrueffaellen: true,
      trotzVormonat: true, vormonatKategorie: "vor_inbetriebnahme", vormonatGrund: "Vormonate ohne Zeitdaten vor dem Start" } });
    expect(r.status, JSON.stringify(r).slice(0, 300)).toBe(200);
    await schreiben(C.lT, (m) => { m.personen = [...m.personen, person("a3", NAMEN[2][1], C.einheit, NAMEN[2][0])]; });
    const k = await api("/api/monatsabschluss", { methode: "POST", token: C.lT, rumpf: { monat: OKT, aktion: "klaerung-oeffnen", grund: "Eine Person fehlt im eingefrorenen Ist des Oktobers, Rückfrage beim Lohnbüro läuft." } });
    expect(k.status, JSON.stringify(k).slice(0, 300)).toBe(200);
    await page.goto("about:blank");
  });

  test("B1 Einrichtung der Intelligence-Funktionen: Ausfall-Vorschlag (F3) und Änderungsübersicht (F15) einschalten, Planänderung für die Übersicht", async ({ page }) => {
    await anmeldenMitCode(page, C.l);
    await geheZu(page, "Einstellungen");
    await page.getByText("Intelligence: Steuerung und Transparenz", { exact: true }).scrollIntoViewIfNeeded();
    await page.getByRole("region", { name: "Gibt es einen Betriebsrat, Personalrat oder eine Mitarbeitervertretung?" }).getByRole("button", { name: "Nein", exact: true }).first().click();
    await page.getByRole("switch", { name: "Intelligence für diesen Betrieb" }).first().click();
    await expect(page.getByText("Intelligence für diesen Betrieb: an").first()).toBeVisible();
    await page.getByRole("switch", { name: /^F3 / }).click();
    await page.getByRole("switch", { name: /^F15 / }).click();
    await expect(page.getByRole("switch", { name: /^F15 / })).toHaveAttribute("aria-checked", "true");
    await expect.poll(async () => (((await mandant(C.lT)).einstellungen || {}).kiSteuerung || {}).funktionen, { timeout: 15000 }).toMatchObject({ F3: { an: true }, F15: { an: true } });
    await geheZu(page, "Start");
    const aenderungen = page.getByRole("region", { name: "Änderungen im Plan" });
    await aenderungen.scrollIntoViewIfNeeded();
    await page.getByRole("button", { name: "Gesehen", exact: true }).click();
    await expect(page.getByText("Als gesehen markiert.")).toBeVisible();
    await schreiben(C.lT, (m) => { m.abweichungen = { ...(m.abweichungen || {}), [`a2|${ZUKUNFT}`]: "F" }; });
  });

  /* ------------------------------------------------------------------------------------------------------------------------ */
  /** Ansichten der Leitung und der Planung; `ausfall` füllt die Karte „Wer kann einspringen?“. */
  async function startMessen(page, b, rolle, funde) {
    await geheZu(page, "Start");
    await messen(page, b, `${rolle}-start`, funde, { tab: 45 });
    const ausfall = page.getByRole("region", { name: "Wer kann einspringen?" });
    if (await ausfall.count()) {
      await ausfall.scrollIntoViewIfNeeded();
      await ausfall.getByRole("button", { name: "Kandidaten anzeigen" }).click();
      await expect(ausfall.getByRole("status").filter({ hasText: "Bitte Person und einen gültigen Tag wählen" })).toBeVisible();
      await messen(page, b, `${rolle}-ausfall-hinweis`, funde);
      await ausfall.getByLabel("Person, die ausfällt").selectOption({ label: `${NAMEN[0][0]} ${NAMEN[0][1]}` });
      await ausfall.getByLabel("Erster Ausfalltag").fill(ZUKUNFT);
      await ausfall.getByRole("button", { name: "Kandidaten anzeigen" }).click();
      await expect(ausfall.getByRole("region", { name: new RegExp(`^17\\.11\\.2026 ${NAMEN[0][0]}`) })).toBeVisible();
      await messen(page, b, `${rolle}-ausfall-ergebnis`, funde);
    }
    const aend = page.getByRole("region", { name: "Änderungen im Plan" });
    if (await aend.count()) { await aend.scrollIntoViewIfNeeded(); await messen(page, b, `${rolle}-aenderungen`, funde); }
  }

  async function planMessen(page, b, rolle, funde) {
    await geheZu(page, "Monatsplan");
    await zeitraumHeute(page);
    await messen(page, b, `${rolle}-monatsplan`, funde, { tab: 45 });
    const zelle = page.locator(`[role=gridcell][aria-label*="${fLang(VERGANGEN)} · ${C.einheitName} · "]`).first();
    if (await zelle.count()) { await zelle.scrollIntoViewIfNeeded(); await zelle.click(); }
    else {
      /* Schmaler als der Rasterplan (768 px hoch): Wochenkarten wie am Telefon; zur Woche mit dem 10.11. blättern. */
      if (!(await page.getByRole("button", { name: "10. Dienstag" }).count())) await page.getByRole("button", { name: "davor", exact: true }).click();
      await page.getByRole("button", { name: "10. Dienstag" }).click();
    }
    const blatt = page.getByRole("dialog", { name: fLang(VERGANGEN) });
    await expect(blatt).toBeVisible();
    await messen(page, b, `${rolle}-tagesblatt`, funde);
    await blatt.locator(".karte").filter({ hasText: NAMEN[0][1] }).getByRole("button", { name: "Raus" }).click();
    const nachtrag = page.getByRole("dialog", { name: "Plan-Nachtrag" });
    await expect(nachtrag).toBeVisible();
    await messen(page, b, `${rolle}-plan-nachtrag`, funde);
    await page.keyboard.press("Escape");
    await expect(nachtrag).toHaveCount(0);
    /* „Abbrechen“ lässt die Änderung als „nicht gespeichert“ im Fenster stehen (Entwurf W196); für die nächste Breite neu laden. */
    await page.reload();
  }

  async function personalMessen(page, b, rolle, funde) {
    await geheZu(page, "Personal");
    await messen(page, b, `${rolle}-personal`, funde, { tab: 45 });
    const neu = page.getByRole("button", { name: "Person hinzufügen" }).first();
    if (await neu.count()) { await neu.click(); await expect(page.getByRole("dialog")).toBeVisible(); await messen(page, b, `${rolle}-person-hinzufuegen`, funde); await page.keyboard.press("Escape"); await expect(page.getByRole("dialog")).toHaveCount(0); }
  }

  async function leitungExtras(page, b, funde) {
    await geheZu(page, "Abrechnungsdaten");
    await page.getByRole("button", { name: "Monat zurück" }).click();
    await reiter(page, "Stempelbefunde").click();
    const karte = page.locator('[data-vermerk="klaerung"]');
    await expect(karte).toBeVisible();
    await karte.scrollIntoViewIfNeeded();
    await messen(page, b, "leitung-monatsklaerung", funde);
    await karte.getByRole("button", { name: "Vermerk oder Abschluss" }).click();
    await karte.getByLabel("Beschreibung des Klärungsvorgangs").fill("Vermerk, der nicht gespeichert wird");
    await messen(page, b, "leitung-monatsklaerung-offen", funde);
    await karte.getByRole("button", { name: "Abbrechen" }).click();
    await reiter(page, "Lohnausgabe").click();
    await messen(page, b, "leitung-lohnausgabe", funde);
    await reiter(page, "Zuschläge").click();
    await messen(page, b, "leitung-zuschlaege", funde);

    await geheZu(page, "Einstellungen");
    await page.getByText("Freigabemodell mit Entwurf", { exact: true }).scrollIntoViewIfNeeded();
    await messen(page, b, "leitung-einstellungen", funde, { tab: 30 });
    await page.getByLabel("Welche Vertretung besteht?").selectOption("keine");
    await page.getByLabel("Begründung (mindestens 10 Zeichen)").fill("zu kurz");
    await messen(page, b, "leitung-freigabemodell-ausgefuellt", funde);
    await page.getByLabel("Begründung (mindestens 10 Zeichen)").fill("");

    await geheZu(page, "Betrieb");
    await page.getByText("Art der Vertretung", { exact: true }).scrollIntoViewIfNeeded();
    await messen(page, b, "leitung-betrieb", funde, { tab: 30 });

    await geheZu(page, "Lagebild");
    const hinweise = page.locator("[data-leitstand-hinweise]");
    await hinweise.scrollIntoViewIfNeeded();
    for (const [name, art] of [["Frühwarnungen", "fruehwarnungen"], ["Wochenbriefing", "briefing"], ["Abschluss-Prüfliste", "abschluss"]]) {
      await hinweise.getByRole("button", { name, exact: true }).click();
      await expect(hinweise.locator(`[data-hinweise="${art}"]`)).toBeVisible();
      await messen(page, b, `leitung-hinweise-${art}`, funde);
    }
    const altplan = page.locator("[data-altplan-vorschau]");
    await altplan.scrollIntoViewIfNeeded();
    await altplan.getByText("Altplan einlesen").click();
    await altplan.getByLabel("Oder Tabelle hier einfügen").fill(`Name;Datum;Schicht\n${NAMEN[0][0]} ${NAMEN[0][1]};${ZUKUNFT};F\n${NAMEN[1][0]} ${NAMEN[1][1]};${ZUKUNFT};F\n`);
    await altplan.getByRole("button", { name: "Vorschau anzeigen" }).click();
    await expect(altplan.getByRole("status").filter({ hasText: /^Vorschau, nichts übernommen/ })).toBeVisible();
    await messen(page, b, "leitung-altplan-vorschau", funde);
  }

  for (const t of THEMEN) {
    for (const rolle of ["leitung", "planer"]) {
      test(`Messung ${t.thema}: ${rolle} bei Tablet hoch, Tablet quer und Desktop`, async ({ page }) => {
        await themaWaehlen(page, t);
        await anmeldenMitCode(page, rolle === "leitung" ? C.l : C.p);
        const funde = [];
        for (const b of BREITEN) {
          await breiteSetzen(page, b);
          await neuLaden(page);
          await schritt(funde, `${rolle} start @ ${b.id}`, () => startMessen(page, b, rolle, funde), page);
          await neuLaden(page);
          await schritt(funde, `${rolle} plan @ ${b.id}`, () => planMessen(page, b, rolle, funde), page);
          await neuLaden(page);
          await schritt(funde, `${rolle} personal @ ${b.id}`, () => personalMessen(page, b, rolle, funde), page);
          await neuLaden(page);
          if (rolle === "leitung") await schritt(funde, `leitung extras @ ${b.id}`, () => leitungExtras(page, b, funde), page);
        }
        expect(funde, `${rolle} ${t.thema}`).toEqual([]);
      });
    }

    test(`Messung ${t.thema}: Beschäftigte (Telefonschale und Rechneransicht) bei Tablet hoch, Tablet quer und Desktop`, async ({ page }) => {
      await themaWaehlen(page, t);
      await anmeldenMitCode(page, C.m);
      const funde = [];
      const blattZu = async () => { await page.keyboard.press("Escape"); await expect(page.getByRole("dialog")).toHaveCount(0); };
      for (const b of BREITEN) {
        await breiteSetzen(page, b);
        await neuLaden(page);
        await schritt(funde, `mitarbeiter schale @ ${b.id}`, async () => {
          await geheZu(page, "Heute");
          await messen(page, b, "mitarbeiter-heute", funde, { tab: 30 });
          await geheZu(page, "Mein Plan");
          for (const ansicht of ["Woche", "Liste", "Monat"]) {
            await page.getByRole("tab", { name: ansicht }).click();
            await messen(page, b, `mitarbeiter-plan-${ansicht.toLowerCase()}`, funde);
          }
          await page.getByRole("tab", { name: "Liste" }).click();
          await page.getByRole("button", { name: "Nur Dienste", exact: true }).click();
          const tage = page.locator("main [role=button]").filter({ hasText: /\d{2}:\d{2} – \d{2}:\d{2}/ });
          if (await tage.count()) { await tage.last().click(); await messen(page, b, "mitarbeiter-tagesblatt", funde); await blattZu(); }
          await geheZu(page, "Anliegen");
          await messen(page, b, "mitarbeiter-anliegen", funde);
          await geheZu(page, "Mehr");
          await messen(page, b, "mitarbeiter-mehr", funde);
          for (const [zeile, flaeche] of [[/^Verfügbarkeit/, "blatt-verfuegbarkeit"], [/^Meine Nachweise/, "blatt-nachweise"], [/^Offene Schichten/, "blatt-offene"],
            [/^Wunschdienste/, "blatt-wuensche"], [/^Mitteilungen/, "blatt-mitteilungen"], [/^Schwarzes Brett/, "blatt-aushang"]]) {
            await page.getByRole("button", { name: zeile }).first().click();
            await expect(page.getByRole("dialog").first()).toBeVisible();
            await messen(page, b, `mitarbeiter-${flaeche}`, funde);
            await blattZu();
          }
        }, page);
        await schritt(funde, `mitarbeiter rechner @ ${b.id}`, async () => {
          await page.getByRole("button", { name: /^Rechneransicht/ }).click();
          await page.waitForSelector(".kopfleiste, .tc-kopf");
          for (const ansicht of ["Meine Schichten", "Tauschbörse", "Offene Schichten", "Wunschdienste", "Schwarzes Brett", "Einstellungen"]) {
            await geheZu(page, ansicht);
            await messen(page, b, `mitarbeiter-rechner-${ansicht.toLowerCase().replace(/\s+/g, "-")}`, funde, { tab: 30 });
          }
        }, page);
      }
      expect(funde, `Beschäftigte ${t.thema}`).toEqual([]);
    });
  }

  /* ------------------------------------------------------------------------------------------------------------------------ */
  test("D1 Dialoge: Fokusfalle, Escape, Rückgabe des Fokus, Rollen und Ende erreichbar auch bei kleiner Höhe", async ({ page }) => {
    await anmeldenMitCode(page, C.l);
    const funde = [];
    for (const b of [...BREITEN, ...KLEIN]) {
      await breiteSetzen(page, b);
      await neuLaden(page);
      await schritt(funde, `Tagesblatt @ ${b.id}`, async () => {
        await geheZu(page, "Monatsplan");
        await zeitraumHeute(page);
        const zelle = page.locator(`[role=gridcell][aria-label*="${fLang(VERGANGEN)} · ${C.einheitName} · "]`).first();
        let ausloeser;
        if (await zelle.count()) { await zelle.scrollIntoViewIfNeeded(); ausloeser = zelle; await zelle.click(); }
        else {
          if (!(await page.getByRole("button", { name: "10. Dienstag" }).count())) await page.getByRole("button", { name: "davor", exact: true }).click();
          ausloeser = page.getByRole("button", { name: "10. Dienstag" });
          await ausloeser.click();
        }
        await expect(page.getByRole("dialog", { name: fLang(VERGANGEN) })).toBeVisible();
        /* Das frisch geöffnete Tagesblatt: Fokus hinein, Falle, Rand, Rollen. */
        funde.push(...(await dialogProbe(page, null, { schliessen: null })).map((x) => `[Tagesblatt @ ${b.id}] ${x}`));
        /* Verschachtelt: Plan-Nachtrag über dem Tagesblatt; Escape schließt nur ihn. */
        const raus = page.getByRole("dialog", { name: fLang(VERGANGEN) }).locator(".karte").filter({ hasText: NAMEN[0][1] }).getByRole("button", { name: "Raus" });
        await raus.click();
        await expect(page.getByRole("dialog", { name: "Plan-Nachtrag" })).toBeVisible();
        funde.push(...(await dialogProbe(page, null, { schliessen: null })).map((x) => `[Plan-Nachtrag @ ${b.id}] ${x}`));
        await page.keyboard.press("Escape");
        await expect(page.getByRole("dialog", { name: "Plan-Nachtrag" })).toHaveCount(0);
        await expect(page.getByRole("dialog", { name: fLang(VERGANGEN) }), "Escape schließt nur den Nachtrag, nicht auch das Tagesblatt").toBeVisible();
        /* Der Auslöser („Raus“) ist weg; der Fokus darf nicht ins Leere fallen, er bleibt im Tagesblatt (die Rückgabe läuft nach dem Zeichnen). */
        const imTagesblatt = () => page.evaluate(() => { const d = [...document.querySelectorAll('[role="dialog"][aria-modal="true"]')].pop(); return !!d && d.contains(document.activeElement); });
        await expect.poll(imTagesblatt, { timeout: 2000 }).toBe(true).catch(() => funde.push(`[Tagesblatt @ ${b.id}] Fokus fällt nach dem Schließen des Nachtrags auf die Seite (Auslöser nicht mehr da)`));
        await page.keyboard.press("Escape");
        await expect(page.getByRole("dialog")).toHaveCount(0, { timeout: 5000 }).catch(() => funde.push(`[Tagesblatt @ ${b.id}] Escape schließt das Tagesblatt nicht`));
        /* Zurück zum Auslöser — oder, weil der Plan inzwischen neu gezeichnet wurde, an dieselbe Stelle (derselbe Tag). */
        const amTag = (lang, kurz) => page.evaluate(([l, k]) => { const a = document.activeElement; const t = (a.getAttribute("aria-label") || a.textContent || ""); return a !== document.body && (t.includes(l) || t.includes(k)); }, [lang, kurz]);
        await expect.poll(() => amTag(fLang(VERGANGEN), "10. Dienstag"), { timeout: 2000 }).toBe(true)
          .catch(() => funde.push(`[Tagesblatt @ ${b.id}] Fokus kehrt nach dem Schließen nicht zum Auslöser zurück`));
      }, page);
      await neuLaden(page);
      await schritt(funde, `Person hinzufügen @ ${b.id}`, async () => {
        await geheZu(page, "Personal");
        const neu = page.getByRole("button", { name: "Person hinzufügen" }).first();
        await neu.click();
        funde.push(...(await dialogProbe(page, neu)).map((x) => `[Person hinzufügen @ ${b.id}] ${x}`));
      }, page);
    }
    expect(funde, "Dialoge").toEqual([]);
  });

  test("E1 Eingaben: Anmeldung (Beschriftung, Autofill, Fehlermeldung) und Person hinzufügen (Pflichtfelder, Fehlermeldung mit Fokus)", async ({ page }, testInfo) => {
    const funde = [];
    for (const b of BREITEN) {
      await breiteSetzen(page, b);
      await schritt(funde, `Anmeldung @ ${b.id}`, async () => {
        await page.goto("/", { waitUntil: "load" });
        const feld = page.locator("input").first();
        await expect(feld).toBeVisible();
        const a = await feld.evaluate((e) => ({ name: (e.labels && e.labels[0] && e.labels[0].textContent) || e.getAttribute("aria-label") || "", autocomplete: e.getAttribute("autocomplete"),
          type: e.type, spellcheck: e.spellcheck, autocapitalize: e.getAttribute("autocapitalize") }));
        if (!a.name.trim()) funde.push(`[Anmeldung @ ${b.id}] Eingabefeld ohne Beschriftung`);
        if (!a.autocomplete) funde.push(`[Anmeldung @ ${b.id}] Eingabefeld ohne autocomplete-Angabe (Passwortmanager/Autofill wissen nicht, was gemeint ist)`);
        await messen(page, b, "anmeldung", funde, { tab: 12 });
      }, page);
      await schritt(funde, `Person hinzufügen leer @ ${b.id}`, async () => {
        await anmeldenMitCode(page, C.l);
        await geheZu(page, "Personal");
        await page.getByRole("button", { name: "Person hinzufügen" }).first().click();
        const dlg = page.getByRole("dialog");
        await dlg.getByRole("button", { name: "Hinzufügen", exact: true }).click();
        const fehler = dlg.getByRole("alert");
        await expect(fehler, "Fehlermeldung als Alert").toContainText("Vor- und Nachnamen");
        const z = await page.evaluate(() => { const v = document.getElementById("neu-person-vorname"); return { fokus: document.activeElement === v, invalid: v.getAttribute("aria-invalid"), beschr: v.getAttribute("aria-describedby") }; });
        if (!z.fokus) funde.push(`[Person hinzufügen leer @ ${b.id}] Fokus springt nicht auf das erste ungültige Feld`);
        if (z.invalid !== "true" || z.beschr !== "neu-person-fehler") funde.push(`[Person hinzufügen leer @ ${b.id}] Feld nicht als ungültig und mit der Meldung verbunden (${JSON.stringify(z)})`);
        await messen(page, b, "person-hinzufuegen-fehler", funde);
        await page.keyboard.press("Escape");
        await expect(page.getByRole("dialog")).toHaveCount(0);
        await page.evaluate(() => { try { sessionStorage.clear(); localStorage.removeItem("centric:token"); } catch { /* ohne Speicher */ } });
      }, page);
    }
    expect(funde, "Eingaben").toEqual([]);
  });

  test("N1 Navigation: Menü und Seitenleiste mit der Tastatur, aktueller Eintrag, Kopfzeilen-Navigation am Desktop", async ({ page }) => {
    await anmeldenMitCode(page, C.l);
    const funde = [];
    for (const b of BREITEN) {
      await breiteSetzen(page, b);
      await neuLaden(page);
      await schritt(funde, `Navigation @ ${b.id}`, async () => {
        await geheZu(page, "Monatsplan");
        const menue = page.locator(".kopf-menue:visible").first();
        if (await menue.count()) {
          await menue.focus();
          await page.keyboard.press("Enter");
          const leiste = page.locator("#seitenleiste");
          await expect(leiste).toBeVisible();
          const z = await page.evaluate(() => ({ drin: !!document.querySelector("#seitenleiste").contains(document.activeElement), offen: document.querySelector(".kopf-menue").getAttribute("aria-expanded"),
            aktuell: document.querySelectorAll('#seitenleiste [aria-current="page"]').length }));
          if (!z.drin) funde.push(`[Seitenleiste @ ${b.id}] Fokus liegt nach dem Öffnen nicht in der Seitenleiste`);
          if (z.offen !== "true") funde.push(`[Seitenleiste @ ${b.id}] Menütaste ohne aria-expanded="true" bei offener Leiste`);
          if (z.aktuell !== 1) funde.push(`[Seitenleiste @ ${b.id}] ${z.aktuell} Einträge mit aria-current="page" (erwartet 1)`);
          funde.push(...(await fokusLauf(page, 25)).map((x) => `[Seitenleiste offen @ ${b.id}] ${x}`));
          await messen(page, b, "seitenleiste-offen", funde);
          await page.keyboard.press("Escape");
          await expect(leiste).not.toBeVisible();
          if (!(await menue.evaluate((e) => document.activeElement === e))) funde.push(`[Seitenleiste @ ${b.id}] Fokus kehrt nach Escape nicht zur Menütaste zurück`);
        } else {
          const kopf = page.getByRole("navigation", { name: "Bereiche" });
          const aktuell = await kopf.locator('[aria-current]').count();
          if (aktuell < 1) funde.push(`[Kopfzeile @ ${b.id}] kein Bereich als aktuell gekennzeichnet`);
          const unten = page.getByRole("navigation", { name: /^Ansichten in/ });
          if (!(await unten.locator('[aria-current="page"]').count())) funde.push(`[Kopfzeile @ ${b.id}] keine Ansicht als aktuell gekennzeichnet`);
          funde.push(...(await fokusLauf(page, 20)).map((x) => `[Kopfzeile @ ${b.id}] ${x}`));
        }
      }, page);
    }
    expect(funde, "Navigation").toEqual([]);
  });

  test.describe("PWA: Manifest, Dienstarbeiter, Offline-Hinweis jenseits des Telefons", () => {
    test.use({ serviceWorkers: "allow" });

    test("W1 Manifest und Bereitstellung", async ({ page }) => {
      await page.goto("/", { waitUntil: "load" });
      const m = await page.evaluate(async () => { const l = document.querySelector('link[rel="manifest"]'); return { href: l && l.href, json: l ? await (await fetch(l.href, { credentials: "include" })).json() : null,
        theme: document.querySelector('meta[name="theme-color"]') && document.querySelector('meta[name="theme-color"]').content, viewport: document.querySelector('meta[name="viewport"]').content }; });
      const j = m.json || {};
      const funde = [];
      for (const k of ["name", "short_name", "start_url", "scope", "display", "lang", "background_color", "theme_color"]) if (!j[k]) funde.push(`Manifest ohne ${k}`);
      if (!/standalone|minimal-ui|fullscreen/.test(j.display || "")) funde.push(`display ${j.display}`);
      const groessen = new Set((j.icons || []).flatMap((i) => String(i.sizes).split(" ")));
      for (const g of ["192x192", "512x512"]) if (!groessen.has(g)) funde.push(`Symbol ${g} fehlt`);
      if (!(j.icons || []).some((i) => /maskable/.test(i.purpose || ""))) funde.push("kein maskierbares Symbol");
      if (/user-scalable=no|maximum-scale=1(\.0)?\b/.test(m.viewport)) funde.push(`Viewport sperrt das Zoomen (${m.viewport})`);
      for (const i of j.icons || []) { const r = await page.request.get(new URL(i.src, page.url()).href); if (!r.ok()) funde.push(`Symbol ${i.src}: ${r.status()}`); }
      for (const sc of j.shortcuts || []) { const r = await page.request.get(new URL(sc.url, page.url()).href); if (!r.ok()) funde.push(`Kürzel ${sc.name}: ${r.status()}`); }
      expect(funde, "Manifest").toEqual([]);
    });

    for (const t of THEMEN) {
      test(`W2 Offline-Hinweis ${t.thema}: Beschäftigte (Telefonschale) und Leitung (Rechneransicht) bei Tablet hoch, Tablet quer und Desktop`, async ({ page, context }) => {
        await themaWaehlen(page, t);
        const funde = [];
        for (const [rolle, code] of [["mitarbeiter", C.m], ["leitung", C.l]]) {
          await anmeldenMitCode(page, code);
          await page.evaluate(async () => { await navigator.serviceWorker.ready; });
          await expect.poll(() => page.evaluate(() => !!navigator.serviceWorker.controller), { timeout: 20000 }).toBe(true);
          await page.reload({ waitUntil: "load" });
          await page.waitForSelector(".m-tabs, .kopfleiste, .tc-kopf", { timeout: 30000 });
          await expect.poll(() => page.evaluate(async () => { for (const n of await caches.keys()) if (n.startsWith("centric-daten-") && await (await caches.open(n)).match("bestand")) return true; return false; }), { timeout: 20000 }).toBe(true);
          await context.setOffline(true);
          for (const b of BREITEN) {
            await schritt(funde, `offline ${rolle} @ ${b.id}`, async () => {
              await breiteSetzen(page, b);
              await page.reload({ waitUntil: "load" });
              await page.waitForSelector(".m-tabs, .kopfleiste, .tc-kopf", { timeout: 30000 });
              const leiste = page.getByRole("status").filter({ hasText: "Keine Verbindung" });
              await expect(leiste, "Offline-Hinweis").toBeVisible({ timeout: 20000 });
              const r = await leiste.boundingBox();
              if (r && (r.x < -1 || r.x + r.width > b.w + 1)) funde.push(`[offline ${rolle} @ ${b.id}] Leiste ragt aus dem Fenster`);
              await messen(page, b, `offline-${rolle}`, funde, { tab: 20 });
            }, page);
          }
          await context.setOffline(false);
          await page.evaluate(() => window.dispatchEvent(new Event("online")));
          await expect(page.getByRole("status").filter({ hasText: "Keine Verbindung" })).toHaveCount(0, { timeout: 15000 });
          await page.evaluate(() => { try { sessionStorage.clear(); } catch { /* ohne Speicher */ } });
        }
        expect(funde, `Offline ${t.thema}`).toEqual([]);
      });
    }
  });
});

/* Branchenmodule (Betrieb): die Testumgebung der Module (e2e/module-testumgebung.mjs, eigener Server, Räume je Breite; die zwölf Module stehen
   nur dort auf „vorläufig“). Der Messraum (1280x800, getrennt vom Raum der Bedienprüfung) wird hier gemessen und mit den zehn Modulen ohne Zusatzangaben
   eingeschaltet; Wachbuch und Objektbericht bleiben ausgeschaltet (sie verlangen eine dokumentierte Grundlage). Kein eigener Lade-Haken. */
const U = moduleUmgebung();
test.describe("Bedienbarkeit Branchenmodule", () => {
  test.use({ baseURL: U ? U.basis : undefined });
  test.describe.configure({ timeout: 300_000 });
  test.beforeEach(async ({}, testInfo) => {
    /* Wie oben (Zeile 93): die Spec setzt BREITEN selbst. Ohne Projektfilter liefen alle acht Viewports parallel gegen denselben
       Raum U.messung["1280x800"] und schalteten dieselben Module gleichzeitig ein (HTTP 409 / „Gleichzeitig bearbeitet“). */
    test.skip(testInfo.project.name !== "1024x768", "ein Projekt genügt; die Spec setzt die Breite selbst");
  });
  const OHNE_ANGABEN = ["Objektbezogene Posten", "Anlagenbindung", "Maschinenqualifikationen", "Geteilte Dienste", "Funktionsdienste",
    "Bereitschaftsdienst und Rufbereitschaft mit Anrechnung", "Rotationen", "Pflegequalifikationen", "Bereichs- und Wachabteilungsplanung", "Kontischichtmodelle mit Stufenversatz"];
  /* CI-V3 Phase 2 Split + § 13 Freigabe (20.12.2026): Thema „dunkel“ läuft parallel in e2e/bedienbarkeit-messung-module-dunkel.spec.mjs.
     Identitätsnachweis über alle 8 Viewport-Projekte: playwright.config.mjs nutzt überall Chromium headless, locale de-DE, reducedMotion reduce,
     serviceWorkers block; M1 überschreibt die Breite selbst via breiteSetzen(page, b) (768x1024/1024x768/1440x900) und nutzt identisch
     U.messung["1280x800"].codes.leitung, THEMEN, OHNE_ANGABEN, messen()/__axeLauf. Einzige Projektdifferenz: hasTouch (v.w < 1000); analog zu
     Zeile 10, 68 und 93 derselben Datei genügt 1024x768 (7 identische Doppelausführungen entfallen, 0 Variant-/Viewport-/Theme-Verlust). */
  for (const t of THEMEN.filter((x) => x.thema === "hell")) {
    test(`M1 Branchenmodule ${t.thema}: Betrieb bei Tablet hoch, Tablet quer und Desktop`, async ({ page }, testInfo) => {
      test.skip(testInfo.project.name !== "1024x768", "ein Projekt genügt; die Spec setzt die Breite selbst");
      test.skip(!U || !U.messung, "Testumgebung der Module nicht gestartet (fremder Container)");
      await themaWaehlen(page, t);
      await anmeldenMitCode(page, U.messung["1280x800"].codes.leitung);
      const funde = [];
      const bereich = page.getByRole("region", { name: "Branchenmodule", exact: true });
      await breiteSetzen(page, BREITEN[1]);
      await schritt(funde, "module einschalten", async () => {
        await geheZu(page, "Betrieb");
        await expect(bereich).toBeVisible({ timeout: 20000 });
        for (const name of OHNE_ANGABEN) {
          const knopf = bereich.getByRole("article", { name, exact: true }).getByRole("button", { name: "Einschalten", exact: true });
          if (await knopf.count()) { await knopf.click(); await expect(knopf).toHaveCount(0, { timeout: 15000 }).catch(() => {}); }
        }
      }, page);
      for (const b of BREITEN) {
        await breiteSetzen(page, b);
        await neuLaden(page);
        await schritt(funde, `module @ ${b.id}`, async () => {
          await geheZu(page, "Betrieb");
          await expect(bereich).toBeVisible({ timeout: 20000 });
          await bereich.scrollIntoViewIfNeeded();
          await messen(page, b, "betrieb-branchenmodule", funde);
          const oberflaechen = bereich.getByRole("region");
          const n = await oberflaechen.count();
          const zeilen = await bereich.getByRole("article").count();
          if (zeilen < 12 || n < 5) funde.push(`[module @ ${b.id}] zu wenig gemessen: ${zeilen} Modulzeilen, ${n} Oberflächen`);
          for (let i = 0; i < n; i++) {
            const o = oberflaechen.nth(i);
            const name = (await o.getAttribute("aria-label")) || `oberflaeche-${i}`;
            await o.scrollIntoViewIfNeeded();
            await messen(page, b, `modul-${name.toLowerCase().replace(/[^a-zäöüß0-9]+/g, "-").slice(0, 40)}`, funde);
          }
        }, page);
      }
      expect(funde, `Branchenmodule ${t.thema}`).toEqual([]);
    });
  }
});
