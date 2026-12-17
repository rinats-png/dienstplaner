/* ==========================================================================
   Sicht und Versionen auf einem geteilten (unveränderlichen) Stand

   Der geteilte Stand (bestand.mjs bestandLesenGeteilt) ist tief eingefroren und als „fest“ vermerkt (lib/fest.mjs). Für
   feste Werte merken sich Sicht und Versionen Zwischenergebnisse. Geprüft wird hier:
   - Die Sicht je Rolle ist auf dem festen Stand dieselbe (JSON-gleich, gleiche Schlüsselfolge) wie auf einer
     veränderbaren Kopie desselben Stands — auch beim zweiten Aufruf (aus dem Gemerkten) und für eine andere Person.
   - Die Versionen aller Segmente sind dieselben wie nach der bisherigen Rechnung (hier als Vergleichsrechnung).
   - Beschäftigte sehen fremde Ist-Zeiten und Stempel weiter nicht; Kennungen mit „|“, leere und fehlende Person.
   - Nur ausdrücklich Vermerktes gilt als fest: Ein bloß eingefrorenes Objekt wird nicht gemerkt.
   Feste Uhr; nur synthetische Daten.
   Aufruf: npx vitest run pruefungen/k1-sicht-fest.test.js
   ========================================================================== */
import { describe, it, expect, beforeAll, afterAll, vi } from "vitest";
import { createHash } from "node:crypto";

let R, T, F, S, SCH, PF;
const tief = (x) => { if (x && typeof x === "object" && !Object.isFrozen(x)) { Object.freeze(x); for (const k of Object.keys(x)) tief(x[k]); } return x; };

beforeAll(async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-12-17T09:00:00Z"));
  process.env.CENTRIC_TEILSPEICHERUNG = "true";
  R = await import("../server/lib/rechte.mjs");
  T = await import("../server/lib/teilweg.mjs");
  F = await import("../server/lib/fest.mjs");
  S = await import("../server/lib/sicht.mjs");
  SCH = await import("../server/lib/scherben.mjs");
  PF = await import("../server/lib/planfreigabe.mjs");
});
afterAll(() => { vi.useRealTimers(); });

const person = (id, rolle, einheit = "e1") => ({ id, vorname: `V${id}`, nachname: `N${id}`, rolle, bereich: "ALLE", status: "aktiv",
  eintritt: "2020-01-01", zugehoerigkeit: [{ ab: "2020-01-01", einheitId: einheit }] });
function betrieb({ freigabe = true } = {}) {
  const personen = [person("L1", "leitung"), person("P1", "planer"), person("S1", "subplaner"), person("B1", "betriebsrat"),
    ...["a", "b", "c", "a|x", "10", "1"].map((id) => person(id, "mitarbeiter"))];
  const abweichungen = {}, erfassung = {}, einstempeln = {};
  const tage = ["2026-10-30", "2026-10-31", "2026-11-01", "2026-11-15", "2026-12-16", "2026-12-17", "2026-12-18", "2027-01-02", "2027-02-10"];
  let n = 0;
  for (const t of tage) for (const p of ["c", "a", "b", "a|x", "10", "1"]) {
    n += 1;
    abweichungen[`${p}|${t}`] = ["F", "S", "N"][n % 3];
    if (t <= "2026-12-17") {
      erfassung[`${p}|${t}`] = { start: "06:00", ende: "14:00", pause: 30, notiz: n % 2 ? undefined : "x" };
      einstempeln[`${p}|${t}`] = { start: "06:01", ende: "14:02" };
    }
  }
  abweichungen["ohne-tag"] = "F";
  erfassung.a = { start: "07:00", ende: "08:00" };
  return { id: "m1", name: "Eins", status: "aktiv", tarif: "pro", einheiten: [{ id: "e1", name: "E1" }, { id: "e2", name: "E2" }], standorte: [],
    dienstarten: [{ id: "F", name: "Früh", start: "06:00", ende: "14:00" }, { id: "S", name: "Spät", start: "14:00", ende: "22:00" }, { id: "N", name: "Nacht", start: "22:00", ende: "06:00" }],
    personen, abweichungen, erfassung, einstempeln, anfragen: [{ id: "r1", personId: "a", typ: "abwesenheit", status: "offen" }, { id: "r2", personId: "b", typ: "abwesenheit", status: "offen" }],
    abwesenheiten: [{ id: "w1", personId: "b", von: "2026-12-20", bis: "2026-12-22", art: "urlaub" }], nachrichten: [], notrufe: [], dienstbuch: [],
    ...(freigabe ? { freigaben: { "2026-10": { am: "2026-09-20" }, "2026-11": { am: "2026-10-20" }, "2026-12": { am: "2026-11-20" } } } : {}) };
}
const bestandVon = (m) => ({ version: 9, stand: 1, session: null, mandanten: [m] });
/** Wie bestandLesenGeteilt: tief eingefroren, Betrieb und seine Feldwerte als fest vermerkt. */
function fest(b) {
  tief(b);
  for (const m of b.mandanten) { F.festMerken(m); for (const w of Object.values(m)) if (w && typeof w === "object") F.festMerken(w); }
  return b;
}
const sitzung = (rolle, person, einheit = "e1") => ({ bestand: "r", rolle, person, betrieb: 0, mandantId: "m1", einheit: rolle === "leitung" ? null : einheit, name: "x" });
const SITZUNGEN = () => [sitzung("mitarbeiter", "a"), sitzung("mitarbeiter", "b"), sitzung("mitarbeiter", "a|x"), sitzung("mitarbeiter", "1"), sitzung("mitarbeiter", "10"),
  sitzung("mitarbeiter", 10), sitzung("mitarbeiter", "gibtesnicht"), sitzung("mitarbeiter", ""), sitzung("mitarbeiter", null),
  sitzung("betriebsrat", "B1"), sitzung("betriebsrat", null), sitzung("subplaner", "S1"), sitzung("planer", "P1"), sitzung("leitung", "L1")];

