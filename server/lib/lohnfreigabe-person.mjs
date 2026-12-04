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

const istObjekt = (x) => !!x && typeof x === "object" && !Array.isArray(x);
const hat = (o, k) => Object.prototype.hasOwnProperty.call(o, k);

/** Rollen, denen die Leitung das Einzelrecht geben kann: nur die Planung (staff.edit, Vollschreibrecht, ohne org.edit). */
export const EINZELRECHT_ROLLEN = Object.freeze(["planer"]);
export const EINZELRECHT_VERLAUF_MAX = 500;
const FELD = "lohnfreigabe";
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

/** Hat die Person heute ein wirksames Einzelrecht? (Schalter prüft der Aufrufer.) @param {any} m @param {any} id @param {string} heute */
export function einzelrechtGueltig(m, id, heute) {
  const p = personVon(m, id);
  return !!p && personAktiv(p, heute) && EINZELRECHT_ROLLEN.includes(p.rolle) && istObjekt(p[FELD]) && p[FELD].rolle === p.rolle;
}

/**
 * POST /api/lohnfreigabe-recht { personId, erteilen }: das Einzelrecht erteilen (true) oder entziehen (false). Rein.
 * @param {any} m @param {any} r Rumpf @param {{ personId: any }} wer handelnde Leitung @param {Date} jetzt @param {string} heute
 * @returns {{ status: number, code?: string, grund: string } | { mandant: any, ereignis: any }}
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
  if (verlauf.length >= EINZELRECHT_VERLAUF_MAX) return { status: 409, grund: "Der Verlauf der Lohnfreigaberechte ist voll. Bitte mit dem Betreiber klären." };
  const am = jetzt.toISOString();
  if (x.erteilen) {
    if (!personAktiv(ziel, heute) || !EINZELRECHT_ROLLEN.includes(ziel.rolle) || selbeIdentitaet(m, ich, ziel.id))
      return { status: 409, code: "EINZELRECHT_ZIEL",
        grund: "Das Recht zur Lohnfreigabe bekommt nur eine aktive Person der Planung — nicht die Leitung selbst und keine zweite Identität derselben Person." };
    if (istObjekt(ziel[FELD])) return { status: 409, code: "EINZELRECHT_SCHON", grund: "Diese Person hat das Recht zur Lohnfreigabe schon." };
  } else if (!istObjekt(ziel[FELD])) return { status: 409, code: "EINZELRECHT_FEHLT", grund: "Diese Person hat kein Recht zur Lohnfreigabe." };
  const ereignis = { aktion: x.erteilen ? "erteilt" : "entzogen", person: String(ziel.id), am, von: ich };
  const personen = m.personen.map((p) => {
    if (p !== ziel) return p;
    if (x.erteilen) return { ...p, [FELD]: { am, von: ich, rolle: p.rolle } };
    const { [FELD]: _weg, ...rest } = p; // eslint-disable-line no-unused-vars
    return rest;
  });
  return { ereignis, mandant: { ...m, personen, [VERLAUF]: [...verlauf, ereignis] } };
}

/**
 * Serverfelder aus dem gespeicherten Stand (PUT /api/bestand, Wiederherstellung): Einzelrecht je Person (nach Kennung),
 * sein Verlauf und die Einführung des Standards (einstellungen.lohnFreigabeStandard). Mitgeschickt, verändert oder
 * weggelassen: wirkungslos. Ändert sich die Rolle einer Person mit Recht, fällt es weg (Verlauf „entfallen“).
 * @param {any} altM gespeicherter Betrieb @param {any} neuM übermittelter (oder zurückgeholter) Betrieb
 * @param {{ am?: string }} [o]
 */
export function lohnfreigabeAusGespeichert(altM, neuM, o = {}) {
  if (!istObjekt(neuM)) return neuM;
  const alt = istObjekt(altM) ? altM : {};
  const aus = { ...neuM };
  const altVerlauf = Array.isArray(alt[VERLAUF]) ? alt[VERLAUF] : null;
  const entfallen = [];
  if (Array.isArray(neuM.personen)) {
    aus.personen = neuM.personen.map((p) => {
      if (!istObjekt(p)) return p;
      const a = personVon(alt, p.id);
      const { [FELD]: _weg, ...ohne } = p; // eslint-disable-line no-unused-vars
      if (!a || !istObjekt(a[FELD])) return ohne;
      if (a.rolle !== p.rolle) { entfallen.push(String(p.id)); return ohne; }
      return { ...ohne, [FELD]: a[FELD] };
    });
  }
  const am = typeof o.am === "string" ? o.am : new Date().toISOString();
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
    if (!istObjekt(p) || !hat(p, FELD)) return p;
    const { [FELD]: _weg, ...rest } = p; // eslint-disable-line no-unused-vars
    return rest;
  });
  if (istObjekt(aus.einstellungen) && hat(aus.einstellungen, STANDARD)) {
    const { [STANDARD]: _weg, ...rest } = aus.einstellungen; // eslint-disable-line no-unused-vars
    aus.einstellungen = rest;
  }
  return aus;
}
