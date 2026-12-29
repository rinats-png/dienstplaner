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
import { readFileSync } from "node:fs";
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
let daten, statik, server, log = "", store, altVerwalter, altBetreiberGeheimnis, altBetreiberSchritt, K, C, erster;

const GERUEST = String.raw`
import importlib.util, json, os, sys, time, hmac, hashlib, base64, struct
spec = importlib.util.spec_from_file_location("ze", os.environ["SKRIPT"])
m = importlib.util.module_from_spec(spec); spec.loader.exec_module(m)
m.APP = os.environ["BASIS"]
geheim = json.loads(os.environ.get("GEHEIM") or "{}")
letzter = json.loads(os.environ.get("LETZTER") or "{}")
gesehen = {"vn": os.environ.get("VN") or None, "bn": os.environ.get("BN") or None, "zuletzt": None, "codes": {}}
abbruch = os.environ.get("ABBRUCH_NACH", "")
abbruch_geheimnis = os.environ.get("ABBRUCH_GEHEIMNIS", "")
abbruch_codes = os.environ.get("ABBRUCH_CODES", "")
probe_falsch = [os.environ.get("PROBE_FALSCH") == "1"]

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
    if "Wiederherstellungscodes" in text and "ja/nein" in text: return os.environ.get("CODES_ABGELEGT", "ja")
    if "ja/nein" in text: return "ja"
    raise RuntimeError("unerwartete Frage: " + text)

def verdeckt(text):
    m.aus(text)
    if "Passwortmanager" in text:
        if probe_falsch[0]:
            probe_falsch[0] = False
            return "VERT-IPPT-FALS-CHXX"
        return gesehen["zuletzt"]
    if "Bisheriger Verwalter" in text: return os.environ["VA"]
    if "Neuer Verwalter" in text: return gesehen["vn"]
    if "Neuer Betreibercode" in text: return gesehen["bn"]
    if "Bisheriger Betreibercode" in text: return os.environ["BA"]
    raise RuntimeError("unerwartete verdeckte Frage: " + text)

orig_g, orig_s, orig_c = m.geheimnis_zeigen, m.schluessel_zeigen, m.codes_zeigen
orig_w = m.betreiber_sperren
def geheimnis_zeigen(eintrag, g, o):
    geheim[eintrag] = g
    orig_g(eintrag, g, o)
    if abbruch_geheimnis and abbruch_geheimnis == eintrag: raise KeyboardInterrupt()
def schluessel_zeigen(titel, wert, zusatz=""):
    if "VERWALTER" in titel: gesehen["vn"] = wert
    if "BETREIBER" in titel: gesehen["bn"] = wert
    gesehen["zuletzt"] = wert
    orig_s(titel, wert, zusatz)
    if abbruch and abbruch in titel: raise KeyboardInterrupt()
def codes_zeigen(eintrag, codes):
    # Termius reißt ab, während die Codes auf dem Bildschirm stehen sollen: sie gelten als verloren.
    if abbruch_codes and abbruch_codes == eintrag: raise KeyboardInterrupt()
    gesehen["codes"][eintrag] = codes
    orig_c(eintrag, codes)
def betreiber_sperren(*a):
    # W45: Schritt 7 sperrt nach Kennung und prüft danach den alten Code; Abbruch direkt danach.
    orig_w(*a)
    if os.environ.get("ABBRUCH_WEITERE") == "1": raise KeyboardInterrupt()

m.frage, m.verdeckt, m.code_holen = frage, verdeckt, code_holen
m.geheimnis_zeigen, m.schluessel_zeigen, m.codes_zeigen = geheimnis_zeigen, schluessel_zeigen, codes_zeigen
m.betreiber_sperren = betreiber_sperren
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

/* W45 (Review E-8, L1–L4): Einzelprüfungen ohne Server. Das Gerüst lädt das Skript und führt ein Szenario (Python) aus;
   die Netzschicht ist dort, wo nötig, durch eine Attrappe ersetzt, die jede Anfrage aufzeichnet. */
const EINHEIT = String.raw`
import importlib.util, json, os, sys, hashlib
spec = importlib.util.spec_from_file_location("ze", os.environ["SKRIPT"])
m = importlib.util.module_from_spec(spec); spec.loader.exec_module(m)
m.APP = os.environ.get("BASIS_EINHEIT", "https://127.0.0.1:9")
def kenn(s): return hashlib.sha256(s.encode()).hexdigest()[:8]
anfragen = []
def attrappe(antworten):
    def anfrage(methode, pfad, rumpf=None, kopf=None):
        anfragen.append({"methode": methode, "pfad": pfad, "rumpf": rumpf})
        for (mm, pp, f) in antworten:
            if mm == methode and pfad.startswith(pp):
                return f(rumpf) if callable(f) else f
        return 500, {}
    m.anfrage = anfrage
