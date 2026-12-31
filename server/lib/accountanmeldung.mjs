/* ==========================================================================
   ANMELDUNG MIT ACCOUNT — E-Mail und Passwort

   Diese Datei beantwortet zwei Fragen und keine dritte:

     Wer ist das?            anmelden(store, { email, passwort })
     Gilt diese Sitzung?     sitzungPruefen(store, token)

   Was jemand darf, steht hier nicht. Eine Account-Sitzung ist eine
   AUTHENTIFIZIERUNG — der Beleg, dass eine E-Mail-Adresse und ein Passwort
   zusammengehören. Sie ist keine AUTORISIERUNG: Sie nennt keinen Betrieb,
   keine Rolle, keine Person, und sie berechtigt zu keinem Zugriff auf
   irgendeinen Bestand.

   Der Weg vom Account in einen Betrieb führt über eine Mitgliedschaft
   (accounts.mjs) und wird in einem eigenen, späteren Vorgang gegangen. Er
   ist in dieser Datei nicht vorbereitet, nicht angedeutet und nicht
   abkürzbar: `anmelden` liest keine Mitgliedschaft, gibt keine zurück und
   verrät nicht, ob es eine gibt.

   Warum das so scharf getrennt gehört: Die Rechtearchitektur leitet jedes
   Schreibrecht aus der Rolle der PERSON im Bestand ab (`wirksameRolle` in
   rechte.mjs). Eine Account-Sitzung trägt keine Person. Reicht sie jemand
   trotzdem in die Rechteprüfung, kommt `undefined` heraus und daraus
   `SCHREIBEN_NEIN` — kein Recht, nicht einmal Leserecht auf einen Raum.
   Genau so soll es sein, und genau das prüft eine Prüfung mit.

   ---------------------------------------------------------------------------
   Der Ablauf einer Anmeldung

     1. Adresse normalisieren (adressen.mjs). Ohne brauchbare Adresse gibt
        es nichts zu suchen.
     2. Account zur Adresse lesen — oder nicht finden.
     3. Prüfwert rechnen. IMMER, auch wenn es den Account nicht gibt oder
        er kein Passwort trägt: dann gegen einen Blindwert. Sonst
        unterscheidet die Antwortzeit „kenne ich nicht" von „falsches
        Passwort", und wer viele Adressen durchprobiert, hat am Ende die
        Kundenliste.
     4. Urteilen, in dieser Reihenfolge: unbekannt, ohne Passwort, falsches
        Passwort, gesperrt, nicht aktiv, Adresse unbestätigt. Das Passwort
        zuerst, damit niemand ohne richtiges Passwort etwas über den
        Zustand eines Kontos erfährt — auch nicht über einen Umweg.
     5. Sitzung anlegen (accountsitzungen.mjs), mit der Epoche des Kontos.
     6. Zeitpunkt der Anmeldung vermerken — nachgelagert und bestenfalls:
        Ein Fehler dabei darf eine gelungene Anmeldung nicht kippen.

   Nach außen gibt es genau einen Hinweis für jede Absage. Der `grund` ist
   für das Protokoll, nicht für eine Antwort: „gesperrt" oder „unbestaetigt"
   an den Klienten zu geben, wäre die Auskunft, dass es dieses Konto gibt.
   Die Ebene darüber (später der Endpunkt) reicht ausschließlich `hinweis`
   heraus.

   ---------------------------------------------------------------------------
   Transparentes Neurechnen des Prüfwerts ohne Epochenwechsel (SI-P14)

   `veraltet()` (passwoerter.mjs) erkennt ältere scrypt-Kennwerte (z. B.
   N = 32768 nach Anhebung auf N = 131072). Nach erfolgreicher Anmeldung
   (inkl. ggf. zweitem Faktor) rechnet `anmelden()` den Prüfwert still neu
   und schreibt ihn über `passwortPruefwertErneuern()` (CAS-geschützt, ohne
   `epoche`, `passwortGeaendert`, Sicherungsschlüssel oder Kalender-Feeds
   anzufassen). Ein technischer Fehler dabei bricht eine gültige Anmeldung
   nie ab.

   ---------------------------------------------------------------------------
   Gleichzeitigkeit und ihre Grenze

   Zwei Anmeldungen desselben Menschen stören sich nicht: Jede legt ihren
   eigenen Datensatz unter einem eigenen, zufälligen Schlüssel an. Zwei
   Abmeldungen desselben Merkmals stören sich auch nicht — Löschen ist
   wiederholbar, und ein unbekanntes Merkmal ist kein Fehler.

   Der einzige gemeinsam beschriebene Datensatz ist der Account selbst
   (`letzteAnmeldung`), und accounts.mjs serialisiert ihn je Schlüssel. Wie
   überall in dieser Anwendung gilt dabei: Die Reihe ist prozesslokal und
   trägt EINEN schreibenden Prozess. Bei mehreren Instanzen bräuchte die
   Ablage bedingtes Schreiben. Für Sitzungen ist das kein Problem — sie
   werden nie gemeinsam beschrieben —, für `letzteAnmeldung` wäre der
   schlimmste Ausgang ein verlorener Zeitstempel.

   ---------------------------------------------------------------------------
   Was hier NICHT ist

   Kein HTTP, keine Route, kein Cookie, keine Bremse, kein Protokoll. Diese
   Datei kennt keine Anfrage. Die Bremse gehört zum Endpunkt und muss dort
   mit einer ausdrücklich eingetragenen Bremsart kommen (schutz.mjs) —
   ohne Endpunkt gibt es nichts zu bremsen, und eine Bremsart ohne Aufrufer
   wäre eine Zusage ohne Deckung.

   Für ein späteres HttpOnly-Cookie ist alles vorbereitet und nichts
   entschieden: Das Merkmal ist cookie-taugliches base64url
   (accountsitzungen.mjs), der Server prüft die Herkunft
   zustandsveränderlicher Anfragen schon heute (`herkunftErlaubt` in
   schutz.mjs) — das ist die Grundlage, auf der ein Cookie ohne CSRF-Loch
   möglich wird. Solange das Merkmal im Kopf `authorization` steht, schickt
   ein fremdes Blatt es nicht mit.
   ========================================================================== */

import { kontofaktorBenachrichtigen } from "./kontofaktor-benachrichtigung.mjs";
import { randomBytes } from "node:crypto";
import { mailNormieren, mailBrauchbar } from "./adressen.mjs";
import { passwortPruefen, passwortAblegen, veraltet } from "./passwoerter.mjs";
import {
  accountLesenPerMailStreng, accountLesenPerId, anmeldungVermerken, accountAendern,
  passwortPruefwertErneuern, accountFeedsBeiEpocheWiderrufen,
} from "./accounts.mjs";
import { zweifaktorEinrichtungVerwerfen } from "./zweifaktor.mjs";
import { rollenPflicht } from "./betreiber-zweifaktor.mjs";
import { kontoZugangImBuch, kontoFaktorPflichtImBuch, passwortAbgeloestImBuch } from "./kontowiderrufbuch.mjs";
import {
  accountSitzungAnlegen, accountSitzungLesen, accountSitzungBeenden,
  accountSitzungenBeenden, accountSitzungsId,
} from "./accountsitzungen.mjs";
import { arbeitssitzungenBeenden } from "./arbeitssitzung.mjs";
import {
  kontoFaktorId, kontoFaktorStand, kontoFaktorBeginnen, kontoFaktorVorpruefen,
  kontoFaktorBestaetigen, kontoFaktorPruefen, kontoFaktorAktiv, kontoWiederherstellungNeu,
  kontoFaktorWechselBeginnen, kontoFaktorWechselBestaetigen, kontoFaktorWechselVorpruefen,
} from "./kontofaktor.mjs";
import {
  ersteinrichtungFuerKonto, ersteinrichtungEinloesen, ersteinrichtungFehlversuch,
} from "./zugangscode-ersteinrichtung.mjs";

