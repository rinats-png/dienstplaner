/* ==========================================================================
   Bewusste Abweichung von gepinnten UI-Dateien: Rückgabe des Fokus an einen ersetzten Auslöser (Bedienbarkeitsmessung 17.12.2026,
   e2e/bedienbarkeit-messung.spec.mjs, D1).
   - src/ui/dialogfokus.js: merkeStelle/ersatzFokus; useDialogFokus gibt den Fokus an dieselbe Stelle oder das oberste offene Blatt,
     wenn der Auslöser fehlt, ersetzt, gesperrt oder der body war (der Plan-Nachtrag öffnet sich erst nach der Antwort des Servers;
     „Raus“ der Karte war dann schon neu gezeichnet, der Fokus fiel beim Schließen auf die Seite).
   - src/ui/leisten.jsx: Sheet nutzt dasselbe, wenn die Zelle des Plans nach einer Änderung ersetzt wurde.
   Kein Radius, keine Farbe, kein Inline-Stil. Die Rückrechnung nimmt genau diese Stellen wörtlich zurück (jede genau einmal,
   sonst Fehler) und prüft danach weiter byte-gleich zur Basis. Verhalten: pruefungen/bedienbarkeit-messung.test.js.
   ========================================================================== */
export const NACHTRAG_BEDIENBARKEIT = Object.freeze({
  "src/ui/dialogfokus.js": Object.freeze([
    ["/* Wird der Auslöser beim Neuzeichnen ersetzt (die Zelle eines Plans nach einer Änderung, die Karte nach „Raus“), fiele der Fokus beim\n   Schließen auf die Seite. Gemerkt wird deshalb die Stelle (Eltern und Platz); ersatzweise bekommt das oberste noch offene Blatt den Fokus. */\nexport function merkeStelle(e) {\n  const eltern = e && e !== document.body && e.parentElement;\n  return eltern ? { eltern, platz: [...eltern.children].indexOf(e), tag: e.tagName } : null;\n}\nexport function ersatzFokus(spur, knoten) {\n  const gleichstelle = spur && spur.eltern.isConnected ? spur.eltern.children[spur.platz] : null;\n  const blaetter = [...document.querySelectorAll('[aria-modal=\"true\"][tabindex=\"-1\"], [aria-modal=\"true\"] [tabindex=\"-1\"]')]\n    .filter((x) => x.isConnected && !(knoten && (knoten === x || knoten.contains(x))));\n  const kandidaten = [gleichstelle && gleichstelle.tagName === spur.tag ? gleichstelle : null, blaetter.pop()];\n  for (const k of kandidaten) {\n    if (!k || typeof k.focus !== \"function\") continue;\n    k.focus({ preventScroll: true });\n    if (document.activeElement === k) return;\n  }\n}\n\n", ""],
    ["    const spur = merkeStelle(vorher);\n", ""],
    ["      /* Der Auslöser war schon beim Öffnen weg (Fokus am body, etwa nach einer Rückfrage des Servers), ersetzt oder gesperrt: ein Ersatz. */\n      if (!vorher || vorher === document.body || document.activeElement !== vorher) ersatzFokus(spur, knoten);\n", ""],
  ]),
  "src/ui/leisten.jsx": Object.freeze([
    ["import { useVerwerfSchutz, merkeStelle, ersatzFokus } from \"./dialogfokus.js\";\n", "import { useVerwerfSchutz } from \"./dialogfokus.js\";\n"],
    ["  const spurVorher = useRef(null);\n  if (open && !warOffen.current && typeof document !== \"undefined\") { vorher.current = document.activeElement; spurVorher.current = merkeStelle(vorher.current); }\n", "  if (open && !warOffen.current && typeof document !== \"undefined\") vorher.current = document.activeElement;\n"],
    ["      if (!z || z === document.body || document.activeElement !== z) ersatzFokus(spurVorher.current, knoten);   // der Auslöser wurde beim Neuzeichnen ersetzt: gleiche Stelle, sonst das oberste offene Blatt\n", ""],
  ]),
});

export function ohneBedienbarkeit(datei, text) {
  return (NACHTRAG_BEDIENBARKEIT[datei] || []).reduce((t, [neu, alt]) => {
    if (t.split(neu).length !== 2) throw new Error(`Bedienbarkeit-Nachtrag in ${datei} nicht genau einmal: ${neu.slice(0, 60)}`);
    return t.replace(neu, () => alt);
  }, text);
}
