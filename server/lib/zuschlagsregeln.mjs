/* ==========================================================================
   ZUSCHLAGSREGELN MIT QUELLE, GÜLTIGKEIT UND VERLAUF (W71 S6; Betreiberentscheidung 03.12. A-5,
   Abgleich „Quellen, Gültigkeit, Änderungen nachvollziehbar“)

   Bis hierher änderte die Oberfläche `zuschlaege` über den allgemeinen Schreibweg (setzeZuschlag/loescheZuschlag),
   ohne Spur, wer wann was geändert hat. Hier:
   - Jede Regel trägt wahlweise `quelle` (woher Prozentsatz und Anlass stammen) und `gueltigAb` (Kalendertag). Neue und
     geänderte Regeln brauchen eine Quelle; Löschen nicht. Gültigkeit ist Angabe, keine Umrechnung (wie bei den Lohnarten).
   - Den Verlauf (`zuschlaegeVerlauf`) schreibt nur der Server: je geänderter Regel { am, von, id, alt, neu } — alt null
     bei neuen, neu null bei gelöschten Regeln. Mitgeschickter Verlauf wirkt nie, auf keinem Weg.
   Geschrieben wird über POST /api/zuschlagsregeln (Schalter CENTRIC_LOHNARTEN_EDITOR, Recht wie der Lohnexport: org.edit).
   Mit dem Schalter ändert der allgemeine Schreibweg die Regeln nicht mehr (zuschlagsregelnAusGespeichert); ohne ihn bleibt
   er, wie er war — nur den Verlauf nimmt er nie an.
   Rein: keine Ablage, keine Uhr (Zeitpunkt kommt herein).
   ========================================================================== */
import { ZUSCHLAGSARTEN } from "./zuschlagsbasis.mjs";

