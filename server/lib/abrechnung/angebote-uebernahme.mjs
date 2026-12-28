/* ==========================================================================
   ANGEBOTE & VERTRAGSÜBERNAHME — Versionierung, Sonderkonditionen & idempotente
   Übernahme ohne Doppelerfassung (WR-02: W-R19) — reine Bibliothek, fail-closed

   Wiederverwendet ausschließlich `../preise.mjs` und `./vertrags-lebenszyklus.mjs`
   (keine zweite Preis- oder Vertragsengine):
   - Angebote binden vereinbarte Ganzzahl-Cent-Preise, Rabatte (prozentKaskadeCent),
     0-EUR-Inklusivpositionen und separate Einrichtungsgebühren als unveränderliche
     Versionen mit SHA-256-Hashkette.
   - Ein späterer Katalogwechsel in `preise.mjs` verändert ein bereits erstelltes oder
     übernommenes Angebot NICHT rückwirkend (`katalogReferenz` dient nur der Transparenz).
   - `angebotInVertragUebernehmen` ist deterministisch & idempotent:
     - Exakte Wiederholung mit vorhandenem Treffer in `bestehendeVertraege` (gleiche
       `angebotId`, `angebotVersion`, `angebotHash`, `vertragStartDatum`) liefert den
       bestehenden Vertrag (`idempotent: true`) ohne Duplikat.
     - Unbestätigte, abgelaufene, abgelehnte oder abweichend erneut übernommene Angebote
       werden strikt fail-closed abgewiesen (`409` / `422`).
   ========================================================================== */
import {
  AKTUELLE_PREISVERSION,
  preisversion,
  preisversionBekannt,
  tarifVon,
  zuCent,
} from "../preise.mjs";
import {
  grundlageNormalisieren,
  hashKanonisch,
  hatVerboteneSchluessel,
  positionNormalisieren,
  positionenSummenBerechnen,
  tiefFrieren,
  vertragsLebenszyklusAnlegen,
  zuBerlinTag,
} from "./vertrags-lebenszyklus.mjs";

export const ANGEBOT_FORMAT = 1;
export const ANGEBOT_STATUS = Object.freeze([
  "entwurf",
  "gesendet",
  "bestaetigt",
  "uebernommen",
  "abgelehnt",
  "abgelaufen",
]);

const UEBERGAENGE = Object.freeze({
  entwurf: ["gesendet", "abgelehnt", "abgelaufen"],
  gesendet: ["bestaetigt", "abgelehnt", "abgelaufen"],
  bestaetigt: ["uebernommen", "abgelehnt", "abgelaufen"],
  uebernommen: [],
  abgelehnt: [],
  abgelaufen: [],
});

const NULL_HASH = "0".repeat(64);
const HEX64 = /^[0-9a-f]{64}$/;
const KENNUNG_RE = /^[A-Za-z0-9][A-Za-z0-9._:-]{0,119}$/;
const DURCH_RE = /^[A-Za-z0-9._:-]{1,80}$/;

const absage = (code, grund, status = 422) => ({ ok: false, code, grund, status });
const istObjekt = (x) => !!x && typeof x === "object" && !Array.isArray(x);
const kennungOk = (k) => typeof k === "string" && KENNUNG_RE.test(k);
const durchOk = (d) => typeof d === "string" && DURCH_RE.test(d);

function positionenNormalisieren(rohListe) {
  if (!Array.isArray(rohListe) || rohListe.length === 0) {
    return absage("POSITIONEN", "Ein Angebot benötigt mindestens eine Position.", 422);
  }
  const gesehen = new Set();
  const out = [];
  for (const roh of rohListe) {
    const p = positionNormalisieren(roh);
    if (!p.ok) return p;
    if (gesehen.has(p.position.id)) {
      return absage("POSITION_DUPLIKAT", `Doppelte Positionskennung „${p.position.id}“.`, 422);
    }
    gesehen.add(p.position.id);
    out.push(p.position);
  }
  return { ok: true, positionen: tiefFrieren(out) };
}

