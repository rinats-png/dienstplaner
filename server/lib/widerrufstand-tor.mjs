/* ==========================================================================
   TOR DES WIDERRUFSTANDS (Stabilisierung S1): Ließ sich der Widerrufstand beim Serverstart nicht anwenden, weiß der
   Prozess nicht, wer ruht oder ausgeschieden ist. Bis zum nächsten Start gilt dann kein alter Zugang (Konto,
   Zugangscode, Sitzung, Kalenderfeed; 503) — auch wenn das Buch inzwischen wieder lesbar ist, denn angewandt wird es
   nur beim Start. Ausgenommen ist der Betreiberzugang: Er hängt an keiner Person eines Betriebs.

   JE RAUM: Ist der gemeinsame Bestand (Buch, Raumliste) prüfbar und nur der Abgleich EINZELNER Räume nicht gelungen
   (unlesbar, Schreibfehler), sind nur diese zu — bis zum nächsten Start, auch wenn sie vorher wieder lesbar werden.
   Die Prüfstellen nennen den Raum; fehlt die Angabe, während ein Raum gesperrt ist, gilt die Antwort „zu“. Nichts wird
   widerrufen oder entfernt: Die Prüfung steht vor jedem Zweig, der das täte.

   Nur server.mjs schließt und sperrt; Werkzeuge laufen in eigenen Prozessen.
   ========================================================================== */
let zu = false;
const gesperrt = new Set();
export const widerrufstandTorSchliessen = () => { zu = true; };
/** Das gemeinsame Tor. Wer einen Raum öffnet, fragt widerrufstandZuFuer. */
export const widerrufstandTorZu = () => zu;
/** @param {string[]} raeume */
export const widerrufstandRaeumeSperren = (raeume) => { for (const r of raeume) gesperrt.add(r); };
export const widerrufstandRaeumeZahl = () => gesperrt.size;
/** @param {unknown} raum */
export const widerrufstandZuFuer = (raum) =>
  zu || (gesperrt.size > 0 && (typeof raum !== "string" || !raum || gesperrt.has(raum)));
export const TOR_GRUND = "Widerrufstand beim Start nicht angewandt";
