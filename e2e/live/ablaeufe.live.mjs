/* ==========================================================================
   LIVE-ABLÄUFE MIT ZWEI ROLLEN (W9, 2026-12-03) — nur in Prüfbetrieb A aus der Zugangsdatei, KEIN Selbststart.
   Rahmen wie funktionen.live.mjs (e2e/live/live-umgebung.mjs, live-browser.mjs). Punkte der Liveprüfliste
   (docs/acc45/LIVEPRUEFLISTE.md), die W1 noch offen hatte:

   A1 Vorbereitung: Eintritt der Beschäftigten vor gestern, Einteilung gestern und heute (Frühdienst), Monate freigeben
   A2 Stempeln am Telefon mit emuliertem Standort (R7)
   A3 Stempelkorrektur: Feldfehler bei leerem Grund, Antrag, Ablehnung durch die Leitung (R8)
   A4 Selbstauskunft (Zeiten-Antrag für gestern ohne Stempel), Freigabe durch die Leitung (R9)
   A5 Auskunft nach Art. 15 für die Beschäftigte (B2); seit W31 nach der Regel von ablaeufe-3 K4 (Dritte nur in Mitteilungen
      an die Person und in ihren eigenen Anträgen, JSON nach Pfaden ausgewertet)
   A6 Monatsabschluss des Vormonats und Wiederöffnen (S4; S5 = derselbe Weg mit CENTRIC_ABSCHLUSS_SEGMENTWEISE)
   A7 Selbstplanung: Runde öffnen, Wunsch der Beschäftigten, Runde schließen (P9)
   A8 Sondereinsatz anlegen und wieder entfernen (P10); seit W31 über den Zeilenknopf mit Rückfrage wie ablaeufe-3 K2
   A9 Offene Schicht: Mindestbesetzung setzen, Lücke ausschreiben, Meldung der Beschäftigten, Zurückziehen (P11)
   A10 Kalender: „Kalender abonnieren“ am Telefon und Feed-Adresse aus den Einstellungen, Erneuern (P20)

   Lokal erprobt gegen server.mjs (CENTRIC_LIVE_BASIS=http://127.0.0.1:<port>, CENTRIC_LIVE_BESTAETIGT=127.0.0.1), mit den
   Schaltern der Produktion laut docs/CENTRIC-STAND.md. Auf Prüfbetrieb A unverändert übertragbar (W1). Alles, was entsteht,
   trägt „LIVEPRUEF-<Lauf>“; zurückgenommen wird über die Oberfläche, soweit sie es anbietet (sonst Befund).
   Nichts Destruktives: kein Lohnexport, kein Löschlauf, keine Mail (Platzhalterpersonen ohne Adresse).
   Bei jeder Abweichung legt die Datei einen ARIA-Schnappschuss nach <AUSGABE>/aria/ (für die Wiederholung von Hand).
   ========================================================================== */
import { test, expect } from "@playwright/test";
import { mkdirSync, writeFileSync, readFileSync } from "node:fs";
import path from "node:path";
import { VIEWPORTS, BASIS, AUSGABE, api, token, warte, maskieren, heuteIso, tagPlus, zugaengeLesen, betriebGeprueft, bildPfad } from "./live-umgebung.mjs";
import { probe, probenRahmen, ruhe, tourZu, text, anmeldenUI, neuGeladen, neuerKontext } from "./live-browser.mjs";

const Z = zugaengeLesen();
const LAUF = (Date.parse(process.env.CENTRIC_LIVE_LAUFSTART || "") || Date.now()).toString(36).slice(-5);
const KENNUNG = `LIVEPRUEF-${LAUF}`;
const TELEFON = VIEWPORTS[1];
const BREIT = VIEWPORTS[0];
probenRahmen();

const H = heuteIso();
const GESTERN = tagPlus(H, -1);
const ym = (iso) => iso.slice(0, 7);
const kurz = (iso) => `${iso.slice(8, 10)}.${iso.slice(5, 7)}.`;
const vormonat = () => { const [y, m] = H.split("-").map(Number); return new Date(Date.UTC(y, m - 2, 1)).toISOString().slice(0, 7); };
const naechsterMonat = (n = 1) => { const [y, m] = H.split("-").map(Number); return new Date(Date.UTC(y, m - 1 + n, 1)).toISOString().slice(0, 7); };
const MONATE = ["Januar", "Februar", "März", "April", "Mai", "Juni", "Juli", "August", "September", "Oktober", "November", "Dezember"];
/** „hh:mm“ in Berlin, n Minuten vor jetzt (nicht vor 00:02). */
const zeitVorJetzt = (n) => { const t = new Date(Date.now() - n * 60000).toLocaleTimeString("de-DE", { timeZone: "Europe/Berlin", hour: "2-digit", minute: "2-digit" }); return t < "00:02" ? "00:02" : t; };
const fehlerText = (e) => maskieren(String(e && e.message).split("\n")[0]).slice(0, 180);

/* ------------------------------- Hilfen ---------------------------------- */
const tok = {};
async function als(rolle) { if (!tok[rolle]) tok[rolle] = await token(Z.A.codes[rolle]); return tok[rolle]; }
async function mandant(rolle = "leitung") { const g = await api("/api/bestand", { token: await als(rolle) }); return g.bestand.mandanten[0]; }
async function beschaeftigte() {
  const m = await mandant();
  return m.personen.find((p) => p.rolle === "mitarbeiter" && p.imSchichtdienst !== false && /bitte umbenennen/.test(p.nachname || ""))
    || m.personen.find((p) => p.rolle === "mitarbeiter" && p.imSchichtdienst !== false);
}
async function abwarten(fn, ziel, ms = 20000) { const bis = Date.now() + ms; let v; do { v = await fn(); if (ziel(v)) return v; await warte(800); } while (Date.now() < bis); return v; }
async function bild(page, name) { const p = bildPfad(`W9-${name}`); await page.screenshot({ path: p, fullPage: false }).catch(() => {}); return p; }
/** ARIA-Schnappschuss der Seite (geschwärzt) für die Wiederholung von Hand. */
async function schnapp(page, name) {
  const ordner = path.join(AUSGABE(), "aria");
  mkdirSync(ordner, { recursive: true, mode: 0o700 });
  const s = await page.locator("body").ariaSnapshot().catch((e) => `(kein Schnappschuss: ${e.message})`);
  writeFileSync(path.join(ordner, `W9-${name}.txt`), maskieren(s), { mode: 0o600 });
}
/** probe() mit Schnappschuss bei einer Abweichung. */
async function pruefe(page, name, b) { if (!b.ok && page) await schnapp(page, name); return probe(b); }