function angebotVersionHash(v) {
  return hashKanonisch({
    version: v.version,
    status: v.status,
    erstelltAm: v.erstelltAm,
    erstelltDurch: v.erstelltDurch,
    gueltigBis: v.gueltigBis,
    preisversion: v.preisversion,
    tarifId: v.tarifId,
    zahlweise: v.zahlweise,
    standorte: v.standorte,
    planer: v.planer,
    rabattProzent: v.rabattProzent,
    positionen: v.positionen,
    summen: v.summen,
    katalogReferenz: v.katalogReferenz,
    bestaetigungNachweis: v.bestaetigungNachweis,
    vermerk: v.vermerk,
    vorherHash: v.vorherHash,
  });
}

function katalogReferenzErstellen(pv, tarifId) {
  const tarif = tarifVon(pv, tarifId);
  if (!tarif) {
    return tiefFrieren({ imKatalog: false, tarifId, katalogMonatCent: null });
  }
  const katalogMonatCent = Number.isSafeInteger(tarif.grundCent)
    ? tarif.grundCent
    : (typeof tarif.grund === "number" ? zuCent(tarif.grund) : null);
  return tiefFrieren({
    imKatalog: katalogMonatCent !== null,
    tarifId,
    katalogMonatCent,
  });
}

function vermerkOk(wert) {
  if (wert === undefined || wert === null || wert === "") return { ok: true, wert: null };
  if (typeof wert !== "string") return absage("VERMERK", "Vermerk muss Text sein.", 422);
  const t = wert.trim();
  if (t.length > 240 || t.includes("@") || [...t].some((c) => c.charCodeAt(0) < 32 || c.charCodeAt(0) === 127)) {
    return absage("VERMERK", "Vermerk: höchstens 240 Zeichen, keine Adressen oder Steuerzeichen.", 422);
  }
  return { ok: true, wert: t || null };
}

function angebotBasisValidieren(eingabe, fallback = null) {
  if (!istObjekt(eingabe) || hatVerboteneSchluessel(eingabe)) {
    return absage("ANGABEN", "Ungültige Angebotsangaben.", 400);
  }
  const erstelltAm = zuBerlinTag(eingabe.erstelltAm);
  const gueltigBis = zuBerlinTag(eingabe.gueltigBis ?? fallback?.gueltigBis);
  if (!erstelltAm || !gueltigBis) {
    return absage("DATUM", "erstelltAm und gueltigBis müssen gültige Europe/Berlin-Daten sein.", 422);
  }
  if (gueltigBis < erstelltAm) {
    return absage("DATUM", "gueltigBis darf nicht vor erstelltAm liegen.", 422);
  }
  if (!durchOk(eingabe.durch)) {
    return absage("DURCH", "Kennung der erstellenden Rolle fehlt.", 400);
  }

  const pvId = eingabe.preisversion ?? fallback?.preisversion ?? AKTUELLE_PREISVERSION;
  if (typeof pvId !== "string" || !preisversionBekannt(pvId)) {
    return absage("PREISVERSION", `Unbekannte Preisversion „${String(pvId)}“.`, 422);
  }
  const pv = preisversion(pvId);

  const tarifId = eingabe.tarifId ?? fallback?.tarifId;
  const sonderTarif = tarifId === "corporate" || tarifId === "individual";
  if (!kennungOk(tarifId) || (!sonderTarif && !tarifVon(pv, tarifId))) {
    return absage("TARIF", `Unbekannter Tarif „${String(tarifId)}“ in Preisversion ${pvId}.`, 422);
  }

  const zahlweise = eingabe.zahlweise ?? fallback?.zahlweise ?? "monat";
  if (zahlweise !== "monat" && zahlweise !== "jahr") {
    return absage("ZAHLWEISE", "zahlweise muss „monat“ oder „jahr“ sein.", 422);
  }
  const standorte = eingabe.standorte ?? fallback?.standorte ?? 1;
  const planer = eingabe.planer ?? fallback?.planer ?? 1;
  if (!Number.isSafeInteger(standorte) || standorte < 1 || !Number.isSafeInteger(planer) || planer < 1) {
    return absage("MENGE", "standorte und planer müssen positive Ganzzahlen sein.", 422);
  }
  const rabattProzent = eingabe.rabattProzent ?? fallback?.rabattProzent ?? 0;
  if (typeof rabattProzent !== "number" || !Number.isFinite(rabattProzent) || rabattProzent < 0 || rabattProzent > 100) {
    return absage("RABATT", "rabattProzent muss zwischen 0 und 100 liegen.", 422);
  }

  const posP = positionenNormalisieren(eingabe.positionen ?? fallback?.positionen);
  if (!posP.ok) return posP;

  const vermerkP = vermerkOk(eingabe.vermerk);
  if (!vermerkP.ok) return vermerkP;

  const summen = positionenSummenBerechnen(posP.positionen, { rabattProzent });
  const katalogReferenz = katalogReferenzErstellen(pv, tarifId);

  return {
    ok: true,
    daten: {
      erstelltAm,
      erstelltDurch: eingabe.durch,
      gueltigBis,
      preisversion: pvId,
      tarifId,
      zahlweise,
      standorte,
      planer,
      rabattProzent,
      positionen: posP.positionen,
      summen,
      katalogReferenz,
      vermerk: vermerkP.wert,
    },
  };
}

