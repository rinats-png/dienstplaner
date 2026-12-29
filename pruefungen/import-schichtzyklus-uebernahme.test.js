/* ==========================================================================
   A2 — Import der Art `schichtzyklus`: Prüfzeitraum, arbeitszeitrechtliche Prüfung im Faden, Plan, Übernahme

   Geprüft wird über den echten Endpunkt (server/funktionen/import.mjs) mit eingeschaltetem Serverschalter:
   - Ablauf Upload → Analyse → Vorschau mit `von`/`bis` (Prüfung im Faden) → Übernahme → Bestand (Modelle, Zuordnungen,
     Stempel vom Server), Wiederholschutz, Wiederverwendung eines gleichen Modells;
   - Wahlen: Modell und Zeile mit Befund nur ausdrücklich; unzulässige Wahl 422; Rückwirkung → klären bzw. 422;
   - fail closed: ungültiger Zeitraum, zu großer Prüfumfang, Zeitlimit/Absturz/Belegung des Fadens, veraltete Vorschau
     (Bestand geändert), fremder Vorgang (anderer Raum, andere Person), Rollen ohne Recht, Bestand jeweils byte-gleich;
   - Datenschutz: keine Modellnamen, Personalnummern, Namen in Antworten und im Protokoll;
   - Mutationen: nurGeplantSchicht erkennt fremde Änderungen; schichtPlanen weist Namenskonflikt und zu viele Modelle ab;
   - Faden gleich direkter Rechnung (Differenz); Umgebung des Fadens deckt die Importkette ab (Drift).

   Nur synthetische Daten („Testperson“, example.invalid). Aufruf:
     TZ=UTC npx vitest run pruefungen/import-schichtzyklus-uebernahme.test.js --maxWorkers=1
   ========================================================================== */
