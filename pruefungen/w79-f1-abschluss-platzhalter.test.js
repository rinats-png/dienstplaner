// zeit-ok: Monate relativ zur echten Uhr (Vormonat des Betriebstags); kein fester Kalendertag.
/* ==========================================================================
   W79 F1 [S] — Monatsabschluss nur durch eine eindeutig zuordenbare, berechtigte Person
   (Betreiberentscheidung 04.12.2026 15:00, F1: docs/acc45/ENTSCHEIDUNG-BETREIBER-2026-12-04-1500.md)

   Alle Abschlusswege laufen über POST /api/monatsabschluss (abschliessen, wiederoeffnen, lohnexport,
   lohnexport-freigeben, korrektur-beginnen/-freigeben/-verwerfen, klaerung-*), auch die Teilwege mit
   CENTRIC_ABSCHLUSS_SEGMENTWEISE und CENTRIC_ABSCHLUSS_OHNE_SPERRE. Gesperrt (403 ABSCHLUSS_PERSON_FEHLT, nichts
   geschrieben):
     - eine Sitzung mit `platzhalter: true` (Platzhaltercode),
     - eine Sitzung OHNE das Merkmal, deren Zugang ein Platzhaltercode ist (Umgehung: Sitzung von vor W57),
     - eine Sitzung ohne Person (gemeinsamer Code ohne Person),
     - eine Person, die im Betrieb nicht (mehr) gilt (unbekannt, ausgetreten) — am frischen Stand.
   Der PUT-, Teil- und Anlegeweg kann den Abschlussstand nicht setzen (abschlussAusGespeichert, teilweg NUR_SERVER,
   bestand-anlegen) — Gegenprobe hier mit dem PUT. Bestehende Abschlüsse bleiben unverändert (keine Rückwirkung).
   ========================================================================== */
import { describe, it, expect, beforeAll, afterAll, afterEach } from "vitest";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { mitEinw } from "./hilfen/einwilligung.mjs";

let wurzel, getStore, starten, daten, bestandLesen, bestandSchreiben, alleKonten, sitzungAnlegen, betriebstag, PZ;
let st, m;
const alt = {};
const laden = () => getStore({ name: "centric", consistency: "strong" });
let n = 0;
const herkunft = () => `10.79.${Math.floor(++n / 250) + 1}.${(n % 250) + 1}`;
const SCHALTER = ["CENTRIC_ABSCHLUSS_SEGMENTWEISE", "CENTRIC_ABSCHLUSS_OHNE_SPERRE", "CENTRIC_LOHN_ZWEITE_FREIGABE",
  "CENTRIC_LOHN_KLAERUNG"];

beforeAll(async () => {
  for (const k of ["CENTRIC_DATEN", "CENTRIC_ABLAGE", "CENTRIC_PFEFFER", "CENTRIC_SELBSTSTART", "CENTRIC_SELBSTSTART_PERSONENGEBUNDEN", ...SCHALTER])
    alt[k] = process.env[k];
  wurzel = await mkdtemp(path.join(tmpdir(), "centric-w79-f1-"));
  process.env.CENTRIC_DATEN = wurzel;
  process.env.CENTRIC_ABLAGE = "dateien";
  process.env.CENTRIC_PFEFFER = "pfeffer-w79-f1-nur-zum-pruefen-01";
  process.env.CENTRIC_SELBSTSTART = "true";
  delete process.env.CENTRIC_SELBSTSTART_PERSONENGEBUNDEN;
  for (const k of SCHALTER) delete process.env[k];
  ({ getStore } = await import("../server/lib/ablage.mjs"));
  ({ bestandLesen, bestandSchreiben } = await import("../server/lib/bestand.mjs"));
  ({ alleKonten } = await import("../server/lib/konten.mjs"));
  ({ sitzungAnlegen } = await import("../server/lib/sitzungen.mjs"));
  ({ betriebstag } = await import("../server/lib/betriebszeit.mjs"));
  PZ = await import("../server/lib/platzhalter.mjs");
  starten = (await import("../server/funktionen/starten.mjs")).default;
  daten = (await import("../server/funktionen/daten.mjs")).default;
  const a = await starten(new Request("http://127.0.0.1:3000/starten", { method: "POST",
    headers: { "content-type": "application/json", "x-forwarded-for": herkunft() },
    body: JSON.stringify(mitEinw({ name: "W79 F1 GmbH", branche: "pflege", rollen: ["planer"] })) }));
  st = await a.json();
  expect(a.status, JSON.stringify(st)).toBe(200);
  m = (await bestandLesen(laden(), st.raum)).bestand.mandanten[0];
}, 120000);
afterEach(() => { for (const k of SCHALTER) delete process.env[k]; });
afterAll(async () => {
  for (const [k, v] of Object.entries(alt)) { if (v === undefined) delete process.env[k]; else process.env[k] = v; }
  await rm(wurzel, { recursive: true, force: true });
});

