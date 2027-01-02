/* ==========================================================================
   E-KONTO-2 B, Review-Auflagen B1/B2/B4/B5/B6 (09.12.2026): Ein Startsaldo wird nur angenommen, wenn das Konto ihn auch rechnet
   (Lohn!). Fälle: S1 (Kontobeginn nach abgeschlossenen Monaten des Vorjahres), S2 (Wiedereintritt-Schutz), Neueintritt nach dem Jahr
   des Kontobeginns, Tag `ab` ungleich Kontobeginn. Entfernen sendet ausdrücklich null. Hinweis „Übertrag geändert“ nicht wegen
   Startsaldo statt Übertrag. Ablehnungsgründe ohne Personennamen, Typfehler mit Code. Nur erfundene Daten.
   ========================================================================== */
import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { mitTagesdatum } from "../server/lib/engine/zeit.mjs";
import { kontoPrognose } from "../server/lib/engine/plan.mjs";
import { datevHinweise } from "../server/lib/isteinfrieren.mjs";
import { abschliessen } from "../server/lib/monatsabschluss.mjs";
import { startsaldoZusammen, startsaldoEintragProtokollZeilen, STARTSALDO_EINTRAG_UNGUELTIG_CODE } from "../server/lib/rechte.mjs";
import { startsaldoFuerJahr, startsaldoWirkung, jahresAnfang } from "../server/lib/stundenkonto-uebertrag.mjs";
import { kontoStandText } from "../src/lib/kontostand.js";
import { person, betrieb, plan, werktage } from "./hilfen/e-konto-bestand.mjs";

const L = { rolle: "leitung", person: "l1", betrieb: 0 };
const WER = { rolle: "leitung", person: "l1", name: "L" };
const mitSa = (m, id, sa) => ({ ...m, personen: m.personen.map((p) => (p.id === id ? { ...p, startsaldo: sa } : p)) });
const ZU = (m, monat, heute) => {
  const r = abschliessen(m, { monat }, WER, new Date(`${heute}T10:00:00Z`), `ma-${monat}`, heute);
  expect(r.status, JSON.stringify(r.grund)).toBeUndefined();
  return r.mandant;
};
const tage = (...mon) => plan(mon.flatMap((x) => werktage(x)), "a1");