def fertig(**x):
    sys.stdout.write("\n@@ERGEBNIS " + json.dumps({"anfragen": anfragen, **x}) + "\n")
exec(os.environ["SZENARIO"])
`;
const einheit = (szenario, env = {}) => spawnSync("python3", ["-c", EINHEIT], { encoding: "utf8", timeout: 60_000,
  env: { PATH: process.env.PATH, SKRIPT, SZENARIO: szenario, ...env } });
const ergebnis = (r) => {
  const z = (r.stdout || "").split("\n").find((x) => x.startsWith("@@ERGEBNIS "));
  return z ? JSON.parse(z.slice(11)) : null;
};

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
  if (30_000 - (Date.now() % 30_000) < 3_000) await new Promise((r) => setTimeout(r, 3_200)); // zeit-ok: verhindert -2-Sprung bei 30s-Taktwechsel
  altBetreiberSchritt = schrittZu(Date.now()) - 1; // zeit-ok: gemeinsamer Startschritt gegen Serveruhr
  const f = await Z.zweifaktorBestaetigen(store, id, hotp(base32Dekodieren(b.geheimnis), altBetreiberSchritt));
  expect(f.ok).toBe(true);

  const env = { ...process.env, CENTRIC_LAUSCHADRESSE: "127.0.0.1", PORT: String(PORT), CENTRIC_DATEN: daten, CENTRIC_ABLAGE: "dateien", CENTRIC_PFEFFER: PFEFFER,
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
    /* E-8: Der Ursprungsschlüssel (CENTRIC_ADMIN) ist hier nicht gesetzt; die Kontrolle sagt es ausdrücklich. */
    expect(r2.stdout).toMatch(/JA +Ursprungsschl.ssel nicht gesetzt/);
    expect(r2.stdout).toMatch(/Verwalterschl.ssel g.ltig bis \d{4}-\d{2}-\d{2}/);
    /* Probe: Der neue Schlüssel und der neue Code wurden aus dem Passwortmanager zurückgelesen, bevor gesperrt wurde. */
    expect(r1.stdout + r2a.stdout).toMatch(/Probe bestanden/);
    erster = { vn: r1.erg.vn, bn: r2.erg.bn, geheim: r2.erg.geheim, letzter: r2.erg.letzter };
    /* Demozugänge im selben Raum: nicht angeboten, nicht gesperrt. */
    expect(r2.stdout).not.toMatch(/Weitere aktive Betreibercodes/);
    /* W45: Zum Sperren angeboten wird nur der alte Betreibercode (nach Kennung), keine Demozugänge. */
    const angeboten = r2.stdout.split("\n").filter((z) => /^  [0-9a-f]{8} /.test(z)).map((z) => z.trim().slice(0, 8));
    expect(angeboten).toEqual([C.ablageSchluessel(ALT_BETREIBER).slice(-8)]);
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
      zweifaktor: hotp(base32Dekodieren(altBetreiberGeheimnis), Math.max(altBetreiberSchritt + 1, schrittZu(Date.now()))) }); // zeit-ok: unbenutzt und innerhalb ±1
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

  /* W43 (E-8-Generalprobe, 04.12.): Erneuerung auf dem Stand nach dem ersten Lauf (wie die nächste jährliche).
     Befunde der Probe: (1) Ohne Eingabe beim Raum landete der neue Betreibercode im neuen Raum „betreiber“ statt neben dem
     alten in demo-schau — Wiederaufnahme und Kontrolle sahen dann den falschen Raum. (2) Wiederaufnahme in Schritt 7,
     nachdem der alte Code schon gesperrt war, brach mit „Tippfehler?“ ab; Schritt 7 und die Kontrolle waren nicht mehr
     erreichbar. Dazu: Probe aus dem Passwortmanager vor jedem Sperren, verlorene Wiederherstellungscodes bei der
     Wiederaufnahme neu erzeugen. */
  it("Wiederaufnahme: kein Raum zu tippen, Probe aus dem Passwortmanager, verlorene Codes neu, Schritt 7 nach dem Sperren", async () => {
    expect(erster, "erster Lauf fehlt").toBeTruthy();
    /* Zwischen zwei Erneuerungen liegt ein Jahr: Die installationsweite Bremse von /einrichten (20 Aufrufe je 10 Minuten)
       hat vom ersten Lauf nichts mehr. Hier nachgestellt durch Leeren genau dieses Gesamtzählers (nur Prüfgerüst). */
    const { getStore } = await import("../server/lib/ablage.mjs");
    const takt = getStore({ name: "centric-takt", consistency: "strong" });
    for (const b of (await takt.list({ prefix: "v:einrichten:gesamt:" })).blobs) await takt.delete(b.key);
    const geheimAlt = { "CENTRIC Verwalter alt": erster.geheim["CENTRIC Verwalter neu"] };
    const letzterAlt = { "CENTRIC Verwalter alt": erster.letzter["CENTRIC Verwalter neu"] ?? -1 };
    /* Lauf A: Schritte 1–3. Tippfehler bei der Probe; Abbruch, während die Wiederherstellungscodes erscheinen sollen. */
    const a = await lauf({ START: "1", VA: erster.vn, BA: erster.bn, PROBE_FALSCH: "1", ABBRUCH_CODES: "CENTRIC Verwalter neu",
      GEHEIM: JSON.stringify(geheimAlt), LETZTER: JSON.stringify(letzterAlt) });
    expect(a.erg, a.stdout + a.stderr + log.slice(-800)).toBeTruthy();
    expect(a.erg.status, a.stdout).toBe(130);
    expect(a.stdout).toMatch(/Faktor ist schon\s+eingerichtet/);
    expect(a.stdout).toMatch(/Stimmt nicht/);
    expect(a.stdout).toMatch(/Probe bestanden/);
    expect(a.stdout).toMatch(/Unterbrochen in Schritt 3/);
    const vn2 = a.erg.vn;
    expect(vn2).toBeTruthy();
    expect(vn2).not.toBe(erster.vn);

    /* Lauf B: ab Schritt 3. Codes nicht abgelegt → neu erzeugt. Weiter bis 7; Abbruch direkt nach dem Sperren des alten
       Betreibercodes (W45: nach dem Sperren nach Kennung und der Probe mit dem alten Code). Keine Raumfrage. */
    const b = await lauf({ START: "3", VN: vn2, BA: erster.bn, CODES_ABGELEGT: "nein", ABBRUCH_WEITERE: "1",
      GEHEIM: JSON.stringify(a.erg.geheim), LETZTER: JSON.stringify(a.erg.letzter) });
    expect(b.erg, b.stdout + b.stderr + log.slice(-800)).toBeTruthy();
    expect(b.erg.status, b.stdout + log.slice(-800)).toBe(130);
    expect(b.stdout).not.toMatch(/Raum des Betreibercodes/);
    expect(b.stdout).toMatch(/Unterbrochen in Schritt 7/);
    expect(b.stdout).toMatch(/Alter Betreibercode gesperrt/);
    const neueCodes = b.erg.codes["CENTRIC Verwalter neu"];
    expect(neueCodes && neueCodes.length, b.stdout).toBe(10);
    const bn2 = b.erg.bn;
    expect((await K.kontoLesen(store, C.ablageSchluessel(bn2))).bestand).toBe("demo-schau");

    /* Lauf C: Wiederaufnahme in Schritt 7 – der alte Code ist schon gesperrt: weiter, Kontrolle bestanden. */
    const c = await lauf({ START: "7", VN: vn2, BN: bn2, BA: erster.bn,
      GEHEIM: JSON.stringify(b.erg.geheim), LETZTER: JSON.stringify(b.erg.letzter) });
    expect(c.erg, c.stdout + c.stderr + log.slice(-800)).toBeTruthy();
    expect(c.erg.status, c.stdout + log.slice(-800)).toBe(0);
    expect(c.stdout).toMatch(/schon gesperrt/);
    expect(c.stdout).toMatch(/JA +Verwalter: 1 aktiv, mit Faktor/);
    expect(c.stdout).toMatch(/JA +Betreiber \(demo-schau\): 1 aktiv/);

    /* Die neu erzeugten Wiederherstellungscodes gelten (einer wird hier verbraucht). */
    const r = await fetch(`${BASIS}/einrichten/zweifaktor`, { headers: { authorization: `Bearer ${vn2}`,
      "x-centric-zweifaktor": neueCodes[0] } });
    expect(r.status).toBe(200);
    /* Vorheriger Schlüssel und Code: ohne Wirkung. */
    expect((await fetch(`${BASIS}/einrichten/zweifaktor`, { headers: { authorization: `Bearer ${erster.vn}` } })).status).toBe(401);
    const altB = await post("/api/anmelden", { zugangscode: erster.bn });
    expect(altB.d.token).toBeUndefined();
    expect(altB.status).toBe(403);
    for (const z of (a.stdout + b.stdout + c.stdout).split("\n").filter((x) => !x.startsWith("@@") && !x.startsWith("otpauth://")))
      expect(z.replace(/\x1b\[[0-9;]*[A-Za-z]/g, "").length, z).toBeLessThanOrEqual(45);
    for (const g of [erster.vn, vn2, bn2, erster.bn]) expect(log).not.toContain(g);

    /* Kontrolle des Koordinators (deploy/betreiber/zugaenge-kontrolle.mjs): über alle Räume, nur Zahlen, wie im Container
       über die Standardeingabe. Ein zusätzlicher aktiver Betreibercode in einem anderen Raum fällt dort auf. */
    const kontrolle = (zusatzEnv = {}) => spawnSync(process.execPath, ["--input-type=module"], { cwd: WURZEL, encoding: "utf8",
      input: readFileSync(path.join(WURZEL, "deploy", "betreiber", "zugaenge-kontrolle.mjs"), "utf8"),
      env: { PATH: process.env.PATH, CENTRIC_DATEN: daten, CENTRIC_ABLAGE: "dateien", CENTRIC_PFEFFER: PFEFFER, ...zusatzEnv } });
    const k1 = kontrolle();
    expect(k1.stdout, k1.stderr).toMatch(/Verwalter aktiv 1, mit Faktor 1; Betreibercodes aktiv 1 \(alle Räume\), mit Faktor 1; Ursprungsschlüssel nicht gesetzt/);
    await K.kontoSchreiben(store, C.ablageSchluessel("ZWEI-TERB-ETR1"), { name: "Zweiter", bestand: "anderer-raum", rolle: "betreiber",
      person: null, betrieb: 0, mandantId: null, angelegt: new Date().toISOString() });
    const k2 = kontrolle({ CENTRIC_ADMIN: "U-NUR-PRUEFUNG" });
    expect(k2.stdout, k2.stderr).toMatch(/Betreibercodes aktiv 2 \(alle Räume\), mit Faktor 1; Ursprungsschlüssel GESETZT/);
    for (const g of [vn2, bn2, "U-NUR-PRUEFUNG", "ZWEI-TERB-ETR1"]) expect(k1.stdout + k2.stdout + k2.stderr).not.toContain(g);
  }, 400_000);

  it("Schritt 7 sperrt nicht, wenn der alte Code nach dem Sperren noch gilt; ein unbekannter Code bricht ab", async () => {
    const q = await readFile(SKRIPT, "utf8");
    /* Aktiv heißt auch: 401 mit zweifaktor „erforderlich“ (Code stimmt, nur der zweite Faktor fehlt). */
    expect(q).toMatch(/def code_aktiv\(/);
    expect(q).toMatch(/"erforderlich"/);
  });

  it("schützt den eigenen Zugang: der neue Betreibercode als „alter“ wird nicht gesperrt", async () => {
    const q = await readFile(SKRIPT, "utf8");
    expect(q).toMatch(/norm\(alt\) == norm\(bn\)/);
    expect(q).toMatch(/v\.get\("kennung"\) != eigen/);
    expect(q).toMatch(/not z\.get\("eigen"\)/);
  });
});

/* W45 (unabhängiges Review E-8): L1–L4 ohne Server, über das Gerüst EINHEIT mit aufzeichnender Netzattrappe. */
describe.skipIf(!python && !ci)("zugaenge-erneuern.py – Review W45", () => {
  const LOESCHEN = "\x1b[2J\x1b[3J";

  it("L1: Strg-C oder EOF, während ein Geheimnis steht, leert den Bildschirm; Wiederaufnahmehinweis folgt", () => {
    for (const [fn, aufruf, fehler] of [
      ["schluessel_zeigen", `m.schluessel_zeigen("NEUER VERWALTERSCHLÜSSEL", "GEHEIM-WERT-0001")`, "KeyboardInterrupt"],
      ["geheimnis_zeigen", `m.geheimnis_zeigen("CENTRIC Verwalter neu", "GEHEIM-WERT-0001", "otpauth://totp/x?secret=GEHEIM-WERT-0001")`, "EOFError"],
      ["codes_zeigen", `m.codes_zeigen("CENTRIC Betreiber neu", ["GEHEIM-WERT-0001"])`, "KeyboardInterrupt"],
    ]) {
      const r = einheit(`
