/* ==========================================================================
   WAVE-25Z — Rollover 2026 → 2027 Fixes (A)

   Deckt gezielt die drei bestätigten Befunde ab:
     1. P0 Brandenburg (BB): Ostersonntag & Pfingstsonntag (§ 2 Abs. 1 FTG Brandenburg)
        sowohl im Server (server/lib/feiertage.mjs) als auch im Client
        (src/pruefung.jsx) — inkl. 16-Länder-Parität & Zuschlagsberechnung.
     2. P1 sonntagsfreiBefund & pruefen über Jahreswechsel: Mehrjährige
        Zeiträume (z. B. 2026-12-01..2027-01-03) prüfen jedes abgedeckte
        Kalenderjahr einzeln (letzter Sonntag je Jahr), ohne die Einzeljahr-
        Signatur zu brechen oder Duplikate zu erzeugen.
     3. P2 urlaubsfristenRechnen: Storno einer Übernahme verschiebt abgeloestAm
        nur für exakt dasselbe (jahr, art), nie für fremde Übernahmen.
   ========================================================================== */
import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { feiertage, feiertag } from "../server/lib/feiertage.mjs";
import { zuschlagTagAddieren } from "../server/lib/isteinfrieren.mjs";
import { RECHEN_STAND } from "../server/lib/lohnrechnung.mjs";
import { pruefen, sonntagsfreiBefund } from "../server/lib/engine/befunde.mjs";
import { addDays, dow } from "../server/lib/regelwerk.mjs";
import { urlaubsfristenRechnen } from "../server/lib/urlaubsfristen.mjs";
import { betrieb, person } from "./hilfen/e-konto-bestand.mjs";

const ALLE_LAENDER = [
  "BW", "BY", "BE", "BB", "HB", "HH", "HE", "MV",
  "NI", "NW", "RP", "SL", "SN", "ST", "SH", "TH",
];

/** Lädt die tatsächlichen Feiertagsfunktionen aus src/pruefung.jsx für echte Paritätsprüfung. */
function ladeClientFeiertage() {
  const quelle = readFileSync(new URL("../src/pruefung.jsx", import.meta.url), "utf8");
  const start = quelle.indexOf("const pad = ");
  const ende = quelle.indexOf("/* ------------------------------ Zeitrechnung ------------------------------ */");
  expect(start, "Datums-/Feiertagsblock in src/pruefung.jsx gefunden").toBeGreaterThan(-1);
  expect(ende, "Ende des Feiertagsblocks in src/pruefung.jsx gefunden").toBeGreaterThan(start);
  const ausschnitt = quelle
    .slice(start, ende)
    .replace(/const heute = [\s\S]*?const uid = [^\n]+;\n/, "");
  return new Function(`${ausschnitt}\nreturn { feiertage, feiertag };`)();
}

describe("1. P0 Brandenburg (BB) — Ostersonntag & Pfingstsonntag (§ 2 Abs. 1 FTG Brandenburg)", () => {
  it("führt in server/lib/feiertage.mjs für BB 12 Feiertage inkl. Oster- & Pfingstsonntag (2026 & 2027), nur in BB", () => {
    const bb2026 = feiertage(2026, "BB");
    const bb2027 = feiertage(2027, "BB");

    expect(Object.keys(bb2026)).toHaveLength(12);
    expect(bb2026["2026-04-05"]).toBe("Ostersonntag");
    expect(bb2026["2026-05-24"]).toBe("Pfingstsonntag");

    expect(Object.keys(bb2027)).toHaveLength(12);
    expect(bb2027["2027-03-28"]).toBe("Ostersonntag");
    expect(bb2027["2027-05-16"]).toBe("Pfingstsonntag");

    for (const land of ALLE_LAENDER) {
      expect(feiertag("2026-04-05", land), `Ostersonntag 2026 ${land}`).toBe(land === "BB" ? "Ostersonntag" : null);
      expect(feiertag("2026-05-24", land), `Pfingstsonntag 2026 ${land}`).toBe(land === "BB" ? "Pfingstsonntag" : null);
      expect(feiertag("2027-03-28", land), `Ostersonntag 2027 ${land}`).toBe(land === "BB" ? "Ostersonntag" : null);
      expect(feiertag("2027-05-16", land), `Pfingstsonntag 2027 ${land}`).toBe(land === "BB" ? "Pfingstsonntag" : null);
    }
  });

  it("hält src/pruefung.jsx und server/lib/feiertage.mjs für alle 16 Bundesländer (2026–2028) zu 100 % paritätisch", () => {
    const client = ladeClientFeiertage();
    for (const jahr of [2026, 2027, 2028]) {
      for (const land of ALLE_LAENDER) {
        expect(client.feiertage(jahr, land), `feiertage(${jahr}, ${land})`).toEqual(feiertage(jahr, land));
      }
    }
    expect(client.feiertag("2027-03-28", "BB")).toBe("Ostersonntag");
    expect(client.feiertag("2027-05-16", "BB")).toBe("Pfingstsonntag");
    expect(client.feiertag("2027-03-28", "BE")).toBeNull();
  });

  it("wertet die Osternacht 2027-03-27→2027-03-28 (Sommerzeit 23 h) in BB als Feiertag statt Sonntag", () => {
    const nacht = { id: "N", name: "Nacht", start: "22:00", ende: "06:00", pause: 0 };
    const r = { nacht: 0, sonntag: 0, feiertag: 0, samstag: 0 };
    zuschlagTagAddieren({ bundesland: "BB", einheiten: [], einstellungen: { nachtVon: "23:00", nachtBis: "06:00" } }, null, "2027-03-27", nacht, r, RECHEN_STAND);
    expect(r).toEqual({ nacht: 6, sonntag: 0, feiertag: 5, samstag: 2 });
  });
});

