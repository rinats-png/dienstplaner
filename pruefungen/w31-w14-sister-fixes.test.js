/* ==========================================================================
   W31-05 — W14 Sister-Audit Fixes:
     1. server/lib/branchenbefunde.mjs: `heute: d` statt `heute: tag` für
        postenBefunde, funktionsBefunde und pflegequalBefunde (Ablauf zwischen
        heute und zukünftigem Einsatztag d, inkl. pflegequalIndex-Cache).
     2. server/lib/modul-pflegequal.mjs: unbekannte Qualifikations-ID in
        pflegeNiveaus[].qualifikationen (inkl. leerem/fehlendem Katalog) ->
        `offen`-Hinweis statt stillem `verletzt` (0 von min).
     3. server/lib/modul-posten.mjs: Kreuzprüfung postenPlan ↔ bereitschaft
        (inkl. tag-1-Überhang -1440 min, geteiltem Dienst, Postenwechsel) +
        nicht-blockierender Hinweis postenPlanUnstimmigkeiten (unbekannt,
        inLuecke/ausgetreten/archiviert, abwesend; ohne Namens-/Diagnoseleck).
     4. nachtAusgleichHinweis bleibt bewusst unverändert und nicht in pruefen().
   ========================================================================== */
import { describe, it, expect } from "vitest";
import { BRANCHENMODULE } from "../server/lib/branchenmodule.mjs";
import { pruefeRegel } from "../server/lib/regelbaukasten.mjs";
import { branchenBefunde } from "../server/lib/branchenbefunde.mjs";
import { einteilungsBefunde, qualGueltig } from "../server/lib/fachpruefung.mjs";
import { pflegequalBefunde, pflegequalIndex } from "../server/lib/modul-pflegequal.mjs";
import {
  postenBefunde,
  postenBereitschaftBefunde,
  postenPlanIndex,
  postenPlanUnstimmigkeiten,
} from "../server/lib/modul-posten.mjs";
import { pruefen } from "../server/lib/engine/befunde.mjs";
import { nachtAusgleichHinweis } from "../server/lib/regelwerk.mjs";

const HEUTE = "2026-12-31";
const TAG_VOR = "2027-02-09";
const TAG = "2027-02-10";
const TAG_VOR_ABLAUF = "2027-01-10";
const TAG_NACH = "2027-02-11";
const AM = "2026-12-01T08:00:00.000Z";

const FRUEH = { id: "F", kurz: "F", name: "Früh", start: "06:00", ende: "14:00", pause: 30 };
const GET_TAG = {
  id: "G", kurz: "G", name: "Geteilt",
  start: "06:00", ende: "10:00", pause: 0,
  zweiterAbschnitt: { start: "15:00", ende: "19:00" },
};
const OHNE_ZEIT = { id: "OZ", kurz: "OZ", name: "Ohne Zeit" };
const STUFEN = [
  { id: "bd1", name: "Bereitschaft I", art: "bereitschaft", faktor: 0.7 },
  { id: "rb1", name: "Rufbereitschaft I", art: "rufbereitschaft", faktor: 0.2 },
];
const AKTIV_ALLE = BRANCHENMODULE.map((x) => (
  ["posten", "funktionsdienst", "pflegequal", "bereitschaftsdienst"].includes(x.id)
    ? { ...x, status: "vorlaeufig" }
    : x
));
const AKTIV_NUR_POSTEN = BRANCHENMODULE.map((x) => (
  x.id === "posten" ? { ...x, status: "vorlaeufig" } : { ...x, status: "geplant" }
));
const aktivEin = (parameter) => ({
  an: true,
  geaendertAm: AM,
  eingeschaltetAm: AM,
  ...(parameter ? { parameter } : {}),
});
const person = (id, extra = {}) => ({
  id,
  vorname: `Vorname-${id}`,
  nachname: `Nachname-${id}`,
  status: "aktiv",
  eintritt: "2024-01-01",
  qualifikationen: [],
  zugehoerigkeit: [{ ab: "2024-01-01", einheitId: "e1" }],
  ...extra,
});

