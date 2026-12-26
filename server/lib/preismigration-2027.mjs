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
import { mitarbeiterZaehlen } from "./mitarbeiter-zaehlung.mjs";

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
    const rohVersion = typeof m.preisversion === "string" ? m.preisversion.trim() : "";
    const hatVersion = rohVersion !== "";
    const vertragsVersion = hatVersion ? rohVersion : ALTE_PREISVERSION;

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
    const hatPersonen = Array.isArray(m.personen);
    const aktiveMaRoh = hatPersonen
      ? mitarbeiterZaehlen(m, heute || "2027-01-01").aktiveGesamt
      : m.aktiveMitarbeiter;
    const aktiveMaUngueltig = !hatPersonen
      && m.aktiveMitarbeiter !== undefined
      && m.aktiveMitarbeiter !== null
      && (typeof m.aktiveMitarbeiter !== "number" || !Number.isFinite(m.aktiveMitarbeiter) || m.aktiveMitarbeiter < 0);
    const aktiveMa = typeof aktiveMaRoh === "number" && Number.isFinite(aktiveMaRoh) && aktiveMaRoh >= 0 ? aktiveMaRoh : 0;
    const maxMaUngueltig = m.maxMitarbeiter !== undefined
      && m.maxMitarbeiter !== null
      && (typeof m.maxMitarbeiter !== "number" || !Number.isFinite(m.maxMitarbeiter) || m.maxMitarbeiter < 0);
    const vereinbarteMax = typeof m.maxMitarbeiter === "number" && Number.isFinite(m.maxMitarbeiter) && m.maxMitarbeiter >= 0
      ? m.maxMitarbeiter
      : (typeof altTarifMax === "number" ? altTarifMax : null);

    if (zielTarif && typeof zielTarif.maxMitarbeiter === "number") {
      if (aktiveMaUngueltig || maxMaUngueltig) {
        rechtsverlustRisiken.push({
          mandantId: id,
          tarif: m.tarif,
          altVersion: vertragsVersion,
          alteGrenze: vereinbarteMax,
          neueGrenze: zielTarif.maxMitarbeiter,
          aktiveMitarbeiter: aktiveMaUngueltig ? null : aktiveMa,
          bestandsschutzErforderlich: true,
          rechteVerloren: false,
          ungueltigeGrenzwerte: true,
          empfohlenerOverride: null,
        });
        continue;
      }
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
