/* NODE_ENV=development: unter production verlangt der Server fuer Betreibercodes den zweiten Faktor; diese Probe meldet sich als Betreiber an. */
/* global document, window, getComputedStyle */
/* WP-21 Teil 2 (lokal, manuell, Wegwerfdaten): Bedienablaeufe statt Bildschirme.
   Fuehrt je Rolle und Viewport die Kernaufgaben tatsaechlich aus (tippen, ausfuellen, absenden) und meldet je Aufgabe
   bestanden oder nicht mit Zahlen: Taps, kleinstes getipptes Ziel, verdeckte oder nicht erreichbare Ziele, Seitenbreite,
   Ziele unter 24 px, Innenscroll-Bereiche, Hinweis "Fuer Tablet und Rechner ausgelegt".
   Viewports: die fuenf der Matrix (Hochformat, Tablet) und die drei Querformate der Telefone (740x360, 844x390, 932x430).
   Dazu eine Tastatur- und Vorlesesoftware-Probe (Fokus, Rollen, Namen, Escape) fuer Seitenleiste, Scrollbereiche und Blaetter.
   Der Server laeuft nur auf 127.0.0.1, mit Zufallsschluessel und frischem Datenordner; es gibt keine echten Personendaten
   (Demo-Bestand mit erfundenen Namen) und nie die Passwortdatei der Staging-Umgebung.
   Aufruf:  npx vite build ; node pruefungen/browser/geraete-wp21-ablaeufe.mjs
   Umgebung (optional): WP21_DIST=<Ordner mit dem Bauergebnis>  WP21_ROLLEN=mitarbeiter,planer  WP21_VIEWPORTS=360x740,740x360  WP21_AUFGABEN=stempeln,plan
                        WP21_JSON=<Pfad>  WP21_BILDER=<Ordner>  WP21_KANAL=msedge  WP21_SONDEN=0 (Tastaturprobe auslassen)
   Kein CI-Bestandteil. */
