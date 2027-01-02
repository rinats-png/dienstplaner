/* ==========================================================================
   GEFÜHRTE 2FA-EINRICHTUNG — Inhalte und Logik (Nr. 47)

   Reine Funktionen und feste Texte für die Bausteine in
   src/komponenten/faktor-assistent.jsx. Es gibt keine eigene Prüfung und keinen
   eigenen Serverweg: Eingerichtet wird weiter über das vorhandene TOTP-Verfahren
   (server/lib/zweifaktor.mjs; Konto: src/konto.jsx, Betreibercode, Verwalter-
   schlüssel und Zugangscode: src/betreiber-2fa.jsx). Hier stehen nur Erklärungen,
   Hilfen und die Darstellung des Einrichtungsschlüssels.

   Geheimnisse (Schlüssel, otpauth-Adresse, Wiederherstellungscodes) werden nur
   durchgereicht, nie gespeichert, nie in Adressen oder Meldungen übernommen.
   ========================================================================== */

/** Verfahren der Codes (dieselben Werte wie SCHRITT, STELLEN und die Parameter der otpauth-Adresse im Server). */
export const TOTP = Object.freeze({ stellen: 6, schrittSekunden: 30, algorithmus: "SHA1" });

/** Wie viele Sekunden die Uhr des Smartphones höchstens abweichen darf (der Server nimmt den laufenden Zeitschritt ± einen). */
export const UHR_TOLERANZ_SEKUNDEN = 30;

/** Ab welcher Abweichung der Browser-Uhr gegen die Serverzeit die Hilfe warnt (Reserve unterhalb der Toleranz). */
export const UHR_WARNSCHWELLE_SEKUNDEN = 20;

/**
 * Authenticator-Apps, deren Eignung belegt ist. Nur aufgenommen, was aus offiziellen Quellen bestätigt ist
 * (Stand der Prüfung: 11.12.2026; die Apps bleiben im Store maßgeblich):
 *  - Google Authenticator: Google-Hilfe (support.google.com/accounts/answer/1066447) und App-Store-Eintrag (Google LLC, kostenlos,
 *    „zeit- und zählerbasierte Codes“, Einrichtung per QR-Code); das Adressformat otpauth stammt von Google
 *    (github.com/google/google-authenticator, Key-Uri-Format). Laut Google-Hilfe gibt es die Zeitkorrektur ab Version 7.0 nicht mehr, die App nutzt die
 *    Systemuhr; Synchronisierung mit dem Google-Konto nur bei Anmeldung in der App.
 *  - Microsoft Authenticator: Microsoft-Hilfe („How to add your accounts to Microsoft Authenticator“: Konten anderer Anbieter per QR-Code,
 *    ersatzweise manuelle Eingabe; Code wechselt alle 30 Sekunden) und App-Store-Eintrag (Microsoft Corporation, kostenlos).
 *  - 2FAS Auth: App-Store-Eintrag („2FA Authenticator (2FAS)“, Two Factor Authentication Service Inc., kostenlos, TOTP und HOTP,
 *    quelloffen), Quelltext github.com/twofas, Herstellerseite 2fas.com (kostenlos, Open Source; Android- und iOS-App).
 * Jede andere App für zeitbasierte Einmalcodes (TOTP, RFC 6238) funktioniert ebenso; das steht nur als allgemeiner Hinweis da.
 */
