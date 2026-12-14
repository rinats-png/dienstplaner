/* ==========================================================================
   SICHERUNGEN IN DER OBERFLÄCHE (WP-25) — Texte und Regeln ohne React

   Die Leitung legte Sicherungen schon in der Oberfläche an; zurückspielen
   ging nur über die Schnittstelle (/api/sicherungen, /api/wiederherstellen).
   Hier steht, was die Oberfläche dafür braucht und was sich ohne Browser
   prüfen lässt: wer was darf (dieselben Rollen wie der Server,
   server/lib/sicherungen.mjs), wie ein Listeneintrag heißt, was der
   Bestätigungsdialog sagt und was eine Antwort des Servers für die Leitung
   bedeutet.
   ========================================================================== */

/** Wer Sicherungen sieht und anlegt (RECHTEMATRIX, server/lib/sicherungen.mjs SICHERUNG_ROLLEN). */
export const SICHERUNG_SEHEN = Object.freeze(["leitung", "kunde"]);
/** Wer zurückspielen darf (WIEDERHERSTELLEN_ROLLEN). */
export const ZURUECKSPIELEN = Object.freeze(["leitung"]);

export const darfSicherungenSehen = (rolle) => SICHERUNG_SEHEN.includes(rolle);
export const darfZurueckspielen = (rolle) => ZURUECKSPIELEN.includes(rolle);

/**
 * Die beiden Aktionen, die die Oberfläche (Einstellungen → Sicherungen) aus
 * der Speicherschicht braucht. In einer eigenen Funktion, damit ein Test sie
 * ohne den ganzen App-Baum prüfen kann: Bis zur ersten Fassung von WP-25
 * fehlten sie im Aktionsobjekt der App, die Liste blieb auf „Lädt …“, und
 * ein Klick auf „Zurückspielen“ endete in einem TypeError.
 * @param {{ sicherungen: () => Promise<any[]>, wiederherstellen: (marke: string) => Promise<{status: number, daten?: any}> }} SP
 */
export function sicherungenAktionen(SP) {
  return {
    sicherungenLaden: () => SP.sicherungen(),
    zurueckspielen: (marke) => SP.wiederherstellen(marke),
  };
}

const ZWEI = (n) => String(n).padStart(2, "0");
/** „03.11.2026, 14:05“ in Berliner Zeit; ohne Zeit die Marke selbst. */
export function zeitText(zeit, marke) {
  const d = zeit ? new Date(zeit) : null;
  if (!d || Number.isNaN(d.getTime())) return String(marke || "unbekannt");
  const t = new Intl.DateTimeFormat("de-DE", { timeZone: "Europe/Berlin", day: "2-digit", month: "2-digit",
    year: "numeric", hour: "2-digit", minute: "2-digit" }).formatToParts(d);
  const w = (typ) => (t.find((x) => x.type === typ) || {}).value || "";
  return `${w("day")}.${w("month")}.${w("year")}, ${ZWEI(w("hour"))}:${w("minute")}`;
}

/** Eine Zeile der Liste: wann, welcher Umfang, von wem. */
export function eintragText(e) {
  const umfang = e.umfang === "raum"
    ? "ganzer Raum — zurückgespielt wird nur dieser Betrieb"
    : "dieser Betrieb";
  const wer = e.automatisch
    ? `automatisch${e.durch ? ` (${e.durch})` : ""}`
    : e.durch ? `von ${e.durch}` : "";
  return { titel: zeitText(e.zeit, e.marke), text: [umfang, wer].filter(Boolean).join(" · ") };
}

/**
 * Was vor dem Zurückspielen im Bestätigungsdialog steht — ehrlich, was
 * bleibt und was auf den Stand der Sicherung zurückgeht. Es folgt dem, was
 * `betriebWiederherstellen` (server/lib/sicherungen.mjs) tatsächlich tut;
 * pruefungen/wiederherstellen-ui.test.js belegt jede Aussage am Server.
 */
