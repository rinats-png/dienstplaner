/* ==========================================================================
   W236 — MODULPRÜFUNG GEGEN EINEN KANDIDATEN, VOR DER AUSLIEFERUNG, OHNE BETREIBERGEHEIMNISSE
   (E-DEPLOY-1 §5 Schritt 1; Ablauf und Grenzen: docs/acc45/MODULPRUEFUNG-ABLAUF.md §7)

     node werkzeug/modulpruefung-kandidat.mjs [--ergebnis datei.json] [--commit <sha>]

   Kandidat ist der Quellstand, in dem diese Datei liegt: Oberfläche in ein Wegwerfverzeichnis gebaut, server.mjs mit
   NODE_ENV=production, leere Ablage, zufälliger Verwalterschlüssel und Pfeffer, bereinigte Umgebung. Alles läuft in
   einem Netzraum nur mit loopback (unshare; oder der Aufrufer ist schon abgeschottet, etwa `--network none`). Dagegen
   läuft unverändert werkzeug/modulpruefung.mjs.

   FAIL-CLOSED: grün (Exit 0) nur, wenn JEDE Prüfung aus PFLICHT bestanden hat. Fehlt eine, wurde sie übersprungen oder
   weicht die Tabelle ab, ist das Ergebnis rot (Exit 1). Falscher Aufruf: Exit 2. Es gibt kein Argument für ein Ziel
   und keinen Schalter, der eine Prüfung abschaltet. Der Server wird nur über seine öffentliche API bedient (einzige
   Ausnahme wie in W64: Konto und Faktor des Verwalters direkt in der Wegwerf-Ablage).
   Letzte Zeile der Ausgabe: `ABNAHME <JSON>`; dasselbe JSON steht in --ergebnis.
   ========================================================================== */
