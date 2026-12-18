/* ==========================================================================
   PLAN VERÖFFENTLICHEN — Serverweg (WP-23 Option C, P18-3 Prüfmodus, P18-4 Schreiben)

   docs/acc45/P18-SCHNITT.md (P18-3, P18-4), Entscheidungsvorlage 2.4 und 2.5.
   POST /api/plan-veroeffentlichen { ym, basisVersion, entwurf, bestaetigt? }
   - ohne `bestaetigt: true`: prüft auf frisch gelesenem Stand, antwortet nur mit Zahlen, schreibt nie;
   - mit `bestaetigt: true`: unter der Raumsperre frisch lesen, dieselbe Prüfung, kein Konflikt (2.5),
     dann das Abbild (Blob, mandantengebunden, inhaltsadressiert) und EIN bestandSchreiben mit
     erwartetem Stand: künftige Entwurfszellen nach `abweichungen`, Entwurf des Monats leer (verfallene
     Zellen werden nie wirksam), Version + Verlauf, freigaben[ym] gespiegelt (durch: null).
     Wiederholung nach Erfolg: 409 bereits-veroeffentlicht.
   Mitteilungen (P18-5, plan-mitteilungen.mjs): im selben Schreiben an die Betroffenen; die Aktion nennt dem Aufrufer
     die neuen Kennungen (`zustellen`, nie in der Antwort), daten.mjs stellt sie nach dem Schreiben zu.
   Die frische Sitzung für das Schreiben verlangt daten.mjs (Review W6b I-6).
   Fachprüfung (Review W6b H-1): Prüfmodus und Schreiben laufen durch dieselbe serverseitige Fachprüfung wie
   PUT /api/bestand (fachpruefungUebermittlungAsync: ArbZG-Ruhezeit, Schutz- und Einsatzregeln, Qualifikation,
   Mindestbesetzung) — auf dem frisch gelesenen Stand, also auch mit allem, was sich seit dem Entwurf geändert hat
   (Abwesenheit, Schutzstatus, Regelwerte). Sperrend: 409 befund-sperrt, nichts geschrieben. Warnend: nur mit
   Bestätigungen im Rumpf (`bestaetigungen`, derselbe Weg wie im PUT: rechte.mjs bestaetigungenZusammen, Wer und
   Zeit vom Server) im selben Schreiben, sonst 409 bestaetigung-noetig. Der Prüfmodus meldet `befunde`
   { sperrend (0/1: mindestens einer), warnend (Zahl der Einteilungen) }. Das Abbild entsteht erst nach allen
   Prüfungen; scheitert das Schreiben, wird ein neu angelegtes Abbild wieder entfernt.

   Dunkel: Ohne ENTWURFSMODELL_AN === true antwortet die Aktion entwurfsmodell-aus,
   ohne zu lesen; daten.mjs leitet den Pfad dann gar nicht hierher (unbekannter Pfad).
   Der zweite Parameter (Schalter) ist nur für Prüfungen.

   Rechte: plan.publish mit vollem Schreibumfang (darfPlanFreigeben, also nie die
   Altrolle „kunde“ ohne Personenzuordnung, RB-3; ein Kundenkonto mit Zuordnung kommt über wirksameRolle in daten.mjs
   schon als Leitung an) UND eine aktive Person der Sitzung im Betrieb (Review W6b I-1, I-7: nicht anonymisiert,
   kein Austritt vor heute); nie Demo, nie Sicherungsschlüssel, nie Intelligence.
   Antwort und Spur ohne Person, Tag oder Dienst.
   ========================================================================== */
import { ENTWURFSMODELL_AN, verlaufBegrenzen, dienstzeitenFuerVersion, betriebMarkiert, aufgeloesterMonat, planInhaltHash, entwurfUeberlagert,
  entwurfZellenHash, planDifferenz, pruefeEntwurfsmodell } from "./entwurfsmodell.mjs";
