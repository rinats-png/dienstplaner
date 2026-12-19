/* ==========================================================================
   E-6 E6-1 (geschärft, W13) — Rauchschritte über die echten Handler

   Je Paket ein eigener Raum (synthetisch), alles über PUT/GET /api/bestand mit echter Anmeldung:
     1. Leitung und Planung setzen weder `pakete` noch den Pilot (gespeicherter Stand unverändert).
     2. Der Betreiber bucht über seinen Weg: ohne Pilot wirkungslos, mit Pilot (Grund) gebucht.
     3. Planung schaltet Module: Schalter ausdrücklich unverändert.
     4. Mitbestimmungspflichtiges Modul ohne Grundlage: verweigert, Schalter unverändert.
     5. Je Modul: Leitung schaltet ein → 200 → wieder lesen (Leitung): an, Zeiten vom Server; das Modul wirkt;
        Sicht: Beschäftigte lesen 200 und bekommen keine Mitbestimmungsgrundlage.
   ========================================================================== */
import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { pilotSetzen } from "../src/paketlogik.js";

const WIRT = "127.0.0.1:3000";
const ERWARTET = {
  sicherheit: ["posten", "wachbuch", "objektbericht"],
  pflege: ["bereichsplan", "pflegequal"],
  klinik: ["bereitschaftsdienst", "geteilterdienst", "funktionsdienst", "rotation"],
  industrie: ["anlagen", "maschinenqual", "kontimodelle"],
};
const GRUND = "Autorisierter Testbetrieb E-6 (synthetisch)";
let wurzel, laden, daten, B, BM, PS;
const TOKEN = {};
let nr = 0;

const anfrage = async (pfad, { methode = "POST", rumpf, token } = {}) => {
  nr += 1;
  const kopf = { host: WIRT, origin: `http://${WIRT}`, "x-forwarded-for": `10.61.${Math.floor(nr / 250) % 250}.${nr % 250}` };
  if (methode !== "GET") kopf["content-type"] = "application/json";
  if (token) kopf.authorization = `Bearer ${token}`;
  const a = await daten(new Request(`http://${WIRT}${pfad}`, { method: methode, headers: kopf,
    ...(methode === "GET" ? {} : { body: JSON.stringify(rumpf || {}) }) }), {});
  const text = await a.text();
  let d = {}; try { d = JSON.parse(text); } catch { /* leer */ }
  return { status: a.status, roh: text, ...d };
};
const kopie = (x) => JSON.parse(JSON.stringify(x));
/** Pilot setzen wie die Betreiberkonsole (src/app/aktionen/betreiber.js setzePilot → pilotSetzen). */
const mitPilot = (m) => { m.preisgestaltung = pilotSetzen(m, true, PS.paketTag(), GRUND); };
const raumVon = (p) => `e6schreibweg${p}`;
const gespeichert = async (p) => (await B.bestandLesen(laden(), raumVon(p))).bestand.mandanten[0];
const lesen = (wer, p) => anfrage("/api/bestand", { methode: "GET", token: TOKEN[`${wer}|${p}`] });
/** GET, ändern, PUT über den echten Handler als `wer` im Raum des Pakets `p`. */
async function schreiben(wer, p, aendern) {
  const r = await lesen(wer, p);
  expect(r.status, r.roh).toBe(200);
  const b = kopie(r.bestand);
  aendern(b.mandanten[0], b);
  return anfrage("/api/bestand", { methode: "PUT", token: TOKEN[`${wer}|${p}`], rumpf: { bestand: b, etag: r.etag, durch: "Pruefung E-6" } });
}
const person = (id, rolle) => ({ id, vorname: `V${id}`, nachname: `N${id}`, rolle, bereich: rolle === "mitarbeiter" ? "e1" : "ALLE",
  status: "aktiv", geburtstag: "1980-01-01", zugehoerigkeit: [{ ab: "2020-01-01", einheitId: "e1" }] });