def frage(t):
    m.aus(t)
    raise ${fehler}()
m.frage = frage
def ablauf(start=None):
    m.Z["schritt"] = 5
    ${aufruf}
m.ablauf = ablauf
try:
    m.main()
except SystemExit as e:
    fertig(status=e.code)
`);
      const e = ergebnis(r);
      expect(e, fn + r.stdout + r.stderr).toBeTruthy();
      expect(e.status, fn).toBe(130);
      const aus = r.stdout.split("@@ERGEBNIS")[0];
      expect(aus.lastIndexOf(LOESCHEN), fn + JSON.stringify(aus)).toBeGreaterThan(aus.lastIndexOf("GEHEIM-WERT-0001"));
      expect(aus.slice(aus.lastIndexOf(LOESCHEN)), fn).toMatch(/Später mit Schritt 5\s+weitermachen/);
    }
  });

  it("L1: der Code (auch ein Wiederherstellungscode) wird verdeckt gelesen, nie mit Echo", () => {
    const r = einheit(`
def frage(t):
    raise RuntimeError("sichtbare Eingabe: " + t)
m.frage = frage
def verdeckt(t):
    m.aus(t)
    return "abcd-efgh-jklm-npqr"
m.verdeckt = verdeckt
fertig(code=m.code_holen("CENTRIC Verwalter neu", "die Prüfung"))
`);
    const e = ergebnis(r);
    expect(e, r.stdout + r.stderr).toBeTruthy();
    expect(e.code).toBe("ABCD-EFGH-JKLM-NPQR");
    expect(r.stdout.split("@@ERGEBNIS")[0]).not.toMatch(/abcd-efgh|ABCD-EFGH/i);
  });

  const NETZ = `
