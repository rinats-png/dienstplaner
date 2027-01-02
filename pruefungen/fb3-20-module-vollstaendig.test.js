/* ==========================================================================
   W6-FB3-20 — Ergänzende Verhaltensprüfungen für FB3-01, FB3-04, FB3-05,
   FB3-14 sowie die vollständige 4-Pakete-/12-Module-/Rollen-Abdeckung.
   Rein deterministisch (feste Uhr via vi.useFakeTimers), ohne Quelltext-Greps.
   ========================================================================== */
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";

import { BRANCHENMODULE, branchenmoduleZusammen, modulAktiv } from "../server/lib/branchenmodule.mjs";
import { MODUL_OBERFLAECHEN, pruefeOberflaechen } from "../src/module/index.js";
import { istMaschinenKompetenz, kompetenzSchreibbar, MODUL_NICHT_VERFUEGBAR } from "../src/module/altmodul-schreiben.js";
import { maschinenKompetenzAnlegen } from "../src/module/maschinenqual-pflege.js";
import { maschinenqualIndex, pruefeMaschinenKompetenz } from "../server/lib/modul-maschinenqual.mjs";
import { schichtmodellAnalyse } from "../server/lib/schichtmodell-analyse.mjs";
import { kontrollgangLuecken, wachbuchSicht, wachbuchAusgabe } from "../server/lib/modul-wachbuch.mjs";
import { zusammenfuehren, bestandFuerRolle } from "../server/lib/rechte.mjs";
import { aktionenBranchen } from "../src/app/aktionen/branchen.js";
import { aktionenPlanung } from "../src/app/aktionen/planung.js";
import { Kompetenzen } from "../src/ansichten/kompetenzen.jsx";
import { Notrufe } from "../src/ansichten/notrufe.jsx";
import { offeneNotrufe } from "../src/lib/notrufe.js";
import { branchenbestand, schreibeAls, SITZUNGEN } from "./hilfen/branchenbetrieb.mjs";

const JETZT_ISO = "2026-12-18T10:00:00.000Z";
const TAG = "2026-12-18";
const modulCfg = (an = true, extra = {}) => ({
  an,
  eingeschaltetAm: JETZT_ISO,
  geaendertAm: JETZT_ISO,
  geaendertVon: "l1",
  ...extra,
});
const mitbest = { grundlage: "BV FB3-20 (synthetisch)", bestaetigtAm: JETZT_ISO, bestaetigtVon: "l1" };

const machCtx = (m, rolle = "leitung", zugangRolle = rolle, person = m.personen[0]) => {
  const ref = { current: { mandanten: [m], session: { mandantId: m.id, personId: person ? person.id : null } } };
  const meldungen = [];
  const protokoll = [];
  const upd = (fn) => {
    const neu = fn(ref.current);
    ref.current = neu;
    return neu;
  };
  const mUpd = (fn, titel) => {
    const alt = ref.current.mandanten[0];
    const neu = fn(alt);
    if (titel && neu !== alt) protokoll.push(titel);
    ref.current = { ...ref.current, mandanten: [neu] };
    return neu;
  };
  const sitz = { rolle, zugangRolle, mandant: m, person, db: { tarife: [] } };
  return {
    ref,
    meldungen,
    protokoll,
    get: () => ref.current.mandanten[0],
    k: {
      sitz,
      ref,
      upd,
      mUpd,
      wer: () => ({ id: person ? person.id : null, name: person ? `${person.vorname} ${person.nachname}`.trim() : "", rolle }),
      melde: (t) => meldungen.push(t),
      setAusgabe: () => {},
      setImp: () => {},
      serverstandNachladen: async () => null,
    },
  };
};

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date(JETZT_ISO));
});
afterEach(() => {
  vi.useRealTimers();
});

