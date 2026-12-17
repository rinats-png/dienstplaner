/* ==========================================================================
   TAUSCH MIT BENANNTER GEGENSEITE — Zustimmung der Person, mit der getauscht wird

   Ein Tauschantrag mit festem Partner wurde bisher entschieden, ohne dass die Gegenseite ihn sah. Jetzt: Server setzt
   `partnerAntwort` „offen“, die Gegenseite sieht den Antrag (im Gerüst), bekommt eine Mitteilung und sagt zu oder ab;
   genehmigt wird erst nach der Zustimmung — für jede Rolle. Jeder Fall läuft den Weg der Anwendung: lesen
   (bestandFuerRolle), ändern, zurückschreiben (zusammenfuehren).

   Aufruf: npx vitest run pruefungen/tausch-gegenseite.test.js
   ========================================================================== */
import { describe, it, expect } from "vitest";
import { bestandFuerRolle, zusammenfuehren } from "../server/lib/rechte.mjs";
import { partnerAntwortAnwenden, tauschZustimmungFehler, partnerFeldFuerEigenen } from "../server/lib/tausch-gegenseite.mjs";

const person = (id, vorname, rolle) => ({
  id, vorname, nachname: `${vorname}mann`, rolle, bereich: "e1", funktion: "Fachkraft",
  zugehoerigkeit: [{ ab: "2024-01-01", einheitId: "e1" }], eintritt: "2024-01-01",
  austritt: null, status: "aktiv", qualifikationen: [], wochenstunden: 38.5,
});
/* 0 Andrea, 1 Miriam, 2 Carla (Beschäftigte), 3 Planung, 4 Leitung, 5 Schichtleitung. */
const bestand = (anfragen = []) => ({
  version: 9, stand: 1, session: null,
  mandanten: [{
    id: "m1", name: "Probehaus", einheiten: [{ id: "e1", name: "WB 1" }],
    personen: [person(0, "Andrea", "mitarbeiter"), person(1, "Miriam", "mitarbeiter"), person(2, "Carla", "mitarbeiter"),
      person(3, "Paula", "planer"), person(4, "Lea", "leitung"), person(5, "Sami", "subplaner")],
    dienstarten: [{ id: "F", name: "Früh", start: "06:00", ende: "14:00", pause: 30 }, { id: "S", name: "Spät", start: "14:00", ende: "22:00", pause: 30 }],
    abweichungen: { "0|2027-03-10": "F", "1|2027-03-10": "S" },
    abwesenheiten: [], selbstplanung: [], notrufe: [], wuensche: [], ausschreibungen: [], erfassung: {}, nachrichten: [],
    anfragen,
  }],
});
const SITZ = {
  a: { rolle: "mitarbeiter", person: 0, betrieb: 0 }, b: { rolle: "mitarbeiter", person: 1, betrieb: 0 },
  c: { rolle: "mitarbeiter", person: 2, betrieb: 0 }, planer: { rolle: "planer", person: 3, betrieb: 0 },
  leitung: { rolle: "leitung", person: 4, betrieb: 0 }, sv: { rolle: "subplaner", person: 5, betrieb: 0 },
};
const m1 = (b) => b.mandanten[0];
const sicht = (b, s) => bestandFuerRolle(b, s).mandanten[0];
function schreibe(gespeichert, sitz, aendern) {
  const gelesen = JSON.parse(JSON.stringify(bestandFuerRolle(gespeichert, sitz)));
  aendern(gelesen.mandanten[0], gelesen);
  return zusammenfuehren(gespeichert, gelesen, sitz);
}
const TAUSCH = { id: "t-ab", personId: 0, typ: "tausch", status: "offen", partnerId: 1, von: "2027-03-10", bis: "2027-03-10",
  dienstId: "F", text: "Arzttermin", interessenten: [] };
