import { berlinZeitpunkt } from "./zeiterfassung.mjs";

export const bereiche = Object.freeze({
  plattform: "Plattform", zugang: "Anmeldung und Zugriff", planen: "Pläne erstellen und bearbeiten",
  lesen: "Veröffentlichte Pläne ansehen", zeit: "Arbeitszeiterfassung", daten: "Betriebsdaten speichern und abrufen",
  personal: "Personal und Abwesenheiten", ki: "Optionale KI",
});
const minute = 60000;
const mitternacht = (tag) => berlinZeitpunkt(tag, "00:00");
const folgetag = (tag) => new Date(Date.parse(tag) + 86400000).toISOString().slice(0, 10);
export const kern = (e) => e.bereiche.some((b) => b !== "ki");
export const vorlauf = 48 * 60 * minute;
export const angezeigt = (e) => ["wartung", "sicherheit", "stoerung"].includes(e.art) && !e.absage && !e.abschluss;
export const sicht = ({ id, art, bereiche: ids, von, bis, beginn, abschluss, absage, aktualisiert }) =>
  ({ id, art, funktionen: ids.map((b) => bereiche[b]), von, bis, beginn, abschluss, absage, aktualisiert });

// Halboffene Intervalle in UTC, Grenzen in Berlin. Nur bestätigte Beobachtungen
// belegen Verfügbarkeit. Auch ein grüner Einzelping schließt keine Messlücke.
export function jahresstand(v, ereignisse, jahr, jetzt, intern) {
  if (!v.vertragsbeginn || v.status === "testbetrieb") return null;
  const grenzen = Array.from({ length: 13 }, (_, i) =>
    mitternacht(i === 12 ? (jahr + 1) + "-01-01" : jahr + "-" + String(i + 1).padStart(2, "0") + "-01"));
  const von = Math.max(grenzen[0], mitternacht(v.vertragsbeginn));
  const bis = Math.min(grenzen[12], jetzt, v.vertragsendeAm ? mitternacht(folgetag(v.vertragsendeAm)) : Infinity);
  if (!(bis > von)) return null;
  const punkte = new Map();
  function punkt(t, spalte, wert) {
    if (!punkte.has(t)) punkte.set(t, { fehler: 0, geplant: 0, kunde: 0, gemessen: 0 });
    punkte.get(t)[spalte] += wert;
  }
  function intervall(a, b, spalte) {
    a = Math.max(a, von);
    b = Math.min(b, bis);
    if (b > a) {
      punkt(a, spalte, 1);
      punkt(b, spalte, -1);
    }
  }
  const monate = grenzen.slice(0, 12).map((t, i) => ({
    monat: i + 1, geplant: 0, ausgenommen: 0, ausfall: 0, unbekannt: 0, kundenursache: 0,
  }));
  for (const t of [von, bis, ...grenzen]) if (t >= von && t <= bis) punkt(t, "gemessen", 0);
  for (const e of ereignisse) {
    if (e.absage || !kern(e)) continue;
    if (e.art === "messung") intervall(e.von, e.bis, "gemessen");
    else if (e.art === "kunde" && e.beleg) intervall(e.von, e.bis, "kunde");
    else for (const lauf of e.ausfaelle) {
      const ende = lauf.bis ?? jetzt;
      // Nur angekündigte Minuten innerhalb des Fensters sind abzugsfähig.
      if (e.art === "wartung" && e.angekuendigt && e.von - e.angekuendigt >= vorlauf) {
        intervall(lauf.von, Math.min(ende, e.von), "fehler");
        intervall(Math.max(lauf.von, e.von), Math.min(ende, e.planEnde), "geplant");
        intervall(Math.max(lauf.von, e.planEnde), ende, "fehler");
      } else intervall(lauf.von, ende, "fehler");
    }
  }
  const aktiv = { fehler: 0, geplant: 0, kunde: 0, gemessen: 0 };
  let links = von, i = 0;
  for (const rechts of [...punkte.keys()].sort((a, b) => a - b)) {
    while (i < 11 && links >= grenzen[i + 1]) i++;
    const m = monate[i], dauer = rechts - links;
    if (aktiv.fehler) m.ausfall += dauer;
    else if (aktiv.geplant) {
      const frei = Math.min(dauer, 240 * minute - m.ausgenommen);
      m.geplant += dauer;
      m.ausgenommen += frei;
      m.ausfall += dauer - frei;
    } else if (aktiv.kunde) m.kundenursache += dauer;
    else if (!aktiv.gemessen) m.unbekannt += dauer;
    for (const k of Object.keys(aktiv)) aktiv[k] += punkte.get(rechts)[k];
    links = rechts;
  }
  const summe = (k) => monate.reduce((a, m) => a + m[k], 0);
  const bezug = bis - von - summe("ausgenommen") - summe("kundenursache");
  const ausfall = summe("ausfall"), unbekannt = summe("unbekannt");
  const quote = bezug > 0 && !unbekannt ? (bezug - ausfall) / bezug * 100 : null;
  return { jahr, von, bis, monate, bezug, ausfall, unbekannt, quote, ziel: 99.5, ...(intern ? { internesZiel: 99.9 } : {}) };
}
