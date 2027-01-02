/* ==========================================================================
   W218 (N-14): Vergleichsorakel der WEITEREN Schreibwege des heutigen Speicherwegs, additiv zu W216
   (docs/acc45/N14-ORAKEL.md, Abschnitt 5). Basis: pruefungen/basis/orakel-schreibwege-2026-12-07.json.

   Je Scherbenart: Monatsscherben (Plan-/Ist-Zellen über Teilweg und Voll-PUT), Stempelscherben (POST /api/stempeln,
   Stempelkorrektur, Korrekturantrag), Abschlussscherben (POST /api/monatsabschluss), dazu die 409-Wege, Löschlauf
   (nur im Temp-Raum) und Personalimport.

   Gemessen wird je Fall NUR die letzte Anfrage (alles davor ist Vorbereitung): Status, Code, Hash der Antwort, Hash von
   Kern und jeder Scherbe auf der Platte und die Liste der durch diese Anfrage geänderten Teile.
   Fester Datenstand mit festen Kennungen (nicht demobestand), feste Uhr, feste Zeitzone; zufällige Serverkennungen
   werden normiert. Alle Schalter ausser CENTRIC_TEILSPEICHERUNG und (nur Import) CENTRIC_IMPORT_AKTIV sind aus.
   W228: Daneben je Fall die Nebenspuren (hilfen/w228-nebenspuren.mjs) gegen die eigene, additive Basis
   orakel-nebenspuren-2026-12-07.json; neu nur mit W228_BASIS=1 (die W218-Basis bleibt dabei unberührt).
   Neue Basis: W218_BASIS=1 npx vitest run pruefungen/w218-orakel-schreibwege.test.js (schreibt nur diese eine Datei).
   Eine Abweichung ist ein Befund, keine Basis zum Nachziehen. Nur synthetische Daten.
   Nachtrag W-OP-48 (23.12.2026): orakel-nebenspuren-2026-12-07.json um genau die 2 beabsichtigten
   tarif-shadow-Protokollzeilen (S4 abschluss/abschliessen, S6 abschluss/lohnexport) ergänzt; orakel-schreibwege unverändert.
   Nachtrag Variante C (01.01.2027, ID 08.04 Lohnfreigabe): Jeder Monatsabschluss schreibt `regel` am Monatseintrag fest;
   in orakel-schreibwege-2026-12-07.json wurden ausschließlich `antwort` (3 abschluss/*-Fälle) und `platte.kern`
   (10 Abschluss-/409-Fälle, identisch in W218 und varc-c6) nachgeführt. Alle Monatsscherben, Statuscodes und Nebenspuren
   bleiben unverändert.
   ========================================================================== */
import { describe, it, expect, vi, beforeAll, afterAll } from "vitest";
import { mkdtemp, rm } from "node:fs/promises";
import { readFileSync, writeFileSync, existsSync } from "node:fs";
import { createHash } from "node:crypto";
import { tmpdir } from "node:os";
import path from "node:path";
import { nebenspuren } from "./hilfen/w228-nebenspuren.mjs";

const BASIS = new URL("./basis/orakel-schreibwege-2026-12-07.json", import.meta.url).pathname;
const SCHREIBEN = process.env.W218_BASIS === "1";
const KLARTEXT = process.env.W218_KLARTEXT || "";                       // Ursachensuche: Ordner für den Klartext je Fall
const NEBEN = new URL("./basis/orakel-nebenspuren-2026-12-07.json", import.meta.url).pathname;
const NEBEN_SCHREIBEN = process.env.W228_BASIS === "1";
const LIMIT = 120000;
const WIRT = "127.0.0.1:3000";
const JETZT = "2026-11-05T09:00:00Z";
process.env.TZ = "Europe/Berlin";                                        // wie W216: lokale Zeitstrings hängen an TZ

/* Von der Umgebung unabhängig: jeder Schalter des Prozesses wird vor dem Lauf entfernt. */
for (const k of Object.keys(process.env)) if (k.startsWith("CENTRIC_")) delete process.env[k];

