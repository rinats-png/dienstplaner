/* ==========================================================================
   TAUSCHANTRAG ZURÜCKGEZOGEN: MITTEILUNG AN DIE GEGENSEITE

   Zieht die Person eines Tauschantrags mit benannter Gegenseite den Antrag zurück, bekam die Gegenseite bisher nichts: Ihre
   Anfrage „Tauschanfrage an dich“ verschwand still (oder blieb als Mitteilung stehen). Jetzt erzeugt der Server — wie bei der
   Zustimmung, der Absage und der Entscheidung der Planung — eine Mitteilung „Tauschanfrage zurückgezogen“ an die Gegenseite.
   Jeder Fall läuft den Weg der Anwendung: lesen (bestandFuerRolle), ändern, zurückschreiben (zusammenfuehren).

   Aufruf: npx vitest run pruefungen/tausch-zurueckziehen-mitteilung.test.js
   ========================================================================== */
import { describe, it, expect } from "vitest";
import { bestandFuerRolle, zusammenfuehren } from "../server/lib/rechte.mjs";
import { mitteilungenErzeugen, nurVomServer } from "../server/lib/mitteilungen.mjs";

const person = (id, vorname, rolle) => ({
  id, vorname, nachname: `${vorname}mann`, rolle, bereich: "e1", funktion: "Fachkraft",
  zugehoerigkeit: [{ ab: "2024-01-01", einheitId: "e1" }], eintritt: "2024-01-01",
  austritt: null, status: "aktiv", qualifikationen: [], wochenstunden: 38.5,
});
/* 0 Andrea, 1 Miriam, 2 Carla (Beschäftigte), 3 Planung. */
const bestand = (anfragen = []) => ({
  version: 9, stand: 1, session: null,
  mandanten: [{
    id: "m1", name: "Probehaus", einheiten: [{ id: "e1", name: "WB 1" }],
    personen: [person(0, "Andrea", "mitarbeiter"), person(1, "Miriam", "mitarbeiter"), person(2, "Carla", "mitarbeiter"), person(3, "Paula", "planer")],
    dienstarten: [{ id: "F", name: "Früh", start: "06:00", ende: "14:00", pause: 30 }, { id: "S", name: "Spät", start: "14:00", ende: "22:00", pause: 30 }],
    abweichungen: { "0|2027-03-10": "F", "1|2027-03-10": "S" },
    abwesenheiten: [], selbstplanung: [], notrufe: [], wuensche: [], ausschreibungen: [], erfassung: {}, nachrichten: [],
    anfragen,
  }],
});
const SITZ = {
  a: { rolle: "mitarbeiter", person: 0, betrieb: 0 }, b: { rolle: "mitarbeiter", person: 1, betrieb: 0 },
  c: { rolle: "mitarbeiter", person: 2, betrieb: 0 }, planer: { rolle: "planer", person: 3, betrieb: 0 },
};
const m1 = (b) => b.mandanten[0];
function schreibe(gespeichert, sitz, aendern) {
  const gelesen = JSON.parse(JSON.stringify(bestandFuerRolle(gespeichert, sitz)));
  aendern(gelesen.mandanten[0], gelesen);
  return zusammenfuehren(gespeichert, gelesen, sitz);
}
const TAUSCH = { id: "t-ab", personId: 0, typ: "tausch", status: "offen", partnerId: 1, partnerAntwort: "offen", von: "2027-03-10", bis: "2027-03-10",
  dienstId: "F", text: "Arzttermin", interessenten: [], erstellt: "x" };
const mitAntrag = (zusatz = {}) => bestand([{ ...TAUSCH, ...zusatz }]);
const zurueck = (n, an) => (m1(n).nachrichten || []).filter((x) => String(x.personId) === String(an) && /^n-tauschzurueck-/.test(x.id));
const zurueckziehen = (b, sitz = SITZ.a) => schreibe(b, sitz, (m) => { m.anfragen = m.anfragen.filter((a) => a.id !== "t-ab"); });