/** OPT-1-F, Option A (Befund 1): Die Einrichtung des zweiten Faktors am Konto
    verlangt neben Adresse und Passwort den Ersteinrichtungscode dieses Kontos.
    Diesen Satz sieht nur, wer das Passwort kennt; er sagt nicht, ob ein Code
    fehlte, abgelaufen, verbraucht, gesperrt oder fremd war. */
/** E-16 (Review W10 L-13): Der Gerätewechsel gilt, aber Epoche oder Abmelden danach scheiterten — die neuen
    Wiederherstellungscodes gingen nicht hinaus. */
export const HINWEIS_WECHSEL_NEU_ANMELDEN =
  "Das neue Gerät gilt, das alte nicht mehr. Nicht alle bisherigen Sitzungen ließen sich beenden; sie gelten trotzdem "
  + "nicht mehr. Die neuen Wiederherstellungscodes konnten nicht angezeigt werden: Bitte mit Passwort und Code aus der "
  + "neuen App anmelden und die Wiederherstellungscodes neu erzeugen (WR-2).";
/** Entscheidung (4), Option A: übergebener Faktor — zuerst das Gerät wechseln. */
export const HINWEIS_WECHSEL_PFLICHT =
  "Dein zweiter Faktor wurde vom Betreiber neu übergeben. Bevor du dich anmelden kannst, wechsle bitte sofort das "
  + "Gerät: mit Passwort und dem nächsten Code aus der App den Wechsel beginnen, dann mit dem ersten Code der neu "
  + "eingerichteten App bestätigen. Danach gilt nur noch dein eigenes Geheimnis.";
export const HINWEIS_ERSTEINRICHTUNG =
  "Für die Einrichtung des zweiten Faktors ist der gültige Ersteinrichtungscode dieses Kontos nötig. Es gibt ihn in "
  + "der Anwendung bei der Verwaltung des Betriebs (für den ersten Zugang eines Betriebs beim Betreiber); er gilt 72 Stunden.";
/* Koordinator 2026-12-03 (wie die Absage zweifaktor-pflicht in funktionen/anmeldung.mjs): keine Rollenbezeichnung im Hinweis. */
/** OPT-1-F, Befund 3: Der Faktor ist aktiv, aber nicht jede frühere Sitzung
    ließ sich wegräumen. Sie gelten trotzdem nicht mehr (Sitzung ohne Faktor
    bei aktivem Faktor); es entsteht keine Sitzung. */
export const HINWEIS_FAKTOR_AKTIV_NEU_ANMELDEN =
  "Der zweite Faktor ist eingerichtet und aktiv. Nicht alle bisherigen Sitzungen ließen sich beenden; sie gelten "
  + "nicht mehr. Bitte mit Passwort und dem Code aus der App neu anmelden.";

/** OPT-1-F: Passwort richtig, aber für dieses Konto ist ein zweiter Faktor
    eingerichtet und er fehlt. Diesen Satz sieht nur, wer das Passwort kennt. */
export const HINWEIS_FAKTOR_FEHLT =
  "Für dieses Konto ist ein zweiter Faktor eingerichtet. Bitte den Code aus der App eingeben.";
/** OPT-1-F: Code aus der App falsch oder schon verwendet. */
export const HINWEIS_FAKTOR_FALSCH = "Der zweite Faktor stimmt nicht.";
/** OPT-1-F: Der Faktor lässt sich nicht prüfen (Ablage, Pfeffer). Keine Sitzung. */
export const HINWEIS_FAKTOR_NICHT_PRUEFBAR =
  "Der zweite Faktor lässt sich gerade nicht prüfen. Bitte später erneut versuchen.";

/** BE-2 A1 (kontowiderrufbuch.mjs): Für das Konto war ein zweiter Faktor aktiv, die (zurückgespielte) Ablage zeigt
    keinen — oder nur den gesperrten Platzhalter. Keine Anmeldung, keine Neueinrichtung mit dem Passwort, nie wird das
    Geheimnis zurückgelegt. Diesen Satz sieht nur, wer das Passwort kennt. Der Weg hinaus ist ein Betreiberschritt
    (BETRIEBSHANDBUCH.md, Wiederherstellung; docs/acc45/ABNAHME-V4-BE2-A1-ZWEITER-FAKTOR.md §6). */
export const HINWEIS_FAKTOR_RUECKSPRUNG =
  "Für dieses Konto war ein zweiter Faktor eingerichtet, der im wiederhergestellten Datenstand fehlt. Die Anmeldung "
  + "bleibt gesperrt, bis der Betreiber den Fall geklärt hat. Bitte wende dich an die Leitung oder den Betreiber.";

/** Der eine Satz für jede fehlgeschlagene Anmeldung. Er unterscheidet
    nicht zwischen unbekannter Adresse, falschem Passwort, gesperrtem und
    unbestätigtem Konto — jede Unterscheidung wäre eine Auskunft darüber,
    wer hier Kunde ist. */
export const HINWEIS_ANMELDUNG =
  "E-Mail-Adresse oder Passwort stimmen nicht.";

/** Wenn die Anmeldung selbst gelungen ist und danach die Ablage streikt.
    Diesen Satz sieht nur, wer die richtigen Angaben hatte — er verrät
    deshalb nichts. */
export const HINWEIS_SPEICHERN =
  "Das hat gerade nicht geklappt. Bitte versuche es noch einmal.";

/** Der Satz für eine Sitzung, die nicht mehr gilt. Auch er ist einer für
    alle Gründe: abgelaufen, untätig, entwertet, gesperrt. */
export const HINWEIS_SITZUNG =
  "Die Sitzung ist abgelaufen. Bitte melde dich neu an.";

/* --------------------------------------------------------------------------
   DER BLINDWERT

   Ein echter scrypt-Prüfwert über ein Zufallspasswort, das niemand kennt
   und das nirgends steht. Gegen ihn wird gerechnet, wenn es den Account
   nicht gibt oder er kein Passwort trägt: dieselbe Funktion, dieselben
   Kennwerte, dieselbe Rechenzeit. Das Ergebnis ist immer falsch — darauf
   kommt es nicht an, sondern darauf, dass es genauso lange dauert.

   Erst bei Bedarf gerechnet und dann behalten: Beim Start des Prozesses
   wäre es eine halbe Sekunde Verzögerung für einen Wert, den vielleicht
   niemand braucht.
   -------------------------------------------------------------------------- */
let blindwert = null;

async function blind() {
  if (!blindwert) blindwert = await passwortAblegen(randomBytes(24).toString("base64url"));
  return blindwert;
}

/** Trägt dieser Account einen Prüfwert im heutigen Format? */
const hatPruefwert = (konto) =>
  !!konto && typeof konto.passwort === "string" && konto.passwort.startsWith("s1$");