let wurzel, laden, daten, imp, B, S, MAB, sitzungAnlegen, nr = 0;
const ergebnis = {};
const nebenErgebnis = {}, nebenJeRaum = new Map();
let spuren, zustand, letzterVorgang = null;

/* ---------------------------------------------------------------- Datenstand */
const person = (id, rolle, extra = {}) => ({ id, vorname: "V", nachname: id.toUpperCase(), rolle, bereich: "e1", status: "aktiv",
  geburtstag: "1985-01-01", wochenstunden: 39, eintritt: "2020-01-01", personalnummer: `9${id}`, email: "", qualifikationen: [],
  zugehoerigkeit: [{ ab: "2020-01-01", einheitId: "e1" }], ...extra });
const stempel = (tag, start, ende) => ({ start, startAm: `${tag}T05:00:00.000Z`, ...(ende ? { ende, endeAm: `${tag}T13:00:00.000Z` } : {}) });

function betrieb(id, pre) {
  const abweichungen = {}, einstempeln = {}, erfassung = {};
  const tag = (pid, t) => { abweichungen[`${pre}${pid}|${t}`] = "F"; einstempeln[`${pre}${pid}|${t}`] = stempel(t, "06:00", "14:00");
    erfassung[`${pre}${pid}|${t}`] = { start: "06:00", ende: "14:00", bestaetigt: true, grund: "" }; };
  /* 2023-03 liegt jenseits der Frist der Plandaten (Löschlauf), die übrigen Monate sind jung. */
  for (const mon of ["2023-03", "2026-09", "2026-10", "2026-11"]) { tag("a1", `${mon}-02`); tag("a2", `${mon}-03`); }
  for (const t of ["2026-10-31", "2026-11-04", "2026-11-05", "2026-11-20", "2026-12-10"]) abweichungen[`${pre}a1|${t}`] = "F";
  abweichungen[`${pre}a2|2026-10-31`] = "N";
  return { id, name: `Haus ${id}`, status: "aktiv", bundesland: "BE", einheiten: [{ id: "e1", name: "WB 1", versatzTage: 0 }], standorte: [],
    dienstarten: [{ id: "F", name: "Früh", start: "06:00", ende: "14:00", pause: 30 }, { id: "N", name: "Nacht", start: "22:00", ende: "06:00", pause: 30 }],
    qualifikationen: [], einstellungen: { ruhezeit: 11, maxFolge: 6 },
    personen: [person(`${pre}l1`, "leitung"), person(`${pre}l2`, "leitung"), person(`${pre}p1`, "planer"), person(`${pre}a1`, "mitarbeiter"), person(`${pre}a2`, "mitarbeiter")],
    abweichungen, abwesenheiten: [], erfassung, einstempeln, anfragen: [], nachrichten: [], bestaetigungen: [], protokoll: [], monatsabschluss: {} };
}

/* ------------------------------------------------------------------ Messen */
/* Nur zufällige oder je Lauf neue Angaben gleichsetzen; Reihenfolge und alles übrige bleiben (byte-gleich). */
function norm(x) {
  const ids = new Map();
  const merke = (t, art) => { if (!ids.has(t)) ids.set(t, `${art}${ids.size}`); return ids.get(t); };
  return JSON.stringify(x === undefined ? null : x)
    .replace(/\b(ma|ka|sa|k|nk)-[0-9a-f]{12}\b/g, (t, a) => merke(t, `${a}-`))
    .replace(/\b[lp][0-9a-f]{12}\b/g, (t) => merke(t, t[0]))          // Protokolleintrag (Löschlauf), neue Person (Import)
    .replace(/"epoche":"[0-9a-f]{8,64}"/g, '"epoche":"E"')
    .replace(/\b(?:[a-z]{1,3}_)+[a-z0-9]{6,8}\b/g, (t) => merke(t, "ID"));
}
const hash = (x) => createHash("sha256").update(norm(x)).digest("hex").slice(0, 16);

