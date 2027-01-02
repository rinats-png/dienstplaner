/* ==========================================================================
   LIVE-ABLÄUFE, VIERTE REIHE (W31, 2026-12-03) — nur in Prüfbetrieb A aus der Zugangsdatei, KEIN Selbststart.
   Rahmen wie ablaeufe-2.live.mjs und ablaeufe-3.live.mjs (e2e/live/live-umgebung.mjs, live-browser.mjs). Punkte der
   Liveprüfliste (docs/acc45/LIVEPRUEFLISTE.md), die bisher nicht oder nur teilweise live geprüft sind:

   M1 R11/R12/R13/R14  Planungsassistent und Planer im Prüfmonat (übernächster Monat, nicht freigegeben):
          (a) vorübergehende Dienstart „LIVEPRUEF-Bedarf-…“ mit Bedarf 1 erzeugt Lücken (wie zusammenspiel.live.mjs C3);
          (b) R11 Planungsassistent: Vorschlag mit Begründung je Einteilung, Verwerfen ändert nichts;
          (c) Intelligence-Steuerung über die Oberfläche (Einstellungen › Planer: Voraussetzungen im Betrieb): Frage nach der
              Vertretung mit „Ja“ (der Prüfbetrieb hat einen Betriebsratszugang), Pause der Leitung mit Erklärung aufheben,
              Hauptschalter an, Planer an, Modus „Auf Knopfdruck“. Das ist die Einrichtung durch die Leitung, die der Auftrag
              W31 für den Prüfbetrieb ausdrücklich zulässt; kein Betreiberschalter, keine Umgebungsvariable;
          (d) R12/R14 Planvorschlag mit Erfüllungsbericht, eine Einteilung übernehmen, die Übernahme zurücknehmen (Server: alter
              Stand); Beschäftigte werden dabei nicht benachrichtigt, der Monat ist nicht freigegeben;
          (e) R13 Verbessern: Plan begutachten; gibt es eine Änderungsliste, wird sie abgelehnt (Plan unverändert);
          (f) Rückbau: Pause der Leitung setzen, Hauptschalter aus, Planer aus, Modus AUS, Dienstart löschen. Die Antwort „Ja“
              auf die Frage nach der Vertretung bleibt (lässt sich nicht zurücksetzen; sie ist für den Prüfbetrieb zutreffend).
   M2 P15 Krankmeldung durch die Leitung (endgültig, ohne Mail: die Person hat keine Adresse) im Prüfmonat: Einteilung F setzen,
          Lagebild › Krankmeldung erfassen, „Lücke 1 von 1“ mit Ersatzvorschlägen, Fertig, Server: Abwesenheit „krank“;
          zurück über die Personalakte (Abwesenheit „Löschen“) und Einteilung entfernen.
   M3 D9  Geführte Tour je Rolle: Leitung, Planung, Schichtverantwortung, Betriebsrat am Rechner (Heute › Ablauf › Rundgang
          starten), Beschäftigte am Telefon (Mehr › Rundgang wiederholen); jeweils starten und schließen.
   M4 D17 Schnellsuche (Leitung): „Urlaub“ öffnet Anträge, Nachname öffnet die Personalakte, Datum öffnet den Tag,
          „krank“ bietet die Aktion „Krankmeldung erfassen“ an (Blatt öffnen, abbrechen).

   Lokal erprobt gegen server.mjs (CENTRIC_LIVE_BASIS=http://127.0.0.1:<port>, CENTRIC_LIVE_BESTAETIGT=127.0.0.1) mit den
   Schaltern der Produktion (docs/CENTRIC-STAND.md). Alles trägt „LIVEPRUEF-<Lauf>“; nichts Destruktives (kein Lohnexport,
   kein Löschlauf, keine Mail, kein Betreiberbereich, keine Freigabe). Bei jeder Abweichung ein ARIA-Schnappschuss nach
   <AUSGABE>/aria/W31-<probe>.txt.
   ========================================================================== */
import { test, expect } from "@playwright/test";
import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { VIEWPORTS, AUSGABE, api, token, warte, maskieren, heuteIso, zugaengeLesen, betriebGeprueft, bildPfad } from "./live-umgebung.mjs";
import { probe, probenRahmen, ruhe, tourZu, text, anmeldenUI, neuerKontext } from "./live-browser.mjs";

const Z = zugaengeLesen();
const LAUF = (Date.parse(process.env.CENTRIC_LIVE_LAUFSTART || "") || Date.now()).toString(36).slice(-5);
const KENNUNG = `LIVEPRUEF-${LAUF}`;
const TELEFON = VIEWPORTS[1];
const BREIT = VIEWPORTS[0];
probenRahmen();

