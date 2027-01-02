/* ==========================================================================
   W32-T8 — Offene P3-Reviewpunkte & Tarif-/Preis-/Vertrags-Konsistenz

   Prüft:
   1. audit.mjs: p02Gruende nutzt P02_GRUENDE als einzige Quelle, lehnt [] /
      Duplikate / Überlänge / PII ab und friert Kopien ein.
   2. fehler-meldungen.js: AUS_CODES einheitlich auf HTTP 403 & 404, ohne
      Verlust von verboten/GATE_GESCHLOSSEN.
   3. website-crystal.test.js: OP-10 (Abschnitt 8) vs. OP-11 (#ki) Kommentar-
      Abgleich gegen website/build.py.
   4. tarifempfehlung.mjs: Priority-Support-Aliase (case/trenner/zero-width)
      in supportStufe und override.supportPaket bleiben fail-closed gesperrt.
   5. B-04 (19 % netto B2B, kein § 19 UStG), ab 1.299 € Individual, 01.02.2027
      sowie geschlossene Track-B-Locks bleiben unverändert intakt.
   ========================================================================== */
import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { P02_GRUENDE } from "../server/lib/intelligence/gateway/pruefer.mjs";
import { ereignisBereinigen } from "../server/lib/intelligence/gateway/audit.mjs";
import { FEHLER_GRUENDE_TEXTE, strukturiertenFehlerText } from "../src/ansichten/intelligence/fehler-meldungen.js";
import { tarifEmpfehlen } from "../server/lib/tarifempfehlung.mjs";
import {
  AKTUELLE_PREISVERSION,
  PREISVERSION_BE02,
  FREIGABE_STAND,
  preisversion,
  prioritySupportStatus,
  websitePreise,
} from "../server/lib/preise.mjs";
import { BETREIBER_STAMMDATEN_LEER } from "../server/lib/betreiberstammdaten.mjs";
import { INDIVIDUAL_FALLBACK_ANZEIGE } from "../server/lib/individual-staffeln.mjs";
import { SELBSTBUCHUNG_FREIGEGEBEN } from "../server/lib/selbstbuchung.mjs";
import { SELBSTSTART_BUCHT_PAKET, PAKET_FREIGABEN } from "../server/lib/paketstand.mjs";

const WURZEL = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const lesen = (rel) => readFileSync(path.join(WURZEL, rel), "utf8");

describe("W32-T8 P3: audit.mjs p02Gruende Einzelquelle & Strenge", () => {
  const T0 = Date.UTC(2026, 11, 31, 12, 0, 0);

  it("akzeptiert alle eindeutigen nicht-leeren P02_GRUENDE-Werte als eingefrorene Kopie", () => {
    const alle = [...P02_GRUENDE];
    const b = ereignisBereinigen({ art: "ki.stufe", codes: ["P-02"], p02Gruende: alle }, T0);
    expect(b.p02Gruende).toEqual(alle);
    expect(b.p02Gruende).not.toBe(alle);
    expect(Object.isFrozen(b.p02Gruende)).toBe(true);
    expect(b.verworfen).toBeUndefined();
  });

  it("verwirft leere Liste, Duplikate, Überlänge und fremde Einträge", () => {
    for (const schlecht of [
      [],
      ["einheit", "einheit"],
      [...P02_GRUENDE, "unbekannt"],
      ["fremder_grund"],
      ["140.8"],
      "einheit",
    ]) {
      const b = ereignisBereinigen({ art: "ki.stufe", codes: ["P-02"], p02Gruende: schlecht }, T0);
      expect(b.p02Gruende, JSON.stringify(schlecht)).toBeUndefined();
      expect(b.verworfen, JSON.stringify(schlecht)).toBe(1);
    }
  });

  it("importiert P02_GRUENDE aus ./pruefer.mjs ohne hartkodierte 12er-Obergrenze in p02Gruende", () => {
    const src = lesen("server/lib/intelligence/gateway/audit.mjs");
    expect(src).toContain('import { P02_GRUENDE } from "./pruefer.mjs";');
    const m = /p02Gruende:\s*([\s\S]*?\n\};)/.exec(src);
    expect(m).not.toBeNull();
    expect(m[1]).not.toContain("v.length <= 12");
    expect(m[1]).toContain("P02_GRUENDE_ERLAUBT.size");
  });
});

