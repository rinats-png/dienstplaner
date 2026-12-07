#!/usr/bin/env node
/* ==========================================================================
   NAECHSTES-PAKET — Lage aus der SSOT (nur lesend, W229)

     node werkzeug/naechstes-paket.mjs [--json]

   Betrachtet nur Pakete mit gepflegtem Feld "steuerung"
   (docs/acc45/work-packages.json); alle anderen offenen Pakete sind
   Altbestand und werden nie vorgeschlagen.

   offen      begonnen (IN_PROGRESS oder REVIEW) und abschließbar.
   bereit     nicht begonnen und startbar. Der Status BLOCKED muss nach
              Erledigung der Abhängigkeiten nicht von Hand umgestellt werden.
   konflikt   wie bereit, aber Schreibbereich oder Konfliktzone überschneidet
              sich mit begonnener Arbeit oder einem höher gereihten Paket.
   blockiert  Blockadegrund, unerledigte Abhängigkeit, BLOCKED ohne beides
              (Quellfehler) oder geschützte Pfade ohne steuerung.freigabe.

   Rang: steuerung.rang (Betreiberreihenfolge), dann Priorität, Restaufwand, ID.
   Exit 0 mit mindestens einem bereiten Paket, 1 ohne, 2 bei Fehler.
   Schreibt nichts, ruft kein Netz auf. Keine Lease, kein Supervisor
   (docs/archiv/prozess-v1/ bleibt außer Betrieb).
   ========================================================================== */
import { execFileSync } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { paketeAus, pruefeQuelle, restAufwand, ohneGrund, ERLEDIGT } from "./acc45-backlog.mjs";

const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const RANG = { P0: 0, P1: 1, P2: 2, P3: 3 };
const mitte = (s) => (s.min + s.max) / 2;
const OFFEN = ["IN_PROGRESS", "REVIEW"];

/* Ein Eintrag mit "/" am Ende meint den ganzen Ordner. */
const trifft = (a, b) => a === b || (a.endsWith("/") && b.startsWith(a)) || (b.endsWith("/") && a.startsWith(b));

/* Wie werkzeug/integrieren.sh (Stufe 15), zusätzlich tor/ (CENTRIC-STAND 07.12.). */
export const GESCHUETZT = Object.freeze(["deploy/", "Dockerfile", ".github/workflows/", "tor/"]);
const ohneStrich = (x) => x.replace(/\/$/, "");
const unter = (a, b) => a === b || a.startsWith(`${b}/`);
/** Einträge des Schreibbereichs, die einen geschützten Pfad treffen (auch als Oberordner). */
export const geschuetzte = (schreibbereich) => schreibbereich.filter((x) => GESCHUETZT.some((g) =>
  unter(ohneStrich(x), ohneStrich(g)) || unter(ohneStrich(g), ohneStrich(x))));

/** Gemeinsame Dateien/Ordner und Konfliktzonen zweier Pakete. */
export function ueberschneidung(a, b) {
  const dateien = a.steuerung.schreibbereich.filter((x) => b.steuerung.schreibbereich.some((y) => trifft(x, y)));
  return [...new Set([...dateien, ...a.konfliktzonen.filter((z) => b.konfliktzonen.includes(z))])];
}

export function lage(pakete) {
  const nach = new Map(pakete.map((p) => [p.id, p]));
  const aktuell = pakete.filter((p) => p.steuerung && !p.steuerung.historisch && !ERLEDIGT.includes(p.status))
    .sort((a, b) => (a.steuerung.rang ?? 99) - (b.steuerung.rang ?? 99) || RANG[a.prio] - RANG[b.prio]
      || mitte(restAufwand(a)) - mitte(restAufwand(b)) || a.id.localeCompare(b.id));
  const fehlt = (p) => p.abhaengigkeiten.filter((a) => !ERLEDIGT.includes(nach.get(a)?.status));
  const eintrag = (p, mehr = {}) => ({
    id: p.id, titel: p.titel, prio: p.prio, status: p.status, rang: p.steuerung.rang, pruefung: p.steuerung.pruefung,
    branch: p.branch, abhaengigkeiten: p.abhaengigkeiten.map((a) => `${a} (${nach.get(a)?.status ?? "unbekannt"})`),
    gibtFrei: aktuell.filter((q) => q.abhaengigkeiten.includes(p.id)).map((q) => q.id), ...mehr,
  });
  const r = { offen: [], bereit: [], konflikt: [], blockiert: [], altbestand: 0 };
  /* Begonnene Arbeit mit Zweig belegt ihren Schreibbereich, auch wenn sie gerade nicht abschließbar ist. */
  const belegt = aktuell.filter((p) => OFFEN.includes(p.status) && (p.branch || !p.steuerung.blockade));
  const sperren = (p) => {
    const geschuetzt = p.steuerung.freigabe ? [] : geschuetzte(p.steuerung.schreibbereich);
    return [
      p.steuerung.blockade,
      ohneGrund(p) ? "Quellfehler: BLOCKED ohne Blockadegrund und ohne Abhängigkeit" : null,
      geschuetzt.length ? `geschützte Pfade ohne eingetragene Betreiberfreigabe (${geschuetzt.join(", ")})` : null,
      fehlt(p).length ? `wartet auf ${fehlt(p).join(", ")}` : null,
    ].filter(Boolean);
  };
  for (const p of aktuell) {
    const gruende = sperren(p);
    if (gruende.length) { r.blockiert.push(eintrag(p, { gruende })); continue; }
    if (OFFEN.includes(p.status)) { r.offen.push(eintrag(p)); continue; }
    const mit = belegt.map((q) => ({ id: q.id, was: ueberschneidung(p, q) })).filter((x) => x.was.length);
    if (mit.length) r.konflikt.push(eintrag(p, { mit }));
    else { r.bereit.push(eintrag(p)); belegt.push(p); }
  }
  r.altbestand = pakete.filter((p) => !p.steuerung && !ERLEDIGT.includes(p.status)).length;
  return r;
}

