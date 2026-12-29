/* ==========================================================================
   INTELLIGENCE — NÄCHTLICHER BATCH-LAUF F4/F11/F12 (WP-I29 Teil 2), gegen Gateway und Anbieter-Attrappe
   Idempotenz, Wiederaufnahme, Steuerung je Betrieb, Mandantentrennung, Kontingent, Protokollierung ohne Inhalte. Nichts verdrahtet.
   Aufruf: npx vitest run pruefungen/intelligence-batch-nachtlauf.test.js
   ========================================================================== */
import { describe, it, expect, vi } from "vitest";
import { mkdtempSync, rmSync, readdirSync as readdirSyncFs } from "node:fs";
import { readFileSync, readdirSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  erzeugeBatchNachtlauf,
  erzeugeNachtlaufSpeicher,
  nachtlaufBetriebKey,
  NACHTLAUF_GRENZEN,
  NACHTLAUF_SPEICHER_MAX_TTL_MS,
  NACHTLAUF_SPEICHER_PRAEFIX,
} from "../server/lib/intelligence/funktionen/batch-nachtlauf.mjs";
import { leitstandFaktenquelle } from "../server/lib/intelligence/funktionen/leitstand-fakten.mjs";
import { erzeugeBatchLauf } from "../server/lib/intelligence/funktionen/batch-lauf.mjs";
import { erzeugeGateway } from "../server/lib/intelligence/gateway/gateway.mjs";
import { erzeugeAttrappe } from "../server/lib/intelligence/gateway/attrappe.mjs";
import { erzeugeLiveAnbieter } from "../server/lib/intelligence/gateway/anbieter-live.mjs";
import { erzeugeAudit } from "../server/lib/intelligence/gateway/audit.mjs";
import { sperrlisteBilden } from "../server/lib/intelligence/leckpruefung.mjs";
import { TARIFE_2027 } from "../server/lib/intelligence/credits-vorgaben.mjs";
import { VERSIONEN, schluesselbundTest, registryTest, KOSTEN_TEST, testLimits } from "./intelligence-gateway-fixture.mjs";

const WURZEL = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const HEUTE = "2026-11-16";
const AN = { prozess: () => "an", laufzeit: () => "an" };
const ALLE = ["F4", "F11", "F12"];
const am = { am: "2026-11-01T00:00:00Z" };
const steuerung = (fn = ALLE, extra = {}) => ({ kiSteuerung: { betrieb: { an: true, ...am }, betriebsratFrage: { antwort: "nein", ...am },
  funktionen: Object.fromEntries(fn.map((f) => [f, { an: true, ...am }])), ...extra } });

function betrieb(id, extra = {}) {
  return { id, name: `Haus ${id}`, bundesland: "HB", einheiten: [{ id: "e1", name: "Station Linde" }], qualifikationen: [],
    dienstarten: [{ id: "F", kurz: "F", name: "Frueh", start: "06:00", ende: "14:00", mindest: { mo_do: 2, fr: 2, sa: 2, so: 2 } }],
    personen: ["lt", "pl", "ma"].map((p) => ({ id: p, vorname: `Vorname${p}`, nachname: `Nachname${p}`, bereich: "e1", wochenstunden: 38, qualifikationen: [],
      rolle: p === "lt" ? "leitung" : p === "pl" ? "planer" : "mitarbeiter", zugehoerigkeit: [{ ab: "2020-01-01", einheitId: "e1" }] })),
    abweichungen: {}, abwesenheiten: [], anfragen: [{ id: "a1", personId: "ma", typ: "tausch", status: "offen", datum: HEUTE }], nachrichten: [],
    einstellungen: { ruhezeit: 11, maxFolge: 6, maxUrlaubJeEinheit: 2, ...(extra.einstellungen || {}) }, ...extra, ...(extra.einstellungen ? { einstellungen: { ruhezeit: 11, maxFolge: 6, maxUrlaubJeEinheit: 2, ...extra.einstellungen } } : {}) };
}
const eintragBetrieb = (id, ki = steuerung(), bestand = "raum-a", extra = {}) => { const m = betrieb(id, { einstellungen: ki, ...extra }); return { bestand, betrieb: 0, mandant: m, sicht: m }; };

