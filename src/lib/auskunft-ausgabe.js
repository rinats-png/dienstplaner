/* W5 (Exportwege, 2026-12-03): Auskunft nach Art. 15 in der Oberfläche — vom Server (GET /api/auskunft,
   server/lib/auskunft.mjs), nicht aus dem Bestand im Browser. Der Server liefert sie vollständig (Stempel mit Ortsbefund,
   Markierungen, eingefrorenes Ist, Konto, Protokoll der eigenen Vorgänge, Empfänger) und protokolliert jede Auskunft der
   Leitung so, dass die Person sie in ihrer eigenen wiederfindet (Art. 15 Abs. 1 lit. c). Vorher baute die Oberfläche
   zwei eigene, unvollständige Fassungen (Text der Leitung, JSON der Person) ohne Protokoll. */
import * as SP from "../speicher.js";
import { lade } from "./download.js";
import { heute } from "./datum.js";

/**
 * Auskunft holen und als JSON-Datei ausgeben. `anfrage`: Personenkennung (Leitung über eine Person des eigenen
 * Betriebs) oder `undefined` (die eigene Person der Sitzung). Lehnt der Server ab, gibt es keine Datei, nur seinen Grund.
 * @param {string|undefined} anfrage @param {string} pid für den Dateinamen (wie der Server)
 * @param {{melde: (t: string) => void, setAusgabe?: (a: any) => void}} o
 * @returns {Promise<boolean>} ob eine Datei entstand
 */
export async function auskunftVomServer(anfrage, pid, { melde, setAusgabe }) {
  let d;
  try { d = await SP.auskunft(anfrage); }
  catch (e) { melde(String((e && e.message) || "Die Auskunft wurde nicht erstellt.")); return false; }
  const inhalt = JSON.stringify(d, null, 2);
  const name = `auskunft-${String(pid).replace(/[^A-Za-z0-9_-]/g, "_")}-${heute()}.json`;
  if (lade(name, inhalt, "application/json;charset=utf-8")) melde("Auskunft erstellt.");
  else if (setAusgabe) setAusgabe({ titel: "Datenauskunft", inhalt });
  else melde("Die Datei ließ sich nicht speichern.");
  return true;
}
