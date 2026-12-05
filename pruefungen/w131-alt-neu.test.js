/* ==========================================================================
   W134 — Häppchen: alt gegen neu (Opus-Empfehlung)

   Die Fassungen vor W128/W131 liegen als eingefrorene Referenzkopie unter pruefungen/hilfen/w128-alt/ (Quelle:
   origin/acc45/steuerung-archiv, Commit af324ec0). Verglichen werden je Variante die alte Funktion, die neue
   synchrone Fassung und die neue Schritte-Fassung im Läufer (inHaeppchen, Budget 0: Pause an jeder angebotenen
   Stelle):
     stempelWiderspruch, stempelSichern, selbstErfassungWiderspruch, kalendertagFehler, erfassungPauseFehler,
     pruefeGestalt, teileVersionen, beruehrteVersionen.
   Gleich heißt: tief gleich (toStrictEqual) UND derselbe Text (Schlüsselfolge). Nichts wird maskiert; die Versionen
   (Hashwerte, Grundlage von etag und Stand der Antwort) werden roh verglichen. Je Funktion mit Befunden mindestens
   zehn Varianten mit Befund.

   Aufruf: npx vitest run pruefungen/w131-alt-neu.test.js
   ========================================================================== */

import { describe, it, expect } from "vitest";
import { inHaeppchen } from "../server/lib/nachgeben.mjs";
import * as NeuS from "../server/lib/stempelintegritaet.mjs";
import * as NeuG from "../server/lib/gestalt.mjs";
import * as NeuT from "../server/lib/teilweg.mjs";
import * as AltS from "./hilfen/w128-alt/stempelintegritaet.mjs";
import * as AltG from "./hilfen/w128-alt/gestalt.mjs";
import * as AltT from "./hilfen/w128-alt/teilweg.mjs";

const HEUTE = "2026-12-03";
const kopie = (x) => JSON.parse(JSON.stringify(x));          // behält „__proto__“ als eigenes Datenfeld
const text = (x) => JSON.stringify(x === undefined ? "<undefined>" : x);
const eigenesFeld = (o, k, v) => Object.defineProperty(o, k, { value: v, writable: true, enumerable: true, configurable: true });

const stempel = (tag, start = "06:02", ende = "14:01") => ({ start, startAm: `${tag}T05:00:00.000Z`, ortStart: "Ohne Standortfreigabe erfasst",
  innerhalbStart: null, geprueftStart: false, ende, endeAm: `${tag}T13:00:00.000Z`, ortEnde: "Ohne Standortfreigabe erfasst",
  innerhalbEnde: null, geprueftEnde: false });
const ist = (start = "06:02", ende = "14:01", extra = {}) => ({ start, ende, bestaetigt: true, grund: "", ...extra });
const tagIm = (monat, d) => `${monat}-${String(d).padStart(2, "0")}`;

/** Gespeicherter Betrieb: 3 Personen × 20 gestempelte Tage (über TAKT, damit Pausen angeboten werden), 30 ungestempelte
    Ist-Zeiten, ein Eintrag jenseits jeder Frist, ungewöhnliche Schlüssel (__proto__, ohne Datum, mit Trenner). */
function altBetrieb() {
  const einstempeln = {}, erfassung = {}, abweichungen = {};
  for (const p of ["a1", "a2", "a3"]) {
    for (let d = 1; d <= 20; d++) { const t = tagIm("2026-11", d); einstempeln[`${p}|${t}`] = stempel(t); erfassung[`${p}|${t}`] = ist(); }
    for (let d = 1; d <= 10; d++) { erfassung[`${p}|${tagIm("2026-10", d)}`] = ist("07:00", "15:00"); abweichungen[`${p}|${tagIm("2026-10", d)}`] = "F"; }
  }
  einstempeln["a1|2023-01-10"] = stempel("2023-01-10");
  erfassung["a1|2023-01-10"] = ist();
  eigenesFeld(erfassung, "__proto__", ist("08:00", "16:00"));
  erfassung["a1|"] = ist();
  erfassung["a2|2026-11-05|x"] = ist();
  return kopie({ id: "m1", name: "Betrieb", einheiten: [{ id: "e1", name: "E1" }],
    personen: ["a1", "a2", "a3"].map((id) => ({ id, vorname: "V", nachname: id, rolle: "mitarbeiter", bereich: "e1" })),
    dienstarten: [{ id: "F", name: "Früh", start: "06:00", ende: "14:00", pause: 30 }],
    einstempeln, erfassung, abweichungen });
}