describe("Fix 1: branchenbefunde.mjs übergibt Einsatztag d statt heute", () => {
  const qPflicht = [{ id: "q_ablauf", name: "Ablauf-Nachweis", gueltigMonate: 12, fachkraft: true }];
  const pAblauf = person("p1", {
    qualifikationen: ["q_ablauf"],
    qualNachweise: [{ qualId: "q_ablauf", ablauf: "2027-01-15" }],
  });

  it("postenBefunde erkennt Ablauf zwischen heute und Einsatztag d", () => {
    const m = {
      id: "m-posten-d",
      pakete: ["sicherheit"],
      einstellungen: { branchenmodule: { posten: aktivEin() } },
      qualifikationen: qPflicht,
      dienstarten: [FRUEH],
      personen: [pAblauf],
      objekte: [{ id: "o1", name: "Nord", posten: [{ id: "po1", name: "Pforte", soll: { F: 1 }, qualifikationen: ["q_ablauf"] }] }],
      postenPlan: { [`p1|${TAG_VOR_ABLAUF}`]: "po1", [`p1|${TAG}`]: "po1" },
    };
    const vor = branchenBefunde(m, FRUEH, TAG_VOR_ABLAUF, { personenImDienst: () => [pAblauf], person: pAblauf, qualGueltig, heute: HEUTE, module: AKTIV_ALLE });
    expect(vor.some((b) => b.regelId === "POSTEN-QUAL-01")).toBe(false);

    const nach = branchenBefunde(m, FRUEH, TAG, { personenImDienst: () => [pAblauf], person: pAblauf, qualGueltig, heute: HEUTE, module: AKTIV_ALLE });
    expect(nach.some((b) => b.regelId === "POSTEN-QUAL-01" && b.stufe === "hinweis")).toBe(true);
  });

  it("funktionsBefunde erkennt Ablauf zwischen heute und Einsatztag d", () => {
    const m = {
      id: "m-funk-d",
      pakete: ["klinik"],
      einstellungen: { branchenmodule: { funktionsdienst: aktivEin() } },
      qualifikationen: qPflicht,
      dienstarten: [FRUEH],
      personen: [pAblauf],
      funktionsbereiche: [{ id: "op", name: "OP", soll: { F: 1 }, qualifikationen: ["q_ablauf"] }],
      funktionsPlan: { [`p1|${TAG_VOR_ABLAUF}`]: "op", [`p1|${TAG}`]: "op" },
    };
    const vor = branchenBefunde(m, FRUEH, TAG_VOR_ABLAUF, { personenImDienst: () => [pAblauf], person: pAblauf, qualGueltig, heute: HEUTE, module: AKTIV_ALLE });
    expect(vor.some((b) => b.regelId === "FUNKTION-QUAL-01")).toBe(false);

    const nach = branchenBefunde(m, FRUEH, TAG, { personenImDienst: () => [pAblauf], person: pAblauf, qualGueltig, heute: HEUTE, module: AKTIV_ALLE });
    expect(nach.some((b) => b.regelId === "FUNKTION-QUAL-01" && b.stufe === "hinweis")).toBe(true);
  });

  it("pflegequalBefunde erkennt Ablauf zwischen heute und Einsatztag d (ohne und mit vorab-Index)", () => {
    const m = {
      id: "m-pflege-d",
      pakete: ["pflege"],
      einstellungen: { branchenmodule: { pflegequal: aktivEin({ mindestFachkraefte: 1 }) } },
      qualifikationen: qPflicht,
      pflegeNiveaus: [{ id: "n-fk", name: "Fachkraft", gruppe: "fachkraft", versorgung: null, qualifikationen: ["q_ablauf"] }],
      dienstarten: [FRUEH],
      personen: [pAblauf],
    };
    for (const vorab of [null, { pflegeIdxByM: new WeakMap() }]) {
      const vor = branchenBefunde(m, FRUEH, TAG_VOR_ABLAUF, {
        personenImDienst: () => [pAblauf], person: pAblauf, qualGueltig, heute: HEUTE, module: AKTIV_ALLE, vorab,
      });
      expect(vor.some((b) => b.regelId === "PFLEGEQUAL-BESETZUNG-01")).toBe(false);

      const nach = branchenBefunde(m, FRUEH, TAG, {
        personenImDienst: () => [pAblauf], person: pAblauf, qualGueltig, heute: HEUTE, module: AKTIV_ALLE, vorab,
      });
      expect(nach.some((b) => b.regelId === "PFLEGEQUAL-BESETZUNG-01" && /0 von 1 Fachkräften/.test(b.text))).toBe(true);
    }
  });
});

