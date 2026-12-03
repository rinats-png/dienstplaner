/* ==========================================================================
   WACHBUCH — EIGENER SCHREIBWEG (WB-1, Betreiberentscheidung 2026-11-30)

   POST /api/wachbuch hängt GENAU EINEN Eintrag an das Wachbuch des Betriebs der
   Sitzung an. Der Weg ist der Kern hier (rein, ohne Ablage und ohne Uhr); der
   Handler in server/funktionen/daten.mjs liest und schreibt unter der Raumsperre.

   Abgeleitet aus den vorhandenen Fachentscheidungen — keine Rechte darüber hinaus
   (Belege: docs/acc45/WB1-WACHBUCH-ENDPUNKT.md):

     Wer       Leitung, Planung, Beschäftigte (WACHBUCH_EINTRAG_ROLLEN). R-2: Planung
               und Leitung tragen nur ein, wenn sie am Tag eingeteilt sind; WB-1: ein
               eigener Weg für die Wachleute (Beschäftigte). Nicht: Schichtverantwortung
               (R-1, von WB-1 nicht genannt — Frage an den Betreiber), Betriebsrat (W4:
               keiner; R-1), Kundenrolle (R-4: in WACHBUCH_ZUGRIFF „keiner“), Betreiber
               (keine Betriebsrolle), Demo-Sitzungen, Sitzungen ohne Person.
     Wann      nur bei wirkendem Modul (modulAktiv: gebucht, eingeschaltet, nicht
               „geplant“, Mitbestimmung bestätigt — G6, R-9). Solange die Registry das
               Wachbuch „geplant“ führt, ist der Weg für jede Rolle geschlossen.
     Bindung   nur wer am Tag auf einem Posten des Objekts im GESPEICHERTEN Postenplan
               eingeteilt ist (R-2, R-10; darfEintragen aus modul-wege.mjs).
     Serverfelder  `vonId` (Person der Sitzung) und `erfasst` (Serveruhr) setzt nur der
               Server (W2 a). Stehen sie — oder `einheitId` — im Rumpf, wird abgewiesen
               (400), nie still übernommen.
     Einheit   kein `einheitId` über diesen Weg (Befund M-WB1: eine frei gewählte Einheit
               zeigt den Freitext der Schichtverantwortung einer fremden Einheit; R-10:
               serverseitige Ableitung ist offen). Konservativ: Einträge ohne Einheit
               (die Schichtverantwortung sieht sie nicht, W4 a: nie ohne Einheit).
     Tag       nur heute oder gestern (Europe/Berlin): kein Eintrag für die Zukunft, ein
               Nachtdienst über Mitternacht bleibt möglich. Ein NACHTRAG (nachtragZu) mit
               Schalter CENTRIC_WACHBUCH_NACHTRAG_ALT bis N Tage zurück (Vorgabe 7, dem
               Betreiber vorgeschlagen, Bestätigung offen — Schalter AUS).
     Nachtrag  nur zu einem Eintrag, den die Rolle sieht (W4: Beschäftigte nur eigene;
               ein fremder gilt wie unbekannt — kein Orakel).
     Anhängen  ein gespeicherter Eintrag wird nie geändert oder entfernt (W2 a). Die Kennung
               vergibt immer der Server: Die Wunschkennung des Clients ist nur Idempotenz-
               schlüssel (wachbuchKennungAus: aus Person und Wunsch abgeleitet). Derselbe
               Wunsch derselben Person mit demselben Inhalt → Wiederholung (nichts
               geschrieben); mit anderem Inhalt → eine neue Serverkennung. Eine andere Person
               trifft nie dieselbe Kennung. Kein 409 und keine zurückgegebene Wunschkennung —
               kein Orakel, ob eine Kennung schon vergeben ist (W13, W14 L-1, 2026-12-03).

   Die Prüfung der Form, des Objekts und des Nachtragsbezugs ist dieselbe wie im
   Voll-Schreibweg (pruefeWachbuchEintrag, wachbuchZusammen).
   ========================================================================== */
import { pruefeWachbuchEintrag, wachbuchZusammen, wachbuchListe, wachbuchSicht, WACHBUCH_ZUGRIFF, WACHBUCH_GRENZEN }
  from "./modul-wachbuch.mjs";
