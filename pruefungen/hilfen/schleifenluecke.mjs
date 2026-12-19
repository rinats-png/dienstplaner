/* Größte Lücke der Ereignisschleife, gemessen so, dass fremde Last das Ergebnis nicht bestimmt.

   Die Aussage der Häppchen-Prüfungen ist: Der Code rechnet nie länger als G am Stück. Die reine Wanduhr misst zusätzlich
   die Zeit, in der der Prozess nicht an der Reihe war (volle Kerne, CI-Läufer). Deshalb zählt je Lücke das Kleinere aus
   Wanduhr und Rechenzeit DIESES Threads: Blockierendes Rechnen verbraucht Rechenzeit, Verdrängung nicht. Gegen Ausreißer
   (Speicherbereinigung, halbierte Kerne) wird bis zu `versuche`-mal wiederholt; ein echter Block tritt in jedem Lauf auf.
   Nicht erfasst: synchrones Warten ohne Rechenzeit (die Schreibkette wartet nur asynchron). */
import { readFileSync } from "node:fs";

/** Rechenzeit dieses Threads in ms; null, wenn die Plattform keine liefert (dann zählt nur die Wanduhr). */
export function rechenzeitMs() {
  if (typeof process.threadCpuUsage === "function") {
    const { user, system } = process.threadCpuUsage();
    return (user + system) / 1000;
  }
  try { return Number(readFileSync("/proc/thread-self/schedstat", "utf8").split(" ")[0]) / 1e6; }
  catch { return null; }
}

/** Misst ab Aufruf; `ende()` liefert die größte Lücke in ms. */
export function lueckenMesser() {
  let groesste = 0, laeuft = true, wand = performance.now(), cpu = rechenzeitMs();
  const nimm = () => {
    const w = performance.now(), c = rechenzeitMs();
    groesste = Math.max(groesste, c === null ? w - wand : Math.min(w - wand, c - cpu));
    wand = w; cpu = c;
  };
  const tick = () => { if (!laeuft) return; nimm(); setImmediate(tick); };
  setImmediate(tick);
  return { ende() { nimm(); laeuft = false; return groesste; } };
}

/** Wiederholt `lauf(i)` (liefert die größte Lücke), bis ein Wert unter `grenze` liegt; liefert den kleinsten. */
export async function kleinsteLuecke(grenze, lauf, versuche = 5) {
  let kleinste = Infinity;
  for (let i = 0; i < versuche && !(kleinste < grenze); i++) kleinste = Math.min(kleinste, await lauf(i));
  return kleinste;
}
