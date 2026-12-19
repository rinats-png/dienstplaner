/* ==========================================================================
   LIVE-ABLÄUFE, DRITTE REIHE (W30, 2026-12-03) — nur in Prüfbetrieb A aus der Zugangsdatei, KEIN Selbststart.
   Rahmen wie ablaeufe.live.mjs und ablaeufe-2.live.mjs (e2e/live/live-umgebung.mjs, live-browser.mjs). Ergänzt die
   Punkte der Liveprüfliste (docs/acc45/LIVEPRUEFLISTE.md), die ablaeufe.live.mjs (W9, A1–A10) im Prüfbetrieb A der
   Produktion nicht oder nicht mehr trifft:

   K1 R7  Stempeln am Telefon mit emuliertem Standort. Die Beschäftigte aus dem Selbststart hat heute schon einen
          Stempel (W1, abnahme-d0c5345 W9-B6) — A2 kann nicht noch einmal einstempeln. Darum stempelt die zweite
          Beschäftigte („Pruefperson-…“, ohne Adresse) mit einem Wegwerfzugang aus einem Einladungslink (nur Link, keine
          Mail; wie ablaeufe-2 J6). Vorher teilt die Leitung sie heute im Frühdienst ein; danach wird der Code gesperrt.
   K2 P10 Sondereinsatz anlegen und mit der Rückfrage „Sondereinsatz löschen“ wieder löschen (A8 sucht noch den Knopf
          „Löschen“ am geöffneten Einsatz; seit Befund 7 steht er in der Zeile, Name „Sondereinsatz „…“ am … löschen“).
   K3 P21 Ausgleich planen vollständig: die zweite Beschäftigte über die Ausgleichsgrenze bringen (erfundene Zeiten:
          Wochenstunden 1, sieben Frühdienste im laufenden Monat), Prüfung › Abrechnungsdaten › Freizeitausgleich zeigt
          das Konto, „Freischicht planen“ öffnet den Vorschlag „Geeignete Tage“, eine Freischicht wird eingetragen und
          über die Personalakte (Abwesenheit „Löschen“) zurückgenommen; danach Dienste und Wochenstunden zurück.
   K4 B2  Auskunft nach Art. 15 als JSON ausgewertet. A5 (W9) prüft „kein anderer Name im ganzen Text“ und schlägt im
          Prüfbetrieb A der Produktion an, weil eine Mitteilung AN die Beschäftigte die Person nennt, die ihr Tauschgesuch
          übernehmen will (aus ablaeufe-2 J6). Das ist gewollt (empfangene Mitteilung, dieselbe wie in der App); K4 lässt
          Dritte nur in Mitteilungen an die Person und in ihren eigenen Anträgen zu.

   Lokal erprobt gegen server.mjs (CENTRIC_LIVE_BASIS=http://127.0.0.1:<port>, CENTRIC_LIVE_BESTAETIGT=127.0.0.1) mit den
   Schaltern der Produktion (docs/CENTRIC-STAND.md), nach ablaeufe.live.mjs A1 (Monat freigegeben). Alles trägt
   „LIVEPRUEF-<Lauf>“; nichts Destruktives (kein Lohnexport, kein Löschlauf, keine Mail, kein Betreiberbereich).
   Bei jeder Abweichung ein ARIA-Schnappschuss nach <AUSGABE>/aria/W30-<probe>.txt.
   ========================================================================== */
import { test, expect } from "@playwright/test";
import { mkdirSync, writeFileSync, readFileSync } from "node:fs";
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
const ym = (iso) => iso.slice(0, 7);
const kurz = (iso) => `${iso.slice(8, 10)}.${iso.slice(5, 7)}.`;
const MONATE = ["Januar", "Februar", "März", "April", "Mai", "Juni", "Juli", "August", "September", "Oktober", "November", "Dezember"];
const fehlerText = (e) => maskieren(String(e && e.message).split("\n")[0]).slice(0, 180);
const rx = (s) => String(s).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const wochentag = (iso) => new Date(`${iso}T12:00:00Z`).getUTCDay();

