// zeit-ok: Nur erfundene Testdaten; die Uhr dient allein der Szenarioanlage (Zugangscodes, Sitzungen).
/* ==========================================================================
   BE-E8 (Betreiberentscheidung 16.12.2026: technisch vorbereiten, rechtliche Bestätigung steht aus) — IST-Stand festhalten.

   Die Vorlage nahm an, der Export lasse eine unlesbare Einsatznachweis-Datei „still weg“. Das trifft am Kandidaten nicht mehr
   zu (nachweiseLesenStreng): Auskunft (Art. 15 DSGVO), Vollausgabe und Betriebssicherung geben dann NICHTS aus. Dieser Test hält
   fest, wie die beiden Arten von Beschädigung heute antworten, damit eine spätere Änderung (Option C: Auskunft mit Vermerk
   „Nachweise nicht lesbar“) eine bewusste, rechtlich bestätigte Entscheidung bleibt und nicht versehentlich geschieht:
   - falsche Form (Datei lesbar, `eintraege` keine Liste): 503, Code BESTAND_UNLESBAR, kein Inhalt (auch v21-kuendigung-export);
   - Datei syntaktisch zerstört: 500 „Serverfehler“, kein Inhalt, keine Pfade oder Namen in der Antwort (Runbook §16).
   Es wird nichts geändert; keine Aktivierung, kein Schalter.
   ========================================================================== */
import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { readdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { aufbauen } from "./hilfen/szenario.mjs";
import { vollausgabeFreigabeEinrichten } from "./hilfen/vollausgabe-freigabe.mjs";

const LIMIT = 60000;
const RAUM = "r-be-e8-nachweise";
let Z, H, ablage, dateiname, nr = 0;

const person = (id, rolle) => ({ id, vorname: "E", nachname: `Zzmarke-${id}`, rolle, status: "aktiv", bereich: "ALLE",
  zugehoerigkeit: [{ ab: "2026-01-01", einheitId: "e1" }] });
const haus = () => ({ id: "m1", name: "Haus m1", einheiten: [{ id: "e1", name: "WB" }],
  personen: [person("al", "leitung"), person("am", "mitarbeiter")], abweichungen: {}, nachrichten: [], notrufe: [], anfragen: [] });

async function zugang(rolle, personId) {
  const code = `BEE8-${String(++nr).padStart(4, "0")}-CODE`;
  await Z.K.kontoSchreiben(Z.laden(), ablage(code), { name: rolle, bestand: RAUM, rolle, person: personId, betrieb: 0, mandantId: "m1", demo: false });
  const a = await Z.bearer(Z.daten, "/api/anmelden", null, { methode: "POST", rumpf: { zugangscode: code } });
  expect(a.daten.token, JSON.stringify(a.daten)).toBeTruthy();
  return a.daten.token;
}
const lesen = (pfad, token) => Z.bearer(Z.daten, pfad, token);
let PFADE;

beforeAll(async () => {
  Z = await aufbauen("be-e8");
  H = await import("../server/lib/einsatz-nachweis.mjs");
  ({ ablageSchluessel: ablage } = await import("../server/lib/codes.mjs"));
  ({ dateiname } = await import("../server/lib/ablage.mjs"));
  const e = await Z.B.bestandSchreiben(Z.laden(), RAUM, { version: 9, mandanten: [haus()] }, { durch: "Pruefung" });
  expect(e.ok, JSON.stringify(e)).toBe(true);
  const { qs: vaQs } = await vollausgabeFreigabeEinrichten(Z.laden(), { raum: RAUM, mandantId: "m1" });
  PFADE = [["Auskunft der Leitung", "/api/auskunft?person=am"], ["Vollausgabe", `/api/vollausgabe?${vaQs}`]];
}, LIMIT);
afterAll(async () => { await Z.abbauen(); });

describe("Unlesbare Einsatznachweise: heutiges Verhalten von Auskunft und Vollausgabe", () => {
  it("heil: beide liefern 200 und nennen den Nachweis; fehlt die Ablage ganz, ist das kein Fehler", async () => {
    const t = await zugang("leitung", "al");
    await Z.laden().setJSON(H.nachweisSchluessel(RAUM, "m1"), { v: 1, mandantId: "m1", eintraege: [{ id: "NACHWEIS-1", personId: "am" }] });
    for (const [wer, pfad] of PFADE) {
      const r = await lesen(pfad, t);
      expect(r.status, wer).toBe(200);
      expect(r.daten.einsatzNachweise, wer).toHaveLength(1);
    }
    await Z.laden().delete(H.nachweisSchluessel(RAUM, "m1"));
    for (const [wer, pfad] of PFADE) expect((await lesen(pfad, t)).status, wer).toBe(200);
  }, LIMIT);

  it("falsche Form: 503 BESTAND_UNLESBAR, ohne Inhalt und ohne Teilausgabe", async () => {
    const t = await zugang("leitung", "al");
    await Z.laden().setJSON(H.nachweisSchluessel(RAUM, "m1"), { v: 1, mandantId: "m1", eintraege: "kaputt" });
    for (const [wer, pfad] of PFADE) {
      const r = await lesen(pfad, t);
      expect([r.status, r.daten.code], wer).toEqual([503, "BESTAND_UNLESBAR"]);
      expect(JSON.stringify(r.daten), wer).not.toContain("Zzmarke-");
      expect(r.daten.einsatzNachweise, wer).toBeUndefined();
    }
    await Z.laden().delete(H.nachweisSchluessel(RAUM, "m1"));
  }, LIMIT);

  it("Datei syntaktisch zerstört: 500 „Serverfehler“, ohne Inhalt und ohne Dateinamen; nach Beiseitelegen wieder 200", async () => {
    const t = await zugang("leitung", "al");
    const schluessel = H.nachweisSchluessel(RAUM, "m1");
    await Z.laden().setJSON(schluessel, { v: 1, mandantId: "m1", eintraege: [{ id: "NACHWEIS-1", personId: "am" }] });
    const name = dateiname(schluessel);
    const datei = (await readdir(Z.wurzel, { recursive: true })).find((f) => path.basename(f).startsWith(name));
    expect(datei, "Nachweisdatei gefunden").toBeTruthy();
    await writeFile(path.join(Z.wurzel, datei), "{kaputt");
    for (const [wer, pfad] of PFADE) {
      const r = await lesen(pfad, t);
      expect([r.status, r.daten.fehler], `${wer}: ${JSON.stringify(r.daten)}`).toEqual([500, "Serverfehler"]);
      const roh = JSON.stringify(r.daten);
      expect(roh, wer).not.toContain("Zzmarke-");
      expect(roh, wer).not.toMatch(/einsatznachweis|Umschlag|\.json|kaputt/i);
    }
    /* Das Runbook-Verfahren (§16): Datei beiseitelegen, danach liefern die Wege ohne Nachweise. */
    await Z.laden().delete(schluessel);
    for (const [wer, pfad] of PFADE) {
      const r = await lesen(pfad, t);
      expect(r.status, wer).toBe(200);
      expect(r.daten.einsatzNachweise ?? [], wer).toEqual([]);
    }
  }, LIMIT);
});
