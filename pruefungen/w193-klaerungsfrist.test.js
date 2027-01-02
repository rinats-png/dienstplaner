/* ==========================================================================
   W193 = F12 Variante C, dunkel hinter CENTRIC_KORREKTUR_KLAERUNGSFRIST (Betreiberentscheidung 2026-12-05 11:00 F12 mit
   verbindlicher Fassung). Grundlage: W78 F4 (Klärungsfall „offen – Klärung“, Betreiberfreigabe je Antrag).

   OHNE Schalter (O1–O3): bytegleich wie vorher — Antrag ohne Frist, alter Hinweis, Betreiberfreigabe wie W78, „notweg“ ist 400.
   MIT Schalter:
   K1  Antrag in eigener Sache: offen – Klärung mit Frist (klaerungBis), Hinweis vor dem ersten Monatsabschluss; Originalwert gilt.
   K2  keine Selbstgenehmigung, keine Zweitidentität (gleiche Personalnummer) — auch nicht nach Fristende.
   K3  Betreiberweg für gewöhnliche Fälle gesperrt (409 BETREIBERWEG_GESPERRT); Notweg „datenrettung“ nur mit Begründung
       (≥ 40 Zeichen), zweitem Faktor und objektivem Kriterium (sonst 409 NOTWEG_OHNE_KRITERIUM): Auftrag der Leitung am Fall
       (K3b, nur die Leitung setzt ihn) oder Integritätsbefund (K3c). Der Notweg genehmigt NIE: Fall bleibt offen, Ist bleibt,
       beantragter Wert nicht übernommen; einmalig, vermerkt am Fall und in der Spur (ohne Grund).
   K4  Sichtbarkeit: Leitung sieht Original, beantragten Wert, Status offen und Frist.
   K5  Monatsabschluss: Prüffall mit Klärungsfrist-Hinweis (nicht „genehmigen kann nur der Betreiber“).
   K6  keine Genehmigung durch Zeitablauf: nach drei Monatsabschlüssen bleibt der Antrag offen, Ist = Original;
       gewöhnlicher Weg 409 KLAERUNGSFRIST_ABGELAUFEN; nachträglicher Klärungsweg mit Begründung (andere, alte Person) geht.
   K7  rein: Fristrechnung, Zählung je Monat, Lohnhinweis; daten.mjs hängt den Hinweis an Lohnexport und Lohnfreigabe.
   S   Selbstauskunft in eigener Sache (Nacharbeit Lücke 4, zur Bestätigung durch den Betreiber): ohne Schalter sperrt sie den
       Abschluss wie bisher (O4); mit Schalter wie C — Prüffall mit Frist statt Sackgasse, Notweg nur Vermerk, nach Fristende
       nur der nachträgliche Klärungsweg (S1–S3).
   Nur erfundene Daten, Wegwerfablage im Temp-Verzeichnis.
   ========================================================================== */
