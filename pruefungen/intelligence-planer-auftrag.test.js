/* ==========================================================================
   B-4 SCHRITT 2 — ASYNCHRONER PLANER ÜBER HTTP, ECHTER FADEN (server/lib/planer-auftrag.mjs, planer-aktion.mjs, planer-verbessern-aktion.mjs)

   Nur synthetische Daten. PLANER_AN ist im Code AN (Betreiberauftrag 30.11.2026); ohne Merker steht der Mock auf AUS (Notschalter), freigegeben wird nur über vi.mock (Schalter globalThis.__auftragFrei), nie über die
   Anfrage. Gerechnet wird im ECHTEN Faden (planer-rechenworker.mjs); der Pool ist nur umhüllt, damit die Prüfung sieht, was eingereiht wird,
   und für Ausfall/Abbruch einen Testfaden (hilfen/planer-auftrag-faden.mjs) einsetzen kann.
     1. Schnittstelle: 202 { auftragId } → GET fertig mit dem bisherigen Datensatz → Übernahme wie bisher; Verbessern ebenso.
     2. Rollen, Freigabe, Besitz, Mandant: Beschäftigte, Betriebsrat, Schichtverantwortung, Kundenrolle, Demo 403; fremde Leitung, fremder Raum 404.
     3. Warteschlange: Mehrfachklick teilt den laufenden Auftrag, Grenze je Person 429 `planer-ausgelastet`.
     4. Abbruch (Platz frei), Ausfall (fehlgeschlagen, allgemeiner Text), Laufzeitgrenze aus CENTRIC_PLANER_LAUFZEIT_MS.
     5. Veraltet: Bestand ändert sich während der Berechnung ⇒ `veraltet`, kein Vorschlag gehalten.
     6. Neustart (Pool und Aufträge weg) ⇒ 404 `auftrag-unbekannt`.
     7. Minimierte Projektion: nur der eigene Betrieb, ohne Kontakt-, Nachrichten-, Protokoll- und Erreichbarkeitsdaten; gleiche Basis und gleiches
        Ergebnis; Lesezugriffe der Rechenkette ⊆ FADEN_FELDER (Drift).
     8. Speicher: Standard passt in 2048m (compose.yml, Reserve ≥ 20 %), 512/64 wird zurückgesetzt, Namen klassifiziert; status() geht an keinen Betrieb.
     9. Ereignisschleife: Verzögerung während der Berechnung im Faden klein gegen die Dauer derselben Berechnung im Hauptfaden (relativ).
    10. Größenschätzung: dünn besetzte Felder, viele Schlüssel und BigInt ohne vollen Durchlauf.
   Aufruf: TZ=UTC npx vitest run pruefungen/intelligence-planer-auftrag.test.js --maxWorkers=1
   ========================================================================== */