describe("B1: nur annehmen, was wirkt", () => {
  it("Normalfall: Kontobeginn 2026-11-01, Person seit 2020 — wirkt, wird angenommen", () => {
    const m = betrieb({ kontobeginn: "2026-11-01" }, tage("2026-11"), [person("a1", { stundenuebertrag: 4 })]);
    const neu = mitSa(m, "a1", { ab: "2026-11-01", stunden: 9 });
    expect(startsaldoWirkung(neu, neu.personen[0])).toEqual({ wirkt: true, grund: null });
    expect(startsaldoZusammen(m, neu, L, "leitung").grund).toBeUndefined();
  });

  it("S1: Kontobeginn 2027-02-01 nach abgeschlossenen Nov/Dez 2026 ohne Kontobeginn — Vorjahreskonto läuft, der Startsaldo wirkte nicht: abgewiesen", () => {
    const alt = ZU(ZU(betrieb({}, tage("2026-11", "2026-12", "2027-01"), [person("a1", { stundenuebertrag: 3 })]), "2026-11", "2026-12-03"), "2026-12", "2027-01-04");
    const mitKb = { ...alt, einstellungen: { ...alt.einstellungen, kontobeginn: "2027-02-01" } };
    const neu = mitSa(mitKb, "a1", { ab: "2027-02-01", stunden: 30 });
    const w = startsaldoWirkung(neu, neu.personen[0]);
    expect(w).toEqual({ wirkt: false, grund: "vorjahr" });
    /* Beleg: das Konto 2027 rechnet vom Dezembersaldo, nicht vom Startsaldo. */
    mitTagesdatum("2027-03-01", () => {
      expect(jahresAnfang(neu, neu.personen[0], 2027, () => 0, undefined).startsaldo).toBeUndefined();
      expect(kontoStandText(neu, neu.personen[0], "2027-02")).not.toContain("mit Startsaldo");
    });
    const r = startsaldoZusammen(mitKb, neu, L, "leitung");
    expect(r.grund).toMatch(/würde nicht wirken/);
    expect(r.grund).toMatch(/Vorjahr/);
    expect(r.grund).toMatch(/nichts geändert/);
    expect(r.mandant).toBeUndefined();
  });

  it("S2: Wiedereintritt-Schutz (Monat mit Konto abgeschlossen, Kontobeginn später neu gesetzt) — abgewiesen, der Grund nennt die frühere Anrechnung", () => {
    const basis = betrieb({ kontobeginn: "2026-11-01" }, tage("2026-11", "2026-12"), [person("a1", { stundenuebertrag: 2 })]);
    const zu = ZU(basis, "2026-11", "2026-12-03");
    const mitKb = { ...zu, einstellungen: { ...zu.einstellungen, kontobeginn: "2027-03-01" } };
    const neu = mitSa(mitKb, "a1", { ab: "2027-03-01", stunden: 12 });
    expect(startsaldoWirkung(neu, neu.personen[0])).toEqual({ wirkt: false, grund: "frueher-angerechnet" });
    expect(jahresAnfang(neu, neu.personen[0], 2027, () => 0, undefined)).toMatchObject({ anfang: 0, startsaldoAngerechnet: 12 });
    const r = startsaldoZusammen(mitKb, neu, L, "leitung");
    expect(r.grund).toMatch(/würde nicht wirken/);
    expect(r.grund).toMatch(/schon früher angerechnet/);
    /* Review B-N1: unabhängig vom Betrag — auch ein Startsaldo 0 wird dort abgewiesen (er bewirkt nichts). */
    for (const h of [0, -4, 7.5]) {
      const n = mitSa(mitKb, "a1", { ab: "2027-03-01", stunden: h });
      expect(startsaldoWirkung(n, n.personen[0]), `Startsaldo ${h}`).toEqual({ wirkt: false, grund: "frueher-angerechnet" });
      expect(startsaldoZusammen(mitKb, n, L, "leitung").grund, `Startsaldo ${h}`).toMatch(/schon früher angerechnet/);
    }
    /* Die Karte fragt mit 0 ab und sieht dort „wirkt nicht“ (kein Eingabefeld). */
    expect(startsaldoWirkung({ ...mitKb }, { ...mitKb.personen[0], startsaldo: { ab: "2027-03-01", stunden: 0 } }).wirkt).toBe(false);
    /* Eintritt erst 2027 (Wiedereintritt am Jahresbeginn): derselbe Schutz. */
    const spaet = { ...mitKb, personen: mitKb.personen.map((p) => ({ ...p, eintritt: "2027-01-01" })), einstellungen: { ...mitKb.einstellungen, kontobeginn: "2027-01-01" } };
    const neu2 = mitSa(spaet, "a1", { ab: "2027-01-01", stunden: 12 });
    expect(startsaldoWirkung(neu2, neu2.personen[0]).wirkt).toBe(false);
    expect(startsaldoZusammen(spaet, neu2, L, "leitung").grund).toMatch(/würde nicht wirken/);
  });

  it("Neueintritt nach dem Jahr des Kontobeginns: kein Konto im Jahr — abgewiesen", () => {
    const m = betrieb({ kontobeginn: "2026-11-01" }, tage("2026-11"), [person("a1", { stundenuebertrag: 0, eintritt: "2027-03-01" })]);
    const neu = mitSa(m, "a1", { ab: "2026-11-01", stunden: 8 });
    expect(startsaldoWirkung(neu, neu.personen[0])).toEqual({ wirkt: false, grund: "kein-konto" });
    const r = startsaldoZusammen(m, neu, L, "leitung");
    expect(r.grund).toMatch(/noch kein Konto/);
    expect(r.grund).not.toMatch(/Vorname|Nachname/);
  });

  it("ein im Bestand vorhandener, nicht wirkender Eintrag bleibt unverändert und blockiert das Speichern nicht (keine stille Änderung)", () => {
    const m = mitSa(betrieb({ kontobeginn: "2026-11-01" }, tage("2026-11"), [person("a1", { eintritt: "2027-03-01" })]), "a1", { ab: "2026-11-01", stunden: 8, am: "x", von: "y" });
    const r = startsaldoZusammen(m, structuredClone(m), L, "leitung");
    expect(r.grund).toBeUndefined();
    expect(r.mandant.personen[0].startsaldo).toEqual({ ab: "2026-11-01", stunden: 8, am: "x", von: "y" });
  });
});

