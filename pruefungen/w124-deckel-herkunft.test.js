/* ==========================================================================
   W124: Dienst-Deckel der Sperrversuche und eine einzelne Herkunft (Analyse, Ist-Stand)

   W123 hat belegt: Weist die Bremse über `gesamt` (oder die Notbremse) ab, ist `wartet` kurz (ab 1 s). Bis W124 endete die
   gezählte Sperre einer Herkunft dann entsprechend früh, `sperrStand` begann bei null, und EINE Herkunft riss den Deckel,
   solange eine Flotte die Gesamtgrenze voll hielt (docs/acc45/DECKEL-HERKUNFT.md). W125 (Variante A): Eine Abweisung ohne
   eigene Sperre der Herkunft zählt in sperrversuchZaehlen mindestens GRENZEN.anmelden.sperre.

   W1  Solange der Deckel hält, kommt ein gültiger Code einer anderen Herkunft auch bei voller Gesamtgrenze durch.
   W2  Eine Flotte hält die Gesamtgrenze (400 je 5 min) gleichmäßig voll, EINE weitere Herkunft rennt ohne Pause an: Sie
       reißt den Deckel nicht mehr (9 ausgewertete Sperrversuche je Sperre), und der gültige Code einer fremden Herkunft
       geht durch.
   W3  Deckel gerissen, Gesamtgrenze frei: Der gültige Code einer sauberen Herkunft kommt über die Bremse durch.
   W4  Bei Abweisung über `gesamt` wird die Herkunft weiter nicht vermerkt (keine eigene Sperre, keine Stufe in der Ablage).
   F5  NAT hinter voller Gesamtgrenze: acht abgewiesene Tippfehler lassen gültige Codes durch, erst der neunte macht hart,
       höchstens für GRENZEN.anmelden.sperre.

   Aufruf: npx vitest run pruefungen/w124-deckel-herkunft.test.js
   ========================================================================== */

import { describe, it, expect, beforeAll, beforeEach, afterAll, afterEach, vi } from "vitest";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";

vi.setConfig({ testTimeout: 300000 });

const WIRT = "127.0.0.1:3000";
let wurzel, S, daten, laden, kontoSchreiben, ablageSchluessel;

beforeAll(async () => {
  wurzel = await mkdtemp(path.join(tmpdir(), "centric-w124-"));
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
  await B.bestandSchreiben(laden(), "w124-raum", { version: 9, mandanten: [
    { id: "m1", name: "Haus", einheiten: [{ id: "e1" }], personen: [{ id: "l", rolle: "leitung", bereich: "ALLE" }] }] },
  { durch: "Pruefung" });
}, 60000);
afterAll(async () => { if (wurzel) await rm(wurzel, { recursive: true, force: true }); });
beforeEach(async () => {
  S.sperrversuchZuruecksetzen();
  const s = (await import("../server/lib/ablage.mjs")).getStore({ name: "centric-takt", consistency: "strong" });
  const { blobs } = await s.list({});
  for (const b of blobs) await s.delete(b.key).catch(() => {});
});
afterEach(() => { vi.useRealTimers(); });

let nr = 0;
const anfrage = (ip, zugangscode) => new Request(`http://${WIRT}/api/anmelden`, { method: "POST",
  headers: { host: WIRT, origin: `http://${WIRT}`, "content-type": "application/json", "x-forwarded-for": ip },
  body: JSON.stringify({ zugangscode }) });
async function anmelden(ip, zugangscode) {
  const a = await daten(anfrage(ip, zugangscode), {});
  return { status: a.status, retryAfter: Number(a.headers.get("retry-after")) || 0 };
}
async function gueltig() {
  const c = `WVZW-${String(++nr).padStart(4, "0")}-GUET`;
  await kontoSchreiben(laden(), ablageSchluessel(c), { name: `Code ${c}`, bestand: "w124-raum", rolle: "mitarbeiter",
    person: null, betrieb: 0, mandantId: "m1", angelegt: "2026-01-01T00:00:00.000Z" });
  return c;
}
const unbekannt = () => `WVUN-${String(++nr).padStart(4, "0")}-NIXX`;
const kennungVon = (ip) => S.kennung(anfrage(ip, "x"), null);

const FENSTER = 300 * 1000;
/* Ein Fensteranfang des Deckels plus 1 s; die Flotte füllt ab hier. */
const T0 = Math.floor(Date.parse("2026-12-04T10:00:00.000Z") / FENSTER) * FENSTER + 1000;

let flottenNr = 0;
/** Die Flotte: je Herkunft ein Fehlversuch, bis die Gesamtgrenze der Bremse abweist. Gibt die Zahl der Herkünfte zurück. */
async function flotteFuellt() {
  let n = 0;
  for (;;) {
    const b = await S.bremse("anmelden", `a:w124-flotte-${++flottenNr}`, null);
    if (!b.frei) { expect(b.dimension).toBe("gesamt"); return n; }
    n++;
  }
}
/** Gleichmäßig über 300 s füllen (400 Fehlversuche im Abstand 0,75 s): Danach fällt laufend der älteste heraus. */
async function flotteGleichmaessig(ab) {
  for (let i = 0; i < 400; i++) {
    vi.setSystemTime(ab + i * 750);
    expect((await S.bremse("anmelden", `a:w124-flotte-${++flottenNr}`, null)).frei).toBe(true);
  }
  return ab + 400 * 750;
}