import { describe, it, expect, beforeAll, afterAll, afterEach, beforeEach, vi } from "vitest";
import { mkdtemp, rm, readFile, readdir, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { kleinerBetrieb } from "./hilfen/rechenpool-betrieb.mjs";
import { nachAuftrag } from "./hilfen/planer-auftrag-pruefung.mjs";

vi.mock("../server/lib/engine/planer.mjs", async (original) => {
  const o = /** @type {any} */ (await original());
  return { ...o, get PLANER_AN() { return globalThis.__auftragFrei === true; } };
});
/* Hülle um den ECHTEN Pool: merkt sich jedes Einreihen; mit globalThis.__fadenDatei beim Anlegen ein Testfaden. */
vi.mock("../server/lib/planer-rechenpool.mjs", async (original) => {
  const o = /** @type {any} */ (await original());
  return { ...o, rechenpoolErzeugen: (e) => {
    const p = o.rechenpoolErzeugen({ ...e, ...(globalThis.__fadenDatei ? { workerDatei: globalThis.__fadenDatei } : {}) });
    globalThis.__poolGrenzen = p.grenzen;
    return Object.freeze({ ...p, einreihen: (x) => { (globalThis.__eingereiht ||= []).push(x); return p.einreihen(x); } });
  } };
});

const WURZEL = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const WIRT = "127.0.0.1:3000";
const YM = "2026-12";
const FADEN = pathToFileURL(path.join(WURZEL, "pruefungen/hilfen/planer-auftrag-faden.mjs"));
const frei = (an) => { globalThis.__auftragFrei = an; };
let wurzel, S, nr = 0, raumNr = 0;

beforeAll(async () => {
  wurzel = await mkdtemp(path.join(tmpdir(), "centric-b4s2-"));
  process.env.CENTRIC_DATEN = wurzel;
  process.env.CENTRIC_ABLAGE = "dateien";
  process.env.CENTRIC_PFEFFER = "pfeffer-nur-zum-pruefen-0123456789";
  const schutz = await import("../server/lib/schutz.mjs");
  for (const art of Object.keys(schutz.GRENZEN)) schutz.GRENZEN[art] = { ...schutz.GRENZEN[art], versuche: 1000000 };
  const { getStore } = await import("../server/lib/ablage.mjs");
  S = { laden: () => getStore({ name: "centric", consistency: "strong" }), daten: (await import("../server/funktionen/daten.mjs")).default,
    B: await import("../server/lib/bestand.mjs"), G: await import("../server/lib/gestalt.mjs"), sitzungAnlegen: (await import("../server/lib/sitzungen.mjs")).sitzungAnlegen,
    AUF: await import("../server/lib/planer-auftrag.mjs"), A: await import("../server/lib/planer-aktion.mjs"), POOL: await import("../server/lib/planer-rechenpool.mjs") };
}, 180000);
/* Uhr fest (nur Date): YM ist 2026-12; mit der echten Uhr werden die Vorschlagstage ab dem 02.12.2026 als „vergangen“ abgelehnt (Kalenderbombe, CI rot seit 2026-12-02). */
const UHR_FEST = new Date("2026-11-27T10:00:00.000Z");
beforeEach(() => { vi.useFakeTimers({ now: UHR_FEST, toFake: ["Date"], shouldAdvanceTime: true }); });
afterEach(async () => {
  frei(false);
  globalThis.__fadenDatei = undefined;
  delete process.env.CENTRIC_PLANER_LAUFZEIT_MS;
  S.AUF._pruefhaken.ergebnisseByte = null;
  vi.useRealTimers();
  await S.AUF.planerAuftraegeSchliessen();
  globalThis.__eingereiht = [];
});
afterAll(async () => {
  await S.AUF.planerAuftraegeSchliessen();
  if (wurzel) await rm(wurzel, { recursive: true, force: true });
});

/* ---------------------------------- Betrieb ---------------------------------- */
const STAB = [["l1", "leitung"], ["l2", "leitung"], ["pl1", "planer"], ["s1", "subplaner"], ["a1", "mitarbeiter"], ["b1", "betriebsrat"], ["k1", "kunde"]];
/** Betrieb mit n Planbaren, Stab je Rolle, Kontakt- und Nachrichtendaten (dürfen nie in den Faden). */
function betrieb(n = 12, id = "m1") {
  const m = kleinerBetrieb(n);
  m.id = id;
  m.status = "aktiv";
  m.personen.push(...STAB.map(([pid, rolle]) => ({ id: pid, vorname: "Stab", nachname: `Stab-${pid}`, rolle, status: "aktiv", wochenstunden: 40,
    bereich: rolle === "subplaner" ? m.einheiten[0].id : "ALLE", qualifikationen: [], email: `${pid}@example.org`, telefon: "0000", pushSchluessel: { geheim: "x" } })));
  m.personen[0].email = "geheim-person@example.org";
  m.nachrichten = [{ id: "n1", text: "Vertraulicher Nachrichtentext" }];
  m.kontakt = "betrieb-kontakt@example.org";
  m.anschrift = "Geheimstraße 1";
  m.einstellungen.modulprotokoll = [{ modul: "planer", art: "x", am: "2026-11-01T00:00:00.000Z" }];
  return m;
}
async function raum({ n = 12, zweiter = false } = {}) {
  const name = `b4s2-${++raumNr}`;
  const m = betrieb(n);
  const g = { version: 9, mandanten: [m, ...(zweiter ? [{ ...betrieb(4, "m2"), name: "Fremdbetrieb", kontakt: "fremd@example.org" }] : [])] };
  await S.B.bestandSchreiben(S.laden(), name, S.G.personenAngleichen(g), { durch: "Pruefung" });
  const r = { name, t: {}, mid: m.id };
  for (const [person, rolle] of STAB) r.t[person] = (await S.sitzungAnlegen({ bestand: name, name: `Stab ${person}`, rolle, person, betrieb: 0, mandantId: m.id,
    einheit: rolle === "subplaner" ? m.einheiten[0].id : null }, 24 * 3600 * 1000)).token;
  r.t.demo = (await S.sitzungAnlegen({ bestand: name, name: "Demo", rolle: "leitung", person: "l1", betrieb: 0, mandantId: m.id, demo: true }, 24 * 3600 * 1000)).token;
  if (zweiter) r.t.fremd = (await S.sitzungAnlegen({ bestand: name, name: "Fremd", rolle: "leitung", person: "l1", betrieb: 1, mandantId: "m2" }, 24 * 3600 * 1000)).token;
  /* Sitzungsformen OHNE mandantId (Code-Sitzung daten.mjs, Konto-Sitzung betriebsauswahl.mjs: nur `betrieb`) und ohne Person (Rolle). */
  const ohne = async (betriebNr, person) => (await S.sitzungAnlegen({ bestand: name, name: "Ohne", rolle: "leitung", person, betrieb: betriebNr }, 24 * 3600 * 1000)).token;
  r.t.eigenOhne = await ohne(0, "l1");
  r.t.rolleEigen = await ohne(0, null);
  if (zweiter) {
    r.t.fremdOhne = await ohne(1, "l1"); r.t.rolleFremd = await ohne(1, null);
    /* W225: Im Raum mit zwei Betrieben gilt eine Code-Sitzung ohne Kennung nicht mehr (fail-closed). Die Rollen-Sitzung
       ohne Person gibt es dort nur mit Kennung. */
    const rolleK = async (betriebNr, mid) => (await S.sitzungAnlegen({ bestand: name, name: "Rolle", rolle: "leitung", person: null,
      betrieb: betriebNr, mandantId: mid }, 24 * 3600 * 1000)).token;
    r.t.rolleEigenK = await rolleK(0, m.id); r.t.rolleFremdK = await rolleK(1, "m2");
  }
  return r;
}
async function anfrage(pfad, { methode = "GET", rumpf, token } = {}) {
  nr += 1;
  const kopf = { host: WIRT, origin: `http://${WIRT}`, "x-forwarded-for": `10.83.${Math.floor(nr / 250) % 250}.${nr % 250}` };
  if (methode !== "GET") kopf["content-type"] = "application/json";
  if (token) kopf.authorization = `Bearer ${token}`;
  const a = await S.daten(new Request(`http://${WIRT}${pfad}`, { method: methode, headers: kopf, ...(methode === "GET" ? {} : { body: JSON.stringify(rumpf ?? {}) }) }), {});
  let d = {}; try { d = await a.json(); } catch { /* leer */ }
  return { status: a.status, ...d };
}
const starten = (weg, token, ym = YM) => anfrage(`/api/${weg}`, { methode: "POST", rumpf: { ym }, token });
const abrufen = (id, token) => anfrage(`/api/planer-auftrag/${id}`, { token });
const abbrechen = (id, token) => anfrage(`/api/planer-auftrag/${id}/abbrechen`, { methode: "POST", token });
/** Wartet, bis der Auftrag den Zustand `ziel` (Menge) erreicht; gibt den letzten Abruf zurück. */
async function bis(id, token, ziel) {
  for (let i = 0; i < 4000; i++) {
    const a = await abrufen(id, token);
    if (ziel.includes(a.zustand) || a.status !== 200) return a;
    await new Promise((res) => setTimeout(res, 25));
  }
  throw new Error("Zustand nicht erreicht");
}
const ENDE = ["fertig", "fehlgeschlagen", "abgebrochen", "veraltet"];

describe("1. Schnittstelle: 202, Abruf, bisheriger Datensatz, Übernahme unverändert", { timeout: 300000 }, () => {
  it("Vorschlag: 202 { auftragId } nach den Prüfungen; fertig ⇒ derselbe Datensatz wie früher; die Übernahme prüft und schreibt wie bisher", async () => {
    const r = await raum();
    frei(true);
    const s = await starten("planer-vorschlag", r.t.l1);
    expect(s.status).toBe(202);
    expect(s.auftragId).toMatch(/^pa-[0-9a-f]{32}$/);
    expect(Object.keys(s).sort()).toEqual(["auftragId", "ok", "status", "ym", "zustand"]);
    const a = await bis(s.auftragId, r.t.l1, ENDE);
    expect([a.zustand, a.ergebnisStatus, a.code]).toEqual(["fertig", 201, null]);
    expect(a.ergebnis.vorschlag).toMatch(/^pv-[0-9a-f]{32}$/);
    expect(a.ergebnis.eintraege.length).toBeGreaterThan(0);
    expect(Object.keys(a.ergebnis).sort()).toEqual(["bericht", "berichtGrund", "eintraege", "gueltigBis", "modus", "offen", "ok", "vorschlag", "ym"]);
    expect(JSON.stringify(a)).not.toMatch(/Stab-|Person\d|geheim|Vertraulich/);   // keine Namen, keine Kontaktdaten
    /* Kein Zustand des Pools nach außen (Review-Hinweis d). */
    expect(Object.keys(a).sort()).toEqual(["art", "auftragId", "code", "ergebnis", "ergebnisStatus", "fortschritt", "ok", "position", "status", "ym", "zustand"]);
    const u = await anfrage("/api/planer-uebernahme", { methode: "POST", rumpf: { vorschlag: a.ergebnis.vorschlag, auswahl: [0], bestaetigt: true }, token: r.t.l1 });
    expect([u.status, u.geschrieben]).toEqual([200, true]);
  });
  it("Verbessern: 202, fertig mit der Änderungsliste (ohne Konflikte leer); der Faden hat gerechnet (echter Pool)", async () => {
    const r = await raum();
    frei(true);
    const s = await starten("planer-verbessern", r.t.l1);
    expect(s.status).toBe(202);
    const a = await bis(s.auftragId, r.t.l1, ENDE);
    expect(a.zustand).toBe("fertig");
    expect(Array.isArray(a.ergebnis.aenderungen)).toBe(true);
    expect(S.AUF.planerPoolStatus().zaehler.fertig).toBe(1);
    expect(S.AUF.planerPoolStatus().zaehler.speicher).toBe(0);   // Heap-Grenze 128/16 wirksam, keine Absage `planer-speicher-unwirksam`
  });
});

describe("2. Rollen, Freigabe, Besitz, Mandant", { timeout: 300000 }, () => {
  it("nicht freigegeben: 409 ohne Auftrag; Beschäftigte, Betriebsrat, Schichtverantwortung, Kundenrolle, Demo: 403 — auch Abruf und Abbruch", async () => {
    const r = await raum();
    for (const weg of ["planer-vorschlag", "planer-verbessern"]) expect((await starten(weg, r.t.l1)).code).toBe("planer-nicht-freigegeben");
    expect(globalThis.__eingereiht || []).toHaveLength(0);
    frei(true);
    const s = await starten("planer-vorschlag", r.t.l1);
    for (const k of ["a1", "b1", "s1", "k1", "demo"]) {
      expect((await starten("planer-vorschlag", r.t[k])).status, k).toBe(403);
      expect((await abrufen(s.auftragId, r.t[k])).status, k).toBe(403);
      expect((await abbrechen(s.auftragId, r.t[k])).status, k).toBe(403);
    }
    expect((await abrufen(s.auftragId, undefined)).status).toBe(401);
    expect(globalThis.__eingereiht).toHaveLength(1);
  });
  it("Besitz: andere Leitung desselben Betriebs, Leitung eines anderen Betriebs im Raum, anderer Raum: 404 auftrag-unbekannt (kein Orakel); falsche Form 404/405", async () => {
    const r = await raum({ zweiter: true });
    const r2 = await raum();
    frei(true);
    const s = await starten("planer-vorschlag", r.t.l1);
    for (const t of [r.t.l2, r.t.pl1, r.t.fremd, r2.t.l1]) {
      const x = await abrufen(s.auftragId, t);
      expect([x.status, x.code]).toEqual([404, "auftrag-unbekannt"]);
      expect((await abbrechen(s.auftragId, t)).status).toBe(404);
    }
    expect((await abrufen(`pa-${"0".repeat(32)}`, r.t.l1)).code).toBe("auftrag-unbekannt");
    expect((await abrufen("PA-unbekannt", r.t.l1)).status).toBe(404);
    expect((await anfrage(`/api/planer-auftrag/${s.auftragId}`, { methode: "POST", token: r.t.l1 })).status).toBe(405);
    expect((await anfrage(`/api/planer-auftrag/${s.auftragId}/abbrechen`, { token: r.t.l1 })).status).toBe(405);
    expect((await anfrage(`/api/planer-auftrag/${s.auftragId}/x/y`, { token: r.t.l1 })).status).toBe(404);
    expect((await bis(s.auftragId, r.t.l1, ENDE)).zustand).toBe("fertig");
    /* Der Fremdbetrieb im selben Raum ist nie eingereiht worden (nur der eigene Betrieb). */
    expect(globalThis.__eingereiht.map((x) => x.besitz)).toEqual([{ raum: r.name, mandantId: "m1", wer: "p:l1" }]);
  });
  it("W225: Code-Sitzungen OHNE mandantId im Raum mit zwei Betrieben gelten nicht — weder im eigenen noch im Fremdbetrieb (401)", async () => {
    const r = await raum({ zweiter: true });
    frei(true);
    const s = await starten("planer-vorschlag", r.t.l1);
    expect(s.status).toBe(202);
    for (const t of [r.t.eigenOhne, r.t.fremdOhne, r.t.rolleEigen, r.t.rolleFremd]) {
      expect((await starten("planer-vorschlag", t)).status).toBe(401);
      expect((await abrufen(s.auftragId, t)).status).toBe(401);
      expect((await abbrechen(s.auftragId, t)).status).toBe(401);
    }
    const a = await bis(s.auftragId, r.t.l1, ENDE);
    expect(a.zustand).toBe("fertig");
    /* Auch fertig mit Ergebnis: der Fremdbetrieb sieht es nie. */
    expect((await abrufen(s.auftragId, r.t.fremd)).status).toBe(404);
  });
  it("Sitzung ohne Person (Rolle, mit Kennung): teilt den Besitz nur im eigenen Betrieb; die Rolle im Fremdbetrieb desselben Raums 404, kein Abbruch", async () => {
    const r = await raum({ zweiter: true });
    frei(true);
    globalThis.__fadenDatei = FADEN;   // läuft endlos: der Abbruch des Fremdbetriebs würde sonst gegen ein schon beendetes Ende prallen
    const s = await starten("planer-vorschlag", r.t.rolleEigenK);
    expect(s.status).toBe(202);
    expect(globalThis.__eingereiht.map((x) => x.besitz)).toEqual([{ raum: r.name, mandantId: "m1", wer: "r:leitung" }]);
    expect((await bis(s.auftragId, r.t.rolleEigenK, ["laeuft"])).zustand).toBe("laeuft");
    expect((await abrufen(s.auftragId, r.t.rolleFremdK)).status).toBe(404);
    expect((await abbrechen(s.auftragId, r.t.rolleFremdK)).status).toBe(404);
    expect((await abrufen(s.auftragId, r.t.rolleEigenK)).zustand).toBe("laeuft");   // nicht abgebrochen
    expect((await abbrechen(s.auftragId, r.t.rolleEigenK)).zustand).toBe("abgebrochen");
  });
});

describe("3. Warteschlange: Mehrfachklick, Grenze je Person", { timeout: 300000 }, () => {
  it("derselbe Klick zweimal ⇒ derselbe laufende Auftrag; drei Monate ⇒ der dritte 429 planer-ausgelastet (je Person 2)", async () => {
    const r = await raum({ n: 40 });
    frei(true);
    globalThis.__fadenDatei = FADEN;   // deterministisch: verhindert, dass der schnelle Planer den ersten Lauf vor Anfrage 3 beendet
    const a = await starten("planer-vorschlag", r.t.l1);
    const b = await starten("planer-vorschlag", r.t.l1);
    expect(b.auftragId).toBe(a.auftragId);
    const c = await starten("planer-vorschlag", r.t.l1, "2027-01");
    expect(c.status).toBe(202);
    const d = await starten("planer-vorschlag", r.t.l1, "2027-02");
    expect([d.status, d.code, d.grund]).toEqual([429, "planer-ausgelastet", "besitzer"]);
    expect((await starten("planer-vorschlag", r.t.pl1, "2027-02")).status).toBe(202);   // eine andere Person ist nicht betroffen
  });
});

describe("4. Abbruch, Ausfall, Laufzeitgrenze (Testfaden)", { timeout: 300000 }, () => {
  it("Abbruch eines laufenden Auftrags: abgebrochen, Faden beendet, Platz frei; zweiter Abbruch 409", async () => {
    globalThis.__fadenDatei = FADEN;
    const r = await raum();
    frei(true);
    const s = await starten("planer-vorschlag", r.t.l1);
    expect((await bis(s.auftragId, r.t.l1, ["laeuft"])).zustand).toBe("laeuft");
    const x = await abbrechen(s.auftragId, r.t.l1);
    expect([x.status, x.zustand]).toEqual([200, "abgebrochen"]);
    expect((await abrufen(s.auftragId, r.t.l1)).zustand).toBe("abgebrochen");
    expect((await abbrechen(s.auftragId, r.t.l1)).code).toBe("auftrag-beendet");
    for (let i = 0; i < 400 && S.AUF.planerPoolStatus().faedenBeendend > 0; i++) await new Promise((res) => setTimeout(res, 10));
    expect(S.AUF.planerPoolStatus()).toMatchObject({ laufend: 0, warteschlange: 0, faedenBeendend: 0, faeden: { belegt: 0 } });
  });
  it("Ausfall des Fadens: fehlgeschlagen mit fester Kennung und allgemeinem Text, kein Ergebnis, Platz frei", async () => {
    globalThis.__fadenDatei = FADEN;
    const r = await raum();
    frei(true);
    const s = await starten("planer-vorschlag", r.t.l1, "2027-03");
    const a = await bis(s.auftragId, r.t.l1, ENDE);
    expect([a.zustand, a.code, a.ergebnis, a.fehler]).toEqual(["fehlgeschlagen", "planer-worker-ausfall", null, "Die Berechnung ist fehlgeschlagen. Es wurde nichts verändert. Bitte später neu starten."]);
    expect(S.AUF.planerPoolStatus()).toMatchObject({ laufend: 0, faeden: { belegt: 0 } });
  });
  it("Laufzeitgrenze aus CENTRIC_PLANER_LAUFZEIT_MS: planer-zeitueberschreitung, kein Ergebnis", async () => {
    globalThis.__fadenDatei = FADEN;
    process.env.CENTRIC_PLANER_LAUFZEIT_MS = "300";
    const r = await raum();
    frei(true);
    const s = await starten("planer-vorschlag", r.t.l1);
    const a = await bis(s.auftragId, r.t.l1, ENDE);
    expect([a.zustand, a.code, a.ergebnis]).toEqual(["fehlgeschlagen", "planer-zeitueberschreitung", null]);
    expect(globalThis.__poolGrenzen.laufzeitMs).toBe(300);
  });
});

describe("5./6. Veraltete Grundlage, Neustart", { timeout: 300000 }, () => {
  it("der Bestand ändert sich während der Berechnung ⇒ veraltet, kein Vorschlag gehalten", async () => {
    /* Deterministisch per Freigabedatei im Testfaden: der schnelle Planer (n=40 < 100 ms seit W16C-PL-01) darf den Abschluss nicht vor bestandSchreiben erreichen. */
    const losDatei = path.join(wurzel, `b4s2-veraltet-${++nr}`);
    const fadenShim = path.join(wurzel, `b4s2-faden-${nr}.mjs`);
    await writeFile(fadenShim, `globalThis.__losDatei = ${JSON.stringify(losDatei)};\nawait import(${JSON.stringify(FADEN.href)});\n`);
    globalThis.__fadenDatei = pathToFileURL(fadenShim);
    const r = await raum({ n: 40 });
    frei(true);
    const n0 = S.A._vorschlaege.anzahl();
    const s = await starten("planer-vorschlag", r.t.l1);
    try {
      const vor = await bis(s.auftragId, r.t.l1, ["laeuft"]);
      expect(["wartet", "laeuft"]).toContain(vor.zustand);
      expect(vor.fortschritt === null || vor.fortschritt.phase !== "pruefen").toBe(true);   // der Abschluss hat noch nicht gelesen
      const l = await S.B.bestandLesenStreng(S.laden(), r.name);
      const m = l.bestand.mandanten[0];
      m.abweichungen = { ...m.abweichungen, "tp-1000|2026-12-30": "-" };
      expect((await S.B.bestandSchreiben(S.laden(), r.name, l.bestand, { erwarteterStand: l.stand, durch: "Pruefung" })).ok).toBe(true);
      await writeFile(losDatei, "1");
      const a = await bis(s.auftragId, r.t.l1, ENDE);
      expect([a.zustand, a.code, a.ergebnis]).toEqual(["veraltet", "seit-vorschlag-geaendert", null]);
      expect(S.A._vorschlaege.anzahl()).toBe(n0);
    } finally {
      await writeFile(losDatei, "1").catch(() => {});
      await rm(losDatei, { force: true }).catch(() => {});
    }
  });
  it("Verbessern: der Bestand ändert sich während der Berechnung ⇒ veraltet, keine Liste gehalten oder an den neuen Stand gebunden (Testfaden, 2 s)", async () => {
    globalThis.__fadenDatei = FADEN;
    const r = await raum();
    frei(true);
    const { _listen } = await import("../server/lib/planer-verbessern-aktion.mjs");
    const n0 = _listen.anzahl();
    const ym = "2027-05";
    const s = await starten("planer-verbessern", r.t.l1, ym);
    expect(s.status).toBe(202);
    expect((await bis(s.auftragId, r.t.l1, ["laeuft"])).zustand).toBe("laeuft");
    const l = await S.B.bestandLesenStreng(S.laden(), r.name);
    const m = l.bestand.mandanten[0];
    m.abweichungen = { ...m.abweichungen, [`tp-1000|${ym}-10`]: "-" };
    expect((await S.B.bestandSchreiben(S.laden(), r.name, l.bestand, { erwarteterStand: l.stand, durch: "Pruefung" })).ok).toBe(true);
    const a = await bis(s.auftragId, r.t.l1, ENDE);
    expect([a.zustand, a.code, a.ergebnis]).toEqual(["veraltet", "seit-vorschlag-geaendert", null]);
    expect(_listen.anzahl()).toBe(n0);
  });
  it("Neustart (Pool und Aufträge weg) ⇒ 404 auftrag-unbekannt; ein neuer Start geht", async () => {
    const r = await raum();
    frei(true);
    const s = await starten("planer-vorschlag", r.t.l1);
    await S.AUF.planerAuftraegeSchliessen();
    expect((await abrufen(s.auftragId, r.t.l1)).code).toBe("auftrag-unbekannt");
    const neu = await nachAuftrag(anfrage, await starten("planer-vorschlag", r.t.l1), r.t.l1);
    expect(neu.status).toBe(201);
  });
});

describe("7. Minimierte Projektion für den Faden", { timeout: 300000 }, () => {
  it("eingereiht wird nur der eigene Betrieb ohne Kontakt-, Nachrichten-, Protokoll- und Erreichbarkeitsdaten", async () => {
    const r = await raum({ zweiter: true });
    frei(true);
    await nachAuftrag(anfrage, await starten("planer-vorschlag", r.t.l1), r.t.l1);
    const b = globalThis.__eingereiht[0].bestand;
    const text = JSON.stringify(b);
    for (const x of ["Vertraulicher", "Geheimstraße", "betrieb-kontakt", "fremd@", "Fremdbetrieb", "@example.org", "pushSchluessel", "modulprotokoll"])
      expect(text.includes(x), x).toBe(false);
    expect(Object.keys(b).every((k) => S.AUF.FADEN_FELDER.includes(k) || /schichtmodell/i.test(k))).toBe(true);
    expect([b.id, b.name, b.kontakt, b.nachrichten]).toEqual(["m1", undefined, undefined, undefined]);   // der Name steht nur noch am Standort (Standortliste wird gebraucht)
  });
  it("gleiche Planungsgrundlage und gleiches Ergebnis wie mit dem vollen Betrieb; Lesezugriffe der Rechenkette ⊆ FADEN_FELDER (Drift)", async () => {
    const { rechnen } = await import("../server/lib/planer-rechenworker.mjs");
    const { vorschlagBasis } = await import("../server/lib/engine/planer-uebernahme.mjs");
    const m = betrieb(12);
    m.anfragen = [{ id: "a1", personId: "tp-1000", datum: `${YM}-05`, art: "frei" }];
    m.aenderungen = [{ am: "2026-11-01", text: "x" }];
    const p = S.AUF.projektionFuerFaden(m);
    expect(vorschlagBasis(p, YM)).toBe(vorschlagBasis(m, YM));
    for (const art of ["vorschlag", "verbessern"]) {
      const opt = art === "vorschlag" ? { freigabe: true } : {};
      const voll = rechnen({ art, bestand: structuredClone(m), ym: YM, heute: "2026-11-30", optionen: opt });
      const teil = rechnen({ art, bestand: structuredClone(p), ym: YM, heute: "2026-11-30", optionen: opt });
      expect(teil.ok, art).toBe(true);
      expect(JSON.stringify(teil), art).toBe(JSON.stringify(voll));
      /* Aufzeichnen, welche Felder die Rechenkette berührt (jeder Wert als Proxy): alle müssen in der Positivliste stehen. */
      const beruehrt = new Set();
      const huelle = {};
      for (const [k, v] of Object.entries(structuredClone(m)))
        huelle[k] = v && typeof v === "object" ? new Proxy(v, { get: (t, x, rec) => { beruehrt.add(k); return Reflect.get(t, x, rec); },
          has: (t, x) => { beruehrt.add(k); return Reflect.has(t, x); }, ownKeys: (t) => { beruehrt.add(k); return Reflect.ownKeys(t); } }) : v;
      expect(rechnen({ art, bestand: huelle, ym: YM, heute: "2026-11-30", optionen: opt }).ok).toBe(true);
      const ausserhalb = [...beruehrt].filter((k) => !S.AUF.FADEN_FELDER.includes(k));
      expect(ausserhalb, art).toEqual([]);
      expect(beruehrt.size, art).toBeGreaterThan(8);   // die Aufzeichnung greift wirklich
    }
  });
});

describe("7b. Personenfelder im Faden: jedes Feld des Katalogs ist entschieden (C5)", () => {
  it("Katalog (sicht.mjs PERSONENFELDER) ∩ Positivliste PLANER_PERSONENFELDER = diese Liste; Lohn-, Bank-, Notizfelder und Personalnummer nie im Faden", async () => {
    const { PERSONENFELDER } = await import("../server/lib/sicht.mjs");
    const { PLANER_PERSONENFELDER, PLANER_NIE_PERSONENFELDER } = await import("../server/lib/engine/planer-uebernahme.mjs");
    const erlaubt = new Set(PLANER_PERSONENFELDER);
    /* Diese Felder gehen in Planungsgrundlage UND Faden (dieselbe Positivliste, damit die Basis gleich bleibt). Seit der datensparsamen
       Planer-Projektion (Betreiberentscheidung 29.11.) NICHT mehr: Lohn-/Bankfelder, Notizen, Personalnummer und die nicht gelesenen Felder —
       Entscheidung je Katalogfeld: pruefungen/intelligence-planer-projektion.test.js, docs/acc45/WP-I7-nachweis.md „Datensparsame Planer-Projektion“. */
    expect(PERSONENFELDER.filter((f) => erlaubt.has(f)).sort()).toEqual(["anonym", "arbeitszeitverteilung", "austritt", "bereich", "bereitschaftOptOut", "einschraenkungen", "eintritt", "funktion", "geburtsdatum",
      "geburtstag", "id", "imSchichtdienst", "kompetenzNachweise", "kontobuchungen", "mutterschutz", "mutterschutzEinwilligungen", "nachname", "nachtvorsorge", "qualNachweise",
      "qualifikationen", "rolle", "schichtdienstAb", "schichtmodellZuordnungen", "schutz", "schwerbehindert", "sichtbereich", "springer", "startsaldo", "status", "stundenuebertrag", "teilzeit",
      "unterbrechungen", "verfuegbarkeit", "vorname", "wochenstunden", "zugehoerigkeit"]);
    for (const f of PLANER_NIE_PERSONENFELDER) expect(erlaubt.has(f), f).toBe(false);
  });
});

describe("8. Speicher-Konfiguration und Zustand des Pools", () => {
  it("Standard: 2 Fäden, Heap 192/24 MB, Laufzeit 90 s; Bedarf ≤ 2048 MB = compose.yml, Reserve ≥ 20 %; 512/64 wird zurückgesetzt; ungültig ⇒ Standard", async () => {
    const k = S.AUF.planerPoolKonfiguration({});
    expect(k.grenzen).toMatchObject({ worker: 2, warteschlange: 8, warteschlangeMb: 32, speicherMb: 192, jungMb: 24, laufzeitMs: 90000, wiederverwendenMs: 0,
      ergebnisMb: 8, gehaltenMb: 8, haltenMs: 300000 });
    expect(S.POOL.speicherHoechstMb(k.grenzen)).toBe(236);
    // 320 Hauptprozess + 32 + 8 + 32 (Bytegrenzen, C1) + 2 × (236 + 48) + 2 Import-Kinder × 256 + 410 Reserve = 1882
    expect([k.ergebnisseMb, k.bedarfMb]).toEqual([32, 1882]);
    expect(k.bedarfMb).toBeLessThanOrEqual(S.AUF.SPEICHER_BUDGET.containerMb);
    // Reserve ausdrücklich ≥ 20 % des Containers, und zwar zusätzlich zu allen übrigen Posten
    expect(S.AUF.SPEICHER_BUDGET.reserveMb).toBeGreaterThanOrEqual(0.2 * S.AUF.SPEICHER_BUDGET.containerMb);
    expect(k.bedarfMb - S.AUF.SPEICHER_BUDGET.reserveMb).toBeLessThanOrEqual(0.8 * S.AUF.SPEICHER_BUDGET.containerMb);
    // Import-Kindprozesse und Schichtprüfungs-Faden im Budget = Werte der Module (Drift, R1)
    const { KIND_HEAP_MB } = await import("../server/lib/import/parser-prozess.mjs");
    const { PARSER_GLEICHZEITIG_MAX } = await import("../server/lib/import/parser.mjs");
    const { PRUEF_FADEN } = await import("../server/lib/import/schichtpruefung-faden.mjs");
    expect([S.AUF.SPEICHER_BUDGET.importKinder, S.AUF.SPEICHER_BUDGET.importKindMb]).toEqual([PARSER_GLEICHZEITIG_MAX, KIND_HEAP_MB]);
    expect(S.AUF.SPEICHER_BUDGET.pruefFaeden).toBe(PRUEF_FADEN.gleichzeitig);
    expect(S.AUF.SPEICHER_BUDGET.pruefFadenMb).toBe(S.POOL.speicherHoechstMb(PRUEF_FADEN) + S.AUF.SPEICHER_BUDGET.fadenGrundlastMb);
    expect(S.AUF.SPEICHER_BUDGET.pruefFaeden * S.AUF.SPEICHER_BUDGET.pruefFadenMb).toBe(208);
    // R1: ehrliche Spitzenrechnung inkl. PRUEF_FADEN (1882 + 208 = 2090 > 2048 ⇒ +42 MiB Defizit)
    expect(S.AUF.speicherBedarfMb(k.grenzen, k.ergebnisseMb, { mitPruefFaden: true })).toBe(2090);
    expect([k.bedarfMitPruefFadenMb, k.pruefFadenDefizitMb]).toEqual([2090, 42]);
    const zuviel = S.AUF.planerPoolKonfiguration({ CENTRIC_PLANER_WARTESCHLANGE_MB: "3000", CENTRIC_PLANER_ERGEBNISSE_MB: "1000" });
    expect([zuviel.angepasst, zuviel.grenzen.warteschlangeMb, zuviel.ergebnisseMb]).toEqual([true, 32, 32]);
    const klein = S.AUF.planerPoolKonfiguration({ CENTRIC_PLANER_WARTESCHLANGE_MB: "4", CENTRIC_PLANER_ERGEBNISSE_MB: "2" });
    expect([klein.angepasst, klein.grenzen.warteschlangeMb, klein.ergebnisseMb, klein.ungueltig]).toEqual([false, 4, 2, []]);
    expect(S.AUF.planerPoolKonfiguration({ CENTRIC_PLANER_ERGEBNISSE_MB: "0" }).ungueltig).toEqual(["CENTRIC_PLANER_ERGEBNISSE_MB"]);
    expect([k.angepasst, k.ungueltig]).toEqual([false, []]);
    const compose = await readFile(path.join(WURZEL, "deploy/compose.yml"), "utf8");
    expect(compose).toMatch(new RegExp(`^ +memory: ${S.AUF.SPEICHER_BUDGET.containerMb}m\s*$`, "m"));
    expect(compose).toMatch(new RegExp(`^ +memswap_limit: ${S.AUF.SPEICHER_BUDGET.containerMb}m\s*$`, "m"));
    const alt = S.AUF.planerPoolKonfiguration({ CENTRIC_PLANER_HEAP_MB: "512", CENTRIC_PLANER_JUNG_MB: "64" });
    expect([alt.angepasst, alt.grenzen.speicherMb, alt.grenzen.jungMb]).toEqual([true, 192, 24]);   // 2 × (512 + 96 + 8 + 48) sprengt das Budget
    expect(S.AUF.planerPoolKonfiguration({ CENTRIC_PLANER_FAEDEN: "2" }).angepasst).toBe(false);    // zwei Fäden sind der Standard
    expect(S.AUF.planerPoolKonfiguration({ CENTRIC_PLANER_FAEDEN: "8" }).angepasst).toBe(true);     // acht Fäden passen nicht in 2048m
    expect(S.AUF.planerPoolKonfiguration({ CENTRIC_PLANER_FAEDEN: "3" }).angepasst).toBe(true);     // 1882 + 284 = 2166 > 2048
    expect(S.AUF.planerPoolKonfiguration({ CENTRIC_PLANER_FAEDEN: "3", CENTRIC_PLANER_HEAP_MB: "128", CENTRIC_PLANER_JUNG_MB: "16" }).bedarfMb).toBe(1938);   // drei Fäden mit 128/16 passen
    const u = S.AUF.planerPoolKonfiguration({ CENTRIC_PLANER_LAUFZEIT_MS: "1e9", CENTRIC_PLANER_HEAP_MB: "-5", CENTRIC_PLANER_JE_BETRIEB: "4" });
    expect([u.ungueltig.sort(), u.grenzen.laufzeitMs, u.grenzen.speicherMb, u.grenzen.jeMandant]).toEqual([["CENTRIC_PLANER_HEAP_MB", "CENTRIC_PLANER_LAUFZEIT_MS"], 90000, 192, 4]);
  });
  it("die Namen sind als Konfiguration klassifiziert (Release-Gate G3) und in .env.example beschrieben", async () => {
    const kl = JSON.parse(await readFile(path.join(WURZEL, "docs/acc45/RELEASE-SCHALTER.json"), "utf8"));
    const env = await readFile(path.join(WURZEL, ".env.example"), "utf8");
    expect(Object.values(S.AUF.PLANER_POOL_UMGEBUNG)).toEqual(expect.arrayContaining(["CENTRIC_PLANER_WARTESCHLANGE_MB", "CENTRIC_PLANER_ERGEBNISSE_MB"]));
    for (const n of Object.values(S.AUF.PLANER_POOL_UMGEBUNG)) {
      expect(kl.variablen[n], n).toEqual({ klasse: "konfiguration" });
      expect(env, n).toMatch(new RegExp(`^# ${n}=`, "m"));
    }
  });
  it("status() des Pools (alle Betriebe) erreicht keinen Weg: kein Aufruf in server/funktionen, server.mjs", async () => {
    const dateien = (await readdir(path.join(WURZEL, "server/funktionen"))).filter((d) => d.endsWith(".mjs")).map((d) => path.join(WURZEL, "server/funktionen", d));
    for (const f of [...dateien, path.join(WURZEL, "server.mjs")]) {
      const q = (await readFile(f, "utf8")).replace(/\/\*[\s\S]*?\*\//g, "");
      expect(q, f).not.toMatch(/planerPoolStatus|rechenpoolErzeugen|\.status\(\)\s*[,;)]/);
    }
  });
});

describe("8b. Bytegrenzen im Hauptprozess (C1)", { timeout: 300000 }, () => {
  it("Warteschlange: wartende Bestandskopien zusammen höchstens warteschlangeMb ⇒ sonst 429-Grund „speicher“; laufende zählen nicht", async () => {
    globalThis.__fadenDatei = FADEN;
    const MB = 1048576;
    const p = S.POOL.rechenpoolErzeugen({ grenzen: S.POOL.rechenpoolGrenzen({ worker: 1, warteschlange: 100, jeRaum: 100, jeMandant: 100, jeBesitzer: 20, warteschlangeMb: 1 }) });
    try {
      const b = S.AUF.projektionFuerFaden(betrieb(4));
      const basis = S.POOL.ergebnisGroesse(b, 1e9);
      expect(basis).toBeLessThan(0.5 * MB);
      const gross = { ...b, fuell: "x".repeat(Math.ceil((0.6 * MB - basis) / 2)) };   // rund 0,6 MB geschätzt
      const rein = (wer) => p.einreihen({ art: "vorschlag", besitz: { raum: "r", mandantId: "m1", wer }, bestand: gross, ym: YM, heute: "2026-11-30", optionen: { freigabe: true } });
      const a = rein("p:a"), w = rein("p:b"), x = rein("p:c");
      expect([a.ok, w.ok]).toEqual([true, true]);           // a läuft (Kopie im Faden), w wartet (0,6 MB)
      expect(x).toEqual({ ok: false, code: "planer-ausgelastet", grund: "speicher" });
      expect(p.status()).toMatchObject({ warteschlange: 1, zaehler: { abgelehntSpeicher: 1 } });
      expect(p.status().warteschlangeByte).toBeGreaterThan(0.5 * MB);
      expect(p.abbrechen(w.auftragId, { raum: "r", mandantId: "m1", wer: "p:b" }).ok).toBe(true);
      expect(rein("p:c").ok).toBe(true);                     // Platz wieder frei
    } finally { await p.schliessen(); }
  });
  it("Auftragsspeicher: Wiederholung des Abrufs bekommt dasselbe Ergebnis, nach nachAbrufMs 404; Bytegrenze verwirft erst Abgeholte; zu groß ⇒ fehlgeschlagen", async () => {
    const r = await raum();
    frei(true);
    const a1 = await bis((await starten("planer-vorschlag", r.t.l1)).auftragId, r.t.l1, ENDE);
    expect(a1.zustand).toBe("fertig");
    const nochmal = await abrufen(a1.auftragId, r.t.l1);
    expect(nochmal.ergebnis).toEqual(a1.ergebnis);           // nicht nach dem ersten Abruf verworfen
    /* Bytegrenze knapp über einem Datensatz: der zweite fertige verdrängt den schon abgeholten ersten. */
    S.AUF._pruefhaken.ergebnisseByte = Math.floor(1.5 * S.POOL.ergebnisGroesse(a1.ergebnis, 1e9));
    const a2 = await bis((await starten("planer-vorschlag", r.t.l2)).auftragId, r.t.l2, ENDE);
    expect([a2.zustand, (await abrufen(a1.auftragId, r.t.l1)).code]).toEqual(["fertig", "auftrag-unbekannt"]);
    expect((await abrufen(a2.auftragId, r.t.l2)).zustand).toBe("fertig");
    /* Nach dem ersten Abruf im Endzustand noch nachAbrufMs, dann verworfen. */
    vi.setSystemTime(Date.now() + S.AUF.AUFTRAG_HOECHST.nachAbrufMs + 1000);   // Uhr ist schon fest (beforeEach), nur vorstellen
    expect((await abrufen(a2.auftragId, r.t.l2)).code).toBe("auftrag-unbekannt");
    vi.setSystemTime(UHR_FEST);   // zurück auf die feste Uhr, nicht auf die echte (Kalenderbombe)
    S.AUF._pruefhaken.ergebnisseByte = 1;
    const a3 = await bis((await starten("planer-vorschlag", r.t.pl1)).auftragId, r.t.pl1, ENDE);
    expect([a3.zustand, a3.code, a3.ergebnis]).toEqual(["fehlgeschlagen", "planer-ergebnis-zu-gross", null]);
  });
});

describe("9. Ereignisschleife bleibt frei (relativ, ohne feste Wanduhrgrenze)", { timeout: 300000 }, () => {
  it("größte Verzögerung während der Berechnung im Faden < 1/4 der Dauer derselben Berechnung im Hauptfaden", async () => {
    const { rechnen } = await import("../server/lib/planer-rechenworker.mjs");
    /* W16C-PL-01 beschleunigt n=40/80 unter 200 ms; n=220 hält die Referenzlast sicher > 200 ms (ohne die Prüfung abzuschwächen). */
    const r = await raum({ n: 220 });
    frei(true);
    const t0 = performance.now();
    rechnen({ art: "vorschlag", bestand: S.AUF.projektionFuerFaden(betrieb(220)), ym: YM, heute: "2026-11-30", optionen: { freigabe: true } });
    const imHauptfaden = performance.now() - t0;
    let groesste = 0, letzte = performance.now();
    const uhr = setInterval(() => { const j = performance.now(); groesste = Math.max(groesste, j - letzte - 10); letzte = j; }, 10);
    try {
      const s = await starten("planer-vorschlag", r.t.l1);
      expect((await bis(s.auftragId, r.t.l1, ENDE)).zustand).toBe("fertig");
    } finally { clearInterval(uhr); }
    expect(imHauptfaden).toBeGreaterThan(200);   // die Berechnung ist groß genug, um ein Blockieren zu sehen
    expect(groesste).toBeLessThan(imHauptfaden / 4);
  });
});

describe("10. Größenschätzung ohne vollen Durchlauf (Review-Hinweis b)", () => {
  it("dünn besetztes Feld, viele Schlüssel, BigInt, Map: obere Schranke greift, bevor durchlaufen wird", () => {
    const { ergebnisGroesse } = S.POOL;
    let zugriffe = 0;
    const feld = new Proxy(new Array(1000000), { get: (t, k, rec) => { if (typeof k === "string" && /^\d+$/.test(k)) zugriffe++; return Reflect.get(t, k, rec); } });
    expect(ergebnisGroesse({ x: feld }, 1000000)).toBe(Infinity);
    expect(zugriffe).toBe(0);
    const viele = Object.fromEntries(Array.from({ length: 100000 }, (_, i) => [`k${i}`, 0]));
    let gelesen = 0;
    const objekt = new Proxy(viele, { get: (t, k, rec) => { gelesen++; return Reflect.get(t, k, rec); } });
    expect(ergebnisGroesse({ x: objekt }, 1000)).toBe(Infinity);
    expect(gelesen).toBeLessThan(100);
    expect(ergebnisGroesse({ x: 2n ** 4000000n }, 100000)).toBe(Infinity);   // rund 500 KB als BigInt
    expect(ergebnisGroesse({ x: new Map(Array.from({ length: 10000 }, (_, i) => [i, i])) }, 1000)).toBe(Infinity);
    let tief = {}; for (let i = 0; i < 100000; i++) tief = { t: tief };
    expect(ergebnisGroesse(tief, 1000)).toBe(Infinity);                     // tiefe Verschachtelung ohne Stapelüberlauf
    expect(ergebnisGroesse({ a: [1, 2, 3], b: "xy" }, 1000000)).toBeLessThan(1000);
  });
});
