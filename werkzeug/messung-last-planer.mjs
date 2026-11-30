// Lastmessung der Planer-Funktionen (Nachweis docs/acc45/MESSUNG-LAST-PLANER.md). Rein lokal, synthetisch, deterministisch,
// kein Netzwerk, keine Ablage ausser der Ergebnisdatei, keine Schalter geaendert (PLANER_AN unveraendert; Freigabe je Aufruf).
// Ein Prozess je Groesse und Gruppe; je Lauf ein frischer Bestand (Zwischenspeicher haengen am Objekt). RSS-Spitze: Messfaden.
//
// Aufruf: node --max-old-space-size=1536 --expose-gc werkzeug/messung-last-planer.mjs <personen> <planer|verbessern|warnung> <ergebnis.jsonl> [laeufe=3] [typisch|viele]
// Auswertung (Median und Maximum der Laeufe 1 bis n je Szenario, Groesse und Messung): node werkzeug/messung-last-planer.mjs --auswerten <ergebnis.jsonl>
// Dieses Skript misst nur die reinen Engine-Funktionen ohne Server. Den Server (HTTP, Ablage, Bremsen) misst das vorhandene werkzeug/last/lauf.mjs (WP-28), nicht die Planer-Wege.
// Szenario typisch: jede 11. Stelle (Tag x Dienst) um 15 % des Bedarfs unterbesetzt; viele: jede 3. Stelle um 40 %, dazu Nachtdienst an 5 Tagen ganz leer.
import { appendFileSync, readFileSync } from "node:fs";
import { Worker } from "node:worker_threads";
import v8 from "node:v8";
import { baueLeerenBetrieb } from "../server/lib/leerbetrieb.mjs";
import { planeVorschlag, planerEinstieg, nachpruefen } from "../server/lib/engine/planer.mjs";
import { erfuellungsbericht } from "../server/lib/engine/erfuellungsbericht.mjs";
import { planVerbessern, verbesserungNachrechnen, verbessernNeueBefunde } from "../server/lib/engine/planer-verbessern.mjs";
import { vorschlagBasis, uebernahmeAnwenden } from "../server/lib/engine/planer-uebernahme.mjs";
import { neuesVorgabenBudget } from "../server/lib/vorgabenwirkung.mjs";
import { mitTagesdatum } from "../server/lib/engine/zeit.mjs";
import { dow } from "../server/lib/regelwerk.mjs";

const N = Number(process.argv[2]), GRUPPE = process.argv[3], AUS = process.argv[4], LAEUFE = Number(process.argv[5] || 3), SZ = process.argv[6] || "typisch";
if (process.argv[2] === "--auswerten") {
  const med = (a) => [...a].sort((x, y) => x - y)[Math.floor(a.length / 2)], gr = new Map();
  let text;
  try { text = readFileSync(process.argv[3], "utf8"); } catch { console.error("Ergebnisdatei nicht lesbar: " + process.argv[3]); process.exit(2); }
  for (const l of text.trim().split(/\r?\n/)) {
    const o = JSON.parse(l);
    if (o.lauf >= 1 && o.wandMs !== undefined) { const k = `${o.szenario} ${String(o.n).padStart(3)} ${o.name}`; gr.set(k, [...(gr.get(k) || []), o]); }
  }
  for (const [k, l] of gr) console.log(k.padEnd(52), `Wand Median ${med(l.map((o) => o.wandMs))} Max ${Math.max(...l.map((o) => o.wandMs))} ms | CPU Median ${med(l.map((o) => o.cpuMs))} ms | RSS-Spitze Max ${Math.max(...l.map((o) => o.rssSpitzeMB))} MB`);
  process.exit(0);
}
if (!Number.isInteger(N) || N < 1 || N > 5000 || !["planer", "verbessern", "warnung"].includes(GRUPPE) || !AUS || !["typisch", "viele"].includes(SZ) || !Number.isInteger(LAEUFE) || LAEUFE < 1) {
  console.error("Aufruf: <personen> <planer|verbessern|warnung> <ergebnis.jsonl> [laeufe=3] [typisch|viele]  oder  --auswerten <ergebnis.jsonl>");
  process.exit(2);
}
const YM = "2026-12", HEUTE = "2026-11-30", T0 = "2026-11-28T10:00:00.000Z";
const FREI = { betrieb: { an: true, am: T0, vonRolle: "leitung" }, betriebsratFrage: { antwort: "nein", am: T0, vonRolle: "leitung" }, planerSchalter: { an: true, am: T0, vonRolle: "leitung" } };
const tag = (i) => `${YM}-${String(i).padStart(2, "0")}`;
const LUECKE = SZ === "viele" ? { jede: 3, anteil: 0.4 } : { jede: 11, anteil: 0.15 };
const pid = (i) => `tp-${1000 + i}`;

