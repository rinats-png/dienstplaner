/* ==========================================================================
   INTELLIGENCE-GATEWAY — CREDITS, TARIFE, VORABANZEIGE (Stufe 1)

   Re-Export der reinen Konstanten und Funktionen aus ../credits-vorgaben.mjs
   (erlaubte Modulgrenze innerhalb von intelligence/, damit src/ keine Datei
   aus gateway/ importiert — pruefungen/intelligence-gateway-grenzen.test.js).

   Gezählt wird weiterhin streng in limits.mjs, persistiert in zaehlerspeicher.mjs.
   pruefungen/preise-intelligence-buchung.test.js gleicht die Zahlen gegen
   die Preisquelle ab und wird rot, sobald sie abweichen.
   ========================================================================== */
export {
  MIKRO_JE_EURO,
  TARIFE,
  TARIFE_2027,
  NACHBUCHUNGEN_2027,
  CREDITS_JE_ART,
  ART_JE_STUFE,
  BESTAETIGUNG_AB_CREDITS,
  WARNSTUFEN,
  WARNSTUFEN_2027,
  VERBRAUCH_KALKULATION_2027,
  ZUSATZPAKET,
  IE_ZU_CREDITS,
  creditsFuerStufe,
  tarifGueltig,
  warnstufe,
  intelligenceMargeKalkulieren,
  vorabanzeige,
} from "../credits-vorgaben.mjs";
