/* ==========================================================================
   PLAN VERÖFFENTLICHEN — Serverweg (WP-23 Option C, P18-3: Prüfmodus)

   docs/acc45/P18-SCHNITT.md (P18-3), Entscheidungsvorlage 2.4 Schritte 1–3 und 2.5.
   POST /api/plan-veroeffentlichen { ym, basisVersion, entwurf } prüft auf frisch
   gelesenem Stand und antwortet nur mit Zahlen. Mit `bestaetigt: true` folgt das
   Schreiben erst in P18-4 (bis dahin 409 veroeffentlichen-nicht-gebaut).

   Dunkel: Ohne ENTWURFSMODELL_AN === true antwortet die Aktion entwurfsmodell-aus,
   ohne zu lesen; daten.mjs leitet den Pfad dann gar nicht hierher (unbekannter Pfad).
   Der zweite Parameter (Schalter) ist nur für Prüfungen.

   Rechte: plan.publish mit vollem Schreibumfang (darfPlanFreigeben, also nie die
   Altrolle „kunde“ ohne Personenzuordnung, RB-3; ein Kundenkonto mit Zuordnung kommt über wirksameRolle in daten.mjs
   schon als Leitung an) UND eine Person der Sitzung, die es im Betrieb gibt
   (Review W6b I-1); nie Demo, nie Sicherungsschlüssel, nie Intelligence.
   Antwort und Spur ohne Person, Tag oder Dienst.
   ========================================================================== */
import { ENTWURFSMODELL_AN, betriebMarkiert, aufgeloesterMonat, planInhaltHash, entwurfUeberlagert, entwurfZellenHash,
  planDifferenz, pruefeEntwurfsmodell } from "./entwurfsmodell.mjs";
import { darfPlanFreigeben, eigenerMandant } from "./rechte.mjs";
import { monatAbgeschlossen } from "./monatsabschluss.mjs";
import { bestandLesenStreng } from "./bestand.mjs";
import { betriebstag } from "./betriebszeit.mjs";

/** Codes und ihr Status. */
export const VEROEFFENTLICHEN_STATUS = Object.freeze({
  "keine-berechtigung": 403, "benutzerkennung-fehlt": 409, "anfrage-ungueltig": 400, "entwurfsmodell-aus": 409,
  "betrieb-unbekannt": 404, "monat-abgeschlossen": 409, "vergangen": 409, "veroeffentlichung-geaendert": 409,
  "entwurf-geaendert": 409, "entwurf-unstimmig": 409, "veroeffentlichen-nicht-gebaut": 409,
});

const istObjekt = (x) => !!x && typeof x === "object" && !Array.isArray(x);
const MONAT = /^(\d{4})-(0[1-9]|1[0-2])$/;
const TAG = /^\d{4}-\d{2}-\d{2}$/;
const HASH = /^sha256:[0-9a-f]{64}$/;
const RUMPF_FELDER = ["ym", "basisVersion", "entwurf", "bestaetigt"];
const nein = (code) => ({ status: VEROEFFENTLICHEN_STATUS[code], daten: { ok: false, code } });
const letzterTag = (ym) => { const [y, mo] = ym.split("-").map(Number); return `${ym}-${String(new Date(Date.UTC(y, mo, 0)).getUTCDate()).padStart(2, "0")}`; };

/** Darf die Sitzung überhaupt veröffentlichen (ohne Betrieb)? */
function sitzungDarf(sitzung) {
  return istObjekt(sitzung) && sitzung.nurSicherung !== true && sitzung.demo !== true && sitzung.intelligence !== true
    && darfPlanFreigeben(sitzung.rolle);
}

/** Rumpf in Form? */
function rumpfOk(r) {
  if (!istObjekt(r) || !Object.keys(r).every((k) => RUMPF_FELDER.includes(k))) return false;
  if (typeof r.ym !== "string" || !MONAT.test(r.ym)) return false;
  if (!Number.isInteger(r.basisVersion) || r.basisVersion < 0) return false;
  if (!(r.entwurf === null || (typeof r.entwurf === "string" && HASH.test(r.entwurf)))) return false;
  return r.bestaetigt === undefined || typeof r.bestaetigt === "boolean";
}

/**
 * Prüfung auf einem gelesenen Betrieb (rein, verändert nichts). Nur auf dem vollen gespeicherten Stand aufrufen, nie auf einer
 * Sicht (Review W6b I-3).
 * @param {any} m Betrieb
 * @param {any} r Rumpf
 * @param {{ sitzung: any, heute: string }} o
 * @param {any} [an] Schalter — nur für Prüfungen
 * @returns {{ status: number, daten: any }}
 */