/**
 * Die Prüfung von Adresse und Passwort — Schritte 1 bis 4 oben, ohne Sitzung.
 * Gemeinsam für die Anmeldung und für die Einrichtung des zweiten Faktors
 * (OPT-1-F): Beide verlangen denselben Nachweis, und es gibt ihn nur hier.
 *
 * @param {object} store
 * @param {{email?: unknown, passwort?: unknown}} o
 * @returns {Promise<{ok: true, konto: any}|{ok: false, grund: string, hinweis: string}>}
 */
async function zugangPruefen(store, { email, passwort }) {
  /** @type {(grund: string) => {ok: false, grund: string, hinweis: string}} */
  const absage = (grund) => ({ ok: false, grund, hinweis: HINWEIS_ANMELDUNG });

  const emailNorm = mailNormieren(email);
  /* Eine unbrauchbare Adresse kostet keinen scrypt-Durchlauf: Es gibt
     keinen Account, den sie treffen könnte, und die Antwortzeit verrät
     hier nur, dass die Eingabe keine Adresse war — nichts über einen
     Bestand. Andersherum wäre jeder Unsinn eine halbe Sekunde Rechenzeit,
     und das ist ein Angriff auf den Server. */
  if (!mailBrauchbar(emailNorm)) return absage("adresse");

  let konto;
  try { konto = await accountLesenPerMailStreng(store, emailNorm); }
  catch { return { ok: false, grund: "lesen", hinweis: HINWEIS_FAKTOR_NICHT_PRUEFBAR }; }

  /* Immer rechnen, dann urteilen. */
  const gegen = hatPruefwert(konto) ? konto.passwort : await blind();
  const stimmt = await passwortPruefen(
    typeof passwort === "string" ? passwort : "", gegen);

  if (!konto) return absage("unbekannt");
  if (!hatPruefwert(konto)) return absage("ohne-passwort");
  if (!stimmt) return absage("passwort");
  /* BE-1 Rest (kontowiderrufbuch.mjs): Ein abgelöster Prüfwert, den eine zurückgespielte Ablage wieder trägt, gilt
     nicht — nach außen genau wie ein falsches Passwort (derselbe Satz, derselbe Status, die Bremse zählt mit), intern
     der Grund „passwort-abgeloest“. Erst nach dem richtigen Passwort gefragt (keine Auskunft an Unbekannte); ist das
     Buch nicht prüfbar, wirft es (fail-closed, der Endpunkt antwortet 503). */
  if (await passwortAbgeloestImBuch(store, konto.id, konto.passwort)) return absage("passwort-abgeloest");
  if (konto.status === "gesperrt") return absage("gesperrt");
  /* „eingeladen" heißt: Es gibt den Platz, aber noch niemanden darauf.
     Ein Passwort allein macht daraus keine Anmeldung. */
  if (konto.status !== "aktiv") return absage("nicht-aktiv");
  if (!konto.emailVerifiziertAm) return absage("unbestaetigt");
  /* BE-1 (kontowiderrufbuch.mjs): Eine Sperre im Konto-Widerrufbuch gilt, auch wenn eine zurückgespielte Ablage das
     Konto „aktiv“ zeigt. Erst nach dem Passwort gefragt (keine Auskunft an Unbekannte). Ist das Buch nicht prüfbar,
     wirft es (fail-closed, der Endpunkt antwortet 503). */
  if (await kontoZugangImBuch(store, konto.id, { ohneRaum: true })) return absage("gesperrt");
  return { ok: true, konto };
}

/** Derselbe erste Faktor (Adresse und Passwort) für die Zustimmung einer zweiten Leitung mit E-Mail-Konto
    (lib/einladungen.mjs) — keine eigene, schwächere Prüfung. Wirft bei nicht prüfbarem Buch (fail-closed). */
export const kontoZugangPruefen = zugangPruefen;

/**
 * Das Tor vor jeder Prüfung eines Codes aus der App (OPT-1-F). Gestellt vom
 * Endpunkt — diese Datei kennt keine Bremse. Gerufen wird es erst, wenn das
 * Passwort stimmte: Wer nur die Adresse kennt, kann den Faktor eines anderen
 * nicht sperren. `null` heißt frei; sonst keine Prüfung.
 * @typedef {(faktorId: string) => Promise<null|{wartet?: number, nichtPruefbar?: boolean}>} FaktorTor
 */

/**
 * BE-2 A1: Fehlt ein Pflicht-Faktor nach einem Rücksprung? Ja, wenn die Ablage den gesperrten Platzhalter trägt oder
 * das Konto-Widerrufbuch den Faktor als Pflicht kennt und die Ablage keinen aktiven zeigt. Wirft, wenn das Buch nicht
 * prüfbar ist. @param {object} store @param {string} accountId @param {{aktiv: boolean, ruecksprungSperre?: boolean}} stand
 */
async function faktorRuecksprung(store, accountId, stand) {
  if (stand.ruecksprungSperre) return true;
  return !stand.aktiv && await kontoFaktorPflichtImBuch(store, accountId);
}
const ruecksprungAbsage = () => ({ ok: /** @type {false} */ (false), grund: "zweifaktor-ruecksprung",
  hinweis: HINWEIS_FAKTOR_RUECKSPRUNG });

/**
 * Prüft den zweiten Faktor eines Kontos bei der Anmeldung. Fail-closed:
 * Lesefehler, fehlender Pfeffer, Tor nicht frei — jeweils kein Ja.
 * @param {object} store
 * @param {any} konto
 * @param {unknown} zweifaktor
 * @param {FaktorTor|null} faktorTor
 * @returns {Promise<{ok: true, mitFaktor: boolean}|{ok: false, grund: string, hinweis: string, wartet?: number}>}
 */
async function faktorDerAnmeldung(store, konto, zweifaktor, faktorTor) {
  const nichtPruefbar = (grund) => ({ ok: /** @type {false} */ (false), grund,
    hinweis: HINWEIS_FAKTOR_NICHT_PRUEFBAR });
  let stand;
  try { stand = await kontoFaktorStand(store, konto.id); }
  catch { return nichtPruefbar("faktor-lesen"); }
  /* BE-2 A1: War der Faktor einmal aktiv (Konto-Widerrufbuch), gilt keine Anmeldung ohne ihn — auch wenn eine
     zurückgespielte Ablage keinen zeigt. Ist das Buch nicht prüfbar, wirft es (fail-closed, 503). */
  if (await faktorRuecksprung(store, konto.id, stand)) return ruecksprungAbsage();
  /* Kein Faktor eingerichtet: die Sitzung ist eine Identität ohne Faktor,
     wie bisher. Was sie darf, entscheidet die Betriebsauswahl. */
  if (!stand.aktiv) return { ok: true, mitFaktor: false };
  /* Ist der Faktor eingerichtet, verlangt JEDE Anmeldung ihn — mit oder
     ohne Pflicht. Ein Passwort allein ergibt dann keine Sitzung. */
  const code = typeof zweifaktor === "string" ? zweifaktor.trim() : "";
  if (!code) return { ok: false, grund: "zweifaktor-erforderlich", hinweis: HINWEIS_FAKTOR_FEHLT };
  if (faktorTor) {
    const t = await faktorTor(kontoFaktorId(konto.id));
    if (t && t.nichtPruefbar) return nichtPruefbar("faktor-bremse");
    if (t) return { ok: false, grund: "zweifaktor-gebremst", hinweis: HINWEIS_FAKTOR_FALSCH,
      wartet: Number(t.wartet) || 0 };
  }
  let p;
  try { p = await kontoFaktorPruefen(store, konto.id, code); }
  catch { return nichtPruefbar("faktor-lesen"); }
  if (!p.ok) {
    if (p.grund === "pfeffer") return nichtPruefbar("faktor-pfeffer");
    /* WR-2: Schlüsselepoche nicht feststellbar — kein Wiederherstellungscode gilt (503, keine Sitzung). */
    if (p.grund === "epoche") return nichtPruefbar("faktor-epoche");
    /* BE-2 A1: Code eingelöst, Konto-Widerrufbuch aber nicht beschrieben — keine Sitzung (503), Nachtrag hält ihn fest. */
    if (p.grund === "buch") return nichtPruefbar("faktor-buch");
    return { ok: false, grund: p.grund === "wiederholt" ? "zweifaktor-wiederholt" : "zweifaktor-falsch",
      hinweis: HINWEIS_FAKTOR_FALSCH };
  }
  /* Entscheidung (4), Option A: Ein vom Betreiber übergebener Faktor (der Betreiber kennt sein Geheimnis) ergibt keine
     Sitzung — erst der Gerätewechsel (Passwort + Code, ohne Sitzung) beendet die Übergabe. */
  if (stand.uebergeben) return { ok: false, grund: "zweifaktor-wechsel-pflicht", hinweis: HINWEIS_WECHSEL_PFLICHT };
  return { ok: true, mitFaktor: true };
}

