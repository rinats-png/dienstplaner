/* ==========================================================================
   W30: stempelZiel — zweiter Abschnitt nach Mitternacht (z2.von >= 1440)

   Prüft den Randfall aus W29: Hat eine Person am Dienstvortag `gestern`
   einen geplanten geteilten Dienst, dessen zweiter Abschnitt erst nach
   Mitternacht beginnt (`z2.von >= 1440`, z. B. 18:00–22:00 + 01:00–04:00),
   und trägt `einstempeln[p|gestern]` bereits ein klares, geschlossenes
   erstes Paar ohne `abschnitt2` / `endeDatum`, ordnet `stempelZiel` ein
   `art: "start"` am Folgetag `heute` (ohne explizites `datum`) sauber dem
   Vortag `gestern` als zweites Paar (`paar2: true`) zu — statt einen
   verwaisten Dienst auf `heute` zu beginnen.

   Sichert dabei alle bestehenden Regeln und Prioritäten ab:
   - Modul `geteilterdienst` muss aktiv sein (dunkel/fail-closed).
   - Vorrang eigener geplanter Dienste auf `heute` (früherer Beginn oder
     nach `z2.ende` näher am / ab dem heutigen Beginn).
   - Toleranzgrenze `z2.ende + NACHT_TOLERANZ_MS` (4 h).
   - Unveränderte 20-h-Grenze, Nachtdienst-Ende (F1), `geraeteDatum` (B7),
     unklare Erstpaare, P1 (`konfliktGrund: "ist_vorhanden"`), Sommer-/
     Winterzeit (Frühjahr 2026-03-28/29, Herbst 2026-10-24/25) und den
     vollen HTTP-Weg über `/api/stempeln`.
   ========================================================================== */
// zeit-ok: Uhr fest (fake timers, nur Date) bzw. feste Zeitpunkte übergeben.
import { describe, it, expect, beforeAll, afterAll, vi } from "vitest";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { stempelZiel as stempelZielRoh, heuteBerlin, tagePlus } from "../server/lib/zeiterfassung.mjs";
import { geteilterPlanDienst } from "../server/lib/modul-stempelabschnitt.mjs";
const stempelZiel = (m, person, art, jetzt, geraeteDatum = null) => stempelZielRoh(m, person, art, jetzt, geraeteDatum,
  { zweiterAbschnittOffen: !!geteilterPlanDienst(m, person, tagePlus(heuteBerlin(jetzt), -1)) });
import { istZeitFuer } from "../server/lib/istdaten.mjs";
import { VERSION } from "../src/migration.js";

const GET_MN = { id: "GM", name: "Geteilt Mitternacht", start: "18:00", ende: "22:00", zweiterAbschnitt: { start: "01:00", ende: "04:00" } };
const GET_00 = { id: "G0", name: "Geteilt 00:00", start: "18:00", ende: "22:00", zweiterAbschnitt: { start: "00:00", ende: "03:00" } };
const GET_23 = { id: "G23", name: "Geteilt 23:00", start: "18:00", ende: "22:00", zweiterAbschnitt: { start: "23:00", ende: "03:00" } };
const GET_TAG = { id: "GT", name: "Geteilt Tag", start: "06:00", ende: "10:00", zweiterAbschnitt: { start: "15:00", ende: "19:00" } };
const FRUEH = { id: "F", name: "Früh", start: "06:00", ende: "14:00" };
const SPAET = { id: "S", name: "Spät", start: "15:00", ende: "23:00" };
const FRUEH0030 = { id: "F0", name: "Sehr früh", start: "00:30", ende: "08:30" };
const NACHT = { id: "N", name: "Nacht", start: "22:00", ende: "06:00" };

const TAG_G = "2026-11-03";
const TAG_H = "2026-11-04";
const P = { id: "a1", vorname: "V", nachname: "a1", rolle: "mitarbeiter", bereich: "e1",
  zugehoerigkeit: [{ ab: "2020-01-01", einheitId: "e1" }] };

const paar1Zu = (tag = TAG_G, startIso = "2026-11-03T17:00:00Z", endeIso = "2026-11-03T21:00:00Z", extra = {}) => ({
  [`a1|${tag}`]: { start: "18:00", ende: "22:00", startAm: startIso, endeAm: endeIso, ...extra },
});