export const APPS_GEPRUEFT_AM = "11.12.2026";
export const APPS = Object.freeze([
  Object.freeze({
    id: "google", name: "Google Authenticator", anbieter: "Google LLC",
    android: "https://play.google.com/store/apps/details?id=com.google.android.apps.authenticator2",
    ios: "https://apps.apple.com/app/google-authenticator/id388497605",
    hinweis: "Meldest du dich in der App mit einem Google-Konto an, werden die Codes mit diesem Konto abgeglichen; ohne Anmeldung bleiben sie nur auf diesem Gerät.",
  }),
  Object.freeze({
    id: "microsoft", name: "Microsoft Authenticator", anbieter: "Microsoft Corporation",
    android: "https://play.google.com/store/apps/details?id=com.azure.authenticator",
    ios: "https://apps.apple.com/app/microsoft-authenticator/id983156458",
    hinweis: "Für CENTRIC ein Konto eines anderen Anbieters („Anderes Konto“) hinzufügen — das geht per QR-Code oder mit manueller Eingabe. Du brauchst dafür kein Microsoft-Konto.",
  }),
  Object.freeze({
    id: "2fas", name: "2FAS Auth", anbieter: "Two Factor Authentication Service Inc.",
    android: "https://play.google.com/store/apps/details?id=com.twofasapp",
    ios: "https://apps.apple.com/app/2fa-authenticator-2fas/id1217793794",
    seite: "https://2fas.com/",
    hinweis: "Quelloffen; der Quelltext steht beim Hersteller. Im App-Store heißt die App „2FA Authenticator (2FAS)“.",
  }),
]);

/** Die Schritte des Assistenten für die Fortschrittsanzeige (Schlüssel: Zustand des jeweiligen Ablaufs). */
export const SCHRITTE = Object.freeze([
  { id: "vorbereiten", text: "App holen" },
  { id: "app", text: "In der App einrichten" },
  { id: "codes", text: "Wiederherstellungscodes sichern" },
  { id: "fertig", text: "Fertig" },
]);

/** Text der Fortschrittsanzeige („Schritt 2 von 4: …“). */
export function schrittText(id) {
  const i = SCHRITTE.findIndex((s) => s.id === id);
  return i < 0 ? "" : `Schritt ${i + 1} von ${SCHRITTE.length}: ${SCHRITTE[i].text}`;
}

/** Art des Zugangs: bestimmt die Sätze zur künftigen Anmeldung, zum Gerätewechsel und zum Verlust. */
export const ARTEN = Object.freeze(["konto", "zugang", "betreiber", "verwalter"]);

export const WARUM = Object.freeze([
  "Mit deinem Zugang kommst du an Dienstpläne, Zeiten, Abwesenheiten und Personaldaten. Ein Passwort oder Zugangscode kann erraten, "
  + "abgefangen oder auf einer gefälschten Seite abgegriffen werden. Der zweite Faktor schließt das aus: Ohne den Code von deinem "
  + "Smartphone kommt niemand hinein, auch nicht mit deinem Passwort.",
  "Der Code hat sechs Ziffern, wechselt alle 30 Sekunden und gilt nur einmal. Er entsteht in einer Authenticator-App auf deinem "
  + "Smartphone und braucht dafür weder Mobilfunk noch Internet.",
  "Das betrifft nur Zugänge, für die CENTRIC den zweiten Faktor verlangt oder die ihn freiwillig einrichten. Gewöhnliche "
  + "Mitarbeiter-Zugänge brauchen keine zusätzliche App.",
]);

export const WARUM_NACH_ART = Object.freeze({
  betreiber: Object.freeze([
    "Mit dem Betreibercode verwaltest du Mandanten, Abrechnung, Tarife, Konfiguration und die Betriebssteuerung — ohne Zugriff auf "
    + "Dienstpläne, Abwesenheiten oder Personaldaten der Betriebe. Ein Zugangscode kann erraten, abgefangen oder auf einer gefälschten "
    + "Seite abgegriffen werden. Der zweite Faktor schließt das aus: Ohne den Code von deinem Smartphone kommt niemand in die Betreiberkonsole.",
    WARUM[1],
    "Für den Betreiberzugang ist der zweite Faktor Pflicht. Gewöhnliche Mitarbeiter-Zugänge brauchen keine zusätzliche App.",
  ]),
  verwalter: Object.freeze([
    "Mit dem Verwalterschlüssel führst du Verwaltungsaufrufe über /einrichten aus (Konten anlegen, sperren und Betrieben zuordnen) — "
    + "ohne Zugriff auf Dienstpläne, Abwesenheiten oder Personaldaten der Betriebe. Ein abgegriffener Schlüssel allein reicht mit dem "
    + "zweiten Faktor nicht aus.",
    WARUM[1],
    "Für alle Verwalterschlüssel ist der zweite Faktor Pflicht. Gewöhnliche Mitarbeiter-Zugänge brauchen keine zusätzliche App.",
  ]),
});

