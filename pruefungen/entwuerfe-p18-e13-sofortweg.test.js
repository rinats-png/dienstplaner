/* ==========================================================================
   P18 / E-13 — ANBINDUNG DES SOFORTWEGS (W22, 2026-12-03)

   Betreiberentscheidung E-13 (docs/acc45/ENTSCHEIDUNG-BETREIBER-2026-12-03.md): `planGeaendert` (verbindlich, dringend)
   nur mit Planfreigaberecht, sonst `planVorlaeufig` (nicht dringend, fester Text ohne Plandetails) plus Aufgabe für
   Leitung/Planung (plan-vorlaeufig.mjs). Der PUT hält das ein (w8-e13-*). Offen war laut STAND die Anbindung der
   Server-Erzeuger: POST /api/plan-sofort legte für die Schichtverantwortung eine verbindliche, dringende
   `planGeaendert` mit Plandetails an. Die eine Quelle ist rechte.mjs planMitteilungStufe.
   Dunkel (Schalter nur im Testaufruf). Alles synthetisch.
   ========================================================================== */
import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { aufgeloesterMonat, planInhaltHash } from "../server/lib/entwurfsmodell.mjs";
import { sofortAktion } from "../server/lib/plan-sofort.mjs";
import { mitteilungKennung } from "../server/lib/plan-mitteilungen.mjs";
import { VORLAEUFIG_TITEL, VORLAEUFIG_TEXT, ZUSTELLARTEN } from "../server/lib/mitteilungen.mjs";
import { aufgabeEntscheiden, AUFGABE_ART } from "../server/lib/plan-vorlaeufig.mjs";
import { darfPlanFreigeben } from "../server/lib/rechte.mjs";

const YM = "2099-05";
const JETZT = new Date("2099-05-10T10:00:00Z");
let wurzel, laden, B, raumNr = 0;

const person = (id, rolle = "mitarbeiter") => ({ id, vorname: `V${id}`, nachname: `N${id}`, rolle, bereich: "e1",
  eintritt: "2020-01-01", zugehoerigkeit: [{ ab: "2020-01-01", einheitId: "e1" }] });
function betrieb() {
  const m = { id: "m1", name: "Haus m1", einheiten: [{ id: "e1", name: "WB" }],
    dienstarten: [{ id: "F", name: "Früh", start: "06:00", ende: "14:00" }, { id: "S", name: "Spät", start: "10:00", ende: "18:00" }],
    zyklus: { tage: ["F", "F", "S", "-"] }, anker: "2099-05-01",
    personen: [person("a1"), person("p1", "planer"), person("l1", "leitung"), person("s1", "subplaner"), person("a2")],
    abweichungen: {}, abwesenheiten: [], erfassung: {}, einstempeln: {}, anfragen: [], aenderungen: [], nachrichten: [],
    freigaben: { [YM]: { stand: 3, zeit: "2099-05-01T08:00:00.000Z", durch: null } },
    einstellungen: { entwurfsmodell: { aktiv: true, am: "2099-04-01T08:00:00Z", von: "l1" } },
    entwurfAbweichungen: {}, entwuerfe: {} };
  const inhalt = planInhaltHash(aufgeloesterMonat(m, YM));
  m.veroeffentlichung = { [YM]: { version: 3, inhalt, am: "2099-05-01T08:00:00Z", von: "p1", rolle: "planer", art: "veroeffentlichung",
    verlauf: [{ version: 3, art: "veroeffentlichung", am: "2099-05-01T08:00:00Z", von: "p1", inhalt, geaendert: 0 }] } };
  return m;
}
const SITZ = (raum, rolle, person) => ({ rolle, person, bestand: raum, betrieb: 0, mandantId: "m1" });
async function raum() {
  const r = `p18-e13-raum-${++raumNr}`;
  await B.bestandSchreiben(laden(), r, { version: 9, mandanten: [betrieb()] }, { durch: "Pruefung" });
  return r;
}
const lesen = async (r) => (await B.bestandLesen(laden(), r)).bestand.mandanten[0];
const sofort = (r, sitz) => sofortAktion({ store: laden(), sitzung: sitz,
  rumpf: { ym: YM, basisVersion: 3, zellen: [{ person: "a1", tag: "2099-05-12", wert: "S" }] }, jetzt: JETZT }, true);

beforeAll(async () => {
  wurzel = await mkdtemp(path.join(tmpdir(), "centric-p18-e13-"));
  process.env.CENTRIC_DATEN = wurzel;
  process.env.CENTRIC_ABLAGE = "dateien";
  process.env.CENTRIC_PFEFFER = "pfeffer-nur-zum-pruefen-0123456789";
  const { getStore } = await import("../server/lib/ablage.mjs");
  laden = () => getStore({ name: "centric", consistency: "strong" });
  B = await import("../server/lib/bestand.mjs");
}, 60000);
afterAll(async () => { await rm(wurzel, { recursive: true, force: true }); });

