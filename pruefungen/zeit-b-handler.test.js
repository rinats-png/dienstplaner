/* ==========================================================================
   WP-ZEIT, ZEIT-B Stufe 1, Schritt 1 — Golden-Anker TEIL B: Handler-Abläufe, AUS-Neutralität
   (docs/acc45/ZEIT-B-STUFE1-PLAN.md § 3.2 Teil B, § 6.2)

   Was: Ablaufskripte gegen den echten Handler (server/funktionen/daten.mjs, /api/stempeln, /api/stempel-korrektur,
   /api/korrektur-antrag, /api/monatsabschluss) mit fester Uhr (vi.setSystemTime, nur Date): Tagdienst mit Korrektur
   und Antrag; Nachtdienst über Mitternacht (T-MN-1/2); 20-h-Grenze (B6.3, angehängt und Konflikt); F1 (Ende ohne
   Beginn nach geplantem Nachtdienst); Offline mit Versatz innerhalb/außerhalb der Toleranz, Zukunft, ohne
   gesendetAm, älter als 48 h; Begrenzung eines Offline-Endes auf den Beginn (daten.mjs, Review L3);
   Frühjahrsnacht 2026-03-29, Herbstnacht 2026-10-25 (T-DST-F1/H2); Monatsgrenze 31.10.→1.11.; Stempel in einen
   geschlossenen Monat (409 + `abgewiesen`); Wiederholung mit derselben clientEventId; Exporte OFFENER Monate
   (Lohnausgabe-Zeilen und Datei aus src/lib/fachlogik.js datevSaetze/datevCSV).
   Festgehalten: SHA-256 von `einstempeln`, `erfassung`, `monatsabschluss` je Ablauf, istAbdruck je Monat, die
   Antwortcodes und die Export-Prüfsummen offener Monate.
   Prozesszonen: UTC (CI), Europe/Berlin, Pacific/Kiritimati, America/Los_Angeles — Ergebnis überall gleich.

   Determinismus: Zufalls-Kennungen aus randomBytes (`ma-…` Monatsabschluss, `k-…` Stempelkorrektur, `ka-…`
   Korrekturantrag) werden vor dem Hashen durch Platzhalter in Reihenfolge des Auftretens ersetzt (auch innerhalb
   von Texten). Der Speicherstand (`stand`/`etag` des Bestands, W-9) und das Protokoll (UTC-Tagespräfix,
   server/lib/schutz.mjs protokoll) gehören nicht in den Hash: gehasht werden nur `einstempeln`, `erfassung`,
   `monatsabschluss` und `istEingefroren` (über istAbdruck) des Testbetriebs. Alle Uhren fest; keine Uhrzeit liegt
   an einer Wanduhrgrenze, die nicht ausdrücklich geprüft wird.

   REGEL TEIL B — AUS-Neutralität gegen denselben Basis-Commit (Plan § 3.2 Nr. 4):
   - Jeder ZEIT-B-Schritt-PR (2–5) zeigt, dass diese Werte bei Schalter AUS (CENTRIC_ZEITMODELL unset, "1", "true",
     " 2", "2 ") gleich den Werten auf seinem eigenen Basis-Commit sind. Ein ZEIT-B-PR ändert die Erwartungswerte
     in dieser Datei NIE.
   - Ändert ein Nachbarpaket (WP-07b, WP-14c, WP-16c, WP-48 o. a.) legitim das Handler-Ergebnis, aktualisiert NUR
     der PR dieses Pakets die Werte unten — mit Begründung im PR-Text (welcher Ablauf, welches Feld, warum) und mit
     Teil A (pruefungen/zeit-b-altdaten.test.js) unverändert grün.
   Erwartungswerte erhoben auf origin/integration/release-v4 @ ec9d5605.
   ========================================================================== */
import { describe, it, expect, beforeAll, afterAll, afterEach, vi } from "vitest";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { createHash } from "node:crypto";
import { istAbdruck, monatAbgeschlossen, datevZeilenAbdruck } from "../server/lib/monatsabschluss.mjs";
import { datevCSV, datevSaetze } from "../src/lib/fachlogik.js";

/* Zeitgrenze nur als Schutz gegen Hänger, keine Aussage der Prüfung: echte Prozesse bzw. große Abläufe brauchen unter
   Last mehr als die Vorgabe von 5 s (die pruefung:*-Skripte setzen dafür eigene Werte, der Gesamtlauf nicht). */