/** Synthetischer Betrieb: Fruehdienst, Spaetdienst, Nachtdienst; Bedarf je Dienst mit der Zahl der Personen skaliert; 40 % mit Testqualifikation;
    Bestandsplan mit Rotation (Ruhezeit, Folge beachtet), jede 11. Stelle teilbesetzt (offene Luecken), Abwesenheiten, Anheftungen, zwei Verteilungsvorgaben,
    je 1 Ruhezeit- und Urlaubskonflikt je 40 Personen (mindestens 2). */
function bauen(n) {
  const m = baueLeerenBetrieb({ name: "Lastmessung", branche: "pflege", email: "test@example.org", land: "HE", raum: "r-test" }).mandanten[0];
  const e = m.einheiten[0].id;
  m.qualifikationen.push({ id: "qt", name: "Testqualifikation", kurz: "TQ", ebene: "betrieb", bezug: "person", gueltigMonate: null, nachweisPflicht: false, fachkraft: false });
  m.personen = Array.from({ length: n }, (_, i) => ({ id: pid(i), vorname: "Test", nachname: `Person${i}`, geburtstag: "1980-05-05", eintritt: "2020-01-01",
    zugehoerigkeit: [{ einheitId: e, ab: "2020-01-01" }], wochenstunden: i % 4 ? 40 : 30, status: "aktiv", qualifikationen: i % 5 < 2 ? ["qt"] : [] }));
  const bedarf = [Math.ceil(0.22 * n), Math.ceil(0.18 * n), Math.ceil(0.08 * n)];
  m.dienstarten.forEach((d, k) => { const b = bedarf[k]; const w = Math.ceil(b * 0.8);
    d.mindest = { mo_do: b, fr: b, sa: w, so: w }; d.mindestQual = { qt: Math.ceil(b * 0.25) }; });
  const vt = (id, abw) => ({ id, name: `Naechte ${id}`, regelart: "verteilungsregel", parameter: { groesse: "nachtdienste", maxAbweichung: abw },
    geltung: { art: "betrieb" }, staerke: "soll", prioritaet: 1, status: "aktiv", grundlage: { art: "hausregel" }, bezug: "monat" });
  m.vorgaben = [vt("vt-1", 1), vt("vt-2", 2)];
  m.einstellungen.kiSteuerung = structuredClone(FREI);
  const urlaubVon = new Map();
  for (let i = 3; i < n; i += 17) { urlaubVon.set(i, 3 + (i % 10)); m.abwesenheiten.push({ id: `a-${i}`, personId: pid(i), art: "urlaub", von: tag(3 + (i % 10)), bis: tag(9 + (i % 10)) }); }
  const abwesend = (i, t) => urlaubVon.has(i) && t >= urlaubVon.get(i) && t <= urlaubVon.get(i) + 6;
  const last = new Array(n).fill(-9), lastD = new Array(n).fill(0), lauf = new Array(n).fill(0), nacht = new Array(n).fill(0), summe = new Array(n).fill(0);
  let ptr = 0, slot = 0;
  for (let t = 1; t <= 31; t++) {
    const w = dow(tag(t)), art = w < 4 ? "mo_do" : w === 4 ? "fr" : w === 5 ? "sa" : "so";
    const heute = new Set();
    m.dienstarten.forEach((d, k) => {
      let brauch = d.mindest[art] - (slot++ % LUECKE.jede === 0 ? Math.max(1, Math.round(d.mindest[art] * LUECKE.anteil)) : 0) - (SZ === "viele" && k === 2 && t >= 10 && t <= 14 ? 99999 : 0), qual = d.mindestQual.qt;
      for (let s = 0; s < n && brauch > 0; s++) {
        const i = (ptr + s) % n, p = m.personen[i];
        const folge = last[i] === t - 1;
        if (heute.has(i) || abwesend(i, t) || summe[i] >= 22 || (folge && (lastD[i] > k || lauf[i] >= 5 || (k === 2 && nacht[i] >= 3)))) continue;
        if (qual > 0 && !p.qualifikationen.length) continue;
        if (qual > 0) qual--;
        m.abweichungen[`${p.id}|${tag(t)}`] = d.id; heute.add(i); summe[i]++;
        lauf[i] = folge ? lauf[i] + 1 : 1; nacht[i] = k === 2 ? (folge ? nacht[i] + 1 : 1) : 0; last[i] = t; lastD[i] = k; brauch--; ptr = i + 1;
      }
    });
  }
  const k = Math.max(2, Math.round(n / 40)), konflikte = [];
  for (let j = 0; j < k; j++) {   // Ruhezeitkonflikt: Spaet am Vortag, Frueh am Tag (8 h); Urlaubskonflikt: Dienst trotz Urlaub
    const d = 8 + (j % 15), a = n - 1 - j, b = n - 1 - k - j;
    m.abweichungen[`${pid(a)}|${tag(d - 1)}`] = "S"; m.abweichungen[`${pid(a)}|${tag(d)}`] = "F"; konflikte.push({ i: a, d: tag(d), da: "F" });
    m.abwesenheiten.push({ id: `ak-${b}`, personId: pid(b), art: "urlaub", von: tag(d + 5), bis: tag(d + 5) }); m.abweichungen[`${pid(b)}|${tag(d + 5)}`] = "S"; konflikte.push({ i: b, d: tag(d + 5), da: "S" });
  }
  m.angeheftet = {};
  const eintraege = Object.entries(m.abweichungen).filter(([key]) => key.slice(-10) > "2026-12-04");
  eintraege.forEach(([key], j) => { if (j % 33 === 0) m.angeheftet[key] = { am: T0, vonRolle: "leitung" }; });
  for (let i = 0; i < n; i += 40) { const key = `${pid(i)}|${tag(20 + (i % 5))}`; if (!(key in m.abweichungen)) { m.abweichungen[key] = "-"; m.angeheftet[key] = { am: T0, vonRolle: "leitung" }; } }
  return { m, konflikte };
}