const mitAntrag = (zusatz = {}) => bestand([{ ...TAUSCH, partnerAntwort: "offen", erstellt: "x", ...zusatz }]);
const antrag = (b) => m1(b).anfragen.find((a) => a.id === "t-ab");
const nachrichten = (b, an) => (m1(b).nachrichten || []).filter((n) => String(n.personId) === String(an));

describe("Antrag stellen", () => {
  it("der Server setzt „offen“ — auch wenn der Antragsteller etwas anderes schickt", () => {
    const n = schreibe(bestand(), SITZ.a, (m) => m.anfragen.push({ ...TAUSCH, partnerAntwort: "zugestimmt" }));
    expect(antrag(n)).toMatchObject({ partnerId: 1, status: "offen", partnerAntwort: "offen" });
  });
  it("ohne Partner (offenes Gesuch) gibt es kein Feld", () => {
    const n = schreibe(bestand(), SITZ.a, (m) => m.anfragen.push({ ...TAUSCH, partnerId: null, partnerAntwort: "zugestimmt" }));
    expect(antrag(n).partnerAntwort).toBeUndefined();
  });
  it("die Gegenseite bekommt eine Mitteilung — nur sie", () => {
    const n = schreibe(bestand(), SITZ.a, (m) => m.anfragen.push({ ...TAUSCH }));
    expect(nachrichten(n, 1)).toHaveLength(1);
    expect(nachrichten(n, 1)[0]).toMatchObject({ art: "tauschAngebot", ziel: "tausch" });
    expect(nachrichten(n, 2)).toHaveLength(0);
    expect(nachrichten(n, 0)).toHaveLength(0);
  });
  it("die Schichtleitung legt ihn ebenso mit „offen“ an", () => {
    const n = schreibe(bestand(), SITZ.sv, (m) => m.anfragen.push({ ...TAUSCH, id: "t-sv", personId: 5, partnerAntwort: "zugestimmt" }));
    expect(m1(n).anfragen.find((a) => a.id === "t-sv").partnerAntwort).toBe("offen");
  });
  it("die Gegenseite ist eine andere Person des Betriebs", () => {
    const selbst = schreibe(bestand(), SITZ.planer, (m) => m.anfragen.push({ ...TAUSCH, id: "t-x", personId: 0, partnerId: 0 }));
    expect(selbst.verweigert).toMatch(/andere Person/);
    const fremd = schreibe(bestand(), SITZ.planer, (m) => m.anfragen.push({ ...TAUSCH, id: "t-y", partnerId: 99 }));
    expect(fremd.verweigert).toMatch(/nicht zu diesem Betrieb/);
  });
});

describe("Sicht der Gegenseite", () => {
  it("die Gegenseite sieht den Antrag im Gerüst, Dritte nicht", () => {
    const b = mitAntrag({ antwort: "intern", freigaben: [{ von: "Paula", zeit: "t" }] });
    const sieht = sicht(b, SITZ.b).anfragen.find((a) => a.id === "t-ab");
    expect(sieht).toMatchObject({ personId: 0, partnerId: 1, von: "2027-03-10", partnerAntwort: "offen", text: "Arzttermin" });
    expect(sieht.antwort).toBeUndefined();
    expect(sieht.freigaben).toBeUndefined();
    expect(sicht(b, SITZ.c).anfragen.find((a) => a.id === "t-ab")).toBeUndefined();
  });
  it("die Planung sieht ihn ganz", () => {
    expect(sicht(mitAntrag({ antwort: "intern" }), SITZ.planer).anfragen.find((a) => a.id === "t-ab").antwort).toBe("intern");
  });
});

