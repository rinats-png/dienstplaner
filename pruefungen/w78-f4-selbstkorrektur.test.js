/* ==========================================================================
   W78 F4 [S]: Keine Korrektur der eigenen Arbeitszeit ohne zweite Person — sperren statt zählen.

   Vorgabe: docs/acc45/ENTSCHEIDUNG-BETREIBER-2026-12-04-1500.md F4 (R9 von „zählen“ auf „sperren“ auf allen Wegen: direkte
   Korrektur, Korrekturantrag/Genehmigung, Platzhalter-/zweite Identität, mehrere Codes, Stapel, Import, Teilwege, indirekt
   über eine andere Rolle derselben Person; Ein-Personen-Betriebe: Klärungsweg ohne stille Selbstfreigabe) mit den
   Präzisierungen des Koordinators: Betreibergenehmigung nur mit frischem zweitem Faktor und Grund, einmalig je Antrag,
   protokolliert und für die Leitung sichtbar; kein Automatismus, keine Freigabe durch Zeitablauf; der Originalstempel bleibt,
   solange der Antrag offen ist, zählt der Originalwert; im Monatsabschluss ein Prüffall mit Hinweis.

   S1–S9  je Umgehungsweg ein negativer Test (403 SELBSTKORREKTUR bzw. platzhalter-zugang, nichts geändert), mit Gegenproben.
   E1–E5  Ein-Personen-Betrieb: Klärung, Monatsabschluss, Betreiberfreigabe (zweiter Faktor, Grund, einmalig, sichtbar).
   Raum A: l1 Leitung, l2 zweite Identität von l1 (gleiche Personalnummer), p1 Planung, a1 Beschäftigte.
   Raum B: nur l9 (Leitung) und a9 (Beschäftigte). Nur erfundene Daten, Wegwerfablage im Temp-Verzeichnis.
   ========================================================================== */
