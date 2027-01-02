/* ==========================================================================
   RECHTSTEXTE: welche Texte die Anwendung anzeigt (Betreiberentscheidung D-01, Vorschlag A)

   Bis zur rechtlichen Prüfung zeigt die Anwendung nur Impressum und
   Datenschutzerklärung. Geschäftsbedingungen, Auftragsverarbeitung und
   Verarbeitungsverzeichnis bleiben als Entwurf in `rechtliches/` und werden
   nicht angezeigt (die Dateien selbst sind unverändert).

   Rückkehr zur Anzeige: die Kennung hier wieder eintragen (z. B. "agb") und
   neu bauen. Erlaubt sind nur Kennungen aus RECHTSTEXTE in rechtstexte.jsx;
   die Reihenfolge der Anzeige bleibt die dortige.
   ========================================================================== */

export const RECHTSTEXTE_ANGEZEIGT = Object.freeze(["impressum", "datenschutz"]);
