/* ==========================================================================
   S-3 (Betreiberentscheidung Datensicherung 2026-12-03, docs/acc45/ENTSCHEIDUNG-SICHERUNG-2026-12-03.md):
   Sicherungen vor dem Datenschutzlauf — eigene Kategorie, höchstens 7 Tage, keine Verlängerung durch andere Regeln.

     V1  Kategorie: `vorlauf: "datenschutzlauf"` in den Metadaten (neu) oder der bisherige Text „automatisch vor dem
         Datenschutzlauf“ (Altbestand) → Kontingent „vorlauf“, getrennt von den automatischen Sicherungen.
     V2  Frist: älter als 7 Tage → weg, auch als einzige oder neueste; die „20 neuesten“ und die Tages-/Wochenpunkte
         gelten für diese Kategorie nicht. Jüngere bleiben. Sie verdrängen keine automatische Sicherung.
     V3  Begrenzte Sicherung: statt des ganzen Raums je betroffenem Betrieb nur dieser Betrieb (umfang „betrieb“);
         Betriebe ohne fällige Löschung und die oberste Ebene des Raums sind nicht enthalten. Der Rückweg bleibt
         (betriebAusSicherung). Eine Sicherung nur der betroffenen Datensätze genügt nicht (kein Rückweg; siehe
         docs/BETRIEB-SICHERUNG-KONZEPT.md).
     V4  Gelöscht wird weiter nur im Modus „an“ (wie heute); in der Vorschau nur gezählt.
   ========================================================================== */
import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { kontingent, auszuduennen, betriebAusSicherung, VORLAUF_DURCH, VORLAUF_TAGE } from "../server/lib/sicherungen.mjs";
import { sicherungsPlan } from "../server/lib/datenschutzlauf.mjs";

const TAG = 86400000;
const JETZT = new Date("2026-12-03T10:00:00Z");
const eintrag = (key, tageAlt, meta) => ({ key, marke: "x", meta: { zeit: new Date(JETZT.getTime() - tageAlt * TAG).toISOString(), ...meta } });
const VORLAUF = { automatisch: "ja", durch: "automatisch vor dem Datenschutzlauf", vorlauf: "datenschutzlauf", mandantId: "m1" };
const ALT_VORLAUF = { automatisch: "ja", durch: "automatisch vor dem Datenschutzlauf" };
const VERLUST = { automatisch: "ja", durch: "automatisch vor Verlust von 40 %" };

describe("V1 — Kategorie", () => {
  it("vorlauf (neu und Altbestand) getrennt von automatisch, manuell und raumweit", () => {
    expect(VORLAUF_DURCH).toBe("automatisch vor dem Datenschutzlauf");
    expect(VORLAUF_TAGE).toBe(7);
    expect(kontingent(VORLAUF)).toBe("vorlauf");
    expect(kontingent(ALT_VORLAUF)).toBe("vorlauf");
    expect(kontingent(VERLUST)).toBe("automatisch");
    expect(kontingent({ mandantId: "m1" })).toBe("betrieb:m1");
    expect(kontingent({})).toBe("raum");
    /* Nur automatische: eine manuelle Sicherung mit demselben Text bleibt manuell. */
    expect(kontingent({ durch: VORLAUF_DURCH, mandantId: "m1" })).toBe("betrieb:m1");
  });
});

describe("V2 — höchstens 7 Tage, keine Verlängerung", () => {
  it("älter als 7 Tage weg — auch als einzige; jünger bleibt", () => {
    expect(sicherungsPlan([eintrag("v8", 8, VORLAUF)], JETZT).weg).toEqual(["v8"]);
    expect(sicherungsPlan([eintrag("v7", 6.9, VORLAUF)], JETZT).weg).toEqual([]);
    expect(sicherungsPlan([eintrag("a8", 8, ALT_VORLAUF), eintrag("v2", 2, VORLAUF)], JETZT).weg).toEqual(["a8"]);
  });

  it("die 20 neuesten und die Tagespunkte verlängern nicht; Vorlaufkopien verdrängen keine automatische", () => {
    const liste = [...Array.from({ length: 20 }, (_, i) => eintrag(`v${i}`, 8 + i / 100, VORLAUF)),
      ...Array.from({ length: 20 }, (_, i) => eintrag(`a${i}`, 100 + i, VERLUST))];
    const p = sicherungsPlan(liste, JETZT);
    expect(p.weg.filter((k) => k.startsWith("v")).length).toBe(20);
    expect(p.weg.filter((k) => k.startsWith("a"))).toEqual([]);              // die 20 automatischen bleiben (eigene Regel)
    expect(p.behaltenTrotzAlter.some((k) => k.startsWith("v"))).toBe(false);
  });

  it("Ausdünnen beim Anlegen: Vorlaufkopien zählen nicht zu den 20 neuesten automatischen", () => {
    const neu = [...Array.from({ length: 20 }, (_, i) => ({ key: `v${i}`, marke: `2026-12-02-08-00-${String(i).padStart(2, "0")}`, meta: VORLAUF })),
      { key: "alt", marke: "2026-11-01-08-00-00", meta: VERLUST }, { key: "alt2", marke: "2026-11-01-07-00-00", meta: VERLUST }];
    expect(auszuduennen(neu)).toEqual([]);
  });
});