import http.server, threading, time
class H(http.server.BaseHTTPRequestHandler):
    def log_message(self, *a): pass
    def do_POST(self):
        art = os.environ["ART"]
        if art == "langsam": time.sleep(3)
        self.send_response(200)
        self.send_header("content-type", "text/html" if art == "html" else "application/json")
        self.end_headers()
        self.wfile.write(b"<html>Wartung</html>" if art == "html" else b"{}")
    do_GET = do_POST
srv = http.server.ThreadingHTTPServer(("127.0.0.1", 0), H)
threading.Thread(target=srv.serve_forever, daemon=True).start()
port = srv.server_address[1]
m.frage = lambda t: "1"
m.verdeckt = lambda t: "SYNTH-SCHLUESSEL-L2-0001"
`;

  it("L2: Netzfehler, TLS-Fehler, Zeitüberschreitung und 2xx ohne JSON brechen sauber ab, mit Wiederaufnahmehinweis, ohne Geheimnis", () => {
    /* TLS: https gegen einen Klartext-Server; abgewiesene Verbindung: geschlossener Port. Beide über main(). */
    for (const ziel of ["tls", "zu"]) {
      const r = einheit(NETZ + `
m.APP = "https://127.0.0.1:%d" % (port if "${ziel}" == "tls" else 9)
try:
    m.main()