import { describe, it, expect, beforeAll, afterAll, vi } from "vitest";
import { mkdtemp, rm, readFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { klaerungsfristStand, klaerungenImMonat, klaerungFristMonat, abschluesseSeit, monatPlus, KLAERUNGSFRIST_HINWEIS_LOHN,
  NOTWEG_GRUND } from "../server/lib/korrektur-klaerungsfrist.mjs";

const WIRT = "127.0.0.1:3000";
const RO = "w193-ohne", RK = "w193-mit", RZ = "w193-zweit", RD = "w193-defekt", RS = "w193-auskunft";
const T0 = Date.UTC(2026, 11, 4, 9, 0, 0);
let wurzel, zustand, laden, daten, B, S, K, ZF, BZ, sitzungAnlegen;
let nr = 0, jetzt = T0;
const setzeZeit = (ms) => { jetzt = ms; vi.setSystemTime(new Date(ms)); };
const SCHALTER = "CENTRIC_KORREKTUR_KLAERUNGSFRIST";

const anfrage = async (pfad, { methode = "POST", rumpf, token } = {}) => {
  nr += 1;
  const kopf = { host: WIRT, origin: `http://${WIRT}`, "x-forwarded-for": `10.193.${Math.floor(nr / 250) % 250}.${nr % 250}`,
    ...(token ? { authorization: `Bearer ${token}` } : {}), ...(methode !== "GET" ? { "content-type": "application/json" } : {}) };
  const a = await daten(new Request(`http://${WIRT}${pfad.startsWith("/api/") ? pfad : `/api/${pfad}`}`, { method: methode, headers: kopf,
    ...(methode === "GET" ? {} : { body: JSON.stringify(rumpf || {}) }) }), {});
  const text = await a.text();
  let d = {}; try { d = JSON.parse(text); } catch { /* leer */ }
  return { status: a.status, roh: text, ...d };
};
const ROLLEN = { l9: "leitung", l8: "leitung", l7: "leitung", a9: "mitarbeiter", p30: "planer" };
const PNR = { l9: "9000", l8: "9000", l7: "9007", a9: "9001", p30: "9030" };
const ALT = "2026-01-01T00:00:00.000Z";
const person = (id) => ({ id, vorname: "Testperson", nachname: id.toUpperCase(), rolle: ROLLEN[id], bereich: "e1", status: "aktiv",
  personalnummer: PNR[id], geburtstag: "1985-01-01", wochenstunden: 39, eintritt: "2020-01-01", zugehoerigkeit: [{ ab: "2020-01-01", einheitId: "e1" }],
  angelegtAm: ALT });
const stempel = (d) => ({ start: "06:02", startAm: `${d}T05:02:00.000Z`, ende: "14:01", endeAm: `${d}T13:01:00.000Z` });
const IST = { start: "06:02", ende: "14:01", bestaetigt: true, grund: "" };
const GRUND_B = "Rückfrage beim Betrieb am 04.12.: Übergabe dauerte länger (erfunden)";
const GRUND_NOT = "Datenrettung: Stempel nach Gerätedefekt nachweislich verloren, Beleg liegt vor (erfunden)";
const GRUND_NACH = "Nachträgliche Klärung nach Rücksprache, Dienstbuch belegt (erfunden)";
const GRUND_AUFTRAG = "Auftrag der Leitung: Stempeldaten nach Tabletausfall prüfen und sichern (erfunden)";
const TAGE = ["2026-11-18", "2026-11-19", "2026-11-20", "2026-11-21"];
function betrieb(personen) {
  const ein = {}, erf = {};
  for (const d of TAGE) { ein[`l9|${d}`] = stempel(d); erf[`l9|${d}`] = { ...IST }; }
  return { id: "m1", name: "Haus", einheiten: [{ id: "e1", name: "WB 1" }], einstellungen: { ruhezeit: 11 },
    dienstarten: [{ id: "F", name: "Früh", start: "06:00", ende: "14:00", pause: 30 }], personen: personen.map(person),
    abweichungen: {}, abwesenheiten: [], erfassung: erf, einstempeln: ein, anfragen: [], nachrichten: [] };
}
const ZUGANG = {};
async function zugangAnlegen(raum, id, { tage = 60 } = {}) {
  nr += 1;
  const schluessel = `pruef-${raum}-${id}-${nr}`;
  const am = new Date(jetzt - tage * 86400_000).toISOString();
  await K.kontoSchreiben(laden(), schluessel, { bestand: raum, rolle: ROLLEN[id], person: id, betrieb: 0, mandantId: "m1",
    name: `Testperson ${id.toUpperCase()}`, angelegt: am });
  const fid = BZ.rollenZweifaktorId(schluessel);
  await laden().setJSON(`zweifaktor:${fid}`, { stand: "aktiv", geheimnis: ZF.verschluesseln(Buffer.from(`geheim-${raum}-${id}`), fid),
    generation: 1, aktiviert: am });
  ZUGANG[`${raum}/${id}`] = schluessel;
}
const token = async (raum, id, extra = {}) => (await sitzungAnlegen({ bestand: raum, name: `Testperson ${String(id).toUpperCase()}`,
  rolle: ROLLEN[id] || "leitung", person: id, betrieb: 0, mandantId: "m1", einheit: null,
  ...(ZUGANG[`${raum}/${id}`] ? { konto: ZUGANG[`${raum}/${id}`] } : {}), ...extra }, 24 * 3600 * 1000)).token;
const mandant = async (raum) => (await B.bestandLesen(laden(), raum)).bestand.mandanten[0];
async function betreiberMitFaktor(raum) {
  nr += 1;
  const schluessel = `pruef-betreiber-${raum}-${nr}`;
  await K.kontoSchreiben(laden(), schluessel, { bestand: raum, rolle: "betreiber", person: null, betrieb: 0, mandantId: null,
    name: "Betreiber", angelegt: "2026-01-01T00:00:00.000Z" });
  const id = BZ.betreiberZweifaktorId(schluessel);
  const ein = await ZF.zweifaktorBeginnen(laden(), id, { name: "Betreiber" });
  const geheim = ZF.base32Dekodieren(ein.geheimnis);
  await ZF.zweifaktorBestaetigen(laden(), id, ZF.hotp(geheim, ZF.schrittZu(jetzt)), jetzt);
  const code = () => { setzeZeit(jetzt + 30_000); return ZF.hotp(geheim, ZF.schrittZu(jetzt)); };
  const t = (await sitzungAnlegen({ bestand: raum, name: "Betreiber", rolle: "betreiber", person: null, betrieb: 0, mandantId: null,
    einheit: null, konto: schluessel, zweifaktor: true }, 24 * 3600 * 1000)).token;
  return { t, code };
}
const antrag = async (raum, id, datum) => {
  const r = await anfrage("korrektur-antrag", { token: await token(raum, id), rumpf: { datum, start: "05:55", ende: "14:30", pause: 30,
    grund: "Übergabe dauerte länger als geplant" } });
  expect(r.status, r.roh).toBe(200);
  return r;
};
const entscheiden = (t, datum, antragId, extra = {}) => anfrage("korrektur-entscheiden", { token: t,
  rumpf: { personId: "l9", datum, antragId, entscheidung: "genehmigt", ...extra } });
const mitSchalter = async (fn) => { process.env[SCHALTER] = "true"; try { return await fn(); } finally { delete process.env[SCHALTER]; } };
const mitAus = async (fn) => { process.env[SCHALTER] = "aus"; try { return await fn(); } finally { delete process.env[SCHALTER]; } };

beforeAll(async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  setzeZeit(T0);
  delete process.env[SCHALTER];
  wurzel = await mkdtemp(path.join(tmpdir(), "centric-w193-"));
  zustand = await mkdtemp(path.join(tmpdir(), "centric-w193-zustand-"));
  process.env.CENTRIC_DATEN = wurzel;
  process.env.CENTRIC_ZUSTAND = zustand;
  process.env.CENTRIC_ABLAGE = "dateien";
  process.env.CENTRIC_PFEFFER = "pfeffer-nur-zum-pruefen-w193-0123456789";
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
  for (const raum of [RO, RD]) await B.bestandSchreiben(laden(), raum, { version: 9, mandanten: [betrieb(["l9", "a9"])] }, { durch: "Pruefung" });
  /* RK, RS: l7 ist eine zweite Leitung ohne persönlichen Zugang — sie entscheidet keinen Antrag von l9 (Klärungsfall bleibt),
     darf aber den Auftrag zur Datenrettung für den fremden Fall setzen (Nacharbeit: nie für den eigenen). */
  await B.bestandSchreiben(laden(), RK, { version: 9, mandanten: [betrieb(["l9", "l7", "a9"])] }, { durch: "Pruefung" });
  /* RZ: l8 ist eine zweite Identität von l9 (gleiche Personalnummer), alt und mit Zugang. */
  await B.bestandSchreiben(laden(), RZ, { version: 9, mandanten: [betrieb(["l9", "l8", "a9"])] }, { durch: "Pruefung" });
  await zugangAnlegen(RZ, "l8");
  /* RS: geplante Dienste ohne Stempel für die Selbstauskunft von l9 (24.11. ohne, 25.11. mit Schalter). */
  const bs = betrieb(["l9", "l7", "a9"]);
  bs.abweichungen = { "l9|2026-11-24": "F", "l9|2026-11-25": "F" };
  await B.bestandSchreiben(laden(), RS, { version: 9, mandanten: [bs] }, { durch: "Pruefung" });
}, 60000);
afterAll(async () => {
  delete process.env[SCHALTER];
  vi.useRealTimers();
  if (wurzel) await rm(wurzel, { recursive: true, force: true });
  if (zustand) await rm(zustand, { recursive: true, force: true });
});