vi.setConfig({ testTimeout: 120_000, hookTimeout: 120_000 });

const WIRT = "127.0.0.1:3000";
let wurzel, laden, daten, sitzungAnlegen, B;

const ZONEN = ["UTC", "Europe/Berlin", "Pacific/Kiritimati", "America/Los_Angeles"];
const VERSATZ = { UTC: 0, "Europe/Berlin": -60, "Pacific/Kiritimati": -840, "America/Los_Angeles": 480 };
const TZ_VORHER = process.env.TZ;
const SCHALTER_VORHER = process.env.CENTRIC_ZEITMODELL;
const zurueck = (name, wert) => { if (wert === undefined) delete process.env[name]; else process.env[name] = wert; };
afterEach(() => { zurueck("TZ", TZ_VORHER); zurueck("CENTRIC_ZEITMODELL", SCHALTER_VORHER); });

let nr = 0;
const anfrage = async (pfad, { methode = "POST", rumpf, token } = {}) => {
  nr += 1;
  const kopf = { host: WIRT, origin: `http://${WIRT}`, "x-forwarded-for": `10.9.${Math.floor(nr / 250) % 250}.${nr % 250}` };
  if (methode !== "GET") kopf["content-type"] = "application/json";
  if (token) kopf.authorization = `Bearer ${token}`;
  const a = await daten(new Request(`http://${WIRT}${pfad}`, { method: methode, headers: kopf,
    ...(methode === "GET" ? {} : { body: JSON.stringify(rumpf || {}) }) }), {});
  let d = {}; try { d = await a.json(); } catch { /* leer */ }
  return { status: a.status, ...d };
};

const person = (id, rolle = "mitarbeiter") => ({ id, vorname: "V", nachname: id, rolle, bereich: "e1", personalnummer: `P-${id}`,
  eintritt: "2020-01-01", wochenstunden: 20, zugehoerigkeit: [{ ab: "2020-01-01", einheitId: "e1" }] });
const ROLLE = { l1: "leitung" };
async function raumAnlegen(raum, ids, abweichungen = {}) {
  await B.bestandSchreiben(laden(), raum, { version: 9, mandanten: [{ id: "m1", name: "Haus", bundesland: "BY",
    einheiten: [{ id: "e1", name: "WB 1" }],
    dienstarten: [{ id: "F", name: "Früh", start: "06:00", ende: "14:00", pause: 30 }, { id: "N", name: "Nacht", start: "22:00", ende: "06:00", pause: 30 }],
    personen: [...ids, "l1"].map((id) => person(id, ROLLE[id])), abweichungen, abwesenheiten: [], erfassung: {}, einstempeln: {} }] },
  { durch: "Pruefung" });
}
const sitzung = async (raum, id) => (await sitzungAnlegen({ bestand: raum, name: id, rolle: ROLLE[id] || "mitarbeiter",
  person: id, betrieb: 0, mandantId: "m1", einheit: null }, 24 * 60 * 60 * 1000)).token;
const zeitAuf = (iso) => vi.setSystemTime(new Date(iso));
const mandant = async (raum) => (await B.bestandLesen(laden(), raum)).bestand.mandanten[0];
const ID = (n) => `${String(n).padStart(8, "0")}-0000-4000-8000-${String(n).padStart(12, "0")}`;
const sha = (x) => createHash("sha256").update(JSON.stringify(x)).digest("hex").slice(0, 32);

/* Zufalls-Kennungen (randomBytes(6) → 12 Hex-Zeichen) durch Platzhalter in Reihenfolge des Auftretens ersetzen;
   Schlüssel geordnet, damit die Reihenfolge nicht von der Einfügefolge abhängt. */
const ZUFALL = /\b(ma|ka|k)-[0-9a-f]{12}\b/g;
function normalisieren(x) {
  const ersatz = new Map();
  const text = (s) => s.replace(ZUFALL, (t, art) => {
    if (!ersatz.has(t)) ersatz.set(t, `${art}-#${ersatz.size + 1}`);
    return ersatz.get(t);
  });
  const lauf = (v) => (typeof v === "string" ? text(v)
    : Array.isArray(v) ? v.map(lauf)
      : v && typeof v === "object" ? Object.fromEntries(Object.keys(v).sort().map((k) => [k, lauf(v[k])])) : v);
  return lauf(x);
}