/** Varianten: Name → Änderung am übermittelten Betrieb. */
const VARIANTEN = {
  "unverändert": () => {},
  "Stempel geändert": (m) => { m.einstempeln["a1|2026-11-03"].start = "07:00"; },
  "Stempelfeld gelöscht": (m) => { delete m.einstempeln["a1|2026-11-04"].ortStart; },
  "Stempel erfunden": (m) => { m.einstempeln["a3|2026-11-25"] = stempel("2026-11-25"); },
  "Stempel weggelassen": (m) => { delete m.einstempeln["a2|2026-11-04"]; },
  "Ist-Zeit gestempelt geändert": (m) => { m.erfassung["a1|2026-11-03"].ende = "15:00"; },
  "Ist-Zeit gestempelt gelöscht": (m) => { delete m.erfassung["a2|2026-11-06"]; },
  "Selbstauskunft eingeschleust": (m) => { m.erfassung["a1|2026-10-02"].selbstauskunft = { id: "x", von: "a1", vorschlag: { start: "06:00" } }; },
  "Ist-Zeit ungestempelt geändert": (m) => { m.erfassung["a3|2026-10-05"].start = "07:30"; },
  "einstempeln null": (m) => { m.einstempeln = null; },
  "Korrektur direkt": (m) => { m.einstempeln["a1|2026-11-07"].korrekturen = [{ grund: "direkt angehängt, ohne Weg" }]; },
  "Alteintrag weggelassen": (m) => { delete m.einstempeln["a1|2023-01-10"]; delete m.erfassung["a1|2023-01-10"]; },
  "__proto__ geändert": (m) => { m.erfassung.__proto__ = ist("09:00", "17:00"); },   // eigenes Feld (kopie)
  "Pause negativ": (m) => { m.erfassung["a3|2026-10-06"].pause = -30; },
  "Pause leer": (m) => { m.erfassung["a3|2026-10-07"].pause = ""; },
  "Pause Text": (m) => { m.erfassung["a2|2026-10-07"].pause = "dreißig"; },
  "Pause zu lang": (m) => { m.erfassung["a2|2026-10-08"] = ist("10:00", "11:00", { pause: 90 }); },
  "Kalendertag unecht": (m) => { m.erfassung["a1|2026-02-30"] = ist(); },
  "Kalendertag Form": (m) => { m.abweichungen["a1|26-1-1"] = "F"; },
  "Kalendertag Monat 13": (m) => { m.abweichungen["a2|2026-13-01"] = "F"; },
  "viele neue Ist-Zeiten": (m) => { for (let d = 1; d <= 30; d++) m.erfassung[`a1|${tagIm("2026-09", d)}`] = ist(); },
  "Person ohne Kennung": (m) => { m.personen.push({ vorname: "Ohne" }); },
  "Person doppelt": (m) => { m.personen.push({ ...m.personen[0] }); },
  "personen keine Liste": (m) => { m.personen = { a1: true }; },
};
const variante = (name) => { const m = altBetrieb(); VARIANTEN[name](m); return m; };
const bestand = (m) => ({ version: 1, stand: 7, mandanten: [m] });

/** alt, neu synchron und neu in Häppchen: tief gleich und derselbe Text. Gibt das Ergebnis zurück. */
async function gleichwertig(alt, neu, schritte) {
  const a = alt(), n = neu(), h = await inHaeppchen(schritte(), { budgetMs: 0 });
  expect(n).toStrictEqual(a);
  expect(text(n)).toBe(text(a));
  expect(h).toStrictEqual(a);
  expect(text(h)).toBe(text(a));
  return a;
}

