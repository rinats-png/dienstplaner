/* ==========================================================================
   deploy/betreiber/zugaenge-erneuern.py gegen einen echten server.mjs mit
   NODE_ENV=production (Auftrag Betreiberzugänge erneuern, nur Telefon)

   Ausgangslage wie in der Auslieferung: ein aktiver Verwalterschlüssel OHNE
   Faktor, ein gesperrter, ein aktiver Betreibercode MIT Faktor, CENTRIC_ADMIN
   nicht gesetzt. Das Skript läuft über ein Python-Gerüst, das die Eingaben
   (frage/verdeckt) beantwortet und Codes aus der App aus den angezeigten
   Geheimnissen berechnet (wie werkzeug/betreiber-faktor-vorlauf.mjs: nächster
   ungenutzter Schritt im erlaubten Fenster). Der https-Zwang in main() bleibt
   unberührt: das Gerüst ruft ablauf() mit einer lokalen Adresse.

   Lauf 1 bricht nach dem Ausstellen des neuen Verwalterschlüssels ab (Termius
   reißt ab), Lauf 2 setzt mit Schritt 3 fort. Danach: genau ein aktiver
   Verwalterschlüssel mit Faktor, genau ein aktiver Betreibercode mit Faktor;
   alter Verwalterschlüssel an /einrichten 401, alter Betreibercode ohne Sitzung.
   Ausgabezeilen höchstens 45 Zeichen (außer otpauth-Adresse).

   // zeit-ok: echter Server-Kindprozess; TOTP-Schritte und Gültigkeit der Codes laufen in Echtzeit
   ========================================================================== */

import { describe, it, expect, beforeAll, afterAll, vi } from "vitest";
import { mkdtemp, rm, writeFile, readFile } from "node:fs/promises";
import { spawn, spawnSync, execFile } from "node:child_process";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { hotp, base32Dekodieren, schrittZu } from "../server/lib/zweifaktor.mjs";

vi.setConfig({ testTimeout: 240_000, hookTimeout: 60_000 });

const WURZEL = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const SKRIPT = path.join(WURZEL, "deploy", "betreiber", "zugaenge-erneuern.py");
const python = spawnSync("python3", ["--version"]).status === 0;
const ci = !!process.env.CI && !["", "0", "false"].includes(String(process.env.CI).toLowerCase());
const PORT = 4100 + Math.floor(Math.random() * 80);
const BASIS = `http://127.0.0.1:${PORT}`;
const PFEFFER = "pfeffer-zugaenge-erneuern-0123456789abcdef";
const ALT_BETREIBER = "ALTB-ETRE-IBER";
let daten, statik, server, log = "", store, altVerwalter, altBetreiberGeheimnis, K, C;

const GERUEST = String.raw`
import importlib.util, json, os, sys, time, hmac, hashlib, base64, struct
spec = importlib.util.spec_from_file_location("ze", os.environ["SKRIPT"])
m = importlib.util.module_from_spec(spec); spec.loader.exec_module(m)
m.APP = os.environ["BASIS"]
geheim = json.loads(os.environ.get("GEHEIM") or "{}")
letzter = json.loads(os.environ.get("LETZTER") or "{}")
gesehen = {"vn": os.environ.get("VN") or None, "bn": os.environ.get("BN") or None}
abbruch = os.environ.get("ABBRUCH_NACH", "")
abbruch_geheimnis = os.environ.get("ABBRUCH_GEHEIMNIS", "")

def totp(b32, schritt):
    k = base64.b32decode(b32 + "=" * (-len(b32) % 8))
    h = hmac.new(k, struct.pack(">Q", schritt), hashlib.sha1).digest()
    o = h[-1] & 15
    return "%06d" % ((struct.unpack(">I", h[o:o+4])[0] & 0x7fffffff) % 1000000)

def code_holen(eintrag, zweck):
    jetzt = int(time.time() // 30)
    s = max(letzter.get(eintrag, -1) + 1, jetzt - 1)
    while s > int(time.time() // 30) + 1:
        time.sleep(1)
    letzter[eintrag] = s
    return totp(geheim[eintrag], s)

def frage(text):
    m.aus(text)
    if "beginnen?" in text: return os.environ["START"]
    if "„ja“" in text: return "ja"
    if "„sperren“" in text: return "sperren"
    if "Raum" in text: return os.environ.get("RAUM", "")
    if "ja/nein" in text: return "ja"
    raise RuntimeError("unerwartete Frage: " + text)

def verdeckt(text):
    m.aus(text)
    if "Bisheriger Verwalter" in text: return os.environ["VA"]
    if "Neuer Verwalter" in text: return gesehen["vn"]
    if "Neuer Betreibercode" in text: return gesehen["bn"]
    if "Bisheriger Betreibercode" in text: return os.environ["BA"]
    raise RuntimeError("unerwartete verdeckte Frage: " + text)

orig_g, orig_s = m.geheimnis_zeigen, m.schluessel_zeigen
def geheimnis_zeigen(eintrag, g, o):
    geheim[eintrag] = g
    orig_g(eintrag, g, o)
    if abbruch_geheimnis and abbruch_geheimnis == eintrag: raise KeyboardInterrupt()
def schluessel_zeigen(titel, wert, zusatz=""):
    if "VERWALTER" in titel: gesehen["vn"] = wert
    if "BETREIBER" in titel: gesehen["bn"] = wert
    orig_s(titel, wert, zusatz)
    if abbruch and abbruch in titel: raise KeyboardInterrupt()

m.frage, m.verdeckt, m.code_holen = frage, verdeckt, code_holen
m.geheimnis_zeigen, m.schluessel_zeigen = geheimnis_zeigen, schluessel_zeigen
status = 0
try:
    m.ablauf()
except m.Abbruch as e:
    m.aus("ABBRUCH: " + str(e)); status = 1
except KeyboardInterrupt:
    m.aus("Unterbrochen in Schritt " + str(m.Z.get("schritt"))); status = 130
sys.stdout.write("\n@@ERGEBNIS " + json.dumps({"status": status, **gesehen, "geheim": geheim, "letzter": letzter}) + "\n")
`;