const H = heuteIso();
const MONATE = ["Januar", "Februar", "März", "April", "Mai", "Juni", "Juli", "August", "September", "Oktober", "November", "Dezember"];
/* Prüfmonat: der übernächste Monat (wie zusammenspiel.live.mjs C3), nie ein freigegebener. */
const ZM = (() => { const [y, m] = H.split("-").map(Number); return new Date(Date.UTC(y, m + 1, 1)).toISOString().slice(0, 7); })();
const ZIEL = `${MONATE[Number(ZM.slice(5)) - 1]} ${ZM.slice(0, 4)}`;
/* Prüftag für die Krankmeldung: der 17. des Prüfmonats (Werktag oder nicht, die Einteilung setzt die Leitung selbst). */
const KTAG = `${ZM}-17`;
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
/** Zweite Beschäftigte: synthetische „Pruefperson-…“ (wie ablaeufe-2/-3); lokal ohne sie die Beschäftigte. */
async function zweite() {
  const m = await mandant();
  return m.personen.find((p) => p.rolle === "mitarbeiter" && /^Pruefperson-/.test(p.nachname || "")) || await beschaeftigte();
}
async function abwarten(fn, ziel, ms = 20000) { const bis = Date.now() + ms; let v; do { v = await fn(); if (ziel(v)) return v; await warte(800); } while (Date.now() < bis); return v; }
async function bild(page, name) { const p = bildPfad(`W31-${name}`); await page.screenshot({ path: p, fullPage: false }).catch(() => {}); return p; }
async function schnapp(page, name) {
  const ordner = path.join(AUSGABE(), "aria");
  mkdirSync(ordner, { recursive: true, mode: 0o700 });
  const s = await page.locator("body").ariaSnapshot().catch((e) => `(kein Schnappschuss: ${e.message})`);
  writeFileSync(path.join(ordner, `W31-${name}.txt`), maskieren(s), { mode: 0o600 });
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
async function serverAbw(personId, iso) { const m = await mandant(); return (m.abweichungen || {})[`${personId}|${iso}`]; }
const zelleVon = (page, person, iso) => page.locator(`[role="button"][aria-label*="${person.nachname}"][aria-label*="am ${kurz(iso)}:"]`).first();
const reiter = (page, n) => page.locator(".m-tabs button", { hasText: n }).first().click().then(() => ruhe(page));
async function seite(browser, code, vp = BREIT) {
  const k = await neuerKontext(browser, vp);
  await anmeldenUI(k.page, code);
  k.beo.nehmen();
  return k;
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
const kiStand = async () => { const m = await mandant(); return (m.einstellungen || {}).kiSteuerung || null; };
const kiKurz = (s) => (s ? { frage: s.betriebsratFrage && s.betriebsratFrage.antwort, haupt: !!(s.betrieb && s.betrieb.an), pauseLeitung: !!(s.leitungPause && s.leitungPause.aktiv),
  pauseBR: !!(s.pause && s.pause.aktiv), planer: !!(s.planerSchalter && s.planerSchalter.an), modus: s.planerModus && s.planerModus.modus } : null);
/** Einstellungen › Planer: Voraussetzungen im Betrieb (Region) und Planer: Schalter und Betriebsmodus (Region). */
const grundlagen = (page) => page.getByRole("region", { name: "Planer: Voraussetzungen im Betrieb" });
const steuerung = (page) => page.getByRole("region", { name: "Planer: Schalter und Betriebsmodus" });
/** Bis die Oberfläche die Änderung bestätigt hat („Wird gespeichert …“ weg). Nie zwei Änderungen der Steuerung überlappen lassen: im
    Stand 8a365cb3 verliert die zweite sonst ihre Wirkung und das automatische Speichern schreibt eine Rücknahme (Befund W31-B1). */
async function bestaetigt(page) { for (let i = 0; i < 120 && await page.getByText("Wird gespeichert …").count(); i++) await page.waitForTimeout(500); }
async function schalterAuf(page, region, name, an, feld) {
  const s = region.getByRole("switch", { name });
  if ((await s.getAttribute("aria-checked")) !== String(an)) await s.click();
  await abwarten(kiStand, (x) => kiKurz(x)[feld] === an, 20000);
  await bestaetigt(page);
  await expect(s).toHaveAttribute("aria-checked", String(an), { timeout: 15000 });
}
async function monatsplanZiel(page) {
  await ansicht(page, "Planen", "Monatsplan");
  for (let i = 0; i < 4 && !(await page.locator("main h1").first().innerText()).includes(ZIEL); i++) {
    await page.locator("main").getByRole("group", { name: "Zeitraum wechseln" }).getByRole("button", { name: "Weiter" }).click();
    await ruhe(page);
  }
  if (!(await page.locator("main h1").first().innerText()).includes(ZIEL)) throw new Error(`Monat ${ZIEL} nicht erreicht`);
}

test.describe("Live-Abläufe, vierte Reihe, im Prüfbetrieb A (W31)", () => {
  test.beforeAll(async () => {
    test.skip(!Z.A || !Z.A.codes.leitung || !Z.A.codes.mitarbeiter, "Prüfbetrieb A mit Leitungs- und Beschäftigtencode fehlt");
    const m = await mandant();
    expect(betriebGeprueft({ mandanten: [m] }), "Schreibschutz: nur Prüfbetriebe").toBe(true);
  });

  test("M1 Planungsassistent, Planer mit Übernahme und Rücknahme, Verbessern (R11, R12, R13, R14)", async ({ browser }) => {
    test.setTimeout(15 * 60_000);
    const NAME = `LIVEPRUEF-Bedarf-${LAUF}`;
    const m0 = await mandant();
    test.skip(!!(m0.freigaben || {})[ZM], `${ZM} ist freigegeben – keine Lücken erzeugen, nichts übernehmen`);
    const kiVorher = kiKurz((m0.einstellungen || {}).kiSteuerung);
    const { ctx, page, beo } = await seite(browser, Z.A.codes.leitung);
    const main = page.locator("main").first();
    /* (a) Dienstart mit Bedarf 1 (Lücken im Prüfmonat) */
    let f = "";
    try {
      await ansicht(page, "Verwaltung", "Dienstarten");
      await page.getByRole("button", { name: "Dienstart anlegen" }).click();
      const d = page.getByRole("dialog", { name: "Neue Dienstart" });
      await d.getByRole("textbox", { name: "Bezeichnung" }).fill(NAME);
      await d.getByRole("textbox", { name: "Kürzel" }).fill("LB");
      for (const t of ["Mo – Do", "Freitag", "Samstag", "So / Feiertag"]) await d.getByRole("spinbutton", { name: t }).fill("1");
      await d.getByRole("button", { name: "Speichern" }).click();
      await expect(d).toBeHidden();
    } catch (e) { f = fehlerText(e); }
    const da = await abwarten(async () => ((await mandant()).dienstarten || []).find((x) => x.name === NAME), Boolean, 10000);
    await pruefe(page, "M1-dienstart", { bereich: "Planer", route: `Verwaltung › Dienstarten › „${NAME}“ mit Bedarf 1`, rolle: "leitung", viewport: "1440",
      erwartet: "Dienstart im Bestand", tatsaechlich: f || (da ? `angelegt (${da.id})` : "fehlt"), ok: !f && !!da, details: beo.nehmen() });
    test.skip(!da, "keine Prüf-Dienstart");
    const abwVor = JSON.stringify((await mandant()).abweichungen || {});

    /* (b) R11 Planungsassistent */
    f = "";
    let ergebnis = "", karte = "";
    try {
      await monatsplanZiel(page);
      await page.getByRole("button", { name: "Planungsassistent" }).click();
      const dlg = page.getByRole("dialog").last();
      await dlg.getByRole("button", { name: "Vorschlag berechnen" }).click();
      await expect(dlg.getByRole("button", { name: /Einteilungen? übernehmen/ })).toBeVisible({ timeout: 30000 });
      ergebnis = text(await dlg.innerText());
      /* Vorschlagskarten tragen das Datum (TT.MM.), die Kennzahlkarten nicht */
      karte = text(await dlg.locator(".karte").filter({ hasText: /\d\d\.\d\d\./ }).first().innerText());
      await bild(page, "M1-assistent-1440");
      await dlg.getByRole("button", { name: "Verwerfen" }).click();
      await ruhe(page);
    } catch (e) { f = fehlerText(e); }
    const abwNachAssistent = JSON.stringify((await mandant()).abweichungen || {});
    const vorgeschlagen = Number((ergebnis.match(/Vorgeschlagen (\d+)/) || [])[1] || 0);
    /* Begründung je Vorschlag: Name, dann die Gründe (planeMonat: bis zu zwei, mit „ · “ getrennt) */
    const begruendet = karte.split(" ").length >= 4;
    await pruefe(page, "M1-assistent", { bereich: "Planungsassistent", route: `Planen › Monatsplan ${ZIEL} › Planungsassistent › Vorschlag berechnen → Verwerfen`, rolle: "leitung", viewport: "1440",
      erwartet: "Vorschläge für die Lücken mit Begründung je Einteilung; Verwerfen ändert nichts",
      tatsaechlich: f || `${vorgeschlagen} Vorschläge; erste Karte „${karte.slice(0, 120)}“; Server ${abwVor === abwNachAssistent ? "unverändert" : "VERÄNDERT"}`,
      ok: !f && vorgeschlagen > 0 && begruendet && abwVor === abwNachAssistent, details: beo.nehmen() });

    /* (c) Intelligence-Steuerung über die Oberfläche einrichten */
    f = "";
    try {
      await ansicht(page, "Verwaltung", "Einstellungen");
      const g = grundlagen(page);
      await g.waitFor({ timeout: 15000 });
      if (!kiVorher || !kiVorher.frage) {
        await g.getByRole("button", { name: "Ja", exact: true }).click();
        await abwarten(kiStand, (s) => !!(s && s.betriebsratFrage && s.betriebsratFrage.antwort === "ja"), 15000);
        await bestaetigt(page);
      }
      const s1 = kiKurz(await kiStand());
      if (s1.pauseLeitung) {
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
    } catch (e) { f = fehlerText(e); }
    const kiEin = kiKurz(await kiStand());
    let wirksam = "";
    try { wirksam = text(await steuerung(page).getByRole("region", { name: "Wirksam jetzt" }).or(steuerung(page).locator("section").first()).first().innerText()); } catch { /* nur Anzeige */ }
    await pruefe(page, "M1-steuerung", { bereich: "Intelligence-Steuerung", route: "Verwaltung › Einstellungen › Planer: Voraussetzungen (Frage Ja, Pause aufheben, Hauptschalter an) › Planer an, Auf Knopfdruck", rolle: "leitung", viewport: "1440",
      erwartet: "Server: Frage beantwortet, keine Pause, Hauptschalter an, Planer an, Modus Auf Knopfdruck; Planer wirksam",
      tatsaechlich: f || `vorher ${JSON.stringify(kiVorher)}; jetzt ${JSON.stringify(kiEin)}; Anzeige „${wirksam.slice(0, 90)}“`,
      ok: !f && !!kiEin && !!kiEin.frage && kiEin.haupt && !kiEin.pauseLeitung && !kiEin.pauseBR && kiEin.planer && kiEin.modus === "knopfdruck",
      bild: await bild(page, "M1-steuerung-1440"), details: beo.nehmen() });

    /* (d) R12/R14 Planvorschlag, Übernahme einer Einteilung, Rücknahme */
    f = "";
    let vorschlag = "", bericht = "", gewaehlt = "", ergebnisText = "";
    const region = page.getByRole("region", { name: /^Planvorschlag übernehmen/ });
    try {
      await monatsplanZiel(page);
      await region.getByRole("button", { name: "Planvorschlag anzeigen" }).click();
      await region.getByRole("button", { name: "Vorschlag erstellen" }).click();
      await expect(region.getByRole("list", { name: "Vorgeschlagene Einteilungen" })).toBeVisible({ timeout: 180000 });
      vorschlag = text(await region.getByRole("region", { name: "Vorgeschlagene Einteilungen" }).or(region.locator('section[aria-label="Vorgeschlagene Einteilungen"]')).first().innerText());
      bericht = text(await region.getByTestId("planer-bericht").innerText().catch(() => ""));
      await bild(page, "M1-planvorschlag-1440");
      const knopf = region.getByRole("button", { name: /^Auswählen \(Einteilung übernehmen\): / }).first();
      gewaehlt = (await knopf.getAttribute("aria-label")).replace(/^Auswählen \(Einteilung übernehmen\): /, "");
      await knopf.click();
      await region.getByRole("button", { name: "Auswahl prüfen" }).click();
      await region.getByRole("button", { name: "Übernahme bestätigen" }).click({ timeout: 60000 });
      await expect(region.getByRole("region", { name: "Übernahme gespeichert" }).or(region.locator('section[aria-label="Übernahme gespeichert"]')).first()).toBeVisible({ timeout: 60000 });
      ergebnisText = text(await region.locator('section[aria-label="Übernahme gespeichert"]').innerText());
    } catch (e) { f = fehlerText(e); }
    const abwUeber = await abwarten(async () => JSON.stringify((await mandant()).abweichungen || {}), (v) => v !== abwVor, 15000);
    const neu = Object.entries(JSON.parse(abwUeber)).filter(([k, v]) => JSON.parse(abwVor)[k] !== v);
    await pruefe(page, "M1-uebernahme", { bereich: "Planer", route: `Planen › Monatsplan ${ZIEL} › Planvorschlag anzeigen › Vorschlag erstellen › eine Einteilung › Auswahl prüfen › Übernahme bestätigen`, rolle: "leitung", viewport: "1440",
      erwartet: "Vorschlag mit Einteilungen; genau die gewählte Einteilung im Plan; keine Benachrichtigung",
      tatsaechlich: f || `Vorschlag „${vorschlag.slice(0, 80)}“; gewählt „${gewaehlt}“; Ergebnis „${ergebnisText.slice(0, 140)}“; Server neu: ${neu.length} (${neu.map(([k, v]) => `${k.split("|")[1]}=${v}`).join(", ")})`,
      ok: !f && neu.length === 1 && neu[0][1] === da.id && /keine Benachrichtigung/.test(ergebnisText), details: beo.nehmen() });
    const kategorien = ["Gesetz und Schutzvorschriften", "Qualifikation", "Besetzung", "Muss-Vorgaben", "Soll-Vorgaben"].filter((k) => bericht.includes(k));
    await pruefe(page, "M1-bericht", { bereich: "Planer-Aggregate", route: "Planvorschlag › Erfüllungsbericht", rolle: "leitung", viewport: "1440",
      erwartet: "Erfüllungsbericht mit Kategorien in der Rangfolge (Gesetz, Qualifikation, Besetzung, Muss- und Soll-Vorgaben) und offenen Stellen",
      tatsaechlich: bericht ? `Kategorien: ${kategorien.join(", ")}; „${bericht.slice(0, 160)}“` : "kein Bericht",
      ok: /Erfüllungsbericht/.test(bericht) && kategorien.length === 5 });
    f = "";
    let rueckText = "";
    try {
      await region.getByRole("button", { name: /^Rückgängig: 1 Einteilung/ }).first().click();
      await region.getByRole("button", { name: "Rücknahme bestätigen" }).click({ timeout: 30000 });
      await expect(region.getByText(/^Rücknahme gespeichert: 1 Einteilung/)).toBeVisible({ timeout: 60000 });
      rueckText = text(await region.getByText(/^Rücknahme gespeichert/).first().innerText());
    } catch (e) { f = fehlerText(e); }
    const abwRueck = await abwarten(async () => JSON.stringify((await mandant()).abweichungen || {}), (v) => v === abwVor, 15000);
    await pruefe(page, "M1-ruecknahme", { bereich: "Planer", route: "Planvorschlag › Frühere Übernahmen zurücknehmen › Rückgängig › Rücknahme bestätigen", rolle: "leitung", viewport: "1440",
      erwartet: "Server wieder auf dem Stand vor der Übernahme", tatsaechlich: f || `„${rueckText}“; Server ${abwRueck === abwVor ? "wie vorher" : "ABWEICHEND"}`,
      ok: !f && abwRueck === abwVor, bild: await bild(page, "M1-ruecknahme-1440"), details: beo.nehmen() });

    /* (e) R13 Verbessern: begutachten; eine Änderungsliste wird abgelehnt (Plan unverändert) */
    f = "";
    let verb = "";
    const vr = page.getByRole("region", { name: /^Plan verbessern/ });
    try {
      await vr.getByRole("button", { name: "Verbessern anzeigen" }).click();
      await vr.getByRole("button", { name: "Plan begutachten" }).click();
      await expect(vr.getByText(/keine Verbesserung gefunden|Änderungen? vorgeschlagen/).first()).toBeVisible({ timeout: 180000 });
      verb = text(await vr.innerText());
      if (await vr.getByRole("button", { name: "Alle ablehnen" }).count()) {
        await vr.getByRole("button", { name: "Alle ablehnen" }).click();
        await expect(vr.getByText(/abgelehnt und protokolliert/)).toBeVisible({ timeout: 30000 });
      }
      await bild(page, "M1-verbessern-1440");
    } catch (e) { f = fehlerText(e); }
    const abwVerb = JSON.stringify((await mandant()).abweichungen || {});
    await pruefe(page, "M1-verbessern", { bereich: "Planer: Verbessern", route: `Planen › Monatsplan ${ZIEL} › Verbessern anzeigen › Plan begutachten`, rolle: "leitung", viewport: "1440",
      erwartet: "Begutachtung antwortet (Änderungsliste oder „keine Verbesserung“); Plan unverändert",
      tatsaechlich: f || `„${(verb.match(/Der Planer hat in diesem Monat keine Verbesserung gefunden\.|\d+ Änderungen? vorgeschlagen/) || [verb.slice(0, 120)])[0]}“; Server ${abwVerb === abwVor ? "unverändert" : "VERÄNDERT"}`,
      ok: !f && abwVerb === abwVor, details: beo.nehmen() });

    /* (f) Rückbau: Pause der Leitung setzen, Hauptschalter aus, Planer aus, Modus AUS, Dienstart löschen */
    f = "";
    try {
      await ansicht(page, "Verwaltung", "Einstellungen");
      const st = steuerung(page);
      await st.getByRole("button", { name: "AUS", exact: true }).click();
      await abwarten(kiStand, (s) => kiKurz(s).modus === "aus", 15000);
      await bestaetigt(page);
      await schalterAuf(page, st, "Planer für diesen Betrieb", false, "planer");
      const g = grundlagen(page);
      await schalterAuf(page, g, "Intelligence für diesen Betrieb", false, "haupt");
      await g.getByRole("button", { name: "Pause setzen" }).click();
      await abwarten(kiStand, (s) => kiKurz(s).pauseLeitung, 15000);
      await bestaetigt(page);
    } catch (e) { f = fehlerText(e); }
    const kiNach = kiKurz(await kiStand());
    await pruefe(page, "M1-rueckbau-steuerung", { bereich: "Intelligence-Steuerung", route: "Einstellungen › Modus AUS, Planer aus, Hauptschalter aus, Pause der Leitung setzen", rolle: "leitung", viewport: "1440",
      erwartet: "Server: Hauptschalter aus, Planer aus, Modus AUS, Pause der Leitung aktiv", tatsaechlich: f || JSON.stringify(kiNach),
      ok: !f && !!kiNach && !kiNach.haupt && !kiNach.planer && kiNach.modus === "aus" && kiNach.pauseLeitung, bild: await bild(page, "M1-rueckbau-1440"), details: beo.nehmen() });
    f = "";
    try {
      await ansicht(page, "Verwaltung", "Dienstarten");
      const zeile = main.locator("div").filter({ hasText: NAME }).filter({ has: page.getByRole("button", { name: "Löschen" }) }).last();
      await zeile.getByRole("button", { name: "Löschen" }).click();
      await ruhe(page);
    } catch (e) { f = fehlerText(e); }
    const weg = await abwarten(async () => !((await mandant()).dienstarten || []).some((x) => x.name === NAME), Boolean, 10000);
    await pruefe(page, "M1-dienstart-weg", { bereich: "Planer", route: "Verwaltung › Dienstarten › Prüf-Dienstart löschen", rolle: "leitung", viewport: "1440", erwartet: "Dienstart entfernt",
      tatsaechlich: f || (weg ? "entfernt" : "noch vorhanden"), ok: !f && weg, details: beo.nehmen() });
    await ctx.close();
  });

  test("M2 Krankmeldung durch die Leitung: Lücke, Ersatzvorschlag, Rücknahme (P15)", async ({ browser }) => {
    const p = await zweite();
    test.skip(!p, "keine Beschäftigte im Prüfbetrieb");
    test.skip(!!p.email, "Person hat eine E-Mail-Adresse — keine Krankmeldung (keine Mail an echte Adressen)");
    const m0 = await mandant();
    test.skip(!!(m0.freigaben || {})[ZM], `${ZM} ist freigegeben – keine Krankmeldung im veröffentlichten Plan`);
    test.skip((m0.abwesenheiten || []).some((a) => a.personId === p.id && a.von <= KTAG && a.bis >= KTAG), "Person ist am Prüftag schon abwesend");
    const abwVorher = (m0.abweichungen || {})[`${p.id}|${KTAG}`];
    const { ctx, page, beo } = await seite(browser, Z.A.codes.leitung);
    /* (a) Einteilung F am Prüftag (sonst gibt es keine Lücke) */
    let f = "";
    try {
      await ansicht(page, "Planen", "Personaleinsatz");
      await zuMonat(page, KTAG);
      await page.getByRole("button", { name: "F", exact: true }).click();
      const zelle = zelleVon(page, p, KTAG);
      for (let i = 0; i < 3 && !/: Frühdienst$/.test(await zelle.getAttribute("aria-label")); i++) { await zelle.click(); await page.waitForTimeout(500); }
    } catch (e) { f = fehlerText(e); }
    const zelleL = await zelleVon(page, p, KTAG).getAttribute("aria-label").catch(() => "");
    await pruefe(page, "M2-einteilung", { bereich: "Krankmeldung", route: `Personaleinsatz › ${p.nachname} ${kurz(KTAG)} → Frühdienst`, rolle: "leitung", viewport: "1440",
      erwartet: "Zelle zeigt Frühdienst", tatsaechlich: f || maskieren(zelleL || "").slice(-40), ok: !f && /: Frühdienst$/.test(zelleL || ""), details: beo.nehmen() });
    /* (b) Lagebild › Krankmeldung erfassen */
    f = "";
    let pille = "", ersatz = "", ende = "", nEinteilen = 0;
    try {
      await ansicht(page, "Heute", "Lagebild");
      await page.getByRole("button", { name: "Krankmeldung erfassen" }).click();
      const d = page.getByRole("dialog", { name: "Krankmeldung" });
      await d.getByLabel("Person").selectOption({ label: `${p.nachname}, ${p.vorname}` });
      await d.getByLabel("Von").fill(KTAG);
      await d.getByLabel("Voraussichtlich bis").fill(KTAG);
      await d.getByLabel("Anmerkung").fill(`${KENNUNG} Krankmeldung`);
      await d.getByRole("button", { name: "Krank melden" }).click();
      await expect(d.getByText(/^Lücke 1 von \d+$/)).toBeVisible({ timeout: 15000 });
      pille = text(await d.getByText(/^Lücke 1 von \d+$/).innerText());
      ersatz = text(await d.innerText());
      nEinteilen = await d.getByRole("button", { name: "Einteilen", exact: true }).count();
      await bild(page, "M2-luecke-ersatz-1440");
      /* Der Kopf des Blatts hat ebenfalls „Fertig“ (schließt es); der Schrittknopf („Überspringen“ bzw. beim letzten „Fertig“) steht danach. */
      for (let i = 0; i < 10 && !(await d.getByText("Krankmeldung erfasst").count()); i++) {
        await d.getByRole("button", { name: /^(Überspringen|Fertig)$/ }).last().click();
        await page.waitForTimeout(300);
      }
      ende = text(await d.innerText());
      await d.getByRole("button", { name: "Schließen", exact: true }).last().click();
    } catch (e) { f = fehlerText(e); }
    const krank = await abwarten(async () => ((await mandant()).abwesenheiten || []).find((a) => a.personId === p.id && a.art === "krank" && a.von === KTAG), Boolean, 15000);
    /* Mindestens ein Vorschlag mit Knopf „Einteilen“ (nicht nur die Überschrift der Liste) */
    const vorschlaege = /Vorschläge · nach Eignung sortiert/.test(ersatz) ? (/Niemand verfügbar/.test(ersatz) ? "Liste ohne Vorschlag" : "Vorschlagsliste") : "keine Liste";
    await pruefe(page, "M2-krankmeldung", { bereich: "Krankmeldung", route: `Heute › Lagebild › Krankmeldung erfassen (${p.nachname}, ${kurz(KTAG)}) › Lücke › Fertig`, rolle: "leitung", viewport: "1440",
      erwartet: "„Lücke 1 von …“ mit Ersatzvorschlägen (Frühdienst, Besetzung), danach „Krankmeldung erfasst“; Server: Abwesenheit krank",
      tatsaechlich: f || `Pille „${pille}“; ${vorschlaege} (${nEinteilen}× „Einteilen“, nichts eingeteilt); Kopf „${(ersatz.match(/Frühdienst · \d\d\.\d\d\.[^A-Z]{0,40}/) || ["?"])[0]}“; Ende „${ende.slice(0, 80)}“; Server: ${krank ? `krank ${krank.von}–${krank.bis}` : "keine"}`,
      ok: !f && /^Lücke 1 von/.test(pille) && vorschlaege === "Vorschlagsliste" && nEinteilen >= 1 && /Krankmeldung erfasst/.test(ende) && !!krank, details: beo.nehmen() });
    /* (c) Rücknahme: Abwesenheit in der Personalakte löschen, Einteilung zurück */
    f = "";
    try {
      await akteOeffnen(page, p);
      const karte = page.locator(".karte").filter({ hasText: "Krank" }).filter({ hasText: kurz(KTAG) }).filter({ has: page.getByRole("button", { name: "Löschen", exact: true }) }).first();
      await karte.getByRole("button", { name: "Löschen", exact: true }).click();
      await ruhe(page);
      await akteSchliessen(page);
    } catch (e) { f = fehlerText(e); }
    const krank2 = await abwarten(async () => ((await mandant()).abwesenheiten || []).find((a) => krank && a.id === krank.id), (v) => !v, 15000);
    f = f || "";
    try {
      await ansicht(page, "Planen", "Personaleinsatz");
      await zuMonat(page, KTAG);
      const zelle = zelleVon(page, p, KTAG);
      for (let i = 0; i < 3 && (await serverAbw(p.id, KTAG)) !== abwVorher; i++) {
        const v = await serverAbw(p.id, KTAG);
        await zelle.click();
        await abwarten(() => serverAbw(p.id, KTAG), (x) => x !== v, 10000);
      }
    } catch (e) { f = f || fehlerText(e); }
    const abwNach = await serverAbw(p.id, KTAG);
    await pruefe(page, "M2-zurueck", { bereich: "Krankmeldung", route: "Personalakte › Abwesenheiten › Krank › Löschen; Personaleinsatz › Einteilung zurück", rolle: "leitung", viewport: "1440",
      erwartet: "Abwesenheit entfernt, Einteilung wie vorher", tatsaechlich: f || `Abwesenheit ${krank2 ? "noch da" : "entfernt"}; Einteilung ${JSON.stringify(abwNach)} (vorher ${JSON.stringify(abwVorher)})`,
      ok: !f && !krank2 && abwNach === abwVorher, details: beo.nehmen() });
    await ctx.close();
  });

  test("M3 Geführte Tour je Rolle (D9)", async ({ browser }) => {
    for (const rolle of ["leitung", "planer", "subplaner", "betriebsrat"]) {
      if (!Z.A.codes[rolle]) continue;
      const k = await seite(browser, Z.A.codes[rolle]);
      let f = "", an = false, zu = false;
      try {
        await ansicht(k.page, "Heute", "Ablauf");
        await k.page.getByRole("button", { name: "Rundgang starten" }).click();
        const ueb = k.page.getByRole("button", { name: "Überspringen", exact: true }).first();
        an = await ueb.waitFor({ timeout: 10000 }).then(() => true).catch(() => false);
        if (an) await bild(k.page, `M3-tour-${rolle}-1440`);
        if (an) await ueb.click();
        zu = await ueb.waitFor({ state: "hidden", timeout: 8000 }).then(() => true).catch(() => false);
      } catch (e) { f = fehlerText(e); }
      await pruefe(k.page, `M3-tour-${rolle}`, { bereich: "Tour", route: "Heute › Ablauf › Rundgang starten → Überspringen", rolle, viewport: "1440", erwartet: "Tour startet und lässt sich schließen",
        tatsaechlich: f || `gestartet: ${an}, geschlossen: ${zu}`, ok: !f && an && zu, details: k.beo.nehmen() });
      await k.ctx.close();
    }
    const k = await seite(browser, Z.A.codes.mitarbeiter, TELEFON);
    let f = "", an = false, zu = false;
    try {
      await reiter(k.page, "Mehr");
      await k.page.getByRole("button", { name: /^Rundgang wiederholen/ }).click();
      const ueb = k.page.getByRole("button", { name: "Überspringen", exact: true }).first();
      an = await ueb.waitFor({ timeout: 10000 }).then(() => true).catch(() => false);
      if (an) await bild(k.page, "M3-tour-mitarbeiter-390");
      if (an) await ueb.click();
      zu = await ueb.waitFor({ state: "hidden", timeout: 8000 }).then(() => true).catch(() => false);
    } catch (e) { f = fehlerText(e); }
    await pruefe(k.page, "M3-tour-mitarbeiter", { bereich: "Tour", route: "Mehr › Rundgang wiederholen → Überspringen", rolle: "mitarbeiter", viewport: "390", erwartet: "Tour startet und lässt sich schließen",
      tatsaechlich: f || `gestartet: ${an}, geschlossen: ${zu}`, ok: !f && an && zu, details: k.beo.nehmen() });
    await k.ctx.close();
  });

  test("M4 Schnellsuche: Fachwort, Person, Datum, Aktion (D17)", async ({ browser }) => {
    const p = await zweite();
    const { ctx, page, beo } = await seite(browser, Z.A.codes.leitung);
    const dlg = page.getByRole("dialog", { name: "Schnellsuche" });
    /* Ohne „wahl“ Eingabe auf dem ersten Treffer; mit „wahl“ Klick auf genau diesen Treffer (die Aktion „Krankmeldung erfassen“
       steht neben dem verstandenen Satz „Krankmeldung erfassen — für wen?“, der erst eine Person verlangt). */
    const suche = async (wort, wahl) => {
      await page.keyboard.press("Control+k");
      await dlg.getByRole("combobox").fill(wort);
      await page.waitForTimeout(500);
      const erster = text(await dlg.getByRole("option").first().innerText().catch(() => ""));
      if (wahl) await dlg.getByRole("option").filter({ hasText: wahl.hat }).filter({ hasNotText: wahl.ohne }).first().click();
      else await page.keyboard.press("Enter");
      await ruhe(page);
      return erster;
    };
    const faelle = [
      { id: "urlaub", wort: "Urlaub", ziel: "Ansicht Anträge", pruef: async () => /Antr/.test(text(await page.locator("main h1").first().innerText())), zu: async () => {} },
      { id: "person", wort: p.nachname, ziel: "Personalakte der Person", pruef: async () => (await page.getByRole("dialog").filter({ hasText: p.nachname }).count()) > 0, zu: () => akteSchliessen(page) },
      { id: "datum", wort: kurz(H), ziel: "Tagesansicht von heute", pruef: async () => (await page.getByRole("dialog").count()) > 0, zu: () => akteSchliessen(page) },
      { id: "aktion-krank", wort: "krank", wahl: { hat: "Krankmeldung erfassen", ohne: "für wen" }, ziel: "Aktion „Krankmeldung erfassen“ öffnet das Blatt (nur öffnen, Abbrechen)", pruef: async () => (await page.getByRole("dialog", { name: "Krankmeldung" }).count()) > 0,
        zu: async () => { await page.getByRole("dialog", { name: "Krankmeldung" }).getByRole("button", { name: "Abbrechen" }).click(); await ruhe(page); } },
    ];
    for (const x of faelle) {
      let f = "", erster = "", ok = false;
      try { erster = await suche(x.wort, x.wahl); ok = await x.pruef(); } catch (e) { f = fehlerText(e); }
      await pruefe(page, `M4-${x.id}`, { bereich: "Schnellsuche", route: `Strg K › „${x.id === "person" ? "<Nachname>" : x.wort}“ › ${x.wahl ? `Treffer „${x.wahl.hat}“` : "Eingabe"}`, rolle: "leitung", viewport: "1440",
        erwartet: x.ziel, tatsaechlich: f || `erster Treffer „${maskieren(erster).slice(0, 60)}“; Ziel ${ok ? "geöffnet" : "nicht geöffnet"}`, ok: !f && ok,
        bild: await bild(page, `M4-${x.id}-1440`), details: beo.nehmen() });
      try { await x.zu(); } catch { /* weiter */ }
      await page.keyboard.press("Escape").catch(() => {});
    }
    await ctx.close();
  });
});