/* Vergleichsrechnung der Versionen: der Stand vor der Änderung (teilweg.mjs teileVersionenSchritte/monatsInhalte), wörtlich. */
function versionenWieBisher(sicht, mandantId) {
  const m = T.sichtBetrieb(sicht, mandantId);
  if (!m) return {};
  const version = (x) => createHash("sha256").update(T.stabil(x)).digest("hex").slice(0, 32);
  const aus = {};
  for (const feld of Object.keys(m)) if (T.KERNFELDER.includes(feld)) aus[`kern:${feld}`] = version(m[feld]);
  const je = new Map();
  for (const feld of T.ZELLFELDER) {
    const w = m[feld];
    if (!w || typeof w !== "object" || Array.isArray(w)) continue;
    for (const k of Object.keys(w)) {
      const monat = SCH.monatVon(k) || "ohne";
      if (!je.has(monat)) je.set(monat, Object.fromEntries(T.ZELLFELDER.map((f) => [f, {}])));
      je.get(monat)[feld][k] = w[k];
    }
  }
  for (const [monat, inhalt] of je) aus[`${mandantId}::${monat}`] = version(inhalt);
  return aus;
}

describe("Sicht auf festem Stand = Sicht auf veränderbarer Kopie", () => {
  for (const freigabe of [true, false]) {
    it(`alle Rollen, Freigabe ${freigabe ? "benutzt" : "nicht benutzt"}: JSON-gleich, auch aus dem Gemerkten`, () => {
      const lose = bestandVon(betrieb({ freigabe }));
      const b = fest(bestandVon(betrieb({ freigabe })));
      for (let runde = 0; runde < 2; runde++) for (const s of SITZUNGEN()) {
        const erwartet = R.bestandFuerAntwort(lose, s);
        const ist = R.bestandFuerAntwort(b, s);
        expect(JSON.stringify(ist), `${s.rolle}/${s.person}`).toBe(JSON.stringify(erwartet));
        expect(T.teileVersionen(ist, "m1"), `${s.rolle}/${s.person}`).toEqual(versionenWieBisher(erwartet, "m1"));
        expect(Object.keys(T.teileVersionen(ist, "m1"))).toEqual(Object.keys(versionenWieBisher(erwartet, "m1")));
        expect(T.teileVersionen(erwartet, "m1")).toEqual(versionenWieBisher(erwartet, "m1"));
      }
    });
  }

  it("Beschäftigte: nur eigene Ist-Zeiten und Stempel, Entwurfstage fehlen — fest wie lose", () => {
    const b = fest(bestandVon(betrieb()));
    for (const ich of ["a", "b", "1", "10"]) {
      const m = R.bestandFuerAntwort(b, sitzung("mitarbeiter", ich)).mandanten[0];
      for (const feld of ["erfassung", "einstempeln"]) {
        expect(Object.keys(m[feld]).length).toBeGreaterThan(0);
        for (const k of Object.keys(m[feld])) expect(k.split("|")[0]).toBe(ich);
      }
      expect(Object.keys(m.abweichungen).some((k) => k.endsWith("2027-01-02"))).toBe(false);   // Monat nicht freigegeben, nach heute
      expect(Object.keys(m.abweichungen).some((k) => k.endsWith("2026-12-18"))).toBe(true);    // freigegeben
      expect(m.abweichungen["ohne-tag"]).toBe(undefined);
    }
    /* „a|x“ hat nach der bisherigen Regel (erster Abschnitt des Schlüssels) keine eigenen Einträge; „1“ sieht nichts von „10“. */
    expect(Object.keys(R.bestandFuerAntwort(b, sitzung("mitarbeiter", "a|x")).mandanten[0].erfassung)).toEqual([]);
    expect(Object.keys(R.bestandFuerAntwort(b, sitzung("mitarbeiter", "1")).mandanten[0].einstempeln).every((k) => k.startsWith("1|"))).toBe(true);
  });

  it("die gemerkte Planansicht hängt am Tag: nach dem Tageswechsel neu gerechnet", () => {
    const b = fest(bestandVon({ ...betrieb(), freigaben: { "2026-10": { am: "x" }, "2026-11": { am: "x" }, "2026-12": { am: "x" } } }));
    const lose = JSON.parse(JSON.stringify(b));
    const s = sitzung("mitarbeiter", "a");
    const heute = R.bestandFuerAntwort(b, s).mandanten[0].abweichungen;
    expect(R.bestandFuerAntwort(b, s).mandanten[0].abweichungen).toBe(heute);           // gemerkt: dasselbe Objekt
    expect(Object.isFrozen(heute)).toBe(true);
    vi.setSystemTime(new Date("2027-01-02T09:00:00Z"));
    try {
      const spaeter = R.bestandFuerAntwort(b, s).mandanten[0].abweichungen;
      expect(spaeter).not.toBe(heute);
      expect(Object.keys(spaeter).some((k) => k.endsWith("2027-01-02"))).toBe(true);     // heute ist in Kraft
      expect(JSON.stringify(spaeter)).toBe(JSON.stringify(R.bestandFuerAntwort(lose, s).mandanten[0].abweichungen));
    } finally { vi.setSystemTime(new Date("2026-12-17T09:00:00Z")); }
  });

  it("nur Vermerktes gilt als fest: eingefroren allein wird nicht gemerkt", () => {
    const b = tief(bestandVon(betrieb()));
    const s = sitzung("mitarbeiter", "a");
    const eins = R.bestandFuerAntwort(b, s).mandanten[0].abweichungen;
    const zwei = R.bestandFuerAntwort(b, s).mandanten[0].abweichungen;
    expect(zwei).not.toBe(eins);
    expect(F.istFest(b.mandanten[0])).toBe(false);
    expect(F.istFest(null)).toBe(false);
    expect(F.istFest("text")).toBe(false);
    expect(() => F.festMerken({ lose: true })).toThrow();
  });

  it("die Sicht verändert den festen Stand nicht und gibt Beschäftigten keine fremden Felder", () => {
    const b = fest(bestandVon(betrieb()));
    const vorher = JSON.stringify(b);
    for (const s of SITZUNGEN()) R.bestandFuerAntwort(b, s);
    expect(JSON.stringify(b)).toBe(vorher);
    expect(S.BETRIEB.erfassung[0]).toBe(S.NUR_EIGENE);
    expect(S.BETRIEB.einstempeln[0]).toBe(S.NUR_EIGENE);
  });
});

