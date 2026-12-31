/* ==========================================================================
   WP-I7 — PLANVORSCHLAG: KONTROLLIERTE ÜBERNAHME, KERN (server/lib/engine/planer-uebernahme.mjs, Stufe 1)

   Reine Logik ohne Route und Oberfläche. Geprüft (nur synthetische Daten, Uhr fest, kein KI-Anteil):
   1. Basis-Fingerprint: stabil, nur der Hash, ändert sich mit Einteilung/Anheftung/Abwesenheit/Vorgabe/Schalter, nicht mit Protokoll.
   2. Rolle/Recht: nur Leitung/Planung (plan.edit.all), nie SV, BR, Beschäftigte, Kunde, Demo — Prüfen, Anwenden, Rückgängig.
   3. Planer-Freigabe: PLANER_AN AN (30.11.2026; Notschalter-Stelle im Code), Pause (auch unlesbar), Hauptschalter/Planer-Schalter aus oder unlesbar, Modus aus; automatisch
      ändert nichts an der Pflicht zur Bestätigung.
   4. Fingerprint-Abweichung, Eingaben (leer, doppelt, fremd, Monatsgrenze, Schaltjahr).
   5. Je Eintrag auf dem echten Stand (belegt, angeheftet, abwesend, harte Regel, keine Lücke, Dienst/Person unbekannt, nicht im Betrieb),
      atomar; Nachprüfung (Vorwärts).
   6. Anwenden: nur gezielte Schlüssel, Teil-Auswahl, Idempotenz, Protokoll ohne Person|Tag/Namen, Änderungseinträge, gleiche Zeitstempel.
   7. Rückgängig: genau die Vorwerte, zwischenzeitliche Änderung oder Anheftung lehnt ab, zweimal = bereits.
   8. Eingaben eingefroren, wirft nie, Quelltext-Leitplanken.

   Aufruf: npx vitest run pruefungen/intelligence-planer-uebernahme.test.js
   ========================================================================== */
import { describe, it, expect, beforeAll, afterAll, vi } from "vitest";
import { readFileSync } from "node:fs";
import { baueLeerenBetrieb } from "../server/lib/leerbetrieb.mjs";
import * as PL from "../server/lib/engine/planer.mjs";
import { PLANER_AGGREGATE_AN } from "../server/lib/engine/planeraggregate.mjs";
import { mitTagesdatum } from "../server/lib/engine/zeit.mjs";
import { vorschlagBasis, uebernahmePruefen, uebernahmeAnwenden, rueckgaengigPruefen, rueckgaengigAnwenden, patchAnwenden, darfUebernehmen,
  UEBERNAHME_PROTOKOLL, BASIS_OHNE_PERSONENFELDER } from "../server/lib/engine/planer-uebernahme.mjs";
import { mitteilungenErzeugen } from "../server/lib/mitteilungen.mjs";

/* Nur für den Zweig KI_PAUSIERT der Planer-Entscheidung (sonst immer die echte Funktion): globalThis.__kiCode setzt den Code. */
vi.mock("../server/lib/ki-steuerung.mjs", async (original) => {
  const o = await original();
  return { ...o, kiPlanerEntscheidung: (e) => (globalThis.__kiCode !== undefined ? globalThis.__kiCode : o.kiPlanerEntscheidung(e)) };
});

const T0 = "2026-11-27T10:00:00.000Z";
const HEUTE = "2026-11-27";
const YM = "2026-12";
const st = { am: T0, vonRolle: "leitung" };
const FREI = Object.freeze({ betrieb: { an: true, ...st }, betriebsratFrage: { antwort: "nein", ...st }, planerSchalter: { an: true, ...st } });
const LEIT = Object.freeze({ rolle: "leitung", demo: false, jetzt: T0, freigabe: true, bestaetigt: true });
const PLAN = Object.freeze({ rolle: "planer", demo: false, jetzt: T0, freigabe: true, bestaetigt: true });

beforeAll(() => { vi.useFakeTimers({ now: new Date("2031-05-05T12:00:00Z"), toFake: ["Date"] }); });   // Uhr bewusst weit weg: Zeit nur aus dem Kontext
afterAll(() => { vi.useRealTimers(); });

/** Kleiner Betrieb: leerer Betrieb HE, vier Personen, Frühdienst je Tag eine Person, Planer im Betrieb freigeschaltet (Knopfdruck). */
const klein = (steuerung = FREI) => {
  const m = baueLeerenBetrieb({ name: "T", branche: "pflege", email: "x@example.org", land: "HE", raum: "r" }).mandanten[0];
  m.personen = [1, 2, 3, 4].map((i) => ({ id: `p${i}`, vorname: "Vorname", nachname: `Zuname${i}`, eintritt: "2020-01-01", zugehoerigkeit: [{ einheitId: m.einheiten[0].id, ab: "2020-01-01" }], wochenstunden: 40, status: "aktiv", qualifikationen: [] }));
  m.dienstarten = m.dienstarten.map((d) => (d.id === "F" ? { ...d, mindest: { mo_do: 1, fr: 1, sa: 1, so: 1 } } : d));
  m.einstellungen = { ...m.einstellungen, kiSteuerung: structuredClone(steuerung) };
  return m;
};
/** Vorschlag des Planers (Knopfdruck) mit gespeicherter Basis. */
const vorschlagFuer = (m, ym = YM) => {
  const r = mitTagesdatum(HEUTE, () => PL.planerEinstieg(m, ym, { freigabe: true, knopf: true, zuege: 0, maxProPerson: 8, heute: HEUTE }));
  expect(r.status, r.grund).toBe("ok");
  expect(r.gesetzt.length).toBeGreaterThan(0);
  return { ...r, basis: vorschlagBasis(m, ym) };
};
/** Vorschlag mit eigener Auswahl (Gegenprobe der Prüfung je Eintrag: die Basis passt, der Eintrag nicht). */
const fremd = (m, gesetzt, ym = YM) => ({ status: "ok", ym, gesetzt, offen: [], basis: vorschlagBasis(m, ym) });
/** patchAnwenden mit Erfolgspflicht: der neue Stand. */
const anw = (m, p) => { const r = patchAnwenden(m, p); expect(r.ok, r.grund).toBe(true); return r.mandant; };
const tief = (o) => { if (o && typeof o === "object" && !Object.isFrozen(o)) { Object.freeze(o); for (const v of Object.values(o)) tief(v); } return o; };

