/* ==========================================================================
   W120: Raten von Zugangscodes im ungünstigsten Fall (berichtigt in W123)

   Die gewichtete Lastbremse `anmelden-code` greift erst nach einem GÜLTIGEN Code und bremst kein Raten. Geraten wird
   gegen die Bremse `anmelden` (je Herkunft, genau gezählt seit W118), die Sperrversuche (SPERRVERSUCHE) und die
   Gesamtgrenze.

   W123 (Opus): Die Zahlen werden aus dem VERHALTEN gezählt, nicht nur aus den Konstanten. „Ausgewertet“ heißt: Ein
   gültiger Code an dieser Stelle wäre angenommen worden. Ein gültiger Code zählt nicht mit (er nimmt nichts weg und
   fügt nichts hinzu); deshalb prüft ihn der Test unmittelbar vor jedem geratenen Code als Sonde. Je Sperre sind es 17,
   nicht 16: Der auslösende Versuch ist schon Sperrversuch Nr. 1, hart wird es erst mit Nr. 9 — und dessen Code ist da
   schon ausgewertet. Der W123-Vorbehalt (Grenze je Herkunft nur bei freier Dienstgrenze) ist seit W125 behoben.

   Fester Zeitpunkt: nur `Date` wird ersetzt (die gleichlange Antwortzeit für unbekannte Codes läuft echt).
   Aufruf: npx vitest run pruefungen/w120-code-raten.test.js
   ========================================================================== */

import { describe, it, expect, beforeAll, beforeEach, afterAll, afterEach, vi } from "vitest";
import { readFileSync } from "node:fs";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

/* Jeder Aufruf der Lastbremse aus dem Anmeldeweg wird mitgeschrieben (Art), das Verhalten bleibt das echte. */
const { lastAufrufe } = vi.hoisted(() => ({ lastAufrufe: [] }));
vi.mock("../server/lib/schutz.mjs", async (original) => {
  const echt = await original();
  return { ...echt, lastbremse: (art, ...rest) => { lastAufrufe.push(art); return echt.lastbremse(art, ...rest); } };
});

vi.setConfig({ testTimeout: 120000 });

const WURZEL = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const lies = (d) => readFileSync(path.join(WURZEL, d), "utf8").replace(/\r\n/g, "\n");
const WIRT = "127.0.0.1:3000";
let wurzel, S, daten, laden, kontoSchreiben, ablageSchluessel;

beforeAll(async () => {
  wurzel = await mkdtemp(path.join(tmpdir(), "centric-w120-"));
  process.env.CENTRIC_DATEN = wurzel;
  process.env.CENTRIC_ABLAGE = "dateien";
  process.env.CENTRIC_PFEFFER = "pfeffer-nur-zum-pruefen-0123456789";
  delete process.env.REDIS_REST_URL;
  delete process.env.REDIS_REST_TOKEN;
  S = await import("../server/lib/schutz.mjs");
  const { getStore } = await import("../server/lib/ablage.mjs");
  laden = () => getStore({ name: "centric", consistency: "strong" });
  daten = (await import("../server/funktionen/daten.mjs")).default;
  ({ kontoSchreiben } = await import("../server/lib/konten.mjs"));
  ({ ablageSchluessel } = await import("../server/lib/codes.mjs"));
  const B = await import("../server/lib/bestand.mjs");
  await B.bestandSchreiben(laden(), "w120-raum", { version: 9, mandanten: [
    { id: "m1", name: "Haus", einheiten: [{ id: "e1" }], personen: [{ id: "l", rolle: "leitung", bereich: "ALLE" }] }] },
  { durch: "Pruefung" });
}, 60000);
afterAll(async () => { if (wurzel) await rm(wurzel, { recursive: true, force: true }); });
beforeEach(async () => {
  S.sperrversuchZuruecksetzen();
  const s = (await import("../server/lib/ablage.mjs")).getStore({ name: "centric-takt", consistency: "strong" });
  const { blobs } = await s.list({});
  for (const b of blobs) await s.delete(b.key).catch(() => {});
  lastAufrufe.length = 0;
});
afterEach(() => { vi.useRealTimers(); });

