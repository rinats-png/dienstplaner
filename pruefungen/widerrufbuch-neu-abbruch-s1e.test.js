/* ==========================================================================
   `widerrufbuch-neu` / `kontowiderrufbuch-neu --ohne-widerrufstand`: Ein Abbruch an jeder einzelnen Schreibstelle lässt
   nie ein Buch zurück, neben dem alte Zugänge noch gelten, und derselbe Aufruf lässt sich wiederholen. Echtes Werkzeug,
   der Abbruch ist nachgestellt: ab der n-ten Schreibstelle gelingt kein Schreiben mehr. Nur synthetische Daten.
   ========================================================================== */
// zeit-ok: nur Einladungs- und Schlüsselfristen ab der echten Uhr; fachliche Daten sind fest.
import { describe, it, expect, beforeAll, afterAll, vi } from "vitest";
import { cp, mkdir, mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { aufbauen, adresse, GUT } from "./hilfen/szenario.mjs";

const abbruch = vi.hoisted(() => ({ aktiv: false, nach: Infinity, stellen: 0 }));
vi.mock("node:fs/promises", async (importOriginal) => {
  const echt = /** @type {any} */ (await importOriginal());
  /* Schreibstellen: atomares Umbenennen (Ablage, Bücher), Anlegen-wenn-neu, Löschen, Anhängen ans Protokoll. */
  const stelle = (fn, zaehlt = (..._a) => true) => async (...a) => {
    if (abbruch.aktiv && zaehlt(...a) && ++abbruch.stellen > abbruch.nach)
      throw Object.assign(new Error("Abbruch (nachgestellt)"), { code: "EABBRUCH" });
    return fn(...a);
  };
  const aus = { ...echt, rename: stelle(echt.rename), link: stelle(echt.link), unlink: stelle(echt.unlink),
    open: stelle(echt.open, (_datei, art) => art === "a") };
  return { ...aus, default: aus };
});

const LIMIT = 300000;
const AZ = "PRUEF-2026-9";
const kopie = (x) => JSON.parse(JSON.stringify(x));

let Z, W, T, S, KB, WS, ablageSchluessel;
const L = {};
let naechste = 0;
const neuerOrdner = async (was) => { const d = path.join(T, `${was}-${++naechste}`); await mkdir(d, { recursive: true }); return d; };
const kopieVon = async (von, was) => { const d = await neuerOrdner(was); await cp(von, d, { recursive: true }); return d; };

async function auf(daten, zustand, arbeit) {
  const vorher = { d: process.env.CENTRIC_DATEN, z: process.env.CENTRIC_ZUSTAND };
  process.env.CENTRIC_DATEN = daten;
  if (zustand) process.env.CENTRIC_ZUSTAND = zustand;
  S.widerrufbuchVergessen(); KB.kontowiderrufbuchVergessen();
  try { return await arbeit(Z.laden()); }
  finally {
    S.widerrufbuchVergessen(); KB.kontowiderrufbuchVergessen();
    process.env.CENTRIC_DATEN = vorher.d;
    if (vorher.z === undefined) delete process.env.CENTRIC_ZUSTAND; else process.env.CENTRIC_ZUSTAND = vorher.z;
  }
}

/** Was noch offen ist: leer heißt, kein alter Zugang gilt. */
const offen = (daten, zustand) => auf(daten, zustand, async (store) => {
  const g = await Z.B.bestandKernLesenStreng(store, L.raum);
  const aus = g.bestand.mandanten[0].personen.filter((p) => !p.zugangRuht).map((p) => p.id);
  if (!(await Z.K.kontoLesen(store, ablageSchluessel(L.ohnePerson))).gesperrt) aus.push("Code ohne Person");
  for (const b of (await store.list({ prefix: "verwalter:" })).blobs)
    if (!(await store.get(b.key, { type: "json" })).gesperrt) aus.push("Verwalterschlüssel");
  return aus;
});

beforeAll(async () => {
  Z = await aufbauen("widerrufbuch-neu-abbruch");
  T = await mkdtemp(path.join(tmpdir(), "centric-widerrufbuch-neu-abbruch-pruefung-"));
  W = await import("../werkzeug/ablage-sicherung.mjs");
  S = await import("../server/lib/widerrufbuch.mjs");
  KB = await import("../server/lib/kontowiderrufbuch.mjs");
  WS = await import("../server/lib/widerrufstand.mjs");
  const einladung = (await import("../server/funktionen/einladung.mjs")).default;
  const { kontoSchreiben } = await import("../server/lib/konten.mjs");
  const { verwalterAnlegen } = await import("../server/lib/verwalter.mjs");
  ({ ablageSchluessel } = await import("../server/lib/codes.mjs"));
  const zustand = `${Z.wurzel}-zustand`;

  const l = await Z.arbeitsbereich("abbruch", { rolle: "leitung" });
  L.raum = l.raum;
  const g = await Z.bearer(Z.daten, "/api/bestand", l.token);
  const b = kopie(g.daten.bestand);
  b.mandanten[0].personen.push({ ...kopie(b.mandanten[0].personen[1]), id: "p_3", vorname: "Kim", nachname: "Vogt" });
  const w = await Z.bearer(Z.daten, "/api/bestand", l.token, { methode: "PUT", rumpf: { bestand: b, etag: g.daten.etag } });
  expect(w.status, JSON.stringify(w.daten)).toBe(200);
  const code = async (name, felder) => {
    const c = `widerrufbuch-neu-${name}-1846`;
    await kontoSchreiben(Z.laden(), ablageSchluessel(c), { name, bestand: l.raum, betrieb: 0, mandantId: "m1", ...felder });
    return c;
  };
  await code("L2", { rolle: "mitarbeiter", person: "p_2" });
  L.ohnePerson = await code("ohne-person", { rolle: "leitung" });
  const k = await Z.kontoAnlegen(adresse("abbruch-ma"));
  await Z.mitgliedAnlegen(k.id, l.raum, "mitarbeiter", "p_2");
  await verwalterAnlegen(Z.laden(), { name: "Prüfschlüssel", tage: 30, durch: "Pruefung" });
  const ein = await Z.bearer(einladung, "/api/einladung", l.token, { methode: "POST", 
    rumpf: { personId: "p_3", rolle: "mitarbeiter", bestaetigung: { passwort: GUT } } });
  expect(ein.status, JSON.stringify(ein.daten)).toBeLessThan(300);
  await S.widerrufbuchStart(Z.laden());
  await KB.kontobuchStart(Z.laden());
  L.daten = await kopieVon(Z.wurzel, "quelle");
  L.zustand = await kopieVon(zustand, "quelle-zustand");
}, LIMIT);
afterAll(async () => {
  abbruch.aktiv = false;
  await Z.abbauen();
  await rm(T, { recursive: true, force: true });
});

const FAELLE = [
  { befehl: "widerrufbuch-neu", neu: (o) => W.widerrufbuchNeu(o), datei: "zugang-widerrufe.json", bleibt: [],
    geprueft: (st) => S.buchGeprueft(st) },
  { befehl: "widerrufbuch-neu (Konto-Buch erhalten)", neu: (o) => W.widerrufbuchNeu(o), datei: "zugang-widerrufe.json",
    bleibt: ["konto-widerrufe.json"], geprueft: (st) => S.buchGeprueft(st) },
  { befehl: "kontowiderrufbuch-neu", neu: (o) => W.kontowiderrufbuchNeu(o), datei: "konto-widerrufe.json", bleibt: [],
    geprueft: (st) => KB.kontobuchGeprueft(st) },
];

describe("Abbruch mitten in `…-neu --ohne-widerrufstand`", () => {
  for (const fall of FAELLE) {
    it(`${fall.befehl}: an jeder Schreibstelle bleibt entweder kein Buch oder kein offener Zugang; der zweite Aufruf gelingt`, async () => {
      let nach = 0;
      for (; nach < 80; nach++) {
        const daten = await kopieVon(L.daten, "daten");
        const zustand = await neuerOrdner("zustand");
        for (const d of fall.bleibt) await cp(path.join(L.zustand, d), path.join(zustand, d));
        const aufruf = () => fall.neu({ zustand, daten, serverPruefen: false, ohneWiderrufstand: AZ });
        const buchDa = () => readFile(path.join(zustand, fall.datei)).then(() => true, () => false);

        Object.assign(abbruch, { aktiv: true, nach, stellen: 0 });
        let fehler = null;
        try { await aufruf(); } catch (e) { fehler = e; }
        finally { abbruch.aktiv = false; }
        if (abbruch.stellen <= nach) { expect(fehler).toBeNull(); break; }   // jede Stelle war einmal dran

        const wo = `Abbruch nach ${nach} Schreibstellen`;
        if (await buchDa()) expect(await offen(daten, zustand), `${wo}: Buch da`).toEqual([]);
        else {
          /* Ohne Buch gilt nichts (die Ablage kennt eines). */
          await auf(daten, zustand, async (st) => { await expect(fall.geprueft(st), wo).rejects.toThrow(); });
          await aufruf();
          expect(await buchDa(), wo).toBe(true);
          expect(await offen(daten, zustand), `${wo}: nach dem zweiten Aufruf`).toEqual([]);
        }
      }
      expect(nach, "es gab Schreibstellen, und sie sind alle geprüft").toBeGreaterThan(5);
      expect(nach).toBeLessThan(80);
    }, LIMIT);
  }

  it("das neue Buch trägt die Entscheidung schon beim Entstehen: Sperren und Ruhe stehen darin", async () => {
    const daten = await kopieVon(L.daten, "daten"), zustand = await neuerOrdner("zustand");
    await W.kontowiderrufbuchNeu({ zustand, daten, serverPruefen: false, ohneWiderrufstand: AZ });
    await W.widerrufbuchNeu({ zustand, daten, serverPruefen: false, ohneWiderrufstand: AZ });
    expect(WS.offeneEinschraenkungen(await KB.kontobuchLesen(zustand)).size).toBe(3);
    expect(Object.keys((await S.buchLesen(zustand)).eintraege)).toContain(ablageSchluessel(L.ohnePerson));
    const protokoll = await readFile(path.join(zustand, "widerrufstand-protokoll.jsonl"), "utf8");
    expect(protokoll).toMatch(/"befehl":"widerrufbuch-neu".*"aktenzeichen":"PRUEF-2026-9"/);
  }, LIMIT);

  it("ein Raum ist gerade nicht lesbar: kein Buch, nach der Behebung gelingt derselbe Aufruf", async () => {
    const daten = await kopieVon(L.daten, "daten"), zustand = await neuerOrdner("zustand");
    const { writeFile, readdir } = await import("node:fs/promises");
    const ordner = path.join(daten, "centric");
    const datei = (await readdir(ordner)).find((n) => n.startsWith("kern%3A") && !n.startsWith("."));
    expect(datei, "Kern des Raums").toBeTruthy();
    const heil = await readFile(path.join(ordner, datei));
    await writeFile(path.join(ordner, datei), "{kaputt");
    for (const fall of [FAELLE[0], FAELLE[2]]) {
      await expect(fall.neu({ zustand, daten, serverPruefen: false, ohneWiderrufstand: AZ })).rejects.toThrow(/nicht lesbar/);
      await expect(readFile(path.join(zustand, fall.datei))).rejects.toThrow();
    }
    await writeFile(path.join(ordner, datei), heil);
    await W.widerrufbuchNeu({ zustand, daten, serverPruefen: false, ohneWiderrufstand: AZ });
    expect(await offen(daten, zustand)).toEqual([]);
  }, LIMIT);
});
