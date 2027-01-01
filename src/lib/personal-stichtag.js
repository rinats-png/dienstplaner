import { kuenftigerBeginn } from "../../server/lib/beschaeftigung.mjs";
import { eintrittFehlt } from "../../server/lib/fachpruefung.mjs";

// Wie imDienst und aktivePerson zählt der Austrittstag noch zur Beschäftigung.
export function ausgetretenAm(p, tag) {
  return !!p.austritt && p.austritt < tag;
}

// Auch eine befristete Beschäftigung kann erst in Zukunft beginnen.
export function kommenderEintritt(p, tag) {
  if (eintrittFehlt(p) || p.status === "gesperrt") return null;
  const beginn = kuenftigerBeginn(p, tag);
  return beginn && (!p.austritt || beginn <= p.austritt) ? beginn : null;
}