const betrieb = ({
  modul = true,
  pakete = modul ? ["klinik"] : [],
  gestern = TAG_G,
  heute = TAG_H,
  dienstGestern = "GM",
  dienstHeute = null,
  dienstarten = [GET_MN, GET_00, GET_23, GET_TAG, FRUEH, SPAET, FRUEH0030, NACHT],
  einstempeln = paar1Zu(gestern),
  erfassung = {},
} = {}) => ({
  id: "m1",
  name: "W30 Betrieb",
  pakete,
  einheiten: [{ id: "e1", name: "Station 1" }],
  dienstarten,
  personen: [P],
  einstellungen: { ruhezeit: 11, ...(modul ? { branchenmodule: { geteilterdienst: { an: true } } } : {}) },
  abweichungen: {
    ...(dienstGestern ? { [`a1|${gestern}`]: dienstGestern } : {}),
    ...(dienstHeute ? { [`a1|${heute}`]: dienstHeute } : {}),
  },
  abwesenheiten: [],
  erfassung,
  einstempeln,
});

describe("W30 stempelZiel: abschnitt2 nach Mitternacht (Unit)", () => {
  it("ordnet start ohne datum auf heute dem Vortag gestern mit paar2: true zu", () => {
    const m = betrieb();
    expect(stempelZiel(m, P, "start", new Date("2026-11-04T00:00:00Z")))
      .toEqual({ datum: TAG_G, markierungen: [], konfliktAm: null, paar2: true });
    // Auch exakt um 00:00 (z2.von === 1440)
    const m00 = betrieb({ dienstGestern: "G0" });
    expect(stempelZiel(m00, P, "start", new Date("2026-11-03T23:05:00Z")))
      .toEqual({ datum: TAG_G, markierungen: [], konfliktAm: null, paar2: true });
    // Auch bei wiederholtem geteilten Dienst am Folgetag (18:00–22:00 + 01:00–04:00)
    const mWdh = betrieb({ dienstHeute: "GM" });
    expect(stempelZiel(mWdh, P, "start", new Date("2026-11-04T00:00:00Z")))
      .toEqual({ datum: TAG_G, markierungen: [], konfliktAm: null, paar2: true });
    expect(stempelZiel(mWdh, P, "start", new Date("2026-11-04T17:00:00Z")))
      .toEqual({ datum: TAG_H, markierungen: [], konfliktAm: null });
  });

  it("respektiert die Toleranzgrenze z2.ende + NACHT_TOLERANZ_MS (4 h)", () => {
    const m = betrieb();
    // 08:00 MEZ = 04:00 + 4 h (noch zugeordnet)
    expect(stempelZiel(m, P, "start", new Date("2026-11-04T07:00:00Z")))
      .toEqual({ datum: TAG_G, markierungen: [], konfliktAm: null, paar2: true });
    // 08:01 MEZ = drüber (neuer Tag, ohne paar2)
    expect(stempelZiel(m, P, "start", new Date("2026-11-04T07:01:00Z")))
      .toEqual({ datum: TAG_H, markierungen: [], konfliktAm: null });
  });

  it("grenzt gegen vorrangige geplante Dienste auf heute ab", () => {
    // Heute früherer Beginn (00:30 < 01:00): heute hat Vorrang
    const mFrueher = betrieb({ dienstHeute: "F0" });
    expect(stempelZiel(mFrueher, P, "start", new Date("2026-11-03T23:30:00Z")))
      .toEqual({ datum: TAG_H, markierungen: [], konfliktAm: null });
    expect(stempelZiel(mFrueher, P, "start", new Date("2026-11-04T00:00:00Z")))
      .toEqual({ datum: TAG_H, markierungen: [], konfliktAm: null });

    // Heute Frühdienst 06:00: um 01:00 -> gestern (paar2), ab Mittelpunkt 05:00 / 05:55 -> heute
    const mFrueh = betrieb({ dienstHeute: "F" });
    expect(stempelZiel(mFrueh, P, "start", new Date("2026-11-04T00:00:00Z")))
      .toEqual({ datum: TAG_G, markierungen: [], konfliktAm: null, paar2: true });
    expect(stempelZiel(mFrueh, P, "start", new Date("2026-11-04T03:59:00Z"))) // 04:59 MEZ
      .toEqual({ datum: TAG_G, markierungen: [], konfliktAm: null, paar2: true });
    expect(stempelZiel(mFrueh, P, "start", new Date("2026-11-04T04:00:00Z"))) // 05:00 MEZ (Gleichstand -> heute)
      .toEqual({ datum: TAG_H, markierungen: [], konfliktAm: null });
    expect(stempelZiel(mFrueh, P, "start", new Date("2026-11-04T04:55:00Z"))) // 05:55 MEZ
      .toEqual({ datum: TAG_H, markierungen: [], konfliktAm: null });

    // Heute Spätdienst 15:00: um 04:30 noch gestern, ab 08:01 heute
    const mSpaet = betrieb({ dienstHeute: "S" });
    expect(stempelZiel(mSpaet, P, "start", new Date("2026-11-04T03:30:00Z"))) // 04:30 MEZ
      .toEqual({ datum: TAG_G, markierungen: [], konfliktAm: null, paar2: true });
    expect(stempelZiel(mSpaet, P, "start", new Date("2026-11-04T07:01:00Z"))) // 08:01 MEZ
      .toEqual({ datum: TAG_H, markierungen: [], konfliktAm: null });
  });

  it("greift nicht bei z2.von < 1440, inaktivem Modul oder fehlendem Paket", () => {
    const t = new Date("2026-11-04T00:00:00Z");
    expect(stempelZiel(betrieb({ dienstGestern: "G23" }), P, "start", t))
      .toEqual({ datum: TAG_H, markierungen: [], konfliktAm: null });
    expect(stempelZiel(betrieb({ dienstGestern: "GT" }), P, "start", t))
      .toEqual({ datum: TAG_H, markierungen: [], konfliktAm: null });
    expect(stempelZiel(betrieb({ modul: false }), P, "start", t))
      .toEqual({ datum: TAG_H, markierungen: [], konfliktAm: null });
    expect(stempelZiel(betrieb({ modul: true, pakete: [] }), P, "start", t))
      .toEqual({ datum: TAG_H, markierungen: [], konfliktAm: null });
    // Ohne Aufrufer-Option zweiterAbschnittOffen bleibt stempelZiel strikt fail-closed (G10)
    expect(stempelZielRoh(betrieb(), P, "start", t))
      .toEqual({ datum: TAG_H, markierungen: [], konfliktAm: null });
  });

  it("prüft Zustand des Vortagseintrags (offen, 20-h-Grenze, abschnitt2, endeDatum, Markierungen, P1, Lücke, heute)", () => {
    const t = new Date("2026-11-04T00:00:00Z"); // 01:00 MEZ

    // Offenes erstes Paar (< 20 h): weiterhin 409 STEMPEL_SCHON_EINGESTEMPELT
    const offen1 = betrieb({ einstempeln: { [`a1|${TAG_G}`]: { start: "18:00", startAm: "2026-11-03T17:00:00Z" } } });
    expect(stempelZiel(offen1, P, "start", t))
      .toMatchObject({ status: 409, code: "STEMPEL_SCHON_EINGESTEMPELT", datum: TAG_G });

    // Offenes zweites Paar (< 20 h): weiterhin 409 STEMPEL_SCHON_EINGESTEMPELT
    const offen2 = betrieb({ einstempeln: paar1Zu(TAG_G, undefined, undefined, { abschnitt2: { start: "00:30", startAm: "2026-11-03T23:30:00Z" } }) });
    expect(stempelZiel(offen2, P, "start", t))
      .toMatchObject({ status: 409, code: "STEMPEL_SCHON_EINGESTEMPELT", datum: TAG_G });

    // Veraltetes offenes erstes Paar (> 20 h): heute
    const alt1 = betrieb({ einstempeln: { [`a1|${TAG_G}`]: { start: "02:00", startAm: "2026-11-03T01:00:00Z" } } });
    expect(stempelZiel(alt1, P, "start", t))
      .toEqual({ datum: TAG_H, markierungen: [], konfliktAm: null });

    // Geschlossenes abschnitt2: kein drittes Paar -> heute
    const zu2 = betrieb({ einstempeln: paar1Zu(TAG_G, undefined, undefined, { abschnitt2: { start: "00:10", ende: "00:50" } }) });
    expect(stempelZiel(zu2, P, "start", t))
      .toEqual({ datum: TAG_H, markierungen: [], konfliktAm: null });

    // endeDatum gesetzt -> heute
    const mitEndeDatum = betrieb({ einstempeln: paar1Zu(TAG_G, undefined, undefined, { endeDatum: TAG_H }) });
    expect(stempelZiel(mitEndeDatum, P, "start", t))
      .toEqual({ datum: TAG_H, markierungen: [], konfliktAm: null });

    // Unklare Erstpaare -> heute
    for (const mk of ["START_FEHLT", "START_VERALTET", "DAUER_NULL", "KONFLIKT"]) {
      const m = betrieb({ einstempeln: paar1Zu(TAG_G, undefined, undefined, { markierungen: [mk] }) });
      expect(stempelZiel(m, P, "start", t), mk).toEqual({ datum: TAG_H, markierungen: [], konfliktAm: null });
    }

    // P1: KONFLIKT mit konfliktGrund: "ist_vorhanden" lässt zweites Paar zu
    const p1 = betrieb({ einstempeln: paar1Zu(TAG_G, undefined, undefined, { markierungen: ["KONFLIKT"], konfliktGrund: "ist_vorhanden" }) });
    expect(stempelZiel(p1, P, "start", t))
      .toEqual({ datum: TAG_G, markierungen: [], konfliktAm: null, paar2: true });

    // Bereits über die Lücke gestempelt -> heute
    const luecke = betrieb({
      einstempeln: { [`a1|${TAG_G}`]: { start: "18:00", ende: "01:30", startAm: "2026-11-03T17:00:00Z", endeAm: "2026-11-04T00:30:00Z" } },
    });
    expect(stempelZiel(luecke, P, "start", t))
      .toEqual({ datum: TAG_H, markierungen: [], konfliktAm: null });

    // Eintrag auf heute existiert bereits -> heute
    const mitHeute = betrieb({ einstempeln: { ...paar1Zu(TAG_G), [`a1|${TAG_H}`]: { start: "00:10", startAm: "2026-11-03T23:10:00Z" } } });
    expect(stempelZiel(mitHeute, P, "start", t))
      .toEqual({ datum: TAG_H, markierungen: [], konfliktAm: null });
  });

  it("geraeteDatum und regulärer Nachtdienst (B7) bleiben exakt unverändert", () => {
    const t = new Date("2026-11-04T00:00:00Z");
    const m = betrieb();
    expect(stempelZiel(m, P, "start", t, TAG_H))
      .toEqual({ datum: TAG_G, markierungen: [], konfliktAm: null, paar2: true });
    expect(stempelZiel(m, P, "start", t, TAG_G))
      .toEqual({ datum: TAG_G, markierungen: [], konfliktAm: null, paar2: true });
    expect(stempelZiel(m, P, "start", t, "2026-11-01"))
      .toEqual({ datum: TAG_G, markierungen: ["GERAETEDATUM_ABWEICHEND"], konfliktAm: null, paar2: true });

    // Regulärer Nachtdienst: geraeteDatum gestern erzwingt weiterhin keinen Vortag
    const mNacht = betrieb({ dienstGestern: "N", einstempeln: {} });
    expect(stempelZiel(mNacht, P, "start", t, TAG_G))
      .toEqual({ datum: TAG_H, markierungen: ["GERAETEDATUM_ABWEICHEND"], konfliktAm: null });
  });

  it("Sommer-/Winterzeit: Frühjahr 2026-03-28/29 und Herbst 2026-10-24/25", () => {
    // Frühjahr 2026-03-28 -> 2026-03-29 (01:00 MEZ = 00:00Z, 04:00 MESZ = 02:00Z)
    const mF = betrieb({
      gestern: "2026-03-28",
      heute: "2026-03-29",
      einstempeln: paar1Zu("2026-03-28", "2026-03-28T17:00:00Z", "2026-03-28T21:00:00Z"),
    });
    expect(stempelZiel(mF, P, "start", new Date("2026-03-29T00:00:00Z")))
      .toEqual({ datum: "2026-03-28", markierungen: [], konfliktAm: null, paar2: true });
    // 08:00 MESZ (06:00Z) noch innerhalb, 08:01 MESZ (06:01Z) nicht mehr
    expect(stempelZiel(mF, P, "start", new Date("2026-03-29T06:00:00Z")))
      .toEqual({ datum: "2026-03-28", markierungen: [], konfliktAm: null, paar2: true });
    expect(stempelZiel(mF, P, "start", new Date("2026-03-29T06:01:00Z")))
      .toEqual({ datum: "2026-03-29", markierungen: [], konfliktAm: null });

    // Herbst 2026-10-24 -> 2026-10-25 (z2: 02:00–03:00; Rückstellung 03:00 MESZ -> 02:00 MEZ)
    const daHerbst = { id: "GH", name: "Geteilt Herbst", start: "18:00", ende: "22:00", zweiterAbschnitt: { start: "02:00", ende: "03:00" } };
    const mH = betrieb({
      gestern: "2026-10-24",
      heute: "2026-10-25",
      dienstGestern: "GH",
      dienstarten: [daHerbst],
      einstempeln: paar1Zu("2026-10-24", "2026-10-24T16:00:00Z", "2026-10-24T20:00:00Z"),
    });
    expect(heuteBerlin(new Date("2026-10-25T00:30:00Z"))).toBe("2026-10-25");
    expect(stempelZiel(mH, P, "start", new Date("2026-10-25T00:30:00Z"))) // 02:30 MESZ
      .toEqual({ datum: "2026-10-24", markierungen: [], konfliktAm: null, paar2: true });
    expect(stempelZiel(mH, P, "start", new Date("2026-10-25T01:30:00Z"))) // 02:30 MEZ
      .toEqual({ datum: "2026-10-24", markierungen: [], konfliktAm: null, paar2: true });
    expect(stempelZiel(mH, P, "start", new Date("2026-10-25T06:01:00Z"))) // 07:01 MEZ (4 h 1 min nach 03:00 MEZ)
      .toEqual({ datum: "2026-10-25", markierungen: [], konfliktAm: null });
  });

  it("blockiert paar2 auch, wenn eGestern erst nach a1.bis beginnt und z2 überlappt", () => {
    const t = new Date("2026-11-04T00:00:00Z"); // 01:00 MEZ
    // Nach a1.bis (22:00) gestartet, bis in z2 (01:00–04:00) gelaufen -> heute
    const ueberlapp = betrieb({
      einstempeln: { [`a1|${TAG_G}`]: { start: "22:30", ende: "01:30", startAm: "2026-11-03T21:30:00Z", endeAm: "2026-11-04T00:30:00Z" } },
    });
    expect(stempelZiel(ueberlapp, P, "start", t))
      .toEqual({ datum: TAG_H, markierungen: [], konfliktAm: null });

    // Exakt an z2.von (01:00) geendet -> ebenfalls kein zweites Paar
    const grenze = betrieb({
      einstempeln: { [`a1|${TAG_G}`]: { start: "22:30", ende: "01:00", startAm: "2026-11-03T21:30:00Z", endeAm: "2026-11-04T00:00:00Z" } },
    });
    expect(stempelZiel(grenze, P, "start", t))
      .toEqual({ datum: TAG_H, markierungen: [], konfliktAm: null });

    // Nach a1.bis gestartet, aber vor z2.von (00:30 < 01:00) beendet -> weiterhin paar2
    const davor = betrieb({
      einstempeln: { [`a1|${TAG_G}`]: { start: "22:30", ende: "00:30", startAm: "2026-11-03T21:30:00Z", endeAm: "2026-11-03T23:30:00Z" } },
    });
    expect(stempelZiel(davor, P, "start", t))
      .toEqual({ datum: TAG_G, markierungen: [], konfliktAm: null, paar2: true });
  });

  it("Jahreswechsel Silvester: 2026-12-31 → 2027-01-01", () => {
    const silvester = "2026-12-31";
    const neujahr = "2027-01-01";
    const m = betrieb({
      gestern: silvester,
      heute: neujahr,
      einstempeln: paar1Zu(silvester, "2026-12-31T17:00:00Z", "2026-12-31T21:00:00Z"),
    });
    expect(stempelZiel(m, P, "start", new Date("2027-01-01T00:00:00Z")))
      .toEqual({ datum: silvester, markierungen: [], konfliktAm: null, paar2: true });

    // Exakt um 00:05 MEZ am Neujahrstag (z2.von === 1440)
    const m00 = betrieb({
      gestern: silvester,
      heute: neujahr,
      dienstGestern: "G0",
      einstempeln: paar1Zu(silvester, "2026-12-31T17:00:00Z", "2026-12-31T21:00:00Z"),
    });
    expect(stempelZiel(m00, P, "start", new Date("2026-12-31T23:05:00Z")))
      .toEqual({ datum: silvester, markierungen: [], konfliktAm: null, paar2: true });

    // z2.von < 1440 greift auch an Silvester nicht
    const m23 = betrieb({
      gestern: silvester,
      heute: neujahr,
      dienstGestern: "G23",
      einstempeln: paar1Zu(silvester, "2026-12-31T17:00:00Z", "2026-12-31T21:00:00Z"),
    });
    expect(stempelZiel(m23, P, "start", new Date("2027-01-01T00:00:00Z")))
      .toEqual({ datum: neujahr, markierungen: [], konfliktAm: null });

    // Toleranzgrenze z2.ende (04:00 MEZ) + 4 h = 08:00 MEZ (07:00Z)
    expect(stempelZiel(m, P, "start", new Date("2027-01-01T07:00:00Z")))
      .toEqual({ datum: silvester, markierungen: [], konfliktAm: null, paar2: true });
    expect(stempelZiel(m, P, "start", new Date("2027-01-01T07:01:00Z")))
      .toEqual({ datum: neujahr, markierungen: [], konfliktAm: null });

    // Neujahrs-Frühdienst (06:00): 04:59 MEZ noch Silvester, ab Mittelpunkt 05:00 MEZ Neujahr
    const mFrueh = betrieb({
      gestern: silvester,
      heute: neujahr,
      dienstHeute: "F",
      einstempeln: paar1Zu(silvester, "2026-12-31T17:00:00Z", "2026-12-31T21:00:00Z"),
    });
    expect(stempelZiel(mFrueh, P, "start", new Date("2027-01-01T03:59:00Z")))
      .toEqual({ datum: silvester, markierungen: [], konfliktAm: null, paar2: true });
    expect(stempelZiel(mFrueh, P, "start", new Date("2027-01-01T04:00:00Z")))
      .toEqual({ datum: neujahr, markierungen: [], konfliktAm: null });

    // geraeteDatum rund um den Jahreswechsel
    expect(stempelZiel(m, P, "start", new Date("2027-01-01T00:00:00Z"), neujahr))
      .toEqual({ datum: silvester, markierungen: [], konfliktAm: null, paar2: true });
    expect(stempelZiel(m, P, "start", new Date("2027-01-01T00:00:00Z"), silvester))
      .toEqual({ datum: silvester, markierungen: [], konfliktAm: null, paar2: true });
    expect(stempelZiel(m, P, "start", new Date("2027-01-01T00:00:00Z"), "2026-12-30"))
      .toEqual({ datum: silvester, markierungen: ["GERAETEDATUM_ABWEICHEND"], konfliktAm: null, paar2: true });

    // Überlappendes eGestern nach a1.bis an Silvester -> Neujahr ohne paar2
    const mUeberlapp = betrieb({
      gestern: silvester,
      heute: neujahr,
      einstempeln: { [`a1|${silvester}`]: { start: "22:30", ende: "01:30", startAm: "2026-12-31T21:30:00Z", endeAm: "2027-01-01T00:30:00Z" } },
    });
    expect(stempelZiel(mUeberlapp, P, "start", new Date("2027-01-01T00:00:00Z")))
      .toEqual({ datum: neujahr, markierungen: [], konfliktAm: null });
  });
});

