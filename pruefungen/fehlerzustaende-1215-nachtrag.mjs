/* Bewusste Abweichung von gepinntem Quelltext (Stabilisierung 15.12.2026, Betreiberentscheidung 3 „Verständlicher
   Fehlerzustand“): src/ansichten/speicherlage.jsx bekommt die Lagen „sperre“ (503 mit Erklärung des Servers) und
   „monatAbgeschlossen“ (403 MONAT_ABGESCHLOSSEN) — reine Daten, kein Markup, kein Stil, keine neue Ansicht — und nimmt die
   zweite in ABSAGE_ARTEN auf. Die Rückrechnung nimmt genau diese Stellen wörtlich zurück (je genau einmal, sonst Fehler).
   Verhalten: pruefungen/fehlerzustaende-ui-1215.test.js. Diese Stelle ist die jüngste; sie wird vor den älteren zurückgenommen. */
const NACHTRAG = Object.freeze({
  "src/ansichten/speicherlage.jsx": [
    [
      "  /* Stabilisierung 15.12.2026 (Betreiberentscheidung 3): 503 mit Erklärung des Servers — Sperre des Widerrufstands, nicht\n     lesbarer Bestand, zu großer Betrieb. Kein „Fehler auf der Gegenseite“ und kein „zweiter Versuch hilft oft“: Ob er\n     hilft, sagt der Grund darunter. */\n  sperre: {\n    titel: \"Der Server hat die Änderung nicht angenommen — sie ist noch nicht gespeichert\",\n    text: \"Der Server ist erreichbar, kann diese Änderung aber gerade nicht entgegennehmen. Es wurde nichts gespeichert, auch \"\n      + \"keine andere Änderung seit dem letzten Speichern; die Änderungen bleiben in diesem Reiter erhalten. Der Grund steht \"\n      + \"unten, und mit ihm, ob ein neuer Versuch hilft. Bleibt es dabei, sichere die Arbeit als Datei und verständige die \"\n      + \"Betriebsleitung bzw. den Betreiber.\",\n    nochmal: true,\n  },\n  /* Stabilisierung 15.12.2026: 403 MONAT_ABGESCHLOSSEN — der Monat ist abgeschlossen, nicht die Rolle fehlt. */\n  monatAbgeschlossen: {\n    titel: \"Der Monat ist abgeschlossen — die Änderung ist nicht gespeichert\",\n    text: \"Die Änderung betrifft Zeiten oder Stempel eines abgeschlossenen Monats. Das liegt nicht an deiner Rolle: Ein \"\n      + \"abgeschlossener Monat bleibt, wie er ist, bis die Leitung ihn wieder öffnet. Gespeichert wurde nichts, auch keine \"\n      + \"andere Änderung seit dem letzten Speichern. Der Grund steht unten. Die nicht gespeicherten Änderungen verwerfen und \"\n      + \"neu laden; vorher bei Bedarf als Datei sichern.\",\n    verwerfen: true,\n  },\n",
      "",
    ],
    [
      "\"stempelStand\", \"ausnahmeZurueck\", \"abgewiesen\", \"monatAbgeschlossen\"]);",
      "\"stempelStand\", \"ausnahmeZurueck\", \"abgewiesen\"]);",
    ],
  ],
});

export function ohneFehlerzustaende1215(datei, text) {
  return (NACHTRAG[datei] || []).reduce((t, [neu, alt]) => {
    if (t.split(neu).length !== 2) throw new Error(`Nachtrag Fehlerzustände 15.12. in ${datei} nicht genau einmal: ${neu.slice(0, 60)}`);
    return t.replace(neu, () => alt);
  }, text);
}
