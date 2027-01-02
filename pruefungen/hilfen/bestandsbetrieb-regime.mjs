/* ==========================================================================
   NUR FÜR PRÜFUNGEN — einen Betrieb in den Zustand „vor A-3 angelegt“ versetzen

   Ein Bestandsbetrieb (angelegt vor PR #281) hat weder die Regime-Marke
   `erstleitung-regime:<raum>:<mandantId>` in der Ablage noch den Eintrag
   `regime` im Widerrufbuch (Kopplung E-M6 × #281, Review C1). Prüfungen, die
   einen solchen Betrieb über den heutigen Anlageweg erzeugen, entfernen
   deshalb BEIDES: die Marke (Aufrufer) und hier den Bucheintrag. Das Buch wird
   mit dem Pfeffer des Prüfprozesses neu gesiegelt (derselbe wie der des
   Servers). Produktionscode kennt keinen solchen Weg — das Buch wird dort nur
   fortgeschrieben.

   P0 (Rücksprung des Widerrufstands): Ein Buch, das WENIGER trägt, als der Server
   gesehen oder als Höchststand vermerkt hat, ist ein Rücksprung und sperrt alles
   (fail-closed). Ein Bestandsbetrieb stammt aus der Zeit vor A-3 und damit auch
   vor P0: Dort gab es weder den Eintrag noch einen Höchststand. Deshalb gilt:
     - nur bei GESTOPPTEM Server aufrufen (der laufende hat das Buch schon gesehen),
     - der Höchststand (Ablage und Spiegel im Zustand) wird mit entfernt — wie bei
       einer Ablage, die vor P0 entstand (Start: nur Hinweis, keine Sperre).
   ========================================================================== */

/**
 * @param {string} raum
 * @param {string[]} ids  Betriebskennungen
 */
export async function regimeAusBuchEntfernen(raum, ids) {
  const W = await import("../../server/lib/widerrufbuch.mjs");
  const { zustandsVerzeichnis } = await import("../../server/lib/schluesselepoche.mjs");
  const verz = zustandsVerzeichnis();
  const b = await W.buchLesen(verz);
  if (!b) return;
  for (const id of ids) delete b.regime[W.betriebsKennung(raum, id)];
  await W.buchSchreiben(verz, b);
  W.widerrufbuchVergessen();
  /* Stand vor P0: kein Höchststand (Ablage und Spiegel). */
  const { HOECHSTSTAND } = await import("../../server/lib/widerrufbuchsicherung.mjs");
  const { HOECHST_SPIEGEL } = await import("../../server/lib/widerrufstand.mjs");
  const { getStore } = await import("../../server/lib/ablage.mjs");
  const { rm } = await import("node:fs/promises");
  const path = await import("node:path");
  await getStore({ name: "centric", consistency: "strong" }).delete(HOECHSTSTAND);
  await rm(path.join(verz, HOECHST_SPIEGEL), { force: true });
}