describe("O mit Schalter explizit aus: wie vorher (W78 F4)", { timeout: 120000 }, () => {
  it("O1 Antrag: Klärung ohne Frist, alter Hinweis (Betreiber)", async () => {
    await mitAus(async () => {
      const a = await antrag(RO, "l9", "2026-11-21");
      expect(a.antrag.selbstKlaerung).toBe(true);
      expect(a.antrag).not.toHaveProperty("klaerungBis");
      expect(a.hinweis).toBe("Im Betrieb kann niemand außer dir diesen Antrag entscheiden. Er bleibt offen (Klärung); bis dahin zählt die bisherige Zeit. "
        + "Genehmigen kann nur der Betreiber.");
    });
  });
  it("O2 Betreiberfreigabe ohne Notweg wie bisher (200); ein Feld „notweg“ ist unbekannt (400)", async () => {
    await mitAus(async () => {
      const m = await mandant(RO);
      const id = m.einstempeln["l9|2026-11-21"].antraege.at(-1).id;
      const { t, code } = await betreiberMitFaktor(RO);
      const rumpf = { mandantId: "m1", personId: "l9", datum: "2026-11-21", antragId: id, grund: GRUND_B };
      const mitNot = await anfrage("/api/korrektur-betreiberfreigabe", { token: t, rumpf: { ...rumpf, notweg: "datenrettung", zweifaktor: code() } });
      expect(mitNot.status, mitNot.roh).toBe(400);
      const r = await anfrage("/api/korrektur-betreiberfreigabe", { token: t, rumpf: { ...rumpf, zweifaktor: code() } });
      expect(r.status, r.roh).toBe(200);
      expect(r.antrag.entschieden.betreiberFreigabe).toEqual({ grund: GRUND_B });
    });
  });
  it("O3 Monatsabschluss: Hinweis wie bisher", async () => {
    await mitAus(async () => {
      await antrag(RO, "l9", "2026-11-20");
      const r = await anfrage("monatsabschluss", { token: await token(RO, "l9"), rumpf: { aktion: "abschliessen", monat: "2026-11" } });
      expect([r.status, r.code], r.roh).toEqual([409, "ABSCHLUSS_PRUEFFAELLE"]);
      expect(r.fehler).toMatch(/genehmigen kann nur der Betreiber/);
      expect(r.fehler).not.toMatch(/Klärungsfrist/);
    });
  });
});

describe("O4 Selbstauskunft mit Schalter explizit aus", { timeout: 120000 }, () => {
  it("O4 Selbstauskunft in eigener Sache: kein Klärungsfall, sperrt den Abschluss wie bisher", async () => {
    await mitAus(async () => {
      const t = await token(RS, "l9");
      const r = await anfrage("zeit-bestaetigen", { token: t, rumpf: { datum: "2026-11-24", start: null, ende: null, grund: "" } });
      expect(r.status, r.roh).toBe(200);
      expect(r.antrag).not.toHaveProperty("selbstKlaerung");
      expect(r).not.toHaveProperty("hinweis");
      const ab = await anfrage("monatsabschluss", { token: t, rumpf: { aktion: "abschliessen", monat: "2026-11", trotzPrueffaellen: true } });
      expect([ab.status, ab.code, ab.offen && ab.offen.antraege], ab.roh).toEqual([409, "ABSCHLUSS_ANTRAEGE_OFFEN", 1]);
      const z = await anfrage("selbstauskunft-entscheiden", { token: t, rumpf: { personId: "l9", datum: "2026-11-24", antragId: r.antrag.id, entscheidung: "zurueckgezogen" } });
      expect(z.status, z.roh).toBe(200);
    });
  });
});

