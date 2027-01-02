/* ==========================================================================
   W18A-REQ042-ERSTENTWURF-OPT — Harte Äquivalenz- & Edge-Case-Tests (L2–L5)

   Prüft 100 % bitgenaue Äquivalenz der vier risikoarmen Engine-Optimierungen:
   - L2: 52-Sonntage-Sprung in dayNr (freieSonntage & sonntagsfreiBefund),
         Schaltjahre (2024, 2028), Nicht-Schaltjahre (2026, 2027), 53-So-Jahr
         (2023), Jahresgrenzen, eintritt/austritt (auch direkt an Sonntagen),
         Reihenfolge & Summe exakt gleich zur 365/366-Tage-Referenzschleife.
   - L3: nachpruefen verdraengt()-Skip nur bei !hatPosten && !sichtEntwuerfe;
         bei hatPosten: true, bei sichtEntwuerfe sowie bei !stand bleibt
         verdraengt()/Fail-Closed aktiv.
   - L4: heuteTag einmal je Lauf durchgereicht (o.heute NICHT erzwungen,
         Fallback auf heute()); identisches Verhalten mit/ohne opt.heuteTag.
   - L5: zyklusHatDienst-Kurzschluss in einheitDienst (leerer vs. aktiver
         Schichtzyklus), daById mit exakt erstem Treffer wie findeNachId
         (doppelte dienstarten-IDs), branchenLeer-Fast-Path nur bei inaktiven
         Modulen, unveränderte Schutzgrenzen & goldener SHA-256 (p0a 5.000 MA).
   ========================================================================== */
import { describe, it, expect } from "vitest";
import { createHash } from "node:crypto";
import { addDays, dow, freieSonntage, FREIE_SONNTAGE_MIN } from "../server/lib/regelwerk.mjs";
import { sonntagsfreiBefund, sonntagsArbeit } from "../server/lib/engine/befunde.mjs";
import { planeVorschlag, planerEinstieg, nachpruefen } from "../server/lib/engine/planer.mjs";
import { daByIdFuer } from "../server/lib/engine/plan.mjs";
import { hindernisBefunde, ersatzVorschlaege, ersatzZaehlen } from "../server/lib/engine/einsatz.mjs";
import { modulAktivSatz } from "../server/lib/branchenbefunde.mjs";
import { einheitDienst, einteilungsBefunde } from "../server/lib/fachpruefung.mjs";
import { neuesVorgabenBudget } from "../server/lib/vorgabenwirkung.mjs";
import { mitTagesdatum } from "../server/lib/engine/zeit.mjs";
import { tagNr, tagAus } from "../server/lib/schutzpruefung.mjs";
import { MINDEST_MAX } from "../server/lib/gestalt.mjs";
import { AUSFALL_GRENZEN } from "../server/lib/intelligence/funktionen/ausfallvorschlag.mjs";

const HEUTE = "2026-12-20";
const YM = "2027-02";
const sha256 = (x) => createHash("sha256").update(JSON.stringify(x)).digest("hex");

/** Referenzschleife (pre-W18A) für freieSonntage. */
function freieSonntageReferenz(hatDienst, jahr, bisDatum = null) {
  let frei = 0, gearbeitet = 0, offen = 0;
  for (let d = `${jahr}-01-01`; d <= `${jahr}-12-31`; d = addDays(d, 1)) {
    if (dow(d) !== 6) continue;
    if (bisDatum && d > bisDatum) { offen++; continue; }
    if (hatDienst(d)) gearbeitet++; else frei++;
  }
  const moeglich = frei + offen;
  return {
    frei,
    gearbeitet,
    offen,
    moeglich,
    verletzt: moeglich < FREIE_SONNTAGE_MIN,
    knapp: moeglich >= FREIE_SONNTAGE_MIN && frei < FREIE_SONNTAGE_MIN,
    noetig: FREIE_SONNTAGE_MIN,
  };
}

