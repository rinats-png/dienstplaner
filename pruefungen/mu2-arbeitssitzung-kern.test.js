/* ==========================================================================
   MU2 — Mutationsprüfung des Autorisierungskerns: fachliche Sitzungsprüfung (server/lib/arbeitssitzung.mjs)

   Hier: das Tor des Widerrufstands je Raum an der Sitzungsprüfung (Mutanten A02, A03: die Ausnahme für den Betreiberzugang
   gilt nur für dessen eigenen Zugang — nicht für eine Kontositzung und nicht für einen Sicherungsschlüssel mit der Rolle
   „betreiber“). Synthetische Daten; das Tor ist Prozesszustand, jede Prüfung bekommt frische Module.
   ========================================================================== */
import { describe, it, expect, beforeEach, beforeAll, afterAll, vi } from "vitest";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";

/* Das Widerrufbuch lässt sich hier unlesbar schalten (A13); sonst ist es das echte. */
const buch = { wirft: false };
vi.mock("../server/lib/widerrufbuch.mjs", async (original) => {
  const m = await original();
  return { ...m, istWiderrufen: async (...a) => { if (buch.wirft) throw new Error("Widerrufbuch nicht lesbar"); return m.istWiderrufen(...a); } };
});

let T, AS, BESTAND;
beforeEach(async () => {
  vi.resetModules();
  T = await import("../server/lib/widerrufstand-tor.mjs");
  AS = await import("../server/lib/arbeitssitzung.mjs");
  BESTAND = await import("../server/lib/bestand.mjs");
});

const leer = async () => ({ bestand: null });
const pruefen = (sitzung) => AS.arbeitssitzungPruefen({}, sitzung, { bestandLader: leer });
const HERKUNFT = { art: "account", accountId: "a", sitzung: "s", epoche: 0, generation: 0 };

describe("MU2: Tor des Widerrufstands an der Sitzungsprüfung", () => {
  it("offenes Tor: eine Sitzung ohne Kennung im leeren Raum gilt (Gegenprobe)", async () => {
    expect((await pruefen({ rolle: "leitung", demo: true, bestand: "r1" })).ok).toBe(true);
  });

  it("gesperrter Raum: vorübergehend nicht lesbar (503-Weg), nichts wird entfernt; andere Räume bleiben offen", async () => {
    T.widerrufstandRaeumeSperren(["r1"]);
    await expect(pruefen({ rolle: "leitung", demo: true, bestand: "r1" })).rejects.toMatchObject({ code: BESTAND.BESTAND_UNLESBAR });
    expect((await pruefen({ rolle: "leitung", demo: true, bestand: "r2" })).ok).toBe(true);
  });

  it("geschlossenes Tor: jede Sitzung ausser dem eigenen Zugang des Betreibers", async () => {
    T.widerrufstandTorSchliessen();
    await expect(pruefen({ rolle: "mitarbeiter", bestand: "r1" })).rejects.toMatchObject({ code: BESTAND.BESTAND_UNLESBAR });
    expect((await pruefen({ rolle: "betreiber", bestand: "r1" })).ok, "Betreiberzugang bleibt").toBe(true);
  });

  it("die Ausnahme gilt nur für den eigenen Zugang des Betreibers: nicht für eine Kontositzung mit Rolle betreiber, nicht für einen Sicherungsschlüssel", async () => {
    T.widerrufstandRaeumeSperren(["r1"]);
    expect((await pruefen({ rolle: "betreiber", bestand: "r1" })).ok, "eigener Zugang").toBe(true);
    await expect(pruefen({ rolle: "betreiber", bestand: "r1", herkunft: HERKUNFT }), "Kontositzung").rejects.toMatchObject({ code: BESTAND.BESTAND_UNLESBAR });
    await expect(pruefen({ rolle: "betreiber", bestand: "r1", nurSicherung: true }), "Sicherungsschlüssel").rejects.toMatchObject({ code: BESTAND.BESTAND_UNLESBAR });
  });
});

/* ==========================================================================
   Sitzungen aus einem Zugangscode (ohne Herkunftsanker): Prüfungen, die bisher kein Test einzeln band.
   Die Ablage ist ein Stück Papier ohne Inhalt; der Bestand kommt über den bestandLader.
   ========================================================================== */
const BSTD = (extra = {}) => ({ bestand: { mandanten: [{ id: "m1", name: "Haus", personen: [
  { id: "p1", vorname: "A", nachname: "B", rolle: "leitung", status: "aktiv", zugehoerigkeit: [{ ab: "2020-01-01", einheitId: "e1" }] },
  { id: "p2", vorname: "C", nachname: "D", rolle: "mitarbeiter", status: "aktiv", zugehoerigkeit: [{ ab: "2020-01-01", einheitId: "e1" }] }] }], ...extra } });
