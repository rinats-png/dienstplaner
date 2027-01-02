/* ==========================================================================
   WERKZEUG DEMO-PAUSEN-KORRIGIEREN GEGEN EINEN ISOLIERTEN SERVER

   Der Demobestand auf dem Server wurde vor der Korrektur der Vorlage mit Pause 0 an allen Dienstarten angelegt.
   werkzeug/demo-pausen-korrigieren.mjs setzt die gesetzliche Pause über den Schreibweg der Demo-Leitung. Geprüft, als
   eigener Prozess wie im Betrieb, gegen einen frischen Server mit Wegwerfablage (nie gegen die Produktion):

     Trockenlauf ändert nichts und legt keine Sicherung an · --ja schreibt, sichert vorher (Rechte 600/700), liest zurück ·
     die echte Engine meldet danach keinen Pausenbefund mehr · zweiter Lauf: nichts zu tun · Codes nur aus Datei
     (Rechte geprüft), nie in der Ausgabe · Aufruffehler (kein --basis, Code auf der Kommandozeile, http fremd) ·
     ein Zugang ohne Demo-Merkmal wird nicht angefasst.

   Aufruf:  node pruefungen/serverlauf.mjs demo-pausen-werkzeug
   ========================================================================== */
import { spawn } from "node:child_process";
import { mkdtemp, readdir, readFile, rm, stat, writeFile, chmod } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const WURZEL = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const BASIS = process.env.CENTRIC_BASIS || "http://localhost:5173";
const ADMIN = process.env.CENTRIC_ADMIN || "testgeheim";
const HERKUNFT = "10.7.3.3";
const RAUM = "demo-schau";
const WERKZEUG = path.join(WURZEL, "werkzeug", "demo-pausen-korrigieren.mjs");

let ok = 0, fehl = 0;
const pruef = (t, b, z) => { if (b) { ok++; console.log("  BESTANDEN ", t, z ? "— " + z : ""); }
  else { fehl++; console.log("  FEHLT     ", t, z ? "— " + z : ""); } };
const kopf = (extra = {}) => ({ "content-type": "application/json", "x-forwarded-for": HERKUNFT, ...extra });
const json = async (r) => { const t = await r.text(); try { return JSON.parse(t); } catch { return {}; } };

/** Das Werkzeug als eigener Prozess. */
function werkzeug(args, { stdin } = {}) {
  return new Promise((erfuellt) => {
    const k = spawn(process.execPath, [WERKZEUG, ...args], { cwd: WURZEL, env: { PATH: process.env.PATH, HOME: process.env.HOME || tmpdir() }, stdio: ["pipe", "pipe", "pipe"] });
    let aus = "";
    k.stdout.on("data", (d) => { aus += d; });
    k.stderr.on("data", (d) => { aus += d; });
    k.on("close", (code) => erfuellt({ code, aus }));
    k.stdin.end(stdin || "");
  });
}

const F = await import(path.join(WURZEL, "src", "lib", "fachlogik.js"));

/* --- Raum mit dem ALTEN Stand (Pause 0) und drei Demozugängen der Leitung --- */
const betreiberCode = (await json(await fetch(`${BASIS}/einrichten`, { method: "POST", headers: kopf({ authorization: `Bearer ${ADMIN}` }),
  body: JSON.stringify({ name: "Betreiber Kontrolllauf", bestand: RAUM, rolle: "betreiber" }) }))).zugangscode;
const betreiber = await json(await fetch(`${BASIS}/api/anmelden`, { method: "POST", headers: kopf(), body: JSON.stringify({ zugangscode: betreiberCode }) }));
const alt = F.demoAnlage();
for (const m of alt.mandanten) for (const da of m.dienstarten) da.pause = 0;   // der Stand vor der Korrektur
const raum = await fetch(`${BASIS}/api/bestand-anlegen`, { method: "POST", headers: kopf({ authorization: `Bearer ${betreiber.token}` }),
  body: JSON.stringify({ bestand: RAUM, vorlage: "demo", inhalt: alt }) });