let nr = 0;
async function anmelden(ip, zugangscode) {
  const a = await daten(new Request(`http://${WIRT}/api/anmelden`, { method: "POST",
    headers: { host: WIRT, origin: `http://${WIRT}`, "content-type": "application/json", "x-forwarded-for": ip },
    body: JSON.stringify({ zugangscode }) }), {});
  return { status: a.status, retryAfter: Number(a.headers.get("retry-after")) || 0 };
}
/** Ein frischer gültiger Code je Sonde: Die Lastgrenze je Code (20 je 5 min) soll die Zählung nicht stören. */
async function gueltig() {
  const c = `WZWA-${String(++nr).padStart(4, "0")}-GUET`;
  await kontoSchreiben(laden(), ablageSchluessel(c), { name: `Code ${c}`, bestand: "w120-raum", rolle: "mitarbeiter",
    person: null, betrieb: 0, mandantId: "m1", angelegt: "2026-01-01T00:00:00.000Z" });
  return c;
}
const unbekannt = () => `WZUN-${String(++nr).padStart(4, "0")}-NIXX`;

/** Vor jedem geratenen Code eine Sonde: Wäre ein gültiger Code hier angenommen worden, ist der Rateversuch ausgewertet. */
async function rateBisHart(ip) {
  let ausgewertet = 0, letzte = null;
  for (let i = 0; i < 40; i++) {
    const sonde = await anmelden(ip, await gueltig());
    if (sonde.status !== 200) return { ausgewertet, letzte, sonde };
    letzte = await anmelden(ip, unbekannt());
    expect([401, 429], `Rateversuch ${i + 1}`).toContain(letzte.status);
    ausgewertet++;
  }
  throw new Error("nach 40 Rateversuchen noch nicht hart gesperrt");
}

const T0 = Date.parse("2026-12-04T10:00:00.000Z");
const setze = (ms) => vi.setSystemTime(ms);

describe("Je Herkunft, gezählt am Anmeldeweg (feste Uhr)", () => {
  it("17 ausgewertete Rateversuche je Sperre: 8 frei, dann 9 Sperrversuche (der auslösende ist Nr. 1, Nr. 9 macht hart)", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    setze(T0);
    const r = await rateBisHart("10.120.0.1");
    expect(r.ausgewertet).toBe(17);
    expect(r.sonde.status, "danach gilt auch der gültige Code nicht mehr").toBe(429);
    expect(S.GRENZEN.anmelden.versuche + S.SPERRVERSUCHE.herkunft.versuche + 1, "dieselbe Zahl aus den Konstanten").toBe(17);
  });

  it("68 in der ersten Stunde (Sperren ab 0, 300, 900, 2100 s), danach 8,5 je Stunde", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    const ip = "10.120.0.2";
    let t = T0, summe = 0;
    const starts = [];
    while (t < T0 + 3600 * 1000) {
      setze(t);
      starts.push(Math.round((t - T0) / 1000));
      const r = await rateBisHart(ip);
      expect(r.ausgewertet, `Sperre ab ${starts.at(-1)} s`).toBe(17);
      summe += r.ausgewertet;
      /* Der Rater wartet genau bis nach dem Ende der Sperre (Retry-After + 1 s) und beginnt von vorn. */
      expect(r.sonde.retryAfter).toBeGreaterThan(0);
      t += (r.sonde.retryAfter + 1) * 1000;
    }
    expect(summe).toBe(68);
    expect(starts).toEqual([0, 301, 902, 2103]);
    /* Danach je Sperre höchstens GRENZEN.anmelden.max Sekunden: 17 je zwei Stunden. */
    expect(17 / (S.GRENZEN.anmelden.max / 3600)).toBe(8.5);
  });
});

