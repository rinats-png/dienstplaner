/* ==========================================================================
   N-14 (docs/acc45/N14-ORAKEL.md, Abschnitt 8): 409-Konfliktwege der Branchenmodule und Zugangsart „Zugangscode“.
   Matrix Weg × Rolle × Zugangsart (Sitzung ohne Anmeldung / echte Anmeldung mit Zugangscode) × Schalterstand
   (ohne Teilweg, Teilweg, Teilweg + CENTRIC_TEILPUT_INKREMENTELL). Je Zelle: Status im Normalfall; schreibt der Weg,
   dieselbe Anfrage mit eingeschleustem Schreibkonflikt: 409 und nichts geändert. Abweisungen ändern nie die Platte.
   Ausdrückliche Erwartungen statt Hash-Basis. Nur synthetische Daten.
   Variante C: CENTRIC_TEILPUT_INKREMENTELL wirkt nur auf POST /api/bestand/teile (unten festgehalten); der dritte Stand läuft
   deshalb in der Matrix nur für die Teilwege. Benannte Ausnahme (VARIANTE-C-PLAN 1.3 Nr. 2, I5): Verliert dort das Schreiben
   auf der Auswahl, ist es 503 TEILWEG_ABLAGE statt 409 — nichts geschrieben.
   Laufzeit: je Fall eine frische Ablage (list() liest sonst das ganze wachsende Verzeichnis).
   ========================================================================== */
