/* ==========================================================================
   TAUSCHANTRAG ENTSCHIEDEN: MITTEILUNG AN BEIDE SEITEN

   Die Entscheidung der Planung über einen Tauschantrag ging nur an die Person des Antrags und sprach von ihm wie von einer
   Abwesenheit („Sonstiges 10.03. wurde genehmigt“). Die Gegenseite, deren Dienst sich mit der Genehmigung ebenfalls ändert,
   erfuhr nichts. Jetzt bekommen beide eine Mitteilung „Tausch genehmigt“ bzw. „Tausch abgelehnt“ in Worten des Tauschs.

   Geprüft mit der echten Aktion entscheideAntrag (src/app/aktionen/plan.js) und über den Speicherweg des Servers (rechte.mjs:
   die Planung schreibt die Mitteilung an eine andere Person; die Gegenseite liest sie, Dritte nicht).

   Aufruf: npx vitest run pruefungen/tausch-entscheidung-mitteilung.test.js
   ========================================================================== */
import { describe, it, expect, beforeAll, afterAll, vi } from "vitest";
import { berlinZeitpunkt } from "../server/lib/zeiterfassung.mjs";
import { tauschEntscheidungMitteilungen } from "../src/lib/tauschgesuche.js";
import { bestandFuerRolle, zusammenfuehren } from "../server/lib/rechte.mjs";

let A, aktionenPlan;
beforeAll(async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date(berlinZeitpunkt("2026-11-04", "11:00")));
  A = await import("../src/App.jsx");
  ({ aktionenPlan } = await import("../src/app/aktionen/plan.js"));
}, 120000);
afterAll(() => { vi.useRealTimers(); });

function lauf(ja, anfrage = {}) {
  const m = A.leererMandant("Tausch-Prüfung", "pflege");
  const e = m.einheiten[0].id;
  m.personen = ["leitung", "mitarbeiter", "mitarbeiter", "mitarbeiter"].map((rolle, i) =>
    ({ ...A.zugangsPerson(rolle, e, i + 1), id: ["leitung", "antragsteller", "gegenseite", "dritte"][i], vorname: ["Lea", "Andrea", "Miriam", "Carla"][i], nachname: "Test" }));
  m.anfragen = [{ id: "t1", typ: "tausch", personId: "antragsteller", partnerId: "gegenseite", partnerAntwort: "zugestimmt",
    von: "2026-12-20", bis: "2026-12-20", status: "offen", interessenten: [], ...anfrage }];
  m.nachrichten = [];
  const [d1, d2] = m.dienstarten;
  m.abweichungen = { "antragsteller|2026-12-20": d1.id, "gegenseite|2026-12-20": d2.id };
  m.anfragen[0].dienstId = d1.id;
  let neu = null;
  const k = { mUpd: (f) => { neu = f(m); }, melde: () => {}, sitz: { person: m.personen[0], mandant: m }, akt: {} };
  aktionenPlan(k).entscheideAntrag("t1", ja, "Passt so");
  return neu;
}
const an = (m, id) => m.nachrichten.filter((n) => n.personId === id);

describe("Entscheidung der Planung über einen Tausch mit Gegenseite", () => {
  it("Genehmigung: Person des Antrags und Gegenseite bekommen je eine Mitteilung in Worten des Tauschs", () => {
    const neu = lauf(true);
    expect(neu.anfragen[0].status).toBe("genehmigt");
    expect(an(neu, "antragsteller").map((n) => n.titel)).toEqual(["Tausch genehmigt"]);
    expect(an(neu, "gegenseite").map((n) => n.titel)).toEqual(["Tausch genehmigt"]);
    expect(an(neu, "antragsteller")[0].text).toBe("Dein Tausch am 20.12. mit Miriam Test wurde genehmigt. Dein Dienst an diesem Tag hat sich geändert. Passt so");
    expect(an(neu, "gegenseite")[0].text).toBe("Der Tausch am 20.12. mit Andrea Test wurde genehmigt. Dein Dienst an diesem Tag hat sich geändert.");
    for (const n of [...an(neu, "antragsteller"), ...an(neu, "gegenseite")]) expect(n).toMatchObject({ art: "antragEntschieden", ziel: "meine", tag: "2026-12-20", gelesen: false });
    expect(an(neu, "dritte")).toHaveLength(0);
    expect(an(neu, "leitung")).toHaveLength(0);
  });
  it("Ablehnung: beide erfahren, dass es beim bisherigen Dienst bleibt; die Anmerkung geht nur an die Person des Antrags", () => {
    const neu = lauf(false);
    expect(neu.anfragen[0].status).toBe("abgelehnt");
    expect(an(neu, "antragsteller")[0].text).toBe("Dein Tausch am 20.12. mit Miriam Test wurde abgelehnt. Es bleibt bei deinem Dienst. Passt so");
    expect(an(neu, "gegenseite")[0].text).toBe("Der Tausch am 20.12. mit Andrea Test wurde abgelehnt. Es bleibt bei deinem Dienst.");
    expect(an(neu, "gegenseite")[0].text).not.toContain("Passt so");
  });
  it("kein Wort von Abwesenheitsarten („Sonstiges“, „Urlaub“) im Text eines Tauschs", () => {
    for (const ja of [true, false]) {
      const neu = lauf(ja);
      for (const n of neu.nachrichten) expect(`${n.titel} ${n.text}`).not.toMatch(/Sonstiges|Urlaub|Antrag (genehmigt|abgelehnt)/);
    }
  });
  it("offenes Gesuch ohne feste Gegenseite: nur die Person des Antrags", () => {
    const neu = lauf(false, { partnerId: null, partnerAntwort: undefined });
    expect(neu.nachrichten).toHaveLength(1);
    expect(neu.nachrichten[0].personId).toBe("antragsteller");
    expect(neu.nachrichten[0].text).toMatch(/^Dein Tausch am 20\.12\. wurde abgelehnt\. Es bleibt bei deinem Dienst\./);
  });
  it("andere Anträge (Abwesenheit) behalten ihre Mitteilung unverändert", () => {
    const neu = lauf(false, { typ: "abwesenheit", art: "urlaub", partnerId: undefined, partnerAntwort: undefined });
    expect(neu.nachrichten.map((n) => n.titel)).toEqual(["Antrag abgelehnt"]);
    expect(neu.nachrichten[0].text).toContain("Urlaub 20.12.");
  });
});