describe("FB3-01: befaehigtePerson vollständig (Aktion, Schutz, UI, Server-Rundreise)", () => {
  it("speichereKompetenz erhält false ohne Feld, weist ungültige Typen ab und entfernt bei explizitem undefined", () => {
    const g = branchenbestand({
      pakete: ["industrie"],
      branchenmodule: { anlagen: modulCfg(true), maschinenqual: modulCfg(true) },
    });
    const m = g.mandanten[0];
    m.betriebsmittel = [{ id: "an1", art: "anlage", name: "Presse 1" }];
    m.kompetenzen = [];
    const ctx = machCtx(m, "leitung");
    const br = aktionenBranchen(ctx.k);

    // Ungültige Typen bei Neuanlage werden abgewiesen (kein Eintrag, kein Protokolleintrag).
    for (const schlecht of [1, 0, "", "ja", {}, []]) {
      br.speichereKompetenz({ id: "bad", name: "Falsch", art: "geraet", betriebsmittelId: "an1", befaehigtePerson: schlecht });
    }
    expect(ctx.get().kompetenzen).toHaveLength(0);
    expect(ctx.protokoll).toHaveLength(0);
    expect(ctx.meldungen).toHaveLength(6);
    expect(ctx.meldungen.every((t) => /befähigte Person/.test(t))).toBe(true);

    // Leerer Name oder Nicht-Objekt erzeugt nichts.
    br.speichereKompetenz(null);
    br.speichereKompetenz({ id: "leer", name: "   ", art: "geraet", betriebsmittelId: "an1", befaehigtePerson: true });
    expect(ctx.get().kompetenzen).toHaveLength(0);

    // false bleibt auch beim Bearbeiten ohne befaehigtePerson-Schlüssel erhalten.
    br.speichereKompetenz({ id: "k-bed", name: "Bedienung Presse 1", art: "geraet", betriebsmittelId: "an1", befaehigtePerson: false, wiederholungMonate: 12 });
    br.speichereKompetenz({ id: "k-bed", name: "Bedienung Presse 1 (neu)", art: "geraet", betriebsmittelId: "an1", wiederholungMonate: 24 });
    expect(ctx.get().kompetenzen[0]).toMatchObject({ id: "k-bed", name: "Bedienung Presse 1 (neu)", befaehigtePerson: false, wiederholungMonate: 24 });

    // Ungültiger Typ beim Bearbeiten überschreibt bestehenden false-Wert nicht.
    br.speichereKompetenz({ id: "k-bed", name: "Kaputt", art: "geraet", betriebsmittelId: "an1", befaehigtePerson: 1 });
    expect(ctx.get().kompetenzen[0]).toMatchObject({ name: "Bedienung Presse 1 (neu)", befaehigtePerson: false });

    // true bleibt beim Wechsel der Art auf taetigkeit erhalten, betriebsmittelId wird geleert.
    br.speichereKompetenz({ id: "k-bef", name: "Befähigte Person Presse 1", art: "geraet", betriebsmittelId: "an1", befaehigtePerson: true, wiederholungMonate: 12 });
    br.speichereKompetenz({ id: "k-bef", name: "Befähigte Person allgemein", art: "taetigkeit" });
    expect(ctx.get().kompetenzen[1]).toMatchObject({ id: "k-bef", art: "taetigkeit", betriebsmittelId: null, befaehigtePerson: true });

    // Explizite eigene Eigenschaft undefined entfernt den Schlüssel vollständig.
    br.speichereKompetenz({ id: "k-bef", name: "Allgemein", art: "taetigkeit", befaehigtePerson: undefined });
    expect("befaehigtePerson" in ctx.get().kompetenzen[1]).toBe(false);
  });

  it("setzeKompetenz, altmodul-schreiben, maschinenqualIndex und Server-Rundreise schützen befaehigtePerson", () => {
    const g = branchenbestand({
      pakete: ["industrie"],
      branchenmodule: { anlagen: modulCfg(true), maschinenqual: modulCfg(true) },
    });
    const m = g.mandanten[0];
    m.betriebsmittel = [
      { id: "an1", art: "anlage", name: "Presse 1" },
      { id: "fz1", art: "fahrzeug", name: "Sprinter 1" },
    ];
    m.kompetenzen = [];

    const bed = maschinenKompetenzAnlegen(m, m.betriebsmittel[0], false);
    expect("kompetenzen" in bed).toBe(true);
    const bef = maschinenKompetenzAnlegen({ ...m, kompetenzen: bed.kompetenzen }, m.betriebsmittel[0], true);
    expect("kompetenzen" in bef).toBe(true);
    expect(maschinenKompetenzAnlegen({ ...m, kompetenzen: bef.kompetenzen }, m.betriebsmittel[0], true)).toHaveProperty("grund");
    expect(maschinenKompetenzAnlegen(m, m.betriebsmittel[1], false)).toHaveProperty("grund");

    const ctx = machCtx({ ...m, kompetenzen: bef.kompetenzen }, "leitung");
    const br = aktionenBranchen(ctx.k);
    const kBef = ctx.get().kompetenzen.find((x) => x.befaehigtePerson === true);
    const kBed = ctx.get().kompetenzen.find((x) => x.befaehigtePerson === false);

    // Nachweis erteilen und zurücknehmen lässt die Kompetenz und befaehigtePerson unberührt.
    br.setzeKompetenz("a1", kBef.id, true);
    br.setzeKompetenz("a1", kBef.id, false);
    expect(ctx.get().kompetenzen.find((x) => x.id === kBef.id).befaehigtePerson).toBe(true);
    const nw = ctx.get().personen.find((p) => p.id === "a1").kompetenzNachweise;
    expect(nw).toHaveLength(1);
    expect(nw[0].zurueckgenommen).toBe(TAG);

    // altmodul-schreiben: beide Anlagen-Kompetenzen gelten als Maschinenkompetenz, Fahrzeug-Kompetenz nicht.
    expect(istMaschinenKompetenz(ctx.get(), kBef)).toBe(true);
    expect(istMaschinenKompetenz(ctx.get(), kBed)).toBe(true);
    expect(istMaschinenKompetenz(ctx.get(), { id: "kf", art: "geraet", betriebsmittelId: "fz1" })).toBe(false);
    expect(istMaschinenKompetenz(ctx.get(), { id: "ko", art: "taetigkeit" })).toBe(false);

    const mAus = { ...ctx.get(), einstellungen: { ...ctx.get().einstellungen, branchenmodule: { anlagen: modulCfg(true), maschinenqual: modulCfg(false) } } };
    expect(kompetenzSchreibbar(mAus, kBef)).toBe(false);
    expect(kompetenzSchreibbar(ctx.get(), kBef)).toBe(true);

    // Kompetenzen-UI zeigt Bearbeiten/Löschen aktiv nur bei wirkendem Modul.
    const htmlAn = renderToStaticMarkup(h(Kompetenzen, { sitz: { rolle: "leitung", mandant: ctx.get(), person: m.personen[0], db: { tarife: [] } }, akt: {}, startOffen: kBef.id }));
    expect(htmlAn).toContain("Bearbeiten");
    expect(htmlAn).not.toContain(MODUL_NICHT_VERFUEGBAR);
    const htmlAus = renderToStaticMarkup(h(Kompetenzen, { sitz: { rolle: "leitung", mandant: mAus, person: m.personen[0], db: { tarife: [] } }, akt: {}, startOffen: kBef.id }));
    expect(htmlAus).toContain(MODUL_NICHT_VERFUEGBAR);

    // Server-Rundreise: befaehigtePerson bleibt true und zählt nicht als Bedienung in maschinenqualIndex.
    const merged = zusammenfuehren(g, { ...g, mandanten: [ctx.get()] }, SITZUNGEN.LT);
    expect(merged.verweigert).toBeUndefined();
    const kServer = merged.mandanten[0].kompetenzen.find((x) => x.id === kBef.id);
    expect(kServer.befaehigtePerson).toBe(true);
    expect(pruefeMaschinenKompetenz(kServer)).toBeNull();

    const idx = maschinenqualIndex(merged.mandanten[0]);
    expect(idx.kompZuAnlage.has(String(kBed.id))).toBe(true);
    expect(idx.kompZuAnlage.has(String(kBef.id))).toBe(false);

    // Ungültiges befaehigtePerson wird serverseitig abgewiesen.
    const schlecht = schreibeAls(merged, "LT", (mm) => {
      mm.kompetenzen = mm.kompetenzen.map((x) => (x.id === kBef.id ? { ...x, befaehigtePerson: "ja" } : x));
    });
    expect(schlecht.verweigert).toMatch(/befähigte/i);
  });
});

