#!/usr/bin/env node
/* ==========================================================================
   LÖSCHBUCH-MARKEN (Voraussetzung vor dem ersten Einschalten von CENTRIC_LOESCHBUCH)

   Was: Die Stand-Marken `loeschbuch:stand:<raum>` der Ablage sagen der Freigabe, wie viele Einträge des Löschbuchs ein Raum schon
   angewandt hat. Vor der Korrektur P0 konnte eine Marke ein „vollständig angewandt“ behaupten, das die Ablage nicht trägt.
   Dieses Werkzeug zeigt den Zustand (nur lesend) und entfernt die Marken; der Start mit CENTRIC_LOESCHBUCH=true wendet dann das
   Buch auf jeden Raum an (idempotent) und baut die Marken neu auf. Nichts anderes wird verändert; Buch, Bestände und Konten
   bleiben unberührt. Räume, die nicht freigegeben werden könnten (Buch nicht prüfbar, Raum gelöscht, Marke länger als das Buch),
   nennt `--pruefen` vorher.

   Entfernt wird NUR, wenn Buch und Anker in Ordnung sind und keine Marke auffällt (länger als das Buch, fremdes Buch,
   beschädigt). Sonst Ausgang 1 und nichts geändert: das ist ein Befund für INCIDENT-RUNBOOK §17, kein Fall für dieses Werkzeug.

   Aufruf (Dienst vorher stoppen — die Ablage gehört immer nur einem Prozess):

     docker compose -f deploy/compose.yml stop centric-dp-web
     CENTRIC_DATEN=/pfad/zu/data CENTRIC_ZUSTAND=/pfad/zu/zustand \
       node --env-file=/opt/apps/centric-dienstplanung/.env werkzeug/loeschbuch-marken.mjs --pruefen
     ... werkzeug/loeschbuch-marken.mjs --entfernen --ja [--sicherung <Datei>]
     ... werkzeug/loeschbuch-marken.mjs --zurueck <Datei> --ja         (Rückweg: gesicherte Marken wieder anlegen)
     docker compose -f deploy/compose.yml start centric-dp-web

   `--entfernen` schreibt vorher die Liste der Marken (nur Kennungen und Zahlen, Rechte 0600, nie überschrieben) nach
   `<CENTRIC_ZUSTAND>/loeschbuch-marken-vor-<Zeitstempel>.json`, wenn keine `--sicherung` genannt ist.
   Ausgabe: Zahlen und Kurzkennungen, keine Raumnamen.
   Ausgang: 0 = in Ordnung bzw. ausgeführt, 1 = abgelehnt oder Fehler (nichts geändert), 2 = `--pruefen` sieht gesperrte oder nicht lesbare Räume voraus.
   `--pruefen` nennt zusätzlich, was das Anwenden des Buchs an den Beständen änderte (Zeile „Anwenden des Buchs ändert“): erwartet 0.
   ========================================================================== */

import path from "node:path";
import { createHash } from "node:crypto";
import { open, readFile } from "node:fs/promises";
import { fileURLToPath, pathToFileURL } from "node:url";

const WURZEL = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const imp = (p) => import(pathToFileURL(path.join(WURZEL, p)).href);
const ab = (text) => { process.stderr.write(`FEHLER: ${text}\n`); process.exit(1); };
const arg = (n) => { const i = process.argv.indexOf(n); return i > 0 ? process.argv[i + 1] : undefined; };
/** Innerhalb der Sperre: werfen statt beenden, damit die Sperre freigegeben wird. */
const stop = (text) => { throw Object.assign(new Error(text), { abbruch: true }); };
const kurz = (raum) => createHash("sha256").update(String(raum)).digest("hex").slice(0, 8);
const zeile = (t) => process.stdout.write(`${t}\n`);

async function sichern(datei, vorher) {
  const fh = await open(datei, "wx", 0o600);
  try { await fh.writeFile(JSON.stringify({ fassung: 1, marken: vorher })); await fh.sync(); } finally { await fh.close(); }
}

