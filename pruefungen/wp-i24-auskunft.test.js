/* WP-I24 Auflage Art. 15: die Selbstauskunft nennt den eigenen Änderungsstand (nur Art und Zeit, keine Zellen). Rein, synthetisch. */
import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { auskunftBauen } from "../server/lib/auskunft.mjs";
import { AENDERUNGEN_VERSION } from "../server/lib/engine/aenderungen.mjs";
import { standSchreiben, standFuerAuskunft, standSchluessel, standEntfernen, STAND_FRIST_TAGE } from "../server/lib/aenderungsstand.mjs";

const speicher = () => { const m = new Map(); return {
  get: async (k) => (m.has(k) ? JSON.parse(m.get(k)) : null), setJSON: async (k, v) => { m.set(k, JSON.stringify(v)); }, delete: async (k) => { m.delete(k); }, list: async () => ({ blobs: [] }), m }; };
const K = { raum: "r1", person: "a1", betrieb: "m1", art: "eigen" };
const zellen = { version: AENDERUNGEN_VERSION, von: "2099-05-01", bis: "2099-05-02", personen: ["a1"], zellen: { a1: ["F", "-"] }, dienste: { F: { kurz: "F", beginn: "06:00", ende: "14:00" } } };
const m = { id: "m1", personen: [{ id: "a1", vorname: "A", nachname: "B", rolle: "mitarbeiter" }] };
const bauen = (extra, umfang = "selbst") => auskunftBauen(m, m.personen[0], { raum: "r1", erstellt: "2099-05-10T00:00:00.000Z", umfang, ...extra });

describe("WP-I24 Auskunft", () => {
  it("liefert Art und Zeiten, nie Zellen", async () => {
    const s = speicher(); const t = Date.parse("2099-05-10T00:00:00Z");
    expect(await standSchreiben(s, K, zellen, t)).toBe(true);
    const e = await standFuerAuskunft(s, "r1", "a1", "m1", t + 1000);
    expect(e).toEqual({ art: "eigen", gemerktAm: "2099-05-10T00:00:00.000Z", loeschtSpaetestensAm: new Date(t + STAND_FRIST_TAGE * 86400_000).toISOString() });
    expect(JSON.stringify(bauen({ aenderungsstand: e }))).not.toContain("zellen");
    expect(bauen({ aenderungsstand: e }).aenderungsstand).toEqual(e);
  });
  it("nichts gespeichert, abgelaufen oder fremde Person: kein Feld", async () => {
    const s = speicher(); const t = Date.parse("2099-05-10T00:00:00Z");
    expect(await standFuerAuskunft(s, "r1", "a1", "m1", t)).toBeNull();
    await standSchreiben(s, K, zellen, t);
    expect(await standFuerAuskunft(s, "r1", "a1", "m1", t + (STAND_FRIST_TAGE + 1) * 86400_000)).toBeNull();
    expect(await standFuerAuskunft(s, "r1", "b1", "m1", t)).toBeNull();
    expect(bauen({ aenderungsstand: null })).not.toHaveProperty("aenderungsstand");
  });
  it("umkopierte oder manipulierte Einträge unter dem Schlüssel der Person: kein Feld (Raum, Person, Betrieb, Art, Fassung)", async () => {
    const t = Date.parse("2099-05-10T00:00:00Z");
    const roh = async (aendern) => {
      const s = speicher(); await standSchreiben(s, K, zellen, t);
      const k = standSchluessel("r1", "a1"); const d = JSON.parse(s.m.get(k)); aendern(d); s.m.set(k, JSON.stringify(d));
      return standFuerAuskunft(s, "r1", "a1", "m1", t + 1000);
    };
    expect(await roh(() => {})).not.toBeNull();                              // Gegenprobe: unverändert gültig
    expect(await roh((d) => { d.raum = "r2"; })).toBeNull();                 // anderer Raum
    expect(await roh((d) => { d.person = "b1"; })).toBeNull();               // andere Person im Inhalt
    expect(await roh((d) => { d.betrieb = "m2"; })).toBeNull();              // anderer Betrieb
    expect(await roh((d) => { d.art = "alle"; })).toBeNull();                // ungültige Art
    expect(await roh((d) => { d.v = 99; })).toBeNull();                      // fremde Fassung
    /* Der Aufruf mit anderem Betrieb liest den eigenen, gültigen Eintrag nicht. */
    const s2 = speicher(); await standSchreiben(s2, K, zellen, t);
    expect(await standFuerAuskunft(s2, "r1", "a1", "m2", t + 1000)).toBeNull();
  });
  it("Leitungsauskunft enthält den Stand nie", () => {
    const a = bauen({ aenderungsstand: { art: "voll", gemerktAm: "x", loeschtSpaetestensAm: "y" } }, "leitung");
    expect(a).not.toHaveProperty("aenderungsstand");
    expect(a.hinweis).toMatch(/Änderungsübersicht/);
    expect(a.zwecke.join("|")).not.toMatch(/Änderungsübersicht/);
  });
  it("zwecke nennt die Änderungsübersicht nur, wenn der Stand in der Auskunft steht", () => {
    const e = { art: "eigen", gemerktAm: "x", loeschtSpaetestensAm: "y" };
    expect(bauen({ aenderungsstand: e }).zwecke.join("|")).toMatch(/Änderungsübersicht/);
    expect(bauen({}).zwecke.join("|")).not.toMatch(/Änderungsübersicht/);
  });
});