describe("W30 /api/stempeln: zweiter Abschnitt nach Mitternacht ohne datum (Integration)", () => {
  const WIRT = "127.0.0.1:3000";
  let wurzel, laden, daten, B, sitzungAnlegen;
  let nr = 0;
  const evId = (n) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
  const zeitAuf = (iso) => vi.setSystemTime(new Date(iso));
  const raumSetzen = (raum, m) => B.bestandSchreiben(laden(), raum, { version: VERSION, mandanten: [m] }, { durch: "Pruefung" });
  const raumStand = async (raum) => (await B.bestandLesen(laden(), raum)).bestand.mandanten[0];
  const stempeln = async (raum, rumpf) => {
    nr += 1;
    const { token } = await sitzungAnlegen({
      bestand: raum, name: "Mitarbeiter", rolle: "mitarbeiter", person: "a1",
      betrieb: 0, mandantId: "m1", einheit: "e1", konto: `w30-ma-${nr}`,
    }, 3600000);
    const resp = await daten(new Request(`http://${WIRT}/api/stempeln`, {
      method: "POST",
      headers: {
        host: WIRT, origin: `http://${WIRT}`,
        "x-forwarded-for": `10.30.${Math.floor(nr / 250) % 250}.${nr % 250}`,
        "content-type": "application/json", authorization: `Bearer ${token}`,
      },
      body: JSON.stringify(rumpf),
    }), {});
    const text = await resp.text();
    let d = {};
    try { d = JSON.parse(text); } catch { /* leer */ }
    return { status: resp.status, roh: text, ...d };
  };

  beforeAll(async () => {
    wurzel = await mkdtemp(path.join(tmpdir(), "centric-w30-"));
    process.env.CENTRIC_DATEN = wurzel;
    process.env.CENTRIC_ABLAGE = "dateien";
    process.env.CENTRIC_PFEFFER = "pfeffer-w30-nur-zum-pruefen-0123456789";
    const { getStore } = await import("../server/lib/ablage.mjs");
    laden = () => getStore({ name: "centric", consistency: "strong" });
    daten = (await import("../server/funktionen/daten.mjs")).default;
    B = await import("../server/lib/bestand.mjs");
    ({ sitzungAnlegen } = await import("../server/lib/sitzungen.mjs"));
    vi.useFakeTimers({ toFake: ["Date"] });
  }, 120000);

  afterAll(async () => {
    vi.useRealTimers();
    if (wurzel) await rm(wurzel, { recursive: true, force: true });
  });

  it("Normaltag: 18:00–22:00 + 01:00–04:00 ohne datum landet als abschnitt2 auf gestern, kein Verwaister auf heute", async () => {
    await raumSetzen("w30-normal", betrieb({
      erfassung: { [`a1|${TAG_G}`]: { start: "18:00", ende: "22:00", bestaetigt: true, grund: "" } },
    }));
    zeitAuf("2026-11-04T00:00:00Z"); // 01:00 MEZ
    const s2 = await stempeln("w30-normal", { art: "start", clientEventId: evId(1) });
    expect(s2.status, s2.roh).toBe(200);
    expect(s2).toMatchObject({ datum: TAG_G, abschnitt: 2, zeit: "01:00" });

    zeitAuf("2026-11-04T03:00:00Z"); // 04:00 MEZ
    const e2 = await stempeln("w30-normal", { art: "ende", clientEventId: evId(2) });
    expect(e2.status, e2.roh).toBe(200);
    expect(e2).toMatchObject({ datum: TAG_G, abschnitt: 2, zeit: "04:00" });
    expect(e2.erfassung).toMatchObject({ start: "18:00", ende: "22:00", bestaetigt: true, zweiterAbschnitt: { start: "01:00", ende: "04:00" } });

    const m = await raumStand("w30-normal");
    expect(Object.keys(m.einstempeln)).toEqual([`a1|${TAG_G}`]);
    expect(m.einstempeln[`a1|${TAG_G}`].abschnitt2.endeDatum).toBe(TAG_H);
    expect(istZeitFuer(m, P, TAG_G, GET_MN).std).toBe(7);
  });

  it("Herbst-Rückstellnacht ohne datum: start 02:30 MESZ -> abschnitt2 auf 2026-10-24, ende 02:10 MEZ -> ZEITUMSTELLUNG", async () => {
    const daHerbst = { id: "GH", name: "Geteilt Herbst", start: "18:00", ende: "22:00", zweiterAbschnitt: { start: "02:00", ende: "03:00" } };
    await raumSetzen("w30-herbst", betrieb({
      gestern: "2026-10-24",
      heute: "2026-10-25",
      dienstGestern: "GH",
      dienstarten: [daHerbst],
      einstempeln: paar1Zu("2026-10-24", "2026-10-24T16:00:00Z", "2026-10-24T20:00:00Z"),
      erfassung: { "a1|2026-10-24": { start: "18:00", ende: "22:00", bestaetigt: true, grund: "" } },
    }));
    zeitAuf("2026-10-25T00:30:00Z"); // 02:30 MESZ
    const s2 = await stempeln("w30-herbst", { art: "start", clientEventId: evId(11) });
    expect(s2.status, s2.roh).toBe(200);
    expect(s2).toMatchObject({ datum: "2026-10-24", abschnitt: 2, zeit: "02:30" });

    zeitAuf("2026-10-25T01:10:00Z"); // 02:10 MEZ
    const e2 = await stempeln("w30-herbst", { art: "ende", clientEventId: evId(12) });
    expect(e2.status, e2.roh).toBe(200);
    expect(e2).toMatchObject({ datum: "2026-10-24", abschnitt: 2 });
    expect(e2.erfassung.bestaetigt).toBe(false);
    expect(e2.erfassung.grund).toMatch(/^ZEITUMSTELLUNG:/);
    const m = await raumStand("w30-herbst");
    expect(Object.keys(m.einstempeln)).toEqual(["a1|2026-10-24"]);
    expect(m.einstempeln["a1|2026-10-24"].abschnitt2.markierungen).toContain("ZEITUMSTELLUNG");
  });

  it("Frühjahrsnacht ohne datum: start 01:00 MEZ -> abschnitt2 auf 2026-03-28, ende 04:00 MESZ -> bestätigt ohne ZEITUMSTELLUNG", async () => {
    await raumSetzen("w30-frueh", betrieb({
      gestern: "2026-03-28",
      heute: "2026-03-29",
      einstempeln: paar1Zu("2026-03-28", "2026-03-28T17:00:00Z", "2026-03-28T21:00:00Z"),
      erfassung: { "a1|2026-03-28": { start: "18:00", ende: "22:00", bestaetigt: true, grund: "" } },
    }));
    zeitAuf("2026-03-29T00:00:00Z"); // 01:00 MEZ
    const s2 = await stempeln("w30-frueh", { art: "start", clientEventId: evId(21) });
    expect(s2.status, s2.roh).toBe(200);
    expect(s2).toMatchObject({ datum: "2026-03-28", abschnitt: 2, zeit: "01:00" });

    zeitAuf("2026-03-29T02:00:00Z"); // 04:00 MESZ
    const e2 = await stempeln("w30-frueh", { art: "ende", clientEventId: evId(22) });
    expect(e2.status, e2.roh).toBe(200);
    expect(e2).toMatchObject({ datum: "2026-03-28", abschnitt: 2 });
    expect(e2.erfassung.bestaetigt).toBe(true);
    const m = await raumStand("w30-frueh");
    expect(Object.keys(m.einstempeln)).toEqual(["a1|2026-03-28"]);
    expect(m.einstempeln["a1|2026-03-28"].abschnitt2.markierungen || []).not.toContain("ZEITUMSTELLUNG");
  });

  it("Modul aus: start um 01:00 ohne datum bleibt unverändert auf heute", async () => {
    await raumSetzen("w30-aus", betrieb({ modul: false }));
    zeitAuf("2026-11-04T00:00:00Z");
    const s = await stempeln("w30-aus", { art: "start", clientEventId: evId(31) });
    expect(s.status, s.roh).toBe(200);
    expect(s).toMatchObject({ datum: TAG_H, zeit: "01:00" });
    expect(s.abschnitt).toBeUndefined();
  });

  it("W43: bereits vorhandener Eintrag in m.einstempeln auf heute schließt zweiterAbschnittOffen aus (kein m.stempel-Tippfehler)", async () => {
    await raumSetzen("w30-heute-belegt", betrieb({
      einstempeln: {
        ...paar1Zu(TAG_G),
        [`a1|${TAG_H}`]: { start: "00:10", startAm: "2026-11-03T23:10:00Z" },
      },
    }));
    zeitAuf("2026-11-04T00:00:00Z");
    const s = await stempeln("w30-heute-belegt", { art: "start", clientEventId: evId(32) });
    expect(s.status, s.roh).toBe(409);
    expect(s).toMatchObject({ code: "STEMPEL_SCHON_EINGESTEMPELT", fehler: "Für diesen Tag ist schon eingestempelt." });
    const m = await raumStand("w30-heute-belegt");
    expect(m.einstempeln[`a1|${TAG_G}`]).not.toHaveProperty("abschnitt2");
    const { readFileSync } = await import("node:fs");
    const datenQ = readFileSync(path.join(path.resolve(import.meta.dirname, ".."), "server/funktionen/daten.mjs"), "utf8");
    expect(datenQ).not.toContain("m.stempel");
    expect(datenQ).toContain('const zweiterAbschnittOffen = art === "start" && !((m.einstempeln || {})[`${person.id}|${heute}`])');
  });

  it("Silvester 2026-12-31 → 2027-01-01 ohne datum: start 01:00 und ende 04:00 buchen abschnitt2 auf 2026-12-31", async () => {
    await raumSetzen("w30-silvester", betrieb({
      gestern: "2026-12-31",
      heute: "2027-01-01",
      einstempeln: paar1Zu("2026-12-31", "2026-12-31T17:00:00Z", "2026-12-31T21:00:00Z"),
      erfassung: { "a1|2026-12-31": { start: "18:00", ende: "22:00", bestaetigt: true, grund: "" } },
    }));
    zeitAuf("2027-01-01T00:00:00Z"); // 01:00 MEZ
    const s2 = await stempeln("w30-silvester", { art: "start", clientEventId: evId(41) });
    expect(s2.status, s2.roh).toBe(200);
    expect(s2).toMatchObject({ datum: "2026-12-31", abschnitt: 2, zeit: "01:00" });

    zeitAuf("2027-01-01T03:00:00Z"); // 04:00 MEZ
    const e2 = await stempeln("w30-silvester", { art: "ende", clientEventId: evId(42) });
    expect(e2.status, e2.roh).toBe(200);
    expect(e2).toMatchObject({ datum: "2026-12-31", abschnitt: 2, zeit: "04:00" });
    expect(e2.erfassung).toMatchObject({ start: "18:00", ende: "22:00", bestaetigt: true, zweiterAbschnitt: { start: "01:00", ende: "04:00" } });

    const m = await raumStand("w30-silvester");
    expect(Object.keys(m.einstempeln)).toEqual(["a1|2026-12-31"]);
    expect(m.einstempeln["a1|2026-12-31"].abschnitt2.endeDatum).toBe("2027-01-01");
    expect(istZeitFuer(m, P, "2026-12-31", GET_MN).std).toBe(7);
  });
});