describe("FB3-04: branchenmodulAnalyse (Anlagen-IDs, Mitbestimmung, Kleingruppe, Objekte)", () => {
  const mitAnlagenUndWachbuch = (extra = {}) => {
    const g = branchenbestand({
      pakete: ["sicherheit", "pflege", "klinik", "industrie"],
      branchenmodule: {
        posten: modulCfg(true),
        wachbuch: modulCfg(true, { mitbestimmung: mitbest, parameter: { kontrollIntervallMinuten: 60 } }),
        objektbericht: modulCfg(true, { mitbestimmung: mitbest }),
        bereichsplan: modulCfg(true),
        pflegequal: modulCfg(true),
        bereitschaftsdienst: modulCfg(true),
        geteilterdienst: modulCfg(true),
        funktionsdienst: modulCfg(true),
        rotation: modulCfg(true),
        anlagen: modulCfg(true),
        maschinenqual: modulCfg(true),
        kontimodelle: modulCfg(true),
        ...(extra.branchenmodule || {}),
      },
    });
    const m = g.mandanten[0];
    m.objekte = extra.objekte !== undefined ? extra.objekte : [
      { id: "ob1", name: "Nord" },
      { id: "ob2", name: "Süd" },
      { id: "", name: "Ohne ID" },
    ];
    m.wachbuch = extra.wachbuch || {
      [`a1|${TAG}`]: { id: "a1", datum: TAG, uhrzeit: "08:00", objektId: "ob1", art: "kontrollgang", text: "1" },
      [`a2|${TAG}`]: { id: "a2", datum: TAG, uhrzeit: "09:15", objektId: "ob1", art: "kontrollgang", text: "2" },
      [`b1|${TAG}`]: { id: "b1", datum: TAG, uhrzeit: "08:00", objektId: "ob2", art: "kontrollgang", text: "1" },
      [`b2|${TAG}`]: { id: "b2", datum: TAG, uhrzeit: "09:00", objektId: "ob2", art: "kontrollgang", text: "2" },
      [`b3|${TAG}`]: { id: "b3", datum: TAG, uhrzeit: "11:00", objektId: "ob2", art: "kontrollgang", text: "3" },
    };
    m.betriebsmittel = [
      { id: 1, art: "anlage", name: "Anlage 1" },
      { id: "an2", art: "anlage", name: "Anlage 2" },
      { id: "fz1", art: "fahrzeug", name: "Fahrzeug" },
    ];
    m.kompetenzen = [
      { id: "k1", art: "geraet", betriebsmittelId: "1", befaehigtePerson: false, name: "Bedienung 1" },
      { id: "k2", art: "geraet", betriebsmittelId: 1, befaehigtePerson: true, name: "Befähigt 1" },
      { id: "k3", art: "geraet", betriebsmittelId: "", name: "Leer" },
      { id: "k4", art: "geraet", betriebsmittelId: null, name: "Null" },
      { id: "k5", art: "geraet", betriebsmittelId: "fz1", name: "Fahrzeug-Einweisung" },
      { id: "k6", art: "taetigkeit", betriebsmittelId: "an2", name: "Falscher Typ" },
      { id: "k7", art: "geraet", anlageId: "an2", name: "Altes Feld" },
    ];
    return m;
  };

  it("summiert Kontrollgang-Lücken über mehrere Objekte und gleicht numerische/Text-Anlagen-IDs ab", () => {
    const m = mitAnlagenUndWachbuch();
    const r = schichtmodellAnalyse(m, { stichtag: TAG });
    expect(r.ok).toBe(true);
    expect(Object.keys(r.ebenen.branchenmodule).sort()).toEqual([
      "anlagen", "bereichsplan", "bereitschaftsdienst", "funktionsdienst", "geteilterdienst",
      "kontimodelle", "maschinenqual", "objektbericht", "pflegequal", "posten", "rotation", "wachbuch",
    ]);
    expect(r.ebenen.branchenmodule.wachbuch).toEqual({ aktiv: true, kontrollgangLuecken: 2 });
    expect(r.ebenen.branchenmodule.maschinenqual).toEqual({ aktiv: true, kompetenzen: 2 });
  });

  it("ohne bestätigte Mitbestimmung ist Wachbuch inaktiv (0 Lücken); nicht-Array objekte liefert 0", () => {
    const ohneMitbest = mitAnlagenUndWachbuch({
      branchenmodule: { wachbuch: modulCfg(true, { parameter: { kontrollIntervallMinuten: 30 } }) },
    });
    const r1 = schichtmodellAnalyse(ohneMitbest, { stichtag: TAG });
    expect(r1.ebenen.branchenmodule.wachbuch).toEqual({ aktiv: false, kontrollgangLuecken: 0 });

    const ohneObjekte = mitAnlagenUndWachbuch({ objekte: null });
    expect(schichtmodellAnalyse(ohneObjekte, { stichtag: TAG }).ebenen.branchenmodule.wachbuch.kontrollgangLuecken).toBe(0);
  });

  it("unterhalb der Kleingruppengrenze werden branchenmodule nicht ausgewiesen", () => {
    const m = mitAnlagenUndWachbuch();
    m.personen = m.personen.slice(0, 2);
    const r = schichtmodellAnalyse(m, { stichtag: TAG });
    expect(r.ok).toBe(true);
    expect(r.ebenen.branchenmodule).toBeNull();
  });
});