describe("W32-T8 P3: fehler-meldungen.js AUS_CODES-Ausrichtung", () => {
  const AUS_CODES = [
    "KI_AUS",
    "KI_FUNKTION",
    "KI_NICHT_GEFUNDEN",
    "KI_PAUSIERT",
    "KI_NICHT_FREIGEGEBEN",
  ];

  it("bildet alle AUS_CODES auf 403 und 404 einheitlich auf `aus` ab", () => {
    const texte = { aus: "Aus-Text", verboten: "Verboten-Text", gateGeschlossen: "Gate-Text" };
    for (const code of AUS_CODES) {
      expect(strukturiertenFehlerText({ daten: { code } }, 403, texte), `403 ${code}`).toBe("Aus-Text");
      expect(strukturiertenFehlerText({ daten: { code } }, 404, texte), `404 ${code}`).toBe("Aus-Text");
    }
    expect(strukturiertenFehlerText({ daten: { code: "KI_ROLLE" } }, 403, texte)).toBe("Verboten-Text");
    expect(strukturiertenFehlerText({}, 403, texte)).toBe("Verboten-Text");
    expect(strukturiertenFehlerText({}, 404, texte)).toBe("Aus-Text");
    expect(strukturiertenFehlerText({ daten: { code: "GATE_GESCHLOSSEN" } }, 403, texte)).toBe("Gate-Text");
    expect(strukturiertenFehlerText({ daten: { grund: "GATE_GESCHLOSSEN" } }, 404, texte)).toBe("Gate-Text");
    expect(strukturiertenFehlerText({ daten: { code: "KI_AUS" } }, 403)).toBe(FEHLER_GRUENDE_TEXTE.aus);
  });

  it("hat keine redundante Doppel-Rückgabe im 404-Zweig mehr", () => {
    const src = lesen("src/ansichten/intelligence/fehler-meldungen.js");
    const m = /if \(status === 404\) \{([\s\S]*?)\}/.exec(src);
    expect(m).not.toBeNull();
    expect(m[1]).not.toContain("AUS_CODES.has");
  });
});

describe("W32-T8 P3: website-crystal.test.js Kommentar-Zuordnung OP-10 vs. OP-11", () => {
  it("ordnet OP-10 (IONOS AVV V1.4) Abschnitt 8 und OP-11 (Google Cloud EMEA) #ki zu", () => {
    const crystal = lesen("pruefungen/website-crystal.test.js");
    const build = lesen("website/build.py");
    expect(crystal).not.toContain("(#ki: OP-10");
    expect(crystal).toContain("Abschnitt 8: OP-10 IONOS AVV V1.4");
    expect(crystal).toContain("#ki: OP-11 Google Cloud EMEA Limited & Logging 7/14/28/55 Tage");
    const idx8 = build.indexOf("<h2>8. Empfänger und Hosting</h2>");
    const idxKi = build.indexOf('<h3 id="ki">');
    const idxIonos = build.indexOf("offene Anbieterantwort", idx8);
    const idxGoogle = build.indexOf("Google Cloud EMEA Limited", idxKi);
    expect(idx8).toBeGreaterThan(-1);
    expect(idxKi).toBeGreaterThan(idx8);
    expect(idxIonos).toBeGreaterThan(idx8);
    expect(idxIonos).toBeLessThan(idxKi);
    expect(idxGoogle).toBeGreaterThan(idxKi);
  });
});

