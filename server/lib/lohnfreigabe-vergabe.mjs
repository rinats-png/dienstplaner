/* ==========================================================================
   LOHNFREIGABE: VERGABE DES EINZELRECHTS UND IDENTITÄT (S7, W52)

   Getrennt von lohnfreigabe-person.mjs, weil rechte.mjs (und damit der Importbaum des Planer-Rechenwegs) jenes Modul
   erreicht: Die Identitätsprüfung liest die Personalnummer, die der Rechenweg nie sehen darf
   (pruefungen/intelligence-planer-projektion.test.js). Dieses Modul importieren nur daten.mjs (Vergabe, Bestätigung) —
   monatsabschluss.mjs bekommt selbeIdentitaet hineingereicht (opt.selbeIdentitaet).
   ========================================================================== */
import { randomBytes } from "node:crypto";
import { personalnummerNorm, fruehereNummern } from "./personalnummer.mjs";
import { personVon, personAktiv, imBuch, rechtPruefwert, FELD, VERLAUF, TAG_MS, EINZELRECHT_ROLLEN, EINZELRECHT_VERLAUF_MAX,
  MINDESTALTER_TAGE, personAngelegtMs, buchGeneration, BETREIBER_FELD, betreiberFreigabeNoetig, einzelrechtStand, WARTEN_TAGE, tagGueltig } from "./lohnfreigabe-person.mjs";
import { EIGENKONTAKT_MELDUNG, KONTAKT_FORM, bezugFehler, BEZUG_MIN, BEZUG_MAX } from "./lohnfreigabe-eigenkontakt.mjs";

const istObjekt = (x) => !!x && typeof x === "object" && !Array.isArray(x);

/** Identität einer Person für „keine Mehrfachidentität“: die Personalnummer, sonst die Kennung. W78 F4 (Opus 3b): verglichen
    wie die Eindeutigkeitsprüfung (personalnummerNorm: getrimmt, Kleinbuchstaben) — „AB-12“ und „ ab-12 “ sind dieselbe.
    @param {any} m @param {any} id */
export function identitaet(m, id) {
  if (id === null || id === undefined || String(id) === "") return null;
  const p = personVon(m, id);
  const pnr = p ? personalnummerNorm(p.personalnummer) : "";
  return pnr ? `pnr:${pnr}` : `id:${String(id)}`;
}
/** Sind a und b dieselbe Person (Kennung oder Identität)? Unbekannt (null) zählt als dieselbe (fail-closed). */
export function selbeIdentitaet(m, a, b) {
  if (a === null || a === undefined || b === null || b === undefined) return true;
  if (String(a) === String(b)) return true;
  if (identitaet(m, a) === identitaet(m, b)) return true;
  /* W204 (Opus R9, HOCH): auch über frühere Nummern (Umnummerieren, Leeren) — gemeinsame Nummer = dieselbe Person. */
  const na = nummernVon(m, a), nb = nummernVon(m, b);
  for (const n of na) if (nb.has(n)) return true;
  return false;
}
/** Aktuelle und frühere Nummern einer Person (normalisiert). @param {any} m @param {any} id @returns {Set<string>} */
function nummernVon(m, id) {
  const p = personVon(m, id);
  const s = new Set(p ? fruehereNummern(p) : []);
  const n = p ? personalnummerNorm(p.personalnummer) : "";
  if (n) s.add(n);
  return s;
}

/** W67 (Opus-Review R9): Korrigiert die handelnde Person (Kennung) die Zeit derselben Person — gleiche Kennung oder gleiche
    Personalnummer (Zweitidentität)? Ohne handelnde Person: false (dafür kennzeichnet die Stempelkorrektur „Selbstfreigabe möglich“).
    @param {any} m @param {any} handelnd @param {any} betroffen */
export function gleicheIdentitaet(m, handelnd, betroffen) {
  if (handelnd === null || handelnd === undefined || String(handelnd) === "" || betroffen === null || betroffen === undefined) return false;
  return selbeIdentitaet(m, handelnd, betroffen);
}

