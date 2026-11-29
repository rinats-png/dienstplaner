/* ==========================================================================
   RUHEZEIT-EINSTELLUNG AM SCHREIBWEG (WP-22, Review B zu #631, Betreiberentscheidung 2026-11-29)

   „Keine unbelegte Ruhezeitverkürzung als zulässig behandeln." PUT /api/bestand weist einen NEUEN oder
   GEÄNDERTEN Wert `einstellungen.ruhezeit` außerhalb 11–24 h (oder keine Zahl) mit 422
   RUHEZEIT_EINSTELLUNG_UNGUELTIG ab; gespeichert wird nichts. Ein UNVERÄNDERTER Bestandswert (hier 10 h,
   Altbestand) blockiert das Speichern anderer Felder NICHT und wird nicht umgeschrieben. Das Entfernen des
   Felds ist erlaubt (wirksam 11 h). Kein Ausnahme-Schalter. Nur synthetische Daten.
   S1 unverändert 10 h + andere Änderung → 200, 10 bleibt
   S2 geändert auf 10,5 / 9 / 0 / 25 / 100 / "12" / null / Text → 422 mit Kennung und Text, nichts gespeichert
   S3 geändert auf 11 / 12,5 / 24 → 200; danach unverändert → 200
   S4 Feld entfernt → 200 (wirksam 11 h)
   Aufruf: npx vitest run pruefungen/ruhezeit-einstellung-schreibweg.test.js
   ========================================================================== */
import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { RUHEZEIT_UNGUELTIG_CODE } from "../server/lib/regelwerk.mjs";

const WIRT = "127.0.0.1:3000", RAUM = "ruhezeitschreiben", ADMIN = "rz-verwaltung-0123456789";
let wurzel, laden, daten, kontoSchreiben, ablageSchluessel, B, nr = 0;
const anfrage = async (pfad, { methode = "POST", rumpf, token } = {}) => {
  nr += 1;
  const kopf = { host: WIRT, origin: `http://${WIRT}`, "x-forwarded-for": `10.48.${Math.floor(nr / 250)}.${nr % 250}` };
  if (methode !== "GET") kopf["content-type"] = "application/json";
  if (token) kopf.authorization = `Bearer ${token}`;
  const a = await daten(new Request(`http://${WIRT}${pfad}`, { method: methode, headers: kopf,
    ...(methode === "GET" ? {} : { body: JSON.stringify(rumpf || {}) }) }), {});
  const text = await a.text(); let d = {}; try { d = JSON.parse(text); } catch { /* leer */ }
  return { status: a.status, roh: text, ...d };
};
const person = (id, rolle) => ({ id, vorname: `V${id}`, nachname: `N${id}`, rolle, bereich: "ALLE", status: "aktiv",
  eintritt: "2020-01-01", zugehoerigkeit: [{ ab: "2020-01-01", einheitId: "e1" }] });
const betrieb = (id, personen) => ({ id, name: id, status: "aktiv", tarif: "pro",
  einheiten: [{ id: "e1" }], standorte: [], dienstarten: [{ id: "F", name: "F" }], personen,
  einstellungen: { ruhezeit: 10, maxFolge: 6 },          // Altbestand: unter 11 h gespeichert
  abweichungen: {}, anfragen: [], notrufe: [], nachrichten: [], dienstbuch: [], abwesenheiten: [] });
const bestand = () => ({ version: 9, stand: 1, session: null, mandanten: [betrieb("m-r", [person("rl", "leitung"), person("rm", "mitarbeiter")])] });
const eigener = (b) => b.mandanten.find((x) => x.id === "m-r");
const kopie = (x) => JSON.parse(JSON.stringify(x));
const gespeichert = async () => eigener((await B.bestandLesenStreng(laden(), RAUM)).bestand);
const lesen = async (t) => anfrage("/api/bestand", { methode: "GET", token: t });
/** Bestand lesen, ändern, schreiben. */
const schreiben = async (aendern) => {
  const g = await lesen(T);
  expect(g.status, g.roh).toBe(200);
  const b = kopie(g.bestand);
  aendern(eigener(b));
  return anfrage("/api/bestand", { methode: "PUT", token: T, rumpf: { bestand: b, etag: g.etag } });
};

