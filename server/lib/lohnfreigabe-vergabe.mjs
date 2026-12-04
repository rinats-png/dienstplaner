/* ==========================================================================
   LOHNFREIGABE: VERGABE DES EINZELRECHTS UND IDENTITÄT (S7, W52)

   Getrennt von lohnfreigabe-person.mjs, weil rechte.mjs (und damit der Importbaum des Planer-Rechenwegs) jenes Modul
   erreicht: Die Identitätsprüfung liest die Personalnummer, die der Rechenweg nie sehen darf
   (pruefungen/intelligence-planer-projektion.test.js). Dieses Modul importieren nur daten.mjs (Vergabe, Bestätigung) —
   monatsabschluss.mjs bekommt selbeIdentitaet hineingereicht (opt.selbeIdentitaet).
   ========================================================================== */
import { randomBytes } from "node:crypto";
import { personVon, personAktiv, imBuch, rechtPruefwert, FELD, VERLAUF, TAG_MS, EINZELRECHT_ROLLEN, EINZELRECHT_VERLAUF_MAX,
  MINDESTALTER_TAGE, personAngelegtMs, buchGeneration, BETREIBER_FELD, betreiberFreigabeNoetig } from "./lohnfreigabe-person.mjs";

const istObjekt = (x) => !!x && typeof x === "object" && !Array.isArray(x);

/** Identität einer Person für „keine Mehrfachidentität“: die Personalnummer, sonst die Kennung. @param {any} m @param {any} id */
export function identitaet(m, id) {
  if (id === null || id === undefined || String(id) === "") return null;
  const p = personVon(m, id);
  const pnr = p && typeof p.personalnummer === "string" ? p.personalnummer.trim() : p && typeof p.personalnummer === "number" ? String(p.personalnummer) : "";
  return pnr ? `pnr:${pnr}` : `id:${String(id)}`;
}
/** Sind a und b dieselbe Person (Kennung oder Identität)? Unbekannt (null) zählt als dieselbe (fail-closed). */
export function selbeIdentitaet(m, a, b) {
  if (a === null || a === undefined || b === null || b === undefined) return true;
  if (String(a) === String(b)) return true;
  return identitaet(m, a) === identitaet(m, b);
}

/**
 * POST /api/lohnfreigabe-recht { personId, erteilen }: das Einzelrecht erteilen (true) oder entziehen (false). Rein.
 * @param {any} m @param {any} r Rumpf @param {{ personId: any }} wer handelnde Leitung @param {Date} jetzt @param {string} heute
 * @returns {{ status: number, code?: string, grund: string } | { mandant: any, ereignis: any, widerruf: string|null }}
 */
export function einzelrechtAendern(m, r, wer, jetzt, heute) {
  const x = istObjekt(r) ? r : {};
  if (!Object.keys(x).every((k) => k === "personId" || k === "erteilen") || typeof x.personId !== "string" || !x.personId || typeof x.erteilen !== "boolean")
    return { status: 400, grund: "Angaben: personId (Kennung) und erteilen (true oder false)." };
  const ich = wer && wer.personId !== null && wer.personId !== undefined ? String(wer.personId) : null;
  if (ich === null) return { status: 403, grund: "Das Recht vergibt eine erkennbare Person der Leitung." };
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
  const vorhanden = istObjekt(ziel[FELD]) && !imBuch(m, ziel);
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

   POST /api/lohnfreigabe-betreiberfreigabe { mandantId, kennung, entscheidung, nachweis: { art, bezug }, zweifaktor }:
   der Betreiber gibt ein wartendes Recht frei oder lehnt es ab. Frischer zweiter Faktor (betreiberFaktorFrisch) und
   frische Anmeldung prüft daten.mjs. Hier (rein): ohne vermerkten unabhängigen Nachweis der Personenidentität keine
   Freigabe — Art aus einer festen Liste, dazu ein Bezug als Freitext (wer, wann, über welchen hinterlegten Weg). Der
   Server erfindet keinen Nachweis und prüft ihn nicht selbst; er hält fest, was der Betreiber vermerkt.
   Die Ziel-Person wird nur über die zufällige Kennung der Vergabe gefunden (keine Personenkennung im Rumpf).
   -------------------------------------------------------------------------- */
export const NACHWEIS_ARTEN = Object.freeze(["rueckruf", "ausweis"]);
export const NACHWEIS_BEZUG_MIN = 5, NACHWEIS_BEZUG_MAX = 300;
const ENTSCHEIDUNGEN_B = ["freigeben", "ablehnen"];

/**
 * @param {any} m @param {any} r Rumpf ohne mandantId und zweifaktor @param {Date} jetzt @param {string} heute
 * @returns {{ status: number, code?: string, grund: string } | { mandant: any, ereignis: any, widerruf: string|null }}
 */
export function betreiberFreigabeEntscheiden(m, r, jetzt, heute) {
  const x = istObjekt(r) ? r : {};
  if (!Object.keys(x).every((k) => ["kennung", "entscheidung", "nachweis"].includes(k)) || typeof x.kennung !== "string"
    || !/^lf-[0-9a-f]{24}$/.test(x.kennung) || !ENTSCHEIDUNGEN_B.includes(x.entscheidung))
    return { status: 400, grund: "Angaben: kennung (lf-…), entscheidung (freigeben oder ablehnen), bei der Freigabe nachweis { art, bezug }." };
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
    const bezug = istObjekt(n) && typeof n.bezug === "string" ? n.bezug.trim() : "";
    if (!istObjekt(n) || !Object.keys(n).every((k) => k === "art" || k === "bezug") || !NACHWEIS_ARTEN.includes(n.art)
      || bezug.length < NACHWEIS_BEZUG_MIN || bezug.length > NACHWEIS_BEZUG_MAX)
      return { status: 422, code: "EINZELRECHT_NACHWEIS",
        grund: `Ohne vermerkten unabhängigen Nachweis der Personenidentität keine Freigabe: nachweis.art (${NACHWEIS_ARTEN.join(" oder ")}) und nachweis.bezug (${NACHWEIS_BEZUG_MIN} bis ${NACHWEIS_BEZUG_MAX} Zeichen: wer, wann, über welchen hinterlegten Weg).` };
    if (buchGeneration() === null)
      return { status: 503, grund: "Das Widerrufbuch ist nicht nutzbar. Nichts geändert." };
    /* Die Voraussetzungen der Vergabe gelten bei der Freigabe noch: aktive Person der Planung, Rolle wie bei der Vergabe,
       nicht entzogen (Widerrufbuch). Zugang und Faktor (30 Tage) prüft daten.mjs zusätzlich. */
    if (!personAktiv(ziel, heute) || !EINZELRECHT_ROLLEN.includes(ziel.rolle) || ziel[FELD].rolle !== ziel.rolle || imBuch(m, ziel))
      return { status: 409, code: "EINZELRECHT_ZIEL", grund: "Die Person erfüllt die Voraussetzungen für das Recht zur Lohnfreigabe nicht mehr." };
    nachweis = { art: n.art, bezug };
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