/* ---------- Messung: Wanduhr, CPU, RSS-Spitze (Messfaden liest den RSS des Prozesses, solange der Hauptfaden rechnet), Heap ---------- */
const sab = new SharedArrayBuffer(8), spitze = new Float64Array(sab);
new Worker(`const { workerData: s } = require("node:worker_threads"); const a = new Float64Array(s);
  setInterval(() => { const r = process.memoryUsage.rss(); if (r > a[0]) a[0] = r; }, 15).unref();`, { eval: true, workerData: sab }).unref();
const mb = (x) => Math.round(x / 1048576 * 10) / 10;
const kb = (x) => Math.round(x / 102.4) / 10;
function messen(name, f) {
  globalThis.gc(); spitze[0] = process.memoryUsage.rss();
  const rss0 = spitze[0], c0 = process.cpuUsage(), t0 = performance.now();
  let ergebnis, fehler = null;
  try { ergebnis = f(); } catch (x) { fehler = String(x && x.message ? x.message : x).slice(0, 120); }
  const ms = performance.now() - t0, c = process.cpuUsage(c0), h = v8.getHeapStatistics();
  const rss1 = process.memoryUsage.rss();
  return { ergebnis, zeile: { name, wandMs: Math.round(ms), cpuMs: Math.round((c.user + c.system) / 1000), rssSpitzeMB: mb(Math.max(spitze[0], rss1)), rssZuwachsMB: mb(Math.max(spitze[0], rss1) - rss0),
    heapGesamtMB: mb(h.total_heap_size), heapGenutztMB: mb(h.used_heap_size), fehler } };
}
const groesseKB = (x) => kb(Buffer.byteLength(JSON.stringify(x)));
const schreib = (z) => appendFileSync(AUS, `${JSON.stringify({ n: N, szenario: SZ, gruppe: GRUPPE, node: process.version, ...z })}\n`);