import { darfPlanFreigeben, eigenerMandant, bestaetigungenZusammen, sammelAnzahlSetzen } from "./rechte.mjs";
import { fachpruefungUebermittlungAsync } from "./schutzdurchsetzung.mjs";
import { bestaetigungMitteilungen, schutzKonfliktMitteilungen, BESTAETIGUNGEN_JE_SPEICHERN } from "./bestaetigungen.mjs";
import { monatAbgeschlossen } from "./monatsabschluss.mjs";
import { bestandLesenStreng, bestandSchreiben, unterRaumsperre } from "./bestand.mjs";
import { pruefeGestalt } from "./gestalt.mjs";
import { betriebstag } from "./betriebszeit.mjs";
import { veroeffentlichungsMitteilungen, mitteilungenAnhaengen } from "./plan-mitteilungen.mjs";
import { angeboteVerfallen } from "./einsatzangebot.mjs";
import { personDerSitzung } from "./platzhalter.mjs";
import { ruhezeitVermerk } from "./ruhezeit-freigabe.mjs";
import { zuordnungenBereinigen } from "./einsatz-waisen.mjs";

/** Codes und ihr Status. */
export const VEROEFFENTLICHEN_STATUS = Object.freeze({
  "keine-berechtigung": 403, "benutzerkennung-fehlt": 409, "anfrage-ungueltig": 400, "entwurfsmodell-aus": 409,
  "betrieb-unbekannt": 404, "monat-abgeschlossen": 409, "vergangen": 409, "veroeffentlichung-geaendert": 409,
  "entwurf-geaendert": 409, "entwurf-unstimmig": 409, "entwurf-konflikt": 409, "bereits-veroeffentlicht": 409,
  "konflikt": 409, "bestand-grenze": 422, "schreiben-fehlgeschlagen": 503, "schreiben-unklar": 500,
  "befund-sperrt": 409, "bestaetigung-noetig": 409, "bestaetigung-ungueltig": 422, "pruefung-zu-lang": 503,
});

const istObjekt = (x) => !!x && typeof x === "object" && !Array.isArray(x);
const MITWIRKUNG_HERKUNFT = Object.freeze(["centric-vorschlag", "centric-verbessern"]);
const MONAT = /^(\d{4})-(0[1-9]|1[0-2])$/;
const TAG = /^\d{4}-\d{2}-\d{2}$/;
const HASH = /^sha256:[0-9a-f]{64}$/;
const RUMPF_FELDER = ["ym", "basisVersion", "entwurf", "bestaetigt", "bestaetigungen"];
const nein = (code, mehr = {}) => ({ status: VEROEFFENTLICHEN_STATUS[code], daten: { ok: false, code, ...mehr } });
const letzterTag = (ym) => { const [y, mo] = ym.split("-").map(Number); return `${ym}-${String(new Date(Date.UTC(y, mo, 0)).getUTCDate()).padStart(2, "0")}`; };
const tagDes = (k) => String(k).split("|")[1] || "";

/**
 * Schlüssel des Abbilds einer Version: Raum und Mandant aus der Sitzung bzw. dem gespeicherten Betrieb, nie aus der Anfrage.
 * @param {string} raum @param {string} mandantId @param {string} ym @param {string} inhalt "sha256:…"
 */
export const abbildSchluessel = (raum, mandantId, ym, inhalt) =>
  `veroeffentlicht:${raum}:${mandantId}:${ym}:${String(inhalt).slice("sha256:".length)}`;

/** Darf die Sitzung überhaupt veröffentlichen (ohne Betrieb)? */
function sitzungDarf(sitzung) {
  return istObjekt(sitzung) && sitzung.nurSicherung !== true && sitzung.demo !== true && sitzung.intelligence !== true
    && darfPlanFreigeben(sitzung.rolle);
}

/** Aktive Person des Betriebs (I-1, I-7): vorhanden, nicht anonymisiert, kein Austritt vor heute. */
function aktivePerson(m, id, heute) {
  if (typeof id !== "string") return false;
  const p = (Array.isArray(m.personen) ? m.personen : []).find((x) => istObjekt(x) && x.id === id);
  if (!p || p.anonym === true) return false;
  return !(typeof p.austritt === "string" && p.austritt.slice(0, 10) < heute);
}