async function main() {
  const modi = ["--pruefen", "--entfernen", "--zurueck"].filter((m) => process.argv.includes(m));
  if (modi.length !== 1) ab("Genau einen Modus nennen: --pruefen, --entfernen oder --zurueck <Datei>. Lies den Kopf dieser Datei.");
  const modus = modi[0];
  if (modus !== "--pruefen" && !process.argv.includes("--ja")) ab("Zur Sicherheit ist --ja nötig. Lies den Kopf dieser Datei.");
  const daten = process.env.CENTRIC_DATEN;
  if (!daten) ab("CENTRIC_DATEN fehlt (Pfad des Datenordners).");
  if (!process.env.CENTRIC_ZUSTAND) ab("CENTRIC_ZUSTAND fehlt (Pfad des Zustandsordners).");
  if (!process.env.CENTRIC_PFEFFER) ab("CENTRIC_PFEFFER fehlt.");
  const { ablageBelegen } = await imp("server/lib/prozesssperre.mjs");
  const sperre = await ablageBelegen(daten, { puls: false, wartenMs: 0 });
  if (!sperre.ok) ab(`${sperre.grund} Den Server zuerst stoppen.`);
  let ausgang = 0;
  try {
    const { getStore } = await imp("server/lib/ablage.mjs");
    const L = await imp("server/lib/loeschbuch.mjs");
    const store = getStore({ name: "centric", consistency: "strong" });
    if (modus === "--pruefen") {
      const b = await L.markenBefund(store);
      const je = (s) => b.marken.filter((m) => m.status === s).length;
      zeile(`Buch: ${b.buch.ok ? "in Ordnung" : `NICHT in Ordnung (${b.buch.grund})`}, ${b.buch.eintraege} Einträge`);
      zeile(`Räume: ${b.raeume}; Marken: ${b.marken.length} (in Ordnung ${je("ok")}, älteres Buch ${je("alt")}, länger als das Buch ${je("kuerzer")}, fremd ${je("fremd")}, beschädigt ${je("beschaedigt")}); Räume ohne Marke (einschließlich Konten): ${b.ohneMarke}`);
      if (b.raumGeloescht.length) zeile(`Räume mit Löscheintrag „Raum“ (gesperrt ohne Ausnahme): ${b.raumGeloescht.map(kurz).join(", ")}`);
      for (const m of b.marken.filter((x) => ["kuerzer", "fremd", "beschaedigt"].includes(x.status))) zeile(`Auffällige Marke ${kurz(m.raum)}: ${m.status}`);
      zeile(`Vorhersage beim Start mit CENTRIC_LOESCHBUCH=true: ${b.gesperrtVorhersage} gesperrte(r) Raum/Räume.`);
      /* Was das Anwenden des Buchs an den Beständen änderte (nur gerechnet, nichts geschrieben). Erwartet 0 ohne Wiederherstellung. */
      const v = await L.anwendungsVorschau(store);
      if (v.buch) {
        zeile(`Anwenden des Buchs ändert: ${v.aenderungen} Löschung(en) in ${v.raeumeMitAenderung} Raum/Räumen, ${v.konten} Konto/Konten noch in der Ablage`
          + `${v.nichtLesbar ? `, ${v.nichtLesbar} Raum/Räume nicht lesbar` : ""}.`);
        if (v.aenderungen || v.konten || v.nichtLesbar)
          zeile("HINWEIS: Erwartet ist 0 (keine Wiederherstellung seit den Löschungen). Jede Zahl darüber vor dem Einschalten erklären (INCIDENT-RUNBOOK §17).");
        if (v.nichtLesbar) ausgang = 2;
      }
      zeile(b.auffaellig || !b.buch.ok ? "Entfernen der Marken: NICHT zulässig (zuerst klären)." : "Entfernen der Marken: zulässig.");
      if (b.gesperrtVorhersage) ausgang = 2;
    } else if (modus === "--entfernen") {
      const befund = await L.markenBefund(store);
      if (!befund.buch.ok) stop(`Buch nicht in Ordnung (${befund.buch.grund}). Nichts geändert.`);
      if (befund.auffaellig) stop(`${befund.auffaellig} auffällige Marke(n). Nichts geändert (INCIDENT-RUNBOOK §17).`);
      const { zustandsVerzeichnis } = await imp("server/lib/schluesselepoche.mjs");
      const datei = arg("--sicherung") || path.join(zustandsVerzeichnis(), `loeschbuch-marken-vor-${new Date().toISOString().replace(/[:.]/g, "-")}.json`);
      const vorher = befund.marken.map((m) => ({ raum: m.raum, id: m.id, n: m.n }));
      try { await sichern(datei, vorher); } catch (e) { stop(`Sicherung der Marken nicht möglich (${e && e.code || e}). Nichts geändert.`); }
      const r = await L.markenEntfernen(store);
      if (!r.ok) stop(`abgelehnt (${r.grund}). Nichts geändert.`);
      zeile(`${r.entfernt} Marke(n) entfernt; Liste gesichert in ${datei}. Dienst starten, Startprotokoll „Löschbuch: N Räume geprüft“ lesen.`);
    } else {
      const datei = arg("--zurueck");
      if (!datei) stop("--zurueck braucht die Datei der Sicherung.");
      let o;
      try { o = JSON.parse(await readFile(datei, "utf8")); } catch { stop("Sicherungsdatei nicht lesbar."); }
      const r = await L.markenZurueck(store, o && o.fassung === 1 ? o.marken : null);
      if (!r.ok) stop(`abgelehnt (${r.grund}). Nichts geändert.`);
      zeile(`${r.angelegt} Marke(n) wieder angelegt (vorhandene Marken bleiben).`);
    }
  } finally { await sperre.freigeben(); }
  process.exit(ausgang);
}
main().catch((e) => ab(e && e.abbruch ? e.message : String(e && e.message || e)));