/* Handler: nur die Person selbst erhält das Feld, die Leitung nie — auch wenn der Eintrag der Person existiert; fremder Betrieb gleicher Person-Kennung nicht. */
describe("WP-I24 Auskunft über /api/auskunft", () => {
  const RAUM = "i24-raum", WIRT = "127.0.0.1:3000";
  let wurzel, daten, sitzungAnlegen, laden, nr = 0;
  const person = (id, rolle = "mitarbeiter") => ({ id, vorname: `V${id}`, nachname: `N${id}`, rolle, bereich: "e1", zugehoerigkeit: [{ ab: "2020-01-01", einheitId: "e1" }] });
  const betrieb = (id, personen) => ({ id, name: `Betrieb ${id}`, einheiten: [{ id: "e1", name: "WB" }], dienstarten: [{ id: "F", name: "Früh", start: "06:00", ende: "14:00" }],
    personen, abweichungen: {}, abwesenheiten: [], erfassung: {}, einstempeln: {}, anfragen: [], aenderungen: [], nachrichten: [] });
  const sitzung = async (pid, rolle, mandantId, betriebNr = 0) => (await sitzungAnlegen({ bestand: RAUM, name: pid, rolle, person: pid, betrieb: betriebNr, mandantId, einheit: null }, 3600_000)).token;
  const frage = async (pfad, token) => {
    nr += 1;
    const a = await daten(new Request(`http://${WIRT}${pfad}`, { headers: { host: WIRT, origin: `http://${WIRT}`, authorization: `Bearer ${token}`, "x-forwarded-for": `10.24.0.${nr % 250}` } }), {});
    let d = {}; try { d = await a.json(); } catch { /* leer */ }
    return { status: a.status, ...d };
  };
  beforeAll(async () => {
    wurzel = await mkdtemp(path.join(tmpdir(), "centric-i24-"));
    process.env.CENTRIC_DATEN = wurzel; process.env.CENTRIC_ABLAGE = "dateien"; process.env.CENTRIC_PFEFFER = "pfeffer-nur-zum-pruefen-0123456789";
    const { getStore } = await import("../server/lib/ablage.mjs");
    laden = () => getStore({ name: "centric", consistency: "strong" });
    daten = (await import("../server/funktionen/daten.mjs")).default;
    ({ sitzungAnlegen } = await import("../server/lib/sitzungen.mjs"));
    const B = await import("../server/lib/bestand.mjs");
    await B.bestandSchreiben(laden(), RAUM, { version: 9, mandanten: [betrieb("m1", [person("a1"), person("l1", "leitung")]), betrieb("m2", [person("a1")])] }, { durch: "Pruefung" });
    expect(await standSchreiben(laden(), { raum: RAUM, person: "a1", betrieb: "m1", art: "eigen" }, zellen, Date.now())).toBe(true); // zeit-ok: standFuerAuskunft prueft gegen aktuelle Systemzeit (am <= jetzt + TAG_MS)
  });
  afterAll(async () => { await rm(wurzel, { recursive: true, force: true }); });

  it("die Person selbst erhält das Feld", async () => {
    const a = await frage("/api/auskunft", await sitzung("a1", "mitarbeiter", "m1"));
    expect(a.status).toBe(200);
    expect(a.aenderungsstand).toMatchObject({ art: "eigen" });
    expect(a.zwecke.join("|")).toMatch(/Änderungsübersicht/);
  });
  it("die Leitung fragt per ?person= nach der Person: Feld fehlt, obwohl ein Eintrag existiert", async () => {
    const a = await frage("/api/auskunft?person=a1", await sitzung("l1", "leitung", "m1"));
    expect(a.status).toBe(200);
    expect(a.umfang).toBe("leitung");
    expect(a).not.toHaveProperty("aenderungsstand");
    expect(JSON.stringify(a)).not.toContain("loeschtSpaetestensAm");
    expect(a.zwecke.join("|")).not.toMatch(/Änderungsübersicht/);
  });
  it("gleiche Personenkennung in einem anderen Betrieb desselben Raums: der Eintrag aus m1 erscheint nicht", async () => {
    const a = await frage("/api/auskunft", await sitzung("a1", "mitarbeiter", "m2", 1));
    expect(a.status).toBe(200);
    expect(a.verantwortlicher.betriebId).toBe("m2");
    expect(a).not.toHaveProperty("aenderungsstand");
  });
});

