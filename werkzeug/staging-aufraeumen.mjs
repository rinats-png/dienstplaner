/* ==========================================================================
   STAGING-AUFRAEUMEN — entfernt genau die Wegwerfdaten der Gate-Proben

   Läuft ausschließlich im Staging-Container:
     node /app/werkzeug/staging-aufraeumen.mjs

   Keine Argumente, keine Muster, keine Suche nach „allem, was so ähnlich
   heißt". Die Liste der Räume steht hier fest:

     ppg-gate-a    Betrieb ppg-gate-a-m     (staging-smoke.mjs)
     ppg-gate-b    Betrieb ppg-gate-b-m     (staging-smoke.mjs)
     ppg-gate-geo  Betrieb ppg-gate-geo-m   (staging-geo.mjs)

   Vor dem Löschen wird jeder dieser Räume geprüft:
     - gibt es einen Bestand, enthält er genau den erwarteten Betrieb, und
       dessen Name beginnt mit „WEGWERFPROBE“;
     - jeder Zugang des Raums trägt einen Namen mit „WEGWERFPROBE“;
     - es gibt keine persönlichen Mitgliedschaften (Accounts) im Raum — die
       Proben legen keine an.
   Weicht irgendetwas ab, wird NICHTS gelöscht, in keinem der Räume (Exit 3).

   Gelöscht wird mit der Funktion des Produkts (lib/raumloeschung.mjs),
   dazu der Kalender-Index feedperson:<raum>:*, den sie nicht kennt.
   Danach wird nachgewiesen: Räume, Zugänge, Feeds, Sitzungen weg — und
   alle anderen Räume und Zugänge unverändert vorhanden.

   Ausgegeben werden nur Raumnamen und Anzahlen, keine Codes, Prüfsummen,
   Sitzungsmerkmale oder Feed-Geheimnisse.

   W72 — ALTMARKER „PPG-GATE“ (vor W60 angelegte Gate-Räume), nur ausdrücklich:
     node /app/werkzeug/staging-aufraeumen.mjs --altmarker-ppg              Trockenlauf (Standard): nur Aufnahme, nichts gelöscht
     node /app/werkzeug/staging-aufraeumen.mjs --altmarker-ppg --ausfuehren  löscht
   Dieselbe feste Raumliste, dieselben Prüfungen, aber statt der Kennzeichnung „WEGWERFPROBE“ genau das Altmuster der
   Proben vor W60 UND das Wegwerf-Kennzeichen „(Wegwerf)“ im Betriebsnamen:
     ppg-gate-a    Betrieb „PPG-GATE Betrieb A (Wegwerf)“, Zugänge „PPG-GATE A <rolle> <person>“
     ppg-gate-b    Betrieb „PPG-GATE Betrieb B (Wegwerf)“, Zugänge „PPG-GATE B <rolle> <person>“
     ppg-gate-geo  Betrieb „PPG-GATE Geobetrieb (Wegwerf)“, Zugänge „PPG-GATE Geo <rolle> <person>“
     Betreiberzugang (Rolle betreiber, ohne Person): „Wegwerf-Betreiber“ (a) bzw. „Wegwerf-Betreiber Standort“ (geo).
   Alles andere — Betriebsname ohne „(Wegwerf)“ (etwa „(verändert)“), neue Kennzeichnung, fremde Zugangsnamen, persönliche
   Mitgliedschaften — heißt: nichts gelöscht, in keinem Raum (Exit 3, fail-closed). Ohne --ausfuehren wird nie gelöscht.

   Exit 0: aufgeräumt und nachgewiesen (oder nichts zu tun; im Trockenlauf: Aufnahme ohne Befund) ·
   1: Löschen oder Nachweis gescheitert · 2: falscher Aufruf ·
   3: unklare Lage, nichts gelöscht — auch, wenn CENTRIC_PFEFFER fehlt
   oder das Widerrufbuch mit diesem Pfeffer nicht prüfbar ist (E-M6).
   ========================================================================== */

import { getStore } from "../server/lib/ablage.mjs";
import { bestandLesen, raumBelegt } from "../server/lib/bestand.mjs";
import { raumLoeschen } from "../server/lib/raumloeschung.mjs";
import { kiRaumBereinigen } from "../server/lib/intelligence/gateway/loeschlauf.mjs";
import { sitzungsSpeicher } from "../server/lib/sitzungen.mjs";
import { pfeffrig } from "../server/lib/codes.mjs";
import { buchGeprueft, NACHTRAG_SCHLUESSEL } from "../server/lib/widerrufbuch.mjs";