describe("B5: strikt an den Kontobeginn gebunden", () => {
  it("startsaldoFuerJahr: nur wenn `ab` genau der Kontobeginn des Kontos ist", () => {
    const m = betrieb({ kontobeginn: "2026-11-01" }, tage("2026-11"), [person("a1")]);
    const p = (ab) => ({ ...m.personen[0], startsaldo: { ab, stunden: 5 } });
    expect(startsaldoFuerJahr(m, p("2026-11-01"), 2026)).not.toBeNull();
    expect(startsaldoFuerJahr(m, p("2026-12-01"), 2026)).toBeNull();     // gleiches Jahr, anderer Tag: zählt nicht
    expect(startsaldoFuerJahr(m, p("2026-01-01"), 2026)).toBeNull();
    expect(startsaldoFuerJahr(m, p("2026-11-01"), 2027)).toBeNull();
  });

  it("Server: ein anderer Tag als der Kontobeginn wird abgewiesen, der Kontostand ignoriert ihn", () => mitTagesdatum("2026-12-09", () => {
    const m = betrieb({ kontobeginn: "2026-11-01" }, tage("2026-11"), [person("a1", { stundenuebertrag: 1 })]);
    const neu = mitSa(m, "a1", { ab: "2026-12-01", stunden: 50 });
    expect(startsaldoZusammen(m, neu, L, "leitung").grund).toMatch(/passt nicht/);
    const ohneSa = kontoPrognose(m, m.personen[0], "2026-11");
    expect(kontoPrognose(neu, neu.personen[0], "2026-11")).toBe(ohneSa);   // kein Wert wirkt
  }));
});

describe("B6: Gründe ohne Personennamen, Typfehler mit Code", () => {
  const m = betrieb({ kontobeginn: "2026-11-01" }, tage("2026-11"), [person("a1", { vorname: "Erika", nachname: "Musterfrau", stundenuebertrag: 1 })]);
  it("Typfehler und Betragsgrenze: Code STARTSALDO_EINTRAG_UNGUELTIG, Kennung statt Name", () => {
    for (const wert of [{ ab: "2026-11-01", stunden: "viel" }, { ab: "2026-11-01", stunden: 20000 }, { ab: "kein-tag", stunden: 1 }, "x", [1]]) {
      const r = startsaldoZusammen(m, mitSa(m, "a1", wert), L, "leitung");
      expect(r.code, JSON.stringify(wert)).toBe(STARTSALDO_EINTRAG_UNGUELTIG_CODE);
      expect(r.grund).not.toMatch(/Erika|Musterfrau/);
    }
  });
  it("auch Sperre, fehlender Kontobeginn und Wirkung nennen den Namen nicht", () => {
    const grund = [];
    grund.push(startsaldoZusammen({ ...m, einstellungen: {} }, mitSa({ ...m, einstellungen: {} }, "a1", { ab: "2026-11-01", stunden: 1 }), L, "leitung").grund);
    const zu = ZU(m, "2026-11", "2026-12-03");
    grund.push(startsaldoZusammen(zu, mitSa(zu, "a1", { ab: "2026-11-01", stunden: 7 }), L, "leitung").grund);
    const spaet = { ...m, personen: [{ ...m.personen[0], eintritt: "2027-05-01" }] };
    grund.push(startsaldoZusammen(spaet, mitSa(spaet, "a1", { ab: "2026-11-01", stunden: 7 }), L, "leitung").grund);
    for (const g of grund) { expect(g).toBeTruthy(); expect(g).not.toMatch(/Erika|Musterfrau/); }
    expect(grund[1]).toMatch(/Person a1/);
  });
});