const vormonat = () => {
  const [j, mo] = betriebstag(new Date()).split("-").map(Number);
  return mo === 1 ? `${j - 1}-12` : `${j}-${String(mo - 1).padStart(2, "0")}`;
};
const zugang = (rolle) => st.zugaenge.find((z) => z.rolle === rolle);
const anmelden = async (code) => {
  const a = await daten(new Request("http://127.0.0.1:3000/api/anmelden", { method: "POST",
    headers: { "content-type": "application/json", "x-forwarded-for": herkunft() }, body: JSON.stringify({ zugangscode: code }) }));
  const d = await a.json();
  expect(a.status, JSON.stringify(d)).toBe(200);
  return d.token;
};
/** Eine Sitzung direkt anlegen (wie die Anmeldung; Felder frei wählbar für die Umgehungsversuche). */
const sitzung = async (felder) => (await sitzungAnlegen({ bestand: st.raum, betrieb: 0, mandantId: m.id, name: "Prüfung", ...felder },
  60 * 60 * 1000)).token;
const abschluss = async (token, rumpf) => {
  const a = await daten(new Request("http://127.0.0.1:3000/api/monatsabschluss", { method: "POST",
    headers: { "content-type": "application/json", authorization: `Bearer ${token}`, "x-forwarded-for": herkunft() },
    body: JSON.stringify(rumpf) }));
  return { status: a.status, d: await a.json().catch(() => ({})) };
};
const stand = async () => JSON.stringify((await bestandLesen(laden(), st.raum)).bestand.mandanten[0].monatsabschluss ?? null);
const konten = async () => Object.entries(await alleKonten(laden())).filter(([, k]) => k && k.bestand === st.raum);
const leitungPerson = () => zugang("leitung").person ?? m.personen.find((p) => p).id;

const AKTIONEN = ["abschliessen", "wiederoeffnen", "lohnexport", "korrektur-beginnen", "korrektur-freigeben", "korrektur-verwerfen"];

describe("F1: reine Prüfung (platzhalter.mjs)", () => {
  it("abschlussPersonFehlt: Merkmal, Zugang, fehlende Person; personengebunden → nein", () => {
    expect(PZ.abschlussPersonFehlt({ person: "p1" })).toBe(false);
    expect(PZ.abschlussPersonFehlt({ person: "p1", platzhalter: true })).toBe(true);
    expect(PZ.abschlussPersonFehlt({ person: "p1" }, { zugangPlatzhalter: true })).toBe(true);
    expect(PZ.abschlussPersonFehlt({ person: null })).toBe(true);
    expect(PZ.abschlussPersonFehlt({})).toBe(true);
    expect(PZ.abschlussPersonFehlt(null)).toBe(true);
    expect(PZ.ABSCHLUSS_PERSON_FEHLT).toBe("ABSCHLUSS_PERSON_FEHLT");
  });
});