/** Rumpf in Form? */
function rumpfOk(r) {
  if (!istObjekt(r) || !Object.keys(r).every((k) => RUMPF_FELDER.includes(k))) return false;
  if (typeof r.ym !== "string" || !MONAT.test(r.ym)) return false;
  if (!Number.isInteger(r.basisVersion) || r.basisVersion < 0) return false;
  if (!(r.entwurf === null || (typeof r.entwurf === "string" && HASH.test(r.entwurf)))) return false;
  if (r.bestaetigungen !== undefined && !(Array.isArray(r.bestaetigungen) && r.bestaetigungen.length <= BESTAETIGUNGEN_JE_SPEICHERN)) return false;
  return r.bestaetigt === undefined || typeof r.bestaetigt === "boolean";
}

/**
 * Gemeinsame Prüfung und Rechnung. { absage } oder { ym, version, v, vorher, nachher, abweichungen, diff, konflikte, stammdatenGeaendert }.
 * Nur auf dem vollen gespeicherten Stand, nie auf einer Sicht (Review W6b I-3).
 */
function berechnen(m, r, { sitzung, heute }, an) {
  if (an !== true) return { absage: nein("entwurfsmodell-aus") };
  if (!sitzungDarf(sitzung)) return { absage: nein("keine-berechtigung") };
  if (!istObjekt(m)) return { absage: nein("betrieb-unbekannt") };
  if (typeof heute !== "string" || !TAG.test(heute)) return { absage: nein("vergangen") };
  if (!aktivePerson(m, personDerSitzung(sitzung), heute)) return { absage: nein("benutzerkennung-fehlt") };   // B-3: Platzhalter = keine Person
  if (!rumpfOk(r)) return { absage: nein("anfrage-ungueltig") };
  if (!betriebMarkiert(m)) return { absage: nein("entwurfsmodell-aus") };
  const ym = r.ym;
  if (monatAbgeschlossen(m, ym)) return { absage: nein("monat-abgeschlossen") };
  if (letzterTag(ym) <= heute) return { absage: nein("vergangen") };

  const v = istObjekt(m.veroeffentlichung) && istObjekt(m.veroeffentlichung[ym]) ? m.veroeffentlichung[ym] : null;
  const version = v && Number.isInteger(v.version) ? v.version : 0;
  if (r.basisVersion !== version) {
    /* Wiederholung nach Erfolg (2.4 Schritt 6): die jüngste Version ist genau die nächste nach der Basis, eine Veröffentlichung
       dieser Person, und der Monat hat seitdem keinen Entwurf (die Veröffentlichung hat ihn geleert); die Anfrage trug einen. */
    const folge = v && Array.isArray(v.verlauf) ? v.verlauf.find((z) => istObjekt(z) && z.version === r.basisVersion + 1) : null;
    const ohneEntwurf = !(istObjekt(m.entwuerfe) && istObjekt(m.entwuerfe[ym]));
    if (r.basisVersion + 1 === version && folge && folge.art === "veroeffentlichung" && folge.von === sitzung.person
      && ohneEntwurf && typeof r.entwurf === "string")
      return { absage: nein("bereits-veroeffentlicht", { version }) };
    return { absage: nein("veroeffentlichung-geaendert") };
  }
  const e = istObjekt(m.entwuerfe) && istObjekt(m.entwuerfe[ym]) ? m.entwuerfe[ym] : null;
  const gespeichert = e && typeof e.entwurf === "string" ? e.entwurf : null;
  if (r.entwurf !== gespeichert) return { absage: nein("entwurf-geaendert") };
  /* Der gespeicherte Hash muss zu den gespeicherten Zellen passen, und die Strukturen müssen in Form sein — sonst würde
     etwas anderes veröffentlicht als geprüft. Ohne Entwurf darf es keine Zelle des Monats geben. */
  if (entwurfZellenHash(m, ym) !== (gespeichert ?? entwurfZellenHash({}, ym))) return { absage: nein("entwurf-unstimmig") };
  if (pruefeEntwurfsmodell(m)) return { absage: nein("entwurf-unstimmig") };

  /* Nur künftige Zellen des Monats werden wirksam; Tage bis heute sind verfallen (2.3). */
  const zellen = istObjekt(m.entwurfAbweichungen) ? m.entwurfAbweichungen : {};
  const kuenftig = Object.fromEntries(Object.entries(zellen).filter(([k]) => tagDes(k).startsWith(`${ym}-`) && tagDes(k) > heute));
  const ueberlagert = entwurfUeberlagert({ ...m, entwurfAbweichungen: kuenftig }, ym);
  const heuteAufgeloest = aufgeloesterMonat(m, ym);
  const vorher = version > 0 ? heuteAufgeloest : {};
  const nachher = aufgeloesterMonat(ueberlagert, ym);
  const diff = planDifferenz(vorher, nachher, { nachTag: heute });
  /* Konfliktmodell 2.5: fremd (veröffentlicht) ≠ basis und mein (Entwurf, aufgelöst) ≠ fremd. */
  const wert = (o, k) => (typeof o[k] === "string" ? o[k] : null);
  let konflikte = 0;
  for (const [k, z] of Object.entries(kuenftig)) {
    if (!istObjekt(z)) continue;
    const fremd = wert(vorher, k), basis = typeof z.basis === "string" ? z.basis : null;
    if (fremd !== basis && wert(nachher, k) !== fremd) konflikte++;
  }
  const stammdatenGeaendert = version > 0 && typeof v.inhalt === "string" && v.inhalt !== planInhaltHash(heuteAufgeloest);
  /* P18-5 c: tatsächliche Mitwirkung — wirksame Zellen mit Herkunft aus einem übernommenen Vorschlag. */
  const mitwirkend = Object.entries(kuenftig).filter(([, z]) => istObjekt(z) && MITWIRKUNG_HERKUNFT.includes(z.herkunft));
  const mitwirkung = { zahl: mitwirkend.length, personen: new Set(mitwirkend.map(([k]) => k.slice(0, k.lastIndexOf("|")))) };
  return { ym, version, v, nachher, abweichungen: ueberlagert.abweichungen, einsatzbereiche: ueberlagert.einsatzbereiche, diff, konflikte, stammdatenGeaendert, mitwirkung };
}

