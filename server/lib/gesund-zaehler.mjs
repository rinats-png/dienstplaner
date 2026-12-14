/* ==========================================================================
   FEHLERZÄHLUNG FÜR /gesund (WP-05)

   Ein Modul ohne Abhängigkeiten, damit jede Stelle es einbinden kann, ohne
   einen Importkreis zu erzeugen (bestand.mjs, schutz.mjs, server.mjs).
   Gezählt wird nur das Ereignis und seine Zeit — keine Raumnamen, keine
   Adressen, kein Fehlertext.

   Arten:
     5xx             eine Antwort mit Status ≥ 500 (server.mjs)
     unlesbar        ein Raum, ein Kern, eine Scherbe oder ein Journal ließ
                     sich nicht lesen (bestand.mjs)
     journal         ein abgebrochener Schreibvorgang wurde aus dem Journal
                     zu Ende geschrieben (bestand.mjs)
     bremse-ausfall  die Bremse zählte wegen eines Ablagefehlers nur noch im
                     Prozessspeicher (schutz.mjs, fail-closed)
     429-last        eine ehrliche Anfrage wurde von einer LASTgrenze abgewiesen
                     (Stempeln je Person/Raum, gelungene Anmeldungen je
                     Betrieb; WP-47) — nicht: Fehlversuche beim Anmelden, die
                     sind gewollt. Wächst sie, gibt es eine Spitze, die die
                     Grenzen nicht tragen.

   Gleitend: gezählt wird, was in den letzten FENSTER_MS geschah.
   ========================================================================== */

export const ARTEN = ["5xx", "unlesbar", "journal", "bremse-ausfall", "429-last"];
export const FENSTER_MS = 15 * 60 * 1000;
const HOECHSTENS = 10000;   // je Art — mehr braucht keine Zählung

/** @type {Map<string, number[]>} */
const zeiten = new Map(ARTEN.map((a) => [a, []]));

/** Ein Ereignis vermerken. Unbekannte Arten werden ignoriert. */
export function ereignis(art, jetzt = Date.now()) {
  const liste = zeiten.get(art);
  if (!liste) return;
  liste.push(jetzt);
  if (liste.length > HOECHSTENS) liste.splice(0, liste.length - HOECHSTENS);
}

/** Wie oft je Art in den letzten `fensterMs`? */
export function zaehlung(jetzt = Date.now(), fensterMs = FENSTER_MS) {
  /** @type {Record<string, number>} */
  const aus = {};
  for (const [art, liste] of zeiten) {
    while (liste.length && liste[0] <= jetzt - fensterMs) liste.shift();
    aus[art] = liste.length;
  }
  return aus;
}

/* ABN-S2 S2-d: Abweisungen der Anmeldung mit Zugangscode durch die GESAMTgrenze (verteilte Flut). Eigene Liste, keine
   Art in ARTEN — die Prüfung „fehler“ bleibt unverändert. Ausgewertet nur mit CENTRIC_ALARM_ANMELDEBREMSE (gesund.mjs). */
/** @type {number[]} */
const flut = [];
export function anmeldeflutVermerken(jetzt = Date.now()) {
  flut.push(jetzt);
  if (flut.length > HOECHSTENS) flut.splice(0, flut.length - HOECHSTENS);
}
export function anmeldeflutZahl(jetzt = Date.now(), fensterMs = FENSTER_MS) {
  while (flut.length && flut[0] <= jetzt - fensterMs) flut.shift();
  return flut.length;
}

/* ABN-S2-de: dasselbe für das Einlösen einer Einladung (eigene Art `einladung-annehmen`, ABN-S2-b) — eine Einlöseflut
   an DEREN Gesamtgrenze. Eigene Liste, damit der Alarm beide Wege getrennt zählt. */
/** @type {number[]} */
const einloeseflut = [];
export function einloeseflutVermerken(jetzt = Date.now()) {
  einloeseflut.push(jetzt);
  if (einloeseflut.length > HOECHSTENS) einloeseflut.splice(0, einloeseflut.length - HOECHSTENS);
}
export function einloeseflutZahl(jetzt = Date.now(), fensterMs = FENSTER_MS) {
  while (einloeseflut.length && einloeseflut[0] <= jetzt - fensterMs) einloeseflut.shift();
  return einloeseflut.length;
}

/** Nur für Prüfungen. */
export function zaehlungLeeren() { for (const l of zeiten.values()) l.length = 0; flut.length = 0; einloeseflut.length = 0; }