/** Referenzschleife (pre-W18A) für sonntagsfreiBefund. */
function sonntagsfreiBefundReferenz(p, von, bis, arbeitet) {
  let letzterSo = null;
  for (let d = von; d <= bis; d = addDays(d, 1)) if (dow(d) === 6) letzterSo = d;
  if (!letzterSo) return { letzterSo, befund: null };
  const jahr = Number(letzterSo.slice(0, 4));
  const fs = freieSonntageReferenz(arbeitet, jahr, letzterSo);
  if (!(fs.verletzt || fs.knapp)) return { letzterSo, befund: null };
  return {
    letzterSo,
    befund: {
      art: "sonntagsfrei",
      schwere: fs.verletzt ? "danger" : "warn",
      datum: letzterSo,
      ref: `${p.id}|so${jahr}`,
      personId: p.id,
      titel: `Freie Sonntage ${fs.verletzt ? "unterschritten" : "knapp"} — ${p.nachname}`,
      text: fs.verletzt
        ? `${fs.frei} frei, ${fs.gearbeitet} gearbeitet. Selbst mit allen ${fs.offen} noch offenen Sonntagen sind ${FREIE_SONNTAGE_MIN} nicht mehr erreichbar.`
        : `${fs.frei} von ${FREIE_SONNTAGE_MIN} bisher frei, ${fs.offen} Sonntage stehen noch offen.`,
    },
  };
}

function synthetischerBetrieb(n, { mitZyklus = false, mitPosten = false, sichtEntwuerfe = null } = {}) {
  const gruppen = Math.max(2, Math.ceil(n / 25));
  const einheiten = [];
  for (let g = 1; g <= gruppen; g++) einheiten.push({ id: `e${g}`, name: `Einheit ${g}` });
  const personen = [];
  for (let i = 1; i <= n; i++) {
    const g = ((i - 1) % gruppen) + 1;
    personen.push({
      id: `p${i}`,
      vorname: `V${i}`,
      nachname: `N${i}`,
      bereich: `e${g}`,
      zugehoerigkeit: [{ ab: "2024-01-01", einheitId: `e${g}` }],
      eintritt: "2024-01-01",
      wochenstunden: i % 5 === 0 ? 30 : 40,
      qualifikationen: i % 3 === 0 ? ["fk"] : [],
      imSchichtdienst: true,
      gruppe: ((i - 1) % 4) + 1,
      rolle: "mitarbeiter",
    });
  }
  const stempel = { am: "2026-12-01T08:00:00.000Z", vonRolle: "leitung", vonPerson: "p1" };
  const bedarf = Math.max(1, Math.floor(n / 12));
  return {
    id: "part-b1",
    name: "Synth-Partition",
    bundesland: "NW",
    anker: "2026-01-05",
    zyklus: { wochen: 1, tage: mitZyklus ? ["F", "F", "F", "F", "F", "-", "-"] : ["-", "-", "-", "-", "-", "-", "-"] },
    personen,
    einheiten,
    dienstarten: [
      { id: "F", name: "Früh", start: "06:00", ende: "14:00", pause: 30, ...(mitPosten ? { posten: true } : {}), mindest: { mo_do: bedarf, fr: bedarf, sa: Math.max(1, Math.floor(bedarf * 0.7)), so: Math.max(1, Math.floor(bedarf * 0.7)) } },
      { id: "S", name: "Spät", start: "14:00", ende: "22:00", pause: 30, mindest: { mo_do: Math.max(1, Math.floor(bedarf * 0.8)), fr: Math.max(1, Math.floor(bedarf * 0.8)), sa: Math.max(1, Math.floor(bedarf * 0.5)), so: Math.max(1, Math.floor(bedarf * 0.5)) } },
      { id: "N", name: "Nacht", start: "22:00", ende: "06:00", pause: 30, mindest: { mo_do: Math.max(1, Math.floor(bedarf * 0.4)), fr: Math.max(1, Math.floor(bedarf * 0.4)), sa: Math.max(1, Math.floor(bedarf * 0.3)), so: Math.max(1, Math.floor(bedarf * 0.3)) } },
    ],
    qualifikationen: [{ id: "fk", name: "Fachkraft" }],
    abwesenheiten: [],
    abweichungen: {},
    freigaben: {},
    vorgaben: [],
    wuensche: [],
    ...(sichtEntwuerfe ? { sichtEntwuerfe } : {}),
    einstellungen: {
      planFreigabe: true,
      ruhezeit: 11,
      maxFolge: 6,
      maxNachtFolge: 4,
      kiSteuerung: {
        betrieb: { an: true, ...stempel },
        betriebsratFrage: { antwort: "nein", ...stempel },
        pause: { aktiv: false, nr: 1, ...stempel },
        planerSchalter: { an: true, ...stempel },
        planerModus: { modus: "automatisch", ...stempel },
      },
    },
  };
}