describe("W134 alt gegen neu: Stempelprüfung", () => {
  const OPT = [{}, { vollSicht: true }, { vollSicht: true, loeschlauf: true, heute: HEUTE }, { loeschlauf: true, heute: HEUTE },
    { sichtbar: (f, k) => !String(k).startsWith("a2|") }];

  it("stempelWiderspruch: alle Varianten × Optionen gleich, mindestens 10 mit Befund", async () => {
    let befunde = 0;
    for (const name of Object.keys(VARIANTEN)) for (const o of OPT) {
      const r = await gleichwertig(() => AltS.stempelWiderspruch(altBetrieb(), variante(name), o),
        () => NeuS.stempelWiderspruch(altBetrieb(), variante(name), o),
        () => NeuS.stempelWiderspruchSchritte(altBetrieb(), variante(name), o));
      if (r) befunde++;
      /* Unverändert ist ohne Befund, außer mit Sichtfilter: Dort sind die unsichtbaren Stempel (a2) im Vergleichsstand
         nicht da und gelten als erfunden — alt wie neu. */
      if (name === "unverändert") expect(r === null, "unverändert").toBe(!o.sichtbar);
    }
    expect(befunde).toBeGreaterThanOrEqual(10);
  });

  it("stempelSichern: alle Varianten × Optionen gleich, mindestens 10 mit Befund (gelöscht, verworfen oder zurückgesetzt)", async () => {
    const OS = [{}, { loeschlauf: true, heute: HEUTE }, { heute: HEUTE }, { unveraendert: new Set(["m1::2026-11"]) },
      { unveraendert: new Set(["m1::2026-10"]), loeschlauf: true, heute: HEUTE }];
    let befunde = 0;
    for (const name of Object.keys(VARIANTEN)) for (const o of OS) {
      const r = await gleichwertig(() => AltS.stempelSichern(altBetrieb(), variante(name), variante(name), o),
        () => NeuS.stempelSichern(altBetrieb(), variante(name), variante(name), o),
        () => NeuS.stempelSichernSchritte(altBetrieb(), variante(name), variante(name), o));
      if (r.geloescht || r.verworfen || text(r.mandant) !== text(variante(name))) befunde++;
    }
    /* Neuer Betrieb (ohne gespeicherten Stand) und kein Objekt als Ziel. */
    await gleichwertig(() => AltS.stempelSichern(null, variante("Stempel erfunden"), variante("Stempel erfunden")),
      () => NeuS.stempelSichern(null, variante("Stempel erfunden"), variante("Stempel erfunden")),
      () => NeuS.stempelSichernSchritte(null, variante("Stempel erfunden"), variante("Stempel erfunden")));
    await gleichwertig(() => AltS.stempelSichern(altBetrieb(), null, null), () => NeuS.stempelSichern(altBetrieb(), null, null),
      () => NeuS.stempelSichernSchritte(altBetrieb(), null, null));
    expect(befunde).toBeGreaterThanOrEqual(10);
  });

  it("selbstErfassungWiderspruch: alle Varianten × eigene Person × Optionen gleich, mindestens 10 mit Befund", async () => {
    const EIGEN = [(p) => p === "a1", (p) => p === "a3", () => true, () => false];
    let befunde = 0;
    for (const name of Object.keys(VARIANTEN)) for (const eigen of EIGEN) for (const o of [{}, { heute: HEUTE }]) {
      const r = await gleichwertig(() => AltS.selbstErfassungWiderspruch(altBetrieb(), variante(name), eigen, o),
        () => NeuS.selbstErfassungWiderspruch(altBetrieb(), variante(name), eigen, o),
        () => NeuS.selbstErfassungWiderspruchSchritte(altBetrieb(), variante(name), eigen, o));
      if (r) befunde++;
    }
    expect(befunde).toBeGreaterThanOrEqual(10);
  });
});

