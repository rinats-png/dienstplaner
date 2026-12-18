/* ==========================================================================
   LIVE-ABLÄUFE, ZWEITE REIHE (W29, 2026-12-03) — nur in Prüfbetrieb A aus der Zugangsdatei, KEIN Selbststart.
   Rahmen wie ablaeufe.live.mjs (e2e/live/live-umgebung.mjs, live-browser.mjs). Punkte der Liveprüfliste
   (docs/acc45/LIVEPRUEFLISTE.md), die live = ja, aber nicht oder nur teilweise geprüft sind:

   J0 Vorbereitung: Frühdienst der Beschäftigten am T1 (11. des Folgemonats), Monat freigegeben, offenes Tauschgesuch
      (im Prüfbetrieb A der Produktion schon vorhanden aus funktionen.live.mjs F1/F7 — dann ohne Schreiben)
   J1 P17 Meine Schichten: Telefon Mein Plan (Liste, Woche nach KW, Monat) und Rechneransicht Heute › Meine Schichten
   J2 P2  Jahresansicht: Karten je Person mit zwölf Säulen, Säulen/Abweichung, Folgejahr, Karte öffnet die Person
   J3 P8  Bereitschaft: Dienstart „Rufbereitschaft“ LIVEPRUEF anlegen, Übersicht der drei Wochen, Dienstart löschen
   J4 T5  Einarbeitung: anlegen (zweite Beschäftigte, begleitet von der Beschäftigten), Paarkarte, Beenden
   J5 P5  Schichtmodelle je Person: Modell LIVEPRUEF anlegen, einer Person zuordnen (ab morgen), keine Planwirkung,
          Zuordnung und Modell wieder entfernen
   J6 P12 Tauschbörse: zweite Beschäftigte (Zugang über Einladungslink, nur Link) meldet sich, die Leitung sieht die
          Meldung (keine Bestätigung), Meldung zurücknehmen, Gesuch zurückziehen, Wegwerfcode sperren
   J7 P14 Antrag Urlaub LIVEPRUEF → Kapazitätsvorschau zeigt die Woche → Ablehnung; Jahresurlaubsrunde: Wunsch eintragen,
          entfernen, Wunschphase schließen
   J8 P21 Ausgleich planen (nur lesen): Prüfung › Abrechnungsdaten › Ausgleich; Freischicht-Vorschlag nur ansehen
   J9 F-1 im Sofortweg (Fix c22ef58c): Planung schließt die Tour, sofort danach Einteilung für heute → kein
          „Gleichzeitig bearbeitet“; Einteilung danach zurück

   Lokal erprobt gegen server.mjs (CENTRIC_LIVE_BASIS=http://127.0.0.1:<port>, CENTRIC_LIVE_BESTAETIGT=127.0.0.1) mit den
   Schaltern der Produktion (docs/CENTRIC-STAND.md). Alles, was entsteht, trägt „LIVEPRUEF-<Lauf>“; zurückgenommen wird
   über die Oberfläche, soweit sie es anbietet. Nichts Destruktives: kein Lohnexport, kein Löschlauf, keine Mail (Personen
   ohne Adresse, Einladung nur als Link), kein Betreiberbereich. Bei jeder Abweichung ein ARIA-Schnappschuss nach
   <AUSGABE>/aria/W29-<probe>.txt.
   ========================================================================== */
import { test, expect } from "@playwright/test";
import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { VIEWPORTS, BASIS, AUSGABE, api, token, warte, maskieren, merkeGeheim, heuteIso, tagPlus, zugaengeLesen, betriebGeprueft, bildPfad } from "./live-umgebung.mjs";
import { probe, probenRahmen, ruhe, tourZu, text, anmeldenUI, neuGeladen, neuerKontext } from "./live-browser.mjs";

const Z = zugaengeLesen();
const LAUF = (Date.parse(process.env.CENTRIC_LIVE_LAUFSTART || "") || Date.now()).toString(36).slice(-5);
const KENNUNG = `LIVEPRUEF-${LAUF}`;
const TELEFON = VIEWPORTS[1];
const BREIT = VIEWPORTS[0];
probenRahmen();

const H = heuteIso();
const MORGEN = tagPlus(H, 1);
/* Wie funktionen.live.mjs: Tage im NÄCHSTEN Monat ab dem 10. (T1 = Tauschtag aus F7). */
const T0 = (() => { const [y, m] = H.split("-").map(Number); return new Date(Date.UTC(y, m, 10)).toISOString().slice(0, 10); })();
const T = (n) => tagPlus(T0, n);
const T1 = T(1);
const ym = (iso) => iso.slice(0, 7);
const kurz = (iso) => `${iso.slice(8, 10)}.${iso.slice(5, 7)}.`;
const MONATE = ["Januar", "Februar", "März", "April", "Mai", "Juni", "Juli", "August", "September", "Oktober", "November", "Dezember"];
const fehlerText = (e) => maskieren(String(e && e.message).split("\n")[0]).slice(0, 180);
const rx = (s) => String(s).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
/** ISO-Kalenderwoche eines Tages. */
const kw = (iso) => { const d = new Date(`${iso}T12:00:00Z`); const t = (d.getUTCDay() + 6) % 7; d.setUTCDate(d.getUTCDate() - t + 3);
  const j = new Date(Date.UTC(d.getUTCFullYear(), 0, 4)); return 1 + Math.round(((d - j) / 86400000 - 3 + ((j.getUTCDay() + 6) % 7)) / 7); };
const montagVon = (iso) => { const d = new Date(`${iso}T12:00:00Z`); return tagPlus(iso, -((d.getUTCDay() + 6) % 7)); };