describe("V3/V4 — der Lauf legt je betroffenem Betrieb eine begrenzte Sicherung an", () => {
  let wurzel, laden, B, D;
  beforeAll(async () => {
    wurzel = await mkdtemp(path.join(tmpdir(), "centric-vorlauf-"));
    process.env.CENTRIC_DATEN = wurzel;
    process.env.CENTRIC_ABLAGE = "dateien";
    process.env.CENTRIC_PFEFFER = "pfeffer-nur-zum-pruefen-0123456789";
    const { getStore } = await import("../server/lib/ablage.mjs");
    laden = () => getStore({ name: "centric", consistency: "strong" });
    B = await import("../server/lib/bestand.mjs");
    D = await import("../server/lib/datenschutzlauf.mjs");
  });
  afterAll(async () => { await rm(wurzel, { recursive: true, force: true }); });

  const person = (id, extra = {}) => ({ id, vorname: `V${id}`, nachname: `N${id}`, rolle: "mitarbeiter", bereich: "e1",
    zugehoerigkeit: [{ ab: "2020-01-01", einheitId: "e1" }], ...extra });
  const betrieb = (id, extra = {}) => ({ id, name: `Betrieb ${id}`, einheiten: [{ id: "e1", name: "WB" }],
    dienstarten: [{ id: "F", name: "Früh", start: "06:00", ende: "14:00" }], personen: [person(`${id}p1`)],
    abweichungen: {}, abwesenheiten: [], erfassung: {}, einstempeln: {}, anfragen: [], aenderungen: [], nachrichten: [], ...extra });
  const LAUF = new Date("2026-11-02T03:00:00Z");
  const faellig = { einstempeln: { "m1p1|2024-09-01": { start: "06:00", ende: "14:00" }, "m1p1|2026-10-01": { start: "06:00" } } };

  it("an: nur der betroffene Betrieb, als Betriebssicherung, mit Marke; Rückweg über betriebAusSicherung; nach 7 Tagen weg", async () => {
    const R = "vorlauf-zwei";
    await B.bestandSchreiben(laden(), R, { version: 9, geheim: "oberste-ebene", mandanten: [betrieb("m1", faellig), betrieb("m2")] }, { durch: "Pruefung" });
    await D.datenschutzLauf(laden(), { jetzt: LAUF, spur: false, modus: "an" });
    const { blobs } = await laden().list({ prefix: `sicherung:${R}:` });
    expect(blobs).toHaveLength(1);
    const meta = (await laden().getMetadata(blobs[0].key)).metadata;
    expect(meta).toMatchObject({ automatisch: "ja", durch: VORLAUF_DURCH, vorlauf: "datenschutzlauf", mandantId: "m1" });
    const inhalt = await laden().get(blobs[0].key, { type: "json" });
    expect(inhalt).toMatchObject({ centric: "sicherung", umfang: "betrieb", mandantId: "m1" });
    expect(inhalt.mandanten).toBeUndefined();
    const text = JSON.stringify(inhalt);
    expect(text).not.toContain("Betrieb m2");
    expect(text).not.toContain("oberste-ebene");
    expect(text).toContain("m1p1|2024-09-01");                           // der Rückweg hält, was der Lauf entfernt
    expect(betriebAusSicherung(inhalt, "m1").einstempeln["m1p1|2024-09-01"]).toBeTruthy();

    /* 8 Tage später: der nächste Lauf (an) räumt die Kopie weg, obwohl sie die einzige ihrer Kategorie ist. */
    await D.datenschutzLauf(laden(), { jetzt: new Date(LAUF.getTime() + 8 * TAG), spur: false, modus: "an" });
    expect((await laden().list({ prefix: `sicherung:${R}:` })).blobs).toHaveLength(0);
  });

  it("Vorschau: legt nichts an und löscht keine Vorlaufkopie (nur gezählt)", async () => {
    const R = "vorlauf-vorschau";
    await B.bestandSchreiben(laden(), R, { version: 9, mandanten: [betrieb("m1", faellig)] }, { durch: "Pruefung" });
    await D.datenschutzLauf(laden(), { jetzt: LAUF, spur: false, modus: "an" });
    expect((await laden().list({ prefix: `sicherung:${R}:` })).blobs).toHaveLength(1);
    const v = await D.datenschutzLauf(laden(), { jetzt: new Date(LAUF.getTime() + 8 * TAG), spur: false, modus: "vorschau" });
    expect((await laden().list({ prefix: `sicherung:${R}:` })).blobs).toHaveLength(1);
    expect(v.sicherungenFaellig).toBeGreaterThanOrEqual(1);
  });
});