/** Prüft Format, Hashkette, Positionssummen und Unversehrtheit eines Angebots. */
export function angebotPruefen(angebot) {
  if (!istObjekt(angebot) || hatVerboteneSchluessel(angebot) || angebot.format !== ANGEBOT_FORMAT) {
    return absage("ANGEBOT_UNGUELTIG", "Unbekanntes oder beschädigtes Angebotsformat.", 503);
  }
  if (!kennungOk(angebot.angebotId) || !kennungOk(angebot.raum) || !kennungOk(angebot.mandantId)) {
    return absage("ANGEBOT_UNGUELTIG", "Kennungen des Angebots sind ungültig.", 503);
  }
  if (!Array.isArray(angebot.versionen) || angebot.versionen.length === 0) {
    return absage("ANGEBOT_UNGUELTIG", "Keine Angebotsversionen vorhanden.", 503);
  }
  let vorherHash = NULL_HASH;
  for (let i = 0; i < angebot.versionen.length; i += 1) {
    const v = angebot.versionen[i];
    if (!istObjekt(v) || hatVerboteneSchluessel(v)) {
      return absage("ANGEBOT_UNGUELTIG", `Angebotsversion ${i + 1} ist ungültig.`, 503);
    }
    if (v.version !== i + 1 || v.vorherHash !== vorherHash || !ANGEBOT_STATUS.includes(v.status)) {
      return absage("ANGEBOT_UNGUELTIG", `Kette oder Status in Angebotsversion ${i + 1} fehlerhaft.`, 503);
    }
    if (!HEX64.test(v.hash) || angebotVersionHash(v) !== v.hash) {
      return absage("HASH_ABWEICHUNG", `Prüfsumme von Angebotsversion ${i + 1} stimmt nicht.`, 503);
    }
    vorherHash = v.hash;
  }
  const letzte = angebot.versionen[angebot.versionen.length - 1];
  if (angebot.version !== letzte.version || angebot.status !== letzte.status || angebot.hash !== letzte.hash) {
    return absage("ANGEBOT_UNGUELTIG", "Kopffelder weichen von der letzten Angebotsversion ab.", 503);
  }
  return { ok: true };
}