import { describe, it, expect, beforeAll, afterAll, vi } from "vitest";
import { mkdtemp, rm, readFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";

const WIRT = "127.0.0.1:3000";
const RA = "w78-f4-a", RB = "w78-f4-b";
const T0 = Date.UTC(2026, 11, 4, 9, 0, 0);
let wurzel, zustand, laden, daten, B, S, K, ZF, BZ, sitzungAnlegen;
let nr = 0, jetzt = T0;
const setzeZeit = (ms) => { jetzt = ms; vi.setSystemTime(new Date(ms)); };

const anfrage = async (pfad, { methode = "POST", rumpf, token } = {}) => {
  nr += 1;
  const kopf = { host: WIRT, origin: `http://${WIRT}`, "x-forwarded-for": `10.78.${Math.floor(nr / 250) % 250}.${nr % 250}`,
    ...(token ? { authorization: `Bearer ${token}` } : {}), ...(methode !== "GET" ? { "content-type": "application/json" } : {}) };
  const a = await daten(new Request(`http://${WIRT}${pfad.startsWith("/api/") ? pfad : `/api/${pfad}`}`, { method: methode, headers: kopf,
    ...(methode === "GET" ? {} : { body: JSON.stringify(rumpf || {}) }) }), {});
  const text = await a.text();
  let d = {}; try { d = JSON.parse(text); } catch { /* leer */ }
  return { status: a.status, roh: text, ...d };
};
const ROLLEN = { l1: "leitung", l2: "leitung", p1: "planer", a1: "mitarbeiter", l9: "leitung", a9: "mitarbeiter" };
const PNR = { l1: "1000", l2: "1000", p1: "2000", a1: "3000", l9: "9000", a9: "9001" };
const person = (id) => ({ id, vorname: "Testperson", nachname: id.toUpperCase(), rolle: ROLLEN[id], bereich: "e1", status: "aktiv",
  personalnummer: PNR[id], geburtstag: "1985-01-01", wochenstunden: 39, eintritt: "2020-01-01", zugehoerigkeit: [{ ab: "2020-01-01", einheitId: "e1" }] });
const token = async (raum, id, extra = {}) => (await sitzungAnlegen({ bestand: raum, name: `Testperson ${String(id).toUpperCase()}`,
  rolle: ROLLEN[id] || "leitung", person: id, betrieb: 0, mandantId: "m1", einheit: null, ...extra }, 24 * 3600 * 1000)).token;
const mandant = async (raum) => (await B.bestandLesen(laden(), raum)).bestand.mandanten[0];
const stempel = (d) => ({ start: "06:02", startAm: `${d}T05:02:00.000Z`, ende: "14:01", endeAm: `${d}T13:01:00.000Z` });
const IST = { start: "06:02", ende: "14:01", bestaetigt: true, grund: "" };
const GRUND_K = "Zeit laut Dienstbuch korrigiert";
const GRUND_B = "Rückfrage beim Betrieb am 04.12.: Übergabe dauerte länger (erfunden)";

function betrieb(personen, einstempeln, erfassung) {
  return { id: "m1", name: "Haus", einheiten: [{ id: "e1", name: "WB 1" }], einstellungen: { ruhezeit: 11 },
    dienstarten: [{ id: "F", name: "Früh", start: "06:00", ende: "14:00", pause: 30 }], personen: personen.map(person),
    abweichungen: {}, abwesenheiten: [], erfassung, einstempeln, anfragen: [], nachrichten: [] };
}

/** Betreiber mit eigenem Konto und eingerichtetem zweitem Faktor (wie w59); je Aufruf von code() ein neuer Zeitschritt. */
async function betreiberMitFaktor(raum, { faktor = true } = {}) {
  nr += 1;
  const schluessel = `pruef-betreiber-${raum}-${nr}`;
  await K.kontoSchreiben(laden(), schluessel, { bestand: raum, rolle: "betreiber", person: null, betrieb: 0, mandantId: null,
    name: "Betreiber", angelegt: "2026-01-01T00:00:00.000Z" });
  let code = () => "000000";
  if (faktor) {
    const id = BZ.betreiberZweifaktorId(schluessel);
    const ein = await ZF.zweifaktorBeginnen(laden(), id, { name: "Betreiber" });
    const geheim = ZF.base32Dekodieren(ein.geheimnis);
    expect((await ZF.zweifaktorBestaetigen(laden(), id, ZF.hotp(geheim, ZF.schrittZu(jetzt)), jetzt)).ok ?? true).toBeTruthy();
    code = () => { setzeZeit(jetzt + 30_000); return ZF.hotp(geheim, ZF.schrittZu(jetzt)); };
  }
  const t = (await sitzungAnlegen({ bestand: raum, name: "Betreiber", rolle: "betreiber", person: null, betrieb: 0, mandantId: null,
    einheit: null, konto: schluessel, zweifaktor: true }, 24 * 3600 * 1000)).token;
  return { t, code };
}

beforeAll(async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  setzeZeit(T0);
  wurzel = await mkdtemp(path.join(tmpdir(), "centric-w78-f4-"));
  zustand = await mkdtemp(path.join(tmpdir(), "centric-w78-f4-zustand-"));
  process.env.CENTRIC_DATEN = wurzel;
  process.env.CENTRIC_ZUSTAND = zustand;
  process.env.CENTRIC_ABLAGE = "dateien";
  process.env.CENTRIC_PFEFFER = "pfeffer-nur-zum-pruefen-w78-f4-0123456789";
  const { getStore } = await import("../server/lib/ablage.mjs");
  laden = () => getStore({ name: "centric", consistency: "strong" });
  const schutz = await import("../server/lib/schutz.mjs");
  for (const art of Object.keys(schutz.GRENZEN)) schutz.GRENZEN[art] = { ...schutz.GRENZEN[art], versuche: 100000 };
  S = schutz;
  daten = (await import("../server/funktionen/daten.mjs")).default;
  B = await import("../server/lib/bestand.mjs");
  K = await import("../server/lib/konten.mjs");
  ZF = await import("../server/lib/zweifaktor.mjs");
  BZ = await import("../server/lib/betreiber-zweifaktor.mjs");
  ({ sitzungAnlegen } = await import("../server/lib/sitzungen.mjs"));
  /* Raum A: gestempelt l1 an 01.–03.12., a1 am 01.12.; ungestempelt (gewöhnliche Erfassung) l1, l2, p1, a1 am 27.11. */
  const einA = {}, erfA = {};
  for (const d of ["2026-12-01", "2026-12-02", "2026-12-03"]) { einA[`l1|${d}`] = stempel(d); erfA[`l1|${d}`] = { ...IST }; }
  einA["a1|2026-12-01"] = stempel("2026-12-01"); erfA["a1|2026-12-01"] = { ...IST };
  for (const id of ["l1", "l2", "p1", "a1"]) erfA[`${id}|2026-11-27`] = { start: "06:00", ende: "14:00", bestaetigt: true, grund: "" };
  await B.bestandSchreiben(laden(), RA, { version: 9, mandanten: [betrieb(["l1", "l2", "p1", "a1"], einA, erfA)] }, { durch: "Pruefung" });
  /* Raum B: nur eine Leitung (l9); gestempelt am 20., 21. und 24.11. */
  const einB = {}, erfB = {};
  for (const d of ["2026-11-20", "2026-11-21", "2026-11-24"]) { einB[`l9|${d}`] = stempel(d); erfB[`l9|${d}`] = { ...IST }; }
  await B.bestandSchreiben(laden(), RB, { version: 9, mandanten: [betrieb(["l9", "a9"], einB, erfB)] }, { durch: "Pruefung" });
}, 60000);
afterAll(async () => {
  delete process.env.CENTRIC_TEILSPEICHERUNG;
  vi.useRealTimers();
  if (wurzel) await rm(wurzel, { recursive: true, force: true });
  if (zustand) await rm(zustand, { recursive: true, force: true });
});