describe("Im ganzen Dienst (feste Uhr, je festem Fenster)", () => {
  it("400 Fehlversuche über die Bremse und 1201 ausgewertete Sperrversuche je 5 min, zusammen höchstens 19 212 je Stunde", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    const fenster = S.SPERRVERSUCHE.gesamt.fenster;
    expect(S.WEITERE.anmelden.gesamt.fenster).toBe(fenster);
    setze(Math.floor(T0 / (fenster * 1000)) * fenster * 1000 + 1000);
    /* Fehlversuche aus vielen Herkünften, bis die Gesamtgrenze der Bremse abweist. */
    let fehl = 0;
    for (let i = 0; i < 450; i++) {
      const b = await S.bremse("anmelden", `a:w120-fehl-${i}`, null);
      if (!b.frei) { expect(b.dimension).toBe("gesamt"); break; }
      fehl++;
    }
    expect(fehl).toBe(400);
    /* Sperrversuche aus vielen Herkünften: ausgewertet ist einer, solange die Durchlässigkeit für seine Herkunft gilt. */
    let sperr = 0;
    for (let q = 0; q < 200 && S.gueltigeDurchlassen("a:w120-frisch"); q++)
      for (let i = 0; i < 12; i++) {
        const k = `a:w120-sperr-${q}`;
        if (!S.gueltigeDurchlassen(k)) break;
        sperr++;
        S.sperrversuchZaehlen(k, 300);
      }
    expect(sperr).toBe(1201);
    expect((3600 / fenster) * (fehl + sperr)).toBe(19212);
  });
});

describe("W125: Abweisung ohne eigene Sperre (gesamt, ziel, Notbremse) zählt mindestens GRENZEN.anmelden.sperre", () => {
  it("die Zählung je Herkunft beginnt nicht nach 1 s neu, sondern frühestens nach der Sperrdauer", () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    setze(T0 + 1000);
    const k = "a:w120-kurz";
    for (let i = 0; i < 9; i++) S.sperrversuchZaehlen(k, 1, { ohneEigeneSperre: true });
    expect(S.gueltigeDurchlassen(k), "Nr. 9 macht hart").toBe(false);
    setze(T0 + 2001);
    expect(S.gueltigeDurchlassen(k), "nach 1 s weiter hart").toBe(false);
    setze(T0 + 1000 + S.GRENZEN.anmelden.sperre * 1000 + 1);
    expect(S.gueltigeDurchlassen(k), "nach der Sperrdauer wieder durchlässig").toBe(true);
  });

  it("eine einzelne Herkunft reißt den Dienst-Deckel nicht: 9 je Sperre, über zwei Fenster", () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    const fenster = S.SPERRVERSUCHE.gesamt.fenster * 1000;
    let t = Math.floor(T0 / fenster) * fenster + 1000;
    const k = "a:w120-allein";
    let ausgewertet = 0;
    for (let runde = 0; runde < 600; runde++) {
      setze(t);
      for (let i = 0; i < 10; i++) { if (S.gueltigeDurchlassen(k)) ausgewertet++; S.sperrversuchZaehlen(k, 1, { ohneEigeneSperre: true }); }
      expect(S.gueltigeDurchlassen("a:w120-unbeteiligt"), `Runde ${runde}`).toBe(true);
      t += 1001;
    }
    expect(ausgewertet, "zwei Sperren in 600 s (die dritte begänne erst danach)").toBe(18);
  });

  it("eine Abweisung über die eigene Sperre endet weiter mit deren Restlaufzeit (nicht strenger)", () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    setze(T0);
    for (let i = 0; i < 9; i++) S.sperrversuchZaehlen("a:w120-rest", 120);
    expect(S.gueltigeDurchlassen("a:w120-rest")).toBe(false);
    setze(T0 + 121 * 1000);
    expect(S.gueltigeDurchlassen("a:w120-rest")).toBe(true);
  });
});