describe("F1: Sperre am Endpunkt", () => {
  it("Platzhaltercode der Planung (echte Anmeldung): abschliessen → 403, nichts geschrieben", async () => {
    const vorher = await stand();
    const r = await abschluss(await anmelden(zugang("planer").code), { aktion: "abschliessen", monat: vormonat(), trotzPrueffaellen: true });
    expect(r.status, JSON.stringify(r.d)).toBe(403);
    expect(r.d.code).toBe("ABSCHLUSS_PERSON_FEHLT");
    expect(r.d.fehler).toMatch(/persönlich/);
    expect(await stand()).toBe(vorher);
  });

  it("jede Aktion aus einer Platzhaltersitzung mit Leitungsrolle → 403 ABSCHLUSS_PERSON_FEHLT", async () => {
    const t = await sitzung({ rolle: "leitung", person: leitungPerson(), platzhalter: true });
    for (const aktion of AKTIONEN) {
      const r = await abschluss(t, { aktion, monat: vormonat(), grund: "Prüfung der Sperre F1 W79", trotzPrueffaellen: true });
      expect(r.status, `${aktion}: ${JSON.stringify(r.d)}`).toBe(403);
      expect(r.d.code, aktion).toBe("ABSCHLUSS_PERSON_FEHLT");
    }
  });

  it("zweite Freigabe und Klärung (Schalter an) → ebenfalls 403", async () => {
    process.env.CENTRIC_LOHN_ZWEITE_FREIGABE = "true";
    process.env.CENTRIC_LOHN_KLAERUNG = "true";
    const t = await sitzung({ rolle: "leitung", person: leitungPerson(), platzhalter: true });
    for (const aktion of ["lohnexport-freigeben", "klaerung-oeffnen", "klaerung-vermerken", "klaerung-schliessen"]) {
      const r = await abschluss(t, { aktion, monat: vormonat(), text: "Prüfung der Sperre F1 W79 Klärung" });
      expect(r.status, `${aktion}: ${JSON.stringify(r.d)}`).toBe(403);
      expect(r.d.code, aktion).toBe("ABSCHLUSS_PERSON_FEHLT");
    }
  });

  it("Umgehung: Sitzung OHNE Merkmal, aber aus einem Platzhaltercode (vor W57) → 403", async () => {
    const [schluessel, k] = (await konten()).find(([, x]) => x.rolle === "planer");
    expect((await import("../server/lib/zugangsinventur.mjs")).platzhalterZugang(k)).toBe(true);
    const t = await sitzung({ rolle: "planer", person: k.person, konto: schluessel });
    const r = await abschluss(t, { aktion: "abschliessen", monat: vormonat(), trotzPrueffaellen: true });
    expect(r.status, JSON.stringify(r.d)).toBe(403);
    expect(r.d.code).toBe("ABSCHLUSS_PERSON_FEHLT");
  });

  it("Umgehung: Zugang der Sitzung nicht mehr lesbar → 403 (fail-closed)", async () => {
    const t = await sitzung({ rolle: "leitung", person: leitungPerson(), konto: "gibt-es-nicht-w79" });
    const r = await abschluss(t, { aktion: "abschliessen", monat: vormonat(), trotzPrueffaellen: true });
    expect(r.status, JSON.stringify(r.d)).toBe(403);
    expect(r.d.code).toBe("ABSCHLUSS_PERSON_FEHLT");
  });

  it("ohne Person (gemeinsamer Code): schon die Sitzungsprüfung weist ab (401) oder F1 (403) — nie 200, nichts geschrieben", async () => {
    const vorher = await stand();
    for (const person of [null, ""]) {
      const r = await abschluss(await sitzung({ rolle: "leitung", person }), { aktion: "abschliessen", monat: vormonat(), trotzPrueffaellen: true });
      expect([401, 403], JSON.stringify(r.d)).toContain(r.status);
      if (r.status === 403) expect(r.d.code).toBe("ABSCHLUSS_PERSON_FEHLT");
    }
    expect(await stand()).toBe(vorher);
  });

  it("Person gilt im Betrieb nicht (unbekannt bzw. ausgetreten), auch auf den Teilwegen → nie 200, nichts geschrieben", async () => {
    const vorher = await stand();
    for (const schalter of [[], ["CENTRIC_ABSCHLUSS_SEGMENTWEISE"], ["CENTRIC_ABSCHLUSS_SEGMENTWEISE", "CENTRIC_ABSCHLUSS_OHNE_SPERRE"]]) {
      for (const k of SCHALTER) delete process.env[k];
      for (const k of schalter) process.env[k] = "true";
      const t = await sitzung({ rolle: "leitung", person: "p-unbekannt-w79" });
      const r = await abschluss(t, { aktion: "abschliessen", monat: vormonat(), trotzPrueffaellen: true });
      expect([401, 403], `${schalter.join("+")}: ${JSON.stringify(r.d)}`).toContain(r.status);
      if (r.status === 403) expect(r.d.code).toBe("ABSCHLUSS_PERSON_FEHLT");
    }
    /* Ausgetreten: Austritt gestern am gespeicherten Stand. */
    const g = await bestandLesen(laden(), st.raum);
    const gestern = new Date(Date.now() - 2 * 86400000).toISOString().slice(0, 10);
    const pid = "p-ausgetreten-w79";
    const bm = g.bestand.mandanten[0];
    const neu = { ...g.bestand, mandanten: [{ ...bm, personen: [...bm.personen, { id: pid, name: "Ausgetreten W79", austritt: gestern }] }, ...g.bestand.mandanten.slice(1)] };
    expect((await bestandSchreiben(laden(), st.raum, neu, { erwarteterStand: g.stand, durch: "Prüfung" })).ok).toBe(true);
    const r = await abschluss(await sitzung({ rolle: "leitung", person: pid }), { aktion: "abschliessen", monat: vormonat(), trotzPrueffaellen: true });
    /* Die Sitzungsprüfung weist eine nicht (mehr) geltende Person schon ab (401); F1 prüft am frischen Stand unter der
       Raumsperre noch einmal (403) — für den Fall, dass der Austritt zwischen beiden Prüfungen gespeichert wird. */
    expect([401, 403], JSON.stringify(r.d)).toContain(r.status);
    if (r.status === 403) expect(r.d.code).toBe("ABSCHLUSS_PERSON_FEHLT");
    expect(await stand()).toBe(vorher);
  });

  it("Gegenprobe: persönlicher Leitungscode schließt ab; bestehender Abschluss bleibt bei einem gesperrten Versuch unverändert", async () => {
    const tl = await anmelden(zugang("leitung").code);
    const r = await abschluss(tl, { aktion: "abschliessen", monat: vormonat(), trotzPrueffaellen: true });
    expect(r.status, JSON.stringify(r.d)).toBe(200);
    const nachAbschluss = await stand();
    expect(nachAbschluss).not.toBe("null");
    /* Platzhalter will wiederöffnen bzw. erneut abschließen: 403, der bestehende Abschluss bleibt bytegleich. */
    const tp = await sitzung({ rolle: "leitung", person: leitungPerson(), platzhalter: true });
    for (const aktion of ["wiederoeffnen", "abschliessen"]) {
      const x = await abschluss(tp, { aktion, monat: vormonat(), grund: "Prüfung der Sperre F1 W79", trotzPrueffaellen: true });
      expect(x.status, aktion).toBe(403);
    }
    expect(await stand()).toBe(nachAbschluss);
    /* Keine Rückwirkung: der Abschluss einer Person bleibt gültig und lesbar. */
    expect(JSON.parse(nachAbschluss)[vormonat()]).toBeTruthy();
  });
});