const korrektur = (t, personId, datum, ende = "14:30") => anfrage("stempel-korrektur", { token: t, rumpf: { personId, datum, start: "06:00", ende,
  pause: 30, grund: GRUND_K } });
const antrag = async (raum, id, datum) => {
  const r = await anfrage("korrektur-antrag", { token: await token(raum, id), rumpf: { datum, start: "05:55", ende: "14:30", pause: 30,
    grund: "Übergabe dauerte länger als geplant" } });
  expect(r.status, r.roh).toBe(200);
  return r;
};
const entscheiden = (t, personId, datum, antragId) => anfrage("korrektur-entscheiden", { token: t,
  rumpf: { personId, datum, antragId, entscheidung: "genehmigt" } });
/** Bestand lesen (GET), einen Eintrag der Ist-Erfassung ändern und speichern (PUT). */
async function speichern(t, aenderung) {
  const g = await anfrage("bestand", { methode: "GET", token: t });
  expect(g.status, g.roh).toBe(200);
  const b = JSON.parse(JSON.stringify(g.bestand));
  aenderung(b.mandanten[0].erfassung);
  return anfrage("bestand", { methode: "PUT", token: t, rumpf: { bestand: b, etag: g.etag, durch: "Pruefung" } });
}
const ende = (erf, k, e = "15:00") => { erf[k] = { ...erf[k], ende: e }; };