describe("W1/W3: gültige Codes anderer Herkünfte", () => {
  it("W1: Gesamtgrenze voll, Deckel hält → gültiger Code einer anderen Herkunft kommt durch", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(T0);
    await flotteFuellt();
    expect((await anmelden("10.124.1.1", unbekannt())).status, "Fehlversuch: Gesamtgrenze").toBe(429);
    expect((await anmelden("10.124.1.2", await gueltig())).status).toBe(200);
  });

  it("W3: Deckel gerissen, Gesamtgrenze frei → gültiger Code einer sauberen Herkunft kommt über die Bremse durch", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(T0);
    for (let q = 0; q < 140; q++) for (let i = 0; i < 9; i++) S.sperrversuchZaehlen(`a:w124-q-${q}`, 300);
    expect(S.gueltigeDurchlassen("a:w124-egal")).toBe(false);
    expect((await anmelden("10.124.3.1", await gueltig())).status).toBe(200);
  });
});

describe("W2: eine einzelne Herkunft reißt den Deckel nicht mehr, auch wenn eine Flotte die Gesamtgrenze voll hält", () => {
  it("die Herkunft wertet 9 je Sperre aus, der Deckel hält, der gültige Code einer fremden Herkunft geht durch", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    let t = await flotteGleichmaessig(T0);
    const start = t;
    const angreifer = "10.124.2.1", ka = kennungVon(angreifer);
    const sperre = S.GRENZEN.anmelden.sperre * 1000;
    let runden = 0, ausgewertet = 0, kurz = 0;
    /* Ohne Pause: zehn Versuche je Runde, nach Retry-After (1–2 s) die nächste, über eine Sperrdauer hinaus. */
    for (; t - start < sperre + 100 * 1000; runden++) {
      vi.setSystemTime(t);
      await flotteFuellt();
      let ra = 0;
      for (let i = 0; i < 10; i++) {
        if (S.gueltigeDurchlassen(ka)) ausgewertet++;
        const r = await anmelden(angreifer, unbekannt());
        expect(r.status, "jeder Versuch des Angreifers wird abgewiesen").toBe(429);
        ra = r.retryAfter;
      }
      if (ra <= 2) kurz++;
      expect(S.gueltigeDurchlassen("a:w124-unbeteiligt"), `Deckel hält (Runde ${runden})`).toBe(true);
      t += Math.max(1, ra) * 1000 + 1;
    }
    expect(kurz, "die Wartezeit über `gesamt` bleibt kurz (1–2 s)").toBe(runden);
    expect(runden).toBeGreaterThan(130);
    expect(ausgewertet, "zwei Sperren zu je 9 ausgewerteten Sperrversuchen").toBe(18);
    /* W4: weiterhin keine eigene Sperre der Herkunft in der Ablage. */
    const s = (await import("../server/lib/ablage.mjs")).getStore({ name: "centric-takt", consistency: "strong" });
    expect(await s.get(`sperre:anmelden:${ka}`, { type: "json" })).toBeFalsy();
    vi.setSystemTime(t);
    await flotteFuellt();
    expect((await anmelden("10.124.2.99", await gueltig())).status, "gültiger Code einer fremden Herkunft").toBe(200);
  });
});

describe("F5: NAT hinter voller Gesamtgrenze", () => {
  it("acht abgewiesene Tippfehler: gültige Codes gehen durch; der neunte macht hart, höchstens für die Sperrdauer", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(T0);
    await flotteFuellt();
    const nat = "10.124.5.1";
    for (let i = 0; i < 8; i++) expect((await anmelden(nat, unbekannt())).status).toBe(429);
    expect((await anmelden(nat, await gueltig())).status, "nach acht abgewiesenen: durchlässig").toBe(200);
    expect((await anmelden(nat, unbekannt())).status).toBe(429);
    expect((await anmelden(nat, await gueltig())).status, "neunter: hart").toBe(429);
    vi.setSystemTime(T0 + S.GRENZEN.anmelden.sperre * 1000 + 1);
    expect((await anmelden(nat, await gueltig())).status, "nach der Sperrdauer wieder durchlässig").toBe(200);
  });
});

describe("W126: Doku zum NAT-Fall bei voller Gesamtgrenze", () => {
  it("SICHERHEIT.md, Betriebshandbuch und DECKEL-HERKUNFT.md nennen 9 statt 17, höchstens 300 s", async () => {
    const { readFileSync } = await import("node:fs");
    const lies = (d) => readFileSync(path.resolve(import.meta.dirname, "..", d), "utf8").replace(/\s+/g, " ");
    const satz = "NAT bzw. Firmen-WLAN bei voller Gesamtgrenze: hart nach 9 statt 17 eigenen Tippfehlern, höchstens 300 s. "
      + "Ohne eigene Fehlversuche wird niemand gesperrt.";
    expect(lies("SICHERHEIT.md")).toContain(satz);
    expect(lies("docs/BETRIEBSHANDBUCH.md")).toContain(satz);
    const d = lies("docs/acc45/DECKEL-HERKUNFT.md");
    expect(d).toContain("je Sperre und Herkunft 17 bei freier Gesamtgrenze und 9 bei voller");
    expect(d).not.toContain("wieder her: 17 je Sperre und Herkunft");
  });
});
