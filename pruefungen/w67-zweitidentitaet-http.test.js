/* ==========================================================================
   W67 R9, zweite Opus-Nachprüfung (14638400, „ja nach Korrektur“): Zweitidentität über die echten Wege (HTTP, daten.mjs).
   Eine Person hat zwei Zugänge mit zwei Personen-Datensätzen und derselben Personalnummer (pa = Planung, lb = Leitung).
   1. HOCH  POST /api/korrektur-entscheiden: lb genehmigt den Korrekturantrag von pa → das Korrekturereignis trägt
            selbstfreigabe: true (vorher kein Kennzeichen; der Monatsabschluss zählte es nicht).
   2. MITTEL POST /api/selbstauskunft-entscheiden: lb gibt die Selbstauskunft von pa frei → 403 VIER_AUGEN wie bei
            gleicher Kennung (vorher 200).
   3. POST /api/stempel-korrektur: lb korrigiert pa direkt → selbstfreigabe: true.
   Gegenproben: eine andere Leitung (lc, andere Personalnummer) entscheidet ohne Kennzeichen bzw. mit 200.
   Grenze (dokumentiert, nicht gebaut): Personalnummern werden getrimmt und ohne Groß-/Kleinschreibung verglichen (W78 F4,
   Opus 3b); „04711“ und „4711“ sind verschieden.
   W78 F4 Nacharbeit (Opus 1): Über die Zeit von Leitung/Planung entscheidet nur, wessen Person und persönlicher Zugang mit
   zweitem Faktor seit 30 Tagen bestehen — die Gegenproben-Leitungen lc und ld sind deshalb „alt“ eingerichtet
   (entscheidende-alt.mjs); die Erwartungen bleiben unverändert.
   ========================================================================== */
// zeit-ok: Tage relativ zum Berliner Heute (Z.heuteBerlin), keine feste Uhrzeit verglichen
import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { ALT_ANGELEGT, alterZugang } from "./entscheidende-alt.mjs";

const WIRT = "127.0.0.1:3000";
const RAUM = "w67-zweitidentitaet";
let wurzel, laden, daten, B, Z, sitzungAnlegen, tag;
let nr = 0;
const anfrage = async (pfad, { rumpf, token } = {}) => {
  nr += 1;
  const kopf = { host: WIRT, origin: `http://${WIRT}`, "content-type": "application/json",
    "x-forwarded-for": `10.67.${Math.floor(nr / 250) % 250}.${nr % 250}`, authorization: `Bearer ${token}` };
  const a = await daten(new Request(`http://${WIRT}/api/${pfad}`, { method: "POST", headers: kopf, body: JSON.stringify(rumpf || {}) }), {});
  const text = await a.text();
  let d = {}; try { d = JSON.parse(text); } catch { /* leer */ }
  return { status: a.status, roh: text, ...d };
};
const ROLLEN = { pa: "planer", lb: "leitung", lc: "leitung", ld: "leitung" };
const PNR = { pa: "4711", lb: " 4711", lc: "0815", ld: "04711" };
const person = (id) => ({ id, vorname: "Testperson", nachname: id.toUpperCase(), rolle: ROLLEN[id], bereich: "e1", status: "aktiv",
  personalnummer: PNR[id], geburtstag: "1985-01-01", wochenstunden: 39, zugehoerigkeit: [{ ab: "2020-01-01", einheitId: "e1" }], angelegtAm: ALT_ANGELEGT });
const ZUGANG = {};
const token = async (id) => (await sitzungAnlegen({ bestand: RAUM, name: `Testperson ${id.toUpperCase()}`, rolle: ROLLEN[id], person: id,
  betrieb: 0, mandantId: "m1", einheit: null, ...(ZUGANG[id] ? { konto: ZUGANG[id] } : {}) }, 2 * 3600 * 1000)).token;
const mandant = async () => (await B.bestandLesen(laden(), RAUM)).bestand.mandanten[0];
const stempel = (n) => ({ start: "06:02", startAm: `${tag(n)}T05:02:00.000Z`, ende: "14:01", endeAm: `${tag(n)}T13:01:00.000Z` });

