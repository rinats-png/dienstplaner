/* ==========================================================================
   BESCHÄFTIGUNGSZEITRÄUME (Wiedereintritt, Betreiberentscheidung 13.12. Nr. 7B)

   Dieselbe Personenkennung bleibt. `eintritt` ist der erste Eintritt, `austritt` das Ende des letzten Zeitraums. Dazwischen
   stehen die Unterbrechungen: p.unterbrechungen = [{ von, ab }] — `von` ist der erste Tag ohne Beschäftigung, `ab` der erste
   Tag der neuen Beschäftigung. Das Feld führt nur der Server (POST /api/wiedereintritt). Rein, läuft auch im Browser.
   ========================================================================== */

import { istTiefGefroren } from "./nachgeben.mjs";

const TAG = /^\d{4}-\d{2}-\d{2}$/;
const plus = (d, n) => new Date(Date.parse(`${d}T00:00:00Z`) + n * 86400000).toISOString().slice(0, 10);
const PERSONEN_OHNE_UNTERBRECHUNG = new WeakMap();
function personenOhneUnterbrechung(liste) {
  if (!Array.isArray(liste) || !istTiefGefroren(liste)) return false;
  const cached = PERSONEN_OHNE_UNTERBRECHUNG.get(liste);
  if (cached !== undefined) return cached;
  let sauber = true;
  const ids = new Set();
  for (let i = 0; i < liste.length; i++) {
    const p = liste[i];
    if (!p || typeof p !== "object" || Array.isArray(p)) { sauber = false; break; }
    const key = String(p.id);
    if (ids.has(key)) { sauber = false; break; }
    ids.add(key);
    if (p.unterbrechungen !== undefined || p.urlaubFrueher !== undefined) { sauber = false; break; }
  }
  PERSONEN_OHNE_UNTERBRECHUNG.set(liste, sauber);
  return sauber;
}

/** Die Unterbrechungen der Person, aufsteigend (leer ohne Wiedereintritt). @param {any} p @returns {{von: string, ab: string}[]} */
export const luecken = (p) => (p && Array.isArray(p.unterbrechungen) ? p.unterbrechungen.filter((u) => u && TAG.test(u.von) && TAG.test(u.ab)) : []);

/** Liegt der Tag zwischen zwei Beschäftigungen? */
export const inLuecke = (p, d) => luecken(p).some((u) => u.von <= d && d < u.ab);

/** Liegt der ganze Zeitraum von–bis in einer Unterbrechung? */
export const lueckeUeber = (p, von, bis) => luecken(p).some((u) => u.von <= von && bis < u.ab);

/** Erster Tag des letzten (laufenden) Beschäftigungszeitraums. */
export const aktuellerBeginn = (p) => { const l = luecken(p); return l.length ? l[l.length - 1].ab : p && p.eintritt; };

/** Steht nach dem Tag `d` ein (erster oder erneuter) Eintritt bevor, ohne dass am Tag `d` Beschäftigung besteht? Sonst null. */
export function kuenftigerBeginn(p, d) {
  if (p && typeof p.eintritt === "string" && p.eintritt > d) return p.eintritt;
  const u = luecken(p).find((x) => x.von <= d && d < x.ab);
  return u ? u.ab : null;
}

/** Alle Beschäftigungszeiträume, aufsteigend; `bis` null: unbefristet laufend. @returns {{von: (string|null), bis: (string|null)}[]} */
export function zeitraeume(p) {
  const out = [];
  let von = (p && p.eintritt) || null;
  for (const u of luecken(p)) { out.push({ von, bis: plus(u.von, -1) }); von = u.ab; }
  out.push({ von, bis: (p && p.austritt) || null });
  return out;
}

/** Der letzte Zeitraum, der das Jahr berührt (für die Anspruchsrechnung); `weitere`: es gibt im Jahr noch einen früheren. */
export function zeitraumImJahr(p, jahr) {
  if (!luecken(p).length) return { eintritt: p.eintritt, austritt: p.austritt || null, weitere: false };
  const treffer = zeitraeume(p).filter((z) => (!z.von || z.von <= `${jahr}-12-31`) && (!z.bis || z.bis >= `${jahr}-01-01`));
  const z = treffer[treffer.length - 1];
  if (!z) return { eintritt: p.eintritt, austritt: plus(`${jahr}-01-01`, -1), weitere: false };
  return { eintritt: z.von, austritt: z.bis, weitere: treffer.length > 1 };
}

