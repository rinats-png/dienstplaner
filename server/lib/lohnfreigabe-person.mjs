/* ==========================================================================
   EINZELRECHT „LOHNFREIGABE“ (S7, W52; Betreiberentscheidung 04.12.2026 09:00 Nr. 1)

   „Es muss sich bei der zweiten freigebenden Person jedoch nicht zwingend um eine zweite Leitung handeln. Eine andere
   personengebundene, ausdrücklich für die Lohnfreigabe berechtigte Person des Betriebs darf die zweite Freigabe
   übernehmen … Keine Selbstfreigabe, keine Mehrfachidentität derselben Person und keine pauschale Erweiterung von
   Zugriffsrechten.“

   - Vergeben und entziehen nur die Leitung (org.edit, mit Person), einzeln je Person, über POST /api/lohnfreigabe-recht.
     Nie über PUT /api/bestand (Serverfeld, lohnfreigabeAusGespeichert), nie aus einer Sicherung, nie in einem neuen Betrieb.
   - Ziel nur eine aktive, nicht anonymisierte Person der Planung (EINZELRECHT_ROLLEN) — eine Rolle, die Monatsabschluss
     und Lohnausgabe schon sieht (staff.edit, Vollschreibrecht). Das Recht erweitert nur um die zweite Freigabe
     (lohnexport-freigeben, korrektur-freigeben); Bestätigen, Korrektur beginnen oder verwerfen bleiben bei der Leitung.
   - Nicht die Leitung selbst, keine zweite Identität derselben Person (gleiche Personalnummer, identitaet()).
   - Das Recht gilt der Rolle beim Erteilen: ein Rollenwechsel macht es wirkungslos, per PUT fällt es weg („entfallen“).
   - Nutzen (daten.mjs): nur mit Sitzung mit Person und bestandenem zweitem Faktor (personengebunden), nie Demo.
   - Verlauf am Betrieb (lohnfreigabeVerlauf: erteilt, entzogen, entfallen), Spur im Betriebsprotokoll (nur Kennungen).
   Dunkel hinter CENTRIC_LOHN_FREIGABE_PERSON (schalter.mjs lohnfreigabePersonAn).
   ========================================================================== */

import { createHash, randomBytes } from "node:crypto";

const istObjekt = (x) => !!x && typeof x === "object" && !Array.isArray(x);
const hat = (o, k) => Object.prototype.hasOwnProperty.call(o, k);

/* W52-Review (b, c): Karenz und Mindestalter.
   KARENZ_TAGE 14: Zwischen Vergabe und erster Wirkung liegen zwei Wochen, in denen alle Leitungen und der Betreiber die
   Meldung sehen (d) und eine Vergabe ohne Absprache zurücknehmen können.
   MINDESTALTER_TAGE 30: Person (Serverstempel angelegtAm) und persönlicher Zugang (Code oder Konto) bestehen bei der
   Vergabe seit mindestens einem vollen Abrechnungsmonat. Eine eigens angelegte Scheinperson müsste damit einen ganzen
   Monat im Dienstplan, in der Zeiterfassung und in der Personalliste aller Leitungen stehen, bevor sie das Recht bekommen
   kann — und danach noch die Karenz überstehen. Länger (etwa 90 Tage) sperrte neue Planungskräfte ein Quartal lang aus
   der Vertretung aus; kürzer läge innerhalb eines Abrechnungsmonats und wäre im Monatsabschluss nicht zwingend sichtbar. */
export const KARENZ_TAGE = 14;
export const MINDESTALTER_TAGE = 30;
const TAG_MS = 86400000;

/* W52-Review (Rücksicherung): Prüfwerte entzogener Rechte aus dem Widerrufbuch im Zustand (lohnfreigabe-zugang.mjs,
   widerrufbuchLaden). null: Buch nicht lesbar oder (noch) nicht geladen — dann gilt kein Einzelrecht (fail-closed). */
let WIDERRUFE = /** @type {Set<string>|null} */ (null);
/** @param {Set<string>|null} menge */
export function widerrufeSetzen(menge) { WIDERRUFE = menge; }
/** Prüfwert eines Buch-Eintrags (Kennungen ohne Personenbezug). @param {any[]} teile */
export const widerrufPruefwert = (teile) => createHash("sha256").update(`lohnfreigabe-widerruf|${teile.map(String).join("|")}`).digest("hex");

/** Rollen, denen die Leitung das Einzelrecht geben kann: nur die Planung (staff.edit, Vollschreibrecht, ohne org.edit). */
export const EINZELRECHT_ROLLEN = Object.freeze(["planer"]);
export const EINZELRECHT_VERLAUF_MAX = 500;
const FELD = "lohnfreigabe";
const STEMPEL = "angelegtAm";
/** Der Prüfwert des Einzelrechts einer Person: die zufällige Kennung der Vergabe (seit dem W52-Review); ohne sie (Altbestand
    aus W52, nie aktiv) Betrieb, Person und Zeitpunkt. */
