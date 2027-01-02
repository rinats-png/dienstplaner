#!/usr/bin/env node
/* ==========================================================================
   VPS-MESSUNG, VORLAGE ERZEUGEN: baut die Freigabevorlage aus einer Mustervorlage und dem aktuellen Stand des Messplans

     node werkzeug/vps-messung/vorlage-erzeugen.mjs --quelle MUSTER.md --ziel VORLAGE.md --bild centric-dp:KENNUNG [--datum JJJJ-MM-TT]

   Wozu: Jede Änderung an einer Kitdatei (paket.mjs, KIT_DATEIEN) ändert die Prüfsumme des Pakets und macht eine früher erzeugte
   Vorlage ungültig (vorlage-pruefen.mjs). Dieses Werkzeug macht die Neuerzeugung zu EINEM Aufruf: Es setzt Marke, Befehlsblöcke
   (Ausgabe von `ablauf.sh --trocken`), ssh-Zeilen und Messplan-Tabelle aus dem Stand des Repositorys ein und prüft das Ergebnis
   mit demselben Abgleich wie `vorlage-pruefen.mjs`, BEVOR etwas geschrieben wird. Ist der Abgleich nicht in Ordnung, entsteht keine Datei.

   Die Mustervorlage (Text für den Betreiber, mit Platzhaltern) und die echten Betreiberwerte stehen NICHT im Repository
   (docs/BETRIEBSHANDBUCH.md, Abschnitt 11: CENTRIC_VM_SSH, CENTRIC_VM_BASIS, CENTRIC_VM_ABLAGE; Erzeugen und Prüfen brauchen dieselben Werte).
   Das Werkzeug schreibt nur in die Ablage CENTRIC_VM_ABLAGE oder in das Temp-Verzeichnis des Systems, nie in das Repository.

   Platzhalter der Mustervorlage (jeweils in @@ eingefasst):
     @@SHA@@                      SHA-256 von SHA256SUMS des Kits aus dem aktuellen Stand (die Marke steht in der Vorlage als Kommentarzeile)
     @@AB BEFEHL@@                Codeblock mit der ssh-Zeile eines ablauf.sh-Befehls ohne Namen
     @@BLOCK BEFEHL [NAME]@@      Trockenlauf-Block (Marke und Ausgabe von `ablauf.sh --trocken`)
     @@PAAR NAME BEFEHL@@         Codeblock `saat NAME && BEFEHL NAME`
     @@ETAPPE1@@ @@ETAPPE2@@      ssh-Zeilen je Etappe (Wache neu starten, Messungen mit Wache-Protokoll dazwischen)
     @@VARIANTE@@ @@HAUPT_AUS@@   Messungen mit dem jeweils anderen Stand des Zusatzschalters (CENTRIC_VM_OHNE_ZUSATZ=1)
     @@TABELLE@@                  Tabelle des Messplans
     @@ANZAHL@@ @@ZEITSUMME@@     Anzahl der Messungen und Summe ihrer Zeitgrenzen (Sekunden)
     @@SSH@@ @@BASIS@@ @@ABLAGE@@ @@KIT@@ @@DATUM@@ @@BILD@@   Werte des Betreibers, Kitordner auf dem Lenovo, Datum, Messbild
   Bleibt ein Platzhalter übrig oder ist ein Blockname unbekannt, bricht das Werkzeug ab.
   ========================================================================== */
