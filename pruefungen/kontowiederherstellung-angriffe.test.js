/* ==========================================================================
   WR-3: ANGRIFFSPRÜFUNGEN ZUM VERLUSTWEG (unabhängige Sicherheitsprüfung W6)

   S1  Ratebudget für den Code aus der App: `verlust-freigeben` prüfte den TOTP
       einer Leitung mit einem EIGENEN Zähler je Code (`vf:`), getrennt vom
       Zähler der Anmeldung (`r:`). Wer den Zugangscode einer Leitung kennt
       (nicht ihr Gerät), bekam so das doppelte Ratebudget je Code — und die
       Freigabe ist ein Orakel (falsch 401, richtig 403 „nein"). Erwartet: ein
       gemeinsamer Zähler je Faktor, gleich über welchen Weg geraten wird.

   S2  Rennen Anmeldung mit altem TOTP gegen Einlösen: Die Anmeldung prüft den
       (alten) Code, dann zieht sie den laufenden Fall zurück. Wurde der Fall
       dazwischen eingelöst (Faktor ersetzt, Sitzungen beendet), fand der
       Rückzug nichts mehr — und die Anmeldung legte trotzdem eine Sitzung mit
       dem eben ersetzten Faktor an. Erwartet: keine Sitzung.
   ========================================================================== */

import { describe, it, expect, beforeAll, afterAll, vi } from "vitest";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { hotp, base32Dekodieren, schrittZu } from "../server/lib/zweifaktor.mjs";
import { abloesebuchWirksam } from "./hilfen/abloesebuch-wirksam.mjs";

const LIMIT = 120000;
const WIRT = "127.0.0.1:3000";
const T0 = Date.UTC(2026, 10, 12, 9, 0, 15);
const RAUM = "w6-angriff";
const PFEFFER = "pfeffer-w6-angriff-0123456789abcdef";

let wurzel, laden, daten, SCHUTZ, ZF, KW, BZ;
let nr = 0;
let jetzt = T0;
const uhr = (ms) => { jetzt = ms; vi.setSystemTime(ms); };
const weiter = (s = 30) => uhr(jetzt + s * 1000);
const totp = (b32, d = 0) => hotp(base32Dekodieren(b32), schrittZu(jetzt) + d);
/** Ein sechsstelliger Code, der im jetzigen Fenster (±1) sicher NICHT passt. */
const falsch = (b32) => {
  const gut = new Set([-1, 0, 1].map((d) => totp(b32, d)));
  for (let i = 0; ; i++) { const c = String(i).padStart(6, "0"); if (!gut.has(c)) return c; }
};

const anmelden = async (rumpf) => {
  nr += 1;
  const a = await daten(new Request(`http://${WIRT}/api/anmelden`, { method: "POST",
    headers: { host: WIRT, origin: `http://${WIRT}`, "content-type": "application/json",
      /* Jede Anfrage aus einer neuen Herkunft: geprüft wird nur der Zähler je Code. */
      "x-forwarded-for": `10.71.${Math.floor(nr / 250) % 250}.${nr % 250}` },
    body: JSON.stringify(rumpf) }), {});
  const roh = await a.text();
  let d = {}; try { d = JSON.parse(roh); } catch { /* leer */ }
  return { status: a.status, roh, ...d };
};

const person = (id, rolle) => ({ id, vorname: "V", nachname: `N${id}`, rolle, bereich: "ALLE", status: "aktiv",
  geburtstag: "1980-01-01", personalnummer: `PN-${id}` });
const mandant = (id, personen) => ({ id, name: `Haus ${id}`, status: "aktiv",
  einheiten: [{ id: "e1", name: "WB 1", versatzTage: 0 }],
  dienstarten: [{ id: "F", name: "Früh", start: "06:00", ende: "14:00", pause: 30 }], qualifikationen: [],
  einstellungen: { ruhezeit: 11, maxFolge: 6 }, personen,
  abweichungen: {}, abwesenheiten: [], erfassung: {}, einstempeln: {}, anfragen: [], nachrichten: [], bestaetigungen: [] });

