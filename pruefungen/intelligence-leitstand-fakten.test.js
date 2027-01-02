/* ==========================================================================
   INTELLIGENCE — F4, F11, F12 durch Batch-Lauf und Gateway gegen die Attrappe (WP-I29)

   Die Modellseite bekommt nur Zahlen je Ereignisart: keine Person, kein Name. Ohne Ereignis kein Eintrag und kein Aufruf.
   F4 nur Leitung. Schalter aus: nichts läuft. Fester Tag, keine Uhr.

   Aufruf: npx vitest run pruefungen/intelligence-leitstand-fakten.test.js
   ========================================================================== */
import { describe, it, expect, vi } from "vitest";
import { leitstandFaktenquelle, leitstandStapel } from "../server/lib/intelligence/funktionen/leitstand-fakten.mjs";
import { erzeugeBatchLauf } from "../server/lib/intelligence/funktionen/batch-lauf.mjs";
import { erzeugeGateway } from "../server/lib/intelligence/gateway/gateway.mjs";
import { erzeugeAttrappe } from "../server/lib/intelligence/gateway/attrappe.mjs";
import { erzeugeAudit } from "../server/lib/intelligence/gateway/audit.mjs";
import { VERSIONEN, S, schluesselbundTest, registryTest, KOSTEN_TEST, testLimits } from "./intelligence-gateway-fixture.mjs";

const HEUTE = "2026-11-16";
const AN = { prozess: () => "an", laufzeit: () => "an" };
const ALLE = ["F4", "F11", "F12"];

function betrieb(extra = {}) {
  return { id: "m1", name: "Haus Weide", bundesland: "HB", einheiten: [{ id: "e1", name: "Station Linde" }], qualifikationen: [],
    dienstarten: [{ id: "F", kurz: "F", name: "Frueh", start: "06:00", ende: "14:00", mindest: { mo_do: 2, fr: 2, sa: 2, so: 2 } }],
    personen: ["lt", "pl", "ma"].map((id) => ({ id, vorname: `Vorname${id}`, nachname: `Nachname${id}`, bereich: "e1", wochenstunden: 38, qualifikationen: [],
      rolle: id === "lt" ? "leitung" : id === "pl" ? "planer" : "mitarbeiter", zugehoerigkeit: [{ ab: "2020-01-01", einheitId: "e1" }] })),
    abweichungen: {}, abwesenheiten: [], anfragen: [{ id: "a1", personId: "ma", typ: "tausch", status: "offen", datum: HEUTE }], nachrichten: [],
    einstellungen: { ruhezeit: 11, maxFolge: 6, maxUrlaubJeEinheit: 2 }, ...extra };
}

function bauen(m = betrieb(), schalter = AN) {
  const limits = testLimits({ jetzt: () => Date.UTC(2026, 10, 16, 10), tarifFuer: () => "intelligence", gesamtTagesCredits: 1000, gesamtHartTagesCredits: 2000 });
  const anbieter = erzeugeAttrappe({ modus: "ok" });
  const gw = erzeugeGateway({ ...KOSTEN_TEST, anbieter, ladeBestand: () => ({ version: 9, mandanten: [m] }), schluesselbund: schluesselbundTest(), registry: registryTest(),
    versionen: VERSIONEN, limits, audit: erzeugeAudit({ senke: () => {}, jetzt: () => 0 }), schalter: AN, betriebAktiv: () => true, funktionenFreigegeben: ALLE,
    faktenquelle: leitstandFaktenquelle(() => HEUTE), zeiten: { stufeMs: 5000, deadlineMs: 20000, maxWiederholungen: 0, minRestMs: 0 }, schlafen: () => Promise.resolve(),
    zufallId: () => "Testauftrag000001", kostenMaxJeStufe: () => 0, kostenIst: () => 0 });
  const gateway = { ausfuehren: vi.fn((s, a) => gw.ausfuehren(s, a)) };
  const batch = erzeugeBatchLauf({ gateway, limits, schalter, funktionenFreigegeben: ALLE, kostenMaxJeStufe: () => 0 });
  return { batch, gateway, anbieter };
}
const sitzung = { ...S.leitung, person: "lt" };

describe("F4, F11, F12 gegen die Attrappe", () => {
  it("laufen im Stapel; die Attrappe sieht nur Zahlen je Ereignisart, keine Person", async () => {
    const eintraege = leitstandStapel(betrieb(), HEUTE, ALLE);
    expect(eintraege.map((e) => e.funktion)).toEqual(ALLE);
    const t = bauen();
    const r = await t.batch.starten(sitzung, { schluessel: "leitstand-0001", eintraege });
    await t.batch.warten(sitzung, r.id);
    const e = t.batch.ergebnis(sitzung, r.id);
    expect(e.eintraege.map((x) => [x.funktion, x.status])).toEqual(ALLE.map((f) => [f, "fertig"]));
    expect(t.anbieter.aufrufe).toHaveLength(3);
    for (const a of t.anbieter.aufrufe) {
      const zahlen = a.paket.fakten.filter((f) => f.feld === "kennzahl.wert");
      expect(zahlen.length, a.paket.funktion).toBeGreaterThan(0);
      for (const f of zahlen) expect([f.alias, f.datum]).toEqual([undefined, undefined]);
      expect(JSON.stringify(a.paket)).not.toMatch(/Vorname|Nachname|Haus Weide|Station Linde/);
    }
  });

  it("kein Ereignis → kein Eintrag", () => {
    const ruhig = betrieb({ dienstarten: [], anfragen: [] });
    expect(leitstandStapel(ruhig, HEUTE, ["F4", "F11"])).toEqual([]);
  });

  it("F12 betrachtet bis zum 3. den Vormonat", () => {
    const [e] = leitstandStapel(betrieb({ anfragen: [{ id: "a1", typ: "tausch", status: "offen", datum: "2026-11-02" }] }), "2026-12-03", ["F12"]);
    expect(e.eingabe.zeitraum).toEqual({ von: "2026-11-01", bis: "2026-11-30" });
  });

  it("Planung darf F4 nicht auslösen; Schalter aus: kein Aufruf", async () => {
    const eintraege = leitstandStapel(betrieb(), HEUTE, ALLE);
    const t = bauen();
    await expect(t.batch.starten({ ...S.leitung, rolle: "planer", person: "pl" }, { schluessel: "leitstand-0002", eintraege })).rejects.toMatchObject({ code: "KI_ROLLE" });
    const aus = bauen(betrieb(), { prozess: () => "aus", laufzeit: () => "an" });
    await expect(aus.batch.starten(sitzung, { schluessel: "leitstand-0003", eintraege })).rejects.toMatchObject({ code: "KI_AUS" });
    expect(t.gateway.ausfuehren).not.toHaveBeenCalled();
    expect(aus.gateway.ausfuehren).not.toHaveBeenCalled();
  });
});