/**
 * Prüfung auf einem gelesenen Betrieb (rein, verändert nichts, schreibt nie — auch nicht mit `bestaetigt`).
 * @param {any} m Betrieb @param {any} r Rumpf @param {{ sitzung: any, heute: string }} o
 * @param {any} [an] Schalter — nur für Prüfungen
 * @returns {{ status: number, daten: any }}
 */
export function veroeffentlichungPruefen(m, r, { sitzung, heute }, an = ENTWURFSMODELL_AN) {
  const b = berechnen(m, r, { sitzung, heute }, an);
  if (b.absage) return b.absage;
  return { status: 200, daten: { ok: true, ym: b.ym, version: b.version, aenderungen: b.diff.length,
    betroffene: new Set(b.diff.map((d) => d.person)).size, konflikte: b.konflikte, stammdatenGeaendert: b.stammdatenGeaendert } };
}

/** Der Betrieb nach der Veröffentlichung (rein), mit den Mitteilungen (P18-5); `neue` sind deren Kennungen. */
function veroeffentlichterBetrieb(m, b, { am, sitzung, basisStand, heute }) {
  const ym = b.ym, neu = b.version + 1;
  const inhalt = planInhaltHash(b.nachher);
  /* P18-5 b (ENTSCHEIDUNG-ABSCHLUSS-2026-12-03 §4): Die erste echte Veröffentlichung — im Monat gab es noch keine
     Version der Art „veroeffentlichung“ oder „sofortaenderung“, etwa nur die technische Migration oder eine
     Wiederherstellung — benachrichtigt alle im Monat künftig Eingeplanten, nicht nur die Geänderten. Ändert sie nichts
     (unveränderter Plan), geht keine Mitteilung hinaus. Danach nur die Geänderten; die Kennung je Monat, Version und
     Person verhindert Mehrfachversand. */
  const frueher = [...(b.v && Array.isArray(b.v.verlauf) ? b.v.verlauf : []), ...(b.v ? [b.v] : [])];
  const erste = !frueher.some((x) => istObjekt(x) && (x.art === "veroeffentlichung" || x.art === "sofortaenderung"));
  const diffM = erste && b.version > 0 ? (b.diff.length ? planDifferenz({}, b.nachher, { nachTag: heute }) : []) : b.diff;
  const mitteilungen = veroeffentlichungsMitteilungen(m, { ym, version: neu, diff: diffM, nachher: b.nachher, heute, am,
    von: sitzung.person, erste, mitwirkung: b.mitwirkung.personen });
  const betroffene = mitteilungen.length;
  const alt = b.v && Array.isArray(b.v.verlauf) ? b.v.verlauf : [];
  const verlauf = verlaufBegrenzen([...alt, { version: neu, art: "veroeffentlichung", am, von: sitzung.person, inhalt, geaendert: b.diff.length, empfaenger: betroffene,
    mitwirkung: b.mitwirkung.zahl }]);
  const zellen = istObjekt(m.entwurfAbweichungen) ? m.entwurfAbweichungen : {};
  const entwuerfe = { ...(istObjekt(m.entwuerfe) ? m.entwuerfe : {}) };
  delete entwuerfe[ym];
  let mandant = {
    ...mitteilungenAnhaengen(m, mitteilungen),
    abweichungen: b.abweichungen,
    /* Tageszuordnungen der Entwurfszellen (`einheit`, planer-entwurfsziel.mjs) werden mit dem Plan wirksam. */
    ...(b.einsatzbereiche !== m.einsatzbereiche ? { einsatzbereiche: b.einsatzbereiche } : {}),
    entwurfAbweichungen: Object.fromEntries(Object.entries(zellen).filter(([k]) => !tagDes(k).startsWith(`${ym}-`))),
    entwuerfe,
    veroeffentlichung: { ...(istObjekt(m.veroeffentlichung) ? m.veroeffentlichung : {}),
      [ym]: { version: neu, inhalt, am, von: sitzung.person, rolle: sitzung.rolle, art: "veroeffentlichung",
        ...(Number.isInteger(basisStand) && basisStand >= 0 ? { basisStand } : {}), dienstzeiten: dienstzeitenFuerVersion(m, b.v), verlauf } },
    freigaben: { ...(istObjekt(m.freigaben) ? m.freigaben : {}), [ym]: { stand: neu, zeit: am, durch: null } },
  };
  /* Entfällt durch die Veröffentlichung der Dienst einer Person, entfällt ihre Tageszuordnung (einsatzbereiche) mit (einsatz-waisen.mjs). */
  mandant = zuordnungenBereinigen(m, mandant).mandant;
  /* Betreiberentscheidung 12.12.2026 (Abschnitt 3): bekannte Ruhezeitunterschreitungen am veröffentlichten Stand,
     vom Server gezählt (ruhezeit-freigabe.mjs) — nicht still als regelkonform. */
  mandant.freigaben[ym].ruhezeit = ruhezeitVermerk({ ...m, ...mandant }, ym, new Date(am));
  /* L-24: offene Einsatzangebote zu geänderten Zellen verfallen mit der Veröffentlichung. */
  return { mandant: angeboteVerfallen(m, mandant), neue: mitteilungen.map((n) => n.id) };
}

