// zeit-ok: Alter der Spur wird relativ zu jetzt in ganzen Tagen gebildet (Abstand weit von der Grenze); die Fristlogik selbst bekommt den Stichtag übergeben.
/* ==========================================================================
   RECHT-1 R-06: Spur und Herkunftskürzel nach 30 Tagen — täglich, unabhängig vom Modus des Datenschutzlaufs,
   aber nur bei bestätigter Löschregel (S-8). Vorgabe heute: beide Regeln vorläufig → der tägliche Lauf zählt nur;
   die bisherige gelegentliche Bereinigung der Betreiber-Lage bleibt unverändert.
   ========================================================================== */
import { describe, it, expect, beforeAll, afterAll, beforeEach } from "vitest";
import { mkdtemp, rm, readFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";

const WURZEL = path.resolve(import.meta.dirname, "..");
const JETZT = new Date("2026-12-08T10:00:00Z");
const TAG = 86400000;
const vor = (tage) => new Date(JETZT.getTime() - tage * TAG);
const tagVor = (tage) => vor(tage).toISOString().slice(0, 10);

let wurzel, F, R, spur, store;

beforeAll(async () => {
  wurzel = await mkdtemp(path.join(tmpdir(), "centric-r06-"));
  process.env.CENTRIC_DATEN = wurzel;
  process.env.CENTRIC_ABLAGE = "dateien";
  const { getStore } = await import("../server/lib/ablage.mjs");
  spur = () => getStore({ name: "centric-spur" });
  store = () => getStore({ name: "centric", consistency: "strong" });
  F = await import("../server/lib/spurfrist.mjs");
  R = await import("../server/lib/loeschregeln.mjs");
});
afterAll(async () => { await rm(wurzel, { recursive: true, force: true }); });

const ALT = () => `${tagVor(40)}/anmelden/alt1`;
const ALT_LEGACY = () => `${tagVor(31)}/schreiben`;
const JUNG = () => `${tagVor(29)}/anmelden/jung1`;
const HEUTE = () => `${tagVor(0)}/starten/heute1`;
const FREMD = "kein-tag/eintrag";

beforeEach(async () => {
  for (const b of (await spur().list()).blobs) await spur().delete(b.key);
  for (const k of [ALT(), JUNG(), HEUTE(), FREMD]) await spur().setJSON(k, { zeit: "x", herkunft: "abcdef0123456789" });
  await spur().setJSON(ALT_LEGACY(), [{ zeit: "x" }]);
  await store().setJSON("selbststarts", [
    { raum: "t-neu", name: "Neu", branche: "pflege", email: null, zugaenge: 2, angelegt: vor(5).toISOString(), laeuftAb: "x", herkunft: "a:neu" },
    { raum: "t-alt", name: "Alt", branche: "pflege", email: "a@b.example", zugaenge: 2, angelegt: vor(45).toISOString(), laeuftAb: "x", herkunft: "a:alt" },
    { raum: "t-kaputt", name: "Ohne", branche: "pflege", email: null, zugaenge: 1, angelegt: "kein Datum", laeuftAb: "x", herkunft: "a:kaputt" },
    { raum: "t-ohne", name: "OhneHerkunft", branche: "pflege", email: null, zugaenge: 1, angelegt: vor(60).toISOString(), laeuftAb: "x" },
  ]);
});

const schluessel = async () => (await spur().list()).blobs.map((b) => b.key).sort();
const liste = async () => store().get("selbststarts", { type: "json" });

describe("Regeln vorläufig (Vorgabe): nur zählen", () => {
  it("löscht nichts, zählt aber, was fällig wäre, und schreibt den Vermerk", async () => {
    const vorher = await schluessel();
    const listeVorher = await liste();
    const v = await F.spurFristLauf(store(), { jetzt: JETZT });
    expect(await schluessel()).toEqual(vorher);
    expect(await liste()).toEqual(listeVorher);
    expect(v.spur).toEqual({ faellig: 2, geloescht: 0, fehler: null, loescht: false });
    expect(v.herkunft).toEqual({ faellig: 1, entfernt: 0, ohneDatum: 1, fehler: null, loescht: false });
    expect(await store().get(F.VERMERK, { type: "json" })).toEqual(JSON.parse(JSON.stringify(v)));
  });
  it("die Regeln der Tafel sind heute vorläufig (Freigabe = Bestätigung der Regel)", () => {
    expect(R.LOESCHREGELN.spur.status).toBe("vorlaeufig");
    expect(R.LOESCHREGELN.selbststartHerkunft.status).toBe("vorlaeufig");
    expect(R.LOESCHREGELN.selbststartHerkunft.regelId).toBe("AUFB-SELBSTSTART-HERKUNFT-01");
  });
});

describe("Regeln bestätigt: Frist durchgesetzt", () => {
  it("entfernt nur Spur-Einträge älter als 30 Tage und nur das Herkunftsfeld alter Vermerke", async () => {
    const v = await F.spurFristLauf(store(), { jetzt: JETZT, regeln: R.alleBestaetigt() });
    expect(await schluessel()).toEqual([JUNG(), HEUTE(), FREMD].sort());
    expect(v.spur).toEqual({ faellig: 2, geloescht: 2, fehler: null, loescht: true });
    const l = await liste();
    expect(l.map((e) => e.raum)).toEqual(["t-neu", "t-alt", "t-kaputt", "t-ohne"]);   // kein Eintrag fällt weg
    expect(l[0].herkunft).toBe("a:neu");
    expect("herkunft" in l[1]).toBe(false);
    expect(l[1]).toEqual({ raum: "t-alt", name: "Alt", branche: "pflege", email: "a@b.example", zugaenge: 2,
      angelegt: vor(45).toISOString(), laeuftAb: "x" });
    expect(l[2].herkunft).toBe("a:kaputt");                                           // ohne Datum: fail-closed
    expect(v.herkunft).toEqual({ faellig: 1, entfernt: 1, ohneDatum: 1, fehler: null, loescht: true });
  });
  it("ist idempotent: ein zweiter Lauf findet nichts mehr", async () => {
    await F.spurFristLauf(store(), { jetzt: JETZT, regeln: R.alleBestaetigt() });
    const k = await schluessel();
    const l = await liste();
    const v = await F.spurFristLauf(store(), { jetzt: JETZT, regeln: R.alleBestaetigt() });
    expect(await schluessel()).toEqual(k);
    expect(await liste()).toEqual(l);
    expect(v.spur.faellig).toBe(0);
    expect(v.herkunft.faellig).toBe(0);
  });
  it("jede Regel wirkt für sich: nur die Spur bestätigt → Herkunft bleibt", async () => {
    const regeln = { ...R.LOESCHREGELN, spur: { ...R.LOESCHREGELN.spur, status: "bestaetigt" } };
    const v = await F.spurFristLauf(store(), { jetzt: JETZT, regeln });
    expect(v.spur.geloescht).toBe(2);
    expect(v.herkunft.entfernt).toBe(0);
    expect((await liste())[1].herkunft).toBe("a:alt");
  });
  it("ohne Nachfassliste kein Fehler und nichts geschrieben", async () => {
    await store().delete("selbststarts");
    const v = await F.spurFristLauf(store(), { jetzt: JETZT, regeln: R.alleBestaetigt() });
    expect(v.herkunft).toEqual({ faellig: 0, entfernt: 0, ohneDatum: 0, fehler: null, loescht: true });
    expect(await liste()).toBeNull();
  });
});

describe("Ohne bestätigte Regel bleibt mindestens das heutige Verhalten (Betreiber 08.12.)", () => {
  /* Heute: die Betreiber-Lage entfernt mit 10 % je Aufruf Spur-Einträge älter als 30 Tage, unabhängig von der Regel.
     Dieser Weg darf nicht ersatzlos entfallen; der tägliche Lauf zählt bis zur Bestätigung nur. Echte Uhr, weil der
     Weg — wie bisher — keinen Stichtag kennt. */
  const echt = (tage) => new Date(Date.now() - tage * TAG).toISOString().slice(0, 10);
  beforeEach(async () => {
    for (const b of (await spur().list()).blobs) await spur().delete(b.key);
    for (const k of [`${echt(45)}/anmelden/alt`, `${echt(5)}/anmelden/jung`, FREMD]) await spur().setJSON(k, { zeit: "x" });
  });
  it("gezogen (Zufall < 0,1): entfernt wie bisher Einträge älter als 30 Tage, jüngere und fremde bleiben", async () => {
    const r = await F.spurGelegentlichAufraeumen(() => 0.05);
    expect(r).toEqual({ faellig: 1, geloescht: 1, fehler: null });
    expect(await schluessel()).toEqual([`${echt(5)}/anmelden/jung`, FREMD].sort());
  });
  it("nicht gezogen: nichts geschieht", async () => {
    const vorher = await schluessel();
    expect(await F.spurGelegentlichAufraeumen(() => 0.1)).toBeNull();
    expect(await schluessel()).toEqual(vorher);
  });
  it("die Regel ist in der Vorgabe vorläufig: der tägliche Lauf löscht nichts, die Lage-Bereinigung wirkt trotzdem", async () => {
    const v = await F.spurFristLauf(store());
    expect(v.spur.loescht).toBe(false);
    expect(v.spur.geloescht).toBe(0);
    expect((await schluessel()).length).toBe(3);
    await F.spurGelegentlichAufraeumen(() => 0);
    expect((await schluessel()).length).toBe(2);
  });
});

describe("Verdrahtung", () => {
  it("server.mjs ruft den Lauf täglich auf, außerhalb des Modus-Zweigs des Datenschutzlaufs", async () => {
    const q = await readFile(path.join(WURZEL, "server.mjs"), "utf8");
    expect(q).toMatch(/import \{ spurFristLauf \} from "\.\/server\/lib\/spurfrist\.mjs"/);
    const lauf = q.slice(q.indexOf("const AUFRAEUMEN_TAKT_MS"), q.indexOf("setInterval(lauf, AUFRAEUMEN_TAKT_MS)"));
    expect(lauf).toMatch(/await spurFristLauf\(getStore\(\{ name: "centric", consistency: "strong" \}\)(?:,\s*\{ abbruch: \(\) => beendet \})?\)/);
  });
  it("die Betreiber-Lage behält die bisherige gelegentliche Bereinigung (kein ersatzloser Wegfall)", async () => {
    const q = await readFile(path.join(WURZEL, "server/funktionen/lage.mjs"), "utf8");
    expect(q).toMatch(/import \{ spurGelegentlichAufraeumen \} from "\.\.\/lib\/spurfrist\.mjs"/);
    expect(q).toMatch(/^\s*spurGelegentlichAufraeumen\(\);/m);
    const f = await readFile(path.join(WURZEL, "server/lib/spurfrist.mjs"), "utf8");
    expect(f).toMatch(/export async function spurGelegentlichAufraeumen\(zufall = Math\.random\) \{\n  if \(!\(zufall\(\) < 0\.1\)\) return null;/);
  });
  it("Vermerken, Raumlöschen und Kürzen schreiben die Nachfassliste unter derselben Sperre", async () => {
    for (const d of ["server/lib/provisionierung.mjs", "server/lib/raumloeschung.mjs", "server/lib/spurfrist.mjs"]) {
      const q = await readFile(path.join(WURZEL, d), "utf8");
      const i = q.indexOf('setJSON("selbststarts"');
      expect(i, d).toBeGreaterThan(0);
      expect(q.slice(Math.max(0, i - 900), i), d).toMatch(/unterRaumsperre\(SELBSTSTARTS_SPERRE/);
    }
  });
});
