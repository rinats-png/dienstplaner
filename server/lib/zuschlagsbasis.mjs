/* ==========================================================================
   ZUSCHLAGSBASIS JE ZUSCHLAGSART (W9-Lohn 4; Betreiberentscheidung 03.12. §5, Abgleich A-5)

   Bis hierher zählten Nacht-, Sonntags-, Feiertags- und Samstagsstunden fest
   die Anwesenheit (Beginn bis Ende, ohne Pausenabzug; ZUSCHLAGSBASIS_HINWEIS).
   Je Zuschlagsart wählt der Betrieb jetzt:
     anwesenheit  wie bisher (Vorgabe, ohne Eintrag);
     arbeitszeit  Anwesenheit ohne Pause. Die Lage der Pause erfasst CENTRIC
                  nicht; die Pause des Dienstes wird anteilig über die
                  Dienstzeit verteilt (Rechenweg, so benannt — keine Vorgabe);
     tarif        belegte Tarifgrundlage: Quelle und Fundstelle sind Pflicht,
                  dazu, welche der beiden Rechnungen der Beleg vorschreibt
                  (`rechnet`). CENTRIC kennt keine Tarifinhalte und erfindet
                  keine; ohne Beleg wird „tarif“ abgewiesen.
   Gesetzt über POST /api/zuschlagsbasis (Schalter CENTRIC_LOHN_ZUSCHLAGSBASIS,
   Recht wie der Lohnexport), mit Verlauf vom Server. Der allgemeine
   Schreibweg ändert das Feld nie (rechte.mjs). Der Abschluss friert die
   wirksame Basis ein (`zb` im Verzeichnis des Monats) und rechnet die
   Zuschläge damit; abgeschlossene Monate behalten ihre Basis.
   Rein: keine Ablage, keine Uhr.
   ========================================================================== */
export const ZUSCHLAGSARTEN = Object.freeze(["nacht", "sonntag", "feiertag", "samstag"]);
export const ZUSCHLAGSBASEN = Object.freeze(["anwesenheit", "arbeitszeit", "tarif"]);
export const ZB_VERLAUF_MAX = 50;
const NAMEN = { nacht: "Nacht", sonntag: "Sonntag", feiertag: "Feiertag", samstag: "Samstag" };
const objekt = (x) => !!x && typeof x === "object" && !Array.isArray(x);
const text = (w) => (typeof w === "string" ? w.trim() : "");
const hatSteuerzeichen = (w) => [...text(w)].some((z) => z.charCodeAt(0) < 32 || z.charCodeAt(0) === 127);

/** @returns {string|null} Grund oder null */
export function zuschlagsbasisFehler(zb) {
  if (!objekt(zb)) return "Zuschlagsbasis: kein Objekt.";
  for (const k of Object.keys(zb)) if (!ZUSCHLAGSARTEN.includes(k)) return `Zuschlagsbasis: unbekannte Zuschlagsart „${String(k).slice(0, 40)}“.`;
  for (const k of ZUSCHLAGSARTEN) {
    const e = zb[k];
    if (e === undefined || e === null) continue;
    if (!objekt(e) || !ZUSCHLAGSBASEN.includes(e.basis)) return `Zuschlagsbasis „${k}“: Anwesenheit, Arbeitszeit oder Tarif.`;
    if (e.basis === "tarif") {
      if (text(e.quelle).length < 3 || text(e.quelle).length > 200 || hatSteuerzeichen(e.quelle)) return `Zuschlagsbasis „${k}“: Tarif braucht die Quelle (3–200 Zeichen ohne Steuerzeichen).`;
      if (text(e.fundstelle).length < 3 || text(e.fundstelle).length > 200 || hatSteuerzeichen(e.fundstelle)) return `Zuschlagsbasis „${k}“: Tarif braucht die Fundstelle (3–200 Zeichen ohne Steuerzeichen).`;
      if (e.rechnet !== "anwesenheit" && e.rechnet !== "arbeitszeit") return `Zuschlagsbasis „${k}“: Was schreibt der Tarif vor — Anwesenheit oder Arbeitszeit?`;
    }
  }
  return null;
}

/** Eine Angabe ohne Verlauf, nur mit den Feldern ihrer Basis; Anwesenheit ohne Beleg: null (Vorgabe). */
function kern(e) {
  if (!objekt(e) || !ZUSCHLAGSBASEN.includes(e.basis)) return null;
  if (e.basis === "tarif") return { basis: "tarif", rechnet: e.rechnet, quelle: text(e.quelle), fundstelle: text(e.fundstelle) };
  return e.basis === "arbeitszeit" ? { basis: "arbeitszeit" } : null;
}

/** Die wirksame Basis je Zuschlagsart (Anzeige): eigene oder Anwesenheit (Vorgabe, gekennzeichnet). */
export function zuschlagsbasisWirksam(m) {
  const eigene = objekt(m && m.zuschlagsbasis) ? m.zuschlagsbasis : {};
  return Object.fromEntries(ZUSCHLAGSARTEN.map((k) => [k, objekt(eigene[k]) && kern(eigene[k])
    ? eigene[k] : { basis: "anwesenheit", vorgabe: true, ...(objekt(eigene[k]) && Array.isArray(eigene[k].verlauf) ? { verlauf: eigene[k].verlauf } : {}) }]));
}