describe("Fix 2: modul-pflegequal.mjs meldet unbekannte Qualifikations-ID als offen", () => {
  const basis = (quals, niveaus, parameter) => ({
    id: "m-pq-unbek",
    pakete: ["pflege"],
    einstellungen: { branchenmodule: { pflegequal: aktivEin(parameter) } },
    ...(quals === undefined ? {} : { qualifikationen: quals }),
    pflegeNiveaus: niveaus,
    dienstarten: [FRUEH],
  });

  it("leerer oder fehlender Katalog liefert offen statt verletzt (0 von min), mit und ohne Index sowie Vorschau-Person", () => {
    const niveaus = [{ id: "n-fk", name: "Fachkraft", gruppe: "fachkraft", versorgung: null, qualifikationen: ["pfk_weg"] }];
    const p1 = person("p1", { qualifikationen: ["pfk_weg"] });
    const pNeu = person("p2", { qualifikationen: ["pfk_weg"] });

    for (const quals of [[], undefined]) {
      const m = basis(quals, niveaus, { mindestFachkraefte: 1 });
      const idx = pflegequalIndex(m);
      const opts = { auswerten: pruefeRegel, qualGueltig: () => true, heute: TAG, module: AKTIV_ALLE };
      const ohne = pflegequalBefunde(m, FRUEH, TAG, p1, [p1], opts);
      const mit = pflegequalBefunde(m, FRUEH, TAG, p1, [p1], { ...opts, index: idx });
      const vorschau = pflegequalBefunde(m, FRUEH, TAG, pNeu, [p1], { ...opts, index: idx });

      for (const erg of [ohne, mit, vorschau]) {
        expect(erg).toHaveLength(1);
        expect(erg[0]).toMatchObject({ regel: "branche", regelId: "PFLEGEQUAL-BESETZUNG-01", stufe: "hinweis", offen: true });
        expect(erg[0].text).toMatch(/pfk_weg.*nicht bekannt — nicht bewertbar/);
        expect(erg[0].text).not.toMatch(/0 von 1/);
      }
      const viaBranchen = branchenBefunde(m, FRUEH, TAG, {
        personenImDienst: () => [p1], person: p1, qualGueltig: () => true, heute: HEUTE, module: AKTIV_ALLE,
        vorab: { pflegeIdxByM: new WeakMap() },
      });
      expect(viaBranchen).toEqual(ohne);
    }
  });

  it("unbekannte Assistenz-QID blockiert nur Pflegekräfte-Check; Fachkräfte-Check bleibt verletzt", () => {
    const m = basis(
      [{ id: "pfk", name: "Pflegefachkraft", fachkraft: true }],
      [
        { id: "n-fk", name: "Fachkraft", gruppe: "fachkraft", versorgung: null, qualifikationen: ["pfk"] },
        { id: "n-pa", name: "Assistenz", gruppe: "assistenz", versorgung: null, qualifikationen: ["pa_weg"] },
      ],
      { mindestFachkraefte: 1, mindestPflegekraefte: 2 },
    );
    const p1 = person("p1");
    const bef = pflegequalBefunde(m, FRUEH, TAG, p1, [p1], { auswerten: pruefeRegel, qualGueltig, heute: TAG, module: AKTIV_ALLE });
    expect(bef.filter((b) => b.offen)).toHaveLength(1);
    expect(bef.find((b) => b.offen).text).toMatch(/pa_weg.*nicht bekannt/);
    expect(bef.some((b) => !b.offen && /0 von 1 Fachkräften/.test(b.text))).toBe(true);
    expect(bef.some((b) => /von 2 Pflegekräften/.test(b.text))).toBe(false);
  });

  it("unbekannte Fachkraft-QID wird bei minF+minP nur einmal als offen gemeldet und unterdrückt beide verletzt-Meldungen", () => {
    const m = basis(
      [{ id: "pa", name: "Assistenz", fachkraft: false }],
      [
        { id: "n-fk", name: "Fachkraft", gruppe: "fachkraft", versorgung: null, qualifikationen: ["pfk_alt"] },
        { id: "n-pa", name: "Assistenz", gruppe: "assistenz", versorgung: null, qualifikationen: ["pa"] },
      ],
      { mindestFachkraefte: 1, mindestPflegekraefte: 2 },
    );
    const p1 = person("p1", { qualifikationen: ["pa"] });
    const bef = pflegequalBefunde(m, FRUEH, TAG, p1, [p1], { auswerten: pruefeRegel, qualGueltig: () => true, heute: TAG, module: AKTIV_ALLE });
    expect(bef).toHaveLength(1);
    expect(bef[0]).toMatchObject({ offen: true, stufe: "hinweis" });
    expect(bef[0].text).toMatch(/pfk_alt.*nicht bekannt/);
  });

  it("unbekannte Betreuungs-QID beeinflusst die Fach-/Pflegekraft-Prüfung nicht", () => {
    const m = basis(
      [{ id: "pfk", name: "Pflegefachkraft", fachkraft: true }],
      [
        { id: "n-fk", name: "Fachkraft", gruppe: "fachkraft", versorgung: null, qualifikationen: ["pfk"] },
        { id: "n-bk", name: "Betreuung", gruppe: "betreuung", versorgung: null, qualifikationen: ["bk_weg"] },
      ],
      { mindestFachkraefte: 1 },
    );
    const p1 = person("p1", { qualifikationen: ["pfk"] });
    const bef = pflegequalBefunde(m, FRUEH, TAG, p1, [p1], { auswerten: pruefeRegel, qualGueltig: () => true, heute: TAG, module: AKTIV_ALLE });
    expect(bef).toEqual([]);
  });
});

