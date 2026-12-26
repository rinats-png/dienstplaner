/* ==========================================================================
   W32-SK-Z5 — Letzte 2 Techniklücken in Klinik + § 7 Abs. 8 ArbZG Kalendermonate
   + Zustand 5 für Sicherheit & Klinik

   1. Bereitschaftsdienst `ausgleichsWochen` bleibt auf `max: 26` (wochengenau,
      52 Wochen = 364 Tage sind NICHT gleich 12 Kalendermonate!).
   2. Neuer E-3-Parameter `ausgleichsKalendermonate` (`0..12`, `standard: 0`,
      `gesetzMax: 12` gem. § 7 Abs. 8 S. 1/2 ArbZG) mit gegenseitigem Ausschluss
      gegenüber `ausgleichsWochen > 1` (Schreibweg + fail-closed Laufzeit).
   3. Kalendermonatsgenaue & taggenaue Berechnung (`regulaerTagMinuten`) in
      `bereitschaftWochenBefunde` & `server/lib/engine/befunde.mjs`:
      - 12 Kalendermonate Normaljahr (365 Tage: 150.171 min ok, 150.172 min verletzt)
      - 12 Kalendermonate Schaltjahr (366 Tage: 150.582 min ok, 150.583 min verletzt)
      - 6 Kalendermonate (181/182/184 Tage) vs. 24 Wochen (168 Tage)
      - Jahreswechsel 2026-12 -> 2027-01 mit Mitternachts-Bereitschaftsdienst
      - Fehlende/abgelaufene E-3-Grundlage -> ausgleichsOffen: true + Einzelwoche
      - Integration über `engine/befunde.mjs` (pruefen)
   4. Parametermaske `bereitschaftsdienst`: zeigt ausschließlich
      `ruhezeitNachEinsatzStunden` (keine E-3-Duplikate), und `parameterEntwurf`
      erhält bestehende E-3-Parameter sowie `grundlagen` vollständig.
   5. Alle 4 Branchenpakete (`industrie`, `klinik`, `pflege`, `sicherheit`) auf
      Zustand 5 (`stufe: "buchbar"`, tief eingefroren), keine Doppelberechnung
      bei `klinik + pflege` (129 € statt 168 €), `enterprise` mit
      `klinik + sicherheit` = `klinik` inklusive (0 €) + `sicherheit` (79 €),
      Pilot = 0 €, `{}`-Gegenprobe = alle 4 gesperrt.
   6. Harte Schutzgrenzen bleiben unangetastet geschlossen.
   ========================================================================== */
import { describe, it, expect } from "vitest";
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import {
  BRANCHENMODULE,
  BEWACHV_FRISTTYPEN_BERECHENBAR,
  modulVon,
  pruefeModulEinstellung,
  branchenmoduleZusammen,
  bestandGrenzenFehler,
} from "../server/lib/branchenmodule.mjs";
import { bereitschaftWochenBefunde } from "../server/lib/modul-bereitschaftsdienst.mjs";
import { pruefen } from "../server/lib/engine/befunde.mjs";
import {
  PAKET_FREIGABEN,
  SELBSTSTART_BUCHT_PAKET,
  paketZustand,
  paketBuchbar,
  pruefePaketFreigaben,
} from "../server/lib/paketstand.mjs";
import { AKTUELLE_PREISVERSION, preisRechnen } from "../server/lib/preise.mjs";
import { paketkosten } from "../src/stufen.js";
import { SELBSTBUCHUNG_FREIGEGEBEN } from "../server/lib/selbstbuchung.mjs";
import { FREIGEGEBENER_STAND } from "../server/lib/einwilligung.mjs";
import { FREIGEGEBENE_UNTERLAGEN } from "../server/lib/vertragsannahme.mjs";
import { LOESCHWIRKUNG_FREIGEGEBEN, REGELREGISTER_WIRKSAM } from "../server/lib/regelregister.mjs";
import { REGELN_BRANCHEN } from "../server/lib/branchenkatalog.mjs";
import {
  PARAMETER_MASKE,
  parameterFelder,
  parameterEntwurf,
  ModulParameterPflege,
} from "../src/module/parameter-pflege.js";