describe("K mit Schalter: Variante C", { timeout: 180000 }, () => {
  let a21, a20, a19;
  it("K1 Antrag: offen – Klärung mit Frist bis zum Abschluss von Januar 2027; Hinweis vor dem ersten Monatsabschluss; Original gilt", async () => {
    await mitSchalter(async () => {
      const a = await antrag(RK, "l9", "2026-11-21");
      expect(a.antrag).toMatchObject({ selbstKlaerung: true, klaerungBis: "2027-01", status: "offen" });
      expect(a.hinweis).toMatch(/Originalwert/);
      expect(a.hinweis).toMatch(/Januar 2027/);
      expect(a.hinweis).toMatch(/nachträglichen Klärungsweg/);
      expect(a.hinweis).not.toMatch(/Betreiber/);
      a21 = a.antrag.id;
      a20 = (await antrag(RK, "l9", "2026-11-20")).antrag.id;
      a19 = (await antrag(RK, "l9", "2026-11-19")).antrag.id;
      expect((await mandant(RK)).erfassung["l9|2026-11-21"]).toEqual(IST);
    });
  });
  it("K2 keine Selbstgenehmigung, keine Zweitidentität", async () => {
    await mitSchalter(async () => {
      const selbst = await entscheiden(await token(RK, "l9"), "2026-11-21", a21);
      expect([selbst.status, selbst.code], selbst.roh).toEqual([403, "SELBSTKORREKTUR"]);
      const z = await antrag(RZ, "l9", "2026-11-21");
      const zweit = await entscheiden(await token(RZ, "l8"), "2026-11-21", z.antrag.id);
      expect([zweit.status, zweit.code], zweit.roh).toEqual([403, "SELBSTKORREKTUR"]);
      expect((await mandant(RZ)).erfassung["l9|2026-11-21"]).toEqual(IST);
    });
  });
  it("K3 Betreiberweg gesperrt; Notweg ohne objektives Kriterium 409; mit Auftrag der Leitung nur Vermerk, keine Genehmigung", async () => {
    await mitSchalter(async () => {
      const { t, code } = await betreiberMitFaktor(RK);
      const rumpf = { mandantId: "m1", personId: "l9", datum: "2026-11-21", antragId: a21 };
      const gew = await anfrage("/api/korrektur-betreiberfreigabe", { token: t, rumpf: { ...rumpf, grund: GRUND_B, zweifaktor: code() } });
      expect([gew.status, gew.code], gew.roh).toEqual([409, "BETREIBERWEG_GESPERRT"]);
      const falsch = await anfrage("/api/korrektur-betreiberfreigabe", { token: t, rumpf: { ...rumpf, notweg: "bequem", grund: GRUND_NOT, zweifaktor: code() } });
      expect([falsch.status, falsch.code], falsch.roh).toEqual([409, "BETREIBERWEG_GESPERRT"]);
      expect(GRUND_B.length).toBeLessThan(NOTWEG_GRUND.min + 30);
      const kurz = await anfrage("/api/korrektur-betreiberfreigabe", { token: t, rumpf: { ...rumpf, notweg: "datenrettung", grund: "Datenrettung bitte", zweifaktor: code() } });
      expect([kurz.status, kurz.code], kurz.roh).toEqual([422, "BETREIBERFREIGABE_GRUND"]);
      /* Ohne objektives Kriterium (Fall heil, kein Auftrag der Leitung): 409 — der Betreiber entscheidet keinen Antrag. */
      const ohne = await anfrage("/api/korrektur-betreiberfreigabe", { token: t, rumpf: { ...rumpf, notweg: "datenrettung", grund: GRUND_NOT, zweifaktor: code() } });
      expect([ohne.status, ohne.code], ohne.roh).toEqual([409, "NOTWEG_OHNE_KRITERIUM"]);
      let m = await mandant(RK);
      expect(m.erfassung["l9|2026-11-21"]).toEqual(IST);
      expect(m.einstempeln["l9|2026-11-21"].antraege.find((x) => x.id === a21)).toMatchObject({ status: "offen", entschieden: null });
      expect(m.einstempeln["l9|2026-11-21"].antraege.find((x) => x.id === a21)).not.toHaveProperty("datenrettung");
    });
  });
  it("K3b Auftrag zur Datenrettung setzt nur die Leitung (Begründung, einmalig); danach vermerkt der Notweg nur — keine Genehmigung", async () => {
    await mitSchalter(async () => {
      const auftrag = (t, extra = {}) => anfrage("/api/korrektur-datenrettungsauftrag", { token: t,
        rumpf: { personId: "l9", datum: "2026-11-21", antragId: a21, grund: GRUND_AUFTRAG, ...extra } });
      const ma = await auftrag(await token(RK, "a9"));
      expect(ma.status, ma.roh).toBe(403);
      /* nie für den eigenen Fall — weder dieselbe Person noch eine Zweitidentität (gleiche Personalnummer) */
      const eigen = await auftrag(await token(RK, "l9"));
      expect([eigen.status, eigen.code], eigen.roh).toEqual([403, "DATENRETTUNG_EIGENER_FALL"]);
      const zId = (await mandant(RZ)).einstempeln["l9|2026-11-21"].antraege.at(-1).id;
      const zweit = await anfrage("/api/korrektur-datenrettungsauftrag", { token: await token(RZ, "l8"),
        rumpf: { personId: "l9", datum: "2026-11-21", antragId: zId, grund: GRUND_AUFTRAG } });
      expect([zweit.status, zweit.code], zweit.roh).toEqual([403, "DATENRETTUNG_EIGENER_FALL"]);
      expect((await mandant(RZ)).einstempeln["l9|2026-11-21"].antraege.at(-1)).not.toHaveProperty("datenrettungAuftrag");
      const kurz = await auftrag(await token(RK, "l7"), { grund: "zu kurz" });
      expect(kurz.status, kurz.roh).toBe(422);
      const ok = await auftrag(await token(RK, "l7"));
      expect(ok.status, ok.roh).toBe(200);
      expect(ok.antrag).toMatchObject({ status: "offen", datenrettungAuftrag: { grund: GRUND_AUFTRAG, durch: { rolle: "leitung", personId: "l7" } } });
      const zwei = await auftrag(await token(RK, "l7"));
      expect([zwei.status, zwei.code], zwei.roh).toEqual([409, "DATENRETTUNG_AUFTRAG_SCHON"]);
      const { t, code } = await betreiberMitFaktor(RK);
      const rumpf = { mandantId: "m1", personId: "l9", datum: "2026-11-21", antragId: a21, notweg: "datenrettung", grund: GRUND_NOT };
      const not = await anfrage("/api/korrektur-betreiberfreigabe", { token: t, rumpf: { ...rumpf, zweifaktor: code() } });
      expect(not.status, not.roh).toBe(200);
      /* keine arbeitsrechtliche Entscheidung: offen, ohne Entscheidung, ohne Korrekturereignis; Ist = Original; Vorschlag unverändert */
      expect(not.antrag).toMatchObject({ status: "offen", entschieden: null, vorschlag: { start: "05:55", ende: "14:30" },
        datenrettung: { grund: GRUND_NOT, kriterium: "auftrag", durch: { rolle: "betreiber" } } });
      expect(Object.keys(not).filter((k) => !["status", "roh"].includes(k)).sort()).toEqual(["antrag", "datenrettung", "eintrag", "etag", "ok"]);
      expect(not.datenrettung).toBe(true);
      const m = await mandant(RK);
      expect(m.erfassung["l9|2026-11-21"]).toEqual(IST);
      expect(m.einstempeln["l9|2026-11-21"].korrekturen).toBeUndefined();
      const noch = await anfrage("/api/korrektur-betreiberfreigabe", { token: t, rumpf: { ...rumpf, zweifaktor: code() } });
      expect([noch.status, noch.code], noch.roh).toEqual([409, "NOTWEG_SCHON_VERMERKT"]);
      const spur = (await S.spurLesen(1)).filter((z) => String(z.zusatz).includes("Korrektur-Betreiberfreigabe") || String(z.zusatz).includes("Datenrettung"));
      expect(spur.some((z) => z.ausgang === "erfolg" && String(z.zusatz).includes("Notweg Datenrettung") && String(z.zusatz).includes(a21)
        && String(z.zusatz).includes("auftrag"))).toBe(true);
      expect(spur.some((z) => z.ausgang === "abgewiesen" && String(z.zusatz).includes("BETREIBERWEG_GESPERRT"))).toBe(true);
      expect(spur.some((z) => z.ausgang === "abgewiesen" && String(z.zusatz).includes("NOTWEG_OHNE_KRITERIUM"))).toBe(true);
      for (const z of spur) { expect(String(z.zusatz)).not.toContain("Gerätedefekt"); expect(String(z.zusatz)).not.toContain("Tabletausfall"); }
    });
  });
  it("K3c Integritätsbefund am Fall trägt den Notweg ohne Auftrag — auch dann nur Vermerk, Ist bleibt", async () => {
    await mitSchalter(async () => {
      const a = await antrag(RD, "l9", "2026-11-21");
      /* technischer Schaden (erfunden): Erfassung des Tages verloren, Vorschlag beschädigt */
      const roh = await B.bestandLesen(laden(), RD);
      const mm = roh.bestand.mandanten[0];
      delete mm.erfassung["l9|2026-11-21"];
      mm.einstempeln["l9|2026-11-21"].antraege = mm.einstempeln["l9|2026-11-21"].antraege.map((x) => (x.id === a.antrag.id ? { ...x, vorschlag: { start: "5:5" } } : x));
      await B.bestandSchreiben(laden(), RD, roh.bestand, { durch: "Pruefung" });
      const { t, code } = await betreiberMitFaktor(RD);
      const not = await anfrage("/api/korrektur-betreiberfreigabe", { token: t, rumpf: { mandantId: "m1", personId: "l9", datum: "2026-11-21",
        antragId: a.antrag.id, notweg: "datenrettung", grund: GRUND_NOT, zweifaktor: code() } });
      expect(not.status, not.roh).toBe(200);
      expect(not.antrag).toMatchObject({ status: "offen", entschieden: null, datenrettung: { kriterium: "integritaet",
        befunde: ["vorschlag-beschaedigt", "ist-verloren"] } });
      const m = await mandant(RD);
      expect(m.erfassung["l9|2026-11-21"]).toBeUndefined();
      expect(m.einstempeln["l9|2026-11-21"].korrekturen).toBeUndefined();
    });
  });
  it("K3d ohne Schalter gibt es den Auftragsweg nicht (404)", async () => {
    const r = await anfrage("/api/korrektur-datenrettungsauftrag", { token: await token(RO, "l9"), rumpf: { personId: "l9", datum: "2026-11-20", antragId: "x", grund: GRUND_AUFTRAG } });
    expect(r.status, r.roh).toBe(404);
  });
  it("K4 Sichtbarkeit: Leitung sieht Original, beantragten Wert, Status offen und Frist", async () => {
    await mitSchalter(async () => {
      const g = await anfrage("bestand", { methode: "GET", token: await token(RK, "l9") });
      expect(g.status, g.roh).toBe(200);
      const a = g.bestand.mandanten[0].einstempeln["l9|2026-11-20"].antraege.find((x) => x.id === a20);
      expect(a).toMatchObject({ status: "offen", selbstKlaerung: true, klaerungBis: "2027-01", original: { start: "06:02", ende: "14:01" },
        vorschlag: { start: "05:55", ende: "14:30" } });
    });
  });
  it("K5 Monatsabschluss: Prüffall mit Hinweis auf Originalwert und Klärungsfrist", async () => {
    await mitSchalter(async () => {
      const t = await token(RK, "l9");
      const r = await anfrage("monatsabschluss", { token: t, rumpf: { aktion: "abschliessen", monat: "2026-11" } });
      expect([r.status, r.code], r.roh).toEqual([409, "ABSCHLUSS_PRUEFFAELLE"]);
      expect(r.offen.selbstKlaerungen).toBe(3);   // a21 bleibt nach dem Notweg offen
      expect(r.fehler).toMatch(/Klärungsfrist/);
      expect(r.fehler).toMatch(/Originalwert/);
      expect(r.fehler).not.toMatch(/genehmigen kann nur der Betreiber/);
      const mit = await anfrage("monatsabschluss", { token: t, rumpf: { aktion: "abschliessen", monat: "2026-11", trotzPrueffaellen: true } });
      expect(mit.status, mit.roh).toBe(200);
      expect(JSON.stringify(mit.hinweise || [])).toMatch(/Klärungsfrist/);
    });
  });
  it("K6 kein Zeitablauf genehmigt: nach drei Abschlüssen offen, Original; gewöhnlicher Weg 409; nachträgliche Klärung mit Grund", async () => {
    await mitSchalter(async () => {
      setzeZeit(Date.UTC(2027, 1, 10, 9, 0, 0));
      const t = await token(RK, "l9");   // nach dem Zeitsprung (Sitzungen gelten 24 h)
      for (const monat of ["2026-12", "2027-01"]) {
        const r = await anfrage("monatsabschluss", { token: await token(RK, "l9"), rumpf: { aktion: "abschliessen", monat, trotzPrueffaellen: true } });
        expect(r.status, `${monat} ${r.roh}`).toBe(200);
      }
      let m = await mandant(RK);
      for (const [d, id] of [["2026-11-20", a20], ["2026-11-19", a19]]) {
        expect(m.einstempeln[`l9|${d}`].antraege.find((x) => x.id === id).status).toBe("offen");
        expect(m.erfassung[`l9|${d}`]).toEqual(IST);
        expect(klaerungsfristStand(m, m.einstempeln[`l9|${d}`].antraege.find((x) => x.id === id), d)).toMatchObject({ abgelaufen: true });
      }
      /* November wiederöffnen (kontrollierter Weg), eine andere, alte Person kommt hinzu. */
      const w = await anfrage("monatsabschluss", { token: t, rumpf: { aktion: "wiederoeffnen", monat: "2026-11", grund: "Nachträgliche Klärung der Leitungszeit" } });
      expect(w.status, w.roh).toBe(200);
      const roh = await B.bestandLesen(laden(), RK);
      roh.bestand.mandanten[0].personen.push(person("p30"));
      await B.bestandSchreiben(laden(), RK, roh.bestand, { durch: "Pruefung" });
      await zugangAnlegen(RK, "p30");
      const p = await token(RK, "p30");
      const gew = await entscheiden(p, "2026-11-20", a20);
      expect([gew.status, gew.code], gew.roh).toEqual([409, "KLAERUNGSFRIST_ABGELAUFEN"]);
      const abl = await anfrage("korrektur-entscheiden", { token: p, rumpf: { personId: "l9", datum: "2026-11-20", antragId: a20, entscheidung: "abgelehnt",
        begruendung: "Dienstbuch bestätigt die Stempelzeit" } });
      expect([abl.status, abl.code], abl.roh).toEqual([409, "KLAERUNGSFRIST_ABGELAUFEN"]);
      const kurz = await entscheiden(p, "2026-11-20", a20, { nachklaerung: "zu kurz" });
      expect(kurz.status, kurz.roh).toBe(422);
      m = await mandant(RK);
      expect(m.erfassung["l9|2026-11-20"]).toEqual(IST);
      const selbst = await entscheiden(t, "2026-11-20", a20, { nachklaerung: GRUND_NACH });
      expect([selbst.status, selbst.code], selbst.roh).toEqual([403, "SELBSTKORREKTUR"]);
      const ok = await entscheiden(p, "2026-11-20", a20, { nachklaerung: GRUND_NACH });
      expect(ok.status, ok.roh).toBe(200);
      expect(ok.antrag).toMatchObject({ status: "genehmigt", entschieden: { nachklaerung: { grund: GRUND_NACH } } });
      m = await mandant(RK);
      expect([m.erfassung["l9|2026-11-20"].start, m.erfassung["l9|2026-11-20"].ende]).toEqual(["05:55", "14:30"]);
      /* Zurückziehen bleibt der antragstellenden Person auch nach Fristende. */
      const zurueck = await anfrage("korrektur-entscheiden", { token: t, rumpf: { personId: "l9", datum: "2026-11-19", antragId: a19, entscheidung: "zurueckgezogen" } });
      expect(zurueck.status, zurueck.roh).toBe(200);
      setzeZeit(T0 + 3600_000);
    });
  });
});