let zaehler = 0;
function bauen(o = {}) {
  const uhr = { t: Date.UTC(2026, 10, 16, 3, 0, 0) };
  const anbieter = erzeugeAttrappe({ modus: o.skript ? "skript" : (o.modus || "ok"), skript: o.skript });
  const limits = testLimits({ jetzt: () => uhr.t, tarifFuer: () => "intelligence", gesamtTagesCredits: 1000, gesamtHartTagesCredits: 2000,
    personJeStunde: { leitung: 500 }, personJeTag: { leitung: 500 }, parallelJeBetrieb: 2, ...(o.limitKonfig || {}) });
  const betriebe = o.betriebe || [eintragBetrieb("m1")];
  const gw = erzeugeGateway({ ...KOSTEN_TEST, anbieter, ladeBestand: (raum) => ({ version: 9, mandanten: betriebe.filter((b) => b && b.bestand === raum && b.mandant).map((b) => b.mandant) }),
    schluesselbund: schluesselbundTest(), registry: registryTest(), versionen: VERSIONEN, limits, audit: erzeugeAudit({ senke: (x) => ereignisse.push(x), jetzt: () => uhr.t }),
    schalter: AN, betriebAktiv: () => true, funktionenFreigegeben: ALLE, faktenquelle: leitstandFaktenquelle(() => HEUTE),
    zeiten: { stufeMs: 5000, deadlineMs: 20000, maxWiederholungen: 0, minRestMs: 0 }, schlafen: () => Promise.resolve(),
    zufallId: () => `Testauftrag${String(++zaehler).padStart(6, "0")}`, ...KOSTEN_TEST });
  const gateway = { ausfuehren: vi.fn((s, a) => gw.ausfuehren(s, a)) };
  const batch = erzeugeBatchLauf({ gateway, limits, schalter: AN, funktionenFreigegeben: ALLE, jetzt: () => uhr.t, kostenMaxJeStufe: () => 0,
    zufallId: () => `batch${String(++zaehler).padStart(6, "0")}` });
  const buch = new Map();
  const hauptbuch = o.hauptbuch || { lesen: vi.fn((k) => buch.get(k) || null), schreiben: vi.fn((k, v) => { buch.set(k, { ...v }); }) };
  const gespeichert = new Map();
  const ablage = o.ablage || { speichern: vi.fn((k, d) => { gespeichert.set(k, d); }) };
  const nacht = erzeugeBatchNachtlauf({ batch, hauptbuch, ablage, schalter: "schalter" in o ? o.schalter : AN, prozessSchalter: "an", neuLesen: o.neuLesen, versucheMax: o.versucheMax });
  const lauf = (b = betriebe, heute = HEUTE) => nacht.laufen({ heute, betriebe: () => b });
  return { nacht, lauf, gateway, anbieter, limits, uhr, buch, hauptbuch, ablage, gespeichert, batch, betriebe };
}
const ereignisse = [];

describe("N1 Schalter und Eingaben", () => {
  it("ohne Schalter oder mit einem Schalter aus: nichts läuft, die Betriebsliste wird nicht einmal gelesen", async () => {
    for (const schalter of [undefined, { prozess: () => "aus", laufzeit: () => "an" }, { prozess: () => "an", laufzeit: () => "AN" }]) {
      const t = bauen({ schalter });
      const liste = vi.fn(() => t.betriebe);
      const r = await t.nacht.laufen({ heute: HEUTE, betriebe: liste });
      expect(r.abbruch).toBe("KI_AUS");
      expect(liste).not.toHaveBeenCalled();
      expect(t.gateway.ausfuehren).not.toHaveBeenCalled();
      expect(t.hauptbuch.schreiben).not.toHaveBeenCalled();
    }
  });
  it("ungültiger Tag oder keine Betriebsliste: KI_EINGABE, kein Aufruf", async () => {
    const t = bauen();
    for (const a of [{ heute: "16.11.2026", betriebe: () => t.betriebe }, { heute: HEUTE }, { heute: HEUTE, betriebe: [] }, null, {}])
      expect((await t.nacht.laufen(a)).abbruch, JSON.stringify(a)).toBe("KI_EINGABE");
    expect(t.gateway.ausfuehren).not.toHaveBeenCalled();
  });
  it("unvollständige Bauteile sind Konfigurationsfehler", () => {
    const t = bauen();
    expect(() => erzeugeBatchNachtlauf({ batch: t.batch, hauptbuch: t.hauptbuch })).toThrow();
    expect(() => erzeugeBatchNachtlauf({ batch: t.batch, ablage: t.ablage })).toThrow();
    expect(() => erzeugeBatchNachtlauf({ hauptbuch: t.hauptbuch, ablage: t.ablage })).toThrow();
  });
});

describe("Ablauf gegen die Attrappe", () => {
  it("ein Betrieb mit Ereignissen: je Funktion eine Einheit, Ergebnis in der Ablage, Hauptbuch „fertig“; die Attrappe sieht nur Zahlen", async () => {
    const t = bauen();
    const r = await t.lauf();
    expect(r).toMatchObject({ eingeplant: 3, fertig: 3, offen: 0, aufgegeben: 0, abbruch: null });
    expect(t.anbieter.aufrufe).toHaveLength(3);
    expect([...t.gespeichert.keys()].sort()).toEqual([...t.buch.keys()].sort());
    for (const [k, v] of t.buch) { expect(k).toMatch(/^n2026-11-16-F(4|11|12)-[0-9a-f]{12}$/); expect(v).toEqual({ status: "fertig", versuche: 1 }); }
    for (const d of t.gespeichert.values()) expect(d.kennzeichnung).toMatchObject({ kiGestuetzt: true, entwurf: true });
    expect(JSON.stringify(t.anbieter.aufrufe)).not.toMatch(/Vorname|Nachname|Haus m1|Station Linde/);
  });
  it("kein Ereignis: keine Einheit, kein Aufruf", async () => {
    const ruhig = eintragBetrieb("m1", steuerung(["F4", "F11"]), "raum-a", { dienstarten: [], anfragen: [] });
    const t = bauen({ betriebe: [ruhig] });
    expect(await t.lauf()).toMatchObject({ eingeplant: 0, fertig: 0 });
    expect(t.gateway.ausfuehren).not.toHaveBeenCalled();
  });
});