const Z = { L1: "W6AN-LEIT-0001", L2: "W6AN-LEIT-0002" };
const F = {};

beforeAll(async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  uhr(T0);
  wurzel = await mkdtemp(path.join(tmpdir(), "centric-w6-"));
  process.env.CENTRIC_DATEN = wurzel;
  process.env.CENTRIC_ABLAGE = "dateien";
  process.env.CENTRIC_PFEFFER = PFEFFER;
  delete process.env.CENTRIC_ROLLEN_ZWEIFAKTOR_PFLICHT;
  delete process.env.CENTRIC_BETREIBER_ZWEIFAKTOR_PFLICHT;
  process.env.CENTRIC_KONTOWIEDERHERSTELLUNG = "1";
  const { getStore } = await import("../server/lib/ablage.mjs");
  laden = () => getStore({ name: "centric", consistency: "strong" });
  SCHUTZ = await import("../server/lib/schutz.mjs");
  /* Alle Bremsen weit — außer GRENZEN.zweifaktor, um die es in S1 geht (echte Werte). */
  for (const art of Object.keys(SCHUTZ.GRENZEN)) if (art !== "zweifaktor")
    SCHUTZ.GRENZEN[art] = { ...SCHUTZ.GRENZEN[art], versuche: 100000 };
  SCHUTZ.WEITERE.anmelden = { ziel: { versuche: 100000, fenster: 300 }, gesamt: { versuche: 100000, fenster: 300 } };
  SCHUTZ.NOTGRENZEN.anmelden = { versuche: 100000, fenster: 300, gesamt: 100000 };
  daten = (await import("../server/funktionen/daten.mjs")).default;
  const B = await import("../server/lib/bestand.mjs");
  const K = await import("../server/lib/konten.mjs");
  const CODES = await import("../server/lib/codes.mjs");
  ZF = await import("../server/lib/zweifaktor.mjs");
  KW = await import("../server/lib/kontowiederherstellung.mjs");
  BZ = await import("../server/lib/betreiber-zweifaktor.mjs");

  await B.bestandSchreiben(laden(), RAUM, { version: 9, mandanten: [
    mandant("m1", [person("l1", "leitung"), person("l2", "leitung"), person("tx", "leitung")]) ] }, { durch: "W6" });
  for (const [name, code] of Object.entries(Z)) {
    await K.kontoSchreiben(laden(), CODES.ablageSchluessel(code), { name: "Probe", bestand: RAUM, rolle: "leitung",
      person: name.toLowerCase(), betrieb: 0, mandantId: "m1", angelegt: "2026-01-01T00:00:00.000Z" });
    const b = await anmelden({ zugangscode: code, zweifaktorAktion: "beginnen" });
    expect(b.status, b.roh).toBe(200);
    const f = await anmelden({ zugangscode: code, zweifaktorAktion: "bestaetigen", zweifaktor: totp(b.geheimnis) });
    expect(f.status, f.roh).toBe(200);
    F[name] = b.geheimnis;
  }
}, 300000);

afterAll(async () => {
  vi.useRealTimers();
  await rm(wurzel, { recursive: true, force: true });
});

const FALL_UNBEKANNT = "F-AAAAAAAAAAAAAAAA";
const freigabeVersuch = (name, code) => anmelden({ zugangscode: Z[name], zweifaktorAktion: "verlust-freigeben",
  zweifaktor: code, fall: FALL_UNBEKANNT, verfahren: "persoenlich", personalnummer: "PN-tx" });

/* Z10 (W27): Der Verlustweg öffnet nur mit wirksamem Ablösebuch (CENTRIC_ABLOESEBUCH=true, gebunden, prüfbar) —
   hier wie im Betrieb hergestellt (hilfen/abloesebuch-wirksam.mjs). */
let abloesebuchProbe;
beforeAll(async () => { abloesebuchProbe = await abloesebuchWirksam({ laden, wurzel }); });
afterAll(async () => { if (abloesebuchProbe) await abloesebuchProbe.aufraeumen(); });

