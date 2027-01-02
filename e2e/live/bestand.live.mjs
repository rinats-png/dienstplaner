/* ==========================================================================
   LIVE-PRÜFUNG BLOCK 2 „ANLEGEN UND ZURÜCKNEHMEN“ — nur in Prüfbetrieb A aus der Zugangsdatei, KEIN Selbststart
   (Regeln: docs/acc45/LIVEPRUEFLISTE.md). Alles Angelegte heißt LIVEPRUEF-… und wird im selben Test zurückgenommen.

   B1 P19 Dienstart anlegen, nach Neuladen vorhanden, löschen
   B2 T6  Betriebsmittel anlegen und an die Beschäftigte ausgeben, zurück in den Bestand, entfernen
   B3 P10 Sondereinsatz anlegen; die Oberfläche kennt kein Löschen (Befund) → Rücknahme über PUT /api/bestand mit ETag
   B4 T2/T3 Qualifikation „Erste Hilfe“ an der Beschäftigten an, Nachweis mit Ablauf in 30 Tagen (Nachweise › Bald),
          Qualifikation wieder ab; der Nachweiseintrag wird über PUT /api/bestand auf den Vorstand zurückgesetzt
   B5 Z7  Einladung (nur Link) für „LIVEPRUEF-Einladung-…“, in der Liste offen, widerrufen
   B6 P20 Kalenderdatei (ICS) am Telefon der Beschäftigten: VCALENDAR mit Diensten, nichts gespeichert

   Bleibt stehen: die Person „LIVEPRUEF-Einladung-…“ (ohne Zugang, Einladung widerrufen).
   ========================================================================== */
import { test, expect } from "@playwright/test";
import { VIEWPORTS, api, token, maskieren, merkeGeheim, zugaengeLesen, betriebGeprueft, bildPfad, heuteIso, tagPlus } from "./live-umgebung.mjs";
import { probe, probenRahmen, ruhe, tourZu, text, anmeldenUI, neuGeladen, neuerKontext } from "./live-browser.mjs";

const Z = zugaengeLesen();
const LAUF = (Date.parse(process.env.CENTRIC_LIVE_LAUFSTART || "") || Date.now()).toString(36).slice(-5);
const BREIT = VIEWPORTS[0];
const TELEFON = VIEWPORTS[1];
probenRahmen();

const fehlerText = (e) => maskieren(String(e && e.message).split("\n")[0]).slice(0, 180);
let tL = null;
async function leitung() { if (!tL) tL = await token(Z.A.codes.leitung); return tL; }
async function lesen() { return api("/api/bestand", { token: await leitung() }); }
async function mandant() { return (await lesen()).bestand.mandanten[0]; }
/** Wartet, bis der Server den erwarteten Stand hat (die Oberfläche speichert verzögert). */
async function bisServer(pruef, ms = 20_000) {
  const ende = Date.now() + ms;
  let m;
  for (;;) { m = await mandant(); if (pruef(m)) return { ok: true, m }; if (Date.now() > ende) return { ok: false, m }; await new Promise((r) => setTimeout(r, 1000)); }
}
/** Rücknahme über die API: ändert nur den genannten Ausschnitt des Mandanten, mit aktuellem ETag (Konfliktschutz). */
async function zuruecksetzen(aendern) {
  const g = await lesen();
  const b = JSON.parse(JSON.stringify(g.bestand));
  aendern(b.mandanten[0]);
  return api("/api/bestand", { methode: "PUT", token: await leitung(), rumpf: { bestand: b, etag: g.etag } });
}
async function ansicht(page, bereich, name) {
  await page.locator(".bereiche .bpille", { hasText: bereich }).first().click();
  await page.waitForTimeout(200);
  await page.locator(".unterleiste .utab").filter({ hasText: new RegExp(`^${name}(\\s*\\d+)?$`) }).first().click();
  await ruhe(page);
  await tourZu(page);
}
async function bild(page, name) { const p = bildPfad(name); await page.screenshot({ path: p }); return p; }
async function leitungSeite(browser) {
  const k = await neuerKontext(browser, BREIT);
  await anmeldenUI(k.page, Z.A.codes.leitung);
  k.beo.nehmen();
  k.page.on("dialog", (d) => d.accept());
  return k;
}
const ma = (m) => m.personen.find((p) => p.rolle === "mitarbeiter");