describe("E-13 im Sofortweg: Schichtverantwortung teilt nur vorläufig mit", () => {
  it("Mitteilung an die betroffene Person ist planVorlaeufig, nicht dringend, ohne Plandetails; zugestellt wird sie", async () => {
    const r = await raum();
    const e = await sofort(r, SITZ(r, "subplaner", "s1"));
    expect(e.status, JSON.stringify(e.daten)).toBe(200);
    expect(e.daten.mitteilungen).toBe(1);
    const m = await lesen(r);
    const id = mitteilungKennung("m1", YM, 4, "a1");
    const an = m.nachrichten.filter((n) => n.personId === "a1");
    expect(an).toHaveLength(1);
    expect(an[0]).toMatchObject({ id, art: "planVorlaeufig", titel: VORLAEUFIG_TITEL, text: VORLAEUFIG_TEXT,
      quelle: { art: "sofortaenderung", ym: YM, version: 4, von: "s1" } });
    expect(an[0].dringend).not.toBe(true);
    expect(JSON.stringify(an[0])).not.toMatch(/Spät|12\.05/);
    expect(ZUSTELLARTEN.planVorlaeufig.dringend).toBe(false);
    expect(e.zustellen).toEqual([id]);
    /* Die Änderung selbst wirkt (sofort wirksam, Version 4) — nur die Mitteilung ist vorläufig. */
    expect(m.veroeffentlichung[YM]).toMatchObject({ version: 4, art: "sofortaenderung", von: "s1" });
    expect(m.veroeffentlichung[YM].verlauf.at(-1)).toMatchObject({ empfaenger: 1 });
  });

  it("Aufgabe planBestaetigen für jede Person mit Planfreigaberecht (Planung, Leitung), nicht für SV oder Beschäftigte", async () => {
    const r = await raum();
    await sofort(r, SITZ(r, "subplaner", "s1"));
    const m = await lesen(r);
    const id = mitteilungKennung("m1", YM, 4, "a1");
    const aufgaben = m.nachrichten.filter((n) => n.art === AUFGABE_ART);
    expect(aufgaben.map((n) => n.personId).sort()).toEqual(["l1", "p1"]);
    for (const a of aufgaben) {
      expect(a.id).toBe(`n-vorl-${id}-${a.personId}`);
      expect(a.quelle).toMatchObject({ art: "vorlaeufig", nachricht: id, personId: "a1", von: "s1", entwurf: false, tag: "2099-05-12" });
      /* Die Planung sieht, was geändert wurde (Inhalt der ursprünglichen Mitteilung). */
      expect(a.quelle.text).toContain("Spät");
    }
  });

  it("Planung bestätigt die Aufgabe: verbindliche planGeaendert an die Person (Monat hat Version, freigegeben)", async () => {
    const r = await raum();
    await sofort(r, SITZ(r, "subplaner", "s1"));
    const m = await lesen(r);
    const id = mitteilungKennung("m1", YM, 4, "a1");
    const x = aufgabeEntscheiden(m, { id: `n-vorl-${id}-p1`, entscheidung: "bestaetigen", ich: "p1", rolle: "planer",
      darfFreigeben: darfPlanFreigeben, heute: "2099-05-10", am: JETZT.toISOString() });
    expect(x.absage, JSON.stringify(x.absage)).toBeUndefined();
    const v = x.mandant.nachrichten.find((n) => n.id === `n-bestaetigt-${id}`);
    expect(v).toMatchObject({ personId: "a1", art: "planGeaendert" });
    expect(v.text).toContain("Spät");
  });

  for (const [rolle, wer] of [["planer", "p1"], ["leitung", "l1"]]) {
    it(`${rolle}: bleibt verbindliche planGeaendert mit Plandetails, keine Aufgabe`, async () => {
      const r = await raum();
      const e = await sofort(r, SITZ(r, rolle, wer));
      expect(e.status, JSON.stringify(e.daten)).toBe(200);
      const m = await lesen(r);
      const an = m.nachrichten.filter((n) => n.personId === "a1");
      expect(an).toHaveLength(1);
      expect(an[0]).toMatchObject({ art: "planGeaendert", dringend: true });
      expect(an[0].text).toContain("Spät");
      expect(m.nachrichten.some((n) => n.art === AUFGABE_ART)).toBe(false);
    });
  }
});