describe("B2: Entfernen sendet null", () => {
  it("die Oberflächenaktion setzt startsaldo: null (kein Löschen des Feldes) und der Server entfernt den Eintrag", () => {
    const quelle = readFileSync(new URL("../src/app/aktionen/stammdaten.js", import.meta.url), "utf8");
    expect(quelle).toMatch(/if \(stunden === null\) return \{ \.\.\.p, startsaldo: null \};/);
    expect(quelle).not.toMatch(/const \{ startsaldo: _w, \.\.\.rest \} = p/);
    const m = mitSa(betrieb({ kontobeginn: "2026-11-01" }, tage("2026-11"), [person("a1", { stundenuebertrag: 4 })]), "a1", { ab: "2026-11-01", stunden: 9, am: "x", von: "y" });
    /* Genau das, was die Aktion erzeugt. */
    const gesendet = { ...m, personen: m.personen.map((p) => ({ ...p, startsaldo: null })) };
    const r = startsaldoZusammen(m, gesendet, L, "leitung");
    expect(r.grund).toBeUndefined();
    expect("startsaldo" in r.mandant.personen[0]).toBe(false);
    /* Gegenprobe: ein fehlendes Feld ließe den Eintrag stehen (Vollschreiben ohne Feld = unverändert). */
    const fehlend = { ...m, personen: m.personen.map(({ startsaldo: _s, ...p }) => p) };
    expect(startsaldoZusammen(m, fehlend, L, "leitung").mandant.personen[0].startsaldo).toMatchObject({ stunden: 9 });
    expect(startsaldoEintragProtokollZeilen({ mandanten: [m] }, { mandanten: [r.mandant] })[0]).toContain("kein Startsaldo");
  });
});

describe("B4: Hinweis „Übertrag geändert“ nicht wegen Startsaldo statt Übertrag", () => {
  it("Kontobeginnmonat mit Startsaldo und Folgemonat: kein uebertragGeaendert", () => {
    const m0 = mitSa(betrieb({ kontobeginn: "2026-11-01" }, tage("2026-11", "2026-12"), [person("a1", { stundenuebertrag: 5 })]), "a1", { ab: "2026-11-01", stunden: 40 });
    const nov = ZU(m0, "2026-11", "2026-12-03");
    const dez = ZU(nov, "2026-12", "2027-01-04");
    expect(datevHinweise(dez, "2026-12").uebertragGeaendert).toEqual([]);
    expect(dez.istEingefroren["a1|2026-11"].sa).toEqual({ ab: "2026-11-01", h: 40 });
  });
  it("ein echter Unterschied des Übertrags ohne Startsaldo wird weiter gemeldet", () => {
    const m0 = betrieb({ kontobeginn: "2026-11-01" }, tage("2026-11", "2026-12"), [person("a1", { stundenuebertrag: 5 })]);
    const nov = ZU(m0, "2026-11", "2026-12-03");
    const geaendert = { ...nov, istEingefroren: { ...nov.istEingefroren, "a1|2026-11": { ...nov.istEingefroren["a1|2026-11"], ue: 99 } } };
    const dez = ZU(geaendert, "2026-12", "2027-01-04");
    expect(datevHinweise(dez, "2026-12").uebertragGeaendert.length).toBe(1);
  });
});

