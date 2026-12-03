/* ==========================================================================
   LIVE-PRÜFUNG KALENDER (W9-B1) im Prüfbetrieb A — nur erfundene Daten, nie Selbststart

   Drei Wege, dieselben Zeitpunkte:
     K1  Datei über „Mehr → Kalender abonnieren“ am Telefon (laufender Monat), Gerät in Berlin
     K2  dieselbe Datei mit einem Gerät in New York (die Gerätezeitzone darf nichts verschieben)
     K3  Datei über „Meine Schichten → Kalender“ (heute − 30 bis heute + 365)
     K4  Abo über „Einstellungen → Kalender und Weckzeiten“ (Serverfeed, heute bis heute + 180)
   Fälle: Frühdienst heute; Nachtdienst über Mitternacht im Dezember (Winterzeit); Spätdienst im April 2027 (Sommerzeit,
   im Feedfenster); Frühdienst im Juli 2027 (Sommerzeit, nur Datei K3 — außerhalb des Feedfensters von 180 Tagen);
   Nachtdienst 31.12.2026 22:00 bis 01.01.2027 06:00.
   Erwartet wird je Fall der Zeitpunkt aus dem Plan (Dienstart Beginn/Ende, Berliner Ortszeit), hier unabhängig von der
   Anwendung über Intl umgerechnet. Datei (UTC, „Z“) und Feed (TZID=Europe/Berlin) müssen denselben Zeitpunkt liefern.

   Schreiben: nur im Prüfbetrieb A (Präfix geprüft), über PUT /api/bestand mit ETag — Abweichungen der Beschäftigten-Person
   an den Falltagen und Freigaben der Monate, die noch nicht freigegeben waren. afterAll nimmt beides zurück; der Feed wird
   über „Entfernen“ in der Oberfläche abgeschaltet. Der Feedverweis ist ein Geheimnis: er steht nie in einer Ausgabe.
   ========================================================================== */
import { test } from "@playwright/test";
import { writeFileSync, readFileSync } from "node:fs";
import path from "node:path";
import { VIEWPORTS, BASIS, api, token, maskieren, merkeGeheim, zugaengeLesen, betriebGeprueft, bildPfad, heuteIso, warte, AUSGABE } from "./live-umgebung.mjs";
import { probe, probenRahmen, ruhe, anmeldenUI, neuerKontext, nachNamen, beobachten } from "./live-browser.mjs";

const Z = zugaengeLesen();
const BREIT = VIEWPORTS[0];
const TELEFON = VIEWPORTS[1];
probenRahmen();
test.describe.configure({ mode: "serial" });

const fehlerText = (e) => maskieren(String(e && e.message).split("\n")[0]).slice(0, 180);
let tL = null;
async function leitung() { if (!tL) tL = await token(Z.A.codes.leitung); return tL; }
async function lesen() { return api("/api/bestand", { token: await leitung() }); }