pruef("Demoraum mit Altstand (Pause 0) angelegt", raum.status === 200, `Status ${raum.status}`);
const codes = [];
for (let i = 0; i < 3; i++) {
  const z = await json(await fetch(`${BASIS}/einrichten`, { method: "POST", headers: kopf({ authorization: `Bearer ${ADMIN}` }),
    body: JSON.stringify({ name: `Demo ${i + 1}`, bestand: RAUM, rolle: "leitung", betrieb: i, demo: true, gruppe: "Prüfung", hinweis: "Prüfung" }) }));
  codes.push(z.zugangscode);
}
pruef("drei Demozugänge der Leitung", codes.every(Boolean));

/** Pausen aller Dienstarten je Demozugang, gelesen über eine eigene Demositzung (nur Prüfzweck). */
async function pausenJeZugang() {
  const liste = (await json(await fetch(`${BASIS}/api/demos`, { headers: { "x-forwarded-for": HERKUNFT } }))).demos || [];
  const aus = [];
  for (const d of liste.filter((x) => x.bestand === RAUM)) {
    const s = await json(await fetch(`${BASIS}/api/demo`, { method: "POST", headers: kopf(), body: JSON.stringify({ id: d.id }) }));
    const g = await json(await fetch(`${BASIS}/api/bestand`, { headers: kopf({ authorization: `Bearer ${s.token}` }) }));
    aus.push(g.bestand.mandanten.map((m) => m));
    await fetch(`${BASIS}/api/abmelden`, { method: "POST", headers: kopf({ authorization: `Bearer ${s.token}` }), body: "{}" });
  }
  return aus.flat();
}
const alleNull = (ms) => ms.every((m) => m.dienstarten.every((da) => da.pause === 0));
const MONAT = new Date().toISOString().slice(0, 8);   // zeit-ok: Prüfzeitraum ist der laufende Monat des Prüflaufs
const pausenBefunde = (m) => F.pruefen(m, MONAT + "01", MONAT + "28").filter((b) => b.art === "pause").length;

const vorher = await pausenJeZugang();
pruef("Ausgangslage: alle drei Betriebe haben Pause 0", vorher.length === 3 && alleNull(vorher));
pruef("und die Engine meldet dort Pausenbefunde", vorher.every((m) => pausenBefunde(m) > 100), vorher.map(pausenBefunde).join("/"));

const sicherung = await mkdtemp(path.join(tmpdir(), "demo-pausen-sicherung-"));
const basisArgs = ["--basis", BASIS, "--raum", RAUM, "--sicherung", path.join(sicherung, "ablage")];

/* --- Aufruffehler, ohne Netz und ohne Änderung --- */
const ohneBasis = await werkzeug(["--raum", RAUM]);
pruef("ohne --basis: Ausgang 2", ohneBasis.code === 2, `Ausgang ${ohneBasis.code}`);
const codeAufZeile = await werkzeug([...basisArgs, "--code", "GEHEIM-WERT-123"]);
pruef("ein Code auf der Kommandozeile wird abgewiesen (Ausgang 2) und nicht wiederholt", codeAufZeile.code === 2 && !codeAufZeile.aus.includes("GEHEIM-WERT-123"), `Ausgang ${codeAufZeile.code}`);
const fremd = await werkzeug(["--basis", "http://app.example.org"]);
pruef("http:// zu einem fremden Rechner wird abgewiesen (Ausgang 2)", fremd.code === 2, `Ausgang ${fremd.code}`);
const keinDemo = await werkzeug([...basisArgs.slice(0, 2), "--raum", "kunde-echt"]);
pruef("ein Raum ohne „demo-“ wird abgewiesen (Ausgang 2)", keinDemo.code === 2, `Ausgang ${keinDemo.code}`);