/** Was die Rechnung je Zuschlagsart braucht (eingefroren als `zb`): nur Arten mit Abzug; leer → null. */
export function zuschlagsbasisRechnung(m) {
  const eigene = objekt(m && m.zuschlagsbasis) ? m.zuschlagsbasis : {};
  const aus = {};
  for (const k of ZUSCHLAGSARTEN) {
    const e = kern(eigene[k]);
    if (e) aus[k] = e;
  }
  return Object.keys(aus).length ? aus : null;
}

/** Rechnet die Art mit Arbeitszeit (Pause anteilig abgezogen)? @param {any} zb eingefrorene oder wirksame Rechnung */
export const mitArbeitszeit = (zb, art) => {
  const e = objekt(zb) ? zb[art] : null;
  return !!e && (e.basis === "arbeitszeit" || (e.basis === "tarif" && e.rechnet === "arbeitszeit"));
};

const alsZahl = (x) => {
  if (typeof x === "number") return Number.isFinite(x) ? x : null;
  if (typeof x === "string" && x.trim() !== "") {
    const n = Number(x);
    return Number.isFinite(n) ? n : null;
  }
  return null;
};

/**
 * Anteil der Arbeitszeit an der Anwesenheit eines Dienstes: (Dauer − Pause) / Dauer, Pause in Minuten aus dem Dienst.
 * Rechenweg: die Pause anteilig über die Dienstzeit (ihre Lage ist nicht erfasst). Ohne Pause 1.
 * @param {number} dauerMin Anwesenheit in Minuten @param {any} pause Minuten
 */
export function arbeitszeitAnteil(dauerMin, pause) {
  const p = alsZahl(pause);
  if (typeof dauerMin !== "number" || !Number.isFinite(dauerMin) || dauerMin <= 0 || p === null || p <= 0) return 1;
  return Math.max(0, (dauerMin - Math.min(p, dauerMin)) / dauerMin);
}

/**
 * Zuschlagsbasis setzen (Server). Rückgabe { mandant, geaendert } oder { status, grund }.
 * @param {any} m @param {{zuschlagsbasis?: any}} r @param {any} wer @param {Date} jetzt
 */
export function zuschlagsbasisSetzen(m, r, wer, jetzt) {
  const ein = r && r.zuschlagsbasis;
  const fehler = zuschlagsbasisFehler(ein);
  if (fehler) return { status: 422, grund: fehler };
  if (!(jetzt instanceof Date) || !Number.isFinite(jetzt.getTime()))
    return { status: 400, grund: "Ungültiger Zeitpunkt." };
  const alt = objekt(m && m.zuschlagsbasis) ? m.zuschlagsbasis : {};
  const von = { personId: wer && wer.personId !== undefined ? wer.personId : null, name: (wer && wer.name) || null, rolle: (wer && wer.rolle) || null };
  const neu = {}, geaendert = [];
  for (const k of ZUSCHLAGSARTEN) {
    const vorher = objekt(alt[k]) ? alt[k] : null;
    const verlauf = vorher && Array.isArray(vorher.verlauf) ? vorher.verlauf : [];
    const kv = kern(vorher), kn = kern(ein[k]);
    if (JSON.stringify(kv) === JSON.stringify(kn)) {
      if (vorher) neu[k] = vorher;
      continue;
    }
    if (verlauf.length >= ZB_VERLAUF_MAX)
      return { status: 409, grund: `Zuschlagsbasis „${k}“: Der Verlauf ist voll (${ZB_VERLAUF_MAX} Änderungen). Bitte mit dem Betreiber klären.` };
    geaendert.push(k);
    neu[k] = { ...(kn || { basis: "anwesenheit" }), verlauf: [...verlauf, { ...(kv || { basis: "anwesenheit" }), bis: jetzt.toISOString(), geaendertVon: von }] };
  }
  if (!geaendert.length) return { status: 409, grund: "Nichts geändert." };
  return { mandant: { ...m, zuschlagsbasis: neu }, geaendert };
}

/** Der Betrieb ohne Zuschlagsbasis (Schalter aus: der Abschluss rechnet die Anwesenheit). Ohne Feld derselbe Gegenstand. */
export function zuschlagsbasisDunkel(m) {
  if (!objekt(m) || !Object.prototype.hasOwnProperty.call(m, "zuschlagsbasis")) return m;
  const { zuschlagsbasis: _z, ...ohne } = m; // eslint-disable-line no-unused-vars
  return ohne;
}

/** Die Annahme des Rechenwegs Arbeitszeit (W10 I-q) — eine Stelle für Editor, Blatt und Lohnausgabe. */
export const PAUSE_ANNAHME = "Annahme: Pause gleichmäßig über die Dienstzeit verteilt (Lage nicht erfasst)";

/** Ein Satz je abweichender Zuschlagsart für Blatt und Lohnausgabe; leer bei reiner Anwesenheit. */
export function zuschlagsbasisZeilen(zb) {
  const aus = [];
  for (const k of ZUSCHLAGSARTEN) {
    const e = objekt(zb) ? zb[k] : null;
    if (!e) continue;
    if (e.basis === "arbeitszeit") aus.push(`${NAMEN[k]}: Arbeitszeit. ${PAUSE_ANNAHME}.`);
    else if (e.basis === "tarif") aus.push(`${NAMEN[k]}: Tarifgrundlage ${e.quelle}, ${e.fundstelle} — gerechnet als ${e.rechnet === "arbeitszeit" ? `Arbeitszeit. ${PAUSE_ANNAHME}` : "Anwesenheit"}.`);
  }
  return aus;
}
