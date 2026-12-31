/* ==========================================================================
   W18B-REQ042-RSS-HEADROOM — Paritäts-, Randfall- & Äquivalenztests (A1–A4)

   Prüft 100 % bit-exakte Äquivalenz der vier Option-A-Optimierungshebel:
   - A1: begrenzter ZYKLUS_SOLL_CACHE (max 4096, FIFO-Eviction) in sollMonat()
         inkl. vollständiger Cache-Key-Isolation (land, ym, versatz, teilzeit,
         feiertagsregel, wochenstunden, in-place mutiertes zyklus.tage),
         Delimiter-Kollisionsschutz, invalidem anker, len > 512, at === 0.
   - A2: lokaler gueltigesDatum-Cache in bestandWechselTage() (Duplikate,
         ungültige Kalenderdaten, Schaltjahr, Randdaten, Nicht-Strings).
   - A3: tagNr() Cache-Miss setzt lastTagNrS/V ohne Nicht-Strings/Invalid-Dates
         zu cachen; synchrones arbeitVorher-Overlay in nachpruefen() inkl.
         Wiederherstellung bei Ausnahme und Nicht-ISO-Tag (hatNr === false).
   - A4: c.ptag ohne Wrapper-Objekt für reine plan/extern-Tage (sm === false),
         vollständige Wrapper für entwurf/abw/abweichung/posten/sm === true;
         ersatzruheBefunde-Parität und ptag-Freigabe nur bei eigenem Aufruf
         ohne vorbestehenden ptag-Eintrag.
   - Goldene SHA-256-Hashes aus W18A (p0a@500 & p0a@5000) & harte Schutzgrenzen.
   ========================================================================== */
import { describe, it, expect } from "vitest";
import { createHash } from "node:crypto";
import { sollMonat, sollTag } from "../server/lib/monatssoll.mjs";
import { addDays, dim_, pad } from "../server/lib/regelwerk.mjs";
import { simuliereDienstmodell } from "../server/lib/engine/dienstmodell-simulator.mjs";
import { DIENSTMODELL_BIBLIOTHEK } from "../server/lib/engine/dienstmodell-bibliothek.mjs";
import { tagNr, tagAus } from "../server/lib/schutzpruefung.mjs";
import { cache, personTag } from "../server/lib/engine/plan.mjs";
import { ersatzruheBefunde, sonntagsArbeit } from "../server/lib/engine/befunde.mjs";
import { nachpruefen, planerEinstieg } from "../server/lib/engine/planer.mjs";
import { neuesVorgabenBudget } from "../server/lib/vorgabenwirkung.mjs";
import { mitTagesdatum } from "../server/lib/engine/zeit.mjs";
import { MINDEST_MAX } from "../server/lib/gestalt.mjs";
import { AUSFALL_GRENZEN } from "../server/lib/intelligence/funktionen/ausfallvorschlag.mjs";
import { KANDIDATEN_MAX } from "../server/lib/engine/ersatzfakten.mjs";

const HEUTE = "2026-12-20";
const YM = "2027-02";
const sha256 = (x) => createHash("sha256").update(JSON.stringify(x)).digest("hex");

/** Referenzsumme für sollMonat direkt über sollTag (ohne Zyklus-Cache). */
function sollMonatReferenz(m, p, ym) {
  const y = Number(ym.slice(0, 4));
  const mo = Number(ym.slice(5, 7));
  const n = dim_(y, mo - 1);
  let werktage = 0;
  let sonst = 0;
  for (let i = 1; i <= n; i++) {
    const t = sollTag(m, p, `${ym}-${pad(i)}`);
    if (t.grundlage === "werktage") {
      if (t.arbeitstag && !t.feiertag) werktage++;
    } else {
      sonst += t.stunden;
    }
  }
  return Math.round((p.wochenstunden / 5 * werktage + sonst) * 100) / 100;
}