/* --- Trockenlauf: nichts geschrieben, keine Sicherung --- */
const trocken = await werkzeug(basisArgs);
pruef("Trockenlauf: Ausgang 0", trocken.code === 0, `Ausgang ${trocken.code}\n${trocken.aus}`);
pruef("nennt die zu setzenden Pausen und den Hinweis auf --ja", /→ 45 min/.test(trocken.aus) && /→ 30 min/.test(trocken.aus) && /mit --ja schreiben/.test(trocken.aus));
pruef("Trockenlauf ändert den Bestand nicht", alleNull(await pausenJeZugang()));
pruef("und legt keine Sicherung an", !(await stat(path.join(sicherung, "ablage")).then(() => true, () => false)));

/* --- Schreiben --- */
const echt = await werkzeug([...basisArgs, "--ja"]);
pruef("--ja: Ausgang 0", echt.code === 0, `Ausgang ${echt.code}\n${echt.aus}`);
pruef("meldet drei bestätigte Zugänge", (echt.aus.match(/✓/g) || []).length === 3, echt.aus.split("\n").filter((z) => /✓|✗/.test(z)).join(" | "));
const nachher = await pausenJeZugang();
pruef("jede lange Dienstart hat jetzt eine Pause, die Rufbereitschaft keine", nachher.length === 3 && nachher.every((m) => m.dienstarten.every((da) =>
  da.form === "ruf" ? da.pause === 0 : da.pause >= 30)));
pruef("die Nordwacht-Dienste (9,75 h) tragen 45 min", nachher.find((m) => m.branche === "sicherheit").dienstarten.filter((da) => ["F", "S", "N"].includes(da.id)).every((da) => da.pause === 45));
pruef("die Engine meldet danach keinen Pausenbefund mehr", nachher.every((m) => pausenBefunde(m) === 0), nachher.map(pausenBefunde).join("/"));
pruef("sonst bleibt der Bestand gleich (Personen, Dienstarten-Zeiten, Kennungen)", nachher.every((m, i) => {
  const v = vorher.find((x) => x.id === m.id);
  return v && v.personen.length === m.personen.length && JSON.stringify(v.dienstarten.map((d) => [d.id, d.start, d.ende])) === JSON.stringify(m.dienstarten.map((d) => [d.id, d.start, d.ende]));
}));

/* --- Sicherung: vorhanden, Rechte 600, Ordner 700, alter Stand, keine Marken --- */
const dateien = (await readdir(path.join(sicherung, "ablage")).catch(() => [])).filter((n) => n.endsWith(".json"));
pruef("drei Sicherungsdateien", dateien.length === 3, dateien.join(", "));
const modi = await Promise.all(dateien.map(async (n) => (await stat(path.join(sicherung, "ablage", n))).mode & 0o777));
pruef("Dateien nur für den Eigentümer (600), Ordner 700", modi.every((m) => m === 0o600) && ((await stat(path.join(sicherung, "ablage"))).mode & 0o777) === 0o700, modi.map((m) => m.toString(8)).join(","));
const inhalt = await Promise.all(dateien.map(async (n) => JSON.parse(await readFile(path.join(sicherung, "ablage", n), "utf8"))));
pruef("die Sicherung hält den alten Stand (Pause 0)", inhalt.every((s) => s.bestand.mandanten.every((m) => m.dienstarten.every((da) => da.pause === 0))));
const roh = (await Promise.all(dateien.map((n) => readFile(path.join(sicherung, "ablage", n), "utf8")))).join("");
pruef("weder Sicherung noch Ausgabe enthalten einen Zugangscode oder eine Sitzungsmarke", codes.every((c) => !roh.includes(c) && !echt.aus.includes(c)) && !/Bearer|"token"/.test(roh));

/* --- zweiter Lauf: nichts zu tun --- */
const nochmal = await werkzeug([...basisArgs, "--ja"]);
pruef("zweiter Lauf: Ausgang 0, nichts zu setzen, keine neue Sicherung", nochmal.code === 0 && /0 Pause\(n\) geschrieben/.test(nochmal.aus)
  && (await readdir(path.join(sicherung, "ablage"))).filter((n) => n.endsWith(".json")).length === 3, nochmal.aus.split("\n").slice(-2).join(" | "));

