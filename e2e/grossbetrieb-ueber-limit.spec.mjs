/* Großbetrieb ÜBER dem Anfragelimit (6 MB je Anfrage, server/funktionen/daten.mjs RUMPF_MAX): Ist ein Betrieb mit sehr vielen Personen
   und mehreren Monaten Zeiterfassung produktiv bedienbar, wenn sein Bestand größer ist als das, was eine einzelne Anfrage tragen darf?

   Aufbau: eigener Wegwerfserver (unveränderter Einstieg `node server.mjs`, nur der Uhr-Vorlauf der Suite davor) auf eigenem Port mit
   eigenem Datenordner. Der Bestand wird NICHT über die Anlage-Schnittstelle (die das Limit einhält), sondern VOR dem Serverstart direkt in
   die Ablage geschrieben (e2e/grossbetrieb-seed.mjs; Generator werkzeug/wp48-messung.mjs; synthetisch, Größe nur hier im Testcode).
   Schalter wie in der Produktion: CENTRIC_TEILSPEICHERUNG und CENTRIC_TEILPUT_INKREMENTELL immer an; CENTRIC_BESTAND_FENSTER nur, wenn der
   Lauf es setzt (`--env CENTRIC_BESTAND_FENSTER` mit Wert genau „true“). Die Spec schaltet nichts selbst frei; kein Produktcode wird geändert.

   Läufe (Vorbau der Oberfläche nach ./dist, weil die Isolation /tmp ausblendet; ./dist ist nicht versioniert):
     node node_modules/vite/bin/vite.js build --outDir dist --emptyOutDir; export E2E_DIST=$PWD/dist
     werkzeug/isoliert.sh --zeit 900 --env E2E_PORT --env E2E_DIST -- node e2e/produktiv-lauf.mjs e2e/grossbetrieb-ueber-limit.spec.mjs --project=1024x768 --workers=1 --trace off
     Fensterteil zusätzlich: CENTRIC_BESTAND_FENSTER=true in der Aufrufumgebung und --env CENTRIC_BESTAND_FENSTER (nur im Kindprozess dieser Spec).

   Ergebnis, das die Spec festhält (Stand der Prüfung): Anmelden, Plan ändern, Stempeln, Antrag stellen, Personal ändern und Einstellung
   speichern gehen über den Teil-PUT. „Antrag entscheiden“ und „Person anlegen“ (Leitung) legen einen Eintrag im Betriebsprotokoll an
   (`protokoll`); seit T-04 geht er als reines Anhängen (`anhaengen.protokoll`, Fähigkeit `teile.anhaengen`) über den Teil-PUT — beide
   Aktionen speichern auch über dem Anfragelimit ohne Voll-PUT, der Protokolleintrag steht nach dem Neuladen im Stand, und zwei
   gleichzeitige Sitzungen verlieren keinen Eintrag (A4/A4b/A5b). Seit T-05 speichert auch das Feld `personen` oberhalb der
   Kernfeldgrenze (1 MB) je Eintrag (`eintraege.personen`, Fähigkeit `teile.eintraege`) über den Teil-PUT (A6). Ein echter Rückfall
   auf den Voll-PUT über dem Anfragelimit wird weiter mit 413 abgewiesen und verständlich gemeldet (A6b).

   Fälle, in denen die Oberfläche trotz Teilweg auf den Voll-PUT zurückfällt (src/app/teilkonflikt.js deltaRoh, teilweg-steuerung.js):
   kein Betrieb im lokalen Stand, Form eines Zellfelds verändert, Schlüssel ungültig, Feld ohne bekannte Basisversion, Löschen eines
   ganzen Feldes, mehr als 5000 Zellen / 25 Kernfelder / 100 Anträge je Vorgang, zu tiefe oder zu große Werte (Zelle 4 KB, Kernfeld 1 MB,
   Rumpf 2 MB), Ausnahmeangaben („ausnahme“), Löschlauf per Speichern; Rollen ohne Teilweg (server: TEILWEG_ROLLE) speichern ihre Sicht
   immer als Voll-PUT (die Sicht der Beschäftigten ist klein). */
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
import { teilwegServerUmgebung, teilwegServerArgumente } from "./teilweg-testumgebung.mjs";
import { fehlerSammler, ohneQuerscrollen } from "./nutzerablauf-hilfen.mjs";

const WURZEL = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const GROSS_PORT = Number(process.env.E2E_GROSS_PORT || PORT + 10);
const RAUM = "e2e-gross-limit";
/** Größe nur hier im Testcode: so viele Personen und Monate Zeiterfassung, dass der Bestand deutlich über dem Anfragelimit liegt. */
const PERSONEN = Number(process.env.E2E_GROSS_PERSONEN || 400), MONATE = Number(process.env.E2E_GROSS_MONATE || 4);
/** Zweiter, noch größerer Betrieb nur für die Grenze des Teilwegs: das Kernfeld „personen“ (1 MB je Teil-PUT) wird zu groß, der Fall fällt auf den Voll-PUT zurück. */
const PERSONEN_RAND = Number(process.env.E2E_GROSS_PERSONEN_RAND || 1400), MONATE_RAND = Number(process.env.E2E_GROSS_MONATE_RAND || 2);
const LIMIT = 6 * 1024 * 1024;
const FENSTER = process.env.CENTRIC_BESTAND_FENSTER === "true";
const MODUS = FENSTER ? "Teilweg+Teil-PUT+Fenster" : "Teilweg+Teil-PUT";
const TAG = "2026-11-14";


const mkApi = (basis) => {
  let xff = 0;
  const herkunft = () => `10.52.${(xff >> 8) & 255}.${(++xff & 255) || 1}`;
  async function api(pfad, { methode = "GET", token, rumpf } = {}) {
    const a = await fetch(basis + pfad, { method: methode,
      headers: { "content-type": "application/json", origin: basis, "x-forwarded-for": herkunft(), ...(token ? { authorization: "Bearer " + token } : {}) },
      body: rumpf === undefined ? undefined : (typeof rumpf === "string" ? rumpf : JSON.stringify(rumpf)) });
    const text = await a.text();
    let d = {}; try { d = JSON.parse(text); } catch { /* kein JSON */ }
    return { status: a.status, d, bytes: text.length, text: text.length < 400 ? text : "" };
  }
  async function anmelden(code) {
    const a = await api("/api/anmelden", { methode: "POST", rumpf: { zugangscode: code } });
    if (!a.d.token) throw new Error(`Anmeldung über die Schnittstelle gescheitert (Status ${a.status})`);
    return a.d.token;
  }
  /** Der Betrieb der Sitzung in der Sicht ihrer Rolle (ganze Antwort, kann groß sein). */
  const betrieb = async (token) => { const g = await api("/api/bestand", { token }); return { g, m: (g.d.bestand.mandanten || [])[0] }; };
  return { api, anmelden, betrieb, herkunft };
};

