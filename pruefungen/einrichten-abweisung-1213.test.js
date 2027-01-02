/* Browserdurchgang 13.12.: abgewiesener Einrichtungsassistent behält die Eingaben; „Rückgängig“ nur zur eigenen Änderung;
   „Neu einrichten“ nennt den Umfang der gelöschten Planabweichungen. */
import { describe, it, expect, vi, beforeEach, afterAll } from "vitest";
import { readFileSync } from "node:fs";

const sp = vi.hoisted(() => ({ lage: null, teilweg: false }));
vi.mock("../src/speicher.js", async (original) => ({
  ...(await original()),
  schreibenAbschliessen: async () => {},
  schreibenAusstehend: () => false,
  ausstehend: () => sp.lage,
  teilwegGenutzt: () => sp.teilweg,
}));

const { aktionenAssistenz } = await import("../src/app/aktionen/assistenz.js");
const { abweichungsUmfang } = await import("../src/ansichten/assistent2.jsx");

vi.useFakeTimers({ now: new Date("2026-12-13T09:00:00Z") });
afterAll(() => vi.useRealTimers());

const dienst = (id, name, extra = {}) => ({ id, name, kurz: id, farbe: "#017070", start: "06:00", ende: "14:00", mindest: { mo_do: 0, fr: 0, sa: 0, so: 0 }, ...extra });
const betrieb = () => ({ id: "m1", einstellungen: { sollWochenstunden: 40 }, standorte: [{ id: "s1" }], einheiten: [], personen: [],
  dienstarten: [dienst("F", "Früh", { s34a: "keine" }), dienst("S", "Spät", { s34a: "keine" })], abweichungen: { "p1|2026-12-20": "F" } });
const angaben = { branche: "sicherheit", einheitLabel: "Gruppe", gruppen: [{ id: "e1", name: "Gruppe 1", versatzTage: 0, farbe: "#000" }],
  dienstarten: [dienst("F", "Früh"), dienst("S", "Spätschicht")], tage: ["F", "-"], anker: "2026-12-14", personen: [] };

async function lauf() {
  const vorher = { mandanten: [betrieb()] };
  let m = vorher.mandanten[0];
  const meldungen = [], zurueck = [];
  const akt = aktionenAssistenz({ ref: { current: vorher }, melde: (t, s) => meldungen.push([t, s]), mUpd: (f) => { m = f(m); },
    standZuruecknehmen: (s) => zurueck.push(s), sitz: {}, setView: () => {}, setWizard: () => {} });
  const fertig = akt.assistentUebernehmen(angaben);
  await vi.advanceTimersByTimeAsync(3000);
  return { erg: await fertig, m, meldungen, zurueck, vorher };
}

describe("Einrichtungsassistent: erst die Annahme des Servers zählt", () => {
  beforeEach(() => { sp.lage = null; sp.teilweg = false; });

  it("angenommen: Meldung gehört zum Schritt davor", async () => {
    const { erg, meldungen, zurueck, vorher } = await lauf();
    expect(erg).toEqual({ ok: true });
    expect(meldungen).toHaveLength(1);
    expect(meldungen[0][0]).toContain("Einrichtung übernommen");
    expect(meldungen[0][1]).toBe(vorher);
    expect(zurueck).toEqual([]);
  });

  it("abgewiesen: Stand davor, Grund zurück, keine Erfolgsmeldung", async () => {
    /* Zweiter Aufruf von ausstehend() liefert die Absage; davor war nichts offen. */
    const lagen = [null];
    Object.defineProperty(sp, "lage", { configurable: true, get: () => (lagen.length ? lagen.shift() : { art: "regel", grund: "Nachweis nach § 34a GewO fehlt" }), set: () => {} });
    const { erg, meldungen, zurueck, vorher } = await lauf();
    Object.defineProperty(sp, "lage", { configurable: true, writable: true, value: null });
    expect(erg).toEqual({ abgewiesen: "Nachweis nach § 34a GewO fehlt" });
    expect(meldungen).toEqual([]);
    expect(zurueck).toEqual([vorher]);
  });

  it("früher Gescheitertes offen: nichts anwenden", async () => {
    sp.lage = { art: "netz", text: "x" };
    const { erg, m, zurueck } = await lauf();
    expect(erg.abgewiesen).toContain("noch nicht gespeichert");
    expect(m.abweichungen).toEqual({ "p1|2026-12-20": "F" });
    expect(zurueck).toEqual([]);
  });

  it("§ 34a-Einordnung bleibt nur bei gleicher Dienstart (Kennung und Name)", async () => {
    const { m } = await lauf();
    expect(m.dienstarten.map((d) => d.s34a)).toEqual(["keine", undefined]);
  });
});

describe("„Neu einrichten“: Umfang und Meldung", () => {
  it("zählt Abweichungen, Personen, Zeitraum", () => {
    expect(abweichungsUmfang({ abweichungen: {} })).toBeNull();
    expect(abweichungsUmfang({ abweichungen: { "a|2026-12-20": "F", "a|2026-11-01": "-", "b|2027-01-02": "S" } }))
      .toEqual({ anzahl: 3, personen: 2, von: "2026-11-01", bis: "2027-01-02" });
  });
  it("Rückfrage bietet Sicherung an und kommt vor dem Löschen", () => {
    const q = readFileSync("src/ansichten/assistent2.jsx", "utf8");
    expect(q).toContain("const abschliessen = () => (umfang ? setRueckfrage(true) : uebernehmen());");
    expect(q).toContain("akt.sicherungAnlegen()");
    expect(q).toContain("onClick={akt.exportJSON}");
  });
  it("Meldungen nach einer Rücknahme durch den Server bieten kein „Rückgängig“ an", () => {
    expect(readFileSync("src/lib/planer-aktionen.js", "utf8")).toContain("melde(text, null)");
    const ki = readFileSync("src/lib/ki-steuerung-aktionen.js", "utf8");
    expect(ki).toContain("try { zurueck(); } finally { melde(text, null); }");
    expect(ki.match(/\bscheitern\(texte\.(?:unklar|fehler|konflikt)\)/g)).toHaveLength(7);
    expect(ki).toContain("melde(texte.abgelehnt, null)");
    expect(ki).toContain("melde(ZEITABLAUF_TEXT, null)");
    expect(ki).toContain("melde(STEUERUNG_NOCH_UNTERWEGS, null)");
  });
});