const NAME = "STAGING-AUFRAEUMEN";
const MARKE = "WEGWERFPROBE";
const RAEUME = Object.freeze({
  "ppg-gate-a": "ppg-gate-a-m",
  "ppg-gate-b": "ppg-gate-b-m",
  "ppg-gate-geo": "ppg-gate-geo-m",
});
const LISTE = Object.keys(RAEUME);

function abbruch(code, text) {
  console.error(`${NAME}: ABBRUCH — ${text}`);
  process.exit(code);
}
const ARGS = process.argv.slice(2);
const ALT = ARGS.includes("--altmarker-ppg");
const AUSFUEHREN = ARGS.includes("--ausfuehren");
if (ARGS.some((a) => a !== "--altmarker-ppg" && a !== "--ausfuehren") || new Set(ARGS).size !== ARGS.length || (AUSFUEHREN && !ALT))
  abbruch(2, "Ohne Argumente (Kennzeichnung WEGWERFPROBE) oder genau --altmarker-ppg [--ausfuehren].");
/* W72: Altmuster der Gate-Proben vor W60 (Kennzeichnung „PPG-GATE“), je Raum exakt. */
const ALTMUSTER = Object.freeze({
  "ppg-gate-a": { betrieb: "PPG-GATE Betrieb A (Wegwerf)", zugang: /^PPG-GATE A [a-z]+ [a-z0-9]+$/, betreiber: ["Wegwerf-Betreiber"] },
  "ppg-gate-b": { betrieb: "PPG-GATE Betrieb B (Wegwerf)", zugang: /^PPG-GATE B [a-z]+ [a-z0-9]+$/, betreiber: [] },
  "ppg-gate-geo": { betrieb: "PPG-GATE Geobetrieb (Wegwerf)", zugang: /^PPG-GATE Geo [a-z]+ [a-z0-9]+$/, betreiber: ["Wegwerf-Betreiber Standort"] },
});
const KENNZEICHNUNG = ALT ? "Altmuster PPG-GATE (Wegwerf)" : MARKE;

const store = getStore({ name: "centric", consistency: "strong" });
const sitzungen = sitzungsSpeicher();
const gekennzeichnet = (s) => typeof s === "string" && s.startsWith(MARKE);
/** Betriebsname gekennzeichnet: neu „WEGWERFPROBE…“, im Altmodus exakt der alte Name mit „(Wegwerf)“. */
const betriebOk = (raum, name) => (ALT ? name === ALTMUSTER[raum].betrieb : gekennzeichnet(name));
/** Zugang gekennzeichnet: neu „WEGWERFPROBE…“; im Altmodus exakt das Namensmuster des Raums, oder der alte Betreiberzugang
    (Rolle betreiber, ohne Person) mit genau seinem alten Namen. Sammel-Altzugänge tragen keine Rolle: nur das Namensmuster. */
const zugangOk = (raum, k, { sammel = false } = {}) => {
  if (!ALT) return gekennzeichnet(k && k.name);
  const n = k && k.name;
  if (typeof n !== "string") return false;
  if (ALTMUSTER[raum].zugang.test(n)) return true;
  return !sammel && k.rolle === "betreiber" && (k.person === null || k.person === undefined) && ALTMUSTER[raum].betreiber.includes(n);
};

/** Alle Einträge eines Präfixes samt Inhalt. Lesefehler werfen. */
async function eintraege(ablage, praefix) {
  const { blobs } = await ablage.list({ prefix: praefix });
  const aus = [];
  for (const b of blobs) aus.push({ key: b.key, wert: await ablage.get(b.key, { type: "json" }) });
  return aus;
}

/** Was es außerhalb der Gate-Räume gibt — vorher und nachher zu vergleichen. */
async function fremdbestand() {
  const kerne = (await store.list({ prefix: "kern:" })).blobs.map((b) => b.key)
    .filter((k) => !LISTE.includes(k.slice("kern:".length))).sort();
  const konten = {};
  for (const { wert } of await eintraege(store, "konto:")) {
    const r = wert && wert.bestand;
    if (r && !LISTE.includes(r)) konten[r] = (konten[r] || 0) + 1;
  }
  return JSON.stringify({ kerne, konten });
}

