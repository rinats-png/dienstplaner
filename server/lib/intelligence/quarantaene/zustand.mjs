/* ==========================================================================
   INTELLIGENCE F7B — QUARANTÄNE-ZUSTANDSAUTOMAT (WP-I27, dunkel, nicht verdrahtet)

   Ein hochgeladenes Dokument durchläuft genau diese Zustände:

     neu ──(Schadsoftware-Prüfung "sauber")──▶ geprueft ──(Freigabe durch berechtigte Person)──▶ freigegeben
      │                                           │                                                  │
      └────────────── verworfen ◀─────────────────┴──────────────────────────────────────────────────┘

   - Aus `verworfen` führt nichts mehr heraus (Inhalt ist dann schon gelöscht).
   - `neu` kommt nie direkt zu `freigegeben`; `geprueft` nie zurück nach `neu`.
   - Jeder Übergang hat einen Anlass aus einer festen Liste; unbekannte Anlässe gibt es nicht.
   Reine Funktion: keine Ablage, keine Uhr, keine Umgebung.
   ========================================================================== */

export const ZUSTAENDE = Object.freeze(["neu", "geprueft", "freigegeben", "verworfen"]);

/** Erlaubte Übergänge: von → { nach → erlaubte Anlässe }. */
const UEBERGAENGE = Object.freeze({
  neu: Object.freeze({
    geprueft: Object.freeze(["scan_sauber"]),
    verworfen: Object.freeze(["scan_befall", "scan_unmoeglich", "abbruch", "frist", "inhalt_veraendert"]),
  }),
  geprueft: Object.freeze({
    freigegeben: Object.freeze(["freigabe"]),
    verworfen: Object.freeze(["abbruch", "frist", "inhalt_veraendert"]),
  }),
  freigegeben: Object.freeze({
    verworfen: Object.freeze(["uebernommen", "abbruch", "frist", "inhalt_veraendert"]),
  }),
  verworfen: Object.freeze({}),
});

export const ANLAESSE = Object.freeze([...new Set(Object.values(UEBERGAENGE).flatMap((m) => Object.values(m).flat()))]);

const eigen = (o, k) => (typeof k === "string" && Object.hasOwn(o, k) ? o[k] : null);

/** Ist von → nach mit diesem Anlass erlaubt? Alles Unbekannte: nein. */
export function uebergangErlaubt(von, nach, anlass) {
  const ab = eigen(UEBERGAENGE, von);
  const ziel = ab && eigen(ab, nach);
  return !!ziel && typeof anlass === "string" && ziel.includes(anlass);
}

/** Endzustand? (Aus ihm führt nichts heraus.) */
export const istEnde = (zustand) => zustand === "verworfen";

/** Zustände, in denen die Datei Bytes im Speicher hält. */
export const HAELT_INHALT = Object.freeze(["neu", "geprueft", "freigegeben"]);
