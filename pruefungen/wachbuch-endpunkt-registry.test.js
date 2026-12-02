/* ==========================================================================
   WB-1 — POST /api/wachbuch mit der ECHTEN Registry

   Die Registry (server/lib/branchenmodule.mjs) führt das Wachbuch seit der Betreiber-
   entscheidung 2026-12-02 „vorlaeufig“ mit Abnahme (G8, WP-19.13). Der Weg wirkt damit je
   Betrieb: Rollenprüfung, eingeschaltetes Modul, bestätigte Mitbestimmung und Posten-
   Einteilung gelten weiter; nicht eintragende Rollen bleiben 403. Diese Datei mockt
   nichts (Gegenstück zu wachbuch-endpunkt.test.js).
   ========================================================================== */
import { describe, it, expect, beforeAll, afterAll, vi } from "vitest";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { BRANCHENMODULE, modulVon } from "../server/lib/branchenmodule.mjs";
import { WB } from "../server/lib/modul-wachbuchweg.mjs";
import { heuteBerlin } from "../server/lib/zeiterfassung.mjs";

/* Feste Uhr (QS-2/QS-4, prozess-wachen): nur Date ist gefälscht (Raumsperre, Bremse und Ablage laufen mit echten Timern).
   Server und Prüfung lesen denselben Instant — die Regel „heute oder gestern (Europe/Berlin)“ hängt nicht am Laufdatum. */
const FEST = Date.parse("2026-12-02T10:00:00.000Z");
vi.useFakeTimers({ toFake: ["Date"] });
vi.setSystemTime(FEST);
const HEUTE = heuteBerlin();
const person = (id, rolle) => ({ id, vorname: `V${id}`, nachname: `N${id}`, rolle, bereich: "e1", status: "aktiv" });
const betrieb = () => ({
  id: "m1", name: "Wache", pakete: ["sicherheit"], einheiten: [{ id: "e1", name: "Team 1" }],
  dienstarten: [{ id: "T", name: "Tag", start: "06:00", ende: "18:00" }],
  personen: [person("l1", "leitung"), person("p1", "planer"), person("s1", "subplaner"), person("a1", "mitarbeiter"), person("r1", "betriebsrat")],
  objekte: [{ id: "o1", name: "Objekt", posten: [{ id: "po1", name: "Tor" }] }],
  postenPlan: Object.fromEntries(["l1", "p1", "s1", "a1", "r1"].map((p) => [`${p}|${HEUTE}`, "po1"])),
  wachbuch: {},
  einstellungen: { branchenmodule: { wachbuch: { an: true, mitbestimmung: { grundlage: "BV (synthetisch)", bestaetigtAm: "2026-11-01T08:00:00.000Z", bestaetigtVon: "l1" } } } },
  abweichungen: {}, abwesenheiten: [], anfragen: [], nachrichten: [], erfassung: {}, einstempeln: {},
});