const grundstand = () => ({ version: 9, mandanten: [{ id: "m1", name: "Testbetrieb (synthetisch)", status: "aktiv", pakete: [],
  einstellungen: { ruhezeit: 11 }, einheiten: [{ id: "e1", name: "WB 1" }],
  dienstarten: [{ id: "F", name: "Früh", start: "06:00", ende: "14:00" }],
  personen: [person("l1", "leitung"), person("p1", "planer"), person("a1", "mitarbeiter")],
  abweichungen: {}, einstempeln: {}, erfassung: {}, anfragen: [], nachrichten: [], abwesenheiten: [] }] });
const mitGrundlage = (id) => (BM.modulVon(id).mitbestimmung
  ? { mitbestimmung: { bestaetigt: true, grundlage: "Betriebsvereinbarung (synthetisch)" } } : {});

beforeAll(async () => {
  wurzel = await mkdtemp(path.join(tmpdir(), "centric-e6-schreibweg-"));
  process.env.CENTRIC_DATEN = wurzel;
  process.env.CENTRIC_ABLAGE = "dateien";
  process.env.CENTRIC_PFEFFER = "pfeffer-nur-zum-pruefen-0123456789";
  const { getStore } = await import("../server/lib/ablage.mjs");
  laden = () => getStore({ name: "centric", consistency: "strong" });
  const schutz = await import("../server/lib/schutz.mjs");
  for (const art of Object.keys(schutz.GRENZEN)) schutz.GRENZEN[art] = { ...schutz.GRENZEN[art], versuche: 100000 };
  daten = (await import("../server/funktionen/daten.mjs")).default;
  const { kontoSchreiben } = await import("../server/lib/konten.mjs");
  const { ablageSchluessel } = await import("../server/lib/codes.mjs");
  B = await import("../server/lib/bestand.mjs");
  BM = await import("../server/lib/branchenmodule.mjs");
  PS = await import("../server/lib/paketstand.mjs");
  let i = 0;
  for (const p of Object.keys(ERWARTET)) {
    await B.bestandSchreiben(laden(), raumVon(p), grundstand(), { durch: "Pruefung" });
    for (const [wer, rolle, pid] of [["LT", "leitung", "l1"], ["PL", "planer", "p1"], ["MA", "mitarbeiter", "a1"], ["BE", "betreiber", null]]) {
      i += 1;
      const code = `E6SW-${String(i).padStart(4, "0")}-0001`;
      await kontoSchreiben(laden(), ablageSchluessel(code), { name: `${wer}-${p}`, bestand: raumVon(p), rolle, person: pid, betrieb: 0,
        mandantId: rolle === "betreiber" ? null : "m1", angelegt: "2026-01-01T00:00:00.000Z" });
      const a = await anfrage("/api/anmelden", { rumpf: { zugangscode: code } });
      expect(a.token, `${wer} ${p}: ${a.roh}`).toBeTruthy();
      TOKEN[`${wer}|${p}`] = a.token;
    }
  }
}, 180000);
afterAll(async () => { if (wurzel) await rm(wurzel, { recursive: true, force: true }); });