/**
 * W16B-1: Alle Personenkennungen in `m`, die zu `handelnd` dieselbe Identität tragen (O(P) statt O(P×K) bei
 * wiederholter Prüfung in selbstErfassungWiderspruch). Exakt gleichwertig zu `{ pid | gleicheIdentitaet(m, handelnd, pid) }`
 * — einschließlich String-/Zahlenkennungen, fehlender Person, normalisierter sowie früherer Personalnummern und
 * Ersttreffer-Regel (wie `personVon`).
 * @param {any} m @param {any} handelnd @returns {Set<string>}
 */
export function eigenIdentitaeten(m, handelnd) {
  const aus = new Set();
  if (handelnd === null || handelnd === undefined || String(handelnd) === "") return aus;
  const ichStr = String(handelnd);
  aus.add(ichStr);
  const liste = m && Array.isArray(m.personen) ? m.personen : [];
  if (!liste.length) return aus;
  const gesehen = new Set();
  const erste = [];
  let ichP = null;
  for (let i = 0; i < liste.length; i++) {
    const p = liste[i];
    if (!istObjekt(p)) continue;
    const pid = String(p.id);
    if (gesehen.has(pid)) continue;
    gesehen.add(pid);
    erste.push([pid, p]);
    if (pid === ichStr) ichP = p;
  }
  const ichNummern = new Set(ichP ? fruehereNummern(ichP) : []);
  const ichNorm = ichP ? personalnummerNorm(ichP.personalnummer) : "";
  if (ichNorm) ichNummern.add(ichNorm);
  if (!ichNummern.size) return aus;
  for (let i = 0; i < erste.length; i++) {
    const [pid, p] = erste[i];
    const pNorm = personalnummerNorm(p.personalnummer);
    if (pNorm && ichNummern.has(pNorm)) { aus.add(pid); continue; }
    const fr = fruehereNummern(p);
    for (let j = 0; j < fr.length; j++) {
      if (ichNummern.has(fr[j])) { aus.add(pid); break; }
    }
  }
  return aus;
}

/**
 * POST /api/lohnfreigabe-recht { personId, erteilen }: das Einzelrecht erteilen (true) oder entziehen (false). Rein.
 * @param {any} m @param {any} r Rumpf @param {{ personId: any, demo?: boolean, platzhalter?: boolean }} wer handelnde Leitung @param {Date} jetzt @param {string} heute
 * @returns {{ status: number, code?: string, grund: string } | { mandant: any, ereignis: any, widerruf: string|null }}
 */