/* ------------------------------- Zeitrechnung ------------------------------ */
/** Versatz Europe/Berlin zu UTC in Minuten zum Zeitpunkt ms (über Intl, nicht über die Anwendung). */
function versatz(ms) {
  const t = Object.fromEntries(new Intl.DateTimeFormat("en-GB", { timeZone: "Europe/Berlin", hourCycle: "h23",
    year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit" })
    .formatToParts(new Date(ms)).filter((p) => p.type !== "literal").map((p) => [p.type, Number(p.value)]));
  return (Date.UTC(t.year, t.month - 1, t.day, t.hour, t.minute, t.second) - ms) / 60000;
}
/** Berliner Wanduhr (JJJJ-MM-TT, Minuten ab Mitternacht) → UTC als JJJJMMTTTHHMMSSZ. */
function utcAus(datum, min) {
  const [y, mo, d] = datum.split("-").map(Number);
  const wand = Date.UTC(y, mo - 1, d) + min * 60000;
  let ms = wand - versatz(wand) * 60000;
  ms = wand - versatz(ms) * 60000;
  return new Date(ms).toISOString().replace(/[-:]/g, "").slice(0, 15) + "Z";
}
const minuten = (hhmm) => { const [h, m] = hhmm.split(":").map(Number); return h * 60 + m; };
/** Erwartung aus dem Plan: Ende ≤ Beginn heißt Folgetag (wie Plan und Feed). */
function erwartung(datum, da) {
  const s = minuten(da.start); let e = minuten(da.ende); if (e <= s) e += 1440;
  return { start: utcAus(datum, s), ende: utcAus(datum, e) };
}

/* ------------------------------- ICS lesen -------------------------------- */
function termine(ics) {
  const zeilen = String(ics).replace(/\r\n[ \t]/g, "").split(/\r\n|\n/);
  const out = []; let t = null;
  for (const z of zeilen) {
    if (z === "BEGIN:VEVENT") t = {};
    else if (z === "END:VEVENT") { if (t) out.push(t); t = null; }
    else if (t) { const i = z.indexOf(":"); if (i > 0) { const [name, ...par] = z.slice(0, i).split(";"); t[name] = { par: par.join(";"), wert: z.slice(i + 1) }; } }
  }
  return out;
}
/** DTSTART/DTEND → UTC-Form: „…Z“ bleibt, TZID=Europe/Berlin wird umgerechnet, alles andere ist ein Befund. */
function alsUtc(f) {
  if (!f) return "fehlt";
  if (/Z$/.test(f.wert) && !f.par) return f.wert;
  const m = /^(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})(\d{2})$/.exec(f.wert);
  if (m && f.par === "TZID=Europe/Berlin") return utcAus(`${m[1]}-${m[2]}-${m[3]}`, Number(m[4]) * 60 + Number(m[5]));
  return `unerwartet ${f.par ? f.par + ":" : ""}${f.wert}`;
}
/** Termin eines Tages: UID enthält das Datum (Datei „<pid>-<tag>@centric“, Feed „d-<pid>-<tag>@centric-dienstplanung“). */
const amTag = (liste, pid, tag) => liste.find((t) => t.UID && t.UID.wert.includes(`${pid}-${tag}@`));

/* ------------------------------ Fälle und Stand ---------------------------- */
const HEUTE = heuteIso();
const FAELLE = [
  { id: "F1", name: "Frühdienst heute", tag: HEUTE, dienst: "F" },
  { id: "F2", name: "Nachtdienst über Mitternacht, Winterzeit", tag: "2026-12-17", dienst: "N" },
  { id: "F3", name: "Spätdienst Sommerzeit (April 2027)", tag: "2027-04-15", dienst: "S" },
  { id: "F4", name: "Frühdienst Sommerzeit (Juli 2027)", tag: "2027-07-15", dienst: "F" },
  { id: "F5", name: "Nachtdienst 31.12.2026 → 01.01.2027", tag: "2026-12-31", dienst: "N" },
];
const ERG = { faelle: {}, wege: {}, rueck: null, person: null };
let vorher = null;            // { abw: {key: wert|undefined}, freigaben: [neu angelegte Monate] }

function ergebnisSchreiben() {
  writeFileSync(path.join(AUSGABE(), "kalender-ergebnis.json"), maskieren(JSON.stringify(ERG, null, 1)), { mode: 0o600 });
}
function wegAuswerten(weg, ics, pid, faelle) {
  const liste = termine(ics);
  ERG.wege[weg] = { termine: liste.length, kopf: /^BEGIN:VCALENDAR/.test(ics) && /END:VCALENDAR\s*$/.test(ics), faelle: {} };
  for (const f of faelle) {
    const t = amTag(liste, pid, f.tag);
    ERG.wege[weg].faelle[f.id] = t ? { start: alsUtc(t.DTSTART), ende: alsUtc(t.DTEND), roh: `${t.DTSTART ? (t.DTSTART.par ? t.DTSTART.par + ":" : "") + t.DTSTART.wert : "-"} / ${t.DTEND ? (t.DTEND.par ? t.DTEND.par + ":" : "") + t.DTEND.wert : "-"}` } : null;
  }
  ergebnisSchreiben();
  return ERG.wege[weg];
}
function probenFuer(weg, route, rolle, viewport, faelle, bild) {
  for (const f of faelle) {
    const e = ERG.faelle[f.id], t = ERG.wege[weg].faelle[f.id];
    probe({ bereich: "Kalender", route: `${route} · ${f.id} ${f.name}`, rolle, viewport,
      erwartet: `${e.start} – ${e.ende}`, tatsaechlich: t ? `${t.start} – ${t.ende} (${t.roh})` : "kein Termin an diesem Tag",
      ok: !!t && t.start === e.start && t.ende === e.ende, bild });
  }
}

test.describe("Live-Kalender (W9-B1) im Prüfbetrieb A", () => {
  test.beforeAll(async () => {
    if (!Z.A) throw new Error("Prüfbetrieb A fehlt in der Zugangsdatei (kein Selbststart in diesem Lauf).");
    const g = await lesen();
    if (!betriebGeprueft(g.bestand)) throw new Error("Bestand ist kein Prüfbetrieb — Abbruch ohne Schreiben.");
    /* Die Person des Beschäftigten-Codes (aus seiner Sitzung, nicht geraten). */
    const tM = await token(Z.A.codes.mitarbeiter);
    const s = await api("/api/bestand", { token: tM });
    const pid = s.person;
    const b = JSON.parse(JSON.stringify(g.bestand));
    const m = b.mandanten[0];
    if (!m.personen.some((p) => p.id === pid)) throw new Error("Beschäftigten-Person nicht im Bestand.");
    ERG.person = "Beschäftigte(r) des Prüfbetriebs A";
    const da = new Map((m.dienstarten || []).map((x) => [x.id, x]));
    for (const f of FAELLE) {
      const d = da.get(f.dienst);
      if (!d) throw new Error(`Dienstart ${f.dienst} fehlt.`);
      ERG.faelle[f.id] = { name: f.name, tag: f.tag, dienst: `${d.name} ${d.start}–${d.ende}`, ...erwartung(f.tag, d) };
    }
    /* Stand vorher merken, dann Abweichungen und fehlende Freigaben setzen. */
    m.abweichungen = m.abweichungen || {};
    m.freigaben = m.freigaben || {};
    const muster = Object.values(m.freigaben).find((v) => v && typeof v === "object") || {};
    vorher = { abw: {}, freigaben: [], pid };
    for (const f of FAELLE) { const k = `${pid}|${f.tag}`; vorher.abw[k] = m.abweichungen[k]; m.abweichungen[k] = f.dienst; }
    for (const mon of [...new Set(FAELLE.map((f) => f.tag.slice(0, 7)))]) if (!m.freigaben[mon]) {
      m.freigaben[mon] = { ...muster, am: new Date().toISOString() };
      vorher.freigaben.push(mon);
    }
    await warte();
    const p = await api("/api/bestand", { methode: "PUT", token: await leitung(), rumpf: { bestand: b, etag: g.etag } });
    if (p.status !== 200) throw new Error(`Testdienste setzen: Status ${p.status} ${maskieren(p.fehler || "")}`);
    const n = (await lesen()).bestand.mandanten[0];
    const fehlt = FAELLE.filter((f) => n.abweichungen[`${pid}|${f.tag}`] !== f.dienst).map((f) => f.id);
    if (fehlt.length) throw new Error(`Server hat die Testdienste nicht übernommen: ${fehlt.join(", ")}`);
    ergebnisSchreiben();
  });

  test.afterAll(async () => {
    if (!vorher) return;
    let s = "";
    try {
      await warte();
      const g = await lesen();
      if (!betriebGeprueft(g.bestand)) throw new Error("kein Prüfbetrieb");
      const b = JSON.parse(JSON.stringify(g.bestand));
      const m = b.mandanten[0];
      for (const [k, v] of Object.entries(vorher.abw)) { if (v === undefined) delete m.abweichungen[k]; else m.abweichungen[k] = v; }
      for (const mon of vorher.freigaben) delete m.freigaben[mon];
      const p = await api("/api/bestand", { methode: "PUT", token: await leitung(), rumpf: { bestand: b, etag: g.etag } });
      if (p.status !== 200) throw new Error(`Status ${p.status} ${maskieren(p.fehler || "")}`);
      const n = (await lesen()).bestand.mandanten[0];
      const rest = Object.entries(vorher.abw).filter(([k, v]) => (n.abweichungen || {})[k] !== v).map(([k]) => k.split("|")[1]);
      const restF = vorher.freigaben.filter((mon) => n.freigaben && n.freigaben[mon]);
      s = rest.length || restF.length ? `übrig: Tage ${rest.join(",") || "-"}, Freigaben ${restF.join(",") || "-"}` : "";
    } catch (e) { s = fehlerText(e); }
    ERG.rueck = s || "zurückgenommen";
    ergebnisSchreiben();
    probe({ bereich: "Kalender", route: "Rücknahme der Testdienste und Freigaben", rolle: "leitung", erwartet: "Stand wie vorher", tatsaechlich: ERG.rueck, ok: !s });
  });

  /** Datei über „Mehr → Kalender abonnieren“ am Telefon. */
  async function mehrDatei(browser, zone, weg) {
    const ctx = await browser.newContext({ viewport: { width: TELEFON.width, height: TELEFON.height }, locale: "de-DE", timezoneId: zone,
      serviceWorkers: "block", reducedMotion: "reduce", acceptDownloads: true });
    const page = await ctx.newPage(); page.setDefaultTimeout(15000);
    const beo = beobachten(page);
    let s = "", inhalt = "", name = "", bild;
    try {
      await anmeldenUI(page, Z.A.codes.mitarbeiter);
      beo.nehmen();
      await page.locator(".m-tabs button", { hasText: "Mehr" }).first().click();
      await ruhe(page);
      const [dl] = await Promise.all([page.waitForEvent("download", { timeout: 15000 }), page.getByRole("button", { name: /Kalender abonnieren/ }).first().click()]);
      name = dl.suggestedFilename();
      const p = await dl.path();
      inhalt = p ? readFileSync(p, "utf8") : "";
      bild = bildPfad(`${weg}-mehr-kalender`); await page.screenshot({ path: bild });
    } catch (e) { s = fehlerText(e); }
    await ctx.close();
    return { s, inhalt, name, bild, fehler: beo.nehmen() };
  }

  test("K1 Datei „Mehr → Kalender abonnieren“ (Telefon, Gerät in Berlin)", async ({ browser }) => {
    const r = await mehrDatei(browser, "Europe/Berlin", "K1");
    const im = FAELLE.filter((f) => f.tag.slice(0, 7) === HEUTE.slice(0, 7));
    if (r.s) { probe({ bereich: "Kalender", route: "Mehr › Kalender abonnieren", rolle: "mitarbeiter", viewport: "390", erwartet: "Datei", tatsaechlich: r.s, ok: false, details: r.fehler }); return; }
    wegAuswerten("K1", r.inhalt, vorher.pid, im);
    ERG.wege.K1.datei = r.name;
    probenFuer("K1", "Mehr › Kalender abonnieren (Berlin)", "mitarbeiter", "390", im, r.bild);
  });

  test("K2 Datei „Mehr → Kalender abonnieren“ (Telefon, Gerät in New York)", async ({ browser }) => {
    const r = await mehrDatei(browser, "America/New_York", "K2");
    const im = FAELLE.filter((f) => f.tag.slice(0, 7) === HEUTE.slice(0, 7));
    if (r.s) { probe({ bereich: "Kalender", route: "Mehr › Kalender abonnieren (New York)", rolle: "mitarbeiter", viewport: "390", erwartet: "Datei", tatsaechlich: r.s, ok: false, details: r.fehler }); return; }
    wegAuswerten("K2", r.inhalt, vorher.pid, im);
    probenFuer("K2", "Mehr › Kalender abonnieren (New York)", "mitarbeiter", "390", im, r.bild);
  });

  test("K3 Datei „Meine Schichten → Kalender“ und K4 Abo über Einstellungen", async ({ browser }) => {
    const { ctx, page, beo } = await neuerKontext(browser, BREIT);
    let s = "", inhalt = "", bild;
    try {
      await anmeldenUI(page, Z.A.codes.mitarbeiter);
      beo.nehmen();
      /* Beschäftigte bekommen auch am Rechner zuerst die Telefonschale; „Mehr → Rechneransicht“ öffnet den V4-Rahmen. */
      if (await page.locator(".m-tabs button:visible").count()) {
        await page.locator(".m-tabs button", { hasText: "Mehr" }).first().click();
        await ruhe(page);
        await page.getByText("Rechneransicht", { exact: true }).first().click();
        await page.locator(".kopfleiste:visible").first().waitFor({ timeout: 20000 });
        await ruhe(page);
      }
      const z = await nachNamen(page, /^Meine Schichten$/);
      if (!z) throw new Error("Ansicht „Meine Schichten“ nicht gefunden");
      const [dl] = await Promise.all([page.waitForEvent("download", { timeout: 15000 }),
        page.locator("#inhalt").getByRole("button", { name: /^Kalender$/ }).first().click()]);
      const p = await dl.path();
      inhalt = p ? readFileSync(p, "utf8") : "";
      ERG.wege.K3 = { datei: dl.suggestedFilename() };
      bild = bildPfad("K3-meine-schichten"); await page.screenshot({ path: bild });
    } catch (e) { s = fehlerText(e); }
    if (s) probe({ bereich: "Kalender", route: "Meine Schichten › Kalender", rolle: "mitarbeiter", viewport: "1440", erwartet: "Datei", tatsaechlich: s, ok: false, details: beo.nehmen() });
    else { const d = ERG.wege.K3.datei; wegAuswerten("K3", inhalt, vorher.pid, FAELLE); ERG.wege.K3.datei = d; probenFuer("K3", "Meine Schichten › Kalender", "mitarbeiter", "1440", FAELLE, bild); }

    /* K4: Abo einrichten, Verweis lesen (geheim), Feed ohne Anmeldung abrufen, danach wieder entfernen. */
    let s4 = "", feed = "", verweis = "", bild4, entfernt = "";
    try {
      const z = await nachNamen(page, /^Einstellungen$/);
      if (!z) throw new Error("Ansicht „Einstellungen“ nicht gefunden");
      const karte = page.locator("text=Kalender und Weckzeiten").first();
      await karte.scrollIntoViewIfNeeded();
      const knopf = page.getByRole("button", { name: /^(Einrichten|Neu erzeugen)$/ }).first();
      await knopf.click();
      const code = page.locator("code", { hasText: "/kalender/feed/" }).first();
      await code.waitFor({ timeout: 20000 });
      verweis = (await code.innerText()).trim();
      merkeGeheim(verweis, verweis.split("/kalender/feed/")[1] || "");
      if (!verweis.startsWith(BASIS + "/kalender/feed/")) throw new Error("Verweis hat nicht die erwartete Form");
      await warte();
      const a = await fetch(verweis, { signal: AbortSignal.timeout(30000) });
      feed = await a.text();
      if (a.status !== 200) throw new Error(`Feed: Status ${a.status}`);
      ERG.wege.K4 = { typ: a.headers.get("content-type") };
    } catch (e) { s4 = fehlerText(e); }
    /* Abschalten, auch wenn der Abruf scheiterte. */
    try {
      const weg = page.getByRole("button", { name: /^Entfernen$/ }).first();
      if (await weg.count()) {
        bild4 = bildPfad("K4-einstellungen-kalender"); await page.screenshot({ path: bild4 });
        await weg.click(); await ruhe(page);
        if (verweis) { await warte(); const a = await fetch(verweis, { signal: AbortSignal.timeout(30000) }); entfernt = `Feed nach Entfernen: Status ${a.status}`; }
      } else entfernt = "kein Knopf „Entfernen“";
    } catch (e) { entfernt = fehlerText(e); }
    if (s4) probe({ bereich: "Kalender", route: "Einstellungen › Kalender und Weckzeiten (Abo)", rolle: "mitarbeiter", viewport: "1440", erwartet: "Feed abrufbar", tatsaechlich: s4, ok: false, details: beo.nehmen() });
    else {
      const typ = ERG.wege.K4.typ;
      wegAuswerten("K4", feed, vorher.pid, FAELLE);
      ERG.wege.K4.typ = typ; ERG.wege.K4.vtimezone = /BEGIN:VTIMEZONE[\s\S]*TZID:Europe\/Berlin/.test(feed);
      const imFenster = FAELLE.filter((f) => f.tag <= new Date(Date.parse(`${HEUTE}T12:00:00Z`) + 180 * 86400000).toISOString().slice(0, 10));
      probenFuer("K4", "Einstellungen › Kalender-Abo (Feed)", "mitarbeiter", "1440", imFenster, bild4);
      const ausser = FAELLE.filter((f) => !imFenster.includes(f));
      for (const f of ausser) ERG.wege.K4.faelle[f.id] = ERG.wege.K4.faelle[f.id] || { start: "außerhalb Feedfenster (180 Tage)", ende: "", roh: "-" };
      probe({ bereich: "Kalender", route: "Feed: VTIMEZONE Europe/Berlin", rolle: "mitarbeiter", erwartet: "VTIMEZONE vorhanden", tatsaechlich: ERG.wege.K4.vtimezone ? "vorhanden" : "fehlt", ok: ERG.wege.K4.vtimezone });
    }
    ERG.wege.feedEntfernt = entfernt;
    probe({ bereich: "Kalender", route: "Abo entfernen", rolle: "mitarbeiter", viewport: "1440", erwartet: "Feed danach ungültig (404/410)", tatsaechlich: entfernt || "-", ok: /Status (404|410)/.test(entfernt) });
    ergebnisSchreiben();
    await ctx.close();
  });

  test("K5 Datei und Feed liefern dieselben Zeitpunkte", async () => {
    for (const f of FAELLE) {
      const werte = ["K1", "K2", "K3", "K4"].map((w) => ERG.wege[w] && ERG.wege[w].faelle[f.id]).filter((t) => t && /Z$/.test(t.start));
      const gleich = werte.every((t) => t.start === werte[0].start && t.ende === werte[0].ende);
      probe({ bereich: "Kalender", route: `Gleichheit ${f.id} ${f.name}`, rolle: "mitarbeiter", erwartet: "alle Wege gleich",
        tatsaechlich: `${werte.length} Wege, ${gleich ? "gleich" : werte.map((t) => `${t.start}–${t.ende}`).join(" | ")}`, ok: werte.length > 0 && gleich });
    }
  });
});