/** Kern und Scherben auf der Platte, ohne den Raumnamen im Schlüssel. */
async function platte(raum) {
  const store = laden();
  const aus = { kern: await store.get(S.kernSchluessel(raum), { type: "json" }) };
  const { blobs } = await store.list({ prefix: `scherbe:${raum}:` });
  for (const k of blobs.map((x) => x.key).sort()) aus[k.slice(`scherbe:${raum}:`.length)] = await store.get(k, { type: "json" });
  return aus;
}
const hashes = (p) => Object.fromEntries(Object.entries(p).map(([k, v]) => [k, hash(v)]));

/* ----------------------------------------------------------------- Anfragen */
const kopf = (token, extra = {}) => { nr += 1; return { host: WIRT, origin: `http://${WIRT}`,
  "x-forwarded-for": `10.218.${Math.floor(nr / 250) % 250}.${nr % 250}`, authorization: `Bearer ${token}`, ...extra }; };
async function ruf(handler, pfad, token, methode, body, typ = "application/json", extra = {}) {
  const a = await handler(new Request(`http://${WIRT}/api/${pfad}`, { method: methode,
    headers: kopf(token, { ...(methode === "GET" ? {} : { "content-type": typ }), ...extra }),
    ...(methode === "GET" ? {} : { body }) }), {});
  let d = {}; try { d = await a.json(); } catch { /* leer */ }
  return { status: a.status, d };
}
const api = (pfad, token, rumpf, methode = "POST") => ruf(daten, pfad, token, methode, methode === "GET" ? undefined : JSON.stringify(rumpf));
const hole = async (token) => { const r = await api("bestand", token, null, "GET"); expect(r.status).toBe(200); return r.d; };

const zeit = (iso) => vi.setSystemTime(new Date(iso));

/** Ein frischer Raum je Fall. */
async function frisch(name) {
  zeit(JETZT);
  nr = 0; letzterVorgang = null;                                        // W228: Herkunft im Protokoll unabhängig von der Reihenfolge
  delete process.env.CENTRIC_IMPORT_AKTIV;
  const raum =`w218-${name}`.replace(/[^a-z0-9-]/g, "-");
  await B.bestandSchreiben(laden(), raum, { version: 9, mandanten: [betrieb("m1", ""), betrieb("m2", "b")] }, { durch: "Pruefung" });
  /* Wie der Serverstart (server.mjs): Die Marke „frühere Kennungen erfasst“ (S1) liegt vor der ersten Anfrage. */
  await (await import("../server/lib/fruehere-kennungen.mjs")).fruehereKennungenErfassen(laden());
  const als = async (person, rolle) => (await sitzungAnlegen({ bestand: raum, name: `V ${person}`, rolle, person, betrieb: 0, mandantId: "m1",
    einheit: rolle === "mitarbeiter" ? "e1" : null }, 24 * 3600 * 1000)).token;
  return { raum, LT: () => als("l1", "leitung"), LT2: () => als("l2", "leitung"), PL: () => als("p1", "planer"),
    MA: () => als("a1", "mitarbeiter"), MA2: () => als("a2", "mitarbeiter") };
}

/** Die gemessene Anfrage: Antwort, Platte danach und was sie geändert hat. */
async function messen(raum, anfrage) {
  const vorher = await platte(raum);
  const spurVorher = await spuren.aufnahme(raum, letzterVorgang);
  const { status, d } = await anfrage();
  nebenJeRaum.set(raum, spuren.vergleich(spurVorher, await spuren.aufnahme(raum, letzterVorgang)));
  const nachher = await platte(raum);
  const v = hashes(vorher), n = hashes(nachher);
  const geaendert = [...new Set([...Object.keys(v), ...Object.keys(n)])].filter((k) => v[k] !== n[k]).sort();
  if (KLARTEXT) writeFileSync(path.join(KLARTEXT, `${raum}.json`), JSON.stringify([status, d, nachher].map((x) => JSON.parse(norm(x))), null, 1));
  return { status, ...(d.code ? { code: d.code } : {}), ...(status >= 400 ? { fehler: String(d.fehler || "").slice(0, 200) } : {}),
    antwort: hash(d), geaendert, platte: n };
}