/** Passende Begründungstexte für „Warum ein zweiter Faktor?“ je Zugangsart (Rückfall: allgemeine Fassung). */
export const warumTexte = (art) => (art && Object.hasOwn(WARUM_NACH_ART, art) ? WARUM_NACH_ART[art] : WARUM);

export const APP_ALLGEMEIN = "Jede andere App für zeitbasierte Einmalcodes (TOTP, RFC 6238) geht ebenfalls. Lade Apps nur aus dem offiziellen "
  + "Store deines Smartphones (Google Play oder Apple App Store) oder über die Seite des Herstellers, nie über Links aus E-Mails oder Nachrichten.";

/** Einrichtung auf demselben Smartphone (ohne zweites Gerät, ohne Kamera). */
export const GLEICHES_GERAET = Object.freeze([
  "Öffne CENTRIC auf dem Smartphone, auf dem die App installiert ist.",
  "Tippe auf „In der App öffnen“. Meldet die Authenticator-App sich, übernimm das Konto dort. Der Schlüssel bleibt dabei auf dem Gerät.",
  "Klappt das nicht: Tippe auf „Schlüssel kopieren“, wechsle in die App und füge ihn bei „Schlüssel eingeben“ (je nach App „Setup-Schlüssel“ oder "
  + "„Manuell“) ein. Als Art wähle „zeitbasiert“, den Namen darfst du frei wählen. Lösche den kopierten Schlüssel danach aus der Zwischenablage "
  + "(zum Beispiel, indem du etwas anderes kopierst).",
  "Du kannst den Schlüssel auch abtippen. Er besteht nur aus Buchstaben A bis Z und den Ziffern 2 bis 7, Groß- und Kleinschreibung "
  + "spielen keine Rolle.",
]);

export const QR_ANLEITUNG = "Öffne die Authenticator-App, tippe auf „Hinzufügen“ oder das Pluszeichen, wähle „QR-Code scannen“ und halte die Kamera auf "
  + "diesen Code. Er wird nur auf diesem Bildschirm erzeugt und nirgends hingeschickt.";

/** Hilfen bei Fehlern beim Bestätigen (sechsstelliger Code). Reihenfolge: häufigste Ursache zuerst. */
export const CODE_HILFEN = Object.freeze([
  "Der Code wechselt alle 30 Sekunden. Warte auf den nächsten Code und gib ihn zügig ein. Jeder Code gilt nur einmal: Ein Code, der eben schon "
  + "benutzt wurde, wird abgelehnt.",
  "Prüfe, dass du den Eintrag für CENTRIC in der App liest, nicht den eines anderen Dienstes. Sechs Ziffern, ohne Leerzeichen und ohne Trennzeichen.",
  "Stimmt die Uhr deines Smartphones? Schon eine Abweichung von mehr als etwa 30 Sekunden führt zu abgelehnten Codes (siehe „Uhrzeit prüfen“).",
  "Hast du den Schlüssel abgetippt? Dann vergleiche ihn Zeichen für Zeichen. Es kommen nur Buchstaben A bis Z und Ziffern 2 bis 7 vor — "
  + "die Ziffern 0, 1, 8 und 9 gibt es nicht (verwechselt werden oft O und 0 sowie I und 1).",
  "Hast du die Einrichtung zweimal gestartet? Dann gilt nur der zuletzt angezeigte Schlüssel. Lösche in der App alte Einträge für CENTRIC und "
  + "übernimm den aktuellen.",
]);