describe("2. P1 sonntagsfreiBefund & pruefen über Jahreswechsel", () => {
  function sonntageVonBis(von, bis) {
    const out = {};
    for (let d = von; d <= bis; d = addDays(d, 1)) {
      if (dow(d) === 6) out[`p1|${d}`] = "F";
    }
    return out;
  }

  it("prüft bei 2026-12-01..2027-01-03 sowohl 2026 (danger) als auch 2027 (warn) ohne Duplikate", () => {
    const abw = sonntageVonBis("2026-01-01", "2027-01-03");
    const p1 = person("p1", { nachname: "Wechsel", eintritt: "2025-01-01" });
    const m = betrieb({}, abw, [p1], { zyklus: { tage: [] } });

    const sf = sonntagsfreiBefund(m, p1, "2026-12-01", "2027-01-03");
    expect(sf.letzterSo).toBe("2027-01-03");
    expect(sf.befunde).toHaveLength(2);
    expect(sf.befunde[0]).toMatchObject({ art: "sonntagsfrei", schwere: "danger", datum: "2026-12-27", ref: "p1|so2026" });
    expect(sf.befunde[1]).toMatchObject({ art: "sonntagsfrei", schwere: "warn", datum: "2027-01-03", ref: "p1|so2027" });
    expect(sf.befund).toEqual(sf.befunde[1]);

    const ausPruefen = pruefen(m, "2026-12-01", "2027-01-03").filter((b) => b.art === "sonntagsfrei" && b.personId === "p1");
    expect(ausPruefen.map((b) => [b.ref, b.datum, b.schwere])).toEqual([
      ["p1|so2026", "2026-12-27", "danger"],
      ["p1|so2027", "2027-01-03", "warn"],
    ]);
  });

  it("verliert den 2026er Verstoß nicht, wenn 2027 ausreichend freie Sonntage hat (Befund 2027 = null)", () => {
    const abw = sonntageVonBis("2026-01-01", "2026-12-31");
    const p1 = person("p1", { nachname: "Allein26", eintritt: "2025-01-01" });
    const m = betrieb({}, abw, [p1], { zyklus: { tage: [] } });

    const sf = sonntagsfreiBefund(m, p1, "2026-12-01", "2027-04-30");
    expect(sf.letzterSo).toBe("2027-04-25");
    expect(sf.befunde).toHaveLength(1);
    expect(sf.befunde[0]).toMatchObject({ art: "sonntagsfrei", schwere: "danger", datum: "2026-12-27", ref: "p1|so2026" });
    expect(sf.befund).toEqual(sf.befunde[0]);

    const ausPruefen = pruefen(m, "2026-12-01", "2027-04-30").filter((b) => b.art === "sonntagsfrei" && b.personId === "p1");
    expect(ausPruefen.map((b) => [b.ref, b.datum, b.schwere])).toEqual([["p1|so2026", "2026-12-27", "danger"]]);
  });

  it("wertet drei Kalenderjahre (2026-12-01..2028-01-02) vollständig aus und wahrt Einzeljahr-Rückgabeform ohne Duplikate", () => {
    const abw = sonntageVonBis("2026-01-01", "2028-01-02");
    const p1 = person("p1", { nachname: "DreiJahre", eintritt: "2025-01-01" });
    const m = betrieb({}, abw, [p1], { zyklus: { tage: [] } });

    const drei = sonntagsfreiBefund(m, p1, "2026-12-01", "2028-01-02");
    expect(drei.befunde.map((b) => [b.ref, b.datum, b.schwere])).toEqual([
      ["p1|so2026", "2026-12-27", "danger"],
      ["p1|so2027", "2027-12-26", "danger"],
      ["p1|so2028", "2028-01-02", "warn"],
    ]);

    const einzel = sonntagsfreiBefund(m, p1, "2026-12-01", "2026-12-31");
    expect(Object.keys(einzel).sort()).toEqual(["befund", "letzterSo"]);
    expect(einzel.letzterSo).toBe("2026-12-27");
    expect(pruefen(m, "2026-12-01", "2026-12-31").filter((b) => b.art === "sonntagsfrei")).toHaveLength(1);

    const nur27 = sonntagsfreiBefund(m, p1, "2026-12-28", "2027-01-03");
    expect(Object.keys(nur27).sort()).toEqual(["befund", "letzterSo"]);
    expect(nur27.letzterSo).toBe("2027-01-03");

    expect(sonntagsfreiBefund(m, p1, "2026-12-28", "2027-01-02")).toEqual({ letzterSo: null, befund: null });
  });
});

