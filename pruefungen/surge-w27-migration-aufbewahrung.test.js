/* ==========================================================================
   SURGE-W27 — Migration, Backup/Restore & Aufbewahrung 2026→2027 Hardening
   // zeit-ok: Lock-Datei-Zeitstempel für frische Sperrerkennung

   Geprüft werden:
   1. Schema-Migrationen (src/migration.js): Stufen 5→9, Idempotenz,
      Unbekannte-Felder-Erhalt (inkl. zyklus), Fail-closed bei korrupten/
      abgeschnittenen Eingaben und Prototyp-Schlüsseln (__proto__,
      constructor, prototype) sowie Branchenwerten auf Object.prototype.
   2. Gesetzliche Aufbewahrungsgrenzen 2026→2027 (src/aufbewahrung.js,
      server/lib/datenschutzlauf.mjs, heuteBerlin): Schaltjahr-/Jahresende,
      Mindestfrist 24 Monate (§ 16 Abs. 2 ArbZG / § 17 Abs. 1 MiLoG),
      MESZ/MEZ-Zeitumstellung, Mandantentrennung, angeheftet-Bereinigung
      und minusMonate-Fail-closed.
   3. Backup-/Restore-Verifikation & Schlüsselepochen-Sicherheit
      (werkzeug/ablage-sicherung.mjs, server/lib/sicherungen.mjs,
      server/lib/schluesselepoche.mjs): Hash-Abweichung, fehlende Datei,
      überzählige Dateien/Ordner/Symlinks, Prototyp-Schutz beim
      Zurückspielen und Epochen-Reset inkl. Prozesssperren-Schutz.
   ========================================================================== */

import { describe, it, expect, afterEach } from "vitest";
import { mkdtemp, mkdir, readFile, rm, symlink, writeFile } from "node:fs/promises";
import { createHash } from "node:crypto";
import { hostname, tmpdir } from "node:os";
import path from "node:path";

import { VERSION, pruefeBestand, migriere, migrationstext } from "../src/migration.js";
import {
  PLANDATEN_MINDEST,
  minusMonate,
  stichtage,
  vorschau,
  raeumen,
  aufbewahrungFehler,
} from "../src/aufbewahrung.js";
import { datenschutzLauf } from "../server/lib/datenschutzlauf.mjs";
import { heuteBerlin } from "../server/lib/zeiterfassung.mjs";
import { getStore } from "../server/lib/ablage.mjs";
import { bestandLesen, bestandSchreiben } from "../server/lib/bestand.mjs";
import { betriebsSicherung, eigenerBetrieb, betriebWiederherstellen } from "../server/lib/sicherungen.mjs";
import {
  BINDUNG_SCHLUESSEL,
  EPOCHE_DATEI,
  EpochenFehler,
  epocheDateiLesen,
  schluesselEpoche,
  zustandsVerzeichnis,
} from "../server/lib/schluesselepoche.mjs";
import { SPERRDATEI } from "../server/lib/prozesssperre.mjs";
import * as AS from "../werkzeug/ablage-sicherung.mjs";

const sha256 = (b) => createHash("sha256").update(b).digest("hex");

const tmpPfade = [];
const envSicherung = {
  CENTRIC_DATEN: process.env.CENTRIC_DATEN,
  CENTRIC_ZUSTAND: process.env.CENTRIC_ZUSTAND,
  CENTRIC_ABLAGE: process.env.CENTRIC_ABLAGE,
  CENTRIC_PFEFFER: process.env.CENTRIC_PFEFFER,
};

async function neuerTmpOrdner(praefix) {
  const p = await mkdtemp(path.join(tmpdir(), praefix));
  tmpPfade.push(p);
  return p;
}

afterEach(async () => {
  for (const [k, v] of Object.entries(envSicherung)) {
    if (v === undefined) delete process.env[k];
    else process.env[k] = v;
  }
  while (tmpPfade.length) {
    const p = tmpPfade.pop();
    await rm(p, { recursive: true, force: true });
  }
});

/* ==========================================================================
   1. Schema-Migrationen (src/migration.js)
   ========================================================================== */