const lauf = (env) => new Promise((fertig) => {
  const k = execFile("python3", ["-c", GERUEST], { env: { PATH: process.env.PATH, SKRIPT, BASIS, ...env }, timeout: 200_000,
    maxBuffer: 4 * 1024 * 1024 }, (fehler, stdout, stderr) => {
    const z = stdout.split("\n").find((x) => x.startsWith("@@ERGEBNIS "));
    fertig({ code: fehler ? fehler.code : 0, stdout, stderr, erg: z ? JSON.parse(z.slice(11)) : null });
  });
  k.stdin.end("");
});

const post = (pfad, rumpf, kopf = {}) => fetch(`${BASIS}${pfad}`, { method: "POST",
  headers: { "content-type": "application/json", ...kopf }, body: JSON.stringify(rumpf) })
  .then(async (r) => ({ status: r.status, d: await r.json().catch(() => ({})) }));

beforeAll(async () => {
  if (!python) return;
  daten = await mkdtemp(path.join(tmpdir(), "centric-erneuern-daten-"));
  statik = await mkdtemp(path.join(tmpdir(), "centric-erneuern-statik-"));
  await writeFile(path.join(statik, "index.html"), "<!doctype html><title>Erneuern</title>");
  process.env.CENTRIC_DATEN = daten;
  process.env.CENTRIC_ABLAGE = "dateien";
  process.env.CENTRIC_PFEFFER = PFEFFER;
  const { getStore } = await import("../server/lib/ablage.mjs");
  store = getStore({ name: "centric", consistency: "strong" });
  const V = await import("../server/lib/verwalter.mjs");
  K = await import("../server/lib/konten.mjs");
  C = await import("../server/lib/codes.mjs");
  const Z = await import("../server/lib/zweifaktor.mjs");
  const BZ = await import("../server/lib/betreiber-zweifaktor.mjs");
  /* Bestand wie in der Auslieferung: ein gesperrter und ein aktiver Verwalterschlüssel ohne Faktor. */
  const gesperrt = await V.verwalterAnlegen(store, { name: "CENTRIC Hauptverwalter", durch: "Prüfung" });
  await V.verwalterSperren(store, gesperrt.kennung);
  altVerwalter = (await V.verwalterAnlegen(store, { name: "CENTRIC Hauptverwalter 2", durch: "Prüfung" })).schluessel;
  /* Aktiver Betreibercode mit eingerichtetem Faktor (Geheimnis gilt als offengelegt). */
  /* Raum wie in der Auslieferung (Nachtrag Koordinator): der bisherige Betreibercode liegt im Demoraum demo-schau, neben
     Demozugängen — auch einem Demozugang der Rolle betreiber. Keiner davon darf zum Sperren angeboten oder gezählt werden. */
  for (const [code, rolle] of [["DEMO-LEIT-UNG1", "leitung"], ["DEMO-PLAN-ER01", "planer"], ["DEMO-BETR-EIB1", "betreiber"]])
    await K.kontoSchreiben(store, C.ablageSchluessel(code), { name: `Demo ${rolle}`, bestand: "demo-schau", rolle, person: null,
      betrieb: 0, mandantId: null, demo: true, id: `d${rolle}`, angelegt: "2026-10-01T00:00:00.000Z" });
  await K.kontoSchreiben(store, C.ablageSchluessel(ALT_BETREIBER), { name: "Betreiberkonsole", bestand: "demo-schau",
    rolle: "betreiber", person: null, betrieb: 0, mandantId: null, angelegt: "2026-09-14T20:48:55.000Z" });
  const id = BZ.betreiberZweifaktorId(C.ablageSchluessel(ALT_BETREIBER));
  const b = await Z.zweifaktorBeginnen(store, id, "Betreiberkonsole");
  altBetreiberGeheimnis = b.geheimnis;
  const f = await Z.zweifaktorBestaetigen(store, id, hotp(base32Dekodieren(b.geheimnis), schrittZu(Date.now()) - 1));
  expect(f.ok).toBe(true);

  const env = { ...process.env, PORT: String(PORT), CENTRIC_DATEN: daten, CENTRIC_ABLAGE: "dateien", CENTRIC_PFEFFER: PFEFFER,
    CENTRIC_STATIK: statik, NODE_ENV: "production", CENTRIC_BASIS: "https://erneuern.example.invalid" };
  for (const v of ["CENTRIC_ADMIN", "CENTRIC_PROBE_BASIS", "STAGING_PROBE_BASIS", "PROBE_BASIS", "PROBE_URL", "NODE_USE_ENV_PROXY"]) delete env[v];
  server = spawn(process.execPath, ["server.mjs"], { cwd: WURZEL, env, stdio: ["ignore", "pipe", "pipe"] });
  server.stdout.on("data", (d) => { log += d; });
  server.stderr.on("data", (d) => { log += d; });
  let bereit = false;
  for (let i = 0; i < 100 && !bereit; i++) {
    bereit = await fetch(`${BASIS}/gesund`).then(() => true, () => false);
    if (!bereit) await new Promise((r) => setTimeout(r, 200));
  }
  expect(bereit, log).toBe(true);
});