/** Den eigenen Betrieb aus dem Rohstand; trägt die Sitzung eine Mandantenkennung, muss sie passen. */
export function eigenerBetrieb(mit, sitzung) {
  const roh = mit && mit.bestand ? eigenerMandant(mit.bestand, sitzung) : null;
  return istObjekt(roh) && (sitzung.mandantId === undefined || sitzung.mandantId === null || String(roh.id) === String(sitzung.mandantId)) ? roh : null;
}

/**
 * Fachprüfung des veröffentlichten Betriebs gegen den gespeicherten (wie PUT /api/bestand), mit den Bestätigungen des Rumpfs.
 * { absage } oder { mandant } (Bestätigungen angehängt, Sammelanzahl und Konfliktmitteilungen gesetzt) oder für den
 * Prüfmodus { befunde }. `imBereich` (Review W10 M-2): Schreibumfang der Schichtverantwortung wie im PUT (rechte.mjs
 * schichtBereich) — Einzelbestätigungen nur im eigenen Bereich, keine Sammelbestätigung, neue Befunde außerhalb sperren.
 * Veröffentlichen übergibt keinen (nur plan.publish), der Sofortweg für die Schichtverantwortung schon.
 */
export async function fachlich(m, neuM, rumpf, sitzung, heute, { pruefmodus, imBereich = null }) {
  let kandidat = neuM;
  if (rumpf.bestaetigungen !== undefined) {
    const best = bestaetigungenZusammen(m, rumpf.bestaetigungen, sitzung, imBereich);
    if (best.grund) return { absage: nein("bestaetigung-ungueltig", { text: best.grund }) };
    kandidat = bestaetigungMitteilungen(m, { ...kandidat, bestaetigungen: best.liste }, sitzung.person);
  }
  const fach = await fachpruefungUebermittlungAsync(m, kandidat, heute, { imBereich: imBereich || undefined });
  if (fach && fach.zeitbudget) return { absage: nein("pruefung-zu-lang") };
  if (pruefmodus) return { befunde: { sperrend: fach && fach.sperre ? 1 : 0, warnend: fach && fach.warnungen ? fach.warnungen.length : 0 } };
  if (fach && fach.sperre) return { absage: nein("befund-sperrt", { text: fach.sperre }) };
  if (fach && fach.warnungen) return { absage: nein("bestaetigung-noetig", { fachbefunde: fach.warnungen, sammelVorschlag: fach.sammelVorschlag || [] }) };
  kandidat = sammelAnzahlSetzen(kandidat, fach && fach.sammel, m);
  if (fach && fach.konflikte) kandidat = schutzKonfliktMitteilungen(m, kandidat, fach.konflikte, sitzung.person);
  return { mandant: kandidat };
}