export function einzelrechtAendern(m, r, wer, jetzt, heute) {
  const x = istObjekt(r) ? r : {};
  if (!Object.keys(x).every((k) => k === "personId" || k === "erteilen") || typeof x.personId !== "string" || !x.personId || typeof x.erteilen !== "boolean")
    return { status: 400, grund: "Angaben: personId (Kennung) und erteilen (true oder false)." };
  if (!(jetzt instanceof Date) || !Number.isFinite(jetzt.getTime()) || !tagGueltig(heute))
    return { status: 400, grund: "Ungültiger Zeitpunkt." };
  if (!istObjekt(m)) return { status: 404, code: "EINZELRECHT_UNBEKANNT", grund: "Dieser Betrieb ist nicht vorhanden." };
  if (m.demo === true) return { status: 403, code: "EINZELRECHT_DEMO", grund: "Im Demobetrieb wird kein Einzelrecht zur Lohnfreigabe vergeben." };
  const ichRoh = wer && wer.personId !== null && wer.personId !== undefined ? String(wer.personId).trim() : "";
  if (!wer || wer.demo === true || wer.platzhalter === true || !ichRoh)
    return { status: 403, grund: "Das Recht vergibt eine erkennbare Person der Leitung (nicht Demo oder Platzhalter)." };
  const ich = String(wer.personId);
  const ziel = personVon(m, x.personId);
  if (!ziel) return { status: 404, code: "EINZELRECHT_UNBEKANNT", grund: "Diese Person gibt es im Betrieb nicht." };
  const verlauf = Array.isArray(m[VERLAUF]) ? m[VERLAUF] : [];
  /* W52-Review (NIEDRIG): Ein voller Verlauf sperrt nur das Erteilen — Entziehen geht immer (ältester Eintrag fällt). */
  if (x.erteilen && verlauf.length >= EINZELRECHT_VERLAUF_MAX)
    return { status: 409, grund: "Der Verlauf der Lohnfreigaberechte ist voll. Bitte mit dem Betreiber klären." };
  const am = jetzt.toISOString();
  if (x.erteilen && buchGeneration() === null)
    return { status: 503, grund: "Das Widerrufbuch ist nicht nutzbar. Nichts geändert — bitte den Betreiber verständigen." };
  /* Ein Recht, das laut Widerrufbuch entzogen ist (etwa nach dem Zurückspielen des ganzen Datenbestands), zählt als keins. */
  /* W62: eine verfallene wartende Vergabe (30 Tage ohne Betreiberfreigabe) zählt nicht — die Leitung vergibt neu. */
  const vorhanden = istObjekt(ziel[FELD]) && !imBuch(m, ziel) && einzelrechtStand(m, ziel.id, heute) !== "verfallen";
  if (x.erteilen) {
    if (!personAktiv(ziel, heute) || !EINZELRECHT_ROLLEN.includes(ziel.rolle) || selbeIdentitaet(m, ich, ziel.id))
      return { status: 409, code: "EINZELRECHT_ZIEL",
        grund: "Das Recht zur Lohnfreigabe bekommt nur eine aktive Person der Planung — nicht die Leitung selbst und keine zweite Identität derselben Person." };
    if (vorhanden) return { status: 409, code: "EINZELRECHT_SCHON", grund: "Diese Person hat das Recht zur Lohnfreigabe schon." };
    const seit = personAngelegtMs(m, ziel.id);
    if (seit === null || seit > jetzt.getTime() - MINDESTALTER_TAGE * TAG_MS)   // ohne Stempel: „jung“ (Nacharbeit 2)
      return { status: 409, code: "EINZELRECHT_ZU_FRUEH",
        grund: `Das Recht zur Lohnfreigabe bekommt eine Person frühestens ${MINDESTALTER_TAGE} Tage nach ihrer Anlage.` };
  } else if (!istObjekt(ziel[FELD])) return { status: 409, code: "EINZELRECHT_FEHLT", grund: "Diese Person hat kein Recht zur Lohnfreigabe." };
  /* Entzug: der Prüfwert des entzogenen Rechts kommt ins Widerrufbuch (der Aufrufer schreibt es VOR dem Bestand). */
  const widerruf = x.erteilen ? null : rechtPruefwert(m, ziel);
  /* W59 (Entscheidung 04.12. 11:00 Nr. 1): bei genau einer aktiven Leitung wartet jede Vergabe auf die Betreiberfreigabe. */
  const wartet = x.erteilen && betreiberFreigabeNoetig(m, heute);
  const kennungNeu = `lf-${randomBytes(12).toString("hex")}`;
  const ereignis = { aktion: x.erteilen ? "erteilt" : "entzogen", person: String(ziel.id), am, von: ich,
    ...(wartet ? { betreiberFreigabe: "ausstehend", kennung: kennungNeu } : {}) };
  const personen = m.personen.map((p) => {
    if (p !== ziel) return p;
    if (x.erteilen) return { ...p, [FELD]: { am, von: ich, rolle: p.rolle, kennung: kennungNeu, buch: buchGeneration(),
      ...(wartet ? { [BETREIBER_FELD]: { status: "ausstehend", seit: am } } : {}) } };
    const { [FELD]: _weg, ...rest } = p; // eslint-disable-line no-unused-vars
    return rest;
  });
  return { ereignis, widerruf, mandant: { ...m, personen, [VERLAUF]: [...verlauf, ereignis].slice(-EINZELRECHT_VERLAUF_MAX) } };
}


