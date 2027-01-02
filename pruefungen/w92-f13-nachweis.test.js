/* ==========================================================================
   W92 F13-Nachweis (ENTSCHEIDUNG-1900 F13): Leitung und Planung dürfen eigene ungestempelte Zeit erfassen bzw. beantragen,
   aber nicht abschließend selbst genehmigen — auf keinem Weg (Rollen, Codes, Stapel, indirekte Speicherwege).

   A1–A2  Anlegen: Korrekturantrag (gestempelter Tag) und Selbstauskunft (ungestempelter Tag) von Leitung und Planung → offen.
   F1–F6  Jeder Freigabeweg weist die eigene Person ab: Einzel (Antrag, Selbstauskunft, direkte Korrektur), Stapel (PUT),
          Teilweg (bestand/teile), Import, Wiederherstellung, zweite Identität/andere Rolle/Platzhalter, Betreiberfreigabe.
   Nur Tests, kein Produktumfang. Raum X: l1 Leitung, l2 zweite Identität von l1 (gleiche Personalnummer), p1 und p2 Planung,
   a1 Beschäftigte. Nur erfundene Daten, Wegwerfablage im Temp-Verzeichnis; alle Schalter aus (außer dem Teilweg in F3).
   ========================================================================== */
import { describe, it, expect, beforeAll, afterAll, vi } from "vitest";
import { mkdtemp, rm, readFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";

const WIRT = "127.0.0.1:3000";
const RX = "w92-f13-x";
const T0 = Date.UTC(2026, 11, 4, 9, 0, 0);
let wurzel, zustand, laden, daten, B, K, ZF, BZ, sitzungAnlegen, vorherKlaerungsfrist;
let nr = 0, jetzt = T0;
const setzeZeit = (ms) => { jetzt = ms; vi.setSystemTime(new Date(ms)); };

const anfrage = async (pfad, { methode = "POST", rumpf, token } = {}) => {
  nr += 1;
  const kopf = { host: WIRT, origin: `http://${WIRT}`, "x-forwarded-for": `10.92.${Math.floor(nr / 250) % 250}.${nr % 250}`,
    ...(token ? { authorization: `Bearer ${token}` } : {}), ...(methode !== "GET" ? { "content-type": "application/json" } : {}) };
  const a = await daten(new Request(`http://${WIRT}/api/${pfad}`, { method: methode, headers: kopf,
    ...(methode === "GET" ? {} : { body: JSON.stringify(rumpf || {}) }) }), {});
  const text = await a.text();
  let d = {}; try { d = JSON.parse(text); } catch { /* leer */ }
  return { status: a.status, roh: text, ...d };
};
const ROLLEN = { l1: "leitung", l2: "leitung", p1: "planer", p2: "planer", a1: "mitarbeiter" };
const PNR = { l1: "1000", l2: "1000", p1: "2000", p2: "2002", a1: "3000" };
const person = (id) => ({ id, vorname: "Testperson", nachname: id.toUpperCase(), rolle: ROLLEN[id], bereich: "e1", status: "aktiv",
  personalnummer: PNR[id], geburtstag: "1985-01-01", wochenstunden: 39, eintritt: "2020-01-01", zugehoerigkeit: [{ ab: "2020-01-01", einheitId: "e1" }],
  angelegtAm: "2026-01-01T00:00:00.000Z" });
const ZUGANG = {};
async function zugangAnlegen(id) {
  nr += 1;
  const schluessel = `pruef-${RX}-${id}-${nr}`;
  const am = new Date(jetzt - 60 * 86400_000).toISOString();
  await K.kontoSchreiben(laden(), schluessel, { bestand: RX, rolle: ROLLEN[id], person: id, betrieb: 0, mandantId: "m1",
    name: `Testperson ${id.toUpperCase()}`, angelegt: am });
  const fid = BZ.rollenZweifaktorId(schluessel);
  await laden().setJSON(`zweifaktor:${fid}`, { stand: "aktiv", geheimnis: ZF.verschluesseln(Buffer.from(`geheim-${RX}-${id}`), fid),
    generation: 1, aktiviert: am });
  ZUGANG[id] = schluessel;
}
const token = async (id, extra = {}) => {
  const rolle = Object.hasOwn(extra, "rolle") ? extra.rolle : ROLLEN[id];
  const person = Object.hasOwn(extra, "person") ? extra.person : id;
  const mandantId = Object.hasOwn(extra, "mandantId") ? extra.mandantId : "m1";
  const passtZuZugang = !!ZUGANG[id] && rolle === ROLLEN[id] && person === id && mandantId === "m1";
  return (await sitzungAnlegen({ bestand: RX, name: `Testperson ${String(id).toUpperCase()}`,
    rolle, person, betrieb: 0, mandantId, einheit: null, ...(passtZuZugang ? { konto: ZUGANG[id] } : {}), ...extra },
    24 * 3600 * 1000)).token;
};
const mandant = async () => (await B.bestandLesen(laden(), RX)).bestand.mandanten[0];
const stempel = (d) => ({ start: "06:02", startAm: `${d}T05:02:00.000Z`, ende: "14:01", endeAm: `${d}T13:01:00.000Z` });
const IST = { start: "06:02", ende: "14:01", bestaetigt: true, grund: "" };
const ALTIST = { start: "06:00", ende: "14:00", bestaetigt: true, grund: "" };
const GRUND_B = "Rückfrage beim Betrieb am 04.12.: Übergabe dauerte länger (erfunden)";

async function betreiberMitFaktor() {
  nr += 1;
  const schluessel = `pruef-betreiber-${RX}-${nr}`;
  await K.kontoSchreiben(laden(), schluessel, { bestand: RX, rolle: "betreiber", person: null, betrieb: 0, mandantId: null,
    name: "Betreiber", angelegt: "2026-01-01T00:00:00.000Z" });
  const id = BZ.betreiberZweifaktorId(schluessel);
  const ein = await ZF.zweifaktorBeginnen(laden(), id, { name: "Betreiber" });
  const geheim = ZF.base32Dekodieren(ein.geheimnis);
  expect((await ZF.zweifaktorBestaetigen(laden(), id, ZF.hotp(geheim, ZF.schrittZu(jetzt)), jetzt)).ok ?? true).toBeTruthy();
  const code = () => { setzeZeit(jetzt + 30_000); return ZF.hotp(geheim, ZF.schrittZu(jetzt)); };
  const t = (await sitzungAnlegen({ bestand: RX, name: "Betreiber", rolle: "betreiber", person: null, betrieb: 0, mandantId: null,
    einheit: null, konto: schluessel, zweifaktor: true }, 24 * 3600 * 1000)).token;
  return { t, code };
}

beforeAll(async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  setzeZeit(T0);
  wurzel = await mkdtemp(path.join(tmpdir(), "centric-w92-f13-"));
  zustand = await mkdtemp(path.join(tmpdir(), "centric-w92-f13-zustand-"));
  process.env.CENTRIC_DATEN = wurzel;
  process.env.CENTRIC_ZUSTAND = zustand;
  process.env.CENTRIC_ABLAGE = "dateien";
  process.env.CENTRIC_PFEFFER = "pfeffer-nur-zum-pruefen-w92-f13-0123456789";
  vorherKlaerungsfrist = process.env.CENTRIC_KORREKTUR_KLAERUNGSFRIST;
  process.env.CENTRIC_KORREKTUR_KLAERUNGSFRIST = "aus";
  const { getStore } = await import("../server/lib/ablage.mjs");
  laden = () => getStore({ name: "centric", consistency: "strong" });
  const schutz = await import("../server/lib/schutz.mjs");
  for (const art of Object.keys(schutz.GRENZEN)) schutz.GRENZEN[art] = { ...schutz.GRENZEN[art], versuche: 100000 };
  daten = (await import("../server/funktionen/daten.mjs")).default;
  B = await import("../server/lib/bestand.mjs");
  K = await import("../server/lib/konten.mjs");
  ZF = await import("../server/lib/zweifaktor.mjs");
  BZ = await import("../server/lib/betreiber-zweifaktor.mjs");
  ({ sitzungAnlegen } = await import("../server/lib/sitzungen.mjs"));
  /* Gestempelt: l1 und p1 am 01.12. (Korrekturantrag). Ungestempelt, geplant (Selbstauskunft): l1 und p1 am 02. und 03.12.
     Ungestempelte gewöhnliche Ist-Zeit am 27.11. für alle (Stapel, Teilweg, Wiederherstellung). */
  const ein = {}, erf = {}, abw = {};
  for (const id of ["l1", "p1"]) {
    ein[`${id}|2026-12-01`] = stempel("2026-12-01"); erf[`${id}|2026-12-01`] = { ...IST };
    abw[`${id}|2026-12-02`] = "F"; abw[`${id}|2026-12-03`] = "F";
  }
  for (const id of ["l1", "p1", "p2", "a1"]) erf[`${id}|2026-11-27`] = { ...ALTIST };
  await B.bestandSchreiben(laden(), RX, { version: 9, mandanten: [{ id: "m1", name: "Haus", einheiten: [{ id: "e1", name: "WB 1" }],
    einstellungen: { ruhezeit: 11 }, dienstarten: [{ id: "F", name: "Früh", start: "06:00", ende: "14:00", pause: 30 }],
    personen: ["l1", "l2", "p1", "p2", "a1"].map(person), abweichungen: abw, abwesenheiten: [], erfassung: erf, einstempeln: ein,
    anfragen: [], nachrichten: [] }] }, { durch: "Pruefung" });
  for (const id of ["l1", "p1", "p2"]) await zugangAnlegen(id);
}, 60000);
afterAll(async () => {
  delete process.env.CENTRIC_TEILSPEICHERUNG;
  if (vorherKlaerungsfrist === undefined) delete process.env.CENTRIC_KORREKTUR_KLAERUNGSFRIST;
  else process.env.CENTRIC_KORREKTUR_KLAERUNGSFRIST = vorherKlaerungsfrist;
  vi.useRealTimers();
  if (wurzel) await rm(wurzel, { recursive: true, force: true });
  if (zustand) await rm(zustand, { recursive: true, force: true });
});

