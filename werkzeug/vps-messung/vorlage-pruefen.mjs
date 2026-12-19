#!/usr/bin/env node
/* ==========================================================================
   VPS-MESSUNG, VORLAGE ABGLEICHEN: Der Befehlswortlaut der Freigabevorlage muss genau der des Trockenlaufs sein

     node werkzeug/vps-messung/vorlage-pruefen.mjs --erzeugen      Blöcke (Marke + Befehle) zum Einfügen in die Vorlage
     node werkzeug/vps-messung/vorlage-pruefen.mjs VORLAGE.md       prüft jeden Block gegen `ablauf.sh --trocken`

   Zusätzlich geprüft (Auflage A4 des Reviews):
   - JEDE Zeile in einem Codeblock der Vorlage (außer den Trockenlauf-Blöcken und dem Entwurf) muss einer Erlaubnisliste entsprechen:
     den lokalen Zeilen (LOKALE_ZEILEN: cd, node, sha256sum, mkdir mit festen Pfaden) oder den ssh-Regeln. Fremde Befehle (scp, curl, rsync,
     rm, …) und fremde Pfade (tar -C auf etwas anderes als das Kit-Verzeichnis oder den Ergebnisordner) sind Fehler.
     Jede `ssh`-Zeile muss entweder genau einer der festen Zeilen (FESTE_SSH_ZEILEN) entsprechen oder die
     Form `ssh <Alias> 'K=<Kitpfad>; [export CENTRIC_VM_BILD=…;] bash $K/ablauf.sh BEFEHL [NAME] [&& …]'` haben, mit bekanntem
     Befehl, Namen aus dem Messplan und zulässigen Umgebungsvariablen. Alles andere ist ein Fehler.
     Zwischen `<!-- entwurf-beginn -->` und `<!-- entwurf-ende -->` stehende Zeilen (Stufe 2, nicht Teil der Freigabe) werden gezählt, nicht freigegeben.
   - Die Marke `<!-- sha256sums: HEX -->` muss der SHA-256 der Datei SHA256SUMS des Kits aus dem aktuellen Quellstand sein.
     (Die Prüfsummendatei im Kit beweist nur Übertragungsfehler; diese Summe bindet die Vorlage an den Stand.)

   In der Vorlage steht vor jedem Befehlsblock eine Zeile `<!-- trocken: BEFEHL [NAME] -->`, danach ein Block aus
   drei Backticks. Der Block-Inhalt ist die Ausgabe von `ablauf.sh --trocken BEFEHL [NAME]` mit CENTRIC_VM_BILD=centric-vm:<Kennung>.
   Exit 1 bei Abweichung oder fehlendem Block.
   Betreiberwerte (nicht im Repository): CENTRIC_VM_SSH (SSH-Alias), CENTRIC_VM_BASIS (Messordner auf dem Server), CENTRIC_VM_ABLAGE (Ablage auf dem
   Lenovo, mit ~/); Vorgaben sind neutrale Beispielwerte, Erzeugen und Prüfen der Vorlage brauchen dieselben Werte (docs/BETRIEBSHANDBUCH.md, Abschnitt 11).
   ========================================================================== */
import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { summenPruefsumme } from "./paket.mjs";

const hier = path.dirname(fileURLToPath(import.meta.url));
export const BILD_BEISPIEL = "centric-vm:0123abcd";
export const BLOECKE = Object.freeze([
  "vorpruefung", "anlegen", "probe", "wache-start", "wache-stop",
  "saat b3-stempeln-gross", "saat d1-widerruf-10000", "messen b3-stempeln-gross", "messen d3-widerruf-100000",
  "werkzeug e1-werkzeuge-gross", "aufraeumen", "abgeholt", "rueckbau",
]);
const WURZEL = path.resolve(hier, "..", "..");
/* Betreiberwerte (SSH-Alias, Messordner auf dem Server, Ablage der Ergebnisse auf dem Lenovo) stehen nicht im Repository: Sie kommen
   aus der Umgebung des Betreibers (docs/BETRIEBSHANDBUCH.md, „Konfiguration außerhalb des Repositorys“). Die Vorgaben sind neutrale
   Beispielwerte; die Prüfung ist mit jedem gültigen Wert gleich streng, ein ungültiger Wert bricht ab. */
