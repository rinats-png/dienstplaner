/* ==========================================================================
   BEREITSTELLUNGSSKRIPT — zweimal laufen lassen, einmal anlegen

   werkzeug/zugaenge-anlegen.sh ist einmal zweimal gelaufen. Danach stand
   jeder Demobetrieb doppelt auf der Startseite, es gab zwei Betreibercodes
   und zwei Testbetriebe, und die Codes des ersten Laufs waren überschrieben.

   Geprüft wird gegen den echten Server (server.mjs) mit Wegwerfablage:
   Das Skript läuft zweimal hintereinander. Danach muss es genau einen
   Betreiber, drei Demozugänge und einen Testbetrieb geben — und die
   Ausgabedatei des ersten Laufs unverändert.

   Braucht bash, curl und jq — wie das Skript selbst.
   ========================================================================== */

import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { execFile } from "node:child_process";
import { serverStarten } from "./hilfen/port.mjs";
import { mkdtemp, mkdir, rm, readFile, writeFile, stat } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { promisify } from "node:util";
/* WP-32d: Betreibercodes brauchen in production einen zweiten Faktor; der Vorlauf richtet ihn über die API ein. */
import "../werkzeug/betreiber-faktor-vorlauf.mjs";

const ausfuehren = promisify(execFile);
const WURZEL = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const SKRIPT = path.join(WURZEL, "werkzeug", "zugaenge-anlegen.sh");
/* Port und Basis stehen erst nach dem Start fest (hilfen/port.mjs). */
let PORT, B;
const ADMIN = "probe-geheim";
const RAUM = "demo-schau";
let kind, statik, daten, arbeit, ausgabe = () => "";

/** Das Skript einmal laufen lassen; gibt Ausgabe, Fehlerausgabe und Status zurück. */
async function lauf(nr) {
  /* Die Bremse für /einrichten (5 Versuche je 10 Minuten und Adresse) zählt jeden Aufruf. Vier Läufe in einer Sekunde
     von einer Adresse überschreiten sie zwangsläufig; geprüft wird das Skript, nicht die Bremse (die hat eigene Tests).
     Nur die Zähler des Testservers werden geleert, keine Daten. */
  await rm(path.join(daten, "centric-takt"), { recursive: true, force: true });
  const datei = path.join(arbeit, `zugaenge-${nr}.txt`);
  try {
    const { stdout, stderr } = await ausfuehren("bash", [SKRIPT], {
      cwd: arbeit,
      env: { ...process.env, SITE: B, CENTRIC_ADMIN: ADMIN, RAUM, AUSGABE: datei, CENTRIC_EINWILLIGUNG_STAND: "R3-test", ...nachweisEnv() },
    });
    return { status: 0, stdout, stderr, datei };
  } catch (e) {
    return { status: e.code ?? 1, stdout: e.stdout || "", stderr: e.stderr || "", datei };
  }
}

/* WP-32d: In production verlangt /einrichten für den Verwalterschlüssel den zweiten Faktor. Der Vorlauf richtet ihn bei
   der ersten Anfrage ein; das Skript bekommt den Nachweis (CENTRIC_ZWEIFAKTOR_NACHWEIS). */
const nachweisEnv = () => { const n = globalThis.__verwalterNachweis && globalThis.__verwalterNachweis(ADMIN); return n ? { CENTRIC_ZWEIFAKTOR_NACHWEIS: n } : {}; };
const uebersicht = async () => (await fetch(`${B}/einrichten/uebersicht?bestand=${RAUM}`,
  { headers: { authorization: `Bearer ${ADMIN}` } })).json();
const demos = async () => ((await (await fetch(`${B}/api/demos`)).json()).demos || []);

