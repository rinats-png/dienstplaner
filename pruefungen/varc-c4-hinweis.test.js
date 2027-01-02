/* ==========================================================================
   Variante C, Schritt C4: Gestalt auf der Auswahl nach F22 1b und Hinweislauf für Altfehler
   (docs/acc45/VARIANTE-C-PLAN.md §4 C4, lib/altfehler-hinweis.mjs). Läufer: pruefungen/hilfen/w177-orakel.mjs.

   1. Befunde je Fehlerart, nur frühere Monate, Text ohne Personenbezug.
   2. Hinweislauf: nur Leitung des eigenen Betriebs; Scherben byte-gleich; derselbe Befund nur einmal; Schalter aus:
      nichts gelesen und nichts geschrieben; parallele Änderung bleibt erhalten.
   3. Gestalt: Ein überlanger Altwert außerhalb der Auswahl sperrt unter C nicht (benannte Abweichung 1b), innerhalb der
      Auswahl und mit Schalter aus wie bisher.
   Alle Daten sind synthetisch, feste Uhr 03.12.2026.
   ========================================================================== */

import { describe, it, expect, beforeAll, afterAll, vi } from "vitest";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { ALTFEHLER, FEST, ausgangsbestand, baum, lauf } from "./hilfen/w177-orakel.mjs";

vi.mock("node:crypto", async (orig) => {
  const o = await orig();
  const fest = (n) => {
    const l = globalThis.__w147;
    const b = Buffer.alloc(n);
    for (let i = 0; i < n; i++) b[i] = o.createHash("sha256").update(`c4:${l.zufall}:${i >> 5}`).digest()[i & 31];
    l.zufall += 1;
    return b;
  };
  const randomBytes = (n, cb) => {
    if (!globalThis.__w147) return o.randomBytes(n, cb);
    const b = fest(n);
    if (typeof cb === "function") { queueMicrotask(() => cb(null, b)); return undefined; }
    return b;
  };
  return { ...o, randomBytes, default: { ...o, randomBytes } };
});

vi.setConfig({ testTimeout: 600_000, hookTimeout: 120_000 });

const RAUM = "varc-c4";
const JETZT = new Date(FEST.uhr);
const UMGEBUNG = ["CENTRIC_ABLAGE", "CENTRIC_PFEFFER", "CENTRIC_DATEN", "CENTRIC_TEILSPEICHERUNG", "CENTRIC_TEILPUT_INKREMENTELL"];
const VORHER = Object.fromEntries(UMGEBUNG.map((k) => [k, process.env[k]]));
let wurzel, B, G, H, getStore;

const an = () => { process.env.CENTRIC_TEILSPEICHERUNG = "true"; process.env.CENTRIC_TEILPUT_INKREMENTELL = "true"; };
const aus = () => { delete process.env.CENTRIC_TEILSPEICHERUNG; delete process.env.CENTRIC_TEILPUT_INKREMENTELL; };
const laden = () => getStore({ name: "centric", consistency: "strong" });
const lesen = async () => (await B.bestandLesenStreng(laden(), RAUM)).bestand;
const scherben = async () => Object.fromEntries(Object.entries(await baum(wurzel)).filter(([k]) => /scherbe/i.test(k)));
const hinweise = (m) => m.nachrichten.filter((n) => n.quelle && n.quelle.art === "altfehler");

async function anlegen(bestand) {
  wurzel = await mkdtemp(path.join(tmpdir(), "centric-c4-"));
  process.env.CENTRIC_DATEN = wurzel;
  vi.resetModules();
  ({ getStore } = await import("../server/lib/ablage.mjs"));
  B = await import("../server/lib/bestand.mjs");
  G = await import("../server/lib/gestalt.mjs");
  H = await import("../server/lib/altfehler-hinweis.mjs");
  await B.bestandSchreiben(laden(), RAUM, G.personenAngleichen(G.uebergabenAngleichen(bestand)), { durch: "Pruefung" });
}

beforeAll(() => {
  process.env.CENTRIC_ABLAGE = "dateien";
  process.env.CENTRIC_PFEFFER = "pfeffer-nur-zum-pruefen-0123456789";
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(FEST.uhr);
});
afterAll(async () => {
  vi.useRealTimers();
  if (wurzel) await rm(wurzel, { recursive: true, force: true });
  for (const [k, v] of Object.entries(VORHER)) if (v === undefined) delete process.env[k]; else process.env[k] = v;
});