except SystemExit as e:
    fertig(status=e.code)
`, { ART: "json" });
      const e = ergebnis(r);
      expect(e, ziel + r.stdout + r.stderr).toBeTruthy();
      expect(e.status, ziel).toBe(1);
      expect(r.stdout, ziel).toMatch(/ABBRUCH in Schritt 1/);
      expect(r.stdout, ziel).toMatch(/Netz/);
      expect(r.stdout, ziel).toMatch(/Später mit Schritt 1\s+weitermachen/);
      expect(r.stderr, ziel).not.toMatch(/Traceback/);
      expect(r.stdout + r.stderr, ziel).not.toContain("SYNTH-SCHLUESSEL-L2-0001");
    }
    /* 2xx ohne JSON und Zeitüberschreitung (Zeitlimit hier 1 s, Server antwortet nach 3 s). */
    for (const [art, muster] of [["html", /JSON/], ["langsam", /Zeit/]]) {
      const r = einheit(NETZ + `
m.APP = "http://127.0.0.1:%d" % port
m.ZEITLIMIT = 1
try:
    m.ablauf(1)
    fertig(abbruch=None)
except m.Abbruch as e:
    fertig(abbruch=str(e))
`, { ART: art });
      const e = ergebnis(r);
      expect(e, art + r.stdout + r.stderr).toBeTruthy();
      expect(e.abbruch, art).toMatch(muster);
      expect(e.abbruch, art).not.toContain("SYNTH-SCHLUESSEL-L2-0001");
    }
  });

  /* Gemeinsame Attrappe für Schritt 4, 7 und 8. */
  const ATTRAPPE = (o) => `
