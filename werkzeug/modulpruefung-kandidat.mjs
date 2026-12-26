/* ==========================================================================
   W236 — MODULPRÜFUNG GEGEN EINEN KANDIDATEN, VOR DER AUSLIEFERUNG, OHNE BETREIBERGEHEIMNISSE
   (E-DEPLOY-1 §5 Schritt 1; Ablauf und Grenzen: docs/acc45/MODULPRUEFUNG-ABLAUF.md §7)

     node werkzeug/modulpruefung-kandidat.mjs [--commit <sha>] [--ergebnis datei.json]

   KANDIDAT ist genau der Commit <sha> (Vorgabe HEAD), nie der Arbeitsbaum: `git archive` in ein Wegwerfverzeichnis,
   Datei für Datei gegen den Baum des Commits verglichen, ohne .env-Dateien und .npmrc; ein Kandidat mit symbolischen
   Links (git-Modus 120000) wird vollständig abgewiesen; `npm ci` nur nach dessen package-lock.
   PRÜFWERKZEUG ist der aufrufende Checkout (werkzeug/, dessen server/lib und src), nicht der Kandidat.
   Oberfläche und server.mjs (NODE_ENV=production) kommen aus dem Kandidaten; leere Ablage, zufälliger Verwalterschlüssel
   und Pfeffer, bereinigte Umgebung. Bau, Server und Prüfung laufen in einem Netzraum nur mit loopback (unshare; oder der
   Aufrufer ist schon abgeschottet). Nur `npm ci` davor lädt Pakete aus der öffentlichen Registry, ohne Paketskripte.

   FAIL-CLOSED: grün (Exit 0) nur, wenn JEDE Prüfung aus PFLICHT bestanden hat. Fehlt eine, wurde sie übersprungen oder
   weicht die Tabelle ab, ist das Ergebnis rot (Exit 1). Falscher Aufruf: Exit 2. Es gibt kein Argument für ein Ziel
   und keinen Schalter, der eine Prüfung abschaltet. Der Server wird nur über seine öffentliche API bedient (einzige
   Ausnahme wie in W64: Konto und Faktor direkt in der Wegwerf-Ablage).
   Letzte Zeile der Ausgabe: `ABNAHME <JSON>`; dasselbe JSON steht in --ergebnis. --ergebnis ersetzt nur Dateien, die
   dieses Werkzeug selbst geschrieben hat; eine solche alte Datei wird auch bei Exit 2 entfernt.

   PFLICHT BEI ÄNDERUNG an diesem Werkzeug (samt dem, was es aus werkzeug/ aufruft), am Server (server.mjs, server/)
   oder am Lockfile (package-lock.json): ein echter Lauf `W236_ECHT=1 npx vitest run pruefungen/w236-modulpruefung-kandidat.test.js`.
   Der Testlauf ohne W236_ECHT=1 belegt den Lauf nicht.
   ========================================================================== */