describe("S Umgehungswege (Raum A)", { timeout: 120000 }, () => {
  it("S1 direkte Korrektur der eigenen Zeit → 403 SELBSTKORREKTUR, Ist und Stempel unverändert", async () => {
    const vorher = await mandant(RA);
    const r = await korrektur(await token(RA, "l1"), "l1", "2026-12-01");
    expect([r.status, r.code], r.roh).toEqual([403, "SELBSTKORREKTUR"]);
    const m = await mandant(RA);
    expect(m.erfassung["l1|2026-12-01"]).toEqual(vorher.erfassung["l1|2026-12-01"]);
    expect(m.einstempeln["l1|2026-12-01"]).toEqual(vorher.einstempeln["l1|2026-12-01"]);
  });
  it("S2 zweite Identität (anderer Code, andere Personenkennung, gleiche Personalnummer) → 403", async () => {
    const r = await korrektur(await token(RA, "l2"), "l1", "2026-12-01");
    expect([r.status, r.code], r.roh).toEqual([403, "SELBSTKORREKTUR"]);
  });
  it("S3 dieselbe Person in einer anderen Rolle (Planung) → 403", async () => {
    const r = await korrektur(await token(RA, "l1", { rolle: "planer" }), "l1", "2026-12-01");
    expect([r.status, r.code], r.roh).toEqual([403, "SELBSTKORREKTUR"]);
  });
  it("S4 Zugang ohne Person (kann die eigene Zeit sein) → 403, auch für fremde Personen; Platzhalter → 403", async () => {
    const ohne = (await sitzungAnlegen({ bestand: RA, name: "Leitung ohne Person", rolle: "leitung", person: null, betrieb: 0, mandantId: "m1",
      einheit: null }, 3600_000)).token;
    const r = await korrektur(ohne, "a1", "2026-12-01");
    expect([r.status, r.code], r.roh).toEqual([403, "SELBSTKORREKTUR"]);
    const pl = await token(RA, "l1", { platzhalter: true });
    const p = await korrektur(pl, "a1", "2026-12-01");
    expect([p.status, p.code], p.roh).toEqual([403, "platzhalter-zugang"]);
    expect((await mandant(RA)).einstempeln["a1|2026-12-01"].korrekturen).toBeUndefined();
  });
  it("S5 Gegenprobe: eine andere Person (Planung) korrigiert direkt → 200, ohne Kennzeichen", async () => {
    const r = await korrektur(await token(RA, "p1"), "l1", "2026-12-03");
    expect(r.status, r.roh).toBe(200);
    expect([r.ereignis.wer.personId, r.ereignis.selbstfreigabe, r.ereignis.selbstfreigabeMoeglich]).toEqual(["p1", undefined, undefined]);
  });
  it("S6 Antrag stellen darf die Leitung; genehmigen nicht selbst, nicht als zweite Identität, nicht in anderer Rolle; die Planung schon", async () => {
    const a = await antrag(RA, "l1", "2026-12-02");
    expect(a.antrag.selbstKlaerung).toBeUndefined();          // p1 kann entscheiden: keine Klärung
    const id = a.antrag.id;
    for (const t of [await token(RA, "l1"), await token(RA, "l2"), await token(RA, "l1", { rolle: "planer" })]) {
      const r = await entscheiden(t, "l1", "2026-12-02", id);
      expect([r.status, r.code], r.roh).toEqual([403, "SELBSTKORREKTUR"]);
    }
    const pl = await entscheiden(await token(RA, "l1", { platzhalter: true }), "l1", "2026-12-02", id);
    expect([pl.status, pl.code]).toEqual([403, "platzhalter-zugang"]);
    let m = await mandant(RA);
    expect(m.einstempeln["l1|2026-12-02"].antraege.at(-1).status).toBe("offen");
    expect(m.erfassung["l1|2026-12-02"]).toEqual(IST);
    const ok = await entscheiden(await token(RA, "p1"), "l1", "2026-12-02", id);
    expect(ok.status, ok.roh).toBe(200);
    m = await mandant(RA);
    expect([m.erfassung["l1|2026-12-02"].start, m.erfassung["l1|2026-12-02"].ende]).toEqual(["05:55", "14:30"]);
  });
  it("S7 Speichern (PUT): eigene Ist-Zeit an einem ungestempelten Tag, als Stapel mit fremden, als zweite Identität → 403; fremd → 200", async () => {
    const vorher = (await mandant(RA)).erfassung;
    const eigen = await speichern(await token(RA, "l1"), (e) => ende(e, "l1|2026-11-27"));
    expect([eigen.status, eigen.code], eigen.roh).toEqual([403, "SELBSTKORREKTUR"]);
    const stapel = await speichern(await token(RA, "l1"), (e) => { ende(e, "a1|2026-11-27"); ende(e, "l1|2026-11-27"); });
    expect([stapel.status, stapel.code], stapel.roh).toEqual([403, "SELBSTKORREKTUR"]);
    const loeschen = await speichern(await token(RA, "l1"), (e) => { e["l1|2026-11-27"] = null; });
    expect([loeschen.status, loeschen.code], loeschen.roh).toEqual([403, "SELBSTKORREKTUR"]);
    const neu = await speichern(await token(RA, "l1"), (e) => { e["l1|2026-11-26"] = { start: "06:00", ende: "14:00", bestaetigt: true, grund: "" }; });
    expect([neu.status, neu.code], neu.roh).toEqual([403, "SELBSTKORREKTUR"]);
    const zweit = await speichern(await token(RA, "l2"), (e) => ende(e, "l1|2026-11-27"));
    expect([zweit.status, zweit.code], zweit.roh).toEqual([403, "SELBSTKORREKTUR"]);
    const rolle = await speichern(await token(RA, "l1", { rolle: "planer" }), (e) => ende(e, "l1|2026-11-27"));
    expect([rolle.status, rolle.code], rolle.roh).toEqual([403, "SELBSTKORREKTUR"]);
    expect((await mandant(RA)).erfassung).toEqual(vorher);
    const fremd = await speichern(await token(RA, "l1"), (e) => ende(e, "a1|2026-11-27"));
    expect(fremd.status, fremd.roh).toBe(200);
    expect((await mandant(RA)).erfassung["a1|2026-11-27"].ende).toBe("15:00");
  });
  it("S8 Speichern aus einem Zugang ohne Person: Ist-Zeit von Leitung/Planung → 403; von Beschäftigten → 200", async () => {
    const ohne = (await sitzungAnlegen({ bestand: RA, name: "Leitung ohne Person", rolle: "leitung", person: null, betrieb: 0, mandantId: "m1",
      einheit: null }, 3600_000)).token;
    for (const k of ["l1|2026-11-27", "p1|2026-11-27"]) {
      const r = await speichern(ohne, (e) => ende(e, k, "15:30"));
      expect([r.status, r.code], `${k} ${r.roh}`).toEqual([403, "SELBSTKORREKTUR"]);
    }
    const ok = await speichern(ohne, (e) => ende(e, "a1|2026-11-27", "15:30"));
    expect(ok.status, ok.roh).toBe(200);
  });
  it("S9 Teilweg (Zelle erfassung): eigene Ist-Zeit → 403, nichts geändert; Import schreibt keine Ist-Zeiten und Stempel", async () => {
    process.env.CENTRIC_TEILSPEICHERUNG = "true";
    try {
      const t = await token(RA, "l1");
      const g = await anfrage("bestand", { methode: "GET", token: t });
      expect(g.teile && g.teile.epoche, g.roh.slice(0, 200)).toBeTruthy();
      const k = "l1|2026-11-27";
      const alt = g.bestand.mandanten[0].erfassung[k];
      const r = await anfrage("bestand/teile", { token: t, rumpf: { format: 1, epoche: g.teile.epoche, durch: "Pruefung",
        zellen: [{ feld: "erfassung", k, alt, neu: { ...alt, ende: "16:00" } }] } });
      expect([r.status, r.code], r.roh).toEqual([403, "SELBSTKORREKTUR"]);
      expect((await mandant(RA)).erfassung[k]).toEqual(alt);
    } finally { delete process.env.CENTRIC_TEILSPEICHERUNG; }
    /* Import (server/funktionen/import.mjs) kennt weder Ist-Erfassung noch Stempel — kein Weg dorthin. */
    const src = await readFile(new URL("../server/funktionen/import.mjs", import.meta.url), "utf8");
    expect(/\berfassung\b|einstempeln/.test(src)).toBe(false);
  });
});