describe("Fix 3: modul-posten.mjs Kreuzprüfung Bereitschaft & postenPlanUnstimmigkeiten", () => {
  const OBJEKTE = [{
    id: "o1",
    name: "Nord",
    posten: [
      { id: "po1", name: "Pforte", soll: { F: 1 }, qualifikationen: [] },
      { id: "po2", name: "Streife", soll: { F: 1 }, qualifikationen: [] },
    ],
  }];
  const betrieb = (extra = {}) => ({
    id: "m-posten-x",
    pakete: ["sicherheit", "klinik"],
    einstellungen: { branchenmodule: { posten: aktivEin(), bereitschaftsdienst: aktivEin() } },
    dienstarten: [FRUEH, GET_TAG, OHNE_ZEIT],
    qualifikationen: [],
    personen: [person("p1")],
    abwesenheiten: [],
    objekte: OBJEKTE,
    postenPlan: { [`p1|${TAG}`]: "po1" },
    bereitschaftStufen: STUFEN,
    ...extra,
  });
  const opts = (module = AKTIV_ALLE, index = null) => ({ auswerten: pruefeRegel, qualGueltig: () => true, heute: TAG, module, index });

  it("erkennt Überschneidung mit Bereitschaftsdienst und Rufbereitschaft am selben Tag ohne Namensleck", () => {
    const mBd = betrieb({ bereitschaft: { [`p1|${TAG}`]: { stufe: "bd1", beginn: "12:00", ende: "20:00" } } });
    const idx = postenPlanIndex(mBd);
    const bOhne = postenBefunde(mBd, FRUEH, TAG, mBd.personen[0], [mBd.personen[0]], opts());
    const bMit = postenBefunde(mBd, FRUEH, TAG, mBd.personen[0], [mBd.personen[0]], opts(AKTIV_ALLE, idx));
    expect(bMit).toEqual(bOhne);
    expect(bOhne).toHaveLength(1);
    expect(bOhne[0]).toMatchObject({ regel: "branche", regelId: "POSTEN-BESETZUNG-01", stufe: "hinweis", art: "branche" });
    expect(bOhne[0].text).toMatch(/Bereitschaftsdienst.*12:00–20:00/);
    expect(bOhne[0].text).not.toMatch(/Vorname|Nachname|p1/);
    expect(bOhne[0].sperrt).not.toBe(true);

    const mRb = betrieb({ bereitschaft: { [`p1|${TAG}`]: { stufe: "rb1", beginn: "06:00", ende: "14:00" } } });
    const bRb = postenBereitschaftBefunde(mRb, FRUEH, TAG, mRb.personen[0], { module: AKTIV_ALLE });
    expect(bRb).toHaveLength(1);
    expect(bRb[0].text).toMatch(/Rufbereitschaft/);

    const viaBranchen = branchenBefunde(mBd, FRUEH, TAG, {
      personenImDienst: () => [mBd.personen[0]], person: mBd.personen[0], qualGueltig: () => true, heute: HEUTE, module: AKTIV_ALLE,
    });
    expect(viaBranchen).toEqual(bOhne);
  });

  it("erkennt tag-1-Nachtüberhang (-1440 min) und vermeidet Fehlalarme an Grenzen, danach und in Lücke geteilter Dienste", () => {
    const vortag = betrieb({ bereitschaft: { [`p1|${TAG_VOR}`]: { stufe: "bd1", beginn: "16:00", ende: "08:00" } } });
    const bv = postenBereitschaftBefunde(vortag, FRUEH, TAG, vortag.personen[0], { module: AKTIV_ALLE });
    expect(bv).toHaveLength(1);
    expect(bv[0].text).toMatch(/Vortag/);

    const grenze = betrieb({ bereitschaft: { [`p1|${TAG_VOR}`]: { stufe: "bd1", beginn: "16:00", ende: "06:00" } } });
    expect(postenBereitschaftBefunde(grenze, FRUEH, TAG, grenze.personen[0], { module: AKTIV_ALLE })).toEqual([]);

    const danach = betrieb({ bereitschaft: { [`p1|${TAG}`]: { stufe: "bd1", beginn: "16:00", ende: "08:00" } } });
    expect(postenBereitschaftBefunde(danach, FRUEH, TAG, danach.personen[0], { module: AKTIV_ALLE })).toEqual([]);

    const luecke = betrieb({ bereitschaft: { [`p1|${TAG}`]: { stufe: "bd1", beginn: "11:00", ende: "14:00" } } });
    expect(postenBereitschaftBefunde(luecke, GET_TAG, TAG, luecke.personen[0], { module: AKTIV_ALLE })).toEqual([]);

    const treffer2 = betrieb({ bereitschaft: { [`p1|${TAG}`]: { stufe: "bd1", beginn: "17:00", ende: "22:00" } } });
    expect(postenBereitschaftBefunde(treffer2, GET_TAG, TAG, treffer2.personen[0], { module: AKTIV_ALLE })).toHaveLength(1);
  });

  it("berücksichtigt Postenwechsel, unbekannte Stufe, fehlende Dienstzeiten, fehlendes Soll und inaktives Modul", () => {
    const wechsel = betrieb({
      postenPlan: { [`p1|${TAG}`]: [{ posten: "po1" }, { ab: "10:00", posten: "po2" }] },
      bereitschaft: { [`p1|${TAG}`]: { stufe: "bd1", beginn: "11:00", ende: "15:00" } },
    });
    const bw = postenBereitschaftBefunde(wechsel, FRUEH, TAG, wechsel.personen[0], { module: AKTIV_ALLE });
    expect(bw).toHaveLength(1);
    expect(bw[0].text).toMatch(/Streife/);

    const unbekStufe = betrieb({ bereitschaft: { [`p1|${TAG}`]: { stufe: "weg", beginn: "08:00", ende: "12:00" } } });
    const bs = postenBereitschaftBefunde(unbekStufe, FRUEH, TAG, unbekStufe.personen[0], { module: AKTIV_ALLE });
    expect(bs[0]).toMatchObject({ offen: true, stufe: "hinweis" });
    expect(bs[0].text).toMatch(/Stufe unbekannt/);

    const ohneZeit = betrieb({ bereitschaft: { [`p1|${TAG}`]: { stufe: "bd1", beginn: "16:00", ende: "08:00" } } });
    const bo = postenBefunde(ohneZeit, OHNE_ZEIT, TAG, ohneZeit.personen[0], [ohneZeit.personen[0]], opts());
    expect(bo[0]).toMatchObject({ offen: true, stufe: "hinweis" });
    expect(bo[0].text).toMatch(/Dienstzeiten fehlen/);

    const ohneSoll = betrieb({
      objekte: [{ id: "o1", name: "Nord", posten: [{ id: "po1", name: "Pforte", soll: {}, qualifikationen: [] }] }],
      bereitschaft: { [`p1|${TAG}`]: { stufe: "bd1", beginn: "08:00", ende: "12:00" } },
    });
    expect(postenBefunde(ohneSoll, FRUEH, TAG, ohneSoll.personen[0], [ohneSoll.personen[0]], opts())).toHaveLength(1);
    expect(postenBefunde(ohneSoll, FRUEH, TAG, ohneSoll.personen[0], [ohneSoll.personen[0]], opts(AKTIV_NUR_POSTEN))).toEqual([]);
    expect(postenBereitschaftBefunde({ ...ohneSoll, pakete: ["sicherheit"] }, FRUEH, TAG, ohneSoll.personen[0], { module: AKTIV_ALLE })).toEqual([]);
  });

  it("postenPlanUnstimmigkeiten zählt unbekannt, inLuecke/ausgetreten/archiviert und abwesend mit Parität & Datenschutz", () => {
    const m = betrieb({
      personen: [
        person("p1"),
        person("p-arch", { status: "archiviert" }),
        person("p-aus", { austritt: TAG_VOR }),
        person("p-luecke", { unterbrechungen: [{ von: "2027-02-01", ab: "2027-03-01" }] }),
        person("p-abw"),
      ],
      abwesenheiten: [{ personId: "p-abw", von: TAG, bis: TAG, art: "krank" }],
      postenPlan: {
        [`p1|${TAG}`]: "po1",
        [`p-weg|${TAG}`]: "po1",
        [`p-arch|${TAG}`]: "po1",
        [`p-aus|${TAG}`]: "po1",
        [`p-luecke|${TAG}`]: [{ posten: "po1" }, { ab: "10:00", posten: "po2" }, { ab: "12:00", posten: "po1" }],
        [`p-abw|${TAG}`]: "po1",
        [`p-weg|${TAG_NACH}`]: "po1",
        [`p-anderer|${TAG}`]: "po2",
      },
    });
    const idx = postenPlanIndex(m);
    expect(postenPlanUnstimmigkeiten(m, TAG, "po1")).toEqual({ unbekannt: 1, nichtImDienst: 3, abwesend: 1 });
    expect(postenPlanUnstimmigkeiten(m, TAG, "po1", idx)).toEqual({ unbekannt: 1, nichtImDienst: 3, abwesend: 1 });
    expect(postenPlanUnstimmigkeiten(m, TAG, "po2", idx)).toEqual({ unbekannt: 1, nichtImDienst: 1, abwesend: 0 });
    expect(postenPlanUnstimmigkeiten(m, TAG, Number.NaN, idx)).toEqual({ unbekannt: 0, nichtImDienst: 0, abwesend: 0 });

    const bOhne = postenBefunde(m, FRUEH, TAG, m.personen[0], [m.personen[0]], opts());
    const bMit = postenBefunde(m, FRUEH, TAG, m.personen[0], [m.personen[0]], opts(AKTIV_ALLE, idx));
    expect(bMit).toEqual(bOhne);
    expect(bOhne).toHaveLength(1);
    expect(bOhne[0]).toMatchObject({ regel: "branche", regelId: "POSTEN-BESETZUNG-01", stufe: "hinweis", offen: true });
    expect(bOhne[0].text).toMatch(/1 unbekannte Person, 3 Personen nicht im Dienst, 1 abwesende Person/);
    expect(bOhne[0].text).not.toMatch(/krank|p-weg|p-arch|p-aus|p-luecke|p-abw|Vorname|Nachname/i);
    expect(bOhne[0].sperrt).not.toBe(true);
  });
});

