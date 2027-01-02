/* ==========================================================================
   RABATT-ABRECHNUNGSBRÜCKE (FB6-05)

   Reine, browser- und serverfähige Hilfsfunktionen ohne Node-only-Abhängigkeiten:
   - Einzige Brücke zwischen der Preisquelle (`server/lib/preise.mjs`) und
     `rabatteAufPostenAnwenden` (`server/funktionen/rabatte.mjs`).
   - Berücksichtigt historische Preisversionen (`preisversionImMonat`),
     Tarifverläufe (`tarifImMonat`) und die tatsächliche Zahl der
     Inklusivpakete (`tarif.paketeInklusive`, z. B. 2 in Enterprise 2026-12-19,
     1 in Enterprise 2026-12-11).
   - Übersetzt Standardrabatte des Preismodells (Jahresvorauszahlung, Pilot,
     `rabattGrund`) als nicht-kumulative Basis-Konditionen, damit sie niemals
     doppelt auf `/api/rabatte`-Rabatte aufgerechnet werden.
   - Schützt gegen 0-€-Rechnungen (§ 147 Abs. 3 AO) und bereinigt Rabatttexte
     auf das Schema-Limit von `rechnungsausgang.mjs` (`kurz = 60`).
   ========================================================================== */

import {
  AKTUELLE_PREISVERSION,
  preisversion,
  preisversionImMonat,
  rabattEingaben,
  tarifImMonat,
  tarifVon,
  inklusivPaketeVon,
  preisRechnen,
  zuCent,
} from "./preise.mjs";
import { betriebstag } from "./betriebszeit.mjs";
import { PAKET_ANZEIGENAMEN } from "./tarifempfehlung.mjs";

const MONAT_RE = /^\d{4}-(0[1-9]|1[0-2])$/;
const BASIS_ID_RE = /^preismodell:[A-Za-z0-9_-]{1,48}$/;
const BASIS_BEREICHE = Object.freeze(["grundtarif", "paket", "gesamt"]);
const BASIS_MAX = 5;
const STEUERZEICHEN_RE = /[\u0000-\u001F\u007F]/g; // eslint-disable-line no-control-regex

const cent = (euro) => Math.max(0, zuCent(euro));

const anteiligEuro = (betrag, anteil) => {
  const a = Number.isFinite(Number(anteil)) ? Math.min(1, Math.max(0, Number(anteil))) : 1;
  return Math.max(0, zuCent(Number(betrag || 0) * a)) / 100;
};

const monatGueltig = (m) => typeof m === "string" && MONAT_RE.test(m);

const paketAnzeigename = (id) => (typeof id === "string" && Object.hasOwn(PAKET_ANZEIGENAMEN, id)
  ? PAKET_ANZEIGENAMEN[id]
  : id);

/**
 * Übersetzt ein `preisRechnen(...)`-Ergebnis in die kanonische Positionsliste
 * für `rabatteAufPostenAnwenden(...)` (inkl. korrekter `inklusiv`-Markierungen
 * für sämtliche Inklusivpakete der jeweiligen Preisversion).
 *
 * @param {any} rechnung Ausgabe von `preisRechnen(...)`
 * @param {{ anteil?: number, sonderpreis?: { bezeichnung?: string, betrag?: number } | null }} [optionen]
 */