/* ---- Abläufe: je Ablauf ein eigener Raum; jeder Schritt mit fester Uhr und frischer Sitzung ------------------------ */
const ABLAEUFE = {
  async tagdienst(raum, a) {
    await raumAnlegen(raum, ["a1"], { "a1|2026-11-02": "F" });
    zeitAuf("2026-11-02T04:55:00Z"); await a("a1", "/api/stempeln", { art: "start" });                    // 05:55 MEZ
    zeitAuf("2026-11-02T13:07:00Z"); await a("a1", "/api/stempeln", { art: "ende", pause: 30 });          // 14:07
    zeitAuf("2026-11-02T15:00:00Z");
    await a("l1", "/api/stempel-korrektur", { personId: "a1", datum: "2026-11-02", start: "06:00", ende: "14:05", grund: "Laut Dienstbuch (Golden Teil B)" });
    zeitAuf("2026-11-03T08:00:00Z");
    await a("a1", "/api/korrektur-antrag", { datum: "2026-11-02", start: "05:55", ende: "14:20", grund: "Übergabe dauerte länger (Golden)" });
  },
  async nacht(raum, a) {
    await raumAnlegen(raum, ["a1"], { "a1|2026-11-01": "N" });
    zeitAuf("2026-11-01T20:58:00Z"); await a("a1", "/api/stempeln", { art: "start", datum: "2026-11-01" }); // 21:58 MEZ
    zeitAuf("2026-11-02T05:03:00Z"); await a("a1", "/api/stempeln", { art: "ende", datum: "2026-11-02" });  // 06:03
  },
  async grenze20h(raum, a) {
    await raumAnlegen(raum, ["a1", "a2"]);
    zeitAuf("2026-11-01T10:00:00Z"); await a("a1", "/api/stempeln", { art: "start" });                    // 11:00
    zeitAuf("2026-11-01T05:00:00Z"); await a("a2", "/api/stempeln", { art: "start" });                    // 06:00
    zeitAuf("2026-11-02T05:30:00Z"); await a("a1", "/api/stempeln", { art: "ende" });                     // 19,5 h → angehängt
    zeitAuf("2026-11-02T04:00:00Z"); await a("a2", "/api/stempeln", { art: "ende" });                     // 23 h → B6.3 Konflikt
  },
  async f1(raum, a) {
    await raumAnlegen(raum, ["a1"], { "a1|2026-11-01": "N" });
    zeitAuf("2026-11-02T05:05:00Z"); await a("a1", "/api/stempeln", { art: "ende" });                     // 06:05, ohne Beginn
  },
  async offline(raum, a) {
    await raumAnlegen(raum, ["o1", "o2", "o3", "o4", "o5", "o6"]);
    zeitAuf("2026-11-04T05:00:00Z");
    await a("o1", "/api/stempeln", { art: "start", offline: true, clientEventId: ID(1), erfasstAm: "2026-11-04T04:10:00.000Z", gesendetAm: "2026-11-04T04:59:00.000Z" });
    await a("o2", "/api/stempeln", { art: "start", offline: true, clientEventId: ID(2), erfasstAm: "2026-11-04T04:10:00.000Z", gesendetAm: "2026-11-04T04:40:00.000Z" });
    await a("o3", "/api/stempeln", { art: "start", offline: true, clientEventId: ID(3), erfasstAm: "2026-11-04T05:20:00.000Z", gesendetAm: "2026-11-04T04:59:30.000Z" });
    await a("o4", "/api/stempeln", { art: "start", offline: true, clientEventId: ID(4), erfasstAm: "2026-11-04T04:20:00.000Z" });
    await a("o5", "/api/stempeln", { art: "start", offline: true, clientEventId: ID(5), erfasstAm: "2026-11-01T05:00:00.000Z", gesendetAm: "2026-11-04T04:59:30.000Z" });
    zeitAuf("2026-11-04T06:00:00Z"); await a("o6", "/api/stempeln", { art: "start", clientEventId: ID(6) });
    /* Begrenzung (Review L3): Offline-Ende 2 min vor dem offenen Beginn → auf den Beginn geklemmt. */
    zeitAuf("2026-11-04T06:10:00Z");
    await a("o6", "/api/stempeln", { art: "ende", offline: true, clientEventId: ID(7), erfasstAm: "2026-11-04T05:58:00.000Z", gesendetAm: "2026-11-04T06:10:00.000Z" });
    zeitAuf("2026-11-04T13:00:00Z");
    await a("o1", "/api/stempeln", { art: "ende", clientEventId: ID(8) });
    await a("o2", "/api/stempeln", { art: "ende", offline: true, clientEventId: ID(9), erfasstAm: "2026-11-04T12:40:00.000Z", gesendetAm: "2026-11-04T12:59:00.000Z" });
  },
  async fruehjahr(raum, a) {
    await raumAnlegen(raum, ["a1"], { "a1|2026-03-28": "N" });
    zeitAuf("2026-03-28T21:00:00Z"); await a("a1", "/api/stempeln", { art: "start" });                    // 22:00 MEZ
    zeitAuf("2026-03-29T04:00:00Z"); await a("a1", "/api/stempeln", { art: "ende" });                     // 06:00 MESZ (7 h)
  },
  async herbst(raum, a) {
    await raumAnlegen(raum, ["a1"], { "a1|2026-10-24": "N" });
    zeitAuf("2026-10-24T20:00:00Z"); await a("a1", "/api/stempeln", { art: "start" });                    // 22:00 MESZ
    zeitAuf("2026-10-25T05:00:00Z"); await a("a1", "/api/stempeln", { art: "ende" });                     // 06:00 MEZ (9 h)
  },
  async monatsgrenze(raum, a) {
    await raumAnlegen(raum, ["a1"], { "a1|2026-10-31": "N" });
    zeitAuf("2026-10-31T21:00:00Z"); await a("a1", "/api/stempeln", { art: "start" });                    // 31.10. 22:00 MEZ
    zeitAuf("2026-11-01T05:00:00Z"); await a("a1", "/api/stempeln", { art: "ende" });                     // 01.11. 06:00
  },
  async geschlossen(raum, a) {
    await raumAnlegen(raum, ["g1", "g2"], { "g1|2026-10-30": "F", "g2|2026-10-31": "N" });
    zeitAuf("2026-10-30T05:00:00Z"); await a("g1", "/api/stempeln", { art: "start" });
    zeitAuf("2026-10-30T13:00:00Z"); await a("g1", "/api/stempeln", { art: "ende" });
    zeitAuf("2026-10-31T21:00:00Z"); await a("g2", "/api/stempeln", { art: "start" });
    zeitAuf("2026-11-01T04:00:00Z");                                                                       // 05:00 MEZ
    await a("l1", "/api/monatsabschluss", { aktion: "abschliessen", monat: "2026-10", trotzPrueffaellen: true, grund: "Golden Teil B" });
    zeitAuf("2026-11-01T05:00:00Z"); await a("g2", "/api/stempeln", { art: "ende", clientEventId: ID(20) });  // gehört zum 31.10. → 409
    zeitAuf("2026-11-01T06:00:00Z");
    await a("g1", "/api/stempeln", { art: "start", offline: true, clientEventId: ID(21), erfasstAm: "2026-10-31T09:00:00.000Z", gesendetAm: "2026-11-01T06:00:00.000Z" });
  },
  async wiederholung(raum, a) {
    await raumAnlegen(raum, ["w1"]);
    zeitAuf("2026-11-05T07:00:00Z"); await a("w1", "/api/stempeln", { art: "start", clientEventId: ID(30) });
    zeitAuf("2026-11-05T07:00:20Z"); await a("w1", "/api/stempeln", { art: "start", clientEventId: ID(30) });
    zeitAuf("2026-11-05T15:00:00Z"); await a("w1", "/api/stempeln", { art: "ende", clientEventId: ID(31) });
    zeitAuf("2026-11-05T15:00:30Z"); await a("w1", "/api/stempeln", { art: "ende", clientEventId: ID(31) });
    zeitAuf("2026-11-05T15:01:00Z"); await a("w1", "/api/stempeln", { art: "ende", clientEventId: ID(30) });  // andere Art → 422
  },
};

