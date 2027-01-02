/* ==========================================================================
   INTELLIGENCE — GUTHABENPLAN OHNE DOPPELVERPLANUNG (SURGE-W112)

   Rechnet das verfügbare Gesamtguthaben (GCP-Guthaben + Prepaid) abzüglich
   der Entwicklungsreserve strikt in ganzzahligen Mikroeuro (Cent-Abrundung)
   und deckelt gegen die Google-Projekt-Ausgabenobergrenze minus
   10-Minuten-Verzögerungsmarge (Kostenfenster).

   Invarianten:
   - Kein Umgebungszugriff, kein Netz, keine `gateway/`-Importe.
   - Keine Doppelverplanung zwischen Entwicklungs- und Produktivpool:
     fehlende Entwicklungsreserve setzt `ENTWICKLUNGSRESERVE_FEHLT` und
     `bereit: false`.
   - Automatische Aufladung muss explizit ausgeschaltet sein (`false`);
     `true` oder ungesetzt sperren (`bereit: false`).
   - Fehlende oder ungültige Projekt-Ausgabenobergrenze sperrt fail-closed
     (`produktivMonatsBudgetEuro: 0`).
   ========================================================================== */

import { MIKRO_JE_EURO } from "../credits-vorgaben.mjs";
import { KOSTENFENSTER_STANDARD } from "../limits/kostenfenster.mjs";

const istZahl = (v) => typeof v === "number" && Number.isFinite(v);
const zuMikro = (v) => Math.round(v * MIKRO_JE_EURO);
const abrundenCentEuro = (mikro) => Math.floor(Math.max(0, mikro) / 10_000) / 100;

function fehlerErgebnis(grund) {
  return Object.freeze({
    fehler: true,
    bereit: false,
    verfuegbarEuro: 0,
    nachReserveEuro: 0,
    projektObergrenzeEuro: null,
    fensterBudgetEuro: KOSTENFENSTER_STANDARD.budgetEuro,
    obergrenzeNettoEuro: 0,
    produktivMonatsBudgetEuro: 0,
    begrenztDurch: grund,
    hinweise: Object.freeze([grund]),
  });
}

/**
 * Erstellt den prüfbaren Guthabenplan ohne Doppelverplanung zwischen
 * Entwicklungs- und Produktivpool.
 * @param {{
 *   gcpGuthabenEuro?: number,
 *   prepaidEuro?: number,
 *   entwicklungsReserveEuro?: number,
 *   projektObergrenzeEuro?: number,
 *   fensterBudgetEuro?: number,
 *   automatischeAufladungAktiv?: boolean,
 * } | null | undefined} eingabe
 */
export function geminiGuthabenPlan(eingabe) {
  if (!eingabe || typeof eingabe !== "object" || Array.isArray(eingabe)) {
    return fehlerErgebnis("EINGABE_UNGUELTIG");
  }

  const gcp = eingabe.gcpGuthabenEuro;
  const prepaid = eingabe.prepaidEuro === undefined ? 0 : eingabe.prepaidEuro;
  const reserveGesetzt = eingabe.entwicklungsReserveEuro !== undefined && eingabe.entwicklungsReserveEuro !== null;
  const reserve = reserveGesetzt ? eingabe.entwicklungsReserveEuro : 0;
  const obergrenzeGesetzt = eingabe.projektObergrenzeEuro !== undefined && eingabe.projektObergrenzeEuro !== null;
  const obergrenze = obergrenzeGesetzt ? eingabe.projektObergrenzeEuro : null;
  const fensterGesetzt = eingabe.fensterBudgetEuro !== undefined && eingabe.fensterBudgetEuro !== null;
  const fenster = fensterGesetzt ? eingabe.fensterBudgetEuro : KOSTENFENSTER_STANDARD.budgetEuro;
  const auto = eingabe.automatischeAufladungAktiv;

  if (!istZahl(gcp) || gcp < 0) return fehlerErgebnis("GCP_GUTHABEN_UNGUELTIG");
  if (!istZahl(prepaid) || prepaid < 0) return fehlerErgebnis("PREPAID_UNGUELTIG");
  if (reserveGesetzt && (!istZahl(reserve) || reserve < 0)) return fehlerErgebnis("ENTWICKLUNGSRESERVE_UNGUELTIG");
  if (obergrenzeGesetzt && (!istZahl(obergrenze) || obergrenze <= 0)) return fehlerErgebnis("PROJEKT_OBERGRENZE_UNGUELTIG");
  if (fensterGesetzt && (!istZahl(fenster) || fenster <= 0)) return fehlerErgebnis("FENSTER_BUDGET_UNGUELTIG");
  if (auto !== undefined && auto !== null && typeof auto !== "boolean") {
    return fehlerErgebnis("AUTOMATISCHE_AUFLADUNG_UNGUELTIG");
  }

  const hinweise = [];
  if (!reserveGesetzt) hinweise.push("ENTWICKLUNGSRESERVE_FEHLT");
  if (auto === true) hinweise.push("AUTOMATISCHE_AUFLADUNG_AKTIV");
  else if (auto !== false) hinweise.push("AUTOMATISCHE_AUFLADUNG_UNGEKLAERT");
  if (!obergrenzeGesetzt) hinweise.push("PROJEKT_OBERGRENZE_FEHLT");

  const verfuegbarMikro = zuMikro(gcp) + zuMikro(prepaid);
  const verfuegbarEuro = abrundenCentEuro(verfuegbarMikro);
  const nachReserveMikro = Math.max(0, verfuegbarMikro - zuMikro(reserve));
  const nachReserveEuro = abrundenCentEuro(nachReserveMikro);

  let obergrenzeNettoMikro = 0;
  let obergrenzeNettoEuro = 0;
  if (obergrenze !== null) {
    obergrenzeNettoMikro = Math.max(0, zuMikro(obergrenze) - zuMikro(fenster));
    obergrenzeNettoEuro = abrundenCentEuro(obergrenzeNettoMikro);
    if (obergrenzeNettoMikro <= 0) {
      hinweise.push("PROJEKT_OBERGRENZE_UNTER_FENSTER");
    }
  }

  const produktivMonatsBudgetEuro = obergrenze === null
    ? 0
    : Math.min(nachReserveEuro, obergrenzeNettoEuro);

  const begrenztDurch = obergrenze === null
    ? "projekt_obergrenze_fehlt"
    : (nachReserveEuro <= obergrenzeNettoEuro ? "guthaben_nach_reserve" : "projekt_obergrenze");

  const bereit = hinweise.length === 0 && produktivMonatsBudgetEuro > 0;

  return Object.freeze({
    fehler: false,
    bereit,
    verfuegbarEuro,
    nachReserveEuro,
    projektObergrenzeEuro: obergrenze,
    fensterBudgetEuro: fenster,
    obergrenzeNettoEuro,
    produktivMonatsBudgetEuro,
    begrenztDurch,
    hinweise: Object.freeze(hinweise),
  });
}