import { constants, copyFileSync, existsSync, readFileSync, realpathSync, renameSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { ABLAGE_LOKAL, KIT_LOKAL, KIT_RAHMEN, SSH_ALIAS, VORLAGE_LOKAL, VPS_BASIS, abgleichen, blockText, shaMarke } from "./vorlage-pruefen.mjs";

const hier = path.dirname(fileURLToPath(import.meta.url));
const WURZEL = path.resolve(hier, "..", "..");
/** Messungen, die in Stufe 1 mit dem jeweils anderen Stand des Zusatzschalters wiederholt werden können (die übrigen scheitern am Ist-Bild schon bei der Saat). */
export const VARIANTE_STUFE1 = Object.freeze(["b3-stempeln-gross", "b7-gemischt-gross", "c1-stempeln-sehrgross"]);
const ETAPPE1 = ["a", "b"];
const ETAPPE2 = ["c", "d", "e"];
const BILD_MUSTER = /^centric-(dp|vm):[0-9a-f]{7,40}$/;
const DATUM_MUSTER = /^[0-9]{4}-[0-9]{2}-[0-9]{2}$/;

export const messplan = () => JSON.parse(readFileSync(path.join(hier, "messplan.json"), "utf8")).messungen;

/** Ordner, in die das Werkzeug schreiben darf: Ablage des Betreibers (CENTRIC_VM_ABLAGE) und Temp-Verzeichnis. */
export const schreibWurzeln = () => [path.join(os.homedir(), ABLAGE_LOKAL.slice(2)), os.tmpdir()];
const innerhalb = (kind, eltern) => { const r = path.relative(eltern, kind); return r !== "" && !r.startsWith("..") && !path.isAbsolute(r); };

/** Prüft das Ziel: absolut, .md, nicht im Repository, nur unter den Schreibwurzeln, Elternordner vorhanden. Gibt den aufgelösten Pfad zurück. */
export function zielPruefen(ziel) {
  if (!path.isAbsolute(ziel) || !ziel.endsWith(".md")) throw new Error("--ziel muss ein absoluter Pfad auf eine .md-Datei sein");
  if (!existsSync(path.dirname(ziel))) throw new Error("Elternordner des Ziels fehlt (wird nicht angelegt)");
  const echt = path.join(realpathSync(path.dirname(ziel)), path.basename(ziel));
  if (innerhalb(echt, realpathSync(WURZEL))) throw new Error("Ziel liegt im Repository: Die Vorlage gehört nicht ins Repository");
  const wurzeln = schreibWurzeln().filter((w) => existsSync(w)).map((w) => realpathSync(w));
  if (!wurzeln.some((w) => innerhalb(echt, w))) throw new Error("Ziel liegt weder in der Ablage (CENTRIC_VM_ABLAGE) noch im Temp-Verzeichnis");
  return echt;
}

/** Baut den Text der Vorlage aus der Mustervorlage. Rein (keine Schreibzugriffe); wirft bei Platzhalter- oder Namensfehlern. */
export function vorlageBauen(muster, { bild, datum }) {
  if (!BILD_MUSTER.test(bild ?? "")) throw new Error("--bild: erwartet centric-dp:<Kennung> oder centric-vm:<Kennung> (7 bis 40 Hexzeichen)");
  if (!DATUM_MUSTER.test(datum ?? "")) throw new Error("--datum: erwartet JJJJ-MM-TT");
  const plan = messplan();
  const namen = new Set(plan.map((m) => m.name));
  for (const v of VARIANTE_STUFE1) if (!namen.has(v)) throw new Error(`Variante ${v} steht nicht im Messplan`);
  const ab = (z) => `ssh ${SSH_ALIAS} '${KIT_RAHMEN}CENTRIC_VM_BILD=${bild} bash $K/ablauf.sh ${z}'`;
  const kette = (m, ohneZusatz) => `ssh ${SSH_ALIAS} '${KIT_RAHMEN}export CENTRIC_VM_BILD=${bild};${ohneZusatz ? " export CENTRIC_VM_OHNE_ZUSATZ=1;" : ""} bash $K/ablauf.sh saat ${m.name} && bash $K/ablauf.sh ${m.werkzeug ? "werkzeug" : "messen"} ${m.name}'`;
  const wache = `ssh ${SSH_ALIAS} 'tail -3 ${VPS_BASIS}/ergebnisse/wache.log'`;
  const etappe = (gruppen) => [ab("wache-stop"), ab("wache-start"), wache,
    ...plan.filter((m) => gruppen.includes(m.gruppe)).flatMap((m) => [kette(m, false), wache])].join("\n");
  const hauptAus = plan.filter((m) => !m.werkzeug && Object.keys(m.server || {}).length).map((m) => `${kette(m, true)}\n${wache}`).join("\n");
  const variante = plan.filter((m) => VARIANTE_STUFE1.includes(m.name)).map((m) => `${kette(m, true)}\n${wache}`).join("\n");
  const tabelle = (() => {
    const kopf = "| Nr. | Name | Gruppe | Datenstand (Personen x Monate, Besonderheit) | Messserver zusätzlich | Last | Zeitgrenze |\n|---|---|---|---|---|---|---|";
    const z = plan.map((m, i) => {
      const s = m.saat ?? {};
      const b = [s.abschluss && s.abschluss !== "keiner" ? `Abschlussstand „${s.abschluss}“` : "", s.buch ? `${s.buch} Einträge je Widerrufbuch` : ""].filter(Boolean).join(", ");
      const last = m.werkzeug ? "Werkzeuge: ablage-sicherung sichern/prüfen, ablage-pruefen, alarm-probe (Trockenlauf)" : [m.last, ...(m.dann || [])].map((a) => a.join(" ")).join(" ; ");
      const sv = Object.entries(m.server || {}).map(([k, v]) => `${k}=${v}`).join(", ") || "–";
      return `| ${i + 1} | \`${m.name}\`${VARIANTE_STUFE1.includes(m.name) ? " (Variante)" : ""} | ${m.gruppe} | ${s.personen} x ${s.monate}${b ? `, ${b}` : ""} | ${sv} | \`${last}\` | ${m.zeitgrenze} s |`;
    });
    return `${kopf}\n${z.join("\n")}`;
  })();
  const umschlossen = (zeilen) => `\`\`\`\n${zeilen}\n\`\`\``;
  let t = muster;
  t = t.replace(/@@AB ([^@]+)@@/g, (_, z) => umschlossen(ab(z.trim())));
  t = t.replace(/@@PAAR ([^ @]+) ([^@]+)@@/g, (_, n, v) => {
    const m = plan.find((x) => x.name === n);
    if (!m) throw new Error(`@@PAAR: Messung ${n} steht nicht im Messplan`);
    return umschlossen(`ssh ${SSH_ALIAS} '${KIT_RAHMEN}export CENTRIC_VM_BILD=${bild}; bash $K/ablauf.sh saat ${n} && bash $K/ablauf.sh ${v.trim()} ${n}'`);
  });
  t = t.replace(/@@BLOCK ([^@]+)@@/g, (_, a) => blockText(a.trim()));
  t = t.replaceAll("@@SHA@@", () => shaMarke().match(/[0-9a-f]{64}/)[0])
    .replaceAll("@@ETAPPE1@@", () => etappe(ETAPPE1)).replaceAll("@@ETAPPE2@@", () => etappe(ETAPPE2))
    .replaceAll("@@VARIANTE@@", () => variante).replaceAll("@@HAUPT_AUS@@", () => hauptAus).replaceAll("@@TABELLE@@", () => tabelle)
    .replaceAll("@@ANZAHL@@", String(plan.length)).replaceAll("@@ZEITSUMME@@", String(plan.reduce((a, m) => a + m.zeitgrenze, 0)))
    .replaceAll("@@SSH@@", SSH_ALIAS).replaceAll("@@BASIS@@", VPS_BASIS).replaceAll("@@ABLAGE@@", ABLAGE_LOKAL).replaceAll("@@VORLAGE@@", VORLAGE_LOKAL)
    .replaceAll("@@KIT@@", KIT_LOKAL).replaceAll("@@DATUM@@", datum).replaceAll("@@BILD@@", bild);
  const rest = [...new Set(t.match(/@@[A-Z][^@\n]*@@/g) ?? [])];
  if (rest.length) throw new Error(`Platzhalter nicht ersetzt: ${rest.join(", ")}`);
  return t;
}

/** Erzeugt, gleicht ab und schreibt (atomar, die bisherige Datei bleibt als `<Ziel>.vorher` erhalten). Wirft bei jeder Abweichung, ohne zu schreiben. */
export function vorlageErzeugen({ quelle, ziel, bild, datum }) {
  const echtesZiel = zielPruefen(ziel);
  const text = vorlageBauen(readFileSync(quelle, "utf8"), { bild, datum });
  const abweichungen = abgleichen(text);
  if (abweichungen.length) throw new Error(`Abgleich nicht in Ordnung, nichts geschrieben:\n${abweichungen.join("\n")}`);
  /* Die Hilfsnamen werden zuerst entfernt (ein dort liegender Link wird selbst entfernt, nie verfolgt) und dann exklusiv angelegt:
     Ein vorhandener Link kann das Schreiben nicht an eine fremde Stelle umlenken. */
  const temp = `${echtesZiel}.neu`;
  const vorher = `${echtesZiel}.vorher`;
  rmSync(temp, { force: true });
  writeFileSync(temp, text, { mode: 0o600, flag: "wx" });
  if (existsSync(echtesZiel)) { rmSync(vorher, { force: true }); copyFileSync(echtesZiel, vorher, constants.COPYFILE_EXCL); }
  renameSync(temp, echtesZiel);
  return { ziel: echtesZiel, zeichen: text.length, marke: shaMarke() };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const arg = (n) => { const i = process.argv.indexOf(n); return i > 0 ? process.argv[i + 1] : undefined; };
  const heute = new Date().toISOString().slice(0, 10);
  try {
    if (!arg("--quelle") || !arg("--ziel") || !arg("--bild")) { console.error("Aufruf: vorlage-erzeugen.mjs --quelle MUSTER.md --ziel VORLAGE.md --bild centric-dp:KENNUNG [--datum JJJJ-MM-TT]"); process.exit(2); }
    const r = vorlageErzeugen({ quelle: path.resolve(arg("--quelle")), ziel: arg("--ziel"), bild: arg("--bild"), datum: arg("--datum") ?? heute });
    console.log(`Vorlage geschrieben (${r.zeichen} Zeichen), Abgleich in Ordnung, ${r.marke}`);
  } catch (e) { console.error(`vorlage-erzeugen.mjs: ${e.message}`); process.exit(1); }
}
