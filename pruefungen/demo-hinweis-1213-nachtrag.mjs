/* Bewusste Abweichung von der V4-3b-Basis: Betreiberentscheidung 13.12. (2A) — „Daten sind erfunden“ steht nur noch bei den
   Testzugängen. Die Rückrechnung schiebt den Absatz wörtlich an seine alte Stelle (jede Stelle genau einmal, sonst Fehler).
   Prüfung des Verhaltens: e2e/zugangstoer-weg-ins-konto.spec.mjs. */
const NACHTRAG = [
  ["              Ich habe einen Zugangscode\n            </button>\n\n            {/* Nur bei den Testzugängen: Codefeld und Konto-Anmeldung dienen auch Kunden. Die Bedingung hängt\n                allein an der öffentlichen Demoliste, nie an einem eingegebenen Code oder Konto. */}\n            <p style={{ fontSize: 12.5, color: C.dim, lineHeight: 1.6, marginTop: 24, maxWidth: 520 }}>\n              Die Daten sind erfunden — Namen und Dienstpläne sind erzeugt, keine echten Personen.\n              Bitte auch keine echten Personaldaten eingeben.\n            </p>\n", "              Ich habe einen Zugangscode\n            </button>\n"],
  ["        {/* WP-18: Einladung der Organisationsleitung einlösen", "        <p style={{ fontSize: 12.5, color: C.dim, lineHeight: 1.6, marginTop: 32, maxWidth: 520 }}>\n          Die Daten sind erfunden — Namen und Dienstpläne sind erzeugt, keine echten Personen.\n          Bitte auch keine echten Personaldaten eingeben.\n        </p>\n        {/* WP-18: Einladung der Organisationsleitung einlösen"],
];
export const ohneDemoHinweis1213 = (datei, t) => (datei !== "src/main.jsx" ? t : NACHTRAG.reduce((x, [neu, alt]) => {
  if (x.split(neu).length !== 2) throw new Error(`Nachtrag 2A in ${datei} nicht genau einmal: ${neu.slice(0, 60)}`);
  return x.replace(neu, () => alt);
}, t));