/**
 * Meldet einen Account an.
 *
 * OPT-1-F: Ist für das Konto ein zweiter Faktor eingerichtet, gehört der Code
 * aus der App (`zweifaktor`) zur Anmeldung; ohne ihn oder mit falschem Code
 * entsteht keine Sitzung. Bestanden, trägt die Sitzung `zweifaktor: true` —
 * die einzige Grundlage, auf der die Betriebsauswahl unter Pflicht eine
 * Leitungs-, Planungs- oder Kundensitzung öffnet.
 *
 * @param {object} store  Ablage „centric" — dort liegen die Accounts
 * @param {{email?: unknown, passwort?: unknown, zweifaktor?: unknown,
 *          faktorTor?: (FaktorTor|null), jetzt?: () => number,
 *          sitzungsAblage?: (object|null)}} [o]
 * @returns {Promise<{ok: true, token: string, gueltigBis: number,
 *     accountId: string, epoche: number, zweifaktor?: true}
 *   |{ok: false, grund: string, hinweis: string, wartet?: number}>}
 */
export async function anmelden(store, { email, passwort, zweifaktor = undefined,
  faktorTor = null, jetzt = Date.now, sitzungsAblage = null } = {}) {
  const z = await zugangPruefen(store, { email, passwort });
  if ("grund" in z) return z;
  const konto = z.konto;

  const f = await faktorDerAnmeldung(store, konto, zweifaktor, faktorTor);
  if ("grund" in f) return f;

  const epoche = Number(konto.epoche) || 1;
  const sitzung = await accountSitzungAnlegen(
    { accountId: konto.id, epoche, ...(f.mitFaktor ? { zweifaktor: true } : {}) },
    { jetzt, ablage: sitzungsAblage });
  if (!sitzung.ok) {
    /* Ohne Sitzung keine Anmeldung. Kein halbes Ergebnis, kein Merkmal,
       das später doch noch gilt. */
    return { ok: false,
      grund: "grund" in sitzung ? String(sitzung.grund) : "speichern",
      hinweis: HINWEIS_SPEICHERN };
  }

  /* Nachgelagert und bestenfalls: Der Zeitstempel ist eine Auskunft für
     den Menschen, kein Teil der Anmeldung. */
  try { await anmeldungVermerken(store, konto.id); } catch { /* egal */ }

  /* SI-P14: Veraltete scrypt-Prüfwerte nach vollständiger Anmeldung (inkl.
     2FA) transparent und ohne Epochenwechsel auf aktuelle Kennwerte heben. */
  if (typeof passwort === "string" && veraltet(konto.passwort)) {
    try {
      const neuPruefwert = await passwortAblegen(passwort);
      await passwortPruefwertErneuern(store, konto.id, konto.passwort, neuPruefwert);
    } catch { /* Technisches Neurechnen darf eine gültige Anmeldung nie abbrechen. */ }
  }

  return { ok: true, token: sitzung.token, gueltigBis: sitzung.gueltigBis,
    accountId: konto.id, epoche, ...(f.mitFaktor ? { zweifaktor: /** @type {true} */ (true) } : {}) };
}

/** Die Aktionen am zweiten Faktor eines Kontos. Kein Abschalten: Wechsel und
    Verlust gehören zur Wiederherstellung (WR-3 bis WR-9), nicht hierher.
    `wiederherstellung-neu` (WR-2): neue Wiederherstellungscodes, nur mit
    Adresse, Passwort UND frischem Code aus der App. */
export const KONTO_FAKTOR_AKTIONEN = Object.freeze(["stand", "beginnen", "bestaetigen", "wiederherstellung-neu",
  /* E-16: Gerätewechsel — Adresse, Passwort und frischer Code des alten Geräts; Bestätigung mit dem neuen. */
  "wechsel-beginnen", "wechsel-bestaetigen"]);

/** WR-2: Neugenerierung nur mit dem aktuellen Code aus der App (kein Wiederherstellungscode). */
export const HINWEIS_NEU_NUR_TOTP =
  "Neue Wiederherstellungscodes gibt es nur mit dem aktuellen Code aus der App, nicht mit einem Wiederherstellungscode.";

/**
 * Den zweiten Faktor eines Kontos einrichten (OPT-1-F).
 *
 * Ausweis ist dasselbe wie bei der Anmeldung — Adresse und Passwort —, nicht
 * das Cookie: Wer nur ein abgegriffenes Sitzungsmerkmal hat, richtet hier
 * nichts ein (dasselbe Muster wie bei Zugangscodes, betreiber-zweifaktor.mjs).
 *
 *   stand        aktiv/ausstehend, sonst nichts
 *   beginnen     Geheimnis und otpauth-Adresse, genau einmal. Ein aktiver
 *                Faktor oder eine laufende Einrichtung wird nicht
 *                überschrieben. Verlangt den gültigen Ersteinrichtungscode
 *                des Kontos (Option A, Befund 1), verbraucht ihn nicht.
 *   bestaetigen  erster Code aus der App, mit demselben Ersteinrichtungscode.
 *                Reihenfolge, fail-closed:
 *                1. Code aus der App prüfen, ohne zu speichern (falsch: zählt
 *                   am Ersteinrichtungscode, nach fünf ist er gesperrt),
 *                2. ALLE Sitzungen des Kontos beenden (samt Arbeitssitzungen) —
 *                   scheitert das, wird nicht aktiviert und nichts verbraucht,
 *                3. Ersteinrichtungscode verbrauchen und aktivieren, als
 *                   Einheit (scheitert die Aktivierung nachweislich ohne
 *                   aktiven Faktor, gilt der Code weiter),
 *                4. Epoche des Kontos erhöhen (entwertet jede vorher angelegte
 *                   Sitzung) und noch einmal beenden (was dazwischen entstand) —
 *                   scheitert eins davon, bleibt der Faktor aktiv, die Antwort
 *                   ist eine Absage ohne Wiederherstellungscodes, und keine
 *                   Sitzung ohne Faktor gilt mehr (Befund 3).
 *                Danach gilt nur noch Passwort plus Code aus der App.
 *
 * Es entsteht nie eine Sitzung. Codes und Geheimnis stehen nur im
 * Rückgabewert, nie in einem Protokoll.
 *
 * @param {object} store
 * @param {{email?: unknown, passwort?: unknown, aktion?: unknown, zweifaktor?: unknown,
 *   ersteinrichtungscode?: unknown, faktorTor?: (FaktorTor|null), sitzungsAblage?: (object|null)}} o
 * @returns {Promise<{ok: true, daten: Record<string, unknown>, sitzungenBeendet?: number,
 *   kalenderFeeds?: {widerrufen: number, fehler: number}}
 *   |{ok: false, grund: string, hinweis: string, wartet?: number, gewechselt?: boolean}>}
 */