import { spawn, execFileSync } from "node:child_process";
import { createHash, randomBytes } from "node:crypto";
import { existsSync, lstatSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createServer } from "node:net";
import { networkInterfaces, tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const SELBST = fileURLToPath(import.meta.url);
const WURZEL = path.resolve(path.dirname(SELBST), "..");
const INNEN = "--innen";
const FRIST_MS = 25 * 60 * 1000;
export const KENNUNG = "modulpruefung-kandidat";
const REGISTRY = "https://registry.npmjs.org/";

/* Fest hier hinterlegt, nicht aus dem Kandidaten gelesen: Fällt dort ein Modul oder eine Prüfung weg, ist das rot. */
export const MODULE = Object.freeze(["posten", "wachbuch", "objektbericht", "bereichsplan", "pflegequal", "bereitschaftsdienst",
  "geteilterdienst", "funktionsdienst", "rotation", "anlagen", "maschinenqual", "kontimodelle",
  "tourenplan", "lagerwellen", "revierkontrolle", "wechselschicht"]);
export const SPALTEN = Object.freeze(["Paket", "Aus vorher", "Rollen", "Einschalten", "Daten", "Sicht", "Isolation", "Ausschalten", "Maske"]);
/** Die einzigen zulässigen „übersprungen“: Module ohne eigene Moduldaten. */
export const OHNE_DATEN = Object.freeze(["objektbericht", "kontimodelle"]);
export const VORBEREITUNG = 41;
export const PFLICHT = Object.freeze(["werkzeugstand", "kandidat", "abhaengigkeiten", "netzsperre", "bau", "serverstart", "ohne_anmeldung",
  "verwalter_falsch", "verwalter_ohne_faktor", "betreiber_ohne_faktor", "modulpruefung", "server_beendet", "aufgeraeumt"]);

/** Ausgabe von modulpruefung.mjs auswerten. Alles Unerwartete ist ein Mangel. */
export function bewerten(ausgabe, exitCode) {
  const maengel = [];
  if (exitCode !== 0) maengel.push(`Exitcode ${exitCode}`);
  const zeilen = String(ausgabe).split("\n");
  const tabelle = {};
  for (const id of MODULE) {
    const treffer = zeilen.filter((z) => z.startsWith(`${id} `));
    const zellen = treffer.length === 1 ? treffer[0].trim().split(/\s+/).slice(1) : [];
    if (zellen.length !== SPALTEN.length) { maengel.push(`${id}: Tabellenzeile fehlt oder ist unvollständig`); continue; }
    tabelle[id] = Object.fromEntries(SPALTEN.map((s, i) => [s, zellen[i]]));
    for (const s of SPALTEN) {
      const soll = s === "Daten" && OHNE_DATEN.includes(id) ? "übersprungen" : "bestanden";
      if (tabelle[id][s] !== soll) maengel.push(`${id} · ${s}: ${tabelle[id][s]} statt ${soll}`);
    }
  }
  const kopf = zeilen.find((z) => z.startsWith("Modul "));
  if (!kopf || kopf.trim().split(/\s{2,}/).slice(1).join("|") !== SPALTEN.join("|")) maengel.push("Spalten der Tabelle weichen ab");
  let summe = null;
  const e = zeilen.filter((z) => z.startsWith("ERGEBNIS "));
  try { if (e.length === 1) summe = JSON.parse(e[0].slice("ERGEBNIS ".length)); } catch { /* unten */ }
  const sollSumme = { bestanden: MODULE.length * SPALTEN.length - OHNE_DATEN.length, fehlgeschlagen: 0,
    uebersprungen: OHNE_DATEN.length, vorbereitungFehlgeschlagen: 0 };
  if (JSON.stringify(summe) !== JSON.stringify(sollSumme)) maengel.push(`Summenzeile fehlt oder weicht ab: ${JSON.stringify(summe)}`);
  if (!zeilen.includes(`Vorbereitung: ${VORBEREITUNG} bestanden · 0 fehlgeschlagen`)) maengel.push(`Vorbereitung nicht ${VORBEREITUNG}/0`);
  if (!zeilen.some((z) => z.trim().startsWith("Betreiberzugang der Prüfung gesperrt"))) maengel.push("Prüfzugang nicht als gesperrt gemeldet");
  return { ok: maengel.length === 0, maengel, summe, tabelle };
}

/** Gesamturteil: jede Pflichtprüfung genau mit ok === true. */
export const gruen = (pruefungen) => PFLICHT.every((n) => pruefungen[n] && pruefungen[n].ok === true);

const abgeschottet = () => Object.values(networkInterfaces()).flat().every((a) => a && a.internal);

/** Umgebung der Kindprozesse: nichts wird geerbt außer PATH — keine Schlüssel, Webhooks oder Schalter des Aufrufers. */
const reineUmgebung = (arbeit, zusatz = {}) => ({ PATH: process.env.PATH, HOME: path.join(arbeit, "heim"),
  TMPDIR: path.join(arbeit, "tmp"), ...zusatz });

/* ------------------------------- Innen ---------------------------------- */

async function innen(arbeit) {
  const pruefungen = {};
  const merke = (name, ok, detail = "") => {
    pruefungen[name] = { ok: ok === true, ...(ok !== true && detail ? { detail: String(detail).slice(0, 2000) } : {}) };
    console.log(`  ${ok === true ? "BESTANDEN     " : "FEHLGESCHLAGEN"}  ${name}${ok === true || !detail ? "" : ` — ${String(detail).slice(0, 300)}`}`);
    writeFileSync(path.join(arbeit, "innen.json"), JSON.stringify(pruefungen));
    return ok === true;
  };
  const kinder = new Set();
  const starte = (args, env, cwd) => {
    const k = spawn(process.execPath, args, { cwd, env, stdio: ["ignore", "pipe", "pipe"] });
    kinder.add(k);
    k.aus = "";
    k.stdout.on("data", (d) => { k.aus += d; });
    k.stderr.on("data", (d) => { k.aus += d; });
    k.ende = new Promise((ok) => { k.on("close", (code) => { kinder.delete(k); ok(code); }); k.on("error", () => { kinder.delete(k); ok(-1); }); });
    return k;
  };
  process.on("exit", () => { for (const k of kinder) k.kill("SIGKILL"); });

  /* Im eigenen Netzraum ist loopback anfangs aus. */
  try { execFileSync("ip", ["link", "set", "lo", "up"], { stdio: "ignore" }); } catch { /* schon an bzw. ohne Recht */ }
  if (!merke("netzsperre", abgeschottet(), "Es gibt eine Netzschnittstelle außer loopback")) return;

  const quelle = path.join(arbeit, "quelle");
  const dist = path.join(arbeit, "dist");
  const daten = path.join(arbeit, "daten");
  const zustand = path.join(arbeit, "zustand");
  for (const d of ["daten", "zustand"]) mkdirSync(path.join(arbeit, d), { mode: 0o700 });

  const vite = path.join(quelle, "node_modules", "vite", "bin", "vite.js");
  const bau = starte([vite, "build", "--outDir", dist, "--emptyOutDir"], reineUmgebung(arbeit,
    { NODE_ENV: "production", VITE_ANWENDUNG_URL: "http://127.0.0.1", VITE_KONTAKT_MAIL: "pruefung@example.invalid" }), quelle);
  const bauCode = await bau.ende;
  if (!merke("bau", bauCode === 0 && existsSync(path.join(dist, "index.html")), bau.aus.slice(-1500))) return;

  const ADMIN = randomBytes(32).toString("hex");
  const PFEFFER = randomBytes(32).toString("hex");
  const schwaerzen = (s) => String(s).split(ADMIN).join("[geschwärzt]").split(PFEFFER).join("[geschwärzt]");
  const port = await new Promise((ok) => { const s = createServer(); s.listen(0, "127.0.0.1", () => { const p = s.address().port; s.close(() => ok(p)); }); });
  const basis = `http://127.0.0.1:${port}`;
  const ablage = { CENTRIC_DATEN: daten, CENTRIC_ZUSTAND: zustand, CENTRIC_ABLAGE: "dateien", CENTRIC_PFEFFER: PFEFFER };
  const server = starte(["server.mjs"], reineUmgebung(arbeit,
    { ...ablage, CENTRIC_LAUSCHADRESSE: "127.0.0.1", PORT: String(port), CENTRIC_STATIK: dist, CENTRIC_ADMIN: ADMIN, NODE_ENV: "production" }), quelle);
  let oben = false;
  for (let i = 0; i < 300 && server.exitCode === null && !oben; i++) {
    try { oben = (await fetch(`${basis}/gesund`, { signal: AbortSignal.timeout(2000) })).status === 200; } catch { /* startet */ }
    if (!oben) await new Promise((r) => setTimeout(r, 200));
  }
  try {
    if (!merke("serverstart", oben && server.exitCode === null, schwaerzen(server.aus.slice(-1500)))) return;

    /* Abweisungen am Kandidaten selbst, ohne den Faktor-Vorlauf: Anmeldung und zweiter Faktor sind nicht gelockert. */
    const rufe = async (pfad, rumpf) => {
      const a = await fetch(`${basis}${pfad}`, { redirect: "manual", signal: AbortSignal.timeout(30000),
        ...(rumpf ? { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(rumpf) } : {}) });
      let d = {}; try { d = await a.json(); } catch { /* kein JSON */ }
      return { status: a.status, d: d || {} };
    };
    const abgewiesen = async (name, soll, tun) => {
      try { const r = await tun(); merke(name, soll(r), `Status ${r.status}`); }
      catch (f) { merke(name, false, schwaerzen(f.message)); }
    };
    const ohneZugang = (r) => !r.d.zugangscode && !r.d.token;
    const einrichten = (verwaltung) => rufe("/einrichten", { verwaltung, name: "ZZ-ABNAHME", bestand: "neu", rolle: "betreiber", person: null, betrieb: 0 });
    await abgewiesen("ohne_anmeldung", (r) => r.status === 401, () => rufe("/api/bestand"));
    await abgewiesen("verwalter_falsch", (r) => (r.status === 401 || r.status === 403) && ohneZugang(r), () => einrichten(randomBytes(32).toString("hex")));
    await abgewiesen("verwalter_ohne_faktor", (r) => r.status === 403 && r.d.zweifaktor === "einrichten" && ohneZugang(r), () => einrichten(ADMIN));
    await abgewiesen("betreiber_ohne_faktor", (r) => r.status === 403 && r.d.zweifaktor === "einrichten" && ohneZugang(r), async () => {
      Object.assign(process.env, ablage);
      const { getStore } = await import("../server/lib/ablage.mjs");
      const { kontoSchreiben } = await import("../server/lib/konten.mjs");
      const { ablageSchluessel } = await import("../server/lib/codes.mjs");
      const code = "W236-ABNA-HMEX";
      await kontoSchreiben(getStore({ name: "centric", consistency: "strong" }), ablageSchluessel(code),
        { name: "ZZ-ABNAHME", bestand: "zz-abnahme", rolle: "betreiber", person: null, betrieb: 0, mandantId: null, angelegt: new Date().toISOString() });
      return rufe("/api/anmelden", { zugangscode: code });
    });

    const lauf = starte(["werkzeug/modulpruefung.mjs", "--basis", basis, "--zustand", path.join(arbeit, "raeume.json"), "--quelle", quelle],
      reineUmgebung(arbeit, { ...ablage, CENTRIC_ADMIN: ADMIN }), WURZEL);
    const code = await lauf.ende;
    process.stdout.write(schwaerzen(lauf.aus));
    const b = bewerten(lauf.aus, code);
    merke("modulpruefung", b.ok, schwaerzen(b.maengel.slice(0, 12).join(" | ")));
    writeFileSync(path.join(arbeit, "modulpruefung.json"), JSON.stringify({ summe: b.summe, tabelle: b.tabelle, maengel: b.maengel.map(schwaerzen) }));
  } finally {
    const lief = server.exitCode === null && server.signalCode === null;
    server.kill("SIGTERM");
    const hart = setTimeout(() => server.kill("SIGKILL"), 60000);
    await server.ende;
    clearTimeout(hart);
    /* Rot auch, wenn der Server während der Prüfung von selbst endete. */
    if (oben) merke("server_beendet", lief, "Server endete während der Prüfung");
  }
}

/* ------------------------------ Kandidat -------------------------------- */

/** git ohne geerbte GIT_*-Variablen, ohne Benutzer- und Systemkonfiguration, ohne replace-Objekte. */
const gitUmgebung = () => ({ PATH: process.env.PATH, GIT_CONFIG_NOSYSTEM: "1", GIT_CONFIG_GLOBAL: "/dev/null",
  GIT_NO_REPLACE_OBJECTS: "1", GIT_ATTR_NOSYSTEM: "1", GIT_OPTIONAL_LOCKS: "0" });
const git = (repo, ...args) => execFileSync("git", ["-c", "core.attributesFile=/dev/null", ...args],
  { cwd: repo, env: gitUmgebung(), maxBuffer: 1 << 29, stdio: ["ignore", "pipe", "pipe"] });

/** Genau den Commit nach `ziel`: git archive, dann Datei für Datei gegen dessen Baum (auch export-ignore/-subst und
    Zeilenendenumwandlung fallen so auf). Danach ohne .env-Dateien und .npmrc. Wirft bei jeder Abweichung und, vor dem
    Entpacken, bei jedem symbolischen Link im Baum (git-Modus 120000), gleich wohin er zeigt. */
export function kandidatHolen(repo, sha, ziel) {
  const soll = new Map(git(repo, "ls-tree", "-r", "-z", "--full-tree", sha).toString("utf8").split("\0").filter(Boolean).map((z) => {
    const [kopf, name] = [z.slice(0, z.indexOf("\t")), z.slice(z.indexOf("\t") + 1)];
    const [modus, art, id] = kopf.split(" ");
    return [name, { modus, art, id }];
  }));
  const verweis = [...soll].find(([, e]) => e.modus === "120000");
  if (verweis) throw new Error(`${verweis[0]}: symbolischer Link (git-Modus 120000) im Kandidaten ist nicht zulässig`);
  mkdirSync(ziel, { recursive: true });
  const tar = `${ziel}.tar`;
  git(repo, "archive", "--format=tar", `--output=${tar}`, sha);
  execFileSync("tar", ["-xf", tar, "-C", ziel], { env: { PATH: process.env.PATH } });
  rmSync(tar, { force: true });
  const ist = [];
  const gehe = (rel) => {
    for (const e of readdirSync(path.join(ziel, rel), { withFileTypes: true })) {
      const r = rel ? `${rel}/${e.name}` : e.name;
      if (e.isDirectory()) gehe(r); else ist.push(r);
    }
  };
  gehe("");
  const algo = sha.length === 64 ? "sha256" : "sha1";
  for (const [name, { art, id }] of soll) {
    if (art !== "blob") throw new Error(`${name}: ${art} wird nicht unterstützt`);
    const datei = path.join(ziel, name);
    let inhalt;
    try { inhalt = readFileSync(datei); }
    catch { throw new Error(`${name}: fehlt im Archiv`); }
    if (createHash(algo).update(`blob ${inhalt.length}\0`).update(inhalt).digest("hex") !== id) throw new Error(`${name}: weicht vom Commit ab`);
  }
  if (ist.length !== soll.size) throw new Error("Archiv enthält Dateien, die nicht im Commit stehen");
  for (const r of ist) if (/^(\.env|\.npmrc$)/.test(path.basename(r))) rmSync(path.join(ziel, r), { force: true });
  return soll.size;
}

/** Nur Pakete aus der öffentlichen Registry mit Prüfsumme (keine git-, file- oder Fremdquellen). */
export function lockMaengel(lock) {
  const pakete = lock && lock.packages;
  if (!pakete || !pakete[""]) return ["package-lock.json ohne „packages“"];
  return Object.entries(pakete).filter(([n, e]) => n && !e.inBundle
    && !(n.startsWith("node_modules/") && String(e.resolved || "").startsWith(REGISTRY) && /^sha(1|256|384|512)-/.test(e.integrity || "")))
    .map(([n]) => n).slice(0, 10);
}

/* ------------------------------- Außen ---------------------------------- */

/** Eigene Ergebnisdatei? Nur eine gewöhnliche Datei mit unserer Kennung. */
export function eigeneErgebnisdatei(datei) {
  try { return lstatSync(datei).isFile() && JSON.parse(readFileSync(datei, "utf8")).werkzeug === KENNUNG; } catch { return false; }
}
const vorhanden = (datei) => { try { lstatSync(datei); return true; } catch { return false; } };

async function aussen(argv) {
  /* Zuerst, vor jeder Prüfung des Aufrufs: Kein altes eigenes Ergebnis darf stehen bleiben (auch nicht bei Exit 2). */
  argv.forEach((a, i) => {
    const w = a === "--ergebnis" ? argv[i + 1] : a.startsWith("--ergebnis=") ? a.slice("--ergebnis=".length) : null;
    if (w && eigeneErgebnisdatei(path.resolve(w))) rmSync(path.resolve(w), { force: true });
  });
  const wahl = {};
  for (let i = 0; i < argv.length; i += 2) {
    const [n, w] = [argv[i], argv[i + 1]];
    if (!["--ergebnis", "--commit"].includes(n) || !w || w.startsWith("--") || wahl[n] || (n === "--commit" && !/^[0-9a-f]{7,64}$/.test(w))) {
      /* Nie den Wert wiederholen. Ein Ziel (--basis, URL) gibt es hier nicht. */
      console.error("modulpruefung-kandidat: nur [--commit <sha>] [--ergebnis datei.json]; geprüft wird ausschließlich lokal.");
      return 2;
    }
    wahl[n] = w;
  }
  const ziel = wahl["--ergebnis"] ? path.resolve(wahl["--ergebnis"]) : null;
  if (ziel && vorhanden(ziel)) {
    console.error("modulpruefung-kandidat: --ergebnis zeigt auf eine fremde Datei; sie wird nicht überschrieben.");
    return 2;
  }

  const beginn = new Date().toISOString();
  const pruefungen = {};
  const merke = (name, ok, detail = "") => {
    pruefungen[name] = { ok: ok === true, ...(ok !== true && detail ? { detail: String(detail).slice(0, 2000) } : {}) };
    console.log(`  ${ok === true ? "BESTANDEN     " : "FEHLGESCHLAGEN"}  ${name}${ok === true || !detail ? "" : ` — ${String(detail).slice(0, 300)}`}`);
    return ok === true;
  };

  const arbeit = mkdtempSync(path.join(tmpdir(), "centric-kandidat-"));
  const quelle = path.join(arbeit, "quelle");
  for (const d of ["heim", "tmp"]) mkdirSync(path.join(arbeit, d), { mode: 0o700 });
  let kind = null;
  let abbruch = null;
  const toetenGruppe = () => { if (kind && kind.pid) { try { process.kill(-kind.pid, "SIGKILL"); } catch { /* schon weg */ } } };
  /* Eigene Prozessgruppe je Kind: trifft es samt Nachkommen und sonst niemanden. */
  const toeten = (grund) => { abbruch = abbruch || grund; toetenGruppe(); };
  const starte = (befehl, optionen) => new Promise((ok) => {
    if (abbruch) { ok(-1); return; }
    kind = spawn(befehl[0], befehl.slice(1), { detached: true, stdio: "inherit", ...optionen });
    kind.on("close", (c) => { toetenGruppe(); kind = null; ok(c); });
    kind.on("error", () => ok(-1));
  });
  const signale = ["SIGINT", "SIGTERM", "SIGHUP"].map((s) => { const f = () => toeten(s); process.on(s, f); return [s, f]; });
  const uhr = setTimeout(() => toeten("Frist überschritten"), FRIST_MS);

  let commit = null;
  let werkzeugCommit = null;
  let innenCode = null;
  try {
    try {
      werkzeugCommit = git(WURZEL, "rev-parse", "HEAD").toString().trim();
      const schmutz = git(WURZEL, "status", "--porcelain", "--", "werkzeug", "server", "src").toString().trim();
      merke("werkzeugstand", !schmutz, `Prüfwerkzeug nicht sauber: ${schmutz.split("\n").length} Datei(en) in werkzeug/, server/, src/`);
    } catch { merke("werkzeugstand", false, "Stand des Prüfwerkzeugs nicht feststellbar (git)"); }
    let geholt = false;
    try {
      commit = git(WURZEL, "rev-parse", "--verify", "--quiet", "--end-of-options", `${wahl["--commit"] || "HEAD"}^{commit}`).toString().trim();
      console.log(`Modulprüfung Kandidat ${commit} — lokal, Wegwerf-Ablage; Prüfwerkzeug ${werkzeugCommit}`);
      kandidatHolen(WURZEL, commit, quelle);
      geholt = merke("kandidat", true);
    } catch (f) { merke("kandidat", false, commit ? f.message : "Commit unbekannt"); }

    let installiert = false;
    if (geholt) {
      let maengel;
      try { maengel = lockMaengel(JSON.parse(readFileSync(path.join(quelle, "package-lock.json"), "utf8"))); }
      catch { maengel = ["package-lock.json fehlt oder ist unlesbar"]; }
      if (maengel.length) merke("abhaengigkeiten", false, `nicht aus der Registry bzw. ohne Prüfsumme: ${maengel.join(", ")}`);
      else {
        const c = await starte(["npm", "ci", "--ignore-scripts", "--no-audit", "--no-fund", `--registry=${REGISTRY}`,
          "--userconfig=/dev/null", `--globalconfig=${path.join(arbeit, "keine-npmrc")}`, `--cache=${path.join(arbeit, "npm-cache")}`],
        { cwd: quelle, env: reineUmgebung(arbeit) });
        installiert = merke("abhaengigkeiten", c === 0, `npm ci endete mit ${c}`);
      }
    }

    if (installiert) {
      const knoten = [process.execPath, SELBST, INNEN, arbeit];
      const befehl = abgeschottet() ? knoten : ["unshare", "--user", "--map-root-user", "--net", "--pid", "--fork", "--kill-child", "--", ...knoten];
      innenCode = await starte(befehl, { cwd: WURZEL, env: { PATH: process.env.PATH } });
    }
  } finally {
    clearTimeout(uhr);
    toetenGruppe();
  }
  const lies = (n) => { try { return JSON.parse(readFileSync(path.join(arbeit, n), "utf8")); } catch { return null; } };
  Object.assign(pruefungen, lies("innen.json") || {});
  const modul = lies("modulpruefung.json");
  try { rmSync(arbeit, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }); } catch { /* unten */ }
  pruefungen.aufgeraeumt = { ok: !existsSync(arbeit) };
  for (const [s, f] of signale) process.removeListener(s, f);
  for (const n of PFLICHT) if (!pruefungen[n]) pruefungen[n] = { ok: false, detail: "nicht ausgeführt" };

  const ok = gruen(pruefungen) && innenCode === 0 && !abbruch;
  const ergebnis = { werkzeug: KENNUNG, format: 2, gruen: ok, commit, werkzeugCommit, node: process.version, beginn, ende: new Date().toISOString(),
    ...(abbruch ? { abbruch } : {}), ...(innenCode === 0 || innenCode === null ? {} : { innenExit: innenCode }), pruefungen, modulpruefung: modul,
    nichtBelegt: ["Container-Image und Node-Fassung des Bildes", "Produktivdaten, Migration, .env-Schalter, Proxy/TLS/Härtung",
      "Mail, Push und andere Außenwege", "Bedienung im Browser", "Schutz vor einem böswilligen Kandidaten (gleicher Benutzer; nur Netz gesperrt)"] };
  const json = JSON.stringify(ergebnis);
  /* "wx": Was inzwischen dort liegt, wird nicht überschrieben (der Lauf endet dann mit Fehler). */
  if (ziel) writeFileSync(ziel, `${json}\n`, { flag: "wx" });
  console.log(`ABNAHME ${json}`);
  return ok ? 0 : 1;
}

if (process.argv[1] && path.resolve(process.argv[1]) === SELBST) {
  const argv = process.argv.slice(2);
  if (argv[0] === INNEN) {
    /* Nur vom Außenteil aufgerufen; die Netzsperre wird innen trotzdem selbst geprüft. */
    innen(argv[1]).then(() => process.exit(0), (f) => { console.error(`modulpruefung-kandidat: ${f.message}`); process.exit(1); });
  } else {
    aussen(argv).then((c) => { process.exitCode = c; }, (f) => { console.error(`modulpruefung-kandidat: ${f.message}`); process.exitCode = 1; });
  }
}
