/* ==========================================================================
   SERVERFELDER BEIM ANLEGEN EINES BETRIEBS

   Ein neuer Betrieb (Betreiber-Speichern, /api/bestand-anlegen mit übermitteltem
   Inhalt) hat keinen gespeicherten Vorgänger, gegen den die Schreibwege prüfen
   könnten. Was dort nur der Server setzt (Wann/Wer, Merker, bestätigungs-
   pflichtige Schalter), darf deshalb nicht aus der Übermittlung kommen.

   § 34a GewO (Betreiberentscheidung 12.12.2026, Abschnitt 4): neue Sicherheits-
   und Leitstellenbetriebe prüfen verbindlich; Stand und Beginn setzt der Server.
   Auch die Demo (Abschnitt 7 ab 19:00): keine Ausnahme, die übertragbar wäre —
   sie bringt stattdessen synthetische Nachweise mit (demoAnlage()).

   Rein: keine Ablage.
   ========================================================================== */
import { s34aBranche, s34aEinrichten } from "./s34a.mjs";
import { s34aStempeln } from "./s34a-rechte.mjs";
import { UEBERTRAG_FELD } from "./stundenkonto-uebertrag.mjs";

export const GEO_SCHALTER = Object.freeze(["geoPruefung", "geoPruefungAktiviertAm", "geoPruefungAktiviertVon",
  "geoModus", "geoModusGeaendertAm", "geoModusGeaendertVon"]);
export const OFFLINE_SCHALTER = Object.freeze(["offlineStempelVertrauen", "offlineStempelVertrauenAm", "offlineStempelVertrauenVon"]);

/* Kontobeginn, Jugendschutz, Module usw. haben eigene Funktionen (…Verwerfen) an den Anlegewegen. */
const EINSTELLUNGEN = [...GEO_SCHALTER, "geoPruefungBestaetigt", ...OFFLINE_SCHALTER, UEBERTRAG_FELD,
  "planFreigabePflichtGeaendertAm", "planFreigabePflichtGeaendertVon", "resturlaubHinweiseAm", "resturlaubHinweiseVon"];
/* Ausgeschaltet (Vorgabe, so liefert ihn leerbetrieb.mjs) darf ein Schalter mitkommen. */
const SCHALTER = ["geoPruefung", "offlineStempelVertrauen"];
const BETRIEB = ["einsatzorteGeaendertAm", "einsatzorteGeaendertVon"];
const DIENSTART = ["ortGeaendertAm", "ortGeaendertVon"];
const EINSATZORT_AM_VERMERK = ["geaendertAm", "geaendertVon"];
const PERSON = ["s34aRuht", "schichtdienstAb", "urlaubshinweis"];
const NACHWEIS = ["erfasstAm", "erfasstVon"];

const istObjekt = (x) => !!x && typeof x === "object" && !Array.isArray(x);
const ohne = (o, felder) => (istObjekt(o) ? Object.fromEntries(Object.entries(o).filter(([k]) => !felder.includes(k))) : o);

/**
 * @param {any} m neu angelegter Betrieb
 * @param {{ heute: string, jetzt?: string }} k
 */
export function serverfelderBeiAnlage(m, { heute, jetzt = new Date().toISOString() }) {
  if (!istObjekt(m)) return m;
  let aus = ohne(m, BETRIEB);
  /* Eine eingeschaltete Prüfung bleibt auch außerhalb der Pflichtbranchen eingeschaltet — nur ihr Stand ist der des Servers. */
  const s34a = s34aBranche(aus.branche) || aus.einstellungen?.s34a?.aktiv === true;
  if (istObjekt(aus.einstellungen)) {
    const e = aus.einstellungen;
    aus.einstellungen = ohne(e, [...EINSTELLUNGEN.filter((f) => !(SCHALTER.includes(f) && e[f] === false)), "s34a"]);
  }
  if (Array.isArray(aus.dienstarten)) aus.dienstarten = aus.dienstarten.map((d) => ohne(d, DIENSTART));
  if (istObjekt(aus.einsatzortAm)) {
    aus.einsatzortAm = Object.fromEntries(Object.entries(aus.einsatzortAm).map(([k, e]) => [k, ohne(e, EINSATZORT_AM_VERMERK)]));
  }
  if (Array.isArray(aus.personen))
    aus.personen = aus.personen.map((p) => {
      const q = ohne(p, PERSON);
      return istObjekt(q) && Array.isArray(q.qualNachweise) ? { ...q, qualNachweise: q.qualNachweise.map((n) => ohne(n, NACHWEIS)) } : q;
    });
  if (s34a) aus = s34aEinrichten(istObjekt(aus.einstellungen) ? aus : { ...aus, einstellungen: {} }, { seit: heute, von: "anlage" });
  return s34aStempeln({}, aus, { jetzt, person: null });
}