function basisMini({ mitPosten = false, sichtEntwuerfe = null, dienstarten = null, zyklusTage = null, ablauf = null } = {}) {
  return {
    id: "w18a-mini",
    name: "Mini",
    bundesland: "NW",
    anker: "2026-01-05",
    zyklus: { wochen: 1, tage: zyklusTage ?? ["-", "-", "-", "-", "-", "-", "-"] },
    einheiten: [{ id: "e1", name: "E1" }, { id: "pool", name: "Pool", pool: true }],
    dienstarten: dienstarten ?? [
      { id: "F", name: "Früh", start: "06:00", ende: "14:00", pause: 30, ...(mitPosten ? { posten: true } : {}) },
      { id: "S", name: "Spät", start: "14:00", ende: "22:00", pause: 30 },
      { id: "N", name: "Nacht", start: "22:00", ende: "06:00", pause: 30 },
    ],
    qualifikationen: [{ id: "fk", name: "Fachkraft", kurz: "FK", gueltigMonate: 12, harteSperre: true, ebene: "bund" }],
    personen: [
      {
        id: "p1",
        vorname: "Anna",
        nachname: "Test",
        bereich: "e1",
        eintritt: "2024-01-01",
        wochenstunden: 40,
        qualifikationen: ["fk"],
        qualNachweise: [{ qualId: "fk", ablauf: ablauf ?? "2028-12-31" }],
        imSchichtdienst: true,
        rolle: "mitarbeiter",
      },
      {
        id: "p2",
        vorname: "Bernd",
        nachname: "Probe",
        bereich: "e1",
        eintritt: "2024-01-01",
        wochenstunden: 40,
        qualifikationen: ["fk"],
        qualNachweise: [{ qualId: "fk", ablauf: ablauf ?? "2028-12-31" }],
        imSchichtdienst: true,
        rolle: "mitarbeiter",
      },
    ],
    abwesenheiten: [],
    abweichungen: {},
    freigaben: {},
    vorgaben: [],
    wuensche: [],
    ...(sichtEntwuerfe ? { sichtEntwuerfe } : {}),
    einstellungen: { ruhezeit: 11, maxFolge: 6, maxNachtFolge: 4 },
  };
}

