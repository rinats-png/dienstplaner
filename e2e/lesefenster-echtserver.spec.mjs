/* WP-48.8 (docs/acc45/WP48-TEILSPEICHERUNG.md 7.14): Browser-Nachweis des Lesefensters mit EINGESCHALTETEM Schalter gegen den ECHTEN
   Server, ohne gestellte Antworten. Eigener Wegwerfserver (unveränderter Einstieg `node server.mjs`, synthetischer Seed wie
   e2e/teilweg-echtserver.spec.mjs), nacheinander auf demselben Datenordner gestartet:
     AUS  CENTRIC_TEILSPEICHERUNG=true, Fenster aus: Historie über mehrere Jahre anlegen, je Rolle die Zahlen der Ansichten merken.
     AN   zusätzlich CENTRIC_BESTAND_FENSTER=true (nur in diesem Kindprozess): je Rolle laden (beim Neuladen über das Fenster), dieselben
          Ansichten zeigen denselben Text; Bearbeiten und Speichern; eine zweite Sitzung schreibt zwischen Fenster und Rest; Neuladen;
          Server weg (offline): der Stand der zusammengesetzten Sicht erscheint.
   Die Datei routet nur, um zwischen zwei Abrufen zu schreiben (route.continue, nie eine gestellte Antwort). Nur ein Viewport. */
