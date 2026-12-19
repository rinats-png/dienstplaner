/* ==========================================================================
   W28-T3A-KLINIK — Geteilter Dienst × Stempeluhr & Funktionsdienst ↔ Bereitschaft

   Prüft:
   1. Zusammenspiel von zeiterfassung.mjs (offenerBeginn, stempelZiel,
      ereignisFinden, selbstauskunftPruefen, istZweiterAbschnittFehler),
      modul-geteilterdienst.mjs (istJeAbschnitt, W28-Fix start === ende)
      und engine/plan.mjs (istStunden) für geteilte Dienste inkl. Mitternacht
      und Zeitumstellung.
   2. Kreuzprüfung Funktionsdienst ↔ Bereitschaftsdienst (inkl. Vortags-
      Bereitschaft über Mitternacht, geteilte Dienste, unbekannte Stufe,
      fehlende Dienstzeiten) sowie unbekannte / archivierte / abwesende
      Personen in funktionsPlan (nur nicht-blockierende Hinweise, keine Namen,
      keine Abwesenheitsarten, modul-inert sicher).
   ========================================================================== */
import { describe, it, expect } from "vitest";
import {
  istJeAbschnitt, geteilteZeiten, pruefeGeteiltenDienst,
} from "../server/lib/modul-geteilterdienst.mjs";
import {
  offenerBeginn, stempelZiel, ereignisFinden, selbstauskunftPruefen,
  istZweiterAbschnittFehler, ZWEITER_ABSCHNITT_FEHLT,
} from "../server/lib/zeiterfassung.mjs";
import {
  funktionsLage, funktionsBefunde, funktionsBereitschaftBefunde,
  funktionsPlanUnstimmigkeiten,
} from "../server/lib/modul-funktionsdienst.mjs";
import { branchenBefunde } from "../server/lib/branchenbefunde.mjs";
import { istStunden } from "../server/lib/engine/plan.mjs";
import { dauerAm } from "../server/lib/regelwerk.mjs";
import { pruefeRegel } from "../server/lib/regelbaukasten.mjs";
import { BRANCHENMODULE } from "../server/lib/branchenmodule.mjs";

const TAG = "2026-12-10";
const TAG_VOR = "2026-12-09";
const TAG_NACH = "2026-12-11";

const GET_TAG = { id: "GT", name: "Geteilt Tag", start: "06:00", ende: "10:00", pause: 0, zweiterAbschnitt: { start: "15:00", ende: "19:00" } };
const GET_NACHT = { id: "GN", name: "Geteilt Nacht", start: "08:00", ende: "10:00", pause: 0, zweiterAbschnitt: { start: "02:00", ende: "05:00" } };
const GET_UEBER = { id: "GU", name: "Geteilt Mitternacht", start: "08:00", ende: "12:00", pause: 0, zweiterAbschnitt: { start: "22:00", ende: "02:00" } };
const FRUEH = { id: "F", name: "Früh", start: "06:00", ende: "14:00", pause: 0 };
const OHNE_ZEIT = { id: "OZ", name: "Ohne Zeiten" };

const moduleMit = (...ids) => BRANCHENMODULE.map((x) => (
  ids.includes(x.id) ? { ...x, status: "vorlaeufig" } : { ...x, status: "geplant" }
));

const person = (id, extra = {}) => ({
  id,
  vorname: "Vorname",
  nachname: `Nachname-${id}`,
  rolle: "mitarbeiter",
  status: "aktiv",
  eintritt: "2020-01-01",
  wochenstunden: 40,
  qualifikationen: [],
  zugehoerigkeit: [{ ab: "2020-01-01", einheitId: "e1" }],
  ...extra,
});

const basisBetrieb = (extra = {}) => ({
  id: "b-w28",
  pakete: ["klinik"],
  einstellungen: {
    branchenmodule: {
      geteilterdienst: { an: true },
      funktionsdienst: { an: true },
      bereitschaftsdienst: { an: true },
    },
  },
  einheiten: [{ id: "e1", name: "Station 1" }],
  dienstarten: [GET_TAG, GET_NACHT, GET_UEBER, FRUEH, OHNE_ZEIT],
  personen: [person("p1"), person("p2")],
  abweichungen: {},
  abwesenheiten: [],
  erfassung: {},
  einstempeln: {},
  zyklus: { tage: ["-", "-", "-", "-", "-", "-", "-"] },
  anker: "2026-01-05",
  qualifikationen: [],
  funktionsbereiche: [],
  funktionsPlan: {},
  bereitschaftStufen: [],
  bereitschaft: {},
  ...extra,
});