describe("W18A L2 — 52-Sonntage-Sprung in dayNr (freieSonntage & sonntagsfreiBefund)", () => {
  it("liefert für Schaltjahre (2024, 2028), Nicht-Schaltjahre (2026, 2027) und 53-So-Jahr (2023) exakt Summe & Aufrufreihenfolge", () => {
    const jahre = [2023, 2024, 2026, 2027, 2028];
    const muster = [
      () => false,
      () => true,
      (d) => Number(d.slice(8, 10)) % 2 === 0,
      (d) => d >= "2024-02-25" && d <= "2024-12-29",
      (d) => d < "2028-03-05" || d === "2028-12-31",
    ];
    for (const jahr of jahre) {
      const bisListe = [null, `${jahr}-01-01`, `${jahr}-02-29`, `${jahr}-06-15`, `${jahr}-12-27`, `${jahr}-12-31`];
      for (const fn of muster) {
        for (const bis of bisListe) {
          const aufrufeNeu = [];
          const aufrufeRef = [];
          const resNeu = freieSonntage((d) => { aufrufeNeu.push(d); return fn(d); }, jahr, bis);
          const resRef = freieSonntageReferenz((d) => { aufrufeRef.push(d); return fn(d); }, jahr, bis);
          expect(resNeu, `${jahr} bis=${bis}`).toEqual(resRef);
          expect(aufrufeNeu, `Reihenfolge ${jahr} bis=${bis}`).toEqual(aufrufeRef);

          const nrFn = (d) => fn(d);
          nrFn.nr = (n) => fn(tagAus(n));
          expect(freieSonntage(nrFn, jahr, bis), `nr-Fast-Path ${jahr} bis=${bis}`).toEqual(resRef);
        }
      }
    }
    // Nicht-kanonisches bisDatum & Nicht-Strings (123, true, {}) nutzen sauber den Fallback ohne TypeError/NaN
    for (const badBis of ["2026-06", 123, true, {}]) {
      const got = freieSonntage((d) => d.endsWith("-05"), 2026, badBis);
      expect(got, `bisDatum=${String(badBis)}`).toEqual(freieSonntageReferenz((d) => d.endsWith("-05"), 2026, badBis));
      expect(Number.isNaN(got.frei) || Number.isNaN(got.gearbeitet) || Number.isNaN(got.offen)).toBe(false);
    }
  });

  it("prüft Jahresgrenzen sowie eintritt/austritt mitten im Jahr und direkt an Sonntagen exakt identisch zur Referenzschleife", () => {
    const p = { id: "p-so", nachname: "Sonntag" };
    const zeiten = [
      ["2024-02-25", "2024-03-03"], // Schaltjahr-Sonntag vor/nach 29.02.
      ["2028-02-27", "2028-03-05"], // Schaltjahr 2028
      ["2026-12-28", "2027-01-03"], // Jahresgrenze inkl. Sonntag 03.01.
      ["2026-12-28", "2027-01-02"], // Jahresgrenze ohne Sonntag
      ["2027-12-27", "2028-01-02"], // Wechsel 2027 -> Schaltjahr 2028
      ["2026-06-07", "2026-06-07"], // Einzelner Sonntag
      ["2026-06-08", "2026-06-13"], // Woche ohne Sonntag
      ["2026-06-14", "2026-06-07"], // Rückwärts (leer)
      ["2026-01-01", "2026-12-31"], // Volles Nicht-Schaltjahr
      ["2024-01-01", "2024-12-31"], // Volles Schaltjahr
      ["2028-01-01", "2028-12-31"], // Volles Schaltjahr mit 53 Sonntagen
    ];
    const teiljahre = [
      { eintritt: "2024-03-03", austritt: "2024-11-10" }, // direkt auf Sonntagen
      { eintritt: "2026-05-06", austritt: "2026-09-16" }, // mitten im Jahr
      { eintritt: "2027-01-03", austritt: "2027-12-26" }, // erster/letzter Sonntag
      { eintritt: "2028-01-02", austritt: "2028-12-31" }, // erster/letzter Sonntag Schaltjahr
      { eintritt: "2026-01-01", austritt: "2026-12-31" },
    ];
    for (const tj of teiljahre) {
      const m = basisMini();
      const person = { ...m.personen[0], ...p, ...tj };
      const abw = {};
      for (let d = tj.eintritt; d <= tj.austritt; d = addDays(d, 1)) {
        if (dow(d) === 6) abw[`${person.id}|${d}`] = "F";
      }
      const mTest = { ...m, personen: [person], abweichungen: abw };
      const arb = sonntagsArbeit(mTest, person);
      for (const [von, bis] of zeiten) {
        expect(sonntagsfreiBefund(mTest, person, von, bis, arb), `${tj.eintritt}..${tj.austritt} [${von}..${bis}]`)
          .toEqual(sonntagsfreiBefundReferenz(person, von, bis, arb));
      }
    }
    // Check tagNr/tagAus boundary sanity
    expect(tagAus(tagNr("2028-02-29"))).toBe("2028-02-29");
    expect(tagAus(tagNr("2024-02-29"))).toBe("2024-02-29");
  });
});