export function postenAusPreisRechnung(rechnung, { anteil = 1, sonderpreis = null } = {}) {
  if (!rechnung || typeof rechnung !== "object") return [];
  const tp = rechnung.testphase && typeof rechnung.testphase === "object" ? rechnung.testphase : null;
  /* Legacy-Testbetrieb (ohne § 11 D-07 `testphase`): vollständig 0 €, unverändert rückwärtskompatibel. */
  if (rechnung.testbetrieb === true && !tp) return [];
  const rohPosten = Array.isArray(rechnung.posten) ? rechnung.posten : [];
  const aus = [];

  if (sonderpreis && typeof sonderpreis === "object" && Number.isFinite(Number(sonderpreis.betrag))) {
    const tpBlockiertGrund = Boolean(
      tp && (
        (tp.aktiv && tp.grundtarifKostenlos)
        || (tp.abgelaufen && tp.status !== "umgewandelt")
        || rohPosten.some((p) => p && p.art === "grund" && (p.kostenlosDurchTestphase || p.nichtAutomatischUmgewandelt))
      ),
    );
    if (!tpBlockiertGrund) {
      aus.push({
        text: String(sonderpreis.bezeichnung || "Individuelle Vereinbarung"),
        art: "grundtarif",
        betragEuro: anteiligEuro(Math.max(0, Number(sonderpreis.betrag)), anteil),
      });
    }
    for (const p of rohPosten) {
      if (!p || typeof p !== "object") continue;
      if (tp && (p.kostenlosDurchTestphase || p.nichtAutomatischUmgewandelt)) continue;
      if (p.art === "intelligence" || p.art === "creditZusatzpaket") {
        aus.push({
          text: p.art === "intelligence" ? String(p.text || "Intelligence") : `Zusatzcredits (${p.credits || 0} Credits)`,
          art: p.art,
          betragEuro: anteiligEuro(p.betrag, anteil),
        });
      } else if (p.art === "creditNachbuchung") {
        aus.push({
          text: String(p.text || `KI-Nachbuchung (${p.credits || 0} Credits)`),
          art: "creditNachbuchung",
          betragEuro: anteiligEuro(p.betrag, 1),
        });
      } else if (p.art === "einrichtung" || p.art === "migration" || p.art === "services" || p.art === "sonderposition") {
        aus.push({
          text: String(p.text || p.art),
          art: p.art,
          betragEuro: anteiligEuro(p.betrag, p.einmalig === true ? 1 : anteil),
        });
      }
    }
    return aus;
  }

  for (const p of rohPosten) {
    if (!p || typeof p !== "object") continue;
    /* § 11 D-07: In Testphase/Pilot auf 0 gesetzte oder nicht automatisch umgewandelte Posten nicht fakturieren. */
    if (tp && (p.kostenlosDurchTestphase || p.nichtAutomatischUmgewandelt)) continue;
    if (p.art === "grund") {
      aus.push({ text: String(p.text || "Grundtarif"), art: "grundtarif", betragEuro: anteiligEuro(p.betrag, anteil) });
    } else if (p.art === "planer") {
      const label = p.menge ? `${p.text || "Zusätzliche Planer"} (${p.menge}×)` : String(p.text || "Zusätzliche Planer");
      aus.push({ text: label, art: "planer", betragEuro: anteiligEuro(p.betrag, anteil) });
    } else if (p.art === "betriebsleiter") {
      const label = p.menge ? `${p.text || "Zusätzliche Betriebsleiter"} (${p.menge}×)` : String(p.text || "Zusätzliche Betriebsleiter");
      aus.push({ text: label, art: "betriebsleiter", betragEuro: anteiligEuro(p.betrag, anteil) });
    } else if (p.art === "standort") {
      aus.push({ text: String(p.text || "Zusätzlicher Standort"), art: "standort", betragEuro: anteiligEuro(p.betrag, anteil) });
    } else if (p.art === "paket") {
      if (p.status === "nicht berechnet") continue;
      const inkl = p.status === "inklusive" || String(p.status || "").startsWith("in ");
      const zusatz = p.status === "inklusive"
        ? " (Inklusivplatz)"
        : p.status === "angerechnet"
          ? ` (Anrechnung ${p.anrechnung || 0} €)`
          : String(p.status || "").startsWith("in ")
            ? ` (${p.status})`
            : "";
      aus.push({
        text: `Branchenpaket ${paketAnzeigename(p.id)}${zusatz}`,
        art: "paket",
        paketId: p.id,
        ...(inkl ? { inklusiv: true } : {}),
        betragEuro: inkl ? 0 : anteiligEuro(p.betrag, anteil),
      });
    } else if (p.art === "addon" || p.art === "support") {
      aus.push({ text: String(p.text || p.art), art: p.art, betragEuro: anteiligEuro(p.betrag, anteil) });
    } else if (p.art === "intelligence" || p.art === "creditZusatzpaket") {
      aus.push({
        text: p.art === "intelligence" ? String(p.text || "Intelligence") : `Zusatzcredits (${p.credits || 0} Credits)`,
        art: p.art,
        betragEuro: anteiligEuro(p.betrag, anteil),
      });
    } else if (p.art === "creditNachbuchung") {
      aus.push({
        text: String(p.text || `KI-Nachbuchung (${p.credits || 0} Credits)`),
        art: "creditNachbuchung",
        betragEuro: anteiligEuro(p.betrag, 1),
      });
    } else if (p.art === "einrichtung" || p.art === "migration" || p.art === "services" || p.art === "sonderposition") {
      aus.push({
        text: String(p.text || p.art),
        art: p.art,
        betragEuro: anteiligEuro(p.betrag, p.einmalig === true ? 1 : anteil),
      });
    }
  }
  return aus;
}

