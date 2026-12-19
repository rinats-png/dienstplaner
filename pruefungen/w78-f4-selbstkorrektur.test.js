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
   N1–N6  Nacharbeit nach dem Opus-Review („ja nach Korrektur“): über die Zeit von Leitung und Planung entscheidet nur, wessen
          Person (Serverstempel angelegtAm) UND persönlicher Zugang mit zweitem Faktor seit 30 Tagen bestehen (sonst 403
          ENTSCHEIDENDE_NEU; für die Ein-Personen-Erkennung zählt sie nicht); eine geänderte Personalnummer beginnt die Frist
          neu; Selbstauskunft im Ein-Personen-Betrieb über die Betreiberfreigabe; Personalnummer normalisiert verglichen.
   Raum C: l5 Leitung (alt); p6 neu angelegt (alter Zugang), p7 alte Person mit neuem Zugang, p8 ohne zweiten Faktor,
   p10 ohne Zugang — keine von ihnen entscheidet über l5.
   Raum A: l1 Leitung, l2 zweite Identität von l1 (gleiche Personalnummer), p1 Planung, a1 Beschäftigte.
   Raum B: nur l9 (Leitung) und a9 (Beschäftigte). Nur erfundene Daten, Wegwerfablage im Temp-Verzeichnis.
   ========================================================================== */