import { describe, it, expect, beforeAll, afterAll, afterEach } from "vitest";
import { mkdtemp, rm } from "node:fs/promises";
import { readFileSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { mappe } from "./import-parser-hilfen.mjs";

const WURZEL_REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const WIRT = "127.0.0.1:3000";
let wurzel, laden, imp, B, V, F, U, W, sitzungAnlegen, heute, plus;
let raumNr = 0, nr = 0;

const kopf = (token, extra = {}) => {
  nr += 1;
  return { host: WIRT, origin: `http://${WIRT}`, "x-forwarded-for": `10.62.${Math.floor(nr / 250) % 250}.${nr % 250}`,
    ...(token ? { authorization: `Bearer ${token}` } : {}), ...extra };
};
async function hochladen(token, datei, art = "schichtzyklus") {
  const a = await imp(new Request(`http://${WIRT}/api/import/upload?art=${art}`, { method: "POST",
    headers: kopf(token, { "content-type": "application/octet-stream", "x-dateiname": encodeURIComponent("modelle.xlsx") }), body: datei }), {});
  let d = {}; try { d = await a.json(); } catch { /* leer */ }
  return { status: a.status, ...d };
}
async function schritt(token, weg, rumpf) {
  const a = await imp(new Request(`http://${WIRT}/api/import/${weg}`, { method: "POST",
    headers: kopf(token, { "content-type": "application/json" }), body: JSON.stringify(rumpf) }), {});
  let d = {}; try { d = await a.json(); } catch { /* leer */ }
  return { status: a.status, ...d };
}

const dienstart = (id, kurz, start, ende) => ({ id, kurz, name: `Dienst ${kurz}`, start, ende, pause: 30 });
const person = (id, rolle, einheit, mehr = {}) => ({ id, vorname: `V${id}`, nachname: `N${id}`, rolle, bereich: einheit, status: "aktiv",
  email: "", funktion: "Fachkraft", eintritt: "2020-01-01", wochenstunden: 38.5, urlaubsanspruch: 30, qualifikationen: [],
  zugehoerigkeit: [{ ab: "2020-01-01", einheitId: einheit }], ...mehr });
const betrieb = (id, personen, mehr = {}) => ({ id, name: `Haus ${id}`, status: "aktiv",
  einheiten: [{ id: `${id}-e1`, name: "Wohnbereich 1", versatz: 0 }], standorte: [], zyklus: { wochen: 1, tage: ["-", "-", "-", "-", "-", "-", "-"] },
  dienstarten: [dienstart("F", "F", "06:00", "14:00"), dienstart("S", "S", "14:00", "22:00"), dienstart("N", "N", "22:00", "06:00")],
  qualifikationen: [], einstellungen: { ruhezeit: 11, maxFolge: 6, maxNachtFolge: 4 }, personen,
  abweichungen: {}, abwesenheiten: [], erfassung: {}, einstempeln: {}, anfragen: [], nachrichten: [], bestaetigungen: [], ...mehr });

async function neuerRaum(mehr = {}) {
  const raum = `a2s-${++raumNr}`;
  const m1 = betrieb("m1", [person("l1", "leitung", "ALLE"), person("p1", "planer", "ALLE"), person("s1", "subplaner", "m1-e1"),
    person("a1", "mitarbeiter", "m1-e1"), person("br1", "betriebsrat", "ALLE"),
    person("x1", "mitarbeiter", "m1-e1", { vorname: "Testperson", nachname: "Eins", personalnummer: "PN-1001-Q", email: "eins@example.invalid" }),
    person("x2", "mitarbeiter", "m1-e1", { vorname: "Testperson", nachname: "Zwei", personalnummer: "PN-1002-Q" })], mehr);
  await B.bestandSchreiben(laden(), raum, { version: 9, mandanten: [m1] }, { durch: "Prüfung" });
  const t = {};
  const anlegen = async (k, rolle, p, einheit = null) => {
    t[k] = (await sitzungAnlegen({ bestand: raum, name: `Test ${k}`, rolle, person: p, betrieb: 0, mandantId: "m1", einheit }, 2 * 3600 * 1000)).token;
  };
  await anlegen("LT", "leitung", "l1");
  await anlegen("PL", "planer", "p1");
  await anlegen("SV", "subplaner", "s1", "m1-e1");
  await anlegen("MA", "mitarbeiter", "a1");
  await anlegen("BR", "betriebsrat", "br1");
  return { raum, t };
}
const roh = async (raum) => { const r = await B.bestandLesen(laden(), raum); return { stand: r.stand, json: JSON.stringify(r.bestand), bestand: r.bestand }; };
const betriebVon = async (raum) => (await roh(raum)).bestand.mandanten[0];
/** Der nächste Montag ab d (Wochenmodell: Wochenende frei, keine Sonntagsarbeit). */
const montag = (d) => { let x = d; while (new Date(`${x}T00:00:00Z`).getUTCDay() !== 1) x = plus(x, 1); return x; };
/** Ein Montag im Juni des Folgejahres (+ n Tage): sicher in der Zukunft, und bis dahin sind genug Sonntage frei (Jahresbilanz
    „freie Sonntage“, § 11 ArbZG: vor Mitte April meldet die Planprüfung sonst immer „knapp“). */
const juni = (n) => montag(plus(`${Number(heute.slice(0, 4)) + 1}-06-01`, n));
/** Sonntag, an dem die Jahresbilanz „freie Sonntage“ (§ 11 ArbZG) noch knapp ist: vor dem 15. Sonntag des Jahres (mit einem Sonntag Abstand). */
const knapperSonntag = (d) => new Date(`${d}T00:00:00Z`).getUTCDay() === 0
  && Math.floor((Date.parse(`${d}T00:00:00Z`) - Date.parse(`${d.slice(0, 4)}-01-01T00:00:00Z`)) / 86400000 / 7) + 1 < 16;
/** Ende eines Prüfzeitraums ab `von` ohne Befund für das Wochenmodell, unabhängig vom Datum des Laufs: Die Planprüfung hängt die
    Jahresbilanz an den letzten Sonntag des Zeitraums; liegt er vor Mitte April, meldet sie „knapp“ (Befund ⇒ Vorgabe „klären“ schon
    ohne Rückwirkung, die Rückwirkungsprüfung der Zeile entfiele). Also endet der Zeitraum vor dem ersten knappen Sonntag; ist `von`
    selbst einer, reicht er bis zum ersten nicht mehr knappen Sonntag. */
const befundfreiBis = (von) => {
  if (knapperSonntag(von)) { let d = plus(von, 7); while (knapperSonntag(d)) d = plus(d, 7); return d; }
  for (let d = plus(von, 1); d <= plus(von, 27); d = plus(d, 1)) if (knapperSonntag(d)) return plus(d, -1);
  return plus(von, 27);
};
/** Versatz, mit dem das Wochenmodell (Tag 1 = Montag) an einem beliebigen Wochentag `d` beginnt: Wochenende bleibt frei. */
const versatzMontag = (d) => (new Date(`${d}T00:00:00Z`).getUTCDay() + 6) % 7;

/* Woche: fünf Frühdienste, Wochenende frei (ohne Befund, Beginn montags). Nacht: sechs Nächte in Folge (Befund Nachtfolge > 4). */
const MODELLE = () => [["Modell", "Tag", "Dienst"], ...[1, 2, 3, 4, 5].map((d) => ["Woche", d, "F"]), ["Woche", 6, "-"], ["Woche", 7, "-"],
  ...[1, 2, 3, 4, 5, 6].map((d) => ["Nacht", d, "N"]), ["Nacht", 7, "-"]];
const DATEI = (beginn, extra = []) => mappe({ Modelle: MODELLE(), Zuordnungen: [["Personalnummer", "Modell", "Beginn", "Versatz"],
  ["PN-1001-Q", "Woche", beginn, 0], ["PN-1002-Q", "Nacht", beginn, 0], ["PN-9999-Q", "Woche", beginn, 0], ...extra] });
const GEHEIM = ["PN-1001-Q", "PN-1002-Q", "PN-9999-Q", "Testperson", "example.invalid", "Woche", "Nacht", "Eins"];
const ohneGeheimes = (x, wo) => { const s = JSON.stringify(x); for (const g of GEHEIM) expect(s, `${wo}: ${g}`).not.toContain(g); };

async function bisVorschau(token, beginn, rumpf = {}) {
  const up = await hochladen(token, DATEI(beginn));
  expect(up.status).toBe(201);
  const an = await schritt(token, "analyse", { vorgang: up.vorgang });
  expect(an.status).toBe(200);
  const vs = await schritt(token, "vorschau", { vorgang: up.vorgang, von: beginn, bis: plus(beginn, 27), ...rumpf });
  return { up, an, vs };
}

/** Alle Protokollzeilen (Dateiablage) unter der Testwurzel. */
async function protokollZeilen() {
  const { getStore } = await import("../server/lib/ablage.mjs");
  const spur = getStore({ name: "centric-spur" });
  const aus = [];
  const { blobs } = await spur.list();
  for (const b of blobs) { const j = await spur.get(b.key, { type: "json" }).catch(() => null); if (j && j.ausgang && j.art) aus.push(j); }
  return aus;
}

beforeAll(async () => {
  wurzel = await mkdtemp(path.join(tmpdir(), "centric-a2s-"));
  process.env.CENTRIC_IMPORT_AKTIV = "true";
  process.env.CENTRIC_DATEN = wurzel;
  process.env.CENTRIC_ABLAGE = "dateien";
  process.env.CENTRIC_PFEFFER = "pfeffer-nur-zum-pruefen-0123456789";
  const { getStore } = await import("../server/lib/ablage.mjs");
  laden = () => getStore({ name: "centric", consistency: "strong" });
  imp = (await import("../server/funktionen/import.mjs")).default;
  B = await import("../server/lib/bestand.mjs");
  V = await import("../server/lib/import/vorgaenge.mjs");
  F = await import("../server/lib/import/schichtpruefung-faden.mjs");
  U = await import("../server/lib/import/schichtuebernahme.mjs");
  W = await import("../server/lib/import/schichtpruefung-worker.mjs");
  ({ sitzungAnlegen } = await import("../server/lib/sitzungen.mjs"));
  heute = (await import("../server/lib/zeiterfassung.mjs")).heuteBerlin();
  plus = (await import("../server/lib/schichtzuordnung.mjs")).plusTage;
});
afterAll(async () => { delete process.env.CENTRIC_IMPORT_AKTIV; if (wurzel) await rm(wurzel, { recursive: true, force: true }); });
/* Isolation (CI #690): nach einem Zeitlimit rechnet ein Faden noch, bis terminate() fertig ist; der nächste Test beginnt erst mit freiem Platz. */
afterEach(async () => { process.env.CENTRIC_IMPORT_AKTIV = "true"; V._zuruecksetzen(); F._pruefhaken.datei = null; F._pruefhaken.grenzen = null;
  for (let i = 0; i < 200 && F._laufend() > 0; i++) await new Promise((ok) => setTimeout(ok, 50));
  expect(F._laufend(), "Platz der Schichtprüfung nach dem Test frei").toBe(0); });

describe("A2 Übernahme: Ablauf", { timeout: 120000 }, () => {
  it("Vorschau mit Zeitraum prüft im Faden, Vorgaben richtig, Übernahme schreibt genau Modell und Zuordnungen", async () => {
    const { raum, t } = await neuerRaum();
    const beginn = juni(0);
    const { up, vs } = await bisVorschau(t.LT, beginn);
    expect(vs, JSON.stringify(vs).slice(0, 400)).toMatchObject({ status: 200, art: "schichtzyklus", nurVorschau: false, bereit: true });
    expect(typeof vs.bestaetigung).toBe("string");
    expect(vs.vorschau.zeitraum).toEqual({ von: beginn, bis: plus(beginn, 27) });
    const [zwei, nacht] = vs.vorschau.pruefung.modelle;
    expect(zwei).toMatchObject({ nr: 1, laenge: 7, vorhanden: false, vorgabe: "uebernehmen", befundeGesamt: 0 });
    expect(nacht.befundeGesamt).toBeGreaterThan(0);
    expect(nacht.befunde.map((b) => b.art)).toContain("nachtfolge");
    expect(nacht).toMatchObject({ vorgabe: "klaeren", erlaubt: ["uebernehmen", "ueberspringen", "klaeren"] });
    const z = Object.fromEntries(vs.vorschau.pruefung.zuordnungen.map((x) => [x.datensatz, x]));
    expect(z[1]).toMatchObject({ modellNr: 1, vorgabe: "uebernehmen" });
    expect(z[2].konflikte.map((k) => k.art)).toContain("modell-nicht-uebernommen");
    expect(z[2].vorgabe).toBe("klaeren");
    expect(z[3].konflikte.map((k) => k.art)).toContain("person-unbekannt");
    expect(vs.zaehler).toMatchObject({ modelleNeu: 1, zuordnungenNeu: 1, personen: 1 });
    ohneGeheimes(vs, "Vorschau");

    const vorher = await betriebVon(raum);
    const ue = await schritt(t.LT, "uebernahme", { vorgang: up.vorgang, bestaetigung: vs.bestaetigung });
    expect(ue, JSON.stringify(ue)).toMatchObject({ status: 200, ok: true, zaehler: { modelleNeu: 1, zuordnungenNeu: 1 } });
    ohneGeheimes(ue, "Übernahme");
    const m = await betriebVon(raum);
    expect(m.schichtmodelle).toHaveLength(1);
    expect(m.schichtmodelle[0]).toMatchObject({ name: "Woche", tage: ["F", "F", "F", "F", "F", "-", "-"], geaendertVon: "l1", version: 1 });
    expect(m.schichtmodelle[0].id).toMatch(/^imp-m[0-9a-f]{12}$/);
    const x1 = m.personen.find((p) => p.id === "x1");
    expect(x1.schichtmodellZuordnungen.map(({ id: _i, geaendertAm: _a, geaendertVon: _w, version: _v, ...r }) => r)).toEqual([
      { modellId: "betrieb", gueltigAb: null, gueltigBis: plus(beginn, -1) },
      { modellId: m.schichtmodelle[0].id, gueltigAb: beginn, gueltigBis: null, versatz: 0 }]);
    /* Nur Geplantes geändert: x2 und alle übrigen Felder unverändert. */
    expect(m.personen.find((p) => p.id === "x2")).toEqual(vorher.personen.find((p) => p.id === "x2"));
    const { schichtmodelle: _s, personen: _p, ...restNach } = m, { personen: _q, ...restVor } = vorher;
    expect(restNach).toEqual(restVor);
    /* Der Vorgang hält danach keine Inhalte mehr. */
    const r = V._roh(up.vorgang);
    expect([r.zeilen, r.zuordnungZeilen, r.pruefung, r.plan]).toEqual([null, null, null, null]);
    /* Protokoll: nur Kennungen und Zahlen. */
    const zeilen = await protokollZeilen();
    expect(zeilen.some((x) => x.art === "import" && x.ausgang === "erfolg" && /Schichtmodelle neu 1/.test(x.zusatz)), JSON.stringify(zeilen.slice(-5))).toBe(true);
    expect(zeilen.some((x) => x.art === "schreiben" && /^Schichtmodell imp-m[0-9a-f]+ angelegt$/.test(x.zusatz || ""))).toBe(true);
    for (const x of zeilen) ohneGeheimes(x, "Protokoll");
  });

  it("Planung darf; zweiter Import derselben Datei: Wiederholschutz; andere Datei mit gleichem Modell verwendet es wieder", async () => {
    const { raum, t } = await neuerRaum();
    const beginn = juni(7);
    const a = await bisVorschau(t.PL, beginn);
    expect((await schritt(t.PL, "uebernahme", { vorgang: a.up.vorgang, bestaetigung: a.vs.bestaetigung })).status).toBe(200);
    const nach1 = await roh(raum);
    const b = await bisVorschau(t.PL, beginn);
    expect(b.vs.vorschau.pruefung.modelle[0]).toMatchObject({ vorhanden: true, vorgabe: "uebernehmen" });
    expect(b.vs.zaehler).toMatchObject({ modelleNeu: 0, modelleVorhanden: 1 });
    const w = await schritt(t.PL, "uebernahme", { vorgang: b.up.vorgang, bestaetigung: b.vs.bestaetigung });
    expect(w).toMatchObject({ status: 409, code: "DATEI_BEREITS_UEBERNOMMEN" });
    expect(await roh(raum)).toEqual(nach1);
    /* Andere Datei (zusätzliche Zeile für x2 mit Woche): Modell wiederverwendet, kein Duplikat. */
    const up = await hochladen(t.PL, mappe({ Modelle: MODELLE(), Zuordnungen: [["Personalnummer", "Modell", "Beginn", "Versatz"], ["PN-1002-Q", "Woche", beginn, 0]] }));
    await schritt(t.PL, "analyse", { vorgang: up.vorgang });
    const vs = await schritt(t.PL, "vorschau", { vorgang: up.vorgang, von: beginn, bis: plus(beginn, 27) });
    expect(vs.zaehler).toMatchObject({ modelleNeu: 0, modelleVorhanden: 1, zuordnungenNeu: 1 });
    expect((await schritt(t.PL, "uebernahme", { vorgang: up.vorgang, bestaetigung: vs.bestaetigung })).status).toBe(200);
    const m = await betriebVon(raum);
    expect(m.schichtmodelle).toHaveLength(1);
    expect(m.personen.find((p) => p.id === "x2").schichtmodellZuordnungen[1]).toMatchObject({ modellId: m.schichtmodelle[0].id, versatz: 0 });
  });

  it("Modell und Zeile mit Befund nur ausdrücklich; unzulässige Wahl 422", async () => {
    const { raum, t } = await neuerRaum();
    const beginn = juni(14);
    const { up, vs } = await bisVorschau(t.LT, beginn);
    const vorher = await roh(raum);
    /* Zeile 2 (Nacht) auf übernehmen, solange das Modell „klären“ ist: nicht erlaubt. */
    const falsch = await schritt(t.LT, "vorschau", { vorgang: up.vorgang, von: beginn, bis: plus(beginn, 27), entscheidungen: { 2: "uebernehmen" } });
    expect(falsch).toMatchObject({ status: 422, code: "ENTSCHEIDUNG_UNZULAESSIG", datensaetze: [2] });
    expect((await schritt(t.LT, "vorschau", { vorgang: up.vorgang, von: beginn, bis: plus(beginn, 27), entscheidungen: { 3: "uebernehmen" } })).code)
      .toBe("ENTSCHEIDUNG_UNZULAESSIG");
    /* Nach einer abgelehnten Wahl gilt keine frühere Bestätigung mehr. */
    expect((await schritt(t.LT, "uebernahme", { vorgang: up.vorgang, bestaetigung: vs.bestaetigung })).code).toBe("VORSCHAU_FEHLT");
    const mit = await schritt(t.LT, "vorschau", { vorgang: up.vorgang, von: beginn, bis: plus(beginn, 27), modelle: { 2: "uebernehmen" } });
    const z2 = mit.vorschau.pruefung.zuordnungen.find((x) => x.datensatz === 2);
    expect(z2.befundeGesamt).toBeGreaterThan(0);
    expect(z2).toMatchObject({ vorgabe: "klaeren", erlaubt: ["uebernehmen", "ueberspringen", "klaeren"] });
    expect(mit.zaehler).toMatchObject({ modelleNeu: 2, zuordnungenNeu: 1 });
    const beide = await schritt(t.LT, "vorschau", { vorgang: up.vorgang, von: beginn, bis: plus(beginn, 27), modelle: { 2: "uebernehmen" }, entscheidungen: { 2: "uebernehmen" } });
    expect(beide.zaehler).toMatchObject({ modelleNeu: 2, zuordnungenNeu: 2, personen: 2 });
    expect(await roh(raum)).toEqual(vorher);
    /* Die Bestätigung der vorigen Vorschau gilt nicht mehr. */
    expect((await schritt(t.LT, "uebernahme", { vorgang: up.vorgang, bestaetigung: mit.bestaetigung })).code).toBe("VORSCHAU_VERALTET");
    expect((await schritt(t.LT, "uebernahme", { vorgang: up.vorgang, bestaetigung: beide.bestaetigung })).status).toBe(200);
    expect((await betriebVon(raum)).schichtmodelle.map((x) => x.name)).toEqual(["Woche", "Nacht"]);
  });
});

describe("A2 Übernahme: fail closed", { timeout: 120000 }, () => {
  /* W189 (F31, Opus-Korrektur): Die Übernahme lief an archivFehler vorbei — ein importiertes Modell konnte eine archivierte
     Dienstart aufnehmen. Jetzt dieselbe Prüfung wie PUT /api/bestand: 409 DIENSTART_ARCHIVIERT, nichts geschrieben. */
  it("W189: Modell mit archivierter Dienstart — Übernahme 409 DIENSTART_ARCHIVIERT, nichts geschrieben", async () => {
    const { raum, t } = await neuerRaum({ dienstarten: [{ ...dienstart("F", "F", "06:00", "14:00"), archiviert: true },
      dienstart("S", "S", "14:00", "22:00"), dienstart("N", "N", "22:00", "06:00")] });
    const vorher = await roh(raum);
    const beginn = juni(0);
    const { up, vs } = await bisVorschau(t.LT, beginn);
    expect(vs.status, JSON.stringify(vs).slice(0, 300)).toBe(200);
    const ue = await schritt(t.LT, "uebernahme", { vorgang: up.vorgang, bestaetigung: vs.bestaetigung });
    expect(ue, JSON.stringify(ue)).toMatchObject({ status: 409, code: "DIENSTART_ARCHIVIERT" });
    ohneGeheimes(ue, "Übernahme archiviert");
    expect(await roh(raum)).toEqual(vorher);
  });

  it("Rückwirkung (Beginn heute): Vorgabe klären; ausdrücklich übernehmen 422; nichts geschrieben", async () => {
    /* Datumsunabhängig (W224): Zeile 1 beginnt heute, Wochenmodell per Versatz auf Montag, Prüfzeitraum ohne knappen Sonntag —
       ohne Rückwirkung wäre die Zeile befundfrei und „übernehmen“; Klären kommt allein aus der Rückwirkung. Das Modell wird
       ausdrücklich übernommen: Die Modellprüfung (14 Tage ab `von`) meldet vor Mitte April immer „freie Sonntage knapp“. */
    const { raum, t } = await neuerRaum();
    const vorher = await roh(raum);
    const bis = befundfreiBis(heute);
    const up = await hochladen(t.LT, mappe({ Modelle: MODELLE(), Zuordnungen: [["Personalnummer", "Modell", "Beginn", "Versatz"],
      ["PN-1001-Q", "Woche", heute, versatzMontag(heute)], ["PN-1002-Q", "Nacht", heute, 0], ["PN-9999-Q", "Woche", heute, 0]] }));
    expect(up.status).toBe(201);
    expect((await schritt(t.LT, "analyse", { vorgang: up.vorgang })).status).toBe(200);
    const vs = await schritt(t.LT, "vorschau", { vorgang: up.vorgang, von: heute, bis, modelle: { 1: "uebernehmen" } });
    expect(vs.status, JSON.stringify(vs).slice(0, 400)).toBe(200);
    expect(vs.vorschau.pruefung.modelle[0]).toMatchObject({ nr: 1, konflikte: [], wahl: "uebernehmen" });
    const z1 = vs.vorschau.pruefung.zuordnungen.find((x) => x.datensatz === 1);
    expect(z1.befundeGesamt, `Voraussetzung: befundfrei (${heute}…${bis}) ${JSON.stringify(z1.befunde)}`).toBe(0);
    expect(z1.konflikte.map((k) => k.art)).toEqual(["rueckwirkend"]);
    expect(z1).toMatchObject({ vorgabe: "klaeren", erlaubt: ["ueberspringen", "klaeren"] });
    const r = await schritt(t.LT, "vorschau", { vorgang: up.vorgang, von: heute, bis, modelle: { 1: "uebernehmen" }, entscheidungen: { 1: "uebernehmen" } });
    expect(r).toMatchObject({ status: 422, code: "ZUORDNUNG_UNZULAESSIG", grund: "RUECKWIRKEND", datensaetze: [1] });
    expect(await roh(raum)).toEqual(vorher);
  });

  it("Zeitraum ungültig, Beginn außerhalb, Prüfumfang zu groß, fehlende Vorschau, falsche Bestätigung", async () => {
    const { raum, t } = await neuerRaum();
    const vorher = await roh(raum);
    const beginn = juni(0);
    const up = await hochladen(t.LT, DATEI(beginn));
    await schritt(t.LT, "analyse", { vorgang: up.vorgang });
    for (const [von, bis] of [[beginn, undefined], ["2026-13-01", beginn], [plus(beginn, 1), beginn], [1, 2], [beginn, "morgen"]])
      expect((await schritt(t.LT, "vorschau", { vorgang: up.vorgang, von, bis })).code, `${von}…${bis}`).toBe("ZEITRAUM_UNGUELTIG");
    /* Beginn außerhalb des Zeitraums: ungeprüft → klären. */
    const aus = await schritt(t.LT, "vorschau", { vorgang: up.vorgang, von: plus(beginn, 1), bis: plus(beginn, 20) });
    expect(aus.vorschau.pruefung.zuordnungen[0].konflikte.map((k) => k.art)).toContain("ausserhalb-pruefzeitraum");
    expect(aus.zaehler.zuordnungenNeu).toBe(0);
    /* Prüfumfang: 2 Personen × 30.000 Tage > 20.000 Personentage. */
    const gross = await schritt(t.LT, "vorschau", { vorgang: up.vorgang, von: beginn, bis: plus(beginn, 30000) });
    expect(gross).toMatchObject({ status: 422, code: "PRUEFUMFANG_ZU_GROSS", grenze: "pruefTage", hoechstens: 20000 });
    expect((await schritt(t.LT, "uebernahme", { vorgang: up.vorgang, bestaetigung: "x" })).code).toBe("VORSCHAU_FEHLT");
    const vs = await schritt(t.LT, "vorschau", { vorgang: up.vorgang, von: beginn, bis: plus(beginn, 27) });
    for (const b of [undefined, "", 7]) expect((await schritt(t.LT, "uebernahme", { vorgang: up.vorgang, bestaetigung: b })).code).toBe("BESTAETIGUNG_UNGUELTIG");
    expect((await schritt(t.LT, "uebernahme", { vorgang: up.vorgang, bestaetigung: "0".repeat(64) })).code).toBe("VORSCHAU_VERALTET");
    expect(typeof vs.bestaetigung).toBe("string");
    expect(await roh(raum)).toEqual(vorher);
  });

  it("Bestand nach der Vorschau geändert: 409 VORSCHAU_VERALTET, nichts geschrieben; neue Vorschau rechnet neu", async () => {
    const { raum, t } = await neuerRaum();
    const beginn = juni(0);
    const { up, vs } = await bisVorschau(t.LT, beginn);
    const r0 = await roh(raum);
    const geaendert = structuredClone(r0.bestand);
    geaendert.mandanten[0].personen.find((p) => p.id === "x2").wochenstunden = 20;
    await B.bestandSchreiben(laden(), raum, geaendert, { erwarteterStand: r0.stand, durch: "Prüfung" });
    const zwischen = await roh(raum);
    const ue = await schritt(t.LT, "uebernahme", { vorgang: up.vorgang, bestaetigung: vs.bestaetigung });
    expect(ue).toMatchObject({ status: 409, code: "VORSCHAU_VERALTET" });
    expect(await roh(raum)).toEqual(zwischen);
    const neu = await schritt(t.LT, "vorschau", { vorgang: up.vorgang, von: beginn, bis: plus(beginn, 27) });
    expect(neu.bestaetigung).not.toBe(vs.bestaetigung);
    expect((await schritt(t.LT, "uebernahme", { vorgang: up.vorgang, bestaetigung: neu.bestaetigung })).status).toBe(200);
  });

  it("Rollen und Mandantentrennung: fremde Person, fremder Raum 404; SV/MA/BR 403; nichts geschrieben", async () => {
    const a = await neuerRaum(), b = await neuerRaum();
    const beginn = juni(0);
    const { up, vs } = await bisVorschau(a.t.LT, beginn);
    const vorA = await roh(a.raum), vorB = await roh(b.raum);
    for (const [token, wo] of [[a.t.PL, "andere Person"], [b.t.LT, "anderer Raum"]]) {
      for (const weg of ["analyse", "vorschau", "uebernahme"])
        expect((await schritt(token, weg, { vorgang: up.vorgang, von: beginn, bis: plus(beginn, 27), bestaetigung: vs.bestaetigung })).status, `${wo} ${weg}`).toBe(404);
    }
    for (const k of ["SV", "MA", "BR"])
      expect((await schritt(a.t[k], "uebernahme", { vorgang: up.vorgang, bestaetigung: vs.bestaetigung })).status, k).toBe(403);
    expect(await roh(a.raum)).toEqual(vorA);
    expect(await roh(b.raum)).toEqual(vorB);
    expect((await schritt(a.t.LT, "uebernahme", { vorgang: up.vorgang, bestaetigung: vs.bestaetigung })).status).toBe(200);
    expect(await roh(b.raum)).toEqual(vorB);
  });

  it("Serverschalter aus: auch die Vorschau mit Zeitraum und die Übernahme 404", async () => {
    const { raum, t } = await neuerRaum();
    const beginn = juni(0);
    const { up, vs } = await bisVorschau(t.LT, beginn);
    const vorher = await roh(raum);
    delete process.env.CENTRIC_IMPORT_AKTIV;
    expect((await schritt(t.LT, "vorschau", { vorgang: up.vorgang, von: beginn, bis: plus(beginn, 27) })).status).toBe(404);
    expect((await schritt(t.LT, "uebernahme", { vorgang: up.vorgang, bestaetigung: vs.bestaetigung })).status).toBe(404);
    expect(await roh(raum)).toEqual(vorher);
  });
});

describe("A2 Faden: Grenzen und Ausfälle", { timeout: 120000 }, () => {
  const HILFE = (n) => new URL(`./hilfen/${n}`, import.meta.url);
  it("Zeitlimit: Faden antwortet nie → 422 PRUEFUNG_ZEITLIMIT, Platz wieder frei, nichts geschrieben", async () => {
    const { raum, t } = await neuerRaum();
    const vorher = await roh(raum);
    const beginn = juni(0);
    const up = await hochladen(t.LT, DATEI(beginn));
    await schritt(t.LT, "analyse", { vorgang: up.vorgang });
    F._pruefhaken.datei = HILFE("schichtpruefung-faden-haengt.mjs");
    F._pruefhaken.grenzen = { laufzeitMs: 300 };
    const r = await schritt(t.LT, "vorschau", { vorgang: up.vorgang, von: beginn, bis: plus(beginn, 27) });
    expect(r).toMatchObject({ status: 422, code: "PRUEFUNG_ZEITLIMIT" });
    await expect.poll(() => F._laufend(), { timeout: 10000 }).toBe(0);
    expect((await schritt(t.LT, "uebernahme", { vorgang: up.vorgang, bestaetigung: "x" })).code).toBe("VORSCHAU_FEHLT");
    expect(await roh(raum)).toEqual(vorher);
  });
  it("Absturz und falsche Antwort des Fadens → 500 PRUEFUNG_FEHLGESCHLAGEN; belegt → 503 ZU_VIEL_GLEICHZEITIG", async () => {
    const { t } = await neuerRaum();
    const beginn = juni(0);
    const up = await hochladen(t.LT, DATEI(beginn));
    await schritt(t.LT, "analyse", { vorgang: up.vorgang });
    for (const datei of ["schichtpruefung-faden-absturz.mjs", "schichtpruefung-faden-unsinn.mjs"]) {
      F._pruefhaken.datei = HILFE(datei);
      const r = await schritt(t.LT, "vorschau", { vorgang: up.vorgang, von: beginn, bis: plus(beginn, 27) });
      expect(r, datei).toMatchObject({ status: 500, code: "PRUEFUNG_FEHLGESCHLAGEN" });
    }
    F._pruefhaken.datei = HILFE("schichtpruefung-faden-haengt.mjs");
    F._pruefhaken.grenzen = { laufzeitMs: 3000 };
    const haengt = F.schichtPruefungImFaden({});
    const r = await schritt(t.LT, "vorschau", { vorgang: up.vorgang, von: beginn, bis: plus(beginn, 27) });
    expect(r).toMatchObject({ status: 503, code: "ZU_VIEL_GLEICHZEITIG" });
    expect((await haengt).code).toBe("PRUEFUNG_ZEITLIMIT");
  });
  it("Review #690 B1: parallele Analyse während der Prüfung (gleiches Modellblatt, andere Zuordnung) → 409, kein Plan, keine Übernahme", async () => {
    const { raum, t } = await neuerRaum();
    const vorher = await roh(raum);
    const beginn = juni(0);
    const up = await hochladen(t.LT, DATEI(beginn));
    expect((await schritt(t.LT, "analyse", { vorgang: up.vorgang })).zuordnungBlatt).toBe(1);
    F._pruefhaken.datei = HILFE("schichtpruefung-faden-langsam.mjs");
    const lauf = schritt(t.LT, "vorschau", { vorgang: up.vorgang, von: beginn, bis: plus(beginn, 27) });
    await new Promise((ok) => setTimeout(ok, 300));
    /* Dieselbe Modelltabelle (gleiche Referenz v.zeilen), aber ohne Zuordnungstabelle: eine andere Interpretation. */
    const neu = await schritt(t.LT, "analyse", { vorgang: up.vorgang, blatt: 0, zuordnungBlatt: null });
    expect(neu).toMatchObject({ status: 200, zuordnungBlatt: null });
    const r = await lauf;
    expect(r).toMatchObject({ status: 409, code: "VORSCHAU_VERALTET" });
    expect(r.bestaetigung).toBeUndefined();
    expect(V._roh(up.vorgang).plan).toBeNull();
    expect(V._roh(up.vorgang).pruefung).toBeNull();
    expect((await schritt(t.LT, "uebernahme", { vorgang: up.vorgang, bestaetigung: "x" })).code).toBe("VORSCHAU_FEHLT");
    /* Neue Vorschau rechnet mit der neuen Interpretation (keine Zuordnungen). */
    F._pruefhaken.datei = null;
    const vs = await schritt(t.LT, "vorschau", { vorgang: up.vorgang, von: beginn, bis: plus(beginn, 27) });
    expect(vs.vorschau.pruefung.zuordnungen).toEqual([]);
    expect(vs.zaehler).toMatchObject({ modelleNeu: 1, zuordnungenNeu: 0 });
    expect(await roh(raum)).toEqual(vorher);
  });
  it("CI #690: der Platz ist frei, BEVOR das Ergebnis ankommt (beendete Prüfung, Fehlermeldung, Absturz); nur beim Zeitlimit erst nach dem Beenden", async () => {
    /* Ursache des CI-Befunds: der Platz wurde erst nach w.terminate() (asynchron) freigegeben, die Antwort kam vorher —
       eine Anfrage direkt danach bekam 503 ZU_VIEL_GLEICHZEITIG, obwohl keine Prüfung mehr lief. Geprüft synchron nach
       dem Auflösen, ohne Warten (deterministisch, unabhängig von der Maschinengeschwindigkeit). */
    const m = betrieb("m1", [person("x1", "mitarbeiter", "m1-e1", { personalnummer: "PN-1001-Q" })]);
    const e = { mandant: m, modellZeilen: MODELLE(), zuordnungZeilen: null, von: "2027-06-07", bis: "2027-06-20" };
    for (const [datei, code] of [[null, null], ["schichtpruefung-faden-unsinn.mjs", "PRUEFUNG_FEHLGESCHLAGEN"],
      ["schichtpruefung-faden-absturz.mjs", "PRUEFUNG_FEHLGESCHLAGEN"], ["schichtpruefung-faden-unwirksam.mjs", "PRUEFUNG_SPEICHER_UNWIRKSAM"]]) {
      F._pruefhaken.datei = datei ? HILFE(datei) : null;
      const r = await F.schichtPruefungImFaden(structuredClone(e));
      expect(F._laufend(), datei || "echter Faden").toBe(0);
      if (code) expect(r.code).toBe(code); else expect(r.ok).toBe(true);
      /* Unmittelbar danach ist eine neue Prüfung möglich. */
      F._pruefhaken.datei = HILFE("schichtpruefung-faden-unwirksam.mjs");
      expect((await F.schichtPruefungImFaden({})).code).toBe("PRUEFUNG_SPEICHER_UNWIRKSAM");
    }
    /* Zeitlimit: der Faden rechnet noch — der Platz bleibt belegt, bis er beendet ist, und wird dann frei. */
    F._pruefhaken.datei = HILFE("schichtpruefung-faden-haengt.mjs");
    F._pruefhaken.grenzen = { laufzeitMs: 200 };
    expect((await F.schichtPruefungImFaden({})).code).toBe("PRUEFUNG_ZEITLIMIT");
    await expect.poll(() => F._laufend(), { timeout: 10000 }).toBe(0);
  });
  it("Review #690 C1: Speichergrenze im Faden unwirksam → 503 PRUEFUNG_SPEICHER_UNWIRKSAM, nichts gerechnet und geschrieben", async () => {
    const { raum, t } = await neuerRaum();
    const vorher = await roh(raum);
    const beginn = juni(0);
    const up = await hochladen(t.LT, DATEI(beginn));
    await schritt(t.LT, "analyse", { vorgang: up.vorgang });
    F._pruefhaken.datei = HILFE("schichtpruefung-faden-unwirksam.mjs");
    const r = await schritt(t.LT, "vorschau", { vorgang: up.vorgang, von: beginn, bis: plus(beginn, 27) });
    expect(r).toMatchObject({ status: 503, code: "PRUEFUNG_SPEICHER_UNWIRKSAM" });
    expect(V._roh(up.vorgang).plan).toBeNull();
    expect(await roh(raum)).toEqual(vorher);
  });
  it("Speichergrenze des Fadens: Faden wächst über seinen Heap → 422 PRUEFUNG_SPEICHERLIMIT", async () => {
    const { t } = await neuerRaum();
    const beginn = juni(0);
    const up = await hochladen(t.LT, DATEI(beginn));
    await schritt(t.LT, "analyse", { vorgang: up.vorgang });
    F._pruefhaken.datei = HILFE("schichtpruefung-faden-speicher.mjs");
    F._pruefhaken.grenzen = { speicherMb: 16, jungMb: 4, laufzeitMs: 20000 };
    const r = await schritt(t.LT, "vorschau", { vorgang: up.vorgang, von: beginn, bis: plus(beginn, 27) });
    expect(r.status).toBe(422);
    expect(r.code).toBe("PRUEFUNG_SPEICHERLIMIT");
  });
  /* R2-C1: Direkt auf dem Faden (nicht über den Endpunkt: dessen Wartepunkte lassen terminate() vorher fertig werden):
     in der Fortsetzung unmittelbar nach der Antwort rechnet der Faden noch, der Platz bleibt belegt. */
  it("R2-C1: Zeitlimit — Platz direkt nach der Antwort noch belegt, zweiter Aufruf nicht daneben, danach frei", async () => {
    F._pruefhaken.datei = HILFE("schichtpruefung-faden-haengt.mjs");
    F._pruefhaken.grenzen = { laufzeitMs: 300 };
    const r = await F.schichtPruefungImFaden({});
    expect(r.code).toBe("PRUEFUNG_ZEITLIMIT");
    expect(F._laufend(), "Platz direkt nach dem Zeitlimit belegt").toBe(1);
    expect((await F.schichtPruefungImFaden({})).code, "kein zweiter Faden neben dem alten").toBe("ZU_VIEL_GLEICHZEITIG");
    await expect.poll(() => F._laufend(), { timeout: 10000 }).toBe(0);
  });
  /* R2-C2: Node meldet ERR_WORKER_OUT_OF_MEMORY erst im Exit-Handler, nachdem der Faden beendet und sein Isolat abgebaut
     ist (lib/internal/worker.js, kOnExit: 'error' unmittelbar vor 'exit'). Der Platz ist daher bei der Antwort zu Recht
     frei; ein neuer Faden läuft nicht neben dem Speicher des alten. Dieser Test hält das Verhalten fest (Drift bei Node-Wechsel). */
  it("R2-C2: Speicherabbruch — Faden beim Fehlerereignis schon beendet: Platz frei, nächster Aufruf läuft sofort (kein 503)", async () => {
    F._pruefhaken.datei = HILFE("schichtpruefung-faden-speicher.mjs");
    F._pruefhaken.grenzen = { speicherMb: 16, jungMb: 4, laufzeitMs: 20000 };
    expect((await F.schichtPruefungImFaden({})).code).toBe("PRUEFUNG_SPEICHERLIMIT");
    expect(F._laufend()).toBe(0);
    F._pruefhaken.datei = HILFE("schichtpruefung-faden-unsinn.mjs");
    expect((await F.schichtPruefungImFaden({})).code).toBe("PRUEFUNG_FEHLGESCHLAGEN");
  });
  it("Differenz: Faden und direkte Rechnung liefern dasselbe Ergebnis", async () => {
    const m = betrieb("m1", [person("x1", "mitarbeiter", "m1-e1", { personalnummer: "PN-1001-Q" })]);
    const e = { mandant: m, modellZeilen: MODELLE(), zuordnungZeilen: [["Personalnummer", "Modell", "Beginn", "Versatz"], ["PN-1001-Q", "Nacht", "2027-03-01", 2]],
      von: "2027-03-01", bis: "2027-04-15" };
    const direkt = W.pruefungRechnen(structuredClone(e));
    const faden = await F.schichtPruefungImFaden(structuredClone(e));
    expect(faden.ok).toBe(true);
    expect(faden.ergebnis).toEqual(direkt.ergebnis);
    expect(direkt.ergebnis.zuordnungen[0].befunde.length).toBeGreaterThan(0);
    /* Befunde verlassen den Faden ohne Titel und Text (dort stehen Namen). */
    expect(JSON.stringify(faden.ergebnis)).not.toMatch(/"titel"|"text"/);
  });
  it("Drift: die Umgebung des Fadens deckt jeden Schalter der Importkette ab; Kette ohne Datei-/Netz-/Prozessmodul", () => {
    const start = path.join(WURZEL_REPO, "server/lib/import/schichtpruefung-worker.mjs");
    const gesehen = new Set(), stapel = [start], env = new Set(), knoten = new Set();
    while (stapel.length) {
      const f = stapel.pop();
      if (gesehen.has(f) || !existsSync(f)) continue;
      gesehen.add(f);
      const q = readFileSync(f, "utf8");
      for (const m of q.matchAll(/(?:import|export)[^"';]*?from\s*["'](\.[^"']+)["']/g)) stapel.push(path.resolve(path.dirname(f), m[1]));
      for (const m of q.matchAll(/process\.env(?:\.([A-Z_0-9]+)|\[\s*["']([A-Z_0-9]+)["']\s*\])/g)) env.add(m[1] || m[2]);
      for (const m of q.matchAll(/from\s*["'](node:[a-z0-9_/]+)["']/g)) knoten.add(m[1]);
      expect(q, f).not.toMatch(/\bimport\s*\(/);
    }
    expect(gesehen.size).toBeGreaterThan(10);
    expect([...env].sort()).toEqual([...F.UMGEBUNG_ERLAUBT].sort());
    expect([...knoten].sort()).toEqual(["node:crypto", "node:v8", "node:worker_threads"]);
  });
});

describe("A2 Plan und Prüfung der Änderung (Mutationen)", () => {
  const pruefung = (modelle, zuordnungen = []) => ({ ok: true, hash: "h", modelle, zuordnungen, zaehler: {} });
  const mod = (name, tage, befunde = []) => ({ name, laenge: tage.length, tage, pruefbar: true, befunde });
  it("Namenskonflikt mit anderem Modell des Betriebs: nur überspringen; gleiche Tage: wiederverwenden", () => {
    const m = betrieb("m1", [], { schichtmodelle: [{ id: "alt1", name: "woche ", tage: ["S", "-"] }, { id: "alt2", name: "Dreier", tage: ["F", "F", "-"] }] });
    const p = U.schichtPlanen({ mandant: m, pruefung: pruefung([mod("Woche", ["F", null]), mod("Dreier", ["F", "F", null])]), von: "2027-01-01", bis: "2027-01-31", heute: "2026-12-01" });
    expect(p.anzeige.modelle.map((x) => [x.konflikte.map((k) => k.art), x.vorhanden, x.vorgabe])).toEqual([[["name-vorhanden"], false, "ueberspringen"], [[], true, "uebernehmen"]]);
    expect(p.plan.neueModelle).toEqual([]);
    expect(U.schichtPlanen({ mandant: m, pruefung: pruefung([mod("Woche", ["F", null])]), von: "2027-01-01", bis: "2027-01-31", heute: "2026-12-01", modellWahl: { 1: "uebernehmen" } }).code)
      .toBe("ENTSCHEIDUNG_UNZULAESSIG");
  });
  it("zu viele Modelle (Grenze 50): 422 ZU_VIELE_MODELLE; Name über 80 Zeichen: Konflikt", () => {
    const viele = Array.from({ length: 50 }, (_, i) => ({ id: `a${i}`, name: `A${i}`, tage: ["F"] }));
    const m = betrieb("m1", [], { schichtmodelle: viele });
    expect(U.schichtPlanen({ mandant: m, pruefung: pruefung([mod("Neu", ["F"])]), von: "2027-01-01", bis: "2027-01-02", heute: "2026-12-01" }).code).toBe("ZU_VIELE_MODELLE");
    const lang = U.schichtPlanen({ mandant: betrieb("m1", []), pruefung: pruefung([mod("x".repeat(81), ["F"])]), von: "2027-01-01", bis: "2027-01-02", heute: "2026-12-01" });
    expect(lang.anzeige.modelle[0].konflikte.map((k) => k.art)).toEqual(["name-zu-lang"]);
  });
  it("nurGeplantSchicht: jede Änderung außerhalb des Plans wird erkannt", () => {
    const alt = betrieb("m1", [person("x1", "mitarbeiter", "m1-e1"), person("x2", "mitarbeiter", "m1-e1")], { schichtmodelle: [{ id: "alt1", name: "A", tage: ["F"] }] });
    const plan = { neueModelle: [{ nr: 1, name: "Neu", tage: ["F", "-"] }],
      personen: [{ personId: "x1", liste: [{ neu: "zuordnung", modell: { nr: 1 }, gueltigAb: "2027-01-01", gueltigBis: null, versatz: 0 }] }] };
    const { mandant: neu, neueModellIds } = U.schichtAnwenden(alt, plan);
    expect(U.nurGeplantSchicht(alt, neu, plan, neueModellIds)).toBeNull();
    const mutanten = [
      (x) => { x.einstellungen.ruhezeit = 9; },
      (x) => { x.personen[1].schichtmodellZuordnungen = []; },
      (x) => { x.personen[0].wochenstunden = 1; },
      (x) => { x.schichtmodelle[0].tage = ["S"]; },
      (x) => { x.schichtmodelle.push({ id: "fremd", name: "B", tage: ["F"] }); },
      (x) => { x.schichtmodelle[1].tage = ["F", "F"]; },
      (x) => { x.personen[0].schichtmodellZuordnungen[0].gueltigAb = "2027-01-02"; },
      (x) => { x.personen.pop(); },
      /* Review #690 C2: Modell und Versatz neuer Einträge. */
      (x) => { x.personen[0].schichtmodellZuordnungen[0].modellId = "alt1"; },
      (x) => { x.personen[0].schichtmodellZuordnungen[0].versatz = 1; },
      (x) => { delete x.personen[0].schichtmodellZuordnungen[0].versatz; },
    ];
    for (const [i, mut] of mutanten.entries()) {
      const y = structuredClone(neu);
      mut(y);
      expect(U.nurGeplantSchicht(alt, y, plan, neueModellIds), `Mutante ${i}`).not.toBeNull();
    }
  });
  it("Review #690 C2: nurGeplantSchicht prüft auch das bisherige Betriebsmodell und ein vorhandenes Modell", () => {
    const alt = betrieb("m1", [person("x1", "mitarbeiter", "m1-e1")], { schichtmodelle: [{ id: "alt1", name: "A", tage: ["F"] }, { id: "alt2", name: "B", tage: ["S"] }] });
    const plan = { neueModelle: [], personen: [{ personId: "x1", liste: [
      { neu: "bisher", modellId: "betrieb", gueltigAb: null, gueltigBis: "2026-12-31" },
      { neu: "zuordnung", modell: { id: "alt1" }, gueltigAb: "2027-01-01", gueltigBis: null, versatz: 0 }] }] };
    const { mandant: neu, neueModellIds } = U.schichtAnwenden(alt, plan);
    expect(U.nurGeplantSchicht(alt, neu, plan, neueModellIds)).toBeNull();
    for (const mut of [(x) => { x.personen[0].schichtmodellZuordnungen[0].modellId = "alt1"; },
      (x) => { x.personen[0].schichtmodellZuordnungen[0].versatz = 0; },
      (x) => { x.personen[0].schichtmodellZuordnungen[1].modellId = "alt2"; }]) {
      const y = structuredClone(neu);
      mut(y);
      expect(U.nurGeplantSchicht(alt, y, plan, neueModellIds)).not.toBeNull();
    }
  });
  it("wahlenBereinigt: nur Zeilennummern mit bekannter Aktion, kein Prototyp", () => {
    const w = U.wahlenBereinigt(JSON.parse('{"1":"uebernehmen","0":"uebernehmen","x":"klaeren","2":"loeschen","__proto__":"uebernehmen","3":"klaeren"}'));
    expect({ ...w }).toEqual({ 1: "uebernehmen", 3: "klaeren" });
    expect(Object.getPrototypeOf(w)).toBeNull();
  });
});

describe("ALT-06 Vollanalyse, Entwurfsübernahme, Optimierungsvorschlag & Reimport-Schutz", { timeout: 120000 }, () => {
  it("trennt lesefehler, altplanKonflikte (inkl. Bestandskonflikten) und abweichungen + nichtBeurteilbar", async () => {
    const beginn = juni(0);
    const { raum, t } = await neuerRaum({
      dienstarten: [
        { ...dienstart("F", "F", "06:00", "14:00"), mindest: { mo_do: 2, fr: 2, sa: 0, so: 0 } },
        dienstart("S", "S", "14:00", "22:00"),
        dienstart("N", "N", "22:00", "06:00"),
      ],
      abweichungen: { [`x1|${beginn}`]: "S" },
    });
    const vorher = await roh(raum);
    const up = await hochladen(t.LT, DATEI(beginn));
    const an = await schritt(t.LT, "analyse", { vorgang: up.vorgang, aktion: "analysieren" });
    expect(an.status).toBe(200);
    expect(typeof an.planRevision).toBe("string");
    const vs = await schritt(t.LT, "vorschau", { vorgang: up.vorgang, von: beginn, bis: plus(beginn, 27), aktion: "analysieren", planRevision: an.planRevision });
    expect(vs.status, JSON.stringify(vs).slice(0, 400)).toBe(200);
    expect(vs.planRevision).toBe(an.planRevision);
    const ak = vs.analyseKlassen;
    expect(ak.lesefehler.some((e) => e.art === "person-unbekannt")).toBe(true);
    expect(ak.altplanKonflikteStatus).toBe("ok");
    /* Bestehende Unterbesetzung (Soll 2 F Mo–Do) bleibt sichtbar (istNeu: false) neben ggf. neuen Konflikten. */
    expect(ak.altplanKonflikte.some((b) => b.kategorie === "besetzung" && b.istNeu === false)).toBe(true);
    expect(ak.abweichungen.some((a) => a.datum === beginn && a.status === "geaendert" && a.vorher === "S" && a.nachher === "F")).toBe(true);
    expect(ak.abweichungenZaehler.geloeschtAusLeer).toBe(0);
    expect(ak.nichtBeurteilbar.map((x) => x.bereich)).toEqual(expect.arrayContaining(["kosten_und_zuschlaege", "rechtskonformitaet", "qualifikationssoll"]));
    ohneGeheimes(vs, "ALT-06 Analyse");
    expect(await roh(raum)).toEqual(vorher);
  });

  it("schützt veröffentlichte Monate, genehmigte Tausche und Abwesenheiten; entwurfUebernehmen verändert keine Veröffentlichung", async () => {
    const beginn = juni(0);
    const veroeffMonat = plus(beginn, -32).slice(0, 7);
    const veroeffEintrag = { [veroeffMonat]: { am: "2027-04-20T10:00:00Z", von: "l1" } };
    const { raum, t } = await neuerRaum({
      veroeffentlichung: veroeffEintrag,
      abwesenheiten: [{ id: "ab1", personId: "x1", art: "urlaub", von: beginn, bis: beginn, status: "genehmigt" }],
      anfragen: [{ id: "sw1", typ: "tausch", status: "genehmigt", personId: "x2", datum: beginn }],
    });
    const up = await hochladen(t.LT, DATEI(beginn));
    await schritt(t.LT, "analyse", { vorgang: up.vorgang });
    const vs = await schritt(t.LT, "vorschau", { vorgang: up.vorgang, von: beginn, bis: plus(beginn, 27), modelle: { 2: "uebernehmen" } });
    expect(vs.status).toBe(200);
    const z1 = vs.vorschau.pruefung.zuordnungen.find((x) => x.datensatz === 1);
    const z2 = vs.vorschau.pruefung.zuordnungen.find((x) => x.datensatz === 2);
    expect(z1.konflikte.map((k) => k.art)).toContain("geschuetzt-abwesenheit");
    expect(z1.vorgabe).toBe("klaeren");
    expect(z2.konflikte.map((k) => k.art)).toContain("geschuetzt-tausch");
    expect(z2.vorgabe).toBe("klaeren");
    expect((await schritt(t.LT, "vorschau", { vorgang: up.vorgang, von: beginn, bis: plus(beginn, 27), entscheidungen: { 1: "uebernehmen" } })).code)
      .toBe("ENTSCHEIDUNG_UNZULAESSIG");
    expect((await schritt(t.LT, "vorschau", { vorgang: up.vorgang, von: beginn, bis: plus(beginn, 27), modelle: { 2: "uebernehmen" }, entscheidungen: { 2: "uebernehmen" } })).code)
      .toBe("ENTSCHEIDUNG_UNZULAESSIG");

    /* Unbelastete Zeile mit aktuellem Datum nach Abwesenheit darf als Entwurf übernommen werden — Veröffentlichung bleibt unberührt. */
    const freiBeginn = plus(beginn, 7);
    const up2 = await hochladen(t.LT, mappe({ Modelle: MODELLE(), Zuordnungen: [["Personalnummer", "Modell", "Beginn", "Versatz"], ["PN-1001-Q", "Woche", freiBeginn, 0]] }));
    const an2 = await schritt(t.LT, "analyse", { vorgang: up2.vorgang });
    const vs2 = await schritt(t.LT, "vorschau", { vorgang: up2.vorgang, von: freiBeginn, bis: plus(freiBeginn, 20), planRevision: an2.planRevision });
    expect(vs2.status).toBe(200);
    expect((await schritt(t.LT, "uebernahme", { vorgang: up2.vorgang, bestaetigung: vs2.bestaetigung, aktion: "entwurfUebernehmen", nurBestaetigt: false })).code)
      .toBe("ENTSCHEIDUNG_UNZULAESSIG");
    const ue = await schritt(t.LT, "uebernahme", { vorgang: up2.vorgang, bestaetigung: vs2.bestaetigung, aktion: "entwurfUebernehmen", planRevision: vs2.planRevision });
    expect(ue).toMatchObject({ status: 200, ok: true, planStatus: "entwurf", entwurf: true, veroeffentlicht: false });
    expect((await betriebVon(raum)).veroeffentlichung).toEqual(veroeffEintrag);
  });

  it("optimieren liefert separaten Vorschlag (vorher/nachher mit denselben Regeln) ohne Speichern", async () => {
    const beginn = juni(0);
    const { raum, t } = await neuerRaum({
      dienstarten: [
        { ...dienstart("F", "F", "06:00", "14:00"), mindest: { mo_do: 1, fr: 1, sa: 0, so: 0 } },
        dienstart("S", "S", "14:00", "22:00"),
        dienstart("N", "N", "22:00", "06:00"),
      ],
    });
    const vorher = await roh(raum);
    const up = await hochladen(t.LT, DATEI(beginn));
    await schritt(t.LT, "analyse", { vorgang: up.vorgang });
    const vs = await schritt(t.LT, "vorschau", { vorgang: up.vorgang, von: beginn, bis: plus(beginn, 27), aktion: "optimieren" });
    expect(vs.status, JSON.stringify(vs).slice(0, 400)).toBe(200);
    expect(vs.optimierung).toMatchObject({ istVorschlag: true, gespeichert: false, monat: beginn.slice(0, 7) });
    expect(typeof vs.optimierung.vorher.konflikteGesamt).toBe("number");
    expect(typeof vs.optimierung.nachher.konflikteGesamt).toBe("number");
    expect(vs.optimierung.nichtBeurteilbar.some((x) => x.bereich === "kosten_und_zuschlaege")).toBe(true);
    ohneGeheimes(vs, "ALT-06 Optimierung");
    expect(await roh(raum)).toEqual(vorher);
    expect((await schritt(t.LT, "uebernahme", { vorgang: up.vorgang, bestaetigung: vs.bestaetigung, aktion: "optimieren" })).code).toBe("RUMPF_UNGUELTIG");
  });

  it("planRevision 409, leere Bereiche löschen nichts, Duplikatprüfung, unbekannte Aktion 400 und Mitarbeiter strikt 403", async () => {
    const beginn = juni(0);
    const { raum, t } = await neuerRaum({
      schichtmodelle: [{ id: "m-alt", name: "Bestand", tage: ["F", "-"] }],
      personen: [
        person("l1", "leitung", "ALLE"),
        person("a1", "mitarbeiter", "m1-e1"),
        person("x1", "mitarbeiter", "m1-e1", {
          vorname: "Testperson", nachname: "Eins", personalnummer: "PN-1001-Q",
          schichtmodellZuordnungen: [{ id: "z-alt", modellId: "m-alt", gueltigAb: null, gueltigBis: null }],
        }),
      ],
    });
    const vorher = await roh(raum);
    /* Mitarbeiter: strikt 403 auf allen Schritten & Aktionen. */
    expect((await hochladen(t.MA, DATEI(beginn))).status).toBe(403);
    const up = await hochladen(t.LT, DATEI(beginn));
    expect((await schritt(t.MA, "analyse", { vorgang: up.vorgang, aktion: "analysieren" })).status).toBe(403);
    expect((await schritt(t.MA, "vorschau", { vorgang: up.vorgang, von: beginn, bis: plus(beginn, 27), aktion: "optimieren" })).status).toBe(403);
    expect((await schritt(t.MA, "uebernahme", { vorgang: up.vorgang, bestaetigung: "x", aktion: "entwurfUebernehmen" })).status).toBe(403);

    /* Unbekannte Aktion 400, falsche planRevision 409, leere Zuordnungstabelle löscht nichts. */
    expect((await schritt(t.LT, "analyse", { vorgang: up.vorgang, aktion: "veroeffentlichen" })).code).toBe("RUMPF_UNGUELTIG");
    const an = await schritt(t.LT, "analyse", { vorgang: up.vorgang, blatt: 0, zuordnungBlatt: null });
    expect((await schritt(t.LT, "vorschau", { vorgang: up.vorgang, von: beginn, bis: plus(beginn, 27), planRevision: "veraltete-rev" })).code).toBe("VORSCHAU_VERALTET");
    const vs = await schritt(t.LT, "vorschau", { vorgang: up.vorgang, von: beginn, bis: plus(beginn, 27), planRevision: an.planRevision });
    expect(vs.analyseKlassen.abweichungenZaehler).toMatchObject({ entfaellt: 0, geloeschtAusLeer: 0 });
    expect((await schritt(t.LT, "uebernahme", { vorgang: up.vorgang, bestaetigung: vs.bestaetigung, planRevision: "veraltete-rev" })).code).toBe("VORSCHAU_VERALTET");
    expect(await roh(raum)).toEqual(vorher);
    const ue = await schritt(t.LT, "uebernahme", { vorgang: up.vorgang, bestaetigung: vs.bestaetigung, aktion: "entwurfUebernehmen", planRevision: vs.planRevision });
    expect(ue.status).toBe(200);
    /* Bestehende Zuordnung von x1 bleibt vollständig erhalten. */
    expect((await betriebVon(raum)).personen.find((p) => p.id === "x1").schichtmodellZuordnungen).toEqual([{ id: "z-alt", modellId: "m-alt", gueltigAb: null, gueltigBis: null }]);

    /* Duplikatprüfung erkennt doppelte Modelle und doppelte Zuordnungen. */
    expect(U.duplikatPruefenSchicht({ schichtmodelle: [{ name: "A", tage: ["F"] }, { name: "a ", tage: ["F"] }], personen: [] })).toBe("Modell-Duplikat");
    expect(U.duplikatPruefenSchicht({ schichtmodelle: [], personen: [{ schichtmodellZuordnungen: [
      { modellId: "m1", gueltigAb: "2027-01-01", gueltigBis: null, versatz: 0 },
      { modellId: "m1", gueltigAb: "2027-01-01", gueltigBis: null, versatz: 0 },
    ] }] })).toBe("Zuordnungs-Duplikat");
  });
});