function planerGruppe(nr) {
  const { m } = bauen(N);
  const o = { freigabe: true };
  const r = messen("planeVorschlag", () => mitTagesdatum("2026-11-28", () => planeVorschlag(m, YM, o)));
  const e = r.ergebnis;
  const info = { status: e.status, grund: e.grund, gesetzt: e.gesetzt.length, offen: e.offen.length, offenAufwand: e.offen.filter((x) => x.grund === "aufwand").length,
    offenGrund: [...new Set(e.offen.map((x) => x.grund || "-"))], aufwand: e.aufwand && { verbraucht: e.aufwand.verbraucht, grenze: e.aufwand.grenze, ausgeschoepft: e.aufwand.ausgeschoepft,
      planbefundVerbraucht: e.aufwand.planbefund && e.aufwand.planbefund.verbraucht }, verbessert: e.verbessert, ergebnisKB: groesseKB(e) };
  schreib({ lauf: nr, ...r.zeile, ...info });
  if (e.status !== "ok") return;
  const bm = bauen(N).m;
  const b = messen("erfuellungsbericht", () => mitTagesdatum("2026-11-28", () => erfuellungsbericht(bm, e)));
  schreib({ lauf: nr, ...b.zeile, ok: b.ergebnis.ok, grund: b.ergebnis.grund || null, berichtKB: b.ergebnis.ok ? groesseKB(b.ergebnis) : null });
  const nm = bauen(N).m, eigene = e.gesetzt;
  const np = messen("nachpruefen", () => mitTagesdatum("2026-11-28", () => nachpruefen(nm, { ...nm, abweichungen: e.abweichungen }, eigene, neuesVorgabenBudget())));
  schreib({ lauf: nr, ...np.zeile, durch: np.ergebnis.durch, eigene: eigene.length });
  const sm = bauen(N).m, vs = { status: "ok", ym: YM, gesetzt: e.gesetzt.slice(0, 2000), basis: null };
  const ba = messen("vorschlagBasis", () => vorschlagBasis(sm, YM));
  vs.basis = ba.ergebnis; schreib({ lauf: nr, ...ba.zeile });
  const ue = messen("uebernahmeAnwenden", () => mitTagesdatum("2026-11-28", () => uebernahmeAnwenden(sm, YM, vs, vs.gesetzt.map((g) => ({ personId: g.personId, datum: g.datum, dienstId: g.dienstId })),
    { rolle: "leitung", demo: false, jetzt: T0, freigabe: true, bestaetigt: true })));
  const u = ue.ergebnis;
  schreib({ lauf: nr, ...ue.zeile, ok: u.ok, grund: u.grund || null, eintraege: vs.gesetzt.length, ueberUebernahmeGrenze: e.gesetzt.length > 2000,
    patchKB: u.ok ? groesseKB(u.patch) : null, rueckgaengigKB: u.ok ? groesseKB(u.rueckgaengig) : null, aenderungenKB: u.ok ? groesseKB(u.aenderungen) : null });
  const antwort = { ok: true, vorschlag: "pv-x", ym: YM, eintraege: e.gesetzt.map((g, index) => ({ index, ...g })), offen: e.offen.length, bericht: b.ergebnis };
  schreib({ lauf: nr, name: "antwortJSON", antwortKB: groesseKB(antwort), bestandKB: groesseKB(sm), abweichungenKB: groesseKB(sm.abweichungen) });
  if (nr === 1) {   // Speicher je gehaltenem Vorschlag: 50 eingefrorene Kopien, Heap nach gc
    globalThis.gc(); const h0 = v8.getHeapStatistics().used_heap_size;
    const gehalten = Array.from({ length: 50 }, () => Object.freeze({ gesetzt: Object.freeze(e.gesetzt.map((g) => Object.freeze({ personId: g.personId, datum: g.datum, dienstId: g.dienstId, art: g.art }))) }));
    globalThis.gc(); const h1 = v8.getHeapStatistics().used_heap_size;
    schreib({ lauf: nr, name: "heapJeVorschlag", eintraege: e.gesetzt.length, kbJeVorschlag: kb((h1 - h0) / gehalten.length), byteJeEinteilung: e.gesetzt.length ? Math.round((h1 - h0) / gehalten.length / e.gesetzt.length) : null });
  }
  if (nr === 1) { const { m: em } = bauen(N); const x = messen("planerEinstieg", () => mitTagesdatum("2026-11-28", () => planerEinstieg(em, YM, { freigabe: true, knopf: true, heute: "2026-11-28" })));
    schreib({ lauf: nr, ...x.zeile, status: x.ergebnis.status, voraussetzungen: (x.ergebnis.voraussetzungen || []).length }); }
}

