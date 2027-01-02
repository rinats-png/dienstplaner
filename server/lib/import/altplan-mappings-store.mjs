/* ==========================================================================
   ALTPLAN-ZUORDNUNGEN — Mandanten-/Standort-/Vorlagen-Speicher (ALT-06 § 5)

   Persistiert ausdrücklich bestätigte, widerrufbare Kürzel- und Farbzuordnungen
   streng je `(raum, mandantId, standortId, vorlageId)` über `ablage.mjs` unter
   `unterRaumsperre` (kein RAM-Rückfall, kein globales Lernen, fail-closed).

   Wiederverwendet die reinen Domänenfunktionen aus
   `server/lib/intelligence/funktionen/altplan-tabelle.mjs`:
     - zuordnungScopeSchluessel
     - mappingBestaetigen
     - mappingBearbeiten
     - mappingWiderrufen
     - mappingAufloesen
   ========================================================================== */
import { getStore } from "../ablage.mjs";
import { unterRaumsperre } from "../raumsperre.mjs";
import {
  zuordnungScopeSchluessel,
  mappingBestaetigen,
  mappingBearbeiten,
  mappingWiderrufen,
  mappingAufloesen,
} from "../intelligence/funktionen/altplan-tabelle.mjs";

export const ALTPLAN_MAPPINGS_MAX = 500;
export const ALTPLAN_MAPPINGS_FASSUNG = 1;
const KEY_PRAEFIX = "altplan-mappings:";
const KEY_MAX = 160;
const ID_MUSTER = /^[A-Za-z0-9._-]{1,64}$/;
const MAPPING_ID_MUSTER = /^map-[0-9a-f]{16}$/;
const VERBOTENE_SCHLUESSEL = new Set(["__proto__", "constructor", "prototype"]);

export class AltplanMappingsFehler extends Error {
  /** @param {string} code @param {string} message */
  constructor(code, message) {
    super(message);
    this.name = "AltplanMappingsFehler";
    this.code = code;
  }
}

const standardStore = () => getStore({ name: "centric", consistency: "strong" });

function istGueltigeId(wert) {
  return typeof wert === "string" && ID_MUSTER.test(wert) && !wert.includes("..");
}

/** @param {unknown} wert */
export function hatVerbotenenSchluessel(wert) {
  if (!wert || typeof wert !== "object") return false;
  if (Array.isArray(wert)) return wert.some(hatVerbotenenSchluessel);
  const proto = Object.getPrototypeOf(wert);
  if (proto !== Object.prototype && proto !== null) return true;
  for (const k of Object.keys(wert)) {
    if (VERBOTENE_SCHLUESSEL.has(k)) return true;
    if (hatVerbotenenSchluessel(wert[k])) return true;
  }
  return false;
}

/**
 * Erzeugt den Ablage-Schlüssel für einen Mandanten eines Raums (fail-closed).
 * @param {string} raum @param {string} mandantId
 */
export function altplanMappingsSchluessel(raum, mandantId) {
  if (!istGueltigeId(raum) || !istGueltigeId(mandantId)) {
    throw new AltplanMappingsFehler("SCOPE_UNGUELTIG", "Raum oder Mandantenkennung ungültig.");
  }
  const schluessel = `${KEY_PRAEFIX}${raum}:${mandantId}`;
  if (schluessel.length > KEY_MAX) {
    throw new AltplanMappingsFehler("SCOPE_UNGUELTIG", "Ablageschlüssel zu lang.");
  }
  return schluessel;
}

function eintragFormOk(e, mandantId) {
  if (!e || typeof e !== "object" || Array.isArray(e)) return false;
  if (hatVerbotenenSchluessel(e)) return false;
  if (typeof e.id !== "string" || !MAPPING_ID_MUSTER.test(e.id)) return false;
  if (typeof e.scope !== "string" || !e.scope) return false;
  if (e.mandantId !== mandantId) return false;
  if (typeof e.standortId !== "string" || !e.standortId.trim()) return false;
  if (typeof e.vorlageId !== "string" || !e.vorlageId.trim()) return false;
  const erwarteterScope = zuordnungScopeSchluessel({
    mandantId: e.mandantId,
    standortId: e.standortId,
    vorlageId: e.vorlageId,
  });
  if (!erwarteterScope || e.scope !== erwarteterScope) return false;
  if (e.typ !== "kuerzel" && e.typ !== "farbe") return false;
  if (typeof e.normCode !== "string" || !e.normCode) return false;
  if (!e.ziel || typeof e.ziel !== "object" || Array.isArray(e.ziel)) return false;
  if (!["dienst", "dienstfrei", "abwesenheit"].includes(e.ziel.rolle)) return false;
  if (e.ziel.rolle === "dienst" && (typeof e.ziel.dienstId !== "string" || !e.ziel.dienstId.trim())) return false;
  if (e.legendeHash !== undefined && e.legendeHash !== null
    && (typeof e.legendeHash !== "string" || !/^[0-9a-f]{64}$/.test(e.legendeHash))) return false;
  if (e.status !== "aktiv" && e.status !== "widerrufen") return false;
  if (typeof e.widerrufen !== "boolean") return false;
  if (e.widerrufen !== (e.status === "widerrufen")) return false;
  if (!Number.isInteger(e.version) || e.version < 1) return false;
  return true;
}