describe("S1: ein Ratebudget je Faktor — Anmeldung und Freigabe zählen gemeinsam", () => {
  it("nach fünf falschen Codes bei der Anmeldung bremst auch die Freigabe (kein zweites Budget)", async () => {
    const n = SCHUTZ.GRENZEN.zweifaktor.versuche;
    for (let i = 0; i < n; i++) {
      const r = await anmelden({ zugangscode: Z.L1, zweifaktor: falsch(F.L1) });
      expect(r.status, r.roh).toBe(401);
    }
    const r = await freigabeVersuch("L1", falsch(F.L1));
    expect(r.status, r.roh).toBe(429);
  }, LIMIT);

  it("nach fünf falschen Codes über die Freigabe gibt auch der RICHTIGE Code bei der Anmeldung keine Sitzung", async () => {
    weiter(60);
    const n = SCHUTZ.GRENZEN.zweifaktor.versuche;
    for (let i = 0; i < n; i++) {
      const r = await freigabeVersuch("L2", falsch(F.L2));
      expect(r.status, r.roh).toBe(401);
    }
    weiter();
    const r = await anmelden({ zugangscode: Z.L2, zweifaktor: totp(F.L2) });
    expect(r.status, r.roh).toBe(429);
    expect(r.token).toBeUndefined();
  }, LIMIT);
});

describe("S2: Anmeldung mit altem Code gegen gleichzeitiges Einlösen", () => {
  it("wird der Fall zwischen Codeprüfung und Rückzug eingelöst, entsteht keine Sitzung", async () => {
    const store = laden();
    const cs = "w6-rennen-schluessel";
    const id = BZ.rollenZweifaktorId(cs);
    const b = await ZF.zweifaktorBeginnen(store, id, "Probe");
    weiter();
    expect((await ZF.zweifaktorBestaetigen(store, id, totp(b.geheimnis), jetzt)).ok).toBe(true);
    const stand = await ZF.zweifaktorStand(store, id);
    const fall = await KW.fallEroeffnen(store, { traeger: { id, kennung: cs, person: "tx", raum: RAUM, mandantId: "m1",
      betrieb: 0, rolle: "leitung" }, faktorKennung: stand.faktorKennung, ms: jetzt });
    expect(fall.ok).toBe(true);

    /* Die Ablage, wie die Anmeldung sie sieht: Beim zweiten Lesen des Fallverweises (im Rückzug, nach der
       Codeprüfung) ist der Fall inzwischen eingelöst und der Faktor ersetzt — genau das, was ein gleichzeitiges
       `verlust-einloesen` in diesem Augenblick hinterlässt. */
    let lesungen = 0;
    const ablage = new Proxy(store, { get(ziel, name) {
      if (name === "get") return async (schl, o) => {
        if (schl === `verlustfall-traeger:${id}` && ++lesungen === 2) {
          const f = await ziel.get(`verlustfall:${fall.fall}`, { type: "json" });
          await ziel.setJSON(`verlustfall:${fall.fall}`, { ...f, stand: "eingeloest", token: null,
            ende: new Date(jetzt).toISOString() });
          const neu = await ZF.zweifaktorNachVerlustNeu(ziel, id, "Probe", { erwartet: stand.faktorKennung, fall: fall.fall });
          expect(neu.ok).toBe(true);
        }
        return ziel.get(schl, o);
      };
      const v = ziel[name];
      return typeof v === "function" ? v.bind(ziel) : v;
    } });

    weiter();
    const r = await BZ.rollenZweifaktor({ store: ablage, k: "w6-rennen", rumpf: { zweifaktor: totp(b.geheimnis) },
      codeSchluessel: cs, name: "Probe", verlustKontext: null });
    expect(lesungen).toBeGreaterThanOrEqual(2);
    /* Keine Sitzung: eine Antwort statt `aktiv`. */
    expect(r.antwort, JSON.stringify(r)).toBeDefined();
    expect(r.antwort.status).toBe(401);
    /* Der neue (ausstehende) Faktor aus dem Fall bleibt unberührt. */
    const danach = await ZF.zweifaktorStand(store, id);
    expect(danach.ausVerlust).toBe(true);
    expect(danach.aktiv).toBe(false);
  }, LIMIT);
});
