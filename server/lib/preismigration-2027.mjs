/* ==========================================================================
   PREISMIGRATION 2027 — Idempotenter Trockenlauf (§ 32)

   Rein lesend, verändert niemals den übergebenen Bestand oder Rechnungen!
   Garantiert:
     - Keine stillen Änderungen an Altverträgen
     - Keine Neuberechnung historischer Rechnungen
     - Keine Rechteverluste (z. B. Basis-Kunde mit 100 MA bleibt geschützt!)
   ========================================================================== */

import { createHash } from "node:crypto";
import { ALTE_PREISVERSION, PREISVERSION_2027, preisversion, tarifVon } from "./preise.mjs";

const istObjekt = (x) => !!x && typeof x === "object" && !Array.isArray(x);

/**
 * Führt einen rein lesenden, idempotenten Trockenlauf zur Preisarchitektur 2027 durch.
 * @param {any} bestand
 * @param {{ zielVersion?: string, heute?: string }} [o]
 */
export function migrationTrockenlauf(bestand, { zielVersion = PREISVERSION_2027, heute = "" } = {}) {
  const ziel = preisversion(zielVersion);
  const bestandHash = createHash("sha256").update(JSON.stringify(bestand ?? null)).digest("hex");
  const mandanten = istObjekt(bestand) && Array.isArray(bestand.mandanten) ? bestand.mandanten : [];
  const rechnungen = istObjekt(bestand) && Array.isArray(bestand.rechnungen) ? bestand.rechnungen : [];

  const altvertraegeUnveraendert = [];
  const fehlendeVersionMarkiert = [];
  const rechtsverlustRisiken = [];

  for (const m of mandanten) {
    if (!istObjekt(m)) continue;
    const id = String(m.id ?? "");
    const hatVersion = typeof m.preisversion === "string" && m.preisversion.trim() !== "";
    const vertragsVersion = hatVersion ? m.preisversion : ALTE_PREISVERSION;

    if (!hatVersion) {
      fehlendeVersionMarkiert.push({ mandantId: id, zugeordnetAls: ALTE_PREISVERSION, automatischUeberschrieben: false });
    }

    altvertraegeUnveraendert.push({
      mandantId: id,
      tarif: m.tarif ?? null,
      preisversion: vertragsVersion,
      unveraendert: true,
    });

    /* § 32 Rechteverlust-Prüfung (z. B. Alt-Basis mit 100 MA vs. neue Basis-Grenze 50). */
    const zielTarif = tarifVon(ziel, m.tarif);
    const altTarifMax = (() => {
      try {
        return tarifVon(preisversion(vertragsVersion), m.tarif)?.maxMitarbeiter ?? null;
      } catch {
        return null;
      }
    })();
    const aktiveMa = Array.isArray(m.personen)
      ? m.personen.filter((p) => istObjekt(p) && p.aktiv !== false && p.archiviert !== true && p.status !== "ausgeschieden").length
      : (typeof m.aktiveMitarbeiter === "number" ? m.aktiveMitarbeiter : 0);
    const vereinbarteMax = typeof m.maxMitarbeiter === "number"
      ? m.maxMitarbeiter
      : (typeof altTarifMax === "number" ? altTarifMax : null);

    if (zielTarif && typeof zielTarif.maxMitarbeiter === "number") {
      const schutzMax = Math.max(vereinbarteMax ?? 0, aktiveMa);
      if (schutzMax > zielTarif.maxMitarbeiter) {
        rechtsverlustRisiken.push({
          mandantId: id,
          tarif: m.tarif,
          altVersion: vertragsVersion,
          alteGrenze: vereinbarteMax,
          neueGrenze: zielTarif.maxMitarbeiter,
          aktiveMitarbeiter: aktiveMa,
          bestandsschutzErforderlich: true,
          rechteVerloren: false,
          empfohlenerOverride: { maxMitarbeiter: schutzMax },
        });
      }
    }
  }

  return {
    zielVersion,
    stichtag: heute || null,
    geprueft: mandanten.filter(istObjekt).length,
    altvertraegeUnveraendert,
    rechnungenUnveraendert: rechnungen.length,
    rechtsverlustRisiken,
    fehlendeVersionMarkiert,
    aenderungen: [],
    idempotent: true,
    rueckfall: "unveraenderter Bestand / Snapshot-Hash",
    bestandHash,
  };
}