export const UHR_HILFE = Object.freeze([
  "Schalte in den Einstellungen des Smartphones „Datum und Uhrzeit automatisch“ und „Zeitzone automatisch“ ein (Android: Einstellungen, Allgemeine "
  + "Verwaltung oder System, Datum und Uhrzeit; iPhone: Einstellungen, Allgemein, Datum & Uhrzeit, „Automatisch einstellen“).",
  "Starte danach die Authenticator-App neu und warte auf einen frischen Code. Ältere Fassungen des Google Authenticator hatten eine eigene "
  + "Zeitkorrektur; in aktuellen Fassungen gilt die Uhr des Geräts (laut Google-Hilfe ab Version 7.0).",
  "Auch ohne Mobilfunk bleibt die Uhr richtig, wenn die automatische Einstellung an ist und das Gerät zwischendurch online war.",
]);

/**
 * Die Antwort des Servers auf eine Anfrage nennt die Serverzeit im Kopf „Date“. Der Vergleich mit der Uhr des Geräts, auf dem der
 * Browser läuft, zeigt eine Abweichung. Das prüft das Gerät, auf dem diese Seite läuft; ist das nicht das Smartphone mit der App,
 * gilt der Befund für dieses Gerät, nicht für das Smartphone.
 * @param {string|null|undefined} datumKopf  Wert des Kopfes „Date“ (HTTP-Datum)
 * @param {number} lokalMs  Uhrzeit des Geräts in Millisekunden
 * @returns {number|null}  Abweichung in Sekunden (Gerät minus Server), null wenn unlesbar
 */
export function uhrAbweichungSekunden(datumKopf, lokalMs) {
  if (typeof datumKopf !== "string" || !datumKopf) return null;
  const ms = Date.parse(datumKopf);
  if (!Number.isFinite(ms) || !Number.isFinite(lokalMs)) return null;
  return Math.round((lokalMs - ms) / 1000);
}

/** Bewertung der Abweichung: ok | abweichung | unklar. Der Kopf „Date“ hat Sekunden-Genauigkeit; eine Sekunde Unschärfe ist eingerechnet. */
export function uhrBefund(sekunden) {
  if (sekunden === null || sekunden === undefined || !Number.isFinite(sekunden)) return "unklar";
  return Math.abs(sekunden) > UHR_WARNSCHWELLE_SEKUNDEN ? "abweichung" : "ok";
}

/** Sätze zum Befund der Uhrprüfung. */
export function uhrText(befund, sekunden) {
  if (befund === "ok") return "Die Uhr dieses Geräts geht richtig (Abweichung höchstens wenige Sekunden). Auf dem Smartphone mit der App solltest du es trotzdem "
    + "prüfen, wenn Codes abgelehnt werden.";
  if (befund === "abweichung") {
    const richtung = sekunden > 0 ? "vor" : "nach";
    const betrag = Math.abs(sekunden);
    const zeit = betrag >= 120 ? `etwa ${Math.round(betrag / 60)} Minuten` : `${betrag} Sekunden`;
    return `Die Uhr dieses Geräts geht ${zeit} ${richtung}. Codes werden nur angenommen, wenn die Uhr höchstens etwa ${UHR_TOLERANZ_SEKUNDEN} Sekunden abweicht. `
      + "Stelle Datum, Uhrzeit und Zeitzone auf „automatisch“ (siehe unten) und versuche es mit einem frischen Code erneut.";
  }
  return "Die Uhrzeit ließ sich gerade nicht prüfen (keine Verbindung oder keine Zeitangabe vom Server). Prüfe Datum, Uhrzeit und Zeitzone am Smartphone selbst.";
}