import { chromium } from "playwright-core";
import { spawn } from "node:child_process";
import { mkdtemp, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { GERAETE_VIEWPORTS, GERAETE_VIEWPORTS_QUER, ZIEL_MINDEST } from "../../src/ui/geraete.js";
import { messeSeite } from "./geraete-messung.mjs";
import { personTag, demobestand } from "../../src/lib/fachlogik.js";
import { heute } from "../../src/lib/datum.js";
import { totp, base32Dekodieren } from "../../server/lib/zweifaktor.mjs";
import { BRANCHENMODULE } from "../../server/lib/branchenmodule.mjs";

/* Unter werkzeug/isoliert.sh sind nur CENTRIC_*, E2E_* und PLAYWRIGHT_* zulässig: WP21_X gilt auch als E2E_WP21_X. */
const ENV = (n) => process.env["E2E_" + n] ?? process.env[n];
const WT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..").split(path.sep).join("/");
const PORT = Number(ENV("PORT") || 3222), BASE = `http://127.0.0.1:${PORT}`;
const ADMIN = "lokal-admin-" + Math.random().toString(36).slice(2), RAUM = "lokal-wp21-abl";
const ALLE_VP = [...GERAETE_VIEWPORTS, ...GERAETE_VIEWPORTS_QUER].map(({ w, h }) => ({ w, h }));
const VIEWPORTS = ENV("WP21_VIEWPORTS")
  ? ENV("WP21_VIEWPORTS").split(",").map((s) => s.split("x").map(Number)).map(([w, h]) => ({ w, h })) : ALLE_VP;
const NUR_AUFGABEN = ENV("WP21_AUFGABEN") ? ENV("WP21_AUFGABEN").split(",") : null;
const ROLLEN_ALLE = ["mitarbeiter", "subplaner", "planer", "leitung", "betriebsrat", "betreiber"];
const ROLLEN = (ENV("WP21_ROLLEN") || ROLLEN_ALLE.join(",")).split(",").filter((r) => ROLLEN_ALLE.includes(r));
const addTage = (iso, n) => { const d = new Date(iso + "T12:00:00Z"); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
const HEUTE = heute();
/** zweiter Betreibercode (nur für die Zwei-Faktor-Einrichtung: danach verlangt er einen Code, die übrigen Aufgaben melden sich mit dem ersten an) */
const ZUSATZ = { betreiber2: null, wachName: null };

/* ---------------- Server ---------------- */
const daten = await mkdtemp(path.join(tmpdir(), "centric-wp21-abl-"));
const srv = spawn(process.execPath, ["server.mjs"], { cwd: WT, stdio: "ignore",
  env: { ...process.env, CENTRIC_LAUSCHADRESSE: "127.0.0.1", PORT: String(PORT), CENTRIC_STATIK: ENV("WP21_DIST") || WT + "/dist", CENTRIC_DATEN: daten, CENTRIC_ABLAGE: "dateien",
    CENTRIC_ADMIN: ADMIN, CENTRIC_PFEFFER: "lokal-pfeffer", CENTRIC_VERTRAUTE_PROXYS: "127.0.0.1,::1", NODE_ENV: "development",
    CENTRIC_DEMO: "true", CENTRIC_SELBSTSTART: "true",
    /* WP-21 Teil 7: „Schichtfolge übernehmen“ des Kontischicht-Assistenten braucht die Pflege der Schichtmodelle (Vorgabe AUS); nur dieser Wegwerf-Server */
    CENTRIC_SCHICHTMODELL_PFLEGE: "true" } });
let xz = 0;
const j = async (p, bd, t) => { const a = await fetch(BASE + p, { method: bd ? "POST" : "GET", headers: { "content-type": "application/json", "x-forwarded-for": `10.9.1.${++xz}`, ...(t ? { authorization: "Bearer " + t } : {}) }, body: bd ? JSON.stringify(bd) : undefined }); return { s: a.status, d: await a.json().catch(() => ({})) }; };
for (let i = 0; i < 50; i++) { try { if ((await fetch(BASE + "/gesund")).ok) break; } catch { /* Server startet noch */ } await new Promise((r) => setTimeout(r, 200)); }

/* ---------------- Werkzeuge ---------------- */
const zeilen = [];
const kurzText = (x) => String(x && x.message ? x.message : x).split("\n")[0].replace(/\s+/g, " ").slice(0, 110);

/** Stand eines Zielelements nach dem Scrollen: Groesse, im Bild, nicht von einem anderen Element verdeckt. */
function zielStand(el) {
  const r = el.getBoundingClientRect(), fw = window.innerWidth, fh = window.innerHeight;
  const cx = Math.min(Math.max(r.left + r.width / 2, 0), fw - 1), cy = Math.min(Math.max(r.top + r.height / 2, 0), fh - 1);
  const oben = document.elementFromPoint(cx, cy);
  /* Elemente mit pointer-events:none (Meldungsstreifen) nimmt elementFromPoint nicht wahr; sie nehmen keine Eingaben an und gelten nicht als verdeckt. */
  const bedeckt = getComputedStyle(el).pointerEvents === "none" ? false : (!oben || !(oben === el || el.contains(oben) || oben.contains(el)));
  const wer = oben ? (oben.tagName.toLowerCase() + (typeof oben.className === "string" && oben.className ? "." + oben.className.trim().split(/\s+/)[0] : "")) : "nichts";
  return { w: Math.round(r.width), h: Math.round(r.height), imBild: r.left >= -1 && r.right <= fw + 1 && r.top >= -1 && r.bottom <= fh + 1, bedeckt, wer };
}

class NichtPruefbar extends Error {}
class Lauf {
  constructor(pg, rolle, vp, schale) { Object.assign(this, { pg, rolle, vp, schale, dialoge: [] }); this.neu(); }
  neu() { this.taps = 0; this.hind = []; this.mess = []; this.klein = [Infinity, Infinity]; this.notiz = []; }
  /** Ein Ziel antippen: erreichbar (scrollbar, nicht verdeckt), mindestens 24 px, dann klicken. */
  async tippe(loc, name, opt = {}) {
    const el = loc.first();
    await el.waitFor({ state: "visible", timeout: opt.warte || 6000 });
    let g;
    /* ein Neuzeichnen waehrend der Messung (Element kurz nicht im DOM) ist kein Befund: einmal erneut messen */
    for (let v = 0; v < 2; v++) {
      try {
        await el.scrollIntoViewIfNeeded();
        g = await el.evaluate(zielStand);
        if (g.bedeckt || !g.imBild) { await el.evaluate((e) => e.scrollIntoView({ block: "center", inline: "center" })); g = await el.evaluate(zielStand); }
        break;
      } catch (x) { if (v || !/not attached|detached|not stable/i.test(String(x.message))) throw x; await el.waitFor({ state: "visible", timeout: 5000 }); }
    }
    if (g.bedeckt) this.hind.push(`${name}: verdeckt von ${g.wer}`);
    else if (!g.imBild && !opt.breitOk) this.hind.push(`${name}: nicht ganz im Bild (${g.w}x${g.h})`);
    if (g.w < ZIEL_MINDEST - 0.5 || g.h < ZIEL_MINDEST - 0.5) this.hind.push(`${name}: Ziel ${g.w}x${g.h} unter ${ZIEL_MINDEST} px`);
    this.klein = [Math.min(this.klein[0], g.w), Math.min(this.klein[1], g.h)];
    this.taps++;
    /* ein Neuzeichnen zwischen Messung und Klick (Element nicht mehr im DOM) ist kein Befund: einmal erneut versuchen */
    try { await el.click({ timeout: 20000 }); } catch (x) { if (!/not attached|detached|not stable/i.test(String(x.message))) throw x; await el.waitFor({ state: "visible", timeout: 5000 }); await el.click({ timeout: 20000 }); }
    return g;
  }
  async messe(was) {
    const m = await this.pg.evaluate(messeSeite, ZIEL_MINDEST); this.mess.push({ was, ...m });
    /* WP21_BILDER_ALLE=<Ordner>: von jeder Messstelle ein Bild der ganzen Seite (nur zur Sichtprüfung, nicht versioniert) */
    if (ENV("WP21_BILDER_ALLE")) await this.pg.screenshot({ path: `${ENV("WP21_BILDER_ALLE")}/${this.rolle}-${this.vp.w}x${this.vp.h}-${this.id || "x"}-${was}.png` }).catch(() => {});
    return m;
  }
  /** Bild eines Bereichs (nur mit WP21_BILDER_ALLE, zur Sichtprüfung). */
  async bild(loc, was) { const d = ENV("WP21_BILDER_ALLE"); if (d) await loc.first().screenshot({ path: `${d}/${this.rolle}-${this.vp.w}x${this.vp.h}-${this.id || "x"}-${was}.png` }).catch(() => {}); }
  async sicht(text, opt = {}) { await this.pg.getByText(text, { exact: false }).locator("visible=true").first().waitFor({ state: "visible", timeout: opt.warte || 7000 }); }
  /** Text sichtbar und im Bild (Fehlertexte muessen ohne Scrollen lesbar sein). */
  async textImBild(text, opt = {}) {
    const el = this.pg.getByText(text, { exact: false }).locator("visible=true").first();
    await el.waitFor({ state: "visible", timeout: opt.warte || 7000 });
    const g = await el.evaluate(zielStand);
    return { ...g, region: await el.evaluate((e) => !!e.closest('[role="status"], [role="alert"], [aria-live]')) };
  }
}

async function aufgabe(c, id, titel, fn, { hart = true } = {}) {
  if (NUR_AUFGABEN && !NUR_AUFGABEN.includes(id)) return;
  c.neu(); c.id = id;
  const z = { rolle: c.rolle, vp: `${c.vp.w}x${c.vp.h}`, id, titel };
  try { await fn(c); z.ok = true; } catch (x) { z.ok = false; if (x instanceof NichtPruefbar) z.np = true; z.fehler = kurzText(x); if (ENV("WP21_BILDER")) await c.pg.screenshot({ path: `${ENV("WP21_BILDER")}/FEHL-${c.rolle}-${c.vp.w}x${c.vp.h}-${id}.png` }).catch(() => {}); }
  z.taps = c.taps; z.hind = c.hind.slice(0, 5); z.notiz = c.notiz.slice(0, 5);
  z.klein = Number.isFinite(c.klein[0]) ? `${c.klein[0]}x${c.klein[1]}` : "-";
  z.quer = c.mess.some((m) => m.doc > m.fenster || m.body > m.fenster);
  z.zuKlein = Math.max(0, ...c.mess.map((m) => m.zuKlein));
  z.innen = Math.max(0, ...c.mess.map((m) => m.innen.length));
  z.innenListe = [...new Set(c.mess.flatMap((m) => m.innen))].slice(0, 3);
  z.hinweisH = c.mess.some((m) => m.hinweis);
  z.zuKleinListe = c.mess.flatMap((m) => m.zuKleinListe).slice(0, 4);
  if (z.np) z.ok = null;
  if (z.ok && (c.hind.length || z.quer || (hart && z.zuKlein > 0))) z.ok = false;
  zeilen.push(z);
}

async function tourZu(pg) {
  for (const zu of ['[aria-label="Tour schließen"]', 'button:has-text("Später")', 'button:has-text("Tour überspringen")']) { const t = pg.locator(zu).first(); if (await t.count()) await t.click().catch(() => {}); }
  await pg.waitForTimeout(250);
}
async function anmelden(b, vp, code, rolle) {
  const cx = await b.newContext({ viewport: { width: vp.w, height: vp.h }, serviceWorkers: "block", hasTouch: vp.w < 1000, isMobile: false });
  const pg = await cx.newPage(); const fehler = [];
  pg.on("pageerror", (x) => fehler.push(kurzText(x)));
  await pg.goto(BASE + "/", { waitUntil: "load", timeout: 60000 }); 
  /* Stehen Demozugänge offen, zeigt die Anmeldeseite zuerst deren Liste; das Feld für den Code folgt hinter „Ich habe einen Zugangscode“. */
  await pg.waitForSelector('#code, button:has-text("Ich habe einen Zugangscode")', { timeout: 30000 });
  if (!(await pg.locator("#code").count())) await pg.getByRole("button", { name: "Ich habe einen Zugangscode" }).click();
  await pg.locator("#code").fill(code, { timeout: 30000 });
  await pg.getByRole("button", { name: /anmelden/i }).first().click();
  await pg.waitForSelector(".m-tabs, .kopfleiste", { timeout: 30000 }).catch(() => {});
  await pg.waitForTimeout(700); await tourZu(pg);
  const c = new Lauf(pg, rolle, vp, rolle === "mitarbeiter" ? "mobil" : "rechner");
  pg.on("dialog", (d) => { c.dialoge.push(d.message().slice(0, 80)); d.accept().catch(() => {}); });
  c.cx = cx; c.fehler = fehler; return c;
}
/** Eine Aufgabe in frischer Sitzung: Anmeldung hoechstens dreimal versucht; scheitert sie, steht die Aufgabe als nicht bestanden da,
    der Lauf geht weiter (ein Haenger der Wegwerf-Oberflaeche beendet nicht die ganze Messung). */
async function frisch(b, vp, code, r, vi, id, titel, fn) {
  let c = null, letzter = null;
  for (let v = 0; v < 3 && !c; v++) { try { c = await anmelden(b, vp, code, r); } catch (x) { letzter = x; } }
  if (!c) { zeilen.push({ rolle: r, vp: `${vp.w}x${vp.h}`, id, titel, ok: false, fehler: "ANMELDUNG NICHT MOEGLICH: " + kurzText(letzter), taps: 0, hind: [], notiz: [], klein: "-" }); return; }
  c.vi = vi;
  try {
    await aufgabe(c, id, titel, fn);
    if (c.fehler.length) zeilen.push({ rolle: r, vp: `${vp.w}x${vp.h}`, id: "seitenfehler", titel: "Seitenfehler", ok: false, fehler: c.fehler.join("|"), taps: 0, hind: [], notiz: [], klein: "-" });
  } finally { await c.cx.close().catch(() => {}); }
}
/** Ansicht der Rechneransicht oeffnen: bis 1024 px ueber Menuetaste und Seitenleiste. */
async function geheZu(c, ansicht) {
  const { pg } = c;
  const m = pg.locator(".kopf-menue:visible").first();
  if (await m.count() && (await pg.locator(".seitenleiste.offen").count()) === 0) await c.tippe(m, "Menütaste");
  await pg.waitForTimeout(250);
  const l = pg.locator(".seitenleiste .slink").filter({ hasText: new RegExp("^\\s*" + ansicht.replace(/[()]/g, "\\$&") + "\\s*\\d*\\s*$") }).first();
  if (!(await l.count())) throw new Error(`Ansicht „${ansicht}“ fehlt in der Navigation dieser Rolle`);
  await c.tippe(l, `Navigation „${ansicht}“`);
  await pg.waitForTimeout(700);
}
const knopf = (pg, name) => pg.getByRole("button", { name }).locator("visible=true");

/* ---------------- Aufgaben ---------------- */
const MITARBEITER = {
  async stempeln(c) {
    const { pg } = c;
    await c.tippe(knopf(pg, /^Einstempeln$/), "Einstempeln");
    await c.sicht("Eingestempelt"); await c.messe("eingestempelt");
    /* Das Speichern des Einstempelns kann auf dem Wegwerf-Server dauern; solange steht die Schaltfläche auf "Wird gespeichert …". */
    await c.tippe(knopf(pg, /^Ausstempeln$/), "Ausstempeln", { warte: 45000 });
    await c.sicht("Dienst erfasst"); await c.messe("ausgestempelt");
  },
  async stempelFehler(c) {
    const { pg } = c;
    await pg.route("**/api/stempeln", (r) => r.fulfill({ status: 422, contentType: "application/json", body: JSON.stringify({ ok: false, code: "TEST", fehler: "Testfall: Stempel abgelehnt (Wegwerfdaten)" }) }));
    await c.tippe(knopf(pg, /^Einstempeln$/), "Einstempeln");
    const t = await c.textImBild(/^Stempel abgelehnt:/);
    c.notiz.push(`Fehlertext im Bild ${t.imBild ? "ja" : "NEIN"}, verdeckt ${t.bedeckt ? "JA" : "nein"}, Live-Region ${t.region ? "ja" : "NEIN"}`);
    if (!t.imBild) c.hind.push("Fehlertext nicht ganz im Bild");
    if (t.bedeckt) c.hind.push(`Fehlertext verdeckt von ${t.wer}`);
    if (!t.region) c.hind.push("Fehlertext ohne Live-Region (Vorlesesoftware meldet ihn nicht)");
    await c.sicht("Erneut senden"); await c.messe("abgelehnt");
    await c.tippe(knopf(pg, /^Zur Kenntnis$/), "Zur Kenntnis");
    await pg.waitForTimeout(500);
    if (await knopf(pg, /^Erneut senden$/).count()) throw new Error("abgelehnter Stempel bleibt nach „Zur Kenntnis“ stehen");
    await pg.unroute("**/api/stempeln");
  },
  async plan(c) {
    const { pg } = c;
    await c.tippe(pg.locator(".m-tabs button", { hasText: /^Plan$/ }), "Reiter Plan");
    /* Mein Plan startet seit W3 in der Wochenansicht; dieser Ablauf misst die Liste (Tag antippen, Tausch suchen) */
    await c.tippe(pg.locator('main button, main [role="radio"], main [role="tab"]').filter({ hasText: /^Liste$/ }), "Ansicht Liste");
    await pg.waitForTimeout(500);
    const filter = await pg.evaluate(() => { const row = document.querySelector("main .reiterreihe"); if (!row) return null;
      const fw = window.innerWidth; const bt = [...row.querySelectorAll("button")]; const r = row.getBoundingClientRect();
      return { n: bt.length, imBild: bt.filter((b) => { const q = b.getBoundingClientRect(); return q.left >= 0 && q.right <= fw + 1; }).length, scroll: row.scrollWidth, breit: row.clientWidth, links: Math.round(r.left), rechts: Math.round(r.right) }; });
    if (filter) c.notiz.push(`Schnellfilter ${filter.imBild} von ${filter.n} ohne Wischen im Bild (${filter.scroll} in ${filter.breit} px)`);
    if (filter && filter.imBild < filter.n) c.hind.push(`Schnellfilter: nur ${filter.imBild} von ${filter.n} ohne Wischen erreichbar (${filter.scroll} in ${filter.breit} px)`);
    /* die Ansicht wird nachgeladen (Ladeschirm): auf den ersten Dienst warten, bevor gezaehlt wird */
    await pg.locator('main [role="button"]').filter({ hasText: /\d{2}:\d{2}\s*–\s*\d{2}:\d{2}/ }).first().waitFor({ state: "visible", timeout: 8000 }).catch(() => {});
    const tage = await pg.locator('main [role="button"]').filter({ hasText: /\d{2}:\d{2}\s*–\s*\d{2}:\d{2}/ }).count();
    c.notiz.push(`${tage} Dienste in der Liste`);
    if (tage < 1) { if (ENV("WP21_BILDER")) await pg.screenshot({ path: `${ENV("WP21_BILDER")}/PLAN-${c.vp.w}.png` }); throw new Error("keine Dienste in der Plan-Liste"); }
    await c.messe("plan");
    await c.tippe(pg.locator('main [role="button"]').filter({ hasText: /\d{2}:\d{2}\s*–\s*\d{2}:\d{2}/ }), "Tag öffnen");
    const blatt = pg.locator(".m-blatt").first(); await blatt.waitFor({ state: "visible", timeout: 4000 });
    const bl = await blatt.evaluate((e) => { const r = e.getBoundingClientRect(); return { h: Math.round(r.height), fh: window.innerHeight, scroll: e.scrollHeight > e.clientHeight + 1 }; });
    c.notiz.push(`Blatt ${bl.h} von ${bl.fh} px Höhe${bl.scroll ? ", scrollt" : ""}`);
    await c.tippe(pg.locator(".m-blatt button", { hasText: "Tausch für diesen Tag suchen" }), "Tausch für diesen Tag suchen");
    /* seit der Rueckfrage (Veroeffentlichung ist fuer alle sichtbar) braucht das Gesuch einen zweiten Tipp */
    await c.tippe(pg.locator(".m-blatt button", { hasText: "Jetzt veröffentlichen" }), "Jetzt veröffentlichen");
    await c.sicht("Tauschgesuch eingestellt", { warte: 4000 });
    await c.messe("tausch");
  },
  async antrag(c) {
    const { pg } = c;
    await c.tippe(pg.locator(".m-tabs button", { hasText: "Anliegen" }), "Reiter Anliegen");
    await c.tippe(knopf(pg, /^Frei beantragen$/), "Frei beantragen");
    const blatt = pg.locator(".m-blatt").first(); await blatt.waitFor({ state: "visible", timeout: 4000 });
    const tag = addTage(HEUTE, 20 + c.vp.w % 17 + Math.round(c.vp.h / 100));
    const felder = blatt.locator('input[type="date"]');
    await felder.nth(0).fill(tag); await felder.nth(1).fill(tag);
    await blatt.locator("input:not([type=date])").first().fill("Wegwerfdaten WP-21");
    await c.messe("antrag-blatt");
    await c.tippe(pg.locator(".m-blatt button", { hasText: "Antrag stellen" }), "Antrag stellen");
    await c.sicht("Antrag abgesendet", { warte: 4000 });
    await c.sicht("Meine Anträge");
    await c.messe("antrag-gestellt");
  },
  async antragFehler(c) {
    const { pg } = c;
    await c.tippe(pg.locator(".m-tabs button", { hasText: "Anliegen" }), "Reiter Anliegen");
    await c.tippe(knopf(pg, /^Frei beantragen$/), "Frei beantragen");
    const blatt = pg.locator(".m-blatt").first(); await blatt.waitFor({ state: "visible", timeout: 4000 });
    const felder = blatt.locator('input[type="date"]');
    await felder.nth(0).fill(addTage(HEUTE, 40)); await felder.nth(1).fill(addTage(HEUTE, 35));
    const vorher = await pg.evaluate(() => document.body.innerText.length);
    await c.tippe(pg.locator(".m-blatt button", { hasText: "Antrag stellen" }), "Antrag stellen (Ende vor Beginn)");
    await pg.waitForTimeout(600);
    const meldung = await pg.evaluate(() => /Ende|liegt vor|vor dem Beginn|ungültig/i.test([...document.querySelectorAll('[role="alert"], [role="status"], .m-blatt')].map((e) => e.textContent).join(" ")));
    const blattNoch = (await pg.locator(".m-blatt").count()) > 0;
    c.notiz.push(`Ende vor Beginn: Blatt ${blattNoch ? "bleibt offen" : "schließt"}, Fehlertext ${meldung ? "ja" : "NEIN"} (Seitenlänge ${vorher})`);
    if (!blattNoch || !meldung) throw new Error("Ende vor Beginn wird ohne Fehlertext angenommen");
    await pg.keyboard.press("Escape");
  },
  async krank(c) {
    const { pg } = c;
    await c.tippe(pg.locator(".m-tabs button", { hasText: "Anliegen" }), "Reiter Anliegen");
    await c.tippe(knopf(pg, /^Krank melden$/), "Krank melden (Anliegen)");
    const dlg = pg.getByRole("dialog", { name: "Krankmeldung" }); await dlg.waitFor({ state: "visible", timeout: 4000 });
    const tag = addTage(HEUTE, 3 + (c.vp.w % 11) + Math.round(c.vp.h / 200));
    const felder = dlg.locator('input[type="date"]'); await felder.nth(0).fill(tag); await felder.nth(1).fill(tag);
    await c.messe("krank-blatt");
    await c.tippe(dlg.getByRole("button", { name: /^Krank melden$/ }), "Krank melden (Blatt)");
    await c.sicht(/Krankmeldung (erfasst|eingegangen)/, { warte: 5000 });   // RB-2: Beschäftigte melden „eingegangen“
    await c.tippe(dlg.getByRole("button", { name: /^Schließen$/ }), "Schließen");
  },
  async mehr(c) {
    const { pg } = c;
    await c.tippe(pg.locator(".m-tabs button", { hasText: "Mehr" }), "Reiter Mehr");
    await pg.waitForTimeout(400); await c.messe("mehr");
  },
};

/* Aufgaben der Rechneransicht (Planung, Leitung, Schichtverantwortung, Betriebsrat, Betreiber) */
async function tagOeffnen(c) {
  const { pg } = c;
  if (c.rolle === "subplaner") {
    /* Die Schichtverantwortung hat keinen Monatsplan (plan.view.all fehlt); den Tag oeffnet sie im Lagebild. */
    await geheZu(c, "Lagebild"); await c.messe("lagebild");
    await c.tippe(knopf(pg, /^Tag öffnen$/), "Tag öffnen");
  } else {
    await geheZu(c, "Monatsplan");
    await c.messe("monatsplan");
    const tag = pg.locator('[role="gridcell"][aria-label^="Tag · "]').or(pg.getByRole("button", { name: /^\d+\. / })).locator("visible=true");
    const n = await tag.count(); c.notiz.push(`${n} Tage bedienbar`);
    if (!n) throw new Error("kein Tag im Monatsplan bedienbar");
    /* der heutige Tag, sonst der erste */
    const heut = pg.locator('[aria-label*="heute"]').locator("visible=true");
    await c.tippe((await heut.count()) ? heut : tag, "Tag öffnen");
  }
  const dlg = pg.getByRole("dialog").first(); await dlg.waitFor({ state: "visible", timeout: 4000 });
  const st = await dlg.evaluate((e) => { const r = e.getBoundingClientRect(); const back = e.closest(".sheet-back"); return { h: Math.round(r.height), fh: window.innerHeight, rollt: !!back && back.scrollHeight > back.clientHeight + 1, imFenster: r.left >= -1 && r.right <= window.innerWidth + 1 }; });
  c.notiz.push(`Tagesblatt ${st.h} von ${st.fh} px${st.rollt ? ", scrollt" : ""}`);
  if (!st.imFenster) c.hind.push("Tagesblatt ragt seitlich aus dem Fenster");
  await c.messe("tag-offen");
  await pg.keyboard.press("Escape"); await pg.waitForTimeout(400);
  if (await pg.getByRole("dialog").count()) throw new Error("Tagesblatt lässt sich nicht mit Escape schließen");
}
async function planFreigeben(c) {
  const { pg } = c;
  await geheZu(c, "Monatsplan");
  await pg.waitForTimeout(500);
  if (!(await knopf(pg, /^(Plan freigeben|Erneut freigeben)$/).count()))
    throw new Error("NICHT AUSFÜHRBAR: die Schaltfläche „Plan freigeben“ wird dieser Rolle nicht angeboten (Recht plan.publish steht in keiner Rolle der Rechtematrix)");
  await c.tippe(knopf(pg, /^(Plan freigeben|Erneut freigeben)$/), "Plan freigeben");
  await pg.waitForTimeout(600);
  if (c.dialoge.length) c.notiz.push(`Rückfrage: ${c.dialoge[c.dialoge.length - 1]}`);
  await c.sicht("Freigegeben"); await c.messe("freigegeben");
}
async function antragEntscheiden(c) {
  const { pg } = c;
  await geheZu(c, "Anträge"); await c.messe("antraege");
  const gen = knopf(pg, /^(Genehmigen|Mitzeichnen)$/).and(pg.locator(":not([disabled])"));
  const n = await gen.count(); c.notiz.push(`${n} offene Anträge entscheidbar`);
  if (!n) throw new NichtPruefbar("keine entscheidbaren Anträge mehr vorhanden (die Wegwerfdaten haben nur wenige; frühere Aufgaben haben sie entschieden)");
  await c.tippe(gen, "Genehmigen");
  /* entschieden ist der Antrag, wenn er aus der Liste der offenen verschwindet (die Meldung steht nur drei Sekunden und kann auf dem
     Wegwerf-Server vor dem Warten schon wieder weg sein); bei mehrstufiger Genehmigung genuegt "Mitgezeichnet" */
  const ende = Date.now() + 15000; let weniger = false, mitgezeichnet = false;
  const mg = pg.getByText("Mitgezeichnet", { exact: false }).locator("visible=true").first();
  while (Date.now() < ende) {
    if ((await gen.count()) < n) { weniger = true; break; }
    if (await mg.count()) { mitgezeichnet = true; break; }
    await pg.waitForTimeout(300);
  }
  if (!weniger && !mitgezeichnet) throw new Error("Antrag bleibt nach „Genehmigen“ offen");
  await c.messe("entschieden");
}
async function uebergabe(c) {
  const { pg } = c;
  await geheZu(c, "Übergabe"); await c.messe("uebergabe");
  await pg.locator("main input[type=date]").first().fill(addTage(HEUTE, -1 - (c.vi || 0))); await pg.waitForTimeout(400);
  const feld = pg.locator("main textarea:not([disabled])").first();
  await feld.waitFor({ state: "visible", timeout: 4000 }).catch(() => { throw new Error("keine offene Übergabe zum Ausfüllen"); });
  await feld.fill("Wegwerfdaten WP-21: Lage ruhig.");
  await c.tippe(knopf(pg, /^Übergabe abschließen$/), "Übergabe abschließen");
  await c.sicht("erfasst", { warte: 5000 }); await c.messe("uebergabe-erfasst");
}
async function krankPlanung(c) {
  const { pg } = c;
  await c.tippe(pg.locator(".tabbar button", { hasText: "Krank" }), "Krank (Leiste unten)");
  const dlg = pg.getByRole("dialog", { name: "Krankmeldung" }); await dlg.waitFor({ state: "visible", timeout: 4000 });
  const tag = addTage(HEUTE, 4 + (c.vp.w % 13) + Math.round(c.vp.h / 150));
  const felder = dlg.locator('input[type="date"]'); await felder.nth(0).fill(tag); await felder.nth(1).fill(tag);
  await c.messe("krank-blatt");
  await c.tippe(dlg.getByRole("button", { name: /^Krank melden$/ }), "Krank melden (Blatt)");
  /* Weist der Server die Meldung ab, schliesst sich das Blatt und ein Band nennt die fehlende Schreibberechtigung. */
  const ergebnis = await Promise.race([
    dlg.getByText(/Krankmeldung (erfasst|eingegangen)|Lücke \d+ von/).first().waitFor({ state: "visible", timeout: 15000 }).then(() => "weiter"),
    pg.getByText("Diese Änderung ist mit deiner Rolle nicht zulässig").first().waitFor({ state: "visible", timeout: 15000 }).then(() => "abgewiesen"),
  ]).catch(() => "nichts");
  if (ergebnis === "abgewiesen") throw new Error("SERVER-RECHT: die Krankmeldung wird abgewiesen (Band „Diese Änderung ist mit deiner Rolle nicht zulässig“, Keine Schreibberechtigung); das Blatt schließt sich");
  if (ergebnis === "nichts") throw new Error("nach „Krank melden“ erscheint weder die Bestätigung noch eine Meldung");
  const luecken = await dlg.getByText(/Lücke \d+ von \d+/).first().textContent().catch(() => "");
  c.notiz.push(luecken ? `Dienste betroffen: ${luecken.trim()}` : "keine Dienste betroffen");
  const band = pg.getByText("Diese Änderung ist mit deiner Rolle nicht zulässig").first();
  const abgewiesen = new Error("SERVER-RECHT: die Krankmeldung wird nach dem Absenden abgewiesen (Band „Diese Änderung ist mit deiner Rolle nicht zulässig“, Keine Schreibberechtigung); das Blatt schließt sich" + (luecken ? " (Tag mit Dienst: " + luecken.trim() + ")" : ""));
  try {
    for (let i = 0; i < 6 && !(await dlg.getByText(/Krankmeldung (erfasst|eingegangen)/).count()); i++) {
      const w = dlg.getByRole("button", { name: /^(Fertig|Überspringen)/ }).locator("visible=true");
      if (!(await w.count())) break;
      await c.tippe(w, "Lücke überspringen");
    }
    await Promise.race([
      dlg.getByText(/Krankmeldung (erfasst|eingegangen)/).first().waitFor({ state: "visible", timeout: 8000 }),
      band.waitFor({ state: "visible", timeout: 8000 }).then(() => { throw abgewiesen; }),
    ]);
    await c.tippe(dlg.getByRole("button", { name: /^Schließen$/ }), "Schließen");
  } catch (x) {
    if (x === abgewiesen) throw x;
    if (await band.count()) throw abgewiesen;
    throw x;
  }
}
async function tauschboerse(c) {
  const { pg } = c;
  await geheZu(c, "Tauschbörse"); await c.messe("boerse");
  const ue = knopf(pg, /^Ich übernehme$/);
  if (await ue.count()) { await c.tippe(ue, "Ich übernehme"); await pg.waitForTimeout(500); c.notiz.push("Gesuch übernommen"); }
  else c.notiz.push("keine fremden Gesuche in der Liste");
  await c.tippe(knopf(pg, /^Gesuch einstellen$/), "Gesuch einstellen");
  const dlg = pg.getByRole("dialog").first(); await dlg.waitFor({ state: "visible", timeout: 4000 });
  await c.messe("gesuch-blatt");
  await pg.keyboard.press("Escape"); await pg.waitForTimeout(300);
}
const lesen = (name, optional) => async (c) => { await geheZu(c, name); await c.pg.waitForTimeout(300); await c.messe(name); if (optional) await optional(c); };

const AUFG = {
  subplaner: [["schichten", "Meine Schichten", lesen("Meine Schichten")], ["lage", "Lagebild lesen", lesen("Lagebild")], ["antraege", "Anträge entscheiden", antragEntscheiden],
    ["tagoeffnen", "Tag öffnen", tagOeffnen], ["uebergabe", "Schichtübergabe", uebergabe], ["krank", "Krankmeldung (Leiste unten)", krankPlanung], ["boerse", "Tauschbörse", tauschboerse]],
  planer: [["tagoeffnen", "Tag öffnen", tagOeffnen], ["antraege", "Anträge entscheiden", antragEntscheiden], ["uebergabe", "Schichtübergabe", uebergabe],
    ["krank", "Krankmeldung (Leiste unten)", krankPlanung], ["boerse", "Tauschbörse lesen", lesen("Tauschbörse")],
    ["pruefung", "Prüfung lesen", lesen("Prüfung")], ["einsatz", "Personaleinsatz lesen", lesen("Personaleinsatz")], ["personal", "Personal lesen", lesen("Personal")]],
  leitung: [["freigeben", "Plan freigeben", planFreigeben], ["antraege", "Anträge entscheiden", antragEntscheiden], ["tagoeffnen", "Tag öffnen", tagOeffnen],
    ["krank", "Krankmeldung (Leiste unten)", krankPlanung], ["boerse", "Tauschbörse lesen", lesen("Tauschbörse")],
    ["abrechnung", "Abrechnungsdaten lesen", lesen("Abrechnungsdaten")],
    ["betrieb", "Betrieb: Rollen und Rechte", lesen("Betrieb", async (c) => {
      const r = c.pg.getByText("Rollen und Rechte").locator("visible=true").first();
      if (await r.count()) { await r.scrollIntoViewIfNeeded(); c.notiz.push("Rollen und Rechte erreichbar"); await c.messe("rollen-und-rechte"); } else c.notiz.push("Abschnitt Rollen und Rechte nicht gefunden"); })]],
  betriebsrat: [["tagoeffnen", "Monatsplan lesen, Tag öffnen", tagOeffnen], ["pruefung", "Prüfung lesen", lesen("Prüfung")],
    ["auswertung", "Auswertung (Betriebsrat) lesen", lesen("Auswertung (Betriebsrat)")], ["hilfe", "Hilfe lesen", lesen("Hilfe")]],
  /* Pflege (Seniorenzentrum Lindenhof): dort ist das Paket Übergabe gebucht; Nordwacht (Sicherheit) hat keine Übergabe. */
  betreiber: [["mandanten", "Mandanten ansehen", async (c) => { await geheZu(c, "Mandanten"); await c.messe("liste");
      const z = c.pg.locator("main").getByRole("button").filter({ hasText: /Demo|WP|Betrieb|Mandant|Öffnen|Details/i }).locator("visible=true"); if (await z.count()) { await c.tippe(z, "Mandant öffnen"); await c.pg.waitForTimeout(700); await c.messe("detail"); } else c.notiz.push("kein Mandant zum Öffnen"); }],
    ["rechnungen", "Rechnungen ansehen", lesen("Rechnungen")], ["tarife", "Tarife ansehen", lesen("Tarife")]],
};
/* WP-21 Teil 6 (Telefonfreigabe weiterer Ansichten): je Ansicht das Öffnen und Lesen an allen Viewports (Seite nicht quer, keine Ziele unter 24 px,
   Bereiche mit eigenem Querscroll nur benannt), dazu drei Bedienaufgaben: Wunschtag antippen, Einsatz-Feld antippen, Jahresansicht umschalten. */
const TEL_LESEN = {
  subplaner: ["Übergabe", "Zeitachse", "Personaleinsatz", "Jahresansicht", "Bereitschaft", "Notrufe", "Offene Schichten", "Schwarzes Brett", "Wunschdienste",
    "Selbstplanung", "Sondereinsätze", "Planstand", "Untergrenzen", "Belastung", "Betriebsmittel", "Dienstbuch", "Einstellungen", "Qualifikationen", "Nachweise",
    "Kompetenzen", "Einarbeitung", "Verteilung", "Leistungsnachweis", "Start", "Ablauf", "Handbuch"],
  leitung: ["Personal", "Dienstarten", "Datenschutz", "Datenmitnahme", "Schichtfolge", "Lenkzeiten", "Belastbarkeit"],
};
const telId = (name) => "tel-" + name.toLowerCase().replace(/ä/g, "ae").replace(/ö/g, "oe").replace(/ü/g, "ue").replace(/ß/g, "ss").replace(/[^a-z0-9]+/g, "-");
for (const [rolle, namen] of Object.entries(TEL_LESEN)) for (const n of namen) AUFG[rolle].push([telId(n), `${n} lesen (Telefonfreigabe)`, lesen(n)]);
/* Betreiberkonsole (Teil 6): jede Ansicht der Konsole öffnen und messen. */
const TEL_BETREIBER = ["Mandanten", "Selbststarts", "Demozugänge", "Neuer Mandant", "Adressänderungen", "Rechnungen", "Tarife", "Rechner", "Pakete", "Meldungen", "Rückmeldungen", "Zwei-Faktor"];
for (const n of TEL_BETREIBER) AUFG.betreiber.push([telId("b " + n), `Betreiber ${n} lesen (Telefonfreigabe)`, lesen(n)]);
/* WP-21 Teil 7: Kernaufgaben der Betreiberkonsole am Telefon (Mandant anlegen: Assistent und Direktanlage, Rechnungslauf, Zwei-Faktor einrichten). */
const dlgKnopf = (pg, name) => pg.getByRole("dialog").getByRole("button", { name });
async function mandantAssistent(c, name) {
  const { pg } = c;
  await geheZu(c, "Mandanten"); await pg.waitForTimeout(400);
  await c.tippe(knopf(pg, /^Mandant anlegen$/), "Mandant anlegen (Kopf)");
  const dlg = pg.getByRole("dialog"); await dlg.waitFor({ state: "visible", timeout: 5000 });
  const st = await dlg.evaluate((e) => { const r = e.getBoundingClientRect(); return { imFenster: r.left >= -1 && r.right <= window.innerWidth + 1 }; });
  if (!st.imFenster) c.hind.push("Blatt „Neuen Mandanten einrichten“ ragt seitlich aus dem Fenster");
  await c.messe("assistent-1");
  const feld = dlg.getByPlaceholder("z. B. Wachdienst Süd GmbH"); await c.tippe(feld, "Name des Betriebs"); await feld.fill(name);
  for (let i = 2; i <= 5; i++) { await c.tippe(dlgKnopf(pg, "Weiter"), `Weiter (Schritt ${i - 1})`); await pg.waitForTimeout(250); await c.messe(`assistent-${i}`); }
  await c.tippe(dlgKnopf(pg, "Mandant anlegen"), "Mandant anlegen (Abschluss)");
  await c.sicht("angelegt", { warte: 5000 });
  if (await pg.getByRole("dialog").count()) throw new Error("das Blatt bleibt nach „Mandant anlegen“ offen");
}
AUFG.betreiber.push(
  ["tel-b-mandant-assistent", "Betreiber: Mandant per Assistent anlegen (Telefonfreigabe)", async (c) => {
    await mandantAssistent(c, "Wegwerf Betrieb Assistent");
    await c.messe("angelegt");
    if (!(await c.pg.getByText("Wegwerf Betrieb Assistent").count())) throw new Error("der neue Mandant steht nicht in der Liste");
  }],
  ["tel-b-mandant-direkt", "Betreiber: Mandant mit Zugangscodes anlegen (Telefonfreigabe)", async (c) => {
    const { pg } = c; await geheZu(c, "Neuer Mandant"); await pg.waitForTimeout(400); await c.messe("neu");
    const name = pg.getByPlaceholder("z. B. Nordwacht Sicherheitsdienste"); await c.tippe(name, "Name des Betriebs"); await name.fill("Wegwerf Betrieb Direkt");
    const sel = pg.locator("main select").first(); await c.tippe(sel, "Branche"); await sel.selectOption("pflege");
    const an = pg.getByPlaceholder("Straße, PLZ Ort"); await c.tippe(an, "Anschrift"); await an.fill("Beispielweg 1, 00000 Beispielstadt");
    const ko = pg.getByPlaceholder("Name, Telefon"); await c.tippe(ko, "Ansprechpartner"); await ko.fill("Erika Beispiel, 000");
    await c.tippe(pg.locator("main label").filter({ hasText: "Betriebsrat (kostenfrei)" }), "Zugang Betriebsrat");
    await c.messe("neu-ausgefuellt");
    await c.tippe(knopf(pg, /^Anlegen und Zugänge erzeugen$/), "Anlegen und Zugänge erzeugen");
    await c.sicht("ist angelegt", { warte: 15000 }); await pg.waitForTimeout(300);
    const codes = await pg.locator("main code").count(); c.notiz.push(`${codes} Zugangscodes angezeigt`);
    if (codes < 3) throw new Error("zu wenige Zugangscodes angezeigt");
    await c.messe("codes");
    /* die Bezeichnung der Rolle vor jedem Code muss lesbar sein (nicht auf wenige Zeichen zusammengedrückt oder abgeschnitten) */
    const zu = await pg.evaluate(() => [...document.querySelectorAll("main code")].map((k) => { const l = k.parentElement.firstElementChild.firstElementChild;
      return { text: l.textContent, breit: Math.round(l.getBoundingClientRect().width), roll: l.scrollWidth > l.clientWidth + 1 }; }));
    for (const x of zu) if (x.roll) c.hind.push(`Bezeichnung „${x.text}“ abgeschnitten (${x.breit} px breit)`);
    await c.tippe(knopf(pg, /^Kopieren$/), "Kopieren");
    await c.tippe(knopf(pg, /^Fertig$/), "Fertig"); await pg.waitForTimeout(500);
    await c.sicht("Mandanten", { warte: 4000 });
  }],
  ["tel-b-rechnung", "Betreiber: Rechnungslauf starten, Rechnung ausgeben (Telefonfreigabe)", async (c) => {
    const { pg } = c; await mandantAssistent(c, "Wegwerf Betrieb Rechnung");
    await geheZu(c, "Rechnungen"); await pg.waitForTimeout(400); await c.messe("rechnungen-leer");
    await c.tippe(knopf(pg, /^Rechnungslauf starten$/), "Rechnungslauf starten"); await pg.waitForTimeout(700);
    const pdf = knopf(pg, /^PDF$/);
    if (!(await pdf.count())) throw new Error("der Rechnungslauf hat keine Rechnung erzeugt (Schaltfläche „PDF“ fehlt)");
    await stillAus(c, "rechnung");
    const dl = pg.waitForEvent("download", { timeout: 4000 }).catch(() => null);
    await c.tippe(pdf, "Rechnung als PDF"); const d = await dl; c.notiz.push(d ? "PDF-Download ausgelöst" : "kein Download (Ausgabe im Blatt)");
    await pg.waitForTimeout(500); await c.messe("rechnung-pdf");
  }],
  ["tel-b-zweifaktor", "Betreiber: Zwei-Faktor einrichten (Telefonfreigabe)", async (c) => {
    const { pg } = c; if (!ZUSATZ.betreiber2) throw new Error("kein zweiter Betreibercode");
    await geheZu(c, "Zwei-Faktor"); await pg.waitForTimeout(400); await c.messe("zf");
    const karte = pg.locator(".karte").filter({ has: pg.getByText("Betreibercode (Anmeldung an der Konsole)", { exact: true }) }).first();
    const ausweis = karte.locator("input").first(); await c.tippe(ausweis, "Betreibercode"); await ausweis.fill(ZUSATZ.betreiber2);
    await c.tippe(karte.getByRole("button", { name: "Stand abfragen" }), "Stand abfragen"); await c.sicht("nicht eingerichtet", { warte: 6000 }); await c.messe("zf-stand");
    await c.tippe(karte.getByRole("button", { name: "Einrichten" }), "Einrichten");
    const geheim = karte.locator("[data-faktor-geheimnis]"); await geheim.waitFor({ state: "visible", timeout: 8000 }); await c.messe("zf-schluessel");
    const text = (await geheim.innerText()).replace(/\s+/g, "");
    const code = karte.locator("input").nth(1); await c.tippe(code, "Code aus der App"); await code.fill(totp(base32Dekodieren(text), Date.now()));
    await c.tippe(karte.getByRole("button", { name: "Mit Code bestätigen" }), "Mit Code bestätigen");
    await c.sicht("Wiederherstellungscodes", { warte: 8000 }); await pg.waitForTimeout(300); await c.messe("zf-codes");
    const abgelegt = karte.locator('input[type="checkbox"]').first(); await c.tippe(abgelegt, "Codes abgelegt");
    await c.tippe(karte.getByRole("button", { name: "Weiter" }), "Weiter"); await pg.waitForTimeout(500); await c.messe("zf-fertig");
  }],
);
/* WP-21 Teil 8 (Betreiberkonsole, übrige acht Ansichten): je Ansicht Öffnen, Messen (Seite nicht quer, nichts am Rand abgeschnitten, Ziele, Überschriftenebenen)
   und die Aktionen der Ansicht (Zeitraum, Zugänge, Zurückziehen, Sperren, Betriebe, Pakete, Pilot, Vorfall, Antwort). Gestartet nur mit Aufgaben „tel-b2-…“
   (dann erhält der Wegwerf-Bestand Pilot, Adressänderungen, Demozugänge und Rückmeldungen; erfundene Daten). */
const B2 = !!(NUR_AUFGABEN && NUR_AUFGABEN.some((x) => x.startsWith("tel-b2-")));
const B2DATEN = { zaehler: 0 };
/** Im Browser: Überschriftenebenen der Ansicht (genau eine h1, keine übersprungene Ebene; wie e2e/wcag-textabstand.spec.mjs). */
function ueberschriftenIn() {
  const sichtbar = (e) => { const r = e.getBoundingClientRect(); const s = getComputedStyle(e);
    return r.width > 0 && r.height > 0 && s.visibility !== "hidden" && s.display !== "none" && !e.closest("[aria-hidden='true']"); };
  const hs = [...document.querySelectorAll("main h1,main h2,main h3,main h4,main h5,main h6,main [role='heading'],[role='dialog'] h1,[role='dialog'] h2,[role='dialog'] h3")].filter(sichtbar)
    .map((e) => ({ n: e.tagName.match(/^H(\d)$/) ? Number(e.tagName[1]) : Number(e.getAttribute("aria-level")) || 2, t: (e.textContent || "").trim().slice(0, 30) }));
  const b = []; const h1 = hs.filter((h) => h.n === 1);
  if (h1.length !== 1) b.push(`${h1.length} h1 statt 1`);
  for (let i = 1; i < hs.length; i++) if (hs[i].n > hs[i - 1].n + 1) b.push(`h${hs[i - 1].n} -> h${hs[i].n} („${hs[i].t}“)`);
  return b;
}
/** Im Browser: Inhalt, der am Fensterrand abgeschnitten wird (auch wenn ein Elternteil ihn verdeckt, anders als messeSeite), und die Größen der Bedienelemente im Inhalt. */
function randUndZiele() {
  const fw = window.innerWidth;
  const sichtbar = (e) => { const r = e.getBoundingClientRect(); const s = getComputedStyle(e);
    return r.width > 0 && r.height > 0 && s.visibility !== "hidden" && s.display !== "none"; };
  const beschr = (e) => e.tagName.toLowerCase() + (typeof e.className === "string" && e.className ? "." + e.className.trim().split(/\s+/)[0] : "") + "|" + (e.getAttribute("aria-label") || e.textContent || e.value || "").trim().replace(/\s+/g, " ").slice(0, 24);
  const imBereich = (e) => !!e.closest(".scrollbereich");
  const abg = [...document.querySelectorAll("main *")].filter((e) => sichtbar(e) && !imBereich(e) && getComputedStyle(e).position !== "fixed" && !["SCRIPT", "STYLE"].includes(e.tagName)
    && (e.textContent || "").trim() && ([...e.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim()) || /^(BUTTON|INPUT|SELECT|TEXTAREA)$/.test(e.tagName))
    && (e.getBoundingClientRect().right > fw + 1 || e.getBoundingClientRect().left < -1)).slice(0, 5).map((e) => `${beschr(e)}@${Math.round(e.getBoundingClientRect().left)}..${Math.round(e.getBoundingClientRect().right)}`);
  const ziele = [...document.querySelectorAll('main button, main a[href], main input:not([type=hidden]), main select, main textarea, main summary, main [role=button], main [role=tab], main [role=switch], main [role=slider], [role=dialog] button, [role=dialog] input')]
    .filter((e) => sichtbar(e) && !e.disabled && !e.closest("[aria-hidden=true]")).map((e) => {
      let r = e.getBoundingClientRect(); const kasten = e.tagName === "INPUT" && /checkbox|radio/.test(e.type);
      if (kasten) { const l = e.closest("label"); if (l) r = l.getBoundingClientRect(); }
      return { w: Math.round(r.width), h: Math.round(r.height), n: beschr(e), schalter: e.getAttribute("role") === "switch", kasten, satzlink: e.tagName === "A" && getComputedStyle(e).display === "inline" };
    });
  return { abg, ziele: ziele.length, unter44: ziele.filter((z) => !z.satzlink && (z.h < 44 || z.w < 44) && !z.schalter && !z.kasten).map((z) => `${z.n}=${z.w}x${z.h}`),
    unter40: ziele.filter((z) => !z.satzlink && !z.schalter && !z.kasten && z.h < 40).map((z) => `${z.n}=${z.w}x${z.h}`) };
}
/** Messen einer Ansicht: Seitenbreite und Ziele (messeSeite), Rand, Überschriften, Zielhöhe (Telefon bis 560 px: mindestens 40 px, wie die übrigen Ansichten). */
async function ansichtPruefen(c, was) {
  await c.messe(was);
  const u = await c.pg.evaluate(ueberschriftenIn); if (u.length) c.hind.push(`Überschriften (${was}): ${u.join("; ")}`);
  const r = await c.pg.evaluate(randUndZiele);
  if (r.abg.length) c.hind.push(`am Rand abgeschnitten (${was}): ${r.abg.join(", ")}`);
  if (c.vp.w <= 560 && r.unter40.length) c.hind.push(`Ziele unter 40 px Höhe (${was}): ${r.unter40.slice(0, 5).join(", ")}${r.unter40.length > 5 ? ` (+${r.unter40.length - 5})` : ""}`);
  if (r.unter44.length) c.notiz.push(`${was}: ${r.unter44.length} von ${r.ziele} Zielen unter 44 px (${r.unter44.slice(0, 3).join(", ")})`);
  return r;
}
/** Ein Ziel prüfen, ohne es auszulösen (Schaltflächen, die Daten sperren oder löschen würden): erreichbar, nicht verdeckt, Größe. */
async function zielPruefen(c, loc, name) {
  const el = loc.first(); await el.waitFor({ state: "visible", timeout: 6000 }); await el.scrollIntoViewIfNeeded();
  const g = await el.evaluate(zielStand);
  if (g.bedeckt) c.hind.push(`${name}: verdeckt von ${g.wer}`); else if (!g.imBild) c.hind.push(`${name}: nicht ganz im Bild (${g.w}x${g.h})`);
  if (g.w < ZIEL_MINDEST - 0.5 || g.h < ZIEL_MINDEST - 0.5) c.hind.push(`${name}: Ziel ${g.w}x${g.h} unter ${ZIEL_MINDEST} px`);
  c.klein = [Math.min(c.klein[0], g.w), Math.min(c.klein[1], g.h)]; return g;
}
const tageVor = (n) => new Date(Date.now() - n * 86400000).toISOString();
AUFG.betreiber.push(
  ["tel-b2-selbststarts", "Betreiber: Selbststarts (Zeitraum, Zugänge, Löschen abbrechen; Telefonfreigabe)", async (c) => {
    const { pg } = c;
    const eintraege = [
      { raum: RAUM, name: "Wegwerf Seniorenzentrum Am Beispielweg gGmbH", branche: "pflege", zugaenge: 3, angelegt: tageVor(1), laeuftAb: tageVor(-29), email: "kontakt@wegwerf-beispiel.invalid" },
      { raum: RAUM, name: "Wegwerf-Betriebsgesellschaft-Beispielstadt-Nord-Sued-Ost-West-mbH", branche: "sicherheit", zugaenge: 12, angelegt: tageVor(25), laeuftAb: tageVor(-3),
        email: "sehr.lange.kontaktadresse.ohne.umbruch@sehr-lange-beispiel-domain-ohne-trennstellen.invalid" },
      { raum: RAUM, name: "Wegwerf Logistik", branche: "logistik", zugaenge: 1, angelegt: tageVor(45), laeuftAb: tageVor(15), email: "" }];
    await pg.route(/\/lage\?/, async (r) => { try { const echt = await r.fetch(); const d = await echt.json().catch(() => null);
      if (!d) return await r.fulfill({ response: echt }); d.selbststarts = eintraege; return await r.fulfill({ status: echt.status(), contentType: "application/json", body: JSON.stringify(d) }); } catch { /* Seite schon geschlossen */ } });
    await geheZu(c, "Selbststarts"); await c.sicht("Angelegte Betriebe", { warte: 8000 }); await ansichtPruefen(c, "liste");
    for (const t of ["7 Tage", "90 Tage", "30 Tage"]) { await c.tippe(pg.getByRole("tab", { name: t }), `Zeitraum ${t}`); await pg.waitForTimeout(400); }
    await c.tippe(knopf(pg, /^Neu laden$/), "Neu laden"); await c.sicht("Angelegte Betriebe", { warte: 8000 });
    await c.tippe(knopf(pg, /^Zugänge anzeigen$/), "Zugänge anzeigen"); await pg.waitForTimeout(900); await ansichtPruefen(c, "zugaenge");
    const sperren = knopf(pg, /^Sperren$/); if (await sperren.count()) await zielPruefen(c, sperren, "Sperren"); else c.notiz.push("keine Zugänge zum Sperren (ohne Auslösen geprüft)");
    await c.tippe(knopf(pg, /^Datenraum löschen$/).first(), "Datenraum löschen");
    await pg.waitForFunction(() => /Löschung abgebrochen|nicht|Fehler/i.test(document.querySelector("main").innerText), null, { timeout: 8000 }).catch(() => {});
    const haupt = await pg.locator("main").innerText();
    if (!/Löschung abgebrochen/.test(haupt)) c.notiz.push("Löschvorschau ohne Abbruchmeldung: " + haupt.split("\n").filter((z) => /konnte|nicht möglich|Fehler|gelöscht|Grenze|Anmeldung|Faktor/i.test(z)).slice(0, 2).join(" / ").slice(0, 160));
    await ansichtPruefen(c, "nach-loeschen");
    await pg.unrouteAll({ behavior: "ignoreErrors" });
  }],
  ["tel-b2-demozugaenge", "Betreiber: Demozugänge (Zurückziehen, Konto sperren; Telefonfreigabe)", async (c) => {
    const { pg } = c; const n = ++B2DATEN.zaehler;
    /* Demozugänge gibt es nur in Räumen „demo-…“ (Kundenraumschutz). */
    const demoName = `WP21 Demo Planer ${n}`, kontoName = `WP21 Konto ${n}`;   // das Konto legt der Aufbau an (zwölf Stück)
    const demoZwei = `WP21 Demo Betriebsrat ${n}`;
    for (const [nm, rolle, gruppe] of [[demoName, "planer", "Wegwerf-Gruppe A"], [demoZwei, "betriebsrat", "Wegwerf-Gruppe B"]]) {
      const a = await j("/einrichten", { verwaltung: ADMIN, name: nm, bestand: "demo-wp21", rolle, person: null, betrieb: 0, demo: true, gruppe });
      if (a.s >= 300) throw new Error(`Wegwerf-Demozugang nicht angelegt (${a.s} ${JSON.stringify(a.d).slice(0, 100)})`);
    }
    /* Die Liste der Startseite hält der Server (und der Browser) bis zu eine Minute vor; die Anmeldeseite hat sie schon geladen, die frisch angelegten Zugänge fehlen darin. */
    await pg.route("**/api/demos", async (r) => { try { await r.fulfill({ response: await r.fetch() }); } catch { /* Seite schon geschlossen */ } });
    await geheZu(c, "Demozugänge"); await c.sicht(demoName, { warte: 8000 }); await ansichtPruefen(c, "liste");
    await c.tippe(knopf(pg, /^Neu laden$/), "Neu laden"); await c.sicht(demoName, { warte: 8000 });
    const zeile = (t) => pg.getByText(t, { exact: true }).locator("visible=true").first().locator("xpath=ancestor::div[.//button][1]");
    await c.tippe(zeile(kontoName).getByRole("button", { name: /^Sperren$/ }), "Konto sperren"); await c.sicht("gesperrt ·", { warte: 8000 }); await ansichtPruefen(c, "gesperrt");
    await c.tippe(zeile(demoName).getByRole("button", { name: /^Zurückziehen$/ }), "Demozugang zurückziehen"); await c.sicht("Die Startseite zeigt es", { warte: 15000 });
    if (await pg.getByText(demoName, { exact: true }).locator("visible=true").count() > 0) {
      c.notiz.push("Haupttext: " + (await pg.locator("main").innerText()).replace(/\s+/g, " ").slice(0, 700));
      throw new Error("der zurückgezogene Demozugang bleibt in der Liste stehen");
    }
    await ansichtPruefen(c, "zurueckgezogen");
    await c.tippe(zeile(demoZwei).getByRole("button", { name: /^Zurückziehen$/ }), "zweiten Demozugang zurückziehen"); await pg.getByText(demoZwei, { exact: true }).waitFor({ state: "detached", timeout: 15000 });
    await pg.unrouteAll({ behavior: "ignoreErrors" });
  }],
  ["tel-b2-adressaenderungen", "Betreiber: Adressänderungen (lesen; Telefonfreigabe)", async (c) => {
    const { pg } = c; await geheZu(c, "Adressänderungen"); await c.sicht("Geänderte Anmeldeadressen", { warte: 8000 });
    const n = await pg.locator("main").getByText(/@/).count(); c.notiz.push(`${n} Adresszeilen`); if (n < 3) throw new Error("die Adressänderungen fehlen");
    await ansichtPruefen(c, "liste");
  }],
  ["tel-b2-tarife", "Betreiber: Tarife (lesen; Telefonfreigabe)", async (c) => {
    const { pg } = c; await geheZu(c, "Tarife"); await c.sicht("Grundgebühr je Monat", { warte: 8000 }); await ansichtPruefen(c, "tarife");
    await pg.locator("main").getByText("Zusatz-Planer und Standortzuschlag").scrollIntoViewIfNeeded(); await ansichtPruefen(c, "zuschlag");
  }],
  ["tel-b2-rechner", "Betreiber: Rechner (Stufe, Regler, Standorte; Telefonfreigabe)", async (c) => {
    const { pg } = c; await geheZu(c, "Rechner"); await c.sicht("Was es monatlich kostet", { warte: 8000 }); await ansichtPruefen(c, "rechner");
    const stufen = pg.locator('main [role="tab"]'); const ns = await stufen.count(); if (ns < 2) throw new Error("keine Stufenwahl");
    const preis = () => pg.locator("main").getByText(/je Monat, netto/).first().locator("xpath=preceding-sibling::div[1]").innerText();
    const p0 = await preis(); await c.tippe(stufen.nth(ns - 1), "Stufe wählen"); await pg.waitForTimeout(300);
    const regler = pg.locator('main [role="slider"]'); if ((await regler.count()) < 3) throw new Error("weniger als drei Regler");
    for (let i = 0; i < 3; i++) {
      const r = regler.nth(i); await r.scrollIntoViewIfNeeded(); const vor = await r.getAttribute("aria-valuenow");
      const k = await r.evaluate((e) => { const b = e.getBoundingClientRect(); return { w: Math.round(b.width), h: Math.round(b.height), links: Math.round(b.left), rechts: Math.round(b.right) }; });
      if (k.rechts > c.vp.w + 1 || k.links < -1) c.hind.push(`Regler ${i + 1} ragt aus dem Fenster (${k.links}..${k.rechts})`);
      if (k.w < 120) c.hind.push(`Regler ${i + 1} nur ${k.w} px breit`);
      /* Bedienung mit dem Finger: „+“-Taste des Reglers (letzter Schritt) und Tippen auf die Skala */
      const plus = pg.getByRole("button", { name: `${await r.getAttribute("aria-label")} erhöhen`, exact: true });
      await regler.nth(i).focus(); await pg.keyboard.press("ArrowRight"); await pg.keyboard.press("ArrowRight");
      const nach = await r.getAttribute("aria-valuenow"); if (nach === vor) c.hind.push(`Regler ${i + 1}: Pfeiltaste ändert den Wert nicht`);
      if (await plus.count()) await c.tippe(plus, `Regler ${i + 1}: Einzelschritt`);
      const box = await r.boundingBox(); const px = box.x + box.width * 0.3, py = box.y + box.height * 0.2; if (c.vp.w < 1000) await pg.touchscreen.tap(px, py); else await pg.mouse.click(px, py); await pg.waitForTimeout(150);
      c.notiz.push(`Regler ${i + 1} ${k.w}x${k.h}: ${vor} -> ${nach} -> ${await r.getAttribute("aria-valuenow")}`);
    }
    if ((await preis()) === p0) c.notiz.push("Preis unverändert nach den Eingaben (Stufe und Regler)");
    await c.tippe(pg.locator("main summary").filter({ hasText: "Standorte einzeln angeben" }), "Standorte einzeln angeben");
    const felder = pg.locator('main input[type="number"]'); const vor = await felder.count();
    await c.tippe(knopf(pg, /^Standort hinzufügen$/), "Standort hinzufügen"); await pg.waitForTimeout(250);
    if ((await felder.count()) !== vor + 1) throw new Error("„Standort hinzufügen“ legt kein Feld an");
    await c.tippe(felder.last(), "Personen je Standort"); await felder.last().fill("40");
    await c.tippe(knopf(pg, /^Entfernen$/).last(), "Standort entfernen"); await pg.waitForTimeout(250);
    if ((await felder.count()) !== vor) throw new Error("„Entfernen“ nimmt das Feld nicht heraus");
    await ansichtPruefen(c, "nach-bedienung");
  }],
  ["tel-b2-pakete", "Betreiber: Pakete (Betrieb wählen, Paket schalten, Pilot; Telefonfreigabe)", async (c) => {
    const { pg } = c; pg.removeAllListeners("dialog"); pg.on("dialog", (d) => { c.dialoge.push(d.message().slice(0, 80)); d.accept(d.type() === "prompt" ? "Wegwerf-Messung der Telefonansicht" : undefined).catch(() => {}); });
    await geheZu(c, "Pakete"); await c.sicht("Branchenpakete", { warte: 8000 }); await ansichtPruefen(c, "pakete");
    const betriebe = pg.locator("main [aria-pressed]"); const nb = await betriebe.count(); if (nb < 2) throw new Error("weniger als zwei Betriebe in der Liste"); c.notiz.push(`${nb} Betriebe`);
    await c.tippe(betriebe.nth(1), "zweiten Betrieb wählen"); await pg.waitForTimeout(300); await ansichtPruefen(c, "betrieb-2");
    /* Der erste Betrieb ist im Pilot: dort bleibt jeder Paketschalter stehen, auch ausgeschaltet. */
    await c.tippe(betriebe.nth(0), "ersten Betrieb wählen"); await pg.waitForTimeout(300);
    const schalter = pg.locator('main [role="switch"][aria-label^="Paket "]'); if (!(await schalter.count())) throw new Error("kein Paketschalter");
    const name = await schalter.first().getAttribute("aria-label"); const s = pg.getByRole("switch", { name, exact: true });
    const vor = await s.getAttribute("aria-checked");
    await c.tippe(s, "Paket schalten"); await pg.waitForTimeout(500);
    if ((await s.getAttribute("aria-checked")) === vor) throw new Error("der Paketschalter ändert nichts");
    await ansichtPruefen(c, "paket-geschaltet");
    await c.tippe(s, "Paket zurückschalten"); await pg.waitForTimeout(500); if ((await s.getAttribute("aria-checked")) !== vor) throw new Error("das Paket lässt sich nicht zurückschalten");
    const pilot = pg.locator('main [role="switch"][aria-label="Pilotbetrieb"]');
    if (!(await pilot.count())) throw new Error("kein Pilotschalter; Schalter: " + (await pg.locator('main [role="switch"]').evaluateAll((l) => l.map((e) => e.getAttribute("aria-label")))).join("|"));
    const p0 = await pilot.getAttribute("aria-checked");
    await c.tippe(pilot, "Pilotbetrieb schalten"); await pg.waitForTimeout(500); if ((await pilot.getAttribute("aria-checked")) === p0) throw new Error("der Pilotschalter ändert nichts");
    await c.tippe(pilot, "Pilotbetrieb zurückschalten"); await pg.waitForTimeout(500); if ((await pilot.getAttribute("aria-checked")) !== p0) throw new Error("der Pilot lässt sich nicht wiederherstellen");
    await ansichtPruefen(c, "pilot");
  }],
  ["tel-b2-meldungen", "Betreiber: Meldungen (Vorfall erfassen, Stand, Adresse; Telefonfreigabe)", async (c) => {
    const { pg } = c; await geheZu(c, "Meldungen"); await c.sicht("Datenschutzvorfälle", { warte: 8000 }); await ansichtPruefen(c, "meldungen");
    const quittieren = knopf(pg, /^Bestätigen$/); if (await quittieren.count()) { await c.tippe(quittieren, "Meldung bestätigen"); await pg.waitForTimeout(500); }
    await c.tippe(knopf(pg, /^Vorfall jetzt erfassen$/), "Vorfall erfassen"); await c.sicht("Als bewertet vermerken", { warte: 8000 });
    await c.tippe(knopf(pg, /^Als bewertet vermerken$/).first(), "Als bewertet vermerken"); await c.sicht("Als gemeldet vermerken", { warte: 8000 }); await ansichtPruefen(c, "vorfall");
    const adr = pg.getByLabel("Adresse für Alarmmails"); await c.tippe(adr, "Adresse für Alarmmails"); await adr.fill("wegwerf@beispiel.invalid");
    await c.tippe(knopf(pg, /^Adresse speichern$/), "Adresse speichern"); await c.sicht("E-Mail: eingerichtet", { warte: 8000 });
    const push = knopf(pg, /^Push auf diesem Gerät$/); if (await push.count()) await zielPruefen(c, push, "Push auf diesem Gerät"); else c.notiz.push("Push nicht eingerichtet (kein Schlüssel im Wegwerf-Server)");
    await ansichtPruefen(c, "adresse");
  }],
  ["tel-b2-rueckmeldungen", "Betreiber: Rückmeldungen (Status setzen, antworten; Telefonfreigabe)", async (c) => {
    const { pg } = c; await geheZu(c, "Rückmeldungen"); await c.sicht("Worum", { warte: 100 }).catch(() => {}); await pg.locator("main ul li").first().waitFor({ state: "visible", timeout: 8000 });
    c.notiz.push(`${await pg.locator("main ul li").count()} Meldungen`); await ansichtPruefen(c, "liste");
    const n = ++B2DATEN.zaehler; const status = pg.getByLabel("Status").first(); await c.tippe(status, "Status"); await status.selectOption("in_arbeit");
    const antwort = pg.getByLabel("Antwort", { exact: true }).first(); await c.tippe(antwort, "Antwort"); await antwort.fill(`Wegwerf-Antwort ${n} der Messung`);
    await c.tippe(knopf(pg, /^Speichern$/).first(), "Speichern"); await c.sicht(`Wegwerf-Antwort ${n} der Messung`, { warte: 8000 });
    await ansichtPruefen(c, "beantwortet");
  }],
  ["tel-b2-grosskunden", "Betreiber: Großkunden (Tabs, Übersicht, Preisliste, Angebotsrechner, Wiedervorlagen; WP-21)", async (c) => {
    const { pg } = c; await geheZu(c, "Großkunden"); await c.sicht("Grenzüberschreitungshinweise", { warte: 8000 });
    await ansichtPruefen(c, "uebersicht");
    for (const tab of ["Preisliste", "Angebotsrechner & Angebote", "Wiedervorlagen"]) {
      await c.tippe(pg.locator('main [role="tab"]').filter({ hasText: tab }).first(), tab);
      await pg.waitForTimeout(250);
      await ansichtPruefen(c, tab.toLowerCase());
    }
  }],
  ["tel-b2-rabatte", "Betreiber: Rabatte (Filter, Formular, Ablaufprüfung; WP-21)", async (c) => {
    const { pg } = c; await geheZu(c, "Rabatte"); await c.sicht("Rabatte & Aktionen", { warte: 8000 });
    await ansichtPruefen(c, "rabatte");
    await zielPruefen(c, pg.getByLabel("Mandant filtern"), "Mandant filtern");
    await zielPruefen(c, knopf(pg, /^Jetzt prüfen$/), "Jetzt prüfen");
  }],
  ["tel-b2-einrichtungszugriff", "Betreiber: Einrichtungszugriff (Anfrageformular, Übersicht; WP-21)", async (c) => {
    const { pg } = c; await geheZu(c, "Einrichtungszugriff"); await c.sicht("1. Einrichtung anfragen", { warte: 8000 });
    await ansichtPruefen(c, "einrichtungszugriff");
    await zielPruefen(c, knopf(pg, /^Aktualisieren$/), "Aktualisieren");
  }],
);
/* WP-21 Teil 7: Kernaufgaben der zwölf Branchenmodule am Telefon (Leitung in „Planen → Branchenmodule“; Einschalten in „Betrieb“; Beschäftigte im Telefon-Wachbuch;
   Schichtverantwortung ordnet zu; Betriebsrat liest). Je Modul: Eingabe, Speichern, Rückprüfung am Serverstand. Die Module sind eingeschaltet (moduleEinschalten). */
const sektion = (pg, titel) => pg.locator(`section[aria-label="${titel}"]`).first();
async function zuModulen(c) { await geheZu(c, "Branchenmodule"); await c.pg.waitForTimeout(700); await c.messe("module"); await tippzieleModule(c); }
/** Telefon (bis 560 px): Schaltflächen, Felder und Auswahlen der Moduloberflächen mindestens 40 px hoch (Auswahlkästchen 24 px); darüber mindestens 24 px (WCAG 2.5.8). */
async function tippzieleModule(c) {
  const soll = c.vp.w <= 560 ? 40 : 24;
  const klein = await c.pg.evaluate((mindest) => [...document.querySelectorAll('section[aria-label="Branchenmodule"] button, section[aria-label="Branchenmodule"] select, section[aria-label="Branchenmodule"] textarea, section[aria-label="Branchenmodule"] input')]
    .filter((e) => { const r = e.getBoundingClientRect(); return r.width > 0 && r.height > 0 && getComputedStyle(e).visibility !== "hidden"; })
    .map((e) => { const kasten = /checkbox|radio/.test(e.type) ? 24 : mindest; const r = e.getBoundingClientRect(); return { e, r, kasten }; })
    .filter((x) => x.r.height < x.kasten - 0.5 || x.r.width < 24 - 0.5)
    .map((x) => `${x.e.tagName.toLowerCase()}|${(x.e.getAttribute("aria-label") || x.e.textContent || x.e.type || "").trim().slice(0, 30)}=${Math.round(x.r.width)}x${Math.round(x.r.height)}`), soll);
  if (klein.length) c.hind.push(`Tippziele unter ${soll} px Höhe: ${klein.slice(0, 5).join(", ")}${klein.length > 5 ? ` (+${klein.length - 5})` : ""}`);
}
/** Steht der Text im Betrieb, wie ihn der Server liefert (nach dem Speichern)? Bis zu 12 s Geduld. */
async function imBestand(c, text) {
  for (let i = 0; i < 24; i++) {
    const ok = await c.pg.evaluate(async (t) => { const tok = window.sessionStorage.getItem("centric:token") || window.localStorage.getItem("centric:token");
      const r = await fetch("/api/bestand", { headers: { authorization: "Bearer " + tok } }); return JSON.stringify(await r.json()).includes(t); }, text);
    if (ok) return true;
    await c.pg.waitForTimeout(500);
  }
  return false;
}
/** Liste pflegen: Eintrag hinzufügen, Namen eintragen, übernehmen, Rückprüfung. */
async function listePflegen(c, { titel, pflege, hinzu, feld, name, speichern }) {
  const { pg } = c; await zuModulen(c);
  const sec = pflege ? sektion(pg, pflege) : sektion(pg, titel);
  await sec.scrollIntoViewIfNeeded(); await stillAus(c, `${titel}-vorher`);
  await c.tippe(sec.getByRole("button", { name: hinzu, exact: true }), hinzu);
  const f = sec.getByLabel(feld, { exact: true }).last(); await c.tippe(f, feld); await f.fill(name);
  await c.messe(`${titel}-ausgefuellt`);
  await c.tippe(sec.getByRole("button", { name: speichern, exact: true }), speichern);
  if (!(await imBestand(c, name))) throw new Error(`„${name}“ steht nach „${speichern}“ nicht im gespeicherten Betrieb`);
  await c.messe(`${titel}-gespeichert`);
  return sec;
}
const MOD = {
  posten: async (c) => {
    const { pg } = c;
    const sec = await listePflegen(c, { titel: "Posten je Objekt", pflege: "Objekte und Posten pflegen", hinzu: "Objekt hinzufügen", feld: "Name des Objekts", name: "Objekt Wegwerf", speichern: "Änderungen übernehmen" });
    await c.tippe(sec.getByRole("button", { name: "Posten hinzufügen", exact: true }), "Posten hinzufügen");
    const pf = sec.getByLabel("Name des Postens", { exact: true }).last(); await c.tippe(pf, "Name des Postens"); await pf.fill("Pforte Wegwerf");
    const soll = sec.locator('input[type="number"]').first(); if (await soll.count()) { await c.tippe(soll, "Soll im Dienst"); await soll.fill("1"); }
    await c.tippe(sec.getByRole("button", { name: "Änderungen übernehmen", exact: true }), "Änderungen übernehmen");
    if (!(await imBestand(c, "Pforte Wegwerf"))) throw new Error("der Posten steht nicht im gespeicherten Betrieb");
    /* Einteilung der Person am Tag (Auswahl je Person im Dienst) */
    const wahl = sektion(pg, "Posten je Objekt").locator('select[aria-label^="Posten für "]');
    const n = await wahl.count(); c.notiz.push(`${n} Personen zur Einteilung`);
    if (n) {
      const eigene = ZUSATZ.wachName ? sektion(pg, "Posten je Objekt").locator(`select[aria-label^="Posten für ${ZUSATZ.wachName} "]`) : null;
      const ziel = eigene && (await eigene.count()) ? eigene.first() : wahl.first();
      await c.tippe(ziel, "Posten wählen"); await ziel.selectOption({ index: 1 }); await pg.waitForTimeout(500);
      if (!(await ziel.inputValue())) throw new Error("die Einteilung auf den Posten blieb leer");
      if (!(await imBestand(c, '"postenPlan":{"'))) throw new Error("die Einteilung steht nicht im gespeicherten Betrieb");
    }
    await c.messe("posten-eingeteilt");
  },
  objektbericht: async (c) => {
    const { pg } = c; await geheZu(c, "Betrieb"); await pg.waitForTimeout(600);
    const art = pg.getByRole("article", { name: "Objektbericht", exact: true }); await art.scrollIntoViewIfNeeded();
    if (await art.getByRole("button", { name: "Einschalten" }).count()) {
      const gr = art.locator("textarea"); await c.tippe(gr, "Grundlage"); await gr.fill("Wegwerf: Betriebsvereinbarung (erfunden)");
      await c.tippe(art.locator('input[type="checkbox"]'), "Mitbestimmung bestätigt");
      await c.messe("objektbericht-einschalten");
      await c.tippe(art.getByRole("button", { name: "Einschalten" }), "Einschalten");
      await art.getByRole("button", { name: "Ausschalten" }).waitFor({ state: "visible", timeout: 15000 });
    }
    await zuModulen(c);
    const sec = sektion(pg, "Objektbericht (Vorschau)"); await sec.scrollIntoViewIfNeeded();
    if (!(await sec.getByRole("button", { name: "Vorschau für diesen Zeitraum" }).count())) throw new NichtPruefbar("kein Objekt vorhanden (Posten-Aufgabe nicht gelaufen)");
    await stillAus(c, "objektbericht");
    await c.tippe(sec.getByRole("button", { name: "Vorschau für diesen Zeitraum" }), "Vorschau für diesen Zeitraum"); await pg.waitForTimeout(500);
    await c.messe("objektbericht-vorschau");
    const dl = pg.waitForEvent("download", { timeout: 4000 }).catch(() => null);
    await c.tippe(sec.getByRole("button", { name: "Als CSV herunterladen" }), "Als CSV herunterladen"); const d = await dl;
    c.notiz.push(d ? "CSV-Download ausgelöst" : "kein Download");
  },
  bereichsplan: async (c) => {
    const { pg } = c;
    const sec = await listePflegen(c, { titel: "Bereiche", pflege: "Bereiche pflegen", hinzu: "Bereich hinzufügen", feld: "Name des Bereichs", name: "Bereich Wegwerf", speichern: "Änderungen übernehmen" });
    const wahl = sektion(pg, "Bereiche").locator('select[aria-label^="Bereich für "]'); const n = await wahl.count(); c.notiz.push(`${n} Zuordnungen möglich`);
    if (n) { await c.tippe(wahl, "Bereich zuordnen"); await wahl.first().selectOption({ index: 1 }); await pg.waitForTimeout(500); if (!(await wahl.first().inputValue())) throw new Error("die Zuordnung blieb leer");
      if (!(await imBestand(c, '"bereichsPlan":{"'))) throw new Error("die Zuordnung steht nicht im gespeicherten Betrieb"); }
  },
  pflegequal: async (c) => { await listePflegen(c, { titel: "Pflegeniveaus im Dienst", pflege: "Pflegeniveaus pflegen", hinzu: "Niveau hinzufügen", feld: "Name des Niveaus", name: "Niveau Wegwerf", speichern: "Niveaus übernehmen" }); },
  funktionsdienst: async (c) => {
    const { pg } = c;
    await listePflegen(c, { titel: "Funktionsbereiche", pflege: "Funktionsbereiche pflegen", hinzu: "Funktionsbereich hinzufügen", feld: "Name des Funktionsbereichs", name: "Funktion Wegwerf", speichern: "Funktionsbereiche übernehmen" });
    const wahl = sektion(pg, "Funktionsbereiche").locator('select[aria-label^="Funktionsbereich für "]'); const n = await wahl.count(); c.notiz.push(`${n} Einteilungen möglich`);
    if (n) { await c.tippe(wahl, "Funktionsbereich einteilen"); await wahl.first().selectOption({ index: 1 }); await pg.waitForTimeout(500); }
  },
  anlagen: async (c) => { await listePflegen(c, { titel: "Anlagen", pflege: "Anlagen pflegen", hinzu: "Anlage hinzufügen", feld: "Name der Anlage", name: "Anlage Wegwerf", speichern: "Anlagen übernehmen" }); },
  maschinenqual: async (c) => {
    const { pg } = c; await zuModulen(c);
    const sec = sektion(pg, "Qualifikationen je Anlage"); await sec.scrollIntoViewIfNeeded();
    const b = sec.getByRole("button", { name: /^Bedienung für .* anlegen$/ });
    if (!(await b.count())) throw new NichtPruefbar("keine Anlage ohne Bedienungsqualifikation (Anlagen-Aufgabe nicht gelaufen)");
    await stillAus(c, "maschinenqual");
    await c.tippe(b, "Bedienung anlegen"); await pg.waitForTimeout(600);
    if (!(await imBestand(c, "befaehigtePerson"))) throw new Error("die Qualifikation steht nicht im gespeicherten Betrieb");
    const b2 = sec.getByRole("button", { name: /^Befähigte Person für .* anlegen$/ });
    if (await b2.count()) await c.tippe(b2, "Befähigte Person anlegen");
    await c.messe("maschinenqual-angelegt");
  },
  bereitschaftsdienst: async (c) => {
    const { pg } = c;
    await listePflegen(c, { titel: "Bereitschaft", pflege: "Bereitschaftsstufen pflegen", hinzu: "Stufe hinzufügen", feld: "Name der Stufe", name: "Stufe Wegwerf", speichern: "Stufen übernehmen" });
    const sec = sektion(pg, `Bereitschaft eintragen am ${HEUTE}`).or(pg.locator('section[aria-label^="Bereitschaft eintragen am"]')).first();
    await sec.scrollIntoViewIfNeeded();
    const person = sec.locator('select[aria-label="Person"]'); await c.tippe(person, "Person"); await person.selectOption({ index: 1 });
    const st = sec.locator('select[aria-label="Stufe"]'); await c.tippe(st, "Stufe"); await st.selectOption({ index: 0 });
    const von = sec.locator('input[aria-label="Beginn"]'); await c.tippe(von, "Beginn"); await von.fill("18:00");
    const bis = sec.locator('input[aria-label="Ende"]'); await c.tippe(bis, "Ende"); await bis.fill("22:00");
    await c.messe("bereitschaft-ausgefuellt");
    await c.tippe(sec.getByRole("button", { name: "Bereitschaft eintragen", exact: true }), "Bereitschaft eintragen");
    if (!(await imBestand(c, "22:00"))) throw new Error("die Bereitschaft steht nicht im gespeicherten Betrieb");
    await c.messe("bereitschaft-eingetragen");
  },
  geteilterdienst: async (c) => {
    const { pg } = c; await zuModulen(c);
    const sec = sektion(pg, "Abschnitte des geteilten Dienstes"); await sec.scrollIntoViewIfNeeded(); await stillAus(c, "geteilterdienst");
    const b = sec.getByRole("button", { name: /^Zweiten Abschnitt für .* anlegen$/ }).first();
    if (!(await b.count())) throw new NichtPruefbar("jede Dienstart hat schon einen zweiten Abschnitt");
    await c.tippe(b, "Zweiten Abschnitt anlegen");
    const zeiten = sec.locator('fieldset input[type="time"]');
    await c.tippe(zeiten.nth(0), "Beginn"); await zeiten.nth(0).fill("17:00"); await c.tippe(zeiten.nth(1), "Ende"); await zeiten.nth(1).fill("21:00");
    await c.messe("geteilterdienst-ausgefuellt");
    await c.tippe(sec.getByRole("button", { name: /^Zweiten Abschnitt von .* übernehmen$/ }), "Zweiten Abschnitt übernehmen");
    if (!(await imBestand(c, '"zweiterAbschnitt":{"start":"17:00","ende":"21:00"}'))) throw new Error("der zweite Abschnitt steht nicht im gespeicherten Betrieb");
    await c.messe("geteilterdienst-gespeichert");
  },
  rotation: async (c) => {
    const { pg } = c; await zuModulen(c);
    const sec = sektion(pg, "Rotation eintragen"); await sec.scrollIntoViewIfNeeded(); await stillAus(c, "rotation");
    const person = sec.locator('select[aria-label="Person"]'); await c.tippe(person, "Person"); await person.selectOption({ index: 1 });
    const d = sec.locator('input[type="date"]'); await c.tippe(d.nth(0), "Von"); await d.nth(0).fill(HEUTE); await c.tippe(d.nth(1), "Bis"); await d.nth(1).fill(addTage(HEUTE, 20));
    await c.messe("rotation-ausgefuellt");
    await c.tippe(sec.getByRole("button", { name: "Rotation eintragen", exact: true }), "Rotation eintragen");
    await pg.waitForTimeout(800);
    const liste = pg.locator('ul[aria-label="Eingetragene Rotationen"]'); if (!(await liste.count())) throw new Error("die Rotation erscheint nicht unter „Eingetragene Rotationen“");
    await c.messe("rotation-eingetragen");
  },
  kontimodelle: async (c) => {
    const { pg } = c; await zuModulen(c);
    const sec = sektion(pg, "Kontischicht-Assistent"); await sec.scrollIntoViewIfNeeded(); await stillAus(c, "kontimodelle");
    const folge = sec.getByLabel(/^Dienstfolge einer Gruppe/); await c.tippe(folge, "Dienstfolge"); await pg.waitForTimeout(300);
    const gr = sec.getByLabel("Gruppen", { exact: true }); await c.tippe(gr, "Gruppen"); await gr.fill("4");
    await c.messe("kontimodelle-gerechnet");
    const ue = sec.getByRole("button", { name: "Als Schichtfolge übernehmen" });
    if (!(await ue.count())) throw new NichtPruefbar("„Als Schichtfolge übernehmen“ wird nicht angeboten (Schalter oder Recht)");
    await c.tippe(ue, "Als Schichtfolge übernehmen");
    const nm = sec.locator('[data-testid="konti-uebernehmen"] input'); await c.tippe(nm, "Name des Schichtmodells"); await nm.fill("Konti Wegwerf");
    await c.tippe(sec.getByRole("button", { name: "Schichtmodell anlegen", exact: true }), "Schichtmodell anlegen");
    if (!(await imBestand(c, "Konti Wegwerf"))) throw new Error("das Schichtmodell steht nicht im gespeicherten Betrieb");
    await c.messe("kontimodelle-angelegt");
  },
};
AUFG.leitung.push(...[
  ["posten", "Posten"], ["bereichsplan", "Bereichsplan"], ["pflegequal", "Pflegequalifikation"], ["funktionsdienst", "Funktionsdienst"], ["anlagen", "Anlagen"],
  ["maschinenqual", "Maschinenqualifikation"], ["bereitschaftsdienst", "Bereitschaftsdienst"], ["geteilterdienst", "Geteilter Dienst"], ["rotation", "Rotation"],
  ["kontimodelle", "Kontischichtmodelle"], ["objektbericht", "Objektbericht (Einschalten, Vorschau, CSV)"],
].map(([id, titel]) => [`tel-m-${id}`, `Modul ${titel} (Telefonfreigabe)`, MOD[id]]));
AUFG.subplaner.push(
  ["tel-m-sv", "Module: Wachbuch lesen, Person einem Bereich zuordnen (Telefonfreigabe)", async (c) => {
    const { pg } = c; await geheZu(c, "Branchenmodule"); await pg.waitForTimeout(700); await c.messe("module-sv"); await tippzieleModule(c);
    if (!(await sektion(pg, "Wachbuch").count())) c.notiz.push("Wachbuch nicht zu sehen");
    const wahl = pg.locator('select[aria-label^="Bereich für "]'); let n = await wahl.count();
    if (!n) { /* andere Dienste des Tages durchsehen: nicht jede Dienstart hat Personen der eigenen Einheit */
      const dienst = pg.locator('section[aria-label="Branchenmodule"] select').first(); const opt = await dienst.locator("option").count();
      for (let i = 0; i < opt && !n; i++) { await dienst.selectOption({ index: i }); await pg.waitForTimeout(400); n = await wahl.count(); }
    }
    c.notiz.push(`${n} Zuordnungen möglich`);
    if (!n) { const bs = sektion(pg, "Bereiche"); c.notiz.push(`Bereiche: ${(await bs.count()) ? (await bs.innerText()).replace(/\s+/g, " ").slice(0, 400) : "keine Sektion"}`); }
    if (!n) throw new NichtPruefbar("keine Zuordnung möglich (kein Bereich angelegt oder niemand der eigenen Einheit im Dienst)");
    await c.tippe(wahl, "Bereich zuordnen"); await wahl.first().selectOption({ index: 1 }); await pg.waitForTimeout(600);
    if (!(await wahl.first().inputValue())) throw new Error("die Zuordnung blieb leer");
    await c.messe("module-sv-zugeordnet");
  }],
);
AUFG.betriebsrat.push(
  ["tel-m-br", "Module: Stand und Protokoll lesen (Telefonfreigabe)", async (c) => {
    const { pg } = c; await geheZu(c, "Branchenmodule"); await pg.waitForTimeout(700); await c.messe("module-br"); await tippzieleModule(c);
    const n = await pg.locator('section[aria-label="Branchenmodule"] article').count(); c.notiz.push(`${n} Modulzeilen`);
    if (!n) throw new Error("keine Modulzeile für den Betriebsrat");
  }],
);
AUFG.leitung.push(
  ["tel-personal-akte", "Personal: Person öffnen (Telefonfreigabe)", async (c) => { await geheZu(c, "Personal"); await c.pg.waitForTimeout(400); await c.messe("personal");
    await c.tippe(c.pg.locator(".personenraster .karte, table tbody tr td[role=button]").locator("visible=true"), "Person öffnen"); await c.pg.waitForTimeout(800);
    await c.pg.locator('[role="dialog"]').first().waitFor({ state: "visible", timeout: 6000 }); await c.messe("personalakte"); }],
  ["tel-abrechnung", "Abrechnungsdaten lesen (Telefonfreigabe)", lesen("Abrechnungsdaten")],
);
/* WP-21 Teil 7: Betrieb (Leitung) am Telefon: Eingabeabläufe statt Lesen. Karte einer Überschrift: die .karte, die den Titel enthält. */
const karteMit = (pg, titel) => pg.locator(".karte").filter({ has: pg.getByText(titel, { exact: true }) }).first();
/* Bis 560 px darf nichts innen scrollen; darüber ist ein benannter Scrollbereich mit Fokus (scrollbereich.jsx) zulässig (Abschnitt 12.1, wie T3/T5), ein unbenannter nicht. */
const stillAus = async (c, was) => {
  const m = await c.messe(was); const schmal = c.vp.w <= 560;
  const bleibt = m.innen.filter((x) => schmal || !x.includes("scrollbereich|"));
  if (bleibt.length) c.hind.push(`Innenscroll bleibt (${was}): ${bleibt.slice(0, 2).join(", ")}`);
};
AUFG.leitung.push(
  ["tel-einrichtung", "Leitung: Einrichtung & Freigabe (Ablauf 1-16, Anfragen; WP-21)", async (c) => {
    const { pg } = c; await geheZu(c, "Einrichtung"); await c.sicht("Einrichtung & Freigabe", { warte: 8000 });
    await ansichtPruefen(c, "einrichtung");
    await zielPruefen(c, knopf(pg, /^Aktualisieren$/), "Aktualisieren");
  }],
  ["tel-betrieb-recht", "Betrieb: Recht einer Rolle umschalten (Telefonfreigabe)", async (c) => {
    const { pg } = c; await geheZu(c, "Betrieb"); await pg.waitForTimeout(500);
    const matrix = karteMit(pg, "Rollen und Rechte"); await matrix.scrollIntoViewIfNeeded();
    await stillAus(c, "matrix");
    /* nur änderbare Schalter (nicht die feste Leitungsspalte, nicht das feste Veröffentlichungsrecht): Titel „<Rolle>: erlaubt|nicht erlaubt“ */
    const sw = matrix.locator('button[aria-pressed][title$=": nicht erlaubt"]').locator("visible=true");
    if (!(await sw.count())) throw new Error("kein änderbares Recht in der Matrix gefunden");
    const name = await sw.first().getAttribute("aria-label");
    await c.tippe(sw, "Recht einschalten");
    await pg.waitForTimeout(600);
    const an = matrix.locator(`button[aria-label="${name.replace(/"/g, '\\"').replace("nicht erlaubt", "erlaubt")}"]`);
    if ((await an.count()) !== 1 || (await an.first().getAttribute("aria-pressed")) !== "true") throw new Error(`Recht „${name}“ wurde nicht gesetzt`);
    await c.tippe(an, "Recht wieder ausschalten"); await pg.waitForTimeout(600);
    if ((await matrix.locator(`button[aria-label="${name.replace(/"/g, '\\"')}"]`).count()) !== 1) throw new Error("Recht ließ sich nicht zurücknehmen");
    await c.messe("matrix-zurueck");
  }],
  ["tel-betrieb-rolle", "Betrieb: Rolle umbenennen (Telefonfreigabe)", async (c) => {
    const { pg } = c; await geheZu(c, "Betrieb"); await pg.waitForTimeout(500);
    const k = karteMit(pg, "Eigene Rollenbezeichnungen"); await k.scrollIntoViewIfNeeded();
    const feld = k.locator("input").nth(3);                                   // leitung, planer, subplaner, mitarbeiter, betriebsrat: „Mitarbeiter“
    await c.tippe(feld, "Rollenname"); await feld.fill("Teamkraft Wegwerf"); await pg.waitForTimeout(500);
    await c.messe("rolle-umbenannt");
    const m = karteMit(pg, "Rollen und Rechte");
    if (!(await m.locator('button[aria-label*="Teamkraft Wegwerf"]').count())) throw new Error("der neue Rollenname erscheint nicht in der Matrix");
    await c.tippe(k.getByRole("button", { name: "Auf Vorgabe zurücksetzen" }), "Auf Vorgabe zurücksetzen"); await pg.waitForTimeout(500);
    if (await m.locator('button[aria-label*="Teamkraft Wegwerf"]').count()) throw new Error("Rollenname blieb nach dem Zurücksetzen");
  }],
  ["tel-betrieb-saldo", "Betrieb: Kontobeginn setzen, Startsaldo erfassen (Telefonfreigabe)", async (c) => {
    const { pg } = c; await geheZu(c, "Betrieb"); await pg.waitForTimeout(500);
    const kb = karteMit(pg, "Beginn der Stundenkonten"); await kb.scrollIntoViewIfNeeded();
    if (await kb.getByRole("button", { name: "Vorschlag einsetzen" }).count()) await c.tippe(kb.getByRole("button", { name: "Vorschlag einsetzen" }), "Vorschlag einsetzen");
    else await kb.locator('input[type="date"]').fill("2026-12-01");
    await c.tippe(kb.getByRole("button", { name: "Übernehmen" }), "Kontobeginn übernehmen"); await pg.waitForTimeout(800);
    const sa = karteMit(pg, "Startsalden der Stundenkonten"); await sa.scrollIntoViewIfNeeded();
    const feld = sa.locator('input[aria-label^="Startsaldo "]').locator("visible=true");
    if (!(await feld.count())) throw new Error("kein Eingabefeld für Startsalden (Kontobeginn nicht gesetzt?)");
    await stillAus(c, "startsalden");
    await c.tippe(feld, "Startsaldo"); await feld.first().fill("12,5");
    await c.tippe(feld.first().locator("xpath=ancestor::tr[1]").getByRole("button", { name: "Übernehmen" }), "Startsaldo übernehmen"); await pg.waitForTimeout(800);
    if (!(await sa.getByText("1 erfasst").count())) throw new Error("der Startsaldo wurde nicht erfasst („1 erfasst“ fehlt)");
    await c.messe("startsaldo-erfasst");
    await c.tippe(sa.getByRole("button", { name: "Entfernen" }), "Startsaldo entfernen"); await pg.waitForTimeout(600);
  }],
  ["tel-betrieb-jahreswechsel", "Betrieb: Jahreswechsel-Regel wählen (Telefonfreigabe)", async (c) => {
    const { pg } = c; await geheZu(c, "Betrieb"); await pg.waitForTimeout(500);
    const jw = karteMit(pg, "Jahreswechsel der Stundenkonten"); await jw.scrollIntoViewIfNeeded();
    await stillAus(c, "jahreswechsel");
    const art = jw.locator("select").last();
    await c.tippe(art, "Anfang des Jahres wählen"); await art.selectOption({ label: "Übertrag begrenzen" });
    const plus = jw.locator('input[inputmode="decimal"]').first(); await c.tippe(plus, "höchstens Plusstunden"); await plus.fill("40");
    await c.tippe(jw.getByRole("button", { name: "Übernehmen" }), "Regel übernehmen"); await pg.waitForTimeout(800);
    if (!(await jw.getByText(/begrenzt|höchstens/i).count())) throw new Error("die gewählte Regel erscheint nicht in der Karte");
    await c.messe("jahreswechsel-gesetzt");
  }],
  ["tel-betrieb-stamm", "Betrieb: Stammdaten ändern, Schalter umlegen (Telefonfreigabe)", async (c) => {
    const { pg } = c; await geheZu(c, "Betrieb"); await pg.waitForTimeout(500);
    const k = karteMit(pg, "Stammdaten"); await k.scrollIntoViewIfNeeded();
    const name = k.locator("input").first(); await c.tippe(name, "Name des Betriebs"); await name.fill("Wegwerf Betrieb WP-21"); await pg.waitForTimeout(500);
    if ((await name.inputValue()) !== "Wegwerf Betrieb WP-21") throw new Error("der Name des Betriebs wurde nicht übernommen");
    /* Schalter mit Bestätigung: Standortprüfung einschalten (Kästchen „geprüft“, dann „Einschalten“) und wieder ausschalten */
    const geo = karteMit(pg, "Standortprüfung beim Stempeln"); await geo.scrollIntoViewIfNeeded();
    await c.tippe(geo.locator('input[type="checkbox"]'), "Kästchen „betrieblich geprüft“");
    await c.tippe(geo.getByRole("button", { name: "Einschalten" }), "Einschalten"); await pg.waitForTimeout(700);
    if (!(await geo.getByText("eingeschaltet", { exact: true }).count())) throw new Error("die Standortprüfung wurde nicht eingeschaltet");
    await c.messe("stamm");
    await c.tippe(geo.getByRole("button", { name: "Ausschalten" }), "Ausschalten"); await pg.waitForTimeout(600);
  }],
);
AUFG.subplaner.push(
  ["tel-wunschtag", "Wunschdienste: Tag antippen (Telefonfreigabe)", async (c) => { await geheZu(c, "Wunschdienste"); await c.pg.waitForTimeout(300); await c.messe("wuensche");
    await c.tippe(c.pg.locator("button.wunschtag:not([disabled])").locator("visible=true"), "Wunschtag"); await c.pg.waitForTimeout(400); await c.messe("wunsch-gesetzt"); }],
  ["tel-einsatzfeld", "Personaleinsatz: Feld antippen (Telefonfreigabe)", async (c) => { await geheZu(c, "Personaleinsatz"); await c.pg.waitForTimeout(400); await c.messe("einsatz");
    await c.tippe(c.pg.locator("td.einsatz-tag[role=button]").locator("visible=true"), "Einsatz-Feld"); await c.pg.waitForTimeout(500); await c.messe("einsatz-gesetzt"); }],
  ["tel-jahr-tabelle", "Jahresansicht: Darstellung wechseln (Telefonfreigabe)", async (c) => { await geheZu(c, "Jahresansicht"); await c.pg.waitForTimeout(400);
    await c.tippe(c.pg.getByRole("tab", { name: /^Tabelle$/ }).locator("visible=true"), "Tabelle"); await c.pg.waitForTimeout(400); await c.messe("jahr-tabelle"); }],
);
MITARBEITER.wachbuch = async (c) => {
  const { pg } = c;
  await c.tippe(pg.locator(".m-tabs button", { hasText: "Mehr" }), "Reiter Mehr"); await pg.waitForTimeout(400);
  await c.tippe(pg.getByRole("button", { name: /Wachbuch/ }).locator("visible=true"), "Wachbuch öffnen"); await pg.waitForTimeout(700);
  const f = pg.locator('form[aria-label="Wachbucheintrag"]'); await f.waitFor({ state: "visible", timeout: 8000 }).catch(() => { throw new NichtPruefbar("kein Wachbucheintrag-Formular (nicht auf einem Posten eingeteilt: tel-m-posten nicht gelaufen)"); });
  await c.messe("wachbuch-blatt"); await tippzieleModule(c);
  const zeit = f.locator('input[type="time"]'); await c.tippe(zeit, "Uhrzeit"); await zeit.fill("10:15");
  const art = f.locator("select").nth(2); await c.tippe(art, "Art"); await art.selectOption({ index: 1 });
  const text = f.locator("textarea"); await c.tippe(text, "Text"); await text.fill("Wegwerfdaten WP-21: Rundgang ohne Besonderheiten.");
  await c.messe("wachbuch-ausgefuellt");
  await c.tippe(f.getByRole("button", { name: "Eintragen", exact: true }), "Eintragen");
  await c.sicht("Eingetragen", { warte: 8000 }); await c.messe("wachbuch-eingetragen");
};
const AUFG_MITARBEITER = [["stempeln", "Stempeln (Einstempeln, Ausstempeln)", MITARBEITER.stempeln], ["stempelFehler", "Stempeln: Fehlertext bei Absage", MITARBEITER.stempelFehler],
  ["plan", "Eigenen Plan sehen, Tausch suchen", MITARBEITER.plan], ["antrag", "Abwesenheit beantragen", MITARBEITER.antrag], ["antragFehler", "Antrag mit Ende vor Beginn", MITARBEITER.antragFehler],
  ["krank", "Krankmeldung", MITARBEITER.krank], ["mehr", "Mehr: Konto", MITARBEITER.mehr], ["tel-m-wachbuch", "Modul Wachbuch eintragen (Telefonfreigabe)", MITARBEITER.wachbuch]];

/* ---------------- Tastatur- und Vorlesesoftware-Probe ---------------- */
const sonden = [];
const sonde = (vp, name, ok, info) => sonden.push({ vp, name, ok, info });
async function tastaturProbe(b, code, vp) {
  const c = await anmelden(b, vp, code, "planer"); const { pg } = c; const V = `${vp.w}x${vp.h}`;
  /* Seitenleiste: zu = nicht fokussierbar; auf = Fokus hinein; Escape = Fokus zurueck auf die Menuetaste; aria */
  const menue = pg.locator(".kopf-menue:visible").first();
  if (await menue.count()) {
    const attr = await menue.evaluate((e) => ({ exp: e.getAttribute("aria-expanded"), ctl: e.getAttribute("aria-controls"), label: e.getAttribute("aria-label") }));
    sonde(V, "Menütaste: aria-expanded=false, aria-controls", attr.exp === "false" && !!attr.ctl, `expanded=${attr.exp}, controls=${attr.ctl}`);
    await menue.focus();
    for (let i = 0; i < 4; i++) await pg.keyboard.press("Tab");
    const imZu = await pg.evaluate(() => !!document.activeElement && !!document.activeElement.closest(".seitenleiste"));
    sonde(V, "geschlossen: Tab erreicht keine Eintraege der Seitenleiste", !imZu, imZu ? "Fokus liegt in der geschlossenen Seitenleiste" : "ok");
    await menue.focus(); await pg.keyboard.press("Enter"); await pg.waitForTimeout(400);
    const imAuf = await pg.evaluate(() => { const a = document.activeElement; return !!a && !!a.closest(".seitenleiste"); });
    sonde(V, "geöffnet: Fokus liegt in der Seitenleiste", imAuf, imAuf ? "ok" : `Fokus auf ${await pg.evaluate(() => { const a = document.activeElement; return a ? a.tagName.toLowerCase() + "." + (a.className || "") : "-"; })}`);
    const rolle = await pg.evaluate(() => { const a = document.querySelector("aside.seitenleiste"); return { label: a && a.getAttribute("aria-label"), expanded: document.querySelector(".kopf-menue") && document.querySelector(".kopf-menue").getAttribute("aria-expanded") }; });
    sonde(V, "geöffnet: Seitenleiste benannt, aria-expanded=true", rolle.label === "Hauptnavigation" && rolle.expanded === "true", JSON.stringify(rolle));
    await pg.keyboard.press("Escape"); await pg.waitForTimeout(400);
    const zu = (await pg.locator(".seitenleiste.offen").count()) === 0;
    const zurueck = await menue.evaluate((e) => document.activeElement === e);
    sonde(V, "Escape schließt die Seitenleiste", zu, zu ? "ok" : "bleibt offen");
    sonde(V, "Escape: Fokus kehrt zur Menütaste zurück", zurueck, zurueck ? "ok" : `Fokus auf ${await pg.evaluate(() => { const a = document.activeElement; return a ? a.tagName.toLowerCase() + "." + (a.className || "") : "-"; })}`);
  }
  /* Scrollbereich (Personaleinsatz, bei Ueberstand): Region mit Namen, Tabstopp, Pfeiltaste scrollt, Fokusrahmen sichtbar */
  await geheZu(c, "Personaleinsatz"); await pg.waitForTimeout(500);
  const sb = pg.locator(".scrollbereich[role=region]").first();
  if (await sb.count()) {
    const a = await sb.evaluate((e) => ({ name: e.getAttribute("aria-label"), tab: e.tabIndex }));
    sonde(V, "Scrollbereich: Region mit Namen und Tabstopp", !!a.name && a.tab === 0, `name=${a.name}, tabindex=${a.tab}`);
    await sb.focus(); await pg.keyboard.press("Tab"); await pg.keyboard.press("Shift+Tab");
    const st = await sb.evaluate((e) => { const cs = getComputedStyle(e); return { fokus: document.activeElement === e, rahmen: cs.outlineStyle !== "none" && parseFloat(cs.outlineWidth) >= 2, links: e.scrollLeft }; });
    await pg.keyboard.press("ArrowRight"); await pg.keyboard.press("ArrowRight"); await pg.waitForTimeout(250);
    const nach = await sb.evaluate((e) => e.scrollLeft);
    sonde(V, "Scrollbereich: fokussierbar, Fokusrahmen >= 2 px", st.fokus && st.rahmen, JSON.stringify(st));
    sonde(V, "Scrollbereich: Pfeiltaste scrollt", nach > st.links, `scrollLeft ${st.links} -> ${nach}`);
    const hinweis = await pg.locator(".scrollhinweis:visible").count();
    sonde(V, "Scrollbereich: sichtbarer Hinweis (bis 1024 px)", vp.w <= 1024 ? hinweis > 0 : hinweis === 0, `${hinweis} sichtbar`);
  } else sonde(V, "Scrollbereich: Personaleinsatz ragt nicht über", true, "kein Scrollbereich nötig");
  /* Tagesblatt: Rolle dialog, aria-modal, Name, Escape, Fokus zurueck */
  await geheZu(c, "Monatsplan");
  const tag = pg.locator('[role="gridcell"][aria-label^="Tag · "]').or(pg.getByRole("button", { name: /^\d+\. / })).locator("visible=true").first();
  if (await tag.count()) {
    await tag.focus(); await pg.keyboard.press("Enter"); await pg.waitForTimeout(500);
    const d = await pg.evaluate(() => { const e = document.querySelector('[role="dialog"]'); return e ? { modal: e.getAttribute("aria-modal"), name: e.getAttribute("aria-label") || e.getAttribute("aria-labelledby"), innen: e.contains(document.activeElement) } : null; });
    sonde(V, "Tagesblatt: dialog, aria-modal, Name, Fokus darin", !!d && d.modal === "true" && !!d.name && d.innen, JSON.stringify(d));
    await pg.keyboard.press("Escape"); await pg.waitForTimeout(400);
    const zurueck = await pg.evaluate(() => !document.querySelector('[role="dialog"]'));
    sonde(V, "Tagesblatt: Escape schließt", zurueck, zurueck ? "ok" : "bleibt offen");
  }
  await c.cx.close();
}
async function tastaturProbeMobil(b, code, vp) {
  const c = await anmelden(b, vp, code, "mitarbeiter"); const { pg } = c; const V = `${vp.w}x${vp.h}`;
  const nav = await pg.evaluate(() => { const n = document.querySelector("nav.m-tabs"); return n ? { label: n.getAttribute("aria-label"), aktuell: n.querySelectorAll('[aria-current="page"]').length } : null; });
  sonde(V, "Telefon: Reiterleiste benannt, ein Reiter aria-current", !!nav && !!nav.label && nav.aktuell === 1, JSON.stringify(nav));
  await pg.locator(".m-tabs button", { hasText: "Anliegen" }).click(); await pg.waitForTimeout(300);
  await pg.getByRole("button", { name: /^Frei beantragen$/ }).locator("visible=true").first().focus(); await pg.keyboard.press("Enter"); await pg.waitForTimeout(400);
  const d = await pg.evaluate(() => { const e = document.querySelector('.m-blattrahmen[role="dialog"]'); return e ? { modal: e.getAttribute("aria-modal"), name: e.getAttribute("aria-label"), innen: e.contains(document.activeElement) } : null; });
  sonde(V, "Telefon-Blatt: dialog, aria-modal, Name, Fokus darin", !!d && d.modal === "true" && !!d.name && d.innen, JSON.stringify(d));
  await pg.keyboard.press("Escape"); await pg.waitForTimeout(400);
  const zu = (await pg.locator(".m-blattrahmen").count()) === 0;
  const zurueck = await pg.evaluate(() => !!document.activeElement && document.activeElement.textContent.trim() === "Frei beantragen");
  sonde(V, "Telefon-Blatt: Escape schließt, Fokus zurück auf den Auslöser", zu && zurueck, `geschlossen=${zu}, Fokus zurück=${zurueck}`);
  /* Meldungen: Live-Region muss vor dem Text im Dokument stehen */
  const live = await pg.evaluate(() => document.querySelectorAll('[role="status"], [role="alert"], [aria-live]').length);
  sonde(V, "Telefon: Live-Region für Meldungen vorhanden (vor der Meldung)", live > 0, `${live} Live-Regionen im Ruhezustand`);
  await c.cx.close();
}

/** Der Betreiber setzt den Pilotbetrieb des ersten Betriebs über die Oberfläche (Pakete, Schalter „Pilotbetrieb“, Grund Pflicht); ein Standardpfad setzt ihn nicht. */
async function pilotEinschalten(b, code) {
  const c = await anmelden(b, { w: 1024, h: 900 }, code, "betreiber"); const { pg } = c;
  try {
    pg.removeAllListeners("dialog"); pg.on("dialog", (d) => { d.accept(d.type() === "prompt" ? "Wegwerf-Messung der Telefonansicht" : undefined).catch(() => {}); });
    await geheZu(c, "Pakete"); await pg.waitForTimeout(600);
    const s = pg.locator('main [role="switch"][aria-label="Pilotbetrieb"]');
    if ((await s.getAttribute("aria-checked")) !== "true") { await s.click(); await pg.waitForFunction(() => document.querySelector('main [role="switch"][aria-label="Pilotbetrieb"]').getAttribute("aria-checked") === "true", null, { timeout: 8000 }); }
    await pg.waitForTimeout(2500);   // Speichern abwarten
  } finally { await c.cx.close().catch(() => {}); }
}

/** Die Leitung schaltet die Branchenmodule ein (Betrieb, Schalter je Modul; Wachbuch mit Mitbestimmungsgrundlage). Ausgenommen bleibt der Objektbericht: sein Einschalten
    wird am Telefon gemessen. Läuft einmal je Messlauf am Tablet quer (1024 px), nicht am Telefon. */
async function moduleEinschalten(b, code) {
  const c = await anmelden(b, { w: 1024, h: 900 }, code, "leitung"); const { pg } = c;
  try {
    await geheZu(c, "Betrieb"); await pg.waitForTimeout(800);
    for (const mod of BRANCHENMODULE.filter((x) => x.id !== "objektbericht")) {
      const art = pg.getByRole("article", { name: mod.name, exact: true });
      await art.scrollIntoViewIfNeeded();
      if (mod.mitbestimmung) {
        await art.locator("textarea").fill("Wegwerf: Betriebsvereinbarung (erfunden)");
        await art.locator('input[type="checkbox"]').check();
      }
      await art.getByRole("button", { name: "Einschalten" }).click();
      await art.getByRole("button", { name: "Ausschalten" }).waitFor({ state: "visible", timeout: 20000 });
    }
    await pg.waitForTimeout(1500);   // Speichern abwarten
  } finally { await c.cx.close().catch(() => {}); }
}

/* ---------------- Ablauf ---------------- */
let b = null;
try {
  const e = await j("/einrichten", { verwaltung: ADMIN, name: "Betreiber", bestand: RAUM, rolle: "betreiber", person: null, betrieb: 0 });
  const codes = { betreiber: e.d.zugangscode };
  const e2 = await j("/einrichten", { verwaltung: ADMIN, name: "Betreiber Zusatz", bestand: RAUM + "-zf", rolle: "betreiber", person: null, betrieb: 0 });
  ZUSATZ.betreiber2 = e2.d && e2.d.zugangscode ? e2.d.zugangscode : null;
  const bt = (await j("/api/anmelden", { zugangscode: e.d.zugangscode })).d.token;
  b = await chromium.launch(ENV("WP21_KANAL") ? { channel: ENV("WP21_KANAL") } : {});
  /* Demo-Bestand (erfundene Namen) lokal erzeugen und dem Wegwerf-Server geben; so ist bekannt, wer heute Dienst hat
     (die Betreibersicht enthaelt keinen Dienstplan), und ein bestehender Betrieb nimmt vom Betreiber nur einmal
     (hoechstens 20) Zugaenge an. */
  const demo = demobestand();
  /* Nordwacht (Sicherheit) bucht kein Paket mit Schichtübergabe; nur damit sie messbar ist, bekommt der Wegwerf-Betrieb zusätzlich "pflege". */
  demo.mandanten[0].pakete = [...(demo.mandanten[0].pakete || []), "pflege"];
  /* WP-21 Teil 7: Branchenmodule: alle vier Pakete gebucht (Demo-Vorlage); eingeschaltet werden die Module von der Leitung über die Oberfläche (moduleEinschalten),
     denn der Server nimmt Moduleinstellungen nur über ihren eigenen Schreibweg an. Nur erfundene Daten. */
  if (ENV("WP21_MODULE") !== "0") demo.mandanten[0].pakete = ["sicherheit", "pflege", "klinik", "industrie"];
  /* WP-21 Teil 8: nur mit Aufgaben „tel-b2-…“: es gibt Adressänderungen (den Pilot setzt der Betreiber über die Oberfläche, pilotEinschalten) (erfundene Adressen, eine davon ohne Trennstellen). */
  if (B2) {
    const m0 = demo.mandanten[0];
    const ps = m0.personen || [];
    m0.adressAenderungen = [
      { zeit: tageVor(2), personId: ps[0] && ps[0].id, von: "alt.beispiel@wegwerf.invalid", nach: "neu.beispiel@wegwerf.invalid" },
      { zeit: tageVor(9), personId: ps[1] && ps[1].id, von: "sehr.lange.adresse.ohne.trennstellen.fuer.die.messung@sehr-lange-beispiel-domain.invalid", nach: "kurz@wegwerf.invalid" },
      { zeit: tageVor(30), personId: ps[2] && ps[2].id, von: "", nach: "dritte@wegwerf.invalid" }];
  }
  const an = await j("/api/bestand-anlegen", { bestand: null, inhalt: demo, vorlage: "demo" }, bt);
  if (an.s >= 300) throw new Error("Demo-Bestand nicht angelegt: " + an.s + " " + JSON.stringify(an.d).slice(0, 160));
  const mm = demo.mandanten[0];
  const personen = mm.personen || [];
  const aktiv = (x) => x.status !== "inaktiv";
  const vonRolle = (r) => personen.find((x) => x.rolle === r && aktiv(x) && (r !== "mitarbeiter" || x.imSchichtdienst !== false));
  const mitDienst = personen.filter((x) => x.rolle === "mitarbeiter" && aktiv(x) && x.imSchichtdienst !== false && (() => { try { return !!personTag(mm, x, HEUTE).dienstId; } catch { return false; } })());
  const ZUG = {}; const wunsch = [];
  for (const r of ROLLEN.filter((x) => !["mitarbeiter", "betreiber"].includes(x))) { const p = vonRolle(r); if (p) wunsch.push({ tag: r, rolle: r, personId: p.id, name: "WP21 " + r }); }
  if (ROLLEN.includes("mitarbeiter")) {
    /* Stempeln mit Erfolg verbraucht den Tag der Person: je Viewport eine eigene Person. Die Absage erreicht den Server nie
       und die uebrigen Aufgaben legen Anfragen mit je Viewport eigenen Tagen an: dafuer genuegt je eine Person. */
    VIEWPORTS.forEach((_, i) => { if (mitDienst[i]) wunsch.push({ tag: "ok" + i, rolle: "mitarbeiter", personId: mitDienst[i].id, name: "WP21 ok" + i }); });
    const rest = mitDienst.slice(VIEWPORTS.length);
    /* Wachbuch am Telefon: eine Beschäftigte, die heute im ersten Dienst steht (dort teilt die Leitung die Posten ein, tel-m-posten); eigener Zugang */
    const ersterDienst = (mm.dienstarten || [])[0] && mm.dienstarten[0].id;
    const wp = rest.slice(2).find((x) => { try { return personTag(mm, x, HEUTE).dienstId === ersterDienst; } catch { return false; } });
    if (wp) { ZUSATZ.wachName = `${wp.vorname || ""} ${wp.nachname || ""}`.trim(); wunsch.push({ tag: "wach", rolle: "mitarbeiter", personId: wp.id, name: "WP21 wach" }); }
    if (rest[0]) wunsch.push({ tag: "fehl", rolle: "mitarbeiter", personId: rest[0].id, name: "WP21 fehl" });
    if (rest[1]) wunsch.push({ tag: "sonst", rolle: "mitarbeiter", personId: rest[1].id, name: "WP21 sonst" });
  }
  const z1 = wunsch.length ? await j("/api/zugaenge", { bestand: RAUM, eintraege: wunsch.map(({ rolle, personId, name }) => ({ rolle, personId, name })) }, bt) : { d: { zugaenge: [] } };   // nur Betreiber: keine Betriebszugänge nötig
  if (!z1.d.zugaenge) throw new Error("Zugänge nicht angelegt: " + z1.s + " " + JSON.stringify(z1.d).slice(0, 200));
  wunsch.forEach((x, i) => { ZUG[x.tag] = z1.d.zugaenge[i].code; });
  if (B2) {
    for (const r of ["planer", "mitarbeiter"]) B2DATEN.person = { ...(B2DATEN.person || {}), [r]: (personen.find((x) => x.rolle === r && aktiv(x)) || {}).id ?? null };
    B2DATEN.bt = bt;
    await pilotEinschalten(b, codes.betreiber);
    /* Konten zum Sperren (tel-b2-demozugaenge): der Betreiberweg legt Zugänge nur an, solange der Raum keine Kundensitzung hat; deshalb vor der ersten Anmeldung der Leitung. */
    const lz = await j("/api/zugaenge", { bestand: RAUM, eintraege: [{ rolle: "leitung", personId: (vonRolle("leitung") || {}).id, name: "WP21 Rückmeldungen" },
      ...Array.from({ length: 12 }, (_, i) => ({ rolle: "mitarbeiter", personId: B2DATEN.person.mitarbeiter, name: `WP21 Konto ${i + 1}` }))] }, bt);
    const lc = lz.d && lz.d.zugaenge && lz.d.zugaenge[0] && lz.d.zugaenge[0].code; if (!lc) throw new Error("Leitungszugang für die Rückmeldungen nicht angelegt: " + lz.s);
    const lt = (await j("/api/anmelden", { zugangscode: lc })).d.token;
    for (const r of [{ art: "fehler", text: "Wegwerf: Die Ansicht bricht am Telefon ab." }, { art: "wunsch", text: "Wegwerf-" + "Wunsch".repeat(14) + "ohneTrennstellenfuerdieMessungderTelefonansicht" },
      { art: "frage", text: "Wegwerf: Wie lege ich einen zweiten Standort an?" }, { art: "phase", phase: "tag0", bewertung: 7, text: "Wegwerf: Ausgangslage" }]) {
      const rr = await j("/api/rueckmeldungen", { aktion: "melden", ...r }, lt); if (rr.s >= 300) throw new Error("Rückmeldung nicht angelegt: " + rr.s + " " + JSON.stringify(rr.d).slice(0, 120));
    }
    const dr = await j("/api/bestand-anlegen", { bestand: "demo-wp21", inhalt: demobestand(), vorlage: "demo" }, bt); if (dr.s >= 300) console.log("Demoraum nicht angelegt:", dr.s, JSON.stringify(dr.d).slice(0, 120));
    /* Demozugänge legt erst die Aufgabe an und zieht sie wieder zurück: Mit offenen Demozugängen zeigt die Anmeldeseite zuerst die Liste, nicht das Feld für den Code. */
  }
  if (ZUG.leitung && ENV("WP21_MODULE") !== "0") await moduleEinschalten(b, ZUG.leitung);
  console.log(`Demo-Betrieb: ${personen.length} erfundene Personen, ${mitDienst.length} Beschäftigte mit Dienst heute (${HEUTE}); Zugänge: ${Object.keys(ZUG).length}`);

  for (const [vi, vp] of VIEWPORTS.entries()) {
    for (const r of ROLLEN) {
      const liste = r === "mitarbeiter" ? AUFG_MITARBEITER : AUFG[r];
      if (!liste) continue;
      if (r === "mitarbeiter") {
        for (const [id, titel, fn] of liste) {
          const tag = id === "stempeln" ? `ok${vi}` : id === "stempelFehler" ? "fehl" : id === "tel-m-wachbuch" ? "wach" : "sonst";
          if (!ZUG[tag]) { zeilen.push({ rolle: r, vp: `${vp.w}x${vp.h}`, id, titel, ok: false, fehler: "KEIN ZUGANG (zu wenige Beschäftigte mit Dienst heute im Demo-Bestand)", taps: 0, hind: [], notiz: [], klein: "-" }); continue; }
          if (NUR_AUFGABEN && !NUR_AUFGABEN.includes(id)) continue;
          await frisch(b, vp, ZUG[tag], r, vi, id, titel, fn);
        }
        continue;
      }
      const code = r === "betreiber" ? codes.betreiber : ZUG[r];
      if (!code) { zeilen.push({ rolle: r, vp: `${vp.w}x${vp.h}`, id: "zugang", titel: "-", ok: false, fehler: "KEIN ZUGANG (Rolle im Demo-Bestand nicht vorhanden)", taps: 0, hind: [], notiz: [], klein: "-" }); continue; }
      /* je Aufgabe eine frische Sitzung: ein Fehler in einer Aufgabe verfaelscht die naechste nicht */
      for (const [id, titel, fn] of liste) {
        if (NUR_AUFGABEN && !NUR_AUFGABEN.includes(id)) continue;
        await frisch(b, vp, code, r, vi, id, titel, fn);
      }
    }
  }
  if (ENV("WP21_SONDEN") !== "0" && ZUG.planer) {
    for (const vp of [{ w: 390, h: 844 }, { w: 1024, h: 768 }]) await tastaturProbe(b, ZUG.planer, vp);
    if (ZUG.sonst) await tastaturProbeMobil(b, ZUG.sonst, { w: 390, h: 844 });
  }
} catch (x) { console.log("FEHLER", x && x.message); process.exitCode = 1; }
finally { if (b) await b.close(); srv.kill(); }

/* ---------------- Auswertung ---------------- */
let schlecht = 0;
for (const z of zeilen) {
  const kopf = z.ok ? "OK  " : z.np ? "N.P. " : "FEHL";
  if (!z.ok && !z.np) schlecht++;
  console.log(`${kopf} ${z.rolle} ${z.vp} ${z.titel}: ${z.fehler ? z.fehler + "; " : ""}Taps ${z.taps}; kleinstes getipptes Ziel ${z.klein}; Seite quer ${z.quer ? "JA" : "nein"}; Ziele<24 ${z.zuKlein ?? 0}; Innenscroll ${z.innen ?? 0}${z.innenListe && z.innenListe.length ? " (" + z.innenListe.join(", ") + ")" : ""}${z.hinweisH ? "; HINWEIS Tablet/Rechner" : ""}`
    + ((z.hind && z.hind.length) ? `; Hindernisse: ${z.hind.join(" | ")}` : "") + ((z.zuKleinListe && z.zuKleinListe.length) ? `; klein: ${z.zuKleinListe.join(",")}` : "")
    + ((z.notiz && z.notiz.length) ? `; ${z.notiz.join("; ")}` : ""));
}
const npn = zeilen.filter((z) => z.np).length;
console.log(`
Aufgaben: ${zeilen.length - schlecht - npn} von ${zeilen.length - npn} bestanden${npn ? `, ${npn} nicht prüfbar` : ""}`);
const je = {}; for (const z of zeilen) { const k = `${z.rolle}|${z.id}`; (je[k] = je[k] || { ok: 0, n: 0 }); if (z.np) continue; je[k].n++; if (z.ok) je[k].ok++; }
for (const [k, v] of Object.entries(je)) console.log(`  ${k}: ${v.ok}/${v.n}`);
if (sonden.length) {
  console.log("\nTastatur- und Vorlesesoftware-Probe");
  for (const s of sonden) console.log(`${s.ok ? "OK  " : "FEHL"} ${s.vp} ${s.name}: ${s.info}`);
  console.log(`Sonden: ${sonden.filter((s) => s.ok).length} von ${sonden.length} bestanden`);
}
if (ENV("WP21_JSON")) await writeFile(ENV("WP21_JSON"), JSON.stringify({ zeilen, sonden }, null, 1));
process.exit(schlecht || sonden.some((s) => !s.ok) ? 1 : 0);