/**
 * Erzeugt die Vorschau-Positionen für einen Mandanten aus der gemeinsamen Preisquelle.
 * - Liegt `preisErgebnis.rechnung` vor (vollständiger Mandant aus `db.mandanten`),
 *   werden exakt die realen Abrechnungsposten genutzt.
 * - Andernfalls wird über `preisRechnen(...)` in der jeweiligen Preisversion (inkl.
 *   historischer Versionen und echter `paketeInklusive`-Anzahl, z. B. 2 bei
 *   Enterprise 2026-12-19 bzw. 1 bei Enterprise 2026-12-11) gerechnet.
 *
 * @param {any} mandant Mandant (vollständig oder minimal)
 * @param {string} monat Abrechnungsmonat `JJJJ-MM`
 * @param {any} [preisErgebnis] Optionales Ergebnis von `preisAnteilig(db, mandant, monat)`
 * @param {{ sonderpreis?: { bezeichnung?: string, betrag?: number } | null }} [optionen]
 */
export function vorschauPostenFuerMandant(mandant, monat, preisErgebnis = null, optionen = {}) {
  const gültigerMonat = monatGueltig(monat) ? monat : betriebstag().slice(0, 7);
  /* Fail-closed: fehlt ein gültiger Tarif im berechneten Preisergebnis, niemals auf "pro" zurückfallen. */
  if (preisErgebnis?.tarifFehlt) return [];
  if (preisErgebnis && preisErgebnis.rechnung) {
    const g = preisErgebnis.gestaltung || {};
    const sonder = g.herkunft === "sonderpreis" ? (optionen.sonderpreis || null) : null;
    return postenAusPreisRechnung(preisErgebnis.rechnung, {
      anteil: preisErgebnis.anteil ?? 1,
      sonderpreis: sonder,
    });
  }

  const hatVersion = mandant && typeof mandant === "object"
    && (Boolean(mandant.preisversion)
      || (Array.isArray(mandant.preisversionZustimmungen) && mandant.preisversionZustimmungen.length > 0));
  const versionId = hatVersion ? preisversionImMonat(mandant, gültigerMonat) : AKTUELLE_PREISVERSION;
  const v = preisversion(versionId);
  const hatTarif = mandant && typeof mandant === "object"
    && (Boolean(mandant.tarif)
      || (Array.isArray(mandant.tarifVerlauf) && mandant.tarifVerlauf.length > 0));
  const tarifId = hatTarif ? (tarifImMonat(mandant, gültigerMonat) || "pro") : "pro";
  const t = tarifVon(v, tarifId) || tarifVon(v, "pro");
  const inkl = inklusivPaketeVon(mandant);

  let pakete;
  if (mandant && Array.isArray(mandant.pakete) && mandant.pakete.length > 0) {
    pakete = mandant.pakete.filter((id) => typeof id === "string" && Object.hasOwn(v.pakete, id));
  } else if ((t.paketeInklusive || 0) >= 1) {
    /* Enterprise 2026-12-19: 2 Inklusivplätze -> beide 0 €; 2026-12-11: 1 Platz -> teureres frei, zweites berechnet. */
    pakete = ["pflege", "sicherheit"].filter((id) => Object.hasOwn(v.pakete, id));
  } else {
    pakete = ["sicherheit"].filter((id) => Object.hasOwn(v.pakete, id));
  }

  const rabatte = mandant && typeof mandant === "object" ? rabattEingaben(versionId, mandant, gültigerMonat) : {};
  const indRabatt = mandant && typeof mandant === "object" && Number.isFinite(Number(mandant.rabattGrund)) && Number(mandant.rabattGrund) > 0
    ? Math.min(1, Number(mandant.rabattGrund)) * 100
    : undefined;
  const rechnung = preisRechnen(versionId, {
    tarif: t.id,
    planer: (t.planerInklusive || 1) + 1,
    standortPersonen: [],
    pakete,
    ...(inkl !== null ? { inklusivPakete: inkl } : {}),
    ...rabatte,
    ...(indRabatt !== undefined ? { individuellerRabattProzent: indRabatt } : {}),
  });
  return postenAusPreisRechnung(rechnung);
}

/**
 * Liefert die nicht-kumulativen Basis-Konditionen (Jahresvorauszahlung, Pilot,
 * `rabattGrund`) für einen Mandanten in `monat`, auch wenn kein vollständiges
 * `preisErgebnis` vorliegt.
 * @param {any} mandant
 * @param {string} monat
 * @param {any} [preisErgebnis]
 */