describe("W32-T8: tarifempfehlung.mjs Priority-Support-Aliase fail-closed", () => {
  const ALIASE = [
    "priority_support",
    "priority-support",
    "support:priority",
    "Support Priority",
    "priority\u200bsupport",
  ];

  it("sperrt Priority-Support-Aliase in supportStufe und override.supportPaket durchgängig", () => {
    for (const alias of ALIASE) {
      const r1 = tarifEmpfehlen({
        mitarbeiter: 30,
        standorte: 1,
        planer: 1,
        zahlweise: "jahr",
        supportStufe: alias,
        override: { supportPreis: 349 },
      });
      expect(r1.empfehlung.kontaktEmpfohlen, `supportStufe=${alias}`).toBe(true);
      expect(r1.empfehlung.monatNetto, `supportStufe=${alias}`).toBe(89);
      expect(r1.empfehlung.rabattProzent, `supportStufe=${alias}`).toBe(0);
      expect(r1.empfehlung.jahrNetto, `supportStufe=${alias}`).toBeNull();
      expect(r1.empfehlung.posten.some((p) => p.art === "support"), `supportStufe=${alias}`).toBe(false);
      expect(r1.empfehlung.hinweise.join(" "), `supportStufe=${alias}`).toMatch(/Priority-Support/i);

      const r2 = tarifEmpfehlen({
        mitarbeiter: 30,
        standorte: 1,
        planer: 1,
        zahlweise: "jahr",
        override: { supportPaket: alias, supportPreis: 349 },
      });
      expect(r2.empfehlung.kontaktEmpfohlen, `override=${alias}`).toBe(true);
      expect(r2.empfehlung.monatNetto, `override=${alias}`).toBe(89);
      expect(r2.empfehlung.rabattProzent, `override=${alias}`).toBe(0);
      expect(r2.empfehlung.jahrNetto, `override=${alias}`).toBeNull();
      expect(r2.empfehlung.posten.some((p) => p.art === "support"), `override=${alias}`).toBe(false);
      expect(r2.empfehlung.hinweise.join(" "), `override=${alias}`).toMatch(/Priority-Support/i);
    }
  });
});

describe("W32-T8: B-04 (19 % netto B2B), ab 1.299 €, kein § 19 UStG, 01.02.2027 & Locks", () => {
  it("hält aktive Preisversion, Individual ab 1.299 €, B-04 und Track-B-Locks konsistent", () => {
    expect(AKTUELLE_PREISVERSION).toBe(PREISVERSION_BE02);
    const v = preisversion(AKTUELLE_PREISVERSION);
    expect(v.netto).toBe(true);
    expect(v.waehrung).toBe("EUR");
    expect(v.tarife.find((t) => t.id === "individual")).toMatchObject({
      grund: 1299,
      grundCent: 129900,
      abPreis: true,
      aufAnfrage: true,
    });
    expect(BETREIBER_STAMMDATEN_LEER.steuersatz).toBe(19);
    expect(BETREIBER_STAMMDATEN_LEER.kleinunternehmer).toBe(false);
    expect(INDIVIDUAL_FALLBACK_ANZEIGE).toMatchObject({
      abPreis: 1299,
      aufAnfrage: true,
      text: "ab 1.299 €/Mon., Preis auf Anfrage",
    });

    const webJson = JSON.parse(lesen("website/preise.json"));
    const webGen = websitePreise(AKTUELLE_PREISVERSION);
    expect(webJson.version).toBe(webGen.version);
    expect(webJson.tarife.liste.map((t) => [t.id, t.grund])).toEqual([
      ["basis", 89],
      ["pro", 249],
      ["enterprise", 599],
      ["corporate", 999],
    ]);
    expect(webJson.individual).toEqual(webGen.individual);
    expect(webJson.individual.grund).toBe(1299);

    const vorschauRaw = lesen("website/tarife-vorschau.json");
    const vorschau = JSON.parse(vorschauRaw);
    expect(vorschau.buchungAktiv).toBe(false);
    expect(vorschau.individual.abPreis).toBe(1299);
    expect(vorschau.buchungHinweis).toContain("netto zzgl. gesetzl. USt");
    expect(vorschau.buchungHinweis).toContain("19 %");
    expect(vorschauRaw).not.toMatch(/§\s*19\s*UStG|Kleinunternehmer/i);

    expect(SELBSTBUCHUNG_FREIGEGEBEN).toBe(false);
    expect(SELBSTSTART_BUCHT_PAKET).toBe(false);
    expect(FREIGABE_STAND).toEqual({
      grundtarife: "technisch verfügbar",
      intelligence: "geplant",
      creditZusatzpaket: "geplant",
    });
    expect(prioritySupportStatus(AKTUELLE_PREISVERSION)).toMatchObject({
      aktiv: false,
      buchung_aktiv: false,
    });
    expect(Object.keys(PAKET_FREIGABEN)).toHaveLength(8);
    expect(lesen("server/lib/schalter.mjs")).toContain("01.02.2027");
  });
});