/**
 * Fragt den Server nach seiner Zeit (unauthentifiziertes GET ohne Cookie und ohne Inhalt, `credentials: "omit"`) und vergleicht sie mit der
 * Uhr des Geräts. Die Anfrage ist nicht ganz folgenlos: Sie zählt in der Bremse der Sitzungsabfrage (`konto-sitzung`) mit. Übertragen wird
 * nichts; ausgewertet wird nur der Kopf „Date“. Die Uhr des Geräts wird nach der Antwort gelesen (Mittelwert aus
 * Anfang und Ende), damit die Laufzeit der Anfrage die Abweichung nicht verfälscht.
 * @param {{ f?: typeof fetch, jetzt?: () => number }} [o]  für Prüfungen: Abruf und feste Uhr
 * @returns {Promise<{ befund: string, sekunden: number|null }>}
 */
export async function uhrPruefen({ f = (typeof fetch === "function" ? fetch : undefined), jetzt = Date.now } = {}) {
  if (!f) return { befund: "unklar", sekunden: null };
  try {
    const von = jetzt();
    const a = await f("/api/account/sitzung", { method: "GET", credentials: "omit", cache: "no-store" });
    const bis = jetzt();
    const sekunden = uhrAbweichungSekunden(a && a.headers && typeof a.headers.get === "function" ? a.headers.get("date") : null, (von + bis) / 2);
    return { befund: uhrBefund(sekunden), sekunden };
  } catch {
    return { befund: "unklar", sekunden: null };
  }
}

/**
 * Wie die Hilfe zu einem Fehler beim Bestätigen aussieht. Es zählt nur die Art des Fehlers (Status und Kennzeichen), nie ein Wert.
 * @param {any} fehler  der Fehler aus konto-api (status, fehler, zweifaktor, message) oder null
 * @returns {"keiner"|"netz"|"warten"|"falsch"|"abgelaufen"|"sonst"}
 */
export function fehlerArt(fehler) {
  if (!fehler) return "keiner";
  const status = typeof fehler.status === "number" ? fehler.status : undefined;
  if (status === 0) return "netz";
  if (status === 429) return "warten";
  const text = typeof fehler.message === "string" ? fehler.message : typeof fehler === "string" ? fehler : "";
  if (/keine verbindung/i.test(text)) return "netz";
  if (/zu viele|später|warte/i.test(text)) return "warten";
  if (/abgelaufen|nichts begonnen|nicht (mehr )?gültig/i.test(text)) return "abgelaufen";
  if (fehler.zweifaktor === "falsch" || status === 401 || /code|faktor|stimmt nicht/i.test(text)) return "falsch";
  return "sonst";
}

export const FEHLER_KOPF = Object.freeze({
  netz: "Keine Verbindung zum Server. Prüfe deine Internetverbindung und versuche es noch einmal. Deine Eingaben bleiben erhalten.",
  warten: "Es gab zu viele Versuche. Warte ein paar Minuten, bevor du es erneut versuchst. Schnelles Wiederholen hilft nicht.",
  falsch: "Der Code wurde nicht angenommen. Meist liegt es an einem von diesen Punkten:",
  abgelaufen: "Die Einrichtung ist abgelaufen oder nicht mehr gültig. Beginne sie noch einmal von vorn; der alte Schlüssel in der App gilt dann nicht mehr.",
  sonst: "Das hat nicht geklappt. Wenn die Meldung oben nicht weiterhilft, schau in die Hilfen unten.",
});

/** Sätze zur Verwahrung der Wiederherstellungscodes. */
export const VERWAHRUNG = Object.freeze({
  wofuer: "Wiederherstellungscodes sind dein Ersatz, wenn das Smartphone verloren geht, kaputt ist oder die App fehlt. Jeder Code gilt genau einmal "
    + "und ersetzt dann den Code aus der App bei der Anmeldung. CENTRIC kann sie dir nicht noch einmal anzeigen.",
  ablegen: [
    "Bewahre sie getrennt vom Smartphone auf: ausgedruckt an einem verschlossenen Ort (Schrank, Safe) oder in einem Passwortverwalter.",
    "Mache keinen Screenshot und schicke sie dir nicht per E-Mail oder Messenger — dort lesen auch andere mit oder sie landen in einer Cloud.",
    "Gib sie niemandem, auch nicht dem Support oder der Leitung. Wer sie kennt, kann sie anstelle des App-Codes benutzen.",
    "Eine Datei, die du hier speicherst, gehört nach dem Ausdrucken oder Ablegen im Passwortverwalter gelöscht — auch aus dem Papierkorb.",
  ],
});