/** Bestandsaufnahme eines Gate-Raums; Gründe, warum nicht gelöscht werden darf. */
async function aufnahme(raum, konten, feeds, mitglieder, sammel) {
  const gruende = [];
  const gelesen = await bestandLesen(store, raum);
  const belegt = await raumBelegt(store, raum);
  if (gelesen) {
    const m = Array.isArray(gelesen.bestand && gelesen.bestand.mandanten) ? gelesen.bestand.mandanten : [];
    if (m.length !== 1 || !m[0] || m[0].id !== RAEUME[raum])
      gruende.push(`erwartet genau Betrieb ${RAEUME[raum]}, gefunden: ${m.map((x) => x && x.id).join(", ") || "keinen"}`);
    else if (!betriebOk(raum, m[0].name)) gruende.push(`Betriebsname ohne Kennzeichnung ${KENNZEICHNUNG}`);
  } else if (belegt) gruende.push("Raum belegt, Bestand aber nicht lesbar");
  const eigeneKonten = konten.filter((k) => k.wert && k.wert.bestand === raum);
  const ohneMarke = eigeneKonten.filter((k) => !zugangOk(raum, k.wert)).length;
  if (ohneMarke) gruende.push(`${ohneMarke} Zugang/Zugänge ohne Kennzeichnung ${KENNZEICHNUNG}`);
  const sammelFremd = Object.values(sammel || {}).filter((k) => k && k.bestand === raum && !zugangOk(raum, k, { sammel: true })).length;
  if (sammelFremd) gruende.push(`${sammelFremd} Altzugang/Altzugänge ohne Kennzeichnung`);
  const mitgl = mitglieder.filter((k) => k.split(":").length === 3 && k.split(":")[2] === raum).length;
  if (mitgl) gruende.push(`${mitgl} persönliche Mitgliedschaft(en) — die legen die Proben nie an`);
  const eigeneFeeds = feeds.filter((f) => f.wert && f.wert.bestand === raum).map((f) => f.key.slice("feed:".length));
  return { raum, gruende, vorhanden: !!gelesen || belegt || eigeneKonten.length > 0 || eigeneFeeds.length > 0,
    konten: eigeneKonten.length, feeds: eigeneFeeds };
}

const ergebnisse = [];
function pruef(name, ok, detail = "") {
  ergebnisse.push({ name, ok: !!ok });
  console.log(`  ${ok ? "BESTANDEN     " : "FEHLGESCHLAGEN"}  ${name}${!ok && detail ? ` — ${String(detail).slice(0, 300)}` : ""}`);
}

/* ================================ Lauf ================================== */

console.log(`${NAME} — feste Liste: ${LISTE.join(", ")} · Kennzeichnung ${KENNZEICHNUNG}${ALT && !AUSFUEHREN ? " · TROCKENLAUF" : ""}`);

let aufnahmen, vorher;
try {
  const konten = await eintraege(store, "konto:");
  const feeds = await eintraege(store, "feed:");
  const mitglieder = (await store.list({ prefix: "mitglied:" })).blobs.map((b) => b.key);
  const sammel = await store.get("konten", { type: "json" });
  aufnahmen = [];
  for (const raum of LISTE) aufnahmen.push(await aufnahme(raum, konten, feeds, mitglieder, sammel));
  vorher = await fremdbestand();
} catch (e) {
  abbruch(3, `Bestandsaufnahme nicht möglich (${String(e && e.message || e).slice(0, 160)}). Nichts gelöscht.`);
}

for (const a of aufnahmen)
  console.log(`  ${a.raum}: ${a.vorhanden ? `vorhanden, ${a.konten} Zugang/Zugänge, ${a.feeds.length} Feed(s)` : "nichts vorhanden"}`);
const unklar = aufnahmen.filter((a) => a.gruende.length);
if (unklar.length) {
  for (const a of unklar) for (const g of a.gruende) console.error(`  STOPP ${a.raum}: ${g}`);
  abbruch(3, "Mindestens ein Raum sieht nicht wie Gate-Wegwerfdaten aus. Nichts gelöscht — bitte von Hand ansehen.");
}
/* W72: Altmodus ohne --ausfuehren — Trockenlauf, nie gelöscht. */
if (ALT && !AUSFUEHREN) {
  const zuLoeschen = aufnahmen.filter((x) => x.vorhanden).map((x) => x.raum);
  console.log(`\nTROCKENLAUF: ${zuLoeschen.length ? `würde löschen: ${zuLoeschen.join(", ")}` : "nichts zu tun"} — nichts gelöscht. `
    + "Löschen nur mit --altmarker-ppg --ausfuehren.");
  process.exit(0);
}