beforeAll(async () => {
  statik = await mkdtemp(path.join(tmpdir(), "centric-statik-"));
  daten = await mkdtemp(path.join(tmpdir(), "centric-daten-"));
  arbeit = await mkdtemp(path.join(tmpdir(), "centric-skript-"));
  await mkdir(path.join(statik, "assets"));
  await writeFile(path.join(statik, "index.html"), "<!doctype html><title>CENTRIC Probe</title>");

  const st = await serverStarten({ cwd: WURZEL,
    env: { CENTRIC_STATIK: statik, CENTRIC_DATEN: daten,
      CENTRIC_ABLAGE: "dateien", CENTRIC_ADMIN: ADMIN, CENTRIC_PFEFFER: "probe-pfeffer",
      /* Das Skript legt den leeren Testbetrieb über /starten an; der
         Selbststart ist ab Werk aus. */
      CENTRIC_SELBSTSTART: "true", CENTRIC_DEMO: "true", NODE_ENV: "production",
      /* SELBSTSTART-1: Im Code ist die öffentliche Anlage zu. Dieser lokale Kindserver (das Skript liegt nicht im Bild) öffnet sie
         über den Vorlauf der Prüfungen, der nur mit VITEST=true wirkt; das Skript schickt die Zustimmung (CENTRIC_EINWILLIGUNG_STAND). */
      VITEST: "true", NODE_OPTIONS: `--import ${pathToFileURL(path.join(WURZEL, "pruefungen", "hilfen", "anlage-offen.mjs")).href}` } });
  ({ kind, port: PORT, basis: B } = st);
  ausgabe = st.log;
  await uebersicht();                 // richtet den zweiten Faktor des Verwalterschlüssels ein (Vorlauf)
}, 60000);

afterAll(async () => {
  if (kind && kind.exitCode === null) kind.kill("SIGKILL");
  await rm(statik, { recursive: true, force: true });
  await rm(daten, { recursive: true, force: true });
  await rm(arbeit, { recursive: true, force: true });
});

/* Seit Oktober 2026 entstehen Codes nur für einen eingerichteten Raum. Den
   Demobestand legt der Betreiber an („Demo-Bestand anlegen" in der
   Oberfläche, /api/bestand-anlegen mit Vorlage demo). Der erste Lauf legt
   deshalb nur Betreiber und Testbetrieb an und meldet die Demo als
   ausstehend; danach richtet der Test den Raum so ein, wie es die
   Oberfläche täte, und der zweite Lauf legt die drei Demozugänge an. */
const demoInhalt = () => ({ version: 9, stand: 1, mandanten: [
  { id: "m-nordwacht", name: "Nordwacht Sicherheitsdienste GmbH", personen: [] },
  { id: "m-lindenhof", name: "Seniorenzentrum Lindenhof", personen: [] },
  { id: "m-steinbach", name: "Steinbach Fertigung GmbH", personen: [] }] });