describe("tauschEntscheidungMitteilungen (rein)", () => {
  const baue = (m, personId, art, titel, text, ziel, tag) => ({ personId, art, titel, text, ziel, tag });
  const m = { personen: [{ id: 1, vorname: "A", nachname: "X" }, { id: 2, vorname: "B", nachname: "Y" }] };
  it("Gegenseite gleich der Person des Antrags: nur eine Mitteilung", () => {
    expect(tauschEntscheidungMitteilungen(m, { personId: 1, partnerId: 1, von: "2027-01-05" }, true, "", baue, (t) => t)).toHaveLength(1);
  });
  it("unbekannte Person: die Mitteilung entfällt (baue liefert null)", () => {
    const r = tauschEntscheidungMitteilungen(m, { personId: 1, partnerId: 2, von: "2027-01-05" }, true, "", (mm, id, ...r) => (id === 2 ? null : { id }), (t) => t);
    expect(r).toEqual([{ id: 1 }]);
  });
});

/* ---- Speicherweg des Servers --------------------------------------------------------------------------------------- */
const person = (id, vorname, rolle) => ({ id, vorname, nachname: `${vorname}mann`, rolle, bereich: "e1", funktion: "Fachkraft",
  zugehoerigkeit: [{ ab: "2024-01-01", einheitId: "e1" }], eintritt: "2024-01-01", austritt: null, status: "aktiv", qualifikationen: [], wochenstunden: 38.5 });
const gespeichert = () => ({ version: 9, stand: 1, session: null, mandanten: [{ id: "m1", name: "Probehaus", einheiten: [{ id: "e1", name: "WB 1" }],
  personen: [person(0, "Andrea", "mitarbeiter"), person(1, "Miriam", "mitarbeiter"), person(2, "Carla", "mitarbeiter"), person(3, "Paula", "planer")],
  dienstarten: [{ id: "F", name: "Früh", start: "06:00", ende: "14:00", pause: 30 }, { id: "S", name: "Spät", start: "14:00", ende: "22:00", pause: 30 }],
  abweichungen: { "0|2027-03-10": "F", "1|2027-03-10": "S" }, abwesenheiten: [], selbstplanung: [], notrufe: [], wuensche: [], ausschreibungen: [], erfassung: {},
  nachrichten: [], anfragen: [{ id: "t-ab", personId: 0, typ: "tausch", status: "offen", partnerId: 1, partnerAntwort: "zugestimmt", von: "2027-03-10", bis: "2027-03-10",
    dienstId: "F", text: "Arzttermin", interessenten: [], erstellt: "x" }] }] });
const SITZ = { planer: { rolle: "planer", person: 3, betrieb: 0 }, b: { rolle: "mitarbeiter", person: 1, betrieb: 0 }, c: { rolle: "mitarbeiter", person: 2, betrieb: 0 } };

describe("Speicherweg: die Planung entscheidet und benachrichtigt beide", () => {
  const entscheiden = () => {
    const g = gespeichert();
    const gelesen = JSON.parse(JSON.stringify(bestandFuerRolle(g, SITZ.planer)));
    const mm = gelesen.mandanten[0];
    mm.anfragen[0] = { ...mm.anfragen[0], status: "genehmigt", entschieden: "x", durch: "Paula" };
    mm.abweichungen = { ...mm.abweichungen, "0|2027-03-10": "S", "1|2027-03-10": "F" };
    mm.nachrichten = [
      { id: "n-x1", personId: 0, art: "antragEntschieden", titel: "Tausch genehmigt", text: "Dein Tausch", ziel: "meine", zeit: "x", gelesen: false, tag: "2027-03-10" },
      { id: "n-x2", personId: 1, art: "antragEntschieden", titel: "Tausch genehmigt", text: "Der Tausch", ziel: "meine", zeit: "x", gelesen: false, tag: "2027-03-10" }];
    return zusammenfuehren(g, gelesen, SITZ.planer);
  };
  it("die Gegenseite liest ihre Mitteilung, eine dritte Person nicht", () => {
    const n = entscheiden();
    expect(n.verweigert).toBeUndefined();
    const b = bestandFuerRolle(n, SITZ.b).mandanten[0].nachrichten.filter((x) => String(x.personId) === "1");
    expect(b.map((x) => x.id)).toEqual(["n-x2"]);
    const c = bestandFuerRolle(n, SITZ.c).mandanten[0].nachrichten;
    expect(c.filter((x) => ["n-x1", "n-x2"].includes(x.id))).toHaveLength(0);
  });
});