/* --------------------------------------------------------------- Bausteine */
const ID = (n) => `${String(n).padStart(8, "0")}-0000-4000-8000-${String(n).padStart(12, "0")}`;
const stempelRumpf = (art, n, extra = {}) => ({ art, clientEventId: ID(n), erfasstAm: new Date().toISOString(), gesendetAm: new Date().toISOString(), offline: false, ...extra });
const antrag = (datum) => ({ datum, start: "06:00", ende: "15:00", pause: 30, grund: "länger geblieben (synthetisch)" });
const abschluss = (token, aktion, monat, extra = {}) => api("monatsabschluss", token, { aktion, monat, ...extra });
async function geschlossen(r, monat = "2026-10") {
  const e = await abschluss(await r.LT(), "abschliessen", monat, { trotzOffen: true });
  expect(e.status, JSON.stringify(e.d).slice(0, 400)).toBe(200);
}
/** Rumpf für den Lohnexport aus dem gespeicherten Abschluss (wie die Oberfläche: Datei erzeugen, dann bestätigen). */
async function exportRumpf(raum, monat) {
  const m = (await B.bestandLesen(laden(), raum)).bestand.mandanten[0];
  const e = m.monatsabschluss[monat] || {};
  return { aktion: "lohnexport", monat, abdruck: e.abdruck, stand: e.stand, revision: e.revision ?? 1,
    zeilen: MAB.datevZeilenAbdruck(MAB.exportZeilenFuer(m, monat).zeilen) };
}
const teile = (g, extra) => ({ format: 1, epoche: g.teile.epoche, durch: "Pruefung", ...extra });
const zelle = (feld, k, alt, neu) => ({ feld, k, alt, neu });
async function voll(token, aendern, etag) {
  const g = await hole(token);
  const b = JSON.parse(JSON.stringify(g.bestand));
  aendern(b.mandanten[0]);
  return () => api("bestand", token, { bestand: b, ...(etag === null ? {} : { etag: etag ?? g.etag }) }, "PUT");
}

const ABEND = { start: "06:00", ende: "15:00", bestaetigt: true, grund: "synthetisch" };

const importSchritt = (t, weg, rumpf) => ruf(imp, `import/${weg}`, t, "POST", JSON.stringify(rumpf));
async function bisVorschau(r) {
  process.env.CENTRIC_IMPORT_AKTIV = "true";
  const t = await r.LT();
  const csv = Buffer.from(["Personalnummer;Nachname;Vorname;Einheit;Eintritt;Wochenstunden", "3001;Neumann;Lena;WB 1;01.02.2026;30",
    "3002;Kranz;Paul;WB 1;01.03.2026;40"].join("\n"), "utf8");
  const up = await ruf(imp, "import/upload", t, "POST", csv, "application/octet-stream", { "x-dateiname": "synthetisch.csv" });
  expect(up.status, JSON.stringify(up.d)).toBe(201);
  const vorgang = letzterVorgang = up.d.vorgang;
  expect((await importSchritt(t, "analyse", { vorgang })).status).toBe(200);
  const vs = await importSchritt(t, "vorschau", { vorgang });
  expect(vs.d.bereit, JSON.stringify(vs.d).slice(0, 300)).toBe(true);
  return { t, vorgang, bestaetigung: vs.d.bestaetigung };
}

/* ------------------------------------------------------------------- Fälle
   Jeder Fall: [erwarteter Status, async (r) => gemessene Anfrage]. Der Status steht zusätzlich zur Basis hier, damit ein
   neu geschriebener Stand nicht still einen anderen Weg festhält. */
