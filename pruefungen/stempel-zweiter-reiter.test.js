/* ==========================================================================
   ZWEI REITER, EIN GERÄT — Stempel des anderen Reiters (WP-07)

   Beide Reiter teilen den Stempelpuffer. Bestätigt der eine einen Stempel,
   bekommt der andere keine Quittung; ohne Nachladen zeigt seine Stempeluhr
   den alten Bestand und bietet „Einstempeln“ noch einmal an.

   Nachgestellt mit zwei getrennt geladenen Speicherschichten über demselben
   localStorage und den echten Aktionen (stempelQuittung, stempelFremd).

   Aufruf: npx vitest run pruefungen/stempel-zweiter-reiter.test.js
   ========================================================================== */
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";

const DATUM = "2026-12-12";
const speicher = () => { const m = new Map(); return { get length() { return m.size; }, key: (i) => [...m.keys()][i] ?? null,
  getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), removeItem: (k) => m.delete(k), clear: () => m.clear() }; };
const antwort = (status, d) => new Response(JSON.stringify(d), { status, headers: { "content-type": "application/json" } });
/* Warten, bis nichts mehr nachkommt: 20 Runden der Ereignisschleife in Folge ohne neuen Netzaufruf. Eine feste
   Wartezeit in ms reichte unter Last nicht. Alles Nachfolgende läuft im selben Prozess (Attrappen-Netz). */
let aufrufe = 0;
const ruhe = async () => {
  for (let still = 0, vorher = aufrufe; still < 20; vorher = aufrufe) {
    await new Promise((ok) => setTimeout(ok, 1));
    still = aufrufe === vorher ? still + 1 : 0;
  }
};

/** Ein Server mit genau dem, was beide Reiter sehen: die gespeicherten Stempel und das Netz. */
function server() {
  const lage = { netz: true, einstempeln: {}, gelesen: 0, gesendet: [] };
  vi.stubGlobal("localStorage", speicher());
  vi.stubGlobal("sessionStorage", speicher());
  vi.stubGlobal("fetch", vi.fn(async (url, opt = {}) => {
    aufrufe += 1;
    if (!lage.netz) throw new TypeError("Failed to fetch");
    if (url === "/api/anmelden") return antwort(200, { token: "t-nur-zum-pruefen", name: "B", rolle: "mitarbeiter" });
    if (url === "/api/bestand") {
      lage.gelesen += 1;
      return antwort(200, { bestand: { einstempeln: structuredClone(lage.einstempeln) }, etag: "e", rolle: "mitarbeiter", person: "a1", inhaber: "i1" });
    }
    if (url === "/api/stempeln") {
      const b = JSON.parse(opt.body);
      lage.gesendet.push(b);
      const k = `a1|${DATUM}`, zeit = b.art === "start" ? "06:00" : "14:00";
      lage.einstempeln[k] = { ...(lage.einstempeln[k] || {}), [b.art]: zeit };
      return antwort(200, { ok: true, art: b.art, datum: DATUM, zeit, markierungen: [], eintrag: lage.einstempeln[k] });
    }
    return antwort(200, {});
  }));
  return lage;
}

/**
 * Ein Reiter: eigene Speicherschicht, eigener geladener Bestand (`m`), eigene Vordergrund-Ereignisse und die
 * Verdrahtung wie in App.jsx.
 */