export async function kontoFaktorAktion(store, { email, passwort, aktion, zweifaktor,
  ersteinrichtungscode = undefined, faktorTor = null, sitzungsAblage = null } = {}) {
  const z = await zugangPruefen(store, { email, passwort });
  if ("grund" in z) return z;
  const id = z.konto.id;
  const nein = (grund, hinweis) => ({ ok: /** @type {false} */ (false), grund, hinweis });
  const nichtPruefbar = (grund) => nein(grund, HINWEIS_FAKTOR_NICHT_PRUEFBAR);
  const a = typeof aktion === "string" ? aktion : "";
  if (!KONTO_FAKTOR_AKTIONEN.includes(a))
    return nein("aktion-unbekannt", `Unbekannte Aktion. Erlaubt: ${KONTO_FAKTOR_AKTIONEN.join(", ")}.`);

  let stand;
  try { stand = await kontoFaktorStand(store, id); } catch { return nichtPruefbar("faktor-lesen"); }

  /* BE-2 A1: Fehlt ein Pflicht-Faktor nach einem Rücksprung, richtet das Passwort (auch mit einem — womöglich wieder
     gültigen — Ersteinrichtungscode) keinen neuen ein, und es gibt keine neuen Wiederherstellungscodes. Kein
     Zurücklegen des Geheimnisses. Buch nicht prüfbar: wirft (503). */
  if (await faktorRuecksprung(store, id, stand)) return ruecksprungAbsage();

  if (a === "stand") return { ok: true, daten: { aktiv: stand.aktiv, ausstehend: stand.ausstehend,
    wiederherstellungUebrig: stand.aktiv ? (stand.wiederherstellungUebrig ?? 0) : 0,
    wiederherstellungNeuNoetig: stand.wiederherstellungNeuNoetig === true,
    pflicht: z.konto.faktorPflicht === true || rollenPflicht(),
    ...(stand.uebergeben ? { wechselPflicht: true } : {}) } };
  /* Entscheidung (4), Option A: Solange der Faktor „übergeben“ ist, gilt nur der Wechselweg. */
  if (stand.uebergeben && a !== "wechsel-beginnen" && a !== "wechsel-bestaetigen")
    return nein("zweifaktor-wechsel-pflicht", HINWEIS_WECHSEL_PFLICHT);

  /* WR-2: Neue Wiederherstellungscodes — nur nach vollständiger, frischer Authentifizierung: Adresse und Passwort
     (oben, zugangPruefen) UND ein frischer Code aus der App. Ein Wiederherstellungscode oder ein Nachweis genügt nie
     (Entscheidungen 8 und 9). Kein Ersteinrichtungscode: Der Faktor ist schon aktiv, eingerichtet wird nichts.
     Gebremst wie die Anmeldung (derselbe Zähler je Faktor und Herkunft), damit die Neugenerierung kein zusätzlicher
     Rateweg ist. Prüfen, Erzeugen und Ersetzen unter einer Sperre (zweifaktor.mjs, wiederherstellungNeu); danach gilt
     keiner der bisherigen Codes. Es entsteht keine Sitzung, und keine bestehende wird berührt. */
  if (a === "wiederherstellung-neu") {
    if (!stand.aktiv) return nein("faktor-nichts", "Für dieses Konto ist kein zweiter Faktor eingerichtet.");
    const code = typeof zweifaktor === "string" ? zweifaktor.trim() : "";
    if (!code) return nein("zweifaktor-erforderlich", "Bitte den aktuellen Code aus der App angeben.");
    if (faktorTor) {
      const t = await faktorTor(kontoFaktorId(id));
      if (t && t.nichtPruefbar) return nichtPruefbar("faktor-bremse");
      if (t) return { ...nein("zweifaktor-gebremst", HINWEIS_FAKTOR_FALSCH), wartet: Number(t.wartet) || 0 };
    }
    if (!/^\d{6}$/.test(code.replace(/\s/g, ""))) return nein("zweifaktor-falsch", HINWEIS_NEU_NUR_TOTP);
    let r;
    try { r = await kontoWiederherstellungNeu(store, id, code); } catch { return nichtPruefbar("faktor-lesen"); }
    if (!r.ok) {
      const g = "grund" in r ? r.grund : "";
      if (g === "pfeffer") return nichtPruefbar("faktor-pfeffer");
      if (g === "epoche") return nichtPruefbar("faktor-epoche");
      if (g === "buch") return nichtPruefbar("faktor-buch");
      if (g === "nicht-aktiv") return nein("faktor-nichts", "Für dieses Konto ist kein zweiter Faktor eingerichtet.");
      return nein(g === "wiederholt" ? "zweifaktor-wiederholt" : "zweifaktor-falsch", HINWEIS_FAKTOR_FALSCH);
    }
    return { ok: true, daten: { wiederherstellung: r.wiederherstellung,
      hinweis: "Neue Wiederherstellungscodes. Sie erscheinen genau einmal; jeder gilt einmal. Alle bisherigen "
        + "Wiederherstellungscodes gelten nicht mehr." } };
  }

  /* E-16, Gerätewechsel (neues Telefon, neue App): Adresse und Passwort (oben) UND ein frischer Code aus der JETZIGEN
     App — kein Wiederherstellungscode, kein Ersteinrichtungscode (Entscheidungen 8 und 9: der Faktor ändert sich nie
     über einen online eingegebenen Wiederherstellungscode; wer das alte Gerät nicht mehr hat, geht den Verlustweg
     WR-3 bis WR-9). Gebremst wie die Anmeldung. Bis zur Bestätigung mit dem ersten Code des NEUEN Geräts gilt der alte
     Faktor unverändert — ein abgebrochener Wechsel sperrt niemanden aus. Die Bestätigung beendet alle Sitzungen,
     erhöht die Epoche und liefert neue Wiederherstellungscodes (einmal); keiner der alten gilt mehr. */
  if (a === "wechsel-beginnen" || a === "wechsel-bestaetigen") {
    if (!stand.aktiv) return nein("faktor-nichts", "Für dieses Konto ist kein zweiter Faktor eingerichtet.");
    const code = typeof zweifaktor === "string" ? zweifaktor.trim() : "";
    if (!code) return nein("zweifaktor-erforderlich", a === "wechsel-beginnen"
      ? "Bitte den aktuellen Code aus der bisherigen App angeben." : "Bitte den ersten Code aus der neuen App angeben.");
    if (faktorTor) {
      const t = await faktorTor(kontoFaktorId(id));
      if (t && t.nichtPruefbar) return nichtPruefbar("faktor-bremse");
      if (t) return { ...nein("zweifaktor-gebremst", HINWEIS_FAKTOR_FALSCH), wartet: Number(t.wartet) || 0 };
    }
    if (!/^\d{6}$/.test(code.replace(/\s/g, ""))) return nein("zweifaktor-falsch", HINWEIS_NEU_NUR_TOTP);
    if (a === "wechsel-beginnen") {
      let w;
      try { w = await kontoFaktorWechselBeginnen(store, id, code); } catch { return nichtPruefbar("faktor-lesen"); }
      if (!w.ok) {
        const g = "grund" in w ? w.grund : "";
        if (g === "pfeffer") return nichtPruefbar("faktor-pfeffer");
        if (g === "buch") return nichtPruefbar("faktor-buch");
        if (g === "nicht-aktiv") return nein("faktor-nichts", "Für dieses Konto ist kein zweiter Faktor eingerichtet.");
        return nein(g === "wiederholt" ? "zweifaktor-wiederholt" : "zweifaktor-falsch", HINWEIS_FAKTOR_FALSCH);
      }
      return { ok: true, daten: { geheimnis: /** @type {any} */ (w).geheimnis, otpauth: /** @type {any} */ (w).otpauth,
        hinweis: "Geheimnis und Adresse für das NEUE Gerät erscheinen genau einmal. Bis zur Bestätigung mit dem ersten "
          + "Code aus der neuen App (innerhalb von 15 Minuten) gilt das bisherige Gerät weiter." } };
    }
    /* wechsel-bestaetigen. Review W10 L-13: ZUERST offenen Wechsel und Code vorprüfen (unter der Sperre, nichts
       gespeichert) — erst wer den Code des neuen Geräts hat, beendet Sitzungen. Dann Sitzungen beenden (scheitert das:
       nichts gewechselt), dann wechseln, dann Epoche. */
    const wechselNichts = () => nein("faktor-nichts", "Es ist kein Gerätewechsel begonnen (oder er ist älter als 15 Minuten).");
    let vp;
    try { vp = await kontoFaktorWechselVorpruefen(store, id, code); } catch { return nichtPruefbar("faktor-lesen"); }
    if (!vp.ok) {
      const g = "grund" in vp ? vp.grund : "";
      if (g === "pfeffer") return nichtPruefbar("faktor-pfeffer");
      if (g === "buch") return nichtPruefbar("faktor-buch");
      if (g === "kein-wechsel" || g === "nicht-aktiv") return wechselNichts();
      return nein("zweifaktor-falsch", HINWEIS_FAKTOR_FALSCH);
    }
    const vorher = await ueberallAbmelden(id, { sitzungsAblage }).catch(() => ({ beendet: 0, fehler: 1 }));
    if (vorher.fehler) return nichtPruefbar("sitzungen");
    let r;
    try { r = await kontoFaktorWechselBestaetigen(store, id, code); } catch { return nichtPruefbar("faktor-lesen"); }
    if (!r.ok) {
      const g = "grund" in r ? r.grund : "";
      if (g === "pfeffer") return nichtPruefbar("faktor-pfeffer");
      if (g === "epoche") return nichtPruefbar("faktor-epoche");
      if (g === "buch") return nichtPruefbar("faktor-buch");
      if (g === "kein-wechsel" || g === "nicht-aktiv") return wechselNichts();
      return nein("zweifaktor-falsch", HINWEIS_FAKTOR_FALSCH);
    }
    /* M-7: Der Inhaber erfährt es an seiner bestätigten Adresse (ohne Code, ohne Link). */
    kontofaktorBenachrichtigen(store, id, "gewechselt");
    const neueEpoche = await (async () => {
      const k = await accountLesenPerId(store, id);
      if (!k) return false;
      const x = await accountAendern(store, id, { epoche: (Number(k.epoche) || 1) + 1 });
      return !!(x && x.ok);
    })().catch(() => false);
    /* PB-41 (E-21): Eigene (und herkunftslose) Kalender-Feeds auch bei fehlgeschlagener Epoche widerrufen. */
    const kalenderFeeds = await accountFeedsBeiEpocheWiderrufen(store, id, "zweifaktor-gewechselt");
    const danach = await ueberallAbmelden(id, { sitzungsAblage }).catch(() => ({ beendet: 0, fehler: 1 }));
    /* L-13: Der Wechsel gilt schon — die Antwort muss das sagen, auch ohne die neuen Codes. Review W14 M-1: nur HIER
       trägt die Absage `gewechselt`; „sitzungen“ vor dem Wechsel (oben) heißt: nichts gewechselt. */
    if (!neueEpoche || danach.fehler) return { ...nein("sitzungen", HINWEIS_WECHSEL_NEU_ANMELDEN), gewechselt: true };
    return { ok: true, sitzungenBeendet: vorher.beendet + danach.beendet, kalenderFeeds,
      daten: { aktiv: true, gewechselt: true, wiederherstellung: /** @type {any} */ (r).wiederherstellung,
        hinweis: "Das neue Gerät ist eingerichtet; das alte gilt nicht mehr. Neue Wiederherstellungscodes erscheinen "
          + "genau einmal; alle bisherigen gelten nicht mehr. Bitte mit Passwort und Code aus der neuen App neu anmelden." } };
  }

  /* OPT-1-F, Option A (Befund 1): Ein aktiver Faktor wird nie neu eingerichtet — das ist keine Auskunft über den Code
     und bleibt deshalb vor seiner Prüfung (409 wie bisher). */
  if (stand.aktiv) return nein("faktor-aktiv", "Der zweite Faktor ist schon eingerichtet.");
  if (a === "bestaetigen" && !stand.ausstehend) return nein("faktor-nichts", "Es ist keine Einrichtung begonnen.");

  /* OPT-1-F, Option A (Befund 1): Adresse und Passwort allein richten keinen Faktor ein. Dazu gehört der
     Ersteinrichtungscode dieses Kontos (einmalig, 72 Stunden, an Konto, Person und Betrieb gebunden, nach fünf
     falschen Werten aus der App gesperrt; zugangscode-ersteinrichtung.mjs). Wer nur das Passwort kennt, kann den Faktor
     nicht vor dem Inhaber einrichten und ihn damit nicht aussperren. Geprüft wird hier, verbraucht erst zusammen mit
     der Aktivierung (unten). Kein E-Mail-Weg, keine Freischaltung durch den Betreiber. */
  const ec = await ersteinrichtungFuerKonto(store, { code: ersteinrichtungscode, accountId: id })
    .catch(() => ({ ok: false, grund: "lesen" }));
  if (!ec.ok) {
    const g = "grund" in ec ? ec.grund : "";
    if (g === "pfeffer") return nichtPruefbar("faktor-pfeffer");
    if (g === "lesen") return nichtPruefbar("faktor-lesen");
    return nein("ersteinrichtung", HINWEIS_ERSTEINRICHTUNG);
  }
  const codeSchluessel = /** @type {{schluessel: string}} */ (ec).schluessel;

  if (a === "beginnen") {
    let e;
    try { e = await kontoFaktorBeginnen(store, id); } catch { return nichtPruefbar("faktor-lesen"); }
    const eg = "grund" in e ? e.grund : null;
    if (eg === "pfeffer") return nichtPruefbar("faktor-pfeffer");
    if (eg === "ausstehend")
      return nein("faktor-ausstehend", "Eine Einrichtung ist bereits begonnen. Bitte mit dem ersten Code "
        + "bestätigen oder nach 15 Minuten neu beginnen.");
    if (eg || !("geheimnis" in e)) return nein("faktor-aktiv", "Der zweite Faktor ist schon eingerichtet.");
    return { ok: true, daten: { geheimnis: e.geheimnis, otpauth: e.otpauth,
      hinweis: "Geheimnis und Adresse erscheinen genau einmal. In der App erfassen und mit dem ersten "
        + "Code bestätigen." } };
  }

  /* bestaetigen */
  const code = typeof zweifaktor === "string" ? zweifaktor.trim() : "";
  if (!code) return nein("zweifaktor-erforderlich", "Bitte den ersten Code aus der App angeben.");
  if (faktorTor) {
    const t = await faktorTor(kontoFaktorId(id));
    if (t && t.nichtPruefbar) return nichtPruefbar("faktor-bremse");
    if (t) return { ...nein("zweifaktor-gebremst", HINWEIS_FAKTOR_FALSCH), wartet: Number(t.wartet) || 0 };
  }
  let vor;
  try { vor = await kontoFaktorVorpruefen(store, id, code); } catch { return nichtPruefbar("faktor-lesen"); }
  if (!vor.ok && vor.grund === "pfeffer") return nichtPruefbar("faktor-pfeffer");
  if (!vor.ok && vor.grund !== "code") {
    /* Review PR #179 (Blocker): Keine laufende Einrichtung mehr — typisch, weil eine gleichzeitige Bestätigung den
       Faktor eben aktiviert hat. Das ist kein falscher Wert aus der App: nichts zählen, nichts verwerfen, nichts
       abschalten. Antwort nach dem frisch gelesenen Stand; ein Lesefehler ist eine Absage (503). */
    let jetztAktiv;
    try { jetztAktiv = await kontoFaktorAktiv(store, id); } catch { return nichtPruefbar("faktor-lesen"); }
    if (jetztAktiv) return nein("faktor-aktiv", "Der zweite Faktor ist schon eingerichtet.");
    return nein("faktor-nichts", "Es ist keine Einrichtung begonnen.");
  }
  if (!vor.ok) {
    /* Ein falscher Wert aus der App zählt am Ersteinrichtungscode — in der Ablage (Review #166, M1). Nach dem fünften
       ist der Code endgültig verbraucht und die begonnene Einrichtung verworfen. Lässt sich nicht zählen: 503.
       Verworfen wird nur eine AUSSTEHENDE Einrichtung, frisch unter der Sperre des Faktors geprüft — ein aktiver Faktor
       bleibt in jedem Fall (zweifaktorEinrichtungVerwerfen), und nur, wenn DIESER Versuch den Code gesperrt hat. */
    let fv;
    try { fv = await ersteinrichtungFehlversuch(store, [codeSchluessel]); } catch { return nichtPruefbar("faktor-lesen"); }
    if (fv.gesperrt && !fv.schonVerbraucht) {
      let w;
      try { w = await zweifaktorEinrichtungVerwerfen(store, kontoFaktorId(id)); } catch { return nichtPruefbar("faktor-lesen"); }
      if (!w.ok && w.grund === "aktiv") return nein("faktor-aktiv", "Der zweite Faktor ist schon eingerichtet.");
    }
    return nein("zweifaktor-falsch", HINWEIS_FAKTOR_FALSCH);
  }
  const vorher = await ueberallAbmelden(id, { sitzungsAblage }).catch(() => ({ beendet: 0, fehler: 1 }));
  if (vorher.fehler) return nichtPruefbar("sitzungen");
  /* Verbrauch des Codes und Aktivierung als Einheit, je Code nacheinander (zwei gleichzeitige Bestätigungen: genau
     eine). Blocker 4 (Review #166): Scheitert die Aktivierung und ist der Faktor nachweislich nicht aktiv, wird der
     Verbrauch zurückgenommen — der Code verbrennt nicht still. Im Zweifel bleibt er verbraucht. */
  const ein = await ersteinrichtungEinloesen(store, [codeSchluessel], async () => {
    const r = await kontoFaktorBestaetigen(store, id, code);
    return r.ok ? r : { ok: false, grund: "grund" in r ? r.grund : "einrichtung" };
  }, { istAktiv: () => kontoFaktorAktiv(store, id) });
  if (!ein.ok) {
    if (ein.grund === "verbraucht") return nein("ersteinrichtung", HINWEIS_ERSTEINRICHTUNG);
    const eg = ein.ergebnis && typeof ein.ergebnis === "object" ? String(ein.ergebnis.grund || "") : "";
    if (ein.grund === "einrichtung" && eg === "pfeffer") return nichtPruefbar("faktor-pfeffer");
    if (ein.grund === "einrichtung" && eg === "epoche") return nichtPruefbar("faktor-epoche");
    if (ein.grund === "einrichtung" && eg === "buch") return nichtPruefbar("faktor-buch");
    if (ein.grund === "einrichtung" && ein.ergebnis && eg && eg !== "einrichtung")
      return nein("zweifaktor-falsch", HINWEIS_FAKTOR_FALSCH);
    return nichtPruefbar("faktor-lesen");
  }
  const e = ein.ergebnis;
  /* Review OPT-1-F, Befund 3 (mit Zusatzprüfung, Betreiberentscheidung): Eine Anmeldung, die den Faktorstand vor der
     Aktivierung gelesen hat, hat das Konto (und damit die Epoche) noch früher gelesen. Die Epoche NACH der Aktivierung
     zu erhöhen, entwertet jede solche Sitzung — auch eine, die nach dem ersten Abmelden angelegt wurde. Danach räumt
     das zweite Abmelden die Sitzungen und Arbeitssitzungen weg.
     Scheitert eins von beiden, bleibt der Faktor AKTIV (fail-closed): Ein Zurücknehmen machte ältere, schwächer
     geschützte Sitzungen wieder gültig. Stattdessen gilt seit der Aktivierung keine Sitzung ohne bestandenen Faktor
     mehr — sitzungPruefen, betriebWaehlen und jede Anfrage einer Arbeitssitzung lesen den Faktor des Kontos und weisen
     ab (unabhängig von Epoche und Aufräumen). Die Antwort ist eine Absage ohne Sitzung und ohne
     Wiederherstellungscodes; der Weg hinein ist eine neue Anmeldung mit Passwort und Code aus der App. */
  const neueEpoche = await (async () => {
    const k = await accountLesenPerId(store, id);
    if (!k) return false;
    const r = await accountAendern(store, id, { epoche: (Number(k.epoche) || 1) + 1 });
    return !!(r && r.ok);
  })().catch(() => false);
  /* PB-41 (E-21): Eigene (und herkunftslose) Kalender-Feeds auch bei fehlgeschlagener Epoche widerrufen. */
  const kalenderFeeds = await accountFeedsBeiEpocheWiderrufen(store, id, "zweifaktor-eingerichtet");
  /* Aufgeräumt wird in jedem Fall, auch wenn die Epoche nicht stieg. */
  const danach = await ueberallAbmelden(id, { sitzungsAblage }).catch(() => ({ beendet: 0, fehler: 1 }));
  /* M-7: Der Faktor ist aktiv — der Inhaber erfährt es an seiner bestätigten Adresse (auch wenn unten etwas scheitert). */
  kontofaktorBenachrichtigen(store, id, "eingerichtet");
  if (!neueEpoche || danach.fehler) return nein("sitzungen", HINWEIS_FAKTOR_AKTIV_NEU_ANMELDEN);
  return { ok: true, sitzungenBeendet: vorher.beendet + danach.beendet, kalenderFeeds,
    daten: { aktiv: true, wiederherstellung: e.wiederherstellung,
      hinweis: "Der zweite Faktor ist eingerichtet. Die Wiederherstellungscodes erscheinen genau einmal; "
        + "jeder gilt einmal. Bitte mit Passwort und Code aus der App neu anmelden." } };
}