function verbessernGruppe(nr) {
  const { m, konflikte } = bauen(N);
  const r = messen("planVerbessern", () => planVerbessern(m, YM, { heute: HEUTE }));
  const e = r.ergebnis;
  schreib({ lauf: nr, ...r.zeile, ok: e.ok, grund: e.grund || null, konflikte: e.konflikte, aenderungen: e.ok ? e.aenderungen.length : null, ungeprueft: e.ungeprueft, unveraendert: e.unveraendert,
    mitgeloest: e.mitgeloest, aufwand: e.aufwand && { verbraucht: e.aufwand.verbraucht, grenze: e.aufwand.grenze, ausgeschoepft: e.aufwand.ausgeschoepft }, ergebnisKB: groesseKB(e) });
  const { m: nm } = bauen(N);
  const k = konflikte[0], q = nm.personen.findIndex((p, i) => !nm.abweichungen[`${p.id}|${k.d}`] && i < N - 2 * konflikte.length && !nm.abwesenheiten.some((a) => a.personId === p.id && a.von <= k.d && a.bis >= k.d));
  const ae = e.ok && e.aenderungen.length ? e.aenderungen.map(({ wirkung: _w, ...rest }) => rest) : [{ typ: "ersetzen", datum: k.d, dienstId: k.da, vonPersonId: pid(k.i), nachPersonId: pid(q), grund: "ruhezeit" }];
  const x = messen("verbesserungNachrechnen", () => verbesserungNachrechnen(nm, YM, ae, { heute: HEUTE }));
  schreib({ lauf: nr, ...x.zeile, ok: x.ergebnis.ok, grund: x.ergebnis.grund || null, pruefung: x.ergebnis.pruefung || null, aenderungenZahl: ae.length, ausPlanVerbessern: e.ok && e.aenderungen.length > 0 });
}

function warnungGruppe(nr) {
  for (const [paare, eng] of [[1, false], [10, false], [10, true], [50, false], [50, true]]) {
    const { m: nachher } = bauen(N), vorher = structuredClone(nachher), liste = [];
    const tage = Array.from({ length: paare }, (_, j) => (eng ? 10 + (j % 5) : 2 + Math.floor((j * 28) / paare)));
    for (let j = 0; j < paare && liste.length < paare; j++) {
      const t = tag(tage[j]);
      const pi = nachher.personen.findIndex((p, i) => nachher.abweichungen[`${p.id}|${t}`] === "F" && !nachher.angeheftet[`${p.id}|${t}`] && !liste.some((l) => l.datum === t && (l.wiederPersonId === p.id)) && i >= 0);
      const qi = nachher.personen.findIndex((p) => !nachher.abweichungen[`${p.id}|${t}`] && !liste.some((l) => l.datum === t && l.freiPersonId === p.id) && !nachher.abwesenheiten.some((a) => a.personId === p.id && a.von <= t && a.bis >= t));
      if (pi < 0 || qi < 0) continue;
      const p = nachher.personen[pi].id, q = nachher.personen[qi].id;
      vorher.abweichungen[`${p}|${t}`] = "-"; vorher.abweichungen[`${q}|${t}`] = "F";
      liste.push({ datum: t, dienstId: "F", wiederPersonId: p, freiPersonId: q });
    }
    const x = messen(`verbessernNeueBefunde_${paare}${eng ? "_eng" : "_verteilt"}`, () => verbessernNeueBefunde(vorher, nachher, liste, { heute: HEUTE }));
    schreib({ lauf: nr, ...x.zeile, paare, gebildet: liste.length, ergebnis: x.ergebnis === null ? "null (nicht bewertbar)" : x.ergebnis });
  }
}

for (let l = 0; l <= LAEUFE; l++) {   // Lauf 0 = Aufwaermlauf
  const nr = l;
  const t0 = performance.now();
  if (GRUPPE === "planer") planerGruppe(nr); else if (GRUPPE === "verbessern") verbessernGruppe(nr); else warnungGruppe(nr);   // Gruppe oben geprueft
  if (performance.now() - t0 > 600000) { schreib({ name: "abbruch", grund: "Lauf laenger als 10 Minuten, weitere Laeufe nicht gestartet", lauf: nr }); break; }
}
