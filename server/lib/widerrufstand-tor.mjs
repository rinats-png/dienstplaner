/* ==========================================================================
   TOR DES WIDERRUFSTANDS (Stabilisierung S1): Ließ sich der Widerrufstand beim Serverstart nicht anwenden, weiß der
   Prozess nicht, wer ruht oder ausgeschieden ist. Bis zum nächsten Start gilt dann kein alter Zugang (Konto,
   Zugangscode, Sitzung, Kalenderfeed; 503) — auch wenn das Buch inzwischen wieder lesbar ist, denn angewandt wird es
   nur beim Start. Ausgenommen ist der Betreiberzugang: Er hängt an keiner Person eines Betriebs.
   Nur server.mjs schließt das Tor; Werkzeuge laufen in eigenen Prozessen.
   ========================================================================== */
let zu = false;
export const widerrufstandTorSchliessen = () => { zu = true; };
export const widerrufstandTorZu = () => zu;
export const TOR_GRUND = "Widerrufstand beim Start nicht angewandt";