describe("Bereitstellungsskript", () => {
  let erster, zweiter, ersteDatei, zweiteDatei, betreiberCode;

  it("legt beim ersten Lauf Betreiber und Testbetrieb an, die Demo steht aus", async () => {
    erster = await lauf(1);
    expect(erster.status, erster.stderr).toBe(0);
    expect(erster.stdout).toContain("2 angelegt, 0 übersprungen");
    expect(erster.stdout).toContain("noch nicht eingerichtet");
    ersteDatei = await readFile(erster.datei, "utf8");
    expect(ersteDatei).toContain("BETREIBERKONSOLE");
    expect(ersteDatei).toContain("DEMO — ausstehend");
    expect(ersteDatei).toMatch(/Code:\s+[A-Z0-9]{4}-[A-Z0-9]{4}-[A-Z0-9]{4}/);
    expect(ersteDatei).toContain("Ergebnis: 2 angelegt, 0 übersprungen.");
    /* Nur der Eigentümer darf die Codes lesen. */
    expect(((await stat(erster.datei)).mode & 0o777).toString(8)).toBe("600");
    const ue = await uebersicht();
    expect(ue.zugaenge.filter((z) => z.rolle === "betreiber" && !z.gesperrt)).toHaveLength(1);
    expect(ue.zugaenge.filter((z) => z.demo)).toHaveLength(0);
    expect(ue.selbststarts).toHaveLength(1);
    expect(ue.selbststarts[0].name).toBe("Eigener Testbetrieb");
    expect(await demos()).toHaveLength(0);
  }, 30000);

  it("der Betreiber richtet den Demoraum ein — mit genau der Demo-Gestalt", async () => {
    betreiberCode = ersteDatei.match(/BETREIBERKONSOLE\n\s+Code:\s+(\S+)/)[1];
    const anm = await (await fetch(`${B}/api/anmelden`, { method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ zugangscode: betreiberCode }) })).json();
    expect(anm.token, JSON.stringify(anm)).toBeTruthy();
    const anlegen = (inhalt) => fetch(`${B}/api/bestand-anlegen`, { method: "POST",
      headers: { "content-type": "application/json", authorization: `Bearer ${anm.token}` },
      body: JSON.stringify({ inhalt, vorlage: "demo" }) });
    const falsch = demoInhalt();
    falsch.mandanten.reverse();
    expect((await anlegen(falsch)).status).toBe(422);
    expect((await anlegen(demoInhalt())).status).toBe(200);
  }, 30000);

  it("legt beim zweiten Lauf die drei Demozugänge an, gebunden an ihre Betriebe", async () => {
    zweiter = await lauf(2);
    expect(zweiter.status, zweiter.stderr).toBe(0);
    expect(zweiter.stdout).toContain("3 angelegt, 2 übersprungen");
    zweiteDatei = await readFile(zweiter.datei, "utf8");
    const ue = await uebersicht();
    const demo = ue.zugaenge.filter((z) => z.demo && !z.gesperrt)
      .sort((a, b) => a.betrieb - b.betrieb).map((z) => [z.betrieb, z.mandantId]);
    expect(demo).toEqual([[0, "m-nordwacht"], [1, "m-lindenhof"], [2, "m-steinbach"]]);
    expect(await demos()).toHaveLength(3);
  }, 30000);

  it("legt beim dritten Lauf nichts mehr an", async () => {
    const dritter = await lauf(3);
    expect(dritter.status, dritter.stderr).toBe(0);
    expect(dritter.stdout).toContain("0 angelegt, 5 übersprungen");
    const dritteDatei = await readFile(dritter.datei, "utf8");
    expect(dritteDatei).toContain("bereits vorhanden");
    expect(dritteDatei).not.toMatch(/Code:\s+[A-Z0-9]{4}-[A-Z0-9]{4}-[A-Z0-9]{4}/);
    /* Der Kern: genau 1 · 3 · 1 — nicht 2 · 6 · 2. */
    const ue = await uebersicht();
    expect(ue.zugaenge.filter((z) => z.rolle === "betreiber" && !z.gesperrt)).toHaveLength(1);
    expect(ue.zugaenge.filter((z) => z.demo && !z.gesperrt)).toHaveLength(3);
    expect(ue.zugaenge).toHaveLength(4);
    expect(ue.selbststarts).toHaveLength(1);
    const liste = await demos();
    expect(liste).toHaveLength(3);
    expect(new Set(liste.map((d) => d.betrieb)).size).toBe(3);
  }, 30000);

  it("ohne Zustimmungsangabe bricht der Testbetrieb mit klarer Meldung ab (SELBSTSTART-1), nichts entsteht", async () => {
    const vorher = (await uebersicht()).selbststarts.length;
    const r = await ausfuehren("bash", [SKRIPT], { cwd: arbeit,
      env: { ...process.env, SITE: B, CENTRIC_ADMIN: ADMIN, RAUM, TESTBETRIEB: "Ohne Zustimmung", CENTRIC_EINWILLIGUNG_STAND: "",
        AUSGABE: path.join(arbeit, "zugaenge-ohne-zustimmung.txt"), ...nachweisEnv() } })
      .then(() => ({ status: 0, stderr: "" }), (e) => ({ status: e.code ?? 1, stderr: e.stderr || "" }));
    expect(r.status).toBe(1);
    expect(r.stderr).toContain("FEHLGESCHLAGEN: Testbetrieb");
    expect(r.stderr).toContain("CENTRIC_EINWILLIGUNG_STAND");
    expect((await uebersicht()).selbststarts).toHaveLength(vorher);
  }, 30000);

  it("das Skript erklärt beide Verschlüsse des geschlossenen Selbststarts und gibt kein Zugangswort aus", async () => {
    const t = await readFile(SKRIPT, "utf8");
    expect(t).toContain("FREIGEGEBENER_STAND");
    expect(t).toContain("Kein freigegebener Rechtstextstand");
    expect(t).toContain("nicht freigeschaltet");   // die Absage des Servers, auf die das Skript prüft (starten.mjs)
    expect(t).toMatch(/einwilligung: \{stand: \$st/);
  });

  it("überschreibt die Ausgabe des ersten Laufs nicht", async () => {
    expect(await readFile(erster.datei, "utf8")).toBe(ersteDatei);
    const nochmal = await ausfuehren("bash", [SKRIPT], { cwd: arbeit,
      env: { ...process.env, SITE: B, CENTRIC_ADMIN: ADMIN, RAUM, AUSGABE: erster.datei, ...nachweisEnv() } })
      .then(() => ({ status: 0 }), (e) => ({ status: e.code ?? 1, stderr: e.stderr || "" }));
    expect(nochmal.status).not.toBe(0);
    expect(nochmal.stderr).toContain("gibt es schon");
    expect(await readFile(erster.datei, "utf8")).toBe(ersteDatei);
  }, 30000);

  it("die Übersicht verrät weder Codes noch Prüfsummen", async () => {
    const text = JSON.stringify(await uebersicht());
    const codes = [...`${ersteDatei}\n${zweiteDatei}`.matchAll(/Code:\s+([A-Z0-9]{4}-[A-Z0-9]{4}-[A-Z0-9]{4})/g)]
      .map((m) => m[1]);
    expect(codes.length).toBeGreaterThanOrEqual(5);
    for (const c of codes) expect(text).not.toContain(c);
    expect(text).not.toMatch(/[0-9a-f]{64}/i);
  });

  it("legt nach einem Zurückziehen genau das Fehlende neu an", async () => {
    const anm = await (await fetch(`${B}/api/anmelden`, { method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ zugangscode: betreiberCode }) })).json();
    expect(anm.token, JSON.stringify(anm)).toBeTruthy();
    const ziel = (await demos()).find((d) => d.betrieb === 1);
    const sp = await (await fetch(`${B}/api/zugang-sperren`, { method: "POST",
      headers: { "content-type": "application/json", authorization: `Bearer ${anm.token}` },
      body: JSON.stringify({ id: ziel.id }) })).json();
    expect(sp.gesperrt).toBe(1);
    expect(await demos()).toHaveLength(2);

    const vierter = await lauf(4);
    expect(vierter.status, vierter.stderr).toBe(0);
    expect(vierter.stdout).toContain("1 angelegt, 4 übersprungen");
    expect(vierter.stdout).toContain("angelegt: Demobetrieb Seniorenzentrum Lindenhof");
    const liste = await demos();
    expect(liste).toHaveLength(3);
    expect(liste.find((d) => d.betrieb === 1).id).not.toBe(ziel.id);
  }, 30000);
});

