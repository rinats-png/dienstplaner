/* ==========================================================================
   INTELLIGENCE — F15 ÄNDERUNGSÜBERSICHT, REST (WP-I24)

   Geprüft: Zellenschnappschuss (gleiche Rechnung wie planAenderungen), Ablage des Seit-letztem-Besuch-Standes (Bindung an Raum,
   Person, Betrieb, Art; Frist; Größe), serverseitiger Kern mit Ablage, Sicht für Beschäftigte (nur eigene Person, nur veröffentlichte
   Tage, nie fremde Personendaten; Negativfälle fremde Rolle, Betriebsrat, Kunde, Demo, Sicherung), aenderung.art im Rechenkern und der
   optionale Gateway-Text gegen die Attrappe und einen Spion.
   ========================================================================== */
import { describe, it, expect, vi } from "vitest";
import { planAenderungen, planZellen, zellenVergleichen, zellenGueltig, AENDERUNGEN_GRENZEN } from "../server/lib/engine/aenderungen.mjs";
import { aenderungsuebersicht, meineAenderungen, aenderungsstandErzeugen, F15_ZUSAMMENFASSUNG_TEXT } from "../server/lib/intelligence/funktionen/aenderungsuebersicht.mjs";
import { mitVergleichImLauf, vergleichImLauf } from "../server/lib/intelligence/funktionen/aenderungs-kontext.mjs";
import { standLesen, standSchreiben, standBereinigen, standSchluessel, standPraefix, STAND_FRIST_TAGE, STAND_ZELLEN_MAX } from "../server/lib/aenderungsstand.mjs";
import { rechnen, faktenquelleErzeugen, gegenrechnen, BERECHNETE_FELDER, AENDERUNG_FAKTEN_MAX } from "../server/lib/engine/rechenkern.mjs";
import { erzeugeGateway } from "../server/lib/intelligence/gateway/gateway.mjs";
import { erzeugeAttrappe } from "../server/lib/intelligence/gateway/attrappe.mjs";
import { erzeugeAudit } from "../server/lib/intelligence/gateway/audit.mjs";
import { betrieb, bestand, S, sitzung, VERSIONEN, NAMENSPOLITIK_TEST, schluesselbundTest, registryTest, KOSTEN_TEST, testLimits } from "./intelligence-gateway-fixture.mjs";

const AN = { prozess: () => "an", laufzeit: () => "an" };
const ZR = { von: "2026-11-01", bis: "2026-11-30" };
const HEUTE = "2026-11-02";
const alt = () => betrieb();
const neu = () => {
  const b = betrieb();
  b.abweichungen = { ...b.abweichungen, "a1|2026-11-03": "S", "a1|2026-11-04": "F", "a2|2026-11-03": "-", "a3|2026-11-04": "S" };
  b.dienstarten[1] = { ...b.dienstarten[1], ende: "22:00" };
  return b;
};
const fehlerCode = async (p) => { try { await p; } catch (e) { return e.code; } return null; };

/** Ablage im Speicher mit der Schnittstelle von getStore (get, setJSON, delete, list). */
function speicher() {
  const m = new Map();
  return { m,
    async get(k) { return m.has(k) ? structuredClone(m.get(k)) : null; },
    async setJSON(k, v) { m.set(k, structuredClone(v)); },
    async delete(k) { m.delete(k); },
    async list({ prefix }) { return { blobs: [...m.keys()].filter((k) => k.startsWith(prefix)).map((key) => ({ key })) }; } };
}
const TAG_MS = 86400_000;

function lauf(o = {}) {
  const ladeBestand = vi.fn(async () => bestand(o.neu ? o.neu() : neu()));
  const args = { sitzung: S.leitung, anfrage: { zeitraum: ZR }, heute: HEUTE, ladeBestand, schalter: AN, funktionenFreigegeben: ["F15"], ...o };
  delete args.neu;
  return { ladeBestand, args };
}
/** Der Stand „vorher“ als Ablage-Eintrag, so wie ihn der Weg „gesehen“ ablegt. */
async function standVon(sitz, b = alt, extra = {}) {
  const e = await aenderungsstandErzeugen({ sitzung: sitz, anfrage: { zeitraum: ZR }, heute: HEUTE, ladeBestand: async () => bestand(b()), schalter: AN, funktionenFreigegeben: ["F15"], ...extra });
  return e;
}

