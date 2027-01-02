/* Gemeinsamer Selektor für Betriebe in eigenen Datenräumen (über „Neuer Mandant“ angelegt,
   in `db.protokoll[].datenraum` vermerkt; siehe src/app/aktionen/planung.js).

   Bewusst getrennt von `db.mandanten`: Die Live-Vertrags- und Betriebsdaten liegen isoliert
   im jeweiligen Datenraum (`r-…`), nicht im Stammbestand des Betreibers. Deshalb zählen diese
   Vermerke NICHT in MRR-Kennzahlen, `rechnungslauf`, `BetreiberDetail` oder `Pakete`.
   Sie werden nur dedupliziert in der Anzeige `EigeneDatenraeume` sowie in zentral bzw.
   raumübergreifend arbeitenden Betreiber-Auswahlen ergänzt (`ZahlungsstatusKarte`,
   `BetreiberRabatte`, `Einrichtungszugriff`). */

/**
 * Liest alle gültigen `datenraum`-Vermerke aus `protokoll`, neueste zuerst,
 * dedupliziert nach `raum`.
 * @param {any} protokoll
 * @returns {Array<{ id?: string, name?: string, branche?: string, raum: string, angelegt?: string, zugaenge?: number, tarif?: string }>}
 */
export function eigeneDatenraeumeAusProtokoll(protokoll) {
  if (!Array.isArray(protokoll)) return [];
  const gesehen = new Set();
  const aus = [];
  for (const p of protokoll) {
    const d = p && typeof p === "object" ? p.datenraum : null;
    if (!d || typeof d !== "object") continue;
    const raum = typeof d.raum === "string" ? d.raum.trim() : "";
    if (!raum || gesehen.has(raum)) continue;
    gesehen.add(raum);
    aus.push({ ...d, raum });
  }
  return aus;
}

/**
 * Führt `db.mandanten` und `eigeneDatenraeume` aus `db.protokoll` für Betreiber-Auswahllisten
 * zusammen (Bestand zuerst, keine Duplikate, keine erfundenen Tarif- oder Statuswerte).
 * - Standard (`mitRaumSchluessel: false`): dedupliziert nach `id` (für zentrale Endpunkte
 *   wie `/api/zahlungsstatus` und `/api/rabatte`).
 * - Mit `mitRaumSchluessel: true`: dedupliziert nach `(raum, id)` (für raumgebundene
 *   Endpunkte wie `/api/einrichtungszugriff/anfragen`).
 * @param {any} db
 * @param {{ mitRaumSchluessel?: boolean }} [opt]
 * @returns {Array<{ id: string, name: string, tarif?: string, raum?: string, eigenerDatenraum: boolean }>}
 */
export function betreiberMandantenAuswahl(db, { mitRaumSchluessel = false } = {}) {
  const bestand = db && Array.isArray(db.mandanten) ? db.mandanten : [];
  const gesehen = new Set();
  const aus = [];
  const schluessel = (id, raum) => (mitRaumSchluessel ? `${raum || ""}\0${id}` : id);

  for (const m of bestand) {
    if (!m || typeof m !== "object" || typeof m.id !== "string") continue;
    const id = m.id.trim();
    if (!id) continue;
    const raum = typeof m.raum === "string" && m.raum.trim() ? m.raum.trim() : undefined;
    const k = schluessel(id, raum);
    if (gesehen.has(k)) continue;
    gesehen.add(k);
    aus.push({
      ...m,
      id,
      name: typeof m.name === "string" && m.name.trim() ? m.name : id,
      ...(raum ? { raum } : {}),
      eigenerDatenraum: false,
    });
  }

  for (const r of eigeneDatenraeumeAusProtokoll(db && db.protokoll)) {
    if (typeof r.id !== "string") continue;
    const id = r.id.trim();
    if (!id) continue;
    const k = schluessel(id, r.raum);
    if (gesehen.has(k)) continue;
    gesehen.add(k);
    aus.push({
      id,
      name: typeof r.name === "string" && r.name.trim() ? r.name : id,
      ...(typeof r.tarif === "string" && r.tarif.trim() ? { tarif: r.tarif.trim() } : {}),
      raum: r.raum,
      eigenerDatenraum: true,
    });
  }

  return aus;
}