/** Erstellt ein neues Angebot (Version 1, Status `entwurf`) mit festgeschriebenen Cent-Konditionen. */
export function angebotAnlegen(eingabe) {
  if (!istObjekt(eingabe) || hatVerboteneSchluessel(eingabe)) {
    return absage("ANGABEN", "Ungültige Angebotseingabe.", 400);
  }
  if (!kennungOk(eingabe.angebotId) || !kennungOk(eingabe.raum) || !kennungOk(eingabe.mandantId)) {
    return absage("KENNUNG", "angebotId, raum und mandantId müssen gültige Kennungen sein.", 400);
  }
  const val = angebotBasisValidieren(eingabe);
  if (!val.ok) return val;

  const rohV1 = {
    version: 1,
    status: "entwurf",
    ...val.daten,
    bestaetigungNachweis: null,
    vorherHash: NULL_HASH,
  };
  const v1 = tiefFrieren({ ...rohV1, hash: angebotVersionHash(rohV1) });

  return {
    ok: true,
    angebot: tiefFrieren({
      format: ANGEBOT_FORMAT,
      angebotId: eingabe.angebotId,
      raum: eingabe.raum,
      mandantId: eingabe.mandantId,
      version: 1,
      status: v1.status,
      gueltigBis: v1.gueltigBis,
      preisversion: v1.preisversion,
      tarifId: v1.tarifId,
      hash: v1.hash,
      versionen: [v1],
    }),
  };
}

/**
 * Erstellt eine neue Angebotsversion (Status zurück auf `entwurf`), ohne ältere Versionen zu verändern.
 * Bereits übernommene Angebote sind gesperrt (`409 ANGEBOT_BEREITS_UEBERNOMMEN`).
 */
export function angebotVersionErstellen(angebot, aenderung) {
  const pruef = angebotPruefen(angebot);
  if (!pruef.ok) return pruef;
  if (angebot.status === "uebernommen") {
    return absage("ANGEBOT_BEREITS_UEBERNOMMEN", "Ein bereits übernommenes Angebot kann nicht neu versioniert werden.", 409);
  }
  const letzte = angebot.versionen[angebot.versionen.length - 1];
  const val = angebotBasisValidieren(aenderung, letzte);
  if (!val.ok) return val;

  const rohNeu = {
    version: letzte.version + 1,
    status: "entwurf",
    ...val.daten,
    bestaetigungNachweis: null,
    vorherHash: letzte.hash,
  };
  const neu = tiefFrieren({ ...rohNeu, hash: angebotVersionHash(rohNeu) });

  return {
    ok: true,
    angebot: tiefFrieren({
      ...angebot,
      version: neu.version,
      status: neu.status,
      gueltigBis: neu.gueltigBis,
      preisversion: neu.preisversion,
      tarifId: neu.tarifId,
      hash: neu.hash,
      versionen: [...angebot.versionen, neu],
    }),
  };
}

