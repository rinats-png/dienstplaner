/** Prüft am zurückgelesenen Serverstand, ob `einstellungen.ausfallkette` wie gesendet übernommen wurde (fail-closed). */
export function ausfallketteBestaetigt(soll, ist) {
  if (!soll || typeof soll !== "object" || !ist || typeof ist !== "object") return false;
  if ((ist.an === true) !== (soll.an === true)) return false;
  if ((ist.notfallParallel === true) !== (soll.notfallParallel === true)) return false;
  const norm = (v) => (typeof v === "string" && v.trim() ? v.trim() : null);
  if (norm(soll.freigabeRef) !== norm(ist.freigabeRef)) return false;
  if (soll.zustellpruefungOk !== undefined && (ist.zustellpruefungOk === true) !== (soll.zustellpruefungOk === true)) return false;
  if (norm(soll.zustellpruefungRef) !== norm(ist.zustellpruefungRef)) return false;
  if (norm(soll.zustellpruefungAm) !== norm(ist.zustellpruefungAm)) return false;
  return true;
}