/** Hinweise: offene Pakete, deren Zweig schon vollständig im aktuellen Stand liegt (Status nachführen). */
function integrierteZweige(offen, wurzel = REPO) {
  const git = (...a) => { try { execFileSync("git", a, { cwd: wurzel, stdio: "ignore" }); return true; } catch { return false; } };
  return offen.filter((p) => p.branch && [`origin/${p.branch}`, p.branch].some((z) => git("rev-parse", "--verify", "-q", z))
    && [`origin/${p.branch}`, p.branch].filter((z) => git("rev-parse", "--verify", "-q", z))
      .every((z) => git("merge-base", "--is-ancestor", z, "HEAD"))).map((p) => p.id);
}

export function main(argv, say = (s) => console.log(s), pakete = null) {
  if (argv.some((a) => a !== "--json")) { say("Aufruf: node werkzeug/naechstes-paket.mjs [--json]"); return 2; }
  const liste = pakete ?? paketeAus();
  const fehler = pruefeQuelle(liste);
  if (fehler.length) { say(`SSOT ungültig:\n${fehler.join("\n")}`); return 2; }
  const l = lage(liste);
  const code = l.bereit.length ? 0 : 1;
  if (argv.includes("--json")) { say(JSON.stringify(l, null, 2)); return code; }
  const kopf = (e) => `  ${e.id}  ${e.prio}${e.rang ? ` Rang ${e.rang}` : ""}  Prüfung ${e.pruefung}`;
  const frei = (e) => (e.gibtFrei.length ? `; gibt frei: ${e.gibtFrei.join(", ")}` : "");
  say(`Nächstes Paket: ${l.bereit[0]?.id ?? "keines bereit"}`);
  say(`\nOFFEN auf Zweig (zuerst abschließen): ${l.offen.length}`);
  for (const e of l.offen) say(`${kopf(e)}  ${e.status}  ${e.branch ?? "ohne Zweig"}${frei(e)}`);
  say(`\nBEREIT: ${l.bereit.length}`);
  for (const e of l.bereit) say(`${kopf(e)}  ${e.titel}${e.abhaengigkeiten.length ? `; nach ${e.abhaengigkeiten.join(", ")}` : ""}${frei(e)}`);
  say(`\nSCHREIBKONFLIKT: ${l.konflikt.length}`);
  for (const e of l.konflikt) say(`${kopf(e)}  mit ${e.mit.map((x) => `${x.id} (${x.was.join(", ")})`).join("; ")}`);
  say(`\nBLOCKIERT: ${l.blockiert.length}`);
  for (const e of l.blockiert) say(`  ${e.id}  ${e.prio}  ${e.gruende.join("; ")}${e.branch && OFFEN.includes(e.status) ? `  (Zweig ${e.branch})` : ""}`);
  say(`\nAltbestand ohne Steuerangaben (nie vorgeschlagen): ${l.altbestand}`);
  if (!pakete) for (const id of integrierteZweige([...l.offen, ...l.blockiert.filter((e) => OFFEN.includes(e.status))])) say(`HINWEIS ${id}: Zweig liegt vollständig in HEAD, Status in der SSOT nachführen.`);
  return code;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1])) {
  try { process.exitCode = main(process.argv.slice(2)); }
  catch (e) { console.error(`FEHLER: ${e.message}`); process.exitCode = 2; }
}