describe("Entwurfstag: vorab aufbereitete Entscheidung (planfreigabe.mjs entwurfstagPruefer)", () => {
  /* Vergleichsrechnung: istEntwurfstag vor der Änderung, wörtlich. */
  const wieBisher = (m, tag, heute) => {
    if (!PF.planFreigabeAktiv(m)) return false;
    if (typeof tag !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(tag)) return true;
    if (tag <= heute) return false;
    return !PF.freigegebeneMonate(m).has(tag.slice(0, 7));
  };
  const BETRIEBE = () => [null, undefined, {}, { freigaben: {} }, { freigaben: [] }, { freigaben: { "2026-12": { am: "x" } } },
    { freigaben: { "2026-12": null, "2027-01": 0, "2027-02": "ja" } }, { freigaben: { "2027-1": true, unsinn: true } },
    { einstellungen: { planFreigabePflicht: true } }, { einstellungen: { planFreigabePflicht: "true" } },
    { einstellungen: { planFreigabePflicht: true }, freigaben: { "2027-01": { am: "x" }, "2026-11": { am: "y" } } }];
  const TAGE = ["2026-12-16", "2026-12-17", "2026-12-18", "2026-12-31", "2027-01-01", "2027-02-10", "2027-03-01", "", "2026-12", "2026-12-1", "unsinn", undefined, null, 20261218];

  it("entscheidet für jeden Betrieb und Tag wie istEntwurfstag bisher", () => {
    for (const m of BETRIEBE()) for (const heute of ["2026-12-17", "2027-01-15"]) {
      const pr = PF.entwurfstagPruefer(m, heute);
      for (const tag of TAGE) {
        expect(pr.istEntwurf(tag), JSON.stringify([m, tag, heute])).toBe(wieBisher(m, tag, heute));
        expect(PF.istEntwurfstag(m, tag, heute)).toBe(wieBisher(m, tag, heute));
      }
    }
    expect(PF.istEntwurfstag({ freigaben: { "2026-12": true } }, "2027-01-02")).toBe(true);   // heute aus der (festen) Uhr
  });

  it("gleiche Kennung nur bei gleicher Entscheidung für alle Tage", () => {
    const nach = new Map();
    for (const m of BETRIEBE()) for (const heute of ["2026-12-17", "2027-01-15"]) {
      const pr = PF.entwurfstagPruefer(m, heute);
      const bild = JSON.stringify(TAGE.map((t) => pr.istEntwurf(t)));
      const k = pr.kennung();
      if (nach.has(k)) expect(nach.get(k), k).toBe(bild);
      nach.set(k, bild);
    }
    expect(PF.entwurfstagPruefer({ freigaben: { "2026-12": 1, "2027-01": 1 } }, "2026-12-17").kennung())
      .toBe(PF.entwurfstagPruefer({ freigaben: { "2027-01": { am: "z" }, "2026-12": true }, name: "anders" }, "2026-12-17").kennung());
    expect(PF.entwurfstagPruefer({ freigaben: { "2026-12": 1 } }, "2026-12-17").kennung())
      .not.toBe(PF.entwurfstagPruefer({ freigaben: { "2026-12": 1 } }, "2026-12-18").kennung());
  });

  it("die gemerkte Planansicht gilt über einen neuen Kern hinweg, solange Plan und Freigabe gleich sind — sonst neu", () => {
    const b1 = fest(bestandVon(betrieb()));
    const m1 = b1.mandanten[0];
    /* Neuer Kern (andere Anträge), derselbe feste Plan — wie nach einem Schreiben, das keinen Monat berührt. */
    const m2 = { ...m1, anfragen: tief([{ id: "r9", personId: "c", typ: "abwesenheit", status: "offen" }]) };
    const b2 = fest({ ...b1, mandanten: [m2] });
    const m3 = { ...m1, freigaben: tief({ "2026-10": { am: "x" }, "2026-11": { am: "x" }, "2026-12": { am: "x" }, "2027-01": { am: "neu" } }) };
    const b3 = fest({ ...b1, mandanten: [m3] });
    const s = sitzung("mitarbeiter", "a");
    const p1 = R.bestandFuerAntwort(b1, s).mandanten[0].abweichungen;
    const p2 = R.bestandFuerAntwort(b2, s).mandanten[0].abweichungen;
    const p3 = R.bestandFuerAntwort(b3, s).mandanten[0].abweichungen;
    expect(p2).toBe(p1);
    expect(p3).not.toBe(p1);
    expect(Object.keys(p3).some((k) => k.endsWith("2027-01-02"))).toBe(true);
    expect(Object.keys(p1).some((k) => k.endsWith("2027-01-02"))).toBe(false);
    for (const b of [b1, b2, b3]) expect(JSON.stringify(R.bestandFuerAntwort(b, s))).toBe(JSON.stringify(R.bestandFuerAntwort(JSON.parse(JSON.stringify(b)), s)));
  });
});

describe("Pausenprüfung: derselbe gespeicherte Eintrag (gestalt.mjs erfassungPauseFehler)", () => {
  it("dasselbe Objekt gilt als unverändert wie ein inhaltsgleiches; ein geänderter Eintrag wird weiter geprüft", async () => {
    const GE = await import("../server/lib/gestalt.mjs");
    const alt = { start: "06:00", ende: "14:00", pause: 900 };                 // als Altbestand geduldet
    const vorher = { mandanten: [{ id: "m1", erfassung: { "a|2026-12-01": alt } }] };
    const mit = (e) => ({ mandanten: [{ id: "m1", erfassung: { "a|2026-12-01": e } }] });
    expect(GE.erfassungPauseFehler(mit(alt), vorher)).toEqual(GE.erfassungPauseFehler(mit({ ...alt }), vorher));
    expect(GE.erfassungPauseFehler(mit(alt), vorher)).toBeFalsy();
    expect(GE.erfassungPauseFehler(mit({ ...alt, pause: 901 }), vorher)).toBeTruthy();
    expect(GE.erfassungPauseFehler(mit(alt), null)).toBeTruthy();              // ohne gespeicherten Stand: neu, geprüft
  });
});