import { spawn, execFileSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createServer } from "node:net";
import { networkInterfaces, tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const SELBST = fileURLToPath(import.meta.url);
const WURZEL = path.resolve(path.dirname(SELBST), "..");
const INNEN = "--innen";
const FRIST_MS = 20 * 60 * 1000;

/* Fest hier hinterlegt, nicht aus dem Kandidaten gelesen: Fällt dort ein Modul oder eine Prüfung weg, ist das rot. */
export const MODULE = Object.freeze(["posten", "wachbuch", "objektbericht", "bereichsplan", "pflegequal", "bereitschaftsdienst",
  "geteilterdienst", "funktionsdienst", "rotation", "anlagen", "maschinenqual", "kontimodelle"]);
export const SPALTEN = Object.freeze(["Paket", "Aus vorher", "Rollen", "Einschalten", "Daten", "Sicht", "Isolation", "Ausschalten", "Maske"]);
/** Die einzigen zulässigen „übersprungen“: Module ohne eigene Moduldaten. */
export const OHNE_DATEN = Object.freeze(["objektbericht", "kontimodelle"]);
export const VORBEREITUNG = 25;
export const PFLICHT = Object.freeze(["quellstand", "abhaengigkeiten", "netzsperre", "bau", "serverstart", "ohne_anmeldung",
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
  const starte = (args, env) => {
    const k = spawn(process.execPath, args, { cwd: WURZEL, env, stdio: ["ignore", "pipe", "pipe"] });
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

  const dist = path.join(arbeit, "dist");
  const daten = path.join(arbeit, "daten");
  const zustand = path.join(arbeit, "zustand");
  for (const d of ["heim", "tmp", "daten", "zustand"]) mkdirSync(path.join(arbeit, d), { mode: 0o700 });

  /* Abhängigkeiten: installierte Fassungen = package-lock (sonst wird ein anderer Stand geprüft als gebaut wird). */
  const vite = abhaengigkeiten(merke);
  if (!vite) return;

  const bau = starte([vite, "build", "--outDir", dist, "--emptyOutDir"], reineUmgebung(arbeit,
    { NODE_ENV: "production", VITE_ANWENDUNG_URL: "http://127.0.0.1", VITE_KONTAKT_MAIL: "pruefung@example.invalid" }));
  const bauCode = await bau.ende;
  if (!merke("bau", bauCode === 0 && existsSync(path.join(dist, "index.html")), bau.aus.slice(-1500))) return;

  const ADMIN = randomBytes(32).toString("hex");
  const PFEFFER = randomBytes(32).toString("hex");
  const schwaerzen = (s) => String(s).split(ADMIN).join("[geschwärzt]").split(PFEFFER).join("[geschwärzt]");
  const port = await new Promise((ok) => { const s = createServer(); s.listen(0, "127.0.0.1", () => { const p = s.address().port; s.close(() => ok(p)); }); });
  const basis = `http://127.0.0.1:${port}`;
  const ablage = { CENTRIC_DATEN: daten, CENTRIC_ZUSTAND: zustand, CENTRIC_ABLAGE: "dateien", CENTRIC_PFEFFER: PFEFFER };
  const server = starte(["server.mjs"], reineUmgebung(arbeit,
    { ...ablage, PORT: String(port), CENTRIC_STATIK: dist, CENTRIC_ADMIN: ADMIN, NODE_ENV: "production" }));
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

    const lauf = starte(["werkzeug/modulpruefung.mjs", "--basis", basis, "--zustand", path.join(arbeit, "raeume.json")],
      reineUmgebung(arbeit, { ...ablage, CENTRIC_ADMIN: ADMIN }));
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

/** Laufzeitpakete und Vite in der installierten Fassung des package-lock? Gibt den Pfad von vite zurück. */
function abhaengigkeiten(merke) {
  try {
    const lock = JSON.parse(readFileSync(path.join(WURZEL, "package-lock.json"), "utf8")).packages;
    let ort = WURZEL;
    while (!existsSync(path.join(ort, "node_modules", "vite", "package.json"))) {
      if (path.dirname(ort) === ort) throw new Error("node_modules fehlt (npm ci)");
      ort = path.dirname(ort);
    }
    const falsch = [];
    for (const [name, e] of Object.entries(lock)) {
      if (!name.startsWith("node_modules/") || e.optional || e.peer || (e.dev && name !== "node_modules/vite")) continue;
      const datei = path.join(ort, name, "package.json");
      const ist = existsSync(datei) ? JSON.parse(readFileSync(datei, "utf8")).version : "fehlt";
      if (ist !== e.version) falsch.push(`${name.slice(13)} ${ist}≠${e.version}`);
    }
    if (!merke("abhaengigkeiten", falsch.length === 0, falsch.slice(0, 10).join(", "))) return null;
    return path.join(ort, "node_modules", "vite", "bin", "vite.js");
  } catch (f) { merke("abhaengigkeiten", false, f.message); return null; }
}

/* ------------------------------- Außen ---------------------------------- */

function git(...args) { return execFileSync("git", args, { cwd: WURZEL, encoding: "utf8" }).trim(); }

async function aussen(argv) {
  const wahl = {};
  for (let i = 0; i < argv.length; i += 2) {
    const [n, w] = [argv[i], argv[i + 1]];
    if (!["--ergebnis", "--commit"].includes(n) || !w || w.startsWith("--") || wahl[n]) {
      /* Nie den Wert wiederholen. Ein Ziel (--basis, URL) gibt es hier nicht. */
      console.error("modulpruefung-kandidat: nur [--ergebnis datei.json] [--commit <sha>]; geprüft wird ausschließlich lokal.");
      return 2;
    }
    wahl[n] = w;
  }
  const ziel = wahl["--ergebnis"] ? path.resolve(wahl["--ergebnis"]) : null;
  if (ziel) rmSync(ziel, { force: true }); // ein altes grünes Ergebnis darf nicht stehen bleiben

  const beginn = new Date().toISOString();
  const pruefungen = {};
  let commit = null;
  try {
    commit = git("rev-parse", "HEAD");
    const schmutz = git("status", "--porcelain");
    const passt = !wahl["--commit"] || (wahl["--commit"].length >= 7 && commit.startsWith(wahl["--commit"]));
    pruefungen.quellstand = !passt ? { ok: false, detail: `HEAD ${commit} ist nicht der verlangte Commit` }
      : schmutz ? { ok: false, detail: `Arbeitsstand nicht sauber: ${schmutz.split("\n").length} Datei(en)` } : { ok: true };
  } catch { pruefungen.quellstand = { ok: false, detail: "Commit nicht feststellbar (git)" }; }

  const arbeit = mkdtempSync(path.join(tmpdir(), "centric-kandidat-"));
  const knoten = [process.execPath, SELBST, INNEN, arbeit];
  const befehl = abgeschottet() ? knoten : ["unshare", "--user", "--map-root-user", "--net", "--pid", "--fork", "--kill-child", "--", ...knoten];
  let kind = null;
  let abbruch = null;
  const toeten = (grund) => {
    abbruch = abbruch || grund;
    /* Eigene Prozessgruppe: trifft unshare samt Nachkommen und sonst niemanden. */
    if (kind && kind.pid) { try { process.kill(-kind.pid, "SIGKILL"); } catch { /* schon weg */ } }
  };
  const signale = ["SIGINT", "SIGTERM", "SIGHUP"].map((s) => { const f = () => toeten(s); process.on(s, f); return [s, f]; });
  const uhr = setTimeout(() => toeten("Frist überschritten"), FRIST_MS);
  console.log(`Modulprüfung Kandidat ${commit || "?"} — lokal, ohne Außennetz, Wegwerf-Ablage`);
  const innenCode = await new Promise((ok) => {
    kind = spawn(befehl[0], befehl.slice(1), { cwd: WURZEL, env: { PATH: process.env.PATH }, detached: true, stdio: "inherit" });
    kind.on("close", (c) => ok(c));
    kind.on("error", () => ok(-1));
  });
  clearTimeout(uhr);
  toeten(null);
  const lies = (n) => { try { return JSON.parse(readFileSync(path.join(arbeit, n), "utf8")); } catch { return null; } };
  Object.assign(pruefungen, lies("innen.json") || {});
  const modul = lies("modulpruefung.json");
  try { rmSync(arbeit, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }); } catch { /* unten */ }
  pruefungen.aufgeraeumt = { ok: !existsSync(arbeit) };
  for (const [s, f] of signale) process.removeListener(s, f);
  for (const n of PFLICHT) if (!pruefungen[n]) pruefungen[n] = { ok: false, detail: "nicht ausgeführt" };

  const ok = gruen(pruefungen) && innenCode === 0 && !abbruch;
  const ergebnis = { format: 1, gruen: ok, commit, node: process.version, beginn, ende: new Date().toISOString(),
    ...(abbruch ? { abbruch } : {}), ...(innenCode === 0 ? {} : { innenExit: innenCode }), pruefungen, modulpruefung: modul,
    nichtBelegt: ["Container-Image und Node-Fassung des Bildes", "Produktivdaten, Migration, .env-Schalter, Proxy/TLS/Härtung",
      "Mail, Push und andere Außenwege", "Bedienung im Browser", "Täuschung durch den Kandidaten selbst (Prüfwerkzeug aus demselben Stand)"] };
  const json = JSON.stringify(ergebnis);
  if (ziel) writeFileSync(ziel, `${json}\n`);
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
