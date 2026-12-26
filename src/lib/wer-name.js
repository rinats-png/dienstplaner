/* Wer hat es getan: der Name der Person aus der Personalliste des Betriebs, nicht der Name des Zugangs.
   Der Name der Sitzung kommt aus dem Zugang und ist bei vielen Zugängen der Betriebsname; im Verlauf eines Monats und bei der zweiten
   Zustimmung (Korrektur nach Lohnexport) müssen zwei Personen unterscheidbar sein. Rein, ohne Zugriff auf Umgebung oder Uhr. */

/**
 * @param {{personen?: Array<{id: unknown, vorname?: string, nachname?: string}>} | null | undefined} m Betrieb (Personalliste)
 * @param {{personId?: unknown, name?: unknown} | null | undefined} wer Angabe des Servers am Ereignis
 * @returns {string} Name der Person; ohne Treffer der Name des Ereignisses; sonst leer
 */
export function werName(m, wer) {
  if (!wer || typeof wer !== "object") return "";
  if (wer.personId !== null && wer.personId !== undefined && m && Array.isArray(m.personen)) {
    const p = m.personen.find((q) => q && String(q.id) === String(wer.personId));
    const n = p ? [p.vorname, p.nachname].filter((t) => typeof t === "string" && t.trim()).join(" ").trim() : "";
    if (n) return n;
  }
  return typeof wer.name === "string" ? wer.name : "";
}