async function ablaeufeRechnen(praefix) {
  const aus = {};
  for (const [name, f] of Object.entries(ABLAEUFE)) {
    const raum = `${praefix}-${name}`;
    const antworten = [];
    const a = async (wer, pfad, rumpf) => {
      const r = await anfrage(pfad, { token: await sitzung(raum, wer), rumpf });
      antworten.push(`${pfad.slice(5)} ${r.status}${r.code ? ` ${r.code}` : ""}`);
      return r;
    };
    await f(raum, a);
    const m = await mandant(raum);
    const n = normalisieren({ einstempeln: m.einstempeln || {}, erfassung: m.erfassung || {},
      istEingefroren: m.istEingefroren || {}, monatsabschluss: m.monatsabschluss || {} });
    const monate = [...new Set(Object.keys(n.einstempeln).map((k) => k.split("|")[1].slice(0, 7)))].sort();
    aus[name] = {
      antworten,
      einstempeln: sha(n.einstempeln), erfassung: sha(n.erfassung), monatsabschluss: sha(n.monatsabschluss),
      abdruck: Object.fromEntries(monate.map((mon) => [mon, istAbdruck(n, mon)])),
      /* Exporte offener Monate (Plan § 3.2 Teil B): Zeilen-Prüfsumme der Lohnausgabe und Datei. Die Anker halten die
         Rechnung des ganzen Monats fest, auch wo er nach der festen Uhr noch läuft: mit Planzeit, ohne deren Kennzeichen. */
      exporte: Object.fromEntries(monate.filter((mon) => !monatAbgeschlossen(m, mon))
        .map((mon) => [mon, { zeilen: datevZeilenAbdruck(datevSaetze(m, mon, { mitPlan: true })),
          datei: sha(datevCSV(m, mon, { mitPlan: true }).replaceAll("VORLÄUFIG mit Planzeit: ", "")) }])),
    };
  }
  return aus;
}