const alle = () => Object.keys(ALTFEHLER);
const befundeVon = async (m) => { const M = await import("../server/lib/altfehler-hinweis.mjs");
  const { synchron } = await import("../server/lib/nachgeben.mjs"); return synchron(M.altfehlerSchritte(m, FEST.heute)); };

describe("C4: Befunde", () => {
  it.each([
    ["dienstartUnbekannt", "dienstart", "2025-02"], ["pauseUnplausibel", "pause", "2025-03"], ["pauseTyp", "pause", "2025-03"],
    ["wertFalscherTyp", "typ", "2025-05"], ["istOhneEnde", "unvollstaendig", "2025-03"], ["kalendertagUngueltig", "kalendertag", "2025-02"],
    ["istZeitUngueltig", "zeit", "2025-03"], ["personUnbekannt", "person", "2025-02"],
  ])("%s → %s in %s", async (fall, art, monat) => {
    const m = ausgangsbestand({ altfehler: [fall] }).mandanten[0];
    expect((await befundeVon(m)).map((b) => [b.art, b.monat])).toEqual([[art, monat]]);
  });

  it("sauberer Bestand: keine Befunde; überlanger Text zählt, der laufende Monat nicht", async () => {
    const m = ausgangsbestand().mandanten[0];
    expect(await befundeVon(m)).toEqual([]);
    m.abweichungen["zz9|2026-12-24"] = "F";                                    // laufender Monat
    m.erfassung["a1|2025-06-03"] = { start: "06:00", ende: "14:00", grund: "x".repeat(100_001) };
    expect((await befundeVon(m)).map((b) => [b.art, b.monat])).toEqual([["laenge", "2025-06"]]);
  });
});

describe("C4: Hinweislauf", () => {
  it("Schalter aus: nichts wird gelesen oder geschrieben", async () => {
    await anlegen(ausgangsbestand({ altfehler: alle() }));
    const vorher = await baum(wurzel);
    for (const wert of [undefined, "", "1", "TRUE"]) {
      process.env.CENTRIC_TEILSPEICHERUNG = "true";
      if (wert === undefined) delete process.env.CENTRIC_TEILPUT_INKREMENTELL; else process.env.CENTRIC_TEILPUT_INKREMENTELL = wert;
      expect(await H.altfehlerLauf({ list: () => { throw new Error("gelesen"); } }, { jetzt: JETZT })).toEqual({ raeume: 0, gemeldet: 0, fehler: 0 });
    }
    aus();
    process.env.CENTRIC_TEILPUT_INKREMENTELL = "true";                          // ohne Teilspeicherung
    expect((await H.altfehlerLauf(laden(), { jetzt: JETZT })).raeume).toBe(0);
    expect(await baum(wurzel)).toEqual(vorher);
  });

  it("meldet der Leitung des eigenen Betriebs, ändert keine Scherbe, meldet denselben Stand nur einmal", async () => {
    await anlegen(ausgangsbestand({ altfehler: alle() }));
    an();
    const vorher = await lesen(), dateien = await scherben();
    expect(Object.keys(dateien).length).toBeGreaterThan(20);
    expect(await H.altfehlerLauf(laden(), { jetzt: JETZT })).toEqual({ raeume: 1, gemeldet: 1, fehler: 0 });
    const nachher = await lesen();
    expect(await scherben()).toEqual(dateien);                                  // Plan, Ist, Stempel byte-gleich
    const [m1, m2] = nachher.mandanten;
    const h = hinweise(m1);
    expect(h.map((n) => [n.personId, n.art, n.dringend])).toEqual([["l1", "datenHinweis", false]]);   // nicht Planung, nicht Beschäftigte
    expect(h[0].text).toContain("02/2025");
    expect(h[0].text).not.toMatch(/\b(m0|a1|b1|zz9)\b|Na1|Nb1/);
    expect(m2).toEqual(vorher.mandanten[1]);                                    // anderer Betrieb unberührt
    const { nachrichten: n1, einstellungen: e1, ...rest1 } = m1;
    const { nachrichten: n0, einstellungen: e0, ...rest0 } = vorher.mandanten[0];
    expect(rest1).toEqual(rest0);
    const { altfehlerHinweis, ...e1rest } = e1;
    expect(e1rest).toEqual(e0);
    expect(altfehlerHinweis.fuer).toMatch(/^[0-9a-f]{16}$/);
    expect(n1.length).toBe(n0.length + 1);
    const danach = await baum(wurzel);
    expect((await H.altfehlerLauf(laden(), { jetzt: JETZT })).gemeldet).toBe(0);
    expect(await baum(wurzel)).toEqual(danach);
  });

  it("Mandantentrennung: Fehler im zweiten Betrieb gehen nur an dessen Leitung", async () => {
    await anlegen(ausgangsbestand({ zusatz: (b) => { b.mandanten[1].abweichungen["c1|2025-02-04"] = "X"; } }));
    an();
    expect((await H.altfehlerLauf(laden(), { jetzt: JETZT })).gemeldet).toBe(1);
    const [m1, m2] = (await lesen()).mandanten;
    expect(hinweise(m1)).toEqual([]);
    expect(hinweise(m2).map((n) => n.personId)).toEqual(["l2"]);
    expect(m1.einstellungen.altfehlerHinweis).toBeUndefined();
  });

  it("neuer Befundstand ersetzt den alten Hinweis", async () => {
    await anlegen(ausgangsbestand({ altfehler: ["dienstartUnbekannt"] }));
    an();
    await H.altfehlerLauf(laden(), { jetzt: JETZT });
    const b = await lesen();
    b.mandanten[0].abweichungen["b1|2025-05-04"] = 7;
    await B.bestandSchreiben(laden(), RAUM, b, { durch: "Pruefung" });
    expect((await H.altfehlerLauf(laden(), { jetzt: JETZT })).gemeldet).toBe(1);
    const h = hinweise((await lesen()).mandanten[0]);
    expect(h.length).toBe(1);
    expect(h[0].text).toContain("2 Fehler");
  });

  it("neben einer gleichzeitigen Änderung: beides gespeichert", async () => {
    await anlegen(ausgangsbestand({ altfehler: ["dienstartUnbekannt"] }));
    an();
    const aendern = B.unterRaumsperre(RAUM, async () => {
      const mit = await B.bestandLesenStreng(laden(), RAUM);
      mit.bestand.mandanten[0].abweichungen["a1|2026-12-15"] = "F";
      await B.bestandSchreiben(laden(), RAUM, mit.bestand, { erwarteterStand: mit.stand, durch: "Pruefung" });
    });
    const [, r] = await Promise.all([aendern, H.altfehlerLauf(laden(), { jetzt: JETZT })]);
    expect(r).toEqual({ raeume: 1, gemeldet: 1, fehler: 0 });
    const m1 = (await lesen()).mandanten[0];
    expect(m1.abweichungen["a1|2026-12-15"]).toBe("F");
    expect(hinweise(m1).length).toBe(1);
  });
});

