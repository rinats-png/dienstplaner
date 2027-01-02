/* ==========================================================================
   Löschbuch: veraltete Sitzung (Restfall des Single-Flight)

   Die Freigabe eines Raums teilt nur einen LAUFENDEN Abgleich. Hat ein anderer Aufruf schon angewandt, bevor diese Anfrage das Tor
   erreicht, meldet die Freigabe „angewandt 0“ — die Sitzung wurde aber vor dem Anwenden gelesen. Der Zähler je Raum
   (server/lib/anwendungsfolge.mjs) wird beim Beginn von arbeitssitzungLesen gemerkt und am Tor verglichen: dann 503 mit kurzer
   Wartezeit (2 s), der nächste Aufruf liest neu. Schalter aus: keine Wirkung. Nur erfundene Testdaten, Wegwerfablage.
   Aufruf: npx vitest run pruefungen/p0-loeschbuch-veraltete-sitzung.test.js
   ========================================================================== */

import { describe, it, expect, beforeAll, afterAll, vi } from "vitest";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";

vi.setConfig({ testTimeout: 30000, hookTimeout: 60000 });

const WIRT = "127.0.0.1:3000";
let wurzel, zustand, laden, B, L, F, AS, daten, kontoSchreiben, ablageSchluessel, zust;
let nr = 0;
let zaehler = 0;

const kopf = (token) => ({ host: WIRT, origin: `http://${WIRT}`, "x-forwarded-for": `10.37.${Math.floor(++nr / 250)}.${nr % 250}`, ...(token ? { authorization: `Bearer ${token}` } : {}) });
const person = (id, rolle) => ({ id, vorname: `Test${id}`, nachname: `Person${id}`, rolle, bereich: "e1", status: "aktiv",
  zugehoerigkeit: [{ ab: "2020-01-01", einheitId: "e1" }] });
const bestand = () => ({ version: 9, stand: 1, session: null, mandanten: [{
  id: "m-a", name: "Testbetrieb", status: "aktiv", tarif: "pro", einheiten: [{ id: "e1", name: "WB1" }], standorte: [],
  dienstarten: [{ id: "F", name: "F", start: "06:00", ende: "14:00" }], abweichungen: {}, anfragen: [], notrufe: [], nachrichten: [], dienstbuch: [],
  abwesenheiten: [], personen: [person("l", "leitung"), person("m1", "mitarbeiter"), person("m2", "mitarbeiter")] }] });
const an = () => { process.env.CENTRIC_LOESCHBUCH = "true"; };
const aus = () => { delete process.env.CENTRIC_LOESCHBUCH; };

async function raumMitSitzung(raum) {
  await B.bestandSchreiben(laden(), raum, bestand(), { durch: "Pruefung" });
  const code = `VS${raum.length}-M1-${String(++zaehler).padStart(4, "0")}`;
  await kontoSchreiben(laden(), ablageSchluessel(code), { name: "Test", bestand: raum, rolle: "mitarbeiter", person: "m1", betrieb: 0,
    mandantId: "m-a", demo: false, angelegt: "2026-01-01T00:00:00.000Z" });
  const a = await daten(new Request(`http://${WIRT}/api/anmelden`, { method: "POST", headers: { ...kopf(), "content-type": "application/json" },
    body: JSON.stringify({ zugangscode: code }) }), {});
  const d = await a.json();
  expect(d.token).toBeTruthy();
  return d.token;
}
/** Eine Löschung steht im Buch, die Ablage kennt sie noch nicht angewandt (älteres Bild): die nächste Freigabe wendet an. */
async function ausstehend(raum) {
  aus();
  expect((await L.loeschungenVermerken(laden(), [{ art: "person", raum, mandantId: "m-a", personId: "m2" }])).geschrieben).toBe(true);
  await laden().delete(L.LOESCHBUCH_STAND(raum));
}
const lesen = (token) => AS.arbeitssitzungLesen(new Request(`http://${WIRT}/x`, { method: "GET", headers: kopf(token) }), { store: laden() });

beforeAll(async () => {
  wurzel = await mkdtemp(path.join(tmpdir(), "centric-p0-vs-"));
  zustand = `${wurzel}-zustand`;
  process.env.CENTRIC_DATEN = wurzel;
  process.env.CENTRIC_ZUSTAND = zustand;
  process.env.CENTRIC_ABLAGE = "dateien";
  process.env.CENTRIC_PFEFFER = "pfeffer-p0-veraltete-sitzung-0123456789";
  const { getStore } = await import("../server/lib/ablage.mjs");
  laden = () => getStore({ name: "centric", consistency: "strong" });
  const schutz = await import("../server/lib/schutz.mjs");
  for (const art of Object.keys(schutz.GRENZEN)) schutz.GRENZEN[art] = { ...schutz.GRENZEN[art], versuche: 100000 };
  daten = (await import("../server/funktionen/daten.mjs")).default;
  zust = (await import("../server/funktionen/zustellung.mjs")).default;
  ({ kontoSchreiben } = await import("../server/lib/konten.mjs"));
  ({ ablageSchluessel } = await import("../server/lib/codes.mjs"));
  B = await import("../server/lib/bestand.mjs");
  L = await import("../server/lib/loeschbuch.mjs");
  F = await import("../server/lib/anwendungsfolge.mjs");
  AS = await import("../server/lib/arbeitssitzung.mjs");
  L.loeschbuchErfassungSetzen(true);
});
afterAll(async () => {
  aus();
  L.loeschbuchErfassungSetzen(undefined);
  L.loeschbuchVergessen();
  for (const d of [wurzel, zustand]) await rm(d, { recursive: true, force: true });
});