async function reiter() {
  vi.resetModules();
  const fenster = new EventTarget();
  const seite = Object.assign(new EventTarget(), { visibilityState: "visible" });
  vi.stubGlobal("window", fenster);
  vi.stubGlobal("document", seite);
  const SP = await import("../src/speicher.js");
  const { stempelVorgang } = await import("../src/stempelvorgang.js");
  const { aktionenZeiterfassung } = await import("../src/app/aktionen/zeiterfassung.js");
  const ref = { current: null };
  const uebernehmen = (bestand) => { ref.current = { session: { mandantId: "m1", personId: "a1" },
    mandanten: [{ id: "m1", dienstarten: [], personen: [{ id: "a1" }], einstempeln: bestand.einstempeln }] }; };
  const laden = async () => uebernehmen((await SP.lies()).bestand);
  const akt = aktionenZeiterfassung({ melde: () => {}, ref, sitz: {}, serverstandNachladen: laden, stempelUebernehmen: laden });
  await SP.anmelden("code-nur-zum-pruefen", false);
  await laden();
  const abbauen = SP.stempelSyncEinrichten(akt.stempelQuittung, akt.stempelFremd);
  await ruhe();
  return { SP, akt, abbauen,
    vorgang: () => { const m = ref.current.mandanten[0]; return stempelVorgang(m, m.personen[0], DATUM, new Date(`${DATUM}T07:00:00+01:00`)); },
    /* Der Reiter kommt in den Vordergrund — nur seine Lauscher hören das. */
    vordergrund: async () => { fenster.dispatchEvent(new Event("focus")); await ruhe(); } };
}

const offene = [];
const oeffnen = async () => { const r = await reiter(); offene.push(r); return r; };
/* Feste Uhr (nur Date): Puffer und Vorgang rechnen mit demselben Tag wie DATUM, unabhängig vom Kalendertag des Laufs. */
beforeEach(() => { vi.useFakeTimers({ toFake: ["Date"] }); vi.setSystemTime(new Date(`${DATUM}T06:00:00+01:00`)); });
afterEach(() => { offene.splice(0).forEach((r) => r.abbauen()); vi.unstubAllGlobals(); vi.useRealTimers(); });

describe("Der zweite Reiter bestätigt oder sieht den Stempel nicht selbst", () => {
  it("online in Reiter A gestempelt: Reiter B bietet im Vordergrund „Ausstempeln“, nicht noch einmal „Einstempeln“", async () => {
    const lage = server();
    const a = await oeffnen(), b = await oeffnen();
    await a.akt.stempeln("a1", DATUM, "start", null);
    expect(b.vorgang().offen).toBe(false);                  // B weiß noch nichts
    await b.vordergrund();
    expect(b.vorgang().offen).toBe(true);
    expect(lage.gesendet).toHaveLength(1);
  });

  it("gepufferter Stempel, von Reiter A bestätigt: Reiter B fällt nicht auf „Einstempeln“ zurück", async () => {
    const lage = server();
    const a = await oeffnen(), b = await oeffnen();
    lage.netz = false;
    await a.akt.stempeln("a1", DATUM, "start", null);
    await b.vordergrund();
    expect(b.vorgang().offen).toBe(true);                   // vorläufig aus dem gemeinsamen Puffer
    lage.netz = true;
    await a.vordergrund();
    expect(lage.gesendet).toHaveLength(1);
    await b.vordergrund();
    expect(b.vorgang().offen).toBe(true);
    expect(b.vorgang().st.vorlaeufig).toBeUndefined();      // jetzt aus dem nachgeladenen Bestand
  });

  it("Ausstempeln in Reiter A kommt in Reiter B an", async () => {
    server();
    const a = await oeffnen();
    await a.akt.stempeln("a1", DATUM, "start", null);
    const b = await oeffnen();
    await a.akt.stempeln("a1", DATUM, "ende", null);
    await b.vordergrund();
    expect(b.vorgang().offen).toBe(false);
    expect(b.vorgang().st.ende).toBe("14:00");
  });

  it("ist der Stempel schon im Bestand, wird nicht nachgeladen — auch nicht bei wiederholtem Vordergrund", async () => {
    const lage = server();
    const a = await oeffnen(), b = await oeffnen();
    await a.akt.stempeln("a1", DATUM, "start", null);
    await b.vordergrund();
    const gelesen = lage.gelesen;
    await b.vordergrund();
    await a.vordergrund();
    expect(lage.gelesen).toBe(gelesen);
  });
});