/**
 * Inhalt der Textdatei mit den Wiederherstellungscodes. Der Dateiname nennt weder Konto noch Codes (siehe `codesDateiname`).
 * @param {string[]} codes
 */
export function codesDatei(codes) {
  return ["CENTRIC — Wiederherstellungscodes", "",
    "Jeder Code gilt genau einmal und ersetzt den Code aus der Authenticator-App bei der Anmeldung.",
    "Bewahre diese Datei nicht auf dem Smartphone oder in einer Cloud auf. Drucke sie aus und lösche sie dann.", "",
    ...codes.map((c, i) => `${String(i + 1).padStart(2, " ")}. ${c}`), ""].join("\n");
}
export const codesDateiname = () => "centric-wiederherstellungscodes.txt";

/** Der Schlüssel in Vierergruppen zum Abtippen. */
export const geheimnisGruppen = (s) => String(s || "").replace(/\s+/g, "").replace(/(.{4})/g, "$1 ").trim();

/** Ist das eine otpauth-Adresse für TOTP? (Nur dann wird ein Verweis „In der App öffnen“ und ein QR-Code daraus.) */
export const einrichtungsAdresseGueltig = (s) => typeof s === "string" && /^otpauth:\/\/totp\/[^\s]+\?[^\s]*secret=[A-Za-z2-7]+/.test(s);

/** Sätze zur künftigen Anmeldung je Art des Zugangs. */
export const ANMELDUNG = Object.freeze({
  konto: [
    "Du meldest dich wie bisher mit E-Mail-Adresse und Passwort an.",
    "Danach fragt CENTRIC nach dem sechsstelligen Code: Öffne die Authenticator-App, lies den aktuellen Code für CENTRIC ab und gib ihn ein.",
    "Ist der Code gerade abgelaufen, warte auf den nächsten. Ein bereits benutzter Code wird abgelehnt.",
  ],
  zugang: [
    "Du gibst wie bisher deinen Zugangscode ein.",
    "Danach fragt CENTRIC nach dem sechsstelligen Code aus der Authenticator-App: den aktuellen Code für CENTRIC eingeben.",
    "Ist der Code gerade abgelaufen, warte auf den nächsten. Ein bereits benutzter Code wird abgelehnt.",
  ],
  betreiber: [
    "Du gibst wie bisher den Betreibercode ein. Danach fragt die Anmeldemaske nach dem Code aus der App.",
    "Den Code liest du in der Authenticator-App ab; jeder Code gilt einmal und etwa 30 Sekunden.",
  ],
  verwalter: [
    "Jeder Aufruf mit dem Verwalterschlüssel braucht zusätzlich den aktuellen Code aus der App.",
    "Den Code liest du in der Authenticator-App ab; jeder Code gilt einmal und etwa 30 Sekunden.",
  ],
});