/* ==========================================================================
   1. GETEILTER DIENST × STEMPELUHR (T3 a / abschnitt2 & zweiterAbschnitt)
   ========================================================================== */
describe("Geteilter Dienst × Stempeluhr — istJeAbschnitt", () => {
  it("ordnet zwei Stempelpaare normal und über Mitternacht korrekt den Abschnitten zu (gleich zu dauerAm)", () => {
    const rTag = istJeAbschnitt(GET_TAG, [{ start: "06:00", ende: "10:00" }, { start: "15:00", ende: "19:00" }]);
    expect(rTag).toEqual({ abschnitte: [{ istH: 4 }, { istH: 4 }], fehlt: [], ausserhalb: false, durchgehend: false });
    expect(rTag.abschnitte[0].istH + rTag.abschnitte[1].istH).toBe(dauerAm(TAG, GET_TAG));

    const rNacht = istJeAbschnitt(GET_NACHT, [{ start: "08:00", ende: "10:00" }, { start: "02:00", ende: "05:00" }]);
    expect(rNacht).toEqual({ abschnitte: [{ istH: 2 }, { istH: 3 }], fehlt: [], ausserhalb: false, durchgehend: false });
    expect(rNacht.abschnitte[0].istH + rNacht.abschnitte[1].istH).toBe(dauerAm(TAG, GET_NACHT));
    expect(geteilteZeiten(GET_UEBER).spanneH).toBe(18);
    expect(pruefeGeteiltenDienst(GET_UEBER)).toBeNull();
  });

  it("W28-Fix: start === ende (0-Minuten-/DAUER_NULL-Paar) wird nicht zu 24 h über beide Abschnitte gewrappt", () => {
    const r = istJeAbschnitt(GET_TAG, [{ start: "08:00", ende: "08:00" }]);
    expect(r).toEqual({
      abschnitte: [{ istH: 0 }, { istH: 0 }],
      fehlt: [0, 1],
      ausserhalb: true,
      durchgehend: false,
    });
    const rMitZweitem = istJeAbschnitt(GET_TAG, [{ start: "06:00", ende: "10:00" }, { start: "15:00", ende: "15:00" }]);
    expect(rMitZweitem).toEqual({
      abschnitte: [{ istH: 4 }, { istH: 0 }],
      fehlt: [1],
      ausserhalb: true,
      durchgehend: false,
    });
  });

  it("Lücke, durchgehendes Paar, offener zweiter Beginn und Mehrarbeit werden korrekt klassifiziert", () => {
    expect(istJeAbschnitt(GET_TAG, [{ start: "10:00", ende: "15:00" }])).toMatchObject({
      abschnitte: [{ istH: 0 }, { istH: 0 }],
      fehlt: [0, 1],
      ausserhalb: true,
      durchgehend: false,
    });
    expect(istJeAbschnitt(GET_TAG, [{ start: "06:00", ende: "19:00" }])).toMatchObject({
      abschnitte: [{ istH: 4 }, { istH: 4 }],
      durchgehend: true,
      ausserhalb: false,
    });
    expect(istJeAbschnitt(GET_TAG, [{ start: "06:00", ende: "10:00" }, { start: "15:00" }])).toMatchObject({
      abschnitte: [{ istH: 4 }, { istH: 0 }],
      fehlt: [1],
      ausserhalb: true,
    });
    expect(istJeAbschnitt(GET_TAG, [{ start: "06:00", ende: "10:15" }, { start: "14:45", ende: "19:00" }])).toMatchObject({
      abschnitte: [{ istH: 4.25 }, { istH: 4.25 }],
      fehlt: [],
      ausserhalb: false,
      durchgehend: false,
    });
  });
});

