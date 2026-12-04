/* ==========================================================================
   NACHGEBEN — die Ereignisschleife an einer Phasengrenze freigeben (W128)

   Die Schreibkette in daten.mjs arbeitet unter der Raumsperre über den ganzen
   Bestand (Lesen, Stempelprüfung, Zusammenführen, Stempelsicherung, Gestalt,
   Zerlegen). Ohne Freigabe lief das bis zum ersten echten I/O als ein Block,
   und jeder andere Betrieb im Prozess wartete (docs/acc45/TEILPUT-STUFE2.md:
   bis 6 s bei 400 × 36). `await nachgeben()` zwischen den Phasen lässt
   andere Anfragen dazwischen laufen.

   Am Ergebnis ändert das nichts: Dieselben Funktionen laufen in derselben
   Reihenfolge auf denselben Daten. Nebenläufig wird dadurch nichts Neues
   möglich: Die Arbeit hält die Raumsperre (raumsperre.mjs) über Lesen,
   Prüfen und Schreiben; jeder Schreiber desselben Raums wartet in der Reihe,
   Leser sehen den gespeicherten Stand. Die Kette hatte schon vorher echte
   `await`s (Ablage, Protokoll) unter derselben Sperre.

   Ein `await` auf ein erfülltes Versprechen genügt nicht: Es läuft als
   Mikrotask weiter, bevor I/O und Zeitgeber drankommen. setImmediate gibt
   eine Runde der Ereignisschleife frei. Der Kontext der Raumsperre
   (AsyncLocalStorage) bleibt dabei erhalten.
   ========================================================================== */

/** Gibt die Ereignisschleife für eine Runde frei (setImmediate). */
export function nachgeben() {
  return new Promise((weiter) => setImmediate(weiter));
}
