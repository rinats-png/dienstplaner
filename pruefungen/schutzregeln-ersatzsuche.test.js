/* ==========================================================================
   SCHUTZREGELN IN DER ERSATZSUCHE (Commit S2)

   hindernisse() in App.jsx entscheidet, wen Ersatzsuche, Vergabe einer
   offenen Schicht, Übernahme eines Vorschlags und Selbstplanung als
   „möglich" anbieten. Bis Commit S2 prüfte es keine Schutzregel: Eine
   Person im Mutterschutz erschien für den Nachtdienst als geeignet, eine
   minderjährige für den Zwölfstundendienst. Die Wochenstundengrenze las es
   nur aus den Rohdaten — für die Schichtverantwortung (seit S1 ohne
   Rohdaten) also gar nicht mehr.

   Jetzt fragt hindernisse() einsatzSchutz (src/regelwerk.js): dieselbe
   Prüfung wie die Planprüfung (schutzBefundeFuer) auf Rohdaten oder
   Einsatzregeln; harte Befunde sperren, weiche sind Hinweise; fehlen die
   Einsatzregeln, sperrt sie. Die Wochenstundengrenze ist weich wie in der
   Planprüfung (Commit S2a): Hinweis, keine Sperre.

   hindernisse() selbst steckt in der Oberfläche; geprüft werden hier die
   reine Funktion, die es aufruft, und dass es sie aufruft.
   ========================================================================== */

import { describe, it, expect } from "vitest";
import { appQuelle } from "./app-quelle.js";
import { readFileSync } from "node:fs";
import path from "node:path";
import { bestandFuerRolle } from "../server/lib/rechte.mjs";
import * as RW from "../src/regelwerk.js";