describe("Zellenschnappschuss", () => {
  it("planAenderungen ist planZellen + zellenVergleichen (gleiche Rechnung, gleiche Ausgabe)", () => {
    const o = { ...ZR, heute: HEUTE };
    const a = planZellen(alt(), o), n = planZellen(neu(), o);
    expect(zellenVergleichen(a, n, ZR)).toEqual(planAenderungen(alt(), neu(), o));
    expect(planAenderungen(alt(), neu(), o).zaehler).toEqual({ neu: 1, geaendert: 2, entfernt: 1 });
  });
  it("Zellen enthalten nur Kennungen, Tage und Dienstarten — keine Namen, keine Abwesenheiten, keine Gründe", () => {
    const b = neu();
    b.abwesenheiten.push({ id: "x", personId: "a3", von: "2026-11-04", bis: "2026-11-08", art: "krank", grund: "Grippe", anmerkung: "Diagnose M51" });
    const z = planZellen(b, { ...ZR, heute: HEUTE });
    expect(zellenGueltig(z)).toBe(true);
    const s = JSON.stringify(z).toLowerCase();
    for (const v of ["lena", "anna", "weberknecht", "krank", "grippe", "diagnose", "email", "@", "iban", "notiz", "mutterschutz", "sonnenhof"]) expect(s).not.toContain(v);
    expect(z.zellen.a3[3]).toBe("S");   // 2026-11-04: die Krankheit ändert die Zelle nicht
  });
  it("zellenGueltig verwirft Unfug (falsche Länge, fremde Typen, zu viele Personen, falsche Version)", () => {
    const z = planZellen(alt(), { ...ZR, heute: HEUTE });
    expect(zellenGueltig(z)).toBe(true);
    for (const kaputt of [null, [], "x", { ...z, version: "x" }, { ...z, von: "2026-13-01" }, { ...z, zellen: { ...z.zellen, a1: ["F"] } },
      { ...z, zellen: { ...z.zellen, a1: z.zellen.a1.map(() => 5) } }, { ...z, personen: [...z.personen, "fremd"] },
      { ...z, dienste: { F: { kurz: 5 } } }, { ...z, personen: Array.from({ length: AENDERUNGEN_GRENZEN.personen + 1 }, (_, i) => `p${i}`) }]) {
      expect(zellenGueltig(kaputt)).toBe(false);
    }
  });
  it("zellenVergleichen verlangt, dass beide Stände den Zeitraum abdecken", () => {
    const klein = planZellen(alt(), { von: "2026-11-01", bis: "2026-11-10", heute: HEUTE });
    const gross = planZellen(neu(), { ...ZR, heute: HEUTE });
    expect(() => zellenVergleichen(klein, gross, ZR)).toThrow();
    expect(() => zellenVergleichen(klein, gross, { von: "2026-11-01", bis: "2026-11-10" })).not.toThrow();
  });
});