import { darfEintragen } from "./modul-wege.mjs";
import { modulAktiv, BRANCHENMODULE } from "./branchenmodule.mjs";
import { aktivePerson } from "./personengueltig.mjs";
import { MODUL_WIRKT_NICHT_CODE } from "./regelwerk.mjs";

const istObjekt = (x) => !!x && typeof x === "object" && !Array.isArray(x);

/** Rollen, die über POST /api/wachbuch eintragen dürfen (immer zusätzlich mit Posten-Einteilung am Tag). */
export const WACHBUCH_EINTRAG_ROLLEN = Object.freeze(["leitung", "planer", "mitarbeiter"]);
/** Serverrolle → Kürzel in WACHBUCH_ZUGRIFF (wie src/module/zugriff.js ROLLE_KUERZEL, nur die eintragenden Rollen). */
const KUERZEL = Object.freeze({ leitung: "LT", planer: "PL", mitarbeiter: "MA" });
/** Erlaubte Felder des Rumpfs. Alles andere (auch vonId, erfasst, einheitId, mandantId) → 400. */
export const WACHBUCH_RUMPF_FELDER = Object.freeze(["id", "datum", "uhrzeit", "objektId", "art", "text", "nachtragZu"]);
/** Felder, die nur der Server setzt bzw. die dieser Weg nicht annimmt (eigene Absage). */
export const WACHBUCH_SERVERFELDER = Object.freeze(["vonId", "erfasst", "einheitId"]);
/** Obergrenze des Rumpfs in Bytes (UTF-8). Ein Eintrag hat höchstens 1000 Zeichen Text (WACHBUCH_GRENZEN.textMax). */
export const WACHBUCH_RUMPF_MAX = 8 * 1024;
/** Kennung, die die Oberfläche vorschlagen darf (Wiederholung nach Verbindungsabbruch); sonst erzeugt der Server sie. */
export const WACHBUCH_ID_MUSTER = /^wb-[A-Za-z0-9_-]{6,40}$/;
/** Wie viele Tage ein Eintrag zurückliegen darf (0 = heute, 1 = auch gestern). Vorläufig. */
export const WACHBUCH_RUECKTAGE = 1;
/** Nachträge zu älteren Einträgen (Schalter CENTRIC_WACHBUCH_NACHTRAG_ALT, server/lib/schalter.mjs; Vorgabe AUS): so viele Tage
 *  zurück, wenn CENTRIC_WACHBUCH_NACHTRAG_TAGE nichts Gültiges sagt. Dem Betreiber vorgeschlagen, Bestätigung offen. */
export const WACHBUCH_NACHTRAG_TAGE_VORGABE = 7;

/** Absagecodes (stabil, für Oberfläche und Prüfungen). */
export const WB = Object.freeze({
  /* W14 L-2: dieselbe Kennung wie der Schreibweg (regelwerk.mjs MODUL_WIRKT_NICHT_CODE). */
  ROLLE: "WACHBUCH_ROLLE", MODUL: MODUL_WIRKT_NICHT_CODE, FORM: "WACHBUCH_FORM", SERVERFELD: "WACHBUCH_SERVERFELD",
  PERSON: "WACHBUCH_PERSON", TAG: "WACHBUCH_TAG", POSTEN: "WACHBUCH_NICHT_EINGETEILT", VORHANDEN: "WACHBUCH_KENNUNG_VERGEBEN",
  GROESSE: "WACHBUCH_ZU_GROSS",
});

/** Darf diese Rolle (in dieser Sitzung) überhaupt eintragen? Ohne Betriebsbezug. @param {any} rolle @param {{ demo?: boolean }} [o] */
export function wachbuchEintragRolle(rolle, { demo = false } = {}) {
  return demo !== true && typeof rolle === "string" && WACHBUCH_EINTRAG_ROLLEN.includes(rolle);
}

/* Idempotenzschlüssel (W14 L-1, 2026-12-03): Die Wunschkennung des Clients wird nie Kennung eines Eintrags. Der Server leitet
   aus Person und Wunsch eine eigene Kennung ab (rein, ohne Geheimnis — sie trägt nichts, was der Client nicht schon kennt).
   Dieselbe Person mit demselben Wunsch trifft dieselbe Kennung (Wiederholung nach Verbindungsabbruch); eine andere Person
   nie. Ob ein Wunsch schon vergeben war, ist an Kennung und Schlüssel der Antwort nicht abzulesen. */