function sammlungPruefen(roh, mandantId) {
  if (roh === null || roh === undefined) return { fassung: ALTPLAN_MAPPINGS_FASSUNG, eintraege: [] };
  if (!roh || typeof roh !== "object" || Array.isArray(roh) || hatVerbotenenSchluessel(roh)) {
    throw new AltplanMappingsFehler("SPEICHER_KORRUPT", "Zuordnungsspeicher ist beschädigt.");
  }
  if (roh.fassung !== ALTPLAN_MAPPINGS_FASSUNG || !Array.isArray(roh.eintraege)) {
    throw new AltplanMappingsFehler("SPEICHER_KORRUPT", "Zuordnungsspeicher hat eine ungültige Fassung.");
  }
  if (roh.eintraege.length > ALTPLAN_MAPPINGS_MAX) {
    throw new AltplanMappingsFehler("SPEICHER_KORRUPT", "Zuordnungsspeicher überschreitet das Limit.");
  }
  for (const e of roh.eintraege) {
    if (!eintragFormOk(e, mandantId)) {
      throw new AltplanMappingsFehler("SPEICHER_KORRUPT", "Zuordnungsspeicher enthält einen ungültigen Eintrag.");
    }
  }
  return { fassung: ALTPLAN_MAPPINGS_FASSUNG, eintraege: roh.eintraege };
}

function storeHolenPruefen(storeHolen) {
  const st = (typeof storeHolen === "function" ? storeHolen : standardStore)();
  if (!st || typeof st.get !== "function" || typeof st.setJSON !== "function") {
    throw new AltplanMappingsFehler("SPEICHER_NICHT_VERFUEGBAR", "Zuordnungsspeicher ist nicht verfügbar.");
  }
  return st;
}

/**
 * Lädt die vollständige Zuordnungssammlung eines Mandanten (fail-closed bei Beschädigung).
 * @param {{ storeHolen?: () => any, raum: string, mandantId: string }} o
 */
export async function altplanMappingsLaden(o) {
  const schluessel = altplanMappingsSchluessel(o.raum, o.mandantId);
  const st = storeHolenPruefen(o.storeHolen);
  const roh = await st.get(schluessel, { type: "json" });
  return sammlungPruefen(roh, o.mandantId);
}

/**
 * Lädt ausschließlich Einträge des exakten `(mandantId, standortId, vorlageId)`-Scopes.
 * @param {{ storeHolen?: () => any, raum: string, mandantId: string, standortId: string, vorlageId: string, nurAktiv?: boolean }} o
 */
export async function altplanMappingsFuerScope(o) {
  const scope = zuordnungScopeSchluessel({
    mandantId: o.mandantId,
    standortId: o.standortId,
    vorlageId: o.vorlageId,
  });
  if (!scope) {
    throw new AltplanMappingsFehler("SCOPE_FEHLT", "Mandant, Standort und Vorlage sind Pflicht.");
  }
  const sammlung = await altplanMappingsLaden(o);
  const eintraege = sammlung.eintraege.filter((e) => e.scope === scope
    && (!o.nurAktiv || (e.widerrufen !== true && e.status === "aktiv")));
  return { fassung: ALTPLAN_MAPPINGS_FASSUNG, scope, eintraege };
}

/**
 * Legt eine bestätigte Zuordnung an oder bearbeitet sie (atomar unter Raumsperre).
 * @param {{
 *   storeHolen?: () => any, raum: string, mandantId: string, standortId: string, vorlageId: string,
 *   id?: string, typ?: string, rohCode?: string, ziel: any, legendeHash?: string | null,
 *   akteurId: string, zeitpunkt: string,
 * }} o
 */