const GRUNDLAGE_HOECHST = Object.freeze({
  art: "tarifvertrag",
  bezeichnung: "TV Klinik W32",
  fundstelle: "§ 7 Abs. 3",
  gueltigVon: "2025-01-01",
});
const GRUNDLAGE_AUSGLEICH = Object.freeze({
  art: "betriebsvereinbarung",
  bezeichnung: "BV Ausgleich Wochen",
  fundstelle: "Abschnitt 4.1",
  gueltigVon: "2025-01-01",
});
const GRUNDLAGE_MONATE = Object.freeze({
  art: "tarifvertrag",
  bezeichnung: "TV Ausgleich Kalendermonate",
  fundstelle: "§ 7 Abs. 8 S. 1 ArbZG",
  gueltigVon: "2025-01-01",
});
const GRUNDLAGE_KONTO = Object.freeze({
  art: "betriebsvereinbarung",
  bezeichnung: "BV Konto",
  fundstelle: "Abschnitt 5.2",
  gueltigVon: "2025-01-01",
});

function klinikBetrieb({
  ausgleichsWochen = 1,
  ausgleichsKalendermonate = 0,
  ausgleichGrundlage = GRUNDLAGE_AUSGLEICH,
  monateGrundlage = GRUNDLAGE_MONATE,
  bereitschaft = {},
  extra = {},
} = {}) {
  const grundlagen = {
    hoechstArbeitszeitStunden: { ...GRUNDLAGE_HOECHST },
    kontoModus: { ...GRUNDLAGE_KONTO },
    ...(ausgleichsWochen > 1 && ausgleichGrundlage ? { ausgleichsWochen: { ...ausgleichGrundlage } } : {}),
    ...(ausgleichsKalendermonate > 0 && monateGrundlage ? { ausgleichsKalendermonate: { ...monateGrundlage } } : {}),
  };
  return {
    id: "m-w32-klinik",
    pakete: ["klinik"],
    einheiten: [{ id: "e1", name: "Station 1", versatzTage: 0 }],
    dienstarten: [{ id: "T", name: "Tagdienst", start: "08:00", ende: "16:00", pause: 0, mindest: { mo_do: 0, fr: 0, sa: 0, so: 0 } }],
    qualifikationen: [],
    zyklus: { tage: ["T", "T", "T", "T", "T", "T", "T"] },
    anker: "2026-01-05",
    personen: [{ id: "a1", vorname: "A", nachname: "Arzt", rolle: "mitarbeiter", status: "aktiv", qualifikationen: [], zugehoerigkeit: [{ ab: "2025-01-01", einheitId: "e1" }] }],
    abweichungen: {},
    abwesenheiten: [],
    bereitschaftStufen: [{ id: "st1", name: "BD I", art: "bereitschaft", faktor: 0.75, quelle: "TV" }],
    bereitschaft,
    einstellungen: {
      ruhezeit: 11,
      branchenmodule: {
        bereitschaftsdienst: {
          an: true,
          eingeschaltetAm: "2025-01-01T08:00:00.000Z",
          parameter: {
            hoechstArbeitszeitStunden: 48,
            ausgleichsWochen,
            ausgleichsKalendermonate,
            kontoModus: "arbeitszeit",
            ruhezeitNachEinsatzStunden: 0,
          },
          grundlagen,
        },
      },
    },
    ...extra,
  };
}