describe("POST /api/wachbuch mit der echten Registry (Wachbuch „vorlaeufig“)", () => {
  const WIRT = "127.0.0.1:3000", R = "wb1-registry";
  let wurzel, laden, daten, sitzungAnlegen, B, nr = 0;
  const post = async (token, rumpf) => {
    nr += 1;
    const kopf = { host: WIRT, origin: `http://${WIRT}`, "x-forwarded-for": `10.74.0.${nr % 250}`, "content-type": "application/json",
      ...(token ? { authorization: `Bearer ${token}` } : {}) };
    const a = await daten(new Request(`http://${WIRT}/api/wachbuch`, { method: "POST", headers: kopf, body: JSON.stringify(rumpf) }), {});
    let d = {}; try { d = await a.json(); } catch { /* leer */ }
    return { status: a.status, ...d };
  };
  const tok = async (pid, rolle, extra = {}) => (await sitzungAnlegen({ bestand: R, name: pid || "x", rolle, person: pid, betrieb: 0, mandantId: "m1", einheit: null, ...extra },
    60 * 60 * 1000)).token;

  beforeAll(async () => {
    wurzel = await mkdtemp(path.join(tmpdir(), "centric-wb1r-"));
    process.env.CENTRIC_DATEN = wurzel;
    process.env.CENTRIC_ABLAGE = "dateien";
    process.env.CENTRIC_PFEFFER = "pfeffer-nur-zum-pruefen-0123456789";
    const { getStore } = await import("../server/lib/ablage.mjs");
    laden = () => getStore({ name: "centric", consistency: "strong" });
    daten = (await import("../server/funktionen/daten.mjs")).default;
    ({ sitzungAnlegen } = await import("../server/lib/sitzungen.mjs"));
    B = await import("../server/lib/bestand.mjs");
    await B.bestandSchreiben(laden(), R, { version: 9, stand: 1, mandanten: [betrieb()] }, { durch: "Pruefung" });
  }, 60000);
  afterAll(async () => { await rm(wurzel, { recursive: true, force: true }); vi.useRealTimers(); });

  it("die Registry führt das Wachbuch „vorlaeufig“ mit Abnahme 2026-12-02 (Betreiberentscheidung); Mitbestimmung bleibt Pflicht", () => {
    const w = modulVon("wachbuch", BRANCHENMODULE);
    expect(w.status).toBe("vorlaeufig");
    expect(w.abnahme.datum).toBe("2026-12-02");
    expect(w.abnahme.nachweis.trim().length).toBeGreaterThan(0);
    expect(w.mitbestimmung).toBe(true);
  });
  const e = () => ({ datum: HEUTE, uhrzeit: "08:00", objektId: "o1", art: "hinweis", text: "synthetisch" });
  const speichern = (b) => B.bestandSchreiben(laden(), R, { version: 9, stand: 1, mandanten: [b] }, { durch: "Pruefung" });
  const wachbuchLesen = async () => (await B.bestandLesen(laden(), R)).bestand.mandanten[0].wachbuch;
  it("eintragende Rollen mit Posten-Einteilung am Tag: 200, genau ein Eintrag je Rolle (Modul wirkt, Mitbestimmung bestätigt)", async () => {
    await speichern(betrieb());
    for (const [pid, rolle, id] of [["a1", "mitarbeiter", "wb-mitarbeiter1"], ["l1", "leitung", "wb-leitung01"], ["p1", "planer", "wb-planer0001"]]) {
      const r = await post(await tok(pid, rolle), { ...e(), id });
      expect([r.status, r.code], rolle).toEqual([200, undefined]);
    }
    expect(Object.keys(await wachbuchLesen())).toHaveLength(3);
  });
  it("nicht eintragende Rollen bleiben 403 (Rolle); Demo und Betreiber geschlossen, ohne Sitzung 401 — nichts gespeichert", async () => {
    await speichern(betrieb());
    for (const [pid, rolle] of [["s1", "subplaner"], ["r1", "betriebsrat"], [null, "kunde"]]) {
      const r = await post(await tok(pid, rolle), e());
      expect([r.status, r.code], rolle).toEqual([403, WB.ROLLE]);
    }
    expect((await post(await tok("l1", "leitung", { demo: true }), e())).status).toBe(403);
    const bt = (await sitzungAnlegen({ bestand: R, name: "bt", rolle: "betreiber", person: null, betrieb: 0 }, 60 * 60 * 1000)).token;
    expect([401, 403]).toContain((await post(bt, e())).status);
    expect((await post(null, e())).status).toBe(401);
    expect(await wachbuchLesen()).toEqual({});
  });
  it("je Betrieb gesteuert: Paket nicht gebucht, Modul nicht eingeschaltet oder Mitbestimmung unbestätigt — 403 „Modul wirkt nicht“, nichts gespeichert", async () => {
    const aus = betrieb(); aus.einstellungen.branchenmodule.wachbuch.an = false;
    const ohneBest = betrieb(); delete ohneBest.einstellungen.branchenmodule.wachbuch.mitbestimmung;
    const ohneEinst = betrieb(); ohneEinst.einstellungen = {};
    const ungebucht = { ...betrieb(), pakete: [] };
    for (const [name, b] of [["nicht eingeschaltet", aus], ["ohne Mitbestimmungsbestätigung", ohneBest], ["ohne Einstellung", ohneEinst], ["Paket nicht gebucht", ungebucht]]) {
      await speichern(b);
      for (const [pid, rolle] of [["a1", "mitarbeiter"], ["l1", "leitung"], ["p1", "planer"]]) {
        const r = await post(await tok(pid, rolle), e());
        expect([r.status, r.code], `${name} ${rolle}`).toEqual([403, WB.MODUL]);
      }
      expect(await wachbuchLesen(), name).toEqual({});
    }
  });
  it("fail-closed „geplant“ bleibt der Zustand ohne wirksamen Status: mit „geplant“ in der Registry wirkt kein Betrieb (Kern-Entscheidung modulAktiv)", async () => {
    const { modulAktiv } = await import("../server/lib/branchenmodule.mjs");
    const geplant = BRANCHENMODULE.map((x) => ({ ...x, status: "geplant" }));
    expect(modulAktiv(betrieb(), "wachbuch", geplant)).toBe(false);
    expect(modulAktiv(betrieb(), "wachbuch")).toBe(true);
  });
});