describe("Ablage des Seit-letztem-Besuch-Standes", () => {
  const kopf = { raum: "raum-a", person: "l1", betrieb: "m1", art: "voll" };
  const z = () => planZellen(alt(), { ...ZR, heute: HEUTE });
  it("Rundlauf; der Eintrag trägt Raum, Person, Betrieb, Art und Zeit; der Schlüssel ist je Raum und Person", async () => {
    const st = speicher();
    expect(await standLesen(st, kopf)).toBeNull();
    expect(await standSchreiben(st, kopf, z(), 1_000_000)).toBe(true);
    expect([...st.m.keys()]).toEqual([standSchluessel("raum-a", "l1")]);
    expect(standSchluessel("raum-a", "l1").startsWith(standPraefix("raum-a"))).toBe(true);
    const d = st.m.get(standSchluessel("raum-a", "l1"));
    expect(d).toMatchObject({ v: 1, raum: "raum-a", person: "l1", betrieb: "m1", art: "voll" });
    const g = await standLesen(st, kopf, 1_000_000 + 5 * TAG_MS);
    expect(g.zellen).toEqual(z());
    expect(g.am).toBe(new Date(1_000_000).toISOString());
  });
  it("fremder Raum, fremde Person, fremder Betrieb, andere Art: kein Stand (auch bei umkopiertem Eintrag)", async () => {
    const st = speicher();
    await standSchreiben(st, kopf, z(), 1_000_000);
    const d = st.m.get(standSchluessel("raum-a", "l1"));
    for (const [raum, person, betrieb, art] of [["raum-b", "l1", "m1", "voll"], ["raum-a", "pl1", "m1", "voll"], ["raum-a", "l1", "m2", "voll"], ["raum-a", "l1", "m1", "eigen"]]) {
      expect(await standLesen(st, { raum, person, betrieb, art }, 1_000_000), `${raum} ${person} ${betrieb} ${art}`).toBeNull();
      /* Eintrag unter den fremden Schlüssel kopiert: Inhalt und Schlüssel widersprechen sich. */
      st.m.set(standSchluessel(raum, person), d);
      expect(await standLesen(st, { raum, person, betrieb, art }, 1_000_000), `kopiert ${raum} ${person} ${betrieb} ${art}`).toBeNull();
    }
  });
  it("Frist: nach 60 Tagen gilt der Stand nicht mehr; Einträge aus der Zukunft und beschädigte gelten nicht", async () => {
    const st = speicher();
    await standSchreiben(st, kopf, z(), 1_000_000);
    expect(STAND_FRIST_TAGE).toBe(60);
    expect(await standLesen(st, kopf, 1_000_000 + 60 * TAG_MS)).not.toBeNull();
    expect(await standLesen(st, kopf, 1_000_000 + 60 * TAG_MS + 1)).toBeNull();
    expect(await standLesen(st, kopf, 1_000_000 - 3 * TAG_MS)).toBeNull();
    const d = st.m.get(standSchluessel("raum-a", "l1"));
    for (const kaputt of [{ ...d, am: "gestern" }, { ...d, v: 2 }, { ...d, zellen: { ...d.zellen, personen: ["x"] } }, "text", 5, []])
      { st.m.set(standSchluessel("raum-a", "l1"), kaputt); expect(await standLesen(st, kopf, 1_000_000)).toBeNull(); }
  });
  it("Art „eigen“: nur die eigene Person darf im Eintrag stehen (beim Schreiben und beim Lesen)", async () => {
    const st = speicher();
    const eigen = { raum: "raum-a", person: "a1", betrieb: "m1", art: "eigen" };
    expect(await standSchreiben(st, eigen, z(), 1_000_000)).toBe(false);          // alle Personen: abgelehnt
    const nurA1 = { ...z(), personen: ["a1"], zellen: { a1: z().zellen.a1 } };
    expect(await standSchreiben(st, eigen, nurA1, 1_000_000)).toBe(true);
    const d = st.m.get(standSchluessel("raum-a", "a1"));
    st.m.set(standSchluessel("raum-a", "a1"), { ...d, zellen: z() });             // untergeschoben: alle Personen
    expect(await standLesen(st, eigen, 1_000_000)).toBeNull();
  });
  it("Größe: der größte zulässige Stand (400 Personen, 62 Tage) wird abgelegt und bleibt klein; ungültige Köpfe und Zellen nicht", async () => {
    const st = speicher();
    const ids = Array.from({ length: 400 }, (_, i) => `p${String(i).padStart(3, "0")}`);
    const voll = { ...z(), von: "2026-10-01", bis: "2026-12-01", personen: ids,
      zellen: Object.fromEntries(ids.map((id) => [id, Array.from({ length: 62 }, (_, i) => (i % 3 ? "F" : ""))])) };
    expect(zellenGueltig(voll)).toBe(true);
    expect(400 * 62).toBeLessThanOrEqual(STAND_ZELLEN_MAX);
    expect(await standSchreiben(st, kopf, voll, 1)).toBe(true);
    expect(JSON.stringify(st.m.get(standSchluessel("raum-a", "l1"))).length).toBeLessThan(250_000);
    for (const k of [{ ...kopf, art: "x" }, { ...kopf, raum: "" }, { ...kopf, person: null }, { ...kopf, betrieb: undefined }, null])
      expect(await standSchreiben(st, k, z(), 1)).toBe(false);
    expect(await standSchreiben(st, kopf, { ...z(), zellen: {} }, 1)).toBe(false);
  });
  it("Bereinigung löscht nur Abgelaufenes und Beschädigtes; ein Lesefehler löscht nie", async () => {
    const st = speicher();
    await standSchreiben(st, kopf, z(), 1_000_000);
    await standSchreiben(st, { ...kopf, person: "pl1" }, z(), 1_000_000 + 59 * TAG_MS);
    st.m.set(standSchluessel("raum-a", "kaputt"), "unsinn");
    await standSchreiben(st, { ...kopf, raum: "raum-b" }, z(), 1_000_000);
    const r = await standBereinigen(st, "raum-a", 1_000_000 + 61 * TAG_MS);
    expect(r).toEqual({ geprueft: 3, geloescht: 2, fehler: 0 });
    expect([...st.m.keys()].sort()).toEqual([standSchluessel("raum-a", "pl1"), standSchluessel("raum-b", "l1")].sort());
    const kaputtLesen = { ...st, async get() { throw new Error("E/A"); } };
    expect((await standBereinigen(kaputtLesen, null, 1_000_000 + 999 * TAG_MS)).geloescht).toBe(0);
  });
  it("Quelltext: keine Umgebung, kein Netz, kein Import der Ablage", async () => {
    const { readFileSync } = await import("node:fs");
    const q = readFileSync(new URL("../server/lib/aenderungsstand.mjs", import.meta.url), "utf8").replace(/\/\*[\s\S]*?\*\//g, "");
    expect(q).not.toMatch(/process\.|fetch\(|ablage\.mjs|node:(http|https|net)/);
  });
});

describe("Kern mit Ablage (Planung und Leitung)", () => {
  it("ohne Stand: kein_vergleich; mit Stand: die Änderungen seit dem Stand; Zeitraum nur, soweit beide Stände ihn decken", async () => {
    const l0 = lauf({ ladeStand: async () => null });
    expect((await aenderungsuebersicht(l0.args)).status).toBe("kein_vergleich");
    const e = await standVon(S.leitung);
    expect(e.art).toBe("voll");
    const stand = { zellen: e.zellen, am: "2026-11-01T10:00:00.000Z" };
    const r = await aenderungsuebersicht(lauf({ ladeStand: async () => stand }).args);
    expect(r.status).toBe("ok");
    expect(r.zaehler).toEqual({ neu: 1, geaendert: 2, entfernt: 1 });
    expect(r.seit).toBe("2026-11-01");
    expect(r.vergleichZeitraum).toBeUndefined();
    const teil = planZellen(alt(), { von: "2026-11-01", bis: "2026-11-03", heute: HEUTE });
    const r2 = await aenderungsuebersicht(lauf({ ladeStand: async () => ({ zellen: teil, am: "2026-11-01T10:00:00.000Z" }) }).args);
    expect(r2.vergleichZeitraum).toEqual({ von: "2026-11-01", bis: "2026-11-03" });
    expect(r2.ereignisse.every((x) => x.datum <= "2026-11-03")).toBe(true);
    const ausserhalb = planZellen(alt(), { von: "2026-12-01", bis: "2026-12-10", heute: HEUTE });
    expect((await aenderungsuebersicht(lauf({ ladeStand: async () => ({ zellen: ausserhalb }) }).args)).status).toBe("kein_vergleich");
  });
  it("ein ungültiger Stand vom Lader gilt als kein Stand (nie eine Ausnahme mit Inhalt)", async () => {
    for (const g of [{ zellen: { kaputt: 1 } }, { zellen: null }, null, undefined, "x", {}]) {
      expect((await aenderungsuebersicht(lauf({ ladeStand: async () => g }).args)).status, JSON.stringify(g)).toBe("kein_vergleich");
    }
  });
  it("die Antwort der Planung hat dieselben Schlüssel wie bisher (plus seit); Abwesenheiten bleiben draußen", async () => {
    const e = await standVon(S.leitung);
    const n = neu();
    n.abwesenheiten.push({ id: "ab9", personId: "a3", von: "2026-11-04", bis: "2026-11-09", art: "krank", grund: "Bandscheibenvorfall" });
    const r = await aenderungsuebersicht(lauf({ neu: () => n, ladeStand: async () => ({ zellen: e.zellen, am: "2026-11-01T00:00:00.000Z" }) }).args);
    expect(Object.keys(r).sort()).toEqual(["ereignisse", "funktion", "gekuerzt", "ohneVergleich", "quelle", "seit", "status", "zaehler", "zeitraum", "zusammenfassung"]);
    expect(JSON.stringify(r).toLowerCase()).not.toMatch(/krank|bandscheibe|grund/);
  });
  it("Ablageweg und Altweg (ladeVergleich) liefern dieselbe Liste", async () => {
    const e = await standVon(S.leitung);
    const a = await aenderungsuebersicht(lauf({ ladeStand: async () => ({ zellen: e.zellen }) }).args);
    const b = await aenderungsuebersicht(lauf({ ladeVergleich: async () => bestand(alt()) }).args);
    expect(a.ereignisse).toEqual(b.ereignisse);
    expect(a.zaehler).toEqual(b.zaehler);
  });
  it("aenderungsstandErzeugen: Schalter, Rolle und Freigabe wie die Anzeige; nichts wird geschrieben", async () => {
    expect(await fehlerCode(aenderungsstandErzeugen({ ...lauf().args, schalter: undefined }))).toBe("KI_AUS");
    expect(await fehlerCode(aenderungsstandErzeugen({ ...lauf().args, sitzung: S.betriebsrat }))).toBe("KI_ROLLE");
    expect(await fehlerCode(aenderungsstandErzeugen({ ...lauf().args, sitzung: S.subplaner }))).toBe("KI_ROLLE");
    expect(await fehlerCode(aenderungsstandErzeugen({ ...lauf().args, sitzung: S.betreiber }))).toBe("KI_ROLLE");
    expect(await fehlerCode(aenderungsstandErzeugen({ ...lauf().args, funktionenFreigegeben: [] }))).toBe("KI_FUNKTION");
    const e = await aenderungsstandErzeugen(lauf().args);
    expect(e).toMatchObject({ art: "voll", betrieb: "m1" });
    expect(zellenGueltig(e.zellen)).toBe(true);
  });
});

describe("Sicht für Beschäftigte (meineAenderungen)", () => {
  const A1 = S.mitarbeiter;   // Person a1
  const andere = ["Jörg", "Müller-Lüdenscheidt", "Zoë", "Nguyen", "Lena", "Brandt", "Piotr", "Kowalski", "Svetlana", "Gerda", "Haberland"];
  async function eigenerLauf(extra = {}, sitz = A1, neuB = neu) {
    const e = await standVon(sitz, alt);
    expect(e.art).toBe("eigen");
    return meineAenderungen(lauf({ sitzung: sitz, neu: neuB, ladeStand: async () => ({ zellen: e.zellen, am: "2026-11-01T00:00:00.000Z" }), ...extra }).args);
  }
  it("zeigt nur die eigenen Änderungen — keine andere Person, kein fremder Name, keine fremde Kennung", async () => {
    const r = await eigenerLauf();
    expect(r.status).toBe("ok");
    expect(r.ereignisse.map((x) => [x.personId, x.datum, x.art])).toEqual([["a1", "2026-11-03", "geaendert"], ["a1", "2026-11-04", "neu"]]);
    expect(r.zaehler).toEqual({ neu: 1, geaendert: 1, entfernt: 0 });
    expect(r.ohneVergleich).toBe(0);
    const s = JSON.stringify(r);
    for (const v of andere) expect(s).not.toContain(v);
    for (const id of ["a2", "a3", "l1", "pl1", "sv1", "br1", "alt1"]) expect(s).not.toContain(`"${id}"`);
    expect(r.zusammenfassung).toEqual({ verfuegbar: false, text: F15_ZUSAMMENFASSUNG_TEXT });
    expect(r.ereignisse.every((x) => x.entwurf === false)).toBe(true);
  });
  it("der abgelegte Stand enthält nur die eigene Person", async () => {
    const e = await standVon(A1);
    expect(e.zellen.personen).toEqual(["a1"]);
    expect(Object.keys(e.zellen.zellen)).toEqual(["a1"]);
    const s = JSON.stringify(e);
    for (const v of andere) expect(s).not.toContain(v);
  });
  it("ein untergeschobener Stand mit fremden Personen verrät nichts: verglichen wird nur die eigene Person", async () => {
    const voll = await standVon(S.leitung, alt);
    const r = await meineAenderungen(lauf({ sitzung: A1, ladeStand: async () => ({ zellen: voll.zellen }) }).args);
    expect(r.ereignisse.every((x) => x.personId === "a1")).toBe(true);
    expect(r.ohneVergleich).toBeGreaterThanOrEqual(0);
    const s = JSON.stringify(r);
    for (const v of andere) expect(s).not.toContain(v);
    expect(s).not.toContain('"a2"');
  });
  it("Abwesenheiten, Krankmeldungen und Gründe der eigenen Person erscheinen nie", async () => {
    const n = neu();
    n.abwesenheiten.push({ id: "ab9", personId: "a1", von: "2026-11-03", bis: "2026-11-09", art: "krank", grund: "Grippe", anmerkung: "Diagnose J11" });
    n.krankmeldungen = [{ id: "k1", personId: "a1", von: "2026-11-03", status: "offen", notiz: "Grippe" }];
    const r = await eigenerLauf({}, A1, () => n);
    const s = JSON.stringify(r).toLowerCase();
    for (const v of ["krank", "grippe", "diagnose", "j11", "urlaub", "mutterschutz", "schwanger", "notiz", "grund"]) expect(s).not.toContain(v);
    expect(r.zaehler).toEqual({ neu: 1, geaendert: 1, entfernt: 0 });
  });
  it("Entwurfstage (nach heute, Monat nicht freigegeben) sind für Beschäftigte leer: kein neu, kein entfernt, kein Hinweis", async () => {
    const n = neu();
    n.einstellungen = { planFreigabePflicht: true };
    n.freigaben = {};
    const r = await eigenerLauf({}, A1, () => n);
    expect(r.status).toBe("ok");
    expect(r.ereignisse).toEqual([]);
    expect(JSON.stringify(r)).not.toMatch(/entwurf":true/);
    /* Wird der Monat veröffentlicht, ist es für die Person eine Änderung — Entwurf gab es für sie nie. */
    n.freigaben = { "2026-11": true };
    const r2 = await eigenerLauf({}, A1, () => n);
    expect(r2.ereignisse.map((x) => x.datum)).toEqual(["2026-11-03", "2026-11-04"]);
    /* Auch in den Schnappschuss kommt kein Entwurfstag. */
    n.freigaben = {};
    const e = await aenderungsstandErzeugen({ ...lauf({ sitzung: A1 }).args, ladeBestand: async () => bestand(n) });
    expect(e.zellen.zellen.a1.filter((x) => x !== "")).toEqual([]);   // nach heute (2026-11-02) ist nichts geplant, was die Person sehen dürfte
    n.freigaben = { "2026-11": true };
    const frei = await aenderungsstandErzeugen({ ...lauf({ sitzung: A1 }).args, ladeBestand: async () => bestand(n) });
    expect(frei.zellen.zellen.a1.filter((x) => x !== "").length).toBeGreaterThan(0);
  });
  it("Negativfälle: jede andere Rolle, Betriebsrat, Kunde, Demo, Sicherung, Intelligence, Platzhalter: KI_ROLLE ohne Laden", async () => {
    for (const rolle of ["leitung", "planer", "subplaner", "betriebsrat", "betreiber", "kunde", "admin", "", "MITARBEITER"]) {
      const l = lauf({ sitzung: { ...A1, rolle } });
      expect(await fehlerCode(meineAenderungen(l.args)), rolle).toBe("KI_ROLLE");
      expect(l.ladeBestand).not.toHaveBeenCalled();
    }
    for (const flag of ["demo", "nurSicherung", "intelligence", "platzhalter"]) {
      const l = lauf({ sitzung: { ...A1, [flag]: true } });
      expect(await fehlerCode(meineAenderungen(l.args)), flag).toBe("KI_ROLLE");
      expect(await fehlerCode(aenderungsuebersicht({ ...l.args, sitzung: { ...S.leitung, [flag]: true } })), flag + " Planung").toBe("KI_ROLLE");
      expect(l.ladeBestand).not.toHaveBeenCalled();
    }
  });
  it("Schalter aus, Funktion nicht freigegeben, ungültige Anfrage, kein Betrieb, unbekannte Person", async () => {
    for (const schalter of [undefined, { prozess: () => "an", laufzeit: () => "aus" }, { prozess: () => "an", laufzeit: () => true }]) {
      const l = lauf({ sitzung: A1, schalter });
      expect(await fehlerCode(meineAenderungen(l.args))).toBe("KI_AUS");
      expect(l.ladeBestand).not.toHaveBeenCalled();
    }
    expect(await fehlerCode(meineAenderungen(lauf({ sitzung: A1, funktionenFreigegeben: [] }).args))).toBe("KI_FUNKTION");
    for (const anfrage of [{ zeitraum: ZR, person: "a2" }, { zeitraum: { ...ZR, personId: "a2" } }, { zeitraum: { von: "2026-01-01", bis: "2026-12-31" } }, {}, null])
      expect(await fehlerCode(meineAenderungen(lauf({ sitzung: A1, anfrage }).args))).toBe("KI_EINGABE");
    expect(await fehlerCode(meineAenderungen(lauf({ sitzung: { ...A1, betrieb: 4 } }).args))).toBe("KI_NICHT_GEFUNDEN");
    expect(await fehlerCode(meineAenderungen(lauf({ sitzung: { ...A1, person: "unbekannt" } }).args))).toBe("KI_NICHT_GEFUNDEN");
    expect(await fehlerCode(meineAenderungen({ ...lauf({ sitzung: A1 }).args, ladeBestand: async () => ({ version: 1, mandanten: [] }) }))).toBe("KI_NICHT_GEFUNDEN");
    expect(await fehlerCode(meineAenderungen({ ...lauf({ sitzung: A1 }).args, ladeBestand: async () => null }))).toBe("KI_NICHT_GEFUNDEN");
  });
  it("ein übergebenes Gateway wird für Beschäftigte nie gerufen", async () => {
    const gateway = { ausfuehren: vi.fn(async () => ({})) };
    await eigenerLauf({ gateway });
    expect(gateway.ausfuehren).not.toHaveBeenCalled();
  });
  it("die Beschäftigten-Sicht ist deterministisch", async () => {
    expect(await eigenerLauf()).toEqual(await eigenerLauf());
  });
});

describe("aenderung.art im Rechenkern", () => {
  const optionen = { zeitraum: ZR, heute: HEUTE };
  it("ohne Vergleichsstand keine Änderungsfakten; mit Vergleichsstand je Person und Tag, Abwesenheiten nie", () => {
    const sicht = neu();
    expect(rechnen(sicht, optionen).fakten.filter((f) => f.feld === "aenderung.art")).toEqual([]);
    sicht.abwesenheiten.push({ id: "x", personId: "a3", von: "2026-11-04", bis: "2026-11-08", art: "krank", grund: "Grippe" });
    const vergleich = planZellen(alt(), { ...ZR, heute: HEUTE });
    const f = rechnen(sicht, { ...optionen, vergleich }).fakten.filter((x) => x.feld === "aenderung.art");
    expect(f.map((x) => [x.person, x.datum, x.wert, x.ref])).toEqual([
      ["a1", "2026-11-03", "geaendert", "S"], ["a1", "2026-11-04", "neu", "F"], ["a2", "2026-11-03", "entfernt", "N"], ["a3", "2026-11-04", "geaendert", "S"]]);
    expect(JSON.stringify(f).toLowerCase()).not.toMatch(/krank|grippe/);
    /* Ein früherer Betrieb als Vergleich ergibt dasselbe wie sein Zellenschnappschuss. */
    expect(rechnen(sicht, { ...optionen, vergleich: alt() }).fakten).toEqual(rechnen(sicht, { ...optionen, vergleich }).fakten);
  });
  it("deckt der Vergleichsstand den Zeitraum nicht ab: nicht berechenbar, keine Fakten; ungültiger Stand wirft", () => {
    const ausserhalb = planZellen(alt(), { von: "2026-12-01", bis: "2026-12-05", heute: HEUTE });
    const r = rechnen(neu(), { ...optionen, vergleich: ausserhalb });
    expect(r.fakten.some((x) => x.feld === "aenderung.art")).toBe(false);
    expect(r.nichtBerechenbar.some((x) => x.berechnung === "aenderung.art")).toBe(true);
    expect(() => rechnen(neu(), { ...optionen, vergleich: "x" })).toThrow();
    /* Ein Objekt ohne Personen ist ein leerer früherer Betrieb: keine gemeinsamen Personen, keine Fakten (nie ein Raten). */
    expect(rechnen(neu(), { ...optionen, vergleich: { personen: "kaputt" } }).fakten.some((x) => x.feld === "aenderung.art")).toBe(false);
  });
  it("Obergrenze der Fakten", () => {
    const n = neu();
    for (let i = 0; i < 300; i++) { n.personen.push({ id: `x${i}`, vorname: "X", nachname: "Y", rolle: "mitarbeiter", bereich: "e1" }); }
    const a = alt();
    for (let i = 0; i < 300; i++) { a.personen.push({ id: `x${i}`, vorname: "X", nachname: "Y", rolle: "mitarbeiter", bereich: "e1" }); n.abweichungen[`x${i}|2026-11-05`] = "F"; }
    const r = rechnen(n, { ...optionen, vergleich: a });
    expect(r.fakten.filter((x) => x.feld === "aenderung.art").length).toBe(AENDERUNG_FAKTEN_MAX);
    expect(r.nichtBerechenbar.some((x) => x.berechnung === "aenderung.art" && /gekürzt/.test(x.grund))).toBe(true);
  });
  it("Faktenquelle: Vergleich je Anfrage aus einer Funktion; nur für F15; Gegenrechnung bestätigt, ohne Stand nicht", () => {
    const vergleich = planZellen(alt(), { ...ZR, heute: HEUTE });
    const quelle = faktenquelleErzeugen({ heute: HEUTE, vergleich: () => vergleich });
    const f = quelle({ funktion: "F15", sicht: neu(), zeitraum: ZR });
    expect(f.filter((x) => x.feld === "aenderung.art").length).toBe(4);
    expect(quelle({ funktion: "F3", sicht: neu(), zeitraum: ZR }).some((x) => x.feld === "aenderung.art")).toBe(false);
    expect(BERECHNETE_FELDER).toContain("aenderung.art");
    const g = gegenrechnen(neu(), f.filter((x) => x.feld === "aenderung.art"), { ...optionen, vergleich });
    expect(g).toMatchObject({ ok: true, geprueft: 4, bestaetigt: 4 });
    const ohne = gegenrechnen(neu(), f.filter((x) => x.feld === "aenderung.art"), optionen);
    expect(ohne.ok).toBe(false);
  });
});

describe("Gateway-Text (Attrappe und Spion)", () => {
  const FERTIG = { status: "fertig", auftragId: "abcdefgh1234", kennzeichnung: { kiGestuetzt: true, entwurf: true, veroeffentlicht: false, geprueft: true },
    ergebnis: { text: "Es gibt Änderungen im Plan." } };
  const spion = (antwort) => { const aufrufe = []; return { aufrufe, ausfuehren: async (s, a) => { aufrufe.push({ s, a, vergleich: vergleichImLauf() }); if (antwort instanceof Error) throw antwort; return antwort; } }; };
  async function mitStand(extra = {}) {
    const e = await standVon(S.leitung);
    return aenderungsuebersicht(lauf({ ladeStand: async () => ({ zellen: e.zellen, am: "2026-11-01T00:00:00.000Z" }), ...extra }).args);
  }
  it("ein Spion bekommt genau F15 mit dem Zeitraum, den Vergleichsstand nur im Lauf; der Text erscheint gekennzeichnet", async () => {
    const g = spion(FERTIG);
    const r = await mitStand({ gateway: g });
    expect(g.aufrufe).toHaveLength(1);
    expect(g.aufrufe[0].a).toEqual({ funktion: "F15", eingabe: { zeitraum: ZR } });
    expect(zellenGueltig(g.aufrufe[0].vergleich)).toBe(true);
    expect(vergleichImLauf()).toBeNull();
    expect(r.zusammenfassung).toEqual({ verfuegbar: true, quelle: "gemini", text: "Es gibt Änderungen im Plan.", kennzeichnung: { kiGestuetzt: true, entwurf: true, veroeffentlicht: false, geprueft: true } });
    expect(r.quelle).toBe("berechnet");
    /* Die Liste ist dieselbe wie ohne Gateway. */
    expect((await mitStand()).ereignisse).toEqual(r.ereignisse);
  });
  it("jeder Fehler, jede fehlende Kennzeichnung, Rückfall oder leerer Text: nicht verfügbar; die Liste bleibt", async () => {
    const ohneKz = { ...FERTIG, kennzeichnung: { kiGestuetzt: false, entwurf: true } };
    for (const antwort of [new Error("Anna Weberknecht"), { status: "rueckfall", rueckfall: { code: "KI_ANBIETER" } }, ohneKz, { ...FERTIG, ergebnis: { text: "  " } }, null, "x", { ...FERTIG, ergebnis: {} }]) {
      const r = await mitStand({ gateway: spion(antwort) });
      expect(r.zusammenfassung, String(antwort && antwort.message)).toEqual({ verfuegbar: false, text: F15_ZUSAMMENFASSUNG_TEXT });
      expect(r.status).toBe("ok");
      expect(r.ereignisse.length).toBe(4);
      expect(JSON.stringify(r.zusammenfassung)).not.toMatch(/Weberknecht|Anna|rueckfall|KI_/);
    }
  });
  it("ohne Änderungen oder ohne Vergleich wird das Gateway nicht gerufen; bei Schalter aus ebenso nicht", async () => {
    const g = spion(FERTIG);
    const e = await standVon(S.leitung, neu);
    await aenderungsuebersicht(lauf({ gateway: g, ladeStand: async () => ({ zellen: e.zellen }) }).args);   // gleicher Stand: keine Änderungen
    await aenderungsuebersicht(lauf({ gateway: g, ladeStand: async () => null }).args);
    expect(await fehlerCode(aenderungsuebersicht({ ...lauf({ gateway: g }).args, schalter: undefined }))).toBe("KI_AUS");
    expect(g.aufrufe).toHaveLength(0);
  });
  it("Rollen ohne F15 (Beschäftigte, Betriebsrat …) erreichen das Gateway nie", async () => {
    const g = spion(FERTIG);
    for (const sitz of [S.mitarbeiter, S.betriebsrat, S.subplaner, S.betreiber]) await fehlerCode(aenderungsuebersicht(lauf({ sitzung: sitz, gateway: g }).args));
    expect(g.aufrufe).toHaveLength(0);
  });
  it("gleichzeitige Läufe sehen je ihren Vergleichsstand", async () => {
    const a = { id: "A" }, b = { id: "B" };
    const sehen = [];
    await Promise.all([a, b].map((v, i) => mitVergleichImLauf(v, async () => { await new Promise((r) => setTimeout(r, 5 - i * 4)); sehen.push(vergleichImLauf()); })));
    expect(sehen.sort((p, q) => (p.id < q.id ? -1 : 1))).toEqual([a, b]);
    expect(vergleichImLauf()).toBeNull();
  });
  it("ganze Kette gegen die Attrappe: Gateway baut das Paket mit aenderung.art, der Text kommt gekennzeichnet zurück", async () => {
    const attrappe = erzeugeAttrappe({ modus: "skript", skript: () => ({ text: "Es gibt Planänderungen." }) });
    const gw = erzeugeGateway({ ...KOSTEN_TEST, anbieter: attrappe, ladeBestand: () => bestand(neu()), schluesselbund: schluesselbundTest(), registry: registryTest(),
      versionen: VERSIONEN, limits: testLimits({ tarifFuer: () => "intelligence", gesamtTagesCredits: 1000, gesamtHartTagesCredits: 2000 }),
      audit: erzeugeAudit({ senke: () => {} }), schalter: AN, betriebAktiv: () => true, funktionenFreigegeben: ["F15"], namenspolitik: NAMENSPOLITIK_TEST,
      faktenquelle: faktenquelleErzeugen({ heute: HEUTE, vergleich: vergleichImLauf }), zeiten: { stufeMs: 5000, deadlineMs: 20000, maxWiederholungen: 2, minRestMs: 0 },
      schlafen: () => Promise.resolve(), zufallId: () => "Testauftrag000001" });
    const r = await mitStand({ gateway: gw });
    expect(attrappe.aufrufe).toHaveLength(1);
    const feld = attrappe.aufrufe[0].paket.fakten.filter((f) => f.feld === "aenderung.art");
    expect(feld.length).toBe(4);
    /* Das Modell sieht Alias statt Kennungen und keine Namen. */
    const s = JSON.stringify(attrappe.aufrufe[0].paket);
    for (const v of ["Anna", "Weberknecht", "a1", "Lena", "krank", "Sonnenhof"]) expect(s).not.toContain(v);
    expect(r.zusammenfassung).toMatchObject({ verfuegbar: true, kennzeichnung: { kiGestuetzt: true, entwurf: true } });
    expect(r.zusammenfassung.text).toBe("Es gibt Planänderungen.");
    /* Anbieter gestört: der Rückfall verändert die Liste nicht. */
    const kaputt = erzeugeAttrappe({ modus: "fehler" });
    const gw2 = erzeugeGateway({ ...KOSTEN_TEST, anbieter: kaputt, ladeBestand: () => bestand(neu()), schluesselbund: schluesselbundTest(), registry: registryTest(),
      versionen: VERSIONEN, limits: testLimits({ tarifFuer: () => "intelligence", gesamtTagesCredits: 1000, gesamtHartTagesCredits: 2000 }),
      audit: erzeugeAudit({ senke: () => {} }), schalter: AN, betriebAktiv: () => true, funktionenFreigegeben: ["F15"], namenspolitik: NAMENSPOLITIK_TEST,
      faktenquelle: faktenquelleErzeugen({ heute: HEUTE, vergleich: vergleichImLauf }), zeiten: { stufeMs: 5000, deadlineMs: 20000, maxWiederholungen: 0, minRestMs: 0 },
      schlafen: () => Promise.resolve(), zufallId: () => "Testauftrag000002" });
    const r2 = await mitStand({ gateway: gw2 });
    expect(r2.zusammenfassung).toEqual({ verfuegbar: false, text: F15_ZUSAMMENFASSUNG_TEXT });
    expect(r2.ereignisse).toEqual(r.ereignisse);
  });
});