describe("C4: Gestalt auf der Auswahl (benannte Abweichung 1b)", () => {
  const STUFE1 = { umgebung: { CENTRIC_TEILSPEICHERUNG: "true", CENTRIC_TEILPUT_INKREMENTELL: undefined } };
  const C = { umgebung: { CENTRIC_TEILSPEICHERUNG: "true", CENTRIC_TEILPUT_INKREMENTELL: "true" } };
  const lang = (tag) => ausgangsbestand({ zusatz: (b) => {
    b.mandanten[0].erfassung[`a1|${tag}`] = { start: "06:00", ende: "14:00", bestaetigt: false, grund: "x".repeat(100_001) }; } });
  const aendern = async (laeufer, bestand) => {
    vi.useRealTimers();
    try {
      const e = await lauf(vi, laeufer, bestand, (api) => api.aendern("teil", "LT", [{ feld: "abweichungen", k: "a1|2026-12-15", neu: "F" }]));
      return { status: e.antworten.at(-1).status, zelle: e.gespeichert.mandanten[0].abweichungen["a1|2026-12-15"] };
    } finally { vi.useFakeTimers({ toFake: ["Date"] }); vi.setSystemTime(FEST.uhr); }
  };

  it("Altwert in einem Monat außerhalb der Auswahl: Stufe 1 sperrt (422), C nimmt an", async () => {
    expect(await aendern(STUFE1, lang("2025-03-03"))).toEqual({ status: 422, zelle: undefined });
    expect(await aendern(C, lang("2025-03-03"))).toEqual({ status: 200, zelle: "F" });
  });

  it("Altwert in einem Monat der Auswahl sperrt auf beiden Wegen", async () => {
    for (const l of [STUFE1, C]) expect(await aendern(l, lang("2026-11-03"))).toEqual({ status: 422, zelle: undefined });
  });
});