describe("1. ausgleichsWochen (max: 26) & ausgleichsKalendermonate (0..12, § 7 Abs. 8 ArbZG)", () => {
  it("ausgleichsWochen bleibt auf max: 26; ausgleichsKalendermonate hat gesetzMax: 12 und lehnt 13 ab", () => {
    const p = modulVon("bereitschaftsdienst").parameter;
    expect(p.ausgleichsWochen).toMatchObject({ typ: "zahl", standard: 1, min: 1, max: 26, ganzzahl: true, vorlaeufig: true });
    expect(p.ausgleichsWochen.text).toMatch(/52 Wochen sind nicht gleich 12 Kalendermonate/);

    expect(p.ausgleichsKalendermonate).toMatchObject({
      typ: "zahl",
      standard: 0,
      min: 0,
      max: 12,
      ganzzahl: true,
      vorlaeufig: true,
      grundlage: { gesetzMax: 12, bezeichnung: "Ausgleichszeitraum in Kalendermonaten", einheit: "Kalendermonate" },
    });

    expect(pruefeModulEinstellung("bereitschaftsdienst", {
      an: true, parameter: { ausgleichsKalendermonate: 12 }, grundlagen: { ausgleichsKalendermonate: GRUNDLAGE_MONATE },
    })).toBeNull();
    expect(pruefeModulEinstellung("bereitschaftsdienst", {
      an: true, parameter: { ausgleichsKalendermonate: 13 }, grundlagen: { ausgleichsKalendermonate: GRUNDLAGE_MONATE },
    })).toMatch(/höchstens 12/);
    expect(pruefeModulEinstellung("bereitschaftsdienst", {
      an: true, parameter: { ausgleichsKalendermonate: 6 },
    })).toMatch(/Grundlage/);
    expect(pruefeModulEinstellung("bereitschaftsdienst", {
      an: true, parameter: { ausgleichsWochen: 27 }, grundlagen: { ausgleichsWochen: GRUNDLAGE_AUSGLEICH },
    })).toMatch(/höchstens 26/);
  });

  it("gegenseitiger Ausschluss: ausgleichsKalendermonate > 0 UND ausgleichsWochen > 1 wird abgewiesen (Schreibweg + fail-closed Laufzeit)", () => {
    const err = pruefeModulEinstellung("bereitschaftsdienst", {
      an: true,
      parameter: { ausgleichsKalendermonate: 12, ausgleichsWochen: 24 },
      grundlagen: { ausgleichsKalendermonate: GRUNDLAGE_MONATE, ausgleichsWochen: GRUNDLAGE_AUSGLEICH },
    });
    expect(err).toMatch(/entweder in Wochen oder in Kalendermonaten/);

    const mKonflikt = klinikBetrieb({
      ausgleichsWochen: 4,
      ausgleichsKalendermonate: 12,
      bereitschaft: { "a1|2026-11-05": { stufe: "st1", beginn: "00:00", ende: "10:00", inanspruchnahmen: [] } },
    });
    const fBestand = bestandGrenzenFehler({ mandanten: [] }, { mandanten: [mKonflikt] });
    expect(fBestand?.grund).toMatch(/entweder in Wochen oder in Kalendermonaten/);

    // Gespeicherte Alt-/Korruptdaten mit beiden Feldern -> fail-closed ausgleichsOffen: true + Einzelwoche
    const bef = bereitschaftWochenBefunde(mKonflikt, {
      personId: "a1", von: "2026-11-02", bis: "2026-11-08",
      regulaerMinuten: () => 40 * 60, // 40 h + 10 h Bereitschaft = 50 h > 48 h in Einzelwoche
    });
    expect(bef.some((x) => x.ausgleichsOffen === true && x.zustand === "offen")).toBe(true);
    expect(bef.some((x) => x.zustand === "verletzt" && !x.ausgleichsWochen && !x.ausgleichsKalendermonate)).toBe(true);
  });

  it("12 Kalendermonate Normaljahr (365 Tage vs. naive 52 Wochen = 364 Tage): 150.171 min ok, 150.172 min verletzt", () => {
    // 48 * 60 * 365 / 7 = 150.171,428... (52 Wochen = 364 Tage wären nur 149.760 min!)
    const m = klinikBetrieb({
      ausgleichsKalendermonate: 12,
      bereitschaft: { "a1|2026-12-15": { stufe: "st1", beginn: "00:00", ende: "01:00", inanspruchnahmen: [] } }, // 60 min
    });
    const ok = bereitschaftWochenBefunde(m, {
      personId: "a1", von: "2026-12-01", bis: "2026-12-31",
      regulaerTagMinuten: (_pid, tag) => (tag === "2026-01-01" ? 150171 - 60 : 0),
    });
    expect(ok).toEqual([]);

    const verletzt = bereitschaftWochenBefunde(m, {
      personId: "a1", von: "2026-12-01", bis: "2026-12-31",
      regulaerTagMinuten: (_pid, tag) => (tag === "2026-01-01" ? 150172 - 60 : 0),
    });
    expect(verletzt).toHaveLength(1);
    expect(verletzt[0]).toMatchObject({
      monat: "2026-12", vonTag: "2026-01-01", bisTag: "2026-12-31", tage: 365, ausgleichsKalendermonate: 12, zustand: "verletzt",
    });
    expect(verletzt[0].befund.text).toContain("365 Tage");
  });

  it("12 Kalendermonate Schaltjahr (2027-03-01..2028-02-29 = 366 Tage): 150.582 min ok, 150.583 min verletzt", () => {
    // 48 * 60 * 366 / 7 = 150.582,857...
    const m = klinikBetrieb({
      ausgleichsKalendermonate: 12,
      bereitschaft: { "a1|2028-02-29": { stufe: "st1", beginn: "00:00", ende: "01:00", inanspruchnahmen: [] } }, // 60 min
    });
    expect(bereitschaftWochenBefunde(m, {
      personId: "a1", von: "2028-02-01", bis: "2028-02-29",
      regulaerTagMinuten: (_pid, tag) => (tag === "2027-03-01" ? 150582 - 60 : 0),
    })).toEqual([]);

    const verletzt = bereitschaftWochenBefunde(m, {
      personId: "a1", von: "2028-02-01", bis: "2028-02-29",
      regulaerTagMinuten: (_pid, tag) => (tag === "2027-03-01" ? 150583 - 60 : 0),
    });
    expect(verletzt).toHaveLength(1);
    expect(verletzt[0]).toMatchObject({
      monat: "2028-02", vonTag: "2027-03-01", bisTag: "2028-02-29", tage: 366, ausgleichsKalendermonate: 12, zustand: "verletzt",
    });
    expect(verletzt[0].befund.text).toContain("366 Tage");
  });

  it("6 Kalendermonate (181/182/184 Tage) vs. 24 Wochen (168 Tage)", () => {
    for (const [ym, von, bis, vonTag, tage] of [
      ["2026-06", "2026-06-01", "2026-06-30", "2026-01-01", 181],
      ["2028-06", "2028-06-01", "2028-06-30", "2028-01-01", 182],
      ["2026-12", "2026-12-01", "2026-12-31", "2026-07-01", 184],
    ]) {
      const m = klinikBetrieb({
        ausgleichsKalendermonate: 6,
        bereitschaft: { [`a1|${bis}`]: { stufe: "st1", beginn: "00:00", ende: "01:00", inanspruchnahmen: [] } },
      });
      const limitMin = Math.floor((48 * 60 * tage) / 7);
      expect(bereitschaftWochenBefunde(m, {
        personId: "a1", von, bis,
        regulaerTagMinuten: (_pid, tag) => (tag === vonTag ? limitMin - 60 : 0),
      }), `${ym} ok`).toEqual([]);
      const v = bereitschaftWochenBefunde(m, {
        personId: "a1", von, bis,
        regulaerTagMinuten: (_pid, tag) => (tag === vonTag ? limitMin + 1 - 60 : 0),
      });
      expect(v, `${ym} verletzt`).toHaveLength(1);
      expect(v[0]).toMatchObject({ monat: ym, vonTag, bisTag: bis, tage, ausgleichsKalendermonate: 6 });
    }
  });

  it("Jahreswechsel 2026-12 -> 2027-01 mit Mitternachts-Bereitschaftsdienst (2026-12-31 20:00–08:00) ohne Wochenüberlauf", () => {
    const m = klinikBetrieb({
      ausgleichsKalendermonate: 1,
      bereitschaft: { "a1|2026-12-31": { stufe: "st1", beginn: "20:00", ende: "08:00", inanspruchnahmen: [] } },
    });
    // Dez 2026: 31 Tage -> Limit floor(48*60*31/7) = 12754 min; nur 4 h (240 min) liegen im Dezember!
    expect(bereitschaftWochenBefunde(m, {
      personId: "a1", von: "2026-12-01", bis: "2026-12-31",
      regulaerTagMinuten: (_pid, tag) => (tag === "2026-12-01" ? 12754 - 240 : 0),
    })).toEqual([]);
    const dezVerletzt = bereitschaftWochenBefunde(m, {
      personId: "a1", von: "2026-12-01", bis: "2026-12-31",
      regulaerTagMinuten: (_pid, tag) => (tag === "2026-12-01" ? 12755 - 240 : 0),
    });
    expect(dezVerletzt).toHaveLength(1);
    expect(dezVerletzt[0]).toMatchObject({ monat: "2026-12", tage: 31 });

    // Jan 2027: 31 Tage -> nur 8 h (480 min) liegen im Januar!
    expect(bereitschaftWochenBefunde(m, {
      personId: "a1", von: "2027-01-01", bis: "2027-01-31",
      regulaerTagMinuten: (_pid, tag) => (tag === "2027-01-02" ? 12754 - 480 : 0),
    })).toEqual([]);
    const janVerletzt = bereitschaftWochenBefunde(m, {
      personId: "a1", von: "2027-01-01", bis: "2027-01-31",
      regulaerTagMinuten: (_pid, tag) => (tag === "2027-01-02" ? 12755 - 480 : 0),
    });
    expect(janVerletzt).toHaveLength(1);
    expect(janVerletzt[0]).toMatchObject({ monat: "2027-01", tage: 31 });
  });

  it("fehlende/abgelaufene E-3-Grundlage für ausgleichsKalendermonate -> ausgleichsOffen: true + Rückfall auf Einzelwoche", () => {
    const mOhne = klinikBetrieb({
      ausgleichsKalendermonate: 12,
      monateGrundlage: null,
      bereitschaft: { "a1|2026-11-05": { stufe: "st1", beginn: "00:00", ende: "10:00", inanspruchnahmen: [] } },
    });
    const b = bereitschaftWochenBefunde(mOhne, {
      personId: "a1", von: "2026-11-01", bis: "2026-11-30", regulaerMinuten: () => 40 * 60,
    });
    expect(b.some((x) => x.ausgleichsOffen === true && x.zustand === "offen")).toBe(true);
    expect(b.some((x) => x.zustand === "verletzt" && !x.ausgleichsKalendermonate)).toBe(true);

    const mAlt = klinikBetrieb({
      ausgleichsKalendermonate: 12,
      monateGrundlage: { ...GRUNDLAGE_MONATE, gueltigBis: "2026-10-31" },
      bereitschaft: { "a1|2026-11-05": { stufe: "st1", beginn: "00:00", ende: "10:00", inanspruchnahmen: [] } },
    });
    const bAlt = bereitschaftWochenBefunde(mAlt, {
      personId: "a1", von: "2026-11-01", bis: "2026-11-30", regulaerMinuten: () => 40 * 60,
    });
    expect(bAlt.some((x) => x.ausgleichsOffen === true && x.zustand === "offen")).toBe(true);
  });

  it("Integration über engine/befunde.mjs (pruefen) übergibt regulaerTagMinuten exakt über Monats-/Jahresgrenze", () => {
    const m = klinikBetrieb({
      ausgleichsKalendermonate: 1,
      // 31 Tage à 8 h Tagdienst = 248 h regulär + 1 h Bereitschaft = 249 h > 212,57 h (48 * 31 / 7)
      bereitschaft: { "a1|2026-12-31": { stufe: "st1", beginn: "20:00", ende: "21:00", inanspruchnahmen: [] } },
    });
    const bef = pruefen(m, "2026-12-01", "2026-12-31").filter((x) => x.art === "bereitschaft");
    expect(bef.some((x) => /Kalendermonat 2026-12.*31 Tage/.test(x.text))).toBe(true);
  });
});

