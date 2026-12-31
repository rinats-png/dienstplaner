/* ==========================================================================
   RECHTETABELLE — reines Blattmodul ohne Importe (aus server/lib/rechte.mjs
   ausgelagert, damit reine Engine-/Worker-Module wie planer-uebernahme.mjs
   und planer-rechenworker.mjs keine node:-Module oder Umgebungsschalter
   mitziehen). Re-Export in server/lib/rechte.mjs bleibt unverändert.
   ========================================================================== */

/* Die Rechtetabelle. Wortgleich zu MATRIX_STD in src/App.jsx — Änderungen
   dort müssen hier nachgezogen werden. */
const ALLE_RECHTE = [
  "plan.view.own", "plan.view.unit", "plan.view.all", "plan.edit.unit",
  "plan.edit.all", "pattern.edit", "shift.edit",
  /* RB-1 (Betreiberentscheidung 2026-11-11): Dienstpläne verbindlich veröffentlichen
     (m.freigaben, m.planstaende) dürfen ausschließlich Leitung und Planung. Keine andere
     Rolle bekommt es — RB-3 (Betreiberentscheidung 2026-11-11, Ergänzung): auch die
     Altrolle „kunde" nicht, auch nicht im Probierraum. Demo-Funktionen laufen über
     ausdrücklich zugewiesene Rollen (leitung oder planer mit demo: true). */
  "plan.publish",
  "req.create", "req.approve.unit", "req.approve.all",
  "staff.view", "staff.edit", "account.view.own", "account.view.all",
  "org.edit", "roles.assign", "billing.view", "audit.view", "export.data",
];

/* RB-3: Rechte, die die Altrolle „kunde" nicht trägt, obwohl sie sonst wie die Leitung behandelt wird. */
export const KUNDE_OHNE = Object.freeze(["plan.publish"]);

export const MATRIX = {
  leitung: [...ALLE_RECHTE],
  planer: ALLE_RECHTE.filter((r) => !["org.edit", "roles.assign", "billing.view"].includes(r)),
  subplaner: ["plan.view.own", "plan.view.unit", "plan.edit.unit", "req.create",
    "req.approve.unit", "staff.view", "account.view.own", "account.view.all"],
  mitarbeiter: ["plan.view.own", "plan.view.unit", "req.create", "account.view.own"],
  betriebsrat: ["plan.view.own", "plan.view.unit", "plan.view.all", "staff.view",
    "audit.view", "export.data"],
  /* Ein eigener Datenraum zum freien Ausprobieren — dort gibt es keine
     zweite Person, vor der etwas zu schützen wäre. RB-3 (Betreiberentscheidung
     2026-11-11): alles wie die Leitung AUSSER plan.publish — die Altrolle erhält
     auch im Probierraum keine Sonderrechte für die verbindliche Veröffentlichung
     (pruefungen/kunde-abloesung.test.js, pruefungen/rb3-kunde-ohne-publish.test.js). */
  kunde: ALLE_RECHTE.filter((r) => !KUNDE_OHNE.includes(r)),
};

export function darf(rolle, recht) {
  const rechte = MATRIX[rolle] || [];
  if (!rechte.includes(recht)) return false;
  /* Derselbe Riegel wie in der Oberfläche: Der Betriebsrat prüft, er ändert
     nicht. Auch dann nicht, wenn ihm jemand versehentlich ein Änderungsrecht
     in die Tabelle schreibt. */
  if (rolle === "betriebsrat" && /\.(edit|approve|assign|publish)/.test(recht)) return false;
  return true;
}