afterAll(async () => {
  if (server) { server.kill("SIGTERM"); await new Promise((r) => setTimeout(r, 300)); }
  if (daten) await rm(daten, { recursive: true, force: true });
  if (statik) await rm(statik, { recursive: true, force: true });
});

describe.skipIf(!python && !ci)("zugaenge-erneuern.py", () => {
  it("Python ist vorhanden (in der CI Pflicht)", () => { expect(python).toBe(true); });

  it("nur https: Abbruch vor jeder Abfrage; keine Weiterleitung; Netz ohne Platte", async () => {
    const r = spawnSync("python3", [SKRIPT], { env: { PATH: process.env.PATH, CENTRIC_APP: "http://app.example.invalid" },
      input: "geheim\n", encoding: "utf8" });
    expect(r.status).toBe(1);
    expect(r.stdout).toMatch(/https/);
    expect(r.stdout).not.toMatch(/Womit beginnen|Verwalterschl.*verdeckt/);
    const q = await readFile(SKRIPT, "utf8");
    expect(q).toMatch(/class _KeineWeiterleitung/);
    expect(q).toMatch(/return None/);
    expect(q).not.toMatch(/open\([^)]*["']w|sys\.argv|logging/);
  });

  it("Abbruch nach dem neuen Verwalterschlüssel, Wiederaufnahme mit Schritt 3, Kontrolle bestanden; alte Zugänge danach ohne Wirkung", async () => {
    /* Lauf 1: Schritte 1–2, Abbruch direkt nach der Anzeige des neuen Schlüssels. */
    const r1 = await lauf({ START: "1", VA: altVerwalter, BA: ALT_BETREIBER, ABBRUCH_NACH: "VERWALTERSCHL" });
    expect(r1.erg, r1.stdout + r1.stderr + log.slice(-800)).toBeTruthy();
    expect(r1.erg.status, r1.stdout).toBe(130);
    expect(r1.stdout).toMatch(/Unterbrochen in Schritt 2/);
    expect(r1.erg.vn).toBeTruthy();
    expect(r1.stdout).toMatch(/otpauth:\/\//);

    /* Lauf 2: Fortsetzung mit Schritt 3 – der neue Schlüssel wird verdeckt erneut eingegeben. Abbruch, nachdem das
       Geheimnis des neuen Betreibercodes angezeigt (und in der App erfasst) wurde, vor der Bestätigung. */
    const r2a = await lauf({ START: "3", VA: "", VN: r1.erg.vn, BA: ALT_BETREIBER, RAUM: "demo-schau", ABBRUCH_GEHEIMNIS: "CENTRIC Betreiber neu" });
    expect(r2a.erg, r2a.stdout + r2a.stderr + log.slice(-800)).toBeTruthy();
    expect(r2a.erg.status, r2a.stdout).toBe(130);
    expect(r2a.stdout).toMatch(/Unterbrochen in Schritt 6/);
    /* Lauf 3: Fortsetzung mit Schritt 6 – Einrichtung begonnen, Eintrag in der App vorhanden: nur bestätigen. */
    const r2 = await lauf({ START: "6", VA: "", VN: r1.erg.vn, BN: r2a.erg.bn, BA: ALT_BETREIBER, RAUM: "demo-schau",
      GEHEIM: JSON.stringify(r2a.erg.geheim), LETZTER: JSON.stringify(r2a.erg.letzter) });
    expect(r2.stdout).toMatch(/Einrichtung wurde schon begonnen/);
    expect(r2.erg, r2.stdout + r2.stderr + log.slice(-800)).toBeTruthy();
    expect(r2.erg.status, r2.stdout + log.slice(-800)).toBe(0);
    expect(r2.stdout).toMatch(/JA +Verwalter: 1 aktiv, mit Faktor/);
    expect(r2.stdout).toMatch(/JA +Betreiber \(demo-schau\): 1 aktiv/);
    /* Demozugänge im selben Raum: nicht angeboten, nicht gesperrt. */
    expect(r2.stdout).not.toMatch(/Weitere aktive Betreibercodes/);
    for (const code of ["DEMO-LEIT-UNG1", "DEMO-PLAN-ER01", "DEMO-BETR-EIB1"])
      expect((await K.kontoLesen(store, C.ablageSchluessel(code))).gesperrt, code).toBeFalsy();
    expect((await K.kontoLesen(store, C.ablageSchluessel(r2.erg.bn))).bestand).toBe("demo-schau");
    expect(r2.stdout).toMatch(/Alter Betreibercode gesperrt/);
    expect(r2.erg.bn).toBeTruthy();

    /* Schmale Zeilen (Telefon), ausgenommen die otpauth-Adresse zum Kopieren. */
    for (const z of (r1.stdout + r2a.stdout + r2.stdout).split("\n").filter((x) => !x.startsWith("@@") && !x.startsWith("otpauth://")))
      expect(z.replace(/\x1b\[[0-9;]*[A-Za-z]/g, "").length, z).toBeLessThanOrEqual(45);
    /* Bildschirm wird nach Geheimnissen geleert. */
    expect(r2.stdout).toMatch(/\x1b\[2J\x1b\[3J\x1b\[H/);

    /* Alter Verwalterschlüssel: 401 an /einrichten. */
    const alt = await fetch(`${BASIS}/einrichten/zweifaktor`, { headers: { authorization: `Bearer ${altVerwalter}` } });
    expect(alt.status).toBe(401);
    /* Alter Betreibercode: keine Sitzung, auch mit gültigem Code aus seiner (offengelegten) App. */
    const altB = await post("/api/anmelden", { zugangscode: ALT_BETREIBER,
      zweifaktor: hotp(base32Dekodieren(altBetreiberGeheimnis), schrittZu(Date.now())) });
    expect(altB.d.token).toBeUndefined();
    expect([401, 403]).toContain(altB.status);
    /* Neuer Betreibercode: Faktor aktiv. */
    expect((await post("/api/anmelden", { zugangscode: r2.erg.bn, zweifaktorAktion: "stand" })).d.aktiv).toBe(true);
    /* Ablage: genau ein aktiver Verwalterschlüssel, mit Faktor. */
    const V = await import("../server/lib/verwalter.mjs");
    const aktiv = (await V.verwalterListe(store)).filter((v) => !v.gesperrt && !v.abgelaufen);
    expect(aktiv).toHaveLength(1);
    expect(aktiv[0].zweifaktor).toBe(true);
    /* Keine Geheimnisse im Serverprotokoll. */
    for (const g of [altVerwalter, r1.erg.vn, r2.erg.bn, ALT_BETREIBER]) expect(log).not.toContain(g);
  });

  it("schützt den eigenen Zugang: der neue Betreibercode als „alter“ wird nicht gesperrt", async () => {
    const q = await readFile(SKRIPT, "utf8");
    expect(q).toMatch(/norm\(alt\) == norm\(bn\)/);
    expect(q).toMatch(/v\.get\("kennung"\) != eigen/);
    expect(q).toMatch(/not z\.get\("eigen"\)/);
  });
});