/**
 * Prüft eine Account-Sitzung.
 *
 * Die Antwort ist eine Identität und nichts weiter: `accountId`, die
 * Epoche und die Zeiten. Kein Raum, keine Rolle, keine Mitgliedschaft —
 * wer das braucht, holt es sich ausdrücklich über accounts.mjs und muss
 * dabei einen Raum nennen.
 *
 * Vier Dinge machen eine Sitzung ungültig, und drei davon prüft erst diese
 * Ebene, weil sie den Account braucht:
 *
 *     Frist / Untätigkeit    accountsitzungen.mjs
 *     Account verschwunden   hier
 *     Account gesperrt       hier
 *     Epoche überholt        hier — jede Passwortänderung erhöht sie
 *
 * Eine ungültige Sitzung wird gelöscht. Ein Merkmal, das einmal nicht mehr
 * gilt, soll nie wieder gelten — auch nicht, wenn eine Sperre später
 * aufgehoben würde.
 *
 * @param {object} store  Ablage „centric"
 * @param {unknown} token
 * @param {{jetzt?: () => number, sitzungsAblage?: (object|null)}} [o]
 * @returns {Promise<{ok: true, accountId: string, epoche: number,
 *     seit: number, bis: number, sitzungsId: string, zweifaktor?: true}
 *   |{ok: false, grund: string, hinweis: string}>}
 */
