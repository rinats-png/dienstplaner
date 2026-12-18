/* N14-REST: Verlorene Antwort nach gelungenem Voll-PUT. Die Oberfläche schreibt dann mit dem alten Stand weiter; ohne
   Vermerk meldete der Server „jemand anderes hat gespeichert“ — oder übernahm eine zurückgenommene Änderung still nicht.
   Der Server merkt sich je Seite (Zufallskennung des Reiters, an Raum, Person und Rolle gebunden) den letzten eigenen
   Schreibvorgang: Basis → Stand. Nur wenn seitdem NIEMAND geschrieben hat (Stand und Epoche unverändert), gilt die alte
   Basis wie der neue Stand. Jeder fremde Schreibvorgang erhöht den Stand, Konflikte bleiben also Konflikte.
   Bewusst nur im Arbeitsspeicher (ein Prozess): nach einem Neustart gilt wieder der gewöhnliche Abgleich. */
export const PUT_VERMERKE_HOECHSTENS = 2000;
const vermerke = new Map();

/** @param {string|null} kopf  „<Seitenkennung>.<laufende Nummer>“ @returns {null | { seite: string, folge: number }} */
export function vorgangAusKopf(kopf) {
  const m = /^([A-Za-z0-9_-]{24})\.([1-9][0-9]{0,8})$/.exec(String(kopf || ""));
  return m ? { seite: m[1], folge: Number(m[2]) } : null;
}

/** Ist dies der Nachfolger des letzten eigenen Schreibvorgangs, dessen Antwort offenbar nicht ankam? */
export function istNachfolger(wer, folge, basis, jetzt) {
  const v = vermerke.get(wer);
  return !!v && folge > v.folge && String(basis) === v.basis && String(jetzt.stand) === v.stand && (jetzt.epoche ?? null) === v.epoche;
}

export function schreibvorgangMerken(wer, { folge, basis, stand, epoche }) {
  vermerke.delete(wer);
  vermerke.set(wer, { folge, basis: String(basis), stand: String(stand), epoche: epoche ?? null });
  if (vermerke.size > PUT_VERMERKE_HOECHSTENS) vermerke.delete(vermerke.keys().next().value);
}