export const ZR_MAX = 40;
export const ZR_VERLAUF_MAX = 500;
export const ZR_QUELLE_MAX = 200;
const KENNUNG = /^[A-Za-z0-9_-]{1,40}$/;
const TAG = /^\d{4}-\d{2}-\d{2}$/;
const objekt = (x) => !!x && typeof x === "object" && !Array.isArray(x);
const hat = (o, k) => Object.prototype.hasOwnProperty.call(o, k);
const hatSteuerzeichen = (w) => typeof w === "string" && [...w].some((z) => z.charCodeAt(0) < 32 || z.charCodeAt(0) === 127);
const tagGueltig = (t) => {
  if (typeof t !== "string" || !TAG.test(t)) return false;
  const d = new Date(`${t}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === t;
};

/** Die Felder einer Regel, die zählen (andere werden nicht gespeichert). Leere Quelle oder gültig-ab entfallen. */
export function kern(z) {
  if (!objekt(z)) return null;
  const aus = { id: z.id, art: z.art, name: z.name, prozent: z.prozent, aktiv: z.aktiv };
  if (typeof z.quelle === "string" && z.quelle.trim()) aus.quelle = z.quelle.trim();
  if (typeof z.gueltigAb === "string" && z.gueltigAb) aus.gueltigAb = z.gueltigAb;
  return aus;
}

/** Grund, warum die Liste ungültig ist, sonst null. @param {unknown} liste */
export function zuschlagsregelnFehler(liste) {
  if (!Array.isArray(liste)) return "Zuschlagsregeln: eine Liste erwartet.";
  if (liste.length > ZR_MAX) return `Höchstens ${ZR_MAX} Zuschlagsregeln.`;
  const ids = new Set();
  for (const z of liste) {
    if (!objekt(z)) return "Jede Zuschlagsregel ist ein Objekt.";
    if (typeof z.id !== "string" || !KENNUNG.test(z.id)) return "Kennung der Regel ungültig (Buchstaben, Ziffern, - und _).";
    if (ids.has(z.id)) return `Kennung „${z.id}“ doppelt.`;
    ids.add(z.id);
    if (typeof z.name !== "string" || !z.name.trim() || z.name.length > 80 || hatSteuerzeichen(z.name)) return `Regel „${z.id}“: Bezeichnung fehlt, ist zu lang (höchstens 80 Zeichen) oder enthält Steuerzeichen.`;
    if (!ZUSCHLAGSARTEN.includes(z.art)) return `Regel „${z.id}“: Anlass muss ${ZUSCHLAGSARTEN.join(", ")} sein.`;
    if (typeof z.aktiv !== "boolean") return `Regel „${z.id}“: aktiv muss ja oder nein sein.`;
    if (z.prozent === null) {
      if (z.aktiv === true) return `Regel „${z.id}“: aktiv ohne festgelegten Prozentsatz (null) ist nicht zulässig.`;
    } else if (typeof z.prozent !== "number" || !Number.isFinite(z.prozent) || z.prozent < 0 || z.prozent > 1000) {
      return `Regel „${z.id}“: Prozent muss eine Zahl von 0 bis 1000 sein (oder bei inaktiver Regel null).`;
    }
    if (hat(z, "quelle") && z.quelle !== undefined && z.quelle !== null
      && (typeof z.quelle !== "string" || z.quelle.length > ZR_QUELLE_MAX || hatSteuerzeichen(z.quelle))) return `Regel „${z.id}“: Quelle höchstens ${ZR_QUELLE_MAX} Zeichen ohne Steuerzeichen.`;
    if (hat(z, "gueltigAb") && z.gueltigAb !== undefined && z.gueltigAb !== null && z.gueltigAb !== ""
      && !tagGueltig(z.gueltigAb)) return `Regel „${z.id}“: gültig ab ist kein Kalendertag (JJJJ-MM-TT).`;
  }
  return null;
}

/**
 * Zuschlagsregeln setzen (Server). Rückgabe { mandant, geaendert } oder { status, grund }.
 * @param {any} m @param {{zuschlaege?: any}} r @param {any} wer @param {Date} jetzt
 */
export function zuschlagsregelnSetzen(m, r, wer, jetzt) {
  const ein = r && r.zuschlaege;
  const fehler = zuschlagsregelnFehler(ein);
  if (fehler) return { status: 422, grund: fehler };
  if (!(jetzt instanceof Date) || !Number.isFinite(jetzt.getTime()))
    return { status: 400, grund: "Ungültiger Zeitpunkt." };
  const neuListe = ein.map(kern);
  const altListe = (Array.isArray(m && m.zuschlaege) ? m.zuschlaege : []).filter(objekt).map(kern);
  const altNach = new Map(altListe.map((z) => [z.id, z]));
  const neuNach = new Map(neuListe.map((z) => [z.id, z]));
  const von = { personId: wer && wer.personId !== undefined ? wer.personId : null, name: (wer && wer.name) || null, rolle: (wer && wer.rolle) || null };
  const am = jetzt.toISOString();
  const eintraege = [];
  for (const z of neuListe) {
    const a = altNach.get(z.id) || null;
    if (a && JSON.stringify(a) === JSON.stringify(z)) continue;
    if (!z.quelle) return { status: 422, grund: `Regel „${z.name}“: Bitte die Quelle angeben (woher Anlass und Prozentsatz stammen).` };
    eintraege.push({ am, von, id: z.id, alt: a, neu: z });
  }
  for (const a of altListe) if (!neuNach.has(a.id)) eintraege.push({ am, von, id: a.id, alt: a, neu: null });
  if (!eintraege.length) return { status: 409, grund: "Nichts geändert." };
  const verlauf = Array.isArray(m && m.zuschlaegeVerlauf) ? m.zuschlaegeVerlauf : [];
  if (verlauf.length + eintraege.length > ZR_VERLAUF_MAX)
    return { status: 409, grund: `Der Verlauf der Zuschlagsregeln ist voll (${ZR_VERLAUF_MAX} Änderungen). Bitte mit dem Betreiber klären.` };
  return { mandant: { ...m, zuschlaege: neuListe, zuschlaegeVerlauf: [...verlauf, ...eintraege] }, geaendert: eintraege.map((e) => e.id) };
}

/**
 * Allgemeiner Schreibweg (rechte.mjs, zusammenfuehren): der Verlauf immer aus dem gespeicherten Stand; mit dem Serverweg
 * (Schalter an) auch die Regeln selbst. Fehlt ein Feld im gespeicherten Stand, fehlt es danach auch.
 * @param {any} altM gespeicherter Betrieb @param {any} neuM übermittelter Betrieb @param {{serverweg: boolean}} o
 */
export function zuschlagsregelnAusGespeichert(altM, neuM, { serverweg }) {
  if (!objekt(neuM)) return neuM;
  const aus = { ...neuM };
  const felder = serverweg ? ["zuschlaege", "zuschlaegeVerlauf"] : ["zuschlaegeVerlauf"];
  for (const f of felder) {
    if (objekt(altM) && hat(altM, f)) aus[f] = altM[f]; else delete aus[f];
  }
  return aus;
}

/** Ein Betrieb aus fremdem Inhalt (Import, neuer Betrieb): ohne Verlauf — den schreibt nur der Server. */
export function ohneZuschlagsverlauf(m) {
  if (!objekt(m) || !hat(m, "zuschlaegeVerlauf")) return m;
  const { zuschlaegeVerlauf: _v, ...ohne } = m; // eslint-disable-line no-unused-vars
  return ohne;
}
