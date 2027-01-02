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
import { s34aAktiv, s34aEinordnung, S34A_MARKEN } from "./s34a.mjs";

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

const inhalt = (n) => JSON.stringify([n.ablauf || null, n.datei || null, n.vorhanden === true]);
/** Wann und wer an jedem neuen oder geänderten Nachweis nach § 34a — vom Server; Unverändertes bleibt, wie gespeichert. */
export function s34aStempeln(alt, mandant, k) {
  if (!istObjekt(mandant)) return mandant;
  const aObj = istObjekt(alt) ? alt : {};
  const kObj = istObjekt(k) ? k : {};
  const ids = new Set([...liste(aObj.qualifikationen), ...liste(mandant.qualifikationen)]
    .filter((q) => S34A_MARKEN.includes(q.s34a)).map((q) => q.id));
  if (!ids.size || !Array.isArray(mandant.personen)) return mandant;
  const vorher = new Map(liste(aObj.personen).map((p) => [String(p.id), p]));
  const stempel = { erfasstAm: kObj.jetzt, erfasstVon: kObj.person ?? null };
  return { ...mandant, personen: mandant.personen.map((p) => {
    if (!istObjekt(p)) return p;
    const a = vorher.get(String(p.id));
    const alte = new Map(liste(a && a.qualNachweise).map((n) => [n.qualId, n]));
    const eintraege = liste(p.qualNachweise).map((n) => {
      if (!ids.has(n.qualId)) return n;
      const g = alte.get(n.qualId);
      if (g && inhalt(g) === inhalt(n)) return g;
      const { erfasstAm: _am, erfasstVon: _von, ...rest } = n;
      return { ...rest, ...stempel };
    });
    const hatte = new Set(a && Array.isArray(a.qualifikationen) ? a.qualifikationen : []);
    for (const id of Array.isArray(p.qualifikationen) ? p.qualifikationen : [])
      if (ids.has(id) && !hatte.has(id) && !eintraege.some((n) => n.qualId === id)) eintraege.push({ qualId: id, ablauf: null, datei: null, ...stempel });
    const gleich = JSON.stringify(eintraege) === JSON.stringify(p.qualNachweise || []);
    return gleich ? p : { ...p, qualNachweise: eintraege };
  }) };
}

/**
 * @param {any} alt gespeicherter Betrieb @param {any} geschickt übermittelter (rückgefüllter) Betrieb
 * @param {{ darfOrgEdit: boolean, person: any, heute: string, jetzt?: string, loeschlauf?: boolean }} k
 * @returns {{ grund?: string, mandant?: any }}
 */
export function s34aZusammen(alt, geschickt, k) {
  if (!istObjekt(geschickt)) return { mandant: geschickt };
  const altObj = istObjekt(alt) ? alt : {};
  const kObj = istObjekt(k) ? k : { darfOrgEdit: false, person: null, heute: null };
  let mandant = geschickt;
  const e = geschickt.einstellungen;
  if (s34aAktiv(altObj) && Object.prototype.hasOwnProperty.call(geschickt, "einstellungen") && !istObjekt(e))
    return { grund: "Die verbindliche Prüfung nach § 34a GewO lässt sich nicht abschalten." };
  if (istObjekt(e)) {
    const gespeichert = altObj.einstellungen ? altObj.einstellungen.s34a : undefined;
    const wunsch = e.s34a;
    const neu = { ...e };
    if (s34aAktiv(altObj)) {
      if (wunsch !== undefined && !(istObjekt(wunsch) && wunsch.aktiv === true))
        return { grund: "Die verbindliche Prüfung nach § 34a GewO lässt sich nicht abschalten." };
      neu.s34a = gespeichert;
    } else if (istObjekt(wunsch) && wunsch.aktiv === true) {
      if (!kObj.darfOrgEdit) return { grund: "Die verbindliche Prüfung nach § 34a GewO aktiviert nur die Leitung (org.edit)." };
      if (wunsch.bestaetigt !== true) return { grund: "Die Aktivierung der Prüfung nach § 34a GewO braucht eine ausdrückliche Bestätigung." };
      neu.s34a = { aktiv: true, seit: kObj.heute, von: kObj.person ?? null, bestaetigt: true };
    } else if (gespeichert === undefined) delete neu.s34a;
    else neu.s34a = gespeichert;
    mandant = { ...mandant, einstellungen: neu };
  }
  if (kObj.loeschlauf) return { mandant };
  /* Die Nachweisarten gehören auch vor der Aktivierung der Leitung — sie wirken mit ihr. */
  if (!kObj.darfOrgEdit && Array.isArray(mandant.qualifikationen) && marken(mandant) !== marken(altObj))
    return { grund: "Die Nachweisarten nach § 34a GewO ändert nur die Leitung (org.edit)." };
  if (!s34aAktiv(altObj) || kObj.darfOrgEdit) return { mandant: s34aStempeln(altObj, mandant, { ...kObj, jetzt: kObj.jetzt || new Date().toISOString() }) };

  if (Array.isArray(mandant.dienstarten)) {
    const vorher = new Map(liste(altObj.dienstarten).map((d) => [String(d.id), d]));
    for (const d of liste(mandant.dienstarten)) {
      const a = vorher.get(String(d.id));
      /* Auch die Form zählt: Eine Rufbereitschaft ohne Angabe ist keine Bewachungsaufgabe. */
      if (a ? a.s34a !== d.s34a || s34aEinordnung(a).art !== s34aEinordnung(d).art : s34aEinordnung(d).art === "keine")
        return { grund: `${NUR_LEITUNG}die Einordnung von Dienstarten als Bewachungsaufgabe.` };
    }
  }
  if (Array.isArray(mandant.personen)) {
    const ids = new Set([...liste(altObj.qualifikationen), ...liste(mandant.qualifikationen)]
      .filter((q) => S34A_MARKEN.includes(q.s34a)).map((q) => q.id));
    const vorher = new Map(liste(altObj.personen).map((p) => [String(p.id), p]));
    for (const p of liste(mandant.personen))
      if (nachweise(p, ids) !== nachweise(vorher.get(String(p.id)), ids))
        return { grund: `${NUR_LEITUNG}Nachweise nach § 34a GewO.` };
  }
  return { mandant: s34aStempeln(altObj, mandant, { ...kObj, jetzt: kObj.jetzt || new Date().toISOString() }) };
}