/** Beginnt im Zeitraum [ab, bis] (desselben Jahres) eine neue Beschäftigung? Dann ihr erster Tag — dort startet das Konto neu. */
export function neustartIm(p, ab, bis) {
  const l = luecken(p);
  for (let i = l.length - 1; i >= 0; i--) if (l[i].ab >= ab && l[i].ab <= bis) return l[i].ab;
  return null;
}

/**
 * Die Unterbrechungen kommen beim Speichern immer aus dem gespeicherten Stand; bei einer Person mit Wiedereintritt auch der
 * erste Eintritt (er begrenzt den früheren Zeitraum). Mitgeschickt, verändert oder weggelassen: wirkungslos.
 * @param {any} altM gespeicherter Betrieb @param {any} neuM übermittelter Betrieb
 */
export function beschaeftigungAusGespeichert(altM, neuM) {
  if (!neuM || !Array.isArray(neuM.personen)) return neuM;
  if (altM && altM.personen === neuM.personen && personenOhneUnterbrechung(altM.personen)) return neuM;
  const alt = new Map((altM && Array.isArray(altM.personen) ? altM.personen : []).filter(Boolean).map((p) => [String(p.id), p]));
  let geaendert = false;
  const personen = neuM.personen.map((p) => {
    if (!p || typeof p !== "object") return p;
    const a = alt.get(String(p.id));
    const soll = a && a.unterbrechungen !== undefined ? a.unterbrechungen : undefined;
    if (soll === undefined && p.unterbrechungen === undefined && p.urlaubFrueher === undefined) return p;
    geaendert = true;
    const { unterbrechungen: _weg, urlaubFrueher: _alt, ...rest } = p; // eslint-disable-line no-unused-vars
    const frueher = a && a.urlaubFrueher !== undefined ? { urlaubFrueher: a.urlaubFrueher } : {};
    return soll === undefined ? { ...rest, ...frueher } : { ...rest, ...frueher, eintritt: a.eintritt, unterbrechungen: soll };
  });
  return geaendert ? { ...neuM, personen } : neuM;
}

/* Was zum neuen Zeitraum gehört: eine ältere Sicherung dreht ihn nicht zurück. */
const ZEITRAUM_FELDER = ["eintritt", "austritt", "unterbrechungen", "urlaubFrueher", "status", "rolle", "rolleSeit", "rolleVerlauf", "zugehoerigkeit"];

/** Wiederherstellen: Kennt die Sicherung einen Wiedereintritt nicht, bleiben diese Felder der Person wie heute.
    @param {any} altM heutiger Betrieb @param {any} neuM Betrieb aus der Sicherung */
export function beschaeftigungBeiWiederherstellung(altM, neuM) {
  if (!neuM || !Array.isArray(neuM.personen)) return neuM;
  const heute = new Map((altM && Array.isArray(altM.personen) ? altM.personen : []).filter(Boolean).map((p) => [String(p.id), p]));
  let geaendert = false;
  const personen = neuM.personen.map((p) => {
    const a = p && heute.get(String(p.id));
    if (!a || p.anonym === true || luecken(a).length <= luecken(p).length) return p;
    geaendert = true;
    const aus = { ...p };
    for (const f of ZEITRAUM_FELDER) if (a[f] === undefined) delete aus[f]; else aus[f] = a[f];
    return aus;
  });
  return geaendert ? { ...neuM, personen } : neuM;
}

/** Spätester zulässiger neuer Eintritt: ein Jahr im Voraus. */
export const spaetesterWiedereintritt = (heute) => plus(heute, 366);

/**
 * Darf diese Person ab `ab` wieder eintreten? Grund der Absage { code, grund } oder null.
 * @param {any} m @param {any} p @param {{ab: any, einheitId: any}} angaben @param {string} heute
 * @param {string[]} [abgeschlossen] Monate „JJJJ-MM“ mit Abschlussgeschichte
 */