/* --------------------------------------------------------------------------
   Zugangsbeschränkung der geschützten Live-QA (docs/CADDY-UND-XFF.md Abschnitt 8): Ist die App per Caddy gesperrt,
   antwortet sie ohne den Kopf X-Centric-Zugang mit 403. Mit CENTRIC_APP_ZUGANG geht der Kopf an die https-Basis mit;
   ohne die Variable bleibt alles wie bisher; ein ungültiger Wert oder eine Nicht-https-Basis bricht ab, ohne den Wert
   auszugeben und ohne etwas zu senden. Geprüft mit gefälschtem curl (Argumentprotokoll) und jq im PATH.
   -------------------------------------------------------------------------- */
describe("Bereitstellungsskript: Zugangsbeschränkung der App", () => {
  const ZUGANG = "cd34".repeat(16);
  const KOPF = `X-Centric-Zugang: ${ZUGANG}`;
  let stubs, protokoll;
  const DUMMY = "#!/bin/bash\n";
  beforeAll(async () => {
    stubs = await mkdtemp(path.join(tmpdir(), "centric-zugang-stubs-"));
    protokoll = path.join(stubs, "curl.log");
    /* curl protokolliert jeden Aufruf (alle Argumente je Zeile) und liefert eine unlesbare Antwort: das Skript bricht an der
       ersten Abfrage ab, mehr braucht es nicht. jq ist eine Attrappe, damit der Test ohne jq-Installation läuft. */
    await writeFile(path.join(stubs, "curl"), `${DUMMY}printf '%s\n' "$*" >> "$STUB_LOG"\necho '{}'\n`, { mode: 0o755 });
    await writeFile(path.join(stubs, "jq"), `${DUMMY}exit 1\n`, { mode: 0o755 });
  });
  afterAll(async () => { await rm(stubs, { recursive: true, force: true }); });
  const stubLauf = async (env) => {
    await rm(protokoll, { force: true });
    const ausgabeDatei = path.join(arbeit, `zugang-stub-${Math.random().toString(36).slice(2)}.txt`);
    const sauber = { ...process.env }; delete sauber.CENTRIC_APP_ZUGANG;
    try {
      const { stdout, stderr } = await ausfuehren("bash", ["-c", 'PATH="$STUBDIR:$PATH"; exec bash "$0"', SKRIPT],
        { cwd: arbeit, env: { ...sauber, STUBDIR: posix(stubs), STUB_LOG: posix(protokoll),
          CENTRIC_ADMIN: ADMIN, AUSGABE: ausgabeDatei, ...env } });
      return { status: 0, aus: stdout + stderr };
    } catch (e) { return { status: e.code ?? 1, aus: (e.stdout || "") + (e.stderr || "") }; }
  };
  const posix = (p) => p.split(path.sep).join("/").replace(/^([A-Za-z]):/, (_, d) => "/" + d.toLowerCase());
  const aufrufe = async () => (await readFile(protokoll, "utf8").catch(() => "")).split("\n").filter(Boolean);

  it("mit Variable und https-Basis: jeder Aufruf trägt den Kopf, der Wert steht in keiner Ausgabe", async () => {
    const r = await stubLauf({ SITE: "https://app.beispiel.invalid", CENTRIC_APP_ZUGANG: ZUGANG });
    expect(r.aus).toContain("Übersicht von https://app.beispiel.invalid nicht lesbar");
    expect(r.aus).not.toContain(ZUGANG);
    const z = await aufrufe();
    expect(z.length).toBeGreaterThanOrEqual(1);
    for (const l of z) { expect(l).toContain(`-H ${KOPF}`); expect(l).toContain("https://app.beispiel.invalid/"); }
  });
  it("mit Variable: Kopf zusammen mit dem Nachweis des zweiten Faktors", async () => {
    await stubLauf({ SITE: "https://app.beispiel.invalid", CENTRIC_APP_ZUGANG: ZUGANG, CENTRIC_ZWEIFAKTOR_NACHWEIS: "nachweis-1" });
    const z = await aufrufe();
    expect(z[0]).toContain(`-H x-centric-zweifaktor-nachweis: nachweis-1`);
    expect(z[0]).toContain(`-H ${KOPF}`);
  });
  it("ohne Variable: wie bisher, kein Zugangskopf", async () => {
    const r = await stubLauf({ SITE: "https://app.beispiel.invalid" });
    expect(r.aus).toContain("nicht lesbar");
    const z = await aufrufe();
    expect(z.length).toBeGreaterThanOrEqual(1);
    for (const l of z) expect(l).not.toMatch(/X-Centric-Zugang/i);
  });
  it("auch ohne Variable funktioniert eine http-Basis weiter (lokaler Probelauf)", async () => {
    const r = await stubLauf({ SITE: "http://127.0.0.1:1" });
    expect(r.aus).not.toContain("nur über https");
    expect((await aufrufe()).length).toBeGreaterThanOrEqual(1);
  });
  for (const [name, wert] of [["zu kurz", "cd34"], ["zu lang", ZUGANG + "0"], ["Großbuchstaben", ZUGANG.toUpperCase()], ["kein Hex", ZUGANG.slice(0, 63) + "g"]]) {
    it(`ungültiger Wert (${name}): Abbruch, der Wert steht in keiner Ausgabe, nichts gesendet`, async () => {
      const r = await stubLauf({ SITE: "https://app.beispiel.invalid", CENTRIC_APP_ZUGANG: wert });
      expect(r.status).toBe(1);
      expect(r.aus).toContain("CENTRIC_APP_ZUGANG ungültig");
      expect(r.aus).not.toContain(wert);
      expect(await aufrufe()).toEqual([]);
    });
  }
  it("Variable mit http-Basis: Abbruch, nichts gesendet (der Kopf geht nie ungeschützt hinaus)", async () => {
    const r = await stubLauf({ SITE: "http://app.beispiel.invalid", CENTRIC_APP_ZUGANG: ZUGANG });
    expect(r.status).toBe(1);
    expect(r.aus).toContain("nur über https");
    expect(r.aus).not.toContain(ZUGANG);
    expect(await aufrufe()).toEqual([]);
  });
});