const tagPlus = (n) => { const d = new Date(); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
/* 18 in 30 Tagen — der Werktag unten liegt davor. */
const GEB = (() => { const d = new Date(`${tagPlus(30)}T00:00:00Z`); d.setUTCFullYear(d.getUTCFullYear() - 18); return d.toISOString().slice(0, 10); })();
const WIEDER = { von: tagPlus(-10), bis: tagPlus(60), maxStundenWoche: 20 };

/* Erwachsene mit bekanntem Geburtsdatum: Seit WP-11 ist ein fehlendes
   Geburtsdatum „nicht bewertbar" (ein eigener Hinweis, geprüft in
   konsistenz und schutzmerkmale-sicht). Hier geht es um die Merkmale. */
const person = (id, rolle, einheit, extra = {}) => ({ id, vorname: `V${id}`, nachname: `N${id}`, rolle, bereich: einheit,
  geburtstag: "1980-01-01", zugehoerigkeit: einheit === "ALLE" ? [] : [{ ab: "2020-01-01", einheitId: einheit }], ...extra });
const bestand = () => ({
  version: 9, stand: 1, session: null,
  mandanten: [{
    id: "m1", name: "Haus", einheiten: [{ id: "e1" }, { id: "ePool", pool: true }], dienstarten: [],
    personen: [person("s1", "subplaner", "e1"),
      person("mu", "mitarbeiter", "e1", { mutterschutz: true }),
      person("sb", "mitarbeiter", "e1", { schwerbehindert: true }),
      person("ju", "mitarbeiter", "e1", { geburtstag: GEB }),
      person("we", "mitarbeiter", "e1", { einschraenkungen: { wiedereingliederung: { ...WIEDER } } }),
      person("oh", "mitarbeiter", "e1"),
      person("po", "mitarbeiter", "ePool", { mutterschutz: true }),
      person("pl", "planer", "ALLE")],
    abweichungen: {}, aenderungen: [], nachrichten: [], anfragen: [],
  }],
});
const SUB = { rolle: "subplaner", person: "s1", betrieb: 0 };
const PL = { rolle: "planer", person: "pl", betrieb: 0 };
const roh = (id) => bestand().mandanten[0].personen.find((p) => p.id === id);
const sv = (id) => bestandFuerRolle(bestand(), SUB).mandanten[0].personen.find((p) => p.id === id);
const pl = (id) => bestandFuerRolle(bestand(), PL).mandanten[0].personen.find((p) => p.id === id);

const DIENST = {
  frueh: { start: "06:00", ende: "14:00", pause: 30 }, vor6: { start: "05:30", ende: "13:30", pause: 30 },
  spaet: { start: "14:00", ende: "22:00", pause: 30 }, nacht: { start: "22:00", ende: "06:00", pause: 30 },
  kurz: { start: "08:00", ende: "12:00", pause: 0 }, lang: { start: "07:00", ende: "19:00", pause: 45 },
};
/* Wochentag, Samstag und Sonntag in den nächsten Tagen (vor dem 18. Geburtstag). */
const naechster = (wt) => { for (let i = 1; i < 9; i++) { const t = tagPlus(i); if (RW.dow(t) === wt) return t; } return null; };
const WERKTAG = naechster(2), SAMSTAG = naechster(5), SONNTAG = naechster(6);
const VERBOTEN = ["Mutterschutz", "MuSchG", "Schwerbehind", "SGB", "JArbSchG", "Jugend", "Wiedereingliederung", "Schwanger"];
const schutz = (p, da, tag, std = 0) => (RW.einsatzSchutz ? RW.einsatzSchutz(p, da, tag, std) : { hindernisse: [], hinweise: [], grenze: null });
const sperrt = (p, da, tag, std = 0) => schutz(p, da, tag, std).hindernisse.length > 0;

describe("Pflichtfälle — Sicht der Schichtverantwortung (planungsregeln)", () => {
  it("Mutterschutz + Nachtdienst: nicht vorgeschlagen", () => {
    expect(sperrt(sv("mu"), DIENST.nacht, WERKTAG)).toBe(true);
    expect(sperrt(sv("po"), DIENST.nacht, WERKTAG)).toBe(true);
  });
  it("Mutterschutz + Sonntag: nicht vorgeschlagen (hart wie in der Planprüfung)", () => {
    expect(sperrt(sv("mu"), DIENST.frueh, SONNTAG)).toBe(true);
  });
  it("unter 18 + langer Dienst, unter 18 + Beginn vor 6 Uhr: nicht vorgeschlagen", () => {
    expect(sperrt(sv("ju"), DIENST.lang, WERKTAG)).toBe(true);
    expect(sperrt(sv("ju"), DIENST.vor6, WERKTAG)).toBe(true);
  });
  it("ohne Konflikt: vorgeschlagen", () => {
    for (const id of ["oh", "mu", "sb", "ju"]) expect(sperrt(sv(id), DIENST.frueh, WERKTAG), id).toBe(false);
  });
  it("planungsregeln fehlt unerwartet: nicht vorgeschlagen", () => {
    for (const id of ["oh", "po"]) {
      const p = { ...sv(id) };
      delete p.planungsregeln;
      const s = schutz(p, DIENST.frueh, WERKTAG);
      expect(s.hindernisse.length, id).toBeGreaterThan(0);
      expect(s.hindernisse.join(" ")).toContain("Einsatzregeln");
    }
  });
  it("weiche Regeln sperren nicht, stehen als Hinweis", () => {
    const sb = schutz(sv("sb"), DIENST.lang, WERKTAG);
    expect(sb.hindernisse).toEqual([]);
    expect(sb.hinweise.length).toBe(1);
    const ju = schutz(sv("ju"), DIENST.kurz, SAMSTAG);
    expect(ju.hindernisse).toEqual([]);
    expect(ju.hinweise.length).toBe(1);
  });
  it("Texte neutral: keine Diagnose, kein Gesetz", () => {
    const texte = JSON.stringify(["mu", "sb", "ju", "we", "po"].flatMap((id) =>
      Object.values(DIENST).map((da) => schutz(sv(id), da, SONNTAG, 40))));
    for (const s of VERBOTEN) expect(texte, s).not.toContain(s);
  });
});

describe("Planung und Leitung (Rohdaten): dieselben Ergebnisse", () => {
  it("Mutterschutz/Nacht, unter 18/lang gesperrt; ohne Konflikt frei; weiche nur Hinweis", () => {
    expect(sperrt(pl("mu"), DIENST.nacht, WERKTAG)).toBe(true);
    expect(sperrt(pl("ju"), DIENST.lang, WERKTAG)).toBe(true);
    expect(sperrt(pl("oh"), DIENST.nacht, WERKTAG)).toBe(false);
    expect(schutz(pl("sb"), DIENST.lang, WERKTAG)).toMatchObject({ hindernisse: [], hinweise: [expect.any(String)] });
  });
  it("Planung behält die Fundstelle im Text", () => {
    expect(schutz(pl("mu"), DIENST.nacht, WERKTAG).hindernisse.join(" ")).toContain("MuSchG");
  });
});

describe("Gleichwertigkeit: Rohdaten und planungsregeln treffen dieselbe Entscheidung", () => {
  for (const id of ["mu", "sb", "ju", "we", "oh", "po"]) {
    it(`${id}: für alle Dienste, Tage und Wochenstunden`, () => {
      for (const [dn, da] of Object.entries(DIENST)) for (const tag of [WERKTAG, SAMSTAG, SONNTAG]) for (const std of [0, 12, 30]) {
        const r = schutz(roh(id), da, tag, std), d = schutz(sv(id), da, tag, std);
        const k = `${id} ${dn} ${tag} ${std}`;
        expect(d.hindernisse.length > 0, k).toBe(r.hindernisse.length > 0);
        expect(!!d.grenze, k).toBe(!!r.grenze);
        expect(d.hindernisse.length, k).toBe(r.hindernisse.length);
        expect(d.hinweise.length, k).toBe(r.hinweise.length);
      }
    });
  }
});

/* Commit S2a: weich wie in der Planprüfung — Kandidat bleibt möglich, mit Hinweis. */
describe("Wochenstundengrenze: weich, auf beiden Sichten gleich", () => {
  it("Planung (Rohdaten): überschritten — möglich, Hinweis (Wortlaut Wiedereingliederung)", () => {
    const s = schutz(pl("we"), DIENST.frueh, WERKTAG, 13);
    expect(s.hindernisse).toEqual([]);
    expect(s.hinweise).toEqual(["Wiedereingliederung: höchstens 20,0 h je Woche"]);
    expect(s.grenze).toEqual({ maxStundenWoche: 20, neutral: false });
    expect(schutz(pl("we"), DIENST.frueh, WERKTAG, 10)).toEqual({ hindernisse: [], hinweise: [], grenze: null });   // 10 + 7,5 ≤ 20
  });
  it("Schichtverantwortung (planungsregeln): überschritten — möglich, neutraler Hinweis", () => {
    const s = schutz(sv("we"), DIENST.frueh, WERKTAG, 13);
    expect(s.hindernisse).toEqual([]);
    expect(s.hinweise).toEqual(["Wochenstundengrenze: höchstens 20,0 h je Woche"]);
    expect(schutz(sv("we"), DIENST.frueh, WERKTAG, 10).hinweise).toEqual([]);
  });
  it("außerhalb des Zeitraums: kein Hinweis", () => {
    for (const p of [pl("we"), sv("we")]) expect(schutz(p, DIENST.frueh, tagPlus(80), 30)).toEqual({ hindernisse: [], hinweise: [], grenze: null });
  });
  it("harte Regeln bleiben sperrend", () => {
    for (const p of [pl("mu"), sv("mu")]) expect(sperrt(p, DIENST.nacht, WERKTAG)).toBe(true);
    for (const p of [pl("ju"), sv("ju")]) expect(sperrt(p, DIENST.lang, WERKTAG)).toBe(true);
    const ohne = { ...sv("oh") }; delete ohne.planungsregeln;
    expect(sperrt(ohne, DIENST.frueh, WERKTAG)).toBe(true);
  });
  it("Wochenstunden als Funktion: nur gerechnet, wenn die Grenze gilt", () => {
    let gerufen = 0;
    schutz(sv("oh"), DIENST.frueh, WERKTAG, () => { gerufen += 1; return 99; });
    expect(gerufen).toBe(0);
  });
});

describe("hindernisse() in der Oberfläche fragt einsatzSchutz", () => {
  const app = appQuelle().replace(/\r\n/g, "\n");
  /* Seit WP-10 (Warnen statt sperren, Kette A) liefert hindernisBefunde die
     Befunde mit Stufe; hindernisse() ist nur noch ihr Wortlaut. Harte
     Schutzbefunde und der Alleindienst tragen sperrt: true — der Warndialog
     bietet dafür kein „dennoch“ an (Kette B maßgeblich). */
  const start = app.indexOf("function hindernisBefunde(m, p, d, da, opt) {");
  const block = app.slice(start, app.indexOf("\n}\n", start));
  /* WP-11: Es gibt genau eine Schutzprüfung, schutzEinsatz (server/lib/
     schutzpruefung.mjs). hindernisBefunde liest sie; einsatzSchutz ist nur
     ihre Zusammenfassung (hindernisse/hinweise) und wird in der Oberfläche
     nicht mehr zusätzlich gefragt — sonst stünde jeder Befund doppelt. */
  it("Schutz, Wochenstundengrenze und Alleindienst stehen in hindernisse()", () => {
    expect(start).toBeGreaterThan(0);
    /* Nur ab „Achtung“ hindert ein Befund; ein Hinweis (nicht bewertbar) nicht. */
    expect(app).toContain("const hindernisse = (m, p, d, da, opt) => hindernisBefunde(m, p, d, da, opt).filter((b) => stufeRang(b.stufe) >= 2).map((b) => b.text);");
    /* WP-22: Die Prüfung selbst steht in einteilungsBefunde (server/lib/
       fachpruefung.mjs) — dieselbe für den Server; hindernisBefunde fragt sie
       mit dem Plan der Oberfläche (personTag, besetzung). */
    expect(block).toContain("einteilungsBefunde(m, p, da, d, {");
    expect(block).toContain("!einschr(y).keinAlleindienst");
    const fp = readFileSync(path.join(process.cwd(), "server/lib/fachpruefung.mjs"), "utf8").replace(/\r\n/g, "\n");
    const fach = fp.slice(fp.indexOf("export function einteilungsBefunde("), fp.indexOf("\n}\n", fp.indexOf("export function einteilungsBefunde(")));
    expect(fach).toContain("schutzEinsatz(p, da, d, einst)");
    for (const b of [block, fach]) {
      expect(b).not.toContain("einsatzSchutz(");
      expect(b).not.toContain("e.wiedereingliederung");                  // nicht mehr nur aus den Rohdaten
      expect(b).not.toContain("schutz.grenze");                          // S2a: die Grenze sperrt nicht
    }
    /* Ob sperrt, entscheidet die Tabelle SPERR_REGELN (Befundkatalog) über
       den Schlüssel am Befund; harte Schutzbefunde heißen „schutz“. */
    expect(block).toMatch(/sperrt: sperrtArt\(/);
    expect(fach).toContain('b.sperrt ? "schutz" : b.offen ? "schutzOffen" : b.hinweis ? "schutzHinweis" : "schutzWeich"');   // Nachprüfung WP-11
    expect(fach).toContain("e.keinAlleindienst");
    expect(fach).toContain("push(\"keinAlleindienst\", \"darf nicht allein eingeteilt werden\"");
  });
  it("weiche Schutzregeln erscheinen in der Ersatzsuche — einmal, als Befund, die Grenze als Hinweis", () => {
    const a = app.indexOf("function ersatzVorschlaege(");
    const e = app.slice(a, app.indexOf("\n}\n", a));
    /* W94: zusätzlich `nachtraege` (Art. 16, Wert vom Rand); PERF-1-FIX: `befOpt` mit Vorab-Indizes (`bdIndex`, `daById`, `branchenVorab`) — die Schutzprüfung läuft unverändert über hindernisBefunde. */
    expect(e).toContain("const befOpt = { vorgabenBudget, vorgabenAutomatisch, nachtraege, bdIndex, daById, branchenVorab };");
    expect(e).toContain("const bef = hindernisBefunde(m, p, d, da, befOpt);");
    expect(e).toContain("stundengrenzeHinweis(p, da, d,");
    expect(e).not.toContain("einsatzSchutz(");
  });
});

describe("kontoUndNacht: Parität zu kontoPrognose & nachtJahr (PERF-1-FIX)", () => {
  it("keine Cache-Key-Kollision zwischen tzAktiv=false und tzAktiv=true mit wochentage=[] sowie exakte Parität", async () => {
    const { kontoUndNacht, kontoPrognose } = await import("../server/lib/engine/plan.mjs");
    const { nachtJahr } = await import("../server/lib/engine/einsatz.mjs");
    const m = {
      id: "m-tab-perf",
      name: "Paritätstest",
      bundesland: "BE",
      anker: "2026-01-05",
      zyklus: { tage: ["F", "F", "S", "S", "N", "-", "-"] },
      einheiten: [{ id: "e1", name: "E1", versatzTage: 0 }],
      dienstarten: [
        { id: "F", name: "Früh", start: "06:00", ende: "14:00", pause: 30 },
        { id: "S", name: "Spät", start: "14:00", ende: "22:00", pause: 30 },
        { id: "N", name: "Nacht", start: "22:00", ende: "06:00", pause: 30 },
      ],
      einstellungen: { sollWochenstunden: 40 },
      abwesenheiten: [],
      abweichungen: { "p-abw|2026-12-03": "N", "p-abw|2026-12-04": "N" },
      personen: [
        // Bewusst gleiche wochenstunden & ohne zugehoerigkeit → trifft exakt den knc-Cache-Pfad
        { id: "p-tz-leer", wochenstunden: 40, imSchichtdienst: true, teilzeit: { aktiv: true, modus: "wochentage", wochentage: [] } },
        { id: "p-voll", wochenstunden: 40, imSchichtdienst: true, teilzeit: { aktiv: false, modus: "wochentage", wochentage: [] } },
        { id: "p-tz-wt", wochenstunden: 40, imSchichtdienst: true, teilzeit: { aktiv: true, modus: "wochentage", wochentage: [0, 1, 2] } },
        { id: "p-tz-q", wochenstunden: 20, imSchichtdienst: true, teilzeit: { aktiv: true, modus: "quote" } },
        { id: "p-abw", wochenstunden: 40, imSchichtdienst: true },
      ],
    };
    const abwMonate = new Set(["p-abw|2026-12"]);
    for (const p of m.personen) {
      const refKto = kontoPrognose(m, p, "2026-12");
      const refNacht = nachtJahr(m, p, 2026).anzahl;
      const kn = kontoUndNacht(m, p, "2026-12", 2026, { abwMonate });
      expect(kn.kto, p.id).toBe(refKto);
      expect(kn.nacht, p.id).toBe(refNacht);
    }
    // Umgekehrte Aufrufreihenfolge (voll zuerst, danach tzAktiv=true mit wochentage=[]) auf frischem Mandanten
    const m2 = structuredClone(m);
    const voll = kontoUndNacht(m2, m2.personen[1], "2026-12", 2026, { abwMonate });
    const tzLeer = kontoUndNacht(m2, m2.personen[0], "2026-12", 2026, { abwMonate });
    expect(voll.kto).toBe(kontoPrognose(m2, m2.personen[1], "2026-12"));
    expect(tzLeer.kto).toBe(kontoPrognose(m2, m2.personen[0], "2026-12"));
    expect(tzLeer.nacht).toBe(nachtJahr(m2, m2.personen[0], 2026).anzahl);

    // sichtIstDaten: darf niemals fremde Daten liefern (fail-closed)
    const mSicht = { ...structuredClone(m), sichtIstDaten: { umfang: "eigene", person: "p-voll" } };
    expect(kontoUndNacht(mSicht, mSicht.personen[0], "2026-12", 2026, { abwMonate })).toEqual({ kto: null, nacht: null });
    expect(kontoUndNacht(mSicht, mSicht.personen[1], "2026-12", 2026, { abwMonate }).kto)
      .toBe(kontoPrognose(mSicht, mSicht.personen[1], "2026-12"));
  });
});