export function wiedereintrittFehler(m, p, { ab, einheitId }, heute, abgeschlossen = []) {
  const nein = (code, grund) => ({ code, grund });
  if (!p) return nein("PERSON", "Diese Person gibt es nicht.");
  if (p.anonym === true) return nein("ANONYM", "Eine anonymisierte Person kann nicht wieder eintreten. Bitte neu anlegen.");
  if (!TAG.test(String(p.eintritt)) || !TAG.test(String(p.austritt))) return nein("ZEITRAUM", "Ein Wiedereintritt braucht ein gültiges Eintritts- und Austrittsdatum.");
  if (!(p.austritt < heute)) return nein("NICHT_AUSGETRETEN", "Die Person ist noch nicht ausgetreten. Ein falscher Austritt wird zurückgenommen, nicht neu begonnen.");
  if (typeof ab !== "string" || !TAG.test(ab) || plus(ab, 0) !== ab) return nein("DATUM", "Das Datum des Wiedereintritts ist kein gültiger Tag (JJJJ-MM-TT).");
  if (!(ab > p.austritt)) return nein("DATUM", "Der Wiedereintritt muss nach dem Austritt liegen.");
  if (ab > spaetesterWiedereintritt(heute)) return nein("DATUM", "Der Wiedereintritt liegt mehr als ein Jahr in der Zukunft.");
  if (abgeschlossen.some((x) => x >= ab.slice(0, 7)))
    return nein("MONAT_ABGESCHLOSSEN", "Ab diesem Monat gibt es schon einen Monatsabschluss. Abgeschlossene Monate bleiben unverändert.");
  if (!(Array.isArray(m.einheiten) && m.einheiten.some((e) => e && e.id === einheitId))) return nein("EINHEIT", "Bitte eine vorhandene Einheit wählen.");
  return null;
}

/**
 * Die Person mit neuem Zeitraum. Rolle und Berechtigungen der früheren Beschäftigung leben nicht auf (Beschäftigte);
 * alte Überträge bleiben am Datensatz (Historie) und werden von der Konten- und Urlaubsrechnung nicht übernommen.
 * @param {any} p geprüfte Person @param {{ab: string, einheitId: string}} angaben
 */
export function wiedereintrittPerson(p, { ab, einheitId }) {
  const zugehoerigkeit = [...(Array.isArray(p.zugehoerigkeit) ? p.zugehoerigkeit : []).filter((z) => z && !(z.ab >= ab)), { ab, einheitId }];
  /* Stand der Urlaubsangaben beim Wiedereintritt: Unverändert gelten sie ab dem neuen Zeitraum nicht (Prüfpunkt am Konto). */
  const urlaubFrueher = { ab, anspruchJahr: { ...(p.urlaubsanspruchJahr || {}) }, uebertrag: p.urlaubsuebertrag || 0 };
  const verlauf = Array.isArray(p.rolleVerlauf) ? p.rolleVerlauf : [{ ab: p.rolleSeit || p.eintritt, rolle: p.rolle }];
  return {
    ...p,
    austritt: null,
    status: "aktiv",
    urlaubFrueher,
    unterbrechungen: [...luecken(p), { von: plus(p.austritt, 1), ab }],
    zugehoerigkeit,
    rolle: "mitarbeiter",
    rolleSeit: ab,
    rolleVerlauf: [...verlauf, { ab, rolle: "mitarbeiter" }],
  };
}

/**
 * Urlaubsangaben aus der früheren Beschäftigung im Jahr `jahr`: `anspruch` / `uebertrag` sind die Werte, die dort nicht
 * gelten (null: keiner). Wird ein Wert nach dem Wiedereintritt geändert, gilt er wie jeder andere.
 */
export function urlaubAusFruehererZeit(p, jahr) {
  const f = p && p.urlaubFrueher;
  if (!f || !TAG.test(f.ab) || Number(f.ab.slice(0, 4)) > jahr) return { anspruch: null, uebertrag: null };
  const alt = f.anspruchJahr ? f.anspruchJahr[String(jahr)] : undefined;
  const jetzt = p.urlaubsanspruchJahr ? p.urlaubsanspruchJahr[String(jahr)] : undefined;
  return { anspruch: typeof alt === "number" && alt === jetzt ? alt : null,
    uebertrag: f.uebertrag && f.uebertrag === p.urlaubsuebertrag ? f.uebertrag : null };
}