/* --------------------------------------------------------------------------
   W244: Der Betrieb wird nie über eine angenommene Stelle zugeordnet. Gefälschtes curl (liefert Übersicht und
   Trockenlauf aus Dateien, protokolliert jede Anlage), echtes jq, nur synthetische Daten.
   -------------------------------------------------------------------------- */
describe("Bereitstellungsskript: Zuordnung über Name und Kennung des Servers", () => {
  const N = "Nordwacht Sicherheitsdienste", L = "Seniorenzentrum Lindenhof", S = "Steinbach Fertigung";
  const betriebe = (...paare) => paare.map(([id, name], stelle) => ({ stelle, id, name }));
  /* Reihenfolge und Kennungen weichen von den Code-Kennungen ab: Lindenhof an Stelle 0. */
  const REAL = betriebe(["m_syn_l", L], ["m_syn_n", `${N} GmbH`], ["m_syn_s", `${S} GmbH`]);
  const zugang = (name, betrieb, mandantId) => ({ name, betrieb, mandantId, rolle: "leitung", demo: true, gesperrt: false });
  let ordner, nr = 0;
  beforeAll(async () => {
    ordner = await mkdtemp(path.join(tmpdir(), "centric-zuordnung-"));
    await writeFile(path.join(ordner, "curl"), `#!/bin/bash
a="$*"
case "$a" in
  *"-X POST"*) printf '%s\\n' "$a" >> "$S/post.log"; echo '{"zugangscode":"AAAA-CCCC-DDDD","ok":true,"raum":"t","laeuftAb":"x","zugaenge":[]}' ;;
  */einrichten/uebersicht*) cat "$S/uebersicht.json" ;;
  */einrichten/bindung*) if [ -e "$S/gelesen" ] && [ -e "$S/bindung2.json" ]; then cat "$S/bindung2.json"; else cat "$S/bindung.json"; fi
     : > "$S/gelesen"; printf '\\n%s' "\${STATUS:-200}" ;;
esac
`, { mode: 0o755 });
  });
  afterAll(async () => { await rm(ordner, { recursive: true, force: true }); });

  const stub = async ({ liste = REAL, danach, zugaenge = [], status = "200" } = {}) => {
    const s = path.join(ordner, `fall-${++nr}`);
    await mkdir(s);
    await writeFile(path.join(s, "bindung.json"), JSON.stringify({ betriebe: liste }));
    if (danach) await writeFile(path.join(s, "bindung2.json"), JSON.stringify({ betriebe: danach }));
    await writeFile(path.join(s, "uebersicht.json"), JSON.stringify({ zugaenge, selbststarts: [] }));
    const env = { ...process.env, PATH: `${ordner}${path.delimiter}${process.env.PATH}`, S: s, STATUS: status,
      SITE: "http://stub.invalid", CENTRIC_ADMIN: ADMIN, AUSGABE: path.join(s, "aus.txt") };
    delete env.CENTRIC_APP_ZUGANG;
    const r = await ausfuehren("bash", [SKRIPT], { cwd: s, env })
      .then((x) => ({ status: 0, aus: x.stdout + x.stderr }), (e) => ({ status: e.code ?? 1, aus: (e.stdout || "") + (e.stderr || "") }));
    const posts = (await readFile(path.join(s, "post.log"), "utf8").catch(() => "")).split("\n").filter(Boolean);
    const demos = posts.filter((p) => p.includes('"demo":true')).map((p) => JSON.parse(p.slice(p.indexOf('{"name"'))))
      .map((d) => [d.name, d.betrieb]);
    return { ...r, posts, demos };
  };

  it("andere Reihenfolge im Raum: jeder Zugang bekommt die Stelle seines Betriebs", async () => {
    const r = await stub();
    expect(r.status, r.aus).toBe(0);
    expect(r.demos).toEqual([[N, 1], [L, 0], [S, 2]]);
  }, 30000);

  it("vorhanden zählt über die Kennung, nicht über die gespeicherte Stelle", async () => {
    const r = await stub({ zugaenge: [zugang(L, 0, "m_syn_l"), zugang(S, 2, "m_syn_s")] });
    expect(r.status, r.aus).toBe(0);
    expect(r.demos).toEqual([[N, 1]]);
  }, 30000);

  for (const [fall, lage] of [
    ["Name fehlt", { liste: betriebe(["a", L], ["b", "Anderer Betrieb"], ["c", S]) }],
    ["Name doppelt", { liste: betriebe(["a", L], ["b", N], ["c", S], ["d", N]) }],
    ["Kennung doppelt", { liste: betriebe(["a", L], ["a", N], ["c", S]) }],
    ["Kennung fehlt", { liste: betriebe(["a", L], ["", N], ["c", S]) }],
    ["Zugang an fremden Betrieb gebunden", { zugaenge: [zugang(N, 0, "m_syn_l")] }],
    ["Zugang ohne Bindung", { zugaenge: [zugang(N, 1, null)] }],
    ["Stelle des fehlenden Zugangs fremd belegt", { zugaenge: [zugang(L, 1, "m_syn_l")] }],
    ["Betriebe nicht lesbar", { status: "500" }],
  ]) {
    it(`Abweichung (${fall}): Abbruch, nichts angelegt`, async () => {
      const r = await stub(lage);
      expect(r.status, r.aus).toBe(1);
      expect(r.aus).toContain("ABBRUCH");
      expect(r.aus).toContain("Nichts geändert");
      expect(r.posts).toEqual([]);
    }, 30000);
  }

  it("Änderung während des Laufs: kein Demozugang an die alte Stelle", async () => {
    const r = await stub({ danach: betriebe(["m_syn_n", N], ["m_syn_l", L], ["m_syn_s", S]) });
    expect(r.status, r.aus).toBe(1);
    expect(r.aus).toContain("während des Laufs geändert");
    expect(r.demos).toEqual([]);
  }, 30000);
});