describe("Geteilter Dienst × Stempeluhr — zeiterfassung.mjs & istStunden", () => {
  it("offenerBeginn, stempelZiel (inkl. >20 h & Mitternacht) und ereignisFinden für abschnitt2", () => {
    const voll1 = { start: "08:00", ende: "12:00", startAm: "2026-12-09T07:00:00Z", endeAm: "2026-12-09T11:00:00Z" };
    const mitOffen2 = { ...voll1, abschnitt2: { start: "22:00", startAm: "2026-12-09T21:00:00Z", ereignisStart: "ev-a2-s" } };
    const mitZu2 = { ...voll1, abschnitt2: { start: "22:00", ende: "02:00", endeDatum: TAG, ereignisStart: "ev-a2-s", ereignisEnde: "ev-a2-e" } };

    expect(offenerBeginn({ start: "08:00", startAm: "x" })).toEqual({ start: "08:00", startAm: "x", abschnitt: 1 });
    expect(offenerBeginn(mitOffen2)).toEqual({ start: "22:00", startAm: "2026-12-09T21:00:00Z", abschnitt: 2 });
    expect(offenerBeginn(mitZu2)).toBeNull();

    const m = basisBetrieb({ einstempeln: { [`p1|${TAG_VOR}`]: mitOffen2 } });
    // Innerhalb 20 h: neuer Start -> 409; Ende -> Vortag
    const jetztOk = new Date("2026-12-10T01:00:00Z"); // 02:00 Berlin, 4 h offen
    expect(stempelZiel(m, m.personen[0], "start", jetztOk)).toMatchObject({ status: 409, code: "STEMPEL_SCHON_EINGESTEMPELT", datum: TAG_VOR });
    expect(stempelZiel(m, m.personen[0], "ende", jetztOk, TAG)).toEqual({ datum: TAG_VOR, markierungen: [], konfliktAm: null });
    expect(stempelZiel(m, m.personen[0], "ende", jetztOk, "2026-12-01").markierungen).toContain("GERAETEDATUM_ABWEICHEND");

    // Über 20 h: Ende nicht still an Vortag anhängen -> heute + konfliktAm gestern
    const jetztAlt = new Date("2026-12-10T18:00:00Z"); // 19:00 Berlin, 21 h offen
    expect(stempelZiel(m, m.personen[0], "ende", jetztAlt, TAG)).toEqual({ datum: TAG, markierungen: [], konfliktAm: TAG_VOR });

    // ereignisFinden erkennt Start & Ende in abschnitt2
    const mZu = basisBetrieb({ einstempeln: { [`p1|${TAG_VOR}`]: mitZu2 } });
    expect(ereignisFinden(mZu, "p1", "ev-a2-s", TAG)).toMatchObject({ datum: TAG_VOR, art: "start", abschnitt: 2 });
    expect(ereignisFinden(mZu, "p1", "ev-a2-e", TAG)).toMatchObject({ datum: TAG_VOR, art: "ende", abschnitt: 2 });
  });

  it("selbstauskunftPruefen & istZweiterAbschnittFehler prüfen beide Abschnitte und Mitternacht konsistent", () => {
    const m = basisBetrieb({
      abweichungen: { [`p1|${TAG}`]: "GT", [`p1|${TAG_VOR}`]: "GU" },
    });
    const p1 = m.personen[0];

    expect(selbstauskunftPruefen(m, p1, TAG, { start: null, ende: null, bestaetigt: true }, TAG_NACH).eintrag)
      .toEqual({ start: null, ende: null, bestaetigt: true, grund: "" });
    expect(selbstauskunftPruefen(m, p1, TAG, { start: "06:00", ende: "10:00", bestaetigt: true }, TAG_NACH).grund)
      .toBe(ZWEITER_ABSCHNITT_FEHLT);
    expect(selbstauskunftPruefen(m, p1, TAG, { start: "06:00", ende: "10:00", zweiterAbschnitt: null, bestaetigt: true }, TAG_NACH).eintrag)
      .toMatchObject({ start: "06:00", ende: "10:00", zweiterAbschnitt: null });
    expect(selbstauskunftPruefen(m, p1, TAG, { start: "06:00", ende: "10:00", zweiterAbschnitt: { start: "15:00", ende: "01:00" }, bestaetigt: true }, TAG_NACH).grund)
      .toMatch(/Mitternacht/);
    expect(selbstauskunftPruefen(m, p1, TAG_VOR, { start: "08:00", ende: "12:00", zweiterAbschnitt: { start: "22:00", ende: "02:00" }, bestaetigt: true }, TAG_NACH).eintrag)
      .toMatchObject({ zweiterAbschnitt: { start: "22:00", ende: "02:00" } });
    expect(istZweiterAbschnittFehler(m, "p1", TAG, { start: "06:00", ende: "10:00", zweiterAbschnitt: { start: "09:30", ende: "15:00" } }))
      .toMatch(/Überschneidung/);
    expect(istZweiterAbschnittFehler(m, "p1", TAG, { start: "06:00", ende: "10:00", zweiterAbschnitt: { start: "15:00", ende: "19:00" } }))
      .toBeNull();
  });

  it("istStunden summiert geteilte Dienste im Monat korrekt: zwei Abschnitte, wie geplant, null, Mitternacht und Zeitumstellung", () => {
    // Dezember 2026: 3 geteilte Dienste (8 h gestempelt, 8 h wie geplant, 4 h nur 1. Abschnitt) + 1 Mitternacht (8 h) = 28 h
    const m = basisBetrieb({
      abweichungen: {
        "p1|2026-12-01": "GT",
        "p1|2026-12-02": "GT",
        "p1|2026-12-03": "GT",
        "p1|2026-12-04": "GU",
      },
      erfassung: {
        "p1|2026-12-01": { start: "06:00", ende: "10:00", zweiterAbschnitt: { start: "15:00", ende: "19:00" }, bestaetigt: true },
        "p1|2026-12-02": { start: null, ende: null, bestaetigt: true },
        "p1|2026-12-03": { start: "06:00", ende: "10:00", zweiterAbschnitt: null, bestaetigt: true },
        "p1|2026-12-04": { start: "08:00", ende: "12:00", zweiterAbschnitt: { start: "22:00", ende: "02:00" }, bestaetigt: true },
      },
    });
    expect(istStunden(m, m.personen[0], "2026-12")).toMatchObject({ geleistet: 28, gesamt: 28, dienste: 4, erfasst: 4 });

    // Zeitumstellung Frühjahr (28.->29.03.2026): 2. Abschnitt 22:00–04:00 hat real 5 h statt 6 h
    const mDst = basisBetrieb({
      dienstarten: [{ id: "GD", name: "Geteilt DST", start: "08:00", ende: "12:00", pause: 0, zweiterAbschnitt: { start: "22:00", ende: "04:00" } }],
      abweichungen: { "p1|2026-03-28": "GD" },
      erfassung: { "p1|2026-03-28": { start: "08:00", ende: "12:00", zweiterAbschnitt: { start: "22:00", ende: "04:00" }, bestaetigt: true } },
    });
    expect(istStunden(mDst, mDst.personen[0], "2026-03").geleistet).toBe(9);
  });
});