describe("FB3-05: kontrollgangLuecken Grenzen, Schaltjahr, DST & Rollen-Sicht", () => {
  const k = (eintraege) => Object.fromEntries(eintraege.map((e, i) => [
    `${e.id || `w${i}`}|${e.datum || TAG}`,
    { id: e.id || `w${i}`, objektId: "o1", datum: TAG, art: "kontrollgang", text: "ok", ...e },
  ]));

  it("exakte Intervallgrenze, ungültige Intervalle, doppelte Zeitstempel und einseitiges Fenster", () => {
    const wb = k([
      { id: "a", uhrzeit: "08:00" },
      { id: "b", uhrzeit: "08:00" },
      { id: "c", uhrzeit: "09:00" },
      { id: "d", uhrzeit: "10:01" },
      { id: "v", art: "vorkommnis", uhrzeit: "09:30" },
    ]);
    expect(kontrollgangLuecken(wb, { objektId: "o1", datum: TAG, intervallMinuten: 60 })).toEqual([
      { von: "09:00", bis: "10:01", minuten: 61 },
    ]);
    expect(kontrollgangLuecken(wb, { objektId: "o1", datum: TAG, intervallMinuten: 61 })).toEqual([]);
    for (const bad of [-10, 30.5, Number.NaN, Number.POSITIVE_INFINITY, "60"]) {
      expect(kontrollgangLuecken(wb, { objektId: "o1", datum: TAG, intervallMinuten: /** @type {any} */ (bad) })).toEqual([]);
    }
    expect(kontrollgangLuecken(wb, { objektId: "o1", datum: TAG, intervallMinuten: 60, von: "06:00" })).toEqual([
      { von: "06:00", bis: "08:00", minuten: 120 },
      { von: "09:00", bis: "10:01", minuten: 61 },
    ]);
    expect(kontrollgangLuecken(wb, { objektId: "o1", datum: TAG, intervallMinuten: 60, bis: "12:00" })).toEqual([
      { von: "09:00", bis: "10:01", minuten: 61 },
      { von: "10:01", bis: "12:00", minuten: 119 },
    ]);
  });

  it("Schaltjahr-Nachtdienst und Sommer-/Winterzeit-Nachtschichten rechnen in echten Minuten", () => {
    const schalt = k([
      { id: "s1", datum: "2024-02-28", uhrzeit: "23:00" },
      { id: "s2", datum: "2024-02-29", uhrzeit: "01:00" },
      { id: "s3", datum: "2024-03-01", uhrzeit: "01:00" }, // Übernächster Tag: zählt nicht
    ]);
    expect(kontrollgangLuecken(schalt, { objektId: "o1", datum: "2024-02-28", intervallMinuten: 90, von: "22:00", bis: "02:00" })).toEqual([
      { von: "23:00", bis: "01:00", minuten: 120 },
    ]);

    const nichtSchalt = k([
      { id: "ns1", datum: "2026-02-28", uhrzeit: "23:00" },
      { id: "ns2", datum: "2026-03-01", uhrzeit: "00:30" },
    ]);
    expect(kontrollgangLuecken(nichtSchalt, { objektId: "o1", datum: "2026-02-28", intervallMinuten: 90, von: "22:00", bis: "02:00" })).toEqual([]);

    // Frühjahr 2026-03-29: 01:30 CET -> 03:30 CEST sind exakt 60 Minuten (keine Lücke bei 60).
    const fruehjahr = k([
      { id: "f1", datum: "2026-03-29", uhrzeit: "01:30" },
      { id: "f2", datum: "2026-03-29", uhrzeit: "03:30" },
      { id: "f3", datum: "2026-03-29", uhrzeit: "04:00", art: "hinweis", nachtragZu: "f1" },
    ]);
    expect(kontrollgangLuecken(fruehjahr, { objektId: "o1", datum: "2026-03-28", intervallMinuten: 60, von: "22:00", bis: "06:00" })).toEqual([
      { von: "22:00", bis: "01:30", minuten: 210 },
      { von: "03:30", bis: "06:00", minuten: 150 },
    ]);

    // Herbst 2026-10-25: 01:30 CEST -> 03:30 CET sind exakt 180 Minuten (wegen doppelter Stunde).
    const herbst = k([
      { id: "h1", datum: "2026-10-25", uhrzeit: "01:30" },
      { id: "h2", datum: "2026-10-25", uhrzeit: "03:30" },
    ]);
    expect(kontrollgangLuecken(herbst, { objektId: "o1", datum: "2026-10-24", intervallMinuten: 120, von: "22:00", bis: "06:00" })).toEqual([
      { von: "22:00", bis: "01:30", minuten: 210 },
      { von: "01:30", bis: "03:30", minuten: 180 },
      { von: "03:30", bis: "06:00", minuten: 150 },
    ]);
  });

  it("wachbuchSicht und wachbuchAusgabe trennen voll, einheit, eigene und keiner", () => {
    const wb = k([
      { id: "w1", uhrzeit: "08:00", einheitId: "e1", vonId: "a1" },
      { id: "w2", uhrzeit: "09:00", einheitId: "e2", vonId: "a2" },
    ]);
    expect(wachbuchSicht(wb, { zugriff: "voll" })).toHaveLength(2);
    expect(wachbuchSicht(wb, { zugriff: "einheit", eigeneEinheit: "e1" }).map((x) => x.id)).toEqual(["w1"]);
    expect(wachbuchSicht(wb, { zugriff: "eigene", person: "a2" }).map((x) => x.id)).toEqual(["w2"]);
    expect(wachbuchSicht(wb, { zugriff: "keiner" })).toEqual([]);
    expect(wachbuchAusgabe(wb, { objektId: "o1", von: TAG, bis: TAG, zugriff: "einheit", eigeneEinheit: "e1" }).eintraege.map((x) => x.id)).toEqual(["w1"]);
  });
});

