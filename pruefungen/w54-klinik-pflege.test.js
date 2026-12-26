/* ==========================================================================
   W54 — Klinik enthält Pflege ohne Doppelberechnung (Betreiberentscheidung P-4, bestätigt 04.12.2026 09:00 Nr. 4)

   „Keine bloße Textkorrektur“: Das Klinik-Paket nutzt die enthaltenen Pflegefunktionen ohne zusätzlich kostenpflichtiges
   Pflegepaket. Gemeinsame Module werden nicht doppelt implementiert, nicht doppelt abgerechnet und nicht auf
   Inklusivkontingente angerechnet. Modulschalter, Rollen, fachliche Voraussetzungen und rechtliche Freigabebedingungen
   bleiben wirksam. Keine voreilige kommerzielle Freigabe (Zustand der Pakete unverändert).
   Geprüft: Paketregister, Freischaltung, Rechte, Preisberechnung (App und Server), Betreiberkonsole, Website, Doku.
   ========================================================================== */
import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { BRANCHENMODULE, modulGebucht, modulAktiv, modulNurLesen } from "../server/lib/branchenmodule.mjs";
import { PAKET_MERKMALE, paketZustand, paketBuchbar, PAKET_FREIGABEN } from "../server/lib/paketstand.mjs";
import { PAKETE, kannMerkmal, paketBeschreibung, PAKETE_ROH } from "../server/lib/paketliste.mjs";
import { preisRechnen, AKTUELLE_PREISVERSION, PREISVERSION_1219, preisversion } from "../server/lib/preise.mjs";
import { paketkosten } from "../src/stufen.js";

const WURZEL = new URL("..", import.meta.url).pathname;
const lies = (p) => readFileSync(join(WURZEL, p), "utf8");
const PFLEGE_MODULE = BRANCHENMODULE.filter((x) => x.pakete.includes("pflege"));
const an = (ids) => ({ einstellungen: { branchenmodule: Object.fromEntries(ids.map((id) => [id, { an: true }])) } });

describe("W54 Paketregister: Klinik enthält die Pflegefunktionen", () => {
  it("jedes Merkmal des Pflegepakets ist auch Merkmal des Klinikpakets", () => {
    for (const x of PAKET_MERKMALE.pflege) expect(PAKET_MERKMALE.klinik, x).toContain(x);
  });

  it("jedes Pflege-Modul der Registry gehört auch zur Klinik — ein Modul, nicht zwei (keine Doppelimplementierung)", () => {
    expect(PFLEGE_MODULE.length).toBeGreaterThan(0);
    for (const x of PFLEGE_MODULE) expect(x.pakete, x.id).toContain("klinik");
    const merkmale = BRANCHENMODULE.map((x) => x.merkmal);
    expect(new Set(merkmale).size).toBe(merkmale.length);
  });

  it("die Preisquelle nennt dieselbe Enthaltensbeziehung (Klinik → Pflege)", () => {
    expect(preisversion(PREISVERSION_1219).paketEnthaelt.klinik).toEqual(["pflege"]);
    expect(preisversion(AKTUELLE_PREISVERSION).paketEnthaelt.klinik).toEqual(["pflegeeinrichtungen", "pflege"]);
  });
});

describe("W54 Freischaltung und Rechte: Klinik allein schaltet die Pflegemodule frei — Schalter bleiben wirksam", () => {
  it("Merkmale und Module der Pflege: mit Klinik allein so gebucht wie mit Pflege allein", () => {
    for (const x of PAKET_MERKMALE.pflege)
      expect(kannMerkmal({ pakete: ["klinik"] }, x), x).toBe(kannMerkmal({ pakete: ["pflege"] }, x));
    for (const x of PFLEGE_MODULE) {
      expect(modulGebucht({ pakete: ["klinik"] }, x.id), x.id).toBe(true);
      expect(modulGebucht({ pakete: ["industrie"] }, x.id), x.id).toBe(false);
    }
  });

  it("ohne eingeschalteten Modulschalter wirkt kein Pflegemodul — auch mit Klinik nicht; eingeschaltet wie mit Pflege", () => {
    for (const x of PFLEGE_MODULE) {
      expect(modulAktiv({ pakete: ["klinik"] }, x.id), x.id).toBe(false);
      expect(modulAktiv({ pakete: ["klinik"], ...an([x.id, ...x.abhaengigVon]) }, x.id), x.id)
        .toBe(modulAktiv({ pakete: ["pflege"], ...an([x.id, ...x.abhaengigVon]) }, x.id));
      expect(modulNurLesen({ pakete: ["klinik"] }, x.id), x.id).toBe(modulNurLesen({ pakete: ["pflege"] }, x.id));
    }
  });

  it("Klinik-Module gehören nicht zur Pflege (die Enthaltensbeziehung gilt nur in eine Richtung)", () => {
    for (const x of BRANCHENMODULE.filter((m) => m.pakete.includes("klinik") && !PAKET_MERKMALE.pflege.includes(m.merkmal)))
      expect(modulGebucht({ pakete: ["pflege"] }, x.id), x.id).toBe(false);
  });
});

