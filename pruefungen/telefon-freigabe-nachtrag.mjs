/* ==========================================================================
   Bewusste Abweichung von gepinnten UI-Dateien: Telefonfreigabe weiterer Ansichten (WP-21 Teil 6, 17.12.2026).
   Teil 7 (Betrieb, Branchenmodule, Betreiberkonsole): derselbe Stilblock (zwei weitere Medienabfragen, vor der Marke WP-19.13), die Listen
   erhalten vier bzw. vier Kennungen; die Betreiberliste war vorher leer und wird hier zurückgesetzt. Die Zeilenzahl der Messung (6764) steht in den
   V4-Tests; die Betreiberdateien zurückgerechnet in telefon-teil7-nachtrag.mjs.
   Teil 8 (übrige acht Betreiberansichten): vier weitere Stilregeln im selben Block, die Betreiberliste erhält acht weitere Kennungen (Zeilenzahl 6772);
   die Rückrechnung der Liste greift unverändert (alle Kennungen der Betreiberliste werden auf die leere Liste zurückgesetzt).
   src/ui/geraete.js: ein Stilblock „WP-21 Teil 6“ in geraeteStil() (Umbruch der Umschaltgruppen, Tippflächen und Eingabefelder auf dem
   Telefon, Karten für den Personaleinsatz, Untergrenzen-Raster). Kein Radius, keine Farbliteral außer Palette C, kein Übergang.
   Die Rückrechnung nimmt den Block von seiner Anfangsmarke bis vor den folgenden Block (WP-19.13) wörtlich heraus (genau einmal,
   sonst Fehler) und prüft danach weiter byte-gleich zur Basis. Wirkung: pruefungen/telefon-freigabe.test.js.
   ========================================================================== */
export const TELEFON_FREIGABE_DATEI = "src/ui/geraete.js";
export const TELEFON_FREIGABE_ANFANG = "\n/* WP-21 Teil 6 (Telefonfreigabe weiterer Ansichten)";
export const TELEFON_FREIGABE_ENDE = "\n/* WP-19.13 (Befund B2)";

/* Die Liste der Ansichten ohne Tablet-Hinweis: Teil 6 ergänzt sie um die in Abschnitt 12 der Matrix belegten Kennungen (Zeile vorher: acht Kennungen). */
const LISTE_ALT = 'export const TELEFON_ANSICHTEN = Object.freeze(["meine", "plan", "antraege", "lage", "hilfe", "rechtliches", "boerse", "pruef"]);';
const LISTE_ANFANG = 'export const TELEFON_ANSICHTEN = Object.freeze(["meine", "plan", "antraege", "lage", "hilfe", "rechtliches", "boerse", "pruef",\n';
const LISTE_ENDE = '"]);\n/** Dasselbe für die Betreiberkonsole';
/* Teil 7: die Betreiberliste war vorher leer; die Zeile steht außerhalb des herausgenommenen Stilblocks und wird hier zurückgesetzt. */
const BETREIBER_ALT = "export const TELEFON_ANSICHTEN_BETREIBER = Object.freeze([]);";
const BETREIBER_NEU = /export const TELEFON_ANSICHTEN_BETREIBER = Object\.freeze\(\[[^\]]*\]\);/g;

export function ohneTelefonFreigabe(datei, text) {
  if (datei !== TELEFON_FREIGABE_DATEI) return text;
  if (text.split(LISTE_ANFANG).length !== 2) throw new Error("Telefonfreigabe-Nachtrag in geraete.js: Liste nicht genau einmal");
  const la = text.indexOf(LISTE_ANFANG), le = text.indexOf(LISTE_ENDE, la);
  if (le < 0) throw new Error("Telefonfreigabe-Nachtrag in geraete.js: Listenende fehlt");
  text = text.slice(0, la) + LISTE_ALT + text.slice(le + '"]);'.length);
  if ((text.match(BETREIBER_NEU) || []).length !== 1) throw new Error("Telefonfreigabe-Nachtrag in geraete.js: Betreiberliste nicht genau einmal");
  text = text.replace(BETREIBER_NEU, BETREIBER_ALT);
  if (text.split(TELEFON_FREIGABE_ANFANG).length !== 2 || text.split(TELEFON_FREIGABE_ENDE).length !== 2)
    throw new Error("Telefonfreigabe-Nachtrag in geraete.js: Marken nicht genau einmal");
  const a = text.indexOf(TELEFON_FREIGABE_ANFANG), e = text.indexOf(TELEFON_FREIGABE_ENDE);
  if (e < a) throw new Error("Telefonfreigabe-Nachtrag in geraete.js: Marken vertauscht");
  return text.slice(0, a) + text.slice(e);
}