const mix53 = (t, saat) => {
  let h1 = 0xdeadbeef ^ saat, h2 = 0x41c6ce57 ^ saat;
  for (let i = 0; i < t.length; i++) { const c = t.charCodeAt(i); h1 = Math.imul(h1 ^ c, 2654435761); h2 = Math.imul(h2 ^ c, 1597334677); }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return (4294967296 * (2097151 & h2) + (h1 >>> 0)).toString(16).padStart(14, "0");
};
/** Vom Server abgeleitete Kennung zu einer Wunschkennung des Clients. @param {string} wunsch @param {string} personId */
export function wachbuchKennungAus(wunsch, personId) {
  const t = `${String(personId)}|${String(wunsch)}`;
  return `wb-k${mix53(t, 1)}${mix53(t, 2)}`;
}

const tagMinus = (tag, n) => new Date(new Date(`${tag}T12:00:00Z`).getTime() - n * 86400000).toISOString().slice(0, 10);
const nein = (status, code, grund) => ({ status, code, grund });

/**
 * Einen Eintrag anhängen.
 * @param {any} m gespeicherter Betrieb (frisch gelesen)
 * @param {{ personId: any, rolle: string, demo?: boolean }} akteur aus der Sitzung, nie aus dem Rumpf
 * @param {any} rumpf
 * @param {{ jetzt: string, id: string, heute: string, liste?: readonly any[], nachtragRuecktage?: number }} o
 *   jetzt: ISO-Zeit der Serveruhr; id: vom Server erzeugte Kennung (falls der Rumpf keine trägt); heute: Betriebstag (Berlin);
 *   liste: die Registry (der Handler übergibt BRANCHENMODULE); nachtragRuecktage: wie weit ein NACHTRAG zurückreichen darf
 *   (Handler: wachbuchNachtragRuecktage() aus schalter.mjs; Vorgabe und bei Schalter aus: WACHBUCH_RUECKTAGE).
 * @returns {{ status: number, code: string, grund: string } | { mandant: any, eintrag: any, schluessel: string, wiederholt: boolean }}
 */