import { describe, it, expect, vi, beforeAll, afterAll, afterEach } from "vitest";
import { mkdtemp, rm } from "node:fs/promises";
import { readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { vollausgabeFreigabeEinrichten } from "./hilfen/vollausgabe-freigabe.mjs";

const stoer = vi.hoisted(() => ({ konflikt: false, versuche: 0 }));
vi.mock("../server/lib/bestand.mjs", async (original) => {
  const o = await original();
  const mit = (f) => (...a) => (stoer.konflikt ? (stoer.versuche += 1, Promise.resolve({ ok: false, grund: "konflikt", streit: null })) : f(...a));
  return { ...o, bestandSchreiben: mit(o.bestandSchreiben), teileSchreiben: mit(o.teileSchreiben) };
});
/* Wie in den Modulprüfungen: Wachbuch „vorlaeufig“ (sonst wirkt es nie); Entfernen aus dem Änderungsprotokoll nur hier
   freigegeben, damit auch dessen Schreib- und Konfliktweg gemessen wird (ausgeliefert: 423, eigener Fall unten). */
vi.mock("../server/lib/branchenmodule.mjs", async (original) => {
  const o = await original();
  return { ...o, ARCHIV_ENTFERNEN_FREIGEGEBEN: true,
    BRANCHENMODULE: Object.freeze(o.BRANCHENMODULE.map((x) => (x.id === "wachbuch" ? Object.freeze({ ...x, status: "vorlaeufig" }) : x))) };
});

const LIMIT = 900000;
const WIRT = "127.0.0.1:3000";
const JETZT = Date.parse("2026-11-05T09:00:00Z");
const PFEFFER = "pfeffer-nur-zum-pruefen-n14m-0123456789";
process.env.TZ = "Europe/Berlin";
for (const k of Object.keys(process.env)) if (k.startsWith("CENTRIC_")) delete process.env[k];
const GRUNDSCHALTER = { CENTRIC_LOHNARTEN_EDITOR: "true", CENTRIC_LOHN_ZUSCHLAGSBASIS: "true", CENTRIC_BERICHTIGUNG_NACHTRAG: "true",
  CENTRIC_LOHN_FREIGABE_PERSON: "true", CENTRIC_LOHN_FREIGABE_STANDARD_AB: "2027-02", CENTRIC_LOHN_KLAERUNG: "true",
  CENTRIC_KORREKTUR_KLAERUNGSFRIST: "true", CENTRIC_KLAERUNGSBERICHT: "true" };
/* Der dritte Schalterstand läuft, sobald der Server den Schalter kennt (Variante C); vorher wäre er nur eine Wiederholung. */
const INKREMENTELL = readFileSync(new URL("../server/lib/schalter.mjs", import.meta.url), "utf8").includes("CENTRIC_TEILPUT_INKREMENTELL");
const MODI = {
  "ohne Teilweg": {},
  "Teilweg": { CENTRIC_TEILSPEICHERUNG: "true" },
  ...(INKREMENTELL ? { "Teilweg inkrementell": { CENTRIC_TEILSPEICHERUNG: "true", CENTRIC_TEILPUT_INKREMENTELL: "true" } } : {}),
};

let wurzel, zustand, laden, daten, B, sitzungAnlegen, K, ZF, BZ, CODES, FL, BP, nr = 0, raumNr = 0, uhr = JETZT;
/** Frische Ablage und feste Uhr je Fall; die vorige Ablage geht sofort. */
let fall = 0;
async function frisch() {
  uhr = JETZT; vi.setSystemTime(new Date(uhr));
  for (const [name, o] of [["CENTRIC_DATEN", wurzel], ["CENTRIC_ZUSTAND", zustand]]) {
    await rm(path.join(o, String(fall)), { recursive: true, force: true });
    process.env[name] = path.join(o, String(fall + 1));
  }
  fall += 1;
}
const tick = (ms = 31000) => { uhr += ms; vi.setSystemTime(new Date(uhr)); };

/* ------------------------------------------------------------ Daten */
const person = (id, rolle) => ({ id, vorname: "V", nachname: id.toUpperCase(), rolle, status: "aktiv", bereich: "e1", wochenstunden: 39,
  eintritt: "2020-01-01", geburtstag: "1985-01-01", personalnummer: `P-${id}`, angelegtAm: "2020-01-01T00:00:00.000Z",
  qualifikationen: [], zugehoerigkeit: [{ ab: "2020-01-01", einheitId: "e1" }] });
const PERSONEN = [["l1", "leitung"], ["l2", "leitung"], ["p1", "planer"], ["s1", "subplaner"], ["a1", "mitarbeiter"], ["a2", "mitarbeiter"], ["r1", "betriebsrat"]];
const MITBEST = { grundlage: "Betriebsvereinbarung 1/2026 (synthetisch)", bestaetigtAm: "2026-10-01T08:00:00.000Z", bestaetigtVon: "l1" };
const AN = { an: true, eingeschaltetAm: "2026-10-01T08:00:00.000Z", geaendertAm: "2026-10-01T08:00:00.000Z", geaendertVon: "l1" };
function betrieb({ ohne = [] } = {}) {
  const abweichungen = {}, erfassung = {}, einstempeln = {};
  for (const [p, t] of [["a1", "2026-10-02"], ["a2", "2026-10-03"], ["a1", "2026-11-02"], ["l2", "2026-11-02"]]) {
    abweichungen[`${p}|${t}`] = "F"; erfassung[`${p}|${t}`] = { start: "06:00", ende: "14:00", bestaetigt: true, grund: "" };
    if (p !== "a2") einstempeln[`${p}|${t}`] = { start: "06:00", ende: "14:00" };   // a2 ohne Stempel: nachträglich änderbar
  }
  for (const t of ["2026-11-04", "2026-11-05", "2026-11-20"]) abweichungen[`a1|${t}`] = "F";
  return { id: "m1", name: "Haus", status: "aktiv", bundesland: "BE", pakete: ["sicherheit", "pflege"],
    einheiten: [{ id: "e1", name: "WB 1", versatzTage: 0 }], standorte: [],
    dienstarten: [{ id: "F", name: "Früh", start: "06:00", ende: "14:00", pause: 30 }, { id: "N", name: "Nacht", start: "22:00", ende: "06:00", pause: 30 }],
    qualifikationen: [], zuschlaege: [{ id: "z-sa", art: "samstag", name: "Samstag", prozent: 10, aktiv: true }],
    einstellungen: { ruhezeit: 11, maxFolge: 6, branchenmodule: { wachbuch: { ...AN, mitbestimmung: MITBEST }, bereichsplan: { ...AN, mitbestimmung: MITBEST },
      posten: { ...AN, an: false } },
      modulprotokoll: [1, 2].map((i) => ({ art: "bereich-zuordnung", modul: "bereichsplan", am: `2026-10-0${i}T08:00:00.000Z`, anzahl: i })) },
    objekte: [{ id: "o1", name: "Objekt", posten: [{ id: "po1", name: "Tor" }, { id: "po2", name: "Halle" }] }],
    postenPlan: { "a1|2026-11-05": "po1", "l1|2026-11-05": "po1", "p1|2026-11-05": "po1" }, wachbuch: {},
    personen: PERSONEN.filter(([id]) => !ohne.includes(id)).map(([id, r]) => person(id, r)),
    abweichungen, erfassung, einstempeln, abwesenheiten: [], anfragen: [], nachrichten: [], bestaetigungen: [], protokoll: [], monatsabschluss: {} };
}
const schreibe = (raum, m) => B.bestandSchreiben(laden(), raum, { version: 9, mandanten: [m] }, { durch: "Pruefung" });
const gespeichert = async (raum) => (await B.bestandLesen(laden(), raum)).bestand.mandanten[0];
async function platte(raum) {
  const store = laden();
  const aus = { kern: await store.get(`kern:${raum}`, { type: "json" }) };
  const { blobs } = await store.list({ prefix: `scherbe:${raum}:` });
  for (const k of blobs.map((x) => x.key).sort()) aus[k.slice(`scherbe:${raum}:`.length)] = await store.get(k, { type: "json" });
  return JSON.stringify(aus);
}

/* ------------------------------------------------------------ Anfragen */
async function api(pfad, token, rumpf, methode = "POST") {
  nr += 1;
  const a = await daten(new Request(`http://${WIRT}/api/${pfad}`, { method: methode,
    headers: { host: WIRT, origin: `http://${WIRT}`, "x-forwarded-for": `10.${Math.floor(nr / 62500) % 200}.${Math.floor(nr / 250) % 250}.${nr % 250}`,
      ...(token ? { authorization: `Bearer ${token}` } : {}), ...(methode === "GET" ? {} : { "content-type": "application/json" }) },
    ...(methode === "GET" ? {} : { body: JSON.stringify(rumpf || {}) }) }), {});
  const text = await a.text();
  let d = {}; try { d = JSON.parse(text); } catch { /* CSV oder leer */ }
  return { status: a.status, d };
}
const ok = async (p) => { const r = await p; expect(r.status, JSON.stringify(r.d).slice(0, 400)).toBe(200); return r.d; };
const hole = (token) => ok(api("bestand", token, null, "GET"));

/* ------------------------------------------------------------ Rollen und Zugangsarten */
/* „-“ = ohne eingerichteten zweiten Faktor. */
const ROLLEN = {
  LT: ["leitung", "l1", true], "LT-": ["leitung", "l1", false], PL: ["planer", "p1", true], "PL-": ["planer", "p1", false],
  SV: ["subplaner", "s1", false], MA: ["mitarbeiter", "a1", false], BR: ["betriebsrat", "r1", false],
  KD: ["kunde", null, true], "KD-": ["kunde", null, false], BT: ["betreiber", null, true], "BT-": ["betreiber", null, false],
};
async function zugang(raum, kuerzel, art) {
  const [rolle, pid, faktor] = ROLLEN[kuerzel];
  const code = `n14m-${raum}-${kuerzel}-${nr += 1}`, key = CODES.ablageSchluessel(code);
  const einheit = rolle === "subplaner" || rolle === "mitarbeiter" ? "e1" : null;
  const mandantId = rolle === "betreiber" ? null : "m1";
  await K.kontoSchreiben(laden(), key, { name: "V", bestand: raum, rolle, person: pid, betrieb: 0, ...(mandantId ? { mandantId } : {}),
    ...(einheit ? { einheit } : {}), demo: false, angelegt: new Date(uhr - 60 * 86400000).toISOString() });
  const geheim = `geheim-${raum}-${kuerzel}`;
  if (faktor) {
    const fid = rolle === "betreiber" ? BZ.betreiberZweifaktorId(key) : BZ.rollenZweifaktorId(key);
    await laden().setJSON(`zweifaktor:${fid}`, { stand: "aktiv", geheimnis: ZF.verschluesseln(Buffer.from(geheim), fid), generation: 1,
      aktiviert: new Date(uhr - 60 * 86400000).toISOString() });
  }
  const totp = () => (faktor ? ZF.hotp(Buffer.from(geheim), ZF.schrittZu(uhr)) : "000000");
  let token;
  if (art === "code") {
    tick();
    const a = await api("anmelden", null, { zugangscode: code, ...(faktor ? { zweifaktor: totp() } : {}) });
    expect([a.status, a.d.rolle], `${kuerzel}: ${JSON.stringify(a.d)}`).toEqual([200, rolle]);
    token = a.d.token;
  } else {
    token = (await sitzungAnlegen({ bestand: raum, name: "V", rolle, person: pid, betrieb: 0, mandantId, einheit, konto: key,
      ...(faktor ? { zweifaktor: true } : {}) }, 24 * 3600 * 1000)).token;
  }
  /* Frischer Code für Wege, die ihn im Rumpf verlangen (nächster Zeitschritt, kein Wiederverwenden). */
  return { token, code: () => { tick(); return totp(); } };
}

/* ------------------------------------------------------------ Vorbereitung je Weg (immer als Leitung) */
const M = "2026-10";
const leitung = async (r, pid = "l1") => {
  const [, , faktor] = ROLLEN.LT;
  return (await sitzungAnlegen({ bestand: r.raum, name: `V ${pid}`, rolle: "leitung", person: pid, betrieb: 0, mandantId: "m1", einheit: null,
    ...(faktor ? { zweifaktor: true } : {}) }, 24 * 3600 * 1000)).token;
};
const beschaeftigt = async (r) => (await sitzungAnlegen({ bestand: r.raum, name: "V a1", rolle: "mitarbeiter", person: "a1", betrieb: 0, mandantId: "m1",
  einheit: "e1" }, 24 * 3600 * 1000)).token;
const abschluss = (token, aktion, extra = {}) => api("monatsabschluss", token, { aktion, monat: M, ...extra });
const abschliessen = async (r, pid = "l1") => { const t = await leitung(r, pid); await ok(abschluss(t, "abschliessen", { trotzOffen: true, trotzPrueffaellen: true })); return t; };
const VORMONATE = { trotzVormonat: true, vormonatKategorie: "vor_inbetriebnahme", vormonatGrund: "Vormonate ohne Zeitdaten vor dem Start" };
const exportstand = async (t) => ({ ...FL.lohnexportStand((await hole(t)).bestand.mandanten[0], M), ...VORMONATE });
const exportieren = async (r, pid) => { const t = await abschliessen(r, pid); await ok(abschluss(t, "lohnexport", await exportstand(t))); return t; };
const korrekturBegonnen = async (r, pid) => { const t = await exportieren(r, pid); await ok(abschluss(t, "korrektur-beginnen", { grund: "Nachweis eines Zeitfehlers (synthetisch)", anlass: "fehler" })); return t; };
/** Ist-Zeit im abgeschlossenen Monat nachträglich anders: die Zeilen stimmen nicht mehr (Klärungsanlass). */
const verfaelschen = async (r) => { const m = await gespeichert(r.raum);
  const eis = Object.keys(m.istEingefroren || {}).filter((k) => k.includes("2026-10"));
  expect(eis.length, "eingefrorene Ist-Daten vorhanden").toBeGreaterThan(0);
  await schreibe(r.raum, { ...m, istEingefroren: Object.fromEntries(Object.entries(m.istEingefroren).filter(([k]) => !eis.includes(k))) }); };
const KLAERTEXT = "Synthetische Beschreibung des Klärungsfalls für die Prüfung.";
const klaerungOffen = async (r) => { const t = await exportieren(r); await verfaelschen(r); await ok(abschluss(t, "klaerung-oeffnen", { grund: KLAERTEXT })); return t; };
/** Die Zielperson braucht einen persönlichen Zugang mit zweitem Faktor, seit mindestens 30 Tagen. */
const zielZugang = (r) => zugang(r.raum, "PL", "sitzung");
const recht = async (r) => { await zielZugang(r); const t = await leitung(r); await ok(api("lohnfreigabe-recht", t, { personId: "p1", erteilen: true })); return t; };
const rechtKennung = async (r) => (await gespeichert(r.raum)).personen.find((p) => p.id === "p1").lohnfreigabe.kennung;
/** Klärungsfall in eigener Sache: l1 stellt ihn, während niemand sonst entscheiden darf; danach sind alle wieder da. */
const klaerfall = async (r) => {
  const voll = await gespeichert(r.raum), andere = ["l1", "p1"];
  await schreibe(r.raum, { ...voll, personen: voll.personen.filter((p) => !andere.includes(p.id)) });
  const a = await ok(api("korrektur-antrag", await leitung(r, "l2"), { datum: "2026-11-02", start: "06:00", ende: "15:00", pause: 30, grund: "synthetisch eigene Sache" }));
  const nach = await gespeichert(r.raum);
  await schreibe(r.raum, { ...nach, personen: voll.personen });
  return a.antrag.id;
};
const bereichsplanExport = async (r) => {
  const m = (await hole(await leitung(r))).bestand.mandanten[0];
  const ex = BP.bereichsprotokollExport(m.einstellungen, {});
  return { anzahl: ex.anzahl, bytes: ex.bytes, pruefsumme: await BP.bereichsprotokollPruefsumme(ex.text), exportGespeichert: true };
};
const archivAntrag = async (r, pid = "l1") => (await ok(api("bereichsprotokoll-archivieren", await leitung(r, pid),
  { ...await bereichsplanExport(r), schritt: "antrag", grund: "extern-abgelegt" }))).antrag.id;
const antragA1 = async (r) => (await ok(api("korrektur-antrag", await beschaeftigt(r), { datum: "2026-11-02", start: "06:00", ende: "15:00", pause: 30, grund: "synthetisch" }))).antrag.id;

/* ------------------------------------------------------------ Wege
   Ein Weg bereitet seinen Raum vor und gibt die zu messende Anfrage der geprüften Person zurück. */
const sende = (pfad, rumpf) => async () => async (z) => api(pfad, z.token, rumpf);
const lese = (pfad) => async () => async (z) => api(pfad, z.token, null, "GET");
const WEGE = {
  /* Grundwege */
  "lesen": lese("bestand"),
  /* Die geprüfte Person schreibt mit ihrer eigenen Sicht (eigene Basis, eigener ETag). */
  "voll-put": async () => async (z) => { const g = await hole(z.token); const m = g.bestand.mandanten[0];
    m.abweichungen = { ...m.abweichungen, "a1|2026-11-20": "N" };
    return api("bestand", z.token, { bestand: g.bestand, etag: g.etag }, "PUT"); },
  "teilweg-zelle": async () => async (z) => { const g = await hole(z.token); return api("bestand/teile", z.token,
    { format: 1, epoche: g.teile?.epoche || "x", zellen: [{ feld: "abweichungen", k: "a1|2026-11-20", alt: "F", neu: "N" }] }); },
  "teilweg-kern": async () => async (z) => { const g = await hole(z.token); return api("bestand/teile", z.token,
    { format: 1, epoche: g.teile?.epoche || "x", kern: { einstellungen: { basis: g.teile?.versionen?.["kern:einstellungen"] || "x",
      wert: { ...g.bestand.mandanten[0].einstellungen, ruhezeit: 12 } } } }); },
  "stempeln": async () => (z) => api("stempeln", z.token, { art: "start", clientEventId: "00000001-0000-4000-8000-000000000001",
    erfasstAm: new Date().toISOString(), gesendetAm: new Date().toISOString(), offline: false }),
  "stempel-korrektur": sende("stempel-korrektur", { personId: "a1", datum: "2026-11-02", start: "06:00", ende: "15:00", pause: 30, grund: "synthetische Korrektur" }),
  "korrektur-antrag": sende("korrektur-antrag", { datum: "2026-11-02", start: "06:00", ende: "15:00", pause: 30, grund: "synthetisch" }),
  "korrektur-entscheiden": async (r) => { const id = await antragA1(r);
    return (z) => api("korrektur-entscheiden", z.token, { personId: "a1", datum: "2026-11-02", antragId: id, entscheidung: "genehmigt" }); },
  "zeit-bestaetigen": sende("zeit-bestaetigen", { datum: "2026-11-04" }),
  "selbstauskunft-entscheiden": async (r) => {
    await ok(api("zeit-bestaetigen", await beschaeftigt(r), { datum: "2026-11-04", start: null, ende: null, grund: "" }));
    const id = (await gespeichert(r.raum)).erfassung["a1|2026-11-04"].selbstauskunft.id;
    return (z) => api("selbstauskunft-entscheiden", z.token, { personId: "a1", datum: "2026-11-04", antragId: id, entscheidung: "genehmigt" }); },
  "krankmeldung": sende("krankmeldung", { aktion: "melden", von: "2026-11-05", bis: "2026-11-06" }),
  "loeschlauf-vorschau": sende("loeschlauf", { vorschau: true }),
  "auskunft": lese("auskunft"),
  "vollausgabe": async (r) => {
    const va = await vollausgabeFreigabeEinrichten(laden(), { raum: r.raum, mandantId: "m1" });
    return (z) => api(`vollausgabe?${va.qs}`, z.token, null, "GET");
  },
  "sicherungen": lese("sicherungen"),
  /* Branchenmodule und Lohn */
  "wachbuch": sende("wachbuch", { datum: "2026-11-05", uhrzeit: "08:15", objektId: "o1", art: "kontrollgang", text: "Rundgang ohne Befund (synthetisch)" }),
  "objektbericht": async (r) => { const m = await gespeichert(r.raum), an = { ...AN, mitbestimmung: MITBEST };
    await schreibe(r.raum, { ...m, einstellungen: { ...m.einstellungen, branchenmodule: { ...m.einstellungen.branchenmodule, posten: an, objektbericht: an } } });
    return (z) => api("objektbericht?objekt=o1&von=2026-11-01&bis=2026-11-04", z.token, null, "GET"); },
  "modul-berichtigung": async () => (z) => api("modul-berichtigung", z.token, { mandantId: "m1", modul: "posten", feld: "postenPlan",
    schluessel: "a1|2026-11-05", wert: "po2", grund: "art16", aktenzeichen: "DS-2026-7", zweifaktor: z.code() }),
  "bereichsprotokoll-antrag": async (r) => { const x = await bereichsplanExport(r);
    return (z) => api("bereichsprotokoll-archivieren", z.token, { ...x, schritt: "antrag", grund: "extern-abgelegt" }); },
  "bereichsprotokoll-bestaetigung": async (r) => { const id = await archivAntrag(r, "l2");
    return (z) => api("bereichsprotokoll-archivieren", z.token, { schritt: "bestaetigung", antragId: id }); },
  "bereichsprotokoll-zurueckziehen": async (r) => { const id = await archivAntrag(r);
    return (z) => api("bereichsprotokoll-archivieren", z.token, { schritt: "zurueckziehen", antragId: id }); },
  "lohnarten": async () => { const { LOHNARTEN_STD } = await import("../server/lib/lohnrechnung.mjs");
    const lohnarten = Object.fromEntries(Object.entries(LOHNARTEN_STD).map(([k, v]) => [k, { nr: v.nr, text: v.text, quelle: "Lohnbüro (erfunden)" }]));
    return (z) => api("lohnarten", z.token, { lohnarten }); },
  "zuschlagsbasis": async () => { const { ZUSCHLAGSARTEN } = await import("../server/lib/zuschlagsbasis.mjs");
    const basis = Object.fromEntries(ZUSCHLAGSARTEN.map((k) => [k, { basis: "arbeitszeit" }]));
    return (z) => api("zuschlagsbasis", z.token, { zuschlagsbasis: basis }); },
  "zuschlagsregeln": sende("zuschlagsregeln", { zuschlaege: [{ id: "z-sa", art: "samstag", name: "Samstag", prozent: 20, aktiv: true, quelle: "Tarifvertrag (erfunden), § 2" }] }),
  "monat-abschliessen": async () => (z) => abschluss(z.token, "abschliessen", { trotzOffen: true, trotzPrueffaellen: true }),
  "monat-wiederoeffnen": async (r) => { await abschliessen(r); return (z) => abschluss(z.token, "wiederoeffnen", { grund: "Nachtrag (synthetisch)" }); },
  "lohnexport": async (r) => { const t = await abschliessen(r), s = await exportstand(t); return (z) => abschluss(z.token, "lohnexport", s); },
  "lohnexport-freigeben": async (r) => { process.env.CENTRIC_LOHN_ZWEITE_FREIGABE = "true";
    const t = await abschliessen(r), s = await exportstand(t); return (z) => abschluss(z.token, "lohnexport-freigeben", s); },
  "korrektur-beginnen": async (r) => { await exportieren(r); return (z) => abschluss(z.token, "korrektur-beginnen", { grund: "Nachweis eines Zeitfehlers (synthetisch)", anlass: "fehler" }); },
  "korrektur-freigeben": async (r) => { const t = await korrekturBegonnen(r, "l2");   // geprüft wird l1 als zweite Person
    const g = await hole(t);
    delete g.bestand.mandanten[0].abweichungen["a2|2026-10-03"]; delete g.bestand.mandanten[0].erfassung["a2|2026-10-03"];
    await ok(api("bestand", t, { bestand: g.bestand, etag: g.etag }, "PUT"));
    const zu = await abschluss(t, "abschliessen", { trotzOffen: true, trotzPrueffaellen: true });
    expect(zu.d.code, JSON.stringify(zu.d)).toBe("KORREKTUR_FREIGABE_ERFORDERLICH");
    const vorschau = await abschluss(await leitung(r, "l1"), "korrektur-freigeben", {});
    expect(vorschau.d.code, JSON.stringify(vorschau.d)).toBe("KORREKTUR_DIFFERENZ_FEHLT");
    return (z) => abschluss(z.token, "korrektur-freigeben", { differenz: vorschau.d.differenz.abdruck }); },
  "korrektur-verwerfen": async (r) => { await korrekturBegonnen(r); return (z) => abschluss(z.token, "korrektur-verwerfen", { grund: "Doch kein Fehler (synthetisch)" }); },
  "klaerung-oeffnen": async (r) => { await exportieren(r); await verfaelschen(r); return (z) => abschluss(z.token, "klaerung-oeffnen", { grund: KLAERTEXT }); },
  "klaerung-vermerken": async (r) => { await klaerungOffen(r); return (z) => abschluss(z.token, "klaerung-vermerken", { grund: KLAERTEXT }); },
  "klaerung-schliessen": async (r) => { await klaerungOffen(r); return (z) => abschluss(z.token, "klaerung-schliessen", { grund: KLAERTEXT, ergebnis: "geklaert" }); },
  "datenrettungsauftrag": async (r) => { const id = await klaerfall(r);
    return (z) => api("korrektur-datenrettungsauftrag", z.token, { art: "antrag", personId: "l2", datum: "2026-11-02", antragId: id, grund: "Datenrettung nach Geräteausfall (synthetisch)" }); },
  "korrektur-betreiberfreigabe": async (r) => { const id = await antragA1(r);   // andere dürfen entscheiden → Betreiber 409
    return (z) => api("korrektur-betreiberfreigabe", z.token, { mandantId: "m1", personId: "a1", datum: "2026-11-02", antragId: id,
      grund: "Betreiberfreigabe ohne Anlass (synthetisch)", zweifaktor: z.code() }); },
  "klaerungsbericht": async (r) => { await abschliessen(r); return (z) => api(`klaerungsbericht?monat=${M}`, z.token, null, "GET"); },
  "lohnfreigabe-erteilen": async (r) => { await zielZugang(r); return (z) => api("lohnfreigabe-recht", z.token, { personId: "p1", erteilen: true }); },
  "lohnfreigabe-entziehen": async (r) => { await recht(r); return (z) => api("lohnfreigabe-recht", z.token, { personId: "p1", erteilen: false }); },
  "lohnfreigabe-betreiber-ablehnen": async (r) => {
    const voll = await gespeichert(r.raum);
    await schreibe(r.raum, { ...voll, personen: voll.personen.filter((p) => p.id !== "l2") });   // eine Leitung: wartet auf den Betreiber
    await recht(r); const kennung = await rechtKennung(r);
    return (z) => api("lohnfreigabe-betreiberfreigabe", z.token, { mandantId: "m1", kennung, entscheidung: "ablehnen", zweifaktor: z.code() }); },
  "lohnfreigabe-ansicht": async (r) => {
    const voll = await gespeichert(r.raum);
    await schreibe(r.raum, { ...voll, personen: voll.personen.filter((p) => p.id !== "l2") });
    await recht(r); const kennung = await rechtKennung(r);
    return (z) => api("lohnfreigabe-freigabeansicht", z.token, { mandantId: "m1", kennung, zweifaktor: z.code() }); },
  "lohnfreigabe-wartend": lese("lohnfreigabe-wartend"),
  "lohnfreigabe-standard": async (r) => {
    const { quittungAusstellen } = await import("../server/lib/lohn-standard.mjs");
    const q = quittungAusstellen({ mandantId: "m1", raum: r.raum, ab: "2027-03", eingefuehrtAm: new Date().toISOString() });
    return (z) => api("lohnfreigabe-standard", z.token, { mandantId: "m1", wiederherstellen: q, bestaetigt: true, zweifaktor: z.code() });
  },
};

/* ------------------------------------------------------------ Erwartung
   Status je Weg für LT, PL, SV, MA, BR, KD, BT (mit zweitem Faktor, wo es ihn gibt). OHNE_FAKTOR nennt die Abweichungen der
   Zugänge ohne Faktor; TEILWEG_AUS die Wege, die ohne Schalter nicht existieren. */
/* Ohne Schalter nur die Wege, die ihn überhaupt fragen (Stand- und Teilschreiben); alle anderen verhalten sich gleich und
   laufen mit Teilweg (Laufzeit). */
const AUCH_OHNE_TEILWEG = ["lesen", "voll-put", "teilweg-zelle", "teilweg-kern", "stempeln", "loeschlauf-vorschau"];
const TEILWEGE = ["teilweg-zelle", "teilweg-kern"];
const SPALTEN = ["LT", "PL", "SV", "MA", "BR", "KD", "BT"];
const ERWARTET = {
  "lesen": [200, 200, 200, 200, 200, 200, 200],
  "voll-put": ["200 Plan", "200 Plan", "200 Plan", 200, 403, "200 Plan", 200],
  "teilweg-zelle": ["200 Plan", "200 Plan", "200 Plan", 200, 403, "200 Plan", 403],
  "teilweg-kern": ["200 Ruhezeit", "200 Ruhezeit", 403, 200, 403, "200 Ruhezeit", 403],
  "stempeln": [200, 200, 200, 200, 200, 400, 400],
  "stempel-korrektur": [200, 200, 403, 403, 403, 403, 403],
  "korrektur-antrag": [404, 404, 404, 200, 404, 400, 400],
  "korrektur-entscheiden": [200, 200, 403, 403, 403, 400, 403],
  "zeit-bestaetigen": [422, 422, 422, 200, 403, 400, 400],
  "selbstauskunft-entscheiden": [200, 200, 403, 403, 403, 400, 403],
  "krankmeldung": [200, 200, 200, 200, 403, 400, 403],
  "loeschlauf-vorschau": [200, 403, 403, 403, 403, 403, 403],
  "auskunft": [200, 200, 200, 200, 200, 400, 403],
  "vollausgabe": [200, 403, 403, 403, 403, 403, 403],
  "sicherungen": [200, 403, 403, 403, 403, 200, 403],
  "wachbuch": [200, 200, 403, 200, 403, 403, 403],
  "objektbericht": [200, 200, 403, 403, 403, 403, 403],
  "modul-berichtigung": [200, 403, 403, 403, 403, 403, 403],
  "bereichsprotokoll-antrag": [200, 403, 403, 403, 403, 403, 403],
  "bereichsprotokoll-bestaetigung": [200, 403, 403, 403, 403, 403, 403],
  "bereichsprotokoll-zurueckziehen": [200, 403, 403, 403, 403, 403, 403],
  "lohnarten": [200, 403, 403, 403, 403, 200, 403],
  "zuschlagsbasis": [200, 403, 403, 403, 403, 200, 403],
  "zuschlagsregeln": [200, 403, 403, 403, 403, 200, 403],
  "monat-abschliessen": [200, 200, 403, 403, 403, 403, 403],
  "monat-wiederoeffnen": [200, 403, 403, 403, 403, 403, 403],
  "lohnexport": [200, 403, 403, 403, 403, 403, 403],
  "lohnexport-freigeben": [200, 403, 403, 403, 403, 403, 403],
  "korrektur-beginnen": [200, 403, 403, 403, 403, 403, 403],
  "korrektur-freigeben": [200, 403, 403, 403, 403, 403, 403],
  "korrektur-verwerfen": [200, 403, 403, 403, 403, 403, 403],
  "klaerung-oeffnen": [200, 403, 403, 403, 403, 403, 403],
  "klaerung-vermerken": [200, 403, 403, 403, 403, 403, 403],
  "klaerung-schliessen": [200, 403, 403, 403, 403, 403, 403],
  "datenrettungsauftrag": [200, 403, 403, 403, 403, 403, 403],
  "korrektur-betreiberfreigabe": [403, 403, 403, 403, 403, 403, 409],
  "klaerungsbericht": [200, 403, 403, 403, 403, 403, 403],
  "lohnfreigabe-erteilen": [200, 403, 403, 403, 403, 403, 403],
  "lohnfreigabe-entziehen": [200, 403, 403, 403, 403, 403, 403],
  "lohnfreigabe-betreiber-ablehnen": [403, 403, 403, 403, 403, 403, 200],
  "lohnfreigabe-ansicht": [403, 403, 403, 403, 403, 403, 200],
  "lohnfreigabe-wartend": [403, 403, 403, 403, 403, 403, 200],
  "lohnfreigabe-standard": [403, 403, 403, 403, 403, 403, 200],
};
const OHNE_FAKTOR = {
  "modul-berichtigung": {"LT": 403},
  "korrektur-betreiberfreigabe": {"BT": 403},
  "lohnfreigabe-erteilen": {"LT": 403},
  "lohnfreigabe-entziehen": {"LT": 403},
  "lohnfreigabe-betreiber-ablehnen": {"BT": 403},
  "lohnfreigabe-ansicht": {"BT": 403},
  "lohnfreigabe-wartend": {"BT": 403},
  "lohnfreigabe-standard": {"BT": 403},
};
const TEILWEG_AUS = { "teilweg-zelle": 404, "teilweg-kern": 404, "loeschlauf-vorschau": 404 };

async function lauf(weg, kuerzel, art, konflikt) {
  await frisch();
  delete process.env.CENTRIC_LOHN_ZWEITE_FREIGABE;
  const r = { raum: `n14m-${raumNr += 1}` };
  await schreibe(r.raum, betrieb());
  const anfrage = await WEGE[weg](r);
  const z = await zugang(r.raum, kuerzel, art);
  const vorher = await platte(r.raum);
  stoer.konflikt = konflikt; stoer.versuche = 0;
  const a = await anfrage(z);
  stoer.konflikt = false;
  const m = await gespeichert(r.raum);
  const geaendert = [m.abweichungen["a1|2026-11-20"] !== "F" && "Plan", m.einstellungen.ruhezeit !== 11 && "Ruhezeit"].filter(Boolean).join("+");
  return { geaendert, status: a.status, code: a.d?.code ?? null, unveraendert: (await platte(r.raum)) === vorher, versuche: stoer.versuche, d: a.d };
}

beforeAll(async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date(JETZT));
  wurzel = await mkdtemp(path.join(tmpdir(), "centric-n14m-"));
  zustand = await mkdtemp(path.join(tmpdir(), "centric-n14m-z-"));
  Object.assign(process.env, { CENTRIC_DATEN: wurzel, CENTRIC_ZUSTAND: zustand, CENTRIC_ABLAGE: "dateien", CENTRIC_PFEFFER: PFEFFER }, GRUNDSCHALTER);
  const schutz = await import("../server/lib/schutz.mjs");
  for (const art of Object.keys(schutz.GRENZEN)) schutz.GRENZEN[art] = { ...schutz.GRENZEN[art], versuche: 1000000 };
  const { getStore } = await import("../server/lib/ablage.mjs");
  laden = () => getStore({ name: "centric", consistency: "strong" });
  daten = (await import("../server/funktionen/daten.mjs")).default;
  B = await import("../server/lib/bestand.mjs");
  ({ sitzungAnlegen } = await import("../server/lib/sitzungen.mjs"));
  K = await import("../server/lib/konten.mjs");
  ZF = await import("../server/lib/zweifaktor.mjs");
  BZ = await import("../server/lib/betreiber-zweifaktor.mjs");
  CODES = await import("../server/lib/codes.mjs");
  FL = await import("../src/lib/fachlogik.js");
  BP = await import("../server/lib/modul-bereichsplan.mjs");
}, 120000);
afterEach(() => { stoer.konflikt = false; for (const k of ["CENTRIC_TEILSPEICHERUNG", "CENTRIC_TEILPUT_INKREMENTELL", "CENTRIC_LOHN_ZWEITE_FREIGABE"]) delete process.env[k]; });
afterAll(async () => {
  vi.useRealTimers();
  for (const k of Object.keys(process.env)) if (k.startsWith("CENTRIC_")) delete process.env[k];
  for (const o of [wurzel, zustand]) if (o) await rm(o, { recursive: true, force: true });
});