describe("N4 Idempotenz und Wiederaufnahme", () => {
  it("ein zweiter Lauf am selben Tag führt nichts doppelt aus", async () => {
    const t = bauen();
    await t.lauf();
    const r2 = await t.lauf();
    expect(r2).toMatchObject({ uebersprungen: 3, eingeplant: 0, fertig: 0 });
    expect(t.anbieter.aufrufe).toHaveLength(3);
  });
  it("ein neuer Tag ist eine neue Einheit", async () => {
    const t = bauen();
    await t.lauf();
    expect((await t.lauf(t.betriebe, "2026-11-17")).fertig).toBe(3);
    expect(t.anbieter.aufrufe).toHaveLength(6);
  });
  it("Ausfall bei der zweiten Einheit: ein Neustart (neuer Batch, gleiches Hauptbuch) macht nur diese nach", async () => {
    const t = bauen({ skript: (nr) => { if (nr === 2) throw new Error("Absturz"); return { text: "Aus den Fakten." }; } });
    const r1 = await t.lauf();
    expect(r1.fertig).toBe(2);
    expect(r1.offen).toBe(1);
    const t2 = bauen({ hauptbuch: t.hauptbuch });
    const r2 = await t2.lauf();
    expect(r2).toMatchObject({ uebersprungen: 2, eingeplant: 1, fertig: 1 });
    expect([...t.buch.values()].every((v) => v.status === "fertig")).toBe(true);
    expect(t2.anbieter.aufrufe).toHaveLength(1);
  });
  it("Wiederaufnahme im selben Prozess: ein offener Versuch läuft mit neuem Schlüssel erneut", async () => {
    let schlecht = true;
    const t = bauen({ skript: () => { if (schlecht) throw new Error("x"); return { text: "Aus den Fakten." }; } });
    expect((await t.lauf()).fertig).toBe(0);
    schlecht = false;
    const r = await t.lauf();
    expect(r.fertig).toBe(3);
    expect([...t.buch.values()].every((v) => v.versuche === 2)).toBe(true);
  });
  it("nach versucheMax erfolglosen Versuchen wird aufgegeben: kein Endloslauf, kein weiterer Anbieteraufruf", async () => {
    const t = bauen({ modus: "fehler", versucheMax: 2 });
    for (let i = 0; i < 5; i++) await t.lauf();
    const n = t.anbieter.aufrufe.length;
    expect([...t.buch.values()].every((v) => v.status === "aufgegeben")).toBe(true);
    await t.lauf();
    expect(t.anbieter.aufrufe).toHaveLength(n);
    expect(n).toBeLessThanOrEqual(3 * 2);
    expect(NACHTLAUF_GRENZEN.versucheMax).toBe(3);
  });
  it("der Versuch wird VOR dem Start gebucht: ein Absturz mitten im Aufruf zählt", async () => {
    const t = bauen({ skript: () => new Promise(() => {}) });
    t.hauptbuch.schreiben.mockImplementation((k, v) => { t.buch.set(k, { ...v }); });
    const p = t.lauf();
    await new Promise((r) => setTimeout(r, 50));
    expect([...t.buch.values()].some((v) => v.status === "offen" && v.versuche === 1)).toBe(true);
    void p;
  });
  it("Hauptbuch unlesbar: nichts wird blind ausgeführt", async () => {
    const t = bauen({ hauptbuch: { lesen: () => { throw new Error("weg"); }, schreiben: vi.fn() } });
    const r = await t.lauf();
    expect(r.fertig).toBe(0);
    expect(t.gateway.ausfuehren).not.toHaveBeenCalled();
  });
  it("Hauptbuch nicht beschreibbar: kein Aufruf ohne gebuchten Versuch", async () => {
    const t = bauen({ hauptbuch: { lesen: () => null, schreiben: () => { throw new Error("weg"); } } });
    const r = await t.lauf();
    expect(r.fertig).toBe(0);
    expect(t.gateway.ausfuehren).not.toHaveBeenCalled();
  });
  it("Ablage fällt aus: Einheit bleibt offen, nie „fertig“ ohne gespeichertes Ergebnis", async () => {
    const t = bauen({ ablage: { speichern: () => { throw new Error("Platte voll"); } } });
    const r = await t.lauf();
    expect(r.fertig).toBe(0);
    expect([...t.buch.values()].every((v) => v.status === "offen")).toBe(true);
  });
});