/* ------------------------------- Hilfen ---------------------------------- */
const tok = {};
async function als(rolle) { if (!tok[rolle]) tok[rolle] = await token(Z.A.codes[rolle]); return tok[rolle]; }
async function mandant(rolle = "leitung") { const g = await api("/api/bestand", { token: await als(rolle) }); return g.bestand.mandanten[0]; }
async function beschaeftigte() {
  const m = await mandant();
  return m.personen.find((p) => p.rolle === "mitarbeiter" && p.imSchichtdienst !== false && /bitte umbenennen/.test(p.nachname || ""))
    || m.personen.find((p) => p.rolle === "mitarbeiter" && p.imSchichtdienst !== false);
}
/** Zweite Beschäftigte: synthetische „Pruefperson-…“ mit Eintritt vor dem Monatsersten (wie ablaeufe-2.live.mjs). */
async function zweite() {
  const m = await mandant();
  const ma = await beschaeftigte();
  const ersterDesMonats = `${ym(H)}-01`;
  return m.personen.find((p) => p.id !== ma.id && p.rolle === "mitarbeiter" && /^Pruefperson-/.test(p.nachname || ""))
    || m.personen.find((p) => p.id !== ma.id && p.rolle === "mitarbeiter" && p.eintritt && p.eintritt <= ersterDesMonats && !/^LIVEPRUEF/.test(p.nachname || ""));
}
async function abwarten(fn, ziel, ms = 20000) { const bis = Date.now() + ms; let v; do { v = await fn(); if (ziel(v)) return v; await warte(800); } while (Date.now() < bis); return v; }
async function bild(page, name) { const p = bildPfad(`W30-${name}`); await page.screenshot({ path: p, fullPage: false }).catch(() => {}); return p; }
async function schnapp(page, name) {
  const ordner = path.join(AUSGABE(), "aria");
  mkdirSync(ordner, { recursive: true, mode: 0o700 });
  const s = await page.locator("body").ariaSnapshot().catch((e) => `(kein Schnappschuss: ${e.message})`);
  writeFileSync(path.join(ordner, `W30-${name}.txt`), maskieren(s), { mode: 0o600 });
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
/** Mehrere Tage eines Monats im Personaleinsatz auf ein Kürzel setzen (eine Navigation; je Zelle höchstens drei Klicks). */
async function einsaetzeSetzen(page, person, tage, kuerzel, ziel) {
  await ansicht(page, "Planen", "Personaleinsatz");
  await zuMonat(page, tage[0]);
  await page.getByRole("button", { name: kuerzel, exact: true }).click();
  for (const d of tage) {
    const zelle = zelleVon(page, person, d);
    for (let i = 0; i < 3; i++) {
      const l = await zelle.getAttribute("aria-label");
      if (l.endsWith(`: ${ziel}`)) break;
      await zelle.click();
      await page.waitForTimeout(500);
    }
  }
}
/** Einteilungen zurück auf den Sollplan: je Tag klicken, bis der Server keine Abweichung mehr hat (höchstens drei Mal). */
async function einsaetzeEntfernen(page, person, tage) {
  await ansicht(page, "Planen", "Personaleinsatz");
  await zuMonat(page, tage[0]);
  for (const d of tage) {
    const zelle = zelleVon(page, person, d);
    for (let i = 0; i < 3 && await serverAbw(person.id, d) !== undefined; i++) {
      const vorher = await serverAbw(person.id, d);
      await zelle.click();
      await abwarten(() => serverAbw(person.id, d), (v) => v !== vorher, 10000);
    }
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
/** Personalakte einer Person öffnen (Team › Personal › „Nachname, …“). */
async function akteOeffnen(page, person) {
  await ansicht(page, "Team", "Personal");
  await page.getByRole("button", { name: new RegExp(`^${rx(person.nachname)},`) }).first().click();
  await ruhe(page);
}
async function akteSchliessen(page) {
  await page.keyboard.press("Escape").catch(() => {});
  const zu = page.getByRole("button", { name: /^(Fertig|Schließen)$/ }).first();
  if (await zu.isVisible().catch(() => false)) await zu.click().catch(() => {});
  await ruhe(page);
}
/** Wegwerfzugang der Person über einen Einladungslink (nur Link, keine Mail; wie ablaeufe-2 J6). Liefert den Code oder "". */
async function wegwerfzugang(browser, person) {
  const l = await seite(browser, Z.A.codes.leitung);
  let link = "", code = "", f = "";
  try {
    await ansicht(l.page, "Team", "Personal");
    const wahl = l.page.getByRole("combobox", { name: "Person für die Einladung" });
    const opt = await wahl.locator("option", { hasText: person.nachname }).first().getAttribute("value");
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
  probe({ bereich: "Zugang", route: "Team › Personal › Einladung (Link) › Einlösen", rolle: "leitung → zweite Beschäftigte", viewport: "1440/390",
    erwartet: "Wegwerfcode der zweiten Person (ohne Mail)", tatsaechlich: f || (code ? "Code erhalten" : "kein Code"), ok: !f && !!code });
  return code;
}
async function zugangSperren(code) {
  await warte();
  const sp = await api("/api/zugang-sperren", { methode: "POST", token: await als("leitung"), rumpf: { code } });
  await warte();
  const an = await api("/api/anmelden", { methode: "POST", rumpf: { zugangscode: code } });
  probe({ bereich: "Zugang", route: "POST /api/zugang-sperren (Wegwerfcode der zweiten Person) → Anmeldung", rolle: "leitung", erwartet: "Sperre 200, Anmeldung abgewiesen",
    tatsaechlich: `Sperre ${sp.status}, Anmeldung ${an.status}`, ok: sp.status === 200 && an.status >= 400 && !an.token });
}

test.describe("Live-Abläufe, dritte Reihe, im Prüfbetrieb A (W30)", () => {
  test.beforeAll(async () => {
    test.skip(!Z.A || !Z.A.codes.leitung || !Z.A.codes.mitarbeiter, "Prüfbetrieb A mit Leitungs- und Beschäftigtencode fehlt");
    const m = await mandant();
    expect(betriebGeprueft({ mandanten: [m] }), "Schreibschutz: nur Prüfbetriebe").toBe(true);
  });

  test("K1 Stempeln am Telefon mit Standort, zweite Beschäftigte (R7)", async ({ browser }) => {
    const zw = await zweite();
    test.skip(!zw, "keine zweite Beschäftigte im Prüfbetrieb");
    test.skip(!!zw.email, "zweite Beschäftigte hat eine E-Mail-Adresse — keine Einladung (nur Link ohne Mail erlaubt)");
    test.skip(!!((await mandant()).einstempeln || {})[`${zw.id}|${H}`], "zweite Beschäftigte hat heute schon einen Stempel");
    /* (a) Leitung: Frühdienst heute, Monat freigegeben (sonst kein „Dein Dienst heute“) */
    const l = await seite(browser, Z.A.codes.leitung);
    let f = "";
    try {
      if ((await serverAbw(zw.id, H)) !== "F") await einsaetzeSetzen(l.page, zw, [H], "F", await dienstName("F"));
      if (!((await mandant()).freigaben || {})[ym(H)]) await freigeben(l.page, H);
    } catch (e) { f = fehlerText(e); }
    const vor = await abwarten(async () => ({ abw: await serverAbw(zw.id, H), fr: !!((await mandant()).freigaben || {})[ym(H)] }), (v) => v.abw === "F" && v.fr);
    await pruefe(l.page, "K1-einteilung", { bereich: "Zeiterfassung", route: `Personaleinsatz › ${zw.nachname} heute → F; Monat ${ym(H)} freigegeben`, rolle: "leitung", viewport: "1440",
      erwartet: "Server: Einteilung heute F, Monat freigegeben", tatsaechlich: f || JSON.stringify(vor), ok: !f && vor.abw === "F" && vor.fr, details: l.beo.nehmen() });
    await l.ctx.close();
    /* (b) Zugang der zweiten Person (Einladungslink) */
    const code = await wegwerfzugang(browser, zw);
    test.skip(!code, "kein Zugang der zweiten Person");
    /* (c) Stempeln am Telefon, Standort emuliert (Frankfurt, synthetisch) */
    const k = await neuerKontext(browser, TELEFON);
    await k.ctx.grantPermissions(["geolocation"], { origin: BASIS });
    await k.ctx.setGeolocation({ latitude: 50.1109, longitude: 8.6821, accuracy: 20 });
    await anmeldenUI(k.page, code);
    k.beo.nehmen();
    const { page } = k;
    const dienst = page.locator('section[aria-label="Dein Dienst heute"]');
    const stempel = async () => ((await mandant()).einstempeln || {})[`${zw.id}|${H}`];
    f = "";
    try {
      await reiter(page, "Heute");
      await dienst.waitFor({ timeout: 15000 });
      await dienst.getByRole("button", { name: "Einstempeln" }).click();
      await expect(dienst.getByText(/Eingestempelt \d\d:\d\d/)).toBeVisible({ timeout: 20000 });
    } catch (e) { f = fehlerText(e); }
    const st1 = await abwarten(stempel, (v) => !!(v && v.start));
    await pruefe(page, "K1-einstempeln", { bereich: "Zeiterfassung", route: "Heute › Dein Dienst heute › Einstempeln", rolle: "mitarbeiter (zweite)", viewport: "390",
      erwartet: "„Eingestempelt hh:mm“, Server einstempeln[Person|heute].start gesetzt, Ort gespeichert",
      tatsaechlich: f || `Server: start ${st1 && st1.start}, Ort ${st1 && st1.ortStart ? "ja" : "nein"}, Markierungen ${JSON.stringify((st1 && st1.markierungen) || [])}`,
      ok: !f && !!(st1 && st1.start), bild: await bild(page, "K1-eingestempelt-390"), details: k.beo.nehmen() });
    await warte(1500);
    f = "";
    try {
      await dienst.getByRole("button", { name: /^(Ausstempeln|Ende trotzdem erfassen)$/ }).click();
      await expect(dienst.getByText("Dienst erfasst")).toBeVisible({ timeout: 20000 });
    } catch (e) { f = fehlerText(e); }
    const st2 = await abwarten(stempel, (v) => !!(v && v.ende));
    await pruefe(page, "K1-ausstempeln", { bereich: "Zeiterfassung", route: "Heute › Dein Dienst heute › Ausstempeln", rolle: "mitarbeiter (zweite)", viewport: "390",
      erwartet: "„Dienst erfasst“, Server einstempeln[Person|heute].ende gesetzt",
      tatsaechlich: f || `Server: ${st2 && st2.start}–${st2 && st2.ende}, Markierungen ${JSON.stringify((st2 && st2.markierungen) || [])}`,
      ok: !f && !!(st2 && st2.ende), bild: await bild(page, "K1-ausgestempelt-390"), details: k.beo.nehmen() });
    await k.ctx.close();
    await zugangSperren(code);
  });

  test("K2 Sondereinsatz anlegen und mit Rückfrage löschen (P10)", async ({ browser }) => {
    const { ctx, page, beo } = await seite(browser, Z.A.codes.leitung);
    const main = page.locator("main").first();
    const tag = tagPlus(H, 20);
    const zahl = async () => { const t = text(await main.innerText()); const g = t.match(/Sondereinsätze (\d+) im Zeitraum/); return g ? Number(g[1]) : NaN; };
    const imBestand = async () => ((await mandant()).sondereinsaetze || []).find((s) => s.bezeichnung === KENNUNG);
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
    const s1 = await abwarten(imBestand, Boolean, 10000);
    await pruefe(page, "K2-anlegen", { bereich: "Sondereinsätze", route: "Planen › Sondereinsätze › Einsatz anlegen", rolle: "leitung", viewport: "1440",
      erwartet: "Kennzahl +1, Einsatz im Bestand", tatsaechlich: f || `Zahl ${vorher} → ${nachher}, Server: ${s1 ? "vorhanden" : "fehlt"}`,
      ok: !f && nachher === vorher + 1 && !!s1, bild: await bild(page, "K2-angelegt-1440"), details: beo.nehmen() });
    f = "";
    let frage = "", weg = NaN;
    try {
      await main.getByRole("button", { name: `Sondereinsatz „${KENNUNG}“ am ${tag.slice(8)}.${tag.slice(5, 7)}.${tag.slice(0, 4)} löschen` }).click();
      const dlg = page.getByRole("dialog", { name: "Sondereinsatz löschen" });
      await dlg.waitFor({ timeout: 8000 });
      frage = text(await dlg.innerText()).slice(0, 120);
      await dlg.getByRole("button", { name: "Löschen", exact: true }).click();
      await ruhe(page);
      weg = await zahl();
    } catch (e) { f = fehlerText(e); }
    const s2 = await abwarten(imBestand, (v) => !v, 10000);
    await pruefe(page, "K2-loeschen", { bereich: "Sondereinsätze", route: "Planen › Sondereinsätze › Löschen › Rückfrage „Sondereinsatz löschen“ › Löschen", rolle: "leitung", viewport: "1440",
      erwartet: "Rückfrage nennt Einsatz und Tag; danach Kennzahl wieder −1, nicht mehr im Bestand",
      tatsaechlich: f || `Rückfrage „${frage}“; Zahl ${nachher} → ${weg}; Server: ${s2 ? "noch da" : "entfernt"}`,
      ok: !f && frage.includes(KENNUNG) && weg === vorher && !s2, bild: await bild(page, "K2-geloescht-1440"), details: beo.nehmen() });
    await ctx.close();
  });

  test("K3 Ausgleich planen: Konto über der Grenze, Freischicht eintragen und zurücknehmen (P21)", async ({ browser }) => {
    const p = await zweite();
    test.skip(!p, "keine zweite Beschäftigte im Prüfbetrieb");
    const m0 = await mandant();
    const wsVorher = p.wochenstunden;
    const grenze = (m0.einstellungen || {}).ausgleichGrenze || 40;
    /* Sieben Werktage ab dem nächsten Montag nach heute + 3 (im laufenden Monat; ohne vorhandene Abweichung). */
    const tage = [];
    for (let d = tagPlus(H, 4); tage.length < 7 && ym(d) === ym(H); d = tagPlus(d, 1))
      if (![0, 6].includes(wochentag(d)) && (m0.abweichungen || {})[`${p.id}|${d}`] === undefined) tage.push(d);
    test.skip(tage.length < 6, `zu wenige freie Werktage im ${ym(H)} für erfundene Dienste`);
    const frueh = await dienstName("F");
    const { ctx, page, beo } = await seite(browser, Z.A.codes.leitung);
    const main = page.locator("main").first();
    /* (a) Erfundene Zeiten: Wochenstunden 1 (Soll fast 0), Frühdienste an den Tagen */
    let f = "";
    try {
      await akteOeffnen(page, p);
      await page.getByLabel("Wochenstunden").fill("1");
      await page.waitForTimeout(600);
      await akteSchliessen(page);
      await einsaetzeSetzen(page, p, tage, "F", frueh);
    } catch (e) { f = fehlerText(e); }
    const vor = await abwarten(async () => { const m = await mandant(); return { ws: m.personen.find((x) => x.id === p.id).wochenstunden, f: tage.filter((d) => (m.abweichungen || {})[`${p.id}|${d}`] === "F").length }; },
      (v) => v.ws === 1 && v.f === tage.length);
    await pruefe(page, "K3-vorbereitung", { bereich: "Ausgleich", route: `Personalakte › Wochenstunden 1; Personaleinsatz › ${tage.length}× F (${tage.map(kurz).join(" ")})`, rolle: "leitung", viewport: "1440",
      erwartet: `Server: Wochenstunden 1, ${tage.length} Frühdienste`, tatsaechlich: f || JSON.stringify(vor), ok: !f && vor.ws === 1 && vor.f === tage.length, details: beo.nehmen() });
    /* (b) Abrechnungsdaten › Freizeitausgleich: Konto über der Grenze, Freischicht planen */
    f = "";
    let zeile = "", blatt = "", tag = "";
    const ausgleich = async () => ((await mandant()).abwesenheiten || []).find((a) => a.personId === p.id && a.art === "ausgleich");
    const ausgleichVorher = await ausgleich();
    try {
      await ansicht(page, "Planen", "Monatsplan");
      await zuMonat(page, H);
      await ansicht(page, "Prüfung", "Abrechnungsdaten");
      await main.getByRole("tab", { name: "Freizeitausgleich" }).click();
      await ruhe(page);
      const z = main.locator(".row").filter({ hasText: `${p.nachname}, ${p.vorname}` }).first();
      zeile = text(await z.innerText());
      await z.getByRole("button", { name: "Freischicht planen" }).click();
      const d = page.getByRole("dialog", { name: new RegExp(`^Freizeitausgleich · .*${rx(p.nachname)}`) });
      await d.waitFor({ timeout: 8000 });
      blatt = text(await d.innerText());
      await bild(page, "K3-vorschlag-1440");
      /* eine Freischicht an einem Tag, den die Besetzung trägt (sonst am ersten vorgeschlagenen) */
      const karten = d.locator(".karte").filter({ has: page.getByRole("button", { name: "Freischicht", exact: true }) });
      const traegt = karten.filter({ hasText: "Besetzung trägt es" });
      const wahl = (await traegt.count()) ? traegt.first() : karten.first();
      tag = text(await wahl.innerText()).slice(0, 20);
      await wahl.getByRole("button", { name: "Freischicht", exact: true }).click();
      await ruhe(page);
    } catch (e) { f = fehlerText(e); }
    const a1 = await abwarten(ausgleich, (v) => !!v && v !== ausgleichVorher);
    const ueber = zeile.match(/([\d.,]+) h über der Grenze/);
    await pruefe(page, "K3-freischicht", { bereich: "Ausgleich", route: "Prüfung › Abrechnungsdaten › Freizeitausgleich › Freischicht planen › Freischicht", rolle: "leitung", viewport: "1440",
      erwartet: `Konto über der Grenze (${grenze} h) in der Liste; Blatt „Geeignete Tage“ mit Konto und nötigen Freischichten; Freischicht als Abwesenheit „ausgleich“ gespeichert`,
      tatsaechlich: f || `Zeile „${zeile.slice(0, 90)}“; Blatt: ${/Geeignete Tage/.test(blatt) ? "Geeignete Tage" : "?"}, ${(blatt.match(/Freischichten nötig\s*\d+/) || ["?"])[0]}; gewählt „${tag}“; Server: ${a1 ? `${a1.art} ${a1.von}` : "keine"}`,
      ok: !f && !!ueber && /Geeignete Tage/.test(blatt) && /Stundenkonto/.test(blatt) && !!a1 && a1.art === "ausgleich", bild: await bild(page, "K3-freischicht-1440"), details: beo.nehmen() });
    /* (c) Zurücknehmen: Freischicht in der Personalakte löschen */
    f = "";
    try {
      await akteOeffnen(page, p);
      const karte = page.locator(".karte").filter({ hasText: "Freizeitausgleich" }).filter({ has: page.getByRole("button", { name: "Löschen", exact: true }) }).first();
      await karte.getByRole("button", { name: "Löschen", exact: true }).click();
      await ruhe(page);
    } catch (e) { f = fehlerText(e); }
    const a2 = await abwarten(async () => ((await mandant()).abwesenheiten || []).find((a) => a1 && a.id === a1.id), (v) => !v);
    await pruefe(page, "K3-freischicht-zurueck", { bereich: "Ausgleich", route: "Team › Personal › Personalakte › Abwesenheiten › Freizeitausgleich › Löschen", rolle: "leitung", viewport: "1440",
      erwartet: "Freischicht entfernt", tatsaechlich: f || (a2 ? "noch da" : "entfernt"), ok: !f && !a2, details: beo.nehmen() });
    /* (d) Erfundene Zeiten zurück: Wochenstunden wie vorher, Frühdienste entfernt */
    f = "";
    try {
      await page.getByLabel("Wochenstunden").fill(String(wsVorher));
      await page.waitForTimeout(600);
      await akteSchliessen(page);
      await einsaetzeEntfernen(page, p, tage);
    } catch (e) { f = fehlerText(e); }
    const nach = await abwarten(async () => { const m = await mandant(); return { ws: m.personen.find((x) => x.id === p.id).wochenstunden, rest: tage.filter((d) => (m.abweichungen || {})[`${p.id}|${d}`] !== undefined).length }; },
      (v) => v.ws === wsVorher && v.rest === 0);
    await pruefe(page, "K3-zurueck", { bereich: "Ausgleich", route: "Personalakte › Wochenstunden zurück; Personaleinsatz › Frühdienste entfernen", rolle: "leitung", viewport: "1440",
      erwartet: `Wochenstunden ${wsVorher}, keine Abweichung an den ${tage.length} Tagen`, tatsaechlich: f || JSON.stringify(nach), ok: !f && nach.ws === wsVorher && nach.rest === 0, details: beo.nehmen() });
    await ctx.close();
  });

  test("K4 Auskunft nach Art. 15: Dritte nur in eigenen Mitteilungen und eigenen Anträgen (B2)", async ({ browser }) => {
    const ma = await beschaeftigte();
    const m = await mandant();
    const andere = m.personen.filter((p) => p.id !== ma.id && p.rolle !== "leitung");
    const { ctx, page, beo } = await seite(browser, Z.A.codes.leitung);
    let f = "", datei = "", json = null;
    try {
      await ansicht(page, "Verwaltung", "Datenschutz");
      const auswahl = page.getByRole("combobox", { name: "Person für die Datenauskunft" });
      const opt = (await auswahl.locator("option").allInnerTexts()).find((o) => o.includes(ma.nachname));
      await auswahl.selectOption({ label: opt });
      const [dl] = await Promise.all([page.waitForEvent("download", { timeout: 30000 }), page.getByRole("button", { name: "Auskunft erzeugen" }).click()]);
      datei = dl.suggestedFilename();
      json = JSON.parse(readFileSync(await dl.path(), "utf8"));
    } catch (e) { f = fehlerText(e); }
    /* Fundstellen anderer Personen (Name oder Kennung) mit Pfad. A5 (W9) verlangt „keine anderen Beschäftigten“ im
       ganzen Text; die Auskunft enthält aber bewusst die Mitteilungen AN die Person (Art. 15: empfangene Mitteilungen,
       dieselben, die sie in der App sieht) und ihre eigenen Anträge samt Meldungen anderer (sicht.mjs zeigt sie der
       Antragstellerin ebenso). Erlaubt sind Dritte deshalb nur dort; überall sonst ist eine Fundstelle ein Befund. */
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
    const verboten = funde.filter((x) => !erlaubt(x.pfad));
    const text_ = json ? JSON.stringify(json) : "";
    await pruefe(page, "K4-auskunft", { bereich: "Datenschutz", route: "Verwaltung › Datenschutz › Datenauskunft nach Artikel 15 (JSON auswerten)", rolle: "leitung", viewport: "1440",
      erwartet: "JSON der Person (Name, Stempel von heute); andere Personen nur in Mitteilungen an sie und in ihren eigenen Anträgen",
      tatsaechlich: f || `Datei ${datei}; Person genannt: ${text_.includes(ma.nachname) ? "ja" : "nein"}; Stempel ${H}: ${text_.includes(H) ? "ja" : "nein"}; Fundstellen Dritter: ${funde.map((x) => `${x.pfad.replace(/\[\d+\]/g, "[]")} (${x.rolle})`).join(", ") || "keine"}; davon unzulässig: ${verboten.length}`,
      ok: !f && !!json && text_.includes(ma.nachname) && text_.includes(H) && verboten.length === 0, bild: await bild(page, "K4-datenschutz-1440"), details: beo.nehmen() });
    await ctx.close();
  });
});
