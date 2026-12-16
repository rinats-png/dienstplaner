#!/usr/bin/env node
/* Crystal-QA (d), Phase 2: dauerhafte Dienste der lokalen Vorschau, nur auf 127.0.0.1.
   1) Anwendung des Worktrees (server.mjs mit der in Phase 1 geschriebenen Wegwerf-Umgebung) auf <Port>
   2) Startseite „Vorschau“ auf <Port>+1: verlinkt die Referenz (Paketvorschau, unter /referenz/) und die Anwendung, Light und Midnight.
   Schreibt vorschau.pids (eigene PIDs) in den Zustandsordner. Beendet wird über vorschau-beenden.sh. */
import { spawn } from "node:child_process";
import { readFileSync, writeFileSync, mkdirSync, openSync, existsSync, symlinkSync, rmSync } from "node:fs";
import { join, resolve } from "node:path";
import { argumente } from "./matrix.mjs";
import { statischerServer, PAKET_VORGABE } from "./gemeinsam.mjs";

const arg = argumente(process.argv.slice(2), { worktree: "wert", port: "wert", zustand: "wert", paket: "wert" });
if (arg.fehler.length || !arg.worktree || !arg.port || !arg.zustand) { console.error(arg.fehler.join("\n") || "--worktree, --port, --zustand nötig"); process.exit(2); }
const WT = resolve(arg.worktree), PORT = Number(arg.port), Z = resolve(arg.zustand), STARTPORT = PORT + 1;
const paket = resolve(arg.paket || PAKET_VORGABE);
const env = JSON.parse(readFileSync(join(Z, "server-env.json"), "utf8"));
const logfd = openSync(join(Z, "anwendung.log"), "a");
const app = spawn(process.execPath, ["server.mjs"], { cwd: WT, detached: true, stdio: ["ignore", logfd, logfd], env: { ...process.env, ...env, PORT: String(PORT), CENTRIC_LAUSCHADRESSE: "127.0.0.1" } });
app.unref();

const seite = join(Z, "startseite");
rmSync(seite, { recursive: true, force: true }); mkdirSync(seite, { recursive: true });
try { symlinkSync(join(paket, "vorschau"), join(seite, "referenz")); } catch { /* ohne Referenz */ }
const anw = `http://127.0.0.1:${PORT}/`;
const hell = existsSync(join(seite, "referenz"));
writeFileSync(join(seite, "index.html"), `<!doctype html><html lang="de"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>CENTRIC Crystal 1.5: Vorschau</title>
<style>body{font:16px/1.5 system-ui,sans-serif;margin:0;background:#f4f1ec;color:#1d1a17}main{max-width:960px;margin:0 auto;padding:24px}h1{font-size:24px;margin:0 0 4px}
.raster{display:grid;grid-template-columns:repeat(auto-fit,minmax(280px,1fr));gap:14px;margin:18px 0}.karte{background:#fff;border:1px solid #d9d2c8;border-radius:12px;padding:16px}
.karte h2{font-size:17px;margin:0 0 8px}a.knopf{display:inline-block;margin:4px 6px 4px 0;padding:8px 14px;border-radius:8px;background:#8a3b12;color:#fff;text-decoration:none}a.knopf.dunkel{background:#1d2430}
small,.mu{color:#6b645c}code{background:#eee7dc;padding:1px 5px;border-radius:4px}</style>
<main><h1>CENTRIC Crystal 1.5: lokale Vorschau</h1><p class="mu">Nur auf diesem Rechner (127.0.0.1). Synthetische Daten, erfundene Personen. Nichts davon ist Produktion.</p>
<div class="raster">
<section class="karte"><h2>Referenz (Designpaket)</h2><p class="mu">Klickbare Vorschau aus dem Designpaket Crystal 1.5.</p>${hell ? `
<a class="knopf" href="/referenz/?theme=light#start">Crystal 1.5 Light</a><a class="knopf dunkel" href="/referenz/?theme=midnight#start">Midnight Amber</a>
<p><small>Weitere Ansichten: Hash anpassen, z. B. <code>#plan</code>, <code>#woche</code>, <code>#antraege</code>.</small></p>` : "<p>Paket nicht gefunden.</p>"}</section>
<section class="karte"><h2>Anwendung (dieser Worktree)</h2><p class="mu">Die echte Anwendung mit Demo-Daten. Anmelden mit einem Testcode.</p>
<a class="knopf" href="${anw}" target="anwendung">Anwendung öffnen</a>
<p><small>Konto „leitung“ startet hell (Crystal 1.5 Light), Konto „planer“ dunkel (Midnight Amber). Die Codes stehen in <code>${join(Z, "zugaenge.txt")}</code> und in der Ausgabe von <code>vorschau-starten.sh</code>. Farbstimmung später: Verwaltung, Einstellungen, Darstellung.</small></p></section>
</div>
<section class="karte"><h2>Nebeneinander</h2>
<a class="knopf" href="/nebeneinander.html?theme=light">Light: Referenz | Anwendung</a><a class="knopf dunkel" href="/nebeneinander.html?theme=midnight">Midnight: Referenz | Anwendung</a>
<p><small>Öffnet Referenz und Anwendung in zwei Fenstern nebeneinander (Pop-ups erlauben).</small></p></section>
</main></html>
`);
/* Die Anwendung erlaubt kein Einbetten in einen Rahmen (CSP frame-ancestors); darum zwei Fenster, links Referenz, rechts Anwendung. */
writeFileSync(join(seite, "nebeneinander.html"), `<!doctype html><html lang="de"><meta charset="utf-8"><title>Referenz | Anwendung</title>
<style>body{font:16px/1.5 system-ui,sans-serif;max-width:640px;margin:40px auto;padding:0 20px}button{font:inherit;padding:10px 18px;border-radius:8px;border:0;background:#8a3b12;color:#fff;cursor:pointer}</style>
<h1>Nebeneinander</h1><p>Öffnet zwei Fenster: links die Referenz, rechts die Anwendung (Anmeldung mit einem Testcode). Pop-ups für diese Seite müssen erlaubt sein.</p>
<p><button id="b">Fenster öffnen</button> <a href="/">Startseite</a></p>
<script>const t=new URLSearchParams(location.search).get("theme")==="midnight"?"midnight":"light";
document.getElementById("b").onclick=()=>{const w=Math.floor(screen.availWidth/2),h=screen.availHeight;
window.open("/referenz/?theme="+t+"#start","crystalRef","left=0,top=0,width="+w+",height="+h);
window.open("${anw}","crystalApp","left="+w+",top=0,width="+w+",height="+h)}</script></html>
`);
const start = await statischerServer(seite, STARTPORT);
writeFileSync(join(Z, "vorschau.pids"), `anwendung ${app.pid} ${PORT}\nstartseite ${process.pid} ${STARTPORT}\n`);
const ende = async () => { await start.schliessen(); process.exit(0); };
for (const s of ["SIGINT", "SIGTERM", "SIGHUP"]) process.on(s, ende);
console.log(`Dienste laufen: Anwendung ${anw} (PID ${app.pid}), Startseite http://127.0.0.1:${STARTPORT}/ (PID ${process.pid})`);