const rechtPruefwert = (m, p) => {
  const r = p[FELD];
  return istObjekt(r) && typeof r.kennung === "string" && /^lf-[0-9a-f]{24}$/.test(r.kennung)
    ? widerrufPruefwert(["recht", r.kennung]) : widerrufPruefwert(["recht", m && m.id, p.id, r && r.am]);
};
const VERLAUF = "lohnfreigabeVerlauf";
const STANDARD = "lohnFreigabeStandard";

/** @param {any} m @param {any} id */
const personVon = (m, id) => (Array.isArray(m && m.personen) ? m.personen : []).find((p) => istObjekt(p) && String(p.id) === String(id)) || null;

/** Aktiv: nicht anonymisiert, nicht vor `heute` ausgetreten. @param {any} p @param {string} heute */
export const personAktiv = (p, heute) => istObjekt(p) && !p.anonym && !(typeof p.austritt === "string" && p.austritt && p.austritt.slice(0, 10) < heute);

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

const tagPlus = (iso, n) => new Date(Date.parse(String(iso).slice(0, 10) + "T00:00:00Z") + n * TAG_MS).toISOString().slice(0, 10);
/** Ist das gespeicherte Recht einer Person im Widerrufbuch (oder das Buch nicht nutzbar)? */
const imBuch = (m, p) => WIDERRUFE === null || WIDERRUFE.has(rechtPruefwert(m, p));

/**
 * Stand des Einzelrechts einer Person heute: "ok", "karenz" (vergeben, aber noch keine 14 Tage) oder "fehlt" (keins,
 * entzogen laut Widerrufbuch, Rolle gewechselt, ausgetreten, anonymisiert). Schalter prüft der Aufrufer.
 * @param {any} m @param {any} id @param {string} heute
 */
export function einzelrechtStand(m, id, heute) {
  const p = personVon(m, id);
  if (!p || !personAktiv(p, heute) || !EINZELRECHT_ROLLEN.includes(p.rolle) || !istObjekt(p[FELD]) || p[FELD].rolle !== p.rolle
    || !Number.isFinite(Date.parse(p[FELD].am)) || imBuch(m, p)) return "fehlt";
  return tagPlus(p[FELD].am, KARENZ_TAGE) <= heute ? "ok" : "karenz";
}
/** Hat die Person heute ein wirksames Einzelrecht? @param {any} m @param {any} id @param {string} heute */
export const einzelrechtGueltig = (m, id, heute) => einzelrechtStand(m, id, heute) === "ok";
/** Zeitpunkt der Vergabe (ms) des gespeicherten Rechts, sonst null. @param {any} m @param {any} id */
export function einzelrechtVergabeMs(m, id) {
  const p = personVon(m, id);
  const t = p && istObjekt(p[FELD]) ? Date.parse(p[FELD].am) : NaN;
  return Number.isFinite(t) ? t : null;
}
/** Serverstempel der Person (ms) oder null (Altbestand). @param {any} m @param {any} id */
export function personAngelegtMs(m, id) {
  const p = personVon(m, id);
  const t = p && typeof p[STEMPEL] === "string" ? Date.parse(p[STEMPEL]) : NaN;
  return Number.isFinite(t) ? t : null;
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
  /* Ein Recht, das laut Widerrufbuch entzogen ist (etwa nach dem Zurückspielen des ganzen Datenbestands), zählt als keins. */
  const vorhanden = istObjekt(ziel[FELD]) && !imBuch(m, ziel);
  if (x.erteilen) {
    if (!personAktiv(ziel, heute) || !EINZELRECHT_ROLLEN.includes(ziel.rolle) || selbeIdentitaet(m, ich, ziel.id))
      return { status: 409, code: "EINZELRECHT_ZIEL",
        grund: "Das Recht zur Lohnfreigabe bekommt nur eine aktive Person der Planung — nicht die Leitung selbst und keine zweite Identität derselben Person." };
    if (vorhanden) return { status: 409, code: "EINZELRECHT_SCHON", grund: "Diese Person hat das Recht zur Lohnfreigabe schon." };
    const seit = personAngelegtMs(m, ziel.id);
    if (seit !== null && seit > jetzt.getTime() - MINDESTALTER_TAGE * TAG_MS)
      return { status: 409, code: "EINZELRECHT_ZU_FRUEH",
        grund: `Das Recht zur Lohnfreigabe bekommt eine Person frühestens ${MINDESTALTER_TAGE} Tage nach ihrer Anlage.` };
  } else if (!istObjekt(ziel[FELD])) return { status: 409, code: "EINZELRECHT_FEHLT", grund: "Diese Person hat kein Recht zur Lohnfreigabe." };
  /* Entzug: der Prüfwert des entzogenen Rechts kommt ins Widerrufbuch (der Aufrufer schreibt es VOR dem Bestand). */
  const widerruf = x.erteilen ? null : rechtPruefwert(m, ziel);
  const ereignis = { aktion: x.erteilen ? "erteilt" : "entzogen", person: String(ziel.id), am, von: ich };
  const kennungNeu = `lf-${randomBytes(12).toString("hex")}`;
  const personen = m.personen.map((p) => {
    if (p !== ziel) return p;
    if (x.erteilen) return { ...p, [FELD]: { am, von: ich, rolle: p.rolle, kennung: kennungNeu } };
    const { [FELD]: _weg, ...rest } = p; // eslint-disable-line no-unused-vars
    return rest;
  });
  return { ereignis, widerruf, mandant: { ...m, personen, [VERLAUF]: [...verlauf, ereignis].slice(-EINZELRECHT_VERLAUF_MAX) } };
}