/** Smartphonewechsel je Art. `link` nennt den Ort in der Anwendung (die Oberfläche setzt dort eine Schaltfläche). */
export const WECHSEL = Object.freeze({
  allgemein: "Neues Smartphone? Lege das alte erst beiseite, wenn der neue Faktor eingerichtet ist. Manche Apps können ihre Einträge auf ein "
    + "neues Gerät übertragen (Hilfe der App); dann ändert sich in CENTRIC nichts.",
  konto: "Sonst richte das neue Gerät in CENTRIC ein: Melde dich an und wähle „Gerät für den zweiten Faktor wechseln“. Das braucht dein Passwort und "
    + "einen aktuellen Code vom alten Gerät; bis der Wechsel bestätigt ist, gilt das alte weiter.",
  zugang: "Sonst bittest du die Leitung oder den Betreiber um einen neuen Zugangscode (den Zugang einer Leitung vergibt nur der Betreiber); "
    + "der alte gilt dann nicht mehr, und du richtest den Faktor am neuen Gerät neu ein.",
  betreiber: "Mit einem persönlichen Wiederherstellungscode kommst du bei Geräteverlust weiter; ohne App und Codes ist das Offline-Zurücksetzen auf dem Server nur mit vorher aktivierter optionaler WR-4-Zweitfreigabe und hinterlegter Vertrauensperson möglich (bei deaktiviertem Schalter gesperrt, kein Solo-Reset); danach richtest du den Faktor neu ein.",
  verwalter: "Mit einem persönlichen Wiederherstellungscode arbeitest du weiter; sind App und Codes weg, erneuert der technische Betrieb den Verwalterschlüssel offline; danach richtest du den zweiten Faktor neu ein.",
});

/** Geräteverlust und Kontowiederherstellung je Art. Es werden nur vorhandene Wege genannt; nichts davon schaltet etwas ein. */
export const VERLUST = Object.freeze({
  kopf: "Smartphone verloren oder kaputt? Geh in dieser Reihenfolge vor:",
  konto: [
    "Hast du noch Wiederherstellungscodes? Dann melde dich mit E-Mail-Adresse, Passwort und einem Wiederherstellungscode anstelle des App-Codes an. "
    + "Jeder Code gilt einmal.",
    "Ein Wiederherstellungscode ersetzt aber keinen Gerätewechsel: Dafür und für neue Wiederherstellungscodes verlangt CENTRIC einen Code aus der "
    + "bisherigen App. Sind Gerät und Codes weg, wende dich an den Betreiber (Adresse unten): Er prüft außerhalb der Anwendung, dass du es "
    + "bist, und übergibt dir persönlich einen neuen zweiten Faktor.",
  ],
  zugang: [
    "Hast du noch Wiederherstellungscodes? Dann gib sie anstelle des App-Codes ein.",
    "Sind Gerät und Codes weg, nutze den Weg „Zugang verloren“ (auf der Anmeldeseite unter dem Zweiten Faktor; er ist nur dort verfügbar, "
    + "wo der Betreiber ihn freigeschaltet hat) oder bitte die Leitung oder den Betreiber um einen neuen Zugangscode. Den Zugang einer "
    + "Leitung vergibt nur der Betreiber.",
  ],
  betreiber: [
    "Hast du noch Wiederherstellungscodes? Dann melde dich mit Betreibercode und einem persönlichen Wiederherstellungscode anstelle des App-Codes an (ohne zweite Person). Jeder Code gilt einmal.",
    "Bei Verlust von Gerät und Codes ist das Zurücksetzen offline (Betriebshandbuch) nur mit vorher aktivierter optionaler WR-4-Zweitfreigabe und hinterlegter Vertrauensperson möglich; bei deaktiviertem Schalter ist das Zurücksetzen gesperrt (kein Solo-Reset). Eine Wiederherstellung über das Netz gibt es dafür nicht.",
  ],
  verwalter: [
    "Hast du noch Wiederherstellungscodes? Dann arbeite mit einem persönlichen Wiederherstellungscode anstelle des App-Codes weiter (ohne zweite Person). Jeder Code gilt einmal.",
    "Bei Verlust von Gerät und Codes wendest du dich an den technischen Betrieb, um den Verwalterschlüssel offline zu erneuern. Eine Wiederherstellung über das Netz gibt es dafür nicht.",
  ],
  schluss: "Wichtig: Wiederherstellungscodes und Schlüssel gibst du nie per E-Mail oder Telefon weiter, auch nicht dem Betreiber.",
});