describe("Reihenfolge: Ein ungültiger Code erreicht lastbremse(\"anmelden-code\") nicht", () => {
  it("unbekannte Codes (frei und während der Sperre) rufen die Lastbremse je Code nie auf; ein gültiger schon", async () => {
    const ip = "10.120.0.9";
    const st = [];
    for (let i = 0; i < 10; i++) st.push((await anmelden(ip, unbekannt())).status);
    expect(st).toEqual([...Array(8).fill(401), 429, 429]);
    expect(lastAufrufe).not.toContain("anmelden-code");
    expect((await anmelden(ip, await gueltig())).status).toBe(200);
    expect(lastAufrufe).toContain("anmelden-code");
    expect(S.GRENZEN["anmelden-code"]).toMatchObject({ versuche: 20, fenster: 300 });
  });
});

describe("SICHERHEIT.md und Betriebshandbuch nennen dieselben Zahlen", () => {
  it("Abschnitt „Raten von Zugangscodes im ungünstigsten Fall“", () => {
    const d = lies("SICHERHEIT.md");
    const i = d.indexOf("Raten von Zugangscodes im ungünstigsten Fall");
    expect(i, "Abschnitt fehlt").toBeGreaterThan(0);
    const abschnitt = d.slice(i, i + 3500).replace(/\s+/g, " ");
    for (const satz of ["höchstens 17 Rateversuche je Sperre", "höchstens 68 in der ersten Stunde", "danach 8,5 je Stunde",
      "400 Fehlversuche je 5 min", "1201 Sperrversuche je festem Fenster", "höchstens 19 212 Rateversuche je Stunde",
      "frühestens nach `GRENZEN.anmelden.sperre`", "`anmelden-code` (20 je 5 min)"])
      expect(abschnitt, satz).toContain(satz);
    for (const alt of ["höchstens 16 Rateversuche", "höchstens 64 in der ersten", "19 200 Rateversuche",
      "Verlässlich ist dann nur der Dienst-Deckel", "solange die Dienstgrenze nicht voll ist"])
      expect(abschnitt, alt).not.toContain(alt);
  });

  it("Betriebshandbuch: 17 je Sperre, 19 212 je Stunde, Mindestdauer bei globaler Abweisung (W125)", () => {
    const h = lies("docs/BETRIEBSHANDBUCH.md").replace(/\s+/g, " ");
    for (const satz of ["höchstens 17 Rateversuche je Sperre", "17 je Sperre und Herkunft, höchstens 19 212 je Stunde",
      "frühestens nach `GRENZEN.anmelden.sperre`"])
      expect(h, satz).toContain(satz);
    for (const alt of ["höchstens 16 Rateversuche", "19 200 je Stunde", "eine einzelne kann das also nicht auslösen",
      "auch eine einzelne Herkunft kann den Deckel füllen", "solange die Dienstgrenze nicht voll ist"])
      expect(h, alt).not.toContain(alt);
  });

  it("Kommentar in schutz.mjs: keine Behauptung mehr, eine einzelne Quelle könne den Deckel nicht reißen", () => {
    const q = lies("server/lib/schutz.mjs").replace(/\s+/g, " ");
    expect(q).not.toContain("Eine einzelne Quelle kann den Deckel nicht reißen, erst viele verschiedene");
    expect(q).not.toContain("höchstens 16 Rateversuche je Sperre");
    expect(q).not.toContain("Dann kann auch eine einzelne Quelle den Deckel reißen");
    expect(q).toContain("frühestens nach GRENZEN.anmelden.sperre");
  });

  it("Erwartete Treffer im Jahr je gültigem Code: 19 212 · 8760 / 26^12 ≈ 1,8 · 10^-9", () => {
    const treffer = (19212 * 8760) / 26 ** 12;
    expect(treffer).toBeGreaterThan(1.7e-9);
    expect(treffer).toBeLessThan(1.8e-9);
    expect(lies("SICHERHEIT.md").replace(/\s+/g, " ")).toContain("etwa 1,8 · 10⁻⁹ je gültigem Code (19 212 · 8760 / 26¹²)");
  });
});