describe("1. Schema-Migrationen (src/migration.js)", () => {
  it("hebt einen v5-Snapshot schrittweise auf VERSION=9, bewahrt unbekannte Felder überall und ist idempotent", () => {
    expect(VERSION).toBe(9);
    const v5 = {
      version: 5,
      stand: 12,
      unbekanntWurzel: { beleg: "2026-Q4", aktiv: true },
      mandanten: [
        {
          id: "m-1",
          name: "Werk Nord",
          branche: "industrie",
          pakete: ["industrie", "sonstige", "sonderpaket"],
          unbekanntMandant: "bleibt-erhalten",
          zyklus: {
            wochen: 2,
            tage: ["F", "S", "N"],
            unbekanntZyklus: "schichtanker-meta",
          },
          einstellungen: {
            wochenstunden: 38.5,
            unbekanntEinstellung: 7,
          },
        },
        {
          id: "m-2",
          name: "Klinik Süd",
          branche: "krankenhaus",
          aufbewahrung: {
            plandatenMonate: 36,
            stammdatenMonate: 12,
            gruendeMonate: 6,
            zuletztGeraeumt: "2026-11-01",
            unbekanntAufbewahrung: "intern",
          },
          zyklus: {
            wochen: 1,
            vorlage: "standard-1w",
            tage: ["F", "F", "S", "S", "N", "-", "-", "EXTRA"],
          },
          matrix: { leitung: ["org.edit"], sondergruppe: ["plan.read"] },
          einstellungen: {
            sollWochenstunden: 39,
            maxUrlaubJeEinheit: 4,
          },
        },
      ],
    };
    const vorMigrationJson = JSON.stringify(v5);

    const eins = migriere(v5);
    expect(eins.ok).toBe(true);
    expect(eins.von).toBe(5);
    expect(eins.nach).toBe(9);
    expect(eins.schritte).toBe(4);
    /* Eingabe bleibt unverändert (keine Seiteneffekte). */
    expect(JSON.stringify(v5)).toBe(vorMigrationJson);

    const b = eins.bestand;
    expect(b.version).toBe(9);
    expect(b.unbekanntWurzel).toEqual({ beleg: "2026-Q4", aktiv: true });

    const m1 = b.mandanten[0];
    expect(m1.branche).toBe("produktion");
    expect(m1.pakete).toEqual(["industrie", "sonstiges", "sonderpaket"]);
    expect(m1.unbekanntMandant).toBe("bleibt-erhalten");
    expect(m1.aufbewahrung).toEqual({
      plandatenMonate: 24,
      stammdatenMonate: 6,
      gruendeMonate: 3,
      zuletztGeraeumt: null,
    });
    expect(m1.zyklus).toEqual({
      wochen: 2,
      vorlage: null,
      tage: ["F", "S", "N", "-", "-", "-", "-", "-", "-", "-", "-", "-", "-", "-"],
      unbekanntZyklus: "schichtanker-meta",
    });
    expect(m1.matrix).toBeNull();
    expect(m1.einstellungen).toEqual({
      wochenstunden: 38.5,
      sollWochenstunden: 38.5,
      maxUrlaubJeEinheit: 2,
      unbekanntEinstellung: 7,
    });

    const m2 = b.mandanten[1];
    expect(m2.branche).toBe("klinik");
    expect(m2.aufbewahrung.plandatenMonate).toBe(36);
    expect(m2.aufbewahrung.unbekanntAufbewahrung).toBe("intern");
    /* Zu langer Zyklus wird nicht gekürzt. */
    expect(m2.zyklus.tage).toHaveLength(8);
    expect(m2.matrix).toEqual({ leitung: ["org.edit"], sondergruppe: ["plan.read"] });
    expect(m2.einstellungen.wochenstunden).toBe(39);
    expect(m2.einstellungen.maxUrlaubJeEinheit).toBe(4);

    /* Idempotenz: zweiter Lauf ändert nichts und macht 0 Schritte. */
    const zwei = migriere(b);
    expect(zwei).toEqual({ ok: true, bestand: b, von: 9, nach: 9, schritte: 0 });
    expect(JSON.stringify(zwei.bestand)).toBe(JSON.stringify(b));
  });

  it("schließt fail-closed bei neueren/lückenhaften Versionen, korrupten/abgeschnittenen JSON-Eingaben und Typfehlern", () => {
    /* Zu neue Version wird nie überschrieben. */
    const zuNeu = { version: VERSION + 1, mandanten: [{ id: "m1", zukunftsFeld: 99 }] };
    const rNeu = migriere(zuNeu);
    expect(rNeu).toEqual({ ok: false, grund: "zuNeu", version: VERSION + 1, erwartet: VERSION });
    expect(migrationstext(rNeu).neuladen).toBe(true);

    /* Versionslücke (v4 hat keine Stufe). */
    const rLuecke = migriere({ version: 4, mandanten: [] });
    expect(rLuecke).toEqual({ ok: false, grund: "luecke", version: 4, erwartet: VERSION });
    expect(migrationstext(rLuecke).neuladen).toBe(false);

    /* Abgeschnittenes/korruptes JSON sowie Nicht-Objekte schlagen fail-closed fehl. */
    for (const korrupt of [
      null,
      undefined,
      "",
      '{"version":5,"mandanten":[{"id":"m1"',
      '{"version":9,"mandanten":[]}',
      42,
      true,
      [],
      Object.assign([], { version: 9 }),
    ]) {
      let geparst = korrupt;
      if (typeof korrupt === "string" && korrupt.startsWith("{")) {
        try { geparst = JSON.parse(korrupt); } catch { geparst = null; }
        /* Auch der rohe String selbst muss an migriere fail-closed scheitern. */
        expect(migriere(korrupt).ok).toBe(false);
      }
      if (korrupt !== '{"version":9,"mandanten":[]}') {
        expect(migriere(geparst).ok).toBe(false);
      }
    }

    /* Keine Typ-Koerzierung von null / "" / Boolean / Array / Bruchzahl auf Versionsnummern. */
    for (const falscheVersion of [null, undefined, "", "   ", false, true, [9], [5], {}, 5.5, 9.5, NaN, Infinity, -Infinity]) {
      expect(pruefeBestand({ version: falscheVersion }).lage).toBe("unbekannt");
      expect(migriere({ version: falscheVersion, mandanten: [] })).toMatchObject({ ok: false, grund: "unbekannt" });
    }

    /* Korrupte mandanten-Struktur wird auch auf aktueller Version 9 fail-closed abgewiesen. */
    for (const kaputteMandanten of ["kein-array", 123, {}, [null], ["text"], [[]]]) {
      expect(migriere({ version: 5, mandanten: kaputteMandanten }).ok).toBe(false);
      expect(migriere({ version: VERSION, mandanten: kaputteMandanten }).ok).toBe(false);
    }
  });

  it("blockiert Prototype-Pollution-Schlüssel (__proto__, constructor, prototype) und schützt Object.prototype-Lookups", () => {
    const payloads = [
      '{"version":5,"__proto__":{"pollutedW27":true},"mandanten":[]}',
      '{"version":9,"__proto__":{"pollutedW27":true},"mandanten":[]}',
      '{"version":5,"constructor":{"prototype":{"pollutedW27":true}},"mandanten":[]}',
      '{"version":5,"prototype":{"pollutedW27":true},"mandanten":[]}',
      '{"version":6,"mandanten":[{"id":"m1","__proto__":{"pollutedW27":true}}]}',
      '{"version":7,"mandanten":[{"id":"m1","einstellungen":{"constructor":{"pollutedW27":true}}}]}',
      '{"version":8,"mandanten":[{"id":"m1","aufbewahrung":{"prototype":{"pollutedW27":true}}}]}',
    ];
    for (const raw of payloads) {
      const parsed = JSON.parse(raw);
      const erg = migriere(parsed);
      expect(erg.ok, raw).toBe(false);
      expect(({}).pollutedW27).toBeUndefined();
    }

    /* Zyklisches Objekt mit verbotenem Schlüssel führt weder zu Endlosschleife noch zu Erfolg. */
    const zyklisch = { version: 5, mandanten: [{ id: "m1" }] };
    zyklisch.mandanten[0].schleife = zyklisch;
    Object.defineProperty(zyklisch.mandanten[0], "__proto__", {
      value: { pollutedW27: true },
      enumerable: true,
      configurable: true,
    });
    expect(migriere(zyklisch).ok).toBe(false);
    expect(({}).pollutedW27).toBeUndefined();

    /* String-Werte wie "constructor" oder "__proto__" in branche dürfen in Stufe 8→9 nicht auf Object.prototype treffen. */
    for (const branche of ["__proto__", "constructor", "prototype", "toString", "valueOf", "hasOwnProperty"]) {
      const erg = migriere({
        version: 8,
        mandanten: [{ id: "m1", branche, pakete: [branche, "sonstige"] }],
      });
      expect(erg.ok, branche).toBe(true);
      expect(typeof erg.bestand.mandanten[0].branche).toBe("string");
      expect(erg.bestand.mandanten[0].branche).toBe(branche);
      /* Unbekannte Branche: Mandant bleibt laut Stufe 8→9 unverändert. */
      expect(erg.bestand.mandanten[0].pakete).toEqual([branche, "sonstige"]);
    }
  });
});