export function wachbuchAnhaengen(m, akteur, rumpf, { jetzt, id, heute, liste = BRANCHENMODULE, nachtragRuecktage = WACHBUCH_RUECKTAGE }) {
  const rolle = akteur && akteur.rolle;
  if (!wachbuchEintragRolle(rolle, { demo: !!(akteur && akteur.demo) }))
    return nein(403, WB.ROLLE, "Ins Wachbuch tragen Leitung, Planung und Beschäftigte ein, die an dem Tag auf einem Posten des Objekts eingeteilt sind.");
  if (!istObjekt(m) || !modulAktiv(m, "wachbuch", liste))
    return nein(403, WB.MODUL, "Das Wachbuch wirkt in diesem Betrieb nicht (nicht gebucht, aus, in Vorbereitung oder ohne Mitbestimmungsbestätigung).");
  if (!istObjekt(rumpf)) return nein(400, WB.FORM, "Erwartet wird ein Eintrag.");
  const fremd = Object.keys(rumpf).filter((k) => !WACHBUCH_RUMPF_FELDER.includes(k));
  if (fremd.some((k) => WACHBUCH_SERVERFELDER.includes(k)))
    return nein(400, WB.SERVERFELD, "Verfasser und Erfassungszeit setzt der Server; eine Einheit nimmt dieser Weg nicht an.");
  if (fremd.length) return nein(400, WB.FORM, "Unbekannte Felder im Eintrag.");
  const personId = akteur.personId === null || akteur.personId === undefined ? "" : String(akteur.personId);
  if (!personId || !aktivePerson(m, personId, heute)) return nein(403, WB.PERSON, "Dieser Zugang gehört zu keiner aktiven Person des Betriebs.");

  if (rumpf.id !== undefined && (typeof rumpf.id !== "string" || !WACHBUCH_ID_MUSTER.test(rumpf.id))) return nein(400, WB.FORM, "Kennung des Eintrags ungültig.");
  if (typeof id !== "string" || !WACHBUCH_ID_MUSTER.test(id)) return nein(500, WB.FORM, "Der Eintrag konnte nicht angelegt werden. Bitte erneut versuchen.");
  const vorschlag = rumpf.id === undefined ? id : wachbuchKennungAus(rumpf.id, personId);
  const istNachtrag = rumpf.nachtragZu !== undefined && rumpf.nachtragZu !== null;
  const nachtragTage = Number.isInteger(nachtragRuecktage) && nachtragRuecktage > WACHBUCH_RUECKTAGE ? nachtragRuecktage : WACHBUCH_RUECKTAGE;
  const ruecktage = istNachtrag ? nachtragTage : WACHBUCH_RUECKTAGE;
  if (typeof rumpf.datum !== "string" || rumpf.datum > heute || rumpf.datum < tagMinus(heute, ruecktage))
    return nein(422, WB.TAG, nachtragTage > WACHBUCH_RUECKTAGE
      ? `Neue Einträge nur für heute oder gestern; ein Nachtrag zu einem Eintrag bis ${nachtragTage} Tage zurück.`
      : "Eingetragen wird nur für heute oder gestern.");

  const inhalt = { datum: rumpf.datum, uhrzeit: rumpf.uhrzeit, objektId: rumpf.objektId, art: rumpf.art, text: rumpf.text,
    ...(rumpf.nachtragZu === undefined || rumpf.nachtragZu === null ? {} : { nachtragZu: rumpf.nachtragZu }) };
  const alt = istObjekt(m.wachbuch) ? m.wachbuch : {};
  const liste_ = wachbuchListe(alt);

  /* Vorgeschlagene Kennung schon vergeben: Wiederholung derselben Person mit demselben Inhalt → nichts schreiben.
     Sonst die Kennung des Servers (W13: kein 409, kein Existenzorakel); die Antwort unterscheidet sich nicht von einer freien. */
  let kennung = vorschlag;
  const vorhanden = liste_.find((x) => x.id === vorschlag);
  if (vorhanden) {
    const sk = `${vorschlag}|${inhalt.datum}`;
    const gleich = vorhanden.vonId === personId && Object.keys(inhalt).every((k) => vorhanden[k] === inhalt[k])
      && (vorhanden.nachtragZu ?? null) === (inhalt.nachtragZu ?? null) && Object.prototype.hasOwnProperty.call(alt, sk);
    if (gleich) return { mandant: m, eintrag: alt[sk], schluessel: sk, wiederholt: true };
    kennung = id;
    if (typeof kennung !== "string" || !WACHBUCH_ID_MUSTER.test(kennung) || liste_.some((x) => x.id === kennung))
      return nein(500, WB.FORM, "Der Eintrag konnte nicht angelegt werden. Bitte erneut versuchen.");
  }
  const neu = { id: kennung, ...inhalt };
  const schluessel = `${kennung}|${neu.datum}`;

  /* Nachtrag nur zu einem Eintrag, den die Rolle sieht (W4); ein unsichtbarer gilt wie unbekannt. */
  const zugriff = WACHBUCH_ZUGRIFF[KUERZEL[rolle]] || "keiner";
  const sichtbar = wachbuchSicht(alt, { zugriff, person: personId });
  const mitServer = { ...neu, vonId: personId, erfasst: jetzt };
  const form = pruefeWachbuchEintrag(mitServer, { objekte: Array.isArray(m.objekte) ? m.objekte : [], liste: sichtbar });
  if (form) return nein(422, WB.FORM, form);

  /* Posten-Bindung am GESPEICHERTEN Postenplan (R-2, R-10). */
  if (!darfEintragen(m)(neu.objektId, neu.datum, personId))
    return nein(403, WB.POSTEN, "Eintragen kann nur, wer an diesem Tag auf einem Posten des Objekts eingeteilt ist.");

  if (liste_.length + 1 > WACHBUCH_GRENZEN.eintraege)
    return nein(413, WB.GROESSE, `Das Wachbuch hat schon ${WACHBUCH_GRENZEN.eintraege} Einträge.`);

  /* Derselbe Zusammenführer wie im Voll-Schreibweg: alles Gespeicherte byte-gleich, das Neue mit vonId/erfasst vom Server. */
  const r = wachbuchZusammen(m, { ...m, wachbuch: { ...alt, [schluessel]: neu } },
    { person: personId, jetzt, darfEintragen: darfEintragen(m), geloescht: [], einheiten: Array.isArray(m.einheiten) ? m.einheiten : [] });
  if (r.grund) return nein(422, WB.FORM, r.grund);
  return { mandant: r.mandant, eintrag: r.mandant.wachbuch[schluessel], schluessel, wiederholt: false };
}