describe("WP-I24 Abräumen bei Löschung oder Anonymisierung einer Person", () => {
  const zellenVon = (id) => ({ ...zellen, personen: [id], zellen: { [id]: ["F", "-"] } });
  it("entfernt den Eintrag der Person im eigenen Betrieb, nicht den einer anderen Person oder eines anderen Betriebs", async () => {
    const s = speicher(); const t = Date.parse("2099-05-10T00:00:00Z");
    await standSchreiben(s, K, zellen, t);
    await standSchreiben(s, { ...K, person: "b1" }, zellenVon("b1"), t);
    expect(await standEntfernen(s, "r1", "a1", "m1")).toBe(true);
    expect(s.m.has(standSchluessel("r1", "a1"))).toBe(false);
    expect(s.m.has(standSchluessel("r1", "b1"))).toBe(true);
    /* Gleiche Personenkennung in einem anderen Betrieb desselben Raums: bleibt liegen. */
    const s2 = speicher();
    await standSchreiben(s2, { ...K, betrieb: "m2" }, zellen, t);
    expect(await standEntfernen(s2, "r1", "a1", "m1")).toBe(true);
    expect(s2.m.has(standSchluessel("r1", "a1"))).toBe(true);
  });
  it("nichts da: ok; unlesbarer Eintrag: weg; Fehler der Ablage: false und nichts gelöscht, ohne zu werfen", async () => {
    const s = speicher();
    expect(await standEntfernen(s, "r1", "a1", "m1")).toBe(true);
    s.m.set(standSchluessel("r1", "a1"), "{kaputt");
    const kaputt = { ...s, get: async (k) => { const r = s.m.get(k); return JSON.parse(r); } };
    expect(await standEntfernen({ ...kaputt, delete: s.delete }, "r1", "a1", "m1")).toBe(true);
    expect(s.m.has(standSchluessel("r1", "a1"))).toBe(false);
    const t = Date.parse("2099-05-10T00:00:00Z");
    await standSchreiben(s, K, zellen, t);
    const ausfall = { get: async () => { throw new Error("Ablage weg"); }, delete: async () => { throw new Error("nicht erreichbar"); } };
    expect(await standEntfernen(ausfall, "r1", "a1", "m1")).toBe(false);
    expect(s.m.has(standSchluessel("r1", "a1"))).toBe(true);
  });
  it("die Verdrahtung steht an allen drei Stellen: Datenschutzlauf (anonymisiert), Speichern (anonymisiert, entfernt)", async () => {
    const { readFile } = await import("node:fs/promises");
    const lies = (p) => readFile(new URL(`../${p}`, import.meta.url), "utf8");
    expect((await lies("server/lib/datenschutzlauf.mjs")).match(/standEntfernen\(/g)).toHaveLength(1);
    expect((await lies("server/funktionen/daten.mjs")).match(/standEntfernen\(/g)).toHaveLength(2);
  });
});