export function basisKonditionenFuerMandant(mandant, monat, preisErgebnis = null) {
  const gültigerMonat = monatGueltig(monat) ? monat : betriebstag().slice(0, 7);
  if (preisErgebnis?.tarifFehlt) return [];
  if (preisErgebnis && preisErgebnis.rechnung) {
    return basisKonditionenAusPreis(preisErgebnis, gültigerMonat);
  }
  if (!mandant || typeof mandant !== "object") return [];
  const hatVersion = Boolean(mandant.preisversion)
    || (Array.isArray(mandant.preisversionZustimmungen) && mandant.preisversionZustimmungen.length > 0);
  const versionId = hatVersion ? preisversionImMonat(mandant, gültigerMonat) : AKTUELLE_PREISVERSION;
  const v = preisversion(versionId);
  const hatTarif = Boolean(mandant.tarif)
    || (Array.isArray(mandant.tarifVerlauf) && mandant.tarifVerlauf.length > 0);
  const tarifId = hatTarif ? tarifImMonat(mandant, gültigerMonat) : "pro";
  const t = tarifVon(v, tarifId);
  if (!t) return [];
  const rabatte = rabattEingaben(versionId, mandant, gültigerMonat);
  const indRabatt = Number.isFinite(Number(mandant.rabattGrund)) && Number(mandant.rabattGrund) > 0
    ? Math.min(1, Number(mandant.rabattGrund)) * 100
    : undefined;
  const rechnung = preisRechnen(versionId, {
    tarif: t.id,
    planer: (t.planerInklusive || 1) + 1,
    standortPersonen: [],
    pakete: [],
    ...rabatte,
    ...(indRabatt !== undefined ? { individuellerRabattProzent: indRabatt } : {}),
  });
  return basisKonditionenAusPreis({ rechnung, gestaltung: {} }, gültigerMonat);
}

/**
 * Leitet aktive Standardrabatte aus `preis`/`preisAnteilig` als nicht-kumulative
 * `prozentnachlass`-Basis-Konditionen ab, damit `rabatteAufPostenAnwenden` sie
 * korrekt gegen `/api/rabatte`-Konditionen abwägt (nie doppelt rabattiert!).
 */
export function basisKonditionenAusPreis(preisErgebnis, monat) {
  if (!preisErgebnis || typeof preisErgebnis !== "object" || !monatGueltig(monat)) return [];
  const g = preisErgebnis.gestaltung || {};
  if (g.frei || g.ausgesetzt || g.herkunft === "kunden_override") return [];

  if (g.herkunft === "sonderpreis") {
    const prozent = Math.round(Math.min(1, Math.max(0, Number(g.rabatt) || 0)) * 10000) / 100;
    if (prozent <= 0) return [];
    return [{
      id: "preismodell:individuell",
      art: "prozentnachlass",
      status: "aktiv",
      prozent,
      anwendungsbereich: "gesamt",
      individuell: false,
      kombinationsModus: null,
      gueltigAb: `${monat}-01`,
      gueltigBis: null,
    }];
  }

  const r = preisErgebnis.rechnung && preisErgebnis.rechnung.rabatt;
  if (!r) return [];
  const basisRoh = r.kaskade === true && Number.isFinite(Number(r.basisProzent))
    ? Number(r.basisProzent)
    : Number(r.prozent);
  if (!Number.isFinite(basisRoh) || basisRoh <= 0 || r.art === "zusatzrabatt") return [];
  const art = typeof r.art === "string" && /^[A-Za-z0-9_-]{1,32}$/.test(r.art) ? r.art : "individuell";
  return [{
    id: `preismodell:${art}`,
    art: "prozentnachlass",
    status: "aktiv",
    prozent: Math.min(100, Math.round(basisRoh * 100) / 100),
    anwendungsbereich: "gesamt",
    individuell: false,
    kombinationsModus: null,
    gueltigAb: `${monat}-01`,
    gueltigBis: null,
  }];
}

/**
 * Validiert optionale `basisKonditionen` für `POST /api/rabatte/vorschau` streng fail-closed.
 * Erlaubt ausschließlich nicht-kumulative Standard-Prozentnachlässe aus dem Preismodell
 * (keine Einzelvereinbarungen / kein `ersetzen` / kein `zusaetzlich` aus Client-Eingaben).
 */
