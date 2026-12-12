/* ==========================================================================
   § 34a GewO — SCHREIBRECHTE (Betreiberentscheidung 12.12.2026)

   Keine gewöhnliche Umgehung der Sperre (server/lib/s34a.mjs):
   - aktivieren nur mit org.edit (Leitung, Kundenrolle); Wann und Wer setzt der
     Server; abschalten lässt sich die Prüfung nicht;
   - bei wirksamer Prüfung nur mit org.edit: die Nachweis-Qualifikationen und
     ihre Merkmale, die Einordnung bestehender Dienstarten (eine neue darf nicht
     als „keine Bewachungsaufgabe" entstehen) und die Nachweise an Personen.

   Rein: keine Ablage.
   ========================================================================== */
import { s34aAktiv, S34A_MARKEN } from "./s34a.mjs";

const istObjekt = (x) => !!x && typeof x === "object" && !Array.isArray(x);
const liste = (w) => (Array.isArray(w) ? w : []).filter(istObjekt);
const NUR_LEITUNG = "Das ändert bei wirksamer Prüfung nach § 34a GewO nur die Leitung (org.edit): ";

const marken = (m) => liste(m.qualifikationen).filter((q) => S34A_MARKEN.includes(q.s34a))
  .map((q) => JSON.stringify([String(q.id), q.s34a, q.gueltigMonate ?? null, !!q.nurStatus])).sort().join();
/** Die Nachweise einer Person, soweit sie für § 34a zählen. */
function nachweise(p, ids) {
  if (!p) return "[];[]";
  const q = (Array.isArray(p.qualifikationen) ? p.qualifikationen : []).filter((x) => ids.has(x)).sort();
  const n = liste(p.qualNachweise).filter((x) => ids.has(x.qualId))
    .map((x) => JSON.stringify([x.qualId, x.ablauf || null, x.datei || null, x.vorhanden === true])).sort();
  return `${JSON.stringify(q)};${JSON.stringify(n)}`;
}

/**
 * @param {any} alt gespeicherter Betrieb @param {any} geschickt übermittelter (rückgefüllter) Betrieb
 * @param {{ darfOrgEdit: boolean, person: any, heute: string, loeschlauf?: boolean }} k
 * @returns {{ grund?: string, mandant?: any }}
 */
export function s34aZusammen(alt, geschickt, k) {
  if (!istObjekt(geschickt)) return { mandant: geschickt };
  let mandant = geschickt;
  const e = geschickt.einstellungen;
  if (istObjekt(e)) {
    const gespeichert = alt && alt.einstellungen ? alt.einstellungen.s34a : undefined;
    const wunsch = e.s34a;
    const neu = { ...e };
    if (s34aAktiv(alt)) {
      if (wunsch !== undefined && !(istObjekt(wunsch) && wunsch.aktiv === true))
        return { grund: "Die verbindliche Prüfung nach § 34a GewO lässt sich nicht abschalten." };
      neu.s34a = gespeichert;
    } else if (istObjekt(wunsch) && wunsch.aktiv === true) {
      if (!k.darfOrgEdit) return { grund: "Die verbindliche Prüfung nach § 34a GewO aktiviert nur die Leitung (org.edit)." };
      neu.s34a = { aktiv: true, seit: k.heute, von: k.person ?? null };
    } else if (gespeichert === undefined) delete neu.s34a;
    else neu.s34a = gespeichert;
    mandant = { ...mandant, einstellungen: neu };
  }
  if (!s34aAktiv(alt) || k.darfOrgEdit || k.loeschlauf) return { mandant };

  if (Array.isArray(mandant.qualifikationen) && marken(mandant) !== marken(alt))
    return { grund: `${NUR_LEITUNG}die Nachweisarten.` };
  if (Array.isArray(mandant.dienstarten)) {
    const vorher = new Map(liste(alt.dienstarten).map((d) => [String(d.id), d]));
    for (const d of liste(mandant.dienstarten)) {
      const a = vorher.get(String(d.id));
      if (a ? a.s34a !== d.s34a : d.s34a === "keine")
        return { grund: `${NUR_LEITUNG}die Einordnung von Dienstarten als Bewachungsaufgabe.` };
    }
  }
  if (Array.isArray(mandant.personen)) {
    const ids = new Set([...liste(alt.qualifikationen), ...liste(mandant.qualifikationen)]
      .filter((q) => S34A_MARKEN.includes(q.s34a)).map((q) => q.id));
    const vorher = new Map(liste(alt.personen).map((p) => [String(p.id), p]));
    for (const p of liste(mandant.personen))
      if (nachweise(p, ids) !== nachweise(vorher.get(String(p.id)), ids))
        return { grund: `${NUR_LEITUNG}Nachweise nach § 34a GewO.` };
  }
  return { mandant };
}