const wert = (name, muster, vorgabe) => {
  const w = process.env[name] ?? vorgabe;
  if (!muster.test(w)) throw new Error(`${name}: ungültiger Wert`);
  return w;
};
export const SSH_ALIAS = wert("CENTRIC_VM_SSH", /^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/, "mess-ziel");
/* Messordner: dieselbe Regel wie basis_pruefen in ablauf.sh (K2-Nachbesserung A3): unter /opt/apps, /tmp oder dem Heimatordner eines Benutzers,
 * der Name enthält centric-vm (am Ende des Pfads), nie der Ordner der Produktion und kein „..“. Sonst gäben die festen ssh-Zeilen
 * (install -d, tar -C …/kit -xf -) jeden beliebigen Pfad frei. Der Name der Produktion steht hier zerlegt: Das Kit nennt ihn nicht im Klartext. */
const PRODUKTION = ["centric", "dienstplanung"].join("-");
export const basisGueltig = (w) => typeof w === "string"
  && /^\/(opt\/apps|tmp|home\/[a-z0-9]+)\/[A-Za-z0-9._/-]*centric-vm[A-Za-z0-9._-]*$/.test(w)
  && !w.includes(PRODUKTION) && !w.includes("..");
export const VPS_BASIS = (() => {
  const w = process.env.CENTRIC_VM_BASIS ?? "/opt/apps/centric-vm-beispiel";
  if (!basisGueltig(w)) throw new Error("CENTRIC_VM_BASIS: ungültiger Wert (unter /opt/apps, /tmp oder /home/<benutzer>, centric-vm im Namen, nie der Produktionsordner, kein ..)");
  return w;
})();
export const ABLAGE_LOKAL = wert("CENTRIC_VM_ABLAGE", /^~\/[A-Za-z0-9._/-]+$/, "~/vertraulich");
/** Ort der Freigabevorlage auf dem Lenovo (Betreiberwert CENTRIC_VM_VORLAGE; Vorgabe neutral: Datei in der Ablage). */
export const VORLAGE_LOKAL = wert("CENTRIC_VM_VORLAGE", /^~\/[A-Za-z0-9._/-]+\.md$/, `${ABLAGE_LOKAL}/vps-messung-vorlage.md`);
const VPS = VPS_BASIS;
export const KIT_RAHMEN = `K=${VPS}/kit/werkzeug/vps-messung; `;
/** Befehle von ablauf.sh und ob sie einen Messungsnamen brauchen (true), keinen (false) oder keinen haben dürfen. */
const BEFEHLE = { vorpruefung: false, anlegen: false, probe: false, "wache-start": false, "wache-stop": false, "abbruch-quittieren": false, aufraeumen: false, abgeholt: false, rueckbau: false, plan: false, saat: true, messen: true, werkzeug: true };
export const KIT_LOKAL = "/tmp/stabil-vm/kit";
const ERG_LOKAL = `${ABLAGE_LOKAL}/stabil/vps-messung/{DATUM}`;   // {DATUM} = JJJJ-MM-TT
const MUSTER_DATUM = "[0-9]{4}-[0-9]{2}-[0-9]{2}";
/** Lokale Zeilen (Lenovo): Kit bauen, Vorlage prüfen, Summe, Zielordner für die Ergebnisse. */
export const LOKALE_ZEILEN = Object.freeze([
  "cd ~/development/projects/dienstplaner-vm",
  `node werkzeug/vps-messung/paket.mjs --ziel ${KIT_LOKAL}`,
  `node werkzeug/vps-messung/vorlage-pruefen.mjs ${VORLAGE_LOKAL}`,
  `sha256sum ${KIT_LOKAL}/SHA256SUMS`,
  `mkdir -p ${ERG_LOKAL}`,
]);
/** Feste ssh-Zeilen: Kit übertragen und prüfen, Wache lesen, Ergebnisse holen, Abschlusskontrolle (nur lesend). */
export const FESTE_SSH_ZEILEN = Object.freeze([
  `ssh ${SSH_ALIAS} 'install -d -m 700 ${VPS} ${VPS}/kit'`,
  `tar -C ${KIT_LOKAL} -cf - . | ssh ${SSH_ALIAS} 'tar -C ${VPS}/kit -xf -'`,
  `ssh ${SSH_ALIAS} 'cd ${VPS}/kit && sha256sum SHA256SUMS'`,
  `ssh ${SSH_ALIAS} 'cd ${VPS}/kit && sha256sum -c SHA256SUMS'`,
  `ssh ${SSH_ALIAS} 'tail -3 ${VPS}/ergebnisse/wache.log'`,
  `ssh ${SSH_ALIAS} 'cat ${VPS}/ergebnisse/wache.status'`,
  `ssh ${SSH_ALIAS} 'ls -l ${VPS}/ergebnisse'`,
  `ssh ${SSH_ALIAS} 'cd ${VPS} && find ergebnisse -type f -exec sha256sum {} +'`,
  `ssh ${SSH_ALIAS} 'tar -C ${VPS} -cf - ergebnisse' | tar -C ${ERG_LOKAL} -xf -`,
  `ssh ${SSH_ALIAS} 'docker inspect --format "{{.Id}} {{.State.StartedAt}} {{.RestartCount}} {{.State.Health.Status}} {{.State.OOMKilled}}" centric-dp-web'`,
  `ssh ${SSH_ALIAS} 'docker ps -a --format "{{.Names}} {{.Image}} {{.Status}}"'`,
  `ssh ${SSH_ALIAS} 'ls /opt/apps'`,
]);
const planNamen = () => JSON.parse(readFileSync(path.join(hier, "messplan.json"), "utf8")).messungen.map((m) => m.name);
const esc = (t) => t.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const zuMuster = (f) => new RegExp(`^${esc(f).replace("\\{DATUM\\}", MUSTER_DATUM)}$`);
const FESTE_MUSTER = FESTE_SSH_ZEILEN.map(zuMuster);
const LOKALE_MUSTER = LOKALE_ZEILEN.map(zuMuster);
const feststehend = (zeile) => FESTE_MUSTER.some((r) => r.test(zeile));

