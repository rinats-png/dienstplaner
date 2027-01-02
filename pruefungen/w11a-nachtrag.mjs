/* ==========================================================================
   Bewusste Abweichung von der Basis der Querschnittszeile (V4-3b Teil 1 und 2):
   W11-A Fehlerbehebung in src/ansichten/handbuch.jsx (ZEILENGLEICH, +0 Zeilen,
   kein Inline-Stil, keine Form-/Farbliterale, kein transition):
     - Suche berücksichtigt auch `a.pruefen` („Woran du merkst, dass es geklappt hat“);
     - Fortschritt zählt nur sichtbare Abschnitte (kein Wert > 100 % nach Modul-Aus);
     - Haken-Schaltfläche trägt `aria-pressed` und den Abschnittstitel im `aria-label`;
     - Trefferliste nutzt stabile Schlüssel `${kapitelId}:${titel}`;
     - Listenmodus markiert das aktive Kapitel (auch bei `offen === null`) mit `type="button"` und `aria-current="true"`.
   Die Rückrechnung nimmt genau diese Stellen wörtlich zurück (je genau einmal, sonst Fehler).
   Verhalten: pruefungen/w11a-zeit-strom-hilfe.test.js.
   ========================================================================== */
export const NACHTRAG_W11A = Object.freeze({
  "src/ansichten/handbuch.jsx": Object.freeze([
    ['      `${a.titel} ${a.text} ${(a.schritte || []).join(" ")} ${a.pruefen || ""} ${a.merke || ""} ${a.kapitel}`',
      '      `${a.titel} ${a.text} ${(a.schritte || []).join(" ")} ${a.merke || ""} ${a.kapitel}`'],
    ["  const erledigtSichtbar = kapitel.reduce((a, x) => a + x.abschnitte.filter((ab) => gelesen.includes(`${x.id}:${ab.titel}`)).length, 0);\n  const anteil = Math.round((erledigtSichtbar / Math.max(1, kapitel.reduce((a, x) => a + x.abschnitte.length, 0))) * 100);",
      "  const anteil = Math.round((gelesen.length /\n    Math.max(1, kapitel.reduce((a, x) => a + x.abschnitte.length, 0))) * 100);"],
    ['            aria-label={`${ok ? "Als ungelesen markieren" : "Als erledigt markieren"}: ${a.titel}`} aria-pressed={ok}',
      '            aria-label={ok ? "Als ungelesen markieren" : "Als erledigt markieren"}'],
    ["          {erledigtSichtbar > 0 && (",
      "          {gelesen.length > 0 && ("],
    ["          : treffer.map((a) => <Abschnitt key={`${a.kapitelId}:${a.titel}`} a={a} kapId={a.kapitelId} kapZiel={a.ziel} />)",
      "          : treffer.map((a, i) => <Abschnitt key={i} a={a} kapId={a.kapitelId} kapZiel={a.ziel} />)"],
    ['              const an = k && x.id === k.id;\n              return (\n                <button type="button" key={x.id} aria-current={an ? "true" : undefined} onClick={() => setOffen(x.id)}',
      "              const an = x.id === offen;\n              return (\n                <button key={x.id} onClick={() => setOffen(x.id)}"],
  ]),
});

/** Nimmt die W11-A-Stellen einer Datei zurück; andere Dateien bleiben unberührt. */
export function ohneW11aNachtrag(datei, text) {
  const liste = NACHTRAG_W11A[datei];
  if (!liste) return text;
  return liste.reduce((t, [neu, alt]) => {
    if (t.split(neu).length !== 2) throw new Error(`W11-A-Nachtrag in ${datei} nicht genau einmal: ${neu.slice(0, 40)}`);
    return t.replace(neu, () => alt);
  }, text);
}