describe("S Selbstauskunft in eigener Sache mit Schalter (wie C)", { timeout: 180000 }, () => {
  let sa;
  it("S1 Selbstauskunft: Klärungsfall mit Frist und Hinweis; Abschluss mit Prüffall statt Sperre", async () => {
    await mitSchalter(async () => {
      const t = await token(RS, "l9");
      const r = await anfrage("zeit-bestaetigen", { token: t, rumpf: { datum: "2026-11-25", start: null, ende: null, grund: "" } });
      expect(r.status, r.roh).toBe(200);
      expect(r.antrag).toMatchObject({ status: "offen", selbstKlaerung: true, klaerungBis: "2027-01" });
      expect(r.hinweis).toMatch(/Originalwert/);
      expect(r.hinweis).toMatch(/Januar 2027/);
      sa = r.antrag.id;
      expect((await mandant(RS)).erfassung["l9|2026-11-25"]).toMatchObject({ start: null, ende: null, bestaetigt: false });
    });
  });
  it("S2 Notweg: ohne Kriterium 409; mit Auftrag der Leitung nur Vermerk — die Selbstauskunft bleibt offen und wird nicht Ist", async () => {
    await mitSchalter(async () => {
      const { t, code } = await betreiberMitFaktor(RS);
      const rumpf = { mandantId: "m1", personId: "l9", datum: "2026-11-25", antragId: sa, notweg: "datenrettung", grund: GRUND_NOT };
      const ohne = await anfrage("/api/korrektur-betreiberfreigabe", { token: t, rumpf: { ...rumpf, zweifaktor: code() } });
      expect([ohne.status, ohne.code], ohne.roh).toEqual([409, "NOTWEG_OHNE_KRITERIUM"]);
      const eigenS = await anfrage("/api/korrektur-datenrettungsauftrag", { token: await token(RS, "l9"),
        rumpf: { art: "selbstauskunft", personId: "l9", datum: "2026-11-25", antragId: sa, grund: GRUND_AUFTRAG } });
      expect([eigenS.status, eigenS.code], eigenS.roh).toEqual([403, "DATENRETTUNG_EIGENER_FALL"]);
      const au = await anfrage("/api/korrektur-datenrettungsauftrag", { token: await token(RS, "l7"),
        rumpf: { art: "selbstauskunft", personId: "l9", datum: "2026-11-25", antragId: sa, grund: GRUND_AUFTRAG } });
      expect(au.status, au.roh).toBe(200);
      const not = await anfrage("/api/korrektur-betreiberfreigabe", { token: t, rumpf: { ...rumpf, zweifaktor: code() } });
      expect(not.status, not.roh).toBe(200);
      expect(not.antrag).toMatchObject({ status: "offen", entschieden: null, datenrettung: { kriterium: "auftrag" } });
      expect((await mandant(RS)).erfassung["l9|2026-11-25"]).toMatchObject({ start: null, ende: null, bestaetigt: false });
      /* Abschluss: Prüffall (kein ABSCHLUSS_ANTRAEGE_OFFEN), mit trotzPrueffaellen möglich */
      const tl = await token(RS, "l9");
      const ab = await anfrage("monatsabschluss", { token: tl, rumpf: { aktion: "abschliessen", monat: "2026-11" } });
      expect([ab.status, ab.code], ab.roh).toEqual([409, "ABSCHLUSS_PRUEFFAELLE"]);
      expect([ab.offen.antraege, ab.offen.selbstKlaerungen]).toEqual([0, 1]);
      expect(ab.fehler).toMatch(/Klärungsfrist/);
      const ok = await anfrage("monatsabschluss", { token: tl, rumpf: { aktion: "abschliessen", monat: "2026-11", trotzPrueffaellen: true } });
      expect(ok.status, ok.roh).toBe(200);
    });
  });
  it("S3 nach drei Abschlüssen: offen, nicht Ist; gewöhnlicher Weg 409, nachträgliche Klärung durch eine andere Person geht", async () => {
    await mitSchalter(async () => {
      setzeZeit(Date.UTC(2027, 1, 10, 9, 0, 0));
      for (const monat of ["2026-12", "2027-01"]) {
        const r = await anfrage("monatsabschluss", { token: await token(RS, "l9"), rumpf: { aktion: "abschliessen", monat, trotzPrueffaellen: true } });
        expect(r.status, `${monat} ${r.roh}`).toBe(200);
      }
      let m = await mandant(RS);
      expect(m.erfassung["l9|2026-11-25"]).toMatchObject({ bestaetigt: false, selbstauskunft: { status: "offen" } });
      expect(klaerungsfristStand(m, m.erfassung["l9|2026-11-25"].selbstauskunft, "2026-11-25")).toMatchObject({ abgelaufen: true });
      const w = await anfrage("monatsabschluss", { token: await token(RS, "l9"), rumpf: { aktion: "wiederoeffnen", monat: "2026-11", grund: "Nachträgliche Klärung der Selbstauskunft" } });
      expect(w.status, w.roh).toBe(200);
      const roh = await B.bestandLesen(laden(), RS);
      roh.bestand.mandanten[0].personen.push(person("p30"));
      await B.bestandSchreiben(laden(), RS, roh.bestand, { durch: "Pruefung" });
      await zugangAnlegen(RS, "p30");
      const p = await token(RS, "p30");
      const rumpf = { personId: "l9", datum: "2026-11-25", antragId: sa, entscheidung: "genehmigt" };
      const gew = await anfrage("selbstauskunft-entscheiden", { token: p, rumpf });
      expect([gew.status, gew.code], gew.roh).toEqual([409, "KLAERUNGSFRIST_ABGELAUFEN"]);
      const kurz = await anfrage("selbstauskunft-entscheiden", { token: p, rumpf: { ...rumpf, nachklaerung: "zu kurz" } });
      expect(kurz.status, kurz.roh).toBe(422);
      const selbst = await anfrage("selbstauskunft-entscheiden", { token: await token(RS, "l9"), rumpf: { ...rumpf, nachklaerung: GRUND_NACH } });
      expect(selbst.status, selbst.roh).toBe(403);
      const ok = await anfrage("selbstauskunft-entscheiden", { token: p, rumpf: { ...rumpf, nachklaerung: GRUND_NACH } });
      expect(ok.status, ok.roh).toBe(200);
      expect(ok.antrag).toMatchObject({ status: "genehmigt", entschieden: { nachklaerung: { grund: GRUND_NACH } } });
      m = await mandant(RS);
      expect(m.erfassung["l9|2026-11-25"]).toMatchObject({ bestaetigt: true, selbstauskunft: { status: "genehmigt" } });
      setzeZeit(T0 + 7200_000);
    });
  });
});