export function veroeffentlichungPruefen(m, r, { sitzung, heute }, an = ENTWURFSMODELL_AN) {
  if (an !== true) return nein("entwurfsmodell-aus");
  if (!sitzungDarf(sitzung)) return nein("keine-berechtigung");
  if (!istObjekt(m)) return nein("betrieb-unbekannt");
  const personen = Array.isArray(m.personen) ? m.personen : [];
  if (typeof sitzung.person !== "string" || !personen.some((p) => istObjekt(p) && p.id === sitzung.person)) return nein("benutzerkennung-fehlt");
  if (!rumpfOk(r)) return nein("anfrage-ungueltig");
  if (r.bestaetigt === true) return nein("veroeffentlichen-nicht-gebaut");
  if (!betriebMarkiert(m)) return nein("entwurfsmodell-aus");
  const ym = r.ym;
  if (monatAbgeschlossen(m, ym)) return nein("monat-abgeschlossen");
  if (typeof heute !== "string" || !TAG.test(heute) || letzterTag(ym) <= heute) return nein("vergangen");

  const v = istObjekt(m.veroeffentlichung) && istObjekt(m.veroeffentlichung[ym]) ? m.veroeffentlichung[ym] : null;
  const version = v && Number.isInteger(v.version) ? v.version : 0;
  if (r.basisVersion !== version) return nein("veroeffentlichung-geaendert");
  const e = istObjekt(m.entwuerfe) && istObjekt(m.entwuerfe[ym]) ? m.entwuerfe[ym] : null;
  const gespeichert = e && typeof e.entwurf === "string" ? e.entwurf : null;
  if (r.entwurf !== gespeichert) return nein("entwurf-geaendert");
  /* Der gespeicherte Hash muss zu den gespeicherten Zellen passen, und die Strukturen müssen in Form sein — sonst würde
     etwas anderes veröffentlicht als geprüft. Ohne Entwurf darf es keine Zelle des Monats geben. */
  if (entwurfZellenHash(m, ym) !== (gespeichert ?? entwurfZellenHash({}, ym))) return nein("entwurf-unstimmig");
  if (pruefeEntwurfsmodell(m)) return nein("entwurf-unstimmig");

  /* Vorher = veröffentlichter Stand (vor der ersten Version: nichts), nachher = Überlagerung. Nur Tage nach heute. */
  const heuteAufgeloest = aufgeloesterMonat(m, ym);
  const vorher = version > 0 ? heuteAufgeloest : {};
  const nachher = aufgeloesterMonat(entwurfUeberlagert(m, ym), ym);
  const diff = planDifferenz(vorher, nachher, { nachTag: heute });
  /* Konfliktmodell 2.5: fremd (veröffentlicht) ≠ basis und mein (Entwurf, aufgelöst) ≠ fremd. */
  let konflikte = 0;
  const zellen = istObjekt(m.entwurfAbweichungen) ? m.entwurfAbweichungen : {};
  const wert = (o, k) => (typeof o[k] === "string" ? o[k] : null);
  for (const [k, z] of Object.entries(zellen)) {
    const tag = String(k).split("|")[1] || "";
    if (!tag.startsWith(`${ym}-`) || tag <= heute || !istObjekt(z)) continue;
    const fremd = wert(vorher, k), basis = typeof z.basis === "string" ? z.basis : null;
    if (fremd !== basis && wert(nachher, k) !== fremd) konflikte++;
  }
  const stammdatenGeaendert = version > 0 && typeof v.inhalt === "string" && v.inhalt !== planInhaltHash(heuteAufgeloest);
  return { status: 200, daten: { ok: true, ym, version, aenderungen: diff.length, betroffene: new Set(diff.map((d) => d.person)).size,
    konflikte, stammdatenGeaendert } };
}

/**
 * Die Aktion hinter POST /api/plan-veroeffentlichen: liest frisch, prüft, schreibt nichts (P18-3).
 * @param {{ store: any, sitzung: any, rumpf: any, jetzt: Date }} a
 * @param {any} [an] Schalter — nur für Prüfungen
 * @returns {Promise<{ status: number, daten: any, ausgang: string, spur: string }>}
 */
export async function veroeffentlichenAktion({ store, sitzung, rumpf, jetzt }, an = ENTWURFSMODELL_AN) {
  const rolle = istObjekt(sitzung) && typeof sitzung.rolle === "string" ? sitzung.rolle : "?";
  const ab = (e) => ({ ...e, ausgang: "abgewiesen", spur: `Plan veröffentlichen · Rolle ${rolle} · ${e.daten.code}` });
  if (an !== true) return ab(nein("entwurfsmodell-aus"));
  if (!sitzungDarf(sitzung)) return ab(nein("keine-berechtigung"));
  const mit = await bestandLesenStreng(store, sitzung.bestand);
  const roh = mit && mit.bestand ? eigenerMandant(mit.bestand, sitzung) : null;
  /* Nur der Betrieb der Sitzung: trägt sie eine Mandantenkennung, muss sie passen (nie ein fremder Betrieb im Raum). */
  const m = istObjekt(roh) && (sitzung.mandantId === undefined || sitzung.mandantId === null || String(roh.id) === String(sitzung.mandantId)) ? roh : null;
  const e = veroeffentlichungPruefen(m, rumpf, { sitzung, heute: betriebstag(jetzt) }, an);
  if (e.status !== 200) return ab(e);
  const d = e.daten;
  return { ...e, ausgang: "erfolg", spur: `Plan veröffentlichen geprüft · Monat ${d.ym} · Rolle ${rolle} · Änderungen ${d.aenderungen} · Konflikte ${d.konflikte}` };
}