/* --------------------------------------------------------------------------
   W59 — BETREIBERFREIGABE (Betreiberentscheidung 04.12.2026 11:00 Nr. 1)

   POST /api/lohnfreigabe-betreiberfreigabe { mandantId, kennung, entscheidung, nachweis: { art, bezug, kontakt }, zweifaktor }:
   der Betreiber gibt ein wartendes Recht frei oder lehnt es ab. Frischer zweiter Faktor (betreiberFaktorFrisch) und
   frische Anmeldung prüft daten.mjs — W62: erst NACH der Rumpfprüfung (betreiberFreigabeRumpf), eine 400/422 kostet
   keinen Code. Hier (rein): ohne vermerkten Nachweis der Personenidentität keine Freigabe — Art aus einer festen Liste,
   ein Bezug als Freitext und (W62) die Referenz des Eigenkontakts, den die Freigabeansicht gezeigt hat
   (lohnfreigabe-eigenkontakt.mjs); daten.mjs rechnet die heutigen Referenzen und reicht sie herein (opt.kontakte).
   Ohne Eigenkontakt keine Freigabe (fail-closed). Nach 30 Tagen ohne Freigabe ist die Vergabe verfallen (nur noch
   ablehnbar). Die Ziel-Person wird nur über die zufällige Kennung der Vergabe gefunden (keine Personenkennung im Rumpf).
   -------------------------------------------------------------------------- */
/* W62: „rueckruf“ entfällt — die Nummer dafür kam von der vergebenden Leitung. „kontoadresse“: Rückfrage über den gezeigten,
   von der Person selbst bestätigten Kontakt; „ausweis“: Ausweisprüfung.
   W65 (Opus-Review W62, 1 b): BEIDE sind Pflicht — nachweis { art: "kontoadresse", bezug, kontakt, ausweis: { art: "ausweis",
   bezug } }. Die Kontoadresse allein bindet nur an ein Postfach; der Ausweis bindet an die Person. Der Bezug nennt wer,
   wann, wie — ohne Ausweisnummer und ohne Adresse (bezugFehler, lohnfreigabe-eigenkontakt.mjs; 5 bis 200 Zeichen). */
export const NACHWEIS_ARTEN = Object.freeze(["kontoadresse", "ausweis"]);
export const NACHWEIS_BEZUG_MIN = BEZUG_MIN, NACHWEIS_BEZUG_MAX = BEZUG_MAX;
/** Sperren eines Eigenkontakts (W65, lohnfreigabe-eigenkontakt.mjs) → Absage der Freigabe. */
const SPERRE_ABSAGE = Object.freeze({
  leitung: { code: "EINZELRECHT_KONTAKT_LEITUNG", grund: "Der Kontakt ist nicht unabhängig: Adresse oder Domain gehört zu einem Konto einer Leitung dieses Betriebs (bei Freemail-Domains: dieselbe Adresse)." },
  vertrag: { code: "EINZELRECHT_KONTAKT_VERTRAG", grund: "Der Kontakt ist nicht unabhängig: Adresse oder Domain passt zur Vertragsadresse des Betriebs (bei Freemail-Domains: dieselbe Adresse)." },
  jung: { code: "EINZELRECHT_KONTAKT_JUNG", grund: "Konto oder Adressbestätigung der Person bestehen noch keine 30 Tage." },
});
const ENTSCHEIDUNGEN_B = ["freigeben", "ablehnen"];

export const KENNUNG_FORM = /^lf-[0-9a-f]{24}$/;

/**
 * W62: Prüfung des Rumpfs allein (ohne Bestand) — vor dem frischen Code, damit eine fehlerhafte Anfrage keinen Code kostet.
 * @param {any} r Rumpf ohne mandantId und zweifaktor @returns {null | { status: number, code?: string, grund: string }}
 */