describe("W18A L3 — nachpruefen: verdraengt()-Skip nur ohne Postendienst und ohne sichtEntwuerfe", () => {
  it("lässt verdraengt bei hatPosten: true aktiv", () => {
    const d = "2027-02-03";
    const m = basisMini({ mitPosten: true });
    const stand = { ...m, abweichungen: { [`p1|${d}`]: "F", [`p2|${d}`]: "S" } };
    const np = mitTagesdatum(HEUTE, () => nachpruefen(m, stand, [{ personId: "p1", datum: d, dienstId: "F" }], neuesVorgabenBudget()));
    expect(np.verdraengte).toBe(1);
    expect(np.durch).toBe(false);
  });

  it("lässt verdraengt bei sichtEntwuerfe aktiv", () => {
    const d = "2027-02-03";
    const m = basisMini({ sichtEntwuerfe: { heute: HEUTE } });
    const stand = { ...m, abweichungen: { [`p1|${d}`]: "F", [`p2|${d}`]: "S" } };
    const np = mitTagesdatum(HEUTE, () => nachpruefen(m, stand, [{ personId: "p1", datum: d, dienstId: "F" }], neuesVorgabenBudget()));
    expect(np.verdraengte).toBe(1);
    expect(np.durch).toBe(false);
  });

  it("bleibt ohne standNurAusEigenen fail-closed und überspringt verdraengt nur mit standNurAusEigenen: true bei !hatPosten && !sichtEntwuerfe", () => {
    const d = "2027-02-03";
    const m = basisMini({ mitPosten: false, sichtEntwuerfe: null });
    const standTampered = { ...m, abweichungen: { [`p1|${d}`]: "F", [`p2|${d}`]: "S" } };

    // Standalone ohne internes Flag: 100 % fail-closed -> erkennt fremde Manipulation
    const npFailClosed = mitTagesdatum(HEUTE, () => nachpruefen(m, standTampered, [{ personId: "p1", datum: d, dienstId: "F" }], neuesVorgabenBudget()));
    expect(npFailClosed.verdraengte).toBe(1);
    expect(npFailClosed.durch).toBe(false);

    // Interner Aufruf mit standNurAusEigenen: true: Skip greift bei !hatPosten && !sichtEntwuerfe
    const npSkip = mitTagesdatum(HEUTE, () => nachpruefen(m, standTampered, [{ personId: "p1", datum: d, dienstId: "F" }], neuesVorgabenBudget(), { standNurAusEigenen: true }));
    expect(npSkip.verdraengte).toBe(0);
    expect(npSkip.durch).toBe(true);

    // Auch mit standNurAusEigenen: true bleibt !stand sowie hatPosten/sichtEntwuerfe fail-closed
    const npNullStand = mitTagesdatum(HEUTE, () => nachpruefen(m, null, [{ personId: "p1", datum: d, dienstId: "F" }], neuesVorgabenBudget(), { standNurAusEigenen: true }));
    expect(npNullStand.verdraengte).toBe(1);
    expect(npNullStand.durch).toBe(false);

    const mPosten = basisMini({ mitPosten: true });
    const standPosten = { ...mPosten, abweichungen: { [`p1|${d}`]: "F", [`p2|${d}`]: "S" } };
    const npPosten = mitTagesdatum(HEUTE, () => nachpruefen(mPosten, standPosten, [{ personId: "p1", datum: d, dienstId: "F" }], neuesVorgabenBudget(), { standNurAusEigenen: true }));
    expect(npPosten.verdraengte).toBe(1);
    expect(npPosten.durch).toBe(false);

    const mEntwurf = basisMini({ sichtEntwuerfe: { heute: HEUTE } });
    const standEntwurf = { ...mEntwurf, abweichungen: { [`p1|${d}`]: "F", [`p2|${d}`]: "S" } };
    const npEntwurf = mitTagesdatum(HEUTE, () => nachpruefen(mEntwurf, standEntwurf, [{ personId: "p1", datum: d, dienstId: "F" }], neuesVorgabenBudget(), { standNurAusEigenen: true }));
    expect(npEntwurf.verdraengte).toBe(1);
    expect(npEntwurf.durch).toBe(false);
  });
});

