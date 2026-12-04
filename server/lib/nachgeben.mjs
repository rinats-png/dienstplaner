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

/* --------------------------------------------------------------------------
   W131: Häppchen IN den großen Schleifen (Variante A, Schritt 2)

   Eine Prüfung über den ganzen Bestand ist als Generator geschrieben (`…Schritte`): Sie ruft in ihren Schleifen
   regelmäßig `yield` (ohne Wert) und gibt am Ende ihr Ergebnis mit `return` zurück. Zwei Läufer:
   - `synchron(it)` läuft ohne Pause durch — für alle bisherigen Aufrufer (gleiches Ergebnis, wie vorher).
   - `inHaeppchen(it)` gibt die Ereignisschleife frei, sobald seit der letzten Freigabe HAEPPCHEN_MS vergangen
     sind (nach Zeit, nicht nach Anzahl). Dieselben Schritte in derselben Reihenfolge auf denselben Daten.
   Die Daten gehören der laufenden Anfrage (unter der Raumsperre gelesen bzw. gebaut); niemand sonst ändert sie
   zwischen zwei Häppchen.
   -------------------------------------------------------------------------- */

/** Höchstens so lange am Stück, dann eine Runde der Ereignisschleife frei.
    Gemessen (wp48-messung --abnahme, docs/acc45/TEILPUT-STUFE2.md Abschnitt 6): Ein anderer Betrieb braucht für eine
    Anfrage viele Runden (jede Datei, die er liest, ist eine); jede Runde wartet auf höchstens ein Häppchen. Mit 20 ms
    lag seine längste Antwort bei 400 × 36 bei 4,5 s, mit 1 ms unter 1 s. Die Freigabe selbst kostet Mikrosekunden. */
export const HAEPPCHEN_MS = 1;

/** Wie oft eine Schleife `yield` anbietet: alle TAKT Schritte (Zweierpotenz, billig zu prüfen). */
export const TAKT = 32;

/**
 * Lässt einen Schritte-Generator ohne Pause durchlaufen.
 * @template T @param {Generator<void, T, void>} it @returns {T}
 */
export function synchron(it) {
  let r = it.next();
  while (!r.done) r = it.next();
  return r.value;
}

/**
 * Lässt einen Schritte-Generator laufen und gibt die Ereignisschleife frei, wenn das Zeitbudget am Stück erschöpft ist.
 * @template T @param {Generator<void, T, void>} it @param {{ budgetMs?: number }} [o] @returns {Promise<T>}
 */
export async function inHaeppchen(it, { budgetMs = HAEPPCHEN_MS } = {}) {
  let beginn = performance.now();
  let r = it.next();
  while (!r.done) {
    if (performance.now() - beginn >= budgetMs) {
      await nachgeben();
      beginn = performance.now();
    }
    r = it.next();
  }
  return r.value;
}

/**
 * Für Schleifen in einer async-Funktion (W131): `const weiter = haeppchenUhr(); … await weiter();` gibt die
 * Ereignisschleife frei, sobald seit der letzten Freigabe das Zeitbudget erschöpft ist; sonst geht es ohne Pause weiter.
 * @param {{ budgetMs?: number }} [o] @returns {() => Promise<void>}
 */
export function haeppchenUhr({ budgetMs = HAEPPCHEN_MS } = {}) {
  let beginn = performance.now();
  return async () => {
    if (performance.now() - beginn < budgetMs) return;
    await nachgeben();
    beginn = performance.now();
  };
}
