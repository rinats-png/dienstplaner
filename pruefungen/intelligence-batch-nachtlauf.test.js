/* ==========================================================================
   INTELLIGENCE — NÄCHTLICHER BATCH-LAUF F4/F11/F12 (WP-I29 Teil 2), gegen Gateway und Anbieter-Attrappe
   Idempotenz, Wiederaufnahme, Steuerung je Betrieb, Mandantentrennung, Kontingent, Protokollierung ohne Inhalte. Nichts verdrahtet.
   Aufruf: npx vitest run pruefungen/intelligence-batch-nachtlauf.test.js
   ========================================================================== */
import { describe, it, expect, vi } from "vitest";
import { readFileSync, readdirSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { erzeugeBatchNachtlauf, NACHTLAUF_GRENZEN } from "../server/lib/intelligence/funktionen/batch-nachtlauf.mjs";
import { leitstandFaktenquelle } from "../server/lib/intelligence/funktionen/leitstand-fakten.mjs";
import { erzeugeBatchLauf } from "../server/lib/intelligence/funktionen/batch-lauf.mjs";
import { erzeugeGateway } from "../server/lib/intelligence/gateway/gateway.mjs";
import { erzeugeAttrappe } from "../server/lib/intelligence/gateway/attrappe.mjs";
import { erzeugeAudit } from "../server/lib/intelligence/gateway/audit.mjs";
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
  it("weder server.mjs noch server/funktionen noch server/lib/*.mjs kennen den Nachtlauf", () => {
    const k = [path.join(WURZEL, "server.mjs")];
    for (const d of ["server/funktionen", "server/lib"]) for (const f of readdirSync(path.join(WURZEL, d))) if (f.endsWith(".mjs")) k.push(path.join(WURZEL, d, f));
    for (const f of k) expect(readFileSync(f, "utf8"), f).not.toMatch(/batch-nachtlauf|erzeugeBatchNachtlauf/);
  });
  it("kein process.env, kein Netz, keine Datei im Nachtlauf", () => {
    const q = readFileSync(path.join(WURZEL, "server/lib/intelligence/funktionen/batch-nachtlauf.mjs"), "utf8").replace(/\/\*[\s\S]*?\*\//g, "");
    expect(q).not.toMatch(/process\.|\bfetch\s*\(|node:(fs|https?|net|child_process)|\bimport\s*\(|setInterval|setTimeout/);
  });
});