beforeAll(async () => {
  wurzel = await mkdtemp(path.join(tmpdir(), "centric-w67-zweit-"));
  process.env.CENTRIC_DATEN = wurzel;
  process.env.CENTRIC_ABLAGE = "dateien";
  process.env.CENTRIC_PFEFFER = "pfeffer-nur-zum-pruefen-w67-zweitidentitaet";
  const { getStore } = await import("../server/lib/ablage.mjs");
  laden = () => getStore({ name: "centric", consistency: "strong" });
  const schutz = await import("../server/lib/schutz.mjs");
  for (const art of Object.keys(schutz.GRENZEN)) schutz.GRENZEN[art] = { ...schutz.GRENZEN[art], versuche: 100000 };
  daten = (await import("../server/funktionen/daten.mjs")).default;
  B = await import("../server/lib/bestand.mjs");
  Z = await import("../server/lib/zeiterfassung.mjs");
  ({ sitzungAnlegen } = await import("../server/lib/sitzungen.mjs"));
  const heute = Z.heuteBerlin();
  tag = (n) => Z.tagePlus(heute, n);
  const abweichungen = {}, einstempeln = {}, erfassung = {};
  for (let n = 1; n <= 8; n++) abweichungen[`pa|${tag(-n)}`] = "F";
  /* Gestempelte Tage von pa (für Antrag und direkte Korrektur): tag(-1), tag(-2), tag(-3). Ohne Stempel (Selbstauskunft): tag(-5), tag(-6). */
  for (const n of [-1, -2, -3]) {
    einstempeln[`pa|${tag(n)}`] = stempel(n);
    erfassung[`pa|${tag(n)}`] = { start: "06:02", ende: "14:01", bestaetigt: true, grund: "" };
  }
  await B.bestandSchreiben(laden(), RAUM, { version: 9, mandanten: [{ id: "m1", name: "Haus", einheiten: [{ id: "e1", name: "WB 1" }],
    einstellungen: { ruhezeit: 11 }, dienstarten: [{ id: "F", name: "Früh", start: "06:00", ende: "14:00", pause: 30 }],
    personen: Object.keys(ROLLEN).map(person), abweichungen, abwesenheiten: [], erfassung, einstempeln, anfragen: [], nachrichten: [] }] },
  { durch: "Pruefung" });
  for (const id of ["lc", "ld"]) ZUGANG[id] = await alterZugang(laden, { raum: RAUM, person: id, rolle: ROLLEN[id] });
}, 60000);
afterAll(async () => { if (wurzel) await rm(wurzel, { recursive: true, force: true }); });

/** pa stellt einen Korrekturantrag für den eigenen Tag; gibt die Kennung zurück. */
async function antragVonPa(n) {
  const r = await anfrage("korrektur-antrag", { token: await token("pa"), rumpf: { datum: tag(n), start: "05:55", ende: "14:30", pause: 30,
    grund: "Übergabe dauerte länger als geplant" } });
  expect(r.status, r.roh).toBe(200);
  return (await mandant()).einstempeln[`pa|${tag(n)}`].antraege.at(-1).id;
}
const letzteKorrektur = async (n) => (await mandant()).einstempeln[`pa|${tag(n)}`].korrekturen.at(-1);