beforeAll(async () => {
  wurzel = await mkdtemp(path.join(tmpdir(), "centric-zeit-b-handler-"));
  process.env.CENTRIC_DATEN = wurzel;
  process.env.CENTRIC_ABLAGE = "dateien";
  process.env.CENTRIC_PFEFFER = "pfeffer-nur-zum-pruefen-0123456789";
  const { getStore } = await import("../server/lib/ablage.mjs");
  laden = () => getStore({ name: "centric", consistency: "strong" });
  daten = (await import("../server/funktionen/daten.mjs")).default;
  ({ sitzungAnlegen } = await import("../server/lib/sitzungen.mjs"));
  B = await import("../server/lib/bestand.mjs");
  vi.useFakeTimers({ toFake: ["Date"] });
});
afterAll(async () => {
  vi.useRealTimers();
  if (wurzel) {
    await rm(wurzel, { recursive: true, force: true });
    /* Zustandsverzeichnis: Vorgabe <CENTRIC_DATEN>-zustand (Geschwister, server/lib/schluesselepoche.mjs) — sonst
       bliebe je Lauf ein Ordner im Temp-Verzeichnis zurück (Review #494, H3). */
    await rm(`${wurzel}-zustand`, { recursive: true, force: true });
  }
});

/* ---- Erwartungswerte (erhoben auf ec9d5605). Aktualisieren NUR durch den PR eines Nachbarpakets mit Begründung —
   nie durch einen ZEIT-B-Schritt-PR (Regel Teil B, Kopf). ------------------------------------------------------- */
/* Nachgeführt (Betreiberentscheidung 13.12. Nr. 5B, Rechenstand 5): nacht.exporte (Nacht nach gestempelter, bestätigter
   Ist-Zeit 21:58–06:03 statt Plan 22:00–06:00), geschlossen.abdruck/monatsabschluss (rv 5, Herkunft zh im Freeze). */
/* Nachgeführt (Entscheidung P8, 14.12.2026, Prüfzustand der Ist-Zeit): Neu geschriebene Ist-Zeiten tragen das Feld
   `pruefstand`. Deshalb ändern sich `erfassung` und istAbdruck der Abläufe mit Ist-Zeit (bei `geschlossen` damit auch
   monatsabschluss). Stempel, Antworten und Exporte unverändert; Teil A (zeit-b-altdaten) grün. Gegenprobe: ohne das Feld
   gelten die vorigen Werte. */