describe("1. Basis-Fingerprint", () => {
  it("stabil (Schlüsselreihenfolge egal), nur der Hash, ohne Namen; null bei unlesbarer Eingabe", () => {
    const m = klein();
    const b = vorschlagBasis(m, YM);
    expect(b).toMatch(/^sha256:[0-9a-f]{64}$/);
    const umgedreht = { ...Object.fromEntries(Object.entries(m).reverse()), einstellungen: Object.fromEntries(Object.entries(m.einstellungen).reverse()) };
    expect(vorschlagBasis(umgedreht, YM)).toBe(b);
    expect(vorschlagBasis(structuredClone(m), YM)).toBe(b);
    expect(b).not.toContain("Zuname");
    for (const [x, ym] of [[null, YM], ["x", YM], [m, "2026-13"], [m, "26-12"], [m, null]]) expect(vorschlagBasis(x, ym)).toBe(null);
    expect(vorschlagBasis(m, "2027-01")).not.toBe(b);
  });
  it("ändert sich mit Einteilung (Monat und Fenster ± 31 Tage), Anheftung, Abwesenheit, Vorgabe, Schalter, Person; nicht mit Modulprotokoll, Mitteilungen oder fernen Tagen", () => {
    const m = klein();
    const b = vorschlagBasis(m, YM);
    const mit = (f) => { const x = structuredClone(m); f(x); return vorschlagBasis(x, YM); };
    const anders = {
      "Einteilung im Monat": (x) => { x.abweichungen["p1|2026-12-15"] = "S"; },
      "Einteilung im Fenster (Januar)": (x) => { x.abweichungen["p1|2027-01-10"] = "S"; },
      "Einteilung im Fenster (November)": (x) => { x.abweichungen["p1|2026-11-05"] = "S"; },
      "frei eingetragen": (x) => { x.abweichungen["p2|2026-12-03"] = "-"; },
      "Anheftung": (x) => { x.abweichungen["p1|2026-12-15"] = "-"; x.angeheftet = { "p1|2026-12-15": { am: T0, vonRolle: "leitung" } }; },
      "Anheftungen unlesbar": (x) => { x.angeheftet = "kaputt"; },
      "Abwesenheit": (x) => { x.abwesenheiten = [...x.abwesenheiten, { id: "a1", personId: "p2", art: "urlaub", von: "2026-12-20", bis: "2026-12-22" }]; },
      "Vorgabe": (x) => { x.vorgaben = [{ id: "v1", art: "x", staerke: "muss" }]; },
      "Planer-Schalter aus": (x) => { x.einstellungen.kiSteuerung.planerSchalter = { an: false, ...st }; },
      "Pause": (x) => { x.einstellungen.kiSteuerung.pause = { aktiv: true, ...st }; },
      "Mindestbesetzung": (x) => { x.dienstarten[0] = { ...x.dienstarten[0], mindest: { mo_do: 2, fr: 2, sa: 2, so: 2 } }; },
      "Qualifikation einer Person": (x) => { x.personen[0].qualifikationen = ["q"]; },
      "maxFolge": (x) => { x.einstellungen.maxFolge = 5; },
    };
    for (const [n, f] of Object.entries(anders)) expect(mit(f), n).not.toBe(b);
    const gleich = {
      "Modulprotokoll": (x) => { x.einstellungen.modulprotokoll = [{ modul: "anheften", art: "anheften-gesetzt", am: T0, von: "leitung", anzahl: 1 }]; },
      "Mitteilungen": (x) => { x.nachrichten = [{ id: "n1" }]; },
      "Einteilung weit weg": (x) => { x.abweichungen["p1|2027-03-15"] = "S"; },
      "Abwesenheit weit weg": (x) => { x.abwesenheiten = [{ id: "a2", personId: "p2", art: "urlaub", von: "2027-04-01", bis: "2027-04-02" }]; },
    };
    for (const [n, f] of Object.entries(gleich)) expect(mit(f), n).toBe(b);
  });
  it("T0 Basis-Projektion: regelrelevante Personenfelder ändern die Basis, Erreichbarkeit/Zustellung/Push/Kalender/Darstellung nicht", () => {
    const m = klein();
    m.personen[0] = { ...m.personen[0], email: "p1@example.invalid", telefon: "0000", pushSchluessel: { endpoint: "https://example.invalid/x" } };
    const b = vorschlagBasis(m, YM);
    const mit = (f) => { const x = structuredClone(m); f(x.personen[0], x); return vorschlagBasis(x, YM); };
    /* Felder, die Planer, Regeln, Besetzung oder Personentag lesen (Auswahl aus planungsreife.mjs, plan.mjs, einsatz.mjs, regelwerk.mjs). Seit der
       datensparsamen Planer-Projektion (v: 3) zählt nur die Positivliste PLANER_PERSONENFELDER: ein unbekanntes Feld, `wunschfrei` (von keinem
       Rechenweg gelesen) und die Lohn-/Bank-/Notizfelder ändern die Basis nicht mehr (pruefungen/intelligence-planer-projektion.test.js). */
    const anders = {
      wochenstunden: (p) => { p.wochenstunden = 30; }, qualifikationen: (p) => { p.qualifikationen = ["q"]; }, status: (p) => { p.status = "gesperrt"; },
      austritt: (p) => { p.austritt = "2026-12-15"; }, eintritt: (p) => { p.eintritt = "2026-12-02"; }, zugehoerigkeit: (p) => { p.zugehoerigkeit = []; },
      bereich: (p) => { p.bereich = "ALLE"; }, rolle: (p) => { p.rolle = "planer"; }, imSchichtdienst: (p) => { p.imSchichtdienst = false; },
      verfuegbarkeit: (p) => { p.verfuegbarkeit = { mo: false }; }, einschraenkungen: (p) => { p.einschraenkungen = ["nacht"]; },
      geburtsdatum: (p) => { p.geburtsdatum = "2010-01-01"; }, planungsregeln: (p) => { p.planungsregeln = [{ art: "x" }]; },
      schichtmodellZuordnungen: (p) => { p.schichtmodellZuordnungen = [{ id: "z", modellId: "m2" }]; },
      teilzeit: (p) => { p.teilzeit = true; }, springer: (p) => { p.springer = true; }, nachname: (p) => { p.nachname = "Anders"; },
      "Person dazu": (_, x) => { x.personen.push({ id: "p9" }); }, "Person weg": (_, x) => { x.personen.pop(); },
    };
    for (const [n, f] of Object.entries(anders)) expect(mit(f), n).not.toBe(b);
    for (const k of ["wunschfrei", "kuenftigesFeld", "iban", "steuerId", "sozialversicherung", "gehalt", "lohn", "notiz", "notizen", "personalnummer"])
      expect(mit((p) => { p[k] = `neu-${k}`; }), `${k} gesetzt`).toBe(b);
    for (const k of BASIS_OHNE_PERSONENFELDER) {
      expect(mit((p) => { p[k] = `neu-${k}`; }), `${k} gesetzt`).toBe(b);
      expect(mit((p) => { delete p[k]; p[k] = { x: 1 }; }), `${k} als Objekt`).toBe(b);
    }
    expect(mit((p) => { delete p.email; delete p.telefon; delete p.pushSchluessel; }), "Kontakt entfernt").toBe(b);
    /* Der echte Schreibweg einer Push-Anmeldung (mitteilungen.mjs macht daraus den Merker true) verbraucht keinen Vorschlag. */
    const neu = mitteilungenErzeugen(m, { ...m, personen: m.personen.map((p, i) => (i === 0 ? { ...p, pushSchluessel: { endpoint: "https://example.invalid/y" } } : p)) }, "p1");
    expect(neu.personen[0].pushSchluessel).toBe(true);
    expect(vorschlagBasis(neu, YM)).toBe(b);
    /* Unlesbare Personenliste bleibt im Fingerprint (nicht projiziert). */
    expect(vorschlagBasis({ ...m, personen: "kaputt" }, YM)).not.toBe(vorschlagBasis({ ...m, personen: "anders" }, YM));
    expect(vorschlagBasis({ ...m, personen: [null, 3] }, YM)).not.toBe(vorschlagBasis({ ...m, personen: [null, 4] }, YM));
  });
  it("T0 Leitplanke: kein ausgeschlossenes Personenfeld wird von einer Regel gelesen (Importbaum von Planer, Übernahme, Verbessern, Erfüllungsbericht)", () => {
    const wurzel = new URL("../", import.meta.url);
    const start = ["server/lib/engine/planer.mjs", "server/lib/engine/planer-uebernahme.mjs", "server/lib/engine/planer-verbessern.mjs", "server/lib/engine/erfuellungsbericht.mjs"];
    /* Sicht, Schreibrecht, Mitteilungen und Aufbewahrung lesen sie (dafür sind sie da) — keine Regel. */
    const OHNE_REGEL = new Set(["server/lib/sicht.mjs", "server/lib/rechte.mjs", "server/lib/mitteilungen.mjs", "server/lib/aufbewahrung.mjs"]);
    const gesehen = new Set();
    const offen = [...start];
    while (offen.length) {
      const f = /** @type {string} */ (offen.pop());
      if (gesehen.has(f)) continue;
      gesehen.add(f);
      const t = readFileSync(new URL(f, wurzel), "utf8");
      for (const x of t.matchAll(/(?:import|export)[^"';]*?from\s*["'](\.{1,2}\/[^"']+)["']/g)) offen.push(new URL(x[1], new URL(f, wurzel)).href.slice(wurzel.href.length));
    }
    expect(gesehen.size).toBeGreaterThan(30);
    /* Bekannte Namensgleichheiten ohne Personenbezug: „notfall“ ist dort ein Abweichungsgrund der Zeitbestätigung (ABWEICHUNG_GRUENDE);
       „anschrift“ in teilweg.mjs (NUR_SERVER) ist das gesperrte Betriebsfeld (wie „notiz“ in W20-R).
       „zustellung“ in zustellregeln.mjs (transitiv via rechte.mjs -> ausfallkette.mjs) prüft nur Kanal-Opt-out für Benachrichtigungen.
       „tour“ in branchenmodule.mjs/modul-tourenplan.mjs (BE-12 ambulante_pflege) bezeichnet eine Pflegetour/Versorgungstour, nicht person.tour. */
    const KEIN_PERSONENFELD = new Set([
      "server/lib/bestaetigungen.mjs: notfall",
      "server/lib/teilweg.mjs: anschrift",
      "server/lib/zustellregeln.mjs: zustellung",
      "server/lib/branchenmodule.mjs: tour",
      "server/lib/modul-tourenplan.mjs: tour",
    ]);
    const treffer = [];
    for (const f of [...gesehen].filter((x) => !OHNE_REGEL.has(x))) {
      let t = readFileSync(new URL(f, wurzel), "utf8").replace(/\/\*[\s\S]*?\*\//g, "").replace(/\/\/.*$/gm, "");
      if (f === "server/lib/engine/planer-uebernahme.mjs") t = t.slice(0, t.indexOf("export const BASIS_OHNE_PERSONENFELDER")) + t.slice(t.indexOf("]);", t.indexOf("export const BASIS_OHNE_PERSONENFELDER")));
      for (const k of BASIS_OHNE_PERSONENFELDER) if (new RegExp(`\\.${k}\\b|["'\`]${k}["'\`]|\\b${k}\\s*:`).test(t) && !KEIN_PERSONENFELD.has(`${f}: ${k}`)) treffer.push(`${f}: ${k}`);
    }
    expect(treffer).toEqual([]);
    expect(gesehen.has("server/lib/engine/planer-uebernahme.mjs") && gesehen.has("server/lib/regelwerk.mjs") && gesehen.has("server/lib/engine/einsatz.mjs")).toBe(true);
  });
});

describe("2. Rolle und Recht", () => {
  const ROT = { Schichtverantwortung: { rolle: "subplaner" }, Betriebsrat: { rolle: "betriebsrat" }, Beschaeftigte: { rolle: "mitarbeiter" }, Kunde: { rolle: "kunde" },
    "Demo Leitung": { rolle: "leitung", demo: true }, "Demo Planung": { rolle: "planer", demo: true }, Betreiber: { rolle: "betreiber" }, unbekannt: { rolle: "chef" }, ohne: {} };
  it("nur Leitung und Planung; alle anderen und Demo nie — Prüfen, Anwenden, Rückgängig prüfen und anwenden", () => {
    const m = klein();
    const v = vorschlagFuer(m);
    const ok = uebernahmeAnwenden(m, YM, v, v.gesetzt.slice(0, 2), LEIT);
    expect(ok.ok).toBe(true);
    expect(uebernahmePruefen(m, YM, v, v.gesetzt.slice(0, 2), PLAN).ok).toBe(true);
    const m2 = anw(m, ok.patch);
    for (const [n, k] of Object.entries(ROT)) {
      const kontext = { demo: false, ...k, jetzt: T0, freigabe: true, bestaetigt: true };
      expect(darfUebernehmen(kontext), n).toBe(false);
      expect(uebernahmePruefen(m, YM, v, v.gesetzt, kontext), n).toEqual({ ok: false, grund: "keine-berechtigung" });
      expect(uebernahmeAnwenden(m, YM, v, v.gesetzt, kontext), n).toEqual({ ok: false, grund: "keine-berechtigung" });
      expect(rueckgaengigPruefen(m2, YM, ok.rueckgaengig, kontext), n).toEqual({ ok: false, grund: "keine-berechtigung" });
      expect(rueckgaengigAnwenden(m2, YM, ok.rueckgaengig, kontext), n).toEqual({ ok: false, grund: "keine-berechtigung" });
    }
    for (const k of [null, undefined, "leitung", 5, { rolle: ["leitung"] }]) expect(uebernahmeAnwenden(m, YM, v, v.gesetzt, k).grund).toBe("keine-berechtigung");
  });
});

describe("3. Planer-Freigabe, Schalter, Pause, Modus, Bestätigung", () => {
  it("PLANER_AN und PLANER_AGGREGATE_AN sind AN (Betreiberauftrag 30.11.2026): ein Wert von `freigabe` je Aufruf ändert nichts; der Notschalter bleibt im Code", () => {
    expect(PL.PLANER_AN).toBe(true);
    expect(PLANER_AGGREGATE_AN).toBe(true);
    const m = klein();
    const v = vorschlagFuer(m);
    const soll = uebernahmePruefen(m, YM, v, v.gesetzt, { ...LEIT, freigabe: true });
    expect(soll.grund).not.toBe("planer-nicht-freigegeben");
    const sollAn = uebernahmeAnwenden(m, YM, v, v.gesetzt, { ...LEIT, freigabe: true });
    for (const f of [undefined, false, "ja", 1]) {
      const k = { ...LEIT, freigabe: f };
      expect(uebernahmePruefen(m, YM, v, v.gesetzt, k), String(f)).toEqual(soll);
      expect(uebernahmeAnwenden(m, YM, v, v.gesetzt, k).grund, String(f)).toBe(sollAn.grund);
    }
    /* Notschalter (Konstante false): dieselbe Stelle wie bisher, vor jeder anderen Prüfung des Betriebs. */
    const q = readFileSync(new URL("../server/lib/engine/planer-uebernahme.mjs", import.meta.url), "utf8");
    expect(q).toContain('if (!(PLANER_AN || kontext.freigabe === true)) return "planer-nicht-freigegeben";');
  });
  it("Pause (gestempelt, ungestempelt), unlesbare Steuerung, Hauptschalter/Frage/Planer-Schalter aus oder unlesbar, Modus aus: ehrliche Kennung, nichts übernommen", () => {
    const m0 = klein();
    const v = vorschlagFuer(m0);
    const fall = (k) => { const m = { ...m0, einstellungen: { ...m0.einstellungen, kiSteuerung: k } }; return uebernahmeAnwenden(m, YM, { ...v, basis: vorschlagBasis(m, YM) }, v.gesetzt, LEIT); };
    const ohne = (f) => { const k = structuredClone(FREI); delete k[f]; return k; };
    const erwartet = [
      ["Pause gestempelt", { ...structuredClone(FREI), pause: { aktiv: true, ...st } }, "planer-pausiert"],
      ["Pause ungestempelt (unlesbar)", { ...structuredClone(FREI), pause: { aktiv: true } }, "planer-pausiert"],
      ["Steuerung kein Objekt", "kaputt", "planer-pausiert"], ["Steuerung Liste", [], "planer-pausiert"], ["Steuerung null", null, "planer-pausiert"],
      ["Hauptschalter fehlt", ohne("betrieb"), "planer-im-betrieb-aus"], ["Frage offen", ohne("betriebsratFrage"), "planer-im-betrieb-aus"],
      ["Planer-Schalter fehlt", ohne("planerSchalter"), "planer-im-betrieb-aus"], ["Planer-Schalter aus", { ...structuredClone(FREI), planerSchalter: { an: false, ...st } }, "planer-im-betrieb-aus"],
      ["Planer-Schalter ungestempelt", { ...structuredClone(FREI), planerSchalter: { an: true } }, "planer-im-betrieb-aus"],
      ["Planer-Schalter Text", { ...structuredClone(FREI), planerSchalter: { an: "true", ...st } }, "planer-im-betrieb-aus"],
      ["Modus aus", { ...structuredClone(FREI), planerModus: { modus: "aus", ...st } }, "planer-im-betrieb-aus"],
      ["Modus unbekannt", { ...structuredClone(FREI), planerModus: { modus: "immer", ...st } }, "planer-im-betrieb-aus"],
    ];
    for (const [n, k, g] of erwartet) expect(fall(k), n).toEqual({ ok: false, grund: g });
  });
  it("keine Auto-Übernahme: auch im Modus automatisch nur mit bestaetigt === true", () => {
    const m = klein({ ...structuredClone(FREI), planerModus: { modus: "automatisch", ...st } });
    const v = vorschlagFuer(m);
    for (const b of [undefined, false, "true", 1]) expect(uebernahmeAnwenden(m, YM, v, v.gesetzt, { ...LEIT, bestaetigt: b }), String(b)).toEqual({ ok: false, grund: "bestaetigung-fehlt" });
    expect(uebernahmeAnwenden(m, YM, v, v.gesetzt, LEIT).ok).toBe(true);
    /* Prüfen allein ist keine Übernahme (für die Vorschau) und braucht die Bestätigung nicht. */
    expect(uebernahmePruefen(m, YM, v, v.gesetzt, { ...LEIT, bestaetigt: false }).ok).toBe(true);
  });
});

describe("4. Fingerprint-Abweichung und Eingaben", () => {
  it("seit dem Vorschlag geändert (Einteilung, Anheftung, Abwesenheit, Vorgabe): nichts übernommen", () => {
    const m = klein();
    const v = vorschlagFuer(m);
    const aus = (f) => { const x = structuredClone(m); f(x); return uebernahmeAnwenden(x, YM, v, v.gesetzt, LEIT); };
    expect(aus((x) => { x.abweichungen["p1|2026-12-30"] = "S"; })).toEqual({ ok: false, grund: "seit-vorschlag-geaendert" });
    expect(aus((x) => { x.abweichungen["p2|2026-12-29"] = "-"; x.angeheftet = { "p2|2026-12-29": { am: T0, vonRolle: "leitung" } }; })).toEqual({ ok: false, grund: "seit-vorschlag-geaendert" });
    expect(aus((x) => { x.abwesenheiten = [{ id: "a1", personId: "p4", art: "krank", von: "2026-12-28", bis: "2026-12-28" }]; })).toEqual({ ok: false, grund: "seit-vorschlag-geaendert" });
    expect(aus((x) => { x.vorgaben = [{ id: "v1", staerke: "muss" }]; })).toEqual({ ok: false, grund: "seit-vorschlag-geaendert" });
    expect(uebernahmeAnwenden(m, YM, { ...v, basis: undefined }, v.gesetzt, LEIT).grund).toBe("vorschlag-ohne-basis");
    expect(uebernahmeAnwenden(m, YM, { ...v, basis: "sha256:00" }, v.gesetzt, LEIT).grund).toBe("seit-vorschlag-geaendert");
  });
  it("leere, doppelte, fremde, monatsfremde und ungültige Auswahl; Vorschlag anderen Monats oder nicht ok", () => {
    const m = klein();
    const v = vorschlagFuer(m);
    const g = v.gesetzt[0];
    const fall = (auswahl, vx = v) => uebernahmeAnwenden(m, YM, vx, auswahl, LEIT).grund;
    expect(fall([])).toBe("auswahl-leer");
    expect(fall(null)).toBe("auswahl-ungueltig");
    expect(fall([g, { ...g }])).toBe("auswahl-doppelt");
    expect(fall([{ ...g, dienstId: "S" }])).toBe("auswahl-nicht-im-vorschlag");
    expect(fall([{ ...g, datum: "2027-01-01" }]), "Monatswechsel").toBe("auswahl-ungueltig");
    expect(fall([{ ...g, datum: "2026-12-32" }])).toBe("auswahl-ungueltig");
    expect(fall([{ ...g, personId: "a|b" }])).toBe("auswahl-ungueltig");
    expect(fall([g], { ...v, ym: "2027-01" })).toBe("vorschlag-ungueltig");
    expect(fall([g], { ...v, status: "aus" })).toBe("vorschlag-ungueltig");
    expect(fall([g], "kaputt")).toBe("vorschlag-ungueltig");
    expect(uebernahmeAnwenden(m, "2026-13", v, [g], LEIT).grund).toBe("monat-ungueltig");
    expect(uebernahmeAnwenden(m, YM, v, [g], { ...LEIT, jetzt: "gestern" }).grund).toBe("zeit-ungueltig");
    expect(uebernahmeAnwenden(m, YM, v, [g], { ...LEIT, jetzt: undefined }).grund).toBe("zeit-ungueltig");
  });
});

describe("5. Je Eintrag auf dem echten aktuellen Stand, atomar", () => {
  /** Stand mit vorbereiteten Hindernissen; die Basis passt (Vorschlag „frisch“), die Einträge nicht. */
  const hindernisse = () => {
    const m = klein();
    m.abweichungen["p1|2026-12-10"] = "S";                                  // belegt
    m.abweichungen["p3|2026-12-12"] = "-";                                  // angeheftet (frei bleibt frei)
    m.angeheftet = { "p3|2026-12-12": { am: T0, vonRolle: "leitung" } };
    m.abwesenheiten = [{ id: "a1", personId: "p2", art: "urlaub", von: "2026-12-11", bis: "2026-12-12" }];
    m.abweichungen["p4|2026-12-14"] = "N";                                  // Nachtdienst, danach Frühdienst: Ruhezeit
    m.abweichungen["p2|2026-12-20"] = "F";                                  // Frühdienst am 20. besetzt
    m.personen.push({ id: "p5", vorname: "Vorname", nachname: "Zuname5", eintritt: "2020-01-01", austritt: "2026-11-30", zugehoerigkeit: [{ einheitId: m.einheiten[0].id, ab: "2020-01-01" }], wochenstunden: 40, status: "aktiv", qualifikationen: [] });
    return m;
  };
  const GUT = { personId: "p1", datum: "2026-12-02", dienstId: "F" };
  it("je Hindernis die Kennung; ein einziger Fehler lehnt alles ab, nur Indizes und Kennungen", () => {
    const m = hindernisse();
    const faelle = [
      [{ personId: "p1", datum: "2026-12-10", dienstId: "F" }, "schluessel-belegt"],
      [{ personId: "p3", datum: "2026-12-12", dienstId: "F" }, "angeheftet"],
      [{ personId: "p2", datum: "2026-12-11", dienstId: "F" }, "abwesend"],
      [{ personId: "p4", datum: "2026-12-15", dienstId: "F" }, "regel"],
      [{ personId: "p3", datum: "2026-12-20", dienstId: "F" }, "keine-luecke"],
      [{ personId: "p1", datum: "2026-12-03", dienstId: "X" }, "dienst-unbekannt"],
      [{ personId: "p9", datum: "2026-12-03", dienstId: "F" }, "person-unbekannt"],
      [{ personId: "p5", datum: "2026-12-03", dienstId: "F" }, "nicht-im-dienst"],
    ];
    expect(uebernahmeAnwenden(m, YM, fremd(m, [GUT]), [GUT], LEIT).ok, "Gegenprobe: der gute Eintrag allein geht").toBe(true);
    for (const [e, grund] of faelle) {
      const r = uebernahmeAnwenden(m, YM, fremd(m, [GUT, e]), [GUT, e], LEIT);
      expect(r.ok, grund).toBe(false);
      expect(r.grund, grund).toBe("eintrag-abgelehnt");
      expect(r.abgelehnt.map((x) => [x.index, x.grund]), grund).toEqual([[1, grund]]);
      expect(r).not.toHaveProperty("patch");
      expect(JSON.stringify(r), grund).not.toMatch(/p\d\|/);
    }
    const regel = uebernahmePruefen(m, YM, fremd(m, [faelle[3][0]]), [faelle[3][0]], LEIT);
    expect(regel.abgelehnt[0].regeln.some((x) => /ruhezeit/i.test(x)), JSON.stringify(regel)).toBe(true);
    /* Alle zugleich: jeder einzeln benannt. */
    const alle = faelle.map(([e]) => e);
    const r = uebernahmePruefen(m, YM, fremd(m, alle), alle, LEIT);
    expect(r.abgelehnt.map((x) => x.grund)).toEqual(faelle.map(([, g]) => g));
  });
  it("unlesbare Anheftungen: nichts übernommen", () => {
    const m = klein();
    m.angeheftet = { kaputt: true };
    expect(uebernahmeAnwenden(m, YM, fremd(m, [GUT]), [GUT], LEIT)).toEqual({ ok: false, grund: "anheftungen-unlesbar" });
  });
  it("Nachprüfung über die ganze Auswahl: Vorwärts (Dienste in Folge an späteren Tagen) lehnt ab, obwohl der Tag selbst besteht", () => {
    const m = klein();
    for (let i = 3; i <= 8; i++) m.abweichungen[`p1|2026-12-0${i}`] = "F";   // sechs Frühdienste ab dem 3.; maxFolge 6
    const e = { personId: "p1", datum: "2026-12-02", dienstId: "F" };
    const r = uebernahmeAnwenden(m, YM, fremd(m, [e]), [e], LEIT);
    expect(r).toEqual({ ok: false, grund: "nachpruefung-nicht-bestanden", abgelehnt: [] });
  });
});

describe("6. Anwenden: Patch, Teil-Auswahl, Idempotenz, Protokoll, Änderungen", () => {
  it("Teil-Auswahl: der Patch enthält genau die gewählten Schlüssel; übrige Einteilungen, Anheftungen und Abwesenheiten bleiben", () => {
    const m = klein();
    m.abweichungen["p1|2027-02-01"] = "S";
    m.abweichungen["p2|2026-12-31"] = "-";
    const v = vorschlagFuer(m);
    const auswahl = [v.gesetzt[0], v.gesetzt[2]];
    const r = uebernahmeAnwenden(m, YM, v, auswahl, PLAN);
    expect(r.ok).toBe(true);
    expect(r.patch).toEqual({ abweichungen: Object.fromEntries(auswahl.map((g) => [`${g.personId}|${g.datum}`, g.dienstId])) });
    expect(Object.keys(r)).toEqual(["ok", "patch", "rueckgaengig", "protokoll", "aenderungen", "mitteilungen"]);
    const m2 = anw(m, r.patch);
    const erwartet = { ...m.abweichungen }; for (const g of auswahl) erwartet[`${g.personId}|${g.datum}`] = g.dienstId;
    expect(m2.abweichungen).toEqual(erwartet);
    expect(m2.abweichungen["p1|2027-02-01"]).toBe("S");
    expect({ ...m2, abweichungen: m.abweichungen }).toEqual(m);
    /* Nicht gewählte Vorschläge sind nicht übernommen. */
    for (const g of v.gesetzt.filter((x) => !auswahl.includes(x))) expect(m2.abweichungen[`${g.personId}|${g.datum}`]).toBeUndefined();
  });
  it("Idempotenz: dieselbe Übernahme zweimal = bereits übernommen; überlappend = Abweichung; nie doppelt", () => {
    const m = klein();
    const v = vorschlagFuer(m);
    const r = uebernahmeAnwenden(m, YM, v, v.gesetzt.slice(0, 3), LEIT);
    const m2 = anw(m, r.patch);
    expect(uebernahmeAnwenden(m2, YM, v, v.gesetzt.slice(0, 3), LEIT)).toEqual({ ok: false, grund: "bereits-uebernommen" });
    expect(uebernahmeAnwenden(m2, YM, v, v.gesetzt.slice(0, 1), LEIT)).toEqual({ ok: false, grund: "bereits-uebernommen" });
    expect(uebernahmeAnwenden(m2, YM, v, v.gesetzt.slice(2, 5), LEIT)).toEqual({ ok: false, grund: "seit-vorschlag-geaendert" });
    expect(uebernahmeAnwenden(m2, YM, v, v.gesetzt.slice(3, 5), LEIT), "auch der Rest des alten Vorschlags nicht").toEqual({ ok: false, grund: "seit-vorschlag-geaendert" });
  });
  it("Protokoll: Art, Anzahl, Zeitraum, Rolle, Zeit — kein Person|Tag, keine Kennung, kein Name; Mitteilungen nur als Hinweis", () => {
    const m0 = klein();
    const v = vorschlagFuer(m0);
    /* Planfreigabe des Monats (nach dem Vorschlag; gehört nicht zur Basis): nur der Hinweis ändert sich. */
    const m = { ...m0, freigaben: { [YM]: { am: T0 } } };
    const r = uebernahmeAnwenden(m, YM, v, v.gesetzt, LEIT);
    expect(r.ok).toBe(true);
    const tage = v.gesetzt.map((g) => g.datum).sort();
    expect(r.protokoll).toEqual({ modul: "planer", art: UEBERNAHME_PROTOKOLL.uebernommen, am: T0, von: "leitung", anzahl: v.gesetzt.length, zeitraum: { von: tage[0], bis: tage[tage.length - 1] } });
    expect(r.protokoll.art).toBe("planer-uebernommen");
    const text = JSON.stringify(r.protokoll) + JSON.stringify(r.mitteilungen);
    for (const p of m.personen) { expect(text).not.toContain(p.nachname); expect(text).not.toContain(`"${p.id}`); }
    expect(text).not.toMatch(/\|/);
    expect(r.mitteilungen).toEqual({ versandt: false, planFreigegeben: true, betroffenePersonen: new Set(v.gesetzt.map((g) => g.personId)).size });
    expect(uebernahmeAnwenden(klein(), YM, vorschlagFuer(klein()), vorschlagFuer(klein()).gesetzt, LEIT).mitteilungen.planFreigegeben).toBe(false);
  });
  it("Änderungseinträge wie uebernehmeVorschlag (von „-“, nach, Vorlauf, Zeit de-DE) mit stabiler Kennung; gleiche Zeitstempel kollidieren nicht", () => {
    const m = klein();
    const v = vorschlagFuer(m);
    const r = uebernahmeAnwenden(m, YM, v, v.gesetzt.slice(0, 2), LEIT);
    const g = v.gesetzt[0];
    expect(r.aenderungen[0]).toMatchObject({ personId: g.personId, datum: g.datum, von: "-", nach: g.dienstId, quelle: "planer",
      zeit: new Date(T0).toLocaleString("de-DE", { timeZone: "Europe/Berlin" }), vorlauf: Math.round((Date.parse(`${g.datum}T00:00:00Z`) - Date.parse(`${HEUTE}T00:00:00Z`)) / 864e5) });
    expect(r.aenderungen[0].id).toMatch(/^c-pu-[0-9a-f]{16}$/);
    /* deterministisch: gleiche Eingabe, gleiches Ergebnis */
    expect(uebernahmeAnwenden(m, YM, v, v.gesetzt.slice(0, 2), LEIT)).toEqual(r);
    /* andere Auswahl mit derselben Zeit: andere Kennungen */
    const r2 = uebernahmeAnwenden(m, YM, v, v.gesetzt.slice(2, 4), LEIT);
    const ids = [...r.aenderungen, ...r2.aenderungen].map((x) => x.id);
    expect(new Set(ids).size).toBe(ids.length);
  });
  it("Jahreswechsel und Schaltjahr: 31.12. mit Januar im Fenster; 29.2.2028 übernehmbar, 29.2.2027 ungültig", () => {
    const m = klein();
    const v = vorschlagFuer(m);
    const silvester = v.gesetzt.filter((g) => g.datum === "2026-12-31");
    expect(silvester.length).toBe(1);
    const r = uebernahmeAnwenden(m, YM, v, silvester, LEIT);
    expect(r.ok).toBe(true);
    expect(r.aenderungen[0].vorlauf).toBe(34);
    expect(r.protokoll.zeitraum).toEqual({ von: "2026-12-31", bis: "2026-12-31" });
    const s = klein();
    const v28 = vorschlagFuer(s, "2028-02");
    const schalt = v28.gesetzt.filter((g) => g.datum === "2028-02-29");
    expect(schalt.length).toBe(1);
    const r28 = uebernahmeAnwenden(s, "2028-02", v28, schalt, LEIT);
    expect(r28.ok).toBe(true);
    expect(Object.keys(r28.patch.abweichungen)).toEqual([`${schalt[0].personId}|2028-02-29`]);
    const v27 = { ...fremd(s, [{ ...schalt[0], datum: "2027-02-29" }], "2027-02") };
    expect(uebernahmeAnwenden(s, "2027-02", v27, [{ ...schalt[0], datum: "2027-02-29" }], LEIT).grund).toBe("auswahl-ungueltig");
  });
});

describe("7. Rückgängig", () => {
  /** Ein Tag mit „frei“ im Bestand, den der Planer füllt: der Vorwert ist „-“. */
  const ausgangslage = () => {
    const m = klein();
    m.abweichungen["p1|2026-12-01"] = "-";
    m.abweichungen["p2|2026-12-01"] = "-";
    m.abweichungen["p4|2026-12-01"] = "-";
    const v = vorschlagFuer(m);
    const r = uebernahmeAnwenden(m, YM, v, v.gesetzt.slice(0, 4), LEIT);
    expect(r.ok).toBe(true);
    return { m, v, r, m2: anw(m, r.patch) };
  };
  it("stellt genau die Vorwerte wieder her (auch „-“ und fehlende Schlüssel); zweites Mal = bereits", () => {
    const { m, r, m2 } = ausgangslage();
    expect(r.rueckgaengig.eintraege.some((e) => e.vorher === "-") || r.rueckgaengig.eintraege.some((e) => e.vorher === null)).toBe(true);
    expect(rueckgaengigAnwenden(m2, YM, r.rueckgaengig, { ...LEIT, bestaetigt: false })).toEqual({ ok: false, grund: "bestaetigung-fehlt" });
    const u = rueckgaengigAnwenden(m2, YM, r.rueckgaengig, PLAN);
    expect(u.ok).toBe(true);
    expect(Object.keys(u.patch.abweichungen).sort()).toEqual(Object.keys(r.patch.abweichungen).sort());
    const m3 = anw(m2, u.patch);
    expect(m3.abweichungen).toEqual(m.abweichungen);
    expect(u.protokoll).toMatchObject({ modul: "planer", art: "planer-rueckgaengig", anzahl: 4, von: "planer", am: T0 });
    expect(JSON.stringify(u.protokoll)).not.toMatch(/\||Zuname/);
    expect(u.aenderungen.every((a) => a.quelle === "planer-rueckgaengig" && a.von !== undefined && a.nach !== undefined)).toBe(true);
    expect(rueckgaengigAnwenden(m3, YM, r.rueckgaengig, PLAN)).toEqual({ ok: false, grund: "bereits-rueckgaengig" });
  });
  it("zwischenzeitlich geändert oder angeheftet: ganze Rücknahme abgelehnt, nichts gelöst", () => {
    const { r, m2 } = ausgangslage();
    const k0 = r.rueckgaengig.eintraege[1].schluessel;
    const geaendert = { ...m2, abweichungen: { ...m2.abweichungen, [k0]: "S" } };
    expect(rueckgaengigAnwenden(geaendert, YM, r.rueckgaengig, LEIT)).toEqual({ ok: false, grund: "eintrag-abgelehnt", abgelehnt: [{ index: 1, grund: "seit-uebernahme-geaendert" }] });
    const entfernt = { ...m2, abweichungen: { ...m2.abweichungen } }; delete entfernt.abweichungen[k0];
    expect(rueckgaengigAnwenden(entfernt, YM, r.rueckgaengig, LEIT).abgelehnt).toEqual([{ index: 1, grund: "seit-uebernahme-geaendert" }]);
    const angeheftet = { ...m2, angeheftet: { [k0]: { am: T0, vonRolle: "leitung" } } };
    expect(rueckgaengigAnwenden(angeheftet, YM, r.rueckgaengig, LEIT)).toEqual({ ok: false, grund: "eintrag-abgelehnt", abgelehnt: [{ index: 1, grund: "angeheftet" }] });
    expect(rueckgaengigAnwenden({ ...m2, angeheftet: [] }, YM, r.rueckgaengig, LEIT).grund).toBe("anheftungen-unlesbar");
  });
  it("ungültige Rückgängig-Daten: abgelehnt", () => {
    const { r, m2 } = ausgangslage();
    const rg = r.rueckgaengig;
    for (const x of [null, "x", { ...rg, ym: "2027-01" }, { ...rg, art: "anders" }, { ...rg, eintraege: [] },
      { ...rg, eintraege: [{ ...rg.eintraege[0], schluessel: "p1|2027-01-01" }] }, { ...rg, eintraege: [rg.eintraege[0], rg.eintraege[0]] },
      { ...rg, eintraege: [{ ...rg.eintraege[0], nachher: { x: 1 } }] }, { ...rg, eintraege: [{ ...rg.eintraege[0], vorher: { x: 1 } }] }])
      expect(rueckgaengigAnwenden(m2, YM, x, LEIT).grund, JSON.stringify(x)).toBe("rueckgaengig-ungueltig");
  });
});

describe("8. Eingefroren, wirft nie, Leitplanken im Quelltext", () => {
  it("tief eingefrorene Eingaben: Prüfen, Anwenden, Rückgängig laufen und verändern nichts", () => {
    const m = klein();
    const v = vorschlagFuer(m);
    const vorher = structuredClone(m);
    tief(m); tief(v);
    const auswahl = tief(v.gesetzt.slice(0, 3));
    const k = tief({ ...LEIT });
    expect(uebernahmePruefen(m, YM, v, auswahl, k).ok).toBe(true);
    const r = uebernahmeAnwenden(m, YM, v, auswahl, k);
    expect(r.ok).toBe(true);
    tief(r);
    const m2 = tief(anw(m, r.patch));
    expect(rueckgaengigAnwenden(m2, YM, r.rueckgaengig, k).ok).toBe(true);
    expect(m).toEqual(vorher);
  });
  it("wirft nie: unsinnige Eingaben und eine werfende Eingabe ergeben ok: false", () => {
    const m = klein();
    const v = vorschlagFuer(m);
    const boese = new Proxy({}, { get() { throw new Error("boese"); }, ownKeys() { throw new Error("boese"); } });
    for (const args of [[null, YM, v, v.gesetzt, LEIT], [m, YM, null, null, LEIT], [boese, YM, v, v.gesetzt, LEIT], [m, YM, boese, v.gesetzt, LEIT], [m, YM, v, boese, LEIT], [m, YM, v, [boese], LEIT]]) {
      expect(() => uebernahmeAnwenden(...args)).not.toThrow();
      expect(uebernahmeAnwenden(...args).ok).toBe(false);
      expect(uebernahmePruefen(...args).ok).toBe(false);
    }
    expect(rueckgaengigAnwenden(boese, YM, boese, LEIT).ok).toBe(false);
    expect(vorschlagBasis(boese, YM)).toBe(null);
  });
  it("Quelltext: kein Weg über anheftenZusammen, keine Uhr, kein Zufall, Schalter unverändert; nichts verdrahtet", () => {
    const q = readFileSync(new URL("../server/lib/engine/planer-uebernahme.mjs", import.meta.url), "utf8");
    const code = q.replace(/\/\*[\s\S]*?\*\//g, "").replace(/\/\/.*$/gm, "");
    for (const x of ["anheftenZusammen", "Math.random", "Date.now", "new Date()", "PLANER_AN =", "zusammenfuehren"]) expect(code, x).not.toContain(x);
    expect(PL.PLANER_AN).toBe(true);
    for (const f of ["server/routes", "server/index.mjs", "src/App.jsx", "src/app/aktionen/assistenz.js", "server/lib/rechte.mjs"]) {
      let t = "";
      try { t = readFileSync(new URL(`../${f}`, import.meta.url), "utf8"); } catch { t = ""; }
      expect(t, f).not.toContain("planer-uebernahme");
    }
  });
});

describe("9. Review #612: rückwirkend, abgeschlossen, Rohstand, Sichten, Rückgängig-Daten, Demo, Patch", () => {
  const um = (jetzt, k = LEIT) => ({ ...k, jetzt });
  const addTag = (t, n) => { const x = new Date(`${t}T00:00:00Z`); x.setUTCDate(x.getUTCDate() + n); return x.toISOString().slice(0, 10); };
  it("B-1 vergangen: Tage vor dem heutigen Betriebstag (Europe/Berlin) abgelehnt, heute nicht; Monatswechsel über Mitternacht Berlin", () => {
    const m = klein();
    const v = vorschlagFuer(m);
    const tag = (d) => v.gesetzt.filter((g) => g.datum === d);
    const r = uebernahmeAnwenden(m, YM, v, [...tag("2026-12-09"), ...tag("2026-12-10")], um("2026-12-10T10:00:00.000Z"));
    expect(r).toEqual({ ok: false, grund: "eintrag-abgelehnt", abgelehnt: [{ index: 0, grund: "vergangen" }] });
    expect(uebernahmeAnwenden(m, YM, v, tag("2026-12-10"), um("2026-12-10T10:00:00.000Z")).ok, "heute ist nicht vergangen").toBe(true);
    /* 31.12. 23:30 UTC ist in Berlin schon der 1.1.: Silvester vergangen. 22:59 UTC: noch Silvester. */
    expect(uebernahmeAnwenden(m, YM, v, tag("2026-12-31"), um("2026-12-31T23:30:00.000Z")).abgelehnt).toEqual([{ index: 0, grund: "vergangen" }]);
    expect(uebernahmeAnwenden(m, YM, v, tag("2026-12-31"), um("2026-12-31T22:59:00.000Z")).ok).toBe(true);
  });
  it("B-1 Schaltjahr: 29.2.2028 bis 23:59 Berlin übernehmbar, danach vergangen", () => {
    const s = klein();
    const v = vorschlagFuer(s, "2028-02");
    const schalt = v.gesetzt.filter((g) => g.datum === "2028-02-29");
    expect(uebernahmeAnwenden(s, "2028-02", v, schalt, um("2028-02-29T22:59:00.000Z")).ok).toBe(true);
    expect(uebernahmeAnwenden(s, "2028-02", v, schalt, um("2028-02-29T23:00:00.000Z")).abgelehnt).toEqual([{ index: 0, grund: "vergangen" }]);
  });
  it("B-1 abgeschlossener Monat und Rückgängig: nichts übernommen, nichts zurückgenommen", () => {
    const m = klein();
    const v = vorschlagFuer(m);
    const zu = { ...m, monatsabschluss: { [YM]: { abgeschlossen: true, am: T0 } } };
    expect(uebernahmeAnwenden(zu, YM, v, v.gesetzt.slice(0, 1), LEIT)).toEqual({ ok: false, grund: "monat-abgeschlossen" });
    expect(uebernahmeAnwenden({ ...m, monatsabschluss: { [YM]: { abgeschlossen: false } } }, YM, v, v.gesetzt.slice(0, 1), LEIT).ok, "offen").toBe(true);
    const r = uebernahmeAnwenden(m, YM, v, v.gesetzt.slice(0, 3), LEIT);
    const m2 = anw(m, r.patch);
    expect(rueckgaengigAnwenden({ ...m2, monatsabschluss: { [YM]: { abgeschlossen: true } } }, YM, r.rueckgaengig, LEIT)).toEqual({ ok: false, grund: "monat-abgeschlossen" });
    const erster = r.rueckgaengig.eintraege[0].schluessel.slice(-10);
    const u = rueckgaengigAnwenden(m2, YM, r.rueckgaengig, um(`${addTag(erster, 1)}T10:00:00.000Z`));
    expect(u.ok).toBe(false);
    expect(u.abgelehnt).toContainEqual({ index: 0, grund: "vergangen" });
  });
  it("B-2 Rohstand: \"\" / null / sonstiger Wert gelten als belegt, „-“ als frei; Sichten (sichtEntwuerfe, sichtIstDaten) sind kein Betriebsstand", () => {
    const m = klein();
    const e = { personId: "p1", datum: "2026-12-10", dienstId: "F" };
    for (const w of ["", null, "S", "X", 0]) {
      const x = structuredClone(m); x.abweichungen["p1|2026-12-10"] = w;
      expect(uebernahmePruefen(x, YM, fremd(x, [e]), [e], LEIT).abgelehnt, JSON.stringify(w)).toEqual([{ index: 0, grund: "schluessel-belegt" }]);
    }
    const frei = structuredClone(m); frei.abweichungen["p1|2026-12-10"] = "-";
    const ok = uebernahmeAnwenden(frei, YM, fremd(frei, [e]), [e], LEIT);
    expect(ok.ok).toBe(true);
    expect(ok.rueckgaengig.eintraege[0].vorher).toBe("-");
    const probe = structuredClone(m); probe.abweichungen["p1|2026-12-10"] = "S";
    for (const feld of ["sichtEntwuerfe", "sichtIstDaten"]) {
      const sicht = { ...probe, [feld]: { heute: HEUTE } };
      expect(uebernahmeAnwenden(sicht, YM, fremd(sicht, [e]), [e], LEIT), feld).toEqual({ ok: false, grund: "betrieb-ungueltig" });
      expect(rueckgaengigPruefen(sicht, YM, ok.rueckgaengig, LEIT), feld).toEqual({ ok: false, grund: "betrieb-ungueltig" });
    }
  });
  it("C-1 Rückgängig-Daten: Vorwert nur null oder „-“, Schlüsselform Person|JJJJ-MM-TT, Längengrenze", () => {
    const m = klein();
    const v = vorschlagFuer(m);
    const r = uebernahmeAnwenden(m, YM, v, v.gesetzt.slice(0, 1), LEIT);
    const m2 = anw(m, r.patch);
    const e0 = r.rueckgaengig.eintraege[0];
    const d0 = e0.schluessel.slice(-10);
    const mit = (x) => ({ ...r.rueckgaengig, eintraege: [{ ...e0, ...x }] });
    for (const x of [{ vorher: "S" }, { vorher: "" }, { vorher: 5 }, { schluessel: `a|b|${d0}` }, { schluessel: `__proto__|${d0}` },
      { schluessel: `${"x".repeat(95)}|${d0}` }, { schluessel: `|${d0}` }, { nachher: "-" }])
      expect(rueckgaengigPruefen(m2, YM, mit(x), LEIT).grund, JSON.stringify(x)).toBe("rueckgaengig-ungueltig");
    expect(rueckgaengigPruefen(m2, YM, r.rueckgaengig, LEIT).ok).toBe(true);
  });
  it("C-2 Demo muss ein echtes false sein; C-7 Vorprüfung auch beim Rückgängigmachen", () => {
    const m = klein();
    const v = vorschlagFuer(m);
    const r = uebernahmeAnwenden(m, YM, v, v.gesetzt.slice(0, 1), LEIT);
    const m2 = anw(m, r.patch);
    for (const demo of [undefined, null, "false", 0, 1, "ja", true]) {
      const k = { ...LEIT, demo };
      if (demo === undefined) delete k.demo;
      expect(darfUebernehmen(k), String(demo)).toBe(false);
      expect(uebernahmeAnwenden(m, YM, v, v.gesetzt.slice(1, 2), k).grund, String(demo)).toBe("keine-berechtigung");
      expect(rueckgaengigAnwenden(m2, YM, r.rueckgaengig, k).grund, String(demo)).toBe("keine-berechtigung");
    }
    expect(rueckgaengigAnwenden(m2, YM, r.rueckgaengig, { ...LEIT, jetzt: "nie" }).grund).toBe("zeit-ungueltig");
    expect(rueckgaengigAnwenden({ ...m2, abweichungen: null }, YM, r.rueckgaengig, LEIT).grund).toBe("betrieb-ungueltig");
    expect(rueckgaengigAnwenden(m2, "2026-13", r.rueckgaengig, LEIT).grund).toBe("monat-ungueltig");
  });
  it("C-4 Rückgängig hängt nur an den Rechten, nicht an Planer-Freigabe oder Pause (Entscheidung zur Review)", () => {
    const m = klein();
    const v = vorschlagFuer(m);
    const r = uebernahmeAnwenden(m, YM, v, v.gesetzt.slice(0, 2), LEIT);
    const m2 = anw(m, r.patch);
    const pausiert = { ...m2, einstellungen: { ...m2.einstellungen, kiSteuerung: { ...structuredClone(FREI), pause: { aktiv: true, ...st } } } };
    expect(rueckgaengigAnwenden(pausiert, YM, r.rueckgaengig, { ...LEIT, freigabe: false }).ok).toBe(true);
    expect(rueckgaengigAnwenden(m2, YM, r.rueckgaengig, { rolle: "leitung", demo: false, jetzt: T0, bestaetigt: true }).ok).toBe(true);
  });
  it("C-3 patchAnwenden: nur gültige Schlüssel und Werte, kein Prototyp-Schlüssel, wirft nie", () => {
    const m = klein();
    const gut = patchAnwenden(m, { abweichungen: { "p1|2026-12-05": "F", "p2|2026-12-06": null } });
    expect(gut.ok).toBe(true);
    expect(gut.mandant.abweichungen["p1|2026-12-05"]).toBe("F");
    const boese = new Proxy({}, { ownKeys() { throw new Error("boese"); } });
    for (const p of [null, undefined, "x", {}, { abweichungen: null }, { abweichungen: {} }, { abweichungen: { "p1|2026-12-05": "F" }, angeheftet: {} },
      { abweichungen: JSON.parse("{\"__proto__\":\"F\"}") }, { abweichungen: { "constructor|2026-12-05": "F" } },
      { abweichungen: { "prototype|2026-12-05": "F" } }, { abweichungen: { "__proto__|2026-12-05": "F" } }, { abweichungen: { "p1|2026-13-05": "F" } },
      { abweichungen: { "p1|2026-12-05": { x: 1 } } }, { abweichungen: { "p1|2026-12-05": "a|b" } }, { abweichungen: boese }]) {
      expect(() => patchAnwenden(m, p)).not.toThrow();
      expect(patchAnwenden(m, p).ok).toBe(false);
    }
    expect(patchAnwenden(null, { abweichungen: { "p1|2026-12-05": "F" } }).ok).toBe(false);
    expect(Object.getPrototypeOf(gut.mandant.abweichungen)).toBe(Object.prototype);
  });
  it("C-7 auswahl-zu-gross und KI_PAUSIERT", () => {
    const m = klein();
    const v = vorschlagFuer(m);
    const viele = Array.from({ length: 2001 }, (_, i) => ({ personId: `x${i}`, datum: "2026-12-05", dienstId: "F" }));
    expect(uebernahmeAnwenden(m, YM, v, viele, LEIT).grund).toBe("auswahl-zu-gross");
    expect(uebernahmeAnwenden(m, YM, { ...v, gesetzt: viele }, v.gesetzt.slice(0, 1), LEIT).grund).toBe("auswahl-zu-gross");
    globalThis.__kiCode = "KI_PAUSIERT";
    try { expect(uebernahmeAnwenden(m, YM, v, v.gesetzt.slice(0, 1), LEIT)).toEqual({ ok: false, grund: "planer-pausiert" }); }
    finally { delete globalThis.__kiCode; }
    expect(uebernahmeAnwenden(m, YM, v, v.gesetzt.slice(0, 1), LEIT).ok).toBe(true);
  });
  it("W20-04 Äquivalenz: ptagLauf-Schnellweg = Rückfallweg (fremder Prototyp, String/Zahl-ID-Kollision, Null-Prototyp, Mehrfach-Ablehnung)", () => {
    const m = klein();
    m.abweichungen["p1|2026-12-03"] = "-";
    const v = vorschlagFuer(m);
    const teil = v.gesetzt.slice(0, Math.min(6, v.gesetzt.length));
    const schnell = uebernahmeAnwenden(m, YM, v, teil, LEIT);
    expect(schnell.ok).toBe(true);

    const mNull = { ...m, abweichungen: Object.assign(Object.create(null), m.abweichungen) };
    expect(uebernahmeAnwenden(mNull, YM, { ...v, basis: vorschlagBasis(mNull, YM) }, teil, LEIT)).toEqual(schnell);

    const mProto = { ...m, abweichungen: Object.assign(Object.create({ _fremd: 1 }), m.abweichungen) };
    const rProto = uebernahmeAnwenden(mProto, YM, { ...v, basis: vorschlagBasis(mProto, YM) }, teil, LEIT);
    expect(rProto).toMatchObject({ ok: true, patch: schnell.patch, rueckgaengig: { eintraege: schnell.rueckgaengig.eintraege }, protokoll: schnell.protokoll });

    const mKoll = { ...m, personen: [...m.personen, { id: 9, vorname: "A", nachname: "B", eintritt: "2020-01-01", zugehoerigkeit: [{ einheitId: m.einheiten[0].id, ab: "2020-01-01" }], wochenstunden: 40, status: "aktiv", qualifikationen: [] },
      { id: "9", vorname: "C", nachname: "D", eintritt: "2020-01-01", zugehoerigkeit: [{ einheitId: m.einheiten[0].id, ab: "2020-01-01" }], wochenstunden: 40, status: "aktiv", qualifikationen: [] }] };
    const rKoll = uebernahmeAnwenden(mKoll, YM, { ...v, basis: vorschlagBasis(mKoll, YM) }, teil, LEIT);
    expect(rKoll).toMatchObject({ ok: true, patch: schnell.patch, rueckgaengig: { eintraege: schnell.rueckgaengig.eintraege }, protokoll: schnell.protokoll });

    // Zwei gegenseitig überflüssige Einträge auf demselben Tag + ein vorher abgelehnter Eintrag: Schnellweg und Rückfallweg liefern identisches abgelehnt.
    const d = "2026-12-10";
    const mDop = klein();
    mDop.abweichungen["p1|2026-12-10"] = "-";
    const dop = [{ personId: "p1", datum: d, dienstId: "F" }, { personId: "p2", datum: d, dienstId: "F" }];
    const dopFast = uebernahmePruefen(mDop, YM, fremd(mDop, dop), dop, { ...LEIT, bestaetigt: false });
    const mDopProto = { ...mDop, abweichungen: Object.assign(Object.create({}), mDop.abweichungen) };
    const dopSlow = uebernahmePruefen(mDopProto, YM, fremd(mDopProto, dop), dop, { ...LEIT, bestaetigt: false });
    expect(dopFast.ok).toBe(false);
    expect(dopFast).toEqual(dopSlow);
    expect(dopFast.abgelehnt.length).toBe(1);
    expect(dopFast.abgelehnt[0].grund).toBe("keine-luecke");

    // Rückfall bei gültigem `m.abweichungen` mit vorherigem Ablehnen (ab[k] = "-" wird zurückgesetzt und für Folgeprüfung sichtbar).
    const mAbw = klein();
    mAbw.dienstarten = mAbw.dienstarten.map((x) => (x.id === "F" ? { ...x, mindest: { mo_do: 1, fr: 1, sa: 1, so: 1 } } : x));
    mAbw.abweichungen["p1|2026-12-10"] = "-";
    const dreier = [{ personId: "p1", datum: d, dienstId: "F" }, { personId: "p2", datum: d, dienstId: "F" }, { personId: "p3", datum: d, dienstId: "F" }];
    const d3Fast = uebernahmePruefen(mAbw, YM, fremd(mAbw, dreier), dreier, { ...LEIT, bestaetigt: false });
    const mAbwProto = { ...mAbw, abweichungen: Object.assign(Object.create({}), mAbw.abweichungen) };
    const d3Slow = uebernahmePruefen(mAbwProto, YM, fremd(mAbwProto, dreier), dreier, { ...LEIT, bestaetigt: false });
    expect(d3Fast).toEqual(d3Slow);
    expect(d3Fast.ok).toBe(false);
    expect(d3Fast.abgelehnt.map((x) => x.grund)).toEqual(["keine-luecke", "keine-luecke"]);
  });
});