/* ------------------------------- Hilfen ---------------------------------- */
const tok = {};
async function als(rolle) { if (!tok[rolle]) tok[rolle] = await token(Z.A.codes[rolle]); return tok[rolle]; }
async function mandant(rolle = "leitung") { const g = await api("/api/bestand", { token: await als(rolle) }); return g.bestand.mandanten[0]; }
async function beschaeftigte() {
  const m = await mandant();
  return m.personen.find((p) => p.rolle === "mitarbeiter" && p.imSchichtdienst !== false && /bitte umbenennen/.test(p.nachname || ""))
    || m.personen.find((p) => p.rolle === "mitarbeiter" && p.imSchichtdienst !== false);
}
/** Zweite Beschäftigte: synthetische „Pruefperson-…“ mit Eintritt vor dem Monatsersten (sichtbar im Personaleinsatz). */
async function zweite() {
  const m = await mandant();
  const ma = await beschaeftigte();
  const ersterDesMonats = `${ym(H)}-01`;
  return m.personen.find((p) => p.id !== ma.id && p.rolle === "mitarbeiter" && /^Pruefperson-/.test(p.nachname || ""))
    || m.personen.find((p) => p.id !== ma.id && p.rolle === "mitarbeiter" && p.eintritt && p.eintritt <= ersterDesMonats && !/^LIVEPRUEF/.test(p.nachname || ""));
}
async function abwarten(fn, ziel, ms = 20000) { const bis = Date.now() + ms; let v; do { v = await fn(); if (ziel(v)) return v; await warte(800); } while (Date.now() < bis); return v; }
async function bild(page, name) { const p = bildPfad(`W29-${name}`); await page.screenshot({ path: p, fullPage: false }).catch(() => {}); return p; }
async function schnapp(page, name) {
  const ordner = path.join(AUSGABE(), "aria");
  mkdirSync(ordner, { recursive: true, mode: 0o700 });
  const s = await page.locator("body").ariaSnapshot().catch((e) => `(kein Schnappschuss: ${e.message})`);
  writeFileSync(path.join(ordner, `W29-${name}.txt`), maskieren(s), { mode: 0o600 });
}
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
const zelleVon = (page, person, iso) => page.locator(`[role="button"][aria-label*="${person.nachname}"][aria-label*="am ${kurz(iso)}:"]`).first();
async function einsatzSetzen(page, person, iso, kuerzel, ziel) {
  await ansicht(page, "Planen", "Personaleinsatz");
  await zuMonat(page, iso);
  if (kuerzel) await page.getByRole("button", { name: kuerzel, exact: true }).click();
  const zelle = zelleVon(page, person, iso);
  for (let i = 0; i < 3; i++) {
    const l = await zelle.getAttribute("aria-label");
    if (l.endsWith(`: ${ziel}`)) return l;
    await zelle.click();
    await page.waitForTimeout(400);
  }
  return zelle.getAttribute("aria-label");
}
/** Einteilung zurück auf den Sollplan: klicken, bis der Server keine Abweichung mehr hat (höchstens drei Mal). */
async function einsatzEntfernen(page, person, iso, rolle) {
  await ansicht(page, "Planen", "Personaleinsatz");
  await zuMonat(page, iso);
  const zelle = zelleVon(page, person, iso);
  for (let i = 0; i < 3 && await serverAbw(person.id, iso, rolle) !== undefined; i++) {
    const vorher = await serverAbw(person.id, iso, rolle);
    await zelle.click();
    await abwarten(() => serverAbw(person.id, iso, rolle), (v) => v !== vorher, 10000);
  }
}
async function freigeben(page, iso) {
  await ansicht(page, "Planen", "Monatsplan");
  await zuMonat(page, iso);
  await page.getByRole("button", { name: /^(Plan freigeben|Erneut freigeben)$/ }).first().click();
  await expect(page.getByText(/Freigegeben · Stand \d+/).first()).toBeVisible({ timeout: 20000 });
}
const reiter = (page, n) => page.locator(".m-tabs button", { hasText: n }).first().click().then(() => ruhe(page));
async function seite(browser, code, vp = BREIT) {
  const k = await neuerKontext(browser, vp);
  await anmeldenUI(k.page, code);
  k.beo.nehmen();
  return k;
}
/** Beschäftigte am Rechner: vom Telefonrahmen in die Rechneransicht (Mehr › Rechneransicht), wie ablaeufe.live.mjs A10b. */
async function rechneransicht(page) {
  if (await page.locator(".m-tabs:visible").count()) {
    await reiter(page, "Mehr");
    await page.getByRole("button", { name: /^Rechneransicht/ }).click();
    await ruhe(page);
    await tourZu(page);
  }
}
const tauschGesuch = async (maId, rolle = "leitung") => ((await mandant(rolle)).anfragen || []).find((a) => a.typ === "tausch" && a.personId === maId && a.von === T1 && a.status === "offen");

