/* ==========================================================================
   LIVE-ABLÄUFE, FÜNFTE REIHE (W32, 2026-12-03) — nur in Prüfbetrieb A aus der Zugangsdatei, KEIN Selbststart.
   Rahmen wie ablaeufe-4.live.mjs (e2e/live/live-umgebung.mjs, live-browser.mjs). Punkte der Liveprüfliste
   (docs/acc45/LIVEPRUEFLISTE.md), die bisher nur teilweise live geprüft sind:

   P1 R1 + S2  Prüfung ArbZG und Schutzvorschriften im Prüfmonat (übernächster Monat, nicht freigegeben), Leitung im Personaleinsatz:
          (a) Ruhezeit: Nacht, am Folgetag Früh bei der Pruefperson → Server sperrt mit der Regel (Ruhezeit), nichts gespeichert;
          (b) Sonntag und Mutterschutz: Früh am Sonntag bei der Person mit Mutterschutz (nur Nacht-Einwilligung) → Sperre MuSchG § 6;
          (c) Höchstarbeitszeit: vorübergehende Dienstart „LIVEPRUEF-Lang-…“ (06–18 Uhr, 60 min Pause) an einem Mittwoch → Prüfung
              › Prüfung meldet „Über zehn Stunden“ mit § 3 ArbZG und Regel AZ-TAG-01; danach Einteilung und Dienstart entfernt;
          S2: jede Zellenänderung geht als Teilspeicherung (POST /api/bestand/teile), kein Voll-PUT.
   P2 R2  Untergrenzen: pflegesensitiven Bereich der Einheit wählen, Patientenzahl für heute (Tag) eintragen → Urteil je Schicht;
          Patientenzahl leeren, Bereich zurück auf „kein“.
   P3 R3  Lenkzeiten: Lenkzeit 660 min für heute bei der Pruefperson → Urteil der Tageszeile; leeren.
   P4 R10 Interne Vorgabe „LIVEPRUEF-Vorgabe-…“ (Zählregel) anlegen, testen, als nie aktiver Entwurf löschen.
   P5 R13/R14  Mit KI-Steuerung (Einrichtung durch die Leitung über die Oberfläche wie W31 M1, danach Rückbau):
          (a) Dienstart „LIVEPRUEF-Bedarf-…“ mit Bedarf 1 (Lücken), Muss-Vorgabe „LIVEPRUEF-Budget-…“: höchstens 1 dieser Dienste je
              Kalendermonat (Aggregat/Budget), getestet und aktiviert;
          (b) R14 Planvorschlag: Erfüllungsbericht wertet die Muss-Vorgaben (nicht mehr „keine Vorgabe aktiv“); Vorschlag verworfen;
          (c) Vorgabe deaktiviert (aktive Vorgaben lassen sich nur deaktivieren, nicht löschen);
          (d) R13 Verbessern: Pruefperson 7 × Früh in Folge (Grenze 6) → „Plan begutachten“ schlägt eine Ersetzung vor; Auswahl,
              Prüfung, Übernahme; Rücknahme über „Frühere Verbesserungen zurücknehmen“; Server wie vorher; die 7 Früh entfernt;
          (e) Rückbau: Modus AUS, Planer aus, Hauptschalter aus, Pause der Leitung gesetzt; Dienstart gelöscht.
   P6 S11 Leistungsnachweis für einen Tag mit Übergabe: Anmerkung „LIVEPRUEF-…“, Herunterladen (Textblatt), ohne Namen; kein Versand,
          nichts gespeichert.

   Lokal erprobt gegen server.mjs (CENTRIC_LIVE_BASIS=http://127.0.0.1:<port>, CENTRIC_LIVE_BESTAETIGT=127.0.0.1) mit den Schaltern der
   Produktion. Alles trägt „LIVEPRUEF-<Lauf>“; nichts Destruktives (kein Lohnexport, kein Löschlauf, keine Mail, kein Betreiberbereich,
   keine Freigabe, kein Sprachmodell). Bei jeder Abweichung ein ARIA-Schnappschuss nach <AUSGABE>/aria/W32-<probe>.txt.
   ========================================================================== */
import { test, expect } from "@playwright/test";
import { mkdirSync, writeFileSync, readFileSync } from "node:fs";
import path from "node:path";
import { VIEWPORTS, AUSGABE, BASIS, api, token, warte, maskieren, heuteIso, zugaengeLesen, betriebGeprueft, bildPfad } from "./live-umgebung.mjs";
import { probe, probenRahmen, ruhe, tourZu, text, anmeldenUI, neuerKontext } from "./live-browser.mjs";

const Z = zugaengeLesen();
const LAUF = (Date.parse(process.env.CENTRIC_LIVE_LAUFSTART || "") || Date.now()).toString(36).slice(-5);
const KENNUNG = `LIVEPRUEF-${LAUF}`;
const BREIT = VIEWPORTS[0];
probenRahmen();