describe("3. P2 urlaubsfristenRechnen — storno einer Übernahme nur für passendes (jahr, art)", () => {
  const EIN = { ab: 2027, altbestandJahr: 2027, tilgung: "gesetzlichZuerst", hinweisVorlaufTage: 92, regeln: {} };
  const ev = (id, typ, am, f) => ({ id, typ, am: `${am}T09:00:00.000Z`, von: { personId: "L", rolle: "leitung" }, ...f });
  const postenVon = (r, jahr, art) => r.posten.find((x) => x.jahr === jahr && x.art === art);
  const rechne = (extra) => urlaubsfristenRechnen({
    einstellung: EIN,
    stichtag: "2027-06-01",
    bisJahr: 2027,
    ansprueche: { 2027: 30 },
    arbeitstage: { 2027: 5 },
    eintritt: "2020-01-01",
    ...extra,
  });

  it("verschiebt nach Storno von (2026, mindest) weder (2025, mindest) noch (2026, zusatz)", () => {
    const r = rechne({
      altbestand: 8,
      verbrauch: [
        { datum: "2027-02-01", tage: 1 },
        { datum: "2027-02-02", tage: 1 },
        { datum: "2027-02-03", tage: 1 },
      ],
      ereignisse: [
        ev("u1", "uebernahme", "2027-01-05", { jahr: 2026, art: "mindest", tage: 5, grund: "Altsystem" }),
        ev("s1", "storno", "2027-04-10", { bezug: "u1", grund: "Korrektur 2026 mindest" }),
        ev("u2", "uebernahme", "2027-04-15", { jahr: 2025, art: "mindest", tage: 3, grund: "Altbestand 2025" }),
        ev("u3", "uebernahme", "2027-04-15", { jahr: 2026, art: "zusatz", tage: 2, grund: "Zusatz 2026" }),
        ev("s3", "storno", "2027-03-01", { bezug: "u3", grund: "Vor April zurückgenommen" }),
      ],
    });

    /* (2025, mindest) wirkt ab 2027-01-01 (nicht auf 2027-04-10 verschoben) und tilgt die 3 Tage im Feb 2027 zuerst. */
    expect(postenVon(r, 2025, "mindest")).toMatchObject({ uebernommen: 3, verbraucht: 3, rest: 0 });
    expect(postenVon(r, 2027, "unbestimmt")).toMatchObject({ verbraucht: 0, rest: 30 });
    /* (2026, zusatz) mit bis=2027-03-01 bleibt als gebucht/aufgehoben erhalten statt still verworfen zu werden. */
    expect(postenVon(r, 2026, "zusatz")).toMatchObject({ uebernommen: 0, rest: 0 });
  });

  it("verschiebt einen Ersatz für dasselbe (jahr, art) weiterhin auf den Storno-Tag (keine Doppelzählung)", () => {
    const r = rechne({
      altbestand: 5,
      ereignisse: [
        ev("u1", "uebernahme", "2027-01-05", { jahr: 2026, art: "mindest", tage: 5, grund: "Altsystem" }),
        ev("s1", "storno", "2027-04-10", { bezug: "u1", grund: "Ersatz" }),
        ev("u2", "uebernahme", "2027-04-10", { jahr: 2026, art: "mindest", tage: 5, grund: "Altsystem neu" }),
      ],
    });
    expect([r.rest, r.jahre[2027].rest, r.pruefen]).toEqual([35, 35, []]);
    expect(postenVon(r, 2026, "mindest")).toMatchObject({ uebernommen: 5, rest: 5 });
  });
});
