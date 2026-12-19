/* Bewusste Abweichung von der V4-3b-Basis: Barrierefreiheit (18.12.2026) — nach einer abgewiesenen Anmeldung kehrt der Fokus ins Codefeld
   zurück (der Knopf ist während der Prüfung gesperrt und verlöre ihn sonst an die Seite). Nur Verhalten, keine Gestalt; die Rückrechnung
   entfernt den Block wörtlich (genau einmal, sonst Fehler). Prüfung des Verhaltens: e2e/a11y-hauptansichten.spec.mjs. */
const NACHTRAG = [
  ["        /* Der Knopf war während der Prüfung gesperrt und verliert dabei den Fokus: nach einer Abweisung zurück ins Codefeld (Wiederholen ohne Maus). */\n        if (!lage.codeFeld) setTimeout(() => { const feld = document.getElementById(\"code\"); if (feld) feld.focus(); }, 0);\n", ""],
];
export const ohneAnmeldefokus1218 = (datei, t) => (datei !== "src/main.jsx" ? t : NACHTRAG.reduce((x, [neu, alt]) => {
  if (x.split(neu).length !== 2) throw new Error(`Nachtrag Anmeldefokus in ${datei} nicht genau einmal`);
  return x.replace(neu, () => alt);
}, t));