export function betreiberFreigabeRumpf(r) {
  const x = istObjekt(r) ? r : {};
  if (!Object.keys(x).every((k) => ["kennung", "entscheidung", "nachweis"].includes(k)) || typeof x.kennung !== "string"
    || !KENNUNG_FORM.test(x.kennung) || !ENTSCHEIDUNGEN_B.includes(x.entscheidung))
    return { status: 400, grund: "Angaben: kennung (lf-…), entscheidung (freigeben oder ablehnen), bei der Freigabe nachweis { art, bezug, kontakt }." };
  if (x.entscheidung !== "freigeben") return null;
  const n = x.nachweis;
  const a = istObjekt(n) ? n.ausweis : null;
  const fehler = !istObjekt(n) || !Object.keys(n).every((k) => ["art", "bezug", "kontakt", "ausweis"].includes(k)) || n.art !== "kontoadresse"
    || typeof n.kontakt !== "string" || !KONTAKT_FORM.test(n.kontakt) ? "Form"
    : bezugFehler(n.bezug) ? `nachweis.bezug: ${bezugFehler(n.bezug)}`
      : !istObjekt(a) || !Object.keys(a).every((k) => k === "art" || k === "bezug") || a.art !== "ausweis" ? "nachweis.ausweis fehlt"
        : bezugFehler(a.bezug) ? `nachweis.ausweis.bezug: ${bezugFehler(a.bezug)}` : null;
  if (fehler)
    return { status: 422, code: "EINZELRECHT_NACHWEIS",
      grund: `Ohne vermerkten Nachweis der Personenidentität keine Freigabe (${fehler}): nachweis.art "kontoadresse", nachweis.bezug `
        + `(${NACHWEIS_BEZUG_MIN} bis ${NACHWEIS_BEZUG_MAX} Zeichen: wer, wann, wie — ohne Adresse, ohne Ziffernfolgen ab 6), nachweis.kontakt (die Referenz `
        + "kw-… des Kontakts aus der Freigabeansicht) und nachweis.ausweis { art: \"ausweis\", bezug } (ohne Ausweisnummer, ohne Adresse)." };
  return null;
}

/**
 * @param {any} m @param {any} r Rumpf ohne mandantId und zweifaktor @param {Date} jetzt @param {string} heute
 * @param {{ kontakte?: (string|{ kontakt: string, sperre?: string })[]|null }} [opt] kontakte: die heutigen Eigenkontakte der
 *   Zielperson (daten.mjs) — Referenz, mit W65 als Eintrag mit Sperre (leitung, vertrag, jung); fehlt die Angabe, gibt es
 *   keine (fail-closed)
 * @returns {{ status: number, code?: string, grund: string } | { mandant: any, ereignis: any, widerruf: string|null }}
 */