/** Prüft eine ssh-Zeile des Ablaufs; gibt null (in Ordnung) oder den Grund zurück. */
export function sshZeilePruefen(zeile) {
  if (feststehend(zeile)) return null;
  const m = new RegExp(`^ssh ${esc(SSH_ALIAS)} '(.*)'$`).exec(zeile);
  if (!m || !m[1].startsWith(KIT_RAHMEN)) return "ssh-Zeile weder fest noch im Rahmen ablauf.sh";
  const rest = m[1].slice(KIT_RAHMEN.length);
  const teile = rest.split("; ");
  const letzter = teile.pop();
  let bildGesetzt = false;
  const umgebung = (ausdruck) => {
    const e = /^(CENTRIC_VM_BILD|CENTRIC_VM_BILD_SAAT|CENTRIC_VM_OHNE_ZUSATZ)=(.+)$/.exec(ausdruck);
    if (!e) return false;
    if (e[1] === "CENTRIC_VM_OHNE_ZUSATZ") return e[2] === "1";
    if (!/^centric-(vm|dp):[0-9a-f]{7,40}$/.test(e[2])) return false;
    if (e[1] === "CENTRIC_VM_BILD") bildGesetzt = true;
    return true;
  };
  for (const t of teile) { if (!t.startsWith("export ") || !umgebung(t.slice(7))) return `unzulässige Anweisung: ${t}`; }
  const namen = planNamen();
  for (const seg of letzter.split(" && ")) {
    const w = seg.split(" ");
    while (w.length && /^[A-Z_]+=/.test(w[0])) { if (!umgebung(w.shift())) return `unzulässige Umgebung in: ${seg}`; }
    if (w[0] !== "bash" || w[1] !== "$K/ablauf.sh") return `kein ablauf.sh-Aufruf: ${seg}`;
    const befehl = w[2];
    if (!(befehl in BEFEHLE)) return `unbekannter Befehl: ${befehl}`;
    const args = w.slice(3);
    if (BEFEHLE[befehl] ? !(args.length === 1 && namen.includes(args[0])) : args.length !== 0) return `ungültige Argumente: ${seg}`;
  }
  if (!bildGesetzt) return "CENTRIC_VM_BILD fehlt in der ssh-Zeile";
  return null;
}
/** Beispielzeilen der erlaubten Form (für Prüfungen und als Vorlage für den Text). */
const datum = "2026-12-15";
export function sshBeispiele(bild = BILD_BEISPIEL) {
  const ab = (z) => `ssh ${SSH_ALIAS} '${KIT_RAHMEN}CENTRIC_VM_BILD=${bild} bash $K/ablauf.sh ${z}'`;
  return [...FESTE_SSH_ZEILEN.map((f) => f.replaceAll("{DATUM}", datum)), ab("anlegen"), ab("saat b3-stempeln-gross"),
    `ssh ${SSH_ALIAS} '${KIT_RAHMEN}export CENTRIC_VM_BILD=${bild}; bash $K/ablauf.sh saat b3-stempeln-gross && bash $K/ablauf.sh messen b3-stempeln-gross'`];
}
export const lokaleBeispiele = () => LOKALE_ZEILEN.map((f) => f.replaceAll("{DATUM}", datum));
/** Prüft EINE Zeile eines Codeblocks gegen die gesamte Erlaubnisliste; null = zulässig, sonst der Grund. */
export function zeilePruefen(zeile) {
  if (LOKALE_MUSTER.some((r) => r.test(zeile))) return null;
  if (feststehend(zeile)) return null;
  if (zeile.startsWith(`ssh ${SSH_ALIAS} '`)) return sshZeilePruefen(zeile);
  return "weder lokale noch ssh-Zeile der Erlaubnisliste";
}
export const shaMarke = () => `<!-- sha256sums: ${summenPruefsumme(WURZEL)} -->`;