/** Wechselt den Angebotsstatus revisionssicher (neue Version in `versionen[]`). */
export function angebotStatusWechseln(angebot, eingabe) {
  const pruef = angebotPruefen(angebot);
  if (!pruef.ok) return pruef;
  if (!istObjekt(eingabe) || hatVerboteneSchluessel(eingabe)) {
    return absage("ANGABEN", "Ungültige Statusangaben.", 400);
  }
  if (!ANGEBOT_STATUS.includes(eingabe.nach)) {
    return absage("STATUS", `Unbekannter Angebotsstatus: ${String(eingabe.nach)}.`, 400);
  }
  if (!UEBERGAENGE[angebot.status].includes(eingabe.nach)) {
    return absage("UEBERGANG", `Von „${angebot.status}“ nicht nach „${eingabe.nach}“.`, 409);
  }
  const am = zuBerlinTag(eingabe.am);
  if (!am) return absage("DATUM", "Ungültiges Datum.", 422);
  if (!durchOk(eingabe.durch)) return absage("DURCH", "Kennung fehlt.", 400);

  const letzte = angebot.versionen[angebot.versionen.length - 1];
  if (am < letzte.erstelltAm) {
    return absage("DATUM", "Statusdatum darf nicht vor dem Datum der letzten Version liegen.", 422);
  }
  if (eingabe.nach === "bestaetigt" && am > letzte.gueltigBis) {
    return absage("ANGEBOT_ABGELAUFEN", `Angebot ist am ${letzte.gueltigBis} abgelaufen.`, 422);
  }

  let bestaetigungNachweis = letzte.bestaetigungNachweis;
  if (eingabe.nach === "bestaetigt") {
    const nP = grundlageNormalisieren(eingabe.bestaetigungNachweis);
    if (!nP.ok || !nP.wert) {
      return absage("BESTAETIGUNG_FEHLT", "Bestätigung verlangt einen dokumentierten Nachweis.", 422);
    }
    bestaetigungNachweis = nP.wert;
  }

  const vermerkP = vermerkOk(eingabe.vermerk);
  if (!vermerkP.ok) return vermerkP;

  const rohNeu = {
    version: letzte.version + 1,
    status: eingabe.nach,
    erstelltAm: am,
    erstelltDurch: eingabe.durch,
    gueltigBis: letzte.gueltigBis,
    preisversion: letzte.preisversion,
    tarifId: letzte.tarifId,
    zahlweise: letzte.zahlweise,
    standorte: letzte.standorte,
    planer: letzte.planer,
    rabattProzent: letzte.rabattProzent,
    positionen: letzte.positionen,
    summen: letzte.summen,
    katalogReferenz: letzte.katalogReferenz,
    bestaetigungNachweis,
    vermerk: vermerkP.wert,
    vorherHash: letzte.hash,
  };
  const neu = tiefFrieren({ ...rohNeu, hash: angebotVersionHash(rohNeu) });

  return {
    ok: true,
    angebot: tiefFrieren({
      ...angebot,
      version: neu.version,
      status: neu.status,
      hash: neu.hash,
      versionen: [...angebot.versionen, neu],
    }),
  };
}

function findeKonvertiertenVertrag(bestehendeVertraege, angebot) {
  if (!Array.isArray(bestehendeVertraege)) return null;
  const bestaetigteVersion = [...angebot.versionen].reverse().find((v) => v.status === "bestaetigt")?.version ?? angebot.version;
  for (const v of bestehendeVertraege) {
    if (v?.raum !== angebot.raum || v?.mandantId !== angebot.mandantId) continue;
    const ref = v?.versionen?.[0]?.angebotRef;
    if (ref && ref.angebotId === angebot.angebotId
      && (ref.angebotVersion === angebot.version || ref.angebotVersion === bestaetigteVersion)) {
      return v;
    }
  }
  return null;
}

/**
 * Übernimmt ein bestätigtes Angebot deterministisch & idempotent in einen zeitlich
 * versionierten Vertrag — ohne Neuerfassung und ohne rückwirkende Katalogabweichung.
 * Unbestätigte, abgelaufene, abgelehnte oder abweichend erneut übernommene Angebote
 * werden strikt fail-closed abgewiesen (`409`/`422`).
 */