describe("W18A L4 — heuteTag einmal je Lauf durchreichen (mit/ohne opt.heuteTag identisch)", () => {
  it("liefert identische Ergebnisse mit und ohne explizites opt.heuteTag und erzwingt o.heute nicht", { timeout: 15000 }, () => {
    const d = "2027-02-03";
    const m = basisMini({ ablauf: "2027-01-10" });
    const p1 = m.personen[0];
    const da = m.dienstarten[0];

    const hOhne = mitTagesdatum(HEUTE, () => hindernisBefunde(m, p1, d, da));
    const hMit = mitTagesdatum("2026-01-01", () => hindernisBefunde(m, p1, d, da, { heuteTag: HEUTE }));
    expect(hMit).toEqual(hOhne);

    // Nach Ablaufdatum ist die Qualifikation abgelaufen -> sperrt
    const hAbgelaufen = mitTagesdatum("2027-02-01", () => hindernisBefunde(m, p1, d, da));
    const hAbgelaufenOpt = mitTagesdatum(HEUTE, () => hindernisBefunde(m, p1, d, da, { heuteTag: "2027-02-01" }));
    expect(hAbgelaufenOpt).toEqual(hAbgelaufen);
    expect(hAbgelaufenOpt.some((b) => b.regel === "qualifikationGesetzlich")).toBe(true);
    // Betreiberentscheidung 01.01.2027: Qualifikation zählt zum Schichtdatum (d=2027-02-03 > ablauf 2027-01-10),
    // nicht zum Tagesdatum -> sperrt auch bei heute=2026-12-20.
    expect(hOhne.some((b) => b.regel === "qualifikationGesetzlich")).toBe(true);

    const eOhne = mitTagesdatum(HEUTE, () => ersatzVorschlaege(m, d, "F"));
    const eMit = mitTagesdatum("2026-01-01", () => ersatzVorschlaege(m, d, "F", undefined, { heuteTag: HEUTE }));
    expect(eMit).toEqual(eOhne);

    const mp = synthetischerBetrieb(60);
    const pvOhne = mitTagesdatum(HEUTE, () => planeVorschlag(mp, YM, { freigabe: true, sollOrientiert: true, zuege: 0 }));
    const pvMit = mitTagesdatum("2026-01-01", () => planeVorschlag(mp, YM, { freigabe: true, sollOrientiert: true, zuege: 0, heuteTag: HEUTE }));
    expect(pvMit).toEqual(pvOhne);

    // o.heute wird in planeVorschlag NICHT erzwungen (gilt weiterhin die Uhr/mitTagesdatum)
    const mAblauf = { ...mp, qualifikationen: [{ id: "fk", name: "Fachkraft", gueltigMonate: 12, harteSperre: true, ebene: "bund" }],
      personen: mp.personen.map((p) => ({ ...p, qualNachweise: [{ qualId: "fk", ablauf: "2027-01-10" }] })) };
    const pvRef = mitTagesdatum(HEUTE, () => planeVorschlag(mAblauf, YM, { freigabe: true, sollOrientiert: true, zuege: 0 }));
    const pvIgnoriertOHeute = mitTagesdatum(HEUTE, () => planeVorschlag(mAblauf, YM, { freigabe: true, sollOrientiert: true, zuege: 0, heute: "2027-02-01" }));
    expect(pvIgnoriertOHeute).toEqual(pvRef);
    // Schichtdatum maßgeblich: das Tagesdatum ändert das Ergebnis nicht mehr (alle Schichten liegen nach dem Ablauf 2027-01-10),
    // gegenüber gültigen Nachweisen (ablauf 2030) werden weniger Dienste gesetzt.
    const pvAbgelaufen = mitTagesdatum("2027-02-01", () => planeVorschlag(mAblauf, YM, { freigabe: true, sollOrientiert: true, zuege: 0 }));
    expect(pvAbgelaufen).toEqual(pvRef);
    const mGueltig = { ...mAblauf, personen: mAblauf.personen.map((p) => ({ ...p, qualNachweise: [{ qualId: "fk", ablauf: "2030-01-01" }] })) };
    const pvGueltig = mitTagesdatum(HEUTE, () => planeVorschlag(mGueltig, YM, { freigabe: true, sollOrientiert: true, zuege: 0 }));
    expect(pvRef.gesetzt.length).toBeLessThan(pvGueltig.gesetzt.length);

    // nachpruefen mit vs. ohne opt.heuteTag
    const standMini = { ...m, abweichungen: { [`p1|${d}`]: "F" } };
    const npOhne = mitTagesdatum("2027-02-01", () => nachpruefen(m, standMini, [{ personId: "p1", datum: d, dienstId: "F" }], neuesVorgabenBudget()));
    const npMit = mitTagesdatum(HEUTE, () => nachpruefen(m, standMini, [{ personId: "p1", datum: d, dienstId: "F" }], neuesVorgabenBudget(), { heuteTag: "2027-02-01" }));
    expect(npMit).toEqual(npOhne);
    expect(npMit.gesetz).toBeGreaterThan(0);

    // Ungültiges opt.heuteTag fällt sauber auf heute() zurück (fail-closed bei abgelaufener Qualifikation)
    for (const badTag of ["", "bogus", "2026-02-30", "2026-99-99", 123]) {
      const hb = mitTagesdatum("2027-02-01", () => hindernisBefunde(m, p1, d, da, { heuteTag: badTag }));
      expect(hb.some((b) => b.regel === "qualifikationGesetzlich"), `hindernisBefunde badTag=${String(badTag)}`).toBe(true);

      const ez = mitTagesdatum("2027-02-01", () => ersatzZaehlen(m, d, "F", { heuteTag: badTag }));
      expect(ez, `ersatzZaehlen badTag=${String(badTag)}`).toBe(0);

      const ev = mitTagesdatum("2027-02-01", () => ersatzVorschlaege(m, d, "F", undefined, { heuteTag: badTag }));
      expect(ev.find((x) => x.person.id === "p1")?.moeglich, `ersatzVorschlaege badTag=${String(badTag)}`).toBe(false);

      const np = mitTagesdatum("2027-02-01", () => nachpruefen(m, standMini, [{ personId: "p1", datum: d, dienstId: "F" }], neuesVorgabenBudget(), { heuteTag: badTag }));
      expect(np.gesetz, `nachpruefen badTag=${String(badTag)}`).toBe(1);
      expect(np.durch, `nachpruefen durch badTag=${String(badTag)}`).toBe(false);
    }

    // planerEinstieg verwirft opt.heuteTag (kein Split-Brain zu planungsreife)
    const mReif = synthetischerBetrieb(60);
    const mReifAblauf = { ...mReif, qualifikationen: [{ id: "fk", name: "Fachkraft", gueltigMonate: 12, harteSperre: true, ebene: "bund" }],
      personen: mReif.personen.map((p) => ({ ...p, qualNachweise: [{ qualId: "fk", ablauf: "2027-02-10" }] })) }; // Ablauf mitten im Planmonat: Schichten bis 10.02. sind qualifiziert, danach gesperrt (Schichtdatum maßgeblich)
    const peRef = mitTagesdatum(HEUTE, () => planerEinstieg(mReifAblauf, YM, { knopf: false, heute: HEUTE, sollOrientiert: true, zuege: 0 }));
    const peDrop = mitTagesdatum(HEUTE, () => planerEinstieg(mReifAblauf, YM, { knopf: false, heute: HEUTE, heuteTag: "2027-02-01", sollOrientiert: true, zuege: 0 }));
    expect(peDrop).toEqual(peRef);
    expect(peDrop.gesetzt.length).toBeGreaterThan(0);
  });
});