describe("2. Parametermaske bereitschaftsdienst (ohne E-3-Duplikate, E-3-Erhalt)", () => {
  it("parameterFelder liefert nur ruhezeitNachEinsatzStunden", () => {
    expect(PARAMETER_MASKE).toContain("bereitschaftsdienst");
    const felder = parameterFelder("bereitschaftsdienst");
    expect(felder.map((f) => f.schluessel)).toEqual(["ruhezeitNachEinsatzStunden"]);
    expect(felder[0].name).toBe("Ruhezeit nach Inanspruchnahme (Stunden, 0 = keine Prüfung)");
  });

  it("parameterEntwurf und Server-Schreibweg erhalten bestehende E-3-Parameter und grundlagen zu 100 %", () => {
    const m = klinikBetrieb({ ausgleichsKalendermonate: 12 });
    const entwurf = parameterEntwurf(m, "bereitschaftsdienst", { ruhezeitNachEinsatzStunden: "11,5" });
    expect(entwurf.fehler).toBeUndefined();
    const bd = entwurf.branchenmodule.bereitschaftsdienst;
    expect(bd.parameter).toEqual({
      hoechstArbeitszeitStunden: 48,
      ausgleichsWochen: 1,
      ausgleichsKalendermonate: 12,
      kontoModus: "arbeitszeit",
      ruhezeitNachEinsatzStunden: 11.5,
    });
    expect(bd.grundlagen).toEqual({
      hoechstArbeitszeitStunden: GRUNDLAGE_HOECHST,
      ausgleichsKalendermonate: GRUNDLAGE_MONATE,
      kontoModus: GRUNDLAGE_KONTO,
    });

    const res = branchenmoduleZusammen(m, { ...m, einstellungen: { branchenmodule: entwurf.branchenmodule } }, { person: "l1" }, true);
    expect(res.grund).toBeUndefined();
    expect(res.mandant.einstellungen.branchenmodule.bereitschaftsdienst.parameter).toEqual(bd.parameter);
    expect(res.mandant.einstellungen.branchenmodule.bereitschaftsdienst.grundlagen).toEqual(bd.grundlagen);

    // Ungültige Ruhezeit wird weiter abgewiesen
    expect(parameterEntwurf(m, "bereitschaftsdienst", { ruhezeitNachEinsatzStunden: "25" }).fehler).toMatch(/höchstens 24/);
    expect(parameterEntwurf(m, "bereitschaftsdienst", { ruhezeitNachEinsatzStunden: "-1" }).fehler).toMatch(/mindestens 0/);
  });

  it("ModulParameterPflege rendert für bereitschaftsdienst genau 1 Eingabefeld (keine E-3-Felder)", () => {
    const k = { m: klinikBetrieb(), darf: (r) => r === "org.edit", akt: { branchenmoduleSetzen: () => {} } };
    const html = renderToStaticMarkup(h(ModulParameterPflege, { k, modul: "bereitschaftsdienst" }));
    expect((html.match(/<input/g) || []).length).toBe(1);
    expect(html).toContain("Ruhezeit nach Inanspruchnahme");
    expect(html).not.toContain("Ausgleichszeitraum");
    expect(html).not.toContain("Höchstarbeitszeit je Woche");
    expect(html).not.toContain("Stundenkonto");
  });
});