describe("W134 alt gegen neu: Gestalt (Kalendertag, Pause, pruefeGestalt)", () => {
  const SONDER = { "kein Objekt": [], "mandanten fehlt": { version: 1 }, "mandanten leer": { version: 1, mandanten: [] },
    "mandanten kein Array": { version: 1, mandanten: {} } };

  it("kalendertagFehler und erfassungPauseFehler: mit und ohne gespeicherten Stand gleich, je mindestens 10 Befunde", async () => {
    let kal = 0, pause = 0;
    for (const name of Object.keys(VARIANTEN)) for (const vorher of [null, bestand(altBetrieb())]) {
      const v = () => (vorher ? kopie(vorher) : null);
      if (await gleichwertig(() => AltG.kalendertagFehler(bestand(variante(name)), v()),
        () => NeuG.kalendertagFehler(bestand(variante(name)), v()),
        () => NeuG.kalendertagFehlerSchritte(bestand(variante(name)), v()))) kal++;
      if (await gleichwertig(() => AltG.erfassungPauseFehler(bestand(variante(name)), v()),
        () => NeuG.erfassungPauseFehler(bestand(variante(name)), v()),
        () => NeuG.erfassungPauseFehlerSchritte(bestand(variante(name)), v()))) pause++;
    }
    /* Zusätzliche Kalendertag- und Pausenfälle, damit je Prüfung mindestens zehn Befunde vorliegen. */
    const mehr = [["2026-04-31", "abweichungen"], ["2026-00-10", "erfassung"], ["2025-02-29", "erfassung"], ["x", "abweichungen"],
      ["2026-11-32", "erfassung"], ["2026-6-1", "abweichungen"]];
    for (const [tag, feld] of mehr) {
      const b = () => { const m = altBetrieb(); m[feld][`a3|${tag}`] = feld === "erfassung" ? ist() : "F"; return bestand(m); };
      if (await gleichwertig(() => AltG.kalendertagFehler(b(), bestand(altBetrieb())), () => NeuG.kalendertagFehler(b(), bestand(altBetrieb())),
        () => NeuG.kalendertagFehlerSchritte(b(), bestand(altBetrieb())))) kal++;
    }
    for (const p of [-1, 181, 1.5, "abc", " ", 479, 480, [], {}]) {
      const b = () => { const m = altBetrieb(); m.erfassung["a3|2026-10-09"] = ist("06:00", "14:00", { pause: p }); return bestand(m); };
      if (await gleichwertig(() => AltG.erfassungPauseFehler(b(), bestand(altBetrieb())), () => NeuG.erfassungPauseFehler(b(), bestand(altBetrieb())),
        () => NeuG.erfassungPauseFehlerSchritte(b(), bestand(altBetrieb())))) pause++;
    }
    expect(kal).toBeGreaterThanOrEqual(10);
    expect(pause).toBeGreaterThanOrEqual(10);
  });

  it("pruefeGestalt: Varianten und Sonderformen gleich, mindestens 10 mit Befund", async () => {
    let befunde = 0;
    const faelle = [...Object.keys(VARIANTEN).flatMap((name) => [[name, () => bestand(variante(name)), null],
      [`${name} (mit Vorstand)`, () => bestand(variante(name)), () => bestand(altBetrieb())]]),
    ...Object.entries(SONDER).map(([name, b]) => [name, () => kopie(b), null])];
    for (const [name, b, vorher] of faelle) {
      const o = () => ({ vorher: vorher ? vorher() : null });
      const r = await gleichwertig(() => AltG.pruefeGestalt(b(), o()), () => NeuG.pruefeGestalt(b(), o()),
        () => NeuG.pruefeGestaltSchritte(b(), o()));
      expect(r, name).toBeTruthy();
      if (r.ok === false) befunde++;
    }
    expect(befunde).toBeGreaterThanOrEqual(10);
  });
});

describe("W134 alt gegen neu: Versionen der Antwort (Teilweg)", () => {
  it("teileVersionen und beruehrteVersionen: roh gleich für alle Varianten (keine Maske auf Hash, etag, Stand)", async () => {
    const BER = [{ kern: ["personen"], monate: ["2026-11", "2023-01"] }, { kern: [], monate: ["ohne", "2026-10", "2031-01"] },
      { kern: ["personen", "dienstarten", "einheiten"], monate: [] }];
    let anzahl = 0;
    for (const name of Object.keys(VARIANTEN)) {
      const v = await gleichwertig(() => AltT.teileVersionen(bestand(variante(name)), "m1"),
        () => NeuT.teileVersionen(bestand(variante(name)), "m1"),
        () => NeuT.teileVersionenSchritte(bestand(variante(name)), "m1"));
      anzahl += Object.keys(v).length;
      for (const ber of BER)
        await gleichwertig(() => AltT.beruehrteVersionen(bestand(variante(name)), "m1", ber),
          () => NeuT.beruehrteVersionen(bestand(variante(name)), "m1", ber),
          () => NeuT.beruehrteVersionenSchritte(bestand(variante(name)), "m1", ber));
    }
    expect(anzahl).toBeGreaterThan(Object.keys(VARIANTEN).length * 3);
    /* Unbekannter Betrieb: leer, gleich. */
    await gleichwertig(() => AltT.teileVersionen(bestand(altBetrieb()), "fehlt"), () => NeuT.teileVersionen(bestand(altBetrieb()), "fehlt"),
      () => NeuT.teileVersionenSchritte(bestand(altBetrieb()), "fehlt"));
  });

  it("Referenzkopien tragen Quelle und Commit im Kopf", async () => {
    const { readFileSync } = await import("node:fs");
    for (const f of ["stempelintegritaet", "gestalt", "teilweg", "scherben"]) {
      const t = readFileSync(new URL(`./hilfen/w128-alt/${f}.mjs`, import.meta.url), "utf8");
      expect(t.split("\n")[0], f).toContain("origin/acc45/steuerung-archiv, Commit af324ec0");
    }
  });
});