export const BESTAETIGUNG = Object.freeze({
  umfang: "Zurückgesetzt wird nur der eigene Betrieb. Andere Betriebe im selben Raum bleiben, wie sie sind.",
  bleibt: Object.freeze([
    "Alle Stempel mit ihren Korrekturen und die daraus abgeleiteten Ist-Zeiten dieser Tage. Stempel, die nur die Sicherung kennt, kommen zusätzlich zurück.",
    "Das Protokoll des Betriebs (es bekommt einen Eintrag zur Wiederherstellung) und die Planänderungen.",
    "Vertrags- und Rechnungsangaben, Zugänge und Zustellwege, Bank-, Steuer- und Lohnangaben bestehender Personen sowie anonymisierte Personen.",
    "Die Pflicht zur Planfreigabe samt Datum und Person. Benutzt der Betrieb die Freigabe, die Sicherung aber nicht, bleiben die jetzt freigegebenen Monate zusätzlich erhalten — sonst sähen Beschäftigte danach wieder Entwürfe.",
  ]),
  zurueck: Object.freeze([
    "Der Plan: Einteilungen, Schichtfolge, Freigaben und Planstände.",
    "Personen: Wer erst nach der Sicherung angelegt wurde, fehlt danach (die Stempel bleiben gespeichert); Rollen und Stammdaten gehen auf den alten Stand zurück.",
    "Einstellungen, Dienstarten, Einheiten und das Regelwerk des Betriebs.",
    "Abwesenheiten, Anträge, Wünsche, Mitteilungen und alle übrigen Einträge sowie Ist-Zeiten ohne Stempel. Was seit der Sicherung eingetragen wurde, fehlt danach.",
  ]),
  hinweise: Object.freeze([
    "Der jetzige Stand wird vorher automatisch gesichert und steht danach oben in der Liste; darüber lässt sich das Zurückspielen wieder zurücknehmen.",
    "Zugänge leben dadurch nicht wieder auf: Wer durch das Zurückspielen wieder als beschäftigt gilt (Austritt entfällt, Person kommt zurück), hat danach keinen Zugang mehr. Das gilt auch beim Zurücknehmen des Zurückspielens.",
    "Neu einladen kann die Leitung nur Personen mit einer Rolle unterhalb der Leitung (Zugangscode). Den Zugang einer Leitung und eine Zuordnung über ein E-Mail-Konto kann in der Anwendung niemand neu vergeben.",
    "Aufbewahrungsfristen gelten auch für Zurückgespieltes: Ist die Löschung nach Fristen auf dem Server eingeschaltet, wird Fälliges dabei entfernt, sonst nur gemeldet. Das Ergebnis steht nach dem Zurückspielen hier.",
  ]),
});

/** Der Hinweis zu den Fristen aus der Antwort (WP-26: fristen = { modus, geloescht, faellig, text }). */
export function fristenHinweis(fristen) {
  if (!fristen || typeof fristen !== "object") return null;
  if (fristen.geloescht) return `Nach den Aufbewahrungsfristen entfernt: ${fristen.text}`;
  if (fristen.faellig === null && fristen.text) return fristen.text;          // ungültige Frist: nichts geräumt
  if (fristen.faellig > 0) return fristen.text;                                 // fällig, aber nicht gelöscht
  return null;
}

/** Hinweis bei einem unlesbaren Bestand (503, BESTAND_UNLESBAR). */
export const UNLESBAR_TEXT = "Ein Teil des gespeicherten Bestands ist gerade nicht lesbar. Zurückspielen ist dann auch "
  + "in der Anwendung nicht möglich — mit Absicht: Sonst ginge der unlesbare Teil verloren. Bitte den Betreiber "
  + "verständigen; der Rückweg steht im Betriebshandbuch (BETRIEB-SICHERUNG, Abschnitt 4a „Unlesbare Datei“).";

/** P2-21: Absagen der Wiederherstellung mit eigenem Servertext (503) und ihr Titel. */
export const WIEDERHERSTELLEN_CODES = Object.freeze({
  FACHPRUEFUNG_OFFEN: "Fachprüfung nicht fertig geworden",
  WIEDERHERSTELLEN_ZEIT: "Abgebrochen, nichts zurückgespielt",
  WIEDERHERSTELLEN_BELEGT: "Gerade andere Wiederherstellungen",
});
/** Antwort kam nicht an (Proxy-Zeitgrenze 502/504): Ergebnis offen, nicht „nichts geändert“. */
export const UNKLAR_TEXT = "Die Antwort des Servers kam nicht rechtzeitig an. Ob zurückgespielt wurde, ist unklar. "
  + "Bitte neu laden und prüfen: Steht in der Sicherungsliste eine Sicherung „automatisch vor Wiederherstellung“ "
  + "von eben und zeigt das Änderungsprotokoll „wiederhergestellt“, wurde zurückgespielt. Erst danach gegebenenfalls "
  + "erneut versuchen.";

/**
 * Was eine Antwort von /api/wiederherstellen für die Leitung bedeutet.
 * @param {{ status: number, daten?: any }} a
 * @returns {{ ok: boolean, titel: string, text: string, neuAnmelden?: boolean, neuLaden?: boolean, fristen?: string|null }}
 */
