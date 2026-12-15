/* ==========================================================================
   MU2 — Mutationsprüfung des Autorisierungskerns: die Rechtetabelle (server/lib/rechte.mjs, MATRIX, KUNDE_OHNE)

   Bisher prüfte keine Prüfung die Tabelle Rolle gegen Recht als Ganzes: ein zusätzliches Recht für Beschäftigte oder
   Schichtverantwortung (Mutanten R05, R06, R08, R10, R11) und ein verlorenes Recht des Betriebsrats (R07) fielen nicht auf.
   RECHTEMATRIX.md beschreibt die Wirkung je Weg; die Tabelle selbst steht hier ausgeschrieben. Wer MATRIX ändert, ändert
   diese Prüfung bewusst mit (dann ist auch RECHTEMATRIX.md zu prüfen).
   ========================================================================== */
import { describe, it, expect } from "vitest";
import { MATRIX, KUNDE_OHNE, darf, schreibumfang, bestandFuerRolle } from "../server/lib/rechte.mjs";

const SOLL = {
  leitung: ["plan.view.own", "plan.view.unit", "plan.view.all", "plan.edit.unit", "plan.edit.all", "pattern.edit", "shift.edit", "plan.publish",
    "req.create", "req.approve.unit", "req.approve.all", "staff.view", "staff.edit", "account.view.own", "account.view.all",
    "org.edit", "roles.assign", "billing.view", "audit.view", "export.data"],
  planer: ["plan.view.own", "plan.view.unit", "plan.view.all", "plan.edit.unit", "plan.edit.all", "pattern.edit", "shift.edit", "plan.publish",
    "req.create", "req.approve.unit", "req.approve.all", "staff.view", "staff.edit", "account.view.own", "account.view.all",
    "audit.view", "export.data"],
  subplaner: ["plan.view.own", "plan.view.unit", "plan.edit.unit", "req.create", "req.approve.unit", "staff.view", "account.view.own", "account.view.all"],
  mitarbeiter: ["plan.view.own", "plan.view.unit", "req.create", "account.view.own"],
  betriebsrat: ["plan.view.own", "plan.view.unit", "plan.view.all", "staff.view", "audit.view", "export.data"],
};
SOLL.kunde = SOLL.leitung.filter((r) => r !== "plan.publish");
/* die Leitung trägt jedes Recht, das es gibt */
const ALLE_RECHTE = SOLL.leitung;

describe("MU2: Rechtetabelle Rolle gegen Recht", () => {
  it("die Rollen der Tabelle sind genau die erwarteten", () => {
    expect(Object.keys(MATRIX).sort()).toEqual(Object.keys(SOLL).sort());
  });

  for (const rolle of Object.keys(SOLL)) {
    it(`${rolle}: genau diese Rechte (jedes andere Recht der Liste ist verweigert)`, () => {
      const hat = ALLE_RECHTE.filter((r) => darf(rolle, r)).sort();
      /* der Betriebsrat prüft, er ändert nicht: sein Soll enthält ohnehin keine Änderungsrechte */
      expect(hat).toEqual([...SOLL[rolle]].sort());
    });
  }

  it("keine Rolle trägt ein Recht, das es nicht gibt, und die Tabelle hat keine Doppelten", () => {
    for (const [rolle, rechte] of Object.entries(MATRIX)) {
      expect(new Set(rechte).size, rolle).toBe(rechte.length);
      for (const r of rechte) expect(ALLE_RECHTE, `${rolle}: ${r}`).toContain(r);
    }
  });

  it("die Altrolle Kundenrolle trägt nie plan.publish (RB-3), jede andere Rolle ausser Leitung und Planung auch nicht", () => {
    expect(KUNDE_OHNE).toEqual(["plan.publish"]);
    expect(darf("kunde", "plan.publish")).toBe(false);
    for (const rolle of ["subplaner", "mitarbeiter", "betriebsrat", "betreiber", "gast", undefined, null, ""])
      expect(darf(rolle, "plan.publish"), String(rolle)).toBe(false);
    expect(darf("leitung", "plan.publish")).toBe(true);
    expect(darf("planer", "plan.publish")).toBe(true);
  });

  it("Rollen ausserhalb der Tabelle (Betreiber, Vertretung, Fantasiename, falsche Schreibweise) haben kein einziges Recht", () => {
    for (const rolle of ["betreiber", "freigabe", "gast", "admin", "LEITUNG", " leitung", "Leitung"])
      for (const recht of ALLE_RECHTE) expect(darf(rolle, recht), `${rolle} ${recht}`).toBe(false);
  });

  it("Schreibumfang je Rolle (RECHTEMATRIX.md): voll nur Leitung, Planung, Kundenrolle", () => {
    const umfang = Object.fromEntries(["leitung", "planer", "kunde", "subplaner", "mitarbeiter", "betriebsrat", "betreiber", "gast"].map((r) => [r, schreibumfang(r)]));
    const voll = Object.keys(umfang).filter((r) => umfang[r] === umfang.leitung);
    expect(voll.sort()).toEqual(["kunde", "leitung", "planer"]);
    expect(new Set(["subplaner", "mitarbeiter", "betriebsrat", "betreiber", "gast"].map((r) => umfang[r])).has(umfang.leitung)).toBe(false);
  });
});

describe("MU2: Lesesicht — Archivverlauf der Dienstarten trägt Personenkennungen", () => {
  const person = (id, rolle) => ({ id, vorname: `V${id}`, nachname: `N${id}`, rolle, bereich: rolle === "mitarbeiter" || rolle === "subplaner" ? "e1" : "ALLE",
    status: "aktiv", zugehoerigkeit: [{ ab: "2020-01-01", einheitId: "e1" }] });
  const bestand = { version: 9, stand: 1, session: null, mandanten: [{ id: "m1", name: "Haus", einheiten: [{ id: "e1", name: "WB" }],
    dienstarten: [{ id: "F", name: "Frueh", start: "06:00", ende: "14:00", archiviert: true,
      archivVerlauf: [{ von: "kennung-leitung-17", am: "2026-01-01T00:00:00Z", art: "archiviert" }] }],
    personen: [person("a1", "mitarbeiter"), person("s1", "subplaner"), person("r1", "betriebsrat"), person("p1", "planer"), person("l1", "leitung")],
    abweichungen: {}, einstellungen: {}, protokoll: [] }] };
  const sicht = (rolle, id) => bestandFuerRolle(bestand, { rolle, person: id, betrieb: 0, mandantId: "m1" }).mandanten[0].dienstarten[0];
  it("nur wer die Schichtfolge oder die Organisation pflegt, sieht den Verlauf; alle anderen sehen nur, dass die Dienstart archiviert ist", () => {
    for (const [rolle, id] of [["leitung", "l1"], ["planer", "p1"], ["kunde", "l1"]]) expect(sicht(rolle, id).archivVerlauf, rolle).toEqual(bestand.mandanten[0].dienstarten[0].archivVerlauf);
    for (const [rolle, id] of [["subplaner", "s1"], ["mitarbeiter", "a1"], ["betriebsrat", "r1"]]) {
      const d = sicht(rolle, id);
      expect(d.archivVerlauf, rolle).toBeUndefined();
      expect(JSON.stringify(d), rolle).not.toContain("kennung-leitung-17");
      expect(d.archiviert, rolle).toBe(true);
    }
  });
});
