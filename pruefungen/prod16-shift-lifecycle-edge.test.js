/* ==========================================================================
   PROD-16 — Shift-Exchange, Absence, Vacation, Split-Shift & On-Call Edge Cases
   across 2026 -> 2027 and DST transitions (Europe/Berlin).

   Covers:
   1. Shift exchange (Tausch): conflicting absences, rest-time violation across
      year-boundary & DST, cross-unit SV denial vs OL/PL approval, MA<->MA
      request/accept/reject lifecycle, privacy & server message masking.
   2. Vacation (Urlaub) & absence requests spanning 2026-12-28 -> 2027-01-05:
      year-boundary proration (Neujahr 2027-01-01 + weekend), remaining days &
      carryover (urlaubskonto + urlaubsfristen), half-day (halbtag) + storno,
      cancellation / single-day lift rollback.
   3. Split-shift (Geteilter Dienst): 2 stamp pairs, gap-spanning review,
      missing 2nd pair pre-freeze check, month freeze (monatEinfrieren),
      rest-time across spring/fall DST & year boundary (regression for uhrversatz
      in geteilterdienstBefunde); On-call (Rufbereitschaft / Bereitschaftsdienst):
      call-out union, overnight/DST day split, call-out rest-time trigger
      including exact-boundary overlap (s === beginn regression).
   4. Sicherheit Guard-book (Wachbuch append-only, 7-day nachtrag window across
      2026->2027, day-8 leitung-only + begruendung, kontrollgangLuecken across
      NYE & DST) + § 34a expiry warning & enforcement on NYE; Klinik/Pflege
      qualification expiry on NYE (2026-12-31 valid, 2027-01-01 expired).
   ========================================================================== */
import { describe, it, expect } from "vitest";
import { tauschKonflikte, tauschVorwarnung } from "../src/lib/tausch-konflikte.js";
import {
  partnerAntwortAnwenden,
  tauschZustimmungFehler,
  tauschPlanungEmpfaenger,
} from "../server/lib/tausch-gegenseite.mjs";
import { mitteilungenErzeugen } from "../server/lib/mitteilungen.mjs";
import { bestandFuerRolle, einheitZusammen, zusammenfuehren } from "../server/lib/rechte.mjs";
import {
  antragUmsetzen,
  urlaubskonto,
  urlaubsfristen,
  halbtagLage,
  abwesenheitTagAufheben,
} from "../src/lib/fachlogik.js";
import { urlaubsBerechnung } from "../server/lib/urlaubsanspruch.mjs";
import { urlaubskontoAktion } from "../server/lib/urlaubskonto.mjs";
import {
  geteilterdienstBefunde,
  istJeAbschnitt,
} from "../server/lib/modul-geteilterdienst.mjs";
import {
  zweitesPaar,
  erfassungZweiterAbschnitt,
  paarUeberLuecke,
  zweitesPaarFehltPruefer,
} from "../server/lib/modul-stempelabschnitt.mjs";
import { istEinfrieren } from "../server/lib/isteinfrieren.mjs";
import {
  bereitschaftAnrechnung,
  bereitschaftTagesMinuten,
  bereitschaftRuheBefunde,
} from "../server/lib/modul-bereitschaftsdienst.mjs";
import {
  wachbuchZusammen,
  kontrollgangLuecken,
} from "../server/lib/modul-wachbuch.mjs";
import { wachbuchAnhaengen, WB } from "../server/lib/modul-wachbuchweg.mjs";
import { s34aFehlt, s34aEinrichten } from "../server/lib/s34a.mjs";
import { nachweisStand, qualGueltig, einteilungsBefunde } from "../server/lib/fachpruefung.mjs";
import { nachweisErinnerung } from "../src/lib/nachweiserinnerung.js";
import { pflegeVerteilung, pflegequalBefunde } from "../server/lib/modul-pflegequal.mjs";
import { pruefeRegel } from "../server/lib/regelbaukasten.mjs";

const person = (id, extra = {}) => ({
  id,
  vorname: `V${id}`,
  nachname: `N${id}`,
  rolle: "mitarbeiter",
  bereich: "e1",
  status: "aktiv",
  eintritt: "2020-01-01",
  zugehoerigkeit: [{ ab: "2020-01-01", einheitId: "e1" }],
  qualifikationen: [],
  qualNachweise: [],
  wochenstunden: 40,
  urlaubsanspruch: 30,
  urlaubsuebertrag: 0,
  ...extra,
});

const basisMandant = (extra = {}) => ({
  id: "m-prod16",
  name: "Prod16 Betrieb",
  branche: "pflege",
  bundesland: "BY",
  paket: "enterprise",
  pakete: ["pflege", "klinik", "sicherheit"],
  anker: "2026-01-05",
  zyklus: { wochen: 1, tage: ["-", "-", "-", "-", "-", "-", "-"] },
  einheiten: [
    { id: "e1", name: "Station Nord", versatz: 0 },
    { id: "e2", name: "Station Sued", versatz: 0 },
  ],
  dienstarten: [
    { id: "F", name: "Frueh", kurz: "F", start: "06:00", ende: "14:00", pause: 30, form: "regel" },
    { id: "S", name: "Spaet", kurz: "S", start: "14:00", ende: "22:00", pause: 30, form: "regel" },
    { id: "S21", name: "Spaet21", kurz: "S2", start: "13:00", ende: "21:00", pause: 30, form: "regel" },
    { id: "F08", name: "Frueh08", kurz: "F8", start: "08:00", ende: "16:00", pause: 30, form: "regel" },
    { id: "F0730", name: "Frueh0730", kurz: "F7", start: "07:30", ende: "15:30", pause: 30, form: "regel" },
    { id: "N", name: "Nacht", kurz: "N", start: "22:00", ende: "06:00", pause: 30, form: "regel" },
  ],
  einstellungen: {
    ruhezeit: 11,
    maxFolge: 6,
    sollWochenstunden: 40,
    urlaubsanspruch: 30,
    branchenmodule: {},
  },
  personen: [],
  abweichungen: {},
  abwesenheiten: [],
  anfragen: [],
  nachrichten: [],
  aenderungen: [],
  bestaetigungen: [],
  qualifikationen: [],
  erfassung: {},
  einstempeln: {},
  ...extra,
});