const LEER = { get: async () => null, list: async () => ({ blobs: [] }), set: async () => {}, setJSON: async () => {}, delete: async () => {} };
const sitzungCode = (extra = {}) => ({ bestand: "r1", rolle: "mitarbeiter", person: "p2", betrieb: 0, mandantId: "m1", ...extra });
const mitLader = (b) => ({ bestandLader: async () => b });

describe("MU2: Codesitzung, Prüfung des Bestands", () => {
  let wurzel; const vorher = process.env.CENTRIC_DATEN;
  beforeAll(async () => { wurzel = await mkdtemp(path.join(tmpdir(), "centric-mu2-as-")); process.env.CENTRIC_DATEN = wurzel; process.env.CENTRIC_ABLAGE = "dateien"; });
  afterAll(async () => { if (vorher === undefined) delete process.env.CENTRIC_DATEN; else process.env.CENTRIC_DATEN = vorher;
    await rm(wurzel, { recursive: true, force: true }); await rm(`${wurzel}-zustand`, { recursive: true, force: true }); });
  it("Gegenprobe: eine gültige Sitzung mit lesbarem Bestand gilt", async () => {
    expect(await AS.arbeitssitzungPruefen(LEER, sitzungCode(), mitLader(BSTD()))).toEqual({ ok: true, art: "legacy" });
  });

  it("A19: ein Bestand, der sich nicht lesen lässt (kein vorübergehender Fehler), gilt als Absage, nie als Erlaubnis", async () => {
    const e = await AS.arbeitssitzungPruefen(LEER, sitzungCode(), { bestandLader: async () => { throw new Error("kaputt"); } });
    expect(e).toEqual({ ok: false, grund: "bestand-fehler" });
  });

  it("A15/A35: zwei Betriebe mit derselben Kennung im Raum: die Sitzung gilt nicht (kein Raten)", async () => {
    const doppelt = { bestand: { mandanten: [BSTD().bestand.mandanten[0], BSTD().bestand.mandanten[0]] } };
    const e = await AS.arbeitssitzungPruefen(LEER, sitzungCode(), mitLader(doppelt));
    expect(e.ok).toBe(false);
    expect(AS.sitzungPersonGilt(doppelt.bestand, sitzungCode())).toBe(false);
    expect(AS.sitzungPersonGilt(BSTD().bestand, sitzungCode())).toBe(true);
    expect(AS.sitzungPersonGilt(BSTD().bestand, sitzungCode({ person: "p9" })), "Person nicht im Betrieb").toBe(false);
    expect(AS.sitzungPersonGilt(BSTD().bestand, sitzungCode({ mandantId: "m2" })), "Betrieb nicht im Raum").toBe(false);
    expect(AS.sitzungPersonGilt(null, sitzungCode())).toBe(false);
  });

  it("A17: ein Leitungscode ohne Person trägt keine Leitungsrechte, sobald die Erstanmeldung des Betriebs abgeschlossen ist; Demo und Personen bleiben", async () => {
    const eingerichtet = { ...LEER, get: async (k) => (String(k || "").startsWith("vertrag:") ? null : { vermerk: "da" }) };   // jede Marke der Ersteinrichtung ist gesetzt, kein Vertrag hinterlegt
    const lt = sitzungCode({ rolle: "leitung", person: null });
    expect(await AS.arbeitssitzungPruefen(eingerichtet, lt, mitLader(BSTD()))).toEqual({ ok: false, grund: "leitung-ohne-person" });
    expect((await AS.arbeitssitzungPruefen(eingerichtet, { ...lt, demo: true }, mitLader(BSTD()))).ok, "Demozugang").toBe(true);
    expect((await AS.arbeitssitzungPruefen(eingerichtet, { ...lt, person: "p1" }, mitLader(BSTD()))).ok, "Leitung mit Person").toBe(true);
    expect((await AS.arbeitssitzungPruefen(eingerichtet, { ...lt, rolle: "planer" }, mitLader(BSTD()))).ok, "Planung ohne Person").toBe(true);
  });

  it("A13: ein Widerrufbuch, das sich nicht prüfen lässt, gilt als vorübergehender Fehler (503), nie als Freigabe", async () => {
    const s = sitzungCode({ konto: "k-abc" });
    expect((await AS.arbeitssitzungPruefen(LEER, s, mitLader(BSTD()))).ok, "Gegenprobe: Buch lesbar").toBe(true);
    buch.wirft = true;
    try {
      await expect(AS.arbeitssitzungPruefen(LEER, s, mitLader(BSTD()))).rejects.toMatchObject({ code: BESTAND.BESTAND_UNLESBAR });
    } finally { buch.wirft = false; }
  });
});