export async function sitzungPruefen(store, token, { jetzt = Date.now,
  sitzungsAblage = null } = {}) {
  /** @type {(grund: string) => {ok: false, grund: string, hinweis: string}} */
  const absage = (grund) => ({ ok: false, grund, hinweis: HINWEIS_SITZUNG });

  const gelesen = await accountSitzungLesen(token,
    { jetzt, ablage: sitzungsAblage });
  if (!gelesen.sitzung) return absage(gelesen.grund || "unbekannt");
  const s = gelesen.sitzung;

  const konto = await accountLesenPerId(store, s.accountId).catch(() => null);
  const schluss = async (grund) => {
    await accountSitzungBeenden(token, { ablage: sitzungsAblage });
    return absage(grund);
  };
  if (!konto) return schluss("unbekannt");
  if (konto.status === "gesperrt") return schluss("gesperrt");
  if (konto.status !== "aktiv") return schluss("nicht-aktiv");
  if ((Number(konto.epoche) || 1) !== Number(s.epoche)) return schluss("epoche");
  /* BE-1 Rest (Review MITTEL-1): Eine Kontositzung entsteht nur mit Passwort (anmelden). Trägt das Konto keinen
     Prüfwert (mehr) — etwa nach der Normalisierung eines abgelösten Passworts —, gilt keine Sitzung. */
  if (!hatPruefwert(konto)) return schluss("ohne-passwort");
  /* BE-1: Sperre im Konto-Widerrufbuch beendet die Sitzung; nicht prüfbar → wirft (fail-closed, 503). */
  if (await kontoZugangImBuch(store, konto.id, { ohneRaum: true })) return schluss("gesperrt");
  /* OPT-1-F, Befund 3 (Zusatzprüfung): Hat das Konto einen aktiven zweiten Faktor, gilt keine Sitzung, die ohne ihn
     entstand — auch dann nicht, wenn das Abmelden oder die Epoche nach der Aktivierung scheiterte oder eine Anmeldung
     den Faktorstand vor der Aktivierung las. Ein Lesefehler ist kein Ja: abgewiesen, aber nicht gelöscht. */
  if (s.zweifaktor !== true) {
    let aktiv;
    try { aktiv = await kontoFaktorAktiv(store, konto.id); } catch { return absage("faktor-lesen"); }
    if (aktiv) return schluss("zweifaktor");
    /* BE-2 A1: Pflicht laut Konto-Widerrufbuch (Faktor war aktiv, die Ablage zeigt keinen) — keine Sitzung ohne Faktor. */
    if (await kontoFaktorPflichtImBuch(store, konto.id)) return schluss("zweifaktor");
  }

  /* Die Kennung der Sitzung — die Prüfsumme des Merkmals, nie das Merkmal. An ihr
     hängt eine Arbeitssitzung, die aus dieser Anmeldung entsteht. */
  return { ok: true, accountId: konto.id, epoche: Number(s.epoche),
    seit: Number(s.seit), bis: Number(s.bis), sitzungsId: accountSitzungsId(token),
    /* OPT-1-F: nur wenn die Anmeldung den zweiten Faktor bestanden hat. */
    ...(s.zweifaktor === true ? { zweifaktor: /** @type {true} */ (true) } : {}) };
}

