/* Synthetische Betriebe für die Browserprüfungen „Tauschen und Verschieben“ (e2e/tauschen-verschieben.spec.mjs). Nur erfundene
   Daten. Rein (keine Ablage, kein Netz): geschrieben werden sie von e2e/planer-seed.mjs als Begleiträume der Verbessern-Räume.

   - tausch:  zwei Personen, beide am selben Tag eingeteilt (Ersetzen unmöglich), eine mit Ruhezeitkonflikt: „Plan verbessern“ schlägt einen Tausch vor.
   - schiebe: Frühdienst braucht werktags eine Person, an einem Tag sind zwei da (eine mit Ruhezeitkonflikt): es wird eine Verschiebung vorgeschlagen.
   - boerse:  freigegebener Monat für die Tauschbörse; am Folgetag von S14 bekäme die zweite Person einen Frühdienst (Ruhezeit). */

/** Zugänge je Raum: Schlüssel → [Person, Rolle]. */
export const TAUSCH_ZUGAENGE = Object.freeze({ leitung: ["l1", "leitung"], amsel: ["a1", "mitarbeiter"], birke: ["a2", "mitarbeiter"] });
export const TAUSCH_ARTEN = Object.freeze(["tausch", "schiebe", "boerse"]);
/** Planungsmonat der Verbessern-Fälle (wie PLANER_YM). */
export const TAUSCH_PLAN_TAG = "2026-12-09";
export const TAUSCH_PLAN_VORTAG = "2026-12-08";
/** Tauschbörse: Tag ohne Befund und Tag mit Ruhezeitbefund (nach dem Abnahmetag 2026-11-14). */
export const BOERSE_TAG = "2026-11-18";
export const BOERSE_TAG_RUHE = "2026-11-25";

const PERSONEN = [["a1", "Amsel"], ["a2", "Birke"]];

/** @param {(o: any) => any} baueLeerenBetrieb @param {string} art @param {any} steuerung Intelligence-Steuerung (planer-seed.mjs) */
export function tauschBestand(baueLeerenBetrieb, art, steuerung) {
  const g = baueLeerenBetrieb({ name: "Testhaus Tauschweg", branche: "pflege", email: "e2e@example.invalid", land: "HE", raum: "e2e" });
  const m = g.mandanten[0];
  m.id = "m-t";
  m.status = "aktiv";
  const e1 = m.einheiten[0].id;
  m.personen = [
    ...PERSONEN.map(([id, name]) => ({ id, vorname: "Testperson", nachname: name, eintritt: "2020-01-01",
      zugehoerigkeit: [{ einheitId: e1, ab: "2020-01-01" }], wochenstunden: 40, status: "aktiv", qualifikationen: [] })),
    { id: "l1", vorname: "Stab", nachname: "Leitungstab", rolle: "leitung", status: "aktiv", wochenstunden: 40, bereich: "ALLE",
      imSchichtdienst: false, qualifikationen: [] },
  ];
  m.einstellungen = { ...m.einstellungen, kiSteuerung: structuredClone(steuerung) };
  const ab = {};
  if (art === "tausch") Object.assign(ab, { [`a1|${TAUSCH_PLAN_VORTAG}`]: "S", [`a1|${TAUSCH_PLAN_TAG}`]: "F", [`a2|${TAUSCH_PLAN_TAG}`]: "N" });
  if (art === "schiebe") {
    Object.assign(ab, { [`a1|${TAUSCH_PLAN_VORTAG}`]: "S", [`a1|${TAUSCH_PLAN_TAG}`]: "F", [`a2|${TAUSCH_PLAN_TAG}`]: "F" });
    m.dienstarten = m.dienstarten.map((d) => (d.id === "F" ? { ...d, mindest: { mo_do: 1, fr: 1, sa: 0, so: 0 } } : d));
  }
  if (art === "boerse") {
    Object.assign(ab, { [`a1|${BOERSE_TAG}`]: "F", [`a2|${BOERSE_TAG}`]: "S", [`a2|2026-11-24`]: "S", [`a1|${BOERSE_TAG_RUHE}`]: "F" });
    m.freigaben = { "2026-11": { am: "2026-11-01T09:00:00.000Z", vonRolle: "leitung" } };
    /* Die Rolle der Person entscheidet über die Telefonschale der Beschäftigten. */
    m.personen = m.personen.map((p) => (p.rolle ? p : { ...p, rolle: "mitarbeiter" }));
  }
  m.abweichungen = ab;
  g.version = 9;
  return g;
}