const ERWARTET = {
  tagdienst: {
    antworten: ["stempeln 200", "stempeln 200", "stempel-korrektur 200", "korrektur-antrag 200"],
    einstempeln: "af61236fc959af3bd81816e2e53c0369", erfassung: "1bc580120f5e0ead08be9f182d43ebff", monatsabschluss: "44136fa355b3678a1146ad16f7e8649e",
    abdruck: {"2026-11": "744a46a6a6202dd06b6dfe3bffd2a9ce"},
    exporte: {"2026-11": {"zeilen": "4f53cda18c2baa0c0354bb5f9a3ecbe5", "datei": "1a52e5f5a989665130a2af241816b261"}},
  },
  nacht: {
    antworten: ["stempeln 200", "stempeln 200"],
    einstempeln: "c7cbc4bff0664359491452dbe9518bdf", erfassung: "32efc755a18101b74ef9a25bb340417d", monatsabschluss: "44136fa355b3678a1146ad16f7e8649e",
    abdruck: {"2026-11": "751c8cc63921ca6bd054da553800671c"},
    exporte: {"2026-11": {"zeilen": "b6ab96a694acd5284dbcf7beec6203f2", "datei": "98c62be219130d46752fa8511883caea"}},
  },
  grenze20h: {
    antworten: ["stempeln 200", "stempeln 200", "stempeln 200", "stempeln 200"],
    einstempeln: "0532d5ad226c25c4eae80eb6e429ed85", erfassung: "5abd24aa9523316c9c1b907948573d91", monatsabschluss: "44136fa355b3678a1146ad16f7e8649e",
    abdruck: {"2026-11": "eade30e0b94f1f717d51ed7e83916db9"},
    exporte: {"2026-11": {"zeilen": "4f53cda18c2baa0c0354bb5f9a3ecbe5", "datei": "1a52e5f5a989665130a2af241816b261"}},
  },
  f1: {
    antworten: ["stempeln 200"],
    einstempeln: "1abb41e6996dc4541d43dbc16ac322f2", erfassung: "44136fa355b3678a1146ad16f7e8649e", monatsabschluss: "44136fa355b3678a1146ad16f7e8649e",
    abdruck: {"2026-11": "b1309e88b2df24d88f35094c1d889d84"},
    exporte: {"2026-11": {"zeilen": "5508320a336a0ca848388709799a0fbd", "datei": "c4229ee214e56c90e3c6867f33c2026c"}},
  },
  offline: {
    antworten: ["stempeln 200", "stempeln 200", "stempeln 200", "stempeln 200", "stempeln 200", "stempeln 200", "stempeln 200", "stempeln 200", "stempeln 200"],
    einstempeln: "c88d0e86e525e46d195b47b33c4a81cb", erfassung: "c51325aaa9a3ae2aa9b3efe7463a79f3", monatsabschluss: "44136fa355b3678a1146ad16f7e8649e",
    abdruck: {"2026-11": "8144a1498b3de5c9a9fed4948fee58a6"},
    exporte: {"2026-11": {"zeilen": "4f53cda18c2baa0c0354bb5f9a3ecbe5", "datei": "1a52e5f5a989665130a2af241816b261"}},
  },
  fruehjahr: {
    antworten: ["stempeln 200", "stempeln 200"],
    einstempeln: "a71536e828112337396d1a5ab642b15a", erfassung: "03f3ca03a60203a4fd961f914986d764", monatsabschluss: "44136fa355b3678a1146ad16f7e8649e",
    abdruck: {"2026-03": "a7f5f523c21841f7fd0b025c5653e26d"},
    exporte: {"2026-03": {"zeilen": "a924113907f258e1242e2068cd94d300", "datei": "f713398aeb1c20b38c68f349659eee06"}},
  },
  herbst: {
    antworten: ["stempeln 200", "stempeln 200"],
    einstempeln: "543c43be62f36b4201b64caf51ce17ec", erfassung: "945f40fcc13a84a4ee470bcb96bb6c8f", monatsabschluss: "44136fa355b3678a1146ad16f7e8649e",
    abdruck: {"2026-10": "f2b03848c9486995d9af3b1cd3e1243b"},
    exporte: {"2026-10": {"zeilen": "92b749daf8ee7c609e935676eaa2613b", "datei": "e1fc9c601451f30bb2f6995852563c13"}},
  },
  monatsgrenze: {
    antworten: ["stempeln 200", "stempeln 200"],
    einstempeln: "37756e68314c3ee23d0bce141fd9b827", erfassung: "17987d301d383aa56d325d9afc504292", monatsabschluss: "44136fa355b3678a1146ad16f7e8649e",
    abdruck: {"2026-10": "60cd5f3866b819dfdee870b525b752c1"},
    exporte: {"2026-10": {"zeilen": "70bc28af5f2bbd16732dc4f68590b8c5", "datei": "5ff6acabe9781fb237ed8fea9b4116c0"}},
  },
  /* E-6 D-1c (W10 M-5, Nachbarpaket nach REGEL TEIL B): Der Abschluss schreibt Rechenstand 4 statt 3 (rv im Verzeichnis
     „*|2026-10“ des Freezes) — deshalb ändern sich genau monatsabschluss (abdruck des Eintrags) und istAbdruck dieses
     Ablaufs. Stempel, Erfassung, Antworten und alle übrigen Abläufe unverändert; Teil A (zeit-b-altdaten) grün. */
  /* Nachgeführt (Variante C, 01.01.2027, ID 08.04 Lohnfreigabe): Jeder Abschluss schreibt `regel` am Monatseintrag fest;
     deshalb ändert sich genau `geschlossen.monatsabschluss` (c0da99e0… → aff840fd…). Alle übrigen Hashes, Antworten,
     Stempel, Erfassung, Abdrücke und Exporte bleiben unverändert. */
  geschlossen: {
    antworten: ["stempeln 200", "stempeln 200", "stempeln 200", "monatsabschluss 200", "stempeln 409 MONAT_ABGESCHLOSSEN", "stempeln 409 MONAT_ABGESCHLOSSEN"],
    einstempeln: "3e97a126905fd07a38a34aa6966af421", erfassung: "7b77e56229b0e25362b67093c71234d4", monatsabschluss: "aff840fd1c23b0e057f811eabee87355",
    abdruck: {"2026-10": "3db506d92ee57d2e11e25bc1978555ee"},
    exporte: {},
  },
  wiederholung: {
    antworten: ["stempeln 200", "stempeln 200", "stempeln 200", "stempeln 200", "stempeln 422 STEMPEL_EREIGNIS_WIDERSPRUCH"],
    einstempeln: "098eae08f3dfd312348c5019b2e3fb26", erfassung: "cbfcb812f9d93062c26d8752e31286ce", monatsabschluss: "44136fa355b3678a1146ad16f7e8649e",
    abdruck: {"2026-11": "40f3bb7aaae456ddd441e13f74cde55d"},
    exporte: {"2026-11": {"zeilen": "4f53cda18c2baa0c0354bb5f9a3ecbe5", "datei": "1a52e5f5a989665130a2af241816b261"}},
  },
};