describe("Zähler der Anwendungen je Raum", () => {
  it("die Sitzung trägt den Zähler von VOR dem Lesen; er steigt nur, wenn die Freigabe wirklich anwendet", async () => {
    const raum = "p0-vs-zaehler";
    const token = await raumMitSitzung(raum);
    const vor = F.anwendungsFolgeJetzt();
    const l = await lesen(token);
    expect(l.sitzung).toBeTruthy();
    expect(F.leseFolgeVon(l.sitzung)).toBe(vor);
    expect(F.angewandtSeit(raum, vor), "ohne Anwendung: nicht veraltet").toBe(false);
    await ausstehend(raum);
    an();
    try {
      expect((await L.raumFreigabe(laden(), raum)).angewandt).toBeGreaterThan(0);
      expect(F.anwendungsFolgeJetzt()).toBeGreaterThan(vor);
      expect(F.angewandtSeit(raum, vor)).toBe(true);
      expect(F.angewandtSeit("p0-vs-anderer-raum", vor), "anderer Raum unberührt").toBe(false);
      expect((await L.raumFreigabe(laden(), raum)).angewandt, "zweiter Aufruf: nichts mehr anzuwenden").toBe(0);
      expect(F.angewandtSeit(raum, F.anwendungsFolgeJetzt()), "wer nach der Anwendung liest, ist aktuell").toBe(false);
    } finally { aus(); }
  });
});

describe("Tor: eine Sitzung, die vor dem Anwenden eines anderen Aufrufs gelesen wurde, wird nicht bedient", () => {
  it("sitzungsRaumTor: 503 mit Wartezeit 2, obwohl die Freigabe selbst „angewandt 0“ meldet; der Sofortversuch mit frisch gelesener Sitzung gelingt", async () => {
    const raum = "p0-vs-tor";
    const token = await raumMitSitzung(raum);
    const alt = (await lesen(token)).sitzung;                 // Anfrage A liest Sitzung und Bestand
    await ausstehend(raum);
    an();
    try {
      expect((await L.raumFreigabe(laden(), raum)).angewandt, "Anfrage B wendet an und endet").toBeGreaterThan(0);
      expect((await L.raumFreigabe(laden(), raum)).angewandt, "A sähe jetzt nur noch 0").toBe(0);
      const tor = await L.sitzungsRaumTor(laden(), alt);
      expect(tor, "A wird nicht mit dem alten Bestand bedient").not.toBeNull();
      expect(tor.status).toBe(503);
      expect(tor.headers.get("retry-after")).toBe("2");
      const neu = (await lesen(token)).sitzung;
      expect(await L.sitzungsRaumTor(laden(), neu), "frisch gelesen: frei").toBeNull();
      expect(await L.raumTor(laden(), raum, F.leseFolgeVon(alt)), "raumTor-Wege (Zustellung, Kalender, Einladung): dieselbe Absage").not.toBeNull();
      expect(await L.raumTor(laden(), raum, F.leseFolgeVon(neu))).toBeNull();
    } finally { aus(); }
  });
  it("Schalter aus: keine Wirkung (Tor null), auch mit altem Zähler", async () => {
    const raum = "p0-vs-aus";
    const token = await raumMitSitzung(raum);
    const alt = (await lesen(token)).sitzung;
    await ausstehend(raum);
    an();
    try { expect((await L.raumFreigabe(laden(), raum)).angewandt).toBeGreaterThan(0); } finally { aus(); }
    expect(await L.sitzungsRaumTor(laden(), alt)).toBeNull();
    expect(await L.raumUrteil(laden(), raum, true, F.leseFolgeVon(alt))).toBe("ja");
  });
  it("Sitzung ohne Zähler (kein Vergleich möglich): Verhalten wie bisher, nur „angewandt > 0“ der eigenen Freigabe zählt", async () => {
    const raum = "p0-vs-ohne";
    await raumMitSitzung(raum);
    await ausstehend(raum);
    an();
    try {
      expect((await L.raumFreigabe(laden(), raum)).angewandt).toBeGreaterThan(0);
      expect(await L.raumUrteil(laden(), raum, true, undefined)).toBe("ja");
    } finally { aus(); }
  });
});

describe("echter Handler (Zustellung): eine neue Anfrage nach dem Anwenden wird bedient", () => {
  it("Status 200 für die frisch gelesene Sitzung nach dem Anwenden durch einen anderen Aufruf", async () => {
    const raum = "p0-vs-handler";
    const token = await raumMitSitzung(raum);
    await ausstehend(raum);
    an();
    try {
      expect((await L.raumFreigabe(laden(), raum)).angewandt).toBeGreaterThan(0);
      const a = await zust(new Request(`http://${WIRT}/zustellung/status`, { method: "GET", headers: kopf(token) }), {});
      expect(a.status, await a.text()).toBe(200);
    } finally { aus(); }
  });
});