describe("E-6 Schreibweg je Paket (echte Handler)", () => {
  for (const p of Object.keys(ERWARTET)) {
    it(`${p}: Pakete/Pilot nur Betreiber; Planung schaltet nicht; Mitbestimmung Pflicht; je Modul Rauchschritt`, async () => {
      /* 1. Leitung und Planung: weder pakete noch Pilot. */
      for (const wer of ["LT", "PL"]) {
        await schreiben(wer, p, (m) => { m.pakete = [p]; mitPilot(m); });
        const g = await gespeichert(p);
        expect(g.pakete, `${wer} pakete`).toEqual([]);
        expect(PS.pilotAktiv(g), `${wer} pilot`).toBe(false);
      }

      /* 2. Betreiber: Zustand 3 (sicherheit, klinik) ohne Pilot wirkungslos, mit Pilot (Grund) gebucht;
         Zustand 5 (industrie, pflege seit 2026-12-19) auch ohne Pilot buchbar. */
      const ohne = await schreiben("BE", p, (m) => { m.pakete = [p]; });
      expect(ohne.status, ohne.roh).toBe(200);
      const erwartetOhne = p === "industrie" || p === "pflege" ? [p] : [];
      expect((await gespeichert(p)).pakete).toEqual(erwartetOhne);
      const mit = await schreiben("BE", p, (m) => { m.pakete = [p]; mitPilot(m); });
      expect(mit.status, mit.roh).toBe(200);
      const gebucht = await gespeichert(p);
      expect(gebucht.pakete).toEqual([p]);
      expect(PS.pilotAktiv(gebucht)).toBe(true);

      /* 3. Planung schaltet: Schalter ausdrücklich unverändert. */
      const vorPl = kopie((await gespeichert(p)).einstellungen.branchenmodule ?? null);
      await schreiben("PL", p, (m) => {
        m.einstellungen = { ...(m.einstellungen || {}), branchenmodule: Object.fromEntries(ERWARTET[p].map((id) => [id, { an: true, ...mitGrundlage(id) }])) };
      });
      expect((await gespeichert(p)).einstellungen.branchenmodule ?? null, "Planung: Schalter unverändert").toEqual(vorPl);
      for (const id of ERWARTET[p]) expect(BM.modulAktiv(await gespeichert(p), id), `${id} nach Planung`).toBe(false);

      /* 4. Mitbestimmung fehlt: verweigert, Schalter unverändert. */
      for (const id of ERWARTET[p].filter((x) => BM.modulVon(x).mitbestimmung)) {
        const vor = kopie((await gespeichert(p)).einstellungen.branchenmodule ?? null);
        const r = await schreiben("LT", p, (m) => { m.einstellungen.branchenmodule = { ...(m.einstellungen.branchenmodule || {}), [id]: { an: true } }; });
        expect(r.status, `${id} ohne Grundlage: ${r.roh}`).not.toBe(200);
        expect((await gespeichert(p)).einstellungen.branchenmodule ?? null, `${id} unverändert`).toEqual(vor);
      }

      /* 5. Je Modul: einschalten, 200, wieder lesen, Wirkung, Sicht. */
      for (const id of ERWARTET[p]) {
        const r = await schreiben("LT", p, (m) => {
          m.einstellungen.branchenmodule = { ...(m.einstellungen.branchenmodule || {}), [id]: { an: true, ...mitGrundlage(id) } };
        });
        expect(r.status, `${id}: ${r.roh}`).toBe(200);
        const lt = await lesen("LT", p);
        expect(lt.status).toBe(200);
        const e = lt.bestand.mandanten[0].einstellungen.branchenmodule[id];
        expect(e.an, id).toBe(true);
        expect(e.eingeschaltetAm, `${id} Zeit vom Server`).toMatch(/^\d{4}-\d{2}-\d{2}T/);
        if (BM.modulVon(id).mitbestimmung) expect(e.mitbestimmung.bestaetigtVon, id).toBe("l1");
        expect(BM.modulAktiv(await gespeichert(p), id), `${id} wirkt`).toBe(true);
        const ma = await lesen("MA", p);
        expect(ma.status, `${id} Sicht Beschäftigte`).toBe(200);
        expect(JSON.stringify(ma.bestand), `${id}: Grundlage nicht in der Sicht der Beschäftigten`).not.toMatch(/Betriebsvereinbarung \(synthetisch\)/);
      }
      /* Nichts berechnet im Pilot; Buchbarkeit nach Paketstand (Zustand 5: industrie, pflege; Zustand 3: sicherheit, klinik). */
      expect(PS.paketBuchbar(p)).toBe(p === "industrie" || p === "pflege");
      expect(PS.paketBuchbar(p, BM.BRANCHENMODULE, {})).toBe(false);
    }, 120000);
  }
});
