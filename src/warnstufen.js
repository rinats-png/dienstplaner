/* ==========================================================================
   WARNEN STATT SPERREN (E-19)

   Betriebliche und planerische Regeln warnen mit Bestätigung; die 9
   gesetzlichen/Schutz-Befundarten (`sperrt: true`, s. `w5SperrKlassifikation()`
   in `server/lib/bestaetigungen.mjs`) sowie unbekannte Kennungen bleiben
   fail-closed gesperrt (`BE-10B Variante A`).
   Jeder Befund trägt eine Stufe:
   - hinweis:  Information, nichts zu bestätigen
   - achtung:  betriebliche Vorgabe, Tarif oder Personalkonflikt — ein Klick
   - recht:    gesetzliche Vorgabe — „gelesen" ankreuzen, Grund freiwillig

   Hier stehen die reinen Regeln dazu, ohne Oberfläche: Stufen, Gründe,
   das Aufheben einer Abwesenheit für einen Tag und der Eintrag im
   Bestätigungsprotokoll. App.jsx baut Dialog und Mitteilungen darauf.
   Geprüft in pruefungen/warnen.test.js.
   ========================================================================== */
import { addDays } from "./regelwerk.js";
import { BEFUND_KATALOG, sperrtBefund, befundText, protokollFuellstand } from "../server/lib/bestaetigungen.mjs";
export { BEFUND_KATALOG, befundText, protokollFuellstand };
export { HOECHSTZAHL_BETRIEB, BEGRUENDUNG_MIN, darfHoechstzahlUeberschreiten } from "../server/lib/bestaetigungen.mjs";

export const WARNSTUFEN = {
  hinweis: { rang: 1, label: "Hinweis", ton: "neutral" },
  achtung: { rang: 2, label: "Achtung", ton: "warn" },
  recht: { rang: 3, label: "Rechtsverstoß", ton: "danger" },
};

/**
 * WARNEN ODER SPERREN — die eine Stelle für die Fachentscheidung (Review
 * WP-10, H1). Je Befundart: true = sperrt (Warndialog ohne „dennoch",
 * Bewerbung, Selbstplanung, Zuschlag, Übernahme, Einsprung und Tausch
 * blockiert), false = warnt (Bestätigung mit Protokoll).
 *
 * Verbindliche Abgrenzung (`BE-10B Variante A`, s. `w5SperrKlassifikation()`
 * in `server/lib/bestaetigungen.mjs`): Die 9 gesetzlichen/Schutz-Befundarten
 * (`sperrt: true`) sowie unbekannte Kennungen bleiben fail-closed gesperrt;
 * betriebliche Vorgaben, interne Vorgaben (`vorgabeMuss`/`Soll`/`Offen`) und
 * Wünsche warnen mit Bestätigung. Änderungen erfolgen ausschließlich in
 * `BEFUND_KATALOG` (`server/lib/bestaetigungen.mjs`; `pruefungen/review-wp10.test.js`).
 */
/* Die Tabelle steht im Befundkatalog des Servers (server/lib/bestaetigungen.mjs),
   damit Oberfläche und Server dieselbe Entscheidung treffen: Der Server weist
   eine Bestätigung ab, die einen sperrenden Befund wegbestätigen soll.
   Sperrend (9): nicht im Bestand, harte Schutzbefunde, keine Nacht, kein
   Alleindienst, Höchstzahl Dienste je Woche, gesetzliche Qualifikation,
   Nachweis nach § 34a GewO, Einweisung je Gerät, Ruhezeit unter 11 h.
   Warnend: betriebliche Qualifikation, Ruhezeit über dem Gesetz, Verfügbarkeit,
   Teilzeit, Dienste in Folge, Abwesenheit (der Dialog bietet das Aufheben an). */
export const SPERR_REGELN = Object.freeze(Object.fromEntries(Object.entries(BEFUND_KATALOG).map(([k, v]) => [k, v.sperrt])));
/** Sperrt diese Befundart? Unbekannte sperren (fail-closed). */
export const sperrtArt = sperrtBefund;

/** Rang einer Stufe; Unbekanntes zählt als Hinweis. */
export const stufeRang = (s) => (WARNSTUFEN[s] || WARNSTUFEN.hinweis).rang;

/** Ab „Achtung" muss jemand bestätigen. */
export const istErnst = (b) => !!b && stufeRang(b.stufe) >= 2;

/** Die schwerste Stufe einer Befundliste, oder null bei keinem Befund. */
export function hoechsteStufe(befunde) {
  let aus = null;
  for (const b of befunde || []) if (!aus || stufeRang(b.stufe) > stufeRang(aus)) aus = b.stufe;
  return aus;
}