describe("N2 Steuerung je Betrieb", () => {
  const faelle = [
    ["Hauptschalter aus", steuerung(ALLE, { betrieb: { an: false, ...am } })],
    ["ohne Steuerung", {}],
    ["unlesbarer Stand", { kiSteuerung: "kaputt" }],
    ["Pause der Vertretung", steuerung(ALLE, { pause: { aktiv: true, ...am } })],
    ["Pause der Leitung", steuerung(ALLE, { leitungPause: { aktiv: true, ...am } })],
    ["Sperre durch das System", steuerung(ALLE, { systemSperre: { aktiv: true, ...am } })],
    ["Frage nach der Vertretung unbeantwortet", steuerung(ALLE, { betriebsratFrage: undefined })],
    ["Vertretung „ja“ ohne Aufhebung", steuerung(ALLE, { betriebsratFrage: { antwort: "ja", ...am } })],
    ["keine Funktion eingeschaltet", steuerung([])],
  ];
  it.each(faelle)("%s: keine Einheit, kein Aufruf", async (_n, ki) => {
    const t = bauen({ betriebe: [eintragBetrieb("m1", ki)] });
    expect((await t.lauf()).eingeplant).toBe(0);
    expect(t.gateway.ausfuehren).not.toHaveBeenCalled();
    expect(t.buch.size).toBe(0);
  });
  it("nur die eingeschalteten Funktionen laufen", async () => {
    const t = bauen({ betriebe: [eintragBetrieb("m1", steuerung(["F11"]))] });
    expect((await t.lauf()).fertig).toBe(1);
    expect(t.anbieter.aufrufe.map((a) => a.paket.funktion)).toEqual(["F11"]);
  });
  it("ohne Prozessschalter der Steuerung (nicht „an“): nichts läuft", async () => {
    const t = bauen();
    const nacht = erzeugeBatchNachtlauf({ batch: t.batch, hauptbuch: t.hauptbuch, ablage: t.ablage, schalter: AN, prozessSchalter: true });
    expect((await nacht.laufen({ heute: HEUTE, betriebe: () => t.betriebe })).eingeplant).toBe(0);
    expect(t.gateway.ausfuehren).not.toHaveBeenCalled();
  });
  it("Pause mitten im Lauf: die nächste Einheit entfällt (frisch gelesen)", async () => {
    let gelesen = 0;
    const t = bauen({ neuLesen: (b) => { gelesen += 1; return gelesen <= 1 ? b.mandant : { ...b.mandant, einstellungen: steuerung(ALLE, { leitungPause: { aktiv: true, ...am } }) }; } });
    const r = await t.lauf();
    expect(r.fertig).toBe(1);
    expect(r.entfallen).toBeGreaterThanOrEqual(2);
    expect(t.anbieter.aufrufe).toHaveLength(1);
  });
  it("frisches Lesen schlägt fehl oder liefert nichts: Einheit entfällt", async () => {
    for (const neuLesen of [() => { throw new Error("x"); }, () => null, () => undefined]) {
      const t = bauen({ neuLesen });
      expect((await t.lauf()).fertig).toBe(0);
      expect(t.gateway.ausfuehren).not.toHaveBeenCalled();
    }
  });
});

describe("N5 Mandantentrennung und Betriebe untereinander", () => {
  it("zwei Betriebe, getrennte Einheiten; ausgeschaltet ist nur der eine", async () => {
    const a = eintragBetrieb("m1"), b = eintragBetrieb("m2", steuerung(ALLE, { betrieb: { an: false, ...am } }), "raum-b");
    const t = bauen({ betriebe: [a, b] });
    const r = await t.lauf();
    expect(r.fertig).toBe(3);
    const bBetriebe = new Set([...t.buch.keys()].map((k) => k.split("-").pop()));
    expect(bBetriebe.size).toBe(1);
  });
  it("gleiche Betrieb-IDs in verschiedenen Beständen kollidieren nicht in Hauptbuch und Ablage", async () => {
    const t = bauen({ betriebe: [eintragBetrieb("m1", steuerung(), "raum-a"), eintragBetrieb("m1", steuerung(), "raum-b")] });
    const r = await t.lauf();
    expect(r).toMatchObject({ fertig: 6, uebersprungen: 0 });
    expect(t.buch.size).toBe(6);
  });
  it("Betrieb 1 hat sein Kontingent erreicht: Betrieb 2 läuft trotzdem weiter", async () => {
    const t = bauen({ betriebe: [eintragBetrieb("m1", steuerung(), "raum-a"), eintragBetrieb("m2", steuerung(), "raum-b")] });
    const echt = t.limits.stand.bind(t.limits);
    vi.spyOn(t.limits, "stand").mockImplementation((k) => { const s = echt(k); return String(k).startsWith("raum-a") ? { ...s, credits: { ...s.credits, rest: 0 }, tagesRest: 0 } : s; });
    const r = await t.lauf();
    expect(r.abbruch).toBeNull();
    expect(r.fertig).toBe(3);
    expect([...t.buch.entries()].filter(([, v]) => v.status === "fertig")).toHaveLength(3);
  });
  it("ein fehlerhafter Eintrag der Betriebsliste stört die anderen nicht", async () => {
    const t = bauen({ betriebe: [null, { bestand: "", mandant: {} }, { bestand: "raum-a", betrieb: 0, mandant: null }, eintragBetrieb("m1")] });
    const r = await t.lauf();
    expect(r.fertig).toBe(3);
    expect(r.entfallen).toBeGreaterThanOrEqual(3);
  });
  it("die Betriebsliste wirft: sauberer Abbruch, nichts läuft", async () => {
    const t = bauen();
    const r = await t.nacht.laufen({ heute: HEUTE, betriebe: () => { throw new Error("x"); } });
    expect(r.abbruch).toBe("KI_INTERN");
    expect(t.gateway.ausfuehren).not.toHaveBeenCalled();
  });
});

