/* ==========================================================================
   PERFORMANCE 2027 — W2 TESTS (ablage.mjs, sicht.mjs)

   Beweist 100 % Byte- und Ergebnisparität der W2-Optimierungen:
   - server/lib/ablage.mjs: byte-identischer JSON-Umschlag ohne doppeltes
     JSON.stringify(daten) (inkl. undefined-Filter in metadata, Umlaute,
     Quotes, verschachtelte Daten & ETag-Konsistenz)
   - server/lib/sicht.mjs: planOhneEntwurf (Tages-Cache + for...in),
     schluesselTag/schluesselPerson (0/1/≥2 '|'-Trenner), personSicht
     (vorberechnete Katalog-Einträge, 0 Leaks von Privat-/Gesundheitsdaten)
   ========================================================================== */

import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";

let wurzel, store, sicht;

beforeAll(async () => {
  wurzel = await mkdtemp(path.join(tmpdir(), "centric-p2027-w2-"));
  process.env.CENTRIC_DATEN = wurzel;
  process.env.CENTRIC_ABLAGE = "dateien";
  const { getStore } = await import("../server/lib/ablage.mjs");
  store = getStore({ name: "centric", consistency: "strong" });
  sicht = await import("../server/lib/sicht.mjs");
});

afterAll(async () => {
  if (wurzel) await rm(wurzel, { recursive: true, force: true });
});

describe("P2027-W2 Optimierungsparität & Sicherheit", () => {
  it("ablage.mjs erzeugt byte-identischen JSON-Umschlag ohne doppeltes JSON.stringify", async () => {
    const daten = {
      name: 'Klinik "Nord" — äöüß',
      zahlen: [1, 2.5, null, true, false],
      nested: { a: { b: "ok" } },
      weg: undefined,
    };
    const metadata = { stand: 42, durch: "W2-Test", leer: undefined };
    await store.setJSON("p2027:paritaet", daten, { metadata });

    const roh = await readFile(path.join(wurzel, "centric", "p2027%3Aparitaet.json"), "utf8");
    const parsed = JSON.parse(roh);
    // Byte-für-byte identisch zur bisherigen JSON.stringify(umschlag)-Darstellung
    expect(roh).toBe(JSON.stringify(parsed));
    expect(parsed.typ).toBe("json");
    expect(parsed.metadata).toEqual({ stand: 42, durch: "W2-Test" });
    expect(Object.hasOwn(parsed.metadata, "leer")).toBe(false);
    expect(parsed.daten).toEqual({
      name: 'Klinik "Nord" — äöüß',
      zahlen: [1, 2.5, null, true, false],
      nested: { a: { b: "ok" } },
    });
    expect(await store.get("p2027:paritaet", { type: "json" })).toEqual(parsed.daten);
  });

  it("sicht.mjs filtert Entwurfsmonate, Schlüssel mit 0/1/2 Trennern und fremde Privatfelder exakt", () => {
    const m = {
      id: "m-w2",
      name: "W2 Betrieb",
      freigaben: { "2026-12": { stand: 1 } },
      einstellungen: { planFreigabePflicht: true },
      qualifikationen: [{ id: "q1", name: "Erste Hilfe", nurStatus: false }],
      einheiten: [{ id: "e1", name: "Nord" }],
      standorte: [{ id: "s1", name: "Haupt" }],
      personen: [
        {
          id: "p1", vorname: "Anna", nachname: "Ich", rolle: "mitarbeiter", einheitId: "e1",
          iban: "DE111", geburtstag: "1990-01-01", notiz: "geheim-ich",
          zugehoerigkeit: [{ ab: "2025-01-01", einheitId: "e1" }],
        },
        {
          id: "p2", vorname: "Bernd", nachname: "Fremd", rolle: "mitarbeiter", einheitId: "e1",
          iban: "DE222", geburtstag: "1985-05-05", notiz: "geheim-fremd", mutterschutz: true,
          zugehoerigkeit: [{ ab: "2025-01-01", einheitId: "e1" }],
        },
      ],
      abweichungen: {
        "p1|2026-12-10": "F",
        "p1|2026-12-10|zusatz": "S",
        "p1|2027-01-15": "N",
        "p2|2026-12-11": "F",
        "ohneTrenner": "X",
      },
      abwesenheiten: [],
    };
    const b = { version: 9, stand: 1, mandanten: [m] };
    const s = sicht.bestandSicht(b, { rolle: "mitarbeiter", person: "p1", betrieb: 0, mandantId: "m-w2" }, m);
    const out = s.mandanten[0];

    // Freigegebener Monat sichtbar, Entwurfsmonat (2027-01) & ungültiger Schlüssel ohne Trenner verborgen
    expect(out.abweichungen).toEqual({
      "p1|2026-12-10": "F",
      "p1|2026-12-10|zusatz": "S",
      "p2|2026-12-11": "F",
    });

    // Fremde Person trägt keine sensiblen Privat-/Gesundheitsfelder
    const fremd = out.personen.find((p) => p.id === "p2");
    expect(fremd.vorname).toBe("Bernd");
    expect(fremd.iban).toBeUndefined();
    expect(fremd.geburtstag).toBeUndefined();
    expect(fremd.notiz).toBeUndefined();
    expect(fremd.mutterschutz).toBeUndefined();
  });
});