const H = heuteIso();
const MONATE = ["Januar", "Februar", "März", "April", "Mai", "Juni", "Juli", "August", "September", "Oktober", "November", "Dezember"];
/* Prüfmonat: der übernächste Monat (wie ablaeufe-4.live.mjs), nie ein freigegebener. */
const ZM = (() => { const [y, m] = H.split("-").map(Number); return new Date(Date.UTC(y, m + 1, 1)).toISOString().slice(0, 7); })();
const ZIEL = `${MONATE[Number(ZM.slice(5)) - 1]} ${ZM.slice(0, 4)}`;
const wt = (iso) => new Date(`${iso}T12:00:00Z`).getUTCDay();               // 0 = Sonntag
const tagIm = (n) => `${ZM}-${String(n).padStart(2, "0")}`;
/** Erster Tag ab n im Prüfmonat mit Wochentag w. */
const ersterAb = (n, w) => { for (let i = n; i < n + 7; i++) if (wt(tagIm(i)) === w) return tagIm(i); return null; };
const RT1 = ersterAb(15, 1), RT2 = tagIm(Number(RT1.slice(8)) + 1);        // Montag, Dienstag (Ruhezeit)
const SO = ersterAb(8, 0);                                                    // Sonntag (Mutterschutz)
const LT = ersterAb(15, 3);                                                   // Mittwoch (über zehn Stunden)
/* Sieben Tage in Folge (Grenze maxFolge 6) ab dem ersten Dienstag; der siebte ist ein Montag. */
const FOLGE = (() => { const a = Number(ersterAb(1, 2).slice(8)); return Array.from({ length: 7 }, (_, i) => tagIm(a + i)); })();
const kurz = (iso) => `${iso.slice(8, 10)}.${iso.slice(5, 7)}.`;
const fehlerText = (e) => maskieren(String(e && e.message).split("\n")[0]).slice(0, 180);
const rx = (s) => String(s).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/* ------------------------------- Hilfen ---------------------------------- */
const tok = {};
async function als(rolle) { if (!tok[rolle]) tok[rolle] = await token(Z.A.codes[rolle]); return tok[rolle]; }
async function mandant(rolle = "leitung") { const g = await api("/api/bestand", { token: await als(rolle) }); return g.bestand.mandanten[0]; }
async function beschaeftigte() {
  const m = await mandant();
  return m.personen.find((p) => p.rolle === "mitarbeiter" && p.imSchichtdienst !== false && /bitte umbenennen/.test(p.nachname || ""))
    || m.personen.find((p) => p.rolle === "mitarbeiter" && p.imSchichtdienst !== false);
}
/** Synthetische „Pruefperson-…“ (wie ablaeufe-2/-3/-4). */
async function pruefperson() {
  const m = await mandant();
  return m.personen.find((p) => p.rolle === "mitarbeiter" && /^Pruefperson-/.test(p.nachname || "")) || await beschaeftigte();
}
/** Synthetische Person mit Mutterschutz aus F10 (funktionen.live.mjs): „LIVEPRUEF-Einwilligung-…“. */
async function schutzperson() {
  const m = await mandant();
  return m.personen.find((p) => p.mutterschutz === true && /^LIVEPRUEF-Einwilligung-/.test(p.nachname || "")) || null;
}
async function abwarten(fn, ziel, ms = 20000) { const bis = Date.now() + ms; let v; do { v = await fn(); if (ziel(v)) return v; await warte(800); } while (Date.now() < bis); return v; }
async function bild(page, name) { const p = bildPfad(`W32-${name}`); await page.screenshot({ path: p, fullPage: false }).catch(() => {}); return p; }
async function schnapp(page, name) {
  const ordner = path.join(AUSGABE(), "aria");
  mkdirSync(ordner, { recursive: true, mode: 0o700 });
  const s = await page.locator("body").ariaSnapshot().catch((e) => `(kein Schnappschuss: ${e.message})`);
  writeFileSync(path.join(ordner, `W32-${name}.txt`), maskieren(s), { mode: 0o600 });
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
const schl = (p, iso) => `${p.id}|${iso}`;
async function serverAbw(personId, iso) { const m = await mandant(); return (m.abweichungen || {})[`${personId}|${iso}`]; }
const zelleVon = (page, person, iso) => page.locator(`[role="button"][aria-label*="${person.nachname}"][aria-label*="am ${kurz(iso)}:"]`).first();
/** Werkzeug (Dienstkürzel) im Personaleinsatz wählen und eine Zelle setzen; bis der Server den Wert hat oder `bleibt` (abgewiesen) gilt. */
async function setzeZelle(page, person, iso, kuerzel, soll) {
  await page.getByRole("button", { name: kuerzel, exact: true }).first().click();
  const vorher = await serverAbw(person.id, iso);
  await zelleVon(page, person, iso).click();
  return abwarten(() => serverAbw(person.id, iso), (v) => v !== vorher || v === soll, 8000);
}
/** Eine Zelle zurück auf `alt` (Klick mit dem Werkzeug des aktuellen Dienstes nimmt ihn heraus). */
async function zelleZurueck(page, person, iso, alt, kuerzelVon) {
  for (let i = 0; i < 3 && (await serverAbw(person.id, iso)) !== alt; i++) {
    const v = await serverAbw(person.id, iso);
    const k = kuerzelVon(v);
    if (k) await page.getByRole("button", { name: k, exact: true }).first().click();
    await zelleVon(page, person, iso).click();
    await abwarten(() => serverAbw(person.id, iso), (x) => x !== v, 10000);
  }
  return serverAbw(person.id, iso);
}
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
/** Merkmal „Mutterschutz“ in der offenen Personalakte auf `an` stellen. */
async function mutterschutzAuf(page, an) {
  const s = page.getByRole("dialog").last().locator("label").filter({ hasText: /^Mutterschutz$/ }).getByRole("switch")
    .or(page.getByRole("dialog").last().getByRole("switch", { name: "Mutterschutz", exact: true })).first();
  if ((await s.getAttribute("aria-checked")) !== String(an)) await s.click();
  await expect(s).toHaveAttribute("aria-checked", String(an), { timeout: 10000 });
}
/** Hinweiszeile „Nicht gespeichert — <Person> am TT.MM.: <Regeltext>“ im Hauptbereich (W9-B7) oder "". */
async function sperrHinweis(page, iso) {
  const t = await page.locator("main").first().innerText().catch(() => "");
  return (t.match(new RegExp(`Nicht gespeichert —[^\\n]*am ${rx(kurz(iso))}:[^\\n]*`)) || [""])[0];
}
/** Zelle setzen, die eine sperrende Regel abweist: Hinweis lesen, Server prüfen, dann die markierte Zelle zurücknehmen (die Oberfläche
    behält eine abgewiesene Eingabe und nimmt sie beim nächsten Speichern mit, bis sie geändert oder zurückgenommen ist). */
async function abweisung(page, person, iso, kuerzelWahl, alt) {
  await page.getByRole("button", { name: kuerzelWahl, exact: true }).first().click();
  await zelleVon(page, person, iso).click();
  await expect.poll(() => sperrHinweis(page, iso), { timeout: 15000 }).not.toBe("");
  const hinweis = text(await sperrHinweis(page, iso));
  const b = await bild(page, `abweisung-${iso}`);
  await warte(1000);
  const server = await serverAbw(person.id, iso);
  let zurueck = false;
  for (let i = 0; i < 4 && !zurueck; i++) {
    if (!(await sperrHinweis(page, iso)) && (await serverAbw(person.id, iso)) === alt) { zurueck = true; break; }
    await zelleVon(page, person, iso).click();
    await page.waitForTimeout(1500);
  }
  return { hinweis, server, zurueck, bild: b };
}
async function seite(browser, code, vp = BREIT) {
  const k = await neuerKontext(browser, vp);
  await anmeldenUI(k.page, code);
  k.beo.nehmen();
  return k;
}
/** Schreibende Anfragen an /api/bestand… mitschreiben (S2: Teilspeicherung statt Voll-PUT). */
function schreibProtokoll(page) {
  const liste = [], gesamt = [];
  let phase = "zelle";
  page.on("request", (r) => {
    const u = new URL(r.url());
    if (u.origin !== BASIS || r.method() === "GET" || !/^\/api\/bestand/.test(u.pathname)) return;
    let teile = "";
    try { const j = JSON.parse(r.postData() || "{}"); teile = Array.isArray(j.teile) ? j.teile.map((t) => t && (t.name || t.teil || t.id || "?")).join("+") : Object.keys(j).join("+"); } catch { /* leer */ }
    const z = `${r.method()} ${u.pathname}${teile ? ` [${teile}]` : ""}`;
    liste.push(z); gesamt.push({ phase, z, t: Date.now() });
  });
  return { nehmen: () => liste.splice(0), alle: (ph) => gesamt.filter((x) => !ph || x.phase === ph).map((x) => x.z), phase: (ph) => { phase = ph; gesamt.push({ phase: "-", z: `Phase ${ph}`, t: Date.now() }); }, folge: () => gesamt.map((x) => `${x.t % 100000} ${x.phase}: ${x.z}`) };
}
const kiStand = async () => { const m = await mandant(); return (m.einstellungen || {}).kiSteuerung || null; };
const kiKurz = (s) => (s ? { frage: s.betriebsratFrage && s.betriebsratFrage.antwort, haupt: !!(s.betrieb && s.betrieb.an), pauseLeitung: !!(s.leitungPause && s.leitungPause.aktiv),
  pauseBR: !!(s.pause && s.pause.aktiv), planer: !!(s.planerSchalter && s.planerSchalter.an), modus: s.planerModus && s.planerModus.modus } : null);
const grundlagen = (page) => page.getByRole("region", { name: "Planer: Voraussetzungen im Betrieb" });
const steuerung = (page) => page.getByRole("region", { name: "Planer: Schalter und Betriebsmodus" });
/** Bis „Wird gespeichert …“ weg ist (Befund W31-B1: nie zwei Änderungen der Steuerung überlappen lassen). */
async function bestaetigt(page) { for (let i = 0; i < 120 && await page.getByText("Wird gespeichert …").count(); i++) await page.waitForTimeout(500); }
async function schalterAuf(page, region, name, an, feld) {
  const s = region.getByRole("switch", { name });
  if ((await s.getAttribute("aria-checked")) !== String(an)) await s.click();
  await abwarten(kiStand, (x) => kiKurz(x)[feld] === an, 20000);
  await bestaetigt(page);
  await expect(s).toHaveAttribute("aria-checked", String(an), { timeout: 15000 });
}
async function kiEinrichten(page, kiVorher) {
  await ansicht(page, "Verwaltung", "Einstellungen");
  const g = grundlagen(page);
  await g.waitFor({ timeout: 15000 });
  if (!kiVorher || !kiVorher.frage) {
    await g.getByRole("button", { name: "Ja", exact: true }).click();
    await abwarten(kiStand, (s) => !!(s && s.betriebsratFrage && s.betriebsratFrage.antwort === "ja"), 15000);
    await bestaetigt(page);
  }
  if (kiKurz(await kiStand()).pauseLeitung) {
    await g.getByRole("button", { name: "Pause der Leitung aufheben" }).click();
    await g.getByRole("group", { name: "Pause der Leitung aufheben" }).getByRole("button", { name: "Aufheben bestätigen" }).click();
    await abwarten(kiStand, (s) => !kiKurz(s).pauseLeitung, 15000);
    await bestaetigt(page);
  }
  await schalterAuf(page, g, "Intelligence für diesen Betrieb", true, "haupt");
  const st = steuerung(page);
  await schalterAuf(page, st, "Planer für diesen Betrieb", true, "planer");
  await st.getByRole("button", { name: "Auf Knopfdruck", exact: true }).click();
  await abwarten(kiStand, (s) => kiKurz(s).modus === "knopfdruck", 15000);
  await bestaetigt(page);
}
async function kiRueckbau(page) {
  await ansicht(page, "Verwaltung", "Einstellungen");
  const st = steuerung(page);
  if (kiKurz(await kiStand()).modus !== "aus") {
    await st.getByRole("button", { name: "AUS", exact: true }).click();
    await abwarten(kiStand, (s) => kiKurz(s).modus === "aus", 15000);
    await bestaetigt(page);
  }
  await schalterAuf(page, st, "Planer für diesen Betrieb", false, "planer");
  const g = grundlagen(page);
  await schalterAuf(page, g, "Intelligence für diesen Betrieb", false, "haupt");
  if (!kiKurz(await kiStand()).pauseLeitung) {
    await g.getByRole("button", { name: "Pause setzen" }).click();
    await abwarten(kiStand, (s) => kiKurz(s).pauseLeitung, 15000);
    await bestaetigt(page);
  }
}
async function monatsplanZiel(page) {
  await ansicht(page, "Planen", "Monatsplan");
  for (let i = 0; i < 4 && !(await page.locator("main h1").first().innerText()).includes(ZIEL); i++) {
    await page.locator("main").getByRole("group", { name: "Zeitraum wechseln" }).getByRole("button", { name: "Weiter" }).click();
    await ruhe(page);
  }
  if (!(await page.locator("main h1").first().innerText()).includes(ZIEL)) throw new Error(`Monat ${ZIEL} nicht erreicht`);
}
async function dienstartAnlegen(page, { name, kurzz, start, ende, pause, bedarf }) {
  await ansicht(page, "Verwaltung", "Dienstarten");
  await page.getByRole("button", { name: "Dienstart anlegen" }).click();
  const d = page.getByRole("dialog", { name: "Neue Dienstart" });
  await d.getByRole("textbox", { name: "Bezeichnung" }).fill(name);
  await d.getByRole("textbox", { name: "Kürzel" }).fill(kurzz);
  if (start) await d.getByLabel("Beginn").fill(start);
  if (ende) await d.getByLabel("Ende", { exact: true }).fill(ende);
  if (pause !== undefined) await d.getByRole("spinbutton", { name: "Pause in Minuten" }).fill(String(pause));
  if (bedarf !== undefined) for (const t of ["Mo – Do", "Freitag", "Samstag", "So / Feiertag"]) await d.getByRole("spinbutton", { name: t }).fill(String(bedarf));
  await d.getByRole("button", { name: "Speichern" }).click();
  await expect(d).toBeHidden();
  return abwarten(async () => ((await mandant()).dienstarten || []).find((x) => x.name === name), Boolean, 10000);
}
async function dienstartLoeschen(page, name) {
  await ansicht(page, "Verwaltung", "Dienstarten");
  const main = page.locator("main").first();
  const zeile = main.locator("div").filter({ hasText: name }).filter({ has: page.getByRole("button", { name: "Löschen" }) }).last();
  await zeile.getByRole("button", { name: "Löschen" }).click();
  await ruhe(page);
  return abwarten(async () => !((await mandant()).dienstarten || []).some((x) => x.name === name), Boolean, 10000);
}
/** Karte einer Vorgabe in Einstellungen › Interne Vorgaben. */
const vorgabeKarte = (page, name) => page.locator(".karte-still").filter({ has: page.locator("strong", { hasText: name }) }).first();
async function vorgabeAnlegen(page, { name, ereignis, grenze }) {
  await ansicht(page, "Verwaltung", "Einstellungen");
  await page.getByRole("button", { name: "Neue Vorgabe" }).click();
  const f = page.locator(".karte-still").filter({ has: page.getByRole("button", { name: "Abbrechen" }) }).last();
  await f.getByLabel("Name", { exact: true }).fill(name);
  await f.getByLabel("Regelart", { exact: true }).selectOption("zaehlregel");
  await f.getByLabel("Was wird gezählt", { exact: true }).fill(ereignis);
  await f.getByLabel("Zeitraum", { exact: true }).selectOption("kalendermonat");
  await f.getByLabel("Richtung", { exact: true }).selectOption("hoechstens");
  await f.getByLabel("Grenze", { exact: true }).fill(String(grenze));
  await f.getByLabel("Stärke", { exact: true }).selectOption("muss");
  await f.getByRole("button", { name: "Speichern" }).click();
  return abwarten(async () => ((await mandant()).vorgaben || []).find((x) => x.name === name), Boolean, 10000);
}

test.describe("Live-Abläufe, fünfte Reihe, im Prüfbetrieb A (W32)", () => {
  test.beforeAll(async () => {
    test.skip(!Z.A || !Z.A.codes.leitung, "Prüfbetrieb A mit Leitungscode fehlt");
    const m = await mandant();
    expect(betriebGeprueft({ mandanten: [m] }), "Schreibschutz: nur Prüfbetriebe").toBe(true);
  });

  test("P1 Prüfung ArbZG und Schutzvorschriften im Prüfmonat, Teilspeicherung (R1, S2)", async ({ browser }) => {
    test.setTimeout(10 * 60_000);
    const m0 = await mandant();
    test.skip(!!(m0.freigaben || {})[ZM], `${ZM} ist freigegeben – keine Prüf-Einteilungen`);
    const pia = await pruefperson();
    const eva = await schutzperson();
    const vor = Object.fromEntries([RT1, RT2, LT].map((d) => [d, (m0.abweichungen || {})[schl(pia, d)]]));
    const evaVor = eva ? (m0.abweichungen || {})[schl(eva, SO)] : undefined;
    test.skip(Object.values(vor).some((v) => v !== undefined) || evaVor !== undefined, "Prüftage sind schon belegt");
    const { ctx, page, beo } = await seite(browser, Z.A.codes.leitung);
    const sp = schreibProtokoll(page);
    const kuerzel = (v) => (v ? ((m0.dienstarten || []).find((x) => x.id === v) || {}).kurz || v : null);

    /* (a) Ruhezeit: N am Montag, F am Dienstag */
    let f = "", ab = {}, nGesetzt;
    try {
      await ansicht(page, "Planen", "Personaleinsatz");
      await zuMonat(page, RT1);
      nGesetzt = await setzeZelle(page, pia, RT1, "N", "N");
      sp.nehmen();
      ab = await abweisung(page, pia, RT2, "F", vor[RT2]);
    } catch (e) { f = fehlerText(e); }
    await pruefe(page, "P1-ruhezeit", { bereich: "Prüfung ArbZG", route: `Personaleinsatz ${ZIEL} › ${pia.nachname}: N am ${kurz(RT1)}, F am ${kurz(RT2)}`, rolle: "leitung", viewport: "1440",
      erwartet: "N gespeichert; F abgewiesen mit der Regel (Ruhezeit unter 11 Stunden, sperrend); F nicht auf dem Server; markierte Zelle zurückgenommen",
      tatsaechlich: f || `N: ${JSON.stringify(nGesetzt)}; Hinweis „${maskieren(ab.hinweis || "").slice(0, 220)}“; Server ${kurz(RT2)} nach der Abweisung: ${JSON.stringify(ab.server)}; zurückgenommen: ${ab.zurueck}`,
      ok: !f && nGesetzt === "N" && /Ruhezeit unter 11 Stunden/.test(ab.hinweis || "") && ab.server === vor[RT2] && ab.zurueck, bild: ab.bild, details: [...beo.nehmen(), ...sp.nehmen()] });

    /* (b) Sonntag + Mutterschutz: Merkmal „Mutterschutz“ an der Pruefperson vorübergehend an (Personalakte), F am Sonntag, Merkmal aus.
       (Die Person mit Mutterschutz aus F10 hat keinen Eintritt und steht deshalb nicht im Personaleinsatz; ein Eintritt lässt sich nicht
       wieder leeren.) */
    f = "";
    let abSo = {}, msAn, msAus;
    const msVorher = !!pia.mutterschutz;
    const soVorher = (m0.abweichungen || {})[schl(pia, SO)];
    const MO = tagIm(Number(SO.slice(8)) - 2), moVorher = (m0.abweichungen || {})[schl(pia, MO)];
    let moGesetzt, moZurueck;
    try {
      sp.phase("akte");
      await akteOeffnen(page, pia);
      await mutterschutzAuf(page, true);
      msAn = await abwarten(async () => !!((await mandant()).personen.find((x) => x.id === pia.id) || {}).mutterschutz, Boolean, 10000);
      await akteSchliessen(page);
      sp.phase("zelle");
      await ansicht(page, "Planen", "Personaleinsatz");
      await zuMonat(page, SO);
      abSo = await abweisung(page, pia, SO, "F", soVorher);
      /* Gegenprobe: derselbe Dienst am Freitag davor (Werktag) ist mit Mutterschutz erlaubt — die Sperre hängt am Sonntag. */
      moGesetzt = await setzeZelle(page, pia, MO, "F", "F");
      moZurueck = await zelleZurueck(page, pia, MO, moVorher, kuerzel);
    } catch (e) { f = fehlerText(e); }
    await pruefe(page, "P1-sonntag", { bereich: "Prüfung Schutzvorschriften", route: `Personalakte ${pia.nachname} › Mutterschutz an › Personaleinsatz ${ZIEL}: F am Sonntag ${kurz(SO)}`, rolle: "leitung", viewport: "1440",
      erwartet: "Sonntag abgewiesen als sperrende „Schutz- oder Einsatzregel der Person“ (MuSchG § 6 ohne Einwilligung; der Hinweis nennt die besondere Kategorie bewusst nicht); nichts gespeichert; zurückgenommen. Gegenprobe: F am Freitag davor mit Mutterschutz gespeichert und wieder entfernt",
      tatsaechlich: f || `Mutterschutz am Server: ${msAn}; Hinweis „${maskieren(abSo.hinweis || "").slice(0, 220)}“; Server: ${JSON.stringify(abSo.server)}; zurückgenommen: ${abSo.zurueck}; Freitag ${kurz(MO)}: ${JSON.stringify(moGesetzt)} → ${JSON.stringify(moZurueck)}`,
      ok: !f && msAn && /Schutz- oder Einsatzregel der Person/.test(abSo.hinweis || "") && abSo.server === soVorher && abSo.zurueck && moGesetzt === "F" && moZurueck === moVorher,
      bild: abSo.bild, details: [...beo.nehmen(), ...sp.nehmen()] });
    f = "";
    try {
      sp.phase("akte");
      await akteOeffnen(page, pia);
      await mutterschutzAuf(page, msVorher);
      msAus = await abwarten(async () => !!((await mandant()).personen.find((x) => x.id === pia.id) || {}).mutterschutz, (v) => v === msVorher, 10000);
      await akteSchliessen(page);
      sp.phase("zelle");
    } catch (e) { f = fehlerText(e); }
    await pruefe(page, "P1-sonntag-zurueck", { bereich: "Prüfung Schutzvorschriften", route: `Personalakte ${pia.nachname} › Mutterschutz zurück`, rolle: "leitung", viewport: "1440",
      erwartet: `Mutterschutz wie vorher (${msVorher})`, tatsaechlich: f || String(msAus), ok: !f && msAus === msVorher, details: [...beo.nehmen(), ...sp.nehmen()] });
    void eva; void evaVor;

    /* N am Montag zurück */
    f = "";
    let nZurueck;
    try { await ansicht(page, "Planen", "Personaleinsatz"); await zuMonat(page, RT1); nZurueck = await zelleZurueck(page, pia, RT1, vor[RT1], kuerzel); } catch (e) { f = fehlerText(e); }
    await pruefe(page, "P1-ruhezeit-zurueck", { bereich: "Prüfung ArbZG", route: `Personaleinsatz › N am ${kurz(RT1)} entfernen`, rolle: "leitung", viewport: "1440",
      erwartet: "Zelle wie vorher", tatsaechlich: f || JSON.stringify(nZurueck), ok: !f && nZurueck === vor[RT1], details: beo.nehmen() });

    /* (c) über zehn Stunden */
    const NAME = `LIVEPRUEF-Lang-${LAUF}`;
    f = "";
    let da = null, gesetzt, zeile = "";
    try {
      sp.phase("dienstart");
      da = await dienstartAnlegen(page, { name: NAME, kurzz: "LL", start: "06:00", ende: "18:00", pause: 60, bedarf: 0 });
      sp.phase("zelle-nach-dienstart");
      if (!da) throw new Error("Dienstart nicht im Bestand");
      await ansicht(page, "Planen", "Personaleinsatz");
      await zuMonat(page, LT);
      gesetzt = await setzeZelle(page, pia, LT, "LL", da.id);
      await ansicht(page, "Prüfung", "Prüfung");
      await zuMonat(page, LT);
      const z = page.locator("main .listenzeile").filter({ hasText: "Über zehn Stunden" }).filter({ hasText: pia.nachname }).first();
      await z.waitFor({ timeout: 15000 });
      zeile = text(await z.innerText());
      await z.scrollIntoViewIfNeeded().catch(() => {});
    } catch (e) { f = fehlerText(e); }
    await pruefe(page, "P1-tagesgrenze", { bereich: "Prüfung ArbZG", route: `Dienstart „${NAME}“ 06–18 Uhr › ${pia.nachname} am ${kurz(LT)} › Prüfung › Prüfung ${ZIEL}`, rolle: "leitung", viewport: "1440",
      erwartet: "Befund „Über zehn Stunden“ an diesem Tag mit § 3 ArbZG und Regel AZ-TAG-01 (Hinweis, keine Sperre)",
      tatsaechlich: f || `Server: ${JSON.stringify(gesetzt)}; Zeile „${maskieren(zeile).slice(0, 260)}“`,
      ok: !f && !!da && gesetzt === da.id && zeile.includes(kurz(LT)) && /§ 3/.test(zeile) && /AZ-TAG-01/.test(zeile),
      bild: await bild(page, "P1-tagesgrenze-1440"), details: [...beo.nehmen(), ...sp.nehmen()] });

    f = "";
    let ltNach, weg = false, nochBefund = -1;
    try {
      if (da) {
        await ansicht(page, "Planen", "Personaleinsatz");
        await zuMonat(page, LT);
        ltNach = await zelleZurueck(page, pia, LT, vor[LT], (v) => (v === da.id ? "LL" : kuerzel(v)));
        await ansicht(page, "Prüfung", "Prüfung");
        await zuMonat(page, LT);
        nochBefund = await page.locator("main .listenzeile").filter({ hasText: "Über zehn Stunden" }).filter({ hasText: pia.nachname }).count();
        sp.phase("dienstart");
        weg = await dienstartLoeschen(page, NAME);
      }
    } catch (e) { f = fehlerText(e); }
    const s2 = sp.nehmen();
    await pruefe(page, "P1-zurueck", { bereich: "Prüfung ArbZG", route: `Einteilung ${kurz(LT)} entfernen, Prüfung, Dienstart „${NAME}“ löschen`, rolle: "leitung", viewport: "1440",
      erwartet: "Einteilung wie vorher, Befund weg, Dienstart gelöscht", tatsaechlich: f || `Einteilung ${JSON.stringify(ltNach)}; Befunde danach ${nochBefund}; Dienstart ${weg ? "gelöscht" : "noch da"}`,
      ok: !f && ltNach === vor[LT] && nochBefund === 0 && weg, details: [...beo.nehmen(), ...s2] });
    await ctx.close();
    /* S2 aus dem Gesamtprotokoll: Zellen gingen als Teilspeicherung, nie als Voll-PUT */
    const alle = sp.alle("zelle");
    const nachDa = sp.alle("zelle-nach-dienstart");
    const andere = [...sp.alle("akte"), ...sp.alle("dienstart")];
    const zaehlen = (l) => Object.entries(l.reduce((a, x) => ({ ...a, [x]: (a[x] || 0) + 1 }), {})).map(([k, n]) => `${n}× ${k}`).join("; ");
    probe({ bereich: "Teilspeicherung", route: "Personaleinsatz: Zellen setzen und entfernen (Netzwerk)", rolle: "leitung", viewport: "1440",
      erwartet: "Zellen: POST /api/bestand/teile mit Segmenten (kern, zellen), kein PUT /api/bestand", tatsaechlich: alle.length ? `Zellen: ${zaehlen(alle)}; zum Vergleich Personalakte/Dienstarten: ${zaehlen(andere) || "-"}; Zellen nach dem Anlegen der Dienstart (Beobachtung): ${zaehlen(nachDa) || "-"}` : "keine Schreibanfrage gesehen",
      ok: alle.some((x) => /^POST \/api\/bestand\/teile/.test(x)) && !alle.some((x) => /^PUT \/api\/bestand$/.test(x.split(" [")[0])), details: sp.folge() });
  });
  test("P2 Untergrenzen: Bereich wählen, Patientenzahl, Urteil, zurück (R2)", async ({ browser }) => {
    const m0 = await mandant();
    const einheit = (m0.einheiten || []).find((e) => !e.pool);
    test.skip(!einheit, "keine Einheit");
    const bereichVorher = einheit.ppugvBereich || null;
    test.skip(!!bereichVorher, "Einheit hat schon einen pflegesensitiven Bereich — nichts umstellen");
    const BK = `${einheit.id}|${H}|tag`;
    const belegVorher = (m0.belegung || {})[BK];
    test.skip(belegVorher !== undefined, "Belegung für heute schon erfasst");
    const { ctx, page, beo } = await seite(browser, Z.A.codes.leitung);
    const main = page.locator("main").first();
    let f = "", bereichGesetzt = null, urteil = "", belegt, zeile = "";
    try {
      await ansicht(page, "Prüfung", "Untergrenzen");
      const sel = main.getByLabel("Pflegesensitiver Bereich");
      await sel.selectOption({ index: 1 });
      bereichGesetzt = await abwarten(async () => (((await mandant()).einheiten || []).find((e) => e.id === einheit.id) || {}).ppugvBereich || null, Boolean, 10000);
      const feld = main.getByLabel(`Patienten am ${H}, Tag`);
      await feld.fill("30");
      await feld.blur();
      belegt = await abwarten(async () => ((await mandant()).belegung || {})[BK], (v) => !!v, 10000);
      await ruhe(page);
      const z = main.locator("tr").filter({ has: page.getByLabel(`Patienten am ${H}, Tag`) }).first();
      zeile = text(await z.innerText());
      urteil = (zeile.match(/unterschritten um \d+|nicht bewertbar|eingehalten/) || [""])[0];
    } catch (e) { f = fehlerText(e); }
    await pruefe(page, "P2-untergrenze", { bereich: "Untergrenzen", route: `Prüfung › Untergrenzen › Einheit „${einheit.name}“: Bereich wählen, Patienten am ${kurz(H)} (Tag) = 30`, rolle: "leitung", viewport: "1440",
      erwartet: "Bereich am Server; Belegung gespeichert; Zeile mit Urteil (unterschritten um n, nicht bewertbar oder eingehalten), nie leer",
      tatsaechlich: f || `Bereich ${bereichGesetzt}; Belegung ${JSON.stringify(belegt)}; Zeile „${zeile.slice(0, 120)}“`,
      ok: !f && !!bereichGesetzt && !!belegt && !!urteil, bild: await bild(page, "P2-untergrenzen-1440"), details: beo.nehmen() });
    f = "";
    let belegNach, bereichNach;
    try {
      const feld = main.getByLabel(`Patienten am ${H}, Tag`);
      await feld.fill("");
      await feld.blur();
      belegNach = await abwarten(async () => { const b = ((await mandant()).belegung || {})[BK]; return b && b.patienten !== undefined && b.patienten !== null && b.patienten !== "" ? "noch da" : "leer"; }, (v) => v === "leer", 10000);
      await main.getByLabel("Pflegesensitiver Bereich").selectOption("");
      bereichNach = await abwarten(async () => (((await mandant()).einheiten || []).find((e) => e.id === einheit.id) || {}).ppugvBereich || null, (v) => v === null, 10000);
    } catch (e) { f = fehlerText(e); }
    const bNach = ((await mandant()).belegung || {})[BK];
    await pruefe(page, "P2-zurueck", { bereich: "Untergrenzen", route: "Patientenzahl leeren, Bereich „kein pflegesensitiver Bereich“", rolle: "leitung", viewport: "1440",
      erwartet: "Patientenzahl leer, Bereich wie vorher (keiner)", tatsaechlich: f || `Belegung ${belegNach} (${JSON.stringify(bNach)}); Bereich ${bereichNach}`,
      ok: !f && belegNach === "leer" && bereichNach === null, details: beo.nehmen() });
    await ctx.close();
  });

  test("P3 Lenkzeiten: Tageswert eintragen, Urteil, leeren (R3)", async ({ browser }) => {
    const pia = await pruefperson();
    const m0 = await mandant();
    const FK = `${pia.id}|${H}`;
    test.skip(!!(m0.fahrzeiten || {})[FK], "für heute schon Fahrzeiten erfasst");
    const { ctx, page, beo } = await seite(browser, Z.A.codes.leitung);
    const main = page.locator("main").first();
    let f = "", zeile = "", gespeichert;
    try {
      await ansicht(page, "Prüfung", "Lenkzeiten");
      await main.getByLabel("Fahrerin oder Fahrer").selectOption(pia.id);
      const feld = main.getByLabel(`Lenkzeit in Minuten am ${H}`);
      await feld.fill("660");
      await feld.blur();
      gespeichert = await abwarten(async () => ((await mandant()).fahrzeiten || {})[FK], (v) => !!v && Number(v.lenkzeit) === 660, 10000);
      await ruhe(page);
      zeile = text(await main.locator("tr").filter({ has: page.getByLabel(`Lenkzeit in Minuten am ${H}`) }).first().innerText());
    } catch (e) { f = fehlerText(e); }
    await pruefe(page, "P3-lenkzeit", { bereich: "Lenkzeiten", route: `Prüfung › Lenkzeiten › ${pia.nachname}: Lenkzeit ${kurz(H)} = 660 min`, rolle: "leitung", viewport: "1440",
      erwartet: "Wert am Server; Tageszeile „unzulässig“ mit Begründung (über 10 Stunden täglich, VO (EG) 561/2006)",
      tatsaechlich: f || `Server ${JSON.stringify(gespeichert)}; Zeile „${zeile.slice(0, 200)}“`,
      ok: !f && !!gespeichert && /unzulässig/.test(zeile), bild: await bild(page, "P3-lenkzeiten-1440"), details: beo.nehmen() });
    f = "";
    let nach;
    try {
      const feld = main.getByLabel(`Lenkzeit in Minuten am ${H}`);
      await feld.fill("");
      await feld.blur();
      nach = await abwarten(async () => { const v = ((await mandant()).fahrzeiten || {})[FK]; return v && v.lenkzeit !== undefined && v.lenkzeit !== null && v.lenkzeit !== "" ? "noch da" : "leer"; }, (v) => v === "leer", 10000);
    } catch (e) { f = fehlerText(e); }
    await pruefe(page, "P3-zurueck", { bereich: "Lenkzeiten", route: "Lenkzeit leeren", rolle: "leitung", viewport: "1440", erwartet: "Lenkzeit leer",
      tatsaechlich: f || `${nach} (${JSON.stringify(((await mandant()).fahrzeiten || {})[FK])})`, ok: !f && nach === "leer", details: beo.nehmen() });
    await ctx.close();
  });

  test("P4 Interne Vorgabe anlegen, testen, löschen (R10)", async ({ browser }) => {
    const NAME = `LIVEPRUEF-Vorgabe-${LAUF}`;
    const { ctx, page, beo } = await seite(browser, Z.A.codes.leitung);
    let f = "", v = null, test1 = "";
    try {
      v = await vorgabeAnlegen(page, { name: NAME, ereignis: "N", grenze: 4 });
      if (!v) throw new Error("Vorgabe nicht am Server");
      const k = vorgabeKarte(page, NAME);
      await k.getByRole("button", { name: "Testen" }).click();
      test1 = text(await k.getByRole("status").first().innerText());
    } catch (e) { f = fehlerText(e); }
    await pruefe(page, "P4-vorgabe", { bereich: "Interne Vorgaben", route: `Verwaltung › Einstellungen › Interne Vorgaben › Neue Vorgabe „${NAME}“ (Zählregel: höchstens 4 × N je Kalendermonat, Muss) › Speichern › Testen`, rolle: "leitung", viewport: "1440",
      erwartet: "Vorgabe als Entwurf am Server; Test bestanden (Beispiel erfüllt / verletzt)",
      tatsaechlich: f || `Server: ${v && `${v.status} ${v.regelart} ${JSON.stringify(v.parameter)}`}; Test „${test1.slice(0, 160)}“`,
      ok: !f && !!v && v.status === "entwurf" && /Test bestanden/.test(test1), bild: await bild(page, "P4-vorgabe-1440"), details: beo.nehmen() });
    f = "";
    let weg = false;
    try {
      await vorgabeKarte(page, NAME).getByRole("button", { name: "Löschen" }).click();
      weg = await abwarten(async () => !((await mandant()).vorgaben || []).some((x) => x.name === NAME), Boolean, 10000);
    } catch (e) { f = fehlerText(e); }
    await pruefe(page, "P4-loeschen", { bereich: "Interne Vorgaben", route: "Entwurf löschen (nie aktiv gewesen)", rolle: "leitung", viewport: "1440",
      erwartet: "Vorgabe entfernt", tatsaechlich: f || (weg ? "entfernt" : "noch da"), ok: !f && weg, details: beo.nehmen() });
    await ctx.close();
  });

  test("P6 Leistungsnachweis für einen Tag: Ansicht, Anmerkung, Textblatt (S11)", async ({ browser }) => {
    const m0 = await mandant();
    const ueb = (m0.uebergaben || []).filter((u) => u && u.datum).map((u) => u.datum).sort();
    const TAG = ueb.length ? ueb[ueb.length - 1] : H;
    const namen = (m0.personen || []).map((p) => p.nachname).filter((n) => n && n.length >= 4);
    const stand = (m) => JSON.stringify({ u: m.uebergaben || [], a: m.aenderungen || [] });
    const vorher = stand(m0);
    const { ctx, page, beo } = await seite(browser, Z.A.codes.leitung);
    const main = page.locator("main").first();
    let f = "", inhalt = "", datei = "";
    try {
      await ansicht(page, "Prüfung", "Leistungsnachweis");
      await main.getByLabel("Von").fill(TAG);
      await main.getByLabel("Bis").fill(TAG);
      await main.getByLabel("Eigene Anmerkung zum Nachweis").fill(`${KENNUNG} Prüfanmerkung`);
      await ruhe(page);
      const [dl] = await Promise.all([page.waitForEvent("download", { timeout: 15000 }), main.getByRole("button", { name: /Herunterladen/ }).click()]);
      datei = dl.suggestedFilename();
      inhalt = readFileSync(await dl.path(), "utf8");
    } catch (e) { f = fehlerText(e); }
    const fremd = namen.filter((n) => inhalt.includes(n));
    const nachher = stand(await mandant());
    await pruefe(page, "P6-nachweis", { bereich: "Leistungsnachweis", route: `Prüfung › Leistungsnachweis › ${kurz(TAG)} bis ${kurz(TAG)} › Anmerkung › Herunterladen`, rolle: "leitung", viewport: "1440",
      erwartet: "Textblatt „Leistungsnachweis …“ für den Tag mit Besetzung, Vorkommnissen, Anmerkung unter eigener Überschrift, Hinweis „Personenbezogene Angaben sind nicht enthalten“; keine Namen; kein Versand, Server unverändert",
      tatsaechlich: f || `Datei ${datei}; Zeilen ${inhalt.split("\n").length}; „${maskieren(inhalt.split("\n").slice(0, 6).join(" | ")).slice(0, 220)}“; Namen im Blatt: ${fremd.length}; Server ${vorher === nachher ? "unverändert" : "VERÄNDERT"}`,
      ok: !f && /^Leistungsnachweis /.test(inhalt) && inhalt.includes("Zeitraum:") && /Besetzung vollständig an \d+ von 1 Tagen/.test(inhalt)
        && inhalt.includes("Anmerkung des Betriebs (nachträglich erfasst):") && inhalt.includes(KENNUNG) && inhalt.includes("Personenbezogene Angaben sind nicht enthalten")
        && fremd.length === 0 && vorher === nachher && datei === `leistungsnachweis-${TAG}-${TAG}.txt`,
      bild: await bild(page, "P6-nachweis-1440"), details: beo.nehmen() });
    await ctx.close();
  });
  test("P5 Vorgabenbudget im Erfüllungsbericht und Verbessern mit Übernahme und Rücknahme (R14, R13)", async ({ browser }) => {
    test.setTimeout(20 * 60_000);
    const NAME = `LIVEPRUEF-Bedarf-${LAUF}`, VNAME = `LIVEPRUEF-Budget-${LAUF}`;
    const m0 = await mandant();
    test.skip(!!(m0.freigaben || {})[ZM], `${ZM} ist freigegeben – keine Lücken, nichts übernehmen`);
    const pia = await pruefperson();
    test.skip(FOLGE.some((d) => (m0.abweichungen || {})[schl(pia, d)] !== undefined), "Folgetage schon belegt");
    const kiVorher = kiKurz((m0.einstellungen || {}).kiSteuerung);
    const { ctx, page, beo } = await seite(browser, Z.A.codes.leitung);

    /* (a) Dienstart mit Bedarf 1 und Muss-Vorgabe „höchstens 1 je Kalendermonat“ (Budget je Person und Monat) */
    let f = "", da = null, v = null, testText = "", vAktiv = null;
    try {
      da = await dienstartAnlegen(page, { name: NAME, kurzz: "LB", bedarf: 1 });
      if (!da) throw new Error("Dienstart nicht im Bestand");
      v = await vorgabeAnlegen(page, { name: VNAME, ereignis: da.id, grenze: 1 });
      if (!v) throw new Error("Vorgabe nicht am Server");
      const k = vorgabeKarte(page, VNAME);
      await k.getByRole("button", { name: "Testen" }).click();
      testText = text(await k.getByRole("status").first().innerText());
      await k.getByRole("button", { name: "Aktivieren" }).click();
      vAktiv = await abwarten(async () => (((await mandant()).vorgaben || []).find((x) => x.name === VNAME) || {}).status, (s) => s === "aktiv", 10000);
    } catch (e) { f = fehlerText(e); }
    await pruefe(page, "P5-budget", { bereich: "Vorgabenbudget", route: `Dienstart „${NAME}“ (Bedarf 1) › Interne Vorgabe „${VNAME}“: Zählregel höchstens 1 × ${da ? da.id : "?"} je Kalendermonat, Muss › Testen › Aktivieren`, rolle: "leitung", viewport: "1440",
      erwartet: "Dienstart und Vorgabe am Server, Test bestanden, Vorgabe aktiv", tatsaechlich: f || `Dienstart ${da && da.id}; Test „${testText.slice(0, 80)}“; Status ${vAktiv}`,
      ok: !f && !!da && !!v && /Test bestanden/.test(testText) && vAktiv === "aktiv", details: beo.nehmen() });
    test.skip(!da, "keine Prüf-Dienstart");
    const abwVor = JSON.stringify((await mandant()).abweichungen || {});

    /* (b) KI-Steuerung einrichten (Leitung, Oberfläche) */
    f = "";
    try { await kiEinrichten(page, kiVorher); } catch (e) { f = fehlerText(e); }
    const kiEin = kiKurz(await kiStand());
    await pruefe(page, "P5-steuerung", { bereich: "Intelligence-Steuerung", route: "Einstellungen › Pause aufheben, Hauptschalter an, Planer an, Auf Knopfdruck", rolle: "leitung", viewport: "1440",
      erwartet: "Hauptschalter an, keine Pause, Planer an, Modus Auf Knopfdruck", tatsaechlich: f || `vorher ${JSON.stringify(kiVorher)}; jetzt ${JSON.stringify(kiEin)}`,
      ok: !f && !!kiEin && kiEin.haupt && !kiEin.pauseLeitung && !kiEin.pauseBR && kiEin.planer && kiEin.modus === "knopfdruck", details: beo.nehmen() });

    /* (c) R14: Planvorschlag mit Erfüllungsbericht; nicht übernehmen */
    f = "";
    let bericht = "", muss = "", vorschlag = "";
    const region = page.getByRole("region", { name: /^Planvorschlag übernehmen/ });
    try {
      await monatsplanZiel(page);
      await region.getByRole("button", { name: "Planvorschlag anzeigen" }).click();
      await region.getByRole("button", { name: "Vorschlag erstellen" }).click();
      await expect(region.getByTestId("planer-bericht")).toBeVisible({ timeout: 180000 });
      await ruhe(page);
      bericht = text(await region.getByTestId("planer-bericht").innerText());
      vorschlag = text(await region.innerText());
      /* Der Hinweis oben nennt die Rangfolge („… Muss-Vorgaben, Soll-Vorgaben …“); gemeint ist die Kategoriezeile mit Status. */
      const ST = "(?:Erfüllt|Im Vorschlag ohne Befund|Verletzt|Offen|Nicht bewertbar)";
      muss = (bericht.match(new RegExp(`Muss-Vorgaben:?\\s*${ST}[\\s\\S]*?(?=Soll-Vorgaben:?\\s*${ST}|$)`)) || [""])[0];
      await bild(page, "P5-bericht-1440");
    } catch (e) { f = fehlerText(e); }
    const abwNachVorschlag = JSON.stringify((await mandant()).abweichungen || {});
    await pruefe(page, "P5-bericht", { bereich: "Planer-Aggregate", route: `Planen › Monatsplan ${ZIEL} › Planvorschlag anzeigen › Vorschlag erstellen › Erfüllungsbericht`, rolle: "leitung", viewport: "1440",
      erwartet: "Kategorie „Muss-Vorgaben“ bewertet die aktive Budget-Vorgabe (Status, „Aktive Vorgaben dieser Art: 1“, nicht „Es ist keine Vorgabe dieser Art aktiv“); Vorschlag nicht übernommen, Server unverändert",
      tatsaechlich: f || `Muss: „${muss.slice(0, 200)}“; Bericht nennt Vorgabe: ${bericht.includes(VNAME)}; Server ${abwNachVorschlag === abwVor ? "unverändert" : "VERÄNDERT"}`,
      ok: !f && !!muss && !/keine Vorgabe dieser Art aktiv/.test(muss) && /Aktive Vorgaben dieser Art: [1-9]/.test(muss) && abwNachVorschlag === abwVor, details: [...beo.nehmen(), `Bericht: ${maskieren(bericht).slice(0, 1200)}`] });
    void vorschlag;

    /* (d) Vorgabe deaktivieren (aktive Vorgaben lassen sich nur deaktivieren, nicht löschen) */
    f = "";
    let vNach = null;
    try {
      await ansicht(page, "Verwaltung", "Einstellungen");
      await vorgabeKarte(page, VNAME).getByRole("button", { name: "Deaktivieren" }).click();
      vNach = await abwarten(async () => (((await mandant()).vorgaben || []).find((x) => x.name === VNAME) || {}).status, (s) => s === "inaktiv", 10000);
    } catch (e) { f = fehlerText(e); }
    await pruefe(page, "P5-budget-aus", { bereich: "Vorgabenbudget", route: `Interne Vorgaben › „${VNAME}“ › Deaktivieren`, rolle: "leitung", viewport: "1440",
      erwartet: "Vorgabe inaktiv (bleibt als Nachweis stehen, Löschen nur für nie aktive Entwürfe)", tatsaechlich: f || String(vNach), ok: !f && vNach === "inaktiv", details: beo.nehmen() });

    /* (e) R13: Pruefperson 7 × Früh in Folge (Grenze 6), Verbessern, Übernahme, Rücknahme */
    f = "";
    let gesetzt = [];
    try {
      await ansicht(page, "Planen", "Personaleinsatz");
      await zuMonat(page, FOLGE[0]);
      for (const d of FOLGE) gesetzt.push(await setzeZelle(page, pia, d, "F", "F"));
    } catch (e) { f = fehlerText(e); }
    await pruefe(page, "P5-folge", { bereich: "Planer: Verbessern", route: `Personaleinsatz ${ZIEL} › ${pia.nachname}: F ${kurz(FOLGE[0])}–${kurz(FOLGE[6])}`, rolle: "leitung", viewport: "1440",
      erwartet: "7 × F am Server", tatsaechlich: f || gesetzt.join(","), ok: !f && gesetzt.length === 7 && gesetzt.every((x) => x === "F"), details: beo.nehmen() });
    const abwFolge = JSON.stringify((await mandant()).abweichungen || {});
    f = "";
    let verb = "", gewaehlt = "", ergebnisText = "", neu = [];
    const vr = page.getByRole("region", { name: /^Plan verbessern/ });
    try {
      await monatsplanZiel(page);
      await vr.getByRole("button", { name: "Verbessern anzeigen" }).click();
      await vr.getByRole("button", { name: "Plan begutachten" }).click();
      /* Der Satz steht auch in einer unsichtbaren Ansage (aria-live); daher am Text der Region warten. */
      await expect.poll(async () => text(await vr.innerText()), { timeout: 180000 }).toMatch(/keine Verbesserung gefunden|Änderung(?:en)? vorgeschlagen/);
      verb = text(await vr.innerText());
      const knopf = vr.getByRole("button", { name: /^Auswählen \(Änderung übernehmen\): / }).first();
      gewaehlt = (await knopf.getAttribute("aria-label")).replace(/^Auswählen \(Änderung übernehmen\): /, "");
      await knopf.click();
      await vr.getByRole("button", { name: "Auswahl prüfen" }).click();
      await vr.getByRole("checkbox", { name: /Ich habe gelesen/ }).check({ timeout: 60000 });
      await vr.getByRole("button", { name: "Übernahme bestätigen" }).click();
      const erg = vr.getByRole("region", { name: "Übernahme gespeichert" }).or(vr.locator('section[aria-label="Übernahme gespeichert"]')).first();
      await expect(erg).toBeVisible({ timeout: 60000 });
      ergebnisText = text(await erg.innerText());
      await bild(page, "P5-verbessern-1440");
    } catch (e) { f = `${fehlerText(e)} @${String((e && e.stack) || "").split("\n").filter((l) => l.includes("ablaeufe-5")).map((l) => (l.match(/:(\d+):\d+\)?$/) || [])[1]).join(",")} ${maskieren(String(e && e.message).split("\n").slice(1, 6).join(" ")).slice(0, 300)} — Region: „${maskieren(text(await vr.innerText().catch(() => ""))).slice(0, 600)}“`; await bild(page, "P5-verbessern-fehler-1440"); }
    const abwVerb = await abwarten(async () => JSON.stringify((await mandant()).abweichungen || {}), (x) => x !== abwFolge, 15000);
    neu = Object.entries(JSON.parse(abwVerb)).filter(([k, x]) => JSON.parse(abwFolge)[k] !== x).concat(
      Object.keys(JSON.parse(abwFolge)).filter((k) => !(k in JSON.parse(abwVerb))).map((k) => [k, "(weg)"]));
    await pruefe(page, "P5-verbessern", { bereich: "Planer: Verbessern", route: `Planen › Monatsplan ${ZIEL} › Verbessern anzeigen › Plan begutachten › eine Änderung › Auswahl prüfen › gelesen › Übernahme bestätigen`, rolle: "leitung", viewport: "1440",
      erwartet: "Änderungsliste mit einer Ersetzung an der 7er-Folge; nach der Übernahme: Pruefperson an dem Tag frei, eine andere Person mit F; keine Benachrichtigung",
      tatsaechlich: f || `„${(verb.match(/\d+ Änderung(?:en)? vorgeschlagen|keine Verbesserung gefunden/) || ["?"])[0]}“; gewählt „${maskieren(gewaehlt)}“; Ergebnis „${ergebnisText.slice(0, 160)}“; Server: ${neu.map(([k, x]) => `${k.split("|")[0] === pia.id ? "Pruefperson" : "andere"} ${k.split("|")[1]}=${x}`).join(", ")}`,
      ok: !f && neu.length === 2 && neu.some(([k, x]) => k === schl(pia, FOLGE.find((d) => k.endsWith(d)) || "") && (x === "-" || x === "(weg)"))
        && neu.some(([k, x]) => !k.startsWith(`${pia.id}|`) && x === "F") && /keine Benachrichtigung/.test(ergebnisText), details: beo.nehmen() });
    f = "";
    let rueckText = "";
    try {
      await vr.getByRole("button", { name: /^Rückgängig: / }).first().click();
      await vr.getByRole("button", { name: "Rücknahme bestätigen" }).click({ timeout: 60000 });
      await expect.poll(async () => text(await vr.innerText()), { timeout: 60000 }).toMatch(/Rücknahme gespeichert/);
      rueckText = (text(await vr.innerText()).match(/Rücknahme gespeichert[^.]*\./) || [""])[0];
    } catch (e) { f = fehlerText(e); }
    const abwRueck = await abwarten(async () => JSON.stringify((await mandant()).abweichungen || {}), (x) => x === abwFolge, 15000);
    await pruefe(page, "P5-ruecknahme", { bereich: "Planer: Verbessern", route: "Frühere Verbesserungen zurücknehmen › Rückgängig › Rücknahme bestätigen", rolle: "leitung", viewport: "1440",
      erwartet: "Server wieder auf dem Stand vor der Übernahme", tatsaechlich: f || `„${rueckText}“; Server ${abwRueck === abwFolge ? "wie vorher" : "ABWEICHEND"}`,
      ok: !f && abwRueck === abwFolge, bild: await bild(page, "P5-ruecknahme-1440"), details: beo.nehmen() });

    /* (f) Rückbau: 7 × F entfernen, Steuerung zurück, Dienstart löschen */
    f = "";
    let rest = [];
    try {
      await ansicht(page, "Planen", "Personaleinsatz");
      await zuMonat(page, FOLGE[0]);
      for (const d of FOLGE) rest.push(await zelleZurueck(page, pia, d, undefined, (x) => (x === "F" ? "F" : null)));
    } catch (e) { f = fehlerText(e); }
    const abwEnde = JSON.stringify((await mandant()).abweichungen || {});
    await pruefe(page, "P5-folge-weg", { bereich: "Planer: Verbessern", route: "Personaleinsatz › 7 × F entfernen", rolle: "leitung", viewport: "1440",
      erwartet: "Plan wie vor dem Test", tatsaechlich: f || `${JSON.stringify(rest)}; Server ${abwEnde === abwVor ? "wie vorher" : "ABWEICHEND"}`,
      ok: !f && abwEnde === abwVor, details: beo.nehmen() });
    f = "";
    try { await kiRueckbau(page); } catch (e) { f = fehlerText(e); }
    const kiNach = kiKurz(await kiStand());
    await pruefe(page, "P5-rueckbau-steuerung", { bereich: "Intelligence-Steuerung", route: "Einstellungen › Modus AUS, Planer aus, Hauptschalter aus, Pause der Leitung setzen", rolle: "leitung", viewport: "1440",
      erwartet: "Hauptschalter aus, Planer aus, Modus AUS, Pause der Leitung aktiv", tatsaechlich: f || JSON.stringify(kiNach),
      ok: !f && !!kiNach && !kiNach.haupt && !kiNach.planer && kiNach.modus === "aus" && kiNach.pauseLeitung, bild: await bild(page, "P5-rueckbau-1440"), details: beo.nehmen() });
    f = "";
    let weg = false;
    try { weg = await dienstartLoeschen(page, NAME); } catch (e) { f = fehlerText(e); }
    await pruefe(page, "P5-dienstart-weg", { bereich: "Planer", route: "Verwaltung › Dienstarten › Prüf-Dienstart löschen", rolle: "leitung", viewport: "1440", erwartet: "Dienstart entfernt",
      tatsaechlich: f || (weg ? "entfernt" : "noch vorhanden"), ok: !f && weg, details: beo.nehmen() });
    await ctx.close();
  });
});