/* ==========================================================================
   2. FUNKTIONSDIENST ↔ BEREITSCHAFTSDIENST KREUZPRÜFUNG
   ========================================================================== */
describe("Funktionsdienst ↔ Bereitschaftsdienst Kreuzprüfung", () => {
  const BEREICHE = [{ id: "op", name: "OP", soll: { F: 1 }, qualifikationen: [] }];
  const STUFEN = [
    { id: "bd1", name: "BD I", art: "bereitschaft", faktor: 0.25, quelle: "TV" },
    { id: "rb1", name: "RB I", art: "rufbereitschaft", faktor: null, quelle: "TV" },
  ];
  const AKTIV_BEIDE = moduleMit("funktionsdienst", "bereitschaftsdienst");
  const AKTIV_NUR_FUNK = moduleMit("funktionsdienst");
  const AKTIV_KEINS = moduleMit();

  const klinik = (extra = {}) => basisBetrieb({
    funktionsbereiche: BEREICHE,
    funktionsPlan: { [`p1|${TAG}`]: "op" },
    bereitschaftStufen: STUFEN,
    ...extra,
  });

  const opts = (module = AKTIV_BEIDE) => ({ auswerten: pruefeRegel, qualGueltig: () => true, heute: TAG, module });

  it("meldet zeitliche Überschneidung mit Bereitschaftsdienst und Rufbereitschaft als nicht-blockierenden Hinweis ohne Namen", () => {
    const mBd = klinik({ bereitschaft: { [`p1|${TAG}`]: { stufe: "bd1", beginn: "12:00", ende: "20:00" } } });
    const b1 = funktionsBefunde(mBd, FRUEH, TAG, mBd.personen[0], [mBd.personen[0]], opts());
    expect(b1).toHaveLength(1);
    expect(b1[0]).toMatchObject({ regel: "branche", regelId: "FUNKTION-BESETZUNG-01", stufe: "hinweis", art: "branche" });
    expect(b1[0].text).toMatch(/Bereitschaftsdienst.*12:00–20:00/);
    expect(b1[0].text).not.toMatch(/Nachname-p1|Vorname/);
    expect(b1[0].sperrt).not.toBe(true);

    const mRb = klinik({ bereitschaft: { [`p1|${TAG}`]: { stufe: "rb1", beginn: "06:00", ende: "14:00" } } });
    const b2 = funktionsBereitschaftBefunde(mRb, FRUEH, TAG, mRb.personen[0], { module: AKTIV_BEIDE });
    expect(b2).toHaveLength(1);
    expect(b2[0].text).toMatch(/Rufbereitschaft/);

    // branchenBefunde liefert identische Befunde wie funktionsBefunde
    const viaBranchen = branchenBefunde(mBd, FRUEH, TAG, {
      personenImDienst: () => [mBd.personen[0]],
      person: mBd.personen[0],
      qualGueltig: () => true,
      heute: TAG,
      module: AKTIV_BEIDE,
    });
    expect(viaBranchen).toEqual(b1);
  });

  it("kein Fehlalarm ohne Überschneidung (selber Tag danach, Vortags-Ende genau bei Beginn, geteilter Dienst Lücke)", () => {
    // Früh 06:00–14:00, BD 16:00–08:00: keine Überschneidung
    const danach = klinik({ bereitschaft: { [`p1|${TAG}`]: { stufe: "bd1", beginn: "16:00", ende: "08:00" } } });
    expect(funktionsBefunde(danach, FRUEH, TAG, danach.personen[0], [danach.personen[0]], opts())).toEqual([]);

    // Vortags-BD 16:00–06:00 endet genau bei Frühbeginn 06:00: keine Überschneidung
    const grenze = klinik({ bereitschaft: { [`p1|${TAG_VOR}`]: { stufe: "bd1", beginn: "16:00", ende: "06:00" } } });
    expect(funktionsBefunde(grenze, FRUEH, TAG, grenze.personen[0], [grenze.personen[0]], opts())).toEqual([]);

    // Geteilter Dienst 06:00–10:00 + 15:00–19:00: BD nur in der Lücke 11:00–14:00 -> kein Befund
    const luecke = klinik({ bereitschaft: { [`p1|${TAG}`]: { stufe: "bd1", beginn: "11:00", ende: "14:00" } } });
    expect(funktionsBereitschaftBefunde(luecke, GET_TAG, TAG, luecke.personen[0], { module: AKTIV_BEIDE })).toEqual([]);

    // Geteilter Dienst mit BD im zweiten Abschnitt (17:00–22:00) -> Hinweis
    const treffer2 = klinik({ bereitschaft: { [`p1|${TAG}`]: { stufe: "bd1", beginn: "17:00", ende: "22:00" } } });
    expect(funktionsBereitschaftBefunde(treffer2, GET_TAG, TAG, treffer2.personen[0], { module: AKTIV_BEIDE })).toHaveLength(1);
  });

  it("erkennt Vortags-Bereitschaft über Mitternacht, unbekannte Stufe, fehlende Dienstzeiten und wirkt auch ohne Soll", () => {
    const vortag = klinik({ bereitschaft: { [`p1|${TAG_VOR}`]: { stufe: "bd1", beginn: "16:00", ende: "08:00" } } });
    const bv = funktionsBereitschaftBefunde(vortag, FRUEH, TAG, vortag.personen[0], { module: AKTIV_BEIDE });
    expect(bv).toHaveLength(1);
    expect(bv[0].text).toMatch(/Vortag/);

    const unbekannteStufe = klinik({ bereitschaft: { [`p1|${TAG}`]: { stufe: "weg", beginn: "08:00", ende: "12:00" } } });
    const bs = funktionsBereitschaftBefunde(unbekannteStufe, FRUEH, TAG, unbekannteStufe.personen[0], { module: AKTIV_BEIDE });
    expect(bs[0]).toMatchObject({ offen: true, stufe: "hinweis" });
    expect(bs[0].text).toMatch(/Stufe unbekannt/);

    const ohneZeit = klinik({ bereitschaft: { [`p1|${TAG}`]: { stufe: "bd1", beginn: "16:00", ende: "08:00" } } });
    const bo = funktionsBefunde(ohneZeit, OHNE_ZEIT, TAG, ohneZeit.personen[0], [ohneZeit.personen[0]], opts());
    expect(bo[0]).toMatchObject({ offen: true, stufe: "hinweis" });
    expect(bo[0].text).toMatch(/Dienstzeiten fehlen/);

    // Auch wenn b.soll[da.id] nicht gesetzt ist, wird die Überschneidung gemeldet
    const ohneSoll = klinik({
      funktionsbereiche: [{ id: "op", name: "OP", soll: {}, qualifikationen: [] }],
      bereitschaft: { [`p1|${TAG}`]: { stufe: "bd1", beginn: "08:00", ende: "12:00" } },
    });
    expect(funktionsBefunde(ohneSoll, FRUEH, TAG, ohneSoll.personen[0], [ohneSoll.personen[0]], opts())).toHaveLength(1);
  });

  it("modul-inert: ohne beide aktiven Module oder bei Status geplant keinerlei Kreuzprüfungsbefunde", () => {
    const m = klinik({ bereitschaft: { [`p1|${TAG}`]: { stufe: "bd1", beginn: "06:00", ende: "14:00" } } });
    expect(funktionsBefunde(m, FRUEH, TAG, m.personen[0], [m.personen[0]], opts(AKTIV_NUR_FUNK))).toEqual([]);
    expect(funktionsBefunde(m, FRUEH, TAG, m.personen[0], [m.personen[0]], opts(AKTIV_KEINS))).toEqual([]);
    expect(funktionsBereitschaftBefunde({ ...m, pakete: [] }, FRUEH, TAG, m.personen[0], { module: AKTIV_BEIDE })).toEqual([]);
    expect(funktionsBereitschaftBefunde({
      ...m,
      einstellungen: { branchenmodule: { funktionsdienst: { an: true }, bereitschaftsdienst: { an: false } } },
    }, FRUEH, TAG, m.personen[0], { module: AKTIV_BEIDE })).toEqual([]);
  });

  it("funktionsPlanUnstimmigkeiten & Deduplizierung: unbekannte, archivierte und abwesende Personen ohne Namens-/Diagnoseleck", () => {
    const m = klinik({
      personen: [
        person("p1"),
        person("p-arch", { status: "archiviert" }),
        person("p-weg-datum", { austritt: TAG_VOR }),
        person("p-abw"),
      ],
      abwesenheiten: [{ personId: "p-abw", von: TAG, bis: TAG, art: "krank" }],
      funktionsbereiche: [...BEREICHE, { id: "endo", name: "Endo", soll: { F: 1 }, qualifikationen: [] }],
      funktionsPlan: {
        [`p1|${TAG}`]: "op",
        [`p-geloescht|${TAG}`]: "op",
        [`p-arch|${TAG}`]: "op",
        [`p-weg-datum|${TAG}`]: "op",
        [`p-abw|${TAG}`]: "op",
        // Andere Tage oder Bereiche dürfen nicht zählen
        [`p-geloescht|${TAG_NACH}`]: "op",
        [`p-anderer-bereich|${TAG}`]: "endo",
      },
    });
    expect(funktionsPlanUnstimmigkeiten(m, TAG, "op")).toEqual({ unbekannt: 1, nichtImDienst: 2, abwesend: 1 });
    const bef = funktionsBefunde(m, FRUEH, TAG, m.personen[0], [m.personen[0], m.personen[0]], opts());
    expect(bef).toHaveLength(1);
    expect(bef[0]).toMatchObject({ regel: "branche", regelId: "FUNKTION-BESETZUNG-01", stufe: "hinweis", offen: true });
    expect(bef[0].text).toMatch(/1 unbekannte Person, 2 Personen nicht im Dienst, 1 abwesende Person/);
    expect(bef[0].text).not.toMatch(/krank|p-geloescht|p-arch|p-abw|Nachname/i);

    // funktionsLage dedupliziert doppelte Personen im Eingabearray
    const lage = funktionsLage(m, TAG, "F", [m.personen[0], m.personen[0]]);
    expect(lage).toEqual([
      { bereich: "op", name: "OP", soll: 1, ist: ["p1"], fehlt: 0, status: "ok" },
      { bereich: "endo", name: "Endo", soll: 1, ist: [], fehlt: 1, status: "ok" },
    ]);
  });
});