describe("N14 Module und Zugangscode: Matrix", () => {
  it("CENTRIC_TEILPUT_INKREMENTELL fragt in daten.mjs nur der Teilweg (Grundlage der verkürzten Matrix)", () => {
    const daten = readFileSync(new URL("../server/funktionen/daten.mjs", import.meta.url), "utf8");
    expect(daten.split("\n").filter((z) => /teilputInkrementellAn\(|TEILPUT_INKREMENTELL\b.*process\.env|process\.env\.CENTRIC_TEILPUT/.test(z)).map((z) => z.trim()))
      .toEqual(["const cAn = teilweg && teilputInkrementellAn();"]);
  });
  for (const [modus, umgebung] of Object.entries(MODI)) {
    for (const weg of modus === "ohne Teilweg" ? AUCH_OHNE_TEILWEG : modus === "Teilweg inkrementell" ? TEILWEGE : Object.keys(WEGE)) {
      it(`${modus}: ${weg}`, async () => {
        Object.assign(process.env, umgebung);
        const ist = {};
        for (const art of ["sitzung", "code"]) {
          for (const kuerzel of Object.keys(ROLLEN)) {
            const wo = `${weg} ${kuerzel} ${art}`;
            const n = await lauf(weg, kuerzel, art, false);
            expect(n.status, `${wo}: ${JSON.stringify(n.d).slice(0, 300)}`).toBeLessThan(500);
            if (n.status >= 400) expect(n.unveraendert, `${wo}: Abweisung ${n.status} schreibt`).toBe(true);
            const zelle = n.geaendert ? `${n.status} ${n.geaendert}` : n.status;
            if (art === "sitzung") ist[kuerzel] = zelle; else expect(zelle, `${wo}: Zugangscode wie Sitzung (${JSON.stringify(n.d).slice(0, 200)})`).toBe(ist[kuerzel]);
            if (n.status === 200 && !n.unveraendert) {
              const k = await lauf(weg, kuerzel, art, true);
              expect(k.versuche, `${wo}: Konflikt eingeschleust`).toBeGreaterThan(0);
              const soll503 = modus === "Teilweg inkrementell" && weg === "teilweg-zelle";   // benannte Ausnahme, s. Kopf
              expect([k.status, k.code, k.unveraendert], `${wo}: ${JSON.stringify(k.d).slice(0, 300)}`)
                .toEqual(soll503 ? [503, "TEILWEG_ABLAGE", true] : [409, k.code, true]);
            }
          }
        }
        const soll = modus === "ohne Teilweg" && TEILWEG_AUS[weg] !== undefined ? Object.fromEntries(SPALTEN.map((s) => [s, TEILWEG_AUS[weg]])) : null;
        for (const [i, s] of SPALTEN.entries()) expect(ist[s], `${weg} ${s}`).toBe(soll ? soll[s] : ERWARTET[weg][i]);
        for (const s of ["LT", "PL", "KD", "BT"]) {
          expect(ist[`${s}-`], `${weg} ${s} ohne Faktor`).toBe(soll ? soll[s] : OHNE_FAKTOR[weg]?.[s] ?? ERWARTET[weg][SPALTEN.indexOf(s)]);
        }
      }, LIMIT);
    }
  }
});

/* Echter Konflikt (nicht eingeschleust) an jedem Datenfeld der zwölf Branchenmodule: Die Person hat ihre Sicht gelesen,
   danach ändert jemand anderes dasselbe Feld. Teilweg und Voll-PUT: 409 (Schreibrolle) bzw. 403, nichts geändert; die
   409-Antwort trägt nur, was die Person auch beim Lesen sieht. */
describe("N14 Module: echter Konflikt je Datenfeld", () => {
  const anders = (wer) => ({ "n14|2026-11-05": { id: wer } });
  for (const [modus, umgebung] of Object.entries(MODI)) {
    it(modus, async () => {
      Object.assign(process.env, umgebung);
      const { BRANCHENMODULE } = await import("../server/lib/branchenmodule.mjs");
      const felder = BRANCHENMODULE.flatMap((x) => x.datenfelder);
      expect(BRANCHENMODULE).toHaveLength(16);
      const ist = {};
      for (const art of ["sitzung", "code"]) for (const kuerzel of ["LT", "PL", "SV", "MA", "BR", "KD", "BT"]) for (const feld of felder) {
        const wo = `${modus} ${feld} ${kuerzel} ${art}`;
        await frisch();
        const r = { raum: `n14f-${raumNr += 1}` };
        await schreibe(r.raum, betrieb());
        const z = await zugang(r.raum, kuerzel, art);
        const g = await hole(z.token);
        tick();
        const m = await gespeichert(r.raum);
        await schreibe(r.raum, { ...m, [feld]: anders("fremd") });
        const vorher = await platte(r.raum);
        const jetzt = (await hole(z.token)).bestand.mandanten[0];
        const status = [];
        if (umgebung.CENTRIC_TEILSPEICHERUNG) {
          const t = await api("bestand/teile", z.token, { format: 1, epoche: g.teile?.epoche || "x",
            kern: { [feld]: { basis: g.teile?.versionen?.[`kern:${feld}`] || "0".repeat(32), wert: anders("eigen") } } });
          status.push(t.status);
          if (t.status === 409) expect([t.d.code, t.d.konflikt.kern.length], wo).toEqual(["TEILE_KONFLIKT", 1]);
          if (t.status === 409 && !(feld in jetzt)) expect(JSON.stringify(t.d.konflikt), wo).not.toContain("fremd");
        }
        g.bestand.mandanten[0][feld] = anders("eigen");
        const v = await api("bestand", z.token, { bestand: g.bestand, etag: g.etag }, "PUT");
        status.push(v.status);
        if (v.status === 409 && v.d.bestand) expect(v.d.bestand.mandanten[0][feld], wo).toEqual(jetzt[feld]);
        expect((await gespeichert(r.raum))[feld], `${wo}: fremde Änderung bleibt (${status})`).toEqual(anders("fremd"));
        if (status.every((x) => x >= 400)) expect(await platte(r.raum), `${wo}: ${status}`).toBe(vorher);
        (ist[kuerzel] ||= new Set()).add(status.join("/"));
      }
      const kurz = Object.fromEntries(Object.entries(ist).map(([k, v]) => [k, [...v].sort().join(" ")]));
      expect(kurz).toEqual(FELDKONFLIKT[modus === "ohne Teilweg" ? modus : "Teilweg"]);
    }, LIMIT);
  }
});
const FELDKONFLIKT = {
  "ohne Teilweg": {"LT": "403", "PL": "403", "SV": "403", "MA": "200", "BR": "403", "KD": "403", "BT": "200"},
  "Teilweg": {"LT": "409/403", "PL": "409/403", "SV": "403/403 409/403", "MA": "200/200 409/200", "BR": "403/403", "KD": "409/403", "BT": "403/200"},
};

/* Voll-PUT mit zulässigen Werten an einem Moduldatenfeld (Postenplan): zwei ändern denselben Schlüssel → 409, der erste bleibt. */
describe("N14 Module: echter Voll-PUT-Konflikt am Postenplan", () => {
  for (const [modus, umgebung] of Object.entries(MODI)) {
    it(modus, async () => {
      Object.assign(process.env, umgebung);
      const K1 = "a1|2026-11-20";
      for (const art of ["sitzung", "code"]) for (const kuerzel of ["LT", "PL", "KD"]) {
        await frisch();
        const r = { raum: `n14p-${raumNr += 1}` }, m = betrieb();
        m.einstellungen.branchenmodule.posten = { ...AN, mitbestimmung: MITBEST };
        await schreibe(r.raum, m);
        const z = await zugang(r.raum, kuerzel, art), erste = await leitung(r, "l2");
        const g = await hole(z.token), h = await hole(erste);
        tick();
        h.bestand.mandanten[0].postenPlan[K1] = "po1";
        await ok(api("bestand", erste, { bestand: h.bestand, etag: h.etag }, "PUT"));
        const vorher = await platte(r.raum);
        g.bestand.mandanten[0].postenPlan[K1] = "po2";
        const a = await api("bestand", z.token, { bestand: g.bestand, etag: g.etag }, "PUT");
        expect([a.status, await platte(r.raum) === vorher], `${modus} ${kuerzel} ${art}: ${JSON.stringify(a.d).slice(0, 300)}`).toEqual([409, true]);
      }
    }, LIMIT);
  }
});

/* ------------------------------------------------------------ Fachliche 409 und der Betreiberweg zum Klärungsfall */
describe("N14 Module: fachliche 409-Konflikte schreiben nichts", () => {
  const raumNeu = async (aendern = (m) => m) => { await frisch();
    const r = { raum: `n14d-${raumNr += 1}` }; await schreibe(r.raum, aendern(betrieb())); return r; };
  const ohneL2 = (m) => ({ ...m, personen: m.personen.filter((p) => p.id !== "l2") });
  const abgewiesen = async (r, f, code) => {
    const vorher = await platte(r.raum), a = await f();
    expect([a.status, a.d.code ?? null], JSON.stringify(a.d).slice(0, 300)).toEqual([409, code]);
    expect(await platte(r.raum)).toBe(vorher);
  };
  /* Jeder Weg einmal erfolgreich, dieselbe Anfrage noch einmal: 409. */
  for (const [weg, code] of [["lohnarten", null], ["zuschlagsbasis", null], ["zuschlagsregeln", null], ["modul-berichtigung", "BERICHTIGUNG_UNVERAENDERT"],
    ["bereichsprotokoll-antrag", "archiv-antrag-offen"], ["bereichsprotokoll-zurueckziehen", "archiv-antrag-fehlt"], ["lohnfreigabe-erteilen", "EINZELRECHT_SCHON"],
    ["lohnfreigabe-entziehen", "EINZELRECHT_FEHLT"], ["lohnfreigabe-standard", "STANDARD_SCHON_EINGEFUEHRT"],
    ["monat-abschliessen", null], ["monat-wiederoeffnen", null], ["lohnexport", "LOHNEXPORT_BEREITS_BESTAETIGT"], ["klaerung-oeffnen", null], ["klaerung-schliessen", null],
    ["korrektur-verwerfen", null], ["datenrettungsauftrag", "DATENRETTUNG_AUFTRAG_SCHON"]]) {
    it(`Wiederholung: ${weg}`, async () => {
      const r = await raumNeu(), anfrage = await WEGE[weg](r);
      const kuerzel = /betreiber|standard/.test(weg) ? "BT" : "LT";
      const z = await zugang(r.raum, kuerzel, "code");
      const erst = await anfrage(z);
      expect(erst.status, JSON.stringify(erst.d).slice(0, 300)).toBe(200);
      tick();
      await abgewiesen(r, () => anfrage(z), code);
    }, LIMIT);
  }
  it("Einzelrecht für eine ungeeignete Person, Modulberichtigung am eingeschalteten Modul, Klärungsbericht ohne Frist", async () => {
    const r = await raumNeu(), z = await zugang(r.raum, "LT", "code");
    const ungeeignet = () => api("lohnfreigabe-recht", z.token, { personId: "a1", erteilen: true });
    await ungeeignet();   // erste Anfrage darf fehlende Personenstempel nachtragen (Altbestand, lohnfreigabe-person.mjs)
    await abgewiesen(r, ungeeignet, "EINZELRECHT_ZIEL");
    const an = await raumNeu((m) => { m.einstellungen.branchenmodule.posten = { ...AN, mitbestimmung: MITBEST }; return m; });
    const za = await zugang(an.raum, "LT", "code");
    await abgewiesen(an, () => api("modul-berichtigung", za.token, { mandantId: "m1", modul: "posten", feld: "postenPlan", schluessel: "a1|2026-11-05", wert: "po2",
      grund: "art16", aktenzeichen: "DS-2026-7", zweifaktor: za.code() }), "BERICHTIGUNG_MODUL_NICHT_AUS");
    process.env.CENTRIC_KORREKTUR_KLAERUNGSFRIST = "aus";
    try { await abgewiesen(an, () => api(`klaerungsbericht?monat=${M}`, za.token, null, "GET"), "KLAERUNGSFRIST_AUS"); }
    finally { process.env.CENTRIC_KORREKTUR_KLAERUNGSFRIST = "true"; }
  }, LIMIT);

  /* Betreiberfreigabe zum Klärungsfall (nur wenn niemand im Betrieb entscheiden darf): Schreibweg, Konflikt, Wiederholung. */
  for (const frist of [false, true]) {
    it(`korrektur-betreiberfreigabe${frist ? " (Notweg mit Klärungsfrist)" : ""}: 200, verlorenes Schreiben 409`, async () => {
      if (!frist) process.env.CENTRIC_KORREKTUR_KLAERUNGSFRIST = "aus";
      try {
        for (const art of ["sitzung", "code"]) {
          const r = await raumNeu();
          const voll = await gespeichert(r.raum);
          const allein = voll.personen.filter((p) => !["l1", "p1"].includes(p.id));
          await schreibe(r.raum, { ...voll, personen: allein });
          const a = await ok(api("korrektur-antrag", await leitung(r, "l2"), { datum: "2026-11-02", start: "06:00", ende: "15:00", pause: 30, grund: "eigene Sache" }));
          if (frist) {
            const n = await gespeichert(r.raum);
            await schreibe(r.raum, { ...n, personen: voll.personen });
            await ok(api("korrektur-datenrettungsauftrag", await leitung(r), { art: "antrag", personId: "l2", datum: "2026-11-02", antragId: a.antrag.id,
              grund: "Datenrettung nach Geräteausfall (synthetisch)" }));
            await schreibe(r.raum, { ...(await gespeichert(r.raum)), personen: allein });
          }
          const z = await zugang(r.raum, "BT", art), vorher = await platte(r.raum);
          const rumpf = () => ({ mandantId: "m1", personId: "l2", datum: "2026-11-02", antragId: a.antrag.id,
            grund: "Betreiberfreigabe nach Rücksprache mit dem Betrieb (synthetisch)", ...(frist ? { notweg: "datenrettung" } : {}), zweifaktor: z.code() });
          stoer.konflikt = true; stoer.versuche = 0;
          const k = await api("korrektur-betreiberfreigabe", z.token, rumpf());
          stoer.konflikt = false;
          expect([k.status, stoer.versuche > 0, await platte(r.raum) === vorher], JSON.stringify(k.d).slice(0, 300)).toEqual([409, true, true]);
          await ok(api("korrektur-betreiberfreigabe", z.token, rumpf()));
        }
      } finally { process.env.CENTRIC_KORREKTUR_KLAERUNGSFRIST = "true"; }
    }, LIMIT);
  }

  /* Entzug, Ablehnung und Rücknahme stehen zuerst im Widerrufbuch: nach verlorenem Schreiben muss die Wiederholung gehen. */
  for (const weg of ["lohnfreigabe-entziehen", "lohnfreigabe-betreiber-ablehnen"]) {
    it(`Wiederholung nach verlorenem Schreiben: ${weg}`, async () => {
      const r = await raumNeu(), anfrage = await WEGE[weg](r), z = await zugang(r.raum, /betreiber/.test(weg) ? "BT" : "LT", "code");
      stoer.konflikt = true;
      expect((await anfrage(z)).status).toBe(409);
      stoer.konflikt = false;
      tick();
      const a = await anfrage(z);
      expect(a.status, JSON.stringify(a.d)).toBe(200);
    }, LIMIT);
  }
  it("Wiederholung nach verlorenem Schreiben: Wiederherstellung des Lohn-Standards (Quittung) und Ablehnung von Einführen/Zurücknehmen", async () => {
    const { quittungAusstellen } = await import("../server/lib/lohn-standard.mjs");
    const r = await raumNeu(ohneL2), z = await zugang(r.raum, "BT", "code");
    await abgewiesen(r, () => api("lohnfreigabe-standard", z.token, { mandantId: "m1", ab: "2027-03", zweifaktor: z.code() }), "STANDARD_KUNDENWEG");
    await abgewiesen(r, () => api("lohnfreigabe-standard", z.token, { mandantId: "m1", zuruecknehmen: true, zweifaktor: z.code() }), "STANDARD_KUNDENWEG");
    const q = quittungAusstellen({ mandantId: "m1", raum: r.raum, ab: "2027-03", eingefuehrtAm: new Date().toISOString() });
    const wh = () => api("lohnfreigabe-standard", z.token, { mandantId: "m1", wiederherstellen: q, bestaetigt: true, zweifaktor: z.code() });
    stoer.konflikt = true;
    expect((await wh()).status).toBe(409);
    stoer.konflikt = false;
    await ok(wh());
    await abgewiesen(r, wh, "STANDARD_SCHON_EINGEFUEHRT");
  }, LIMIT);
});