export function betreiberFreigabeEntscheiden(m, r, jetzt, heute, { kontakte = null } = {}) {
  const x = istObjekt(r) ? r : {};
  const rumpfFehler = betreiberFreigabeRumpf(x);
  if (rumpfFehler) return rumpfFehler;
  if (!(jetzt instanceof Date) || !Number.isFinite(jetzt.getTime()) || !tagGueltig(heute))
    return { status: 400, grund: "Ungültiger Zeitpunkt." };
  if (!istObjekt(m)) return { status: 404, code: "EINZELRECHT_FREIGABE_UNBEKANNT", grund: "Zu dieser Kennung wartet kein Recht zur Lohnfreigabe." };
  if (m.demo === true) return { status: 403, code: "EINZELRECHT_DEMO", grund: "Im Demobetrieb wird keine Betreiberfreigabe erteilt." };
  const ziel = (Array.isArray(m.personen) ? m.personen : []).find((p) => istObjekt(p) && istObjekt(p[FELD]) && p[FELD].kennung === x.kennung);
  if (!ziel) return { status: 404, code: "EINZELRECHT_FREIGABE_UNBEKANNT", grund: "Zu dieser Kennung wartet kein Recht zur Lohnfreigabe." };
  const bf = ziel[FELD][BETREIBER_FELD];
  if (!istObjekt(bf) || bf.status !== "ausstehend")
    return { status: 409, code: "EINZELRECHT_FREIGABE_ERLEDIGT", grund: "Dieses Recht wartet nicht (mehr) auf eine Betreiberfreigabe." };
  const verlauf = Array.isArray(m[VERLAUF]) ? m[VERLAUF] : [];
  const am = jetzt.toISOString();
  let nachweis = null;
  if (x.entscheidung === "freigeben") {
    const n = x.nachweis;
    const bezug = n.bezug.trim();
    const ausweis = { art: "ausweis", bezug: n.ausweis.bezug.trim() };
    if (einzelrechtStand(m, ziel.id, heute) === "verfallen")
      return { status: 409, code: "EINZELRECHT_FREIGABE_VERFALLEN",
        grund: `Diese Vergabe hat ${WARTEN_TAGE} Tage auf die Betreiberfreigabe gewartet und ist verfallen. Die Leitung kann das Recht neu vergeben.` };
    /* W62: der gezeigte Eigenkontakt muss am heutigen Stand noch bestehen. */
    const heuteK = Array.isArray(kontakte) ? kontakte : [];
    if (!heuteK.length) return { status: 409, code: "EINZELRECHT_EIGENKONTAKT", grund: EIGENKONTAKT_MELDUNG };
    const treffer = heuteK.find((e) => (typeof e === "string" ? e : istObjekt(e) ? e.kontakt : null) === n.kontakt);
    if (!treffer)
      return { status: 409, code: "EINZELRECHT_KONTAKT",
        grund: "Der Kontakt passt nicht zum heutigen Stand der Person. Bitte die Freigabeansicht neu laden und den dort gezeigten Kontakt verwenden." };
    /* W65: nicht unabhängig (Leitung, Vertragsadresse) oder zu jung — keine Freigabe; eine unbekannte Sperre sperrt auch. */
    const sperre = typeof treffer === "string" ? null : treffer.sperre ?? null;
    if (sperre !== null)
      return { status: 409, ...(Object.hasOwn(SPERRE_ABSAGE, sperre) ? SPERRE_ABSAGE[sperre] : { code: "EINZELRECHT_KONTAKT", grund: "Der Kontakt ist gesperrt." }) };
    if (buchGeneration() === null)
      return { status: 503, grund: "Das Widerrufbuch ist nicht nutzbar. Nichts geändert." };
    /* Die Voraussetzungen der Vergabe gelten bei der Freigabe noch: aktive Person der Planung, Rolle wie bei der Vergabe,
       nicht dieselbe Identität wie die vergebende Leitung, Mindestalter und nicht entzogen (Widerrufbuch). Zugang und Faktor (30 Tage) prüft daten.mjs zusätzlich. */
    if (!personAktiv(ziel, heute) || !EINZELRECHT_ROLLEN.includes(ziel.rolle) || ziel[FELD].rolle !== ziel.rolle
      || selbeIdentitaet(m, ziel[FELD].von, ziel.id) || imBuch(m, ziel))
      return { status: 409, code: "EINZELRECHT_ZIEL", grund: "Die Person erfüllt die Voraussetzungen für das Recht zur Lohnfreigabe nicht mehr." };
    const seit = personAngelegtMs(m, ziel.id);
    if (seit === null || seit > jetzt.getTime() - MINDESTALTER_TAGE * TAG_MS)
      return { status: 409, code: "EINZELRECHT_ZU_FRUEH",
        grund: `Das Recht zur Lohnfreigabe bekommt eine Person frühestens ${MINDESTALTER_TAGE} Tage nach ihrer Anlage.` };
    nachweis = { art: n.art, bezug, kontakt: n.kontakt, ausweis };
  }
  const freigeben = x.entscheidung === "freigeben";
  const ereignis = { aktion: freigeben ? "betreiberfreigabe" : "betreiberablehnung", person: String(ziel.id), am, von: "betreiber" };
  const personen = m.personen.map((p) => {
    if (p !== ziel) return p;
    if (freigeben) return { ...p, [FELD]: { ...p[FELD], [BETREIBER_FELD]: { status: "freigegeben", seit: bf.seit, am, nachweis } } };
    const { [FELD]: _weg, ...rest } = p; // eslint-disable-line no-unused-vars
    return rest;
  });
  /* Abgelehnt: wie ein Entzug ins Widerrufbuch (fail-safe; der Aufrufer schreibt es VOR dem Bestand). */
  const widerruf = freigeben ? null : rechtPruefwert(m, ziel);
  return { ereignis, widerruf, mandant: { ...m, personen, [VERLAUF]: [...verlauf, ereignis].slice(-EINZELRECHT_VERLAUF_MAX) } };
}