test.describe("Live-Abläufe, zweite Reihe, im Prüfbetrieb A (W29)", () => {
  test.beforeAll(async () => {
    test.skip(!Z.A || !Z.A.codes.leitung || !Z.A.codes.mitarbeiter || !Z.A.codes.planer, "Prüfbetrieb A mit Leitungs-, Planungs- und Beschäftigtencode fehlt");
    const m = await mandant();
    expect(betriebGeprueft({ mandanten: [m] }), "Schreibschutz: nur Prüfbetriebe").toBe(true);
  });

  test("J0 Vorbereitung: Frühdienst am T1, Freigabe, offenes Tauschgesuch", async ({ browser }) => {
    const ma = await beschaeftigte();
    const frueh = await dienstName("F");
    const brauchtEinsatz = (await serverAbw(ma.id, T1)) !== "F";
    const brauchtFreigabe = !((await mandant()).freigaben || {})[ym(T1)];
    if (brauchtEinsatz || brauchtFreigabe) {
      const k = await seite(browser, Z.A.codes.leitung);
      let f = "";
      try {
        if (brauchtEinsatz) await einsatzSetzen(k.page, ma, T1, "F", frueh);
        await freigeben(k.page, T1);
      } catch (e) { f = fehlerText(e); }
      const srv = await abwarten(async () => ({ abw: await serverAbw(ma.id, T1), fr: ((await mandant()).freigaben || {})[ym(T1)] }), (v) => v.abw === "F" && !!v.fr);
      await pruefe(k.page, "J0-einsatz", { bereich: "Vorbereitung", route: `Personaleinsatz ${kurz(T1)} → F, Monatsplan ${ym(T1)} freigeben`, rolle: "leitung", viewport: "1440",
        erwartet: "Server abweichung = F, Monat freigegeben", tatsaechlich: f || JSON.stringify({ abw: srv.abw, freigegeben: !!srv.fr }), ok: !f && srv.abw === "F" && !!srv.fr, details: k.beo.nehmen() });
      await k.ctx.close();
    }
    if (!(await tauschGesuch(ma.id))) {
      const k = await seite(browser, Z.A.codes.mitarbeiter, TELEFON);
      let f = "";
      try {
        await reiter(k.page, "Plan");
        await k.page.getByRole("tab", { name: "Monat" }).click();
        await zuMonat(k.page, T1);
        await k.page.getByRole("button", { name: `${kurz(T1)}: ${frueh}` }).first().click();
        await k.page.getByRole("button", { name: "Tausch für diesen Tag suchen" }).click();
        await ruhe(k.page);
      } catch (e) { f = fehlerText(e); }
      const g = await abwarten(() => tauschGesuch(ma.id), Boolean);
      await pruefe(k.page, "J0-gesuch", { bereich: "Vorbereitung", route: `Mein Plan › Monat › ${kurz(T1)} › Tausch für diesen Tag suchen`, rolle: "mitarbeiter", viewport: "390",
        erwartet: "offenes Tauschgesuch", tatsaechlich: f || (g ? "offen" : "fehlt"), ok: !f && !!g, details: k.beo.nehmen() });
      await k.ctx.close();
    }
  });

  test("J1 Meine Schichten: Liste, Woche, Monat, Rechneransicht (P17)", async ({ browser }) => {
    const frueh = await dienstName("F");
    const k = await seite(browser, Z.A.codes.mitarbeiter, TELEFON);
    const { page } = k;
    const main = page.locator("main").first();
    /* Liste: die nächsten sechs Wochen, darin T1 mit dem Frühdienst */
    let f = "", liste = "";
    try {
      await reiter(page, "Plan");
      await page.getByRole("tab", { name: "Liste" }).click();
      await ruhe(page);
      liste = text(await main.innerText());
    } catch (e) { f = fehlerText(e); }
    const tagNr = String(Number(T1.slice(8)));
    const inListe = liste.includes(frueh) && (liste.includes(kurz(T1)) || new RegExp(`\\b${tagNr}\\.?\\s`).test(liste));
    await pruefe(page, "J1-liste", { bereich: "Meine Schichten", route: "Mein Plan › Liste", rolle: "mitarbeiter", viewport: "390",
      erwartet: `eigener ${frueh} am ${kurz(T1)} in der Liste (sechs Wochen)`, tatsaechlich: f || (inListe ? "enthalten" : `fehlt: ${liste.slice(0, 200)}`),
      ok: !f && inListe, bild: await bild(page, "J1-liste-390"), details: k.beo.nehmen() });
    /* Woche: nach KW blättern bis zur Woche von T1 */
    f = "";
    let wocheText = "", kwGesehen = [];
    try {
      await page.getByRole("tab", { name: "Woche" }).click();
      await ruhe(page);
      const ziel = `KW ${kw(T1)}`;
      for (let i = 0; i < 12; i++) {
        wocheText = text(await main.innerText());
        const g = wocheText.match(/KW (\d+)/);
        kwGesehen.push(g ? g[1] : "?");
        if (new RegExp(`${ziel}\\b`).test(wocheText)) break;
        await main.getByRole("button", { name: "Nächste Woche" }).click();
        await page.waitForTimeout(250);
      }
    } catch (e) { f = fehlerText(e); }
    const tagKnopf = await main.getByRole("button", { name: new RegExp(`^\\S+ ${tagNr}\\b`) }).first().getAttribute("aria-label").catch(() => null)
      || await main.getByRole("button", { name: new RegExp(`^\\S+ ${tagNr}\\b`) }).first().innerText().catch(() => "");
    const wocheOk = new RegExp(`KW ${kw(T1)}\\b`).test(wocheText) && wocheText.includes(`${kurz(montagVon(T1))} – `) && new RegExp(`(${rx(frueh)}|\\bF\\b)`).test(text(tagKnopf));
    await pruefe(page, "J1-woche", { bereich: "Meine Schichten", route: `Mein Plan › Woche › Nächste Woche bis KW ${kw(T1)}`, rolle: "mitarbeiter", viewport: "390",
      erwartet: `KW zählt fort, Woche ab ${kurz(montagVon(T1))} (KW ${kw(T1)}), Tag ${tagNr} mit Frühdienst`,
      tatsaechlich: f || `KW gesehen ${kwGesehen.join("→")}; Tag: „${text(tagKnopf).slice(0, 60)}“`, ok: !f && wocheOk, bild: await bild(page, "J1-woche-390"), details: k.beo.nehmen() });
    /* Monat */
    f = "";
    let zelle = 0;
    try {
      await page.getByRole("tab", { name: "Monat" }).click();
      await ruhe(page);
      await zuMonat(page, T1);
      zelle = await main.getByRole("button", { name: `${kurz(T1)}: ${frueh}` }).count();
    } catch (e) { f = fehlerText(e); }
    await pruefe(page, "J1-monat", { bereich: "Meine Schichten", route: `Mein Plan › Monat › ${MONATE[Number(T1.slice(5, 7)) - 1]}`, rolle: "mitarbeiter", viewport: "390",
      erwartet: `Zelle „${kurz(T1)}: ${frueh}“`, tatsaechlich: f || `${zelle} Treffer`, ok: !f && zelle > 0, bild: await bild(page, "J1-monat-390"), details: k.beo.nehmen() });
    await k.ctx.close();
    /* Rechneransicht: Heute › Meine Schichten */
    const r = await seite(browser, Z.A.codes.mitarbeiter, BREIT);
    f = "";
    let sicht = "";
    try {
      await rechneransicht(r.page);
      await ansicht(r.page, "Heute", "Meine Schichten");
      sicht = text(await r.page.locator("main").first().innerText());
    } catch (e) { f = fehlerText(e); }
    await pruefe(r.page, "J1-rechner", { bereich: "Meine Schichten", route: "Rechneransicht › Heute › Meine Schichten", rolle: "mitarbeiter", viewport: "1440",
      erwartet: "Ansicht lädt mit eigenen Aktionen (Antrag, Tausch, Kalender)", tatsaechlich: f || sicht.slice(0, 200),
      ok: !f && /Meine Schichten/.test(sicht) && /Kalender/.test(sicht), bild: await bild(r.page, "J1-rechner-1440"), details: r.beo.nehmen() });
    await r.ctx.close();
  });

  test("J2 Jahresansicht: Säulen, Abweichung, Folgejahr, Karte (P2)", async ({ browser }) => {
    const ma = await beschaeftigte();
    const k = await seite(browser, Z.A.codes.planer);
    const { page } = k;
    const main = page.locator("main").first();
    let f = "", karten = 0, maDa = false, jahr = "", saeulen = 0;
    try {
      await ansicht(page, "Planen", "Jahresansicht");
      jahr = (text(await main.getByRole("group", { name: "Zeitraum wechseln" }).innerText()).match(/\d{4}/) || [""])[0];
      karten = await main.getByRole("img", { name: /^Stunden je Monat \d{4}, / }).count();
      maDa = (await main.getByRole("img", { name: `Stunden je Monat ${jahr}, ${ma.vorname ? `${ma.vorname} ` : ""}${ma.nachname}` }).count()) > 0;
      saeulen = (text(await main.getByRole("img", { name: /^Stunden je Monat / }).first().innerText()).match(/\b[JFMASOND]\b/g) || []).length;
    } catch (e) { f = fehlerText(e); }
    await pruefe(page, "J2-saeulen", { bereich: "Jahresansicht", route: "Planen › Jahresansicht (Säulen)", rolle: "planer", viewport: "1440",
      erwartet: `Karten je Person mit zwölf Säulen im Jahr ${H.slice(0, 4)}, Beschäftigte (Eintritt ${ma.eintritt}) dabei`,
      tatsaechlich: f || `Jahr ${jahr}, ${karten} Karten, Säulen ${saeulen}, Beschäftigte: ${maDa ? "ja" : "nein"}`,
      ok: !f && jahr === H.slice(0, 4) && karten > 0 && saeulen === 12 && maDa, bild: await bild(page, "J2-saeulen-1440"), details: k.beo.nehmen() });
    f = "";
    let abw = "", folge = false;
    try {
      await main.getByRole("tab", { name: "Abweichung" }).click();
      await ruhe(page);
      abw = (await main.getByRole("tab", { name: "Abweichung" }).getAttribute("aria-selected")) || "";
      await main.getByRole("group", { name: "Zeitraum wechseln" }).getByRole("button", { name: "Weiter" }).click();
      await ruhe(page);
      folge = text(await main.getByRole("group", { name: "Zeitraum wechseln" }).innerText()).includes(String(Number(H.slice(0, 4)) + 1))
        && text(await main.innerText()).includes(ma.nachname);
      await main.getByRole("tab", { name: "Säulen" }).click();
    } catch (e) { f = fehlerText(e); }
    await pruefe(page, "J2-abweichung", { bereich: "Jahresansicht", route: "Jahresansicht › Abweichung › Weiter (Folgejahr) › Säulen", rolle: "planer", viewport: "1440",
      erwartet: "Abweichung gewählt, Folgejahr nennt die Beschäftigte, kein Fehler", tatsaechlich: f || `Abweichung aria-selected=${abw}; Folgejahr mit Person: ${folge}`,
      ok: !f && abw === "true" && folge, bild: await bild(page, "J2-folgejahr-1440"), details: k.beo.nehmen() });
    f = "";
    let offen = "";
    try {
      await main.getByRole("button", { name: new RegExp(rx(ma.nachname)) }).first().click();
      await ruhe(page);
      const dlg = page.getByRole("dialog").first();
      await dlg.waitFor({ timeout: 8000 });
      offen = text(await dlg.innerText()).slice(0, 120);
      await page.keyboard.press("Escape");
    } catch (e) { f = fehlerText(e); }
    await pruefe(page, "J2-karte", { bereich: "Jahresansicht", route: "Jahresansicht › Karte der Beschäftigten", rolle: "planer", viewport: "1440",
      erwartet: "Karte öffnet die Person", tatsaechlich: f || `Blatt: „${offen}“`, ok: !f && offen.includes(ma.nachname), details: k.beo.nehmen() });
    await k.ctx.close();
  });

  test("J3 Bereitschaft: Rufbereitschaft anlegen, Übersicht, löschen (P8)", async ({ browser }) => {
    const NAME = `${KENNUNG} Ruf`;
    const k = await seite(browser, Z.A.codes.leitung);
    const { page } = k;
    const main = page.locator("main").first();
    const ruf = async () => ((await mandant()).dienstarten || []).find((d) => d.name === NAME);
    const vorher = ((await mandant()).dienstarten || []).filter((d) => d.form === "ruf").length;
    let f = "";
    try {
      await ansicht(page, "Verwaltung", "Dienstarten");
      await main.getByRole("button", { name: "Dienstart anlegen" }).first().click();
      const dlg = page.getByRole("dialog", { name: "Neue Dienstart" });
      await dlg.getByLabel("Bezeichnung").fill(NAME);
      await dlg.getByLabel("Kürzel").fill("LRB");
      await dlg.getByLabel("Beginn").fill("18:00");
      await dlg.getByLabel("Ende").fill("06:00");
      await dlg.getByLabel("Art des Dienstes").selectOption({ label: "Rufbereitschaft" });
      /* Pflichtangabe Mindestbesetzung je Tagesart: 0 (keine) */
      for (const t of ["Mo – Do", "Freitag", "Samstag", "So / Feiertag"]) await dlg.getByRole("spinbutton", { name: t, exact: true }).fill("0");
      await dlg.getByRole("button", { name: "Speichern" }).click();
      await ruhe(page);
    } catch (e) { f = fehlerText(e); }
    const d1 = await abwarten(ruf, Boolean);
    await pruefe(page, "J3-anlegen", { bereich: "Bereitschaft", route: "Verwaltung › Dienstarten › Dienstart anlegen (Art Rufbereitschaft)", rolle: "leitung", viewport: "1440",
      erwartet: "Dienstart mit Form ruf auf dem Server", tatsaechlich: f || (d1 ? `form ${d1.form}, rufbereitschaft ${d1.rufbereitschaft}, faktor ${d1.faktor}` : "fehlt"),
      ok: !f && !!d1 && d1.form === "ruf", bild: await bild(page, "J3-dienstart-1440"), details: k.beo.nehmen() });
    f = "";
    let sicht = "", zeilen = 0;
    try {
      await ansicht(page, "Planen", "Bereitschaft");
      sicht = text(await main.innerText());
      zeilen = (sicht.match(/nicht besetzt/g) || []).length;
    } catch (e) { f = fehlerText(e); }
    await pruefe(page, "J3-uebersicht", { bereich: "Bereitschaft", route: "Planen › Bereitschaft", rolle: "leitung", viewport: "1440",
      erwartet: "Übersicht „Die nächsten drei Wochen“ mit der Rufbereitschaft (unbesetzt), heute markiert",
      tatsaechlich: f || `${/Die nächsten drei Wochen/.test(sicht) ? "Liste da" : "keine Liste"}, „nicht besetzt“ ${zeilen}×, leer-Hinweis: ${/Keine Rufbereitschaft eingerichtet/.test(sicht)}`,
      ok: !f && /Die nächsten drei Wochen/.test(sicht) && zeilen >= 21 - 7 && !/Keine Rufbereitschaft eingerichtet/.test(sicht), bild: await bild(page, "J3-bereitschaft-1440"), details: k.beo.nehmen() });
    /* Rücknahme: Dienstart löschen (nicht verwendet) */
    f = "";
    try {
      await ansicht(page, "Verwaltung", "Dienstarten");
      await main.getByRole("button", { name: `${NAME} löschen` }).click();
      await ruhe(page);
    } catch (e) { f = fehlerText(e); }
    const weg = await abwarten(ruf, (v) => !v);
    let leer = false;
    try { await ansicht(page, "Planen", "Bereitschaft"); leer = /Keine Rufbereitschaft eingerichtet/.test(text(await main.innerText())); } catch (e) { f = f || fehlerText(e); }
    await pruefe(page, "J3-loeschen", { bereich: "Bereitschaft", route: "Dienstarten › LIVEPRUEF Ruf › Löschen; Bereitschaft", rolle: "leitung", viewport: "1440",
      erwartet: `Dienstart weg; Bereitschaft wieder ${vorher ? "wie vorher" : "„Keine Rufbereitschaft eingerichtet“"}`,
      tatsaechlich: f || `Server: ${weg ? "noch da" : "gelöscht"}; leer-Hinweis: ${leer}`, ok: !f && !weg && (vorher > 0 || leer), details: k.beo.nehmen() });
    await k.ctx.close();
  });

  test("J4 Einarbeitung: anlegen, Paarkarte, beenden (T5)", async ({ browser }) => {
    const ma = await beschaeftigte();
    const neu = await zweite();
    test.skip(!neu, "keine zweite Beschäftigte im Prüfbetrieb");
    const k = await seite(browser, Z.A.codes.leitung);
    const { page } = k;
    const main = page.locator("main").first();
    const eintrag = async () => ((await mandant()).einarbeitung || []).find((e) => e.ziel === KENNUNG);
    let f = "";
    try {
      await ansicht(page, "Team", "Einarbeitung");
      await main.getByRole("button", { name: "Einarbeitung anlegen" }).click();
      const dlg = page.getByRole("dialog", { name: "Einarbeitung anlegen" });
      const wahl = async (label, p) => { const s = dlg.getByLabel(label); const o = (await s.locator("option").allInnerTexts()).find((x) => x.startsWith(`${p.nachname},`)); await s.selectOption({ label: o }); };
      await wahl("Neue Kraft", neu);
      await wahl("Begleitung", ma);
      await dlg.getByLabel("Ziel der Einarbeitung").fill(KENNUNG);
      await dlg.getByRole("button", { name: "Anlegen" }).click();
      await ruhe(page);
    } catch (e) { f = fehlerText(e); }
    const e1 = await abwarten(eintrag, Boolean);
    let karte = "";
    try { karte = text(await main.innerText()); } catch { /* leer */ }
    await pruefe(page, "J4-anlegen", { bereich: "Einarbeitung", route: "Team › Einarbeitung › Einarbeitung anlegen", rolle: "leitung", viewport: "1440",
      erwartet: "Eintrag auf dem Server; Paarkarte (neu im Team, begleitet, Woche 1 von n, gemeinsame Dienste)",
      tatsaechlich: f || `Server: ${e1 ? `${e1.von}–${e1.bis}` : "fehlt"}; Karte: ${/Woche \d+ von \d+/.test(karte) ? (karte.match(/Woche \d+ von \d+/) || [])[0] : "keine Woche"}, ${(karte.match(/\d+ von \d+ Diensten gemeinsam|\d+\/\d+ gemeinsam/) || ["kein Ring"])[0]}`,
      ok: !f && !!e1 && e1.personId === neu.id && e1.mentorId === ma.id && /Woche 1 von \d+/.test(karte) && /gemeinsam/.test(karte) && karte.includes(neu.nachname) && /begleitet/.test(karte),
      bild: await bild(page, "J4-einarbeitung-1440"), details: k.beo.nehmen() });
    f = "";
    try {
      const k2 = main.locator(".kachel-karte").filter({ hasText: KENNUNG }).first();
      await k2.getByRole("button", { name: "Beenden" }).click();
      await ruhe(page);
    } catch (e) { f = fehlerText(e); }
    const e2 = await abwarten(eintrag, (v) => !v);
    await pruefe(page, "J4-beenden", { bereich: "Einarbeitung", route: "Einarbeitung › Beenden", rolle: "leitung", viewport: "1440",
      erwartet: "Eintrag entfernt", tatsaechlich: f || (e2 ? "noch da" : "entfernt"), ok: !f && !e2, details: k.beo.nehmen() });
    await k.ctx.close();
  });

  test("J5 Schichtmodelle je Person: Pflege ohne Planwirkung (P5)", async ({ browser }) => {
    const p = await zweite();
    test.skip(!p, "keine zweite Beschäftigte im Prüfbetrieb");
    const k = await seite(browser, Z.A.codes.leitung);
    const { page } = k;
    const main = page.locator("main").first();
    const sek = main.getByTestId("schichtmodell-pflege");
    const modell = async () => ((await mandant()).schichtmodelle || []).find((x) => x.name === KENNUNG);
    const zuordnungen = async () => ((await mandant()).personen.find((x) => x.id === p.id) || {}).schichtmodellZuordnungen || [];
    const vorherZ = await zuordnungen();
    test.skip(vorherZ.some((z) => z.modellId !== "betrieb" || z.gueltigAb), "zweite Beschäftigte hat schon eigene Zuordnungen — nicht anfassen");
    /* Beginn: frühestens morgen und nach dem letzten freigegebenen Monat (sonst weist die Prüfung ab: „wirkt auf den
       freigegebenen Plan …“). Die Schichtfolge des Betriebs läuft bis zum Vortag weiter (keine Lücke). */
    const frei = Object.keys((await mandant()).freigaben || {}).filter((x) => x >= ym(MORGEN)).sort();
    const AB = frei.length ? (() => { const [y, mo] = frei.at(-1).split("-").map(Number); return new Date(Date.UTC(y, mo, 1)).toISOString().slice(0, 10); })() : MORGEN;
    /* Planwirkung: Zelle der Person am ersten Tag der Zuordnung im Personaleinsatz, vorher */
    let zelleVorher = "";
    try { await ansicht(page, "Planen", "Personaleinsatz"); await zuMonat(page, AB); zelleVorher = await zelleVon(page, p, AB).getAttribute("aria-label"); } catch { /* unten */ }
    let f = "";
    try {
      await ansicht(page, "Planen", "Schichtfolge");
      await sek.getByRole("button", { name: "Neues Schichtmodell" }).click();
      const ed = sek.getByTestId("schichtmodell-editor");
      await ed.getByLabel("Name des Schichtmodells").fill(KENNUNG);
      await ed.getByLabel("Folge der Zyklustage").fill("F -");
      await ed.getByRole("button", { name: "Übernehmen" }).click();
      await ruhe(page);
    } catch (e) { f = fehlerText(e); }
    const m1 = await abwarten(modell, Boolean);
    await pruefe(page, "J5-modell", { bereich: "Schichtmodelle", route: "Planen › Schichtfolge › Schichtmodelle je Person › Neues Schichtmodell", rolle: "leitung", viewport: "1440",
      erwartet: "Modell „F, frei“ auf dem Server", tatsaechlich: f || (m1 ? `tage ${JSON.stringify(m1.tage)}` : "fehlt"), ok: !f && !!m1 && m1.tage.length === 2,
      bild: await bild(page, "J5-modell-1440"), details: k.beo.nehmen() });
    f = "";
    let lage = "";
    try {
      const pers = sek.getByLabel("Person", { exact: true });
      const o = (await pers.locator("option").allInnerTexts()).find((x) => x.includes(p.nachname));
      await pers.selectOption({ label: o });
      await sek.getByRole("button", { name: "Zuordnung hinzufügen" }).click();
      const zSel = sek.getByRole("combobox", { name: /^Schichtmodell der Zuordnung/ }).last();
      await zSel.selectOption({ label: (await zSel.locator("option").allInnerTexts()).find((x) => x.includes(KENNUNG)) });
      await sek.getByRole("textbox", { name: /^Gültig ab, Zuordnung \d+$/ }).last().fill(AB);
      await sek.getByRole("textbox", { name: "Gültig bis, Zuordnung 1" }).fill(tagPlus(AB, -1));
      lage = text(await sek.getByRole("status").filter({ hasText: "Ab morgen" }).first().innerText());
      await sek.getByRole("button", { name: "Übernehmen" }).last().click();
      await ruhe(page);
    } catch (e) { f = fehlerText(e); }
    const z1 = await abwarten(zuordnungen, (l) => l.some((z) => m1 && z.modellId === m1.id));
    await pruefe(page, "J5-zuordnung", { bereich: "Schichtmodelle", route: "Schichtmodelle je Person › Zuordnungen je Person › Zuordnung hinzufügen › Übernehmen", rolle: "leitung", viewport: "1440",
      erwartet: `Zuordnung ab ${AB} gespeichert (Schichtfolge des Betriebs bis zum Vortag)`,
      tatsaechlich: f || `Server: ${JSON.stringify(z1.map((z) => [z.modellId === (m1 && m1.id) ? "LIVEPRUEF" : z.modellId, z.gueltigAb, z.gueltigBis]))}; Lage „${lage.slice(0, 120)}“`,
      ok: !f && z1.some((z) => m1 && z.modellId === m1.id && z.gueltigAb === AB), bild: await bild(page, "J5-zuordnung-1440"), details: k.beo.nehmen() });
    /* Keine Planwirkung (P6 aus): Zelle am ersten Tag der Zuordnung unverändert („F“ wäre die Wirkung), keine Abweichung */
    f = "";
    let zelleNach = "";
    try { await neuGeladen(page); await ansicht(page, "Planen", "Personaleinsatz"); await zuMonat(page, AB); zelleNach = await zelleVon(page, p, AB).getAttribute("aria-label"); } catch (e) { f = fehlerText(e); }
    const abwMorgen = await serverAbw(p.id, AB);
    await pruefe(page, "J5-wirkung", { bereich: "Schichtmodelle", route: `Personaleinsatz › ${p.nachname} am ${kurz(AB)} (nach der Zuordnung)`, rolle: "leitung", viewport: "1440",
      erwartet: "Zelle wie vorher (Plan rechnet mit der Schichtfolge des Betriebs), keine Abweichung",
      tatsaechlich: f || `vorher „${maskieren(zelleVorher).slice(-30)}“, nachher „${maskieren(zelleNach).slice(-30)}“, Abweichung ${JSON.stringify(abwMorgen)}`,
      ok: !f && !!zelleVorher && zelleVorher === zelleNach && abwMorgen === undefined, details: k.beo.nehmen() });
    /* Rücknahme: Zuordnungen entfernen, Modell entfernen */
    f = "";
    try {
      await ansicht(page, "Planen", "Schichtfolge");
      const pers = sek.getByLabel("Person", { exact: true });
      await pers.selectOption({ label: (await pers.locator("option").allInnerTexts()).find((x) => x.includes(p.nachname)) });
      /* Die LIVEPRUEF-Zuordnung (noch nicht begonnen) entfernen, die Schichtfolge des Betriebs wieder unbefristet. Die
         begonnene Fortsetzungszeile selbst lässt sich nicht entfernen (nie rückwirkend). */
      await sek.getByRole("button", { name: /^Zuordnung \d+ entfernen$/ }).last().click();
      await sek.getByRole("textbox", { name: "Gültig bis, Zuordnung 1" }).fill("");
      await sek.getByRole("button", { name: "Übernehmen" }).last().click();
      await ruhe(page);
    } catch (e) { f = fehlerText(e); }
    const z2 = await abwarten(zuordnungen, (l) => !l.some((z) => m1 && z.modellId === m1.id));
    let fz = "";
    if (f || z2.some((z) => m1 && z.modellId === m1.id)) fz = text(await sek.innerText().catch(() => "")).match(/(Nicht gespeichert|rückwirkend|frühestens)[^.]*\./)?.[0] || "";
    await pruefe(page, "J5-zuordnung-zurueck", { bereich: "Schichtmodelle", route: "Zuordnungen je Person › Zuordnung entfernen › Übernehmen", rolle: "leitung", viewport: "1440",
      erwartet: "keine Zuordnung zum LIVEPRUEF-Modell mehr; Schichtfolge des Betriebs unbefristet", tatsaechlich: f || `Server: ${JSON.stringify(z2.map((z) => [z.modellId === (m1 && m1.id) ? "LIVEPRUEF" : z.modellId, z.gueltigAb, z.gueltigBis]))}${fz ? `; Meldung „${fz}“` : ""}`,
      ok: !f && !z2.some((z) => m1 && z.modellId === m1.id) && z2.every((z) => z.modellId === "betrieb" && !z.gueltigBis), details: k.beo.nehmen() });
    f = "";
    try {
      await sek.getByRole("button", { name: `Schichtmodell ${KENNUNG} entfernen` }).click();
      await ruhe(page);
    } catch (e) { f = fehlerText(e); }
    const m2 = await abwarten(modell, (v) => !v);
    await pruefe(page, "J5-modell-zurueck", { bereich: "Schichtmodelle", route: "Schichtmodelle › LIVEPRUEF › Entfernen", rolle: "leitung", viewport: "1440",
      erwartet: "Modell entfernt", tatsaechlich: f || (m2 ? "noch da" : "entfernt"), ok: !f && !m2, bild: await bild(page, "J5-zurueck-1440"), details: k.beo.nehmen() });
    await k.ctx.close();
  });

  test("J6 Tauschbörse: Meldung einer zweiten Person, Rücknahme (P12)", async ({ browser }) => {
    const ma = await beschaeftigte();
    const zw = await zweite();
    test.skip(!zw, "keine zweite Beschäftigte im Prüfbetrieb");
    test.skip(!!zw.email, "zweite Beschäftigte hat eine E-Mail-Adresse — keine Einladung (nur Link ohne Mail erlaubt)");
    const g0 = await tauschGesuch(ma.id);
    test.skip(!g0, "kein offenes Tauschgesuch (J0)");
    /* (a) Zugang der zweiten Person: Einladung als Link ausstellen und im fremden Browser einlösen (wie querschnitt Q2) */
    const l = await seite(browser, Z.A.codes.leitung);
    let f = "", link = "", code = "";
    try {
      await ansicht(l.page, "Team", "Personal");
      const wahl = l.page.getByRole("combobox", { name: "Person für die Einladung" });
      const opt = await wahl.locator("option", { hasText: zw.nachname }).first().getAttribute("value");
      await wahl.selectOption(opt);
      await l.page.getByRole("button", { name: "Einladung ausstellen" }).click();
      const best = l.page.getByLabel("Eigener Zugangscode");
      if (await best.waitFor({ timeout: 4000 }).then(() => true).catch(() => false)) {
        await best.fill(Z.A.codes.leitung);
        await l.page.getByRole("button", { name: "Einladung ausstellen" }).click();
      }
      const c = l.page.locator("code[data-link]").first();
      await c.waitFor({ timeout: 15000 });
      link = (await c.innerText()).trim();
      merkeGeheim(link, (await l.page.locator("code[data-einladung]").first().innerText()).trim());
    } catch (e) { f = fehlerText(e); }
    await l.ctx.close();   // kein Bild, solange Einladung und Link sichtbar sind
    if (link) {
      const e = await neuerKontext(browser, TELEFON);
      try {
        await e.page.goto(link.replace(BASIS, ""), { waitUntil: "load" });
        const knopf = e.page.getByRole("button", { name: "Einladung einlösen" });
        if (await knopf.waitFor({ timeout: 15000 }).then(() => true).catch(() => false)) await knopf.click();
        const c = e.page.locator("code[data-zugangscode]").first();
        await c.waitFor({ timeout: 20000 });
        code = (await c.innerText()).trim();
        merkeGeheim(code);
      } catch (x) { f = f || fehlerText(x); }
      await e.ctx.close();
    }
    probe({ bereich: "Tausch", route: "Team › Personal › Einladung (Link) › Einlösen", rolle: "leitung → zweite Beschäftigte", viewport: "1440/390",
      erwartet: "Wegwerfcode der zweiten Person (ohne Mail)", tatsaechlich: f || (code ? "Code erhalten" : "kein Code"), ok: !f && !!code });
    test.skip(!code, "kein Zugang der zweiten Person");
    /* (b) Zweite Person meldet sich auf das Gesuch */
    const z = await seite(browser, code, TELEFON);
    f = "";
    const gesuch = async () => ((await mandant()).anfragen || []).find((a) => a.id === g0.id);
    try {
      await reiter(z.page, "Anliegen");
      const karte = z.page.locator("main").locator("div").filter({ hasText: `${kurz(T1)} ·` }).filter({ has: z.page.getByRole("button", { name: "Ich übernehme" }) }).last();
      await karte.getByRole("button", { name: "Ich übernehme" }).click();
      await ruhe(z.page);
    } catch (e) { f = fehlerText(e); }
    const g1 = await abwarten(gesuch, (a) => a && (a.interessenten || []).includes(zw.id));
    await pruefe(z.page, "J6-melden", { bereich: "Tausch", route: `Anliegen › Tauschbörse › ${kurz(T1)} › Ich übernehme`, rolle: "mitarbeiter (zweite)", viewport: "390",
      erwartet: "Meldung am Gesuch (Server interessenten), Gesuch weiter offen", tatsaechlich: f || `Server: ${g1 ? `${g1.status}, Meldungen ${(g1.interessenten || []).length}` : "fehlt"}`,
      ok: !f && !!g1 && g1.status === "offen" && (g1.interessenten || []).includes(zw.id), bild: await bild(z.page, "J6-gemeldet-390"), details: z.beo.nehmen() });
    /* (c) Leitung sieht die Meldung — keine Bestätigung (sonst ändert sich der Plan) */
    const l2 = await seite(browser, Z.A.codes.leitung);
    f = "";
    let sieht = 0, pille = "";
    try {
      await ansicht(l2.page, "Entscheiden", "Tauschbörse");
      const karte = l2.page.locator("main [role=listitem]").filter({ hasText: ma.nachname }).first();
      sieht = await karte.getByRole("button", { name: new RegExp(rx(zw.nachname)) }).count();
      pille = text(await karte.innerText()).match(/\d+ Meldung(en)?/)?.[0] || "";
    } catch (e) { f = fehlerText(e); }
    await pruefe(l2.page, "J6-leitung", { bereich: "Tausch", route: "Entscheiden › Tauschbörse (Leitung)", rolle: "leitung", viewport: "1440",
      erwartet: "Gesuch mit „1 Meldung“ und Knopf der meldenden Person (nicht bestätigt)", tatsaechlich: f || `Knopf: ${sieht}, Pille „${pille}“`,
      ok: !f && sieht > 0 && /^1 Meldung$/.test(pille), bild: await bild(l2.page, "J6-leitung-1440"), details: l2.beo.nehmen() });
    await l2.ctx.close();
    /* (d) Rücknahme der Meldung durch die zweite Person */
    f = "";
    try {
      await neuGeladen(z.page);
      await reiter(z.page, "Anliegen");
      await z.page.getByRole("button", { name: "Meldung zurücknehmen" }).first().click();
      await ruhe(z.page);
    } catch (e) { f = fehlerText(e); }
    const g2 = await abwarten(gesuch, (a) => a && !(a.interessenten || []).includes(zw.id));
    await pruefe(z.page, "J6-meldung-zurueck", { bereich: "Tausch", route: "Anliegen › Tauschbörse › Meldung zurücknehmen", rolle: "mitarbeiter (zweite)", viewport: "390",
      erwartet: "Meldung entfernt, Gesuch offen", tatsaechlich: f || `Server: ${g2 ? `${g2.status}, Meldungen ${(g2.interessenten || []).length}` : "fehlt"}`,
      ok: !f && !!g2 && g2.status === "offen" && !(g2.interessenten || []).includes(zw.id), details: z.beo.nehmen() });
    await z.ctx.close();
    /* (e) Die Beschäftigte zieht ihr Gesuch zurück (Rechneransicht › Entscheiden › Tauschbörse) */
    const b = await seite(browser, Z.A.codes.mitarbeiter, BREIT);
    f = "";
    try {
      await rechneransicht(b.page);
      await ansicht(b.page, "Entscheiden", "Tauschbörse");
      const karte = b.page.locator("main [role=listitem]").filter({ has: b.page.getByRole("button", { name: "Zurückziehen" }) }).first();
      await karte.getByRole("button", { name: "Zurückziehen" }).click();
      await ruhe(b.page);
    } catch (e) { f = fehlerText(e); }
    const g3 = await abwarten(gesuch, (a) => !a || a.status !== "offen");
    await pruefe(b.page, "J6-zurueckziehen", { bereich: "Tausch", route: "Rechneransicht › Entscheiden › Tauschbörse › Zurückziehen", rolle: "mitarbeiter", viewport: "1440",
      erwartet: "Gesuch nicht mehr offen (zurückgezogen oder entfernt)", tatsaechlich: f || `Server: ${g3 ? g3.status : "Gesuch entfernt"}`, ok: !f && (!g3 || g3.status !== "offen"),
      bild: await bild(b.page, "J6-zurueckgezogen-1440"), details: b.beo.nehmen() });
    await b.ctx.close();
    /* (f) Wegwerfcode sperren */
    await warte();
    const sp = await api("/api/zugang-sperren", { methode: "POST", token: await als("leitung"), rumpf: { code } });
    await warte();
    const an = await api("/api/anmelden", { methode: "POST", rumpf: { zugangscode: code } });
    probe({ bereich: "Tausch", route: "POST /api/zugang-sperren (Wegwerfcode der zweiten Person) → Anmeldung", rolle: "leitung", erwartet: "Sperre 200, Anmeldung abgewiesen",
      tatsaechlich: `Sperre ${sp.status}, Anmeldung ${an.status}`, ok: sp.status === 200 && an.status >= 400 && !an.token });
  });

  test("J7 Antrag Urlaub, Kapazitätsvorschau, Ablehnung; Urlaubsrunde (P14)", async ({ browser }) => {
    const ma = await beschaeftigte();
    /* Zwei Tage im Fenster der Kapazität (acht Wochen ab diesem Montag), ohne offenen oder genehmigten Antrag der Person. */
    const belegt = ((await mandant()).anfragen || []).filter((a) => a.personId === ma.id && a.status !== "abgelehnt" && a.typ !== "tausch");
    const VON = [T(8), T(10), T(12)].find((d) => !belegt.some((a) => a.von <= tagPlus(d, 1) && a.bis >= d)) || T(8);
    const BIS = tagPlus(VON, 1);
    const k = await seite(browser, Z.A.codes.mitarbeiter, TELEFON);
    let f = "", art = "";
    try {
      await reiter(k.page, "Anliegen");
      await k.page.getByRole("button", { name: "Frei beantragen" }).first().click();
      const d = k.page.getByRole("dialog", { name: "Frei beantragen" });
      const sel = d.getByLabel("Art");
      art = (await sel.locator("option").allInnerTexts()).find((o) => /^Urlaub/.test(o)) || "";
      if (art) await sel.selectOption({ label: art });
      await d.getByLabel("Von").fill(VON);
      await d.getByLabel("Bis").fill(BIS);
      await d.getByLabel("Anmerkung").fill(KENNUNG);
      await d.getByRole("button", { name: "Antrag stellen" }).click();
      await expect(d).toBeHidden();
    } catch (e) { f = fehlerText(e); }
    const antrag = async () => ((await mandant()).anfragen || []).find((a) => a.text === KENNUNG);
    const a1 = await abwarten(antrag, Boolean);
    await pruefe(k.page, "J7-antrag", { bereich: "Anträge", route: `Anliegen › Frei beantragen (${art || "?"}) ${kurz(VON)}–${kurz(BIS)}`, rolle: "mitarbeiter", viewport: "390",
      erwartet: "Urlaubsantrag offen", tatsaechlich: f || (a1 ? `${a1.status}, Art ${a1.art}` : "fehlt"), ok: !f && !!a1 && a1.status === "offen" && /urlaub/i.test(a1.art || ""), details: k.beo.nehmen() });
    await k.ctx.close();
    const l = await seite(browser, Z.A.codes.leitung);
    const main = l.page.locator("main").first();
    f = "";
    let vorschau = "";
    /* Anträge (geteilte Ansicht): links die Liste, rechts „Kapazität · acht Wochen“; der markierte Antrag hebt seine
       Wochen hervor und nennt dort den Wert „mit Antrag“. */
    const zeile = main.getByRole("button", { name: new RegExp(rx(KENNUNG)) }).first();
    try {
      await ansicht(l.page, "Entscheiden", "Anträge");
      await zeile.click();
      await l.page.waitForTimeout(400);
      vorschau = text(await main.innerText());
      vorschau = vorschau.slice(vorschau.indexOf("Kapazität"));
    } catch (e) { f = fehlerText(e); }
    const woche = `ab ${kurz(montagVon(VON))}`;
    const wTeil = vorschau.slice(vorschau.indexOf(woche), vorschau.indexOf(woche) + 60);
    await pruefe(l.page, "J7-vorschau", { bereich: "Anträge", route: "Entscheiden › Anträge › Antrag markieren › Kapazität (acht Wochen)", rolle: "leitung", viewport: "1440",
      erwartet: `Kapazität acht Wochen; Woche „${woche}“ zeigt den Wert „mit Antrag“`, tatsaechlich: f || `Woche: „${wTeil}“`,
      ok: !f && vorschau.includes(woche) && /· mit Antrag \d+ %/.test(wTeil), bild: await bild(l.page, "J7-vorschau-1440"), details: l.beo.nehmen() });
    f = "";
    try {
      await zeile.locator("xpath=..").getByRole("button", { name: "Ablehnen", exact: true }).click();
      await ruhe(l.page);
    } catch (e) { f = fehlerText(e); }
    const a2 = await abwarten(antrag, (a) => a && a.status === "abgelehnt");
    const abw = ((await mandant()).abwesenheiten || []).some((a) => a.personId === ma.id && a.von === VON);
    await pruefe(l.page, "J7-ablehnen", { bereich: "Anträge", route: "Entscheiden › Anträge › Ablehnen", rolle: "leitung", viewport: "1440",
      erwartet: "abgelehnt, keine Abwesenheit", tatsaechlich: f || `${a2 ? a2.status : "fehlt"}, Abwesenheit ${abw ? "ja" : "nein"}`,
      ok: !f && !!a2 && a2.status === "abgelehnt" && !abw, details: l.beo.nehmen() });
    /* Jahresurlaubsrunde: eröffnen oder wieder öffnen, Wunsch eintragen und entfernen, Wunschphase schließen */
    const runde = async () => (await mandant()).urlaubsrunde || null;
    f = "";
    const r0 = await runde();
    try {
      await main.getByRole("button", { name: "Jahresurlaubsrunde" }).or(main.getByRole("tab", { name: "Jahresurlaubsrunde" })).or(main.getByRole("radio", { name: "Jahresurlaubsrunde" })).first().click();
      await ruhe(l.page);
      if (!r0) await main.getByRole("button", { name: /^Runde für \d{4} eröffnen$/ }).click();
      else if (r0.phase !== "offen") await main.getByRole("button", { name: "Wieder öffnen" }).click();
      await ruhe(l.page);
    } catch (e) { f = fehlerText(e); }
    const r1 = await abwarten(runde, (r) => r && r.phase === "offen");
    await pruefe(l.page, "J7-runde", { bereich: "Urlaubsrunde", route: `Anträge › Jahresurlaubsrunde › ${r0 ? "Wieder öffnen" : "Runde eröffnen"}`, rolle: "leitung", viewport: "1440",
      erwartet: "Wunschphase läuft", tatsaechlich: f || `Server: ${r1 ? `${r1.jahr} ${r1.phase}, ${r1.wuensche.length} Wünsche` : "keine Runde"}`, ok: !f && !!r1 && r1.phase === "offen",
      bild: await bild(l.page, "J7-runde-1440"), details: l.beo.nehmen() });
    f = "";
    const vorher = r1 ? r1.wuensche.length : 0;
    let mitWunsch = null;
    try {
      const karte = main.locator("div").filter({ has: l.page.getByText("Wunsch eintragen", { exact: true }) }).filter({ has: l.page.getByRole("button", { name: "Eintragen" }) }).last();
      await karte.getByRole("button", { name: "Eintragen" }).click();
      mitWunsch = await abwarten(runde, (r) => r && r.wuensche.length === vorher + 1, 10000);
      await karte.getByRole("button", { name: "Entfernen" }).last().click();
      await ruhe(l.page);
    } catch (e) { f = fehlerText(e); }
    const r2 = await abwarten(runde, (r) => r && r.wuensche.length === vorher);
    await pruefe(l.page, "J7-wunsch", { bereich: "Urlaubsrunde", route: "Jahresurlaubsrunde › Wunsch eintragen › Entfernen", rolle: "leitung", viewport: "1440",
      erwartet: `Wünsche ${vorher} → ${vorher + 1} → ${vorher}`, tatsaechlich: f || `${vorher} → ${mitWunsch ? mitWunsch.wuensche.length : "?"} → ${r2 ? r2.wuensche.length : "?"}`,
      ok: !f && !!mitWunsch && mitWunsch.wuensche.length === vorher + 1 && !!r2 && r2.wuensche.length === vorher, details: l.beo.nehmen() });
    f = "";
    try { await main.getByRole("button", { name: "Wunschphase schließen" }).click(); await ruhe(l.page); } catch (e) { f = fehlerText(e); }
    const r3 = await abwarten(runde, (r) => r && r.phase !== "offen");
    await pruefe(l.page, "J7-runde-zu", { bereich: "Urlaubsrunde", route: "Jahresurlaubsrunde › Wunschphase schließen", rolle: "leitung", viewport: "1440",
      erwartet: "Wunschphase geschlossen", tatsaechlich: f || `Server: ${r3 ? r3.phase : "?"}`, ok: !f && !!r3 && r3.phase === "geschlossen", details: l.beo.nehmen() });
    await l.ctx.close();
  });

  test("J8 Ausgleich planen, nur lesen (P21)", async ({ browser }) => {
    const k = await seite(browser, Z.A.codes.leitung);
    const { page } = k;
    const main = page.locator("main").first();
    let f = "", sicht = "", blatt = "";
    try {
      await ansicht(page, "Prüfung", "Abrechnungsdaten");
      await main.getByRole("tab", { name: "Freizeitausgleich" }).click();
      await ruhe(page);
      sicht = text(await main.textContent());
      const knopf = main.getByRole("button", { name: "Freischicht planen" });
      if (await knopf.count()) {
        await knopf.first().click();
        const d = page.getByRole("dialog", { name: /^Freizeitausgleich · / });
        await d.waitFor({ timeout: 8000 });
        blatt = text(await d.textContent());
        await page.keyboard.press("Escape");   // nicht übernehmen
      }
    } catch (e) { f = fehlerText(e); }
    const geladen = /Konten mit Ausgleichsbedarf/.test(sicht) && /Über der Ausgleichsgrenze/.test(sicht);
    await pruefe(page, "J8-ausgleich", { bereich: "Ausgleich", route: "Prüfung › Abrechnungsdaten › Ausgleich (Freischicht planen nur ansehen)", rolle: "leitung", viewport: "1440",
      erwartet: "Übersicht lädt; bei Bedarf Vorschlag „Geeignete Tage“, nichts übernommen",
      tatsaechlich: f || `${geladen ? "Übersicht da" : "Übersicht fehlt"}; ${blatt ? `Vorschlag: ${/Geeignete Tage/.test(blatt) ? "Geeignete Tage" : blatt.slice(0, 80)}` : /Alle Konten im Rahmen/.test(sicht) ? "kein Konto über der Grenze (kein Vorschlag zu sehen)" : "?"}`,
      ok: !f && geladen && (!blatt || /Geeignete Tage/.test(blatt)), bild: await bild(page, "J8-ausgleich-1440"), details: k.beo.nehmen() });
    await k.ctx.close();
  });

  test("J10 Stundenkonto der Beschäftigten: Hinweis passt zum Vorzeichen (Anliegen, nur lesen)", async ({ browser }) => {
    const k = await seite(browser, Z.A.codes.mitarbeiter, TELEFON);
    let f = "", t = "";
    try {
      await reiter(k.page, "Anliegen");
      t = text(await k.page.locator("main").first().textContent());
      t = t.slice(t.indexOf("Mein Stundenkonto"));
    } catch (e) { f = fehlerText(e); }
    const g = t.match(/Mein Stundenkonto\s*([+−-])\s*([\d.]+,\d)/);
    const minus = !!g && g[1] !== "+";
    const ueberText = /über der vereinbarten Grenze/.test(t) && /Freizeitausgleich/.test(t);
    await pruefe(k.page, "J10-konto", { bereich: "Stundenkonto", route: "Anliegen › Mein Stundenkonto", rolle: "mitarbeiter", viewport: "390",
      erwartet: "bei Minusstunden jenseits der Grenze kein Hinweis „über der Grenze … Freizeitausgleich“",
      tatsaechlich: f || `Konto ${g ? `${g[1]}${g[2]} h` : "?"}; Hinweis: „${(t.match(/Dein Konto[^.]*\.[^.]*\./) || ["keiner"])[0]}“`,
      ok: !f && !!g && !(minus && ueberText), bild: await bild(k.page, "J10-konto-390"), details: k.beo.nehmen() });
    await k.ctx.close();
  });

  test("J9 F-1 Sofortweg: Tour schließen, dann Einteilung heute (Planung)", async ({ browser }) => {
    const p = await zweite();
    test.skip(!p, "keine zweite Beschäftigte im Prüfbetrieb");
    test.skip((await serverAbw(p.id, H)) !== undefined, "zweite Beschäftigte hat heute schon eine Abweichung — nicht anfassen");
    const frueh = await dienstName("F");
    const k = await seite(browser, Z.A.codes.planer);
    const { page } = k;
    const konflikte = [];
    page.on("response", (r) => { if (r.status() === 409) konflikte.push(`${r.request().method()} ${new URL(r.url()).pathname}`); });
    const planer = async () => (await mandant("planer")).personen.find((x) => x.rolle === "planer");
    let f = "", tourOffen = false;
    try {
      await ansicht(page, "Heute", "Ablauf");
      await page.getByRole("button", { name: "Rundgang starten" }).click();
      tourOffen = await page.getByRole("button", { name: "Überspringen", exact: true }).first().waitFor({ timeout: 10000 }).then(() => true).catch(() => false);
      await abwarten(async () => ((await planer()) || {}).tour, (t) => t && t.offen === true, 10000);
      /* Tour schließen (der PUT wartet im Zeitgeber der Speicherung) und SOFORT, ohne auf das Netz zu warten, in den
         Personaleinsatz: Frühdienst wählen, Zelle von heute setzen (der laufende Monat ist die Vorgabe der Ansicht). */
      await page.getByRole("button", { name: "Überspringen", exact: true }).first().click();
      await page.locator(".bereiche .bpille", { hasText: "Planen" }).first().click();
      await page.locator(".unterleiste .utab").filter({ hasText: /^Personaleinsatz(\s*\d+)?$/ }).first().click();
      await page.getByRole("button", { name: "F", exact: true }).click();
      await zelleVon(page, p, H).click();
    } catch (e) { f = fehlerText(e); }
    await page.waitForTimeout(4000);
    const abw = await abwarten(() => serverAbw(p.id, H, "planer"), (v) => v === "F", 15000);
    const t = (await planer()) || {};
    const gleichzeitig = await page.getByText(/Gleichzeitig bearbeitet/).count();
    await pruefe(page, "J9-f1", { bereich: "Speichern (F-1)", route: `Heute › Ablauf › Rundgang starten; Personaleinsatz › Tour schließen → sofort ${p.nachname} heute → F`, rolle: "planer", viewport: "1440",
      erwartet: "kein „Gleichzeitig bearbeitet“, kein 409; Server: Tour zu, Einteilung heute = F",
      tatsaechlich: f || `Tour gestartet ${tourOffen}; Meldung „Gleichzeitig bearbeitet“ ${gleichzeitig}×; 409: ${konflikte.join(", ") || "keine"}; Server: tour.offen ${t.tour && t.tour.offen}, Einteilung ${JSON.stringify(abw)}`,
      ok: !f && tourOffen && gleichzeitig === 0 && !konflikte.length && abw === "F" && !!t.tour && t.tour.offen === false,
      bild: await bild(page, "J9-f1-1440"), details: k.beo.nehmen() });
    /* Rücknahme */
    f = "";
    try { await einsatzEntfernen(page, p, H, "planer"); } catch (e) { f = fehlerText(e); }
    const rest = await serverAbw(p.id, H, "planer");
    await pruefe(page, "J9-zurueck", { bereich: "Speichern (F-1)", route: `Personaleinsatz › ${p.nachname} heute zurück`, rolle: "planer", viewport: "1440",
      erwartet: `keine Abweichung mehr (${frueh} entfernt)`, tatsaechlich: f || `Server: ${JSON.stringify(rest)}`, ok: !f && rest === undefined, details: k.beo.nehmen() });
    await k.ctx.close();
  });
});