/**
 * Die Aktion hinter POST /api/plan-veroeffentlichen.
 * @param {{ store: any, sitzung: any, rumpf: any, jetzt: Date }} a
 * @param {any} [an] Schalter — nur für Prüfungen
 * @returns {Promise<{ status: number, daten: any, ausgang: string, spur: string, zustellen?: string[] }>}
 */
export async function veroeffentlichenAktion({ store, sitzung, rumpf, jetzt }, an = ENTWURFSMODELL_AN) {
  const rolle = istObjekt(sitzung) && typeof sitzung.rolle === "string" ? sitzung.rolle : "?";
  const ab = (e) => ({ ...e, ausgang: "abgewiesen", spur: `Plan veröffentlichen · Rolle ${rolle} · ${e.daten.code}` });
  if (an !== true) return ab(nein("entwurfsmodell-aus"));
  if (!sitzungDarf(sitzung)) return ab(nein("keine-berechtigung"));
  const heute = betriebstag(jetzt);
  const am = jetzt.toISOString();
  if (!istObjekt(rumpf) || rumpf.bestaetigt !== true) {
    const mit = await bestandLesenStreng(store, sitzung.bestand);
    const m = eigenerBetrieb(mit, sitzung);
    const e = veroeffentlichungPruefen(m, rumpf, { sitzung, heute }, an);
    if (e.status !== 200) return ab(e);
    const b = berechnen(m, rumpf, { sitzung, heute }, an);
    const vb0 = veroeffentlichterBetrieb(m, b, { am, sitzung, basisStand: null, heute }).mandant;
    const f = await fachlich(m, vb0, rumpf, sitzung, heute, { pruefmodus: true });
    if (f.absage) return ab(f.absage);
    /* Bekannte Ruhezeitunterschreitungen (12.12.2026, Abschnitt 3): der Prüfmodus nennt die Zahl vor dem Veröffentlichen. */
    const rz = vb0.freigaben[b.ym].ruhezeit;
    const d = { ...e.daten, befunde: f.befunde, ruhezeit: { unterschreitungen: rz.unterschreitungen, ausnahmenAbs2: rz.ausnahmenAbs2,
      abs2: rz.abs2 } };                                                     // Zustände der Ausgleiche (12.12.2026 ab 19:00, Abschnitt 2)
    return { status: 200, daten: d, ausgang: "erfolg",
      spur: `Plan veröffentlichen geprüft · Monat ${d.ym} · Rolle ${rolle} · Änderungen ${d.aenderungen} · Konflikte ${d.konflikte} · Befunde sperrend ${d.befunde.sperrend} warnend ${d.befunde.warnend}` };
  }
  const raum = String(sitzung.bestand);
  return await unterRaumsperre(String(sitzung.bestand), async () => {
    const mit = await bestandLesenStreng(store, sitzung.bestand);
    const m = eigenerBetrieb(mit, sitzung);
    const b = berechnen(m, rumpf, { sitzung, heute }, an);
    if (b.absage) return ab(b.absage);
    if (b.konflikte > 0) return ab(nein("entwurf-konflikt", { konflikte: b.konflikte }));
    const basisStand = /^\d+$/.test(String(mit.stand)) ? Number(mit.stand) : null;
    const vb = veroeffentlichterBetrieb(m, b, { am, sitzung, basisStand, heute });
    const f = await fachlich(m, vb.mandant, rumpf, sitzung, heute, { pruefmodus: false });
    if (f.absage) return ab(f.absage);
    const neuM = f.mandant;
    if (pruefeEntwurfsmodell(neuM)) return ab(nein("entwurf-unstimmig"));
    const neu = { ...mit.bestand, mandanten: mit.bestand.mandanten.map((x) => (x === m ? neuM : x)) };
    if (!pruefeGestalt(neu, { vorher: mit.bestand }).ok) return ab(nein("bestand-grenze"));
    const v = neuM.veroeffentlichung[b.ym];
    /* Abbild erst nach allen Prüfungen, VOR dem Bestand (der Kern verweist erst danach über den Inhalt). Inhaltsadressiert:
       gab es das Abbild schon (gleicher Inhalt einer früheren Version), bleibt es; ein neu angelegtes geht wieder, wenn das
       Schreiben scheitert (kein verwaistes Abbild, Review W6b). */
    const schluessel = abbildSchluessel(raum, String(m.id), b.ym, v.inhalt);
    let neuAngelegt = false;
    try {
      const da = await store.getMetadata(schluessel).catch(() => null);
      if (!da) {
        await store.setJSON(schluessel, { mandantId: String(m.id), ym: b.ym, version: v.version, inhalt: v.inhalt, plan: b.nachher });
        neuAngelegt = true;
      }
    } catch {
      return ab(nein("schreiben-fehlgeschlagen"));
    }
    const abbildWeg = async () => { if (neuAngelegt) await store.delete(schluessel).catch(() => {}); };
    try {
      const erg = await bestandSchreiben(store, raum, neu, { erwarteterStand: mit.stand, durch: "Plan veröffentlichen" });
      if (!erg.ok) { await abbildWeg(); return ab(nein("konflikt")); }
    } catch {
      /* Unklar, ob geschrieben: nachlesen — steht die neue Version mit diesem Inhalt da, war es ein Erfolg. */
      try {
        const nach = eigenerBetrieb(await bestandLesenStreng(store, sitzung.bestand), sitzung);
        const x = nach && istObjekt(nach.veroeffentlichung) ? nach.veroeffentlichung[b.ym] : null;
        if (!(istObjekt(x) && x.version === v.version && x.inhalt === v.inhalt && x.am === v.am)) { await abbildWeg(); return ab(nein("schreiben-fehlgeschlagen")); }
      } catch {
        return ab(nein("schreiben-unklar"));
      }
    }
    const betroffene = new Set(b.diff.map((d) => d.person)).size;
    const mitteilungen = vb.neue.length;
    const neueBest = Array.isArray(neuM.bestaetigungen) ? neuM.bestaetigungen.length - (Array.isArray(m.bestaetigungen) ? m.bestaetigungen.length : 0) : 0;
    return { status: 200, ausgang: "erfolg",
      spur: `Plan veröffentlicht · Monat ${b.ym} · Version ${v.version} · Rolle ${rolle} · Änderungen ${b.diff.length} · Betroffene ${betroffene} · Bestätigungen ${neueBest} · Mitteilungen ${mitteilungen}`,
      daten: { ok: true, geschrieben: true, ym: b.ym, version: v.version, aenderungen: b.diff.length, betroffene, konflikte: 0, mitteilungen },
      zustellen: vb.neue };
  });
}
