import React from "react";
import ausgabe from "../lib/rechtstext-ausgabe.json";
import { RECHTSTEXT_STAND } from "../lib/rechtstext-stand.js";
import { RECHTSTEXTE, Rechtstext, hatPlatzhalter } from "../rechtstexte.jsx";

export function fassungLesbar(frei) {
  return frei?.fassung === RECHTSTEXT_STAND && ausgabe.stand === frei.fassung
    && frei.dokumente?.length === 2 && ["agb", "avv"].every((id, i) => {
      const t = RECHTSTEXTE.find(e => e.id === id);
      const d = frei.dokumente[i];
      return t?.text?.trim() && !hatPlatzhalter(t.text) && d?.id === id
        && !!d.sha256 && ausgabe.dateien[id]?.sha256 === d.sha256;
    });
}

export function Vertragsfassung({ frei }) {
  if (!fassungLesbar(frei)) return <p role="alert">Diese Vertragsfassung ist hier nicht vollständig verfügbar. Bitte aktualisieren Sie die Anwendung vor der Zustimmung.</p>;
  return <section aria-label="Vertragsfassung">
    {frei.dokumente.map(({id}) => <details key={id}>
      <summary>{id === "agb" ? "Allgemeine Geschäftsbedingungen" : "Auftragsverarbeitung mit Anlagen"} lesen und herunterladen</summary>
      <Rechtstext id={id} />
    </details>)}
  </section>;
}