async function ansicht(page, bereich, name) {
  await page.locator(".bereiche .bpille", { hasText: bereich }).first().click();
  await page.waitForTimeout(200);
  await page.locator(".unterleiste .utab").filter({ hasText: new RegExp(`^${name}(\\s*\\d+)?$`) }).first().click();
  await ruhe(page);
  await tourZu(page);
}
async function zuMonat(page, iso, wo = page.locator("main").first()) {
  const [zy, zm] = iso.split("-").map(Number);
  for (let i = 0; i < 24; i++) {
    const g = text(await wo.innerText()).match(new RegExp(`(${MONATE.join("|")}) (\\d{4})`));
    if (!g) throw new Error("Monat der Ansicht nicht lesbar");
    const diff = (zy - Number(g[2])) * 12 + (zm - (MONATE.indexOf(g[1]) + 1));
    if (!diff) return;
    await wo.getByRole("button", { name: diff > 0 ? /^(Weiter|Monat vor)$/ : /^(Zurück|Monat zurück)$/ }).first().click();
    await page.waitForTimeout(300);
  }
  throw new Error("Monat nicht erreicht");
}
async function serverAbw(personId, iso, rolle) { const m = await mandant(rolle); return (m.abweichungen || {})[`${personId}|${iso}`]; }
async function dienstName(id) { const m = await mandant(); const d = (m.dienstarten || []).find((x) => x.id === id); return d ? d.name : id; }
/** Zelle im Personaleinsatz so oft klicken (höchstens drei Mal), bis das Ziel steht (wie funktionen.live.mjs). */
async function einsatzSetzen(page, person, iso, kuerzel, ziel) {
  await ansicht(page, "Planen", "Personaleinsatz");
  await zuMonat(page, iso);
  if (kuerzel) await page.getByRole("button", { name: kuerzel, exact: true }).click();
  const zelle = page.locator(`[role="button"][aria-label*="${person.nachname}"][aria-label*="am ${kurz(iso)}:"]`).first();
  for (let i = 0; i < 3; i++) {
    const l = await zelle.getAttribute("aria-label");
    if (l.endsWith(`: ${ziel}`)) return l;
    await zelle.click();
    await page.waitForTimeout(400);
  }
  return zelle.getAttribute("aria-label");
}
async function freigeben(page, iso) {
  await ansicht(page, "Planen", "Monatsplan");
  await zuMonat(page, iso);
  await page.getByRole("button", { name: /^(Plan freigeben|Erneut freigeben)$/ }).first().click();
  await expect(page.getByText(/Freigegeben · Stand \d+/).first()).toBeVisible({ timeout: 20000 });
}
const reiter = (page, n) => page.locator(".m-tabs button", { hasText: n }).first().click().then(() => ruhe(page));
async function leitungSeite(browser, vp = BREIT) {
  const k = await neuerKontext(browser, vp);
  await anmeldenUI(k.page, Z.A.codes.leitung);
  k.beo.nehmen();
  return k;
}
async function mitarbeiterSeite(browser) {
  const k = await neuerKontext(browser, TELEFON);
  /* R7: Standort emuliert (Frankfurt, synthetisch); die Prüfung des Standorts richtet sich nach der Betriebseinstellung. */
  await k.ctx.grantPermissions(["geolocation"], { origin: BASIS });
  await k.ctx.setGeolocation({ latitude: 50.1109, longitude: 8.6821, accuracy: 20 });
  await anmeldenUI(k.page, Z.A.codes.mitarbeiter);
  k.beo.nehmen();
  return k;
}
/** Die Karte (nächster Vorfahr mit Knöpfen) zu einer Überschrift oder Rubrik. */
const karteVon = (page, titel) => page.locator("main").getByText(titel, { exact: true }).first().locator("xpath=ancestor::div[.//button][1]");
/** Statuszeile (Meldung nach einer Aktion), leer wenn keine. */
const meldung = async (page) => text(await page.locator('[role="status"]').allInnerTexts().then((l) => l.join(" ")).catch(() => ""));
/** Abrechnungsdaten des Monats (folgt dem Monat des Monatsplans), Reiter Stempel. */
async function stempelReiter(page, iso) {
  await ansicht(page, "Planen", "Monatsplan");
  await zuMonat(page, iso);
  await ansicht(page, "Prüfung", "Abrechnungsdaten");
  const r = page.getByRole("tab", { name: /Stempel/ }).or(page.getByRole("button", { name: /^Stempel/ })).first();
  if (await r.count()) { await r.click(); await ruhe(page); }
}