/* ==========================================================================
   2. Aufbewahrung & Fristgrenzen 2026→2027 (src/aufbewahrung.js)
   ========================================================================== */
describe("2. Aufbewahrung 2026→2027 (Schaltjahr, Jahreswechsel, DST, Mandantentrennung)", () => {
  it("rechnet minusMonate und stichtage exakt über Jahreswechsel 2026→2027, Schaltjahre und weist ungültige Eingaben ab", () => {
    expect(PLANDATEN_MINDEST).toBe(24);

    /* Jahreswechsel 2026-12-31 → 2027-01-01 */
    const mStandard = { id: "m1", aufbewahrung: { plandatenMonate: 24, stammdatenMonate: 6, gruendeMonate: 3 } };
    expect(stichtage(mStandard, "2026-12-31")).toEqual(expect.objectContaining({
      plan: "2024-12-31",
      stamm: "2026-06-30", /* 31.12. minus 6 Monate = 30.06. (Deckelung!) */
      grund: "2026-09-30", /* 31.12. minus 3 Monate = 30.09. (Deckelung!) */
      standort: "2026-09-30",
    }));
    expect(stichtage(mStandard, "2027-01-01")).toEqual(expect.objectContaining({
      plan: "2025-01-01",
      stamm: "2026-07-01",
      grund: "2026-10-01",
      standort: "2026-10-01",
    }));

    /* Schaltjahr-Kanten: 2024 (Schaltjahr) → 2026 (kein Schaltjahr) → 2027 (kein Schaltjahr) → 2028 (Schaltjahr) */
    expect(minusMonate("2026-02-28", 24)).toBe("2024-02-28");
    expect(minusMonate("2026-03-01", 24)).toBe("2024-03-01");
    expect(minusMonate("2027-02-28", 24)).toBe("2025-02-28");
    expect(minusMonate("2027-03-31", 1)).toBe("2027-02-28");
    expect(minusMonate("2027-05-31", 3)).toBe("2027-02-28");
    expect(minusMonate("2028-02-29", 24)).toBe("2026-02-28");
    expect(minusMonate("2028-03-31", 1)).toBe("2028-02-29");

    /* Dreistellige Jahre behalten vierstellige ISO-Ordnung ("0943-..." < "2026-..."). */
    const weitZurueck = minusMonate("2026-11-02", 13000);
    expect(weitZurueck).toBe("0943-07-02");
    expect("2026-11-02" < weitZurueck).toBe(false);

    /* Fail-closed (RangeError) bei ungültigen Kalendertagen (z. B. 2027-02-29) und ungültigen/negativen Fristen. */
    for (const badTag of ["2027-02-29", "2026-02-29", "2026-13-01", "2026-01", "", "kein-datum", null, undefined]) {
      expect(() => minusMonate(badTag, 24), String(badTag)).toThrow(RangeError);
    }
    for (const badMonate of [-1, -24, 1.5, NaN, Infinity, -Infinity, null, "", "abc", true]) {
      expect(() => minusMonate("2027-01-01", badMonate), String(badMonate)).toThrow(RangeError);
    }
  });

  it("erzwingt die 24-Monats-Untergrenze am Jahreswechsel 2026→2027, räumt angeheftet auch bei gesamt===0 und schützt Prototypen", () => {
    const protoAbw = JSON.parse('{"__proto__":{"pollutedPlan":true},"p1|2024-12-31":"F","p1|2025-01-01":"S"}');
    const m = {
      id: "m-grenze",
      aufbewahrung: { plandatenMonate: 6, stammdatenMonate: 6, gruendeMonate: 3 },
      personen: [
        { id: "p1", vorname: "Anna", nachname: "Aktiv", austritt: null },
        { id: "p-aus30", vorname: "Ben", nachname: "Juni", austritt: "2026-06-30", email: "ben@example.org" },
        { id: "p-aus01", vorname: "Clara", nachname: "Juli", austritt: "2026-07-01", email: "clara@example.org" },
      ],
      abweichungen: protoAbw,
      erfassung: { "p1|2024-12-31": { start: "06:00" }, "p1|2025-01-01": { start: "14:00" } },
      einstempeln: {
        "p1|2024-12-31": { start: "06:00", geoStart: "ok" },
        "p1|2026-09-30": { start: "06:00", geoStart: "ok" },
        "p1|2026-10-01": { start: "06:00", geoStart: "ok" },
      },
      abwesenheiten: [
        { id: "abw-sep", personId: "p1", art: "krank", von: "2026-09-29", bis: "2026-09-30", notiz: "Fieber" },
        { id: "abw-okt", personId: "p1", art: "krank", von: "2026-10-01", bis: "2026-10-01", notiz: "Husten" },
      ],
    };

    /* Am 2026-12-31: st.plan=2024-12-31 (trotz plandatenMonate=6!), st.stamm=2026-06-30, st.grund=2026-09-30. */
    const vorSilvester = vorschau(m, "2026-12-31");
    expect(vorSilvester.warnung).toMatch(/16 Abs\. 2/);
    expect(vorSilvester.stichtage.plan).toBe("2024-12-31");
    expect(vorSilvester.planSumme).toBe(0); /* 2024-12-31 ist NICHT < 2024-12-31 */
    expect(vorSilvester.personen.map((p) => p.id)).toEqual(["p-aus30"]); /* austritt <= 2026-06-30 */
    expect(vorSilvester.gruende).toBe(0); /* 2026-09-30 ist NICHT < 2026-09-30 */
    /* Am 2026-12-31 ist 2024-12-31 noch nicht als Ganzes fällig (>= st.plan), sein Standort aber älter als 3 Monate (1);
       2026-09-30 ist NICHT < 2026-09-30, daher bleibt dessen Standort am 31.12.2026 noch stehen. */
    expect(vorSilvester.standort).toBe(1);

    /* Am 2027-01-01: st.plan=2025-01-01, st.stamm=2026-07-01, st.grund=2026-10-01. */
    const rNeujahr = raeumen(m, "2027-01-01");
    expect(rNeujahr.bericht.planSumme).toBe(3); /* 2024-12-31 in abweichungen, erfassung, einstempeln */
    expect(Object.keys(rNeujahr.mandant.abweichungen).sort()).toEqual(["__proto__", "p1|2025-01-01"]);
    expect(Object.getPrototypeOf(rNeujahr.mandant.abweichungen)).toBe(Object.prototype);
    expect(({}).pollutedPlan).toBeUndefined();
    expect(rNeujahr.mandant.einstempeln["p1|2026-09-30"].geoStart).toBeUndefined();
    expect(rNeujahr.mandant.einstempeln["p1|2026-09-30"].start).toBe("06:00");
    expect(rNeujahr.mandant.einstempeln["p1|2026-10-01"].geoStart).toBe("ok");
    expect(rNeujahr.mandant.abwesenheiten.find((a) => a.id === "abw-sep").notiz).toBe("");
    expect(rNeujahr.mandant.abwesenheiten.find((a) => a.id === "abw-okt").notiz).toBe("Husten");
    expect(rNeujahr.mandant.personen.find((p) => p.id === "p-aus30").anonym).toBe(true);
    expect(rNeujahr.mandant.personen.find((p) => p.id === "p-aus01").anonym).toBe(true);

    /* angeheftet wird auch dann nach Plandatenfrist bereinigt, wenn sonst nichts fällig ist (plan.gesamt === 0). */
    const nurAngeheftet = {
      id: "m-pin",
      personen: [{ id: "p1", vorname: "A", nachname: "B" }],
      angeheftet: {
        "p1|2024-12-31": { am: "2024-12-01T10:00:00Z", vonRolle: "leitung" },
        "p1|2025-01-01": { am: "2024-12-01T10:00:00Z", vonRolle: "leitung" },
        "unlesbar": { am: "2024-12-01T10:00:00Z" },
      },
    };
    expect(vorschau(nurAngeheftet, "2027-01-01").gesamt).toBe(0);
    const rPin = raeumen(nurAngeheftet, "2027-01-01");
    expect(Object.keys(rPin.mandant.angeheftet).sort()).toEqual(["p1|2025-01-01", "unlesbar"]);
  });

  it("bestimmt den Stichtag in Europe/Berlin exakt über Silvester 2026→2027 und die MESZ/MEZ-Zeitumstellungen 2026/2027", () => {
    /* Silvester 2026 → Neujahr 2027 (MEZ = UTC+1) */
    expect(heuteBerlin(new Date("2026-12-31T22:59:59Z"))).toBe("2026-12-31");
    expect(heuteBerlin(new Date("2026-12-31T23:00:00Z"))).toBe("2027-01-01");

    /* Frühjahrsumstellung 2027-03-28 (MEZ UTC+1 → MESZ UTC+2 um 01:00Z) */
    expect(heuteBerlin(new Date("2027-03-27T22:59:59Z"))).toBe("2027-03-27");
    expect(heuteBerlin(new Date("2027-03-27T23:00:00Z"))).toBe("2027-03-28");
    expect(heuteBerlin(new Date("2027-03-28T00:59:59Z"))).toBe("2027-03-28");
    expect(heuteBerlin(new Date("2027-03-28T01:00:00Z"))).toBe("2027-03-28");
    expect(heuteBerlin(new Date("2027-03-28T21:59:59Z"))).toBe("2027-03-28");
    expect(heuteBerlin(new Date("2027-03-28T22:00:00Z"))).toBe("2027-03-29");

    /* Herbstumstellung 2026-10-25 & 2027-10-31 (MESZ UTC+2 → MEZ UTC+1) */
    expect(heuteBerlin(new Date("2026-10-24T21:59:59Z"))).toBe("2026-10-24");
    expect(heuteBerlin(new Date("2026-10-24T22:00:00Z"))).toBe("2026-10-25");
    expect(heuteBerlin(new Date("2026-10-25T22:59:59Z"))).toBe("2026-10-25");
    expect(heuteBerlin(new Date("2026-10-25T23:00:00Z"))).toBe("2026-10-26");
    expect(heuteBerlin(new Date("2027-10-31T22:59:59Z"))).toBe("2027-10-31");
    expect(heuteBerlin(new Date("2027-10-31T23:00:00Z"))).toBe("2027-11-01");
  });

  it("isoliert Mandanten im Datenschutzlauf am 2027-01-01 (eigene Fristen, ungültiger Nachbarbetrieb fail-closed)", async () => {
    const wurzel = await neuerTmpOrdner("centric-w27-dsgvo-");
    process.env.CENTRIC_DATEN = wurzel;
    process.env.CENTRIC_ZUSTAND = `${wurzel}-zustand`;
    process.env.CENTRIC_ABLAGE = "dateien";
    process.env.CENTRIC_PFEFFER = "pfeffer-nur-zum-pruefen-w27-dsgvo-0123456789";

    const store = getStore({ name: "centric", consistency: "strong" });
    const raum = "raum-w27-mandanten";
    await bestandSchreiben(store, raum, {
      version: 9,
      mandanten: [
        {
          id: "m-24",
          name: "Nord (24M)",
          aufbewahrung: { plandatenMonate: 24, stammdatenMonate: 6, gruendeMonate: 3 },
          personen: [{ id: "p-n", vorname: "Nora", nachname: "Nord" }],
          abweichungen: { "p-n|2024-12-31": "F", "p-n|2025-01-01": "S" },
        },
        {
          id: "m-36",
          name: "Süd (36M)",
          aufbewahrung: { plandatenMonate: 36, stammdatenMonate: 12, gruendeMonate: 6 },
          personen: [{ id: "p-s", vorname: "Sven", nachname: "Süd" }],
          abweichungen: { "p-s|2024-12-31": "F", "p-s|2023-12-31": "N" },
        },
        {
          id: "m-kaputt",
          name: "Ost (ungültige Frist)",
          aufbewahrung: { plandatenMonate: -5 },
          personen: [{ id: "p-o", vorname: "Otto", nachname: "Ost" }],
          abweichungen: { "p-o|2020-01-01": "F" },
        },
      ],
    }, { durch: "Test" });

    expect(aufbewahrungFehler({ plandatenMonate: -5 })).toMatch(/plandatenMonate/);

    /* 2026-12-31T23:30:00Z ist in Berlin bereits 2027-01-01! */
    const vermerk = await datenschutzLauf(store, {
      jetzt: new Date("2026-12-31T23:30:00Z"),
      spur: false,
      modus: "an",
    });

    expect(vermerk.geaendert.map((g) => g.betrieb).sort()).toEqual(["m-24", "m-36"]);
    expect(vermerk.fehler).toEqual([
      expect.objectContaining({ raum, betrieb: "m-kaputt" }),
    ]);

    const gelesen = (await bestandLesen(store, raum)).bestand;
    const m24 = gelesen.mandanten.find((x) => x.id === "m-24");
    const m36 = gelesen.mandanten.find((x) => x.id === "m-36");
    const mKaputt = gelesen.mandanten.find((x) => x.id === "m-kaputt");

    /* m-24: 2024-12-31 gelöscht, 2025-01-01 behalten */
    expect(Object.keys(m24.abweichungen)).toEqual(["p-n|2025-01-01"]);
    expect(m24.aufbewahrung.zuletztGeraeumt).toBe("2027-01-01");

    /* m-36: 2024-12-31 behalten (36M → Stichtag 2024-01-01!), 2023-12-31 gelöscht */
    expect(Object.keys(m36.abweichungen)).toEqual(["p-s|2024-12-31"]);
    expect(m36.aufbewahrung.zuletztGeraeumt).toBe("2027-01-01");

    /* m-kaputt: fail-closed unberührt */
    expect(Object.keys(mKaputt.abweichungen)).toEqual(["p-o|2020-01-01"]);
  });
});

