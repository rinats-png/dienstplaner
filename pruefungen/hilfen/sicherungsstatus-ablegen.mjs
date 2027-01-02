/* ==========================================================================
   Prüfhilfe: die Statusbereitstellung des Sicherungsjobs, wie sie der Host im Betrieb ablegt
   (gesiegelte Projektion des Jobstatus samt beglaubigten Kopien der Bücher, server/lib/sicherungsstatus.mjs).
   In der Auslieferung (NODE_ENV=production) zählt eine Statuskopie nur so; ein ungesiegelter Ordner wäre keine.
   Synthetische Werte; die Zeit stammt aus der Systemuhr der Prüfung (Status „eben gelaufen“).
   ========================================================================== */
// zeit-ok: der Status gilt als „eben gelaufen“; geprüft wird gegen die echte Uhr des gestarteten Servers, nicht gegen ein Tagesdatum.
import { writeFile } from "node:fs/promises";
import path from "node:path";

/**
 * @param {{ziel: string, buecher: string, namen: string[], pfeffer?: string}} o
 *   ziel: Statusordner (wird angelegt) · buecher: Ordner mit den Büchern, deren Kopie beglaubigt wird · namen: Dateinamen der Bücher
 * @returns {Promise<string>} Pfad der Statusdatei (Wert von CENTRIC_WIDERRUFBUCH_SICHERUNG_STATUS)
 */
export async function statusAblegen({ ziel, buecher, namen, pfeffer = process.env.CENTRIC_PFEFFER }) {
  const SS = await import("../../server/lib/sicherungsstatus.mjs");
  const jetzt = new Date().toISOString().replace(/\.\d+Z$/, "Z");
  const roh = path.join(ziel, "roh-status.json");
  await writeFile(roh, JSON.stringify({ art: "widerrufbuch", zeit: jetzt, ergebnis: "ok", schritt: "fertig", code: 0, letzte_erfolgreiche: jetzt,
    snapshot_id: "a".repeat(64), snapshots: 1, buecher: namen.length, fehlend: 0, nachweis: "check+liste+rueckholung+siegel",
    repo: "0123456789abcdef", getrennt: "repo+passwort" }));
  await SS.veroeffentlichen({ art: "widerrufbuch", eingabe: roh, ziel, kopien: buecher, buecher: namen, pfeffer });
  return path.join(ziel, "widerrufbuch-status.json");
}