describe("E Ein-Personen-Betrieb (Raum B): Klärung statt stiller Selbstfreigabe", { timeout: 120000 }, () => {
  let antrag21, antrag20;
  it("E1 Antrag der einzigen Leitung: offen – Klärung, Hinweis; selbst genehmigen 403; es zählt der Originalwert", async () => {
    const a = await antrag(RB, "l9", "2026-11-21");
    expect(a.antrag.selbstKlaerung).toBe(true);
    expect(a.hinweis).toMatch(/Klärung/);
    antrag21 = a.antrag.id;
    const r = await entscheiden(await token(RB, "l9"), "l9", "2026-11-21", antrag21);
    expect([r.status, r.code], r.roh).toEqual([403, "SELBSTKORREKTUR"]);
    const m = await mandant(RB);
    expect(m.erfassung["l9|2026-11-21"]).toEqual(IST);
    expect(m.einstempeln["l9|2026-11-21"].antraege.at(-1).status).toBe("offen");
    antrag20 = (await antrag(RB, "l9", "2026-11-20")).antrag.id;
  });
  it("E2 Betreiberfreigabe nur vom Betreiber mit eingerichtetem Faktor und frischem Code, mit Grund; im Betrieb mit zweiter Person nie", async () => {
    const rumpf = { mandantId: "m1", personId: "l9", datum: "2026-11-21", antragId: antrag21, grund: GRUND_B };
    const leitung = await anfrage("/api/korrektur-betreiberfreigabe", { token: await token(RB, "l9"), rumpf: { ...rumpf, zweifaktor: "123456" } });
    expect(leitung.status, leitung.roh).toBe(403);
    const ohneZf = (await sitzungAnlegen({ bestand: RB, name: "Betreiber", rolle: "betreiber", person: null, betrieb: 0, mandantId: null,
      einheit: null }, 3600_000)).token;
    expect((await anfrage("/api/korrektur-betreiberfreigabe", { token: ohneZf, rumpf: { ...rumpf, zweifaktor: "123456" } })).status).toBe(403);
    const ohneFaktor = await betreiberMitFaktor(RB, { faktor: false });
    expect((await anfrage("/api/korrektur-betreiberfreigabe", { token: ohneFaktor.t, rumpf: { ...rumpf, zweifaktor: "123456" } })).status).toBe(403);
    const { t, code } = await betreiberMitFaktor(RB);
    const ohneCode = await anfrage("/api/korrektur-betreiberfreigabe", { token: t, rumpf });
    expect(ohneCode.status, ohneCode.roh).toBe(401);
    const kurz = await anfrage("/api/korrektur-betreiberfreigabe", { token: t, rumpf: { ...rumpf, grund: "zu kurz", zweifaktor: code() } });
    expect([kurz.status, kurz.code], kurz.roh).toEqual([422, "BETREIBERFREIGABE_GRUND"]);
    /* Raum A hat eine zweite entscheidende Person (p1): dort keine Betreiberfreigabe. */
    const a = await antrag(RA, "l1", "2026-12-03");
    const fa = await betreiberMitFaktor(RA);
    const keine = await anfrage("/api/korrektur-betreiberfreigabe", { token: fa.t, rumpf: { mandantId: "m1", personId: "l1", datum: "2026-12-03",
      antragId: a.antrag.id, grund: GRUND_B, zweifaktor: fa.code() } });
    expect([keine.status, keine.code], keine.roh).toEqual([409, "KEINE_KLAERUNG"]);
    expect((await mandant(RA)).einstempeln["l1|2026-12-03"].antraege.at(-1).status).toBe("offen");
    expect((await mandant(RB)).einstempeln["l9|2026-11-21"].antraege.at(-1).status).toBe("offen");
  });
  it("E3 kein Automatismus: auch nach 40 Tagen bleibt die Klärung offen, Ist und Stempel wie vorher", async () => {
    const vorher = await mandant(RB);
    setzeZeit(jetzt + 40 * 86400_000);
    const g = await anfrage("bestand", { methode: "GET", token: await token(RB, "l9") });
    expect(g.status, g.roh).toBe(200);
    const m = await mandant(RB);
    expect(m.einstempeln["l9|2026-11-21"]).toEqual(vorher.einstempeln["l9|2026-11-21"]);
    expect(m.erfassung["l9|2026-11-21"]).toEqual(IST);
    setzeZeit(T0 + 3600_000);
  });
  it("E4 Betreiberfreigabe: Ist wie beantragt, Original bleibt; am Stempel „Betreiber“, wann, Grund (Leitung sieht es); einmalig; Spur ohne Grund", async () => {
    const original = (await mandant(RB)).einstempeln["l9|2026-11-21"];
    const { t, code } = await betreiberMitFaktor(RB);
    const rumpf = { mandantId: "m1", personId: "l9", datum: "2026-11-21", antragId: antrag21, grund: GRUND_B };
    const r = await anfrage("/api/korrektur-betreiberfreigabe", { token: t, rumpf: { ...rumpf, zweifaktor: code() } });
    expect(r.status, r.roh).toBe(200);
    const wann = new Date(jetzt).toISOString();
    const m = await mandant(RB);
    expect([m.erfassung["l9|2026-11-21"].start, m.erfassung["l9|2026-11-21"].ende]).toEqual(["05:55", "14:30"]);
    const st = m.einstempeln["l9|2026-11-21"];
    expect([st.start, st.startAm, st.ende, st.endeAm]).toEqual([original.start, original.startAm, original.ende, original.endeAm]);
    const k = st.korrekturen.at(-1);
    expect([k.wer, k.wann, k.betreiberFreigabe, k.selbstfreigabe, k.selbstfreigabeMoeglich])
      .toEqual([{ personId: null, name: "Betreiber", rolle: "betreiber" }, wann, { grund: GRUND_B }, undefined, undefined]);
    expect(st.antraege.at(-1)).toMatchObject({ status: "genehmigt", entschieden: { durch: { rolle: "betreiber", name: "Betreiber" }, wann,
      betreiberFreigabe: { grund: GRUND_B }, korrekturId: k.id } });
    /* Die Leitung sieht es in ihrem Bestand. */
    const g = await anfrage("bestand", { methode: "GET", token: await token(RB, "l9") });
    const sicht = g.bestand.mandanten[0].einstempeln["l9|2026-11-21"].korrekturen.at(-1);
    expect([sicht.wer.name, sicht.wer.rolle, sicht.wann, sicht.betreiberFreigabe]).toEqual(["Betreiber", "betreiber", wann, { grund: GRUND_B }]);
    /* einmalig je Antrag */
    const noch = await anfrage("/api/korrektur-betreiberfreigabe", { token: t, rumpf: { ...rumpf, zweifaktor: code() } });
    expect(noch.status, noch.roh).toBe(409);
    expect((await mandant(RB)).einstempeln["l9|2026-11-21"].korrekturen.length).toBe(1);
    const spur = (await S.spurLesen(1)).filter((z) => String(z.zusatz).includes("Korrektur-Betreiberfreigabe"));
    expect(spur.some((z) => z.ausgang === "erfolg" && String(z.zusatz).includes(antrag21) && String(z.zusatz).includes(k.id))).toBe(true);
    for (const z of spur) expect(String(z.zusatz)).not.toContain("Rückfrage");
  });
  it("E5 Monatsabschluss: offene Klärung ist Prüffall mit Hinweis (kein Sperrgrund wie ein gewöhnlicher Antrag); Verlauf trägt die Zahl", async () => {
    const t = await token(RB, "l9");
    const ohne = await anfrage("monatsabschluss", { token: t, rumpf: { aktion: "abschliessen", monat: "2026-11" } });
    expect([ohne.status, ohne.code], ohne.roh).toEqual([409, "ABSCHLUSS_PRUEFFAELLE"]);
    expect(ohne.offen.selbstKlaerungen).toBe(1);
    expect(ohne.offen.antraege).toBe(0);
    expect(ohne.fehler || ohne.grund || "").toMatch(/Klärung/);
    const mit = await anfrage("monatsabschluss", { token: t, rumpf: { aktion: "abschliessen", monat: "2026-11", trotzPrueffaellen: true } });
    expect(mit.status, mit.roh).toBe(200);
    const m = await mandant(RB);
    const ev = m.monatsabschluss["2026-11"].verlauf.at(-1);
    expect(ev.offen.selbstKlaerungen).toBe(1);
    expect(JSON.stringify(mit.hinweise || [])).toMatch(/Klärung/);
    /* Die Klärung bleibt offen, es zählt der Originalwert. */
    expect(m.einstempeln["l9|2026-11-20"].antraege.find((x) => x.id === antrag20).status).toBe("offen");
    expect(m.erfassung["l9|2026-11-20"]).toEqual(IST);
  });
});