export async function altplanMappingSpeichern(o) {
  const schluessel = altplanMappingsSchluessel(o.raum, o.mandantId);
  const scope = zuordnungScopeSchluessel({
    mandantId: o.mandantId,
    standortId: o.standortId,
    vorlageId: o.vorlageId,
  });
  if (!scope) throw new AltplanMappingsFehler("SCOPE_FEHLT", "Mandant, Standort und Vorlage sind Pflicht.");

  return unterRaumsperre(o.raum, async () => {
    const st = storeHolenPruefen(o.storeHolen);
    const aktuell = sammlungPruefen(await st.get(schluessel, { type: "json" }), o.mandantId);
    const istBearbeitung = typeof o.id === "string" && o.id.length > 0;
    if (!istBearbeitung && o.typ !== "kuerzel" && o.typ !== "farbe") {
      throw new AltplanMappingsFehler("TYP_UNGUELTIG", "Erlaubte Zuordnungstypen sind kuerzel oder farbe.");
    }
    const ergebnis = istBearbeitung
      ? mappingBearbeiten(aktuell, {
        id: o.id,
        mandantId: o.mandantId,
        standortId: o.standortId,
        vorlageId: o.vorlageId,
        ziel: o.ziel,
        legendeHash: o.legendeHash,
        geaendertVon: o.akteurId,
        zeitpunkt: o.zeitpunkt,
      })
      : mappingBestaetigen(aktuell, {
        mandantId: o.mandantId,
        standortId: o.standortId,
        vorlageId: o.vorlageId,
        typ: o.typ,
        rohCode: o.rohCode,
        ziel: o.ziel,
        legendeHash: o.legendeHash ?? null,
        bestaetigtVon: o.akteurId,
        zeitpunkt: o.zeitpunkt,
      });
    if (!ergebnis.ok) {
      throw new AltplanMappingsFehler(ergebnis.code || "UNGUELTIG", ergebnis.nachricht || "Zuordnung ungültig.");
    }
    if (ergebnis.sammlung.eintraege.length > ALTPLAN_MAPPINGS_MAX) {
      throw new AltplanMappingsFehler(
        "ZU_VIELE_MAPPINGS",
        `Höchstens ${ALTPLAN_MAPPINGS_MAX} gespeicherte Zuordnungen je Betrieb.`,
      );
    }
    await st.setJSON(schluessel, ergebnis.sammlung);
    const neuAngelegt = !istBearbeitung && ergebnis.eintrag.version === 1;
    return { eintrag: ergebnis.eintrag, neuAngelegt };
  });
}

/**
 * Widerruft eine bestehende Zuordnung im exakt passenden Scope (atomar unter Raumsperre).
 * @param {{
 *   storeHolen?: () => any, raum: string, mandantId: string, standortId: string, vorlageId: string,
 *   id: string, akteurId: string, zeitpunkt: string,
 * }} o
 */
export async function altplanMappingWiderrufen(o) {
  const schluessel = altplanMappingsSchluessel(o.raum, o.mandantId);
  const scope = zuordnungScopeSchluessel({
    mandantId: o.mandantId,
    standortId: o.standortId,
    vorlageId: o.vorlageId,
  });
  if (!scope) throw new AltplanMappingsFehler("SCOPE_FEHLT", "Mandant, Standort und Vorlage sind Pflicht.");
  if (typeof o.id !== "string" || !MAPPING_ID_MUSTER.test(o.id)) {
    throw new AltplanMappingsFehler("ID_UNGUELTIG", "Zuordnungskennung ungültig.");
  }

  return unterRaumsperre(o.raum, async () => {
    const st = storeHolenPruefen(o.storeHolen);
    const aktuell = sammlungPruefen(await st.get(schluessel, { type: "json" }), o.mandantId);
    const vorhanden = aktuell.eintraege.find((e) => e.id === o.id && e.scope === scope);
    if (vorhanden && vorhanden.status === "widerrufen" && vorhanden.widerrufen === true) {
      return { eintrag: vorhanden, bereitsWiderrufen: true };
    }
    const ergebnis = mappingWiderrufen(aktuell, {
      id: o.id,
      mandantId: o.mandantId,
      standortId: o.standortId,
      vorlageId: o.vorlageId,
      widerrufenVon: o.akteurId,
      zeitpunkt: o.zeitpunkt,
    });
    if (!ergebnis.ok) {
      throw new AltplanMappingsFehler(ergebnis.code || "NICHT_GEFUNDEN", "Zuordnung nicht gefunden.");
    }
    await st.setJSON(schluessel, ergebnis.sammlung);
    return { eintrag: ergebnis.eintrag };
  });
}

export { zuordnungScopeSchluessel, mappingAufloesen };