/* ==========================================================================
   1. SHIFT EXCHANGE (TAUSCH) — 2026->2027 & DST
   ========================================================================== */
describe("PROD-16.1: Shift exchange (Tausch) lifecycle, conflicts, DST, cross-unit & masking", () => {
  it("handles MA<->MA request, accept, reject, planner notifications & blocks premature approval", () => {
    const pA = person("pA");
    const pB = person("pB");
    const pOL = person("pOL", { rolle: "planer" });
    const altM = basisMandant({
      personen: [pA, pB, pOL],
      abweichungen: { "pA|2026-12-31": "F", "pB|2026-12-31": "S" },
    });

    // Step 1: MA A creates request with fixed partner B -> partnerAntwort: "offen"
    const req = {
      id: "t-nye",
      typ: "tausch",
      personId: "pA",
      partnerId: "pB",
      partnerAntwort: "offen",
      von: "2026-12-31",
      bis: "2026-12-31",
      status: "offen",
      interessenten: [],
      erstellt: "2026-12-26T10:00:00Z",
    };
    const mMitReq = { ...altM, anfragen: [req] };
    expect(tauschZustimmungFehler(altM, mMitReq, "pA")).toBeNull();

    // Server creates notification to partner B
    const mitAnfrage = mitteilungenErzeugen(altM, mMitReq, "pA");
    expect(mitAnfrage.nachrichten.some((n) => n.id === "n-tauschanfrage-t-nye" && n.personId === "pB")).toBe(true);

    // Premature approval by OL before partner accepts -> blocked!
    const mFruehGenehmigt = { ...mMitReq, anfragen: [{ ...req, status: "genehmigt" }] };
    expect(tauschZustimmungFehler(mMitReq, mFruehGenehmigt, "pOL")).toMatch(/Zustimmung der Gegenseite/);

    // Forged acceptance by requester A -> blocked!
    const mGefaelcht = { ...mMitReq, anfragen: [{ ...req, partnerAntwort: "zugestimmt" }] };
    expect(tauschZustimmungFehler(mMitReq, mGefaelcht, "pA")).toMatch(/Gegenseite selbst/);

    // Step 2a: Partner B rejects -> terminates request (status: "abgelehnt")
    const abgelehnt = partnerAntwortAnwenden(req, { partnerAntwort: "abgelehnt" }, "VpB NpB", new Date("2026-12-26T11:00:00Z"));
    expect(abgelehnt.partnerAntwort).toBe("abgelehnt");
    expect(abgelehnt.status).toBe("abgelehnt");

    // Step 2b: Partner B accepts -> zugestimmt, OL notified, then OL approves & swaps shifts
    const zugestimmt = partnerAntwortAnwenden(req, { partnerAntwort: "zugestimmt" }, "VpB NpB", new Date("2026-12-26T11:05:00Z"));
    expect(zugestimmt.partnerAntwort).toBe("zugestimmt");
    expect(zugestimmt.status).toBe("offen");
    const mZugestimmt = { ...mMitReq, anfragen: [zugestimmt] };
    expect(tauschZustimmungFehler(mMitReq, mZugestimmt, "pB")).toBeNull();

    const planEmpf = tauschPlanungEmpfaenger(mZugestimmt, req, "pB", "2026-12-26");
    expect(planEmpf.map((x) => x.id)).toEqual(["pOL"]);
    const mitAntwort = mitteilungenErzeugen(mMitReq, mZugestimmt, "pB");
    expect(mitAntwort.nachrichten.some((n) => n.id === "n-tauschantwort-t-nye" && n.personId === "pA")).toBe(true);
    expect(mitAntwort.nachrichten.some((n) => n.id === "n-tauschplanung-t-nye-pOL" && n.personId === "pOL")).toBe(true);

    // Step 3: OL approves & executes swap
    const mGenehmigt = { ...mZugestimmt, anfragen: [{ ...zugestimmt, status: "genehmigt" }] };
    expect(tauschZustimmungFehler(mZugestimmt, mGenehmigt, "pOL")).toBeNull();
    const umgesetzt = antragUmsetzen(mGenehmigt, { ...zugestimmt, status: "genehmigt" });
    expect(umgesetzt.abweichungen["pA|2026-12-31"]).toBe("S");
    expect(umgesetzt.abweichungen["pB|2026-12-31"]).toBe("F");
  });

  it("detects conflicting absence and masks partner's absence reason & sensitive fields in views", () => {
    const pA = person("pA");
    const pB = person("pB");
    const pC = person("pC");
    const m = basisMandant({
      personen: [pA, pB, pC],
      abweichungen: { "pA|2027-01-01": "F" },
      abwesenheiten: [{ id: "abw-1", personId: "pB", art: "krank", von: "2027-01-01", bis: "2027-01-02" }],
      anfragen: [
        {
          id: "t-mask",
          typ: "tausch",
          personId: "pA",
          partnerId: "pB",
          partnerAntwort: "offen",
          von: "2027-01-01",
          bis: "2027-01-01",
          status: "offen",
          antwort: "Interne Notiz der Leitung",
          freigaben: [{ von: "OL", zeit: "x" }],
          interessenten: ["pC"],
          erstellt: "2026-12-26T10:00:00Z",
        },
        {
          id: "t-open",
          typ: "tausch",
          personId: "pA",
          partnerId: null,
          von: "2027-01-02",
          bis: "2027-01-02",
          status: "offen",
          interessenten: ["pC"],
          erstellt: "2026-12-26T10:00:00Z",
        },
      ],
    });

    // tauschKonflikte detects pB's absence conflict
    const k = tauschKonflikte(m, m.anfragen[0], { heuteTag: "2026-12-26" });
    expect(k.hinweise.some((h) => h.personId === "pB" && h.texte.some((t) => /^abwesend \(/.test(t)))).toBe(true);

    // tauschVorwarnung masks pB's absence reason for pA, but shows exact reason to pB
    const vwA = tauschVorwarnung(m, m.anfragen[0], "pA", { heuteTag: "2026-12-26" });
    const hBForA = vwA.hinweise.find((h) => !h.eigen);
    expect(hBForA.texte).toContain("an diesem Tag nicht verfügbar");
    expect(hBForA.texte.some((t) => /krank/i.test(t))).toBe(false);

    const vwB = tauschVorwarnung(m, m.anfragen[0], "pB", { heuteTag: "2026-12-26" });
    const hBForB = vwB.hinweise.find((h) => h.eigen);
    expect(hBForB.texte.some((t) => /^abwesend \(/.test(t))).toBe(true);

    // Server view for partner B strips antwort/freigaben and masks other interessenten in open swap
    const sichtB = bestandFuerRolle({ mandanten: [m] }, { rolle: "mitarbeiter", person: "pB", betrieb: 0 }).mandanten[0];
    const tPartner = sichtB.anfragen.find((x) => x.id === "t-mask");
    expect(tPartner.antwort).toBeUndefined();
    expect(tPartner.freigaben).toBeUndefined();
    expect(tPartner.interessenten).toEqual([]);

    const tOpen = sichtB.anfragen.find((x) => x.id === "t-open");
    expect(tOpen.interessenten).toEqual(["verborgen-0"]);
  });

  it("flags rest-time violation during shift exchange across 2026->2027 and spring DST, but not fall-back DST", () => {
    const pA = person("pA");
    const pB = person("pB");

    // Year boundary: pA works S (14:00-22:00) on 2026-12-31, swaps into F (06:00-14:00) on 2027-01-01 -> 8h rest < 11h
    const mNye = basisMandant({
      personen: [pA, pB],
      abweichungen: {
        "pA|2026-12-31": "S",
        "pB|2027-01-01": "F",
      },
    });
    const kNye = tauschKonflikte(
      mNye,
      { id: "t-nye-r", typ: "tausch", personId: "pA", partnerId: "pB", von: "2027-01-01" },
      { heuteTag: "2026-12-26" },
    );
    expect(kNye.hinweise.some((h) => h.personId === "pA" && /Ruhezeit/i.test(h.texte.join(" ")))).toBe(true);

    // Spring-forward DST 2026-03-28 -> 2026-03-29: S21 (13:00-21:00) -> F08 (08:00-16:00) = 10h real rest < 11h!
    const mSpring = basisMandant({
      personen: [pA, pB],
      abweichungen: {
        "pA|2026-03-28": "S21",
        "pB|2026-03-29": "F08",
      },
    });
    const kSpring = tauschKonflikte(
      mSpring,
      { id: "t-spring", typ: "tausch", personId: "pA", partnerId: "pB", von: "2026-03-29" },
      { heuteTag: "2026-03-20" },
    );
    expect(kSpring.hinweise.some((h) => h.personId === "pA" && /Ruhezeit/i.test(h.texte.join(" ")))).toBe(true);

    // Fall-back DST 2026-10-24 -> 2026-10-25: S21 (13:00-21:00) -> F0730 (07:30-15:30) = 11.5h real rest >= 11h!
    const mFall = basisMandant({
      personen: [pA, pB],
      abweichungen: {
        "pA|2026-10-24": "S21",
        "pB|2026-10-25": "F0730",
      },
    });
    const kFall = tauschKonflikte(
      mFall,
      { id: "t-fall", typ: "tausch", personId: "pA", partnerId: "pB", von: "2026-10-25" },
      { heuteTag: "2026-10-20" },
    );
    expect(kFall.hinweise.some((h) => h.personId === "pA" && /Ruhezeit/i.test(h.texte.join(" ")))).toBe(false);
  });

  it("denies SV cross-unit shift swap execution while allowing OL/PL approval", () => {
    const pA = person("pA", { bereich: "e1", zugehoerigkeit: [{ ab: "2020-01-01", einheitId: "e1" }] });
    const pB = person("pB", { bereich: "e2", zugehoerigkeit: [{ ab: "2020-01-01", einheitId: "e2" }] });
    const pSV = person("pSV", { rolle: "subplaner", bereich: "e1", zugehoerigkeit: [{ ab: "2020-01-01", einheitId: "e1" }] });
    const pOL = person("pOL", { rolle: "planer", bereich: "ALLE", zugehoerigkeit: [{ ab: "2020-01-01", einheitId: "e1" }] });
    const req = {
      id: "t-cross",
      typ: "tausch",
      personId: "pA",
      partnerId: "pB",
      partnerAntwort: "zugestimmt",
      von: "2026-12-31",
      bis: "2026-12-31",
      status: "offen",
      interessenten: [],
      erstellt: "2026-12-26T10:00:00Z",
    };
    const altM = basisMandant({
      personen: [pA, pB, pSV, pOL],
      abweichungen: { "pA|2026-12-31": "F", "pB|2026-12-31": "S" },
      anfragen: [req],
    });
    const neuM = {
      ...altM,
      anfragen: [{ ...req, status: "genehmigt" }],
      abweichungen: { "pA|2026-12-31": "S", "pB|2026-12-31": "F" },
    };

    // SV in e1 cannot execute swap touching pB in e2
    const svRes = einheitZusammen(altM, neuM, { rolle: "subplaner", person: "pSV" });
    expect(svRes.ok).toBe(false);

    // OL/PL can execute cross-unit swap
    const olRes = zusammenfuehren({ mandanten: [altM] }, { mandanten: [neuM] }, { rolle: "planer", person: "pOL", betrieb: 0 });
    expect(olRes.verweigert).toBeFalsy();
    expect(olRes.mandanten[0].abweichungen["pA|2026-12-31"]).toBe("S");
    expect(olRes.mandanten[0].abweichungen["pB|2026-12-31"]).toBe("F");
  });
});

/* ==========================================================================
   2. VACATION (URLAUB) & ABSENCES SPANNING 2026-12-28 -> 2027-01-05
   ========================================================================== */
describe("PROD-16.2: Vacation spanning 2026-12-28 -> 2027-01-05, proration, half-day & rollback", () => {
  const azvMoFr = { ab: "2020-01-01", tage: [0, 1, 2, 3, 4] };
  const mitFristen = (extra = {}) => basisMandant({
    personen: [
      person("pU", {
        imSchichtdienst: false,
        arbeitszeitverteilung: [azvMoFr],
        urlaubsanspruch: 30,
        urlaubsuebertrag: 0,
      }),
    ],
    einstellungen: {
      ruhezeit: 11,
      maxFolge: 6,
      sollWochenstunden: 40,
      urlaubsanspruch: 30,
      urlaubsfristen: {
        ab: 2026,
        altbestandJahr: 2026,
        halbeTage: { grundlage: "BV Urlaub § 4" },
      },
      branchenmodule: {},
    },
    urlaubskonten: {
      pU: {
        ereignisse: [
          {
            id: "uk-auf-2026",
            typ: "aufteilung",
            jahr: 2026,
            tage: { mindest: 20, tarif: 10 },
            am: "2026-01-02T09:00:00Z",
            von: { personId: "pL", name: "Leitung", rolle: "leitung" },
          },
          {
            id: "uk-auf-2027",
            typ: "aufteilung",
            jahr: 2027,
            tage: { mindest: 20, tarif: 10 },
            am: "2027-01-02T09:00:00Z",
            von: { personId: "pL", name: "Leitung", rolle: "leitung" },
          },
        ],
      },
    },
    ...extra,
  });

  it("splits 2026-12-28 -> 2027-01-05 across years (4 days in 2026, 2 days in 2027 skipping Neujahr & weekend) and carries over remaining days", () => {
    const m = mitFristen({
      abwesenheiten: [{ id: "u-nye", personId: "pU", art: "urlaub", von: "2026-12-28", bis: "2027-01-05" }],
    });
    const pU = m.personen[0];

    const k2026 = urlaubskonto(m, pU, 2026);
    expect(k2026.genommen).toBe(4); // Mon 28, Tue 29, Wed 30, Thu 31
    expect(k2026.rest).toBe(26);

    const k2027 = urlaubskonto(m, pU, 2027);
    expect(k2027.uebertrag).toBe(26);
    expect(k2027.genommen).toBe(2); // skips Fri 2027-01-01 Neujahr, Sat 02, Sun 03; counts Mon 04, Tue 05
    expect(k2027.rest).toBe(54); // 26 carryover + 30 entitlement - 2 taken

    // FIFO consumption: 2027 Jan days deduct from 2026 gesetzlicher Mindesturlaub first
    const fr = urlaubsfristen(m, pU, "2027-01-10", 2027);
    const p2026Mindest = fr.posten.find((x) => x.jahr === 2026 && x.art === "mindest");
    expect(p2026Mindest.verbraucht).toBe(6); // 4 in Dec 2026 + 2 in Jan 2027
    expect(p2026Mindest.rest).toBe(14);
  });

  it("prorates statutory vacation accurately on mid-year entry/exit across 2026->2027 (§ 5 BUrlG)", () => {
    const b2026 = urlaubsBerechnung({
      jahr: 2026,
      eintritt: "2026-10-01",
      austritt: null,
      arbeitstage: 5,
      referenz: 30,
    });
    expect(b2026.voll).toBe(false);
    expect(b2026.monate).toBe(3); // Oct, Nov, Dec 2026
    expect(b2026.mindest).toBe(5); // 20 * 3/12 = 5

    const b2027 = urlaubsBerechnung({
      jahr: 2027,
      eintritt: "2026-10-01",
      austritt: null,
      arbeitstage: 5,
      referenz: 30,
    });
    expect(b2027.voll).toBe(true); // 6-month waiting period ends 2027-03-31 -> full 2027 entitlement
    expect(b2027.mindest).toBe(20);
    expect(b2027.gesamt).toBe(30);
  });

  it("books and rolls back (storno) a half-day vacation from Mehrurlaub and blocks on full-vacation or frozen month", () => {
    const m = mitFristen({
      abwesenheiten: [{ id: "u-nye", personId: "pU", art: "urlaub", von: "2026-12-28", bis: "2026-12-29" }],
    });
    const wer = { personId: "pL", name: "Leitung", rolle: "leitung" };
    const darf = () => true;
    const umg = {
      jetzt: new Date("2026-12-26T12:00:00Z"),
      heute: "2026-12-26",
      fristen: urlaubsfristen,
      arbeitstag: halbtagLage,
    };

    // Half-day on 2026-12-28 (already full vacation) -> rejected 422
    const rKollision = urlaubskontoAktion(m, { aktion: "ereignis", personId: "pU", ereignis: { typ: "halbtag", datum: "2026-12-28" } }, wer, darf, umg);
    expect("status" in rKollision && rKollision.status).toBe(422);

    // Half-day on 2026-12-30 (workday, Mehrurlaub available) -> accepted
    const rOk = urlaubskontoAktion(m, { aktion: "ereignis", personId: "pU", ereignis: { typ: "halbtag", datum: "2026-12-30" } }, wer, darf, umg);
    expect("mandant" in rOk).toBe(true);
    if (!("mandant" in rOk)) return;
    const kMitHalb = urlaubskonto(rOk.mandant, rOk.mandant.personen[0], 2026);
    expect(kMitHalb.genommen).toBe(2.5);
    expect(kMitHalb.rest).toBe(27.5);

    // Storno rolls back the half-day cleanly
    const evId = rOk.ereignisse[0].id;
    const rStorno = urlaubskontoAktion(
      rOk.mandant,
      { aktion: "ereignis", personId: "pU", ereignis: { typ: "storno", bezug: evId, grund: "Dienst doch ganz gearbeitet" } },
      wer,
      darf,
      umg,
    );
    expect("mandant" in rStorno).toBe(true);
    if (!("mandant" in rStorno)) return;
    const kNachStorno = urlaubskonto(rStorno.mandant, rStorno.mandant.personen[0], 2026);
    expect(kNachStorno.genommen).toBe(2);
    expect(kNachStorno.rest).toBe(28);

    // Frozen month blocks half-day booking with 409
    const mFrozen = { ...m, monatsabschluss: { "2026-12": { abgeschlossen: true } } };
    const rFrozen = urlaubskontoAktion(mFrozen, { aktion: "ereignis", personId: "pU", ereignis: { typ: "halbtag", datum: "2026-12-30" } }, wer, darf, umg);
    expect("status" in rFrozen && rFrozen.status).toBe(409);
  });

  it("cancels or lifts a single day (2026-12-31) from a year-spanning vacation and restores remaining days", () => {
    const m = mitFristen({
      abwesenheiten: [{ id: "u-nye", personId: "pU", art: "urlaub", von: "2026-12-28", bis: "2027-01-05" }],
    });
    const mLifted = { ...m, abwesenheiten: abwesenheitTagAufheben(m, "pU", "2026-12-31").abwesenheiten };
    expect(mLifted.abwesenheiten).toHaveLength(2);
    expect(mLifted.abwesenheiten.map((a) => [a.von, a.bis])).toEqual([
      ["2026-12-28", "2026-12-30"],
      ["2027-01-01", "2027-01-05"],
    ]);
    expect(urlaubskonto(mLifted, mLifted.personen[0], 2026).genommen).toBe(3);
    expect(urlaubskonto(mLifted, mLifted.personen[0], 2027).genommen).toBe(2);
    expect(urlaubskonto(mLifted, mLifted.personen[0], 2027).rest).toBe(55);
  });
});

/* ==========================================================================
   3. SPLIT-SHIFT (GETEILTER DIENST) & ON-CALL (RUFBEREITSCHAFT / BEREITSCHAFT)
   ========================================================================== */
describe("PROD-16.3: Split-shift (2 stamp pairs, freeze, DST rest time) & On-call (call-out + rest time)", () => {
  const splitDa = {
    id: "GD",
    name: "Geteilt",
    kurz: "GD",
    start: "07:00",
    ende: "11:00",
    pause: 0,
    form: "regel",
    zweiterAbschnitt: { start: "17:00", ende: "21:00" },
  };
  const splitMandant = (extra = {}) => basisMandant({
    personen: [person("pG")],
    dienstarten: [
      splitDa,
      { id: "F08", name: "Frueh08", kurz: "F8", start: "08:00", ende: "16:00", pause: 30, form: "regel" },
      { id: "F0730", name: "Frueh0730", kurz: "F7", start: "07:30", ende: "15:30", pause: 30, form: "regel" },
    ],
    einstellungen: {
      ruhezeit: 11,
      maxFolge: 6,
      sollWochenstunden: 40,
      branchenmodule: { geteilterdienst: { an: true } },
    },
    ...extra,
  });

  it("handles 2 split-shift stamp pairs, blocks 2nd pair if 1st spans gap, flags missing 2nd pair, and freezes both pairs", () => {
    const m = splitMandant({
      abweichungen: { "pG|2026-12-31": "GD" },
    });
    const pG = m.personen[0];

    // 1st pair 07:00-11:00 completed -> 2nd pair start allowed
    const alt1 = { start: "07:00", ende: "11:00", markierungen: [] };
    expect(zweitesPaar(m, pG, "2026-12-31", alt1, "start")).toBe("start");

    // Missing 2nd pair detected before freeze (GD-B2)
    const fehltPruefer = zweitesPaarFehltPruefer(m);
    expect(fehltPruefer("pG|2026-12-31", alt1)).toBe(true);

    // 2nd pair 17:00-21:00 -> erfassungZweiterAbschnitt keeps confirmed & stores zweiterAbschnitt
    const erf1 = { start: "07:00", ende: "11:00", bestaetigt: true, pause: 0 };
    const erf2 = erfassungZweiterAbschnitt(erf1, alt1, { start: "17:00", ende: "21:00", markierungen: [] });
    expect(erf2.bestaetigt).toBe(true);
    expect(erf2.zweiterAbschnitt).toEqual({ start: "17:00", ende: "21:00" });

    // istJeAbschnitt sums both pairs (4h + 4h = 8h), gap excluded
    const ist = istJeAbschnitt(splitDa, [{ start: "07:00", ende: "11:00" }, { start: "17:00", ende: "21:00" }]);
    expect(ist.abschnitte.map((x) => x.istH)).toEqual([4, 4]);
    expect(ist.fehlt).toEqual([]);
    expect(ist.durchgehend).toBe(false);

    // Single pair spanning gap -> paarUeberLuecke flags it & blocks 2nd pair
    expect(paarUeberLuecke(m, pG, "2026-12-31", "07:00", "20:00")).toBeTruthy();
    expect(zweitesPaar(m, pG, "2026-12-31", { start: "07:00", ende: "20:00", markierungen: [] }, "start")).toBeNull();

    // Month freeze for 2026-12 preserves both sections' hours (8h)
    const mMitErf = { ...m, erfassung: { "pG|2026-12-31": erf2 } };
    const frozen = istEinfrieren(mMitErf, "2026-12");
    const tagFreeze = frozen["pG|2026-12-31"];
    expect(tagFreeze.std).toBe(8);
  });

  it("computes split-shift rest time accurately across spring-forward DST, fall-back DST, and 2026->2027 (regression)", () => {
    const m = splitMandant({
      abweichungen: {
        // Spring-forward 2026-03-28 -> 2026-03-29: GD ends 21:00, F08 starts 08:00 -> 10h real rest (< 11h!)
        "pG|2026-03-28": "GD",
        "pG|2026-03-29": "F08",
        // Fall-back 2026-10-24 -> 2026-10-25: GD ends 21:00, F0730 starts 07:30 -> 11.5h real rest (>= 11h!)
        "pG|2026-10-24": "GD",
        "pG|2026-10-25": "F0730",
        // Spring-forward 2027-03-27 -> 2027-03-28: GD ends 21:00, F08 starts 08:00 -> 10h real rest (< 11h!)
        "pG|2027-03-27": "GD",
        "pG|2027-03-28": "F08",
        // Year boundary 2026-12-31 -> 2027-01-01: GD ends 21:00, F0730 starts 07:30 -> 10.5h real rest (< 11h!)
        "pG|2026-12-31": "GD",
        "pG|2027-01-01": "F0730",
      },
    });
    const pG = m.personen[0];
    const dienstAm = (p, d) => m.abweichungen[`${p.id}|${d}`] || null;
    const opt = { person: pG, dienstAm, auswerten: pruefeRegel };

    const bSpring26 = geteilterdienstBefunde(m, splitDa, "2026-03-28", opt);
    expect(bSpring26.some((b) => b.regelId === "GETEILT-RUHE-01" && b.text.includes("10,0 h"))).toBe(true);

    const bFall26 = geteilterdienstBefunde(m, splitDa, "2026-10-24", opt);
    expect(bFall26.some((b) => b.regelId === "GETEILT-RUHE-01")).toBe(false);

    const bSpring27 = geteilterdienstBefunde(m, splitDa, "2027-03-27", opt);
    expect(bSpring27.some((b) => b.regelId === "GETEILT-RUHE-01" && b.text.includes("10,0 h"))).toBe(true);

    const bNye = geteilterdienstBefunde(m, splitDa, "2026-12-31", opt);
    expect(bNye.some((b) => b.regelId === "GETEILT-RUHE-01" && b.text.includes("10,5 h"))).toBe(true);
  });

  it("evaluates on-call (Rufbereitschaft / Bereitschaftsdienst) call-outs, DST/NYE splits, and rest-time triggers including exact-start overlap", () => {
    const stufeRuf = { id: "ruf1", name: "Rufbereitschaft", art: "rufbereitschaft", faktor: 0.125, quelle: "TVoeD" };
    const stufeBd = { id: "bd1", name: "Bereitschaft I", art: "bereitschaft", faktor: 0.6, quelle: "TVoeD" };

    // Overlapping call-outs deduplicated by union
    const rufEintrag = {
      stufe: "ruf1",
      beginn: "20:00",
      ende: "08:00",
      inanspruchnahmen: [
        { von: "23:30", bis: "01:00" },
        { von: "00:30", bis: "01:30" }, // overlaps -> union is 23:30-01:30 = 120 min
      ],
    };
    const anrRuf = bereitschaftAnrechnung(rufEintrag, stufeRuf);
    expect(anrRuf.arbeitszeitMinuten).toBe(120);
    expect(anrRuf.dauerMinuten).toBe(720);

    const anrBd = bereitschaftAnrechnung({ stufe: "bd1", beginn: "22:00", ende: "06:00", inanspruchnahmen: [] }, stufeBd);
    expect(anrBd.arbeitszeitMinuten).toBe(480);

    // Day split across 2026-12-31 -> 2027-01-01 and DST transitions
    const tageNye = bereitschaftTagesMinuten("2026-12-31", rufEintrag, stufeRuf, "arbeitszeit");
    expect(tageNye.get("2026-12-31")).toBe(30);
    expect(tageNye.get("2027-01-01")).toBe(90);

    const bdOvernight = { stufe: "bd1", beginn: "22:00", ende: "06:00", inanspruchnahmen: [] };
    const tageSpring = bereitschaftTagesMinuten("2026-03-28", bdOvernight, stufeBd, "arbeitszeit");
    expect(tageSpring.get("2026-03-28") + tageSpring.get("2026-03-29")).toBe(420); // -60 min spring-forward
    const tageFall = bereitschaftTagesMinuten("2026-10-24", bdOvernight, stufeBd, "arbeitszeit");
    expect(tageFall.get("2026-10-24") + tageFall.get("2026-10-25")).toBe(540); // +60 min fall-back

    // Rest-time trigger after call-out across NYE, spring DST, fall DST, and exact-boundary overlap (s === beginn)
    const mBd = basisMandant({
      personen: [person("pB")],
      einstellungen: {
        ruhezeit: 11,
        branchenmodule: {
          bereitschaftsdienst: { an: true, parameter: { ruhezeitNachEinsatzStunden: 11 } },
        },
      },
      bereitschaftStufen: [stufeRuf, stufeBd],
      bereitschaft: {
        "pB|2026-12-31": rufEintrag, // call-out ends 2027-01-01 01:30
        "pB|2026-03-28": { stufe: "ruf1", beginn: "18:00", ende: "06:00", inanspruchnahmen: [{ von: "20:00", bis: "21:00" }] },
        "pB|2026-10-24": { stufe: "ruf1", beginn: "18:00", ende: "06:00", inanspruchnahmen: [{ von: "20:00", bis: "21:00" }] },
        "pB|2026-11-10": { stufe: "ruf1", beginn: "06:00", ende: "18:00", inanspruchnahmen: [{ von: "08:00", bis: "09:30" }] },
      },
    });

    // NYE call-out ending 01:30 -> shift at 08:00 on 2027-01-01 (6.5h < 11h)
    const rNye = bereitschaftRuheBefunde(mBd, {
      personId: "pB",
      von: "2027-01-01",
      bis: "2027-01-01",
      dienstStart: (t) => (t === "2027-01-01" ? "08:00" : null),
    });
    expect(rNye).toHaveLength(1);
    expect(rNye[0].tag).toBe("2027-01-01");

    // Spring-forward DST: 21:00 -> 08:00 = 10h real rest < 11h -> violation
    const rSpring = bereitschaftRuheBefunde(mBd, {
      personId: "pB",
      von: "2026-03-29",
      bis: "2026-03-29",
      dienstStart: (t) => (t === "2026-03-29" ? "08:00" : null),
    });
    expect(rSpring).toHaveLength(1);

    // Fall-back DST: 21:00 -> 07:30 = 11.5h real rest >= 11h -> no violation
    const rFall = bereitschaftRuheBefunde(mBd, {
      personId: "pB",
      von: "2026-10-25",
      bis: "2026-10-25",
      dienstStart: (t) => (t === "2026-10-25" ? "07:30" : null),
    });
    expect(rFall).toHaveLength(0);

    // Exact-start overlap regression (s === beginn: shift starts 08:00 during call-out 08:00-09:30)
    const rExact = bereitschaftRuheBefunde(mBd, {
      personId: "pB",
      von: "2026-11-10",
      bis: "2026-11-10",
      dienstStart: (t) => (t === "2026-11-10" ? "08:00" : null),
    });
    expect(rExact).toHaveLength(1);
    expect(rExact[0].text).toMatch(/während einer Inanspruchnahme/);
  });
});

/* ==========================================================================
   4. SICHERHEIT WACHBUCH + § 34a & KLINIK/PFLEGE QUALIFICATION EXPIRY ON NYE
   ========================================================================== */
describe("PROD-16.4: Sicherheit Wachbuch, § 34a & Klinik/Pflege qualification expiry on NYE (2026-12-31 vs 2027-01-01)", () => {
  it("enforces Wachbuch append-only, 7-day nachtrag across 2026->2027, day-8 leitung-only, and kontrollgangLuecken across NYE & DST", () => {
    const pW = person("pW", { rolle: "mitarbeiter" });
    const pL = person("pL", { rolle: "leitung" });
    const m = basisMandant({
      branche: "sicherheit",
      personen: [pW, pL],
      einstellungen: {
        branchenmodule: {
          wachbuch: {
            an: true,
            mitbestimmung: { grundlage: "BV Wachbuch 1/2026", bestaetigtAm: "2026-11-01T08:00:00.000Z", bestaetigtVon: "pL" },
          },
          posten: { an: true },
        },
      },
      objekte: [{ id: "obj1", name: "Tor Nord", einheitId: "e1", posten: [{ id: "po1", name: "Pforte", einheitId: "e1" }] }],
      postenPlan: { "pW|2026-12-31": "po1" },
      wachbuch: {},
    });

    // Guard logs entry for 2026-12-31 on 2027-01-01 (yesterday across year boundary)
    const r1 = wachbuchAnhaengen(
      m,
      { personId: "pW", rolle: "mitarbeiter" },
      { datum: "2026-12-31", uhrzeit: "23:15", objektId: "obj1", art: "vorkommnis", text: "Tor kontrolliert" },
      { jetzt: "2027-01-01T00:05:00Z", id: "wb-nye001", heute: "2027-01-01" },
    );
    expect("mandant" in r1).toBe(true);
    if (!("mandant" in r1)) return;
    const m1 = r1.mandant;

    // Append-only: modifying saved entry is rejected by wachbuchZusammen
    const tampered = { ...m1, wachbuch: { ...m1.wachbuch, [r1.schluessel]: { ...r1.eintrag, text: "Geaendert" } } };
    const rTamper = wachbuchZusammen(m1, tampered, {
      person: "pL",
      jetzt: "2027-01-02T10:00:00Z",
      darfEintragen: () => true,
      heute: "2027-01-02",
      rolle: "leitung",
    });
    expect(rTamper.grund).toMatch(/nicht geändert oder entfernt/);

    // Nachtrag within 7-day window (2027-01-07 for 2026-12-31) allowed for guard without begruendung
    const rNachtrag7 = wachbuchAnhaengen(
      m1,
      { personId: "pW", rolle: "mitarbeiter" },
      { datum: "2026-12-31", uhrzeit: "23:20", objektId: "obj1", art: "hinweis", text: "Nachtrag innerhalb Frist", nachtragZu: r1.eintrag.id },
      { jetzt: "2027-01-07T10:00:00Z", id: "wb-nye002", heute: "2027-01-07" },
    );
    expect("mandant" in rNachtrag7).toBe(true);

    // Day 8 (2027-01-08 for 2026-12-31): guard rejected, leitung without begruendung rejected, leitung with >=20 char begruendung allowed (no posten needed)
    const rGuard8 = wachbuchAnhaengen(
      m1,
      { personId: "pW", rolle: "mitarbeiter" },
      { datum: "2026-12-31", uhrzeit: "23:25", objektId: "obj1", art: "hinweis", text: "Spaet", nachtragZu: r1.eintrag.id, begruendung: "Ausfuehrliche Begruendung fuer Tag acht" },
      { jetzt: "2027-01-08T10:00:00Z", id: "wb-nye003", heute: "2027-01-08" },
    );
    expect("code" in rGuard8 && rGuard8.code).toBe(WB.TAG);

    const rLeitung8Short = wachbuchAnhaengen(
      m1,
      { personId: "pL", rolle: "leitung" },
      { datum: "2026-12-31", uhrzeit: "23:25", objektId: "obj1", art: "hinweis", text: "Spaet", nachtragZu: r1.eintrag.id, begruendung: "zu kurz" },
      { jetzt: "2027-01-08T10:00:00Z", id: "wb-nye004", heute: "2027-01-08" },
    );
    expect("code" in rLeitung8Short && rLeitung8Short.code).toBe(WB.TAG);

    const rLeitung8Ok = wachbuchAnhaengen(
      m1,
      { personId: "pL", rolle: "leitung" },
      { datum: "2026-12-31", uhrzeit: "23:25", objektId: "obj1", art: "hinweis", text: "Dokumentierte Korrektur", nachtragZu: r1.eintrag.id, begruendung: "Nachtrag nach Auswertung des Schichtprotokolls." },
      { jetzt: "2027-01-08T10:00:00Z", id: "wb-nye005", heute: "2027-01-08" },
    );
    expect("mandant" in rLeitung8Ok).toBe(true);

    // kontrollgangLuecken across NYE overnight (2026-12-31 22:00 -> 2027-01-01 06:00) and spring DST (2026-03-28 -> 2026-03-29)
    const wbNye = {
      "k1|2026-12-31": { id: "k1", datum: "2026-12-31", uhrzeit: "23:00", objektId: "obj1", art: "kontrollgang" },
      "k2|2027-01-01": { id: "k2", datum: "2027-01-01", uhrzeit: "01:30", objektId: "obj1", art: "kontrollgang" },
    };
    const lNye = kontrollgangLuecken(wbNye, { objektId: "obj1", datum: "2026-12-31", intervallMinuten: 120, von: "22:00", bis: "02:00" });
    expect(lNye).toEqual([{ von: "23:00", bis: "01:30", minuten: 150 }]);

    // Spring-forward DST: 01:30 -> 03:15 is 45 real minutes (NOT 105!)
    const wbSpring = {
      "ks1|2026-03-29": { id: "ks1", datum: "2026-03-29", uhrzeit: "01:30", objektId: "obj1", art: "kontrollgang" },
      "ks2|2026-03-29": { id: "ks2", datum: "2026-03-29", uhrzeit: "03:15", objektId: "obj1", art: "kontrollgang" },
    };
    expect(kontrollgangLuecken(wbSpring, { objektId: "obj1", datum: "2026-03-29", intervallMinuten: 60, von: "01:00", bis: "03:30" })).toEqual([]);
  });

  it("enforces § 34a expiry warning and New Year's Eve validity (2026-12-31 valid, 2027-01-01 expired)", () => {
    const mBase = s34aEinrichten(basisMandant({ branche: "sicherheit" }), { seit: "2026-01-01", von: "pL" });
    const qZuv = mBase.qualifikationen.find((q) => q.s34a === "zuverlaessigkeit");
    const qSach = mBase.qualifikationen.find((q) => q.s34a === "sachkunde");
    // Give Zuverlaessigkeit a finite validity expiring on NYE 2026-12-31
    const m = {
      ...mBase,
      qualifikationen: mBase.qualifikationen.map((q) => (q.id === qZuv.id ? { ...q, gueltigMonate: 12, nurStatus: false } : q)),
      personen: [
        person("pSec", {
          qualifikationen: [qZuv.id, qSach.id],
          qualNachweise: [
            { qualId: qZuv.id, ablauf: "2026-12-31", vorhanden: true },
            { qualId: qSach.id, vorhanden: true },
          ],
        }),
      ],
    };
    const pSec = m.personen[0];
    const daObjekt = { id: "W", name: "Objektschutz", start: "06:00", ende: "14:00", pause: 30, form: "regel", s34a: "sachkunde" };

    // On 2026-12-31: valid (laeuft_ab, tage = 0), s34aFehlt = null
    const st31 = nachweisStand(m, pSec, qZuv.id, "2026-12-31");
    expect(st31.stand).toBe("laeuft_ab");
    expect(st31.tage).toBe(0);
    expect(qualGueltig(m, pSec, qZuv.id, "2026-12-31")).toBe(true);
    expect(s34aFehlt(m, pSec, daObjekt, (qid) => qualGueltig(m, pSec, qid, "2026-12-31"))).toBeNull();

    // Reminder warning works before/on expiry
    const rem = nachweisErinnerung(m, "pSec", qZuv.id, { jetzt: Date.parse("2026-12-26T10:00:00Z") });
    expect(rem.ok).toBe(true);

    // On 2027-01-01: EXPIRED (abgelaufen, tage = -1), s34aFehlt blocks assignment
    const st01 = nachweisStand(m, pSec, qZuv.id, "2027-01-01");
    expect(st01.stand).toBe("abgelaufen");
    expect(st01.tage).toBe(-1);
    expect(qualGueltig(m, pSec, qZuv.id, "2027-01-01")).toBe(false);
    const fehlt01 = s34aFehlt(m, pSec, daObjekt, (qid) => qualGueltig(m, pSec, qid, "2027-01-01"));
    expect(fehlt01).not.toBeNull();
    expect(fehlt01.fehlt.some((x) => /Zuverlässigkeit/.test(x))).toBe(true);
  });

  it("enforces Klinik/Pflege qualification expiry on New Year's Eve (2026-12-31 valid, 2027-01-01 expired)", () => {
    const qFk = {
      id: "q-pfk",
      name: "Pflegefachkraft",
      fachkraft: true,
      gueltigMonate: 12,
      harteSperre: true,
      ebene: "bund",
      grundlage: "PflBG",
    };
    const pNurse = person("pNurse", {
      qualifikationen: ["q-pfk"],
      qualNachweise: [{ qualId: "q-pfk", ablauf: "2026-12-31" }],
    });
    const daF = { id: "F", name: "Frueh", kurz: "F", start: "06:00", ende: "14:00", pause: 30, form: "regel" };
    const m = basisMandant({
      branche: "klinik",
      qualifikationen: [qFk],
      pflegeNiveaus: [{ id: "niv-fk", name: "Fachkraft", gruppe: "fachkraft", versorgung: "vollstationaer", qualifikationen: ["q-pfk"] }],
      personen: [pNurse],
      dienstarten: [daF],
      einstellungen: {
        ruhezeit: 11,
        maxFolge: 6,
        branchenmodule: {
          pflegequal: { an: true, parameter: { mindestFachkraefte: 1, mindestPflegekraefte: 1 } },
        },
      },
    });

    // 2026-12-31: VALID
    expect(qualGueltig(m, pNurse, "q-pfk", "2026-12-31")).toBe(true);
    const v31 = pflegeVerteilung(m, [pNurse], { qualGueltig, heute: "2026-12-31" });
    expect(v31.fachkraefte).toBe(1);
    expect(v31.ohneNiveau).toBe(0);
    const pb31 = pflegequalBefunde(m, daF, "2026-12-31", pNurse, [pNurse], { auswerten: pruefeRegel, qualGueltig, heute: "2026-12-31" });
    expect(pb31).toEqual([]);
    const eb31 = einteilungsBefunde(m, pNurse, daF, "2026-12-31", {
      dienstAm: () => null,
      alleinOhnePartner: () => false,
      heute: "2026-12-31",
    });
    expect(eb31.some((b) => b.regel === "qualifikationGesetzlich")).toBe(false);

    // 2027-01-01: EXPIRED
    expect(qualGueltig(m, pNurse, "q-pfk", "2027-01-01")).toBe(false);
    const v01 = pflegeVerteilung(m, [pNurse], { qualGueltig, heute: "2027-01-01" });
    expect(v01.fachkraefte).toBe(0);
    expect(v01.ohneNiveau).toBe(1);
    const pb01 = pflegequalBefunde(m, daF, "2027-01-01", pNurse, [pNurse], { auswerten: pruefeRegel, qualGueltig, heute: "2027-01-01" });
    expect(pb01.length).toBeGreaterThan(0);
    expect(pb01.some((b) => /0 von 1 Fachkräften/.test(b.text))).toBe(true);
    const eb01 = einteilungsBefunde(m, pNurse, daF, "2027-01-01", {
      dienstAm: () => null,
      alleinOhnePartner: () => false,
      heute: "2027-01-01",
    });
    expect(eb01.some((b) => b.regel === "qualifikationGesetzlich")).toBe(true);
  });
});