export function trockenLauf(argText) {
  const r = spawnSync("bash", [path.join(hier, "ablauf.sh"), "--trocken", ...argText.trim().split(/\s+/)], { encoding: "utf8",
    env: { PATH: process.env.PATH, CENTRIC_VM_BILD: BILD_BEISPIEL, CENTRIC_VM_BASIS: VPS } });
  if (r.status !== 0) throw new Error(`ablauf.sh --trocken ${argText}: ${r.status} ${r.stderr}`);
  return r.stdout;
}
export const blockText = (argText) => `<!-- trocken: ${argText} -->\n\`\`\`\n${trockenLauf(argText)}\`\`\`\n`;

/** Zeilen innerhalb von Codeblöcken, getrennt nach freigegeben (Ablauf) und Entwurf (Stufe 2); Trockenlauf-Blöcke (mit Marke) werden gesondert verglichen. */
function codezeilen(text) {
  const aus = { frei: [], entwurf: [] };
  let im = false; let entwurf = false; let trocken = false; let letzteMarke = false;
  for (const z of text.split("\n")) {
    if (z.includes("<!-- entwurf-beginn -->")) entwurf = true;
    if (z.includes("<!-- entwurf-ende -->")) entwurf = false;
    if (z.startsWith("```")) { im = !im; if (im) trocken = letzteMarke; letzteMarke = false; continue; }
    if (!im) { if (z.trim() !== "") letzteMarke = /^<!-- trocken: [^>]+ -->$/.test(z.trim()); continue; }
    if (trocken) continue;
    if (z.trim() === "") continue;
    (entwurf ? aus.entwurf : aus.frei).push(z.trim());
  }
  return aus;
}

/** @returns {string[]} Abweichungen (leer = in Ordnung) */
export function abgleichen(text) {
  const funde = [...text.matchAll(/<!-- trocken: ([^>]+?) -->\n```\n([\s\S]*?)```/g)];
  const meldungen = [];
  const vorhanden = new Set(funde.map((f) => f[1].trim()));
  for (const b of BLOECKE) if (!vorhanden.has(b)) meldungen.push(`Block fehlt: ${b}`);
  for (const [, arg, inhalt] of funde) {
    let soll;
    try { soll = trockenLauf(arg); } catch (e) { meldungen.push(`Block ${arg}: ${e.message}`); continue; }
    if (inhalt !== soll) meldungen.push(`Block ${arg}: weicht vom Trockenlauf ab`);
  }
  /* alle Zeilen der übrigen Codeblöcke */
  const { frei } = codezeilen(text);
  for (const z of frei) {
    const grund = zeilePruefen(z);
    if (grund) meldungen.push(`Zeile nicht zulässig (${grund}): ${z}`);
  }
  /* Summe von SHA256SUMS */
  const marken = [...text.matchAll(/<!-- sha256sums: ([0-9a-f]{64}) -->/g)].map((x) => x[1]);
  const soll = summenPruefsumme(WURZEL);
  if (marken.length !== 1) meldungen.push("Marke <!-- sha256sums: … --> fehlt oder ist mehrfach vorhanden");
  else if (marken[0] !== soll) meldungen.push(`SHA-256 von SHA256SUMS in der Vorlage (${marken[0]}) weicht vom Kit ab (${soll}): Vorlage neu erzeugen und prüfen`);
  return meldungen;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const a = process.argv[2];
  if (a === "--erzeugen") process.stdout.write(`${shaMarke()}\n\n${BLOECKE.map(blockText).join("\n")}`);
  else if (a) {
    const text = readFileSync(a, "utf8");
    const m = abgleichen(text);
    const e = codezeilen(text).entwurf.filter((z) => /\bssh\b/.test(z)).length;
    console.log(m.length ? m.join("\n") : `in Ordnung: ${BLOECKE.length} Blöcke, ssh-Zeilen und SHA256SUMS-Summe stimmen (alle Zeilen der Codeblöcke gegen die Erlaubnisliste)${e ? ` (Entwurfszeilen mit ssh, nicht freigegeben: ${e})` : ""}`);
    process.exit(m.length ? 1 : 0);
  } else { console.error("Aufruf: vorlage-pruefen.mjs --erzeugen | VORLAGE.md"); process.exit(2); }
}