/* E-M6: Die Raumlöschung trägt die Codes ins Widerrufbuch (widerrufbuch.mjs), gesiegelt mit einem Schlüssel aus
   CENTRIC_PFEFFER. Ohne den Pfeffer des Servers (Aufruf außerhalb des Containers, fehlende Variable) scheitert das Buch:
   Die Löschung bliebe halb stehen (Kern, Marke und Vermerk als Wiederholungsmarker), und ohne Pfeffer könnte sie ein
   neues Buch mit falschem Siegel anlegen — dann gälte für den Server kein Code mehr. Deshalb vorher prüfen, und bei
   Zweifel nichts löschen (Exit 3). */
if (aufnahmen.some((x) => x.vorhanden)) {
  if (!pfeffrig())
    abbruch(3, "CENTRIC_PFEFFER fehlt — ohne den Pfeffer des Servers ist das Widerrufbuch nicht prüfbar. Nichts gelöscht (im Container aufrufen).");
  try { await buchGeprueft(store); }
  catch (e) {
    abbruch(3, `Widerrufbuch nicht prüfbar (${String(e && e.message || e).slice(0, 160)}). Nichts gelöscht — anderer Pfeffer als der Server?`);
  }
}

/** Fehler der Raumlöschung ohne Schlüsselrest (der könnte eine Code-Prüfsumme sein): nur Art und, bei Buch und
    Nachtrag, der Grund. */
const fehlerText = (/** @type {Array<{schluessel: string, grund: string}>} */ f) => f.map((x) => {
  const art = String(x.schluessel).split(":")[0];
  return x.schluessel === "widerrufbuch" || x.schluessel === NACHTRAG_SCHLUESSEL ? `${art}: ${String(x.grund).slice(0, 120)}` : art;
}).join("; ");

console.log("\nLöschen");
for (const a of aufnahmen.filter((x) => x.vorhanden)) {
  const r = await raumLoeschen(store, sitzungen, a.raum, {
    kiBereinigen: (rm) => kiRaumBereinigen(getStore({ name: "centric-ki-lauf", consistency: "strong" }), rm),
  });
  let index = 0;
  for (const b of (await store.list({ prefix: `feedperson:${a.raum}:` })).blobs) { await store.delete(b.key); index++; }
  pruef(`${a.raum}: gelöscht (${r.geloescht} Einträge, ${index} Kalender-Index)`, r.vollstaendig,
    `${r.fehler.length} Fehler (${fehlerText(r.fehler)})`);
}
if (!aufnahmen.some((x) => x.vorhanden)) console.log("  nichts zu tun");

console.log("\nNachweis");
const kontenNachher = await eintraege(store, "konto:");
const feedsNachher = await eintraege(store, "feed:");
const tNachher = await eintraege(sitzungen, "t:");
for (const a of aufnahmen) {
  pruef(`${a.raum}: kein Betrieb mehr`, !(await raumBelegt(store, a.raum)));
  pruef(`${a.raum}: keine Zugänge mehr`, !kontenNachher.some((k) => k.wert && k.wert.bestand === a.raum));
  const feedsWeg = !feedsNachher.some((f) => f.wert && f.wert.bestand === a.raum);
  let datenWeg = true;
  for (const h of a.feeds) if (await store.get(`feeddaten:${h}`, { type: "json" })) datenWeg = false;
  const indexWeg = (await store.list({ prefix: `feedperson:${a.raum}:` })).blobs.length === 0;
  pruef(`${a.raum}: keine Kalenderfeeds, Feeddaten oder Feed-Index mehr`, feedsWeg && datenWeg && indexWeg);
  pruef(`${a.raum}: keine Sitzungen mehr`, !tNachher.some((s) => s.wert && s.wert.bestand === a.raum));
  let reste = 0;
  for (const p of ["scherbe:", "stand:", "sicherung:", "raummitglied:", "push:", "zustellung:", "zustellclaim:"])
    reste += (await store.list({ prefix: `${p}${a.raum}:` })).blobs.length;
  pruef(`${a.raum}: keine Monatsscherben, Stände, Sicherungen oder Zustellvermerke mehr`, reste === 0, `${reste} Reste`);
}
pruef("alle anderen Räume und Zugänge unverändert vorhanden", (await fremdbestand()) === vorher);

const bestanden = ergebnisse.filter((x) => x.ok).length;
console.log(`\n${NAME}: ${bestanden}/${ergebnisse.length} bestanden`);
process.exit(bestanden === ergebnisse.length ? 0 : 1);