describe("Antwort der Gegenseite", () => {
  it("Zustimmung: gespeichert, Antrag bleibt offen, die Person des Antrags bekommt eine Mitteilung", () => {
    const n = schreibe(mitAntrag(), SITZ.b, (m) => { m.anfragen.find((a) => a.id === "t-ab").partnerAntwort = "zugestimmt"; });
    expect(antrag(n)).toMatchObject({ partnerAntwort: "zugestimmt", status: "offen" });
    expect(antrag(n).partnerAntwortZeit).toBeTruthy();
    expect(nachrichten(n, 0).map((x) => x.titel)).toEqual(["Tausch: Zustimmung erhalten"]);
  });
  it("Absage: der Antrag ist abgelehnt, die Person des Antrags erfährt es", () => {
    const n = schreibe(mitAntrag(), SITZ.b, (m) => { m.anfragen.find((a) => a.id === "t-ab").partnerAntwort = "abgelehnt"; });
    expect(antrag(n)).toMatchObject({ partnerAntwort: "abgelehnt", status: "abgelehnt", durch: "Miriam Miriammann" });
    expect(nachrichten(n, 0).map((x) => x.titel)).toEqual(["Tausch: Absage erhalten"]);
  });
  it("nur einmal: nach der Zusage lässt sie sich nicht mehr auf Absage drehen", () => {
    const n = schreibe(mitAntrag({ partnerAntwort: "zugestimmt" }), SITZ.b, (m) => { m.anfragen.find((a) => a.id === "t-ab").partnerAntwort = "abgelehnt"; });
    expect(antrag(n).partnerAntwort).toBe("zugestimmt");
  });
  it("eine dritte Person und die antragstellende Person selbst können nicht zustimmen", () => {
    const a = schreibe(mitAntrag(), SITZ.a, (m) => { m.anfragen.find((x) => x.id === "t-ab").partnerAntwort = "zugestimmt"; });
    expect(antrag(a).partnerAntwort).toBe("offen");
    const c = schreibe(mitAntrag(), SITZ.c, (m) => m.anfragen.push({ ...TAUSCH, partnerAntwort: "zugestimmt" }));
    expect(antrag(c).partnerAntwort).toBe("offen");
  });
  it("die Gegenseite ändert sonst nichts am Antrag", () => {
    const n = schreibe(mitAntrag(), SITZ.b, (m) => { const t = m.anfragen.find((a) => a.id === "t-ab");
      t.partnerAntwort = "zugestimmt"; t.text = "umgeschrieben"; t.status = "genehmigt"; t.von = "2027-03-11"; });
    expect(antrag(n)).toMatchObject({ text: "Arzttermin", status: "offen", von: "2027-03-10", partnerAntwort: "zugestimmt" });
  });
  it("die Schichtleitung als Gegenseite antwortet ebenso", () => {
    const b = bestand([{ ...TAUSCH, partnerId: 5, partnerAntwort: "offen", erstellt: "x" }]);
    const n = schreibe(b, SITZ.sv, (m) => { m.anfragen.find((a) => a.id === "t-ab").partnerAntwort = "zugestimmt"; });
    expect(antrag(n).partnerAntwort).toBe("zugestimmt");
  });
  it("der Antragsteller nimmt den Antrag weiter selbst zurück; eine Änderung des Partners beginnt neu", () => {
    const b = mitAntrag({ partnerAntwort: "zugestimmt" });
    const neuerPartner = schreibe(b, SITZ.a, (m) => { m.anfragen.find((a) => a.id === "t-ab").partnerId = 2; });
    expect(antrag(neuerPartner)).toMatchObject({ partnerId: 2, partnerAntwort: "offen" });
    const weg = schreibe(b, SITZ.a, (m) => { m.anfragen = []; });
    expect(m1(weg).anfragen).toHaveLength(0);
  });
});