describe("W67 Zweitidentität über HTTP", { timeout: 120000 }, () => {
  /* W78 F4 (ENTSCHEIDUNG-BETREIBER-2026-12-04-1500.md F4): gesperrt statt gekennzeichnet (vorher 200 mit selbstfreigabe: true). */
  it("korrektur-entscheiden: Zweitperson derselben Personalnummer genehmigt → 403 SELBSTKORREKTUR, Antrag offen (W78 F4)", async () => {
    const id = await antragVonPa(-1);
    const r = await anfrage("korrektur-entscheiden", { token: await token("lb"), rumpf: { personId: "pa", datum: tag(-1), antragId: id, entscheidung: "genehmigt" } });
    expect([r.status, r.code], r.roh).toEqual([403, "SELBSTKORREKTUR"]);
    const e = (await mandant()).einstempeln[`pa|${tag(-1)}`];
    expect([e.antraege.at(-1).status, e.korrekturen]).toEqual(["offen", undefined]);
  });
  it("korrektur-entscheiden Gegenprobe: andere Leitung (andere Personalnummer) genehmigt → kein Kennzeichen", async () => {
    const id = await antragVonPa(-2);
    const r = await anfrage("korrektur-entscheiden", { token: await token("lc"), rumpf: { personId: "pa", datum: tag(-2), antragId: id, entscheidung: "genehmigt" } });
    expect(r.status, r.roh).toBe(200);
    const k = await letzteKorrektur(-2);
    expect([k.wer.personId, k.selbstfreigabe === true, k.selbstfreigabeMoeglich === true]).toEqual(["lc", false, false]);
  });
  it("stempel-korrektur: Zweitperson korrigiert direkt → 403 SELBSTKORREKTUR, nichts geändert (W78 F4)", async () => {
    const r = await anfrage("stempel-korrektur", { token: await token("lb"), rumpf: { personId: "pa", datum: tag(-3), start: "06:00", ende: "14:15",
      pause: 30, grund: "Zeit laut Dienstbuch korrigiert" } });
    expect([r.status, r.code], r.roh).toEqual([403, "SELBSTKORREKTUR"]);
    expect((await mandant()).einstempeln[`pa|${tag(-3)}`].korrekturen).toBeUndefined();
  });
  it("stempel-korrektur aus einem Leitungszugang ohne Person → 403 SELBSTKORREKTUR (W78 F4; vorher „Selbstfreigabe möglich“)", async () => {
    const t = (await sitzungAnlegen({ bestand: RAUM, name: "Leitung ohne Person", rolle: "leitung", person: null, betrieb: 0, mandantId: "m1",
      einheit: null }, 3600_000)).token;
    const r = await anfrage("stempel-korrektur", { token: t, rumpf: { personId: "pa", datum: tag(-3), start: "06:00", ende: "14:20",
      pause: 30, grund: "Zeit laut Dienstbuch korrigiert" } });
    expect([r.status, r.code], r.roh).toEqual([403, "SELBSTKORREKTUR"]);
    expect((await mandant()).einstempeln[`pa|${tag(-3)}`].korrekturen).toBeUndefined();
  });
  it("selbstauskunft-entscheiden: Zweitperson gibt frei → 403 VIER_AUGEN, nichts entschieden; andere Leitung → 200", async () => {
    const st = await anfrage("zeit-bestaetigen", { token: await token("pa"), rumpf: { datum: tag(-6), start: null, ende: null, grund: "" } });
    expect(st.status, st.roh).toBe(200);
    const id = (await mandant()).erfassung[`pa|${tag(-6)}`].selbstauskunft.id;
    const r = await anfrage("selbstauskunft-entscheiden", { token: await token("lb"), rumpf: { personId: "pa", datum: tag(-6), antragId: id, entscheidung: "genehmigt" } });
    expect([r.status, r.code], r.roh).toEqual([403, "VIER_AUGEN"]);
    expect((await mandant()).erfassung[`pa|${tag(-6)}`].selbstauskunft.status).toBe("offen");
    const g = await anfrage("selbstauskunft-entscheiden", { token: await token("lc"), rumpf: { personId: "pa", datum: tag(-6), antragId: id, entscheidung: "genehmigt" } });
    expect(g.status, g.roh).toBe(200);
  });
  it("Grenze (dokumentiert): andere Schreibweise der Personalnummer („04711“) wird nicht erkannt — die Leitung pflegt sie einheitlich", async () => {
    const st = await anfrage("zeit-bestaetigen", { token: await token("pa"), rumpf: { datum: tag(-5), start: null, ende: null, grund: "" } });
    expect(st.status, st.roh).toBe(200);
    const id = (await mandant()).erfassung[`pa|${tag(-5)}`].selbstauskunft.id;
    const r = await anfrage("selbstauskunft-entscheiden", { token: await token("ld"), rumpf: { personId: "pa", datum: tag(-5), antragId: id, entscheidung: "genehmigt" } });
    expect(r.status, r.roh).toBe(200);
  });
});