const FAELLE = {
  /* Monatsscherben */
  "monat/teil-zelle": [200, async (r) => { const t = await r.LT(), g = await hole(t);
    return () => api("bestand/teile", t, teile(g, { zellen: [zelle("abweichungen", "a1|2026-11-20", "F", "N")] })); }],
  "monat/teil-zwei-monate": [200, async (r) => { const t = await r.LT(), g = await hole(t);
    return () => api("bestand/teile", t, teile(g, { zellen: [zelle("abweichungen", "a1|2026-12-10", "F", "N"), zelle("erfassung", "a2|2026-09-04", null, ABEND)] })); }],
  "monat/teil-neuer-monat": [200, async (r) => { const t = await r.PL(), g = await hole(t);
    return () => api("bestand/teile", t, teile(g, { zellen: [zelle("abweichungen", "a2|2027-02-15", null, "F")] })); }],
  "monat/teil-zelle-loeschen": [200, async (r) => { const t = await r.LT(), g = await hole(t);
    return () => api("bestand/teile", t, teile(g, { zellen: [zelle("abweichungen", "a1|2026-12-10", "F", null)] })); }],
  "monat/teil-kern-und-zelle": [200, async (r) => { const t = await r.LT(), g = await hole(t);
    return () => api("bestand/teile", t, teile(g, { kern: { einstellungen: { basis: g.teile.versionen["kern:einstellungen"], wert: { ...g.bestand.mandanten[0].einstellungen, ruhezeit: 12 } } },
      zellen: [zelle("abweichungen", "a1|2026-11-20", "F", "N")] })); }],
  "monat/voll-zelle": [200, async (r) => voll(await r.LT(), (m) => { m.abweichungen["a1|2026-11-20"] = "N"; })],
  "monat/zeit-bestaetigen": [200, async (r) => { const t = await r.MA();
    return () => api("zeit-bestaetigen", t, { datum: "2026-11-04" }); }],

  /* Stempelscherben */
  "stempel/start": [200, async (r) => { const t = await r.MA(); return () => api("stempeln", t, stempelRumpf("start", 1)); }],
  "stempel/ende": [200, async (r) => { zeit("2026-11-05T05:00:00Z");
    expect((await api("stempeln", await r.MA(), stempelRumpf("start", 1))).status).toBe(200);
    zeit("2026-11-05T13:00:00Z"); const t = await r.MA(), rumpf = stempelRumpf("ende", 2);
    return () => api("stempeln", t, rumpf); }],
  "stempel/ende-ueber-monatsgrenze": [200, async (r) => { zeit("2026-10-31T21:00:00Z");
    expect((await api("stempeln", await r.MA2(), stempelRumpf("start", 1))).status).toBe(200);
    zeit("2026-11-01T05:00:00Z"); const t = await r.MA2(), rumpf = stempelRumpf("ende", 2);
    return () => api("stempeln", t, rumpf); }],
  "stempel/wiederholt": [200, async (r) => { const t = await r.MA(), rumpf = stempelRumpf("start", 1);
    expect((await api("stempeln", t, rumpf)).status).toBe(200);
    return () => api("stempeln", t, rumpf); }],
  "stempel/korrektur": [200, async (r) => { const t = await r.LT();
    return () => api("stempel-korrektur", t, { personId: "a1", datum: "2026-11-02", start: "06:00", ende: "15:00", pause: 30, grund: "synthetische Korrektur" }); }],
  "korrektur/antrag": [200, async (r) => { const t = await r.MA(); return () => api("korrektur-antrag", t, antrag("2026-11-02")); }],
  "korrektur/genehmigt": [200, async (r) => { const a = await api("korrektur-antrag", await r.MA(), antrag("2026-11-02"));
    expect(a.status).toBe(200); const t = await r.LT();
    return () => api("korrektur-entscheiden", t, { personId: "a1", datum: "2026-11-02", antragId: a.d.antrag.id, entscheidung: "genehmigt" }); }],

  /* Abschlussscherben */
  "abschluss/abschliessen": [200, async (r) => { const t = await r.LT(); return () => abschluss(t, "abschliessen", "2026-10", { trotzOffen: true }); }],
  "abschluss/wiederoeffnen": [200, async (r) => { await geschlossen(r); const t = await r.LT();
    return () => abschluss(t, "wiederoeffnen", "2026-10", { grund: "synthetischer Grund zum Wiederöffnen" }); }],
  "abschluss/lohnexport": [200, async (r) => { await geschlossen(r, "2026-09"); const t = await r.LT(), rumpf = await exportRumpf(r.raum, "2026-09");
    return () => api("monatsabschluss", t, { ...rumpf, trotzVormonat: true, vormonatKategorie: "abgestimmt", vormonatGrund: "synthetisch abgestimmt" }); }],
  "409/lohnexport-vormonat-offen": [409, async (r) => { await geschlossen(r, "2026-09"); const t = await r.LT(), rumpf = await exportRumpf(r.raum, "2026-09");
    return () => api("monatsabschluss", t, rumpf); }],
  /* Personalimport (Upload, Analyse, Vorschau sind Vorbereitung; Schalter CENTRIC_IMPORT_AKTIV nur hier). */
  "import/uebernahme": [200, async (r) => { const { t, vorgang, bestaetigung } = await bisVorschau(r);
    return () => importSchritt(t, "uebernahme", { vorgang, bestaetigung }); }],
  "409/import-bereits-uebernommen": [409, async (r) => { const { t, vorgang, bestaetigung } = await bisVorschau(r);
    expect((await importSchritt(t, "uebernahme", { vorgang, bestaetigung })).status).toBe(200);
    return () => importSchritt(t, "uebernahme", { vorgang, bestaetigung }); }],
  /* Löschlauf nur im Temp-Raum; Fristen sind die des Betriebs, keine Freigaben. */
  "loeschlauf/vorschau": [200, async (r) => { const t = await r.LT(); return () => api("loeschlauf", t, { vorschau: true }); }],
  "loeschlauf/ausfuehren": [200, async (r) => { const t = await r.LT(), v = await api("loeschlauf", t, { vorschau: true });
    expect(v.d.faellig).toBe(true);
    return () => api("loeschlauf", t, { bestaetigt: v.d.kennung }); }],
  "409/loeschlauf-vorschau-veraltet": [409, async (r) => { const t = await r.LT(); return () => api("loeschlauf", t, { bestaetigt: "0".repeat(32) }); }],
  "409/lohnexport-ohne-exportstand": [409, async (r) => { await geschlossen(r, "2026-09"); const t = await r.LT();
    return () => abschluss(t, "lohnexport", "2026-09"); }],

  /* Veraltetes ETag beim Voll-PUT: anderer Monat wird zusammengeführt (200, fremde Änderung bleibt), derselbe Monat 409. */
  "monat/voll-veraltet-anderer-monat": [200, async (r) => { const t = await r.LT(), g = await hole(t);
    const schreiben = await voll(t, (m) => { m.abweichungen["a1|2026-11-20"] = "N"; });
    expect((await api("bestand/teile", t, teile(g, { zellen: [zelle("abweichungen", "a1|2026-12-10", "F", "N")] }))).status).toBe(200);
    return async () => { const a = await schreiben(); const m = (await B.bestandLesen(laden(), r.raum)).bestand.mandanten[0];
      expect([m.abweichungen["a1|2026-11-20"], m.abweichungen["a1|2026-12-10"]]).toEqual(["N", "N"]); return a; }; }],

  /* 409: Voll-PUT und Teilweg */
  "409/voll-etag-veraltet": [409, async (r) => { const t = await r.LT(), g = await hole(t);
    const schreiben = await voll(t, (m) => { m.abweichungen["a1|2026-11-20"] = "N"; });
    expect((await api("bestand/teile", t, teile(g, { zellen: [zelle("abweichungen", "a1|2026-11-05", "F", "N")] }))).status).toBe(200);
    return schreiben; }],
  "409/voll-ohne-etag": [409, async (r) => voll(await r.LT(), (m) => { m.abweichungen["a1|2026-11-20"] = "N"; }, null)],
  "409/teil-epoche": [409, async (r) => { const t = await r.LT(), g = await hole(t);
    return () => api("bestand/teile", t, { ...teile(g, { zellen: [zelle("abweichungen", "a1|2026-11-20", "F", "N")] }), epoche: "0123456789abcdef" }); }],
  "409/teil-zelle": [409, async (r) => { const t = await r.LT(), g = await hole(t);
    return () => api("bestand/teile", t, teile(g, { zellen: [zelle("abweichungen", "a1|2026-12-10", "F", "N"), zelle("abweichungen", "a1|2026-11-20", "N", "-")] })); }],
  "409/teil-kern": [409, async (r) => { const t = await r.LT(), g = await hole(t);
    return () => api("bestand/teile", t, teile(g, { kern: { einstellungen: { basis: "0".repeat(32), wert: { ruhezeit: 12 } } } })); }],

  /* 409: Stempel, Korrektur, Selbstauskunft, Abschluss */
  "409/stempel-fremde-sitzung": [409, async (r) => { const t = await r.MA(); return () => api("stempeln", t, stempelRumpf("start", 1, { inhaber: "fremd" })); }],
  "409/stempel-schon-eingestempelt": [409, async (r) => { const t = await r.MA();
    expect((await api("stempeln", t, stempelRumpf("start", 1))).status).toBe(200);
    return () => api("stempeln", t, stempelRumpf("start", 2)); }],
  /* Schreibt trotz Absage: Der abgewiesene Stempel wird am Abschluss vermerkt. */
  "409/stempel-monat-abgeschlossen": [409, async (r) => { await geschlossen(r); zeit("2026-11-05T09:00:00Z"); const t = await r.MA();
    const rumpf = stempelRumpf("start", 1, { erfasstAm: "2026-10-30T05:00:00.000Z", offline: true });
    return () => api("stempeln", t, rumpf); }],
  "409/korrektur-antrag-offen": [409, async (r) => { const t = await r.MA();
    expect((await api("korrektur-antrag", t, antrag("2026-11-02"))).status).toBe(200);
    return () => api("korrektur-antrag", t, antrag("2026-11-02")); }],
  "409/korrektur-antrag-monat-abgeschlossen": [409, async (r) => { await geschlossen(r); const t = await r.MA();
    return () => api("korrektur-antrag", t, antrag("2026-10-31")); }],
  "409/stempel-korrektur-monat-abgeschlossen": [409, async (r) => { await geschlossen(r); const t = await r.LT();
    return () => api("stempel-korrektur", t, { personId: "a1", datum: "2026-10-02", start: "06:00", ende: "15:00", pause: 30, grund: "synthetische Korrektur" }); }],
  "409/zeit-bestaetigen-monat-abgeschlossen": [409, async (r) => { await geschlossen(r); const t = await r.MA();
    return () => api("zeit-bestaetigen", t, { datum: "2026-10-31" }); }],
  "409/abschluss-doppelt": [409, async (r) => { await geschlossen(r); const t = await r.LT();
    return () => abschluss(t, "abschliessen", "2026-10", { trotzOffen: true }); }],

};

