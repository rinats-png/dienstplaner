/* Pure Hilfsfunktion für den Server-Rabattvorschau-Rumpf (§ 11 D-07 & Preisversion 2026-12-21).
   Bewusst unter src/lib/ statt als Export in src/app/aktionen/betreiber.js (wp39-app-aufbau.test.js: exakt 12 Aktionsfabriken). */
import { preisAnteilig } from "./fachlogik.js";
import { gestaltung } from "../preisgestaltung.js";
import {
  postenAusPreisRechnung,
  basisKonditionenAusPreis,
  abgeschlosseneMonateFuerMandant,
} from "../../server/lib/rabatt-abrechnung.mjs";
import { istHistorischePreisversion } from "../../server/lib/preise.mjs";

const PILOT_D07_FREI_RECHNUNGSARTEN = new Set(["grundtarif", "planer", "betriebsleiter", "standort", "paket", "intelligence"]);

export function vorschauRumpfFuer(s, m, monat, optionen = {}) {
  const p = preisAnteilig(s, m, monat, optionen);
  const g = p.gestaltung || {};
  const freiDurchOverride = g.herkunft === "kunden_override"
    && Boolean(p.rechnung && (p.rechnung.kostenlosesKonto || p.rechnung.freimonatAngewendet));
  /* § 11 D-07: Pilotfreie Posten (ab 2026-12-21), freiBis/ausgesetzt und freiDurchOverride nicht in die
     Server-Rabattvorschau geben, damit extRabatt.endsummeEuro centgenau zu baueRechnung() und
     server/lib/rechnungsausgang.mjs passt. */
  if (freiDurchOverride || g.frei || Boolean(g.ausgesetzt)) {
    return {
      mandantId: m.id,
      abrechnungsMonat: monat,
      ...(p.preisversion ? { preisversion: p.preisversion } : {}),
      posten: [],
      basisKonditionen: [],
      abgeschlosseneMonate: abgeschlosseneMonateFuerMandant(s.rechnungen, m.id),
    };
  }
  const sonderpreis = g.herkunft === "sonderpreis"
    ? gestaltung(m).sonderpreis
    : (g.herkunft === "kunden_override"
      ? {
          betrag: Math.max(0, Math.round(((Number(g.netto) || 0) - (Number(g.festbetrag) || 0)) * 100) / 100),
          bezeichnung: g.text || "Individueller Vertragspreis",
        }
      : null);
  const pilotD07 = !istHistorischePreisversion(p.preisversion) && Boolean(p.pilot);
  const pilotTarif = pilotD07 && g.herkunft !== "sonderpreis" && g.herkunft !== "kunden_override";
  const postenRoh = postenAusPreisRechnung(p.rechnung, { anteil: p.anteil, sonderpreis });
  const posten = pilotD07
    ? postenRoh.filter((z) => !z || (z.art !== "intelligence" && (!pilotTarif || !PILOT_D07_FREI_RECHNUNGSARTEN.has(z.art))))
    : postenRoh;
  return {
    mandantId: m.id,
    abrechnungsMonat: monat,
    ...(p.preisversion ? { preisversion: p.preisversion } : {}),
    posten,
    basisKonditionen: pilotTarif && posten.length === 0 ? [] : basisKonditionenAusPreis(p, monat),
    abgeschlosseneMonate: abgeschlosseneMonateFuerMandant(s.rechnungen, m.id),
  };
}