export function angebotInVertragUebernehmen(angebot, optionen = {}) {
  const pruef = angebotPruefen(angebot);
  if (!pruef.ok) return pruef;
  if (!istObjekt(optionen) || hatVerboteneSchluessel(optionen)) {
    return absage("ANGABEN", "Ungültige Übernahmeoptionen.", 400);
  }

  const startDatum = zuBerlinTag(optionen.vertragStartDatum);
  if (!startDatum) {
    return absage("DATUM", "vertragStartDatum fehlt oder ist ungültig.", 422);
  }
  const stichtag = zuBerlinTag(optionen.stichtag ?? optionen.vertragStartDatum);
  if (!stichtag) {
    return absage("DATUM", "stichtag ist ungültig.", 422);
  }
  if ((optionen.raum !== undefined && optionen.raum !== angebot.raum)
    || (optionen.mandantId !== undefined && optionen.mandantId !== angebot.mandantId)) {
    return absage("MANDANT_KONFLIKT", "Raum oder Mandant weicht vom Angebot ab; Mandantenwechsel ist unzulässig.", 409);
  }

  const treffer = findeKonvertiertenVertrag(optionen.bestehendeVertraege, angebot);
  if (treffer) {
    const v0 = treffer.versionen[0];
    const bestaetigt = [...angebot.versionen].reverse().find((v) => v.status === "bestaetigt");
    const sollHash = bestaetigt?.hash ?? angebot.hash;
    if (v0.gueltigAb === startDatum && v0.angebotRef?.angebotHash === sollHash) {
      return tiefFrieren({
        ok: true,
        idempotent: true,
        wiederholung: true,
        vertrag: treffer,
        angebot,
      });
    }
    return absage("ANGEBOT_BEREITS_UEBERNOMMEN", "Angebot wurde bereits mit abweichenden Parametern übernommen.", 409);
  }

  if (angebot.status === "uebernommen") {
    return absage("ANGEBOT_BEREITS_UEBERNOMMEN", "Dieses Angebot wurde bereits in einen Vertrag überführt.", 409);
  }
  if (angebot.status === "abgelehnt") {
    return absage("ANGEBOT_ABGELEHNT", "Abgelehnte Angebote können nicht übernommen werden.", 409);
  }
  if (angebot.status === "abgelaufen" || stichtag > angebot.gueltigBis) {
    return absage("ANGEBOT_ABGELAUFEN", `Angebot ist am ${angebot.gueltigBis} abgelaufen.`, 422);
  }
  if (angebot.status !== "bestaetigt") {
    return absage("ANGEBOT_NICHT_BESTAETIGT", `Übernahme erfordert Status „bestaetigt“ (aktuell: „${angebot.status}“).`, 409);
  }

  const letzte = angebot.versionen[angebot.versionen.length - 1];
  const nachweisP = grundlageNormalisieren(optionen.bestaetigungNachweis ?? letzte.bestaetigungNachweis);
  if (!nachweisP.ok || !nachweisP.wert) {
    return absage("BESTAETIGUNG_FEHLT", "Vertragsübernahme verlangt einen dokumentierten Bestätigungsnachweis.", 422);
  }
  if (!durchOk(optionen.durch)) {
    return absage("DURCH", "Kennung der übernehmenden Rolle fehlt.", 400);
  }

  /* Vereinbarte Konditionen & Positionen 1:1 aus dem Angebot übernehmen — KEIN Katalog-Re-Read! */
  const angelegt = vertragsLebenszyklusAnlegen({
    raum: angebot.raum,
    mandantId: angebot.mandantId,
    kundenId: optionen.kundenId ?? null,
    vertragsId: optionen.vertragsId ?? null,
    erstelltAm: stichtag,
    gueltigAb: startDatum,
    durch: optionen.durch,
    preisversion: letzte.preisversion,
    tarifId: letzte.tarifId,
    zahlweise: letzte.zahlweise,
    standorte: letzte.standorte,
    planer: letzte.planer,
    rabattProzent: letzte.rabattProzent,
    positionen: letzte.positionen,
    phase: optionen.phase ?? null,
    startStatus: optionen.phase ? "testbetrieb" : "aktiv",
    angebotRef: {
      angebotId: angebot.angebotId,
      angebotVersion: letzte.version,
      angebotHash: letzte.hash,
    },
    vertraglicheGrundlage: nachweisP.wert,
    vermerk: `Übernahme aus Angebot ${angebot.angebotId} v${letzte.version}`,
  });
  if (!angelegt.ok) return angelegt;

  const uebernommen = angebotStatusWechseln(angebot, {
    nach: "uebernommen",
    am: stichtag,
    durch: optionen.durch,
    vermerk: `Übernommen in Vertrag ab ${startDatum}`,
  });
  if (!uebernommen.ok) return uebernommen;

  return tiefFrieren({
    ok: true,
    idempotent: false,
    wiederholung: false,
    vertrag: angelegt.lebenszyklus,
    angebot: uebernommen.angebot,
  });
}
