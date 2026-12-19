/* Crystal-QA: lokale Testumgebung der Anwendung eines Worktrees mit synthetischen Demo-Daten (wie e2e/global-setup.mjs, vereinfacht).
   Baut die Oberfläche in ein Wegwerfverzeichnis, startet server.mjs auf 127.0.0.1 (Wegwerf-Datenordner, Zufallsschlüssel, NODE_ENV=development, Demo),
   richtet den Betreiber und den Demo-Bestand (erfundene Personen) ein und legt Zugangscodes für die gewünschten Rollen an.
   Alle Codes sind zufällig, gelten nur für diesen Wegwerfserver und sind keine echten Zugangsdaten. */
import { spawn, execFileSync } from "node:child_process";
import { mkdtempSync, rmSync, mkdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";

/**
 * @param {{wt:string, port:number, chromium:any, versatz?:number, uhrVorlauf?:string|null, uhrVar?:string, zugaenge:{schluessel:string, rolle:string, index?:number}[], log?:(t:string)=>void, bauOrdner?:string}} o
 *  zugaenge: je Eintrag ein Zugangscode für die index-te aktive Person der Rolle (Vorgabe 0); gleicher Schlüssel darf mehrfach vorkommen (mehrere Codes).
 */
export async function testumgebungStarten(o) {
  const { wt, port, chromium, versatz = 0, uhrVorlauf = null, uhrVar = "CENTRIC_E2E_UHR_VERSATZ", log = () => {} } = o;
  const basis = `http://127.0.0.1:${port}`;
  const weg = []; let srv = null;
  const schliessen = async () => {
    try { if (srv) srv.kill(); } catch { /* weg */ }
    for (const d of weg) try { rmSync(d, { recursive: true, force: true }); } catch { /* weg */ }
  };
  try {
    const t0 = Date.now();
    let dist = o.bauOrdner;
    if (!dist) { dist = mkdtempSync(join(tmpdir(), "cqa-bau-")); weg.push(dist); }
    execFileSync(process.execPath, [join(wt, "node_modules", "vite", "bin", "vite.js"), "build", "--outDir", dist, "--emptyOutDir"], { cwd: wt, stdio: "ignore" });
    log(`Bau fertig (${Math.round((Date.now() - t0) / 1000)} s)`);
    let daten = o.datenOrdner;
    if (daten) mkdirSync(daten, { recursive: true }); else { daten = mkdtempSync(join(tmpdir(), "cqa-daten-")); weg.push(daten, daten + "-zustand"); }
    const zufall = () => Math.random().toString(36).slice(2) + Math.random().toString(36).slice(2);
    const admin = "qa-admin-" + zufall();
    const importe = uhrVorlauf ? ["--import", pathToFileURL(uhrVorlauf).href] : [];
    const serverUmgebung = { ...(uhrVorlauf ? { [uhrVar]: String(versatz) } : {}), CENTRIC_LAUSCHADRESSE: "127.0.0.1", PORT: String(port), CENTRIC_STATIK: dist, CENTRIC_DATEN: daten,
      CENTRIC_ABLAGE: "dateien", CENTRIC_ADMIN: admin, CENTRIC_PFEFFER: "qa-pfeffer-" + zufall(), CENTRIC_VERTRAUTE_PROXYS: "127.0.0.1,::1",
      NODE_ENV: "development", CENTRIC_DEMO: "true", CENTRIC_SELBSTSTART: "true" };
    srv = spawn(process.execPath, [...importe, "server.mjs"], { cwd: wt, stdio: "ignore", detached: false, env: { ...process.env, ...serverUmgebung } });
    let da = false;
    for (let i = 0; i < 100 && !da; i++) { try { da = (await fetch(basis + "/gesund")).ok; } catch { await new Promise((r) => setTimeout(r, 200)); } }
    if (!da) throw new Error("lokaler Server startet nicht");
    const j = async (pfad, body, token, xff) => {
      const a = await fetch(basis + pfad, { method: body ? "POST" : "GET", headers: { "content-type": "application/json", "x-forwarded-for": xff, ...(token ? { authorization: "Bearer " + token } : {}) }, body: body ? JSON.stringify(body) : undefined });
      return { s: a.status, d: await a.json().catch(() => ({})) };
    };
    const RAUM = o.raum || "qa-crystal";
    const e = await j("/einrichten", { verwaltung: admin, name: "Betreiber", bestand: RAUM, rolle: "betreiber", person: null, betrieb: 0 }, null, "10.77.1.1");
    if (!e.d.zugangscode) throw new Error("Einrichtung abgelehnt (Status " + e.s + ")");
    const bt = (await j("/api/anmelden", { zugangscode: e.d.zugangscode }, null, "10.77.1.2")).d.token;
    if (!bt) throw new Error("Betreiberanmeldung gescheitert");
    const browser = await chromium.launch({ args: ["--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1"] });
    try {
      const cx = await browser.newContext({ viewport: { width: 1280, height: 850 }, serviceWorkers: "block", permissions: [], extraHTTPHeaders: { "x-forwarded-for": "10.77.250.9" } });
      if (o.initSkript) await cx.addInitScript(o.initSkript, versatz);
      await cx.route("**/*", (r) => { const u = r.request().url(); return u.startsWith(basis + "/") || u.startsWith("data:") || u.startsWith("blob:") ? r.continue() : r.abort(); });
      const pg = await cx.newPage();
      await pg.goto(basis + "/", { waitUntil: "load", timeout: 60000 });
      await pg.locator("input").first().fill(e.d.zugangscode);
      await pg.getByRole("button", { name: /anmelden/i }).first().click();
      await pg.getByRole("button", { name: /Demo-Bestand anlegen/ }).click({ timeout: 30000 });
      await pg.waitForLoadState("networkidle").catch(() => {});
      await cx.close();
    } finally { await browser.close(); }
    let personen = [];
    for (let i = 0; i < 40 && !personen.length; i++) {
      personen = ((((await j("/api/bestand", null, bt, "10.77.1.3")).d.bestand || {}).mandanten || [])[0] || {}).personen || [];
      if (!personen.length) await new Promise((r) => setTimeout(r, 250));
    }
    const aktiv = (r) => personen.filter((x) => x.rolle === r && x.status !== "inaktiv" && (r !== "mitarbeiter" || x.imSchichtdienst !== false));
    const eintraege = o.zugaenge.map((z, i) => {
      const p = aktiv(z.rolle)[z.index || 0];
      if (!p) throw new Error(`Demo-Bestand ohne aktive Person der Rolle ${z.rolle} (Index ${z.index || 0})`);
      return { rolle: z.rolle, personId: p.id, name: `QA ${z.schluessel} ${i + 1}` };
    });
    const zz = await j("/api/zugaenge", { bestand: RAUM, eintraege }, bt, "10.77.1.4");
    if (!Array.isArray(zz.d.zugaenge) || zz.d.zugaenge.length !== eintraege.length) throw new Error("Zugänge nicht angelegt (Status " + zz.s + ")");
    const codes = {}, zugangsPersonen = {};
    o.zugaenge.forEach((z, i) => { (codes[z.schluessel] ||= []).push(zz.d.zugaenge[i].code); (zugangsPersonen[z.schluessel] ||= []).push(eintraege[i].personId); });
    log(`Einrichtung fertig (${Math.round((Date.now() - t0) / 1000)} s), ${personen.length} erfundene Personen`);
    return { basis, codes, personen, zugangsPersonen, schliessen, pid: srv.pid, serverUmgebung };
  } catch (x) { await schliessen(); throw x; }
}