describe("B1: Karte", () => {
  it("zeigt „wirkt nicht“ und bietet dort keine Eingabe an; die Wirkung kommt aus derselben Funktion wie der Server", () => {
    const karte = readFileSync(new URL("../src/ansichten/offline-schalter.jsx", import.meta.url), "utf8");
    expect(karte).toContain("startsaldoWirkung(");
    expect(karte).toContain('data-vermerk="startsaldo-wirkt-nicht"');
    expect(karte).toContain('data-vermerk="startsaldo-nicht-moeglich"');
    expect(readFileSync(new URL("../server/lib/rechte.mjs", import.meta.url), "utf8")).toContain("startsaldoWirkung(");
  });
});

describe("Zufallsgegenprobe (festes Saatkorn): angenommen genau dann, wenn es wirkt; abgewiesen ohne Einfluss; angenommen genau Startsaldo minus Stundenübertrag", () => {
  const saat = (n) => () => { n = (n * 1664525 + 1013904223) % 4294967296; return n / 4294967296; };
  it("300 Betriebe mit zufälligem Kontobeginn, Eintritt, Abschlüssen, Stundenübertrag und Startsaldo", () => mitTagesdatum("2027-04-15", () => {
    const z = saat(20261209), wahl = (l) => l[Math.floor(z() * l.length)];
    const MON = ["2026-09", "2026-10", "2026-11", "2026-12", "2027-01", "2027-02", "2027-03"];
    let angenommen = 0, abgewiesen = 0;
    for (let i = 0; i < 300; i++) {
      const kb = wahl(["2026-10-01", "2026-11-01", "2026-12-01", "2027-01-01", "2027-02-01", "2027-03-01"]);
      const eintritt = wahl(["2020-01-01", "2026-10-15", "2026-12-01", "2027-02-01", "2027-06-01"]);
      const ue = wahl([0, 3, -2.5, 10]), sa = wahl([20, -12, 0, 7.5]);
      let m = betrieb({}, tage(...MON), [person("a1", { stundenuebertrag: ue, eintritt })]);
      const nZu = Math.floor(z() * 4);       // 0 bis 3 Monate ab September 2026 abschließen, danach den Kontobeginn setzen
      for (let k = 0; k < nZu; k++) m = ZU(m, MON[k], `2027-0${k + 1}-20`);
      m = { ...m, einstellungen: { ...m.einstellungen, kontobeginn: kb } };
      const neu = mitSa(m, "a1", { ab: kb, stunden: sa });
      const r = startsaldoZusammen(m, neu, L, "leitung");
      if (r.grund && /nicht mehr ändern/.test(r.grund)) continue;
      const diffs = MON.filter((x) => x >= kb.slice(0, 7) && x >= eintritt.slice(0, 7) && !(m.istEingefroren || {})[`a1|${x}`]).map((x) => {
        const a = kontoPrognose(m, m.personen[0], x), b = kontoPrognose(neu, neu.personen[0], x);
        return Number.isFinite(a) && Number.isFinite(b) ? Math.round((b - a) * 10) / 10 : null;
      });
      if (r.grund) {
        abgewiesen++;
        expect(r.grund, `Fall ${i}`).toMatch(/würde nicht wirken/);
        expect(diffs.every((d) => d === 0 || d === null), `Fall ${i}: abgewiesen, aber Wirkung ${diffs} ${JSON.stringify({ kb, eintritt, ue, sa, nZu, grund: r.grund })}`).toBe(true);
      } else {
        angenommen++;
        const erwartet = Math.round((sa - ue) * 10) / 10;
        for (const d of diffs.filter((x) => x !== null)) expect(d, `Fall ${i} ${diffs} ${JSON.stringify({ kb, eintritt, ue, sa, nZu })}`).toBe(erwartet);
        expect(startsaldoWirkung(r.mandant, r.mandant.personen[0]).wirkt, `Fall ${i}`).toBe(true);
      }
    }
    expect(angenommen).toBeGreaterThan(20);
    expect(abgewiesen).toBeGreaterThan(20);
  }));
});
