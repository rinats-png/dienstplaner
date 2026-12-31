/* Diagnosehilfe für V4-3b-Querschnittsmessungen (nur bei Abweichung aufgerufen).
   Ändert oder lockert KEINE Prüfung — liefert lediglich eine klare deutsche
   Fehlermeldung mit Netto-Zeilendelta und je geänderter Datei der Zeile den
   exakten Delta-Werten (via git diff --numstat, falls Git verfügbar). */
import { execFileSync } from "node:child_process";
import { hauptansicht } from "../werkzeug/v4-inventar.mjs";

/**
 * Erzeugt eine kompakte Delta-Diagnose für eine verfehlte V4-3b-Zeilenzahl.
 * @param {{ eintraege: Array<{ datei: string, zeilen: number, formLiterale: number, rgb: number, hex: number, inlineStil: number, dialog: number }> }} inv
 * @param {string} zeile
 * @param {number} sollZeilen
 * @param {string} wurzel
 * @param {string} [vergleichsRef]
 */
export function zeilenDeltaMeldung(inv, zeile, sollZeilen, wurzel, vergleichsRef = "HEAD") {
  const dateien = inv.eintraege
    .filter((x) => hauptansicht(x) === zeile)
    .sort((a, b) => a.datei.localeCompare(b.datei));
  const istZeilen = dateien.reduce((sum, x) => sum + x.zeilen, 0);
  const delta = istZeilen - sollZeilen;
  const vorzeichen = delta >= 0 ? `+${delta}` : String(delta);
  const teile = [
    `V4-3b „${zeile}“: Zeilen-Soll ${sollZeilen}, Ist ${istZeilen} (Delta ${vorzeichen}).`,
    `Hinweis: Dieser Pin schützt den V4-3b-Umfangsvertrag (Scope Tracking) — vor Anpassung Delta pro Datei prüfen und Kommentar aktualisieren.`,
  ];

  const zeilenSet = new Set(dateien.map((x) => x.datei));
  const numstat = new Map();
  if (wurzel) {
    try {
      const aus = execFileSync("git", ["-c", "gc.auto=0", "diff", "--numstat", vergleichsRef], {
        cwd: wurzel,
        encoding: "utf8",
        stdio: ["ignore", "pipe", "ignore"],
      });
      for (const line of aus.split(/\r?\n/)) {
        if (!line.trim()) continue;
        const [ins, del, pfad] = line.split("\t");
        if (!pfad || !zeilenSet.has(pfad)) continue;
        const plus = Number(ins);
        const minus = Number(del);
        if (Number.isFinite(plus) && Number.isFinite(minus)) {
          numstat.set(pfad, { plus, minus, netto: plus - minus });
        }
      }
    } catch {
      /* Ohne Git-Kontext bleibt die Dateiliste unten weiterhin aussagekräftig. */
    }
  }

  if (numstat.size > 0) {
    teile.push("Geänderte Dateien in dieser Zeile (gegen " + vergleichsRef + "):");
    for (const [pfad, d] of numstat) {
      const vz = d.netto >= 0 ? `+${d.netto}` : String(d.netto);
      teile.push(`  - ${pfad}: ${vz} Z. (+${d.plus}/-${d.minus})`);
    }
  } else {
    teile.push(`Dateien in dieser Zeile (${dateien.length}, größte zuerst):`);
    for (const x of [...dateien].sort((a, b) => b.zeilen - a.zeilen).slice(0, 8)) {
      teile.push(`  - ${x.datei}: ${x.zeilen} Z. (form=${x.formLiterale}, farb=${x.rgb + x.hex}, inline=${x.inlineStil}, dialog=${x.dialog})`);
    }
  }
  return teile.join("\n");
}