describe("Mitteilung an die Planung bei der Antwort der Gegenseite", () => {
  const antworten = (wert, gespeichert = mitAntrag()) =>
    schreibe(gespeichert, SITZ.b, (m) => { m.anfragen.find((a) => a.id === "t-ab").partnerAntwort = wert; });
  it("Zustimmung: Planung und Leitung bekommen eine Mitteilung zu den Anträgen, Schichtleitung und Dritte nicht", () => {
    const n = antworten("zugestimmt");
    for (const id of [3, 4]) {
      expect(nachrichten(n, id)).toHaveLength(1);
      expect(nachrichten(n, id)[0]).toMatchObject({ art: "tauschAngebot", ziel: "antraege", titel: "Tauschantrag: Gegenseite hat zugestimmt" });
      expect(nachrichten(n, id)[0].text).toMatch(/Miriam Miriammann.*Andrea Andreamann.*10\.03\./);
      expect(nachrichten(n, id)[0].text).toMatch(/Entscheidung der Planung/);
    }
    for (const id of [1, 2, 5]) expect(nachrichten(n, id)).toHaveLength(0);
    expect(nachrichten(n, 0).map((x) => x.titel)).toEqual(["Tausch: Zustimmung erhalten"]);
  });
  it("Absage: die Planung erfährt, dass der Antrag beendet ist", () => {
    const n = antworten("abgelehnt");
    expect(nachrichten(n, 3).map((x) => x.titel)).toEqual(["Tauschantrag: Gegenseite hat abgelehnt"]);
    expect(nachrichten(n, 3)[0].text).toMatch(/beendet/);
  });
  it("nur einmal: dieselbe Antwort erzeugt keine zweite Mitteilung", () => {
    const n = antworten("zugestimmt");
    const nochmal = schreibe(n, SITZ.b, (m) => { m.anfragen.find((a) => a.id === "t-ab").partnerAntwort = "zugestimmt"; });
    expect(nachrichten(nochmal, 3)).toHaveLength(1);
  });
  it("ohne gültige Antwort (Dritte, Antragsteller) entsteht keine Mitteilung an die Planung", () => {
    const a = schreibe(mitAntrag(), SITZ.a, (m) => { m.anfragen.find((x) => x.id === "t-ab").partnerAntwort = "zugestimmt"; });
    const c = schreibe(mitAntrag(), SITZ.c, (m) => m.anfragen.push({ ...TAUSCH, partnerAntwort: "zugestimmt" }));
    for (const n of [a, c]) expect(nachrichten(n, 3)).toHaveLength(0);
  });
  it("die Planung als Person des Antrags oder als Gegenseite bekommt keine zweite Mitteilung", () => {
    const planerAntrag = bestand([{ ...TAUSCH, personId: 3, partnerAntwort: "offen", erstellt: "x" }]);
    const n = antworten("zugestimmt", planerAntrag);
    expect(nachrichten(n, 3).map((x) => x.titel)).toEqual(["Tausch: Zustimmung erhalten"]);
    expect(nachrichten(n, 4)).toHaveLength(1);
    const planerPartner = bestand([{ ...TAUSCH, partnerId: 3, partnerAntwort: "offen", erstellt: "x" }]);
    const p = schreibe(planerPartner, SITZ.planer, (m) => { m.anfragen.find((a) => a.id === "t-ab").partnerAntwort = "zugestimmt"; });
    expect(nachrichten(p, 3).filter((x) => x.titel.startsWith("Tauschantrag"))).toHaveLength(0);
    expect(nachrichten(p, 4)).toHaveLength(1);
  });
  it("ausgetretene oder anonymisierte Personen der Planung bekommen nichts", () => {
    const b = mitAntrag();
    m1(b).personen[3].austritt = "2025-01-01";
    m1(b).personen[4].anonym = true;
    const n = antworten("zugestimmt", b);
    expect(nachrichten(n, 3)).toHaveLength(0);
    expect(nachrichten(n, 4)).toHaveLength(0);
  });
  it("ein Client kann eine solche Mitteilung nicht selbst anlegen", () => {
    const n = schreibe(bestand(), SITZ.a, (m) => m.nachrichten.push({ id: "n-tauschplanung-t-ab-3", personId: 3, art: "tauschAngebot",
      titel: "Gefälscht", text: "x", ziel: "antraege", zeit: "x", gelesen: false }));
    expect(nachrichten(n, 3)).toHaveLength(0);
  });
});