/* ------------------------------------------------------------------- Lauf */
beforeAll(async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  zeit(JETZT);
  wurzel = await mkdtemp(path.join(tmpdir(), "centric-w218-"));
  process.env.CENTRIC_DATEN = wurzel;
  process.env.CENTRIC_ABLAGE = "dateien";
  process.env.CENTRIC_PFEFFER = "pfeffer-nur-zum-pruefen-w218-0123456789";
  process.env.CENTRIC_TEILSPEICHERUNG = "true";
  const schutz = await import("../server/lib/schutz.mjs");
  for (const art of Object.keys(schutz.GRENZEN)) schutz.GRENZEN[art] = { ...schutz.GRENZEN[art], versuche: 1000000 };
  zustand = await mkdtemp(path.join(tmpdir(), "centric-w228-zustand-"));
  process.env.CENTRIC_ZUSTAND = zustand;
  const { getStore } = await import("../server/lib/ablage.mjs");
  laden = () => getStore({ name: "centric", consistency: "strong" });
  daten = (await import("../server/funktionen/daten.mjs")).default;
  imp = (await import("../server/funktionen/import.mjs")).default;
  B = await import("../server/lib/bestand.mjs");
  S = await import("../server/lib/scherben.mjs");
  MAB = await import("../server/lib/monatsabschluss.mjs");
  ({ sitzungAnlegen } = await import("../server/lib/sitzungen.mjs"));
  const L = await import("../server/lib/loeschbuch.mjs");
  L.loeschbuchErfassungSetzen(true);                                    // wie im Betrieb; unter NODE_ENV=test sonst aus
  await L.loeschbuchGeprueft(laden());                                  // Buch und Anker vorab, nicht erst im ersten Löschfall
  spuren = nebenspuren({ getStore, S, L, V: await import("../server/lib/import/vorgaenge.mjs"), schutz, zustand, norm });
}, LIMIT);
afterAll(async () => {
  delete process.env.CENTRIC_TEILSPEICHERUNG; delete process.env.CENTRIC_IMPORT_AKTIV; vi.useRealTimers();
  (await import("../server/lib/loeschbuch.mjs")).loeschbuchErfassungSetzen(undefined);
  delete process.env.CENTRIC_ZUSTAND;
  for (const o of [wurzel, zustand]) if (o) await rm(o, { recursive: true, force: true });
  if (SCHREIBEN) writeFileSync(BASIS, JSON.stringify({ format: 1, festzeit: JETZT, faelle: ergebnis }, null, 1) + "\n");
  if (NEBEN_SCHREIBEN) writeFileSync(NEBEN, JSON.stringify({ format: 1, festzeit: JETZT, faelle: nebenErgebnis }, null, 1) + "\n");
});