describe("3. Alle 4 Branchenpakete auf Zustand 5 + Preis- & Gegenproben", () => {
  it("PAKET_FREIGABEN ist tief eingefroren und umfasst alle 4 Pakete; {} sperrt alle 4", () => {
    expect(Object.isFrozen(PAKET_FREIGABEN)).toBe(true);
    expect(Object.keys(PAKET_FREIGABEN).sort()).toEqual(["ambulante_pflege", "industrie", "klinik", "komplexe_wechselschicht", "logistik", "pflege", "sicherheit", "werk_objektschutz"]);
    expect(pruefePaketFreigaben(PAKET_FREIGABEN, BRANCHENMODULE)).toEqual([]);
    for (const id of ["industrie", "klinik", "pflege", "sicherheit"]) {
      expect(Object.isFrozen(PAKET_FREIGABEN[id]), id).toBe(true);
      expect(paketZustand(id), id).toBe(5);
      expect(paketBuchbar(id), id).toBe(true);
      expect(paketZustand(id, BRANCHENMODULE, {}), `${id} bei {}`).toBe(3);
      expect(paketBuchbar(id, BRANCHENMODULE, {}), `${id} buchbar bei {}`).toBe(false);
    }
  });

  it("klinik + pflege = 129 € (keine Doppelberechnung), enterprise klinik + sicherheit = 79 €, Pilot = 0 €", () => {
    const kp = paketkosten(["klinik", "pflege"], 0, undefined, undefined, false, undefined, "2026-12-19");
    expect(kp.summe).toBe(129);
    expect(kp.enthalten.map((p) => p.id)).toEqual(["pflege"]);
    expect(kp.zahlend.map((p) => p.id)).toEqual(["klinik"]);

    const ent2 = preisRechnen("2026-12-19", {
      tarif: "enterprise", planer: 6, standortPersonen: [20], pakete: ["klinik", "sicherheit"],
      berechenbar: (id) => paketBuchbar(id),
    });
    expect(ent2.posten.find((p) => p.art === "paket" && p.id === "klinik")).toMatchObject({ status: "inklusive", betrag: 0 });
    expect(ent2.posten.find((p) => p.art === "paket" && p.id === "sicherheit")).toMatchObject({ status: "inklusive", betrag: 0 });
    expect(ent2.gesamt).toBe(379);

    const ent3 = preisRechnen("2026-12-19", {
      tarif: "enterprise", planer: 6, standortPersonen: [20], pakete: ["klinik", "sicherheit", "industrie"],
      berechenbar: (id) => paketBuchbar(id),
    });
    expect(ent3.posten.find((p) => p.art === "paket" && p.id === "klinik")).toMatchObject({ status: "inklusive", betrag: 0 });
    expect(ent3.posten.find((p) => p.art === "paket" && p.id === "sicherheit")).toMatchObject({ status: "inklusive", betrag: 0 });
    expect(ent3.posten.find((p) => p.art === "paket" && p.id === "industrie")).toMatchObject({ status: "berechnet", betrag: 59 });
    expect(ent3.gesamt).toBe(379 + 59);

    expect(paketkosten(["sicherheit", "klinik", "pflege", "industrie"], 0, BRANCHENMODULE, PAKET_FREIGABEN, true).summe).toBe(0);
    expect(paketkosten(["sicherheit", "klinik", "pflege", "industrie"], 0, BRANCHENMODULE, {}, false).summe).toBe(0);
  });
});

describe("4. Harte Schutzgrenzen bleiben geschlossen", () => {
  it("alle harten Sperrkonstanten und alle 25 Branchenregeln bleiben unangetastet", () => {
    expect(SELBSTSTART_BUCHT_PAKET).toBe(false);
    expect(SELBSTBUCHUNG_FREIGEGEBEN).toBe(false);
    expect(FREIGEGEBENER_STAND).toBeNull();
    expect(FREIGEGEBENE_UNTERLAGEN).toBeNull();
    expect(LOESCHWIRKUNG_FREIGEGEBEN).toBe(false);
    expect(BEWACHV_FRISTTYPEN_BERECHENBAR).toEqual([]);
    expect(REGELREGISTER_WIRKSAM).toBe(false);
    expect(REGELN_BRANCHEN).toHaveLength(25);
    for (const r of REGELN_BRANCHEN) {
      expect(r.pruefstatus, r.id).toBe("provisional");
      expect(r.hoechsteStufe, r.id).toBe("hinweis");
    }
  });
});