describe("W54 Preisberechnung: keine Doppelberechnung, kein Inklusivplatz für Enthaltenes", () => {
  const berechnen = (tarif, pakete) => preisRechnen(PREISVERSION_1219, { tarif, planer: 1, standortPersonen: [10], pakete });
  const paketposten = (r) => r.posten.filter((p) => p.art === "paket");

  it("Server: Klinik plus Pflege kostet wie Klinik allein; Pflege steht als enthalten mit 0", () => {
    const allein = berechnen("pro", ["klinik"]), beide = berechnen("pro", ["klinik", "pflege"]);
    expect(beide.zwischensumme).toBe(allein.zwischensumme);
    expect(beide.gesamt).toBe(allein.gesamt);
    expect(paketposten(beide).find((p) => p.id === "pflege")).toMatchObject({ betrag: 0, status: "in Klinik enthalten" });
  });

  it("Server: im Enterprise-Inklusivplatz zählt Pflege nicht — Klinik & Sicherheit inklusive, Industrie wird berechnet (2026-12-19: 2 inkl.)", () => {
    const r = berechnen("enterprise", ["pflege", "klinik", "sicherheit", "industrie"]);
    const p = Object.fromEntries(paketposten(r).map((x) => [x.id, x]));
    expect(p.klinik).toMatchObject({ status: "inklusive", betrag: 0 });
    expect(p.sicherheit).toMatchObject({ status: "inklusive", betrag: 0 });
    expect(p.pflege).toMatchObject({ betrag: 0, status: "in Klinik enthalten" });
    expect(p.industrie).toMatchObject({ status: "berechnet", betrag: preisversion(PREISVERSION_1219).pakete.industrie });
  });

  it("App (Rechner): dieselbe Rechnung — Pflege enthalten, kein Inklusivplatz, Summe wie ohne Pflege", () => {
    /* Gegenprobe mit gedachter Betreiberfreigabe (nur hier im Test; PAKET_FREIGABEN bleibt leer). */
    const f = { stufe: "buchbar", datum: "2026-12-04", von: "Pruefung", nachweis: "Gegenprobe W54" };
    const frei = { klinik: f, pflege: f, industrie: f };
    const mit = paketkosten(["klinik", "pflege", "industrie"], 1, BRANCHENMODULE, frei, false, undefined, PREISVERSION_1219);
    const ohne = paketkosten(["klinik", "industrie"], 1, BRANCHENMODULE, frei, false, undefined, PREISVERSION_1219);
    expect(mit.summe).toBe(ohne.summe);
    expect(mit.summe).toBe(preisversion(PREISVERSION_1219).pakete.industrie);
    expect(mit.enthalten.map((x) => x.id)).toEqual(["pflege"]);
    expect(mit.frei.map((x) => x.id)).toEqual(["klinik"]);
    expect(mit.frei.map((x) => x.id)).not.toContain("pflege");
    expect(mit.zahlend.map((x) => x.id)).not.toContain("pflege");
  });
});

describe("W54 Paketstatus Klinik und Pflege", () => {
  it("Pflege und Klinik seit 2026-12-19 beide auf Zustand 5 (buchbar); Gegenprobe {} = Zustand 3", () => {
    expect(Object.keys(PAKET_FREIGABEN).sort()).toEqual(["ambulante_pflege", "industrie", "klinik", "komplexe_wechselschicht", "logistik", "pflege", "sicherheit", "werk_objektschutz"]);
    expect(paketBuchbar("pflege")).toBe(true);
    expect(paketZustand("pflege")).toBe(5);
    expect(paketBuchbar("klinik")).toBe(true);
    expect(paketZustand("klinik")).toBe(5);
    expect(paketBuchbar("klinik", BRANCHENMODULE, {})).toBe(false);
    expect(paketZustand("klinik", BRANCHENMODULE, {})).toBe(3);
  });
});

describe("W54 Betreiberkonsole, Website und Dokumentation nennen denselben Umfang", () => {
  it("Paketbeschreibung (Betreiberkonsole „Branchenpakete“): Klinik nennt die Pflegemodule und dass Pflege enthalten ist", () => {
    const klinik = PAKETE.find((p) => p.id === "klinik");
    for (const x of PFLEGE_MODULE) expect(klinik.beschreibung, x.name).toContain(x.name);
    expect(klinik.beschreibung).toMatch(/enthält (das Paket )?Pflege/i);
    expect(paketBeschreibung(PAKETE_ROH.find((p) => p.id === "pflege"))).not.toMatch(/Rotation|Funktionsdienst/);
  });

  it("Website: preise.json führt die Pflegemodule im Klinik-Umfang, der Kurztext nennt Pflege als enthalten", () => {
    const daten = JSON.parse(lies("website/preise.json"));
    const finde = (o) => (o && typeof o === "object" ? (o.id === "klinik" && o.umfang ? o : Object.values(o).map(finde).find(Boolean)) : null);
    const klinik = finde(daten);
    expect(klinik).toBeTruthy();
    expect(klinik.enthaelt).toContain("pflege");
    for (const x of PFLEGE_MODULE) expect(klinik.umfang.module.map((m) => m.id), x.id).toContain(x.id);
    const q = lies("website/build.py");
    const block = q.slice(q.indexOf('dict(id="klinik"'), q.indexOf('dict(id="industrie"'));
    expect(block).toMatch(/enthält (das Paket )?Pflege/i);
  });

  it("Dokumentation: die Paketzuordnung (P-4) ist beschrieben", () => {
    const doku = lies("docs/acc45/W54-KLINIK-PFLEGE.md");
    expect(doku).toMatch(/P-4/);
    expect(doku).toMatch(/Doppel/);
    expect(doku).toMatch(/Modulschalter/);
    expect(doku).toMatch(/nicht buchbar|keine kommerzielle Freigabe/i);
  });
});