/**
 * Abmelden.
 *
 * Ein Merkmal, das es nie gab, ist kein Fehler: Ein unbekannter Schlüssel
 * lässt sich löschen, und ob es eine Sitzung gab, muss niemand erfahren.
 * `ok: false` heißt deshalb genau eine Sache — die Ablage hat den Widerruf
 * nicht angenommen, die Sitzung gilt also weiter. Wer das Ergebnis
 * weiterreicht, darf es nicht in ein „abgemeldet" umdeuten.
 *
 * Mit der Account-Sitzung endet die Arbeit, die an ihr hängt: Die Arbeitssitzungen
 * dieses Geräts gelten nicht mehr (das stellt die Bindung sicher, bei jedem
 * Zugriff) und werden hier zusätzlich weggeräumt. Das Löschen der
 * Account-Sitzung ist der Widerruf; scheitert das Wegräumen, ändert das am
 * Ergebnis nichts. Ein zweites Gerät desselben Kontos bleibt unberührt.
 *
 * @param {unknown} token
 * @param {{sitzungsAblage?: (object|null)}} [o]
 * @returns {Promise<{ok: boolean}>}
 */
export async function abmelden(token, { sitzungsAblage = null } = {}) {
  const weg = await accountSitzungBeenden(token, { ablage: sitzungsAblage });
  if (weg && typeof token === "string") {
    await arbeitssitzungenBeenden(accountSitzungsId(token), { kontoAblage: sitzungsAblage })
      .catch(() => ({ beendet: 0, fehler: 1 }));
  }
  return { ok: weg };
}

/**
 * Überall abmelden — alle Sitzungen dieses Accounts beenden.
 *
 * Gedacht für eine Sperre, die sofort wirken soll, und für „von allen
 * Geräten abmelden". Die Epochenprüfung in `sitzungPruefen` würde die
 * Sitzungen ohnehin abweisen; dies räumt sie zusätzlich weg, statt sie bis
 * zum Ablauf liegen zu lassen.
 *
 * Wie beim einzelnen Abmelden endet damit auch die Arbeit, die an diesen
 * Sitzungen hängt.
 *
 * @param {string} accountId
 * @param {{sitzungsAblage?: (object|null)}} [o]
 * @returns {Promise<{ok: true, beendet: number, fehler: number}>}
 */
export async function ueberallAbmelden(accountId, { sitzungsAblage = null } = {}) {
  const e = await accountSitzungenBeenden(accountId, { ablage: sitzungsAblage });
  let fehler = e.fehler;
  for (const id of e.ids) {
    const r = await arbeitssitzungenBeenden(id, { kontoAblage: sitzungsAblage })
      .catch(() => ({ beendet: 0, fehler: 1 }));
    fehler += r.fehler;
  }
  return { ok: true, beendet: e.beendet, fehler };
}