export function ergebnisMeldung({ status, daten } = { status: 0 }) {
  const d = daten || {};
  const nichts = "Es wurde nichts geändert.";
  /* 200 ohne Bestätigung im Rumpf (leer, Zwischenstation) fällt unten auf „Ergebnis unklar“. */
  if (status === 200 && (d.ok === true || d.fristen)) {
    return { ok: true, titel: "Zurückgespielt", neuLaden: true, fristen: fristenHinweis(d.fristen),
      text: "Der Betrieb steht jetzt auf dem Stand der Sicherung. Der vorherige Stand ist als Sicherung abgelegt. "
        + "Bitte neu laden, damit alle Ansichten den neuen Stand zeigen." };
  }
  if (status === 400)
    return { ok: false, titel: "Keine gültige Sicherung",
      text: `Diese Auswahl ist keine gültige Sicherung. ${nichts} Bitte die Liste neu laden.` };
  if (status === 403 && d.neuAnmelden)
    return { ok: false, neuAnmelden: true, titel: "Bitte neu anmelden",
      text: "Zum Zurückspielen muss die Anmeldung jünger als zwanzig Minuten sein. Bitte ab- und wieder anmelden und erneut versuchen." };
  if (status === 403)
    return { ok: false, titel: "Nicht erlaubt",
      text: d.text ? `${d.text} ${nichts}`
        : `Zurückspielen darf nur die Leitung. ${nichts}` };
  if (status === 404)
    return { ok: false, neuLaden: true, titel: "Sicherung nicht gefunden",
      text: `Diese Sicherung gibt es nicht (mehr) oder sie enthält diesen Betrieb nicht — ältere Sicherungen werden ausgedünnt. ${nichts} Bitte die Liste neu laden.` };
  if (status === 409)
    return { ok: false, neuLaden: true, titel: "Inzwischen geändert",
      text: d.text || "Der Bestand hat sich seit dem Laden geändert. Bitte neu laden und erneut bestätigen." };
  if (status === 422)
    return { ok: false, titel: "Sicherung unbrauchbar",
      text: `Aus dieser Sicherung lässt sich kein gültiger Stand bilden${d.text ? `: ${d.text}` : "."} ${nichts} `
        + "Bitte eine andere Sicherung wählen oder den Betreiber verständigen." };
  if (status === 429)
    return { ok: false, titel: "Gerade zu viele Versuche", text: "Bitte in einigen Minuten noch einmal versuchen." };
  if (status === 503 && d.code === "BESTAND_UNLESBAR")
    return { ok: false, titel: "Nicht lesbar", text: UNLESBAR_TEXT };
  /* P2-21 (Delta-Review #419): eigene Absagen der Fachprüfung beim Wiederherstellen — der Server sagt selbst, ob ein
     erneuter Versuch hilft und ob er zur Bremse zählt; kein pauschales „in einer Minute noch einmal“. */
  if (status === 503 && WIEDERHERSTELLEN_CODES[d.code])
    return { ok: false, titel: WIEDERHERSTELLEN_CODES[d.code],
      text: typeof d.text === "string" && d.text ? d.text : nichts };
  /* Proxy-Zeitgrenze (502/504): Die Antwort kam nicht an — ob der Server noch geschrieben hat, ist offen. */
  if (status === 502 || status === 504)
    return { ok: false, neuLaden: true, titel: "Ergebnis unklar", text: UNKLAR_TEXT };
  if (status === 503)
    return { ok: false, titel: "Gerade nicht möglich",
      text: `Der Server ist gerade ausgelastet oder wird neu gestartet. ${nichts} Bitte in einer Minute noch einmal versuchen.` };
  /* Delta-Review 2 #419: 401 — der Server hat die Anfrage gar nicht angenommen, also sicher nichts geändert. */
  if (status === 401)
    return { ok: false, neuAnmelden: true, titel: "Bitte neu anmelden",
      text: `Die Anmeldung ist abgelaufen. ${nichts} Bitte neu anmelden und erneut versuchen.` };
  /* Netzwerkfehler NACH dem Senden (fehlerNachSenden): Ob der Server geschrieben hat, ist offen. */
  if (status === 0 && d.unklar)
    return { ok: false, neuLaden: true, titel: "Ergebnis unklar", text: UNKLAR_TEXT };
  /* Status 0 ohne `unklar`: Die Anfrage ging nicht hinaus (speicher.js prüft vor dem Senden) — nichts geändert. */
  if (status === 0)
    return { ok: false, titel: "Nicht zurückgespielt", text: d.fehler || "Keine Verbindung zum Server." };
  /* Alles Übrige (etwa 500): Der Server kann schon geschrieben haben — keine Behauptung „nichts geändert“. */
  return { ok: false, neuLaden: true, titel: "Ergebnis unklar", text: UNKLAR_TEXT };
}

/**
 * Ein Fehler, den der Aufruf NACH dem Senden wirft (speicher.js `ruf`): 401 wirft „nicht-angemeldet“ — dann hat der
 * Server nichts angenommen; alles andere (Netz weg, Verbindung abgebrochen) lässt das Ergebnis offen. Nie roher Text.
 * @param {any} e
 * @returns {{ status: number, daten: any }}
 */
export function fehlerNachSenden(e) {
  if (e && e.message === "nicht-angemeldet") return { status: 401, daten: {} };
  return { status: 0, daten: { unklar: true } };
}