describe("W18A L5 — zyklusHatDienst-Kurzschluss & daById (erster Treffer wie findeNachId)", () => {
  it("unterscheidet leeres vs. aktives zyklus.tage sauber in einheitDienst", () => {
    const mLeer = basisMini({ zyklusTage: ["-", "-", "-", "-", "-", "-", "-"] });
    expect(einheitDienst(mLeer, "e1", "2027-02-03")).toBeNull();

    const mEmpty = basisMini({ zyklusTage: [] });
    expect(einheitDienst(mEmpty, "e1", "2027-02-03")).toBeNull();

    const mAktiv = basisMini({ zyklusTage: ["-", "-", "F", "-", "-", "-", "-"] });
    // anker 2026-01-05 (Mo), 2027-02-03 (Mi) => zwischen 394 Tagen => 394 % 7 = 2 => "F"
    expect(einheitDienst(mAktiv, "e1", "2027-02-03")).toBe("F");
    expect(einheitDienst(mAktiv, "e1", "2027-02-02")).toBeNull();
    expect(einheitDienst(mAktiv, "pool", "2027-02-03")).toBeNull();
  });

  it("wählt bei doppelten dienstarten-IDs exakt den ersten Treffer wie findeNachId", () => {
    const erster = { id: "DUP", name: "Erster", start: "06:00", ende: "14:00", pause: 30 };
    const zweiter = { id: "DUP", name: "Zweiter-Ruf", start: "22:00", ende: "06:00", pause: 0, form: "ruf" };
    const d = "2027-02-03";
    const m = basisMini({
      dienstarten: [
        erster,
        zweiter,
        { id: "S", name: "Spät", start: "14:00", ende: "22:00", pause: 30 },
      ],
    });
    expect(daByIdFuer(m).get("DUP")).toBe(erster);

    // Mit Vortag DUP (erster = 06:00-14:00 vs. zweiter = 22:00-06:00 Ruf) -> gegen 06:00 am Folgetag hat erster 16h Ruhe, zweiter wäre ruf
    // Prüfe gezielt gegen "00:00" Folgetag (10h Ruhe zu erster 14:00 -> ruhezeitGesetz; zu zweiter ruf -> KEIN Befund)
    const frueh = { id: "X", name: "X", start: "00:00", ende: "08:00", pause: 30 };
    const mDup = { ...m, dienstarten: [erster, zweiter, frueh], abweichungen: { "p1|2027-02-02": "DUP" } };
    const befMitMap = einteilungsBefunde(mDup, mDup.personen[0], frueh, d, {
      dienstAm: (p, t) => (p.id === "p1" && t === "2027-02-02" ? "DUP" : null),
      alleinOhnePartner: () => false,
      heute: HEUTE,
      daById: daByIdFuer(mDup),
    });
    const befOhneMap = einteilungsBefunde(mDup, mDup.personen[0], frueh, d, {
      dienstAm: (p, t) => (p.id === "p1" && t === "2027-02-02" ? "DUP" : null),
      alleinOhnePartner: () => false,
      heute: HEUTE,
    });
    expect(befMitMap).toEqual(befOhneMap);
    expect(befMitMap.some((b) => b.regel === "ruhezeitGesetz")).toBe(true);

    // ersatzVorschlaege & nachpruefen nutzen ebenfalls ersten Treffer
    const ev = mitTagesdatum(HEUTE, () => ersatzVorschlaege(mDup, d, "X"));
    expect(ev.find((x) => x.person.id === "p1")?.moeglich).toBe(false);
    const stand = { ...mDup, abweichungen: { ...mDup.abweichungen, [`p1|${d}`]: "X" } };
    const np = mitTagesdatum(HEUTE, () => nachpruefen(mDup, stand, [{ personId: "p1", datum: d, dienstId: "X" }], neuesVorgabenBudget()));
    expect(np.gesetz).toBeGreaterThan(0);
    expect(np.durch).toBe(false);
  });

  it("nutzt branchenLeer-Fast-Path nur bei nachweislich inaktiven Modulen und ohne zweiten Abschnitt", () => {
    const d = "2027-02-03";
    const mInaktiv = basisMini();
    const daNorm = mInaktiv.dienstarten[0];
    const vorabInaktiv = { aktivByM: new Map([[mInaktiv, modulAktivSatz(mInaktiv)]]) };
    const hMitVorab = mitTagesdatum(HEUTE, () => hindernisBefunde(mInaktiv, mInaktiv.personen[0], d, daNorm, { branchenVorab: vorabInaktiv }));
    const hOhneVorab = mitTagesdatum(HEUTE, () => hindernisBefunde(mInaktiv, mInaktiv.personen[0], d, daNorm));
    expect(hMitVorab).toEqual(hOhneVorab);

    // Aktives Modul (geteilterdienst) oder zweiterAbschnitt darf nicht übersprungen werden
    const daGeteilt = { id: "G", name: "Geteilt", start: "07:00", ende: "11:00", pause: 0, zweiterAbschnitt: { start: "12:00", ende: "16:00" } };
    const mGeteilt = basisMini({ dienstarten: [daGeteilt] });
    const vorabGeteilt = { aktivByM: new Map([[mGeteilt, { ...modulAktivSatz(mGeteilt), geteiltAn: true }]]) };
    const hgMitVorab = mitTagesdatum(HEUTE, () => hindernisBefunde(mGeteilt, mGeteilt.personen[0], d, daGeteilt, { branchenVorab: vorabGeteilt }));
    const hgOhneVorab = mitTagesdatum(HEUTE, () => hindernisBefunde(mGeteilt, mGeteilt.personen[0], d, daGeteilt));
    expect(hgMitVorab).toEqual(hgOhneVorab);
    expect(hgMitVorab.some((b) => b.regel === "branche")).toBe(true);
  });

  it("liefert goldene SHA-256-Äquivalenz für p0a (5.000 MA & 500 MA) und hält Schutzgrenzen unverändert", () => {
    const r500 = planerEinstieg(synthetischerBetrieb(500), YM, { knopf: false, heute: HEUTE, sollOrientiert: true });
    expect(sha256(r500)).toBe("2b2eb73c94a7f5bdf6b6cce880bbf9227b98e1e54f290252b1e1fb4bfd24133c");

    const r5k = planerEinstieg(synthetischerBetrieb(5000), YM, { knopf: false, heute: HEUTE, sollOrientiert: true });
    expect(sha256(r5k)).toBe("7270e41db91057043e19eaa2606ef4d0da6a63a98f617eb51acd2bf3c3c52931");

    expect(MINDEST_MAX).toBe(999);
    expect(AUSFALL_GRENZEN.personen).toBe(3000);
  }, 60000);
});
