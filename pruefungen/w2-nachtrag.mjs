/* ==========================================================================
   Bewusste Abweichung von der Basis der Speicherlage (V4-3b, Schnitt eingefroren): W2, Auftrag des Koordinators
   2026-12-03 (W1-Livelauf, Befund 5 „Ruhezeit-Sperre zeigt ‚mit deiner Rolle nicht zulässig‘“).

   Eingefügt ist genau ein Eintrag „regel“ in SPEICHERLAGE (src/ansichten/speicherlage.jsx): reine Daten (Titel, Text,
   verwerfen), kein Markup, kein Stil, keine Attribute. Die Rückrechnung in v4-3b-speicherlage.test.js nimmt ihn
   wörtlich zurück (genau einmal, sonst Fehler) und prüft danach weiter byte-gleich zur Basis.
   Prüfung des Inhalts: pruefungen/w2-regelsperre-meldung.test.js. Getrennt von w8-nachtrag.mjs und
   v4-rahmen-nachtrag.mjs, damit sich die Nachträge der Worker nicht berühren.
   ========================================================================== */

/** [neu, alt] je Datei. */
export const W2_NACHTRAG = Object.freeze({
  "src/ansichten/speicherlage.jsx": Object.freeze([
    ["  /* W2 (W1-Livelauf 2026-12-03, Befund 5): 403 REGEL_SPERRE — eine sperrende Regel, nicht die Rolle. Ein zweiter\n"
      + "     Versuch schickte denselben Stand. Der Grund des Servers steht darunter (Datum und Regel). */\n"
      + "  regel: {\n"
      + "    titel: \"Eine Regel lässt diese Änderung nicht zu — sie ist nicht gespeichert\",\n"
      + "    text: \"Der Server hat die Einteilung geprüft und abgewiesen, weil sie gegen eine sperrende Regel verstößt (etwa die \"\n"
      + "      + \"Ruhezeit nach § 5 ArbZG). Das liegt nicht an deiner Rolle. Gespeichert wurde nichts, auch keine andere Änderung seit \"\n"
      + "      + \"dem letzten Speichern. Plane die Einteilung so um, dass die Regel eingehalten ist — das nächste Speichern nimmt \"\n"
      + "      + \"dann alle Änderungen mit. Sonst: die nicht gespeicherten Änderungen verwerfen und neu laden; vorher bei Bedarf als \"\n"
      + "      + \"Datei sichern.\",\n"
      /* Erststart 12.12.2026: eigener Text der Leiste, wenn der Nachweis nach § 34a fehlt. */
      + "    /* § 34a: „umplanen\" hilft nicht, wenn noch niemand einen Nachweis hat (neuer Betrieb, erste Schichtfolge) — den Weg\n"
      + "       dorthin nennen. Erst verwerfen: Solange die Änderung aussteht, scheitert auch das Speichern der Nachweise. */\n"
      + "    textS34a: \"Der Server hat die Einteilung geprüft und abgewiesen, weil ein Nachweis nach § 34a GewO fehlt. Das liegt \"\n"
      + "      + \"nicht an deiner Rolle. Gespeichert wurde nichts, auch keine andere Änderung seit dem letzten Speichern. So geht es \"\n"
      + "      + \"weiter: zuerst die Änderungen verwerfen und neu laden. Dann erfasst die Leitung unter Team → Nachweise die Nachweise \"\n"
      + "      + \"der betroffenen Personen oder ordnet dort eine Dienstart ohne Bewachung als „Keine Bewachungsaufgabe“ ein. \"\n"
      + "      + \"Danach die Änderung wiederholen.\",\n"
      + "    verwerfen: true,\n"
      + "  },\n",
    ""],
    ["{l.textS34a && String(lage.text || \"\").includes(\"§ 34a\") ? l.textS34a : l.text}</p>", "{l.text}</p>"],
  ]),
});

/** Nimmt die W2-Stellen einer Datei zurück; jede Stelle muss genau einmal vorkommen. */
export function ohneW2Nachtrag(datei, text) {
  let t = text;
  for (const [neu, alt] of W2_NACHTRAG[datei] || []) {
    if (t.split(neu).length !== 2) throw new Error(`W2-Nachtrag in ${datei} nicht genau einmal: ${neu.slice(0, 60)}`);
    t = t.replace(neu, () => alt);
  }
  return t;
}

/* --------------------------------------------------------------------------
   Bewusste Abweichung vom Golden der Ersatzsuche (engine-einsatz-golden.json, Fassung vor WP-I12a): W2, Auftrag des
   Koordinators 2026-12-03 (W1-Livelauf Block 3, Befund 8). ersatzVorschlaege nennt Personen mit imSchichtdienst: false
   „nicht möglich“ mit dem einen Hindernis „nicht im Schichtdienst“; sonst rechnet sie unverändert (Punkte, Gründe, übrige
   Hindernisse). Die Rückrechnung nimmt genau dieses Hindernis bei genau diesen Personen zurück, setzt „möglich“ neu und
   ordnet mit der Sortierung der Ersatzsuche (möglich zuerst, Punkte absteigend, Eingabereihenfolge). Danach muss das
   Ergebnis bit-gleich zum Golden sein — jede andere Änderung fällt weiter auf. Inhalt: pruefungen/w2-schichtdienst-planer.test.js.
   -------------------------------------------------------------------------- */
export const W2_SCHICHTDIENST_HINDERNIS = "nicht im Schichtdienst";

/** Ergebnis von ersatzVorschlaege(m, …) wie vor Befund 8. Wirft, wenn das Hindernis fehlt oder an der falschen Person steht. */
export function ersatzOhneW2Nachtrag(m, liste) {
  const eingabe = new Map(m.personen.map((x, i) => [x, i]));
  const zurueck = liste.map((k) => {
    const soll = k.person.imSchichtdienst === false;
    const n = k.hindernisse.filter((x) => x === W2_SCHICHTDIENST_HINDERNIS).length;
    if (n !== (soll ? 1 : 0)) throw new Error(`W2-Nachtrag: Hindernis bei ${k.person.id} ${n}× (erwartet ${soll ? 1 : 0}×)`);
    if (!soll) return k;
    const hindernisse = k.hindernisse.filter((x) => x !== W2_SCHICHTDIENST_HINDERNIS);
    return { ...k, hindernisse, moeglich: hindernisse.length === 0 };
  });
  return zurueck.sort((a, b) => (a.moeglich !== b.moeglich) ? (a.moeglich ? -1 : 1) : (b.punkte - a.punkte) || (eingabe.get(a.person) - eingabe.get(b.person)));
}