/* --- Codes aus einer Datei (Weg ohne offene Demozugänge) --- */
// Altstand wieder herstellen: über die Demo-Leitung die Pausen auf 0 setzen (nur Prüfzweck).
for (const c of codes) {
  const s = await json(await fetch(`${BASIS}/api/anmelden`, { method: "POST", headers: kopf(), body: JSON.stringify({ zugangscode: c }) }));
  const g = await json(await fetch(`${BASIS}/api/bestand`, { headers: kopf({ authorization: `Bearer ${s.token}` }) }));
  for (const m of g.bestand.mandanten) for (const da of m.dienstarten) da.pause = 0;
  await fetch(`${BASIS}/api/bestand`, { method: "PUT", headers: kopf({ authorization: `Bearer ${s.token}` }), body: JSON.stringify({ bestand: g.bestand, etag: g.etag }) });
  await fetch(`${BASIS}/api/abmelden`, { method: "POST", headers: kopf({ authorization: `Bearer ${s.token}` }), body: "{}" });
}
pruef("Altstand für den Codeweg wiederhergestellt", alleNull(await pausenJeZugang()));
const codeDatei = path.join(sicherung, "codes.txt");
await writeFile(codeDatei, `# drei Demo-Leitungen\n${codes.join("\n")}\n`);
await chmod(codeDatei, 0o644);
const offen = await werkzeug([...basisArgs, "--code-datei", codeDatei, "--ja"]);
pruef("Codedatei mit Gruppen-/Leserechten wird abgewiesen (Ausgang 2), nichts geändert", offen.code === 2 && alleNull(await pausenJeZugang()), `Ausgang ${offen.code}`);
await chmod(codeDatei, 0o600);
const mitCodes = await werkzeug([...basisArgs, "--code-datei", codeDatei, "--ja"]);
pruef("mit Codedatei (600): Ausgang 0, drei Zugänge bestätigt", mitCodes.code === 0 && (mitCodes.aus.match(/✓/g) || []).length === 3, `Ausgang ${mitCodes.code}\n${mitCodes.aus}`);
const nachCodes = await pausenJeZugang();
pruef("danach Pausen gesetzt, keine Pausenbefunde", nachCodes.every((m) => pausenBefunde(m) === 0));
pruef("kein Code in der Ausgabe", codes.every((c) => !mitCodes.aus.includes(c) && !offen.aus.includes(c)));
pruef("ohne Terminal ist --code-eingabe nicht möglich (Ausgang 2, kein sichtbares Einlesen)", (await werkzeug([...basisArgs, "--code-eingabe"], { stdin: `${codes[0]}\n` })).code === 2);

/* --- ein Code ohne Demo-Merkmal wird nicht angefasst (Betreibercode: verlangt zweiten Faktor, schreibt nie) --- */
const betreiberCode2 = (await json(await fetch(`${BASIS}/einrichten`, { method: "POST", headers: kopf({ authorization: `Bearer ${ADMIN}` }),
  body: JSON.stringify({ name: "Betreiber Zwei", bestand: RAUM, rolle: "betreiber" }) }))).zugangscode;
await writeFile(codeDatei, `${betreiberCode2}\n`);
await chmod(codeDatei, 0o600);
const fremdCode = await werkzeug([...basisArgs, "--code-datei", codeDatei, "--ja"]);
pruef("ein Betreibercode wird nicht benutzt: Ausgang 1, Hinweis, Code nicht in der Ausgabe", fremdCode.code === 1 && !fremdCode.aus.includes(betreiberCode2), `Ausgang ${fremdCode.code}: ${fremdCode.aus.trim().split("\n").slice(-2).join(" | ")}`);

await rm(sicherung, { recursive: true, force: true });
console.log(`\n${ok} bestanden, ${fehl} fehlgeschlagen`);
process.exit(fehl ? 1 : 0);