import { describe, it, expect, beforeAll, afterAll, vi } from "vitest";
import { mkdtemp, rm, readFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";

const WIRT = "127.0.0.1:3000";
const RA = "w78-f4-a", RB = "w78-f4-b", RC = "w78-f4-c";
const T0 = Date.UTC(2026, 11, 4, 9, 0, 0);
let wurzel, zustand, laden, daten, B, S, K, ZF, BZ, sitzungAnlegen, vorherKlaerungsfrist;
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
const ROLLEN = { l1: "leitung", l2: "leitung", p1: "planer", a1: "mitarbeiter", l9: "leitung", a9: "mitarbeiter",
  l5: "leitung", p6: "planer", p7: "planer", p8: "planer", p10: "planer" };
const PNR = { l1: "1000", l2: "1000", p1: "2000", a1: "3000", l9: "9000", a9: "9001", l5: "5000", p6: "5006", p7: "5007", p8: "5008", p10: "5010" };
const ALT = "2026-01-01T00:00:00.000Z";
const NEU_ANGELEGT = new Set(["p6"]);
const person = (id) => ({ id, vorname: "Testperson", nachname: id.toUpperCase(), rolle: ROLLEN[id], bereich: "e1", status: "aktiv",
  personalnummer: PNR[id], geburtstag: "1985-01-01", wochenstunden: 39, eintritt: "2020-01-01", zugehoerigkeit: [{ ab: "2020-01-01", einheitId: "e1" }],
  angelegtAm: NEU_ANGELEGT.has(id) ? new Date(T0).toISOString() : ALT });
/** Persönlicher Zugang (Code) mit wahlweise eingerichtetem zweitem Faktor (wie w59); `tage`: seit wann gebunden bzw. eingerichtet. */
const ZUGANG = {};
async function zugangAnlegen(raum, id, { tage = 60, faktor = true } = {}) {
  nr += 1;
  const schluessel = `pruef-${raum}-${id}-${nr}`;
  const am = new Date(jetzt - tage * 86400_000).toISOString();
  await K.kontoSchreiben(laden(), schluessel, { bestand: raum, rolle: ROLLEN[id], person: id, betrieb: 0, mandantId: "m1",
    name: `Testperson ${id.toUpperCase()}`, angelegt: am });
  if (faktor) {
    const fid = BZ.rollenZweifaktorId(schluessel);
    await laden().setJSON(`zweifaktor:${fid}`, { stand: "aktiv", geheimnis: ZF.verschluesseln(Buffer.from(`geheim-${raum}-${id}`), fid),
      generation: 1, aktiviert: am });
  }
  ZUGANG[`${raum}/${id}`] = schluessel;
}
const token = async (raum, id, extra = {}) => (await sitzungAnlegen({ bestand: raum, name: `Testperson ${String(id).toUpperCase()}`,
  rolle: ROLLEN[id] || "leitung", person: id, betrieb: 0, mandantId: "m1", einheit: null,
  ...(ZUGANG[`${raum}/${id}`] ? { konto: ZUGANG[`${raum}/${id}`] } : {}), ...extra }, 24 * 3600 * 1000)).token;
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
  vorherKlaerungsfrist = process.env.CENTRIC_KORREKTUR_KLAERUNGSFRIST;
  process.env.CENTRIC_KORREKTUR_KLAERUNGSFRIST = "aus";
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
  const mB = betrieb(["l9", "a9"], einB, erfB);
  mB.abweichungen = { "l9|2026-12-01": "F" };   // geplanter Dienst für die Selbstauskunft (N5)
  await B.bestandSchreiben(laden(), RB, { version: 9, mandanten: [mB] }, { durch: "Pruefung" });
  /* Raum C: l5 gestempelt am 01.–03.12., ungestempelt am 27.11. */
  const einC = {}, erfC = {};
  for (const d of ["2026-12-01", "2026-12-02", "2026-12-03"]) { einC[`l5|${d}`] = stempel(d); erfC[`l5|${d}`] = { ...IST }; }
  erfC["l5|2026-11-27"] = { start: "06:00", ende: "14:00", bestaetigt: true, grund: "" };
  await B.bestandSchreiben(laden(), RC, { version: 9, mandanten: [betrieb(["l5", "p6", "p7", "p8", "p10"], einC, erfC)] }, { durch: "Pruefung" });
  /* Zugänge: in Raum A die entscheidende Planung p1 (alt, mit Faktor); in Raum C l5 alt, p6 alt (Person neu), p7 neu, p8 ohne Faktor. */
  await zugangAnlegen(RA, "p1");
  await zugangAnlegen(RC, "l5");
  await zugangAnlegen(RC, "p6");
  await zugangAnlegen(RC, "p7", { tage: 2 });
  await zugangAnlegen(RC, "p8", { faktor: false });
}, 60000);
afterAll(async () => {
  delete process.env.CENTRIC_TEILSPEICHERUNG;
  if (vorherKlaerungsfrist === undefined) delete process.env.CENTRIC_KORREKTUR_KLAERUNGSFRIST;
  else process.env.CENTRIC_KORREKTUR_KLAERUNGSFRIST = vorherKlaerungsfrist;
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
    /* W204 (Opus R9 MITTEL): Weglassen des eigenen Schlüssels im Voll-PUT ist Löschen — 403, auch als zweite Identität. */
    for (const id of ["l1", "l2"]) {
      const weg = await speichern(await token(RA, id), (e) => { delete e["l1|2026-11-27"]; });
      expect([weg.status, weg.code], `${id} ${weg.roh}`).toEqual([403, "SELBSTKORREKTUR"]);
    }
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
    /* W204 (Opus R9 MITTEL): Weglassen aus dem Zugang ohne Person — 403, der Eintrag bleibt. */
    const weg = await speichern(ohne, (e) => { delete e["l1|2026-11-27"]; });
    expect([weg.status, weg.code], weg.roh).toEqual([403, "SELBSTKORREKTUR"]);
    expect((await mandant(RA)).erfassung["l1|2026-11-27"]).toBeTruthy();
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

describe("N Nacharbeit (Opus „ja nach Korrektur“): neue Zweitidentität, Selbstauskunft, Personalnummer", { timeout: 120000 }, () => {
  const NEU = "ENTSCHEIDENDE_NEU";
  let antragL5;
  it("N1 Ein-Personen-Erkennung: neue Person, neuer Zugang, Zugang ohne Faktor oder ohne Zugang zählen nicht → Klärung", async () => {
    const a = await antrag(RC, "l5", "2026-12-01");
    antragL5 = a.antrag.id;
    expect(a.antrag.selbstKlaerung).toBe(true);
  });
  it("N2 Genehmigen, direkt korrigieren, Speichern: über die Zeit der Leitung entscheidet keine zu neue Person (403, nichts geändert)", async () => {
    const vorher = await mandant(RC);
    for (const id of ["p6", "p7", "p8", "p10"]) {
      const t = await token(RC, id);
      const g = await entscheiden(t, "l5", "2026-12-01", antragL5);
      expect([g.status, g.code], `${id} ${g.roh}`).toEqual([403, NEU]);
      const k = await korrektur(t, "l5", "2026-12-02");
      expect([k.status, k.code], `${id} ${k.roh}`).toEqual([403, NEU]);
      const p = await speichern(t, (e) => ende(e, "l5|2026-11-27"));
      expect([p.status, p.code], `${id} ${p.roh}`).toEqual([403, NEU]);
    }
    const m = await mandant(RC);
    expect([m.erfassung, m.einstempeln]).toEqual([vorher.erfassung, vorher.einstempeln]);
  });
  it("N3 im Ein-Personen-Fall entscheidet der Betreiber (keine KEINE_KLAERUNG), einmalig", async () => {
    const { t, code } = await betreiberMitFaktor(RC);
    const r = await anfrage("/api/korrektur-betreiberfreigabe", { token: t, rumpf: { mandantId: "m1", personId: "l5", datum: "2026-12-01",
      antragId: antragL5, grund: GRUND_B, zweifaktor: code() } });
    expect(r.status, r.roh).toBe(200);
    expect((await mandant(RC)).erfassung["l5|2026-12-01"].ende).toBe("14:30");
  });
  it("N4 Personalnummer geändert: die Frist beginnt neu — p1 entscheidet nicht mehr über die Leitung; ein neuer Antrag ist Klärung", async () => {
    const t = await token(RA, "l1");
    const g = await anfrage("bestand", { methode: "GET", token: t });
    const b = JSON.parse(JSON.stringify(g.bestand));
    b.mandanten[0].personen = b.mandanten[0].personen.map((x) => (x.id === "p1" ? { ...x, personalnummer: "2001" } : x));
    const put = await anfrage("bestand", { methode: "PUT", token: t, rumpf: { bestand: b, etag: g.etag, durch: "Pruefung" } });
    expect(put.status, put.roh).toBe(200);
    const p1 = (await mandant(RA)).personen.find((x) => x.id === "p1");
    expect([p1.personalnummer, p1.angelegtAm]).toEqual(["2001", new Date(jetzt).toISOString()]);
    const k = await korrektur(await token(RA, "p1"), "l1", "2026-12-01");
    expect([k.status, k.code], k.roh).toEqual([403, NEU]);
  });
  it("N5 Selbstauskunft der einzigen Leitung: selbst 403 VIER_AUGEN; Betreiberfreigabe (Faktor, Grund, einmalig, sichtbar)", async () => {
    const tl = await token(RB, "l9");
    const st = await anfrage("zeit-bestaetigen", { token: tl, rumpf: { datum: "2026-12-01", start: "06:00", ende: "14:00", grund: "Dienst ohne Stempel, Uhr defekt" } });
    expect(st.status, st.roh).toBe(200);
    const id = (await mandant(RB)).erfassung["l9|2026-12-01"].selbstauskunft.id;
    const selbst = await anfrage("selbstauskunft-entscheiden", { token: tl, rumpf: { personId: "l9", datum: "2026-12-01", antragId: id, entscheidung: "genehmigt" } });
    expect([selbst.status, selbst.code], selbst.roh).toEqual([403, "VIER_AUGEN"]);
    const { t, code } = await betreiberMitFaktor(RB);
    const rumpf = { mandantId: "m1", personId: "l9", datum: "2026-12-01", antragId: id, grund: GRUND_B };
    const kurz = await anfrage("/api/korrektur-betreiberfreigabe", { token: t, rumpf: { ...rumpf, grund: "kurz", zweifaktor: code() } });
    expect(kurz.status).toBe(422);
    const r = await anfrage("/api/korrektur-betreiberfreigabe", { token: t, rumpf: { ...rumpf, zweifaktor: code() } });
    expect(r.status, r.roh).toBe(200);
    const e = (await mandant(RB)).erfassung["l9|2026-12-01"];
    expect([e.bestaetigt, e.start, e.ende, e.selbstauskunft.status]).toEqual([true, "06:00", "14:00", "genehmigt"]);
    expect(e.selbstauskunft.entschieden).toMatchObject({ durch: { name: "Betreiber", rolle: "betreiber", personId: null },
      wann: new Date(jetzt).toISOString(), betreiberFreigabe: { grund: GRUND_B } });
    const g = await anfrage("bestand", { methode: "GET", token: tl });
    expect(g.bestand.mandanten[0].erfassung["l9|2026-12-01"].selbstauskunft.entschieden.durch.rolle).toBe("betreiber");
    expect((await anfrage("/api/korrektur-betreiberfreigabe", { token: t, rumpf: { ...rumpf, zweifaktor: code() } })).status).toBe(409);
  });
  it("N6 Personalnummer normalisiert (trim, Groß-/Kleinschreibung) wie die Eindeutigkeitsprüfung; Meldung „eigene Zeit“ beim Speichern", async () => {
    const { gleicheIdentitaet } = await import("../server/lib/lohnfreigabe-vergabe.mjs");
    const m = { personen: [{ id: "x", personalnummer: "AB-12" }, { id: "y", personalnummer: " ab-12 " }, { id: "z", personalnummer: "ab-13" }] };
    expect([gleicheIdentitaet(m, "x", "y"), gleicheIdentitaet(m, "x", "z")]).toEqual([true, false]);
    const r = await speichern(await token(RA, "l1"), (e) => ende(e, "l1|2026-11-27", "16:30"));
    expect([r.status, r.code], r.roh).toEqual([403, "SELBSTKORREKTUR"]);
    expect(r.text).toMatch(/^Eigene Zeit: bitte Korrektur beantragen/);
    const sp = await readFile(new URL("../src/speicher.js", import.meta.url), "utf8");
    expect(sp).toContain('e.code === "SELBSTKORREKTUR"');
  });
  it("N7 Rollenwechsel in eine entscheidende Rolle (Leitung, Planung) beginnt die Frist neu (W82, auch für die Lohnfreigabe)", async () => {
    /* Leitung vergibt „leitung“ nicht über das Speichern (Rang); geprüft am Serverstempel-Schritt selbst (rechte.mjs ruft ihn
       bei jedem Speichern), dazu Gegenproben: Wechsel in eine nicht entscheidende Rolle und unveränderte Rolle behalten ihn. */
    const LP = await import("../server/lib/lohnfreigabe-person.mjs");
    const am = new Date(jetzt).toISOString();
    const alt = { personen: [{ id: "x", vorname: "A", nachname: "B", rolle: "planer", angelegtAm: ALT },
      { id: "y", vorname: "C", nachname: "D", rolle: "mitarbeiter", angelegtAm: ALT },
      { id: "z", vorname: "E", nachname: "F", rolle: "leitung", angelegtAm: ALT },
      { id: "w", vorname: "G", nachname: "H", rolle: "leitung", angelegtAm: ALT }] };
    const neu = { personen: [{ ...alt.personen[0], rolle: "leitung" }, { ...alt.personen[1], rolle: "leitung" },
      { ...alt.personen[2], rolle: "mitarbeiter" }, { ...alt.personen[3] }] };
    const aus = LP.lohnfreigabeAusGespeichert(alt, neu, { am });
    expect(aus.personen.map((p) => p.angelegtAm)).toEqual([am, am, ALT, ALT]);
    /* Gleich: die entscheidenden Rollen sind genau die vergebbaren mit staff.edit. */
    const R = await import("../server/lib/rechte.mjs");
    expect([...LP.ENTSCHEIDENDE_ROLLEN].sort()).toEqual(R.ROLLEN_VERGEBBAR.filter((r) => R.darf(r, "staff.edit")).sort());
  });
});
describe("R Opus-Nachprüfung R9 (W204): Zweitidentität bleibt nach Umnummerieren oder Leeren der Nummer erkannt", { timeout: 120000 }, () => {
  /* l1 und l2 sind dieselbe Person (gleiche Nummer), beide mit persönlichem Zugang samt zweitem Faktor (alt). l1 ändert die eigene
     Nummer bzw. leert sie; danach darf l2 weder korrigieren noch speichern noch genehmigen (403 SELBSTKORREKTUR). */
  async function nummerSetzen(nummer) {
    const t = await token(RA, "l1");
    const g = await anfrage("bestand", { methode: "GET", token: t });
    const b = JSON.parse(JSON.stringify(g.bestand));
    b.mandanten[0].personen = b.mandanten[0].personen.map((x) => (x.id === "l1" ? { ...x, personalnummer: nummer } : x));
    const put = await anfrage("bestand", { methode: "PUT", token: t, rumpf: { bestand: b, etag: g.etag, durch: "Pruefung" } });
    expect(put.status, put.roh).toBe(200);
    expect((await mandant(RA)).personen.find((x) => x.id === "l1").personalnummer).toBe(nummer);
  }
  let antragR = null;   // ein offener Antrag von l1 (01.12.), in R1 gestellt, in R2 erneut versucht
  async function l2Gesperrt(datum) {
    const vorher = await mandant(RA);
    const t2 = await token(RA, "l2");
    const k = await korrektur(t2, "l1", "2026-12-01");
    expect([k.status, k.code], k.roh).toEqual([403, "SELBSTKORREKTUR"]);
    const p = await speichern(t2, (e) => ende(e, "l1|2026-11-27", "17:00"));
    expect([p.status, p.code], p.roh).toEqual([403, "SELBSTKORREKTUR"]);
    antragR = antragR || (await antrag(RA, "l1", datum)).antrag.id;
    const g = await entscheiden(t2, "l1", datum, antragR);
    expect([g.status, g.code], g.roh).toEqual([403, "SELBSTKORREKTUR"]);
    const m = await mandant(RA);
    expect(m.erfassung["l1|2026-11-27"]).toEqual(vorher.erfassung["l1|2026-11-27"]);
    expect(m.erfassung["l1|2026-12-01"]).toEqual(vorher.erfassung["l1|2026-12-01"]);
    expect(m.erfassung[`l1|${datum}`]).toEqual(vorher.erfassung[`l1|${datum}`]);
  }
  it("R1 l1 nummeriert sich um → l2 bleibt Zweitidentität (Korrektur, PUT, Genehmigen: 403)", async () => {
    await zugangAnlegen(RA, "l1");
    await zugangAnlegen(RA, "l2");
    await nummerSetzen("1001");
    await l2Gesperrt("2026-12-01");
  });
  it("R2 l1 leert die Nummer → l2 bleibt Zweitidentität (403); die frühere Nummer kommt nur vom Server", async () => {
    await nummerSetzen("");
    await l2Gesperrt("2026-12-01");
    const { gleicheIdentitaet } = await import("../server/lib/lohnfreigabe-vergabe.mjs");
    const { personalnummerFristNeu, FRUEHERE_NUMMERN } = await import("../server/lib/personalnummer.mjs");
    const alt = { mandanten: [{ id: "m1", personen: [{ id: "x", personalnummer: "AB-1" }, { id: "y", personalnummer: "AB-1" }] }] };
    const neu = { mandanten: [{ id: "m1", personen: [{ id: "x", personalnummer: "AB-2", [FRUEHERE_NUMMERN]: [] },
      { id: "y", personalnummer: "AB-1" }, { id: "z", personalnummer: "AB-9", [FRUEHERE_NUMMERN]: ["ab-1"] }] }] };
    const aus = personalnummerFristNeu(alt, neu, new Date(jetzt).toISOString()).mandanten[0];
    expect(aus.personen.map((p) => p[FRUEHERE_NUMMERN])).toEqual([["ab-1"], undefined, undefined]);   // Client zählt nie
    expect([gleicheIdentitaet(aus, "x", "y"), gleicheIdentitaet(aus, "z", "y")]).toEqual([true, false]);
    /* Gegenprobe: Rundweg ohne Änderung behält die Liste aus dem gespeicherten Stand. */
    const zweit = personalnummerFristNeu({ mandanten: [aus] }, { mandanten: [{ ...aus, personen: aus.personen.map(({ [FRUEHERE_NUMMERN]: _w, ...p }) => p) }] },
      new Date(jetzt).toISOString()).mandanten[0];
    expect(zweit.personen[0][FRUEHERE_NUMMERN]).toEqual(["ab-1"]);
  });
  it("R3 Liste voll (Opus W204 MITTEL 1): Umnummerieren → 409 statt Verdrängung; l2 bleibt gesperrt", async () => {
    const { FRUEHERE_NUMMERN, FRUEHERE_MAX } = await import("../server/lib/personalnummer.mjs");
    const gesp = (await B.bestandLesen(laden(), RA)).bestand;
    const voll = Array.from({ length: FRUEHERE_MAX }, (_, i) => (i === 0 ? "1000" : `x-${i}`));
    gesp.mandanten[0].personen = gesp.mandanten[0].personen.map((x) => (x.id === "l1" ? { ...x, personalnummer: "1002", [FRUEHERE_NUMMERN]: voll } : x));
    await B.bestandSchreiben(laden(), RA, gesp, { durch: "Pruefung" });
    const t = await token(RA, "l1");
    const g = await anfrage("bestand", { methode: "GET", token: t });
    const b = JSON.parse(JSON.stringify(g.bestand));
    b.mandanten[0].personen = b.mandanten[0].personen.map((x) => (x.id === "l1" ? { ...x, personalnummer: "1003" } : x));
    const put = await anfrage("bestand", { methode: "PUT", token: t, rumpf: { bestand: b, etag: g.etag, durch: "Pruefung" } });
    expect([put.status, put.code], put.roh).toEqual([409, "PERSONALNUMMER_VERLAUF_VOLL"]);
    const l1 = (await mandant(RA)).personen.find((x) => x.id === "l1");
    expect([l1.personalnummer, l1[FRUEHERE_NUMMERN].length, l1[FRUEHERE_NUMMERN][0]]).toEqual(["1002", FRUEHERE_MAX, "1000"]);
    const k = await korrektur(await token(RA, "l2"), "l1", "2026-12-01");
    expect([k.status, k.code], k.roh).toEqual([403, "SELBSTKORREKTUR"]);
  });
  it("R4 Löschlauf (Opus W204 MITTEL 2, Nachprüfung 3c546cf2 HOCH): nur der Server-Löschlauf leert die Liste; das Speichern nie", async () => {
    const { FRUEHERE_NUMMERN, personalnummerFristNeu } = await import("../server/lib/personalnummer.mjs");
    const { anonymisiere } = await import("../server/lib/aufbewahrung.mjs");
    const { auskunftBauen } = await import("../server/lib/auskunft.mjs");
    const p = { id: "x", vorname: "A", nachname: "B", personalnummer: "AB-2", [FRUEHERE_NUMMERN]: ["ab-1"] };
    const an = JSON.parse(JSON.stringify(anonymisiere(p)));
    expect([an.personalnummer, FRUEHERE_NUMMERN in an]).toEqual(["", false]);
    const alt = { mandanten: [{ id: "m1", personen: [p] }] };
    /* Über das Speichern gesendetes `anonym: true` leert die Liste nicht (der gesendete Stand zählt nicht) — die bisherige
       Nummer kommt sogar dazu; fail-closed. */
    const aus = personalnummerFristNeu(alt, { mandanten: [{ id: "m1", personen: [an] }] }, new Date(jetzt).toISOString()).mandanten[0].personen[0];
    expect([aus.personalnummer, aus[FRUEHERE_NUMMERN]]).toEqual(["", ["ab-1", "ab-2"]]);
    /* Gespeichert anonym (Server-Löschlauf, ohne Liste): wird nicht nachgeführt, ein Client-Wert zählt nicht. */
    const altAn = { mandanten: [{ id: "m1", personen: [an] }] };
    const aus2 = personalnummerFristNeu(altAn, { mandanten: [{ id: "m1", personen: [{ ...an, personalnummer: "AB-7", [FRUEHERE_NUMMERN]: ["ab-1"] }] }] },
      new Date(jetzt).toISOString()).mandanten[0].personen[0];
    expect(FRUEHERE_NUMMERN in aus2).toBe(false);
    const m = { id: "m1", personen: [p], einheiten: [], dienstarten: [], abweichungen: {}, abwesenheiten: [], erfassung: {}, anfragen: [], nachrichten: [] };
    const a = auskunftBauen(m, p, { raum: "r", erstellt: new Date(jetzt).toISOString(), umfang: "selbst" });
    expect(JSON.stringify(a)).toContain('"ab-1"');
  });
  it("R5 Nachprüfung 3c546cf2 (HOCH): `anonym: true` per Speichern — auch in zwei Schritten — lässt die Liste stehen; l2 bleibt gesperrt", async () => {
    const { FRUEHERE_NUMMERN } = await import("../server/lib/personalnummer.mjs");
    const setze = async (aend, wer = "l1") => {
      const t = await token(RA, wer);
      const g = await anfrage("bestand", { methode: "GET", token: t });
      const b = JSON.parse(JSON.stringify(g.bestand));
      b.mandanten[0].personen = b.mandanten[0].personen.map((x) => (x.id === "l1" ? { ...x, ...aend } : x));
      return anfrage("bestand", { methode: "PUT", token: t, rumpf: { bestand: b, etag: g.etag, durch: "Pruefung" } });
    };
    const eins = await setze({ anonym: true });
    expect(eins.status, eins.roh).toBe(200);
    let l1 = (await mandant(RA)).personen.find((x) => x.id === "l1");
    expect([l1.anonym, l1[FRUEHERE_NUMMERN].includes("1000")]).toEqual([true, true]);
    const k1 = await korrektur(await token(RA, "l2"), "l1", "2026-12-01");
    expect([k1.status, k1.code], k1.roh).toEqual([403, "SELBSTKORREKTUR"]);
    /* Schritt zwei: gespeichert anonym, jetzt Nummer leeren — die Liste bleibt, l2 bleibt gesperrt (Korrektur und PUT). */
    /* l1 ist jetzt anonym und liest den Bestand nicht mehr; den zweiten Schritt macht die Zweitidentität l2. */
    const zwei = await setze({ personalnummer: "" }, "l2");
    expect([200, 409]).toContain(zwei.status);
    l1 = (await mandant(RA)).personen.find((x) => x.id === "l1");
    expect(l1[FRUEHERE_NUMMERN].includes("1000")).toBe(true);
    const k2 = await korrektur(await token(RA, "l2"), "l1", "2026-12-01");
    expect([k2.status, k2.code], k2.roh).toEqual([403, "SELBSTKORREKTUR"]);
    const p2 = await speichern(await token(RA, "l2"), (e) => ende(e, "l1|2026-11-27", "17:30"));
    expect([p2.status, p2.code], p2.roh).toEqual([403, "SELBSTKORREKTUR"]);
  });
});