/* Gesetzliche Mindestruhezeit (§ 5 Abs. 1 ArbZG) und die Stufe einer zu
   kurzen Ruhezeit stehen seit WP-22 in server/lib/fachpruefung.mjs — der
   Server prüft mit derselben Fassung. Hier nur weitergereicht. */
export { RUHEZEIT_GESETZ, ruhezeitStufe } from "../server/lib/fachpruefung.mjs";

/** Gründe, die bei einem bestätigten Rechtsverstoß zur Auswahl stehen. Die Angabe ist freiwillig. */
export const ABWEICHUNG_GRUENDE = [
  { id: "notfall", label: "Notfall oder außergewöhnlicher Fall (§ 14 ArbZG)", feld: "Kurz beschreiben (freiwillig)" },
  { id: "bewilligung", label: "Behördliche Ausnahme oder Bewilligung (§ 15 ArbZG)", feld: "Aktenzeichen" },
  { id: "tarif", label: "Tarifliche Abweichung (§ 7 ArbZG)", feld: "Fundstelle" },
  { id: "sonstiges", label: "Sonstiges", feld: "Kurz beschreiben" },
];

/**
 * Hebt eine Abwesenheit für genau einen Tag auf. Ein Zeitraum wird dabei
 * geteilt; der Rest bleibt, wie er war.
 *
 * @param abwesenheiten Liste { id, personId, von, bis, … }
 * @param neueId        liefert eine Kennung für den abgetrennten Rest
 * @returns { abwesenheiten, aufgehoben } — aufgehoben ist der Eintrag vorher oder null
 */
export function abwesenheitTagAufheben(abwesenheiten, personId, datum, neueId) {
  const aus = [];
  let aufgehoben = null;
  for (const a of abwesenheiten || []) {
    if (!a || a.personId !== personId || a.von > datum || a.bis < datum) { aus.push(a); continue; }
    aufgehoben = a;
    if (a.von < datum) aus.push({ ...a, bis: addDays(datum, -1) });
    if (a.bis > datum) aus.push({ ...a, id: a.von < datum ? neueId() : a.id, von: addDays(datum, 1) });
  }
  return { abwesenheiten: aus, aufgehoben };
}

/** Die handelnde Person fürs Protokoll. `sitz.rolle` ist in der App immer „kunde" (nur der Betreiber
    weicht ab); die tatsächliche Rolle steht an der Person. */
export const handelndePerson = (sitz) => { const p = (sitz && sitz.person) || null;
  return { personId: p ? p.id : null, name: p ? `${p.vorname} ${p.nachname}` : "unbekannt", rolle: (p && p.rolle) || (sitz ? sitz.rolle : null) }; };

/**
 * Einträge für das Bestätigungsprotokoll aus dem, was der Warndialog
 * zurückgibt. Nur Einträge mit ernstem Befund (ab „Achtung") werden
 * festgehalten; Hinweise brauchen keine Bestätigung.
 *
 * @param best   { eintraege: [{ personId, datum, dienstId, befunde }], gelesen, grundArt, grundText }
 * @param wer    { personId, name, rolle } der bestätigenden Person
 * @param aktion Kennung der Planungsaktion, z. B. „einsprung"
 * @param opt    { neueId, zeit, regelstand }
 */
export function bestaetigungsEintraege(best, wer, aktion, opt) {
  if (!best || !Array.isArray(best.eintraege)) return [];
  const w = wer || {};
  return best.eintraege
    .map((e) => ({ e, ernst: (e.befunde || []).filter(istErnst) }))
    .filter((x) => x.ernst.length)
    .map(({ e, ernst }) => ({
      id: opt.neueId(), personId: e.personId, datum: e.datum, dienstId: e.dienstId, aktion,
      stufe: hoechsteStufe(ernst),
      /* Nur Kennung und Stufe (Review M1): Der Text steht im Befundkatalog,
         ein Wortlaut des Clients ginge sonst ungeprüft ins Protokoll. */
      befunde: ernst.map((b) => ({ regel: b.regel || "unbekannt", stufe: b.stufe })),
      /* Welche Regeln des Regelregisters dahinterstehen (Kette A, WP-11):
         Kennungen, kein Text; der Betriebsrat sieht sensible neutral. */
      regelIds: [...new Set(ernst.map((b) => b.regelId).filter(Boolean))],
      grundArt: best.grundArt || null, grund: best.grundArt ? String(best.grundText || "").trim() : "",
      ohneGrund: !best.grundArt, gelesen: !!best.gelesen,
      durch: w.name || null, durchId: w.personId || null, rolle: w.rolle || null,
      zeit: opt.zeit, regelstand: opt.regelstand || null, behoben: null }));
}