/** Jede Sitzung, mit der dieselbe Person auftreten kann: eigener Code, zweite Identität, andere Rolle. */
const selbe = async (id) => id === "l1"
  ? [["l1", await token("l1")], ["l2 (zweite Identität)", await token("l2")], ["l1 als Planung", await token("l1", { rolle: "planer" })]]
  : [["p1", await token("p1")], ["p1 als Leitung", await token("p1", { rolle: "leitung" })]];
const ANTRAG = {}, SA = {};
async function speichern(t, aenderung) {
  const g = await anfrage("bestand", { methode: "GET", token: t });
  expect(g.status, g.roh).toBe(200);
  const b = JSON.parse(JSON.stringify(g.bestand));
  aenderung(b.mandanten[0].erfassung);
  return anfrage("bestand", { methode: "PUT", token: t, rumpf: { bestand: b, etag: g.etag, durch: "Pruefung" } });
}

describe("A Anlegen: Leitung und Planung erfassen bzw. beantragen eigene Zeit", { timeout: 120000 }, () => {
  it("A1 Korrekturantrag zum eigenen gestempelten Tag → 200, Status offen; Ist und Stempel unverändert", async () => {
    for (const id of ["l1", "p1"]) {
      const r = await anfrage("korrektur-antrag", { token: await token(id), rumpf: { datum: "2026-12-01", start: "05:55", ende: "14:30",
        pause: 30, grund: "Übergabe dauerte länger als geplant" } });
      expect(r.status, `${id} ${r.roh}`).toBe(200);
      expect(r.antrag.status).toBe("offen");
      ANTRAG[id] = r.antrag.id;
      const m = await mandant();
      expect(m.einstempeln[`${id}|2026-12-01`].antraege.at(-1)).toMatchObject({ id: ANTRAG[id], status: "offen" });
      expect(m.erfassung[`${id}|2026-12-01`]).toEqual(IST);
    }
  });
  it("A2 Selbstauskunft (eigene ungestempelte Zeit) → 200, Antrag offen, noch keine bestätigte Ist-Zeit", async () => {
    for (const id of ["l1", "p1"]) {
      const r = await anfrage("zeit-bestaetigen", { token: await token(id), rumpf: { datum: "2026-12-02", start: "06:00", ende: "14:00",
        grund: "Dienst ohne Stempel, Uhr defekt" } });
      expect(r.status, `${id} ${r.roh}`).toBe(200);
      const e = (await mandant()).erfassung[`${id}|2026-12-02`];
      expect(e.selbstauskunft.status).toBe("offen");
      expect(e.bestaetigt).not.toBe(true);
      SA[id] = e.selbstauskunft.id;
    }
  });
});