describe("FB3-14: Notrufe Übernehme ich, Matrix-Grenzen und Server-Absicherung", () => {
  const mMitNotruf = (extra = {}) => ({
    ...branchenbestand().mandanten[0],
    notrufe: [
      { id: "nr-offen", art: "hilfe", personId: "a1", zeit: "2026-12-18T09:45:00.000Z", datum: TAG, bestaetigt: null },
      { id: "nr-erledigt", art: "technik", personId: "a1", zeit: "2026-12-18T08:00:00.000Z", datum: TAG, bestaetigt: "2026-12-18T08:05:00.000Z", durch: "Paul Planer" },
    ],
    ...extra,
  });

  it("Kundenrolle sieht Übernehme ich; Betriebsrat nie (auch mit manipulierter Matrix); Matrix-Entzug sperrt Leitung", () => {
    const m = mMitNotruf();
    const htmlKunde = renderToStaticMarkup(h(Notrufe, { sitz: { mandant: m, rolle: "kunde", zugangRolle: "kunde", person: { id: "k1", rolle: "leitung" } }, akt: {} }));
    expect((htmlKunde.match(/>Übernehme ich<\/button>/g) || []).length).toBe(1);
    expect(htmlKunde).toContain("bestätigt von Paul Planer");

    const mBrMatrix = mMitNotruf({ matrix: { betriebsrat: ["plan.view.unit", "plan.edit.unit"] } });
    const htmlBr = renderToStaticMarkup(h(Notrufe, { sitz: { mandant: mBrMatrix, person: { id: "b1", rolle: "betriebsrat" } }, akt: {} }));
    expect(htmlBr).toContain("Hilfe angefordert");
    expect(htmlBr).not.toContain("Übernehme ich");

    const mLeitungOhne = mMitNotruf({ matrix: { leitung: ["plan.view.unit"] } });
    const htmlLeitungOhne = renderToStaticMarkup(h(Notrufe, { sitz: { mandant: mLeitungOhne, person: { id: "l1", rolle: "leitung" } }, akt: {} }));
    expect(htmlLeitungOhne).not.toContain("Übernehme ich");

    const mMaMit = mMitNotruf({ matrix: { mitarbeiter: ["plan.view.unit", "plan.edit.unit"] } });
    const htmlMaMit = renderToStaticMarkup(h(Notrufe, { sitz: { mandant: mMaMit, person: { id: "a1", rolle: "mitarbeiter" } }, akt: {} }));
    expect((htmlMaMit.match(/>Übernehme ich<\/button>/g) || []).length).toBe(1);
  });

  it("notrufBestaetigen setzt Zeitstempel/Name; Server hindert Beschäftigte und Betriebsrat am Bestätigen", () => {
    const m = mMitNotruf();
    const planer = m.personen.find((p) => p.id === "p1");
    const ctx = machCtx(m, "planer", "planer", planer);
    aktionenPlanung(ctx.k).notrufBestaetigen("nr-offen");
    expect(offeneNotrufe(ctx.get())).toHaveLength(0);
    const erledigt = ctx.get().notrufe.find((n) => n.id === "nr-offen");
    expect(erledigt.bestaetigt).toBe(JETZT_ISO);
    expect(erledigt.durch).toBe(`${planer.vorname} ${planer.nachname}`);

    const g = { ...branchenbestand(), mandanten: [m] };
    // Beschäftigte: eigener offener Notruf bleibt unbestätigt, selbst wenn bestaetigt geschickt wird.
    const maVersuch = schreibeAls(g, "MA", (mm) => {
      mm.notrufe = (mm.notrufe || []).map((n) => (n.id === "nr-offen" ? { ...n, bestaetigt: JETZT_ISO, durch: "Fake" } : n));
    });
    expect(maVersuch.mandanten[0].notrufe.find((n) => n.id === "nr-offen").bestaetigt).toBeNull();

    // Betriebsrat: sieht keine fremden Notrufe und darf nicht bestätigen.
    expect(bestandFuerRolle(g, SITZUNGEN.BR).mandanten[0].notrufe).toEqual([]);
    const brVersuch = schreibeAls(g, "BR", (mm) => {
      mm.notrufe = [{ id: "nr-offen", art: "hilfe", personId: "a1", zeit: "2026-12-18T09:45:00.000Z", datum: TAG, bestaetigt: JETZT_ISO, durch: "BR" }];
    });
    expect(brVersuch).toBeNull();
  });
});