test.describe("Live-Block 2 (anlegen und zurücknehmen) im Prüfbetrieb A", () => {
  test.beforeAll(async () => {
    test.skip(!Z.A || !Z.A.codes.leitung || !Z.A.codes.mitarbeiter, "Prüfbetrieb A mit Leitungs- und Beschäftigtencode fehlt");
    expect(betriebGeprueft((await lesen()).bestand), "Schreibschutz: nur Prüfbetriebe").toBe(true);
  });

  test("B1 Dienstart anlegen und löschen (P19)", async ({ browser }) => {
    const NAME = `LIVEPRUEF-Dienst-${LAUF}`;
    const { ctx, page, beo } = await leitungSeite(browser);
    let s = "", nachNeuladen = false;
    try {
      s = "Anlegen";
      await ansicht(page, "Verwaltung", "Dienstarten");
      await page.getByRole("button", { name: "Dienstart anlegen" }).click();
      const d = page.getByRole("dialog", { name: "Neue Dienstart" });
      await d.getByRole("textbox", { name: "Bezeichnung" }).fill(NAME);
      await d.getByRole("textbox", { name: "Kürzel" }).fill("LP");
      for (const f of ["Mo – Do", "Freitag", "Samstag", "So / Feiertag"]) await d.getByRole("spinbutton", { name: f }).fill("0");
      await d.getByRole("button", { name: "Speichern" }).click();
      await expect(d).toBeHidden();
      s = "";
    } catch (e) { s = `${s}: ${fehlerText(e)}`; }
    const an = await bisServer((m) => (m.dienstarten || []).some((x) => x.name === NAME));
    if (an.ok) { await neuGeladen(page); await ansicht(page, "Verwaltung", "Dienstarten"); nachNeuladen = (await page.locator("main").getByText(NAME).count()) > 0; }
    probe({ bereich: "Dienstarten", route: "Verwaltung › Dienstarten › Dienstart anlegen → Neuladen", rolle: "leitung", viewport: "1440",
      erwartet: "Dienstart auf dem Server und nach Neuladen in der Liste", tatsaechlich: s || `Server ${an.ok ? "ja" : "nein"}, nach Neuladen ${nachNeuladen ? "ja" : "nein"}`,
      ok: !s && an.ok && nachNeuladen, bild: await bild(page, "B1-dienstart"), details: beo.nehmen() });
    s = "";
    try {
      const zeile = page.locator("main").locator("div").filter({ hasText: NAME }).filter({ has: page.getByRole("button", { name: "Löschen" }) }).last();
      await zeile.getByRole("button", { name: "Löschen" }).click();
      await ruhe(page);
    } catch (e) { s = fehlerText(e); }
    const weg = await bisServer((m) => !(m.dienstarten || []).some((x) => x.name === NAME));
    probe({ bereich: "Dienstarten", route: "Verwaltung › Dienstarten › Löschen", rolle: "leitung", viewport: "1440", erwartet: "Dienstart vom Server entfernt",
      tatsaechlich: s || (weg.ok ? "entfernt" : "noch vorhanden"), ok: !s && weg.ok, details: beo.nehmen() });
    await ctx.close();
  });

  test("B2 Betriebsmittel ausgeben, zurücknehmen, entfernen (T6)", async ({ browser }) => {
    const NAME = `LIVEPRUEF-Mittel-${LAUF}`;
    const { ctx, page, beo } = await leitungSeite(browser);
    const person = ma(await mandant());
    let s = "";
    try {
      s = "Anlegen";
      await ansicht(page, "Team", "Betriebsmittel");
      await page.getByRole("button", { name: "Betriebsmittel anlegen" }).click();
      const d = page.getByRole("dialog", { name: "Betriebsmittel anlegen" });
      await d.getByRole("combobox", { name: "Art" }).selectOption({ label: "Gerät" });
      await d.getByRole("textbox", { name: "Kennung" }).fill(`LP-${LAUF}`);
      await d.getByRole("textbox", { name: "Bezeichnung" }).fill(NAME);
      const wahl = d.getByRole("combobox", { name: "Ausgegeben an" });
      const opt = await wahl.locator("option", { hasText: person.nachname }).first().getAttribute("value");
      await wahl.selectOption(opt);
      await d.getByRole("button", { name: "Anlegen" }).click();
      await expect(d).toBeHidden();
      s = "";
    } catch (e) { s = `${s}: ${fehlerText(e)}`; }
    const eintrag = (m) => (m.betriebsmittel || []).find((x) => x.name === NAME);
    const aus = await bisServer((m) => { const e = eintrag(m); return !!e && JSON.stringify(e).includes(person.id); });
    const sichtbar = text(await page.locator("main").innerText()).includes(NAME);
    probe({ bereich: "Betriebsmittel", route: "Team › Betriebsmittel › anlegen, an die Beschäftigte ausgegeben", rolle: "leitung", viewport: "1440",
      erwartet: "Betriebsmittel auf dem Server mit Person, in der Ausgabeliste", tatsaechlich: s || `Server mit Person ${aus.ok ? "ja" : "nein"}, sichtbar ${sichtbar ? "ja" : "nein"}`,
      ok: !s && aus.ok && sichtbar, bild: await bild(page, "B2-betriebsmittel"), details: beo.nehmen() });
    s = "";
    try {
      const zeile = page.locator("main").locator("div").filter({ hasText: NAME }).filter({ has: page.getByRole("button", { name: "Entfernen" }) }).last();
      s = "Zurück in den Bestand";
      await zeile.getByRole("combobox").selectOption({ label: "— im Bestand —" });
      await ruhe(page);
      const zurueck = await bisServer((m) => { const e = eintrag(m); return !!e && !JSON.stringify(e).includes(person.id); });
      if (!zurueck.ok) throw new Error("Server führt die Person noch");
      s = "Entfernen";
      await zeile.getByRole("button", { name: "Entfernen" }).click();
      await ruhe(page);
      s = "";
    } catch (e) { s = `${s}: ${fehlerText(e)}`; }
    const weg = await bisServer((m) => !eintrag(m));
    probe({ bereich: "Betriebsmittel", route: "Team › Betriebsmittel › zurück in den Bestand, Entfernen", rolle: "leitung", viewport: "1440",
      erwartet: "erst ohne Person, dann vom Server entfernt", tatsaechlich: s || (weg.ok ? "zurückgenommen und entfernt" : "noch vorhanden"), ok: !s && weg.ok, details: beo.nehmen() });
    await ctx.close();
  });

  test("B3 Sondereinsatz anlegen, Rücknahme (P10)", async ({ browser }) => {
    const NAME = `LIVEPRUEF-Einsatz-${LAUF}`;
    const TAG = tagPlus(heuteIso(), 3);
    const { ctx, page, beo } = await leitungSeite(browser);
    let s = "";
    try {
      await ansicht(page, "Planen", "Sondereinsätze");
      await page.getByRole("button", { name: "Einsatz anlegen" }).first().click();
      const d = page.getByRole("dialog", { name: "Sondereinsatz anlegen" });
      await d.getByRole("textbox", { name: "Bezeichnung" }).fill(NAME);
      await d.getByRole("textbox", { name: "Datum" }).fill(TAG);
      await d.getByRole("textbox", { name: "Kostenstelle" }).fill("LIVEPRUEF");
      await d.getByRole("button", { name: "Anlegen" }).click();
      await expect(d).toBeHidden();
    } catch (e) { s = fehlerText(e); }
    const an = await bisServer((m) => (m.sondereinsaetze || []).some((x) => x.bezeichnung === NAME));
    const sichtbar = text(await page.locator("main").innerText()).includes(NAME);
    const loeschKnopf = await page.locator("main").getByRole("button", { name: /Löschen|Entfernen|Absagen/ }).count();
    probe({ bereich: "Sondereinsätze", route: "Planen › Sondereinsätze › Einsatz anlegen", rolle: "leitung", viewport: "1440",
      erwartet: "Einsatz auf dem Server und in der Liste", tatsaechlich: s || `Server ${an.ok ? "ja" : "nein"}, Liste ${sichtbar ? "ja" : "nein"}`,
      ok: !s && an.ok && sichtbar, bild: await bild(page, "B3-sondereinsatz"), details: beo.nehmen() });
    probe({ bereich: "Sondereinsätze", route: "Planen › Sondereinsätze › Einsatz löschen", rolle: "leitung", viewport: "1440",
      erwartet: "Einsatz lässt sich in der Oberfläche löschen oder absagen", tatsaechlich: loeschKnopf ? "Knopf vorhanden" : "kein Knopf zum Löschen/Absagen (Befund)", ok: loeschKnopf > 0 });
    const r = await zuruecksetzen((m) => { m.sondereinsaetze = (m.sondereinsaetze || []).filter((x) => x.bezeichnung !== NAME); });
    const weg = await bisServer((m) => !(m.sondereinsaetze || []).some((x) => x.bezeichnung === NAME), 5000);
    probe({ bereich: "Sondereinsätze", route: "PUT /api/bestand (Rücknahme des Prüfeinsatzes)", rolle: "leitung", erwartet: "200, Einsatz entfernt",
      tatsaechlich: `${r.status}, ${weg.ok ? "entfernt" : "noch vorhanden"}`, ok: r.status === 200 && weg.ok });
    await ctx.close();
  });

  test("B4 Qualifikation und Nachweis (T2, T3)", async ({ browser }) => {
    const vor = ma(await mandant());
    const VOR = { qualifikationen: [...(vor.qualifikationen || [])], qualNachweise: JSON.parse(JSON.stringify(vor.qualNachweise || [])) };
    const q = (await mandant()).qualifikationen.find((x) => x.name === "Erste Hilfe" && x.gueltigMonate) || (await mandant()).qualifikationen.find((x) => x.gueltigMonate && !x.nurStatus);
    test.skip(!q, "keine befristete Qualifikation im Prüfbetrieb");
    test.skip(VOR.qualifikationen.includes(q.id), "Qualifikation ist schon gesetzt – nichts verändern");
    const { ctx, page, beo } = await leitungSeite(browser);
    const akte = async () => {
      await ansicht(page, "Team", "Personal");
      await page.locator("main").getByRole("button").filter({ hasText: `${vor.nachname},` }).first().click();
      return page.getByRole("dialog").last();
    };
    let s = "";
    try {
      const d = await akte();
      await d.getByRole("button", { name: q.name, exact: true }).click();
      await ruhe(page);
      await d.getByRole("button", { name: "Fertig" }).click();
    } catch (e) { s = fehlerText(e); }
    const an = await bisServer((m) => (ma(m).qualifikationen || []).includes(q.id));
    probe({ bereich: "Qualifikationen", route: `Team › Personal › Akte › ${q.name} an`, rolle: "leitung", viewport: "1440", erwartet: "Qualifikation an der Person (Server)",
      tatsaechlich: s || (an.ok ? "gesetzt" : "nicht gesetzt"), ok: !s && an.ok, details: beo.nehmen() });
    s = "";
    let bald = "";
    try {
      await ansicht(page, "Team", "Nachweise");
      /* W155: Nachweise als Tabelle — die Zeile ist ein tr. */
      const zeile = page.locator("main tbody tr").filter({ hasText: vor.nachname }).filter({ hasText: q.name }).filter({ has: page.getByRole("button", { name: /^(Ansehen|Erneuern)$/ }) }).last();
      await zeile.getByRole("button", { name: /^(Ansehen|Erneuern)$/ }).click();
      const blatt = page.getByRole("dialog").last();
      await blatt.getByRole("button", { name: "In 30 Tagen" }).click();
      await blatt.getByRole("textbox", { name: "Nachweis" }).fill("LIVEPRUEF-Nachweis.pdf");
      await blatt.getByRole("button", { name: "Speichern" }).click();
      await ruhe(page);
      bald = text(await page.locator("main").getByRole("tab", { name: /^Bald/ }).innerText());
    } catch (e) { s = fehlerText(e); }
    const ziel = tagPlus(heuteIso(), 30);
    const nw = await bisServer((m) => (ma(m).qualNachweise || []).some((x) => x.qualId === q.id && x.ablauf === ziel));
    probe({ bereich: "Nachweise", route: `Team › Nachweise › ${q.name} › Ansehen › In 30 Tagen › Speichern`, rolle: "leitung", viewport: "1440",
      erwartet: `Nachweis mit Ablauf ${ziel} auf dem Server, Reiter „Bald“ zählt ihn`, tatsaechlich: s || `Server ${nw.ok ? "ja" : "nein"}; Reiter „${bald}“`,
      ok: !s && nw.ok && /Bald · [1-9]/.test(bald), bild: await bild(page, "B4-nachweise"), details: beo.nehmen() });
    s = "";
    try {
      const d = await akte();
      await d.getByRole("button", { name: q.name }).click();
      await ruhe(page);
      await d.getByRole("button", { name: "Fertig" }).click();
    } catch (e) { s = fehlerText(e); }
    const ab = await bisServer((m) => !(ma(m).qualifikationen || []).includes(q.id));
    const r = await zuruecksetzen((m) => { const p = ma(m); p.qualifikationen = VOR.qualifikationen; p.qualNachweise = VOR.qualNachweise; });
    const gleich = await bisServer((m) => JSON.stringify(ma(m).qualNachweise || []) === JSON.stringify(VOR.qualNachweise) && JSON.stringify(ma(m).qualifikationen || []) === JSON.stringify(VOR.qualifikationen), 5000);
    probe({ bereich: "Qualifikationen", route: `Akte › ${q.name} ab; Nachweis über PUT /api/bestand zurückgesetzt`, rolle: "leitung", viewport: "1440",
      erwartet: "Qualifikation in der Oberfläche entfernt, Person wieder im Vorstand", tatsaechlich: s || `Oberfläche ${ab.ok ? "entfernt" : "noch gesetzt"}; Rücksetzen ${r.status}, Vorstand ${gleich.ok ? "ja" : "nein"}`,
      ok: !s && ab.ok && r.status === 200 && gleich.ok, details: beo.nehmen() });
    await ctx.close();
  });

  test("B5 Einladung ausstellen und widerrufen (Z7)", async ({ browser }) => {
    const NACH = `LIVEPRUEF-Einladung-${LAUF}`;
    const { ctx, page, beo } = await leitungSeite(browser);
    let s = "", offen = false, status = "";
    try {
      s = "Person anlegen";
      await ansicht(page, "Team", "Personal");
      await page.getByRole("button", { name: "Person hinzufügen" }).first().click();
      const blatt = page.getByRole("dialog", { name: "Person hinzufügen" });
      await blatt.getByLabel("Vorname").fill("Ina");
      await blatt.getByLabel("Nachname").fill(NACH);
      await blatt.getByRole("button", { name: "Hinzufügen" }).click();
      await expect(blatt).toBeHidden();
      await page.waitForTimeout(1500);
      s = "Einladung ausstellen";
      const wahl = page.getByRole("combobox", { name: "Person für die Einladung" });
      await wahl.selectOption(await wahl.locator("option", { hasText: NACH }).first().getAttribute("value"));
      await page.getByRole("button", { name: "Einladung ausstellen" }).click();
      const best = page.getByLabel("Eigener Zugangscode");
      if (await best.waitFor({ timeout: 4000 }).then(() => true).catch(() => false)) {
        await best.fill(Z.A.codes.leitung);
        await page.getByRole("button", { name: "Einladung ausstellen" }).click();
      }
      const l = page.locator("code[data-link]").first();
      await l.waitFor({ timeout: 15000 });
      merkeGeheim((await l.innerText()).trim(), (await page.locator("code[data-einladung]").first().innerText()).trim());
      s = "Liste";
      /* Zeile der Einladungsliste (nicht die der Personalliste): die mit dem Knopf „Widerrufen“ */
      const zeilen = page.locator("main tr").filter({ hasText: NACH });
      const zeile = zeilen.filter({ has: page.getByRole("button", { name: "Widerrufen" }) }).first();
      await zeile.waitFor({ timeout: 15000 });
      offen = /offen/.test(await zeile.innerText());
      s = "Widerrufen";
      await zeile.getByRole("button", { name: "Widerrufen" }).click();
      await expect(zeilen.filter({ has: page.getByRole("button", { name: "Widerrufen" }) })).toHaveCount(0, { timeout: 15000 });
      status = text(await zeilen.last().innerText()).replace(NACH, "").slice(0, 80);
      s = "";
    } catch (e) { s = `${s}: ${fehlerText(e)}`; }
    /* kein Bild vor dem Widerruf (Link sichtbar) */
    probe({ bereich: "Zugang", route: "Team › Personal › Einladung ausstellen → Liste → Widerrufen", rolle: "leitung", viewport: "1440",
      erwartet: "Einladung offen in der Liste, nach Widerruf ohne Knopf", tatsaechlich: s || `offen ${offen ? "ja" : "nein"}; danach „${status}“`,
      ok: !s && offen, bild: s ? undefined : await bild(page, "B5-einladung-widerrufen"), details: beo.nehmen() });
    await ctx.close();
  });

  test("B6 Kalenderdatei am Telefon (P20)", async ({ browser }) => {
    const { ctx, page, beo } = await neuerKontext(browser, TELEFON);
    await anmeldenUI(page, Z.A.codes.mitarbeiter);
    beo.nehmen();
    let s = "", inhalt = "", name = "";
    try {
      await page.locator(".m-tabs button", { hasText: "Mehr" }).first().click();
      await ruhe(page);
      const [dl] = await Promise.all([page.waitForEvent("download", { timeout: 15000 }), page.getByRole("button", { name: /Kalender abonnieren/ }).first().click()]);
      name = dl.suggestedFilename();
      const p = await dl.path();
      inhalt = p ? (await import("node:fs")).readFileSync(p, "utf8") : "";
    } catch (e) { s = fehlerText(e); }
    const ok = /^BEGIN:VCALENDAR/.test(inhalt) && /END:VCALENDAR\s*$/.test(inhalt);
    const termine = (inhalt.match(/BEGIN:VEVENT/g) || []).length;
    probe({ bereich: "Kalender", route: "Mehr › Kalender abonnieren", rolle: "mitarbeiter", viewport: "390", erwartet: ".ics nach RFC 5545 (VCALENDAR) für den laufenden Monat (Dienste als VEVENT)",
      tatsaechlich: s || `${name}, ${inhalt.length} Zeichen, ${termine} Termine`, ok: !s && ok, details: beo.nehmen() });
    await ctx.close();
  });
});