export function basisKonditionenValidieren(liste, monat) {
  if (liste === undefined || liste === null) return { ok: true, konditionen: [] };
  if (!Array.isArray(liste) || liste.length > BASIS_MAX) {
    return { ok: false, fehler: `basisKonditionen muss eine Liste mit höchstens ${BASIS_MAX} Einträgen sein.` };
  }
  if (!monatGueltig(monat)) {
    return { ok: false, fehler: "Ungültiger Abrechnungsmonat für basisKonditionen." };
  }
  const aus = [];
  for (const k of liste) {
    if (!k || typeof k !== "object" || Array.isArray(k)) {
      return { ok: false, fehler: "Ungültiger Eintrag in basisKonditionen." };
    }
    if (k.art !== "prozentnachlass") {
      return { ok: false, fehler: "basisKonditionen erlaubt nur art: prozentnachlass." };
    }
    if (k.individuell === true || (k.kombinationsModus !== undefined && k.kombinationsModus !== null && String(k.kombinationsModus).trim() !== "")) {
      return { ok: false, fehler: "basisKonditionen darf keine Einzelvereinbarungen enthalten." };
    }
    const prozent = k.prozent;
    if (typeof prozent !== "number" || !Number.isFinite(prozent) || prozent < 0 || prozent > 100) {
      return { ok: false, fehler: "basisKonditionen.prozent muss zwischen 0 und 100 liegen." };
    }
    const bereich = k.anwendungsbereich;
    if (!BASIS_BEREICHE.includes(bereich)) {
      return { ok: false, fehler: `basisKonditionen.anwendungsbereich muss einer von ${BASIS_BEREICHE.join(", ")} sein.` };
    }
    const id = typeof k.id === "string" && BASIS_ID_RE.test(k.id) ? k.id : `preismodell:basis_${aus.length + 1}`;
    aus.push({
      id,
      art: "prozentnachlass",
      status: "aktiv",
      prozent: Math.round(prozent * 100) / 100,
      anwendungsbereich: bereich,
      individuell: false,
      kombinationsModus: null,
      gueltigAb: `${monat}-01`,
      gueltigBis: null,
    });
  }
  return { ok: true, konditionen: aus };
}

/** Ermittelt alle bereits abgerechneten (nicht stornierten) Monate eines Mandanten. */
export function abgeschlosseneMonateFuerMandant(rechnungen, mandantId) {
  if (!Array.isArray(rechnungen) || !mandantId) return [];
  const monate = new Set();
  for (const r of rechnungen) {
    if (!r || r.art === "storno" || r.mandantId !== mandantId) continue;
    if (monatGueltig(r.monat)) monate.add(r.monat);
  }
  return [...monate].sort();
}

/** 0-€-Schutz (§ 147 Abs. 3 AO): keine reguläre Rechnung über 0,00 €. */
export function istNullEuroRechnung(rechnung) {
  if (!rechnung || typeof rechnung !== "object" || rechnung.art === "storno") return false;
  return cent(rechnung.netto) === 0 && cent(rechnung.brutto) === 0;
}

/** Formatiert einen kompakten, steuerzeichenfreien Rabatttext (max. 60 Zeichen, schemafest). */
export function rabattKurztextAusErgebnis(rabattErgebnis, max = 60) {
  if (!rabattErgebnis || typeof rabattErgebnis !== "object") return "";
  const angewendet = Array.isArray(rabattErgebnis.angewendet) ? rabattErgebnis.angewendet : [];
  if (angewendet.length === 0) return "";
  const teile = [];
  for (const a of angewendet) {
    if (!a || typeof a !== "object") continue;
    if (a.art === "freimonate") {
      teile.push(`Freimonat ${rabattErgebnis.abrechnungsMonat || ""}`.trim());
    } else if (a.art === "aktionspaket") {
      teile.push(`Aktionspaket ${paketAnzeigename(a.paketId)}`);
    } else if (a.art === "prozentnachlass" && Number.isFinite(Number(a.prozent))) {
      const p = Math.round(Number(a.prozent) * 100) / 100;
      const pText = Number.isInteger(p) ? String(p) : String(p).replace(".", ",");
      if (a.konditionId === "preismodell:jahresvorauszahlung") teile.push(`Jahresrabatt ${pText} %`);
      else if (a.konditionId === "preismodell:pilot") teile.push(`Pilotrabatt ${pText} %`);
      else if (a.kombinationsModus === "ersetzen") teile.push(`${pText} % (ersetzt)`);
      else if (a.kombinationsModus === "zusaetzlich") teile.push(`+${pText} %`);
      else teile.push(`${pText} %`);
    }
  }
  const roh = teile.join(" / ").replace(STEUERZEICHEN_RE, "").trim();
  if (roh.length <= max) return roh;
  return `${roh.slice(0, Math.max(1, max - 1)).trimEnd()}…`;
}