let T;
beforeAll(async () => {
  wurzel = await mkdtemp(path.join(tmpdir(), "centric-ruhezeit-schreiben-"));
  Object.assign(process.env, { CENTRIC_DATEN: wurzel, CENTRIC_ABLAGE: "dateien", CENTRIC_PFEFFER: "pfeffer-nur-zum-pruefen-0123456789", CENTRIC_ADMIN: ADMIN });
  const { getStore } = await import("../server/lib/ablage.mjs");
  laden = () => getStore({ name: "centric", consistency: "strong" });
  const schutz = await import("../server/lib/schutz.mjs");
  for (const art of Object.keys(schutz.GRENZEN)) schutz.GRENZEN[art] = { ...schutz.GRENZEN[art], versuche: 100000 };
  daten = (await import("../server/funktionen/daten.mjs")).default;
  ({ kontoSchreiben } = await import("../server/lib/konten.mjs"));
  ({ ablageSchluessel } = await import("../server/lib/codes.mjs"));
  B = await import("../server/lib/bestand.mjs");
  await B.bestandSchreiben(laden(), RAUM, bestand(), { durch: "Pruefung" });
  await kontoSchreiben(laden(), ablageSchluessel("RZ-LEIT-0001"), { name: "Test leitung", bestand: RAUM, rolle: "leitung", person: "rl",
    betrieb: 0, mandantId: "m-r", angelegt: "2026-01-01T00:00:00.000Z" });
  const a = await anfrage("/api/anmelden", { rumpf: { zugangscode: "RZ-LEIT-0001" } });
  expect(a.token, a.roh).toBeTruthy();
  T = a.token;
}, 180000);
afterAll(async () => { await rm(wurzel, { recursive: true, force: true }); });

describe("Ruhezeit-Einstellung am Schreibweg (PUT /api/bestand)", () => {
  it("S1 unveränderter Altbestand 10 h blockiert das Speichern anderer Felder nicht und bleibt 10", async () => {
    const w = await schreiben((m) => { m.personen.find((p) => p.id === "rm").nachname = "Geaendert"; });
    expect(w.status, w.roh).toBe(200);
    const m = await gespeichert();
    expect(m.personen.find((p) => p.id === "rm").nachname).toBe("Geaendert");
    expect(m.einstellungen.ruhezeit).toBe(10);
  });

  it.each([[10.5], [9], [0], [-1], [25], [100], ["12"], [null], ["abc"]])("S2 geändert auf %j → 422 mit Kennung, nichts gespeichert", async (wert) => {
    const w = await schreiben((m) => { m.einstellungen.ruhezeit = wert; m.name = "nicht-gespeichert"; });
    expect(w.status, w.roh).toBe(422);
    expect(w.code).toBe(RUHEZEIT_UNGUELTIG_CODE);
    expect(w.feld).toBe("mandanten[0].einstellungen.ruhezeit");
    expect(w.text).toMatch(/Erlaubt sind 11 bis 24 h|\(11 bis 24\)/);
    expect(w.text).toMatch(/Es wurde nichts geändert\.$/);
    expect(w.text).not.toMatch(/Ausnahme-Schalter|ausnahme:/i);
    if (typeof wert === "number" && wert < 11 && wert > 0) expect(w.text).toMatch(/§ 5 Abs\. 1 ArbZG.*belegten Ausnahme/);
    const m = await gespeichert();
    expect(m.einstellungen.ruhezeit).toBe(10);
    expect(m.name).toBe("m-r");
  });

  it.each([[11], [12.5], [24]])("S3 geändert auf %d → 200 und gespeichert", async (wert) => {
    const w = await schreiben((m) => { m.einstellungen.ruhezeit = wert; });
    expect(w.status, w.roh).toBe(200);
    expect((await gespeichert()).einstellungen.ruhezeit).toBe(wert);
    const w2 = await schreiben((m) => { m.personen.find((p) => p.id === "rm").vorname = `V${wert}`; });
    expect(w2.status, w2.roh).toBe(200);
  });

  it("S4 Feld entfernt → 200 (wirksam gelten 11 h)", async () => {
    const w = await schreiben((m) => { delete m.einstellungen.ruhezeit; });
    expect(w.status, w.roh).toBe(200);
    expect("ruhezeit" in (await gespeichert()).einstellungen).toBe(false);
  });
});