const basis = !SCHREIBEN && existsSync(BASIS) ? JSON.parse(readFileSync(BASIS, "utf8")) : null;
const nebenBasis = !NEBEN_SCHREIBEN && existsSync(NEBEN) ? JSON.parse(readFileSync(NEBEN, "utf8")) : null;
async function lauf(fall, raumname = fall) {
  const r = await frisch(raumname);
  const [status, bauen] = FAELLE[fall];
  const e = await messen(r.raum, await bauen(r));
  expect(e.status, `${fall}: ${e.code || ""} ${e.fehler || ""}`).toBe(status);
  return e;
}

describe("W218 N-14: Vergleichsorakel der weiteren Schreibwege", () => {
  it("Vorbedingung: Basis vorhanden", () => {
    if (!SCHREIBEN) expect(basis, "Basis fehlt: W218_BASIS=1 npx vitest run pruefungen/w218-orakel-schreibwege.test.js").toBeTruthy();
  });
  for (const fall of Object.keys(FAELLE)) {
    it(fall, async () => {
      const e = await lauf(fall);
      ergebnis[fall] = e;
      const neben = nebenErgebnis[fall] = nebenJeRaum.get(`w218-${fall}`.replace(/[^a-z0-9-]/g, "-"));
      /* Beide Vergleiche laufen, auch wenn einer abweicht. */
      if (!SCHREIBEN) expect.soft(e, `${fall} weicht von der Orakelbasis ab`).toEqual(basis.faelle[fall]);
      if (!NEBEN_SCHREIBEN) expect.soft(neben, `${fall}: Nebenspuren weichen ab (W228)`).toEqual(nebenBasis?.faelle[fall]);
    }, LIMIT);
  }
  it("Determinismus: derselbe Fall in einem zweiten Raum schreibt dieselben Teile (Stempel, Abschluss, Löschlauf)", async () => {
    /* Die Antwort bleibt hier aussen vor: sie trägt eine Kennung des Raumnamens (stempeln, `inhaber`). */
    for (const fall of ["stempel/ende", "abschluss/lohnexport", "loeschlauf/ausfuehren"]) {
      const { antwort: a1, ...a } = await lauf(fall, `${fall}-x`), { antwort: a2, ...b } = await lauf(fall, `${fall}-y`);
      void a1; void a2;
      expect(b, fall).toEqual(a);
      const n = (x) => nebenJeRaum.get(`w218-${fall}-${x}`.replace(/[^a-z0-9-]/g, "-"));
      expect(n("y"), `${fall}: Nebenspuren`).toEqual(n("x"));
    }
  }, LIMIT);
  it("Abdeckung: die Basis enthält genau die Fälle dieser Datei", () => {
    if (!SCHREIBEN) expect(Object.keys(basis.faelle).sort()).toEqual(Object.keys(FAELLE).sort());
    if (!NEBEN_SCHREIBEN) expect(Object.keys(nebenBasis.faelle).sort()).toEqual(Object.keys(FAELLE).sort());
  });
});