const messung = [];
const mess = (name, wert, einheit = "ms") => { messung.push([name, wert, einheit]); console.log(`MESSUNG [${MODUS}] ${name}: ${wert} ${einheit}`); };
/** Je Aktion der Weg, den die Oberfläche genommen hat (für die Auswertung am Ende). */
const wege = [];

test.describe.serial(`Großbetrieb über dem Anfragelimit (${MODUS})`, () => {
  const weg = [];
  const kinder = [];
  const contexte = [];
  /** @type {any} */ let H = null;   // Hauptbetrieb
  /** @type {any} */ let R = null;   // Grenzbetrieb (Teilweg-Grenze)

  /** Seedet (direkt in die Ablage, vor dem Start) und startet einen Wegwerfserver. */
  async function serverStarten({ personen, monate, port, fenster }) {
    const tmp = async (praefix) => { const d = await mkdtemp(path.join(tmpdir(), praefix)); weg.push(d); return d; };
    let dist = process.env.E2E_DIST ? path.resolve(process.env.E2E_DIST) : null;
    if (!dist) {
      dist = await tmp("centric-e2e-bau-");
      execFileSync(process.execPath, [path.join(WURZEL, "node_modules", "vite", "bin", "vite.js"), "build", "--outDir", dist, "--emptyOutDir"], { cwd: WURZEL, stdio: "ignore" });
    }
    const daten = await tmp(DATEN_PRAEFIX);
    const zufall = () => Math.random().toString(36).slice(2) + Math.random().toString(36).slice(2);
    const env = { ...teilwegServerUmgebung({ daten, dist, admin: "e2e-gross-admin-" + zufall(), pfeffer: "e2e-gross-pfeffer-" + zufall(), versatz: versatzMs() }),
      PORT: String(port), CENTRIC_TEILSPEICHERUNG: "true", CENTRIC_TEILPUT_INKREMENTELL: "true" };
    env.CENTRIC_BESTAND_FENSTER = fenster ? "true" : "aus";
    const codedatei = path.join(await tmp("centric-e2e-grosscodes-"), "codes.json");
    execFileSync(process.execPath, [path.join(WURZEL, "e2e", "grossbetrieb-seed.mjs"), codedatei, RAUM, String(personen), String(monate)], { cwd: WURZEL, env, stdio: "ignore" });
    const seed = JSON.parse(readFileSync(codedatei, "utf8"));
    const basis = `http://127.0.0.1:${port}`;
    const srv = spawn(process.execPath, teilwegServerArgumente(), { cwd: WURZEL, stdio: "ignore", env });
    kinder.push(srv);
    let da = false;
    for (let i = 0; i < 150 && !da; i++) {
      try { da = (await fetch(basis + "/gesund")).ok; } catch { await new Promise((r) => setTimeout(r, 200)); }
    }
    if (!da) throw new Error("Wegwerfserver startet nicht");
    return { ...seed, basis, ...mkApi(basis) };
  }

  test.afterAll(async () => {
    for (const c of contexte) await c.close().catch(() => {});
    for (const srv of kinder) if (srv.exitCode === null) { const ende = new Promise((r) => srv.once("exit", r)); srv.kill(); await ende; }
    for (const d of weg) await rm(d, { recursive: true, force: true }).catch(() => {});
    console.log(`MESSTABELLE [${MODUS}]\n${messung.map(([n, w, e]) => `  ${n}: ${w} ${e}`).join("\n")}`);
    console.log(`WEGE [${MODUS}]\n${wege.map((w) => `  ${w}`).join("\n")}`);
  });
  test.beforeEach(async ({}, testInfo) => {
    test.skip(E2E_MODUS !== "lokal", "eigene Testumgebung nur am lokalen Testlauf");
    test.skip(testInfo.project.name !== "1024x768", "eine Breite genügt für den Speicherweg");
    test.skip(!versatzMs(), "braucht die feste Abnahmeuhr des eigenen Testservers");
  });

  /** Eigener „Rechner“ je Sitzung. Alle Schreibwege der Seite werden mitgeschrieben (Voll-PUT, Teil-PUT, andere). */
  async function oeffnen(browser, B, rolle) {
    const context = await browser.newContext({ baseURL: B.basis, viewport: { width: 1024, height: 768 }, locale: "de-DE", timezoneId: "Europe/Berlin", reducedMotion: "reduce",
      serviceWorkers: "block", extraHTTPHeaders: { "x-forwarded-for": B.herkunft() } });
    contexte.push(context);
    await context.addInitScript(uhrVersetzen, versatzMs());
    const page = await context.newPage();
    page.setDefaultTimeout(20000);
    page.on("dialog", (d) => d.accept().catch(() => {}));
    const s = { context, page, voll: [], teile: [], schreib: [], monate: [], gets: [] };
    s.fehler = fehlerSammler(page, [["POST /api/einladung/stapel", 404]].map(([pfad, status]) => ({ pfad, status })));
    page.on("response", async (r) => {
      const u = new URL(r.url()); const m = r.request().method();
      if (!u.pathname.startsWith("/api/")) return;
      if (m === "GET" && u.pathname === "/api/bestand") s.gets.push(u.search);
      if (m === "GET" && u.pathname.startsWith("/api/bestand/monat/")) s.monate.push(`${u.pathname.slice(-7)}:${r.status()}`);
      if (m === "GET") return;
      if (u.pathname === "/api/bestand" && m === "PUT") s.voll.push({ status: r.status(), bytes: (r.request().postData() || "").length, body: s.mitKoerper ? r.request().postData() : undefined });
      else if (u.pathname === "/api/bestand/teile" && m === "POST") s.teile.push({ status: r.status(), code: await r.json().then((j) => j.code || null).catch(() => null),
        inhalt: (() => { try { const b = r.request().postDataJSON(); return `zellen ${(b.zellen || []).map((z) => `${z.feld}:${z.k}=${z.neu}`).join(",")} kern ${Object.keys(b.kern || {}).join(",")} eintraege ${Object.entries(b.eintraege || {}).map(([f, l]) => `${f} ${Array.isArray(l) ? l.length : 0}`).join(",")} anhaengen ${Object.entries(b.anhaengen || {}).map(([f, l]) => `${f} ${l.length}`).join(",")}`; } catch { return "?"; } })() });
      if (!/anmelden|abmelden/.test(u.pathname)) s.schreib.push(`${m} ${u.pathname} ${r.status()}`);
    });
    const t0 = Date.now();
    await anmeldenMitCode(page, B.codes[rolle]);
    s.anmeldeMs = Date.now() - t0;
    return s;
  }
  /** Was die Seite seit `von` (Anzahl der Schreibvorgänge davor) geschrieben hat, als eine Zeile für die Auswertung. */
  const weg_ = (s, von) => { const n = s.schreib.slice(von); return n.length ? [...new Set(n)].join(", ") : "nichts"; };

  /** Teil-PUT über die Schnittstelle (Zellen und Kernfelder), Basis aus dem frisch gelesenen Stand. */
  async function teilPut(B, token, { zellen = [] }) {
    const g = await B.api("/api/bestand", { token });
    expect(g.status).toBe(200);
    const m = g.d.bestand.mandanten[0];
    const z = zellen.map(({ feld, k, neu }) => ({ feld, k, alt: (m[feld] || {})[k] ?? null, neu }));
    const a = await B.api("/api/bestand/teile", { methode: "POST", token, rumpf: { format: 1, epoche: g.d.teile.epoche, durch: "E2E Großbetrieb", zellen: z } });
    expect(a.status, `Teil-PUT (${JSON.stringify(a.d).slice(0, 200)})`).toBe(200);
  }

  test("A0 Aufbau: Bestand direkt in der Ablage, größer als das Anfragelimit; Voll-PUT darüber wird mit 413 abgewiesen, der Stand bleibt", async () => {
    test.setTimeout(300000);
    H = await serverStarten({ personen: PERSONEN, monate: MONATE, port: GROSS_PORT, fenster: FENSTER });
    const t = await H.anmelden(H.codes.leitung);
    const t0 = Date.now();
    const g = await H.api("/api/bestand", { token: t });
    mess("Leitung: GET /api/bestand (Größe)", (g.bytes / 1e6).toFixed(1), "MB");
    mess("Leitung: GET /api/bestand", Date.now() - t0);
    expect(g.status).toBe(200);
    expect(g.bytes, "der Bestand der Leitung liegt über dem Anfragelimit (6 MB)").toBeGreaterThan(LIMIT);
    expect(g.d.teile && g.d.teile.format, "der Server bietet den Teilweg an").toBe(1);
    /* Voll-PUT mit dem ganzen Bestand: über dem Limit → 413, nichts geschrieben. */
    const rumpf = JSON.stringify({ bestand: g.d.bestand, etag: g.d.etag });
    expect(rumpf.length).toBeGreaterThan(LIMIT);
    const p = await H.api("/api/bestand", { methode: "PUT", token: t, rumpf }).catch((e) => ({ status: 0, d: {}, text: String(e && e.cause ? e.cause.message : e) }));
    mess("Voll-PUT über dem Limit (Status; 0 = Verbindungsende)", p.status, "");
    expect([413, 0], "Voll-PUT über dem Limit wird abgewiesen").toContain(p.status);
    if (p.status === 413) expect(p.d.fehler).toBe("Anfrage zu groß.");
    const g2 = await H.api("/api/bestand", { token: t });
    expect(g2.d.etag, "Stand unverändert").toBe(g.d.etag);
    /* Beschäftigte: nur die eigene Sicht (klein), Voll-PUT dieser Sicht bliebe unter dem Limit. */
    const tm = await H.anmelden(H.codes.ma);
    const gm = await H.api("/api/bestand", { token: tm });
    mess("Beschäftigte: GET /api/bestand (Größe)", (gm.bytes / 1e6).toFixed(2), "MB");
    expect(gm.bytes).toBeLessThan(LIMIT / 4);
  });

  test("A1 Anmelden aller Rollen im Browser: ohne Fehler, ohne Schreibvorgang, Beschäftigte sehen nur das Ihre", async ({ browser }) => {
    test.setTimeout(300000);
    for (const rolle of ["leitung", "planer", "subplaner", "ma", "betriebsrat"]) {
      const s = await oeffnen(browser, H, rolle);
      mess(`Anmelden ${rolle} (bis die Schale steht)`, s.anmeldeMs);
      await ohneQuerscrollen(s.page, `Start ${rolle}`);
      expect(s.fehler, `${rolle}: Konsole und Netz`).toEqual([]);
      expect(s.voll, `${rolle}: kein Voll-PUT beim Anmelden`).toEqual([]);
      await s.context.close();
    }
    /* Mandanten- und Rechtetrennung: Beschäftigte bekommen nur die eigene Person und eigene Zeiten. */
    const tm = await H.anmelden(H.codes.ma);
    const { m } = await H.betrieb(tm);
    const eigene = H.personJe.ma;
    expect(m.personen.some((p) => p.id === eigene)).toBe(true);
    /* Die Namen der Kolleginnen und Kollegen gehören zum Plan; ihre Personaldaten (Adresse, Urlaubskonto, Stundenkonto) nicht. */
    const fremdPerson = m.personen.find((p) => p.id !== eigene);
    mess("Beschäftigte: Felder einer fremden Person", Object.keys(fremdPerson).length, "");
    for (const f of ["email", "urlaubsanspruch", "stundenuebertrag"]) expect(fremdPerson[f], `fremde Person ohne ${f}`).toBeUndefined();
    for (const feld of ["erfassung", "einstempeln"]) expect(Object.keys(m[feld] || {}).every((k) => k.startsWith(eigene + "|")), `${feld}: nur eigene Schlüssel`).toBe(true);
    const fremd = await H.api(`/api/auskunft?person=${H.personJe.ma2}`, { token: tm });
    expect([403, 404], "Auskunft über eine andere Person: verweigert").toContain(fremd.status);
    const eigen = await H.api("/api/auskunft", { token: tm });
    expect(eigen.status, "eigene Auskunft").toBe(200);
  });

  test("A2 Plan ändern (Leitung, Tagesblatt „Raus“): wird gespeichert (Teil-PUT, kein Voll-PUT), nach dem Neuladen derselbe Stand", async ({ browser }) => {
    test.setTimeout(300000);
    const lt = await H.anmelden(H.codes.leitung);
    const vor = (await H.betrieb(lt)).m.abweichungen;
    const s = await oeffnen(browser, H, "leitung");
    const n0 = s.schreib.length;
    await geheZu(s.page, "Monatsplan");
    await s.page.locator('[role=gridcell][aria-label^="Tag · Mi, 25. November 2026"]').first().click();   // ein Tag nach dem Abnahmetag (kein Nachtrag nötig)
    const blatt = s.page.getByRole("dialog").first();
    await expect(blatt).toBeVisible();
    const raus0 = await blatt.getByRole("button", { name: "Raus" }).count();
    await blatt.getByRole("button", { name: "Raus" }).first().click();
    await blatt.getByRole("button", { name: "Fertig" }).click();
    const unterschiede = (nach) => [...new Set([...Object.keys(nach), ...Object.keys(vor)])].filter((k) => nach[k] !== vor[k]);
    await expect.poll(async () => unterschiede((await H.betrieb(lt)).m.abweichungen).length, { timeout: 30000, intervals: [1500] }).toBeGreaterThan(0);
    expect(s.teile.every((x) => x.status === 200), "alle Teil-PUT angenommen").toBe(true);
    expect(s.voll, "kein Voll-PUT").toEqual([]);
    wege.push(`Plan ändern (Tagesblatt Raus): ${weg_(s, n0)}`);
    const nach = (await H.betrieb(lt)).m.abweichungen;
    const geaendert = unterschiede(nach);
    /* Neuladen: dieselben Änderungen stehen im Stand der Seite (Server liefert sie, die Seite zeigt sie). */
    await s.page.reload({ waitUntil: "load" });
    await s.page.waitForSelector(".m-tabs, .kopfleiste, .tc-kopf", { timeout: 30000 });
    const t2 = await H.betrieb(lt);
    for (const k of geaendert) expect(t2.m.abweichungen[k], `Neuladen: ${k}`).toBe(nach[k]);
    await geheZu(s.page, "Monatsplan");
    await s.page.locator('[role=gridcell][aria-label^="Tag · Mi, 25. November 2026"]').first().click();
    await expect(s.page.getByRole("dialog").first().getByRole("button", { name: "Raus" }), "nach dem Neuladen zeigt die Seite die Änderung").toHaveCount(raus0 - 1);
    expect(s.fehler, "Konsole und Netz").toEqual([]);
    await s.context.close();
  });

  test("A3 Zeiterfassung: Beschäftigte stempelt ein und aus; Eintrag steht auf dem Server, Neuladen zeigt ihn", async ({ browser }) => {
    test.setTimeout(300000);
    const lt = await H.anmelden(H.codes.leitung);
    const pid = H.personJe.ma;
    /* Plan für heute: Frühdienst; der Vortag wird frei, damit die Ruhezeit (11 h) nach dem Zyklus-Dienst nicht sperrt. */
    await teilPut(H, lt, { zellen: [{ feld: "abweichungen", k: `${pid}|2026-11-13`, neu: "-" }] });
    await teilPut(H, lt, { zellen: [{ feld: "abweichungen", k: `${pid}|${TAG}`, neu: "F" }] });
    const s = await oeffnen(browser, H, "ma");
    const n0 = s.schreib.length;
    const ein = s.page.getByRole("button", { name: "Einstempeln", exact: true }).first();
    await expect(ein, "Stempeluhr (Frühdienst heute)").toBeVisible({ timeout: 30000 });
    await ein.click();
    const stempel = async () => ((await H.betrieb(lt)).m.einstempeln || {})[`${pid}|${TAG}`];
    await expect.poll(async () => { const x = await stempel(); return !!x && /^\d\d:\d\d$/.test(x.start) && !x.ende; }, { timeout: 30000, intervals: [1500] }).toBe(true);
    await s.page.getByLabel("Pause in Minuten").fill("30");
    await s.page.getByRole("button", { name: "Ausstempeln", exact: true }).first().click();
    await expect.poll(async () => !!((await stempel()) || {}).ende, { timeout: 30000, intervals: [1500] }).toBe(true);
    wege.push(`Einstempeln/Ausstempeln (Beschäftigte): ${weg_(s, n0)}`);
    expect(s.schreib.filter((x) => / 413$/.test(x)), "kein 413").toEqual([]);
    await s.page.reload({ waitUntil: "load" });
    await s.page.waitForSelector(".m-tabs, .kopfleiste, .tc-kopf", { timeout: 30000 });
    await expect(s.page.getByRole("button", { name: "Ausstempeln", exact: true }), "nach dem Neuladen ist ausgestempelt").toHaveCount(0);
    expect(s.fehler, "Konsole und Netz").toEqual([]);
    await s.context.close();
  });

  test("A4 Antrag stellen (Beschäftigte) und entscheiden (Leitung), Rückmeldung nach dem Neuladen", async ({ browser }) => {
    test.setTimeout(300000);
    const lt = await H.anmelden(H.codes.leitung);
    const pid = H.personJe.ma2;
    const b = await oeffnen(browser, H, "ma2");
    const nB = b.schreib.length;
    await geheZu(b.page, "Anliegen");
    await b.page.getByRole("button", { name: "Frei beantragen", exact: true }).first().click();
    const blatt = b.page.getByRole("dialog").first();
    await expect(blatt).toBeVisible();
    await blatt.getByLabel("Art").selectOption({ label: "Urlaub" });
    await blatt.getByLabel("Von").fill("2027-01-12");
    await blatt.getByLabel("Bis").fill("2027-01-14");
    await blatt.getByLabel("Anmerkung").fill("Großbetrieb-Test");
    await blatt.getByRole("button", { name: "Antrag stellen" }).click();
    const antrag = async () => ((await H.betrieb(lt)).m.anfragen || []).find((x) => x.typ === "abwesenheit" && x.personId === pid);
    await expect.poll(async () => (await antrag()) && (await antrag()).status, { timeout: 30000, intervals: [1500] }).toBe("offen");
    wege.push(`Antrag stellen (Beschäftigte): ${weg_(b, nB)}`);
    const l = await oeffnen(browser, H, "leitung");
    const nL = l.schreib.length;
    await geheZu(l.page, "Anträge");
    await l.page.getByLabel("Anmerkung an die Person (freiwillig)").first().fill("Genehmigt im Großbetrieb-Test.");
    await l.page.getByRole("button", { name: "Genehmigen" }).first().click();
    /* Die Entscheidung der Leitung legt im Bestand der Seite einen Protokolleintrag an (`protokoll`). Seit T-04 geht er als Anhang über den
       Teil-PUT (kein Voll-PUT, der über dem Limit 413 ergäbe). */
    await expect.poll(() => l.schreib.length, { timeout: 30000 }).toBeGreaterThan(nL);
    await expect.poll(async () => ((await antrag()) || {}).status, { timeout: 30000, intervals: [1000] }).toBe("genehmigt");
    wege.push(`Antrag entscheiden (Leitung): ${weg_(l, nL)}`);
    expect(l.voll, "Entscheidung ohne Voll-PUT (auch nicht mit 413)").toEqual([]);
    expect(l.teile.every((x) => x.status === 200), "alle Teil-PUT angenommen").toBe(true);
    expect(l.teile.some((x) => /anhaengen protokoll 1/.test(x.inhalt)), "Protokolleintrag als Anhang übertragen").toBe(true);
    const eintrag = async () => (((await H.betrieb(lt)).m.protokoll) || []).filter((x) => x.text === "Antrag entschieden");
    expect((await eintrag()).length, "Protokolleintrag auf dem Server").toBeGreaterThan(0);
    await b.page.reload({ waitUntil: "load" });
    await geheZu(b.page, "Anliegen");
    await expect(b.page.getByText("Genehmigt im Großbetrieb-Test.").first()).toBeVisible({ timeout: 20000 });
    /* Neuladen der Leitung: Antrag und Protokolleintrag stehen im Stand der Seite (derselbe Eintrag, keine Doppelung). */
    await l.page.reload({ waitUntil: "load" });
    await l.page.waitForSelector(".m-tabs, .kopfleiste, .tc-kopf", { timeout: 30000 });
    const nachNeuladen = await eintrag();
    expect(nachNeuladen.length, "Neuladen: genau ein Protokolleintrag zur Entscheidung").toBe(1);
    expect(new Set(nachNeuladen.map((x) => x.id)).size).toBe(nachNeuladen.length);
    expect([...l.schreib, ...b.schreib].filter((x) => / (4\d\d|5\d\d)$/.test(x) && !/ 413$/.test(x)), "keine anderen Fehlerantworten").toEqual([]);
    expect(b.fehler, "Konsole und Netz (Beschäftigte)").toEqual([]);
    await b.context.close(); await l.context.close();
  });

  test("A4b Zwei Sitzungen hängen gleichzeitig Protokolleinträge an (alter Stand, Teil-PUT über dem Limit): beide bleiben, nichts geht verloren", async () => {
    test.setTimeout(300000);
    const t1 = await H.anmelden(H.codes.leitung), t2 = await H.anmelden(H.codes.leitung);   // zwei Sitzungen derselben Leitung
    const g1 = await H.api("/api/bestand", { token: t1 }), g2 = await H.api("/api/bestand", { token: t2 });
    expect(g1.d.teile.anhaengen, "Fähigkeit angeboten (Leitung)").toEqual(["protokoll"]);
    expect(g2.d.teile.anhaengen, "Fähigkeit angeboten (zweite Sitzung)").toEqual(["protokoll"]);
    const vorher = (g1.d.bestand.mandanten[0].protokoll || []).length;
    const eintrag = (id, text) => ({ id, zeit: "14.11.2026, 10:00:00", text });
    const senden = (t, g, ...liste) => H.api("/api/bestand/teile", { methode: "POST", token: t, rumpf: { format: 1, epoche: g.d.teile.epoche, durch: "E2E Großbetrieb", anhaengen: { protokoll: liste } } });
    const [a, b] = await Promise.all([senden(t1, g1, eintrag("l_e2e_a1", "Sitzung eins")), senden(t2, g2, eintrag("l_e2e_b1", "Sitzung zwei"))]);
    expect([a.status, b.status], `beide angenommen (${a.text}${b.text})`).toEqual([200, 200]);
    /* Dritter Schritt auf dem ganz alten Stand von Sitzung eins, dazu die Wiederholung des ersten Eintrags (ignoriert). */
    const c = await senden(t1, g1, eintrag("l_e2e_a2", "Sitzung eins, noch einer"), eintrag("l_e2e_a1", "Sitzung eins"));
    expect(c.status).toBe(200);
    const { m } = await H.betrieb(t1);
    const ids = (m.protokoll || []).map((x) => x.id);
    expect(ids.filter((i) => i.startsWith("l_e2e_")).sort()).toEqual(["l_e2e_a1", "l_e2e_a2", "l_e2e_b1"]);
    expect(ids.length, "nichts sonst verändert, genau drei neu").toBe(vorher + 3);
    expect(ids.slice(0, 1)).toEqual(["l_e2e_a2"]);
    /* Beschäftigte (auch mit Planungsrecht: Rolle „mitarbeiter“) bekommen die Fähigkeit nicht, der Server nimmt den Anhang von ihnen nicht an. */
    const tm = await H.anmelden(H.codes.planer);
    const gm = await H.api("/api/bestand", { token: tm });
    expect(gm.d.teile.anhaengen).toBeUndefined();
    const am = await senden(tm, gm, eintrag("l_e2e_m001", "Beschäftigte"));
    expect(am.status).toBe(422);
    /* Das ganze Feld bleibt Nur-Server. */
    const ers = await H.api("/api/bestand/teile", { methode: "POST", token: t1, rumpf: { format: 1, epoche: g1.d.teile.epoche, kern: { protokoll: { basis: "0".repeat(32), wert: [] } } } });
    expect(ers.status).toBe(422);
    expect((await H.betrieb(t1)).m.protokoll.length, "weder Ersetzen noch der Anhang der Beschäftigten hat etwas verändert").toBe(vorher + 3);
  });

  test("A5 Personal ändern (bestehende Person bearbeiten) und Einstellung speichern; Neuladen konsistent", async ({ browser }) => {
    test.setTimeout(300000);
    const lt = await H.anmelden(H.codes.leitung);
    const s = await oeffnen(browser, H, "leitung");
    const n0 = s.schreib.length;
    await geheZu(s.page, "Personal");
    await s.page.getByRole("button", { name: "Nachname7, Vorname7" }).first().click();
    const akte = s.page.getByRole("dialog", { name: "Vorname7 Nachname7" });
    await expect(akte).toBeVisible();
    await akte.getByLabel("Wochenstunden", { exact: true }).fill("31");
    const person = async (id) => ((await H.betrieb(lt)).m.personen || []).find((p) => p.id === id);
    await expect.poll(async () => ((await person("p7")) || {}).wochenstunden, { timeout: 30000, intervals: [1500] }).toBe(31);
    await s.page.keyboard.press("Escape");
    wege.push(`Personal ändern (Leitung, Wochenstunden): ${weg_(s, n0)}`);
    /* Einstellung (Anzeigedichte der eigenen Person) */
    const n1 = s.schreib.length;
    await geheZu(s.page, "Einstellungen");
    const nicht = s.page.getByRole("tab", { name: /^(Kompakt|Komfortabel)$/, selected: false }).first();
    const wert = String(await nicht.textContent()).trim().toLowerCase();
    await nicht.click();
    const dichte = async () => ((await person("p1")) || {}).dichte;
    await expect.poll(dichte, { timeout: 30000, intervals: [1500] }).toBe(wert);
    wege.push(`Einstellung speichern (Dichte, Leitung): ${weg_(s, n1)}`);
    expect(s.voll, "Personal und Einstellung ohne Voll-PUT").toEqual([]);
    expect(s.schreib.filter((x) => / 413$/.test(x))).toEqual([]);
    /* Neuladen: Seite und Server stimmen überein */
    await s.page.reload({ waitUntil: "load" });
    await geheZu(s.page, "Einstellungen");
    await expect(s.page.getByRole("tab", { name: wert === "kompakt" ? "Kompakt" : "Komfortabel", selected: true })).toHaveCount(1);
    await geheZu(s.page, "Personal");
    await s.page.getByRole("button", { name: "Nachname7, Vorname7" }).first().click();
    await expect(s.page.getByRole("dialog", { name: "Vorname7 Nachname7" }).getByLabel("Wochenstunden", { exact: true })).toHaveValue("31");
    expect(s.fehler, "Konsole und Netz").toEqual([]);
    await s.context.close();
  });

  test("A5b Person anlegen (Leitung): über dem Limit gespeichert (Teil-PUT mit angehängtem Protokolleintrag), Neuladen konsistent", async ({ browser }) => {
    test.setTimeout(300000);
    const lt = await H.anmelden(H.codes.leitung);
    const s = await oeffnen(browser, H, "leitung");
    const n0 = s.schreib.length;
    await geheZu(s.page, "Personal");
    await s.page.getByRole("button", { name: "Person hinzufügen" }).first().click();
    const neu = s.page.getByRole("dialog", { name: "Person hinzufügen" });
    await neu.getByLabel("Vorname").fill("Nora");
    await neu.getByLabel("Nachname").fill("Grossbetrieb");
    await neu.getByLabel("Eintritt").fill("2026-11-01");
    await neu.getByRole("button", { name: "Hinzufügen" }).click();
    const angelegt = async () => ((await H.betrieb(lt)).m.personen || []).filter((p) => p.nachname === "Grossbetrieb").length;
    await expect.poll(angelegt, { timeout: 30000, intervals: [1000] }).toBe(1);
    wege.push(`Person anlegen (Leitung): ${weg_(s, n0)}`);
    expect(s.voll, "ohne Voll-PUT (auch nicht mit 413)").toEqual([]);
    expect(s.teile.every((x) => x.status === 200), "alle Teil-PUT angenommen").toBe(true);
    expect(s.teile.some((x) => /anhaengen protokoll 1/.test(x.inhalt)), "Protokolleintrag als Anhang übertragen").toBe(true);
    const eintraege = async () => (((await H.betrieb(lt)).m.protokoll) || []).filter((x) => /Grossbetrieb/.test(x.text));
    expect((await eintraege()).length, "Protokolleintrag auf dem Server").toBe(1);
    await s.page.reload({ waitUntil: "load" });
    await s.page.waitForSelector(".m-tabs, .kopfleiste, .tc-kopf", { timeout: 30000 });
    expect(await angelegt(), "Neuladen: genau eine neue Person").toBe(1);
    expect((await eintraege()).length, "Neuladen: genau ein Protokolleintrag").toBe(1);
    expect(s.schreib.filter((x) => / (4\d\d|5\d\d)$/.test(x) && !/einladung\/stapel 404$/.test(x)), "keine Fehlerantworten (der Stapelweg der Einladungen ist hier nicht eingehängt)").toEqual([]);
    await s.context.close();
  });

  test("A6 Grenzbetrieb über der 1-MB-Grenze: eintraege.personen speichert im Teil-PUT (T-05); echter Voll-PUT-Rückfall wird sauber abgefangen", async ({ browser }) => {
    test.setTimeout(480000);
    R = await serverStarten({ personen: PERSONEN_RAND, monate: MONATE_RAND, port: GROSS_PORT + 1, fenster: FENSTER });
    const lt = await R.anmelden(R.codes.leitung);
    const g = await R.api("/api/bestand", { token: lt });
    mess("Grenzbetrieb: GET /api/bestand (Größe)", (g.bytes / 1e6).toFixed(1), "MB");
    expect(g.bytes, "Grenzbetrieb über dem Anfragelimit").toBeGreaterThan(LIMIT);
    const personenBytes = JSON.stringify(g.d.bestand.mandanten[0].personen).length;
    mess("Grenzbetrieb: Feld personen", (personenBytes / 1e6).toFixed(2), "MB");
    expect(g.d.teile && g.d.teile.eintraege, "Server bietet eintraege.personen an (T-05)").toContain("personen");
    const gross = personenBytes > 1024 * 1024;   // Feld über der Kernfeldgrenze eines Teil-PUT (src/app/teilkonflikt.js GRENZEN.kernfeldBytes)
    mess("Grenzbetrieb: Feld personen über der 1-MB-Kernfeldgrenze", gross ? "ja" : "nein", "");
    expect(gross, "Grenzbetrieb liegt für T-05 über der 1-MB-Kernfeldgrenze").toBe(true);

    /* 1) T-05-Erfolgsweg: Plan ändern und eigene Einstellung (in personen) speichern ohne Voll-PUT über POST /api/bestand/teile. */
    const s = await oeffnen(browser, R, "leitung");
    const n0 = s.schreib.length;
    await geheZu(s.page, "Monatsplan");
    await s.page.locator('[role=gridcell][aria-label^="Tag · Mi, 25. November 2026"]').first().click();
    const blatt = s.page.getByRole("dialog").first();
    await blatt.getByRole("button", { name: "Raus" }).first().click();
    await blatt.getByRole("button", { name: "Fertig" }).click();
    await expect.poll(() => s.teile.length, { timeout: 40000, message: "Planänderung speichert über Teil-PUT" }).toBeGreaterThan(0);
    wege.push(`Grenzbetrieb, Plan ändern: ${weg_(s, n0)}`);

    const n1 = s.schreib.length;
    await geheZu(s.page, "Einstellungen");
    const nicht = s.page.getByRole("tab", { name: /^(Kompakt|Komfortabel)$/, selected: false }).first();
    const wert = String(await nicht.textContent()).trim().toLowerCase();
    await nicht.click();
    const dichte = async () => (((await R.betrieb(lt)).m.personen || []).find((p) => p.id === "p1") || {}).dichte;
    await expect.poll(dichte, { timeout: 30000, intervals: [1500] }).toBe(wert);
    wege.push(`Grenzbetrieb, Einstellung ändern: ${weg_(s, n1)}`);
    expect(s.voll, "kein Voll-PUT dank eintraege.personen (T-05)").toEqual([]);
    expect(s.teile.every((x) => x.status === 200), "alle Teil-PUT angenommen").toBe(true);
    expect(s.teile.some((x) => /eintraege personen [1-9]/.test(x.inhalt)), "personen-Änderung als Eintrag übertragen").toBe(true);
    await s.page.reload({ waitUntil: "load" });
    await geheZu(s.page, "Einstellungen");
    await expect(s.page.getByRole("tab", { name: wert === "kompakt" ? "Kompakt" : "Komfortabel", selected: true })).toHaveCount(1);
    expect(s.fehler, "Konsole und Netz (T-05)").toEqual([]);
    await s.context.close();

    /* 2) Echter Voll-PUT-Rückfall über dem 6-MB-Limit (ohne eintraege.personen in der Server-Fähigkeitsliste simuliert, echte
          PUT-Anfrage an den Server): wird mit 413 abgewiesen, verständliche Meldung und Dateisicherung bleiben erhalten. */
    const vorFallback = await R.api("/api/bestand", { token: lt });
    const ctx2 = await browser.newContext({ baseURL: R.basis, viewport: { width: 1024, height: 768 }, locale: "de-DE", timezoneId: "Europe/Berlin", reducedMotion: "reduce",
      serviceWorkers: "block", extraHTTPHeaders: { "x-forwarded-for": R.herkunft() } });
    contexte.push(ctx2);
    await ctx2.addInitScript(uhrVersetzen, versatzMs());
    const page2 = await ctx2.newPage();
    page2.setDefaultTimeout(20000);
    page2.on("dialog", (d) => d.accept().catch(() => {}));
    const s2 = { context: ctx2, page: page2, voll: [], teile: [], schreib: [] };
    await page2.route("**/api/bestand*", async (route) => {
      if (route.request().method() !== "GET") return route.continue();
      const resp = await route.fetch();
      const json = await resp.json().catch(() => null);
      if (json && json.teile && Array.isArray(json.teile.eintraege)) {
        json.teile.eintraege = json.teile.eintraege.filter((f) => f !== "personen");
        return route.fulfill({ response: resp, body: JSON.stringify(json) });
      }
      return route.fulfill({ response: resp });
    });
    page2.on("response", async (r) => {
      const u = new URL(r.url()); const m = r.request().method();
      if (u.pathname === "/api/bestand" && m === "PUT") s2.voll.push({ status: r.status(), bytes: (r.request().postData() || "").length });
      else if (u.pathname === "/api/bestand/teile" && m === "POST") s2.teile.push({ status: r.status() });
      if (u.pathname.startsWith("/api/") && m !== "GET" && !/anmelden|abmelden/.test(u.pathname)) s2.schreib.push(`${m} ${u.pathname} ${r.status()}`);
    });
    await anmeldenMitCode(page2, R.codes.leitung);
    const n2 = s2.schreib.length;
    await geheZu(page2, "Einstellungen");
    const nicht2 = page2.getByRole("tab", { name: /^(Kompakt|Komfortabel)$/, selected: false }).first();
    const wert2 = String(await nicht2.textContent()).trim();
    await nicht2.click();
    await expect.poll(() => s2.voll.length, { timeout: 40000, message: "echter Rückfall auf Voll-PUT" }).toBeGreaterThan(0);
    await page2.waitForTimeout(2000);
    wege.push(`Grenzbetrieb (Rückfall ohne eintraege.personen): ${weg_(s2, n2)}`);
    expect(s2.voll.every((v) => v.status === 413), "über dem Limit: 413 (nichts angenommen)").toBe(true);
    await expect(page2.getByText("Der Bestand ist zu groß geworden").first(), "verständliche Meldung statt stillem Verlust").toBeVisible({ timeout: 20000 });
    await expect(page2.getByRole("button", { name: "Als Datei sichern" }).first(), "Ausweg: Arbeit als Datei sichern").toBeVisible();
    const [datei] = await Promise.all([page2.waitForEvent("download", { timeout: 60000 }), page2.getByRole("button", { name: "Als Datei sichern" }).first().click()]);
    expect(datei.suggestedFilename(), "die Sicherung ist eine Datei").toMatch(/\.(json|csv|zip)$/i);
    await expect(page2.getByRole("tab", { name: wert2, selected: true }), "die Eingabe bleibt in der Oberfläche stehen").toHaveCount(1);
    const nach = await R.api("/api/bestand", { token: lt });
    expect(nach.d.etag, "Server unverändert (nichts halb geschrieben)").toBe(vorFallback.d.etag);
    expect(s2.teile.filter((x) => x.status !== 200), "kein abgewiesener Teil-PUT").toEqual([]);
    await ctx2.close();
  });

  /* ------------------------------------------------------------------------------------------------------------------ Lesefenster */
  test("F0 Lesefenster: ohne den Schalter gibt es weder Fenster noch /monat (Gegenprobe)", async () => {
    test.skip(FENSTER, "Gegenprobe nur ohne Fensterschalter");
    const t = await H.anmelden(H.codes.leitung);
    const a = await H.api("/api/bestand?von=2026-11&bis=2026-11", { token: t });
    expect(a.d.fenster, "kein Fenster ohne Schalter").toBeUndefined();
    expect(a.bytes, "volle Antwort").toBeGreaterThan(LIMIT);
    const m = await H.api("/api/bestand/monat/2026-10", { token: t });
    expect(m.status, "ohne Schalter gibt es den Monatsabruf nicht").toBe(404);
  });

  test("F1 Lesefenster (Schalter an): Ladegrößen, Vormonate nachladen, Rechte und Mandantentrennung unverändert", async () => {
    test.skip(!FENSTER, "nur mit CENTRIC_BESTAND_FENSTER=true");
    test.setTimeout(300000);
    const t = await H.anmelden(H.codes.leitung);
    const tm = await H.anmelden(H.codes.ma);
    const voll = await H.api("/api/bestand", { token: t });
    for (const [name, q] of [["Fenster 2026-10..2027-01", "von=2026-10&bis=2027-01"], ["Fenster 2026-11", "von=2026-11&bis=2026-11"]]) {
      const t0 = Date.now();
      const a = await H.api(`/api/bestand?${q}`, { token: t });
      mess(`Leitung ${name} (Größe)`, (a.bytes / 1e6).toFixed(2), "MB");
      mess(`Leitung ${name}`, Date.now() - t0);
      expect(a.status).toBe(200);
      expect(a.d.fenster, "Antwort mit Fensterangabe").toBeTruthy();
      expect(a.bytes, "kleiner als die volle Sicht").toBeLessThan(voll.bytes * 0.9);
    }
    /* Vormonate über /monat: je ein Monat, eigene Version; die Summe der Monate deckt die Zeiterfassung ab */
    let summe = 0;
    for (const mo of ["2026-08", "2026-09", "2026-10", "2026-11"]) {
      const t0 = Date.now();
      const a = await H.api(`/api/bestand/monat/${mo}`, { token: t });
      mess(`Leitung /monat/${mo} (Größe)`, (a.bytes / 1e6).toFixed(2), "MB");
      mess(`Leitung /monat/${mo}`, Date.now() - t0);
      expect(a.status, `Monat ${mo}`).toBe(200);
      summe += a.bytes;
    }
    expect(summe, "die vier Monate liefern zusammen die Zeiterfassung (weit mehr als ein Monat)").toBeGreaterThan(LIMIT / 2);
    /* Beschäftigte: dieselben Wege, aber nur das Ihre */
    const eigene = H.personJe.ma;
    const vollMa = await H.betrieb(tm);
    for (const mo of ["2026-09", "2026-10"]) {
      const a = await H.api(`/api/bestand/monat/${mo}`, { token: tm });
      mess(`Beschäftigte /monat/${mo} (Größe)`, (a.bytes / 1e6).toFixed(3), "MB");
      expect([200, 403, 404]).toContain(a.status);
      if (a.status === 200) {
        /* Der Plan (abweichungen) gehört allen sichtbar; Zeiterfassung und Stempel nur der eigenen Person. Das Fenster zeigt nie mehr als die volle Sicht. */
        const schluessel = (x, feld, aus = []) => { if (x && typeof x === "object") for (const [k, v] of Object.entries(x)) { if (k === feld && v && typeof v === "object") aus.push(...Object.keys(v)); else schluessel(v, feld, aus); } return aus; };
        for (const feld of ["erfassung", "einstempeln"]) expect(schluessel(a.d, feld).every((k) => k.startsWith(eigene + "|")), `/monat/${mo}: ${feld} nur eigene Schlüssel`).toBe(true);
        const erlaubt = new Set(Object.keys(vollMa.m.abweichungen || {}));
        expect(schluessel(a.d, "abweichungen").every((k) => erlaubt.has(k)), `/monat/${mo}: Plan nicht über die volle Sicht hinaus`).toBe(true);
      }
    }
    const fw = await H.api("/api/bestand?von=2026-10&bis=2026-11", { token: tm });
    expect(fw.bytes, "Beschäftigte: Fenster bleibt klein").toBeLessThan(LIMIT / 4);
    expect((await H.api("/api/bestand/monat/2026-10", {})).status, "ohne Anmeldung verweigert").toBe(401);
    expect((await H.api("/api/auskunft", { token: tm })).status, "Auskunft (eigene)").toBe(200);
    const aus = await H.api(`/api/auskunft?person=${H.personJe.ma2}`, { token: t });
    mess("Auskunft Leitung für eine Person", aus.status, "");
    expect(aus.status).toBe(200);
  });

  test("F2 Lesefenster (Schalter an): Ansichten im Browser (Monatsplan zurück in Vormonate = Nachladen über ein weiteres Fenster, Jahresansicht, Zeitachse, Prüfung, Abrechnungsdaten)", async ({ browser }) => {
    test.skip(!FENSTER, "nur mit CENTRIC_BESTAND_FENSTER=true");
    test.setTimeout(480000);
    const s = await oeffnen(browser, H, "leitung");
    await s.page.reload({ waitUntil: "load" });
    await s.page.waitForSelector(".m-tabs, .kopfleiste, .tc-kopf", { timeout: 30000 });
    mess("Neuladen Leitung: GET /api/bestand-Abrufe", s.gets.length, "");
    expect(s.gets.some((q) => q.includes("von=")), `die Seite lädt über das Fenster (${s.gets.join(" ")})`).toBe(true);
    for (const name of ["Zeitachse", "Jahresansicht", "Personal", "Prüfung", "Abrechnungsdaten"]) {
      const t0 = Date.now();
      await geheZu(s.page, name);
      await expect(s.page.locator("main").first()).not.toBeEmpty();
      mess(`Ansicht ${name}`, Date.now() - t0);
      await ohneQuerscrollen(s.page, name);
    }
    await geheZu(s.page, "Monatsplan");
    const zeitraum = s.page.getByRole("group", { name: "Zeitraum wechseln" }).first();
    for (let i = 0; i < 3; i++) await zeitraum.getByRole("button", { name: "Zurück", exact: true }).click();
    await expect(s.page.getByText("August 2026", { exact: true }).first()).toBeVisible({ timeout: 20000 });
    await expect(s.page.locator("[role=gridcell]").first()).toBeVisible();
    /* Ältere Monate lädt die Seite beim Zurückblättern über ein weiteres Fenster nach (GET /api/bestand?von=…&bis=…); /monat/<JJJJ-MM> bietet der
       Server zusätzlich an (F1), die Oberfläche ruft ihn nicht. */
    await expect.poll(() => s.gets.filter((q) => q.includes("von=2026-08")).length, { timeout: 20000, message: "Vormonate werden nachgeladen" }).toBeGreaterThan(0);
    mess("Beim Zurückblättern nachgeladene Fenster", s.gets.filter((q) => q.includes("von=2026-08")).join(" "), "");
    await expect(s.page.getByText("Zeitraum wird geladen", { exact: false })).toHaveCount(0);
    expect(s.fehler, "Konsole und Netz").toEqual([]);
    /* Beschäftigte: Plan und Anliegen über das Fenster, nur Eigenes */
    const b = await oeffnen(browser, H, "ma");
    await b.page.reload({ waitUntil: "load" });
    await b.page.waitForSelector(".m-tabs, .kopfleiste, .tc-kopf", { timeout: 30000 });
    await geheZu(b.page, "Mein Plan");
    await expect(b.page.locator("main").first()).not.toBeEmpty();
    expect(b.fehler, "Konsole und Netz (Beschäftigte)").toEqual([]);
    await s.context.close(); await b.context.close();
  });

  test("Z Auswertung: kein Schreibvorgang der Oberfläche ging mit 413 aus (Voll-PUT nur in den ausgewiesenen Rückfallfällen)", async () => {
    console.log(`WEGE-ZUSAMMENFASSUNG [${MODUS}]\n${wege.map((w) => `  ${w}`).join("\n")}`);
    expect(wege.length).toBeGreaterThan(5);
    /* Nur der explizit simulierte Voll-PUT-Rückfall (ohne eintraege.personen) darf 413 erzeugen; T-04 und T-05 speichern im Teilweg. */
    for (const w of wege.filter((x) => !/^Grenzbetrieb \(Rückfall/.test(x))) expect(w, "kein 413 bei den übrigen Aktionen").not.toMatch(/ 413\b/);
  });
});