V = json.loads(${JSON.stringify(JSON.stringify(o.verwalter || []))})
for v in V: v["kennung"] = kenn(v.pop("schluessel"))
B = json.loads(${JSON.stringify(JSON.stringify(o.betreiber || []))})
STAND = json.loads(${JSON.stringify(JSON.stringify(o.stand || {}))})
m.code_holen = lambda e, z: "123456"
m.frage = lambda t: (m.aus(t), "sperren" if "sperren" in t else "ja")[1]
m.verdeckt = lambda t: (m.aus(t), ${JSON.stringify(o.alt || "")})[1]
def anmelden(r):
    if r.get("zweifaktorAktion") == "stand":
        return tuple(STAND.get(r["zugangscode"], [401, {}]))
    if r.get("zweifaktor"): return 200, {"token": "T"}
    return 401, {"zweifaktor": "erforderlich"}
def sperren(r):
    for z in B:
        if r.get("kennung") == z["kennung"]: z["gesperrt"] = True
    return 200, {"gesperrt": 1}
attrappe([
    ("POST", "/einrichten/zweifaktor", (200, {"nachweis": "N"})),
    ("GET", "/einrichten/verwalter", lambda r: (200, {"verwalter": V})),
    ("DELETE", "/einrichten/verwalter", (200, {"ok": True})),
    ("GET", "/einrichten/uebersicht", lambda r: (200, {"zugaenge": [{k: w for k, w in z.items() if k != "eigen"} for z in B]})),
    ("GET", "/einrichten/umgebung", (200, {"umgebung": {"ursprungsschluessel": True}})),
    ("GET", "/api/zugaenge-uebersicht", lambda r: (200, {"zugaenge": B})),
    ("POST", "/api/anmelden", anmelden),
    ("POST", "/api/zugang-sperren", sperren),
    ("POST", "/api/abmelden", (200, {})),
])
m.Z.update(json.loads(${JSON.stringify(JSON.stringify(o.z || {}))}))
try:
    m.schritt${o.schritt}()
    fertig(abbruch=None)
