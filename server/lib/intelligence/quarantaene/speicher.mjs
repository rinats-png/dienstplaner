/* ==========================================================================
   INTELLIGENCE F7B — QUARANTÄNE-SPEICHER (WP-I27, nur Speicher im Prozess)

   Schlüsselraum `f7b:<mandant>:<objekt>`: der Mandant (Hash aus Bestand und Betrieb) ist Teil des Schlüssels, damit nie ein
   Objekt eines anderen Betriebs über denselben Weg erreichbar ist. Der Speicher kennt keine Sitzung und keine Datei im
   Dateisystem; ein dauerhafter Speicher (Verwalterschlüssel, Löschnachweis) ist eine Betreiberentscheidung und gehört nicht zu
   dieser Etappe. Schnittstelle (alles darf auch ein Promise liefern):
     lesen(schluessel) → Objekt | null      schreiben(schluessel, objekt)      loeschen(schluessel)      schluessel(praefix) → string[]
   ========================================================================== */

export const SCHLUESSEL_PRAEFIX = "f7b:";
export const schluesselFuer = (mandant, objekt) => `${SCHLUESSEL_PRAEFIX}${mandant}:${objekt}`;
export const praefixFuer = (mandant) => `${SCHLUESSEL_PRAEFIX}${mandant}:`;

/** Speicher-Attrappe (Tests, Entwicklung): kopiert beim Schreiben und Lesen, damit niemand den Zustand von außen verändert. */
export function erzeugeSpeicherAttrappe() {
  /** @type {Map<string, any>} */
  const m = new Map();
  const kopie = (o) => (o === null ? null : { ...o, bytes: o.bytes ? Buffer.from(o.bytes) : null });
  return {
    lesen: (k) => (m.has(k) ? kopie(m.get(k)) : null),
    schreiben: (k, o) => { m.set(k, kopie(o)); },
    loeschen: (k) => { m.delete(k); },
    schluessel: (praefix) => [...m.keys()].filter((k) => k.startsWith(praefix)),
    /** nur für Tests: roher Eintrag ohne Kopie */
    roh: (k) => m.get(k),
    get groesse() { return m.size; },
  };
}