describe("Alle 8 aktiven Branchenpakete / 16 Module: Vertrag, Abhängigkeit, Mitbestimmung, Rollen", () => {
  it("deckt genau 8 Pakete und 16 Module ab inkl. klinik→pflege-Inklusivpaket und Moduloberflächen", () => {
    expect(BRANCHENMODULE).toHaveLength(16);
    const pakete = [...new Set(BRANCHENMODULE.flatMap((m) => m.pakete))].sort();
    expect(pakete).toEqual(["ambulante_pflege", "industrie", "klinik", "komplexe_wechselschicht", "logistik", "pflege", "sicherheit", "werk_objektschutz"]);
    expect(pruefeOberflaechen(MODUL_OBERFLAECHEN, BRANCHENMODULE)).toEqual([]);
    expect(new Set(MODUL_OBERFLAECHEN.map((o) => o.modul))).toEqual(new Set(BRANCHENMODULE.map((m) => m.id)));

    const klinik = branchenbestand({
      pakete: ["klinik"],
      branchenmodule: { bereichsplan: modulCfg(true), pflegequal: modulCfg(true) },
    }).mandanten[0];
    expect(modulAktiv(klinik, "bereichsplan")).toBe(true);
    expect(modulAktiv(klinik, "pflegequal")).toBe(true);
    expect(modulAktiv(klinik, "posten")).toBe(false);
  });

  it("branchenmoduleZusammen sperrt ungebuchte Pakete, fehlende Mitbestimmung und Nicht-Leitung", () => {
    const leer = branchenbestand({ pakete: [] }).mandanten[0];
    expect(branchenmoduleZusammen(leer, { ...leer, einstellungen: { ...leer.einstellungen, branchenmodule: { posten: { an: true } } } }, { person: "l1" }, true).grund).toBeTruthy();

    const alle = branchenbestand({ pakete: ["sicherheit", "pflege", "klinik", "industrie"] }).mandanten[0];
    // Planung darf keinen Modulschalter setzen (Feld wird auf den gespeicherten Stand zurückgesetzt).
    const plVersuch = branchenmoduleZusammen(alle, { ...alle, einstellungen: { ...alle.einstellungen, branchenmodule: { posten: { an: true } } } }, { person: "p1" }, false);
    expect(plVersuch.grund).toBeUndefined();
    expect(modulAktiv(plVersuch.mandant, "posten")).toBe(false);

    // Wachbuch ohne Mitbestimmung wird beim Einschalten abgewiesen; mit Bestätigung wird es wirksam.
    const wbOhne = branchenmoduleZusammen(alle, { ...alle, einstellungen: { ...alle.einstellungen, branchenmodule: { wachbuch: { an: true } } } }, { person: "l1" }, true);
    expect(wbOhne.grund).toMatch(/Mitbestimmung/);
    const wbMit = branchenmoduleZusammen(alle, {
      ...alle,
      einstellungen: { ...alle.einstellungen, branchenmodule: { wachbuch: { an: true, mitbestimmung: { grundlage: "BV Test", bestaetigt: true } } } },
    }, { person: "l1" }, true);
    expect(wbMit.grund).toBeUndefined();
    expect(modulAktiv(wbMit.mandant, "wachbuch")).toBe(true);
  });
});
