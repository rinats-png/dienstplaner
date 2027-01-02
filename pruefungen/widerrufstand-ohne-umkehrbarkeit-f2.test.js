/* ==========================================================================
   `…-neu --ohne-widerrufstand`: Was ruht nur, was ist danach endgültig weg? Echtes Werkzeug und echte Handler, nur
   synthetische Daten. Personen ruhen umkehrbar (Entsperren: derselbe Code gilt wieder). Endgültig sind: Codes ohne
   Person, benannte Verwalterschlüssel, offene Einladungen und die Kalender-Feeds (auch nach dem Entsperren).
   ========================================================================== */
// zeit-ok: nur Einladungs- und Schlüsselfristen ab der echten Uhr; fachliche Daten sind fest.
import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { cp, mkdir, mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { aufbauen, GUT } from "./hilfen/szenario.mjs";

const LIMIT = 300000;
const AZ = "PRUEF-2026-9";
const kopie = (x) => JSON.parse(JSON.stringify(x));

let Z, W, T, S, KB, E, ablageSchluessel;
const L = {};
let naechste = 0;
const neuerOrdner = async (was) => { const d = path.join(T, `${was}-${++naechste}`); await mkdir(d, { recursive: true }); return d; };
const kopieVon = async (von, was) => { const d = await neuerOrdner(was); await cp(von, d, { recursive: true }); return d; };

async function auf(daten, zustand, arbeit) {
  const vorher = { d: process.env.CENTRIC_DATEN, z: process.env.CENTRIC_ZUSTAND };
  process.env.CENTRIC_DATEN = daten;
  process.env.CENTRIC_ZUSTAND = zustand;
  S.widerrufbuchVergessen(); KB.kontowiderrufbuchVergessen();
  try { return await arbeit(Z.laden()); }
  finally {
    S.widerrufbuchVergessen(); KB.kontowiderrufbuchVergessen();
    process.env.CENTRIC_DATEN = vorher.d;
    if (vorher.z === undefined) delete process.env.CENTRIC_ZUSTAND; else process.env.CENTRIC_ZUSTAND = vorher.z;
  }
}

const anmelden = async (zugangscode) => (await Z.bearer(Z.daten, "/api/anmelden", null, { methode: "POST", rumpf: { zugangscode } })).status;
const feed = async () => (await Z.kalender(new Request(`http://pruef.invalid/kalender/feed/${L.geheim}.ics`))).status;
const einladungOffen = (store) => E.personenMitOffenerEinladung(store, { raum: L.raum, mandantId: "m1", personen: ["p_3"] })
  .then((x) => [...x].length);
const code = async (name, felder) => {
  const c = `ohne-umkehrbar-${name}-1846`;
  const { kontoSchreiben } = await import("../server/lib/konten.mjs");
  await kontoSchreiben(Z.laden(), ablageSchluessel(c), { name, bestand: L.raum, betrieb: 0, mandantId: "m1", ...felder });
  return c;
};

beforeAll(async () => {
  Z = await aufbauen("ohne-umkehrbarkeit");
  T = await mkdtemp(path.join(tmpdir(), "centric-ohne-umkehrbarkeit-pruefung-"));
  W = await import("../werkzeug/ablage-sicherung.mjs");
  S = await import("../server/lib/widerrufbuch.mjs");
  KB = await import("../server/lib/kontowiderrufbuch.mjs");
  E = await import("../server/lib/einladungen.mjs");
  const einladung = (await import("../server/funktionen/einladung.mjs")).default;
  const { verwalterAnlegen } = await import("../server/lib/verwalter.mjs");
  ({ ablageSchluessel } = await import("../server/lib/codes.mjs"));

  const l = await Z.arbeitsbereich("umkehr", { rolle: "leitung" });
  L.raum = l.raum;
  const g = await Z.bearer(Z.daten, "/api/bestand", l.token);
  const b = kopie(g.daten.bestand);
  b.mandanten[0].personen.push({ ...kopie(b.mandanten[0].personen[1]), id: "p_3", vorname: "Kim", nachname: "Vogt" });
  const w = await Z.bearer(Z.daten, "/api/bestand", l.token, { methode: "PUT", rumpf: { bestand: b, etag: g.daten.etag } });
  expect(w.status, JSON.stringify(w.daten)).toBe(200);
  L.person = await code("person", { rolle: "mitarbeiter", person: "p_2" });
  L.ohnePerson = await code("ohne-person", { rolle: "leitung" });
  await verwalterAnlegen(Z.laden(), { name: "Prüfschlüssel", tage: 30, durch: "Pruefung" });
  const ein = await Z.bearer(einladung, "/api/einladung", l.token, { methode: "POST",
    rumpf: { personId: "p_3", rolle: "mitarbeiter", bestaetigung: { passwort: GUT } } });
  expect(ein.status, JSON.stringify(ein.daten)).toBeLessThan(300);
  await S.widerrufbuchStart(Z.laden());
  await KB.kontobuchStart(Z.laden());
  const an = await Z.bearer(Z.daten, "/api/anmelden", null, { methode: "POST", rumpf: { zugangscode: L.person } });
  expect(an.status, JSON.stringify(an.daten)).toBe(200);
  const f = await Z.bearer(Z.kalender, "/kalender/einrichten", an.daten.token, { methode: "POST" });
  expect(f.status, JSON.stringify(f.daten)).toBe(200);
  L.geheim = f.daten.geheim;
  L.daten = await kopieVon(Z.wurzel, "quelle");
}, LIMIT);
afterAll(async () => {
  await Z.abbauen();
  await rm(T, { recursive: true, force: true });
});

describe("Beide Bücher verloren", () => {
  it("ohne Entscheidung bricht das Werkzeug ab und nennt, was bei „ohne“ endgültig ist", async () => {
    const daten = await kopieVon(L.daten, "daten"), zustand = await neuerOrdner("zustand");
    for (const neu of [W.widerrufbuchNeu, W.kontowiderrufbuchNeu])
      await expect(neu({ zustand, daten, serverPruefen: false })).rejects
        .toThrow(/Codes ohne Person und Verwalterschlüssel.*endgültig.*Kopie/s);
    /* Solange nichts entschieden ist, sperrt der Server nur vorübergehend: Die Ablage ist unverändert. */
    await auf(daten, zustand, async (st) => {
      expect(await anmelden(L.person)).toBe(503);
      expect((await Z.K.kontoLesen(st, ablageSchluessel(L.ohnePerson))).gesperrt).toBeFalsy();
      expect(await einladungOffen(st)).toBe(1);
    });
  }, LIMIT);

  it("„ohne“: Personen ruhen umkehrbar; Code ohne Person, Verwalterschlüssel, Einladung und Feed sind endgültig weg", async () => {
    const daten = await kopieVon(L.daten, "daten"), zustand = await neuerOrdner("zustand");
    await W.kontowiderrufbuchNeu({ zustand, daten, serverPruefen: false, ohneWiderrufstand: AZ });
    await W.widerrufbuchNeu({ zustand, daten, serverPruefen: false, ohneWiderrufstand: AZ });
    const codes = (await S.buchLesen(zustand));
    expect(Object.keys(codes.eintraege), "Personencode steht nicht im Buch").toEqual([ablageSchluessel(L.ohnePerson)]);
    expect(Object.keys(codes.verwalter)).toHaveLength(1);

    await auf(daten, zustand, async (st) => {
      expect(await anmelden(L.person), "ruht").toBe(403);
      expect(await anmelden(L.ohnePerson)).toBe(403);
      expect(await einladungOffen(st)).toBe(0);

      /* Entsperren wie im Betreiberwerkzeug: Sitzungen und Feed beenden, dann die Ruhe aufheben. */
      const { sitzungenDerPersonenBeenden } = await import("../server/lib/wiedereintritt-zugaenge.mjs");
      const wer = [{ mandantId: "m1", personId: "p_2" }];
      await sitzungenDerPersonenBeenden(st, { raum: L.raum, personen: wer, feeds: true });
      expect(await Z.B.ruheAufheben(st, L.raum, wer, { durch: "Pruefung" })).toEqual({ ok: true });
      expect(await anmelden(L.person), "derselbe Code gilt wieder").toBe(200);
      expect(await feed(), "der Feed ist neu einzurichten").toBe(404);
    });

    /* Endgültig: auch eine Ablage von vorher öffnet den Code ohne Person nicht mehr. */
    await auf(await kopieVon(L.daten, "daten-alt"), zustand, async () => {
      expect(await anmelden(L.ohnePerson)).toBe(403);
    });
  }, LIMIT);
});