describe("Rücknahme eines Tauschantrags mit benannter Gegenseite", () => {
  it("die Gegenseite bekommt eine Mitteilung in Worten des Tauschs — nur sie", () => {
    const n = zurueckziehen(mitAntrag());
    expect(n.verweigert).toBeUndefined();
    expect(m1(n).anfragen).toHaveLength(0);
    expect(zurueck(n, 1)).toHaveLength(1);
    expect(zurueck(n, 1)[0]).toMatchObject({ art: "tauschAngebot", ziel: "tausch", titel: "Tauschanfrage zurückgezogen", tag: "2027-03-10", gelesen: false });
    expect(zurueck(n, 1)[0].text).toBe("Andrea Andreamann hat die Tauschanfrage für den 10.03. an dich zurückgezogen. Du musst nichts tun.");
    expect(zurueck(n, 0)).toHaveLength(0);
    expect(zurueck(n, 2)).toHaveLength(0);
    expect(zurueck(n, 3)).toHaveLength(0);
  });
  it("auch nach der Zustimmung der Gegenseite (der Antrag wartet noch auf die Planung)", () => {
    const n = zurueckziehen(mitAntrag({ partnerAntwort: "zugestimmt" }));
    expect(zurueck(n, 1)).toHaveLength(1);
  });
  it("nach der Zustimmung der Gegenseite erfahren auch Planung und Leitung die Rücknahme, vorher nicht", () => {
    const b0 = () => { const x = mitAntrag(); m1(x).personen.push(person(4, "Lea", "leitung")); return x; };
    const b = mitAntrag({ partnerAntwort: "zugestimmt" });
    m1(b).personen.push(person(4, "Lea", "leitung"), person(5, "Sami", "subplaner"));
    const n = zurueckziehen(b);
    const plan = (an) => (m1(n).nachrichten || []).filter((x) => String(x.personId) === String(an) && /^n-tauschplanungzurueck-/.test(x.id));
    for (const id of [3, 4]) {
      expect(plan(id)).toHaveLength(1);
      expect(plan(id)[0]).toMatchObject({ art: "tauschAngebot", ziel: "antraege", titel: "Tauschantrag zurückgezogen", tag: "2027-03-10", gelesen: false });
      expect(plan(id)[0].text).toMatch(/Andrea Andreamann.*10\.03\..*Miriam Miriammann.*zurückgezogen/);
    }
    for (const id of [0, 1, 2, 5]) expect(plan(id)).toHaveLength(0);
    const offen = zurueckziehen(b0());
    expect((m1(offen).nachrichten || []).filter((x) => /^n-tauschplanungzurueck-/.test(x.id))).toHaveLength(0);
  });
  it("die Rücknahme über den Status „zurückgezogen“ nach der Zustimmung benachrichtigt die Planung einmal", () => {
    const n = schreibe(mitAntrag({ partnerAntwort: "zugestimmt" }), SITZ.a, (m) => { m.anfragen.find((a) => a.id === "t-ab").status = "zurueckgezogen"; });
    expect((m1(n).nachrichten || []).filter((x) => /^n-tauschplanungzurueck-/.test(x.id) && String(x.personId) === "3")).toHaveLength(1);
  });
  it("ein Client kann die Mitteilung an die Planung nicht selbst anlegen", () => {
    const n = schreibe(mitAntrag(), SITZ.a, (m) => {
      m.nachrichten = [{ id: "n-tauschplanungzurueck-t-ab-3", personId: 3, art: "tauschAngebot", titel: "Gefälscht", text: "y", ziel: "antraege", zeit: "x", gelesen: false }];
    });
    expect((m1(n).nachrichten || []).filter((x) => x.titel === "Gefälscht")).toHaveLength(0);
  });
  it("die Gegenseite liest die Mitteilung, eine dritte Person nicht", () => {
    const n = zurueckziehen(mitAntrag());
    const id = zurueck(n, 1)[0].id;
    expect(bestandFuerRolle(n, SITZ.b).mandanten[0].nachrichten.map((x) => x.id)).toContain(id);
    expect(bestandFuerRolle(n, SITZ.c).mandanten[0].nachrichten.map((x) => x.id)).not.toContain(id);
  });
  it("Rücknahme über den Status „zurückgezogen“ löst dieselbe Mitteilung aus", () => {
    const n = schreibe(mitAntrag(), SITZ.a, (m) => { m.anfragen.find((a) => a.id === "t-ab").status = "zurueckgezogen"; });
    expect(m1(n).anfragen[0].status).toBe("zurueckgezogen");
    expect(zurueck(n, 1)).toHaveLength(1);
  });
  it("nur einmal: dieselbe Rücknahme erzeugt keine zweite Mitteilung", () => {
    const n = zurueckziehen(mitAntrag());
    const noch = mitteilungenErzeugen(mitAntrag(), { ...m1(n) }, 0);
    expect(noch.nachrichten.filter((x) => /^n-tauschzurueck-/.test(x.id))).toHaveLength(1);
    const schonDa = { ...mitAntrag().mandanten[0], nachrichten: m1(n).nachrichten };
    expect(mitteilungenErzeugen(schonDa, { ...schonDa, anfragen: [] }, 0).nachrichten.filter((x) => /^n-tauschzurueck-/.test(x.id))).toHaveLength(1);
  });
  it("ohne benannte Gegenseite (offenes Gesuch) entsteht keine Mitteilung", () => {
    const n = zurueckziehen(mitAntrag({ partnerId: null, partnerAntwort: undefined }));
    expect((m1(n).nachrichten || []).filter((x) => /^n-tauschzurueck-/.test(x.id))).toHaveLength(0);
  });
  it("nur für einen Tausch: eine Abwesenheit erzeugt keine Mitteilung", () => {
    const n = zurueckziehen(mitAntrag({ typ: "abwesenheit", art: "urlaub", partnerId: undefined, partnerAntwort: undefined }));
    expect((m1(n).nachrichten || []).filter((x) => /^n-tauschzurueck-/.test(x.id))).toHaveLength(0);
  });
  it("ein schon beendeter Antrag (abgelehnt, genehmigt) erzeugt nichts", () => {
    for (const status of ["abgelehnt", "genehmigt"]) {
      const alt = mitAntrag({ status, partnerAntwort: status === "abgelehnt" ? "abgelehnt" : "zugestimmt" });
      const n = mitteilungenErzeugen(m1(alt), { ...m1(alt), anfragen: [] }, 0);
      expect((n.nachrichten || []).filter((x) => /^n-tauschzurueck-/.test(x.id))).toHaveLength(0);
    }
  });
  it("nur die Person des Antrags löst sie aus: ein fremdes Löschen wird abgewiesen und erzeugt nichts", () => {
    const n = zurueckziehen(mitAntrag(), SITZ.c);
    expect(zurueck(n, 1)).toHaveLength(0);
    expect(m1(n).anfragen.map((a) => a.id)).toEqual(["t-ab"]);
    const gespeichert = mitAntrag();
    const fremd = mitteilungenErzeugen(m1(gespeichert), { ...m1(gespeichert), anfragen: [] }, 2);
    expect((fremd.nachrichten || []).filter((x) => /^n-tauschzurueck-/.test(x.id))).toHaveLength(0);
    const gegenseite = mitteilungenErzeugen(m1(gespeichert), { ...m1(gespeichert), anfragen: [] }, 1);
    expect((gegenseite.nachrichten || []).filter((x) => /^n-tauschzurueck-/.test(x.id))).toHaveLength(0);
  });
  it("ein Client kann eine solche Mitteilung nicht selbst anlegen", () => {
    expect(nurVomServer({ id: "n-tauschzurueck-t-ab", art: "tauschAngebot" })).toBe(true);
    const n = schreibe(mitAntrag(), SITZ.a, (m) => {
      m.nachrichten = [{ id: "n-tauschzurueck-t-ab", personId: 1, art: "tauschAngebot", titel: "x", text: "y", ziel: "tausch", zeit: "x", gelesen: false }];
    });
    expect((m1(n).nachrichten || []).filter((x) => x.titel === "x")).toHaveLength(0);
  });
});