describe("Entscheidung der Planung", () => {
  const genehmige = (b, sitz) => schreibe(b, sitz, (m) => { m.anfragen.find((a) => a.id === "t-ab").status = "genehmigt"; });
  it("ohne Zustimmung der Gegenseite: abgelehnt — Planung, Leitung und Schichtleitung", () => {
    for (const sitz of [SITZ.planer, SITZ.leitung, SITZ.sv]) {
      const n = genehmige(mitAntrag(), sitz);
      expect(n.verweigert, sitz.rolle).toMatch(/Zustimmung der Gegenseite/);
    }
  });
  it("nach einer Absage ebenfalls", () => {
    expect(genehmige(mitAntrag({ partnerAntwort: "abgelehnt", status: "offen" }), SITZ.planer).verweigert).toMatch(/Zustimmung/);
  });
  it("mit Zustimmung geht die Genehmigung durch", () => {
    for (const sitz of [SITZ.planer, SITZ.leitung, SITZ.sv]) {
      const n = genehmige(mitAntrag({ partnerAntwort: "zugestimmt" }), sitz);
      expect(n.verweigert, sitz.rolle).toBeUndefined();
      expect(antrag(n).status).toBe("genehmigt");
    }
  });
  it("Ablehnen bleibt jederzeit möglich", () => {
    const n = schreibe(mitAntrag(), SITZ.planer, (m) => { m.anfragen.find((a) => a.id === "t-ab").status = "abgelehnt"; });
    expect(antrag(n).status).toBe("abgelehnt");
  });
  it("die Planung kann die Zustimmung nicht selbst eintragen oder entfernen", () => {
    const setzen = schreibe(mitAntrag(), SITZ.planer, (m) => { m.anfragen.find((a) => a.id === "t-ab").partnerAntwort = "zugestimmt"; });
    expect(setzen.verweigert).toMatch(/nur die Gegenseite selbst/);
    const entfernen = schreibe(mitAntrag(), SITZ.planer, (m) => { const t = m.anfragen.find((a) => a.id === "t-ab"); delete t.partnerAntwort; t.status = "genehmigt"; });
    expect(entfernen.verweigert).toMatch(/nur die Gegenseite selbst/);
  });
  it("Altbestand ohne das Feld verhält sich wie bisher", () => {
    const alt = bestand([{ ...TAUSCH, erstellt: "x" }]);
    const n = genehmige(alt, SITZ.planer);
    expect(n.verweigert).toBeUndefined();
    expect(antrag(n).status).toBe("genehmigt");
  });
});

describe("reine Bausteine", () => {
  it("partnerAntwortAnwenden übernimmt nur Zu- und Absage von „offen“ aus", () => {
    const v = { ...TAUSCH, partnerAntwort: "offen" };
    expect(partnerAntwortAnwenden(v, { partnerAntwort: "weiter" }, "X")).toBe(v);
    expect(partnerAntwortAnwenden({ ...v, status: "genehmigt" }, { partnerAntwort: "abgelehnt" }, "X").status).toBe("genehmigt");
    expect(partnerAntwortAnwenden(v, { partnerAntwort: "zugestimmt" }, "X").partnerAntwort).toBe("zugestimmt");
  });
  it("partnerFeldFuerEigenen: ohne Partner kein Feld, neuer Partner beginnt offen", () => {
    expect(partnerFeldFuerEigenen(null, { ...TAUSCH, partnerId: null, partnerAntwort: "zugestimmt" }).partnerAntwort).toBeUndefined();
    expect(partnerFeldFuerEigenen(null, { ...TAUSCH, partnerAntwort: "zugestimmt" }).partnerAntwort).toBe("offen");
  });
  it("tauschZustimmungFehler: ohne Tauschanträge nichts zu melden", () => {
    expect(tauschZustimmungFehler({ anfragen: [] }, { anfragen: [] }, 0)).toBeNull();
    expect(tauschZustimmungFehler(null, {}, 0)).toBeNull();
  });
});