/**
 * Serverfelder aus dem gespeicherten Stand (PUT /api/bestand, Wiederherstellung): Einzelrecht je Person (nach Kennung),
 * sein Verlauf und die Einführung des Standards (einstellungen.lohnFreigabeStandard). Mitgeschickt, verändert oder
 * weggelassen: wirkungslos. Ändert sich die Rolle einer Person mit Recht, fällt es weg (Verlauf „entfallen“).
 * @param {any} altM gespeicherter Betrieb @param {any} neuM übermittelter (oder zurückgeholter) Betrieb
 * W52-Review (c): Der Serverstempel angelegtAm einer Person kommt ebenso aus dem gespeicherten Stand; eine neue Person
 * bekommt ihn mit `o.stempeln` (Schalter an), sonst keinen. `o.neueBehalten` (Wiederherstellung): eine Person, die es heute
 * nicht mehr gibt, behält den Stempel der Sicherung (Serverdaten, nicht vom Client).
 * @param {{ am?: string, stempeln?: boolean, neueBehalten?: boolean }} [o]
 */
export function lohnfreigabeAusGespeichert(altM, neuM, o = {}) {
  if (!istObjekt(neuM)) return neuM;
  const alt = istObjekt(altM) ? altM : {};
  const aus = { ...neuM };
  const altVerlauf = Array.isArray(alt[VERLAUF]) ? alt[VERLAUF] : null;
  const entfallen = [];
  const am = typeof o.am === "string" ? o.am : new Date().toISOString();
  if (Array.isArray(neuM.personen)) {
    aus.personen = neuM.personen.map((p) => {
      if (!istObjekt(p)) return p;
      const a = personVon(alt, p.id);
      const { [FELD]: _weg, [STEMPEL]: _st, ...ohne0 } = p; // eslint-disable-line no-unused-vars
      const ohne = a && typeof a[STEMPEL] === "string" ? { ...ohne0, [STEMPEL]: a[STEMPEL] }
        : !a && o.neueBehalten === true && typeof p[STEMPEL] === "string" ? { ...ohne0, [STEMPEL]: p[STEMPEL] }
          : !a && o.stempeln === true ? { ...ohne0, [STEMPEL]: am } : ohne0;
      if (!a || !istObjekt(a[FELD])) return ohne;
      if (a.rolle !== p.rolle) { entfallen.push(String(p.id)); return ohne; }
      return { ...ohne, [FELD]: a[FELD] };
    });
  }
  const verlauf = [...(altVerlauf || []), ...entfallen.map((person) => ({ aktion: "entfallen", person, am, grund: "rolle" }))];
  if (altVerlauf || entfallen.length) aus[VERLAUF] = verlauf.slice(-EINZELRECHT_VERLAUF_MAX); else delete aus[VERLAUF];
  if (istObjekt(neuM.einstellungen) || (istObjekt(alt.einstellungen) && hat(alt.einstellungen, STANDARD))) {
    const e = { ...(istObjekt(neuM.einstellungen) ? neuM.einstellungen : {}) };
    if (istObjekt(alt.einstellungen) && hat(alt.einstellungen, STANDARD)) e[STANDARD] = alt.einstellungen[STANDARD];
    else delete e[STANDARD];
    aus.einstellungen = e;
  }
  return aus;
}

/** Neuer Betrieb, neuer Raum: ohne Einzelrechte, ohne Verlauf, ohne Einführung. @param {any} m */
export function lohnfreigabeVerwerfen(m) {
  if (!istObjekt(m)) return m;
  const aus = { ...m };
  delete aus[VERLAUF];
  if (Array.isArray(aus.personen)) aus.personen = aus.personen.map((p) => {
    if (!istObjekt(p) || (!hat(p, FELD) && !hat(p, STEMPEL))) return p;
    const { [FELD]: _weg, [STEMPEL]: _st, ...rest } = p; // eslint-disable-line no-unused-vars
    return rest;
  });
  if (istObjekt(aus.einstellungen) && hat(aus.einstellungen, STANDARD)) {
    const { [STANDARD]: _weg, ...rest } = aus.einstellungen; // eslint-disable-line no-unused-vars
    aus.einstellungen = rest;
  }
  return aus;
}