/* ==========================================================================
   3. Backup/Restore-Verifikation & Schlüsselepochen-Sicherheit
   ========================================================================== */
describe("3. Backup/Restore-Verifikation & Schlüsselepoche", () => {
  it("erkennt Hash-Abweichung, fehlende Datei, überzählige Dateien/Ordner/Symlinks und null-Manifeste fail-closed", async () => {
    const basis = await neuerTmpOrdner("centric-w27-bak-");
    const quelle = path.join(basis, "quelle");
    const sichZiel = path.join(basis, "sicherungen");
    const restoreZiel = path.join(basis, "restore");
    process.env.CENTRIC_DATEN = quelle;
    process.env.CENTRIC_ZUSTAND = path.join(basis, "zustand");
    process.env.CENTRIC_ABLAGE = "dateien";
    process.env.CENTRIC_PFEFFER = "pfeffer-nur-zum-pruefen-w27-backup-0123456789";

    const store = getStore({ name: "centric", consistency: "strong" });
    await store.setJSON("kern:r1", { version: 9, mandanten: [{ id: "m1", personen: [] }] });
    const sitzStore = getStore({ name: "centric-sitzungen", consistency: "strong" });
    await sitzStore.setJSON("sk:aabbccdd", { bestand: "r1", mandantId: "m1", epoche: "e".repeat(32), bis: 9999999999999 });
    await sitzStore.setJSON(BINDUNG_SCHLUESSEL, { bindung: "b".repeat(32) });

    const { pfad, manifest } = await AS.sichern({ quelle, ziel: sichZiel, jetzt: new Date("2027-01-02T02:00:00Z") });
    expect((await AS.pruefen(pfad)).ok).toBe(true);
    /* skbindung wird niemals mitgesichert. */
    expect(manifest.dateien.some((d) => d.pfad.includes("skbindung"))).toBe(false);

    const kernKopie = path.join(pfad, "daten", "centric", "kern%3Ar1.json");
    const originalKern = await readFile(kernKopie);

    /* (a) Hash-Mismatch bei identischer Byte-Länge */
    const manipuliert = Buffer.from(originalKern);
    const idx = manipuliert.indexOf(Buffer.from("m1"));
    manipuliert[idx + 1] = "2".charCodeAt(0);
    await writeFile(kernKopie, manipuliert);
    const pHash = await AS.pruefen(pfad);
    expect(pHash.ok).toBe(false);
    expect(pHash.fehler.some((f) => /Prüfsumme weicht ab/.test(f))).toBe(true);
    await expect(AS.wiederherstellen({ sicherung: pfad, ziel: restoreZiel, serverPruefen: false }))
      .rejects.toThrow(/nicht in Ordnung/);
    await writeFile(kernKopie, originalKern);
    expect((await AS.pruefen(pfad)).ok).toBe(true);

    /* (b) Fehlende Datei */
    await rm(kernKopie);
    const pFehlt = await AS.pruefen(pfad);
    expect(pFehlt.ok).toBe(false);
    expect(pFehlt.fehler.some((f) => /Fehlt:/.test(f))).toBe(true);
    await writeFile(kernKopie, originalKern);

    /* (c1) Überzählige Datei im Store-Ordner */
    const extraStoreDatei = path.join(pfad, "daten", "centric", "extra.json");
    await writeFile(extraStoreDatei, "{}");
    const pExtra1 = await AS.pruefen(pfad);
    expect(pExtra1.ok).toBe(false);
    expect(pExtra1.fehler.some((f) => /Nicht im Manifest: centric\/extra\.json/.test(f))).toBe(true);
    await rm(extraStoreDatei);

    /* (c2) Überzähliger (auch leerer) Ordner in daten/ */
    const extraOrdner = path.join(pfad, "daten", "fremd-store");
    await mkdir(extraOrdner);
    const pExtra2 = await AS.pruefen(pfad);
    expect(pExtra2.ok).toBe(false);
    expect(pExtra2.fehler.some((f) => /fremd-store/.test(f))).toBe(true);
    await rm(extraOrdner, { recursive: true, force: true });

    /* (c3) Überzählige Datei im Wurzelverzeichnis der Sicherung */
    const extraWurzelDatei = path.join(pfad, "unerwartet.txt");
    await writeFile(extraWurzelDatei, "fremd");
    const pExtra3 = await AS.pruefen(pfad);
    expect(pExtra3.ok).toBe(false);
    expect(pExtra3.fehler.some((f) => /unerwartet\.txt/.test(f))).toBe(true);
    await rm(extraWurzelDatei);

    /* (c4) Symlink anstelle einer echten Sicherungsdatei */
    const ausserhalb = path.join(basis, "ausserhalb.json");
    await writeFile(ausserhalb, originalKern);
    await rm(kernKopie);
    await symlink(ausserhalb, kernKopie);
    const pLink = await AS.pruefen(pfad);
    expect(pLink.ok).toBe(false);
    await rm(kernKopie);
    await writeFile(kernKopie, originalKern);
    expect((await AS.pruefen(pfad)).ok).toBe(true);

    /* (d) MANIFEST.json = "null" (mit passender Prüfsumme) wirft keinen TypeError, sondern liefert ok: false */
    const nullSich = path.join(basis, "null-sich");
    await mkdir(path.join(nullSich, "daten"), { recursive: true });
    const nullText = "null\n";
    const nullHash = sha256(nullText);
    await writeFile(path.join(nullSich, "MANIFEST.json"), nullText);
    await writeFile(path.join(nullSich, "MANIFEST.sha256"), `${nullHash}\n`);
    await writeFile(path.join(nullSich, "FERTIG"), `FERTIG ${nullHash}\n`);
    const pNull = await AS.pruefen(nullSich);
    expect(pNull.ok).toBe(false);
  });

  it("schützt betriebWiederherstellen vor Object.prototype-Lecks über den in-Operator und isoliert Nachbarmandanten", () => {
    const jetzt = {
      version: 9,
      stand: 3,
      mandanten: [
        {
          id: "m-nachbar",
          name: "Nachbar Unberührt",
          personen: [{ id: "n1", vorname: "N", nachname: "N", rolle: "leitung" }],
          abweichungen: { "n1|2027-01-05": "F" },
        },
        {
          id: "m-eigen",
          name: "Eigen Aktuell",
          status: "aktiv",
          tarif: "pro",
          aufbewahrung: { plandatenMonate: 24, stammdatenMonate: 6, gruendeMonate: 3 },
          personen: [
            { id: "l1", vorname: "Lea", nachname: "Leitung", rolle: "leitung", kalenderGeheim: "aktuell-geheim" },
            { id: "p1", vorname: "Max", nachname: "Muster", rolle: "mitarbeiter" },
          ],
          abweichungen: {},
        },
      ],
    };
    const sitzung = { rolle: "leitung", person: "l1", betrieb: 1 };
    const sicherung = betriebsSicherung(jetzt, eigenerBetrieb(jetzt, sitzung), { stand: 2, durch: "Lea" });
    /* Eigene Eigenschaften "constructor" / "toString" / "__proto__" in der Sicherung (z. B. aus manipuliertem JSON) */
    sicherung.mandant = JSON.parse(JSON.stringify(sicherung.mandant));
    sicherung.mandant.name = "Eigen Aus Sicherung";
    sicherung.mandant.constructor = "manipuliert";
    sicherung.mandant.toString = "manipuliert";
    Object.defineProperty(sicherung.mandant, "__proto__", {
      value: { pollutedRestore: true },
      enumerable: true,
      configurable: true,
      writable: true,
    });
    sicherung.mandant.personen[1].constructor = "manipuliert-person";
    Object.defineProperty(sicherung.mandant.personen[1], "__proto__", {
      value: { pollutedPerson: true },
      enumerable: true,
      configurable: true,
      writable: true,
    });

    const erg = betriebWiederherstellen(jetzt, sicherung, sitzung, {
      marke: "2026-12-30-10-00-00-0001",
      heute: new Date("2026-12-31T23:30:00Z"),
      datenschutz: "an",
    });
    expect(erg.verweigert).toBeUndefined();
    const wieder = erg.bestand.mandanten[1];
    expect(wieder.name).toBe("Eigen Aus Sicherung");
    /* Weder Funktion Object noch das manipulierte Feld darf als eigene Eigenschaft hängen bleiben. */
    expect(Object.hasOwn(wieder, "constructor")).toBe(false);
    expect(Object.hasOwn(wieder, "toString")).toBe(false);
    expect(Object.hasOwn(wieder, "__proto__")).toBe(false);
    expect(Object.getPrototypeOf(wieder)).toBe(Object.prototype);
    expect(Object.hasOwn(wieder.personen[1], "constructor")).toBe(false);
    expect(Object.hasOwn(wieder.personen[1], "__proto__")).toBe(false);
    expect(Object.getPrototypeOf(wieder.personen[1])).toBe(Object.prototype);
    expect(({}).pollutedRestore).toBeUndefined();
    expect(({}).pollutedPerson).toBeUndefined();
    /* Nachbarmandant bleibt bytegleich. */
    expect(erg.bestand.mandanten[0]).toEqual(jetzt.mandanten[0]);
  });

  it("erneuert die Schlüsselepoche bei Wiederherstellung sicher, widerruft Altschlüssel und verweigert schluesselErneuern bei belegter Ablage", async () => {
    const basis = await neuerTmpOrdner("centric-w27-epoche-");
    const daten = path.join(basis, "daten");
    const zustand = path.join(basis, "zustand");
    const sichOrdner = path.join(basis, "sicherungen");

    process.env.CENTRIC_DATEN = daten;
    process.env.CENTRIC_ZUSTAND = zustand;
    process.env.CENTRIC_ABLAGE = "dateien";
    process.env.CENTRIC_PFEFFER = "pfeffer-nur-zum-pruefen-w27-epoche-0123456789";

    /* Überlappung zwischen Ablage und Zustandsverzeichnis (auch über Symlink) ist fail-closed verboten. */
    const linkImDaten = path.join(daten, "zustand-link");
    await mkdir(daten, { recursive: true });
    await mkdir(zustand, { recursive: true });
    await symlink(zustand, linkImDaten);
    process.env.CENTRIC_ZUSTAND = linkImDaten;
    /* linkImDaten zeigt nach außen auf zustand -> realpath löst nach zustand auf (nicht in daten).
       Umgekehrt: Symlink von außen in einen Unterordner von daten MUSS als Überlappung abgewiesen werden! */
    const innen = path.join(daten, "innen");
    await mkdir(innen, { recursive: true });
    const linkNachInnen = path.join(basis, "link-nach-innen");
    await symlink(innen, linkNachInnen);
    process.env.CENTRIC_ZUSTAND = linkNachInnen;
    expect(() => zustandsVerzeichnis()).toThrow(EpochenFehler);
    await rm(linkNachInnen, { force: true });
    await rm(innen, { recursive: true, force: true });
    await rm(linkImDaten, { force: true });
    process.env.CENTRIC_ZUSTAND = zustand;

    const sitzungen = getStore({ name: "centric-sitzungen", consistency: "strong" });
    const store = getStore({ name: "centric", consistency: "strong" });
    await store.setJSON("kern:r-ep", { version: 9, mandanten: [{ id: "m1", personen: [] }] });

    const erste = await schluesselEpoche({ ablage: sitzungen });
    expect(erste.erneuert).toBe("erstmals");
    expect(erste.epoche).toMatch(/^[0-9a-f]{32}$/);

    const skHash = "1".repeat(64);
    await sitzungen.setJSON(`sk:${skHash}`, {
      bestand: "r-ep",
      mandantId: "m1",
      epoche: erste.epoche,
      angelegt: "2026-12-20T10:00:00Z",
      bis: Date.parse("2027-06-01T00:00:00Z"),
    });

    const { pfad: sichPfad } = await AS.sichern({ quelle: daten, ziel: sichOrdner, jetzt: new Date("2026-12-31T12:00:00Z") });

    /* Wiederherstellen ohne --zustand: skbindung fehlt im wiederhergestellten Stand → Server rotiert Epoche & widerruft sk: sofort. */
    await AS.wiederherstellen({
      sicherung: sichPfad,
      ziel: daten,
      ersetzen: true,
      serverPruefen: false,
      zustand: null,
    });
    const nachRestore = await schluesselEpoche({ ablage: sitzungen });
    expect(nachRestore.erneuert).toBe("bindung-fehlt");
    expect(nachRestore.epoche).not.toBe(erste.epoche);
    expect(await sitzungen.get(`sk:${skHash}`, { type: "json" })).toBeNull();
    expect(await sitzungen.get(`skw:${skHash}`, { type: "json" })).toMatchObject({
      grund: "ablage-wiederhergestellt",
    });

    /* schluesselErneuern verweigert den Eingriff auch mit serverPruefen=false, solange ein lebender Fremdprozess .prozess hält! */
    const epVorher = await epocheDateiLesen(zustand);
    await writeFile(
      path.join(daten, SPERRDATEI),
      JSON.stringify({ pid: process.ppid, rechner: hostname(), seit: new Date().toISOString() }),
    );
    await expect(AS.schluesselErneuern({ zustand, daten, serverPruefen: false }))
      .rejects.toThrow(/Prozesssperre|\.prozess|in Benutzung/);
    const epNachBlock = await epocheDateiLesen(zustand);
    expect(epNachBlock.epoche).toBe(epVorher.epoche);

    /* Nach Freigabe der Prozesssperre gelingt schluesselErneuern und vergibt eine frische Zufallsepoche. */
    await rm(path.join(daten, SPERRDATEI), { force: true });
    const erneuert = await AS.schluesselErneuern({ zustand, daten, serverPruefen: false });
    expect(erneuert.epoche).toMatch(/^[0-9a-f]{32}$/);
    expect(erneuert.epoche).not.toBe(epVorher.epoche);
  });
});