describe("Abgrenzung: nachtAusgleichHinweis bleibt unverändert und unverdrahtet", () => {
  it("wird weder von pruefen() noch von einteilungsBefunde() ausgegeben", () => {
    const m = {
      id: "m-na",
      bundesland: "NW",
      anker: "2026-01-05",
      zyklus: { wochen: 1, tage: ["-", "-", "-", "-", "-", "-", "-"] },
      einheiten: [{ id: "e1", name: "E1" }],
      dienstarten: [{ id: "N", kurz: "N", name: "Nacht", start: "22:00", ende: "08:00", pause: 30 }],
      personen: [person("p1")],
      abweichungen: Object.fromEntries(
        Array.from({ length: 28 }, (_, i) => [`p1|2027-01-${String(i + 1).padStart(2, "0")}`, "N"]),
      ),
      abwesenheiten: [],
      einstellungen: { ruhezeit: 11, nachtfenster: { von: "23:00", bis: "06:00" } },
    };
    expect(nachtAusgleichHinweis(() => 9.5, "2027-01-28").hinweis).toBe(true);
    expect(pruefen(m, "2027-01-01", "2027-01-28").some((b) => JSON.stringify(b).includes("AZ-NACHT-AUSGLEICH-01"))).toBe(false);
    expect(einteilungsBefunde(m, m.personen[0], m.dienstarten[0], "2027-01-28", {
      dienstAm: () => "N",
      alleinOhnePartner: () => false,
      heute: HEUTE,
    }).some((b) => b.regelId === "AZ-NACHT-AUSGLEICH-01")).toBe(false);
  });
});
