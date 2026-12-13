/* Bewusste Abweichung von gepinntem Quelltext (N14-REST, 13.12.2026): src/ansichten/speicherlage.jsx bekommt die Lagen
   „abgewiesen“ und „zuViel“ (reine Daten, kein Markup, kein Stil). Verhalten: pruefungen/speicherfaelle-n14.test.js. */
const NACHTRAG = Object.freeze({
 "src/ansichten/speicherlage.jsx": [
  [
   "  /* N14-REST: eine Absage zum Inhalt (Personalnummer, Startsaldo, ungültiger Wert). Derselbe Stand scheiterte wieder. */\n  abgewiesen: {\n    titel: \"Der Server hat die Änderung nicht angenommen — sie ist nicht gespeichert\",\n    text: \"Gespeichert wurde nichts, auch keine andere Änderung seit dem letzten Speichern. Der Grund steht unten. \"\n      + \"Korrigiere die Angabe — das nächste Speichern nimmt dann alle Änderungen mit. Oder verwirf die nicht gespeicherten \"\n      + \"Änderungen und lade neu; sichere sie vorher bei Bedarf als Datei.\",\n    verwerfen: true,\n  },\n  zuViel: {\n    titel: \"Gerade zu viele Anfragen — die letzten Änderungen sind noch nicht gespeichert\",\n    text: \"Warte einen Moment und sende dann noch einmal. Die Änderungen bleiben in diesem Reiter erhalten.\",\n    nochmal: true,\n  },\n",
   ""
  ],
  [
   "\"stempelStand\", \"ausnahmeZurueck\", \"abgewiesen\"]);",
   "\"stempelStand\", \"ausnahmeZurueck\"]);"
  ]
 ]
});

export function ohneSpeicherfaelle(datei, text) {
  return (NACHTRAG[datei] || []).reduce((t, [neu, alt]) => {
    if (t.split(neu).length !== 2) throw new Error(`Speicherfälle-Nachtrag in ${datei} nicht genau einmal: ${neu.slice(0, 60)}`);
    return t.replace(neu, () => alt);
  }, text);
}