except m.Abbruch as e:
    fertig(abbruch=str(e))
`;
  const VA = { schluessel: "ALT-VERW-ALTE-R001", name: "CENTRIC Hauptverwalter 2", angelegt: "2026-09-01T10:00:00.000Z", zweifaktor: true, gesperrt: false };
  const VN = { schluessel: "NEU-VERW-NEUE-R001", name: "Verwalter 2026-12-04", angelegt: "2026-12-04T10:00:00.000Z", zweifaktor: true, gesperrt: false };
  const BA = { kennung: "aaaaaaaa", rolle: "betreiber", demo: false, name: "Betreiberkonsole", angelegt: "2026-09-14T20:48:55.000Z", gesperrt: false };
  const BN = { kennung: "bbbbbbbb", rolle: "betreiber", demo: false, name: "Betreiber 2026-12-04", angelegt: "2026-12-04T10:05:00.000Z", gesperrt: false };
  const DEMO = { kennung: "dddddddd", rolle: "betreiber", demo: true, name: "Demo betreiber", angelegt: "2026-12-04T11:00:00.000Z", gesperrt: false };

  it("L3: Schritt 4 sperrt nicht, wenn der eingegebene „neue“ Schlüssel nicht der zuletzt ausgestellte ist", () => {
    const r = einheit(ATTRAPPE({ schritt: 4, verwalter: [VA, VN], z: { vn: VA.schluessel } }));
    const e = ergebnis(r);
    expect(e, r.stdout + r.stderr).toBeTruthy();
    expect(e.abbruch, r.stdout).toMatch(/nicht der zuletzt/);
    expect(e.anfragen.filter((a) => a.methode === "DELETE")).toHaveLength(0);
    /* Gegenprobe: mit dem neuen Schlüssel wird der alte gesperrt. */
    const g = ergebnis(einheit(ATTRAPPE({ schritt: 4, verwalter: [VA, VN], z: { vn: VN.schluessel } })));
    expect(g.abbruch).toBeNull();
    expect(g.anfragen.filter((a) => a.methode === "DELETE")).toHaveLength(1);
  });

  it("L3: Schritt 7 sperrt nicht, wenn der angemeldete „neue“ Betreibercode nicht der zuletzt ausgestellte ist", () => {
    const r = einheit(ATTRAPPE({ schritt: 7, betreiber: [{ ...BA, eigen: true }, { ...BN, eigen: false }],
      stand: { "NEU-BETR-EIBE-R001": [200, { aktiv: true }] }, alt: "NEU-BETR-EIBE-R001", z: { bn: "ALT-BETR-EIBE-R001" } }));
    const e = ergebnis(r);
    expect(e, r.stdout + r.stderr).toBeTruthy();
    expect(e.abbruch, r.stdout).toMatch(/nicht der zuletzt/);
    expect(e.anfragen.filter((a) => a.pfad === "/api/zugang-sperren")).toHaveLength(0);
  });

  it("L3: Schritt 8 meldet nur JA, wenn der verbleibende Zugang der neue ist", () => {
    /* Vertauscht: der neue Verwalterschlüssel und der neue Betreibercode sind gesperrt, die alten blieben. */
    const r = einheit(ATTRAPPE({ schritt: 8, verwalter: [VA, { ...VN, gesperrt: true }],
      betreiber: [BA, { ...BN, gesperrt: true }, DEMO], stand: { "ALT-BETR-EIBE-R001": [200, { aktiv: true }] },
      z: { vn: VA.schluessel, bn: "ALT-BETR-EIBE-R001" } }));
    const e = ergebnis(r);
    expect(e, r.stdout + r.stderr).toBeTruthy();
    expect(r.stdout).toMatch(/NEIN Verwalter/);
    expect(r.stdout).toMatch(/NEIN Betreiber/);
    expect(e.abbruch).toMatch(/Kontrolle nicht bestanden/);
    /* Gegenprobe: richtig erneuert. */
    const g = einheit(ATTRAPPE({ schritt: 8, verwalter: [{ ...VA, gesperrt: true }, VN],
      betreiber: [{ ...BA, gesperrt: true }, BN, DEMO], stand: { "NEU-BETR-EIBE-R001": [200, { aktiv: true }] },
      z: { vn: VN.schluessel, bn: "NEU-BETR-EIBE-R001" } }));
    expect(g.stdout).toMatch(/JA +Verwalter: 1 aktiv/);
    expect(g.stdout).toMatch(/JA +Betreiber \(demo-schau\): 1 aktiv/);
    expect(ergebnis(g).abbruch).toBeNull();
  });

  it("L4: Schritt 7 schickt nie einen eingegebenen Code zum Sperren; gesperrt werden nur Betreibercodes im Betreiberraum", () => {
    const sperrAnfragen = (e) => e.anfragen.filter((a) => a.pfad === "/api/zugang-sperren");
    /* Versehentlich ein Leitungscode eines Kunden eingefügt (meldet sich mit „stand“ als aktiv). */
    const r = einheit(ATTRAPPE({ schritt: 7, betreiber: [BA, { ...BN, eigen: true }, DEMO],
      stand: { "KUND-ENLE-ITUN-G001": [200, { aktiv: false, ausstehend: false }] }, alt: "KUND-ENLE-ITUN-G001",
      z: { bn: "NEU-BETR-EIBE-R001" } }));
    const e = ergebnis(r);
    expect(e, r.stdout + r.stderr).toBeTruthy();
    expect(e.abbruch, r.stdout).toMatch(/gilt noch/);
    for (const a of sperrAnfragen(e)) {
      expect(a.rumpf.code, JSON.stringify(a)).toBeUndefined();
      expect(a.rumpf.kennung).toBe(BA.kennung);
    }
    /* Ein Code ohne zweiten Faktor (etwa Mitarbeiter, „stand“ → 400): kein Betreibercode, nichts gesperrt. */
    const mi = ergebnis(einheit(ATTRAPPE({ schritt: 7, betreiber: [BA, { ...BN, eigen: true }],
      stand: { "MITA-RBEI-TERX-0001": [400, { fehler: "Einen zweiten Faktor gibt es nur für …" }] }, alt: "MITA-RBEI-TERX-0001",
      z: { bn: "NEU-BETR-EIBE-R001" } })));
    expect(mi.abbruch).toMatch(/kein Betreibercode/);
    expect(sperrAnfragen(mi)).toHaveLength(0);
    /* Der richtige alte Code: gesperrt über seine Kennung, danach meldet er sich nicht mehr (403). */
    const g = einheit(ATTRAPPE({ schritt: 7, betreiber: [BA, { ...BN, eigen: true }, DEMO],
      stand: { "ALT-BETR-EIBE-R001": [200, { aktiv: true }] }, alt: "ALT-BETR-EIBE-R001", z: { bn: "NEU-BETR-EIBE-R001" } })
      .replace("def sperren(r):", "def sperren(r):\n    STAND['ALT-BETR-EIBE-R001'] = [403, {}]"));
    const ge = ergebnis(g);
    expect(ge, g.stdout + g.stderr).toBeTruthy();
    expect(ge.abbruch, g.stdout).toBeNull();
    expect(g.stdout).toMatch(/Alter Betreibercode gesperrt/);
    expect(sperrAnfragen(ge).map((a) => a.rumpf)).toEqual([{ kennung: BA.kennung }]);
  });
});