function synthetischerBetrieb(n) {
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
    zyklus: { wochen: 1, tage: ["-", "-", "-", "-", "-", "-", "-"] },
    personen,
    einheiten,
    dienstarten: [
      { id: "F", name: "Früh", start: "06:00", ende: "14:00", pause: 30, mindest: { mo_do: bedarf, fr: bedarf, sa: Math.max(1, Math.floor(bedarf * 0.7)), so: Math.max(1, Math.floor(bedarf * 0.7)) } },
      { id: "S", name: "Spät", start: "14:00", ende: "22:00", pause: 30, mindest: { mo_do: Math.max(1, Math.floor(bedarf * 0.8)), fr: Math.max(1, Math.floor(bedarf * 0.8)), sa: Math.max(1, Math.floor(bedarf * 0.5)), so: Math.max(1, Math.floor(bedarf * 0.5)) } },
      { id: "N", name: "Nacht", start: "22:00", ende: "06:00", pause: 30, mindest: { mo_do: Math.max(1, Math.floor(bedarf * 0.4)), fr: Math.max(1, Math.floor(bedarf * 0.4)), sa: Math.max(1, Math.floor(bedarf * 0.3)), so: Math.max(1, Math.floor(bedarf * 0.3)) } },
    ],
    qualifikationen: [{ id: "fk", name: "Fachkraft" }],
    abwesenheiten: [],
    abweichungen: {},
    freigaben: {},
    vorgaben: [],
    wuensche: [],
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

function basisMini({ mitPosten = false, sichtEntwuerfe = null, zyklusTage = ["F", "S", "S", "N", "-", "-", "-"] } = {}) {
  return {
    id: "w18b-mini",
    name: "Mini",
    bundesland: "NW",
    anker: "2026-01-05",
    zyklus: { wochen: 1, tage: zyklusTage },
    einheiten: [{ id: "e1", name: "E1", versatz: 0 }, { id: "e2", name: "E2", versatz: 2 }],
    dienstarten: [
      { id: "F", name: "Früh", start: "06:00", ende: "14:00", pause: 30, ...(mitPosten ? { posten: true, quelle: "S", mindest: { mo_do: 1, fr: 1, sa: 1, so: 1 } } : {}) },
      { id: "S", name: "Spät", start: "14:00", ende: "22:00", pause: 30 },
      { id: "N", name: "Nacht", start: "22:00", ende: "06:00", pause: 30 },
      { id: "R", name: "Ruf", start: "00:00", ende: "08:00", pause: 0, form: "ruf" },
    ],
    qualifikationen: [{ id: "fk", name: "Fachkraft" }],
    personen: [
      { id: "p1", vorname: "Anna", nachname: "A", bereich: "e1", zugehoerigkeit: [{ ab: "2024-01-01", einheitId: "e1" }], eintritt: "2024-01-01", wochenstunden: 38.5, imSchichtdienst: true, rolle: "mitarbeiter" },
      { id: "p2", vorname: "Bernd", nachname: "B", bereich: "e2", zugehoerigkeit: [{ ab: "2024-01-01", einheitId: "e2" }], eintritt: "2024-01-01", wochenstunden: 40, imSchichtdienst: true, rolle: "mitarbeiter" },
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

describe("W18B-A1 — ZYKLUS_SOLL_CACHE in sollMonat()", () => {
  it("isoliert Cache-Keys vollständig über Bundesland, Feiertagsregel, Teilzeit, Versatz, Wochenstunden und Mutationen", () => {
    const monate = ["2027-01", "2027-05", "2027-10", "2027-11", "2028-02"];
    const laender = ["NW", "BY", "SN", "BE", null, undefined, "", "NW|2027-05"];
    const regeln = [
      undefined,
      { diensttag: "soll-entfaellt", freierTag: "keine" },
      { diensttag: "soll-bleibt", freierTag: "keine" },
      { diensttag: "soll-entfaellt", freierTag: "minderung" },
      { diensttag: "soll-bleibt", freierTag: "minderung" },
    ];
    const teilzeiten = [
      undefined,
      { aktiv: true, modus: "wochentage", wochentage: [0, 1, 2, 3, 4] },
      { aktiv: true, modus: "wochentage", wochentage: [4, 2, 0, 2, "1"] },
      { aktiv: true, modus: "wochentage", wochentage: [] },
    ];
    const wochenstundenListe = [38.5, 37.33, 19.25, 39.99, 40];

    for (const ym of monate) {
      for (const land of laender) {
        for (const feiertagsregel of regeln) {
          for (const teilzeit of teilzeiten) {
            const w = wochenstundenListe[(ym.charCodeAt(6) + (land ? land.length : 0)) % wochenstundenListe.length];
            const m = basisMini();
            m.bundesland = land;
            m.einstellungen = feiertagsregel ? { ...m.einstellungen, feiertagsregel } : { ...m.einstellungen };
            const p = { ...m.personen[0], wochenstunden: w, ...(teilzeit ? { teilzeit } : {}) };
            const ref = sollMonatReferenz(m, p, ym);
            // Kalt & warm (Cache-Hit) identisch zur Tagesreferenz
            expect(sollMonat(m, p, ym)).toBe(ref);
            expect(sollMonat(m, p, ym)).toBe(ref);
          }
        }
      }
    }

    // In-Place-Mutation an m.zyklus.tage (gleiches Array-Objekt) darf keinen Stale-Hit liefern
    const zyklusArr = ["F", "F", "F", "F", "F", "-", "-"];
    const mMut = basisMini({ zyklusTage: zyklusArr });
    const pMut = { ...mMut.personen[0], wochenstunden: 38.5 };
    const vor = sollMonat(mMut, pMut, "2027-01");
    expect(vor).toBe(sollMonatReferenz(mMut, pMut, "2027-01"));
    zyklusArr[0] = "-";
    zyklusArr[5] = "F";
    zyklusArr[6] = "F";
    const nach = sollMonat(mMut, pMut, "2027-01");
    // Frische Array-Kopie in der Referenz, da MUSTER in arbeitstageJeWoche per WeakMap am Array-Objekt hängt
    const mMutFrisch = { ...mMut, zyklus: { ...mMut.zyklus, tage: [...zyklusArr] } };
    expect(nach).toBe(sollMonatReferenz(mMutFrisch, pMut, "2027-01"));
    expect(nach).not.toBe(vor);

    // Cross-Tenant / unterschiedliche Versätze auf zwei Mandanten mit identischer Zykluslänge
    const mA = basisMini();
    const mB = basisMini();
    mB.einheiten[0].versatz = 3;
    expect(sollMonat(mA, mA.personen[0], "2027-01")).toBe(sollMonatReferenz(mA, mA.personen[0], "2027-01"));
    expect(sollMonat(mB, mB.personen[0], "2027-01")).toBe(sollMonatReferenz(mB, mB.personen[0], "2027-01"));

    // Ungültiges land-Objekt wird ohne Caching-Fehler behandelt
    const mObjLand = basisMini();
    mObjLand.bundesland = /** @type {any} */ ({ toString: () => "NW" });
    expect(sollMonat(mObjLand, mObjLand.personen[0], "2027-01")).toBe(sollMonatReferenz(mObjLand, mObjLand.personen[0], "2027-01"));

    // Ungültiger anker, len > 512 und at === 0 umgehen Cache fehlerfrei
    const mBadAnker = basisMini();
    mBadAnker.anker = "ungueltig";
    expect(sollMonat(mBadAnker, mBadAnker.personen[0], "2027-01")).toBe(sollMonatReferenz(mBadAnker, mBadAnker.personen[0], "2027-01"));

    const mLang = basisMini({ zyklusTage: Array.from({ length: 600 }, (_, i) => (i % 7 < 5 ? "F" : "-")) });
    expect(sollMonat(mLang, mLang.personen[0], "2027-01")).toBe(sollMonatReferenz(mLang, mLang.personen[0], "2027-01"));

    const mAt0 = basisMini({ zyklusTage: ["-", "-", "-", "-", "-", "-", "-"] });
    expect(sollMonat(mAt0, mAt0.personen[0], "2027-01")).toBe(sollMonatReferenz(mAt0, mAt0.personen[0], "2027-01"));
  });

  it("bleibt über die Eviction-Grenze (> 4096 eindeutige Keys) hinweg bit-exakt", () => {
    const m = basisMini();
    const p = { ...m.personen[0] };
    // 4200 eindeutige wochenstunden -> erzwingt FIFO-Eviction jenseits von 4096
    for (let i = 1; i <= 4200; i++) {
      p.wochenstunden = 10 + i * 0.01;
      const got = sollMonat(m, p, "2027-01");
      if (i <= 5 || i === 4096 || i === 4097 || i === 4200) {
        expect(got).toBe(sollMonatReferenz(m, p, "2027-01"));
      }
    }
    // Bereits verdrängter Key (i=1) wird neu berechnet und liefert denselben exakten Wert
    p.wochenstunden = 10.01;
    expect(sollMonat(m, p, "2027-01")).toBe(sollMonatReferenz(m, p, "2027-01"));
  });
});

describe("W18B-A2 — lokaler gueltigesDatum-Cache in bestandWechselTage()", () => {
  it("behandelt Duplikate, Schaltjahre, Randdaten, ungültige Daten und Nicht-Strings deterministisch & bit-exakt", () => {
    const personen = [
      { id: "p1", vorname: "A", nachname: "1", einheit: "e1", rolle: "mitarbeiter", wochenstunden: 40, imSchichtdienst: true, eintritt: "2026-12-21", austritt: "2027-01-15", qualNachweise: [{ qualId: "fk", ablauf: "2026-12-25" }] },
      { id: "p2", vorname: "B", nachname: "2", einheit: "e1", rolle: "mitarbeiter", wochenstunden: 40, imSchichtdienst: true, eintritt: "2026-02-30", austritt: "2027-02-29", qualNachweise: [{ qualId: "fk", ablauf: "2027-13-01" }, { qualId: "fk", ablauf: /** @type {any} */ (12345) }, null] },
      { id: "p3", vorname: "C", nachname: "3", einheit: "e1", rolle: "mitarbeiter", wochenstunden: 40, imSchichtdienst: true, eintritt: "2028-02-29", austritt: null, qualNachweise: [{ qualId: "fk", ablauf: "2028-02-29" }] },
    ];
    for (let i = 4; i <= 50; i++) {
      personen.push({
        id: `p${i}`,
        vorname: `V${i}`,
        nachname: `N${i}`,
        einheit: "e1",
        rolle: "mitarbeiter",
        wochenstunden: 40,
        imSchichtdienst: true,
        eintritt: "2024-01-01",
        austritt: undefined,
        qualNachweise: [{ qualId: "fk", ablauf: "2027-06-30" }],
      });
    }
    const m = {
      ...basisMini(),
      personen,
      einheiten: [{ id: "e1", name: "E1" }],
      dienstarten: [{ id: "F", name: "Früh", start: "06:00", ende: "14:00", pause: 30, mindest: 5, mindestQual: { fk: 1 } }],
      qualifikationen: [{ id: "fk", name: "Fachkraft", nachweisPflicht: true }],
    };
    const modell = DIENSTMODELL_BIBLIOTHEK[0];
    const r1 = simuliereDienstmodell(m, modell, { horizont: "jahr", stichtag: "2026-12-21" });
    const r2 = simuliereDienstmodell(m, modell, { horizont: "jahr", stichtag: "2026-12-21" });
    expect(r1).toEqual(r2);
    // Schaltjahr-Horizont (2028-02-29 liegt im Fenster 2027-06-01..2028-06-01)
    const rSchalt = simuliereDienstmodell(m, modell, { horizont: "jahr", stichtag: "2027-06-01" });
    expect(rSchalt.modellId).toBe(modell.id);
    expect(rSchalt.tage).toBe(366);
    expect(rSchalt.besetzung.status).toBe("gemessen");
  });
});

describe("W18B-A3 — tagNr() lastTagNrS/V & synchrones nachpruefen()-Overlay", () => {
  it("setzt lastTagNrS/V auch beim Cache-Miss ohne Nicht-Strings oder ungültige Daten zu cachen", () => {
    const neuTag = "2039-07-19";
    const erwartung = tagNr(neuTag);
    expect(tagAus(erwartung)).toBe(neuTag);
    // Direkter Treffer über lastTagNrS/V liefert exakt denselben Wert
    expect(tagNr(neuTag)).toBe(erwartung);
    // Ungültige Strings werden nie als echte gregorianische Tage in lastTagNrS/NR_SPEICHER gecacht
    expect(Number.isNaN(tagNr(""))).toBe(true);
    expect(tagNr("2026-02-30")).toBe(tagNr("2026-03-02"));
    expect(tagAus(tagNr("2026-02-30"))).toBe("2026-03-02");
    expect(tagNr("2026-13-01")).toBe(tagNr("2027-01-01"));
    expect(tagNr(neuTag)).toBe(erwartung);
    // Nicht-Strings fallen fail-closed durch (nie als Cache-Hit mit lastTagNrV)
    expect(() => tagNr(/** @type {any} */ (null))).toThrow(TypeError);
    expect(() => tagNr(/** @type {any} */ (12345))).toThrow(TypeError);
    expect(() => tagNr(/** @type {any} */ ({}))).toThrow(TypeError);
    expect(tagNr(neuTag)).toBe(erwartung);
  });

  it("liefert mit wiederverwendbarem synchronem Overlay exakt konsistente Ergebnisse und stellt bei Ausnahme sauber wieder her", () => {
    const m = basisMini({ zyklusTage: ["-", "-", "-", "-", "-", "-", "-"] });
    const eigene = [
      { personId: "p1", datum: "2027-02-01", dienstId: "F" },
      { personId: "p1", datum: "2027-02-02", dienstId: "F" },
      { personId: "p1", datum: "2027-02-03", dienstId: "F" },
      { personId: "p1", datum: "2027-02-04", dienstId: "F" },
      { personId: "p1", datum: "2027-02-05", dienstId: "F" },
      { personId: "p1", datum: "2027-02-06", dienstId: "F" },
      { personId: "p1", datum: "2027-02-07", dienstId: "F" }, // 7. Tag in Folge -> verletzt maxFolge: 6
    ];
    const abw = Object.fromEntries(eigene.map((e) => [`${e.personId}|${e.datum}`, e.dienstId]));
    const stand = { ...m, abweichungen: abw };
    const np = mitTagesdatum(HEUTE, () => nachpruefen(m, stand, eigene, neuesVorgabenBudget(), { standNurAusEigenen: true }));
    expect(np.durch).toBe(false);

    // Ausnahme während vorwaerts()/nachpruefen(): finally muss Overlay & ohneAb zurücksetzen
    let zaehler = 0;
    const daThrow = {
      id: "T",
      name: "Throw",
      start: "06:00",
      ende: "14:00",
      pause: 30,
      get form() {
        zaehler++;
        if (zaehler === 8) throw new Error("boom-overlay");
        return "normal";
      },
    };
    const mErr = { ...m, dienstarten: [daThrow, ...m.dienstarten] };
    const eigeneErr = [
      { personId: "p1", datum: "2027-02-01", dienstId: "T" },
      { personId: "p1", datum: "2027-02-02", dienstId: "T" },
    ];
    const standErr = { ...mErr, abweichungen: { "p1|2027-02-01": "T", "p1|2027-02-02": "T" } };
    expect(() => mitTagesdatum(HEUTE, () => nachpruefen(mErr, standErr, eigeneErr, neuesVorgabenBudget(), { standNurAusEigenen: true }))).toThrow("boom-overlay");
    // Folgeaufruf mit normalem Stand muss exakt sauber durchlaufen
    const standOk = { ...m, abweichungen: { "p1|2027-02-01": "F", "p1|2027-02-02": "F" } };
    const npOk = mitTagesdatum(HEUTE, () => nachpruefen(m, standOk, eigene.slice(0, 2), neuesVorgabenBudget(), { standNurAusEigenen: true }));
    expect(npOk).toEqual({ durch: true, gesetz: 0, muss: 0, soll: 0, offenV: 0, verdraengte: 0 });
  });
});

describe("W18B-A4 — c.ptag ohne Wrapper für reine plan/extern-Tage & ersatzruheBefunde-Bereinigung", () => {
  it("speichert reine extern- und plan-Tage ohne Wrapper, behält Wrapper bei entwurf/abw/abweichung/posten/sm", () => {
    const m = basisMini();
    const p = m.personen[0];
    const c = cache(m);

    // 1) extern-Tag (vor eintritt 2024-01-01): kein Wrapper
    const tExt = personTag(m, p, "2023-12-31");
    expect(tExt.quelle).toBe("extern");
    expect(c.ptag.get(p).get("2023-12-31").res).toBeUndefined();
    expect(personTag(m, p, "2023-12-31")).toBe(tExt);

    // 2) reiner plan-Tag (sm === false): kein Wrapper
    const tPlan = personTag(m, p, "2026-01-05");
    expect(tPlan).toEqual({ dienstId: "F", plan: "F", abweichung: null, abwesenheit: null, quelle: "plan" });
    expect(c.ptag.get(p).get("2026-01-05").res).toBeUndefined();
    expect(personTag(m, p, "2026-01-05")).toBe(tPlan);

    // 3) Mutation zu Abweichung an demselben Tag -> Wrapper wird angelegt, Ergebnis sofort aktuell
    m.abweichungen[`${p.id}|2026-01-05`] = "S";
    const tAbw = personTag(m, p, "2026-01-05");
    expect(tAbw.quelle).toBe("abweichung");
    expect(tAbw.dienstId).toBe("S");
    expect(c.ptag.get(p).get("2026-01-05").res).toBe(tAbw);

    // 4) Entfernen der Abweichung -> wieder reiner plan-Tag ohne Wrapper
    delete m.abweichungen[`${p.id}|2026-01-05`];
    const tPlan2 = personTag(m, p, "2026-01-05");
    expect(tPlan2.quelle).toBe("plan");
    expect(tPlan2.dienstId).toBe("F");
    expect(c.ptag.get(p).get("2026-01-05").res).toBeUndefined();

    // 5) Abwesenheit (frischer Schnappschuss, da c.abs je Mandant gecacht ist) -> Wrapper vorhanden, dienstId === null
    const mUrlaub = { ...m, abwesenheiten: [{ id: "a1", personId: p.id, von: "2026-01-05", bis: "2026-01-05", art: "urlaub" }] };
    const tUrlaub = personTag(mUrlaub, p, "2026-01-05");
    expect(tUrlaub.dienstId).toBeNull();
    expect(tUrlaub.abwesenheit?.id).toBe("a1");
    expect(cache(mUrlaub).ptag.get(p).get("2026-01-05").res).toBe(tUrlaub);

    // 6) Entwurfstag -> Wrapper vorhanden
    const mEnt = basisMini({ sichtEntwuerfe: { heute: "2026-01-01" } });
    mEnt.einstellungen.planFreigabePflicht = true;
    const tEnt = personTag(mEnt, mEnt.personen[0], "2026-02-10");
    expect(tEnt.quelle).toBe("entwurf");
    expect(cache(mEnt).ptag.get(mEnt.personen[0]).get("2026-02-10").res).toBe(tEnt);

    // 7) Postenbetrieb -> überschriebener Tag behält Wrapper und liefert Posten-ID
    const mPost = basisMini({ mitPosten: true, zyklusTage: ["S", "S", "S", "S", "S", "S", "S"] });
    const tPost = personTag(mPost, mPost.personen[0], "2026-01-05");
    expect(tPost.dienstId).toBe("F");
    expect(tPost.plan).toBe("S");
    expect(cache(mPost).ptag.get(mPost.personen[0]).get("2026-01-05").res).toBe(tPost);
  });

  it("liefert für ersatzruheBefunde exakt gleiche Befunde (inkl. Ruf/Abwesenheit/Mehrländer/Langfenster) und räumt nur temporäre ptag-Einträge ab", () => {
    const m = basisMini({ zyklusTage: ["F", "F", "F", "F", "F", "F", "F"] });
    m.standorte = [{ id: "s1", bundesland: "NW" }, { id: "s2", bundesland: "BY" }];
    m.einheiten[0].standortId = "s1";
    m.einheiten[1].standortId = "s2";
    m.abwesenheiten = [{ id: "a1", personId: "p1", von: "2026-05-01", bis: "2026-05-10", art: "urlaub" }];
    m.abweichungen = { "p1|2026-05-17": "R" };

    const p1 = m.personen[0];
    const c = cache(m);
    expect(c.ptag.has(p1)).toBe(false);

    // Standardaufruf ohne arbeitet: Ergebnis exakt gleich zu explizitem sonntagsArbeit & ptag danach wieder sauber
    const gotAuto = ersatzruheBefunde(m, p1, "2026-01-01", "2026-12-31");
    expect(c.ptag.has(p1)).toBe(false);
    const gotRef = ersatzruheBefunde(m, p1, "2026-01-01", "2026-12-31", sonntagsArbeit(m, p1));
    expect(gotAuto).toEqual(gotRef);
    expect(gotAuto.length).toBeGreaterThan(0);

    // Bereits vorhandener ptag-Eintrag bleibt erhalten
    const p2 = m.personen[1];
    personTag(m, p2, "2026-01-05");
    expect(c.ptag.has(p2)).toBe(true);
    const got2 = ersatzruheBefunde(m, p2, "2026-01-01", "2026-03-31");
    expect(c.ptag.has(p2)).toBe(true);
    expect(got2).toEqual(ersatzruheBefunde(m, p2, "2026-01-01", "2026-03-31", sonntagsArbeit(m, p2)));

    // Postenbetrieb: ptag bleibt konservativ stehen
    const mPost = basisMini({ mitPosten: true, zyklusTage: ["S", "S", "S", "S", "S", "S", "S"] });
    const pp = mPost.personen[0];
    const gotPost = ersatzruheBefunde(mPost, pp, "2026-01-01", "2026-01-31");
    expect(cache(mPost).ptag.has(pp)).toBe(true);
    expect(gotPost).toEqual(ersatzruheBefunde(mPost, pp, "2026-01-01", "2026-01-31", sonntagsArbeit(mPost, pp)));

    // Langfenster (> 4000 Tage) nutzt sauber sonntagsArbeit-Fallback ohne Fehler
    const mLang = basisMini({ zyklusTage: ["F", "S", "-", "F", "S", "-", "-"] });
    const pl = mLang.personen[0];
    expect(ersatzruheBefunde(mLang, pl, "2026-01-01", addDays("2026-01-01", 4100)))
      .toEqual(ersatzruheBefunde(mLang, pl, "2026-01-01", addDays("2026-01-01", 4100), sonntagsArbeit(mLang, pl)));
  });
});

describe("W18B — Goldene SHA-256-Äquivalenz (W18A) & unveränderte Schutzgrenzen", () => {
  it("erzeugt identische SHA-256-Hashes für p0a@500 und p0a@5000 und bewahrt alle harten Grenzen", () => {
    const r500 = planerEinstieg(synthetischerBetrieb(500), YM, { knopf: false, heute: HEUTE, sollOrientiert: true });
    expect(sha256(r500)).toBe("2b2eb73c94a7f5bdf6b6cce880bbf9227b98e1e54f290252b1e1fb4bfd24133c");

    const r5k = planerEinstieg(synthetischerBetrieb(5000), YM, { knopf: false, heute: HEUTE, sollOrientiert: true });
    expect(sha256(r5k)).toBe("7270e41db91057043e19eaa2606ef4d0da6a63a98f617eb51acd2bf3c3c52931");

    expect(MINDEST_MAX).toBe(999);
    expect(AUSFALL_GRENZEN.personen).toBe(2000);
    expect(KANDIDATEN_MAX).toBe(10);
  }, 60000);
});
