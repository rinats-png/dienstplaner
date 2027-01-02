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
 * @param {string|number|undefined} anfrage @param {string|number} pid für den Dateinamen (wie der Server)
 * @param {{melde: (t: string) => void, setAusgabe?: (a: any) => void}} o
 * @returns {Promise<boolean>} ob der Browser den Download angenommen hat
 */
export async function auskunftVomServer(anfrage, pid, { melde, setAusgabe }) {
  // Auch eine bereits abgesendete Anfrage kann nach einem Sitzungswechsel noch mit 200 enden.
  const sitzung = SP.sitzungsToken();
  const { inhaber, person, betrieb, rolle } = SP.zugangsdaten() || {};
  const aktuell = () => {
    const jetzt = SP.zugangsdaten();
    return SP.angemeldet() && SP.sitzungsToken() === sitzung && jetzt?.inhaber === inhaber
      && jetzt?.person === person && jetzt?.betrieb === betrieb && jetzt?.rolle === rolle;
  };
  const id = (wert) => (typeof wert === "string" || typeof wert === "number") ? String(wert) : "";
  const ziel = id(pid);
  if (!ziel || (anfrage !== undefined && id(anfrage) !== ziel) || !aktuell()) {
    melde("Bitte die Person und die aktuelle Anmeldung prüfen.");
    return false;
  }
  let d;
  try { d = await SP.auskunft(anfrage === undefined ? undefined : ziel); }
  catch (e) {
    if (aktuell()) melde(String((e && e.message) || "Die Auskunft wurde nicht erstellt."));
    return false;
  }
  if (!aktuell()) return false;
  if (d?.format !== "centric-auskunft" || d.fehler || id(d.person?.id) !== ziel
      || (anfrage === undefined && d.umfang !== undefined && d.umfang !== "selbst")) {
    melde("Die Antwort passt nicht zur angeforderten Auskunft. Bitte die Ansicht neu laden.");
    return false;
  }
  let inhalt;
  try { inhalt = JSON.stringify(d, null, 2); }
  catch {
    melde("Die Auskunft ließ sich nicht als Datei aufbereiten.");
    return false;
  }
  const name = `auskunft-${ziel.replace(/[^A-Za-z0-9_-]/g, "_")}-${heute()}.json`;
  if (lade(name, inhalt, "application/json;charset=utf-8")) {
    melde("Auskunft erstellt.");
    return true;
  }
  if (typeof setAusgabe === "function") setAusgabe({ titel: "Datenauskunft", inhalt });
  else melde("Die Datei ließ sich nicht speichern.");
  return false;
}