describe("K7 rein: Frist, Zählung, Lohnhinweis", () => {
  const A = (extra = {}) => ({ id: "x", status: "offen", selbstKlaerung: true, ...extra });
  const zu = (monate) => ({ monatsabschluss: Object.fromEntries(monate.map(([k, offen]) => [k, offen
    ? { abgeschlossen: false, verlauf: [{ art: "abschluss" }, { art: "wiederoeffnung" }] } : { abgeschlossen: true, verlauf: [{ art: "abschluss" }] }])) });
  it("Frist: Antragsmonat + 2; drei je abgeschlossene Monate ab dem Antragsmonat beenden sie, frühere zählen nicht", () => {
    expect(monatPlus("2026-11", 2)).toBe("2027-01");
    expect(monatPlus("2026-12", 1)).toBe("2027-01");
    expect(klaerungFristMonat("2026-11-20")).toBe("2027-01");
    expect(abschluesseSeit(zu([["2026-10"], ["2026-11", true], ["2026-12"]]), "2026-11")).toBe(2);
    expect(klaerungsfristStand(zu([["2026-11"], ["2026-12"]]), A(), "2026-11-20")).toEqual({ bis: "2027-01", abschluesse: 2, abgelaufen: false });
    expect(klaerungsfristStand(zu([["2026-11", true], ["2026-12"], ["2027-01"]]), A(), "2026-11-20")).toEqual({ bis: "2027-01", abschluesse: 3, abgelaufen: true });
  });
  it("nur offene Anträge in eigener Sache; nie eine Entscheidung", () => {
    expect(klaerungsfristStand({}, A({ selbstKlaerung: undefined }), "2026-11-20")).toBeNull();
    expect(klaerungsfristStand({}, A({ status: "genehmigt" }), "2026-11-20")).toBeNull();
    const a = A();
    klaerungsfristStand(zu([["2026-11"], ["2026-12"], ["2027-01"]]), a, "2026-11-20");
    expect(a).toEqual(A());
  });
  it("Zählung je Monat und Lohnhinweis", () => {
    const m = { ...zu([["2026-11"], ["2026-12"], ["2027-01"]]), einstempeln: {
      "l9|2026-11-20": { antraege: [A(), A({ status: "abgelehnt" })] }, "l9|2026-11-21": { antraege: [A({ selbstKlaerung: false })] },
      "l9|2026-12-01": { antraege: [A()] } } };
    expect(klaerungenImMonat(m, "2026-11")).toEqual({ offen: 1, abgelaufen: 1 });
    const mSa = { ...m, erfassung: { "l9|2026-11-25": { start: null, ende: null, bestaetigt: false, selbstauskunft: A({ klaerungBis: "2027-01" }) },
      "l9|2026-11-26": { start: null, ende: null, bestaetigt: false, selbstauskunft: A({ selbstKlaerung: undefined }) } } };
    expect(klaerungenImMonat(mSa, "2026-11")).toEqual({ offen: 2, abgelaufen: 2 });
    expect(klaerungenImMonat(mSa, "2026-11", { nurMitFrist: true })).toEqual({ offen: 1, abgelaufen: 1 });
    expect(klaerungenImMonat(m, "2026-12")).toEqual({ offen: 1, abgelaufen: 0 });
    expect(KLAERUNGSFRIST_HINWEIS_LOHN({ offen: 2, abgelaufen: 1 })).toMatch(/2 ungeklärte .*abgelaufener Klärungsfrist.*Originalwert.*nicht bestätigt/);
  });
  it("daten.mjs hängt den Hinweis nur mit Schalter an Lohnexport und Lohnfreigabe", async () => {
    const q = await readFile(new URL("../server/funktionen/daten.mjs", import.meta.url), "utf8");
    expect(q).toMatch(/klaerungsfristAn\(\) && \(aktionM === "lohnexport" \|\| aktionM === "lohnexport-freigeben"\)/);
    expect(q).toContain("KLAERUNGSFRIST_HINWEIS_LOHN(");
  });
});