/* Prozesszonen und Schalterwerte: Jede Prozesszone läuft einmal; die Schalterwerte, die Modell 1 bedeuten (Plan § 6.4:
   nur genau "2" ist Modell 2), sind über die Zonen verteilt — so läuft jeder Wert und jede Zone mindestens einmal, bei
   fünf statt acht Läufen (Laufzeit). Heute liest kein Code CENTRIC_ZEITMODELL; ab Schritt 4 beweisen diese Fälle die
   AUS-Neutralität jedes Nicht-"2"-Werts. */
const LAEUFE = [["UTC", undefined], ["Europe/Berlin", "1"], ["Pacific/Kiritimati", "true"], ["America/Los_Angeles", " 2"], ["UTC", "2 "]];

describe("ZEIT-B Golden-Anker Teil B: Handler-Abläufe, AUS-neutral gegen den Basis-Commit", () => {
  it("die Läufe decken alle vier Prozesszonen und alle AUS-Werte ab", () => {
    expect(new Set(LAEUFE.map(([z]) => z))).toEqual(new Set(ZONEN));
    expect(LAEUFE.map(([, w]) => w)).toEqual([undefined, "1", "true", " 2", "2 "]);
  });

  LAEUFE.forEach(([zone, wert], i) => {
    it(`Prozesszone ${zone}, CENTRIC_ZEITMODELL=${wert === undefined ? "unset" : JSON.stringify(wert)}: alle Abläufe gleich den Erwartungswerten`, async () => {
      zurueck("CENTRIC_ZEITMODELL", wert);
      process.env.TZ = zone;
      expect(new Date("2026-01-15T12:00:00Z").getTimezoneOffset(), `Prozesszone ${zone} wirkt nicht`).toBe(VERSATZ[zone]);
      const w = await ablaeufeRechnen(`zb-${i}`);
      expect(w).toEqual(ERWARTET);
    });
  });
});