describe("N7 Protokollierung ohne personenbezogene Inhalte", () => {
  it("Bericht, Hauptbuch und Gateway-Protokoll tragen keine Namen, Texte oder Betriebsklarnamen", async () => {
    ereignisse.length = 0;
    const t = bauen();
    const r = await t.lauf();
    const s = JSON.stringify([r, [...t.buch.entries()], ereignisse]);
    expect(ereignisse.length).toBeGreaterThan(0);
    for (const v of ["Vorname", "Nachname", "Haus m1", "Station Linde", "raum-a", "Aus den Fakten"]) expect(s, v).not.toContain(v);
    expect(Object.keys(r).sort()).toEqual(["abbruch", "aufgegeben", "eingeplant", "entfallen", "fertig", "offen", "uebersprungen"]);
  });
  it("die Sitzung des Laufs ist die Leitung des Betriebs mit fester Kennung (kein anderes Konto, kein Betreiber)", async () => {
    const t = bauen();
    await t.lauf();
    for (const [s] of t.gateway.ausfuehren.mock.calls) expect(s).toMatchObject({ rolle: "leitung", person: "nachtlauf", bestand: "raum-a" });
  });
});

describe("Nicht verdrahtet", () => {
  it("weder server/funktionen noch server/lib/*.mjs kennen den Nachtlauf; server.mjs bindet nur den fail-closed Takt ein", () => {
    const k = [];
    for (const d of ["server/funktionen", "server/lib"]) for (const f of readdirSync(path.join(WURZEL, d))) if (f.endsWith(".mjs")) k.push(path.join(WURZEL, d, f));
    for (const f of k) expect(readFileSync(f, "utf8"), f).not.toMatch(/batch-nachtlauf|erzeugeBatchNachtlauf/);
    const serverSrc = readFileSync(path.join(WURZEL, "server.mjs"), "utf8");
    expect(serverSrc).not.toMatch(/erzeugeBatchNachtlauf/);
    expect(serverSrc).toMatch(/if\s*\(process\.env\.CENTRIC_KI_NACHTLAUF_AN === "1"\)\s*\{[\s\S]*?if\s*\(m\.kiNachtlaufGateOffen\(process\.env\)\)\s*\{[\s\S]*?m\.batchNachtlaufTaktStarten\(/);
  });
  it("kein process.env, kein Netz, keine Datei im Nachtlauf", () => {
    const q = readFileSync(path.join(WURZEL, "server/lib/intelligence/funktionen/batch-nachtlauf.mjs"), "utf8").replace(/\/\*[\s\S]*?\*\//g, "");
    expect(q).not.toMatch(/process\.|\bfetch\s*\(|node:(fs|https?|net|child_process)|\bimport\s*\(|setInterval|setTimeout/);
  });
});

describe("Persistenter Store (ablage.mjs / getStore(\"centric-ki-lauf\"))", () => {
  const mitTempAblage = async (fn) => {
    const wurzel = mkdtempSync(path.join(tmpdir(), "centric-nachtlauf-"));
    const vorherDaten = process.env.CENTRIC_DATEN;
    const vorherAblage = process.env.CENTRIC_ABLAGE;
    process.env.CENTRIC_DATEN = wurzel;
    process.env.CENTRIC_ABLAGE = "dateien";
    try {
      const { getStore } = await import("../server/lib/ablage.mjs");
      const store = getStore({ name: "centric-ki-lauf", consistency: "strong" });
      await fn({ store, wurzel });
    } finally {
      if (vorherDaten === undefined) delete process.env.CENTRIC_DATEN; else process.env.CENTRIC_DATEN = vorherDaten;
      if (vorherAblage === undefined) delete process.env.CENTRIC_ABLAGE; else process.env.CENTRIC_ABLAGE = vorherAblage;
      rmSync(wurzel, { recursive: true, force: true });
    }
  };
  const alleDateienText = (dir) => {
    const aus = [];
    for (const e of readdirSyncFs(dir, { withFileTypes: true })) {
      const p = path.join(dir, e.name);
      if (e.isDirectory()) aus.push(...alleDateienText(p));
      else aus.push(e.name + "\n" + readFileSync(p, "utf8"));
    }
    return aus.join("\n");
  };

  it("Konfiguration: fehlende Store-Methoden, ungültige TTL oder gemischte Optionen werfen", () => {
    const t = bauen();
    expect(() => erzeugeNachtlaufSpeicher({})).toThrow();
    expect(() => erzeugeNachtlaufSpeicher({ store: { get() {}, setJSON() {}, delete() {} } })).toThrow();
    const okStore = { get: async () => null, setJSON: async () => {}, delete: async () => {}, list: async () => ({ blobs: [] }) };
    const okSperr = () => ({ namen: [], betriebsnamen: [], raum: [] });
    expect(() => erzeugeNachtlaufSpeicher({ store: okStore })).toThrow(/Sperrliste/);
    expect(() => erzeugeNachtlaufSpeicher({ store: okStore, ttlMs: 0, sperrlisteFuer: okSperr })).toThrow();
    expect(() => erzeugeNachtlaufSpeicher({ store: okStore, ttlMs: NACHTLAUF_SPEICHER_MAX_TTL_MS + 1, sperrlisteFuer: okSperr })).toThrow();
    expect(() => erzeugeNachtlaufSpeicher({ store: okStore, jetzt: "nie", sperrlisteFuer: okSperr })).toThrow();
    expect(() => erzeugeNachtlaufSpeicher({ store: okStore, sperrlisteFuer: 123 })).toThrow();
    expect(() => erzeugeBatchNachtlauf({ batch: t.batch, store: okStore, hauptbuch: t.hauptbuch, sperrlisteFuer: okSperr })).toThrow();
    expect(() => erzeugeBatchNachtlauf({ batch: t.batch, store: okStore, ablage: t.ablage, sperrlisteFuer: okSperr })).toThrow();
  });

  it("Rundweg über echte Dateiablage: Neustart-Idempotenz, Mandantentrennung, kein Klartext-PII auf Platte, Löschen & Aufräumen", async () => {
    await mitTempAblage(async ({ store, wurzel }) => {
      const betriebe = [
        eintragBetrieb("m1", steuerung(), "raum-a"),
        eintragBetrieb("m1", steuerung(), "raum-b"),
      ];
      const uhr = { t: Date.UTC(2026, 10, 16, 3, 0, 0) };
      const sperrlisteFuer = (einheit) => {
        const b = betriebe.find((x) => einheit.endsWith(`-${nachtlaufBetriebKey(x.bestand, x.betrieb)}`)) || betriebe[0];
        return sperrlisteBilden(b.mandant, { raum: b.bestand });
      };
      const bauLauf = (bListe = betriebe) => {
        const t = bauen({ betriebe: bListe });
        const speicher = erzeugeNachtlaufSpeicher({ store, jetzt: () => uhr.t, sperrlisteFuer });
        const nacht = erzeugeBatchNachtlauf({ batch: t.batch, store, jetzt: () => uhr.t, schalter: AN, prozessSchalter: "an", sperrlisteFuer });
        return { t, speicher, nacht };
      };

      const l1 = bauLauf();
      const r1 = await l1.nacht.laufen({ heute: HEUTE, betriebe: () => betriebe });
      expect(r1).toMatchObject({ eingeplant: 6, fertig: 6, offen: 0, aufgegeben: 0, abbruch: null });
      expect(l1.t.anbieter.aufrufe).toHaveLength(6);

      /* Neustart mit frischem Batch und frischem Speicher auf derselben Dateiablage: nichts doppelt. */
      const l2 = bauLauf();
      const r2 = await l2.nacht.laufen({ heute: HEUTE, betriebe: () => betriebe });
      expect(r2).toMatchObject({ eingeplant: 0, uebersprungen: 6, fertig: 0, offen: 0, abbruch: null });
      expect(l2.t.anbieter.aufrufe).toHaveLength(0);

      /* Mandantentrennung: raum-a und raum-b sehen nur ihre eigenen Ergebnisse; Querlesen liefert null. */
      const ergA = await l2.speicher.listen({ bestand: "raum-a", betrieb: 0 });
      const ergB = await l2.speicher.listen({ bestand: "raum-b", betrieb: 0 });
      const ergC = await l2.speicher.listen({ bestand: "raum-a", betrieb: 1 });
      expect(ergA).toHaveLength(3);
      expect(ergB).toHaveLength(3);
      expect(ergC).toHaveLength(0);
      expect(new Set(ergA.map((e) => e.einheit)).intersection(new Set(ergB.map((e) => e.einheit))).size).toBe(0);
      expect(await l2.speicher.lesen({ bestand: "raum-a", betrieb: 0, einheit: ergA[0].einheit })).toMatchObject({ einheit: ergA[0].einheit });
      expect(await l2.speicher.lesen({ bestand: "raum-b", betrieb: 0, einheit: ergA[0].einheit })).toBeNull();
      expect(await l2.speicher.lesen({ bestand: "raum-a", betrieb: 1, einheit: ergA[0].einheit })).toBeNull();

      /* Kein Personenbezug und keine Klartext-Raum-/Betriebskennung in Dateinamen oder JSON-Inhalten. */
      const platte = alleDateienText(wurzel);
      for (const verboten of ["Vorname", "Nachname", "Haus m1", "Station Linde", "raum-a", "raum-b"]) {
        expect(platte, verboten).not.toContain(verboten);
      }

      /* Löschen eines Betriebs lässt den anderen unberührt. */
      const del = await l2.speicher.betriebLoeschen({ bestand: "raum-a", betrieb: 0 });
      expect(del).toMatchObject({ geloescht: 6, fehler: [] });
      expect(await l2.speicher.listen({ bestand: "raum-a", betrieb: 0 })).toHaveLength(0);
      expect(await l2.speicher.listen({ bestand: "raum-b", betrieb: 0 })).toHaveLength(3);

      /* Aufräumen entfernt abgelaufene und beschädigte Einträge, nicht aber aktive. */
      expect(await l2.speicher.aufraeumen()).toEqual({ geprueft: 6, faellig: 0, geloescht: 0, fehler: 0 });
      await store.setJSON(`${NACHTLAUF_SPEICHER_PRAEFIX}erg:kaputt:x`, { kaputt: true });
      expect(await l2.speicher.aufraeumen()).toEqual({ geprueft: 7, faellig: 1, geloescht: 1, fehler: 0 });
      uhr.t += NACHTLAUF_SPEICHER_MAX_TTL_MS + 1;
      expect(await l2.speicher.aufraeumen()).toEqual({ geprueft: 6, faellig: 6, geloescht: 6, fehler: 0 });
    });
  });

  it("Absturz nach Teilausführung: persistentes Hauptbuch führt nur offene Einheiten nach", async () => {
    await mitTempAblage(async ({ store }) => {
      const okSperr = () => sperrlisteBilden(betrieb("m1"), { raum: "raum-a" });
      const t1 = bauen({ skript: (nr) => { if (nr === 2) throw new Error("Absturz"); return { text: "Aus den Fakten." }; } });
      const nacht1 = erzeugeBatchNachtlauf({ batch: t1.batch, store, schalter: AN, prozessSchalter: "an", sperrlisteFuer: okSperr });
      const r1 = await nacht1.laufen({ heute: HEUTE, betriebe: () => t1.betriebe });
      expect(r1).toMatchObject({ fertig: 2, offen: 1 });

      const t2 = bauen();
      const nacht2 = erzeugeBatchNachtlauf({ batch: t2.batch, store, schalter: AN, prozessSchalter: "an", sperrlisteFuer: okSperr });
      const r2 = await nacht2.laufen({ heute: HEUTE, betriebe: () => t2.betriebe });
      expect(r2).toMatchObject({ uebersprungen: 2, eingeplant: 1, fertig: 1, offen: 0 });
      expect(t2.anbieter.aufrufe).toHaveLength(1);
    });
  });

  it("Negativtests: beschädigtes Hauptbuch, PII-Felder, ungültige Kennzeichnung, Sperrlisten-Leck und Lesefehler beim Aufräumen", async () => {
    await mitTempAblage(async ({ store }) => {
      const key = nachtlaufBetriebKey("raum-a", 0);
      const einheit = `n${HEUTE}-F4-${key}`;
      const mandant = betrieb("m1");
      const sperrliste = sperrlisteBilden(mandant, { raum: "raum-a" });
      const sp = erzeugeNachtlaufSpeicher({ store, sperrlisteFuer: () => sperrliste });

      /* Zusätzliche Felder / PII in Hauptbuch und Ablage werden strikt abgewiesen. */
      await expect(sp.hauptbuch.schreiben(einheit, { status: "fertig", versuche: 1, vorname: "Anna" })).rejects.toThrow();
      await expect(sp.hauptbuch.schreiben("ungueltig", { status: "fertig", versuche: 1 })).rejects.toThrow();
      await expect(sp.hauptbuch.schreiben(`n2026-02-30-F4-${key}`, { status: "fertig", versuche: 1 })).rejects.toThrow();
      await expect(sp.ablage.speichern(einheit, { funktion: "F11", antwort: { text: "ok" }, kennzeichnung: { kiGestuetzt: true, entwurf: true } })).rejects.toThrow();
      await expect(sp.ablage.speichern(einheit, { funktion: "F4", antwort: { text: "ok", vorname: "Anna" }, kennzeichnung: { kiGestuetzt: true, entwurf: true } })).rejects.toThrow();
      await expect(sp.ablage.speichern(einheit, { funktion: "F4", antwort: { text: "ok" }, kennzeichnung: { kiGestuetzt: false, entwurf: true } })).rejects.toThrow();
      await expect(sp.ablage.speichern(einheit, { funktion: "F4", antwort: { text: "ok" }, kennzeichnung: { kiGestuetzt: true, entwurf: true, veroeffentlicht: true } })).rejects.toThrow();
      await expect(sp.ablage.speichern(einheit, { funktion: "F4", antwort: { text: "Bericht für Haus m1" }, kennzeichnung: { kiGestuetzt: true, entwurf: true } })).rejects.toThrow();
      const asiaDummy = ["AS", "IA", "A".repeat(16)].join("");
      const ghoDummy = ["gh", "o_", "a".repeat(24)].join("");
      const lowerPemDummy = ["-----be", "gin rsa pri", "vate key-----"].join("");
      const skDummy = ["sk", "-", "a".repeat(24)].join("");
      await expect(sp.ablage.speichern(einheit, { funktion: "F4", antwort: { text: asiaDummy }, kennzeichnung: { kiGestuetzt: true, entwurf: true } })).rejects.toThrow();
      await expect(sp.ablage.speichern(einheit, { funktion: "F4", antwort: { text: ghoDummy }, kennzeichnung: { kiGestuetzt: true, entwurf: true } })).rejects.toThrow();
      await expect(sp.ablage.speichern(einheit, { funktion: "F4", antwort: { text: lowerPemDummy }, kennzeichnung: { kiGestuetzt: true, entwurf: true } })).rejects.toThrow();
      await expect(sp.ablage.speichern(einheit, { funktion: "F4", antwort: { text: skDummy }, kennzeichnung: { kiGestuetzt: true, entwurf: true } })).rejects.toThrow();
      expect(await sp.listen({ bestand: "raum-a", betrieb: 0 })).toHaveLength(0);

      /* Wortbestandteile mit "sk-" dürfen keine Falsch-Positive in der Ablage auslösen. */
      await sp.ablage.speichern(einheit, { funktion: "F4", antwort: { text: "Siehe risk-assessment-matrix und task-beschreibung-neu." }, kennzeichnung: { kiGestuetzt: true, entwurf: true, veroeffentlicht: false } });
      expect(await sp.listen({ bestand: "raum-a", betrieb: 0 })).toHaveLength(1);
      await store.delete(`${NACHTLAUF_SPEICHER_PRAEFIX}erg:${key}:${einheit}`);
      expect(await sp.listen({ bestand: "raum-a", betrieb: 0 })).toHaveLength(0);

      /* Beschädigtes Hauptbuch wirft: der Nachtlauf setzt versuche nicht zurück und ruft kein Gateway. */
      await store.setJSON(`${NACHTLAUF_SPEICHER_PRAEFIX}hb:${key}:${einheit}`, { v: 1, manipuliert: true });
      const t = bauen();
      const nacht = erzeugeBatchNachtlauf({ batch: t.batch, store, schalter: AN, prozessSchalter: "an", funktionen: ["F4"], sperrlisteFuer: () => sperrliste });
      const r = await nacht.laufen({ heute: HEUTE, betriebe: () => t.betriebe });
      expect(r).toMatchObject({ eingeplant: 0, fertig: 0, offen: 1 });
      expect(t.gateway.ausfuehren).not.toHaveBeenCalled();

      /* E/A-Fehler beim Lesen im Löschlauf zählt als Fehler und löscht nichts. */
      const del = vi.fn(async () => {});
      const fehlerSp = erzeugeNachtlaufSpeicher({
        store: {
          get: async () => { throw new Error("io"); },
          setJSON: async () => {},
          delete: del,
          list: async ({ prefix }) => ({ blobs: prefix.includes(":hb:") ? [{ key: `${prefix}${key}:${einheit}` }] : [] }),
        },
        sperrlisteFuer: () => sperrliste,
      });
      expect(await fehlerSp.aufraeumen()).toEqual({ geprueft: 1, faellig: 0, geloescht: 0, fehler: 1 });
      expect(del).not.toHaveBeenCalled();
    });
  });

  it("Fail-closed ohne BE-02 (Live-Gate geschlossen & TARIFE_2027 budgetMikroEuro === null): 0 Transportaufrufe, 0 fertig", async () => {
    await mitTempAblage(async ({ store }) => {
      const transport = vi.fn(async () => ({ status: 200, daten: { ausgabe: { text: "darf nicht" } } }));
      const live = erzeugeLiveAnbieter({
        env: {},
        konfig: { freigabe: false, monatsbudget: 0, avv: { status: "beantragt", datum: "2026-01-01" } },
        transport,
      });
      const limits = testLimits({
        tarifFuer: () => null,
        grenzenFuer: () => ({ credits: TARIFE_2027.assist.credits, budgetMikroEuro: TARIFE_2027.assist.budgetMikroEuro }),
        gesamtTagesCredits: 1000,
        gesamtHartTagesCredits: 2000,
      });
      const betriebe = [eintragBetrieb("m1")];
      const gw = erzeugeGateway({
        ...KOSTEN_TEST,
        anbieter: live,
        ladeBestand: () => ({ version: 9, mandanten: betriebe.map((b) => b.mandant) }),
        schluesselbund: schluesselbundTest(),
        registry: registryTest(),
        versionen: VERSIONEN,
        limits,
        audit: erzeugeAudit({ senke: () => {} }),
        schalter: AN,
        betriebAktiv: () => true,
        funktionenFreigegeben: ALLE,
        faktenquelle: leitstandFaktenquelle(() => HEUTE),
        zeiten: { stufeMs: 5000, deadlineMs: 20000, maxWiederholungen: 0, minRestMs: 0 },
        schlafen: () => Promise.resolve(),
      });
      const batch = erzeugeBatchLauf({ gateway: gw, limits, schalter: AN, funktionenFreigegeben: ALLE, kostenMaxJeStufe: () => 0 });
      const okSperr = () => sperrlisteBilden(betrieb("m1"), { raum: "raum-a" });
      const nacht = erzeugeBatchNachtlauf({ batch, store, schalter: AN, prozessSchalter: "an", sperrlisteFuer: okSperr });
      const r = await nacht.laufen({ heute: HEUTE, betriebe: () => betriebe });
      expect(r.fertig).toBe(0);
      expect(transport).not.toHaveBeenCalled();
      const sp = erzeugeNachtlaufSpeicher({ store, sperrlisteFuer: okSperr });
      expect(await sp.listen({ bestand: "raum-a", betrieb: 0 })).toHaveLength(0);
    });
  });
});