test.describe("Live-Abläufe mit zwei Rollen im Prüfbetrieb A (W9)", () => {
  test.beforeAll(async () => {
    test.skip(!Z.A || !Z.A.codes.leitung || !Z.A.codes.mitarbeiter, "Prüfbetrieb A mit Leitungs- und Beschäftigtencode fehlt");
    const m = await mandant();
    expect(betriebGeprueft({ mandanten: [m] }), "Schreibschutz: nur Prüfbetriebe").toBe(true);
  });

  test("A1 Vorbereitung: Eintritt, Einteilungen gestern und heute, Freigabe", async ({ browser }) => {
    const ma = await beschaeftigte();
    const { ctx, page, beo } = await leitungSeite(browser);
    const frueh = await dienstName("F");
    /* Eintritt vor gestern, sonst gibt es keinen vergangenen Diensttag (Platzhalter treten am Starttag ein). */
    if (!ma.eintritt || ma.eintritt > tagPlus(H, -7)) {
      let f = "";
      try {
        await ansicht(page, "Team", "Personal");
        await page.getByRole("button", { name: new RegExp(`^${ma.nachname.replace(/[()]/g, "\\$&")},`) }).first().click();
        await ruhe(page);
        const feld = page.getByLabel("Eintrittsdatum");
        await feld.fill(tagPlus(H, -14));
        await feld.locator("xpath=ancestor::div[1]/following-sibling::button[1]").or(page.getByRole("button", { name: "Übernehmen" }).first()).first().click();
        await ruhe(page);
        await schnapp(page, "A1-personalakte");
      } catch (e) { f = fehlerText(e); }
      /* Die Personalakte liegt als Blatt über der Ansicht: schließen. */
      await page.keyboard.press("Escape").catch(() => {});
      const zu = page.getByRole("button", { name: /^(Fertig|Schließen)$/ }).first();
      if (await zu.isVisible().catch(() => false)) await zu.click().catch(() => {});
      await ruhe(page);
      const nach = await abwarten(async () => (await mandant()).personen.find((p) => p.id === ma.id).eintritt, (v) => v === tagPlus(H, -14));
      await pruefe(page, "A1-eintritt", { bereich: "Personal", route: "Team › Personal › Person › Eintrittsdatum", rolle: "leitung", viewport: "1440",
        erwartet: `Eintritt ${tagPlus(H, -14)} gespeichert`, tatsaechlich: f || `Server: ${nach}`, ok: !f && nach === tagPlus(H, -14), details: beo.nehmen() });
    }
    for (const d of [GESTERN, H]) {
      let s = "";
      try { s = await einsatzSetzen(page, ma, d, "F", frueh); } catch (e) { s = fehlerText(e); }
      const srv = await abwarten(() => serverAbw(ma.id, d), (v) => v === "F");
      await pruefe(page, `A1-einsatz-${d}`, { bereich: "Plan", route: `Personaleinsatz › ${kurz(d)} → F`, rolle: "leitung", viewport: "1440",
        erwartet: "Server abweichung = F", tatsaechlich: `Zelle „${maskieren(s).slice(-40)}“, Server ${JSON.stringify(srv)}`, ok: srv === "F", details: beo.nehmen() });
    }
    for (const mon of [...new Set([ym(GESTERN), ym(H)])]) {
      let f = "";
      try { await freigeben(page, `${mon}-01`); } catch (e) { f = fehlerText(e); }
      const st = await abwarten(async () => ((await mandant()).freigaben || {})[mon], (v) => !!v);
      await pruefe(page, `A1-freigabe-${mon}`, { bereich: "Planfreigabe", route: `Monatsplan ${mon} › Plan freigeben`, rolle: "leitung", viewport: "1440",
        erwartet: "Monat freigegeben", tatsaechlich: f || (st ? "freigegeben" : "fehlt"), ok: !f && !!st, details: beo.nehmen() });
    }
    await ctx.close();
  });

  test("A2 Stempeln am Telefon mit Standort (R7)", async ({ browser }) => {
    const ma = await beschaeftigte();
    const k = await mitarbeiterSeite(browser);
    const { page } = k;
    let f = "";
    const dienst = page.locator('section[aria-label="Dein Dienst heute"]');
    try {
      await reiter(page, "Heute");
      await dienst.waitFor({ timeout: 15000 });
      await dienst.getByRole("button", { name: "Einstempeln" }).click();
      await expect(dienst.getByText(/Eingestempelt \d\d:\d\d/)).toBeVisible({ timeout: 20000 });
    } catch (e) { f = fehlerText(e); }
    const st1 = await abwarten(async () => (await mandant("mitarbeiter")).einstempeln?.[`${ma.id}|${H}`], (v) => !!(v && v.start));
    await pruefe(page, "A2-einstempeln", { bereich: "Zeiterfassung", route: "Heute › Einstempeln", rolle: "mitarbeiter", viewport: "390",
      erwartet: "„Eingestempelt hh:mm“, Server einstempeln[Person|heute].start gesetzt",
      tatsaechlich: f || `Server: start ${st1 && st1.start}, Ort ${st1 && st1.ortStart ? "ja" : "nein"}, Markierungen ${JSON.stringify((st1 && st1.markierungen) || [])}`,
      ok: !f && !!(st1 && st1.start), bild: await bild(page, "A2-eingestempelt-390"), details: k.beo.nehmen() });
    await warte(1500);
    f = "";
    try {
      await dienst.getByRole("button", { name: /^(Ausstempeln|Ende trotzdem erfassen)$/ }).click();
      await expect(dienst.getByText("Dienst erfasst")).toBeVisible({ timeout: 20000 });
    } catch (e) { f = fehlerText(e); }
    const st2 = await abwarten(async () => (await mandant("mitarbeiter")).einstempeln?.[`${ma.id}|${H}`], (v) => !!(v && v.ende));
    await pruefe(page, "A2-ausstempeln", { bereich: "Zeiterfassung", route: "Heute › Ausstempeln", rolle: "mitarbeiter", viewport: "390",
      erwartet: "„Dienst erfasst“, Server einstempeln[Person|heute].ende gesetzt",
      tatsaechlich: f || `Server: ${st2 && st2.start}–${st2 && st2.ende}, Markierungen ${JSON.stringify((st2 && st2.markierungen) || [])}`,
      ok: !f && !!(st2 && st2.ende), bild: await bild(page, "A2-ausgestempelt-390"), details: k.beo.nehmen() });
    await k.ctx.close();
  });

  test("A3 Stempelkorrektur: Feldfehler, Antrag, Ablehnung (R8)", async ({ browser }) => {
    const ma = await beschaeftigte();
    const k = await mitarbeiterSeite(browser);
    const { page } = k;
    await reiter(page, "Heute");
    const karte = karteVon(page, "Meine Stempel · Korrektur beantragen");
    let f = "", alarm = "", invalid = null;
    try {
      await karte.getByRole("button", { name: "Korrektur beantragen" }).first().click();
      /* Der Server nimmt nur vergangene Zeiten an („Das Ende liegt in der Zukunft …“): Ende = jetzt − 2 min (Berlin). */
      await karte.getByLabel("Beginn").fill(zeitVorJetzt(2) > "06:10" ? "06:00" : "00:01");
      await karte.getByLabel("Ende").fill(zeitVorJetzt(2));
      await karte.getByRole("button", { name: "Antrag stellen" }).click();
      alarm = text(await karte.getByRole("alert").first().innerText({ timeout: 5000 }));
      invalid = await karte.getByLabel("Grund").getAttribute("aria-invalid");
    } catch (e) { f = fehlerText(e); }
    await pruefe(page, "A3-feldfehler", { bereich: "Korrektur", route: "Heute › Meine Stempel › Korrektur beantragen (Grund leer)", rolle: "mitarbeiter", viewport: "390",
      erwartet: "Fehler am Feld Grund (role=alert, aria-invalid), nichts gesendet", tatsaechlich: f || `Meldung „${alarm}“, aria-invalid=${invalid}`,
      ok: !f && /Grund/.test(alarm) && invalid === "true", bild: await bild(page, "A3-feldfehler-390"), details: k.beo.nehmen() });
    f = "";
    try {
      await karte.getByLabel("Grund").fill(`${KENNUNG} Korrekturprobe`);
      await karte.getByRole("button", { name: "Antrag stellen" }).click();
      await expect(karte.getByText("Antrag offen")).toBeVisible({ timeout: 20000 });
    } catch (e) { f = fehlerText(e); }
    const antraege = async (rolle) => (((await mandant(rolle)).einstempeln || {})[`${ma.id}|${H}`] || {}).antraege || [];
    const a1 = await abwarten(() => antraege("mitarbeiter"), (l) => l.some((x) => x.status === "offen"));
    await pruefe(page, "A3-antrag", { bereich: "Korrektur", route: "Korrektur beantragen › Antrag stellen", rolle: "mitarbeiter", viewport: "390",
      erwartet: "Antrag offen (Oberfläche und Server)", tatsaechlich: f || `Server: ${JSON.stringify(a1.map((x) => x.status))}`,
      ok: !f && a1.some((x) => x.status === "offen"), details: k.beo.nehmen() });
    /* Leitung lehnt ab */
    const l = await leitungSeite(browser);
    f = "";
    try {
      await stempelReiter(l.page, H);
      const zeile = l.page.locator("div").filter({ hasText: KENNUNG }).filter({ has: l.page.getByRole("button", { name: "Ablehnen" }) }).last();
      await zeile.getByRole("button", { name: "Ablehnen" }).click();
      await l.page.getByPlaceholder(/Begründung|Grund/).last().fill(`${KENNUNG} abgelehnt (Probe)`);
      await l.page.getByRole("button", { name: "Ablehnung speichern" }).click();
    } catch (e) { f = fehlerText(e); }
    const a2 = await abwarten(() => antraege("leitung"), (x) => x.some((y) => y.status === "abgelehnt"));
    await pruefe(l.page, "A3-ablehnung", { bereich: "Korrektur", route: "Prüfung › Abrechnungsdaten › Stempel › Korrekturanträge › Ablehnen", rolle: "leitung", viewport: "1440",
      erwartet: "Antrag sichtbar, abgelehnt (Server)", tatsaechlich: f || `Server: ${JSON.stringify(a2.map((x) => x.status))}`,
      ok: !f && a2.some((x) => x.status === "abgelehnt"), bild: await bild(l.page, "A3-ablehnung-1440"), details: l.beo.nehmen() });
    await l.ctx.close();
    /* Beschäftigte sehen die Ablehnung mit Begründung */
    await neuGeladen(page);
    await reiter(page, "Heute");
    const sicht = text(await page.locator("main").innerText());
    await pruefe(page, "A3-ma-sieht", { bereich: "Korrektur", route: "Heute › Meine Stempel (nach der Ablehnung)", rolle: "mitarbeiter", viewport: "390",
      erwartet: "„Antrag abgelehnt“ mit Begründung", tatsaechlich: /Antrag abgelehnt/.test(sicht) && sicht.includes(`${KENNUNG} abgelehnt`) ? "sichtbar" : `nicht sichtbar (${sicht.slice(0, 160)})`,
      ok: /Antrag abgelehnt/.test(sicht) && sicht.includes(`${KENNUNG} abgelehnt`), details: k.beo.nehmen() });
    await k.ctx.close();
  });

  test("A4 Selbstauskunft für gestern, Freigabe durch die Leitung (R9)", async ({ browser }) => {
    const ma = await beschaeftigte();
    const k = await mitarbeiterSeite(browser);
    const { page } = k;
    let f = "";
    const antrag = async (rolle) => (((await mandant(rolle)).erfassung || {})[`${ma.id}|${GESTERN}`] || {}).selbstauskunft;
    const a0 = await antrag("mitarbeiter");
    if (a0 && a0.status === "offen") f = "";   // offener Antrag aus einem abgebrochenen Lauf: weiter mit der Freigabe
    else try {
      await reiter(page, "Plan");
      const karte = page.getByText(/^\d+ Zeiten bestätigen$/).first();
      await karte.click();
      await ruhe(page);
      await schnapp(page, "A4-zeiten-offen");
      await page.getByRole("button", { name: "Wie geplant" }).first().click();
    } catch (e) { f = fehlerText(e); }
    const a1 = await abwarten(() => antrag("mitarbeiter"), (v) => !!v);
    await pruefe(page, "A4-antrag", { bereich: "Selbstauskunft", route: "Mein Plan › Zeiten bestätigen › Wie geplant (gestern)", rolle: "mitarbeiter", viewport: "390",
      erwartet: "Selbstauskunft offen (Server erfassung[Person|gestern].selbstauskunft)", tatsaechlich: f || `Server: ${a1 ? a1.status : "keine"}`,
      ok: !f && !!a1 && a1.status === "offen", bild: await bild(page, "A4-antrag-390"), details: k.beo.nehmen() });
    const l = await leitungSeite(browser);
    f = "";
    try {
      await stempelReiter(l.page, GESTERN);
      const karte = karteVon(l.page, "Selbstauskünfte zur Freigabe");
      await karte.getByRole("button", { name: "Freigeben" }).first().click();
    } catch (e) { f = fehlerText(e); }
    const a2 = await abwarten(() => antrag("leitung"), (v) => v && v.status === "genehmigt");
    await pruefe(l.page, "A4-freigabe", { bereich: "Selbstauskunft", route: "Prüfung › Abrechnungsdaten › Stempel › Selbstauskünfte zur Freigabe › Freigeben", rolle: "leitung", viewport: "1440",
      erwartet: "freigegeben (Server status genehmigt)", tatsaechlich: f || `Server: ${a2 ? a2.status : "keine"}; Meldung „${await meldung(l.page)}“`,
      ok: !f && !!a2 && a2.status === "genehmigt", bild: await bild(l.page, "A4-freigabe-1440"), details: l.beo.nehmen() });
    await l.ctx.close();
    await neuGeladen(page);
    await reiter(page, "Plan");
    const sicht = text(await page.locator("main").innerText());
    await pruefe(page, "A4-ma-sieht", { bereich: "Selbstauskunft", route: "Mein Plan › Meine Zeiten-Anträge", rolle: "mitarbeiter", viewport: "390",
      erwartet: "Antrag „freigegeben“", tatsaechlich: /Meine Zeiten-Anträge/.test(sicht) && /freigegeben/.test(sicht) ? "freigegeben sichtbar" : `nicht sichtbar (${sicht.slice(0, 160)})`,
      ok: /Meine Zeiten-Anträge/.test(sicht) && /freigegeben/.test(sicht), details: k.beo.nehmen() });
    await k.ctx.close();
  });

  test("A5 Auskunft nach Art. 15 für die Beschäftigte (B2)", async ({ browser }) => {
    const ma = await beschaeftigte();
    const m = await mandant();
    const andere = m.personen.filter((p) => p.id !== ma.id && p.rolle !== "leitung");
    const { ctx, page, beo } = await leitungSeite(browser);
    let f = "", inhalt = "", datei = "", json = null;
    try {
      await ansicht(page, "Verwaltung", "Datenschutz");
      const auswahl = page.getByRole("combobox", { name: "Person für die Datenauskunft" });
      const opt = (await auswahl.locator("option").allInnerTexts()).find((o) => o.includes(ma.nachname));
      await auswahl.selectOption({ label: opt });
      const [dl] = await Promise.all([page.waitForEvent("download", { timeout: 30000 }), page.getByRole("button", { name: "Auskunft erzeugen" }).click()]);
      datei = dl.suggestedFilename();
      inhalt = readFileSync(await dl.path(), "utf8");
      json = JSON.parse(inhalt);
    } catch (e) { f = fehlerText(e); }
    /* Regel wie ablaeufe-3.live.mjs K4 (W31): Dritte (Name oder Kennung) nur in Mitteilungen AN die Person und in ihren
       eigenen Anträgen (.mitteilungen[i] / .antraege[i] mit personId der Person); jede andere Fundstelle ist ein Befund.
       Nicht lockerer als K4: die Datei muss JSON sein, sonst gibt es keine Pfade und die Probe schlägt an. */
    const funde = [];
    const lauf = (v, pfad) => {
      if (typeof v === "string") { for (const p of andere) if (v.includes(p.nachname) || v === p.id) funde.push({ pfad, rolle: p.rolle }); return; }
      if (Array.isArray(v)) v.forEach((x, i) => lauf(x, `${pfad}[${i}]`));
      else if (v && typeof v === "object") for (const [k, x] of Object.entries(v)) lauf(x, `${pfad}.${k}`);
    };
    if (json) lauf(json, "");
    const erlaubt = (pfad) => {
      const g = pfad.match(/^\.(mitteilungen|antraege)\[(\d+)\]/);
      if (!g) return false;
      const e = json[g[1]][Number(g[2])];
      return !!e && e.personId === ma.id;
    };
    const fremd = funde.filter((x) => !erlaubt(x.pfad));
    const leitungGenannt = m.personen.filter((p) => p.rolle === "leitung").some((p) => inhalt.includes(p.nachname));
    await pruefe(page, "A5-auskunft", { bereich: "Datenschutz", route: "Verwaltung › Datenschutz › Datenauskunft nach Artikel 15", rolle: "leitung", viewport: "1440",
      erwartet: "JSON mit Daten der Person (Name, Stempel von heute); andere Beschäftigte nur in Mitteilungen an sie und in ihren eigenen Anträgen",
      tatsaechlich: f || `Datei ${datei}, ${inhalt.length} Zeichen, Person genannt: ${inhalt.includes(ma.nachname) ? "ja" : "nein"}, Stempel ${H}: ${inhalt.includes(H) ? "ja" : "nein"}, Fundstellen Dritter: ${funde.map((x) => `${x.pfad.replace(/\[\d+\]/g, "[]")} (${x.rolle})`).join(", ") || "keine"}, davon unzulässig: ${fremd.length}, Leitung als Handelnde: ${leitungGenannt ? "ja" : "nein"}`,
      ok: !f && !!json && inhalt.includes(ma.nachname) && inhalt.includes(H) && fremd.length === 0, bild: await bild(page, "A5-datenschutz-1440"), details: beo.nehmen() });
    await ctx.close();
  });

  test("A6 Monatsabschluss des Vormonats und Wiederöffnen (S4/S5)", async ({ browser }) => {
    const mon = vormonat();
    const vorher = ((await mandant()).monatsabschluss || {})[mon];
    test.skip(!!(vorher && vorher.lohnexport), `Vormonat ${mon} hat einen bestätigten Lohnexport — nicht anfassen`);
    const { ctx, page, beo } = await leitungSeite(browser);
    const anfragen = [];
    page.on("request", (r) => { const u = new URL(r.url()); if (r.method() !== "GET" && /monatsabschluss|abschluss/.test(u.pathname)) anfragen.push(`${r.method()} ${u.pathname}`); });
    let f = "";
    try {
      await stempelReiter(page, `${mon}-01`);
      if (!(vorher && vorher.abgeschlossen)) await page.getByRole("button", { name: "Monat abschließen" }).click();
      await expect(page.getByText(new RegExp(`${MONATE[Number(mon.slice(5)) - 1]} ${mon.slice(0, 4)} abgeschlossen`))).toBeVisible({ timeout: 30000 });
    } catch (e) { f = fehlerText(e); }
    const zu = await abwarten(async () => ((await mandant()).monatsabschluss || {})[mon], (v) => v && v.abgeschlossen === true);
    const zuMa = ((await mandant("mitarbeiter")).monatsabschluss || {})[mon];
    await pruefe(page, "A6-abschluss", { bereich: "Monatsabschluss", route: `Prüfung › Abrechnungsdaten (${mon}) › Stempel › Monat abschließen`, rolle: "leitung", viewport: "1440",
      erwartet: "Monat abgeschlossen (Oberfläche, Server), Sperre auch für Beschäftigte sichtbar",
      tatsaechlich: f || `Server: abgeschlossen=${zu && zu.abgeschlossen}; Sicht Beschäftigte: ${zuMa ? zuMa.abgeschlossen : "kein Eintrag"}; Anfragen: ${anfragen.join(", ")}`,
      ok: !f && !!(zu && zu.abgeschlossen), bild: await bild(page, "A6-abgeschlossen-1440"), details: beo.nehmen() });
    f = "";
    let knopfZu = null;
    try {
      await page.getByRole("button", { name: "Wiederöffnen" }).click();
      const grund = page.getByLabel("Grund für das Wiederöffnen");
      await grund.fill("kurz");
      knopfZu = await page.getByRole("button", { name: "Monat wiederöffnen" }).isDisabled();
      await grund.fill(`${KENNUNG} Probe Wiederöffnen`);
      await page.getByRole("button", { name: "Monat wiederöffnen" }).click();
    } catch (e) { f = fehlerText(e); }
    const offen = await abwarten(async () => ((await mandant()).monatsabschluss || {})[mon], (v) => v && v.abgeschlossen === false);
    await pruefe(page, "A6-wiederoeffnen", { bereich: "Monatsabschluss", route: `Abrechnungsdaten (${mon}) › Wiederöffnen mit Grund`, rolle: "leitung", viewport: "1440",
      erwartet: "Knopf bei Grund < 10 Zeichen gesperrt; danach Monat offen (Server abgeschlossen=false, Verlauf mit Grund)",
      tatsaechlich: f || `gesperrt bei kurzem Grund: ${knopfZu}; Server abgeschlossen=${offen && offen.abgeschlossen}; Verlauf ${(offen && offen.verlauf || []).length} Einträge; Anfragen: ${anfragen.join(", ")}`,
      ok: !f && knopfZu === true && !!offen && offen.abgeschlossen === false, bild: await bild(page, "A6-offen-1440"), details: beo.nehmen() });
    await ctx.close();
  });

  test("A7 Selbstplanung: Runde, Wunsch, Schließen (P9)", async ({ browser }) => {
    const mon = naechsterMonat(2);
    const { ctx, page, beo } = await leitungSeite(browser);
    let f = "";
    /* Die jüngste Runde dieses Monats (eine geschlossene Runde desselben Monats aus einem früheren Lauf zählt nicht). */
    const runde = async (rolle = "leitung") => { const m = await mandant(rolle); const l = Array.isArray(m.selbstplanung) ? m.selbstplanung.filter((r) => r.monat === mon) : []; return l.sort((a, b) => String(a.geoeffnet).localeCompare(String(b.geoeffnet))).at(-1) || null; };
    try {
      await ansicht(page, "Planen", "Selbstplanung");
      await page.getByRole("button", { name: /^(Runde öffnen|Erste Runde öffnen)$/ }).first().click();
      const dlg = page.getByRole("dialog", { name: "Selbstplanung öffnen" });
      await dlg.getByLabel("Für welchen Monat?").fill(mon);
      await dlg.getByRole("button", { name: "Runde öffnen" }).click();
      await ruhe(page);
    } catch (e) { f = fehlerText(e); }
    const r1 = await abwarten(() => runde(), (v) => !!v && v.status === "offen");
    await pruefe(page, "A7-runde", { bereich: "Selbstplanung", route: `Planen › Selbstplanung › Runde öffnen (${mon})`, rolle: "leitung", viewport: "1440",
      erwartet: "Runde offen (Server)", tatsaechlich: f || `Server: ${r1 ? JSON.stringify({ status: r1.status, bis: r1.bis }) : "keine Runde"}`,
      ok: !f && !!r1, bild: await bild(page, "A7-runde-1440"), details: beo.nehmen() });
    /* Beschäftigte trägt sich ein */
    const k = await mitarbeiterSeite(browser);
    f = "";
    try {
      await reiter(k.page, "Mehr");
      await k.page.getByRole("button", { name: /Selbstplanung/ }).first().click();
      await ruhe(k.page);
      await schnapp(k.page, "A7-ma-selbstplanung");
      await k.page.getByRole("dialog").getByRole("button", { name: /eintragen|Frühdienst|^F\b/i }).first().click();
      await ruhe(k.page);
    } catch (e) { f = fehlerText(e); }
    const maId = (await beschaeftigte()).id;
    const r2 = await abwarten(() => runde(), (v) => v && (v.eintraege || []).some((x) => x.personId === maId), 8000);
    await pruefe(k.page, "A7-wunsch", { bereich: "Selbstplanung", route: "Mehr › Selbstplanung › eintragen", rolle: "mitarbeiter", viewport: "390",
      erwartet: "Eintrag der Beschäftigten in der Runde", tatsaechlich: f || `Einträge der Beschäftigten: ${r2 ? (r2.eintraege || []).filter((x) => x.personId === maId).map((x) => `${x.datum} ${x.dienstId || x.dienst || ""}`).join(", ") : "keine"}`,
      ok: !f && !!r2 && (r2.eintraege || []).some((x) => x.personId === maId), bild: await bild(k.page, "A7-wunsch-390"), details: k.beo.nehmen() });
    await k.ctx.close();
    f = "";
    try {
      await neuGeladen(page);
      await ansicht(page, "Planen", "Selbstplanung");
      await schnapp(page, "A7-leitung-vor-schliessen");
      const sicht = text(await page.locator("main").innerText());
      const ma = await beschaeftigte();
      await pruefe(page, "A7-leitung-sieht", { bereich: "Selbstplanung", route: "Planen › Selbstplanung (nach dem Eintrag)", rolle: "leitung", viewport: "1440",
        erwartet: "Eintrag der Beschäftigten sichtbar (Name oder Zahl der Einträge)", tatsaechlich: sicht.slice(0, 220),
        ok: sicht.includes(ma.nachname) || /\b1 (Eintrag|Dienst|eingetragen)/.test(sicht) });
      await page.getByRole("button", { name: /Runde (schließen|beenden)|Schließen/ }).first().click();
      await ruhe(page);
    } catch (e) { f = fehlerText(e); }
    const r3 = await abwarten(() => runde(), (v) => v && v.status && v.status !== "offen", 8000);
    await pruefe(page, "A7-schliessen", { bereich: "Selbstplanung", route: "Planen › Selbstplanung › Runde schließen", rolle: "leitung", viewport: "1440",
      erwartet: "Runde geschlossen", tatsaechlich: f || `Server: ${r3 ? r3.status : "?"}`, ok: !f && !!r3 && r3.status !== "offen", bild: await bild(page, "A7-geschlossen-1440"), details: beo.nehmen() });
    await ctx.close();
  });

  test("A8 Sondereinsatz anlegen und entfernen (P10)", async ({ browser }) => {
    const { ctx, page, beo } = await leitungSeite(browser);
    const tag = tagPlus(H, 20);
    const zahl = async () => { const t = text(await page.locator("main").innerText()); const g = t.match(/Sondereinsätze (\d+) im Zeitraum/); return g ? Number(g[1]) : NaN; };
    let f = "", vorher = NaN, nachher = NaN;
    try {
      await ansicht(page, "Planen", "Sondereinsätze");
      vorher = await zahl();
      await page.getByRole("button", { name: /^(Einsatz anlegen|Ersten Einsatz anlegen)$/ }).first().click();
      const dlg = page.getByRole("dialog", { name: "Sondereinsatz anlegen" });
      await dlg.getByLabel("Bezeichnung").fill(KENNUNG);
      await dlg.getByLabel("Datum").fill(tag);
      await dlg.getByLabel("Kostenstelle").fill("LIVEPRUEF");
      await dlg.getByRole("button", { name: "Anlegen" }).click();
      await ruhe(page);
      nachher = await zahl();
    } catch (e) { f = fehlerText(e); }
    const srv = await abwarten(async () => JSON.stringify(await mandant()).includes(KENNUNG), (v) => v, 8000);
    await pruefe(page, "A8-anlegen", { bereich: "Sondereinsätze", route: "Planen › Sondereinsätze › Einsatz anlegen", rolle: "leitung", viewport: "1440",
      erwartet: "Kennzahl +1, Einsatz im Bestand", tatsaechlich: f || `Zahl ${vorher} → ${nachher}, Server: ${srv ? "vorhanden" : "fehlt"}`,
      ok: !f && nachher === vorher + 1 && srv, bild: await bild(page, "A8-angelegt-1440"), details: beo.nehmen() });
    /* Entfernen wie ablaeufe-3.live.mjs K2 (W31): seit Befund 7 steht der Knopf in der Zeile („Sondereinsatz „…“ am TT.MM.JJJJ
       löschen“) und fragt mit dem Dialog „Sondereinsatz löschen“ zurück; am geöffneten Einsatz gibt es keinen Löschknopf. */
    f = "";
    let weg = null, frage = "";
    try {
      await page.locator("main").first().getByRole("button", { name: `Sondereinsatz „${KENNUNG}“ am ${tag.slice(8)}.${tag.slice(5, 7)}.${tag.slice(0, 4)} löschen` }).click();
      const dlg = page.getByRole("dialog", { name: "Sondereinsatz löschen" });
      await dlg.waitFor({ timeout: 8000 });
      frage = text(await dlg.innerText()).slice(0, 120);
      await dlg.getByRole("button", { name: "Löschen", exact: true }).click();
      await ruhe(page);
      weg = await zahl();
    } catch (e) { f = fehlerText(e); }
    const srv2 = await abwarten(async () => ((await mandant()).sondereinsaetze || []).some((x) => x.bezeichnung === KENNUNG), (v) => !v, 10000);
    await pruefe(page, "A8-entfernen", { bereich: "Sondereinsätze", route: "Planen › Sondereinsätze › Löschen › Rückfrage „Sondereinsatz löschen“ › Löschen", rolle: "leitung", viewport: "1440",
      erwartet: "Rückfrage nennt den Einsatz; Kennzahl wieder −1, nicht mehr im Bestand", tatsaechlich: f || `Rückfrage „${frage}“; Zahl ${nachher} → ${weg}; Server: ${srv2 ? "noch da" : "entfernt"}`,
      ok: !f && frage.includes(KENNUNG) && weg === vorher && !srv2, bild: await bild(page, "A8-entfernen-1440"), details: beo.nehmen() });
    await ctx.close();
  });

  test("A9 Offene Schicht: Lücke ausschreiben, Meldung, Zurückziehen (P11)", async ({ browser }) => {
    const ma = await beschaeftigte();
    const tag = tagPlus(H, 3);
    const { ctx, page, beo } = await leitungSeite(browser);
    const mindestF = async () => ((await mandant()).dienstarten.find((d) => d.id === "F") || {}).mindest;
    const alt = await mindestF();
    /* Ohne Mindestbesetzung gibt es keine Lücke: Frühdienst Mo–Do/Fr/Sa/So auf 1 (danach zurück). */
    const mindestSetzen = async (wert) => {
      await ansicht(page, "Verwaltung", "Dienstarten");
      const zeile = page.locator("main div").filter({ hasText: /^F\s*Frühdienst|Frühdienst 06:00/ }).filter({ has: page.getByRole("button", { name: "Bearbeiten" }) }).last();
      await zeile.getByRole("button", { name: "Bearbeiten" }).first().click();
      await ruhe(page);
      await schnapp(page, "A9-dienstart-bearbeiten");
      const felder = page.getByRole("dialog", { name: "Dienstart bearbeiten" }).getByRole("spinbutton", { name: /^(Mo – Do|Freitag|Samstag|So \/ Feiertag)$/ });
      const n = await felder.count();
      if (!n) throw new Error("keine Felder für die Mindestbesetzung");
      for (let i = 0; i < n; i++) await felder.nth(i).fill(String(wert));
      await page.getByRole("button", { name: /^(Speichern|Übernehmen|Fertig)$/ }).last().click();
      await ruhe(page);
    };
    let f = "";
    try { await mindestSetzen(1); } catch (e) { f = fehlerText(e); }
    const mi = await abwarten(mindestF, (v) => v && Object.values(v).every((x) => x === 1), 8000);
    await pruefe(page, "A9-mindest", { bereich: "Dienstarten", route: "Verwaltung › Dienstarten › Frühdienst › Mindestbesetzung 1", rolle: "leitung", viewport: "1440",
      erwartet: "mindest je Tagesart 1 (Server)", tatsaechlich: f || JSON.stringify(mi), ok: !f && !!mi && Object.values(mi).every((x) => x === 1), details: beo.nehmen() });
    const ausschreibung = async (rolle = "leitung") => ((await mandant(rolle)).ausschreibungen || []).find((a) => a.datum === tag && a.dienstId === "F" && a.status === "offen");
    f = "";
    try {
      await ansicht(page, "Entscheiden", "Offene Schichten");
      const zeile = page.locator("main div").filter({ hasText: new RegExp(`${Number(tag.slice(8))}\\. .*Frühdienst`) }).filter({ has: page.getByRole("button", { name: "Ausschreiben" }) }).last();
      await zeile.getByRole("button", { name: "Ausschreiben" }).click();
      await ruhe(page);
      await schnapp(page, "A9-ausschreiben-dialog");
      await page.getByRole("button", { name: "Ausschreiben" }).last().click();
      await ruhe(page);
    } catch (e) { f = fehlerText(e); }
    const a1 = await abwarten(() => ausschreibung(), (v) => !!v);
    await pruefe(page, "A9-ausschreiben", { bereich: "Offene Schichten", route: `Entscheiden › Offene Schichten › ${kurz(tag)} Frühdienst › Ausschreiben`, rolle: "leitung", viewport: "1440",
      erwartet: "Ausschreibung offen (Server)", tatsaechlich: f || `Server: ${a1 ? "offen" : "keine"}; Meldung „${await meldung(page)}“`, ok: !f && !!a1, bild: await bild(page, "A9-ausgeschrieben-1440"), details: beo.nehmen() });
    /* Beschäftigte meldet sich */
    const k = await mitarbeiterSeite(browser);
    f = "";
    try {
      await reiter(k.page, "Mehr");
      await k.page.getByRole("button", { name: /^Offene Schichten/ }).first().click();
      await ruhe(k.page);
      await schnapp(k.page, "A9-ma-offene");
      await k.page.getByRole("button", { name: /^(Ich übernehme das|Melden)$/ }).first().click();
      await ruhe(k.page);
    } catch (e) { f = fehlerText(e); }
    const a2 = await abwarten(() => ausschreibung(), (v) => v && JSON.stringify(v).includes(ma.id), 10000);
    await pruefe(k.page, "A9-melden", { bereich: "Offene Schichten", route: "Mehr › Offene Schichten › melden", rolle: "mitarbeiter", viewport: "390",
      erwartet: "Meldung der Beschäftigten an der Ausschreibung (Server)", tatsaechlich: f || `Server: ${a2 ? "gemeldet" : "keine Meldung"}`,
      ok: !f && !!a2, bild: await bild(k.page, "A9-gemeldet-390"), details: k.beo.nehmen() });
    await k.ctx.close();
    /* Leitung sieht die Meldung und zieht zurück */
    f = "";
    let sieht = false;
    try {
      await neuGeladen(page);
      await ansicht(page, "Entscheiden", "Offene Schichten");
      sieht = (await page.locator("main").getByText(ma.nachname).count()) > 0;
      await page.getByRole("button", { name: "Zurückziehen" }).first().click();
      await ruhe(page);
    } catch (e) { f = fehlerText(e); }
    const a3 = await abwarten(() => ausschreibung(), (v) => !v);
    await pruefe(page, "A9-zurueckziehen", { bereich: "Offene Schichten", route: "Offene Schichten › Meldung ansehen › Zurückziehen", rolle: "leitung", viewport: "1440",
      erwartet: "Meldende Person sichtbar; danach keine offene Ausschreibung", tatsaechlich: f || `Person sichtbar: ${sieht}; offen danach: ${a3 ? "ja" : "nein"}`,
      ok: !f && sieht && !a3, bild: await bild(page, "A9-zurueckgezogen-1440"), details: beo.nehmen() });
    /* Mindestbesetzung zurück */
    f = "";
    try { await mindestSetzen(alt && Object.values(alt)[0] !== undefined ? Object.values(alt)[0] : 0); } catch (e) { f = fehlerText(e); }
    const zur = await abwarten(mindestF, (v) => JSON.stringify(v) === JSON.stringify(alt), 8000);
    await pruefe(page, "A9-mindest-zurueck", { bereich: "Dienstarten", route: "Dienstarten › Frühdienst › Mindestbesetzung zurück", rolle: "leitung", viewport: "1440",
      erwartet: `wie vorher ${JSON.stringify(alt)}`, tatsaechlich: f || JSON.stringify(zur), ok: !f && JSON.stringify(zur) === JSON.stringify(alt), details: beo.nehmen() });
    await ctx.close();
  });

  test("A10 Kalender: Telefon-Abo und Feed-Adresse (P20)", async ({ browser }) => {
    const ma = await beschaeftigte();
    const k = await mitarbeiterSeite(browser);
    const { page } = k;
    /* (a) „Kalender abonnieren“ in Mehr: Abo (Feed-Adresse) oder nur eine Datei? */
    let f = "", art = "", ics = "";
    try {
      await reiter(page, "Mehr");
      const dl = page.waitForEvent("download", { timeout: 10000 }).catch(() => null);
      await page.getByRole("button", { name: /^Kalender abonnieren/ }).click();
      const d = await dl;
      if (d) { art = `Datei ${d.suggestedFilename()}`; ics = readFileSync(await d.path(), "utf8"); } else art = `kein Download; Meldung „${await meldung(page)}“`;
      /* W9-B2: Der Eintrag öffnet das Abo-Blatt (Einrichten bzw. Neu erzeugen); die Monatsdatei ist dort eine eigene Aktion. */
      if (!d) {
        const blatt = page.getByRole("dialog", { name: "Kalender abonnieren" });
        const abo = await blatt.getByRole("button", { name: /^(Einrichten|Neu erzeugen)$/ }).count();
        art += abo ? "; Abo-Blatt mit Einrichten/Neu erzeugen" : "; kein Abo-Blatt";
        if (!abo) f = "Blatt „Kalender abonnieren“ ohne Einrichten/Neu erzeugen";
        const dl2 = page.waitForEvent("download", { timeout: 10000 }).catch(() => null);
        await blatt.getByRole("button", { name: "Nur diesen Monat als Datei herunterladen" }).click();
        const d2 = await dl2;
        if (d2) ics = readFileSync(await d2.path(), "utf8");
      }
    } catch (e) { f = fehlerText(e); }
    const monate = [...new Set([...ics.matchAll(/^DTSTART[^:\r\n]*:(\d{4})(\d{2})/gm)].map((x) => `${x[1]}-${x[2]}`))];
    await pruefe(page, "A10-telefon-abo", { bereich: "Kalender", route: "Mehr › Kalender abonnieren", rolle: "mitarbeiter", viewport: "390",
      erwartet: "ein Abo (Feed-Adresse, aktualisiert sich selbst) — wie die Beschriftung verspricht",
      tatsaechlich: f || `${art}; Monate in der Datei: ${monate.join(",") || "keine"}`,
      ok: !f && !/^Datei/.test(art), bild: await bild(page, "A10-telefon-abo-390"), details: k.beo.nehmen() });
    if (ics) {
      const heuteIcs = ics.includes(`DTSTART:${H.replace(/-/g, "")}T`);
      await pruefe(page, "A10-datei-inhalt", { bereich: "Kalender", route: "Mehr › Kalender abonnieren › Nur diesen Monat als Datei herunterladen (Inhalt)", rolle: "mitarbeiter", viewport: "390",
        erwartet: `Termine im laufenden Monat ${ym(H)}, darunter heute (DTSTART:${H.replace(/-/g, "")}T…)`,
        tatsaechlich: `Monate der DTSTART: ${monate.join(",") || "keine"}; heute enthalten: ${heuteIcs ? "ja" : "nein"}`,
        ok: monate.length > 0 && monate.every((x) => x === ym(H)) && heuteIcs });
    }
    await k.ctx.close();
    /* (b) Echter Feed: Verwaltung › Einstellungen › Kalender und Weckzeiten › Einrichten (Rechneransicht der Beschäftigten) */
    const b = await neuerKontext(browser, BREIT);
    await anmeldenUI(b.page, Z.A.codes.mitarbeiter);
    b.beo.nehmen();
    f = "";
    let verweis = "", feed = null, feedText = "";
    try {
      if (await b.page.locator(".m-tabs:visible").count()) {
        await reiter(b.page, "Mehr");
        await b.page.getByRole("button", { name: /^Rechneransicht/ }).click();
        await ruhe(b.page);
      }
      await ansicht(b.page, "Verwaltung", "Einstellungen");
      const vorher = ((await mandant("mitarbeiter")).personen.find((p) => p.id === ma.id) || {}).kalenderVerweis || "";
      await b.page.getByRole("button", { name: /^(Einrichten|Neu erzeugen)$/ }).first().click();
      verweis = await abwarten(async () => ((await mandant("mitarbeiter")).personen.find((p) => p.id === ma.id) || {}).kalenderVerweis || "", (v) => !!v && v !== vorher, 10000);
      if (!verweis) throw new Error("kein Verweis gespeichert");
      const u = new URL(verweis, BASIS);
      const a = await fetch(BASIS + u.pathname + u.search, { signal: AbortSignal.timeout(20000) });
      feedText = await a.text();
      feed = { status: a.status, typ: a.headers.get("content-type") || "" };
    } catch (e) { f = fehlerText(e); }
    const eigeneDienste = (feedText.match(/BEGIN:VEVENT/g) || []).length;
    await pruefe(b.page, "A10-feed", { bereich: "Kalender", route: "Verwaltung › Einstellungen › Kalender und Weckzeiten › Einrichten; GET Feed", rolle: "mitarbeiter", viewport: "1440",
      erwartet: "Feed 200 text/calendar mit den eigenen Diensten (gestern und heute)",
      tatsaechlich: f || `Feed ${feed && feed.status} ${feed && feed.typ}, ${eigeneDienste} Termine, enthält heute: ${feedText.includes(H.replace(/-/g, "")) ? "ja" : "nein"}`,
      ok: !f && feed && feed.status === 200 && /text\/calendar/.test(feed.typ) && feedText.includes(H.replace(/-/g, "")), bild: await bild(b.page, "A10-einstellungen-1440"), details: b.beo.nehmen() });
    /* Erneuern: alter Verweis ungültig */
    f = "";
    let altStatus = null, neu = "";
    try {
      await b.page.getByRole("button", { name: "Neu erzeugen" }).click();
      neu = await abwarten(async () => ((await mandant("mitarbeiter")).personen.find((p) => p.id === ma.id) || {}).kalenderVerweis || "", (v) => !!v && v !== verweis, 10000);
      const u = new URL(verweis, BASIS);
      altStatus = (await fetch(BASIS + u.pathname + u.search, { signal: AbortSignal.timeout(20000) })).status;
    } catch (e) { f = fehlerText(e); }
    await pruefe(b.page, "A10-erneuern", { bereich: "Kalender", route: "Einstellungen › Kalender › Neu erzeugen", rolle: "mitarbeiter", viewport: "1440",
      erwartet: "neuer Verweis; alter Verweis antwortet nicht mehr mit 200", tatsaechlich: f || `neuer Verweis: ${neu && neu !== verweis ? "ja" : "nein"}, alter Verweis: ${altStatus}`,
      ok: !f && !!neu && neu !== verweis && altStatus !== 200, details: b.beo.nehmen() });
    /* Aufräumen: Feed abschalten */
    await b.page.getByRole("button", { name: "Entfernen" }).first().click().catch(() => {});
    await b.ctx.close();
  });
});