describe("F Freigabewege weisen die eigene Person ab", { timeout: 120000 }, () => {
  it("F1 Einzel: eigenen Korrekturantrag genehmigen, eigene Selbstauskunft genehmigen, eigene Zeit direkt korrigieren → 403", async () => {
    const vorher = await mandant();
    for (const id of ["l1", "p1"]) {
      for (const [wer, t] of await selbe(id)) {
        const a = await anfrage("korrektur-entscheiden", { token: t, rumpf: { personId: id, datum: "2026-12-01", antragId: ANTRAG[id],
          entscheidung: "genehmigt" } });
        expect([a.status, a.code], `Antrag ${wer}: ${a.roh}`).toEqual([403, "SELBSTKORREKTUR"]);
        const s = await anfrage("selbstauskunft-entscheiden", { token: t, rumpf: { personId: id, datum: "2026-12-02", antragId: SA[id],
          entscheidung: "genehmigt" } });
        expect([s.status, s.code], `Selbstauskunft ${wer}: ${s.roh}`).toEqual([403, "VIER_AUGEN"]);
        const k = await anfrage("stempel-korrektur", { token: t, rumpf: { personId: id, datum: "2026-12-01", start: "06:00", ende: "14:30",
          pause: 30, grund: "Zeit laut Dienstbuch korrigiert" } });
        expect([k.status, k.code], `Korrektur ${wer}: ${k.roh}`).toEqual([403, "SELBSTKORREKTUR"]);
      }
      /* Platzhalter-Code (gemeinsamer Selbststart): entscheidet nie. */
      const pl = await token(id, { platzhalter: true });
      const a = await anfrage("korrektur-entscheiden", { token: pl, rumpf: { personId: id, datum: "2026-12-01", antragId: ANTRAG[id],
        entscheidung: "genehmigt" } });
      expect([a.status, a.code], a.roh).toEqual([403, "platzhalter-zugang"]);
      const s = await anfrage("selbstauskunft-entscheiden", { token: pl, rumpf: { personId: id, datum: "2026-12-02", antragId: SA[id],
        entscheidung: "genehmigt" } });
      expect([s.status, s.code], s.roh).toEqual([403, "platzhalter-zugang"]);
    }
    const m = await mandant();
    expect(m.erfassung).toEqual(vorher.erfassung);
    expect(m.einstempeln).toEqual(vorher.einstempeln);
  });
  it("F2 Stapel (PUT): eigene offene Selbstauskunft als genehmigt speichern, eigene Ist-Zeit mit fremden zusammen → 403, nichts geändert", async () => {
    const vorher = (await mandant()).erfassung;
    for (const id of ["l1", "p1"]) {
      for (const [wer, t] of await selbe(id)) {
        const k = `${id}|2026-12-02`;
        const gen = await speichern(t, (e) => { e[k] = { ...e[k], bestaetigt: true, selbstauskunft: { ...e[k].selbstauskunft, status: "genehmigt" } }; });
        /* Eine Selbstauskunft entscheidet nie das Speichern (für niemanden) — die Sperre greift vor der Eigenprüfung. */
        expect([gen.status, gen.code], `genehmigt ${wer}: ${gen.roh}`).toEqual([403, "STEMPEL_UNVERAENDERLICH"]);
        const stapel = await speichern(t, (e) => { e["a1|2026-11-27"] = { ...e["a1|2026-11-27"], ende: "15:00" };
          e[`${id}|2026-11-27`] = { ...e[`${id}|2026-11-27`], ende: "15:00" }; });
        expect([stapel.status, stapel.code], `Stapel ${wer}: ${stapel.roh}`).toEqual([403, "SELBSTKORREKTUR"]);
        const neu = await speichern(t, (e) => { e[`${id}|2026-12-03`] = { start: "06:00", ende: "14:00", bestaetigt: true, grund: "" }; });
        expect([neu.status, neu.code], `neu ${wer}: ${neu.roh}`).toEqual([403, "SELBSTKORREKTUR"]);
      }
    }
    expect((await mandant()).erfassung).toEqual(vorher);
  });
  it("F3 Teilweg (bestand/teile): eigene Selbstauskunft genehmigen bzw. eigene Ist-Zeit ändern → 403, nichts geändert", async () => {
    process.env.CENTRIC_TEILSPEICHERUNG = "true";
    try {
      for (const id of ["l1", "p1"]) {
        for (const [wer, t] of await selbe(id)) {
          const g = await anfrage("bestand", { methode: "GET", token: t });
          expect(g.teile && g.teile.epoche, g.roh.slice(0, 200)).toBeTruthy();
          const e = g.bestand.mandanten[0].erfassung;
          const k1 = `${id}|2026-12-02`, k2 = `${id}|2026-11-27`;
          for (const [code, z] of [["STEMPEL_UNVERAENDERLICH", { feld: "erfassung", k: k1, alt: e[k1], neu: { ...e[k1], bestaetigt: true,
            selbstauskunft: { ...e[k1].selbstauskunft, status: "genehmigt" } } }],
          ["SELBSTKORREKTUR", { feld: "erfassung", k: k2, alt: e[k2], neu: { ...e[k2], ende: "16:00" } }]]) {
            const r = await anfrage("bestand/teile", { token: t, rumpf: { format: 1, epoche: g.teile.epoche, durch: "Pruefung", zellen: [z] } });
            expect([r.status, r.code], `${wer} ${z.k}: ${r.roh}`).toEqual([403, code]);
            expect((await mandant()).erfassung[z.k]).toEqual(z.alt);
          }
        }
      }
    } finally { delete process.env.CENTRIC_TEILSPEICHERUNG; }
  });
  it("F4 Import kennt weder Ist-Erfassung noch Stempel noch Anträge — kein Freigabeweg", async () => {
    const src = await readFile(new URL("../server/funktionen/import.mjs", import.meta.url), "utf8");
    expect(/\berfassung\b|einstempeln|selbstauskunft|antraege/.test(src)).toBe(false);
  });
  it("F5 Betreiberfreigabe: nicht aus einer Sitzung der Person; im Betrieb mit entscheidender zweiter Person nie (KEINE_KLAERUNG)", async () => {
    for (const id of ["l1", "p1"]) {
      for (const [art, datum, antragId] of [["Antrag", "2026-12-01", ANTRAG[id]], ["Selbstauskunft", "2026-12-02", SA[id]]]) {
        const rumpf = { mandantId: "m1", personId: id, datum, antragId, grund: GRUND_B, zweifaktor: "123456" };
        for (const [wer, t] of await selbe(id)) {
          const r = await anfrage("korrektur-betreiberfreigabe", { token: t, rumpf });
          expect(r.status, `${art} ${wer}: ${r.roh}`).toBe(403);
        }
        const fa = await betreiberMitFaktor();
        const k = await anfrage("korrektur-betreiberfreigabe", { token: fa.t, rumpf: { ...rumpf, zweifaktor: fa.code() } });
        expect([k.status, k.code], `${art} ${id}: ${k.roh}`).toEqual([409, "KEINE_KLAERUNG"]);
      }
    }
    const m = await mandant();
    expect([m.einstempeln["l1|2026-12-01"].antraege.at(-1).status, m.einstempeln["p1|2026-12-01"].antraege.at(-1).status]).toEqual(["offen", "offen"]);
    expect([m.erfassung["l1|2026-12-02"].selbstauskunft.status, m.erfassung["p1|2026-12-02"].selbstauskunft.status]).toEqual(["offen", "offen"]);
  });
  /* W92 rot gefunden, W94 behoben: POST /api/wiederherstellen nahm ungestempelte Ist-Zeiten aus der Sicherung — die Leitung
     drehte so die Entscheidung einer zweiten Person über ihre eigene Zeit zurück. Jetzt bleiben Ist-Zeiten aus dem jetzigen Stand. */
  it("F6 Wiederherstellung: die Leitung spielt keine eigene Ist-Zeit zurück, über die eine zweite Person entschieden hat", async () => {
    const tl = await token("l1");
    const s = await anfrage("sicherung", { token: tl });
    expect(s.status, s.roh).toBe(200);
    /* Zweite Person (p1, entscheidend) korrigiert die ungestempelte Ist-Zeit der Leitung am 27.11. */
    const k = "l1|2026-11-27";
    const p = await speichern(await token("p1"), (e) => { e[k] = { ...e[k], ende: "12:00" }; });
    expect(p.status, p.roh).toBe(200);
    const nachP1 = (await mandant()).erfassung[k];
    expect(nachP1.ende).toBe("12:00");
    /* Die Leitung spielt die Sicherung zurück: ihre eigene Ist-Zeit darf dadurch nicht wieder auf den alten Wert gehen. */
    const g = await anfrage("bestand", { methode: "GET", token: tl });
    const w = await anfrage("wiederherstellen", { token: tl, rumpf: { marke: s.marke, etag: g.etag } });
    expect((await mandant()).erfassung[k], `wiederherstellen ${w.status}: ${w.roh.slice(0, 300)}`).toEqual(nachP1);
  });
  /* W94: nicht nur die eigene Person — sonst drehten zwei Leitungen die Korrekturen der jeweils anderen zurück. Ist-Zeiten
     (Erfassung mit Selbstauskünften) sind Belege wie Stempel: Eine normale Rücksicherung lässt sie, wie sie heute sind —
     geändert, neu oder gelöscht. Der Plan kommt aus der Sicherung. Abgeschlossene Monate samt Lohnexport behält der Restore
     schon (abschlussBeiWiederherstellung, monatsabschluss-lib.test.js „abschlussBeiWiederherstellung“). */
  it("F7 Wiederherstellung: Ist-Zeiten anderer Personen (geändert, neu, gelöscht) bleiben; der Plan kommt zurück", async () => {
    const tl = await token("l1");
    const s = await anfrage("sicherung", { token: tl });
    expect(s.status, s.roh).toBe(200);
    const vorher = (await mandant()).erfassung;
    const tp = await token("p1");
    const g0 = await anfrage("bestand", { methode: "GET", token: tp });
    const b0 = JSON.parse(JSON.stringify(g0.bestand));
    const m0 = b0.mandanten[0];
    m0.erfassung["a1|2026-11-27"] = { ...m0.erfassung["a1|2026-11-27"], ende: "11:00" };   // geändert (zweite Person p1)
    m0.erfassung["a1|2026-11-26"] = { ...ALTIST, ende: "13:00" };                         // neu
    delete m0.erfassung["p2|2026-11-27"];                                                  // gelöscht
    m0.abweichungen = { ...m0.abweichungen, "a1|2026-12-10": "F" };                       // Plan
    const p = await anfrage("bestand", { methode: "PUT", token: tp, rumpf: { bestand: b0, etag: g0.etag, durch: "Pruefung" } });
    expect(p.status, p.roh).toBe(200);
    const nachP1 = (await mandant()).erfassung;
    expect(nachP1["p2|2026-11-27"]).toBeUndefined();
    expect(vorher["p2|2026-11-27"]).toBeTruthy();
    for (const wer of ["l1", "l2"]) {
      const t = await token(wer);
      const g = await anfrage("bestand", { methode: "GET", token: t });
      const w = await anfrage("wiederherstellen", { token: t, rumpf: { marke: s.marke, etag: g.etag } });
      expect(w.status, `${wer} ${w.roh.slice(0, 300)}`).toBe(200);
      const m = await mandant();
      expect(m.erfassung, wer).toEqual(nachP1);
      expect(m.abweichungen["a1|2026-12-10"], wer).toBeUndefined();
    }
  });
  it("F8 Datenrettung (Freigabe eines Verwalters, Ausnahmeweg): Ist-Zeiten wie in der Sicherung; ohne Freigabe 403, nichts geändert", async () => {
    const SI = await import("../server/lib/sicherungen.mjs");
    const tl = await token("l1");
    const s = await anfrage("sicherung", { token: tl });
    expect(s.status, s.roh).toBe(200);
    const inSicherung = (await mandant()).erfassung;
    const p = await speichern(await token("p1"), (e) => { e["a1|2026-11-27"] = { ...e["a1|2026-11-27"], ende: "10:00" }; });
    expect(p.status, p.roh).toBe(200);
    const nachP1 = (await mandant()).erfassung;
    let g = await anfrage("bestand", { methode: "GET", token: tl });
    const ohne = await anfrage("wiederherstellen", { token: tl, rumpf: { marke: s.marke, etag: g.etag, datenrettung: true } });
    expect(ohne.status, ohne.roh).toBe(403);
    expect((await mandant()).erfassung).toEqual(nachP1);
    await SI.datenrettungFreigeben(laden(), { raum: RX, betrieb: "m1", marke: s.marke, grund: "Prüfung Datenrettung (erfunden)", durch: "Verwalter" });
    g = await anfrage("bestand", { methode: "GET", token: tl });
    const mit = await anfrage("wiederherstellen", { token: tl, rumpf: { marke: s.marke, etag: g.etag, datenrettung: true } });
    expect(mit.status, mit.roh.slice(0, 300)).toBe(200);
    expect((await mandant()).erfassung).toEqual(inSicherung);
    /* W96: die Zahl der zurückgedrehten Ist-Zeiten steht in Antwort, Betriebsprotokoll und Spur (vorher istAnders=0). */
    expect(mit.istZeiten).toEqual({ quelle: "sicherung", anzahl: 1 });
    const m = await mandant();
    expect(m.protokoll[0].text).toMatch(/1 Ist-Zeit\(en\) wie in der Sicherung übernommen \(Datenrettung\)/);
    const spur = await (await import("../server/lib/schutz.mjs")).spurLesen(1);
    expect(spur.some((z) => z.art === "schreiben" && z.ausgang === "erfolg" && /Ist-Zeiten wie in der Sicherung: 1/.test(String(z.zusatz)))).toBe(true);
  });
  it("W96 normale Wiederherstellung: Zahl der behaltenen Ist-Zeiten in Antwort und Spur; Stempel nur der Sicherung nie ohne Ist-Zeit", async () => {
    const tl = await token("l1");
    const s = await anfrage("sicherung", { token: tl });
    expect(s.status, s.roh).toBe(200);
    const p = await speichern(await token("p1"), (e) => { e["a1|2026-11-27"] = { ...e["a1|2026-11-27"], ende: "09:30" }; });
    expect(p.status, p.roh).toBe(200);
    /* ein Stempel, den nur die Sicherung hat (synthetisch: heute samt Ist entfernt, etwa vom Datenschutzlauf); er kommt
       zurück (WP-06) — vorher ohne seine Ist-Zeit, jetzt mit der Ist-Zeit der Sicherung */
    const gesp = await B.bestandLesen(laden(), RX);
    const sicherung = await laden().get(`sicherung:${RX}:${s.marke}`, { type: "json" });
    const sm = sicherung.mandant;
    expect(sm.id).toBe("m1");
    sm.einstempeln = { ...(sm.einstempeln || {}), "a1|2026-11-20": stempel("2026-11-20") };
    sm.erfassung = { ...(sm.erfassung || {}), "a1|2026-11-20": IST };
    await laden().setJSON(`sicherung:${RX}:${s.marke}`, sicherung);
    expect(gesp.bestand.mandanten[0].einstempeln["a1|2026-11-20"]).toBeUndefined();
    const g = await anfrage("bestand", { methode: "GET", token: tl });
    const w = await anfrage("wiederherstellen", { token: tl, rumpf: { marke: s.marke, etag: g.etag } });
    expect(w.status, w.roh.slice(0, 300)).toBe(200);
    /* W104: getrennt gezählt — 1 behaltene Ist-Zeit, 1 Ist-Zeit mit ihrem Stempel aus der Sicherung, kein Stempel ohne Ist. */
    expect(w.istZeiten).toEqual({ quelle: "jetzt", anzahl: 1, ausSicherung: 1 });
    expect(w.stempelOhneIst ?? 0).toBe(0);
    const m = await mandant();
    expect(m.einstempeln["a1|2026-11-20"]).toEqual(stempel("2026-11-20"));
    expect(m.erfassung["a1|2026-11-20"], "kein Stempel ohne Ist-Zeit").toEqual(IST);
    for (const k of Object.keys(m.einstempeln || {})) if (m.einstempeln[k].ende) expect(m.erfassung, k).toHaveProperty(k);
    expect(m.erfassung["a1|2026-11-27"].ende).toBe("09:30");
    expect(m.protokoll[0].text).toMatch(/1 Ist-Zeit\(en\) aus dem aktuellen Stand behalten/);
    expect(m.protokoll[0].text).toMatch(/1 Stempel nur in der Sicherung samt Ist-Zeit übernommen/);
    expect(m.protokoll[0].text).not.toMatch(/ohne Ist-Zeit/);
  });
  /* W104 (Opus, niedrig): Hat die Sicherung zum Stempel keine Ist-Zeit, kommt der Stempel allein zurück. Zahl und Text sagen
     genau das — nicht „samt Ist-Zeit“, und istZeiten zählt ihn nicht als übernommene Ist-Zeit. */
  it("W104 Stempel nur in der Sicherung ohne Ist-Zeit: getrennt gezählt und benannt", async () => {
    const tl = await token("l1");
    const s = await anfrage("sicherung", { token: tl });
    expect(s.status, s.roh).toBe(200);
    const sicherung = await laden().get(`sicherung:${RX}:${s.marke}`, { type: "json" });
    const sm = sicherung.mandant;
    sm.einstempeln = { ...(sm.einstempeln || {}), "a1|2026-11-19": stempel("2026-11-19"), "a1|2026-11-18": stempel("2026-11-18") };
    sm.erfassung = { ...(sm.erfassung || {}), "a1|2026-11-18": IST };
    delete sm.erfassung["a1|2026-11-19"];
    await laden().setJSON(`sicherung:${RX}:${s.marke}`, sicherung);
    const g = await anfrage("bestand", { methode: "GET", token: tl });
    const w = await anfrage("wiederherstellen", { token: tl, rumpf: { marke: s.marke, etag: g.etag } });
    expect(w.status, w.roh.slice(0, 300)).toBe(200);
    expect(w.istZeiten).toEqual({ quelle: "jetzt", anzahl: 0, ausSicherung: 1 });
    expect(w.stempelOhneIst).toBe(1);
    const m = await mandant();
    expect(m.einstempeln["a1|2026-11-19"]).toEqual(stempel("2026-11-19"));
    expect(m.erfassung["a1|2026-11-19"]).toBeUndefined();
    expect(m.erfassung["a1|2026-11-18"]).toEqual(IST);
    expect(m.protokoll[0].text).toMatch(/1 Stempel nur in der Sicherung samt Ist-Zeit übernommen/);
    expect(m.protokoll[0].text).toMatch(/1 Stempel nur in der Sicherung ohne Ist-Zeit übernommen \(die Sicherung hat keine\)/);
    const spur = await (await import("../server/lib/schutz.mjs")).spurLesen(1);
    expect(spur.some((z) => z.art === "schreiben" && z.ausgang === "erfolg"
      && /1 Stempel nur in der Sicherung samt Ist-Zeit übernommen · 1 Stempel nur in der Sicherung ohne Ist-Zeit übernommen/.test(String(z.zusatz)))).toBe(true);
  });
});

/* W96 (Opus-Befund): Betriebshandbuch und Restore-Anleitung sagen, dass versehentlich gelöschte Ist-Zeiten nur über die
   Datenrettung zurückkommen. */
describe("W96 Unterlagen Ist-Zeiten und Datenrettung", () => {
  it("Betriebshandbuch und Restore-Anleitung nennen den einzigen Weg", async () => {
    const bh = await readFile(new URL("../docs/BETRIEBSHANDBUCH.md", import.meta.url), "utf8");
    const ra = await readFile(new URL("../docs/RESTORE-ANLEITUNG.md", import.meta.url), "utf8");
    expect(bh).toMatch(/Versehentlich gelöschte Ist-Zeiten lassen sich nur über die Datenrettung\s+zurückholen/);
    expect(ra).toMatch(/versehentlich gelöschte Ist-Zeiten lassen sich nur über die Datenrettung zurückholen/);
    expect(bh).toMatch(/Schichtmodelle\s+und Ist-Zeiten wie in der Sicherung/);
  });
});