import { spawn, execFileSync } from "node:child_process";
import { mkdtemp, rm } from "node:fs/promises";
import { readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { test, expect, anmeldenMitCode, geheZu } from "./hilfen.mjs";
import { E2E_MODUS, PORT } from "./umgebung.mjs";
import { uhrVersetzen, versatzMs } from "./zeitbasis.mjs";
import { DATEN_PRAEFIX } from "./planer-freigabe.mjs";
import { teilwegServerUmgebung, teilwegServerArgumente, TEILWEG_PROJEKT } from "./teilweg-testumgebung.mjs";

const WURZEL = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const FENSTER_PORT = Number(process.env.E2E_FENSTER_PORT || PORT + 9);
const BASIS = `http://127.0.0.1:${FENSTER_PORT}`;
const RAUM = "e2e-lesefenster";

/** Die Ansichten je Rolle, deren Zahlen aus der Historie kommen (Konto, Urlaub, Jahre, Abrechnung, Prüfung). */
const ANSICHTEN = {
  leitung: ["Personal", "Jahresansicht", "Abrechnungsdaten", "Prüfung"],
  planer: ["Personal", "Jahresansicht"],
  subplaner: ["Personal", "Jahresansicht"],
  mitarbeiter: ["Mein Plan"],
  betriebsrat: ["Auswertung (Betriebsrat)"],
};
/** Rollen mit Teilweg: nur sie bekommen das Fenster angeboten (server/lib/lesefenster.mjs). */
const MIT_FENSTER = ["leitung", "planer", "subplaner", "mitarbeiter"];

let xff = 0;
const herkunft = () => `10.48.251.${(++xff % 250) + 1}`;
async function api(pfad, { methode = "GET", token, rumpf } = {}) {
  const a = await fetch(BASIS + pfad, { method: methode,
    headers: { "content-type": "application/json", origin: BASIS, "x-forwarded-for": herkunft(), ...(token ? { authorization: "Bearer " + token } : {}) },
    body: rumpf === undefined ? undefined : JSON.stringify(rumpf) });
  return { status: a.status, d: await a.json().catch(() => ({})) };
}
async function anmeldenApi(code) {
  const a = await api("/api/anmelden", { methode: "POST", rumpf: { zugangscode: code } });
  if (!a.d.token) throw new Error(`Anmeldung über die Schnittstelle gescheitert (Status ${a.status})`);
  return a.d.token;
}
const betriebA = (g) => (g.d.bestand.mandanten || []).find((m) => m && m.id === "m-a");
async function teilPut(token, { kern = {}, zellen = [] }) {
  const g = await api("/api/bestand", { token });
  expect(g.status).toBe(200);
  const m = betriebA(g);
  const k = {};
  for (const [feld, fn] of Object.entries(kern)) k[feld] = { basis: g.d.teile.versionen[`kern:${feld}`], wert: fn(structuredClone(m[feld])) };
  const z = zellen.map(({ feld, k: s, neu }) => ({ feld, k: s, alt: (m[feld] || {})[s] ?? null, neu }));
  const a = await api("/api/bestand/teile", { methode: "POST", token,
    rumpf: { format: 1, epoche: g.d.teile.epoche, durch: "E2E Lesefenster", ...(Object.keys(k).length ? { kern: k } : {}), ...(z.length ? { zellen: z } : {}) } });
  expect(a.status, `Teil-PUT (${JSON.stringify(a.d).slice(0, 300)})`).toBe(200);
}

/** Urlaub in früheren Jahren und im Folgejahr (Urlaubskonto). */
const urlaube = () => ["2025-07", "2026-03", "2026-08", "2027-02"].flatMap((mo, i) => ["p1", "p2", "a1"].map((p, j) =>
  ({ id: `u-${i}-${j}`, personId: p, art: "urlaub", von: `${mo}-0${1 + j}`, bis: `${mo}-0${5 + j}`, notiz: "" })));
/** Historie weit vor dem Fenster (Arbeitsfenster am Abnahmetag 2026-11-14: 2026-10 bis 2027-01) und dahinter: Dienste und Urlaub. */
function historie() {
  const zellen = [];
  const monate = ["2025-03", "2025-11", "2026-02", "2026-05", "2026-08", "2026-09", "2026-11", "2027-03", "2027-06"];
  for (const [i, mo] of monate.entries()) {
    for (const [j, p] of ["p1", "p2", "p3", "a1"].entries()) {
      for (let t = 2; t <= 6; t++) zellen.push({ feld: "abweichungen", k: `${p}|${mo}-${String(t + j + 7).padStart(2, "0")}`, neu: (i + j) % 3 === 0 ? "-" : "F" });
      zellen.push({ feld: "abweichungen", k: `${p}|${mo}-24`, neu: "S" });
    }
  }
  return zellen;
}
const zelleSchluessel = (z) => z.k;

test.describe("WP-48.8 Lesefenster gegen den echten Server (Schalter AN)", () => {
  test("je Rolle dieselben Zahlen wie ohne Fenster; Speichern, fremdes Schreiben beim Nachladen, Neuladen, offline", async ({ browser }, testInfo) => {
    test.skip(E2E_MODUS !== "lokal", "eigene Testumgebung nur am lokalen Testlauf");
    test.skip(testInfo.project.name !== TEILWEG_PROJEKT, `nur ${TEILWEG_PROJEKT}: eine Breite genügt für den Ladeweg`);
    test.setTimeout(420_000);

    const weg = [];
    let srv = null;
    const contexte = [];
    const tmp = async (praefix) => { const d = await mkdtemp(path.join(tmpdir(), praefix)); weg.push(d); return d; };
    try {
      let dist = process.env.E2E_DIST ? path.resolve(process.env.E2E_DIST) : null;
      if (!dist) {
        dist = await tmp("centric-e2e-bau-");
        execFileSync(process.execPath, [path.join(WURZEL, "node_modules", "vite", "bin", "vite.js"), "build", "--outDir", dist, "--emptyOutDir"], { cwd: WURZEL, stdio: "ignore" });
      }
      const daten = await tmp(DATEN_PRAEFIX);
      const zufall = () => Math.random().toString(36).slice(2) + Math.random().toString(36).slice(2);
      const env = { ...teilwegServerUmgebung({ daten, dist, admin: "e2e-fenster-admin-" + zufall(), pfeffer: "e2e-fenster-pfeffer-" + zufall(), versatz: versatzMs() }), PORT: String(FENSTER_PORT) };
      const codedatei = path.join(await tmp("centric-e2e-fenstercodes-"), "codes.json");
      execFileSync(process.execPath, [path.join(WURZEL, "e2e", "planer-seed.mjs"), codedatei, "--ohne-steuerung", RAUM], { cwd: WURZEL, env, stdio: "ignore" });
      const codes = JSON.parse(readFileSync(codedatei, "utf8"))[RAUM];

      const stoppen = async () => {
        if (!srv || srv.exitCode !== null) return;
        const ende = new Promise((r) => srv.once("exit", r));
        srv.kill();
        await ende;
      };
      const starten = async (fenster) => {
        await stoppen();
        srv = spawn(process.execPath, teilwegServerArgumente(), { cwd: WURZEL, stdio: "ignore", env: { ...env, CENTRIC_BESTAND_FENSTER: fenster ? "true" : "aus" } });
        await expect.poll(async () => { try { return (await fetch(BASIS + "/gesund")).ok; } catch { return false; } }, { timeout: 30000, message: "Server startet" }).toBe(true);
      };

      /** Eigener „Rechner“ je Rolle; `abrufe` = alle GET /api/bestand der Seite (Abfrage-Teil). */
      const oeffnen = async (rolle, { dienstarbeiter = "block", merken = false } = {}) => {
        const context = await browser.newContext({ baseURL: BASIS, viewport: { width: 1024, height: 768 }, locale: "de-DE", reducedMotion: "reduce",
          serviceWorkers: dienstarbeiter, extraHTTPHeaders: { "x-forwarded-for": herkunft() } });
        contexte.push(context);
        const page = await context.newPage();
        page.setDefaultTimeout(15000);
        page.on("dialog", (d) => d.accept().catch(() => {}));
        await page.addInitScript(uhrVersetzen, versatzMs());
        const abrufe = [];
        const fehler = [];
        page.on("pageerror", (e) => fehler.push(e.message));
        page.on("request", (r) => { const u = new URL(r.url()); if (r.method() === "GET" && u.pathname === "/api/bestand") abrufe.push(u.search); });
        await anmeldenMitCode(page, codes[rolle], { merken });
        return { context, page, abrufe, fehler };
      };
      const neuLaden = async (page) => {
        await page.reload({ waitUntil: "load" });
        await page.waitForSelector(".m-tabs, .kopfleiste, .tc-kopf", { timeout: 30000 });
        await page.waitForLoadState("networkidle").catch(() => {});
      };
      const normalisiereRechenzeit = (t) => t.replace(/Berechnet am (\d{2}\.\d{2}\.\d{4}), \d{2}:\d{2}:\d{2}/g, "Berechnet am $1, [ZEIT]");
      /** Text der Ansicht (ohne flüchtige Meldungsstreifen). */
      const ansicht = async (page, name) => {
        await geheZu(page, name);
        const text = async () => (await page.locator("main").first().innerText()).replace(/[ \t]+/g, " ").trim();
        let vorher = null;
        await expect.poll(async () => { const t = await text(); const ruhig = t === vorher; vorher = t; return ruhig; }, { intervals: [400] }).toBe(true);
        return vorher;
      };

      /* AUS: Historie anlegen (zweite Sitzung über die Schnittstelle), Zahlen je Rolle merken. */
      await starten(false);
      let tL = await anmeldenApi(codes.leitung);
      const zellen = historie();
      await teilPut(tL, { zellen, kern: { abwesenheiten: (l) => [...(l || []), ...urlaube()], personen: (l) => l.map((p) => (p.id === "a1"
        ? { ...p, eintritt: "2020-01-01", zugehoerigkeit: structuredClone(l.find((q) => q.id === "p1").zugehoerigkeit) } : p)) } });
      expect((await api("/api/bestand?von=2026-10&bis=2027-01", { token: tL })).d.fenster, "Schalter AUS: kein Fenster").toBeUndefined();
      /* Erste Öffnung je Rolle: was die Oberfläche dabei selbst schreibt (Tour, Hinweise), ist danach geschrieben. */
      const aus = {};
      for (const rolle of Object.keys(ANSICHTEN)) await (await oeffnen(rolle)).context.close();
      for (const rolle of Object.keys(ANSICHTEN)) {
        const s = await oeffnen(rolle);
        await neuLaden(s.page);
        aus[rolle] = {};
        for (const name of ANSICHTEN[rolle]) aus[rolle][name] = await ansicht(s.page, name);
        expect(s.abrufe.filter(Boolean), `${rolle}: ohne Schalter nie ein Fensterabruf`).toEqual([]);
        await s.context.close();
      }
      expect(aus.leitung.Personal, "Konto und Urlaub stehen in der Personalansicht").toMatch(/Resturlaub|RESTURLAUB/i);

      /* AN: dieselben Daten, Fenster eingeschaltet. */
      await starten(true);
      for (const rolle of Object.keys(ANSICHTEN)) {
        const s = await oeffnen(rolle);
        const ab = s.abrufe.length;
        await neuLaden(s.page);
        const fensterAbrufe = s.abrufe.slice(ab).filter((q) => q.includes("von="));
        if (MIT_FENSTER.includes(rolle)) expect(fensterAbrufe.length, `${rolle}: Fenster und Restbereiche (${s.abrufe.join(" ")})`).toBeGreaterThanOrEqual(2);
        else expect(fensterAbrufe, `${rolle}: ohne Teilweg kein Fenster`).toEqual([]);
        for (const name of ANSICHTEN[rolle]) {
          const ist = await ansicht(s.page, name);
          const soll = aus[rolle][name];
          if (/Berechnet am \d{2}\.\d{2}\.\d{4}, \d{2}:\d{2}:\d{2}/.test(soll)) {
            expect(ist, `${rolle}/${name}: Zeitstempel vorhanden`).toMatch(/Berechnet am \d{2}\.\d{2}\.\d{4}, \d{2}:\d{2}:\d{2}/);
          }
          expect(normalisiereRechenzeit(ist), `${rolle}/${name}: wie ohne Fenster`).toBe(normalisiereRechenzeit(soll));
        }
        await expect(s.page.locator(".lesefenster-stand")).toHaveCount(0);
        expect(s.fehler, `${rolle}: keine Fehler in der Seite`).toEqual([]);
        await s.context.close();
      }

      /* Bearbeiten und Speichern über das Fenster; eine zweite Sitzung schreibt ZWISCHEN Fenster und Rest. */
      tL = await anmeldenApi(codes.leitung);
      const s = await oeffnen("planer", { dienstarbeiter: "allow" });
      let puts = 0;
      const teil = [];
      s.page.on("request", (r) => { if (r.method() === "PUT" && new URL(r.url()).pathname === "/api/bestand") puts += 1; });
      s.page.on("response", (r) => { if (r.request().method() === "POST" && new URL(r.url()).pathname === "/api/bestand/teile") teil.push(r.status()); });
      await s.page.evaluate(() => navigator.serviceWorker.ready.then(() => true));   // die Anwendung meldet ihn selbst an
      await neuLaden(s.page);
      let dazwischen = 0;
      /* context.route: Die Abrufe laufen über den Dienstarbeiter; continue lässt sie unverändert zum Server. */
      await s.context.route(/\/api\/bestand\?von=/, async (route) => {
        const q = new URL(route.request().url()).searchParams;
        if (q.get("von") !== "2026-10" && !dazwischen) {
          dazwischen = 1;
          await teilPut(tL, { zellen: [{ feld: "abweichungen", k: "p1|2025-03-20", neu: "N" }],
            kern: { personen: (l) => l.map((p) => (p.id === "p2" ? { ...p, nachname: "Zwischenschreiber" } : p)) } });
        }
        await route.continue();
      });
      const ab = s.abrufe.length;
      await neuLaden(s.page);
      await s.context.unroute(/\/api\/bestand\?von=/);
      expect(dazwischen, "zweite Sitzung hat beim Nachladen geschrieben").toBe(1);
      expect(s.abrufe.slice(ab).filter((q) => q.includes("von=2026-10")).length, "neuer Anlauf nach Standwechsel").toBeGreaterThanOrEqual(2);
      expect(await ansicht(s.page, "Personal"), "der neue Stand, vollständig").toContain("Zwischenschreiber");

      /* Zweite Sitzung schreibt nach dem Laden, die Planung (alter Stand) speichert. */
      await teilPut(tL, { zellen: [{ feld: "abweichungen", k: "p3|2025-11-20", neu: "N" }],
        kern: { personen: (l) => l.map((p) => (p.id === "p3" ? { ...p, nachname: "Nachschreiber" } : p)) } });
      await geheZu(s.page, "Einstellungen");
      const nicht = s.page.getByRole("tab", { name: /^(Kompakt|Komfortabel)$/, selected: false }).first();
      const dichte = String(await nicht.textContent()).trim().toLowerCase();
      await nicht.click();
      await expect.poll(async () => betriebA(await api("/api/bestand", { token: await anmeldenApi(codes.planer) })).personen.find((p) => p.id === "pl1").dichte,
        { timeout: 30000, intervals: [1000, 2000, 4000], message: "Änderung gespeichert" }).toBe(dichte);
      const nachher = betriebA(await api("/api/bestand", { token: tL }));
      for (const k of [...zellen.map(zelleSchluessel), "p1|2025-03-20", "p3|2025-11-20"]) expect(nachher.abweichungen[k], `Historie ${k} erhalten`).toBeTruthy();
      expect(nachher.abweichungen["p1|2025-03-20"]).toBe("N");
      expect(nachher.personen.find((p) => p.id === "p2").nachname).toBe("Zwischenschreiber");
      expect(nachher.personen.find((p) => p.id === "p3").nachname).toBe("Nachschreiber");
      await expect(s.page.getByRole("dialog", { name: /gleichzeitig geändert|Gleichzeitig bearbeitet/i })).toHaveCount(0);

      /* Neuladen: gespeicherter Stand, wieder über das Fenster. */
      const vorNeu = s.abrufe.length;
      await neuLaden(s.page);
      expect(s.abrufe.slice(vorNeu).filter((q) => q.includes("von=")).length).toBeGreaterThanOrEqual(3);
      const personal = await ansicht(s.page, "Personal");
      expect(personal).toContain("Nachschreiber");

      /* SI-P4 + SI-P9: Planung ohne zweiten Faktor wird nicht gemerkt und legt keinen Offline-Bestand ab. */
      const planerImCache = await s.page.evaluate(async () => {
        for (const n of await caches.keys()) if (n.startsWith("centric-daten-") && await (await caches.open(n)).match("bestand")) return true;
        return false;
      });
      expect(planerImCache, "SI-P9: ungemerkte Planersitzung legt keinen Offline-Bestand ab").toBe(false);
      expect(puts, "kein Voll-PUT").toBe(0);
      expect(s.fehler).toEqual([]);

      /* Offline mit gemerkter Mitarbeitersitzung (SI-P4 erlaubt Merken, SI-P9 erlaubt Offline-Cache):
         Der Server ist weg; die Anwendung zeigt den zuletzt zusammengesetzten Stand (nicht den vom ersten Öffnen). */
      const sm = await oeffnen("mitarbeiter", { dienstarbeiter: "allow", merken: true });
      await sm.page.evaluate(() => navigator.serviceWorker.ready.then(() => true));
      await neuLaden(sm.page);
      expect(await ansicht(sm.page, "Mein Plan"), "vor Änderung: Di 10 frei").toMatch(/Di\s+10\s+frei/);
      await teilPut(tL, { zellen: [{ feld: "abweichungen", k: "a1|2026-11-10", neu: "F" }],
        kern: { personen: (l) => l.map((p) => (p.id === "a1" ? { ...p, nachname: "OfflineStandA1" } : p)) } });
      const vorSm = sm.abrufe.length;
      await neuLaden(sm.page);
      expect(sm.abrufe.slice(vorSm).filter((q) => q.includes("von=")).length, "mitarbeiter über Fenster").toBeGreaterThanOrEqual(2);
      const onlineSm = await ansicht(sm.page, "Mein Plan");
      expect(onlineSm, "online: neuer Dienst sichtbar").toMatch(/Di\s+10\s+(?!frei\b)/);
      await stoppen();
      await sm.page.reload({ waitUntil: "load" });
      await sm.page.waitForSelector(".m-tabs, .kopfleiste, .tc-kopf", { timeout: 30000 });
      const offline = await ansicht(sm.page, "Mein Plan");
      const diOnline = onlineSm.match(/Di\s+10\s+[^\n]+/)?.[0];
      expect(diOnline, "online: Di 10 Eintrag extrahiert").toBeTruthy();
      expect(offline, "offline: Stand des letzten Ladens").toContain(diOnline);
      expect(sm.fehler).toEqual([]);
    } finally {
      for (const c of contexte) await c.close().catch(() => {});
      if (srv) srv.kill();
      for (const d of weg) await rm(d, { recursive: true, force: true }).catch(() => {});
    }
  });
});
